// Records the preview on a real device and compares ways to draw it. Only in
// development builds (DEV_TOOLS), with ?perf=1 in the address. Its words stay here,
// as the translations go out with every build.
import { useEffect, useRef, useState } from 'react';
import i18n from '../../i18n';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { forget, setCover } from '../beads';
import { findRough } from '../rough';
import { tuning } from '../tuning';
import { record, summarize } from './record';
import { Stopped, perform } from './routine';
import type { Go } from './routine';
import type { Recording, Summary, Viewer } from './record';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const usual = { ...tuning };
// Only the first adapts to the device; in the others just one thing differs from `free`.
const VARIANTS = {
  now: {},
  free: { fps: Infinity, ratio: 0.5 },
  pixels: { fps: Infinity, ratio: 0.35 },
  lines: { fps: Infinity, ratio: 0.5, layers: 8, holes: true },
};
type Variant = keyof typeof VARIANTS;

const words = {
  en: {
    title: 'Performance recorder',
    now: 'Current',
    free: 'No limit',
    pixels: 'Fewer pixels',
    lines: 'Fewer lines',
    how: 'It moves the print and the layers by itself, the same way in each of 4 ways to draw, for about 3 minutes. Leave the page open. If the screen may turn off, raise its timeout or tap this text now and then.',
    device: 'Include the GPU model and browser version',
    record: 'Record',
    stop: 'Stop',
    done: 'Done. All recordings were saved.',
    failed: 'Could not save the recording',
    stopped: 'It stopped, as the page was left or the screen turned off. What was finished is saved.',
    result: ({ fps, stutters, worst }: Summary) => `${fps} fps, ${stutters} stutters, longest ${worst} ms`,
  },
  pt: {
    title: 'Gravador de desempenho',
    now: 'Atual',
    free: 'Sem limite',
    pixels: 'Menos pixels',
    lines: 'Menos linhas',
    how: 'Move a peça e as camadas sozinho, igual em 4 modos de desenhar, por uns 3 minutos. Deixe a página aberta. Se a tela puder apagar, aumente o tempo dela ou toque neste texto de vez em quando.',
    device: 'Incluir o modelo da GPU e a versão do navegador',
    record: 'Gravar',
    stop: 'Parar',
    done: 'Pronto. Todas as gravações foram salvas.',
    failed: 'Não foi possível salvar a gravação',
    stopped: 'Parou porque a página foi deixada ou a tela apagou. O que terminou está salvo.',
    result: ({ fps, stutters, worst }: Summary) => `${fps} fps, ${stutters} travadas, a maior de ${worst} ms`,
  },
};
const ids = Object.keys(VARIANTS) as Variant[];

export const wantsPerf = () => new URLSearchParams(location.search).get('perf') === '1';

type Props = { viewer: () => unknown; canvas: () => HTMLCanvasElement | null; go: Go };

export function PerfPanel({ viewer, canvas, go }: Props) {
  const text = i18n.language.startsWith('pt') ? words.pt : words.en;
  const [variant, setVariant] = useState<Variant | null>(null); // the one being recorded
  const [withDevice, setWithDevice] = useState(false);
  const [results, setResults] = useState<Partial<Record<Variant, Summary>>>({});
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(go);
  latest.current = go;
  const running = useRef<AbortController>(undefined);
  useEffect(
    () => () => {
      running.current?.abort();
      Object.assign(tuning, usual);
    },
    []
  );

  const choose = async (next: Variant | null) => {
    const { ir } = viewer() as Viewer;
    const { layers } = tuning;
    Object.assign(tuning, usual, next && VARIANTS[next]);
    if (tuning.layers === layers || !ir.layout?.cover) return;
    const { cover } = ir.layout;
    await setCover(viewer(), cover, findRough(ir, ir.layout, cover));
  };
  const save = async (recording: Recording) => {
    const summary = summarize(recording);
    setResults((all) => ({ ...all, [recording.variant]: summary }));
    const saved = await fetch('/api/dev/perf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...recording, summary }),
    }).catch(() => null);
    if (!saved?.ok) throw new Error(text.failed);
  };
  const run = async () => {
    const target = canvas();
    if (!target) return;
    const { signal } = (running.current = new AbortController());
    const move: Go = (to) => latest.current(to);
    setError('');
    setDone(false);
    setResults({});
    target.scrollIntoView({ block: 'center' });
    try {
      for (const next of ids) {
        setVariant(next);
        await pause(50); // to show it before the page gets busy
        await choose(next);
        // Every one starts from the same.
        forget();
        const current = viewer() as Viewer;
        move({ first: 1, last: current.ir.layers.length, step: null });
        current.setView('iso');
        current.frame();
        await pause(3000);
        if (signal.aborted) return;
        const { recording, stop } = record(current, target, next, withDevice);
        try {
          await perform(current, target, move, recording, signal);
        } finally {
          stop();
        }
        await save(recording);
      }
      setDone(true);
    } catch (err) {
      if (!signal.aborted) setError(err instanceof Stopped ? text.stopped : (err as Error).message);
    } finally {
      setVariant(null);
      if (viewer()) await choose(null);
    }
  };

  return (
    <section className="gcode-perf" aria-label={text.title}>
      {variant ? (
        <Button onClick={() => running.current?.abort()}>
          {text.stop} ({ids.indexOf(variant) + 1}/{ids.length}: {text[variant]})
        </Button>
      ) : (
        <Button variant="primary" onClick={() => void run()}>
          {text.record}
        </Button>
      )}
      <p className="dlg-hint">{text.how}</p>
      <Checkbox
        label={text.device}
        checked={withDevice}
        disabled={!!variant}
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
        {done && <p>{text.done}</p>}
      </div>
      {error && (
        <p className="dlg-hint err" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
