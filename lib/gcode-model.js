// Bakes G-code into a light, solid 3D model for the simulator's camera, for files
// that came without one. Only the outlines are kept: layers that look alike become
// one slab, and what is inside the walls counts as solid, except in vase mode, where
// layers are a single wall around nothing. Each outline has the
// `tool` that printed it, for the colors.
const { BAKED, HOLLOWED, spans } = require('./virtual-printer');

const SLABS = 100; // at most about this many, one on another
const LOOSE = 0.3; // mm a corner may be off
const GAP = 3; // mm left open between the ends of an outline
const ROWS = 100; // that fill the tops, over the depth of the part
const WALL = 0.8; // mm; how thick the wall of a hollow layer is shown
const HOLLOW = 2; // mm of height without filling, at least, for a part to be hollow there
const SLIVER = 0.01; // mm; tops narrower than this are left out. Sloped walls have narrow ones, and look see-through without them

const area = (loop) => loop.reduce((sum, [x, y], i) => {
  const [u, v] = loop[(i + 1) % loop.length];
  return sum + (x * v - u * y) / 2;
}, 0);
const inside = ([x, y], loop) => loop.reduce((odd, [ax, ay], i) => {
  const [bx, by] = loop[(i + 1) % loop.length];
  return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !odd : odd;
}, false);

// The same outline with fewer corners (Douglas-Peucker).
function simpler(points) {
  const keep = new Set([0, points.length - 1]), todo = [[0, points.length - 1]];
  while (todo.length) {
    const [from, to] = todo.pop(), [ax, ay] = points[from], dx = points[to][0] - ax, dy = points[to][1] - ay, l = Math.hypot(dx, dy);
    let worst = LOOSE, at = 0;
    for (let i = from + 1; i < to; i++) {
      const px = points[i][0] - ax, py = points[i][1] - ay, off = l ? Math.abs(px * dy - py * dx) / l : Math.hypot(px, py);
      if (off > worst) { worst = off; at = i; }
    }
    if (at) { keep.add(at); todo.push([from, at], [at, to]); }
  }
  return points.filter((_, i) => keep.has(i));
}

// The other side of a wall along an outline, or null if there's no room for it.
function innerSide(loop) {
  const ways = loop.map(([x, y], i) => {
    const [u, v] = loop[(i + 1) % loop.length], l = Math.hypot(u - x, v - y) || 1;
    return [(y - v) / l, (u - x) / l]; // to the left, where the part is
  });
  const inner = loop.map(([x, y], i) => {
    const [ax, ay] = ways.at(i - 1), [bx, by] = ways[i], reach = WALL / Math.max(0.5, 1 + ax * bx + ay * by);
    return [x + (ax + bx) * reach, y + (ay + by) * reach];
  });
  return area(inner) > 0.3 && area(inner) < area(loop) ? Object.assign(inner.reverse(), { tool: loop.tool }) : null;
}

// Outlines go counterclockwise around the part and clockwise around its holes.
// Those of a hollow layer get an inner side, unless they have a hole already.
function tidy(chains, typed, hollow) {
  let loops = chains
    .filter((chain) => chain.length > 3 && Math.hypot(chain[0][0] - chain.at(-1)[0], chain[0][1] - chain.at(-1)[1]) < GAP)
    .map((chain) => Object.assign(simpler([...chain, chain[0]]).slice(0, -1), { tool: chain.tool }))
    .filter((loop) => loop.length > 2 && Math.abs(area(loop)) > 0.3);
  const depth = loops.map((loop) => loops.filter((other) => other !== loop && inside(loop[0], other)).length);
  // Without the slicer's names for walls, only what surrounds everything is sure.
  if (!typed) loops = loops.filter((_, i) => !depth[i]);
  loops = loops.map((loop, i) => (area(loop) > 0) === (!typed || depth[i] % 2 === 0) ? loop : loop.reverse());
  if (hollow) loops = loops.flatMap((loop, i) => {
    const inner = !depth[i] && !loops.some((other) => other !== loop && inside(other[0], loop)) && innerSide(loop);
    return inner ? [loop, inner] : [loop];
  });
  return loops.sort((a, b) => a.tool - b.tool);
}

function alike(a, b) {
  return a.length === b.length && a.every((loop, i) => {
    const other = b[i], around = loop.reduce((sum, p, k) => sum + Math.hypot(p[0] - loop[(k + 1) % loop.length][0], p[1] - loop[(k + 1) % loop.length][1]), 0);
    if (loop.tool !== other.tool || Math.abs(area(loop) - area(other)) > around * 0.05) return false;
    return [0, 1].every((axis) => [Math.min, Math.max].every((edge) =>
      Math.abs(loop.reduce((v, p) => edge(v, p[axis]), p0(loop, axis)) - other.reduce((v, p) => edge(v, p[axis]), p0(other, axis))) < 0.25));
  });
}
const p0 = (loop, axis) => loop[0][axis];

// What is in the first stretches but not in the second.
function without(first, second) {
  return first.flatMap(([from, to]) => {
    const out = [];
    for (const [a, b] of second) {
      if (b <= from || a >= to) continue;
      if (a > from) out.push([from, a]);
      from = Math.max(from, b);
    }
    if (to > from) out.push([from, to]);
    return out;
  }).filter(([a, b]) => b - a > SLIVER);
}

