import i18n from '../i18n';
import { may } from '../permissions';
import type { LibraryItem, Printer } from './types';

export const printerName = (printers: Printer[], id?: string) =>
  printers.find((entry) => entry.id === id)?.name || id || '';

// The printer a file is for; for a model, those it was sliced for.
export const madeFor = (item: LibraryItem, prints: LibraryItem[], printers: Printer[]) =>
  item.kind === 'model'
    ? [...new Set(prints.map((entry) => printerName(printers, entry.slicedFor)).filter(Boolean))].join(', ')
    : item.printerModel || printerName(printers, item.slicedFor);

export const modified = (item: LibraryItem) => item.versionAt || item.addedAt;
export const fullDate = (time: number) => new Date(time).toLocaleDateString(i18n.language, { dateStyle: 'medium' });
export const shortDate = (time: number) =>
  new Date(time).toLocaleDateString(i18n.language, {
    month: 'short',
    day: 'numeric',
    year: new Date(time).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });

// What to check before printing this file.
export function fileWarnings(item: LibraryItem, items: LibraryItem[]) {
  if (item.kind === 'model') return [];
  const source = item.modelId ? items.find((entry) => entry.id === item.modelId) : undefined;
  const replaced = (item.plate || []).slice(1).filter((part) => {
    const current = part.modelId && items.find((entry) => entry.id === part.modelId);
    return current && part.modelVersion && current.version !== part.modelVersion;
  });
  return [
    !item.printerModel && !item.slicedFor && i18n.t('Target printer unknown, check before printing'),
    item.bedTemp != null &&
      item.bedTemp < 45 &&
      i18n.t('bed only {{temp}}°C ({{plate}}), re-slice', {
        temp: item.bedTemp,
        plate: item.bedType || i18n.t('plate'),
      }),
    source &&
      !!item.modelVersion &&
      item.modelVersion !== source.version &&
      i18n.t('Sliced from version {{number}} of {{name}}, now replaced', {
        number: item.modelVersion,
        name: source.name,
      }),
    ...replaced.map((part) => i18n.t('{{name}} has a newer version', { name: part.name })),
  ].filter((text): text is string => !!text);
}

// The files in one of a user's folders, with those further inside.
export function folderFacts(files: LibraryItem[]) {
  return {
    count: files.length,
    size: files.reduce((sum, item) => sum + (item.size || 0), 0),
    modified: files.length ? Math.max(...files.map(modified)) : null,
  };
}
export const seesActivity = (item: LibraryItem) => item.can?.versions ?? may('library:view', 'all');
