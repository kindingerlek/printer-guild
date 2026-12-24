import i18n from '../i18n';
import { Select } from '../components/Select';
import { duration } from '../jobs/model';
import { IconButton } from './IconButton';
import { SPEEDS } from './playback';
import type { Playback } from './playback';

// Floats at the bottom of the preview: play the print, or move along the last layer.
export function PlayBar({ playback }: { playback: Playback }) {
  const { step, steps, last, layers, elapsed, playing, speed, setSpeed, toggle, go } = playback;
  const at = step ?? steps;
  return (
    <div className="play-bar" role="group" aria-label={i18n.t('Play')}>
      <IconButton
        icon="start"
        label={i18n.t('Start of the layer')}
        disabled={at <= 1}
        onClick={() => go({ step: 1 })}
      />
      <IconButton icon={playing ? 'pause' : 'play'} label={i18n.t(playing ? 'Pause' : 'Play')} onClick={toggle} />
      <IconButton
        icon="end"
        label={i18n.t('End of the layer')}
        disabled={at >= steps}
        onClick={() => go({ step: null })}
      />
      {elapsed !== undefined && <span className="play-time">{duration(Math.round(elapsed / 60) * 60)}</span>}
      <input
        id="gcode-step-slider"
        type="range"
        min={1}
        max={Math.max(1, steps)}
        value={Math.max(1, at)}
        disabled={steps < 2}
        aria-label={i18n.t('Within the layer')}
        aria-valuetext={`${at} / ${steps}`}
        onChange={(event) => go({ step: Number(event.target.value) === steps ? null : Number(event.target.value) })}
      />
      <span className="play-layer">
        {i18n.t('Layer')} {last}/{layers}
      </span>
      <Select
        label={i18n.t('Speed')}
        className="play-speed"
        value={String(speed)}
        pick={(value) => setSpeed(Number(value))}
        options={SPEEDS.map((value) => ({ id: String(value), text: `${value}×` }))}
      />
    </div>
  );
}
