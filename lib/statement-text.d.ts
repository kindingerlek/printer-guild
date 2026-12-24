import type { Entry } from '../frontend/finance/types';

export type Translate = (key: string, values?: Record<string, unknown>) => string;
export type Names = {
  spool: (id: string | number) => string;
  // Null while it isn't known.
  print: (job: string) => string | null;
};
export type Words = { t: Translate; language: string; names: Names };
export type NamedFilament = {
  id: number;
  name?: string | null;
  material?: string | null;
  vendor?: { name?: string | null } | null;
};
export type Described = {
  category?: string | null;
  label?: string | null;
  description: string;
  printed?: string | null;
};
export type Column = 'createdAt' | 'partner' | 'kind' | 'description' | 'cents';

export const BUILT_IN_CATEGORIES: string[];
export function categoryName(name: string, t: Translate): string;
export function sourceName(kind: string, t: Translate): string;
export function expenseText(expense: Described, t: Translate): string;
export function filamentName(filament: NamedFilament): string;
export function makeNames(
  usage: { job: string; print?: { title?: string | null } | null }[] | undefined,
  spools: { id: number; filament: NamedFilament }[],
  t: Translate
): Names;
export function entryText(entry: Entry, words: Words): string;
export function sortEntries(entries: Entry[], order: { by: Column; desc: boolean }, words: Words): Entry[];
