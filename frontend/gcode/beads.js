// Draws G-code as shaded beads of plastic without building a mesh for them. Each
// extruded line is four corners: the graphics card turns the strip to the camera
// and shades it as if it were round. That takes 16 bytes per line instead of
// hundreds, so big files keep their shading.
//
// Most lines don't need drawing: those hidden inside the part (cover.ts), and the
// short ones that look like one from afar (layout.ts). Groups of lines at a cut are
// drawn whole.
//
// It plugs into ChestnutLabs' viewer by replacing some internal methods, so the
// version in package.json is exact and test/gcode-preview.test.js checks the fit.
import * as THREE from 'three';
import { FeatureRole } from '@chestnutlabs/toolpath-core';
import { ToolpathRenderer } from '@chestnutlabs/gcode-renderer-three';
import { beadWidth, layerHeight } from './bead';
import { TOLERANCE, layOut } from './layout';
import { TRAVEL, WIPE } from './lineTypes';

const MOVES = { travel: TRAVEL, wipe: WIPE };
const COLORS = 64;

const vertexShader = `
attribute vec2 corner;
attribute vec3 start; // 0 to 1 in the group's box
attribute vec3 end;
attribute vec2 ids; // its type + 256 * its tool, and the filament changes before it
uniform vec3 origin;
uniform vec3 span;
uniform vec3 colors[COLORS];
uniform int colorBy; // 0 one color, 1 type, 2 tool, 3 filament changes
uniform int hidden; // a bit per type
uniform vec2 size;
uniform ivec2 shown;
uniform vec3 eye;
uniform float viewHeight;
varying vec3 vSide;
varying vec3 vFront;
varying vec3 vFar;
varying vec3 vTint;
varying float vAcross;
varying float vRound;
varying vec3 vEye;
varying vec3 vSquash;
void main() {
  int role = int(mod(ids.x, 256.0));
  if (gl_InstanceID < shown.x || gl_InstanceID >= shown.y || ((hidden >> role) & 1) == 1) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 from = origin + start * span;
  vec3 to = origin + end * span;
  vec3 along = to - from;
  float len = length(along);
  along = len > 1e-6 ? along / len : vec3(1.0, 0.0, 0.0);
  vec3 at = corner.y < 0.0 ? from : to;
  vec3 side = cross(along, normalize(eye - at));
  float turned = length(side);
  side = turned > 1e-4 ? side / turned : vec3(1.0, 0.0, 0.0);
  float halfWidth = 0.5 * length(vec2(size.x * length(side.xy), size.y * side.z));
  vec3 p = at + side * corner.x * halfWidth + along * corner.y * min(size.x * 0.25, len);
  p.z -= size.y * 0.5; // the nozzle is at the top of the bead
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  // Layers thinner than a couple of pixels would shimmer. Those are shaded as the
  // surface they make up: upright for walls, level for the rest.
  float pixels = size.y * projectionMatrix[1][1] * viewHeight * 0.5 / max(gl_Position.w, 1e-6);
  vRound = smoothstep(1.0, 3.0, pixels);
  vEye = eye - p;
  vSide = side;
  vFront = cross(side, along);
  vSquash = role == PERIMETER || role == OUTER ? vec3(1.0, 1.0, 0.25) : vec3(0.25, 0.25, 1.0);
  vFar = vFront * vSquash;
  vAcross = corner.x;
  int key = colorBy == 1 ? role : colorBy == 2 ? int(ids.x / 256.0) : colorBy == 3 ? int(ids.y) : 0;
  vTint = colors[key % COLORS];
}`;

