import * as THREE from 'three';
import { createVfxEventGeometry } from '../vfx/runtime/eventGeometry.js';
import { createTransientDensityTexture, createTransientVfxMaterial } from './transientVfxMaterials.js';
import { createFlipbookGeometry, createFlipbookMaterial, FLIPBOOK_SHEETS, flipbooksAvailable, getFlipbookTexture } from './flipbookSprites.js';
import { VFX_BUDGET, coverLedgerForScene } from '../vfx/vfxBudget.js';
import { VFX_COVER_LANE, vfxCoverLane } from '../../presentation/vfxAdmissionPriority.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
} from '../dynamicBufferRanges.js';

// Every field travels with the same sprite. One instance row, one dirty span.
const SPRITE_STRIDE = 13;

const LOD_ROWS = 6;
const LOD_COLUMNS = 4;
// Projected diameter below this fraction of the view height uses the coarse carrier (~0.045 = 32 px at 720p).
export const LOD_SCREEN_FRACTION = 0.045;

// What each bucket gives way to when translucent layers stack up (vfxBudget.js CoverLedger). A
// sprite's own admission priority can move it off this base lane, as it does for pool puffs.
const COVER_LANE_BY_BUCKET = Object.freeze({
  smoke: VFX_COVER_LANE.RESIDUAL,
  flipSmoke: VFX_COVER_LANE.RESIDUAL,
  glow: VFX_COVER_LANE.MATERIAL,
  glowLo: VFX_COVER_LANE.MATERIAL,
  combustion: VFX_COVER_LANE.MATERIAL,
  flipFire: VFX_COVER_LANE.MATERIAL,
  ring: VFX_COVER_LANE.FORCE,
  ringLo: VFX_COVER_LANE.FORCE,
  flipRing: VFX_COVER_LANE.FORCE,
  flipSpark: VFX_COVER_LANE.FORCE,
});
const VERDICT_SETS = 64;
const VERDICT_WAYS = 8;

/**
 * Sprites are rewritten every frame, so each one's cover decision is kept for its life, keyed by
 * its birth seed. Without this a crowded view would show and hide the same cloud on alternate
 * frames. A key not written last frame belongs to a finished sprite and may be reused.
 */
class SpriteVerdicts {
  constructor() {
    const size = VERDICT_SETS * VERDICT_WAYS;
    this.keys = new Float64Array(size);
    this.stamps = new Int32Array(size);
    this.allowed = new Uint8Array(size);
    this.frame = 2;
    this.slot = -1; // where keep() files the sprite find() did not know
  }

  /** 1 shown, 0 refused, -1 undecided. */
  find(key) {
    const spread = key * 977.6180339887;
    const base = Math.floor((spread - Math.floor(spread)) * VERDICT_SETS) * VERDICT_WAYS;
    this.slot = -1;
    for (let i = base; i < base + VERDICT_WAYS; i++) {
      const stamp = this.stamps[i];
      if (this.keys[i] === key && stamp >= this.frame - 1) {
        this.slot = -1;
        if (stamp === this.frame) return -1; // two sprites share this seed: decide this one alone
        this.stamps[i] = this.frame;
        return this.allowed[i];
      }
      if (this.slot < 0 && stamp < this.frame - 1) this.slot = i;
    }
    return -1;
  }

  keep(key, allowed) {
    if (this.slot < 0) return;
    this.keys[this.slot] = key;
    this.stamps[this.slot] = this.frame;
    this.allowed[this.slot] = allowed ? 1 : 0;
  }
}

