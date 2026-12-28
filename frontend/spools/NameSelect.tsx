import { useState } from 'react';
import i18n from '../i18n';
import { Select, type SelectProps } from '../components/Select';

const COMMON_MATERIALS = ['ABS', 'ASA', 'HIPS', 'PA', 'PC', 'PETG', 'PLA', 'PP', 'PVA', 'TPU'];

type Props = {
  known: (string | null | undefined)[];
  value?: string; // without it, it keeps its own, starting from `defaultValue`
  maxLength?: number;
} & Omit<SelectProps<string>, 'options' | 'value' | 'create' | 'searchable' | 'searchPlaceholder'>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Chooses a name among the known ones. One that isn't there yet can be typed in the search.
export function NameSelect({ known, value, defaultValue = '', pick, maxLength = 64, ...rest }: Props) {
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const names = [...new Set([...known, current])].filter((name): name is string => !!name);
  names.sort((a, b) => a.localeCompare(b, i18n.language));
  const options = names.map((name) => ({ id: name, text: name }));
  return (
    <Select
      {...rest}
      value={current}
      pick={(name) => {
        setOwn(name);
        pick?.(name);
      }}
      searchable
      searchPlaceholder={i18n.t('Search or type a new one')}
      options={rest.required ? options : [{ id: '', text: '—' }, ...options]}
      create={(typed) =>
        typed.length > maxLength || names.some((name) => same(name, typed))
          ? undefined
          : { id: typed, text: i18n.t('Add “{{name}}”', { name: typed }), icon: <span aria-hidden="true">+</span> }
      }
    />
  );
}

// The same, also offering the usual materials, spelled as they already are in the inventory.
export function MaterialSelect({ known, ...rest }: Props) {
  const common = COMMON_MATERIALS.filter((name) => !known.some((other) => other && same(other, name)));
  return <NameSelect placeholder={i18n.t('Select a material')} {...rest} known={[...known, ...common]} />;
}
