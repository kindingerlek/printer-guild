import i18n from '../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGcodePreview } from '@chestnutlabs/gcode-preview-react';
import type { WorkerLike } from '@chestnutlabs/gcode-parser';
import type { DialectMetadata, FeatureRoleValue } from '@chestnutlabs/toolpath-core';
import { PrintLoading } from '../components/PrintLoading';
import { SegmentedControl } from '../components/SegmentedControl';
import { drawOnce, installBeads, setCover, settle } from './beads';
import type { PreviewIR } from './layout';
import type { CoverMessage, Source } from './worker';
import { IconButton } from './IconButton';
import { LayerRange } from './LayerRange';
import { LinePanel } from './LinePanel';
import { duration } from '../jobs/model';
import { TRAVEL, WIPE, filamentColors, lineTypes, rgb, typeColors } from './lineTypes';
import { PlayBar } from './PlayBar';
import { PerfPanel, wantsPerf } from './perf/PerfPanel';
import { usePlayback } from './playback';
import { ViewCube } from './ViewCube';
import { nozzleAt, removeNozzle, showNozzle } from './nozzle';

const SOON = 400; // ms between two layers to be going through them

// Set when bundling: see scripts/build-app.js.
declare const DEV_TOOLS: boolean | undefined;

type ColorBy = 'type' | 'filament' | 'single';
type Loaded = {
  ir: PreviewIR;
  metadata?: DialectMetadata;
  types: ReturnType<typeof lineTypes>;
  filaments: ReturnType<typeof filamentColors>;
};

const plain = { mode: 'single' as const, color: rgb('#23998e') };
// The worker downloads the file, so what goes through the viewer is only where it is.
const asInput = (source: Source) => source as unknown as File;

