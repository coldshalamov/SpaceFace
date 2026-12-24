// Contact shadows, shield shells and socket lamps share per-frame instanced draw pools.
import { worldTime } from './worldFrame.js';
import { createContactShadowSelection, selectContactShadowsOnReceivers } from './contactShadowReceivers.js';
import * as THREE from 'three';
import {
  shieldBubbleGeometry, SHIELD_SHELL_GLSL, setShieldShellClock, shieldShellUniforms, SHIELD_FLEX_GLSL,
} from './weapons/shieldShell.js';
import { hasShieldContact, readShieldContacts, SHIELD_HIT_SLOTS } from './weapons/shieldContacts.js';
import { shouldPresentShieldBubble } from './weapons/shieldBubblePresentation.js';
import { stampContactShadowPoolPackage, stampShipAuxPoolPackage } from './rendererPoolProducer.js';
import {
  assertDynamicBufferOwnerWritable, commitDynamicBufferOwner, markDynamicBufferItems,
  registerDynamicBufferOwner, unregisterDynamicBufferOwner,
} from './dynamicBufferRanges.js';
import { dedupWarn as stormWarn } from '../core/warnDedup.js';

// ---- contact shadow disc (module-level cache so one texture serves all entities) ----------------
let _shadowTex = null;
let _shadowGeo = null;
let _shadowMat = null;
const CONTACT_SHADOW_INITIAL_CAPACITY = 256;
const CONTACT_SHADOW_POS = new THREE.Vector3();
const CONTACT_SHADOW_SCALE = new THREE.Vector3();
const CONTACT_SHADOW_MATRIX = new THREE.Matrix4();
const CONTACT_SHADOW_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const CONTACT_SHADOW_MATRIX_BINDING = 0;
const SHIP_AUX_SHIELD_INITIAL_CAPACITY = 32;
const SHIP_AUX_NAV_INITIAL_CAPACITY = 64;
const SHIP_AUX_MATRIX = 0;
const SHIP_AUX_COLOR_BINDING = 1;
const SHIP_AUX_SHIELD_FLASH = 2;
const SHIP_AUX_SHIELD_BASE = 3;
const SHIP_AUX_SHIELD_HIT0 = 4;
const EMPTY_SHIELD_HITS = new Float32Array(SHIELD_HIT_SLOTS * 4);
const SHIP_AUX_NAV_GEOMETRY = new THREE.SphereGeometry(0.025, 8, 6);
SHIP_AUX_NAV_GEOMETRY.dispose = () => {};
const SHIP_AUX_LOCAL_MATRIX = new THREE.Matrix4();
const SHIP_AUX_WORLD_MATRIX = new THREE.Matrix4();
const SHIP_AUX_COLOR = new THREE.Color();

