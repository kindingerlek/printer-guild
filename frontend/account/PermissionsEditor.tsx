import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { askConfirm } from '../components/ConfirmDialog';
import { DateTime } from '../components/DateTime';
import { Field } from '../components/Field';
import { Panel } from '../components/Panel';
import { Select } from '../components/Select';
import {
  CLAIMS,
  GROUPS,
  PRESETS,
  closestRole,
  differences,
  effective,
  grant,
  revoke,
  same,
} from '../../lib/permissions';
import type { Claim, ClaimGroup, Claims, Permissions, Scope } from '../../lib/permissions';
import type { Role, User } from '../types';

export type Printer = { id: string; name: string };
type Snapshot = Permissions & { role: string; username?: string };
export type Change = {
  seq: number;
  at: number;
  action: 'create' | 'role' | 'permissions' | 'rename' | 'delete';
  actor?: string;
  actorName: string;
  before: Snapshot | null;
  after: Snapshot | null;
};
export const roleLabels: Record<Role, string> = {
  admin: 'Admin',
  operator: 'Operator',
  member: 'Member',
  viewer: 'Viewer',
};
const roles = ['admin', 'operator', 'member', 'viewer'] as const;
const actions: Record<Change['action'], string> = {
  create: 'Account created',
  role: 'Profile changed',
  permissions: 'Permissions changed',
  rename: 'Username changed',
  delete: 'Account deleted',
};
const scopeLabel = (claim: Claim, scope: Scope) =>
  i18n.t(claim.label) + (claim.scoped ? ` (${i18n.t(scope === 'all' ? 'All' : 'Own only')})` : '');

// What one change added and took away, in words.
export function describeChange({ before, after }: Pick<Change, 'before' | 'after'>, printers: Printer[]) {
  const lines: string[] = [];
  const was = before?.claims || {},
    now = after?.claims || {};
  if (before?.username && after?.username && before.username !== after.username)
    lines.push(`${i18n.t('Username')}: ${before.username} → ${after.username}`);
  if (before && after && before.role !== after.role)
    lines.push(
      `${i18n.t('Profile')}: ${i18n.t(roleLabels[before.role as Role])} → ${i18n.t(roleLabels[after.role as Role])}`
    );
  for (const claim of CLAIMS) {
    if (was[claim.id] === now[claim.id]) continue;
    if (now[claim.id]) lines.push(`+ ${scopeLabel(claim, now[claim.id])}`);
    else lines.push(`− ${scopeLabel(claim, was[claim.id])}`);
  }
  const list = (value?: 'all' | string[]) =>
    value === 'all'
      ? i18n.t('All printers')
      : value?.map((id) => printers.find((p) => p.id === id)?.name || id).join(', ') || i18n.t('None');
  if (after && JSON.stringify(before?.printers) !== JSON.stringify(after.printers))
    lines.push(`${i18n.t('Printers')}: ${list(after.printers)}`);
  return lines;
}

function ClaimRow({
  claim,
  value,
  base,
  change,
}: {
  claim: Claim;
  value?: Scope;
  base?: Scope;
  change: (claim: string, scope: Scope | null) => void;
}) {
  const hint = `perm-hint-${claim.id}`;
  // Compared with the base profile. An added one is in bold, without a badge.
  const added = !!value && !base;
  return (
    <li className="perm-row" data-changed={value !== base || undefined}>
      <Checkbox
        className="perm-claim"
        checked={!!value}
        aria-describedby={hint}
        onChange={(event) => change(claim.id, event.target.checked ? (claim.scoped ? 'own' : 'all') : null)}
        label={
          <>
            <span className="perm-name">
              {added ? <strong>{i18n.t(claim.label)}</strong> : i18n.t(claim.label)}
              {added && <span className="visually-hidden">{i18n.t('Added')}</span>}
              {base && value !== base && <Badge tone="info">{i18n.t(value ? 'Reach changed' : 'Removed')}</Badge>}
              {claim.physical && <Badge tone="warn">{i18n.t('Acts on the printer')}</Badge>}
              {claim.sensitive && <Badge tone="danger">{i18n.t('Sensitive')}</Badge>}
            </span>
            <span className="perm-hint" id={hint}>
              {i18n.t(claim.description)}
            </span>
          </>
        }
      />
      {claim.scoped && (
        <Select
          className="small"
          label={i18n.t('Reach of {{name}}', { name: i18n.t(claim.label) })}
          value={value || 'own'}
          disabled={!value}
          pick={(scope) => change(claim.id, scope as Scope)}
          options={[
            { id: 'own', text: i18n.t('Own only') },
            { id: 'all', text: i18n.t('All') },
          ]}
        />
      )}
    </li>
  );
}