const fragmentShader = `
varying vec3 vSide;
varying vec3 vFront;
varying vec3 vFar;
varying vec3 vTint;
varying float vAcross;
varying float vRound;
varying vec3 vEye;
varying vec3 vSquash;
const vec3 KEY = vec3(-0.40, -0.50, 0.77);
const vec3 FILL = vec3(0.74, 0.64, 0.21);
void main() {
  vec3 near = vSide * vAcross + vFront * sqrt(max(0.0, 1.0 - vAcross * vAcross));
  vec3 n = normalize(mix(normalize(vFar), near, vRound));
  float light = 0.23 + 0.66 * max(dot(n, KEY), 0.0) + 0.24 * max(dot(n, FILL), 0.0);
  // A soft shine, as plastic has. Its lamp is above the camera's left shoulder, to
  // show from every side. Round beads always have a spot that catches it, so the
  // surface they make up does too, whatever the lamp's height.
  vec3 toEye = normalize(vEye);
  vec3 lamp = normalize(toEye + vec3(toEye.y, -toEye.x, 0.0) * 0.6 + vec3(0.0, 0.0, 0.7));
  vec3 halfway = normalize(toEye + lamp);
  halfway = normalize(mix(halfway * vSquash, halfway, vRound));
  float shine = pow(max(dot(n, halfway), 0.0), mix(22.0, 30.0, vRound)) * mix(0.05, 0.13, vRound);
  gl_FragColor = vec4(vTint * light + shine, 1.0);
  #include <colorspace_fragment>
}`;

const corners = new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2);
const strip = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 1, 3, 2]), 1);

// The lines of a group. The viewer sees it as one of its own meshes and tells it
// which of them to show.
class BeadGeometry extends THREE.InstancedBufferGeometry {
  constructor(ir, group, situation) {
    super();
    this.ir = ir;
    this.group = group;
    this.situation = situation; // what's shown of the print: see situationOf
    this.cover = null;
    this.near = false;
    this.shown = new Int32Array(2);
    this.wanted = [0, group.lines.length];
    const [x0, y0, z0, x1, y1, z1] = group.box;
    this.origin = new THREE.Vector3(x0, y0, z0);
    this.span = new THREE.Vector3(x1 - x0 || 1, y1 - y0 || 1, z1 - z0 || 1);
    this.boundingBox = new THREE.Box3(this.origin.clone(), new THREE.Vector3(x1, y1, z1));
    this.boundingSphere = this.boundingBox.getBoundingSphere(new THREE.Sphere());
    this.boundingSphere.radius += 1;
    this.setAttribute('corner', corners);
    this.setIndex(strip);
    this.refresh();
  }
  setDrawRange(start, count) {
    this.wanted = [start, start + count];
    this.refresh();
  }
  setCover(cover) {
    this.cover = cover;
    this.far = this.close = null;
    this.refresh();
  }
  setNear(near) {
    this.near = near;
    this.refresh();
  }
  refresh() {
    const [start, end] = this.wanted;
    const { bare, whole } = this.situation();
    if (bare || start > 0 || end < this.group.lines.length) {
      this.use((this.all ??= this.pack(null, null)), start, end);
      return;
    }
    this.all = null;
    if (!this.near) this.close = null;
    const set = this.near
      ? (this.close ??= this.pack(null, this.cover))
      : (this.far ??= this.pack(this.group.joined, this.cover));
    this.use(set, 0, whole ? set.outside : set.count);
  }
  use(set, start, end) {
    this.setAttribute('start', set.start);
    this.setAttribute('end', set.end);
    this.setAttribute('ids', set.ids);
    this.shown[0] = start;
    this.shown[1] = end;
    this.instanceCount = end;
    this._maxInstanceCount = undefined; // three.js keeps the first set's, which can be shorter
  }
  // Puts lines in the form the graphics card takes: joined ones or all, without the
  // buried ones, and last those only seen once the print is cut.
  pack(joined, cover) {
    const { lines } = this.group;
    const { x0, y0, z0, x1, y1, z1, feature, tool } = this.ir.segments;
    const { colorChanges } = this.ir;
    const total = joined ? joined.length - 1 : lines.length;
    const degree = (n) => {
      if (!cover) return 0;
      if (!joined) return cover[n];
      let least = 2;
      for (let i = joined[n]; i < joined[n + 1] && least; i++) least = Math.min(least, cover[i]);
      return least;
    };
    const degrees = new Uint8Array(total);
    const counts = [0, 0, 0];
    for (let n = 0; n < total; n++) counts[(degrees[n] = degree(n))]++;
    const count = counts[0] + counts[1];
    const data = new Uint16Array(count * 8);
    const next = [0, counts[0]];
    const { origin, span } = this;
    const sx = 65535 / span.x,
      sy = 65535 / span.y,
      sz = 65535 / span.z;
    let swaps = 0;
    for (let n = 0; n < total; n++) {
      if (degrees[n] === 2) continue;
      const a = lines[joined ? joined[n] : n],
        b = joined ? lines[joined[n + 1] - 1] : a;
      while (swaps < colorChanges.length && colorChanges[swaps].segIndex <= a) swaps++;
      const at = next[degrees[n]]++ * 8;
      data[at] = (x0[a] - origin.x) * sx + 0.5;
      data[at + 1] = (y0[a] - origin.y) * sy + 0.5;
      data[at + 2] = (z0[a] - origin.z) * sz + 0.5;
      data[at + 3] = (x1[b] - origin.x) * sx + 0.5;
      data[at + 4] = (y1[b] - origin.y) * sy + 0.5;
      data[at + 5] = (z1[b] - origin.z) * sz + 0.5;
      data[at + 6] = feature[a] + 256 * Math.min(tool[a], 255);
      data[at + 7] = swaps;
    }
    const buffer = new THREE.InstancedInterleavedBuffer(data, 8);
    return {
      count,
      outside: counts[0],
      start: new THREE.InterleavedBufferAttribute(buffer, 3, 0, true),
      end: new THREE.InterleavedBufferAttribute(buffer, 3, 3, true),
      ids: new THREE.InterleavedBufferAttribute(buffer, 2, 6),
    };
  }
}

