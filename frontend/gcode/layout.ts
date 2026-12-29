// Works out how to draw a file before the page gets it, so the page only copies
// numbers to the graphics card: the groups of lines, the short lines that can be
// drawn as one from afar, the time at each line and what each type uses.
import { MoveKind } from '@chestnutlabs/toolpath-core';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';

const GROUP = 8192; // lines; whole layers, so a group can have more
// How far a joined line may be from the real ones. The page uses the real ones when
// this would be half a pixel or more.
export const TOLERANCE = 0.05; // mm
const MAX_TURN = Math.cos((8 * Math.PI) / 180); // more would show as flat faces on a curve
const TINY = 0.15; // mm; shorter lines can point anywhere
const MAX_JOINED = 24;

export type Group = {
  kind: 'extrude' | 'travel' | 'wipe' | 'cut';
  layerStart: number;
  layerEnd: number;
  lines: Uint32Array; // their places in the file
  // Only for plastic:
  joined?: Uint32Array; // where in `lines` each joined line starts, and the end
  box?: number[]; // min x, y, z, max x, y, z
};
// `joined` as in a group, only looser, and what to do with each of those lines.
export type Rough = { joined: Uint32Array; marks: Uint8Array };
export type Layout = {
  groups: Group[];
  // For each line of plastic in its group: see cover.ts. Comes later for a new file.
  cover?: Uint8Array[];
  rough?: Rough[]; // for each group: see rough.ts. Comes with the cover.

  ms: Float32Array; // when each line ends, without acceleration
  shares: { feature: [number, number][]; tool: [number, number][] };
  skipped: number;
};
export type PreviewIR = ToolpathIR & { layout?: Layout };

export function layOut(ir: ToolpathIR, size = GROUP): Layout {
  const { count, kind, x0, y0, z0, x1, y1, z1 } = ir.segments;
  const groups: Group[] = [];
  const kinds = ['extrude', 'travel', 'wipe', 'cut'] as const;
  const pending = kinds.map(() => new Uint32Array(count));
  const held = [0, 0, 0, 0];
  let first = 0,
    skipped = 0;
  ir.layers.forEach((layer, number) => {
    for (let i = Math.max(0, layer.segStart); i <= layer.segEnd && i < count; i++) {
      if (!Number.isFinite(x0[i] + y0[i] + z0[i] + x1[i] + y1[i] + z1[i])) {
        skipped++;
        continue;
      }
      const type = kind[i] & MoveKind.Extrude ? 0 : kind[i] & MoveKind.Wipe ? 2 : kind[i] & MoveKind.Cut ? 3 : 1;
      pending[type][held[type]++] = i;
    }
    if (held[0] < size && number < ir.layers.length - 1) return;
    kinds.forEach((type, n) => {
      if (!held[n]) return;
      const group: Group = { kind: type, layerStart: first, layerEnd: number, lines: pending[n].slice(0, held[n]) };
      if (type === 'extrude') Object.assign(group, { joined: join(ir, group.lines), box: boxOf(ir, group.lines) });
      groups.push(group);
      held[n] = 0;
    });
    first = number + 1;
  });
  const { feature, tool } = ir.segments;
  return {
    groups,
    ms: times(ir),
    shares: { feature: shares(ir, feature), tool: shares(ir, tool) },
    skipped,
  };
}

function boxOf(ir: ToolpathIR, lines: Uint32Array) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const { x0, y0, z0, x1, y1, z1 } = ir.segments;
  [
    [x0, x1],
    [y0, y1],
    [z0, z1],
  ].forEach(([from, to], axis) => {
    for (const i of lines) {
      box[axis] = Math.min(box[axis], from[i], to[i]);
      box[axis + 3] = Math.max(box[axis + 3], from[i], to[i]);
    }
  });
  return box;
}

// Neighbouring lines of one type that nearly make a straight one.
// The ones `loose` picks may be further off.
type Loose = { picks: (line: number) => boolean; tolerance: number; maxTurn: number };
export function join(ir: ToolpathIR, lines: Uint32Array, loose?: Loose) {
  const { feature, tool, layer, x0, y0, z0, x1, y1, z1 } = ir.segments;
  const swaps = new Set(ir.colorChanges.map((change) => change.segIndex));
  const starts = new Uint32Array(lines.length + 1);
  let made = 0;
  let at = 0;
  while (at < lines.length) {
    starts[made++] = at;
    const i = lines[at],
      x = x0[i],
      y = y0[i];
    const { tolerance, maxTurn } = loose?.picks(i) ? loose : { tolerance: TOLERANCE, maxTurn: MAX_TURN };
    let end = at + 1; // one past the last line joined
    if (z1[i] === z0[i])
      for (; end < lines.length && end - at < MAX_JOINED; end++) {
        const j = lines[end];
        if (
          j !== lines[end - 1] + 1 ||
          swaps.has(j) ||
          feature[j] !== feature[i] ||
          tool[j] !== tool[i] ||
          layer[j] !== layer[i] ||
          x0[j] !== x1[j - 1] ||
          y0[j] !== y1[j - 1] ||
          z0[j] !== z0[i] ||
          z1[j] !== z0[i]
        )
          break;
        const length = Math.sqrt((x1[j] - x) ** 2 + (y1[j] - y) ** 2);
        if (length < 1e-3) break;
        const ux = (x1[j] - x) / length,
          uy = (y1[j] - y) / length;
        let fits = true,
          before = 0;
        for (let k = i; k <= j && fits; k++) {
          const dx = x1[k] - x,
            dy = y1[k] - y,
            along = dx * ux + dy * uy,
            own = Math.sqrt((x1[k] - x0[k]) ** 2 + (y1[k] - y0[k]) ** 2);
          fits =
            Math.abs(dx * uy - dy * ux) <= tolerance &&
            along >= before - 1e-3 &&
            (own < TINY || along - before >= own * maxTurn);
          before = along;
        }
        if (!fits) break;
      }
    at = end;
  }
  starts[made++] = lines.length;
  return starts.slice(0, made);
}

// Lines whose speed isn't known take no time.
function times(ir: ToolpathIR) {
  const { count, x0, y0, z0, x1, y1, z1, feedrate } = ir.segments; // mm/min
  const ms = new Float32Array(count);
  let total = 0;
  for (let i = 0; i < count; i++) {
    const time = (Math.sqrt((x1[i] - x0[i]) ** 2 + (y1[i] - y0[i]) ** 2 + (z1[i] - z0[i]) ** 2) * 60000) / feedrate[i];
    if (time > 0 && time < Infinity) total += time;
    ms[i] = total;
  }
  return ms;
}

// The part of the plastic for each value in a column, from 0 to 1.
function shares(ir: ToolpathIR, column: ArrayLike<number>): [number, number][] {
  const { count, kind, e } = ir.segments;
  const used = new Map<number, number>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (!(kind[i] & MoveKind.Extrude)) continue;
    used.set(column[i], (used.get(column[i]) ?? 0) + e[i]);
    total += e[i];
  }
  return [...used].map(([id, plastic]) => [id, total ? plastic / total : 0]);
}
