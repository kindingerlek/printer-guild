import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import i18n from '../i18n';
import { api } from '../api';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { Field } from '../components/Field';
import { Panel } from '../components/Panel';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { isChanged, moveAutomation, problems, toDraft } from './homeActions';
import type { Automation, Draft, HomeActionsInfo, Plug, Source, Target, Via } from './homeActions';
import { PowerGuide, PowerStateGuide } from './HomeAssistantGuide';
import { powerTopic, stateTopic } from './homeGuide';
import { IconPicker } from '../icons/IconPicker';
import { useLeaveGuard } from '../components/useLeaveGuard';

export type { HomeActionsInfo } from './homeActions';
type PrinterName = { id: string; name: string };

const plain = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;
const vias = [
  { id: 'webhook' as const, text: 'Webhook' },
  { id: 'mqtt' as const, text: 'MQTT' },
];

// Going back to the way that is saved brings its address back.
const sendWith = (via: Via, stored?: Target): Target =>
  stored?.via === via ? { via, target: stored.target, saved: stored.saved } : { via, target: '' };

function TargetFields({
  name,
  value,
  stored,
  onChange,
  topic,
  explanation,
  error,
  joined = false,
}: {
  name: string;
  value: Target;
  stored?: Target;
  onChange: (next: Target) => void;
  topic: string;
  explanation: string;
  error?: string;
  joined?: boolean; // the way to send is chosen in the field above
}) {
  const webhook = value.via === 'webhook';
  return (
    <>
      {!joined && (
        <Field label={i18n.t('Send with')} explanation={explanation}>
          <Select<Via> value={value.via} options={vias} pick={(via) => onChange(sendWith(via, stored))} />
        </Field>
      )}
      <Field
        label={webhook ? i18n.t('Webhook address') : i18n.t('MQTT topic')}
        explanation={joined ? explanation : undefined}
        error={error}
      >
        <input
          {...plain}
          name={name}
          value={value.target}
          placeholder={webhook ? value.saved || 'http://homeassistant.local:8123/api/webhook/…' : topic}
          onChange={(event) => onChange({ ...value, target: event.target.value })}
        />
      </Field>
    </>
  );
}

function SourceFields({
  printer,
  value,
  stored,
  onChange,
  error,
}: {
  printer: PrinterName;
  value?: Source | null;
  stored?: Source | null;
  onChange: (next: Source | null) => void;
  error?: string;
}) {
  const [copied, setCopied] = useState(false);
  const address =
    value?.via === 'webhook' && value.token
      ? `${typeof location === 'undefined' ? '' : location.origin}/api/hooks/power/${value.token}`
      : '';
  return (
    <>
      <Field
        label={i18n.t('Reported by')}
        help={
          !value
            ? i18n.t('The hub takes the printer as on while it answers.')
            : value.via === 'webhook' && !address
              ? i18n.t('Save to get the address that Home Assistant should call.')
              : undefined
        }
      >
        <Select<Via | ''>
          value={value?.via || ''}
          options={[
            { id: '', text: i18n.t('Not reported') },
            // The hub's own address, unlike the webhook of the power buttons.
            { id: 'webhook', text: i18n.t('printer-guild webhook') },
            { id: 'mqtt', text: 'MQTT' },
          ]}
          pick={(via) => {
            setCopied(false);
            if (stored && stored.via === via) onChange(stored);
            else onChange(via === 'webhook' ? { via } : via === 'mqtt' ? { via, topic: '' } : null);
          }}
        />
      </Field>
      {value?.via === 'mqtt' && (
        <Field label={i18n.t('MQTT topic')} help={i18n.t('The topic should carry ON or OFF.')} error={error}>
          <input
            {...plain}
            name="state-topic"
            value={value.topic}
            placeholder={stateTopic(printer.id)}
            onChange={(event) => onChange({ via: 'mqtt', topic: event.target.value })}
          />
        </Field>
      )}
      {address && (
        <Field
          label={i18n.t('Address for Home Assistant to call')}
          help={i18n.t('Keep this address private.')}
          explanation={i18n.t(
            'Home Assistant should POST {"state":"on"} or {"state":"off"} here when the plug changes.'
          )}
        >
          {(control) => (
            <div className="ps-copy">
              <input
                {...control}
                value={address}
                readOnly
                spellCheck={false}
                onFocus={(event) => event.target.select()}
              />
              {typeof navigator !== 'undefined' && navigator.clipboard && (
                <Button
                  onClick={() =>
                    void navigator.clipboard.writeText(address).then(
                      () => setCopied(true),
                      () => setCopied(false)
                    )
                  }
                >
                  {copied ? i18n.t('Copied') : i18n.t('Copy address')}
                </Button>
              )}
            </div>
          )}
        </Field>
      )}
      {value && <PowerStateGuide printer={printer} value={value} address={address} />}
    </>
  );
}

