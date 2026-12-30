// A lighter print to draw while the camera moves on devices that can't keep up:
// one wall stands for the same wall in the layers below it, drawn as tall as them.
import { FeatureRole, MoveKind } from '@chestnutlabs/toolpath-core';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';
import { layerHeight, layersAtOnce } from './bead';
import { join } from './layout';
import type { Layout, Rough } from './layout';
import { tuning } from './tuning';

const CELL = 0.2; // mm
const MAX_CELLS = 16e6; // a bed of 80 cm
const MARGIN = 1; // mm
const REACH = 0.6 / CELL; // cells aside; less than the width of a tall line (TALL_WIDTH), so no gap opens between them
// For walls, looser than what is drawn at rest (layout.ts). Flat surfaces would open up.
const LOOSE = 0.3; // mm
const MAX_TURN = Math.cos((35 * Math.PI) / 180);
// For each joined line of plastic: drawn as it is, left out, or drawn tall.
export const AS_IS = 0,
  LEFT_OUT = 1,
  TALL = 2;

export const isWall = ({ segments: { kind, feature, z0, z1 } }: ToolpathIR, i: number) =>
  (kind[i] & MoveKind.Extrude) !== 0 &&
  z0[i] === z1[i] &&
  (feature[i] === FeatureRole.Perimeter || feature[i] === FeatureRole.ExternalPerimeter);

// A wall is only left out if the one that stands for it passes over all of it and
// can be seen (`cover`), so slopes and edges keep every layer.
export function findRough(ir: ToolpathIR, layout: Layout, cover?: Uint8Array[]): Rough[] | undefined {
  const height = layerHeight(ir),
    every = layersAtOnce(height);
  if (every < 2) return undefined;
  const { count, feature, tool, layer, x0, y0, x1, y1 } = ir.segments;
  const { layers } = ir;
  let left = Infinity,
    front = Infinity,
    right = -Infinity,
    back = -Infinity;
  for (const { box } of layout.groups) {
    if (!box) continue;
    left = Math.min(left, box[0] - MARGIN);
    front = Math.min(front, box[1] - MARGIN);
    right = Math.max(right, box[3] + MARGIN);
    back = Math.max(back, box[4] + MARGIN);
  }
  const width = Math.ceil((right - left) / CELL),
    cells = width * Math.ceil((back - front) / CELL);
  if (!(cells > 0 && cells <= MAX_CELLS)) return undefined;

  const buried = new Uint8Array(count);
  layout.groups.forEach(({ lines }, g) => {
    if (cover?.[g]?.length) lines.forEach((i, n) => (buried[i] = cover[g][n] === 2 ? 1 : 0));
  });
  const wall = (i: number) => isWall(ir, i);
  // Which of the walls it is, so that one never stands for another's color.
  const bitOf = (i: number) => 1 << ((feature[i] === FeatureRole.Perimeter ? 0 : 1) + 2 * (tool[i] % 4));
  const along = (i: number, visit: (x: number, y: number) => boolean) => {
    const dx = x1[i] - x0[i],
      dy = y1[i] - y0[i],
      parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (CELL * 0.75)));
    for (let k = 0; k <= parts; k++)
      if (!visit((x0[i] + (dx * k) / parts - left) / CELL, (y0[i] + (dy * k) / parts - front) / CELL)) return false;
    return true;
  };

  const above = new Uint8Array(cells); // the walls of the layer that stands for others
  const leftOut = new Uint8Array(count);
  for (let top = every - 1; top < layers.length; top += every) {
    above.fill(0);
    for (let i = layers[top].segStart; i <= layers[top].segEnd; i++) {
      if (!wall(i) || buried[i]) continue;
      const bit = bitOf(i);
      along(i, (x, y) => {
        // Every cell whose center is within reach.
        for (let row = Math.ceil(y - REACH - 0.5); row <= y + REACH - 0.5; row++)
          for (let column = Math.ceil(x - REACH - 0.5); column <= x + REACH - 0.5; column++)
            if ((row + 0.5 - y) ** 2 + (column + 0.5 - x) ** 2 <= REACH * REACH) above[row * width + column] |= bit;
        return true;
      });
    }
    for (let number = top - every + 1; number < top; number++) {
      const drop = layers[top].z - layers[number].z;
      // Parts printed one after another start again from the bed.
      if (!(drop > 0 && drop < (every - 0.5) * height)) continue;
      for (let i = layers[number].segStart; i <= layers[number].segEnd; i++) {
        if (!wall(i)) continue;
        const bit = bitOf(i);
        if (tuning.holes || along(i, (x, y) => (above[Math.floor(y) * width + Math.floor(x)] & bit) !== 0))
          leftOut[i] = 1;
      }
    }
  }
  return layout.groups.map(({ lines, joined }) => {
    if (!joined) return { joined: new Uint32Array(0), marks: new Uint8Array(0) };
    const loose = join(ir, lines, { picks: wall, tolerance: LOOSE, maxTurn: MAX_TURN });
    const marks = new Uint8Array(loose.length - 1);
    for (let n = 0; n < marks.length; n++) {
      const first = lines[loose[n]];
      if (wall(first) && layer[first] % every === every - 1) marks[n] = TALL;
      else {
        let all = true;
        for (let k = loose[n]; k < loose[n + 1] && all; k++) all = leftOut[lines[k]] === 1;
        if (all) marks[n] = LEFT_OUT;
      }
    }
    return { joined: loose, marks };
  });
}