// Closed until opened. Its title stays in view while its content scrolls.
function Section({
  title,
  count,
  changed,
  children,
}: {
  title: string;
  count: string;
  changed?: string | false;
  children: ReactNode;
}) {
  return (
    <details
      className="perm-group"
      onToggle={(event) => {
        // Closed from the pinned title: keep that title in view.
        if (!event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'nearest' });
      }}
    >
      <summary>
        <span className="perm-title">{title}</span>
        {changed && <Badge tone="info">{changed}</Badge>}
        <span className="perm-count">{count}</span>
      </summary>
      <div className="perm-group-body">{children}</div>
    </details>
  );
}

export function PermissionGroup({
  group,
  claims,
  base,
  change,
  toggleAll,
}: {
  group: ClaimGroup;
  claims: Claims;
  base: Claims;
  change: (claim: string, scope: Scope | null) => void;
  toggleAll: (group: ClaimGroup, on: boolean) => void;
}) {
  const count = group.claims.filter((claim) => claims[claim.id]).length,
    full = group.claims.every((claim) => claims[claim.id] === 'all'),
    changed = group.claims.filter((claim) => claims[claim.id] !== base[claim.id]).length;
  return (
    <Section
      title={i18n.t(group.label)}
      count={`${count}/${group.claims.length}`}
      changed={changed > 0 && i18n.t('{{count}} changed', { count: changed })}
    >
      <div className="perm-group-head">
        <span className="perm-hint">{group.description && i18n.t(group.description)}</span>
        <Checkbox
          label={i18n.t('Grant all')}
          aria-label={`${i18n.t('Grant all')} · ${i18n.t(group.label)}`}
          checked={full}
          indeterminate={!full && count > 0}
          onChange={() => toggleAll(group, !full)}
        />
      </div>
      <ul aria-label={i18n.t(group.label)}>
        {group.claims.map((claim) => (
          <ClaimRow key={claim.id} claim={claim} value={claims[claim.id]} base={base[claim.id]} change={change} />
        ))}
      </ul>
    </Section>
  );
}

