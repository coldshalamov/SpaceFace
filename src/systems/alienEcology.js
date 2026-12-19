// src/systems/alienEcology.js — Vethari-linked ecology runtime library (doc 08).
// NOT a registered system: world.js owns the state field, the materialize call in
// _spawnDressing, the tick call in update(), and the bus subscriptions in init().
// Everything here is a plain function taking the world instance (or sim state) explicitly.
//
// Cadence: materialize on sector dressing (FULL tier only), tick every world.update (60 Hz
// fixed), persist via world.serialize field `alienEcology`.
//
// Phase 5+ (roadmap AE-050..079): extended species grammar (stimulus vocabulary, strain
// memory priors, carrier rupture, migration routes, capture latch, scan anatomy), dressing
// by contamination band, phantom scanner contacts, ship exposure, ecology mission offers.

import {
  ALIEN_SITES,
  ALIEN_STRAINS,
  alienSitesForSector,
  alienStrainById,
  ecologyMissionsForSite,
  planAmbientGrowth,
  planFaunaCast,
  planInfestationModules,
  planPhantomContacts,
  pointContaminationAt,
  buildShepherdBySite,
  recordContaminationKnowledge,
  scannerBiologyLabel,
  EXPOSURE_MODEL,
  DEEP_FILTER_GATE,
  DOMAIN_THRESHOLD,
  WREN_RECOGNITION,
  LIVE_SPECIMEN_CMDTY,
  LURE_BURN_S,
  FIELD_LANGUAGE,
  FOOD_WEB,
  FAUNA_DROPS,
  SUPPRESSION_DROPS,
  RIPENING,
  pickEcologyEncounter,
  EVIDENCE_TABLE,
  SETPIECE_DEFS,
  setpieceById,
  NURSERY_CLAIM_CREW,
  grantAlienUnique,
} from '../data/alienEcology.js';
import {
  carrierSpecies, faunaSpeciesById, faunaScanFlinch, faunaWeaponScatter,
  faunaDebrisPile, faunaWakeLeadsHunter, faunaRepairYank, faunaVentFeeds,
  faunaOrchardFogName, faunaBellInReach, faunaPreysOn, faunaOutruns, FAUNA_SPECIES,
} from '../data/alienFauna.js';
import { resolveFaunaApproachDrive } from '../data/faunaMotionRead.js';
import { Masks } from '../core/entity.js';
import { syncDerivedPhysicsMass, queuePhysicsImpulse, resolvePhysicsBodySpec, defaultMass } from '../core/physicsAuthority.js';
import { holdImpulseProvenance } from '../combat/impulseKernel.js';
import { faunaFamilyId, faunaFamily } from '../data/discoveryPresentation.js';
import { tickDiscoverySound } from './discoverySound.js';
import { noteHeatTrial } from '../data/heatProximityTrial.js';
import { normalizeFoodWeb, stepFoodWeb } from '../data/faunaFoodWeb.js';
import { queuePlayerImpulse } from './plants/playerImpulse.js';
import { echoApplies, stepEchoIndex, ECHO_REACH } from '../data/faunaRouteEcho.js';
import { HUMAN_DOCK_CHART, chartPlace } from '../data/routeChart.js';
import { copyLifeRead, lifeSampleFromSite, readSiteLife } from '../data/siteLifeRead.js';
import { racingCorridorSceneryShift } from '../world/racingCorridor.js';
import { WRECK_SITE_ID, stepWreckSuccession } from '../data/wreckSuccession.js';
import {
  COLLAR_SITE_ID, collarCause, stepCollarService, useCollarService,
} from '../data/collarService.js';
import { HEAT_SITE_ID, stepWasteHeat, setWasteHeat, wasteHeatMotionMult } from '../data/wasteHeat.js';
import {
  LURE_FILAMENT, LURE_RESIN, LURE_SHOWN, LURE_SITE_ID, copyHeatDerivative, heatLureRecipe,
} from '../data/heatLure.js';
import {
  COPY_POS, COPY_REACH, COPY_SECTOR_ID, copySurveySale, surveyCopyOffer,
} from '../data/surveyCopy.js';
import { suppressionFieldAt, MACHINE_SITES, advanceMachineProtocol } from '../data/precursorMachines.js';
import { shepherdFieldAt } from './precursorMachines.js';
import { insertDressingRow, dropDressingRow, markDressingRowPoseDirty } from '../world/dressingTable.js';
import { markAuxRowDirty } from '../world/auxRowJournal.js';
import { captureClosedRefineryProps, reconcileClosedRefineryProps, registerClosedRefineryProp } from './closedRefineryProps.js';
import { castCompostDecoy, soundCompostShell } from '../missions/compostArrivalScene.js';
import { scanCinderFilament } from '../missions/cinderRoute.js';
import { scanFurnaceCable } from '../missions/furnaceWorksiteRuntime.js';
import { materializePlayerHullEcho, handlePlayerHullEchoEvent, tickPlayerHullEcho,
  playerHullEchoReadout } from '../world/playerHullEcho.js';
import { entityIndexVersion, entityIndexLaneVersion, indexedTypeScan, bumpCollidesFlipEpoch } from '../world/livingWorldViews.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { queryTypes } from '../core/entityQuery.js';
import { fittedModuleDefs } from '../core/fittedModules.js';
import { addCargo, removeCargo, sellableCargoQuantity } from './cargo.js';
import { dockIntentStatus } from '../core/dockIntent.js';
import { commodityIsBiohazard, COMMODITY_BY_ID } from '../data/commodities.js';
import { ALIEN_ECOLOGY_SCHEMA, ensureAlienEcologyState } from '../data/alienEcologyState.js';
import { stationBerthAdmits } from '../data/frontierRumors.js';
import { hasContractsDesk } from '../data/missions.js';
import { VEIL_NURSERY_ID, materializeNurseryDressing, tickVeilNursery,
  handleVeilNurseryEvent, applyNurseryDrive, nurserySiteCenter, veilNurseryMemory,
  nurseryDisturbance } from '../world/veilRayNursery.js';

import { nurseryInitialHabitatOffset, nurseryHabitatGoal } from '../world/veilRayHabitat.js';
import { WARM_FREIGHTER_HOST } from '../data/warmFreighter.js';
import { mapWarmFreighterGrowth } from '../data/warmFreighterLayout.js';
import { isPhysicsBoundWholeHulk } from '../data/wholeShipVisualIdentity.js';

const TWO_PI = Math.PI * 2;
/** fh2-u-shellbacks fix round: a struck shellback stays a curled ball for this many sim seconds. */
const SHELLBACK_CURL_S = 6;
/** The same curl expressed in fixed 60 Hz ticks — the provenance hold below spans the whole curl. */
const SHELLBACK_CURL_TICKS = Math.round(SHELLBACK_CURL_S * 60);
/** Sim seconds a scripted lure point (claim torches, bait-trap beacon) keeps steering fauna. */
const SCRIPTED_LURE_S = 20;

/** F5 — the tether's drumbeat: the wake floor for a 'massline_slam' vibration impulse, in the
 *  emitter's own severity units (relSpeed / crushing). Below a solid hit, a tether touch is
 *  quiet work; at solid-and-worse the seam hears the slam. */
export const MASSLINE_SLAM_WAKE_SEVERITY = 0.55;

/** Membership lanes for the sector fauna cast — members are type 'fauna' only. */
// 'sectorMemberships' joins the latch: a post-append re-home used to leave the
// (laneVersion, sectorId) pair unchanged, so the cache served pre-move membership.
const FAUNA_SCAN_LANES = ['fauna', 'sectorMemberships'];

// R031 roster scratches. Nursery ribs are spawned only as type 'prop'
// (veilRayNursery.js materializeNurseryDressing) and claim-torch fauna only as
// type 'fauna', so a list-order type query plus the original data predicate is
// the same set in the same order as the old entityList walk (entityQuery
// contract: dead members skipped, stale index falls back to the walk).
// Refreshed immediately before every loop that reads it: scatter/toast
// listeners between two reads may spawn, and a fresh query sees them.
const nurseryRibScratch = [];
const claimFaunaScratch = [];

function dist2(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function angleLerp(a, b, t) {
  let d = (b - a) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d < -Math.PI) d += TWO_PI;
  return a + d * Math.min(1, Math.max(0, t));
}

function siteRecord(state, siteId) {
  const ae = ensureAlienEcologyState(state);
  if (!ae.sites[siteId]) {
    ae.sites[siteId] = {
      state: 'dormant',
      // Coherence is its own axis: a bloom after a sever must not restore the relay.
      relaySevered: false,
      objectiveDone: false,
      bloomAt: -1,
      beats: {},
      deadFauna: {},
      // AE-070: authored C baseline + event-driven bump accumulate here.
      siteC: 0,
      // AE-056 interaction buffer: recent ecological signals fauna react to.
      signals: [],
      // Persisted edge/readout flags use explicit booleans so a fresh save and a Continue
      // produce the same site shape.
      scanRevealed: false,
      offerArmed: false,
      offerEmitted: false,
      // AE-130..137: each authored ecology mission emits once — a per-mission ledger.
      offersEmitted: {},
      deepTraceDone: false,
      // SFQ-B078 — nursery claim-crew beat state (persisted; null until the beat arms).
      claimCrew: null,
    };
  }
  if (!ae.sites[siteId].offersEmitted || typeof ae.sites[siteId].offersEmitted !== 'object') {
    ae.sites[siteId].offersEmitted = {};
  }
  return ae.sites[siteId];
}

// AE-121 (G01): a fitted Bio-Spectral Pass resolves BIOLOGICAL signatures one rung further
// up the reveal ladder — the scan head knows what the hull doesn't. Machine/gate readings
// stay on the raw axis; the K-table handshake covers protocol, not biology.
export function effectiveRevelation(state) {
  const ae = ensureAlienEcologyState(state);
  const bonus = fittedModuleDefs(state).reduce(
    (m, d) => Math.max(m, Number(d && d.mods && d.mods.bioScanTier) || 0), 0,
  );
  return Math.min(ae.revelation + bonus, 3);
}

/** A species as the player may name it right now: the taxonomy name only from tier 2 up
 *  (the same ladder the spawn label obeys), otherwise the scanner's generic term. */
function revealedSpeciesName(state, species) {
  if (!species) return 'Unknown organism';
  const tier = effectiveRevelation(state);
  return tier >= 2 && species.name ? species.name : scannerBiologyLabel(tier, species.signature || 'fauna');
}

function fittedFlag(state, key) {
  return fittedModuleDefs(state).some((d) => d && d.mods && d.mods[key] === true);
}

export function setRevelation(state, tier) {
  const ae = ensureAlienEcologyState(state);
  const t = Math.max(0, Math.min(3, Math.trunc(tier)));
  if (t > ae.revelation) ae.revelation = t;
  return ae.revelation;
}

// M24: relocation is an ecology operation, not a teleport of the animals. Coordinates
// are sector-local and duration is simulation seconds of actual substrate travel.
export function relocateAlienEcologySite(world, { siteId, center, duration } = {}) {
  const state = world?.state, site = ALIEN_SITES[siteId];
  if (!state || !site?.nursery || state.world.currentSectorId !== site.sectorId
      || effectiveRevelation(state) < site.requiresRevelation) return { ok: false, reason: 'site-unavailable' };
  if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)
      || !Number.isFinite(duration) || duration <= 0) return { ok: false, reason: 'invalid-move' };
  const ribs = queryTypes(state, 'prop', nurseryRibScratch, 'list').filter(e => e.alive !== false && e.data?.siteId === siteId
    && Number.isInteger(e.data.veilNurseryRib));
  if (ribs.length !== 7) return { ok: false, reason: 'substrate-unavailable' };
  const n = veilNurseryMemory(state);
  if (!n) return { ok: false, reason: 'site-unavailable' };
  const previous = n.relocation;
  if (previous?.move || previous?.tow) {
    return previous.move?.to.x === center.x && previous.move?.to.z === center.z
      ? { ok: true, status: previous.status } : { ok: false, reason: 'move-in-progress' };
  }
  const from = nurserySiteCenter(state, site);
  const distance = Math.hypot(center.x - from.x, center.z - from.z);
  if (distance === 0) return { ok: true, status: previous?.status || 'unchanged' };
  const species = faunaSpeciesById('veil_ray');
  // A stage stays within one mineral-crescent radius and the existing return speed.
  // Starting another before the previous settling period ends also breaks the shelter.
  const scattered = previous?.scattered === true || distance > site.arrivalBands.close / 3
    || distance / duration > species.speed * 0.3 || n.mode !== 'QUIET'
    || !!(previous && previous.status !== 'rehomed');
  const relocation = n.relocation = {
    center: { ...from }, status: scattered ? 'scattered' : 'moving', scattered,
    stages: (previous?.stages || 0) + 1, settleSeconds: 0,
    move: { from: { ...from }, to: { x: center.x, z: center.z }, elapsed: 0, duration },
    scatterAnchors: previous?.scatterAnchors || {},
  };
  if (scattered && !previous?.scattered) {
    scatterNurseryRelocation(world, site, relocation, from);
  }
  return { ok: true, status: relocation.status };
}

function scatterNurseryRelocation(world, site, relocation, from) {
  relocation.scattered = true; relocation.status = 'scattered';
  for (const e of world.state.entityList) {
    const eco = e.data?.ecology;
    if (e.alive === false || eco?.siteId !== site.siteId || eco.aggregate) continue;
    relocation.scatterAnchors[eco.faunaKey] = {
      x: from.x + Math.cos(eco.phase) * site.arrivalBands.mid * 2,
      z: from.z + Math.sin(eco.phase) * site.arrivalBands.mid * 2,
    };
  }
  nurseryDisturbance(world, site, 'relocation', world._toGlobal(from, site.sectorId));
  world.bus?.emit('toast', { text: 'The nursery scatters — the rays abandon the moving shelter.', kind: 'discovery', ttl: 5 });
}

function tickNurseryTow(world, site, rec, fauna, dt) {
  const n = rec.nursery, state = world.state;
  if (!n || n.relocation?.move) return;
  const rib = queryTypes(state, 'prop', nurseryRibScratch, 'list').find(e => e.alive !== false && e.data?.siteId === site.siteId
    && e.data.veilNurseryRib === 0 && e.data.nurseryTowOffset);
  if (!rib) return;
  const origin = world._toGlobal({ x: 0, z: 0 }, site.sectorId), offset = rib.data.nurseryTowOffset;
  const center = { x: rib.pos.x - origin.x - offset.x, z: rib.pos.z - origin.z - offset.z };
  const from = nurserySiteCenter(state, site);
  const dx = center.x - from.x, dz = center.z - from.z, travel = Math.hypot(dx, dz);
  const tethered = state.player?.tether?.active && state.player.tether.targetId === rib.id;
  const speed = Math.hypot(rib.vel?.x || 0, rib.vel?.z || 0);
  let relocation = n.relocation;
  // Native f32 coordinate rounding at rest is not the start of a physical tow.
  if (travel > 1e-6 && (relocation?.tow || speed > 0.05)) {
    if (!relocation?.tow) {
      const previous = relocation;
      relocation = n.relocation = {
        center: { ...from }, status: previous?.scattered ? 'scattered' : 'moving',
        scattered: previous?.scattered === true, stages: (previous?.stages || 0) + 1,
        settleSeconds: 0, scatterAnchors: previous?.scatterAnchors || {},
        tow: { from: { ...from }, distance: 0 },
      };
      if (!relocation.scattered && previous && previous.status !== 'rehomed') {
        scatterNurseryRelocation(world, site, relocation, from);
      }
    }
    relocation.tow.distance += travel;
    if (!relocation.scattered && (travel / dt > faunaSpeciesById('veil_ray').speed * 0.3
        || relocation.tow.distance > site.arrivalBands.close / 3 || n.mode !== 'QUIET')) {
      scatterNurseryRelocation(world, site, relocation, relocation.tow.from);
    }
    relocation.center = center;
    relocation.settleSeconds = 0;
    // Native physics owns the tow rib. Move only the remaining substrate solids;
    // animals retain their normal drive toward the translated shelter anchors.
    // Re-query after any scatter above: its toast/disturbance listeners run
    // before this loop exactly as they ran before the old entityList loop.
    for (const e of queryTypes(state, 'prop', nurseryRibScratch, 'list')) {
      if (e !== rib && e.alive !== false && e.data?.siteId === site.siteId
          && Number.isInteger(e.data.veilNurseryRib)) {
        e.pos.x += dx; e.pos.z += dz; e.physicsSleeping = false;
      }
    }
    bumpCollidesFlipEpoch();
    if (!relocation.scattered) for (const e of fauna) {
      if (e.data.ecology.siteId === site.siteId && !e.data.ecology.aggregate) {
        e.data.ecology.anchor.x += dx; e.data.ecology.anchor.z += dz;
      }
    }
  }
  if (relocation?.tow && !tethered && travel <= 1e-6
      && speed < 0.5) {
    delete relocation.tow;
    relocation.status = relocation.scattered ? 'scattered' : 'settling';
  }
}

function tickNurseryRelocation(world, site, rec, fauna, dt) {
  tickNurseryTow(world, site, rec, fauna, dt);
  const relocation = rec.nursery?.relocation;
  if (!relocation) return;
  const adults = fauna.filter(e => e.data.ecology.siteId === site.siteId && !e.data.ecology.aggregate);
  const move = relocation.move;
  if (move) {
    move.elapsed = Math.min(move.duration, move.elapsed + dt);
    const t = move.elapsed / move.duration;
    const next = { x: move.from.x + (move.to.x - move.from.x) * t,
      z: move.from.z + (move.to.z - move.from.z) * t };
    const dx = next.x - relocation.center.x, dz = next.z - relocation.center.z;
    relocation.center = next;
    // The seven existing solids move; animal positions remain under their drive engine.
    for (const e of queryTypes(world.state, 'prop', nurseryRibScratch, 'list')) {
      if (e.alive !== false && e.data?.siteId === site.siteId && Number.isInteger(e.data.veilNurseryRib)) {
        e.pos.x += dx; e.pos.z += dz; e.physicsSleeping = false;
      }
    }
    if (dx || dz) bumpCollidesFlipEpoch();
    if (!relocation.scattered) for (const e of adults) {
      e.data.ecology.anchor.x += dx; e.data.ecology.anchor.z += dz;
    }
    if (move.elapsed >= move.duration) {
      delete relocation.move;
      relocation.status = relocation.scattered ? 'scattered' : 'settling';
    }
  }
  if (relocation.scattered) {
    for (const e of adults) {
      const anchor = relocation.scatterAnchors[e.data.ecology.faunaKey];
      if (anchor) e.data.ecology.anchor = world._toGlobal(anchor, site.sectorId);
    }
  } else if (!move && !relocation.tow && relocation.status === 'settling') {
    const settled = rec.nursery.mode === 'QUIET' && adults.length > 0 && adults.every(e => {
      const anchor = e.data.ecology.anchor;
      return Math.hypot(e.pos.x - anchor.x, e.pos.z - anchor.z) <= faunaSpeciesById(e.data.ecology.speciesId).preferredR;
    });
    relocation.settleSeconds = settled ? relocation.settleSeconds + dt : 0;
    if (relocation.settleSeconds >= 12) {
      relocation.status = 'rehomed';
      world.bus?.emit('toast', { text: 'The rays have re-homed around the relocated nursery.', kind: 'good', ttl: 5 });
    }
  }
}

// ── Materialization (called from world._spawnDressing tail) ─────────────────────────────────
const warmFreighterLifecycleStates = new WeakSet();
const warmFreighterPendingDressing = new WeakMap();
const warmFreighterGrowthBindings = new WeakMap();
const warmFreighterFitDatum = Object.freeze({
  center: Object.freeze([WARM_FREIGHTER_HOST.assetCenter.x, WARM_FREIGHTER_HOST.assetCenter.y, WARM_FREIGHTER_HOST.assetCenter.z]),
  envelope: WARM_FREIGHTER_HOST.assetSize.x,
});

function cacheWarmFreighterRow(layout, row, activeRow, neutral, localYaw, fit) {
  const c = WARM_FREIGHTER_HOST.assetCenter;
  layout.cache.items.push({ row, activeRow, localYaw,
    x: neutral.pos.x / fit + c.x, y: neutral.height / fit + c.y, z: neutral.pos.z / fit + c.z });
}

function clearWarmFreighterGrowth(world) {
  const state = world.state;
  const cache = warmFreighterGrowthBindings.get(state);
  if (!cache) return;
  if (state.world?.dressing === cache.table) {
    for (const item of cache.items) {
      if (cache.table.byId.get(item.row.id) === item.row) dropDressingRow(state, item.row.id);
    }
  }
  if (cache.active?.dressing) {
    for (const item of cache.items) {
      const index = cache.active.dressing.indexOf(item.activeRow);
      if (index >= 0) cache.active.dressing.splice(index, 1);
    }
  }
  warmFreighterGrowthBindings.delete(state);
  world.helpers?.requestPresentationRebuild?.('warm-freighter-growth-removed');
}

// Re-read the owner's same-life binding; the cached rows are bounded presentation,
// never an independent host or a reason to admit one.
function followWarmFreighterGrowth(world) {
  const state = world.state, cache = warmFreighterGrowthBindings.get(state);
  if (!cache) return;
  const owner = (world.registry || world._registry)?.get?.('aftermathWrecks');
  const binding = owner?.siteWreckBinding?.(WARM_FREIGHTER_HOST.siteId);
  if (!binding || binding.markerId !== cache.markerId || binding.entityId !== cache.entityId
      || binding.occupantGeneration !== cache.generation || state.world.dressing !== cache.table) {
    clearWarmFreighterGrowth(world);
    return;
  }
  const h = binding.host, x = binding.pose.x, z = binding.pose.z, rot = binding.pose.rot;
  const levelHulk = isPhysicsBoundWholeHulk(h);
  const bank = levelHulk ? 0 : h.bank || 0, pitch = levelHulk ? 0 : h.pitch || 0;
  if (x === cache.x && z === cache.z && rot === cache.rot && bank === cache.bank && pitch === cache.pitch) return;
  cache.x = x; cache.z = z; cache.rot = rot; cache.bank = bank; cache.pitch = pitch;
  const cy = Math.cos(rot), sy = Math.sin(rot), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cb = Math.cos(bank), sb = Math.sin(bank), fit = binding.worldScale;
  const center = WARM_FREIGHTER_HOST.assetCenter;
  for (const item of cache.items) {
    const row = item.row;
    if (!row.alive || cache.table.byId.get(row.id) !== row) continue;
    const px = cp * item.x - sp * item.y, py = sp * item.x + cp * item.y;
    const bx = fit * (px - center.x), by = fit * (cb * py - sb * item.z - center.y);
    const bz = fit * (sb * py + cb * item.z - center.z);
    row.pos.x = x + cy * bx - sy * bz;
    row.pos.z = z + sy * bx + cy * bz;
    row.rot = rot + item.localYaw;
    row.data.warmFreighterVisualPose.height = by;
    row.data.warmFreighterVisualPose.bank = bank;
    row.data.warmFreighterVisualPose.pitch = pitch;
    markDressingRowPoseDirty(state, row.id);
    markAuxRowDirty(cache.table, row.id);
  }
}
function retireUnavailableWarmFreighterGrowth(world, owner) {
  if (owner?.siteWreckBinding?.(WARM_FREIGHTER_HOST.siteId)) return;
  // R031: snapshot marker rows first (drop splices rows), drop in forward order.
  for (const row of (world.state?.world?.dressing?.rows || [])
    .filter((r) => r.data?.warmFreighterHostMarkerId === WARM_FREIGHTER_HOST.markerId))
    dropDressingRow(world.state, row.id);
}

/** Current same-life physical host, never the old markerless map projection. */
export function resolveWarmFreighterHost(world, { admit = false } = {}) {
  const owner = (world?.registry || world?._registry)?.get?.('aftermathWrecks');
  if (world?.state && world.bus?.on && !warmFreighterLifecycleStates.has(world.state)) {
    warmFreighterLifecycleStates.add(world.state);
    for (const event of ['aftermathWreck:retired', 'aftermathWreck:completed', 'aftermathWreck:siteUnavailable']) {
      world.bus.on(event, payload => {
        if (payload?.markerId === WARM_FREIGHTER_HOST.markerId) retireUnavailableWarmFreighterGrowth(world, owner);
      });
    }
    world.bus.on('aftermathWreck:spawned', payload => {
      if (payload?.markerId !== WARM_FREIGHTER_HOST.markerId || !owner?.siteWreckBinding?.(WARM_FREIGHTER_HOST.siteId)) return;
      const pending = warmFreighterPendingDressing.get(world.state);
      warmFreighterPendingDressing.delete(world.state);
      if (pending && world.state.world.currentSectorId === WARM_FREIGHTER_HOST.sectorId) {
        materializeAlienEcology(world, pending.sector, pending.active, [pending.site], { dressingOnly: true });
      }
    });
  }
  const binding = admit ? owner?.admitSiteWreck?.(WARM_FREIGHTER_HOST.siteId) : owner?.siteWreckBinding?.(WARM_FREIGHTER_HOST.siteId);
  if (!binding && world?.state) retireUnavailableWarmFreighterGrowth(world, owner);
  return binding || null;
}

/** Shared heat/readout range center: unavailable hosts grant no distant control. */
export function warmFreighterSiteCenter(world) {
  const binding = resolveWarmFreighterHost(world);
  return binding ? { x: binding.pose.x, z: binding.pose.z } : null;
}

// SEED-PC-04 — one ambient drifter for ordinary populated sectors with no alien site.
// Kinematic scenery (collides/physicsBody false — never a combatant), dead-set persisted,
// deterministic off its own seed string so site streams never reshuffle.
function materializeAmbientDrifter(world, sector, active) {
  const state = world.state;
  if (!sector || !sector.id) return;
  if (!Array.isArray(sector.stations) || sector.stations.length === 0) return;
  if (state.run && state.run.kind === 'survival') return;
  const species = Object.values(FAUNA_SPECIES).find((sp) => sp && sp.role === 'drifter');
  if (!species) return;
  const faunaKey = `ambient_drifter:${sector.id}`;
  const rec = siteRecord(state, faunaKey);
  if (rec.deadFauna[faunaKey]) return;
  if (state.entityList.some((e) => e && e.alive !== false && e.data && e.data.ecology
    && e.data.ecology.faunaKey === faunaKey)) return;
  const rng = world.helpers.mulberry32(
    world.helpers.hash32(state.meta && state.meta.seed || 1, sector.id, 'ambient-drifter'));
  // Open pocket: the farthest-from-stations candidate of a small deterministic draw.
  let best = null, bestD = -1;
  for (let i = 0; i < 6; i += 1) {
    const ang = rng() * Math.PI * 2;
    const reach = 1400 + rng() * 1600;
    const cx = Math.cos(ang) * reach, cz = Math.sin(ang) * reach;
    let minD = Infinity;
    for (const st of sector.stations) {
      const sx = Number.isFinite(st.x) ? st.x : (st.pos && st.pos.x) || 0;
      const sz = Number.isFinite(st.z) ? st.z : (st.pos && st.pos.z) || 0;
      const d = Math.hypot(cx - sx, cz - sz);
      if (d < minD) minD = d;
    }
    if (minD > bestD) { bestD = minD; best = { x: cx, z: cz }; }
  }
  const phase = rng() * Math.PI * 2;
  const pos = world._toGlobal(best, sector.id);
  const ent = world.helpers.spawnEntity({
    type: 'fauna',
    pos,
    rot: phase,
    radius: species.radius,
    collides: false,
    physicsBody: false,
    homeSectorId: sector.id,
    // The max rides with the hull: an unlisted hullMax defaults to 1, and a health readout
    // (hull / hullMax) then stays whole until the last point.
    hull: 60,
    hullMax: 60,
    data: {
      name: effectiveRevelation(state) >= 2 ? species.name
        : scannerBiologyLabel(effectiveRevelation(state), species.signature),
      scanLabel: scannerBiologyLabel(effectiveRevelation(state), species.signature),
      scannerSignalKind: 'anomaly',
      strainId: null,
      siteId: faunaKey,
      anatomy: species.anatomy || null,
      role: species.role || null,
      capturable: false,
      beamResist: species.beamResist || 0,
      ecology: {
        speciesId: species.id,
        siteId: faunaKey,
        faunaKey,
        driveState: species.dormant ? 'dormant' : (species.sessile ? 'anchored' : 'drift'),
        driveT: 0,
        anchor: { x: pos.x, z: pos.z },
        phase,
        latency: 0,
        attachTargetId: null,
        migration: null,
        stim: {},
        feedTarget: null,
        disguised: false,
        chainTo: null,
        bornAt: state.simTime || 0,
      },
    },
  });
  if (ent) {
    const ae = ensureAlienEcologyState(state);
    ae.ambientDrifter = { sectorId: sector.id, entityId: ent.id, faunaKey };
    if (active && Array.isArray(active.dressing)) {
      active.dressing.push({ id: ent.id, placeId: null, pos: ent.pos, paletteClass: 'alien' });
    }
  }
}

