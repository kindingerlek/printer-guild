import i18n from '../i18n';
import { Chevron } from '../components/Chevron';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../components/Button';
import { dragSource, dropTarget } from './dragging';
import type { Move } from './dragging';
import { RowMenu } from '../components/RowMenu';
import type { MenuAction } from '../components/RowMenu';
import type { MenuAt } from './ContextMenu';
import { Hint } from '../components/Tooltip';
import { isProject, noInfo } from './folders';
import type { LibraryInfo } from './folders';
import { inScope, within } from './types';
import type { LibraryItem, LibraryScope } from './types';

const paths = {
  disk: 'M5 5h14l2 9v5H3v-5zM3 14h18M17 16.5h1',
  files: 'M4 5h16v14H4zM4 14h16M16 16.5h1',
  people:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.200M18 14.5c2 .9 3.5 2.900 3.5 5.5',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  // A cube, and a nozzle laying down a line.
  model: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  print: 'M7 3h10v7l-3.500 4.500h-3L7 10zM7 7h10M4 20h16',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.500v.1',
  pin: 'M8.500 4h7M10 4v6l-3.500 4v1h11v-1L14 10V4M12 15v6',
  lock: 'M5 11h14v10H5zM8 11V7.500a4 4 0 0 1 8 0V11',
  unlock: 'M5 11h14v10H5zM8 11V7.500a4 4 0 0 1 7.700-1.500',
  folder: 'M3 6h6l2 2.5h10V19H3z',
  // The same folder with an isometric cube at its corner, and a tray of things to file.
  project:
    'M21 9.800V8.500H11L9 6H3v13h8.300M17.300 11.900l4.240 2.450v4.900l-4.240 2.450-4.240-2.450v-4.900zM13.060 14.350l4.240 2.450 4.240-2.450M17.300 16.800v4.900',
  loose: 'M4 13l2.500-8h11L20 13v6H4zM4 13h4.500l1.500 2.500h4l1.500-2.500H20',
  // A round flask, half full.
  flask: 'M9 3h6M10 3v6.300a6 6 0 1 0 4 0V3M6 15h12',
  printer: 'M4 4h16v16H4zM4 8h16M12 8v4M8 16h8',
  upload: 'M12 16V4M7.500 8.500 12 4l4.500 4.500M4 15v5h16v-5',
  check: 'M5 12.500l4.500 4.500L19 7',
  close: 'M6 6l12 12M18 6 6 18',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  send: 'M3 11 21 3l-7 18-3-7.500zM11 13.500 21 3',
  slice: 'M12 3l9 4.500-9 4.500-9-4.500zM3 12l9 4.500 9-4.500M3 16.500 12 21l9-4.500',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  date: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  name: 'M3 18 8 6l5 12M4.700 14h6.600M16 8h5M16 13h5M16 18h5',
  size: 'M5 20v-5M12 20V10M19 20V4',
  warning: 'M12 4 2.500 20h19zM12 10v4.500M12 17.200v.1',
};
export const Icon = ({ name }: { name: keyof typeof paths }) => (
  <svg className="lib-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
);
// Tells models from files ready to print.
export const KindIcon = ({ kind }: { kind?: string }) => {
  const model = kind === 'model',
    label = i18n.t(model ? 'Model' : 'Print file');
  return (
    <Hint className={`lib-kind${model ? ' model' : ''}`} role="img" text={label} aria-label={label}>
      <Icon name={model ? 'model' : 'print'} />
    </Hint>
  );
};
// Tells projects, which hold files, from folders, which organize them.
export const FolderIcon = ({ project }: { project?: boolean }) => {
  const label = i18n.t(project ? 'Project' : 'Folder');
  return (
    <Hint className="lib-kind" role="img" text={label} aria-label={label}>
      <Icon name={project ? 'project' : 'folder'} />
    </Hint>
  );
};
export const scopeLabels: Record<LibraryScope, string> = {
  mine: 'My files',
  loose: 'To organize',
  shared: 'Shared with me',
  others: 'Other users’ files',
};

