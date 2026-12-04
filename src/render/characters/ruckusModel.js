/** RUCKUS is the Blender-authored mesh, not a procedural substitute.
 * Its generated GLBs are decoded into shared templates. Cold restored roots join the same warm.
 * This deliberately supports only the validated rigid, texture-free GLB subset emitted by
 * tools/ruckus/pack-model.mjs. Unsupported assets fail loudly at build/test time.
 */
import * as THREE from 'three';
import { RUCKUS_MESH_KEYS, RUCKUS_MESH_ASSETS } from './ruckusMeshData.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { RUCKUS as C } from '../../data/ruckus.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { primeDrawnCullStamps } from '../visualCullRadius.js';
import { getWorldFrame } from '../worldFrame.js';
const templates = new Map();
// Keep parsed documents deferred from module evaluation and populate them only inside the warm.
const parsedDocs = new Map();
// Authored GLB JSON/BIN chunks arrive only through explicit warm demand; Node tests can read the
// same checked-in files synchronously without requiring browser HTTP.
const meshData = new Map();
// Node-only cold path keeps model/unit tooling independent of a browser server. Browser roots
// use the asset warm before reading a template.
function coldEntry(key) {
  const nodeProcess = globalThis.process;
  const nodeModule = import.meta.url.startsWith('file:') && nodeProcess?.versions?.node
    ? nodeProcess.getBuiltinModule?.('module')
    : null;
  const req = nodeModule?.createRequire?.(import.meta.url);
  if (req) {
    const fs = globalThis.process?.getBuiltinModule?.('fs');
    if (!fs) throw new Error('RU-7 Node asset read is unavailable');
    const sourceName = RUCKUS_MESH_ASSETS[key].split('/').at(-1);
    const glb = fs.readFileSync(new URL(`../../../assets/characters/ruckus/${sourceName}`, import.meta.url));
    const entry = parseRuckusGlb(glb, key);
    meshData.set(key, entry);
    return entry;
  }
  throw new Error(
    `RU-7 asset "${key}" template was read before its GLB was fetched. This is unreachable `
    + 'when the authored root has completed warmRuckusModel().',
  );
}
const GLB_MAGIC = 0x46546c67;
const GLB_JSON = 0x4e4f534a;
const GLB_BIN = 0x004e4942;
function parseRuckusGlb(source, key) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  if (bytes.byteLength < 20) throw Error(`RU-7 asset ${key} is too small to be GLB2`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2
    || view.getUint32(8, true) !== bytes.byteLength) {
    throw Error(`RU-7 asset ${key} has an invalid GLB2 header`);
  }
  let offset = 12, json = null, binary = null;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, true), type = view.getUint32(offset + 4, true);
    const start = offset + 8, end = start + length;
    if (end > bytes.byteLength) throw Error(`RU-7 asset ${key} has a truncated GLB chunk`);
    if (type === GLB_JSON && json === null) {
      json = new TextDecoder().decode(bytes.subarray(start, end)).trimEnd();
    } else if (type === GLB_BIN && binary === null) {
      binary = bytes.slice(start, end);
    }
    offset = end;
  }
  if (offset !== bytes.byteLength || json === null || binary === null) {
    throw Error(`RU-7 asset ${key} is missing a valid JSON or BIN chunk`);
  }
  return { json, binary };
}
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ATTR = { POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv', COLOR_0: 'color', TANGENT: 'tangent' };
const sat = v => Math.max(0, Math.min(1, v));
// Sliced template build (wave-142): templateSteps yields between decode sub-steps — JSON
// parse, atob, chunked byte copy, materials, per-primitive geometry — so the demand warm
// completes the same memo in ~sub-frame tasks instead of one 15-40ms block. template() keeps
// the synchronous contract: it pumps the same generator to completion, so a real consumer
// arriving mid-warm finishes the in-flight build instead of duplicating it.
const pendingTemplates = new Map();
const DECODE_CHUNK = 1 << 18;
function* templateSteps(key) {
  if (!RUCKUS_MESH_KEYS.includes(key)) throw Error(`Unknown RU-7 asset ${key}`);
  const entry = meshData.get(key) || coldEntry(key);
  let doc = parsedDocs.get(key);
  if (!doc) { doc = JSON.parse(entry.json); parsedDocs.set(key, doc); }
  yield;
  const { binary } = entry;
  const buffer = new ArrayBuffer(binary.byteLength), u8 = new Uint8Array(buffer);
  yield;
  for (let i = 0; i < binary.byteLength; i += DECODE_CHUNK) {
    const end = Math.min(i + DECODE_CHUNK, binary.byteLength);
    u8.set(binary.subarray(i, end), i);
    yield;
  }
  const accessor = index => {
    const a = doc.accessors[index], v = doc.bufferViews[a.bufferView], Type = TYPES[a.componentType], width = WIDTH[a.type];
    if (!Type || !width || a.sparse) throw Error(`Unsupported RU-7 accessor ${index}`);
    const stride = v.byteStride || Type.BYTES_PER_ELEMENT * width;
    const offset = (v.byteOffset || 0) + (a.byteOffset || 0), data = new Type(a.count * width);
    if (a.count > 0) {
      if (stride === Type.BYTES_PER_ELEMENT * width) {
        data.set(new Type(buffer, offset, a.count * width));
      } else {
        // GLB attributes are often interleaved. One source view per accessor avoids
        // allocating a short-lived typed-array view for every vertex and index.
        const step = stride / Type.BYTES_PER_ELEMENT;
        if (!Number.isInteger(step)) throw Error(`Unsupported RU-7 accessor ${index} stride`);
        const source = new Type(buffer, offset, (a.count - 1) * step + width);
        for (let i = 0; i < a.count; i++) {
          for (let c = 0; c < width; c++) data[i * width + c] = source[i * step + c];
        }
      }
    }
    return new THREE.BufferAttribute(data, width, a.normalized || false);
  };
  const materials = doc.materials.map(spec => {
    const p = spec.pbrMetallicRoughness || {}, color = p.baseColorFactor || [1, 1, 1, 1];
    const coat = spec.extensions?.KHR_materials_clearcoat || {}, strength = spec.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(...color.slice(0, 3)),
      metalness: p.metallicFactor ?? 1, roughness: p.roughnessFactor ?? 1,
      clearcoat: coat.clearcoatFactor || 0, clearcoatRoughness: coat.clearcoatRoughnessFactor || 0,
      emissive: new THREE.Color().setRGB(...(spec.emissiveFactor || [0, 0, 0])), emissiveIntensity: strength,
      side: spec.doubleSided ? THREE.DoubleSide : THREE.FrontSide });
    m.name = spec.name; m.userData = { ...spec.extras, spacefaceSharedAsset: true, ruckusEmission: strength }; return m;
  });
  yield;
  const meshGroups = [];
  for (const mesh of doc.meshes) {
    const group = new THREE.Group();
    for (const p of mesh.primitives) {
      const geometry = new THREE.BufferGeometry();
      for (const [semantic, index] of Object.entries(p.attributes)) {
        if (!ATTR[semantic]) throw Error(`Unsupported RU-7 attribute ${semantic}`);
        geometry.setAttribute(ATTR[semantic], accessor(index));
      }
      if (p.indices != null) geometry.setIndex(accessor(p.indices));
      geometry.userData.spacefaceSharedAsset = true; geometry.computeBoundingSphere();
      const object = new THREE.Mesh(geometry, materials[p.material]); object.castShadow = object.receiveShadow = true; group.add(object);
      yield;
    }
    meshGroups.push(group);
  }
  const nodes = doc.nodes.map(spec => {
    const node = spec.mesh == null ? new THREE.Group() : meshGroups[spec.mesh].clone();
    node.name = spec.name || ''; node.userData = { ...spec.extras };
    if (spec.matrix) { node.matrix.fromArray(spec.matrix); node.matrix.decompose(node.position, node.quaternion, node.scale); }
    else { if (spec.translation) node.position.fromArray(spec.translation); if (spec.rotation) node.quaternion.fromArray(spec.rotation); if (spec.scale) node.scale.fromArray(spec.scale); }
    return node;
  });
  doc.nodes.forEach((s, i) => { for (const child of s.children || []) nodes[i].add(nodes[child]); });
  const root = new THREE.Group(); for (const i of doc.scenes[doc.scene || 0].nodes) root.add(nodes[i]);
  templates.set(key, root); return root;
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
  const root = template(key).clone(true), materials = new Map(), joints = {};
  root.traverse(o => {
    if (o.userData.ru7Joint) { joints[o.userData.ru7Joint] = o; o.userData.animated = true; o.userData.baseQuaternion = o.quaternion.clone(); }
    if (o.isMesh) {
      const base = o.material;
      if (!materials.has(base)) { const m = base.clone(); m.userData = { ...base.userData, spacefaceSharedAsset: false }; materials.set(base, m); }
      o.material = materials.get(base);
    }
  });
  return { root, joints, jointEntries: Object.entries(joints), materials: [...materials.values()] };
}
function energy(color, opacity = 1) { return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }); }
function hoop(radius, thickness, mat, arc = Math.PI * 2) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 5, 64, arc).rotateX(Math.PI / 2), mat);
  mesh.userData.animated = true; return mesh;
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
  root.userData.authoredUpgradePromise = warmRuckusModel().then(() => {
    if (!current()) return false;
    populateRuckusVisual(root, entity, part);
    canonicalizeObjectSurfaceProgramKeys(root);
    primeDrawnCullStamps(root);
    root.userData.authoredAssetState = 'authored';
    root.userData.authoredVisualRoot = 'authored-root';
    return true;
  }).catch(() => {
    if (current()) {
      root.userData.authoredAssetState = 'unavailable';
      root.userData.authoredVisualRoot = 'none-unavailable';
    }
    return false;
  });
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
  let warning = null, dial = null, sparks = null;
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
    for (let i = 0; i < 3; i++) { const tick = hoop(9, .6, energy(0xffb348, .8), 1.6); tick.rotation.y = i * Math.PI * 2 / 3; dial.add(tick); }
  } else {
    sparks = [0, 1, 2].map(i => { const h = hoop(1, .012 + i * .004, energy(i === 1 ? 0x86f9e3 : 0xffbc67, .5)); root.add(h); return h; });
  }
  root.userData.updateAuthoredMotion = (e, _renderTime, a11y = {}, state) => {
    const p = e.data?.ruckusPose || {};
    let t = Number.isFinite(p.simTime) ? p.simTime : 0;
    if (p.workerClock) {
      const frame = getWorldFrame();
      if (frame.frame > 0) t = frame.t;
      else if (Number.isFinite(state?.simTime)) t = state.simTime; // one-clock: fallback only before the WorldFrame's first frame
    }
    const reduced = !!a11y.reducedMotion, flash = !!a11y.reducedFlash;
    const dead = part === 'memorial', sleep = p.phase === 'sleep' || dead, excited = ['chase','carry','present'].includes(p.phase);
    const pace = sat((p.speed || 0) / C.maxSpeed), carry = p.phase === 'carry';
    stance.position.y = dead ? -1 : reduced ? 0 : Math.sin(t * (excited ? 4 : 1.6)) * (excited ? .28 : .12);
    stance.rotation.z = reduced ? 0 : -pace * .065;
    for (const rig of rigs) {
      for (const [name, joint] of rig.jointEntries) {
        joint.quaternion.copy(joint.userData.baseQuaternion);
        if (name === 'JawL' || name === 'JawR') joint.rotateY((name === 'JawL' ? 1 : -1) * (dead ? .28 : carry ? -.10 : sleep ? .08 : .22));
        if (name === 'Tail') joint.rotateY(dead ? -.5 : reduced ? 0 : Math.sin(t * (excited ? 9 : 2.1)) * (excited ? .3 : .06 + (p.bond || 0) * .035));
        if (name === 'Drum' && !reduced && !sleep) joint.rotateY(t * (.35 + pace));
        if (name.startsWith('Paw') && !reduced) joint.rotateZ(Math.sin(t * 4 + (name.includes('-1') ? Math.PI : 0)) * pace * .08);
      }
      for (const m of rig.materials) {
        if (m.emissive.getHex() === 0) continue;
        const base = m.userData.ruckusEmission || 1;
        m.emissiveIntensity = dead ? 0 : base * (sleep ? .2 : (p.charge && !flash ? .78 + Math.sin(t * 5) * .16 : .85));
      }
    }
    if (warning) {
      warning.visible = !!p.charge && !p.waiting; dial.visible = !!p.charge;
      warning.material.opacity = flash || reduced || p.held ? .22 : .19 + .10 * Math.sin(t * 4);
      for (let i = 0; i < 3; i++) dial.children[i].visible = i < Math.ceil(sat(p.countdown || 0) * 3);
      // The safety envelope is horizontal even when the loose core tumbles in yaw.
      dial.rotation.y = reduced ? 0 : -t * .15;
    }
    if (sparks) {
      const pulseAge = p.workerClock ? t - p.pulseAt : (p.pulseAge || 0);
      for (let i = 0; i < sparks.length; i++) {
        const age = pulseAge - i * .09, n = sat(age / .85), h = sparks[i];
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
  if (!root || root.userData.ruckusDisposed) return;
  root.userData.ruckusDisposed = true;
  const materials = new Set(), geometries = new Set();
  root.traverse(o => { if (o.geometry && !o.geometry.userData.spacefaceSharedAsset) geometries.add(o.geometry); if (o.material) materials.add(o.material); });
  for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); root.removeFromParent();
}
// Demand warm: the four authored GLBs stay off standalone Crucible's initial request path.
// New Adventure and local Continue can await this promise up front. It resolves after the
// fetched GLBs have been decoded into the shared templates used by resident roots.
let ruckusWarmPromise = null;
export function warmRuckusModel() {
  if (typeof window === 'undefined') return Promise.resolve();
  if (ruckusWarmPromise) return ruckusWarmPromise;
  const pending = (async () => {
    const entries = await Promise.all(RUCKUS_MESH_KEYS.map(async (key) => {
      const path = RUCKUS_MESH_ASSETS[key];
      const url = runtimeAssetUrl(path, import.meta.url);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`RU-7 asset fetch failed (${response.status}): ${url}`);
      return [key, parseRuckusGlb(await response.arrayBuffer(), key)];
    }));
    for (const [key, entry] of entries) meshData.set(key, entry);
    // A timer after every tiny decode step adds more than a hundred scheduler turns to
    // Adventure startup. Keep the same stepped decoder, yielding when its actual work
    // reaches a short slice instead of waiting between already-cheap primitives.
    const now = () => globalThis.performance?.now ? globalThis.performance.now() : Date.now();
    let sliceStarted = now();
    for (const key of RUCKUS_MESH_KEYS) {
      if (templates.has(key)) continue;
      let it = pendingTemplates.get(key);
      if (!it) { it = templateSteps(key); pendingTemplates.set(key, it); }
      try {
        let step;
        while (!(step = it.next()).done) {
          if (now() - sliceStarted >= 4) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            sliceStarted = now();
          }
        }
      } finally {
        pendingTemplates.delete(key);
      }
    }
  })();
  ruckusWarmPromise = pending;
  pending.catch(() => {
    if (ruckusWarmPromise === pending) ruckusWarmPromise = null;
  });
  return pending;
}

export function requiresRuckusWarmForNewGame(options = {}) {
  const requestedStartSector = options.startingSectorId || options.startSectorId;
  return options.crucibleLaunch !== true || requestedStartSector === C.sectorId;
}
/** For isolated workshops/tests after every instance has been destroyed, never during flight. */
export function clearRuckusModelCache() {
  const geometries = new Set(), materials = new Set();
  for (const root of templates.values()) root.traverse(o => { if (o.geometry) geometries.add(o.geometry); if (o.material) materials.add(o.material); });
  for (const g of geometries) g.dispose(); for (const m of materials) m.dispose(); templates.clear();
  ruckusWarmPromise = null;
}