const seen = new THREE.Vector2();
const newPaint = () => ({
  colors: { value: Array.from({ length: COLORS }, () => new THREE.Vector3(1, 1, 1)) },
  colorBy: { value: 0 },
  hidden: { value: 0 },
});

function beadMesh(ir, group, paint, situation) {
  const geometry = new BeadGeometry(ir, group, situation);
  const height = layerHeight(ir);
  const eye = new THREE.Vector3();
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: { COLORS, PERIMETER: FeatureRole.Perimeter, OUTER: FeatureRole.ExternalPerimeter },
    side: THREE.DoubleSide,
    uniforms: {
      ...paint, // shared, so one change recolors every group
      origin: { value: geometry.origin },
      span: { value: geometry.span },
      size: { value: new THREE.Vector2(beadWidth(height), height) },
      shown: { value: geometry.shown },
      eye: { value: eye },
      viewHeight: { value: 1 },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.drawUnitsPerSegment = 1;
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    mesh.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld));
    material.uniforms.viewHeight.value = renderer.getDrawingBufferSize(seen).y;
    material.uniformsNeedUpdate = true;
  };
  return mesh;
}

// Draws one bead off screen: some devices refuse a shader that others accept.
function draws() {
  let renderer, mesh;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
    renderer.setSize(8, 8, false);
    let failed = false;
    renderer.debug.onShaderError = () => {
      failed = true;
    };
    const segments = { x0: [-1], y0: [0], z0: [0], x1: [1], y1: [0], z1: [0], feature: [0], tool: [0] };
    mesh = beadMesh(
      { segments, layers: [], colorChanges: [] },
      { lines: [0], joined: [0, 1], box: [-1, 0, 0, 1, 0, 0] },
      newPaint(),
      () => ({ bare: false, whole: true })
    );
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
    camera.position.z = 2;
    camera.updateMatrixWorld();
    renderer.render(new THREE.Scene().add(mesh), camera);
    return !failed;
  } catch {
    return false;
  } finally {
    mesh?.geometry.dispose();
    mesh?.material.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}

