import type { ToolpathIR } from '@chestnutlabs/toolpath-core';

// One width for the whole file, in mm: a bit over a 0.4 nozzle's line, so neighbours
// touch, or more for thick layers, which take a bigger nozzle.
export const beadWidth = (height: number) => Math.max(0.5, height * 1.35);

const heights = new WeakMap<ToolpathIR, number>();
// The usual distance between layers, as the file doesn't give it per line.
export function layerHeight(ir: ToolpathIR) {
  let height = heights.get(ir);
  if (height) return height;
  const steps: number[] = [];
  for (let i = 1; i < ir.layers.length; i++) {
    const step = ir.layers[i].z - ir.layers[i - 1].z;
    if (step > 0.03 && step < 1.5) steps.push(step);
  }
  steps.sort((a, b) => a - b);
  height = steps[steps.length >> 1] || 0.2;
  heights.set(ir, height);
  return height;
}
