// Adventure uses the same sector manifest as jump-charge prefetch. A decoded
// package alone does not own a GPU picture. Lease its actual buffers and bind
// its materials against the flight target before releasing the transition.
import { AdditiveBlending, Group, InstancedMesh, Mesh } from 'three';
import { crowdProgramLayouts } from './bodyArchetypes.js';
import { buildSolsticeVisual } from '../characters/solsticeModel.js';
import { createAuthoredAssetLease, authoredPartCacheKey } from '../assetLoader.js';
import { collectSectorCastSpecs } from '../sectorArchetypeBank.js';
import { deadenPackagedHulkSteps, instantiatePackagedPrimitivesSteps } from '../visualFactory.js';
import { canonicalProgramSpecimenSignature, canonicalizeAuthoredProgramState } from '../programCanon.js';
import { configureRealtimeCanopyMaterials } from '../canopyMaterialPolicy.js';
import { fitWarmCanopy } from '../materials/registry.js';
import { configureTransparentSinglePassSurfaces } from '../transparentSinglePassPolicy.js';
import { createOpeningStandInWarmSubject, lodStandInFor } from '../visualOverrides.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { createSlicedYield, prepareFlightPrograms } from '../pipelineReadiness.js';
import { bindEnvironmentToStandardMaterials, prepareStartupGpuResidency, yieldToBrowser } from '../residencyManager.js';

/** The exact prepared key of one request: actual file, loader slot and required surface variants. */
export function adventureRequestKey(spec) {
  if (!spec) return null;
  return `${authoredPartCacheKey(spec.url, spec.slot)}::${spec.wreck ? 'wreck' : 'live'}`;
}

// The one load requirement for an Adventure sector: the same static place set and ordered
// live overlay collected for the sector bank and arrival. Each actual file and slot appears
// once; a hull's wreck surface variant rides the same one entry instead of a second request.
export function adventureSectorRequests(state, sectorId, options = {}) {
  return collectSectorCastSpecs(state, sectorId, options).items.map(item =>
    Object.freeze({ url: item.url, slot: item.slot, wreck: item.wreck, key: adventureRequestKey(item) }));
}

// A kill changes the surface program even though the hull keeps its geometry.
// Use the same dead-state and admission policies as the detached wreck. Hold
// one material per layout and named surface, never a second copy of a ship.
function wreckLayouts(holder, materials) {
  const layouts = new Group();
  const keys = [];
  holder.traverse(draw => {
    if (!draw.isMesh) return;
    for (const source of Array.isArray(draw.material) ? draw.material : [draw.material]) {
      if (!source?.isMeshStandardMaterial || source.blending === AdditiveBlending) continue;
      const key = source.name + '|' + canonicalProgramSpecimenSignature(source, draw);
      if (materials.has(key)) continue;
      materials.set(key, null);
      keys.push(key);
      layouts.add(new Mesh(draw.geometry, source));
    }
  });
  if (!keys.length) return null;
  for (const _ of deadenPackagedHulkSteps(layouts)) { /* distinct layouts only */ }
  canonicalizeObjectSurfaceProgramKeys(layouts);
  configureRealtimeCanopyMaterials(layouts);
  configureTransparentSinglePassSurfaces(layouts);
  canonicalizeAuthoredProgramState(layouts);
  for (let i = 0; i < keys.length; ++i) materials.set(keys[i], layouts.children[i].material);
  return layouts;
}

