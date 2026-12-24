import i18n from '../i18n';
import { can } from '../permissions';
import type { QueueItem, User } from '../types';
import { CardActions } from '../components/PrintCard';
import { usePrintRequest } from './usePrintRequest';
import { askConfirm } from '../components/ConfirmDialog';

// The server decides again; this only hides a button that would be refused.
const canWithdraw = (user: User | null, item: QueueItem) =>
  !!user && !!item.id && (can(user, 'queue:withdraw') || (item.ownerId === user.id && can(user, 'print:submit')));

// What can be done with a queued print.
export function QueueActions({
  item,
  user,
  disabled,
  withdraw,
}: {
  item: QueueItem;
  user: User | null;
  disabled: boolean;
  withdraw: (item: QueueItem) => void;
}) {
  const name = item.title || i18n.t('request');
  const print = usePrintRequest(item.request);
  const remove = async () => {
    if (
      await askConfirm({
        title: i18n.t('Remove “{{name}}” from the queue?', { name }),
        message: i18n.t('It stays approved and can be added again, at the end.'),
        action: i18n.t('Remove from queue'),
        danger: true,
      })
    )
      withdraw(item);
  };
  return (
    <>
      <CardActions
        title={name}
        actions={[
          print && {
            label: i18n.t('Print button'),
            name: i18n.t('Print {{name}}', { name }),
            primary: true,
            disabled: disabled || print.busy,
            run: print.open,
          },
          item.request && {
            label: i18n.t('Open'),
            name: i18n.t('Open request {{name}}', { name }),
            menuLabel: i18n.t('Open request'),
            href: `#request/${encodeURIComponent(item.request.id)}`,
          },
          canWithdraw(user, item) && {
            label: i18n.t('Remove'),
            name: i18n.t('Remove {{name}} from the queue', { name }),
            menuLabel: i18n.t('Remove from queue'),
            danger: true,
            disabled,
            run: () => void remove(),
          },
        ]}
      />
      {print?.dialog}
    </>
  );
}