// Shows one printer at a time. Changing printer keeps what was typed, as one save covers them all.
export function HomeActionsForm({ info, printers }: { info: HomeActionsInfo; printers: PrinterName[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [stored, setStored] = useState(() => toDraft(info)),
    [draft, setDraft] = useState(stored),
    [printerId, setPrinterId] = useState(''),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const changed = printers.filter((printer) => isChanged(stored, draft, printer.id));
  useLeaveGuard(changed.length > 0, busy);
  const printer = printers.find((entry) => entry.id === printerId) || printers[0];
  const change = (next: (old: Draft) => Draft) => {
    setDraft(next);
    setMessage(null);
  };
  const setPlug = (id: string, next: Plug | null) =>
    change(({ power: { [id]: _old, ...rest }, automations }) => ({
      power: next ? { ...rest, [id]: next } : rest,
      automations,
    }));
  const setAutomation = (key: string, next: Partial<Automation>) =>
    change((old) => ({
      ...old,
      automations: old.automations.map((entry) => (entry.key === key ? { ...entry, ...next } : entry)),
    }));
  const move = (key: string, by: -1 | 1) => {
    const pressed = document.activeElement as HTMLElement | null;
    flushSync(() => change((old) => ({ ...old, automations: moveAutomation(old.automations, key, by) })));
    pressed?.focus(); // moving it in the page may take the focus away
  };
  const save = async () => {
    // The printer on screen first; one that isn't has to be shown to be corrected.
    const wrong = [printer, ...printers].find((entry) => Object.keys(problems(draft, entry.id)).length);
    if (wrong) {
      flushSync(() => {
        setPrinterId(wrong.id);
        setChecked(true);
        setMessage(null);
      });
      const [first] = Object.keys(problems(draft, wrong.id));
      (form.current?.elements.namedItem(first) as HTMLElement | null)?.focus();
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const next = toDraft(
        await api<HomeActionsInfo>('/api/home-assistant/actions', 'PUT', {
          power: draft.power,
          automations: draft.automations.map(({ key, saved, ...entry }) => entry),
        })
      );
      setStored(next);
      setDraft(next);
      setChecked(false);
      setMessage({ text: i18n.t('Saved'), bad: false });
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const id = printer?.id,
    plug = printer && draft.power[id],
    automations = draft.automations.filter((entry) => entry.printer === id),
    errors = checked && printer ? problems(draft, id) : {};
  return (
    <Panel>
      <Panel.Title>{i18n.t('Power and automations')}</Panel.Title>
      <Panel.Description>
        {i18n.t(
          'Adds buttons to the printers that call Home Assistant, where an automation switches a smart plug or does anything else. Webhooks work without the MQTT broker above.'
        )}{' '}
        {i18n.t('Who can use each button is set in Users → Permissions.')}
      </Panel.Description>
      {!printer ? (
        <p className="ps-empty">{i18n.t('No printers yet')}</p>
      ) : (
        <form
          ref={form}
          className="form ps-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div>
            <Field
              label={i18n.t('Printer')}
              help={
                changed.length > 0 &&
                i18n.t('Not saved yet: {{names}}', { names: changed.map((entry) => entry.name).join(', ') })
              }
            >
              <Select
                value={id}
                disabled={busy}
                pick={(next) => {
                  setPrinterId(next);
                  setChecked(false);
                }}
                options={printers.map((entry) => ({
                  id: entry.id,
                  text: entry.name,
                  trailing: changed.includes(entry) ? i18n.t('Not saved') : undefined,
                }))}
              />
            </Field>
          </div>
          <fieldset key={id} className="ps-form" disabled={busy} aria-label={printer.name}>
            <section className="form ps-section" aria-labelledby="ha-power">
              <h4 id="ha-power">{i18n.t('Power')}</h4>
              <Checkbox
                label={i18n.t('Turn on and off through Home Assistant')}
                checked={!!plug}
                onChange={(event) =>
                  setPlug(id, event.target.checked ? stored.power[id] || { via: 'webhook', target: '' } : null)
                }
              />
              {plug && (
                <TargetFields
                  name="power-target"
                  value={plug}
                  stored={stored.power[id]}
                  topic={powerTopic(id)}
                  explanation={i18n.t(
                    'MQTT sends ON or OFF to the topic. A webhook is called with "action": "power_on" or "power_off".'
                  )}
                  error={errors['power-target']}
                  onChange={(next) => setPlug(id, { ...next, state: plug.state })}
                />
              )}
              {plug && <PowerGuide printer={printer} value={plug} />}
            </section>
            {plug && (
              <section className="form ps-section" aria-labelledby="ha-power-state">
                <h4 id="ha-power-state">{i18n.t('Power state')}</h4>
                <SourceFields
                  printer={printer}
                  value={plug.state}
                  stored={stored.power[id]?.state}
                  error={errors['state-topic']}
                  onChange={(state) => setPlug(id, { ...plug, state })}
                />
              </section>
            )}
            <section className="form ps-section" aria-labelledby="ha-automations">
              <h4 id="ha-automations">{i18n.t('Automation buttons')}</h4>
              {automations.map((entry, index) => {
                const saved = stored.automations.find((other) => other.key === entry.key);
                const name = entry.name.trim() || i18n.t('Button {{number}}', { number: index + 1 });
                return (
                  <div key={entry.key} className="form home-automation" role="group" aria-label={name}>
                    <div className="home-automation-head">
                      <strong>{name}</strong>
                      <RowActions
                        label={i18n.t('More actions for {{name}}', { name })}
                        secondary={
                          automations.length > 1
                            ? ([-1, 1] as const).map((by) => ({
                                label: i18n.t(by < 0 ? 'Move {{name}} up' : 'Move {{name}} down', { name }),
                                icon: <path d={by < 0 ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />,
                                disabled: busy || !automations[index + by],
                                run: () => move(entry.key, by),
                              }))
                            : []
                        }
                        more={[
                          {
                            label: i18n.t('Remove'),
                            danger: true,
                            disabled: busy,
                            run: () =>
                              change((old) => ({
                                ...old,
                                automations: old.automations.filter((other) => other.key !== entry.key),
                              })),
                          },
                        ]}
                      />
                    </div>
                    <Field label={i18n.t('Button name')} error={errors[`${entry.key}-name`]}>
                      {(control) => (
                        <div className="icon-input">
                          <IconPicker value={entry.icon} pick={(icon) => setAutomation(entry.key, { icon })} />
                          <input
                            {...control}
                            name={`${entry.key}-name`}
                            value={entry.name}
                            maxLength={40}
                            autoComplete="off"
                            onChange={(event) => setAutomation(entry.key, { name: event.target.value })}
                          />
                          <Select<Via>
                            label={i18n.t('Send with')}
                            value={entry.via}
                            options={vias}
                            pick={(via) => setAutomation(entry.key, { saved: undefined, ...sendWith(via, saved) })}
                          />
                        </div>
                      )}
                    </Field>
                    <TargetFields
                      name={`${entry.key}-target`}
                      value={entry}
                      joined
                      topic={`printer-hub/${id}/automation`}
                      explanation={i18n.t(
                        'MQTT sends PRESS to the topic. A webhook is called with "action": "automation" and the name of the button.'
                      )}
                      error={errors[`${entry.key}-target`]}
                      onChange={({ via, target, saved }) => setAutomation(entry.key, { via, target, saved })}
                    />
                  </div>
                );
              })}
              <Button
                className="ps-add"
                onClick={() => {
                  setChecked(false);
                  change((old) => ({
                    ...old,
                    automations: [
                      ...old.automations,
                      {
                        key: `new-${Date.now()}-${old.automations.length}`,
                        name: '',
                        printer: id,
                        via: 'webhook',
                        target: '',
                      },
                    ],
                  }));
                }}
              >
                {i18n.t('Add automation button')}
              </Button>
            </section>
          </fieldset>
          <div className="ps-save">
            {message && (
              <p className={message.bad ? 'err' : undefined} role={message.bad ? 'alert' : 'status'}>
                {message.text}
              </p>
            )}
            <Button variant="primary" type="submit" disabled={busy}>
              {changed.length > 1 ? i18n.t('Save all printers') : i18n.t('Save')}
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

export function HomeActionsPanel() {
  const [info, setInfo] = useState<HomeActionsInfo | null>(null),
    [printers, setPrinters] = useState<PrinterName[]>(() => window.PrinterDashboard?.list() || []),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<HomeActionsInfo>('/api/home-assistant/actions')
      .then((next) => active && setInfo(next))
      .catch((err: Error) => active && setError(err.message));
    const update = (event: Event) => setPrinters((event as CustomEvent<PrinterName[]>).detail);
    window.addEventListener('hub:printers', update);
    return () => {
      active = false;
      window.removeEventListener('hub:printers', update);
    };
  }, []);
  return (
    <>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {info && <HomeActionsForm info={info} printers={printers} />}
    </>
  );
}