// Whether a group shows all its lines (a type is hidden, or it has one of the first
// or last layers shown: nothing covers the outermost, and the next ones show through
// its gaps, or through a last layer that isn't whole), and whether the print is whole.
function situationOf({ ir, startLayer, endLayer, scrubSegIndex, hiddenFeatureRoles }, group) {
  const end = ir.layers.length - 1;
  const cut = scrubSegIndex !== null && scrubSegIndex < ir.segments.count - 1;
  const last = Math.min(endLayer, end, cut ? ir.segments.layer[Math.max(0, scrubSegIndex)] : Infinity);
  const has = (layer) => group.layerStart <= layer && layer <= group.layerEnd;
  return {
    bare: hiddenFeatureRoles.size > 0 || [startLayer, startLayer + 1, last - 2, last - 1, last].some(has),
    whole: startLayer <= 0 && last === end && !cut,
  };
}

const beadsOf = (viewer) => (viewer?.chunkMeshes ?? []).filter((mesh) => mesh.geometry instanceof BeadGeometry);
// Spends a few ms at a time on something for each group, to keep the page moving.
const SLICE = 6;

// Takes in which lines are hidden, for a file that was just read.
export async function setCover(viewer, cover) {
  const { ir } = viewer ?? {};
  if (!ir?.layout) return;
  ir.layout.cover = cover;
  let pause = performance.now() + SLICE;
  for (const { geometry } of beadsOf(viewer)) {
    if (performance.now() > pause) {
      await new Promise((resolve) => setTimeout(resolve));
      pause = performance.now() + SLICE;
      if (viewer.disposed || viewer.ir !== ir || ir.layout.cover !== cover) return;
    }
    geometry.setCover(cover[ir.layout.groups.indexOf(geometry.group)]);
  }
}

// Before each drawing: groups near enough to tell joined lines from the real ones
// get the real ones.
const eye = new THREE.Vector3();
function chooseDetail(viewer, renderer, camera) {
  const canvas = renderer.domElement;
  // Not the drawing's own height, which drops while the camera moves.
  const height = canvas.clientHeight * devicePixelRatio || canvas.height;
  const scale = 2 / (camera.projectionMatrix.elements[5] * height);
  const stop = performance.now() + SLICE;
  for (const mesh of beadsOf(viewer)) {
    const { geometry } = mesh;
    if (!mesh.visible) continue;
    mesh.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld));
    const pixel = camera.isPerspectiveCamera ? scale * geometry.boundingBox.distanceToPoint(eye) : scale;
    const near = pixel < TOLERANCE * (geometry.near ? 2.6 : 2); // not back and forth at the limit
    if (near === geometry.near) continue;
    if (performance.now() > stop) {
      requestAnimationFrame(() => viewer.disposed || viewer.render()); // the rest
      return;
    }
    geometry.setNear(near);
  }
}

// Runs changes to what the viewer shows, each of which draws the print, and draws
// it once. With `moving`, at the lower resolution it uses while turning.
export function drawOnce(viewer, moving, change) {
  if (!viewer) return change();
  viewer.render = () => {};
  try {
    change();
  } finally {
    delete viewer.render;
  }
  const quality = viewer.stage?.interactionQuality;
  if (moving && quality) quality.onFrame();
  else viewer.render();
}
// Back to full resolution.
export const settle = (viewer) => viewer?.stage?.interactionQuality?.settle();

const paints = new WeakMap();
function paint(viewer) {
  let paint = paints.get(viewer);
  if (!paint) paints.set(viewer, (paint = newPaint()));
  const mode = viewer.colorMode;
  const { palette = [], fallback = [0.6, 0.6, 0.6] } = mode;
  const by = { feature: 1, tool: 2, colorChange: 3 }[mode.mode] ?? 0;
  paint.colorBy.value = by;
  paint.colors.value.forEach((color, i) => {
    const place = by === 1 ? i - 1 : i; // the first type is the unknown one
    color.fromArray(by === 0 ? mode.color : (place >= 0 && palette[place % palette.length]) || fallback);
  });
  return paint;
}

