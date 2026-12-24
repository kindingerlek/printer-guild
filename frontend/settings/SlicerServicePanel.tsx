import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { Field, checkFields } from '../components/Field';
import { Panel } from '../components/Panel';
import { Select } from '../components/Select';
import { useLeaveGuard } from '../components/useLeaveGuard';

type Engine = 'orca' | 'pancake';
type Settings = { engine: Engine; url: string; publicUrl: string; tokenSet: boolean };
type Sent = { imported?: unknown[]; conflicts?: { kind: string; name: string }[]; error?: string };
type Info = {
  managed: boolean;
  settings: Settings;
  defaultUrl: string;
  status: { state: 'off' | 'connected' | 'error'; version: string | null; error: string | null };
  presets?: Sent;
};
const states: Record<Info['status']['state'], [string, BadgeTone]> = {
  off: ['Turned off', 'neutral'],
  connected: ['Connected', 'ok'],
  error: ['Not connected', 'danger'],
};

// Asks before replacing presets PancakeSlicer already has, and says which.
export const askReplacePresets = (conflicts: { name: string }[]) =>
  askConfirm({
    title: i18n.t('Replace {{count}} preset(s) in PancakeSlicer?', { count: conflicts.length }),
    message: i18n.t('PancakeSlicer has other values for: {{names}}. Replacing them can’t be undone.', {
      names: conflicts.map((preset) => preset.name).join(', '),
    }),
    action: i18n.t('Replace'),
    danger: true,
  });

export function SlicerServicePanel({ changed }: { changed: () => void }) {
  const [info, setInfo] = useState<Info | null>(null),
    [form, setForm] = useState({ engine: 'orca' as Engine, url: '', publicUrl: '' }),
    [token, setToken] = useState(''),
    [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<{ url?: string }>({}),
    [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const adopt = (next: Info) => {
    const { engine, url, publicUrl } = next.settings;
    setInfo(next);
    setForm({ engine, url, publicUrl });
    setToken('');
  };
  useEffect(() => {
    api<Info>('/api/slicer-settings')
      .then(adopt)
      .catch((err: Error) => setMessage({ text: err.message, bad: true }));
  }, []);
  const stored = info?.settings,
    dirty =
      !!stored &&
      (!!token || form.engine !== stored.engine || form.url !== stored.url || form.publicUrl !== stored.publicUrl);
  useLeaveGuard(dirty, busy);
  const set = (value: Partial<typeof form>) => {
    setForm((old) => ({ ...old, ...value }));
    setErrors({});
    setMessage(null);
  };
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await work(), bad: false });
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const next = await api<Info>('/api/slicer-settings', 'PUT', { ...form, token });
    adopt(next);
    changed();
    let sent = next.presets;
    if (sent?.error) throw new Error(i18n.t('Saved, but presets weren’t sent: {{reason}}', { reason: sent.error }));
    let count = sent?.imported?.length || 0;
    if (sent?.conflicts?.length && (await askReplacePresets(sent.conflicts))) {
      sent = await api<Sent>('/api/slicer-settings/presets', 'POST', { replace: true });
      count += sent.imported?.length || 0;
    }
    return count ? i18n.t('Saved. {{count}} preset(s) sent to PancakeSlicer.', { count }) : i18n.t('Saved');
  };
  const pancake = form.engine === 'pancake',
    disabled = busy || !info || info.managed;
  const [stateText, stateTone] = states[info?.status.state || 'off'];
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>{i18n.t('Slicer used by the hub')}</Panel.Title>
        {info && (
          <span role="status">
            <Badge tone={stateTone}>{i18n.t(stateText)}</Badge>
          </span>
        )}
      </Panel.Header>
      <Panel.Description>
        {i18n.t('Slices the models in the library. It can run on this machine or, with PancakeSlicer, on another one.')}
      </Panel.Description>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const found = checkFields(event.currentTarget, ['url']);
          setErrors(found);
          if (!found.url) void run(save);
        }}
      >
        {info?.status.error && !dirty && (
          <p className="err" role="alert">
            {i18n.t(info.status.error)}
          </p>
        )}
        {info?.managed && (
          <p className="dlg-hint">
            {i18n.t('Set with SLICER_URL on the hub container. Remove it to choose the slicer here.')}
          </p>
        )}
        <Field label={i18n.t('Slicer')}>
          <Select
            value={form.engine}
            disabled={disabled}
            pick={(engine) => set({ engine, url: engine === stored?.engine ? stored.url : '' })}
            options={[
              { id: 'orca', text: 'OrcaSlicer' },
              { id: 'pancake', text: 'PancakeSlicer' },
            ]}
          />
        </Field>
        <Field
          label={i18n.t('Address')}
          error={errors.url}
          help={
            pancake
              ? i18n.t('Where the hub finds it. In the same Docker Compose, http://pancakeslicer:6868.')
              : i18n.t(
                  'The hub’s own slicer container, not the desktop app. It must share the hub’s data folder. Leave blank for the one installed with the hub.'
                )
          }
        >
          <input
            name="url"
            value={form.url}
            required={pancake}
            disabled={disabled}
            placeholder={pancake ? 'http://192.168.1.20:6868' : info?.defaultUrl}
            spellCheck={false}
            autoCapitalize="none"
            onChange={(event) => set({ url: event.target.value })}
          />
        </Field>
        {pancake && (
          <>
            <Field
              label={i18n.t('Address for browsers')}
              help={i18n.t(
                'Opens models in a new tab. Leave blank if browsers reach it at the address above. It can differ from the hub’s.'
              )}
            >
              <input
                value={form.publicUrl}
                disabled={disabled}
                placeholder="http://192.168.1.20:6868"
                spellCheck={false}
                autoCapitalize="none"
                onChange={(event) => set({ publicUrl: event.target.value })}
              />
            </Field>
            <Field
              label={i18n.t('Access token')}
              help={i18n.t(
                'Only if PancakeSlicer asks for one. Everyone who can slice receives it in their browser when they open a model there, and could use PancakeSlicer without the hub.'
              )}
            >
              <input
                type="password"
                value={token}
                disabled={disabled}
                autoComplete="new-password"
                placeholder={stored?.tokenSet ? i18n.t('Token saved. Leave blank to keep it') : ''}
                onChange={(event) => {
                  setToken(event.target.value);
                  setMessage(null);
                }}
              />
            </Field>
          </>
        )}
        {(message || !info?.managed) && (
          <div className="ps-save">
            {message && (
              <p className={message.bad ? 'err' : undefined} role={message.bad ? 'alert' : 'status'}>
                {i18n.t(message.text)}
              </p>
            )}
            {!info?.managed && (
              <>
                <Button
                  disabled={disabled || (pancake && !form.url.trim())}
                  onClick={() =>
                    void run(async () => {
                      await api('/api/slicer-settings/test', 'POST', { ...form, token });
                      return i18n.t('The slicer answered.');
                    })
                  }
                >
                  {i18n.t('Test connection')}
                </Button>
                <Button variant="primary" type="submit" disabled={disabled}>
                  {i18n.t('Save')}
                </Button>
              </>
            )}
          </div>
        )}
      </form>
    </Panel>
  );
}
