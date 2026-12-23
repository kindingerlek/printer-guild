import { useEffect, useRef, useState } from 'react';
import { segmentsCompletedAtTime } from '@chestnutlabs/toolpath-core';
import type { PreviewIR } from './layout';

export const SPEEDS = [10, 60, 300, 1000];

// The layers shown, the place in the last one, and playing through them.
// `seconds` is the slicer's estimate: the time worked out from the lines leaves
// out acceleration, so it's stretched to match.
export function usePlayback(ir: PreviewIR | undefined, seconds?: number) {
  const [first, setFirst] = useState(1);
  const [last, setLast] = useState(1);
  const [step, setStep] = useState<number | null>(null); // null: the whole layer
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);
  const clock = useRef(0); // ms, before stretching

  const ms = ir?.layout?.ms; // when each line ends
  const total = ms?.[ms.length - 1];
  const stretch = total && seconds ? (seconds * 1000) / total : 1;
  const layers = ir?.layers ?? [];
  const layer = layers[last - 1];
  const steps = layer ? layer.segEnd - layer.segStart + 1 : 0;
  const timeAt = (number: number, at: number | null) => {
    const { segStart, segEnd } = layers[number - 1];
    const line = at === null ? segEnd : segStart + at - 1;
    return line < 0 ? 0 : (ms?.[line] ?? 0);
  };

  const go = (to: { first?: number; last?: number; step?: number | null }) => {
    const top = to.last ?? last;
    const at = to.step !== undefined ? to.step : top === last ? step : null;
    setFirst(Math.min(to.first ?? first, top));
    setLast(top);
    setStep(at);
    if (layers[top - 1]) clock.current = timeAt(top, at);
  };

  useEffect(() => {
    setFirst(1);
    setLast(Math.max(1, ir?.layers.length ?? 1));
    setStep(null);
    setPlaying(false);
  }, [ir]);

  useEffect(() => {
    if (!playing || !ir || !ms) return;
    let frame = 0;
    let before = performance.now();
    const next = (now: number) => {
      // A tab in the background stops drawing; carry on from where it was.
      clock.current += (Math.min(250, Math.max(0, now - before)) * speed) / stretch;
      before = now;
      const end = ir.layers.length;
      if (clock.current >= ms[ir.layers[end - 1].segEnd]) {
        setLast(end);
        setStep(null);
        setPlaying(false);
        return;
      }
      const line = segmentsCompletedAtTime(ms as unknown as Float64Array, clock.current);
      let low = 0;
      for (let high = end - 1; low < high;) {
        const middle = (low + high + 1) >> 1;
        if (ir.layers[middle].segStart <= line) low = middle;
        else high = middle - 1;
      }
      const { segStart, segEnd } = ir.layers[low];
      setLast(low + 1);
      setStep(Math.min(segEnd, line) - segStart + 1);
      frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [playing, ir, ms, speed, stretch]);

  const toggle = () => {
    // From the end, play again from the first layer shown.
    if (!playing && last === layers.length && (step === null || step >= steps)) go({ last: first, step: 1 });
    setPlaying(!playing);
  };
  const elapsed = layer && seconds ? (timeAt(last, step) * stretch) / 1000 : undefined;
  return { first, last, step, steps, layer, layers: layers.length, elapsed, playing, speed, setSpeed, toggle, go };
}
export type Playback = ReturnType<typeof usePlayback>;
