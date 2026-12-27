// What the "Show me how" guides ask people to paste into Home Assistant.
import type { Target } from './homeActions';

// Quoted, so that no name, topic or address can break the YAML.
const quote = (text: string) => JSON.stringify(text);

export const PLUG = 'switch.printer_plug';
export const powerTopic = (id: string) => `printer-hub/${id}/power`;
export const stateTopic = (id: string) => `printer-hub/${id}/power/state`;

// One per printer until the page is reloaded, so that what was already copied stays right.
const made = new Map<string, string>();
function newWebhookId(printer: string) {
  let id = made.get(printer);
  if (!id) {
    // randomUUID needs HTTPS, which most hubs at home don't have.
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    made.set(printer, id);
  }
  return id;
}

// The webhook to set up: the one typed in the form, or a new one at the same server.
export function guideWebhook(printer: string, { target, saved }: Target) {
  const typed = target.trim(),
    id = /^https?:\/\/[^/]+\/api\/webhook\/([^/?#\s]{16,})$/.exec(typed)?.[1];
  if (id) return { id, address: typed };
  const next = newWebhookId(printer);
  return {
    id: next,
    address: `${saved ? new URL(saved).origin : 'http://homeassistant.local:8123'}/api/webhook/${next}`,
  };
}

const switchPlug = (isOn: string) => `actions:
  - action: "switch.turn_{{ 'on' if ${isOn} else 'off' }}"
    target:
      entity_id: ${PLUG}`;

export const powerWebhookYaml = (name: string, webhookId: string) => `alias: ${quote(`${name}: power`)}
mode: queued
triggers:
  - trigger: webhook
    webhook_id: ${quote(webhookId)}
    allowed_methods: [POST]
    local_only: true
${switchPlug("trigger.json.action == 'power_on'")}`;

export const powerMqttYaml = (name: string, topic: string) => `alias: ${quote(`${name}: power`)}
mode: queued
triggers:
  - trigger: mqtt
    topic: ${quote(topic)}
${switchPlug("trigger.payload == 'ON'")}`;

// Each printer needs a command of its own; Home Assistant allows only these characters.
const command = (id: string) => `printer_guild_power_${id.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;

export const restCommandYaml = (id: string, address: string) => `rest_command:
  ${command(id)}:
    url: ${quote(address)}
    method: post
    content_type: application/json
    payload: '{"state":"{{ state }}"}'`;

// Also reports when Home Assistant starts, as the plug may have changed meanwhile.
const reportPlug = (name: string, action: string) => `alias: ${quote(`${name}: power state`)}
triggers:
  - trigger: state
    entity_id: ${PLUG}
    to: ["on", "off"]
  - trigger: homeassistant
    event: start
conditions:
  - condition: template
    value_template: "{{ states('${PLUG}') in ['on', 'off'] }}"
actions:
${action}`;

export const stateWebhookYaml = (name: string, id: string) =>
  reportPlug(
    name,
    `  - action: rest_command.${command(id)}
    data:
      state: "{{ states('${PLUG}') }}"`
  );

export const stateMqttYaml = (name: string, topic: string) =>
  reportPlug(
    name,
    `  - action: mqtt.publish
    data:
      topic: ${quote(topic)}
      payload: "{{ states('${PLUG}') | upper }}"
      retain: true`
  );
