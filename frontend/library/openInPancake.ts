import i18n from '../i18n';
import { api } from '../api';

// Opens a model in PancakeSlicer in a new tab. Call it from a click: the tab
// must open before anything is awaited, or the browser blocks it.
export async function openInPancake(id: string) {
  const tab = window.open('about:blank');
  if (!tab) throw new Error(i18n.t('Your browser blocked the new tab. Allow pop-ups for the hub and try again.'));
  try {
    tab.document.title = 'PancakeSlicer';
    tab.document.body.textContent = i18n.t('Opening in PancakeSlicer…');
    const { url } = await api<{ url: string }>(`/api/library/${encodeURIComponent(id)}/open-slicer`, 'POST', {});
    tab.location.replace(url);
  } catch (err) {
    tab.close();
    throw err;
  }
}
