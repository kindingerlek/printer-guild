import { useState } from 'react';
import { Button } from '../components/Button';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { PersonSelect } from '../components/PersonSelect';
import { currencySymbol, parseMoney } from '../currency';
import i18n from '../i18n';
import type { User } from '../types';
import { MoneyField } from './MoneyField';

export type Payment = { userId: string; recipientId: string; kind: 'payment'; cents: number; description: string };
const fields = ['userId', 'recipientId', 'cents', 'description'] as const;

export function PaymentDialog({
  users,
  close,
  submit,
}: {
  users: User[];
  close: () => void;
  submit: (payment: Payment) => Promise<void>;
}) {
  const [payer, setPayer] = useState('');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Partial<Record<(typeof fields)[number], string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      size="medium"
      title={i18n.t('Payment')}
      subtitle={i18n.t('Record a payment from a member.')}
      onClose={close}
      busy={busy}
    >
      <Modal.Body>
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const found = checkFields(event.currentTarget, fields);
            setErrors(found);
            const cents = parseMoney(amount);
            if (Object.keys(found).length || !cents) return;
            setBusy(true);
            setError('');
            try {
              await submit({ userId: payer, recipientId: recipient, kind: 'payment', cents, description });
              close();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          <div className="form-row">
            <Field label={i18n.t('Paid by')} error={errors.userId}>
              <PersonSelect
                name="userId"
                required
                people={users}
                value={payer}
                placeholder={i18n.t('Select a member')}
                pick={(id) => {
                  setPayer(id);
                  if (id === recipient) setRecipient('');
                }}
              />
            </Field>
            <Field label={i18n.t('Paid to')} error={errors.recipientId}>
              <PersonSelect
                name="recipientId"
                required
                people={users.filter((user) => user.id !== payer)}
                value={recipient}
                placeholder={i18n.t('Select a member')}
                pick={setRecipient}
              />
            </Field>
          </div>
          <MoneyField
            label={i18n.t('Amount, in {{currency}}', { currency: currencySymbol() })}
            name="cents"
            value={amount}
            onChange={setAmount}
            error={errors.cents}
          />
          <Field label={i18n.t('Description')} error={errors.description}>
            <input
              name="description"
              maxLength={200}
              required
              value={description}
              onChange={(event) => setDescription(event.target.value)}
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
              {i18n.t('Record payment')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
