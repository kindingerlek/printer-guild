import { ColorPreview, Person } from '../components/Avatar';
import { Badge } from '../components/Badge';
import { Checkbox } from '../components/Checkbox';
import { DateTime } from '../components/DateTime';
import { checkFields, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { compareValues, SortHeader } from '../components/SortHeader';
import { SortPicker } from '../components/SortPicker';
import type { Sort } from '../components/SortHeader';
import { useStored } from '../components/useStored';
import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { can } from '../permissions';
import { CLAIMS, allPrinters, effective } from '../../lib/permissions';
import { roleLabels as labels } from './PermissionsEditor';
import { UserEditPage, userHref, userSections } from './UserEditPage';
import type { AccountUser } from './UserEditPage';
import { suggestUsername } from './suggestUsername';
import type { User } from '../types';

// "#settings/users/<id>/<section>" edits one account.
const target = () => {
  const [, view, id = '', section = ''] = (typeof location === 'undefined' ? '' : location.hash.slice(1)).split('/');
  if (view !== 'users') return { id: '', section: '' };
  try {
    return { id: decodeURIComponent(id), section };
  } catch {
    return { id, section };
  }
};

type Column = 'user' | 'role' | 'partner' | 'created' | 'login';
const columns: { by: Column; label: string; startsDesc?: boolean }[] = [
  { by: 'user', label: 'User' },
  { by: 'role', label: 'Profile' },
  { by: 'partner', label: 'Partner' },
  { by: 'created', label: 'Created', startsDesc: true },
  { by: 'login', label: 'Last sign-in', startsDesc: true },
];
const sortValue: Record<Column, (u: AccountUser) => string | number | null> = {
  user: (u) => u.username,
  role: (u) => i18n.t(labels[u.role]),
  partner: (u) => Number(!!u.partner),
  created: (u) => u.createdAt,
  login: (u) => u.lastLoginAt,
};

function AddUser({
  grants,
  taken,
  close,
  added,
}: {
  grants: boolean;
  taken: string[];
  close: () => void;
  added: (username: string) => void;
}) {
  const [role, setRole] = useState('operator'),
    [name, setName] = useState(''),
    [typed, setTyped] = useState(''),
    [errors, setErrors] = useState<Partial<Record<'name' | 'password' | 'username', string>>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  // Used unless another username is typed; clearing the field goes back to it.
  const suggested = suggestUsername(name, taken);
  const username = typed.trim() || suggested;
  return (
    <Modal size="medium" title={i18n.t('Add a user')} busy={busy} onClose={close}>
      <Modal.Body>
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const found = checkFields(event.currentTarget, ['name', 'password', 'username'] as const);
            setErrors(found);
            if (Object.keys(found).length) return;
            setBusy(true);
            setError('');
            try {
              await api('/api/users', 'POST', {
                ...Object.fromEntries(data),
                username,
                partner: data.has('partner'),
              });
              added(username);
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label={i18n.t('Name')} error={errors.name}>
            <input name="name" required value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={i18n.t('Password')} error={errors.password}>
            <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          </Field>
          <Field label={i18n.t('Username')} error={errors.username}>
            {(control) => (
              <span className="username-field">
                <ColorPreview username={username} />
                <input
                  {...control}
                  name="username"
                  value={typed}
                  placeholder={suggested}
                  onChange={(event) => setTyped(event.target.value.toLowerCase())}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required={!suggested}
                />
              </span>
            )}
          </Field>
          {grants && (
            <Field label={i18n.t('Base profile')}>
              <Select
                name="role"
                value={role}
                pick={setRole}
                options={(['operator', 'member', 'viewer', 'admin'] as const).map((id) => ({
                  id,
                  text: i18n.t(labels[id]),
                }))}
              />
            </Field>
          )}
          <Checkbox name="partner" disabled={role === 'viewer'} label={i18n.t('Partner')} />
          <p className="dlg-hint">
            {grants
              ? i18n.t('The profile sets the starting permissions. Adjust them per user in the list below.')
              : i18n.t('New accounts start without permissions until someone who manages them grants some.')}
          </p>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Add user')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}

export function UsersPage() {
  const [{ id, section }, setTarget] = useState(target);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useStored<Sort<Column>>('users-sort', { by: 'user', desc: false }, (saved) =>
    columns.some(({ by }) => by === saved.by)
  );
  const [me, setMe] = useState<User | null>(null),
    [users, setUsers] = useState<AccountUser[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(0);
  const reload = () => setRevision((n) => n + 1);
  useEffect(() => {
    const route = () => {
      const next = target();
      setTarget(next);
      if (next.id) setNotice('');
    };
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);
  useEffect(() => {
    let active = true;
    api<{ user: User }>('/api/auth/me')
      .then(async ({ user }) => {
        if (!can(user, 'users:manage') && !can(user, 'permissions:manage'))
          throw new Error(i18n.t('Permission denied'));
        const list = await api<AccountUser[]>('/api/users');
        if (active) {
          setMe(user);
          setUsers(list);
        }
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  if (!me)
    return error ? (
      <p className="err" role="alert">
        {error}
      </p>
    ) : null;
  const manages = can(me, 'users:manage'),
    grants = can(me, 'permissions:manage');
  const summary = (user: AccountUser) => {
    const { claims, printers } = effective(user);
    return [
      i18n.t('{{count}} of {{total}} permissions', { count: Object.keys(claims).length, total: CLAIMS.length }),
      !allPrinters(user) && i18n.t('{{count}} printers', { count: printers.length }),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  if (id) {
    const user = users.find((entry) => entry.id === id);
    return (
      <>
        {user ? (
          <UserEditPage
            key={user.id}
            me={me}
            user={user}
            others={users.filter((entry) => entry.id !== user.id)}
            section={section}
            reload={reload}
            deleted={() => {
              location.hash = '#settings/users';
              setNotice(i18n.t('Deleted {{name}}', { name: user.username }));
              reload();
            }}
          />
        ) : (
          <p className="err" role="alert">
            {i18n.t('Unknown user')}
          </p>
        )}
      </>
    );
  }
  const rows = [...users].sort(
    (a, b) =>
      compareValues(sortValue[sort.by](a), sortValue[sort.by](b), sort.desc) || compareValues(a.username, b.username)
  );
  const headers = columns.map((column) => ({ ...column, label: i18n.t(column.label) }));
  return (
    <>
      {manages && (
        <div className="users-actions">
          <Button variant="primary" onClick={() => setAdding(true)}>
            {i18n.t('Add user')}
          </Button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {adding && (
        <AddUser
          grants={grants}
          taken={users.map((u) => u.username)}
          close={() => setAdding(false)}
          added={(username) => {
            setAdding(false);
            setNotice(i18n.t('Added {{name}}', { name: username }));
            setError('');
            reload();
          }}
        />
      )}
      <SortPicker columns={headers} sort={sort} setSort={setSort} />
      <div className="table-wrap">
        <table className="table card-table users-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {headers.map((column) => (
                <SortHeader key={column.by} {...column} sort={sort} setSort={setSort} />
              ))}
              <th role="columnheader"></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((u) => {
              const sections = userSections(me, u);
              // What a phone leaves out has to be in the editor.
              const more = sections.includes('general') ? 'phone-more' : '';
              return (
                <tr role="row" key={u.id}>
                  <td className="strong" role="cell">
                    <Person name={u.username} id={u.id} src={u.avatarUrl} />
                    {u.id === me.id && <Badge className="account-tag">{i18n.t('You')}</Badge>}
                  </td>
                  <td className="user-role" role="cell">
                    {i18n.t(labels[u.role])}
                    {u.customized && <Badge className="account-tag">{i18n.t('Custom')}</Badge>}
                    <span className={`perm-hint ${sections.includes('permissions') ? 'phone-more' : ''}`}>
                      {summary(u)}
                    </span>
                  </td>
                  <td className={more} role="cell" data-label={i18n.t('Partner')}>
                    {u.partner ? i18n.t('Yes') : '—'}
                  </td>
                  <td className={`nowrap ${more}`} role="cell" data-label={i18n.t('Created')}>
                    <DateTime value={u.createdAt} />
                  </td>
                  <td className="nowrap" role="cell" data-label={i18n.t('Last sign-in')}>
                    <DateTime value={u.lastLoginAt} />
                  </td>
                  <td className="actions" role="cell">
                    {!!sections.length && (
                      <a
                        className="btn small"
                        href={userHref(u.id)}
                        aria-label={i18n.t('Edit {{name}}', { name: u.username })}
                      >
                        {i18n.t('Edit')}
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
