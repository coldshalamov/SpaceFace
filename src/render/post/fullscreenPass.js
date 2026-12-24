import * as THREE from 'three';

export const FULLSCREEN_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Clipping this triangle gives [0,1] UVs at the viewport edges, without
// splitting pixel quads along a diagonal. Each owner disposes its own geometry.
export function fullscreenTriangle(withUv = true) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  if (withUv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0,0, 2,0, 0,2], 2));
  return geometry;
}

// With positive clip w the projected box lies inside its corners' convex hull.
// A box crossing the eye needs the full viewport. Callers expand for any
// additional filter footprint after including all of their boxes.
export function extendProjectedBox(bounds, projection, corner, x, y, z, rx, ry, rz) {
  for (let k = 0; k < 8; k++) {
    corner.set(x + (k & 1 ? rx : -rx), y + (k & 2 ? ry : -ry),
      z + (k & 4 ? rz : -rz), 1).applyMatrix4(projection);
    if (!(corner.w > 0.0001)) return false;
    const u = 0.5 + 0.5 * corner.x / corner.w, v = 0.5 + 0.5 * corner.y / corner.w;
    bounds.x = Math.min(bounds.x, u);
    bounds.y = Math.min(bounds.y, v);
    bounds.z = Math.max(bounds.z, u);
    bounds.w = Math.max(bounds.w, v);
  }
  return true;
}

// A full overwrite needs no clear. An additive upsample must keep its destination.
export function drawFullscreen(renderer, scene, camera) {
  const info = renderer.info;
  const previousFrame = info?.render?.frame;
  const previousCalls = info?.render?.calls;
  const previousAutoClear = renderer.autoClear;
  renderer.autoClear = false;
  try {
    const result = typeof renderer.renderQuadPass === 'function'
      ? renderer.renderQuadPass(scene, camera)
      : renderer.render(scene, camera);
    if (result === false) return false;
    // A declined draw leaves stale pixels. Never count a prior pass's calls.
    if (!Number.isFinite(previousFrame) || !Number.isFinite(previousCalls)) return true;
    return info.render.frame > previousFrame
      && info.render.calls > (info.autoReset === true ? 0 : previousCalls);
  } finally {
    renderer.autoClear = previousAutoClear;
  }
}

export class FullscreenPass {
  constructor(material, withUv = true) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();
    this.scene.userData.spacefaceFullscreenPass = true;
    this.mesh = new THREE.Mesh(fullscreenTriangle(withUv), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = this.camera.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
  }

  render(renderer, material, target) {
    this.mesh.material = material;
    renderer.setRenderTarget(target || null);
    return drawFullscreen(renderer, this.scene, this.camera);
  }

  dispose() {
    this.mesh.geometry.dispose(); // Materials belong to the caller.
  }
}
