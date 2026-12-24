import { useTooltip } from '../components/Tooltip';

const ICONS = {
  angle: 'M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9h6v6H9z',
  save: 'M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14',
  start: 'M6 5v14M18 5l-8 7 8 7',
  end: 'M18 5v14M6 5l8 7-8 7',
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  up: 'M12 5v14M5 12h14',
  down: 'M5 12h14',
};

// Disabled, it keeps the focus and its tooltip: the ends of a print come and go while it plays.
export function IconButton(props: {
  icon: keyof typeof ICONS;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { icon, label, disabled, onClick } = props;
  const { props: described, tooltip, hide } = useTooltip(label);
  return (
    <>
      <button
        {...described}
        type="button"
        className="gcode-icon"
        aria-label={label}
        aria-disabled={disabled || undefined}
        onClick={() => {
          hide();
          if (!disabled) onClick();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={ICONS[icon]} fill={icon === 'play' ? 'currentColor' : undefined} />
        </svg>
      </button>
      {tooltip}
    </>
  );
}
