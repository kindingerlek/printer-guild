import i18n from './i18n';

export const formatNumber = (value: number | null | undefined, maximumFractionDigits = 3) =>
  value == null ? '—' : value.toLocaleString(i18n.language, { maximumFractionDigits });

// Plain decimal text such as "0.95" for a text field, with the language's separator.
export const decimalInput = (text: string | null | undefined) =>
  (text ?? '').replace('.', (1.5).toLocaleString(i18n.language).charAt(1));