// Public names are retained for the admission/pooling contract; no bucket is a billboard.
export function createInstancedSpriteBuckets(
  scene,
  capacity,
  glowTexture,
  ringTexture,
  smokeTexture = glowTexture,
  combustionTexture = glowTexture,
  flipbookTextures = undefined,
  popCapacity = 0,
) {
  if (flipbookTextures != null) {
    for (const family of Object.keys(FLIPBOOK_SHEETS)) {
      if (flipbookTextures[family]?.isTexture !== true) {
        throw new TypeError(`Missing prepared VFX flipbook texture: ${family}`);
      }
    }
  }
  const safeCapacity = Math.max(1, Math.floor(capacity || 1));
  const densityTexture = createTransientDensityTexture();
  // The flash and smoke batches also carry the kill pops, on top of their sprites.
  const popped = safeCapacity + Math.max(0, popCapacity | 0);
  const glow = createBucket(scene, 'glow', popped, glowTexture, THREE.AdditiveBlending, 1.7, null, { tapered: true });
  const ring = createBucket(scene, 'ring', safeCapacity, ringTexture, THREE.AdditiveBlending, 1.45);
  const smoke = createBucket(scene, 'smoke', popped, densityTexture, THREE.NormalBlending, 1.0);
  const combustion = createBucket(
    scene, 'combustion', safeCapacity, densityTexture, THREE.AdditiveBlending, 1.6,
  );
  scene.add(glow.mesh, ring.mesh, smoke.mesh, combustion.mesh);
  const buckets = { glow, ring, smoke, combustion, capacity: safeCapacity };
  // LOD (LOOK-05C): a small or distant event does not need 768 triangles. Same closed-volume
  // carrier, coarser tessellation (120 glow / 144 wave triangles); the vertex shader rebuilds the
  // surface from uv, so the silhouette follows the same analytic volume, just with fewer rows.
  // Instances are routed by projected size in writeInstancedSpriteFields.
  buckets.lo = {
    glow: createBucket(scene, 'glowLo', popped, glowTexture, THREE.AdditiveBlending, 1.7, null, { rows: LOD_ROWS, columns: LOD_COLUMNS, tapered: true }, glow.mesh.material),
    ring: createBucket(scene, 'ringLo', safeCapacity, ringTexture, THREE.AdditiveBlending, 1.45, null, { rows: LOD_ROWS, columns: LOD_COLUMNS }, ring.mesh.material),
  };
  scene.add(buckets.lo.glow.mesh, buckets.lo.ring.mesh);
  if (buckets.lo.glow.dynamicBufferOwner) installGlowView(scene, buckets.lo.glow);
  buckets.lodCam = { x: 0, y: 0, z: 0, k: 0 };
  buckets.lodOff = urlFlagOff('vfxLod');
  buckets.lodStats = { lo: 0, hi: 0, loTriangles: 0, hiTriangles: 0 };
  buckets.budgetActive = false;
  buckets.overdrawArea = 0;
  buckets.budgetDropped = 0;
  buckets.cover = coverLedgerForScene(scene);
  buckets.verdicts = new SpriteVerdicts();
  // Omission selects the window loader. Null explicitly retains the volume effects.
  if (flipbookTextures != null || (flipbookTextures === undefined && flipbooksAvailable() && !flipbooksDisabled())) {
    const textureFor = flipbookTextures ? family => flipbookTextures[family] : getFlipbookTexture;
    buckets.rupture = textureFor('rupture');
    buckets.flip = {
      fire: createBucket(scene, 'flipFire', safeCapacity, textureFor('fire'), THREE.CustomBlending, 1, 'fire', null, null, textureFor('motion')),
      smoke: createBucket(scene, 'flipSmoke', popped, textureFor('smoke'), THREE.NormalBlending, 1, 'smoke', null, null, textureFor('motion')),
      ring: createBucket(scene, 'flipRing', safeCapacity, textureFor('ring'), THREE.AdditiveBlending, 1, 'ring'),
      spark: createBucket(scene, 'flipSpark', safeCapacity, textureFor('spark'), THREE.AdditiveBlending, 1, 'spark'),
    };
    buckets.films = Object.values(buckets.flip);
    // The low and high pressure meshes share their material. No extra
    // emitter, draw or per-impact texture allocation for any of these.
    for (const b of [ring, buckets.flip.fire, buckets.flip.spark]) {
      const u = b.mesh.material.uniforms;
      u.uRupture.value = buckets.rupture;
      u.uHasRupture.value = 1;
    }
    for (const b of buckets.films) scene.add(b.mesh);
  }
  return buckets;
}

