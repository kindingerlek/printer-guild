import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { PhotoPicker } from '../components/Photos';
import { may } from '../permissions';
import { isPrintReady } from './RequestForecast';
import { SpoolSelect } from '../components/SpoolSelect';
import { buildForecast } from '../../lib/cost-forecast';
import type { CostColor, CostRoll } from '../../lib/cost-forecast';
import type { RequestItem } from '../types';
import { currencySymbol, formatMoney, useCurrency } from '../currency';
import { decimalInput, formatNumber } from '../number';
import { originOf, parseDecimal } from './costText';
import { RichText } from '../richtext/RichText';

export interface CostOptions {
  version: number;
  colors: CostColor[];
  rolls: CostRoll[];
  unavailable: boolean;
  energyTariff: string | null;
  suggested: Record<number, string | null>;
}

export function ApprovalForm({
  item,
  options,
  enqueue,
  busy,
  approve,
  children,
}: {
  item: RequestItem;
  options: CostOptions;
  enqueue: boolean;
  busy: boolean;
  approve: (cost: unknown) => void;
  children?: ReactNode; // before the total
}) {
  useCurrency();
  const [picked, setPicked] = useState<Record<number, string>>({}),
    [prices, setPrices] = useState<Record<string, string>>({}),
    [kwh, setKwh] = useState(''),
    [tariff, setTariff] = useState(decimalInput(options.energyTariff));
  const rows = options.colors.map((color) => {
    // A suggestion counts until the approver picks something else.
    const key = picked[color.index] ?? options.suggested[color.index] ?? '';
    const roll = options.rolls.find((entry) => entry.key === key) || null;
    // One price per roll, even if several colors use it.
    const priceKey = roll?.key || `color:${color.index}`;
    const typed = roll?.pricing.price == null ? prices[priceKey] || '' : '';
    return { color, roll, priceKey, typed, manualPrice: parseDecimal(typed) };
  });
  const energyUsed = !!kwh.trim();
  const energy = { kwh: parseDecimal(kwh), tariff: parseDecimal(tariff) };
  const invalid =
    rows.some((row) => row.typed.trim() && row.manualPrice == null) || (energyUsed && (!energy.kwh || !energy.tariff));
  const forecast = buildForecast({
    colors: options.colors,
    choices: Object.fromEntries(rows.map((row) => [row.color.index, row])),
    energy: energy.kwh && energy.tariff ? { kwh: energy.kwh, tariff: energy.tariff, source: 'manual' } : null,
  });
  const complete = forecast.status === 'complete';
  const submit = () => {
    if (invalid || busy) return;
    approve({
      pending: !complete,
      expectedCents: forecast.totalCents,
      colors: rows.map(({ color, roll, manualPrice }) => ({
        index: color.index,
        roll: roll?.key ?? null,
        manualPrice,
      })),
      ...(energyUsed ? { energy } : {}),
    });
  };
  const label = i18n.t(enqueue ? 'Approve and queue' : 'Approve');
  return (
    <form
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // Enter in a field approves only a complete cost.
        if (complete) submit();
      }}
    >
      {options.unavailable && (
        <p className="err" role="status">
          {i18n.t('Spoolman is unavailable. Enter prices by hand or approve with the cost pending.')}
        </p>
      )}
      {rows.map(({ color, roll, priceKey, typed, manualPrice }, index) => {
        const line = forecast.lines[index];
        const name = i18n.t('Roll for color {{number}}', { number: color.index + 1 });
        return (
          <div className="cost-color" key={color.index}>
            <div className="cost-color-head">
              <span className="swatch" style={{ background: color.color || undefined }} />
              <strong>
                {[color.material, color.grams != null && `${formatNumber(color.grams, 2)} g`]
                  .filter(Boolean)
                  .join(' · ')}
              </strong>
              <span>{line.cents == null ? i18n.t('Pending') : formatMoney(line.cents)}</span>
            </div>
            <SpoolSelect
              label={name}
              value={roll?.key || ''}
              disabled={busy}
              change={(value) => setPicked({ ...picked, [color.index]: value })}
              options={[
                { value: '', name: i18n.t('No roll') },
                ...options.rolls.map((entry) => ({
                  value: entry.key,
                  name: entry.name,
                  detail: [entry.detail, entry.spoolmanId != null && entry.loaded.join(', ')]
                    .filter(Boolean)
                    .join(' · '),
                  color: entry.color,
                  remaining: entry.remaining == null ? null : Math.round(entry.remaining),
                })),
              ]}
            />
            <small className="cost-origin">
              {originOf(line)}
              {roll && picked[color.index] == null && ` · ${i18n.t('Suggested roll')}`}
            </small>
            {color.grams != null && roll?.pricing.price == null && (
              <Field
                label={i18n.t('Price per kg, in {{currency}}', { currency: currencySymbol() })}
                error={!!typed.trim() && manualPrice == null && i18n.t('Enter a valid value')}
              >
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  value={typed}
                  disabled={busy}
                  onChange={(event) => setPrices({ ...prices, [priceKey]: event.target.value })}
                />
              </Field>
            )}
          </div>
        );
      })}
      <div className="form-row">
        <Field
          label={i18n.t('Estimated energy, in kWh (optional)')}
          error={energyUsed && !energy.kwh && i18n.t('Enter a valid value')}
        >
          <input
            inputMode="decimal"
            autoComplete="off"
            value={kwh}
            disabled={busy}
            placeholder={i18n.t('Not included')}
            onChange={(event) => setKwh(event.target.value)}
          />
        </Field>
        <Field
          label={i18n.t('Tariff, in {{currency}} per kWh', { currency: currencySymbol() })}
          error={energyUsed && !energy.tariff && i18n.t('Enter a valid value')}
        >
          <input
            inputMode="decimal"
            autoComplete="off"
            value={tariff}
            disabled={busy}
            onChange={(event) => setTariff(event.target.value)}
          />
        </Field>
      </div>
      {children}
      <p className="cost-total" role="status">
        <span>
          {i18n.t('Expected cost')}
          <small>{forecast.energy ? i18n.t('With energy') : i18n.t('Energy not included')}</small>
        </span>
        <strong>
          {forecast.totalCents == null
            ? i18n.t('Pending ({{amount}} known)', { amount: formatMoney(forecast.knownCents) })
            : formatMoney(forecast.totalCents)}
        </strong>
      </p>
      <Modal.Actions>
        <Modal.Cancel />
        {complete ? (
          <Button type="submit" variant="primary" disabled={busy || invalid} aria-label={`${label}: ${item.title}`}>
            {label}
          </Button>
        ) : (
          <Button type="button" disabled={busy || invalid} onClick={submit}>
            {i18n.t(enqueue ? 'Approve and queue with the cost pending' : 'Approve with the cost pending')}
          </Button>
        )}
      </Modal.Actions>
    </form>
  );
}

