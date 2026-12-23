// A see-through cone in the G-code viewer, with its tip where the nozzle would be.
import * as THREE from 'three';
import { MoveKind } from '@chestnutlabs/toolpath-core';

// Where the nozzle is after a line. Without one, where the layer's last plastic
// ends: what follows is often a move away, to the next layer or to park.
export function nozzleAt(ir, layer, line) {
  const { kind, x1, y1, z1 } = ir.segments;
  let at = line ?? layer.segEnd - 1;
  if (line == null) while (at > layer.segStart && !(kind[at] & MoveKind.Extrude)) at--;
  return [x1[at], y1[at], z1[at]];
}

const cones = new WeakMap();

// `point` in printer coordinates, or null to hide it. Seen at the next drawing.
export function showNozzle(viewer, ir, point) {
  if (!viewer?.root) return; // an internal of the viewer library, like the one beads.js uses
  let cone = cones.get(viewer);
  if (!cone) {
    if (!point) return;
    const geometry = new THREE.ConeGeometry(0.4, 1, 32).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
    const material = new THREE.MeshLambertMaterial({
      color: '#2f7df6',
      emissive: '#1f5fd0',
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    cone = new THREE.Mesh(geometry, material);
    cone.name = 'nozzle';
    cones.set(viewer, cone);
    viewer.root.add(cone);
  }
  cone.visible = !!point;
  if (point) {
    const { min, max } = ir.modelBounds ?? ir.bounds;
    const size = Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) * 0.09;
    cone.scale.setScalar(Math.min(25, Math.max(5, size || 0)));
    cone.position.fromArray(point);
  }
}

export function removeNozzle(viewer) {
  const cone = viewer && cones.get(viewer);
  if (!cone) return;
  cone.removeFromParent();
  cone.geometry.dispose();
  cone.material.dispose();
  cones.delete(viewer);
}
