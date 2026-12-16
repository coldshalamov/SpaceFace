// An actor is the fitted, painted graph bound to this occupant. Its stable
// identity and drivers stay there, even if none of its leaves need a private
// draw. Compile the list on admission and grafts, never by running drivers on
// an exemplar. One world matrix pass supplies rigid parts, pivots and fractures.
import * as THREE from 'three';
import { GOVERNOR_RESIDENCY_BYTE_CEILING } from '../resourceGovernor.js';
import {
  assertPackageGeometryRefillReady, isPackageGeometryDetached, rehydrateDetachedGeometries, retainPackageGeometryCpu,
} from '../packageCpuDetach.js';
import { createCrowdRange, crowdPoseChanged, writeCrowdPart } from './instanceLayer.js';
import { bindSurfaceRow, createSurfaceMaterial, surfaceKey } from './instanceAppearance.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import { canonicalizeAuthoredProgramState, canonicalProgramSpecimenSignature } from '../programCanon.js';
import { retainedFoundryBodyLightOwnerKey } from '../arenaSets/foundryStoredLightMaterial.js';
import { instanceLampPhase } from '../lampBus.js';
import { composeGhostMatrix, creditChipPartLeaves, CREDIT_CHIP_PART_NAMES } from '../creditChipBatch.js';
import { SCRAP_FLIGHT_CAP } from '../scrapClearFlight.js';
import { syncShadowCasterPolicy } from '../shadowCasterPolicy.js';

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

// Compile compatible finishes once per fitting. Keep LODs, shadow lanes,
// vertex layouts and arbitrary shader/texture contracts separate.
function fittingSurface(row) {
  const { source, actor, geometry, leaf } = row;
  if (!source || row.pulse || actor.hardware || actor.pickup || Array.isArray(row.material)
      || !geometry.attributes.position || geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity
      || leaf.userData.asteroidInstanceAdopted || actor.type === 'asteroid') return null;
  return surfaceKey(source);
}

