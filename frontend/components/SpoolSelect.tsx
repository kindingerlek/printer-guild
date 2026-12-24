import i18n from '../i18n';
import { formatNumber } from '../number';
import { Select, type SelectOption } from './Select';

export type SpoolOption = {
  value: string;
  name: string;
  detail?: string;
  color?: string | null;
  remaining?: number | null;
};

const swatch = (color?: string | null) => (
  <span
    className="roll-swatch"
    style={{ background: /^#?[0-9a-f]{6}$/i.test(color || '') ? `#${color!.replace('#', '')}` : undefined }}
  />
);

// A Select of spools, with their color and the weight left.
export function SpoolSelect({
  value,
  options,
  change,
  label,
  disabled = false,
}: {
  value: string;
  options: SpoolOption[];
  change: (value: string) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Select
      className="spool-select-trigger"
      label={label}
      value={value}
      pick={change}
      disabled={disabled}
      detailed
      searchPlaceholder={i18n.t('Search rolls')}
      none={i18n.t('No matching rolls')}
      options={options.map((option): SelectOption => ({
        id: option.value,
        text: option.name,
        detail: option.detail,
        icon: swatch(option.color),
        trailing: option.remaining != null && `${formatNumber(option.remaining)} g`,
      }))}
    />
  );
}
