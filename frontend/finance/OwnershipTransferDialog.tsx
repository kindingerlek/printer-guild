import { useRef, useState } from 'react';
import { Button } from '../components/Button';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { PersonSelect } from '../components/PersonSelect';
import { Select } from '../components/Select';
import { currencySymbol, parseMoney } from '../currency';
import i18n from '../i18n';
import { formatNumber } from '../number';
import type { User } from '../types';
import { modeNames, percent, shares } from './AssetTransfers';
import type { Mode, Party } from './AssetTransfers';
import { assetOptions } from './labels';
import { MoneyField } from './MoneyField';
import { newId } from './requestId';
import { money } from './types';

export type Asset = { kind: 'printer' | 'spool'; asset: string; label: string; revision: number; owners: Party[] };
const keyOf = (a: Asset) => a.kind + ':' + a.asset;
const fields = ['asset', 'seller', 'buyer', 'quantity', 'effective', 'mode', 'price', 'count', 'firstDue'] as const;
type Errors = Partial<Record<(typeof fields)[number], string>>;

export function OwnershipTransferDialog({
  me,
  assets,
  users,
  today,
  canPay,
  close,
  save,
}: {
  me: string;
  assets: Asset[];
  users: User[];
  today: string;
  canPay: boolean;
  close: () => void;
  save: (data: object) => Promise<void>;
}) {
  const [selection, setSelection] = useState('');
  const [seller, setSeller] = useState('');
  const [buyer, setBuyer] = useState('');
  const [quantity, setQuantity] = useState('');
  const [mode, setMode] = useState<Mode>('pending');
  const [date, setDate] = useState(today);
  const [price, setPrice] = useState('');
  const [count, setCount] = useState('2');
  const [due, setDue] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = assets.find((a) => keyOf(a) === selection);
  const source = chosen?.owners.find((o) => o.id === seller);
  const spool = chosen?.kind === 'spool';
  const waits = buyer === me;
  const free = mode === 'gift' || mode === 'transfer';
  const total = chosen?.owners.reduce((sum, o) => sum + Number(o.weight), 0) || 0;
  const moved = (Number(quantity) * Number(source?.weight)) / total;
  const dest = chosen?.owners.find((o) => o.id === buyer);
  const amount = free ? 0 : parseMoney(price) || 0;
  const n = mode === 'installments' ? Number(count) : 1;
  const request = useRef<{ key: string; id: string } | null>(null);
  const options = (['printer', 'spool'] as const).flatMap((kind) =>
    assetOptions(assets.filter((a) => a.kind === kind).map((a) => ({ id: keyOf(a), label: a.label }))).map(
      (option) => ({
        ...option,
        detail: option.detail?.slice(kind.length + 1),
        group: i18n.t(kind === 'printer' ? 'Printer' : 'Spool'),
      })
    )
  );
  async function submit(form: HTMLFormElement) {
    if (busy) return;
    const found = checkFields(form, fields);
    setErrors(found);
    if (Object.keys(found).length || !chosen || !source) return;
    const data = {
      action: 'transfer',
      kind: chosen.kind,
      asset: chosen.asset,
      revision: chosen.revision,
      seller,
      buyer,
      quantity: Math.round(Number(quantity) * (spool ? 1000 : 100)),
      effective: date,
      mode,
      cents: amount,
      count: n,
      firstDue: mode === 'installments' ? due : date,
    };
    const key = JSON.stringify(data);
    if (request.current?.key !== key) request.current = { key, id: newId() };
    setBusy(true);
    setError('');
    try {
      await save({ ...data, id: request.current.id });
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal size="medium" title={i18n.t('New ownership transfer')} onClose={close} busy={busy}>
      <Modal.Body>
        {!assets.length ? (
          <p>{i18n.t('Set printer owners or register a spool first.')}</p>
        ) : (
          <form
            className="form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit(event.currentTarget);
            }}
          >
            <Field label={i18n.t('Asset')} error={errors.asset}>
              <Select
                name="asset"
                required
                value={selection}
                options={options}
                pick={(value) => {
                  setSelection(value);
                  setSeller('');
                  setBuyer('');
                  setQuantity('');
                }}
              />
            </Field>
            {chosen && (
              <>
                <p className="finance-caption">{shares(chosen.owners)}</p>
                <div className="form-row">
                  <Field label={i18n.t('Current owner')} error={errors.seller}>
                    <PersonSelect
                      name="seller"
                      required
                      placeholder={i18n.t('Select a member')}
                      people={chosen.owners}
                      value={seller}
                      pick={(id) => {
                        setSeller(id);
                        setBuyer('');
                        setQuantity(spool ? '' : '100');
                      }}
                    />
                  </Field>
                  <Field label={i18n.t('New owner')} error={errors.buyer}>
                    <PersonSelect
                      name="buyer"
                      required
                      placeholder={i18n.t('Select a member')}
                      people={users.filter((u) => u.id !== seller)}
                      value={buyer}
                      pick={setBuyer}
                    />
                  </Field>
                </div>
                {source && (
                  <>
                    <Field
                      label={i18n.t(
                        spool
                          ? 'Reserve to transfer (g)'
                          : 'Percentage of the current owner’s stake (100 = entire stake)'
                      )}
                      error={errors.quantity}
                    >
                      <input
                        name="quantity"
                        type="number"
                        required
                        min={spool ? 0.001 : 0.01}
                        max={spool ? Number(source.mg) / 1000 : 100}
                        step={spool ? 0.001 : 0.01}
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                      />
                    </Field>
                    {buyer && Number(quantity) > 0 && (
                      <p className="asset-preview">
                        {i18n.t('After transfer')} · <strong>{source.username}</strong>{' '}
                        {spool
                          ? formatNumber((Number(source.mg) - Math.round(Number(quantity) * 1000)) / 1000) + ' g'
                          : percent((100 * Number(source.weight)) / total - moved)}{' '}
                        → <strong>{users.find((u) => u.id === buyer)?.username}</strong>{' '}
                        {spool
                          ? formatNumber(((dest?.mg || 0) + Math.round(Number(quantity) * 1000)) / 1000) + ' g'
                          : percent((100 * Number(dest?.weight || 0)) / total + moved)}
                      </p>
                    )}
                  </>
                )}
                <div className="form-row">
                  <Field label={i18n.t('Effective date')} error={errors.effective}>
                    <input
                      name="effective"
                      type="date"
                      required
                      max={today}
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </Field>
                  <Field label={i18n.t('Transfer terms')} error={errors.mode}>
                    <Select
                      name="mode"
                      value={mode}
                      pick={setMode}
                      options={(Object.keys(modeNames) as Mode[])
                        .filter((m) => canPay || m !== 'paid')
                        .map((m) => ({ id: m, text: i18n.t(modeNames[m]) }))}
                    />
                  </Field>
                </div>
                {!free && (
                  <MoneyField
                    label={i18n.t('Agreed price, in {{currency}}', { currency: currencySymbol() })}
                    name="price"
                    value={price}
                    onChange={setPrice}
                    error={errors.price}
                  />
                )}
                {mode === 'installments' && (
                  <>
                    <div className="form-row">
                      <Field label={i18n.t('Installments')} error={errors.count}>
                        <input
                          name="count"
                          type="number"
                          min="2"
                          max={Math.min(120, amount || 120)}
                          required
                          value={count}
                          onChange={(e) => setCount(e.target.value)}
                        />
                      </Field>
                      <Field label={i18n.t('First due date')} error={errors.firstDue}>
                        <input
                          name="firstDue"
                          type="date"
                          min={date}
                          required
                          value={due}
                          onChange={(e) => setDue(e.target.value)}
                        />
                      </Field>
                    </div>
                    {n >= 2 && amount >= n && (
                      <p className="asset-preview">
                        {n - (amount % n)} × {money(Math.floor(amount / n))}
                        {amount % n > 0 ? ' + ' + (amount % n) + ' × ' + money(Math.floor(amount / n) + 1) : ''}
                      </p>
                    )}
                  </>
                )}
                <p className="finance-caption">
                  {i18n.t(
                    waits
                      ? 'As this is a transfer to yourself, nothing changes until the current owner accepts it.'
                      : 'Ownership changes when saved. Prior entries stay unchanged.'
                  )}
                </p>
              </>
            )}
            {error && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
            <Modal.Actions>
              <Modal.Cancel />
              <Button variant="primary" type="submit" disabled={busy}>
                {i18n.t(waits ? 'Send to the current owner' : 'Confirm ownership transfer')}
              </Button>
            </Modal.Actions>
          </form>
        )}
      </Modal.Body>
    </Modal>
  );
}
