import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { askConfirm } from '../components/askConfirm';
import { Person } from '../components/Avatar';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import type { PersonOption } from '../components/PersonPicker';
import { formatMoney } from '../currency';
import i18n from '../i18n';
import { PurchaseBuyers } from './Purchase';
import { accessHelp } from './SpoolAccess';
import type { InventorySpool } from './SpoolDialog';
import { useInlineFields } from './useInlineFields';

export type PricePreview = { prints: number; people: number; cents: number; shares: number; endsShares: boolean };

// What someone has to know before a new price is saved, or null if it changes nothing else.
export function priceWarning(p: PricePreview): string | null {
  const parts = [
    p.prints > 0 &&
      i18n.t('This changes the cost of {{count}} print(s) already charged, for {{people}} person(s).', {
        count: p.prints,
        people: p.people,
      }),
    p.prints > 0 &&
      p.cents !== 0 &&
      i18n.t(p.cents > 0 ? 'Together they will owe {{amount}} more.' : 'Together they get {{amount}} back.', {
        amount: formatMoney(Math.abs(p.cents)),
      }),
    p.prints > 0 &&
      i18n.t('The original charges stay, and the difference is added to each statement as a price adjustment.'),
    p.endsShares
      ? i18n.t('A free spool has no shares, so the shares of its owners end. This can’t be undone.')
      : p.shares > 1 && i18n.t('What each owner paid changes in the same proportion.'),
  ].filter(Boolean);
  return parts.length ? parts.join('\n\n') : null;
}

// Who bought a spool, what it cost and who can see it, with what this person may change.
export function SpoolFacts({
  spool,
  buyers,
  saved,
  repriced,
  children,
}: {
  spool: InventorySpool;
  buyers?: PersonOption[]; // only for those who may change the buyer
  saved: (spool: InventorySpool) => void;
  repriced?: () => void;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = '/api/spoolman/spools/' + spool.id;
  const { editable } = useInlineFields({ price: String(spool.price ?? '') }, async (_key, price) => {
    const { preview } = await api<{ preview: PricePreview }>(path, 'PATCH', { price, preview: true });
    const message = priceWarning(preview);
    if (
      message &&
      !(await askConfirm({
        title: i18n.t('Change the price of this spool?'),
        message,
        action: i18n.t('Change price'),
        danger: preview.endsShares,
      }))
    )
      return;
    saved(await api<InventorySpool>(path, 'PATCH', { price, expected: preview }));
    repriced?.();
  });
  async function show(hidden: boolean) {
    const ok = await askConfirm({
      title: i18n.t(hidden ? 'Make this spool private?' : 'Make this spool public?'),
      message: i18n.t(accessHelp[hidden ? 'private' : 'public']),
      action: i18n.t(hidden ? 'Make private' : 'Make public'),
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      saved(await api<InventorySpool>(path, 'PATCH', { private: hidden }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const price =
    spool.price === 0
      ? i18n.t('Free to use')
      : spool.price != null
        ? formatMoney(Math.round(spool.price * 100))
        : i18n.t('Not recorded');
  return (
    <div className="purchase-summary">
      {buyers ? (
        <PurchaseBuyers spool={spool} buyers={buyers} saved={saved} />
      ) : (
        <div>
          <span>{i18n.t('Who bought it')}</span>
          <strong>
            {spool.buyers?.length
              ? spool.buyers.map((b) => <Person key={b.id || b.username} id={b.id} name={b.username} />)
              : i18n.t('Not recorded')}
          </strong>
        </div>
      )}
      {(spool.price != null || spool.may?.price || buyers) && (
        <div>
          <span>{i18n.t('Amount paid')}</span>
          {spool.may?.price ? (
            editable('price', 'Amount paid', price, 'number', { required: true })
          ) : (
            <strong>{price}</strong>
          )}
        </div>
      )}
      {children}
      <div>
        <span>{i18n.t('Who can see it')}</span>
        <strong className="spool-visibility">
          <Badge tone={spool.private ? 'neutral' : 'info'}>{i18n.t(spool.private ? 'Private' : 'Public')}</Badge>
          {spool.may?.visibility && (
            <Button size="small" disabled={busy} onClick={() => void show(!spool.private)}>
              {i18n.t(spool.private ? 'Make public' : 'Make private')}
            </Button>
          )}
        </strong>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}
