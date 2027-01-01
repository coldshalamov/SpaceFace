import * as THREE from 'three';
import { createDynamicStream, publishDynamicPrefix } from '../dynamicBufferRanges.js';
import { readWorldRasterSize } from '../worldRaster.js';

export const DISTORTION_CAPACITY = 64;
export const DISTORTION_MODE = Object.freeze({ IMPULSE: 0, LENS: 1, FRONT: 2 });
export const POWER_LENS_MAX_PIXELS = 34;

const VERTEX_SHADER = /* glsl */`
  attribute vec3 aPos;
  attribute float aRadius;
  attribute float aStrength;
  attribute vec4 aShape; // mode, maximum output pixels, arc start, open arc span
  attribute float aWidth;
  varying vec2 vUv;
  varying float vStrength;
  varying vec4 vShape;
  varying float vWidth;
  varying vec2 vScreenRay;
  void main() {
    vUv = uv; vStrength = aStrength; vShape = aShape;
    vWidth = aWidth / max(aRadius, 0.001);
    vec4 centerView = modelViewMatrix * vec4(aPos, 1.0);
    vec4 viewPosition = centerView;
    if (aShape.x > 1.5) {
      vec2 plane = (uv - 0.5) * aRadius * 2.0;
      viewPosition = modelViewMatrix * vec4(aPos + vec3(plane.x, 0.0, plane.y), 1.0);
    } else {
      viewPosition.xy += (uv - 0.5) * aRadius * 2.0;
    }
    gl_Position = projectionMatrix * viewPosition;
    vec4 centerClip = projectionMatrix * centerView;
    vScreenRay = gl_Position.xy / gl_Position.w - centerClip.xy / centerClip.w;
  }
`;

const FRAGMENT_SHADER = /* glsl */`
  uniform float uTime;
  uniform vec2 uResolution;
  varying vec2 vUv;
  varying float vStrength;
  varying vec4 vShape;
  varying float vWidth;
  varying vec2 vScreenRay;
  void main() {
    vec2 d = vUv * 2.0 - 1.0;
    float r = length(d);
    if (r > 1.0) discard;
    if (vShape.x > 0.5) {
      vec2 radial = r > 0.00001 ? d / r : vec2(0.0);
      // Smooth gravitational-well bend: peaks strongly in the inner/mid throat (r ~ 0.33) and
      // vanishes smoothly at r = 0 and r = 1 so straight floor seams bend clearly inward with
      // zero circular edge cliff.
      float profile = pow(max(r, 0.0001), 0.72) * pow(max(1.0 - r, 0.0), 1.45) * 3.973;
      vec2 dir = radial * (1.0 + 0.08 * sin(r * 14.0 + uTime * 4.5))
        + vec2(-radial.y, radial.x) * (0.20 * (1.0 - r));
      float alpha = 1.0;
      if (vShape.x > 1.5) {
        float phase = mod(atan(d.y,d.x) - vShape.z + 12.5663706144, 6.2831853072);
        if (phase > vShape.w) discard;
        float width = max(vWidth, fwidth(r) * 1.4);
        if (r < 1.0 - width) discard;
        float u = (1.0 - r) / width;
        profile = sin(u * 3.14159265359);
        alpha = smoothstep(0.0,0.04,phase) * smoothstep(vShape.w,vShape.w-0.04,phase);
        dir = normalize(vScreenRay * uResolution + vec2(0.00001,0.0));
      }
      // Signed half-float UV offsets are sampled by the existing post compositor. Expressing
      // the displacement in output pixels keeps a consistent bend across every render scale.
      // Keep the lens from swallowing the folded lip at low world resolution.
      float lensScale = vShape.x < 1.5 ? clamp(uResolution.y / 1080.0, 0.45, 1.0) : 1.0;
      vec2 offset = dir * lensScale * min(34.0, vShape.y) * profile * clamp(vStrength,0.0,1.0) / uResolution;
      gl_FragColor = vec4(offset, 1.0, alpha);
      return;
    }
    float envelope = (1.0 - r) * (1.0 - r) * vStrength;
    float swirl = 0.34 * envelope * sin(r * 9.0 - uTime * 1.15);
    vec2 tangent = vec2(-d.y, d.x) / max(r, 1e-4);
    vec2 radial = normalize(d + vec2(1e-4, 0.0));
    float draw = 1.0 + 0.22 * sin(r * 13.0 - uTime * 2.1);
    vec2 offset = (radial * draw + tangent * swirl) * envelope * 0.035;
    gl_FragColor = vec4(offset, envelope, 1.0);
  }
`;

