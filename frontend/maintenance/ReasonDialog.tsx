import { useState } from 'react';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';

// Confirms an action that needs a reason.
export function ReasonDialog({
  title,
  hint,
  confirm,
  close,
  submit,
}: {
  title: string;
  hint: string;
  confirm: string;
  close: () => void;
  submit: (reason: string) => Promise<void>;
}) {
  const [missing, setMissing] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal size="small" title={title} onClose={close} busy={busy}>
      <Modal.Body>
        <p className="dlg-hint">{hint}</p>
        <form
          className="form"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const found = checkFields(e.currentTarget, ['reason']).reason;
            setMissing(found);
            if (found) return;
            const text = String(new FormData(e.currentTarget).get('reason') || '');
            setBusy(true);
            setError('');
            try {
              await submit(text);
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label={i18n.t('Reason')} error={missing}>
            <input name="reason" required maxLength={300} autoFocus />
          </Field>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {confirm}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
