import i18n from '../i18n';
import type { CSSProperties } from 'react';
import { IconButton } from './IconButton';
import type { Playback } from './playback';

// Floats at the side of the preview: an upright slider with two handles, for the
// first and the last layer shown. Moving one past the other takes it along.
export function LayerRange({ playback, heights }: { playback: Playback; heights: { z: number }[] }) {
  const { first, last, layers, go } = playback;
  const at = (layer: number) => (layers > 1 ? (layer - 1) / (layers - 1) : 1);
  const height = (layer: number) =>
    `${heights[layer - 1].z.toLocaleString(i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mm`;
  const handle = (id: string, label: string, value: number, change: (value: number) => void) => (
    <>
      <input
        id={id}
        type="range"
        min={1}
        max={layers}
        value={value}
        aria-label={i18n.t(label)}
        aria-valuetext={`${value} / ${layers}, ${height(value)}`}
        onChange={(event) => change(Number(event.target.value))}
      />
      <output htmlFor={id} style={{ '--at': at(value) } as CSSProperties}>
        <b>{value}</b> | {height(value)}
      </output>
    </>
  );
  return (
    <div className="layer-range" role="group" aria-label={i18n.t('Layer')}>
      <IconButton
        icon="up"
        label={i18n.t('One layer up')}
        disabled={last >= layers}
        onClick={() => go({ last: last + 1 })}
      />
      <div className="layer-range-track" style={{ '--from': at(first), '--to': at(last) } as CSSProperties}>
        {handle('gcode-first-slider', 'First layer shown', first, (value) =>
          go({ first: value, last: Math.max(value, last) })
        )}
        {handle('gcode-layer-slider', 'Last layer shown', last, (value) => go({ last: value, step: null }))}
      </div>
      <IconButton
        icon="down"
        label={i18n.t('One layer down')}
        disabled={last <= 1}
        onClick={() => go({ last: last - 1 })}
      />
    </div>
  );
}
