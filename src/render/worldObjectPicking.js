import * as THREE from 'three';
import { readAsteroidDraw } from './instanceLayer/instanceLayer.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { entityVisualCullRadius } from './visualCullRadius.js';
import { indexedWorldRecordEntity } from '../world/livingWorldViews.js';
import { presentationAllowsPlayerFacingAction } from '../core/presentationAdmission.js';

// A root's node list and reach are re-verified at least this often even when the cursor is
// nowhere near it (see pick()).
const ENVELOPE_RECHECK_MS = 500;
// Slack on a reach that may be up to ENVELOPE_RECHECK_MS old: a part that swung outward since.
const STALE_REACH_PAD = 1.15;

const FORGIVE_PX = 6;
const TINY_BODY_PX = 12;
const TIE_EPSILON_WU = 1e-3;

const NON_SELECTABLE_TYPES = new Set([
  'projectile', 'bullet', 'missile', 'torpedo', 'explosion', 'beam', 'vfx',
  'decal', 'particle', 'spark', 'smoke', 'lootTrail', 'loot_trail', 'tether',
  'masslineWeb', 'navLight', 'route',
]);

const NON_BODY_NAME_RE = /nav.?light|plume|shield.?bubble|glow.?disc|halo|flame|exhaust|vfx/i;
const NON_BODY_TAGS = new Set([
  'plume', 'plumeMaterial', 'plumeVolume', 'shieldBubble', 'portal', 'hubGlow',
  'lensMesh', 'endpoint', 'blink', 'vfxOwner', 'spriteBucket', 'thrusterMaterial',
  'spacefaceVfxSpriteBatch', 'spacefaceVfxGasBatch', 'spacefaceWeaponBoltPool',
  'spacefaceTetherWeb', 'spacefaceArcadeVfxMaterial', 'spacefaceArcadeStructuralFx',
  'isMissile', 'isTorpedo', 'lensFlare', 'navLight',
  'engineGlow', 'beamVfx', 'drillBeam', 'tetherBeam', 'noHighlight',
]);

// Stamped roots can be rebound before the next pointer event. Unstamped
// geometry still uses the mesh map's identity, as it does on first admission.
export function matchesPresentedOwner(root, entity) {
  const data = root.userData;
  return (data?.presentationEntityId == null || data.presentationEntityId === entity.id)
    && (data?.presentationOccupantGeneration == null
      || data.presentationOccupantGeneration === entity.occupantGeneration);
}

export function isSelectableWorldObject(entity) {
  if (!entity || entity.id == null || entity.alive === false) return false;
  const type = entity.type;
  if (typeof type !== 'string' || !type) return false;
  if (NON_SELECTABLE_TYPES.has(type)) return false;
  // A sweep through live fire never needs the payload of a bolt or trail.
  if (entity.pending === true || entity.selectable === false) return false;
  const data = entity.data;
  if (data?.pending === true || data?.selectable === false) return false;
  if (type === 'fx') {
    const d = data || {};
    return !!(d.poi || d.placeId || d.landmarkGlb || d.archetypeGlb
      || d.claimSpecId || d.claimOwned || d.worldSiteTargetable === true);
  }
  return true;
}

function isPooledBodyLeaf(object) {
  const ud = object && object.userData;
  return !!(ud && (ud.spacefaceInstanceProxy || ud.spacefaceStaticBatchProxy || ud.spacefaceRenderPackagePooled));
}

function isStaticBatchDraw(object) {
  const ud = object && object.userData;
  return !!(ud && ud.spacefaceStaticBatch === true);
}

function isStaticBatchSuppressedProxy(object) {
  const ud = object && object.userData;
  return !!(ud && ud.spacefaceStaticBatchProxy === true);
}

function isAdoptedBodyLeaf(object) {
  const ud = object && object.userData;
  return !!(ud && ud.asteroidInstanceAdopted === true);
}

function isAuthoredStandInBody(object) {
  for (let node = object; node; node = node.parent) {
    if (node.name === 'AuthoredResolvingStandIn') return true;
  }
  return false;
}

