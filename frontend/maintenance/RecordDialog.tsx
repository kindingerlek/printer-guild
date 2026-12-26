import { FileDrop } from '../components/FileDrop';
import { PersonSelect } from '../components/PersonSelect';
import { useRef, useState } from 'react';
import i18n from '../i18n';
import { categoryName } from '../finance/labels';
import { api } from '../api';
import { useCurrency } from '../currency';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { Field, checkFields } from '../components/Field';
import { Select } from '../components/Select';
import { Modal } from '../components/Modal';
import { CostFields, costNames, costsBody, costsTotal, emptyCosts } from './CostFields';
import { formatHours, newRequestId, parseHours } from './model';
import type { MaintenanceRecord, Overview, Plan } from './model';
import { RichText } from '../richtext/RichText';

export const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';
export async function uploadFile(record: string, file: File) {
  const response = await fetch(
    `/api/maintenance/records/${encodeURIComponent(record)}/files?name=${encodeURIComponent(file.name)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      data.error ? i18n.t(data.error) : i18n.t('Request failed ({{status}})', { status: response.status })
    );
  return data as MaintenanceRecord;
}

// Completes a plan, or records maintenance that wasn't planned.
export function RecordDialog({
  overview,
  plan,
  printer: initialPrinter,
  close,
  saved,
}: {
  overview: Overview;
  plan?: Plan;
  printer?: string;
  close: () => void;
  saved: (record: MaintenanceRecord) => void;
}) {
  useCurrency();
  const [printer, setPrinter] = useState(plan?.printer || initialPrinter || overview.printers[0]?.id || '');
  const [costs, setCosts] = useState(emptyCosts);
  const [share, setShare] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  const target = overview.printers.find((p) => p.id === printer);
  const total = costsTotal(costs);
  const canShare = !!overview.partners?.length && !!target?.shared;
  return (
    <Modal
      size="medium"
      title={i18n.t(plan ? 'Complete maintenance' : 'Record maintenance')}
      subtitle={plan && `${plan.title} · ${plan.printerName}`}
      onClose={close}
      busy={busy}
    >
      <Modal.Body>
        <form
          className="form maintenance-form"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const errors = checkFields(e.currentTarget, [
              'title',
              'printer',
              'doneOn',
              'hours',
              ...costNames(costs),
              'paidBy',
              'categoryId',
            ]);
            setFieldErrors(errors);
            if (Object.keys(errors).length) return;
            const form = new FormData(e.currentTarget);
            const hours = String(form.get('hours') || '');
            const body = {
              ...(plan ? { revision: plan.revision } : { printer, title: form.get('title') }),
              doneOn: form.get('doneOn'),
              hours: hours.trim() ? parseHours(hours) : null,
              notes: form.get('notes'),
              ...costsBody(costs),
              share:
                share && canShare && total ? { paidBy: form.get('paidBy'), categoryId: form.get('categoryId') } : null,
            };
            // The same answers sent again are the same record.
            const key = JSON.stringify(body);
            if (request.current?.key !== key) request.current = { key, id: newRequestId() };
            setBusy(true);
            setError('');
            let record: MaintenanceRecord;
            try {
              record = await api<MaintenanceRecord>(
                plan ? `/api/maintenance/plans/${plan.id}/complete` : '/api/maintenance/records',
                'POST',
                { ...body, requestId: request.current.id }
              );
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
              return;
            }
            const failed: string[] = [];
            for (const file of files) {
              try {
                record = await uploadFile(record.id, file);
              } catch (err) {
                failed.push(`${file.name}: ${(err as Error).message}`);
              }
            }
            const message = failed.length
              ? i18n.t('Maintenance recorded, but some files were not attached: {{files}}', {
                  files: failed.join('; '),
                })
              : i18n.t('Maintenance recorded');
            window.dispatchEvent(new CustomEvent('hub:toast', { detail: { message, bad: !!failed.length } }));
            saved(record);
          }}
        >
          {!plan && (
            <div className="form-row">
              <Field label={i18n.t('What was done')} error={fieldErrors.title}>
                <input name="title" required maxLength={120} autoFocus />
              </Field>
              <Field label={i18n.t('Printer')} error={fieldErrors.printer}>
                <Select
                  name="printer"
                  required
                  value={printer}
                  pick={setPrinter}
                  options={overview.printers.map((p) => ({ id: p.id, text: p.name }))}
                />
              </Field>
            </div>
          )}
          <div className="form-row">
            <Field label={i18n.t('Done on')} error={fieldErrors.doneOn}>
              <input name="doneOn" type="date" defaultValue={overview.today} max={overview.today} required />
            </Field>
            <Field
              label={i18n.t('Hour meter')}
              error={fieldErrors.hours}
              help={
                target && i18n.t('Left empty, it takes {{hours}} from the meter.', { hours: formatHours(target.hours) })
              }
            >
              <input name="hours" inputMode="decimal" pattern="\s*\d+([.,]\d+)?\s*" />
            </Field>
          </div>
          <Field label={i18n.t('Notes')}>
            <RichText name="notes" rows={3} maxLength={4000} />
          </Field>
          <section className="maintenance-section">
            <h4>{i18n.t('Parts and costs (optional)')}</h4>
            <CostFields costs={costs} change={setCosts} errors={fieldErrors} />
            {!!total && canShare && (
              <Checkbox
                label={i18n.t('Share this cost between the owners in the statement')}
                checked={share}
                onChange={(e) => setShare(e.target.checked)}
              />
            )}
            {!!total && !canShare && overview.partners && (
              <p className="finance-caption">
                {i18n.t('Kept on this record only. To share costs, set the printer shares in the statement.')}
              </p>
            )}
            {!!total && canShare && share && (
              <div className="form-row">
                <Field label={i18n.t('Paid by')} error={fieldErrors.paidBy}>
                  <PersonSelect name="paidBy" required people={overview.partners} />
                </Field>
                <Field label={i18n.t('Category')} error={fieldErrors.categoryId}>
                  <Select
                    name="categoryId"
                    required
                    defaultValue={
                      overview.categories?.some((c) => c.id === 'preventive') && plan
                        ? 'preventive'
                        : overview.categories?.[0]?.id
                    }
                    options={(overview.categories || []).map((c) => ({ id: c.id, text: categoryName(c.name) }))}
                  />
                </Field>
              </div>
            )}
          </section>
          <FileDrop
            multiple
            limit={10}
            hint={i18n.t('Photos and receipts') + ' · ' + i18n.t('Up to 10 images or PDFs, 10 MB each.')}
            accept={ACCEPT}
            previewModel={false}
            disabled={busy}
            onChange={setFiles}
          />
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy || !printer}>
              {i18n.t(plan ? 'Complete maintenance' : 'Record maintenance')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
