// Adventure uses the same sector manifest as jump-charge prefetch. A decoded
// package alone does not own a GPU picture. Lease its actual buffers and bind
// its materials against the flight target before releasing the transition.
import { Group, InstancedMesh } from 'three';
import { buildSolsticeVisual } from '../characters/solsticeModel.js';
import { createAuthoredAssetLease, authoredPartCacheKey } from '../assetLoader.js';
import { collectSectorCastSpecs, resolveSectorCastItemLoadSpec } from '../sectorArchetypeBank.js';
import {
  authoredPayloadFileForEntity, authoredPayloadSlotForEntity, authoredPrewarmRequestsForEntities,
  spawnablePackagedBodyPrewarmFiles,
} from '../partsLibrary.js';
import { instantiatePackagedPrimitivesSteps, wreckPackagedFile } from '../visualFactory.js';
import { createOpeningStandInWarmSubject, lodStandInFor } from '../visualOverrides.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { createSlicedYield, prepareFlightPrograms } from '../pipelineReadiness.js';
import { bindEnvironmentToStandardMaterials, prepareStartupGpuResidency, yieldToBrowser } from '../residencyManager.js';

export function adventureSectorRequests(state, sectorId) {
  const requests = new Map();
  function add(spec) {
    if (!spec) return;
    const key = authoredPartCacheKey(spec.url, spec.slot);
    if (!requests.has(key)) requests.set(key, spec);
  }
  const cast = collectSectorCastSpecs(state, sectorId);
  for (const item of cast.items) add(resolveSectorCastItemLoadSpec(item));
  // The manifest enumerates possible spawns. A restore can also bring a fitted
  // ship, a specific wreck, an overlay or a non-default pod across a border.
  const live = [];
  function collect(rows) {
    for (const entity of rows || []) {
      if (!entity || entity.alive === false || entity._noMesh) continue;
      const home = entity.homeSectorId || entity.data?.homeSectorId || entity.data?.sectorId;
      if (entity.id !== state.playerId && home && home !== sectorId) continue;
      live.push(entity);
      if (entity.type === 'wreck') add(resolveSectorCastItemLoadSpec(wreckPackagedFile(entity)));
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

async function admit(owner, subjects, isActive, pace) {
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
  const result = await prepareFlightPrograms(renderer, owner._renderGraph.sceneTarget, cam.obj, scene, layouts, {
    isActive, yieldToMain: pace,
    upload: () => prepareStartupGpuResidency(renderer, subjects, {
      isActive, yieldToMain: pace, includeGeometry: true, includeEmpty: true, adoptCurrentTextureUploads: true,
    }),
  });
  if (isActive() && (result.skipped || !result.buffers || result.buffers.partial || result.buffers.geometryResidency?.partial)) {
    throw new Error('Adventure sector upload incomplete');
  }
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
  if (!adopt) {
    const assets = lease;
    lease = { ...assets, release(reason) {
      for (const root of encounter) root.userData.disposeSolstice();
      encounter.length = 0;
      return assets.release(reason);
    } };
  }
  const report = { sectorId, approach, requested: 0, prepared: 0, carried: 0, missing: [], ms: 0, pending: true };
  const prepared = adopt ? incoming.prepared : new Set();
  const sector = owner[slot] = { lease, report, prepared, properties: owner.renderer?.properties };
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
      await prepare(owner, picture ? [holder, picture] : [holder], active, pace);
      if (active()) {
        prepared.add(authoredPartCacheKey(requests[i].url, requests[i].slot));
        report.prepared++;
      }
      await pace();
    }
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