function isNonBodyLeaf(object) {
  // Body/VFX tags are enumerable like the data carried by userDataClone.
  // Most panels have just one or two keys. Probe values only for exclusion
  // tags, without allocating a key list or caching mutable classifications.
  const ud = object.userData;
  if (ud) {
    for (const tag in ud) if (NON_BODY_TAGS.has(tag) && ud[tag]) return true;
    if (ud.authoredResolvingMarker === true && !isAuthoredStandInBody(object)) return true;
  }
  if (typeof object.name === 'string' && object.name && NON_BODY_NAME_RE.test(object.name)) return true;
  return false;
}

function ancestorsVisible(object, root) {
  for (let node = object.parent; node && node !== root; node = node.parent) {
    if (node.visible === false) return false;
  }
  return true;
}

function materialDraws(material) {
  if (!material) return true;
  if (Array.isArray(material)) {
    for (const m of material) if (materialDraws(m)) return true;
    return false;
  }
  if (material.visible === false) return false;
  if (material.colorWrite === false) return false;
  if (typeof material.opacity === 'number' && material.opacity <= 0) return false;
  return true;
}

function leafPickable(object, root, staticBatchPresented) {
  if (!object.geometry || object.isInstancedMesh) return false;
  if (staticBatchPresented && isStaticBatchSuppressedProxy(object)) return false;
  // Reject hidden tiers and retired proxies before testing all the VFX tags.
  if (object.visible === false || !object.isMesh) {
    if (!isPooledBodyLeaf(object) && !isAdoptedBodyLeaf(object)) return false;
    if (object.visible === false && object.userData.poolLeafVisible === false) return false;
  }
  if (!materialDraws(object.material) || isNonBodyLeaf(object)) return false;
  // Standalone rays can use a cached node list, so verify its ancestry.
  // The live walk below already descended through visible parents.
  if (root) {
    let node = object;
    while (node !== root) {
      node = node.parent;
      if (!node || (node !== root && node.visible === false)) return false;
    }
  }
  return true;
}

// The merged mesh usually follows its source panels. Keep their positions in
// the output until we know whether any of them need material and VFX tests.
const NO_PROXY = -1;
const BATCH_PRESENTED = -2;

function settleProxies(leaves, first, suppressed) {
  let count = first;
  for (let i = first; i < leaves.length; i++) {
    const leaf = leaves[i];
    if (!isStaticBatchSuppressedProxy(leaf) || (!suppressed && leafPickable(leaf, null, false))) {
      leaves[count++] = leaf;
    }
  }
  leaves.length = count;
}

function collectLeafPass(object, root, leaves, firstProxy) {
  const visible = object.visible !== false;
  if (firstProxy !== BATCH_PRESENTED && visible && isStaticBatchDraw(object)) {
    if (firstProxy >= 0) settleProxies(leaves, firstProxy, true);
    firstProxy = BATCH_PRESENTED;
  }
  if (object.geometry && isStaticBatchSuppressedProxy(object)) {
    if (firstProxy !== BATCH_PRESENTED) {
      if (firstProxy === NO_PROXY) firstProxy = leaves.length;
      leaves.push(object);
    }
  } else if (leafPickable(object, null, false)) leaves.push(object);
  // A hidden pooled proxy can still own a drawn instance. Its descendants,
  // like an inactive LOD's entire subtree, cannot pass the ancestor test.
  if (visible || object === root) {
    const children = object.children;
    for (let i = 0; i < children.length; i++) {
      firstProxy = collectLeafPass(children[i], root, leaves, firstProxy);
    }
  }
  return firstProxy;
}

export function collectPresentedBodyLeaves(root, out) {
  const leaves = out || [];
  leaves.length = 0;
  if (root?.children) {
    const firstProxy = collectLeafPass(root, root, leaves, NO_PROXY);
    if (firstProxy >= 0) settleProxies(leaves, firstProxy, false);
  }
  return leaves;
}

function stableEntityKey(entity) {
  if (!entity) return '';
  if (entity.stableKey != null) return String(entity.stableKey);
  if (entity.id != null) return String(entity.id);
  return '';
}

