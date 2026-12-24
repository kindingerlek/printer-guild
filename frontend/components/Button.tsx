import type { ComponentProps } from 'react';

type ButtonProps = ComponentProps<'button'> & {
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'default' | 'small';
};

export function Button({
  variant = 'default',
  size = 'default',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const classes = ['btn', variant !== 'default' && variant, size === 'small' && 'small', className]
    .filter(Boolean)
    .join(' ');
  return <button {...props} type={type} className={classes} />;
}
