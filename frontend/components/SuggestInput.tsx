import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentPropsWithoutRef, KeyboardEvent } from 'react';
import { search } from './search';
import { useMenuPlacement } from './useMenuPlacement';

const MOST = 50; // more than anyone reads through

// A text field that suggests what was typed before. Unlike in a Select, any other text is fine.
export function SuggestInput({
  suggestions,
  value,
  onChange,
  ...rest
}: Omit<ComponentPropsWithoutRef<'input'>, 'value' | 'onChange' | 'list'> & {
  suggestions: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const [wanted, setWanted] = useState(false);
  const [marked, setMarked] = useState(-1);
  const found = search(suggestions, value, (text) => text).slice(0, MOST);
  // Nothing to suggest once it is typed in full.
  const open = wanted && found.length > 0 && !(found.length === 1 && found[0] === value);
  useEffect(() => {
    const box = menu.current;
    if (!box?.showPopover) return;
    if (open !== box.matches(':popover-open')) box.togglePopover(open);
    if (open) box.style.minWidth = `min(${input.current!.offsetWidth}px, calc(100vw - 16px))`;
  }, [open]);
  useMenuPlacement(input, menu, open, found.length);
  useEffect(() => {
    if (open) menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, marked]);
  const close = () => {
    setWanted(false);
    setMarked(-1);
  };
  const pick = (text: string) => {
    onChange(text);
    close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setWanted(true);
      if (!open) return;
      const next = marked + (event.key === 'ArrowDown' ? 1 : -1);
      setMarked(next >= found.length ? 0 : next < 0 ? found.length - 1 : next);
    } else if (event.key === 'Enter' && open && found[marked]) {
      event.preventDefault(); // chooses it instead of sending the form
      pick(found[marked]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation(); // the dialog around it stays open
      close();
    }
  };
  return (
    <>
      <input
        {...rest}
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open && marked >= 0 ? `${id}-${marked}` : undefined}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setWanted(true);
          setMarked(-1);
        }}
        onClick={() => setWanted(true)}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      <div
        ref={menu}
        id={id}
        popover="manual"
        role="listbox"
        className="row-menu select-menu"
        onMouseDown={(event) => event.preventDefault()} // keeps the focus in the field
        onClick={(event) => event.preventDefault()} // inside a <label>
      >
        {open &&
          found.map((text, index) => (
            <div
              key={text}
              id={`${id}-${index}`}
              role="option"
              className="person-option suggestion"
              aria-selected={index === marked}
              data-active={index === marked}
              onMouseMove={() => index !== marked && setMarked(index)}
              onClick={() => pick(text)}
            >
              <span className="select-text">{text}</span>
            </div>
          ))}
      </div>
    </>
  );
}
