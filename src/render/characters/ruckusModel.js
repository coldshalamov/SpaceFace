/** RUCKUS is the Blender-authored mesh, not a procedural substitute.
 * Its generated GLBs are decoded into shared templates. Cold restored roots join the same warm.
 * This deliberately supports only the validated rigid, texture-free GLB subset emitted by
 * tools/ruckus/pack-model.mjs. Unsupported assets fail loudly at build/test time.
 */
import { disposeCharacterVisual } from '../disposeSubtree.js';
import * as THREE from 'three';
import { RUCKUS_MESH_KEYS, RUCKUS_MESH_ASSETS } from './ruckusMeshData.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { RUCKUS as C } from '../../data/ruckus.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { primeDrawnCullStamps } from '../visualCullRadius.js';
import { getWorldFrame } from '../worldFrame.js';
import { decodeGlbBuffer } from '../renderPackageLoader.js';
import { cloneObjectPreservingUserData, cloneMaterialPreservingUserData } from '../userDataClone.js';
import { clamp01Number } from '../../core/math.js';
const templates = new Map();
// The decoded GLB documents per key — one decode per authored file, reused by every template
// build and instance. Populated only by warmRuckusModel() through the shared GLB decode path.
const parsedDocs = new Map();
// Node-only cold path keeps model/unit tooling independent of a browser server: the same files are
// read from disk, then decoded through the same renderPackageLoader GLB path the browser uses.
function readRuckusGlb(key) {
  if (!import.meta.url.startsWith('file:')) return null;
  const fs = globalThis.process?.getBuiltinModule?.('fs');
  if (!fs) throw new Error('RU-7 Node asset read is unavailable');
  const file = fs.readFileSync(new URL(`../../../${RUCKUS_MESH_ASSETS[key]}`, import.meta.url));
  return new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
}