// The site-less half of the fauna tick: exactly the sector's one ambient drifter, driven
// through the same posture/flee engine as site fauna with a synthetic open-drift site.
function tickAmbientDrifter(world, state, ae, sectorId, player, dt) {
  const ref = ae.ambientDrifter;
  if (!ref || ref.sectorId !== sectorId) return;
  const e = state.entities.get(ref.entityId);
  if (!e || e.alive === false || !e.data || !e.data.ecology) {
    ae.ambientDrifter = null;
    return;
  }
  const now = Number(state.simTime) || 0;
  const species = faunaSpeciesById(e.data.ecology.speciesId);
  if (!species) return;
  const site = AMBIENT_DRIFT_SITE_CACHE[ref.faunaKey] || (AMBIENT_DRIFT_SITE_CACHE[ref.faunaKey] = {
    siteId: ref.faunaKey,
    sectorId,
    name: 'Open drift',
    center: { x: 0, z: 0 },
    arrivalBands: { long: 0, mid: 0, close: 0 },
    strainId: null,
  });
  const rec = siteRecord(state, ref.faunaKey);
  tickFauna(world, e, site, rec, true, null, player, now, dt, sectorId, false, false, stealthMult(state), [e]);
}
const AMBIENT_DRIFT_SITE_CACHE = {};

export function materializeAlienEcology(world, sector, active, onlySites = null, { dressingOnly = false } = {}) {
  const state = world && world.state;
  const sites = onlySites || alienSitesForSector(sector && sector.id);
  if (!world.helpers) return;
  if (!sites.length) {
    // SEED-PC-04: ordinary populated space is not empty space — one unmoored drifter
    // walks the open pocket even where no alien site anchors a cast. Site sectors are
    // untouched: this stream only ever runs when there is no site cast at all.
    if (!onlySites && !dressingOnly) materializeAmbientDrifter(world, sector, active);
    return;
  }
  const epoch = 0;
  for (const definition of sites) {
    const site = definition.nursery ? { ...definition, center: nurserySiteCenter(state, definition) } : definition;
    if (effectiveRevelation(state) < (site.requiresRevelation || 0)) continue;
    const rec = siteRecord(state, site.siteId);
    const host = site.siteId === WARM_FREIGHTER_HOST.siteId ? resolveWarmFreighterHost(world, { admit: true }) : null;
    const hostAvailable = site.siteId !== WARM_FREIGHTER_HOST.siteId || !!host;
    if (!hostAvailable) warmFreighterPendingDressing.set(state, { sector, active, site });
    if (site.playerHullEcho) materializePlayerHullEcho(world, site, active);
    if (site.nursery) materializeNurseryDressing(world, site, active);
    const rng = world.helpers.mulberry32(
      world.helpers.hash32(state.meta && state.meta.seed || 1, sector.id, epoch, 'alien-ecology', site.siteId));

    // Infestation ring — deterministic growth dressing around the world-site anchor.
    const strain = alienStrainById(site.strainId);
    // AE-175/176: morphology fingerprint per site; severed sites draw the dead palette.
    // Consume the original plans even when the finite host is unavailable: fauna
    // shares this seeded stream and must not reshuffle after host retirement.
    const plannedGrowth = site.sterile ? [] : planInfestationModules(site, rng, rec.state);
    const growth = hostAvailable ? plannedGrowth : [];
    const bloom = rec.state === 'bloom';
    let layout = null;
    if (host) {
      clearWarmFreighterGrowth(world);
      const levelHulk = isPhysicsBoundWholeHulk(host.host);
      const actual = { pos: host.pose, rot: host.pose.rot, radius: host.radius,
        bank: levelHulk ? 0 : host.host.bank || 0, pitch: levelHulk ? 0 : host.host.pitch || 0 };
      const neutral = { pos: { x: 0, z: 0 }, rot: 0, radius: host.radius };
      const extras = bloom ? growth.slice(0, 8) : [];
      layout = {
        base: mapWarmFreighterGrowth(growth, actual, warmFreighterFitDatum, 'base'),
        bloom: mapWarmFreighterGrowth(extras, actual, warmFreighterFitDatum, 'bloom'),
        neutralBase: mapWarmFreighterGrowth(growth, neutral, warmFreighterFitDatum, 'base'),
        neutralBloom: mapWarmFreighterGrowth(extras, neutral, warmFreighterFitDatum, 'bloom'),
        actual, neutral,
        cache: { markerId: host.markerId, entityId: host.entityId, generation: host.occupantGeneration,
          table: null, active, items: [], x: host.pose.x, z: host.pose.z, rot: host.pose.rot,
          bank: actual.bank, pitch: actual.pitch },
      };
    }
    // A sterile site plans no growth: there is nothing to spill (and `i % 0` would throw).
    const growthCount = bloom && growth.length > 0 ? growth.length + 8 : growth.length;
    for (let i = 0; i < growthCount; i += 1) {
      const g = growth[i % growth.length];
      const extra = i >= growth.length; // bloom ring spills wider
      const mapped = layout && (extra ? layout.bloom[i - growth.length] : layout.base[i]);
      const neutralPoint = layout && (extra ? layout.neutralBloom[i - growth.length] : layout.neutralBase[i]);
      const refineryCalcite = site.siteId === 'closed_refinery'
        && (g.moduleId === 'calcified_collar' || g.moduleId === 'mineral_root');
      if (refineryCalcite && rec.brokenCalcite?.[i]) continue;
      const row = insertDressingRow(state, {
        type: 'fx',
        pos: mapped ? mapped.pos : world._toGlobal({
          x: site.center.x + g.dx * (extra ? 1.6 : 1),
          z: site.center.z + g.dz * (extra ? 1.6 : 1),
        }, sector.id),
        rot: mapped ? mapped.rot : g.rot,
        radius: 10 * (mapped ? mapped.scale : g.scale),
        homeSectorId: sector.id,
        data: {
          placeId: `alien_growth_${g.moduleId}`,
          moduleId: g.moduleId,
          scale: mapped ? mapped.scale : g.scale,
          strainId: strain ? strain.id : null,
          siteId: site.siteId,
          alienEcology: true,
          ...(host ? { warmFreighterHostMarkerId: host.markerId, warmFreighterHostGeneration: host.occupantGeneration,
            warmFreighterVisualPose: { height: mapped.height, bank: layout.actual.bank,
              pitch: layout.actual.pitch, localYaw: g.rot } } : {}),
          scannerSignalKind: 'anomaly',
          ...(g.moduleId === 'calcified_collar' || g.moduleId === 'mineral_root' ? { material: 'calcite' } : {}),
        },
      });
      if (refineryCalcite) registerClosedRefineryProp(state, row, rec, i);
      const activeRow = { id: row.id, placeId: `alien_growth_${g.moduleId}`, pos: row.pos, paletteClass: 'alien' };
      active.dressing.push(activeRow);
      if (layout) cacheWarmFreighterRow(layout, row, activeRow, neutralPoint, g.rot, host.worldScale);
    }

    // AE-071 ambient dressing: contamination state spills loose growth beyond the ring.
    const ambient = site.sterile ? [] : planAmbientGrowth(state, site, rng);
    const mappedAmbient = layout && mapWarmFreighterGrowth(ambient, layout.actual, warmFreighterFitDatum, 'ambient');
    const neutralAmbient = layout && mapWarmFreighterGrowth(ambient, layout.neutral, warmFreighterFitDatum, 'ambient');
    for (let ai = 0; ai < ambient.length; ai++) {
      const a = ambient[ai], mapped = mappedAmbient && mappedAmbient[ai];
      if (!hostAvailable) continue;
      const row = insertDressingRow(state, {
        type: 'fx',
        pos: mapped ? mapped.pos : world._toGlobal({ x: site.center.x + a.dx, z: site.center.z + a.dz }, sector.id),
        rot: mapped ? mapped.rot : a.rot,
        radius: 8 * (mapped ? mapped.scale : a.scale),
        homeSectorId: sector.id,
        data: {
          placeId: 'alien_growth_filament_sheet',
          moduleId: 'filament_sheet',
          scale: mapped ? mapped.scale : a.scale,
          strainId: strain ? strain.id : null,
          siteId: site.siteId,
          alienEcology: true,
          ambient: true,
          ...(host ? { warmFreighterHostMarkerId: host.markerId, warmFreighterHostGeneration: host.occupantGeneration,
            warmFreighterVisualPose: { height: mapped.height, bank: layout.actual.bank,
              pitch: layout.actual.pitch, localYaw: a.rot } } : {}),
        },
      });
      const activeRow = { id: row.id, placeId: 'alien_growth_filament_sheet', pos: row.pos, paletteClass: 'alien' };
      active.dressing.push(activeRow);
      if (layout) cacheWarmFreighterRow(layout, row, activeRow, neutralAmbient[ai], a.rot, host.worldScale);
    }

    if (layout) {
      layout.cache.table = state.world.dressing;
      warmFreighterGrowthBindings.set(state, layout.cache);
      if (dressingOnly) world.helpers?.requestPresentationRebuild?.('warm-freighter-growth-restored');
    }

    if (dressingOnly) continue;

    // Fauna cast — kinematic entities; persistent dead set means kills never respawn.
    const ae0 = ensureAlienEcologyState(state);
    const cast = planFaunaCast(site, rng);
    for (const member of cast) {
      if (rec.deadFauna[member.faunaKey]) continue;
      if (site.nursery && state.entityList.some(e => e.alive !== false
        && e.data?.ecology?.faunaKey === member.faunaKey)) continue;
      const species = faunaSpeciesById(member.speciesId);
      if (!species) continue;
      const scatterAnchor = rec.nursery?.relocation?.scatterAnchors?.[member.faunaKey];
      const habitat = nurseryInitialHabitatOffset(site, rec, member, state.simTime);
      const pos = world._toGlobal(scatterAnchor || { x: site.center.x + (habitat?.x ?? member.dx),
        z: site.center.z + (habitat?.z ?? member.dz) }, sector.id);
      // AL-RACE-2: solid ambient fauna are incidental scenery on a temporary circuit —
      // nudged clear at materialization; their own migration owns them after.
      if (species.physicsBody) {
        const sceneryShift = racingCorridorSceneryShift(state, sector.id, pos, species.radius,
          `fauna:${member.faunaKey}`);
        if (sceneryShift) { pos.x += sceneryShift.x; pos.z += sceneryShift.z; }
      }
      // Migration route: members of migrates species walk the waypoint loop. AE-165:
      // a site's authored routeEcho waypoints count as the route when no full
      // migrationRoute block is authored.
      const routeDef = site.migrationRoute || site.routeEcho || null;
      const migration = species.migrates && routeDef ? {
        route: routeDef.waypoints.map((w) => world._toGlobal({ x: site.center.x + w.x, z: site.center.z + w.z }, sector.id)),
        index: Math.floor(rng() * routeDef.waypoints.length),
      } : null;
      // AE-162: a disguised species (black sail) reads as debris on the board until a
      // completed close scan flips it broadside.
      const disguised = !!species.disguise;
      const playerEnt = state.playerId != null ? state.entities.get(state.playerId) : null;
      const fogDistance = playerEnt && playerEnt.pos
        ? Math.hypot(playerEnt.pos.x - pos.x, playerEnt.pos.z - pos.z)
        : Infinity;
      const fogName = !disguised ? faunaOrchardFogName(species, site, fogDistance) : null;
      // fh2-u-drift-kelp: a kelp slot is a whole strand, built by its own body builder.
      if (species.kelp) {
        spawnKelpStrand(world, sector, site, member, species, strain, pos);
        continue;
      }
      const budget = site.nursery ? world.helpers.spawnBudget : null;
      if (site.nursery && (!budget || budget.request(1, member.faunaKey) !== 1)) continue;
      // Killable; sessile bodies are tougher. The max rides with the hull: an unlisted hullMax
      // defaults to 1, and a health readout (hull / hullMax) then stays whole until the last point.
      const faunaHull = species.sessile ? 400 : 60;
      const ent = world.helpers.spawnEntity({
        type: 'fauna',
        pos,
        rot: member.phase,
        ...(species.shellback ? { vel: { x: Math.cos(member.phase) * species.speed, z: Math.sin(member.phase) * species.speed } } : {}),
        radius: species.radius,
        // Physics species (ram, glassback) get a real body — collisions ARE the gameplay.
        // Capturable organisms get a sensor body so a massline can latch them.
        collides: !!species.physicsBody,
        // Solid like the other physics fauna: a projectile-only mask refuses shellback↔ship on
        // the legacy/custom pair gate. The full solid mask still admits gunfire (PROJECTILE bit).
        ...(species.shellback ? { collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.PROJECTILE } : {}),
        physicsBody: species.physicsBody
          ? { dynamic: true, material: 'fauna', ...(species.shellback ? { density: 0.01 } : {}) }
          : (species.capturable ? { dynamic: true, material: 'massline_sensor' } : false),
        homeSectorId: sector.id,
        hull: faunaHull,
        hullMax: faunaHull,
        data: {
          // Display name obeys the same reveal ladder as the scanner label: at low
          // revelation the target panel reads the generic scan term, not the taxonomy name.
          name: disguised ? 'Debris field fragment'
            : fogName ? fogName
            : effectiveRevelation(state) >= 2 ? species.name
            : scannerBiologyLabel(effectiveRevelation(state), species.signature),
          scanLabel: disguised ? 'debris'
            : fogName ? fogName
            : scannerBiologyLabel(effectiveRevelation(state), species.signature),
          scannerSignalKind: disguised ? 'debris' : 'anomaly',
          strainId: strain ? strain.id : null,
          siteId: site.siteId,
              anatomy: species.anatomy || null,
          role: species.role || null,
          ...(species.shellback ? { combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true } : {}),
          capturable: !!species.capturable,
          beamResist: species.beamResist || 0,
          ecology: {
            speciesId: species.id,
            siteId: site.siteId,
            faunaKey: member.faunaKey,
            driveState: species.dormant ? 'dormant' : (species.sessile ? 'anchored' : 'drift'),
            driveT: 0,
            anchor: { x: pos.x, z: pos.z },
            phase: member.phase,
            latency: 0,
            attachTargetId: null,
            migration: migration,
            // AE-051 stimulus accumulators (seconds of sustained stimulus).
            stim: {},
            feedTarget: null,
            disguised: disguised,
            chainTo: null,
            bornAt: state.simTime || 0,
          },
        },
      });
      if (site.nursery) {
        if (!ent || !budget.bindEntity(ent.id, member.faunaKey)) {
          if (ent) world.helpers.removeEntity?.(ent.id);
          budget.release(member.faunaKey);
          continue;
        }
      }
      if (ent) active.dressing.push({ id: ent.id, placeId: null, pos: ent.pos, paletteClass: 'alien' });
    }

    // AE-073 phantom contacts: high-C sectors mint seeded anomaly pings that resolve to
    // nothing — the scanner surface distrusts itself before the player understands why.
    // AE-188 false-fauna sites mint their own pings even below the sector threshold —
    // the scanner reports organisms the Empty Skin never had.
    if (!Array.isArray(active.pois)) active.pois = [];
    const contrast = fittedFlag(state, 'filamentContrast');
    const phantomPlan = planPhantomContacts(state, sector.id, rng);
    if (site.falseFauna) {
      for (let i = 0; i < 3; i += 1) {
        const ang = rng() * TWO_PI;
        phantomPlan.push({
          id: `phantom_false_${site.siteId}_${i}`,
          dx: Math.cos(ang) * 260,
          dz: Math.sin(ang) * 260,
          phantom: true,
        });
      }
    }
    // The plan is per sector and this loop runs per site (and again on the nursery's
    // once-a-second retry): a phantom already on the board is not pushed twice.
    const onBoard = new Set();
    for (const p of active.pois) if (p && p.phantom === true && p.poiId) onBoard.add(p.poiId);
    for (const ph of phantomPlan) {
      if (onBoard.has(ph.id)) continue;
      onBoard.add(ph.id);
      active.pois.push({
        id: null,                 // markerless — no entity, projection only
        poiId: ph.id,
        type: 'anomaly',
        pos: world._toGlobal({ x: site.center.x + ph.dx, z: site.center.z + ph.dz }, sector.id),
        // G02 filament contrast: fitted filter marks probable echoes on the board.
        name: contrast ? 'UNRESOLVED SIGNAL ?' : 'UNRESOLVED SIGNAL',
        hidden: false,
        claimable: false,
        manualInvestigation: true,
        requiresActiveScan: true,
        scannerSignalKind: 'anomaly',
        scannerSignalPriority: 40,
        runtimeOwned: true,
        phantom: true,
        phantomSite: site.siteId,
      });
    }
  }
}

// ── Mission offers (AE-067..069, AE-087..089) ─────────────────────────────────────────────
// Site close-band fires emit a `mission:offered` row on the sector's station board — the
// same external-offer contract salvage uses, so the board/accept path needs no new code.
function repFor(state, factionId) {
  const rec = factionId && state && state.factions ? state.factions[factionId] : null;
  return rec ? (rec.rep || 0) : 0;
}

// The fieldwork contract posts at a desk the pilot must dock at to read — a first-station pick
// can name a refinery with no contract office (Ceres, Vesta Forge) or a berth that refuses the
// pilot outright (the repGated Ashfall cache, the Sker Bazaar). Pick a missions-capable desk
// that admits them, fall back to any admitting desk, or leave the key unset: the emit retries
// on the next close-band entry once standing opens the berth.
function deskForSite(state, stations, sector) {
  const admits = (st) => stationBerthAdmits(
    st, repFor(state, st && (st.factionId || (sector && sector.factionId))), state);
  return stations.find((st) => st && hasContractsDesk(st.services) && admits(st))
    || stations.find((st) => st && admits(st))
    || null;
}

function emitEcologyOffer(world, site, sector) {
  const state = world && world.state;
  const rec = siteRecord(state, site.siteId);
  const missions = ecologyMissionsForSite(site.siteId);
  if (!missions.length) return;
  const stations = (sector && sector.stations) || [];
  const station = deskForSite(state, stations, sector);
  let emitted = 0;
  // AE-130..137 — every authored faction desk at the site emits once, each under its own
  // offersEmitted key; a site carrying multiple contracts surfaces all of them. The bit is
  // set only after the row actually boards (or its mission is already active): the board
  // answers synchronously inside mission:offered, so a rejected emit leaves the key unset
  // and the offer retries on the next close-band entry instead of vanishing.
  for (const mission of missions) {
    if (rec.offersEmitted[mission.id]) continue;
    const offer = {
      id: `ecology_${mission.id}`,
      offerId: `ecology_${mission.id}`,
      source: 'ecology',
      sectorId: site.sectorId,
      zoneId: site.zoneId || null,
      type: mission.type,
      stationId: station ? station.id : null,
      factionId: mission.factionId || null,
      destStationId: station ? station.id : null,
      destSectorId: site.sectorId,
      distance: 800,
      riskTier: 2,
      collateral_cr: 0,
      duration_s: 3000,
      time_limit_s: 3000,
      title: mission.title,
      summary: mission.summary,
      brief: mission.log ? `"${mission.log.slice(0, 140)}"` : (mission.summary || null),
      giver: mission.giver,
      log: mission.log,
      reward_cr: mission.reward_cr || 0,
      params: {
        ...(mission.params || {}),
        ecologySiteId: site.siteId,
        ecologyPoiId: site.poiId || null,
        wreckPos: { x: site.center.x, z: site.center.z },
        wreckSectorId: site.sectorId,
      },
    };
    if (!world.bus || !offer.stationId) continue;
    world.bus.emit('mission:offered', offer);
    const boards = state.missions && state.missions.boards;
    const board = boards && boards[offer.stationId];
    const aboard = !!(board && Array.isArray(board.slots)
      && board.slots.some((slot) => slot && slot.id === offer.id));
    const accepted = !!((state.missions && state.missions.active || []).some(
      (m) => m && (m.id === offer.id || m.sourceOfferId === offer.id)));
    if (!aboard && !accepted) continue;
    rec.offersEmitted[mission.id] = true;
    world.bus.emit('comms:log', { from: mission.giver || 'Field contact', text: mission.log, kind: 'ecology' });
    emitted += 1;
  }
  if (emitted > 0 && world.bus) world.bus.emit('audio:cue', { id: 'scan_resolve' });
}

function emitCollar(world, site, stage, cause) {
  if (!world.bus || !world.bus.emit) return;
  const read = useCollarService(stage, 'berth');
  const sample = useCollarService(stage, 'sample');
  const missions = useCollarService(stage, 'missions');
  world.bus.emit('ecology:collar', {
    siteId: site.siteId,
    service: 'berth',
    open: read.open,
    ok: read.ok,
    alternative: read.alternative,
    sampleOpen: sample.open === true,
    missionsOpen: missions.open === true,
    cause: cause || null,
  });
}

function applyCollarStep(world, site, rec, event) {
  const next = stepCollarService(rec.collarStage, event);
  rec.collarStage = next.stage;
  if (event === 'arrive') rec.collarGreeted = true;
  if (!next.text) return;
  if (world.bus && world.bus.emit) {
    world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: next.text });
  }
  emitCollar(world, site, next.stage, event === 'inhale' ? collarCause(site) : null);
}

function noteCollarDivert(world, sectorId) {
  const site = ALIEN_SITES[COLLAR_SITE_ID];
  if (!site || site.sectorId !== sectorId || !world || !world.state) return;
  const player = world.state.entities && world.state.entities.get(world.state.playerId);
  if (!player || !player.pos) return;
  const siteGlobal = world._toGlobal
    ? world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId)
    : site.center;
  const dSite = Math.hypot(player.pos.x - siteGlobal.x, player.pos.z - siteGlobal.z);
  if (!(dSite < site.arrivalBands.close)) return;
  const rec = siteRecord(world.state, site.siteId);
  applyCollarStep(world, site, rec, 'divert');
}

function applyWasteHeat(world, site, rec, event) {
  const next = stepWasteHeat(rec.heatOnline !== false, event);
  rec.heatOnline = next.online;
  if (!next.text || !world.bus || !world.bus.emit) return;
  world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: next.text });
}

// Offers are transient capabilities, not another copy of the persisted heat state.
export const WARM_HEAT_INTERACTION = 'warm-freighter-standby';
const warmHeatOffers = new WeakMap();

export function invalidateWarmHeatOffer(state) {
  const runtime = state && warmHeatOffers.get(state);
  if (runtime) runtime.offer = null;
}

// Only an owner-confirmed terminal outcome removes the physical heat source.
export function reconcileWarmHeatTerminalSource(state) {
  const rows = state?.aftermathWrecks?.bySector?.[WARM_FREIGHTER_HOST.sectorId];
  const marker = Array.isArray(rows) && rows.find(row => row?.markerId === WARM_FREIGHTER_HOST.markerId
    && row.siteId === HEAT_SITE_ID && ['destroyed', 'exhausted'].includes(row.siteOutcome));
  if (!marker) return false;
  invalidateWarmHeatOffer(state);
  siteRecord(state, HEAT_SITE_ID).heatOnline = false;
  return true;
}

function warmHeatBindingInRange(world) {
  const state = world?.state, site = ALIEN_SITES[HEAT_SITE_ID];
  if (!state || state.mode !== 'flight' || state.world?.currentSectorId !== site.sectorId) return null;
  const player = state.entities?.get(state.playerId);
  if (!player || player.alive === false || !Number.isFinite(player.pos?.x) || !Number.isFinite(player.pos?.z)) return null;
  const binding = resolveWarmFreighterHost(world);
  const center = binding && warmFreighterSiteCenter(world);
  if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) return null;
  return Math.hypot(player.pos.x - center.x, player.pos.z - center.z) < site.arrivalBands.close ? binding : null;
}

function offerWarmHeat(world, sectorId) {
  if (sectorId !== ALIEN_SITES[HEAT_SITE_ID].sectorId) return;
  const binding = warmHeatBindingInRange(world);
  if (!binding) return;
  const rec = siteRecord(world.state, HEAT_SITE_ID), online = rec.heatOnline !== false;
  let runtime = warmHeatOffers.get(world.state);
  if (!runtime) {
    runtime = { sequence: 0, offer: null };
    warmHeatOffers.set(world.state, runtime);
  }
  const token = ++runtime.sequence;
  runtime.offer = { rec, token, online, host: binding.host, generation: binding.occupantGeneration };
  world.bus.emit('siteEvidence:offer', {
    siteId: HEAT_SITE_ID, interactionId: WARM_HEAT_INTERACTION, requestId: token, expectedOnline: online,
    headline: 'Warm Freighter — standby',
    detail: online
      ? 'Standby on: cysts have heat and eels are held. Cutting standby slows cysts and releases eels; leeches are unchanged.'
      : 'Standby cut: cysts move slowly and eels are released. Restoring standby supports cysts and holds eels; leeches are unchanged.',
    choices: [{ id: online ? 'heat-off' : 'heat-on', label: online ? 'Cut standby' : 'Restore standby' },
      { id: 'leave', label: 'Leave as is' }],
  });
}

export function handleWarmHeatAction(world, request = {}) {
  if (request.interactionId !== WARM_HEAT_INTERACTION) return null;
  const refuse = reason => ({ ok: false, reason });
  if (request.siteId !== HEAT_SITE_ID || !['heat-off', 'heat-on'].includes(request.verb)
      || typeof request.expectedOnline !== 'boolean' || !Number.isSafeInteger(request.requestId)) {
    return refuse('Standby request is invalid. Scan again.');
  }
  const binding = warmHeatBindingInRange(world);
  if (!binding) return refuse('Warm Freighter standby is unavailable or out of range. Scan again.');
  const runtime = warmHeatOffers.get(world.state);
  const offer = runtime?.offer;
  const rec = siteRecord(world.state, HEAT_SITE_ID);
  if (!offer || offer.rec !== rec || offer.token !== request.requestId
      || offer.host !== binding.host || offer.generation !== binding.occupantGeneration
      || offer.online !== request.expectedOnline || (rec.heatOnline !== false) !== request.expectedOnline) {
    return refuse('Standby reading is out of date. Scan again.');
  }
  const desired = request.verb === 'heat-on';
  if (desired === request.expectedOnline) return refuse('Standby is already in that state. Scan again.');
  runtime.offer = null;
  const next = setWasteHeat(desired);
  rec.heatOnline = next.online;
  world.bus.emit('comms:log', { from: ALIEN_SITES[HEAT_SITE_ID].name, kind: 'ecology', text: next.text });
  return { ok: true, online: next.online };
}

