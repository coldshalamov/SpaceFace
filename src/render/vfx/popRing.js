// Light-kill pops: a flash and a puff for every light ship that dies. A death is written once, as eight numbers,
// and the shaders work its size, fade and drift out from its age, so what a step that buries 500 costs is 500 short
// rows sent that once, and nothing on the pictures after it.
//
// Both draws are the sprite batches' own materials (combat/instancedSpritePool.js): only where a sprite's numbers
// come from is replaced. They skip the cover ledger, as they always have: round, short and small.
import * as THREE from 'three';
import { createVfxEventGeometry } from './runtime/eventGeometry.js';
import { createTransientVfxMaterial } from '../combat/transientVfxMaterials.js';
import { addSpriteBatches } from '../combat/instancedSpritePool.js';
import { createFlipbookGeometry, createFlipbookMaterial } from '../combat/flipbookSprites.js';
import { GPU_SMOKE_NEAR_BODY_MIN_OPACITY } from './gpuParticlePool.js';
import { commitDynamicBufferOwner, markDynamicBufferItems, registerDynamicBufferOwner } from '../dynamicBufferRanges.js';

export const POP_CAP = 1024;
const STRIDE = 8; // x, z, born, seed | vx, vz, roll, heading
/** Seconds a puff lasts. The flash's own life comes with its look, and may be shorter. */
export const PUFF_LIFE = 0.24;
/** Hulls a puff thins over: the pilot first, then the bosses. */
const HULLS = 8;

const BIRTH = /* glsl */`
  attribute vec4 aPop0; // x, z, born, seed
  attribute vec4 aPop1; // vx, vz, roll, heading
  uniform float uPopClock;
  uniform vec3 uPopColor;
`;
const FLASH = /* glsl */`
  uniform vec4 uPopLook; // life, size at birth, size at the end, opacity
  bool popBorn() {
    float t = (uPopClock - aPop0.z) / uPopLook.x;
    if (!(t >= 0.0 && t < 1.0)) return false;
    float open = 1.0 - pow(1.0 - min(1.0, t * 1.2), 3.0);
    aSpritePosition = vec3(aPop0.x, 0.4, aPop0.y);
    aSpriteScale = vec2(mix(uPopLook.y, uPopLook.z, open));
    aSpriteOpacity = uPopLook.w * (1.0 - t * t);
    aSpritePhase = vec2(t, aPop0.w);
    aSpriteRoll = aPop1.z;
    POP_AXIS = aPop1.z;
    aSpriteColor = uPopColor;
    return true;
  }
`;
const PUFF = /* glsl */`
  uniform vec3 uPopHulls[${HULLS}]; // x, z, radius
  uniform int uPopHullCount;
  uniform float uPopSpan;
  bool popBorn() {
    float age = uPopClock - aPop0.z;
    float t = age / ${PUFF_LIFE.toFixed(2)};
    if (!(t >= 0.0 && t < 1.0)) return false;
    vec2 at = aPop0.xy + aPop1.xy * age;
    float scale = 0.6 + 1.1 * (1.0 - pow(1.0 - t, 1.6 + aPop0.w)); // spritePuffGrowth
    float cap = 1.0;
    for (int i = 0; i < ${HULLS}; i++) { // hullSmokeOpacity
      if (i >= uPopHullCount) break;
      float body = max(2.0, uPopHulls[i].z);
      float past = (distance(uPopHulls[i].xy, at) - max(0.5, scale) * 0.5 - body) / max(8.0, body * 2.4);
      cap = min(cap, mix(${GPU_SMOKE_NEAR_BODY_MIN_OPACITY.toFixed(2)}, 1.0, clamp(past, 0.0, 1.0)));
    }
    aSpritePosition = vec3(at.x, 0.3, at.y);
    aSpriteScale = vec2(scale * uPopSpan);
    aSpriteOpacity = 0.42 * (1.0 - t) * cap;
    aSpritePhase = vec2(t, aPop0.w);
    aSpriteRoll = aPop1.z;
    POP_AXIS = aPop1.w;
    aSpriteColor = uPopColor;
    return true;
  }
`;

/** A batch's vertex shader, reading a birth where it read an instance row. */
export function popVertexShader(source, look) {
  const heading = source.includes('aSpriteAxis');
  const body = source.replace(/attribute (\w+) (aSprite\w+);/g, '$1 $2;');
  const main = body.indexOf('void main() {');
  if (main < 0 || /attribute \w+ aSprite/.test(body)) throw new Error('pop ring: the sprite vertex shader has changed shape');
  return `${BIRTH}${body.slice(0, main)}${look.replace('POP_AXIS', heading ? 'aSpriteAxis' : 'float unused')}
  void main() {
    if (!popBorn()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }${body.slice(main + 'void main() {'.length)}`;
}

function createDraw(scene, id, geometry, material, texture, uniforms) {
  const stream = new THREE.InstancedInterleavedBuffer(new Float32Array(POP_CAP * STRIDE), STRIDE);
  stream.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aPop0', new THREE.InterleavedBufferAttribute(stream, 4, 0));
  geometry.setAttribute('aPop1', new THREE.InterleavedBufferAttribute(stream, 4, 4));
  Object.assign(material.uniforms, uniforms);
  material.name = `SF_Pop_${id}`;
  material.visible = false;
  const mesh = new THREE.InstancedMesh(geometry, material, POP_CAP);
  // The name admits it to the first-flight program compile (residencyManager), as the batches' does.
  mesh.name = `SF_VFX_pop_${id}_sprite_instances`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  mesh.userData.spacefaceVfxSpriteBatch = false;
  mesh.userData.sfLeanProof = true;
  return { id, mesh, texture, stream, uniforms: material.uniforms,
    dynamicBufferOwner: registerDynamicBufferOwner(scene, { id: `pop-${id}`, mesh, attributes: [{ name: 'birth', attribute: stream }] }) };
}

