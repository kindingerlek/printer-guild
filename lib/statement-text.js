// What the statement shows for each entry, and its order by any column. The page writes its
// rows with this and the server sorts and pages with it, so both read the same text.
// `t` translates; `language` writes numbers and decides the alphabetical order.

// The categories every hub starts with, saved in English (lib/shared-expenses.js).
// Those people create keep the name they typed.
const BUILT_IN_CATEGORIES = [
  'Preventive maintenance',
  'Repairs',
  'Spare parts',
  'Upgrades',
  'Consumables',
  'Electricity',
  'Tools',
  'Shipping',
  'Outside services',
  'Other',
];
const SOURCES = {
  advance: 'Paid for others',
  transfer: 'Asset purchase',
  maintenance: 'Maintenance',
  part: 'Replacement part',
  filament: 'Filament',
  adjustment: 'Price adjustment',
  expense: 'Shared expense',
  payment: 'Payment',
  reversal: 'Reversal',
};

const categoryName = (name, t) => (BUILT_IN_CATEGORIES.includes(name) ? t(name) : name);
const sourceName = (kind, t) => (Object.hasOwn(SOURCES, kind) ? t(SOURCES[kind]) : categoryName(kind, t));

// `printed` is the file of a closed print, whose description the hub writes itself.
const expenseText = ({ category, label, description, printed }, t) =>
  [category && categoryName(category, t), label, printed ? t('Print: {{file}}', { file: printed }) : description]
    .filter(Boolean)
    .join(' · ');

const filamentName = (f) => [f.vendor?.name, f.material, f.name].filter(Boolean).join(' · ') || 'Filament #' + f.id;

// The ledger only has numbers and IDs. `usage` names the prints and `spools` the rolls;
// `print` gives null while the prints aren't known.
function makeNames(usage, spools, t) {
  const prints = new Map(usage?.map((row) => [row.job, row.print]));
  const filaments = new Map(spools.map((spool) => [String(spool.id), filamentName(spool.filament)]));
  return {
    spool: (id) => {
      const name = filaments.get(String(id));
      return name ? `${name} (#${id})` : t('Spool number', { id });
    },
    print: (job) => {
      if (!prints.has(job)) return null;
      const print = prints.get(job);
      return print ? print.title || t('Print removed from the log') : t('Someone else’s print');
    },
  };
}

function entryText({ detail, description }, { t, language, names }) {
  if (!detail) return description;
  if (!('type' in detail)) return detail.expense ? expenseText(detail, t) : description;
  if (detail.type === 'filament')
    return [
      names.print(detail.job) || t('Print job'),
      names.spool(detail.spool),
      (detail.mg / 1000).toLocaleString(language, { maximumFractionDigits: 3 }) + ' g',
      // A print can use the shares of several people, with an entry for each.
      detail.owner && t('owed to {{name}}', { name: detail.owner }),
    ].filter(Boolean).join(' · ');
  if (detail.type === 'adjustment') return [names.print(detail.job) || t('Print job'), names.spool(detail.spool)].join(' · ');
  if (detail.type === 'transfer' && detail.movement?.kind === 'spool') return names.spool(detail.movement.asset);
  if (detail.type === 'transfer') return detail.movement?.label || description;
  return description;
}

// By what each column shows; the same in it goes newest first. `cents` is what is owed, so
// the amount shown is its opposite, and what was paid for others shows none: it goes last.
function sortEntries(entries, { by, desc }, words) {
  const { compare } = new Intl.Collator(words.language, { numeric: true, sensitivity: 'base' });
  const shown = {
    createdAt: (row) => row.createdAt,
    partner: (row) => (row.partnerNames?.length ? row.partnerNames.join(', ') : row.username || ''),
    kind: (row) => sourceName(row.kind, words.t),
    description: (row) => entryText(row, words),
    cents: (row) => (row.kind === 'advance' ? null : -row.cents),
  }[by];
  const order = (a, b) => {
    if (a === null || b === null) return Number(a === null) - Number(b === null);
    return (typeof a === 'string' ? compare(a, b) : a - b) * (desc ? -1 : 1);
  };
  return entries
    .map((row) => ({ row, value: shown(row) }))
    .sort(
      (a, b) =>
        order(a.value, b.value) ||
        b.row.createdAt - a.row.createdAt ||
        (a.row.id < b.row.id ? 1 : a.row.id > b.row.id ? -1 : 0)
    )
    .map(({ row }) => row);
}

module.exports = { BUILT_IN_CATEGORIES, categoryName, entryText, expenseText, filamentName, makeNames, sortEntries, sourceName };
