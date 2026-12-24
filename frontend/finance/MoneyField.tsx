import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Field } from '../components/Field';
import { moneyInput, parseMoney } from '../currency';
import i18n from '../i18n';

// An amount above zero, typed as money. Invalid text is reported by checkFields.
export function MoneyField({
  label,
  name,
  value,
  onChange,
  help,
  error,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  help?: ReactNode;
  error?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const cents = parseMoney(value);
  const problem =
    value.trim() && !cents
      ? i18n.t('Enter an amount above zero, such as {{example}}', { example: moneyInput(1250) })
      : '';
  useLayoutEffect(() => input.current?.setCustomValidity(problem), [problem]);
  return (
    <Field label={label} help={help} error={error}>
      <input
        ref={input}
        name={name}
        inputMode="decimal"
        autoComplete="off"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => cents && onChange(moneyInput(cents))}
      />
    </Field>
  );
}