function urlFlagOff(name) {
  try {
    return typeof location !== 'undefined' && new RegExp('[?&]' + name + '=0(?:&|$)').test(location.search || '');
  } catch (_) { return false; }
}
function flipbooksDisabled() { return urlFlagOff('vfxFlip'); }
const NO_FILMS = Object.freeze([]);

/**
 * The authored sheet a flipbook family's bucket samples, or null when flipbooks are off. The
 * GPU-aged effects pool (vfx/gpuParticlePool.js) draws its smoke family from this same resident
 * texture, so the lean and legacy paths never load or upload a second copy of a sheet.
 */
export function flipbookSheetTexture(buckets, family) {
  const bucket = buckets && buckets.flip && buckets.flip[family];
  return bucket && bucket.texture && bucket.texture.isTexture === true ? bucket.texture : null;
}

export function resetInstancedSpriteBuckets(buckets) {
  if (!buckets) return;
  assertDynamicBufferOwnerWritable(buckets.glow.dynamicBufferOwner);
  assertDynamicBufferOwnerWritable(buckets.ring.dynamicBufferOwner);
  assertDynamicBufferOwnerWritable(buckets.smoke.dynamicBufferOwner);
  assertDynamicBufferOwnerWritable(buckets.combustion.dynamicBufferOwner);
  buckets.glow.writeCount = 0;
  buckets.glow.cooled = 0;
  buckets.ring.writeCount = 0;
  buckets.smoke.writeCount = 0;
  buckets.combustion.writeCount = 0;
  buckets.overdrawArea = 0;
  buckets.budgetDropped = 0;
  if (buckets.cover) { buckets.cover.sprites.begin(); buckets.verdicts.frame++; }
  const films = buckets.films || NO_FILMS; // indexed here and below: no iterator or array a frame
  for (let i = 0; i < films.length; i++) { assertDynamicBufferOwnerWritable(films[i].dynamicBufferOwner); films[i].writeCount = 0; }
  if (buckets.lo) {
    buckets.lo.glow.cooled = 0;
    assertDynamicBufferOwnerWritable(buckets.lo.glow.dynamicBufferOwner);
    assertDynamicBufferOwnerWritable(buckets.lo.ring.dynamicBufferOwner);
    buckets.lo.glow.writeCount = 0;
    buckets.lo.ring.writeCount = 0;
    buckets.lodStats.lo = 0; buckets.lodStats.hi = 0;
  }
}

export function writeInstancedSprite(buckets, bucketKind, sprite) {
  return writeInstancedSpriteFields(
    buckets,
    bucketKind,
    sprite.x,
    sprite.y,
    sprite.z,
    sprite.scale,
    sprite.scaleX,
    sprite.scaleY,
    sprite.roll,
    sprite.r,
    sprite.g,
    sprite.b,
    sprite.opacity,
    sprite.phase,
    sprite.seed,
    sprite.axis,
    sprite.admissionPriority,
  );
}

/**
 * Kill pops are round, short and too small to be worth a cover verdict, so a whole run of them is
 * written without the ledger or the per-bucket counts: only the buffer's size can refuse one. The
 * caller fills 13 floats a row into popRows() from bucket.writeCount and then closes the run, which
 * marks it for upload once rather than a row at a time.
 */
export function popRows(bucket) { return bucket.viewRows || bucket.stream.array; }

export function closePopRows(bucket, from) {
  // A culled view (viewRows) stages its own rows at commit.
  if (bucket.writeCount > from && !bucket.viewRows) {
    markDynamicBufferItems(bucket.dynamicBufferOwner, 0, from, bucket.writeCount - from);
  }
}

/**
 * Allocation-free hot-path writer. Callers integrating resident sprite state should use this
 * positional form instead of constructing a temporary object for every live instance each frame.
 * Saturated buckets drop the excess write and preserve the already-authored instances.
 * `admissionPriority` belongs to the birth, like `seed`: pass the same value every frame. Without
 * one the sprite is ordinary work in its bucket's lane.
 */
