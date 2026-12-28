import { useEffect, useState } from 'react';
import { api } from '../api';
import { Person } from '../components/Avatar';
import { askConfirm } from '../components/askConfirm';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { Panel } from '../components/Panel';
import i18n from '../i18n';
import { formatNumber } from '../number';
import type { User } from '../types';
import { noNames, useNames } from './names';
import type { Names } from './names';
import { OwnershipTransferDialog } from './OwnershipTransferDialog';
import type { Asset } from './OwnershipTransferDialog';
import { FullDate } from './StatementEntries';
import { money } from './types';

export type Party = { id: string; username: string; weight?: string; mg?: number; percent?: number };
export type Mode = 'paid' | 'pending' | 'installments' | 'gift' | 'transfer';
export type Movement = Omit<Asset, 'owners'> & {
  id: string;
  effective: string;
  created: number;
  mode: Mode;
  actor?: string;
  seller?: string;
  buyer?: string;
  actorName: string;
  sellerName: string;
  buyerName: string;
  quantity: number;
  cents: number;
  snapshot: Party[];
  installments: { number: number; due: string; cents: number; paidAt: number | null; entry: string | null }[];
};
// Recorded by the new owner, and waiting for the current one.
type Proposal = {
  id: string;
  created: number;
  label: string;
  kind: 'printer' | 'spool';
  asset: string;
  quantity: number;
  effective: string;
  mode: Mode;
  cents: number;
  count: number;
  seller: string;
  sellerName: string;
  buyer: string;
  buyerName: string;
};
// Recorded by someone for themself, and waiting for everyone whose reserve gets smaller.
type Contribution = {
  id: string;
  created: number;
  asset: string;
  actor: string;
  actorName: string;
  missing: string[];
  balances: { id: string; name: string; before: number; after: number; cents: number }[];
};
type Answer = 'accept' | 'refuse' | 'withdraw';
type Report = {
  today: string;
  proposals: Proposal[];
  contributions: Contribution[];
  events: Movement[];
  history: { printer: string; revision: number; actor?: string; actorName: string; created: number; owners: Party[] }[];
};
type Printer = { id: string; name: string; owners: Party[]; revision: number };
type Props = {
  me: string;
  printers: boolean; // whose ownership this person manages
  spools: boolean;
  canPay: boolean;
  users: User[];
  revision: number;
  reload: () => void;
  // The page's main action opens the form.
  creating: boolean;
  close: () => void;
};
export const modeNames: Record<Mode, string> = {
  pending: 'Sale · unpaid',
  paid: 'Sale · paid in full',
  installments: 'Sale · monthly installments',
  gift: 'Donation',
  transfer: 'Free transfer',
};
export const percent = (value: number) => formatNumber(value, 5) + '%';
export function shares(owners: Party[]) {
  const sum = owners.reduce((acc, p) => acc + Number(p.weight || 0), 0);
  return owners.map((p, i) => (
    <span key={p.id}>
      {i > 0 && ' / '}
      {p.username} ·{' '}
      {p.mg != null ? formatNumber(p.mg / 1000) + ' g' : percent(p.percent ?? (100 * Number(p.weight)) / sum)}
    </span>
  ));
}
export function AssetTransfers({
  me,
  printers: managesPrinters,
  spools: managesSpools,
  canPay,
  users,
  revision,
  reload,
  creating,
  close,
}: Props) {
  const [report, setReport] = useState<Report>();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [printerNames, setPrinterNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      const data = await api<Report>('/api/asset-transfers');
      const list: Asset[] = [];
      const printers =
        managesPrinters || data.history.length ? (await api<{ assets: Printer[] }>('/api/printer-assets')).assets : [];
      if (managesPrinters)
        for (const p of printers)
          if (p.owners.length)
            list.push({
              kind: 'printer',
              asset: p.id,
              label: p.name,
              revision: p.revision,
              owners: p.owners,
            });
      if (managesSpools) {
        const spools = await api<{
          reserves: { spool: number; owner: string; ownerName: string; remaining: number }[];
        }>('/api/spool-accounts');
        for (const r of spools.reserves) {
          const asset = String(r.spool);
          let entry = list.find((a) => a.kind === 'spool' && a.asset === asset);
          if (!entry) {
            entry = {
              kind: 'spool',
              asset,
              label: '#' + asset,
              revision: data.events.find((e) => e.kind === 'spool' && e.asset === asset)?.revision || 0,
              owners: [],
            };
            list.push(entry);
          }
          if (r.remaining) entry.owners.push({ id: r.owner, username: r.ownerName, mg: r.remaining });
        }
      }
      if (active) {
        setReport(data);
        setPrinterNames(Object.fromEntries(printers.map((p) => [p.id, p.name])));
        setAssets(list.filter((a) => a.owners.length));
        setBusy(false);
      }
    }
    load().catch((e) => {
      if (active) {
        setMessage(e.message);
        setBusy(false);
      }
    });
    return () => {
      active = false;
    };
  }, [managesPrinters, managesSpools, revision]);
  const names = useNames({
    spools:
      !!report?.contributions.length ||
      [...(report?.events || []), ...(report?.proposals || []), ...assets].some((item) => item.kind === 'spool'),
  });
  async function save(data: object) {
    await api('/api/asset-transfers', 'POST', data);
    setMessage(
      i18n.t(
        'buyer' in data && data.buyer === me ? 'Sent to the current owner, who has to accept it' : 'Entry recorded'
      )
    );
    reload();
  }
  async function answer(id: string, action: Answer, contribution = false) {
    if (busy) return;
    if (
      action === 'accept' &&
      !(await askConfirm({
        title: i18n.t(contribution ? 'Accept this contribution?' : 'Accept this transfer?'),
        message: i18n.t(
          contribution
            ? 'Your reserve gets smaller once every affected owner accepts. To undo it later, record a transfer.'
            : 'The ownership changes at once. To undo it, record another transfer.'
        ),
        action: i18n.t(contribution ? 'Accept contribution' : 'Accept transfer'),
      }))
    )
      return;
    setBusy(true);
    setMessage('');
    try {
      await api('/api/asset-transfers', 'POST', { action, id });
      setMessage(
        i18n.t(
          (contribution
            ? { accept: 'Contribution accepted', refuse: 'Contribution refused', withdraw: 'Contribution withdrawn' }
            : { accept: 'Transfer accepted', refuse: 'Transfer refused', withdraw: 'Transfer withdrawn' })[action]
        )
      );
      reload();
    } catch (e) {
      setBusy(false);
      setMessage((e as Error).message);
    }
  }
  async function pay(id: string, number: number) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await save({ action: 'pay', id, number });
    } catch (e) {
      setBusy(false);
      setMessage((e as Error).message);
    }
  }
  return (
    <Panel className="finance-statement">
      <Panel.Title>{i18n.t('Ownership transfers')}</Panel.Title>
      <p className="finance-caption">
        {i18n.t(
          'Global settlement includes all unpaid installments, even future ones. Record each payment here only once.'
        )}
      </p>
      {message && <p role="status">{message}</p>}
      {report && creating && (
        <OwnershipTransferDialog
          me={me}
          assets={assets.map((a) => (a.kind === 'spool' ? { ...a, label: names.spool(a.asset) } : a))}
          canPay={canPay}
          users={users}
          today={report.today}
          close={close}
          save={save}
        />
      )}
      {!!report?.proposals.length && (
        <section aria-label={i18n.t('Waiting for the current owner')}>
          <h4>{i18n.t('Waiting for the current owner')}</h4>
          {report.proposals.map((p) => (
            <ProposalRow key={p.id} proposal={p} me={me} names={names} busy={busy} answer={answer} />
          ))}
        </section>
      )}
      {!!report?.contributions.length && (
        <section aria-label={i18n.t('Contributions waiting for the owners')}>
          <h4>{i18n.t('Contributions waiting for the owners')}</h4>
          {report.contributions.map((c) => (
            <ContributionRow
              key={c.id}
              contribution={c}
              me={me}
              names={names}
              busy={busy}
              answer={(id, action) => answer(id, action, true)}
            />
          ))}
        </section>
      )}
      {report && !report.events.length && !report.proposals.length && !report.contributions.length && (
        <p className="finance-empty">{i18n.t('No transfers recorded.')}</p>
      )}
      {!!report?.events.length && (
        <div className="asset-movements">
          {report.events.map((e) => (
            <TransferDetails key={e.id} movement={e} names={names} busy={busy} pay={canPay ? pay : undefined} />
          ))}
        </div>
      )}
      {!!report?.history.length && (
        <details className="asset-history">
          <summary>{i18n.t('Printer ownership history')}</summary>
          {report.history.map((h) => (
            <div className="finance-review-row asset-history-row" key={h.printer + ':' + h.revision}>
              <div>
                {printerNames[h.printer] || i18n.t('Removed printer')} · v{h.revision} · <FullDate value={h.created} />{' '}
                · {h.actorName}
                <p>{shares(h.owners)}</p>
                {!printerNames[h.printer] && <small className="finance-entry-id">{h.printer}</small>}
              </div>
            </div>
          ))}
        </details>
      )}
    </Panel>
  );
}

