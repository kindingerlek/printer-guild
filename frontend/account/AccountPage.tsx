import { forgetPreviews } from '../gcode/previewCache';
import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { checkFields, Field } from '../components/Field';
import { askDiscard } from '../components/leaveGuard';
import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { SegmentedControl } from '../components/SegmentedControl';
import { Select } from '../components/Select';
import { Hint } from '../components/Tooltip';
import { useLeaveGuard } from '../components/useLeaveGuard';
import { NotificationSettings } from '../notifications/NotificationSettings';
import { Avatar } from '../components/Avatar';
import { SessionsTable } from './SessionsTable';
import type { Session } from './SessionsTable';
import type { User, Role } from '../types';

type Density = 'comfortable' | 'compact';
declare global {
  interface Window {
    Density: { get: () => Density; set: (id: Density) => void };
    Theme: { list: { id: string; name: string; colors: string[] }[]; get: () => string; set: (id: string) => void };
  }
}
const labels: Record<Role, string> = { admin: 'Admin', operator: 'Operator', member: 'Member', viewer: 'Viewer' };
const hints: Record<Role, string> = {
  admin: 'You can do everything, including managing users.',
  operator: 'You can print, control printers, and manage files, rolls and the job log.',
  member: 'You can monitor printers and submit or cancel your own requests.',
  viewer: 'You can watch status, cameras and logs. Ask an admin if you need to control printers.',
};
export function AccountPage() {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<User | null>(null),
    [sessions, setSessions] = useState<Session[]>([]),
    [theme, setTheme] = useState(() => window.Theme.get()),
    [density, setDensity] = useState(() => window.Density.get()),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    // What is wrong with each field, and what the server said about each form.
    [errors, setErrors] = useState<Partial<Record<'name' | 'username' | 'current' | 'password' | 'password2', string>>>(
      {}
    ),
    [profileError, setProfileError] = useState(''),
    [passwordError, setPasswordError] = useState(''),
    // What was typed and not saved yet.
    [draft, setDraft] = useState<{ name: string; username: string } | null>(null),
    [passwordTyped, setPasswordTyped] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const stored = { name: user?.name || user?.username || '', username: user?.username || '' },
    profile = draft || stored,
    changed = passwordTyped || profile.name !== stored.name || profile.username !== stored.username;
  useLeaveGuard(changed, busy && changed);
  async function updatePhoto(file: File | null) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let photo: string | null = null;
      if (file) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
          throw new Error(t('Choose a JPEG, PNG or WebP up to 8 MB.'));
        const bitmap = await createImageBitmap(file);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 160;
          const side = Math.min(bitmap.width, bitmap.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error(t('Invalid profile photo'));
          context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 160, 160);
          photo = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
        } finally {
          bitmap.close();
        }
      }
      const result = await api<{ user: User }>('/api/auth/avatar', 'PATCH', { photo });
      setUser(result.user);
      window.HubChrome.update({ user: result.user });
      setNotice(t('Profile photo updated'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reload = () => setRevision((n) => n + 1);
  useEffect(() => {
    let active = true;
    Promise.all([api<{ user: User }>('/api/auth/me'), api<Session[]>('/api/auth/sessions')])
      .then(([account, list]) => {
        if (active) {
          setUser(account.user);
          setSessions(list);
        }
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  return (
    <>
      <PageHeader title={t('Account')} />
      <div className="page-sections">
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {user && (
          <Panel className="acct-group">
            <Panel.Header>
              <Panel.Title>{t('Profile')}</Panel.Title>
              <Button
                size="small"
                onClick={async () => {
                  if (changed && !(await askDiscard())) return;
                  await api('/api/auth/logout', 'POST', {}).catch(() => {});
                  await forgetPreviews();
                  location.replace('/login');
                }}
              >
                {t('Sign out')}
              </Button>
            </Panel.Header>
            <div className="acct-who">
              <Avatar id={user.id} name={user.username} src={user.avatarUrl} />
              <strong>{user.username}</strong>
              <Badge>{t(labels[user.role])}</Badge>
              {user.customized && <Badge>{t('Custom')}</Badge>}
              <span className="acct-photo">
                <Hint text={t('Choose a JPEG, PNG or WebP up to 8 MB.')}>
                  <Button size="small" disabled={busy} onClick={() => photoInput.current?.click()}>
                    {t(user.avatarUrl ? 'Change photo' : 'Add photo')}
                  </Button>
                </Hint>
                {user.avatarUrl && (
                  <Button size="small" variant="ghost" disabled={busy} onClick={() => void updatePhoto(null)}>
                    {t('Remove photo')}
                  </Button>
                )}
                <input
                  ref={photoInput}
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void updatePhoto(file);
                  }}
                />
              </span>
            </div>
            <p className="dlg-hint">
              {t(user.customized ? 'Your permissions were adjusted for you.' : hints[user.role])}
            </p>
            <form
              className="form"
              key={user.id}
              noValidate
              onSubmit={async (event) => {
                event.preventDefault();
                const found = checkFields(event.currentTarget, ['name', 'username'] as const);
                setErrors(found);
                setProfileError('');
                if (Object.keys(found).length) return;
                setBusy(true);
                try {
                  const result = await api<{ user: User }>('/api/auth/profile', 'PATCH', profile);
                  setUser(result.user);
                  // Unless something else was typed meanwhile.
                  setDraft((now) => (now === draft ? null : now));
                  window.HubChrome.update({ user: result.user });
                  setError('');
                  setNotice(t('Profile updated'));
                } catch (e) {
                  setProfileError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="form-row">
                <Field label={t('Name')} error={errors.name}>
                  <input
                    name="name"
                    value={profile.name}
                    maxLength={100}
                    required
                    onChange={(event) => setDraft({ ...profile, name: event.target.value })}
                  />
                </Field>
                <Field label={t('Username')} error={errors.username}>
                  <input
                    name="username"
                    value={profile.username}
                    onChange={(event) => setDraft({ ...profile, username: event.target.value })}
                    autoCapitalize="none"
                    autoComplete="off"
                    minLength={3}
                    maxLength={32}
                    required
                  />
                </Field>
              </div>
              {profileError && (
                <p className="err" role="alert">
                  {profileError}
                </p>
              )}
              <div className="ps-save">
                <Button variant="primary" type="submit" disabled={busy}>
                  {t('Save')}
                </Button>
              </div>
            </form>
          </Panel>
        )}
        <Panel className="acct-group">
          <Panel.Header>
            <Panel.Title>{t('Preferences')}</Panel.Title>
          </Panel.Header>
          <Field label={t('Language')}>
            <Select
              value={user?.locale || 'en'}
              disabled={!user || busy}
              pick={async (locale) => {
                setBusy(true);
                try {
                  const result = await api<{ user: User }>('/api/auth/locale', 'PATCH', { locale });
                  setUser(result.user);
                  await i18n.changeLanguage(result.user.locale);
                  setError('');
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
              options={[
                { id: 'en', text: t('English') },
                { id: 'pt-BR', text: t('Portuguese (Brazil)') },
              ]}
            />
          </Field>
          <h4>{t('Theme')}</h4>
          <div className="theme-grid" role="radiogroup" aria-label={t('Theme')}>
            {window.Theme.list.map((item) => (
              <button
                type="button"
                className="theme-card"
                role="radio"
                aria-checked={theme === item.id}
                key={item.id}
                onClick={() => {
                  window.Theme.set(item.id);
                  setTheme(item.id);
                }}
              >
                <span className="theme-swatch">
                  {item.colors.map((color) => (
                    <span key={color} style={{ background: color }} />
                  ))}
                </span>
                {t(item.name)}
              </button>
            ))}
          </div>
          <h4>{t('Density')}</h4>
          <SegmentedControl
            className="acct-density"
            label={t('Density')}
            options={[
              { id: 'comfortable', label: t('Comfortable') },
              { id: 'compact', label: t('Compact') },
            ]}
            value={density}
            onChange={(id) => {
              window.Density.set(id);
              setDensity(id);
            }}
          />
          <p className="dlg-hint acct-note">{t('The theme and density are saved in this browser only.')}</p>
        </Panel>
        <NotificationSettings />
        <Panel className="acct-group">
          <Panel.Header>
            <Panel.Title>{t('Security')}</Panel.Title>
          </Panel.Header>
          <h4>{t('Change password')}</h4>
          <form
            className="form"
            noValidate
            // Not the current one, which the browser may fill in by itself.
            onChange={(event) => {
              const data = new FormData(event.currentTarget);
              setPasswordTyped(!!(data.get('password') || data.get('password2')));
            }}
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget,
                data = new FormData(form);
              const found = checkFields(form, ['current', 'password', 'password2'] as const);
              if (!Object.keys(found).length && data.get('password') !== data.get('password2')) {
                found.password2 = t("The new passwords don't match");
                (form.elements.namedItem('password2') as HTMLInputElement).focus();
              }
              setErrors(found);
              setPasswordError('');
              if (Object.keys(found).length) return;
              setBusy(true);
              try {
                await api('/api/auth/password', 'POST', {
                  current: data.get('current'),
                  password: data.get('password'),
                });
                form.reset();
                setPasswordTyped(false);
                setError('');
                setNotice(t('Password changed. Other devices were signed out.'));
                reload();
              } catch (e) {
                setPasswordError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label={t('Current password')} error={errors.current}>
              <input name="current" type="password" autoComplete="current-password" required />
            </Field>
            <div className="form-row">
              <Field label={t('New password')} error={errors.password}>
                <input name="password" type="password" autoComplete="new-password" minLength={8} required />
              </Field>
              <Field label={t('Repeat new password')} error={errors.password2}>
                <input name="password2" type="password" autoComplete="new-password" minLength={8} required />
              </Field>
            </div>
            <p className="dlg-hint">{t('At least 8 characters. Your other devices are signed out.')}</p>
            {passwordError && (
              <p className="err" role="alert">
                {passwordError}
              </p>
            )}
            <div className="ps-save">
              <Button variant="primary" type="submit" disabled={busy}>
                {t('Change password')}
              </Button>
            </div>
          </form>
          <div className="panel-head acct-devices">
            <h4>{t('Signed-in devices')}</h4>
            <Button
              size="small"
              variant="ghost"
              disabled={sessions.length < 2}
              onClick={async () => {
                const ok = await askConfirm({
                  title: t('Sign out other devices?'),
                  message: t('Those devices have to sign in again.'),
                  action: t('Sign out other devices'),
                });
                if (!ok) return;
                try {
                  await api('/api/auth/sessions', 'DELETE');
                  setNotice(t('Other devices signed out'));
                  reload();
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              {t('Sign out other devices')}
            </Button>
          </div>
          <SessionsTable
            sessions={sessions}
            signOut={async (id) => {
              try {
                await api(`/api/auth/sessions/${encodeURIComponent(id)}`, 'DELETE');
                reload();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
        </Panel>
      </div>
    </>
  );
}
