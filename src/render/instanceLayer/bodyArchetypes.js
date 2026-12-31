// An actor is the fitted, painted graph bound to this occupant. Its stable
// identity and drivers stay there, even if none of its leaves need a private
// draw. Compile the list on admission and grafts, never by running drivers on
// an exemplar. One world matrix pass supplies rigid parts, pivots and fractures.
import * as THREE from 'three';
import { retainedFoundryBodyLightOwnerKey } from '../arenaSets/foundryStoredLightMaterial.js';
import { intactPlateFinish } from '../ships/hullBreach.js';
import { nowMs } from '../../core/clock.js';
import { GOVERNOR_RESIDENCY_BYTE_CEILING } from '../resourceGovernor.js';
import {
  assertPackageGeometryRefillReady, isPackageGeometryDetached, rehydrateDetachedGeometries, retainPackageGeometryCpu,
} from '../packageCpuDetach.js';
import { createCrowdRange, crowdPoseChanged, packedPoseChanged, writeCrowdPart } from './instanceLayer.js';
import { detachHullFlash, isDirectHullFlash, rebindHullFlash } from '../hullHitFlash.js';
import { bindSurfaceRow } from './instanceAppearance.js';
import {
  cloneSurfaceSource, createSurfaceMaterialLease, createSurfaceResolver, registerSurfaceMaterialLease,
  sceneAncestor, surfaceCarrier, surfaceMaterialLeaseForScene, unregisterSurfaceMaterialLease,
} from '../materials/registry.js';
import {
  composeGhostMatrix, creditChipPartLeaves, CREDIT_CHIP_PART_NAMES, releaseChipGhostSpares, syncChipGhostSpares,
} from '../creditChipBatch.js';
import { SCRAP_FLIGHT_CAP } from '../scrapClearFlight.js';
import { shadowCasterBand, syncShadowCasterPolicy } from '../shadowCasterPolicy.js';
import { BODY_HIDDEN, bodyPass, createBodyTable, releaseBodyTable, updateBodyTable } from '../staticChildMatrices.js';
import { hasBoundRigidMotionNode, motionGroupIdFor, MOTION_NODE_PREFIX } from '../../contracts/motionBank.js';

// A hull reservation is a head start, never a gate. Boot, a wave and a
// sector arrival wait at most this long for carriers before live growth.
export const HULL_RESERVE_BUDGET_MS = 8000;

// A package can also be built for a station, a catalogue or a standalone
// preview. Only the world scene has an actor submission owner.
const scenes = new WeakSet();
export function hasCrowdDraw(scene) { return scenes.has(scene); }

const native = THREE.Object3D.prototype;
const ghostPart = new THREE.Matrix4();
const partCount = CREDIT_CHIP_PART_NAMES.length;

export function crowdBodyType(type) {
  return type === 'ship' || type === 'freighter' || type === 'drone' || type === 'pickup' || type === 'wreck'
    || type === 'debris' || type === 'prop' || type === 'asteroid' || type === 'projectile'
    || type === 'mine' || type === 'vectormine' || type === 'beacon' || type === 'bomb'
    || type === 'massSeed' || type === 'masslineSnareAnchor';
}

function categoryOf(type) {
  switch (type) {
    case 'ship': case 'drone': case 'freighter': return 'hull';
    case 'prop': case 'beacon': return 'station';
    case 'wreck': case 'debris': return 'wreck';
    case 'asteroid': return 'rock';
    case 'pickup': return 'pickup';
    default: return 'projectile';
  }
}

// Pickup pulses and adopted hardware already have their own exact streams.
function usesDirectStream(row) {
  return !!(row.pulse || row.actor.hardware || row.actor.pickup);
}

function fittingSurface(row, resolveSurface) {
  const { source, actor, geometry, leaf } = row;
  if (!source || usesDirectStream(row) || Array.isArray(row.material)
      || leaf.userData.asteroidInstanceAdopted || actor.type === 'asteroid') return null;
  const plate = actor.category === 'hull' && intactPlateFinish(source);
  if (plate) row.breachTier = plate.tier;
  return resolveSurface(plate ? plate.source : source, geometry);
}

function hasMorphAttributes(geometry) {
  const morph = geometry?.morphAttributes;
  if (!morph) return false;
  for (const _ in morph) return true;
  return false;
}

function hasShadowFlags(root) {
  let found = false;
  root.traverse(node => {
    if (!found && node.isMesh && (node.castShadow || node.receiveShadow)) found = true;
  });
  return found;
}

function countMotionWriters(ancestors) {
  let total = 0;
  for (let i = 0; i < ancestors.length; ++i) {
    const controllers = ancestors[i].userData?.authoredMotionControllers;
    if (Array.isArray(controllers)) total += controllers.length;
  }
  return total;
}

function hasConflictingMotionWriters(root, node, motionGroupId) {
  if (typeof motionGroupId !== 'string' || !motionGroupId) return false;
  let owner = null;
  for (let current = node; current; current = current.parent) {
    const controllers = current.userData?.authoredMotionControllers;
    if (Array.isArray(controllers)) {
      for (const controller of controllers) {
        if (!hasBoundRigidMotionNode(controller, node, motionGroupId)) continue;
        if (owner && owner !== controller) return true;
        owner = controller;
      }
    }
    if (current === root) break;
  }
  return false;
}

function hullMotionGroup(node, inherited) {
  const tags = node.userData?.spacefaceTags;
  return motionGroupIdFor(node.name)
    || (typeof tags?.motionGroup === 'string' ? tags.motionGroup : null)
    || (tags?.motionGroup === true ? (inherited || true) : inherited);
}

function isHullDirectNode(node, root, motionGroupId) {
  const data = node.userData || {};
  const tags = data.spacefaceTags;
  if (tags?.animated === true || tags?.fan || tags?.turret || tags?.drive === 'fan' || tags?.decal === true
      || data.isTurret === true || data.fan === true || data.decal === true || data.plume === true) {
    return true;
  }
  // Unowned animated pivots (weapon barrels, drills, custom procedural rigs) stay direct;
  // rigid MOTION_* groups update their world matrix cleanly through the carrier.
  return node !== root && data.animated === true && !motionGroupId;
}

function fittingKey(row, surface) {
  const lod = /^LOD[0-9]+/i.exec(row.leaf.name)?.[0] || '';
  return row.actor.category + ':' + lod + ':' + (+row.cast) + (+row.receive) + ':' + row.order
    + ':' + row.mask + ':' + surface.key;
}

// The first duplicate can arrive well after the opening picture. Compile
// both layouts of an eligible finish while the cast is still behind the
// veil. Only the real carriers allocate instance streams and draw them.
export function crowdProgramLayouts(roots, options) {
  const steps = crowdProgramLayoutSteps(roots, options);
  let step;
  do { step = steps.next(); } while (!step.done);
  return step.value;
}

