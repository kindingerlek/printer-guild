import i18n from '../i18n';
import { Chevron } from '../components/Chevron';
import type { ReactNode } from 'react';
import { Checkbox } from '../components/Checkbox';
import { FilterBar } from '../components/FilterBar';
import { Popover } from '../components/RowMenu';
import { Select } from '../components/Select';
import { Icon } from './LibrarySidebar';
import type { LibraryKind } from './types';

const kinds = { model: 'Models', print: 'Print files', test: 'Tests' };

export function LibraryToolbar({
  query,
  setQuery,
  kind,
  setKind,
  tagNames,
  tags,
  toggleTag,
  clear,
  count,
  children,
}: {
  query: string;
  setQuery: (value: string) => void;
  kind: LibraryKind;
  setKind: (value: LibraryKind) => void;
  tagNames: string[];
  tags: Set<string>;
  toggleTag: (tag: string) => void;
  clear: () => void;
  // How many files the search and filters found.
  count?: number;
  // Shown after the filters, on a phone too.
  children?: ReactNode;
}) {
  const active = tagNames.filter((tag) => tags.has(tag.toLowerCase()));
  return (
    <div className="lib-toolbar">
      <FilterBar
        search={{ value: query, onChange: setQuery, label: i18n.t('Search files, tags and folders') }}
        chips={[
          ...(kind === 'all' ? [] : [{ key: 'kind', label: i18n.t(kinds[kind]), remove: () => setKind('all') }]),
          ...active.map((tag) => ({ key: `tag-${tag.toLowerCase()}`, label: tag, remove: () => toggleTag(tag) })),
        ]}
        onClear={clear}
        count={count}
      >
        <Select<LibraryKind>
          label={i18n.t('Type')}
          value={kind}
          pick={setKind}
          active={kind !== 'all'}
          options={[
            { id: 'all', text: i18n.t('All types'), icon: <Icon name="file" /> },
            { id: 'model', text: i18n.t(kinds.model), icon: <Icon name="model" /> },
            { id: 'print', text: i18n.t(kinds.print), icon: <Icon name="print" /> },
            { id: 'test', text: i18n.t(kinds.test), icon: <Icon name="flask" /> },
          ]}
        />
        {!!tagNames.length && (
          <Popover
            className="btn"
            label={i18n.t('Filter by tag')}
            content={
              <>
                {i18n.t('Tags')}
                {!!active.length && ` (${active.length})`} <Chevron down />
              </>
            }
          >
            {() =>
              tagNames.map((tag) => (
                <Checkbox
                  key={tag.toLowerCase()}
                  label={tag}
                  checked={tags.has(tag.toLowerCase())}
                  onChange={() => toggleTag(tag)}
                />
              ))
            }
          </Popover>
        )}
      </FilterBar>
      {children}
    </div>
  );
}