// The hull shares the existing scene-colour producer and its raster size.
const worldFields = new WeakMap();
// Bend the first compression off the hull, then leave the wake to the grains.
// The existing field owns advancement, origin shifts and retirement.
export function presentPressureFront(world,x,y,z,angle,radius) {
  const field=worldFields.get(world);
  if(!field||field.live>=field.capacity)return;
  field.spawn({x,y,z,mode:DISTORTION_MODE.FRONT,from:radius*.72,
    speed:radius*6.3,radius:radius*2.15,life:.22,width:radius*.45,
    arcStart:angle-1.19,arcSpan:2.38,strength:.76,maxPixels:7});
}
const fieldView = new THREE.Matrix4();
const corner = new THREE.Vector4();
export function presentHullRefraction(world, mesh, enabled) {
  const field = worldFields.get(world);
  mesh.visible = !!(field && enabled);
  if (!mesh.visible) {
    mesh.removeFromParent();
    return;
  }
  if (field.hull !== mesh) {
    field.hull?.removeFromParent();
    field.hull = mesh;
    mesh.material.uniforms.uResolution = field.material.uniforms.uResolution;
    mesh.onBeforeRender = field.mesh.onBeforeRender;
  }
  if (mesh.parent !== field.scene) field.scene.add(mesh);
}

