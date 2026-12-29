// Moves the preview as a hand would, always the same way, so that recordings can be
// compared. The path follows the clock: late frames skip part of it, as with a real
// finger, and don't make it longer.
import type { Recording, Viewer } from './record';

type Point = [x: number, y: number]; // from the middle of the canvas, in its widths
type Path = (part: number) => Point[]; // from 0 to 1

const DETAIL = 4000; // ms to wait for the details at most
const pinch = (from: number, to: number): Path => {
  return (part) => {
    const half = (from + (to - from) * part) / 2;
    return [
      [-half, half / 3],
      [half, -half / 3],
    ];
  };
};
const circle: Path = (part) => [[0.25 * Math.sin(part * 4 * Math.PI), 0.08 * Math.sin(part * 2 * Math.PI)]];
const swipe =
  (way: 1 | -1): Path =>
  (part) => [[way * (part - 0.5) * 0.5, 0.03 * part]];
const pan: Path = (part) => {
  const x = 0.15 * Math.sin(part * 2 * Math.PI),
    y = 0.1 * Math.sin(part * 4 * Math.PI);
  return [
    [x - 0.12, y],
    [x + 0.12, y],
  ];
};

// The viewer's own sliders: see playback.ts.
export type Go = (to: { first?: number; last?: number; step?: number | null }) => void;

export class Stopped extends Error {}

export async function perform(
  viewer: Viewer,
  canvas: HTMLCanvasElement,
  go: Go,
  recording: Recording,
  signal: AbortSignal
) {
  const start = performance.now();
  const now = () => performance.now() - start;
  const step = (name: string) => recording.steps.push([Math.round(now()), name]);
  const check = () => {
    // Nothing is drawn with the screen off, or in another tab.
    if (signal.aborted || document.hidden) throw new Stopped();
  };
  const frame = async () => {
    await new Promise(requestAnimationFrame);
    check();
  };
  const wait = async (ms: number) => {
    for (const end = now() + ms; now() < end;) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(50, end - now())));
      check();
    }
  };

  const send = (type: string, id: number, [x, y]: Point) => {
    const box = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1000 + id,
        pointerType: 'touch',
        isPrimary: id === 0,
        clientX: box.left + box.width * (0.5 + x),
        clientY: box.top + box.height / 2 + box.width * y,
        bubbles: true,
        cancelable: true,
      })
    );
  };
  let down: Point[] = [];
  const lift = () => {
    const points = down;
    down = [];
    points.forEach((point, id) => send('pointerup', id, point));
  };
  const gesture = async (name: string, ms: number, path: Path) => {
    step(name);
    down = path(0);
    down.forEach((point, id) => send('pointerdown', id, point));
    for (const from = now(); now() - from < ms;) {
      await frame();
      down = path(Math.min(1, (now() - from) / ms));
      down.forEach((point, id) => send('pointermove', id, point));
    }
    lift();
  };
  const detail = async (then = 500) => {
    step('detail');
    const from = recording.draws.length;
    const came = () => recording.draws.slice(from).some(([, , , , , lighter]) => !lighter);
    for (const end = now() + DETAIL; !came() && now() < end;) await frame();
    step('rest');
    await wait(then);
  };

  const slide = async (name: string, ms: number, move: (part: number) => void) => {
    step(name);
    for (const from = now(); now() - from < ms;) {
      await frame();
      move(Math.min(1, (now() - from) / ms));
    }
  };
  const { layers } = viewer.ir;
  const middle = Math.max(1, Math.round(layers.length / 2));
  const lines = layers[middle - 1].segEnd - layers[middle - 1].segStart + 1;

  // The browser only captures pointers of its own.
  canvas.setPointerCapture = canvas.releasePointerCapture = () => {};
  canvas.style.pointerEvents = 'none'; // a real finger would get in the way
  try {
    await wait(500);
    await gesture('turn', 3000, circle);
    await detail();
    await gesture('zoom in', 2000, pinch(0.2, 0.7));
    await detail();
    await gesture('turn near', 2500, circle);
    await gesture('move', 2500, pan);
    await detail();
    await gesture('zoom out', 2000, pinch(0.7, 0.2));
    await detail();
    for (let i = 0; i < 6; i++) {
      await gesture('swipe', 350, swipe(i % 2 ? -1 : 1));
      await wait(200);
    }
    await detail(100);
    await gesture('turn right after the details', 1500, circle);
    await detail();
    await slide('layers down', 2500, (part) =>
      go({ last: Math.round(layers.length + (middle - layers.length) * part) })
    );
    step('rest');
    await wait(1000);
    await gesture('turn at a layer', 2000, circle);
    await detail();
    await slide('along the layer', 3000, (part) => go({ step: Math.max(1, Math.round(lines * part)) }));
    go({ step: Math.max(1, lines >> 1) });
    step('rest');
    await wait(1000);
    await gesture('turn at half a layer', 2000, circle);
    await detail();
    await slide('layers up', 2500, (part) =>
      go({ last: Math.round(middle + (layers.length - middle) * part), step: null })
    );
    step('rest');
    await wait(1000);
    step('end');
  } finally {
    lift();
    delete (canvas as Partial<HTMLCanvasElement>).setPointerCapture;
    delete (canvas as Partial<HTMLCanvasElement>).releasePointerCapture;
    canvas.style.pointerEvents = '';
  }
}