export function ProposalRow({ proposal: p, me, names = noNames, busy, answer }: RowProps & { proposal: Proposal }) {
  const asset = p.kind === 'printer' ? `${i18n.t('Printer')} ${p.label}` : names.spool(p.asset);
  return (
    <div className="finance-review-row">
      <div>
        <strong>{asset}</strong> · {i18n.t(modeNames[p.mode])}
        {p.cents > 0 && ` · ${money(p.cents)}`}
        {p.count > 1 && ` · ${p.count}×`}
        <p>
          <Person name={p.sellerName} id={p.seller} /> → <Person name={p.buyerName} id={p.buyer} /> ·{' '}
          {p.kind === 'printer'
            ? percent(p.quantity / 100) + ' ' + i18n.t('of the previous owner’s stake')
            : formatNumber(p.quantity / 1000) + ' g'}{' '}
          · <DateTime value={p.effective} />
        </p>
      </div>
      <Answers id={p.id} asked={p.seller === me} mine={p.buyer === me} busy={busy} answer={answer} />
    </div>
  );
}

type RowProps = { me: string; names?: Names; busy: boolean; answer: (id: string, action: Answer) => void };

export function ContributionRow({
  contribution: c,
  me,
  names = noNames,
  busy,
  answer,
}: RowProps & { contribution: Contribution }) {
  const cents = c.balances.reduce((sum, b) => sum + b.cents, 0);
  return (
    <div className="finance-review-row">
      <div>
        <strong>{names.spool(c.asset)}</strong> · {i18n.t('Contribution')} · {money(cents)}
        <p>
          <Person name={c.actorName} id={c.actor} /> · <DateTime value={c.created} />
        </p>
        {c.balances.map((b) => (
          <p key={b.id}>
            {b.name}: {formatNumber(b.before / 1000)} g → {formatNumber(b.after / 1000)} g
          </p>
        ))}
      </div>
      <Answers id={c.id} asked={c.missing.includes(me)} mine={c.actor === me} busy={busy} answer={answer} />
    </div>
  );
}