export function LibrarySidebar({
  id,
  open,
  items,
  folders,
  info = noInfo,
  scope,
  folder,
  seesAll,
  canFolder,
  canUpload = false,
  canShare = false,
  actions,
  menu,
  marked,
  go,
  move,
  create,
  children,
}: {
  id: string;
  open: boolean;
  items: LibraryItem[];
  folders: string[];
  info?: LibraryInfo;
  scope: LibraryScope;
  folder: string;
  seesAll: boolean;
  canFolder: boolean;
  canUpload?: boolean;
  canShare?: boolean;
  // What can be done with a place, and where a right click opens it.
  actions: (scope: LibraryScope, folder: string) => MenuAction[];
  menu: (at: MenuAt) => void;
  // The place whose menu is open, as `scope/folder`.
  marked?: string;
  go: (scope: LibraryScope, folder: string) => void;
  move: Move;
  create: (project: boolean) => void;
  // Shown below the places.
  children?: ReactNode;
}) {
  const [closed, setClosed] = useState(new Set<string>());
  // Holding something over a closed folder opens it, to reach those inside.
  const opening = useRef<{ value: string; timer: ReturnType<typeof setTimeout> }>(undefined);
  const stay = () => clearTimeout(opening.current?.timer);
  useEffect(() => stay, []);
  const openSoon = (value: string) => {
    stay();
    const timer = setTimeout(
      () => setClosed((previous) => new Set([...previous].filter((entry) => entry !== value))),
      600
    );
    opening.current = { value, timer };
  };
  const mine = items.filter((item) => inScope(item, 'mine')),
    shared = items.filter((item) => inScope(item, 'shared'));
  const entry = (
    to: LibraryScope,
    value: string,
    label: string,
    count: number,
    icon: ReactNode,
    depth = 0,
    parent = false,
    name = value
  ) => {
    const target = to === 'loose' ? null : to === 'mine' && (canFolder || canUpload) ? value : undefined,
      isFolder = !!value,
      expanded = !closed.has(value),
      menuLabel = i18n.t('Actions for folder {{name}}', { name: name || label });
    return (
      <li
        key={`${to}/${value}`}
        className={`lib-place${marked === `${to}/${value}` ? ' marked' : ''}`}
        onContextMenu={(event) => {
          if ((event.target as Element).closest('.row-menu')) return;
          event.preventDefault();
          menu({
            x: event.clientX,
            y: event.clientY,
            label: menuLabel,
            actions: actions(to, value),
            place: `${to}/${value}`,
          });
        }}
        style={{ paddingLeft: Math.max(0, depth - 1) * 16 }}
        {...dragSource(canFolder && to === 'mine' && isFolder ? { folders: [value] } : undefined)}
        onDragEnter={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          if (parent && !expanded) openSoon(value);
          else stay();
        }}
        onDragLeave={(event) => {
          // The next folder is entered before this one is left.
          if (opening.current?.value === value && !event.currentTarget.contains(event.relatedTarget as Node | null))
            stay();
        }}
        onDrop={stay}
      >
        {parent ? (
          <button
            type="button"
            className="lib-twist"
            aria-expanded={expanded}
            aria-label={i18n.t('Subfolders of {{name}}', { name })}
            onClick={() =>
              setClosed((previous) => {
                const next = new Set(previous);
                if (!next.delete(value)) next.add(value);
                return next;
              })
            }
          >
            <Chevron />
          </button>
        ) : (
          !!depth && <span className="lib-twist" />
        )}
        <button
          type="button"
          className="lib-folder"
          aria-description={isFolder && name !== label ? name : undefined}
          aria-current={scope === to && folder === value ? 'true' : undefined}
          onClick={() => go(to, value)}
          data-drop-folder={to === 'mine' && canUpload ? value : undefined}
          {...dropTarget(target, move)}
        >
          {icon}
          <Hint className="lib-folder-name" text={isFolder ? name : label} whenCut={!isFolder || name === label}>
            {label}
          </Hint>
          {to === 'mine' && info.mine.some((entry) => entry.folder === value) && (
            <Hint className="lib-mark" role="img" text={i18n.t('Shared')} aria-label={i18n.t('Shared')}>
              <Icon name="people" />
            </Hint>
          )}
          <span className="count">{count || ''}</span>
        </button>
        {to === 'mine' && isFolder && (canFolder || canShare) && (
          <RowMenu label={menuLabel} actions={actions(to, value)} />
        )}
      </li>
    );
  };
  const unfolded = (value: string) =>
    value.split('/').every((_, index, parts) => !index || !closed.has(parts.slice(0, index).join('/')));
  const visible = folders.filter(unfolded);
  return (
    <nav id={id} className={`lib-folders${open ? ' open' : ''}`} aria-label={i18n.t('Library')}>
      <ul>
        {entry('mine', '', i18n.t('My files'), mine.length, <Icon name="files" />)}
        {visible.map((value) => {
          const parts = value.split('/');
          return entry(
            'mine',
            value,
            parts[parts.length - 1],
            mine.filter((item) => within(item, value)).length,
            <FolderIcon project={isProject(info, 'mine', value)} />,
            parts.length,
            folders.some((other) => other.startsWith(`${value}/`))
          );
        })}
      </ul>
      {(canFolder || canUpload) && (
        <div className="lib-create">
          <Button id="lib-new-project" size="small" variant="ghost" onClick={() => create(true)}>
            + {i18n.t('New project')}
          </Button>
          {canFolder && (
            <Button id="lib-new-folder" size="small" variant="ghost" onClick={() => create(false)}>
              + {i18n.t('New folder')}
            </Button>
          )}
        </div>
      )}
      <ul className="lib-scopes">
        {entry(
          'loose',
          '',
          i18n.t('To organize'),
          items.filter((item) => inScope(item, 'loose')).length,
          <Icon name="loose" />
        )}
      </ul>
      <ul className="lib-scopes">
        {entry('shared', '', i18n.t('Shared with me'), shared.length, <Icon name="people" />)}
        {info.shared.flatMap((root) =>
          ['', ...root.folders]
            .map((path) => ({ path, value: [root.id, path].filter(Boolean).join('/') }))
            .filter(({ value }) => unfolded(value))
            .map(({ path, value }) =>
              entry(
                'shared',
                value,
                path.split('/').pop() || root.name,
                shared.filter((item) => within(item, value)).length,
                <FolderIcon project={isProject(info, 'shared', value)} />,
                value.split('/').length,
                root.folders.some((other) => (path ? other.startsWith(`${path}/`) : true)),
                [root.name, path].filter(Boolean).join('/') + (root.ownerName ? ` (${root.ownerName})` : '')
              )
            )
        )}
        {seesAll &&
          entry(
            'others',
            '',
            i18n.t('Other users’ files'),
            items.filter((item) => inScope(item, 'others')).length,
            <Icon name="globe" />
          )}
      </ul>
      {children}
    </nav>
  );
}