// A group as the viewer knows it. It asks for positions only to draw plain lines.
const chunkOf = (ir, group) => ({
  kind: group.kind,
  layerStart: group.layerStart,
  layerEnd: group.layerEnd,
  count: group.lines.length,
  segIndices: group.lines,
  group,
  get positions() {
    const { x0, y0, z0, x1, y1, z1 } = ir.segments;
    const positions = new Float32Array(group.lines.length * 6);
    group.lines.forEach((i, n) => positions.set([x0[i], y0[i], z0[i], x1[i], y1[i], z1[i]], n * 6));
    return positions;
  },
});
const nothing = {
  segments: { count: 0, kind: [], x0: [], y0: [], z0: [], x1: [], y1: [], z1: [] },
  layers: [],
};

let ready;
// True once the viewer draws beads. False leaves it as it came, with its own tubes.
export function installBeads() {
  if (ready !== undefined) return ready;
  const viewer = ToolpathRenderer.prototype;
  const { startBuild, makeChunkMesh, applyFeatureVisibilityToMesh, setColorMode } = viewer;
  ready =
    [startBuild, makeChunkMesh, applyFeatureVisibilityToMesh, setColorMode].every((m) => typeof m === 'function') &&
    draws();
  if (!ready) return ready;
  // The groups come ready with the file: have the viewer start on nothing, then hand them over.
  viewer.startBuild = function (ir) {
    if (this.requestedQuality !== 'tubes' || this.qualityMode !== 'full') return startBuild.call(this, ir);
    ir.layout ??= layOut(ir);
    startBuild.call(this, nothing);
    const chunks = ir.layout.groups.map((group) => chunkOf(ir, group));
    this.buildResult = {
      chunks,
      decimationApplied: 1,
      travelHidden: false,
      totalSegmentsIncluded: chunks.reduce((sum, { count }) => sum + count, 0),
      skippedNonFinite: ir.layout.skipped,
    };
    this.pendingChunks = [...chunks];
    paint(this);
    let scene = this.root;
    while (scene?.parent) scene = scene.parent;
    if (scene) scene.onBeforeRender = (renderer, _scene, camera) => chooseDetail(this, renderer, camera);
  };
  viewer.makeChunkMesh = function (chunk) {
    if (this.active !== 'tubes' || !chunk.group?.joined) {
      const mesh = makeChunkMesh.call(this, chunk);
      const color = MOVES[chunk.kind];
      if (color) mesh.material = new THREE.LineBasicMaterial({ color }); // as in the legend, however the print is colored
      return mesh;
    }
    const { layout } = this.ir;
    const mesh = beadMesh(this.ir, chunk.group, paints.get(this), () => situationOf(this, chunk.group));
    if (layout.cover) mesh.geometry.setCover(layout.cover[layout.groups.indexOf(chunk.group)]);
    return mesh;
  };
  viewer.applyFeatureVisibilityToMesh = function (mesh, chunk) {
    if (!(mesh.geometry instanceof BeadGeometry)) return applyFeatureVisibilityToMesh.call(this, mesh, chunk);
    paints.get(this).hidden.value = [...this.hiddenFeatureRoles].reduce((bits, role) => bits | (1 << role), 0);
    mesh.geometry.refresh();
  };
  // Beads look their color up, so there's nothing to rewrite.
  viewer.setColorMode = function (mode) {
    if (!beadsOf(this).length) return setColorMode.call(this, mode);
    let done;
    drawOnce(this, false, () => {
      Object.defineProperty(this, 'chunkMeshes', { value: [], configurable: true });
      try {
        done = setColorMode.call(this, mode);
      } finally {
        delete this.chunkMeshes;
      }
      paint(this);
    });
    return done;
  };
  return ready;
}
