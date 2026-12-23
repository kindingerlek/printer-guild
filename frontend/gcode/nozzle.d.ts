import type { ToolpathIR, ToolpathLayer } from '@chestnutlabs/toolpath-core';

type Point = [number, number, number];
export function nozzleAt(ir: ToolpathIR, layer: ToolpathLayer, line?: number | null): Point;
export function showNozzle(viewer: unknown, ir: ToolpathIR, point: Point | null): void;
export function removeNozzle(viewer: unknown): void;