function fittingKey(row, key) {
  const { actor, geometry, leaf } = row;
  const attributes = geometry.attributes;
  const layout = Object.keys(attributes).sort().map(name => {
    const a = attributes[name];
    return name + ':' + a.itemSize + ':' + (+a.normalized) + ':' + a.array.constructor.name;
  });
  const lod = /^LOD[0-9]+/i.exec(leaf.name)?.[0] || '';
  return actor.category + ':' + lod + ':' + (+row.cast) + (+row.receive) + ':' + row.order
    + ':' + row.mask + ':' + (+!!geometry.index) + ':' + layout.join(',') + ':' + key;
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

export function* crowdProgramLayoutSteps(roots, { foundry, packages, seen = new Set(), nodesPerSlice = 64 } = {}) {
  const draws = [];
  const untinted = [];
  const lastGeometry = new Map();
  let delivered = false;
  function dispose() {
    for (const draw of draws) {
      if (!draw.isBatchedMesh) draw.material.dispose();
      draw.dispose?.();
    }
  }
  function mint(draw) {
    const material = createSurfaceMaterial(draw.material);
    const single = new THREE.InstancedMesh(draw.geometry, material, 0);
    const batch = new THREE.BatchedMesh(1, 0, 0, material);
    // compile() reads the attribute layout. Never addGeometry or copy a
    // station's vertices just to bind its multi-draw program.
    batch.geometry.attributes = { ...draw.geometry.attributes };
    draws.push(single, batch);
  }
  const visit = leaf => {
    const source = leaf.material;
    if (!leaf.isMesh || leaf.isInstancedMesh || leaf.isBatchedMesh || leaf.isSkinnedMesh
        || !leaf.geometry?.attributes.position || !source?.isMeshStandardMaterial) return;
    // Repeated copies of the same rigid mesh have identical shader axes.
    // A yield can publish new attributes or paint, so only shortcut within a slice.
    if (lastGeometry.get(source) === leaf.geometry) return;
    lastGeometry.set(source, leaf.geometry);
    if (surfaceKey(source) === null) return;
    const key = canonicalProgramSpecimenSignature(source, leaf);
    if (seen.has(key)) return;
    seen.add(key);
    let draw = leaf;
    if (packages) {
      // The sector lease holds raw package materials. Apply the same policy
      // as prepareAuthoredVisualPipelines without changing the borrowed kit.
      draw = new THREE.Mesh(leaf.geometry, cloneMaterialPreservingShaderHooks(source));
      canonicalizeAuthoredProgramState(draw);
      draws.push(draw);
    }
    mint(draw);
    if (foundry && retainedFoundryBodyLightOwnerKey(source.onBeforeCompile) === undefined) {
      untinted.push(new THREE.Mesh(draw.geometry, draw.material));
    }
  };
  try {
    const stack = Array.from(roots).reverse();
    let visited = 0, start = 0;
    while (stack.length) {
      const leaf = stack.pop();
      if (!leaf) continue;
      visit(leaf);
      const children = leaf.children;
      for (let i = (children?.length || 0) - 1; i >= 0; --i) stack.push(children[i]);
      // Copying a shader hook and building a pair costs more than visiting a node.
      if (++visited >= nodesPerSlice || draws.length - start >= 8) {
        visited = 0;
        start = draws.length;
        lastGeometry.clear();
        if (stack.length || untinted.length) yield;
      }
    }
    // Release Foundry's borrowed tint before every suspension, including cancellation.
    for (let i = 0; i < untinted.length; i += 4) {
      const group = untinted.slice(i, i + 4);
      const release = foundry?.tintExemplars?.(group);
      if (!release) break;
      try {
        for (const draw of group) mint(draw);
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
  if (!leaf.isMesh || !geometry?.isBufferGeometry || !material || leaf.isInstancedMesh || leaf.isBatchedMesh
      || leaf.isSkinnedMesh || leaf.morphTargetInfluences || leaf.customDepthMaterial || leaf.customDistanceMaterial
      || data.spacefaceInstanceProxy || data.spacefaceRenderPackagePooled || data.spacefaceStaticBatchProxy
      || data.vfxOwner || data.blink || data.thrusterMaterial || data.shieldBubble
      || leaf.onAfterRender !== native.onAfterRender || leaf.onBeforeShadow !== native.onBeforeShadow
      || leaf.onAfterShadow !== native.onAfterShadow) return 'unique';

  const grouped = Array.isArray(material);
  const direct = grouped ? material[actor.hardware ? 2 : 1] : material;
  if (!direct || direct.isShaderMaterial || direct.isRawShaderMaterial) return 'unique';
  if (direct.transparent || direct.transmission > 0) return 'glass';
  if (actor.hardware) {
    if (leaf.parent !== actor.root || leaf.children.length || data.spacefaceTags?.damageRole
        || !direct.userData?.spacefaceSharedMaterialRole
        || (grouped && (actor.root.userData.kind !== 'vectormine' || material.length !== 3
          || material[0] !== material[1]))) return 'unique';
  } else if (grouped && !(actor.root.userData.pickupVisual === 'swarm_drop' && direct.pickupPulseSource)) {
    return 'unique';
  }
  row.pulse = direct.pickupPulseSource || null;
  if (!row.pulse && leaf.onBeforeRender !== native.onBeforeRender) return 'unique';
  row.source = row.pulse || direct;
  return row.moving ? 'moving' : 'rigid';
}

// Three permits direct assignment (LOD geometry swaps, private damage paint,
// vector mine arming groups). Test these while admitting a row, never in a
// second validation walk. Hierarchy edits invalidate the whole fitting by event.
function bindingChanged(row) {
  const leaf = row.leaf;
  if (row.mesh !== leaf.isMesh || leaf.geometry !== row.geometry || leaf.material !== row.material
      || leaf.layers.mask !== (row.submitted && !row.adopt ? 0 : row.mask)
      || (row.checkVersion && row.material.version !== row.version)
      || (row.checkRange && (row.geometry.drawRange.start !== 0 || row.geometry.drawRange.count !== Infinity))
      || leaf.castShadow !== row.cast || leaf.receiveShadow !== row.receive || leaf.renderOrder !== row.order
      || leaf.onBeforeRender !== row.before || leaf.onAfterRender !== row.after) return true;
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

function drawable(row) {
  const { leaf, actor } = row;
  const adopted = row.submitted && row.adopt;
  if (!(row.mask & 1) || (actor.chip && row.mask !== 1)
      || (adopted ? leaf.userData.poolLeafVisible === false : !leaf.visible)
      || !row.source.visible || row.source.transparent || row.source.transmission > 0
      || leaf.userData.spacefaceInstanceProxy || (!adopted && leaf.userData.asteroidInstanceAdopted)
      || leaf.userData.pipelinesPending || leaf.userData.geometryPending) return false;
  // Three chooses the winding once per draw. Mirrored or singular pieces
  // retain their own draw, including the frame a fracture changes parent.
  row.poseChanged = !!row.pulse || crowdPoseChanged(row);
  if (row.poseChanged && !(leaf.matrixWorld.determinant() > 0)) return false;
  if (leaf === actor.root) return true;
  for (let node = leaf.parent; node !== actor.root; node = node.parent) {
    if (!node || !node.visible || (node.isGroup && node.renderOrder !== 0)) return false;
  }
  return true;
}

const absent = Symbol('absent');

// A dense seat can outlive admission. Only the written prefix owns its
// sources. Change the field we borrowed and leave later owner edits intact.
function setCarrierOwned(row, owned) {
  const { leaf } = row;
  row.submitted = owned;
  if (!owned) row.revision = -1;
  if (!row.adopt) {
    // Mask this draw alone. Sockets, children and HLOD still use visible.
    if (owned) leaf.layers.mask = 0;
    else if (leaf.layers.mask === 0) leaf.layers.mask = row.mask;
    return;
  }
  const data = leaf.userData;
  if (owned) {
    row.visible = leaf.visible;
    row.priorAdoption = Object.hasOwn(data, 'asteroidInstanceAdopted') ? data.asteroidInstanceAdopted : absent;
    row.priorVisibility = Object.hasOwn(data, 'poolLeafVisible') ? data.poolLeafVisible : absent;
    data.asteroidInstanceAdopted = true;
    data.poolLeafVisible = row.visible;
    leaf.visible = false;
  } else {
    // HLOD writes the logical visibility while picking reads it. Carry a
    // hide across the handoff, including a fracture before the next sync.
    const visible = data.poolLeafVisible === false ? false : row.visible;
    if (leaf.visible !== visible) leaf.visible = visible;
    if (row.priorAdoption === absent) delete data.asteroidInstanceAdopted;
    else data.asteroidInstanceAdopted = row.priorAdoption;
    if (row.priorVisibility === absent) delete data.poolLeafVisible;
    else data.poolLeafVisible = row.priorVisibility;
  }
}

// Keep dense carrier slots stable across changes to traversal order. When
// a part leaves, only the former tail needs a new matrix and finish seat.
function unseat(row) {
  if (row.index < 0) return;
  if (row.submitted) setCarrierOwned(row, false);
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
  const surfaceMaterials = new Map();
  const active = [];
  const visibleActors = new Set();
  const directHits = [];
  const looseParts = [];
  const buckets = new Array(partCount).fill(null);
  const stats = { chips: 0, instances: 0, drawCalls: 0, skipped: 0, capacity: 0 };
  let disposed = false;
  let frame = 0;

  function resolve(row, fitting = null, demand = null) {
    if (!row.source) return;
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
        surfaces: fitting?.geometries, surfaceKey: fitting?.surfaceKey, surfaceMaterials, category: actor.category,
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
    if (fitting) {
      row.surface = true;
      const layout = source.userData.spacefaceHullLayout;
      // Lamp phase and deck layout belong to disjoint material families.
      row.phase = instanceLampPhase(source) ?? layout?.strength ?? 0;
      row.accent = layout ? new THREE.Color(layout.accent || '#ffffff') : null;
      bindSurfaceRow(leaf, row);
    }
    range.refs++;
    // The warm layout owns ghost poses. A later private finish is an
    // ordinary live row and cannot redirect the entire sweep.
    if (chip) buckets[row.chipIndex] ||= range;
  }

  function forget(actor) {
    visibleActors.delete(actor);
    actor.root.removeEventListener('removed', actor.invalidate);
    for (const node of actor.groups) {
      node.removeEventListener('childadded', actor.invalidate);
      node.removeEventListener('childremoved', actor.invalidate);
    }
    for (const row of actor.rows) {
      unseat(row);
      if (row.range) row.range.refs--;
      if (byLeaf.get(row.leaf) === row) {
        if (row.surface) bindSurfaceRow(row.leaf, null);
        byLeaf.delete(row.leaf);
      }
    }
    actor.rows.length = actor.groups.length = 0;
  }

  // Preparation reads the same complete fitting without binding a ghost
  // occupant, installing listeners or overwriting a live hit-flash owner.
  function compile(actor, demand = null) {
    const { root } = actor;
    if (!demand) {
      forget(actor);
      root.addEventListener('removed', actor.invalidate);
    }
    const fittings = new Map();
    const visit = (node, moving) => {
      // A formerly bare mesh can itself become a socket parent.
      if (!demand) {
        actor.groups.push(node);
        node.addEventListener('childadded', actor.invalidate);
        node.addEventListener('childremoved', actor.invalidate);
      }
      const data = node.userData;
      moving ||= node !== root && (node.matrixAutoUpdate || data.animated || data.spacefaceTags?.motionGroup);
      if (node.isMesh || data.spacefaceInstanceProxy) {
        const chipIndex = actor.chip ? CREDIT_CHIP_PART_NAMES.indexOf(node.name) : -1;
        const row = { actor, leaf: node, moving, range: null, chipIndex,
          index: -1, revision: -1, submitted: false, poseChanged: true,
          adopt: (actor.pickup || actor.hardware) && node !== root && !node.children.length };
        row.kind = classify(row);
        const policy = actor.shadows?.get(node);
        if (policy) {
          row.cast = actor.allowCast && policy.castShadow;
          row.receive = policy.receiveShadow;
        }
        if (demand && row.mask === 0) {
          const seat = byLeaf.get(node);
          if (seat?.submitted) row.mask = seat.mask;
        }
        const surface = fittingSurface(row);
        if (surface === null) resolve(row, null, demand);
        else {
          const key = fittingKey(row, surface);
          let fitting = fittings.get(key);
          if (!fitting) {
            fitting = { key, surfaceKey: surface, geometries: [], rows: [], paints: new Set() };
            fittings.set(key, fitting);
          }
          row.part = fitting.geometries.indexOf(row.geometry);
          // Rigid, childless copies share resource invalidation. The first
          // occurrence checks each paint and draw range for the whole fitting.
          // Every leaf still owns its mutable bindings, even on frozen poses.
          const driven = moving || node.children.length !== 0;
          row.checkRange = driven || row.part < 0;
          row.checkVersion = driven || !fitting.paints.has(row.material);
          if (row.part < 0) row.part = fitting.geometries.push(row.geometry) - 1;
          if (!driven) fitting.paints.add(row.material);
          fitting.rows.push(row);
        }
        if (!demand) {
          actor.rows.push(row);
          byLeaf.set(node, row);
        }
      }
      for (const child of node.children) visit(child, moving);
    };
    visit(root, false);
    for (const fitting of fittings.values()) {
      fitting.key += ':' + fitting.geometries.map(g => g.id).join(',');
      for (const row of fitting.rows) resolve(row, fitting, demand);
    }
    actor.dirty = false;
  }

  // One pin per actual range, independent of the number of sockets and
  // occupants using it. The next window takes its pins before the old one
  // retires. Actors already handed off keep their own references.
  // `ready` resolves true once every carrier is reserved, or false when the
  // ticket is released, its owner goes stale or the budget runs out. A pin
  // blocks live growth, so a reservation that cannot finish in time gives
  // its pins and CPU sources back and the ordinary reserve takes over.
  function prepareHulls(entries, {
    foundry, isActive = () => true, yieldToMain, world, run, budgetMs = HULL_RESERVE_BUDGET_MS,
  } = {}) {
    const demand = new Map();
    const ticket = { release, ready: null };
    if (!disposed) cohorts.add(ticket);
    const current = () => cohorts.has(ticket) && isActive();
    let releaseCpu = null;
    let settle = null;
    function release() {
      settle?.(false);
      releaseCpu?.();
      releaseCpu = null;
      if (!cohorts.delete(ticket)) return;
      for (const range of demand.keys()) {
        if (--range.pins || range.refs || range.active || range.warmDrop || buckets.includes(range)) continue;
        range.dispose();
        ranges.delete(range.key);
      }
      demand.clear();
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
              && actor.run === run && !cast.has(actor.root)) cast.set(actor.root, { root: actor.root, type: actor.type });
        }
        for (const { root, type = 'ship', count = 1 } of cast.values()) {
          if (!current()) return;
          if (!root || categoryOf(type) !== 'hull' || !(count > 0)) continue;
          const untint = foundry?.tintExemplars?.([root]);
          try {
            const actor = { root, type, category: 'hull', count };
            const rows = new Map();
            // A detached forecast has no position yet. A mounted life and
            // an explicit refit already carry their exact applied policy.
            if (world && type === 'ship' && !actors.has(root)) {
              actor.shadows = hullShadowBands(root);
              actor.allowCast = true;
              compile(actor, rows);
              const far = new Map();
              actor.allowCast = false;
              compile(actor, far);
              // The same part cannot occupy both bands at once.
              for (const [range, n] of far) rows.set(range, Math.max(rows.get(range) || 0, n));
            } else compile(actor, rows);
            for (const [range, n] of rows) {
              if (!demand.has(range)) range.pins++;
              demand.set(range, (demand.get(range) || 0) + n);
            }
          } finally { untint?.(); }
          if (yieldToMain) await yieldToMain();
        }
        if (!current()) return;
        // Singles draw directly. A repeated part on a single boss still
        // contributes every row, with one geometry copy per fitting.
        for (const [range, count] of demand) {
          if (count > 1) range.collectSources(count, geometries);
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
          if (count <= 1) continue;
          const admission = range.prepare(count);
          if (admission) work.push(Promise.resolve(admission).catch(() => null));
          if (yieldToMain) await yieldToMain();
        }
        await Promise.all(work);
        if (!current()) return;
        for (const [range, count] of demand) {
          if (count > 1 && !range.active) range.reserve(count);
        }
      } finally {
        releaseCpu?.();
        releaseCpu = null;
        if (!current()) release();
      }
    }
    ticket.ready = new Promise(resolve => {
      const end = performance.now() + Math.max(0, budgetMs);
      let timer = null;
      settle = (reserved) => {
        settle = null;
        clearTimeout(timer);
        resolve(reserved);
      };
      // Poll in short slices so a cancel ends the wait without a callback.
      const watch = () => {
        const left = end - performance.now();
        if (left <= 0 || !current()) release();
        else timer = setTimeout(watch, Math.min(250, left));
      };
      timer = setTimeout(watch, Math.min(250, Math.max(0, budgetMs)));
      prepare().then(() => {
        if (current()) settle?.(true);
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

  function bind(root, world, id, generation, type, run) {
    if (disposed) return;
    const old = actors.get(root);
    if (old && old.id === id && old.generation === generation && old.world === world
        && old.run === run && old.serial === world?.enterSerial && old.type === type) return old;
    if (old) release(root);
    const previous = byId.get(id);
    const actor = {
      root, world, run, id, generation, type, category: categoryOf(type), serial: world?.enterSerial, rows: [], groups: [],
      pickup: type === 'pickup', chip: root.userData.pickupVisual === 'credit_chip',
      hardware: hardwareRoot(root), invalidate: () => {
        if (actor.dirty) return;
        // Fractures can reparent a leaf into another actor before the next
        // sync. Return its original layer before the new owner sees it.
        actor.dirty = true;
        for (const row of actor.rows) unseat(row);
      },
    };
    compile(actor);
    if (previous) release(previous.root);
    actors.set(root, actor);
    if (id != null) byId.set(id, actor);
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

  function selectActor(actor, checked) {
    let rebound = actor.dirty;
    if (rebound) compile(actor);
    for (let i = 0; i < actor.rows.length; ++i) {
      const row = actor.rows[i];
      if (!checked && bindingChanged(row)) {
        // One rebuild per actor per present. If a driver invalidates the
        // replacement too, leave the original graph live until it settles.
        if (rebound) {
          actor.invalidate();
          return;
        }
        compile(actor);
        rebound = true;
        i = -1;
        continue;
      }
      if (!row.range) continue;
      if (!drawable(row)) {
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

  // Direct hits and overflow ghosts are temporary. Retained instance seats,
  // including the source graph's picking and socket owners, outlive the pass.
  function keepHitVisible(row) {
    if (row.flash && row.leaf.material === row.source) {
      row.leaf.material = row.flash.privateFinish(row.source);
      directHits.push(row);
    }
  }

  function finish() {
    for (const row of directHits) {
      if (row.leaf.material === row.flash?.clone) row.leaf.material = row.source;
    }
    directHits.length = 0;
    for (const part of looseParts) part.removeFromParent();
    looseParts.length = 0;
  }

  function end() {
    finish();
    for (const range of active) {
      while (range.rows.length) unseat(range.rows[range.rows.length - 1]);
      range.publish(0);
      range.active = false;
    }
    active.length = 0;
    visibleActors.clear();
  }

  function sync(roots, ghosts, origin, state = null) {
    finish();
    if (disposed) return stats;
    frame++;
    stats.instances = stats.chips = stats.drawCalls = stats.skipped = 0;
    for (const record of roots) {
      const root = state ? record.mesh : record;
      if (!root?.visible || root.parent !== scene) continue;
      const data = root.userData;
      let actor = actors.get(root);
      const pending = state && (data.pipelinesPending || data.geometryPending);
      if (state) {
        if (!actor || record.viewCulled || actor.id !== record.entity?.id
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
      selectActor(actor, pending);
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
    // A context rebuild can overlap the 40-chip sweep. A ghost has no
    // remaining entity to show while its instanced program is unavailable.
    // Borrow the same admitted native draw as a unique row for that gap.
    if (flying < ghostCount) for (const range of buckets) {
      if (!range) continue;
      const spare = range.spare ||= [];
      for (let i = flying; i < ghostCount; i++) {
        const part = spare[i] ||= new THREE.Mesh(range.geometry, range.material);
        part.matrixAutoUpdate = false;
        part.userData.borrowedGeometryMaterial = true;
        part.matrix.multiplyMatrices(composeGhostMatrix(ghosts[i], origin), range.localMatrix);
        part.matrixWorld.copy(part.matrix);
        part.renderOrder = range.order;
        part.receiveShadow = range.receive;
        part.castShadow = range.cast;
        looseParts.push(part);
        scene.add(part);
        stats.drawCalls++;
      }
    }
    let kept = 0;
    for (const range of active) {
      const rows = range.rows;
      const count = rows.length;
      const carrier = range.chip && buckets.includes(range);
      if (!count && !(carrier && ghostCount)) {
        range.publish(0);
        range.active = false;
        continue;
      }
      range.lastUse = frame;
      active[kept++] = range;
      const single = count === 1 && !range.warmDrop && !(rows[0].surface && range.mesh);
      const available = carrier ? chipCapacity - flying : single ? 0 : range.reserve(count);
      const written = Math.min(count, available);
      // The previous carrier can still be live while a burst grows past its
      // capacity. Only the unsubmitted rows need a private hit this pass.
      if (written < count) for (let i = written; i < count; i++) {
        if (rows[i].submitted) setCarrierOwned(rows[i], false);
        if (rows[i].flash) keepHitVisible(rows[i]);
      }
      if (written <= 0 && !(carrier && flying)) {
        range.publish(0);
        continue;
      }
      const mesh = range.mesh;
      for (let i = 0; i < written; i++) {
        const row = rows[i], leaf = row.leaf;
        if (range.pulse) {
          leaf.onBeforeRender();
          // SwarmDropCartridge turns its lens and body in this callback.
          if (leaf === row.actor.root.userData.gem) leaf.updateWorldMatrix(false, false);
          row.poseChanged = crowdPoseChanged(row);
          const lens = Array.isArray(leaf.material) ? leaf.material[1] : leaf.material;
          const gain = Math.fround(1 + lens.emissiveIntensity / range.pulse.emissiveIntensity);
          if (row.revision !== range.revision || mesh.instanceColor.getZ(i) !== gain) {
            mesh.instanceColor.setXYZ(i, 1, -1, gain);
            range.finishStart = Math.min(range.finishStart, i);
            range.finishEnd = i + 1;
          }
        }
        writeCrowdPart(mesh, i, row);
        if (!row.submitted) setCarrierOwned(row, true);
        else if (row.adopt && leaf.visible) leaf.visible = false;
      }
      let total = written;
      if (carrier) {
        if (flying) range.poseStart = Math.min(range.poseStart, total);
        for (let g = 0; g < flying; g++) {
          ghostPart.multiplyMatrices(composeGhostMatrix(ghosts[g], origin), range.localMatrix);
          mesh.setMatrixAt(total++, ghostPart);
        }
        if (flying) range.poseEnd = total;
        stats.chips = written + ghostCount;
      }
      range.publish(total);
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
    // An in-flight admission may still hold its old material until it settles.
    surfaceMaterials.clear();
  }

  function reset() {
    end();
    for (const actor of actors.values()) forget(actor);
    actors.clear();
    byId.clear();
    disposeCarriers();
    ranges.clear();
    buckets.fill(null);
  }

  return { bind, release, sync, finish, end, warm, prepareHulls, buckets, stats,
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
          if (row.submitted) visit(row.actor.root, range.mesh);
        }
      }
    },
    shares(leaf) { return byLeaf.get(leaf)?.range?.refs > 1; },
    contextLost() {
      end();
      disposeCarriers();
    },
    dispose() { scenes.delete(scene); reset(); disposed = true; },
  };
}