export function* crowdProgramLayoutSteps(roots, {
  foundry, packages, seen = new Set(), nodesPerSlice = 64, lease = null,
} = {}) {
  const draws = [];
  const untinted = [];
  const owned = new Set();
  const packageCopies = packages ? owned : null;
  // Warm specimens draw with the scene's actual carrier materials when the
  // roots already live in a scene with a crowd draw; detached roots (package
  // holders, stand-ins) fall back to a local lease flushed on dispose.
  let activeLease = lease;
  if (!activeLease) {
    for (const root of roots) {
      const scene = sceneAncestor(root);
      if (!scene) continue;
      activeLease = surfaceMaterialLeaseForScene(scene);
      if (activeLease) break;
    }
  }
  const localLease = !activeLease;
  if (localLease) activeLease = createSurfaceMaterialLease();
  const warmEntries = [];
  let resolveSurface = createSurfaceResolver(packageCopies);
  let delivered = false;
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const draw of draws) draw.dispose?.();
    for (const entry of warmEntries) entry.releaseWarm();
    warmEntries.length = 0;
    for (const material of owned) material.dispose();
    owned.clear();
    if (localLease) activeLease.dispose();
  }
  function mint(surface, geometry, rawPackage = false) {
    const single = surfaceCarrier(surface, false);
    const batch = surfaceCarrier(surface, true);
    if (seen.has(single.program) && seen.has(batch.program)) return;
    const { source, hall } = surface.material;
    if (rawPackage) draws.push(new THREE.Mesh(geometry, source));
    for (const layout of [single, batch]) {
      if (seen.has(layout.program)) continue;
      seen.add(layout.program);
      const entry = activeLease.acquire(layout, { warm: true });
      warmEntries.push(entry);
      const material = entry.material;
      if (layout.batched) {
        // compile() needs only the vertex layout, never a station's vertex bytes.
        const draw = new THREE.BatchedMesh(1, 0, 0, material);
        draw.geometry.attributes = { ...geometry.attributes };
        draws.push(draw);
      } else draws.push(new THREE.InstancedMesh(geometry, material, 0));
    }
    if (foundry && hall === undefined) untinted.push(new THREE.Mesh(geometry, source));
  }
  try {
    const stack = [];
    let visited = 0, start = 0;
    for (const root of roots) {
      if (!root) continue;
      const actor = bodyProfile(root, root.userData.kind);
      const hull = actor.category === 'hull';
      stack.push(root, false, null);
      while (stack.length) {
        const inheritedGroup = stack.pop();
        const blocked = stack.pop();
        const leaf = stack.pop();
        const data = leaf.userData || {};
        const groupId = hull ? hullMotionGroup(leaf, inheritedGroup) : null;
        const nodeBlocked = blocked || (hull && isHullDirectNode(leaf, root, groupId));
        if (leaf.isMesh) {
          const row = { actor, leaf, blocked: nodeBlocked, motionGroup: groupId };
          classify(row);
          const surface = fittingSurface(row, resolveSurface);
          if (surface?.direct) {
            // Glass keeps its sorted direct draw. Package warmup compiles the
            // prepared glass copy so its program identity is the live one.
            if (packages) {
              const key = 'direct:' + surface.program;
              if (!seen.has(key)) {
                seen.add(key);
                draws.push(new THREE.Mesh(row.geometry, surface.material.source));
              }
            }
          } else if (surface) mint(surface, row.geometry, packages);
        }
        const children = leaf.children;
        for (let i = (children?.length || 0) - 1; i >= 0; --i) {
          const child = children[i];
          const childBlocked = nodeBlocked || (hull && (data.fan === child || data.turretHead === child));
          stack.push(child, childBlocked, groupId);
        }
        // A yield can publish new attributes or paint. Reuse only within a slice.
        if (++visited >= nodesPerSlice || draws.length - start >= 8) {
          visited = 0;
          start = draws.length;
          yield;
          resolveSurface = createSurfaceResolver(packageCopies);
        }
      }
    }
    // Release Foundry's borrowed tint before every suspension, including cancellation.
    for (let i = 0; i < untinted.length; i += 4) {
      const group = untinted.slice(i, i + 4);
      const release = foundry?.tintExemplars?.(group);
      if (!release) break;
      try {
        const resolveTint = createSurfaceResolver();
        for (const draw of group) {
          const surface = resolveTint(draw.material, draw.geometry);
          if (surface) mint(surface, draw.geometry);
        }
      } finally {
        release();
      }
      if (i + 4 < untinted.length) yield;
    }
    delivered = true;
    return { draws, dispose };
  } finally {
    if (!delivered) dispose();
  }
}

// A roster ship may first appear on either side of the directional
// shadow box. Project the live policy onto the fitting without changing
// any borrowed flags, its shadow registry membership or its policy stamp.
function hullShadowBands(root) {
  const leaves = new Map();
  root.traverse(node => {
    if (!node.isMesh) return;
    leaves.set(node, {
      isMesh: true, visible: node.visible, material: node.material, userData: node.userData,
      castShadow: node.castShadow, receiveShadow: node.receiveShadow,
    });
  });
  const subject = { traverse(visit) { for (const leaf of leaves.values()) visit(leaf); } };
  syncShadowCasterPolicy(subject, root.userData.lod?.level, { allowCast: true });
  return leaves;
}

function hardwareRoot(root) {
  const language = root.userData.visualLanguage;
  return language === 'armored-proximity-mine' || language === 'radial-impulse-emitter'
    || language === 'route-nav-buoy';
}

function bodyProfile(root, type) {
  return { root, type, category: categoryOf(type), pickup: type === 'pickup', hardware: hardwareRoot(root) };
}

// Exact, borrowed resources. Even equal program keys can have different
// paint, scorch, lamp and shader uniforms. Never merge by defId or program.
function classify(row) {
  const { leaf, actor } = row;
  const { geometry, material, userData: data } = leaf;
  row.mesh = leaf.isMesh;
  row.mask = leaf.layers.mask;
  row.geometry = geometry;
  row.material = material;
  row.version = material?.version;
  row.cast = leaf.castShadow;
  row.receive = leaf.receiveShadow;
  row.order = leaf.renderOrder;
  row.before = leaf.onBeforeRender;
  row.after = leaf.onAfterRender;
  row.pulse = null;
  row.source = null;
  row.direct = false;
  if (row.blocked || actor.root.userData.previewMaterialsPrepared || !leaf.isMesh || !geometry?.isBufferGeometry || !material
      || leaf.isInstancedMesh || leaf.isBatchedMesh
      || leaf.isSkinnedMesh || leaf.morphTargetInfluences || leaf.morphTargetDictionary || hasMorphAttributes(geometry)
      || leaf.customDepthMaterial || leaf.customDistanceMaterial
      || data.spacefaceInstanceProxy || data.spacefaceRenderPackagePooled || data.spacefaceStaticBatchProxy
      || data.vfxOwner || data.blink || data.thrusterMaterial || data.shieldBubble
      || (actor.category === 'hull' && isHullDirectNode(leaf, actor.root,
        row.motionGroup !== undefined ? row.motionGroup : hullMotionGroup(leaf, null)))
      || leaf.onAfterRender !== native.onAfterRender || leaf.onBeforeShadow !== native.onBeforeShadow
      || leaf.onAfterShadow !== native.onAfterShadow) return 'unique';

  const grouped = Array.isArray(material);
  const direct = grouped ? material[actor.hardware ? 2 : 1] : material;
  if (!direct || direct.isShaderMaterial || direct.isRawShaderMaterial) return 'unique';
  if (direct.transparent || direct.transmission > 0) {
    row.source = direct;
    row.direct = true;
    return 'glass';
  }
  if (actor.hardware) {
    if (leaf.parent !== actor.root || leaf.children.length || data.spacefaceTags?.damageRole
        || !direct.userData?.spacefaceSharedMaterialRole
        || (grouped && (actor.root.userData.kind !== 'vectormine' || material.length !== 3
          || material[0] !== material[1]))) return 'unique';
  } else if (grouped && !(actor.root.userData.pickupVisual === 'swarm_drop' && direct.pickupPulseSource)) {
    return 'unique';
  }
  row.pulse = direct.pickupPulseSource || null;
  if (row.pulse) {
    if (!leaf.samplePickupPulse) return 'unique';
    row.samplePulse = leaf.samplePickupPulse;
  } else if (leaf.onBeforeRender !== native.onBeforeRender) return 'unique';
  // Retain the actual finish (including Forge metadata and hooks) before resolving a shared carrier.
  row.source = row.pulse || direct;
  return row.moving ? 'moving' : 'rigid';
}