export function writeInstancedSpriteFields(
  buckets,
  bucketKind,
  x,
  y,
  z,
  scaleValue,
  scaleX,
  scaleY,
  roll,
  r,
  g,
  b,
  opacity,
  progress = 0,
  seed = 0,
  axis = roll,
  admissionPriority = undefined,
) {
  const flip = buckets.flip;
  const bucket0 = bucketKind === 'flipFire' ? flip.fire
    : bucketKind === 'flipSmoke' ? flip.smoke
      : bucketKind === 'flipRing' ? flip.ring
        : bucketKind === 'flipSpark' ? flip.spark
          : bucketKind === 'smoke'
            ? buckets.smoke
            : (bucketKind === 'combustion' ? buckets.combustion : (bucketKind ? buckets.ring : buckets.glow));
  let bucket = bucket0;
  if (buckets.lo && !buckets.lodOff && (bucket0 === buckets.glow || bucket0 === buckets.ring)) {
    const cam = buckets.lodCam;
    if (cam.k > 0) {
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-3;
      const extent = Math.max(scaleValue || 0, scaleX || 0, scaleY || 0);
      // projected diameter as a fraction of the view height
      if (extent * cam.k / dist < LOD_SCREEN_FRACTION) {
        bucket = bucket0 === buckets.glow ? buckets.lo.glow : buckets.lo.ring;
      }
    }
    if (bucket === bucket0) buckets.lodStats.hi++; else buckets.lodStats.lo++;
  }
  const index = bucket.writeCount;
  const admitted = index + bucket.cooled;
  if (admitted >= bucket.capacity) return false;
  let effScale = Math.max(0.01, Number.isFinite(scaleValue) ? scaleValue : 0.01);
  let effScaleX = Math.max(0.01, Number.isFinite(scaleX) ? scaleX : effScale);
  let effScaleY = Math.max(0.01, Number.isFinite(scaleY) ? scaleY : effScale);
  // Once a drawn view places the ledger, projected cover decides broad layers on every tier. The
  // per-bucket counts stay as capacity guards on the buckets cover never refuses, and the older
  // area rule below stands in for the first frames of a scene. The guard reads the bucket's own
  // lane: a promoted fire sprite must not meet a count its ordinary neighbours are spared.
  const cover = buckets.cover;
  const placed = !!cover && cover.enforcing;
  const bucketLane = COVER_LANE_BY_BUCKET[bucket.id];
  const lane = vfxCoverLane(bucketLane, admissionPriority);
  if (buckets.budgetActive === true) {
    const cap = VFX_BUDGET.spriteBucketCaps[bucket.id];
    if (cap != null && admitted >= cap && (!placed || bucketLane >= VFX_COVER_LANE.FORCE)) {
      buckets.budgetDropped++;
      return false;
    }
    if (bucket.id === 'flipSmoke' || bucket.id === 'smoke') {
      const maxS = VFX_BUDGET.spriteMaxSmokeScale;
      if (effScale > maxS) effScale = maxS;
      if (effScaleX > maxS) effScaleX = maxS;
      if (effScaleY > maxS) effScaleY = maxS;
    }
    if (!placed) {
      const area = spriteOverdrawArea(buckets.lodCam, x, y, z, Math.max(effScale, effScaleX, effScaleY));
      if (admitted >= 4 && buckets.overdrawArea + area > VFX_BUDGET.spriteMaxOverdrawArea) {
        buckets.budgetDropped++;
        return false;
      }
      buckets.overdrawArea += area;
    }
  }
  if (placed) {
    cover.project(Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0, Number.isFinite(z) ? z : 0,
      0, 0, 0, Math.hypot(effScaleX, effScaleY) / 2, effScaleX * effScaleY);
    if (lane < VFX_COVER_LANE.FORCE) {
      const key = Number.isFinite(seed) ? seed : 0;
      let allowed = buckets.verdicts.find(key);
      if (allowed < 0) {
        allowed = cover.admits(lane) ? 1 : 0;
        buckets.verdicts.keep(key, allowed);
      }
      if (allowed === 0) {
        buckets.budgetDropped++;
        return false;
      }
    }
    cover.chargeFrame(cover.sprites);
    buckets.overdrawArea += cover.amount;
  }
  assertDynamicBufferOwnerWritable(bucket.dynamicBufferOwner);
  // Keep the original admission, ordering and cover charges. Skip only the GPU
  // row when every fragment of this reactor flash is already in discard.
  if (bucket0 === buckets.glow && glowBelowDiscard(opacity, progress)) {
    bucket.cooled++;
    return true;
  }
  bucket.writeCount = index + 1;
  const row = bucket.row;
  row[0] = Number.isFinite(x) ? x : 0;
  row[1] = Number.isFinite(y) ? y : 0;
  row[2] = Number.isFinite(z) ? z : 0;
  row[3] = effScaleX;
  row[4] = effScaleY;
  row[5] = Number.isFinite(roll) ? roll : 0;
  row[6] = Number.isFinite(r) ? r : 0;
  row[7] = Number.isFinite(g) ? g : 0;
  row[8] = Number.isFinite(b) ? b : 0;
  row[9] = Math.max(0, Number.isFinite(opacity) ? opacity : 0);
  row[10] = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  row[11] = Number.isFinite(seed) ? seed - Math.floor(seed) : 0;
  row[12] = Number.isFinite(axis) ? axis : 0;
  if (bucket.viewRows) {
    bucket.viewRows.set(row, index * SPRITE_STRIDE);
    return true;
  }
  stageRow(bucket, index, row, 0);
  return true;
}