function getContactShadowTex() {
  if (_shadowTex) return _shadowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  // Pure-black ink: a shadow pool can only darken. The old blue-violet ink read as a soft
  // purple glow disc over open space — any nonzero colour over black space is a light source,
  // and the untagged canvas also decoded the violet linearly ~4x hot. Over a lit backdrop
  // (nebula, rock, station skin) this still reads as the same painted shadow pool.
  g.addColorStop(0.0, 'rgba(0,0,0,0.66)');
  g.addColorStop(0.42, 'rgba(0,0,0,0.30)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  _shadowTex = new THREE.CanvasTexture(c);
  return _shadowTex;
}
function getContactShadowGeo() {
  if (!_shadowGeo) _shadowGeo = new THREE.CircleGeometry(1, 32);
  return _shadowGeo;
}
function getContactShadowMat() {
  if (!_shadowMat) {
    _shadowMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTex(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
  }
  return _shadowMat;
}

function attachContactShadow(mesh, entity) {
  if (!mesh || entity._noShadow) return;
  const r = Math.max(16, (entity.radius || 28) * 1.4);
  mesh.userData.contactShadowRadius = r;
  mesh.userData.hasContactShadow = true;
}

export function createContactShadowPool(scene, options = {}) {
  const pool = {
    scene,
    capacity: 0,
    mesh: null,
    receiverSelection: createContactShadowSelection(),
    records: new Map(),
    seen: new Set(),
    deferGrowth: options.deferGrowth === true,
    yieldToPostPaint: typeof options.yieldToPostPaint === 'function'
      ? options.yieldToPostPaint : null,
    prepareGpuResidency: typeof options.prepareGpuResidency === 'function'
      ? options.prepareGpuResidency : null,
    shouldDeferGrowth: typeof options.shouldDeferGrowth === 'function'
      ? options.shouldDeferGrowth : () => true,
    requestedCapacity: 0,
    pendingGrowth: null,
    _destroyed: false,
  };
  ensureContactShadowCapacity(pool, CONTACT_SHADOW_INITIAL_CAPACITY);
  return pool;
}

function registerContactShadowDynamicOwner(scene, mesh) {
  return registerDynamicBufferOwner(scene, {
    id: `contact-shadow-${mesh.id}`,
    mesh,
    attributes: [{ name: 'matrix', attribute: mesh.instanceMatrix }],
  });
}

function ensureContactShadowCapacity(pool, desired) {
  if (!pool || desired <= pool.capacity) return;
  const nextCapacity = Math.max(desired, pool.capacity ? pool.capacity * 2 : CONTACT_SHADOW_INITIAL_CAPACITY);
  const previous = pool.mesh;
  const mesh = new THREE.InstancedMesh(getContactShadowGeo(), getContactShadowMat(), nextCapacity);
  mesh.name = 'ContactShadow_Pool';
  mesh.count = 0;
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.sharedContactShadow = true;
  mesh.userData.contactShadowPool = true;
  stampContactShadowPoolPackage(mesh, nextCapacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  let dynamicBufferOwner = null;
  try {
    dynamicBufferOwner = registerContactShadowDynamicOwner(pool.scene, mesh);
    if (pool.dynamicBufferOwner) unregisterDynamicBufferOwner(pool.dynamicBufferOwner);
  } catch (error) {
    if (dynamicBufferOwner) unregisterDynamicBufferOwner(dynamicBufferOwner);
    mesh.dispose();
    throw error;
  }
  pool.mesh = mesh;
  pool.capacity = nextCapacity;
  pool.dynamicBufferOwner = dynamicBufferOwner;
  if (pool.records) pool.records.clear();
  if (previous && pool.scene) {
    pool.scene.remove(previous);
    if (typeof previous.dispose === 'function') previous.dispose();
  }
  if (pool.scene) pool.scene.add(mesh);
}

// Mirror the record filters in syncContactShadowPool so growth demand counts only the records
// that can actually occupy a slot — filtered records must not trigger a pool swap.
function contactShadowCapacityDemand(records, meshes) {
  let demand = 0;
  for (const item of records) {
    const entity = item && item.entity || item;
    if (!entity || entity.alive === false || entity._noShadow) continue;
    const mesh = item && item.mesh || (meshes && meshes.get(entity.id));
    // FLOOR-GRAVITY-1: a free body on an arena floor casts the same pooled ink.
    const freeBody = !!(mesh && mesh.userData && mesh.userData.freeAttitude === true);
    if (entity.type !== 'ship' && entity.type !== 'station' && !freeBody) continue;
    if (!mesh || mesh.visible === false || !(mesh.userData && (mesh.userData.hasContactShadow || freeBody))) continue;
    demand++;
  }
  return demand;
}

function queueContactShadowGrowth(pool, demand) {
  if (!pool || pool._destroyed === true || pool.deferGrowth !== true) return null;
  if (pool.shouldDeferGrowth() !== true) return null;
  pool.requestedCapacity = Math.max(pool.requestedCapacity || 0, demand || 0);
  if (pool.pendingGrowth) return pool.pendingGrowth;
  // A persistently-failing admission used to re-queue from .finally at promise
  // cadence — warn+requeue forever inside the failure window it reports on.
  // Park the next mint for 1s after a fault; the per-frame demand consult in
  // syncContactShadowPool retries naturally once the park expires.
  const faultRetryAt = pool._growthFaultRetryAt || 0;
  if (faultRetryAt > Date.now()) return null;
  const yieldToPostPaint = pool.yieldToPostPaint;
  const prepareGpuResidency = pool.prepareGpuResidency;
  if (typeof yieldToPostPaint !== 'function' || typeof prepareGpuResidency !== 'function') return null;

  const growth = Promise.resolve().then(async () => {
    await yieldToPostPaint();
    if (pool._destroyed === true || pool.shouldDeferGrowth() !== true) return false;
    const detached = { capacity: 0, mesh: null, scene: null, records: null };
    // A detached pool starts empty, so its internal doubling would bottom out at the initial
    // capacity — drive the desired size from the live pool to preserve amortized doubling.
    ensureContactShadowCapacity(
      detached,
      Math.max(pool.requestedCapacity || 0, (pool.capacity || 0) * 2),
    );
    const mesh = detached.mesh;
    if (!mesh) return false;
    let owner = null;
    try {
      // The residency pass rejects zero-count InstancedMesh roots because they cannot submit;
      // give only the detached proxy one instance, then restore before activation.
      mesh.count = 1;
      try {
        await prepareGpuResidency([mesh]);
      } finally {
        mesh.count = 0;
      }
      if (pool._destroyed === true) {
        mesh.dispose();
        return false;
      }
      owner = registerContactShadowDynamicOwner(pool.scene, mesh);
      const previous = pool.mesh;
      if (pool.dynamicBufferOwner) unregisterDynamicBufferOwner(pool.dynamicBufferOwner);
      pool.mesh = mesh;
      pool.capacity = detached.capacity;
      pool.dynamicBufferOwner = owner;
      owner = null;
      if (pool.records) pool.records.clear();
      if (previous && pool.scene) pool.scene.remove(previous);
      if (pool.scene) pool.scene.add(mesh);
      if (previous && typeof previous.dispose === 'function') previous.dispose();
      return true;
    } catch (error) {
      if (owner) unregisterDynamicBufferOwner(owner);
      mesh.dispose();
      pool.requestedCapacity = pool.capacity;
      pool._growthFaultRetryAt = Date.now() + 1000;
      stormWarn('pool-contact-shadow-growth',
        '[render] deferred contact shadow pool admission failed', error);
      return false;
    }
  }).finally(() => {
    if (pool.pendingGrowth === growth) pool.pendingGrowth = null;
    if (pool._destroyed === true) return;
    if ((pool.requestedCapacity || 0) > pool.capacity) queueContactShadowGrowth(pool, pool.requestedCapacity);
  });
  pool.pendingGrowth = growth;
  return growth;
}

export function syncContactShadowPool(pool, frameOrRecords, meshes) {
  if (!pool || !pool.mesh) return;
  const selection = pool.receiverSelection ||= createContactShadowSelection();
  selection.floorY = Number.isFinite(pool.floorY) ? pool.floorY : null;
  const records = selectContactShadowsOnReceivers(selection, frameOrRecords, meshes);
  // Synchronous growth uploads the new instance buffer inside the presented pass. During flight
  // the pool defers: demand beyond capacity queues a detached replacement that is uploaded
  // post-paint and activated atomically; this frame's overflow simply skips a shadow.
  const deferred = pool.deferGrowth === true && pool.shouldDeferGrowth() === true;
  if (deferred) {
    const demand = contactShadowCapacityDemand(records, meshes);
    if (demand > pool.capacity) queueContactShadowGrowth(pool, demand);
  } else {
    ensureContactShadowCapacity(pool, records.length);
  }
  assertDynamicBufferOwnerWritable(pool.dynamicBufferOwner);
  let count = 0;
  let dirty = false;
  const priorRecords = pool.records || (pool.records = new Map());
  const seen = pool.seen || (pool.seen = new Set());
  seen.clear();
  for (const item of records) {
    const entity = item && item.entity || item;
    if (!entity || entity.alive === false || entity._noShadow) continue;
    const mesh = item && item.mesh || (meshes && meshes.get(entity.id));
    // FLOOR-GRAVITY-1: a free body on an arena floor casts the same pooled ink.
    const freeBody = !!(mesh && mesh.userData && mesh.userData.freeAttitude === true);
    if (entity.type !== 'ship' && entity.type !== 'station' && !freeBody) continue;
    if (!mesh || mesh.visible === false || !(mesh.userData && (mesh.userData.hasContactShadow || freeBody))) continue;
    if (deferred) {
      if (count >= pool.capacity) break;
    } else {
      ensureContactShadowCapacity(pool, count + 1);
    }
    const radius = item.shadowRadius;
    // The receiver selector returns world-space ink wholly supported by the deck.
    const x = item.shadowX, y = item.shadowY, z = item.shadowZ;
    seen.add(entity.id);
    let prev = priorRecords.get(entity.id);
    if (!prev || prev.index !== count ||
        Math.abs(prev.x - x) > 0.01 || Math.abs(prev.y - y) > 0.01 || Math.abs(prev.z - z) > 0.01 || Math.abs(prev.radius - radius) > 0.01) {
      CONTACT_SHADOW_POS.set(x, y, z);
      CONTACT_SHADOW_SCALE.set(radius, radius, radius);
      CONTACT_SHADOW_MATRIX.compose(CONTACT_SHADOW_POS, CONTACT_SHADOW_QUAT, CONTACT_SHADOW_SCALE);
      assertDynamicBufferOwnerWritable(pool.dynamicBufferOwner);
      markDynamicBufferItems(pool.dynamicBufferOwner, CONTACT_SHADOW_MATRIX_BINDING, count);
      pool.mesh.setMatrixAt(count, CONTACT_SHADOW_MATRIX);
      if (!prev) {
        prev = { index: count, x, y, z, radius };
        priorRecords.set(entity.id, prev);
      } else {
        prev.index = count; prev.x = x; prev.y = y; prev.z = z; prev.radius = radius;
      }
      dirty = true;
    }
    count++;
  }
  for (const id of priorRecords.keys()) {
    if (!seen.has(id)) priorRecords.delete(id);
  }
  pool.mesh.visible = count > 0;
  if (pool.dynamicBufferOwner) {
    commitDynamicBufferOwner(pool.dynamicBufferOwner, count);
  } else {
    if (pool.mesh.count !== count) {
      pool.mesh.count = count;
      dirty = true;
    }
    if (dirty) pool.mesh.instanceMatrix.needsUpdate = true;
  }
}

const SHIELD_POOL_VERT = /* glsl */`
  ${SHIELD_FLEX_GLSL}
  attribute float instanceFlash;
  attribute float instanceBase;
  attribute vec4 instanceHit0;
  attribute vec4 instanceHit1;
  attribute vec4 instanceHit2;
  attribute vec4 instanceHit3;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vInstanceColor;
  varying float vFlash;
  varying float vBase;
  varying vec4 vHit0;
  varying vec4 vHit1;
  varying vec4 vHit2;
  varying vec4 vHit3;
  varying vec3 vObjDir;
  void main() {
    mat4 instanceModel = modelMatrix * instanceMatrix;
    vNormal = normalize(mat3(instanceModel) * normal);
    float radius = sfMembraneRadius(vNormal,instanceHit0,instanceHit1,instanceHit2,instanceHit3);
    vec4 wp = instanceModel * vec4(position * radius, 1.0);
    vWorldPos = wp.xyz;
    // Object space is shared with the per-ship lane: the panel lattice is welded to the hull.
    vObjDir = normalize(position);
    vInstanceColor = instanceColor;
    vFlash = instanceFlash;
    vBase = instanceBase;
    vHit0 = instanceHit0;
    vHit1 = instanceHit1;
    vHit2 = instanceHit2;
    vHit3 = instanceHit3;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
// Composed from the same shared shell construction as the per-ship material in shipKit.js, so the
// pooled and fallback shields respond to the same four live contacts.
const SHIELD_POOL_FRAG = /* glsl */`
  precision highp float;
  ${SHIELD_SHELL_GLSL}
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vInstanceColor;
  varying float vFlash;
  varying float vBase;
  varying vec4 vHit0;
  varying vec4 vHit1;
  varying vec4 vHit2;
  varying vec4 vHit3;
  varying vec3 vObjDir;
  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    // Summed before the response clamps it, so overlapping fresh hits saturate one local core
    // instead of adding up into a filled cap across the shell.
    vec2 contact = sfShieldContact(N, vHit0) + sfShieldContact(N, vHit1)
      + sfShieldContact(N, vHit2) + sfShieldContact(N, vHit3);
    gl_FragColor = sfShieldShellResponse(
      sfShieldPanels(normalize(vObjDir)), sfShieldRim(N, V), vFlash, vBase, contact, vInstanceColor);
  }
`;

/** Shields read on impact instead of coating every healthy ship in a permanent translucent sphere. */

export function createShipAuxPool(scene, options = {}) {
  const pool = {
    scene,
    shield: { capacity: 0, mesh: null, material: createShieldAuxMaterial() },
    nav: { capacity: 0, mesh: null, material: createNavLightAuxMaterial() },
    entityPasses: 0,
    entitiesVisited: 0,
    deferGrowth: options.deferGrowth === true,
    yieldToPostPaint: typeof options.yieldToPostPaint === 'function'
      ? options.yieldToPostPaint : null,
    prepareGpuResidency: typeof options.prepareGpuResidency === 'function'
      ? options.prepareGpuResidency : null,
    shouldDeferGrowth: typeof options.shouldDeferGrowth === 'function'
      ? options.shouldDeferGrowth : () => true,
    pendingGrowth: null,
    requestedShieldCapacity: 0,
    requestedNavCapacity: 0,
  };
  ensureShipAuxCapacity(pool, 'shield', SHIP_AUX_SHIELD_INITIAL_CAPACITY);
  ensureShipAuxCapacity(pool, 'nav', SHIP_AUX_NAV_INITIAL_CAPACITY);
  return pool;
}

function createShieldAuxMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: SHIELD_POOL_VERT,
    fragmentShader: SHIELD_POOL_FRAG,
    // One shared float. The shell's own circulation runs on the simulation clock, so a loaded
    // shield is visibly working instead of being a still picture that only ramps in brightness.
    uniforms: shieldShellUniforms(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });
}

function createNavLightAuxMaterial() {
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    fog: false,
  });
}

// Both auxiliary draws start with matrix and colour. The shield appends
// flash, base and one binding per strike. Growth, upload and the standalone
// fallback all use this same order so no attribute is lost during a handoff.
function createShipAuxBatch(pool, kind, capacity, preserve = 0) {
  const previous = pool[kind];
  const shield = kind === 'shield';
  const geometry = shield ? shieldBubbleGeometry().clone() : SHIP_AUX_NAV_GEOMETRY;
  const attribute = size => new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size)
    .setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.InstancedMesh(geometry, previous.material, capacity);
  mesh.name = shield ? 'ShipShieldBubble_Pool' : 'ShipNavLight_Pool';
  mesh.count = 0;
  mesh.visible = false;
  mesh.renderOrder = shield ? 2 : 3;
  mesh.frustumCulled = false;
  mesh.userData.spacefaceTags = shield ? { vfxRole: 'shieldBubblePool' } : { damageRole: 'navLightPool' };
  mesh.userData.shipAuxPool = shield ? 'shieldBubble' : 'navLight';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = attribute(3);
  const bindings = [
    { name: 'matrix', attribute: mesh.instanceMatrix },
    { name: 'color', attribute: mesh.instanceColor },
  ];
  if (shield) {
    const add = (name, key, size) => {
      const buffer = attribute(size);
      geometry.setAttribute(key, buffer);
      bindings.push({ name, attribute: buffer });
    };
    add('flash', 'instanceFlash', 1);
    add('base', 'instanceBase', 1);
    for (let i = 0; i < SHIELD_HIT_SLOTS; i++) add('hit' + i, 'instanceHit' + i, 4);
  }
  stampShipAuxPoolPackage(mesh, kind, capacity);
  if (preserve) for (let i = 0; i < bindings.length; i++) {
    const source = previous.bindings[i].attribute;
    bindings[i].attribute.array.set(source.array.subarray(0, preserve * source.itemSize));
  }
  return { kind, mesh, capacity, bindings, dirtyMask: 0, dynamicBufferOwner: null };
}

function disposeShipAuxMesh(mesh) {
  if (mesh.geometry !== SHIP_AUX_NAV_GEOMETRY) mesh.geometry.dispose();
  mesh.dispose();
}

function installShipAuxBatches(pool, batches) {
  try {
    // Register all prepared buffers before detaching either live draw.
    for (const batch of batches) {
      batch.dynamicBufferOwner = registerDynamicBufferOwner(pool.scene, {
        id: 'ship-aux-' + batch.kind + '-' + batch.mesh.id, mesh: batch.mesh, attributes: batch.bindings,
      });
    }
    for (const batch of batches) {
      const target = pool[batch.kind], old = target.mesh;
      if (target.dynamicBufferOwner) unregisterDynamicBufferOwner(target.dynamicBufferOwner);
      Object.assign(target, batch);
      if (old) {
        old.removeFromParent();
        disposeShipAuxMesh(old);
      }
      pool.scene?.add(batch.mesh);
    }
  } catch (error) {
    for (const batch of batches) {
      if (pool[batch.kind].mesh === batch.mesh) continue;
      if (batch.dynamicBufferOwner) unregisterDynamicBufferOwner(batch.dynamicBufferOwner);
      disposeShipAuxMesh(batch.mesh);
    }
    throw error;
  }
}

function ensureShipAuxCapacity(pool, kind, desired, preserve = 0) {
  const current = pool[kind].capacity;
  if (desired <= current) return;
  installShipAuxBatches(pool, [createShipAuxBatch(pool, kind, Math.max(desired, current * 2), preserve)]);
}

function shipAuxCapacityDemand(frameOrEntities, meshes) {
  const classifiedFrame = frameOrEntities && Array.isArray(frameOrEntities.shipAux)
    ? frameOrEntities
    : null;
  const entities = classifiedFrame ? classifiedFrame.shipAux : frameOrEntities;
  let shield = 0;
  let nav = 0;
  if (!Array.isArray(entities)) return { shield, nav };
  for (const item of entities) {
    const entity = item && item.entity || item;
    if (!entity || entity.alive === false || entity.type !== 'ship') continue;
    const root = item && item.mesh || (meshes && meshes.get(entity.id));
    if (!root || root.visible === false || !root.userData) continue;
    const bubble = root.userData.shieldBubble;
    if (bubble) {
      const uniforms = bubble.material && bubble.material.uniforms;
      const flash = uniforms && uniforms.uFlash ? uniforms.uFlash.value || 0 : 0;
      if (shouldPresentShieldBubble(entity.shield, flash, hasShieldContact(entity.id))) shield++;
    }
    for (const source of getPooledNavLightSources(root)) {
      nav += Math.max(0, Number(source && source.count) || 0);
    }
  }
  return { shield, nav };
}

/** Size the exact loading/sector census before its renderer-owned pool roots are published. */
export function ensureShipAuxPoolCapacityForFrame(pool, frameOrEntities, meshes) {
  if (!pool) return { shield: 0, nav: 0 };
  const demand = shipAuxCapacityDemand(frameOrEntities, meshes);
  ensureShipAuxCapacity(pool, 'shield', demand.shield);
  ensureShipAuxCapacity(pool, 'nav', demand.nav);
  return demand;
}

function queueShipAuxPoolGrowth(pool, shieldCapacity, navCapacity) {
  if (!pool || pool._destroyed === true || pool.deferGrowth !== true) return null;
  if (pool.shouldDeferGrowth() !== true) return null;
  pool.requestedShieldCapacity = Math.max(pool.requestedShieldCapacity || 0, shieldCapacity || 0);
  pool.requestedNavCapacity = Math.max(pool.requestedNavCapacity || 0, navCapacity || 0);
  if (pool.pendingGrowth) return pool.pendingGrowth;
  // Same fault-park as the contact-shadow sibling: a persistently-failing
  // admission re-queued at promise cadence before this gate — one mint/sec
  // while the demand consult keeps re-offering growth each frame.
  const growthFaultRetryAt = pool._growthFaultRetryAt || 0;
  if (growthFaultRetryAt > Date.now()) return null;
  const yieldToPostPaint = pool.yieldToPostPaint;
  const prepareGpuResidency = pool.prepareGpuResidency;
  if (typeof yieldToPostPaint !== 'function' || typeof prepareGpuResidency !== 'function') return null;

  const growth = Promise.resolve().then(async () => {
    await yieldToPostPaint();
    if (pool._destroyed === true || pool.shouldDeferGrowth() !== true) return false;
    const batches = [];
    if (pool.requestedShieldCapacity > pool.shield.capacity) {
      batches.push(createShipAuxBatch(pool, 'shield', pool.requestedShieldCapacity));
    }
    if (pool.requestedNavCapacity > pool.nav.capacity) {
      batches.push(createShipAuxBatch(pool, 'nav', pool.requestedNavCapacity));
    }
    if (!batches.length) return false;
    let handedOff = false;
    try {
      // Only the clipped residency pass may draw an unpublished allocation.
      const roots = batches.map(batch => batch.mesh);
      for (const root of roots) root.count = 1;
      await prepareGpuResidency(roots);
      for (const root of roots) root.count = 0;
      if (pool._destroyed === true) return false;
      handedOff = true;
      installShipAuxBatches(pool, batches);
      return true;
    } catch (error) {
      pool.requestedShieldCapacity = pool.shield.capacity;
      pool.requestedNavCapacity = pool.nav.capacity;
      pool._growthFaultRetryAt = Date.now() + 1000;
      stormWarn('pool-ship-aux-growth',
        '[render] deferred ship auxiliary pool admission failed', error);
      return false;
    } finally {
      if (!handedOff) for (const batch of batches) disposeShipAuxMesh(batch.mesh);
    }
  }).finally(() => {
    if (pool.pendingGrowth === growth) pool.pendingGrowth = null;
    if (pool._destroyed === true) return;
    if (pool.requestedShieldCapacity > pool.shield.capacity
        || pool.requestedNavCapacity > pool.nav.capacity) {
      queueShipAuxPoolGrowth(
        pool,
        pool.requestedShieldCapacity,
        pool.requestedNavCapacity,
      );
    }
  });
  pool.pendingGrowth = growth;
  return growth;
}

export async function waitForShipAuxPoolGrowth(pool) {
  while (pool && pool.pendingGrowth) await pool.pendingGrowth;
  return true;
}

/**
 * Advance the pooled shield shell's clock from the SIMULATION clock, so a paused game freezes the
 * shell with everything else, and hold it still under reduced motion.
 */
export function tickShieldShellClock(pool, state) {
  if (pool) {
    pool.state = state;
    pool.simTime = worldTime();
  }
  const material = pool && pool.shield && pool.shield.material;
  if (!material) return 0;
  const video = state && state.settings && state.settings.video;
  const a11y = state && state.settings && state.settings.accessibility;
  const motionReduce = !!((video && video.motionReduce) || (a11y && (a11y.reducedMotion || a11y.motionReduce)));
  return setShieldShellClock(material, worldTime(), motionReduce);
}

// Presentation-owned lamp-flash latches live on state.render.lampFlashes
// ({ ship: Map, dock: Map } of entityId -> { until, generation }). Render never
// writes entity.data — the worker lane mirrors entities read-only, and
// snapshotEntity hashes data — so the event bus handlers park the flash window
// here instead of on the entity. A record also stamps the occupant generation
// it was written for so a recycled id cannot inherit a dead occupant's flash.
function lampFlashChannels(state) {
  if (!state || typeof state !== 'object') return null;
  const render = state.render || (state.render = {});
  let channels = render.lampFlashes;
  if (!channels || !(channels.ship instanceof Map) || !(channels.dock instanceof Map)) {
    channels = { ship: new Map(), dock: new Map() };
    render.lampFlashes = channels;
  }
  return channels;
}

// A dead occupant's latch must not outlive it: prune records stamped for the
// destroyed generation. A receipt without a generation clears by id outright —
// the death itself is the authoritative fact. Generation-stamped pruning keeps
// a replacement occupant's fresh flash alive through journal replay.
function prunePresentationLampFlashes(state, id, generation) {
  const flashes = state && state.render && state.render.lampFlashes;
  if (!flashes) return;
  const ship = flashes.ship && flashes.ship.get(id);
  if (ship && (generation == null || ship.generation === generation)) flashes.ship.delete(id);
  const dock = flashes.dock && flashes.dock.get(id);
  if (dock && (generation == null || dock.generation === generation)) flashes.dock.delete(id);
}

/**
 * Resolve the active lamp-flash window end for an entity: the presentation
 * latch written by the bus handler (generation-checked) OR the sim-owned
 * entity.data flag, which render reads but never writes. Returns null when no
 * source is flashing. An expired or generation-stale latch is pruned here —
 * deleting a Map record is presentation bookkeeping, not a sim write.
 */
function lampFlashUntilFor(entity, flashes, flagKey, untilKey, now, fallbackWindow) {
  if (!entity) return null;
  let until = null;
  const record = flashes ? flashes.get(entity.id) : null;
  if (record) {
    if (record.generation === (entity.occupantGeneration ?? null)) until = record.until;
    else flashes.delete(entity.id); // a different occupant owns this id now
  }
  const data = entity.data;
  if (data && data[flagKey]) {
    const dataUntil = Number.isFinite(data[untilKey]) ? data[untilKey] : (now + fallbackWindow);
    until = until == null ? dataUntil : Math.max(until, dataUntil);
  }
  return until;
}

/**
 * Compute the near-miss flash multiplier for a ship's running/nav lights (PL-01).
 * Emits two flashes across the flash window, respecting reduced flash,
 * and expires the presentation latch when the duration is over.
 */
export function computeNearMissLampFlash(entity, now, reducedFlash = false, flashes = null) {
  const until = lampFlashUntilFor(entity, flashes, 'lampsFlashing', 'lampFlashUntil', now, 2.0);
  if (until == null) return 1.0;
  if (now >= until) {
    if (flashes) flashes.delete(entity.id);
    return 1.0;
  }
  const duration = 2.0;
  const elapsed = Math.max(0, duration - (until - now));
  // Two flashes:
  // Pulse 1: 0.00s to 0.22s
  // Pulse 2: 0.38s to 0.60s
  const inPulse1 = elapsed >= 0.0 && elapsed <= 0.22;
  const inPulse2 = elapsed >= 0.38 && elapsed <= 0.60;
  if (inPulse1 || inPulse2) {
    return reducedFlash ? 1.7 : 4.2;
  }
  return 1.0;
}

/**
 * Compute the applause dock lamp flash multiplier for a station (PL-08).
 * Emits two flashes across the flash window, respecting reduced flash,
 * and expires the presentation latch when the duration is over.
 */
export function computeStationDockLampFlash(stationEntity, now, reducedFlash = false, flashes = null) {
  // Packet PL-08: on 0.15 s, off 0.15 s, on 0.15 s, off; the window is 0.45 s.
  const duration = 0.45;
  const until = lampFlashUntilFor(
    stationEntity, flashes, 'dockLampsFlashing', 'dockLampFlashUntil', now, duration,
  );
  if (until == null) return 1.0;
  if (now >= until) {
    if (flashes) flashes.delete(stationEntity.id);
    return 1.0;
  }
  const elapsed = Math.max(0, duration - (until - now));
  if (elapsed <= 0.15 || (elapsed >= 0.30 && elapsed <= 0.45)) {
    return reducedFlash ? 1.8 : 4.5;
  }
  return 1.0;
}

/**
 * Apply the applause dock lamp flash to all blinkers/lamps on the station mesh hierarchy.
 */
export function applyStationDockLampFlash(mesh, stationEntity, now, reducedFlash = false, flashes = null) {
  if (!mesh || !stationEntity) return 1.0;
  const mult = computeStationDockLampFlash(stationEntity, now, reducedFlash, flashes);
  if (mesh.traverse) {
    mesh.traverse((child) => {
      const bl = child.userData && child.userData.blink;
      if (bl) {
        const base = Number.isFinite(bl.base) ? bl.base : 3.4;
        const mat = child.material;
        if (mat && Number.isFinite(mat.emissiveIntensity)) {
          if (mult > 1.0) {
            mat.emissiveIntensity = base * mult;
          } else {
            mat.emissiveIntensity = base;
          }
        }
      }
    });
  }
  return mult;
}

export function syncShipAuxPools(pool, frameOrEntities, meshes, state = pool && pool.state) {
  if (!pool) return;
  const now = (pool && Number(pool.simTime)) || worldTime();
  const reducedFlash = !!(state && state.settings && (
    state.settings.video?.flashReduce
    || state.settings.accessibility?.flashReduce
    || state.settings.accessibility?.reducedFlash
  ));
  const classifiedFrame = frameOrEntities && Array.isArray(frameOrEntities.shipAux)
    ? frameOrEntities
    : null;
  const entities = classifiedFrame ? classifiedFrame.shipAux : frameOrEntities;
  if (!Array.isArray(entities)) return;
  // Presentation-owned flash latches (worker lane carries the flash on the bus,
  // not in entity.data); resolved once outside the per-entity loop.
  const shipLampFlashes = state && state.render && state.render.lampFlashes
    && state.render.lampFlashes.ship instanceof Map ? state.render.lampFlashes.ship : null;
  let shieldCount = 0;
  let navCount = 0;
  const { shield, nav } = pool;
  let entitiesVisited = classifiedFrame ? classifiedFrame.entitiesVisited : 0;
  const sceneTruthArmed = (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) && globalThis.__SF_SCENE_TRUTH_WITNESS__ === true;
  for (const item of entities) {
    if (!classifiedFrame) entitiesVisited++;
    const entity = item && item.entity || item;
    if (!entity || entity.alive === false || entity.type !== 'ship') continue;
    const root = item && item.mesh || (meshes && meshes.get(entity.id));
    if (!root || root.visible === false || !root.userData) continue;
    const bubble = root.userData.shieldBubble;
    if (bubble) {
      bubble.visible = false;
      if (sceneTruthArmed) bubble.userData.sceneTruthShieldInstance = -1;
      const uniforms = bubble.material && bubble.material.uniforms;
      const flash = uniforms && uniforms.uFlash ? uniforms.uFlash.value || 0 : 0;
      const contacts = readShieldContacts(entity.id);
      if (shouldPresentShieldBubble(entity.shield, flash, !!contacts)) {
        const index = shieldCount++;
        if (index >= shield.capacity && !pool.deferGrowth) ensureShipAuxCapacity(pool, 'shield', shieldCount, index);
        if (index < shield.capacity) {
          if (sceneTruthArmed) bubble.userData.sceneTruthShieldInstance = index;
          bubble.updateWorldMatrix(true, false);
          writeAuxMatrix(shield, index, bubble.matrixWorld);
          const color = uniforms?.uColor?.value;
          writeAuxColor(shield, index, color?.isColor ? color : SHIP_AUX_COLOR.set(0x5fd0ff));
          writeAuxScalar(shield, index, SHIP_AUX_SHIELD_FLASH, flash);
          writeAuxScalar(shield, index, SHIP_AUX_SHIELD_BASE, uniforms?.uBase?.value || 0);
          writeShieldHits(shield, index, contacts || EMPTY_SHIELD_HITS);
        }
      }
    }

    const sources = getPooledNavLightSources(root);
    for (const source of sources) {
      source.visible = false;
      const sourceCount = Math.max(0, source.count || 0);
      if (!sourceCount) continue;
      source.updateWorldMatrix(true, false);
      if (navCount + sourceCount > nav.capacity && !pool.deferGrowth) {
        ensureShipAuxCapacity(pool, 'nav', navCount + sourceCount, navCount);
      }
      const mat = Array.isArray(source.material) ? source.material[0] : source.material;
      const base = mat && mat.emissive && mat.emissive.isColor ? mat.emissive : (mat && mat.color && mat.color.isColor ? mat.color : SHIP_AUX_COLOR.set(0x88eeff));
      let intensity = mat && Number.isFinite(mat.emissiveIntensity) ? mat.emissiveIntensity : 1;
      if ((entity.data && entity.data.lampsFlashing) || (shipLampFlashes && shipLampFlashes.has(entity.id))) {
        intensity *= computeNearMissLampFlash(entity, now, reducedFlash, shipLampFlashes);
      }
      SHIP_AUX_COLOR.copy(base).multiplyScalar(Math.max(0, intensity));
      if (mat && Number.isFinite(mat.opacity)) SHIP_AUX_COLOR.multiplyScalar(Math.max(0, mat.opacity));
      for (let i = 0; i < sourceCount; i++) {
        const navIndex = navCount++;
        if (navIndex >= nav.capacity) continue;
        source.getMatrixAt(i, SHIP_AUX_LOCAL_MATRIX);
        SHIP_AUX_WORLD_MATRIX.multiplyMatrices(source.matrixWorld, SHIP_AUX_LOCAL_MATRIX);
        writeAuxMatrix(nav, navIndex, SHIP_AUX_WORLD_MATRIX);
        writeAuxColor(nav, navIndex, SHIP_AUX_COLOR);
      }
    }
  }
  commitShipAuxBatch(shield, shieldCount);
  commitShipAuxBatch(nav, navCount);

  pool.entityPasses = 1;
  pool.entitiesVisited = entitiesVisited;
  if (pool.deferGrowth === true
      && (shieldCount > pool.shield.capacity || navCount > pool.nav.capacity)) {
    queueShipAuxPoolGrowth(pool, shieldCount, navCount);
  }
}

function markShipAuxWrite(batch, binding, index) {
  const owner = batch.dynamicBufferOwner;
  if (!owner) {
    batch.dirtyMask |= 1 << binding;
    return;
  }
  assertDynamicBufferOwnerWritable(owner);
  markDynamicBufferItems(owner, binding, index);
}

function commitShipAuxBatch(batch, demand) {
  const count = Math.min(demand, batch.capacity);
  batch.mesh.visible = count > 0;
  if (batch.dynamicBufferOwner) {
    commitDynamicBufferOwner(batch.dynamicBufferOwner, count);
    return;
  }
  batch.mesh.count = count;
  for (let i = 0, bits = batch.dirtyMask; bits; bits >>>= 1, i++) {
    if (bits & 1) batch.bindings[i].attribute.needsUpdate = true;
  }
  batch.dirtyMask = 0;
}

function writeAuxMatrix(batch, index, matrix) {
  const target = batch.mesh.instanceMatrix.array, source = matrix.elements;
  const offset = index * 16;
  for (let i = 0; i < 16; i++) {
    // A parked body's world coordinates can round by much more than epsilon.
    const previous = target[offset + i];
    if (Math.abs(previous - source[i]) > 1e-6 && previous !== Math.fround(source[i])) {
      markShipAuxWrite(batch, SHIP_AUX_MATRIX, index);
      batch.mesh.setMatrixAt(index, matrix);
      return;
    }
  }
}

function writeAuxColor(batch, index, color) {
  const target = batch.mesh.instanceColor.array;
  const offset = index * 3;
  if (Math.abs(target[offset] - color.r) <= 1e-6
      && Math.abs(target[offset + 1] - color.g) <= 1e-6
      && Math.abs(target[offset + 2] - color.b) <= 1e-6) return;
  markShipAuxWrite(batch, SHIP_AUX_COLOR_BINDING, index);
  batch.mesh.setColorAt(index, color);
}

function writeAuxScalar(batch, index, binding, value) {
  const attribute = batch.bindings[binding].attribute;
  if (Math.abs(attribute.array[index] - value) <= 1e-6) return;
  markShipAuxWrite(batch, binding, index);
  attribute.setX(index, value);
}

function writeShieldHits(batch, index, hits) {
  const offset = index * 4;
  for (let hit = 0; hit < SHIELD_HIT_SLOTS; hit++) {
    const binding = SHIP_AUX_SHIELD_HIT0 + hit;
    const attribute = batch.bindings[binding].attribute;
    const array = attribute.array, start = hit * 4;
    if (Math.abs(array[offset] - hits[start]) <= 1e-5
        && Math.abs(array[offset + 1] - hits[start + 1]) <= 1e-5
        && Math.abs(array[offset + 2] - hits[start + 2]) <= 1e-5
        && Math.abs(array[offset + 3] - hits[start + 3]) <= 1e-5) continue;
    markShipAuxWrite(batch, binding, index);
    attribute.setXYZW(index, hits[start], hits[start + 1], hits[start + 2], hits[start + 3]);
  }
}

function getPooledNavLightSources(root) {
  if (!root || !root.userData) return [];
  let sources = root.userData.__pooledNavLightSources;
  if (sources) return sources;
  sources = [];
  root.traverse((object) => {
    if (!object || !object.isInstancedMesh || object.name !== 'GLTFKit_Nav_Lights') return;
    if (!object.userData || object.userData.damageRole !== 'navLight') return;
    sources.push(object);
  });
  root.userData.__pooledNavLightSources = sources;
  return sources;
}

export { shouldPresentShieldBubble, SHIP_AUX_NAV_GEOMETRY, attachContactShadow, lampFlashChannels, prunePresentationLampFlashes };
