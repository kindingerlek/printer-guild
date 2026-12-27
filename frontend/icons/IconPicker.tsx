import { useState } from 'react';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { HintButton } from '../components/Tooltip';
import { DEFAULT_ICON, Icon, useIcons } from './Icon';

const PART = 120;
const inPortuguese = () => i18n.language === 'pt-BR';

function IconDialog({ value, pick, close }: { value: string; pick: (name: string) => void; close: () => void }) {
  const { icons, failed } = useIcons();
  const [query, setQuery] = useState(''),
    [limit, setLimit] = useState(PART);
  const list = icons ? icons.find(query) : [];
  return (
    <Modal size="medium" title={i18n.t('Choose an icon')} dirty={false} onClose={close}>
      <Modal.Body className="icon-dialog">
        <input
          type="search"
          value={query}
          placeholder={i18n.t('Search icons')}
          aria-label={i18n.t('Search icons')}
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(PART);
          }}
          // The form behind it must not be saved.
          onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
        />
        <div className="icon-results">
          {failed ? (
            <p className="err" role="alert">
              {i18n.t('The icons could not be loaded. Close this and try again.')}
            </p>
          ) : !icons ? (
            <p role="status">{i18n.t('Loading…')}</p>
          ) : !list.length ? (
            <p role="status">{i18n.t('Nothing found')}</p>
          ) : (
            <div className="icon-grid">
              {list.slice(0, limit).map(({ name, en, pt }) => (
                <HintButton
                  key={name}
                  variant="ghost"
                  className="icon-choice"
                  hint={inPortuguese() ? pt : en}
                  aria-label={inPortuguese() ? pt : en}
                  aria-pressed={name === value}
                  onClick={() => {
                    pick(name);
                    close();
                  }}
                >
                  <Icon name={name} />
                </HintButton>
              ))}
            </div>
          )}
          {list.length > limit && <Button onClick={() => setLimit(limit + PART)}>{i18n.t('Show more')}</Button>}
        </div>
      </Modal.Body>
    </Modal>
  );
}

// A button with the icon chosen, which opens the library. Inside `.icon-input` it is the start of a text field.
export function IconPicker({ value, pick }: { value?: string | null; pick: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const name = value || DEFAULT_ICON;
  const { icons } = useIcons(name !== DEFAULT_ICON);
  const entry = icons?.entries.find((other) => other.name === name);
  const label = inPortuguese() ? entry?.pt || (name === DEFAULT_ICON ? 'raio' : '') : name.replace(/-/g, ' ');
  return (
    <>
      <HintButton
        className="icon-choice"
        hint={i18n.t('Choose an icon')}
        aria-label={[i18n.t('Choose an icon'), label].filter(Boolean).join(': ')}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name={name} />
      </HintButton>
      {open && <IconDialog value={name} pick={pick} close={() => setOpen(false)} />}
    </>
  );
}