// Three permits direct assignment (LOD geometry swaps, private damage paint,
// vector mine arming groups). Test these while admitting a row, never in a
// second validation walk. Hierarchy edits invalidate the whole fitting by event.
function bindingChanged(row, geometry = row.geometry) {
  const leaf = row.leaf;
  const loan = row.loan;
  if (row.mesh !== leaf.isMesh || leaf.geometry !== geometry
      || (leaf.material !== (row.privateFinish || row.material)
        && (row.range || !isDirectHullFlash(leaf.material, row.material)))
      // A borrowed data property has exactly one writer below. Custom
      // getters can change independently, so those still need a live read.
      || (loan && (loan.external || leaf.layers !== loan.layers))
      || (!loan?.observedMask && leaf.layers.mask !== (loan?.writtenMask ?? row.mask))
      || leaf.castShadow !== row.cast || leaf.receiveShadow !== row.receive || leaf.renderOrder !== row.order
      || leaf.onBeforeRender !== row.before || leaf.onAfterRender !== row.after) return true;
  if (!row.driven) {
    const shared = row.resources;
    if (!shared) return false;
    for (const paint of shared.paints) {
      if (paint.material.version !== paint.version) return true;
    }
    for (const shape of shared.shapes) {
      const range = shape.drawRange;
      if (range.start !== 0 || range.count !== Infinity) return true;
    }
    return false;
  }
  if (row.material?.version !== row.version) return true;
  if (row.range) {
    const range = geometry.drawRange;
    if (range.start !== row.rangeStart || range.count !== row.rangeCount) return true;
  }
  if (Array.isArray(leaf.material) && row.range) {
    if (leaf.material.length !== row.range.material.length) return true;
    for (let i = 0; i < leaf.material.length; i++) {
      const m = leaf.material[i];
      if ((m.pickupPulseSource || m) !== row.range.material[i]) return true;
    }
  }
  return false;
}

function isWarmDropRow(row) {
  return row.range?.warmDrop === true && !bindingChanged(row);
}

function drawable(row, body) {
  const { leaf, actor } = row;
  // Damage is expressed in this plate's neutral frame. Return it to its
  // already prepared private draw on the first marked frame, until repaired.
  if (row.breachTier?.value > 0) return false;
  const adopted = row.loan && row.adopt;
  if (!(row.mask & 1) || (actor.chip && row.mask !== 1)
      || (adopted ? leaf.visible !== row.loan.writtenVisible || leaf.userData.asteroidInstanceAdopted !== true
        || leaf.userData.poolLeafVisible === false : !leaf.visible)
      || !row.source.visible || row.source.transparent || row.source.transmission > 0
      || leaf.userData.spacefaceInstanceProxy || (!adopted && leaf.userData.asteroidInstanceAdopted)
      || leaf.userData.pipelinesPending || leaf.userData.geometryPending) return false;
  // A hidden branch needs no pose, pulse or winding test. On re-entry the
  // new seat forces a fresh matrix and finish even if the actor stood still.
  const { parents, state } = body;
  if (row.node !== 0 && (row.ordered || (state[parents[row.node]] & BODY_HIDDEN))) return false;
  // The flight matrix walk defers invisible leaves, including those hidden
  // by a carrier. Sample any turn first and finish only the deferred leaf.
  // Its parent already has the current world pose.
  if (row.pulse) row.pulseIntensity = row.samplePulse();
  if (adopted && leaf.matrixWorldNeedsUpdate) leaf.updateMatrixWorld();
  // Three chooses the winding once per draw. Mirrored or singular pieces
  // retain their own draw, including the frame a fracture changes parent.
  row.poseChanged = crowdPoseChanged(row);
  return !row.poseChanged || leaf.matrixWorld.determinant() > 0;
}

const absent = Symbol('absent');

// Only a handoff needs a clone. Neither the source nor the lease is writable.
function directFinish(row) {
  const { leaf, source } = row;
  if (row.breachTier || row.privateFinish || !row.surface || row.actor.category !== 'hull' || leaf.material !== source) return;
  leaf.material = row.privateFinish = cloneSurfaceSource(source);
  // Foundry skips transient finishes during its next tint walk. Reserve
  // boolean true for hullHitFlash, whose swapOut owns only actual hits.
  if (retainedFoundryBodyLightOwnerKey(source.onBeforeCompile) !== undefined) {
    row.privateFinish.userData.sfHitFlashClone = 'handoff';
  }
  row.original = source;
  row.source = row.privateFinish;
}

// A direct hit lasts one pass. End it before the next sync, refit or release.
function endDirectHit(row) {
  if (!row.directHit) return;
  if (row.directHit === row.privateFinish) {
    row.privateFinish.emissive.copy(row.savedLight);
    row.privateFinish.emissiveIntensity = row.savedGain;
  } else if (row.leaf.material === row.directHit) {
    row.leaf.material = row.source;
  }
  row.directHit = null;
}

// Drivers can repaint a direct leaf. Keep such a finish local through a
// refit, but return unchanged loans as soon as the carrier can draw again.
function clearDirectFinish(row, keepEdits = false) {
  const m = row.privateFinish, base = row.original;
  if (!m) return;
  endDirectHit(row);
  if (row.leaf.material === m) {
    if (keepEdits && (!m.color.equals(base.color) || !m.emissive.equals(base.emissive)
        || m.emissiveIntensity !== base.emissiveIntensity || m.roughness !== base.roughness
        || m.metalness !== base.metalness || m.envMapIntensity !== base.envMapIntensity
        || m.userData.spacefaceLampChannel !== base.userData.spacefaceLampChannel
        || m.userData.spacefaceHullWear?.strength !== base.userData.spacefaceHullWear?.strength
        || m.userData.spacefaceHullLayout?.strength !== base.userData.spacefaceHullLayout?.strength
        || m.userData.spacefaceHullLayout?.accent !== base.userData.spacefaceHullLayout?.accent
        || m.userData.spacefaceHullLayout?.kind !== base.userData.spacefaceHullLayout?.kind)) return;
    row.leaf.material = row.source = base;
  }
  row.privateFinish.dispose();
  row.privateFinish = row.original = null;
}

