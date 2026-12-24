// Keeps the browser's Back button and links from throwing away what is in an
// open dialog. The address has already changed when the page hears about it, so
// this puts it back, asks, and only then lets it go.
import i18n from '../i18n';
import { askConfirm } from './askConfirm';

export type Guard = { busy: () => boolean; changed: () => boolean; discard: () => void };

export const askDiscard = () =>
  askConfirm({
    title: i18n.t('Discard changes?'),
    message: i18n.t('What you changed here will be lost.'),
    action: i18n.t('Discard'),
    dismiss: i18n.t('Keep editing'),
    danger: true,
  });

type Place = { index: number; length: number };

// How to return from an address: a number of steps in the history, or writing the old one again.
export function wayBack(from: Place, now: Place): number | 'replace' | 'push' {
  if (from.index >= 0 && now.index >= 0) return from.index - now.index || 'replace';
  // Without the Navigation API, only a new entry can be told apart.
  return now.length > from.length ? -1 : 'push';
}

const guards: Guard[] = [];
let home: Place = { index: -1, length: 0 },
  deciding = false,
  asking = false,
  // Waiting for the address to be back, or on its way out after "Discard".
  returned: (() => void) | null = null,
  released = false;

const here = (): Place => ({
  index: (window as { navigation?: { currentEntry?: { index: number } | null } }).navigation?.currentEntry?.index ?? -1,
  length: history.length,
});

// Resolves to what opens the other address again.
async function goBack(oldURL: string): Promise<() => void> {
  const target = location.href,
    way = wayBack(home, here());
  if (typeof way !== 'number') {
    if (way === 'replace') history.replaceState(history.state, '', oldURL);
    else history.pushState(null, '', oldURL);
    home = here();
    return way === 'replace' ? () => location.replace(target) : () => history.back();
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(done, 1000);
    function done() {
      clearTimeout(timer);
      returned = null;
      resolve();
    }
    returned = done;
    history.go(way);
  });
  home = here();
  return () => history.go(-way);
}

async function decide(oldURL: string) {
  deciding = true;
  try {
    // A form that was just saved closes by itself, if given the time to.
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (guards.some((guard) => guard.busy() || guard.changed())) {
      const leave = await goBack(oldURL);
      if (guards.some((guard) => guard.busy())) return;
      asking = true;
      if (guards.some((guard) => guard.changed()) && !(await askDiscard())) return;
      for (const guard of [...guards].reverse()) if (guard.changed()) guard.discard();
      released = true;
      leave();
      return;
    }
  } finally {
    deciding = asking = false;
  }
  released = true;
  window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href }));
}

function onHashChange(event: HashChangeEvent) {
  if (returned) {
    event.stopImmediatePropagation();
    returned();
  } else if (deciding) {
    // Moved again while the question is open: it stays, and so does the page.
    event.stopImmediatePropagation();
    if (asking && event.oldURL && event.oldURL !== location.href) void goBack(event.oldURL);
  } else if (
    released ||
    !event.oldURL ||
    event.oldURL === location.href ||
    !guards.some((guard) => guard.busy() || guard.changed())
  ) {
    released = false;
    home = here();
  } else {
    event.stopImmediatePropagation();
    void decide(event.oldURL);
  }
}

// From the start, since listeners on the window run in the order they were added:
// it has to hear before the pages that follow the address.
if (typeof window !== 'undefined') window.addEventListener?.('hashchange', onHashChange);

export function guardLeaving(guard: Guard) {
  if (!guards.length) {
    home = here();
    released = false;
  }
  guards.push(guard);
  return () => {
    guards.splice(guards.indexOf(guard), 1);
  };
}
