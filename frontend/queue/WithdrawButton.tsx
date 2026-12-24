import i18n from '../i18n';
import { can } from '../permissions';
import type { QueueItem, User } from '../types';
import { RowActions } from '../components/RowActions';
import { askConfirm } from '../components/ConfirmDialog';

// The server decides again; this only hides a button that would be refused.
const canWithdraw = (user: User | null, item: QueueItem) =>
  !!user && !!item.id && (can(user, 'queue:withdraw') || (item.ownerId === user.id && can(user, 'print:submit')));

// What a queue row keeps under ⋯.
export function WithdrawButton({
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
    <RowActions
      label={i18n.t('More actions for {{name}}', { name })}
      more={[
        item.request && { label: i18n.t('Open request'), href: `#request/${encodeURIComponent(item.request.id)}` },
        canWithdraw(user, item) && {
          label: i18n.t('Remove from queue'),
          danger: true,
          disabled,
          run: () => void remove(),
        },
      ]}
    />
  );
}
