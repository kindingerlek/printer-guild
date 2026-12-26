// Finds the lines nobody can see, in two degrees:
// 2, buried: plastic on both sides, right above and right below. What the layers
//    around it leave out counts as open, so it's hidden in any whole layer.
// 1, inside: no way in from the outside of the finished print, such as filling and
//    inner walls. It shows once the print is cut.
import { MoveKind } from '@chestnutlabs/toolpath-core';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';
import { beadWidth, layerHeight } from './bead';
import type { Layout } from './layout';

const CELL = 0.2; // mm
const MAX_CELLS = 16e6; // per layer; a bed of 80 cm
const MARGIN = 2; // mm

// `found` gets the buried ones first, which are quicker to find and most of them.
export function findCover(ir: ToolpathIR, layout: Layout, found?: (cover: Uint8Array[]) => void): Uint8Array[] {
  const perGroup = (degree: (line: number) => number) =>
    layout.groups.map(({ kind, lines }) => (kind === 'extrude' ? Uint8Array.from(lines, degree) : new Uint8Array(0)));
  const buried = findBuried(ir);
  if (buried) found?.(perGroup((i) => buried[i] * 2));
  const inside = findInside(ir, buried);
  return perGroup((i) => (buried?.[i] ? 2 : (inside?.[i] ?? 0)));
}

function findBuried(ir: ToolpathIR): Uint8Array | undefined {
  const { count, kind, x0, y0, z0, x1, y1, z1 } = ir.segments;
  const printed = (i: number) =>
    (kind[i] & MoveKind.Extrude) !== 0 && Number.isFinite(x0[i] + y0[i] + z0[i] + x1[i] + y1[i] + z1[i]);
  let left = Infinity,
    front = Infinity,
    right = -Infinity,
    back = -Infinity;
  for (let i = 0; i < count; i++) {
    if (!printed(i)) continue;
    left = Math.min(left, x0[i], x1[i]);
    right = Math.max(right, x0[i], x1[i]);
    front = Math.min(front, y0[i], y1[i]);
    back = Math.max(back, y0[i], y1[i]);
  }
  left -= MARGIN;
  front -= MARGIN;
  const width = Math.ceil((right + MARGIN - left) / CELL),
    cells = width * Math.ceil((back + MARGIN - front) / CELL);
  if (!(cells > 0 && cells <= MAX_CELLS)) return undefined;

  const { layers } = ir;
  const buried = new Uint8Array(count);
  // The plastic of the layer below, the current one and the one above.
  let below = new Uint8Array(cells),
    here = new Uint8Array(cells),
    above = new Uint8Array(cells);
  const paint = (grid: Uint8Array, number: number) => {
    grid.fill(0);
    const layer = layers[number];
    for (let i = layer?.segStart ?? 0; i <= (layer?.segEnd ?? -1); i++) {
      if (!printed(i)) continue;
      const dx = x1[i] - x0[i],
        dy = y1[i] - y0[i],
        parts = Math.max(1, Math.ceil((Math.hypot(dx, dy) / CELL) * 1.5));
      for (let k = 0; k <= parts; k++) {
        const column = Math.floor((x0[i] + (dx * k) / parts - left) / CELL - 0.5),
          row = Math.floor((y0[i] + (dy * k) / parts - front) / CELL - 0.5),
          at = row * width + column;
        grid[at] = grid[at + 1] = grid[at + width] = grid[at + width + 1] = 1;
      }
    }
  };
  // Parts printed one after another start again from the bed.
  const touching = (lower: number, upper: number) => {
    const step = (layers[upper]?.z ?? NaN) - (layers[lower]?.z ?? NaN);
    return step > 0 && step < 1;
  };
  paint(here, 0);
  paint(above, 1);
  for (let number = 0; number < layers.length; number++) {
    if (touching(number - 1, number) && touching(number, number + 1)) {
      for (let i = layers[number].segStart; i <= layers[number].segEnd; i++) {
        if (!printed(i)) continue;
        const dx = x1[i] - x0[i],
          dy = y1[i] - y0[i],
          length = Math.hypot(dx, dy) || 1,
          parts = Math.max(1, Math.ceil(length / 0.4));
        let covered = true;
        for (let k = 0; k <= parts && covered; k++) {
          const x = x0[i] + (dx * k) / parts - left,
            y = y0[i] + (dy * k) / parts - front;
          const filled = (grid: Uint8Array, aside: number) =>
            grid[
              Math.floor((y + (dx / length) * aside) / CELL) * width + Math.floor((x - (dy / length) * aside) / CELL)
            ];
          const beside = (side: number) => filled(here, side * 0.42) || filled(here, side * 0.55);
          const beyond = (by: number) =>
            here[Math.floor((y + (dy / length) * by) / CELL) * width + Math.floor((x + (dx / length) * by) / CELL)];
          const over = (grid: Uint8Array) =>
            filled(grid, 0) && (filled(grid, 0.2) || filled(grid, 0.3)) && (filled(grid, -0.2) || filled(grid, -0.3));
          covered = !!(beside(1) && beside(-1) && over(above) && over(below));
          // Its ends show where a wall stops, as at a window.
          if (covered && (k === 0 || k === parts)) covered = !!beyond(k ? 0.4 : -0.4);
        }
        if (covered) buried[i] = 1;
      }
    }
    [below, here, above] = [here, above, below];
    paint(above, number + 2);
  }
  return buried;
}

