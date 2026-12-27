import i18n from '../i18n';

export type Via = 'webhook' | 'mqtt';
// `saved` is the start of the address of a webhook that is already set; the rest stays in the hub.
export type Target = { via: Via; target: string; saved?: string };
// Where the plug's state comes from. The token is made by the hub when saved.
export type Source = { via: 'webhook'; token?: string } | { via: 'mqtt'; topic: string };
export type Plug = Target & { state?: Source | null };
export type Automation = Target & { id?: string; key: string; name: string; icon?: string | null; printer: string };
export type HomeActionsInfo = {
  power: Record<string, Plug>;
  automations: (Target & { id: string; name: string; icon?: string | null; printer: string })[];
};
// Everything on the form, for all printers: they are saved together.
export type Draft = { power: Record<string, Plug>; automations: Automation[] };

export const toDraft = ({ power, automations }: HomeActionsInfo): Draft => ({
  power,
  automations: automations.map((entry) => ({ ...entry, key: entry.id })),
});

// Changes places with the button before or after it on the same printer.
export function moveAutomation(list: Automation[], key: string, by: -1 | 1): Automation[] {
  const entry = list.find((other) => other.key === key);
  const own = list.filter((other) => other.printer === entry?.printer);
  const other = entry && own[own.indexOf(entry) + by];
  if (!entry || !other) return list;
  return list.map((item) => (item === entry ? other : item === other ? entry : item));
}

const summary = ({ power, automations }: Draft, printer: string) => {
  const plug = power[printer],
    state = plug?.state;
  return JSON.stringify([
    plug && [plug.via, plug.target.trim(), state?.via, state?.via === 'mqtt' && state.topic.trim()],
    automations
      .filter((entry) => entry.printer === printer)
      .map((entry) => [entry.key, entry.name.trim(), entry.icon || '', entry.via, entry.target.trim()]),
  ]);
};
export const isChanged = (stored: Draft, draft: Draft, printer: string) =>
  summary(stored, printer) !== summary(draft, printer);

function webhookProblem(text: string) {
  let url: URL | undefined;
  try {
    url = new URL(text);
  } catch {
    // Said below.
  }
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.pathname === '/')
    return i18n.t('The webhook should look like http://homeassistant.local:8123/api/webhook/your-id');
  // The ID is all that protects it.
  const id = url.pathname.replace(/\/$/, '').split('/').pop() || '';
  return id.length < 16 ? i18n.t('The webhook ID, at the end of the address, needs at least 16 characters') : '';
}
const topicProblem = (text: string) =>
  !text.trim()
    ? i18n.t('Fill in this field')
    : /[+#\0]|^[/$]|\/$/.test(text.trim())
      ? i18n.t('Enter an MQTT topic without wildcards, such as printer-hub/my-printer/power')
      : '';
function targetProblem({ via, target, saved }: Target) {
  if (via === 'mqtt') return topicProblem(target);
  if (!target.trim()) return saved ? '' : i18n.t('Fill in this field');
  return webhookProblem(target.trim());
}

// What is wrong with a printer's fields, by name and in the order of the form. The
// server checks again, but can't say which printer it is about.
export function problems({ power, automations }: Draft, printer: string): Record<string, string> {
  const plug = power[printer];
  const list: [string, string][] = [];
  if (plug) list.push(['power-target', targetProblem(plug)]);
  if (plug?.state?.via === 'mqtt') list.push(['state-topic', topicProblem(plug.state.topic)]);
  for (const entry of automations.filter((other) => other.printer === printer))
    list.push(
      [`${entry.key}-name`, entry.name.trim() ? '' : i18n.t('Fill in this field')],
      [`${entry.key}-target`, targetProblem(entry)]
    );
  return Object.fromEntries(list.filter(([, problem]) => problem));
}
