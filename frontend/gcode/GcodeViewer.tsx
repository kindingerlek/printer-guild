import i18n from '../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGcodePreview } from '@chestnutlabs/gcode-preview-react';
import type { WorkerLike } from '@chestnutlabs/gcode-parser';
import type { FeatureRoleValue, ToolpathIR } from '@chestnutlabs/toolpath-core';
import { Button } from '../components/Button';
import { SegmentedControl } from '../components/SegmentedControl';
import { installBeads } from './beads';
import { filamentColors, lineTypes, rgb, typeColors } from './lineTypes';
import type { LegendItem } from './lineTypes';
import { nozzleAt, removeNozzle, showNozzle } from './nozzle';

type ColorBy = 'type' | 'filament' | 'single';
type Loaded = { ir: ToolpathIR; types: ReturnType<typeof lineTypes>; filaments: ReturnType<typeof filamentColors> };

const plain = { mode: 'single' as const, color: rgb('#23998e') };
const createWorker = () => new Worker('/build/gcode-worker.js', { type: 'module' }) as unknown as WorkerLike;

function Slider(props: {
  id: string;
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  vertical?: boolean;
}) {
  const { id, label, value, max, onChange, vertical } = props;
  return (
    <div className={vertical ? 'gcode-slider vertical' : 'gcode-slider'}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={1}
        max={max}
        value={value}
        aria-valuetext={`${value} / ${max}`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output htmlFor={id}>
        {value} / {max}
      </output>
    </div>
  );
}

const Swatch = ({ item }: { item: LegendItem }) => (
  <>
    <span className="gcode-swatch" style={{ background: item.color }} aria-hidden="true" />
    {item.label}
  </>
);

export function GcodeViewer({ file }: { file: File }) {
  const [beads] = useState(installBeads);
  const preview = useGcodePreview({
    createWorker,
    renderer: {
      quality: 'tubes',
      // Beads are light enough to draw every line; the viewer's own tubes need its limits.
      qualityMode: beads ? 'full' : 'adaptive',
      geometryConcurrency: beads ? 'off' : 'auto',
      progressivePreview: 'hold',
      frameContent: 'object',
      pixelRatio: 'device',
      interactionQuality: 'auto', // fewer pixels while the camera moves, never less shading
      colorMode: plain,
    },
  });
  const stage = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [error, setError] = useState('');
  const [flat, setFlat] = useState(false);
  const [first, setFirst] = useState(1);
  const [last, setLast] = useState(1);
  const [step, setStep] = useState<number | null>(null); // null: the whole layer
  const [colorBy, setColorBy] = useState<ColorBy>('single');
  const [hidden, setHidden] = useState<FeatureRoleValue[]>([]);
  const [travel, setTravel] = useState(false);
  const [nozzle, setNozzle] = useState(true);

  useEffect(
    () =>
      preview.onEvent((event) => {
        if (event.type === 'buildComplete') setDrawn(true);
        else if (event.type === 'qualityFallback') setFlat(event.to === 'lines');
        else if (event.type === 'error') setError(event.message);
      }),
    [preview]
  );
  useEffect(() => {
    let active = true;
    setLoaded(null);
    setDrawn(false);
    setError('');
    setFlat(false);
    preview.controls.setKindVisible('travel', false);
    if (stage.current) preview.controls.setTheme({ background: getComputedStyle(stage.current).backgroundColor });
    void preview.parse(file).then((outcome) => {
      if (!active) return;
      if (!outcome.ok) {
        if (!outcome.cancelled) setError(outcome.error.message);
        return;
      }
      const { ir, metadata } = outcome.result;
      const types = preview.controls.isColorModeAvailable('feature') ? lineTypes(ir) : [];
      setLoaded({ ir, types, filaments: filamentColors(ir, metadata?.filaments) });
      setFirst(1);
      setLast(Math.max(1, ir.layers.length));
      setStep(null);
      setHidden([]);
      setColorBy(types.length ? 'type' : 'single');
    });
    return () => {
      active = false;
      preview.cancel();
    };
  }, [file, preview]);

  const layers = loaded?.ir.layers.length ?? 0;
  const top = loaded?.ir.layers[last - 1];
  const steps = top ? top.segEnd - top.segStart : 0;
  useEffect(() => {
    if (loaded) preview.controls.setLayerRange(first - 1, last - 1);
  }, [loaded, first, last, preview]);
  useEffect(() => {
    if (loaded) preview.controls.setScrubPosition(top && step !== null ? top.segStart + step - 1 : null);
  }, [loaded, top, step, preview]);
  useEffect(() => {
    if (!loaded || !top || !drawn) return;
    const line = step === null ? null : top.segStart + step - 1;
    showNozzle(preview.raw.renderer(), loaded.ir, nozzle && steps ? nozzleAt(loaded.ir, top, line) : null);
  }, [loaded, drawn, top, step, steps, nozzle, preview]);
  useEffect(() => {
    const viewer = drawn ? preview.raw.renderer() : null;
    return () => removeNozzle(viewer);
  }, [drawn, preview]);
  useEffect(() => {
    if (!loaded) return;
    preview.controls.setColorMode(
      colorBy === 'type' ? typeColors : (colorBy === 'filament' && loaded.filaments?.colors) || plain
    );
  }, [loaded, colorBy, preview]);

  const colorOptions = useMemo(
    () => [
      ...(loaded?.types.length ? [{ id: 'type' as const, label: i18n.t('Line type') }] : []),
      ...(loaded?.filaments ? [{ id: 'filament' as const, label: i18n.t('Filament color') }] : []),
      { id: 'single' as const, label: i18n.t('One color') },
    ],
    [loaded]
  );
  const toggle = (role: FeatureRoleValue) => {
    const hide = !hidden.includes(role);
    preview.controls.setFeatureRoleVisible(role, !hide);
    setHidden(hide ? [...hidden, role] : hidden.filter((id) => id !== role));
  };
  const save = async () => {
    try {
      const url = URL.createObjectURL(await preview.capture());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${file.name.replace(/\.[^.]+$/, '')}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <div className="gcode-colors">
        {colorOptions.length > 1 && (
          <SegmentedControl label={i18n.t('Color')} options={colorOptions} value={colorBy} onChange={setColorBy} />
        )}
      </div>
      <div className="gcode-stage">
        <div className="chestnut-stage" ref={stage}>
          <canvas ref={preview.canvasRef} className="pv-canvas" />
          {!drawn && !error && <p className="pv-msg dlg-hint">{i18n.t('Loading…')}</p>}
          {error && (
            <p className="pv-msg err" role="alert">
              {error}
            </p>
          )}
        </div>
        {loaded && layers > 0 && (
          <Slider
            vertical
            id="gcode-layer-slider"
            label={i18n.t('Layer')}
            value={last}
            max={layers}
            onChange={(value) => {
              setLast(value);
              setFirst(Math.min(first, value));
              setStep(null);
            }}
          />
        )}
      </div>
      {flat && (
        <p className="dlg-hint" role="status">
          {i18n.t('This file is too complex for the shaded view on this device; showing lines instead.')}
        </p>
      )}
      {loaded && !loaded.ir.header.complete && (
        <p className="dlg-hint" role="status">
          {i18n.t('This file is too big to show whole; the last layers are missing.')}
        </p>
      )}
      {loaded && layers > 0 && (
        <>
          {steps > 1 && (
            <Slider
              id="gcode-step-slider"
              label={i18n.t('Within the layer')}
              value={step ?? steps}
              max={steps}
              onChange={(value) => setStep(value === steps ? null : value)}
            />
          )}
          <details className="gcode-options">
            <summary>{i18n.t('Display options')}</summary>
            <div className="gcode-options-body">
              {colorBy === 'filament' && (
                <ul className="gcode-legend">
                  {loaded.filaments?.legend.map((item) => (
                    <li key={item.id}>
                      <Swatch item={item} />
                    </li>
                  ))}
                </ul>
              )}
              <fieldset className="gcode-legend">
                <legend>{i18n.t('Show')}</legend>
                {loaded.types.map((item) => (
                  <label key={item.id}>
                    <input type="checkbox" checked={!hidden.includes(item.id)} onChange={() => toggle(item.id)} />
                    {colorBy === 'type' ? <Swatch item={item} /> : item.label}
                  </label>
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={travel}
                    onChange={() => {
                      preview.controls.setKindVisible('travel', !travel);
                      setTravel(!travel);
                    }}
                  />
                  {i18n.t('Travel moves')}
                </label>
                <label>
                  <input type="checkbox" checked={nozzle} onChange={() => setNozzle(!nozzle)} />
                  {i18n.t('Nozzle')}
                </label>
              </fieldset>
              <Slider
                id="gcode-first-slider"
                label={i18n.t('Start at layer')}
                value={first}
                max={last}
                onChange={setFirst}
              />
              <div className="gcode-views">
                {(
                  [
                    ['iso', 'Angled view'],
                    ['top', 'From above'],
                    ['front', 'From the front'],
                    ['right', 'From the side'],
                  ] as const
                ).map(([view, label]) => (
                  <Button key={view} size="small" onClick={() => preview.controls.setView(view)}>
                    {i18n.t(label)}
                  </Button>
                ))}
                <Button size="small" onClick={() => preview.controls.frame()}>
                  {i18n.t('Fit to view')}
                </Button>
                <Button size="small" onClick={() => void save()}>
                  {i18n.t('Save picture')}
                </Button>
              </div>
            </div>
          </details>
        </>
      )}
    </>
  );
}
