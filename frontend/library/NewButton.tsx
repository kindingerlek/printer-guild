import i18n from '../i18n';
import { Button } from '../components/Button';
import { HintButton } from '../components/Tooltip';
import { MenuItems, Popover } from '../components/RowMenu';
import type { MenuAction } from '../components/RowMenu';

// Uploads with one click; the arrow has the rest. Someone who can only make
// folders gets a button for that.
export function NewButton({
  actions,
  upload,
  disabled,
}: {
  actions: MenuAction[];
  upload?: () => void;
  disabled?: boolean;
}) {
  if (!upload)
    return actions.length ? (
      <Button variant="primary" onClick={actions[0].run}>
        {actions[0].label}
      </Button>
    ) : null;
  return (
    <span className="lib-new">
      <HintButton variant="primary" hint={i18n.t('Upload files')} disabled={disabled} onClick={upload}>
        <span aria-hidden="true">+</span> {i18n.t('New')}
      </HintButton>
      <Popover
        className="btn primary icon"
        label={i18n.t('More ways to add')}
        content={
          <svg className="lib-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        }
      >
        {(close) => <MenuItems actions={actions} close={close} />}
      </Popover>
    </span>
  );
}
