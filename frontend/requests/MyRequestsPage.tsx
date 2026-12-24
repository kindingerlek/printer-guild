import { useCallback, useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { can } from '../permissions';
import type { RequestItem, User } from '../types';
import { NewRequestDialog } from './NewRequestDialog';
import { RequestList } from './RequestList';

const asksForNew = () => location.hash === '#request-new';

export function MyRequestsPage() {
  const [items, setItems] = useState<RequestItem[] | null>(null),
    [user, setUser] = useState<User | null>(null),
    [creating, setCreating] = useState(asksForNew),
    [message, setMessage] = useState(''),
    [error, setError] = useState(false);
  const notify = useCallback((text: string, failed = false) => {
    setMessage(text);
    setError(failed);
  }, []);
  const refresh = useCallback(async () => {
    const [requests, account] = await Promise.all([
      api<RequestItem[]>('/api/print-requests?mine=1'),
      api<{ user: User }>('/api/auth/me'),
    ]);
    setItems(requests);
    setUser(account.user);
  }, []);
  useEffect(() => {
    const load = () => void refresh().catch((err: Error) => notify(err.message, true));
    const route = () => asksForNew() && setCreating(true);
    load();
    // Decisions and finished prints arrive as notifications.
    window.addEventListener('hub:queue', load);
    window.addEventListener('hub:notifications', load);
    window.addEventListener('hashchange', route);
    return () => {
      window.removeEventListener('hub:queue', load);
      window.removeEventListener('hub:notifications', load);
      window.removeEventListener('hashchange', route);
    };
  }, [refresh, notify]);
  function close() {
    setCreating(false);
    // So reloading doesn't open the form again.
    if (asksForNew()) history.replaceState(null, '', '#my-requests');
  }
  function created() {
    notify(i18n.t('Request sent for review'));
    void refresh().catch((err: Error) => notify(err.message, true));
  }
  const maySubmit = can(user, 'print:submit');
  return (
    <>
      <PageHeader
        title={i18n.t('My requests')}
        description={i18n.t(
          'Everything you asked to print. Approved requests can go to the print queue; printing one again takes a new request.'
        )}
        actions={
          maySubmit && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              {i18n.t('New request')}
            </Button>
          )
        }
      />
      {message && (
        <p className={error ? 'err' : 'dlg-hint'} role="status">
          {message}
        </p>
      )}
      {user && items && (
        <RequestList
          id="my-request-list"
          items={items}
          user={user}
          refresh={refresh}
          notify={notify}
          repeated={created}
          empty={
            <div className="request-empty">
              <p>{i18n.t('What you ask to print will appear here.')}</p>
              {maySubmit && <Button onClick={() => setCreating(true)}>{i18n.t('Make your first request')}</Button>}
            </div>
          }
        />
      )}
      {creating && maySubmit && <NewRequestDialog close={close} created={created} />}
    </>
  );
}
