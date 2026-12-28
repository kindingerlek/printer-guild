import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import i18n from '../i18n';
import { search } from './search';
import { useTooltip } from './Tooltip';
import { useMenuPlacement } from './useMenuPlacement';

export type SelectOption<T extends string = string> = {
  id: T;
  text: string;
  icon?: ReactNode; // goes before the text
  detail?: string; // a second line, in the menu
  trailing?: ReactNode; // at the end of the row, in the menu
  group?: string; // options of a group must be next to each other
  disabled?: boolean;
  content?: ReactNode; // replaces the icon and texts in the menu; `text` is still searched
};

export type SelectProps<T extends string> = {
  // Only when there's no <label> around it or pointing to its id.
  label?: string;
  options: SelectOption<T>[];
  // Without `value` it keeps its own, starting from `defaultValue`, for forms read with FormData.
  value?: T;
  defaultValue?: T;
  pick?: (id: T) => void;
  id?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  'aria-invalid'?: boolean; // the same, as Field sets it
  'aria-describedby'?: string;
  placeholder?: string; // while nothing is chosen
  searchable?: boolean; // by default, from 8 options
  searchPlaceholder?: string;
  // Offers what was searched as a new option, last in the menu. Once picked, `options` must have it.
  create?: (typed: string) => SelectOption<T> | undefined;
  none?: string; // shown when nothing matches the search
  active?: boolean; // points out a filter in use
  detailed?: boolean; // the button also shows the detail and the end of the row
  busy?: boolean;
  className?: string;
  menuClass?: string;
  bare?: boolean; // the button has only the look of `className`
  children?: ReactNode; // what the button shows instead of the option chosen
};

const SEARCH_FROM = 8;

// The first option after `from` that starts with what was typed, going around the list.
export function typeAhead(options: SelectOption[], typed: string, from: number): number {
  const order = options.map((_, step) => (from + step) % options.length).filter((index) => !options[index].disabled);
  const [found = -1] = search(order, typed, (index) => options[index].text.slice(0, typed.length));
  return found;
}

// Where an arrow key, Home or End leads, passing over the options that can't be chosen.
export function step(options: SelectOption[], from: number, key: string): number {
  const back = key === 'ArrowUp' || key === 'End';
  let index = key === 'Home' ? 0 : key === 'End' ? options.length - 1 : from + (back ? -1 : 1);
  while (options[index]?.disabled) index += back ? -1 : 1;
  return options[index] ? index : from;
}

// The neighbors with the same group together, with the position of the first one.
export function sections<T extends string>(options: SelectOption<T>[]) {
  const list: { group?: string; start: number; options: SelectOption<T>[] }[] = [];
  options.forEach((option, start) => {
    const last = list[list.length - 1];
    if (last && last.group === option.group) last.options.push(option);
    else list.push({ group: option.group, start, options: [option] });
  });
  return list;
}

const CONTROLS = 'button, a, input, select, textarea, [popover]';

// A label's own words, without those of the controls inside it.
function labelText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
  if (node instanceof Element && node.matches(CONTROLS)) return '';
  return [...node.childNodes].map(labelText).join(' ');
}

// A click on a label focuses its Select, as it does for a native one. The browser
// would click the button instead, and open the menu that the same press just closed.
if (typeof document !== 'undefined')
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element;
      const label = target.closest?.('label');
      const control = label?.control;
      if (!control?.matches('[data-select]')) return;
      const inside = target.closest(CONTROLS);
      if (inside && label!.contains(inside)) return;
      event.preventDefault();
      control.focus();
    },
    true
  );

