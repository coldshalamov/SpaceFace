// Adventure uses the same sector manifest as jump-charge prefetch. A decoded
// package alone does not own a GPU picture. Lease its actual buffers and bind
// its materials against the flight target before releasing the transition.
import { AdditiveBlending, Group, InstancedMesh, Mesh } from 'three';
import { crowdProgramLayouts } from './bodyArchetypes.js';
import { buildSolsticeVisual } from '../characters/solsticeModel.js';
import { createAuthoredAssetLease, authoredPartCacheKey } from '../assetLoader.js';
import { collectSectorCastSpecs, resolveSectorCastItemLoadSpec } from '../sectorArchetypeBank.js';
import {
  authoredPayloadFileForEntity, authoredPayloadSlotForEntity, authoredPrewarmRequestsForEntities,
  spawnablePackagedBodyPrewarmFiles,
} from '../partsLibrary.js';
import { deadenPackagedHulkSteps, instantiatePackagedPrimitivesSteps, wreckPackagedFile } from '../visualFactory.js';
import { canonicalProgramSpecimenSignature, canonicalizeAuthoredProgramState } from '../programCanon.js';
import { configureRealtimeCanopyMaterials } from '../canopyMaterialPolicy.js';
import { configureTransparentSinglePassSurfaces } from '../transparentSinglePassPolicy.js';
import { createOpeningStandInWarmSubject, lodStandInFor } from '../visualOverrides.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { createSlicedYield, prepareFlightPrograms } from '../pipelineReadiness.js';
import { bindEnvironmentToStandardMaterials, prepareStartupGpuResidency, yieldToBrowser } from '../residencyManager.js';

export function adventureSectorRequests(state, sectorId) {
  const requests = new Map();
  function add(spec, wreck = false) {
    if (!spec) return;
    const key = authoredPartCacheKey(spec.url, spec.slot);
    if (wreck) requests.set(key, { ...spec, wreck: true });
    else if (!requests.has(key)) requests.set(key, spec);
  }
  const cast = collectSectorCastSpecs(state, sectorId);
  for (const item of cast.items) {
    add(resolveSectorCastItemLoadSpec(item), ['ship', 'player', 'enemy', 'wreck'].includes(item.kind));
  }
  // The manifest enumerates possible spawns. A restore can also bring a fitted
  // ship, a specific wreck, an overlay or a non-default pod across a border.
  const live = [];
  function collect(rows) {
    for (const entity of rows || []) {
      if (!entity || entity.alive === false || entity._noMesh) continue;
      const home = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId;
      if (entity.id !== state.playerId && home && home !== sectorId) continue;
      live.push(entity);
      if (entity.type === 'wreck') add(resolveSectorCastItemLoadSpec(wreckPackagedFile(entity)), true);
    }
  }
  collect(state.entityList || state.entities?.values());
  collect(state.render?.combatActors?.entities?.values());
  const player = state.entities?.get(state.playerId);
  if (player && !live.includes(player)) live.push(player);
  for (const spec of authoredPrewarmRequestsForEntities(live, {
    includeSpawnableArchetypes: false, includePlayer: true,
  })) add(spec);
  for (const [slot, files] of Object.entries(spawnablePackagedBodyPrewarmFiles())) {
    for (const ref of files) add(resolveSectorCastItemLoadSpec({ ref, slot }));
  }
  const cargo = { type: 'payload', data: { payloadType: 'jettisoned_cargo' } };
  add(resolveSectorCastItemLoadSpec({ ref: authoredPayloadFileForEntity(cargo), slot: authoredPayloadSlotForEntity(cargo) }));
  return [...requests.values()];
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
  const crowd = finishes && crowdProgramLayouts(subjects, { packages: true, seen: finishes });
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

// Detached holders are short lived. The lease pins the source geometries and
// materials they share with live instances, never hundreds of scene nodes.
export async function prepareAdventureSector(owner, sectorId, {
  isActive = () => true, yieldToMain = yieldToBrowser,
  approach = false, lease = null,
  prepare = admit,
} = {}) {
  const { state, scene } = owner;
  const started = performance.now();
  const slot = approach ? '_nextAdventureSector' : '_adventureSector';
  const prior = owner[slot];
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
  if (!adopt) {
    const assets = lease;
    lease = { ...assets, release(reason) {
      hulls.release();
      hulls.stock.clear();
      for (const root of encounter) root.userData.disposeSolstice();
      encounter.length = 0;
      for (const material of wreckMaterials.values()) material?.dispose();
      wreckMaterials.clear();
      return assets.release(reason);
    } };
  }
  const report = { sectorId, approach, requested: 0, prepared: 0, carried: 0, missing: [], ms: 0, pending: true };
  const prepared = adopt ? incoming.prepared : new Set();
  const sector = owner[slot] = { lease, report, prepared, wreckMaterials, hulls, properties: owner.renderer?.properties };
  const history = state.render.sectorAdmissions ||= [];
  if (history.length >= 32) history.shift();
  history.push(report);
  const active = () => (owner[slot] === sector || (sector.adopted && owner._adventureSector?.lease === lease))
    && isActive() && lease.isActive();
  const pace = createSlicedYield(yieldToMain, { sliceMs: 4 });
  const warm = createOpeningStandInWarmSubject();
  try {
    // A crossing adopts the in-flight lease. Only newly published fits,
    // dropped cargo or wrecks outside the predicted cast need another pass.
    if (adopt) await incoming.ready;
    if (!active()) return report;
    const finishes = new Set();
    const cast = adventureSectorRequests(state, sectorId);
    const requests = cast.filter(spec => !prepared.has(authoredPartCacheKey(spec.url, spec.slot)));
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
      await prepare(owner, subjects, active, pace, finishes);
      if (active()) {
        prepared.add(authoredPartCacheKey(requests[i].url, requests[i].slot));
        report.prepared++;
      }
      await pace();
    }
    if (!approach && active()) await prepareSectorHulls(owner, sector, active, pace);
    return report;
  } finally {
    warm.userData.disposeOpeningWarm();
    report.ms = Math.round(performance.now() - started);
    report.pending = false;
    report.superseded = !active();
    if (report.superseded && !sector.adopted) lease.release('sector-superseded');
    prior?.lease.release('sector-departed');
  }
}
