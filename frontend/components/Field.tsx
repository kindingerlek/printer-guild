import { cloneElement, createContext, useContext, useId } from 'react';
import type { ReactElement, ReactNode } from 'react';
import i18n from '../i18n';
import { HelpTip } from './Tooltip';

// What ties a control to its label, help and error.
export type FieldControlProps = {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
};

export type FieldProps = {
  label: string;
  // One control, or a function for one that is wrapped in something else.
  children: ReactElement<Partial<FieldControlProps>> | ((control: FieldControlProps) => ReactNode);
  help?: ReactNode;
  error?: ReactNode;
  // Only for what needs a long explanation; it opens from a "?" button.
  explanation?: ReactNode;
  className?: string;
};

// What a Wizard found wrong, by the id of each control, or its name without a Field.
export const FieldErrors = createContext<Record<string, string | undefined>>({});

// A label, its control, its help and its error, in that order.
export function Field({ label, children, help, error, explanation, className }: FieldProps) {
  const generated = useId();
  const own = typeof children === 'function' ? undefined : children.props;
  const id = own?.id || generated;
  const found = useContext(FieldErrors)[id];
  error ||= found;
  const describedBy = [own?.['aria-describedby'], help && `${generated}-help`, error && `${generated}-error`]
    .filter(Boolean)
    .join(' ');
  const control: FieldControlProps = {
    id,
    'aria-describedby': describedBy || undefined,
    'aria-invalid': error ? true : undefined,
  };
  return (
    <div className={['hub-field', className].filter(Boolean).join(' ')}>
      <div className="hub-field-label">
        <label htmlFor={id}>{label}</label>
        {explanation && <HelpTip text={explanation} label={i18n.t('More about {{name}}', { name: label })} />}
      </div>
      {typeof children === 'function' ? children(control) : cloneElement(children, control)}
      {help && (
        <p id={`${generated}-help`} className="hub-field-help">
          {help}
        </p>
      )}
      {error && (
        <p id={`${generated}-error`} className="hub-field-error">
          {error}
        </p>
      )}
    </div>
  );
}

type Control = Element & {
  willValidate: boolean;
  validity: ValidityState;
  validationMessage: string;
  minLength?: number;
  maxLength?: number;
  min?: string;
  max?: string;
  type?: string;
  focus: () => void;
};

// The words for what the browser finds wrong with a control.
export function fieldProblem({ validity, validationMessage, minLength, maxLength, min, max, type }: Control) {
  if (validity.customError) return validationMessage;
  if (validity.valueMissing) return i18n.t('Fill in this field');
  if (validity.typeMismatch && type === 'email') return i18n.t('Enter a valid email address');
  if (validity.typeMismatch) return i18n.t('Enter a valid address');
  if (validity.tooShort) return i18n.t('Use at least {{number}} characters', { number: minLength });
  if (validity.tooLong) return i18n.t('Use at most {{number}} characters', { number: maxLength });
  if (validity.rangeUnderflow) return i18n.t('Use {{number}} or more', { number: min });
  if (validity.rangeOverflow) return i18n.t('Use {{number}} or less', { number: max });
  if (validity.patternMismatch) return i18n.t('Use the requested format');
  return i18n.t('Enter a valid value');
}

// For forms with `noValidate`: what is wrong with each named field, in the order
// given, which should be the form's. Focuses the first one. `messages` replaces
// the standard text of a field.
export function checkFields<N extends string>(
  form: HTMLFormElement,
  names: readonly N[],
  messages: Partial<Record<N, string>> = {}
): Partial<Record<N, string>> {
  const errors: Partial<Record<N, string>> = {};
  let first: Control | undefined;
  for (const name of names) {
    let found = form.elements.namedItem(name) as Control | RadioNodeList | null;
    // Radios sharing a name come as a list; any of them tells.
    if (found && !('validity' in found)) found = found[0] as Control;
    if (!found || !found.willValidate || found.validity.valid) continue;
    errors[name] = messages[name] || fieldProblem(found);
    first ||= found;
  }
  first?.focus();
  return errors;
}

// The error of a control that has no Field, found by its name. `message` replaces the standard text.
export function FieldError({ name, message }: { name: string; message?: string }) {
  const error = useContext(FieldErrors)[name];
  return error ? (
    <p id={`field-error-${name}`} className="hub-field-error">
      {message || error}
    </p>
  ) : null;
}

// Such a control with its error below it.
export function Checked({
  name,
  children,
}: {
  name: string;
  children: ReactElement<{ 'aria-invalid'?: true; 'aria-describedby'?: string }>;
}) {
  const error = useContext(FieldErrors)[name];
  return (
    <div className="field-check">
      {cloneElement(children, {
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? `field-error-${name}` : undefined,
      })}
      <FieldError name={name} />
    </div>
  );
}
