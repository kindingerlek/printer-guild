import i18n from '../i18n';
import { Fragment, useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import { Button } from '../components/Button';
import type { MenuAt } from './ContextMenu';
import { fileWarnings, fullDate, madeFor, modified, shortDate } from './fileFacts';
import type { folderFacts } from './fileFacts';
import { useFileActions } from './fileActions';
import type { FileContext } from './fileActions';
import { Highlight } from './fuzzy';
import type { Match } from './fuzzy';
import { dragSource, dropTarget } from './dragging';
import type { Move } from './dragging';
import { Icon, KindIcon } from './LibrarySidebar';
import { Popover, RowMenu } from '../components/RowMenu';
import type { MenuAction } from '../components/RowMenu';
import { bytes, findItem, folderName, thumbUrl } from './types';
import type { LibraryItem } from './types';

// Where folders open with one click, as there's no room or no mouse for two.
export const compact = () => matchMedia('(max-width: 960px), (pointer: coarse)').matches;
// Long names wrap after an underscore rather than in the middle of a word.
const breakable = (name: string) =>
  name.split('_').map((part, index) => (
    <Fragment key={index}>
      {index > 0 && (
        <>
          _<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));
const control = (event: MouseEvent) =>
  !!(event.target as Element).closest('input, a, .row-menu, button:not(.lib-name)');
const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ') || undefined;

// One click waits a moment, so that two don't show the details on their way.
const doubleClickMs = 300;
function useClicks() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  return {
    cancel,
    single: (event: MouseEvent, run: () => void) => {
      cancel();
      // From the keyboard, or where a tap is all there is, nothing can follow.
      if (compact() || event.detail === 0) run();
      else if (event.detail === 1) timer.current = setTimeout(run, doubleClickMs);
    },
  };
}

export function Thumbnail({ item, items }: { item: LibraryItem; items: LibraryItem[] }) {
  const source = item.thumb
    ? item
    : item.kind === 'model'
      ? items.find((entry) => entry.modelId === item.id && entry.thumb)
      : undefined;
  return source ? (
    <img className="lib-thumb" src={thumbUrl(source)} alt="" loading="lazy" draggable={false} />
  ) : (
    <span className="lib-thumb empty">{/\.([^.]+)$/.exec(item.name)?.[1]?.toUpperCase() || ''}</span>
  );
}

export function FolderRow({
  name,
  match,
  drop,
  accepts,
  facts,
  shared,
  owner,
  active,
  actions,
  open,
  details,
  menu,
  move,
}: {
  name: string;
  match?: Match | null;
  // Its path, when files from the computer can go in it, and those of the list.
  drop?: string;
  accepts?: string;
  facts: ReturnType<typeof folderFacts>;
  shared?: boolean;
  owner?: string | null;
  active?: boolean;
  actions: MenuAction[];
  open: () => void;
  details: () => void;
  menu: (at: MenuAt) => void;
  move: Move;
}) {
  const label = i18n.t('Actions for folder {{name}}', { name }),
    clicks = useClicks();
  return (
    <tr
      className={classes('lib-folder-row', active && 'lib-active')}
      data-drop-folder={drop}
      {...dragSource(accepts === undefined ? undefined : { folder: accepts })}
      {...dropTarget(accepts, move)}
      onClick={(event) => {
        if (control(event)) return;
        // Enter on the name counts as a click with no pointer.
        if (compact() || event.detail === 0) open();
        else clicks.single(event, details);
      }}
      onDoubleClick={(event) => {
        if (control(event)) return;
        clicks.cancel();
        open();
      }}
      onContextMenu={(event) => {
        clicks.cancel();
        event.preventDefault();
        event.stopPropagation();
        menu({ x: event.clientX, y: event.clientY, label, actions });
      }}
    >
      <td className="lib-check" />
      <td className="item lib-item">
        <div className="lib-row">
          <span className="lib-thumb lib-folder-icon">
            <Icon name="folder" />
          </span>
          <span className="lib-text">
            <span className="lib-title">
              <button type="button" className="lib-name" title={name}>
                <span>
                  <Highlight text={name} match={match} />
                </span>
              </button>
              {shared && (
                <span className="lib-mark" role="img" title={i18n.t('Shared')} aria-label={i18n.t('Shared')}>
                  <Icon name="people" />
                </span>
              )}
            </span>
            {owner && <span className="lib-sub">{i18n.t('From {{name}}', { name: owner })}</span>}
          </span>
        </div>
      </td>
      <td className="lib-made-for">—</td>
      <td className="nowrap lib-date">{facts.modified ? shortDate(facts.modified) : '—'}</td>
      <td className="num nowrap lib-size">{facts.count ? bytes(facts.size) : '—'}</td>
      <td className="actions">
        <div className="row-actions">
          <RowMenu label={label} actions={actions} />
        </div>
      </td>
    </tr>
  );
}

type Props = {
  item: LibraryItem;
  context: FileContext;
  // The print files listed under this model, and whether they show.
  prints?: LibraryItem[];
  expanded?: boolean;
  toggle?: () => void;
  child?: boolean;
  selected?: boolean;
  select?: () => void;
  // The one the details are about.
  active?: boolean;
  // What dragging this row moves.
  dragging?: string[];
  // Names the folder, where files of several are listed.
  showFolder?: boolean;
  // What was searched for, marked where it was found.
  query?: string;
  tags: Set<string>;
  toggleTag: (tag: string) => void;
  menu: (at: MenuAt) => void;
};
export function LibraryRow({
  item,
  context,
  prints = [],
  expanded = false,
  toggle,
  child = false,
  selected = false,
  select,
  active = false,
  dragging,
  showFolder = false,
  query = '',
  tags,
  toggleTag,
  menu,
}: Props) {
  const { mine, allowed, blocked, busy, label, start, preview, actions } = useFileActions(item, context);
  const clicks = useClicks(),
    match = findItem(item, query),
    printer = madeFor(item, prints, context.printers),
    warnings = fileWarnings(item, context.items),
    menuLabel = i18n.t('More actions for {{name}}', { name: item.name });
  const sub = [
    !mine && item.ownerName && i18n.t('From {{name}}', { name: item.ownerName }),
    showFolder && folderName(item),
    item.expiresAt && i18n.t('deleted on {{date}}', { date: shortDate(item.expiresAt) }),
  ]
    .filter(Boolean)
    .join(' · ');
  const version = `v${item.version}`,
    versionTitle = i18n.t('Version {{number}}', { number: item.version });
  return (
    <tr
      className={classes(child && 'lib-child', selected && 'lib-selected', active && 'lib-active')}
      {...dragSource(item.can?.edit && mine ? { ids: dragging || [item.id] } : undefined)}
      onClick={(event) => {
        if (control(event)) return;
        if ((event.metaKey || event.ctrlKey) && select) select();
        else clicks.single(event, () => context.details(item));
      }}
      onDoubleClick={(event) => {
        if (control(event) || event.metaKey || event.ctrlKey) return;
        clicks.cancel();
        preview();
      }}
      onContextMenu={(event) => {
        clicks.cancel();
        event.preventDefault();
        event.stopPropagation();
        menu({ x: event.clientX, y: event.clientY, label: menuLabel, actions });
      }}
    >
      <td className="lib-check">
        {select && (
          <input
            type="checkbox"
            checked={selected}
            aria-label={i18n.t('Select {{name}}', { name: item.name })}
            onChange={select}
          />
        )}
      </td>
      <td className="item lib-item">
        <div className="lib-row">
          <Thumbnail item={item} items={context.items} />
          <span className="lib-text">
            <span className="lib-title">
              <KindIcon kind={item.kind} />
              <button type="button" className="lib-name" title={item.name}>
                <span>
                  <Highlight text={item.name} match={match} show={breakable} />
                </span>
              </button>
              {(item.version || 1) > 1 &&
                (item.can?.versions && !item.modelId ? (
                  <button
                    type="button"
                    className="lib-mark"
                    title={versionTitle}
                    aria-label={versionTitle}
                    onClick={() => context.versions(item)}
                  >
                    {version}
                  </button>
                ) : (
                  <span className="lib-mark" title={versionTitle}>
                    {version}
                  </span>
                ))}
              {(item.shares || item.viaFolder) && (
                <span className="lib-mark" role="img" title={i18n.t('Shared')} aria-label={i18n.t('Shared')}>
                  <Icon name="people" />
                </span>
              )}
            </span>
            {sub && (
              <span className="lib-sub">
                <Highlight text={sub} match={match} />
              </span>
            )}
            <span className="lib-row-tags">
              {!!prints.length && toggle && (
                <button type="button" className="lib-expand" aria-expanded={expanded} onClick={toggle}>
                  <span aria-hidden="true">▸</span> {i18n.t('{{count}} print files', { count: prints.length })}
                </button>
              )}
              {(item.tags || []).map((tag) => {
                const on = tags.has(tag.toLowerCase());
                return (
                  <button
                    key={tag.toLowerCase()}
                    type="button"
                    className={`lib-tag${on ? ' on' : ''}`}
                    aria-pressed={on}
                    title={i18n.t(on ? 'Stop filtering by {{tag}}' : 'Show files tagged {{tag}}', { tag })}
                    onClick={() => toggleTag(tag)}
                  >
                    <Highlight text={tag} match={match} />
                  </button>
                );
              })}
            </span>
          </span>
        </div>
      </td>
      <td className="lib-made-for" title={printer}>
        {printer ? <Highlight text={printer} match={match} /> : '—'}
      </td>
      <td className="nowrap lib-date" title={fullDate(modified(item))}>
        {shortDate(modified(item))}
      </td>
      <td className="num nowrap lib-size">{bytes(item.size)}</td>
      <td className="actions">
        <div className="row-actions">
          {!!warnings.length && (
            <Popover
              className="btn small ghost icon lib-warn"
              label={warnings.join(' · ')}
              content={<Icon name="warning" />}
            >
              {() => warnings.map((text) => <p key={text}>{text}</p>)}
            </Popover>
          )}
          {allowed && (
            <Button
              className="lib-start"
              size="small"
              variant="primary"
              disabled={!!blocked || busy}
              title={blocked}
              onClick={start}
            >
              {label}
            </Button>
          )}
          <RowMenu label={menuLabel} actions={actions} />
        </div>
      </td>
    </tr>
  );
}
