import { useLayoutEffect, useRef } from 'react';
import { MenuItems } from '../components/RowMenu';
import type { MenuAction } from '../components/RowMenu';

export type MenuAt = { x: number; y: number; label: string; actions: MenuAction[]; place?: string };

// The menu of a right click. Closes itself rather than as an automatic popover:
// on a Mac the button is still down when it opens, and letting go would close it.
export function ContextMenu({ at, close }: { at: MenuAt; close: () => void }) {
  const menu = useRef<HTMLDivElement>(null),
    closing = useRef(close);
  closing.current = close;
  useLayoutEffect(() => {
    const element = menu.current!,
      before = document.activeElement as HTMLElement | null;
    element.showPopover();
    const size = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(at.x, innerWidth - size.width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(at.y, innerHeight - size.height - 8))}px`;
    element.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
    const away = (event: Event) => {
      if (!element.contains(event.target as Node)) closing.current();
    };
    const leave = () => closing.current();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault();
        closing.current();
        before?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('scroll', away, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', leave);
    window.addEventListener('blur', leave);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('scroll', away, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', leave);
      window.removeEventListener('blur', leave);
    };
  }, [at]);
  return (
    <div
      ref={menu}
      popover="manual"
      className="row-menu"
      role="group"
      aria-label={at.label}
      onContextMenu={(event) => event.preventDefault()}
    >
      <MenuItems actions={at.actions} close={close} />
    </div>
  );
}
