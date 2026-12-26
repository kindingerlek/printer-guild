import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from 'react';
import { useTooltip } from './Tooltip';

// `hint` names one that only has an icon.
export type Segment<T extends string> = { id: T; label: ReactNode; hint?: string };

function SegmentButton({ hint, ...rest }: ComponentPropsWithoutRef<'button'> & { hint?: string }) {
  const { props, tooltip } = useTooltip(hint || null);
  return (
    <>
      <button type="button" {...rest} {...(hint && { ...props, 'aria-label': hint })} />
      {tooltip}
    </>
  );
}

// A choice between a few views, in columns of the same width. The highlight
// slides to the one selected. With `expanded`, the selected one also shows whether
// its details are open; pressing it again calls onChange, to open or close them.
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className = '',
  expanded,
}: {
  label: string;
  options: Segment<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  expanded?: boolean;
}) {
  const at = options.findIndex((option) => option.id === value);
  return (
    <div
      className={`seg segmented ${className}`.trim()}
      role="group"
      aria-label={label}
      style={{ '--segments': options.length, '--at': at } as CSSProperties}
    >
      {at >= 0 && <span className="segmented-thumb" aria-hidden="true" />}
      {options.map(({ id, label: text, hint }) => (
        <SegmentButton
          key={id}
          hint={hint}
          aria-pressed={id === value}
          aria-expanded={id === value ? expanded : undefined}
          onClick={() => onChange(id)}
        >
          {text}
          {id === value && expanded !== undefined && (
            <svg className="segmented-chevron" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 5.5l5 5 5-5" />
            </svg>
          )}
        </SegmentButton>
      ))}
    </div>
  );
}