export function ChangeHistory({ changes, printers }: { changes: Change[]; printers: Printer[] }) {
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>{i18n.t('Change history')}</Panel.Title>
      </Panel.Header>
      {!changes.length && <p className="perm-hint">{i18n.t('No changes recorded yet.')}</p>}
      <ol className="perm-history">
        {changes.map((entry) => (
          <li key={entry.seq}>
            <strong>{i18n.t(actions[entry.action])}</strong> · {entry.actorName} ·{' '}
            <DateTime value={entry.at} focusable />
            <span className="perm-hint">
              {entry.action === 'create' && entry.after
                ? i18n.t(roleLabels[entry.after.role as Role])
                : describeChange(entry, printers).join(' · ')}
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function PermissionsEditor({
  user,
  self,
  printers,
  dirty,
  saved,
}: {
  user: User;
  self: boolean;
  printers: Printer[];
  dirty: (value: boolean) => void;
  saved: () => void;
}) {
  const [role, setRole] = useState<Role>(user.role),
    [claims, setClaims] = useState<Claims>(() => effective(user).claims),
    [allPrinters, setAllPrinters] = useState(() => effective(user).printers === 'all'),
    [selected, setSelected] = useState<string[]>(() => {
      const { printers } = effective(user);
      return printers === 'all' ? [] : printers;
    }),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const permissions: Permissions = { claims, printers: allPrinters ? 'all' : [...selected].sort() };
  const custom = !same(permissions, PRESETS[role]);
  const base = PRESETS[role].claims;
  const closest = closestRole(claims, role, { partner: !!user.partner }) as Role;
  const unchanged = role === user.role && same(permissions, effective(user));
  useEffect(() => dirty(!unchanged), [unchanged]);

  // Tells the person when a dependency was switched along with their click.
  function update(next: Claims, clicked: string[]) {
    const others = CLAIMS.filter(({ id }) => next[id] !== claims[id] && !clicked.includes(id));
    setNotice(
      others.length
        ? i18n.t('Also changed because they depend on each other: {{names}}', {
            names: others.map(({ label }) => i18n.t(label)).join(', '),
          })
        : ''
    );
    setClaims(next);
  }
  const change = (id: string, scope: Scope | null) =>
    update(scope ? grant(claims, id, scope) : revoke(claims, id), [id]);
  const toggleAll = (group: ClaimGroup, on: boolean) =>
    update(
      group.claims.reduce((next, { id }) => (on ? grant(next, id, 'all') : revoke(next, id)), claims),
      group.claims.map(({ id }) => id)
    );
  function discard() {
    const { claims, printers } = effective(user);
    setRole(user.role);
    setClaims(claims);
    setAllPrinters(printers === 'all');
    setSelected(printers === 'all' ? [] : printers);
    setNotice('');
    setError('');
  }
  async function save() {
    if (
      self &&
      !claims['permissions:manage'] &&
      !(await askConfirm({
        message: i18n.t('You will no longer be able to manage permissions. Continue?'),
        action: i18n.t('Continue'),
        title: i18n.t('Permissions'),
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/users/${encodeURIComponent(user.id)}`, 'PATCH', {
        role,
        permissions: custom ? permissions : null,
      });
      setNotice('');
      saved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="perm-editor">
      <Panel>
        <Panel.Header>
          <Panel.Title>{i18n.t('Permissions')}</Panel.Title>
        </Panel.Header>
        <div className="perm-head">
          <Field label={i18n.t('Base profile')}>
            <Select
              value={role}
              disabled={busy}
              pick={(value) => {
                const next = value as Role;
                setRole(next);
                setClaims(PRESETS[next].claims);
                setAllPrinters(true);
                setNotice(i18n.t('Permissions were reset to this profile. Adjust them below.'));
              }}
              options={roles.map((id) => ({
                id,
                text: i18n.t(roleLabels[id]),
                disabled: id === 'viewer' && !!user.partner,
              }))}
            />
          </Field>
          <Badge>{i18n.t(custom ? 'Custom' : 'Same as profile')}</Badge>
        </div>
        {closest !== role && !unchanged && (
          <p className="perm-hint" role="status">
            {i18n.t(
              'These permissions are closer to {{closest}} ({{fewer}} changed) than to {{role}} ({{count}} changed). Saving makes {{closest}} the base profile.',
              {
                closest: i18n.t(roleLabels[closest]),
                role: i18n.t(roleLabels[role]),
                fewer: differences(claims, PRESETS[closest].claims).length,
                count: differences(claims, base).length,
              }
            )}
          </p>
        )}
      </Panel>
      <Section
        title={i18n.t('Printer access')}
        changed={!allPrinters && i18n.t('Changed')}
        count={
          allPrinters
            ? i18n.t('All printers')
            : selected.length
              ? i18n.t('{{count}} printers', { count: selected.length })
              : i18n.t('None')
        }
      >
        <p className="perm-hint">
          {i18n.t('Applies to everything tied to a printer: status, cameras, controls, history and rolls.')}
        </p>
        <div className="perm-printers" role="group" aria-label={i18n.t('Printer access')}>
          <label className="check">
            <input type="radio" name="reach" checked={allPrinters} onChange={() => setAllPrinters(true)} />{' '}
            {i18n.t('All printers, including new ones')}
          </label>
          <label className="check">
            <input type="radio" name="reach" checked={!allPrinters} onChange={() => setAllPrinters(false)} />{' '}
            {i18n.t('Only selected printers')}
          </label>
          {!allPrinters && (
            <div className="perm-printer-list">
              {printers.map((printer) => (
                <Checkbox
                  key={printer.id}
                  label={printer.name}
                  checked={selected.includes(printer.id)}
                  onChange={(event) =>
                    setSelected(
                      event.target.checked ? [...selected, printer.id] : selected.filter((id) => id !== printer.id)
                    )
                  }
                />
              ))}
              {!selected.length && <p className="perm-hint">{i18n.t('No printer selected: none will be visible.')}</p>}
            </div>
          )}
        </div>
      </Section>
      {GROUPS.map((group) => (
        <PermissionGroup
          key={group.id}
          group={group}
          claims={claims}
          base={base}
          change={change}
          toggleAll={toggleAll}
        />
      ))}
      <div className="perm-save">
        <div className="perm-notice" role="status">
          {notice || (!unchanged && i18n.t('Unsaved changes'))}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
        </div>
        <Button variant="ghost" onClick={discard} disabled={busy || unchanged}>
          {i18n.t('Discard')}
        </Button>
        <Button variant="primary" onClick={() => void save()} disabled={busy || unchanged}>
          {i18n.t('Save permissions')}
        </Button>
      </div>
    </div>
  );
}
