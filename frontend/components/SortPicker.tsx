import i18n from '../i18n';
import { Button } from './Button';
import { Select } from './Select';
import { nextSort } from './SortHeader';
import type { Sort } from './SortHeader';

export type SortColumn<K extends string> = { by: K; label: string; startsDesc?: boolean };

// Sorting for a phone, where a table is a list without column titles. Hidden on wider screens.
export function SortPicker<K extends string>({
  columns,
  sort,
  setSort,
}: {
  columns: SortColumn<K>[];
  sort: Sort<K>;
  setSort: (sort: Sort<K>) => void;
}) {
  const direction = sort.desc ? i18n.t('Descending order') : i18n.t('Ascending order');
  return (
    <div className="sort-picker" role="group" aria-label={i18n.t('Sort by')}>
      <Select
        label={i18n.t('Sort by')}
        value={sort.by}
        pick={(by) => setSort(nextSort(sort, by, columns.find((column) => column.by === by)?.startsDesc))}
        options={columns.map(({ by, label }) => ({ id: by, text: label }))}
      />
      <Button
        aria-label={i18n.t('{{order}}. Reverse it', { order: direction })}
        onClick={() => setSort({ by: sort.by, desc: !sort.desc })}
      >
        <span aria-hidden="true">{sort.desc ? '↑' : '↓'}</span>
      </Button>
    </div>
  );
}