// A world-site lamp is a real drawn leaf on the site root. Its selectable sensor
// is deliberately meshless, so resolve the current component by durable identity
// only after the root/leaf has passed the ordinary visibility and ray tests.
function fixtureTarget(state, rootEntity, leaf) {
  const binding = leaf?.userData?.worldSiteFixtureTarget;
  if (!binding) return rootEntity;
  const owner = binding.owner;
  if (!owner || owner !== rootEntity || state.entities?.get(owner.id) !== owner
    || owner.alive === false || owner.occupantGeneration !== binding.ownerGeneration
    || owner.data?.role !== 'world_site_root' || owner.data?.worldSiteId !== binding.siteId
    || !binding.worldObjectId || owner.data?.worldObjectId !== binding.worldObjectId
    || owner.data?.worldRecordId !== `${binding.worldObjectId}/root`) return null;
  if (binding.componentId == null) return rootEntity;
  const section = binding.sectionId != null;
  const recordId = section ? `${binding.worldObjectId}/payload/${binding.sectionId}`
    : `${binding.worldObjectId}/component/${binding.componentId}`;
  const component = indexedWorldRecordEntity(state, recordId);
  const data = component?.data;
  if (!component || state.entities?.get(component.id) !== component || component.alive === false
    || component.farResident === true || data?.role !== (section ? 'world_site_payload' : 'world_site_component')
    || (section && (data.worldSiteStructural !== true || data.worldSitePayloadId !== binding.sectionId))
    || data.worldSiteId !== binding.siteId || data.worldSiteComponentId !== binding.componentId
    || data.worldRecordId !== recordId || data.worldSiteTargetable !== true
    || !presentationAllowsPlayerFacingAction(component, state)) return null;
  return component;
}

