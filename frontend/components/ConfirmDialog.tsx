import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { setAsker } from './askConfirm';
import type { Pending } from './askConfirm';
import { Button } from './Button';
import { Modal } from './Modal';

export { askConfirm } from './askConfirm';

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null),
    opener = useRef<Element | null>(null);
  const finish = (ok: boolean) => {
    const answered = current.current;
    if (!answered) return;
    current.current = null;
    // Closed before going on, so focus can return to the button that asked.
    flushSync(() => setPending(null));
    if (opener.current instanceof HTMLElement) opener.current.focus();
    answered.answer(ok);
  };
  useEffect(() => {
    setAsker((next) => {
      // A question that replaces another returns to where the first one was asked.
      if (current.current) current.current.answer(false);
      else opener.current = document.activeElement;
      current.current = next;
      setPending(next);
    });
    // Going to another page leaves the question behind.
    const leave = () => finish(false);
    window.addEventListener('hashchange', leave);
    return () => {
      setAsker(null);
      window.removeEventListener('hashchange', leave);
      current.current?.answer(false);
      current.current = null;
    };
  }, []);
  if (!pending) return null;
  return (
    <Modal
      key={pending.id}
      size="small"
      title={pending.title || pending.action}
      dirty={false}
      onClose={() => finish(false)}
    >
      <Modal.Body>
        <p className="confirm-text confirm-message">{pending.message}</p>
        <Modal.Actions>
          <Modal.Cancel>{pending.dismiss}</Modal.Cancel>
          <Button variant={pending.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>
            {pending.action}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}
