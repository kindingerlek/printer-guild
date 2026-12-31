import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { checkFields, Field } from '../components/Field';
import { askDiscard } from '../components/leaveGuard';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import type { SelectOption } from '../components/Select';
import { SectionTabs } from '../components/SettingsTabs';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { may } from '../permissions';
import { FailurePicture, failureTitle } from '../printers/FailureWatch';
import type { Failure } from '../printers/FailureWatch';
import { ClosingPanel } from './ClosingPanel';
import { Facts } from './Facts';
import { duration, endReason, outcomeName, outcomeTone } from './model';
import type { Job } from './model';
import { rollName } from './rollName';
import { useFormChanges } from './useFormChanges';

export interface Detail {
  revision: number;
  certainty: string;
  decided: boolean;
  settled: boolean;
  outcome: string;
  startedAt?: number | null;
  endedAt?: number | null;
  owner: string | null;
  request?: { id: string; title: string; version: number } | null;
  rolls: { roll: string; grams: number | null; source: string; reason?: string }[];
  issues: string[];
  unassigned: { slot: number | null; grams: number | null }[];
  options?: { roll: string }[];
  candidates?: { requestId: string; version: number }[];
  people?: { id: string; username: string }[];
  requests?: { id: string; version: number; title: string; owner?: string | null }[];
  may: { link: boolean; requests: boolean; reconcile: boolean };
  reconciled: boolean;
  alerts?: (Failure & { answer?: 'watch' | 'silence' | null; answeredBy?: string | null })[];
  own?: boolean; // theirs, and someone else has to give it to another person
}
type Save = (action: string, body: object) => Promise<void>;
type FormProps = { data: Detail; busy: boolean; save: Save; report: (changed: boolean) => void };

const sources: Record<string, string> = {
  slicer: 'Slicer’s estimate',
  gcode: 'Measured from the G-code',
  progress: 'Estimated from the progress',
  telemetry: 'Reported by the printer',
  manual: 'Entered by a person',
};
const issueTexts: Record<string, string> = {
  snapshot: 'The rolls in the printer weren’t recorded when this print started.',
  weight: 'The weight of part of the filament is unknown.',
  slot: 'The hub isn’t sure which slots this print used.',
  unlinked: 'One of the rolls isn’t linked to Spoolman.',
  debit: 'A weight was already taken from Spoolman for this print, and it replaces the estimate.',
};

const ownerName = (owner: string) => (owner === 'Former member' ? i18n.t(owner) : owner);

// Who a print was for, and how sure that is.
export function madeFor({ certainty, decided, owner }: Pick<Detail, 'certainty' | 'decided' | 'owner'>): string {
  if (certainty === 'confirmed') return owner ? ownerName(owner) : i18n.t('Unassigned');
  if (certainty === 'suggested') return i18n.t('Not confirmed. One request may match.');
  if (certainty === 'ambiguous') return i18n.t('Not confirmed. More than one request may match.');
  return i18n.t(decided ? 'External print' : 'Not confirmed');
}