// Only the written prefix owns its sources. The loan is also the admission
// bit, so a second unseat cannot hand the sources back twice.
function transitionSlot(row, admitted) {
  const { leaf, loan } = row;
  if (admitted === !!loan) return;
  const data = leaf.userData;
  if (admitted) {
    const layers = leaf.layers;
    const state = row.loan = { layers, observedMask: false, mask: layers.mask, visible: leaf.visible };
    if (row.adopt) {
      state.adoption = Object.hasOwn(data, 'asteroidInstanceAdopted') ? data.asteroidInstanceAdopted : absent;
      state.logical = Object.hasOwn(data, 'poolLeafVisible') ? data.poolLeafVisible : absent;
      data.asteroidInstanceAdopted = true;
      data.poolLeafVisible = state.visible;
      leaf.visible = state.writtenVisible = false;
    } else {
      // A second mask = 0 is an external hide too. Observe assignments only
      // for the lifetime of the loan, preserving instrumented Layers setters.
      const descriptor = Object.getOwnPropertyDescriptor(layers, 'mask');
      layers.mask = state.writtenMask = 0;
      if (descriptor?.configurable && (descriptor.writable || descriptor.set)) {
        state.descriptor = descriptor;
        let hidden = false, changed = false;
        state.setMask = function (value) {
          const current = descriptor.get ? descriptor.get.call(this) : descriptor.value;
          // A resident cover draw lights layer zero for one submission and
          // writes the loan's zero back. Only a lasting change or a fresh
          // zero over the loan's own zero belongs to another owner.
          if (value !== state.writtenMask) changed = true;
          else {
            if (current === state.writtenMask) hidden = true;
            changed = false;
          }
          state.external = hidden || changed;
          if (descriptor.set) descriptor.set.call(this, value);
          else descriptor.value = value;
          row.actor.body?.setDirect(row.node, this.mask !== 0);
        };
        if (!descriptor.set) descriptor.value = state.writtenMask;
        Object.defineProperty(layers, 'mask', {
          configurable: true, enumerable: descriptor.enumerable,
          get: descriptor.get || (() => descriptor.value), set: state.setMask,
        });
        state.observedMask = descriptor.writable === true;
        if (layers.mask === 0) row.actor.body?.setDirect(row.node, false);
      }
    }
    return;
  }

  row.loan = null;
  row.revision = -1;
  if (!row.adopt) {
    // Return the original loan even if a driver replaced the Layers object.
    const layers = loan.layers;
    if (loan.descriptor) {
      row.actor.body?.setDirect(row.node, true);
      if (Object.getOwnPropertyDescriptor(layers, 'mask')?.set !== loan.setMask) return;
      Object.defineProperty(layers, 'mask', loan.descriptor);
    }
    if (!loan.external && layers.mask === loan.writtenMask) layers.mask = loan.mask;
    return;
  }
  // HLOD writes logical visibility in either direction while picking sees
  // the adopted leaf. Consume that value before returning the borrowed keys.
  const visible = data.poolLeafVisible ?? loan.visible;
  if (leaf.visible === loan.writtenVisible && leaf.visible !== visible) leaf.visible = visible;
  if (data.asteroidInstanceAdopted === true) {
    if (loan.adoption === absent) delete data.asteroidInstanceAdopted;
    else data.asteroidInstanceAdopted = loan.adoption;
  }
  if (loan.logical === absent) delete data.poolLeafVisible;
  else data.poolLeafVisible = loan.logical;
}

// Keep dense carrier slots stable across changes to traversal order. When
// a part leaves, only the former tail needs a new matrix and finish seat.
function unseat(row, releasing = false) {
  if (row.index < 0) return;
  if (row.loan) {
    transitionSlot(row, false);
    if (!releasing) directFinish(row);
  }
  const rows = row.range.rows;
  const last = rows.pop();
  if (last !== row) {
    rows[row.index] = last;
    last.index = row.index;
    last.revision = -1;
  }
  row.index = -1;
}