async function admit(owner, subjects, isActive, pace, finishes) {
  const { renderer, scene, cam } = owner;
  // The second copy of a packaged part promotes both owners to an instance
  // pool. Bind that vertex layout against the actual material now. These
  // zero-capacity exemplars are compile inputs only, never extra GPU stores.
  const layouts = subjects.slice();
  const seen = new Set();
  for (const subject of subjects) subject.traverse(draw => {
    if (!draw.isMesh || draw.isInstancedMesh || draw.isSkinnedMesh || !draw.material
        || draw.material.transparent || seen.has(draw.material)) return;
    seen.add(draw.material);
    layouts.push(new InstancedMesh(draw.geometry, draw.material, 0));
  });
  const crowd = finishes && crowdProgramLayouts(subjects, {
    packages: true, seen: finishes, lease: owner._crowdDraw?.surfaceLease,
  });
  if (crowd) layouts.push(...crowd.draws);
  let result;
  try {
    result = await prepareFlightPrograms(renderer, owner._renderGraph.sceneTarget, cam.obj, scene, layouts, {
      isActive, yieldToMain: pace,
      upload: () => prepareStartupGpuResidency(renderer, subjects, {
        isActive, yieldToMain: pace, includeGeometry: true, includeEmpty: true, adoptCurrentTextureUploads: true,
      }),
    });
  } finally {
    crowd?.dispose();
  }
  if (isActive() && (result.skipped || !result.buffers || result.buffers.partial || result.buffers.geometryResidency?.partial)) {
    throw new Error('Adventure sector upload incomplete');
  }
}

// The cast lease spans approach, admission and handoff. Raw package holders
// do not have the selected paint, sockets or shadow policy. Use only staged
// flight bodies and the actual mounted actors for carrier allocation.
export async function prepareSectorHulls(owner, sector, isActive, pace, { budgetMs } = {}) {
  const crowd = owner._crowdDraw;
  if (!crowd?.prepareHulls || !sector?.hulls || !isActive()) return;
  const { hulls, lease } = sector;
  const { world, run } = owner.state;
  const serial = world?.enterSerial;
  const current = () => owner._adventureSector === sector && lease.isActive()
    && owner._crowdDraw === crowd && !owner._contextLost && world?.enterSerial === serial
    && owner.state.world === world && owner.state.run === run && isActive();
  const entries = [];
  for (const ref of hulls.stock.values()) {
    const root = ref.deref();
    if (root && !root.parent) entries.push({ root });
  }
  const ticket = crowd.prepareHulls(entries, { world, run, isActive: current, yieldToMain: pace, budgetMs });
  hulls.pending?.release();
  hulls.pending = ticket;
  // The ticket bounds itself. A late admission leaves the claims to grow
  // their own carriers, exactly as before any reservation existed.
  const reserved = await ticket.ready;
  if (!reserved || !current() || hulls.pending !== ticket) {
    ticket.release();
    if (hulls.pending !== ticket) return;
    hulls.pending = null;
    // A pin blocks live growth. A window that ran out of time hands the
    // whole cast back, including the approach's smaller reservation.
    if (current()) {
      hulls.ticket?.release();
      hulls.ticket = null;
    }
    return;
  }
  hulls.pending = null;
  hulls.ticket?.release();
  hulls.ticket = ticket;
}

// Gate control events and the worker's world mirror arrive on separate lanes.
// Consume the event once, against its real sector + epoch at a frame boundary.
// The event bus temporarily lends its own serial to the mirror inside listeners.
export function stageGateArrival(owner, payload, commit) {
  const { state } = owner;
  const { sectorId, enterEpoch } = payload;
  const generation = state.render?.admissionRunGeneration;
  owner._pendingGateArrival = () => {
    const world = state.world;
    if (state.render?.admissionRunGeneration !== generation || state.run?.kind !== 'adventure'
        || !world || world.enterSerial > enterEpoch) {
      owner._pendingGateArrival = null;
      return;
    }
    if (state.mode !== 'flight' || world.currentSectorId !== sectorId
        || (enterEpoch != null && world.enterSerial !== enterEpoch)) return;
    owner._pendingGateArrival = null;
    commit(payload, 'sector:enter', true);
  };
}

