import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { PersonSelect } from '../components/PersonSelect';
import { Select } from '../components/Select';
import { rollName } from './rollName';
import { currencySymbol, formatMoney, moneyInput, parseMoney, useCurrency } from '../currency';
import { useFormChanges } from './useFormChanges';

export interface Closing {
  closed: {
    charged: boolean;
    consumerName: string | null;
    creditorName: string | null;
    otherCents: number;
    reason: string;
    closedBy: string | null;
    closedAt: number;
  } | null;
  blocks: string[];
  revision?: number;
  consumerName?: string | null;
  rolls?: {
    roll: string;
    material: string | null;
    spoolmanId: number | null;
    grams: number;
    shared: boolean;
    stock: string;
  }[];
  cost?: { forecastCents: number | null; lines: { kind: string; kwh?: string; cents: number | null }[] };
  otherCents?: number | null;
  decide?: boolean;
  selfEdited?: string[]; // what the person who pays changed about it
  people: { id: string; username: string }[];
}
const blockText: Record<string, string> = {
  owner: 'First confirm who this print was for.',
  own: 'Someone else has to close the cost of your own print.',
  usage: 'First reconcile the filament of this print.',
  assigned: 'The filament of this print was already charged under Spools, so there is nothing left to close here.',
  uncertain: 'A Spoolman debit has an unknown result. Resolve it first.',
  differs: 'The weight taken from Spoolman isn’t the reconciled one. Reconcile the usage again.',
  missing: 'A shared roll has no confirmed debit in Spoolman yet.',
};
const stockText: Record<string, string> = {
  confirmed: 'Stock confirmed',
  uncertain: 'Debit with unknown result',
  differs: 'Different weight in stock',
  missing: 'Not taken from stock',
  none: 'Not in Spoolman',
};

