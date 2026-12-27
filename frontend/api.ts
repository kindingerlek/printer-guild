import i18n from './i18n';

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData; // the browser sets its type
  const response = await fetch(path, {
    method,
    headers: body === undefined || form ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined || form ? body : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.replace(`/login?next=${encodeURIComponent(location.hash)}`);
    throw new Error(i18n.t('Sign in required'));
  }
  if (!response.ok)
    throw new Error(
      data.error ? i18n.t(data.error) : i18n.t('Request failed ({{status}})', { status: response.status })
    );
  return data as T;
}
