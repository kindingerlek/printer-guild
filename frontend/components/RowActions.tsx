import type { ReactNode } from 'react';
import { Button } from './Button';
import { MenuItems, Popover } from './RowMenu';
import type { MenuAction } from './RowMenu';
import { IconButton, useTooltip } from './Tooltip';

// `danger` is for deleting: wherever it is given, it goes last in the menu.
// `hint` says why an action is disabled.
export type RowAction = Omit<MenuAction, 'className'>;
// `name` is what a screen reader says when the text alone, such as "Edit", repeats in every row.
export type MainAction = RowAction & { primary?: boolean; name?: string };
// `icon` is what goes inside a 24×24 <svg>, such as a <path>.
export type IconAction = RowAction & { icon: ReactNode };

type Maybe<T> = T | false | null | undefined;

export type RowActionsProps = {
  // Names the ⋯ button, such as "More actions for benchy".
  label: string;
  main?: Maybe<MainAction>;
  secondary?: Maybe<IconAction>[];
  more?: Maybe<RowAction>[];
  // Secondary actions go in the menu, whatever the width.
  tight?: boolean;
};

const given = <T,>(list: Maybe<T>[]) => list.filter(Boolean) as T[];

function Main({ action }: { action: MainAction }) {
  const { label, name, run, href, disabled, hint, primary } = action;
  const { props, tooltip } = useTooltip(disabled && hint ? hint : null);
  if (href && !disabled)
    return (
      <a className={`btn small${primary ? ' primary' : ''}`} href={href} aria-label={name} onClick={run}>
        {label}
      </a>
    );
  return (
    <>
      <Button
        {...props}
        size="small"
        variant={primary ? 'primary' : 'default'}
        aria-label={name}
        aria-disabled={disabled || undefined}
        onClick={() => !disabled && run?.()}
      >
        {label}
      </Button>
      {tooltip}
    </>
  );
}

function IconLink({ action }: { action: IconAction }) {
  const { props, tooltip } = useTooltip(action.label);
  return (
    <>
      <a {...props} className="btn small ghost job-icon-button" href={action.href} aria-label={action.label}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {action.icon}
        </svg>
      </a>
      {tooltip}
    </>
  );
}

// The actions of a row: the main one with text, up to two as icons, the rest
// under ⋯. Where space is short, the icons move into the menu. Both places are
// rendered and CSS hides one, so each action is read once.
export function RowActions({ label, main, secondary = [], more = [], tight = false }: RowActionsProps) {
  const icons = given<IconAction>(secondary);
  const shown = tight ? [] : icons.filter((action) => !action.danger).slice(0, 2);
  const rest: RowAction[] = [...icons.filter((action) => !shown.includes(action)), ...given<RowAction>(more)];
  if (main && main.danger) rest.push(main);
  const always = rest.filter((action) => !action.danger);
  const last = rest.filter((action) => action.danger);
  const menu: MenuAction[] = [
    ...shown.map((action) => ({ ...action, className: 'action-collapsed' })),
    ...always,
    ...last,
  ];
  return (
    <div className="action-set">
      {main && !main.danger && <Main action={main} />}
      {!!shown.length && (
        <span className="action-secondary">
          {shown.map((action) =>
            action.href && !action.disabled ? (
              <IconLink key={action.label} action={action} />
            ) : (
              <IconButton
                key={action.label}
                label={action.label}
                hint={action.disabled && action.hint ? `${action.label}: ${action.hint}` : action.label}
                aria-disabled={action.disabled || undefined}
                onClick={() => !action.disabled && action.run?.()}
              >
                {action.icon}
              </IconButton>
            )
          )}
        </span>
      )}
      {/* The slot stays when there is no menu, so ⋯ lines up down the list. */}
      <span className={`action-more${rest.length ? '' : ' narrow-only'}`}>
        {!!menu.length && (
          <Popover label={label} content="⋯">
            {(close) => <MenuItems actions={menu} close={close} />}
          </Popover>
        )}
      </span>
    </div>
  );
}
