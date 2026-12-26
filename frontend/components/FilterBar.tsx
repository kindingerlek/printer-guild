import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { Button } from './Button';

export type FilterSearch = {
  value: string;
  onChange: (value: string) => void;
  // What is searched, such as "Search files and folders".
  label?: string;
};
export type FilterChip = { key: string; label: string; remove: () => void };

export type FilterBarProps = {
  search?: FilterSearch;
  // One Select per filter.
  children?: ReactNode;
  // Other actions, after the filters.
  actions?: ReactNode;
  // The filters in use.
  chips?: FilterChip[];
  onClear?: () => void;
  // How many results there are.
  count?: number;
};

// The one bar above a list. On a phone only the search stays, and the rest opens
// from a button.
export function FilterBar({ search, children, actions, chips = [], onClear, count }: FilterBarProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const label = search?.label || i18n.t('Search');
  return (
    <div className="filter-bar">
      <div className="filter-row">
        {search && (
          <input
            type="search"
            className="filter-search"
            aria-label={label}
            placeholder={label}
            value={search.value}
            onChange={(event) => search.onChange(event.target.value)}
          />
        )}
        {(children || actions) && (
          <>
            <Button
              className="filter-toggle"
              aria-expanded={open}
              aria-controls={id}
              onClick={() => setOpen((before) => !before)}
            >
              {i18n.t('Filters')}
              {!!chips.length && <span className="filter-number">{chips.length}</span>}
            </Button>
            <div id={id} className={`filter-rest${open ? ' open' : ''}`}>
              {children}
              {actions}
            </div>
          </>
        )}
      </div>
      {(!!chips.length || count !== undefined) && (
        <div className="filter-status">
          {count !== undefined && (
            <span className="filter-count" role="status">
              {i18n.t('{{count}} results', { count })}
            </span>
          )}
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="filter-chip"
              aria-label={i18n.t('Remove filter: {{name}}', { name: chip.label })}
              onClick={chip.remove}
            >
              {chip.label} <span aria-hidden="true">✕</span>
            </button>
          ))}
          {!!chips.length && onClear && (
            <Button size="small" variant="ghost" onClick={onClear}>
              {i18n.t('Clear filters')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
