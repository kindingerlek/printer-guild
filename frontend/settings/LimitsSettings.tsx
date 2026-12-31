import { useEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Button } from '../components/Button';
import { askConfirm } from '../components/askConfirm';
import { checkFields, Field } from '../components/Field';
import { Panel } from '../components/Panel';
import { useLeaveGuard } from '../components/useLeaveGuard';
import type { HubSettings } from '../hubSettings';

type Name = keyof HubSettings;
type Setting = { value: number; min: number; max: number; env: string; managed: boolean };
type Settings = Record<Name, Setting>;
const names: Name[] = ['versionDays', 'notificationDays', 'sessionDays', 'uploadMb', 'requestMb'];
const texts: Record<Name, { label: string; help: string }> = {
  versionDays: {
    label: 'Keep replaced versions for (days)',
    help: 'Then the file and what was sliced from it are deleted, and the history stays. Pinned versions are always kept. 0 keeps all for good.',
  },
  notificationDays: {
    label: 'Keep old notifications for (days)',
    help: 'Those still waiting for an action are always kept. 0 keeps all for good.',
  },
  sessionDays: {
    label: 'Keep people signed in for (days)',
    help: 'For those who choose to stay signed in. Counts from the next sign-in.',
  },
  uploadMb: {
    label: 'Largest file in the library (MB)',
    help: 'If the hub is behind a reverse proxy, raise its limit too.',
  },
  requestMb: {
    label: 'Largest file in a print request (MB)',
    help: 'If the hub is behind a reverse proxy, raise its limit too.',
  },
};
// Whether less would be kept than before; 0 is for good.
const keepsLess = (before: number, after: number) => after > 0 && (before === 0 || after < before);

export function LimitsSettings() {
  const form = useRef<HTMLFormElement>(null);
  const [settings, setSettings] = useState<Settings | null>(null),
    [values, setValues] = useState<Partial<Record<Name, string>>>({}),
    [errors, setErrors] = useState<Partial<Record<Name, string>>>({}),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [error, setError] = useState('');
  const take = (next: Settings) => {
    setSettings(next);
    setValues(Object.fromEntries(names.map((name) => [name, String(next[name].value)])));
  };
  useEffect(() => {
    api<Settings>('/api/hub-settings')
      .then(take)
      .catch((err: Error) => setError(err.message));
  }, []);
  const changed = settings ? names.filter((name) => values[name] !== String(settings[name].value)) : [];
  useLeaveGuard(changed.length > 0, busy);
  const save = async () => {
    if (!settings || !form.current) return;
    const found = checkFields(form.current, names);
    setErrors(found);
    if (Object.keys(found).length) return;
    const next = Object.fromEntries(changed.map((name) => [name, Number(values[name])])) as Partial<HubSettings>;
    if (
      next.versionDays !== undefined &&
      keepsLess(settings.versionDays.value, next.versionDays) &&
      !(await askConfirm({
        title: i18n.t('Keep versions for less time?'),
        message: i18n.t(
          'Files of versions replaced more than {{count}} days ago are deleted within 6 hours, with what was sliced from them. This can’t be undone. Pinned versions stay.',
          { count: next.versionDays }
        ),
        action: i18n.t('Keep for less time'),
        danger: true,
      }))
    )
      return;
    setBusy(true);
    setError('');
    try {
      take(await api<Settings>('/api/hub-settings', 'PATCH', next));
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel>
      <Panel.Title>{i18n.t('Limits and retention')}</Panel.Title>
      <form
        ref={form}
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {settings &&
          names.map((name) => {
            const { min, max, env, managed } = settings[name];
            return (
              <Field
                key={name}
                label={i18n.t(texts[name].label)}
                help={
                  managed
                    ? i18n.t('Set with {{name}} on the hub container. Remove it to change this here.', { name: env })
                    : i18n.t(texts[name].help)
                }
                error={errors[name]}
              >
                <input
                  name={name}
                  className="short"
                  type="number"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  min={min}
                  max={max}
                  step={1}
                  value={values[name] ?? ''}
                  disabled={busy || managed}
                  onChange={(event) => {
                    const { value } = event.target;
                    setValues((old) => ({ ...old, [name]: value }));
                    setErrors((old) => ({ ...old, [name]: undefined }));
                    setSaved(false);
                  }}
                />
              </Field>
            );
          })}
        {!settings && !error && <p role="status">{i18n.t('Loading…')}</p>}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="ps-save">
          {saved && <span role="status">{i18n.t('Saved')}</span>}
          <Button variant="primary" type="submit" disabled={busy || !changed.length}>
            {i18n.t('Save')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