// Detached holders are short lived. The lease pins the source geometries and
// materials they share with live instances, never hundreds of scene nodes.
async function prepareAdventureSectorRun(owner, sectorId, {
  isActive = () => true, yieldToMain = yieldToBrowser,
  approach = false, lease = null, sliceMs = 4, keepLeaseWhenSuperseded = false,
  prepare = admit,
} = {}) {
  const { state, scene } = owner;
  const started = performance.now();
  const slot = approach ? '_nextAdventureSector' : '_adventureSector';
  let prior = owner[slot];
  const incoming = !approach && owner._nextAdventureSector;
  if (incoming) owner._nextAdventureSector = null;
  const adopt = incoming && incoming.report.sectorId === sectorId
    && incoming.properties === owner.renderer?.properties && incoming.lease.isActive();
  if (adopt) {
    incoming.adopted = true;
    lease = incoming.lease;
  } else if (incoming) incoming.lease.release('sector-diverted');
  lease ??= createAuthoredAssetLease(owner.renderer, { sectorId, role: 'sector-prewarm' });
  // Procedural encounters have no GLB entry. Retain their actual program
  // owners, including dormant beam and shockwave materials, with the cast.
  const encounter = [];
  const hulls = adopt ? incoming.hulls : {
    stock: new Map(), ticket: null, pending: null,
    release() {
      this.pending?.release();
      this.ticket?.release();
      this.pending = this.ticket = null;
    },
  };
  const wreckMaterials = adopt ? incoming.wreckMaterials : new Map();
  const canopyCopies = adopt ? incoming.canopyCopies : new Map();
  if (!adopt) {
    const assets = lease;
    let retired = false;
    lease = { ...assets, release(reason) {
      if (retired) return 0;
      retired = true;
      hulls.release();
      hulls.stock.clear();
      for (const root of encounter) root.userData.disposeSolstice();
      encounter.length = 0;
      for (const material of wreckMaterials.values()) material?.dispose();
      wreckMaterials.clear();
      for (const glass of canopyCopies.values()) glass.dispose();
      canopyCopies.clear();
      return assets.release(reason);
    } };
  }
  const report = { sectorId, approach, requested: 0, prepared: 0, carried: 0, missing: [], ms: 0, pending: true, failed: false };
  const prepared = adopt ? incoming.prepared : new Set();
  const sector = owner[slot] = { lease, report, prepared, wreckMaterials, canopyCopies, hulls, properties: owner.renderer?.properties };
  // An arrival replaces the visible slot while it prepares. Only a completed
  // cast can be restored. Transfer that single lease across overlapping arrivals
  // so a late completion can neither release it nor reinstall its own candidate.
  if (!approach && prior) {
    if (prior.report.pending) {
      sector.departure = prior.departure;
      prior.departure = null;
    } else if (!prior.report.failed && !prior.report.superseded && prior.lease.isActive()) {
      sector.departure = prior;
      prior = null;
    }
  }
  const history = state.render.sectorAdmissions ||= [];
  if (history.length >= 32) history.shift();
  history.push(report);
  const active = () => (owner[slot] === sector || (sector.adopted && owner._adventureSector?.lease === lease))
    && owner.renderer?.properties === sector.properties && !owner._contextLost && isActive() && lease.isActive();
  const pace = createSlicedYield(yieldToMain, {
    sliceMs: Number.isFinite(Number(sliceMs)) ? Math.max(0, Number(sliceMs)) : 4,
  });
  const warm = createOpeningStandInWarmSubject();
  let failed = false;
  try {
    // A crossing adopts the in-flight lease. Only newly published fits,
    // dropped cargo or wrecks outside the predicted cast need another pass.
    if (adopt) await incoming.ready;
    if (!active()) return report;
    const finishes = new Set();
    const cast = adventureSectorRequests(state, sectorId);
    const requests = cast.filter(spec => !prepared.has(spec.key));
    report.requested = cast.length;
    report.carried = report.prepared = cast.length - requests.length;
    await pace();
    if (!adopt && active()) {
      await prepare(owner, [warm], active, pace);
      for (const solsticePart of ['core', 'prism', 'wisp']) {
        await pace();
        if (!active()) return report;
        const model = buildSolsticeVisual({ type: 'ship', data: { solsticePart, solsticeIndex: 1 } });
        encounter.push(model);
        canonicalizeObjectSurfaceProgramKeys(model);
        if (scene.environment) bindEnvironmentToStandardMaterials(model, scene.environment);
        await prepare(owner, [model], active, pace);
      }
    }
    // Overlap the next decode with GPU work, yielding between
    // packages and within large multi-part stations.
    const load = spec => lease.load(spec.url, { slot: spec.slot, optional: true }).catch(() => null);
    let next = requests.length && active() ? load(requests[0]) : null;
    for (let i = 0; i < requests.length && active(); ++i) {
      const record = await next;
      if (!active()) break;
      next = i + 1 < requests.length ? load(requests[i + 1]) : null;
      if (!record) {
        report.missing.push(requests[i].url);
        continue;
      }
      const holder = new Group();
      for (const _ of instantiatePackagedPrimitivesSteps(record, holder, { includeAllLods: true })) {
        await pace();
        if (!active()) break;
      }
      if (!active()) break;
      if (!holder.children.length) {
        report.missing.push(requests[i].url);
        continue;
      }
      canonicalizeObjectSurfaceProgramKeys(holder);
      if (scene.environment) bindEnvironmentToStandardMaterials(holder, scene.environment);
      // Use the boundary builder itself. Its merged ship silhouette has its
      // own vertex buffers, and mapped stand-ins need a different program.
      const type = requests[i].slot === 'hull' ? 'ship' : 'prop';
      const picture = lodStandInFor({ type }, record, null, lease);
      if (picture && scene.environment) bindEnvironmentToStandardMaterials(picture, scene.environment);
      const subjects = picture ? [holder, picture] : [holder];
      if (type === 'ship' || requests[i].wreck) {
        const wreck = wreckLayouts(holder, wreckMaterials);
        if (wreck) subjects.push(wreck);
      }
      // Extract the wreck layout from the original source first. Passenger
      // platforms also carry a tagged canopy. Their live assembly receives
      // the same reflective finish, unlike an ordinary window or crystal.
      if (type === 'ship' || requests[i].slot === 'cockpit' || record.primitives?.some(p => p.tags?.canopy)) {
        holder.traverse(draw => fitWarmCanopy(draw, canopyCopies));
      }
      await prepare(owner, subjects, active, pace, finishes);
      if (active()) {
        prepared.add(requests[i].key);
        report.prepared++;
      }
      await pace();
    }
    if (!approach && active()) await prepareSectorHulls(owner, sector, active, pace);
    return report;
  } catch (error) {
    failed = true;
    report.failed = true;
    report.error = error;
    throw error;
  } finally {
    warm.userData.disposeOpeningWarm();
    report.ms = Math.round(performance.now() - started);
    report.pending = false;
    report.superseded = !active();
    const departure = sector.departure;
    if (departure) {
      sector.departure = null;
      if ((failed || report.superseded) && owner[slot] === sector && !owner._contextLost
          && departure.properties === owner.renderer?.properties && departure.lease.isActive()) {
        owner[slot] = departure;
      } else {
        departure.lease.release('sector-departed');
      }
    }
    // An adopted approach no longer owns release: its adopter retires the
    // shared lease on the same rejection. The wrapper makes any later
    // diversion, prior retirement or teardown a no-op after the first.
    // A caller that asks to keep its lease when stopped (the title's sector
    // warm, stopped by an Adventure door press) keeps the partially prepared
    // cast for the arrival to adopt; a lease bound to a dead context or a
    // replaced device still retires here.
    const contextGone = owner._contextLost === true || owner.renderer?.properties !== sector.properties;
    if (!sector.adopted && (failed || (report.superseded && (contextGone || !keepLeaseWhenSuperseded)))) {
      lease.release(failed ? 'sector-preparation-failed' : 'sector-superseded');
    }
    prior?.lease.release('sector-departed');
  }
}

/**
 * The run's own promise is published on the sector slot before returning, so an arrival
 * adoption can always join the in-flight approach run (`await incoming.ready`) without
 * depending on the caller to publish it. Callers that also assign it assign the same promise.
 * A run that throws before installing its sector leaves the prior slot occupant untouched.
 */
export function prepareAdventureSector(owner, sectorId, options = {}) {
  const slot = options.approach ? '_nextAdventureSector' : '_adventureSector';
  const before = owner ? owner[slot] : null;
  const ready = prepareAdventureSectorRun(owner, sectorId, options);
  const sector = owner ? owner[slot] : null;
  if (sector && sector !== before) sector.ready = ready;
  return ready;
}
