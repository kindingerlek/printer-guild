import i18n from '../i18n';
import type { CSSProperties } from 'react';
import { Checkbox } from '../components/Checkbox';
import { useTooltip } from '../components/Tooltip';
import type { LegendItem } from './lineTypes';

const amount = (value: number, digits: number) =>
  value.toLocaleString(i18n.language, { maximumFractionDigits: digits, minimumFractionDigits: digits });

export function Swatch({ colors }: { colors: string[] }) {
  return (
    <span
      className="gcode-swatch"
      style={{
        background: colors.length > 1 ? `linear-gradient(90deg, ${colors[0]} 50%, ${colors[1]} 50%)` : colors[0],
      }}
      aria-hidden="true"
    />
  );
}

// Plastic in grams when the file gives the total, or else its share.
function Plastic({ share, grams }: { share?: number; grams?: number }) {
  if (share === undefined) return null;
  if (!grams) return <span className="gcode-amount">{amount(share * 100, 1)}%</span>;
  return <span className="gcode-amount">{amount(share * grams, share * grams < 10 ? 2 : 1)} g</span>;
}

// Shows or hides the lines of one type.
function LineToggle(props: { item: LegendItem; shown: boolean; colored: boolean; grams?: number; toggle: () => void }) {
  const { item, shown, colored, grams, toggle } = props;
  const { props: described, tooltip, hide } = useTooltip(i18n.t(shown ? 'Hide' : 'Show'));
  return (
    <>
      <button
        {...described}
        type="button"
        className="gcode-line"
        aria-pressed={shown}
        onClick={() => {
          hide();
          toggle();
        }}
      >
        {colored && <Swatch colors={[item.color]} />}
        <span>{item.label}</span>
        <Plastic share={item.share} grams={grams} />
      </button>
      {tooltip}
    </>
  );
}

export type Move = { id: string; label: string; colors: string[]; shown: boolean; toggle: () => void };

export function LinePanel<T extends number>(props: {
  title: string;
  at: number; // which of the buttons above it hangs from
  segments: number;
  time?: string;
  grams?: number;
  meters?: number;
  filaments?: LegendItem[];
  types: (LegendItem & { id: T })[];
  colored: boolean;
  hidden: T[];
  onToggle: (id: T) => void;
  moves: Move[];
}) {
  const { title, at, segments, time, grams, meters, filaments, types, colored, hidden, onToggle, moves } = props;
  return (
    <section className="gcode-panel" aria-label={title} style={{ '--at': at, '--segments': segments } as CSSProperties}>
      {(time || grams) && (
        <dl className="gcode-totals">
          {time && (
            <div>
              <dd>{time}</dd>
              <dt>{i18n.t('Print time')}</dt>
            </div>
          )}
          {!!grams && (
            <div>
              <dd>{amount(grams, 1)} g</dd>
              <dt>
                {i18n.t('Filament')}
                {!!meters && ` | ${amount(meters, 2)} m`}
              </dt>
            </div>
          )}
        </dl>
      )}
      {filaments && (
        <ul className="gcode-lines">
          {filaments.map((item) => (
            <li key={item.id} className="gcode-line">
              <Swatch colors={[item.color]} />
              <span>{item.label}</span>
              <Plastic share={item.share} grams={grams} />
            </li>
          ))}
        </ul>
      )}
      {types.length > 0 && (
        <div className="gcode-lines" role="group" aria-label={i18n.t('Show')}>
          {types.map((item) => (
            <LineToggle
              key={item.id}
              item={item}
              shown={!hidden.includes(item.id)}
              colored={colored}
              grams={grams}
              toggle={() => onToggle(item.id)}
            />
          ))}
        </div>
      )}
      <fieldset className="gcode-moves">
        <legend>{i18n.t('Moves and nozzle')}</legend>
        {moves.map((move) => (
          <Checkbox
            key={move.id}
            checked={move.shown}
            onChange={move.toggle}
            label={
              <>
                <Swatch colors={move.colors} /> {move.label}
              </>
            }
          />
        ))}
      </fieldset>
    </section>
  );
}
