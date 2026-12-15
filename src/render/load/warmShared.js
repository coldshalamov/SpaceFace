// Shared by speculative warm paths and the renderer's live admission and teardown code.
import { playerEntityForRenderState } from '../runtime/residencyAdmissionQueries.js';
import { fractureFragmentFilesForDef, wreckPackagedFile } from '../visualFactory.js';
import { packagedPropSpec } from '../visualOverrides.js';
import {
  collectFirstFlightCookEntities,
  preloadAuthoredAssetsForEntity,
  wholeShipVisualForEntity,
  tradeHubOverlayFileForEntity,
  resolve19305CensusAEntityPackagedFile,
  resolvePlaceFileForEntity,
  authoredPayloadFileForEntity,
  authoredPayloadSlotForEntity,
  PART_LIBRARY_CONTRACT,
} from '../partsLibrary.js';
import { hasExplicitAuthoredPayloadPresentation } from '../../core/presentationAdmission.js';
import { WHOLE_SHIP_LOD_RUNTIME_DEMOTION, shipMayStepDown } from '../wholeShipLodPolicy.js';
import { scriptedOnboardingRosterRows } from '../scriptedOnboardingRoster.js';
import { loadAuthoredPart } from '../assetLoader.js';
import { FOUNDRY_ARENA_ID } from '../../data/survivalArenas.js';
import { warmHullHitFlash } from '../hullHitFlash.js';
import { SWARM_RULESET } from '../../data/swarmMode.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { stormWarn } from '../rendererShared.js';

/**
 * The packaged file a non-ship decodes for its authored body, or null when the entity has no
 * packaged presentation: wrecks resolve through wreckPackagedFile (hulk then aftermath piece),
 * payload/beacon/explicit-prop entities through packagedPropSpec.
 */
export function packagedDecodeFileForEntity(entity) {
  if (!entity || entity.alive === false) return null;
  try {
    if (hasExplicitAuthoredPayloadPresentation(entity)) {
      return { file: authoredPayloadFileForEntity(entity), slot: authoredPayloadSlotForEntity(entity) };
    }
    if (entity.type === 'wreck') {
      const file = wreckPackagedFile(entity);
      return file ? { file, slot: 'place' } : null;
    }
    const spec = packagedPropSpec(entity);
    if (spec && spec.file) return { file: spec.file, slot: spec.slot || 'place' };
    // Deployables and mid-flight dressing materializations (drones, gate stations, claim
    // outposts, site relays, POIs) never emit entity:spawned and resolve no packaged prop —
    // without the census/place resolvers they decode cold at admission and pop in.
    const censusFile = resolve19305CensusAEntityPackagedFile(entity);
    if (censusFile) return { file: censusFile, slot: 'place' };
    // resolvePlaceFileForEntity self-gates (no explicit authored mapping → null), so any
    // type may claim a packaged file — authored-geology asteroids, anomaly rows, and
    // dressing materializations all decode through the runway rather than cold at wrap.
    const placeFile = resolvePlaceFileForEntity(entity);
    if (placeFile) return { file: placeFile, slot: 'place' };
    return null;
  } catch (_) {
    return null;
  }
}

