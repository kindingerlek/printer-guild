import { useState, useLayoutEffect, useRef, type ReactNode } from 'react';
import { api } from '../api';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { fieldProblem } from '../components/Field';
import { MaterialSelect, NameSelect } from './NameSelect';
import type { Vendor } from './SpoolDialog';
import { RichText } from '../richtext/RichText';

type InputOptions = {
  required?: boolean;
  max?: string;
  maxLength?: number;
  inputMode?: 'decimal';
  pattern?: string;
  known?: (string | undefined)[]; // the materials to choose from
};

export function useInlineFields<Field extends string>(
  original: Record<Field, string> & { firstUsed?: string; lastUsed?: string; initialWeight?: string },
  save: (key: Field, value: string) => Promise<void>,
  disabled = false
) {
  const [active, setActive] = useState<Field>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<Vendor[]>();
  const editor = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (active && !busy)
      editor.current?.querySelector<HTMLElement>('[data-select], input, textarea')?.focus({ preventScroll: true });
    if (!active) {
      trigger.current?.focus({ preventScroll: true });
      trigger.current = null;
    }
  }, [active, busy]);
  function start(key: Field) {
    setActive(key);
    setDraft(original[key]);
    setError('');
    if (key === 'manufacturer' && !choices) {
      setBusy(true);
      api<Vendor[]>('/api/spoolman/vendors')
        .then(setChoices)
        .catch((e) => setError(e.message))
        .finally(() => setBusy(false));
    }
  }
  function editable(
    key: Field,
    label: string,
    display?: ReactNode,
    type = 'text',
    { known, ...options }: InputOptions = {}
  ) {
    const name = i18n.t(label);
    const editing = active === key;
    const long = type === 'textarea';
    const measurement = key === 'diameter' || key === 'density';
    const props = { 'aria-label': name, value: editing ? draft : original[key], disabled: !editing || busy };
    return (
      <div className={long ? 'filament-field long-field' : 'filament-field'} data-editing={editing}>
        <button
          type="button"
          className={long ? 'filament-value long-edit' : 'filament-value'}
          disabled={busy || disabled}
          aria-label={i18n.t('Edit') + ' · ' + name}
          onClick={(e) => {
            trigger.current = e.currentTarget;
            start(key);
          }}
        >
          {!long && (display || '—')}
        </button>
        {/* Over the button, which gets every click but those on its links. */}
        {long && <div className="long-text">{display || '—'}</div>}
        <form
          hidden={!editing}
          noValidate
          ref={editing ? editor : undefined}
          className="filament-editor"
          onBlur={(e) => {
            if (!busy && !e.currentTarget.contains(e.relatedTarget)) {
              trigger.current = null;
              setActive(undefined);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) setActive(undefined);
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editing || busy) return;
            if (draft === original[key]) {
              setActive(undefined);
              return;
            }
            const control = e.currentTarget.querySelector<HTMLInputElement>('input:not([type=search]), textarea');
            if (control && !control.validity.valid) {
              setError(fieldProblem(control));
              control.focus();
              return;
            }
            setBusy(true);
            setError('');
            try {
              await save(key, draft);
              setActive(undefined);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {key === 'manufacturer' ? (
            <NameSelect
              label={name}
              value={props.value}
              disabled={props.disabled}
              pick={setDraft}
              known={(choices ?? []).map((item) => item.name)}
            />
          ) : known ? (
            <MaterialSelect label={name} value={props.value} disabled={props.disabled} pick={setDraft} known={known} />
          ) : long ? (
            // Only once it's open: each one brings an editor.
            editing && (
              <RichText {...props} rows={3} maxLength={1024} {...options} onChange={(e) => setDraft(e.target.value)} />
            )
          ) : (
            <input
              {...props}
              type={type}
              required={measurement || key === 'initialWeight' || key === 'remainingWeight'}
              maxLength={64}
              min={
                type === 'number'
                  ? measurement || key === 'initialWeight'
                    ? 0.001
                    : 0
                  : key === 'lastUsed'
                    ? original.firstUsed
                    : undefined
              }
              max={
                type === 'number'
                  ? key === 'diameter'
                    ? 10
                    : key === 'density'
                      ? 100
                      : key === 'price'
                        ? 100000000
                        : key === 'remainingWeight'
                          ? original.initialWeight
                          : 100000
                  : key === 'firstUsed'
                    ? original.lastUsed
                    : undefined
              }
              step="any"
              {...options}
              onChange={(e) => setDraft(e.target.value)}
            />
          )}
          <div className="filament-actions" onMouseDown={(e) => e.preventDefault()}>
            <Button size="small" disabled={busy} onClick={() => setActive(undefined)}>
              {i18n.t('Cancel')}
            </Button>
            <Button type="submit" variant="primary" size="small" disabled={busy}>
              {i18n.t('Save')}
            </Button>
            {editing && error && <span role="alert">{error}</span>}
          </div>
        </form>
      </div>
    );
  }
  return { editable, busy };
}
