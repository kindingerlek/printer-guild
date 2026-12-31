import i18n from '../i18n';
import { Chevron } from '../components/Chevron';
import { Fragment, useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import { Checkbox } from '../components/Checkbox';
import { DateTime } from '../components/DateTime';
import { Hint, HintButton } from '../components/Tooltip';
import type { MenuAt } from './ContextMenu';
import { fileWarnings, madeFor, modified, shortDate } from './fileFacts';
import type { folderFacts } from './fileFacts';
import { useFileActions } from './fileActions';
import type { FileContext } from './fileActions';
import { Highlight } from './fuzzy';
import type { Match } from './fuzzy';
import { dragSource, dropTarget } from './dragging';
import type { Dragged, Move } from './dragging';
import { FolderIcon, Icon, KindIcon } from './LibrarySidebar';
import { TestBadge } from './TestBadge';
import { Popover, RowMenu } from '../components/RowMenu';
import type { MenuAction } from '../components/RowMenu';
import { bytes, findItem, folderName, isSlice, thumbUrl } from './types';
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
  project,
  match,
  drop,
  accepts,
  selected = false,
  select,
  dragging,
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
  project?: boolean;
  match?: Match | null;
  // Its path, when files from the computer can go in it, and those of the list.
  drop?: string;
  accepts?: string;
  selected?: boolean;
  select?: () => void;
  // What a drag of this row takes.
  dragging?: Dragged;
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
      className={classes('lib-folder-row', selected && 'lib-selected', active && 'lib-active')}
      data-drop-folder={drop}
      {...dragSource(dragging)}
      {...dropTarget(accepts, move)}
      onClick={(event) => {
        if (control(event)) return;
        if ((event.metaKey || event.ctrlKey) && select) return select();
        // Enter on the name counts as a click with no pointer.
        if (compact() || event.detail === 0) open();
        else clicks.single(event, details);
      }}
      onDoubleClick={(event) => {
        if (control(event) || event.metaKey || event.ctrlKey) return;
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
      <td className="lib-check">
        {select && <Checkbox checked={selected} aria-label={i18n.t('Select {{name}}', { name })} onChange={select} />}
      </td>
      <td className="item lib-item">
        <div className="lib-row">
          <span className="lib-thumb lib-folder-icon">
            <FolderIcon project={project} />
          </span>
          <span className="lib-text">
            <span className="lib-title">
              <Hint className="lib-name-box" text={name} whenCut>
                <button type="button" className="lib-name">
                  <span>
                    <Highlight text={name} match={match} />
                  </span>
                </button>
              </Hint>
              {shared && (
                <Hint className="lib-mark" role="img" text={i18n.t('Shared')} aria-label={i18n.t('Shared')}>
                  <Icon name="people" />
                </Hint>
              )}
            </span>
            {owner && <span className="lib-sub">{i18n.t('From {{name}}', { name: owner })}</span>}
          </span>
        </div>
      </td>
      <td className="lib-made-for">—</td>
      <td className="nowrap lib-date">
        <DateTime value={facts.modified} />
      </td>
      <td className="num nowrap lib-size">{facts.count ? bytes(facts.size) : '—'}</td>
      <td className="actions">
        <div className="row-actions">
          <RowMenu label={label} actions={actions} />
        </div>
      </td>
    </tr>
  );
}

// Keeps the tests of a project out of the way.
export function TestsRow({ count, open, toggle }: { count: number; open: boolean; toggle: () => void }) {
  return (
    <tr className="lib-tests">
      <td className="lib-check" />
      <td colSpan={5}>
        <button type="button" className="lib-expand" aria-expanded={open} onClick={toggle}>
          <Chevron /> <Icon name="flask" /> {i18n.t('Tests')} ({count})
        </button>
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
  dragging?: Dragged;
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
      {...dragSource(item.can?.move ? dragging || { ids: [item.id] } : undefined)}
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
          <Checkbox checked={selected} aria-label={i18n.t('Select {{name}}', { name: item.name })} onChange={select} />
        )}
      </td>
      <td className="item lib-item">
        <div className="lib-row">
          <Thumbnail item={item} items={context.items} />
          <span className="lib-text">
            <span className="lib-title">
              <KindIcon kind={item.kind} />
              <Hint className="lib-name-box" text={item.name} whenCut>
                <button type="button" className="lib-name">
                  <span>
                    <Highlight text={item.name} match={match} show={breakable} />
                  </span>
                </button>
              </Hint>
              {(item.version || 1) > 1 &&
                (item.can?.versions && !isSlice(item) ? (
                  <Hint className="hint-box" text={versionTitle}>
                    <button
                      type="button"
                      className="lib-mark"
                      aria-label={versionTitle}
                      onClick={() => context.versions(item)}
                    >
                      {version}
                    </button>
                  </Hint>
                ) : (
                  <Hint className="lib-mark" text={versionTitle}>
                    {version}
                  </Hint>
                ))}
              {item.isTest && <TestBadge />}
              {item.viaFolder && (
                <Hint className="lib-mark" role="img" text={i18n.t('Shared')} aria-label={i18n.t('Shared')}>
                  <Icon name="people" />
                </Hint>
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
                  <Chevron /> {i18n.t('{{count}} print files', { count: prints.length })}
                </button>
              )}
              {(item.tags || []).map((tag) => {
                const on = tags.has(tag.toLowerCase());
                return (
                  <Hint
                    key={tag.toLowerCase()}
                    className="hint-box"
                    text={i18n.t(on ? 'Stop filtering by {{tag}}' : 'Show files tagged {{tag}}', { tag })}
                  >
                    <button
                      type="button"
                      className={`lib-tag${on ? ' on' : ''}`}
                      aria-pressed={on}
                      onClick={() => toggleTag(tag)}
                    >
                      <Highlight text={tag} match={match} />
                    </button>
                  </Hint>
                );
              })}
            </span>
          </span>
        </div>
      </td>
      <td className="lib-made-for">
        {printer ? (
          <Hint text={printer} whenCut>
            <span className="lib-cut">
              <Highlight text={printer} match={match} />
            </span>
          </Hint>
        ) : (
          '—'
        )}
      </td>
      <td className="nowrap lib-date">
        <DateTime value={modified(item)} />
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
            <HintButton className="lib-start" size="small" disabled={!!blocked || busy} hint={blocked} onClick={start}>
              {label}
            </HintButton>
          )}
          <RowMenu label={menuLabel} actions={actions} />
        </div>
      </td>
    </tr>
  );
}
