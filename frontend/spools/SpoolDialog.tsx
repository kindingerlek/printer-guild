import { Person } from '../components/Avatar';
import type { Report } from './SpoolsPage';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Checkbox } from '../components/Checkbox';
import { Checked, Field, FieldError } from '../components/Field';
import { Modal } from '../components/Modal';
import { Wizard } from '../components/Wizard';
import type { Stage } from '../components/Wizard';
import { filamentName } from '../../lib/statement-text';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { SegmentedControl } from '../components/SegmentedControl';
import { Select } from '../components/Select';
import { HelpTip } from '../components/Tooltip';
import { askDiscard } from '../components/leaveGuard';
import { useLeaveGuard } from '../components/useLeaveGuard';
import { FilamentColor } from './FilamentInventory';
import type { User } from '../types';
import { formatMoney as money, moneyInput } from '../currency';
import { RichText } from '../richtext/RichText';
import { PersonSelect } from '../components/PersonSelect';
import { MaterialSelect, NameSelect } from './NameSelect';
import { SpoolAccess, type Access } from './SpoolAccess';
import { BED, EXTRUDER } from './temperatures';
import { FieldErrors } from '../components/Field';

export type Vendor = { id: number; name: string; comment?: string; empty_spool_weight?: number };
export type Filament = {
  id: number;
  name?: string;
  material?: string;
  density?: number;
  diameter?: number;
  vendor?: Vendor;
  article_number?: string;
  weight?: number;
  spool_weight?: number;
  color_hex?: string;
  settings_extruder_temp?: number;
  settings_bed_temp?: number;
};
export type InventorySpool = {
  buyers?: { id: string; username: string }[];
  id: number;
  filament: Filament;
  initial_weight?: number;
  remaining_weight?: number;
  spool_weight?: number;
  location?: string;
  lot_nr?: string;
  price?: number;
  purchase?: string; // a link or an address
  comment?: string;
  first_used?: string;
  last_used?: string;
  archived: boolean;
  private?: boolean;
  free?: boolean; // costs nothing to print with
  hidden?: boolean; // private, and here only to name someone's own charges
  may?: { edit: boolean; visibility: boolean; price: boolean };
};
export { filamentName };
export function spoolFields(s?: InventorySpool) {
  const initial = String(s?.initial_weight ?? s?.filament.weight ?? s?.remaining_weight ?? 1000);
  return {
    filamentId: String(s?.filament.id ?? ''),
    initialWeight: initial,
    remainingWeight: String(s?.remaining_weight ?? initial),
    spoolWeight: String(s?.spool_weight ?? ''),
    price: String(s?.price ?? ''),
    location: s?.location ?? '',
    lotNumber: s?.lot_nr ?? '',
    comment: s?.comment ?? '',
    purchase: s?.purchase ?? '',
    firstUsed: s?.first_used?.slice(0, 10) ?? '',
    lastUsed: s?.last_used?.slice(0, 10) ?? '',
  };
}
export function SpoolDialog({
  users,
  buyers = users,
  locations = [],
  close,
  registered,
  link,
  existing,
  current = [],
  preset,
}: {
  users: User[];
  buyers?: User[];
  locations?: (string | undefined)[]; // those in the inventory
  close: () => void;
  registered: (id?: number, waiting?: boolean) => void;
  preset?: Filament;
  link?: InventorySpool;
  existing?: NonNullable<Report['contributions']>[number];
  current?: Report['reserves'];
}) {
  const t = (key: string) => i18n.t(key);
  const [fields, setFields] = useState(() => {
    const fields = spoolFields(link);
    if (existing)
      return { ...fields, price: '', remainingWeight: String(current.reduce((sum, r) => sum + r.remaining, 0) / 1000) };
    if (!preset) return fields;
    const grams = String(preset.weight ?? 1000);
    return {
      ...fields,
      filamentId: String(preset.id),
      initialWeight: grams,
      remainingWeight: grams,
      spoolWeight: String(preset.spool_weight ?? ''),
    };
  });
  const [custom, setCustom] = useState({
    name: '',
    manufacturer: '',
    material: 'PLA',
    density: '1.24',
    diameter: '1.75',
    extruder_temp: '',
    bed_temp: '',
    color: '#3682bf',
  });
  const [filaments, setFilaments] = useState<Filament[]>([]);
  const candidates = users.length ? users : buyers.filter((user) => user.role !== 'viewer');
  const [buyerId, setBuyerId] = useState(candidates.length === 1 ? candidates[0].id : '');
  const selectBuyer = !link;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<number>();
  const [existingShares, setExistingShares] = useState(String(existing?.shares ?? ''));
  const [existingValue, setExistingValue] = useState('');
  type Allocation = { id: string; remaining: number; paid: number; basis: number }[];
  const [preview, setPreview] = useState<Allocation>();
  const [waits, setWaits] = useState(false); // for the owners it takes filament from
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [byShares, setByShares] = useState(existing?.shares != null);
  const [quotas, setQuotas] = useState<Record<string, string>>({});
  const [access, setAccess] = useState<Access>('');
  const [initial] = useState({ fields, custom, buyerId });
  const [markedFree, setMarkedFree] = useState(false); // what was typed is kept, in case it's unmarked
  // With partners, the price of a new spool is what they paid. Without them, it is typed.
  const partnersPay = !link && users.length > 0;
  // Free to use: nobody owes anything for printing with it, so there is nothing to share.
  const typed = byShares ? quotas : amounts;
  const cents = (value?: string) => Math.round(Number(value || 0) * 100);
  const paid = byShares ? cents(fields.price) : Object.values(typed).reduce((sum, value) => sum + cents(value), 0);
  const free = partnersPay ? markedFree : !link && fields.price !== '' && Number(fields.price) === 0;
  const values = free ? {} : typed;
  const contributing = Object.values(typed).some(Boolean);
  // Once the spool is saved, only its contributions can still be lost.
  const dirty =
    contributing ||
    (!created &&
      (fields !== initial.fields ||
        custom !== initial.custom ||
        buyerId !== initial.buyerId ||
        !!access ||
        markedFree));
  useLeaveGuard(!!link && dirty, busy);
  const owners = users
    .filter((u) => Number(values[u.id]) > 0)
    .map(({ id }) => ({ id, weight: String(Number(values[id])) }));
  const total = free
    ? 0
    : byShares
      ? Math.round(Number(fields.price) * 100)
      : owners.reduce((sum, o) => sum + Math.round(Number(o.weight) * 100), 0);
  const purchasePrice = free ? 0 : owners.length && (!byShares || fields.price !== '') ? total / 100 : fields.price;
  const grams = Number(Number(fields.remainingWeight).toFixed(3));
  const weights = byShares
    ? owners
    : owners.map((o) => ({ id: o.id, weight: String(Math.round(Number(o.weight) * 100)) }));
  const validWeights =
    Number.isSafeInteger(total) &&
    total >= 0 &&
    grams >= 0 &&
    grams <= 100000 &&
    weights.length > 0 &&
    weights.every((o) => /^\d{1,18}(?:\.\d{1,9})?$/.test(o.weight) && Number(o.weight) > 0);
  const reserves = validWeights ? window.splitExpense(Math.round(grams * 1000), weights) : [];
  const costs = !validWeights
    ? []
    : byShares
      ? window.splitExpense(total, weights)
      : weights.map((o) => ({ id: o.id, cents: Number(o.weight) }));
  useEffect(() => {
    if (link) return;
    let active = true;
    api<Filament[]>('/api/spoolman/filaments')
      .then((list) => {
        if (active) setFilaments(list);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [link]);
  const isCustom = fields.filamentId === 'new';
  const selected =
    filaments.find((f) => String(f.id) === fields.filamentId) ??
    (String(preset?.id) === fields.filamentId ? preset : undefined);
  const title = link ? 'Add contributions' : 'Register spool';
  function field(
    key: keyof typeof fields,
    label: string,
    type = 'text',
    options: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) {
    return (
      <Field label={t(label)}>
        <input
          name={key}
          type={type}
          value={fields[key]}
          {...options}
          onChange={(e) => {
            const value = e.target.value;
            setFields({
              ...fields,
              [key]: value,
              ...(key === 'initialWeight' && fields.remainingWeight === fields.initialWeight
                ? { remainingWeight: value }
                : {}),
            });
          }}
        />
      </Field>
    );
  }
  const weight = { min: 0, max: 100000, step: 'any' };
  const chosen = (
    <strong>
      {isCustom
        ? [custom.manufacturer, custom.material, custom.name].filter(Boolean).join(' · ')
        : selected && filamentName(selected)}
    </strong>
  );
  function checkPurchase() {
    if (!link && !created && !buyerId) return t('Select a buyer');
    if (owners.length && grams < 0.001) return t('Contributions require at least 0.001 g remaining.');
    if (owners.length && (!validWeights || (!existing && reserves.some((r) => !r.cents))))
      return t('Reserve below one milligram');
    if (link && !owners.length) return t('Enter at least one contribution');
    if (partnersPay && !free && (!owners.length || paid === 0))
      return t('Enter what each partner paid, or confirm that the spool is free to use');
  }
  async function save() {
    setBusy(true);
    try {
      let spool = link?.id ?? created;
      if (!spool) {
        let filamentId = fields.filamentId;
        if (isCustom) {
          const f = await api<Filament>('/api/spoolman/custom-filament', 'POST', {
            ...custom,
            weight: fields.initialWeight,
          });
          filamentId = String(f.id);
          setFilaments((prev) => [...prev, f]);
          setFields({ ...fields, filamentId });
        }
        const result = await api<{ id: number }>('/api/spoolman/spools', 'POST', {
          ...fields,
          filamentId,
          buyerId,
          private: access === 'private',
          price: purchasePrice,
        });
        spool = result.id;
        setCreated(spool);
      }
      if (spool && owners.length) {
        const result = await api<{ preview?: Allocation; waits?: boolean; proposed?: string }>(
          '/api/spool-accounts',
          'POST',
          {
            action: existing ? 'contribute' : 'register',
            ...(existing
              ? {
                  revision: existing.revision,
                  preview: !preview,
                  expected: preview,
                  existingShares: Number(existingShares),
                  existingCents: Math.round(Number(existingValue) * 100),
                }
              : {}),
            spool,
            grams,
            ...(byShares
              ? { mode: 'shares', totalCents: total, owners }
              : { mode: 'nominal', owners: costs.map(({ id, cents }) => ({ id, paid: cents })) }),
          }
        );
        if (result.preview) {
          setPreview(result.preview);
          setWaits(!!result.waits);
          setBusy(false);
          return;
        }
        if (result.proposed) return registered(undefined, true);
      }
      registered(link ? undefined : spool);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const purchase: Stage = {
    title: link ? 'Owner contributions' : 'Purchase',
    check: checkPurchase,
    content: (
      <>
        {!link && chosen}
        {!link && !created && (
          <Field label={t('Where it was bought')} help={t('A link to the listing or the address of the shop.')}>
            <input
              name="purchase"
              maxLength={1000}
              value={fields.purchase}
              onChange={(e) => setFields({ ...fields, purchase: e.target.value })}
            />
          </Field>
        )}
        {created && <p role="status">{t('Spool saved. Retry contributions only.')}</p>}
        {!link && !created && (
          <>
            <FieldErrors.Consumer>
              {(errors) => <SpoolAccess value={access} pick={setAccess} error={errors.access} />}
            </FieldErrors.Consumer>
            {!partnersPay && (
              <Field label={t('Price')} help={t('Use 0 for a spool that is free to use.')}>
                <input
                  name="price"
                  type="number"
                  className="short"
                  step="0.01"
                  min="0"
                  max="1000000"
                  required
                  value={fields.price}
                  onChange={(e) => setFields({ ...fields, price: e.target.value })}
                />
              </Field>
            )}
          </>
        )}
        {!link && !users.length && !created && (
          <Field label={t('Buyer')}>
            <PersonSelect
              name="buyerId"
              required
              placeholder={t('Select a buyer')}
              people={candidates}
              value={buyerId}
              pick={setBuyerId}
            />
          </Field>
        )}
        {(!!link || !!users.length) && !!candidates.length && (
          <fieldset className="finance-members contribution-fields">
            <div className="contribution-top">
              <strong>{t(existing ? 'New contribution' : 'Owner contributions')}</strong>
              {!!users.length && (
                <SegmentedControl
                  className="contribution-toggle"
                  label={t('Contribution method')}
                  value={byShares ? 'shares' : 'amount'}
                  onChange={(id) => {
                    setPreview(undefined);
                    setByShares(id === 'shares');
                    setError('');
                  }}
                  options={[
                    { id: 'shares', label: t('Ownership share') },
                    { id: 'amount', label: t('Amount') },
                  ]}
                />
              )}
            </div>
            <div className="contribution-options">
              {link &&
                !existing &&
                field('remainingWeight', 'Remaining weight (g)', 'number', {
                  ...weight,
                  min: 0.001,
                  required: true,
                })}
              {existing && byShares && (
                <Field label={t('Existing shares in total')}>
                  <input
                    required
                    type="number"
                    min="0.001"
                    step="0.001"
                    max="1000000000"
                    value={existingShares}
                    onChange={(e) => setExistingShares(e.target.value)}
                  />
                </Field>
              )}
              {existing && !existing.cents && !byShares && (
                <Field label={t('Value of existing stock for allocation only')}>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    max="1000000"
                    value={existingValue}
                    onChange={(e) => setExistingValue(e.target.value)}
                  />
                </Field>
              )}
              {byShares &&
                field('price', existing ? 'New contribution (optional)' : link ? 'Price' : 'Amount paid', 'number', {
                  readOnly: !!created,
                  ...(free ? { value: '0', disabled: true } : {}),
                  min: link && !existing ? 0.01 : 0,
                  max: 1000000,
                  step: '0.01',
                  required: !existing,
                })}
            </div>
            {!link && (
              <p className="finance-caption">
                {t('Select one buyer. Each partner with a contribution owns a share of the spool.')}
              </p>
            )}
            {link && byShares && (
              <p className="finance-caption">
                {t(existing ? 'Enter the amount for the new shares only.' : 'Use 1 each for equal shares.')}
              </p>
            )}
            {existing && (
              <p className="finance-caption">
                {t('Remaining stock')} · {formatNumber(grams)} g · {money(existing.cents)}
              </p>
            )}
            <div className={selectBuyer ? 'contribution-grid with-buyer' : 'contribution-grid'}>
              <div className="contribution-columns">
                <span>{t(users.length ? 'Partner' : 'Name')}</span>
                <span>{t(existing ? 'Already contributed' : 'Reserve')}</span>
                <span>
                  {t(byShares ? 'Shares' : 'Amount')} <HelpTip text={t('Purchase contribution help')} />
                </span>
                {selectBuyer && (
                  <span>
                    {t('Buyer')} <HelpTip text={t('Buyer help')} />
                  </span>
                )}
              </div>
              {candidates.map((u) => {
                const reserve = reserves.find((r) => r.id === u.id);
                const cost = costs.find((r) => r.id === u.id);
                return (
                  <div key={u.id} className="spool-owner">
                    <span className="contributor-name">
                      <Person name={u.username} id={u.id} />
                    </span>
                    <span className="contributor-balance">
                      {existing
                        ? money(current.find((o) => o.owner === u.id)?.paid ?? 0)
                        : reserve && cost
                          ? reserve.cents / 1000 + ' g'
                          : '—'}
                      {byShares && cost && <small>+ {money(cost.cents)}</small>}
                    </span>
                    <Checked name={(byShares ? 'shares-' : 'paid-') + u.id}>
                      <input
                        disabled={!users.length || free}
                        key={byShares ? 'shares' : 'nominal'}
                        aria-label={u.username + ' · ' + t(byShares ? 'Shares' : 'Amount')}
                        name={(byShares ? 'shares-' : 'paid-') + u.id}
                        type="number"
                        min={byShares ? 0.001 : link ? 0.01 : 0}
                        max="1000000"
                        step={byShares ? 0.001 : 0.01}
                        placeholder={byShares ? '1' : moneyInput(0)}
                        value={free ? '0' : (typed[u.id] ?? '')}
                        onChange={(e) => (byShares ? setQuotas : setAmounts)({ ...typed, [u.id]: e.target.value })}
                      />
                    </Checked>
                    {selectBuyer && (
                      <label className="buyer-choice">
                        <input
                          type="radio"
                          name="buyerId"
                          value={u.id}
                          checked={buyerId === u.id}
                          required
                          disabled={!!created}
                          aria-describedby="field-error-buyerId"
                          aria-label={t('Buyer') + ' · ' + u.username}
                          onChange={() => setBuyerId(u.id)}
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
            {selectBuyer && <FieldError name="buyerId" message={t('Select a buyer')} />}
            <div className="contribution-total">
              <span>
                {t(link ? (existing ? 'New contributions' : 'Total') : 'Amount paid')}{' '}
                {byShares &&
                  ' · ' +
                    Number(owners.reduce((sum, o) => sum + Number(o.weight), 0).toFixed(3)) +
                    ' ' +
                    t('Shares').toLowerCase()}
              </span>
              <strong aria-live="polite">{money(total)}</strong>
            </div>
            {partnersPay && !created && (
              <div className="contribution-free">
                <Checkbox
                  label={t(free || paid === 0 ? 'Confirm free to use' : 'Free to use')}
                  checked={free}
                  aria-describedby="spool-free-help"
                  onChange={(e) => setMarkedFree(e.target.checked)}
                />
                <p id="spool-free-help" className="hub-field-help">
                  {t('Nobody owes anything for printing with it, and it has no shares.')}
                </p>
              </div>
            )}
          </fieldset>
        )}
      </>
    ),
  };
  const stages: Stage[] = link
    ? [purchase]
    : [
        {
          title: 'Filament',
          content: (
            <>
              <Field label={t('Filament')}>
                <Select
                  required
                  name="filamentId"
                  placeholder={t('Select a filament')}
                  value={fields.filamentId}
                  pick={(filamentId) => {
                    const f = filaments.find((item) => String(item.id) === filamentId);
                    const grams = String(f?.weight ?? 1000);
                    setFields({
                      ...fields,
                      filamentId,
                      initialWeight: grams,
                      remainingWeight: grams,
                      spoolWeight: String(f?.spool_weight ?? ''),
                    });
                  }}
                  options={[
                    { id: 'new', text: `+ ${t('New filament')}` },
                    ...(selected && !filaments.includes(selected) ? [selected, ...filaments] : filaments).map((f) => ({
                      id: String(f.id),
                      text: filamentName(f),
                      detail: f.weight ? f.weight + ' g' : undefined,
                      icon: <FilamentColor filament={f} />,
                    })),
                  ]}
                />
              </Field>
              {isCustom && (
                <div className="spool-fields">
                  <Field label={t('Color')}>
                    <input
                      required
                      type="color"
                      name="color"
                      value={custom.color}
                      onChange={(e) => setCustom({ ...custom, color: e.target.value })}
                    />
                  </Field>
                  <Field label={t('Manufacturer (optional)')}>
                    <NameSelect
                      name="manufacturer"
                      known={filaments.map((f) => f.vendor?.name)}
                      value={custom.manufacturer}
                      pick={(manufacturer) => setCustom({ ...custom, manufacturer })}
                    />
                  </Field>
                  <Field label={t('Material')}>
                    <MaterialSelect
                      required
                      name="material"
                      known={filaments.map((f) => f.material)}
                      value={custom.material}
                      pick={(material) => setCustom({ ...custom, material })}
                    />
                  </Field>
                  <Field label={t('Name')}>
                    <input
                      required
                      name="name"
                      maxLength={64}
                      pattern=".*\S.*"
                      value={custom.name}
                      onChange={(e) => setCustom({ ...custom, name: e.target.value })}
                    />
                  </Field>
                  {(
                    [
                      ['extruder_temp', 'Extruder temperature (°C), optional', EXTRUDER],
                      ['bed_temp', 'Bed temperature (°C), optional', BED],
                      ['density', 'Density (g/cm³)', { required: true, min: '0.001', max: '100', step: 'any' }],
                      ['diameter', 'Diameter (mm)', { required: true, min: '0.001', max: '10', step: 'any' }],
                    ] as const
                  ).map(([key, label, limits]) => (
                    <Field key={key} label={t(label)}>
                      <input
                        type="number"
                        name={key}
                        {...limits}
                        value={custom[key]}
                        onChange={(e) => setCustom({ ...custom, [key]: e.target.value })}
                      />
                    </Field>
                  ))}
                </div>
              )}
            </>
          ),
        },
        {
          title: 'Spool details',
          content: (
            <>
              {chosen}
              <div className="spool-fields">
                {field('initialWeight', 'Initial weight (g)', 'number', { ...weight, min: 0.001, required: true })}
                {field('remainingWeight', 'Remaining weight (g)', 'number', {
                  ...weight,
                  max: fields.initialWeight,
                  required: true,
                })}
                {field('spoolWeight', 'Empty spool weight (g)', 'number', weight)}
                <Field label={t('Location')}>
                  <NameSelect
                    name="location"
                    known={locations}
                    value={fields.location}
                    pick={(location) => setFields({ ...fields, location })}
                  />
                </Field>
                {field('firstUsed', 'First used', 'date', { max: fields.lastUsed })}
                {field('lastUsed', 'Last used', 'date', { min: fields.firstUsed })}
                {field('lotNumber', 'Lot number', 'text', { maxLength: 64 })}
                <Field label={t('Notes')} className="spool-comment">
                  <RichText
                    maxLength={900}
                    value={fields.comment}
                    onChange={(e) => setFields({ ...fields, comment: e.target.value })}
                  />
                </Field>
              </div>
            </>
          ),
        },
        purchase,
      ];
  const form = (
    <Wizard
      stages={stages}
      start={preset ? 1 : 0}
      locked={!!created}
      busy={busy}
      error={error}
      setError={setError}
      onChange={() => setPreview(undefined)}
      finish={save}
      submitLabel={t(
        existing && !preview
          ? 'Preview allocation'
          : preview && waits
            ? 'Send to the owners'
            : link || created
              ? 'Save'
              : 'Register spool'
      )}
      cancel={async () => {
        // In a dialog, that was already asked.
        if (link && dirty && !(await askDiscard())) return;
        if (created) registered(created);
        else close();
      }}
      cancelLabel={t(created ? 'Close' : 'Cancel')}
    >
      {preview && (
        <div className="contribution-preview" role="status">
          <strong>{t('Balances after contribution')}</strong>
          {waits && <p>{t('Nothing changes until everyone whose reserve gets smaller accepts it.')}</p>}
          {preview.map((r) => (
            <div key={r.id} className="finance-debt-row">
              <span>
                <Person
                  name={users.find((u) => u.id === r.id)?.username ?? current.find((o) => o.owner === r.id)?.ownerName}
                  id={r.id}
                />
              </span>
              <strong>
                {formatNumber(r.remaining / 1000)} g · {money(r.paid)}
              </strong>
            </div>
          ))}
        </div>
      )}
    </Wizard>
  );
  if (link) return <div className="spool-dialog inline-contributions">{form}</div>;
  return (
    <Modal
      className="spool-dialog"
      size="medium"
      title={t(title)}
      onClose={created ? () => registered(created) : close}
      busy={busy}
      dirty={dirty}
    >
      <Modal.Body>{form}</Modal.Body>
    </Modal>
  );
}
