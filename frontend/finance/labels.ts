import type { SelectOption } from '../components/Select';
import * as text from '../../lib/statement-text';
import i18n from '../i18n';

export { BUILT_IN_CATEGORIES } from '../../lib/statement-text';
export const translate: text.Translate = (key, values) => i18n.t(key, values ?? {});
export const categoryName = (name: string) => text.categoryName(name, translate);
export const sourceLabel = (kind: string) => text.sourceName(kind, translate);
export const expenseText = (expense: text.Described) => text.expenseText(expense, translate);

// Printers can share a name; only then does the ID help to tell them apart.
export const assetOptions = (assets: { id: string; label: string }[]): SelectOption[] =>
  assets.map(({ id, label }) => ({
    id,
    text: label,
    detail: assets.some((other) => other.id !== id && other.label === label) ? id : undefined,
  }));