// Spreads the set bits of a word along the free ones next to them.
function fill(bits: number, free: number) {
  if (!bits || bits === free) return bits;
  if (free === -1) return -1;
  for (let last = 0; last !== bits;) {
    last = bits;
    bits |= ((bits << 1) | (bits >>> 1)) & free;
  }
  return bits;
}

const MAX_BITS = 6e8; // for the whole print; 75 MB, twice

// Lets air in from around the print, one bit per cell, 32 at a time, and keeps the
// lines it gets near. A gap too narrow to see through stops it.
function findInside(ir: ToolpathIR, buried?: Uint8Array): Uint8Array | undefined {
  const { count, kind, x0, y0, z0, x1, y1, z1 } = ir.segments;
  const { layers } = ir;
  // Parts printed one after another start again from the bed.
  if (layers.length < 3 || layers.some((layer, n) => n > 0 && !(layer.z > layers[n - 1].z))) return undefined;
  const printed = (i: number) =>
    (kind[i] & MoveKind.Extrude) !== 0 && Number.isFinite(x0[i] + y0[i] + z0[i] + x1[i] + y1[i] + z1[i]);
  let left = Infinity,
    front = Infinity,
    right = -Infinity,
    back = -Infinity;
  for (let i = 0; i < count; i++) {
    if (!printed(i)) continue;
    left = Math.min(left, x0[i], x1[i]);
    right = Math.max(right, x0[i], x1[i]);
    front = Math.min(front, y0[i], y1[i]);
    back = Math.max(back, y0[i], y1[i]);
  }
  if (!(right >= left)) return undefined;
  left -= MARGIN;
  front -= MARGIN;
  right += MARGIN;
  back += MARGIN;
  const cell = Math.max(CELL, Math.sqrt(((right - left) * (back - front) * layers.length) / MAX_BITS));
  if (cell > 0.4) return undefined;
  const words = Math.ceil((right - left) / cell / 32),
    rows = Math.ceil((back - front) / cell),
    size = words * rows; // words in a layer
  const solid = new Uint32Array(size * layers.length),
    air = new Uint32Array(size * layers.length);
  const half = Math.max(beadWidth(layerHeight(ir)) / 2, cell * 0.75);

  // Calls `visit` with the words and bits of the cells within `reach` of a point.
  const around = (x: number, y: number, reach: number, visit: (at: number, bits: number) => boolean) => {
    const from = Math.max(0, Math.ceil((x - reach) / cell - 0.5)),
      to = Math.min(words * 32 - 1, Math.floor((x + reach) / cell - 0.5)),
      top = Math.min(rows - 1, Math.floor((y + reach) / cell - 0.5));
    if (to < from) return false;
    for (let row = Math.max(0, Math.ceil((y - reach) / cell - 0.5)); row <= top; row++)
      for (let word = from >> 5; word <= to >> 5; word++) {
        const low = word === from >> 5 ? from & 31 : 0,
          high = word === to >> 5 ? to & 31 : 31;
        if (visit(row * words + word, (0xffffffff >>> (31 - high)) & (0xffffffff << low))) return true;
      }
    return false;
  };
  const along = (i: number, step: number, visit: (x: number, y: number) => boolean) => {
    const dx = x1[i] - x0[i],
      dy = y1[i] - y0[i],
      parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step));
    for (let k = 0; k <= parts; k++)
      if (visit(x0[i] + (dx * k) / parts - left, y0[i] + (dy * k) / parts - front)) return true;
    return false;
  };

  layers.forEach((layer, number) => {
    const base = number * size;
    const paint = (at: number, bits: number) => {
      solid[base + at] |= bits;
      return false;
    };
    for (let i = layer.segStart; i <= layer.segEnd; i++)
      if (printed(i)) along(i, cell * 0.75, (x, y) => around(x, y, half, paint));
  });

  // Spreads the air in a layer until it stops, from its edges and what's next to it.
  const spread = (number: number, next: number) => {
    const base = number * size,
      from = next * size,
      open = next < 0 || next >= layers.length;
    let changed = false;
    for (let at = 0; at < size; at++) {
      const row = Math.floor(at / words),
        edge = open || row === 0 || row === rows - 1 ? 0xffffffff : at % words === 0 ? 1 : 0;
      const now = (air[base + at] | edge | (open ? 0 : air[from + at])) & ~solid[base + at];
      if (now >>> 0 !== air[base + at]) {
        air[base + at] = now;
        changed = true;
      }
    }
    if (!changed) return false;
    for (let moving = true, down = true; moving; down = !down) {
      moving = false;
      for (let r = 0; r < rows; r++) {
        const row = base + (down ? r : rows - 1 - r) * words,
          before = down ? r - 1 : rows - r; // the row it came from
        const near = before >= 0 && before < rows ? base + before * words : -1;
        let carry = 0;
        for (let w = 0; w < words; w++) {
          const free = ~solid[row + w];
          let now = air[row + w] | carry | (near < 0 ? 0 : air[near + w]);
          now &= free;
          now = fill(now, free);
          carry = now >>> 31;
          if (now >>> 0 !== air[row + w]) {
            air[row + w] = now;
            moving = true;
          }
        }
        carry = 0;
        for (let w = words - 1; w >= 0; w--) {
          const free = ~solid[row + w];
          let now = air[row + w] | (carry & free);
          if (now >>> 0 !== air[row + w]) {
            now = fill(now, free);
            air[row + w] = now;
            moving = true;
          }
          carry = now << 31;
        }
      }
    }
    return true;
  };
  for (let moving = true; moving;) {
    moving = false;
    for (let n = 0; n < layers.length; n++) if (spread(n, n - 1)) moving = true;
    for (let n = layers.length - 1; n >= 0; n--) if (spread(n, n + 1)) moving = true;
  }

  const inside = new Uint8Array(count);
  // Two layers up and down, as the second one shows through the cracks of a surface.
  for (let number = 2; number < layers.length - 2; number++) {
    const touches = (base: number) => (at: number, bits: number) => (air[base + at] & bits) !== 0;
    const near = [0, -1, 1, -2, 2].map((by) => touches((number + by) * size));
    for (let i = layers[number].segStart; i <= layers[number].segEnd; i++) {
      if (buried?.[i] || !printed(i)) continue;
      const seen = along(i, 0.4, (x, y) => near.some((air, n) => around(x, y, n < 3 ? half + cell : half, air)));
      if (!seen) inside[i] = 1;
    }
  }
  return inside;
}