function Usage({ data }: { data: Detail }) {
  return (
    <>
      <h4>{i18n.t(data.reconciled ? 'Reconciled usage' : 'Estimated usage')}</h4>
      {data.rolls.length || data.unassigned.length ? (
        <ul className="cost-lines">
          {data.rolls.map((roll) => (
            <li key={roll.roll}>
              <span>
                <strong>{rollName(roll.roll)}</strong>
                <small>
                  {i18n.t(sources[roll.source] || 'Estimate')}
                  {roll.reason && ` · ${roll.reason}`}
                </small>
              </span>
              <span>{formatNumber(roll.grams)} g</span>
            </li>
          ))}
          {data.unassigned.map((line, index) => (
            <li key={index}>
              <span>
                <strong>{i18n.t('Unknown roll')}</strong>
                {line.slot != null && (
                  <small>
                    {i18n.t('Slot')} {line.slot + 1}
                  </small>
                )}
              </span>
              <span>{line.grams == null ? '—' : `${formatNumber(line.grams)} g`}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{i18n.t('No filament estimate for this job')}</p>
      )}
      {!!data.issues.length && (
        <ul className="attempt-issues">
          {data.issues.map((issue) => (
            <li key={issue}>{i18n.t(issueTexts[issue] || issue)}</li>
          ))}
        </ul>
      )}
    </>
  );
}

// What failure detection saw during the print, and what people said about it.
function Failures({ data, job }: { data: Detail; job: Job }) {
  if (!data.alerts?.length) return null;
  return (
    <>
      <h4>{i18n.t('Possible failures')}</h4>
      <ul className="failure-list">
        {data.alerts.map((alert) => (
          <li key={alert.id}>
            <FailurePicture failure={alert} src={`/api/jobs/${encodeURIComponent(job.id)}/failures/${alert.id}`} />
            <div className="failure-text">
              <strong>{failureTitle(alert.level)}</strong>
              <DateTime value={alert.at} focusable />
              {alert.pause && (
                <span>{i18n.t(alert.pause === 'failed' ? 'The hub couldn’t pause it' : 'Paused by the hub')}</span>
              )}
              {alert.answer && (
                <span>
                  {[
                    i18n.t(alert.answer === 'silence' ? 'Silenced for the rest of the print' : 'Kept watching'),
                    alert.answeredBy,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AttemptSummary({ data, job, close }: { data: Detail; job: Job; close?: () => void }) {
  const { request } = data;
  return (
    <>
      <Facts
        list={[
          [
            i18n.t('Outcome'),
            <>
              <Badge tone={outcomeTone(data.outcome)}>{outcomeName(data.outcome)}</Badge>{' '}
              {job.manual && <Badge>{i18n.t('manual')}</Badge>}
            </>,
          ],
          [i18n.t('What happened?'), job.endReason && endReason(job.endReason)],
          [i18n.t('Made for'), madeFor(data)],
          [
            i18n.t('Request'),
            request && (
              <a href={`#request/${encodeURIComponent(request.id)}`} onClick={close}>
                {request.title} · v{request.version}
              </a>
            ),
          ],
          [i18n.t('Printer'), job.printerName],
          [i18n.t('File'), job.file],
          [i18n.t('Started'), <DateTime value={job.startedAt} focusable />],
          [i18n.t('Ended'), !!data.endedAt && <DateTime value={data.endedAt} focusable />],
          [i18n.t('Print time'), !!job.printSeconds && duration(job.printSeconds)],
          [i18n.t('Items / plate'), job.quantitySet && formatNumber(job.quantity)],
        ]}
      />
      <Failures data={data} job={job} />
      <Usage data={data} />
      {data.settled && (may('history:manage') || may('inventory:reconcile')) && (
        <p className="dlg-hint">
          {i18n.t('This print is already on someone’s account or closed, so this can’t change.')}
        </p>
      )}
    </>
  );
}

type Choice = { to: string; user?: string; request?: string; version?: number };

function AssignmentForm({ data, busy, save, report }: FormProps) {
  const form = useFormChanges(report);
  const [errors, setErrors] = useState<{ target?: string; reason?: string }>({});
  const choices: (Choice & Omit<SelectOption, 'id'>)[] = [
    { to: 'external', text: i18n.t('External print') },
    ...(data.people || []).map((p) => ({ to: 'user', user: p.id, text: p.username, group: i18n.t('People') })),
    ...(data.requests || []).map((r) => ({
      to: 'request',
      request: r.id,
      version: r.version,
      text: `${r.title} · v${r.version}`,
      detail: [
        r.owner && ownerName(r.owner),
        data.candidates?.some((c) => c.requestId === r.id && c.version === r.version) && i18n.t('Possible match'),
      ]
        .filter(Boolean)
        .join(' · '),
      group: i18n.t('Requests'),
    })),
  ];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = checkFields(event.currentTarget, ['target', 'reason']);
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    const fields = new FormData(event.currentTarget);
    const { to, user, request, version } = choices[Number(fields.get('target'))];
    void save('link', { to, user, request, version, reason: fields.get('reason') });
  }
  return (
    <form {...form} className="form" noValidate onSubmit={submit}>
      <Facts list={[[i18n.t('Made for'), madeFor(data)]]} />
      {data.own && (
        <p className="dlg-hint">
          {i18n.t('This is your own print. Someone else has to assign it to another person or to nobody.')}
        </p>
      )}
      <Field label={i18n.t('Assign print to')} error={errors.target}>
        <Select
          name="target"
          required
          disabled={busy}
          placeholder={i18n.t('Choose')}
          options={choices.map(({ text, detail, group }, index) => ({ id: String(index), text, detail, group }))}
        />
      </Field>
      <Field label={i18n.t('Reason')} error={errors.reason}>
        <input name="reason" required minLength={3} maxLength={500} disabled={busy} />
      </Field>
      <Modal.Actions>
        <Modal.Cancel />
        <Button type="submit" variant="primary" disabled={busy}>
          {i18n.t('Confirm assignment')}
        </Button>
      </Modal.Actions>
    </form>
  );
}

function UsageForm({ data, busy, save, report }: FormProps) {
  const form = useFormChanges(report);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const rolls = [...new Set([...(data.options || []).map((r) => r.roll), ...data.rolls.map((r) => r.roll), 'unknown'])];
  const decided = data.certainty === 'confirmed' || (data.certainty === 'external' && data.decided);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = checkFields(event.currentTarget, [...rolls, 'reason']);
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    const fields = new FormData(event.currentTarget);
    void save('reconcile', {
      rolls: rolls.filter((r) => fields.get(r) !== '').map((r) => ({ roll: r, grams: Number(fields.get(r)) })),
      reason: fields.get('reason'),
    });
  }
  return (
    <>
      {!decided && <p className="dlg-hint warn">{i18n.t('First say who this print was for.')}</p>}
      <Usage data={data} />
      <form {...form} className="form" noValidate onSubmit={submit}>
        <p className="dlg-hint">{i18n.t('Enter the weight each roll used. Leave the ones that weren’t used blank.')}</p>
        {rolls.map((r) => (
          <Field key={r} label={`${rollName(r)} (g)`} error={errors[r]}>
            <input
              name={r}
              type="number"
              min="0"
              max="100000"
              step="0.001"
              disabled={busy}
              defaultValue={data.rolls.find((v) => v.roll === r)?.grams ?? ''}
            />
          </Field>
        ))}
        <Field
          label={i18n.t('Reason')}
          error={errors.reason}
          help={i18n.t('Needed when a weight differs from the estimate or something above needs review.')}
        >
          <input name="reason" maxLength={500} disabled={busy} />
        </Field>
        <Modal.Actions>
          <Modal.Cancel />
          <Button type="submit" variant="primary" disabled={busy}>
            {i18n.t('Reconcile usage')}
          </Button>
        </Modal.Actions>
      </form>
    </>
  );
}

type Tab = 'summary' | 'assignment' | 'usage' | 'closing';

// Everything about one print. Each task has its own tab with its own save button.
export function AttemptDialog({ job, close }: { job: Job; close: () => void }) {
  const path = '/api/jobs/' + encodeURIComponent(job.id) + '/attempt';
  const [data, setData] = useState<Detail | null>(null),
    [chosen, setChosen] = useState<Tab>('summary'),
    [changed, setChanged] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    api<Detail>(path)
      .then((d) => active && setData(d))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [path, attempt]);
  const save: Save = async (action, body) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setData(await api<Detail>(path + '/' + action, 'POST', { ...body, revision: data?.revision }));
      setNotice(i18n.t('Saved'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const tabs: [Tab, string][] = [['summary', 'Summary']];
  if (data?.may.link) tabs.push(['assignment', 'Assignment']);
  if (data?.may.reconcile) tabs.push(['usage', 'Filament']);
  if (data && data.outcome !== 'printing' && may('costs:spools')) tabs.push(['closing', 'Cost']);
  const tab = tabs.some(([id]) => id === chosen) ? chosen : 'summary';
  async function open(next: Tab) {
    if (next === tab || busy) return;
    // Another tab replaces this one, along with what was typed here.
    if (changed && !(await askDiscard())) return;
    setChanged(false);
    setError('');
    setNotice('');
    setChosen(next);
  }
  const form = data && { data, busy, save, report: setChanged };
  return (
    <Modal
      size="medium"
      title={job.item}
      subtitle={i18n.t('Print attempt')}
      onClose={close}
      dirty={changed}
      busy={busy}
      className="attempt-dialog"
    >
      <Modal.Body className="form">
        {tabs.length > 1 && (
          <SectionTabs current={tab} tabs={tabs} label="Print attempt" onSelect={(id) => void open(id)} />
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {!data &&
          (error ? (
            <Button onClick={() => setAttempt((count) => count + 1)}>{i18n.t('Try again')}</Button>
          ) : (
            <p>{i18n.t('Loading…')}</p>
          ))}
        {data && tab === 'summary' && <AttemptSummary data={data} job={job} close={close} />}
        {form && tab === 'assignment' && <AssignmentForm key={form.data.revision} {...form} />}
        {form && tab === 'usage' && <UsageForm key={form.data.revision} {...form} />}
        {data && tab === 'closing' && (
          <ClosingPanel
            id={job.id}
            revision={data.revision}
            busy={busy}
            setBusy={setBusy}
            report={setChanged}
            closed={() => void api<Detail>(path).then(setData, (e: Error) => setError(e.message))}
          />
        )}
      </Modal.Body>
    </Modal>
  );
}
