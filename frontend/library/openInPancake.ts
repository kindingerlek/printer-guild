import i18n from '../i18n';
import { api } from '../api';

type Opened = { url: string; signIn?: string; session?: string };
const KEY = 'pancakeSession';
// PancakeSlicer keeps a browser signed in for 30 days.
const SESSION_MS = 25 * 24 * 60 * 60 * 1000;
// It reads its profiles while it's still signing in, so the first time the
// project is opened again once that is done.
const SIGN_IN_MS = 3000;

// Opens a model in PancakeSlicer in a new tab. Call it from a click: the tab
// must open before anything is awaited, or the browser blocks it.
export async function openInPancake(id: string) {
  const tab = window.open('about:blank');
  if (!tab) throw new Error(i18n.t('Your browser blocked the new tab. Allow pop-ups for the hub and try again.'));
  try {
    tab.document.title = 'PancakeSlicer';
    tab.document.body.textContent = i18n.t('Opening in PancakeSlicer…');
    const { url, signIn, session } = await api<Opened>(
      `/api/library/${encodeURIComponent(id)}/open-slicer`,
      'POST',
      {}
    );
    let known: { session?: string; at?: number } = {};
    try {
      known = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {
      // Signs in again.
    }
    if (!signIn || (known.session === session && Date.now() - (known.at || 0) < SESSION_MS)) {
      tab.location.replace(url);
      return;
    }
    tab.location.replace(signIn);
    await new Promise((done) => setTimeout(done, SIGN_IN_MS));
    if (tab.closed) return;
    tab.location.replace(url);
    try {
      localStorage.setItem(KEY, JSON.stringify({ session, at: Date.now() }));
    } catch {
      // Storage unavailable: signs in every time.
    }
  } catch (err) {
    tab.close();
    throw err;
  }
}
