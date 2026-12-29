// Records the preview on a real device and compares ways to draw it. Only in
// development builds (DEV_TOOLS), with ?perf=1 in the address. Its words stay here,
// as the translations go out with every build.
import { useEffect, useRef, useState } from 'react';
import i18n from '../../i18n';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { SegmentedControl } from '../../components/SegmentedControl';
import { setCover } from '../beads';
import { findRough } from '../rough';
import { tuning } from '../tuning';
import { record, summarize } from './record';
import type { Summary, Viewer } from './record';

const SECONDS = 10;
const usual = { ...tuning };
const VARIANTS = {
  now: {},
  pixels: { ratio: 0.35 },
  fps: { fps: 30 },
  lines: { layers: 8, holes: true },
};
type Variant = keyof typeof VARIANTS;

const words = {
  en: {
    title: 'Performance recorder',
    now: 'Current',
    pixels: 'Fewer pixels',
    fps: '30 fps',
    lines: 'Fewer lines',
    how: 'Pick a way to draw, press Record and turn, move and zoom for 10 seconds. Do the same in each.',
    device: 'Include the GPU model and browser version',
    record: 'Record',
    recording: 'Recording…',
    wait: 'Preparing…',
    failed: 'Could not save the recording',
    result: ({ fps, stutters, worst }: Summary) => `${fps} fps, ${stutters} stutters, longest ${worst} ms`,
  },
  pt: {
    title: 'Gravador de desempenho',
    now: 'Atual',
    pixels: 'Menos pixels',
    fps: '30 fps',
    lines: 'Menos linhas',
    how: 'Escolha um modo, toque em Gravar e gire, mova e aproxime por 10 segundos. Repita igual em cada um.',
    device: 'Incluir o modelo da GPU e a versão do navegador',
    record: 'Gravar',
    recording: 'Gravando…',
    wait: 'Preparando…',
    failed: 'Não foi possível salvar a gravação',
    result: ({ fps, stutters, worst }: Summary) => `${fps} fps, ${stutters} travadas, a maior de ${worst} ms`,
  },
};

export const wantsPerf = () => new URLSearchParams(location.search).get('perf') === '1';

export function PerfPanel({ viewer, canvas }: { viewer: () => unknown; canvas: () => HTMLCanvasElement | null }) {
  const text = i18n.language.startsWith('pt') ? words.pt : words.en;
  const [variant, setVariant] = useState<Variant>('now');
  const [withDevice, setWithDevice] = useState(false);
  const [state, setState] = useState<'ready' | 'wait' | 'recording'>('ready');
  const [results, setResults] = useState<Partial<Record<Variant, Summary>>>({});
  const [error, setError] = useState('');
  const leave = useRef<() => void>(undefined);
  useEffect(
    () => () => {
      leave.current?.();
      Object.assign(tuning, usual);
    },
    []
  );

  const choose = async (next: Variant) => {
    const { ir } = viewer() as Viewer;
    const layers = tuning.layers;
    setVariant(next);
    Object.assign(tuning, usual, VARIANTS[next]);
    if (tuning.layers === layers || !ir.layout?.cover) return;
    setState('wait');
    await new Promise((resolve) => setTimeout(resolve, 50)); // to show that it's busy
    const { cover } = ir.layout;
    await setCover(viewer(), cover, findRough(ir, ir.layout, cover));
    setTimeout(() => setState('ready'), 1000); // it gets the rest ready a bit at a time
  };
  const start = () => {
    const target = canvas();
    if (!target) return;
    setError('');
    setState('recording');
    const stop = record(viewer() as Viewer, target, variant, withDevice);
    const timer = setTimeout(async () => {
      leave.current = undefined;
      const recording = stop();
      const summary = summarize(recording);
      setResults((all) => ({ ...all, [variant]: summary }));
      setState('ready');
      const saved = await fetch('/api/dev/perf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...recording, summary }),
      }).catch(() => null);
      if (!saved?.ok) setError(text.failed);
    }, SECONDS * 1000);
    leave.current = () => {
      clearTimeout(timer);
      stop();
    };
  };

  const ids = Object.keys(VARIANTS) as Variant[];
  return (
    <section className="gcode-perf" aria-label={text.title}>
      <SegmentedControl
        label={text.title}
        options={ids.map((id) => ({ id, label: text[id] }))}
        value={variant}
        onChange={(id) => state === 'ready' && id !== variant && void choose(id)}
      />
      <Button variant="primary" disabled={state !== 'ready'} onClick={start}>
        {state === 'ready' ? text.record : state === 'wait' ? text.wait : text.recording}
      </Button>
      <p className="dlg-hint">{text.how}</p>
      <Checkbox
        label={text.device}
        checked={withDevice}
        disabled={state === 'recording'}
        onChange={(event) => setWithDevice(event.target.checked)}
      />
      <div role="status">
        {ids.map((id) => {
          const summary = results[id];
          return (
            summary && (
              <p key={id} className="dlg-hint">
                {text[id]}: {text.result(summary)}
              </p>
            )
          );
        })}
      </div>
      {error && (
        <p className="dlg-hint err" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
