import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { api } from '../api';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { DateTime } from '../components/DateTime';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import type { Job } from './model';

type Telemetry = {
  source: string | null;
  unit: string;
  verified: boolean;
  latest: { totalMm: number; observedAt: number } | null;
  candidates: { slot: number; lengthMm: number; estimatedGrams: number | null }[];
  unassignedMm: number;
  interruptions: number;
};
type Debit = {
  spoolId: number;
  grams: number;
  status: 'prepared' | 'sending' | 'uncertain' | 'applied';
  reason: string;
};
const debitTone: Record<Debit['status'], BadgeTone> = {
  prepared: 'warn',
  sending: 'info',
  uncertain: 'warn',
  applied: 'ok',
};
type Slot = { slot: number; spoolmanId: number | null; material: string | null };
export function SpoolReconciliation({
  job,
  slots,
  suggested,
  suggestedReason = '',
  busy,
  setBusy,
  report,
}: {
  job: Job;
  slots: Slot[];
  suggested?: Record<number, number>;
  suggestedReason?: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  report: (changed: boolean) => void;
}) {
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null),
    [debits, setDebits] = useState<Debit[]>([]);
  const [spool, setSpool] = useState(''),
    [grams, setGrams] = useState(''),
    [reason, setReason] = useState('');
  const [ack, setAck] = useState(false),
    [errors, setErrors] = useState<Partial<Record<'spool' | 'grams' | 'reason', string>>>({}),
    [error, setError] = useState('');
  const [resolution, setResolution] = useState<Record<number, string>>({}),
    [evidence, setEvidence] = useState<Record<number, string>>({});
  const changed =
    !!(spool || grams || reason || ack) || [resolution, evidence].some((list) => Object.values(list).some(Boolean));
  useEffect(() => report(changed), [report, changed]);
  const base = `/api/jobs/${encodeURIComponent(job.id)}`;
  const reload = async () => {
    const [t, d] = await Promise.all([
      api<Telemetry>(`${base}/filament-telemetry`),
      api<Debit[]>(`${base}/spool-debits`),
    ]);
    setTelemetry(t);
    setDebits(d);
  };
  useEffect(() => {
    let active = true;
    const update = () =>
      Promise.all([api<Telemetry>(`${base}/filament-telemetry`), api<Debit[]>(`${base}/spool-debits`)])
        .then(([t, d]) => {
          if (active) {
            setTelemetry(t);
            setDebits(d);
          }
        })
        .catch((err: Error) => {
          if (active) setError(err.message);
        });
    void update();
    const timer = job.outcome === 'printing' ? setInterval(update, 5000) : null;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [base, job.outcome]);
  const act = async (path: string, body: object, done?: () => void) => {
    setBusy(true);
    setError('');
    try {
      await api(path, 'POST', body);
      done?.();
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const eligible = [
    ...new Map(slots.filter((slot) => slot.spoolmanId).map((slot) => [slot.spoolmanId, slot])).values(),
  ];
  const free = eligible.filter((slot) => !debits.some((entry) => entry.spoolId === slot.spoolmanId));
  function pick(id: string) {
    const known = suggested?.[Number(id)];
    setSpool(id);
    setGrams(known ? String(known) : '');
    setReason(known ? suggestedReason : '');
    setAck(false);
    setErrors({});
  }
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = checkFields(event.currentTarget, ['spool', 'grams', 'reason']);
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    void act(
      `${base}/spool-debits`,
      { spoolId: Number(spool), grams: Number(grams), reason, soleWriter: ack, confirmed: ack },
      () => pick('')
    );
  }
  return (
    <>
      <h4>{i18n.t('Printer telemetry')}</h4>
      {telemetry?.latest ? (
        <>
          <p>
            {i18n.t(telemetry.source === 'mock.supplies_usage' ? 'Simulated telemetry' : 'Reported total')}:{' '}
            {formatNumber(telemetry.latest.totalMm, 1)} mm · <DateTime value={telemetry.latest.observedAt} focusable />
          </p>
          {telemetry.candidates.map((item) => (
            <p key={item.slot}>
              {i18n.t('Slot')} {item.slot + 1}: {formatNumber(item.lengthMm, 1)} mm
              {item.estimatedGrams != null ? ` · ~${formatNumber(item.estimatedGrams, 2)} g` : ''} ·{' '}
              {i18n.t('unverified')}
            </p>
          ))}
          <p>
            {i18n.t('Unassigned intervals')}: {formatNumber(telemetry.unassignedMm, 1)} mm ·{' '}
            {i18n.t('{{count}} interruptions', { count: telemetry.interruptions })}
          </p>
          <p className="dlg-hint">
            {i18n.t(
              'Telemetry units and slot attribution need verification on this printer. Do not treat these values as measured grams.'
            )}
          </p>
        </>
      ) : (
        <p className="dlg-hint">{i18n.t('No filament telemetry has been observed for this print.')}</p>
      )}
      <h4>{i18n.t('Spoolman consumption')}</h4>
      {debits.map((item) => (
        <div className="filament-debit" key={item.spoolId}>
          <strong>
            Spoolman #{item.spoolId} · {formatNumber(item.grams)} g
          </strong>
          <Badge tone={debitTone[item.status]}>{i18n.t(`Debit status ${item.status}`)}</Badge>
          {item.status === 'prepared' && (
            <Button disabled={busy} onClick={() => void act(`${base}/spool-debits/${item.spoolId}/send`, {})}>
              {i18n.t('Send confirmed debit')}
            </Button>
          )}
          {item.status === 'uncertain' && (
            <>
              <p>
                {i18n.t(
                  'The result is uncertain. Inspect the spool in Spoolman before deciding; do not send it again until reviewed.'
                )}
              </p>
              <Field label={i18n.t('What happened?')}>
                <Select
                  disabled={busy}
                  value={resolution[item.spoolId] || ''}
                  pick={(value) => setResolution({ ...resolution, [item.spoolId]: value })}
                  options={[
                    { id: 'applied', text: i18n.t('Debit was applied') },
                    { id: 'not_applied', text: i18n.t('Debit was not applied') },
                  ]}
                />
              </Field>
              <Field label={i18n.t('Evidence')} help={i18n.t('Say what you saw in Spoolman.')}>
                <input
                  value={evidence[item.spoolId] || ''}
                  onChange={(event) => setEvidence({ ...evidence, [item.spoolId]: event.target.value })}
                />
              </Field>
              <Button
                disabled={busy || !resolution[item.spoolId] || (evidence[item.spoolId] || '').trim().length < 3}
                onClick={() =>
                  void act(
                    `${base}/spool-debits/${item.spoolId}/resolve`,
                    { resolution: resolution[item.spoolId], reason: evidence[item.spoolId] },
                    () => {
                      setResolution({ ...resolution, [item.spoolId]: '' });
                      setEvidence({ ...evidence, [item.spoolId]: '' });
                    }
                  )
                }
              >
                {i18n.t('Record review')}
              </Button>
            </>
          )}
        </div>
      ))}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {['completed', 'failed', 'cancelled'].includes(job.outcome) && free.length > 0 && (
        <form className="form" noValidate onSubmit={prepare}>
          <Field label={i18n.t('Roll')} error={errors.spool}>
            <Select
              name="spool"
              required
              disabled={busy}
              value={spool}
              pick={pick}
              options={free.map((slot) => ({
                id: String(slot.spoolmanId),
                text: `Spoolman #${slot.spoolmanId}`,
                detail: [`${i18n.t('Slot')} ${slot.slot + 1}`, slot.material].filter(Boolean).join(' · '),
              }))}
              detailed
            />
          </Field>
          <Field label={i18n.t('Reviewed consumption (g)')} error={errors.grams}>
            <input
              name="grams"
              type="number"
              step="any"
              min="0.001"
              max="100000"
              value={grams}
              onChange={(event) => setGrams(event.target.value)}
              required
            />
          </Field>
          <Field label={i18n.t('Weight source and reason')} error={errors.reason}>
            <input
              name="reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={3}
              maxLength={500}
              required
            />
          </Field>
          <Checkbox
            checked={ack}
            onChange={(event) => setAck(event.target.checked)}
            label={i18n.t('I reviewed the weight and confirm no other integration records this consumption.')}
          />
          <Modal.Actions>
            <Modal.Cancel />
            <Button type="submit" variant="primary" disabled={busy || !ack || !spool}>
              {i18n.t('Prepare debit')}
            </Button>
          </Modal.Actions>
        </form>
      )}
    </>
  );
}
