import { useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useTooltip } from './Tooltip';

export type MenuAction = {
  label: string;
  run?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
  // Why it's disabled, shown under the name.
  hint?: string;
  className?: string;
};

// A button that opens a panel. A popover, so the scrolling table can't cut it off.
export function Popover({
  label,
  content,
  className = 'btn small ghost icon',
  children,
}: {
  label: string;
  content: ReactNode;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId(),
    button = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const { props, tooltip, hide } = useTooltip(label);
  return (
    <>
      <button
        {...props}
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        popoverTarget={id}
        onClick={hide}
      >
        {content}
      </button>
      {tooltip}
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="row-menu"
        onToggle={(event) => {
          if (event.newState !== 'open' || !button.current || !menu.current) return;
          const at = button.current.getBoundingClientRect(),
            size = menu.current.getBoundingClientRect();
          const below = at.bottom + 4 + size.height <= innerHeight;
          menu.current.style.top = `${Math.max(8, below ? at.bottom + 4 : at.top - 4 - size.height)}px`;
          menu.current.style.left = `${Math.max(8, at.right - size.width)}px`;
        }}
      >
        {children(() => menu.current?.hidePopover())}
      </div>
    </>
  );
}

// The entries of a menu. The arrow keys move between them.
export function MenuItems({ actions, close }: { actions: MenuAction[]; close: () => void }) {
  const step = (event: KeyboardEvent<HTMLElement>) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    // Some entries only show where space is short.
    const all = [...event.currentTarget.parentElement!.querySelectorAll<HTMLElement>('button, a')].filter(
      (element) => element.getClientRects().length
    );
    all[(all.indexOf(event.currentTarget) + by + all.length) % all.length]?.focus();
  };
  return actions.map((action) =>
    action.href && !action.disabled ? (
      <a key={action.label} href={action.href} className={action.className} onClick={close} onKeyDown={step}>
        {action.label}
      </a>
    ) : (
      <button
        key={action.label}
        type="button"
        className={[action.danger && 'danger', action.className].filter(Boolean).join(' ') || undefined}
        aria-disabled={action.disabled || undefined}
        onKeyDown={step}
        onClick={() => {
          if (action.disabled) return;
          close();
          action.run?.();
        }}
      >
        {action.label}
        {action.disabled && action.hint && <small>{action.hint}</small>}
      </button>
    )
  );
}

// The actions of a row or folder.
export function RowMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  if (!actions.length) return null;
  return (
    <Popover label={label} content="⋯">
      {(close) => <MenuItems actions={actions} close={close} />}
    </Popover>
  );
}
