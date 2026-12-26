import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import i18n from '../i18n';
import { Button } from './Button';
import { useMenuPlacement } from './useMenuPlacement';

// A tooltip that tables and dialogs with their own scrolling can't cut off.
// Spread `props` on the element it describes and render `tooltip` next to it.
export function useTooltip(text: string | null) {
  const id = useId();
  const [place, setPlace] = useState<{ left: number; top: number; below: boolean; host: Element } | null>(null);
  const show = (element: Element) => {
    const rect = element.getBoundingClientRect();
    const below = rect.top < 60;
    const halfWidth = Math.min(130, (window.innerWidth - 24) / 2);
    setPlace({
      left: Math.max(halfWidth + 12, Math.min(window.innerWidth - halfWidth - 12, rect.left + rect.width / 2)),
      top: below ? rect.bottom + 8 : rect.top - 8,
      below,
      // An open dialog covers the rest of the page, tooltips included.
      host: element.closest('dialog') || document.body,
    });
  };
  const hide = () => setPlace(null);
  const open = place && text;
  return {
    hide,
    props: {
      'aria-describedby': open ? id : undefined,
      onMouseEnter: (event: { currentTarget: Element }) => show(event.currentTarget),
      onMouseLeave: hide,
      // Not when focus comes back by itself, such as after closing a dialog.
      onFocus: (event: { currentTarget: Element; target: Element }) => {
        if (event.target.matches(':focus-visible')) show(event.currentTarget);
      },
      onBlur: hide,
    },
    tooltip:
      open &&
      createPortal(
        <span
          id={id}
          role="tooltip"
          className={`job-tooltip${place.below ? ' below' : ''}`}
          style={{ left: place.left, top: place.top }}
        >
          {text}
        </span>,
        place.host
      ),
  };
}

// Wraps what it describes, which also works for buttons that are disabled.
// With `whenCut`, only while the element inside doesn't fit.
export function Hint({
  text,
  whenCut = false,
  children,
  ...rest
}: ComponentPropsWithoutRef<'span'> & { text: string; whenCut?: boolean }) {
  const { props, tooltip, hide } = useTooltip(text);
  const fits = (element: Element) => {
    const inside = element.firstElementChild || element;
    return whenCut && inside.scrollWidth <= inside.clientWidth;
  };
  return (
    <span
      {...rest}
      {...props}
      onMouseEnter={(event) => !fits(event.currentTarget) && props.onMouseEnter(event)}
      onFocus={(event) => !fits(event.currentTarget) && props.onFocus(event)}
      onClick={hide}
    >
      {children}
      {tooltip}
    </span>
  );
}

// A button with a tooltip. Without `hint` it is a plain one. Disabled, it can still be
// reached, so its tooltip can say why.
export function HintButton({ hint, disabled, onClick, ...rest }: ComponentProps<typeof Button> & { hint?: string }) {
  const { props, tooltip, hide } = useTooltip(hint || null);
  return (
    <>
      <Button
        {...rest}
        {...props}
        disabled={disabled && !hint}
        aria-disabled={(disabled && !!hint) || undefined}
        onClick={(event) => {
          hide();
          if (!disabled) onClick?.(event);
        }}
      />
      {tooltip}
    </>
  );
}

export function IconButton({
  label,
  hint = label,
  onClick,
  children,
  ...rest
}: Omit<ComponentPropsWithoutRef<'button'>, 'children'> & { label: string; hint?: string; children: ReactNode }) {
  const { props, tooltip, hide } = useTooltip(hint);
  return (
    <>
      <Button
        {...rest}
        {...props}
        size="small"
        variant="ghost"
        className="job-icon-button"
        aria-label={label}
        onClick={(event) => {
          hide();
          onClick?.(event);
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {children}
        </svg>
      </Button>
      {tooltip}
    </>
  );
}

// The "?" next to an option that needs a long explanation. The bubble stays while
// the pointer is on it, and a tap or click keeps it open.
export function HelpTip({ text, label = i18n.t('Help') }: { text: ReactNode; label?: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null),
    bubble = useRef<HTMLSpanElement>(null),
    pinned = useRef(false),
    leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);
  const show = () => {
    clearTimeout(leaving.current);
    setOpen(true);
  };
  const hide = () => {
    clearTimeout(leaving.current);
    pinned.current = false;
    setOpen(false);
  };
  useLayoutEffect(() => {
    if (open) bubble.current?.showPopover?.();
    else if (bubble.current?.matches(':popover-open')) bubble.current.hidePopover();
  }, [open]);
  useMenuPlacement(button, bubble, open);
  useEffect(() => () => clearTimeout(leaving.current), []);
  useEffect(() => {
    if (!open) return;
    // Caught before a surrounding dialog can take Escape as closing it.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      hide();
    };
    // Not every browser focuses a tapped button, so blur alone isn't enough.
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !bubble.current?.contains(target)) hide();
    };
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [open]);
  return (
    <span
      className="help-tip"
      onPointerEnter={(event) => event.pointerType === 'mouse' && show()}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse' || pinned.current) return;
        // Time to cross the gap between the button and the bubble.
        leaving.current = setTimeout(() => setOpen(false), 200);
      }}
    >
      <button
        ref={button}
        type="button"
        className="help-tip-button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onFocus={(event) => event.target.matches(':focus-visible') && show()}
        onBlur={(event) => !bubble.current?.contains(event.relatedTarget) && hide()}
        onClick={() => {
          if (pinned.current) return hide();
          pinned.current = true;
          show();
        }}
      >
        ?
      </button>
      <span ref={bubble} id={id} role="tooltip" popover="manual" className="help-tip-bubble">
        {text}
      </span>
    </span>
  );
}