export class DistortionField {
  constructor(options = {}) {
    this.world = options.world;
    if (this.world) worldFields.set(this.world, this);
    this.capacity = Math.max(1, options.capacity || DISTORTION_CAPACITY);
    this.slots = Array.from({ length: this.capacity }, () => ({
      alive: 0, x: 0, y: 0, z: 0, radius: 2, strength: 1, life: 0.12, age: 0,
      mode: 0, maxPixels: 12, arcStart: 0, arcSpan: 1.1, width: 2.5, from: 0, speed: 0,
    }));
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.stream = createDynamicStream(this.geometry, this.capacity, {
      aPos: 3, aRadius: 1, aStrength: 1, aShape: 4, aWidth: 1,
    });
    this.pos = this.geometry.attributes.aPos;
    this.radius = this.geometry.attributes.aRadius;
    this.strength = this.geometry.attributes.aStrength;
    this.shape = this.geometry.attributes.aShape;
    this.width = this.geometry.attributes.aWidth;
    this.material = new THREE.ShaderMaterial({
      name: 'SF_PowerSceneRefraction', vertexShader: VERTEX_SHADER, fragmentShader: FRAGMENT_SHADER,
      transparent: true, uniforms: { uTime: { value: 0 }, uResolution: { value: new THREE.Vector2(1920,1080) } },
      blending: THREE.NormalBlending, side: THREE.DoubleSide, forceSinglePass: true,
      depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    this.mesh.name = 'SF_WeaponDistortion'; this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = renderer => {
      if (typeof renderer.getDrawingBufferSize === 'function') readWorldRasterSize(renderer, this.material.uniforms.uResolution.value);
    };
    const identity = new THREE.Matrix4();
    for (let i = 0; i < this.capacity; i++) this.mesh.setMatrixAt(i, identity);
    this.scene = new THREE.Scene(); this.scene.name = 'SF_WeaponDistortionScene'; this.scene.add(this.mesh);
    this._cursor = 0; this.live = 0;
  }

  spawn({ x, y, z, radius, strength, life, mode = 0, maxPixels = 12, arcStart = 0,
    arcSpan = 1.1, width = 2.5, from = 0, speed = 0 }) {
    let slot = -1;
    for (let n = 0; n < this.capacity; n++) {
      const i = this._cursor; this._cursor = (this._cursor + 1) % this.capacity;
      if (!this.slots[i].alive) { slot = i; break; }
    }
    if (slot < 0) { slot = this._cursor; this._cursor = (this._cursor + 1) % this.capacity; }
    const s = this.slots[slot], wasAlive = !!s.alive;
    s.alive = 1; if (!wasAlive) this.live++;
    s.x = x || 0; s.y = y || 0; s.z = z || 0; s.radius = radius || 3;
    s.strength = Number.isFinite(strength) ? strength : 1;
    s.life = Math.max(0.04, life || 0.12); s.age = 0;
    s.mode = mode; s.maxPixels = Math.max(0, Math.min(POWER_LENS_MAX_PIXELS, maxPixels));
    s.arcStart = arcStart; s.arcSpan = Math.max(0, Math.min(Math.PI * 1.7,arcSpan));
    s.width = width; s.from = from; s.speed = speed;
    return slot;
  }

  update(dt, clock) {
    this.material.uniforms.uTime.value = Number.isFinite(clock) ? clock
      : this.material.uniforms.uTime.value + (Number.isFinite(dt) ? dt : 0);
    if (!(this.live > 0) && !(this.mesh.count > 0)) return 0;
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i]; if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) { s.alive = 0; this.live = Math.max(0, this.live-1); continue; }
      const fade = s.mode > 0.5 ? 1 : 1-s.age/s.life;
      this.pos.setXYZ(live,s.x,s.y,s.z);
      const radius = s.mode > 1.5 ? Math.min(s.radius,Math.max(0.01,s.from+s.speed*s.age)) : s.radius;
      this.radius.setX(live,radius); this.strength.setX(live,s.strength*fade);
      this.shape.setXYZW(live,s.mode,s.maxPixels,s.arcStart,s.arcSpan); this.width.setX(live,s.width);
      live++;
    }
    this.live = live; this.mesh.count = live;
    publishDynamicPrefix(this.stream, live);
    this.mesh.visible = live > 0; return live;
  }

  // Extend the composite's UV bounds from the same float32 records as the
  // vertex shader. The producer is one unsorted quad draw only in this case.
  // Hull refraction, external geometry and eye-plane crossings stay unbounded.
  extendDistortionBounds(camera, bounds) {
    const { mesh, scene } = this;
    if (!camera?.projectionMatrix || !camera.matrixWorldInverse || !mesh.count
        || scene.children.length !== 1 || scene.children[0] !== mesh || mesh.children.length
        || scene.overrideMaterial || scene.background || mesh.material !== this.material) return false;
    mesh.updateWorldMatrix(true, false);
    fieldView.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    for (let i = 0; i < mesh.count; i++) {
      const x = this.pos.getX(i), y = this.pos.getY(i), z = this.pos.getZ(i);
      const radius = this.radius.getX(i);
      const front = this.shape.getX(i) > 1.5;
      for (let j = 0; j < 4; j++) {
        const u = j & 1 ? radius : -radius, v = j & 2 ? radius : -radius;
        if (front) {
          corner.set(x + u, y, z + v, 1).applyMatrix4(fieldView);
        } else {
          corner.set(x, y, z, 1).applyMatrix4(fieldView);
          corner.x += u;
          corner.y += v;
        }
        corner.applyMatrix4(camera.projectionMatrix);
        if (!(corner.w > 0 && corner.z >= -corner.w)) return false;
        const s = 0.5 + 0.5 * corner.x / corner.w;
        const t = 0.5 + 0.5 * corner.y / corner.w;
        if (!Number.isFinite(s + t)) return false;
        bounds.x = Math.min(bounds.x, s);
        bounds.y = Math.min(bounds.y, t);
        bounds.z = Math.max(bounds.z, s);
        bounds.w = Math.max(bounds.w, t);
      }
    }
    return true;
  }

  get hasLive() { return this.live > 0 || !!(this.hull?.visible && this.hull.parent === this.scene); }
  clear() {
    if (this.hull) this.hull.visible = false;
    for (const slot of this.slots) slot.alive=0;
    this._cursor=0; this.live=0; this.mesh.count=0; this.mesh.visible=false;
  }
  dispose() {
    if (worldFields.get(this.world) === this) worldFields.delete(this.world);
    this.hull?.removeFromParent();
    this.hull = null;
    this.geometry.dispose(); this.material.dispose(); this.live=0;
    for (const s of this.slots) s.alive=0;
  }
}
