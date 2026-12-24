import { Children, isValidElement } from 'react';
import type { ReactNode } from 'react';
import { Avatar } from './Avatar';
import type { PersonOption } from './PersonPicker';
import { Select, type SelectOption, type SelectProps } from './Select';

type OptionProps = {
  value?: string;
  disabled?: boolean;
  children?: ReactNode;
  'data-person-id'?: string;
  'data-person-name'?: string;
};

const person = (id: string, name: string): SelectOption => ({ id, text: name, icon: <Avatar id={id} name={name} /> });

// What <option> elements say, as a native select would read them. One that can't be
// picked and has no value is only a placeholder.
export function readOptions(children: ReactNode): { options: SelectOption[]; placeholder?: string } {
  let placeholder: string | undefined;
  const options: SelectOption[] = [];
  for (const child of Children.toArray(children)) {
    if (!isValidElement<OptionProps>(child)) continue;
    const { value, disabled, children: content, ...data } = child.props;
    const text = Children.toArray(content).join('');
    const id = value ?? text;
    const name = data['data-person-name'];
    if (!id && disabled) placeholder = text;
    else options.push({ ...(name ? person(data['data-person-id'] || '', name) : {}), id, text, disabled });
  }
  return { options, placeholder };
}

type Common = Omit<SelectProps<string>, 'options' | 'children' | 'bare'>;

// A Select of people, with their photos. Give it `people`. Screens from before it
// still pass <option> elements, `onChange` and `aria-label`.
export function PersonSelect({
  people,
  children,
  onChange,
  pick,
  label,
  'aria-label': ariaLabel,
  ...props
}: Common & {
  people?: PersonOption[];
  children?: ReactNode;
  onChange?: (event: { target: { value: string } }) => void;
  'aria-label'?: string;
}) {
  const old = people ? undefined : readOptions(children);
  const options = old ? old.options : people!.map((entry) => person(entry.id, entry.username));
  // With <option> elements and no value, the first one is chosen, as in a native select.
  const first = old && old.placeholder === undefined ? options.find((option) => !option.disabled)?.id : undefined;
  return (
    <Select
      placeholder={old?.placeholder}
      {...props}
      label={label ?? ariaLabel}
      options={options}
      defaultValue={props.defaultValue ?? first}
      pick={(value) => {
        pick?.(value);
        onChange?.({ target: { value } });
      }}
    />
  );
}
