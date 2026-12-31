import i18n from '../i18n';
import type { MouseEvent } from 'react';
import { shortDate } from '../library/fileFacts';
import { compact, Thumbnail } from '../library/LibraryRows';
import { DateTime } from '../components/DateTime';
import { Hint } from '../components/Tooltip';
import { FolderIcon, Icon } from '../library/LibrarySidebar';
import { SortHeader } from '../library/SortHeader';
import { bytes } from '../library/types';
import { TestBadge } from '../library/TestBadge';
import type { LibraryItem, LibrarySort } from '../library/types';
import { countOf } from './browse';
import type { FileEntry, FolderEntry, Listing } from './browse';

// Tells models from files ready to print.
function Kind({ kind }: { kind?: string }) {
  const model = kind === 'model',
    label = i18n.t(model ? 'Model' : 'Print file');
  return (
    <Hint text={label} className={`lib-kind${model ? ' model' : ''}`} role="img" aria-label={label}>
      <Icon name={model ? 'model' : 'print'} />
    </Hint>
  );
}

export type Layout = 'list' | 'grid';
// A file or a folder picked in the list.
export type Picked = { file: string } | { folder: string } | null;

export function FileExplorer({
  listing,
  layout,
  items,
  sort,
  setSort,
  picked,
  pick,
  open,
  preview,
  drops,
}: {
  listing: Listing;
  layout: Layout;
  // The library, for the pictures.
  items: LibraryItem[];
  sort: LibrarySort;
  setSort: (sort: LibrarySort) => void;
  picked: Picked;
  pick: (what: Picked) => void;
  open: (folder: string) => void;
  preview: (item: LibraryItem) => void;
  // Whether files can be dropped on the folders.
  drops: boolean;
}) {
  const isPicked = (what: NonNullable<Picked>) =>
    !!picked &&
    ('file' in what
      ? 'file' in picked && picked.file === what.file
      : 'folder' in picked && picked.folder === what.folder);
  const folderProps = ({ path }: FolderEntry) => ({
    className: isPicked({ folder: path }) ? 'fx-entry on' : 'fx-entry',
    'data-drop-folder': drops ? path : undefined,
    // One tap opens where there's no mouse, and so does the keyboard.
    onClick: (event: MouseEvent) => (compact() || event.detail === 0 ? open(path) : pick({ folder: path })),
    onDoubleClick: () => !compact() && open(path),
  });
  const fileProps = ({ id, item, blocked }: FileEntry) => ({
    className: ['fx-entry', isPicked({ file: id }) && 'on', blocked && 'off'].filter(Boolean).join(' '),
    onClick: () => !blocked && pick({ file: id }),
    onDoubleClick: () => !blocked && !compact() && item && preview(item),
  });
  const picture = ({ name, item }: FileEntry) => (
    <Thumbnail item={item || { id: '', name, addedAt: 0 }} items={item ? items : []} />
  );
  const folderPicture = (project?: boolean) => (
    <span className="lib-thumb lib-folder-icon">
      <FolderIcon project={project} />
    </span>
  );
  const nameOf = (entry: FileEntry) => (
    <Hint text={entry.name} whenCut className="fx-cut">
      <button
        type="button"
        className="fx-name"
        aria-pressed={isPicked({ file: entry.id })}
        aria-disabled={!!entry.blocked || undefined}
      >
        {entry.name}
      </button>
    </Hint>
  );
  const folderName = ({ name, path }: FolderEntry) => (
    <Hint text={name} whenCut className="fx-cut">
      <button type="button" className="fx-name" aria-current={isPicked({ folder: path }) || undefined}>
        {name}
      </button>
    </Hint>
  );
  const about = ({ blocked, place }: FileEntry) => blocked || place;
  const summary = (entry: FileEntry) =>
    about(entry) ||
    [entry.size && bytes(entry.size), entry.modified && shortDate(entry.modified)].filter(Boolean).join(' · ');
  const folderAbout = ({ count, owner }: FolderEntry) => [owner, countOf(count)].filter(Boolean).join(' · ');
  const date = (time: number | null) => time && <DateTime value={time} />;

  if (layout === 'grid')
    return (
      <>
        {!!listing.folders.length && (
          <ul className="fx-grid fx-folders" aria-label={i18n.t('Folders')}>
            {listing.folders.map((entry) => (
              <li key={entry.path} {...folderProps(entry)}>
                {folderPicture(entry.project)}
                <span className="lib-text">
                  {folderName(entry)}
                  <span className="lib-sub">{folderAbout(entry)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {!!listing.files.length && (
          <ul className="fx-grid" aria-label={i18n.t('Files')}>
            {listing.files.map((entry) => (
              <li key={entry.id} {...fileProps(entry)}>
                {picture(entry)}
                <span className="fx-title">
                  {entry.item && <Kind kind={entry.item.kind} />}
                  {nameOf(entry)}
                  {entry.item?.isTest && <TestBadge />}
                </span>
                <Hint text={summary(entry)} whenCut className="fx-cut">
                  <span className="lib-sub">{summary(entry)}</span>
                </Hint>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  return (
    <table className="table fx-table">
      <thead>
        <tr>
          <SortHeader by="name" label={i18n.t('Name')} sort={sort} setSort={setSort} />
          <SortHeader className="fx-date" by="date" label={i18n.t('Modified')} sort={sort} setSort={setSort} />
          <SortHeader className="num fx-size" by="size" label={i18n.t('Size')} sort={sort} setSort={setSort} />
        </tr>
      </thead>
      <tbody>
        {listing.folders.map((entry) => (
          <tr key={entry.path} {...folderProps(entry)}>
            <td className="lib-item">
              <div className="lib-row">
                {folderPicture(entry.project)}
                <span className="lib-text">
                  {folderName(entry)}
                  <span className="lib-sub">{folderAbout(entry)}</span>
                </span>
              </div>
            </td>
            <td className="fx-date">{date(entry.modified)}</td>
            <td className="num fx-size">{entry.size ? bytes(entry.size) : ''}</td>
          </tr>
        ))}
        {listing.files.map((entry) => (
          <tr key={entry.id} {...fileProps(entry)}>
            <td className="lib-item">
              <div className="lib-row">
                {picture(entry)}
                <span className="lib-text">
                  <span className="fx-title">
                    {entry.item && <Kind kind={entry.item.kind} />}
                    {nameOf(entry)}
                    {entry.item?.isTest && <TestBadge />}
                  </span>
                  {about(entry) && (
                    <Hint text={about(entry)!} whenCut className="fx-cut">
                      <span className="lib-sub">{about(entry)}</span>
                    </Hint>
                  )}
                </span>
              </div>
            </td>
            <td className="fx-date">{date(entry.modified)}</td>
            <td className="num fx-size">{entry.size ? bytes(entry.size) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