function stageRow(bucket, index, row, start) {
  const data = bucket.stream.array, offset = index * SPRITE_STRIDE;
  // A hidden slot can have had its pending range clipped by a shorter commit.
  let changed = index >= bucket.mesh.count;
  for (let i = 0; !changed && i < SPRITE_STRIDE; ++i) changed = data[offset + i] !== row[start + i];
  if (changed) {
    if (row === bucket.row) data.set(row, offset);
    else for (let i = 0; i < SPRITE_STRIDE; i++) data[offset + i] = row[start + i];
    markDynamicBufferItems(bucket.dynamicBufferOwner, 0, index);
  }
}

// sfEventSurface(kind 2): ridge, tips and radialFade are <= 1, so the
// maximum opacity weight is .36. EVENT_BUCKET_FRAGMENT then multiplies by
// .68 and discards alpha < .003. Bound the end curve by its smoothstep
// complement (the shader raises it to 1.30) with slack for GPU rounding.
function glowBelowDiscard(opacity, progress) {
  if (!(opacity >= .012)) return true;
  if (!(progress > .10) || !Number.isFinite(progress)) return false;
  const t = Math.max(0, (1 - progress) / .9);
  return opacity * t * t * (3 - 2 * t) < .012;
}

// A paused photo or held flight tick moves the camera without integrating a
// single sprite. Keep all admitted low-glow rows in submission order. Repack at
// commit and, if the lens changed, just before the coordinator publishes.
function installGlowView(scene, bucket) {
  const owner = bucket.dynamicBufferOwner, mesh = bucket.mesh;
  const rows = bucket.viewRows = new Float32Array(bucket.stream.array.length);
  const volume = new THREE.Sphere(), frustum = new THREE.Frustum();
  const clip = new THREE.Matrix4(), previous = new THREE.Matrix4();
  let camera = null, clipped = false;
  function present(fresh) {
    const total = bucket.writeCount;
    // For a handful of small flashes, submit them directly.
    const cull = total >= 8 && camera?.isPerspectiveCamera && !camera.isArrayCamera;
    if (cull) {
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      if (!fresh && clipped && clip.equals(previous)) return;
      frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
      previous.copy(clip);
    } else if (!fresh && !clipped) return;
    clipped = cull;
    const data = bucket.stream.array, drawn = mesh.count;
    let shown = 0, from = -1;
    for (let i = 0; i < total * SPRITE_STRIDE; i += SPRITE_STRIDE) {
      if (cull) {
        volume.center.fromArray(rows, i);
        // sfEventLocal(reactor): length incl. drift < .78, radial travel
        // < 1.6. Allow for the shader's scale knee, roof drop and Y floor.
        volume.radius = 2.5 * Math.max(rows[i + 3], rows[i + 4]) + .03;
        if (!frustum.intersectsSphere(volume)) continue;
      }
      const offset = shown * SPRITE_STRIDE;
      // A hidden slot can have had its pending range clipped by a shorter commit.
      let changed = shown >= drawn;
      for (let k = 0; !changed && k < SPRITE_STRIDE; ++k) changed = data[offset + k] !== rows[i + k];
      if (changed) {
        for (let k = 0; k < SPRITE_STRIDE; k++) data[offset + k] = rows[i + k];
        if (from < 0) from = shown;
      } else if (from >= 0) {
        markDynamicBufferItems(owner, 0, from, shown - from);
        from = -1;
      }
      shown++;
    }
    if (from >= 0) markDynamicBufferItems(owner, 0, from, shown - from);
    commitDynamicBufferOwner(owner, shown);
  }
  // `eye` is for warming the culled path at load; a real render hands the hook its own camera.
  bucket.commitView = (eye = null) => {
    if (eye) camera = eye;
    present(true);
  };
  const hadHook = Object.hasOwn(scene, 'onBeforeRender');
  const prior = scene.onBeforeRender;
  function viewHook(renderer, drawn, eye, target) {
    prior?.call(this, renderer, drawn, eye, target);
    if (drawn !== scene || owner.disposed || owner.invalid || mesh.parent !== scene) return;
    if (owner.coordinator.active && owner.publishedEpoch === owner.coordinator.epoch) return;
    camera = eye;
    present(false);
  }
  // This hook only repacks this pool for the lens. It never reads the visibility
  // of siblings. Let the renderer check the wrapped hook before pruning a warm
  // draw, so a third-party scene callback still gets the visibility fallback.
  viewHook.sfExactTargetPrior = prior;
  scene.onBeforeRender = viewHook;
  mesh.geometry.addEventListener('dispose', function detach() {
    mesh.geometry.removeEventListener('dispose', detach);
    if (scene.onBeforeRender !== viewHook) return;
    if (hadHook) scene.onBeforeRender = prior;
    else delete scene.onBeforeRender;
  });
}

