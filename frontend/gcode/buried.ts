// Finds the lines nobody can see: those with plastic on both sides, right above
// and right below. In a solid part that is about half of them. What the layers
// around a line leave out counts as open, so a wall next to sparse filling stays.
import { MoveKind } from '@chestnutlabs/toolpath-core';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';

const CELL = 0.2; // mm
const MAX_CELLS = 16e6; // per layer; a bed of 80 cm
const MARGIN = 2; // mm

// 1 for each line that can be left out while the layers above and below are whole.
export function findBuried(ir: ToolpathIR): Uint8Array | undefined {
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
    for (let i = layer?.segStart ?? 0; i < (layer?.segEnd ?? 0); i++) {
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
      for (let i = layers[number].segStart; i < layers[number].segEnd; i++) {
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
          const over = (grid: Uint8Array) =>
            filled(grid, 0) && (filled(grid, 0.2) || filled(grid, 0.3)) && (filled(grid, -0.2) || filled(grid, -0.3));
          covered = !!(beside(1) && beside(-1) && over(above) && over(below));
        }
        if (covered) buried[i] = 1;
      }
    }
    [below, here, above] = [here, above, below];
    paint(above, number + 2);
  }
  return buried;
}
