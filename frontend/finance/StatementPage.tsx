import { useEffect, useState } from 'react';
import { api } from '../api';
import { Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { checkFields, Field } from '../components/Field';
import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { PersonSelect } from '../components/PersonSelect';
import { MenuItems, Popover } from '../components/RowMenu';
import { SectionTabs } from '../components/SettingsTabs';
import { useCurrency } from '../currency';
import i18n from '../i18n';
import { can } from '../permissions';
import type { User } from '../types';
import { AssetTransfers } from './AssetTransfers';
import { ExpenseDialog } from './ExpenseDialog';
import { Ledger } from './Ledger';
import { PaymentDialog } from './PaymentDialog';
import type { Payment } from './PaymentDialog';
import { PrinterAssets } from './PrinterAssets';
import { requestDone, requestId } from './requestId';
import type { Reversal } from './ReversalDialog';
import { StatementAmount } from './StatementAmount';
import type { Debts, MissingParty } from './types';
import { money } from './types';

const sections = [
  ['detail', 'My statement'],
  ['general', 'General statement'],
  ['assets', 'Printer assets'],
  ['transfers', 'Ownership transfers'],
] as const;
type Section = (typeof sections)[number][0];
const isSection = (value: string): value is Section => sections.some(([id]) => id === value);
const sectionFromHash = (): Section => {
  const section = (typeof location === 'undefined' ? '' : location.hash.slice(1).split('/')[1]) || '';
  return isSection(section) ? section : 'detail';
};
type Action = 'expense' | 'payment' | 'transfer';

// A record that doesn't say who paid or received. Until someone does, it's left out of the settlement.
function MissingPartyForm({ entry, partners, saved }: { entry: MissingParty; partners: User[]; saved: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="finance-party-row"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const found = checkFields(form, ['memberId']);
        setError(found.memberId || '');
        if (busy || found.memberId) return;
        setBusy(true);
        try {
          const memberId = String(new FormData(form).get('memberId') || '');
          await api('/api/debt-parties', 'POST', { kind: entry.kind, id: entry.id, memberId });
          saved();
        } catch (e) {
          setError((e as Error).message);
          setBusy(false);
        }
      }}
    >
      <p>
        {entry.description} · {money(entry.cents)}
      </p>
      <Field label={i18n.t(entry.kind === 'expense' ? 'Paid by' : 'Paid to')} error={error}>
        <PersonSelect
          name="memberId"
          required
          placeholder={i18n.t('Select a member')}
          people={partners.filter((u) => entry.kind !== 'payment' || u.id !== entry.payerId)}
        />
      </Field>
      <Button type="submit" size="small" disabled={busy}>
        {i18n.t('Save')}
      </Button>
    </form>
  );
}

