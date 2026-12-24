import * as THREE from 'three';
import { motionNodeNameFor } from '../contracts/motionBank.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { clonePlainUserData } from './userDataClone.js';

export const READY_BODY_LIMITS = Object.freeze({ templates: 32, nodes: 256, materials: 128, geometryBytes: 64 * 1024 * 1024 });

// Live body clone -> the blueprint material it was cloned from. Every live body acquired from one
// blueprint clones the same baseline materials, so this is the identity that says two bodies' private
// materials started equal (a wreck finds the paint its ship wore through it, visualFactory.js).
const READY_CLONE_SOURCE = new WeakMap();
export function readyBodyMaterialSource(material) {
  return (material && READY_CLONE_SOURCE.get(material)) || null;
}

// The far-distance copies and the collision shell in a ship's file. Nothing switches a ready body to them, so a
// copy is made without them: they were most of its nodes.
function neverDrawn(source) {
  if (!/^(?:COLLISION_|LOD[1-9]_)/.test(source.name)) return false;
  let needed = false;
  source.traverse((node) => { needed ||= (node.isMesh && node.visible) || node.name.startsWith('MOTION_'); });
  return !needed;
}

function ownedMaterialClone(material) {
  // Every hook comes along, the one that reads a ship's lit edge at draw time included: without it a
  // wreck on the haul is near black on a dark floor until it joins a shared draw.
  const clone = cloneMaterialPreservingShaderHooks(material);
  // These clones own disposal; authored roles, shader/look metadata and texture references stay.
  for (const key of ['spacefaceSharedAsset', 'spacefaceSharedMaterial', 'spacefaceSharedFallback', 'borrowedGeometryMaterial']) delete clone.userData[key];
  return clone;
}

