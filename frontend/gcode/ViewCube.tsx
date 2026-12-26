import i18n from '../i18n';
import { useEffect, useRef } from 'react';

export type View = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';
type Vector = { x: number; y: number; z: number };

const FACES: [View, string][] = [
  ['front', 'Front'],
  ['back', 'Rear'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['top', 'Top'],
  ['bottom', 'Bottom'],
];

// The rotation that shows the cube as the camera sees the print. The scene has y
// up and CSS has y down.
export function cubeTransform({ position, target }: { position: Vector; target: Vector }) {
  const away = [position.x - target.x, position.y - target.y, position.z - target.z];
  const length = Math.hypot(...away) || 1;
  const [bx, by, bz] = away.map((value) => value / length);
  // Right is level; straight from above or below, x stays to the right.
  const level = Math.hypot(bx, bz);
  const [rx, rz] = level > 1e-3 ? [bz / level, -bx / level] : [1, 0];
  const up = [by * rz, bz * rx - bx * rz, -by * rx];
  const m = [rx, -up[0], bx, 0, 0, up[1], -by, 0, rz, -up[2], bz, 0, 0, 0, 0, 1];
  return `matrix3d(${m.map((value) => value.toFixed(4)).join()})`;
}

// Turns with the print; each face shows the print from that side.
export function ViewCube(props: {
  camera: () => { position: Vector; target: Vector } | null;
  onView: (view: View) => void;
}) {
  const cube = useRef<HTMLDivElement>(null);
  const camera = useRef(props.camera);
  camera.current = props.camera;
  useEffect(() => {
    let frame = 0;
    let shown = '';
    const follow = () => {
      const state = camera.current();
      const next = state ? cubeTransform(state) : '';
      if (next && next !== shown && cube.current) cube.current.style.transform = shown = next;
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="view-cube" role="group" aria-label={i18n.t('View')}>
      <div ref={cube}>
        {FACES.map(([view, label]) => (
          <button key={view} type="button" className={view} onClick={() => props.onView(view)}>
            {i18n.t(label)}
          </button>
        ))}
      </div>
    </div>
  );
}