/**
 * One sprite's charge against VFX_BUDGET.spriteMaxOverdrawArea: its projected extent as a fraction
 * of the view height, squared (capped at 1.5 per axis). `cam` is the {x, y, z, k} LOD camera,
 * k = 1 / (2 tan(fov / 2)); without one every sprite costs a flat 0.025. The GPU-aged puff family
 * (vfx/gpuParticlePool.js) charges its smoke with this same rule.
 */
export function spriteOverdrawArea(cam, x, y, z, extent) {
  if (!cam || !(cam.k > 0)) return 0.025;
  const dx = (Number.isFinite(x) ? x : 0) - cam.x;
  const dy = (Number.isFinite(y) ? y : 0) - cam.y;
  const dz = (Number.isFinite(z) ? z : 0) - cam.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-3;
  const frac = Math.min(1.5, (extent * cam.k) / dist);
  return frac * frac;
}

export function commitInstancedSpriteBuckets(buckets) {
  if (!buckets) return;
  const glowVis = buckets.glow.writeCount > 0 || (buckets.lo?.glow?.writeCount || 0) > 0;
  const ringVis = buckets.ring.writeCount > 0 || (buckets.lo?.ring?.writeCount || 0) > 0;
  commitBucket(buckets.glow, glowVis);
  commitBucket(buckets.ring, ringVis);
  commitBucket(buckets.smoke);
  commitBucket(buckets.combustion);
  const films = buckets.films || NO_FILMS;
  for (let i = 0; i < films.length; i++) commitFlipBucket(films[i]);
  if (buckets.lo) { commitBucket(buckets.lo.glow, glowVis); commitBucket(buckets.lo.ring, ringVis); }
}