export function warmPackagedEntityDecode(owner, entity, resolvedOverride = null, admissionVisible = false, sectorIdOverride) {
  const state = owner && owner.state;
  const renderer = owner && owner.renderer;
  if (!state || !renderer || !entity) return Promise.resolve();
  const files = owner._decodeRunwayPackagedFiles || (owner._decodeRunwayPackagedFiles = new Set());
  const resolved = resolvedOverride || packagedDecodeFileForEntity(entity);
  // A trade hub's authored gate loads TWO place files — the hub base and its faction overlay
  // (authoredUpgradeAssetRequests already decodes both at queue time). Without the overlay
  // here the envelope/census warms cover only the base and the gate still waits on it.
  let overlayResolved = null;
  try {
    const overlayFile = entity && tradeHubOverlayFileForEntity(entity);
    if (overlayFile && (!resolved || resolved.file !== overlayFile)) {
      overlayResolved = { file: overlayFile, slot: 'place' };
    }
  } catch (_) { overlayResolved = null; }
  if (!resolved || !resolved.file) return Promise.resolve();
  if (overlayResolved) {
    const overlayKey = `${overlayResolved.slot}::${overlayResolved.file}`;
    if (!files.has(overlayKey)) {
      files.add(overlayKey);
      const releaseRoot = (PART_LIBRARY_CONTRACT && PART_LIBRARY_CONTRACT.releaseRoot)
        || 'assets/ships/release/parts/';
      const overlaySectorId = sectorIdOverride !== undefined
        ? sectorIdOverride
        : (state.world && state.world.currentSectorId) || null;
      Promise.resolve(loadAuthoredPart(`${releaseRoot}${overlayResolved.file}`, {
        renderer,
        slot: overlayResolved.slot,
        optional: true,
        residencyRole: 'packaged-decode-runway',
        sectorId: overlaySectorId,
        admissionVisible,
      })).catch(() => {}).finally(() => {
        files.delete(overlayKey);
      });
    }
  }
  const key = `${resolved.slot}::${resolved.file}`;
  const releaseRoot = (PART_LIBRARY_CONTRACT && PART_LIBRARY_CONTRACT.releaseRoot)
    || 'assets/ships/release/parts/';
  const sectorId = sectorIdOverride !== undefined
    ? sectorIdOverride
    : (state.world && state.world.currentSectorId) || null;
  if (files.has(key)) {
    // The in-flight decode was posted at this lane's class; a glass-visible re-request joins it
    // so loadAuthoredPart's deadlineJoin re-grades the shared task's remaining tail visible.
    if (admissionVisible === true) {
      Promise.resolve(loadAuthoredPart(`${releaseRoot}${resolved.file}`, {
        renderer,
        slot: resolved.slot,
        optional: true,
        residencyRole: 'packaged-decode-runway',
        sectorId,
        admissionVisible: true,
      })).catch(() => {});
    }
    return Promise.resolve();
  }
  files.add(key);
  // The key only dedupes the in-flight window — it is deleted on settle so a transient
  // failure or a later eviction never poisons re-warm for the rest of the session
  // (loadAuthoredPart's own cache/residency dedupe still suppresses concurrent duplicates).
  return Promise.resolve(loadAuthoredPart(`${releaseRoot}${resolved.file}`, {
    renderer,
    slot: resolved.slot,
    optional: true,
    residencyRole: 'packaged-decode-runway',
    sectorId,
    admissionVisible,
  })).catch(() => {}).finally(() => {
    files.delete(key);
  });
}

/**
 * A kill wreck is the victim's own whole-ship GLB — decoded under the 'place' slot, which the
 * hull's 'hull'-slot decode never produces. Every runway-decoded ship is killable, so warm its
 * resolved hulk file alongside the hull plan; file dedupe keeps the extra work to one 'place'
 * decode per unique hull family per sector. Survival rosters already cover their own hulks via
 * hulkExemplarSpecsForShips — this is the open-world/ambient coverage.
 */
