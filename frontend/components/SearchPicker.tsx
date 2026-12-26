import type { ReactNode } from 'react';
import { Select } from './Select';

export { search } from './search';

export type PickerOption = { id: string; text: string; group?: string; content: ReactNode };

// A Select whose button shows anything, such as several people. It always has a search field.
export function SearchPicker({
  className = 'person-picker',
  value = '',
  children,
  ...rest
}: {
  label: string;
  options: PickerOption[];
  placeholder: string; // of the search field
  none: string; // shown when nothing matches
  className?: string;
  menuClass?: string;
  value?: string;
  pick: (id: string) => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const { placeholder, ...props } = rest;
  return (
    <Select {...props} bare searchable searchPlaceholder={placeholder} className={className} value={value}>
      {children}
    </Select>
  );
}
