// Shared by speculative warm paths and the renderer's live admission and teardown code.
import { playerEntityForRenderState } from '../runtime/residencyAdmissionQueries.js';
import { wreckPackagedFile } from '../visualFactory.js';
import { packagedPropSpec } from '../visualOverrides.js';
import { HULL_HALF_FILES } from '../../data/hullHalves.js';
import {
  authoredPreloadPlanForEntity, authoredReadmissionStatus,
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
import { authoredPartCacheKey, loadAuthoredPart, peekSettledAuthoredEntries } from '../assetLoader.js';
import { FOUNDRY_ARENA_ID } from '../../data/survivalArenas.js';
import { warmHullHitFlash } from '../hullHitFlash.js';
import { SWARM_RULESET } from '../../data/swarmMode.js';
import { canonicalizeObjectSurfaceProgramKeys } from '../illustratedSurface.js';
import { afterPresent } from '../../core/pacedSlice.js';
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

// A warm may be reused only by the same renderer, device generation and sector.
export function warmRequestScope(owner, extra = null) {
  const state = owner && owner.state;
  return {
    renderer: (owner && owner.renderer) || null,
    rendererGeneration: owner && owner._rendererGeneration != null ? owner._rendererGeneration : null,
    contextRestoreSeq: state && state.contextRestoreSeq != null ? state.contextRestoreSeq : null,
    extra: extra || null,
  };
}

function warmScopeMatches(entryScope, scope, sectorId, entrySectorId) {
  if (!entryScope || entryScope.renderer !== scope.renderer
    || entryScope.rendererGeneration !== scope.rendererGeneration
    || entryScope.contextRestoreSeq !== scope.contextRestoreSeq) return false;
  if ((entrySectorId ?? null) !== (sectorId ?? null)) return false;
  const a = entryScope.extra;
  const b = scope.extra;
  if (a || b) {
    if (!a || !b) return false;
    for (const k of Object.keys(b)) if (a[k] !== b[k]) return false;
  }
  return true;
}

// The loader owns decoded records and drops their exact slot+URL entry on release or
// eviction. Never pin those records in a second promise cache or infer residency from a
// past success. Checking the requested keys is independent of the total cache size.
function existingWarmRequest(ledger, key, scope, sectorId) {
  const entry = ledger?.get(key);
  if (!entry || !warmScopeMatches(entry.scope, scope, sectorId, entry.sectorId)) return null;
  if (entry.settled && entry.assetKeys
      && peekSettledAuthoredEntries(scope.renderer, entry.assetKeys).length !== entry.assetKeys.length) {
    ledger.delete(key);
    return null;
  }
  return entry;
}

export function hasSharedWarmRequest(owner, ledgerName, key, options = {}) {
  return !!existingWarmRequest(owner?.[ledgerName], key, warmRequestScope(owner, options.scopeExtra), options.sectorId);
}

// Speculative callers need completion, never the record itself. A failed preparation
// can be retried, and a late result cannot delete a newer generation's request.
export function sharedWarmRequest(owner, ledgerName, key, makeRequest, options = {}) {
  const { sectorId = null, scopeExtra, assetKeys, onSharedInflight } = options;
  const ledger = owner[ledgerName] ??= new Map();
  const scope = warmRequestScope(owner, scopeExtra);
  const existing = existingWarmRequest(ledger, key, scope, sectorId);
  if (existing) {
    if (!existing.settled) onSharedInflight?.();
    return existing.promise;
  }
  const entry = { scope, sectorId, assetKeys, settled: false, promise: null };
  ledger.set(key, entry);
  entry.promise = (async () => {
    let ok = false;
    try {
      const value = await makeRequest();
      ok = value != null && value !== false;
    } catch { /* A later warm may retry a failed speculative load. */ }
    entry.settled = true;
    if (!ok && ledger.get(key) === entry) ledger.delete(key);
    return ok;
  })();
  return entry.promise;
}

function releasePartUrl(file) {
  return (PART_LIBRARY_CONTRACT.releaseRoot || 'assets/ships/release/parts/') + file;
}

// Count a wave start only for a new preparation. Use the same slot+URL keys as
// loadAuthoredPart so an eviction of any fitted part uncovers the whole plan.
export function warmShipPreloadRequest(owner, entity, { residencyRole, sectorId = null } = {}) {
  const renderer = owner.renderer;
  const make = () => preloadAuthoredAssetsForEntity(renderer, entity, { residencyRole, sectorId });
  let assetKeys;
  try {
    const plan = authoredPreloadPlanForEntity(entity);
    assetKeys = Object.entries(plan).flatMap(([slot, files]) =>
      files.map((file) => authoredPartCacheKey(releasePartUrl(file), slot))).sort();
  } catch { /* Let the loader handle plans without a stable key. */ }
  if (!assetKeys?.length) {
    Promise.resolve().then(make).catch(() => {});
    return true;
  }
  const key = assetKeys.join('|');
  if (hasSharedWarmRequest(owner, '_warmShipPreloadLedger', key, { sectorId })) return false;
  sharedWarmRequest(owner, '_warmShipPreloadLedger', key, make, { sectorId, assetKeys });
  return true;
}

export function warmPackagedEntityDecode(owner, entity, resolvedOverride = null, admissionVisible = false, sectorIdOverride) {
  const state = owner && owner.state;
  const renderer = owner && owner.renderer;
  if (!state || !renderer || !entity) return Promise.resolve();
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
  const sectorId = sectorIdOverride !== undefined
    ? sectorIdOverride
    : (state.world && state.world.currentSectorId) || null;
  // A visible join asks the loader to promote the remaining decode work.
  const decode = (file, slot, visible) => {
    const url = releasePartUrl(file);
    const make = () => loadAuthoredPart(url, {
      renderer, slot, optional: true, residencyRole: 'packaged-decode-runway',
      sectorId, admissionVisible: visible,
    });
    return sharedWarmRequest(owner, '_decodeRunwayPackagedFiles', `${slot}::${file}`, make, {
      sectorId,
      assetKeys: [authoredPartCacheKey(url, slot)],
      onSharedInflight: visible ? () => { make().catch(() => {}); } : null,
    });
  };
  if (overlayResolved) decode(overlayResolved.file, overlayResolved.slot, admissionVisible);
  return decode(resolved.file, resolved.slot, admissionVisible);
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
  let file = null;
  try { file = (wholeShipVisualForEntity(entity, { requiredWholeShip: true }) || {}).file; }
  catch (_) { file = null; }
  const sectorId = sectorIdOverride !== undefined
    ? sectorIdOverride
    : (state.world && state.world.currentSectorId) || null;
  if (!file) return;
  // A ship that parts in two needs its halves as soon as it needs its wreck.
  for (const body of [file, ...(HULL_HALF_FILES[file] || [])]) {
    const url = releasePartUrl(body);
    sharedWarmRequest(owner, '_decodeRunwayHulkFiles', body, () => loadAuthoredPart(url, {
      renderer, slot: 'place', optional: true, residencyRole: 'kill-hulk-decode-runway', sectorId,
    }), { sectorId, assetKeys: [authoredPartCacheKey(url, 'place')] });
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
    // Ledgered by preload-plan signature: envelope records, embark stubs and the wave runway
    // naming the same authored files join one preparation instead of re-posting the plan.
    warmShipPreloadRequest(owner, entity, {
      residencyRole: 'save-envelope-decode-runway',
      sectorId: sectorIdOverride !== undefined ? sectorIdOverride : null,
    });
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

// A slow frame can revisit the same visible boundary before its callback runs.
// Share one request through completion. A loading model can earn a promotion,
// but settled models and procedural meshes have no upgrade to schedule.
const visibleUpgrades = new WeakMap();
export function canUpgradeBoundary(mesh) {
  const data = mesh?.userData;
  return typeof data?.requestAuthoredUpgrade === 'function'
    && (data.authoredAssetState === 'loading' || authoredReadmissionStatus(data.authoredAssetState));
}

export function queueVisibleUpgrade(mesh, signal, run) {
  const active = visibleUpgrades.get(mesh);
  const epoch = mesh.userData.admissionEpoch;
  if (active && active.signal === signal && active.epoch === epoch) return active.work;
  const entry = { signal, epoch };
  visibleUpgrades.set(mesh, entry);
  const current = () => visibleUpgrades.get(mesh) === entry;
  const release = () => { if (current()) visibleUpgrades.delete(mesh); };
  entry.work = afterPresent({ signal, priority: 2, maxWaitMs: 48, run,
    isCurrent: () => current() && mesh.parent && mesh.userData.admissionEpoch === epoch && canUpgradeBoundary(mesh),
  });
  entry.work.then(release, error => {
    release();
    stormWarn('authored-upgrade-visible', '[render] visible upgrade failed', error);
  });
  return entry.work;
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
