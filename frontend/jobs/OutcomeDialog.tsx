import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import i18n from '../i18n';
import { outcomeName, outcomes } from './model';
import type { Job } from './model';

export function OutcomeDialog({ job, close }: { job: Job; close: () => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = new FormData(event.currentTarget).get('outcome');
    if (outcome === job.outcome) return close();
    setBusy(true);
    setError('');
    try {
      await api(`/api/jobs/${encodeURIComponent(job.id)}`, 'PATCH', { outcome });
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal size="small" title={i18n.t('Change outcome')} subtitle={job.item} onClose={close} busy={busy}>
      <Modal.Body>
        <form className="form" noValidate onSubmit={save}>
          <Field
            label={i18n.t('Outcome')}
            help={[
              i18n.t('Totals and the filament used follow the outcome.'),
              ['printing', 'completed'].includes(job.outcome) &&
                i18n.t('If it was for a request of yours, printing it again will need a new approval.'),
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <Select
              name="outcome"
              defaultValue={job.outcome}
              disabled={busy}
              options={outcomes.map((id) => ({ id: id as string, text: outcomeName(id) }))}
            />
          </Field>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button type="submit" variant="primary" disabled={busy}>
              {i18n.t('Change outcome')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