export function createWorldObjectPicker(env) {
  const state = env.state;
  const surfaceOnly = env.surfaceOnly === true;
  const getCamera = env.getCamera || (() => state && state.render && state.render.camera);
  const getMeshes = env.getMeshes || (() => state && state.render && state.render.meshes);
  const getScene = env.getScene || (() => state && state.render && state.render.scene);
  const rawGetViewport = env.getViewport || (() => {
    const c = state && state.render && state.render.canvas;
    if (c && c.width && c.height) {
      const rect = typeof c.getBoundingClientRect === 'function' ? c.getBoundingClientRect() : null;
      if (rect && rect.width && rect.height) return { width: rect.width, height: rect.height };
    }
    return { width: 1, height: 1 };
  });
  // The canvas is a fixed fullscreen surface — its rect only moves on resize, so a short
  // TTL drops the forced getBoundingClientRect layout read out of the per-frame pick path.
  let vpCache = null;
  const perfNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const getViewport = () => {
    const now = perfNow();
    // canvas.width/height are attribute reads (no layout) — invalidate the rect
    // cache on a resize instead of letting a stale rect survive the full TTL.
    const c = state && state.render && state.render.canvas;
    const cw = c && c.width, ch = c && c.height;
    if (!vpCache || now - vpCache.at >= 500 || vpCache.cw !== cw || vpCache.ch !== ch) {
      vpCache = { at: now, vp: rawGetViewport(), cw, ch };
    }
    return vpCache && vpCache.vp;
  };

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const toCenter = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const candidates = [];
  let candCount = 0;
  const scratchMeshes = [];
  const hits = [];
  // Hover picking runs every few frames while the pointer drifts. Brute-force triangle tests on
  // dense hull/station leaves dominated the main thread (~2 s per 30 s of flight), so leaves above
  // this triangle count are picked against their local bounding box instead. Ships and stations
  // are built from many leaves, so the union of leaf boxes still follows the silhouette closely.
  const BOX_PICK_TRIANGLES = 1200;
  const localRay = new THREE.Ray();
  const invLeaf = new THREE.Matrix4();
  const boxHit = new THREE.Vector3();
  function leafTriangleCount(geo) {
    if (!geo) return 0;
    if (geo.index) return geo.index.count / 3;
    const pos = geo.attributes && geo.attributes.position;
    return pos ? pos.count / 3 : 0;
  }
  const drawMatrix = new THREE.Matrix4();
  const bestPoint = new THREE.Vector3();
  function boxPick(leaf, matrix, out) {
    const geo = leaf.geometry;
    if (!geo.boundingBox) {
      try { geo.computeBoundingBox(); } catch (_) { return false; }
    }
    if (!geo.boundingBox) return false;
    invLeaf.copy(matrix).invert();
    localRay.copy(raycaster.ray).applyMatrix4(invLeaf);
    if (!localRay.intersectBox(geo.boundingBox, boxHit)) return false;
    boxHit.applyMatrix4(matrix);
    const distance = boxHit.distanceTo(raycaster.ray.origin);
    if (distance < raycaster.near || distance > raycaster.far) return false;
    out.distance = distance;
    out.point = boxHit;
    return true;
  }
  const boxRec = { distance: 0, point: null };
  const leafCache = new WeakMap();
  // Millisecond clock for the verification cadence (tests inject one).
  const clockNow = typeof env.now === 'function' ? env.now
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const result = { entity: null, leaf: null, distance: 0, point: null, approx: false };
  const bestRec = { entity: null, leaf: null, distance: 0, point: null };

  function scratchFor(index) {
    let m = scratchMeshes[index];
    if (!m) {
      m = new THREE.Mesh();
      m.matrixAutoUpdate = false;
      scratchMeshes[index] = m;
    }
    return m;
  }

  function rootPresented(root) {
    const scene = getScene();
    for (let node = root; node; node = node.parent) {
      if (node.visible === false) return false;
      if (scene && node === scene) return true;
      if (!node.parent) break;
    }
    return !scene;
  }

  const _invRoot = new THREE.Matrix4();
  const _relM = new THREE.Matrix4();
  const _leafCenter = new THREE.Vector3();

  function rebuildRoot(entry, root) {
    entry.nodes.length = 0;
    entry.maxReachLocal = 0;
    // Per-root leaf reach: the drawn cull sphere is XZ-only, so a leaf high on
    // +Y or far past the pad overhangs the envelope — maxReachLocal covers the
    // true 3-D leaf silhouette in root-local space (rigid-invariant under
    // rotation; root scale re-multiplies at pick time).
    _invRoot.copy(root.matrixWorld).invert();
    root.traverse((object) => {
      let rec = entry.recs[entry.nodes.length];
      if (!rec) {
        rec = { parent: null, geometry: null, kids: [] };
        entry.recs.push(rec);
      }
      rec.parent = object.parent || null;
      rec.geometry = object.geometry || null;
      rec.kids.length = 0;
      // Leaf transforms move the measured reach without touching parent/geometry/children —
      // a dish spinning about an offset pivot or a sliding arm sweeps past its build-time
      // envelope while the structural signature reads clean.
      rec.px = object.position.x; rec.py = object.position.y; rec.pz = object.position.z;
      rec.qx = object.quaternion.x; rec.qy = object.quaternion.y;
      rec.qz = object.quaternion.z; rec.qw = object.quaternion.w;
      rec.sx = object.scale.x; rec.sy = object.scale.y; rec.sz = object.scale.z;
      const kids = object.children;
      for (let k = 0; k < kids.length; k++) rec.kids.push(kids[k]);
      entry.nodes.push(object);
      const geo = object.geometry;
      if (geo) {
        if (!geo.boundingSphere) {
          try { geo.computeBoundingSphere(); } catch (_) {}
        }
        const bs = geo.boundingSphere;
        if (bs) {
          _relM.multiplyMatrices(_invRoot, object.matrixWorld);
          _leafCenter.copy(bs.center).applyMatrix4(_relM);
          const scale = _relM.getMaxScaleOnAxis() || 1;
          const reach = _leafCenter.length() + bs.radius * scale;
          if (reach > entry.maxReachLocal) entry.maxReachLocal = reach;
        }
      }
    });
    entry.recs.length = entry.nodes.length;
  }

  function signatureDirty(entry) {
    const nodes = entry.nodes;
    const recs = entry.recs;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const rec = recs[i];
      if (!rec) return true;
      if ((node.parent || null) !== rec.parent) return true;
      if ((node.geometry || null) !== rec.geometry) return true;
      // Reach is measured in root-local space. Flying/turning/scaling the root does not change
      // that envelope, and the pick reads current world matrices below. Child-local motion does
      // change it: retain those checks without rebuilding the whole hull on every flight frame.
      if (i !== 0 && (node.position.x !== rec.px || node.position.y !== rec.py || node.position.z !== rec.pz
          || node.quaternion.x !== rec.qx || node.quaternion.y !== rec.qy
          || node.quaternion.z !== rec.qz || node.quaternion.w !== rec.qw
          || node.scale.x !== rec.sx || node.scale.y !== rec.sy || node.scale.z !== rec.sz)) {
        return true;
      }
      const kids = node.children;
      if (kids.length !== rec.kids.length) return true;
      for (let k = 0; k < kids.length; k++) {
        if (kids[k] !== rec.kids[k]) return true;
      }
    }
    return false;
  }

  function nodesFor(root) {
    return entryFor(root).nodes;
  }

  function entryFor(root) {
    let entry = leafCache.get(root);
    const now = clockNow();
    if (!entry) {
      entry = { nodes: [], recs: [], maxReachLocal: 0, checkedAt: now };
      leafCache.set(root, entry);
      rebuildRoot(entry, root);
    } else if (root.userData?.sfMatrixFrozen === true && (now - (entry.checkedAt || 0)) < 250) {
      return entry;
    } else if (signatureDirty(entry)) {
      rebuildRoot(entry, root);
      entry.checkedAt = now;
    } else {
      entry.checkedAt = now;
    }
    return entry;
  }

  // The entry as last verified, without walking the root's nodes again. Every selectable root on
  // screen used to pay a full signature walk (ten compares per node; a Swarm hull is ~85 nodes
  // and its moving parts made the signature dirty, so most paid a whole rebuild too) on every
  // frame, before the ray had rejected anything. The envelope test only needs the reach.
  function recentEntryFor(root, now) {
    const entry = leafCache.get(root);
    if (entry && (now - (entry.checkedAt || 0)) < ENVELOPE_RECHECK_MS) return entry;
    return entryFor(root);
  }

  function presentedStaticBatch(nodes, root) {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (isStaticBatchDraw(node) && node.visible !== false
        && ancestorsVisible(node, root)) return true;
    }
    return false;
  }

  function projectRadiusPx(worldRadius, depthT, camera, vp) {
    if (!(worldRadius > 0)) return 0;
    if (camera && camera.isOrthographicCamera) {
      const span = (camera.top - camera.bottom) / (camera.zoom || 1);
      return span > 0 ? worldRadius * vp.height / span : 0;
    }
    const fov = camera && Number.isFinite(camera.fov) ? camera.fov : 60;
    const tanHalf = Math.tan((fov * Math.PI / 180) / 2);
    if (!(depthT > 0) || !(tanHalf > 0)) return 0;
    return worldRadius / (depthT * tanHalf) * (vp.height / 2);
  }

  // A visible instance and an ordinary leaf compete in the same depth/tie
  // order. Resolve a field-only entity only after its bounds reach the ray.
  function offerLeaf(leaf, id, entity, camera, vp, member) {
    const matrix = member ? drawMatrix : leaf.matrixWorld;
    const geo = leaf.geometry;
    if (geo && !geo.boundingSphere) {
      try { geo.computeBoundingSphere(); } catch (_) { return; }
    }
    const bs = geo?.boundingSphere;
    if (!bs) return;
    const r = bs.radius * matrix.getMaxScaleOnAxis();
    if (!(r > 0)) return;
    tmpV.copy(bs.center).applyMatrix4(matrix);
    toCenter.subVectors(tmpV, raycaster.ray.origin);
    const t = toCenter.dot(raycaster.ray.direction);
    if (t < -r) return;
    const missSq = toCenter.lengthSq() - t * t;
    // The Line has its own projected-edge fallback. Don't project every
    // plate again or enqueue near misses for a result it can't use.
    if (surfaceOnly && missSq > r * r) return;
    const overhang = !surfaceOnly && missSq > 0 ? Math.sqrt(missSq) - r : -r;
    const radiusPx = surfaceOnly ? 0 : projectRadiusPx(r, Math.max(0.001, t), camera, vp);
    const tiny = !surfaceOnly && radiusPx * 2 <= TINY_BODY_PX;
    if (overhang > 0 && (!tiny || overhang * radiusPx > FORGIVE_PX * r)) return;
    if (member) {
      entity ??= resolveWorldPresentationEntity(state, id);
      if (!isSelectableWorldObject(entity) || member.entityId !== id || entity.id !== id
        || (member.generation != null && entity.occupantGeneration !== member.generation)) return;
    }
    const pickEntity = fixtureTarget(state, entity, leaf);
    if (!pickEntity) return;
    let c = candidates[candCount];
    if (!c) candidates[candCount] = c = { matrix: new THREE.Matrix4() };
    c.leaf = leaf; c.entity = pickEntity; c.overhang = overhang; c.t = t; c.radiusPx = radiusPx;
    c.tiny = tiny; c.radius = r; c.near = t - r; c.instanced = !!member;
    if (member) c.matrix.copy(matrix);
    candCount++;
  }

  function pick(clientX, clientY, projectedLeaves = null) {
    const camera = getCamera();
    const meshes = getMeshes();
    if (!camera || !meshes || typeof meshes.forEach !== 'function') return null;
    const vp = getViewport();
    if (!vp || !(vp.width > 0) || !(vp.height > 0)) return null;

    ndc.set((clientX / vp.width) * 2 - 1, -(clientY / vp.height) * 2 + 1);
    if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y)) return null;
    if (Math.abs(ndc.x) > 1.25 || Math.abs(ndc.y) > 1.25) return null;
    try {
      raycaster.setFromCamera(ndc, camera);
    } catch (_) {
      return null;
    }
    const ro = raycaster.ray.origin;
    const rd = raycaster.ray.direction;

    candCount = 0;
    const pickNow = clockNow();
    meshes.forEach((root, id) => {
      if (!root || id === state.playerId || !rootPresented(root)) return;
      // Most field bodies carry only the base leaf. Never traverse a proxy tree,
      // refresh a leaf cache or test triangles to discover the submitted slot.
      const body = root.userData?.asteroidInstanceBody;
      if (body && root.children.length === 1 && root.children[0] === body && !body.children.length) {
        const member = readAsteroidDraw(body, drawMatrix);
        if (member !== undefined) {
          if (member && member.ownerRoot === root && materialDraws(body.material)) {
            offerLeaf(body, id, null, camera, vp, member);
          }
          return;
        }
      }
      const entity = resolveWorldPresentationEntity(state, id);
      if (!isSelectableWorldObject(entity) || !matchesPresentedOwner(root, entity)) return;
      // Your own hull is not a world object to inspect. The chase camera holds the player near
      // screen centre, so a cursor resting there picked the ship and parked an enemy-style
      // "Ship · You · 0 m" tag on it through the whole approach (FRAME-QA-4 row 6). The hull
      // stays drawn; it simply never owns a hover card or a target lock.
      if (entity && entity.id === state.playerId) return;
      // The pointer already culled these roots and collected their visible
      // surfaces for edge forgiveness. Reuse that exact snapshot this call.
      // Standalone rays still have their own 3-D envelope rejection below.
      const presented = projectedLeaves?.get(root);
      if (presented) {
        for (let i = 0; i < presented.length; i++) {
          const leaf = presented[i];
          const member = isAdoptedBodyLeaf(leaf) ? readAsteroidDraw(leaf, drawMatrix) : undefined;
          if (member !== null) offerLeaf(leaf, id, entity, camera, vp, member);
        }
        return;
      }
      // Envelope reject: the drawn cull sphere is XZ-only — a leaf high on +Y or
      // past the pad overhangs it — so the reject bound unions the cull radius
      // with the root's measured leaf reach (root-local reach x world scale).
      // A ray that misses the union misses every leaf; the approx path forgives
      // FORGIVE_PX for tiny bodies, and exceeding it proves no leaf can qualify.
      let nodesEntry = recentEntryFor(root, pickNow);
      const cullR = Math.max(
        entityVisualCullRadius(entity, root),
        nodesEntry.maxReachLocal * STALE_REACH_PAD
          * (root.matrixWorld.getMaxScaleOnAxis() || 1),
      );
      if (cullR > 0) {
        tmpV.setFromMatrixPosition(root.matrixWorld);
        toCenter.subVectors(tmpV, ro);
        const tE = toCenter.dot(rd);
        if (tE + cullR < 0) return;
        const envMissSq = toCenter.lengthSq() - tE * tE;
        const envOverhang = envMissSq > 0 ? Math.sqrt(envMissSq) - cullR : -cullR;
        if (envOverhang > 0) {
          const pxScaleMin = projectRadiusPx(1, Math.max(0.001, tE + cullR), camera, vp);
          if (!(envOverhang * pxScaleMin <= FORGIVE_PX)) return;
        }
      }
      // The ray reaches this root's envelope: its leaves are tested against the verified list.
      nodesEntry = entryFor(root);
      const nodes = nodesEntry.nodes;
      const batchPresented = presentedStaticBatch(nodes, root);
      for (let i = 0; i < nodes.length; i++) {
        const leaf = nodes[i];
        if (!leafPickable(leaf, root, batchPresented)) continue;
        const member = isAdoptedBodyLeaf(leaf) ? readAsteroidDraw(leaf, drawMatrix) : undefined;
        if (member !== null) offerLeaf(leaf, id, entity, camera, vp, member);
      }
    });

    let haveBest = false;
    for (let i = 0; i < candCount; i++) {
      const c = candidates[i];
      if (c.overhang > 0) continue;
      // Once a nearer surface has won past the tie band, a candidate whose earliest possible
      // contact already loses can never produce a winning or tying hit — skip its triangles.
      if (haveBest && c.near > bestRec.distance + TIE_EPSILON_WU) continue;
      hits.length = 0;
      if (c.instanced || leafTriangleCount(c.leaf.geometry) > BOX_PICK_TRIANGLES) {
        if (boxPick(c.leaf, c.instanced ? c.matrix : c.leaf.matrixWorld, boxRec)) hits.push(boxRec);
      } else {
        const scratch = scratchFor(i);
        scratch.geometry = c.leaf.geometry;
        scratch.material = c.leaf.material || scratch.material;
        scratch.matrix.copy(c.leaf.matrixWorld);
        scratch.matrixWorld.copy(c.leaf.matrixWorld);
        try {
          scratch.raycast(raycaster, hits);
        } catch (_) {
          continue;
        }
      }
      for (const h of hits) {
        if (!h || !Number.isFinite(h.distance)) continue;
        if (!haveBest || h.distance < bestRec.distance - TIE_EPSILON_WU
          || (Math.abs(h.distance - bestRec.distance) <= TIE_EPSILON_WU
            && stableEntityKey(c.entity) < stableEntityKey(bestRec.entity))) {
          haveBest = true;
          bestRec.entity = c.entity;
          bestRec.leaf = c.leaf;
          bestRec.distance = h.distance;
          bestRec.point = h.point ? bestPoint.copy(h.point) : null;
        }
      }
    }
    if (haveBest) {
      result.entity = bestRec.entity;
      result.leaf = bestRec.leaf;
      result.distance = bestRec.distance;
      result.point = bestRec.point;
      result.approx = false;
      return result;
    }

    if (surfaceOnly) return null;
    let bestApprox = null;
    for (let i = 0; i < candCount; i++) {
      const c = candidates[i];
      if (!c.tiny || c.t <= 0) continue;
      const rWorld = c.radius;
      const overhangPx = rWorld > 0 ? Math.max(0, c.overhang) * (c.radiusPx / rWorld) : Infinity;
      if (!(overhangPx <= FORGIVE_PX)) continue;
      if (!bestApprox || c.overhang < bestApprox.overhang - TIE_EPSILON_WU
        || (Math.abs(c.overhang - bestApprox.overhang) <= TIE_EPSILON_WU
          && stableEntityKey(c.entity) < stableEntityKey(bestApprox.entity))) {
        bestApprox = c;
      }
    }
    if (!bestApprox) return null;
    result.entity = bestApprox.entity;
    result.leaf = bestApprox.leaf;
    result.distance = Math.max(0, bestApprox.t);
    result.point = null;
    result.approx = true;
    return result;
  }

  return {
    pick,
    diagnostics() {
      return {
        meshes: getMeshes() ? getMeshes().size : 0,
        scratchMeshes: scratchMeshes.length,
      };
    },
  };
}
