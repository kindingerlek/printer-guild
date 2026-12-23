// Draws G-code as shaded beads of plastic without building a mesh for them. Each
// extruded line is four corners: the graphics card turns the strip to the camera
// and shades it as if it were round. That takes 28 bytes per line instead of
// hundreds, so big files keep their shading.
//
// Lines buried inside the part are left out while the layers around them are whole:
// `buried.ts` finds them.
//
// It plugs into ChestnutLabs' viewer by replacing one internal method, so the
// version in package.json is exact and test/gcode-preview.test.js checks the fit.
import * as THREE from 'three';
import { FeatureRole } from '@chestnutlabs/toolpath-core';
import { ToolpathRenderer } from '@chestnutlabs/gcode-renderer-three';
import { TRAVEL, WIPE } from './lineTypes';

const MOVES = { travel: TRAVEL, wipe: WIPE };
const WALLS = new Set([FeatureRole.Perimeter, FeatureRole.ExternalPerimeter]);
// One width for the whole file, in mm: a bit over a 0.4 nozzle's line, so neighbours
// touch, or more for thick layers, which take a bigger nozzle.
const beadWidth = (height) => Math.max(0.5, height * 1.35);

const vertexShader = `
attribute vec2 corner;
attribute vec3 from;
attribute vec3 to;
attribute vec4 tint; // a: 1 for walls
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
  // The viewer hides a line type by making its positions NaN.
  if (gl_InstanceID < shown.x || gl_InstanceID >= shown.y || isnan(from.x) || isnan(to.x)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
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
  vSquash = tint.a > 0.5 ? vec3(1.0, 1.0, 0.25) : vec3(0.25, 0.25, 1.0);
  vFar = vFront * vSquash;
  vAcross = corner.x;
  vTint = tint.rgb * tint.rgb;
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

function lineSet(positions) {
  const lines = new THREE.InstancedInterleavedBuffer(positions, 6);
  return {
    lines,
    from: new THREE.InterleavedBufferAttribute(lines, 3, 0),
    to: new THREE.InterleavedBufferAttribute(lines, 3, 3),
    tint: new THREE.InstancedBufferAttribute(new Uint8Array((positions.length / 6) * 4), 4, true),
  };
}

// The place in a sorted list of the first value that is at least `value`.
function firstFrom(list, value) {
  let low = 0;
  for (let high = list.length; low < high;) {
    const middle = (low + high) >> 1;
    if (list[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

// Takes what the viewer does to its own meshes (new colors, hidden types, a cut)
// and applies it per line.
export class BeadGeometry extends THREE.InstancedBufferGeometry {
  constructor(positions, height) {
    super();
    const count = positions.length / 6;
    this.shown = new Int32Array([0, count]);
    this.size = new THREE.Vector2(beadWidth(height), height);
    this.every = lineSet(positions);
    super.setAttribute('corner', corners);
    this.setIndex(strip);
    this.wanted = [0, count];
    this.whole = () => true; // whether buried lines may show
    this.refresh();
    const bead = this;
    this.lines = {
      array: positions,
      // Set when a line type is hidden or comes back, which uncovers buried lines.
      set needsUpdate(value) {
        bead.every.lines.needsUpdate = value;
        bead.refresh();
      },
    };
    const box = new THREE.Box3().setFromArray(positions);
    this.boundingBox = box;
    this.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    this.boundingSphere.radius += this.size.x;
  }
  // Makes a second set of lines without the buried ones, to draw when it will do.
  leaveOut(isBuried) {
    const { every } = this;
    const { array } = every.lines;
    this.kept = [];
    for (let i = 0; i < every.tint.count; i++) if (!isBuried(i)) this.kept.push(i);
    if (this.kept.length === every.tint.count) return;
    this.seen = lineSet(new Float32Array(this.kept.length * 6));
    const from = new Uint32Array(every.tint.array.buffer),
      to = new Uint32Array(this.seen.tint.array.buffer);
    this.kept.forEach((line, i) => {
      for (let c = 0; c < 6; c++) this.seen.lines.array[i * 6 + c] = array[line * 6 + c];
      to[i] = from[line];
    });
    this.refresh();
  }
  getAttribute(name) {
    return name === 'position' ? this.lines : super.getAttribute(name);
  }
  // Colors come as two RGB ends per line.
  setAttribute(name, attribute) {
    if (name !== 'color') return super.setAttribute(name, attribute);
    this.eachTint((tint, at, line) => {
      for (let c = 0; c < 3; c++) tint[at + c] = Math.round(Math.sqrt(attribute.array[line * 6 + c]) * 255); // keeps dark colors apart
    });
    return this;
  }
  markWalls(isWall) {
    this.eachTint((tint, at, line) => {
      tint[at + 3] = isWall(line) ? 255 : 0;
    });
  }
  eachTint(change) {
    const { every, seen, kept } = this;
    for (let i = 0; i < every.tint.count; i++) change(every.tint.array, i * 4, i);
    every.tint.needsUpdate = true;
    if (!seen) return;
    kept.forEach((line, i) => change(seen.tint.array, i * 4, line));
    seen.tint.needsUpdate = true;
  }
  setDrawRange(start, count) {
    this.wanted = [start, start + count];
    this.refresh();
  }
  refresh() {
    const few = this.seen && !this.whole();
    const { from, to, tint } = few ? this.seen : this.every;
    super.setAttribute('from', from);
    super.setAttribute('to', to);
    super.setAttribute('tint', tint);
    const [start, end] = few ? this.wanted.map((line) => firstFrom(this.kept, line)) : this.wanted;
    this.shown[0] = start;
    this.shown[1] = end;
    this.instanceCount = end;
  }
}

const seen = new THREE.Vector2();
const layerHeights = new WeakMap();

// The usual distance between layers, as the file doesn't give it per line.
export function layerHeight(ir) {
  let height = layerHeights.get(ir);
  if (height) return height;
  const steps = [];
  for (let i = 1; i < ir.layers.length; i++) {
    const step = ir.layers[i].z - ir.layers[i - 1].z;
    if (step > 0.03 && step < 1.5) steps.push(step);
  }
  steps.sort((a, b) => a - b);
  height = steps[steps.length >> 1] || 0.2;
  layerHeights.set(ir, height);
  return height;
}

function beadMesh(positions, height) {
  const geometry = new BeadGeometry(positions, height);
  const eye = new THREE.Vector3();
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    uniforms: {
      size: { value: geometry.size },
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
    mesh = beadMesh(new Float32Array([-1, 0, 0, 1, 0, 0]), 2);
    mesh.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6).fill(1), 3));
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

// Whether a chunk has one of the first or last layers shown. Nothing covers the
// outermost, and the next ones show through its gaps, or through a last layer that
// isn't whole.
function atTheEdge({ ir, startLayer, endLayer, scrubSegIndex }, chunk) {
  const cut = scrubSegIndex !== null && scrubSegIndex < ir.segments.count;
  const last = Math.min(endLayer, ir.layers.length - 1, cut ? ir.segments.layer[Math.max(0, scrubSegIndex)] : Infinity);
  const has = (layer) => chunk.layerStart <= layer && layer <= chunk.layerEnd;
  return [startLayer, startLayer + 1, last - 2, last - 1, last].some(has);
}

// Stops drawing the buried lines, a few chunks at a time to keep the page moving.
export async function leaveOutBuried(viewer, buried) {
  const { ir, hiddenFeatureRoles: hidden } = viewer;
  let pause = performance.now() + 8;
  for (const { geometry, userData } of viewer.chunkMeshes ?? []) {
    if (!(geometry instanceof BeadGeometry)) continue;
    if (performance.now() > pause) {
      await new Promise((resolve) => setTimeout(resolve));
      pause = performance.now() + 8;
      if (viewer.disposed || viewer.ir !== ir) return;
    }
    if (hidden.size) return; // its positions have gaps now
    geometry.leaveOut((i) => buried[userData.chunk.segIndices[i]]);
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

let ready;
// True once the viewer draws beads. False leaves it as it came, with its own tubes.
export function installBeads() {
  if (ready !== undefined) return ready;
  const viewer = ToolpathRenderer.prototype;
  const original = viewer.makeChunkMesh;
  ready = typeof original === 'function' && draws();
  if (ready)
    viewer.makeChunkMesh = function (chunk) {
      if (this.active !== 'tubes' || chunk.kind !== 'extrude') {
        const mesh = original.call(this, chunk);
        const color = MOVES[chunk.kind];
        if (color) mesh.material = new THREE.LineBasicMaterial({ color }); // as in the legend, however the print is colored
        return mesh;
      }
      const mesh = beadMesh(chunk.positions, layerHeight(this.ir));
      mesh.geometry.whole = () => this.hiddenFeatureRoles.size > 0 || atTheEdge(this, chunk);
      // Lines and beads take the same colors, so ask the viewer for its line.
      const line = original.call({ ir: this.ir, colorMode: this.colorMode, active: 'lines' }, chunk);
      mesh.geometry.setAttribute('color', line.geometry.getAttribute('color'));
      const { feature } = this.ir.segments;
      mesh.geometry.markWalls((i) => WALLS.has(feature[chunk.segIndices[i]]));
      line.geometry.dispose();
      line.material.dispose();
      return mesh;
    };
  return ready;
}