// The hub's only select. Below 8 options typing jumps to a match and the focus stays on
// the button; from 8 on, the menu has a search field.
export function Select<T extends string>({
  label,
  options,
  value,
  defaultValue,
  pick,
  id: givenId,
  name,
  required = false,
  disabled = false,
  invalid = false,
  'aria-invalid': ariaInvalid = false,
  'aria-describedby': describedBy,
  placeholder = i18n.t('Select an option'),
  searchable = options.length >= SEARCH_FROM,
  searchPlaceholder = i18n.t('Search'),
  create,
  none = i18n.t('Nothing found'),
  active = false,
  detailed = false,
  busy = false,
  className = '',
  menuClass = '',
  bare = false,
  children,
}: SelectProps<T>) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null),
    carrier = useRef<HTMLInputElement>(null),
    typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [marked, setMarked] = useState(-1); // -1 is the first one that can be chosen
  const [own, setOwn] = useState<T>();
  const [missing, setMissing] = useState(false);
  const [labelled, setLabelled] = useState('');

  const wanted: string = value ?? own ?? defaultValue ?? '';
  // What is shown is what the form sends, also when the value isn't in the list.
  const chosen = options.find((option) => option.id === wanted) ?? options.find((option) => !option.id);
  const current = chosen?.id ?? '';
  const found =
    searchable && query
      ? search(options, query, (option) => [option.text, option.detail].filter(Boolean).join(' '))
      : options;
  const fresh = searchable && query.trim() ? create?.(query.trim()) : undefined;
  const matches = fresh ? [...found, fresh] : found;
  const at = marked < 0 ? step(matches, -1, 'ArrowDown') : Math.min(marked, matches.length - 1);
  const title = label || labelled || undefined;
  const hint = useTooltip([chosen?.text, detailed && chosen?.detail].filter(Boolean).join(' · ') || null);

  useMenuPlacement(button, menu, open, matches.length);
  useEffect(() => {
    if (open) menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);
  // The label also names the menu and its search field.
  useLayoutEffect(() => {
    if (label) return;
    const text = [...(button.current?.labels || [])].map(labelText).join(' ').replace(/\s+/g, ' ').trim();
    if (text !== labelled) setLabelled(text);
  });
  // Native listeners, to keep the search from looking like a change to the form around it.
  useEffect(() => {
    const input = field.current;
    if (!input) return;
    const onSearch = (event: Event) => {
      event.stopPropagation();
      if (event.type !== 'input') return;
      setQuery(input.value);
      setMarked(-1);
    };
    input.addEventListener('input', onSearch);
    input.addEventListener('change', onSearch);
    return () => {
      input.removeEventListener('input', onSearch);
      input.removeEventListener('change', onSearch);
    };
  });
  useEffect(() => {
    const onReset = (event: Event) => {
      if (event.defaultPrevented || event.target !== carrier.current?.form) return;
      // Before the browser resets the inputs, so they already hold the first value.
      flushSync(() => {
        setOwn(undefined);
        setMissing(false);
      });
    };
    document.addEventListener('reset', onReset);
    return () => document.removeEventListener('reset', onReset);
  }, []);

  function show(text = '') {
    if (busy || !menu.current || !button.current) return;
    hint.hide();
    setQuery(text);
    setMarked(text || !chosen ? -1 : options.indexOf(chosen));
    menu.current.style.minWidth = `min(${button.current.offsetWidth}px, calc(100vw - 16px))`;
    menu.current.showPopover();
    if (!field.current) return button.current.focus();
    field.current.value = text;
    field.current.focus({ preventScroll: true });
  }
  function close() {
    menu.current?.hidePopover();
    button.current?.focus({ preventScroll: true });
  }
  function choose(option?: SelectOption<T>) {
    if (!option || option.disabled) return;
    close();
    if (option.id === wanted) return;
    setOwn(option.id);
    setMissing(false);
    pick?.(option.id);
    // Tells the form, as a native select does. React only notices a value set behind its back.
    const input = carrier.current;
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, option.id);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    const { key } = event;
    if (key === 'Tab') return void (open && close()); // and goes on from the button
    if (key === 'Escape') {
      if (!open) return;
      event.preventDefault();
      event.stopPropagation(); // the dialog around it stays open
      return close();
    }
    const now = Date.now();
    const recent = now - typed.current.at < 700;
    const typing = key.length === 1 && (key !== ' ' || recent);
    const moving = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key);
    if (key.length === 1 && event.target === field.current) return;
    if (!typing && !moving && key !== 'Enter' && key !== ' ') return;
    event.preventDefault();
    if (event.repeat && !moving) return; // a key held down doesn't open and choose
    if (searchable && typing) return show(key);
    if (typing) {
      const text = (recent ? typed.current.text : '') + key;
      typed.current = { text, at: now };
      const from = open ? at : chosen ? options.indexOf(chosen) : -1;
      if (!open) show();
      const found = typeAhead(options, text, text.length === 1 ? from + 1 : Math.max(0, from));
      if (found >= 0) setMarked(found);
    } else if (!open) show();
    else if (moving) setMarked(step(matches, at, key));
    else choose(matches[at]);
  }

  const texts = (option: SelectOption<T>, full: boolean) => (
    <>
      {option.icon}
      <span className="select-text">
        <span>{option.text}</span>
        {full && option.detail && <small>{option.detail}</small>}
      </span>
      {full && option.trailing && <span className="select-trailing">{option.trailing}</span>}
    </>
  );
  const row = (option: SelectOption<T>, index: number) => (
    <div
      key={option.id}
      id={`${id}-${index}`}
      role="option"
      aria-selected={option === chosen}
      aria-disabled={option.disabled || undefined}
      data-active={index === at}
      className="person-option"
      onPointerMove={(event) => event.pointerType !== 'touch' && !option.disabled && setMarked(index)}
      onClick={() => choose(option)}
    >
      {option.content ?? texts(option, true)}
    </div>
  );
  const list = sections(matches).map(({ group, start, options }) => {
    const rows = options.map((option, index) => row(option, start + index));
    if (!group) return rows;
    return (
      <div key={`group ${start}`} role="group" aria-label={group}>
        <div aria-hidden="true" className="picker-group">
          {group}
        </div>
        {rows}
      </div>
    );
  });
  const marking = open && matches[at] ? `${id}-${at}` : undefined;
  const bad = invalid || ariaInvalid || (missing && !current);
  const cut = (element: Element) =>
    !open &&
    [...element.querySelectorAll('.select-text > *')].some(
      (text) => text.scrollWidth > (text as HTMLElement).offsetWidth
    );
  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        id={givenId}
        data-select=""
        className={[!bare && 'select', className].filter(Boolean).join(' ')}
        data-filtering={active || undefined}
        aria-label={title}
        aria-haspopup={searchable ? 'dialog' : 'listbox'}
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={searchable ? undefined : marking}
        aria-describedby={[describedBy, hint.props['aria-describedby']].filter(Boolean).join(' ') || undefined}
        aria-required={required || undefined}
        aria-invalid={bad || undefined}
        aria-busy={busy || undefined}
        disabled={disabled}
        popoverTarget={id} // so that pressing it doesn't count as outside the menu
        onClick={(event) => {
          event.preventDefault();
          if (open) close();
          else show();
        }}
        onKeyDown={onKeyDown}
        // The space bar was already handled when pressed.
        onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
        onMouseEnter={(event) => cut(event.currentTarget) && hint.props.onMouseEnter(event)}
        onMouseLeave={hint.hide}
        onFocus={(event) => cut(event.currentTarget) && hint.props.onFocus(event)}
        onBlur={hint.hide}
      >
        {children ??
          (chosen ? texts(chosen, detailed) : <span className="select-text select-placeholder">{placeholder}</span>)}
      </button>
      {hint.tooltip}
      {/* Holds the value for the form: its name, validity and events. Focusing it, as forms
          do with what is missing, leads to the button. */}
      <input
        ref={carrier}
        className="select-value"
        aria-hidden="true"
        tabIndex={-1}
        autoComplete="off"
        name={name}
        required={required}
        disabled={disabled}
        value={current}
        onChange={() => {}}
        onFocus={() => button.current?.focus()}
        onInvalid={() => setMissing(true)}
      />
      <div
        ref={menu}
        id={id}
        popover="auto"
        role={searchable ? 'dialog' : 'listbox'}
        aria-label={title}
        className={['row-menu select-menu', searchable && 'person-menu', menuClass].filter(Boolean).join(' ')}
        onBeforeToggle={(event) => setOpen(event.newState === 'open')}
        onMouseDown={(event) => event.target !== field.current && event.preventDefault()} // keeps the focus where it is
        // Inside a <label>, a click here would go on to the control of that label.
        onClick={(event) => event.target !== field.current && event.preventDefault()}
      >
        {searchable ? (
          <>
            <input
              ref={field}
              form="" // not part of the form around it
              type="search"
              className="select-search"
              role="combobox"
              autoComplete="off"
              aria-label={title}
              aria-expanded={open}
              aria-autocomplete="list"
              aria-controls={`${id}-list`}
              aria-activedescendant={marking}
              placeholder={searchPlaceholder}
              onKeyDown={onKeyDown}
            />
            <div id={`${id}-list`} role="listbox" aria-label={title} className="person-options">
              {open && list}
            </div>
            {open && !matches.length && <p role="status">{none}</p>}
          </>
        ) : (
          list
        )}
      </div>
    </>
  );
}
