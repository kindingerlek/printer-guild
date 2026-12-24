// crypto.randomUUID() only exists over HTTPS, and most hubs are opened by address.
export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');

const pending: Record<string, { key: string; id: string }> = {};

// The same ID while the same entry is tried again, even after closing the dialog,
// so that a lost answer can't record it twice.
export function requestId(kind: string, values: object) {
  const key = JSON.stringify(values);
  if (pending[kind]?.key !== key) pending[kind] = { key, id: newId() };
  return pending[kind].id;
}
export function requestDone(kind: string) {
  delete pending[kind];
}
