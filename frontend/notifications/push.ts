// Push in this browser: asking for it, and keeping it for whoever turned it on.
import { api } from '../api';
import i18n from '../i18n';

const OWNER = 'pushOwner'; // the account that turned it on here
const ANSWERED = 'pushAnswered:'; // and the account that was already asked here
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
};

export const pushSupported = () =>
  window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
const hubKey = async () => (await api<{ publicKey: string }>('/api/notifications/settings')).publicKey;

async function subscribe(user: string, publicKey: string) {
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = keyBytes(publicKey);
  let subscription = await pushManager.getSubscription();
  // Made for other keys, as after the hub's data was replaced: it would never get anything.
  const made = subscription?.options.applicationServerKey;
  if (subscription && made && String(new Uint8Array(made)) !== String(key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ||= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('/api/notifications/subscribe', 'POST', subscription);
  write(OWNER, user);
}

// Only from a click: browsers ignore or punish a request nobody asked for.
export async function turnOnPush(user: string, allowed = () => {}) {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error(i18n.t('Allow notifications for this site in the browser settings.'));
  allowed();
  await subscribe(user, await hubKey());
}

export async function turnOffPush() {
  const subscription = await current();
  if (subscription) {
    await api('/api/notifications/unsubscribe', 'POST', { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  write(OWNER, null);
}

// The hub forgets a browser when its session ends, so the next one brings it back,
// but never for another account. Says whether push is on.
export async function renewPush(user: string) {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const owner = read(OWNER);
  // Turned on before the owner was kept: whoever is signed in now.
  if (owner ? owner !== user : !(await current())) return false;
  await subscribe(user, await hubKey());
  return true;
}

export const answerPush = (user: string) => write(ANSWERED + user, '1');
// Whether to ask: once, and not where the browser refuses it or it is already on.
export const offersPush = (user: string) =>
  pushSupported() && Notification.permission !== 'denied' && read(OWNER) !== user && !read(ANSWERED + user);