function lureRecord(ae) {
  if (!ae.heatDerivative || typeof ae.heatDerivative !== 'object') ae.heatDerivative = {};
  return ae.heatDerivative;
}

function noteHeatDerivative(world, sectorId) {
  const site = ALIEN_SITES[LURE_SITE_ID];
  if (!site || site.sectorId !== sectorId || !world || !world.state) return;
  const player = world.state.entities && world.state.entities.get(world.state.playerId);
  if (!player || !player.pos) return;
  const siteGlobal = world._toGlobal
    ? world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId)
    : site.center;
  const dSite = Math.hypot(player.pos.x - siteGlobal.x, player.pos.z - siteGlobal.z);
  if (!(dSite < site.arrivalBands.close)) return;
  const ae = ensureAlienEcologyState(world.state);
  if (ae.heatDerivative && ae.heatDerivative.lure) return;
  const note = ae.heatTrial && ae.heatTrial.note;
  if (typeof note !== 'string' || !note) return;
  const items = world.state.player && world.state.player.cargo && world.state.player.cargo.items;
  const recipe = heatLureRecipe(note, items && items[LURE_FILAMENT], items && items[LURE_RESIN]);
  if (!recipe.text) return;
  if (!recipe.ready) {
    if (ae.heatDerivative && ae.heatDerivative.asked === true) return;
    const book = lureRecord(ae);
    book.asked = true;
    if (world.bus && world.bus.emit) {
      world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: recipe.text });
    }
    return;
  }
  const removed = removeCargo(world.state, recipe.material, 1);
  if (!removed) return;
  const book = lureRecord(ae);
  book.lure = recipe.material;
  book.edge = true;
  if (world.bus && world.bus.emit) {
    world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: recipe.text });
  }
}

function noteSurveyCopy(world, sectorId) {
  if (sectorId !== COPY_SECTOR_ID || !world || !world.state) return;
  const player = world.state.entities && world.state.entities.get(world.state.playerId);
  if (!player || !player.pos) return;
  const siteGlobal = world._toGlobal
    ? world._toGlobal({ x: COPY_POS.x, z: COPY_POS.z }, sectorId)
    : COPY_POS;
  const dCopy = Math.hypot(player.pos.x - siteGlobal.x, player.pos.z - siteGlobal.z);
  if (!(dCopy < COPY_REACH)) return;
  const ae = ensureAlienEcologyState(world.state);
  const note = ae.heatTrial && ae.heatTrial.note;
  const soldNote = ae.surveyCopy && ae.surveyCopy.note;
  const offer = surveyCopyOffer(note, soldNote);
  if (!offer.text) return;
  if (offer.pay > 0) {
    if (!world.bus || !world.bus.emit) return;
    world.bus.emit('economy:grantCredits', { amount: offer.pay, reason: 'survey-copy:heat-note' });
    world.bus.emit('comms:log', { from: 'Ash Cache', kind: 'ecology', text: offer.text });
    ae.surveyCopy = { note: offer.key, edge: true };
    return;
  }
  if (!ae.surveyCopy || ae.surveyCopy.edge === true) return;
  ae.surveyCopy.edge = true;
  if (world.bus && world.bus.emit) {
    world.bus.emit('comms:log', { from: 'Ash Cache', kind: 'ecology', text: offer.text });
  }
}

function noteWreckCut(world, sectorId) {
  const site = ALIEN_SITES[WRECK_SITE_ID];
  if (!site || site.sectorId !== sectorId || !world || !world.state) return;
  const player = world.state.entities && world.state.entities.get(world.state.playerId);
  if (!player || !player.pos) return;
  const siteGlobal = world._toGlobal
    ? world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId)
    : site.center;
  const dSite = Math.hypot(player.pos.x - siteGlobal.x, player.pos.z - siteGlobal.z);
  if (!(dSite < site.arrivalBands.close)) return;
  const rec = siteRecord(world.state, site.siteId);
  const next = stepWreckSuccession(rec.wreckStage, 'cut');
  if (!next.text) return;
  rec.wreckStage = next.stage;
  if (world.bus && world.bus.emit) {
    world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: next.text });
  }
}

// ── Event intake (world.init wires these onto the bus) ──────────────────────────────────────
export function handleAlienEcologyEvent(world, type, payload) {
  const state = world && world.state;
  if (!state || !payload) return;
  if (type === 'combat:damage') {
    const target = state.entities.get(payload.targetId);
    const eco = target?.data?.ecology;
    if (target?.alive !== false && eco?.speciesId === 'shellback' && payload.applied > 0) {
      eco.shellbackStruck = true;
      eco.shellbackUntil = (Number(state.simTime) || 0) + SHELLBACK_CURL_S;
      eco.driveState = 'shellback_curl';
      syncDerivedPhysicsMass(target, 135, 12150, target.radius);
      // The gun that folded it shoved it too: hold the shooter's impulse record for the whole
      // curl (the same flight hold the Line-throw path stamps in tumbleStates), so a pirate
      // the ball reaches 5 s later — past the raw 180-tick provenance age — still credits them.
      holdImpulseProvenance(target, (state.tick | 0) + SHELLBACK_CURL_TICKS, state.tick | 0);
    }
    return;
  }
  handlePlayerHullEchoEvent(world, ALIEN_SITES.preserved_cockpit, type, payload);
  handleVeilNurseryEvent(world, ALIEN_SITES[VEIL_NURSERY_ID], type, payload);
  const siteId = payload.siteId || 'cinder_nursery';
  const site = ALIEN_SITES[siteId];
  const rec = site ? siteRecord(state, siteId) : null;
  const toast = (text, kind = 'info', ttl = 4.5) => world.bus && world.bus.emit('toast', { text, kind, ttl });

  switch (type) {
    case 'alienEcology:relocateSite':
      return relocateAlienEcologySite(world, payload);
    case 'alienEcology:nurseryPowered': {
      if (rec) rec.state = 'awake';
      setRevelation(state, 1);
      toast('Power restored to the barge — something under the hull is waking up.', 'discovery', 5);
      refreshAlienLabels(world);
      break;
    }
    case 'alienEcology:relaySevered': {
      if (rec) { rec.state = 'severed'; rec.relaySevered = true; }
      setRevelation(state, 2);
      toast('The pale emitter goes dark — the swarm loses its order.', 'discovery', 5);
      // AE-296 — the severed relay's dead-matter coil is the resonant massline grant.
      if (grantAlienUnique(world, 'mod_resonant_massline_m', 'relay_severed')) {
        toast('You pry the dead relay\'s field coil free — it still holds its dead-matter tune.', 'good', 5);
      }
      refreshAlienLabels(world);
      break;
    }
    case 'alienEcology:nurseryBloom': {
      // 'severed' is a terminal stage label; the bloom still stamps bloomAt + taxonomy side
      // effects, but never un-severs the relay (coherence reads relaySevered, not state).
      if (rec && rec.state !== 'severed') rec.state = 'bloom';
      if (rec) rec.bloomAt = state.simTime || 0;
      setRevelation(state, 2);
      toast('Cysts rupture — the colony blooms outward.', 'discovery', 5);
      refreshAlienLabels(world);
      break;
    }
    case 'alienEcology:blackBoxRecovered': {
      if (rec) rec.objectiveDone = true;
      const ae = ensureAlienEcologyState(state);
      ae.taxonomy.filamentousContamination = true;
      // The recorder is a 'seen' beat. It must not wipe a fault or a higher standing.
      advanceMachineProtocol(state, 'seen');
      setRevelation(state, 3);
      toast('DMC flight recorder secured. Research contact logged: FILAMENTOUS CONTAMINATION.', 'good', 6);
      refreshAlienLabels(world);
      break;
    }
    case 'scan:completed': {
      // AE-079 — a sector scan in contaminated space is a revelation source: reading
      // anomaly returns at a live site teaches the taxonomy ladder once per site.
      const sectorId = payload.sectorId;
      if (!sectorId) break;
      const ae = ensureAlienEcologyState(state);
      // A repeated scan records the press. It does not pay research points.
      ae.heatTrial = noteHeatTrial(ae.heatTrial, { kind: 'scan' });
      noteWreckCut(world, sectorId);
      noteCollarDivert(world, sectorId);
      offerWarmHeat(world, sectorId);
      noteHeatDerivative(world, sectorId);
      noteSurveyCopy(world, sectorId);
      for (const s of alienSitesForSector(sectorId)) {
        const r = ae.sites[s.siteId];
        if (!r) continue;
        if (!r.scanRevealed && (r.state === 'awake' || r.state === 'bloom' || r.state === 'severed')) {
          r.scanRevealed = true;
          setRevelation(state, 1);
          recordContaminationKnowledge(state, sectorId, `${s.name}: ${r.state} biological site`);
          refreshAlienLabels(world);
        }
      }
      // AE-162 — a completed scan on a disguised organism resolves the debris read:
      // the sail turns broadside and the label climbs the reveal ladder.
      const tgt = payload.targetId != null && state.entities.get(payload.targetId);
      const teco = tgt && tgt.data && tgt.data.ecology;
      if (teco && teco.disguised) {
        teco.disguised = false;
        const tspecies = faunaSpeciesById(teco.speciesId);
        const label = scannerBiologyLabel(effectiveRevelation(state), (tspecies && tspecies.signature) || 'fauna');
        tgt.data.scanLabel = label;
        tgt.data.scannerSignalKind = 'anomaly';
        tgt.data.name = effectiveRevelation(state) >= 2 && tspecies ? tspecies.name : label;
        world.bus.emit('toast', {
          text: 'The debris fragment turns broadside — photophore membrane, alive. It was never debris.',
          kind: 'discovery', ttl: 6,
        });
        refreshAlienLabels(world);
      }
      break;
    }
    case 'economy:tradeCompleted': {
      // AE-229: a spore catalyst lot applies itself at the point of sale — the intake
      // manifold fires it through the seams and the hull purge is the fee.
      if (!payload || payload.side !== 'sell' || payload.commodityId !== 'cmdty_spore_catalyst') break;
      const ae = ensureAlienEcologyState(state);
      if ((ae.exposure || 0) > 0) {
        ae.exposure = 0;
        ae._exposureWarned = false;
        ae._exposureSevere = false;
        toast('Catalyst lot fires at intake — hull biofilm purged through the seams.', 'good', 5);
      }
      break;
    }
    case 'sectorsim:impulse': {
      // AE-051 vibration stimulus: mining noise wakes dormant fauna (casket worms).
      // F5 — the tether's drumbeat: a solid-or-worse Massline whip impact is the same physical
      // stimulus class at a higher floor (masslineImpacts emits 'massline_slam' with severity).
      const slam = payload && payload.kind === 'massline_slam'
        && Number(payload.severity) >= MASSLINE_SLAM_WAKE_SEVERITY;
      if (!payload || (payload.kind !== 'mining_noise' && !slam)) break;
      // AE-168 (G14): a Resonant Massline's strike carries a dead-matter signature —
      // dormant fauna do not read the beam as a threat. The fitted gate keeps the quiet-work
      // contract for both kinds.
      if (fittedFlag(state, 'resonantMassline')) break;
      const sectorId = payload.sectorId;
      if (!sectorId) break;
      // Sector-membership lane — O(sector bucket) instead of the fauna lane + filter;
      // the per-member predicates below are unchanged.
      const _impIndex = state.entityIndex;
      const _impPool = entityIndexMarked(_impIndex)
          && _impIndex.ready === true && _impIndex.bySectorId instanceof Map
        ? _impIndex.bySectorId.get(sectorId)
        : indexedTypeScan(state, 'fauna');
      if (!_impPool) break;
      for (const e of _impPool) {
        const eco = e && e.data && e.data.ecology;
        if (!eco || e.homeSectorId !== sectorId) continue;
        const species = faunaSpeciesById(eco.speciesId);
        if (species && species.dormant && eco.driveState === 'dormant') {
          const player = state.playerId != null ? state.entities.get(state.playerId) : null;
          if (player && player.pos
            && dist2(e.pos.x, e.pos.z, player.pos.x, player.pos.z) <= species.alertR * species.alertR * 2.5) {
            setDrive(eco, species.drives.curious);
            eco.stim.vibration = 1;
          }
        }
      }
      break;
    }
    case 'entity:killed': {
      // Fauna death permanence — combat only emits entity:killed (residency despawn uses
      // entity:destroyed and never reaches here).
      const e = payload.id != null && state.entities.get(payload.id);
      const eco = e && e.data && e.data.ecology;
      if (eco && eco.speciesId) {
        // A death receipt is once per body. Duplicate drains must not mint another
        // harvest, bloom patch or juvenile brood from the same carcass.
        if (eco.deathProcessed || eco.captureCommitted) break;
        eco.deathProcessed = true;
        const r = eco.siteId ? siteRecord(state, eco.siteId) : null;
        const now = Number(state.simTime) || 0;
        // A hunter's kill leaves the ecosystem for this visit only: the cast is whole
        // again on the next visit, so predation never strips a living site for good.
        if (eco.faunaKey && r && eco.huntedBy == null) r.deadFauna[eco.faunaKey] = true;
        // AE-172/D09 panic cascade: the kill posts a panic signal — the site cast scatters
        // now; after the propagation delay the wave reaches every species on the field.
        if (r) {
          r.fleeWave = {
            x: e.pos.x, z: e.pos.z, t: now,
            delayUntil: now + FIELD_LANGUAGE.fleeWaveDelayS,
            until: now + FIELD_LANGUAGE.fleeWaveTtlS,
            speciesId: eco.speciesId,
          };
          r.signals.push({ kind: 'panic', pos: { x: e.pos.x, z: e.pos.z }, t: now });
        }
        // AE-226..228 harvest: dead fauna shed bio-resource pickups; inside a machine
        // suppression pocket the roll swaps to the sterile-shell table (AE-227).
        const piled = faunaSpeciesById(eco.speciesId);
        if (piled && piled.pilesDebris && eco.pile && !eco.pileTaken) {
          eco.pileCollapsed = true;
          const pileEnt = eco.pileEntityId != null ? state.entities.get(eco.pileEntityId) : null;
          if (pileEnt && pileEnt.alive !== false) {
            pileEnt.alive = false;
            if (world.helpers && typeof world.helpers.removeEntity === 'function') {
              world.helpers.removeEntity(pileEnt.id, { immediate: true });
            }
          }
          toast('The crab dies and the pile collapses — the arrangement is gone.', 'warn', 5);
        }
        dropFaunaHarvest(world, e, eco);
        // fh2-u-drift-kelp: a strand dies with its root.
        if (eco.kelpRoot && Array.isArray(eco.kelpLinks)) {
          for (const linkId of eco.kelpLinks) {
            const link = linkId != null ? state.entities.get(linkId) : null;
            if (link && link.alive !== false && world.helpers && typeof world.helpers.removeEntity === 'function') {
              world.helpers.removeEntity(link.id, { immediate: true });
            }
          }
          eco.kelpLinks = [];
        }
        // fh2-u-drift-kelp: a link shot away severs the strand. The dead link leaves kelpLinks
        // now; the chunk beyond it, no longer rooted, withers on the sim clock in the tick.
        if (!eco.kelpRoot && eco.kelpRootId != null && Number.isFinite(eco.kelpIndex)) {
          const kelpRootEnt = state.entities.get(eco.kelpRootId);
          const kelpLinks = kelpRootEnt?.data?.ecology?.kelpLinks;
          if (kelpRootEnt?.data?.ecology?.kelpRoot && Array.isArray(kelpLinks)) {
            const at = kelpLinks.indexOf(e.id);
            if (at >= 0) kelpSeverStrand(state, kelpRootEnt, at, now);
          }
        }
        // AE-054 carrier rupture: killing a carrier seeds a bloom patch, releases juvenile
        // forms, pushes local C, and flips nearby fauna to feed.
        const carrier = carrierSpecies(eco.speciesId);
        if (carrier && r) ruptureCarrier(world, e, r, carrier, payload.pos);
      }
      // SFQ-B078 claim crew: a cutter death is combat the site beat must account for — the
      // persisted count is how a restored world tells 'killed in the fight' (terminal,
      // driven-off) apart from 'transient traffic gap' (respawn and resume the same order).
      if (e && e.data && e.data.nurseryClaimCrew) {
        const crewRec = siteRecord(state, e.data.nurseryClaimCrew);
        if (crewRec.claimCrew) crewRec.claimCrew.killed = (crewRec.claimCrew.killed || 0) + 1;
      }
      break;
    }
    case 'alienEcology:lureDropped': {
      // AE-124 (G10): a charge-thrown lure registers on the sector — heat-sensitive drives
      // prefer it over the player plume until it burns out (transient; not serialized).
      const ae = ensureAlienEcologyState(state);
      if (!Array.isArray(ae.lures)) ae.lures = [];
      ae.lures.push({
        x: Number(payload.x) || 0,
        z: Number(payload.z) || 0,
        sectorId: payload.sectorId || (state.world && state.world.currentSectorId),
        until: (Number(state.simTime) || 0) + (payload.burnS || 60),
        ...(payload.trialSiteId === LURE_SITE_ID ? { trialSiteId: LURE_SITE_ID } : {}),
      });
      if (ae.lures.length > 8) ae.lures.shift();
      toast('Lure beacon burning hot — the predators hear it.', 'info', 3);
      break;
    }
    case 'tether:released': {
      if (state.world?.currentSectorId === 'sector_charon_expanse') {
        castCompostDecoy(state, ensureAlienEcologyState(state), state.entities.get(payload.targetId));
      }
      // AE-167 + G13: releasing a latched organism while a Capture Cradle is fitted puts a
      // live specimen in the hold instead of letting the animal drift away.
      const e = payload.targetId != null && state.entities.get(payload.targetId);
      const eco = e && e.data && e.data.ecology;
      if (!eco || !eco.faunaKey) break;
      if (e.alive === false || eco.captureCommitted) break;
      if (eco.driveState !== 'captured') break;
      const cradle = fittedModuleDefs(state).reduce(
        (m, d) => Math.max(m, Number(d && d.mods && d.mods.captureSurvivalMult) || 0), 0,
      );
      if (cradle <= 0) break;
      if ((eco.captureStress || 0) >= 1) {
        eco.driveState = 'flee';
        eco.fleeFrom = { x: e.pos.x, z: e.pos.z };
        toast('Capture refused — the tow agitated the specimen. Release it to settle, then approach gently.', 'warn', 5);
        break;
      }
      eco.driveState = 'captured'; // keep latched state consistent for despawn
      const added = addCargo(state, LIVE_SPECIMEN_CMDTY, 1, 'capture_cradle');
      if (added <= 0) {
        eco.driveState = 'drift';
        toast('Hold full — the cradled specimen could not be berthed.', 'warn', 4);
        break;
      }
      const species = faunaSpeciesById(eco.speciesId);
      eco.captureCommitted = true;
      if (world.helpers && typeof world.helpers.removeEntity === 'function') {
        world.helpers.removeEntity(e.id, { immediate: true });
      } else {
        e.alive = false;
      }
      const r = eco.siteId && siteRecord(state, eco.siteId);
      if (r) r.deadFauna[eco.faunaKey] = true; // it leaves the ecosystem permanently
      setRevelation(state, 2);
      toast(`Live specimen secured — ${species ? species.name : 'organism'} cradled in the hold.`, 'good', 5);
      recordContaminationKnowledge(state, e.homeSectorId, 'a live organism carried in cradle custody');
      break;
    }
    case 'dock:docked': {
      // Berth care belongs to the current actor/sector. A delayed receipt from an old
      // hull or departed station cannot purge the body that now occupies the player id.
      if (dockIntentStatus(state, payload) === 'stale') break;
      // AE-125 (G08): a fitted Hull Purge Ring fires once per berth — fouled hulls leave clean.
      const ae = ensureAlienEcologyState(state);
      if (!fittedFlag(state, 'hullPurgeRing')) break;
      for (const entity of indexedTypeScan(state, 'fauna')) {
        const eco = entity?.data?.ecology;
        if (eco?.speciesId === 'hull_leech' && eco.attachTargetId === state.playerId) {
          // A heat-killed crust is mineral. The ring cracks it into a shell instead of
          // flinging a live animal off the plate.
          if (eco.calcified === true) {
            addCargo(state, 'cmdty_sterile_shell', 1, 'hull_purge');
            entity.alive = false;
            eco.attachTargetId = null;
            const rec = eco.siteId && siteRecord(state, eco.siteId);
            if (rec && eco.faunaKey) rec.deadFauna[eco.faunaKey] = true;
            // A dead flag alone stays in the fauna cache and can latch again next tick.
            if (world.helpers && typeof world.helpers.removeEntity === 'function') {
              world.helpers.removeEntity(entity.id, { immediate: true });
            }
            toast('Purge ring cracks the calcified crust — 1 sterile shell recovered.', 'good', 5);
          } else {
            detachHullLeech(world, entity, 'purge');
          }
        }
      }
      if ((ae.exposure || 0) <= 0.02) break;
      ae.exposure = 0;
      ae._exposureWarned = false;
      ae._exposureSevere = false;
      toast('Purge ring cycle — biofilm burned off the plate seams. Hull reads clean.', 'good', 5);
      break;
    }
    case 'ecology:evidence': {
      // Phase 27 (L-table): anything may file an evidence row — machines, setpieces,
      // deep traces. The ledger gates revelation pacing (T2 = 3 rows, T3 = any deep row).
      // A filed row can lift the tier, so the cast refreshes on that same tick.
      if (recordEvidence(state, payload.id, payload.sectorId || null)) refreshAlienLabels(world);
      break;
    }
    case 'ecology:quarantinePulse': {
      // M09: the executor's pulse already destroyed the lots — the ledger learns the loss.
      if (payload && payload.scrubbed > 0) {
        const ae = ensureAlienEcologyState(state);
        ae._pulseScrubbed = (ae._pulseScrubbed || 0) + payload.scrubbed;
        toast('Quarantine pulse — biohazard manifest scrubbed in transit.', 'warn', 6);
      }
      break;
    }
    case 'ecology:factionOutcome': {
      // AE-138/139: custody refusals and biohazard sales are remembered per faction.
      const ae = ensureAlienEcologyState(state);
      if (!ae.factionConsequences || typeof ae.factionConsequences !== 'object') {
        ae.factionConsequences = {};
      }
      const fid = payload.factionId || 'unfiled';
      const entry = ae.factionConsequences[fid] || (ae.factionConsequences[fid] = { refused: 0, sold: 0, sealed: 0 });
      if (payload.outcome === 'custody_refused') entry.refused += 1;
      else if (payload.outcome === 'sealed_sale') entry.sealed += 1;
      else if (payload.outcome === 'biohazard_sale') entry.sold += 1;
      break;
    }
    case 'scan:pulse': {
      // Grazers that watch the scanner bolt. The nursery already has its own disturbance.
      if (payload.source !== 'player-scanner' || !payload.pos) break;
      const origin = payload.pos;
      const radius = Math.max(0, Number(payload.radius) || 0);
      let count = 0;
      const ae = ensureAlienEcologyState(state);
      if (scanCinderFilament(state, payload)) {
        const fact = 'Living thread in the Wasp’s seams. On a tow the long tip follows the current. The fork points to a weaker pull.';
        recordContaminationKnowledge(state, state.world.currentSectorId, fact);
        world.bus.emit('comms:popup', { id: 'cinder_filament', sender: 'FIELD NOTES',
          category: 'story', ttl: 8, persist: true, text: fact });
      }
      if (scanFurnaceCable(state, payload)) {
        const fact = 'The dead hauler’s cable is living alien tissue. The filament contracts in furnace heat.';
        recordContaminationKnowledge(state, state.world.currentSectorId, fact);
        setRevelation(state, 2);
        world.bus.emit('comms:popup', { id: 'furnace_cable_scanned', sender: 'FIELD NOTES',
          category: 'story', ttl: 8, persist: true, text: fact });
      }
      let filed = 0;
      for (const ent of indexedTypeScan(state, 'fauna')) {
        const eco = ent && ent.data && ent.data.ecology;
        if (!eco || ent.alive === false || eco.aggregate || eco.disguised || !ent.pos) continue;
        const siteDef = eco.siteId && ALIEN_SITES[eco.siteId];
        const species = faunaSpeciesById(eco.speciesId);
        const dist = Math.hypot(ent.pos.x - origin.x, ent.pos.z - origin.z);
        if (species && radius > 0 && dist <= radius) {
          const ledger = ae.taxonomy.scannedSpecies ||= {};
          if (!ledger[species.id]) {
            ledger[species.id] = { at: state.simTime || 0, sectorId: state.world?.currentSectorId,
              family: faunaFamilyId(species.id) };
            setRevelation(state, 2);
            filed += 1;
            world.bus.emit('comms:log', { from: 'Field Notes', kind: 'ecology',
              text: `${species.name} — ${faunaFamily(species.id).name}. ${species.note} Behaviour page filed in Codex / Catalog / Xenofauna.` });
          }
        }
        if (siteDef?.nursery || dist > radius || !faunaScanFlinch(species, dist)) continue;
        eco.flinchUntil = (Number(state.simTime) || 0) + 4;
        eco.fleeFrom = { x: origin.x, z: origin.z };
        setDrive(eco, 'flee');
        count += 1;
      }
      if (filed) { refreshAlienLabels(world); toast('Field Notes filed — the behaviour pages are in your Codex.', 'discovery', 5); }
      if (count > 0) toast('The veil rays flinch — the scan lights their membranes.', 'info', 4);
      break;
    }
    case 'combat:fire': {
      if (!payload.origin || payload.ownerId !== state.playerId) break;
      const origin = payload.origin;
      let count = 0;
      const nowFire = Number(state.simTime) || 0;
      for (const ent of indexedTypeScan(state, 'fauna')) {
        const eco = ent && ent.data && ent.data.ecology;
        if (!eco || ent.alive === false || eco.aggregate || !ent.pos) continue;
        const siteDef = eco.siteId && ALIEN_SITES[eco.siteId];
        if (siteDef && siteDef.nursery) continue;
        const species = faunaSpeciesById(eco.speciesId);
        const dist = Math.hypot(ent.pos.x - origin.x, ent.pos.z - origin.z);
        if (!faunaWeaponScatter(species, dist)) continue;
        if ((eco.scatterUntil || 0) <= nowFire) {
          eco.scatterUntil = nowFire + 5;
          eco.fleeFrom = { x: origin.x, z: origin.z };
          setDrive(eco, 'flee');
        }
        count += 1;
      }
      if (count > 0) toast('Gunfire scatters the needle swarm — the ring breaks and they run.', 'warn', 4);
      break;
    }
    default:
      break;
  }
}

