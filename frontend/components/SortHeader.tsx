import i18n from '../i18n';

export type Sort<K extends string = string> = { by: K; desc: boolean };
export type SortValue = string | number | Date | null | undefined;

// The same column reverses; another one starts its own way.
export function nextSort<K extends string>(sort: Sort<K>, by: K, startsDesc = false): Sort<K> {
  return { by, desc: sort.by === by ? !sort.desc : startsDesc };
}

const isEmpty = (value: SortValue) =>
  value == null || value === '' || Number.isNaN(value instanceof Date ? value.getTime() : value);

// Compares what two rows show in a column. No value goes last in both directions.
export function compareValues(a: SortValue, b: SortValue, desc = false, language = i18n.language): number {
  if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b));
  const order =
    typeof a === 'string' || typeof b === 'string'
      ? String(a).localeCompare(String(b), language, { numeric: true, sensitivity: 'base' })
      : Number(a) - Number(b);
  return desc ? -order : order;
}

export type SortHeaderProps<K extends string> = {
  by: K;
  label: string;
  sort: Sort<K>;
  setSort: (sort: Sort<K>) => void;
  // For dates and sizes, where the newest or largest matters most.
  startsDesc?: boolean;
  // A right-aligned column.
  numeric?: boolean;
  className?: string;
};

// The button of a column title. With `paired`, it says whether it is the one in use, for a
// title with two of them.
export function SortButton<K extends string>({
  by,
  label,
  sort,
  setSort,
  startsDesc = false,
  paired = false,
}: Pick<SortHeaderProps<K>, 'by' | 'label' | 'sort' | 'setSort' | 'startsDesc'> & { paired?: boolean }) {
  const active = sort.by === by;
  return (
    <button
      type="button"
      className="sort-by"
      aria-pressed={paired ? active : undefined}
      onClick={() => setSort(nextSort(sort, by, startsDesc))}
    >
      {label}
      <span aria-hidden="true">{(active ? sort.desc : startsDesc) ? '↑' : '↓'}</span>
    </button>
  );
}

// A column title that sorts by it. Clicked again, it reverses the order.
// Down is A to Z, oldest or smallest first; up is the reverse.
export function SortHeader<K extends string>({
  by,
  label,
  sort,
  setSort,
  startsDesc = false,
  numeric = false,
  className,
}: SortHeaderProps<K>) {
  const active = sort.by === by;
  return (
    <th
      className={[numeric && 'num', className].filter(Boolean).join(' ') || undefined}
      aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}
    >
      <SortButton by={by} label={label} sort={sort} setSort={setSort} startsDesc={startsDesc} />
    </th>
  );
}