export function warmKillHulkDecode(owner, entity, sectorIdOverride) {
  const state = owner && owner.state;
  const renderer = owner && owner.renderer;
  if (!state || !renderer || !entity || entity.type !== 'ship') return;
  const files = owner._decodeRunwayHulkFiles || (owner._decodeRunwayHulkFiles = new Set());
  let file = null;
  try { file = (wholeShipVisualForEntity(entity, { requiredWholeShip: true }) || {}).file; }
  catch (_) { file = null; }
  const releaseRoot = (PART_LIBRARY_CONTRACT && PART_LIBRARY_CONTRACT.releaseRoot)
    || 'assets/ships/release/parts/';
  const warmFile = (warmFilePath) => {
    if (!warmFilePath || files.has(warmFilePath)) return;
    files.add(warmFilePath);
    loadAuthoredPart(`${releaseRoot}${warmFilePath}`, {
      renderer,
      slot: 'place',
      optional: true,
      residencyRole: 'kill-hulk-decode-runway',
      sectorId: sectorIdOverride !== undefined
        ? sectorIdOverride
        : (state.world && state.world.currentSectorId) || null,
    }).catch(() => {}).finally(() => {
      files.delete(warmFilePath);
    });
  };
  warmFile(file);
  // Overkill fractures tear the hull into authored fragment GLBs on 'place'-slot pieces —
  // slam kills are always on-glass at focal distance, so a hull that carries a fragment
  // table warms those files alongside its whole-ship hulk.
  const defId = entity.data && entity.data.defId;
  for (const fragmentFile of fractureFragmentFilesForDef(defId) || []) {
    warmFile(fragmentFile);
  }
}

/**
 * Continue-route decode runway: the restored save's serialized entities name every ship,
 * station, and packaged body the sector will rematerialize. Warming their authored files the
 * moment the envelope resolves overlaps the whole chunked restore — by the time each spawn
 * fires its ordinary kick, the GLB is already decoded or in flight. Records are durable
 * specs (id space differs from live ids, so the entity-id dedupe does not apply); the
 * loader's url::slot dedupe keeps repeated records to one decode per file.
 */
export function warmSaveEnvelopeEntityDecode(owner, entity, sectorIdOverride) {
  const renderer = owner && owner.renderer;
  if (!renderer || !entity || entity.alive === false || entity.isPlayer === true) return;
  // Stations ride the packaged lane: authoredPreloadPlanForEntity only plans ships, so the
  // ship branch would warm nothing for them while packagedDecodeFileForEntity resolves
  // their census/place file.
  if (entity.type === 'ship') {
    Promise.resolve(preloadAuthoredAssetsForEntity(renderer, entity, {
      residencyRole: 'save-envelope-decode-runway',
      sectorId: sectorIdOverride !== undefined ? sectorIdOverride : null,
    })).catch(() => {});
    warmKillHulkDecode(owner, entity, sectorIdOverride);
    return;
  }
  if (packagedDecodeFileForEntity(entity)) {
    Promise.resolve(warmPackagedEntityDecode(owner, entity, null, false, sectorIdOverride)).catch(() => {});
  }
}

// Swarm warm coverage stays claimed only on a terminal outcome: the kick
// demonstrably produced the warmed family ('authored*', a semantic fallback, a
// settled procedural body) or proved the request itself terminally malformed —
// 'invalid-upgrade-request' means a retry resolves identically. 'unavailable' is
// NOT claimed: loadPart resolves null for every swallowed class (transient
// decode/fetch failures and the warm's own deadline killing its consumers mint
// the same verdict as a genuinely missing GLB), so claiming it pins coverage on
// an archetype that never warmed for the whole run. Releasing it re-kicks at
// the bounded retry cadence instead — the boundary vocabulary already treats
// 'unavailable' as retry-eligible (AUTHORED_ADMISSION_RETRY_MAX), and a truly
// absent file's re-kick is a fast fetch failure, not a decode. Every other
// settle — refusal classes, lifecycle aborts, stall verdicts, statuses minted
// after this list — means the row never warmed, so it releases toward a bounded
// re-warm instead of pinning coverage on the in-round compose the warm exists
// to pre-pay.
const SWARM_WARM_CLAIMED_OUTCOMES = new Set([
  'completed',
  'shell-ready',
  'procedural-settled',
  'invalid-upgrade-request',
  // The terminal authoredAssetState values a successful packaged upgrade resolves
  // with — the only 'authored*' strings that mean the boundary really warmed. The
  // prefix class also captured transient/cancelled/failure states minted under the
  // same vocabulary ('awaiting-authored-admission', 'authored-upgrade-request-threw')
  // whose coverage must release toward a re-warm.
  'authored',
  'authored-prepared',
  'authored-with-cleanup-error',
]);

