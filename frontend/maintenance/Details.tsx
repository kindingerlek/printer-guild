import { FileDrop } from '../components/FileDrop';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { formatMoney } from '../currency';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';
import { DateTime } from '../components/DateTime';
import { checkFields } from '../components/Field';
import { IconButton } from '../components/Tooltip';
import { formatDate } from '../dates';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { askDiscard } from '../components/leaveGuard';
import { useEditGuard } from './editGuard';
import { useInlineFields } from '../spools/useInlineFields';
import { CostFields, costNames, costsBody, costsOf } from './CostFields';
import type { Costs } from './CostFields';
import { ACCEPT, uploadFile } from './RecordDialog';
import { reminderLabel } from './PlanDialog';
import { describeSchedule, formatHours, leftText, parseHours, recordStatus, statusLabels } from './model';
import type { MaintenanceRecord, Plan } from './model';
import { Markdown } from '../richtext/Markdown';

const tones: Record<string, BadgeTone> = {
  overdue: 'danger',
  today: 'warn',
  upcoming: 'info',
  done: 'ok',
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={tones[status]}>{i18n.t(statusLabels[status])}</Badge>;
}

export function Due({
  dueDate,
  dueHours,
  focusable,
}: {
  dueDate: string | null;
  dueHours: number | null;
  focusable?: boolean;
}) {
  return (
    <>
      {dueDate && <DateTime value={dueDate} focusable={focusable} />}
      {dueDate && dueHours != null && ` ${i18n.t('or')} `}
      {dueHours != null && formatHours(dueHours)}
    </>
  );
}
// A date within a week already reads as "in 3 days", so only further ones say how long.
export const timeLeft = (plan: Pick<Plan, 'daysLeft' | 'hoursLeft'>) =>
  leftText({
    daysLeft: plan.daysLeft != null && Math.abs(plan.daysLeft) > 7 ? plan.daysLeft : null,
    hoursLeft: plan.hoursLeft,
  });

