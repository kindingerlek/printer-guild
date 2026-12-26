import i18n from '../i18n';
import { formatMoney, moneyInput, parseMoney } from '../currency';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { IconButton } from '../components/Tooltip';
import type { MaintenanceRecord, Part } from './model';

type Row = { key: number; name: string; quantity: string; price: string };
export type Costs = { rows: Row[]; extra: string };
let lastKey = 0;
const newKey = () => ++lastKey;
const cents = (value: string) => parseMoney(value) ?? 0;
const wrong = (value: string) => !!value.trim() && parseMoney(value) === null;
const typed = (amount: number) => (amount ? moneyInput(amount) : '');
// Makes checkFields report an amount that can't be read.
const amountCheck = (value: string) => (input: HTMLInputElement | null) =>
  input?.setCustomValidity(wrong(value) ? i18n.t('Check the amounts') : '');

export const emptyCosts: Costs = { rows: [], extra: '' };
export const costsOf = (record: Pick<MaintenanceRecord, 'parts' | 'extraCents'>): Costs => ({
  rows: (record.parts || []).map((p) => ({
    key: newKey(),
    name: p.name,
    quantity: String(p.quantity),
    price: typed(p.unitCents),
  })),
  extra: typed(record.extraCents || 0),
});
// The field names, in the order of the form, for checkFields.
export const costNames = ({ rows }: Costs) => [
  ...rows.flatMap((r) => [`part-${r.key}`, `quantity-${r.key}`, `price-${r.key}`]),
  'extraCost',
];
export const costsTotal = ({ rows, extra }: Costs) =>
  rows.reduce((sum, r) => sum + (Number(r.quantity) || 0) * cents(r.price), cents(extra));
export const costsBody = ({ rows, extra }: Costs): { parts: Part[]; extraCents: number } => ({
  parts: rows.map((r) => ({ name: r.name, quantity: Number(r.quantity), unitCents: cents(r.price) })),
  extraCents: cents(extra),
});

// The parts used and what they cost.
export function CostFields({
  costs,
  change,
  errors = {},
}: {
  costs: Costs;
  change: (costs: Costs) => void;
  errors?: Record<string, string | undefined>;
}) {
  const { rows, extra } = costs;
  const edit = (key: number, patch: Partial<Row>) =>
    change({ ...costs, rows: rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  return (
    <>
      {rows.map((r) => (
        <div className="maintenance-part" key={r.key}>
          <Field label={i18n.t('Part')} error={errors[`part-${r.key}`]}>
            <input
              name={`part-${r.key}`}
              value={r.name}
              required
              maxLength={120}
              onChange={(e) => edit(r.key, { name: e.target.value })}
            />
          </Field>
          <Field label={i18n.t('Quantity')} error={errors[`quantity-${r.key}`]}>
            <input
              name={`quantity-${r.key}`}
              type="number"
              min={1}
              max={1000}
              value={r.quantity}
              required
              onChange={(e) => edit(r.key, { quantity: e.target.value })}
            />
          </Field>
          <Field label={i18n.t('Unit price')} error={errors[`price-${r.key}`]}>
            <input
              ref={amountCheck(r.price)}
              name={`price-${r.key}`}
              inputMode="decimal"
              value={r.price}
              onChange={(e) => edit(r.key, { price: e.target.value })}
            />
          </Field>
          <IconButton
            label={i18n.t('Remove part')}
            onClick={() => change({ ...costs, rows: rows.filter((x) => x.key !== r.key) })}
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </IconButton>
        </div>
      ))}
      <div>
        <Button
          size="small"
          disabled={rows.length >= 50}
          onClick={() => change({ ...costs, rows: [...rows, { key: newKey(), name: '', quantity: '1', price: '' }] })}
        >
          + {i18n.t('Add part')}
        </Button>
      </div>
      <div className="form-row">
        <Field label={i18n.t('Other costs')} error={errors.extraCost}>
          <input
            ref={amountCheck(extra)}
            name="extraCost"
            inputMode="decimal"
            value={extra}
            onChange={(e) => change({ ...costs, extra: e.target.value })}
          />
        </Field>
        <p className="maintenance-total">
          {i18n.t('Total')} <strong>{formatMoney(costsTotal(costs))}</strong>
        </p>
      </div>
    </>
  );
}