export class PopRing {
  /** `smoke` is the batch the puffs look like: the painted sheet where there is one, else the density film. */
  constructor(scene, smoke) {
    const flash = createTransientVfxMaterial('glow', 1.7);
    flash.vertexShader = popVertexShader(flash.vertexShader, FLASH);
    const sheet = smoke.mesh.material.uniforms.uSheet?.value;
    const puff = sheet ? createFlipbookMaterial('smoke', sheet, smoke.mesh.material.uniforms.uFlow.value)
      : createTransientVfxMaterial('smoke', 1, smoke.texture);
    puff.vertexShader = popVertexShader(puff.vertexShader, PUFF);
    this.clock = { value: 0 };
    // A pop is two wu across: always the batches' coarse carrier.
    this.flash = createDraw(scene, 'flash', createVfxEventGeometry({ rows: 6, columns: 4, tapered: true }), flash, null, {
      uPopClock: this.clock, uPopLook: { value: new THREE.Vector4(0.2, 0.5, 2.1, 0.75) }, uPopColor: { value: new THREE.Color('#c8ff70') } });
    this.puff = createDraw(scene, 'puff', sheet ? createFlipbookGeometry() : new THREE.BoxGeometry(1, 1, 1), puff, smoke.texture, {
      uPopClock: this.clock, uPopColor: { value: new THREE.Color('#3f6b28') }, uPopSpan: { value: sheet ? 1.3 : 1 },
      uPopHulls: { value: Array.from({ length: HULLS }, () => new THREE.Vector3()) }, uPopHullCount: { value: 0 } });
    if (!sheet) {
      const { mesh } = this.puff;
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        puff.uniforms.uWorldToClip.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        puff.uniforms.uObjectToWorld.value.copy(mesh.matrixWorld);
      };
    }
    this.draws = [this.flash, this.puff];
    addSpriteBatches(scene, this.draws);
    this.clear();
  }

  /** Nothing left to draw. */
  clear() {
    this.tail = this.live = 0;
    this.clock.value = 0;
    this._commit();
  }

  /** One death. The oldest gives way only when more than POP_CAP are alive at once. */
  add(x, z, vx, vz, roll, heading, seed) {
    if (this.live === POP_CAP) this._drop();
    const i = (this.tail + this.live++) % POP_CAP, o = i * STRIDE;
    for (const draw of this.draws) {
      const rows = draw.stream.array;
      rows[o] = x; rows[o + 1] = z; rows[o + 2] = this.clock.value; rows[o + 3] = seed;
      rows[o + 4] = vx; rows[o + 5] = vz; rows[o + 6] = roll; rows[o + 7] = heading;
    }
    this._mark(i, 1);
  }

  /** The flash as accessibility and the lens allow it. */
  dress(look) { this.flash.uniforms.uPopLook.value.set(look.life, look.size0, look.size1, look.opacity0); }

  /** Smoke thins over the pilot and the bosses. */
  protect(hulls) {
    const { uPopHulls, uPopHullCount } = this.puff.uniforms;
    const n = uPopHullCount.value = Math.min(HULLS, hulls.length);
    for (let i = 0; i < n; i++) uPopHulls.value[i].set(hulls[i].pos.x || 0, hulls[i].pos.z || 0, Number(hulls[i].radius) || 2);
  }

  advance(dt) {
    if (!this.live) return;
    this.clock.value += dt;
    const born = this.flash.stream.array, last = this.clock.value - Math.max(PUFF_LIFE, this.flash.uniforms.uPopLook.value.x);
    while (this.live && born[this.tail * STRIDE + 2] <= last) this._drop();
    if (this.live) this._commit(); else this.clear();
  }

  /** The world's origin moved: the few rows alive are written again. */
  reproject(dx, dz) {
    if (!this.live) return;
    const drawn = this._drawn();
    for (const draw of this.draws) {
      const rows = draw.stream.array;
      for (let o = 0; o < drawn * STRIDE; o += STRIDE) { rows[o] += dx; rows[o + 1] += dz; }
    }
    this._mark(0, drawn);
  }

  _drop() { this.live--; this.tail = (this.tail + 1) % POP_CAP; }

  /** Dead rows below the last live one are drawn as nothing; once the ring has come round, that is all of it. */
  _drawn() { return this.live && Math.min(POP_CAP, this.tail + this.live); }

  _mark(from, count) {
    for (const draw of this.draws) {
      if (draw.dynamicBufferOwner) markDynamicBufferItems(draw.dynamicBufferOwner, 0, from, count);
      else draw.stream.needsUpdate = true;
    }
  }

  _commit() {
    const drawn = this._drawn();
    for (const draw of this.draws) {
      if (!draw.dynamicBufferOwner || !commitDynamicBufferOwner(draw.dynamicBufferOwner, drawn)) draw.mesh.count = drawn;
      draw.mesh.material.visible = drawn > 0;
    }
  }
}
