import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { may } from '../permissions';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { Field, checkFields } from '../components/Field';
import { Select } from '../components/Select';
import { Modal } from '../components/Modal';
import { Panel } from '../components/Panel';
import { formatHours, parseHours } from './model';
import type { Printer } from './model';

type Entry = {
  id: number;
  kind: 'reading' | 'adjustment' | 'log';
  hours: number;
  totalHours: number;
  reason: string;
  actorId?: string;
  actor: string;
  at: number;
};
const kinds = { reading: 'Meter reading', adjustment: 'Adjustment', log: 'Print deleted from the job log' };

function MeterDialog({ printer, close }: { printer: Printer; close: () => void }) {
  const [data, setData] = useState<{ hours: number; entries: Entry[] }>();
  const [kind, setKind] = useState<'reading' | 'adjustment'>('adjustment');
  const [hours, setHours] = useState('');
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ hours?: string; reason?: string }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/api/maintenance/meter/${encodeURIComponent(printer.id)}`;
  useEffect(() => {
    let active = true;
    api<{ hours: number; entries: Entry[] }>(path)
      .then((d) => active && setData(d))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [path]);
  return (
    <Modal
      size="medium"
      title={i18n.t('Hour meter')}
      subtitle={`${printer.name} · ${formatHours(data?.hours ?? printer.hours)}`}
      onClose={close}
      busy={busy}
      dirty={!!hours || !!reason}
    >
      <Modal.Body>
        <p className="finance-caption">
          {i18n.t('Counts every print the hub watched, also failed and cancelled ones, plus the entries below.')}
        </p>
        {may('maintenance:manage') && (
          <form
            className="form maintenance-form"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              const errors = checkFields(e.currentTarget, ['hours', 'reason']);
              setFieldErrors(errors);
              if (Object.keys(errors).length) return;
              setBusy(true);
              setError('');
              try {
                setData(await api(path, 'POST', { kind, hours: parseHours(hours), reason }));
                setHours('');
                setReason('');
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="form-row">
              <Field label={i18n.t('Entry')}>
                <Select
                  value={kind}
                  pick={setKind}
                  options={[
                    { id: 'adjustment', text: i18n.t('Add or subtract hours') },
                    { id: 'reading', text: i18n.t('Set the current total') },
                  ]}
                />
              </Field>
              <Field
                label={i18n.t('Hours')}
                error={fieldErrors.hours}
                help={i18n.t(
                  kind === 'reading'
                    ? 'The total the meter should show, such as 850.'
                    : 'Such as +2, or -1 to take hours off.'
                )}
              >
                <input
                  name="hours"
                  required
                  inputMode="text"
                  pattern="[+\-]?\d+([.,]\d+)?"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                />
              </Field>
            </div>
            <Field label={i18n.t('Reason')} error={fieldErrors.reason}>
              <input
                name="reason"
                required
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <div>
              <Button variant="primary" type="submit" disabled={busy}>
                {i18n.t('Add entry')}
              </Button>
            </div>
          </form>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {!!data?.entries.length && (
          <section className="maintenance-section">
            <h4>{i18n.t('Entries')}</h4>
            <ul className="maintenance-history">
              {data.entries.map((entry) => (
                <li key={entry.id}>
                  <span>
                    <strong>
                      {entry.hours > 0 ? '+' : ''}
                      {formatHours(entry.hours)}
                    </strong>{' '}
                    → {formatHours(entry.totalHours)} · {i18n.t(kinds[entry.kind])} · {entry.reason}
                    <small className="finance-entry-id">
                      {entry.actor} · <DateTime value={entry.at} />
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Modal.Body>
    </Modal>
  );
}

export function MeterPanel({ printers }: { printers: Printer[] }) {
  const [open, setOpen] = useState<Printer>();
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>{i18n.t('Hour meters')}</Panel.Title>
      </Panel.Header>
      {printers.map((p) => (
        <div className="maintenance-meter" key={p.id}>
          <span>{p.name}</span>
          <span className="meter-hours">
            <strong>{formatHours(p.hours)}</strong>{' '}
            <Button
              size="small"
              variant="ghost"
              onClick={() => setOpen(p)}
              aria-label={i18n.t('Hour meter entries of {{printer}}', { printer: p.name })}
            >
              {i18n.t('Entries')}
            </Button>
          </span>
        </div>
      ))}
      {open && <MeterDialog printer={open} close={() => setOpen(undefined)} />}
    </Panel>
  );
}