function Fields({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="maintenance-fields">
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) => (
          <div key={label}>
            <dt>{i18n.t(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function PlanDetails({
  plan,
  revision,
  complete,
}: {
  plan: Plan;
  revision: number;
  // Left out for those who can't.
  complete?: () => void;
}) {
  const [history, setHistory] = useState<MaintenanceRecord[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<{ records: MaintenanceRecord[] }>(`/api/maintenance/records?plan=${encodeURIComponent(plan.id)}`)
      .then((r) => active && setHistory(r.records))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [plan.id, revision]);
  const reminders = [
    ...(plan.dueDate ? plan.remindDays.map((n) => reminderLabel('days', n)) : []),
    ...(plan.dueHours != null ? plan.remindHours.map((n) => reminderLabel('hours', n)) : []),
  ];
  return (
    <div className="finance-receipt">
      {complete && plan.status !== 'ended' && (
        <div className="maintenance-actions">
          <Button size="small" onClick={complete}>
            {i18n.t('Complete with costs, photos or notes')}
          </Button>
        </div>
      )}
      <Fields
        rows={[
          [
            'Due',
            <>
              <Due dueDate={plan.dueDate} dueHours={plan.dueHours} focusable />
              {timeLeft(plan) && ` · ${timeLeft(plan)}`}
            </>,
          ],
          ['Missed cycles', plan.missed || null],
          ['Schedule', describeSchedule(plan)],
          [
            'Next date counts from',
            plan.rrule && i18n.t(plan.mode === 'fixed' ? 'The calendar, even when done late' : 'The day it was done'),
          ],
          ['Reminders', reminders.join(' · ') || i18n.t('No reminders')],
          ['Time of day', plan.dueDate && reminders.length ? plan.notifyAt : null],
          [
            'Who is reminded',
            plan.recipientNames.length ? plan.recipientNames.join(', ') : i18n.t('Whoever manages maintenance'),
          ],
          ['Created by', plan.createdBy],
          ['Notes', plan.notes && <Markdown className="maintenance-notes" text={plan.notes} />],
        ]}
      />
      <h4>{i18n.t('History')}</h4>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {!history.length && !error && <p className="finance-caption">{i18n.t('Not done yet.')}</p>}
      <ul className="maintenance-history">
        {history.map((r) => (
          <li key={r.id}>
            <a href={`#maintenance/record/${r.id}`}>
              <DateTime value={r.doneOn} />
            </a>{' '}
            <StatusBadge status={recordStatus(r)} />
            <span>{r.actor}</span>
            {!!r.totalCents && <strong>{formatMoney(r.totalCents)}</strong>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RecordDetails({
  record,
  today,
  changed,
  undo,
}: {
  record: MaintenanceRecord;
  today: string;
  changed: (record: MaintenanceRecord) => void;
  undo: () => void;
}) {
  // The author's time to correct it can run out with the page open; the server decides.
  const canChange = record.canChange;
  const [costs, setCosts] = useState<Costs>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const patch = async (body: object) =>
    changed(await api<MaintenanceRecord>(`/api/maintenance/records/${record.id}`, 'PATCH', body));
  // What is typed, without the row keys, which differ each time the editor opens.
  const answers = (value: Costs) =>
    JSON.stringify([value.extra, value.rows.map(({ name, quantity, price }) => [name, quantity, price])]);
  const costsChanged = () => !!costs && answers(costs) !== answers(costsOf(record));
  const closeCosts = () => setCosts(undefined);
  async function cancelCosts() {
    if (busy || (costsChanged() && !(await askDiscard()))) return;
    closeCosts();
  }
  useEditGuard(!!costs, { busy: () => busy, changed: costsChanged, discard: closeCosts });
  const { editable } = useInlineFields(
    { title: record.title, doneOn: record.doneOn, hours: String(record.hours ?? ''), notes: record.notes },
    (key, value) => patch({ [key]: key === 'hours' ? parseHours(value) : value })
  );
  const field = (...args: Parameters<typeof editable>) => (canChange ? editable(...args) : args[2] || '—');
  const costCell = (label: string) =>
    canChange ? (
      <button
        type="button"
        className="filament-value"
        aria-label={`${i18n.t('Edit')} · ${i18n.t('Costs')} · ${label}`}
        onClick={() => {
          setFieldErrors({});
          setCosts(costsOf(record));
        }}
      >
        {label}
      </button>
    ) : (
      <span>{label}</span>
    );
  const doneLabel = record.status === 'done' ? 'Done on' : 'Skipped on';
  const planned =
    record.dueDate || record.dueHours != null ? (
      <Due dueDate={record.dueDate} dueHours={record.dueHours} focusable />
    ) : null;
  return (
    <div className="finance-receipt">
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <Fields
        rows={[
          [
            'Title',
            field('title', 'Title', record.title, 'text', { required: true, maxLength: 120, pattern: '.*\\S.*' }),
          ],
          [doneLabel, field('doneOn', doneLabel, formatDate(record.doneOn), 'date', { required: true, max: today })],
          ['Was due', planned],
          ['Missed cycles', record.missed || null],
          [
            'Hour meter',
            field('hours', 'Hour meter', record.hours != null ? formatHours(record.hours) : '', 'text', {
              required: true,
              inputMode: 'decimal',
              pattern: '\\s*\\d+([.,]\\d+)?\\s*',
            }),
          ],
          [
            'Recorded by',
            <>
              {record.actor} · <DateTime value={record.createdAt} focusable />
            </>,
          ],
          [
            'Undone by',
            record.voidedAt && (
              <>
                {record.voidedBy} · <DateTime value={record.voidedAt} focusable /> · {record.voidReason}
              </>
            ),
          ],
          ['Plan', record.plan && <a href={`#maintenance/plan/${record.plan}`}>{i18n.t('Open plan')}</a>],
        ]}
      />
      <h4>{i18n.t('Notes')}</h4>
      <div className="maintenance-notes">
        {field('notes', 'Notes', record.notes && <Markdown text={record.notes} />, 'textarea', { maxLength: 4000 })}
      </div>
      {costs ? (
        <>
          <h4>{i18n.t('Costs')}</h4>
          <form
            className="form maintenance-form maintenance-costs"
            noValidate
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || e.defaultPrevented) return;
              // Or the same key press would dismiss the question it opens.
              e.preventDefault();
              if (!e.repeat) void cancelCosts();
            }}
            onSubmit={(e) => {
              e.preventDefault();
              const errors = checkFields(e.currentTarget, costNames(costs));
              setFieldErrors(errors);
              if (Object.keys(errors).length) return;
              void run(async () => {
                await patch(costsBody(costs));
                setCosts(undefined);
              });
            }}
          >
            <CostFields costs={costs} change={setCosts} errors={fieldErrors} />
            <div className="maintenance-actions">
              <Button size="small" disabled={busy} onClick={() => void cancelCosts()}>
                {i18n.t('Cancel')}
              </Button>
              <Button variant="primary" size="small" type="submit" disabled={busy}>
                {i18n.t('Save')}
              </Button>
            </div>
          </form>
        </>
      ) : (
        record.parts &&
        record.status === 'done' &&
        (!!record.totalCents || !!record.parts.length || canChange) && (
          <>
            <h4>{i18n.t('Costs')}</h4>
            <ul className="maintenance-history">
              {record.parts.map((p, i) => (
                <li key={i}>
                  {costCell(`${p.quantity} × ${p.name}`)}
                  <strong>{formatMoney(p.quantity * p.unitCents)}</strong>
                </li>
              ))}
              {!!record.extraCents && (
                <li>
                  {costCell(i18n.t('Other costs'))}
                  <strong>{formatMoney(record.extraCents)}</strong>
                </li>
              )}
              <li>
                {costCell(i18n.t('Total'))}
                <strong>{formatMoney(record.totalCents || 0)}</strong>
              </li>
            </ul>
            {!!record.totalCents && (
              <p className="finance-caption">
                {i18n.t(
                  !record.shared
                    ? 'Kept on this record only.'
                    : record.reversed
                      ? 'The shared expense was reversed in the statement.'
                      : 'Shared between the owners in the statement.'
                )}
              </p>
            )}
          </>
        )
      )}
      {record.files && (!!record.files.length || canChange) && (
        <>
          <h4>{i18n.t('Photos and receipts')}</h4>
          <ul className="maintenance-files">
            {record.files.map((f) => (
              <li key={f.id}>
                <a href={`/api/maintenance/files/${f.id}`} target="_blank" rel="noreferrer">
                  {f.type.startsWith('image/') && <img src={`/api/maintenance/files/${f.id}`} alt="" loading="lazy" />}
                  <span>{f.name}</span>
                </a>
                {canChange && (
                  <IconButton
                    label={i18n.t('Remove {{name}}', { name: f.name })}
                    disabled={busy}
                    onClick={async () => {
                      if (
                        !(await askConfirm({
                          title: i18n.t('Remove {{name}}', { name: f.name }) + '?',
                          message: i18n.t('The file is deleted for good.'),
                          action: i18n.t('Remove'),
                          danger: true,
                        }))
                      )
                        return;
                      void run(async () => {
                        await api(`/api/maintenance/files/${f.id}`, 'DELETE');
                        changed({ ...record, files: record.files?.filter((x) => x.id !== f.id) });
                      });
                    }}
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
          {canChange && record.files.length < 10 && (
            <FileDrop
              hint={i18n.t('Attach a file')}
              accept={ACCEPT}
              previewModel={false}
              disabled={busy}
              onChange={(file) => {
                if (file) void run(async () => changed(await uploadFile(record.id, file)));
              }}
            />
          )}
        </>
      )}
      {canChange && (
        <div className="maintenance-actions">
          <Button variant="ghost" onClick={undo}>
            {i18n.t('Undo this record')}
          </Button>
        </div>
      )}
    </div>
  );
}