// AE-054 — carrier rupture. Seeds a growth patch at the kill point, spawns juveniles,
// bumps site contamination, and posts a 'feed' signal the local cast answers.
function ruptureCarrier(world, e, rec, species, pos) {
  const state = world.state;
  const site = ALIEN_SITES[rec && e.data.ecology.siteId] || ALIEN_SITES[e.data.ecology.siteId];
  const siteDef = site || null;
  const p = pos || { x: e.pos.x, z: e.pos.z };
  // Bloom dressing at the rupture point — visible scarring that persists for the visit.
  if (world.helpers) {
    const row = insertDressingRow(state, {
      type: 'fx',
      pos: { x: p.x, z: p.z },
      rot: (state.meta && state.meta.seed || 1) % 7,
      radius: 14,
      homeSectorId: e.homeSectorId,
      data: {
        placeId: 'alien_growth_cyst_cluster',
        moduleId: 'cyst_cluster',
        scale: 1.4,
        strainId: e.data.strainId || (siteDef && siteDef.strainId),
        siteId: e.data.ecology.siteId,
        alienEcology: true,
        ambient: true,
        scannerSignalKind: 'anomaly',
      },
    });
    if (row && world.active && Array.isArray(world.active.dressing)) {
      world.active.dressing.push({ id: row.id, placeId: 'alien_growth_cyst_cluster', pos: row.pos, paletteClass: 'alien' });
    }
    // Juvenile forms — small needle swarms released from the sac.
    const juvSpecies = faunaSpeciesById(species.carrier.juveniles) || null;
    const n = species.carrier.juvenileCount || 2;
    for (let i = 0; juvSpecies && i < n; i += 1) {
      const ang = (i / n) * TWO_PI;
      const juv = world.helpers.spawnEntity({
        type: 'fauna',
        pos: { x: p.x + Math.cos(ang) * 20, z: p.z + Math.sin(ang) * 20 },
        rot: ang,
        radius: juvSpecies.radius * 0.6,
        collides: false,
        physicsBody: false,
        homeSectorId: e.homeSectorId,
        hull: 30,
        hullMax: 30,
        data: {
          // Effective tier, like every other label: a fitted Bio-Spectral Pass counts.
          name: `${scannerBiologyLabel(effectiveRevelation(state), 'fauna')} (juvenile)`,
          scanLabel: scannerBiologyLabel(effectiveRevelation(state), 'fauna'),
          scannerSignalKind: 'anomaly',
          strainId: e.data.strainId,
          siteId: e.data.ecology.siteId,
          ecology: {
            speciesId: juvSpecies.id,
            siteId: e.data.ecology.siteId,
            faunaKey: null, // juveniles are transient — not persisted in deadFauna
            driveState: 'drift',
            driveT: 0,
            anchor: { x: p.x, z: p.z },
            phase: ang,
            latency: 0,
            attachTargetId: null,
            stim: {},
            transient: true,
            juvenile: true,
            bornAt: state.simTime || 0,
          },
        },
      });
      if (juv && world.active && Array.isArray(world.active.dressing)) {
        world.active.dressing.push({ id: juv.id, placeId: null, pos: juv.pos, paletteClass: 'alien' });
      }
    }
  }
  // Site contamination bump + feed signal for the local cast.
  const r2 = e.data.ecology.siteId && siteRecord(state, e.data.ecology.siteId);
  if (r2) {
    r2.siteC = Math.min(0.2, (r2.siteC || 0) + (species.carrier.bloom || 0.05));
    r2.signals.push({ kind: 'spore_density', pos: { x: p.x, z: p.z }, t: state.simTime || 0 });
    if (r2.signals.length > 8) r2.signals.shift();
  }
  if (world.bus) {
    world.bus.emit('toast', { text: species.carrier.toast || 'The organism ruptures — particulate everywhere.', kind: 'warn', ttl: 5 });
    world.bus.emit('alienEcology:cystRupture', { siteId: e.data.ecology.siteId, pos: p });
  }
}

// Reveal labels follow knowledge, not distance (doc 03 scanner language).
// A fitted bio-scan head counts on the same ladder as earned revelation.
export function refreshAlienLabels(world) {
  const state = world && world.state;
  if (!state || !state.entityList) return;
  const ae = ensureAlienEcologyState(state);
  const tier = effectiveRevelation(state);
  for (const e of indexedTypeScan(state, 'fauna')) {
    if (!e || !e.data || !e.data.ecology) continue;
    // A sector scan refreshes the whole cast. A sail still edge-on stays debris
    // until a scan completes on that body — this pass must not peel it.
    if (e.data.ecology.disguised === true) continue;
    const species = faunaSpeciesById(e.data.ecology.speciesId);
    if (!species) continue;
    const player = state.playerId != null ? state.entities.get(state.playerId) : null;
    const fogDistance = player && player.pos && e.pos
      ? Math.hypot(player.pos.x - e.pos.x, player.pos.z - e.pos.z)
      : Infinity;
    const fogName = faunaOrchardFogName(species, e.data.ecology.siteId && ALIEN_SITES[e.data.ecology.siteId], fogDistance);
    if (fogName) {
      e.data.scanLabel = fogName;
      e.data.name = fogName;
      continue;
    }
    const label = scannerBiologyLabel(tier, species.signature);
    e.data.scanLabel = label;
    // Species names open at effective R2 only. R0/R1 stay on the scanner term.
    // Hatchlings keep their marker so a field refresh does not age them.
    if (tier >= 2) e.data.name = species.name;
    else if (e.data.ecology.juvenile === true) e.data.name = `${label} (juvenile)`;
    else e.data.name = label;
    // AE-127 (G12): a fitted Relay Needle resolves coherent emitters — relay organisms
    // report their broadcast status instead of a bare contact tier.
    if (species.relay && fittedFlag(state, 'relayNeedle')) {
      const r = e.data.ecology.siteId && ae.sites[e.data.ecology.siteId];
      const coherent = r ? (r.relaySevered !== true && r.state !== 'severed') : true;
      e.data.scanLabel = `${e.data.scanLabel} — RELAY ${coherent ? 'COHERENT' : 'SEVERED'}`;
    }
  }
}

// Arrival beats latch once, so a later life-stage change would be silent on the next
// visit. Leaving past the long band arms one return line for that stage. Garden and
// collar sites already speak on their own return edge; this is the other sites.
const RETURN_STAGE_TEXT = {
  awake: (name) => `${name} reads awake on the return pass. What slept here is moving now.`,
  bloom: (name) => `${name} is in bloom on the return pass. The growth has spread since you left.`,
  severed: (name) => `${name} reads severed on the return pass. The chorus that held this place has gone dark.`,
};

function noteStageReturn(world, site, rec, dSite) {
  if (!site || site.siteId === WRECK_SITE_ID || site.siteId === COLLAR_SITE_ID) return;
  const bands = site.arrivalBands;
  if (!rec || !rec.beats || !bands || !(bands.long > 0) || !(bands.mid > 0)) return;
  if (dSite > bands.long) {
    if (rec.beats.long || rec.beats.mid || rec.beats.close) rec.returnAway = true;
    return;
  }
  if (rec.returnAway !== true || !(dSite < bands.mid)) return;
  rec.returnAway = false;
  const say = RETURN_STAGE_TEXT[rec.state];
  if (!say || rec.returnStageSeen === rec.state) return;
  rec.returnStageSeen = rec.state;
  const name = typeof site.name === 'string' && site.name ? site.name : 'The site';
  if (world.bus && world.bus.emit) {
    world.bus.emit('comms:log', { from: name, kind: 'ecology', text: say(name) });
  }
}

// ── Per-tick drive engine (called from world.update) ────────────────────────────────────────
export function tickAlienEcology(world, dt) {
  const state = world && world.state;
  if (!state || !state.entityList || dt <= 0) return;
  const sectorId = state.world && state.world.currentSectorId;
  if (!sectorId) return;
  if (sectorId === WARM_FREIGHTER_HOST.sectorId) {
    // Sector dressing may precede the current-sector swap. Attempt admission
    // once after the swap; the existing spawn edge retries dressing only.
    const pending = warmFreighterPendingDressing.get(state);
    if (pending && !pending.enterAttempted) {
      pending.enterAttempted = true;
      resolveWarmFreighterHost(world, { admit: true });
    }
    followWarmFreighterGrowth(world);
  }
  const player = state.playerId != null ? state.entities.get(state.playerId) : null;
  // Hull exposure runs on EVERY sector, site or not: clean space is where biofilm decays,
  // so gating it behind site presence left a fouled hull fouled until a purge dock.
  const ae = ensureAlienEcologyState(state);
  tickHullExposure(world, state, ae, sectorId, player, dt);
  const sites = alienSitesForSector(sectorId);
  if (!sites.length) {
    tickAmbientDrifter(world, state, ae, sectorId, player, dt);
    return;
  }
  reconcileClosedRefineryProps(world);
  const nursery = ALIEN_SITES[VEIL_NURSERY_ID];
  const active = state.world.activeSector;
  if (sectorId === nursery.sectorId && effectiveRevelation(state) >= nursery.requiresRevelation
      && active && (state.tick | 0) % 60 === 0) {
    // Reveal can advance while the player is already here. Retry only this bounded
    // satellite; stable dressing keys and deadFauna preserve identity on re-entry.
    materializeAlienEcology(world, { id: sectorId }, active, [nursery]);
  }
  tickAlienEcologySites(world, state, ae, sectorId, sites, player, nursery, active, dt);
}

// ── AE-076 ship exposure: hull biofilm accrues with point contamination, throttled by
// fitted filters (mods.bioFilterMult), decaying in clean space. Logistics pressure.
function tickHullExposure(world, state, ae, sectorId, player, dt) {
  if (player && player.pos) {
    const local = world._toLocal ? world._toLocal(player.pos, sectorId) : player.pos;
    const c = pointContaminationAt(state, sectorId, local.x, local.z);
    const filterMult = exposureFilterMult(state);
    if (c > 0.2) {
      ae.exposure = Math.min(1, (ae.exposure || 0) + c * EXPOSURE_MODEL.gainPerSecPerC * filterMult * dt);
    } else {
      ae.exposure = Math.max(0, (ae.exposure || 0) - EXPOSURE_MODEL.decayPerSec * dt);
    }
    if (!ae._exposureWarned && ae.exposure >= EXPOSURE_MODEL.warnAt) {
      ae._exposureWarned = true;
      world.bus.emit('toast', { text: 'Hull reads contaminated — residue on the scanner plates is degrading returns.', kind: 'warn', ttl: 5 });
    } else if (!ae._exposureSevere && ae.exposure >= EXPOSURE_MODEL.severeAt) {
      ae._exposureSevere = true;
      world.bus.emit('toast', { text: 'BIOLOGICAL FOULING — contact returns are unreliable. Filters overdue.', kind: 'warn', ttl: 6 });
    } else if (ae.exposure < 0.2) {
      ae._exposureWarned = false; ae._exposureSevere = false;
    }
  }
}

// The site-bearing half of the tick: fauna drives, relays, setpieces.
function tickAlienEcologySites(world, state, ae, sectorId, sites, player, nursery, active, dt) {
  // First collect fauna + relay coherence — relay severed = site record says severed.
  // The walk's gate is site presence, not membership — site-bearing sectors paid an
  // O(entities) walk per tick forever. The entity index bumps on every indexed
  // spawn/remove, so the sector cast is stable until the index version or sector moves.
  // The 'fauna' lane narrows it further: members are e.type==='fauna' only (shepherds
  // are relay-species fauna), so ship/pickup/asteroid churn can't invalidate the cast.
  const faunaCache = ae._faunaScanCache || (ae._faunaScanCache = {
    version: -1, sectorId: null, fauna: [], shepherds: [], kelp: 0, predatorSiteIds: new Set(),
  });
  const faunaLaneVersion = entityIndexLaneVersion(state, FAUNA_SCAN_LANES);
  const faunaVersion = faunaLaneVersion === -1 ? entityIndexVersion(state) : faunaLaneVersion;
  // A null version means the index is not ready — walk every tick rather than cache-stale.
  if (faunaVersion == null || !(faunaCache.predatorSiteIds instanceof Set)
      || faunaCache.version !== faunaVersion
      || faunaCache.sectorId !== sectorId) {
    faunaCache.version = faunaVersion == null ? -1 : faunaVersion;
    faunaCache.sectorId = sectorId;
    faunaCache.fauna.length = 0;
    faunaCache.shepherds.length = 0;
    faunaCache.kelp = 0;
    const predatorSiteIds = faunaCache.predatorSiteIds instanceof Set
      ? faunaCache.predatorSiteIds : (faunaCache.predatorSiteIds = new Set());
    predatorSiteIds.clear();
    // The sector lane holds every indexed entity under its canonical claim — walking
    // this sector's bucket is O(members) instead of the fauna lane + filter. The
    // per-member predicates are unchanged, so cast membership matches the old walk.
    const index = state.entityIndex;
    const pool = entityIndexMarked(index) && index.ready === true
        && index.bySectorId instanceof Map
      ? index.bySectorId.get(sectorId)
      : indexedTypeScan(state, 'fauna');
    if (pool) for (const e of pool) {
      if (!e || e.alive === false || e.type !== 'fauna' || !e.data || !e.data.ecology) continue;
      if (e.homeSectorId !== sectorId) continue;
      faunaCache.fauna.push(e);
      if (e.data.ecology.kelpRoot) faunaCache.kelp += 1;
      const sp = faunaSpeciesById(e.data.ecology.speciesId);
      if (sp && sp.relay) faunaCache.shepherds.push(e);
      if (sp && sp.heatHunter) predatorSiteIds.add(e.data.ecology.siteId);
    }
    faunaCache.shepherdBySite = buildShepherdBySite(faunaCache.shepherds);
  }
  const fauna = faunaCache.fauna;
  if (sectorId === 'sector_charon_expanse') soundCompostShell(world, ae, fauna, state.simTime || 0);
  // Relay membership and site belong to the same versioned cast.
  const shepherdBySite = faunaCache.shepherdBySite;
  const predatorSiteIds = faunaCache.predatorSiteIds;
  tickDiscoverySound(world, fauna, 'fauna', player, Number(state.simTime) || 0);
  // Note: no early return on empty fauna — vignettes, tolls, and relay pulses still fire
  // in contaminated sectors whose cast is empty (falseFauna sites, harvested-out sites).

  const now = Number(state.simTime) || 0;

  // ── Phase 11/12 field instruments (AE-114, AE-117, AE-119, AE-122, AE-124) ──
  if (!Array.isArray(ae.lures)) ae.lures = [];
  if (ae.lures.length) ae.lures = ae.lures.filter((l) => l.until > now);
  if (!ae.sectorFlags || typeof ae.sectorFlags !== 'object') ae.sectorFlags = {};
  if (player && player.pos) {
    const localP = world._toLocal ? world._toLocal(player.pos, sectorId) : player.pos;
    const sectorC = pointContaminationAt(state, sectorId, localP.x, localP.z);
    const sectorDef = (state.world.sectors && state.world.sectors[sectorId]) || null;

    // AE-114 — deep filter route gate: entering a contaminated deep sector unfiltered
    // earns one advisory per sector visit; the field notices an open hull.
    if (sectorDef && (sectorDef.tier || 0) >= DEEP_FILTER_GATE.minTier
        && sectorC >= DEEP_FILTER_GATE.minLean && !ae.sectorFlags[`${sectorId}:advised`]
        && exposureFilterMult(state) >= 1) {
      ae.sectorFlags[`${sectorId}:advised`] = true;
      world.bus.emit('toast', { text: DEEP_FILTER_GATE.advisory, kind: 'warn', ttl: 7 });
      recordContaminationKnowledge(state, sectorId, 'unfiltered hull inside a contaminated sector');
    }

    // AE-119 — domain threshold: at C>=0.8 the field itself reads different.
    if (sectorC >= DOMAIN_THRESHOLD.minC && !ae.sectorFlags[`${sectorId}:domain`]) {
      ae.sectorFlags[`${sectorId}:domain`] = true;
      world.bus.emit('toast', { text: DOMAIN_THRESHOLD.toast, kind: 'warn', ttl: 7 });
      recordContaminationKnowledge(state, sectorId, DOMAIN_THRESHOLD.knowledge);
    }

    // AE-117 — Wren's first field recognition, once per save.
    if (sectorC >= WREN_RECOGNITION.minC && !ae.wrenRecognized) {
      ae.wrenRecognized = true;
      world.bus.emit('comms:log', { from: 'Wren (personal log)', text: WREN_RECOGNITION.text, kind: 'ecology' });
    }

    // AE-122 (G06): a fitted coherence meter reports the local field once a second.
    if (fittedFlag(state, 'coherenceMeter')) {
      ae._cohT = (ae._cohT || 0) + dt;
      if (ae._cohT >= 1) {
        ae._cohT = 0;
        let meterSite = null;
        for (const s of sites) {
          const g = world._toGlobal({ x: s.center.x, z: s.center.z }, sectorId);
          if (dist2(player.pos.x, player.pos.z, g.x, g.z)
              < Math.pow((s.arrivalBands && s.arrivalBands.mid) || 800, 2)) { meterSite = s; break; }
        }
        if (meterSite) {
          const r = siteRecord(state, meterSite.siteId);
          const coherent = r.relaySevered !== true && r.state !== 'severed';
          const life = readSiteLife(lifeSampleFromSite(meterSite, r, true));
          r.lifeRead = life;
          world.bus.emit('ecology:coherence', {
            siteId: meterSite.siteId,
            coherent,
            contamination: sectorC,
            t: now,
            life,
          });
          // The 1 Hz event is the sample. The flight log speaks only when the
          // reading changes, so a meter inside the field is not a toast every second.
          // A quiet relay on a site that still has biomass says suppressed.
          const shown = `${meterSite.siteId}:${life.reading}`;
          if (ae._cohShown !== shown) {
            ae._cohShown = shown;
            const name = meterSite.name || meterSite.siteId;
            world.bus.emit('comms:log', {
              from: 'Coherence meter',
              kind: 'ecology',
              text: `${name}: ${life.text}`,
            });
          }
        }
      }
    }

    // AE-077/122 — biohazard lots breathe on the manifest: unsealed custody feeds hull
    // exposure. A Quarantine Locker makes the hold airtight.
    if (!fittedFlag(state, 'quarantineLocker')) {
      const cargo = state.player && state.player.cargo;
      if (cargo && cargo.items) {
        let bioUnits = 0;
        for (const cid of Object.keys(cargo.items)) {
          if (commodityIsBiohazard(cid)) bioUnits += cargo.items[cid] || 0;
        }
        if (bioUnits > 0) {
          ae.exposure = Math.min(1, (ae.exposure || 0) + bioUnits * 0.0004 * dt);
        }
      }

      // AE-230 — ripening: unsealed biohazard lots held through high-C space mature into
      // rarer tissue. The hold is a slow incubator; the chain tops out at interface tissue.
      ae._ripenT = (ae._ripenT || 0) + dt;
      if (ae._ripenT >= RIPENING.periodS) {
        ae._ripenT = 0;
        if (sectorC >= RIPENING.minC) ripenCargo(world, sectorId);
      }
    }

    // ── Phase 21 — wired vignette deck: the ecology pulls human-scale encounters on a
    // throttle. Bark rows post to the comms log; edge rows carry a systemic effect. ──
    ae._encT = (ae._encT || 0) + dt;
    if (ae._encT >= 16 && sectorC >= 0.25) {
      ae._encT = 0;
      const row = pickEcologyEncounter(state, sectorId, null,
        (state.world && state.world.rng) || state.rng);
      if (row && row.bark && row.shape !== ae._lastEnc) {
        ae._lastEnc = row.shape;
        world.bus.emit('comms:log', { from: 'Local traffic', kind: 'ecology', text: row.bark });
        if (row.edge) applyEncounterEdge(world, row, sectorId, fauna);
      }
    }

    // AE-160 — cold bell toll: sectors carrying a live radiation hazard let
    // weather-listener fauna ring ahead of the front. One toll per period, only while a
    // bell is actually on the field.
    ae._tollT = (ae._tollT || 0) + dt;
    if (ae._tollT >= FIELD_LANGUAGE.weatherFrontPeriodS) {
      ae._tollT = 0;
      const hasFront = sectorDef && Array.isArray(sectorDef.hazards)
        && sectorDef.hazards.some((h) => h && h.type === 'radiation');
      const bells = hasFront && fauna.some((f) => {
        const sp = f.data && f.data.ecology && faunaSpeciesById(f.data.ecology.speciesId);
        return sp && sp.weatherListener && f.alive !== false;
      });
      if (bells) {
        let nearest = null;
        let nearestD = Infinity;
        if (player && player.pos) {
          for (const f of fauna) {
            if (!f || !f.pos || f.alive === false) continue;
            const sp = f.data && f.data.ecology && faunaSpeciesById(f.data.ecology.speciesId);
            const dist = Math.hypot(player.pos.x - f.pos.x, player.pos.z - f.pos.z);
            if (!faunaBellInReach(sp, dist) || dist >= nearestD) continue;
            nearest = f;
            nearestD = dist;
          }
        }
        if (nearest) {
          const sp = faunaSpeciesById(nearest.data.ecology.speciesId);
          nearest.data.ecology.tolling = true;
          // Named only once the reveal ladder allows it; before that the band hears a contact.
          const bellName = revealedSpeciesName(state, sp);
          world.bus.emit('comms:log', {
            from: effectiveRevelation(state) >= 2 ? bellName : 'Band intercept', kind: 'ecology',
            text: `${bellName} tolls on the band — it rings before the radiation front arrives.`,
          });
        } else {
          world.bus.emit('comms:log', {
            from: 'Band intercept', kind: 'ecology',
            text: 'A low electromagnetic toll rolls across the band — something out there rings before the radiation front arrives.',
          });
        }
      }
    }

    // ── Phase 28 (M-table) + Phase 29 (N-table): hazards and one-shot setpieces. ──
    runSetpieces(world, sectorId, now, dt, sites);
    runEcologyHazards(world, sectorId, now, dt, sites);
    // SFQ-B078 — the nursery claim crew: the human × living-site collision beat.
    runClaimCrew(world, sectorId, now, dt);

    // AE-180 (D02) — relay pulse: sites with live relays broadcast in phase on a sector
    // cadence. An Echo Recorder logs each pulse into the field notebook.
    ae._pulseT = (ae._pulseT || 0) + dt;
    if (ae._pulseT >= FIELD_LANGUAGE.relayPulsePeriodS) {
      ae._pulseT = 0;
      const pulsing = sites.filter((s) => {
        const r = siteRecord(state, s.siteId);
        return r.relaySevered !== true && r.state !== 'severed';
      });
      if (pulsing.length) {
        world.bus.emit('ecology:relayPulse', {
          sectorId, t: now, siteIds: pulsing.map((s) => s.siteId),
        });
        // M06 — relay induction: standing inside a pulsing site when it fires charges the
        // hull — a measurable exposure bump, not free coherence.
        for (const s of pulsing) {
          if (!player || !player.pos) break;
          const sg = world._toGlobal({ x: s.center.x, z: s.center.z }, sectorId);
          if (dist2(player.pos.x, player.pos.z, sg.x, sg.z) < s.radius * s.radius) {
            ae.exposure = Math.min(1, (ae.exposure || 0) + 0.03);
            if (!siteRecord(state, s.siteId).beats.induction) {
              siteRecord(state, s.siteId).beats.induction = true;
              world.bus.emit('toast', {
                text: 'Relay induction — the pulse reads you back. Hull residue climbing.',
                kind: 'warn', ttl: 5,
              });
            }
          }
        }
        // 'pulseInside' setpieces (N03): this relay block is their named home — runSetpieces
        // skips them, and their anchor can be a machine site that never appears in `pulsing`.
        if (player && player.pos) {
          for (const def of SETPIECE_DEFS) {
            if (def.trigger !== 'pulseInside' || ae.setpieces[def.id]) continue;
            const site = ALIEN_SITES[def.siteId] || MACHINE_SITES[def.siteId];
            if (!site || site.sectorId !== sectorId) continue;
            const g = world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId);
            if (dist2(player.pos.x, player.pos.z, g.x, g.z) >= def.radius * def.radius) continue;
            ae.setpieces[def.id] = true;
            world.bus.emit('toast', { text: def.text, kind: 'discovery', ttl: 5 });
            if (def.evidence) recordEvidence(state, def.evidence, sectorId);
            world.bus.emit('ecology:setpiece', { id: def.id, sectorId, t: now });
            // N03 — a pulse crossing the dead triangle flinches every organism in sector.
            if (def.id === 'N03_pylon_pulse') {
              for (const f of fauna) {
                const eco = f.data && f.data.ecology;
                if (eco) { eco.driveState = 'flee'; eco.fleeFrom = { x: g.x, z: g.z }; eco.driveT = 0; }
              }
            }
          }
        }
        if (fittedFlag(state, 'echoRecorder')) {
          if (!Array.isArray(ae.echoLog)) ae.echoLog = [];
          ae.echoLog.push({ sectorId, t: now, sites: pulsing.map((s) => s.siteId) });
          if (ae.echoLog.length > 32) ae.echoLog.shift();
          world.bus.emit('comms:log', {
            from: 'Echo Recorder', kind: 'ecology',
            text: `Relay pulse logged — ${pulsing.length} site(s) fired in phase. Coherence signature filed.`,
          });
        }
      }
    }
  }

  // D07 predator silence / D08 weather drag are computed once per tick, not per animal.
  // Predator presence rides the versioned fauna cast above (predatorSiteIds), not a
  // fresh per-tick rescan of every fauna body.
  const weatherSlow = sectorDefWeatherSlow(state, sectorId);

  stepFoodWebHunt(world, state, ae, sectorId, fauna, player, now);
  tickKelpStrands(world, state, fauna, player, now, dt, faunaCache.kelp);

  for (const definition of sites) {
    if (effectiveRevelation(state) < (definition.requiresRevelation || 0)) continue;
    const rec = siteRecord(state, definition.siteId);
    if (definition.nursery) tickNurseryRelocation(world, definition, rec, fauna, dt);
    const site = definition.nursery ? { ...definition, center: nurserySiteCenter(state, definition) } : definition;
    const siteGlobal = world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId);
    if (site.playerHullEcho) tickPlayerHullEcho(world, site);
    const hullLoss = site.playerHullEcho && state.world.records?.hullLosses
      ?.find(loss => loss.echo?.siteId === site.siteId);
    const coherent = rec.relaySevered !== true && rec.state !== 'severed';

    // Staged arrival beats (doc 09): bands around the site trigger the reveal choreography.
    if (player && player.pos) {
      const dSite = Math.sqrt(dist2(player.pos.x, player.pos.z, siteGlobal.x, siteGlobal.z));
      const arrivalCenter = site.siteId === HEAT_SITE_ID ? warmFreighterSiteCenter(world) : null;
      const arrivalDistance = site.siteId !== HEAT_SITE_ID ? dSite : arrivalCenter
        ? Math.sqrt(dist2(player.pos.x, player.pos.z, arrivalCenter.x, arrivalCenter.z)) : Infinity;
      const lines = hullLoss ? {
        long: `An old flight signature repeats ahead — ${hullLoss.name}. Scan to compare it with your loss record.`,
        mid: playerHullEchoReadout(hullLoss),
        close: playerHullEchoReadout(hullLoss),
      } : (site.siteId === HEAT_SITE_ID && rec.heatOnline === false
        ? site.arrivalLinesOffline : site.arrivalLines) || null;
      if (!rec.beats.long && arrivalDistance < site.arrivalBands.long) {
        rec.beats.long = true;
        world.bus.emit('toast', {
          text: (lines && lines.long) || 'Long-range return: wrecked DMC service barge — this hull is not in any registry.',
          kind: 'info', ttl: 5,
        });
      }
      if (!rec.beats.mid && arrivalDistance < site.arrivalBands.mid) {
        rec.beats.mid = true;
        world.bus.emit('toast', {
          text: (lines && lines.mid) || 'Multiple small contacts — unclassifiable. They turn together.',
          kind: 'discovery', ttl: 5,
        });
        // The synchronized turn: coherent fauna pivot toward the player together. Dormant
        // species hold sleep — the turn is a coherent response; only their stimulus wakes them.
        if (coherent) {
          for (const e of fauna) {
            const eco = e.data.ecology;
            if (eco.siteId !== site.siteId) continue;
            if (eco.aggregate) continue;
            // A curled shellback is a rigid ball, not a responding animal: the beat must not
            // stomp its curl state (tickFauna's shellback branch already refuses to steer it).
            if (eco.shellbackUntil) continue;
            const species = eco.speciesId && faunaSpeciesById(eco.speciesId);
            if (species && species.dormant && eco.driveState === 'dormant') continue;
            eco.driveState = 'investigate';
            eco.driveT = 0;
          }
        }
      }
      if (!rec.beats.close && arrivalDistance < site.arrivalBands.close) {
        rec.beats.close = true;
        setRevelation(state, 1);
        world.bus.emit('toast', {
          text: (lines && lines.close) || 'A pulse rolls across the hull — the organisms answer it.',
          kind: 'discovery', ttl: 5.5,
        });
        recordContaminationKnowledge(state, sectorId, `${site.name}: active biological site`);
        // AE-116/118 — deep-trace evidence: close read on a C4 site teaches the deep
        // ladder rung (Vethari-scale architecture) once, on top of the generic reveal.
        if (site.deepTraceEvidence && !rec.deepTraceDone) {
          rec.deepTraceDone = true;
          recordEvidence(state, 'P01', site.sectorId);
          setRevelation(state, 3);
          recordContaminationKnowledge(state, sectorId, `${site.name}: deep-trace architecture`);
          world.bus.emit('comms:log', {
            from: 'Instrument note', kind: 'ecology',
            text: 'The ring structures under the growth are load-bearing and geometric — organized, machined, and old. DEEP-TRACE evidence logged.',
          });
        }

        // AE-177 module beats: a memory knot bleeds an archive fragment on close approach;
        // a mirror membrane keeps the board fogged with phantoms while the player is close.
        const mix = Array.isArray(site.morphologyMix) ? site.morphologyMix : [];
        if (mix.includes('memory_knot') && !rec.beats.memoryKnot) {
          rec.beats.memoryKnot = true;
          setRevelation(state, 2);
          world.bus.emit('comms:log', {
            from: 'Archive fragment', kind: 'ecology',
            text: hullLoss ? playerHullEchoReadout(hullLoss)
              : 'A knot of dense tissue replays the site’s construction — thermal signatures of a crew that stopped answering decades ago.',
          });
        }
        // One label refresh after every revelation bump in this close beat (tier 1 generic,
        // tier 3 deep-trace, tier 2 memory knot), so the organisms in front of the player
        // rename on the same tick instead of waiting for the next unrelated scan.
        refreshAlienLabels(world);
        if (mix.includes('mirror_membrane') && !rec.beats.membrane) {
          rec.beats.membrane = true;
          // Phantom echo: two mirrored anomaly pings surface near the site — the scanner
          // distrusts itself in the membrane's reflection.
          if (world.active && Array.isArray(world.active.pois)) {
            for (let i = 0; i < 2; i += 1) {
              const ang = (now * 0.13 + i * Math.PI) % TWO_PI;
              world.active.pois.push({
                id: null,
                poiId: `phantom_membrane_${site.siteId}_${i}`,
                type: 'anomaly',
                pos: world._toGlobal({
                  x: site.center.x + Math.cos(ang) * 700,
                  z: site.center.z + Math.sin(ang) * 700,
                }, sectorId),
                name: 'UNRESOLVED SIGNAL',
                hidden: false,
                manualInvestigation: true,
                requiresActiveScan: true,
                scannerSignalKind: 'anomaly',
                scannerSignalPriority: 40,
                runtimeOwned: true,
                phantom: true,
                phantomSite: site.siteId,
              });
            }
          }
        }
      }
      // Ecology mission offers — the emit only marks rows the board actually took, so
      // re-firing on each close-band entry is the retry path for a refused offer.
      if (dSite < site.arrivalBands.close) {
        if (rec.offerArmed !== true) {
          rec.offerArmed = true;
          const sectorForOffer = (state.world.sectors && state.world.sectors[sectorId]) || null;
          emitEcologyOffer(world, site, sectorForOffer);
        }
      } else if (dSite > site.arrivalBands.close * 1.5) {
        rec.offerArmed = false;
      }
      if (site.siteId === WRECK_SITE_ID) {
        const close = dSite < site.arrivalBands.close;
        if (close && rec.wreckEdge !== true) {
          rec.wreckEdge = true;
          const next = stepWreckSuccession(rec.wreckStage, 'enter');
          rec.wreckStage = next.stage;
          if (next.text && world.bus && world.bus.emit) {
            world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: next.text });
          }
        } else if (!close) {
          rec.wreckEdge = false;
        }
      }
      if (site.siteId === COLLAR_SITE_ID) {
        const collarClose = dSite < site.arrivalBands.close;
        if (collarClose && rec.collarEdge !== true) {
          rec.collarEdge = true;
          const cause = collarCause(site);
          const event = rec.collarStage === 'held'
            ? 'inhale'
            : (rec.collarGreeted === true && cause ? 'inhale' : 'arrive');
          applyCollarStep(world, site, rec, event);
        } else if (!collarClose) {
          rec.collarEdge = false;
        }
      }
      if (site.siteId === HEAT_SITE_ID) {
        const heatClose = !!warmHeatBindingInRange(world);
        if (heatClose && rec.heatEdge !== true) {
          rec.heatEdge = true;
          applyWasteHeat(world, site, rec, 'arrive');
        } else if (!heatClose) {
          rec.heatEdge = false;
        }
      }
      if (site.siteId === LURE_SITE_ID) {
        const lureClose = dSite < site.arrivalBands.close;
        const lure = ae.heatDerivative;
        if (lureClose && lure && lure.lure && lure.edge !== true && lure.shown !== true) {
          lure.edge = true;
          lure.trialStarted = true;
          // Deploy the fitted derivative through the same stimulus owner as a thrown
          // beacon. The notebook waits for an actual moving predator below.
          handleAlienEcologyEvent(world, 'alienEcology:lureDropped', {
            x: siteGlobal.x + site.arrivalBands.close * 0.5, z: siteGlobal.z,
            sectorId, burnS: LURE_BURN_S, trialSiteId: site.siteId,
          });
        } else if (!lureClose && lure && lure.edge === true) {
          lure.edge = false;
        }
      }
      // AE-171 (G03): a fitted Host-Memory Cartography module resolves the site’s host
      // structure the first time the long band is crossed.
      if (fittedFlag(state, 'hostMapReveal') && dSite < site.arrivalBands.long && !rec.beats.hostMap) {
        rec.beats.hostMap = true;
        recordContaminationKnowledge(state, sectorId,
          `${site.name}: host hull mapped — ${site.strainId || 'strainless'} architecture`);
        world.bus.emit('toast', {
          text: `Cartography resolves the host under the growth — ${site.name}.`, kind: 'info', ttl: 5,
        });
      }
      noteStageReturn(world, site, rec, dSite);
    }

    // AE-056 signal decay: rupture/feed signals live ~30s in the record.
    // R031: filter allocates a fresh array every tick even when nothing has
    // expired; only replace the array when a signal actually aged out (the
    // negated keep-predicate, so a non-finite t ages out exactly as before).
    // Readers always re-read rec.signals, and producers push into it in place.
    if (rec.signals?.some((s) => !(now - s.t < 30))) rec.signals = rec.signals.filter((s) => now - s.t < 30);

    const predatorAlive = predatorSiteIds.has(site.siteId);
    applySiteFoodWeb(rec, fauna, site.siteId, Math.floor(Number(now) || 0));
    // stealthMult is a pure function of state — fittings and simTime are invariant for the
    // whole tick — so it is hoisted out of the per-fauna call (each call otherwise rebuilds
    // the fitted-module-def array per fauna).
    const stealthM = stealthMult(state);
    if (site.nursery) tickVeilNursery(world, site, rec, fauna, player, dt);
    for (const e of fauna) {
      const eco = e.data.ecology;
      if (eco.siteId !== site.siteId) continue;
      if (eco.aggregate) continue;
      // A kelp strand is a physics chain: its bodies are placed by the physics owner and bound
      // by tickKelpStrands, never walked by kinematic steering.
      if (eco.kelpRoot || eco.kelpRootId != null) continue;
      tickFauna(world, e, site, rec, coherent, shepherdBySite, player, now, dt, sectorId,
        predatorAlive, weatherSlow, stealthM, fauna);
    }
  }
  if (sectorId === COPY_SECTOR_ID && player && player.pos && ae.surveyCopy && ae.surveyCopy.edge === true) {
    const copyGlobal = world._toGlobal
      ? world._toGlobal({ x: COPY_POS.x, z: COPY_POS.z }, sectorId)
      : COPY_POS;
    const dCopy = Math.hypot(player.pos.x - copyGlobal.x, player.pos.z - copyGlobal.z);
    if (!(dCopy < COPY_REACH)) ae.surveyCopy.edge = false;
  }
}