export function StatementPage() {
  useCurrency();
  const [tab, setTab] = useState<Section>(sectionFromHash);
  const [user, setUser] = useState<User | null>(null),
    [users, setUsers] = useState<User[]>([]),
    [balance, setBalance] = useState<number | null>(null);
  const [debts, setDebts] = useState<Debts | null>(null),
    [missing, setMissing] = useState<MissingParty[]>([]);
  const [action, setAction] = useState<Action | null>(null),
    [revision, setRevision] = useState(0),
    [message, setMessage] = useState('');
  const reload = () => setRevision((value) => value + 1);
  useEffect(() => {
    const route = () => setTab(sectionFromHash());
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);
  useEffect(() => {
    let active = true;
    api<{ user: User }>('/api/auth/me')
      .then(({ user: current }) => {
        if (!active) return;
        setUser(current);
        if (can(current, 'costs:view', 'all'))
          void api<User[]>('/api/members')
            .then((list) => {
              if (active) {
                setUsers(list);
              }
            })
            .catch((error: Error) => {
              if (active) setMessage(error.message);
            });
      })
      .catch((error: Error) => {
        if (active) setMessage(error.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (user && tab === 'general' && !can(user, 'costs:view', 'all')) {
      setTab('detail');
      if (typeof history !== 'undefined') history.replaceState(null, '', '#statement/detail');
    }
  }, [tab, user]);
  useEffect(() => {
    let active = true;
    Promise.all([api<{ cents: number }>('/api/balance'), api<Debts>('/api/debts')])
      .then(([b, d]) => {
        if (active) {
          setBalance(b.cents);
          setDebts(d);
        }
      })
      .catch((error: Error) => {
        if (active) setMessage(error.message);
      });
    if (can(user, 'costs:payments'))
      void api<MissingParty[]>('/api/debt-parties')
        .then((result) => {
          if (active) setMissing(result);
        })
        .catch((error: Error) => {
          if (active) setMessage(error.message);
        });
    return () => {
      active = false;
    };
  }, [revision, user]);
  const partners = users.filter((u) => u.partner);
  const canExpense = can(user, 'costs:expenses'),
    canPay = can(user, 'costs:payments'),
    canPrinters = can(user, 'costs:printers'),
    canSpools = can(user, 'costs:spools'),
    canAssets = canPrinters || canSpools,
    seesAll = can(user, 'costs:view', 'all');
  // Throws what went wrong, for the dialog to show.
  async function record(values: Payment | Reversal) {
    await api('/api/financial-entries', 'POST', { ...values, requestId: requestId(values.kind, values) });
    requestDone(values.kind);
    recorded();
  }
  function recorded() {
    setMessage(i18n.t('Entry recorded'));
    reload();
  }
  function start(next: Action) {
    setMessage('');
    setAction(next);
  }
  const entries = [
    canExpense && { label: i18n.t('Shared expense'), run: () => start('expense') },
    canPay && { label: i18n.t('Payment'), run: () => start('payment') },
  ].filter((entry) => !!entry);
  const transferring = tab === 'transfers' && canAssets;
  const primary = transferring ? '' : ' primary';
  return (
    <>
      <PageHeader
        title={i18n.t('Statement')}
        description={i18n.t('Track shared costs, payments and account activity.')}
        actions={
          (transferring || !!entries.length) && (
            <>
              {entries.length > 1 ? (
                <Popover label={i18n.t('Add entry')} content={`+ ${i18n.t('Add entry')}`} className={`btn${primary}`}>
                  {(close) => <MenuItems actions={entries} close={close} />}
                </Popover>
              ) : (
                entries.map((entry) => (
                  <Button key={entry.label} variant={transferring ? 'default' : 'primary'} onClick={entry.run}>
                    + {entry.label}
                  </Button>
                ))
              )}
              {transferring && (
                <Button variant="primary" onClick={() => start('transfer')}>
                  {i18n.t('New ownership transfer')}
                </Button>
              )}
            </>
          )
        }
        tabs={
          <SectionTabs
            current={tab}
            tabs={sections.filter(([id]) => id !== 'general' || seesAll)}
            label="Statement sections"
            hrefFor={(id) => `#statement/${id}`}
          />
        }
      />
      {message && (
        <p role="status" className="finance-caption">
          {message}
        </p>
      )}
      {canExpense && action === 'expense' && (
        <ExpenseDialog
          close={() => setAction(null)}
          registered={() => {
            setAction(null);
            recorded();
          }}
        />
      )}
      {canPay && action === 'payment' && (
        <PaymentDialog users={partners} close={() => setAction(null)} submit={record} />
      )}
      {tab === 'transfers' ? (
        user && (
          <AssetTransfers
            me={user.id}
            printers={canPrinters}
            spools={canSpools}
            canPay={canPay}
            users={partners}
            revision={revision}
            reload={reload}
            creating={canAssets && action === 'transfer'}
            close={() => setAction(null)}
          />
        )
      ) : tab === 'assets' ? (
        user && (
          <PrinterAssets
            canExpense={canExpense}
            admin={canPrinters}
            users={partners}
            revision={revision}
            reload={reload}
          />
        )
      ) : tab === 'general' ? (
        seesAll && (
          <Ledger
            general
            partners={partners}
            members={users}
            revision={revision}
            reverse={canPay ? record : undefined}
          />
        )
      ) : (
        <>
          <div className="finance-section-title">
            <h3>{i18n.t('Global settlement')}</h3>
          </div>
          <div className="finance-overview">
            <Panel className="finance-balance-card">
              <Panel.Title>{i18n.t('Net settlement balance')}</Panel.Title>
              <p className="finance-balance">
                {!debts || !user ? (
                  '—'
                ) : (
                  <StatementAmount
                    debtCents={debts.transfers.reduce(
                      (total, d) => total + (d.from === user.id ? d.cents : d.to === user.id ? -d.cents : 0),
                      0
                    )}
                  />
                )}
              </p>
              <p className="finance-caption">
                {i18n.t('What others owe you minus what you owe them, after the payments recorded.')}{' '}
                {i18n.t('Negative means you owe money. Positive means you are owed money.')}
              </p>
            </Panel>
            <Panel className="finance-debts">
              <Panel.Header className="finance-card-head">
                <div>
                  <Panel.Title>{i18n.t('Between members')}</Panel.Title>
                  <p>{i18n.t('Suggested transfers after offsetting balances.')}</p>
                </div>
              </Panel.Header>
              <div aria-live="polite">
                {debts && !debts.transfers.length && (
                  <p className="finance-caption">{i18n.t('No transfers to show.')}</p>
                )}
                {debts?.transfers.map((d) => (
                  <div className="finance-debt-row" key={`${d.from}:${d.to}`}>
                    <span>
                      <Person name={d.fromName} id={d.from} /> → <Person name={d.toName} id={d.to} />
                    </span>
                    <strong>
                      {d.from === user?.id || d.to === user?.id ? (
                        <StatementAmount debtCents={d.from === user?.id ? d.cents : -d.cents} />
                      ) : (
                        money(d.cents)
                      )}
                    </strong>
                  </div>
                ))}
              </div>
              {debts && (debts.missingExpenses > 0 || debts.missingPayments > 0) && (
                <p className="finance-caption" id="finance-debts-missing">
                  {debts.missingExpenses} {i18n.t('expense(s) without a payer and')} {debts.missingPayments}{' '}
                  {i18n.t('payment(s) without a recipient are excluded.')}
                </p>
              )}
            </Panel>
          </div>
          <Ledger balance={balance} members={users} revision={revision} reverse={canPay ? record : undefined} />
          {canPay && !!missing.length && (
            <Panel>
              <div className="finance-card-head">
                <div>
                  <h3>{i18n.t('Identify missing members')}</h3>
                  <p>{i18n.t('These records are excluded from member transfers until identified.')}</p>
                </div>
              </div>
              {missing.map((entry) => (
                <MissingPartyForm
                  key={`${entry.kind}:${entry.id}`}
                  entry={entry}
                  partners={partners}
                  saved={() => {
                    setMessage(i18n.t('Member identified'));
                    reload();
                  }}
                />
              ))}
            </Panel>
          )}
        </>
      )}
    </>
  );
}
