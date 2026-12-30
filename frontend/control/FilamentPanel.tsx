import type { ReactNode } from 'react';
import i18n from '../i18n';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Hint } from '../components/Tooltip';
import { formatDate, formatFullDate } from '../dates';
import type { ControlPrinter, Slot, Spool } from './types';
import { formatNumber } from '../number';

// What is in a slot: the registered spool, or else what the printer reports.
export function SlotCard({
  slot,
  roll,
  name,
  link,
  children,
}: {
  slot: Slot;
  roll?: Spool;
  name?: string; // which slot it is, above everything else
  link?: string;
  children?: ReactNode;
}) {
  const color = roll?.color || slot.color;
  const title = roll?.spoolmanId
    ? `Spoolman #${roll.spoolmanId} · ${roll.stale ? i18n.t('Balance out of date') : i18n.t('Up to date')} · ${roll.spoolmanUpdatedAt ? formatFullDate(roll.spoolmanUpdatedAt) : '—'}`
    : roll
      ? i18n.t('{{remaining}} g of {{capacity}} g left (estimated from {{used}} g printed since {{date}}{{current}})', {
          remaining: formatNumber(roll.remainingGrams),
          capacity: formatNumber(roll.capacityGrams),
          used: Math.round(roll.usedGrams),
          date: formatDate(roll.baseAt),
          current: Math.round(roll.liveGrams)
            ? i18n.t(', including {{used}} g from the print running now', {
                used: Math.round(roll.liveGrams),
              })
            : '',
        })
      : undefined;
  return (
    <div
      data-link={link}
      className={`spool${slot.ready ? '' : ' empty'}${roll?.percent != null && roll.percent < 15 ? ' low' : ''}`}
    >
      {name && <span className="spool-name">{name}</span>}
      <Hint className="spool-what" text={title || ''}>
        <span className="spool-reel">
          <span className="spool-color" style={color ? { background: `rgb(${color.join(',')})` } : undefined} />
        </span>
        <span className="spool-type">
          {!slot.ready
            ? i18n.t('Empty')
            : roll?.material || slot.type || (slot.single ? i18n.t('Spool') : i18n.t('Unknown'))}
        </span>
      </Hint>
      {roll?.private && <Badge>{i18n.t('Private')}</Badge>}
      <span className="spool-meta">
        {roll?.spoolmanId
          ? `Spoolman #${roll.spoolmanId} · ${roll.spoolmanMissing || roll.spoolmanArchived ? i18n.t('Unavailable') : roll.stale ? i18n.t('Out of date') : formatDate(roll.spoolmanUpdatedAt)}`
          : slot.single
            ? roll?.brand || i18n.t('Single extruder')
            : [!name && i18n.t('Slot {{number}}', { number: slot.index + 1 }), roll?.brand].filter(Boolean).join(' · ')}
      </span>
      {roll && (
        <div className="spool-bar">
          <div style={{ width: `${Math.max(0, Math.min(100, roll.percent ?? 0))}%` }} />
        </div>
      )}
      <span className="spool-left">
        {roll?.spoolmanId && (roll.remainingGrams == null || roll.percent == null)
          ? `${formatNumber(roll.remainingGrams)} g`
          : roll
            ? i18n.t('{{remaining}} g left · {{percent}}%', {
                remaining: formatNumber(roll.remainingGrams),
                percent: roll.percent,
              })
            : slot.ready
              ? i18n.t('Roll not set')
              : ''}
      </span>
      {children}
    </div>
  );
}

export function FilamentPanel({
  printer,
  spools,
  readOnly,
  refresh,
}: {
  printer: ControlPrinter;
  spools: Spool[];
  readOnly: boolean;
  refresh: () => void;
}) {
  const slots: Slot[] = printer.slots?.length
    ? printer.slots
    : [{ index: 0, color: null, type: '', ready: true, single: true }];
  return (
    <section className="panel ctl-filament" aria-labelledby="ctl-fil-h">
      <div className="panel-head">
        <h3 id="ctl-fil-h">{i18n.t('Filament')}</h3>
        {printer.slots && !readOnly && (
          <Button size="small" variant="ghost" id="ctl-slots-refresh" disabled={!printer.online} onClick={refresh}>
            {i18n.t('Refresh')}
          </Button>
        )}
      </div>
      <div id="ctl-slots">
        {slots.map((slot) => {
          const roll = spools.find((spool) => spool.printerId === printer.id && spool.slot === slot.index);
          return (
            <SlotCard
              key={slot.index}
              slot={slot}
              roll={roll}
              link={roll && `#control/${encodeURIComponent(printer.id)}/spool/${roll.id}`}
            >
              <div className="spool-actions">
                {slot.ready && !readOnly && (
                  <>
                    <Button size="small" onClick={() => window.ControlBridge.openRoll('new', printer, slot, roll)}>
                      {i18n.t('New roll')}
                    </Button>
                    {roll && (
                      <Button
                        size="small"
                        variant="ghost"
                        onClick={() => window.ControlBridge.openRoll('adjust', printer, slot, roll)}
                      >
                        {i18n.t('Adjust')}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </SlotCard>
          );
        })}
      </div>
    </section>
  );
}