// AE-123 (G11) — fitted Quiet Mask (mods.stealthBioMult) shrinks the hull's biological
// signature: alert radii and stimulus accrual both scale down.
function stealthMult(state) {
  try {
    let mult = 1;
    for (const def of fittedModuleDefs(state)) {
      const m = def && def.mods && def.mods.stealthBioMult;
      if (Number.isFinite(m) && m > 0) mult = Math.min(mult, m);
    }
    // AE-207 quiet-passage edge: a bought signal profile masks the hull for its window.
    const ae = state && state.world && state.world.alienEcology;
    if (ae && ae.stealthWindowUntil > (Number(state.simTime) || 0)) mult *= 0.35;
    return mult;
  } catch (_) { return 1; }
}

// AE-076 — fitted filter stacks (mods.bioFilterMult on utility modules) throttle accrual.
function exposureFilterMult(state) {
  try {
    let mult = 1;
    for (const def of fittedModuleDefs(state)) {
      const m = def && def.mods && def.mods.bioFilterMult;
      if (Number.isFinite(m) && m > 0) mult = Math.min(mult, m);
    }
    return mult;
  } catch (_) { return 1; }
}

export function applySiteFoodWeb(rec, fauna, siteId, stepAt) {
  if (!rec || !siteId) return null;
  let hasPredator = false;
  let hasPrey = false;
  let hasScavenger = false;
  const members = [];
  for (const e of fauna || []) {
    const eco = e && e.data && e.data.ecology;
    if (!eco || eco.siteId !== siteId || e.alive === false) continue;
    const species = faunaSpeciesById(eco.speciesId);
    const role = species && species.role;
    if (role !== 'hunter' && role !== 'grazer' && role !== 'scavenger') continue;
    if (role === 'hunter') hasPredator = true;
    else if (role === 'grazer') hasPrey = true;
    else hasScavenger = true;
    members.push({ eco, role });
  }
  if (!hasPredator && !hasPrey && !hasScavenger) return rec.foodWeb || null;
  const prev = normalizeFoodWeb(rec.foodWeb);
  const at = Number.isFinite(stepAt) ? Math.floor(stepAt) : null;
  if (at != null && prev.stepAt === at) return rec.foodWeb;
  const next = stepFoodWeb({ ...prev, hasPredator, hasPrey, hasScavenger });
  rec.foodWeb = { ...next, stepAt: at };
  for (const member of members) {
    if (member.role === 'hunter') member.eco.web = rec.foodWeb.predator;
    else if (member.role === 'grazer') member.eco.web = rec.foodWeb.prey;
    else member.eco.web = rec.foodWeb.scavenger;
  }
  return rec.foodWeb;
}

// ── fh2-u-food-web — the hunt on the real bodies ─────────────────────────────────────────
// One hunt per sector, kept on state.world.alienEcology.hunt. It is transient: a restored
// world re-materializes its cast and the next tick picks a hunt afresh. The hunt is between
// species only — a body is picked off the hunter's own preysOn list, never the player's hull.
// The kill is the combat system's ordinary death: combat.kill emits entity:killed, and the
// handler above drops the harvest and scatters the cast exactly as for any other kill.

function heldByLine(state, entityId) {
  const tether = state.player && state.player.tether;
  return !!(tether && tether.active && tether.targetId === entityId);
}

/** The combat system of this world — the one owner of a death. */
function combatSystem(world) {
  const registry = world.registry || world._registry;
  const combat = registry && typeof registry.get === 'function' ? registry.get('combat') : null;
  return combat && combat.state === world.state && typeof combat.kill === 'function' ? combat : null;
}

function faunaBody(e) {
  return !!(e && e.alive !== false && e.pos && e.data && e.data.ecology && !e.data.ecology.aggregate);
}

/** A hunter free to hunt: not fleeing, not charging (a trail, a lure or a provoked plume has
 *  it), not on a Line, not holding a carcass. A roped hunter is pulled off its prey, exactly
 *  as a roped prey is let go. */
function hunterFree(state, eco, entityId) {
  return !!eco && eco.driveState !== 'flee' && eco.driveState !== 'charge'
    && eco.driveState !== 'captured' && eco.driveState !== 'feed'
    && (entityId == null || !heldByLine(state, entityId));
}

function faunaSuppressed(world, state, e, sectorId) {
  const local = world._toLocal ? world._toLocal(e.pos, sectorId) : e.pos;
  return !!(suppressionFieldAt(sectorId, local.x, local.z)
    || shepherdFieldAt(state, sectorId, local.x, local.z));
}

function endFoodWebHunt(ae, hunter, now, sectorRestS, hunterRestS) {
  ae.hunt = null;
  ae.huntRestUntil = now + sectorRestS;
  const eco = hunter && hunter.data && hunter.data.ecology;
  if (eco) {
    eco.huntRestUntil = now + hunterRestS;
    eco.lastHuntEnd = now;
  }
}

function resolveFoodWebHunt(world, state, ae, sectorId, player, now) {
  const hunt = ae.hunt;
  const combat = combatSystem(world);
  const hunter = state.entities.get(hunt.predatorId);
  const prey = state.entities.get(hunt.targetId);
  const eco = hunter && hunter.data && hunter.data.ecology;
  const gap = faunaBody(hunter) && faunaBody(prey)
    ? Math.sqrt(dist2(hunter.pos.x, hunter.pos.z, prey.pos.x, prey.pos.z)) : Infinity;
  // Pulled off its prey (a trail, a lure, a provoked charge), panicked, roped — hunter or
  // prey — robbed of its kill, outrun or out of time: the prey goes free. A non-finite gap
  // (a body a physics step has poisoned) is lost, never a catch: every NaN comparison is
  // false, so without this line the strike below would land on a broken position.
  const lost = !combat
    || !faunaBody(hunter) || !faunaBody(prey)
    || !Number.isFinite(gap)
    || !hunterFree(state, eco, hunt.predatorId) || eco.driveState !== 'hunt'
    || hunter.homeSectorId !== sectorId
    || prey.data.ecology.siteId !== hunt.siteId || heldByLine(state, prey.id)
    || heldByLine(state, hunt.predatorId)
    || faunaSuppressed(world, state, hunter, sectorId)
    || now - hunt.since > FOOD_WEB.chaseS
    || gap > FOOD_WEB.loseR;
  if (lost) {
    endFoodWebHunt(ae, hunter, now, FOOD_WEB.escapeRestS, FOOD_WEB.missedS);
    return;
  }
  if (gap > (hunter.radius || 0) + (prey.radius || 0) + FOOD_WEB.killPad) return;
  // The catch. The death handler reads huntedBy to leave the cast whole for the next visit.
  const killX = prey.pos.x, killZ = prey.pos.z;
  prey.data.ecology.huntedBy = hunter.id;
  combat.kill(prey, hunter.id, { origin: { kind: 'fauna_hunt', id: hunter.id } });
  endFoodWebHunt(ae, hunter, now, FOOD_WEB.sectorRestS, FOOD_WEB.fedS);
  // A fed hunter holds over its kill instead of running off with the panicked cast.
  eco.feedTarget = { x: killX, z: killZ };
  eco.feedUntil = now + FOOD_WEB.feedS;
  setDrive(eco, 'feed');
  if (player && player.pos
      && dist2(player.pos.x, player.pos.z, killX, killZ) < FOOD_WEB.witnessR * FOOD_WEB.witnessR) {
    world.bus.emit('comms:log', {
      from: 'Field notebook', kind: 'ecology',
      text: `The ${revealedSpeciesName(state, faunaSpeciesById(eco.speciesId))} runs its prey down — the rest of the herd breaks away from it.`,
    });
  }
}

// The sector's one hunt, picked once per tick over every site's cast. A hunt that can land
// goes ahead of a lunge at prey that outruns the hunter (a ram's charge at a swarm never
// holds the gate against the maw). Inside a class the hunter that has gone longest without a
// hunt takes the free gate — everyone gets a turn — then the nearest prey, then cast order.
function stepFoodWebHunt(world, state, ae, sectorId, fauna, player, now) {
  // A hunt belongs to one sector; its bodies do not outlive the visit.
  if (ae.hunt && ae.hunt.sectorId !== sectorId) ae.hunt = null;
  if (ae.hunt) {
    resolveFoodWebHunt(world, state, ae, sectorId, player, now);
    return;
  }
  if (!combatSystem(world) || now < (ae.huntRestUntil || 0)) return;
  // The herd floor is a ranking rule, not a gate on the winner: live bodies per
  // site+species, counted once, so a species at its floor blocks only its own hunts and
  // the next site in the sector still gets its hunt.
  const herdCounts = new Map();
  for (const f of fauna) {
    if (!faunaBody(f)) continue;
    const key = `${f.data.ecology.siteId}\n${f.data.ecology.speciesId}`;
    herdCounts.set(key, (herdCounts.get(key) || 0) + 1);
  }
  let hunter = null;
  let prey = null;
  let bestRank = Infinity;
  let bestSince = Infinity;
  let bestD = Infinity;
  for (const e of fauna) {
    const eco = e.data.ecology;
    if (!faunaBody(e) || (ALIEN_SITES[eco.siteId] && ALIEN_SITES[eco.siteId].nursery)) continue;
    const species = faunaSpeciesById(eco.speciesId);
    if (!species || !species.preysOn || species.dormant || species.sessile) continue;
    if (!hunterFree(state, eco, e.id) || now < (eco.huntRestUntil || 0)
        || faunaSuppressed(world, state, e, sectorId)) continue;
    const since = eco.lastHuntEnd || 0;
    for (const f of fauna) {
      const feco = f.data.ecology;
      if (f === e || feco.siteId !== eco.siteId || !faunaBody(f) || feco.transient) continue;
      if (!faunaPreysOn(species, feco.speciesId) || heldByLine(state, f.id)) continue;
      if ((herdCounts.get(`${feco.siteId}\n${feco.speciesId}`) || 0) <= FOOD_WEB.herdFloor) continue;
      const d = Math.sqrt(dist2(e.pos.x, e.pos.z, f.pos.x, f.pos.z));
      if (!Number.isFinite(d) || d > FOOD_WEB.noticeR) continue;
      const rank = faunaOutruns(faunaSpeciesById(feco.speciesId), species) ? 1 : 0;
      if (rank > bestRank
          || (rank === bestRank && (since > bestSince || (since === bestSince && d >= bestD)))) continue;
      bestRank = rank; bestSince = since; bestD = d; hunter = e; prey = f;
    }
  }
  if (!hunter) return;
  ae.hunt = {
    sectorId, siteId: prey.data.ecology.siteId, predatorId: hunter.id, targetId: prey.id,
    preySpecies: prey.data.ecology.speciesId, since: now,
  };
  setDrive(hunter.data.ecology, 'hunt');
}

// ── fh2-u-drift-kelp — one strand: a heavy rooted holdfast and its chain of light links ─────
// Nothing here moves a body directly. Every body of the strand is an ordinary dynamic body —
// light links, a holdfast of about 230 hull masses — so the Line latches one the way it latches
// any mass. The stem between neighbours is the physics owner's own attachment constraint, bound
// in the tick once both bodies are in the owner: a Line on any link pulls against the holdfast
// through real constraints and mass decides who moves. The holdfast is rooted, not fixed: a
// damped spring on the physics membrane pulls it back to its anchor, so a small hull cannot
// budge it and a big shove moves it a little before it settles home. A link shot away severs
// the strand: the dead link leaves kelpLinks at once and the downstream chunk withers. The
// strand never damages anything.

const KELP = (FAUNA_SPECIES.drift_kelp && FAUNA_SPECIES.drift_kelp.kelp) || null;

function spawnKelpStrand(world, sector, site, member, species, strain, slotPos) {
  const state = world.state;
  const plan = species.kelp;
  // The root sits clear of the site, out along its cast slot's own bearing.
  const center = world._toGlobal({ x: site.center.x, z: site.center.z }, sector.id);
  const ox = slotPos.x - center.x;
  const oz = slotPos.z - center.z;
  const reach = Math.hypot(ox, oz) || 1;
  const rootX = center.x + (ox / reach) * (reach + plan.standOff);
  const rootZ = center.z + (oz / reach) * (reach + plan.standOff);
  // The strand lies along the slot's phase — already a seeded draw — so it consumes none and
  // every other member of the cast keeps its place.
  const heading = Number(member.phase) || 0;
  const hx = Math.cos(heading), hz = Math.sin(heading);
  const px = -hz, pz = hx;
  const tier = effectiveRevelation(state);
  const label = scannerBiologyLabel(tier, species.signature);
  const name = tier >= 2 ? species.name : label;
  const shared = {
    strainId: strain ? strain.id : null,
    siteId: site.siteId,
    anatomy: species.anatomy || null,
    role: species.role || null,
    capturable: false,
    beamResist: 0,
    // Real mass on the Line. A 'fauna' has no combat profile of its own, and the attachment
    // authority takes a latch only on a body that wears a tether socket — without this the
    // Line refuses every organism (target_socket_unavailable). This is the loose-mass socket
    // rocks and wrecks wear.
    combatProfileId: 'combat_profile_tether_anchor',
    masslineTetherable: true,
  };
  const base = {
    speciesId: species.id,
    siteId: site.siteId,
    driveState: 'anchored',
    driveT: 0,
    latency: 0,
    attachTargetId: null,
    migration: null,
    stim: {},
    feedTarget: null,
    disguised: false,
    chainTo: null,
    bornAt: state.simTime || 0,
    phase: heading,
  };
  const dressing = world.active && Array.isArray(world.active.dressing) ? world.active.dressing : null;
  const root = world.helpers.spawnEntity({
    type: 'fauna',
    pos: { x: rootX, z: rootZ },
    rot: heading,
    radius: plan.rootRadius,
    collides: true,
    // A dynamic body of very large density (mass = density × radius³ ≈ 3700, about 230 hulls):
    // mass decides who moves. tickKelpStrands roots it to eco.anchor with a damped spring
    // queued on the physics membrane, so it budges only for a real shove and settles home.
    physicsBody: { dynamic: true, material: 'fauna', density: plan.rootDensity },
    homeSectorId: sector.id,
    hull: plan.rootHull,
    hullMax: plan.rootHull,
    data: {
      name,
      scanLabel: label,
      scannerSignalKind: 'anomaly',
      ...shared,
      ecology: {
        ...base,
        // The cast slot: kill the root and the strand is gone for good.
        faunaKey: member.faunaKey,
        anchor: { x: rootX, z: rootZ },
        kelpRoot: true,
        kelpLinks: [],
      },
    },
  });
  if (!root) return;
  if (dressing) dressing.push({ id: root.id, placeId: null, pos: root.pos, paletteClass: 'alien' });
  const links = root.data.ecology.kelpLinks;
  for (let i = 0; i < plan.links; i += 1) {
    // A gentle curve: the strand reads as frond, not as a rod.
    const along = plan.spacing * (i + 1);
    const across = plan.spacing * 0.45 * Math.sin(i * 0.9);
    const x = rootX + hx * along + px * across;
    const z = rootZ + hz * along + pz * across;
    const link = world.helpers.spawnEntity({
      type: 'fauna',
      pos: { x, z },
      rot: heading,
      radius: species.radius,
      collides: true,
      physicsBody: { dynamic: true, material: 'fauna', density: plan.linkDensity },
      homeSectorId: sector.id,
      hull: plan.linkHull,
      hullMax: plan.linkHull,
      data: {
        name,
        scanLabel: label,
        scannerSignalKind: 'anomaly',
        ...shared,
        ecology: {
          ...base,
          // A link is part of the root's slot, not a slot of its own.
          faunaKey: null,
          transient: true,
          anchor: { x, z },
          kelpRootId: root.id,
          kelpIndex: i,
        },
      },
    });
    if (!link) break;
    links.push(link.id);
    if (dressing) dressing.push({ id: link.id, placeId: null, pos: link.pos, paletteClass: 'alien' });
  }
}

/** The physics owner saves its attachments with the save. A stem is rebuilt from its strand
 *  every time the strand materializes, so a saved one that names no live stem — a save taken
 *  beside a strand, restored onto other bodies — is cut before the strand binds its own. */
function cutStrayKelpStems(world, state, physics) {
  const attachments = physics && physics.attachments;
  if (!(attachments instanceof Map)) return;
  for (const stem of [...attachments.values()]) {
    if (typeof stem.id !== 'string' || !stem.id.startsWith('kelp:')) continue;
    const [rootId, index] = stem.id.slice(5).split(':');
    const root = state.entities.get(Number(rootId));
    const links = root && root.data && root.data.ecology && root.data.ecology.kelpLinks;
    const i = Number(index);
    const live = faunaBody(root) && root.data.ecology.kelpRoot === true && Array.isArray(links)
      && links[i] === stem.targetId && (i === 0 ? root.id === stem.ownerId : links[i - 1] === stem.ownerId);
    if (!live && typeof physics.cutAttachment === 'function') {
      physics.cutAttachment({ attachmentId: stem.id, reason: 'stray', tick: state.tick });
    }
  }
}

/** A link of the strand at index `at` is gone: prune it from kelpLinks now and mark every
 *  link beyond it to wither after the kelp tune's beat (state.simTime). `kelpCutAt` is the
 *  first downstream index in the pruned list — the gap sits just before it — so the tick
 *  binds no stem across the cut while the chunk withers. */
function kelpSeverStrand(state, root, at, now) {
  const eco = root && root.data && root.data.ecology;
  if (!eco || eco.kelpRoot !== true || !Array.isArray(eco.kelpLinks)) return;
  if (!(at >= 0) || at >= eco.kelpLinks.length) return;
  eco.kelpLinks.splice(at, 1);
  eco.kelpCutAt = at;
  const witherAt = now + ((KELP && KELP.witherAfterS) || 1.5);
  for (let i = at; i < eco.kelpLinks.length; i += 1) {
    const link = state.entities.get(eco.kelpLinks[i]);
    const leco = link && link.data && link.data.ecology;
    if (leco) leco.kelpWitherAt = witherAt;
  }
}

/** Per tick: bind each strand's stems as its bodies reach the physics owner, root the
 *  holdfast to its anchor, wither a severed chunk, and drag a hull that is inside a link.
 *  `hasKelp` is the tick's own count of roots, so a sector without a strand pays nothing
 *  here. A link's place and facing stay the physics owner's; the frond art is turned along
 *  its stem by the renderer. */