export function GcodeViewer({ url, name }: Source) {
  const [beads] = useState(installBeads);
  const [cover, setCovered] = useState<CoverMessage | null>(null);
  const [createWorker] = useState(() => () => {
    const worker = new Worker('/build/gcode-worker.js', { type: 'module' });
    worker.addEventListener('message', ({ data }: MessageEvent<CoverMessage | { type: 'done' }>) => {
      if (data.type === 'cover') setCovered(data);
    });
    return worker as unknown as WorkerLike;
  });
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
  const [colorBy, setColorBy] = useState<ColorBy>('single');
  // On a phone the details would cover the print, so they wait to be asked for.
  const [details, setDetails] = useState(() => !matchMedia('(max-width: 600px)').matches);
  const [hidden, setHidden] = useState<FeatureRoleValue[]>([]);
  const [travel, setTravel] = useState(false);
  const [wipe, setWipe] = useState(false);
  const [retractions, setRetractions] = useState(false);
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
    setCovered(null);
    setDrawn(false);
    setError('');
    setFlat(false);
    if (stage.current) preview.controls.setTheme({ background: getComputedStyle(stage.current).backgroundColor });
    void preview.parse(asInput({ url, name })).then((outcome) => {
      if (!active) return;
      if (!outcome.ok) {
        if (!outcome.cancelled) setError(i18n.t(outcome.error.message));
        return;
      }
      const { metadata } = outcome.result;
      const ir: PreviewIR = outcome.result.ir;
      const types = preview.controls.isColorModeAvailable('feature') ? lineTypes(ir) : [];
      setLoaded({ ir, metadata, types, filaments: filamentColors(ir, metadata?.filaments) });
      setHidden([]);
      setColorBy(types.length ? 'type' : 'single');
    });
    return () => {
      active = false;
      preview.cancel();
    };
  }, [url, name, preview]);

  const usage = loaded?.metadata?.filamentUsage;
  const seconds = loaded?.metadata?.printEstimate?.seconds;
  const playback = usePlayback(loaded?.ir, seconds);
  const { first, last, step, steps, layer, layers, playing } = playback;
  // Each layer ends somewhere else, so going through them would make the nozzle jump about.
  const [passing, setPassing] = useState(false);
  const shown = useRef({ last, at: '', time: 0 });
  useEffect(() => {
    if (playing) return setPassing(false);
    if (shown.current.last === last) return;
    const now = performance.now();
    if (now - shown.current.time < SOON) setPassing(true);
    Object.assign(shown.current, { last, time: now });
    const timer = setTimeout(() => setPassing(false), SOON);
    return () => clearTimeout(timer);
  }, [last, playing]);
  useEffect(() => {
    if (!loaded || !layer) return;
    const line = step === null ? null : layer.segStart + step - 1;
    const viewer = preview.raw.renderer();
    const at = [first, last, step].join();
    const sliding = drawn && !playing && shown.current.at !== '' && shown.current.at !== at;
    shown.current.at = drawn ? at : '';
    drawOnce(
      viewer,
      playing,
      () => {
        preview.controls.setLayerRange(first - 1, last - 1);
        preview.controls.setScrubPosition(line);
        const place = nozzle && steps && !passing ? nozzleAt(loaded.ir, layer, line) : null;
        if (drawn) showNozzle(viewer, loaded.ir, place);
      },
      sliding
    );
  }, [loaded, drawn, layer, first, last, step, steps, nozzle, passing, playing, preview]);
  useEffect(() => {
    if (beads && drawn && cover) void setCover(preview.raw.renderer(), cover.cover, cover.rough);
  }, [beads, drawn, cover, preview]);
  useEffect(() => {
    if (playing) return () => settle(preview.raw.renderer());
  }, [playing, preview]);
  useEffect(() => {
    const viewer = drawn ? preview.raw.renderer() : null;
    return () => removeNozzle(viewer);
  }, [drawn, preview]);
  useEffect(() => preview.controls.setKindVisible('travel', travel), [travel, preview]);
  useEffect(() => preview.controls.setKindVisible('wipe', wipe), [wipe, preview]);
  useEffect(() => preview.controls.setShowRetractions(retractions), [retractions, preview]);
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
      link.download = `${name.replace(/\.[^.]+$/, '')}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <div className="gcode-colors">
        {loaded && layers > 0 && (
          <SegmentedControl
            label={i18n.t('Color')}
            options={colorOptions}
            value={colorBy}
            expanded={details}
            onChange={(id) => {
              setDetails(id === colorBy && !details); // another color closes them, to show the print
              setColorBy(id);
            }}
          />
        )}
      </div>
      <div className="gcode-stage">
        <div className="chestnut-stage" ref={stage}>
          <canvas ref={preview.canvasRef} className="pv-canvas" />
          {!drawn && !error && <PrintLoading />}
          {error && (
            <p className="pv-msg err" role="alert">
              {error}
            </p>
          )}
          {drawn && (
            <div className="gcode-views">
              <IconButton icon="angle" label={i18n.t('Angled view')} onClick={() => preview.controls.setView('iso')} />
              <IconButton icon="fit" label={i18n.t('Fit to view')} onClick={() => preview.controls.frame()} />
              <IconButton icon="save" label={i18n.t('Save picture')} onClick={() => void save()} />
              <ViewCube
                camera={() => preview.controls.getCameraState()}
                onView={(view) => preview.controls.setView(view)}
              />
            </div>
          )}
        </div>
        {loaded && drawn && layers > 0 && (
          <>
            <LayerRange playback={playback} heights={loaded.ir.layers} />
            <PlayBar playback={playback} />
          </>
        )}
        {loaded && layers > 0 && details && (
          <LinePanel
            at={colorOptions.findIndex(({ id }) => id === colorBy)}
            segments={colorOptions.length}
            title={colorOptions.find(({ id }) => id === colorBy)?.label ?? ''}
            time={seconds ? duration(Math.round(seconds / 60) * 60) : undefined}
            grams={usage?.weightG}
            meters={usage?.lengthMm && usage.lengthMm / 1000}
            filaments={colorBy === 'filament' ? loaded.filaments?.legend : undefined}
            types={loaded.types}
            colored={colorBy === 'type'}
            hidden={hidden}
            onToggle={toggle}
            moves={[
              {
                id: 'travel',
                label: i18n.t('Travel moves'),
                colors: [TRAVEL],
                shown: travel,
                toggle: () => setTravel(!travel),
              },
              { id: 'wipe', label: i18n.t('Wipe'), colors: [WIPE], shown: wipe, toggle: () => setWipe(!wipe) },
              {
                id: 'retract',
                label: i18n.t('Retractions'),
                colors: ['#ff6d00', '#00b8d4'],
                shown: retractions,
                toggle: () => setRetractions(!retractions),
              },
              {
                id: 'nozzle',
                label: i18n.t('Nozzle'),
                colors: ['#2f7df6'],
                shown: nozzle,
                toggle: () => setNozzle(!nozzle),
              },
            ]}
          />
        )}
        <div className="gcode-notes">
          {flat && (
            <p role="status">
              {i18n.t('This file is too complex for the shaded view on this device; showing lines instead.')}
            </p>
          )}
          {loaded && !loaded.ir.header.complete && (
            <p role="status">{i18n.t('This file is too big to show whole; the last layers are missing.')}</p>
          )}
        </div>
      </div>
      {typeof DEV_TOOLS !== 'undefined' && DEV_TOOLS && drawn && wantsPerf() && (
        <PerfPanel
          go={playback.go}
          viewer={() => preview.raw.renderer()}
          canvas={() => stage.current?.querySelector('canvas') ?? null}
        />
      )}
    </>
  );
}
