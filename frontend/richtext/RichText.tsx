import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type KeyboardEvent,
} from 'react';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { IconButton } from '../components/Tooltip';
import type { createEditor, Format, RichEditor } from './editor';

const FILE = '/build/editor.js';
let loading: Promise<{ createEditor: typeof createEditor }> | undefined;
const load = () =>
  (loading ||= import(FILE).catch((err) => {
    loading = undefined; // the next field tries again
    throw err;
  }));

const TOOLS: [Format, string, string][] = [
  ['bold', 'Bold', 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z'],
  ['italic', 'Italic', 'M10 5h8M6 19h8M14 5l-4 14'],
  [
    'strike',
    'Strikethrough',
    'M4 12h16M16.5 7.5C16 6 14.3 5 12 5 9.5 5 7.7 6.2 7.7 8.2M7.5 16c.5 1.8 2.3 3 4.7 3 2.7 0 4.5-1.3 4.5-3.3',
  ],
  ['heading', 'Title', 'M6 5v14M18 5v14M6 12h12'],
  ['bulletList', 'Bulleted list', 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01'],
  ['orderedList', 'Numbered list', 'M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v5M4 15h3l-3 4h3'],
  ['blockquote', 'Quote', 'M5 5v14M10 8h10M10 12h10M10 16h6'],
  ['code', 'Code', 'M8 7l-5 5 5 5M16 7l5 5-5 5'],
  [
    'link',
    'Link',
    'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  ],
];

// A long text with formatting, kept as markdown. Used just like a <textarea>, which
// it still has: it holds the value for the form, and is what people type in until
// the editor arrives, or if it can't.
export function RichText({ ref, rows = 3, ...props }: ComponentPropsWithRef<'textarea'>) {
  const input = useRef<HTMLTextAreaElement>(null),
    host = useRef<HTMLDivElement>(null),
    editor = useRef<RichEditor>(undefined),
    tools = useRef<HTMLDivElement>(null),
    last = useRef<string>(undefined);
  const [ready, setReady] = useState(false),
    [active, setActive] = useState<Format[]>([]),
    [empty, setEmpty] = useState(true),
    [full, setFull] = useState(false),
    [current, setCurrent] = useState(0), // the tool that Tab reaches
    [address, setAddress] = useState<string | null>(null),
    [addressError, setAddressError] = useState('');
  useImperativeHandle(ref, () => input.current!);
  const max = props.maxLength ?? Infinity;
  useEffect(() => {
    let left = false;
    load()
      .then(({ createEditor }) => {
        const field = input.current;
        if (left || !field) return;
        const focused = document.activeElement === field;
        last.current = field.value;
        setEmpty(!field.value);
        const created: RichEditor = createEditor({
          host: host.current!,
          text: field.value,
          max,
          change(text: string) {
            last.current = text;
            setEmpty(!text);
            setFull(false);
            // As if typed there, so the form hears about it.
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
            field.dispatchEvent(new Event('input', { bubbles: true }));
          },
          active: setActive,
          full: () => setFull(true),
        });
        editor.current = created;
        host.current!.hidden = false;
        if (focused) created.focus();
        setReady(true);
      })
      .catch(() => {}); // the plain field stays
    return () => {
      left = true;
      editor.current?.destroy();
      editor.current = undefined;
    };
  }, []);
  // Changed from outside, such as emptied once it's sent.
  useEffect(() => {
    if (props.value == null || !editor.current || props.value === last.current) return;
    last.current = String(props.value);
    editor.current.set(last.current);
    setEmpty(!last.current);
    setFull(false);
  }, [props.value]);
  useEffect(() => {
    editor.current?.describe(
      {
        'aria-label': props['aria-label'] || input.current?.labels?.[0]?.textContent || undefined,
        'aria-describedby': props['aria-describedby'],
        'aria-invalid': props['aria-invalid'] ? 'true' : undefined,
        'aria-required': props.required ? 'true' : undefined,
      },
      !props.disabled && !props.readOnly
    );
  });
  function moveTool(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (current + step + TOOLS.length) % TOOLS.length;
    setCurrent(next);
    tools.current?.querySelectorAll('button')[next]?.focus();
  }
  function applyLink() {
    if (editor.current?.setLink(address || '') === false) return setAddressError(i18n.t('Enter a valid address'));
    setAddress(null);
  }
  function leaveLink() {
    setAddress(null);
    editor.current?.focus();
  }
  return (
    <div className="rich-text" data-ready={ready || undefined} data-disabled={props.disabled || undefined}>
      {ready && (
        <div
          ref={tools}
          className="rich-tools"
          role="toolbar"
          aria-label={i18n.t('Formatting')}
          onKeyDown={moveTool}
          onMouseDown={(event) => event.preventDefault()} // the text keeps its selection
        >
          {TOOLS.map(([format, label, path], index) => (
            <IconButton
              key={format}
              label={i18n.t(label)}
              aria-pressed={active.includes(format)}
              tabIndex={index === current ? 0 : -1}
              disabled={props.disabled}
              onFocus={() => setCurrent(index)}
              onClick={() => {
                if (format !== 'link') return editor.current?.toggle(format);
                setAddressError('');
                setAddress(address === null ? editor.current?.link() || '' : null);
              }}
            >
              <path d={path} />
            </IconButton>
          ))}
        </div>
      )}
      {address !== null && (
        <div className="rich-link">
          {/* A search field, as forms don't take those for an answer. */}
          <input
            type="search"
            inputMode="url"
            autoFocus
            aria-label={i18n.t('Link address')}
            aria-invalid={addressError ? true : undefined}
            placeholder="https://"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === 'Enter') applyLink();
              else leaveLink();
            }}
          />
          <Button size="small" onClick={applyLink}>
            {i18n.t('Apply')}
          </Button>
          {addressError && <span role="alert">{addressError}</span>}
        </div>
      )}
      <textarea
        {...props}
        ref={input}
        rows={rows}
        className={ready ? 'visually-hidden' : props.className}
        tabIndex={ready ? -1 : props.tabIndex}
        aria-hidden={ready || undefined}
        onFocus={(event) => {
          props.onFocus?.(event);
          editor.current?.focus();
        }}
      />
      <div
        ref={host}
        className="rich-area markdown"
        style={{ '--rows': rows } as React.CSSProperties}
        data-placeholder={empty ? props.placeholder : undefined}
        hidden
      />
      {full && (
        <p className="rich-full" role="status">
          {i18n.t('Use at most {{number}} characters', { number: props.maxLength })}
        </p>
      )}
    </div>
  );
}
