import i18n from '../i18n';
import { Chevron } from '../components/Chevron';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { FieldControlProps } from '../components/Field';
import { Highlight, fuzzyMatch } from './fuzzy';
import { FolderIcon, Icon } from './LibrarySidebar';

// A folder, a project or a folder of one. Only the last two can be picked.
export type ProjectPlace = {
  id: string;
  name: string;
  // The one it's inside, null at the top.
  parent: string | null;
  // The whole path, for the search.
  path: string;
  project?: boolean;
  pick: boolean;
  owner?: string | null;
  // Stands for no project, or for what others shared.
  icon?: 'loose' | 'people';
};

// Those on screen: the open branches or, in a search, what matches.
export function visiblePlaces(places: ProjectPlace[], open: Set<string>, query: string) {
  if (query.trim())
    return places
      .filter(({ pick }) => pick)
      .map((place) => ({ place, depth: 0, match: fuzzyMatch([place.name, place.path], query) }))
      .filter(({ match }) => match)
      .sort((a, b) => Number(b.match!.exact) - Number(a.match!.exact));
  const rows: { place: ProjectPlace; depth: number; match: ReturnType<typeof fuzzyMatch> }[] = [];
  const add = (parent: string | null, depth: number) => {
    for (const place of places)
      if (place.parent === parent) {
        rows.push({ place, depth, match: null });
        if (open.has(place.id)) add(place.id, depth + 1);
      }
  };
  add(null, 0);
  return rows;
}
const above = (places: ProjectPlace[], id: string) => {
  const found: string[] = [];
  for (let at = places.find((place) => place.id === id)?.parent; at;) {
    found.push(at);
    const up: string = at;
    at = places.find((place) => place.id === up)?.parent;
  }
  return found;
};

// Projects as a tree of folders, with a search.
export function ProjectExplorer({
  places,
  value,
  pick,
  enter,
  expanded,
  control,
}: {
  places: ProjectPlace[];
  // The place picked, or null.
  value: string | null;
  pick: (id: string) => void;
  // Told which folder was opened last.
  enter?: (id: string) => void;
  // Starts with everything open.
  expanded?: boolean;
  control: FieldControlProps;
}) {
  const [query, setQuery] = useState(''),
    // Folders start open, to show their projects.
    [open, setOpen] = useState(
      () =>
        new Set([
          ...places.filter((place) => expanded || !place.pick).map(({ id }) => id),
          ...above(places, value || ''),
        ])
    ),
    [at, setAt] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const rows = visiblePlaces(places, open, query),
    parents = new Set(places.map(({ parent }) => parent)),
    searching = !!query.trim();
  // The one row Tab stops at; the arrows go to the others.
  const stop = [at, value].find((id) => rows.some(({ place }) => place.id === id)) ?? rows[0]?.place.id;
  const focus = (id?: string) => {
    if (id === undefined) return;
    setAt(id);
    list.current
      ?.querySelectorAll<HTMLElement>('[role=treeitem]')
      [rows.findIndex(({ place }) => place.id === id)]?.focus();
  };
  const toggle = (id: string, on = !open.has(id)) => {
    setOpen((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    if (on) enter?.(id);
  };
  const use = (place: ProjectPlace) => {
    setAt(place.id);
    if (place.pick) pick(place.id);
    else if (parents.has(place.id)) toggle(place.id);
  };
  const keys = (event: KeyboardEvent, place: ProjectPlace) => {
    const index = rows.findIndex((row) => row.place.id === place.id),
      branch = !searching && parents.has(place.id);
    const go: Record<string, () => void> = {
      ArrowDown: () => focus(rows[index + 1]?.place.id),
      ArrowUp: () => (index ? focus(rows[index - 1].place.id) : document.getElementById(control.id)?.focus()),
      Home: () => focus(rows[0].place.id),
      End: () => focus(rows[rows.length - 1].place.id),
      ArrowRight: () => branch && (open.has(place.id) ? focus(rows[index + 1]?.place.id) : toggle(place.id, true)),
      ArrowLeft: () =>
        branch && open.has(place.id)
          ? toggle(place.id, false)
          : !searching && place.parent !== null && focus(place.parent),
      Enter: () => use(place),
      ' ': () => use(place),
    };
    if (!go[event.key]) return;
    event.preventDefault();
    go[event.key]();
  };
  // The one picked is in sight from the start.
  useEffect(() => {
    // In braces: newer browsers return a promise, which React would take for a cleanup.
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div className="px">
      <input
        {...control}
        type="search"
        placeholder={i18n.t('Search projects and folders')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            focus(rows[0]?.place.id);
          } else if (event.key === 'Enter') {
            // Picks the first found, and doesn't send the form.
            event.preventDefault();
            if (searching && rows[0]) use(rows[0].place);
          }
        }}
      />
      {rows.length ? (
        <ul ref={list} className="px-list" role="tree" aria-label={i18n.t('Projects')}>
          {rows.map(({ place, depth, match }) => {
            const branch = !searching && parents.has(place.id),
              picked = place.pick && place.id === value,
              up = searching ? place.path.split('/').slice(0, -1).join('/') : '',
              sub = [up, place.owner && i18n.t('From {{name}}', { name: place.owner })].filter(Boolean).join(' · ');
            return (
              <li
                key={place.id}
                role="treeitem"
                className={['px-row', picked && 'on'].filter(Boolean).join(' ')}
                aria-level={depth + 1}
                aria-expanded={branch ? open.has(place.id) : undefined}
                aria-selected={place.pick ? picked : undefined}
                tabIndex={place.id === stop ? 0 : -1}
                style={{ paddingLeft: `calc(var(--s-8) + ${depth * 18}px)` }}
                onFocus={() => setAt(place.id)}
                onClick={() => use(place)}
                onKeyDown={(event) => keys(event, place)}
              >
                <span
                  className="px-twist"
                  aria-hidden="true"
                  onClick={(event) => {
                    if (!branch) return;
                    event.stopPropagation();
                    toggle(place.id);
                  }}
                >
                  {branch && <Chevron />}
                </span>
                {place.icon ? <Icon name={place.icon} /> : <FolderIcon project={place.project} />}
                <span className="px-text">
                  <span>
                    <Highlight text={place.name} match={match} />
                  </span>
                  {sub && (
                    <span className="lib-sub">
                      <Highlight text={sub} match={match} />
                    </span>
                  )}
                </span>
                {picked && <Icon name="check" />}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-none" role="status">
          {i18n.t(searching ? 'No project matches.' : 'No projects yet.')}
        </p>
      )}
    </div>
  );
}
