import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { openItem } from '../highlight';
import { answerPush, offersPush, renewPush, turnOnPush } from './push';

const toast = (message: string, bad = false) =>
  window.dispatchEvent(new CustomEvent('hub:toast', { detail: { message, bad } }));

export function PushDialog({
  waiting,
  error,
  yes,
  no,
  configure,
}: {
  waiting: boolean; // for the answer to the browser's own question
  error: string;
  yes: () => void;
  no: () => void;
  configure: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal size="small" title={t('Turn on notifications on this device?')} onClose={no}>
      <Modal.Body className="push-prompt">
        <p>{t('Find out as it happens, even with the hub closed. For example, when:')}</p>
        <ul>
          <li>{t('a print ends, pauses or seems stuck')}</li>
          <li>{t('your request is approved or is next in the queue')}</li>
          <li>{t('filament is running out or maintenance is due')}</li>
        </ul>
        <div className="push-next" role="status">
          <strong>{t(waiting ? 'Now answer the browser' : 'After you choose Yes')}</strong>
          <p>
            {t(
              waiting
                ? 'Choose “Allow” in the question it is showing, usually near the address bar.'
                : 'The browser asks for permission. Choose “Allow” and you’re done.'
            )}
          </p>
        </div>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <p className="dlg-hint">{t('You can change this later under Account → Notifications and events.')}</p>
        <Modal.Actions>
          <Button variant="ghost" className="grow-left" onClick={configure}>
            {t('Configure')}
          </Button>
          <Button onClick={no}>{t('No')}</Button>
          <Button variant="primary" disabled={waiting} onClick={yes}>
            {t('Yes')}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}

// Asks each account once per browser, and brings push back where it was already on.
// The hub can be told not to ask (PUSH_PROMPT=false); the settings page still offers it.
export function PushPrompt({ user, asks }: { user: string; asks: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    renewPush(user)
      .then((on) => current && setOpen(asks && !on && offersPush(user)))
      .catch((e: Error) => console.warn(`Push could not be renewed: ${e.message}`));
    return () => {
      current = false;
    };
  }, [user, asks]);
  if (!open) return null;
  const close = () => {
    answerPush(user);
    setOpen(false);
  };
  const yes = async () => {
    setWaiting(true);
    setError('');
    let allowed = false;
    try {
      // A new browser can take half a minute to register, so that goes on without the dialog.
      await turnOnPush(user, () => {
        allowed = true;
        close();
      });
      toast(t('Notifications are on in this browser.'));
    } catch (e) {
      if (allowed) toast((e as Error).message, true);
      else setError((e as Error).message);
    } finally {
      setWaiting(false);
    }
  };
  return (
    <PushDialog
      waiting={waiting}
      error={error}
      yes={() => void yes()}
      no={close}
      configure={() => {
        close();
        openItem('#account/notifications');
      }}
    />
  );
}
