import type { ReactNode } from 'react';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { Person } from './Avatar';
import { Button } from './Button';
import { DateTime } from './DateTime';
import { PrintFacts, shortTime } from './PrintFacts';
import { MenuItems, Popover } from './RowMenu';
import { Markdown } from '../richtext/Markdown';

// The parts a request in review and a print in the queue share, so both read the same:
// a line with the title, who asked and the actions; the picture and what it
// takes under it; then what the person wrote.

export type CardAction = {
  label: string;
  // What a screen reader says, as the label alone repeats on every card.
  name: string;
  // The label under ⋯, where it can say more.
  menuLabel?: string;
  run?: () => void;
  href?: string;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
};

// Buttons at the end of the first line, or all of them under ⋯ on a phone. Both are
// rendered and CSS hides one, so each action is read once.
export function CardActions({
  title,
  actions,
}: {
  title: string;
  actions: (CardAction | false | null | undefined | '')[];
}) {
  const given = actions.filter(Boolean) as CardAction[];
  if (!given.length) return null;
  return (
    <div className="card-actions">
      <div className="card-buttons" role="group" aria-label={i18n.t('Actions for {{name}}', { name: title })}>
        {given.map(({ label, name, run, href, primary, danger, disabled }) =>
          href ? (
            <a key={label} className="btn small" href={href} aria-label={name}>
              {label}
            </a>
          ) : (
            <Button
              key={label}
              size="small"
              variant={danger ? 'ghost' : 'default'}
              className={danger ? 'danger' : primary ? 'card-main-action' : undefined}
              aria-label={name}
              disabled={disabled}
              onClick={run}
            >
              {label}
            </Button>
          )
        )}
      </div>
      <span className="card-menu">
        <Popover label={i18n.t('More actions for {{name}}', { name: title })} content="⋯">
          {(close) => (
            <MenuItems
              actions={given.map(({ label, menuLabel, run, href, danger, disabled }) => ({
                label: menuLabel || label,
                run,
                href,
                danger,
                disabled,
              }))}
              close={close}
            />
          )}
        </Popover>
      </span>
    </div>
  );
}

export function CardHead({
  badge,
  title,
  owner,
  ownerId,
  actions,
}: {
  // The status, where the list mixes several.
  badge?: ReactNode;
  title: ReactNode;
  owner?: string | null;
  ownerId?: string | null;
  actions?: ReactNode;
}) {
  return (
    <div className="card-head">
      <div className="card-heading">
        <span className="card-name">
          {badge}
          {title}
        </span>
        {owner && (
          <span className="card-by">
            {i18n.t('by')} <Person name={owner} id={ownerId} />
          </span>
        )}
      </div>
      {actions}
    </div>
  );
}

export function CardText({
  file,
  version,
  date,
  estimate,
  material,
  grams,
  notes,
  children,
}: {
  file?: string;
  version?: number;
  date?: number | null;
  estimate?: string | null;
  material?: string | null;
  grams?: number | null;
  notes?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="card-text">
      <div className="card-details">
        <div className="card-origin">
          {file && <span className="request-model-name">{file}</span>}
          {version != null && (
            <span className="request-meta">
              <span>
                {i18n.t('Version')} {version}
              </span>
              {date && <DateTime value={date} />}
            </span>
          )}
        </div>
        {(estimate || material || grams != null) && (
          <PrintFacts
            facts={[
              { label: 'Estimated time', value: shortTime(estimate) },
              { label: 'Material', value: material },
              { label: 'Estimated filament', value: grams != null && `${formatNumber(grams, 2)} g` },
            ]}
          />
        )}
      </div>
      {notes && (
        <div className="card-comment">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 5h14v11H11l-5 4v-4H5z" />
          </svg>
          <span className="visually-hidden">{i18n.t('Comment')}: </span>
          <Markdown className="card-comment-text" text={notes} />
        </div>
      )}
      {children}
    </div>
  );
}
