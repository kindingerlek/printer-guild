import i18n from '../i18n';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { Hint, HintButton } from '../components/Tooltip';
import { Comments } from '../components/Comments';
import { Activity } from './Activity';
import { fileWarnings, fullDate, madeFor, modified, printerName, seesActivity } from './fileFacts';
import type { folderFacts } from './fileFacts';
import { useFileActions } from './fileActions';
import type { FileContext } from './fileActions';
import { sharedNames } from './folders';
import type { Grants, LibraryInfo } from './folders';
import { FolderIcon, Icon, KindIcon } from './LibrarySidebar';
import { TestBadge } from './TestBadge';
import { compact } from './LibraryRows';
import { RowMenu } from '../components/RowMenu';
import type { MenuAction } from '../components/RowMenu';
import { bytes, folderName, isSlice, sliceSummary, thumbUrl } from './types';
import type { LibraryItem } from './types';

export type DetailsTab = 'details' | 'comments' | 'activity';
// Kept by the page, so it stays the same from one file or folder to the next.
type Tabs = { tab: DetailsTab; setTab: (tab: DetailsTab) => void; hold?: Hold };
// Pinned, the panel stays open and follows what is opened or picked. Locked, it
// stays on what it shows.
export type Hold = { pinned: boolean; locked: boolean; pin: () => void; lock: () => void };
// The panel fills the page there, so it can't stay open beside it.
export const covers = () => matchMedia('(max-width: 960px)').matches;
type Fact = [label: string, value: ReactNode];
function Facts({ facts }: { facts: (Fact | false | null | undefined | '' | 0)[] }) {
  return (
    <dl className="lib-facts">
      {facts
        .filter((fact): fact is Fact => !!fact && !!fact[1])
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function Panel({
  icon,
  title,
  close,
  activity,
  comments,
  stamp,
  tab,
  setTab,
  hold,
  children,
}: Tabs & {
  icon: ReactNode;
  title: string;
  close: () => void;
  activity?: string;
  comments?: string; // of this file
  stamp: unknown;
  children: ReactNode;
}) {
  const tabs: [DetailsTab, string][] = [
    ['details', 'Details'],
    ...(comments ? [['comments', 'Comments'] as [DetailsTab, string]] : []),
    ...(activity ? [['activity', 'Activity'] as [DetailsTab, string]] : []),
  ];
  const shown = tabs.some(([id]) => id === tab) ? tab : 'details',
    button = useRef<HTMLButtonElement>(null),
    closing = useRef(close);
  // Escape is too easy to press by accident for one that was told to stay.
  closing.current = () => {
    if (covers() || !(hold?.pinned || hold?.locked)) close();
  };
  useEffect(() => {
    // It covers the page there.
    if (compact()) button.current?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open], :popover-open'))
        closing.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <aside id="lib-details" className="lib-details" aria-label={i18n.t('Details')}>
      <header>
        {icon}
        <h3>{title}</h3>
        {hold && (
          <span className="lib-hold">
            <HintButton
              variant="ghost"
              size="small"
              className="icon"
              aria-pressed={hold.locked}
              hint={i18n.t('Lock: keep showing this item')}
              aria-label={i18n.t('Lock: keep showing this item')}
              onClick={hold.lock}
            >
              <Icon name={hold.locked ? 'lock' : 'unlock'} />
            </HintButton>
            <HintButton
              variant="ghost"
              size="small"
              className="icon"
              aria-pressed={hold.pinned}
              hint={i18n.t('Pin: keep open and follow what you open')}
              aria-label={i18n.t('Pin: keep open and follow what you open')}
              onClick={hold.pin}
            >
              <Icon name="pin" />
            </HintButton>
          </span>
        )}
        <HintButton
          ref={button}
          variant="ghost"
          size="small"
          className="icon"
          hint={i18n.t('Close details')}
          aria-label={i18n.t('Close details')}
          onClick={close}
        >
          ✕
        </HintButton>
      </header>
      {tabs.length > 1 && (
        <div className="lib-tabs" role="group" aria-label={i18n.t('Details')}>
          {tabs.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={shown === id} onClick={() => setTab(id)}>
              {i18n.t(label)}
            </button>
          ))}
        </div>
      )}
      <div className="lib-details-body">
        {shown === 'details' && children}
        {shown === 'comments' && <Comments kind="file" id={comments!} />}
        {shown === 'activity' && <Activity url={activity!} stamp={stamp} />}
      </div>
    </aside>
  );
}

const grantNames = (info: LibraryInfo, grants: (Grants | undefined)[]) => {
  const all = grants.filter((entry): entry is Grants => !!entry);
  return all.length ? sharedNames(info, all) : '';
};

export function FileDetails({
  item,
  context,
  info,
  openPlace,
  close,
  ...tabs
}: Tabs & {
  item: LibraryItem;
  context: FileContext;
  info: LibraryInfo;
  openPlace: (item: LibraryItem) => void;
  close: () => void;
}) {
  const { items, printers } = context;
  const { model, mine, allowed, blocked, busy, label, start, preview, actions } = useFileActions(item, context);
  const prints = items.filter((entry) => entry.modelId === item.id),
    picture = item.thumb ? item : model ? prints.find((entry) => entry.thumb) : undefined,
    source = item.modelId ? items.find((entry) => entry.id === item.modelId) : undefined,
    others = (item.plate || []).slice(1),
    place = folderName(item) || (mine ? i18n.t('To organize') : item.access === 'all' ? '' : i18n.t('Shared with me')),
    warnings = fileWarnings(item, items);
  return (
    <Panel
      {...tabs}
      icon={<KindIcon kind={item.kind} />}
      title={item.name}
      close={close}
      activity={seesActivity(item) ? `/api/library/${encodeURIComponent(item.id)}/activity` : undefined}
      comments={item.id}
      stamp={items}
    >
      <button
        type="button"
        className="lib-picture"
        aria-label={i18n.t('Preview {{name}}', { name: item.name })}
        onClick={preview}
      >
        {picture ? (
          <img src={thumbUrl(picture)} alt="" />
        ) : (
          <span>{/\.([^.]+)$/.exec(item.name)?.[1]?.toUpperCase()}</span>
        )}
      </button>
      <div className="lib-details-actions">
        {allowed && (
          <Button variant="primary" disabled={!!blocked || busy} onClick={start}>
            {label}
          </Button>
        )}
        <a className="btn" href={`/api/library/${encodeURIComponent(item.id)}/download`}>
          {i18n.t('Download')}
        </a>
        <RowMenu label={i18n.t('More actions for {{name}}', { name: item.name })} actions={actions} />
      </div>
      {allowed && blocked && <p className="dlg-hint">{blocked}</p>}
      {warnings.map((text) => (
        <p key={text} className="dlg-hint warn">
          {text}
        </p>
      ))}
      <Facts
        facts={[
          [
            i18n.t('Type'),
            <>
              {i18n.t(model ? 'Model' : 'Print file')} {item.isTest && <TestBadge />}
            </>,
          ],
          place && [
            i18n.t('Location'),
            <button type="button" className="lib-location" onClick={() => openPlace(item)}>
              <Icon name="folder" /> {place}
            </button>,
          ],
          [i18n.t('Owner'), mine ? i18n.t('Me') : item.ownerName || i18n.t('Former member')],
          [i18n.t('Size'), bytes(item.size)],
          [i18n.t('Modified'), <DateTime value={modified(item)} focusable />],
          [i18n.t('Added'), <DateTime value={item.addedAt} focusable />],
          (item.version || 1) > 1 && [i18n.t('Version'), item.version],
          item.expiresAt && [i18n.t('File removed on'), fullDate(item.expiresAt)],
          source && [i18n.t(isSlice(item) ? 'Sliced from' : 'Model'), source.name],
          !!others.length && [i18n.t('Same plate'), others.map((part) => part.name).join(', ')],
          !!prints.length && [i18n.t('Print files'), prints.length],
          [i18n.t('Printer'), madeFor(item, prints, printers)],
          !model && [i18n.t('Material'), item.material],
          !model && item.grams && [i18n.t('Weight'), `${Math.round(item.grams)} g`],
          !model && [i18n.t('Print time'), item.estimate],
          !model && item.bedTemp != null && [i18n.t('Bed'), `${item.bedTemp}°C`],
          !model && (item.copies || 1) > 1 && [i18n.t('Copies'), item.copies],
          (item.colors?.length || 0) > 1 && [
            i18n.t('Colors'),
            <span className="lib-row-tags">
              {item.colors!.map((color) => (
                <Hint
                  key={color.index}
                  className="swatch lib-dot"
                  text={[color.material, color.grams && `${Math.round(color.grams)} g`].filter(Boolean).join(' · ')}
                  style={{ background: color.color }}
                />
              ))}
            </span>,
          ],
          [i18n.t('Slicer'), item.slicer],
          [i18n.t('Slicing settings'), sliceSummary(item)],
          !!item.sentTo?.length && [
            i18n.t('On printers'),
            item.sentTo.map((id) => printerName(printers, id)).join(', '),
          ],
          [i18n.t('Tags'), item.tags?.join(', ')],
          [i18n.t('Shared with'), grantNames(info, [item.viaFolder])],
        ]}
      />
    </Panel>
  );
}

export function FolderDetails({
  name,
  project,
  place,
  owner,
  facts,
  subfolders,
  shares,
  info,
  open,
  actions,
  activity,
  stamp,
  close,
  ...tabs
}: Tabs & {
  name: string;
  project?: boolean;
  place: string;
  owner: string;
  facts: ReturnType<typeof folderFacts>;
  subfolders: number;
  shares: Grants[];
  info: LibraryInfo;
  // Not for the folder that is open already.
  open?: () => void;
  actions: MenuAction[];
  activity?: string;
  stamp: unknown;
  close: () => void;
}) {
  return (
    <Panel
      {...tabs}
      icon={<FolderIcon project={project} />}
      title={name}
      close={close}
      activity={activity}
      stamp={stamp}
    >
      {(open || !!actions.length) && (
        <div className="lib-details-actions">
          {open && <Button onClick={open}>{i18n.t('Open')}</Button>}
          <RowMenu label={i18n.t('Actions for folder {{name}}', { name })} actions={actions} />
        </div>
      )}
      <Facts
        facts={[
          [i18n.t('Type'), i18n.t(project ? 'Project' : 'Folder')],
          [i18n.t('Location'), place],
          [i18n.t('Owner'), owner],
          [
            i18n.t('Contents'),
            [
              i18n.t('{{count}} files', { count: facts.count }),
              subfolders && i18n.t('{{count}} folders', { count: subfolders }),
            ]
              .filter(Boolean)
              .join(', '),
          ],
          !!facts.count && [i18n.t('Size'), bytes(facts.size)],
          !!facts.modified && [i18n.t('Modified'), <DateTime value={facts.modified} focusable />],
          [i18n.t('Shared with'), grantNames(info, shares)],
        ]}
      />
    </Panel>
  );
}
