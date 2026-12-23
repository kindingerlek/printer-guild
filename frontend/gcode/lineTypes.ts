import i18n from '../i18n';
import { FeatureRole, MoveKind } from '@chestnutlabs/toolpath-core';
import type { FeatureRoleValue, ToolpathIR } from '@chestnutlabs/toolpath-core';

type RGB = [number, number, number];

// Common names and colors in slicers, in the order the legend lists them.
const TYPES: [FeatureRoleValue, string, string][] = [
  [FeatureRole.ExternalPerimeter, 'Outer wall', '#f07c3a'],
  [FeatureRole.Perimeter, 'Inner wall', '#f2c14b'],
  [FeatureRole.SolidInfill, 'Solid infill', '#a65fd0'],
  [FeatureRole.Infill, 'Infill', '#c8503c'],
  [FeatureRole.Bridge, 'Bridge', '#4d8fe0'],
  [FeatureRole.Support, 'Support', '#46b45c'],
  [FeatureRole.Skirt, 'Skirt', '#3aa9a0'],
  [FeatureRole.Brim, 'Brim', '#2f7f8c'],
  [FeatureRole.Raft, 'Raft', '#5f8f6b'],
  [FeatureRole.PrimeTower, 'Prime tower', '#8fa3ad'],
  [FeatureRole.WipeTower, 'Wipe tower', '#8fa3ad'],
  [FeatureRole.Purge, 'Purge', '#b08968'],
  [FeatureRole.Custom, 'Start and end G-code', '#7d8590'],
  [FeatureRole.Unknown, 'Other', '#a0a0a0'],
];

export function rgb(hex: string): RGB {
  const channel = (at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

const palette: RGB[] = [];
// The viewer counts colors from the first known type, and draws unknown ones in the fallback.
for (const [role, , color] of TYPES) if (role !== FeatureRole.Unknown) palette[role - 1] = rgb(color);
const other = rgb('#a0a0a0');
export const typeColors = {
  mode: 'feature' as const,
  palette: Array.from(palette, (color) => color ?? other),
  fallback: other,
};

// `share` is the part of the print's plastic, from 0 to 1.
export type LegendItem = { id: number; label: string; color: string; share?: number };

export const TRAVEL = '#5566d6';
export const WIPE = '#d9d02f';

// The types of line this file really prints.
export function lineTypes(ir: ToolpathIR): (LegendItem & { id: FeatureRoleValue })[] {
  const used = printed(ir, ir.segments.feature);
  return TYPES.filter(([role]) => used.has(role)).map(([id, label, color]) => ({
    id,
    label: i18n.t(label),
    color,
    share: used.get(id),
  }));
}

// The filaments it prints with, when the file gives their colors. A file that
// pauses to change the filament by hand uses the next color after each change.
export function filamentColors(
  ir: ToolpathIR,
  listed: readonly { slot: number; type?: string; color?: string }[] = []
) {
  const swaps = ir.colorChanges.length;
  const used: Map<number, number | undefined> = swaps
    ? new Map(Array.from({ length: swaps + 1 }, (_, i) => [i, undefined]))
    : printed(ir, ir.segments.tool);
  const legend: LegendItem[] = listed.flatMap(({ slot, type, color }) => {
    const hex = /^#[0-9a-f]{6}/i.exec(color ?? '')?.[0];
    return used.has(slot) && hex
      ? [{ id: slot, label: `${slot + 1}${type ? ` · ${type}` : ''}`, color: hex, share: used.get(slot) }]
      : [];
  });
  if (!legend.length) return null;
  const palette: RGB[] = Array.from({ length: Math.max(...used.keys()) + 1 }, () => other);
  for (const { id, color } of legend) palette[id] = rgb(color);
  return { legend, colors: { mode: swaps ? ('colorChange' as const) : ('tool' as const), palette, fallback: other } };
}

// The share of the plastic for each value in a column.
function printed(ir: ToolpathIR, column: ArrayLike<number>) {
  const { count, kind, e } = ir.segments;
  const used = new Map<number, number>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (!(kind[i] & MoveKind.Extrude)) continue;
    used.set(column[i], (used.get(column[i]) ?? 0) + e[i]);
    total += e[i];
  }
  for (const [id, plastic] of used) used.set(id, total ? plastic / total : 0);
  return used;
}
