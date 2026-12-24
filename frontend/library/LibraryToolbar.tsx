import i18n from '../i18n';
import type { ReactNode } from 'react';
import { Select } from '../components/Select';
import { Icon } from './LibrarySidebar';
import { Popover } from '../components/RowMenu';
import type { LibraryKind } from './types';

export function LibraryToolbar({
  query,
  setQuery,
  kind,
  setKind,
  tagNames,
  tags,
  toggleTag,
  children,
}: {
  query: string;
  setQuery: (value: string) => void;
  kind: LibraryKind;
  setKind: (value: LibraryKind) => void;
  tagNames: string[];
  tags: Set<string>;
  toggleTag: (tag: string) => void;
  // Shown after the filters.
  children?: ReactNode;
}) {
  const active = tagNames.filter((tag) => tags.has(tag.toLowerCase()));
  return (
    <div className="lib-filters">
      <div className="lib-toolbar">
        <input
          type="search"
          aria-label={i18n.t('Search')}
          placeholder={i18n.t('Search files, tags and folders')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Select<LibraryKind>
          label={i18n.t('Type')}
          value={kind}
          pick={setKind}
          active={kind !== 'all'}
          options={[
            { id: 'all', text: i18n.t('All types'), icon: <Icon name="file" /> },
            { id: 'model', text: i18n.t('Models'), icon: <Icon name="model" /> },
            { id: 'print', text: i18n.t('Print files'), icon: <Icon name="print" /> },
          ]}
        />
        {!!tagNames.length && (
          <Popover
            className="btn"
            label={i18n.t('Filter by tag')}
            content={`${i18n.t('Tags')}${active.length ? ` (${active.length})` : ''} ▾`}
          >
            {() =>
              tagNames.map((tag) => (
                <label key={tag.toLowerCase()} className="check">
                  <input type="checkbox" checked={tags.has(tag.toLowerCase())} onChange={() => toggleTag(tag)} />
                  {tag}
                </label>
              ))
            }
          </Popover>
        )}
        {children}
      </div>
      {!!active.length && (
        <div className="lib-active-tags">
          {active.map((tag) => (
            <button
              key={tag.toLowerCase()}
              type="button"
              className="lib-tag on"
              title={i18n.t('Stop filtering by {{tag}}', { tag })}
              aria-label={i18n.t('Stop filtering by {{tag}}', { tag })}
              onClick={() => toggleTag(tag)}
            >
              {tag} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