function Answers({
  id,
  asked,
  mine,
  busy,
  answer,
}: Pick<RowProps, 'busy' | 'answer'> & { id: string; asked: boolean; mine: boolean }) {
  if (asked)
    return (
      <div className="finance-review-actions">
        <Button size="small" disabled={busy} onClick={() => answer(id, 'refuse')}>
          {i18n.t('Refuse')}
        </Button>
        <Button size="small" variant="primary" disabled={busy} onClick={() => answer(id, 'accept')}>
          {i18n.t('Accept')}
        </Button>
      </div>
    );
  if (mine)
    return (
      <Button size="small" disabled={busy} onClick={() => answer(id, 'withdraw')}>
        {i18n.t('Withdraw')}
      </Button>
    );
  return <Badge tone="warn">{i18n.t('Pending')}</Badge>;
}

export function TransferDetails({
  movement: e,
  names = noNames,
  busy = false,
  pay,
  embedded = false,
}: {
  movement: Movement;
  names?: Names;
  busy?: boolean;
  pay?: (id: string, number: number) => void;
  embedded?: boolean;
}) {
  return (
    <article className={embedded ? 'asset-movement embedded' : 'asset-movement'}>
      <header className="asset-movement-head">
        <div>
          <h4>{i18n.t(modeNames[e.mode])}</h4>
          <p className="asset-movement-asset">
            {e.kind === 'printer' ? `${i18n.t('Printer')} ${e.label}` : names.spool(e.asset)} ·{' '}
            <DateTime value={e.effective} />
          </p>
        </div>
        <strong className="asset-movement-amount">{money(e.cents)}</strong>
      </header>
      <p className="asset-movement-parties">
        <strong>
          <Person name={e.sellerName} id={e.seller} />
        </strong>{' '}
        →{' '}
        <strong>
          <Person name={e.buyerName} id={e.buyer} />
        </strong>
        <span>
          {e.kind === 'printer'
            ? percent(e.quantity / 100) + ' ' + i18n.t('of the previous owner’s stake')
            : formatNumber(e.quantity / 1000) + ' g'}
        </span>
      </p>
      <p className="asset-movement-after">
        {i18n.t('After transfer')} · {shares(e.snapshot)}
      </p>
      <small>
        {e.actorName} · <FullDate value={e.created} />
      </small>
      {!!e.installments.length && (
        <details open={embedded}>
          <summary>
            {i18n.t('Outstanding')} · {money(e.installments.reduce((sum, i) => sum + (i.paidAt ? 0 : i.cents), 0))}
          </summary>
          <div className="table-wrap asset-installments-wrap">
            <table className="table asset-installments">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{i18n.t('Due')}</th>
                  <th className="num">{i18n.t('Amount')}</th>
                  <th>{i18n.t('Status')}</th>
                  <th className="num">
                    <span className="visually-hidden">{i18n.t('Actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {e.installments.map((i) => (
                  <tr key={i.number} className={i.paidAt ? 'paid' : undefined}>
                    <td>#{i.number}</td>
                    <td>
                      <DateTime value={i.due} />
                    </td>
                    <td className="num">{money(i.cents)}</td>
                    <td>
                      {i.paidAt ? (
                        <>
                          <Badge tone="ok">{i18n.t('Paid')}</Badge>
                          <small className="finance-entry-id">
                            <DateTime value={i.paidAt} /> · {i.entry}
                          </small>
                        </>
                      ) : (
                        <Badge tone="warn">{i18n.t('Pending')}</Badge>
                      )}
                    </td>
                    <td className="num">
                      {!i.paidAt && pay && (
                        <Button size="small" disabled={busy} onClick={() => pay(e.id, i.number)}>
                          {i18n.t('Record payment')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </article>
  );
}