function tickKelpStrands(world, state, fauna, player, now, dt, hasKelp) {
  if (!hasKelp || !KELP) return;
  const physics = world.helpers && world.helpers.combatPhysics;
  const canBind = !!(physics && typeof physics.createAttachment === 'function');
  const hull = player && player.pos && player.vel && Number.isFinite(player.radius) ? player : null;
  const reach = (hull ? player.radius : 8) + FAUNA_SPECIES.drift_kelp.radius + KELP.tanglePad;
  let tangled = 0;
  let told = null;
  for (const e of fauna) {
    const eco = e.data.ecology;
    if (!eco.kelpRoot || e.alive === false) continue;
    const links = eco.kelpLinks;
    if (!Array.isArray(links)) continue;
    // A link removed without the entity:killed flow (residency, restore) severs the strand
    // the same way a shot link does: prune it and wither what hung beyond it.
    for (let i = 0; i < links.length; i += 1) {
      if (!faunaBody(state.entities.get(links[i]))) {
        kelpSeverStrand(state, e, i, now);
        break;
      }
    }
    // The wither beat is up: the severed chunk goes the way a whole strand goes when its
    // root dies (removeEntity, immediate), and its stems are cut as strays. What hung
    // upstream of the cut stays rooted and stemmed.
    if (eco.kelpCutAt != null && eco.kelpCutAt < links.length) {
      const head = state.entities.get(links[eco.kelpCutAt]);
      const headEco = head && head.data && head.data.ecology;
      if (headEco && Number.isFinite(headEco.kelpWitherAt) && now >= headEco.kelpWitherAt) {
        for (let i = eco.kelpCutAt; i < links.length; i += 1) {
          const link = state.entities.get(links[i]);
          if (link && link.alive !== false && world.helpers && typeof world.helpers.removeEntity === 'function') {
            world.helpers.removeEntity(link.id, { immediate: true });
          }
        }
        links.length = eco.kelpCutAt;
        eco.kelpCutAt = null;
        eco.kelpBound = Math.min(eco.kelpBound || 0, links.length);
        if (canBind) cutStrayKelpStems(world, state, physics);
      }
    }
    // Rooting: a damped spring back to the holdfast's anchor, queued as an impulse on the
    // physics membrane (the seam every fauna body is pushed through) with this body's own
    // resolved mass, so mass decides who moves and the pull costs nothing at rest.
    const anchor = eco.anchor;
    if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.z)
        && Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z)) {
      const offX = e.pos.x - anchor.x;
      const offZ = e.pos.z - anchor.z;
      const velX = e.vel && Number.isFinite(e.vel.x) ? e.vel.x : 0;
      const velZ = e.vel && Number.isFinite(e.vel.z) ? e.vel.z : 0;
      if (offX || offZ || velX || velZ) {
        const spec = resolvePhysicsBodySpec(e);
        const mass = spec && spec.mass;
        if (mass > 0 && Number.isFinite(mass)) {
          const k = KELP.rootAnchorK ?? 0.25;
          const damp = KELP.rootAnchorDamp ?? 0.7;
          queuePhysicsImpulse(e, {
            x: mass * (-k * offX - damp * velX) * dt, y: 0,
            z: mass * (-k * offZ - damp * velZ) * dt,
          });
        }
      }
    }
    if (!links.length) continue;
    // Never bind a stem across a severed gap: the downstream chunk is withering, not rooted.
    const bindLimit = eco.kelpCutAt != null ? Math.min(links.length, eco.kelpCutAt) : links.length;
    if (canBind && (eco.kelpBound || 0) < bindLimit) {
      cutStrayKelpStems(world, state, physics);
      let bound = eco.kelpBound || 0;
      while (bound < bindLimit) {
        const link = state.entities.get(links[bound]);
        const parent = state.entities.get(bound === 0 ? e.id : links[bound - 1]);
        // A link gone before its stem bound is already pruned above; this guards the rest.
        if (!faunaBody(link) || !faunaBody(parent)) { bound += 1; continue; }
        const id = `kelp:${e.id}:${bound}`;
        // A stem the owner already holds (a strand whose bodies it admitted first) is bound.
        const made = (physics.attachments instanceof Map && physics.attachments.has(id))
          || physics.createAttachment({
            attachmentId: id,
            ownerId: parent.id,
            targetId: link.id,
            restLength: KELP.spacing,
            defId: 'kelp_stem',
            spring: KELP.stem,
            tick: state.tick,
          });
        // A body the owner has not admitted yet: bind it on a later tick.
        if (!made) break;
        bound += 1;
      }
      eco.kelpBound = bound;
    }
    if (!hull) continue;
    let inside = false;
    for (let i = 0; i < links.length; i += 1) {
      const link = state.entities.get(links[i]);
      if (faunaBody(link) && dist2(player.pos.x, player.pos.z, link.pos.x, link.pos.z) < reach * reach) {
        inside = true;
        tangled += 1;
      }
    }
    if (inside && now >= (eco.kelpTangleTellAt || 0)) {
      eco.kelpTangleTellAt = now + 8;
      told = eco;
    }
  }
  if (told) {
    world.bus.emit('toast', {
      text: 'Drift kelp wraps the hull and drags. Burn clear, or put a Line on a link and swing.',
      kind: 'info', ttl: 4,
    });
  }
  // The grip is a player impulse with a named source through the physics membrane — the
  // same drag rule the adhesive tendrils use. The hull's velocity is never written here.
  if (tangled && (player.vel.x || player.vel.z)) {
    const damp = Math.max(0, 1 - KELP.tangleDamp * tangled * dt);
    queuePlayerImpulse(state, player, player.vel.x * (damp - 1), player.vel.z * (damp - 1),
      'alienEcologyKelpTangle', { continuous: true, dt });
  }
}

function tickFauna(world, e, site, rec, coherent, shepherdBySite, player, now, dt, sectorId,
  predatorAlive = false, weatherSlow = false, stealthM = 1, siteFauna = null) {
  const state = world && world.state;
  const eco = e.data.ecology;
  const species = faunaSpeciesById(eco.speciesId);
  if (!species || !state) return;
  if (species.shellback) {
    if (eco.shellbackUntil && now >= eco.shellbackUntil) {
      eco.shellbackUntil = 0;
      // A later heavy hit may fold it again (damage.js reads this latch for its hull floor).
      eco.shellbackStruck = false;
      eco.driveState = 'drift';
      // Restore the exact spawn body: mass from the same density function the spawn spec feeds
      // (defaultMass over the authored density), inertia by the same ½·m·r² rule the body
      // normalizer derives at spawn — no pop on uncurl.
      const spawnMass = defaultMass(e, e.radius);
      syncDerivedPhysicsMass(e, spawnMass, 0.5 * spawnMass * e.radius * e.radius, e.radius);
      // Resume grazing from wherever the ball came to rest.
      if (Math.hypot(e.vel?.x || 0, e.vel?.z || 0) > 1) {
        eco.shellbackHeading = Math.atan2(e.vel.z, e.vel.x);
      }
      // Nudge clear if the ball came to rest overlapped with a wall or body: uncurl changes
      // mass only, so any overlap is the ball's to keep — and a sleeping body never wakes
      // to resolve it. One shove away from the nearest overlapped collider, through the
      // physics membrane like every other fauna push. (Once per curl, so the scan is rare.)
      const list = state.entityList || [];
      let awayX = 0; let awayZ = 0; let nearest = Infinity;
      for (const other of list) {
        if (!other || other === e || other.alive === false || !other.collides || other.type === 'projectile') continue;
        const reach = (e.radius || 0) + (other.radius || 0);
        if (!(reach > 0)) continue;
        const dx = e.pos.x - other.pos.x; const dz = e.pos.z - other.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < reach * reach && d2 < nearest) { nearest = d2; awayX = dx; awayZ = dz; }
      }
      if (nearest !== Infinity) {
        const len = Math.hypot(awayX, awayZ);
        const ang = len > 0.001 ? Math.atan2(awayZ, awayX) : (eco.phase || 0);
        const specNow = resolvePhysicsBodySpec(e);
        if (specNow && specNow.mass > 0) {
          queuePhysicsImpulse(e, {
            x: specNow.mass * Math.cos(ang) * 12, y: 0,
            z: specNow.mass * Math.sin(ang) * 12,
          });
        }
      }
    }
    // Curled, it is a rigid ball: the physics owner moves it and nothing steers it.
    if (eco.shellbackUntil || eco.driveState === 'shellback_curl') return;
    // Uncurled, it grazes: the same slow meander other fauna use (a roaming target point
    // around the anchor, from simTime + phase), steered through the physics membrane with
    // this body's own resolved mass — never by writing its position. Beyond the site's
    // close band it steers back to the site centre instead of roaming on.
    const anchor = eco.anchor && Number.isFinite(eco.anchor.x) && Number.isFinite(eco.anchor.z)
      ? eco.anchor : { x: e.pos.x, z: e.pos.z };
    const centre = site && site.center && world._toGlobal
      ? world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId)
      : anchor;
    const siteRadius = (site && site.arrivalBands && Number(site.arrivalBands.close)) || 420;
    let targetX;
    let targetZ;
    if (Math.hypot(e.pos.x - centre.x, e.pos.z - centre.z) > siteRadius) {
      targetX = centre.x;
      targetZ = centre.z;
    } else {
      const w = now * 0.05 + (eco.phase || 0);
      targetX = anchor.x + Math.cos(w) * 60;
      targetZ = anchor.z + Math.sin(w * 0.9) * 60;
    }
    const desired = Math.atan2(targetZ - e.pos.z, targetX - e.pos.x);
    // The heading lives on the ecology record, not e.rot: the physics owner rewrites e.rot
    // from the body every sync, which would reset the turn to the spawn heading each tick.
    if (!Number.isFinite(eco.shellbackHeading)) eco.shellbackHeading = e.rot || 0;
    eco.shellbackHeading = angleLerp(eco.shellbackHeading, desired, Math.min(1, (species.turnRate || 0.4) * dt));
    e.rot = eco.shellbackHeading;
    const grazeSpeed = Math.min(9, Math.max(6, species.speed || 8));
    const spec = resolvePhysicsBodySpec(e);
    const mass = spec && spec.mass;
    if (mass > 0 && Number.isFinite(mass)) {
      const gain = Math.min(1, dt * 2);
      queuePhysicsImpulse(e, {
        x: mass * (Math.cos(eco.shellbackHeading) * grazeSpeed - (e.vel?.x || 0)) * gain, y: 0,
        z: mass * (Math.sin(eco.shellbackHeading) * grazeSpeed - (e.vel?.z || 0)) * gain,
      });
    }
    return; // the physics owner moves the grazer
  }
  eco.driveT = (eco.driveT || 0) + dt;

  // AE-171 — juvenile promotion: rupture-spawned juveniles that survive on an awake/bloom
  // site mature into full adults (transient — they still never persist in deadFauna).
  if (eco.juvenile && Number.isFinite(eco.bornAt) && (now - eco.bornAt) > 120
      && (rec.state === 'awake' || rec.state === 'bloom')) {
    eco.juvenile = false;
    e.radius = species.radius;
    e.data.scannerSignalKind = 'anomaly';
    // Radius grew: invalidate footprint-epoch caches (hash query pads, uncovered-static
    // lists) that are sized from the member's spawn-stable radius assumption.
    bumpCollidesFlipEpoch();
    const label = scannerBiologyLabel(effectiveRevelation(state), species.signature);
    e.data.scanLabel = label;
    e.data.name = effectiveRevelation(state) >= 2 ? species.name : `${label} (adult)`;
  }

  // ── AE-059 capture: a massline latch immobilizes capturable species. ──
  const tether = state.player && state.player.tether;
  const latched = !!((species.capturable || species.repairer) && tether && tether.active && tether.targetId === e.id);
  if (latched) {
    if (species.repairer && eco.driveState === 'repair') eco.yankedFromRepair = true;
    const rel = Math.hypot((e.vel?.x || 0) - (player?.vel?.x || 0),
      (e.vel?.z || 0) - (player?.vel?.z || 0));
    const vx = e.vel?.x || 0, vz = e.vel?.z || 0;
    const acceleration = eco.captureLastVelocity
      ? Math.hypot(vx - eco.captureLastVelocity.x, vz - eco.captureLastVelocity.z) / dt : 0;
    eco.captureLastVelocity = { x: vx, z: vz };
    const cradle = fittedModuleDefs(state).reduce((mult, def) => {
      const value = Number(def?.mods?.captureSurvivalMult);
      return Number.isFinite(value) && value > 0 ? Math.min(mult, value) : mult;
    }, 1);
    const load = Math.max(0, (rel - 20) / 40) + Math.max(0, (acceleration - 40) / 80);
    eco.captureStress = Math.min(2, Math.max(0, (eco.captureStress || 0) + dt * (load * cradle - 0.15)));
    if (eco.captureStress >= 0.5 && !eco.captureWarned) {
      eco.captureWarned = true;
      world.bus.emit('toast', { text: 'Specimen struggling — ease the tow before cradling it.', kind: 'warn', ttl: 4 });
    }
    eco.driveState = 'captured';
    eco.driveT = 0;
    return; // physics tows it; no self-motion
  }
  eco.captureLastVelocity = null;
  eco.captureStress = Math.max(0, (eco.captureStress || 0) - dt * 0.25);
  if (eco.captureStress < 0.5) eco.captureWarned = false;
  if (eco.driveState === 'captured') {
    const yanked = faunaRepairYank(species, eco);
    if (yanked) {
      eco.yankedFromRepair = false;
      eco.yankUntil = now + 6;
      setDrive(eco, yanked);
      if (world.bus) world.bus.emit('toast', {
        text: 'The suture mite comes off the seam defensive — it was knitting that breach.',
        kind: 'warn', ttl: 4,
      });
    } else eco.driveState = 'drift';
  }

  if (eco.speciesId === 'hull_leech' && eco.attachTargetId != null) {
    const target = state.entities.get(eco.attachTargetId);
    if (!target || target.alive === false || target.occupantGeneration !== eco.attachGeneration
      || target.id !== state.playerId || target.homeSectorId && target.homeSectorId !== sectorId) {
      detachHullLeech(world, e, 'target_lost');
    } else {
      // A burning hull, a venting gun, or a hot plate kills the leech in place.
      // status_burning is the live burn id; status_burn is accepted beside it.
      const statuses = state.combat?.entities?.[target.id]?.statuses;
      const mounts = target.data?.weapons;
      let gunLocked = false;
      if (Array.isArray(mounts)) {
        for (let i = 0; i < mounts.length; i++) {
          if (mounts[i] && now < (mounts[i]._lockUntil || 0)) { gunLocked = true; break; }
        }
      }
      const hostBurn = !!(statuses?.status_burn || statuses?.status_burning)
        || gunLocked
        || (Number(target.heat) || 0) >= 36;
      if (hostBurn && !eco.calcified) {
        eco.calcified = true;
        e.data.material = 'calcite';
        world.bus.emit('toast', {
          text: 'Thermal surge — attached hull leech calcifies into a brittle sterile crust.',
          kind: 'info', ttl: 5,
        });
      }
      const quiet = eco.calcified !== true && Math.hypot(target.vel?.x || 0, target.vel?.z || 0) < 8;
      eco.quietT = quiet ? (eco.quietT || 0) + dt : 0;
      if (eco.calcified !== true && eco.quietT >= 8) detachHullLeech(world, e, 'quiet');
      else {
        const angle = (target.rot || 0) + (eco.attachAngle ?? Math.PI / 2);
        const radius = (target.radius || 10) + species.radius * 0.5;
        e.pos.x = target.pos.x + Math.cos(angle) * radius;
        e.pos.z = target.pos.z + Math.sin(angle) * radius;
        e.rot = angle;
        if (eco.calcified !== true) {
          const ae = ensureAlienEcologyState(state);
          ae.exposure = Math.min(1, (ae.exposure || 0) + dt * 0.015);
        }
        return;
      }
    }
  }

  // ── AE-096 precursor_tone: inside a suppression field, fauna scatter outward — the
  // machine's volume overrides every other drive. ──
  const local = world._toLocal ? world._toLocal(e.pos, sectorId) : e.pos;
  const sup = suppressionFieldAt(sectorId, local.x, local.z)
    || shepherdFieldAt(state, sectorId, local.x, local.z); // AE-233: moving pocket
  if (sup) {
    const supCx = sup.center ? sup.center.x : sup.pos.x;
    const supCz = sup.center ? sup.center.z : sup.pos.z;
    const gx = site ? world._toGlobal({ x: supCx, z: supCz }, sectorId) : null;
    if (gx) {
      const ang = Math.atan2(e.pos.z - gx.z, e.pos.x - gx.x);
      // An authored 0 is a real 0: sessile anchors stay pinned in the pocket.
      const push = Number.isFinite(species.fleeSpeed) ? species.fleeSpeed
        : Number.isFinite(species.speed) ? species.speed : 20;
      e.rot = angleLerp(e.rot, ang, Math.min(1, species.turnRate * dt * 2));
      e.pos.x += Math.cos(e.rot) * push * dt;
      e.pos.z += Math.sin(e.rot) * push * dt;
      eco.suppressedT = (eco.suppressedT || 0) + dt;
      if (eco.echo != null) eco.echo = null;
      return;
    }
  }
  eco.suppressedT = 0;

  // A severed relay does not stop the animal. Strains that leaned on the broadcast
  // take longer to answer and cannot hold a shared heading.
  const priors = (ALIEN_STRAINS[site.strainId] && ALIEN_STRAINS[site.strainId].memoryPriors) || null;
  const dep = priors && Number.isFinite(priors.relayDependency) ? priors.relayDependency : 0.5;

  const awake = rec.state === 'awake' || rec.state === 'bloom';
  // AE-123 (G11) — Quiet Mask: a damped hull presents a smaller signature; fauna notice
  // you later and accrue stimulus slower. (stealthM arrives hoisted — one eval per tick.)
  const alertR = species.alertR * stealthM * (awake ? 1.35 : 1) * (coherent ? 1 : species.coherenceLoss.alertMult);
  const px = player && player.pos ? player.pos.x : null;
  const pz = player && player.pos ? player.pos.z : null;
  const playerD = px != null ? Math.sqrt(dist2(e.pos.x, e.pos.z, px, pz)) : Infinity;

  // ── AE-051 stimulus accumulation ──
  // heat: sustained high speed close by (drive plume reads warm)
  const stim = eco.stim || (eco.stim = {});
  const playerSpeed = player && player.vel ? Math.sqrt(player.vel.x * player.vel.x + player.vel.z * player.vel.z) : 0;
  const sens = species.stimuli || {};
  stim.heat = clampStim(stim.heat, (sens.heat || 0) * stealthM * (playerSpeed > 40 && playerD < alertR * 1.4 ? 1 : 0) * dt);
  // Nursery illumination is an actual scanner pulse, never passive proximity.
  stim.scan = clampStim(stim.scan, (sens.scan || 0) * stealthM * (!site.nursery && playerD < (species.alertR * stealthM * 0.5) ? 1 : 0) * dt);
  stim.mass = clampStim(stim.mass, (sens.mass || 0) * stealthM * (playerD < alertR ? 1 : 0) * dt);

  // Furnace Maw heat rule: shadow at range until the target is heat-saturated, then charge.
  if (species.heatHunter && px != null) {
    eco.heatSat = Math.max(0, (eco.heatSat || 0)
      + (playerSpeed > 55 && playerD < alertR * 1.4 ? dt * (sens.heat || 1) : -dt * 0.5));
  }

  // Relay broadcast: coherent fauna bias headings toward the shepherd's slow consensus turn.
  const shepherd = shepherdBySite ? (shepherdBySite.get(site.siteId) || null) : null;

  // ── AE-124 (G10) lure override: a burning lure outranks the player plume for
  // heat-sensitive drives until it burns out. ──
  const aeL = ensureAlienEcologyState(state);
  // Newest burning lure first: an older thrown beacon must not mask the one just lit
  // (the heat-trial lure included). Lures are pushed in time order.
  let lure = null;
  const lureList = aeL.lures || [];
  const lureR2 = Math.pow(alertR * 4, 2);
  for (let li = lureList.length - 1; li >= 0; li--) {
    const l = lureList[li];
    if (l && l.sectorId === sectorId && l.until > now && dist2(e.pos.x, e.pos.z, l.x, l.z) < lureR2) {
      lure = l;
      break;
    }
  }
  if (lure && ((sens.heat || 0) >= 0.6 || species.heatHunter)) {
    eco.lureTarget = { x: lure.x, z: lure.z };
  } else if (eco.lureTarget && Number(eco.lureTarget.until) > now) {
    // A scripted lure point (claim torches, bait-trap beacon) carries its own expiry and
    // holds until it burns out — clearing it here every tick meant nothing ever steered.
  } else {
    eco.lureTarget = null;
    // A cold maw follows a wake eel that is already trailing. Heat still outranks the trail.
    if (species.heatHunter && (eco.heatSat || 0) <= 3) {
      let leader = null;
      let leaderD = Infinity;
      const reach = Number(species.alertR) || 0;
      for (const f of siteFauna || []) {
        if (!f || f === e || f.alive === false || !f.pos || !f.data || !f.data.ecology) continue;
        if (f.data.ecology.siteId !== site.siteId) continue;
        const other = faunaSpeciesById(f.data.ecology.speciesId);
        if (!faunaWakeLeadsHunter(species, other, f.data.ecology.driveState, false)) continue;
        const d = Math.hypot(e.pos.x - f.pos.x, e.pos.z - f.pos.z);
        if (d <= reach && d < leaderD) { leaderD = d; leader = f; }
      }
      if (leader) {
        eco.lureTarget = { x: leader.pos.x, z: leader.pos.z };
        if (!eco.wakeLeadTold && world.bus) {
          eco.wakeLeadTold = true;
          world.bus.emit('comms:log', {
            from: 'Field notebook', kind: 'ecology',
            text: "The wake eel's trail is leading the furnace maw in.",
          });
        }
      }
    }
  }

  // ── stimulus → drive resolution (doc 02 grammar) ──
  const stimulated = playerD < alertR || (stim.heat || 0) > 0.8 || !!eco.lureTarget;
  if (stimulated) eco.stimulusT = (eco.stimulusT || 0) + dt;
  else eco.stimulusT = 0;
  const latency = species.coherenceLoss.latency * (0.7 + 0.6 * dep);
  const reacted = coherent || (eco.stimulusT || 0) >= latency;

  // Feed signal wins over curiosity: a fresh rupture pulls feeders toward it.
  const feedSignal = rec.signals && rec.signals.find((s) => s.kind === 'spore_density');
  if (feedSignal && (sens.spore_density || 0) > 0 && eco.driveState !== 'feed' && eco.driveState !== 'flee') {
    const was = eco.driveState;
    eco.feedTarget = { x: feedSignal.pos.x, z: feedSignal.pos.z };
    setDrive(eco, 'feed');
    if (feedSignal.vent && species.role === 'grazer' && was !== 'feed' && !rec.ventGrazersTold) {
      rec.ventGrazersTold = true;
      if (world.bus) world.bus.emit('toast', {
        text: "Grazers break off and feed on the stone lung's exhale.",
        kind: 'info', ttl: 4,
      });
    }
  }

  // AE-169 — heatWakes sites: dormant fauna also read a sustained warm plume as a wake
  // stimulus (the yard/cable sites rise on drive heat, not just the beam).
  if (species.dormant && eco.driveState === 'dormant' && site && site.heatWakes
      && (stim.heat || 0) > 0.8) {
    setDrive(eco, species.drives.curious);
    stim.vibration = 1;
  }

  // D07 predator silence: a live heat-hunter on the field flattens every smaller drive —
  // prey species hold station instead of investigating while the hunter patrols.
  const silenced = predatorAlive && !species.heatHunter && !species.trails
    && playerD >= species.threatenR && eco.driveState !== 'flee'
    && eco.driveState !== 'feed' && eco.driveState !== 'captured';
  if (silenced) {
    eco.stimulusT = 0;
    if (eco.driveState !== species.drives.idle) setDrive(eco, species.drives.idle);
  }

  const approach = resolveFaunaApproachDrive(species, {
    playerD,
    noticeR: alertR,
    awake,
    heatSaturated: (eco.heatSat || 0) > 3,
    reacted,
    silenced,
    currentDrive: eco.driveState,
  });
  if (approach) setDrive(eco, approach);
  else if (eco.driveState === 'idle') setDrive(eco, species.drives.idle);

  // Resolve the decoy after ordinary proximity so that it cannot be overwritten
  // by the cold player's idle/shadow response. Panic, feeding and capture win.
  if (eco.lureTarget && eco.driveState !== 'flee'
      && eco.driveState !== 'feed' && eco.driveState !== 'captured') {
    setDrive(eco, species.heatHunter ? 'charge' : 'investigate');
  }

  // ── fh2-u-food-web: the sector's one live hunt ──
  // The hunter keeps its drive on the prey it picked. A live trail, a burning lure or a
  // provoked charge settles above as 'charge' and pulls it off; the hunt step then lets the
  // prey go. Every other body of that prey species inside its own notice ring breaks away
  // from the hunter.
  const hunt = aeL.hunt && aeL.hunt.sectorId === sectorId && aeL.hunt.siteId === site.siteId ? aeL.hunt : null;
  if (hunt && eco.driveState !== 'flee' && eco.driveState !== 'feed' && eco.driveState !== 'captured') {
    if (hunt.predatorId === e.id) {
      if (eco.driveState !== 'charge') setDrive(eco, 'hunt');
    } else if (species.id === hunt.preySpecies && !species.sessile && !species.dormant) {
      const hunter = state.entities.get(hunt.predatorId);
      if (faunaBody(hunter) && dist2(e.pos.x, e.pos.z, hunter.pos.x, hunter.pos.z) < species.alertR * species.alertR) {
        eco.fleeFrom = { x: hunter.pos.x, z: hunter.pos.z };
        setDrive(eco, 'flee');
      }
    }
  }

  if (species.heatHunter && playerD >= (Number(species.threatenR) || 0) && playerD < alertR) {
    const aeTrial = ensureAlienEcologyState(state);
    const hadNote = !!(aeTrial.heatTrial && aeTrial.heatTrial.note);
    aeTrial.heatTrial = noteHeatTrial(aeTrial.heatTrial, {
      heat: (eco.heatSat || 0) > 3,
      drive: eco.driveState,
      // The whole notice band outside the panic ring is one range.
      geometryKey: 0,
    });
    if (!hadNote && aeTrial.heatTrial.note && !aeTrial.heatTrial.spoken && world.bus && world.bus.emit) {
      aeTrial.heatTrial.spoken = true;
      world.bus.emit('comms:log', {
        // The maw is not named before the reveal ladder allows it.
        from: effectiveRevelation(state) >= 2 && species.name ? species.name : 'Field notebook',
        kind: 'ecology',
        text: aeTrial.heatTrial.note,
      });
    }
  }

  // AE-172 flee wave (D09): a kill at this site scatters the whole cast — the killed
  // species panics instantly; unrelated species flip after the propagation delay. Applied
  // after stimulus resolution so the panic cascade outranks curiosity/defend overrides.
  const wave = rec.fleeWave;
  if (site.nursery) applyNurseryDrive(eco, rec);
  if (wave && now < wave.until && !species.dormant
      && eco.driveState !== 'captured' && eco.driveState !== 'feed') {
    if (now >= wave.delayUntil || eco.speciesId === wave.speciesId) {
      eco.fleeFrom = { x: wave.x, z: wave.z };
      if (eco.driveState !== 'flee') setDrive(eco, 'flee');
    }
  }

  // A quiet/purge release outranks nearby hull curiosity during its recovery window.
  // Resolve flee before the switch so the body actually leaves reattachment range.
  if (species.id === 'hull_leech' && now < (eco.detachUntil || 0)) setDrive(eco, 'flee');

  const alarmUntil = Math.max(Number(eco.flinchUntil) || 0, Number(eco.scatterUntil) || 0);
  if (now < alarmUntil && !species.sessile && species.dormant !== true
      && eco.driveState !== 'captured' && eco.driveState !== 'feed') {
    if (eco.fleeFrom == null && px != null) eco.fleeFrom = { x: px, z: pz };
    if (eco.driveState !== 'flee') setDrive(eco, 'flee');
  }
  if (species.repairer && now < (Number(eco.yankUntil) || 0)
      && eco.driveState !== 'captured' && eco.driveState !== 'feed' && eco.driveState !== 'flee') {
    if (eco.driveState !== 'defend') setDrive(eco, 'defend');
  }

  // ── drive behaviors: kinematic steering toward intent ──
  if (eco.echo != null) eco.echo = null;
  const speedMult = coherent ? 1 : species.coherenceLoss.speedMult;
  const siteGlobalAnchor = eco.anchor;
  let targetX = null;
  let targetZ = null;
  let speed = species.speed * speedMult;

  switch (eco.driveState) {
    case 'dormant': {
      // Casket worm: holds still in the wreck cavity; vibration stimulus wakes it.
      targetX = e.pos.x; targetZ = e.pos.z; speed = 0;
      break;
    }
    case 'anchored': {
      // Anchor beast: sessile — only rotates to track the strongest stimulus.
      // AE-163 stone lung exhale: sessile filters vent aerosol on a period — each exhale
      // nudges the site C reading and reads as a plume on the band.
      if (species.ventPeriodS) {
        eco.nextVentAt = eco.nextVentAt
          || now + species.ventPeriodS * (0.4 + (eco.phase % 1) * 0.6);
        if (now >= eco.nextVentAt) {
          eco.nextVentAt = now + species.ventPeriodS;
          rec.siteC = Math.min(0.2, (rec.siteC || 0) + 0.003);
          if (faunaVentFeeds(species)) {
            rec.signals = rec.signals || [];
            rec.signals.push({ kind: 'spore_density', pos: { x: e.pos.x, z: e.pos.z }, t: now, vent: true });
            if (rec.signals.length > 8) rec.signals.shift();
          }
          if (world.bus) {
            world.bus.emit('alienEcology:vented', { siteId: site.siteId, x: e.pos.x, z: e.pos.z });
            if (playerD < 700) {
              world.bus.emit('toast', {
                text: 'The rock exhales — a spore plume rolls off the buried mantle.', kind: 'info', ttl: 4,
              });
            }
          }
        }
      }
      if (px != null && playerD < alertR) {
        e.rot = angleLerp(e.rot, Math.atan2(pz - e.pos.z, px - e.pos.x), Math.min(1, species.turnRate * dt));
      }
      return;
    }
    case 'repair': {
      // Suture mite: slow seam orbit around the anchor — the organism is knitting the
      // colony's breaches, so its circuit hugs the hull line.
      const w = now * 0.12 + eco.phase;
      targetX = siteGlobalAnchor.x + Math.cos(w) * 26;
      targetZ = siteGlobalAnchor.z + Math.sin(w) * 20;
      speed *= 0.5;
      break;
    }
    case 'drift': {
      // A dumb host on a recorded lane repeats that fragment. It does not learn a route.
      const echoPoints = echoApplies(species, site)
        ? site.routeEcho.waypoints.map((wpt) => {
          const ox = Number(wpt.x);
          const oz = Number(wpt.z);
          const local = {
            x: site.center.x + (Number.isFinite(ox) ? ox : 0),
            z: site.center.z + (Number.isFinite(oz) ? oz : 0),
          };
          return world._toGlobal ? world._toGlobal(local, sectorId) : local;
        })
        : null;
      const heatSeek = (sens.heat || 0) >= 0.9 && px != null && stim.heat > 0.5;
      if (echoPoints && !heatSeek) {
        const i = stepEchoIndex(e.pos, echoPoints, eco.echoIndex);
        eco.echoIndex = i;
        eco.echo = 'lane';
        targetX = echoPoints[i].x;
        targetZ = echoPoints[i].z;
        speed *= 0.45;
        const place = chartPlace(site, HUMAN_DOCK_CHART);
        const last = echoPoints[echoPoints.length - 1];
        if (place && last && Math.hypot(e.pos.x - last.x, e.pos.z - last.z) <= ECHO_REACH) {
          fileChartDiscovery(world, site, { text: place.text, x: last.x, z: last.z });
        }
        break;
      }
      // Slow meander around the anchor: deterministic wander from simTime + phase.
      const w = now * 0.05 + eco.phase;
      targetX = siteGlobalAnchor.x + Math.cos(w) * 60;
      targetZ = siteGlobalAnchor.z + Math.sin(w * 0.9) * 60;
      speed *= 0.45;
      // Lantern cysts drift toward heat sources instead.
      if (heatSeek) { targetX = px; targetZ = pz; }
      break;
    }
    case 'forage': {
      const w = now * 0.08 + eco.phase;
      targetX = siteGlobalAnchor.x + Math.cos(w) * 110;
      targetZ = siteGlobalAnchor.z + Math.sin(w) * 110;
      speed *= 0.6;
      const pile = faunaDebrisPile(species, eco, playerD);
      if (pile && !eco.pile && world.helpers && typeof world.helpers.spawnEntity === 'function') {
        eco.pile = pile;
        const spawned = world.helpers.spawnEntity({
          type: 'pickup',
          pos: { x: e.pos.x, z: e.pos.z },
          vel: { x: 0, z: 0 },
          radius: 2.2,
          homeSectorId: e.homeSectorId,
          data: {
            kind: 'cargo', commodityId: pile.commodityId, amount: pile.qty,
            name: pile.label, scanLabel: pile.label, faunaPileOf: e.id,
          },
        });
        if (spawned && spawned.id != null) eco.pileEntityId = spawned.id;
        if (world.bus) world.bus.emit('toast', {
          text: 'The archive crab finishes a pile — arranged debris, still readable.',
          kind: 'discovery', ttl: 5,
        });
      }
      break;
    }
    case 'feed': {
      // A hunter that has eaten holds over its kill for its feed window, then moves on.
      if (eco.feedUntil && now >= eco.feedUntil) {
        eco.feedTarget = null;
        eco.feedUntil = 0;
        setDrive(eco, species.drives.idle);
        break;
      }
      // Move to the rupture point and hold while the signal is fresh.
      if (!eco.feedTarget) { setDrive(eco, species.drives.idle); break; }
      targetX = eco.feedTarget.x; targetZ = eco.feedTarget.z;
      const d = Math.sqrt(dist2(e.pos.x, e.pos.z, targetX, targetZ));
      if (d < 24) { targetX = e.pos.x; targetZ = e.pos.z; speed *= 0.2; }
      break;
    }
    case 'migrate': {
      // Walk the waypoint loop — route memory, not intent (mourning kite).
      const mig = eco.migration;
      // AE-164 chainFollow: a pilgrim segment steers to the segment ahead, not to the
      // route — the line is the unit, not the waypoint.
      if (species.chainFollow) {
        let leader = eco.chainTo != null && state.entities.get(eco.chainTo);
        if (!leader || leader.alive === false
            || !leader.data || !leader.data.ecology || leader.data.ecology.speciesId !== species.id) {
          // re-acquire the nearest same-species segment on this site — the tick's
          // sector-scoped fauna list carries every data.ecology entity in entityList
          // order, so the rescan walks it instead of the full list.
          leader = null;
          let bestD = Infinity;
          for (const f of (siteFauna || indexedTypeScan(state, 'fauna'))) {
            if (!f || f === e || f.alive === false || !f.data || !f.data.ecology) continue;
            if (f.data.ecology.speciesId !== species.id || f.data.ecology.siteId !== site.siteId) continue;
            const d = dist2(e.pos.x, e.pos.z, f.pos.x, f.pos.z);
            if (d < bestD) { bestD = d; leader = f; }
          }
          eco.chainTo = leader ? leader.id : null;
        }
        if (leader) {
          targetX = leader.pos.x - Math.cos(leader.rot) * species.preferredR * 0.4;
          targetZ = leader.pos.z - Math.sin(leader.rot) * species.preferredR * 0.4;
          speed *= 0.9;
          break;
        }
      }
      if (mig && mig.route && mig.route.length) {
        const wp = mig.route[mig.index % mig.route.length];
        targetX = wp.x; targetZ = wp.z;
        if (dist2(e.pos.x, e.pos.z, wp.x, wp.z) < 40 * 40) mig.index += 1;
        // D08: a live front slows the march — procession speed drops on weather.
        speed *= 0.55 * (weatherSlow ? FIELD_LANGUAGE.weatherMigrateMult : 1);
      } else {
        setDrive(eco, 'drift');
      }
      break;
    }
    case 'investigate': {
      // AE-124: a live lure target replaces the player as the stimulus point.
      const tx = eco.lureTarget ? eco.lureTarget.x : px;
      const tz = eco.lureTarget ? eco.lureTarget.z : pz;
      const td = eco.lureTarget ? Math.sqrt(dist2(e.pos.x, e.pos.z, tx, tz)) : playerD;
      if (tx == null) { setDrive(eco, species.drives.idle); break; }
      const ang = Math.atan2(tz - e.pos.z, tx - e.pos.x);
      // Approach until preferredR, then orbit.
      if (td > species.preferredR * 1.15) {
        targetX = tx - Math.cos(ang) * species.preferredR;
        targetZ = tz - Math.sin(ang) * species.preferredR;
      } else {
        const orb = ang + dt * 0.5 * (eco.phase > Math.PI ? 1 : -1);
        targetX = tx + Math.cos(orb + Math.PI) * species.preferredR;
        targetZ = tz + Math.sin(orb + Math.PI) * species.preferredR;
      }
      break;
    }
    case 'shadow': {
      if (px == null) { setDrive(eco, species.drives.idle); break; }
      const ang = Math.atan2(e.pos.z - pz, e.pos.x - px) + dt * 0.4;
      targetX = px + Math.cos(ang) * species.preferredR;
      targetZ = pz + Math.sin(ang) * species.preferredR;
      break;
    }
    case 'trail': {
      // Wake eel: ride a moving hull's wake — behind it, never at it.
      if (px == null) { setDrive(eco, species.drives.idle); break; }
      const heading = player && player.rot != null ? player.rot : Math.atan2(e.pos.z - pz, e.pos.x - px);
      const back = heading + Math.PI;
      const ang = Math.atan2(e.pos.z - pz, e.pos.x - px) + dt * 0.3;
      targetX = px + Math.cos(back + Math.sin(now * 0.4 + eco.phase) * 0.3) * (species.preferredR || 120);
      targetZ = pz + Math.sin(back + Math.cos(now * 0.35 + eco.phase) * 0.3) * (species.preferredR || 120);
      break;
    }
    case 'defend': {
      // Menace posture: close to preferredR and hold — the ring tightens but never attacks.
      if (px == null) { setDrive(eco, species.drives.idle); break; }
      const ang = Math.atan2(e.pos.z - pz, e.pos.x - px);
      targetX = px + Math.cos(ang) * species.preferredR * 0.6;
      targetZ = pz + Math.sin(ang) * species.preferredR * 0.6;
      speed *= 0.9;
      break;
    }
    case 'charge': {
      // Bristle ram / furnace maw: drive straight at the mass — for physics species the
      // collision is the message; for kinematic ones we stop just short. AE-124: a lure
      // can substitute as the mass point.
      const tx = eco.lureTarget ? eco.lureTarget.x : px;
      const tz = eco.lureTarget ? eco.lureTarget.z : pz;
      if (tx == null) { setDrive(eco, species.drives.idle); break; }
      const ang = Math.atan2(tz - e.pos.z, tx - e.pos.x);
      const cd = eco.lureTarget ? Math.sqrt(dist2(e.pos.x, e.pos.z, tx, tz)) : playerD;
      const stopAt = species.physicsBody ? 0 : species.radius + (player && player.radius || 10) + 4;
      const holdR = Math.max(stopAt, species.preferredR * 0.15);
      if (cd > holdR) {
        targetX = tx - Math.cos(ang) * holdR;
        targetZ = tz - Math.sin(ang) * holdR;
        speed = (species.fleeSpeed || species.speed) * speedMult;
      } else {
        targetX = e.pos.x; targetZ = e.pos.z; speed = 0;
      }
      break;
    }
    case 'hunt': {
      // fh2-u-food-web: run the picked prey body down. The hunt step lands the strike, so
      // the body only has to close. A prey body with a broken position is never steered
      // at — the hunt step has already let it go; steering would poison this hunter too.
      const target = aeL.hunt && state.entities.get(aeL.hunt.targetId);
      if (!faunaBody(target) || !Number.isFinite(target.pos.x) || !Number.isFinite(target.pos.z)) {
        setDrive(eco, species.drives.idle); break;
      }
      targetX = target.pos.x; targetZ = target.pos.z;
      speed = (species.fleeSpeed || species.speed) * speedMult;
      break;
    }
    case 'flee': {
      // AE-172: a flee-wave victim runs from the kill point, not necessarily the player.
      const fx = eco.fleeFrom ? eco.fleeFrom.x : px;
      const fz = eco.fleeFrom ? eco.fleeFrom.z : pz;
      if (fx == null) { setDrive(eco, species.drives.idle); break; }
      const ang = Math.atan2(e.pos.z - fz, e.pos.x - fx);
      targetX = e.pos.x + Math.cos(ang) * 300;
      targetZ = e.pos.z + Math.sin(ang) * 300;
      speed = species.fleeSpeed * speedMult;
      break;
    }
    case 'attach': {
      // Hull leech: creep toward the nearest hull (site anchor or player) and hold on it.
      let tx = siteGlobalAnchor.x;
      let tz = siteGlobalAnchor.z;
      if (px != null && playerD < (species.attachR || 70) + species.preferredR) { tx = px; tz = pz; }
      const d = Math.sqrt(dist2(e.pos.x, e.pos.z, tx, tz));
      if (species.id === 'hull_leech' && player?.pos && tx === px && tz === pz
        && d <= (player.radius || 10) + species.radius + 6) {
        eco.attachTargetId = player.id;
        eco.attachGeneration = player.occupantGeneration;
        eco.attachAngle = Math.atan2(e.pos.z - pz, e.pos.x - px) - (player.rot || 0);
        eco.quietT = 0;
        world.bus.emit('toast', { text: 'Hull leech attached — come to rest for eight seconds, or dock with a Hull Purge Ring.', kind: 'warn', ttl: 6 });
      }
      if (d > 6) {
        targetX = tx;
        targetZ = tz;
        speed *= 0.5;
      } else {
        targetX = e.pos.x;
        targetZ = e.pos.z;
      }
      break;
    }
    case 'return': case 'idle': default: {
      const w = now * 0.03 + eco.phase;
      targetX = siteGlobalAnchor.x + Math.cos(w) * 30;
      targetZ = siteGlobalAnchor.z + Math.sin(w) * 30;
      speed *= 0.3;
      break;
    }
  }

  // Shepherd override: the relay organism just walks its wide patrol ring.
  if (species.relay) {
    const w = now * 0.02 + eco.phase;
    targetX = siteGlobalAnchor.x + Math.cos(w) * (species.orbitR || 300);
    targetZ = siteGlobalAnchor.z + Math.sin(w) * (species.orbitR || 300);
    speed = species.speed * speedMult;
  }

  // Nursery goals refine this owner's ordinary kinematic steering. Panic/flinch,
  // active substrate travel and persistent scatter keep their existing goals.
  const habitatGoal = site.nursery ? nurseryHabitatGoal(site, rec, e,
    world._toGlobal(nurserySiteCenter(state, site), sectorId), now) : null;
  if (habitatGoal) {
    targetX = habitatGoal.x; targetZ = habitatGoal.z;
    // Turn before closing: constant-speed pursuit can orbit a nearby point forever.
    speed = Math.min(speed, Math.hypot(targetX - e.pos.x, targetZ - e.pos.z) * .6);
  }
  if (site.siteId === HEAT_SITE_ID) speed *= wasteHeatMotionMult(rec.heatOnline, species.id);
  if (targetX == null) return;
  const desired = Math.atan2(targetZ - e.pos.z, targetX - e.pos.x);
  // Coherent fauna conform their heading toward the relay's broadcast direction.
  let headingTarget = desired;
  if (shepherd && coherent && species.relayAffinity > 0) {
    headingTarget = angleLerp(desired, shepherd.rot, species.relayAffinity * 0.25);
  }
  if (!coherent && species.relayAffinity > 0) {
    headingTarget += Math.sin(now * 1.7 + (eco.phase || 0) * 3.1) * species.relayAffinity * dep * 0.35;
  }
  e.rot = angleLerp(e.rot, headingTarget, Math.min(1, species.turnRate * dt));
  const d = Math.sqrt(dist2(e.pos.x, e.pos.z, targetX, targetZ));
  const step = Math.min(d, speed * dt);
  const trial = aeL.heatDerivative;
  const trialD2 = lure?.trialSiteId === site.siteId && species.heatHunter && trial?.shown !== true
    ? dist2(e.pos.x, e.pos.z, lure.x, lure.z) : 0;
  e.pos.x += Math.cos(e.rot) * step;
  e.pos.z += Math.sin(e.rot) * step;
  if (step > 0 && lure?.trialSiteId === site.siteId && species.heatHunter
      && eco.driveState === 'charge' && eco.lureTarget && trial && trial.shown !== true
      && dist2(e.pos.x, e.pos.z, lure.x, lure.z) < trialD2
      && playerD < site.arrivalBands.close + species.alertR) {
    trial.shown = true;
    world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: LURE_SHOWN });
  }
}

