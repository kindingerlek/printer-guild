import { projectOf } from './folders';
import type { LibraryInfo, Place } from './folders';
import type { LibraryItem } from './types';

const materials =
  /^(pla|petg|pctg|pet|abs|asa|tpu|tpe|pa|pa6|pa12|pc|pva|pvb|hips|pp|nylon)(\+|cf|gf|silk|matte|basic|hf)?$/;
const details = [
  /^\(\d+\)$/, // a copy, as browsers name it
  /^plate\(?\d+\)?$/,
  /^\d+[.,]\d+(mm)?$/, // layer height
  /^(?=\d)(\d+d)?(\d+h)?(\d+m)?(\d+s)?$/, // print time
  /^v\d+$/,
  materials,
];
// A file's name without what slicers and browsers add: plate, material, layer
// height, print time, version and copy number. The whole name if that's all it is.
export function plainName(name: string) {
  const words = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/(\.gcode)?\.[^.]+$/, '')
    .replace(/plate[\s_-]*(\(?\d+\)?)/g, ' plate$1 ')
    .replace(/(\(\d+\))/g, (copy, _all, at: number, text: string) =>
      /plate$/.test(text.slice(0, at)) ? copy : ` ${copy} `
    )
    .split(/[\s_-]+/)
    .filter(Boolean);
  const kept = words.filter((word) => !details.some((detail) => detail.test(word)));
  return (kept.length ? kept : words).join(' ');
}

// The project a place is in, the same for all files of it, or null.
export function projectKey(info: LibraryInfo, { folder, share }: Place) {
  if (!share) return projectOf(info, folder);
  const root = info.shared.find((entry) => entry.id === share);
  if (!root) return null;
  const inside = root.projects?.find((project) => !project || folder === project || folder.startsWith(`${project}/`));
  return root.inProject ? share : inside === undefined ? null : `${share}/${inside}`;
}
export const placeOf = (item: LibraryItem): Place =>
  item.sharedFolder ? { share: item.sharedFolder.id, folder: item.sharedFolder.path } : { folder: item.folder || '' };

const ending = (name: string) => /\.[^.]+$/.exec(name)?.[0].toLowerCase() || '';
const sort = (name: string) =>
  /^\.(gcode|gx|bgcode)$/.test(ending(name)) ? 'print' : ending(name) === '.3mf' ? '3mf' : 'model';

// The user's file in a project that a file to upload seems to be a new version of.
export function earlierVersion(items: LibraryItem[], info: LibraryInfo, name: string, place: Place) {
  const project = projectKey(info, place),
    plain = plainName(name);
  if (project === null) return undefined;
  return items
    .filter(
      (item) =>
        item.access === 'owner' &&
        item.can?.addVersion &&
        sort(item.name) === sort(name) &&
        projectKey(info, placeOf(item)) === project &&
        [item.name, ...(item.previousNames || [])].some((known) => plainName(known) === plain)
    )
    .sort(
      (a, b) =>
        Number(b.name === name) - Number(a.name === name) || (b.versionAt || b.addedAt) - (a.versionAt || a.addedAt)
    )[0];
}

// Why these can't be versions of one file, or ''.
export function joinProblem(items: LibraryItem[], info: LibraryInfo) {
  const same = (read: (item: LibraryItem) => unknown) => new Set(items.map(read)).size === 1;
  if (items.length < 2) return 'Choose at least two files';
  if (!items.every((item) => item.can?.remove)) return 'Not allowed for every selected file';
  if (!same((item) => item.kind)) return 'Models and print files can’t be versions of each other';
  if (!same((item) => item.ownerId)) return 'Files of different people can’t be joined';
  if (!same((item) => projectKey(info, placeOf(item)))) return 'Only files of the same project can be joined';
  if (items.some((item) => item.modelId && !item.linked))
    return 'What the hub sliced already follows the versions of its model';
  if (new Set(items.map((item) => item.modelId).filter(Boolean)).size > 1)
    return 'These print files are linked to different models';
  return '';
}

// What the names of several files start with, as a name for all of them.
export function commonName(names: string[]) {
  const stems = names.map((name) => name.replace(/(\.gcode)?\.[^.]+$/i, '')),
    parts = stems.map((stem) => stem.split(/([\s_-]+)/));
  let count = 0;
  while (count < parts[0].length && parts.every((words) => words[count] === parts[0][count])) count += 1;
  const common = parts[0]
    .slice(0, count)
    .join('')
    .replace(/[\s_-]+$/, '');
  return /\p{L}{2}/u.test(common) ? common : stems[stems.length - 1];
}