// A blueprint is captured only AFTER the owner's normal GPU admission. It shares geometry under
// the asset registry's leases and owns private baseline materials; live bodies clone those materials.
// No graph retains the warm exemplar, its native entity, controllers or render-package instance.
export function createReadyPackagedBodyCache({ residency, limits = READY_BODY_LIMITS, afterPicture = null } = {}) {
  const entries = new Map(); let bytes = 0; let generation = 0; let closed = false;
  let reserved = 0, reserveHits = 0;
  const spent = new Map(); // a template whose spare just broke -> how to prepare the next one
  let refilling = false;
  // Geometry ownership: one geometry object is counted once however many templates borrow it, and
  // is only un-counted when its last borrower retires. Templates never dispose shared geometry;
  // the residency lease on the asset key owns its lifetime (see the generation pin below).
  const geometryOwners = new Map(); // geometry -> { bytes, refs }
  // The last capture the bank had to refuse because every evictable slot was a pinned required
  // template: names the refused key and the templates blocking it, for diagnostics/recovery.
  let lastCapacityFailure = null;
  const pinOf = (assetKey) => {
    if (!residency || typeof residency.templatePin !== 'function') return null;
    try { return residency.templatePin(assetKey) || null; } catch { return null; }
  };
  // null pin = no generation authority (a bare residency): the entry's capture generation stands.
  const pinLive = (entry) => typeof residency?.templatePin !== 'function'
    || pinOf(entry.assetKey)?.generation === entry.generation;
  const pinPinned = (entry) => { const pin = pinOf(entry.assetKey); return pin !== null && pin.generation === entry.generation && pin.pinned === true; };
  // Resident actors: closed-list bodies that stay a model by design (charge, bomb, mass seed, snare
  // anchor). The template is built once at load through the factory's own builder; a live spawn clones
  // its node graph. Geometry and materials are the shared cache's, so a clone allocates nodes only.
  const actors = new Map(); const actorStats = { captured: 0, cloned: 0, lateBuild: 0 };
  const retire = (key, reason = 'ready-body-evicted') => {
    const entry = entries.get(key); if (!entry) return false;
    entries.delete(key);
    spent.delete(entry);
    for (const geometry of entry.geometries) {
      const row = geometryOwners.get(geometry);
      if (!row) continue;
      row.refs -= 1;
      if (row.refs <= 0) { geometryOwners.delete(geometry); bytes -= row.bytes; }
    }
    entry.offStale?.();
    for (const copy of entry.reserve) {
      for (const material of copy.materials) material.dispose();
      reserved--;
    }
    for (const material of entry.materials) material.dispose();
    residency?.releaseOwner(entry.owner, reason);
    return true;
  };
  // Evict to make room for one more template, in generation order: stale-generation templates
  // first (their asset generation is dead, whatever pinned the old one), then unpinned templates
  // from the oldest generation, least-recently-used first within it. A template whose live
  // generation is pinned by a leased sector is required: it is never the victim, and when no
  // victim exists the capture is refused (named in diagnostics) instead of evicting it.
  const makeRoom = (incoming) => {
    // A victim can be the last owner of geometry the new hull also uses.
    // Recalculate the net charge after each retirement before admitting it.
    const over = () => {
      if (entries.size >= limits.templates) return true;
      let total = bytes;
      for (const [geometry, cost] of incoming) {
        if (!geometryOwners.has(geometry)) total += cost;
      }
      return total > limits.geometryBytes;
    };
    while (over()) {
      let staleKey = null; let victimKey = null; let victimGeneration = Infinity;
      for (const [key, entry] of entries) {
        if (!pinLive(entry)) { staleKey = key; break; }
        if (pinPinned(entry)) continue;
        if (entry.generation < victimGeneration) { victimGeneration = entry.generation; victimKey = key; }
      }
      const victim = staleKey || victimKey;
      if (!victim) return false;
      retire(victim, staleKey ? 'ready-body-stale-generation' : 'ready-body-evicted');
    }
    return true;
  };
  const capture = (key, root, { record, fitRadius, motionBank = null, gpuAdmitted = false,
    admissionGeneration, prepareBreak = null } = {}) => {
    if (closed || admissionGeneration !== generation || !gpuAdmitted || !residency || !root
      || !(fitRadius > 0) || !record?.residency?.key || record.renderPackage?.released || record.renderPackage?.evicted) return false;
    const existing = entries.get(key);
    if (existing && pinLive(existing)) {
      if (prepareBreak) fillReserve(existing, prepareBreak);
      return true;
    }
    if (existing) retire(key, 'ready-body-stale-generation');
    const nodes = [], materials = new Map(), geometries = new Set();
    const geometryBytesByGeometry = new Map();
    let geometryBytes = 0;
    const restByName = new Map((motionBank?.bank?.bindings || []).map(binding => [
      binding.node || motionNodeNameFor(binding.id), binding.restPose]));
    const walk = (source, parent = -1) => {
      if (nodes.length >= limits.nodes || source.isSkinnedMesh || source.isInstancedMesh
        || !(source.isMesh || source.isGroup || source.type === 'Object3D')
        || source.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
        || source.onAfterRender !== THREE.Object3D.prototype.onAfterRender) throw new Error('unsupported-ready-body');
      const userData = { ...source.userData };
      delete userData.renderPackageInstance;
      for (const key of ['spacefaceSharedAsset', 'borrowedGeometryMaterial', 'sharedContactShadow', 'sharedShieldGeo']) delete userData[key];
      // Authored node metadata is plain GLTF data. A live owner/callback in it is not a template.
      const data = JSON.stringify(clonePlainUserData(userData));
      const index = nodes.length;
      const mats = source.isMesh ? (Array.isArray(source.material) ? source.material : [source.material]) : [];
      for (const material of mats) if (!materials.has(material)) {
        if (materials.size >= limits.materials) throw new Error('oversize-ready-body');
        const clone = ownedMaterialClone(material);
        READY_CLONE_SOURCE.set(clone, material);
        materials.set(material, clone);
      }
      const geometry = source.geometry;
      if (geometry && !geometries.has(geometry)) {
        geometries.add(geometry);
        const attributes = [...Object.values(geometry.attributes || {}),
          ...Object.values(geometry.morphAttributes || {}).flat(), geometry.index].filter(Boolean);
        const buffers = new Set();
        let ownBytes = 0;
        for (const attr of attributes) {
          const data = attr.isInterleavedBufferAttribute ? attr.data : attr;
          if (buffers.has(data)) continue; buffers.add(data);
          const array = data.array;
          ownBytes += Math.max(array?.byteLength || 0,
            (data.count || 0) * (data.stride || data.itemSize || 1) * (array?.BYTES_PER_ELEMENT || 4));
        }
        geometryBytesByGeometry.set(geometry, ownBytes);
        geometryBytes += ownBytes;
        if (geometryBytes > limits.geometryBytes) throw new Error('oversize-ready-body');
      }
      const rest = restByName.get(source.name);
      const position = rest ? new THREE.Vector3().fromArray(rest.translation) : source.position.clone();
      const quaternion = rest ? new THREE.Quaternion().fromArray(rest.rotation) : source.quaternion.clone();
      nodes.push({ parent, mesh: source.isMesh === true, group: source.isGroup === true,
        name: source.name, geometry, materials: mats.map(mat => materials.get(mat)),
        multiMaterial: Array.isArray(source.material), data,
        position, quaternion, scale: source.scale.clone(),
        matrix: rest ? new THREE.Matrix4().compose(position, quaternion, source.scale) : source.matrix.clone(),
        matrixAutoUpdate: rest ? true : source.matrixAutoUpdate,
        visible: source.visible, layers: source.layers.mask, renderOrder: source.renderOrder,
        castShadow: source.castShadow, receiveShadow: source.receiveShadow, frustumCulled: source.frustumCulled,
        morphTargetDictionary: source.morphTargetDictionary ? { ...source.morphTargetDictionary } : undefined,
        morphTargetInfluences: source.morphTargetInfluences?.slice(),
      });
      for (const child of source.children) if (!neverDrawn(child)) walk(child, index);
    };
    try { walk(root); } catch {
      for (const material of materials.values()) material.dispose();
      return false; // unsupported/oversize bodies keep the existing paced authored route
    }
    const owner = {};
    if (!residency.retain(record.residency.key, owner, { role: 'ready-packaged-template' })) {
      for (const material of materials.values()) material.dispose(); return false;
    }
    // Bytes this capture adds to the owned set: geometries a live template already owns are
    // borrowed, not counted twice.
    if (!makeRoom(geometryBytesByGeometry)) {
      lastCapacityFailure = Object.freeze({ key, assetKey: record.residency.key,
        reason: 'template-bank-pinned',
        blockedBy: Object.freeze([...entries.keys()].filter((k) => pinPinned(entries.get(k)))) });
      residency.releaseOwner(owner, 'ready-body-template-refused');
      for (const material of materials.values()) material.dispose();
      return false; // the authored body keeps its paced route; no required template was evicted
    }
    // The record owns these buffers; destroying an exemplar or live copy must not dispose them.
    for (const geometry of geometries) {
      geometry.userData = geometry.userData || {}; geometry.userData.spacefaceSharedAsset = true;
      const row = geometryOwners.get(geometry);
      if (row) row.refs += 1;
      else {
        const cost = geometryBytesByGeometry.get(geometry) || 0;
        geometryOwners.set(geometry, { bytes: cost, refs: 1 });
        bytes += cost;
      }
    }
    const entry = { nodes, materials: [...materials.values()], bytes: geometryBytes, owner,
      geometries: [...geometries], reserve: [],
      generation: pinOf(record.residency.key)?.generation ?? generation,
      assetKey: record.residency.key, record, fitRadius, motionBank, offStale: null };
    entries.set(key, entry);
    entry.offStale = record.renderPackage?.onStale?.(() => {
      if (entries.get(key) === entry) retire(key, 'ready-body-source-stale');
    });
    if (prepareBreak) fillReserve(entry, prepareBreak);
    return true;
  };
  function instantiate(entry, prepare = null) {
    const materials = new Map();
    try {
      const objects = entry.nodes.map((node) => {
        const mats = node.materials.map(material => {
          let clone = materials.get(material);
          if (!clone) {
            clone = ownedMaterialClone(material);
            READY_CLONE_SOURCE.set(clone, material);
            materials.set(material, clone);
          }
          return clone;
        });
        const object = node.mesh ? new THREE.Mesh(node.geometry, node.multiMaterial ? mats : mats[0])
          : node.group ? new THREE.Group() : new THREE.Object3D();
        object.name = node.name; object.userData = JSON.parse(node.data);
        object.position.copy(node.position); object.quaternion.copy(node.quaternion); object.scale.copy(node.scale);
        object.matrix.copy(node.matrix); object.matrixAutoUpdate = node.matrixAutoUpdate;
        object.visible = node.visible; object.layers.mask = node.layers; object.renderOrder = node.renderOrder;
        object.castShadow = node.castShadow; object.receiveShadow = node.receiveShadow; object.frustumCulled = node.frustumCulled;
        if (node.morphTargetDictionary) object.morphTargetDictionary = { ...node.morphTargetDictionary };
        if (node.morphTargetInfluences) object.morphTargetInfluences = node.morphTargetInfluences.slice();
        return object;
      });
      for (let i = 1; i < objects.length; i++) objects[entry.nodes[i].parent].add(objects[i]);
      const root = objects[0];
      return { root, materials: [...materials.values()],
        prepared: prepare?.(root, entry.motionBank, objects) || null };
    } catch (error) {
      for (const material of materials.values()) material.dispose();
      throw error;
    }
  }
  // The template's lease covers idle copies. A checked-out copy gets a
  // separate lease and private materials: its owner can retire the original
  // template mid-explosion. An admission fills two; a kind that is breaking keeps four, made one a picture
  // after the picture is shown, so a throw that breaks a pack does not build its wrecks in that instant.
  function addSpare(entry, prepare) {
    entry.reserve.push(instantiate(entry, prepare));
    reserved++;
  }
  function fillReserve(entry, prepare) {
    while (entry.reserve.length < 2) addSpare(entry, prepare);
  }
  async function refillSpent() {
    refilling = true;
    try {
      while (spent.size && !closed) {
        await afterPicture(() => {
          const [next] = spent;
          if (!next || closed) return;
          const [entry, prepare] = next;
          if (entry.reserve.length < 4) addSpare(entry, prepare);
          if (entry.reserve.length >= 4) spent.delete(entry);
        });
      }
    } catch (error) {
      spent.clear();
      console.warn('[readyPackagedBodies] spare wrecks stopped', error);
    } finally { refilling = false; }
  }
  const acquire = (key, { fitRadius, patchMaterial, prepareBreak = null, warming = false } = {}) => {
    const entry = entries.get(key);
    if (closed || !entry || !(fitRadius > 0) || entry.record.renderPackage?.released || entry.record.renderPackage?.evicted) return null;
    if (!pinLive(entry)) { retire(key, 'ready-body-stale-generation'); return null; }
    const owner = {};
    if (!residency.retain(entry.assetKey, owner, { role: 'ready-packaged-instance' })) return null;
    let released = false;
    const release = () => {
      if (released) return false; released = true;
      residency.releaseOwner(owner, 'ready-packaged-instance-released'); return true;
    };
    let copy;
    try {
      // Repeated admission subjects may alias one template. They should top
      // up the next fight's reserve, not spend it on an invisible duplicate.
      if (warming && prepareBreak) fillReserve(entry, prepareBreak);
      else copy = entry.reserve.pop();
      if (copy) { reserved--; reserveHits++; }
      else copy = instantiate(entry, prepareBreak);
      if (afterPicture && prepareBreak && !warming) {
        spent.set(entry, prepareBreak);
        if (!refilling) refillSpent();
      }
      if (patchMaterial) for (const material of copy.materials) patchMaterial(material);
      const { root } = copy, factor = fitRadius / entry.fitRadius;
      root.position.multiplyScalar(factor); root.scale.multiplyScalar(factor); root.updateMatrix();
      entries.delete(key); entries.set(key, entry); // bounded LRU, no wall-clock or per-frame maintenance
      return { ...copy, record: entry.record, motionBank: entry.motionBank, release };
    } catch (error) {
      if (copy) for (const material of copy.materials) material.dispose();
      release(); throw error;
    }
  };
  const actorKey = (kind, key) => `${kind}|${key}`;
  // Keeps the template as given: it must hold only shared geometry and materials and plain userData,
  // with every per-body runtime hook attached by the spawner's bind step on the clone.
  const captureResidentActor = (kind, key, template) => {
    if (closed || !template || !template.isObject3D) return false;
    const id = actorKey(kind, key);
    if (actors.has(id)) return true;
    actors.set(id, template); actorStats.captured++;
    return true;
  };
  const cloneResidentActor = (kind, key) => {
    const template = actors.get(actorKey(kind, key));
    if (closed || !template) return null;
    actorStats.cloned++;
    return template.clone(true);
  };
  const noteLateBuild = () => { actorStats.lateBuild++; };
  return { capture, acquire, captureResidentActor, cloneResidentActor, noteLateBuild,
    hasResidentActor: (kind, key) => actors.has(actorKey(kind, key)),
    get generation() { return generation; }, clear(reason = 'ready-body-cache-cleared') {
      generation++;
      lastCapacityFailure = null;
      if (reason === 'renderer-destroyed') closed = true;
      actors.clear();
      for (const key of [...entries.keys()]) retire(key, reason);
    }, diagnostics: () => ({ templates: entries.size, geometryBytes: bytes,
      reservedBreaks: reserved, reserveHits,
      geometries: geometryOwners.size,
      pinnedTemplates: [...entries.values()].filter(pinPinned).length,
      lastCapacityFailure,
      residentActors: actors.size, actorClones: actorStats.cloned, actorLateBuilds: actorStats.lateBuild }) };
}