// Approving, with an optional comment and photos. For a print-ready file, also the
// roll for each color and the cost.
export function ApprovalDialog({
  item,
  enqueue,
  reason,
  close,
  approved,
}: {
  item: RequestItem;
  enqueue: boolean;
  reason: string;
  close: () => void;
  approved: () => Promise<void>;
}) {
  const [options, setOptions] = useState<CostOptions | null>(null),
    [error, setError] = useState(''),
    [note, setNote] = useState(reason),
    [photos, setPhotos] = useState<string[]>([]),
    [sending, setSending] = useState(false),
    [busy, setBusy] = useState(false);
  const ready = isPrintReady(item);
  const url = `/api/print-requests/${encodeURIComponent(item.id)}`;
  const load = useCallback(() => api<CostOptions>(`${url}/cost-options`).then(setOptions), [url]);
  useEffect(() => {
    if (!ready) return;
    load().catch((err: Error) => setError(err.message));
  }, [load, ready]);
  async function approve(cost?: unknown) {
    setBusy(true);
    setError('');
    try {
      await api(`${url}/decision`, 'POST', {
        decision: 'approved',
        reason: note,
        photos,
        // The version on the page, so a newer file isn't approved unseen.
        version: item.version,
        enqueue,
        cost,
      });
      close();
      void approved().catch(() => {}); // approved all the same
    } catch (err) {
      setError((err as Error).message);
      if (ready) await load().catch(() => {}); // prices may have changed
    } finally {
      setBusy(false);
    }
  }
  const comment = (
    <>
      <Field label={i18n.t('Comment (optional)')}>
        <RichText
          name="note"
          rows={2}
          maxLength={1000}
          value={note}
          disabled={busy}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
      {may('photos:upload') && <PhotoPicker photos={photos} change={setPhotos} busy={setSending} disabled={busy} />}
    </>
  );
  return (
    <Modal
      size="medium"
      title={i18n.t(enqueue ? 'Approve and queue' : 'Approve request')}
      subtitle={item.title}
      onClose={close}
      busy={busy}
    >
      <Modal.Body>
        {ready && <p className="dlg-hint">{i18n.t('These prices are kept as approved, even if they change later.')}</p>}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {ready && !options && !error && <p role="status">{i18n.t('Loading…')}</p>}
        {!ready ? (
          <form
            className="form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && !sending) void approve();
            }}
          >
            {comment}
            <Modal.Actions>
              <Modal.Cancel />
              <Button type="submit" variant="primary" disabled={busy || sending}>
                {i18n.t(enqueue ? 'Approve and queue' : 'Approve')}
              </Button>
            </Modal.Actions>
          </form>
        ) : options ? (
          <ApprovalForm item={item} options={options} enqueue={enqueue} busy={busy || sending} approve={approve}>
            {comment}
          </ApprovalForm>
        ) : (
          <Modal.Actions>
            <Modal.Cancel />
          </Modal.Actions>
        )}
      </Modal.Body>
    </Modal>
  );
}