export function ClosingView({
  data,
  busy = false,
  save,
  report,
}: {
  data: Closing;
  busy?: boolean;
  save: (body: object) => void;
  report?: (changed: boolean) => void;
}) {
  useCurrency();
  const changes = useFormChanges(report);
  const [charge, setCharge] = useState(true),
    [amount, setAmount] = useState(data.otherCents == null ? '' : moneyInput(data.otherCents)),
    [errors, setErrors] = useState<Partial<Record<'amount' | 'creditor' | 'reason', string>>>({});
  const { closed } = data;
  if (closed)
    return (
      <p>
        {i18n.t(closed.charged ? 'Closed and charged to {{name}}' : 'Closed without charging {{name}}', {
          name: closed.consumerName,
        })}
        {closed.otherCents > 0 &&
          ` · ${i18n.t('{{amount}} owed to {{name}}', { amount: formatMoney(closed.otherCents), name: closed.creditorName })}`}
        {' · '}
        {closed.closedBy}, <DateTime value={closed.closedAt} focusable />
        {closed.reason && ` · ${closed.reason}`}
      </p>
    );
  const cents = parseMoney(amount),
    explain = !charge || !!data.decide || cents !== data.otherCents;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = i18n.t('Enter a valid amount');
    const field = event.currentTarget.elements.namedItem('amount') as HTMLInputElement | null;
    field?.setCustomValidity(cents == null ? invalid : '');
    const wrong = checkFields(event.currentTarget, ['amount', 'creditor', 'reason']);
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    const form = new FormData(event.currentTarget);
    save({
      charge,
      revision: data.revision,
      reason: form.get('reason') || '',
      ...(charge ? { otherCents: cents, creditor: cents ? form.get('creditor') : null } : {}),
    });
  }
  const energy = data.cost?.lines.find((line) => line.kind === 'energy');
  return (
    <>
      <ul className="cost-lines">
        {data.rolls?.map((roll) => (
          <li key={roll.roll}>
            <span>
              <strong>
                {[roll.material, roll.spoolmanId && `#${roll.spoolmanId}`].filter(Boolean).join(' ') ||
                  rollName(roll.roll)}
              </strong>
              <small>
                {i18n.t(stockText[roll.stock])}
                {roll.shared && ` · ${i18n.t('Shared roll, charged at what its owners paid')}`}
              </small>
            </span>
            <span>{formatNumber(roll.grams)} g</span>
          </li>
        ))}
        {energy && (
          <li>
            <span>
              <strong>{i18n.t('Energy')}</strong>
              <small>{energy.kwh} kWh</small>
            </span>
            <span>{energy.cents == null ? i18n.t('Pending') : formatMoney(energy.cents)}</span>
          </li>
        )}
        {data.cost?.forecastCents != null && (
          <li>
            <span>{i18n.t('Approved forecast')}</span>
            <span>{formatMoney(data.cost.forecastCents)}</span>
          </li>
        )}
      </ul>
      {!!data.selfEdited?.length && (
        <p className="dlg-hint warn">
          {i18n.t(
            data.selfEdited.length > 1
              ? '{{name}} set the outcome and the weight of their own print. Check both before closing.'
              : data.selfEdited[0] === 'outcome'
                ? '{{name}} set the outcome of their own print. Check it before closing.'
                : '{{name}} set the weight of their own print. Check it before closing.',
            { name: data.consumerName }
          )}
        </p>
      )}
      {data.blocks.map((block) => (
        <p key={block} className="dlg-hint warn">
          {i18n.t(blockText[block])}
        </p>
      ))}
      {!data.blocks.length && (
        <form {...changes} className="form" noValidate onSubmit={submit}>
          <Field label={i18n.t('Closing')}>
            <Select
              name="closing"
              disabled={busy}
              value={charge ? 'charge' : 'waive'}
              pick={(value) => setCharge(value === 'charge')}
              options={[
                { id: 'charge', text: i18n.t('Charge {{name}}', { name: data.consumerName }) },
                { id: 'waive', text: i18n.t('Close without charging') },
              ]}
            />
          </Field>
          {charge && (
            <Field
              label={i18n.t('Energy and other material, in {{currency}}', { currency: currencySymbol() })}
              help={i18n.t('Shared rolls are charged separately. Enter 0 if nothing else is owed.')}
              error={errors.amount}
            >
              <input
                name="amount"
                inputMode="decimal"
                disabled={busy}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
          )}
          {charge && !!cents && (
            <Field label={i18n.t('Who paid for it')} error={errors.creditor}>
              <PersonSelect
                name="creditor"
                required
                disabled={busy}
                placeholder={i18n.t('Choose')}
                people={data.people}
              />
            </Field>
          )}
          {explain && (
            <Field label={i18n.t('Reason')} error={errors.reason}>
              <input name="reason" required minLength={3} maxLength={500} disabled={busy} />
            </Field>
          )}
          <p className="dlg-hint">
            {i18n.t('This can’t be undone here. Correct a charge with a reversal in the statement.')}
          </p>
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Close this print')}
            </Button>
          </Modal.Actions>
        </form>
      )}
    </>
  );
}

// The cost of a finished print, for those who assign usage. `revision` changes
// whenever the attempt does.
export function ClosingPanel({
  id,
  revision,
  closed,
  busy,
  setBusy,
  report,
}: {
  id: string;
  revision: number;
  closed: () => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  report: (changed: boolean) => void;
}) {
  const [data, setData] = useState<Closing | null>(null),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  const url = '/api/closings/' + encodeURIComponent(id);
  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    api<Closing>(url)
      .then((value) => active && setData(value))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [url, revision, attempt]);
  async function save(body: object) {
    setBusy(true);
    setError('');
    try {
      setData(await api<Closing>(url, 'POST', body));
      closed();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {data ? (
        <ClosingView key={data.revision} data={data} busy={busy} save={(body) => void save(body)} report={report} />
      ) : error ? (
        <Button onClick={() => setAttempt((count) => count + 1)}>{i18n.t('Try again')}</Button>
      ) : (
        <p>{i18n.t('Loading…')}</p>
      )}
    </>
  );
}
