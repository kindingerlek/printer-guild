import { sortedBy } from './types';
import type { LibrarySort } from './types';

// A column title that sorts by it. Clicked again, it reverses the order.
// Down is A to Z, oldest or smallest first; up is the reverse.
export function SortHeader({
  by,
  label,
  sort,
  setSort,
  className,
}: {
  by: LibrarySort['by'];
  label: string;
  sort: LibrarySort;
  setSort: (sort: LibrarySort) => void;
  className?: string;
}) {
  const active = sort.by === by;
  return (
    <th className={className} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button
        type="button"
        className="lib-sort-by"
        onClick={() => setSort(active ? { by, desc: !sort.desc } : sortedBy(by))}
      >
        {label}
        <span aria-hidden="true">{(active ? sort.desc : sortedBy(by).desc) ? '↑' : '↓'}</span>
      </button>
    </th>
  );
}
