import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import i18n from './i18n';

export type Currency = 'BRL' | 'USD' | 'EUR' | 'GBP';
// The hub has one currency. Changing it changes the symbol and converts nothing.
let current: Currency = 'BRL';
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
export function setCurrency(value: Currency) {
  current = value;
  listeners.forEach((listener) => listener());
}
// Shared by everything that appears at the same time, such as the cards of a list.
function load() {
  loading ??= api<{ currency: Currency }>('/api/display-settings')
    .then((result) => setCurrency(result.currency))
    .catch(() => {})
    .finally(() => {
      loading = null;
    });
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const snapshot = () => current;
export function useCurrency() {
  const currency = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(load, []);
  return currency;
}

const format = (digits: number) =>
  new Intl.NumberFormat(i18n.language, {
    style: 'currency',
    currency: current,
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
export const formatMoney = (cents: number) => format(2).format(cents / 100);
// A price per kg, gram or kWh, which can have fractions of a cent.
export const formatPrice = (value: number) => format(6).format(value);
// For labels: "R$", "US$" or "$", as the person's language writes it.
export const currencySymbol = () =>
  format(2)
    .formatToParts(0)
    .find((part) => part.type === 'currency')!.value;

// Whole cents from an amount as people type it: "12,50", "12.50" or "1.234,50".
// Null if it's negative, isn't an amount, or could be two: "1.234" is either
// a thousand or a bit over one.
export function parseMoney(text: string): number | null {
  const symbol = currencySymbol();
  const typed = text.trim();
  const amount = typed.startsWith(symbol) ? typed.slice(symbol.length).trim() : typed;
  const match =
    /^(\d+)(?:[.,](\d{1,2}))?$/.exec(amount) ||
    /^(\d{1,3}(?:\.\d{3})+),(\d{1,2})$/.exec(amount) ||
    /^(\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/.exec(amount) ||
    /^(\d{1,3}(?:\.\d{3}){2,}|\d{1,3}(?:,\d{3}){2,})$/.exec(amount);
  if (!match) return null;
  const cents = Number(match[1].replace(/[.,]/g, '')) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}
// The same amount for a text field: "1234.50", or "1234,50" in Portuguese.
export const moneyInput = (cents: number) =>
  (cents / 100).toLocaleString(i18n.language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
