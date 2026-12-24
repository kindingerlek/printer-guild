import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { askConfirm } from '../components/askConfirm';
import { Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { PersonSelect } from '../components/PersonSelect';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { currencySymbol, parseMoney } from '../currency';
import i18n from '../i18n';
import { assetOptions, categoryName } from './labels';
import { MoneyField } from './MoneyField';
import { useNames } from './names';
import { newId } from './requestId';
import { money } from './types';

type Kind = 'none' | 'printer' | 'spool';
type Member = { id: string; weight: string };
type Partner = { id: string; username: string };
type Category = { id: string; name: string; scopes: Kind[] };
type Asset = { kind: Kind; id: string; label: string; revision?: number; ownership: Member[]; remaining?: Member[] };
type Options = { partners: Partner[]; assets: Asset[]; categories: Category[] };
const labels = { none: 'No asset', printer: 'Printer', spool: 'Spool' };
const kinds = Object.keys(labels) as Kind[];
declare global {
  interface Window {
    splitExpense: (total: number, members: Member[]) => { id: string; cents: number }[];
    sameAllocation: (a: Member[], b: Member[]) => boolean;
  }
}

const forKind = (categories: Category[], kind: Kind) =>
  categories.filter((c) => !c.scopes.length || c.scopes.includes(kind));

// Creating and deleting categories, away from the choice of one.
function CategoryManager({
  kind,
  items,
  value,
  choose,
  update,
}: {
  kind: Kind;
  items: Category[];
  value: string;
  choose: (id: string) => void;
  update: (list: Category[]) => void;
}) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<Kind[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(body: object) {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ created?: Category; categories: Category[] }>('/api/expense-categories', 'POST', body);
      update(result.categories);
      return result;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    const typed = name.trim();
    if (busy) return;
    if (!typed) return setError(i18n.t('Fill in this field'));
    // Typing the name of one that exists picks it, also when it's shown translated.
    const same = items.find((c) => categoryName(c.name).toLowerCase() === typed.toLowerCase());
    const result = same ? { created: same } : await save({ action: 'create', name: typed, scopes });
    if (!result?.created) return;
    if (!result.created.scopes.length || result.created.scopes.includes(kind)) choose(result.created.id);
    setName('');
    setScopes([]);
    setError('');
  }
  async function remove(item: Category) {
    const shown = categoryName(item.name);
    if (
      !(await askConfirm({
        title: i18n.t('Delete {{name}}?', { name: shown }),
        message: i18n.t('Existing entries will keep this category. This can’t be undone.'),
        action: i18n.t('Delete'),
        danger: true,
      }))
    )
      return;
    if ((await save({ action: 'remove', id: item.id })) && item.id === value) choose('');
  }
  return (
    <details className="category-manager">
      <summary>{i18n.t('Create or delete categories')}</summary>
      <div className="category-menu">
        <Field label={i18n.t('New category')} error={error}>
          <input
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault(); // it would save the expense
              void create();
            }}
          />
        </Field>
        <p className="finance-caption">
          {i18n.t('Choose where to use this category. Leave all unchecked for global use.')}
        </p>
        <div className="category-scopes">
          {kinds.map((s) => (
            <Checkbox
              key={s}
              label={i18n.t(labels[s])}
              checked={scopes.includes(s)}
              onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((k) => k !== s))}
            />
          ))}
        </div>
        <Button disabled={busy} onClick={() => void create()}>
          {i18n.t('Create category')}
        </Button>
        <ul className="category-list">
          {items.map((c) => (
            <li key={c.id}>
              <span>{categoryName(c.name)}</span>
              <RowActions
                label={i18n.t('More actions for {{name}}', { name: categoryName(c.name) })}
                more={[{ label: i18n.t('Delete'), danger: true, disabled: busy, run: () => void remove(c) }]}
              />
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

// Only the maintenance form still uses it; new code uses parseMoney.
export function parseAmount(value: string) {
  const raw = value
    .trim()
    .replace(/^(R\$|US\$|\$|€|£)\s*/, '')
    .trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(raw) && !/^\d+\.\d{1,2}$/.test(raw)) return 0;
  const [whole, decimal = ''] = (/^\d+\.\d{1,2}$/.test(raw) ? raw : raw.replace(/\./g, '').replace(',', '.')).split(
    '.'
  );
  const cents = Number(whole + decimal.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : 0;
}

const fields = ['description', 'kind', 'asset', 'categoryId', 'paidBy', 'amount', 'reason'] as const;

export function ExpenseDialog({
  initial,
  close,
  registered,
  initialPartners = [],
}: {
  initial?: { kind: Kind; id: string };
  close: () => void;
  registered: () => void;
  initialPartners?: Partner[];
}) {
  const [options, setOptions] = useState<Options>({ partners: initialPartners, assets: [], categories: [] });
  const [kind, setKind] = useState<Kind>(initial?.kind || 'none');
  const [id, setId] = useState(initial?.id || '');
  const [criterion, setCriterion] = useState<'ownership' | 'remaining'>('ownership');
  const [category, setCategory] = useState('');
  const [weights, setWeights] = useState<Record<string, string> | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<Partial<Record<(typeof fields)[number], string>>>({});
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => {
    let active = true;
    api<Options>('/api/expense-options')
      .then((data) => {
        if (active) {
          setOptions(data);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const names = useNames({ spools: kind === 'spool' });
  const categories = forKind(options.categories, kind);
  const target = options.assets.find((a) => a.kind === kind && a.id === id);
  const suggested =
    kind === 'none' ? options.partners.map((p) => ({ id: p.id, weight: '1' })) : target?.[criterion] || [];
  const eligible = suggested.length > 0 && suggested.every((m) => options.partners.some((p) => p.id === m.id));
  const values = weights ?? Object.fromEntries(suggested.map((m) => [m.id, m.weight]));
  const members = options.partners
    .map((p) => ({ id: p.id, weight: (values[p.id] || '').trim().replace(',', '.') }))
    .filter((m) => m.weight);
  const total = parseMoney(amount) || 0;
  const weightSum = members.reduce((sum, m) => sum + Number(m.weight), 0);
  let changed = false,
    invalid = false;
  const shares = new Map<string, number>();
  if (loaded && eligible && members.length) {
    try {
      for (const m of window.splitExpense(total, members)) shares.set(m.id, m.cents);
      changed = !window.sameAllocation(members, suggested);
    } catch {
      invalid = true;
    }
  }
  function reset() {
    setWeights(null);
    setReason('');
    setError('');
  }
  // What the fields can't tell by themselves.
  const problem = !loaded
    ? ''
    : !options.partners.length
      ? i18n.t('No partners yet. An admin can enable Partner in Settings → Users.')
      : !eligible && (kind === 'none' || id)
        ? i18n.t('Check partners and asset ownership')
        : '';
  async function submit(form: HTMLFormElement) {
    if (!loaded || busy) return;
    const found = checkFields(form, fields);
    setErrors(found);
    if (Object.keys(found).length || !eligible || invalid || !members.length || !total) return;
    const data = {
      description: new FormData(form).get('description'),
      paidBy: new FormData(form).get('paidBy'),
      totalCents: total,
      kind,
      asset: target?.id ?? null,
      revision: target?.revision,
      criterion,
      categoryId: category,
      members,
      suggested,
      reason: changed ? reason.trim() : '',
    };
    const key = JSON.stringify(data);
    if (request.current?.key !== key) request.current = { key, id: newId() };
    setBusy(true);
    setError('');
    try {
      await api('/api/expenses', 'POST', { ...data, requestId: request.current.id });
      if (initial)
        window.dispatchEvent(new CustomEvent('hub:toast', { detail: { message: i18n.t('Entry recorded') } }));
      registered();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal size="medium" title={i18n.t('Shared expense')} onClose={close} busy={busy}>
      <Modal.Body>
        <form
          className="form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <Field label={i18n.t('Description')} error={errors.description}>
            <input name="description" required maxLength={200} />
          </Field>
          <div className="form-row">
            <Field label={i18n.t('Asset type')} error={errors.kind}>
              <Select
                name="kind"
                value={kind}
                options={kinds.map((k) => ({ id: k, text: i18n.t(labels[k]) }))}
                pick={(next) => {
                  setKind(next);
                  setId('');
                  setCriterion('ownership');
                  setCategory('');
                  reset();
                }}
              />
            </Field>
            {kind !== 'none' && (
              <Field label={i18n.t(labels[kind])} error={errors.asset}>
                <Select
                  name="asset"
                  required
                  value={id}
                  options={assetOptions(
                    options.assets
                      .filter((a) => a.kind === kind)
                      .map((a) => ({ id: a.id, label: kind === 'spool' ? names.spool(a.id) : a.label }))
                  )}
                  pick={(next) => {
                    setId(next);
                    reset();
                  }}
                />
              </Field>
            )}
          </div>
          {kind === 'spool' && (
            <Field label={i18n.t('Allocation basis')}>
              <Select
                value={criterion}
                options={[
                  { id: 'ownership', text: i18n.t('Current ownership before consumption') },
                  { id: 'remaining', text: i18n.t('Remaining grams') },
                ]}
                pick={(next) => {
                  setCriterion(next as typeof criterion);
                  reset();
                }}
              />
            </Field>
          )}
          <div>
            <Field label={i18n.t('Category')} error={errors.categoryId}>
              <Select
                name="categoryId"
                required
                value={category}
                placeholder={i18n.t('Select a category')}
                options={categories.map((c) => ({ id: c.id, text: categoryName(c.name) }))}
                pick={setCategory}
              />
            </Field>
            <CategoryManager
              key={kind}
              kind={kind}
              items={categories}
              value={category}
              choose={setCategory}
              update={(list) => setOptions((old) => ({ ...old, categories: list }))}
            />
          </div>
          <div className="form-row">
            <Field label={i18n.t('Paid by')} error={errors.paidBy}>
              <PersonSelect name="paidBy" required people={options.partners} placeholder={i18n.t('Select a member')} />
            </Field>
            <MoneyField
              label={i18n.t('Total, in {{currency}}', { currency: currencySymbol() })}
              name="amount"
              value={amount}
              onChange={setAmount}
              error={errors.amount}
            />
          </div>
          {problem && (
            <p className="err" role="alert">
              {problem}
            </p>
          )}
          <fieldset className="finance-members">
            <legend>{i18n.t('Member weights')}</legend>
            <p className="finance-caption">{i18n.t('Leave blank to exclude a member.')}</p>
            <div className="finance-weights-wrap">
              <table className="table finance-weights">
                <thead>
                  <tr>
                    <th>{i18n.t('Member name')}</th>
                    <th className="num">{i18n.t('Ownership share')}</th>
                    <th className="num">{i18n.t('Weight')}</th>
                    <th className="num">{i18n.t('Computed value')}</th>
                  </tr>
                </thead>
                <tbody>
                  {options.partners.map((p) => (
                    <tr key={p.id} onClick={(event) => event.currentTarget.querySelector('input')?.focus()}>
                      <td>
                        <Person name={p.username} id={p.id} />
                      </td>
                      <td className="num">
                        {!invalid && values[p.id] && weightSum
                          ? new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 2 }).format(
                              Number(values[p.id].replace(',', '.')) / weightSum
                            )
                          : '—'}
                      </td>
                      <td>
                        <input
                          inputMode="decimal"
                          aria-label={i18n.t('Weight for {{name}}', { name: p.username })}
                          value={values[p.id] || ''}
                          onChange={(e) => setWeights({ ...values, [p.id]: e.target.value })}
                        />
                      </td>
                      <td className="num finance-share">
                        {total && shares.has(p.id) ? money(shares.get(p.id)!) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {invalid && (
              <p className="err" role="alert">
                {i18n.t('Enter positive weights with up to nine decimal places.')}
              </p>
            )}
            {loaded && eligible && !members.length && (
              <p className="err" role="alert">
                {i18n.t('Give at least one member a weight.')}
              </p>
            )}
            {weights && (
              <Button size="small" onClick={reset}>
                {i18n.t('Restore suggested weights')}
              </Button>
            )}
          </fieldset>
          {changed && (
            <Field label={i18n.t('Reason for changing the allocation')} error={errors.reason}>
              <input
                name="reason"
                required
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={!loaded || busy}>
              {i18n.t('Record expense')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