// `visit(on)` goes through the G-code (walk in lib/layer-preview.js). Returns a
// binary STL, or null if no outlines were found.
function bakeModel(visit) {
  const layers = [];
  let layer = null, chain = null, typed = false;
  visit({
    layer() { layers.push((layer = { z: 0, chains: [], filled: false })); chain = null; },
    move(m) {
      if (!layer || !m.drawn) { if (m.nx !== m.x || m.ny !== m.y) chain = null; return; }
      if (/brim|skirt|support|tower/.test(m.feature || '')) { chain = null; return; }
      layer.z = Math.max(layer.z, m.nz);
      const outer = /outer|external/.test(m.feature || '');
      if (outer) typed = true;
      else if (!/overhang/.test(m.feature || '')) layer.filled = true;
      if (chain && chain.points.tool !== m.tool) chain = null;
      // An outer wall goes on where it's called an overhang or a bridge.
      if (!chain) {
        if (/infill|surface|inner|ironing|skin|fill/.test(m.feature || '')) return;
        layer.chains.push((chain = { outer: false, points: Object.assign([[m.x, m.y]], { tool: m.tool }) }));
      }
      chain.outer ||= outer;
      chain.points.push([m.nx, m.ny]);
    },
  });
  const height = layers.reduce((top, { z }) => Math.max(top, z), 0);
  // A few layers without filling, between others that have it, don't make a part hollow.
  for (let i = 0; typed && i < layers.length; i++) {
    if (layers[i].filled) continue;
    const first = i;
    while (i + 1 < layers.length && !layers[i + 1].filled) i++;
    const from = first ? layers[first - 1].z : 0;
    if (layers[i].z - from >= HOLLOW) for (let k = first; k <= i; k++) layers[k].hollow = true;
  }
  const slabs = [];
  let below = 0, hollowed = 0;
  for (const { z, chains, hollow = false } of layers) {
    if (z <= below) continue;
    const outlines = chains.filter((c) => c.outer || !typed).map((c) => c.points);
    const loops = tidy(outlines, typed, hollow), last = slabs.at(-1);
    // A layer without an outline, like a last bit of ironing, doesn't make the part shorter.
    if (last && (!loops.length || (last.hollow === hollow && (last.top - last.from < height / SLABS || alike(last.loops, loops))))) last.top = z;
    else slabs.push({ from: below, top: z, loops, hollow });
    if (hollow && loops.some((loop) => area(loop) < 0)) hollowed += z - below;
    below = z;
  }
  const all = slabs.flatMap(({ loops }) => loops.flat());
  if (!all.length) return null;

  const triangles = [], tools = [];
  const quad = (tool, a, b, c, d) => { triangles.push(a, b, c, a, c, d); tools.push(tool, tool); };
  const low = all.reduce((v, p) => Math.min(v, p[1]), Infinity), high = all.reduce((v, p) => Math.max(v, p[1]), -Infinity);
  const row = Math.max(0.4, (high - low) / ROWS);
  slabs.forEach(({ from, top, loops }, n) => {
    for (const loop of loops) loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      quad(loop.tool, [...a, from], [...b, from], [...b, top], [...a, top]);
    });
    // The tops that the next slab leaves open, row by row; equal rows become one.
    const next = slabs[n + 1]?.loops || [];
    for (const tool of new Set(loops.map((loop) => loop.tool))) {
      const own = loops.filter((loop) => loop.tool === tool), open = (y) => without(spans(own, y), spans(next, y));
      const finish = (strip) => { for (const p of strip) quad(tool, [p[0], p.y, top], [p[1], p.y, top], [p[3], p.end, top], [p[2], p.end, top]); };
      let strip = [];
      for (let y = low; y < high; y += row) {
        const end = Math.min(high, y + row), first = open(y + 1e-3), last = open(end - 1e-3);
        const pieces = first.length === last.length ? first.map((ends, i) => [...ends, ...last[i]]) : open((y + end) / 2).map((ends) => [...ends, ...ends]);
        const goesOn = pieces.length === strip.length && pieces.every((p, i) => Math.abs(p[0] - strip[i][2]) + Math.abs(p[1] - strip[i][3]) < 0.02
          && Math.abs(p[2] - p[0]) + Math.abs(p[3] - p[1]) + Math.abs(strip[i][2] - strip[i][0]) + Math.abs(strip[i][3] - strip[i][1]) < 0.02);
        if (goesOn) for (const p of strip) p.end = end;
        else {
          finish(strip);
          strip = pieces.map((p) => Object.assign(p, { y, end }));
        }
      }
      finish(strip);
    }
  });

  const count = triangles.length / 3, out = Buffer.alloc(84 + count * 50);
  out.write(hollowed > height / 2 ? `${BAKED}${HOLLOWED}` : BAKED);
  out.writeUInt32LE(count, 80);
  triangles.forEach((point, i) => point.forEach((v, k) => out.writeFloatLE(v, 96 + Math.floor(i / 3) * 50 + (i % 3) * 12 + k * 4)));
  tools.forEach((tool, i) => out.writeUInt16LE(tool, 84 + i * 50 + 48));
  return out;
}

module.exports = { bakeModel };