export const swarmWarmOutcomeClaims = (status) => {
  if (status === true) return true;
  if (typeof status !== 'string') return false;
  return SWARM_WARM_CLAIMED_OUTCOMES.has(status)
    || status.startsWith('same-semantic-fallback');
};

export function stampCanonicalSurfaceProgramKeys(root) {
  if (!root) return root;
  canonicalizeObjectSurfaceProgramKeys(root);
  if (!root.userData) root.userData = {};
  root.userData.spacefaceProgramKeyCanonicalized = true;
  return root;
}

export function requestAuthoredUpgrade(mesh, renderer, scene, options = {}) {
  const request = mesh && mesh.userData && mesh.userData.requestAuthoredUpgrade;
  if (typeof request !== 'function') return Promise.resolve({ status: 'no-authored-upgrade' });
  try {
    return Promise.resolve(request(renderer, scene, options)).then((result) => {
      // Compose clones packed-ORM materials after the first bind. Re-stamp family keys
      // so the upgraded hull compiles one program instead of one UUID per paint.
      stampCanonicalSurfaceProgramKeys(mesh);
      // The committed authored body replaced the meshes the bind-time flash warm saw. Re-warm
      // the new hierarchy here, off the combat path, so its first hit clones nothing.
      warmAuthoredHullHitFlash(mesh);
      return result;
    });
  } catch (error) {
    stormWarn('authoredUpgradeRequest', '[render] authored asset upgrade request failed', error);
    return Promise.resolve({ status: 'authored-upgrade-request-threw', error });
  }
}

function warmAuthoredHullHitFlash(mesh) {
  const data = mesh && mesh.userData;
  if (!data || (data.presentationEntityType !== 'ship' && data.presentationEntityType !== 'drone')) return;
  try { warmHullHitFlash(mesh); } catch (_) { /* the flash re-warms on its own first hit */ }
}

export function foundryCourse(run) {
  return run?.ruleset === SWARM_RULESET && run.arenaId === FOUNDRY_ARENA_ID && run.telemetry?.circuit == null;
}

/**
 * PQ-210.00 — the survival player hull as a warm exemplar. The player entity spawns at the
 * flight transition (its mesh mounts after the first-paint mesh-defer release), so no live
 * boundary exists for any cook-time settle to admit. The authored selection is still fully
 * determined by state.player.ownedShips[activeShipIndex] — the same source bootstrapScene
 * reads — so an exemplar built from that record composes the identical whole-ship file and
 * program family behind the shell. Once the live mesh exists, its own boundary already owns
 * that compose; warming a second exemplar duplicates the same whole-ship pipeline admission.
 */
export function crucibleLivePlayerShipHasMeshBoundary(state) {
  const live = playerEntityForRenderState(state);
  return !!(live && live.type === 'ship' && live.data && live.data.defId
    && (live.mesh || state?.render?.meshes?.get?.(live.id)));
}

export function cruciblePlayerShipExemplarSpec(state) {
  const live = playerEntityForRenderState(state);
  if (live && live.type === 'ship' && live.data && live.data.defId) {
    if (crucibleLivePlayerShipHasMeshBoundary(state)) return null;
    return {
      ...live,
      id: 'crucible-warm:ship:player',
      pos: { x: 0, y: 0, z: 0 },
      prevPos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
    };
  }
  const owned = state && state.player && Array.isArray(state.player.ownedShips)
    ? state.player.ownedShips[state.player.activeShipIndex]
    : null;
  const defId = owned && owned.defId;
  if (!defId) return null;
  return {
    id: 'crucible-warm:ship:player',
    type: 'ship',
    team: 0,
    isPlayer: true,
    factionId: 'faction_free',
    radius: 8,
    pos: { x: 0, y: 0, z: 0 },
    prevPos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: 0,
    alive: true,
    flags: {},
    data: {
      defId,
      factionId: 'faction_free',
      team: 0,
      lootTableId: null,
      fittings: Array.isArray(owned.fittings) ? owned.fittings : [],
      appearance: owned.appearance || null,
      livingHull: owned.livingHull || null,
    },
  };
}

