import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { IconButton } from '../components/Tooltip';
import type { Source, Target } from './homeActions';
import {
  PLUG,
  guideWebhook,
  powerMqttYaml,
  powerTopic,
  powerWebhookYaml,
  restCommandYaml,
  stateMqttYaml,
  stateTopic,
  stateWebhookYaml,
} from './homeGuide';

type Printer = { id: string; name: string };
type Step = { text: ReactNode; code?: string; label?: string; note?: ReactNode };

// Colors the YAML of the guides. Anything else, such as an address, stays plain.
const tokens = /("(?:\\.|[^"\\])*"|'[^']*'|\b(?:true|false)\b)/;
function yamlLine(line: string) {
  const [, indent, key, rest] = /^(\s*(?:- )?)([\w.-]+)(:(?:\s.*)?)$/.exec(line) || ['', '', '', line];
  return (
    <>
      {indent}
      {key && <span className="yaml-key">{key}</span>}
      {rest.split(tokens).map((part, index) => {
        if (index % 2 === 0) return part;
        if (!/^["']/.test(part))
          return (
            <span key={index} className="yaml-value">
              {part}
            </span>
          );
        return (
          <span key={index} className="yaml-string">
            {part.split(/(\{\{.*?\}\})/).map((piece, at) =>
              at % 2 ? (
                <span key={at} className="yaml-template">
                  {piece}
                </span>
              ) : (
                piece
              )
            )}
          </span>
        );
      })}
    </>
  );
}

function Code({ text, label }: { text: string; label: string }) {
  const code = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      else {
        // Without HTTPS the browser only copies what is selected.
        getSelection()?.selectAllChildren(code.current!);
        if (!document.execCommand('copy')) return;
      }
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="ps-code">
      <pre aria-label={label}>
        <code ref={code}>
          {text.split('\n').map((line, index) => (
            <Fragment key={index}>
              {index > 0 && '\n'}
              {yamlLine(line)}
            </Fragment>
          ))}
        </code>
      </pre>
      <IconButton
        label={`${i18n.t('Copy')}: ${label}`}
        hint={copied ? i18n.t('Copied') : i18n.t('Copy')}
        onClick={() => void copy()}
      >
        {copied ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M9 9h11v11H9zM5 15H4V4h11v1" />}
      </IconButton>
      <span className="visually-hidden" role="status">
        {copied && i18n.t('Copied')}
      </span>
    </div>
  );
}

// A button that opens the steps in a dialog.
function Guide({ title, subtitle, steps }: { title: string; subtitle: string; steps: Step[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="ps-add" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {i18n.t('Show me how')}
      </Button>
      {open && (
        <Modal size="medium" title={title} subtitle={subtitle} dirty={false} onClose={() => setOpen(false)}>
          <Modal.Body>
            <ol className="ps-guide">
              {steps.map(({ text, code, label, note }, index) => (
                <li key={index}>
                  <p>{text}</p>
                  {code && <Code text={code} label={label || i18n.t('Automation')} />}
                  {note && <p className="hub-field-help">{note}</p>}
                </li>
              ))}
            </ol>
          </Modal.Body>
        </Modal>
      )}
    </>
  );
}

const newAutomation = (): Step => ({
  text: i18n.t(
    'In Home Assistant, open Settings → Automations & scenes and create a new automation. In its ⋮ menu, choose Edit in YAML.'
  ),
});
const pasteAutomation = (code: string): Step => ({
  text: i18n.t('Replace everything there with this, change {{plug}} to your plug, and save:', { plug: PLUG }),
  code,
  note: i18n.t('Your plug’s entity ID is in Settings → Devices & services → Entities.'),
});
const sameBroker = (): Step => ({
  text: i18n.t(
    'Connect the hub to your MQTT broker, at the top of this settings page. In Home Assistant, add the MQTT integration with the same broker.'
  ),
});

export function PowerGuide({ printer: { id, name }, value }: { printer: Printer; value: Target }) {
  const test = i18n.t('Save the settings. While nothing is printing, try the power button on the printer.');
  if (value.via === 'mqtt') {
    const topic = value.target.trim() || powerTopic(id);
    return (
      <Guide
        title={i18n.t('Set up the power button')}
        subtitle={`${name} · MQTT`}
        steps={[
          sameBroker(),
          {
            text: i18n.t('Here in the hub, enter this in MQTT topic:'),
            code: topic,
            label: i18n.t('MQTT topic'),
            note: i18n.t(
              'If your plug listens for ON and OFF itself, as Tasmota does, enter its own command topic and skip the automation.'
            ),
          },
          newAutomation(),
          pasteAutomation(powerMqttYaml(name, topic)),
          { text: test },
        ]}
      />
    );
  }
  const webhook = guideWebhook(id, value);
  return (
    <Guide
      title={i18n.t('Set up the power button')}
      subtitle={`${name} · Webhook`}
      steps={[
        newAutomation(),
        pasteAutomation(powerWebhookYaml(name, webhook.id)),
        {
          text: i18n.t(
            'Here in the hub, enter this in Webhook address. Change the start if you open Home Assistant at another address:'
          ),
          code: webhook.address,
          label: i18n.t('Webhook address'),
          note:
            value.saved && !value.target.trim()
              ? i18n.t('This is a new address. The one already saved stays in use until you save this one.')
              : i18n.t('Keep this address private.'),
        },
        {
          text: test,
          note: i18n.t(
            'If nothing happens, check that the address ends with the webhook_id of the automation. Home Assistant gives no error when they differ.'
          ),
        },
      ]}
    />
  );
}

// `address` is empty until the hub has made it, on the first save.
export function PowerStateGuide({
  printer: { id, name },
  value,
  address,
}: {
  printer: Printer;
  value: Source;
  address: string;
}) {
  const test = i18n.t('Switch the plug in Home Assistant. The power button on the printer should follow it.');
  if (value.via === 'mqtt') {
    const topic = value.topic.trim() || stateTopic(id);
    return (
      <Guide
        title={i18n.t('Set up the power state')}
        subtitle={`${name} · MQTT`}
        steps={[
          sameBroker(),
          {
            text: i18n.t('Here in the hub, enter this in MQTT topic and save:'),
            code: topic,
            label: i18n.t('MQTT topic'),
            note: i18n.t(
              'If your plug publishes ON and OFF itself, as Tasmota does, enter its own state topic and skip the automation.'
            ),
          },
          newAutomation(),
          pasteAutomation(stateMqttYaml(name, topic)),
          { text: test },
        ]}
      />
    );
  }
  if (!address)
    return (
      <Guide
        title={i18n.t('Set up the power state')}
        subtitle={`${name} · ${i18n.t('printer-guild webhook')}`}
        steps={[
          {
            text: i18n.t(
              'Close this, save the settings and open it again. The hub makes a private address when you save, and the other steps need it.'
            ),
          },
        ]}
      />
    );
  return (
    <Guide
      title={i18n.t('Set up the power state')}
      subtitle={`${name} · ${i18n.t('printer-guild webhook')}`}
      steps={[
        {
          text: i18n.t('Add this to configuration.yaml in Home Assistant, for example with the File editor:'),
          code: restCommandYaml(id, address),
          label: 'configuration.yaml',
          note: i18n.t(
            'If the file already has rest_command:, add only the lines below it. Home Assistant must be able to reach the hub at this address, so localhost only works if both run on the same machine, outside containers.'
          ),
        },
        { text: i18n.t('Restart Home Assistant.') },
        newAutomation(),
        pasteAutomation(stateWebhookYaml(name, id)),
        { text: test },
      ]}
    />
  );
}