function createBucket(scene, id, capacity, texture, blending, radiance = 1.0, flipFamily = null, geoOpts = null, sharedMaterial = null, flow = null) {
  const volume = !flipFamily && (id === 'smoke' || id === 'combustion');
  const geometry = flipFamily ? createFlipbookGeometry() : (volume ? new THREE.BoxGeometry(1, 1, 1) : createVfxEventGeometry(geoOpts || {}));
  const stream = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * SPRITE_STRIDE), SPRITE_STRIDE);
  stream.setUsage(THREE.DynamicDrawUsage);
  const field = (name, size, offset) => {
    const attr = new THREE.InterleavedBufferAttribute(stream, size, offset);
    geometry.setAttribute(name, attr);
    return attr;
  };
  const position = field('aSpritePosition', 3, 0);
  const scale = field('aSpriteScale', 2, 3);
  const roll = field('aSpriteRoll', 1, 5);
  const color = field('aSpriteColor', 3, 6);
  const opacity = field('aSpriteOpacity', 1, 9);
  const phase = field('aSpritePhase', 2, 10);
  const axis = field('aSpriteAxis', 1, 12);

  const material = sharedMaterial || (flipFamily ? createFlipbookMaterial(flipFamily, texture, flow) : createTransientVfxMaterial(id, radiance, volume ? texture : null));
  // The bucket owns this material exclusively. Keep empty batches out of Three's render list;
  // object.visible remains independent for VFX isolation and other scene-level owners.
  material.visible = false;
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = `SF_VFX_${id}_sprite_instances`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  // The coarse LOD twins share their parent's material and are not separate role buckets.
  if (sharedMaterial) mesh.userData.spacefaceVfxSpriteLod = true; else mesh.userData.spacefaceVfxSpriteBatch = true;
  mesh.userData.spriteBucket = id;
  mesh.userData.spacefaceStructuredTransient = material.userData.spacefaceTransientTechnique;
  if (volume) {
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      material.uniforms.uWorldToClip.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      material.uniforms.uObjectToWorld.value.copy(mesh.matrixWorld);
    };
  }
  const dynamicBufferOwner = registerDynamicBufferOwner(scene, {
    id: `combat-sprite-${id}`,
    mesh,
    attributes: [{ name: 'sprite', attribute: stream }],
  });
  return {
    id,
    capacity,
    // Keep the exact texture identity beside the bucket.  The density film is referenced only
    // through a ShaderMaterial uniform, so the context-loss provider cannot discover it by
    // traversing the bucket mesh without walking arbitrary uniform dictionaries.
    texture,
    mesh,
    stream,
    row: new Float32Array(SPRITE_STRIDE),
    range: { start: 0, count: 0 },
    position,
    scale,
    roll,
    color,
    opacity,
    phase,
    axis,
    dynamicBufferOwner,
    writeCount: 0,
    cooled: 0,
    // Last state handed to commitBucket; -1/null means never committed.
    committedWriteCount: -1,
    committedVisible: null,
  };
}

function commitFlipBucket(bucket) {
  const visible = bucket.writeCount > 0;
  // Quiet flight: once an empty bucket was hidden by its last commit, later
  // empty frames submit nothing. Skipping leaves coordinator work (the
  // initial/context-restore forceFull and any unconsumed pending spans)
  // untouched until publication consumes it. The first empty commit (no
  // recorded state) and a live-to-empty transition fall through, so stale
  // instances are retired by exactly one commit that clears count/visibility.
  if (bucket.writeCount === 0
    && bucket.committedWriteCount === 0
    && bucket.committedVisible === false
    && bucket.mesh.count === 0
    && bucket.mesh.material.visible === false) {
    return;
  }
  commitBucket(bucket);
  bucket.committedWriteCount = bucket.writeCount;
  bucket.committedVisible = visible;
}

function commitBucket(bucket, materialVisible = null) {
  const visible = materialVisible !== null ? materialVisible : bucket.writeCount > 0;
  if (bucket.dynamicBufferOwner) {
    if (bucket.commitView) bucket.commitView();
    else commitDynamicBufferOwner(bucket.dynamicBufferOwner, bucket.writeCount);
    bucket.mesh.material.visible = visible;
    return;
  }
  bucket.mesh.count = bucket.writeCount;
  bucket.mesh.material.visible = visible;
  if (bucket.writeCount) {
    bucket.range.count = bucket.writeCount * SPRITE_STRIDE;
    bucket.stream.updateRanges[0] = bucket.range;
    bucket.stream.needsUpdate = true;
  }
}