function clampStim(v, d) {
  return Math.min(2, Math.max(0, (v || 0) + d));
}

function fileChartDiscovery(world, site, place) {
  const ae = ensureAlienEcologyState(world.state);
  if (!ae.chartFindings || typeof ae.chartFindings !== 'object') ae.chartFindings = {};
  if (ae.chartFindings[site.siteId]) return;
  const spawned = world.helpers && typeof world.helpers.spawnEntity === 'function'
    ? world.helpers.spawnEntity({
      type: 'beacon',
      pos: { x: place.x, z: place.z },
      radius: 8,
      name: 'Old dock mark',
      scanLabel: place.text,
    })
    : null;
  ae.chartFindings[site.siteId] = {
    text: place.text,
    x: place.x,
    z: place.z,
    entityId: spawned && spawned.id != null ? spawned.id : null,
  };
  if (world.bus && world.bus.emit) {
    world.bus.emit('comms:log', { from: site.name, kind: 'ecology', text: place.text });
  }
}

function setDrive(eco, next) {
  if (!next || eco.driveState === next) return;
  eco.driveState = next;
  eco.driveT = 0;
}

function detachHullLeech(world, entity, reason) {
  const eco = entity.data.ecology;
  if (eco.attachTargetId == null) return;
  const host = world.state.entities.get(eco.attachTargetId);
  const origin = host && host.occupantGeneration === eco.attachGeneration && host.pos
    ? host.pos : entity.pos;
  eco.attachTargetId = null;
  eco.attachGeneration = null;
  eco.quietT = 0;
  eco.detachUntil = (Number(world.state.simTime) || 0) + 15;
  eco.fleeFrom = { ...origin };
  setDrive(eco, 'flee');
  world.bus.emit('toast', { text: reason === 'purge' ? 'Purge ring dislodges the hull leech.'
    : 'Hull leech releases its grip — your hull is clear.', kind: 'good', ttl: 4 });
}

// ── Phase 27 (L-table): the evidence ledger — what the player has proven, persisted. ────
export function recordEvidence(state, id, sectorId = null) {
  const ae = ensureAlienEcologyState(state);
  const def = EVIDENCE_TABLE[id];
  if (!def) return false;
  if (!ae.evidence || typeof ae.evidence !== 'object') ae.evidence = {};
  if (ae.evidence[id]) return false; // evidence never refires
  ae.evidence[id] = { tier: def.tier, source: def.source, sectorId, t: Number(state.simTime) || 0 };
  // Revelation pacing (AE-256): tier-2 disclosure needs 3 filed rows; tier-3 needs a deep row.
  const count = Object.keys(ae.evidence).length;
  if (count >= 3) setRevelation(state, 2);
  if (def.tier >= 3) setRevelation(state, 3);
  if (sectorId) {
    const siteName = ALIEN_SITES[def.source]?.name;
    const label = siteName ? `${siteName} evidence` : 'Evidence';
    recordContaminationKnowledge(state, sectorId, `${label}: ${def.text.slice(0, 60)}`);
  }
  return true;
}

// ── Persistence (world.serialize / deserialize fields) ──────────────────────────────────────
export function serializeAlienEcologyState(state) {
  const ae = ensureAlienEcologyState({ world: { alienEcology: { ...state.world?.alienEcology } } });
  const sites = JSON.parse(JSON.stringify(ae.sites));
  captureClosedRefineryProps(state, sites);
  for (const rec of Object.values(sites)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
    // Absence and false already mean the same thing to the runtime readers. Write the
    // canonical booleans into the saved copy so a legacy site does not change shape on Continue.
    rec.scanRevealed = !!rec.scanRevealed;
    rec.offerArmed = rec.offerArmed === true;
  }
  const heatDerivative = copyHeatDerivative(ae.heatDerivative);
  const surveyCopy = copySurveySale(ae.surveyCopy);
  return {
    schema: ae.schema,
    revelation: ae.revelation,
    machineProtocol: ae.machineProtocol,
    taxonomy: structuredClone(ae.taxonomy),
    sites,
    exposure: ae.exposure || 0,
    machineAccess: ae.machineAccess ? { ...ae.machineAccess } : {},
    mapKnowledge: ae.mapKnowledge ? JSON.parse(JSON.stringify(ae.mapKnowledge)) : {},
    // AE-114/117/119/138 — field beats + custody ledger persist; lures do not.
    sectorFlags: JSON.parse(JSON.stringify(ae.sectorFlags || {})),
    wrenRecognized: ae.wrenRecognized === true,
    factionConsequences: JSON.parse(JSON.stringify(ae.factionConsequences || {})),
    // AE-170 (G05): the echo recorder's pulse log persists across saves.
    echoLog: Array.isArray(ae.echoLog) ? structuredClone(ae.echoLog.slice(-32)) : [],
    heatTrial: noteHeatTrial(ae.heatTrial, null),
    ...(heatDerivative ? { heatDerivative } : {}),
    ...(surveyCopy ? { surveyCopy } : {}),
    chartFindings: ae.chartFindings && typeof ae.chartFindings === 'object'
      ? JSON.parse(JSON.stringify(ae.chartFindings)) : {},
    // AE-291 (P-table): machine-site records, the evidence ledger, and fired setpieces
    // all persist — a reload must not reset the mystery.
    machineSites: JSON.parse(JSON.stringify(ae.machineSites || {})),
    evidence: JSON.parse(JSON.stringify(ae.evidence || {})),
    setpieces: JSON.parse(JSON.stringify(ae.setpieces || {})),
    uniqueGrants: JSON.parse(JSON.stringify(ae.uniqueGrants || {})),
  };
}

// Broken calcite at the closed refinery. Keys are growth-ring indices. The
// authored ring is 24 and a bloom spills eight more; anything past that cannot
// be a collar or root this site will grow again.
const BROKEN_CALCITE_INDEX_LIMIT = 40;

function copyBrokenCalcite(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const keys = Object.keys(raw);
  let kept = 0;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!/^\d{1,2}$/.test(key)) continue;
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= BROKEN_CALCITE_INDEX_LIMIT) continue;
    if (raw[key] !== true) continue;
    out[String(index)] = true;
    kept += 1;
    if (kept >= BROKEN_CALCITE_INDEX_LIMIT) break;
  }
  return kept > 0 ? out : null;
}

export function deserializeAlienEcologyState(state, data) {
  const ae = ensureAlienEcologyState(state);
  // A live hunt is transient and never saved: a restored world starts with no hunt running
  // and no sector rest owed, whatever the state held before the load.
  ae.hunt = null;
  ae.huntRestUntil = 0;
  if (!data || typeof data !== 'object' || data.schema !== ALIEN_ECOLOGY_SCHEMA) return ae;
  ae.revelation = Math.max(0, Math.min(3, Math.trunc(data.revelation) || 0));
  ae.machineProtocol = typeof data.machineProtocol === 'string' ? data.machineProtocol : ae.machineProtocol;
  ae.exposure = Math.min(1, Math.max(0, Number(data.exposure) || 0));
  if (data.machineAccess && typeof data.machineAccess === 'object') {
    ae.machineAccess = { ...data.machineAccess };
  }
  if (data.mapKnowledge && typeof data.mapKnowledge === 'object') {
    ae.mapKnowledge = JSON.parse(JSON.stringify(data.mapKnowledge));
  }
  if (data.machineSites && typeof data.machineSites === 'object') {
    ae.machineSites = JSON.parse(JSON.stringify(data.machineSites));
  }
  if (data.evidence && typeof data.evidence === 'object') {
    ae.evidence = JSON.parse(JSON.stringify(data.evidence));
  }
  if (data.setpieces && typeof data.setpieces === 'object') {
    ae.setpieces = JSON.parse(JSON.stringify(data.setpieces));
  }
  if (data.uniqueGrants && typeof data.uniqueGrants === 'object') {
    ae.uniqueGrants = JSON.parse(JSON.stringify(data.uniqueGrants));
  }
  if (data.heatTrial && typeof data.heatTrial === 'object') {
    ae.heatTrial = noteHeatTrial(data.heatTrial, null);
  }
  const heatDerivative = copyHeatDerivative(data && data.heatDerivative);
  if (heatDerivative) {
    // Burning stimuli are transient. Continue restarts an interrupted field trial
    // in place, while a freshly fabricated lure still asks for leave-and-return.
    if (heatDerivative.trialStarted && !heatDerivative.shown) heatDerivative.edge = false;
    ae.heatDerivative = heatDerivative;
  } else delete ae.heatDerivative;
  const surveyCopy = copySurveySale(data && data.surveyCopy);
  if (surveyCopy) ae.surveyCopy = surveyCopy;
  else delete ae.surveyCopy;
  if (data.chartFindings && typeof data.chartFindings === 'object') {
    ae.chartFindings = JSON.parse(JSON.stringify(data.chartFindings));
  }
  if (data.taxonomy && typeof data.taxonomy === 'object') {
    Object.assign(ae.taxonomy, data.taxonomy);
    // An older archive's global evidence was already earned. Do not let the fresh state's
    // empty per-species bag silently lock those saved pages on Continue.
    if (!Object.hasOwn(data.taxonomy, 'scannedSpecies')) delete ae.taxonomy.scannedSpecies;
  }
  if (data.sites && typeof data.sites === 'object') {
    for (const [siteId, rec] of Object.entries(data.sites)) {
      if (!rec || typeof rec !== 'object') continue;
      const lifeRead = copyLifeRead(rec.lifeRead);
      const brokenCalcite = copyBrokenCalcite(rec.brokenCalcite);
      ae.sites[siteId] = {
        state: typeof rec.state === 'string' ? rec.state : 'dormant',
        // Legacy saves encoded severance only in state; fold it into the flag.
        relaySevered: !!rec.relaySevered || rec.state === 'severed',
        objectiveDone: !!rec.objectiveDone,
        bloomAt: Number.isFinite(rec.bloomAt) ? rec.bloomAt : -1,
        beats: rec.beats && typeof rec.beats === 'object' ? { ...rec.beats } : {},
        deadFauna: rec.deadFauna && typeof rec.deadFauna === 'object' ? { ...rec.deadFauna } : {},
        ...(rec.foodWeb && typeof rec.foodWeb === 'object'
          ? { foodWeb: normalizeFoodWeb(rec.foodWeb) } : {}),
        ...(siteId === VEIL_NURSERY_ID && rec.nursery && typeof rec.nursery === 'object'
          ? { nursery: JSON.parse(JSON.stringify(rec.nursery)) } : {}),
        siteC: Number.isFinite(rec.siteC) ? rec.siteC : 0,
        signals: [], // transient buffer — never persisted
        scanRevealed: !!rec.scanRevealed,
        offerArmed: rec.offerArmed === true,
        offerEmitted: !!rec.offerEmitted,
        offersEmitted: rec.offersEmitted && typeof rec.offersEmitted === 'object'
          ? { ...rec.offersEmitted } : {},
        deepTraceDone: !!rec.deepTraceDone,
        // SFQ-B078 — the claim-crew beat state persists with the record: a restored world
        // must know the claim settled, lapsed, or was driven off, and never re-arm it.
        claimCrew: rec.claimCrew && typeof rec.claimCrew === 'object'
          ? JSON.parse(JSON.stringify(rec.claimCrew)) : null,
        ...(lifeRead ? { lifeRead } : {}),
        ...(brokenCalcite ? { brokenCalcite } : {}),
        ...(rec.wreckStage === 'warned' || rec.wreckStage === 'sealed'
          ? { wreckStage: rec.wreckStage } : {}),
        ...(rec.wreckEdge === true ? { wreckEdge: true } : {}),
        ...(rec.collarStage === 'held' ? { collarStage: 'held' } : {}),
        ...(rec.collarEdge === true ? { collarEdge: true } : {}),
        ...(rec.collarGreeted === true ? { collarGreeted: true } : {}),
        ...(rec.heatOnline === false ? { heatOnline: false } : {}),
        ...(rec.heatEdge === true ? { heatEdge: true } : {}),
        ...(rec.returnAway === true ? { returnAway: true } : {}),
        ...(rec.returnStageSeen === 'awake' || rec.returnStageSeen === 'bloom'
          || rec.returnStageSeen === 'severed'
          ? { returnStageSeen: rec.returnStageSeen } : {}),
      };
    }
  }
  if (data.sectorFlags && typeof data.sectorFlags === 'object') {
    ae.sectorFlags = JSON.parse(JSON.stringify(data.sectorFlags));
  }
  if (data.factionConsequences && typeof data.factionConsequences === 'object') {
    ae.factionConsequences = JSON.parse(JSON.stringify(data.factionConsequences));
  }
  ae.wrenRecognized = data.wrenRecognized === true;
  if (Array.isArray(data.echoLog)) ae.echoLog = data.echoLog.slice(-32);
  return ae;
}

