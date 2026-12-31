import i18n from '../i18n';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ComponentPropsWithoutRef, KeyboardEvent, PointerEvent } from 'react';
import { useTooltip } from './Tooltip';

type Drag = {
  id: string;
  source: number;
  target: number;
  pointerId: number | null;
  x: number;
  y: number;
  label: string;
  started: boolean;
};
export function dropIndex(midpoints: number[], y: number): number {
  const index = midpoints.findIndex((midpoint) => y < midpoint);
  return index === -1 ? midpoints.length : index;
}

function MoveButton({
  hint,
  onClick,
  ...props
}: ComponentPropsWithoutRef<'button'> & { hint: string; onClick: () => void }) {
  const tip = useTooltip(hint);
  return (
    <>
      <button
        {...props}
        {...tip.props}
        type="button"
        className="queue-move"
        onClick={() => {
          tip.hide();
          onClick();
        }}
      />
      {tip.tooltip}
    </>
  );
}

// What scrolls around a list in a dialog, or null for the page.
function scrollArea(list: Element | null) {
  if (!list?.closest('dialog')) return null;
  for (let at = list.parentElement; at; at = at.parentElement)
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

// Puts a list in order: by dragging the handle of each row, with Space and the
// arrow keys on it, or with the buttons above and below it. The list needs
// `position: relative` and goes in `list`, each row in `row(id)`.
export function useReorder<T>({
  items,
  idOf,
  nameOf,
  disabled = false,
  pending = false,
  saves = false,
  arrows = true,
  onDrop,
  onDragStateChange,
}: {
  items: T[];
  // Nothing for a row that can't be moved.
  idOf: (item: T) => string | null | undefined;
  nameOf: (item: T) => string;
  disabled?: boolean;
  // While a new order is saved, if each one is.
  pending?: boolean;
  saves?: boolean;
  // Whether the buttons show by the handle on a touch screen, not only for a keyboard.
  arrows?: boolean;
  onDrop: (id: string, target: number) => void;
  onDragStateChange?: (dragging: boolean, dropped: boolean) => void;
}) {
  const hintId = useId();
  const list = useRef<HTMLOListElement>(null),
    rows = useRef(new Map<string, HTMLLIElement>()),
    active = useRef<Drag | null>(null),
    pointerStart = useRef({ x: 0, y: 0 }),
    previousRects = useRef(new Map<string, DOMRect>()),
    refocus = useRef<{ id: string; step: -1 | 1 } | null>(null),
    scrollFrame = useRef<number | null>(null),
    [drag, setDrag] = useState<Drag | null>(null),
    [announcement, setAnnouncement] = useState('');
  useEffect(
    () => () => {
      if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current);
    },
    []
  );
  const updateDrag = (value: Drag | null) => {
    active.current = value;
    setDrag(value);
  };
  useEffect(() => {
    const cancelPointerDrag = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || active.current?.pointerId == null) return;
      event.preventDefault();
      updateDrag(null);
      onDragStateChange?.(false, false);
      setAnnouncement(i18n.t('Reordering cancelled.'));
    };
    // Before the dialog around it, which would close.
    window.addEventListener('keydown', cancelPointerDrag, true);
    return () => window.removeEventListener('keydown', cancelPointerDrag, true);
  }, [onDragStateChange]);
  const capturePositions = () => {
    previousRects.current = new Map([...rows.current].map(([id, element]) => [id, element.getBoundingClientRect()]));
  };
  useLayoutEffect(() => {
    if (!previousRects.current.size) return;
    const reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced)
      for (const [id, element] of rows.current) {
        const before = previousRects.current.get(id),
          after = element.getBoundingClientRect();
        if (before && before.top !== after.top && typeof element.animate === 'function')
          element.animate([{ transform: `translateY(${before.top - after.top}px)` }, { transform: 'translateY(0)' }], {
            duration: 200,
            easing: 'ease-out',
          });
      }
    previousRects.current.clear();
  }, [items]);
  // Reordering the DOM, or a button becoming disabled at an end, drops focus; keep it on the moved item until saved.
  useLayoutEffect(() => {
    const value = refocus.current;
    if (!value) return;
    if (!pending) refocus.current = null;
    const row = rows.current.get(value.id),
      focused = document.activeElement;
    if (!row || (focused && focused !== document.body && !row.contains(focused))) return;
    const button = (step: number) => row.querySelector<HTMLButtonElement>(`[data-step="${step}"]:not(:disabled)`);
    (button(value.step) || button(-value.step))?.focus();
  }, [items, pending]);
  function start(item: T, index: number, pointerId: number | null, x = 0, y = 0) {
    const id = idOf(item);
    if (!id || disabled || active.current) return false;
    const element = rows.current.get(id),
      bounds = element?.getBoundingClientRect();
    if (!bounds) return false;
    pointerStart.current = { x, y };
    onDragStateChange?.(true, false);
    updateDrag({
      id,
      source: index,
      target: index,
      pointerId,
      x,
      y,
      label: nameOf(item),
      started: pointerId === null,
    });
    setAnnouncement(
      i18n.t('Picked up {{name}}. Position {{position}} of {{total}}.', {
        name: nameOf(item),
        position: index + 1,
        total: items.length,
      })
    );
    return true;
  }
  function locate(value: Drag, x: number, y: number): Drag {
    const remaining = items.filter((item) => idOf(item) !== value.id),
      rects = remaining.map((item) => rows.current.get(idOf(item) || '')?.getBoundingClientRect());
    if (rects.some((rect) => !rect)) return { ...value, x, y };
    return {
      ...value,
      x,
      y,
      started: true,
      target: dropIndex(
        rects.map((rect) => rect!.top + rect!.height / 2),
        y
      ),
    };
  }
  function scrollNearEdge() {
    if (scrollFrame.current != null) return;
    const tick = () => {
      scrollFrame.current = null;
      const value = active.current;
      if (!value?.started || value.pointerId === null) return;
      // The list's own scrolling area in a dialog, or else the page.
      const area = scrollArea(list.current),
        { top, bottom } = area?.getBoundingClientRect() || { top: 0, bottom: window.innerHeight },
        edge = 64,
        speed =
          value.y < top + edge
            ? -Math.ceil((top + edge - value.y) / 4)
            : value.y > bottom - edge
              ? Math.ceil((value.y - (bottom - edge)) / 4)
              : 0;
      if (!speed) return;
      (area || window).scrollBy(0, speed);
      updateDrag(locate(value, value.x, value.y));
      scrollFrame.current = requestAnimationFrame(tick);
    };
    scrollFrame.current = requestAnimationFrame(tick);
  }
  function finish(value: Drag) {
    updateDrag(null);
    if (!value.started || value.source === value.target) {
      onDragStateChange?.(false, false);
      setAnnouncement(i18n.t('Reordering cancelled.'));
      return;
    }
    drop(value.id, value.label, value.target);
    onDragStateChange?.(false, true);
  }
  function drop(id: string, name: string, target: number) {
    capturePositions();
    setAnnouncement(
      i18n.t(saves ? 'Moved {{name}} to position {{position}}. Saving.' : 'Moved {{name}} to position {{position}}.', {
        name,
        position: target + 1,
      })
    );
    onDrop(id, target);
  }
  function step(item: T, index: number, by: -1 | 1) {
    const id = idOf(item);
    if (!id || disabled || active.current) return;
    refocus.current = { id, step: by };
    drop(id, nameOf(item), index + by);
  }
  function handleKey(event: KeyboardEvent<HTMLButtonElement>, item: T, index: number) {
    const value = active.current;
    if (!value) {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        start(item, index, null);
      }
      return;
    }
    if (value.id !== idOf(item) || value.pointerId !== null) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      updateDrag(null);
      onDragStateChange?.(false, false);
      setAnnouncement(i18n.t('Reordering cancelled.'));
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const target = Math.min(items.length - 1, Math.max(0, value.target + (event.key === 'ArrowUp' ? -1 : 1)));
      updateDrag({ ...value, target });
      setAnnouncement(
        i18n.t('{{name}}, position {{position}} of {{total}}.', {
          name: value.label,
          position: target + 1,
          total: items.length,
        })
      );
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      finish(value);
    }
  }
  const indicator = (() => {
    if (!drag?.started || !list.current) return null;
    const remaining = items.filter((item) => idOf(item) !== drag.id),
      neighbor = remaining[drag.target] || remaining[remaining.length - 1],
      rect = neighbor && rows.current.get(idOf(neighbor) || '')?.getBoundingClientRect(),
      parent = list.current.getBoundingClientRect();
    if (!rect) return null;
    return (drag.target < remaining.length ? rect.top : rect.bottom) - parent.top;
  })();
  // One above the handle and one below it.
  const move = (item: T, index: number, by: -1 | 1) =>
    items.length > 1 && (
      <MoveButton
        hint={i18n.t(by < 0 ? 'Move up' : 'Move down')}
        data-step={by}
        disabled={!idOf(item) || !items[index + by]}
        aria-disabled={disabled || undefined}
        aria-label={i18n.t(by < 0 ? 'Move {{name}} up' : 'Move {{name}} down', {
          name: nameOf(item),
        })}
        onClick={() => step(item, index, by)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={by < 0 ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
        </svg>
      </MoveButton>
    );
  return {
    list,
    row: (id: string | null | undefined) => (element: HTMLLIElement | null) => {
      if (element && id) rows.current.set(id, element);
      else if (id) rows.current.delete(id);
    },
    dragging: drag?.started ? drag.id : null,
    handle: (item: T, index: number) => (
      <span className="queue-reorder">
        {move(item, index, -1)}
        <button
          type="button"
          className="queue-handle"
          disabled={disabled || !idOf(item) || items.length < 2}
          aria-label={i18n.t('Reorder {{name}}, position {{position}} of {{total}}', {
            name: nameOf(item),
            position: index + 1,
            total: items.length,
          })}
          aria-describedby={items.length > 1 ? hintId : undefined}
          aria-pressed={(!!drag && drag.id === idOf(item)) || false}
          onKeyDown={(event) => handleKey(event, item, index)}
          onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
            if (event.button !== 0) return;
            if (start(item, index, event.pointerId, event.clientX, event.clientY))
              event.currentTarget.setPointerCapture(event.pointerId);
            else event.preventDefault();
          }}
          onPointerMove={(event) => {
            const value = active.current;
            if (!value || value.pointerId !== event.pointerId) return;
            if (
              !value.started &&
              Math.hypot(event.clientX - pointerStart.current.x, event.clientY - pointerStart.current.y) < 5
            )
              return;
            event.preventDefault();
            updateDrag(locate(value, event.clientX, event.clientY));
            scrollNearEdge();
          }}
          onPointerUp={(event) => {
            const value = active.current;
            if (value?.pointerId === event.pointerId)
              finish(value.started ? locate(value, event.clientX, event.clientY) : value);
          }}
          onPointerCancel={() => {
            updateDrag(null);
            onDragStateChange?.(false, false);
            setAnnouncement(i18n.t('Reordering cancelled.'));
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="5" r="1.5" />
            <circle cx="15" cy="5" r="1.5" />
            <circle cx="9" cy="12" r="1.5" />
            <circle cx="15" cy="12" r="1.5" />
            <circle cx="9" cy="19" r="1.5" />
            <circle cx="15" cy="19" r="1.5" />
          </svg>
        </button>
        {move(item, index, 1)}
      </span>
    ),
    // The last thing in the list: where the row would go.
    marker: indicator != null && <li className="queue-placeholder" style={{ top: indicator }} aria-hidden="true" />,
    hint: items.length > 1 && (
      <p id={hintId} className="queue-instructions">
        <span className="queue-hint-mouse">
          {i18n.t(
            'Drag the handle to reorder. With a keyboard, press Space, use the arrow keys, then press Enter to drop or Escape to cancel.'
          )}
        </span>
        <span className="queue-hint-touch">
          {i18n.t(arrows ? 'Drag the handle or use the arrows to reorder.' : 'Drag the handle to reorder.')}
        </span>
      </p>
    ),
    status: (
      <>
        <span className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </span>
        {drag?.started &&
          drag.pointerId !== null &&
          createPortal(
            <div className="queue-ghost" aria-hidden="true" style={{ left: drag.x + 12, top: drag.y + 12 }}>
              <span className="queue-ghost-icon">⠿</span>
              <span>{drag.label}</span>
            </div>,
            // A dialog is above everything that isn't in it.
            list.current?.closest('dialog') || document.body
          )}
      </>
    ),
  };
}
