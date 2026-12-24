import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import i18n from '../i18n';
import { Button } from './Button';
import { trackChanges } from './formChanges';
import { askDiscard, guardLeaving } from './leaveGuard';
import { IconButton } from './Tooltip';

type ModalProps = {
  children: ReactNode;
  // 460, 620 or 860 px, and `media` for the 3D preview and videos.
  size?: 'small' | 'medium' | 'large' | 'media';
  // Draws the header, with the button that closes. Without it, the content has its own and `titleId` names it.
  title?: ReactNode;
  subtitle?: ReactNode;
  titleId?: string;
  // Closes it for good. A person closing a changed form is asked first; a save calls its own close.
  onClose: () => void;
  // Whether there is something to lose. Without it, any field a person changed counts,
  // except search boxes. Custom controls and dialogs that only filter or show need it.
  dirty?: boolean;
  // While true, nothing closes it.
  busy?: boolean;
  className?: string;
  closeOnBackdrop?: boolean;
  // Takes the whole screen on a phone, for long forms. Others are a sheet at the bottom.
  // Goes with the size: only small ones are a sheet.
  full?: boolean;
};

type Close = (action?: () => void) => void;
const ModalContext = createContext<{ busy: boolean; close: Close } | null>(null);

// For a component inside a dialog: closes it, or does something else that throws
// the form away, asking first if it changed. Outside a dialog it just goes ahead.
export function useModalClose(): Close {
  const modal = useContext(ModalContext);
  return modal ? modal.close : (action) => action?.();
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const FIELDS = 'input, textarea, select';
const isField = (target: EventTarget | null): target is Field => target instanceof Element && target.matches(FIELDS);
const fieldsOf = (dialog: HTMLDialogElement) =>
  [...dialog.querySelectorAll<Field>(FIELDS)].filter((field) => field.closest('dialog') === dialog);

// Opening focuses the first control, which would be the button that closes.
function focusContent(dialog: HTMLDialogElement) {
  if (!document.activeElement?.hasAttribute('data-modal-close')) return;
  const usable = (element: HTMLElement) => !element.matches(':disabled') && element.getClientRects().length > 0;
  const field = fieldsOf(dialog).find(usable),
    // On a touch screen a field would open the keyboard.
    skipped = field && matchMedia('(pointer: coarse)').matches,
    action = [...dialog.querySelectorAll<HTMLElement>('.dlg-actions .btn')].find(usable);
  ((skipped ? null : field || action) || dialog).focus();
}

export function isOutsideDialog(rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>, x: number, y: number) {
  return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
}

function ModalRoot({
  children,
  size,
  title,
  subtitle,
  titleId,
  onClose,
  dirty,
  busy = false,
  className = '',
  closeOnBackdrop = false,
  full = !!size && size !== 'small',
}: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null),
    startedOutside = useRef(false),
    asking = useRef(false),
    ownId = useId();
  const [changes] = useState(trackChanges);
  const changed = () => dirty ?? changes.changed();
  const close: Close = async (action = onClose) => {
    if (busy || asking.current) return;
    if (changed()) {
      asking.current = true;
      const discard = await askDiscard();
      asking.current = false;
      if (!discard) return;
    }
    action();
  };
  const latest = useRef({ busy, changed, close, onClose });
  useLayoutEffect(() => {
    latest.current = { busy, changed, close, onClose };
  });
  // Closed before it leaves the page, so focus returns to what opened it.
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    focusContent(element);
    // A browser may close it without asking the page, on a second Escape or the phone's Back.
    const closed = (event: Event) => {
      if (event.target !== element || element.open) return;
      element.showModal();
      latest.current.close();
    };
    element.addEventListener('close', closed);
    return () => {
      element.removeEventListener('close', closed);
      if (element.open) element.close();
    };
  }, []);
  useEffect(() => {
    const element = dialog.current!;
    const remember = () => changes.remember(fieldsOf(element));
    const touch = ({ target }: Event) => {
      if (isField(target) && target.closest('dialog') === element) changes.touch(target);
    };
    const drop = (event: DragEvent) => {
      const files = event.dataTransfer?.files.length;
      const label = files && event.target instanceof Element && event.target.closest('label');
      const input = label && label.querySelector<HTMLInputElement>('input[type="file"]:enabled');
      if (input && (input.multiple || files === 1)) changes.touch(input, 'chosen');
    };
    remember();
    // Capturing: a control may empty its field or stop the event as it handles it.
    const before = ['pointerdown', 'keydown', 'focusin', 'beforeinput'];
    for (const name of before) element.addEventListener(name, remember, true);
    for (const name of ['input', 'change']) element.addEventListener(name, touch, true);
    element.addEventListener('drop', drop, true);
    const release = guardLeaving({
      busy: () => latest.current.busy,
      changed: () => latest.current.changed(),
      discard: () => latest.current.onClose(),
    });
    return () => {
      release();
      for (const name of before) element.removeEventListener(name, remember, true);
      for (const name of ['input', 'change']) element.removeEventListener(name, touch, true);
      element.removeEventListener('drop', drop, true);
    };
  }, [changes]);
  const labelId = titleId || ownId;
  return (
    <dialog
      tabIndex={-1}
      ref={dialog}
      className={['modal', full && 'modal-full', size && `modal-${size}`, title != null && 'modal-titled', className]
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={labelId}
      onPointerDown={(event) => {
        startedOutside.current =
          event.target === event.currentTarget &&
          isOutsideDialog(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
      }}
      onClick={(event) => {
        const outside =
          event.target === event.currentTarget &&
          isOutsideDialog(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
        if (closeOnBackdrop && startedOutside.current && outside) close();
        startedOutside.current = false;
      }}
      onPointerCancel={() => {
        startedOutside.current = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        if ((event.target as Element).closest('dialog') !== event.currentTarget) return;
        // An open menu closes first.
        if (event.currentTarget.querySelector('[popover]:not([popover="manual"]):popover-open')) return;
        event.preventDefault();
        if (!event.repeat) close();
      }}
      onCancel={(event) => {
        // Dismissing a file chooser says "cancel" too.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      {title != null && (
        <header className="modal-head">
          <div>
            <h3 id={labelId}>{title}</h3>
            {subtitle != null && <p>{subtitle}</p>}
          </div>
          <IconButton label={i18n.t('Close')} disabled={busy} data-modal-close="" onClick={() => close()}>
            <path d="M6 6l12 12M18 6 6 18" />
          </IconButton>
        </header>
      )}
      <ModalContext.Provider value={{ busy, close }}>{children}</ModalContext.Provider>
    </dialog>
  );
}

function ModalBody({ children, className = '', ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div {...props} className={`dlg${className ? ` ${className}` : ''}`}>
      {children}
    </div>
  );
}

function ModalHeader({ children, className = '', ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div {...props} className={className}>
      {children}
    </div>
  );
}

function ModalActions({ children, className = 'dlg-actions', ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div {...props} className={className}>
      {children}
    </div>
  );
}

// Closes the dialog like its ✕ does, asking first if something changed.
function ModalCancel({
  children,
  disabled,
  ...props
}: Omit<ComponentPropsWithoutRef<typeof Button>, 'onClick' | 'type'>) {
  const modal = useContext(ModalContext);
  return (
    <Button variant="ghost" {...props} disabled={disabled || modal?.busy} onClick={() => modal?.close()}>
      {children ?? i18n.t('Cancel')}
    </Button>
  );
}

export const Modal = Object.assign(ModalRoot, {
  Body: ModalBody,
  Header: ModalHeader,
  Actions: ModalActions,
  Cancel: ModalCancel,
});