// ── Phase 18/23 helpers ───────────────────────────────────────────────────────────

// D08: does the sector carry a live radiation/storm front? Weather-read is static on the
// sector def (hazards table); fronts are a field condition, not a clock.
function sectorDefWeatherSlow(state, sectorId) {
  const def = (state.world && state.world.sectors && state.world.sectors[sectorId]) || null;
  return !!(def && Array.isArray(def.hazards)
    && def.hazards.some((h) => h && (h.type === 'radiation' || h.type === 'nebula')));
}

// AE-226..228 — fauna harvest: killed organisms shed bio-resource pickups. Inside a
// machine suppression pocket the roll swaps to SUPPRESSION_DROPS — sterile shell and
// nerve glass exist nowhere else, which is why the dead pockets pay.
function dropFaunaHarvest(world, e, eco) {
  const state = world.state;
  if (eco && eco.pileCollapsed) return;
  if (!world.helpers || typeof world.helpers.spawnEntity !== 'function') return;
  const local = world._toLocal ? world._toLocal(e.pos, e.homeSectorId) : e.pos;
  const suppressed = !!suppressionFieldAt(e.homeSectorId, local.x, local.z)
    || !!shepherdFieldAt(state, e.homeSectorId, local.x, local.z); // AE-233
  const rng = (state.world && state.world.rng) || state.rng;
  const roll = typeof rng === 'function' ? rng : () => 0.5;
  if (suppressed) {
    for (const row of SUPPRESSION_DROPS) {
      if (roll() < row.chance) spawnDrop(world, e, row.commodityId, row.qty, roll);
    }
    return;
  }
  const row = FAUNA_DROPS[eco.speciesId] || FAUNA_DROPS.default;
  if (row && roll() < row.chance) spawnDrop(world, e, row.commodityId, row.qty, roll);
}

// ── SFQ-B078 — the nursery claim crew: a human salvage detail working a living site ────────
// Called from tickAlienEcology next to the setpiece scanner. The crew is ordinary spawned
// ship traffic (transient, like the intervention jumper); their WORK is the world-site's own
// single writer — applyWorldSiteBeamOperation, the same record, cursor and once-rules the
// player's mining beam feeds — so every consequence (the N16 torch beat, the nursery_bloom
// intent, the released payload) rides the existing chains exactly once. Beat state persists
// on the site record (rec.claimCrew); the ships themselves do not — a restored world
// re-materializes the same work order until the record settles it or combat drives it off.
function runClaimCrew(world, sectorId, now, dt) {
  const state = world.state;
  const site = ALIEN_SITES[NURSERY_CLAIM_CREW.siteId];
  if (!site || site.sectorId !== sectorId) return;
  const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return;
  const rec = siteRecord(state, NURSERY_CLAIM_CREW.siteId);
  const crew = rec.claimCrew || (rec.claimCrew = { state: null, killed: 0 });
  if (crew.state === 'driven_off') return;
  const g = world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId);
  // The work record IS the claim: no world-site record (producer cadence is 'sector_enter',
  // so this is near-impossible on the default route) means the torches would have nothing
  // to feed — applyWorldSiteBeamOperation would refuse 'site-missing' forever. Never arm
  // onto a missing record.
  const record = state.sites && state.sites.worldById
    ? state.sites.worldById[NURSERY_CLAIM_CREW.worldSiteId] : null;

  if (!crew.state) {
    // Arming: a LIVING nursery only — a severed site's cyst lot no longer exists, so no
    // claim is posted on it. Ordinary approach arms the beat; nothing time-gates behind it.
    const coherent = rec.relaySevered !== true && rec.state !== 'severed';
    const pd = Math.sqrt(dist2(player.pos.x, player.pos.z, g.x, g.z));
    if (!record || !coherent || pd > NURSERY_CLAIM_CREW.spawnRadius) return;
    crew.state = 'arriving';
    crew.armedAt = now + NURSERY_CLAIM_CREW.armedS;
    return;
  }

  if (crew.state === 'arriving') {
    if (now < crew.armedAt) return;
    spawnClaimCutters(world, sectorId, g, crew);
    crew.state = 'working';
    world.bus.emit('comms:log', { from: 'Claim crew', kind: 'ecology', text: NURSERY_CLAIM_CREW.arriveComms });
    world.bus.emit('ecology:claimCrew', { siteId: NURSERY_CLAIM_CREW.siteId, state: 'working', t: now });
    return;
  }

  if (crew.state === 'working') {
    // Combat accounting: every cutter killed through the real entity:killed route is
    // persisted in crew.killed. A full crew loss ends the claim — and leaves the world
    // resolvable (partial torch progress stays on the site record, the player can finish
    // or ignore it). An empty field with a partial crew is a transient traffic gap
    // (residency despawn, save/restore): the same order re-materializes and resumes.
    if ((crew.killed || 0) >= NURSERY_CLAIM_CREW.crewSize) {
      crew.state = 'driven_off';
      return;
    }
    if (liveClaimCutters(state, crew).length === 0) {
      spawnClaimCutters(world, sectorId, g, crew);
    }
    if ((crew.killed || 0) >= 1 && !crew.defended) {
      // Blood drawn on the claim: the surviving cutters take the hostile posture the live
      // combat layer already consumes (intervention guard shape). No bespoke gunplay here.
      crew.defended = true;
      for (const cutter of liveClaimCutters(state, crew)) {
        cutter.data.ai = {
          archetype: NURSERY_CLAIM_CREW.archetypeHostile,
          spawnContext: 'nursery_claim_defense', passive: false,
        };
      }
      world.bus.emit('comms:log', { from: 'Claim crew', kind: 'ecology', text: NURSERY_CLAIM_CREW.hostileComms });
    }
    const recordGone = !record;
    if (record && record.completedOperations
      && record.completedOperations[NURSERY_CLAIM_CREW.operationId]) {
      // The cut is already complete (the player raced them, or it settled before a
      // restore): the claim is dead — the kernel's once-rule makes further torch work a
      // no-op, so the crew breaks off instead of feeding a settled record.
      crew.state = 'lapsed';
      if (!crew.lapseNotified) {
        crew.lapseNotified = true;
        world.bus.emit('comms:log', { from: 'Claim crew', kind: 'ecology', text: NURSERY_CLAIM_CREW.lapsedComms });
      }
      crew.leaveAt = now + NURSERY_CLAIM_CREW.leaveGraceS;
      return;
    }
    if (recordGone) {
      // Arm-path hardening: the record vanished mid-beat (it is never authored to — the
      // producer cadence is 'sector_enter'). Count it as a bad intake the same way the
      // batch path does, so the cutters can never circle a missing claim forever.
      lapseOnBadIntake(world, crew, now);
      if (crew.state !== 'working') return;
    }
    const target = claimCrewTarget(state, world, sectorId, site, crew);
    if (!target) return;
    let cutting = false;
    for (const cutter of liveClaimCutters(state, crew)) {
      const d = Math.sqrt(dist2(cutter.pos.x, cutter.pos.z, target.x, target.z));
      if (d > NURSERY_CLAIM_CREW.workRange) {
        steerClaimCutter(cutter, target, NURSERY_CLAIM_CREW.approachSpeed, dt);
      } else {
        cutter.vel.x *= 0.9;
        cutter.vel.z *= 0.9;
        cutting = true;
      }
    }
    if (!cutting) return;
    crew.batchT = (crew.batchT || 0) + dt;
    if (crew.batchT < NURSERY_CLAIM_CREW.workBatchS) return;
    crew.batchT = 0;
    const sitesSys = world.registry && typeof world.registry.get === 'function'
      ? world.registry.get('asteroidSites') : null;
    if (!sitesSys || typeof sitesSys.applyWorldSiteBeamOperation !== 'function') {
      lapseOnBadIntake(world, crew, now);
      return;
    }
    // Shared intake semantics: every industrial worker on this manifest — the player's
    // mining beam and these torches alike — feeds the operation's one declared stream with
    // requestSequence = state.tick. The kernel cursor is per-operation 'throughSequence'
    // (worldSiteKernel.applyWorldSiteOperation): a player batch issued on the SAME tick as
    // a crew batch is swallowed as 'request-replayed' and loses that one work unit. That is
    // the intended cost of working one shared record — documented here, never enlarged.
    const result = sitesSys.applyWorldSiteBeamOperation({
      siteId: NURSERY_CLAIM_CREW.worldSiteId,
      componentId: NURSERY_CLAIM_CREW.componentId,
      verb: NURSERY_CLAIM_CREW.verb,
      amount: NURSERY_CLAIM_CREW.workPerSec * NURSERY_CLAIM_CREW.workBatchS,
      requestStreamId: NURSERY_CLAIM_CREW.requestStreamId,
      requestSequence: state.tick,
      tick: state.tick,
    });
    if (result && result.ok && !result.duplicate) {
      crew.badBatches = 0;
      fireClaimTorches(world, sectorId, now, target);
      if (result.receipt && result.receipt.complete) {
        // The crew's own torch finished the extraction: claim paid, sample pod released
        // through the manifest's payload route, crew breaks off and burns out.
        crew.state = 'settled';
        if (!crew.paidNotified) {
          crew.paidNotified = true;
          world.bus.emit('comms:log', { from: 'Claim crew', kind: 'ecology', text: NURSERY_CLAIM_CREW.paidComms });
        }
        crew.leaveAt = now + NURSERY_CLAIM_CREW.leaveGraceS;
      }
    } else if (!result || !result.duplicate) {
      // A hard refusal ('site-missing' or worse) means the intake is gone: a few in a row
      // lapses the claim instead of the cutters circling a dead record forever.
      lapseOnBadIntake(world, crew, now);
    }
    return;
  }

  if (crew.state === 'settled' || crew.state === 'lapsed') {
    for (const cutter of liveClaimCutters(state, crew)) {
      steerClaimCutter(cutter, {
        x: cutter.pos.x + (cutter.pos.x - g.x),
        z: cutter.pos.z + (cutter.pos.z - g.z),
      }, NURSERY_CLAIM_CREW.approachSpeed * 2, dt);
    }
    if (crew.leaveAt != null && now >= crew.leaveAt) {
      for (const cutter of liveClaimCutters(state, crew)) {
        if (world.helpers && typeof world.helpers.removeEntity === 'function') {
          world.helpers.removeEntity(cutter.id, { immediate: true });
        } else {
          cutter.alive = false;
        }
      }
      crew.cutterIds = [];
    }
  }
}

// Arm-path hardening: a hard intake refusal repeated in a row ('site-missing', a vanished
// record, a missing sites system) is a claim that can never be worked — lapse it after a
// short run of failures instead of letting the cutters circle forever. Plain duplicates
// (the normal race/settle no-ops) never count.
function lapseOnBadIntake(world, crew, now) {
  crew.badBatches = (crew.badBatches || 0) + 1;
  if (crew.badBatches < 3 || crew.state !== 'working') return;
  crew.state = 'lapsed';
  if (!crew.lapseNotified) {
    crew.lapseNotified = true;
    world.bus.emit('comms:log', { from: 'Claim crew', kind: 'ecology', text: NURSERY_CLAIM_CREW.lapsedComms });
  }
  crew.leaveAt = now + NURSERY_CLAIM_CREW.leaveGraceS;
}

function spawnClaimCutters(world, sectorId, siteGlobal, crew) {
  const state = world.state;
  if (!world.helpers || typeof world.helpers.spawnEntity !== 'function') return;
  const c = NURSERY_CLAIM_CREW;
  crew.cutterIds = [];
  for (let i = 0; i < c.crewSize; i += 1) {
    // Deterministic bearings — authored traffic, not ambient randomness.
    const ang = (i / c.crewSize) * TWO_PI + 0.7;
    const cutter = world.helpers.spawnEntity({
      type: 'ship', team: 2, factionId: c.factionId,
      pos: {
        x: siteGlobal.x + Math.cos(ang) * (c.spawnRadius - 120),
        z: siteGlobal.z + Math.sin(ang) * (c.spawnRadius - 120),
      },
      vel: { x: 0, z: 0 },
      radius: c.radius, mass: c.mass, hull: c.hull, hullMax: c.hull,
      homeSectorId: sectorId,
      data: {
        ai: { archetype: c.archetypePassive, spawnContext: 'nursery_claim_crew', passive: true },
        nurseryClaimCrew: c.siteId,
        name: 'SALVAGE CUTTER',
      },
    });
    if (cutter && cutter.id != null) crew.cutterIds.push(cutter.id);
  }
}

function liveClaimCutters(state, crew) {
  const out = [];
  for (const id of crew.cutterIds || []) {
    const e = state.entities.get(id);
    if (e && e.alive !== false) out.push(e);
  }
  return out;
}

function claimCrewTarget(state, world, sectorId, site, crew) {
  if (crew.proxyEntityId != null) {
    const e = state.entities.get(crew.proxyEntityId);
    if (e && e.alive !== false) return e.pos;
    crew.proxyEntityId = null;
  }
  for (const e of state.entityList) {
    if (!e || e.alive === false || !e.data) continue;
    if (e.data.worldSiteId === NURSERY_CLAIM_CREW.worldSiteId
      && e.data.worldSiteComponentId === NURSERY_CLAIM_CREW.componentId) {
      crew.proxyEntityId = e.id;
      return e.pos;
    }
  }
  return world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId);
}

function steerClaimCutter(e, target, speed, dt) {
  const dx = target.x - e.pos.x;
  const dz = target.z - e.pos.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  const t = Math.min(1, dt * 2.5); // ordinary NPC velocity blending — no scripted posing
  e.vel.x += ((dx / d) * speed - e.vel.x) * t;
  e.vel.z += ((dz / d) * speed - e.vel.z) * t;
  // The cycle owns its traffic's kinematics the way the fauna drive engine owns its cast:
  // plain Euler on the velocity it just steered. No physics stage runs authored traffic.
  e.pos.x += e.vel.x * dt;
  e.pos.z += e.vel.z * dt;
  if (e.rot != null) e.rot = Math.atan2(e.vel.z, e.vel.x);
}

function fireClaimTorches(world, sectorId, now, target) {
  const state = world.state;
  const ae = ensureAlienEcologyState(state);
  const def = setpieceById(NURSERY_CLAIM_CREW.setpieceId);
  if (def && !ae.setpieces[def.id]) {
    ae.setpieces[def.id] = true;
    world.bus.emit('toast', { text: def.text, kind: 'discovery', ttl: 7 });
    if (def.evidence) recordEvidence(state, def.evidence, sectorId);
    world.bus.emit('ecology:setpiece', { id: def.id, sectorId, t: now });
  }
  // The ecological answer rides the ordinary drive routes: the same investigate shift the
  // lure beat uses, plus an agitation signal in the site's interaction buffer.
  const rec = siteRecord(state, NURSERY_CLAIM_CREW.siteId);
  rec.signals.push({ kind: 'agitation', pos: { x: target.x, z: target.z }, t: now });
  if (rec.signals.length > 16) rec.signals.shift();
  for (const e of queryTypes(state, 'fauna', claimFaunaScratch, 'list')) {
    if (!e || e.alive === false || e.type !== 'fauna' || !e.data || !e.data.ecology) continue;
    if (e.data.ecology.siteId !== NURSERY_CLAIM_CREW.siteId) continue;
    const eco = e.data.ecology;
    if (eco.driveState === 'flee' || eco.driveState === 'captured') continue;
    // The torch point holds past this tick (tickFauna keeps a lure until its `until`).
    eco.lureTarget = { x: target.x, z: target.z, until: now + SCRIPTED_LURE_S };
    setDrive(eco, 'investigate');
  }
}

// ── Phase 29 / AE-282..AE-290 — N-table setpiece engine. One flag per id in ae.setpieces;
// each fires exactly once, records its evidence row, and never refires. Triggers that live
// in other systems ('cross' in the boundary walker, 'interact' in the courier, 'pulseInside'
// in the relay block) are honored there and skipped here.
function runSetpieces(world, sectorId, now, dt, sites) {
  const state = world.state;
  const ae = ensureAlienEcologyState(state);
  const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return;
  for (const def of SETPIECE_DEFS) {
    if (ae.setpieces[def.id]) continue;
    if (def.trigger === 'cross' || def.trigger === 'interact' || def.trigger === 'pulseInside'
      || def.trigger === 'foreignWork') continue;
    // Resolve the anchor: an ecology site, then a machine site. Sector must match.
    const ecoSite = ALIEN_SITES[def.siteId];
    const machSite = MACHINE_SITES[def.siteId];
    const site = ecoSite || machSite;
    if (!site || site.sectorId !== sectorId) continue;
    if (def.needsSevered && ecoSite) {
      const r = siteRecord(state, ecoSite.siteId);
      if (r.relaySevered !== true && r.state !== 'severed') continue;
    }
    if (def.needsRevelation != null && ae.revelation < def.needsRevelation) continue;
    if (def.needsProtocol && ae.machineProtocol !== def.needsProtocol) continue;
    const g = world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId);
    const d = Math.sqrt(dist2(player.pos.x, player.pos.z, g.x, g.z));
    if (d > def.radius) continue;
    let fired = false;
    switch (def.trigger) {
      case 'approach':
      case 'close': fired = true; break;
      case 'hold': {
        const pv = player.vel ? Math.sqrt(player.vel.x * player.vel.x + player.vel.z * player.vel.z) : 0;
        if (pv < 10) {
          ae.setpieces[`${def.id}__holdT`] = (ae.setpieces[`${def.id}__holdT`] || 0) + dt;
          fired = ae.setpieces[`${def.id}__holdT`] >= (def.holdS || 6);
        } else {
          ae.setpieces[`${def.id}__holdT`] = 0;
        }
        break;
      }
      case 'exposed': fired = (ae.exposure || 0) >= (def.exposure || 0.5); break;
      default: break;
    }
    if (!fired) continue;
    ae.setpieces[def.id] = true;
    delete ae.setpieces[`${def.id}__holdT`];
    world.bus.emit('toast', { text: def.text, kind: 'discovery', ttl: 7 });
    if (def.evidence) recordEvidence(state, def.evidence, sectorId);
    world.bus.emit('ecology:setpiece', { id: def.id, sectorId, t: now });
    // N12 — red-snow kin protocol: the cast reads a fouled hull as kin and holds dormant.
    if (def.id === 'N12_red_snow_kin') ae.stealthWindowUntil = now + 45;
    // N04 — the containment bloom: a growth bloom + fauna wake inside the ring.
    if (def.id === 'N04_containment_breach') {
      const rng = (state.world && state.world.rng) || state.rng || (() => 0.5);
      for (let i = 0; i < 5; i += 1) {
        const ang = rng() * TWO_PI;
        const rr = 60 + rng() * 140;
        insertDressingRow(state, {
          type: 'fx',
          pos: world._toGlobal({ x: site.center.x + Math.cos(ang) * rr, z: site.center.z + Math.sin(ang) * rr }, sectorId),
          rot: rng() * TWO_PI,
          radius: 14,
          homeSectorId: sectorId,
          data: { placeId: 'infestation_nerve_lace', alienSite: site.siteId, scannerSignalKind: 'anomaly' },
        });
      }
    }
  }
}

// ── Phase 28 / AE-261..AE-270 — M-table hazards: field pressure the player can feel. ──────
function runEcologyHazards(world, sectorId, now, dt, sites) {
  const state = world.state;
  const ae = ensureAlienEcologyState(state);
  const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return;

  for (const site of sites) {
    const rec = siteRecord(state, site.siteId);
    const g = world._toGlobal({ x: site.center.x, z: site.center.z }, sectorId);
    const d = Math.sqrt(dist2(player.pos.x, player.pos.z, g.x, g.z));
    const inside = d < site.radius;

    // M02 — adhesive tendrils: sites seeded with nerve_lace drag the hull while it is
    // inside the ring (a slow field, never a stop — the field wants you slow, not caught).
    // The grip is a membrane impulse with provenance (the ring site is the visible
    // source); the hull's vel is never written directly.
    if (inside && !site.sterile && Array.isArray(site.morphologyMix) && site.morphologyMix.includes('nerve_lace')) {
      const awake = rec.state === 'awake' || rec.state === 'bloom';
      if (awake && player.vel) {
        const damp = Math.max(0, 1 - 0.35 * dt);
        queuePlayerImpulse(state, player,
          player.vel.x * (damp - 1), player.vel.z * (damp - 1),
          'alienEcologyTendrilGrip', { continuous: true, dt });
        if (!rec.beats.tendrilGrip) {
          rec.beats.tendrilGrip = true;
          world.bus.emit('toast', {
            text: 'Adhesive tendrils — the field grips the hull. Thrust is arguments, not escape.',
            kind: 'warn', ttl: 5,
          });
        }
      }
    }

    // M07 — dormant cyst heat: dormant sites radiate a low thermal bloom the scanner
    // reports once; it is the reason heat-hunting fauna already know you are here.
    if (inside && rec.state === 'dormant' && !rec.beats.heatBloom) {
      rec.beats.heatBloom = true;
      world.bus.emit('comms:log', {
        from: 'Thermal watch', kind: 'ecology',
        text: 'The dormant field below reads warm — parked cysts radiating at idle. Predators cue on this signature.',
      });
    }

    // M05 — spore wake decoy: leaving a live contaminated site seeds a phantom return
    // trailing the hull — the scanner carries the site with you for a while.
    if (inside) rec.wasInside = true;
    else if (rec.wasInside) {
      rec.wasInside = false;
      if ((ae.exposure || 0) > 0.3 && !rec.beats.sporeWake && world.active && Array.isArray(world.active.pois)) {
        rec.beats.sporeWake = true;
        world.active.pois.push({
          id: null, label: 'Spore wake echo', kind: 'anomaly', sectorId,
          pos: { x: player.pos.x - (player.vel ? player.vel.x : 0) * 2,
                 z: player.pos.z - (player.vel ? player.vel.z : 0) * 2 },
          ttl: now + 25, phantom: true,
        });
      }
    }
  }

  // M10 — memory panic: at severe exposure the scanner stops trusting clean contacts —
  // phantom anomalies resolve as hostile for the fouled hull.
  if ((ae.exposure || 0) >= 0.85 && !ae._memoryPanic) {
    ae._memoryPanic = true;
    world.bus.emit('toast', {
      text: 'MEMORY PANIC — every return on the board reads hostile. None of them are real.',
      kind: 'warn', ttl: 6,
    });
  } else if ((ae.exposure || 0) < 0.6) {
    ae._memoryPanic = false;
  }
}

function spawnDrop(world, e, commodityId, qty, roll) {
  const state = world.state;
  const ang = roll() * TWO_PI;
  const sp = 10 + roll() * 20;
  world.helpers.spawnEntity({
    type: 'pickup',
    pos: { x: e.pos.x + Math.cos(ang) * 6, z: e.pos.z + Math.sin(ang) * 6 },
    vel: { x: Math.cos(ang) * sp, z: Math.sin(ang) * sp },
    radius: 2.2,
    homeSectorId: e.homeSectorId,
    data: { kind: 'cargo', commodityId, amount: qty, despawnAt: (state.simTime || 0) + 45 },
  });
}

// Phase 21 edge rows: the vignette's systemic hook. Bark-only rows never reach here.
function applyEncounterEdge(world, row, sectorId, fauna) {
  const state = world.state;
  const ae = ensureAlienEcologyState(state);
  const now = Number(state.simTime) || 0;
  switch (row.edge) {
    case 'stealth_window':
      // Quiet broker sold a signal profile — the hull reads dead to the field for a window.
      ae.stealthWindowUntil = now + 60;
      break;
    case 'bait_trap': {
      // The lure is already answering: wake the nearest live cast toward the beacon.
      const player = state.playerId != null ? state.entities.get(state.playerId) : null;
      if (!player || !player.pos) break;
      let best = null;
      let bestD = Infinity;
      for (const f of fauna || []) {
        const d = dist2(f.pos.x, f.pos.z, player.pos.x, player.pos.z);
        if (d < bestD) { bestD = d; best = f; }
      }
      const eco = best && best.data && best.data.ecology;
      if (eco && eco.driveState !== 'flee' && eco.driveState !== 'captured') {
        eco.lureTarget = { x: player.pos.x + 300, z: player.pos.z + 120, until: now + SCRIPTED_LURE_S };
        setDrive(eco, 'investigate');
      }
      break;
    }
    case 'quarantine_hold':
      // The checkpoint flags the hull — a timed flag other surfaces can read.
      ae.quarantineFlagUntil = now + 90;
      break;
    default:
      break;
  }
}

function ripeningBasePrice(commodityId) {
  const def = COMMODITY_BY_ID.get(commodityId);
  return def && Number.isFinite(def.basePrice) ? def.basePrice : 0;
}

// AE-230 — field ripening: one unsealed biohazard unit matures per period while the hull
// sits in high-C space. Remove-then-add through the cargo API so hold math stays correct.
function ripenCargo(world, sectorId) {
  const state = world.state;
  const cargo = state.player && state.player.cargo;
  if (!cargo || !cargo.items) return;
  for (const [from, to] of Object.entries(RIPENING.chain)) {
    if ((cargo.items[from] || 0) <= 0) continue;
    // "Rarer on the manifest" must be true: a step to a cheaper good is not ripening.
    if (!(ripeningBasePrice(to) > ripeningBasePrice(from))) continue;
    // Sealed contract freight is not the hold's to mature — a delivery must not come up short.
    if (!(sellableCargoQuantity(state, from) > 0)) continue;
    if (removeCargo(state, from, 1) > 0) {
      if (!(addCargo(state, to, 1, 'field_ripening') > 0)) {
        // The riper form would not fit: the unit stays what it was, never vanishes.
        addCargo(state, from, 1, 'field_ripening');
        continue;
      }
      world.bus.emit('toast', {
        text: 'The lot in the hold matured — the tissue reads rarer on the manifest now.',
        kind: 'info', ttl: 5,
      });
      recordContaminationKnowledge(state, sectorId, 'biohazard lot field-ripened in the hold');
      return;
    }
  }
}
