import { useLayoutEffect, type RefObject } from 'react';

// Keeps an open popover next to its button, below it or above when there's more room.
// `size` is anything that changes the height of the menu. The menu can use --menu-room,
// the height left on that side, as its max-height.
export function useMenuPlacement(
  button: RefObject<HTMLElement | null>,
  menu: RefObject<HTMLElement | null>,
  open: boolean,
  size?: unknown
) {
  useLayoutEffect(() => {
    if (!open) return;
    const view = window.visualViewport; // smaller than the window while a phone's keyboard is up
    const place = (event?: Event) => {
      const box = menu.current;
      if (!button.current || !box) return;
      if (event?.target instanceof Node && box.contains(event.target)) return; // scrolling its own list
      const top = view?.offsetTop ?? 0,
        bottom = top + (view?.height ?? innerHeight);
      const at = button.current.getBoundingClientRect();
      const under = bottom - at.bottom - 12,
        over = at.top - top - 12;
      box.style.setProperty('--menu-room', `${bottom - top - 16}px`);
      const below = box.offsetHeight <= under || over < under;
      box.style.setProperty('--menu-room', `${Math.max(120, below ? under : over)}px`);
      const { height, width } = box.getBoundingClientRect();
      const y = below ? at.bottom + 4 : at.top - 4 - height;
      box.style.top = `${Math.max(top + 8, Math.min(y, bottom - height - 8))}px`;
      box.style.left = `${Math.max(8, Math.min(at.left, document.documentElement.clientWidth - width - 8))}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    view?.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      view?.removeEventListener('resize', place);
    };
  }, [button, menu, open, size]);
}
