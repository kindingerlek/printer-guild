import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { placeIn, projectOf } from './folders';
import type { LibraryInfo, Place } from './folders';
import { ProjectExplorer } from './ProjectExplorer';
import type { ProjectPlace } from './ProjectExplorer';

// Not a folder's name: those can't have an empty part.
const NEW = '//new',
  SHARED = '//shared';
// What is chosen: '' for no project, a folder of the user's own, `share:<id>/…` for
// one others shared, or a new project.
export type Choice = { at: string; name: string; parent: string };
export const choiceOf = (at = '', name = '', parent = ''): Choice => ({ at, name, parent });
export const newProject = (name = '', parent = '') => choiceOf(NEW, name, parent);
const shared = 'share:';

const joined = (...parts: string[]) => parts.filter(Boolean).join('/');
const tidy = (folder: string) =>
  folder
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');

export const placeText = (info: LibraryInfo, { folder, share }: Place) =>
  share ? joined(info.shared.find((entry) => entry.id === share)?.name || '', folder) : folder;

// The place chosen, or null for one that has to be made first or no project.
export function chosenPlace({ at }: Choice): Place | null {
  if (!at || at === NEW) return null;
  if (!at.startsWith(shared)) return { folder: at };
  const [share, ...rest] = at.slice(shared.length).split('/');
  return { share, folder: rest.join('/') };
}
// The same, making the project if it's new.
export async function settlePlace(choice: Choice): Promise<Place> {
  if (choice.at !== NEW) return chosenPlace(choice) || { folder: '' };
  const { folder } = await api<{ folder: string }>('/api/library/folders', 'POST', {
    folder: joined(choice.parent, tidy(choice.name).replace(/\//g, ' ')),
    project: true,
  });
  return { folder };
}
export const placeQuery = ({ folder, share }: Place) =>
  `&folder=${encodeURIComponent(folder)}${share ? `&share=${encodeURIComponent(share)}` : ''}`;

// Picks a project, or a folder in one, or makes a new one.
export function ProjectChoice({
  info,
  folders,
  value,
  change,
  withShared = true,
  none = false,
  only,
  errors = {},
}: {
  info: LibraryInfo;
  folders: string[];
  value: Choice;
  change: (choice: Choice) => void;
  // Also projects of others where they can add files.
  withShared?: boolean;
  // Offers no project at all.
  none?: boolean;
  // Just the folders of this one.
  only?: string;
  errors?: { project?: string; projectName?: string };
}) {
  const [near, setNear] = useState(''),
    // Asked for here, so its name is typed next.
    [asked, setAsked] = useState(false);
  const places = projectPlaces(info, folders, { withShared, none, only }),
    plain = folders.filter((folder) => !projectOf(info, folder)),
    some = places.some(({ pick }) => pick);
  if (value.at !== NEW) {
    const place = chosenPlace(value);
    return (
      <Field
        label={i18n.t('Project')}
        error={errors.project}
        // Said here too, as a search or a closed folder can hide it.
        help={place && i18n.t('Chosen: {{name}}', { name: placeText(info, place) })}
      >
        {(control) => (
          <>
            <ProjectExplorer
              control={control}
              places={places}
              value={value.at || (none ? '' : null)}
              pick={(at) => change({ ...value, at })}
              enter={(id) => setNear(plain.includes(id) ? id : '')}
            />
            {!only && (
              <Button
                size="small"
                className="px-new"
                onClick={() => {
                  setAsked(true);
                  change({ ...value, at: NEW, parent: value.parent || near });
                }}
              >
                + {i18n.t('New project')}
              </Button>
            )}
          </>
        )}
      </Field>
    );
  }
  return (
    <>
      <Field label={i18n.t('Project name')} error={errors.projectName}>
        <input
          name="projectName"
          required
          maxLength={60}
          autoFocus={asked}
          value={value.name}
          onChange={(event) => change({ ...value, name: event.target.value })}
        />
      </Field>
      {!!plain.length && (
        <Field label={i18n.t('Inside the folder')}>
          <Select
            value={value.parent}
            pick={(parent) => change({ ...value, parent })}
            options={[{ id: '', text: i18n.t('None, at the top level') }, ...plain.map((id) => ({ id, text: id }))]}
          />
        </Field>
      )}
      {some && (
        <Button size="small" className="px-new" onClick={() => change({ ...value, at: '' })}>
          {i18n.t('Choose an existing project')}
        </Button>
      )}
    </>
  );
}

// What the explorer lists: the folders that lead to a project, the projects and the folders in them.
export function projectPlaces(
  info: LibraryInfo,
  folders: string[],
  { withShared = true, none = false, only }: { withShared?: boolean; none?: boolean; only?: string } = {}
): ProjectPlace[] {
  const sorted = (paths: string[]) =>
    [...new Set(paths)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
  const up = (path: string) => path.split('/').slice(0, -1).join('/');
  const own = sorted(folders)
    .filter((folder) =>
      only
        ? projectOf(info, folder) === only
        : projectOf(info, folder) || info.projects?.some((project) => project.startsWith(`${folder}/`))
    )
    .map((path) => ({
      id: path,
      name: path.split('/').pop()!,
      parent: path === only ? null : up(path) || null,
      path,
      project: !!info.projects?.includes(path),
      pick: !!projectOf(info, path),
    }));
  const others =
    !withShared || only
      ? []
      : info.shared
          .filter((entry) => entry.access === 'edit')
          .flatMap((entry) => {
            const can = (path: string) => !!placeIn(info, 'shared', joined(entry.id, path));
            return ['', ...sorted(entry.folders)]
              .filter((path) => can(path) || entry.projects?.some((project) => !path || project.startsWith(`${path}/`)))
              .map((path) => ({
                id: `${shared}${joined(entry.id, path)}`,
                name: path.split('/').pop() || entry.name,
                parent: path ? `${shared}${joined(entry.id, up(path))}` : SHARED,
                path: joined(entry.name, path),
                project: !!entry.projects?.includes(path),
                pick: can(path),
                owner: path ? null : entry.ownerName,
              }));
          });
  return [
    ...(none
      ? [
          {
            id: '',
            name: i18n.t('No project (To organize)'),
            parent: null,
            path: '',
            pick: true,
            icon: 'loose' as const,
          },
        ]
      : []),
    ...own,
    ...(others.length
      ? [{ id: SHARED, name: i18n.t('Shared with me'), parent: null, path: '', pick: false, icon: 'people' as const }]
      : []),
    ...others,
  ];
}

// Asks which project files go in.
export function ProjectDialog({
  title,
  hint,
  info,
  folders,
  start,
  close,
  chosen,
}: {
  title: string;
  hint?: string;
  info: LibraryInfo;
  folders: string[];
  start: Choice;
  close: () => void;
  chosen: (place: Place) => void | Promise<void>;
}) {
  const [choice, setChoice] = useState(start),
    [errors, setErrors] = useState<{ project?: string; projectName?: string }>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Modal
      size="small"
      title={title}
      onClose={close}
      busy={busy}
      dirty={(['at', 'name', 'parent'] as const).some((key) => choice[key] !== start[key])}
    >
      <Modal.Body className="form">
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const missing = checkFields<'project' | 'projectName'>(event.currentTarget, ['projectName']);
            if (!choice.at) {
              missing.project = i18n.t('Choose a project');
              event.currentTarget.querySelector<HTMLElement>('input[type=search]')?.focus();
            }
            setErrors(missing);
            if (Object.keys(missing).length) return;
            setBusy(true);
            setError('');
            try {
              const place = await settlePlace(choice);
              close();
              await chosen(place);
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          {hint && <p className="dlg-hint">{hint}</p>}
          <ProjectChoice info={info} folders={folders} value={choice} change={setChoice} errors={errors} />
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Continue')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
// Without a project yet, it starts with making one.
export const firstChoice = (info: LibraryInfo, name = '', parent = '') =>
  parent || !(info.projects?.length || info.shared.some((entry) => entry.access === 'edit'))
    ? newProject(name, parent)
    : choiceOf('', name);
