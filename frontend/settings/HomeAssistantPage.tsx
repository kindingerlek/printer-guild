import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { allPrinters } from '../../lib/permissions';
import { currentUser, may } from '../permissions';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { Field, checkFields } from '../components/Field';
import { Panel } from '../components/Panel';
import { HomeActionsPanel } from './HomeActionsForm';
import { useLeaveGuard } from '../components/useLeaveGuard';

type Settings = {
  enabled: boolean;
  url: string;
  username: string;
  passwordSet: boolean;
  prefix: string;
  base: string;
  hubUrl: string;
  controls: boolean;
};
type Status = { state: 'off' | 'connecting' | 'connected' | 'error'; error: string | null };
export type HomeAssistantInfo = { managed: boolean; settings: Settings; status: Status };

const states: Record<Status['state'], [string, BadgeTone]> = {
  off: ['Turned off', 'neutral'],
  connecting: ['Connecting…', 'info'],
  connected: ['Connected', 'ok'],
  error: ['Not connected', 'danger'],
};
const typed = ({ enabled, url, username, prefix, base, hubUrl, controls }: Settings) =>
  JSON.stringify([enabled, url, username, prefix, base, hubUrl, controls]);

export function HomeAssistantForm({
  info,
  saved,
}: {
  info: HomeAssistantInfo;
  saved: (info: HomeAssistantInfo) => void;
}) {
  const [form, setForm] = useState(info.settings),
    [stored, setStored] = useState(info.settings),
    [urlError, setUrlError] = useState<string>(),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((old) => ({ ...old, [key]: value }));
    setUrlError(undefined);
    setMessage(null);
  };
  useLeaveGuard(!!password || typed(form) !== typed(stored), busy);
  const locked = info.managed || !allPrinters(currentUser()),
    mayControl = may('print:control') && may('print:cancel', 'all');
  const run = async (test: boolean) => {
    setBusy(true);
    setMessage(null);
    const { passwordSet, ...values } = form;
    const body = { ...values, password };
    try {
      if (test) {
        await api('/api/home-assistant/test', 'POST', body);
        setMessage({ text: i18n.t('The broker accepted the connection.'), bad: false });
      } else {
        const next = await api<HomeAssistantInfo>('/api/home-assistant', 'PUT', body);
        setForm(next.settings);
        setStored(next.settings);
        setPassword('');
        saved(next);
        setMessage({ text: i18n.t('Saved'), bad: false });
      }
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const [stateText, stateTone] = states[info.status.state];
  const disabled = locked || busy;
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>Home Assistant</Panel.Title>
        <span role="status">
          <Badge tone={stateTone}>{i18n.t(stateText)}</Badge>
        </span>
      </Panel.Header>
      <Panel.Description>
        {i18n.t(
          'Each printer appears in Home Assistant as a device, with its status, progress, temperatures and time left. It needs an MQTT broker that Home Assistant also uses.'
        )}
      </Panel.Description>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const { url } = checkFields(event.currentTarget, ['url']);
          setUrlError(url);
          if (!url) void run(false);
        }}
      >
        {info.status.error && (
          <p className="err" role="alert">
            {i18n.t(info.status.error)}
          </p>
        )}
        {info.managed && (
          <p className="dlg-hint">
            {i18n.t(
              'Set up with environment variables on the hub container (HA_MQTT_URL). Remove them to change the settings here.'
            )}
          </p>
        )}
        {!info.managed && locked && <p className="dlg-hint">{i18n.t('This needs access to every printer')}</p>}
        <Checkbox
          label={i18n.t('Publish printers to Home Assistant')}
          checked={form.enabled}
          disabled={disabled}
          onChange={(event) => set('enabled', event.target.checked)}
        />
        <Field label={i18n.t('Broker address')} error={urlError}>
          <input
            name="url"
            value={form.url}
            required={form.enabled}
            disabled={disabled}
            placeholder="mqtt://192.168.1.20:1883"
            spellCheck={false}
            autoCapitalize="none"
            onChange={(event) => set('url', event.target.value)}
          />
        </Field>
        <div className="form-row">
          <Field label={i18n.t('Broker username')}>
            <input
              value={form.username}
              disabled={disabled}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => set('username', event.target.value)}
            />
          </Field>
          <Field label={i18n.t('Broker password')}>
            <input
              type="password"
              value={password}
              disabled={disabled}
              autoComplete="new-password"
              placeholder={form.passwordSet ? i18n.t('Saved. Leave blank to keep it') : ''}
              onChange={(event) => {
                setPassword(event.target.value);
                setMessage(null);
              }}
            />
          </Field>
        </div>
        <div className="hub-field">
          <Checkbox
            label={i18n.t('Add pause, resume and cancel buttons')}
            aria-describedby="ha-controls-help"
            checked={form.controls}
            disabled={disabled || (!mayControl && !form.controls)}
            onChange={(event) => set('controls', event.target.checked)}
          />
          <p id="ha-controls-help" className="hub-field-help">
            {i18n.t(
              'Anyone who can use Home Assistant or publish to the broker could then pause, resume or cancel prints, whatever their permissions here.'
            )}
            {!mayControl && ` ${i18n.t('The buttons need permission to pause, resume and cancel prints')}.`}
          </p>
        </div>
        <details className="ps-advanced">
          <summary>{i18n.t('Advanced')}</summary>
          <div className="form">
            <Field
              label={i18n.t('Hub address')}
              help={i18n.t('Adds a link to the hub on each device in Home Assistant.')}
            >
              <input
                value={form.hubUrl}
                disabled={disabled}
                placeholder="http://192.168.1.30:3000"
                spellCheck={false}
                autoCapitalize="none"
                onChange={(event) => set('hubUrl', event.target.value)}
              />
            </Field>
            <div className="form-row">
              <Field
                label={i18n.t('Discovery prefix')}
                help={i18n.t('Change it only if you changed it in Home Assistant.')}
              >
                <input
                  value={form.prefix}
                  disabled={disabled}
                  placeholder="homeassistant"
                  spellCheck={false}
                  autoCapitalize="none"
                  onChange={(event) => set('prefix', event.target.value)}
                />
              </Field>
              <Field
                label={i18n.t('Hub topic')}
                help={i18n.t('If more than one hub uses the broker, give each its own topic.')}
              >
                <input
                  value={form.base}
                  disabled={disabled}
                  placeholder="printer-hub"
                  spellCheck={false}
                  autoCapitalize="none"
                  onChange={(event) => set('base', event.target.value)}
                />
              </Field>
            </div>
          </div>
        </details>
        {(message || !locked) && (
          <div className="ps-save">
            {message && (
              <p className={message.bad ? 'err' : undefined} role={message.bad ? 'alert' : 'status'}>
                {message.text}
              </p>
            )}
            {!locked && (
              <>
                <Button disabled={busy || !form.url.trim()} onClick={() => void run(true)}>
                  {i18n.t('Test connection')}
                </Button>
                <Button variant="primary" type="submit" disabled={busy}>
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

export function HomeAssistantPage() {
  const [info, setInfo] = useState<HomeAssistantInfo | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () =>
      api<HomeAssistantInfo>('/api/home-assistant')
        .then((next) => {
          if (!active) return;
          setInfo(next);
          setError('');
        })
        .catch((err: Error) => {
          if (active) setError(err.message);
        });
    void load();
    // Keeps the connection state current; the form keeps what was typed.
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <div className="form-width page-sections">
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {info && <HomeAssistantForm info={info} saved={setInfo} />}
      {allPrinters(currentUser()) && <HomeActionsPanel />}
    </div>
  );
}
