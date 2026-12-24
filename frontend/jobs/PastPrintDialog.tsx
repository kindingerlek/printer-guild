import i18n from '../i18n';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import type { Job, JobPrinter } from './model';

const names = ['file', 'plates', 'quantity', 'hours', 'date'] as const;

export function PastPrintDialog({
  jobs,
  printers,
  close,
  added,
}: {
  jobs: Job[];
  printers: JobPrinter[];
  close: () => void;
  added: (message: string) => void;
}) {
  const [quantity, setQuantity] = useState('1'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [errors, setErrors] = useState<Partial<Record<(typeof names)[number], string>>>({});
  const known = [...new Map(jobs.map((job) => [job.item.toLowerCase(), job.item])).values()];
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = checkFields(event.currentTarget, names);
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    data.date = data.date ? `${data.date}T12:00:00` : '';
    setBusy(true);
    setError('');
    try {
      await api('/api/jobs', 'POST', data);
      added(i18n.t('Added {{plates}} × {{file}}', { plates: data.plates, file: data.file }));
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      size="medium"
      title={i18n.t('Add past prints')}
      subtitle={i18n.t('For prints made before the hub was logging. Each plate becomes one completed job.')}
      onClose={close}
      busy={busy}
    >
      <Modal.Body>
        <form className="form" noValidate onSubmit={save}>
          <Field label={i18n.t('Item or file name')} error={errors.file}>
            {(control) => (
              <>
                <input
                  {...control}
                  name="file"
                  list="known-items"
                  required
                  autoComplete="off"
                  onChange={(event) => {
                    const hit = jobs.find(
                      (job) => job.item.toLowerCase() === event.target.value.trim().toLowerCase() && job.quantitySet
                    );
                    if (hit) setQuantity(String(hit.quantity));
                  }}
                />
                <datalist id="known-items">
                  {known.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <div className="form-row">
            <Field label={i18n.t('Plates printed')} error={errors.plates}>
              <input name="plates" type="number" min="1" defaultValue="1" required />
            </Field>
            <Field label={i18n.t('Items per plate')} error={errors.quantity}>
              <input
                name="quantity"
                type="number"
                min="0"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                required
              />
            </Field>
          </div>
          <div className="form-row">
            <Field label={i18n.t('Hours per plate')} error={errors.hours}>
              <input name="hours" type="number" min="0" step="0.1" defaultValue="0" />
            </Field>
            <Field label={i18n.t('Date')} error={errors.date}>
              <input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
            </Field>
          </div>
          <Field label={i18n.t('Printer')}>
            <Select
              name="printerId"
              options={[
                { id: '', text: i18n.t('Not specified') },
                ...printers.map((printer) => ({ id: printer.id, text: printer.name })),
              ]}
            />
          </Field>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Add')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