async function fetchRuckusGlb(key, signal) {
  // A browser realm always fetches (the URL is served by the page); a Node tool/test reads the
  // same checked-in file from disk. A test that installs `window` shapes the browser route.
  if (typeof window === 'undefined') {
    const cold = readRuckusGlb(key);
    if (cold) return cold;
  }
  if (typeof fetch !== 'function') throw new Error(`RU-7 asset "${key}" has no fetch on this host`);
  const url = runtimeAssetUrl(RUCKUS_MESH_ASSETS[key], import.meta.url);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`RU-7 asset fetch failed (${response.status}): ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

function stampRuckusTemplate(root) {
  root.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = object.receiveShadow = true;
    const geometry = object.geometry;
    if (geometry) {
      geometry.userData = { ...(geometry.userData || {}), spacefaceSharedAsset: true };
      geometry.computeBoundingSphere();
    }
    const materials = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
    for (const material of materials) {
      material.userData = {
        ...(material.userData || {}),
        spacefaceSharedAsset: true,
        ruckusEmission: Number(material.emissiveIntensity) || 1,
      };
    }
  });
}

// Sliced template build (wave-142): templateSteps yields between decode sub-steps — the decoded
// document is already in memory, so the remaining work is the shared stamp and cache — keeping the
// demand warm in sub-frame tasks. template() keeps the synchronous contract: it pumps the same
// generator to completion, so a real consumer arriving mid-warm finishes the in-flight build
// instead of duplicating it.
const pendingTemplates = new Map();
function* templateSteps(key) {
  if (!RUCKUS_MESH_KEYS.includes(key)) throw Error(`Unknown RU-7 asset ${key}`);
  const gltf = parsedDocs.get(key);
  if (!gltf || !gltf.scene) {
    throw new Error(
      `RU-7 asset "${key}" template was read before its GLB was decoded. This is unreachable `
      + 'when the authored root has completed warmRuckusModel().',
    );
  }
  yield;
  stampRuckusTemplate(gltf.scene);
  templates.set(key, gltf.scene);
  return gltf.scene;
}
function template(key) {
  if (templates.has(key)) return templates.get(key);
  let it = pendingTemplates.get(key);
  if (!it) { it = templateSteps(key); pendingTemplates.set(key, it); }
  try {
    let step;
    while (!(step = it.next()).done) {}
    return step.value;
  } finally {
    pendingTemplates.delete(key);
  }
}
function instance(key) {
  const root = cloneObjectPreservingUserData(template(key), true), materials = new Map(), joints = {};
  root.traverse(o => {
    if (o.userData.ru7Joint) { joints[o.userData.ru7Joint] = o; o.userData.animated = true; o.userData.baseQuaternion = o.quaternion.clone(); }
    if (o.isMesh) {
      const base = o.material;
      if (!materials.has(base)) { const m = cloneMaterialPreservingUserData(base); m.userData = { ...base.userData, spacefaceSharedAsset: false }; materials.set(base, m); }
      o.material = materials.get(base);
    }
  });
  return { root, joints, jointEntries: Object.entries(joints), materials: [...materials.values()] };
}
function energy(color, opacity = 1) { return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }); }
function hoop(radius, thickness, mat) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 5, 64).rotateX(Math.PI / 2), mat);
  mesh.userData.animated = true; return mesh;
}
// Each third of the timer is one sprung dog from the pressure collar.
// The stepped heel and narrow nose remain countable without a colour change.
function fuseShoe() {
  const shape = new THREE.Shape();
  const point = (a, r) => shape.lineTo(r * Math.cos(a), r * Math.sin(a));
  shape.moveTo(8.03, 0);
  point(0, 9.98);
  point(.24, 9.98);
  point(.29, 9.58);
  for (let i = 1; i <= 12; i++) point(.29 + i * .1, 9.58);
  point(1.6, 8.9);
  point(1.6, 8.44);
  for (let i = 12; i >= 0; i--) point(.29 + i * .1, 8.44);
  point(.24, 8.03);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: .65, bevelEnabled: false, steps: 1,
  }).translate(0, 0, -.325).rotateX(Math.PI / 2);
  // Dark edge, hot conductor at the stepped heel. Bake the profile once.
  const { position, normal } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const face = normal.getY(i) > .5 ? 1 : .39;
    const heel = Math.abs(position.getZ(i)) < 2.4;
    colors[i * 3] = face;
    colors[i * 3 + 1] = face * (heel ? .81 : .44);
    colors[i * 3 + 2] = face * (heel ? .43 : .056);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
export function buildRuckusVisual(entity) {
  const part = entity.data?.ruckusPart;
  if (!['body', 'core', 'pulse', 'memorial'].includes(part)) throw Error(`Unknown RU-7 part ${part}`);
  const root = new THREE.Group(); root.name = `RU7_${part}`;
  Object.assign(root.userData, { kind: entity.type, animated: true, authoredAssetState: 'authored', authoredVisualRoot: 'authored-root',
    visualLanguage: 'ruckus-forge-demolition-retriever', ruckus: true });
  root.userData.disposeRuckus = () => disposeRuckusVisual(root);
  if (typeof window === 'undefined' || ruckusTemplatesReady(part)) {
    populateRuckusVisual(root, entity, part);
    return root;
  }

  // Worker restores and late arrivals can bind the actor before the browser has warmed its
  // rigid templates. Keep that actor's root leased across the same shared, sliced load.
  const generation = entity.occupantGeneration;
  let retired = false;
  root.userData.releaseAuthoredAssetResidency = () => { retired = true; };
  root.userData.authoredAssetState = 'loading';
  root.userData.authoredVisualRoot = 'none-pending-admission';
  const current = () => !retired && !root.userData.ruckusDisposed && entity.alive !== false
    && entity.occupantGeneration === generation && (root.userData.presentationOccupantGeneration ?? generation) === generation;
  // Settlement releases this root's retained upgrade handler (identity-checked, so a
  // successor wrapper that replaced the field keeps its own promise). Awaiters that
  // already captured the promise still observe the same true/false result.
  let upgradePromise;
  const releaseUpgradePromise = () => {
    if (root.userData.authoredUpgradePromise !== upgradePromise) return;
    delete root.userData.authoredUpgradePromise;
    if (!current() && root.userData.authoredAssetState === 'loading') {
      root.userData.authoredAssetState = 'cancelled-before-load';
    }
  };
  upgradePromise = warmRuckusModel().then(() => {
    releaseUpgradePromise();
    if (!current()) return false;
    populateRuckusVisual(root, entity, part);
    canonicalizeObjectSurfaceProgramKeys(root);
    primeDrawnCullStamps(root);
    root.userData.authoredAssetState = 'authored';
    root.userData.authoredVisualRoot = 'authored-root';
    return true;
  }).catch(() => {
    releaseUpgradePromise();
    if (current()) {
      root.userData.authoredAssetState = 'unavailable';
      root.userData.authoredVisualRoot = 'none-unavailable';
    }
    return false;
  });
  root.userData.authoredUpgradePromise = upgradePromise;
  return root;
}

function ruckusTemplatesReady(part) {
  if (part === 'pulse') return true;
  if (part === 'memorial') return templates.has('body2');
  if (part === 'core') return templates.has('core');
  return templates.has('body0') && templates.has('body1') && templates.has('body2');
}

function populateRuckusVisual(root, entity, part) {
  const rigs = [], levels = new THREE.LOD(), stance = new THREE.Group(); stance.userData.animated = true;
  root.add(stance);
  let warning = null, dial = null, sparks = null, bars = null;
  if (part === 'body' || part === 'memorial') {
    for (const [i, d] of (part === 'memorial' ? [[2, 0]] : [[0, 0], [1, 240], [2, 650]])) {
      const rig = instance(`body${i}`); levels.addLevel(rig.root, d, .12); rigs.push(rig);
    }
    stance.add(levels);
  } else if (part === 'core') {
    const rig = instance('core'); rigs.push(rig); stance.add(rig.root);
    warning = hoop(C.pulseRadius, .32, energy(0xffb348, .24)); warning.position.y = -2; root.add(warning);
    dial = new THREE.Group(); root.add(dial);
    // Three separated mechanical ticks communicate the fuse without colour alone.
    bars = rig.materials.find(material => material.name === 'RU7_bare');
    if (bars) bars.emissive.setHex(0xff7929);
    const shoe = fuseShoe();
    for (let i = 0; i < 3; i++) {
      const conductor = energy(0xffffff, .8);
      conductor.vertexColors = true;
      const tick = new THREE.Mesh(shoe, conductor);
      tick.userData.animated = true;
      tick.rotation.y = i * Math.PI * 2 / 3;
      dial.add(tick);
    }
  } else {
    sparks = [0, 1, 2].map(i => { const h = hoop(1, .012 + i * .004, energy(i === 1 ? 0x86f9e3 : 0xffbc67, .5)); root.add(h); return h; });
  }
  // One pose for all three levels. Integrate variable rates: multiplying
  // session age by today's speed made the drum jump on every throttle change.
  let previous, drum = 0, gait = 0, wag = 0, energyLevel = 0, stride = 0, opening = .08;
  root.userData.updateAuthoredMotion = (e, _renderTime, a11y = {}, state) => {
    const p = e.data?.ruckusPose || {};
    let t = Number.isFinite(p.simTime) ? p.simTime : 0;
    if (p.workerClock) {
      const frame = getWorldFrame();
      if (frame.frame > 0) t = frame.t;
      else if (Number.isFinite(state?.simTime)) t = state.simTime; // one-clock: fallback only before the WorldFrame's first frame
    }
    const reduced = !!a11y.reducedMotion, flash = !!a11y.reducedFlash;
    const dead = part === 'memorial', sleep = p.phase === 'sleep' || dead, carry = p.phase === 'carry';
    const excited = p.phase === 'chase' || carry || p.phase === 'present';
    const pace = sleep ? 0 : clamp01Number((p.speed || 0) / C.maxSpeed);
    const cut = previous == null || t < previous || t - previous > .5;
    const dt = cut ? 0 : t - previous;
    previous = t;
    const ease = reduced || cut ? 1 : -Math.expm1(-dt * 10);
    energyLevel += (Number(excited) - energyLevel) * ease;
    stride += (pace - stride) * ease;
    const target = dead ? .28 : carry ? -.1 : sleep ? .08 : p.phase === 'chase' ? .31 : .22;
    opening += (target - opening) * (reduced || cut ? 1 : -Math.expm1(-dt * (carry ? 32 : 15)));
    if (cut) {
      drum = 0;
      gait = t * 4;
      wag = t * 2.1;
    } else {
      if (!sleep) drum += dt * (.35 + stride);
      gait += dt * (3 + 5.5 * stride);
      wag += dt * (2.1 + 6.9 * energyLevel);
    }
    const heave = Math.sin(t * 1.6) * .12 + energyLevel * Math.sin(gait * 2) * .18;
    stance.position.y = dead ? -1 : reduced ? 0 : heave;
    stance.rotation.z = reduced ? 0 : -stride * .065 + energyLevel * Math.sin(gait * 2 - .6) * .022;
    stance.rotation.x = reduced ? 0 : stride * Math.sin(gait - .3) * .044;
    const swing = Math.sin(wag) * (.06 + (p.bond || 0) * .035 + .21 * energyLevel);
    for (const rig of rigs) {
      for (const [name, joint] of rig.jointEntries) {
        joint.quaternion.copy(joint.userData.baseQuaternion);
        if (name === 'JawL' || name === 'JawR') joint.rotateY((name === 'JawL' ? 1 : -1) * opening);
        if (name === 'Tail') joint.rotateY(dead ? -.5 : reduced ? 0 : swing);
        if (name === 'Drum' && !reduced && !dead) joint.rotateY(drum);
        if (name.startsWith('Paw') && !reduced && !dead) {
          // Diagonal pairs paddle together. The old substring test mistook
          // both rear paws (-10) for the -1 side of the animal.
          const side = Math.sign(joint.position.z);
          const phase = gait + (joint.position.x * side < 0 ? Math.PI : 0);
          joint.rotateZ(Math.sin(phase) * stride * .23);
          joint.rotateX(-side * Math.max(0, Math.cos(phase)) * stride * .16);
        }
      }
      for (const m of rig.materials) {
        if (m === bars || m.emissive.getHex() === 0) continue;
        const base = m.userData.ruckusEmission || 1;
        m.emissiveIntensity = dead ? 0 : base * (sleep ? .2 : (p.charge && !flash ? .78 + Math.sin(t * 5) * .16 : .85));
      }
    }
    if (warning) {
      warning.visible = !!p.charge && !p.waiting; dial.visible = !!p.charge;
      warning.material.opacity = flash || reduced || p.held ? .22 : .19 + .10 * Math.sin(t * 4);
      const remaining = Math.ceil(clamp01Number(p.countdown || 0) * 3);
      const running = p.charge && !p.waiting && !p.held && !flash && !reduced;
      // The timer steps are authoritative. A glint crosses the surviving
      // contacts on the presentation clock, stopping while the line holds.
      let reflected = 0;
      for (let i = 0; i < 3; i++) {
        const tick = dial.children[i];
        tick.visible = i < remaining;
        const pass = running && tick.visible ? Math.max(0, Math.cos(t * 4.1 - i * 2.0944)) : 0;
        const glint = pass ** 4;
        tick.material.opacity = .78 + .19 * glint;
        reflected = Math.max(reflected, glint);
      }
      if (bars) {
        const age = t - p.pulseAt;
        const heat = age >= 0 && age < .64 ? (1 - age / .64) ** 2 : 0;
        bars.emissiveIntensity = .085 * reflected + heat * (flash || reduced ? .055 : .31);
      }
      // The safety envelope is horizontal even when the loose core tumbles in yaw.
      dial.rotation.y = reduced ? 0 : -t * .15;
    }
    if (sparks) {
      const pulseAge = p.workerClock ? t - p.pulseAt : (p.pulseAge || 0);
      for (let i = 0; i < sparks.length; i++) {
        const age = pulseAge - i * .09, n = clamp01Number(age / .85), h = sparks[i];
        h.visible = age >= 0 && age < .85;
        h.scale.setScalar(reduced ? C.pulseRadius : 3 + n * (C.pulseRadius - 3));
        h.position.y = i * .5;
        h.material.opacity = (1 - n) * (flash ? .18 : .55);
      }
    }
  };
  root.userData.updateAuthoredMotion(entity, 0);
}
export function disposeRuckusVisual(root) {
  disposeCharacterVisual(root, 'ruckusDisposed');
}
// Demand warm: the four authored GLBs stay off standalone Crucible's initial request path.
// New Adventure and local Continue can await this promise up front. It resolves after the
// fetched GLBs have been decoded through the shared renderPackageLoader GLB path into the shared
// templates used by resident roots. Node unit tooling reads the same files from disk.
let ruckusWarmPromise = null;
// Ownership epoch for the shared warm. clearRuckusModelCache() is its only supersede
// producer: it bumps the epoch and aborts the in-flight controller, so a late-settling
// superseded warm resumes at the one terminal path below — releasing its unclaimed
// decodes, settling with its successor (or a superseded error when there is none) —
// and can neither claim the cleared cache nor clear the successor's memo.
let ruckusWarmGeneration = 0;
let ruckusWarmController = null;
function releaseDecodedScene(scene) {
  if (!scene) return;
  const geometries = new Set(), materials = new Set();
  scene.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) materials.add(m);
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}
export function warmRuckusModel() {
  if (ruckusWarmPromise) return ruckusWarmPromise;
  const generation = ruckusWarmGeneration;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const superseded = () => generation !== ruckusWarmGeneration;
  let pending;
  const settleSuperseded = () => {
    if (ruckusWarmPromise && ruckusWarmPromise !== pending) return ruckusWarmPromise;
    throw new Error('RU-7 warm superseded by cache clear');
  };
  pending = (async () => {
    const decoded = [];
    let failed = false;
    let entries;
    try {
      entries = await Promise.all(RUCKUS_MESH_KEYS.map(async (key) => {
        const gltf = await decodeGlbBuffer(await fetchRuckusGlb(key, controller?.signal));
        // A decode landing after failure/supersede is unclaimed: release it here so
        // every decoded scene is disposed exactly once (claimed ones via `decoded`).
        if (failed || superseded()) releaseDecodedScene(gltf?.scene);
        else decoded.push(gltf);
        return [key, gltf];
      }));
    } catch (error) {
      failed = true;
      for (const gltf of decoded.splice(0)) releaseDecodedScene(gltf?.scene);
      if (superseded()) return settleSuperseded();
      throw error;
    }
    if (superseded()) {
      for (const gltf of decoded.splice(0)) releaseDecodedScene(gltf?.scene);
      return settleSuperseded();
    }
    for (const [key, gltf] of entries) parsedDocs.set(key, gltf);
    // A timer after every tiny decode step adds more than a hundred scheduler turns to
    // Adventure startup. Keep the same stepped builder, yielding when its actual work
    // reaches a short slice instead of waiting between already-cheap primitives.
    const now = () => globalThis.performance?.now ? globalThis.performance.now() : Date.now();
    let sliceStarted = now();
    for (const key of RUCKUS_MESH_KEYS) {
      if (superseded()) return settleSuperseded();
      if (templates.has(key)) continue;
      let it = pendingTemplates.get(key);
      if (!it) { it = templateSteps(key); pendingTemplates.set(key, it); }
      try {
        let step;
        while (!(step = it.next()).done) {
          if (now() - sliceStarted >= 4) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            sliceStarted = now();
            if (superseded()) return settleSuperseded();
          }
        }
      } finally {
        if (pendingTemplates.get(key) === it) pendingTemplates.delete(key);
      }
    }
  })();
  ruckusWarmPromise = pending;
  ruckusWarmController = controller;
  pending.then(
    () => { if (ruckusWarmController === controller) ruckusWarmController = null; },
    () => {
      if (ruckusWarmPromise === pending) ruckusWarmPromise = null;
      if (ruckusWarmController === controller) ruckusWarmController = null;
    },
  );
  return pending;
}

export function requiresRuckusWarmForNewGame(options = {}) {
  const requestedStartSector = options.startingSectorId || options.startSectorId;
  return options.crucibleLaunch !== true || requestedStartSector === C.sectorId;
}
/** For isolated workshops/tests after every instance has been destroyed, never during flight. */
export function clearRuckusModelCache() {
  // Supersede first: bump the ownership epoch and abort in-flight fetches so the old
  // warm settles as superseded instead of resurrecting the cache being cleared.
  ruckusWarmGeneration += 1;
  ruckusWarmController?.abort();
  ruckusWarmController = null;
  const geometries = new Set(), materials = new Set();
  // Release the union of built templates and decoded documents in one deduped pass. A built
  // template IS its parsedDoc scene (templateSteps caches gltf.scene itself), so the scene
  // Set disposes built scenes exactly once, and parsedDocs not yet templated when a warm is
  // superseded during the template-build phase are released here instead of being dropped
  // undisposed by parsedDocs.clear() below. This runs synchronously before any successor can
  // populate the maps — the only points where clear() can interleave with the template loop
  // are its slice awaits, by which time parsedDocs is fully populated — so the superseded
  // warm's settle paths release nothing further and cannot double-release built scenes or
  // touch successor scenes/iterators.
  const scenes = new Set([...templates.values(), ...[...parsedDocs.values()].map((gltf) => gltf?.scene).filter(Boolean)]);
  for (const root of scenes) root.traverse(o => { if (o.geometry) geometries.add(o.geometry); if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) materials.add(m); });
  for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); templates.clear();
  parsedDocs.clear();
  pendingTemplates.clear();
  ruckusWarmPromise = null;
}
