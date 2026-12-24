import i18n from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { useTooltip } from './Tooltip';
export function FullscreenButton({ onClick }: { onClick: () => void }) {
  const element = useRef<HTMLButtonElement>(null),
    [full, setFull] = useState(false);
  const { props, tooltip, hide } = useTooltip(full ? i18n.t('Close') : i18n.t('Fullscreen'));
  useEffect(() => {
    const changed = (event: Event) => {
      const data = (event as CustomEvent<{ camera: HTMLElement; active: boolean }>).detail;
      if (element.current?.parentElement === data.camera) setFull(data.active);
    };
    window.addEventListener('hub:camera-fullscreen', changed);
    return () => window.removeEventListener('hub:camera-fullscreen', changed);
  }, []);
  return (
    <>
      <button
        {...props}
        ref={element}
        className="cam-full"
        type="button"
        aria-label={full ? i18n.t('Close fullscreen camera') : i18n.t('Fullscreen camera')}
        onClick={() => {
          hide();
          onClick();
        }}
      >
        {full ? '✕' : '⤢'}
      </button>
      {tooltip}
    </>
  );
}
