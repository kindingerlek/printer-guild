import { useLayoutEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { HintButton } from '../components/Tooltip';
import { MenuItems, Popover } from '../components/RowMenu';
import { Icon } from '../icons/Icon';
import { fitButtons } from './fitButtons';

export type AutomationButton = { id: string; name: string; icon?: string | null };

// The buttons that run something in Home Assistant, in the space the others leave.
export function AutomationButtons({
  printer,
  buttons,
  running,
  run,
}: {
  printer: string;
  buttons: AutomationButton[];
  running: string[]; // those Home Assistant hasn't answered yet
  run: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    ruler = useRef<HTMLDivElement>(null);
  const [{ names, shown }, setFit] = useState({ names: false, shown: buttons.length });
  const key = JSON.stringify(buttons.map(({ name }) => name));
  useLayoutEffect(() => {
    const measure = () => {
      const [square, ...named] = [...ruler.current!.children].map((item) => item.getBoundingClientRect().width);
      if (!square) return; // on a page that isn't showing
      const next = fitButtons(box.current!.clientWidth, named, square);
      setFit((old) => (old.names === next.names && old.shown === next.shown ? old : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    observer.observe(ruler.current!.lastElementChild!); // the fonts may load later
    return () => observer.disconnect();
  }, [key]);
  const rest = buttons.slice(shown);
  return (
    <div ref={box} className="automation-buttons">
      {buttons.slice(0, shown).map(({ id, name, icon }) => (
        <HintButton
          key={id}
          className={`device-btn${names ? ' named' : ''}`}
          hint={names ? undefined : name}
          aria-label={name}
          aria-busy={running.includes(id) || undefined}
          onClick={() => run(id)}
        >
          <Icon name={icon} />
          {names && <span>{name}</span>}
        </HintButton>
      ))}
      {!!rest.length && (
        <Popover label={i18n.t('More actions for {{name}}', { name: printer })} content="⋯" className="device-btn">
          {(close) => (
            <MenuItems close={close} actions={rest.map(({ id, name }) => ({ label: name, run: () => run(id) }))} />
          )}
        </Popover>
      )}
      <div ref={ruler} className="automation-ruler" aria-hidden="true">
        <span className="device-btn" />
        {buttons.map(({ id, name }) => (
          <span key={id} className="device-btn named">
            <svg />
            <span>{name}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
