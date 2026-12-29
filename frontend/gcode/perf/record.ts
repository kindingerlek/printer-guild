// Notes how the preview draws while someone moves it, to find what makes a phone
// stutter. Only in development builds, and only between start and stop. It takes no
// file names nor where on the screen was touched.
import { learned } from '../beads';
import type { PreviewIR } from '../layout';

type Mesh = { visible: boolean; geometry: { instanceCount?: number; rough?: boolean } };
type Stage = { render: () => void; gl: { getContext: () => WebGL2RenderingContext } };
export type Viewer = {
  stage: Stage;
  chunkMeshes: Mesh[];
  frame: () => void;
  setView: (view: 'iso') => void;
  ir: PreviewIR;
  startLayer: number;
  endLayer: number;
  scrubSegIndex: number | null;
};
type TimerQuery = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

export type Recording = {
  variant: string;
  seconds: number;
  screen: { width: number; height: number; ratio: number };
  file: { lines: number; layers: number };
  shown: { from: number; to: number; partial: boolean }; // layers
  device?: { gpu: string; browser: string };
  gpuTimed: boolean;
  steps: [at: number, name: string][]; // of the routine
  paces: [at: number, fps: number][]; // the limit it found the device to need; 0 for none
  // Times in ms since the start.
  frames: number[]; // when the screen could show a new one
  draws: [at: number, cpu: number, gpu: number | null, lines: number, width: number, lighter: 0 | 1][];
  touches: [at: number, what: 'down' | 'up', fingers: number][];
  blocked: [at: number, ms: number][]; // the page did something else for over 50 ms
};
export type Summary = { fps: number; stutters: number; worst: number };

const round = (value: number) => Math.round(value * 10) / 10;

export function record(viewer: Viewer, canvas: HTMLCanvasElement, variant: string, withDevice: boolean) {
  const { stage } = viewer;
  const gl = stage.gl.getContext();
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQuery | null;
  const start = performance.now();
  const now = () => round(performance.now() - start);
  const box = canvas.getBoundingClientRect();
  const result: Recording = {
    variant,
    seconds: 0,
    screen: { width: Math.round(box.width), height: Math.round(box.height), ratio: devicePixelRatio },
    file: { lines: viewer.ir.segments.count, layers: viewer.ir.layers.length },
    shown: { from: viewer.startLayer, to: viewer.endLayer, partial: viewer.scrubSegIndex !== null },
    gpuTimed: !!timer,
    steps: [],
    paces: [],
    frames: [],
    draws: [],
    touches: [],
    blocked: [],
  };
  if (withDevice) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    result.device = {
      gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      browser: navigator.userAgent,
    };
  }

  const waiting: { query: WebGLQuery; draw: Recording['draws'][number] }[] = [];
  const collect = () => {
    while (waiting.length && gl.getQueryParameter(waiting[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query, draw } = waiting.shift()!;
      if (!gl.getParameter(timer!.GPU_DISJOINT_EXT))
        draw[2] = round(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    }
  };
  const render = stage.render;
  stage.render = () => {
    const query = timer && gl.createQuery();
    const at = now();
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    render.call(stage);
    if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
    const cpu = round(now() - at);
    let lines = 0,
      lighter: 0 | 1 = 0;
    for (const { visible, geometry } of viewer.chunkMeshes) {
      if (visible)
        lines += geometry.instanceCount && Number.isFinite(geometry.instanceCount) ? geometry.instanceCount : 0;
      if (geometry.rough) lighter = 1;
    }
    const draw: Recording['draws'][number] = [at, cpu, null, lines, canvas.width, lighter];
    result.draws.push(draw);
    const { pace } = learned();
    if (pace !== result.paces[result.paces.length - 1]?.[1]) result.paces.push([at, pace]);
    if (query) waiting.push({ query, draw });
  };

  let frame = requestAnimationFrame(function next() {
    result.frames.push(now());
    collect();
    frame = requestAnimationFrame(next);
  });
  const fingers = new Set<number>();
  const down = (event: PointerEvent) => {
    fingers.add(event.pointerId);
    result.touches.push([now(), 'down', fingers.size]);
  };
  const up = (event: PointerEvent) => {
    if (fingers.delete(event.pointerId)) result.touches.push([now(), 'up', fingers.size]);
  };
  canvas.addEventListener('pointerdown', down);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  let observer: PerformanceObserver | undefined;
  if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (entry.startTime >= start) result.blocked.push([round(entry.startTime - start), round(entry.duration)]);
    });
    observer.observe({ entryTypes: ['longtask'] });
  }

  const stop = () => {
    cancelAnimationFrame(frame);
    collect();
    for (const { query } of waiting) gl.deleteQuery(query);
    stage.render = render;
    canvas.removeEventListener('pointerdown', down);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    observer?.disconnect();
    result.seconds = round((performance.now() - start) / 1000);
    return result;
  };
  return { recording: result, stop };
}

// How it went while something moved. A screen shows a frame every
// 16 ms or less, so one that took 50 has skipped some.
export function summarize({ frames, draws, steps }: Recording): Summary {
  const moving = (at: number) => {
    let now = 'rest';
    for (const [when, name] of steps) if (when <= at) now = name;
    return !['rest', 'detail', 'end'].includes(now);
  };
  const shown = draws.map(([at]) => at).filter(moving);
  let time = 0,
    count = 0,
    stutters = 0,
    worst = 0;
  for (let i = 1; i < frames.length; i++) {
    if (!moving(frames[i])) continue;
    const gap = frames[i] - frames[i - 1];
    worst = Math.max(worst, gap);
    if (gap > 50) stutters++;
  }
  for (let i = 1; i < shown.length; i++) {
    const gap = shown[i] - shown[i - 1];
    if (gap > 500) continue; // from one step to another
    time += gap;
    count++;
  }
  return { fps: time ? Math.round((count * 1000) / time) : 0, stutters, worst: Math.round(worst) };
}
