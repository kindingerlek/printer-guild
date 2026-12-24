import { useState } from 'react';
import { Avatar, Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import i18n from '../i18n';
import type { Part } from './reversible';
import { StatementAmount } from './StatementAmount';
import type { Entry } from './types';
import { money } from './types';

export type Reversal = { userId: string; kind: 'reversal'; originalId: string; description: string };
const fields = ['userId', 'description'] as const;

export function ReversalDialog({
  entry,
  name,
  parts,
  close,
  submit,
}: {
  entry: Entry;
  name: string;
  parts: Part[];
  close: () => void;
  submit: (reversal: Reversal) => Promise<void>;
}) {
  // An expense is reversed one share at a time, as the server does.
  const [userId, setUserId] = useState(parts.length === 1 ? parts[0].userId : '');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Partial<Record<(typeof fields)[number], string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const part = parts.find((p) => p.userId === userId);
  const detail = entry.detail && 'type' in entry.detail ? entry.detail : undefined;
  const payment = detail?.type === 'payment' ? detail : undefined;
  return (
    <Modal size="small" title={i18n.t('Reverse {{name}}', { name })} onClose={close} busy={busy}>
      <Modal.Body>
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const found = checkFields(event.currentTarget, fields);
            setErrors(found);
            if (Object.keys(found).length || !part) return;
            setBusy(true);
            setError('');
            try {
              await submit({ userId, kind: 'reversal', originalId: entry.id, description: reason });
              close();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {parts.length > 1 && (
            <Field
              label={i18n.t('Whose share')}
              help={i18n.t('Each share is reversed on its own.')}
              error={errors.userId}
            >
              <Select
                name="userId"
                required
                value={userId}
                pick={setUserId}
                placeholder={i18n.t('Select a member')}
                options={parts.map((p) => ({
                  id: p.userId,
                  text: p.username,
                  icon: <Avatar id={p.userId} name={p.username} />,
                  trailing: money(Math.abs(p.cents)),
                }))}
              />
            </Field>
          )}
          {part && (
            <dl className="reversal-summary">
              <dt>{i18n.t(payment ? 'Paid by' : 'Member')}</dt>
              <dd>
                <Person name={part.username} id={part.userId} />
              </dd>
              {payment?.recipient && (
                <>
                  <dt>{i18n.t('Paid to')}</dt>
                  <dd>
                    <Person name={payment.recipient} id={payment.recipientId} />
                  </dd>
                </>
              )}
              <dt>{i18n.t('Original entry')}</dt>
              <dd>
                <StatementAmount debtCents={part.cents} />
              </dd>
              <dt>{i18n.t('Reversal')}</dt>
              <dd>
                <StatementAmount debtCents={-part.cents} />
              </dd>
            </dl>
          )}
          <Field label={i18n.t('Reason')} error={errors.description}>
            <input
              name="description"
              maxLength={200}
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <p className="finance-caption">
            {i18n.t('The original entry remains on record.')}
            {payment?.number != null && ' ' + i18n.t('The installment it paid becomes due again.')}
          </p>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Record reversal')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
