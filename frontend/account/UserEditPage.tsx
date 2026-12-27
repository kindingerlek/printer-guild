import { PersonSelect } from '../components/PersonSelect';
import { Person } from '../components/Avatar';
import { Badge } from '../components/Badge';
import { Checkbox } from '../components/Checkbox';
import { DateTime } from '../components/DateTime';
import { checkFields, Field } from '../components/Field';
import { guardLeaving } from '../components/leaveGuard';
import { Select } from '../components/Select';
import { Hint } from '../components/Tooltip';
import { useEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { Panel } from '../components/Panel';
import { covers } from '../../lib/permissions';
import { can } from '../permissions';
import { ChangeHistory, PermissionsEditor, roleLabels } from './PermissionsEditor';
import type { Change, Printer } from './PermissionsEditor';
import { SessionsTable } from './SessionsTable';
import type { Session } from './SessionsTable';
import { bytes } from '../library/types';
import { spaceText } from '../library/Space';
import type { Space } from '../library/Space';
import type { User } from '../types';

export interface AccountUser extends User {
  createdAt: number;
  lastLoginAt: number | null;
  quotaMb?: number | null;
}
const sections = [
  ['general', 'General'],
  ['permissions', 'Permissions'],
  ['security', 'Security'],
  ['history', 'History'],
] as const;
type SectionId = (typeof sections)[number][0];

// What the signed-in user may change on an account. The server refuses the rest.
export function userSections(me: User, user: User): SectionId[] {
  const grants = can(me, 'permissions:manage'),
    manages = can(me, 'users:manage') && (grants || covers(me, user));
  return sections.map(([id]) => id).filter((id) => (id === 'general' || id === 'security' ? manages : grants));
}
export const userHref = (id: string, section?: string) =>
  `#settings/users/${encodeURIComponent(id)}${section ? `/${section}` : ''}`;

export function UserNav({
  user,
  allowed,
  current,
  unsaved,
}: {
  user: User;
  allowed: SectionId[];
  current: SectionId;
  unsaved: Partial<Record<SectionId, boolean>>;
}) {
  return (
    <nav className="user-nav" aria-label={i18n.t('User sections')}>
      {sections
        .filter(([id]) => allowed.includes(id))
        .map(([id, label]) => (
          <a key={id} href={userHref(user.id, id)} aria-current={id === current ? 'page' : undefined}>
            {i18n.t(label)}
            {unsaved[id] && (
              <Hint text={i18n.t('Unsaved changes')}>
                <span className="user-nav-dot" role="img" aria-label={i18n.t('Unsaved changes')} />
              </Hint>
            )}
          </a>
        ))}
    </nav>
  );
}

function GeneralSection({
  user,
  dirty,
  saved,
}: {
  user: AccountUser;
  dirty: (value: boolean) => void;
  saved: () => void;
}) {
  const [name, setName] = useState(user.name || user.username),
    [username, setUsername] = useState(user.username),
    [locale, setLocale] = useState(user.locale),
    [partner, setPartner] = useState(!!user.partner),
    [quota, setQuota] = useState(String(user.quotaMb ?? '')),
    [space, setSpace] = useState<Space | null>(null),
    [errors, setErrors] = useState<Partial<Record<'name' | 'username' | 'quota', string>>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const limit = quota.trim() ? Number(quota) : null;
  // Only what changed is sent, so saving doesn't undo someone else's edit.
  const changes = {
    ...(name.trim() !== (user.name || user.username) && { name }),
    ...(username.trim().toLowerCase() !== user.username && { username }),
    ...(locale !== user.locale && { locale }),
    ...(partner !== !!user.partner && { partner }),
    ...(limit !== (user.quotaMb ?? null) && { quotaMb: limit }),
  };
  const unchanged = !Object.keys(changes).length;
  useEffect(() => dirty(!unchanged), [unchanged]);
  useEffect(() => {
    let active = true;
    api<Space>(`/api/users/${encodeURIComponent(user.id)}/library`)
      .then((result) => active && setSpace(result))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user]);
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>{i18n.t('General')}</Panel.Title>
      </Panel.Header>
      <form
        className="form"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          const found = checkFields(event.currentTarget, ['name', 'username', 'quota'] as const);
          setErrors(found);
          if (Object.keys(found).length) return;
          setBusy(true);
          setError('');
          try {
            const next = await api<User>(`/api/users/${encodeURIComponent(user.id)}`, 'PATCH', changes);
            setUsername(next.username);
            saved();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-row">
          <Field label={i18n.t('Name')} error={errors.name}>
            <input name="name" value={name} onChange={(event) => setName(event.target.value)} required />
          </Field>
          <Field
            label={i18n.t('Username')}
            error={errors.username}
            help={i18n.t('The username is also used to sign in. Past records show the new name.')}
          >
            <input
              name="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              minLength={3}
              maxLength={32}
              required
            />
          </Field>
          <Field label={i18n.t('Language')}>
            <Select
              value={locale}
              pick={(value) => setLocale(value as User['locale'])}
              options={[
                { id: 'en', text: i18n.t('English') },
                { id: 'pt-BR', text: i18n.t('Portuguese (Brazil)') },
              ]}
            />
          </Field>
        </div>
        <div>
          <Checkbox
            label={i18n.t('Partner')}
            checked={partner}
            disabled={user.role === 'viewer'}
            aria-describedby="user-partner-hint"
            onChange={(event) => setPartner(event.target.checked)}
          />
          <p className="perm-hint user-partner-hint" id="user-partner-hint">
            {i18n.t(
              user.role === 'viewer'
                ? 'Accounts with the Viewer profile can’t be partners.'
                : 'Can own assets and take part in shared expenses.'
            )}
          </p>
        </div>
        <Field
          label={i18n.t('Library limit (MB)')}
          error={errors.quota}
          help={
            <>
              {i18n.t(
                'Counts all their library files, with older versions and sliced G-code, and the files of their print requests while they’re open or for 30 days. Leave blank for no limit. A limit below what they use deletes nothing and only stops new files.'
              )}
              {space && (
                <span className="quota-used">{spaceText({ used: space.used, quota: limit && limit * 1048576 })}</span>
              )}
            </>
          }
        >
          <input
            name="quota"
            className="short"
            type="number"
            inputMode="numeric"
            min={1}
            max={10485760}
            step={1}
            value={quota}
            placeholder={i18n.t('No limit')}
            onChange={(event) => setQuota(event.target.value)}
          />
        </Field>
        <dl className="user-facts">
          <div>
            <dt>{i18n.t('Created')}</dt>
            <dd>
              <DateTime value={user.createdAt} focusable />
            </dd>
          </div>
          <div>
            <dt>{i18n.t('Last sign-in')}</dt>
            <dd>
              <DateTime value={user.lastLoginAt} focusable />
            </dd>
          </div>
        </dl>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="ps-save">
          <Button variant="primary" type="submit" disabled={busy || unchanged}>
            {i18n.t('Save')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

// Deleting an account asks what happens to its library, if it has one.
function DeleteAccount({
  user,
  others,
  busy,
  remove,
}: {
  user: AccountUser;
  others: User[];
  busy: boolean;
  remove: (body: { library?: string; to?: string }) => void;
}) {
  const [files, setFiles] = useState<{ count: number; bytes: number } | null>(null),
    [choice, setChoice] = useState<'transfer' | 'delete'>('transfer'),
    [to, setTo] = useState(''),
    [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ count: number; bytes: number }>(`/api/users/${encodeURIComponent(user.id)}/library`)
      .then((result) => {
        if (active) setFiles(result);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.id]);
  const has = !!files?.count;
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>{i18n.t('Delete account')}</Panel.Title>
      </Panel.Header>
      <p className="dlg-hint">{i18n.t('Ends every session at once. This can’t be undone.')}</p>
      {has && (
        <fieldset className="user-library">
          <legend>
            {i18n.t('Library: {{count}} file(s), {{size}}', { count: files.count, size: bytes(files.bytes) })}
          </legend>
          <label className="check">
            <input type="radio" name="heir" checked={choice === 'transfer'} onChange={() => setChoice('transfer')} />
            {i18n.t('Transfer to')}
          </label>
          <Field label={i18n.t('New owner')} error={missing && !to ? i18n.t('Fill in this field') : undefined}>
            <PersonSelect people={others} value={to} disabled={choice !== 'transfer'} pick={(value) => setTo(value)} />
          </Field>
          <label className="check">
            <input type="radio" name="heir" checked={choice === 'delete'} onChange={() => setChoice('delete')} />
            {i18n.t('Delete the files and all their versions')}
          </label>
        </fieldset>
      )}
      <Button
        variant="danger"
        disabled={busy || !files}
        onClick={async () => {
          if (has && choice === 'transfer' && !to) return setMissing(true);
          if (
            await askConfirm({
              title: i18n.t('Delete {{name}}?', { name: user.username }),
              message: i18n.t('They’re signed out everywhere. This can’t be undone.'),
              action: i18n.t('Delete account'),
              danger: true,
            })
          )
            remove(has ? { library: choice, ...(choice === 'transfer' ? { to } : {}) } : {});
        }}
      >
        {i18n.t('Delete account')}
      </Button>
    </Panel>
  );
}

function SecuritySection({
  user,
  others: people,
  self,
  dirty,
  notify,
  deleted,
}: {
  user: AccountUser;
  others: User[];
  self: boolean;
  dirty: (value: boolean) => void;
  notify: (text: string) => void;
  deleted: () => void;
}) {
  const [sessions, setSessions] = useState<Session[]>([]),
    [error, setError] = useState(''),
    [errors, setErrors] = useState<Partial<Record<'password' | 'password2', string>>>({}),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const base = `/api/users/${encodeURIComponent(user.id)}`;
  useEffect(() => {
    let active = true;
    api<Session[]>(`${base}/sessions`)
      .then((list) => {
        if (active) setSessions(list);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [base, revision]);
  async function run(action: () => Promise<unknown>, done?: () => void) {
    setBusy(true);
    setError('');
    try {
      await action();
      done?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reload = () => setRevision((n) => n + 1);
  const others = sessions.some((session) => !session.current);
  return (
    <>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <Panel>
        <Panel.Header>
          <Panel.Title>{i18n.t('Set a new password')}</Panel.Title>
        </Panel.Header>
        <form
          className="form"
          noValidate
          onInput={(event) => {
            const data = new FormData(event.currentTarget);
            dirty(!!(data.get('password') || data.get('password2')));
          }}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget,
              data = new FormData(form);
            const found = checkFields(form, ['password', 'password2'] as const);
            if (!Object.keys(found).length && data.get('password') !== data.get('password2')) {
              found.password2 = i18n.t("The new passwords don't match");
              (form.elements.namedItem('password2') as HTMLInputElement).focus();
            }
            setErrors(found);
            if (Object.keys(found).length) return;
            void run(
              () => api(base, 'PATCH', { password: data.get('password') }),
              () => {
                form.reset();
                dirty(false);
                notify(i18n.t('Password set for {{name}}', { name: user.username }));
                reload();
              }
            );
          }}
        >
          <div className="form-row">
            <Field label={i18n.t('New password')} error={errors.password}>
              <input name="password" type="password" autoComplete="new-password" minLength={8} required />
            </Field>
            <Field label={i18n.t('Repeat new password')} error={errors.password2}>
              <input name="password2" type="password" autoComplete="new-password" minLength={8} required />
            </Field>
          </div>
          <p className="dlg-hint">
            {self
              ? i18n.t('At least 8 characters. Your other devices are signed out.')
              : i18n.t('{{name}} is signed out everywhere and has to use the new password.', { name: user.username })}
          </p>
          <div className="ps-save">
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Set password')}
            </Button>
          </div>
        </form>
      </Panel>
      <Panel>
        <Panel.Header>
          <Panel.Title>{i18n.t('Signed-in devices')}</Panel.Title>
          <Button
            size="small"
            variant="ghost"
            disabled={busy || !others}
            onClick={async () => {
              const ok = await askConfirm({
                title: self
                  ? i18n.t('Sign out other devices?')
                  : i18n.t('Sign out all devices of {{name}}?', { name: user.username }),
                message: i18n.t('Those devices have to sign in again.'),
                action: i18n.t(self ? 'Sign out other devices' : 'Sign out all devices'),
              });
              if (ok) void run(() => api(`${base}/sessions`, 'DELETE'), reload);
            }}
          >
            {i18n.t(self ? 'Sign out other devices' : 'Sign out all devices')}
          </Button>
        </Panel.Header>
        {sessions.length ? (
          <SessionsTable
            sessions={sessions}
            signOut={(id) => void run(() => api(`${base}/sessions/${encodeURIComponent(id)}`, 'DELETE'), reload)}
          />
        ) : (
          <p className="perm-hint">{i18n.t('Not signed in on any device.')}</p>
        )}
      </Panel>
      {!self && (
        <DeleteAccount
          user={user}
          others={people}
          busy={busy}
          remove={(body) => void run(() => api(base, 'DELETE', body), deleted)}
        />
      )}
    </>
  );
}

export function UserEditPage({
  me,
  user,
  others,
  section,
  reload,
  deleted,
}: {
  me: User;
  user: AccountUser;
  others: User[];
  section: string;
  reload: () => void;
  deleted: () => void;
}) {
  const [printers, setPrinters] = useState<Printer[]>([]),
    [changes, setChanges] = useState<Change[]>([]),
    [unsaved, setUnsaved] = useState<Partial<Record<SectionId, boolean>>>({}),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [discards, setDiscards] = useState(0);
  // Leaving the page or changing section asks first.
  const changed = useRef(false);
  changed.current = Object.values(unsaved).some(Boolean);
  useEffect(
    () =>
      guardLeaving({
        busy: () => false,
        changed: () => changed.current,
        // The sections start over.
        discard: () => {
          changed.current = false;
          setUnsaved({});
          setDiscards((n) => n + 1);
        },
      }),
    []
  );
  const allowed = userSections(me, user),
    current = allowed.find((id) => id === section) || allowed[0],
    self = user.id === me.id,
    grants = can(me, 'permissions:manage');
  useEffect(() => {
    if (!grants) return;
    let active = true;
    api<{ printers: Printer[]; audit: Change[] }>(`/api/permissions?user=${encodeURIComponent(user.id)}`)
      .then((result) => {
        if (!active) return;
        setPrinters(result.printers);
        setChanges(result.audit);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [user, grants]);
  useEffect(() => setNotice(''), [current]);
  if (!current)
    return (
      <p className="err" role="alert">
        {i18n.t('This account has more access than yours')}
      </p>
    );
  const mark = (id: SectionId) => (value: boolean) => setUnsaved((old) => ({ ...old, [id]: value }));
  function saved(text: string) {
    // Your own name, language and access are used all over the page.
    if (self) location.reload();
    else {
      setNotice(text);
      reload();
    }
  }
  return (
    <>
      <div className="user-edit-head">
        <h3>
          <Person name={user.username} id={user.id} src={user.avatarUrl} />
        </h3>
        <Badge>{i18n.t(roleLabels[user.role])}</Badge>
        {user.customized && <Badge>{i18n.t('Custom')}</Badge>}
        {self && <Badge>{i18n.t('You')}</Badge>}
      </div>
      <div className="user-edit">
        <UserNav user={user} allowed={allowed} current={current} unsaved={unsaved} />
        <div className="user-edit-body" key={discards}>
          {notice && <p role="status">{notice}</p>}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          {allowed.includes('general') && (
            <div className="user-section" hidden={current !== 'general'}>
              <GeneralSection user={user} dirty={mark('general')} saved={() => saved(i18n.t('Saved'))} />
            </div>
          )}
          {allowed.includes('permissions') && (
            <div className="user-section" hidden={current !== 'permissions'}>
              <PermissionsEditor
                key={JSON.stringify([user.role, user.permissions])}
                user={user}
                self={self}
                printers={printers}
                dirty={mark('permissions')}
                saved={() => saved(i18n.t('Permissions saved for {{name}}', { name: user.username }))}
              />
            </div>
          )}
          {allowed.includes('security') && (
            <div className="user-section" hidden={current !== 'security'}>
              <SecuritySection
                user={user}
                others={others}
                self={self}
                dirty={mark('security')}
                notify={setNotice}
                deleted={() => {
                  changed.current = false;
                  deleted();
                }}
              />
            </div>
          )}
          {allowed.includes('history') && (
            <div className="user-section" hidden={current !== 'history'}>
              <ChangeHistory changes={changes} printers={printers} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