export function createCrowdDraw(scene, { onMeshCreated, byteCeiling = GOVERNOR_RESIDENCY_BYTE_CEILING } = {}) {
  const budget = { used: 0, limit: byteCeiling };
  const cohorts = new Set();
  scenes.add(scene);
  const actors = new Map();
  const byLeaf = new WeakMap();
  const byId = new Map();
  const ranges = new Map();
  const surfaceLease = createSurfaceMaterialLease();
  registerSurfaceMaterialLease(scene, surfaceLease);
  const active = [];
  const visibleActors = new Set();
  // A shelved wreck can still have an authored scene body. Its ledger owns
  // the life, while the pose journal (and therefore the view list) omits it.
  const farWrecks = new Set();
  const wreckClip = new THREE.Matrix4(), wreckView = new THREE.Frustum();
  let wreckViewFrame = -1;
  const directHits = [];
  const flashingRows = new Set();
  const buckets = new Array(partCount).fill(null);
  const stats = { chips: 0, instances: 0, drawCalls: 0, skipped: 0, capacity: 0 };
  let disposed = false;
  let frame = 0;

  function resolve(row, fitting = null, demand = null) {
    if (!row.source || row.direct) return;
    const { leaf, source, geometry, material, actor, cast, receive, order, pulse } = row;
    const grouped = Array.isArray(material);
    const finish = grouped ? material.map(m => (m.pickupPulseSource || m).id).join(',') : source.id;
    const chip = row.chipIndex >= 0;
    const key = fitting ? fitting.key : geometry.id + ':' + row.mask + ':' + finish + ':' + (+cast) + (+receive) + ':' + order + ':' + (+!!pulse) + ':' + row.chipIndex;
    let range = ranges.get(key);
    if (!range) {
      const name = leaf.name || actor.root.userData.pickupShape || actor.type;
      const label = chip ? 'SF_CreditChipInstances_' + name
        : (actor.pickup || actor.hardware ? 'SF_PickupInstances_' : 'SF_Crowd_') + name;
      if (chip && leaf.matrixAutoUpdate) leaf.updateMatrix();
      range = createCrowdRange(scene, geometry, grouped ? material.map(m => m.pickupPulseSource || m) : source, label, {
        cast, receive, order, pulse, chip, mask: row.mask, pickup: actor.pickup, onMeshCreated,
        budget: actor.category === 'hull' ? budget : null,
        surfaces: fitting?.geometries, carrier: fitting?.carrier, lease: surfaceLease, category: actor.category,
        localMatrix: chip ? leaf.matrix.clone() : null,
      });
      range.key = key;
      ranges.set(key, range);
    }
    range.lastUse = frame;
    if (demand) {
      demand.set(range, (demand.get(range) || 0) + actor.count);
      return;
    }
    row.range = range;
    if (row.driven) {
      row.rangeStart = geometry.drawRange.start;
      row.rangeCount = geometry.drawRange.count;
    }
    if (fitting) {
      row.surface = true;
      row.cullBySource = actor.category === 'hull' && !actor.player && !cast && !fitting.carrier.batched;
      row.flashingRows = flashingRows;
    }
    range.refs++;
    // The warm layout owns ghost poses. A later private finish is an
    // ordinary live row and cannot redirect the entire sweep.
    if (chip) buckets[row.chipIndex] ||= range;
  }

  // A damaged carriage still uses the same layout, paint and shadow policy.
  // Move only its seat. Keep the live flash and let ordinary range admission
  // choose between an instanced and a direct draw for the new index prefix.
  function switchCarriage(row) {
    const spec = row.carriage;
    const geometry = row.leaf.geometry;
    if (!spec || geometry === row.geometry || spec.views !== row.leaf.sfAttackCarriageViews
        || !spec.views.includes(geometry) || bindingChanged(row, geometry)) return false;
    const previous = row.range;
    unseat(row, true);
    row.geometry = geometry;
    resolve(row, { key: spec.prefix + geometry.id, carrier: spec.carrier, geometries: [geometry] });
    previous.refs--;
    return true;
  }

  // A failed rebind leaves the resident actor's own table in place.
  function dropTable(actor) {
    if (actor.body && actor.root.sfBody === actor.body) releaseBodyTable(actor.root);
    actor.body = null;
  }

  function forget(actor, refit = false) {
    if (!refit) {
      if (actor.ledgerWreck) farWrecks.delete(actor);
      detachHullFlash(actor.root);
    }
    dropTable(actor);
    visibleActors.delete(actor);
    actor.root.removeEventListener('removed', actor.invalidate);
    for (const node of actor.groups) {
      node.removeEventListener('childadded', actor.invalidate);
      node.removeEventListener('childremoved', actor.invalidate);
    }
    for (const row of actor.rows) {
      endDirectHit(row);
      if (row.flash) flashingRows.delete(row);
      unseat(row, true);
      clearDirectFinish(row, refit);
      if (row.privateFinish) {
        (actor.edits ??= new Map()).set(row.leaf, row);
      }
      if (row.range) row.range.refs--;
      if (byLeaf.get(row.leaf) === row) {
        if (row.surface) bindSurfaceRow(row.leaf, null);
        byLeaf.delete(row.leaf);
      }
    }
    if (!refit && actor.edits?.size) {
      for (const row of actor.edits.values()) clearDirectFinish(row);
      actor.edits.clear();
    }
    actor.rows.length = actor.groups.length = 0;
  }

  // Preparation reads the same complete fitting without binding a ghost
  // occupant, installing listeners or overwriting a live hit-flash owner.
  function compile(actor, demand = null, replacing = null) {
    const { root } = actor;
    // Hardware streams have no finish attribute and classify the private
    // hit material itself. Surface fittings must classify the clean source.
    const hit = !replacing && !demand && !actor.hardware && !actor.pickup && detachHullFlash(root, true);
    if (!demand) {
      forget(actor, true);
      root.addEventListener('removed', actor.invalidate);
    }
    // Geology has its own keyed instance pool. Keep its body table for
    // matrix propagation and direct draws, without fitting or validating
    // every rock detail a second time in the hull/pickup pass.
    const geology = actor.type === 'asteroid' && !actor.hardware;
    const fittings = new Map();
    const resolveSurface = geology ? null : createSurfaceResolver();
    const hull = actor.category === 'hull';
    const motionAncestors = !demand && hull ? new Set() : null;
    const parents = [];
    const visit = (node, moving, blocked, motionGroupId, hidden, animated = false, parent = 0, ordered = false) => {
      const nodeHidden = hidden || (node !== root && !node.visible);
      const at = actor.groups?.length;
      // A formerly bare mesh can itself become a socket parent.
      if (!demand) {
        actor.groups.push(node);
        parents.push(parent);
        node.addEventListener('childadded', actor.invalidate);
        node.addEventListener('childremoved', actor.invalidate);
      }
      const data = node.userData || {};
      const tags = data.spacefaceTags;
      const groupId = hull ? hullMotionGroup(node, motionGroupId) : null;
      // The motion bank binds a MOTION_* pivot under the controller's
      // root. Only the pivot and its ancestors can acquire a writer for
      // it. Its fitted leaves (including every parked LOD) inherit that
      // pivot, without each needing a controller poll every frame.
      if (motionAncestors && (node.name?.startsWith(MOTION_NODE_PREFIX) || data.authoredMotionControllers)) {
        for (let current = node; current && !motionAncestors.has(current); current = current.parent) {
          motionAncestors.add(current);
          if (current === root) break;
        }
      }
      const nodeBlocked = blocked || (hull && isHullDirectNode(node, root, groupId));
      animated ||= !!(groupId || data.animated || tags?.animated || tags?.motionGroup
        || data.isTurret || data.fan === true || tags?.fan || tags?.turret || tags?.drive === 'fan');
      moving ||= node !== root && (node.matrixAutoUpdate || data.animated || tags?.motionGroup);
      if ((!geology || node.samplePickupPulse) && (node.isMesh || data.spacefaceInstanceProxy)) {
        const chipIndex = actor.chip ? CREDIT_CHIP_PART_NAMES.indexOf(node.name) : -1;
        // Keep one layout through classification, seating, an impact
        // and a return to private paint. A whole fitting visits these
        // same fields on mixed hull, glass and hardware rows every frame.
        const row = { actor, leaf: node, node: at, ordered, moving, range: null, chipIndex, motionGroup: groupId,
          hidden: nodeHidden,
          blocked: nodeBlocked || (hull && hasConflictingMotionWriters(root, node, groupId)),
          index: -1, revision: -1, loan: null, driven: true, poseChanged: true,
          mesh: false, mask: 0, geometry: null, material: null, version: undefined,
          cast: false, receive: false, order: 0, before: null, after: null, direct: false, kind: '',
          pulse: null, samplePulse: null, pulseIntensity: 0, source: null, surface: false, part: -1, carriage: null,
          rangeStart: 0, rangeCount: Infinity, resources: null, cullBySource: false,
          breachTier: null, privateFinish: null, original: null, flash: null, flashingRows: null,
          directHit: null, savedLight: null, savedGain: 0, lampChannel: null, lampKey: null, lampPhase: null,
          adopt: (actor.pickup || actor.hardware) && node !== root && !node.children.length };
        row.kind = classify(row);
        const previous = !demand && actor.edits?.get(node);
        if (previous) {
          row.original = row.material = previous.original;
          row.version = row.material.version;
          row.privateFinish = previous.privateFinish;
          actor.edits.delete(node);
        }
        const policy = actor.shadows?.get(node);
        if (policy) {
          row.cast = actor.allowCast && policy.castShadow;
          row.receive = policy.receiveShadow;
        }
        if ((demand || replacing) && row.mask === 0) {
          const seat = byLeaf.get(node);
          if (seat?.loan && !seat.loan.external) row.mask = seat.loan.mask;
        }
        if (usesDirectStream(row)) {
          if (!demand || !nodeHidden) resolve(row, null, demand);
        } else {
          const surface = fittingSurface(row, resolveSurface);
          if (!surface || surface.direct) {
            row.direct = true;
          } else {
            const key = fittingKey(row, surface);
            let fitting = fittings.get(key);
            if (!fitting) {
              fitting = { key, surface, geometries: [], rows: [] };
              fittings.set(key, fitting);
            }
            row.part = fitting.geometries.indexOf(row.geometry);
            // Only scalar surface finishes reach here. Check each distinct
            // stable resource once, even in a multi-geometry fitting.
            row.driven = !!(moving || animated || node.children.length || node.sfAttackCarriageViews);
            if (!row.driven && !demand) {
              if (!fitting.resources) {
                row.resources = fitting.resources = { paints: [], shapes: [] };
                fitting.paints = new Set();
                fitting.shapes = new Set();
              }
              if (!fitting.paints.has(row.material)) {
                fitting.paints.add(row.material);
                fitting.resources.paints.push(row);
              }
              if (!fitting.shapes.has(row.geometry)) {
                fitting.shapes.add(row.geometry);
                fitting.resources.shapes.push(row.geometry);
              }
            }
            if (row.part < 0) row.part = fitting.geometries.push(row.geometry) - 1;
            fitting.rows.push(row);
          }
        }
        if (!demand) actor.rows.push(row);
      }
      for (const child of node.children) {
        const childBlocked = nodeBlocked || (hull && (data.fan === child || data.turretHead === child));
        visit(child, moving, childBlocked, groupId, nodeHidden, animated || data.fan === child || data.turretHead === child,
          at, ordered || (node !== root && node.isGroup && node.renderOrder !== 0));
      }
    };
    try {
      visit(root, false, false, null, false);
      if (motionAncestors) {
        actor.motionAncestors = motionAncestors.size ? [...motionAncestors] : null;
        actor.motionWriters = actor.motionAncestors ? countMotionWriters(actor.motionAncestors) : 0;
      }
      for (const fitting of fittings.values()) {
        if (demand && fitting.rows.every(row => row.hidden)) continue;
        fitting.carrier = surfaceCarrier(fitting.surface, fitting.geometries.length > 1);
        // A multi-part fitting keys all its shapes together. Moving one of
        // those shapes independently would change its siblings' binding.
        if (!demand && hull && fitting.rows.length === 1) {
          const row = fitting.rows[0], views = row.leaf.sfAttackCarriageViews;
          if (views?.includes(row.geometry)) {
            row.carriage = { views, prefix: fitting.key + ':', carrier: fitting.carrier };
          }
        }
        fitting.key += ':' + fitting.geometries.map(g => g.id).join(',');
        for (const row of fitting.rows) {
          if (!demand || !row.hidden) resolve(row, fitting, demand);
        }
      }
    } catch (error) {
      // A compile that fails halfway has already installed its hierarchy
      // listeners and range refs. A bound actor retries from dirty on the
      // next sync; an orphaned one (bind) is simply gone. Either way the
      // partial fitting must not stay subscribed or hold its ranges.
      if (!demand) {
        forget(actor, !!replacing);
        actor.dirty = true;
      }
      throw error;
    }
    if (actor.edits?.size) {
      for (const row of actor.edits.values()) clearDirectFinish(row);
      actor.edits.clear();
    }
    // Publish leaf bindings only after every range resolved. A failed
    // generation change must leave the resident graph and its loans intact.
    if (replacing) release(root);
    if (!demand) for (const row of actor.rows) {
      byLeaf.set(row.leaf, row);
      if (row.surface) bindSurfaceRow(row.leaf, row);
    }
    if (hit) rebindHullFlash(root, hit);
    if (!demand) actor.body = root.sfBody = createBodyTable(actor.groups, parents);
    actor.dirty = false;
  }

  // One pin per actual range, independent of the number of sockets and
  // occupants using it. The next window takes its pins before the old one
  // retires. Actors already handed off keep their own references.
  // `ready` resolves true once the carriers it got are held, or false when
  // the ticket is released, its owner goes stale, the budget runs out or every
  // carrier is refused. `required`, `drawable` and `refused` say what it got;
  // the rest are built and wait for their shadow pass. A pin blocks live growth, so a refused carrier, or a whole
  // reservation that cannot finish in time, gives its pins and CPU sources
  // back and the ordinary reserve takes over.
  function prepareHulls(entries, {
    foundry, isActive = () => true, yieldToMain, world, run, budgetMs = HULL_RESERVE_BUDGET_MS,
  } = {}) {
    const demand = new Map();
    const ticket = { release, ready: null, required: 0, drawable: 0, refused: 0 };
    if (!disposed) cohorts.add(ticket);
    const current = () => cohorts.has(ticket) && isActive();
    let releaseCpu = null;
    let settle = null;
    function release() {
      settle?.(false);
      releaseCpu?.();
      releaseCpu = null;
      if (!cohorts.delete(ticket)) return;
      for (const range of demand.keys()) unpin(range);
      demand.clear();
    }
    function unpin(range) {
      if (--range.pins || range.refs || range.active || range.warmDrop || buckets.includes(range)) return;
      range.dispose();
      ranges.delete(range.key);
    }
    async function prepare() {
      const geometries = new Set();
      const work = [];
      try {
        // Snapshot the live cast once per admission, never per frame. Include
        // carried hulls, the fitted player and traffic from a save without cloning.
        const cast = new Map();
        for (const entry of entries) {
          const prior = cast.get(entry.root);
          if (!prior) cast.set(entry.root, { ...entry });
          else prior.count = (prior.count ?? 1) + (entry.count ?? 1);
        }
        if (world) for (const actor of actors.values()) {
          if (actor.category === 'hull' && actor.world === world && actor.serial === world.enterSerial
              && actor.run === run && !cast.has(actor.root)) {
            cast.set(actor.root, { root: actor.root, type: actor.type, player: actor.player === true });
          }
        }
        for (const { root, type = 'ship', count = 1, allowCast, player } of cast.values()) {
          if (!current()) return;
          if (!root || categoryOf(type) !== 'hull' || !(count > 0)) continue;
          const untint = foundry?.tintExemplars?.([root]);
          try {
            const actor = { ...bodyProfile(root, type), count };
            const rows = new Map();
            const mounted = actors.get(root);
            const isPlayer = player === true || mounted?.player === true;
            // Stage the exact shadow variant(s) the live policy can select:
            // explicit callers and mounted player hulls keep their exact band;
            // detached forecasts and mounted traffic hulls stage both bands so
            // crossing the shadow box never drops out of its carrier.
            if (typeof allowCast === 'boolean') {
              actor.shadows = hullShadowBands(root);
              actor.allowCast = allowCast;
              compile(actor, rows);
            } else if (world && type === 'ship' && !mounted) {
              actor.shadows = hullShadowBands(root);
              actor.allowCast = true;
              compile(actor, rows);
              const far = new Map();
              actor.allowCast = false;
              compile(actor, far);
              // The same part cannot occupy both bands at once.
              for (const [range, n] of far) rows.set(range, Math.max(rows.get(range) || 0, n));
            } else {
              compile(actor, rows);
              if (world && type === 'ship' && mounted && !isPlayer
                  && (shadowCasterBand(root) !== null || hasShadowFlags(root))) {
                actor.shadows = hullShadowBands(root);
                for (const castBand of [true, false]) {
                  const band = new Map();
                  actor.allowCast = castBand;
                  compile(actor, band);
                  for (const [range, n] of band) rows.set(range, Math.max(rows.get(range) || 0, n));
                }
              }
            }
            for (const [range, n] of rows) {
              if (!demand.has(range)) range.pins++;
              demand.set(range, (demand.get(range) || 0) + n);
            }
          } finally { untint?.(); }
          if (yieldToMain) await yieldToMain();
        }
        if (!current()) return;
        // Stage compatible hull surfaces, including count-one fittings on unique
        // player and traffic hulls, so live submission reuses the admitted carrier.
        for (const [range, count] of demand) {
          if (count >= 1) range.collectSources(count, geometries);
        }
        releaseCpu = retainPackageGeometryCpu(geometries);
        const detached = [...geometries].filter(isPackageGeometryDetached);
        if (detached.length) {
          const receipt = await rehydrateDetachedGeometries(detached, { yieldToMain });
          if (!current()) return;
          assertPackageGeometryRefillReady(detached, receipt);
        }
        for (const [range, count] of demand) {
          if (!current()) return;
          if (count < 1) continue;
          const admission = range.prepare(count);
          if (admission) work.push(Promise.resolve(admission).catch(() => null));
          if (yieldToMain) await yieldToMain();
        }
        await Promise.all(work);
        if (!current()) return;
        for (const [range, count] of demand) {
          if (count < 1) continue;
          ticket.required++;
          if (range.active ? range.holds(count) : range.reserve(count) >= count) ticket.drawable++;
          else if (!range.staged(count)) {
            ticket.refused++;
            demand.delete(range);
            unpin(range);
          }
        }
      } finally {
        releaseCpu?.();
        releaseCpu = null;
        if (!current()) release();
      }
    }
    ticket.ready = new Promise(resolve => {
      const end = nowMs() + Math.max(0, budgetMs);
      let timer = null;
      settle = (reserved) => {
        settle = null;
        clearTimeout(timer);
        resolve(reserved);
      };
      // Poll in short slices so a cancel ends the wait without a callback.
      const watch = () => {
        const left = end - nowMs();
        if (left <= 0 || !current()) release();
        else timer = setTimeout(watch, Math.min(250, left));
      };
      timer = setTimeout(watch, Math.min(250, Math.max(0, budgetMs)));
      prepare().then(() => {
        if (current()) settle?.(ticket.refused < ticket.required || !ticket.required);
        else release();
      }, (error) => {
        ticket.error = error;
        release();
      });
    });
    return ticket;
  }

  function release(root, id) {
    const actor = actors.get(root);
    if (!actor || (id != null && id !== actor.id)) return;
    if (byId.get(actor.id) === actor) byId.delete(actor.id);
    actors.delete(root);
    forget(actor);
  }

  function bind(root, world, id, generation, type, run, options = null) {
    if (disposed) return;
    const player = options?.player === true;
    const ledgerWreck = type === 'wreck' && generation == null ? world?.farActors?.byId?.get(id) : undefined;
    const old = actors.get(root);
    if (old && old.id === id && old.generation === generation && old.world === world
        && old.run === run && old.serial === world?.enterSerial && old.type === type
        && old.player === player && old.ledgerWreck === ledgerWreck) return old;
    const previous = byId.get(id);
    const actor = {
      ...bodyProfile(root, type), world, run, id, generation, player, ledgerWreck,
      serial: world?.enterSerial, rows: [], groups: [],
      chip: root.userData.pickupVisual === 'credit_chip',
      invalidate: () => {
        if (actor.dirty) return;
        // Fractures can reparent a leaf into another actor before the next
        // sync. Return its original layer before the new owner sees it.
        actor.dirty = true;
        dropTable(actor);
        for (const row of actor.rows) unseat(row);
      },
    };
    compile(actor, null, old);
    if (previous && previous !== old) release(previous.root);
    actors.set(root, actor);
    if (id != null) byId.set(id, actor);
    if (ledgerWreck?.farResident) farWrecks.add(actor);
    return actor;
  }

  function warm(root) {
    if (disposed || !root?.userData) return false;
    // The generic commodity gem shares a shader with scrap, but neither its
    // geometry nor its finish. Reserve the actual bodies that a kill can drop.
    const visual = root.userData.pickupVisual;
    const chip = visual === 'credit_chip';
    if (!chip && (!root.userData.gem || (visual !== 'scrap' && visual !== 'swarm_drop'))) return false;
    const leaves = chip ? creditChipPartLeaves(root) : null;
    if (chip && !leaves) return false;
    const actor = { root, pickup: true, type: 'pickup', category: 'pickup' };
    const warmLeaf = leaf => {
      if (!leaf.isMesh) return;
      const direct = Array.isArray(leaf.material) ? leaf.material[1] : leaf.material;
      if (!chip && !direct?.pickupPulseSource) return;
      const row = { leaf, actor, chipIndex: chip ? leaves.indexOf(leaf) : -1 };
      row.kind = classify(row);
      resolve(row);
      if (!row.range) return;
      row.range.refs--;
      row.range.warmDrop = true;
      row.range.reserve(1);
    };
    if (chip) leaves.forEach(warmLeaf);
    else root.userData.gem.traverse(warmLeaf);
    return true;
  }

  function activate(range) {
    if (!range.active) {
      range.active = true;
      active.push(range);
    }
    range.lastUse = frame;
  }

  function currentBody(actor) {
    // A parked body, a new fitting and a sync outside a picture need a
    // fresh table. The main matrix pass already solved other moving bodies.
    const body = actor.root.sfBody;
    if (bodyPass.scene !== scene || body.serial !== bodyPass.serial) updateBodyTable(body, false);
    return body;
  }

  // Active and shelved fragments share carriers. One visible piece would
  // submit the whole field, including nearby off-screen contacts. Multi-draw
  // already tests individual pieces. Leave rejected leaves on their original
  // mesh so shadow and alternate camera passes can still see them.
  function inWreckView(row, camera) {
    if (!row.leaf.frustumCulled || row.range.mesh?.perObjectFrustumCulled) return true;
    if (wreckViewFrame !== frame) {
      wreckView.setFromProjectionMatrix(wreckClip.multiplyMatrices(camera.projectionMatrix,
        camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
      wreckViewFrame = frame;
    }
    return wreckView.intersectsObject(row.leaf);
  }

  function selectActor(actor, checked, contactOnly, wreckCamera = null) {
    if (actor.motionAncestors && countMotionWriters(actor.motionAncestors) !== actor.motionWriters) {
      actor.dirty = true;
    }
    let rebound = actor.dirty;
    if (rebound) compile(actor);
    let body = currentBody(actor);
    if (!actor.rows.length) return;
    for (let i = 0; i < actor.rows.length; ++i) {
      const row = actor.rows[i];
      // A still-hidden tier with no carrier seat cannot draw. Validate
      // its bindings on re-entry. Shared resource witnesses still cover
      // their visible siblings, and flash and handoff owners stay live.
      if ((body.state[row.node] & BODY_HIDDEN) && row.index < 0
          && !row.resources && !row.flash && !row.privateFinish) continue;
      if (!checked && bindingChanged(row) && !switchCarriage(row)) {
        // One rebuild per actor per present. If a driver invalidates the
        // replacement too, leave the original graph live until it settles.
        if (rebound) {
          actor.invalidate();
          return;
        }
        compile(actor);
        body = currentBody(actor);
        rebound = true;
        i = -1;
        continue;
      }
      if (!row.range) continue;
      // A contact outside the real camera still owns a drawable. Its
      // original mesh has exact per-leaf frustum culling, unlike the
      // all-or-nothing InstancedMesh. Leave shadow casters and multi-draw
      // (which already culls its parts) on their ordinary path.
      if ((contactOnly && row.cullBySource && row.leaf.frustumCulled) || !drawable(row, body)
          || (wreckCamera && !inWreckView(row, wreckCamera))) {
        unseat(row);
        if (row.flash) keepHitVisible(row);
      } else if (row.index < 0) {
        activate(row.range);
        row.index = row.range.rows.push(row) - 1;
      }
    }
    actor.frame = frame;
    visibleActors.add(actor);
  }

  // Only direct hits belong to a single pass. Instance seats and any
  // borrowed parts of a live collection sweep survive finish().
  function keepHitVisible(row) {
    if (!row.flash || row.leaf.material !== row.source || row.directHit) return;
    const m = row.privateFinish;
    if (m) {
      // DRAW-13 already lent this leaf a private finish. Preserve its
      // driver edits and add the contact once, only for the direct draw.
      const saved = row.savedLight ??= m.emissive.clone();
      saved.copy(m.emissive);
      row.savedGain = m.emissiveIntensity;
      m.emissive.setRGB(saved.r * row.savedGain + row.flash.r,
        saved.g * row.savedGain + row.flash.g, saved.b * row.savedGain + row.flash.b);
      m.emissiveIntensity = 1;
      row.directHit = m;
    } else {
      row.directHit = row.leaf.material = row.flash.privateFinish(row.source);
    }
    directHits.push(row);
  }

  function finish() {
    for (const row of directHits) endDirectHit(row);
    directHits.length = 0;
  }

  function end(releasing = false) {
    finish();
    for (const range of active) {
      if (range.spares) releaseChipGhostSpares(range);
      while (range.rows.length) unseat(range.rows[range.rows.length - 1], releasing);
      range.publish(0);
      range.active = false;
    }
    active.length = 0;
    visibleActors.clear();
    // The renderer can draw the original graph without a sync/finish pair.
    if (!releasing) for (const row of flashingRows) keepHitVisible(row);
  }

  function sync(roots, ghosts, origin, state = null) {
    finish();
    if (disposed) return stats;
    frame++;
    stats.instances = stats.chips = stats.drawCalls = stats.skipped = 0;
    const camera = state?.render?.camera;
    for (const record of roots) {
      const root = state ? record.mesh : record;
      if (!root?.visible || root.parent !== scene) continue;
      const data = root.userData;
      let actor = actors.get(root);
      const pending = state && (data.pipelinesPending || data.geometryPending);
      if (state) {
        if (!actor || record.viewCulled || record.entity?.alive === false || actor.id !== record.entity?.id
            || actor.world !== state.world || actor.serial !== state.world?.enterSerial || actor.run !== state.run
            || actor.generation !== (record.entity.occupantGeneration ?? null)
            || actor.id !== data.presentationEntityId || actor.generation !== data.presentationOccupantGeneration
            // A new direct mesh can be waiting while its exact instanced draw is
            // already admitted. Keep the direct hold intact. Each carrier still
            // needs its own successful admission and capacity through reserve().
            || (pending
              && !(actor.pickup && !actor.dirty && actor.rows.length && actor.rows.every(isWarmDropRow)))) continue;
      } else {
        actor ||= bind(root, null, null, null, hardwareRoot(root) ? data.kind : 'pickup', null);
        root.updateWorldMatrix(true, true);
      }
      selectActor(actor, pending, state && record.contactOnly,
        actor.category === 'wreck' && camera?.isCamera ? camera : null);
    }
    if (farWrecks.size && camera?.isCamera) {
      const { meshes } = state.render;
      const ledger = state.world?.farActors?.byId;
      for (const actor of farWrecks) {
        const { root, id, ledgerWreck: wreck } = actor;
        const data = root.userData;
        if (actor.frame === frame || !root.visible || root.parent !== scene || actor.world !== state.world
            || actor.serial !== state.world?.enterSerial || actor.run !== state.run || meshes?.get(id) !== root
            || data.presentationEntityId !== id || data.presentationOccupantGeneration != null
            || data.pipelinesPending || data.geometryPending || data.authoredAssetState !== 'authored'
            || !data.authoredVisualRoot?.startsWith('place_aftermath_')) continue;
        if (ledger?.get(id) !== wreck || !wreck.farResident || wreck.type !== 'wreck'
            || wreck.alive === false || state.entities?.has(id)) continue;
        selectActor(actor, false, false, camera);
      }
    }
    // The renderer supplies the current view, so a missing root is also a
    // visibility edge, even if the actor itself remains alive off screen.
    for (const actor of visibleActors) {
      if (actor.frame === frame) continue;
      for (const row of actor.rows) unseat(row);
      visibleActors.delete(actor);
    }

    // Ghost rows have no source to hand back to. Reserve those rows first
    // and keep using the resident chip carrier during a burst resize.
    const ghostCount = ghosts?.length || 0;
    let chipCapacity = Infinity;
    stats.chips = ghostCount;
    for (const range of buckets) {
      if (!range) { chipCapacity = 0; continue; }
      const count = range.rows.length + ghostCount;
      if (ghostCount) activate(range);
      if (count) range.lastUse = frame;
      if (count) chipCapacity = Math.min(chipCapacity, range.reserve(count));
    }
    if (chipCapacity !== Infinity) stats.capacity = chipCapacity;
    const flying = Math.min(ghostCount, chipCapacity);
    const liveSeats = chipCapacity - flying;
    // Reserve the tail before writing the live prefix. One Euler/quaternion
    // solve feeds all four chip parts, even when their prefix lengths differ.
    for (let g = 0; g < flying; g++) {
      const pose = composeGhostMatrix(ghosts[g], origin);
      for (const range of buckets) {
        const slot = Math.min(range.rows.length, liveSeats) + g;
        ghostPart.multiplyMatrices(pose, range.localMatrix);
        if (!packedPoseChanged(range.mesh, slot, ghostPart)) continue;
        range.mesh.setMatrixAt(slot, ghostPart);
        range.poses.mark(slot);
      }
    }
    let kept = 0;
    for (const range of active) {
      const rows = range.rows;
      const count = rows.length;
      const carrier = range.chip && buckets.includes(range);
      if (carrier && flying < ghostCount) {
        syncChipGhostSpares(scene, range, ghosts, flying, origin);
        stats.drawCalls += ghostCount - flying;
      } else if (range.spares) {
        releaseChipGhostSpares(range);
      }
      if (!count && !(carrier && ghostCount)) {
        range.publish(0);
        range.active = false;
        continue;
      }
      range.lastUse = frame;
      active[kept++] = range;
      const single = count === 1 && !range.warmDrop && !(rows[0].surface && (range.mesh || range.pending));
      const available = carrier ? liveSeats : single ? 0 : range.reserve(count);
      const written = Math.min(count, available);
      // The previous carrier can still be live while a burst grows past its
      // capacity. Only the unsubmitted rows need a private hit this pass.
      if (written < count) for (let i = written; i < count; i++) {
        if (rows[i].loan || !single) directFinish(rows[i]);
        transitionSlot(rows[i], false);
        if (rows[i].flash) keepHitVisible(rows[i]);
      }
      if (written <= 0 && !(carrier && flying)) {
        range.publish(0);
        continue;
      }
      const mesh = range.mesh;
      let cullable = mesh.isInstancedMesh && !carrier;
      for (let i = 0; i < written; i++) {
        const row = rows[i];
        if (!row.leaf.frustumCulled) cullable = false;
        if (!row.loan && row.privateFinish) clearDirectFinish(row, true);
        writeCrowdPart(mesh, i, row);
        transitionSlot(row, true);
      }
      const total = carrier ? written + flying : written;
      if (carrier) stats.chips = written + ghostCount;
      range.publish(total, cullable);
      stats.instances += total;
      stats.drawCalls += Array.isArray(range.material) ? range.geometry.groups.length : 1;
    }
    active.length = kept;
    // Only short-lived damage finishes and entirely retired fittings age out.
    // Disposal releases the carrier, never the original body resources.
    if ((frame & 63) === 0) for (const [key, range] of ranges) {
      if (range.refs || range.pins || range.warmDrop || frame - range.lastUse < 64 || buckets.includes(range)) continue;
      range.dispose();
      ranges.delete(key);
    }
    return stats;
  }

  function disposeCarriers() {
    for (const ticket of cohorts) ticket.release();
    for (const range of ranges.values()) {
      range.warmDrop = false;
      range.dispose();
    }
    // Device replacement: forget every cached entry (warm holds included)
    // without dropping live or pending owners. In-use entries are disposed
    // when their last owner releases, after its pending admission settles.
    surfaceLease.invalidate();
  }

  function reset() {
    end(true);
    for (const actor of actors.values()) forget(actor);
    actors.clear();
    byId.clear();
    disposeCarriers();
    ranges.clear();
    buckets.fill(null);
  }

  return { bind, release, sync, finish, end, warm, prepareHulls, buckets, stats, surfaceLease,
    programLayouts(roots, options = {}) {
      return crowdProgramLayoutSteps(roots, { ...options, lease: surfaceLease });
    },
    hasAdmittedChip(root) {
      const actor = actors.get(root);
      if (!actor?.chip || actor.dirty || actor.rows.length !== partCount) return false;
      for (const row of actor.rows) {
        const range = row.range;
        // Only adopt an already staged carrier. Never start an upload here.
        // Leave capacity for the entire collection sweep, which seats first.
        if (!isWarmDropRow(row) || range !== buckets[row.chipIndex] || (!range.mesh && !range.pending)
            || range.reserve(1) < range.refs + SCRAP_FLIGHT_CAP
            || range.mesh?.userData.sfAdmittedOnce !== true) return false;
      }
      return true;
    },
    visitSubmitted(visit) {
      for (const range of active) {
        for (const row of range.rows) {
          if (row.loan) visit(row.actor.root, range.mesh);
        }
      }
    },
    shares(leaf) { return !!byLeaf.get(leaf)?.range; },
    contextLost() {
      end();
      disposeCarriers();
    },
    dispose() {
      scenes.delete(scene); unregisterSurfaceMaterialLease(scene); reset(); surfaceLease.dispose(); disposed = true;
    },
  };
}
