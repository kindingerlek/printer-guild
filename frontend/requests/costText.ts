import i18n from '../i18n';
import { formatPrice } from '../currency';
import { formatNumber } from '../number';
import type { ForecastLine, Missing, Pricing } from '../../lib/cost-forecast';

// "0,95", "1.234,50" and "0.95" as plain decimal text; null if it isn't a number.
export function parseDecimal(value: string): string | null {
  const text = value.trim();
  const plain = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  return /^\d{1,9}(\.\d{1,6})?$/.test(plain) ? plain : null;
}

export const missingText: Record<Missing, string> = {
  'no-roll': 'No roll picked',
  'no-price': 'This roll has no price',
  currency: 'The price in Spoolman isn’t in the hub’s currency',
  unavailable: 'Spoolman is unavailable, so the price is unknown',
  'no-weight': 'The file doesn’t say how much filament this color uses',
};
const sourceText = {
  spool: 'Price of the roll',
  catalog: 'Catalog price of the filament',
  manual: 'Price entered by hand',
};

// Where a line's value comes from: "10 g × $90.00 per 1,000 g · Price of the roll".
export function originOf(
  line: Pick<Pricing, 'price' | 'netGrams' | 'source' | 'missing'> & Pick<ForecastLine, 'grams'>
) {
  const grams = line.grams && `${formatNumber(Number(line.grams), 2)} g`;
  const price =
    line.price != null &&
    (line.netGrams
      ? i18n.t('{{price}} per {{grams}} g', {
          price: formatPrice(Number(line.price)),
          grams: formatNumber(Number(line.netGrams)),
        })
      : formatPrice(Number(line.price)));
  return [
    [grams, price].filter(Boolean).join(' × '),
    line.source && i18n.t(sourceText[line.source]),
    line.missing && i18n.t(missingText[line.missing]),
  ]
    .filter(Boolean)
    .join(' · ');
}