export function normalizeWarmHullFile(file) {
  return String(file || '').replace(/\\/g, '/').split(/[?#]/, 1)[0].replace(/^.*\/parts\//, '');
}

/**
 * The whole-ship files a scoped ship-exemplar cohort can actually resolve — each spec's live
 * selection (hostile id -> silhouette -> assetRef -> trafficRole -> defId, faction kits included)
 * plus the LOD2 stand-in and any LOD1 an ordinary hostile can select. Keys are normalized
 * 'wholeships/x.glb' paths matching the explicit decode list's
 * file strings and finish()'s normalizeFile(url) output.
 */
export function warmHullFilesForSpecs(specs) {
  const files = new Set();
  for (const spec of specs || []) {
    let visual = null;
    try { visual = wholeShipVisualForEntity(spec); }
    catch (_) { visual = null; }
    if (!visual || !visual.file) continue;
    files.add(normalizeWarmHullFile(visual.file));
    const family = visual.lodFamily;
    // The cold stand-in can use LOD2. LOD1 is only selected by the ordinary hostile controller.
    const siblings = WHOLE_SHIP_LOD_RUNTIME_DEMOTION === true
      && shipMayStepDown(spec)
      ? [family && family.lod1, family && family.lod2]
      : [family && family.lod2];
    for (const sibling of siblings) {
      if (sibling) files.add(normalizeWarmHullFile(sibling));
    }
  }
  return files;
}

// Ordinary Adventure has a smaller, deterministic opening cast than the Crucible roster.  Keep
// the bounded warm's hull set on the same sources that own that picture: the current first-flight
// cook entities, the two fixed embark flyby bodies, the starter/player hull, and the scripted
// onboarding roster that _prefetchEmbarkVisuals warms during the embark dwell.  The generic
// spawnable catalog is intentionally excluded here; it belongs to the explicit Crucible/Swarm
// roster warm and the armory dwell, not an ordinary opening.
// Reuse this cast for both the file inventory and the exact livery of each body.
export function openingWarmShipSpecsForState(state) {
  const specs = [];
  try {
    specs.push(...collectFirstFlightCookEntities(state));
  } catch (_) {
    // The opening warm is best-effort; the live first-flight cook remains authoritative when a
    // partially prepared state cannot be enumerated yet.
  }
  const playerSpec = cruciblePlayerShipExemplarSpec(state);
  if (playerSpec) specs.push(playerSpec);
  specs.push(
    {
      id: 'opening-warm:ship:kestrel',
      type: 'ship',
      alive: true,
      factionId: 'faction_free',
      data: { defId: 'ship_kestrel' },
    },
    {
      id: 'opening-warm:ship:wasp',
      type: 'ship',
      alive: true,
      factionId: 'faction_reavers',
      data: { defId: 'ship_wasp' },
    },
    {
      id: 'opening-warm:ship:mule',
      type: 'ship',
      alive: true,
      factionId: 'faction_free',
      data: { defId: 'ship_mule' },
    },
    {
      id: 'opening-warm:ship:hawser',
      type: 'ship',
      alive: true,
      factionId: 'faction_free',
      data: { defId: 'ship_hawser' },
    },
  );
  for (const row of scriptedOnboardingRosterRows()) {
    if (!row || typeof row.archetype !== 'string' || !row.archetype) continue;
    specs.push({
      id: `opening-warm:roster:${row.archetype}`,
      type: 'ship',
      alive: true,
      factionId: row.factionId || null,
      data: { lootTableId: row.archetype },
    });
  }
  return specs;
}
