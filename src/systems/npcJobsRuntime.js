import { submitRouteIntent } from './aiPorts.js';
import { cinderglassJobTrafficTarget, cinderglassJobTrafficDt } from '../features/cinderglassJob/physical.js';
import { pallasShiftOwnsMovement } from '../data/pallasWorkShift.js';
import { pallasSeamTarget, pallasSeamMeasurement, stepPallasSeamCut, forgetPallasSeamLife } from './pallasSeamWork.js';
import { pallasSeamRole, pallasSeamRecordRole } from '../data/pallasSeamWork.js';
import { heliosClaimAwaitingWitness } from './heliosClaimOpening.js';
import { installHeliosCuttingCourtesy, stepHeliosCuttingCourtesy } from './heliosCuttingCourtesy.js';
import { installHeliosSharedCut, stepHeliosSharedCut } from './heliosSharedCut.js';
import { orchardTowIntercept } from './orchardTowIntercept.js';
import { effectiveTetherPolicy } from '../combat/attachments.js';
import { applyCutIntakeCourtesy } from '../world/cutIntakeCourtesy.js';
import { tallyPassageTarget, tallyAdvanceDt, isTallyPassageJob } from './tethysTallyPassage.js';
import { findClearSpawnPoint } from './spawnClearance.js';
import { validateOrchardTowQuote, bindOrchardTowLease, orchardTowLease, clearOrchardTowLease, withOrchardTowAttachment, ORCHARD_TOW_HOLDER } from '../world/anvilOrchardTowAssist.js';
import { stepCeresWorkfleet, restoreCeresWorkfleetJob, clearCeresWorkfleetControls } from './ceresWorkfleet.js';
import { serializeCeresPlayerWinching } from './ceresPlayerWinching.js';
import { installCeresAnchorWinching, stepCeresAnchorWinching, serializeCeresAnchorSwing, restoreCeresAnchorSwing } from './ceresAnchorWinching.js';
import { installCeresNinthMouth, stepCeresNinthMouth, serializeCeresNinthMouth, restoreCeresNinthMouth } from './ceresNinthMouth.js';
import {
  stepLanternWard, serializeLanternWard, restoreLanternWard,
  clearLanternWardControls, lanternWardCompletionReceipt, lanternWardStatus,
  repairLanternWardLamp,
  noteLanternWardInteraction,
} from './lanternWardWork.js';
import { isTowlineCleanupTarget } from '../data/towlineTable.js';
import { isOrchardFrame, isOrchardPod } from '../data/anvilOrchardIdentity.js';
import { isScrapSweeperJob, resolveSweeperPickup } from './scrapSweeperOps.js';
import { physicsBodyNativeReady } from '../core/physicsAuthority.js';
import { localizeText } from '../localization/sourceText.js';
// npcJobsRuntime — the thin runtime adapter that drives the PURE npcJobs kernel into the live game.
// PQ-014 / SF-15 / W06 integration ("natural NPC miner/hauler/patrol jobs").
//
// WHAT THIS IS: the SINGLE WRITER of state.npcJobs. It never edits the kernel (src/systems/npcJobs.js
// stays untouched); it only CALLS the kernel's pure functions — createJob / advance / isTruncated /
// interrupt / resume / virtualize / materialize / describeMaterialization / serializeJob / restoreJob
// — and owns the bag of live + virtual jobs and their link to real entities.
//
// WHY A SEPARATE ADAPTER: the kernel is a pure library with zero live-game coupling (no registry, no
// bus, no entities). This adapter supplies exactly that coupling and nothing else, so the kernel's
// 48/48 determinism proof keeps binding to an unchanged file.
//
// ─── The bag entry WRAPS the kernel record ──────────────────────────────────────────────────────
//   entry = {
//     job,              // the pure kernel record (createJob / restoreJob output) — the ONLY thing advance() sees
//     kind,             // convenience mirror of job.kind
//     sectorId,         // the sector this job belongs to (drives virtualize on exit / materialize on enter)
//     worldRecordId,    // STABLE cross-exit/reentry join key — stamped by the producer at spawn and
//                       //   preserved by world capture/rematerialize; how a job re-links to its hull
//     entityId,         // the live entity id while materialized; null while virtualized
//     lastAdvanceSimT,  // GLOBAL state.simTime up to which the job has been advanced (PERSISTED).
//                       //   Elapsed offscreen time on re-entry = state.simTime - lastAdvanceSimT.
//                       //   job.simTime is the kernel's OWN internal clock, NOT global — never use it here.
//     threatId,         // transient: the hostile that triggered the current flee interrupt (not persisted)
//   }
// restoreJob() reconstructs ONLY kernel fields, so this sidecar meta must be serialized/restored HERE.
//
// ─── Movement (single writer) ───────────────────────────────────────────────────────────────────
// Traffic yields job hulls unless it holds a service lease. Both submit their
// current route through the pilot resolver before Flight V3 reads data.intent.
//
// ─── Offscreen ≈ onscreen (free) ────────────────────────────────────────────────────────────────
// A materialized job is advanced by the per-tick dt; a virtualized job is advanced by the whole elapsed
// interval in ONE call on re-entry. Both use the same advance(), so the kernel's decomposability makes
// them converge with no second code path (kernel proof: npc-jobs-kernel.test.mjs:516-532).

import {
  createJob,
  advance,
  isTruncated,
  interrupt,
  resume,
  virtualize,
  materialize,
  transitTargetId,
  routePosition,
  serializeJob,
  restoreJob,
  summarizeJob,
  NPC_JOB_KIND,
  NPC_JOB_PHASE,
  NPC_JOB_SCHEMA,
} from './npcJobs.js';
import { hash32 } from '../core/rng.js';
import { captainDetourRoute } from './captainMemory.js';
import { armLaneErrands, applyLaneErrandIntent } from './laneErrands.js';
import { tickLivedVignettes } from './livedWorldDirector.js';
import { syncEntityActivitySlotMembership, syncEntitySectorMembership } from '../core/coreSystem.js';
import { takeNearWorkSlice, NEAR_WORK_TOKEN_BUDGET } from '../core/activityScheduler.js';
import { createNearestEntityQueryService } from '../core/spatialQuery.js';
import { normalizeRoe, RulesOfEngagement } from '../ai/doctrine.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { isPlayerWanted } from './heat.js';
import { hullEnvelopeWu } from '../data/collisionProxyManifests.js';
import { DRIVE_FAMILIES, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import {
  CERES_ACTIVITY_POCKETS,
  CERES_ACTIVITY_SECTOR_ID,
  TETHYS_ACTIVITY_SECTOR_ID,
  activityActorSlotById,
} from '../data/sectorActivityPockets.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { RECORD_KIND, stableRecordId } from '../world/worldRecords.js';
import {
  BREAKAWAY_BERTH,
  BREAKAWAY_SP07,
  PQ019_HEIST_SECTOR_ID,
  berthServiceTier,
} from '../data/heistFacilities.js';
import { berthWorkerRecordId } from './heistFacilities.js';
import { entityIndexLaneVersion, findLivingWorldActor, forEachFieldRock, forEachJobInteractable, forEachLivingWorldActor, indexedWorldRecordEntity, isLivingWorldActor, registerEntityWorldRecordId } from '../world/livingWorldViews.js';
import { getAsteroidFieldRock, promoteAsteroidFieldRock } from '../world/asteroidField.js';
import { resourceBodyIdentityKey } from '../world/resourceBodyRecords.js';
import { requestActivityReclassify } from '../world/activityRuntime.js';
import {
  PRIORITY_COURIER_JOB_SCHEMA,
  PRIORITY_COURIER_SERVICE,
  isPriorityCourierItinerary,
} from '../data/laneContacts.js';
import { SECTORS } from '../data/sectors.js';
import { stationBerthAdmits } from '../data/frontierRumors.js';
import { stationServiceOutage } from './economy.js';
import { makeShipEntitySpec } from './ships.js';
import { HEADLINE_TEMPLATES, fillTemplate } from '../data/newsTemplates.js';
import { BEAMS } from '../data/mining.js';
import { barkFor } from '../data/barks.js';
import { openingQuiet, npcTowAllowedInOpening } from '../onboarding/openingQuiet.js';
import { entityIndexLane, entityIndexReady } from '../core/entityIndexRead.js';
import { queryLane } from '../core/entityQuery.js';

const WORLD_RECORD_LANES = ['worldRecordIds'];
const missingWorkers = new WeakMap();

// INF: a hauler that loads against an empty shelf is the visible end of a broken feeder chain —
// its miner died before posting a lot, and nothing in the world said so. The berth the run was
// feeding now reports the shortfall in the station's own voice. Throttled per sector on a
// session-transient map (a rewind must not inherit it), read-only over the job record: no
// economy, credit, or reputation writes here.
const SHORT_RUN_NEWS_WINDOW_S = 240;
const STATION_NAME_BY_ID = new Map();
for (const sector of SECTORS) {
  for (const station of sector.stations || []) {
    if (station && station.id && station.name) STATION_NAME_BY_ID.set(station.id, station.name);
  }
}

function shortRunNewsText(seed, haulerJobId, stationId) {
  const variants = HEADLINE_TEMPLATES.freight_short;
  const station = STATION_NAME_BY_ID.get(stationId)
    || String(stationId).replace(/^station_/, '').replace(/_/g, ' ');
  const tpl = variants[hash32(seed >>> 0, 'freightShort', String(haulerJobId)) % variants.length];
  return fillTemplate(tpl, { station });
}

// A hostile ship within this range interrupts a civilian job into flee; beyond it (with hysteresis)
// the job resumes. Civilian traffic today flees the player at 500wu (traffic.js _stepFlee) — matched.
const FLEE_RADIUS = 520;
const RESUME_RADIUS = 760; // hysteresis so a job does not chatter flee/resume on the boundary
const THREAT_QUERY_INTERVAL_TICKS = 4; // 15 Hz on the fixed 60 Hz simulation clock
const EMPTY_THREAT_REQUESTS = Object.freeze([]);
export const NPC_JOB_HEAVE_TO_DURATION_S = 5;
export const NPC_JOB_HEAVE_TO_COOLDOWN_S = 12;
// On re-entry a virtual job advances by the elapsed away-time, clamped to a bounded recent window.
// Live exit→reentry within a session is always well under this; the clamp only bounds a pathological
// gap (e.g. a job left virtual for a very long absence) so the catch-up cost stays finite. Advancing
// an away job across a CLOSED-GAME gap (wall-clock) is intentionally NOT modeled here — see REPORT.
const MAX_CATCHUP_S = 3600;
// The kernel remains the route clock. The live hull follows that clock through Flight V3's
// assisted speed command, with a short planned end-of-leg brake so a slow authored route does not
// coast through its pocket while the kernel enters a stationary phase.
const ROUTE_BRAKE_WINDOW_S = 0.75;
export const NPC_MINER_SEAM_EXHAUSTED_DEPLETION = 0.12;
const NPC_MINER_CADENCE_DEPLETION_START = 0.04;
const NPC_MINER_FIELD_RETARGET_INTERVAL_S = 1;
const NPC_MINER_BASE_WORK_S = 30;
const NPC_MINER_THIN_WORK_S = 54;
// SF-078: a surveyor's WORK completion is a real measurement — the marks it stopped at
// leave bounded readings (field, position, depletion, age) in a per-sector ledger. The
// next mining shift consumes them: a fresh mark that found a workable field ranks that
// field ahead of unsurveyed ground when a miner relocates. Marks age out, a field that
// is live-exhausted is refused no matter what the mark once read, and a mark in empty
// space records nothing — reports must age honestly, never mint a strike.
const NPC_SURVEY_MARK_RANGE_WU = 1400;
const NPC_SURVEY_MARK_FIELDS_PER_STOP = 2;
const NPC_SURVEY_MARK_FRESH_S = 420;
const NPC_SURVEY_MARK_LEDGER_MAX = 24;

// Read the actual physics body for a prospecting observation. A missing or stale native
// pose is a wait, not permission to complete work from a presentation mirror.
function prospectPose(owner, entity) {
  if (!entity?.pos || !entity?.vel || entity.alive === false) return null;
  if (owner.state.settings?.gameplay?.physicsBackend !== 'rapier-dynamic') {
    return { pos: entity.pos, vel: entity.vel, rot: entity.rot || 0 };
  }
  const physics = owner.registry?.get('physics');
  if (physics?._nativeRestorePending || physics?._nativeRestoreDeferred) return null;
  return physics?._sg02?.committedBodyPose(entity, owner.state) ?? null;
}
// SF-080: a berth-class stop ('home:', 'origin:', 'dest:', 'yard:', 'berth:', 'client:') is one
// physical dock — one job hull works it at a time. A job arriving inside the apron while the
// berth is claimed holds at a lane-side queue point OUTSIDE the approach corridor, in stable
// arrival order (first-in-apron, then jobId), for at most a legitimate wait; after that it
// proceeds rather than letting a dead holder starve the pocket. The queue is intent-only —
// nothing is emitted at the player, so crossing the lane never builds an invisible wall, and
// pausing the kernel clock while held keeps the ship's unload honest (no work at distance).
const NPC_BERTH_CLASS = /^(?:home|origin|dest|yard|berth|client):/;
const NPC_BERTH_QUEUE_ZONE_WU = 420;
const NPC_BERTH_OCCUPY_RADIUS_WU = 320;
const NPC_BERTH_HOLD_OFFSET_WU = 130;
const NPC_BERTH_HOLD_STACK_WU = 55;
const NPC_BERTH_HOLD_TIMEOUT_S = 60;
const NPC_BERTH_OCCUPY_PHASES = new Set([
  NPC_JOB_PHASE.COMMISSION, NPC_JOB_PHASE.DEPART, NPC_JOB_PHASE.APPROACH,
  NPC_JOB_PHASE.WORK, NPC_JOB_PHASE.LOAD, NPC_JOB_PHASE.UNLOAD, NPC_JOB_PHASE.HOLD,
]);
// SF-081: a close call is not a crime. A fast hull crossing a worker's bench gets ONE braced
// beat — the job clock pauses while the crew braces, one restrained line per worker per
// cooldown, and nothing else: no heat, no flee, no violence escalation counters. A distant or
// gentle pass triggers nothing; actually hitting the worker or its load stays on the
// damage/protest path below, which is what keeps annoyance and crime different things.
const CLOSE_CALL_RADIUS_WU = 150;
const CLOSE_CALL_SPEED_WU = 40;
const CLOSE_CALL_HOLD_S = 2.5;
const CLOSE_CALL_COOLDOWN_S = 30;
const CLOSE_CALL_PHASES = new Set([NPC_JOB_PHASE.WORK, NPC_JOB_PHASE.LOAD, NPC_JOB_PHASE.UNLOAD]);
// inf-lane-horn: a hull on a moving leg jinks off a buzzing player's line (traffic leases it via
// swerveJob). The stationary bench phases above keep SF-081's brace instead.
const NEAR_MISS_SWERVE_PHASES = new Set([NPC_JOB_PHASE.DEPART, NPC_JOB_PHASE.TRANSIT,
  NPC_JOB_PHASE.APPROACH, NPC_JOB_PHASE.RETURN]);
const NEAR_MISS_SWERVE_MAX_S = 3;
// SF-082: a fleeing worker must not resume blind into a hostile parked on the stop it was
// flying to — that is flee→resume→flee flapping, not a choice. When the remembered threat is
// still alive and inside the guard ring of the pending stop, the job falls back to the nearest
// earlier waypoint OUTSIDE the ring (the berth it came from — never deeper past the guns), or
// hunkers in place when no stop is safe, and cries for help on a bounded cadence. Cargo and
// routeIndex are untouched: the exact prior leg resumes the tick the lane clears.
const ROUTE_GUARD_WU = RESUME_RADIUS + 60;
const ROUTE_HOLD_ARRIVE_WU = 60;
const ROUTE_HOLD_DISTRESS_S = 60;
// One barge in the Helios starter field. The shift is a slice of the job's own WORK phase:
// long enough for the live beam to bite, short enough that it stops while the rock is still a rock.
const HELIOS_STARTER_SECTOR_ID = 'sector_helios_prime';
const HELIOS_STARTER_FIELD_ID = 'f_helios_starter';
const HELIOS_STARTER_MINER_SHIFT_S = 6;
const HELIOS_SEAM_MINER_SLOT_ID = 'helios_seam_miner';
const HELIOS_STARTER_ROCK_MAX_DRIFT = 20;
// A miner's lot changes hands only across a shared berth: the receiving hull must load within
// this of where the lot was set down (a station's berth spread, not a sector).
const LOT_HANDOFF_RANGE = 260;
const BEAM_MK1 = BEAMS.find((row) => row && row.id === 'beam_mk1') || {
  dps: 18, range: 240, heatMax: 100, heatRate: 22, coolRate: 55,
};
// Drift already says this on the belt. One line, not a new voice.
const HELIOS_STARTER_MINER_REASON = barkFor('faction_dmc', 'patrol-greeting', 1);
// INF-U6: a worker shot by the player. Clean-player damage is invisible to the proximity
// threat query, so it interrupts through the damage seam instead — protest, flee, scatter.
const PLAYER_THREAT_FLEE_S = 8;
const PLAYER_THREAT_WINDOW_S = 30;
const PLAYER_THREAT_ESCALATE_HITS = 3;
const PLAYER_THREAT_SCATTER_WU = 600;
const PLAYER_THREAT_PROTEST_COOLDOWN_S = 20;
// INF-U8: the yard sends a truck. A drive-disabled player in served space gets the
// nearest working tender on a control lease: divert, hold alongside, field-repair the
// drive through combat:repairSubsystem, bill a flat call-out through economy. Tenders
// are trucks, not gunships — hot zones hold, WANTED hulls are refused, and a hull the
// player fixes first is released with no charge.
const YARD_DISPATCH_DRIVE_ID = 'subsystem_drive';
const YARD_DISPATCH_RANGE_WU = 3500;
const YARD_DISPATCH_ARRIVE_WU = 130;
const YARD_DISPATCH_HOT_WU = 800;
const YARD_DISPATCH_FEE_CR = 150;
const YARD_DISPATCH_COOLDOWN_S = 120;
// On-call yard tender: a repair station anywhere in the current sector sends a truck when no
// working tender is already in reach. Same reach as a working tender's dispatch, so a yard farther
// than a tender could have driven is simply out of range.
const ONCALL_TENDER_RANGE_WU = YARD_DISPATCH_RANGE_WU;
const ONCALL_TENDER_SHIP_ID = 'ship_ironback';
const ONCALL_TENDER_DEPART_WU = 90;
const ONCALL_HOME_ARRIVE_WU = 70;
const ONCALL_RETURN_TIMEOUT_S = 240;
const ONCALL_JOB_SPAN_S = 1e6;
const YARD_PENDING_RETRY_S = 2;
const YARD_DISPATCH_REPAIR_TICK_S = 1.0;
const YARD_DISPATCH_HOT_TOAST_S = 20;
// INF-WF01 crew response: the same truck, answering its own. When a working crew hull's
// drive is shot out within reach of a working tender, the tender's crew breaks off and
// welds it back into the shift. Shares the call-out's envelope; the weld takes a visible
// working beat; the drive-up answer (or its fallback) releases the truck back to its route.
const CREW_RESPONSE_RANGE_WU = YARD_DISPATCH_RANGE_WU;
const CREW_RESPONSE_ARRIVE_WU = YARD_DISPATCH_ARRIVE_WU;
const CREW_RESPONSE_HOT_WU = YARD_DISPATCH_HOT_WU;
const CREW_RESPONSE_COOLDOWN_S = YARD_DISPATCH_COOLDOWN_S;
const CREW_RESPONSE_WELD_S = 6;
const CREW_RESPONSE_CONFIRM_TIMEOUT_S = 10;
const CREW_RESPONSE_SCAN_S = 5;
const CREW_RESPONSE_TOAST_RANGE_WU = 1600;
// A truck that can never weld must not vanish from the yard forever: after this long held
// off a still-hot wreck the crew gives up and the tender returns to its route. The casualty
// keeps the old world's answer (it sits), and the cooldown keeps the yard from immediately
// rolling back out into the same gunfire.
const CREW_RESPONSE_HOLD_MAX_S = 90;
// Only these two authored Ceres incidents own a tender end to end; a casualty stamped with
// one is already being serviced and this response must not become a second owner. Other
// causal stamps (ev_miner_calls_hauler and friends) mark handoff choreography, not service.
const CREW_RESPONSE_YIELD_CAUSAL_EVENTS = new Set([
  'ev_tender_services_miner',
  'ev_disabled_hauler_recovery',
]);

/** PQ-045 targets include dressing FX and seam asteroids. Those types are excluded from
 *  forEachLivingWorldActor, so event-time refresh walks the live list. Not a 60 Hz owner loop. */
function forEachCeresRealTargetBody(state, fn) {
  if (typeof fn !== 'function') return;
  const list = (state && state.entityList) || [];
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    fn(entity);
  }
}

/** Same-record uniqueness includes malformed fx/asteroid duplicates. Not a 60 Hz owner loop. */
function forEachWorldRecordContender(state, worldRecordId, fn) {
  if (typeof fn !== 'function' || !worldRecordId) return;
  const index = state && state.entityIndex;
  // The index counts live worldRecordId carriers: a proven single contender resolves O(1);
  // any ambiguity — a miss, a stale holder, or a second carrier — keeps the entityList walk
  // so malformed duplicates still enumerate in order.
  if (entityIndexReady(state)
    && index.byWorldRecordId instanceof Map && index.byWorldRecordIdCount instanceof Map
    && index.byWorldRecordIdCount.get(worldRecordId) === 1) {
    const holder = index.byWorldRecordId.get(worldRecordId);
    if (holder && holder.alive !== false && holder.data
      && holder.data.worldRecordId === worldRecordId) {
      fn(holder);
      return;
    }
  }
  const list = (state && state.entityList) || [];
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false || !entity.data) continue;
    if (entity.data.worldRecordId !== worldRecordId) continue;
    fn(entity);
  }
}

// A yard tug's freight manifest and its physical load are two different authored bodies. The
// manifest is still settled by the freight/economy owner; this runtime only binds an already-live
// payload/wreck to the tug through the ordinary combat attachment service. No body is spawned or
// moved here, and an empty/invalid manifest cannot create a decorative tow line.
const NPC_TOW_ATTACHMENT_DEF_ID = 'tether_standard';
const NPC_TOW_MAX_RANGE_WU = 390;
const NPC_TOW_SCAN_INTERVAL_S = 0.5;
const JOB_PERSIST_SWEEP_INTERVAL_S = 1.0;
// At or above this the body is anchored scenery rather than freight (see isTowableCargoTarget).
const NPC_TOW_PINNED_BODY_MASS = 1e6;
const NPC_TOW_PHASES = new Set([
  NPC_JOB_PHASE.DEPART,
  NPC_JOB_PHASE.TRANSIT,
  NPC_JOB_PHASE.APPROACH,
  NPC_JOB_PHASE.UNLOAD,
]);
// The kernel models a tug job's stationary phases at route[0], which IS the booked body's own
// position (see traffic._buildJobSpec 'tug') — but nothing in the route ever moves a physical
// hull there. A hull adopted mid-flight, or knocked off the berth after assignment, would hold
// wherever it happened to be until the transit leg flew it to the yard, leaving the attach
// range gate permanently unreachable. Until the line attaches the tug deadheads to the body at
// a bounded workaday speed — the authored job.speed is the tow speed (20 WU/s would outlast the
// whole phase window from a sector-edge adoption) — then brakes beside it, well inside
// NPC_TOW_MAX_RANGE_WU so the occupational-line scan resolves.
const NPC_TOW_APPROACH_SPEED_WU = 90;
const NPC_TOW_APPROACH_HOLD_WU = 200;
const NPC_LINE_CONTROL_MODE = 'npc_tow';
// Salvors keep the tractor on through the haul home so the wreck is visibly wrangled, not
// teleported into the hold. Sweepers only stretch the whip while they are on the rock.
const NPC_SALVOR_LINE_PHASES = new Set([
  NPC_JOB_PHASE.COMMISSION,
  NPC_JOB_PHASE.TRANSIT,
  NPC_JOB_PHASE.APPROACH,
  NPC_JOB_PHASE.WORK,
  NPC_JOB_PHASE.LOAD,
  NPC_JOB_PHASE.RETURN,
]);
const NPC_SWEEPER_LINE_PHASES = new Set([
  NPC_JOB_PHASE.TRANSIT,
  NPC_JOB_PHASE.APPROACH,
  NPC_JOB_PHASE.WORK,
]);
const NPC_PATROL_LINE_PHASES = new Set([
  NPC_JOB_PHASE.COMMISSION,
  NPC_JOB_PHASE.TRANSIT,
  NPC_JOB_PHASE.APPROACH,
  NPC_JOB_PHASE.HOLD,
]);
// Job and pin ownership can change during a tick. Select the live role
// every time, but share the plan and defer its search until the scan is due.
const TUG_LINE = {
  headId: 'frame_coupler', phases: NPC_TOW_PHASES, requireManifest: true,
  findTarget: (owner, entry, entity) => owner._findTugTowTarget(entry, entity),
};
const SALVOR_LINE = {
  headId: 'tractor', phases: NPC_SALVOR_LINE_PHASES, clearOffPhase: true,
  findTarget: (owner, entry, entity) => owner._findSalvorTractorTarget(entry, entity),
};
const SWEEPER_LINE = {
  headId: 'elastic_whip', phases: NPC_SWEEPER_LINE_PHASES, clearOffPhase: true,
  findTarget: (owner, entry, entity) => owner._findSweeperWhipTarget(entry, entity),
};
const PATROL_LINE = {
  headId: 'elastic_whip', phases: NPC_PATROL_LINE_PHASES, clearOffPhase: true,
  findTarget: (owner, entry, entity) => owner._findPatrolNetTarget(entry, entity),
};
const NPC_CERES_SCAVENGER_ADOPT_LIMIT = 1;

// SF-138 — the hired tug. A working hauler/tender/salvor can be leased off its route to drag a
// marked body to a sink: same control lease as the yard call-out, same npc_tow attachment, same
// cleanup. The hire only moves the body — whoever owns the destination decides what it pays for.
const TOW_ASSIST_KINDS = new Set([NPC_JOB_KIND.HAULER, NPC_JOB_KIND.TENDER, NPC_JOB_KIND.SALVOR]);
const TOW_ASSIST_APPROACH_WU = 140;
const TOW_ASSIST_DELIVER_WU = 110;
const TOW_ASSIST_TIMEOUT_S = 240;

// ── Tow work voice ── the crew you hired names its own two milestones ──────────────────────────
// A hired tug spoke at grant (the fee toast) and at loss, but the hook and the delivery — the
// two moments the player is waiting through — said nothing, so the lease read as a fee and a
// silent cable drag. Two lines, once each, in the hired crew's register, through the arbiter
// floor plus a barkDirector:voice receipt so a queued line never sounds early and a dropped
// line never sounds at all. No corpus rows: delivered bark WAVs are positionally indexed.
const TOW_HOOK_TEXT = () => localizeText('Got it on the line. Hauling it in.');
const TOW_DELIVERED_TEXT = () => localizeText('Delivered. Weigh it and pay the crew.');

// R6 escort formation is deliberately one exact authored relationship, not a generic targetRef
// movement language. Stable record/job ids remain the authority across rematerialization; live
// numeric ids are looked up through the current job entries and are never retained or serialized.
const CERES_ESCORT_SLOT_ID = 'ceres_ambush_escort';
const CERES_ESCORT_WARD_SLOT_ID = 'ceres_ambush_loaded_hauler';
const CERES_ESCORT_WARD_TARGET_REF = `actor:${CERES_ESCORT_WARD_SLOT_ID}`;
const CERES_ESCORT_AFT_WU = 80;
const CERES_ESCORT_DEADBAND_WU = 18;
const CERES_ESCORT_CATCHUP_WU = 120;
const CERES_ESCORT_MAX_THROTTLE = 0.65;
const CERES_ESCORT_TURN_ONLY_RAD = 0.4;
const CERES_ESCORT_VELOCITY_EPSILON = 0.001;
const CERES_ESCORT_RELATIVE_OVERSPEED_WU_S = 2;

function isPriorityCourierTransitJob(job, entity) {
  const marker = job && job.payload && job.payload.priorityCourierService;
  const itinerary = entity && entity.data && entity.data.itinerary;
  return job && job.kind === NPC_JOB_KIND.HAULER
    && marker && typeof marker === 'object'
    && marker.schema === PRIORITY_COURIER_JOB_SCHEMA
    && marker.serviceId === PRIORITY_COURIER_SERVICE.id
    && Number.isSafeInteger(marker.legSeq)
    && isPriorityCourierItinerary(itinerary)
    && itinerary.legSeq === marker.legSeq;
}

function ceresActivitySlot(slotId) {
  for (const pocket of CERES_ACTIVITY_POCKETS) {
    for (const slot of pocket.actorSlots) {
      if (slot && slot.id === slotId) return slot;
    }
  }
  return null;
}

function ceresActivityActorDescriptor(slotId) {
  for (const pocket of CERES_ACTIVITY_POCKETS) {
    for (const slot of pocket.actorSlots) {
      if (slot && slot.id === slotId) return { pocket, slot };
    }
  }
  return null;
}

// PQ-045: only these six already-materialized relationships gain a physical target. This is still
// deliberately not a generic targetRef interpreter — the seven remaining `activity:*` marks and every
// `actor:*` mark stay abstract authored choreography and keep their authored-route fallback.
//
// Two ownership families are admitted, because the Ceres cast has two spawn owners. `traffic_cast`
// hulls are stamped by traffic's activity cast and carry its `ceresActivityCast`/`ceresActivityJobOwned`
// pair. The refinery tender is deliberately excluded from that cast (traffic.js filters its slot id
// out) and is instead a durable factionPresence world record, so it proves ownership through its own
// `durable` + `factionPresence.yardTender` marker pair. Neither family borrows the other's flags:
// stamping traffic's cast markers onto a factionPresence hull would hand it to traffic's release,
// capture and law-responder scans as well, which is a second owner, not a target relationship.
const CERES_TARGET_OWNERSHIP = Object.freeze({
  TRAFFIC_CAST: 'traffic_cast',
  FACTION_PRESENCE: 'faction_presence',
});
const CERES_REAL_TARGET_SPECS = Object.freeze([
  Object.freeze({
    actorSlotId: 'ceres_refinery_hauler',
    worldRecordSlotId: 'ceres:activity:ceres_refinery_hauler',
    routeId: 'ceres_refinery_freight_loop',
    jobKind: NPC_JOB_KIND.HAULER,
    waypointId: 'refinery_cargo_approach',
    targetRef: 'object:ceres_refinery_cargo_pod',
    entityType: 'fx',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_refinery_cargo_pod',
    standoffKind: 'fixed',
    standoffWU: 24,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_refinery_hauler',
    worldRecordSlotId: 'ceres:activity:ceres_refinery_hauler',
    routeId: 'ceres_refinery_freight_loop',
    jobKind: NPC_JOB_KIND.HAULER,
    waypointId: 'refinery_station_approach',
    targetRef: 'dest:station_ceres',
    entityType: 'station',
    identityField: 'stationId',
    identityValue: 'station_ceres',
    standoffKind: 'dock',
    standoffWU: 72,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_seam_miner',
    worldRecordSlotId: 'ceres:activity:ceres_seam_miner',
    routeId: 'ceres_seam_extraction_loop',
    jobKind: NPC_JOB_KIND.MINER,
    waypointId: 'seam_miner_ore_face',
    targetRef: 'field:slot:ceres_seam_ore_clast',
    entityType: 'asteroid',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_seam_ore_clast',
    standoffKind: 'collision',
    standoffWU: 30,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_cathedral_salvor',
    worldRecordSlotId: 'ceres:activity:ceres_cathedral_salvor',
    routeId: 'ceres_cathedral_salvage_loop',
    jobKind: NPC_JOB_KIND.SALVOR,
    waypointId: 'cathedral_salvor_shard',
    targetRef: 'object:ceres_cathedral_grave_shard',
    entityType: 'fx',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_cathedral_grave_shard',
    standoffKind: 'fixed',
    standoffWU: 32,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_cathedral_salvor',
    worldRecordSlotId: 'ceres:activity:ceres_cathedral_salvor',
    routeId: 'ceres_cathedral_salvage_loop',
    jobKind: NPC_JOB_KIND.SALVOR,
    waypointId: 'cathedral_salvor_hulk',
    targetRef: 'world-site:world_site_wreck_cathedral',
    entityType: 'fx',
    identityField: 'worldRecordId',
    identityValue: 'world_site_wreck_cathedral/root',
    standoffKind: 'fixed',
    standoffWU: 48,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  // The tender's second mark. Its first mark (`station:station_ceres:service-berth`) stays authored:
  // the berth is a named face of a station this route never needs to physically resolve, whereas the
  // client is the whole point of the call-out.
  //
  // This is the one relationship whose berth is DERIVED rather than authored flat. The other fixed
  // standoffs are hand-tuned against props whose visual radius is either meaningless (the Cathedral
  // root is 360 WU) or deliberately nosed into (the hauler tucks inside the cargo barge). Here both
  // bodies are real hulls of comparable size, and a tender that intersects the casualty it is welding
  // reads as a bug rather than as service. `collision` takes max(standoffWU, actorR + targetR + 12),
  // so the clearance tracks the live geometry and cannot silently rot if either hull is re-authored.
  Object.freeze({
    actorSlotId: 'ceres_refinery_tender',
    worldRecordSlotId: 'ceres:activity:ceres_refinery_tender',
    routeId: 'ceres_refinery_tender_service',
    jobKind: NPC_JOB_KIND.TENDER,
    waypointId: 'refinery_tender_client',
    targetRef: 'object:ceres_refinery_disabled_hull',
    entityType: 'fx',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_refinery_disabled_hull',
    standoffKind: 'collision',
    standoffWU: 56,
    recordKind: RECORD_KIND.NPC,
    ownership: CERES_TARGET_OWNERSHIP.FACTION_PRESENCE,
  }),
]);

const CERES_ESCORT_SLOT = ceresActivitySlot(CERES_ESCORT_SLOT_ID);
const CERES_ESCORT_WARD_SLOT = ceresActivitySlot(CERES_ESCORT_WARD_SLOT_ID);

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function cleanFieldId(value) {
  if (value == null || value === '') return null;
  return String(value);
}

function shortestAngleDelta(a, b) {
  const turn = Math.PI * 2;
  let delta = (a % turn) - (b % turn);
  if (delta > Math.PI) delta -= turn;
  else if (delta < -Math.PI) delta += turn;
  return delta;
}

function legalFormationJobPhase(kind, phase) {
  if (phase === NPC_JOB_PHASE.FLEE) return true;
  if (kind === NPC_JOB_KIND.PATROL) {
    return phase === NPC_JOB_PHASE.COMMISSION
      || phase === NPC_JOB_PHASE.TRANSIT
      || phase === NPC_JOB_PHASE.APPROACH
      || phase === NPC_JOB_PHASE.HOLD;
  }
  if (kind === NPC_JOB_KIND.HAULER) {
    return phase === NPC_JOB_PHASE.COMMISSION
      || phase === NPC_JOB_PHASE.LOAD
      || phase === NPC_JOB_PHASE.DEPART
      || phase === NPC_JOB_PHASE.TRANSIT
      || phase === NPC_JOB_PHASE.APPROACH
      || phase === NPC_JOB_PHASE.UNLOAD;
  }
  return false;
}

function clearRouteBrake(entity) {
  const intent = entity && entity.data && entity.data.intent;
  if (intent) intent.brake = false;
}

/**
 * Is this hull a PREDATOR to a working civilian — the thing a hauler drops its cargo run to run from?
 *
 * The threat query that feeds this only asks for `team: 1`, and team 1 is "hostile to the player",
 * which is not the same question. A law patrol is on team 1 precisely so it CAN engage the player
 * once the player is wanted; it carries `doctrine: 'official'` and `roe: 'lawful_wanted_only'`, and
 * `src/ai/doctrine.js` already encodes what that means — "a lawful-wanted-only hull does not engage
 * an unwanted target". A hauler is never wanted. So the police were never going to touch it.
 *
 * Before this clause they scattered it anyway. Measured on the default route, seed 4242, at the Ceres
 * refinery: a single SCN patrol (entity 119, `faction_scn`, `lawful_wanted_only`) parked 240 WU off
 * the station and held the refinery's whole authored workforce in `flee` — the tender that services
 * the disabled hull, the hauler that runs the cargo pod — for the entire observation window, while
 * firing not one shot in fifty-four seconds. Ceres's front door read as empty space with one
 * cowering drifter, which is the exact inverse of `design/VISION.md` Part II: "the world does boring
 * jobs on screen … Ceres should feel like Ceres because of what it does."
 *
 * Law standing over a working yard should make a place read as ORDERED, not evacuate it. Note what
 * this does NOT change: a civilian still flees real violence, because that runs on the separate
 * traffic-facing violence stamp (`interruptJob` → `_stampViolence` → `violenceUntilSimT`), not on
 * this proximity reflex. Only "a policeman is nearby" stops being a reason to abandon the job.
 *
 * KNOWN LIMIT, recorded rather than guessed: a civilian that is ITSELF wanted (a smuggler running
 * contraband) genuinely should fear a lawful patrol, but NPC traffic carries no heat today —
 * `isPlayerWanted` is player-only — so there is no wanted-NPC state to consult. When one exists, the
 * lawful case becomes conditional on the fleeing hull's own standing rather than unconditional here.
 */
function eligibleActiveHostile(entity) {
  const ai = entity && entity.data && entity.data.ai;
  if (!ai) return true;
  if (ai.passive === true) return false;
  const roe = normalizeRoe(ai.roe);
  return !(roe === RulesOfEngagement.HOLD_FIRE
    || roe === RulesOfEngagement.LAWFUL_WANTED_ONLY);
}

function cleanClaimId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 200 ? trimmed : null;
}

function finiteManifestQuantity(manifest) {
  if (!manifest || typeof manifest !== 'object') return 0;
  const declared = Number(manifest.totalQty);
  if (!(Number.isFinite(declared) && declared > 0)) return 0;
  if (!Array.isArray(manifest.lines) || manifest.lines.length === 0) return Math.floor(declared);
  let lineTotal = 0;
  for (const line of manifest.lines) {
    const qty = Number(line && line.qty);
    if (Number.isFinite(qty) && qty > 0) lineTotal += qty;
  }
  return Math.max(0, Math.min(Math.floor(declared), Math.floor(lineTotal)));
}

function finiteSalvageQuantity(pool) {
  if (!pool || typeof pool !== 'object') return 0;
  let total = 0;
  for (const value of Object.values(pool)) {
    const qty = Number(value);
    if (Number.isFinite(qty) && qty > 0) total += qty;
  }
  return Math.floor(total);
}

function occupationalRole(entity, entry) {
  const data = entity && entity.data;
  const payload = entry && entry.job && entry.job.payload;
  if (data && typeof data.trafficRole === 'string' && data.trafficRole) return data.trafficRole;
  if (data && typeof data.role === 'string' && data.role) return data.role;
  if (payload && typeof payload.role === 'string' && payload.role) return payload.role;
  if (payload && typeof payload.freightRole === 'string' && payload.freightRole) return payload.freightRole;
  return '';
}

/** World-voice label for a job kind — shared by the crew-response toasts. */
function crewKindLabel(kind) {
  return { miner: 'Miner', hauler: 'Hauler', salvor: 'Salvor', tender: 'Tender', surveyor: 'Surveyor', patrol: 'Patrol' }[kind] || 'Worker';
}

/**
 * A spoken place name for the route stop a worker is holding at. Authored route marks carry their
 * catalogue id as the label (`helios_seam_ore_face`), which is not English: the bark said the raw
 * id aloud. Name the thing the stop IS — a station's name, the ore face — and only humanise an
 * unknown snake_case id, so no bark ever reads a debug key.
 */
function routeHoldPlaceName(waypoint) {
  const ref = typeof waypoint?.targetRef === 'string' ? waypoint.targetRef : '';
  if (ref.startsWith('dest:')) {
    const station = STATION_NAME_BY_ID.get(ref.slice(5));
    if (station) return station;
  }
  if (ref.startsWith('field:') || /\bore\b|ore_face|seam/.test(ref)) return 'the ore face';
  const label = typeof waypoint?.label === 'string' ? waypoint.label.trim() : '';
  if (!label) return null;
  if (!label.includes('_')) return label;
  const words = label.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}

function isTugJob(entry, entity) {
  return !!entry && !!entry.job && entry.job.kind === NPC_JOB_KIND.HAULER
    && occupationalRole(entity, entry) === 'tug';
}

function isSalvorJob(entry, entity) {
  return !!entry && !!entry.job && (
    entry.job.kind === NPC_JOB_KIND.SALVOR || occupationalRole(entity, entry) === 'salvor'
  );
}

function isSweeperJob(entry, entity) {
  return !!entry && !!entry.job && entry.job.kind === NPC_JOB_KIND.MINER
    && occupationalRole(entity, entry) === 'sweeper';
}

function isHeliosCuttingMiner(entity) {
  if (!entity || entity.alive === false || entity.type !== 'ship' || !entity.data) return false;
  if (entity.data.ceresActivityCast) return false;
  const slot = entity.data.activityActorSlotId;
  // The authored claim miner works the same starter rock when no traffic cutter rolled,
  // instead of flying a timetable beside a seam nobody cuts.
  if (slot === HELIOS_SEAM_MINER_SLOT_ID) {
    if (entity.data.jobKind && entity.data.jobKind !== 'miner') return false;
  } else {
    if (entity.data.trafficRole !== 'miner') return false;
    if (slot && slot !== 'helios_starter_cutter') return false;
  }
  return typeof entity.data.worldRecordId === 'string' && entity.data.worldRecordId.length > 0;
}

// NPCs have no fitted mining laser. Install the existing mk1 tier on the hull so the live
// beam path does not alias the player's beam object. directToCargo stays off: a stranger
// should see ore leave the rock. Heat is recorded and never used as a shutdown.
function ensureHeliosMinerBeam(entity) {
  const data = entity.data || (entity.data = {});
  if (data.miningBeam && Number(data.miningBeam.dps) > 0) return data.miningBeam;
  data.miningBeam = {
    tierId: 'beam_mk1',
    dps: BEAM_MK1.dps,
    range: BEAM_MK1.range,
    directToCargo: false,
    heat: 0,
    heatMax: BEAM_MK1.heatMax,
    heatRate: BEAM_MK1.heatRate,
    coolRate: BEAM_MK1.coolRate,
  };
  return data.miningBeam;
}

// Optic lattice cells are not ore — the lattice marker is opticStructureId. Ordinary ore also
// carries an opticMaterial surface tag ('metal'/'diamond') from environmentSurfaceData; refusing
// on the tag made metallic/crystalline seam faces invisible to the shift cutter (D227, see mining.js).
function isOpticLatticeCellData(data) {
  return !!(data && typeof data.opticStructureId === 'string' && data.opticStructureId);
}

function heliosFaceKey(rock) {
  const d = rock?.data, sector = rock?.homeSectorId || d?.homeSectorId || d?.sectorId;
  const slot = d?.activityObjectSlotId || d?.asteroidSlotId || d?.slotId;
  if (sector !== HELIOS_STARTER_SECTOR_ID || d?.fieldId !== 'f_helios_starter'
    || slot == null || slot === '') return null;
  return resourceBodyIdentityKey(sector, d.fieldId, slot, d.sourceSeed);
}

function heliosFaceBinding(entry) {
  const b = entry?.job?.payload?.heliosWorkFace;
  return b?.version === 1 && b.jobId === entry.job.id && b.worldRecordId === entry.worldRecordId
    && entry.job.kind === NPC_JOB_KIND.MINER && entry.sectorId === HELIOS_STARTER_SECTOR_ID
    && typeof b.identityKey === 'string' && b.identityKey.length <= 512
    && b.identityKey.startsWith(`${HELIOS_STARTER_SECTOR_ID}:f_helios_starter:`) ? b : null;
}

function starterRockMineable(rock) {
  if (!rock || rock.alive === false || rock.type !== 'asteroid' || !rock.pos || !rock.data) return false;
  if (rock.data.fieldId !== HELIOS_STARTER_FIELD_ID || !(rock.data.oreHP > 0)) return false;
  if (rock.data.siteAnchored || isOpticLatticeCellData(rock.data) || rock.data.respawnAt != null) return false;
  if (rock.data.isChunk) return false;
  // A face knocked loose and tumbling away is no longer a seam; a cutter chasing it leaves the claim.
  if (rock.vel && Math.hypot(rock.vel.x || 0, rock.vel.z || 0) > HELIOS_STARTER_ROCK_MAX_DRIFT) return false;
  return true;
}

function isPatrolJob(entry) {
  return !!entry && !!entry.job && entry.job.kind === NPC_JOB_KIND.PATROL;
}

function allowsMasslineBody(entity) {
  // Explicit `physicsBody: false` is presentation scenery (site proxies, FX). A missing spec is
  // still a live gameplay body; activity residency may simply not have indexed it yet.
  return !!entity && entity.physicsBody !== false;
}

function pinOccupationalLatch(entity) {
  if (!allowsMasslineBody(entity)) return false;
  const data = entity.data || (entity.data = {});
  if (data.npcMasslineLatch === true) return true;
  entity.flags = Object.assign({}, entity.flags, { tethered: true });
  data.npcMasslineLatch = true;
  return true;
}

function unpinOccupationalLatch(entity) {
  if (!entity || !entity.data || entity.data.npcMasslineLatch !== true) return;
  delete entity.data.npcMasslineLatch;
  if (entity.flags && entity.flags.tethered) {
    const next = { ...entity.flags };
    delete next.tethered;
    entity.flags = next;
  }
}

// `flags.persistent` on a traffic/durable worker exists to carry mid-job state across
// save/Continue. Once the job is gone the mark is dead weight: the hull's durable record
// already preserves it across rematerialize, and an un-marked hull may demote to a far
// row instead of serializing forever (PQ-033.02: jobless stamped hulls grew the save
// ~1 hull / 10 cycles at ~8 KB each). Only the job's own release may clear it, and only
// while no independent owner still needs the hull serialized.
function jobPersistenceAnchorReason(entity) {
  const d = (entity && entity.data) || {};
  const f = (entity && entity.flags) || {};
  const ai = d.ai || {};
  // The finite Orchard owner needs the authored source/lot body in the save.
  // A durable record alone reconstructs a generic wreck, not its native compound.
  if (isOrchardFrame(entity) || isOrchardPod(entity)) return 'orchard';
  if (d.persistent) return 'data.persistent';
  if (d.persistenceOwner) return 'persistence-owner';
  if (f.missionPinned || d.missionPinned || d.missionId || d.missionTag
    || d.missionTargetSlot || d.contractId) return 'mission';
  if (d.itinerary || d.claimDepotId || d.claimTravelTrafficHookId) return 'itinerary';
  if (d.freightCustodyPersistence || d.surrenderRecovery || d.freightCustody
    || d.freightCustodyPod) return 'custody';
  if (d.ceresActivityCast || d.ceresActivityJobOwned || d.activityActorSlotId
    || d.activityObjectSlotId) return 'activity';
  if (d.worldSiteTrafficHookId || d.worldRecordSlotId) return 'site';
  if (d.namedLaneContactId || d.scenarioActorId || d.scenarioRole
    || d.namedAceId || d.uniqueWreckId || d.uniqueWreck) return 'scripted';
  if (d.boss?.kind === 'sector' || d.encounterBoss) return 'boss';
  if (d.npcTowedByJobId != null) return 'tow';
  if (f.tethered || d.tethered) return 'tethered';
  if (d.wingman || d.role === 'wingman') return 'wingman';
  // Terminal statuses ('cleared', 'cargo_escape', 'cargo_recovery', 'cargo_respilled') are
  // cleanup residue the director never deletes — only live predation binds the hull.
  if (d.predationRole || d.predationIdentityKey || ai.predationRole
    || ai.predationStatus === 'standby' || ai.predationStatus === 'telegraph'
    || ai.predationStatus === 'active') return 'predation';
  if (ai.securityTargetId || ai.witnessRole) return 'security';
  if (d.lotId || d.lotSource || d.custody) return 'lot';
  if (d.manifestId || d.payloadType) return 'manifest-payload';
  const manifest = d.cargoManifest;
  if (manifest && (manifest.active === true || manifest.custody || manifest.lotId
    || manifest.lotSource || manifest.special === true || manifest.protected === true
    || manifest.reservedBy)) return 'manifest';
  return null;
}

function dropPersistentMark(entity) {
  if (!entity || !entity.flags || entity.flags.persistent !== true) return;
  const next = { ...entity.flags };
  delete next.persistent;
  entity.flags = next;
}

// A hull eligible for the job-owned persistence contract: a durable worker. The mark
// is stamped at spawn/dispatch so a mid-job worker survives save/Continue; once the
// job is gone it is dead weight and the hull should demote to a far row.
function isJobPersistenceEligible(entity) {
  const d = (entity && entity.data) || {};
  return !!(d.trafficRole || d.jobRole || d.worldRecordId || d.durable);
}

// A mid-job traffic worker must survive save/Continue with its work — the same contract the
// traffic spawn stamps guarantee. release()/the sweep drop the mark when the hull goes idle,
// so (re)taking a job restores it here. Anchored hulls (Ceres cast, site slots, missions,
// custody…) already own their persistence — stamping them too would serialize a second copy
// next to their own rematerialize path.
function stampJobOwnedPersistence(entity) {
  const d = (entity && entity.data) || {};
  if (!d.trafficRole) return;
  if (jobPersistenceAnchorReason(entity)) return;
  entity.flags = Object.assign({}, entity.flags, { persistent: true });
}

// A job claim is a permanent-world marker: captureEntityRecord reads data.jobId, so the hull's
// record goes PERMANENT at its next capture. But that capture walk only sees LIVE entities — a
// hull shelved into the far table between assign() and the next capture pass kept a RECENT
// record that gcExpiredRecentMemory dropped after 180 s, orphaning both the far row and the
// job's rematerialization anchor on any route that never leaves the sector (PQ-033.02's
// D28 residual). Pin the record through the world owner's public upsert hook at the moment
// the job claims the hull — the identical seam traffic uses for its cast captures.
function pinWorldRecordForJob(service, entity) {
  const worldOwner = service && service.registry && service.registry.get
    ? service.registry.get('world')
    : null;
  if (!worldOwner || typeof worldOwner.upsertWorldRecord !== 'function') return null;
  return worldOwner.upsertWorldRecord(entity);
}

// Clear the job-owned persistence mark after the entity's job fields are already gone.
// Anchored hulls (Ceres cast, site slots, missions, custody…) own their persistence
// through other systems and are never touched.
function releaseJobOwnedPersistence(entity) {
  // Loose bodies (towed lots, marked wrecks) carry no traffic/durable fields — the mark
  // they hold is always a job/tow stamp, so eligibility extends to them. Anchored hulls
  // of any type still keep their other owner's mark.
  if (!isJobPersistenceEligible(entity)
    && entity && entity.type !== 'payload' && entity.type !== 'wreck') return;
  if (jobPersistenceAnchorReason(entity)) return;
  dropPersistentMark(entity);
}

function isPatrolNetTarget(candidate, patrol, playerId) {
  if (!candidate || candidate === patrol || candidate.alive === false || candidate.type !== 'ship') {
    return false;
  }
  if (!allowsMasslineBody(candidate)) return false;
  if (playerId != null && candidate.id === playerId) return false;
  const data = candidate.data || {};
  const ai = data.ai || {};
  const role = data.trafficRole || data.role;
  if (role === 'pirate' || role === 'smuggler' || role === 'scavenger' || role === 'raider') {
    return true;
  }
  if (ai.pirate === true || ai.hostile === true) return true;
  const spawn = String(ai.spawnContext || '');
  if (spawn.includes('ambush') || spawn.includes('zone_hostile')) return true;
  const faction = candidate.factionId || data.factionId;
  return faction === 'faction_reach';
}

function isPirateActor(entity) {
  const data = entity && entity.data || {};
  const ai = data.ai || {};
  const role = data.trafficRole || data.role || ai.role;
  if (role === 'pirate' || role === 'raider') return true;
  if (ai.pirate === true || ai.archetype === 'pirate') return true;
  const spawn = String(ai.spawnContext || '');
  return spawn.includes('ambush');
}

// Snapshot the head onto derived immediately before attachments.create. ships.js will recompute
// derived later this tick from fittings, but the line policy is snapshotted at create time.
function stampNpcMasslineHead(entity, headId) {
  if (!entity || typeof headId !== 'string' || !headId) return;
  const data = entity.data || (entity.data = {});
  const derived = data.derived && typeof data.derived === 'object' ? data.derived : {};
  data.derived = derived;
  derived.masslineHeadId = headId;
  data.npcMasslineHeadId = headId;
}

// Orchard borrows the ordinary NPC coupler only while create snapshots its policy.
// Restore exact descriptors immediately, including absent properties; no fitted equipment
// survives dispatch, failed admission, callback cancellation, or any later terminal path.
function withOrchardCouplerSnapshot(entity, create) {
  const data = entity.data;
  if (!data || typeof data !== 'object') return create();
  const generation = entity.occupantGeneration;
  const priorDerived = Object.getOwnPropertyDescriptor(data, 'derived');
  const priorNpc = Object.getOwnPropertyDescriptor(data, 'npcMasslineHeadId');
  const derived = data.derived && typeof data.derived === 'object' ? data.derived : {};
  const priorHead = Object.getOwnPropertyDescriptor(derived, 'masslineHeadId');
  const same = (a,b) => !!a && !!b && ['value','writable','enumerable','configurable','get','set'].every(k=>a[k]===b[k]);
  let writtenHead, writtenNpc;
  const restore = (object, key, descriptor) => {
    if (descriptor) Object.defineProperty(object, key, descriptor);
    else delete object[key];
  };
  try {
    data.derived = derived;
    derived.masslineHeadId='frame_coupler';
    writtenHead=Object.getOwnPropertyDescriptor(derived,'masslineHeadId');
    data.npcMasslineHeadId='frame_coupler';
    writtenNpc=Object.getOwnPropertyDescriptor(data,'npcMasslineHeadId');
    return create();
  } finally {
    if (entity.occupantGeneration === generation && entity.data === data) {
      if (same(Object.getOwnPropertyDescriptor(data,'npcMasslineHeadId'),writtenNpc)) restore(data, 'npcMasslineHeadId', priorNpc);
      if(data.derived === derived){
        if (same(Object.getOwnPropertyDescriptor(derived,'masslineHeadId'),writtenHead)) restore(derived, 'masslineHeadId', priorHead);
        if (!priorDerived && Reflect.ownKeys(derived).length === 0) delete data.derived;
        else if (priorDerived && priorDerived.value !== derived && Reflect.ownKeys(derived).length === 0) restore(data, 'derived', priorDerived);
      }
    }
  }
}

// `ownerRecordId` is the stable world-record id of the tug asking. A body reserved by the cleanup
// profession belongs to that cutter and is not tug work — but traffic reserves the tug's OWN booked
// lot through the same field, so a claim held by this tug is a reservation, not a refusal.
// Mission, contract and custody bodies belong to their owners: an adopted salvor never tows them.
function isOwnedCargoBody(target) {
  const d = (target && target.data) || {};
  const f = (target && target.flags) || {};
  return !!(f.missionPinned || d.missionPinned || d.missionId || d.missionTag || d.missionTargetSlot
    || d.contractId || d.contractClaimSiteOf
    || d.freightCustodyPersistence || d.surrenderRecovery || d.freightCustody || d.freightCustodyPod
    || d.lotId || d.lotSource || d.custody || d.reservedBy);
}

function isTowableCargoTarget(target, ownerRecordId = null) {
  if (!target || target.alive === false || (target.type !== 'payload' && target.type !== 'wreck')) return false;
  if (!allowsMasslineBody(target)) return false;
  const data = target.data;
  if (!data || data.npcTowedByJobId != null) return false;
  if (isOwnedCargoBody(target)) return false;
  if (data.salvorClaimedBy != null && data.salvorClaimedBy !== ownerRecordId) return false;
  // Authored site structure and pinned scenery are never freight. The nearest-body fallback scan
  // below runs inside a 390 WU pocket that on Ceres holds nineteen `world_site_*` proxies at mass
  // 1e9; binding one would draw a line to an immovable object and misreport an authored place as
  // loose salvage. traffic.js applies the same two gates from its side.
  if (data.worldSiteId != null || data.worldObjectId != null) return false;
  if (Number(target.mass) >= NPC_TOW_PINNED_BODY_MASS) return false;
  // Existing industrial payloads and salvage wrecks carry a finite salvagePool. A producer may
  // additionally mark a finite cargo manifest as towable, but the marker alone is never enough.
  return finiteSalvageQuantity(data.salvagePool) > 0
    || (data.towable === true && finiteManifestQuantity(data.cargoManifest) > 0);
}

function isDynamicSalvageBody(target) {
  if (!target || target.alive === false) return false;
  if (target.type !== 'payload' && target.type !== 'wreck') return false;
  const data = target.data || {};
  const salvage = finiteSalvageQuantity(data.salvagePool) > 0
    || (data.towable === true && finiteManifestQuantity(data.cargoManifest) > 0);
  if (!salvage) return false;
  if (!(Number(target.mass) > 0) || Number(target.mass) >= NPC_TOW_PINNED_BODY_MASS) return false;
  if (data.role === 'world_site_payload' || data.worldSiteTargetable === true) {
    const body = target.physicsBody;
    return !!(body && body.dynamic === true);
  }
  const body = target.physicsBody;
  return !!(body && body.dynamic === true);
}

function isSalvorTractorTarget(target, ownerRecordId = null) {
  if (isTowableCargoTarget(target, ownerRecordId)) return true;
  if (isOwnedCargoBody(target)) return false;
  if (!isDynamicSalvageBody(target)) return false;
  const data = target.data;
  if (!data || data.npcTowedByJobId != null) return false;
  if (data.salvorClaimedBy != null && data.salvorClaimedBy !== ownerRecordId) return false;
  return true;
}

const THREAT_QUERY_DIAGNOSTIC_FIELDS = Object.freeze([
  'queryBatches',
  'spatialBatches',
  'fallbackBatches',
  'queryRequests',
  'queryCandidates',
  'queryResults',
  'queryScratchGrowth',
  'spawnSupplements',
  'exceptionalCandidates',
  'exceptionalEntities',
  'shadowChecks',
  'shadowMismatches',
  'lastBatchRequests',
  'lastBatchCandidates',
  'highWaterRequests',
]);

function threatQueryDiagnosticsSnapshot(service) {
  const source = service && typeof service.getDiagnostics === 'function'
    ? service.getDiagnostics()
    : null;
  const snapshot = {
    schema: 'spaceface.npcJobsThreatQueryDiagnostics.v1',
    available: !!source,
  };
  for (const field of THREAT_QUERY_DIAGNOSTIC_FIELDS) {
    snapshot[field] = Number.isFinite(source?.[field]) ? source[field] : 0;
  }
  return snapshot;
}

export const npcJobsRuntime = {
  name: 'npcJobsRuntime',
  // We serialize our own already-plain records; the save owner keeps its defensive clone off.
  saveSnapshotOwned: true,

  _createThreatQueryService() {
    return createNearestEntityQueryService(this.state, {
      entityType: 'ship',
      fallbackIndex: 'ships',
      eligibleForRequest: (candidate, request, state) => {
        // Wanted-player proximity remains on the existing explicit merge path below, which
        // preserves its established distance/tie behavior independently of ordinary AI threats.
        if (candidate.id === state?.playerId) return false;
        const observer = request && state.entities && state.entities.get(request.sourceEntityId);
        return this._isJobThreat(candidate, observer);
      },
    });
  },

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._ceresNinthMouthCleanup?.();
    this._ceresNinthMouthCleanup = installCeresNinthMouth(this);
    this._ceresWinchingCleanup?.();
    this._ceresWinchingCleanup = installCeresAnchorWinching(this);
    this._cuttingCourtesyCleanup?.();
    this._cuttingCourtesyCleanup = installHeliosCuttingCourtesy(this);
    this._sharedCutCleanup?.();
    this._sharedCutCleanup = installHeliosSharedCut(this);
    this._ensureState();
    this._resetCeresEscortAuthority();
    this._resetCeresRealTargetAuthority();
    this._pendingMinerFieldRetargets = new Map();
    this._heaveToLease = null;
    this._fieldRetargetScanAccum = 0;
    this._threatQueries = this._createThreatQueryService();
    this._threatQueryState = this.state;
    this._lastThreatQueryTick = null;
    this._threatQueryDirty = true;
    this._heliosStarterMinerRecordId = null;
    this._heliosStarterRockId = null;
    this._yardDispatch = null;
    this._oncall = null;
    this._yardPending = false;
    this._yardPendingNextT = 0;
    this._yardLastDispatchT = -Infinity;
    this._yardLastRefuseT = -Infinity;
    this._crewResponse = null;
    this._crewLastT = -Infinity;
    this._crewScanNextT = 0;
    this._jobIds = null;
    this._jobIdsById = null;
    this._jobIdsDirty = true;
    // Lazily-rebuilt entity-join maps for the gone path: entityId -> first entry in
    // byId key order (mirroring _entryForEntity's first-match scan) and towTargetId ->
    // entry list. Dirtied by _invalidateJobIds (every create/delete) and by each
    // entityId / towTargetId field write below — a rebuilt map is provably current, so
    // a miss is authoritative and needs no scan fallback.
    this._goneIndex = null;
    this._goneIndexDirty = true;

    // Runtime bridge for intents: every kernel intent is surfaced on the bus under its own event
    // name (npcjobs:transit / :work / :cycle / :hold / :complete / …). Cargo/economy owners MAY
    // consume these later; today they are the observable proof that jobs run. Bound once.
    this._sink = (intent) => {
      const entry = this._byId()[intent.jobId];
      const actor = this.state.entities?.get(entry?.entityId);
      const life = intent.event === 'npcjobs:work' && actor && (pallasSeamRole(this.state, actor) || entry?.job?.payload?.prospectorField)
        ? { entry, job: entry.job, route: entry.job.route, actor, data: actor.data, generation: actor.occupantGeneration } : null;
      if (this.bus && typeof this.bus.emit === 'function') {
        try { this.bus.emit(intent.event, intent); } catch { /* a listener must not corrupt the record */ }
      }
      // INF-071: the miner→hauler handoff rides the same intents. Never throws: a ledger
      // failure must not corrupt the deterministic record the kernel just wrote.
      if (life && (this._byId()[intent.jobId] !== life.entry || entry.job !== life.job
        || entry.job.route !== life.route || this.state.entities?.get(entry.entityId) !== life.actor
        || life.actor.data !== life.data || life.actor.occupantGeneration !== life.generation)) return;
      try { this._noteHandoffIntent(intent); } catch { /* ledger is advisory, the job is not */ }
    };

    if (this.bus && typeof this.bus.on === 'function') {
      // A hard sector exit demotes the sector's live entities to durable records; the jobs must
      // survive as VIRTUAL records (they live in state.npcJobs, not on the entity) and keep their
      // place. On re-entry the sector's jobs advance by the away time and re-link to the hull.
      this.bus.on('sector:exit', (p) => this._onSectorExit(p || {}));
      this.bus.on('sector:enter', (p) => this._onSectorEnter(p || {}));
      this.bus.on('world:farActorShelved', (p) => this._onFarActorShelved(p || {}));
      this.bus.on('world:farActorRestored', (p) => this._onFarActorRestored(p || {}));
      // Continue rematerializes the saved sector before this system's deserialize() restores the
      // job bag (saveSystem restore step 9 versus step 13). The earlier sector:enter therefore
      // cannot see those freshly restored virtual jobs. Re-run the same bounded relink pass after
      // every owner has deserialized and the live world-record hulls are already present.
      this._onSaveLoadedRelink = () => {
        const sectorId = this.state.world && this.state.world.currentSectorId;
        if (sectorId) this._onSectorEnter({ sectorId });
      };
      this.bus.on('save:loaded', this._onSaveLoadedRelink);
      this.bus.on('save:restoring', () => {
        this._livedScanAt = null;
        // Traffic owns the exact legacy-R5 targetRef adoption and registers after this runtime.
        // Move only this relink listener to the tail before a real Continue, so every owner has
        // restored/adopted canonical state before `_tryRelink` performs its pure validation. The
        // relink itself remains synchronous with save:loaded and still precedes no mutation of its
        // own unless the now-canonical actor/job/route predicates pass.
        this.bus.off('save:loaded', this._onSaveLoadedRelink);
        this.bus.on('save:loaded', this._onSaveLoadedRelink);
      });
      // Physics publishes the hash before several later systems may spawn. Keep those stable IDs as
      // one-tick candidates so this owner sees the same live hulls the former entityList scan saw.
      this.bus.on('entity:spawned', (p) => {
        const payload = p || {};
        this._threatQueries.recordSpawn(payload);
        this._threatQueryDirty = true;
        this._ceresSweepDirty = true;
        this._onCeresRealTargetSpawn(payload);
      });
      // Ecology has stamped its role and field by this event. Adopt the existing pair before
      // world's first tick shelves jobless distant hulls; the regular update scan is too late.
      this.bus.on('wreckEcology:spawned', (p) => {
        if (p && p.role === 'scavenger' && p.sectorId
          && p.sectorId === (this.state.world && this.state.world.currentSectorId)) {
          this._adoptScavengerTractors();
        }
      });
      // Authored-field ecology can materialize during residency, before world.currentSectorId
      // switches to the incoming sector. Its spawned event is therefore too early to adopt.
      // Salvage publishes only after its wreck targets are materialized; adopt that sector's
      // resident scavenger now, before the first world tick can shelve the jobless hull.
      this.bus.on('salvage:placed', (p) => {
        if (p && p.sectorId
          && p.sectorId === (this.state.world && this.state.world.currentSectorId)) {
          this._adoptScavengerTractors();
        }
      });
      // A job whose hull is destroyed (never demoted) ends with the entity (ruling 5).
      this.bus.on('entity:killed', (p) => {
        const payload = p || {};
        this._threatQueries.recordDestroy(payload);
        this._threatQueryDirty = true;
        this._ceresSweepDirty = true;
        this._onCeresRealTargetGone(payload);
        this._onEntityGone(payload);
      });
      this.bus.on('entity:destroyed', (p) => {
        const payload = p || {};
        this._threatQueries.recordDestroy(payload);
        this._threatQueryDirty = true;
        this._ceresSweepDirty = true;
        this._onCeresRealTargetGone(payload);
        this._onEntityGone(payload);
      });
      this.bus.on('fieldDepletion:changed', (p) => this._onFieldDepletionChanged(p || {}));
      // INF-U6: the clean player is invisible to the proximity threat query by design
      // (_isJobThreat only fears the wanted), so shot workers kept drilling while the
      // player hosed them down. Damage with the player's signature interrupts directly.
      this.bus.on('combat:damage', (p) => this._onPlayerDamage(p || {}));
      this.bus.on('combat:damage', (p) => noteLanternWardInteraction(this, p, 'damage'));
      this.bus.on('physics:impact', (p) => noteLanternWardInteraction(this, p, 'impact'));
      // INF-U8: the player's own breakdown dispatches the nearest working tender.
      // INF-WF01: the same drive-death seam also answers NPC crews — routed by target.
      this.bus.on('combat:subsystemDisabled', (p) => this._onDriveDown(p || {}));
      this.bus.on('combat:subsystemEnabled', (p) => this._onDriveUp(p || {}));
      // Leases do not survive save/load by design — re-request after Continue when the
      // drive is still down so a mid-dispatch save cannot strand the player silently.
      this.bus.on('save:loaded', () => this._onSaveLoadedYardCheck());
      // SF-138: nor do paid tow hires — settle each one queued by deserialize (refund +
      // lost report) on this same post-restore seam.
      this.bus.on('save:loaded', () => this._reportDroppedTowAssists());
      // PQ-195.04: the local consequence. Berth Three's stalled worker resumes (or runs its reduced
      // repair shuttle) on the receiver's OWN committed handoff receipt — never a timer or a cue.
      this.bus.on('heist:receiverCommitted', (receipt) => this._onBerthHandoff(receipt || {}));
    }

    // Producer-facing API. Traffic (and any future civilian producer) calls assign() at spawn.
    if (this.helpers) {
      this.helpers.npcJobs = {
        assign: (entity, spec) => this.assign(entity, spec),
        rerouteCaptain: (entity, captainId) => this.rerouteCaptain(entity, captainId),
        get: (jobId) => this._byId()[jobId] || null,
        byEntity: (entityId) => this._entryForEntity(entityId),
        release: (jobId) => this.release(jobId),
        releaseJobOwnedPersistence,
        summary: (jobId) => { const e = this._byId()[jobId]; return e ? summarizeJob(e.job) : null; },
        list: () => Object.values(this._byId()),
        count: () => Object.keys(this._byId()).length,
        // PQ-019B control leases (see claimControl/releaseControl).
        claimControl: (jobId, opts) => this.claimControl(jobId, opts),
        releaseControl: (jobId, claimId) => this.releaseControl(jobId, claimId),
        controlClaim: (jobId) => this.controlClaim(jobId),
        activeControlClaimCount: () => this.activeControlClaimCount(),
        heaveToEntity: (entityId, opts) => this.heaveToEntity(entityId, opts),
        // SF-138 hired tow: lease a working mover to drag a towable body to a destination.
        requestTowAssist: (workerEntityId, targetEntityId, destPos, opts) =>
          this.requestTowAssist(workerEntityId, targetEntityId, destPos, opts),
        towAssistState: (jobId) => this.towAssistState(jobId),
        // PQ-138.02: traffic notices nearby violence, then this owner suspends/resumes the job.
        // Traffic must not write intent for a job hull.
        interrupt: (jobId, threat) => this.interruptJob(jobId, threat),
        resume: (jobId) => this.resumeJob(jobId),
        // inf-lane-horn: traffic noticed the player buzzing this hull; lease one short jink.
        swerve: (jobId, swerve) => this.swerveJob(jobId, swerve),
        // Read-on-demand performance evidence. The returned object is a detached scalar snapshot;
        // callers cannot mutate the retained hot-path counters or request scratch.
        threatQueryDiagnostics: () => this.threatQueryDiagnostics(),
        // PQ-195.04: read-only berth service projection for the flight HUD and focused tests.
        berthStatus: () => this.berthStatus(),
        lanternWardStatus: () => this.lanternWardStatus(),
        ceresTenderOwnsFlight: (entity) => this._ceresTenderOwnsFlight(entity),
        // INF-WF01: read-only crew-response projection for focused tests (detached scalars).
        crewResponseOwnsFlight: (entity) => this._crewResponseOwnsFlight(entity),
        crewResponse: () => {
          const r = this._crewResponse;
          return r ? {
            jobId: r.jobId, claimId: r.claimId, casualtyJobId: r.casualtyJobId,
            casualtyEntityId: r.casualtyEntityId, casualtyKind: r.casualtyKind,
            attackerId: r.attackerId, arrived: r.arrived === true, welded: r.welded === true,
          } : null;
        },
      };
    }
  },

  // ── owned state ────────────────────────────────────────────────────────────────────────────
  _ensureState() {
    const state = this.state;
    if (!state.npcJobs || typeof state.npcJobs !== 'object') {
      state.npcJobs = { byId: {}, siteCouriers: {}, revision: 0 };
    }
    if (!Number.isInteger(state.npcJobs.revision)) state.npcJobs.revision = 0;
    if (!state.npcJobs.byId || typeof state.npcJobs.byId !== 'object') {
      state.npcJobs.byId = {};
      this._invalidateJobIds();
    }
    if (!state.npcJobs.siteCouriers || typeof state.npcJobs.siteCouriers !== 'object'
      || Array.isArray(state.npcJobs.siteCouriers)) {
      state.npcJobs.siteCouriers = {};
    }
    // INF-071: the handoff ledger. One lot slot per sector: a miner's UNLOAD posts the lot,
    // a hauler's LOAD claims it (same cargo identity on both intents). A claimed lot leaves
    // the slot — it is aboard the hull and dies with it. Standing stock persists (and saves).
    if (!state.npcJobs.lots || typeof state.npcJobs.lots !== 'object'
      || Array.isArray(state.npcJobs.lots)) {
      state.npcJobs.lots = {};
    }
    // SF-078: the survey ledger. A bounded FIFO list per sector of what surveyors measured —
    // durable knowledge, so it persists like the lot ledger.
    if (!state.npcJobs.surveyMarks || typeof state.npcJobs.surveyMarks !== 'object'
      || Array.isArray(state.npcJobs.surveyMarks)) {
      state.npcJobs.surveyMarks = {};
    }
    return state.npcJobs;
  },
  _byId() { return this._ensureState().byId; },
  _lots() { return this._ensureState().lots; },
  _surveyMarks() { return this._ensureState().surveyMarks; },
  _invalidateJobIds() {
    this._jobIdsDirty = true;
    this._goneIndexDirty = true;
    // Membership dirty wake for VFX quiet-empty latch (prepareFrame residual).
    // Soft-GPU fps not claimed.
    const bag = this.state && this.state.npcJobs;
    if (bag && typeof bag === 'object') {
      bag.revision = ((bag.revision | 0) + 1) | 0;
    }
  },
  _jobIdList(byId = this._byId()) {
    if (this._jobIdsDirty !== true
      && this._jobIdsById === byId
      && Array.isArray(this._jobIds)) {
      return this._jobIds;
    }
    this._jobIdsById = byId;
    this._jobIds = Object.keys(byId);
    this._jobIdsDirty = false;
    return this._jobIds;
  },

  /**
   * INF-071: complete the miner→hauler handoff with one shared cargo identity. A miner's
   * UNLOAD posts a lot at its sector; a hauler's LOAD claims the standing lot, and the claim
   * names the miner's job — the same lot on both sides of the handoff, watchable on the bus.
   * A claimed lot leaves the slot: it is aboard the hull and dies with it (ruling 5 ends the
   * job; nothing is re-posted). A LOAD with no standing lot is announced as an empty run
   * instead of departing with ghost freight. A post over an unclaimed lot replaces it openly
   * (lotReplaced), never silently. Advisory only: the kernel flow never waits on the ledger.
   */
  _noteHandoffIntent(intent) {
    if (!intent || typeof intent !== 'object') return;
    const entry = intent.jobId != null ? this._byId()[intent.jobId] : null;
    const sectorId = entry && entry.sectorId;
    if (!sectorId) return;
    // The relief crew borrows the one-shot transport itinerary for patients, not ore custody.
    if (entry.job?.payload?.pallasWorkShift === 'pallas:sker-run:v1') return;
    if (entry.job?.payload?.choirRelief === true) return;
    const seamEntity = this.state.entities?.get(entry.entityId);
    if (entry.job?.payload?.prospectorField) {
      const target = this._prospectorWorkTarget(entry, seamEntity);
      if (intent.event === 'npcjobs:work' && intent.completed && target && !target.blocked && target.settled) {
        this._recordSurveyorMeasurement({ ...intent, pos: target.pos }, sectorId,
          Number(this.state.simTime) || 0, target.rock);
      }
      return;
    }
    if (pallasSeamRecordRole(this.state, entry)) {
      // This crew cuts loose ore and measures ground; neither operation posts fictitious freight.
      const pos = intent.event === 'npcjobs:work' && pallasSeamMeasurement(this, entry, seamEntity);
      if (pos) this._recordSurveyorMeasurement({ ...intent, pos }, sectorId, Number(this.state.simTime) || 0);
      return;
    }
    const lots = this._lots();
    const now = Number(this.state && this.state.simTime) || 0;
    // SF-078: a surveyor's WORK completion IS the measurement — the mark it stopped at
    // gets read against live field rocks, and whatever the sweep found enters the ledger.
    if (intent.event === 'npcjobs:work' && intent.kind === NPC_JOB_KIND.SURVEYOR) {
      this._recordSurveyorMeasurement(intent, sectorId, now);
      return;
    }
    if (intent.event === 'npcjobs:unload' && intent.kind === NPC_JOB_KIND.MINER) {
      const loop = entry && entry.job ? entry.job.loopCount | 0 : 0;
      const aborted = entry.job?.payload?.heliosUnworkedReturn;
      // A lost-face trip returns empty. Keep this loop identity through Save/Continue
      // and duplicate unload intents; a later genuine work cycle has a different loop.
      if (sectorId === HELIOS_STARTER_SECTOR_ID && aborted?.version === 1
        && aborted.jobId === entry.job.id && aborted.loop === loop) return;
      const posted = { lotId: `lot:${intent.jobId}:l${loop}`, kind: 'ore', postedBy: intent.jobId, postedAt: now, sectorId };
      const at = this._handoffPos(entry, intent);
      if (at) posted.pos = at;
      const replaced = lots[sectorId] && lots[sectorId].lotId !== posted.lotId ? lots[sectorId] : null;
      lots[sectorId] = posted;
      if (this.bus && typeof this.bus.emit === 'function') {
        if (replaced) {
          this.bus.emit('npcjobs:lotReplaced', { oldLotId: replaced.lotId, lotId: posted.lotId, sectorId, postedBy: posted.postedBy, simTime: now });
        }
        this.bus.emit('npcjobs:lotPosted', { lotId: posted.lotId, sectorId, postedBy: posted.postedBy, simTime: now });
      }
      return;
    }
    // Claim relay convoys run a hauler job but carry claim freight, not miner lots — their LOAD
    // phase must never consume (or be billed as claiming) the standing handoff lot.
    if (intent.event === 'npcjobs:load' && intent.kind === NPC_JOB_KIND.HAULER
      && !(intent.payload && intent.payload.claimConvoy)) {
      const standing = lots[sectorId] || null;
      // The lot sits where the miner set it down; a load somewhere else in the sector is not a
      // handoff. It stays on the shelf for a hull that actually comes alongside.
      if (standing && standing.lotId && !this._withinLotHandoff(standing, entry, intent)) {
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('npcjobs:loadEmpty', { haulerJobId: intent.jobId, sectorId, simTime: now, lotId: standing.lotId, reason: 'not_alongside' });
        }
        return;
      }
      if (standing && standing.lotId) {
        lots[sectorId] = null;
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('npcjobs:lotClaimed', {
            lotId: standing.lotId, sectorId, haulerJobId: intent.jobId,
            sourceJobId: standing.postedBy, simTime: now,
          });
        }
      } else {
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('npcjobs:loadEmpty', { haulerJobId: intent.jobId, sectorId, simTime: now });
        }
        this._publishShortRunNews(intent, entry, sectorId, now);
      }
    }
  },

  // Where a handoff physically happens: the live hull when this job's body is in the sector,
  // otherwise the waypoint the kernel completed the phase at (virtual jobs keep the same rule).
  _handoffPos(entry, intent) {
    const entity = entry && entry.entityId != null && this.state.entities && this.state.entities.get
      ? this.state.entities.get(entry.entityId) : null;
    const live = entity && entity.alive !== false && entity.pos
      && (!entry.worldRecordId || !entity.data || entity.data.worldRecordId === entry.worldRecordId);
    const pos = live ? entity.pos : intent && intent.pos;
    return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? { x: pos.x, z: pos.z } : null;
  },
  _withinLotHandoff(lot, entry, intent) {
    if (!lot.pos) return true;
    const at = this._handoffPos(entry, intent);
    if (!at) return false;
    return Math.hypot(at.x - lot.pos.x, at.z - lot.pos.z) <= LOT_HANDOFF_RANGE;
  },

  /**
   * SF-078: write a surveyor's completed measurement stop into the sector's bounded mark
   * ledger. The stop's position is the completed waypoint (`intent.pos`); whatever field
   * rocks sit inside its sweep radius are measured — position and live depletion, latest
   * reading per field wins, empty ground records nothing. Advisory like the lot ledger:
   * a ledger failure must not corrupt the record the kernel just wrote.
   */
  _rebindProspectorSource(entry) {
    const data = entry.job?.payload?.prospectorField;
    const record = this.state.world?.resourceBodies?.byId?.[data?.sourceRecordId];
    // A missing/retired, terminal, or different resource record is not the booked seam.
    if (!record || record.outcome !== 'active' || record.recordId !== data.sourceRecordId
        || record.sectorId !== data.sectorId || record.fieldId !== data.fieldId
        || record.slotId !== data.sourceSlotId || record.identityKey !== data.sourceIdentityKey
        || (record.sourceSeed ?? null) !== (data.sourceSeed ?? null)) return { lost: true };
    let candidate = null, matches = 0;
    forEachFieldRock(this.state, rock => {
      const d = rock?.data;
      if (d?.resourceBodyId !== record.recordId) return;
      matches++;
      const slot = d.activityObjectSlotId || d.asteroidSlotId || d.slotId;
      if (rock.alive !== false && d.fieldId === record.fieldId && String(slot) === record.slotId
          && (rock.homeSectorId || d.homeSectorId || d.sectorId) === record.sectorId
          && (d.sourceSeed ?? d.seed ?? null) === (record.sourceSeed ?? null)) candidate = rock;
    });
    // The world may still be materializing the exact source. Neither absence nor an ambiguous
    // duplicate authorizes substitution, a fresh observation, or a completion.
    if (matches === 1 && !candidate) return { lost: true };
    if (matches !== 1) return { blocked: true };
    const rock = promoteAsteroidFieldRock(this.state, candidate.id, this.helpers, 'npc-prospect');
    if (!rock || rock.alive === false || rock.data?.resourceBodyId !== record.recordId
        || this.state.entities?.get(rock.id) !== rock || rock.occupantGeneration == null) return { blocked: true };
    data.targetId = rock.id;
    data.generation = rock.occupantGeneration;
    entry._prospectorTarget = { entity: rock, data: rock.data, generation: rock.occupantGeneration };
    entry._prospectorNeedsRebind = false;
    return { rebound: true };
  },

  _prospectorWorkTarget(entry, entity) {
    const data = entry?.job?.payload?.prospectorField;
    if (!data || !entity || entry.control || entry.towAssist || entry.job.kind !== NPC_JOB_KIND.SURVEYOR
        || entry.job.phase === NPC_JOB_PHASE.FLEE || entry.sectorId !== this.state.world?.currentSectorId
        || data.sectorId !== entry.sectorId || this._byId()[entry.job.id] !== entry
        || entry.entityId !== entity.id || this.state.entities?.get(entity.id) !== entity
        || entity.data?.jobId !== entry.job.id || entity.data?.worldRecordId !== entry.worldRecordId
        || entity.data?.trafficRole !== 'prospector' || entity.alive === false) return { blocked: true };
    const record = this.state.world?.resourceBodies?.byId?.[data.sourceRecordId];
    if (!record || record.outcome !== 'active' || record.recordId !== data.sourceRecordId
        || record.sectorId !== data.sectorId || record.fieldId !== data.fieldId
        || record.slotId !== data.sourceSlotId || record.identityKey !== data.sourceIdentityKey
        || (record.sourceSeed ?? null) !== (data.sourceSeed ?? null)) return { blocked: true, lost: true };
    if (entry._prospectorNeedsRebind) {
      const result = this._rebindProspectorSource(entry);
      if (!result.rebound) return { blocked: true, lost: result.lost === true };
    }
    const binding = entry._prospectorTarget, rock = binding?.entity;
    if (!rock || binding.lost || this.state.entities?.get(data.targetId) !== rock || rock.data !== binding.data
        || rock.occupantGeneration !== binding.generation || binding.generation !== data.generation
        || rock.alive === false || rock.type !== 'asteroid' || rock.data?.fieldId !== data.fieldId
        || rock.data?.resourceBodyId !== data.sourceRecordId
        || rock.data?.siteAnchored || rock.data?.opticStructureId || rock.data?.respawnAt != null
        || (rock.homeSectorId && rock.homeSectorId !== entry.sectorId)
        || (rock.data?.sectorId && rock.data.sectorId !== entry.sectorId)) {
      if (binding) binding.lost = true;
      return { blocked: true, lost: true };
    }
    const workPose = prospectPose(this, entity), rockPose = prospectPose(this, rock);
    if (!workPose || !rockPose) return { blocked: true };
    const dx = rockPose.pos.x - workPose.pos.x, dz = rockPose.pos.z - workPose.pos.z;
    const distance = Math.hypot(dx, dz), minDistance = (rock.radius || 0) + (entity.radius || 0);
    const reach = minDistance + 80;
    const aim = Math.atan2(dz, dx);
    const aligned = Math.cos(aim - workPose.rot) >= Math.cos(Math.PI / 9);
    const slow = Math.hypot(workPose.vel.x - rockPose.vel.x, workPose.vel.z - rockPose.vel.z) <= 8;
    return { pos: rockPose.pos, vel: rockPose.vel, workPose, reach, rock,
      settled: distance >= minDistance && distance <= reach && aligned && slow };
  },

  _recordSurveyorMeasurement(intent, sectorId, now, exactRock = null) {
    const pos = intent && intent.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    // Nearest live rock per field inside the sweep — one mark per field, not per rock.
    const nearestByField = new Map();
    const consider = (asteroid) => {
      if (!asteroid || asteroid.alive === false || !asteroid.pos) return;
      const data = asteroid.data || {};
      if (data.siteAnchored || data.respawnAt != null) return;
      const fieldId = cleanFieldId(data.fieldId);
      if (!fieldId) return;
      const dx = asteroid.pos.x - pos.x;
      const dz = asteroid.pos.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > NPC_SURVEY_MARK_RANGE_WU * NPC_SURVEY_MARK_RANGE_WU) return;
      const held = nearestByField.get(fieldId);
      if (held && held.d2 <= d2) return;
      nearestByField.set(fieldId, { asteroid, fieldId, d2 });
    };
    if (exactRock) consider(exactRock);
    else forEachFieldRock(this.state, consider);
    if (!nearestByField.size) return;
    const found = [...nearestByField.values()].sort((a, b) => (a.d2 - b.d2)
      || (a.fieldId < b.fieldId ? -1 : a.fieldId > b.fieldId ? 1 : 0));
    const marks = this._surveyMarks();
    const list = marks[sectorId] || (marks[sectorId] = []);
    const measured = [];
    for (const hit of found.slice(0, NPC_SURVEY_MARK_FIELDS_PER_STOP)) {
      const mark = {
        fieldId: hit.fieldId,
        asteroidId: hit.asteroid.id,
        pos: exactRock ? { x: pos.x, z: pos.z } : { x: hit.asteroid.pos.x, z: hit.asteroid.pos.z },
        depletion: this._fieldDepletionValue(hit.fieldId),
        measuredAt: now,
        jobId: intent.jobId || null,
      };
      const at = list.findIndex((row) => row && row.fieldId === mark.fieldId);
      if (at >= 0) list.splice(at, 1);
      list.push(mark);
      measured.push(mark);
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('npcjobs:surveyMarked', {
          jobId: mark.jobId, sectorId, fieldId: mark.fieldId,
          pos: mark.pos, depletion: mark.depletion, measuredAt: mark.measuredAt,
          waypointId: intent.waypointId || intent.field || null, simTime: now,
        });
      }
    }
    while (list.length > NPC_SURVEY_MARK_LEDGER_MAX) list.shift();
    return measured;
  },

  /** The latest mark for a field still young enough to steer a work choice. */
  _freshSurveyMark(sectorId, fieldId, now) {
    const list = this._surveyMarks()[sectorId];
    if (!Array.isArray(list)) return null;
    for (let i = list.length - 1; i >= 0; i--) {
      const mark = list[i];
      if (!mark || mark.fieldId !== fieldId) continue;
      const age = now - finite(mark.measuredAt, -Infinity);
      return age >= 0 && age <= NPC_SURVEY_MARK_FRESH_S ? mark : null;
    }
    return null;
  },

  // INF: the destination berth of an empty run says the chain broke. The job's dest waypoint
  // carries the durable station identity ('dest:<stationId>' — traffic's job-spec language), the
  // line is picked deterministically from the freight_short family, and the throttle keeps a
  // starved field to one headline per window instead of one per hauler loop.
  _publishShortRunNews(intent, entry, sectorId, now) {
    if (!entry || !entry.job || !Array.isArray(entry.job.route)) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const dest = entry.job.route.find((wp) => wp && typeof wp.id === 'string' && wp.id.startsWith('dest:'));
    if (!dest) return;
    const stationId = dest.id.slice('dest:'.length);
    if (!stationId) return;
    this._shortRunNewsAt = this._shortRunNewsAt || {};
    const last = this._shortRunNewsAt[sectorId];
    if (Number.isFinite(last) && now - last < SHORT_RUN_NEWS_WINDOW_S) return;
    this._shortRunNewsAt[sectorId] = now;
    const seed = (this.state && this.state.meta && this.state.meta.seed) || 1;
    const id = `npcjobs:short:${intent.jobId}:${Math.floor(now)}`;
    this.bus.emit('news:publish', {
      id,
      text: shortRunNewsText(seed, intent.jobId, stationId),
      kind: 'freight_short',
      stationId,
      sectorId,
      sourceRef: id,
    });
  },

  // ── transient exact-Ceres formation authority ───────────────────────────────────────────────
  // This fixed two-slot cache is intentionally outside GameState/save data. It retains object
  // identities (never numeric entity ids) so the steady tick can prove O(1) that both ends of the
  // relationship are still the exact live objects admitted by assign/relink. Any duplicate durable
  // identity makes the slot ambiguous for the rest of that residency.
  _resetCeresEscortAuthority() {
    const rawSeed = this.state && this.state.meta && this.state.meta.seed;
    const seed = (Number.isFinite(rawSeed) ? rawSeed : 1) >>> 0 || 1;
    const makeSlot = (slot, kind) => {
      const worldRecordId = slot
        ? stableRecordId(seed, CERES_ACTIVITY_SECTOR_ID, RECORD_KIND.CONVOY, slot.worldRecordSlotId)
        : null;
      return {
        slotId: slot && slot.id || null,
        worldRecordSlotId: slot && slot.worldRecordSlotId || null,
        kind,
        worldRecordId,
        jobId: worldRecordId ? `job:${worldRecordId}` : null,
        entryRef: null,
        jobRef: null,
        entityRef: null,
        dataRef: null,
        ambiguous: false,
      };
    };
    this._ceresEscortAuthority = {
      seed,
      escort: makeSlot(CERES_ESCORT_SLOT, NPC_JOB_KIND.PATROL),
      ward: makeSlot(CERES_ESCORT_WARD_SLOT, NPC_JOB_KIND.HAULER),
    };
    return this._ceresEscortAuthority;
  },

  _ensureCeresEscortAuthority() {
    const rawSeed = this.state && this.state.meta && this.state.meta.seed;
    const seed = (Number.isFinite(rawSeed) ? rawSeed : 1) >>> 0 || 1;
    const authority = this._ceresEscortAuthority;
    return authority && authority.seed === seed ? authority : this._resetCeresEscortAuthority();
  },

  _ceresFormationSlotForWorldRecordId(worldRecordId) {
    const authority = this._ensureCeresEscortAuthority();
    if (authority.escort.worldRecordId === worldRecordId) return authority.escort;
    if (authority.ward.worldRecordId === worldRecordId) return authority.ward;
    return null;
  },

  // ── transient exact-Ceres real-target authority ─────────────────────────────────────────────
  // Five fixed relationships are admitted. Each retains exact object identities only; nothing in
  // this cache is serialized. Entity scans happen only while binding/rebinding at lifecycle seams,
  // never in the steady `_drive` tick.
  _resetCeresRealTargetAuthority() {
    const rawSeed = this.state && this.state.meta && this.state.meta.seed;
    const seed = (Number.isFinite(rawSeed) ? rawSeed : 1) >>> 0 || 1;
    this._ceresRealTargetAuthority = {
      seed,
      bindings: CERES_REAL_TARGET_SPECS.map((spec) => {
        const candidate = ceresActivityActorDescriptor(spec.actorSlotId);
        const descriptor = candidate
          && candidate.slot.worldRecordSlotId === spec.worldRecordSlotId
          && candidate.slot.jobKind === spec.jobKind
          && candidate.slot.route && candidate.slot.route.id === spec.routeId
          ? candidate
          : null;
        const worldRecordId = descriptor
          ? stableRecordId(seed, CERES_ACTIVITY_SECTOR_ID, spec.recordKind,
              descriptor.slot.worldRecordSlotId)
          : null;
        return {
          spec,
          descriptor,
          worldRecordId,
          jobId: worldRecordId ? `job:${worldRecordId}` : null,
          entryRef: null,
          jobRef: null,
          routeRef: null,
          routeWaypointRefs: null,
          canonicalRoutePositions: null,
          canonicalSpeed: null,
          waypointRef: null,
          actorRef: null,
          actorDataRef: null,
          actorGeneration: null,
          terminalEntryRef: null,
          terminalJobRef: null,
          terminalActorRef: null,
          terminalActorDataRef: null,
          targetRef: null,
          targetDataRef: null,
          targetMatches: 0,
          ambiguous: false,
          actorAmbiguous: false,
          actorAmbiguousRefs: null,
          targetAmbiguous: false,
          targetAmbiguousRefs: null,
        };
      }),
    };
    return this._ceresRealTargetAuthority;
  },

  _ensureCeresRealTargetAuthority() {
    const rawSeed = this.state && this.state.meta && this.state.meta.seed;
    const seed = (Number.isFinite(rawSeed) ? rawSeed : 1) >>> 0 || 1;
    const authority = this._ceresRealTargetAuthority;
    return authority && authority.seed === seed
      ? authority
      : this._resetCeresRealTargetAuthority();
  },

  _ceresRealTargetActorBinding(worldRecordId) {
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.worldRecordId === worldRecordId) return binding;
    }
    return null;
  },

  _ceresRealTargetJobBinding(jobId) {
    if (!jobId) return null;
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.jobId === jobId) return binding;
    }
    return null;
  },

  _hasUniqueCeresRealTargetActor(entity, worldRecordId) {
    if (!this._ceresRealTargetActorBinding(worldRecordId)) return true;
    let count = 0;
    let match = null;
    forEachWorldRecordContender(this.state, worldRecordId, (candidate) => {
      if (count > 1 || this.state.entities?.get(candidate.id) !== candidate) return;
      count++;
      if (count === 1) match = candidate;
    });
    return count === 1 && match === entity && this.state.entities?.get(entity.id) === entity;
  },

  _collectCeresRealTargetActorCandidates(worldRecordId) {
    const candidates = [];
    forEachWorldRecordContender(this.state, worldRecordId, (candidate) => {
      if (this.state.entities?.get(candidate.id) !== candidate) return;
      candidates.push(candidate);
      // Two exact refs are sufficient: only a two-way ambiguity can become unique after one
      // deletion. Larger malicious duplicate sets stay fail-closed until a retained contender is
      // removed and the bounded lifecycle seam re-counts them.
    });
    if (candidates.length > 2) candidates.length = 2;
    return candidates;
  },

  _markCeresRealTargetActorAmbiguous(worldRecordId, candidates = null) {
    const authority = this._ensureCeresRealTargetAuthority();
    const contenderRefs = candidates || this._collectCeresRealTargetActorCandidates(worldRecordId);
    for (const binding of authority.bindings) {
      if (binding.worldRecordId === worldRecordId) {
        // Ambiguity must immediately disable every movement/target cache, but it does not transfer
        // terminal cleanup. Preserve only an identity that was admitted before the collision and
        // still proves the exact current canonical actor without consulting route shape.
        const retainTerminalAuthority = this._hasExactCeresRealTargetTerminalIdentity(
          binding,
          binding.terminalEntryRef,
          binding.terminalActorRef,
        );
        this._clearCeresRealTargetBinding(binding, !retainTerminalAuthority);
        binding.ambiguous = true;
        binding.actorAmbiguous = true;
        // Core's real destruction event is id/type-only and runs after Map deletion. Retain these
        // bounded seam-time objects so even a malformed wrong-type contender can identify the one
        // removal that may resolve ambiguity, without scanning on unrelated projectile deaths.
        binding.actorAmbiguousRefs = contenderRefs;
      }
    }
  },

  _worldRecordAllowsCeresJobActor(worldRecordId, recordKind = RECORD_KIND.CONVOY) {
    const records = this.state.world && this.state.world.records && this.state.world.records.byId;
    const record = records && records[worldRecordId];
    if (!record) return true;
    return record.recordId === worldRecordId
      && record.kind === recordKind
      && record.sectorId === CERES_ACTIVITY_SECTOR_ID
      && record.alive !== false
      && record.outcome !== 'destroyed'
      && record.outcome !== 'defeated';
  },

  _isExactCeresRealTargetActor(binding, entity, requireJobId = false) {
    const slot = binding && binding.descriptor && binding.descriptor.slot;
    if (!binding || !slot || !entity || entity.alive === false || entity.type !== 'ship'
      || !entity.data || this.state.entities?.get(entity.id) !== entity) return false;
    const data = entity.data;
    return data.worldRecordId === binding.worldRecordId
      && slot.id === binding.spec.actorSlotId
      && slot.worldRecordSlotId === binding.spec.worldRecordSlotId
      && slot.jobKind === binding.spec.jobKind
      && slot.route && slot.route.id === binding.spec.routeId
      && data.identityKey === binding.spec.worldRecordSlotId
      && data.activityActorSlotId === slot.id
      && this._hasCeresRealTargetOwnershipProof(binding, data)
      && (!requireJobId || data.jobId === binding.jobId)
      && this._hasExactCeresSectorAuthority(entity)
      && this._worldRecordAllowsCeresJobActor(binding.worldRecordId, binding.spec.recordKind);
  },

  /** Each admitted relationship proves its spawn owner with that owner's own markers, never the
   *  other's. An unknown ownership tag fails closed rather than defaulting to either family. */
  _hasCeresRealTargetOwnershipProof(binding, data) {
    const ownership = binding && binding.spec && binding.spec.ownership;
    if (ownership === CERES_TARGET_OWNERSHIP.TRAFFIC_CAST) {
      return data.ceresActivityCast === true && data.ceresActivityJobOwned === true;
    }
    if (ownership === CERES_TARGET_OWNERSHIP.FACTION_PRESENCE) {
      return data.durable === true
        && data.ceresActivityCast === undefined
        && data.ceresActivityJobOwned === undefined
        && !!data.factionPresence && data.factionPresence.yardTender === true;
    }
    return false;
  },

  _isCanonicalCeresRealTargetRoute(binding, route, speed) {
    const descriptor = binding && binding.descriptor;
    const slot = descriptor && descriptor.slot;
    const pocket = descriptor && descriptor.pocket;
    const marks = slot && slot.route && slot.route.marks;
    if (!binding || !slot || !pocket || !slot.route
      || slot.id !== binding.spec.actorSlotId
      || slot.worldRecordSlotId !== binding.spec.worldRecordSlotId
      || slot.jobKind !== binding.spec.jobKind
      || slot.route.id !== binding.spec.routeId
      || !Number.isFinite(slot.route.durationS) || slot.route.durationS <= 0
      || !Array.isArray(marks) || marks.length !== 2
      || !Array.isArray(route) || route.length !== marks.length) return false;
    let x0 = 0;
    let z0 = 0;
    let x1 = 0;
    let z1 = 0;
    let ownsTuple = false;
    for (let index = 0; index < marks.length; index++) {
      const mark = marks[index];
      const waypoint = route[index];
      if (!mark || !waypoint || waypoint.id !== mark.id || waypoint.label !== mark.id
        || waypoint.targetRef !== mark.targetRef || !waypoint.pos
        || !Number.isFinite(waypoint.pos.x) || !Number.isFinite(waypoint.pos.z)) return false;
      const expected = sectorLocalToGlobalForSector({
        x: pocket.activityAnchor.localPos.x + mark.offset.x,
        z: pocket.activityAnchor.localPos.z + mark.offset.z,
      }, CERES_ACTIVITY_SECTOR_ID);
      if (waypoint.pos.x !== expected.x || waypoint.pos.z !== expected.z) return false;
      if (index === 0) {
        x0 = expected.x;
        z0 = expected.z;
      } else {
        x1 = expected.x;
        z1 = expected.z;
      }
      if (waypoint.id === binding.spec.waypointId
        && waypoint.targetRef === binding.spec.targetRef) ownsTuple = true;
    }
    const canonicalSpeed = Math.hypot(x1 - x0, z1 - z0) / slot.route.durationS;
    return ownsTuple && Number.isFinite(canonicalSpeed) && canonicalSpeed > 0
      && speed === canonicalSpeed;
  },

  _isCanonicalCeresRealTargetSpec(binding, spec) {
    const slot = binding && binding.descriptor && binding.descriptor.slot;
    return !!slot && !!spec
      && spec.kind === binding.spec.jobKind
      && spec.sectorId === CERES_ACTIVITY_SECTOR_ID
      && this._isCanonicalCeresRealTargetRoute(binding, spec.route, spec.speed);
  },

  _hasExactCeresRealTargetEntryIdentity(binding, entry, entity, requireMaterialized = true) {
    const slot = binding && binding.descriptor && binding.descriptor.slot;
    const job = entry && entry.job;
    return !!binding && !!slot && !!entry && !!job && !!entity
      && job.schema === NPC_JOB_SCHEMA && job.id === binding.jobId
      && job.kind === slot.jobKind && job.corrupt !== true
      && (requireMaterialized ? job.materialized === true : job.materialized === false)
      && entry.kind === slot.jobKind && entry.sectorId === CERES_ACTIVITY_SECTOR_ID
      && entry.worldRecordId === binding.worldRecordId
      && (requireMaterialized
        ? (entry.entityId === entity.id && entity.data?.jobId === binding.jobId)
        : (entry.entityId == null && entity.data?.jobId == null))
      && this._byId()[binding.jobId] === entry
      && this._isExactCeresRealTargetActor(binding, entity, requireMaterialized);
  },

  _hasExactCeresRealTargetRetainedActor(binding, entry, entity) {
    return !!binding && !!entry && !!entry.job && !!entity && !!entity.data
      && binding.entryRef === entry
      && binding.jobRef === entry.job
      && binding.actorRef === entity
      && binding.actorDataRef === entity.data
      && this._hasExactCeresRealTargetEntryIdentity(binding, entry, entity, true);
  },

  _hasExactCeresRealTargetRetainedRoute(binding, entry) {
    const descriptor = binding && binding.descriptor;
    const slot = descriptor && descriptor.slot;
    const job = entry && entry.job;
    const marks = slot && slot.route && slot.route.marks;
    const route = job && job.route;
    const routeWaypointRefs = binding && binding.routeWaypointRefs;
    const canonicalRoutePositions = binding && binding.canonicalRoutePositions;
    if (!binding || !slot || !job || !slot.route
      || slot.id !== binding.spec.actorSlotId
      || slot.worldRecordSlotId !== binding.spec.worldRecordSlotId
      || slot.jobKind !== binding.spec.jobKind || slot.route.id !== binding.spec.routeId
      || binding.routeRef !== route || !Array.isArray(route) || route.length !== 2
      || !Array.isArray(marks) || marks.length !== 2
      || !Array.isArray(routeWaypointRefs) || routeWaypointRefs.length !== 2
      || !Array.isArray(canonicalRoutePositions) || canonicalRoutePositions.length !== 2
      || !Number.isInteger(job.routeIndex) || job.routeIndex < 0 || job.routeIndex >= route.length
      || !Number.isFinite(binding.canonicalSpeed) || binding.canonicalSpeed <= 0
      || job.speed !== binding.canonicalSpeed) return false;
    let ownsWaypoint = false;
    for (let index = 0; index < 2; index++) {
      const mark = marks[index];
      const waypoint = route[index];
      const canonicalPos = canonicalRoutePositions[index];
      if (!mark || !waypoint || routeWaypointRefs[index] !== waypoint || !canonicalPos
        || waypoint.id !== mark.id || waypoint.label !== mark.id
        || waypoint.targetRef !== mark.targetRef || !waypoint.pos
        || waypoint.pos.x !== canonicalPos.x || waypoint.pos.z !== canonicalPos.z) return false;
      if (binding.waypointRef === waypoint
        && waypoint.id === binding.spec.waypointId
        && waypoint.targetRef === binding.spec.targetRef) ownsWaypoint = true;
    }
    return ownsWaypoint;
  },

  _hasCeresRealTargetMovementAuthority(binding) {
    return !!binding && !!(binding.entryRef || binding.jobRef || binding.routeRef
      || binding.routeWaypointRefs || binding.canonicalRoutePositions || binding.waypointRef
      || binding.actorRef || binding.actorDataRef || binding.targetRef || binding.targetDataRef);
  },

  _hasRetainedCeresRealTargetMaterializedActor(jobId, entry, entity) {
    if (!jobId || !entry || !entity) return false;
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.jobId !== jobId) continue;
      if (this._hasExactCeresRealTargetTerminalIdentity(binding, entry, entity)
        || this._hasExactCeresRealTargetRetainedActor(binding, entry, entity)) return true;
    }
    return false;
  },

  _hasRetainedCeresRealTargetActorAmbiguity(jobId, entry, entity) {
    if (!jobId || !entry || !entity) return false;
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.jobId !== jobId || binding.actorAmbiguous !== true
        || !Array.isArray(binding.actorAmbiguousRefs)
        || !binding.actorAmbiguousRefs.some((candidate) => candidate === entity)) continue;
      if (this._hasExactCeresRealTargetEntryIdentity(binding, entry, entity, true)) return true;
    }
    return false;
  },

  _isCanonicalCeresRealTargetEntry(binding, entry, entity, requireMaterialized = true) {
    if (!this._hasExactCeresRealTargetEntryIdentity(binding, entry, entity, requireMaterialized)) {
      return false;
    }
    return this._isCanonicalCeresRealTargetRoute(binding, entry.job.route, entry.job.speed);
  },

  _hasCanonicalCeresRealTargetRoute(binding, entry, entity) {
    const descriptor = binding && binding.descriptor;
    const slot = descriptor && descriptor.slot;
    const pocket = descriptor && descriptor.pocket;
    const job = entry && entry.job;
    const marks = slot && slot.route && slot.route.marks;
    const route = job && job.route;
    if (!binding || !entry || !entity || !slot || !pocket || !job
      || !this._isCanonicalCeresRealTargetEntry(binding, entry, entity, true)
      || !slot.route || !Number.isFinite(slot.route.durationS) || slot.route.durationS <= 0
      || !Array.isArray(marks) || marks.length !== 2
      || !Array.isArray(route) || route.length !== marks.length
      || !Number.isInteger(job.routeIndex) || job.routeIndex < 0 || job.routeIndex >= route.length
      ) return false;
    let waypointRef = null;
    const routeWaypointRefs = [];
    const canonicalRoutePositions = [];
    for (let index = 0; index < marks.length; index++) {
      const mark = marks[index];
      const waypoint = route[index];
      if (!mark || !waypoint || waypoint.id !== mark.id || waypoint.label !== mark.id
        || waypoint.targetRef !== mark.targetRef || !waypoint.pos
        || !Number.isFinite(waypoint.pos.x) || !Number.isFinite(waypoint.pos.z)) return false;
      const expected = sectorLocalToGlobalForSector({
        x: pocket.activityAnchor.localPos.x + mark.offset.x,
        z: pocket.activityAnchor.localPos.z + mark.offset.z,
      }, CERES_ACTIVITY_SECTOR_ID);
      if (waypoint.pos.x !== expected.x || waypoint.pos.z !== expected.z) return false;
      routeWaypointRefs.push(waypoint);
      canonicalRoutePositions.push(expected);
      if (waypoint.id === binding.spec.waypointId
        && waypoint.targetRef === binding.spec.targetRef) waypointRef = waypoint;
    }
    const canonicalSpeed = Math.hypot(
      canonicalRoutePositions[1].x - canonicalRoutePositions[0].x,
      canonicalRoutePositions[1].z - canonicalRoutePositions[0].z,
    ) / slot.route.durationS;
    if (!waypointRef || !Number.isFinite(canonicalSpeed) || canonicalSpeed <= 0
      || job.speed !== canonicalSpeed) return false;
    binding.entryRef = entry;
    binding.jobRef = job;
    binding.routeRef = route;
    binding.routeWaypointRefs = routeWaypointRefs;
    binding.canonicalRoutePositions = canonicalRoutePositions;
    binding.canonicalSpeed = canonicalSpeed;
    binding.waypointRef = waypointRef;
    binding.actorRef = entity;
    binding.actorDataRef = entity.data;
    binding.actorGeneration = entity.occupantGeneration;
    return true;
  },

  _isCeresRealTargetCandidate(binding, entity) {
    if (!binding || !entity || entity.alive === false || entity.type !== binding.spec.entityType
      || !entity.data || !entity.pos
      || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)
      || this.state.entities?.get(entity.id) !== entity
      || entity.data[binding.spec.identityField] !== binding.spec.identityValue
      || !this._hasExactCeresSectorAuthority(entity)) return false;
    return true;
  },

  _refreshCeresRealTargetsForEntry(entry, entity) {
    const authority = this._ensureCeresRealTargetAuthority();
    let actorBinding = null;
    for (const binding of authority.bindings) {
      if (this._byId()[binding.jobId] === entry) {
        actorBinding = binding;
        break;
      }
    }
    if (!actorBinding) return false;
    const uniqueActor = this._hasUniqueCeresRealTargetActor(entity, actorBinding.worldRecordId);
    const actorContenderRefs = !uniqueActor
      ? this._collectCeresRealTargetActorCandidates(actorBinding.worldRecordId)
      : null;
    let ownsBinding = false;
    for (const binding of authority.bindings) {
      if (binding.jobId !== actorBinding.jobId) continue;
      const retainTerminalAuthority = this._hasExactCeresRealTargetTerminalIdentity(
        binding,
        binding.terminalEntryRef,
        binding.terminalActorRef,
      );
      this._clearCeresRealTargetBinding(binding, !retainTerminalAuthority);
      if (!uniqueActor) {
        binding.ambiguous = true;
        binding.actorAmbiguous = true;
        binding.actorAmbiguousRefs = actorContenderRefs;
        continue;
      }
      if (this._hasExactCeresRealTargetEntryIdentity(binding, entry, entity, true)) {
        // Terminal cleanup authority is route-free and identity-only. A malformed route must disable
        // movement without making the exact actor keep a stale marker, while semantic reclassification
        // of that same object/data pair must still fail closed at release.
        binding.terminalEntryRef = entry;
        binding.terminalJobRef = entry.job;
        binding.terminalActorRef = entity;
        binding.terminalActorDataRef = entity.data;
      } else {
        binding.terminalEntryRef = null;
        binding.terminalJobRef = null;
        binding.terminalActorRef = null;
        binding.terminalActorDataRef = null;
      }
      if (this._hasCanonicalCeresRealTargetRoute(binding, entry, entity)) ownsBinding = true;
    }
    if (!ownsBinding || this.state.world?.currentSectorId !== CERES_ACTIVITY_SECTOR_ID) return false;
    forEachCeresRealTargetBody(this.state, (candidate) => {
      for (const binding of authority.bindings) {
        if (binding.entryRef !== entry || !this._isCeresRealTargetCandidate(binding, candidate)) continue;
        binding.targetMatches++;
        if (binding.targetMatches === 1) {
          binding.targetRef = candidate;
          binding.targetDataRef = candidate.data;
        } else {
          if (!Array.isArray(binding.targetAmbiguousRefs)) {
            binding.targetAmbiguousRefs = binding.targetRef ? [binding.targetRef] : [];
          }
          binding.targetAmbiguousRefs.push(candidate);
          binding.targetRef = null;
          binding.targetDataRef = null;
          binding.ambiguous = true;
          binding.targetAmbiguous = true;
        }
      }
    });
    return true;
  },

  _clearCeresRealTargetTerminalAuthorityForJob(jobId) {
    if (!jobId) return;
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.jobId !== jobId) continue;
      binding.terminalEntryRef = null;
      binding.terminalJobRef = null;
      binding.terminalActorRef = null;
      binding.terminalActorDataRef = null;
    }
  },

  _hasExactCeresRealTargetTerminalIdentity(binding, entry, entity) {
    return !!binding && !!entry && !!entry.job && !!entity && !!entity.data
      && binding.terminalEntryRef === entry
      && binding.terminalJobRef === entry.job
      && binding.terminalActorRef === entity
      && binding.terminalActorDataRef === entity.data
      && this._byId()[binding.jobId] === entry
      && entry.job.id === binding.jobId
      && this._hasExactCeresRealTargetEntryIdentity(binding, entry, entity, true);
  },

  _invalidateCeresRealTargetTerminalAuthorityIfReplaced(binding, entry, entity) {
    if (!binding || !entry || this._byId()[binding.jobId] !== entry) return;
    const authority = this._ensureCeresRealTargetAuthority();
    let retained = false;
    let exact = false;
    for (const candidate of authority.bindings) {
      if (candidate.jobId !== binding.jobId) continue;
      if (candidate.terminalEntryRef || candidate.terminalJobRef
        || candidate.terminalActorRef || candidate.terminalActorDataRef) retained = true;
      if (this._hasExactCeresRealTargetTerminalIdentity(candidate, entry, entity)) exact = true;
    }
    if (retained && !exact) this._clearCeresRealTargetTerminalAuthorityForJob(binding.jobId);
  },

  _clearCeresRealTargetBinding(binding, clearTerminalAuthority = false) {
    if (!binding) return;
    binding.entryRef = null;
    binding.jobRef = null;
    binding.routeRef = null;
    binding.routeWaypointRefs = null;
    binding.canonicalRoutePositions = null;
    binding.canonicalSpeed = null;
    binding.waypointRef = null;
    binding.actorRef = null;
    binding.actorDataRef = null;
    binding.actorGeneration = null;
    if (clearTerminalAuthority) {
      binding.terminalEntryRef = null;
      binding.terminalJobRef = null;
      binding.terminalActorRef = null;
      binding.terminalActorDataRef = null;
    }
    binding.targetRef = null;
    binding.targetDataRef = null;
    binding.targetMatches = 0;
    binding.ambiguous = false;
    binding.actorAmbiguous = false;
    binding.actorAmbiguousRefs = null;
    binding.targetAmbiguous = false;
    binding.targetAmbiguousRefs = null;
  },

  _clearCeresRealTargetsForJob(jobId, clearTerminalAuthority = false) {
    if (!jobId) return;
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.jobId !== jobId) continue;
      this._clearCeresRealTargetBinding(binding, clearTerminalAuthority);
    }
  },

  _clearCeresRealTargetsForEntry(entry, clearTerminalAuthority = false) {
    const authority = this._ensureCeresRealTargetAuthority();
    const entryJobId = entry && entry.job && entry.job.id;
    const exactCurrentEntry = !!entryJobId && this._byId()[entryJobId] === entry;
    for (const binding of authority.bindings) {
      if (binding.entryRef !== entry
        && !(exactCurrentEntry && binding.jobId === entryJobId
          && binding.worldRecordId === entry.worldRecordId)) continue;
      this._clearCeresRealTargetBinding(binding, clearTerminalAuthority);
    }
  },

  _hasRetainedCeresRealTargetReleaseActor(jobId, entry, entity) {
    if (!jobId || !entry || !entry.job || !entity || !entity.data) return false;
    const authority = this._ensureCeresRealTargetAuthority();
    for (const binding of authority.bindings) {
      if (binding.jobId !== jobId) continue;
      if (this._hasExactCeresRealTargetTerminalIdentity(binding, entry, entity)) return true;
    }
    return false;
  },

  _onCeresRealTargetSpawn(payload) {
    const entity = payload && payload.entity;
    if (!entity || this.state.world?.currentSectorId !== CERES_ACTIVITY_SECTOR_ID) return;
    const authority = this._ensureCeresRealTargetAuthority();
    const actorWorldRecordId = entity.data && entity.data.worldRecordId;
    const actorBinding = actorWorldRecordId
      ? this._ceresRealTargetActorBinding(actorWorldRecordId)
      : null;
    if (actorBinding && entity.alive !== false && this.state.entities?.get(entity.id) === entity
      && !this._hasUniqueCeresRealTargetActor(entity, actorWorldRecordId)) {
      // Establish ambiguity before exact actor/type/cast predicates. A malformed duplicate is still
      // a collision in the seed-derived durable identity and must invalidate the retained actor now,
      // even if no producer will ever call assign for that object.
      this._markCeresRealTargetActorAmbiguous(actorWorldRecordId);
      return;
    }
    for (const binding of authority.bindings) {
      if (!binding.entryRef || !this._isCeresRealTargetCandidate(binding, entity)) continue;
      // A spawn can arrive after a prior target was replaced or invalidated. Re-scan this one
      // fixed job at the lifecycle seam so an older surviving match cannot be hidden by the new
      // payload. Steady drive still consumes only the resulting exact object references.
      this._refreshCeresRealTargetsForEntry(binding.entryRef, binding.actorRef);
      return;
    }
  },

  _onCeresRealTargetGone(payload) {
    const id = payload && (payload.id != null ? payload.id : payload.entityId);
    const explicitEntity = payload && payload.entity;
    const mappedEntity = id != null && this.state.entities ? this.state.entities.get(id) : null;
    const authority = this._ensureCeresRealTargetAuthority();
    if (id != null) {
      // Core recycles the numeric id before flushing its destruction event. An earlier listener may
      // therefore spawn a different object at the same id. Compare the retained object identity to
      // the CURRENT map occupant first; never let the replacement hide the actual contender/target
      // loss, and never let its later death masquerade as a second loss of the retained object.
      let refreshedEntry = null;
      let refreshedJobId = null;
      for (const binding of authority.bindings) {
        const removedActorContender = binding.actorAmbiguous === true
          && Array.isArray(binding.actorAmbiguousRefs)
          && binding.actorAmbiguousRefs.some((candidate) => (
            candidate && candidate.id === id && mappedEntity !== candidate
          ));
        const removedTarget = binding.targetRef && binding.targetRef.id === id
          && mappedEntity !== binding.targetRef;
        const removedTargetContender = binding.targetAmbiguous === true
          && Array.isArray(binding.targetAmbiguousRefs)
          && binding.targetAmbiguousRefs.some((candidate) => (
            candidate && candidate.id === id && mappedEntity !== candidate
          ));
        if ((!removedActorContender && !removedTarget && !removedTargetContender)
          || binding.jobId === refreshedJobId) continue;
        let entry = binding.entryRef;
        let actor = binding.actorRef;
        if (!entry || !actor) {
          entry = this._byId()[binding.jobId];
          actor = entry && entry.entityId != null && this.state.entities
            ? this.state.entities.get(entry.entityId)
            : null;
          if (!this._hasExactCeresRealTargetEntryIdentity(binding, entry, actor, true)) continue;
        }
        if (!entry || !actor) continue;
        refreshedEntry = entry;
        refreshedJobId = binding.jobId;
        this._refreshCeresRealTargetsForEntry(entry, actor);
      }
      if (refreshedEntry) return;
    }
    const entity = explicitEntity || mappedEntity;
    // An id-only notification whose id currently belongs to a live replacement cannot describe that
    // replacement. Retained-identity loss was handled above; ignore everything else fail-closed.
    if (!explicitEntity && entity && entity.alive !== false) return;
    if (!entity) {
      // Core deletes the object before flushing its id/type-only destruction payload. Direct retained
      // ids identify the common actor/target case without a scan. An ambiguity has no retained target
      // id, so only a destruction matching the seam-retained contender identities may justify the
      // fixed bounded re-scan. Projectile and other unrelated deaths remain O(1) over these bindings.
      const type = payload && payload.type;
      let refreshedEntry = null;
      for (const binding of authority.bindings) {
        const actorAmbiguityMayResolve = binding.actorAmbiguous === true && id != null
          && Array.isArray(binding.actorAmbiguousRefs)
          && binding.actorAmbiguousRefs.some((candidate) => candidate && candidate.id === id);
        let entry = binding.entryRef;
        let actor = binding.actorRef;
        if ((!entry || !actor) && actorAmbiguityMayResolve) {
          // Actor ambiguity intentionally clears retained authority. Re-acquire only the exact
          // kernel-owned wrapper/hull pair; the subsequent refresh still proves uniqueness before
          // restoring authority.
          entry = this._byId()[binding.jobId];
          actor = entry && entry.entityId != null && this.state.entities
            ? this.state.entities.get(entry.entityId)
            : null;
          if (!this._hasExactCeresRealTargetEntryIdentity(binding, entry, actor, true)) continue;
        }
        if (!entry || !actor || entry === refreshedEntry) continue;
        const actorIdMatch = id != null && actor.id === id;
        const targetIdMatch = id != null && binding.targetRef && binding.targetRef.id === id;
        const targetAmbiguityMayResolve = binding.targetAmbiguous === true
          && id != null && type === binding.spec.entityType
          && Array.isArray(binding.targetAmbiguousRefs)
          && binding.targetAmbiguousRefs.some((candidate) => candidate && candidate.id === id);
        if (!actorIdMatch && !targetIdMatch
          && !actorAmbiguityMayResolve && !targetAmbiguityMayResolve) continue;
        refreshedEntry = entry;
        this._refreshCeresRealTargetsForEntry(entry, actor);
      }
      return;
    }
    const actorWorldRecordId = entity && entity.data && entity.data.worldRecordId;
    const actorBinding = actorWorldRecordId
      ? this._ceresRealTargetActorBinding(actorWorldRecordId)
      : null;
    if (actorBinding) {
      const entry = this._byId()[actorBinding.jobId];
      const actor = entry && entry.entityId != null && this.state.entities
        ? this.state.entities.get(entry.entityId)
        : null;
      if (entry && actor) this._refreshCeresRealTargetsForEntry(entry, actor);
    }
    for (const binding of authority.bindings) {
      const target = binding.targetRef;
      const identityMatch = entity && entity.type === binding.spec.entityType && entity.data
        && entity.data[binding.spec.identityField] === binding.spec.identityValue;
      const retainedMatch = target
        && ((entity && target === entity) || (!entity && target.id === id));
      if (!identityMatch && !retainedMatch) continue;
      const entry = binding.entryRef;
      const actor = binding.actorRef;
      if (retainedMatch) {
        binding.targetRef = null;
        binding.targetDataRef = null;
        binding.targetMatches = 0;
        binding.ambiguous = false;
        binding.targetAmbiguous = false;
        binding.targetAmbiguousRefs = null;
      }
      if (entry && actor) this._refreshCeresRealTargetsForEntry(entry, actor);
      return;
    }
  },

  _bindCeresFormationSlot(slot, entry, entity) {
    if (!slot) return;
    if (entry) {
      slot.entryRef = entry;
      slot.jobRef = entry.job || null;
    }
    if (entity) {
      slot.entityRef = entity;
      slot.dataRef = entity.data || null;
    }
  },

  _clearCeresFormationEntry(slot, entry) {
    if (!slot || (entry && slot.entryRef && slot.entryRef !== entry)) return;
    slot.entryRef = null;
    slot.jobRef = null;
  },

  _hasExactCeresSectorAuthority(entity) {
    if (!entity || !entity.data) return false;
    const data = entity.data;
    let present = false;
    if (entity.homeSectorId != null) {
      present = true;
      if (entity.homeSectorId !== CERES_ACTIVITY_SECTOR_ID) return false;
    }
    if (data.homeSectorId != null) {
      present = true;
      if (data.homeSectorId !== CERES_ACTIVITY_SECTOR_ID) return false;
    }
    if (data.sectorId != null) {
      present = true;
      if (data.sectorId !== CERES_ACTIVITY_SECTOR_ID) return false;
    }
    return present;
  },

  _isExactCeresFormationActor(entity, slot, requireJobId = false) {
    if (!entity || !slot || entity.alive === false || entity.type !== 'ship'
      || !entity.data || this.state.entities?.get(entity.id) !== entity) return false;
    const data = entity.data;
    return data.worldRecordId === slot.worldRecordId
      && data.activityActorSlotId === slot.slotId
      && data.ceresActivityCast === true
      && data.ceresActivityJobOwned === true
      && (!requireJobId || data.jobId === slot.jobId)
      && this._hasExactCeresSectorAuthority(entity);
  },

  _ensureGoneIndex() {
    const byId = this._byId();
    if (this._goneIndex?.byId === byId && this._goneIndexDirty !== true) return this._goneIndex;
    const byEntity = new Map();
    const byTowTarget = new Map();
    const assists = [];
    for (const jobId of this._jobIdList(byId)) {
      const entry = byId[jobId];
      if (!entry) continue;
      if (entry.entityId != null && !byEntity.has(entry.entityId)) byEntity.set(entry.entityId, { jobId, entry });
      if (entry.towAssist) assists.push(jobId);
      if (entry.towTargetId != null) {
        let bucket = byTowTarget.get(entry.towTargetId);
        if (!bucket) { bucket = []; byTowTarget.set(entry.towTargetId, bucket); }
        bucket.push({ jobId, entry });
      }
    }
    this._goneIndex = { byId, byEntity, byTowTarget, assists };
    this._goneIndexDirty = false;
    return this._goneIndex;
  },

  _jobLinkForEntity(entityId) {
    if (entityId == null) return null;
    let index = this._ensureGoneIndex();
    let rec = index.byEntity.get(entityId);
    if (rec && this._byId()[rec.jobId] !== rec.entry) {
      // A byId slot was swapped without a link site (wrapper replacement, ad-hoc restore) —
      // other rows can be just as stale; rebuild rather than trust a healed slot.
      this._goneIndexDirty = true;
      index = this._ensureGoneIndex();
      rec = index.byEntity.get(entityId);
    }
    return rec && rec.entry.entityId === entityId ? rec : null;
  },

  _entryForEntity(entityId) {
    return this._jobLinkForEntity(entityId)?.entry ?? null;
  },

  newGame() {
    clearLanternWardControls(this);
    this.state.npcJobs = { byId: {}, siteCouriers: {}, lots: {}, revision: 0 };
    restoreLanternWard(this, null);
    this._invalidateJobIds();
    this._pendingMinerFieldRetargets = new Map();
    this._heaveToLease = null;
    this._fieldRetargetScanAccum = 0;
    this._shortRunNewsAt = {};
    this._resetCeresEscortAuthority();
    this._resetCeresRealTargetAuthority();
    this._threatQueries?.reset();
    this._lastThreatQueryTick = null;
    this._threatQueryDirty = true;
    this._heliosStarterMinerRecordId = null;
    this._heliosStarterRockId = null;
    this._yardDispatch = null;
    this._yardPending = false;
    this._retireOncallHulls();
    this._yardLastDispatchT = -Infinity;
    this._yardLastRefuseT = -Infinity;
    this._crewResponse = null;
    this._crewLastT = -Infinity;
    this._crewScanNextT = 0;
    this._livedScanAt = null;
  },

  /**
   * PQ-145.01: a site courier is a one-shot haul identity. Credits stay on asteroidSites via
   * cargoCustody — this bag is how the job runtime names the flight so it cannot pay twice later.
   */
  noteSiteCourier(spec) {
    if (!spec || typeof spec.worldRecordId !== 'string' || !spec.worldRecordId) return null;
    if (!this.state.npcJobs) this.state.npcJobs = { byId: {}, siteCouriers: {}, revision: 0 };
    if (!this.state.npcJobs.siteCouriers || typeof this.state.npcJobs.siteCouriers !== 'object'
      || Array.isArray(this.state.npcJobs.siteCouriers)) {
      this.state.npcJobs.siteCouriers = {};
    }
    const prior = this.state.npcJobs.siteCouriers[spec.worldRecordId];
    if (prior) return prior;
    const rec = {
      worldRecordId: spec.worldRecordId,
      siteId: spec.siteId || null,
      intentId: spec.intentId || null,
      sectorId: spec.sectorId || null,
      destinationId: spec.destinationId || null,
      cargo: spec.cargo && typeof spec.cargo === 'object' ? { ...spec.cargo } : {},
      launchT: Number(spec.launchT) || 0,
      arriveT: Number(spec.arriveT) || 0,
    };
    this.state.npcJobs.siteCouriers[spec.worldRecordId] = rec;
    return rec;
  },

  // ── producer seam: create + link a job for a freshly spawned civilian hull ───────────────────
  /**
   * Assign a job to `entity` from a producer spec { kind, route, payload?, ...planning }. Returns the
   * jobId, or null if the spec/entity cannot carry a durable job. Idempotent per worldRecordId: a hull
   * that already owns a live job keeps it (re-adoption after rematerialize routes through _onSectorEnter,
   * not here).
   */
  assign(entity, spec) {
    if (!entity || !entity.data || !spec) return null;
    const worldRecordId = entity.data.worldRecordId;
    if (!worldRecordId) return null; // no stable identity → cannot survive exit/reentry → not our job
    const jobId = 'job:' + worldRecordId;
    const byId = this._byId();
    const formationSlot = this._ceresFormationSlotForWorldRecordId(worldRecordId);
    const realTargetActor = this._ceresRealTargetActorBinding(worldRecordId);
    if (realTargetActor) {
      // Any live same-record contender makes the retained actor authority ambiguous, even when the
      // contender is itself malformed and will fail the exact actor/spec predicates below. Validate
      // uniqueness first so a bad duplicate cannot leave the previously bound hull authoritative.
      if (entity.alive === false || this.state.entities?.get(entity.id) !== entity) return null;
      if (!this._hasUniqueCeresRealTargetActor(entity, worldRecordId)) {
        this._markCeresRealTargetActorAmbiguous(worldRecordId);
        return null;
      }
      if (!this._isExactCeresRealTargetActor(realTargetActor, entity, false)
        || !this._isCanonicalCeresRealTargetSpec(realTargetActor, spec)) return null;
    }
    if (formationSlot) {
      if (!this._isExactCeresFormationActor(entity, formationSlot)
        || spec.kind !== formationSlot.kind) {
        formationSlot.ambiguous = true;
        return null;
      }
      const existing = byId[jobId];
      if (existing) {
        // A virtual job will be rebound by the existing rematerialization scan. Preserve that path;
        // a materialized same-id job, however, must still name this exact entity/data object.
        if (existing.entityId == null) {
          entity.data.jobId = jobId;
          pinWorldRecordForJob(this, entity);
          return jobId;
        }
        const existingEntity = this.state.entities && this.state.entities.get(existing.entityId);
        if (existingEntity !== entity
          || (formationSlot.entryRef && formationSlot.entryRef !== existing)
          || (formationSlot.jobRef && formationSlot.jobRef !== existing.job)
          || (formationSlot.entityRef && formationSlot.entityRef !== entity)
          || (formationSlot.dataRef && formationSlot.dataRef !== entity.data)) {
          formationSlot.ambiguous = true;
          return null;
        }
        this._bindCeresFormationSlot(formationSlot, existing, entity);
        entity.data.jobId = jobId;
        pinWorldRecordForJob(this, entity);
        return jobId;
      }
      if ((formationSlot.entityRef && formationSlot.entityRef !== entity)
        || (formationSlot.dataRef && formationSlot.dataRef !== entity.data)) {
        formationSlot.ambiguous = true;
        return null;
      }
    } else if (byId[jobId]) {
      const existing = byId[jobId];
      const existingEntity = existing.entityId != null && this.state.entities
        ? this.state.entities.get(existing.entityId)
        : null;
      if (realTargetActor) {
        this._invalidateCeresRealTargetTerminalAuthorityIfReplaced(
          realTargetActor,
          existing,
          entity,
        );
        if (existing.entityId == null) {
          if (!this._isCanonicalCeresRealTargetEntry(realTargetActor, existing, entity, false)) return null;
          return this._tryRelink(existing, finite(this.state.simTime, 0)) ? jobId : null;
        }
        if (existingEntity !== entity
          || !this._isCanonicalCeresRealTargetEntry(realTargetActor, existing, entity, true)) return null;
        const authority = this._ensureCeresRealTargetAuthority();
        for (const binding of authority.bindings) {
          if (binding.jobId !== jobId) continue;
          // A fully cleared cache may be re-admitted by this bounded producer seam. Any retained
          // object identity, however, is authoritative and must match exactly; scalar-equal wrapper
          // restoration cannot launder a replacement into the cache.
          if ((binding.entryRef && binding.entryRef !== existing)
            || (binding.jobRef && binding.jobRef !== existing.job)
            || (binding.actorRef && binding.actorRef !== entity)
            || (binding.actorDataRef && binding.actorDataRef !== entity.data)
            || (binding.routeRef && binding.routeRef !== existing.job.route)
            || (binding.terminalEntryRef && binding.terminalEntryRef !== existing)
            || (binding.terminalJobRef && binding.terminalJobRef !== existing.job)
            || (binding.terminalActorRef && binding.terminalActorRef !== entity)
            || (binding.terminalActorDataRef && binding.terminalActorDataRef !== entity.data)) return null;
        }
        this._refreshCeresRealTargetsForEntry(existing, entity);
        return jobId;
      }
      entity.data.jobId = jobId;
      pinWorldRecordForJob(this, entity);
      return jobId; // unchanged ordinary idempotent assignment
    }

    let job;
    try {
      job = createJob({ ...spec, id: jobId }, (this.state.meta && this.state.meta.seed) || 0);
    } catch {
      return null; // an invalid route/kind is not fatal — the hull just keeps its ambient stepper
    }
    const sectorId = spec.sectorId
      || entity.data.sectorId || entity.homeSectorId
      || (this.state.world && this.state.world.currentSectorId) || null;
    const entry = {
      job,
      kind: job.kind,
      sectorId,
      worldRecordId,
      entityId: entity.id,
      // Transient exact-actor pin. Numeric entity ids recycle, so cleanup paths must compare the
      // resolved map value against this object — never mutate a recycled-id replacement.
      entityRef: entity,
      lastAdvanceSimT: finite(this.state.simTime, 0),
      threatId: null,
      // Transient physical tow sidecar. Numeric entity ids are intentionally not serialized; the
      // live attachment service remains the authority and this cache is only a lifecycle join.
      towAttachmentId: null,
      towTargetId: null,
      towOwnerRef: null,
      towTargetRef: null,
      towNextScanSimT: 0,
    };
    if (realTargetActor && (job.schema !== NPC_JOB_SCHEMA || job.id !== jobId
      || job.kind !== realTargetActor.descriptor.slot.jobKind || job.corrupt === true
      || job.materialized !== true || sectorId !== CERES_ACTIVITY_SECTOR_ID
      || !this._isCanonicalCeresRealTargetRoute(realTargetActor, job.route, job.speed))) return null;
    byId[jobId] = entry;
    this._invalidateJobIds();
    entity.data.jobId = jobId;
    stampJobOwnedPersistence(entity);
    pinWorldRecordForJob(this, entity);
    this._threatQueryDirty = true;
    if (formationSlot) this._bindCeresFormationSlot(formationSlot, entry, entity);
    this._refreshCeresRealTargetsForEntry(entry, entity);
    return jobId;
  },

  rerouteCaptain(entity, captainId) {
    if (!entity?.data || entity.data.captainId !== captainId || entity.data.activityActorSlotId) return false;
    const entry = this._entryForEntity(entity.id);
    if (!entry || entry.kind !== 'hauler' || !entry.job?.route?.length) return false;
    const route = captainDetourRoute(captainId, entry.job.route);
    if (route === entry.job.route) return false;
    // This owner replaces its own plan. Traffic never edits a kernel job or its steering.
    entry.job = createJob({ id: entry.job.id, kind: entry.kind, route,
      speed: entry.job.speed, payload: entry.job.payload }, (this.state.meta?.seed || 0));
    entry.lastAdvanceSimT = finite(this.state.simTime, 0);
    entry.threatId = null;
    return true;
  },

  // ── PQ-195.04: Berth Three's local consequence ───────────────────────────────────────────────
  //
  // ONE berth, ONE worker, THREE states. The berth's state is not a flag: it is whether a berth
  // worker job exists in state.npcJobs, and if so, which authored service circuit it runs. That is
  // what makes it survive save/load for free — `serialize()`/`deserialize()` already carry this bag,
  // and the worker hull re-links to it by the stable worldRecordId heistFacilities stamps.
  //
  // Activation is bound to the receiver's committed handoff receipt and fires ONLY for the lawful
  // catcher and the breakaway payload. A fence handoff carries no condition and a different
  // facilityId; a destroyed/stolen/expired load never reaches a commit at all. So "machine repaired"
  // can never play over a load that went to the Quiet or ceased to exist.
  _berthWorkerJobId() {
    return 'job:' + berthWorkerRecordId(this.state.meta && this.state.meta.seed);
  },

  /** Translate the authored local circuit into the global route the movement owner flies. */
  _berthWorkerSpec(tier, condition01, receiptId) {
    const route = tier.waypoints.map((waypoint) => ({
      id: waypoint.id,
      label: waypoint.label,
      pos: sectorLocalToGlobalForSector(waypoint.localPos, PQ019_HEIST_SECTOR_ID),
    }));
    return {
      kind: NPC_JOB_KIND.MINER,
      sectorId: PQ019_HEIST_SECTOR_ID,
      speed: tier.speed,
      commissionS: tier.commissionS,
      approachS: tier.approachS,
      workS: tier.workS,
      unloadS: tier.unloadS,
      route,
      payload: {
        berthId: BREAKAWAY_BERTH.id,
        berthService: tier.tier,
        facilityId: BREAKAWAY_BERTH.facilityId,
        payloadStableId: BREAKAWAY_SP07.stableId,
        condition01,
        receiptId,
        binding: 'heist:receiverCommitted',
      },
    };
  },

  /** Consume a committed receiver handoff. Idempotent: the binding receiptId lives on the record. */
  _onBerthHandoff(receipt) {
    if (!receipt || receipt.facilityId !== BREAKAWAY_BERTH.facilityId) return null;
    if (receipt.payloadStableId !== BREAKAWAY_SP07.stableId) return null;
    const condition01 = Number(receipt.condition01);
    if (!Number.isFinite(condition01)) return null;
    const receiptId = typeof receipt.receiptId === 'string' && receipt.receiptId
      ? receipt.receiptId : null;
    if (!receiptId) return null;
    const tierId = berthServiceTier(condition01);
    if (!tierId) return null;
    return this._activateBerthWorker(tierId, condition01, receiptId);
  },

  /**
   * Create the berth worker's job from a committed handoff, exactly once.
   *
   * A second commit (replay) or a reload finds the record already present and returns it untouched:
   * the binding receiptId on the payload is the proof, and no tier is ever re-chosen. If the worker
   * hull is not materialized yet, the record is created VIRTUAL and `_tryRelink` binds it on the next
   * materialize — the same contract every restored job uses.
   */
  _activateBerthWorker(tierId, condition01, receiptId) {
    const tier = BREAKAWAY_BERTH.serviceTiers[tierId];
    if (!tier) return null;
    const jobId = this._berthWorkerJobId();
    const existing = this._byId()[jobId];
    if (existing && existing.job) return existing;
    const worldRecordId = jobId.slice('job:'.length);
    const spec = this._berthWorkerSpec(tier, condition01, receiptId);

    const entity = this._findEntityByRecordId(worldRecordId);
    if (entity) {
      const assigned = this.assign(entity, spec);
      if (assigned) return this._byId()[assigned] || null;
    }

    let job;
    try {
      job = createJob({ ...spec, id: jobId }, (this.state.meta && this.state.meta.seed) || 0);
    } catch {
      return null;
    }
    const entry = {
      job,
      kind: job.kind,
      sectorId: PQ019_HEIST_SECTOR_ID,
      worldRecordId,
      entityId: null,
      entityRef: null,
      lastAdvanceSimT: finite(this.state.simTime, 0),
      threatId: null,
      towAttachmentId: null,
      towTargetId: null,
      towOwnerRef: null,
      towTargetRef: null,
      towNextScanSimT: 0,
    };
    this._byId()[jobId] = entry;
    this._invalidateJobIds();
    this._threatQueryDirty = true;
    return entry;
  },

  /**
   * Read-only projection of Berth Three for the flight HUD and focused tests.
   *
   * `stalled` is the absence of a berth worker job — the legitimate operation still waiting. A
   * present job reports its authored tier, the receipt that activated it and its live phase.
   */
  berthStatus() {
    const jobId = this._berthWorkerJobId();
    const entry = this._byId()[jobId];
    if (!entry || !entry.job) {
      return {
        berthId: BREAKAWAY_BERTH.id, active: false, stalled: true, jobId,
        tier: null, receiptId: null, condition01: null, phase: null, materialized: false, entityId: null,
      };
    }
    const payload = entry.job.payload || {};
    return {
      berthId: BREAKAWAY_BERTH.id,
      active: true,
      stalled: false,
      jobId,
      tier: typeof payload.berthService === 'string' ? payload.berthService : null,
      receiptId: typeof payload.receiptId === 'string' ? payload.receiptId : null,
      condition01: Number.isFinite(payload.condition01) ? payload.condition01 : null,
      phase: entry.job.phase,
      materialized: entry.job.materialized === true,
      entityId: entry.entityId,
    };
  },

  _combatAttachments() {
    const combat = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('combat')
      : null;
    return combat && combat.kernel && combat.kernel.attachments
      && typeof combat.kernel.attachments.create === 'function'
      ? combat.kernel.attachments
      : null;
  },

  _findTugTowTarget(entry, entity) {
    const data = entity && entity.data;
    const ownerRecordId = data && typeof data.worldRecordId === 'string' ? data.worldRecordId : null;
    const payload = entry && entry.job && entry.job.payload;
    const explicitId = data && data.towTargetId != null && data.towTargetId !== ''
      ? data.towTargetId
      : payload && payload.towTargetId != null && payload.towTargetId !== ''
        ? payload.towTargetId
        : null;
    const entities = this.state && this.state.entities;
    if (explicitId != null) {
      const explicit = entities && typeof entities.get === 'function' ? entities.get(explicitId) : null;
      if (!explicit || !isTowableCargoTarget(explicit, ownerRecordId)
        || !explicit.pos || !entity.pos
        || Math.hypot(explicit.pos.x - entity.pos.x, explicit.pos.z - entity.pos.z) > NPC_TOW_MAX_RANGE_WU) {
        return null;
      }
      const targetSector = explicit.data && explicit.data.sectorId;
      if (targetSector && entry.sectorId && targetSector !== entry.sectorId) return null;
      return explicit;
    }

    if (!entity || !entity.pos) return null;
    let best = null;
    let bestDistance = Infinity;
    let bestId = '';
    const maxDistanceSq = NPC_TOW_MAX_RANGE_WU * NPC_TOW_MAX_RANGE_WU;
    forEachJobInteractable(this.state, (candidate) => {
      if (candidate === entity
        || !candidate.pos || !entities || entities.get(candidate.id) !== candidate
        || !isTowableCargoTarget(candidate, ownerRecordId)) return;
      const targetSector = candidate.data && candidate.data.sectorId;
      if (targetSector && entry.sectorId && targetSector !== entry.sectorId) return;
      const dx = candidate.pos.x - entity.pos.x;
      const dz = candidate.pos.z - entity.pos.z;
      const distanceSq = dx * dx + dz * dz;
      if (!Number.isFinite(distanceSq) || distanceSq > maxDistanceSq) return;
      const candidateId = String(candidate.id);
      if (distanceSq < bestDistance
        || (distanceSq === bestDistance && candidateId < bestId)) {
        best = candidate;
        bestDistance = distanceSq;
        bestId = candidateId;
      }
    });
    return best;
  },

  _findNearestOccupationalTarget(entry, entity, accept) {
    const data = entity && entity.data;
    const ownerRecordId = data && typeof data.worldRecordId === 'string' ? data.worldRecordId : null;
    const entities = this.state && this.state.entities;
    if (!entity || !entity.pos || typeof accept !== 'function') return null;
    let best = null;
    let bestDistance = Infinity;
    let bestId = '';
    const maxDistanceSq = NPC_TOW_MAX_RANGE_WU * NPC_TOW_MAX_RANGE_WU;
    forEachJobInteractable(this.state, (candidate) => {
      if (candidate === entity
        || !candidate.pos || !entities || entities.get(candidate.id) !== candidate
        || !accept(candidate, ownerRecordId)) return;
      const targetSector = candidate.data && candidate.data.sectorId;
      if (targetSector && entry && entry.sectorId && targetSector !== entry.sectorId) return;
      const dx = candidate.pos.x - entity.pos.x;
      const dz = candidate.pos.z - entity.pos.z;
      const distanceSq = dx * dx + dz * dz;
      if (!Number.isFinite(distanceSq) || distanceSq > maxDistanceSq) return;
      const candidateId = String(candidate.id);
      if (distanceSq < bestDistance
        || (distanceSq === bestDistance && candidateId < bestId)) {
        best = candidate;
        bestDistance = distanceSq;
        bestId = candidateId;
      }
    });
    return best;
  },

  _countScavengerJobs(sectorId = null) {
    const byId = this._byId();
    let count = 0;
    for (const jobId of Object.keys(byId)) {
      const entry = byId[jobId];
      if (!entry || !entry.job || entry.job.kind !== NPC_JOB_KIND.SALVOR) continue;
      if (sectorId != null && entry.sectorId !== sectorId) continue;
      if (entry.job.payload && entry.job.payload.role === 'scavenger') count += 1;
    }
    return count;
  },

  _countCeresScavengerJobs() {
    return this._countScavengerJobs(CERES_ACTIVITY_SECTOR_ID);
  },

  _adoptCeresScavengerTractors() {
    return this._adoptScavengerTractors();
  },

  // Aftermath-ecology scavengers become working salvors in whatever sector they work: the same
  // per-sector limit, stable world-record ids keyed by the real sector id (Ceres keeps its
  // historical key so existing saves re-link), and the same tractor line on the nearest wreck.
  _adoptScavengerTractors() {
    const sectorId = this.state && this.state.world && this.state.world.currentSectorId;
    if (!sectorId) return 0;
    if (this._countScavengerJobs(sectorId) >= NPC_CERES_SCAVENGER_ADOPT_LIMIT) return 0;
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    const recordPrefix = sectorId === CERES_ACTIVITY_SECTOR_ID
      ? 'ceres:occupation:scavenger'
      : `${sectorId}:occupation:scavenger`;
    let adopted = this._countScavengerJobs(sectorId);
    forEachLivingWorldActor(this.state, (entity) => {
      if (adopted >= NPC_CERES_SCAVENGER_ADOPT_LIMIT) return;
      if (entity.type !== 'ship' || !entity.pos) return;
      const data = entity.data || (entity.data = {});
      if (data.ceresActivityCast === true || data.activityActorSlotId) return;
      if ((data.trafficRole || data.role) !== 'scavenger') return;
      if (data.jobId) return;
      // A straggler owned by another sector is not this sector's labor (D207): adopting it
      // stamped its sectorId — and its tow target's — with the wrong sector, corrupting both
      // the census and the residency teardown. Homeless hulls (legacy saves) still adopt.
      if (data.homeSectorId && data.homeSectorId !== sectorId) return;
      const probe = { job: { payload: {} }, sectorId };
      const target = this._findNearestOccupationalTarget(probe, entity, isTowableCargoTarget);
      if (!target || !target.pos) return;
      if (target.data && target.data.sectorId != null && target.data.sectorId !== sectorId) return;
      if (!data.worldRecordId) {
        data.worldRecordId = stableRecordId(
          seed,
          sectorId,
          RECORD_KIND.CONVOY,
          `${recordPrefix}:${Math.round(entity.pos.x)}:${Math.round(entity.pos.z)}`,
        );
        // Post-append stamp on a live indexed entity — register it like every other stamp
        // site so the map/count answer O(1) and the miss-memos see the carrier.
        registerEntityWorldRecordId(this.state && this.state.entityIndex, entity);
      }
      if (data.sectorId == null) data.sectorId = sectorId;
      if (data.homeSectorId == null) data.homeSectorId = sectorId;
      if (target.data && target.data.sectorId == null) target.data.sectorId = sectorId;
      syncEntitySectorMembership(this.state && this.state.entityIndex, entity);
      syncEntitySectorMembership(this.state && this.state.entityIndex, target);
      // The existing salvor job owns the physical cut and yard return. Reuse its authored
      // home/source builder so an adopted ecology worker returns to the same eligible local
      // intake route as a dispatched cutter instead of ending its job at the wreck-field hold.
      // These route builders are owned by Traffic itself, not by the narrow helper facade
      // exposed to other systems. Adoption runs after every production system has registered.
      const traffic = this.registry?.get?.('traffic') || this.helpers?.traffic;
      const stations = traffic?._sectorStations?.() || [];
      const home = traffic?._salvorHomeForTarget?.(stations, sectorId, target);
      const jobSpec = traffic?._buildSalvorJobSpec?.(home, target, sectorId, { deferTargetKey: true });
      if (!jobSpec) return;
      // Ecology workers are adopted beside their live wreck, not spawned at the yard. Keep the
      // kernel's initial transit origin at this real spawn pose; traffic migrates that origin to
      // the canonical yard only after the exact finite extraction is aboard.
      jobSpec.route[0] = {
        id: 'cut:hold',
        pos: { x: entity.pos.x, z: entity.pos.z },
        label: 'Hold',
      };
      jobSpec.speed = 40;
      jobSpec.commissionS = 0.05;
      jobSpec.transitS = 0.05;
      jobSpec.approachS = 0.05;
      jobSpec.workS = 40;
      jobSpec.payload.role = 'scavenger';

      // This cutter works the existing wreck field. Keep its hold and work marks there; the
      // cathedral's immovable grave scenery is not a salvage destination for this occupation.
      pinOccupationalLatch(target);
      const jobId = this.assign(entity, jobSpec);
      if (!jobId) {
        // assign refused — the latched target was never attached, so unpin it here or its
        // latch leaks a permanent 'tethered' persistence anchor.
        unpinOccupationalLatch(target);
        return;
      }
      data.jobKind = 'salvor';
      data.towTargetId = target.id;
      adopted += 1;
    });
    return adopted;
  },

  _findNearestPiratePrey(entity) {
    if (!entity || !entity.pos) return null;
    const entities = this.state && this.state.entities;
    let best = null;
    let bestDistance = Infinity;
    const byId = this._byId();
    for (const jobId in byId) {
      const entry = byId[jobId];
      if (!entry || !entry.job || entry.entityId == null) continue;
      const kind = entry.job.kind;
      if (kind !== NPC_JOB_KIND.HAULER && kind !== NPC_JOB_KIND.MINER) continue;
      const hull = entities && typeof entities.get === 'function' ? entities.get(entry.entityId) : null;
      if (!hull || hull === entity || hull.alive === false || !hull.pos) continue;
      const dx = hull.pos.x - entity.pos.x;
      const dz = hull.pos.z - entity.pos.z;
      const distance = Math.hypot(dx, dz);
      if (!Number.isFinite(distance) || distance >= bestDistance || distance > 800) continue;
      best = hull;
      bestDistance = distance;
    }
    if (best) return best;
    const playerId = this.state && this.state.playerId;
    const player = playerId != null && entities && typeof entities.get === 'function'
      ? entities.get(playerId)
      : null;
    if (player && player !== entity && player.alive !== false && player.pos) {
      const distance = Math.hypot(player.pos.x - entity.pos.x, player.pos.z - entity.pos.z);
      if (Number.isFinite(distance) && distance <= 800) return player;
    }
    return null;
  },

  // Presentation cue only: name the hull this pirate is already closing on so contact light can
  // draw the spear. Does not assign a job and does not write movement intent.
  _stampCeresPirateInterceptCues() {
    if (!this.state || this.state.world?.currentSectorId !== CERES_ACTIVITY_SECTOR_ID) return 0;
    const entities = this.state.entities;
    let stamped = 0;
    forEachLivingWorldActor(this.state, (entity) => {
      if (!entity || entity.type !== 'ship' || !entity.pos || !isPirateActor(entity)) return;
      const data = entity.data || (entity.data = {});
      const existingId = data.npcInterceptTargetId;
      const existing = existingId != null && entities && typeof entities.get === 'function'
        ? entities.get(existingId)
        : null;
      if (existing && existing.alive !== false && existing !== entity && existing.pos) {
        stamped += 1;
        return;
      }
      const combatId = data.combat && data.combat.targetId;
      const combat = combatId != null && entities && typeof entities.get === 'function'
        ? entities.get(combatId)
        : null;
      if (combat && combat.alive !== false && combat !== entity && combat.pos) {
        data.npcInterceptTargetId = combat.id;
        stamped += 1;
        return;
      }
      const prey = this._findNearestPiratePrey(entity);
      if (!prey) return;
      data.npcInterceptTargetId = prey.id;
      stamped += 1;
    });
    return stamped;
  },

  _findSalvorTractorTarget(entry, entity) {
    const bookedSource = this.helpers.traffic?.salvorSourceTarget?.(entry, entity);
    if (bookedSource !== undefined) {
      // The physical cutter and its tractor share traffic's durable source resolution.
      // Continue or a recycled allocator slot cannot make the line grab another body.
      return bookedSource && isSalvorTractorTarget(bookedSource, entity.data?.worldRecordId)
        && Math.hypot(bookedSource.pos.x - entity.pos.x, bookedSource.pos.z - entity.pos.z) <= NPC_TOW_MAX_RANGE_WU
        ? bookedSource : null;
    }
    const data = entity && entity.data;
    const ownerRecordId = data && typeof data.worldRecordId === 'string' ? data.worldRecordId : null;
    const payload = entry && entry.job && entry.job.payload;
    const explicitId = data && data.towTargetId != null && data.towTargetId !== ''
      ? data.towTargetId
      : payload && payload.targetId != null && payload.targetId !== ''
        ? payload.targetId
        : payload && payload.towTargetId != null && payload.towTargetId !== ''
          ? payload.towTargetId
          : null;
    const entities = this.state && this.state.entities;
    if (explicitId != null) {
      const explicit = entities && typeof entities.get === 'function' ? entities.get(explicitId) : null;
      const booked = entry._salvorBookedTarget;
      if (booked && booked.id === explicitId && explicit && booked.entity !== explicit) return null;
      if (explicit && (!booked || booked.id !== explicitId)) {
        // Remember the actual booked body even while it is outside tractor reach.
        // A recycled numeric id cannot turn the existing job into unrelated salvage.
        entry._salvorBookedTarget = { id: explicitId, entity: explicit };
      }
      if (explicit && isSalvorTractorTarget(explicit, ownerRecordId)
        && explicit.pos && entity.pos
        && Math.hypot(explicit.pos.x - entity.pos.x, explicit.pos.z - entity.pos.z) <= NPC_TOW_MAX_RANGE_WU) {
        const targetSector = explicit.data && explicit.data.sectorId;
        if (!(targetSector && entry.sectorId && targetSector !== entry.sectorId)) return explicit;
      }
      // A booked workpiece is the job, even while displaced beyond tractor reach.
      // General salvage discovery applies only to a cutter that has no booked object.
      return null;
    }
    return this._findNearestOccupationalTarget(entry, entity, isSalvorTractorTarget);
  },

  _findSweeperWhipTarget(entry, entity) {
    // Scrap sweepers yank loose debris, not the belt's authored rock. Asteroids often have no
    // tether socket, and a line to a 1e6-mass face is scenery, not the whip verb.
    return this._findTugTowTarget(entry, entity);
  },

  _findPatrolNetTarget(entry, entity) {
    const entities = this.state && this.state.entities;
    if (!entity || !entity.pos) return null;
    const playerId = this.state.playerId;
    let best = null;
    let bestDistance = Infinity;
    let bestId = '';
    const maxDistanceSq = NPC_TOW_MAX_RANGE_WU * NPC_TOW_MAX_RANGE_WU;
    forEachLivingWorldActor(this.state, (candidate) => {
      if (!isPatrolNetTarget(candidate, entity, playerId)
        || !candidate.pos
        || !entities || entities.get(candidate.id) !== candidate) return;
      const targetSector = candidate.data && candidate.data.sectorId;
      if (targetSector && entry.sectorId && targetSector !== entry.sectorId) return;
      const dx = candidate.pos.x - entity.pos.x;
      const dz = candidate.pos.z - entity.pos.z;
      const distanceSq = dx * dx + dz * dz;
      if (!Number.isFinite(distanceSq) || distanceSq > maxDistanceSq) return;
      const candidateId = String(candidate.id);
      if (distanceSq < bestDistance
        || (distanceSq === bestDistance && candidateId < bestId)) {
        best = candidate;
        bestDistance = distanceSq;
        bestId = candidateId;
      }
    });
    return best;
  },

  _occupationalLinePlan(entry, entity) {
    if (isTugJob(entry, entity)) return TUG_LINE;
    if (isSalvorJob(entry, entity)) return SALVOR_LINE;
    if (isSweeperJob(entry, entity)) return SWEEPER_LINE;
    if (isPatrolJob(entry)) return PATROL_LINE;
    return null;
  },

  // An adopt-time latch (scavenger -> salvor) is pinned before the first attach. When the job
  // ends or leaves the sector with no line ever created, nothing else would clear it.
  _unlatchUntowedTarget(entry) {
    const payload = entry && entry.job && entry.job.payload;
    const targetId = payload && payload.targetId;
    if (targetId == null || entry.towAttachmentId != null || entry.towTargetId != null) return;
    const target = this.state && this.state.entities && this.state.entities.get(targetId);
    if (!target || !target.data || target.data.npcTowedByJobId != null) return;
    unpinOccupationalLatch(target);
  },

  _clearTugAttachment(entry, reason = 'npc_tow_cleanup') {
    if (!entry) return false;
    if (entry.towAttachmentId == null) this._unlatchUntowedTarget(entry);
    const attachmentId = entry.towAttachmentId;
    const attachments = this._combatAttachments();
    const attachment = attachmentId != null && attachments && typeof attachments.get === 'function'
      ? attachments.get(attachmentId)
      : null;
    if (attachment && attachment.state === 'active' && attachments
      && typeof attachments.breakAttachment === 'function') {
      attachments.breakAttachment(attachment, reason, null);
    }
    const owner = entry.towOwnerRef
      || (entry.entityId != null && this.state.entities && this.state.entities.get(entry.entityId));
    const target = entry.towTargetRef
      || (entry.towTargetId != null && this.state.entities && this.state.entities.get(entry.towTargetId));
    const jobId = entry.worldRecordId ? `job:${entry.worldRecordId}` : null;
    if (owner && owner.data) {
      if (owner.data.npcTowAttachmentId === attachmentId) delete owner.data.npcTowAttachmentId;
      if (owner.data.npcTowJobId === jobId) delete owner.data.npcTowJobId;
    }
    if (target && target.data) {
      if (target.data.npcTowAttachmentId === attachmentId) delete target.data.npcTowAttachmentId;
      // Unpin before the anchor check: the occupational latch's flags.tethered is itself an
      // anchor, so checking first made the release path unreachable for live-attached lots.
      unpinOccupationalLatch(target);
      if (target.data.npcTowedByJobId === jobId) {
        delete target.data.npcTowedByJobId;
        // The lot persisted to survive Continue with its tug; detached, it reverts to an
        // ordinary loose body unless another owner still needs it serialized.
        if (!jobPersistenceAnchorReason(target)) dropPersistentMark(target);
      }
    }
    entry.towAttachmentId = null;
    entry.towTargetId = null;
    entry.towOwnerRef = null;
    entry.towTargetRef = null;
    entry.towNextScanSimT = 0;
    this._goneIndexDirty = true;
    return !!attachment || attachmentId != null;
  },

  _tryAttachOccupationalLine(entry, entity, simT = finite(this.state && this.state.simTime, 0)) {
    const plan = this._occupationalLinePlan(entry, entity);
    if (!plan) return false;
    if (!plan.phases.has(entry.job.phase)) {
      if (plan.clearOffPhase && entry.towAttachmentId != null) {
        this._clearTugAttachment(entry, `npc_${plan.headId}_phase`);
      }
      return false;
    }
    if (plan.requireManifest) {
      const manifest = entity.data && entity.data.cargoManifest
        || entry.job.payload && entry.job.payload.manifest;
      if (finiteManifestQuantity(manifest) <= 0) return false;
    }
    const attachments = this._combatAttachments();
    if (!attachments) return false;
    const salvorSource = this.helpers.traffic?.salvorSourceTarget?.(entry, entity);
    if (salvorSource !== undefined && entry.towAttachmentId != null
      && (!salvorSource || entry.towTargetRef !== salvorSource)) {
      this._clearTugAttachment(entry, 'npc_salvor_source_changed');
    }

    if (entry.towAttachmentId != null) {
      const existing = attachments.get(entry.towAttachmentId);
      if (existing && existing.state === 'active' && existing.ownerId === entity.id
        && existing.controlMode === NPC_LINE_CONTROL_MODE) {
        // Re-stamp the owner markers rather than returning bare. They are observer-facing joins, and
        // they do NOT survive on their own: `deserialize` deletes them by design, and a hull that
        // rematerializes arrives with a fresh `data`. Measured 2026-09-06 on the Ceres reference
        // pocket — a five-minute capture found the load carrying `npcTowedByJobId` for 33 samples
        // while the tug towing it reported no attachment at all, because this path never wrote the
        // marker back. The live attachment stays the authority; this only keeps the join honest.
        stampNpcMasslineHead(entity, plan.headId);
        if (entity.data) {
          entity.data.npcTowAttachmentId = existing.id;
          entity.data.npcTowJobId = `job:${entry.worldRecordId}`;
        }
        const towed = entry.towTargetRef
          || (entry.towTargetId != null && this.state.entities
            && this.state.entities.get(entry.towTargetId));
        if (towed && towed.data) {
          towed.data.npcTowAttachmentId = existing.id;
          towed.data.npcTowedByJobId = `job:${entry.worldRecordId}`;
        }
        return true;
      }
      this._clearTugAttachment(entry, 'npc_tow_stale');
    }

    // Save/reload may restore the combat attachment before this runtime has re-linked its transient
    // sidecar. Adopt only an active line owned by this hull and explicitly created for NPC towing.
    // The adoption probe runs once per entry — npc_tow lines are created by this runtime (which
    // stamps towAttachmentId directly) or restored at load (which recreates the entry), so a
    // per-tick re-list never finds anything new.
    if (entry.towAdoptChecked !== true && typeof attachments.listForEntity === 'function') {
      entry.towAdoptChecked = true;
      const restored = attachments.listForEntity(entity.id, true)
        .find((candidate) => candidate.ownerId === entity.id
          && candidate.controlMode === NPC_LINE_CONTROL_MODE);
      if (restored) {
        stampNpcMasslineHead(entity, plan.headId);
        entry.towAttachmentId = restored.id;
        entry.towTargetId = restored.targetId;
        this._goneIndexDirty = true;
        entry.towOwnerRef = entity;
        entry.towTargetRef = this.state.entities && this.state.entities.get(restored.targetId) || null;
        if (entity.data) {
          entity.data.npcTowAttachmentId = restored.id;
          entity.data.npcTowJobId = `job:${entry.worldRecordId}`;
        }
        if (entry.towTargetRef && entry.towTargetRef.data) {
          entry.towTargetRef.data.npcTowAttachmentId = restored.id;
          entry.towTargetRef.data.npcTowedByJobId = `job:${entry.worldRecordId}`;
        }
        return true;
      }
    }

    const data = entity.data;
    const explicitTarget = data && data.towTargetId != null && data.towTargetId !== '';
    if (!explicitTarget && simT < finite(entry.towNextScanSimT, 0)) return false;
    entry.towNextScanSimT = simT + NPC_TOW_SCAN_INTERVAL_S;
    const target = plan.findTarget(this, entry, entity);
    if (!target || !entity.pos || !target.pos) return false;
    if (!npcTowAllowedInOpening(this.state, target)) return false; // OPENING-1b: no tractor steals the first rock
    pinOccupationalLatch(target);
    stampNpcMasslineHead(entity, plan.headId);
    const created = attachments.create({
      defId: NPC_TOW_ATTACHMENT_DEF_ID,
      ownerId: entity.id,
      targetId: target.id,
      controlMode: NPC_LINE_CONTROL_MODE,
      sourceWorld: { x: entity.pos.x, y: 0, z: entity.pos.z },
      targetWorld: { x: target.pos.x, y: 0, z: target.pos.z },
    });
    if (!created || created.ok !== true || !created.attachment) {
      // The target was latched for this attach; a refused create leaves it pinned forever
      // otherwise (the latch also vetoes its persistence release as a 'tethered' anchor).
      unpinOccupationalLatch(target);
      return false;
    }
    const attachment = created.attachment;
    entry.towAttachmentId = attachment.id;
    entry.towTargetId = target.id;
    this._goneIndexDirty = true;
    entry.towOwnerRef = entity;
    entry.towTargetRef = target;
    if (data) {
      data.npcTowAttachmentId = attachment.id;
      data.npcTowJobId = `job:${entry.worldRecordId}`;
    }
    target.data = target.data || {};
    target.data.npcTowAttachmentId = attachment.id;
    target.data.npcTowedByJobId = `job:${entry.worldRecordId}`;
    return true;
  },

  // Numeric entity ids recycle: a dead actor's slot can be reoccupied by an unrelated entity
  // before the job's terminal cleanup runs. Actor mutation (route brake, jobId strip, persistence
  // release) belongs only to the exact object the entry last bound — anything else at that id is
  // foreign authority. Entries without a retained ref (hand-rolled fixtures, legacy bags) keep the
  // legacy id-only resolution.
  _entryActorForCleanup(entry) {
    if (!entry || entry.entityId == null || !this.state.entities) return null;
    const ent = this.state.entities.get(entry.entityId);
    if (!ent) return null;
    if (entry.entityRef != null && ent !== entry.entityRef) return null;
    return ent;
  },

  release(jobId) {
    const byId = this._byId();
    const entry = byId[jobId];
    if (!entry) return false;
    const adoptedScavenger = entry.job?.kind === NPC_JOB_KIND.SALVOR
      && entry.job?.payload?.role === 'scavenger';
    const adoptedTargetId = adoptedScavenger ? entry.job.payload.targetId : null;
    const realTargetJobBinding = this._ceresRealTargetJobBinding(jobId);
    let ent = this._entryActorForCleanup(entry);
    if (ent && realTargetJobBinding
      && !this._hasRetainedCeresRealTargetReleaseActor(jobId, entry, ent)) {
      // Core may already have recycled the dead actor's numeric id. The job still ends, but cleanup
      // belongs only to the retained exact Ceres actor object/data (or its retained ambiguity ref),
      // never to an unrelated replacement that happens to occupy `entry.entityId` now.
      ent = null;
    }
    if(entry.orchardAssist && (ent!==entry.orchardWorkerRef
      || ent?.occupantGeneration!==entry.orchardWorkerLife)) ent=null;
    clearOrchardTowLease(this.state,entry.orchardLease);
    clearRouteBrake(ent);
    if(entry.orchardAssist && ent && ent.alive!==false)this._writeIntent(ent,0,0,false,ent.rot||0,true);
    if (ent && ent.data && ent.data.jobId === jobId) {
      delete ent.data.jobId;
      delete ent.data.jobPhase;
      delete ent.data.jobProgress;
      if (adoptedScavenger) {
        if (ent.data.jobKind === 'salvor') delete ent.data.jobKind;
        if (ent.data.towTargetId === adoptedTargetId) delete ent.data.towTargetId;
      }
      // The spawn stamp persisted this hull so a mid-job worker survives save/Continue.
      // With the job gone the mark is dead weight — the durable record already preserves
      // the hull, and clearing lets an idle worker demote to a far row instead of
      // serializing forever (PQ-033.02). Anchored hulls keep their other owner's mark.
      releaseJobOwnedPersistence(ent);
    }
    this._clearTugAttachment(entry, 'npc_tow_job_released');
    // A released job drops any live tow hire: report the lost helper rather than vanishing quietly.
    if (entry.towAssist && this.bus && typeof this.bus.emit === 'function') {
      try {
        this.bus.emit('npcJobs:towAssistLost', {
          jobId, targetId: entry.towAssist.targetId, missionId: entry.towAssist.missionId,
          reason: 'job_released',
        });
      } catch { /* advisory */ }
      entry.towAssist = null;
    }
    const formationSlot = this._ceresFormationSlotForWorldRecordId(entry.worldRecordId);
    if (formationSlot) this._clearCeresFormationEntry(formationSlot, entry);
    if (realTargetJobBinding) this._clearCeresRealTargetsForJob(jobId, true);
    else this._clearCeresRealTargetsForEntry(entry, true);
    delete byId[jobId];
    this._invalidateJobIds();
    return true;
  },

  // Drop the job-owned persistence mark from eligible hulls that no longer hold a job and
  // have no other persistence owner. Jobs end through paths besides release() — sector
  // despawn, convoy-cap refusal, restore-adopt — so the invariant is enforced here, not at
  // each writer. Anchored hulls and mid-job workers are untouched.
  _sweepJobOwnedPersistence() {
    const list = this.state && this.state.entityList;
    if (!Array.isArray(list)) return;
    // Sector exit and deserialize virtualize a job: they delete data.jobId while the entry
    // lives on in byId, re-binding by worldRecordId when the hull rematerializes. A hull
    // whose worldRecordId still owns a live entry is mid-job — stripping its mark here
    // would shelf it into the far table where relink can never find it, stalling the job.
    const held = new Set();
    const byId = this._byId();
    for (const jobId of this._jobIdList(byId)) {
      const wr = byId[jobId] && byId[jobId].worldRecordId;
      if (wr != null) held.add(wr);
    }
    for (const entity of list) {
      if (!entity || entity.alive === false) continue;
      const d = entity.data;
      // A hull whose jobId resolves to a live entry is mid-job — re-earn the mark whenever
      // it was lost. World records deliberately don't carry flags, so a rematerialized hull
      // re-binds its job unmarked; stamping here (not inside _tryRelink) keeps the mark off
      // the restore seam — a flag set mid-restore is culled by _spawnPersistentEntities as a
      // stale body before the live tick ever runs.
      if (d && d.jobId != null && byId[d.jobId]) {
        // An on-call tender is transient by design: never marked durable, never saved.
        if (byId[d.jobId].transient !== true) stampJobOwnedPersistence(entity);
        continue;
      }
      const flags = entity.flags;
      if (!flags || flags.persistent !== true) continue;
      if (d && d.jobId != null) {
        // A claim whose bag entry is gone AND whose record holds no live entry is provably
        // dead: nothing can ever re-link this hull (release() cannot strip a virtualized
        // hull — it has no entity to reach — so the claim rode the far row back). Left in
        // place it keeps the persistence mark AND blinds traffic's idle-hull reuse gate
        // (`ent.data.jobId`), so producers kept dispatching replacements: PQ-033.02 measured
        // yard tugs piling up five-deep on one record this way after their jobs completed
        // while shelved. Strip the dead claim so the hull returns to honest idle state; a
        // hull whose record still anchors a live (virtual) entry stays claimable.
        if (d.worldRecordId == null || !held.has(d.worldRecordId)) {
          delete d.jobId;
          if (d.jobPhase !== undefined) delete d.jobPhase;
          if (d.jobProgress !== undefined) delete d.jobProgress;
        } else {
          continue; // re-link pending for this record — keep the claim and the mark
        }
      }
      if (d && d.worldRecordId != null && held.has(d.worldRecordId)) continue;
      releaseJobOwnedPersistence(entity);
    }
  },

  // The record-anchor half of the same invariant. assign() pins the hull's world record
  // PERMANENT so a job survives the 180 s recent-memory window while its hull is shelved;
  // when the job later leaves the bag (completed, released, restored-purged — every path,
  // including paths this system does not run), that latch is stale. Left alone, job churn
  // pinned one permanent record plus its durability-exempt far row per finished job,
  // forever (PQ-033.02 D28 residual). Demote through the world owner's public hook — this
  // system is the only one that knows whether a jobId is still live — on the same slow
  // sim-clock sweep as the persistence mark, never per writer.
  _reconcileStaleJobRecordPins() {
    const bag = this.state.world && this.state.world.records;
    const byRecord = bag && bag.byId;
    if (!byRecord) return 0;
    const worldOwner = this.registry && this.registry.get
      ? this.registry.get('world') : null;
    if (!worldOwner || typeof worldOwner.clearWorldRecordJobAnchor !== 'function') return 0;
    const jobs = this._byId();
    let demoted = 0;
    for (const recordId of Object.keys(byRecord)) {
      const rec = byRecord[recordId];
      const jobId = rec && rec.jobId;
      if (typeof jobId !== 'string' || jobId.indexOf('job:') !== 0) continue;
      if (jobs[jobId] != null) continue; // live anchor — the pin is doing its job
      if (worldOwner.clearWorldRecordJobAnchor(recordId, jobId)) demoted += 1;
    }
    return demoted;
  },

  // ── PQ-019B: control leases ──────────────────────────────────────────────────────────────────────────────────────
  //
  // A lease lets another owner (a heist pursuit) borrow the HULL of a real, already-existing job
  // without inventing a ship and without a second system writing its movement intent. This is what
  // makes "pursuit uses existing job-origin patrols" implementable: the patrol is genuinely the
  // patrol that was already flying its route, not a spawned prop wearing its name.
  //
  // The lease suspends this system's intent writing for that hull (see `update`) and nothing else.
  // The kernel job keeps advancing, so releasing hands back a job whose clock never lied.

  /**
   * Claim exclusive movement control of a job's hull.
   *
   * Idempotent per `claimId`: re-claiming with the same key returns the same claim. A DIFFERENT key
   * is refused while a claim is live — that refusal is the one-writer-per-hull rule, enforced rather
   * than documented.
   */
  claimControl(jobId, { claimId, holder = null } = {}) {
    const id = cleanClaimId(claimId);
    if (!id) return { granted: false, reason: 'invalid_claim_id', claim: null };
    const entry = this._byId()[jobId];
    if (!entry) return { granted: false, reason: 'no_job', claim: null };

    const existing = entry.control;
    if (existing) {
      if (existing.claimId === id) return { granted: true, claim: existing, resumed: true };
      return { granted: false, reason: 'already_claimed', claim: existing };
    }
    const entity = entry.entityId != null && this.state.entities
      ? this.state.entities.get(entry.entityId)
      : null;
    if (!entity || !entity.alive) {
      // A virtualized or destroyed job has no hull to hand over. Refusing is the honest answer;
      // granting would produce a lease over nothing that still had to be released later.
      return { granted: false, reason: 'hull_absent', claim: null };
    }

    entry.control = {
      claimId: id,
      holder: cleanClaimId(holder),
      claimedAtSimT: finite(this.state.simTime, 0),
      // The job state AT CLAIM. `phase` is the kernel's, recorded so a release can report whether
      // the borrowed job came back to the same work it left.
      claimedPhase: entry.job.phase,
      claimedEntityId: entity.id,
    };
    // A controller inherits the hull, not a retained route-brake command from this owner.
    clearRouteBrake(entity);
    // Any flee state belongs to the job's own reflex, which is suspended for the duration.
    entry.threatId = null;
    this._clearViolenceStamp(entry);
    return { granted: true, claim: entry.control };
  },

  /**
   * Return the hull. Always safe to call: an unknown job, a released lease, or a hull that no longer
   * exists all resolve without leaving a claim behind, because a lease nobody can release is a
   * permanently frozen patrol.
   */
  releaseControl(jobId, claimId) {
    const id = cleanClaimId(claimId);
    const entry = this._byId()[jobId];
    if (!entry) return { released: false, reason: 'no_job', restored: false };
    const claim = entry.control;
    if (!claim) return { released: false, reason: 'not_claimed', restored: false };
    if (id && claim.claimId !== id) {
      return { released: false, reason: 'claim_mismatch', restored: false };
    }

    entry.control = null;
    const entity = entry.entityId != null && this.state.entities
      ? this.state.entities.get(entry.entityId)
      : null;
    if (!entity || !entity.alive || (entry.orchardAssist
      && (entity !== entry.orchardWorkerRef || entity.occupantGeneration !== entry.orchardWorkerLife))) {
      // Fail safe: the lease is gone either way. The hull died or was demoted under the controller.
      return { released: true, reason: 'hull_absent', restored: false };
    }

    // Neutralize whatever the controller last wrote, so the hull cannot coast on a stale boost
    // vector for the one tick before this system's own drive resumes.
    this._writeIntent(entity, 0, 0, false, entity.rot || 0);

    // A job that finished while leased was deliberately NOT dropped by `update` (that would have let
    // the ambient stepper adopt a hull the controller was still writing). Complete the handback now.
    if (entry.job.phase === NPC_JOB_PHASE.COMPLETE) {
      this.release(jobId);
      return { released: true, reason: 'job_complete', restored: true, resumedPhase: null };
    }
    return { released: true, reason: null, restored: true, resumedPhase: entry.job.phase };
  },

  /** The live claim on a job, or null. */
  controlClaim(jobId) {
    const entry = this._byId()[jobId];
    return entry && entry.control ? entry.control : null;
  },

  /** How many hulls are currently leased. The packet's activeJobControlClaimsAfterTerminal reads this. */
  activeControlClaimCount() {
    const byId = this._byId();
    let count = 0;
    for (const jobId of this._jobIdList(byId)) if (byId[jobId] && byId[jobId].control) count++;
    return count;
  },

  heaveToEntity(entityId, {
    claimId = null,
    holder = 'contactHail',
    durationS = NPC_JOB_HEAVE_TO_DURATION_S,
    cooldownS = NPC_JOB_HEAVE_TO_COOLDOWN_S,
  } = {}) {
    if (entityId == null) return { granted: false, reason: 'no_target', kind: 'job_control' };
    const simT = finite(this.state && this.state.simTime, 0);
    this._expireHeaveToLease(simT);
    const active = this._heaveToLease;
    if (active && active.untilSimT > simT && active.entityId !== entityId) {
      return { granted: false, reason: 'another_target_active', kind: 'job_control', untilSimT: active.untilSimT };
    }
    if (active && active.cooldownUntilSimT > simT && active.entityId !== entityId) {
      return { granted: false, reason: 'cooldown', kind: 'job_control', cooldownUntilSimT: active.cooldownUntilSimT };
    }

    const entry = this._entryForEntity(entityId);
    const jobId = entry && entry.worldRecordId ? `job:${entry.worldRecordId}` : null;
    if (!entry || !jobId) return { granted: false, reason: 'no_job', kind: 'job_control' };
    const cleanClaim = cleanClaimId(claimId) || `contact-hail:heave-to:${String(entityId)}`;
    const out = this.claimControl(jobId, { claimId: cleanClaim, holder });
    if (!out || out.granted !== true) {
      return { granted: false, reason: out && out.reason || 'claim_refused', kind: 'job_control' };
    }

    const untilSimT = simT + Math.max(0.1, finite(durationS, NPC_JOB_HEAVE_TO_DURATION_S));
    this._heaveToLease = {
      entityId,
      jobId,
      claimId: cleanClaim,
      untilSimT,
      cooldownUntilSimT: untilSimT + Math.max(0, finite(cooldownS, NPC_JOB_HEAVE_TO_COOLDOWN_S)),
    };
    return { granted: true, reason: null, kind: 'job_control', jobId, untilSimT };
  },

  _expireHeaveToLease(simT = finite(this.state && this.state.simTime, 0)) {
    const lease = this._heaveToLease;
    if (!lease) return false;
    if (lease.untilSimT > simT) return false;
    this.releaseControl(lease.jobId, lease.claimId);
    if (lease.cooldownUntilSimT > simT) {
      this._heaveToLease = { ...lease, untilSimT: simT };
    } else {
      this._heaveToLease = null;
    }
    return true;
  },

  // ── SF-138 — hired tow ───────────────────────────────────────────────────────────────────────
  // A hail (or any caller) can lease a working tug/tender/salvor to haul a real body to a real
  // destination. The lease claims the hull like the yard call-out does; the tug then approaches,
  // binds an ordinary npc_tow attachment, and drags the body to `destPos`. Payment is NEVER a
  // flag: the hire itself may bill a fee, but whatever the body is worth is settled by the
  // destination owner only when the body physically arrives (missions count the pool at the sink).

  requestTowAssist(workerEntityId, targetEntityId, destPos, {
    claimId = null,
    holder = 'towAssist',
    missionId = null,
    feeCr = 0,
    rangeW = null,
    deliverW = null,
    timeoutS = TOW_ASSIST_TIMEOUT_S,
    orchardQuote = null,
  } = {}) {
    const state = this.state;
    const entities = state && state.entities;
    const worker = workerEntityId != null && entities ? entities.get(workerEntityId) : null;
    if (!worker || worker.alive === false || !worker.pos) return { granted: false, reason: 'no_worker' };
    const entry = this._entryForEntity(workerEntityId);
    const jobId = entry && entry.worldRecordId ? `job:${entry.worldRecordId}` : null;
    if (!entry || !jobId) return { granted: false, reason: 'no_job' };
    if (!entry.job || !TOW_ASSIST_KINDS.has(entry.job.kind)) return { granted: false, reason: 'not_a_mover' };
    if (entry.towAssist) return { granted: false, reason: 'already_hired' };
    // SF-087: a panicking worker cannot take the job — the hire must never silently override
    // the flee reflex. The refusal is legible ('under_threat') and lapses with the reflex.
    if (entry.job.phase === NPC_JOB_PHASE.FLEE) return { granted: false, reason: 'under_threat' };
    const target = targetEntityId != null && entities ? entities.get(targetEntityId) : null;
    // Same towability gate the tug's own job uses: a real loose cargo body, never scenery.
    const orchardClaim = target?.data?.orchardId === 'anvil_storm_orchard';
    const orchardPhysics = orchardClaim ? this.registry?.get?.('physics') : null;
    const orchardTarget = orchardClaim && entry.orchardAssist === true && holder === ORCHARD_TOW_HOLDER
      ? validateOrchardTowQuote(state, worker, orchardQuote, orchardPhysics) : null;
    if (orchardClaim && (orchardTarget !== target || feeCr !== orchardQuote?.feeCr
      || destPos !== orchardQuote?.destination || deliverW !== orchardQuote?.deliverW
      || !(state.player?.credits >= feeCr))) return { granted:false, reason:'orchard_quote_expired' };
    if (!orchardTarget && !isTowableCargoTarget(target) && !isTowlineCleanupTarget(state, target)) return { granted: false, reason: 'not_towable' };
    // Reserve the original at lease admission, before a later tick creates its physical line.
    // Two available workers cannot both promise the same load while still approaching it.
    if (Object.values(this._byId()).some(other => other !== entry && other?.towAssist?.targetId === targetEntityId)) {
      return { granted: false, reason: 'target_already_hired' };
    }
    if (!destPos || !Number.isFinite(destPos.x) || !Number.isFinite(destPos.z)) {
      return { granted: false, reason: 'no_destination' };
    }
    const reach = Number.isFinite(rangeW) && rangeW > 0 ? rangeW : Infinity;
    if (Math.hypot(target.pos.x - worker.pos.x, target.pos.z - worker.pos.z) > reach) {
      return { granted: false, reason: 'out_of_reach' };
    }
    const cleanClaim = cleanClaimId(claimId) || `tow-assist:${String(workerEntityId)}:${String(targetEntityId)}`;
    const out = this.claimControl(jobId, { claimId: cleanClaim, holder });
    if (!out || out.granted !== true) {
      return { granted: false, reason: out && out.reason || 'claim_refused' };
    }
    entry.towAssist = {
      claimId: cleanClaim,
      targetId: targetEntityId,
      // The stable join for the restore report — the numeric id above is dead after a load.
      targetWorldRecordId: (target.data && target.data.worldRecordId) || null,
      destPos: { x: Number(destPos.x), z: Number(destPos.z) },
      missionId: missionId != null ? String(missionId) : null,
      // The fee is billed up-front below and the live lease is session-transient (same law as
      // `control`), so the save envelope carries this: a PAID hire interrupted by a reload must
      // refund or report — never vanish silently with the fee gone. It is settled below to what
      // the charge ACTUALLY moved — the reload refund pays this back, so it must never name
      // money a clamped charge could not have collected.
      feeCr: 0,
      phase: 'approach',
      // The destination owner may name a wider settle ring than the default drop — a mission
      // berth counts at ITS radius, so the assist and the contract cross the same boundary.
      deliverW: Number.isFinite(deliverW) && deliverW > 0 ? deliverW : TOW_ASSIST_DELIVER_WU,
      startedAtSimT: finite(state.simTime, 0),
      timeoutS: Math.max(5, finite(timeoutS, TOW_ASSIST_TIMEOUT_S)),
    };
    this._goneIndexDirty = true;
    const admittedAssist = entry.towAssist;
    if (orchardTarget) entry.orchardLease = bindOrchardTowLease(state,worker,target,entry,orchardPhysics);
    if (feeCr > 0 && this.bus && typeof this.bus.emit === 'function') {
      // Take-what-they-have — the same settlement rule economy's own service:stuck_tow uses:
      // the charge writer clamps at zero, so bill only up to the live balance, then reconcile
      // the recorded fee to the charge's real delta (the emit is synchronous, so the post-emit
      // balance is the truth). A quoted fee that never moved would let the save seam print
      // credits on every reload.
      const creditsBefore = Math.max(0, Math.round(finite(state.player && state.player.credits, 0)));
      const billedCr = Math.min(Math.round(feeCr), creditsBefore);
      if (billedCr > 0) {
        try {
          this.bus.emit('economy:chargeCredits', {
            amount: billedCr,
            reason: 'tow_assist',
            label: 'TOW ASSIST',
          });
        } catch { /* the hire stands; a failed charge event retries nowhere by design */ }
        const settledCr = creditsBefore
          - Math.max(0, Math.round(finite(state.player && state.player.credits, 0)));
        admittedAssist.feeCr = Math.min(billedCr, Math.max(0, settledCr));
      }
    }
    if (orchardTarget && (!entry.towAssist || entry.towAssist.feeCr !== feeCr
      || orchardTowLease(state,target) !== entry.orchardLease)) {
      const refund=admittedAssist.feeCr || 0;
      this._finishTowAssist(entry,jobId,'admission_cancelled');
      if(refund>0)this.bus.emit('economy:grantCredits',{amount:refund,reason:'refund:tow_assist'});
      return {granted:false,reason:'charge_refused'};
    }
    return { granted: true, jobId, claimId: cleanClaim, targetId: targetEntityId, feeCr: entry.towAssist.feeCr };
  },

  towAssistState(jobId) {
    const entry = this._byId()[jobId];
    const a = entry && entry.towAssist;
    return a ? { phase: a.phase, targetId: a.targetId, missionId: a.missionId } : null;
  },

  _stepTowAssists() {
    // Leases enter and leave through the same membership owner as tow targets.
    // Snapshot job order before callbacks, but re-read each lease from the live bag.
    const { byId, assists } = this._ensureGoneIndex();
    for (const jobId of assists) {
      const entry = byId[jobId];
      if (entry && entry.towAssist) this._stepTowAssist(entry, jobId);
    }
  },

  _stepTowAssist(entry, jobId) {
    const assist = entry.towAssist;
    const state = this.state;
    const hull = entry.entityId != null && state.entities ? state.entities.get(entry.entityId) : null;
    const target = assist.targetId != null && state.entities ? state.entities.get(assist.targetId) : null;
    const simT = finite(state.simTime, 0);
    const orchardCurrent = !entry.orchardAssist || (orchardTowLease(state,target) === entry.orchardLease
      && entry.orchardLease?.physics?.readOrchardPodReady?.(target));
    const leaseGone = !entry.control || entry.control.claimId !== assist.claimId || !orchardCurrent;
    const timedOut = simT - assist.startedAtSimT > assist.timeoutS;
    if (!hull || hull.alive === false || !hull.pos || !target || target.alive === false || !target.pos
      || leaseGone || timedOut) {
      const reason = !hull || hull.alive === false ? 'hull_lost'
        : !target || target.alive === false ? 'target_lost'
        : timedOut ? 'timeout' : 'lease_released';
      this._finishTowAssist(entry, jobId, reason);
      return;
    }
    if (assist.phase === 'tow') {
      const attachments = this._combatAttachments();
      const attachment = entry.towAttachmentId != null && attachments && typeof attachments.get === 'function'
        ? attachments.get(entry.towAttachmentId) : null;
      if (!attachment || attachment.state !== 'active') {
        // The line snapped under the load — go back and re-latch rather than abandoning the hire.
        this._clearTugAttachment(entry, 'npc_tow_assist_snapped');
        assist.phase = 'approach';
      }
    }
    if (assist.phase === 'approach' && entry.orchardAssist) {
      const def=this.registry?.get('combat')?.kernel?.catalog?.attachments?.get(NPC_TOW_ATTACHMENT_DEF_ID);
      const reach=def && effectiveTetherPolicy(def,hull)?.maxLength;
      const command=orchardTowIntercept(hull,target,assist.destPos,resolvePropulsionProfile(hull,state),reach);
      this._writeIntent(hull,command.moveX,command.moveZ,command.boost,command.aimAngle,command.brake);
      if(command.ready && this._attachTowAssist(entry,hull,target))assist.phase='tow';
      return;
    }
    if (assist.phase === 'approach') {
      const dx = target.pos.x - hull.pos.x;
      const dz = target.pos.z - hull.pos.z;
      const dist = Math.hypot(dx, dz);
      const aim = Math.atan2(dz, dx);
      // Same local-space intent contract every other writer in this file uses: moveZ is the
      // forward throttle, aimAngle is the desired heading — a world vector in (x, z) reads as
      // strafe + throttle and flies the hull sideways off the pad.
      if (Math.abs(shortestAngleDelta(aim, hull.rot || 0)) > CERES_ESCORT_TURN_ONLY_RAD) {
        this._writeIntent(hull, 0, 0, false, aim, true);
        return;
      }
      if (dist > TOW_ASSIST_APPROACH_WU) {
        this._writeIntent(hull, 0, clamp(dist / 220, 0.2, CERES_ESCORT_MAX_THROTTLE), dist > 1200, aim, false);
        return;
      }
      this._writeIntent(hull, 0, 0, false, aim, true);
      if (!this._attachTowAssist(entry, hull, target)) return; // stays in approach, retries next tick
      assist.phase = 'tow';
      return;
    }
    // phase 'tow': drag the body to the sink; whoever owns the pad scores the delivery.
    const dx = assist.destPos.x - hull.pos.x;
    const dz = assist.destPos.z - hull.pos.z;
    const dist = Math.hypot(dx, dz);
    const targetDist = Math.hypot(assist.destPos.x - target.pos.x, assist.destPos.z - target.pos.z);
    const deliveryRadius = assist.deliverW || TOW_ASSIST_DELIVER_WU;
    const targetSpeed = Math.hypot(target.vel?.x || 0,target.vel?.z || 0);
    if(entry.orchardAssist){
      const lines=this._combatAttachments(),line=lines?.get?.(entry.towAttachmentId);
      if(line?.restLength>140){
        lines.reel(line.id,-Math.min(line.restLength-140,(line.tetherPolicy?.reelRate||30)/60),140);
        if(this._byId()[jobId]!==entry || entry.towAssist!==assist
          || orchardTowLease(this.state,target)!==entry.orchardLease
          || !entry.orchardLease?.physics?.readOrchardPodReady?.(target))return;
      }
    }
    // Orchard cargo is collected by proximity after dispatch. Keep the real line until
    // braking has settled both endpoints; dropping a fast pod merely exports the chase.
    if (entry.orchardAssist && dist <= 50) {
      assist.settling = true;
      this._writeIntent(hull, 0, 0, false, hull.rot || 0, true);
      if (targetSpeed > 20 || Math.hypot(hull.vel?.x || 0,hull.vel?.z || 0) > 5) return;
      if (targetDist > deliveryRadius) return;
    }
    if (targetDist <= deliveryRadius && (!entry.orchardAssist || (dist <= 50 && targetSpeed <= 20))) {
      this._writeIntent(hull, 0, 0, false, hull.rot || 0, true);
      const done = { jobId, workerId: hull.id, targetId: target.id, missionId: assist.missionId,
        ...(entry.orchardAssist ? {targetGeneration:target.occupantGeneration,lotId:target.data.worldRecordId} : {}) };
      this._finishTowAssist(entry, jobId, 'delivered');
      if (this.bus && typeof this.bus.emit === 'function') {
        try {
          this.bus.emit('npcJobs:towAssistComplete', done);
        } catch { /* advisory */ }
      }
      return;
    }
    const aim = Math.atan2(dz, dx);
    if (Math.abs(shortestAngleDelta(aim, hull.rot || 0)) > CERES_ESCORT_TURN_ONLY_RAD) {
      this._writeIntent(hull, 0, 0, false, aim, true);
      return;
    }
    if (entry.orchardAssist && targetDist < 600
      && Math.hypot(hull.vel?.x || 0,hull.vel?.z || 0) > 35) {
      this._writeIntent(hull,0,0,false,aim,true);
    } else this._writeIntent(hull, 0, clamp(dist / 260, 0.15, CERES_ESCORT_MAX_THROTTLE), false, aim, false);
  },

  _attachTowAssist(entry, hull, target) {
    const attachments = this._combatAttachments();
    if (!attachments) return false;
    if (!npcTowAllowedInOpening(this.state, target)) return false; // OPENING-1b
    const orchard=entry.orchardAssist === true;
    if (orchard && (orchardTowLease(this.state,target)!==entry.orchardLease
      || !entry.orchardLease?.physics?.readOrchardPodReady?.(target))) return false;
    if (!orchard) pinOccupationalLatch(target);
    if (!orchard) stampNpcMasslineHead(hull, 'frame_coupler');
    const hullData=hull.data;
    const create = () => withOrchardTowAttachment(this.state,target,() => attachments.create({
      defId: NPC_TOW_ATTACHMENT_DEF_ID,
      ownerId: hull.id,
      targetId: target.id,
      controlMode: NPC_LINE_CONTROL_MODE,
      sourceWorld: { x: hull.pos.x, y: 0, z: hull.pos.z },
      targetWorld: { x: target.pos.x, y: 0, z: target.pos.z },
    }));
    let created;
    try { created = orchard ? withOrchardCouplerSnapshot(hull, create) : create(); }
    catch (error) { if (!orchard) throw error; return false; }
    if (!created || created.ok !== true || !created.attachment) {
      if (!orchard) unpinOccupationalLatch(target);
      return false;
    }
    const attachment = created.attachment;
    const jobId = entry.worldRecordId ? `job:${entry.worldRecordId}` : null;
    if (orchard && (this._byId()[jobId] !== entry
      || orchardTowLease(this.state,target) !== entry.orchardLease
      || hull.data!==hullData || !entry.towAssist || !entry.orchardLease?.physics?.readOrchardPodReady?.(target)
      || attachment.state !== 'active'
      || attachments.get(attachment.id) !== attachment)) {
      if (attachments.get(attachment.id) === attachment && attachment.state === 'active')
        attachments.breakAttachment(attachment,'orchard_dispatch_cancelled',null);
      return false;
    }
    entry.towAttachmentId = attachment.id;
    entry.towTargetId = target.id;
    this._goneIndexDirty = true;
    entry.towOwnerRef = hull;
    entry.towTargetRef = target;
    // The hook is the moment the hire becomes a person on a cable — the crew says so, once.
    this._attachTowAssistHookSpeak(entry, hull, jobId, { orchard });
    if (hull.data) {
      hull.data.npcTowAttachmentId = attachment.id;
      hull.data.npcTowJobId = jobId;
    }
    if (!orchard) {
      target.data = target.data || {};
      target.data.npcTowAttachmentId = attachment.id;
      target.data.npcTowedByJobId = jobId;
    }
    return true;
  },

  // Hook-site law: only a real hired assist speaks, orchard dispatches carry their own yard
  // voice, and the stamp keeps a re-attach (line snapped, re-latched) from re-speaking.
  _attachTowAssistHookSpeak(entry, hull, jobId, { orchard }) {
    if (orchard || !entry || !entry.towAssist || entry.towHookSpoken) return;
    entry.towHookSpoken = true;
    this._speakTowWorkLine(entry, hull, TOW_HOOK_TEXT(), `towHook:${jobId}`);
  },

  // The audible route, same contract as the rescue tow's voice: the arbiter floor (say) plus a
  // barkDirector:voice receipt carrying the same id as voiceId, so the radio voice schedules on
  // the real floor — a queued line never sounds early and a dropped line never sounds at all.
  _speakTowWorkLine(entry, hull, text, id) {
    if (!hull || hull.alive === false) return;
    const factionId = hull.factionId || 'neutral';
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      voice.say({
        channel: 'bark',
        text,
        kind: 'barkDirector',
        ttl: 4,
        id,
        factionId,
        valid: () => {
          const e = this.state && this.state.entities && typeof this.state.entities.get === 'function'
            ? this.state.entities.get(hull.id) : null;
          return !!e && e.alive !== false;
        },
      });
    } else if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('toast', { text, kind: 'info', ttl: 4 });
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('barkDirector:voice', {
        situation: 'tow-assist',
        text,
        factionId,
        voiceId: id,
        importance: 0.45,
        entityId: hull.id,
        t: Number(this.state && this.state.simTime) || 0,
      });
    }
  },

  _finishTowAssist(entry, jobId, reason) {
    const assist = entry.towAssist;
    if (!assist) return;
    // The delivery is the payoff moment of the hire — the crew names it before the lease tears
    // down. Orchard dispatches carry their own yard voice and stay out of this register.
    if (reason === 'delivered' && !entry.orchardAssist && !entry.towDeliveredSpoken) {
      entry.towDeliveredSpoken = true;
      const hull = entry.towOwnerRef
        || (this.state.entities && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(entry.entityId)
          : null);
      this._speakTowWorkLine(entry, hull, TOW_DELIVERED_TEXT(), `towDelivered:${jobId}`);
    }
    clearOrchardTowLease(this.state,entry.orchardLease);
    entry.towAssist = null;
    this._goneIndexDirty = true;
    this._clearTugAttachment(entry, `npc_tow_assist_${reason}`);
    // A mission-owned hire that ends because the destination already settled (contract swept
    // its target, or a competitor delivered first) is a CLOSED outcome, not a loss — the owning
    // system's receipt is the only verdict that event could ever repeat.
    const missionStillActive = assist.missionId != null
      && ((this.state.missions && this.state.missions.active) || []).some((m) => (
        m && m.status === 'active' && String(m.id) === String(assist.missionId)
      ));
    const suppressLost = assist.missionId != null && !missionStillActive;
    if (reason !== 'delivered' && !suppressLost
      && this.bus && typeof this.bus.emit === 'function') {
      try {
        this.bus.emit('npcJobs:towAssistLost', {
          jobId, targetId: assist.targetId, missionId: assist.missionId, reason,
        });
      } catch { /* advisory */ }
    }
    if (entry.control && entry.control.claimId === assist.claimId) {
      this.releaseControl(jobId, assist.claimId);
    }
    if (entry.orchardAssist && this._byId()[jobId] === entry) this.release(jobId);
  },

  // A hire that was live at save time does not resume after load (its lease names live hulls,
  // same law as `control`), but the fee was already billed — refund it through the economy
  // writer and report the drop on the same seam `_finishTowAssist` uses, so a mid-hire
  // save/Continue can never lose the paid service silently.
  _reportDroppedTowAssists() {
    const pending = this._pendingTowAssistReports;
    this._pendingTowAssistReports = null;
    if (!Array.isArray(pending) || !pending.length || this.state == null) return;
    for (const dropped of pending) {
      if (dropped.orchard === true) this.release(dropped.jobId);
      const refundedCr = dropped.feeCr > 0 ? Math.round(dropped.feeCr) : 0;
      // The numeric targetId saved with the hire is dead after a load; re-resolve the stable
      // record id so a mission owner still hears about the load it actually lost.
      const target = dropped.targetWorldRecordId != null
        ? indexedWorldRecordEntity(this.state, dropped.targetWorldRecordId) : null;
      // Same suppression as _finishTowAssist: a mission-owned hire whose contract already
      // settled is a CLOSED outcome — the owning system's receipt is the only verdict.
      const missionStillActive = dropped.missionId != null
        && ((this.state.missions && this.state.missions.active) || []).some((m) => (
          m && m.status === 'active' && String(m.id) === String(dropped.missionId)
        ));
      const suppressLost = dropped.missionId != null && !missionStillActive;
      if (!this.bus || typeof this.bus.emit !== 'function') continue;
      try {
        if (refundedCr > 0) {
          this.bus.emit('economy:grantCredits', { amount: refundedCr, reason: 'refund:tow_assist' });
        }
        if (!suppressLost) {
          this.bus.emit('npcJobs:towAssistLost', {
            jobId: dropped.jobId,
            targetId: target && target.alive !== false ? target.id : null,
            missionId: dropped.missionId,
            reason: 'save_reload',
            refundedCr,
          });
        }
        if (refundedCr > 0) {
          this.bus.emit('toast', {
            text: `Hired tow never made the run — ${refundedCr} cr back on the tab.`,
            kind: 'info',
            ttl: 4,
          });
        }
      } catch { /* advisory */ }
    }
  },

  /** Owner-facing scalar evidence for PERF-05; generic owner timing remains in perfRuntime. */
  threatQueryDiagnostics() {
    return threatQueryDiagnosticsSnapshot(this._threatQueries);
  },

  _onFieldDepletionChanged(payload) {
    const fieldId = cleanFieldId(payload && payload.fieldId);
    if (!fieldId) return;
    const depletion = clamp(finite(payload && payload.depleted, 0), 0, 1);
    this._applyMinerFieldCadence(fieldId, depletion);
    if (depletion < NPC_MINER_SEAM_EXHAUSTED_DEPLETION) return;
    if (!this._pendingMinerFieldRetargets) this._pendingMinerFieldRetargets = new Map();
    this._pendingMinerFieldRetargets.set(fieldId, {
      fieldId,
      depletion,
      sectorId: payload && payload.sectorId || null,
      reason: payload && payload.reason || 'field_depleted',
      simTime: finite(this.state && this.state.simTime, 0),
    });
  },

  _processMinerFieldDepletionRetargets(step, simT) {
    if (!this._pendingMinerFieldRetargets) this._pendingMinerFieldRetargets = new Map();
    this._fieldRetargetScanAccum = finite(this._fieldRetargetScanAccum, 0) + Math.max(0, step);
    if (this._fieldRetargetScanAccum >= NPC_MINER_FIELD_RETARGET_INTERVAL_S) {
      this._fieldRetargetScanAccum = 0;
      this._discoverExhaustedMinerFields();
    }
    if (this._pendingMinerFieldRetargets.size === 0) return 0;

    let moved = 0;
    for (const [fieldId, pending] of this._pendingMinerFieldRetargets) {
      const result = this._retargetMinerJobsForField(fieldId, pending, simT);
      moved += result.moved;
      if (!result.keepPending) this._pendingMinerFieldRetargets.delete(fieldId);
    }
    return moved;
  },

  _discoverExhaustedMinerFields() {
    const byId = this._byId();
    for (const jobId of this._jobIdList(byId)) {
      const entry = byId[jobId];
      if (!entry || entry.kind !== NPC_JOB_KIND.MINER || !entry.job || entry.job.corrupt) continue;
      const field = this._fieldWaypointForMinerJob(entry.job);
      if (!field) continue;
      const asteroid = this._asteroidForFieldWaypoint(field.waypoint);
      const fieldId = cleanFieldId(asteroid && asteroid.data && asteroid.data.fieldId);
      if (!fieldId) continue;
      const depletion = this._fieldDepletionValue(fieldId);
      if (depletion < NPC_MINER_SEAM_EXHAUSTED_DEPLETION) continue;
      this._pendingMinerFieldRetargets.set(fieldId, {
        fieldId,
        depletion,
        sectorId: entry.sectorId || null,
        reason: 'field_reconcile',
        simTime: finite(this.state && this.state.simTime, 0),
      });
    }
  },

  _retargetMinerJobsForField(fieldId, pending, simT) {
    const byId = this._byId();
    const currentSector = (this.state.world && this.state.world.currentSectorId) || null;
    let matched = 0;
    let unsafe = 0;
    let moved = 0;
    let blocked = false;
    let cadenceApplied = false;

    for (const jobId of Object.keys(byId).sort()) {
      const entry = byId[jobId];
      if (!entry || entry.kind !== NPC_JOB_KIND.MINER || !entry.job || entry.job.corrupt) continue;
      if (entry.sectorId && currentSector && entry.sectorId !== currentSector) continue;
      const field = this._fieldWaypointForMinerJob(entry.job);
      if (!field) continue;
      const oldAsteroid = this._asteroidForFieldWaypoint(field.waypoint);
      const oldFieldId = cleanFieldId(oldAsteroid && oldAsteroid.data && oldAsteroid.data.fieldId);
      if (oldFieldId !== fieldId) continue;
      matched++;
      // Cadence is one field-level value for this pass: apply it at the first
      // match instead of rescanning every miner job per matched job. Moved
      // jobs overwrite workS below; unsafe/blocked jobs keep this value.
      if (!cadenceApplied) {
        cadenceApplied = true;
        this._applyMinerFieldCadence(fieldId, this._fieldDepletionValue(fieldId));
      }
      if (!this._minerFieldRetargetSafe(entry.job)) {
        unsafe++;
        continue;
      }
      const anchor = entry.job.route && entry.job.route[0] && entry.job.route[0].pos;
      const target = this._selectFreshMinerFieldTarget({
        oldFieldId: fieldId,
        oldAsteroidId: oldAsteroid && oldAsteroid.id,
        anchor,
        jobId,
        sectorId: entry.sectorId || currentSector,
      });
      if (!target) {
        blocked = true;
        continue;
      }
      const toFieldId = cleanFieldId(target.data && target.data.fieldId);
      const mark = this._freshSurveyMark(entry.sectorId || currentSector, toFieldId, simT);
      const waypoint = field.waypoint;
      waypoint.id = `field:${target.id}`;
      waypoint.label = 'Fresh Belt';
      waypoint.pos = { x: target.pos.x, z: target.pos.z };
      delete waypoint.targetRef;
      entry.job.workS = NPC_MINER_BASE_WORK_S;
      if (entry.job.phase === NPC_JOB_PHASE.TRANSIT && entry.job.routeIndex === 0) {
        const home = entry.job.route && entry.job.route[0] && entry.job.route[0].pos;
        if (home && target.pos) entry.job.heading = Math.atan2(target.pos.z - home.z, target.pos.x - home.x);
      }
      moved++;
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('npcjobs:minerRelocated', {
          jobId,
          minerId: entry.entityId == null ? null : entry.entityId,
          fromFieldId: fieldId,
          toFieldId,
          fromAsteroidId: oldAsteroid && oldAsteroid.id,
          toAsteroidId: target.id,
          sectorId: currentSector,
          depletion: pending && pending.depletion != null ? pending.depletion : this._fieldDepletionValue(fieldId),
          simTime: simT,
          reason: pending && pending.reason || 'field_depleted',
          // SF-078: when a fresh survey mark steered the choice, say so on the wire — the
          // relocation names the reading it followed instead of looking like a prewritten move.
          surveyMark: mark
            ? { fieldId: mark.fieldId, depletion: mark.depletion, measuredAt: mark.measuredAt }
            : null,
        });
      }
    }

    return {
      moved,
      keepPending: unsafe > 0 || (matched > 0 && moved === 0 && !blocked),
    };
  },

  _applyMinerFieldCadence(fieldId, depletion) {
    const d = clamp(finite(depletion, 0), 0, 1);
    const cadenceT = d <= NPC_MINER_CADENCE_DEPLETION_START
      ? 0
      : (d - NPC_MINER_CADENCE_DEPLETION_START)
        / (NPC_MINER_SEAM_EXHAUSTED_DEPLETION - NPC_MINER_CADENCE_DEPLETION_START);
    const workS = cadenceT <= 0
      ? NPC_MINER_BASE_WORK_S
      : Math.round((NPC_MINER_BASE_WORK_S + (NPC_MINER_THIN_WORK_S - NPC_MINER_BASE_WORK_S)
        * Math.min(1, cadenceT)) * 1000) / 1000;
    const byId = this._byId();
    for (const jobId of this._jobIdList(byId)) {
      const entry = byId[jobId];
      if (!entry || entry.kind !== NPC_JOB_KIND.MINER || !entry.job || entry.job.corrupt) continue;
      const field = this._fieldWaypointForMinerJob(entry.job);
      if (!field) continue;
      const asteroid = this._asteroidForFieldWaypoint(field.waypoint);
      if (cleanFieldId(asteroid && asteroid.data && asteroid.data.fieldId) !== fieldId) continue;
      entry.job.workS = workS;
    }
  },

  _fieldWaypointForMinerJob(job) {
    if (!job || job.kind !== NPC_JOB_KIND.MINER || !Array.isArray(job.route)) return null;
    for (let index = 0; index < job.route.length; index++) {
      const waypoint = job.route[index];
      if (!waypoint || typeof waypoint.id !== 'string' || !waypoint.id.startsWith('field:')) continue;
      return { index, waypoint };
    }
    return null;
  },

  _asteroidForFieldWaypoint(waypoint) {
    if (!waypoint || typeof waypoint.id !== 'string' || !waypoint.id.startsWith('field:')) return null;
    const raw = waypoint.id.slice(6);
    const numeric = Number(raw);
    const live = this.state.entities && this.state.entities.get
      ? (this.state.entities.get(raw)
        || (Number.isFinite(numeric) ? this.state.entities.get(numeric) : null))
      : null;
    if (live && live.alive !== false) return live;
    return getAsteroidFieldRock(this.state, Number.isFinite(numeric) ? numeric : raw);
  },

  _minerFieldRetargetSafe(job) {
    if (!job || job.kind !== NPC_JOB_KIND.MINER || job.corrupt) return false;
    if (job.phase === NPC_JOB_PHASE.COMMISSION) return true;
    if (job.routeIndex !== 0) return false;
    return job.phase === NPC_JOB_PHASE.APPROACH
      || job.phase === NPC_JOB_PHASE.UNLOAD
      || job.phase === NPC_JOB_PHASE.TRANSIT;
  },

  _fieldDepletionValue(fieldId) {
    const id = cleanFieldId(fieldId);
    const rec = id && this.state.fieldDepletion && this.state.fieldDepletion.fields
      ? this.state.fieldDepletion.fields[id]
      : null;
    return clamp(finite(rec && rec.depletion, 0), 0, 1);
  },

  _selectFreshMinerFieldTarget({ oldFieldId, oldAsteroidId, anchor, jobId, sectorId = null }) {
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    const now = finite(this.state && this.state.simTime, 0);
    const ax = anchor && Number.isFinite(anchor.x) ? anchor.x : 0;
    const az = anchor && Number.isFinite(anchor.z) ? anchor.z : 0;
    // One selection call reads each field's depletion / survey mark once, not
    // once per rock in that field. Both are pure reads of live state within
    // the call, so the memoized values are the values the per-rock reads saw.
    const depletionByField = new Map();
    const surveyedByField = new Map();
    const compareCandidates = (a, b) => ((a.surveyed == null) - (b.surveyed == null))
      || ((a.surveyed ?? a.depletion) - (b.surveyed ?? b.depletion))
      || (a.d2 - b.d2)
      || (a.fieldId < b.fieldId ? -1 : a.fieldId > b.fieldId ? 1 : 0)
      || (a.tie - b.tie)
      || String(a.asteroid.id).localeCompare(String(b.asteroid.id));
    // Only the head of the sorted order is observable (the spread picks among
    // the first four), so keep a running top-four under the exact comparator
    // instead of sorting every candidate in the belt.
    const best = [];
    forEachFieldRock(this.state, (asteroid) => {
      if (!asteroid || asteroid.type !== 'asteroid' || asteroid.alive === false || !asteroid.pos) return;
      if (oldAsteroidId != null && asteroid.id === oldAsteroidId) return;
      const data = asteroid.data || {};
      if (data.siteAnchored || data.respawnAt != null) return;
      const fieldId = cleanFieldId(data.fieldId);
      if (!fieldId || fieldId === oldFieldId) return;
      let depletion = depletionByField.get(fieldId);
      if (depletion === undefined) {
        depletion = this._fieldDepletionValue(fieldId);
        depletionByField.set(fieldId, depletion);
      }
      if (depletion >= NPC_MINER_SEAM_EXHAUSTED_DEPLETION) return;
      const dx = asteroid.pos.x - ax;
      const dz = asteroid.pos.z - az;
      // SF-078: a fresh survey mark is the crew's best reading of the field — measured
      // ground outranks unsurveyed ground, and marks rank by what they read.
      let surveyed;
      if (surveyedByField.has(fieldId)) {
        surveyed = surveyedByField.get(fieldId);
      } else {
        const mark = this._freshSurveyMark(sectorId, fieldId, now);
        surveyed = mark ? mark.depletion : null;
        surveyedByField.set(fieldId, surveyed);
      }
      const candidate = {
        asteroid,
        depletion,
        surveyed,
        d2: dx * dx + dz * dz,
        fieldId,
        tie: hash32(seed, 'miner-field-retarget', oldFieldId, jobId, fieldId, asteroid.id),
      };
      let at = best.length;
      while (at > 0 && compareCandidates(candidate, best[at - 1]) < 0) at--;
      if (at < 4) {
        best.splice(at, 0, candidate);
        if (best.length > 4) best.length = 4;
      }
    });
    if (!best.length) return null;
    // The four-rock spread keeps barges off one face — but when fresh marks exist the
    // shift relocates onto measured ground, so the spread pool is the surveyed head only.
    // Surveyed candidates sort ahead of unsurveyed ones, so the running head above is
    // exactly that pool's head and its surveyed count caps at the spread size.
    let spread = best.length;
    if (best[0].surveyed != null) {
      spread = 0;
      for (const candidate of best) if (candidate.surveyed != null) spread++;
    }
    const index = hash32(seed, 'miner-field-retarget-spread', oldFieldId, jobId) % spread;
    return best[index].asteroid;
  },

  // ── Helios starter field: one miner, one rock, the live beam ────────────────────────────
  // Traffic commissions a miner job only when the nearest rock is already a live entity. The
  // starter belt is mostly field-resident, so the barge keeps the label and never cuts. This
  // owner points that one hull at one starter rock and holds mining.applyMining for a bounded
  // slice of WORK. No second extractor, no heat shutdown, no site-anchored lock.
  _ensureHeliosStarterMiner() {
    const sectorId = this.state.world && this.state.world.currentSectorId;
    if (sectorId !== HELIOS_STARTER_SECTOR_ID) return;
    if (this._heliosStarterMinerRecordId) {
      const entry = this._byId()['job:' + this._heliosStarterMinerRecordId];
      const miner = entry && this.state.entities.get(entry.entityId);
      // The shift belongs to a living hull, not a once-per-session latch. A depleted face is
      // replaced at the home turn of the existing job; the return leg and its history survive.
      if (entry && miner && miner.alive !== false) {
        const cut = this._heliosCutWaypoint(entry.job);
        const face = this._starterRockForMinerJob(entry, cut);
        if (entry.heliosFacePending && !entry.control && !entry.towAssist && entry.job.phase !== NPC_JOB_PHASE.FLEE) {
          this._commissionHeliosStarterMiner(miner);
          return;
        }
        if (!face && (this._minerFieldRetargetSafe(entry.job) || cut?.authored === true)) {
          this._commissionHeliosStarterMiner(miner);
        } else if (!face && cut && !cut.authored && !entry.control && !entry.towAssist
          && entry.job.materialized === true && !entry.job.corrupt
          && entry.entityRef === miner && entry.entityId === miner.id
          && miner.type === 'ship' && miner.team === 2
          && miner.data?.worldRecordId === entry.worldRecordId && miner.data?.jobId === entry.job.id
          && ['helios_starter_cutter', 'helios_seam_miner'].includes(miner.data?.activityActorSlotId)
          && Number.isSafeInteger(miner.occupantGeneration) && miner.occupantGeneration > 0
          && entry.sectorId === HELIOS_STARTER_SECTOR_ID
          && ![miner.homeSectorId, miner.sectorId, miner.data?.homeSectorId, miner.data?.sectorId]
            .some(id => id && id !== HELIOS_STARTER_SECTOR_ID)
          && entry.job.routeIndex === cut.index && cut.index === 1
          && entry.job.route?.length === 2 && entry.job.route[0]?.pos && cut.waypoint?.pos
          && [entry.job.route[0].pos.x, entry.job.route[0].pos.z, cut.waypoint.pos.x, cut.waypoint.pos.z].every(Number.isFinite)
          && [NPC_JOB_PHASE.APPROACH, NPC_JOB_PHASE.WORK].includes(entry.job.phase)) {
          // A face knocked loose is no longer a seam. Do not stand at its old
          // mark, chase a different body, or finish extraction by timetable.
          // The same worker returns through its ordinary physical home leg;
          // only the existing safe home turn can commission another real face.
          entry.job.payload = { ...(entry.job.payload || {}), heliosUnworkedReturn: {
            version: 1, jobId: entry.job.id, loop: entry.job.loopCount,
          } };
          entry.job.phase = NPC_JOB_PHASE.RETURN;
          entry.job.progress = 0;
          entry.job.heading = Math.atan2(entry.job.route[0].pos.z - cut.waypoint.pos.z,
            entry.job.route[0].pos.x - cut.waypoint.pos.x);
          entry.heliosShiftStopped = true;
          miner.data.minerShiftActive = false;
        }
        return;
      }
      if (entry && entry.entityId == null) return; // residency will rebind this same worker
      this._heliosStarterMinerRecordId = null;
      this._heliosStarterRockId = null;
    }
    const candidates = [];
    forEachLivingWorldActor(this.state, (entity) => {
      if (isHeliosCuttingMiner(entity)) candidates.push(entity);
    });
    if (!candidates.length) return;
    // A traffic-staged cutter keeps the shift; the claim miner takes it only when no cutter rolled.
    const authored = (entity) => (entity.data.activityActorSlotId === HELIOS_SEAM_MINER_SLOT_ID ? 1 : 0);
    const remembered = entity => heliosFaceBinding(this._byId()['job:' + entity.data.worldRecordId]) ? 0 : 1;
    const priorCutter = entity => entity.data.activityActorSlotId === 'helios_starter_cutter' ? 0 : 1;
    candidates.sort((a, b) => remembered(a) - remembered(b) || priorCutter(a) - priorCutter(b) || authored(a) - authored(b)
      || String(a.data.worldRecordId).localeCompare(String(b.data.worldRecordId)));
    for (let i = 0; i < candidates.length; i++) {
      if (this._commissionHeliosStarterMiner(candidates[i])) return;
    }
  },

  _commissionHeliosStarterMiner(miner) {
    const recordId = miner.data.worldRecordId;
    const jobId = 'job:' + recordId;
    const existing = this._byId()[jobId];
    if (existing && existing.job && existing.job.kind !== NPC_JOB_KIND.MINER) return false;
    const binding = heliosFaceBinding(existing);
    if (existing?.job?.payload?.heliosWorkFace && !binding) return false;
    let remembered = null;
    if ((binding || existing?.heliosLegacyFaceUnbound) && !this._minerFieldRetargetSafe(existing.job)) {
      const cut = this._heliosCutWaypoint(existing.job);
      if (!cut || cut.authored || existing.entityRef !== miner || existing.entityId !== miner.id
        || miner.data.jobId !== existing.job.id || miner.data.worldRecordId !== existing.worldRecordId
        || existing.job.materialized !== true || existing.job.corrupt || existing.control || existing.towAssist
        || miner.type !== 'ship' || miner.team !== 2
        || !Number.isSafeInteger(miner.occupantGeneration) || miner.occupantGeneration < 1
        || !isHeliosCuttingMiner(miner)
        || [miner.homeSectorId, miner.sectorId, miner.data.homeSectorId, miner.data.sectorId]
          .some(id => id && id !== HELIOS_STARTER_SECTOR_ID)) return false;
      if (!miner.data.activityActorSlotId) {
        miner.data.activityActorSlotId = 'helios_starter_cutter';
        syncEntityActivitySlotMembership(this.state && this.state.entityIndex, miner);
        requestActivityReclassify(this.state, miner);
      }
      // Numeric field ids are regenerated by Continue. Resolve the persisted
      // resource identity, never the nearest rock or a reused numeric occupant.
      let matches = 0;
      if (binding) forEachFieldRock(this.state, rock => {
        if (heliosFaceKey(rock) === binding.identityKey) { remembered = rock; matches++; }
      });
      if (matches !== 1 || !starterRockMineable(remembered) || heliosClaimAwaitingWitness(this.state, remembered)) {
        this._heliosStarterMinerRecordId = recordId;
        this._heliosStarterRockId = null;
        miner.data.minerShiftRockId = null;
        miner.data.minerShiftActive = false;
        existing.heliosFacePending = false;
        return true; // the same worker takes its guarded empty home turn next tick
      }
      const live = this._promoteStarterRock(remembered);
      if (!live) {
        this._heliosStarterMinerRecordId = recordId;
        this._heliosStarterRockId = remembered.id;
        existing.heliosFacePending = true;
        miner.data.minerShiftActive = false;
        return true; // admission can retry; no replacement or work time is spent
      }
      remembered = live;
      // This is the same resource under its new presentation id, not a retarget.
      cut.waypoint.id = 'field:' + remembered.id;
      cut.waypoint.pos = { x: remembered.pos.x, z: remembered.pos.z };
    }
    let rock = remembered || (existing && existing.job && existing.worldRecordId === this._heliosStarterMinerRecordId
      ? this._starterRockForMinerJob(existing) : null);
    const authoredFace = existing && existing.job ? this._heliosCutWaypoint(existing.job) : null;
    if (!rock) rock = this._pickHeliosStarterRock((authoredFace && authoredFace.waypoint.pos) || miner.pos || { x: 0, z: 0 });
    if (!rock) return false;
    const live = this._promoteStarterRock(rock);
    if (!live) return false;
    if (existing && existing.job) {
      if (!this._pointMinerJobAtRock(existing, live)) return false;
    } else {
      const home = this._heliosStationPos() || {
        x: miner.pos.x, z: miner.pos.z,
      };
      const assigned = this.assign(miner, {
        kind: NPC_JOB_KIND.MINER,
        sectorId: HELIOS_STARTER_SECTOR_ID,
        route: [
          { id: 'home:station_helios', pos: { x: home.x, z: home.z }, label: 'Refinery' },
          { id: 'field:' + live.id, pos: { x: live.pos.x, z: live.pos.z }, label: 'Belt' },
        ],
      });
      if (!assigned) return false;
    }
    this._heliosStarterMinerRecordId = recordId;
    this._heliosStarterRockId = live.id;
    const entry = this._byId()[jobId];
    if (entry) {
      entry.heliosShiftStopped = false;
      entry.heliosFacePending = false;
      entry.heliosLegacyFaceUnbound = false;
      const cut = this._heliosCutWaypoint(entry.job), identityKey = heliosFaceKey(live);
      if (cut && !cut.authored && identityKey) entry.job.payload = { ...(entry.job.payload || {}),
        heliosWorkFace: { version: 1, jobId, worldRecordId: recordId, identityKey } };
    }
    miner.data.minerShiftRockId = live.id;
    if (!miner.data.activityActorSlotId) miner.data.activityActorSlotId = 'helios_starter_cutter';
    syncEntityActivitySlotMembership(this.state && this.state.entityIndex, miner);
    requestActivityReclassify(this.state, miner);
    return true;
  },

  _heliosStationPos() {
    let pos = null;
    forEachLivingWorldActor(this.state, (entity) => {
      if (pos || !entity || entity.type !== 'station' || !entity.pos) return;
      const id = entity.data && (entity.data.stationId || entity.data.id);
      if (id === 'station_helios') pos = { x: entity.pos.x, z: entity.pos.z };
    });
    return pos;
  },

  _pickHeliosStarterRock(anchor) {
    const ax = anchor && Number.isFinite(anchor.x) ? anchor.x : 0;
    const az = anchor && Number.isFinite(anchor.z) ? anchor.z : 0;
    let best = null;
    forEachFieldRock(this.state, (rock) => {
      if (!starterRockMineable(rock) || heliosClaimAwaitingWitness(this.state, rock)) return;
      const dx = rock.pos.x - ax;
      const dz = rock.pos.z - az;
      const d2 = dx * dx + dz * dz;
      const id = String(rock.id);
      if (!best || d2 < best.d2 || (d2 === best.d2 && id < best.id)) best = { rock, d2, id };
    });
    return best && best.rock;
  },

  _starterRockForMinerJob(entry, field = this._heliosCutWaypoint(entry?.job)) {
    if (!field || (!field.authored && entry.heliosLegacyFaceUnbound)) return null;
    // Authored claim marks keep their catalog id and transient live binding.
    // Ordinary faces additionally verify the durable resource identity across Continue.
    const rock = field.authored
      ? (entry.worldRecordId === this._heliosStarterMinerRecordId && this._heliosStarterRockId != null
        && this.state.entities && this.state.entities.get
        ? this.state.entities.get(this._heliosStarterRockId) : null)
      : this._asteroidForFieldWaypoint(field.waypoint);
    const binding = !field.authored && heliosFaceBinding(entry);
    if (!field.authored && entry.job.payload?.heliosWorkFace
      && (!binding || heliosFaceKey(rock) !== binding.identityKey)) return null;
    return starterRockMineable(rock) && !heliosClaimAwaitingWitness(this.state, rock) ? rock : null;
  },

  /** The cutting stop of a Helios miner: a `field:` waypoint, or the authored claim's ore face. */
  _heliosCutWaypoint(job) {
    const field = this._fieldWaypointForMinerJob(job);
    if (field) { field.authored = false; return field; }
    if (!job || job.kind !== NPC_JOB_KIND.MINER || !Array.isArray(job.route)) return null;
    for (let index = 0; index < job.route.length; index++) {
      const waypoint = job.route[index];
      if (waypoint && typeof waypoint.targetRef === 'string' && waypoint.targetRef.startsWith('field:')
        && waypoint.pos) return { index, waypoint, authored: true };
    }
    return null;
  },

  _promoteStarterRock(rock) {
    if (!rock) return null;
    const live = promoteAsteroidFieldRock(this.state, rock.id, this.helpers, 'npc-mine');
    return starterRockMineable(live) ? live : null;
  },

  _pointMinerJobAtRock(entry, rock) {
    const field = this._heliosCutWaypoint(entry && entry.job);
    if (!field || !field.waypoint || !rock || !rock.pos) return false;
    if (field.authored) {
      // Same claim, same mark id: only the cut point follows the live face, in any phase.
      field.waypoint.pos = { x: rock.pos.x, z: rock.pos.z };
      return true;
    }
    const id = 'field:' + rock.id;
    if (field.waypoint.id === id) return true;
    if (!this._minerFieldRetargetSafe(entry.job)) return false;
    field.waypoint.id = id;
    field.waypoint.label = 'Belt';
    field.waypoint.pos = { x: rock.pos.x, z: rock.pos.z };
    delete field.waypoint.targetRef;
    return true;
  },

  _holdHeliosStarterMinerBeam(entry, entity, step) {
    if (!this._heliosStarterMinerRecordId
      || !entry || entry.worldRecordId !== this._heliosStarterMinerRecordId
      || !entity || !entity.data) return;
    const stop = () => { entity.data.minerShiftActive = false; };
    if (entry.heliosShiftStopped || !(step > 0)) { stop(); return; }
    const job = entry.job;
    if (!job || job.corrupt || job.phase !== NPC_JOB_PHASE.WORK) { stop(); return; }
    const workS = Math.max(finite(job.workS, NPC_MINER_BASE_WORK_S), 1e-3);
    if (finite(job.progress, 0) >= HELIOS_STARTER_MINER_SHIFT_S / workS) { stop(); return; }
    const rock = this.state.entities && this.state.entities.get
      ? this.state.entities.get(this._heliosStarterRockId)
      : null;
    if (!starterRockMineable(rock) || heliosClaimAwaitingWitness(this.state, rock)) {
      entry.heliosShiftStopped = true;
      stop();
      return;
    }
    const mining = this.registry && this.registry.get && this.registry.get('mining');
    if (!mining || typeof mining.applyMining !== 'function') { stop(); return; }
    const beam = ensureHeliosMinerBeam(entity);
    if (Math.hypot(entity.pos.x - rock.pos.x, entity.pos.z - rock.pos.z)
      > beam.range + (rock.radius || 0)) { stop(); return; }
    mining.applyMining(rock.id, beam.dps || BEAM_MK1.dps, step, entity.id);
    entry.heliosBeamS = (entry.heliosBeamS || 0) + step;
    entity.data.minerShiftBeamS = entry.heliosBeamS;
    entity.data.minerShiftActive = true;
    entity.data.minerShiftRockId = rock.id;
    if (!entity.data.shiftReason) {
      entity.data.shiftReason = HELIOS_STARTER_MINER_REASON;
      if (!entity.data.gimmick) entity.data.gimmick = HELIOS_STARTER_MINER_REASON;
    }
  },

  // ── per-tick drive ───────────────────────────────────────────────────────────────────────────
  update(dt, state) {
    if (state) this.state = state;
    const threatQueries = this._threatQueries
      || (this._threatQueries = this._createThreatQueryService());
    if (this._threatQueryState !== this.state) {
      this._threatQueryState = this.state;
      this._lastThreatQueryTick = null;
      this._threatQueryDirty = true;
    }
    threatQueries.setState(this.state).begin();
    if (this.state.mode !== 'flight') {
      threatQueries.execute();
      this._lastThreatQueryTick = null;
      this._threatQueryDirty = true;
      return; // scenery only matters in flight (mirrors traffic)
    }
    stepCeresWorkfleet(this,dt);
    stepCeresAnchorWinching(this,dt);
    stepCeresNinthMouth(this,dt);
    stepLanternWard(this,dt);
    this._stepPlayerTenderDispatch(dt);
    this._stepOncallTenderReturn();
    this._stepYardPending();
    this._stepCrewResponse(dt);
    this._scanCrewCasualties();
    this._stepTowAssists();
    // The Ceres discovery sweeps poll the whole living-actor set. Latency-sensitive arrivals already
    // trigger adoption through wreckEcology:spawned directly, and entity spawn/kill events dirty the
    // sweep, so between events a 60 Hz poll only re-confirms an unchanged answer. Poll on the
    // deterministic sim clock at the tow-scan cadence instead.
    const ceresSweepT = finite(this.state.simTime, 0);
    const lastCeresSweepT = this._ceresSweepLastSimT;
    if (this._ceresSweepDirty === true
      || !Number.isFinite(lastCeresSweepT)
      || ceresSweepT < lastCeresSweepT
      || ceresSweepT - lastCeresSweepT >= NPC_TOW_SCAN_INTERVAL_S) {
      this._ceresSweepDirty = false;
      this._ceresSweepLastSimT = ceresSweepT;
      this._adoptScavengerTractors();
      this._stampCeresPirateInterceptCues();
    }
    // Job-owned persistence invariant: a durable worker keeps flags.persistent only while it
    // holds a job or another owner anchors it. Stamps outlive jobs through every job-loss path
    // (sector despawn, convoy-cap refusal, restore-adopt — not just release), so normalize on a
    // slow sim-clock sweep rather than chase each writer.
    const persistSweepT = finite(this.state.simTime, 0);
    const lastPersistSweepT = this._persistSweepLastSimT;
    if (!Number.isFinite(lastPersistSweepT)
      || persistSweepT < lastPersistSweepT
      || persistSweepT - lastPersistSweepT >= JOB_PERSIST_SWEEP_INTERVAL_S) {
      this._persistSweepLastSimT = persistSweepT;
      this._sweepJobOwnedPersistence();
      this._reconcileStaleJobRecordPins();
    }
    this._ensureHeliosStarterMiner();
    const byId = this._byId();
    const ids = this._jobIdList(byId);
    const step = Math.max(0, finite(dt, 0));
    const simT = finite(this.state.simTime, 0);
    this._expireHeaveToLease(simT);
    // Lived vignettes do not need a job hull. A quiet sector still gets an egg.
    // Errands stay below the empty-bag return: there is nobody to choreograph.
    tickLivedVignettes(this);
    if (ids.length === 0) {
      threatQueries.execute();
      this._lastThreatQueryTick = null;
      this._threatQueryDirty = true;
      return; // strict no-op for the job bag when no jobs exist
    }

    const currentSector = (this.state.world && this.state.world.currentSectorId) || null;
    this._processMinerFieldDepletionRetargets(step, simT);

    const tick = Number(this.state.tick);
    const lastThreatQueryTick = this._lastThreatQueryTick;
    let shouldQueryThreats = this._threatQueryDirty !== false
      || !Number.isFinite(tick)
      || !Number.isFinite(lastThreatQueryTick)
      || tick < lastThreatQueryTick
      || tick - lastThreatQueryTick >= THREAT_QUERY_INTERVAL_TICKS;
    // Only validate remembered threats on ticks that would reuse a previous result.
    if (!shouldQueryThreats) {
      for (let index = 0; index < ids.length; index++) {
        const entry = byId[ids[index]];
        if (!entry || entry.job?.phase !== NPC_JOB_PHASE.FLEE || entry.threatId == null) continue;
        const remembered = this.state.entities && this.state.entities.get(entry.threatId);
        const observer = entry.entityId != null && this.state.entities
          ? this.state.entities.get(entry.entityId) : null;
        if (!this._isJobThreat(remembered, observer)) {
          shouldQueryThreats = true;
          break;
        }
      }
    }
    let threatRequests = EMPTY_THREAT_REQUESTS;
    let rotated = null;
    if (shouldQueryThreats) {
      // Civilian flight remains a 60 Hz writer. Only its coarse threat sensor is sampled at 15 Hz,
      // on the deterministic fixed-step clock; entity churn bypasses the cadence above.
      const threatIds = currentSector === CERES_ACTIVITY_SECTOR_ID || ids.length <= NEAR_WORK_TOKEN_BUDGET
        ? ids
        : takeNearWorkSlice(this.state, 'npcJobs', ids, (id) => id);
      for (let index = 0; index < threatIds.length; index++) {
        const jobId = threatIds[index];
        const entry = byId[jobId];
        if (!entry || !entry.job || entry.entityId == null) continue;
        const entity = this.state.entities && this.state.entities.get(entry.entityId);
        if (!entity || !entity.alive || !entity.pos) continue;
        if (entry.control || entry.job.corrupt || entry.job.phase === NPC_JOB_PHASE.COMPLETE) continue;
        threatQueries.request(
          jobId,
          entity.id,
          entity.pos.x,
          entity.pos.z,
          entry.job.phase === NPC_JOB_PHASE.FLEE ? RESUME_RADIUS : FLEE_RADIUS,
        );
      }
      threatRequests = threatQueries.execute();
      // A budgeted slice is in rotating stable-id order. Deliver those results
      // by job id while preserving insertion order for all flight writers.
      if (threatIds !== ids) {
        rotated = this._rotatedThreats || (this._rotatedThreats = new Map());
        rotated.clear();
        for (const request of threatRequests) rotated.set(request.requestId, request);
      }
      this._lastThreatQueryTick = Number.isFinite(tick) ? tick : null;
      this._threatQueryDirty = false;
    }
    let threatRequestIndex = 0;
    armLaneErrands(this, simT);

    for (let index = 0; index < ids.length; index++) {
      const jobId = ids[index];
      let threatRequest = rotated ? rotated.get(jobId) : threatRequests[threatRequestIndex];
      if (!rotated && threatRequest) {
        if (threatRequest.requestId === jobId) threatRequestIndex++;
        else threatRequest = null;
      }

      const entry = byId[jobId];
      if (!entry || !entry.job) { delete byId[jobId]; this._invalidateJobIds(); continue; }

      if (entry.entityId == null) {
        // Virtualized: try to re-link if its hull has rematerialized in the current sector.
        if (entry.sectorId === currentSector) this._tryRelink(entry, simT);
        continue;
      }

      const entity = this.state.entities && this.state.entities.get(entry.entityId);
      if (!entity || !entity.alive) {
        // Hull vanished without a sector demote (destroyed / despawned) → the job ends with it.
        this.release(jobId);
        continue;
      }

      // A physically disabled drive cannot complete work merely because the threat left.
      // Combat owns the capability; keep the same kernel interruption until it is restored.
      if (!entry.control && this._crewDriveState(entity.id) === true) {
        if (entry.job.phase !== NPC_JOB_PHASE.FLEE) this.interruptJob(jobId, { entityId: null });
        entry.lastAdvanceSimT = simT;
        this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
        continue;
      }

      // PQ-019B control lease: while an external owner holds this hull, THIS system writes no
      // movement intent for it, so there is still exactly one intent writer per hull per tick. The
      // kernel keeps advancing regardless — suspending `advance` would stop the job's clock and
      // break the offscreen≈onscreen convergence proof, and the job's own schedule did not pause
      // just because a patrol got pulled onto an intercept.
      const claimedBeforeAdvance = !!entry.control;
      const prospecting = !!entry.job.payload?.prospectorField;

      // Threat → flee interrupt / clear → resume (kernel-owned; we only drive the hull). The
      // civilian flee reflex writes job phase, so it must not fight the controller either.
      if (!claimedBeforeAdvance && threatRequest && threatRequest.sourceEntityId === entity.id) {
        this._reconcileThreatResult(entry, this._threatResultWithWantedPlayer(threatRequest));
      }

      // Materialized advance: one tick of dt. lastAdvanceSimT tracks global time for re-entry math.
      const starterMiner = entry.worldRecordId === this._heliosStarterMinerRecordId;
      const starterRock = starterMiner && entry.job.phase === NPC_JOB_PHASE.WORK
        ? this._starterRockForMinerJob(entry) : null;
      const pendingHeliosFace = starterMiner && !claimedBeforeAdvance && !entry.towAssist
        && entry.heliosFacePending && heliosFaceBinding(entry)
        && (entry.job.phase === NPC_JOB_PHASE.APPROACH || entry.job.phase === NPC_JOB_PHASE.WORK);
      const approachingSeam = !claimedBeforeAdvance && starterRock && entity.pos
        && Math.hypot(entity.pos.x - starterRock.pos.x, entity.pos.z - starterRock.pos.z)
          > BEAM_MK1.range + (starterRock.radius || 0);
      const activeFace = starterRock && finite(entry.job.progress, 0)
        < HELIOS_STARTER_MINER_SHIFT_S / Math.max(finite(entry.job.workS, NPC_MINER_BASE_WORK_S), 1e-3)
        ? starterRock : null;
      const cuttingCourtesy = starterMiner && stepHeliosCuttingCourtesy(this, entry, entity, activeFace, step);
      const sharedCut = starterMiner && stepHeliosSharedCut(this, entry, entity, activeFace, cuttingCourtesy);
      // A controller borrows steering, not a completed pickup. Retain the physical clock gate
      // while leased; the existing claimed checks below still leave its intent untouched.
      const sweeper = isScrapSweeperJob(entry, entity);
      const sweeperJob = sweeper && entry.job;
      const sweeperSeeking = sweeper && !sweeperJob.payload.extracted && !sweeperJob.payload.sourceUnavailable;
      const sweeperTarget = sweeperSeeking ? resolveSweeperPickup(this.state, entry) : null;
      if (sweeper && sweeperJob.phase !== NPC_JOB_PHASE.FLEE
        && ![NPC_JOB_PHASE.RETURN, NPC_JOB_PHASE.UNLOAD].includes(sweeperJob.phase)
        && !(sweeperJob.phase === NPC_JOB_PHASE.APPROACH && sweeperJob.routeIndex === 0)
        && (sweeperJob.payload.extracted || (sweeperSeeking && !sweeperTarget))) {
        // The job kernel returns only after real pickup acceptance or a lost booking.
        if (!sweeperJob.payload.extracted) sweeperJob.payload.sourceUnavailable = true;
        sweeperJob.routeIndex = 1;
        sweeperJob.phase = NPC_JOB_PHASE.RETURN;
        sweeperJob.progress = 0;
      }
      const salvorTarget = !claimedBeforeAdvance && !sweeperSeeking && this.helpers.traffic?.salvorWorkTarget?.(entry, entity);
      if (salvorTarget?.intakeRetry && entry.job.payload?.salvageIntakeWait?.status === 'awaiting-intake') {
        const retry = salvorTarget.intakeRetry;
        const wait = entry.job.payload.salvageIntakeWait;
        if (retry.manifestId === wait.manifestId && retry.generation === wait.generation) {
          // This owner changes the job plan; traffic only quoted an existing real buyer.
          entry.job.route[0] = { id: `yard:${retry.stationId}`, pos: { ...salvorTarget.pos }, label: 'Salvage intake' };
          entry.job.routeIndex = 1;
          entry.job.phase = NPC_JOB_PHASE.RETURN;
          entry.job.progress = 0;
          wait.status = 'returning-to-intake';
          wait.stationId = retry.stationId;
        }
      }
      const tallyTarget = isTallyPassageJob(entry.job) && claimedBeforeAdvance
        ? { blocked: true } : tallyPassageTarget(this, entry, entity);
      const cinderglassTarget = cinderglassJobTrafficTarget(this.state, entry, entity);
      const physicalTarget = cinderglassTarget || salvorTarget || tallyTarget || (!claimedBeforeAdvance && ((prospecting && this._prospectorWorkTarget(entry, entity)) || pallasSeamTarget(this, entry, entity)
        || this._ceresTenderPhysicalTarget(entry, entity) || this._livingAdventureWorkTarget(entry, entity)));
      // A terminal or unprovable source cannot be replaced by a similar rock.
      if (prospecting && physicalTarget?.lost && !claimedBeforeAdvance && !entry.towAssist) {
        this.release(jobId);
        if (this.state.entities?.get(entity.id) === entity && entity.alive !== false) {
          entity.data.jobPhase = 'source_unavailable';
        }
        continue;
      }
      // The settle test is relative to the target: a hull riding a drifting rock at matching
      // velocity IS arrived, even though its world-frame speed stays at belt drift.
      // A cutter's commission is paperwork at the pad, not a docking manoeuvre; the seam face and
      // the unload berth are the stops that need the hull physically there.
      // Pallas keeps its ordinary job suspended during the finite paired passage.
      // This target is authenticated by the traffic owner; it never advances a cargo timetable.
      const pallasTarget = !claimedBeforeAdvance && this.helpers.traffic?.pallasWorkTarget?.(entry, entity);
      const physicalPose = physicalTarget?.workPose || entity;
      const holdingForArrival = cinderglassTarget ? (!cinderglassTarget.settled || cinderglassTarget.held || cinderglassTarget.blocked) : tallyTarget ? (tallyTarget.blocked || tallyTarget.holdClock || (!tallyTarget.moving && !tallyTarget.reached))
        : (pallasTarget || physicalTarget?.blocked || physicalTarget?.ready === false
          || (physicalTarget
            && ![NPC_JOB_PHASE.TRANSIT, NPC_JOB_PHASE.RETURN].includes(entry.job.phase)
            && !(entry.job.phase === NPC_JOB_PHASE.COMMISSION && this._heliosStarterMinerRecordId != null
              && entry.worldRecordId === this._heliosStarterMinerRecordId)
            && (physicalTarget.settled === false
              || Math.hypot(physicalPose.pos.x - physicalTarget.pos.x, physicalPose.pos.z - physicalTarget.pos.z) > physicalTarget.reach
              || Math.hypot((physicalPose.vel?.x || 0) - (physicalTarget.vel?.x || 0),
                (physicalPose.vel?.z || 0) - (physicalTarget.vel?.z || 0)) > 8)));
      // Opt-in physical arrival: the retained native body, not the virtual
      // itinerary clock, must settle at its final waypoint before work starts.
      const arrivalPolicy=entry.job.payload?.requirePhysicalArrival;
      const arrivalWaypoint=entry.job.route?.[entry.job.routeIndex];
      const arrivalNative=arrivalPolicy && this.registry?.get?.('physics')?._sg02?.records?.get?.(entity.id);
      const waitingForPhysicalArrival=!!arrivalPolicy && entry.job.phase===NPC_JOB_PHASE.APPROACH
        && entry.job.routeIndex===entry.job.route.length-1 && (
          !arrivalWaypoint || arrivalNative?.entity!==entity || !arrivalNative.body
          || arrivalNative.body.isValid?.()===false || !physicsBodyNativeReady(entity)
          || ![entity.pos?.x,entity.pos?.z,entity.vel?.x,entity.vel?.z,arrivalWaypoint.pos?.x,arrivalWaypoint.pos?.z].every(Number.isFinite)
          || !Number.isFinite(arrivalPolicy.reach) || arrivalPolicy.reach<=0 || arrivalPolicy.reach>100
          || !Number.isFinite(arrivalPolicy.maxSpeed) || arrivalPolicy.maxSpeed<=0 || arrivalPolicy.maxSpeed>20
          || Math.hypot(entity.pos.x-arrivalWaypoint.pos.x,entity.pos.z-arrivalWaypoint.pos.z)>arrivalPolicy.reach
          || Math.hypot(entity.vel?.x||0,entity.vel?.z||0)>arrivalPolicy.maxSpeed);
      // SF-080: a queued berth wait is the same class of bounded physical hold — the hull waits
      // out the line at a real position, so the kernel clock waits with it (no work at distance).
      // Leased hulls keep their clock: their owner drives, we never gate a controller's route.
      if (claimedBeforeAdvance) {
        entry.berthHold = false;
        entry.berthHoldPoint = null;
      } else {
        this._updateBerthHold(entry, entity, simT);
      }
      // SF-081: a close pass at a working bench braces the crew — a bounded work pause, not a
      // threat interrupt (that lives on the damage/proximity seams and stays untouched here).
      if (!claimedBeforeAdvance) this._updateCloseCall(entry, entity, simT);
      const braced = !claimedBeforeAdvance && entry.closeCallUntil != null && simT < entry.closeCallUntil;
      if (step > 0 && !(prospecting && (claimedBeforeAdvance || entry.towAssist))
        && !sweeperTarget && !approachingSeam && !holdingForArrival && !waitingForPhysicalArrival && !entry.berthHold && !braced && !cuttingCourtesy && !sharedCut && !pendingHeliosFace
        && entry.job.phase !== NPC_JOB_PHASE.COMPLETE) {
        advance(entry.job, cinderglassTarget ? cinderglassJobTrafficDt(entry.job, cinderglassTarget, step)
          : tallyAdvanceDt(entry.job, tallyTarget, salvorTarget ? Math.min(step, 0.1) : step), this._sink);
      }

      // An owner intent is synchronous and may invoke Continue/New Game while advance() is still on
      // this stack. Never timestamp, release, or drive an entry/entity captured from the old run.
      // Exact object identity matters: restored jobs and hulls may legitimately reuse both stable and
      // numeric ids. Re-read control after the sink as an external owner may also claim in-place.
      const currentEntry = this.state.npcJobs?.byId?.[jobId];
      const currentEntity = this.state.entities && this.state.entities.get(entry.entityId);
      if (currentEntry !== entry
        || currentEntity !== entity
        || entry.entityId !== entity.id
        || !entity.data
        || entity.data.jobId !== jobId) return;
      entry.lastAdvanceSimT = simT;
      entity.data.jobPhase = entry.job.phase;
      entity.data.jobProgress = Number.isFinite(entry.job.progress) ? entry.job.progress : 0;
      const claimed = !!entry.control;
      if (!claimed) this._holdHeliosStarterMinerBeam(entry, entity, cuttingCourtesy || sharedCut || pendingHeliosFace ? 0 : step);
      if (!claimed) stepPallasSeamCut(this, entry, entity, step);

      // A tug's load is a real attachment owned by the combat/physics authority. Bind it only after
      // the finite freight job has left loading, and never while a controller lease owns the hull.
      // The movement writer below remains the sole intent producer; SG-02 pulls the target body.
      if (!claimed && !isScrapSweeperJob(entry, entity) && entry.job.phase !== NPC_JOB_PHASE.COMPLETE) {
        this._tryAttachOccupationalLine(entry, entity, simT);
      }

      // Terminal hauler: hand the hull back to its ambient stepper (ruling 5: job ends with entity).
      // NOT while leased: dropping the entry here would delete `data.jobId`, the ambient stepper
      // would adopt the hull, and it would be written by two owners at once. The lease outlives the
      // job; `releaseControl` completes the handback.
      if (entry.job.phase === NPC_JOB_PHASE.COMPLETE && !claimed) { this.release(jobId); continue; }

      if (cinderglassTarget?.held) this._driveLivingAdventureWorker(entry, entity, cinderglassTarget);
      else if (!claimed) this._drive(entry, entity);
      // The finite paired passage owns the same movement channel as seam work. Do not let
      // an ambient errand overwrite its authenticated hold/formation after _drive.
      if (!claimed && !isTallyPassageJob(entry.job) && !(pallasTarget && pallasShiftOwnsMovement(this.state, entry, entity))
        && !cinderglassTarget && !entry.job.payload?.salvageIntakeWait && !isScrapSweeperJob(entry, entity) && !prospecting
        && !pallasSeamRole(this.state, entity) && !(entry.nearMissSwerve && this._nearMissSwerving(entry, simT))) {
        applyLaneErrandIntent(this, entry, entity, simT);
      }
    }
  },

  _writeIntent(entity, moveX, moveZ, boost, aimAngle, brake = false, claimId) {
    return submitRouteIntent(this.state, this.helpers, entity, moveX, moveZ, boost, aimAngle, brake === true, 'job', claimId);
  },

  _ceresRealTargetWaypoint(job) {
    if (!job || !Array.isArray(job.route) || !Number.isInteger(job.routeIndex)) return null;
    let index = job.routeIndex;
    if (job.phase === NPC_JOB_PHASE.TRANSIT || job.phase === NPC_JOB_PHASE.RETURN) {
      // Mirrors the kernel's own targetIndex(): miner, salvor and tender are all two-point shuttles
      // that toggle between their endpoints, so the leg in progress heads for the OTHER waypoint.
      if (job.kind === NPC_JOB_KIND.MINER || job.kind === NPC_JOB_KIND.SALVOR
        || job.kind === NPC_JOB_KIND.TENDER) {
        index = job.routeIndex === 0 ? 1 : 0;
      } else if (job.kind === NPC_JOB_KIND.HAULER) {
        index = job.routeIndex + 1;
      } else {
        return null;
      }
    }
    return index >= 0 && index < job.route.length ? job.route[index] : null;
  },

  // The authenticated ordinary refinery service owns FlightV3, not ambient loiter AI.
  // Reuse its existing lifecycle-bound actor/entry/route authority. External leases
  // deliberately yield this guard to their own controllers (including crew rescue).
  _ceresTenderOwnsFlight(entity) {
    if (!entity || this.state.world?.currentSectorId !== CERES_ACTIVITY_SECTOR_ID) return false;
    const binding = this._ensureCeresRealTargetAuthority().bindings.find(candidate => candidate.actorRef === entity)
      || this._ceresRealTargetActorBinding(entity.data?.worldRecordId);
    if (!binding || binding.spec.actorSlotId !== 'ceres_refinery_tender'
      || binding.actorAmbiguous) return false;
    const entry = this._byId()[binding.jobId];
    // An unrelated impostor cannot revoke the genuine actor's retained authority.
    if (entity !== binding.actorRef && !(entry && entity.id === entry.entityId
      && this.state.entities?.get(entry.entityId) === entity)) return false;
    if (!this._hasExactCeresRealTargetRetainedActor(binding, entry, entity)
      || binding.actorGeneration !== entity.occupantGeneration) {
      this._clearCeresRealTargetsForJob(binding.jobId, true);
      return false;
    }
    if (!this._hasExactCeresRealTargetRetainedRoute(binding, entry)) {
      this._clearCeresRealTargetsForJob(binding.jobId, false);
      return false;
    }
    return !entry.control && entry.job.phase !== NPC_JOB_PHASE.COMPLETE;
  },

  // A real service stop, shared by steering and the existing physical-arrival gate.
  // The kernel keeps its clock/progress; only arrival-dependent phases wait for the hull.
  _ceresTenderPhysicalTarget(entry, entity) {
    if (!this._ceresTenderOwnsFlight(entity) || this._byId()[entity.data.jobId] !== entry
      || entry.job.phase === NPC_JOB_PHASE.FLEE) return null;
    const waypoint = this._ceresRealTargetWaypoint(entry.job);
    if (!waypoint?.pos) return null;
    const binding = this._currentCeresRealTargetBinding(entry, entity);
    if (binding) {
      const client = binding.targetRef;
      const dx = entity.pos.x - client.pos.x, dz = entity.pos.z - client.pos.z;
      const distance = Math.hypot(dx, dz);
      const standoff = Math.max(binding.spec.standoffWU,
        Math.max(0, entity.radius || 0) + Math.max(0, client.radius || 0) + 12);
      const ux = distance > .0001 ? dx / distance : Math.cos(entity.rot || 0);
      const uz = distance > .0001 ? dz / distance : Math.sin(entity.rot || 0);
      return { pos: { x: client.pos.x + ux * standoff, z: client.pos.z + uz * standoff },
        vel: client.vel, reach: 2 };
    }
    // A missing client still has its authored fallback; no immortal stalled service job.
    return { pos: waypoint.pos, reach: 2 };
  },

  _currentCeresRealTargetBinding(entry, entity) {
    if (this.state.world?.currentSectorId !== CERES_ACTIVITY_SECTOR_ID) return null;
    const authority = this._ensureCeresRealTargetAuthority();
    let observedJobId = null;
    for (const binding of authority.bindings) {
      if (this._byId()[binding.jobId] === entry
        || binding.entryRef === entry || binding.terminalEntryRef === entry
        || binding.actorRef === entity || binding.terminalActorRef === entity) {
        observedJobId = binding.jobId;
        break;
      }
    }

    // Validate every retained object before asking whether the current phase has an applicable
    // waypoint. Otherwise an empty/out-of-range/replaced route (or a same-key entry wrapper) can
    // early-return while leaving authority that springs back to life when equal values are restored.
    // The job id is the immutable binding key; mutable entry/world-record scalars cannot bypass this
    // invalidation. Route-only loss preserves strict terminal cleanup identity, while any actor,
    // entry, job, or data replacement consumes both movement and terminal authority.
    if (!observedJobId) return null;
    let retainedMovement = false;
    for (const binding of authority.bindings) {
      if (binding.jobId !== observedJobId) continue;
      const hasTerminalAuthority = !!(binding.terminalEntryRef || binding.terminalJobRef
        || binding.terminalActorRef || binding.terminalActorDataRef);
      if (hasTerminalAuthority
        && !this._hasExactCeresRealTargetTerminalIdentity(binding, entry, entity)) {
        this._clearCeresRealTargetsForJob(observedJobId, true);
        return null;
      }
      if (!this._hasCeresRealTargetMovementAuthority(binding)) continue;
      retainedMovement = true;
      if (!hasTerminalAuthority
        || !this._hasExactCeresRealTargetRetainedActor(binding, entry, entity)) {
        this._clearCeresRealTargetsForJob(observedJobId, true);
        return null;
      }
      if (!this._hasExactCeresRealTargetRetainedRoute(binding, entry)) {
        this._clearCeresRealTargetsForJob(observedJobId, false);
        return null;
      }
    }
    if (!retainedMovement) return null;

    const job = entry && entry.job;
    const waypoint = this._ceresRealTargetWaypoint(job);
    if (!waypoint) return null;
    for (const binding of authority.bindings) {
      if (binding.jobId !== observedJobId || binding.entryRef !== entry
        || binding.jobRef !== job || binding.actorRef !== entity
        || binding.actorDataRef !== entity.data || binding.routeRef !== job.route
        || job.phase === NPC_JOB_PHASE.COMPLETE || binding.waypointRef !== waypoint
        || binding.ambiguous || waypoint.id !== binding.spec.waypointId
        || waypoint.targetRef !== binding.spec.targetRef) continue;
      const target = binding.targetRef;
      if (!target || binding.targetDataRef !== target.data
        || !this._isCeresRealTargetCandidate(binding, target)) {
        binding.targetRef = null;
        binding.targetDataRef = null;
        binding.targetMatches = 0;
        binding.ambiguous = false;
        binding.targetAmbiguous = false;
        binding.targetAmbiguousRefs = null;
        continue;
      }
      return binding;
    }
    return null;
  },

  _tryDriveCeresRealTarget(entry, entity) {
    const binding = this._currentCeresRealTargetBinding(entry, entity);
    if (!binding || !entity.pos || !Number.isFinite(entity.pos.x)
      || !Number.isFinite(entity.pos.z) || !Number.isFinite(entity.rot)) return false;
    const target = binding.targetRef;
    const dx = target.pos.x - entity.pos.x;
    const dz = target.pos.z - entity.pos.z;
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance)) return false;

    // Collidable targets use their collision/dock envelope; non-colliding place roots use an authored
    // work berth rather than their broad visual radius (the Cathedral root radius is 360 WU). When a
    // restored/spawned hull begins inside its berth, the same controller drives outward instead of
    // freezing in overlap. All five targets are static; no hidden trajectory ownership is added.
    const actorRadius = Math.max(0, finite(entity.radius, 0));
    const targetRadius = Math.max(0, finite(target.radius, 0));
    let standoff = binding.spec.standoffWU;
    if (binding.spec.standoffKind === 'collision') {
      standoff = Math.max(standoff, actorRadius + targetRadius + 12);
    } else if (binding.spec.standoffKind === 'dock') {
      standoff = Math.max(
        standoff,
        finite(target.data && target.data.dockRadius, 0),
        actorRadius + targetRadius + 12,
      );
    }
    standoff = Math.max(1, finite(standoff, 1));
    const gap = distance - standoff;
    const error = Math.abs(gap);
    let directionX;
    let directionZ;
    if (distance > 0.0001) {
      const sign = gap >= 0 ? 1 : -1;
      directionX = sign * dx / distance;
      directionZ = sign * dz / distance;
    } else {
      directionX = Math.cos(entity.rot);
      directionZ = Math.sin(entity.rot);
    }
    const aim = Math.atan2(directionZ, directionX);

    const derivedPropulsion = entity.data && entity.data.derived && entity.data.derived.propulsion;
    const authoredPropulsion = derivedPropulsion || entity.propulsion
      || (entity.flightModel && entity.flightModel.propulsion);
    const velocity = entity.vel;
    const closingSpeed = velocity && Number.isFinite(velocity.x) && Number.isFinite(velocity.z)
      ? Math.max(0, velocity.x * directionX + velocity.z * directionZ)
      : 0;
    const brakeAccel = Math.max(
      1,
      finite(authoredPropulsion && authoredPropulsion.reverseAccel, 0),
      finite(authoredPropulsion && authoredPropulsion.mainAccel, 0) * 0.72,
    );
    const stoppingDistance = closingSpeed > 0
      ? (closingSpeed * closingSpeed) / (2 * brakeAccel)
      : 0;
    if (error <= 6 + stoppingDistance) {
      this._writeIntent(entity, 0, 0, false, aim, true);
      return true;
    }

    const governedSpeed = Math.max(1,
      finite(authoredPropulsion && authoredPropulsion.combatSpeed, entity.maxSpeed || 1));
    const deadInput = Math.max(0, finite(
      authoredPropulsion && authoredPropulsion.assist && authoredPropulsion.assist.deadInput,
      0.025,
    ));
    const minimumThrottle = clamp(deadInput + 0.001, 0, CERES_ESCORT_MAX_THROTTLE);
    if (Math.abs(shortestAngleDelta(aim, entity.rot)) > CERES_ESCORT_TURN_ONLY_RAD) {
      this._writeIntent(entity, 0, 0, false, aim, true);
      return true;
    }
    const plannedThrottle = clamp(
      Math.max(finite(entry.job.speed, 0) / governedSpeed, minimumThrottle),
      0,
      CERES_ESCORT_MAX_THROTTLE,
    );
    const closingThrottle = clamp(error / 120, minimumThrottle, CERES_ESCORT_MAX_THROTTLE);
    this._writeIntent(entity, 0, Math.max(plannedThrottle, closingThrottle), false, aim, false);
    return true;
  },

  _worldRecordAllowsCeresFormation(slot) {
    const records = this.state.world && this.state.world.records && this.state.world.records.byId;
    const record = records && records[slot.worldRecordId];
    if (!record) return true;
    return record.recordId === slot.worldRecordId
      && record.kind === RECORD_KIND.CONVOY
      && record.sectorId === CERES_ACTIVITY_SECTOR_ID
      && record.alive !== false
      && record.outcome !== 'destroyed'
      && record.outcome !== 'defeated';
  },

  _hasExactCeresFormationRoute(slot, job) {
    const authoredSlot = slot.slotId === CERES_ESCORT_SLOT_ID
      ? CERES_ESCORT_SLOT
      : (slot.slotId === CERES_ESCORT_WARD_SLOT_ID ? CERES_ESCORT_WARD_SLOT : null);
    const marks = authoredSlot && authoredSlot.route && authoredSlot.route.marks;
    const route = job && job.route;
    if (!Array.isArray(marks) || !Array.isArray(route) || route.length !== marks.length
      || !Number.isInteger(job.routeIndex) || job.routeIndex < 0 || job.routeIndex >= route.length
      || !Number.isFinite(job.speed) || job.speed <= 0) return false;
    for (let index = 0; index < marks.length; index++) {
      const mark = marks[index];
      const waypoint = route[index];
      if (!mark || !waypoint || waypoint.id !== mark.id || waypoint.label !== mark.id
        || waypoint.targetRef !== mark.targetRef || !waypoint.pos
        || !Number.isFinite(waypoint.pos.x) || !Number.isFinite(waypoint.pos.z)) return false;
    }
    return true;
  },

  _isExactCeresFormationBinding(slot) {
    if (!slot || slot.ambiguous || !slot.entryRef || !slot.jobRef
      || !slot.entityRef || !slot.dataRef) return false;
    const entry = slot.entryRef;
    const job = slot.jobRef;
    const entity = slot.entityRef;
    if (this._byId()[slot.jobId] !== entry
      || entry.job !== job
      || entry.entityId !== entity.id
      || this.state.entities?.get(entry.entityId) !== entity
      || entity.data !== slot.dataRef
      || entry.kind !== slot.kind
      || entry.sectorId !== CERES_ACTIVITY_SECTOR_ID
      || entry.worldRecordId !== slot.worldRecordId
      || job.schema !== NPC_JOB_SCHEMA
      || job.id !== slot.jobId
      || job.kind !== slot.kind
      || job.corrupt === true
      || job.materialized !== true
      || job.phase === NPC_JOB_PHASE.COMPLETE
      || !legalFormationJobPhase(slot.kind, job.phase)
      || !this._hasExactCeresFormationRoute(slot, job)
      || !this._isExactCeresFormationActor(entity, slot, true)
      || !entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)
      || !this._worldRecordAllowsCeresFormation(slot)) return false;
    return true;
  },

  _tryDriveCeresEscortFormation(entry, entity) {
    const authority = this._ensureCeresEscortAuthority();
    const escort = authority.escort;
    const ward = authority.ward;
    if (!entry || entry !== escort.entryRef || entity !== escort.entityRef
      || entry.control || !this.state.world
      || this.state.world.currentSectorId !== CERES_ACTIVITY_SECTOR_ID
      || !this._isExactCeresFormationBinding(escort)
      || !this._isExactCeresFormationBinding(ward)) return false;

    // The authored relationship must still be the current kernel waypoint. The stable ids above
    // establish WHO may form up; targetRef only proves that this exact route phase still asks for it.
    const routeIndex = entry.job.routeIndex;
    const route = entry.job.route;
    const authoredMarks = CERES_ESCORT_SLOT && CERES_ESCORT_SLOT.route
      && CERES_ESCORT_SLOT.route.marks;
    if (!Array.isArray(route) || !Array.isArray(authoredMarks)
      || route.length !== authoredMarks.length
      || !Number.isInteger(routeIndex) || routeIndex < 0 || routeIndex >= route.length) return false;
    const waypoint = route[routeIndex];
    const authoredMark = authoredMarks[routeIndex];
    if (!waypoint || !authoredMark || waypoint.id !== authoredMark.id
      || waypoint.targetRef !== CERES_ESCORT_WARD_TARGET_REF
      || authoredMark.targetRef !== CERES_ESCORT_WARD_TARGET_REF) return false;

    const wardEntity = ward.entityRef;
    const velocity = wardEntity.vel;
    let wardSpeed = 0;
    let heading;
    if (velocity && Number.isFinite(velocity.x) && Number.isFinite(velocity.z)) {
      wardSpeed = Math.hypot(velocity.x, velocity.z);
    }
    if (wardSpeed > CERES_ESCORT_VELOCITY_EPSILON) {
      heading = Math.atan2(velocity.z, velocity.x);
    } else if (Number.isFinite(wardEntity.rot)) {
      heading = wardEntity.rot;
    } else {
      return false;
    }
    if (!Number.isFinite(entity.rot)) return false;

    const headingX = Math.cos(heading);
    const headingZ = Math.sin(heading);
    const targetX = wardEntity.pos.x - headingX * CERES_ESCORT_AFT_WU;
    const targetZ = wardEntity.pos.z - headingZ * CERES_ESCORT_AFT_WU;
    const dx = targetX - entity.pos.x;
    const dz = targetZ - entity.pos.z;
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance)) return false;

    // Traffic publishes the exact Wasp's derived propulsion scalars. Read them directly here:
    // resolvePropulsionProfile legitimately merges partial authored profiles with fresh objects,
    // which is useful off the hot path but would violate this controller's zero-allocation tick.
    const derivedPropulsion = entity.data && entity.data.derived && entity.data.derived.propulsion;
    const authoredPropulsion = derivedPropulsion || entity.propulsion
      || (entity.flightModel && entity.flightModel.propulsion);
    const governedSpeed = Math.max(1,
      finite(authoredPropulsion && authoredPropulsion.combatSpeed, entity.maxSpeed || 1));
    const deadInput = Math.max(0, finite(
      authoredPropulsion && authoredPropulsion.assist && authoredPropulsion.assist.deadInput,
      0.025,
    ));
    const minimumThrottle = clamp(deadInput + 0.001, 0, CERES_ESCORT_MAX_THROTTLE);
    const wardThrottle = wardSpeed > CERES_ESCORT_VELOCITY_EPSILON
      ? clamp(Math.max(wardSpeed / governedSpeed, minimumThrottle), 0, CERES_ESCORT_MAX_THROTTLE)
      : 0;
    const escortVelocity = entity.vel;
    const escortForwardSpeed = escortVelocity
      && Number.isFinite(escortVelocity.x) && Number.isFinite(escortVelocity.z)
      ? escortVelocity.x * headingX + escortVelocity.z * headingZ
      : 0;
    const relativeOverspeed = wardSpeed > CERES_ESCORT_VELOCITY_EPSILON
      && escortForwardSpeed - wardSpeed > CERES_ESCORT_RELATIVE_OVERSPEED_WU_S;

    if (distance <= CERES_ESCORT_DEADBAND_WU) {
      const brake = wardSpeed <= CERES_ESCORT_VELOCITY_EPSILON || relativeOverspeed;
      this._writeIntent(entity, 0, brake ? 0 : wardThrottle, false, heading, brake);
      return true;
    }

    const aim = Math.atan2(dz, dx);
    if (Math.abs(shortestAngleDelta(aim, entity.rot)) > CERES_ESCORT_TURN_ONLY_RAD) {
      this._writeIntent(entity, 0, 0, false, aim, true);
      return true;
    }

    const plannedThrottle = Math.max(0, finite(entry.job.speed, 0)) > 0
      ? clamp(Math.max(entry.job.speed / governedSpeed, minimumThrottle), 0, CERES_ESCORT_MAX_THROTTLE)
      : 0;
    const catchupThrottle = clamp(
      (distance - CERES_ESCORT_DEADBAND_WU) / CERES_ESCORT_CATCHUP_WU,
      minimumThrottle,
      CERES_ESCORT_MAX_THROTTLE,
    );
    this._writeIntent(entity, 0,
      Math.max(wardThrottle, plannedThrottle, catchupThrottle), false, aim, false);
    return true;
  },

  // Three authored opening workers require physical arrival, not a timetable standing in for
  // contact. The pure job still owns the itinerary; this adapter owns convergence to its target.
  _livingAdventureWorkTarget(entry, entity) {
    const cutter = this._heliosStarterMinerRecordId != null
      && entry.worldRecordId === this._heliosStarterMinerRecordId;
    const slot = cutter ? 'helios_starter_cutter' : entity.data?.activityActorSlotId;
    const quietPair = slot === 'tethys_quiet_runner' || slot === 'tethys_quiet_keeper';
    if (quietPair) {
      const authored = activityActorSlotById(slot);
      const id = authored && stableRecordId(this.state.meta?.seed || 1, TETHYS_ACTIVITY_SECTOR_ID,
        RECORD_KIND.CONVOY, authored.worldRecordSlotId);
      if (!id || entry.worldRecordId !== id || entity.data?.worldRecordId !== id
        || entity.homeSectorId !== TETHYS_ACTIVITY_SECTOR_ID || entry.sectorId !== TETHYS_ACTIVITY_SECTOR_ID
        || this.state.entities?.get(entry.entityId) !== entity || entity.alive === false
        || entity.data?.jobId !== entry.job?.id || this._byId()[entry.job?.id] !== entry) return null;

    } else if (slot !== 'helios_starter_cutter' && slot !== 'choir_relief_attendant' && slot !== 'choir_relief_patient') return null;
    const job = entry.job;
    if (!job || job.phase === NPC_JOB_PHASE.FLEE || job.phase === NPC_JOB_PHASE.COMPLETE) return null;
    // Quiet keeper is a surveyor: use its own kernel route index instead of the Ceres
    // hauler/miner-only waypoint adapter. Existing leases, FLEE and physical driver stay intact.
    if (quietPair && (!Array.isArray(job.route) || job.route.length < 2
      || !Number.isInteger(job.routeIndex) || job.routeIndex < 0 || job.routeIndex >= job.route.length)) return null;
    const quietIndex = [NPC_JOB_PHASE.TRANSIT, NPC_JOB_PHASE.RETURN].includes(job.phase)
      ? (job.routeIndex + 1) % job.route.length : job.routeIndex;
    const waypoint = slot === 'tethys_quiet_keeper' ? job.route[quietIndex] : this._ceresRealTargetWaypoint(job);
    if (!waypoint?.pos) return null;
    const cutStop = slot === 'helios_starter_cutter' && this._heliosCutWaypoint(job);
    if (cutStop && cutStop.waypoint === waypoint) {
      const rock = this._starterRockForMinerJob(entry, cutStop);
      if (rock) return { pos: rock.pos, vel: rock.vel, reach: BEAM_MK1.range * 0.8 + (rock.radius || 0) };
    }
    if (slot === 'choir_relief_attendant' && job.kind === NPC_JOB_KIND.TENDER
      && waypoint.id?.startsWith('prey:')) {
      const patient = this.state.entities.get(Number(waypoint.id.slice(5)));
      if (patient?.alive && patient.data?.choirReliefRole === 'patient') {
        return { pos: { x: patient.pos.x + patient.radius + entity.radius + 14, z: patient.pos.z },
          vel: patient.vel, reach: 10 };
      }
    }
    const stationId = /^(?:home|origin|dest):(station_[a-z0-9_]+)$/.exec(waypoint.id || '')?.[1];
    if (stationId) {
      // First-holder map — same answer the entityList find returns (append is first-holder
      // too, and corpse sweeps remap to the next live holder).
      const index = this.state && this.state.entityIndex;
      const indexed = entityIndexReady(this.state)
        && index.byStationId instanceof Map ? index.byStationId.get(stationId) : null;
      let station = (indexed && indexed.alive !== false && indexed.type === 'station') ? indexed : null;
      if (!station) {
        const stations = queryLane(this.state, 'stations', this._waypointStationScratch || (this._waypointStationScratch = []), 'list');
        for (let i = 0; i < stations.length; i++) {
          const candidate = stations[i];
          if (candidate.alive && candidate.type === 'station' && candidate.data?.stationId === stationId) { station = candidate; break; }
        }
        stations.length = 0;
      }
      if (station) {
        const reach = Math.max((station.radius || 0) + (entity.radius || 0) + 20,
          station.data?.dockRadius || 0);
        // Center-authored home marks mean the station's docking envelope. Exterior
        // authored medical berths keep their more precise, collision-clear position.
        if (Math.hypot(waypoint.pos.x - station.pos.x, waypoint.pos.z - station.pos.z) < reach) {
          return { pos: station.pos, reach };
        }
      }
    }
    return { pos: waypoint.pos, reach: 12 };
  },

  _driveLivingAdventureWorker(entry, entity, target) {
    const pos = target.workPose?.pos || entity.pos, vel = target.workPose?.vel || entity.vel;
    const dx = target.pos.x - pos.x, dz = target.pos.z - pos.z;
    const distance = Math.hypot(dx, dz), close = distance <= target.reach;
    const aim = distance > 0.01 ? Math.atan2(dz, dx) : entity.rot || 0;
    const profile = resolvePropulsionProfile(entity, this.state);
    const planningSpeed = Math.min(isTallyPassageJob(entry.job) || target.cinderglassPhysical ? target.navigationSpeed || 40 : 40, entry.job.speed || 35);
    if (isTallyPassageJob(entry.job) || target.cinderglassPhysical === true) {
      // A count mark needs lateral-drift cancellation, not a heading-only orbit.
      const stopRadius = target.stopRadius ?? target.reach * 0.5;
      const closing = Math.min(planningSpeed, Math.max(0, distance - stopRadius) * 0.6);
      const vx = dx / Math.max(1, distance) * closing - (vel?.x || 0);
      const vz = dz / Math.max(1, distance) * closing - (vel?.z || 0);
      const c = Math.cos(entity.rot || 0), s = Math.sin(entity.rot || 0);
      const forward = vx * c + vz * s, side = -vx * s + vz * c;
      this._writeIntent(entity, clamp(side / Math.max(1, profile.strafeAccel), -1, 1),
        clamp(forward / Math.max(1, forward < 0 ? profile.reverseAccel : profile.mainAccel), -1, 1),
        false, distance > stopRadius ? aim : entity.rot || 0, false);
      return;
    }

    if (profile.family === DRIVE_FAMILIES.PULSE_PLATE) {
      // PulsePlate's BRAKE fires the plate. Delicate work uses its authored RCS instead.
      const speed = close ? 0 : target.salvorPhysical === true
        // General salvage uses a velocity-error RCS controller. Its response takes time:
        // taper early, stopping outside the two hull envelopes rather than ramming a light wreck.
        ? Math.min(20, planningSpeed, Math.max(0, distance - (target.reach - 4)) * 0.5)
        : Math.min(planningSpeed,
          Math.sqrt(2 * Math.max(1, profile.rcsReverseAccel) * Math.max(0, distance - target.reach * 0.6)));
      const vx = (target.vel?.x || 0) + dx / Math.max(1, distance) * speed - (vel?.x || 0);
      const vz = (target.vel?.z || 0) + dz / Math.max(1, distance) * speed - (vel?.z || 0);
      const c = Math.cos(entity.rot || 0), s = Math.sin(entity.rot || 0);
      const forward = vx * c + vz * s, side = -vx * s + vz * c;
      this._writeIntent(entity, clamp(side / Math.max(1, profile.rcsStrafeAccel), -1, 1),
        clamp(forward / Math.max(1, forward < 0 ? profile.rcsReverseAccel : profile.rcsForwardAccel), -1, 1),
        false, aim, false);
      return;
    }
    const decel = Math.max(1, profile.reverseAccel || 0, (profile.mainAccel || 0) * 0.72);
    // Desired velocity = target drift + a closing term for the remaining gap. Aiming straight at
    // a moving target's current position spirals into a co-moving orbit: the cutter chased a
    // drifting belt rock at a constant offset for the rest of the shift without ever arriving.
    const ux = distance > 0.01 ? dx / distance : 0;
    const uz = distance > 0.01 ? dz / distance : 0;
    const tvx = target.vel?.x || 0, tvz = target.vel?.z || 0;
    const closing = Math.min(planningSpeed, Math.sqrt(2 * decel * Math.max(0, distance - target.reach)));
    const dvx = tvx + ux * closing;
    const dvz = tvz + uz * closing;
    const dSpeed = Math.hypot(dvx, dvz);
    const chaseAim = dSpeed > 0.01 ? Math.atan2(dvz, dvx) : entity.rot || 0;
    const approach = ((vel?.x || 0) - tvx) * ux + ((vel?.z || 0) - tvz) * uz;
    const targetStill = tvx * tvx + tvz * tvz <= 0.25;
    const brake = Math.cos(chaseAim - (entity.rot || 0)) < 0.85
      || (close ? targetStill
        : approach > 0 && approach * approach >= 2 * decel * (distance - target.reach));
    const throttle = Math.max((profile.assist?.deadInput || 0.025) + 0.001,
      dSpeed / Math.max(1, profile.combatSpeed || entity.maxSpeed || 100));
    this._writeIntent(entity, 0, brake ? 0 : Math.min(1, throttle), false, chaseAim, brake);
  },

  _driveSweeperPickup(entity, target) {
    const dx = target.pos.x - entity.pos.x, dz = target.pos.z - entity.pos.z;
    const distance = Math.hypot(dx, dz), aim = Math.atan2(dz, dx);
    const ux = dx / Math.max(0.001, distance), uz = dz / Math.max(0.001, distance);
    const gap = distance - (entity.radius + target.radius);
    // A slow final closure permits the real pickup contact to reach the mouth. Aim is toward
    // the piece, so the forward tool, not a side collision, meets it.
    const aligned = Math.cos(aim - (entity.rot || 0)) > 0.94;
    const closing = aligned ? Math.min(4, Math.max(0.7, gap * 0.35)) : 0;
    const dvx = (target.vel?.x || 0) + ux * closing - (entity.vel?.x || 0);
    const dvz = (target.vel?.z || 0) + uz * closing - (entity.vel?.z || 0);
    const c = Math.cos(entity.rot || 0), s = Math.sin(entity.rot || 0);
    const forward = dvx * c + dvz * s, side = -dvx * s + dvz * c;
    const profile = resolvePropulsionProfile(entity, this.state);
    const pulse = profile.family === DRIVE_FAMILIES.PULSE_PLATE;
    const lateral = pulse ? profile.rcsStrafeAccel : profile.strafeAccel;
    const axial = pulse ? (forward < 0 ? profile.rcsReverseAccel : profile.rcsForwardAccel)
      : (forward < 0 ? profile.reverseAccel : profile.mainAccel);
    const input = (error, acceleration) => {
      if (Math.abs(error) < 0.12) return 0;
      const raw = clamp(error / Math.max(1, acceleration || 0), -1, 1);
      return Math.sign(raw) * Math.max(Math.abs(raw), (profile.assist?.deadInput || 0.025) + 0.01);
    };
    this._writeIntent(entity, input(side, lateral), input(forward, axial), false, aim, false);
  },

  _drive(entry, entity) {
    const job = entry.job;
    if (!job || job.corrupt) { this._writeIntent(entity, 0, 0, false, entity.rot || 0); return; }
    const phase = job.phase;

    // The recovery link disables its exact hauler through the authored combat/status condition.
    // Tender service instead uses a temporary control lease; a decorative service stamp must never
    // become a second movement owner or stop a route after the lease has been released.
    if (entity.data && entity.data.ceresCausalDisabled === true) {
      this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
      return;
    }

    // inf-lane-horn: a buzzed hull on a moving leg jinks for its leased beat, then the route below
    // takes it back from wherever the jink left it. The kernel clock never paused.
    if (entry.nearMissSwerve && this._nearMissSwerving(entry, finite(this.state.simTime, 0))) {
      const swerve = entry.nearMissSwerve;
      this._writeIntent(entity, swerve.strafe, 1, false, swerve.aim, false);
      return;
    }

    if (phase===NPC_JOB_PHASE.APPROACH && job.payload?.requirePhysicalArrival
      && job.routeIndex===job.route.length-1 && job.route[job.routeIndex]?.pos) {
      const policy=job.payload.requirePhysicalArrival;
      if (Number.isFinite(policy.reach) && policy.reach>0 && policy.reach<=100)
        this._driveLivingAdventureWorker(entry,entity,{pos:job.route[job.routeIndex].pos,vel:{x:0,z:0},reach:policy.reach});
      else this._writeIntent(entity,0,0,false,entity.rot||0,true);
      return;
    }

    if (phase === NPC_JOB_PHASE.FLEE) {
      // Nearby gunfire can suspend a job without a team-1 spatial threat. Workers hold;
      // a loaded hull keeps its tow and leaves without boost; everyone else bolts.
      const isWorker = entry.kind === NPC_JOB_KIND.MINER
        || entry.kind === NPC_JOB_KIND.SALVOR
        || entry.kind === NPC_JOB_KIND.TENDER
        || entry.kind === NPC_JOB_KIND.SURVEYOR;
      const isCarrying = entry.violenceSlow === true
        || !!(entity.data?.cargoManifest?.totalQty > 0);
      // SF-082: a held fallback point outranks blind away-flee while the remembered threat is
      // off the hull — motor to the chosen stop and sit on it. A threat back inside the flee
      // ring re-takes ordinary away-flee; the reconcile owns choosing and clearing the hold.
      const rh = entry.routeHold;
      if (rh && Number.isFinite(rh.x)) {
        const rhThreat = rh.threatId != null && this.state.entities
          ? this.state.entities.get(rh.threatId) : null;
        const threatNear = rhThreat && rhThreat.pos
          && (rhThreat.pos.x - entity.pos.x) * (rhThreat.pos.x - entity.pos.x)
            + (rhThreat.pos.z - entity.pos.z) * (rhThreat.pos.z - entity.pos.z)
            <= FLEE_RADIUS * FLEE_RADIUS;
        if (!threatNear) {
          const dx = rh.x - entity.pos.x;
          const dz = rh.z - entity.pos.z;
          if (dx * dx + dz * dz > ROUTE_HOLD_ARRIVE_WU * ROUTE_HOLD_ARRIVE_WU) {
            this._writeIntent(entity, 0, 1, false, Math.atan2(dz, dx), false);
          } else {
            this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
          }
          return;
        }
      }
      const hold = entry.violenceHold === true || (isWorker && !isCarrying && entry.threatId == null);
      if (hold) {
        this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
        return;
      }
      let ax = entry.violenceX;
      let az = entry.violenceZ;
      const threat = entry.threatId != null && this.state.entities
        ? this.state.entities.get(entry.threatId)
        : null;
      // A live remembered pursuer outranks the stamped hit site: the site freezes at the last
      // shot while the gun keeps moving. Flee the ship on the hull's tail; only unattributed
      // violence (no live threat) falls back to the site where it landed.
      if (threat && threat.alive !== false && threat.pos) {
        ax = threat.pos.x;
        az = threat.pos.z;
      }
      if (Number.isFinite(ax) && Number.isFinite(az)) {
        const dx = entity.pos.x - ax, dz = entity.pos.z - az;
        const aim = Math.atan2(dz, dx);
        const alignment = Math.cos(aim - (entity.rot || 0));
        // A flee interrupt can arrive with the nose pointing straight at the threat. Burning
        // at full boost through that turn launched workers into the danger they had noticed.
        // Turn first, then build the escape burn; brake only momentum still carrying us inward.
        const turnBlend = clamp((alignment - 0.5) / 0.47, 0, 1);
        const throttle = turnBlend * turnBlend * (3 - 2 * turnBlend);
        const inward = ((entity.vel?.x || 0) * dx + (entity.vel?.z || 0) * dz)
          / Math.max(1, Math.hypot(dx, dz)) < -3;
        const brake = alignment < 0.5 && inward;
        // The already-persisted motor state supplies boost hysteresis: a settled escape keeps
        // its burn through small course corrections, without adding a second job-state latch.
        const wasBoosting = entity.data?.propulsionRuntime?.previousBoost === true;
        const boost = !isCarrying && entry.violenceSlow !== true
          && alignment > (wasBoosting ? 0.9 : 0.97);
        this._writeIntent(entity, 0, brake ? 0 : throttle, boost, aim, brake);
      } else {
        this._writeIntent(entity, 0, 0, false, entity.rot || 0);
      }
      return;
    }

    if (isScrapSweeperJob(entry, entity) && !job.payload.extracted && !job.payload.sourceUnavailable) {
      const pickup = resolveSweeperPickup(this.state, entry);
      if (pickup) this._driveSweeperPickup(entity, pickup);
      else this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
      return;
    }

    if (job.payload?.prospectorField) {
      const target = this._prospectorWorkTarget(entry, entity);
      if (!target || target.blocked) this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
      else {
        const dx = target.pos.x - target.workPose.pos.x, dz = target.pos.z - target.workPose.pos.z;
        if (Math.hypot(dx, dz) <= target.reach) {
          this._writeIntent(entity, 0, 0, false, Math.atan2(dz, dx), true);
        } else this._driveLivingAdventureWorker(entry, entity, target);
      }
      return;
    }

    if (this.state.world?.currentSectorId === CERES_ACTIVITY_SECTOR_ID) {
      // Leases and FLEE take precedence over Ceres' live escort and work targets.
      if (this._tryDriveCeresEscortFormation(entry, entity)) return;
      const tenderTarget = this._ceresTenderPhysicalTarget(entry, entity);
      if (tenderTarget) { this._driveLivingAdventureWorker(entry, entity, tenderTarget); return; }
      if (this._tryDriveCeresRealTarget(entry, entity)) return;
    }

    const pallasTarget = this.helpers.traffic?.pallasWorkTarget?.(entry, entity);
    if (pallasTarget) {
      if (pallasTarget.blocked) {
        const profile = resolvePropulsionProfile(entity, this.state);
        this._writeIntent(entity, 0, 0, false, entity.rot || 0,
          profile.family !== DRIVE_FAMILIES.PULSE_PLATE);
      } else this._driveLivingAdventureWorker(entry, entity, pallasTarget);
      return;
    }

    const physicalTarget = cinderglassJobTrafficTarget(this.state, entry, entity)
      || this.helpers.traffic?.salvorWorkTarget?.(entry, entity)
      || tallyPassageTarget(this, entry, entity) || pallasSeamTarget(this, entry, entity)
      || this._livingAdventureWorkTarget(entry, entity);
    if (physicalTarget?.blocked) {
      this._driveLivingAdventureWorker(entry, entity, { pos: entity.pos, vel: { x: 0, z: 0 }, reach: 1, workPose: { pos: entity.pos, vel: entity.vel } });
      return;
    }
    if (physicalTarget) { this._driveLivingAdventureWorker(entry, entity, physicalTarget); return; }

    // A tug's only honest destination while the line is still off is the body it came for — not
    // the authored route's yard leg. Once the coupler is on, the ordinary controller below flies
    // the route and the attachment law carries the load.
    if (isTugJob(entry, entity) && entry.towAttachmentId == null) {
      const data = entity.data;
      const bookedId = (data && data.towTargetId != null && data.towTargetId !== '')
        ? data.towTargetId
        : (job.payload && job.payload.towTargetId != null && job.payload.towTargetId !== ''
          ? job.payload.towTargetId : null);
      const body = bookedId != null && this.state.entities
        ? this.state.entities.get(bookedId)
        : null;
      if (body && body.pos && body.alive !== false && entity.pos) {
        const dx = body.pos.x - entity.pos.x;
        const dz = body.pos.z - entity.pos.z;
        const dist = Math.hypot(dx, dz);
        const aim = Math.atan2(dz, dx);
        if (dist <= NPC_TOW_APPROACH_HOLD_WU) {
          // Beside the load: park it. A bare hold would keep whatever ambient drift carried the
          // hull here and let it slide back out of the attach radius before the scan fires.
          this._writeIntent(entity, 0, 0, false, aim, true);
          return;
        }
        const profile = resolvePropulsionProfile(entity, this.state);
        const governedSpeed = Math.max(1, finite(profile && profile.combatSpeed, 1));
        const deadInput = Math.max(0, finite(profile && profile.assist && profile.assist.deadInput, 0.025));
        const approachSpeed = Math.min(governedSpeed, NPC_TOW_APPROACH_SPEED_WU);
        const throttle = clamp(Math.max(approachSpeed / governedSpeed, deadInput + 0.001), 0, 1);
        const brake = dist <= NPC_TOW_APPROACH_HOLD_WU + approachSpeed * 2;
        this._writeIntent(entity, 0, brake ? 0 : throttle, false, aim, brake);
        return;
      }
    }

    if (phase === NPC_JOB_PHASE.TRANSIT || phase === NPC_JOB_PHASE.RETURN) {
      // SF-080: berth held → ease onto the queue point and wait there; the leg resumes the
      // moment right-of-way returns, from exactly where the hull parked.
      if (entry.berthHold === true && entry.berthHoldPoint) {
        const hp = entry.berthHoldPoint;
        const dxh = hp.x - entity.pos.x;
        const dzh = hp.z - entity.pos.z;
        const dh = Math.hypot(dxh, dzh);
        const aimH = dh > 0.01 ? Math.atan2(dzh, dxh) : (entity.rot || 0);
        if (dh <= 14) {
          this._writeIntent(entity, 0, 0, false, aimH, true);
          return;
        }
        const hProfile = resolvePropulsionProfile(entity, this.state);
        const governed = Math.max(1, finite(hProfile && hProfile.combatSpeed, 1));
        const deadInput = Math.max(0, finite(hProfile && hProfile.assist && hProfile.assist.deadInput, 0.025));
        const hSpeed = Math.min(job.speed || 35, 24);
        const throttle = clamp(Math.max(hSpeed / governed, deadInput + 0.001), 0, 1);
        const brake = dh <= hSpeed * ROUTE_BRAKE_WINDOW_S;
        this._writeIntent(entity, 0, brake ? 0 : throttle, false, aimH, brake);
        return;
      }
      const planned = routePosition(job);
      const target = this._targetWaypointPos(job);
      if (planned && target) {
        const dx = target.x - planned.x;
        const dz = target.z - planned.z;
        const remaining = Math.hypot(dx, dz);
        const speed = Math.max(0, finite(job.speed, 0));
        const profile = resolvePropulsionProfile(entity, this.state);
        const aim = remaining > 0.0001
          ? Math.atan2(dz, dx)
          : finite(job.heading, entity.rot || 0);

        if (profile && profile.family === DRIVE_FAMILIES.SAIL) {
          // A field sail's positive throttle is environmental acceleration along the field vector,
          // not a speed command and not necessarily aligned with this authored route. Its negative
          // throttle is the family-authored local trim thruster. Fly a deterministic planned
          // trapezoid with that trim: pre-align opposite the leg, accelerate no longer than
          // job.speed / trimAccel, coast, rotate without thrust, then apply the symmetric
          // counter-trim. This bounds peak physical speed without consulting or mutating the live
          // pose/velocity, and leaves the kernel as the only route progress/clock owner.
          const progress = clamp(finite(job.progress, 0), 0, 1);
          const totalDistance = progress < 1 - 1e-9
            ? remaining / Math.max(1e-9, 1 - progress)
            : remaining;
          const durationS = speed > 0 ? totalDistance / speed : 0;
          const elapsedS = durationS * progress;
          const remainingS = Math.max(0, durationS - elapsedS);
          const trimAccel = Math.max(0.001, finite(profile.trimAccel, 0));
          const yawRate = Math.max(0.001, finite(profile.maxYawRate, 0));
          const yawAccel = Math.max(0.001, finite(profile.yawAccel, 0));
          const turnS = Math.min(durationS * 0.25,
            Math.PI / yawRate + yawRate / yawAccel);
          const burnS = Math.min(speed / trimAccel,
            Math.max(0, durationS * 0.5 - turnS));
          const accelerating = burnS > 0
            && elapsedS >= turnS
            && elapsedS < turnS + burnS;
          const braking = burnS > 0 && remainingS <= burnS;
          const turningToBrake = !braking && remainingS <= turnS + burnS;
          const trim = accelerating || braking ? -1 : 0;
          const trimAim = turningToBrake || braking ? aim : aim + Math.PI;
          this._writeIntent(entity, 0, trim, false, trimAim, false);
          return;
        }

        const governedSpeed = Math.max(1, finite(profile && profile.combatSpeed, 1));
        const deadInput = Math.max(0, finite(profile && profile.assist && profile.assist.deadInput, 0.025));
        // Assisted Flight V3 treats forward throttle as a speed command. Keep the command just above
        // its authored dead zone for unusually slow routes; otherwise job.speed maps directly to the
        // drive's combat-speed envelope. No physical pose/velocity participates in route authority.
        const throttle = speed > 0
          ? clamp(Math.max(speed / governedSpeed, deadInput + 0.001), 0, 1)
          : 0;
        const brake = speed > 0 && remaining <= speed * ROUTE_BRAKE_WINDOW_S;
        const prioritySprint = phase === NPC_JOB_PHASE.TRANSIT
          && isPriorityCourierTransitJob(job, entity);
        this._writeIntent(entity, 0, brake ? 0 : throttle, prioritySprint && !brake, aim, brake);
        return;
      }
    }
    // SF-081: the braced worker visibly halts — bleed residual drift and stay on the bench.
    const ccNow = finite(this.state && this.state.simTime, 0);
    if (entry.closeCallUntil != null && ccNow < entry.closeCallUntil) {
      this._writeIntent(entity, 0, 0, false, entity.rot || 0, true);
      return;
    }
    // Stationary phases (commission / depart / approach / work / load / unload / hold): hold position.
    this._writeIntent(entity, 0, 0, false, entity.rot || 0);
  },

  /** The world position of the waypoint the current transit/return leg is heading toward, or null. */
  _targetWaypointPos(job) {
    const id = transitTargetId(job);
    if (id != null) for (const wp of job.route) if (wp?.id === id) return wp.pos;
    return null;
  },

  /**
   * SF-080: physical berth right-of-way. Recomputed each tick for materialized, unclaimed jobs.
   * A job in TRANSIT/RETURN whose target is a berth-class waypoint and which is inside the apron
   * either owns the approach or waits at a queue point. Claims: another job parked in a stationary
   * phase at that same waypoint id owns the berth outright; failing that, the earliest apron
   * contender (berthWaitSince, then jobId) does. Waits are bounded — after the timeout the hull
   * proceeds anyway, so a dead or leased-out holder cannot deadlock the pocket.
   */
  _updateBerthHold(entry, entity, now) {
    entry.berthHold = false;
    entry.berthHoldPoint = null;
    if (applyCutIntakeCourtesy(this, entry, entity, now)) return;
    const job = entry.job;
    if (!job || job.corrupt || !entity || !entity.pos) return;
    const phase = job.phase;
    if (phase !== NPC_JOB_PHASE.TRANSIT && phase !== NPC_JOB_PHASE.RETURN) {
      entry.berthWaitSince = null;
      return;
    }
    const targetId = transitTargetId(job);
    if (typeof targetId !== 'string' || !NPC_BERTH_CLASS.test(targetId)) {
      entry.berthWaitSince = null;
      return;
    }
    const wp = Array.isArray(job.route) ? job.route.find((w) => w && w.id === targetId) : null;
    if (!wp || !wp.pos) { entry.berthWaitSince = null; return; }
    const dx = wp.pos.x - entity.pos.x;
    const dz = wp.pos.z - entity.pos.z;
    if (dx * dx + dz * dz > NPC_BERTH_QUEUE_ZONE_WU * NPC_BERTH_QUEUE_ZONE_WU) {
      // Outside the apron: fly the leg, the corridor is still open.
      entry.berthWaitSince = null;
      return;
    }
    if (Number.isFinite(entry.berthYieldUntil)) {
      if (now < entry.berthYieldUntil) return; // a legitimate wait already spent; divert through
      entry.berthYieldUntil = null;
    }
    if (!Number.isFinite(entry.berthWaitSince)) entry.berthWaitSince = now;

    // Only our own rank matters. Count the hulls ahead in the same
    // (wait time, job id) order, retaining the physical occupier's priority.
    let occupied = false, rank = 0;
    const byId = this._byId();
    for (const otherId of this._jobIdList(byId)) {
      if (otherId === job.id) continue;
      const other = byId[otherId];
      if (!other || !other.job || other.job.corrupt || other.entityId == null) continue;
      const otherJob = other.job;
      const atWp = NPC_BERTH_OCCUPY_PHASES.has(otherJob.phase) && Array.isArray(otherJob.route)
        ? otherJob.route[otherJob.routeIndex] : null;
      const atBerth = atWp && atWp.id === targetId && atWp.pos;
      const waiting = Number.isFinite(other.berthWaitSince) && other.berthWaitSince <= entry.berthWaitSince;
      if (!atBerth && !waiting) continue;
      const otherEntity = this.state.entities && this.state.entities.get(other.entityId);
      if (!otherEntity || otherEntity.alive === false || !otherEntity.pos) continue;
      if (atBerth) {
        const odx = atWp.pos.x - otherEntity.pos.x;
        const odz = atWp.pos.z - otherEntity.pos.z;
        if (odx * odx + odz * odz <= NPC_BERTH_OCCUPY_RADIUS_WU * NPC_BERTH_OCCUPY_RADIUS_WU) {
          occupied = true;
          continue;
        }
      }
      if (waiting && transitTargetId(otherJob) === targetId
          && (other.berthWaitSince < entry.berthWaitSince
            || String(otherJob.id).localeCompare(String(job.id)) <= 0)) rank++;
    }
    if (!occupied && rank === 0) return; // right-of-way: the approach is mine

    if (now - entry.berthWaitSince > NPC_BERTH_HOLD_TIMEOUT_S) {
      // A legitimate wait was spent: divert through rather than deadlock on a dead holder.
      entry.berthYieldUntil = now + NPC_BERTH_HOLD_TIMEOUT_S;
      entry.berthWaitSince = null;
      return;
    }
    // Queue point: stand off the berth on the waiter's own side, one lateral step per place
    // in line — visible separation, no collision body, no corridor block.
    const bx = wp.pos.x;
    const bz = wp.pos.z;
    let nx = entity.pos.x - bx;
    let nz = entity.pos.z - bz;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    entry.berthHoldPoint = {
      x: bx + nx * NPC_BERTH_HOLD_OFFSET_WU - nz * rank * NPC_BERTH_HOLD_STACK_WU,
      z: bz + nz * NPC_BERTH_HOLD_OFFSET_WU + nx * rank * NPC_BERTH_HOLD_STACK_WU,
      berthId: targetId,
    };
    entry.berthHold = true;
  },

  /**
   * SF-081: a fast hull crossing a working bench triggers one braced beat — the work clock
   * pauses while the crew braces, and one restrained protest per worker per cooldown. The
   * scan is gated to the stationary work acts (WORK/LOAD/UNLOAD): a hull mid-route is already
   * moving and has nothing to brace for. Proximity alone never raises heat, never flees, and
   * never touches the player-damage escalation counters.
   */
  _updateCloseCall(entry, entity, now) {
    if (!entry || !entry.job || entry.job.corrupt) return;
    if (!CLOSE_CALL_PHASES.has(entry.job.phase)) return;
    if (Number.isFinite(entry.closeCallCooldownUntil) && now < entry.closeCallCooldownUntil) return;
    const playerId = this.state && this.state.playerId;
    const player = playerId != null && this.state.entities
      ? this.state.entities.get(playerId) : null;
    if (!player || player.alive === false || !player.pos || !entity.pos) return;
    const dx = entity.pos.x - player.pos.x;
    const dz = entity.pos.z - player.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > CLOSE_CALL_RADIUS_WU * CLOSE_CALL_RADIUS_WU) return;
    const rvx = (player.vel && player.vel.x || 0) - (entity.vel && entity.vel.x || 0);
    const rvz = (player.vel && player.vel.z || 0) - (entity.vel && entity.vel.z || 0);
    const relSpeed = Math.hypot(rvx, rvz);
    if (relSpeed < CLOSE_CALL_SPEED_WU) return;
    entry.closeCallUntil = now + CLOSE_CALL_HOLD_S;
    entry.closeCallCooldownUntil = now + CLOSE_CALL_COOLDOWN_S;
    const kindLabel = { miner: 'Miner', hauler: 'Hauler', salvor: 'Salvor', tender: 'Tender', courier: 'Courier', patrol: 'Patrol' }[entry.job.kind] || 'Crew';
    if (this.bus && typeof this.bus.emit === 'function') {
      try {
        // OPENING-1b: the moment after the first throw belongs to the payoff and the next objective line.
        if (!openingQuiet(this.state)) this.bus.emit('toast', { text: `${kindLabel}: Watch your wash — I'm on a bench here!`, kind: 'warn', ttl: 3 });
        this.bus.emit('npcjobs:closeCall', {
          jobId: entry.job.id, kind: entry.job.kind, sectorId: entry.sectorId || null,
          distance: Math.sqrt(d2), relSpeed, simTime: now,
        });
      } catch { /* advisory only */ }
    }
  },

  // ── threat / flee ─────────────────────────────────────────────────────────────────────────────
  _clearViolenceStamp(entry) {
    if (!entry) return;
    entry.violenceUntilSimT = null;
    entry.violenceHold = false;
    entry.violenceSlow = false;
    entry.violenceX = null;
    entry.violenceZ = null;
  },

  _stampViolence(entry, threat) {
    const now = finite(this.state && this.state.simTime, 0);
    if (threat && Number.isFinite(threat.untilSimT)) entry.violenceUntilSimT = threat.untilSimT;
    else entry.violenceUntilSimT = now + 5;
    if (!threat) return;
    if (threat.hold === true) entry.violenceHold = true;
    else if (threat.hold === false) entry.violenceHold = false;
    if (threat.slow === true) entry.violenceSlow = true;
    else if (threat.slow === false) entry.violenceSlow = false;
    if (Number.isFinite(threat.x) && Number.isFinite(threat.z)) {
      entry.violenceX = threat.x;
      entry.violenceZ = threat.z;
    }
    if (threat.entityId != null) entry.threatId = threat.entityId;
  },

  /**
   * Traffic-facing flee/hold suspend. The kernel owns phase; this owner keeps the hull's intent.
   * Idempotent: a live flee refreshes the violence stamp without stacking phases.
   */
  interruptJob(jobId, threat = null) {
    if (jobId == null) return false;
    const entry = this._byId()[jobId];
    if (!entry || !entry.job || entry.job.corrupt) return false;
    if (entry.control) return false;
    if (entry.job.phase === NPC_JOB_PHASE.COMPLETE) return false;
    this._stampViolence(entry, threat);
    if (entry.job.phase !== NPC_JOB_PHASE.FLEE) {
      interrupt(entry.job, { entityId: threat && threat.entityId != null ? threat.entityId : null });
    }
    this._threatQueryDirty = true;
    return true;
  },

  /**
   * inf-lane-horn: traffic saw the player buzz this hull. Lease one short jink to the job drive.
   * The kernel phase and clock are untouched; only the moving legs honor it, a leased or fleeing
   * hull refuses, and the stamp is runtime-only (serialize() never carries entry fields).
   */
  swerveJob(jobId, swerve) {
    if (jobId == null || !swerve) return false;
    const entry = this._byId()[jobId];
    if (!entry || !entry.job || entry.job.corrupt || entry.control) return false;
    if (!NEAR_MISS_SWERVE_PHASES.has(entry.job.phase)) return false;
    const untilSimT = Number(swerve.untilSimT);
    const aim = Number(swerve.aim);
    const now = finite(this.state && this.state.simTime, 0);
    if (!Number.isFinite(untilSimT) || !Number.isFinite(aim) || !(untilSimT > now)
      || untilSimT - now > NEAR_MISS_SWERVE_MAX_S) return false;
    entry.nearMissSwerve = { untilSimT, aim, strafe: Number(swerve.strafe) < 0 ? -1 : 1 };
    return true;
  },

  /** A live, honest jink lease. A lapsed or clock-rewound stamp is dropped on read. */
  _nearMissSwerving(entry, simT) {
    const swerve = entry && entry.nearMissSwerve;
    if (!swerve) return false;
    if (!(simT < swerve.untilSimT) || swerve.untilSimT - simT > NEAR_MISS_SWERVE_MAX_S
      || !NEAR_MISS_SWERVE_PHASES.has(entry.job && entry.job.phase) || entry.control) {
      entry.nearMissSwerve = null;
      return false;
    }
    return true;
  },

  resumeJob(jobId) {
    if (jobId == null) return false;
    const entry = this._byId()[jobId];
    if (!entry || !entry.job) return false;
    if (entry.control) return false;
    const wasFlee = entry.job.phase === NPC_JOB_PHASE.FLEE;
    // The traffic alarm lane clears when the violence ring goes quiet — but a lull is not a
    // departed attacker. A live job threat still inside the resume ring is exactly the
    // hysteresis case _reconcileThreatResult holds; force-resuming here strands the hull in
    // the dead band (inside RESUME_RADIUS to hold, outside FLEE_RADIUS to re-trigger) and it
    // sails back into the fight it just fled. Hold the flee and let proximity own the exit.
    if (wasFlee && entry.entityId != null && this.state.entities) {
      const hull = this.state.entities.get(entry.entityId);
      if (hull && hull.pos) {
        const radiusSq = RESUME_RADIUS * RESUME_RADIUS;
        for (const candidate of this._threatCandidates()) {
          if (!this._isJobThreat(candidate, hull) || !candidate.pos || candidate.id === hull.id) continue;
          const dx = candidate.pos.x - hull.pos.x;
          const dz = candidate.pos.z - hull.pos.z;
          if (dx * dx + dz * dz <= radiusSq) {
            entry.threatId = candidate.id;
            return false;
          }
        }
        // The self-radius is clear, but resuming is flying the route again — if the lane to
        // the next stop is still held by a hostile, the alarm-quiet lull is a trap with a
        // longer fuse. The reconcile owns this same call through _routeThreatBlocker; the
        // alarm seam must not skip it.
        const blocker = this._routeThreatBlocker(entry);
        if (blocker) {
          this._holdForRouteThreat(entry, blocker, finite(this.state.simTime, 0));
          return false;
        }
      }
    }
    resume(entry.job);
    // INF-073: a rescued worker says so. One contextual acknowledgment per genuine return —
    // the bus event for watchers, a short toast for the pilot, both cooled down per job.
    if (wasFlee && entry.job.phase !== NPC_JOB_PHASE.FLEE) this._noteResumed(entry, jobId, 'manual');
    entry.threatId = null;
    this._clearViolenceStamp(entry);
    this._threatQueryDirty = true;
    return true;
  },

  _noteResumed(entry, jobId, via) {
    if (!entry || !entry.job || !this.bus || typeof this.bus.emit !== 'function') return;
    const now = Number(this.state && this.state.simTime) || 0;
    // Every return is on the record; only the pilot-facing toast is cooled down.
    const quiet = Number.isFinite(entry.lastResumeAckT) && now - entry.lastResumeAckT < 60;
    if (!quiet) entry.lastResumeAckT = now;
    const kindLabel = { miner: 'Miner', hauler: 'Hauler', salvor: 'Salvor', tender: 'Tender', courier: 'Courier' }[entry.job.kind] || 'Crew';
    try {
      this.bus.emit('npcjobs:resumed', {
        jobId, kind: entry.job.kind, phase: entry.job.phase,
        sectorId: entry.sectorId || null, simTime: now, via: via || 'threat_clear',
      });
    } catch { /* advisory only */ }
    // OPENING-1b: no crew chatter while the opening rail speaks (the return stays on the record).
    if (!quiet && !openingQuiet(this.state)) {
      // INF-U6: a worker the PLAYER scattered does not thank the player for cover.
      const threat = entry.threatId != null && this.state.entities
        ? this.state.entities.get(entry.threatId)
        : null;
      const shotByPlayer = entry.threatId === (this.state && this.state.playerId)
        || (threat && threat.data && threat.data.isWingman === true);
      const text = shotByPlayer
        ? `${kindLabel} back to work. Watch your fire.`
        : `${kindLabel} back to work.`;
      try {
        this.bus.emit('toast', { text, kind: 'info', ttl: 4 });
      } catch { /* advisory only */ }
    }
  },

  _jobIdForEntity(entityId) {
    return this._jobLinkForEntity(entityId)?.jobId ?? null;
  },

  // INF-U6 v1: damage carrying the player's signature (own guns or wingman) interrupts
  // the victim's job and draws a protest. The proximity query never sees a clean player,
  // so without this a worker would drill through a whole magazine without reacting.
  _onPlayerDamage(p) {
    const attackerId = p && p.attackerId;
    if (attackerId == null || this.state == null) return;
    const playerId = this.state.playerId;
    let fromWing = false;
    if (attackerId !== playerId) {
      const attacker = this.state.entities && typeof this.state.entities.get === 'function'
        ? this.state.entities.get(attackerId)
        : null;
      if (!attacker || !attacker.data || attacker.data.isWingman !== true) return;
      fromWing = true;
    }
    const targetId = p.targetId;
    if (targetId == null || targetId === playerId) return;
    const jobId = this._jobIdForEntity(targetId);
    if (jobId == null) return;
    const entry = this._byId()[jobId];
    if (!entry || !entry.job || entry.job.corrupt) return;
    if (entry.job.phase === NPC_JOB_PHASE.COMPLETE) return;
    const now = finite(this.state && this.state.simTime, 0);
    if (!Number.isFinite(entry.playerHitT0) || now - entry.playerHitT0 > PLAYER_THREAT_WINDOW_S) {
      entry.playerHitT0 = now;
      entry.playerHits = 0;
    }
    entry.playerHits = (entry.playerHits || 0) + 1;
    const threat = { entityId: attackerId, untilSimT: now + PLAYER_THREAT_FLEE_S };
    const player = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(playerId)
      : null;
    if (player && player.pos) { threat.x = player.pos.x; threat.z = player.pos.z; }
    const wasFlee = entry.job.phase === NPC_JOB_PHASE.FLEE;
    this.interruptJob(jobId, threat);
    if (!wasFlee) this._noteThreatened(entry, jobId, fromWing);
    else if (entry.playerHits === PLAYER_THREAT_ESCALATE_HITS) {
      this._noteThreatened(entry, jobId, fromWing, true);
      this._scatterWorkSite(entry, jobId, threat);
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      try {
        this.bus.emit('npcjobs:threatened', {
          jobId, kind: entry.job.kind, sectorId: entry.sectorId || null,
          attackerId, fromWing, hits: entry.playerHits, simTime: now,
        });
      } catch { /* advisory only */ }
    }
  },

  _noteThreatened(entry, jobId, fromWing, escalated = false) {
    if (!entry || !entry.job || !this.bus || typeof this.bus.emit !== 'function') return;
    // A bump in the first lesson is an accident; nobody shouts over the instruction about it.
    if (!escalated && openingQuiet(this.state)) return;
    const now = Number(this.state && this.state.simTime) || 0;
    if (!escalated && Number.isFinite(entry.lastProtestT)
      && now - entry.lastProtestT < PLAYER_THREAT_PROTEST_COOLDOWN_S) return;
    entry.lastProtestT = now;
    const kindLabel = { miner: 'Miner', hauler: 'Hauler', salvor: 'Salvor', tender: 'Tender', courier: 'Courier', patrol: 'Patrol' }[entry.job.kind] || 'Crew';
    const line = escalated
      ? (fromWing ? 'Call off your dog or I call it in!' : 'Keep shooting and I call it in!')
      : (fromWing ? 'Hey! Your wingman is shooting a worker!' : 'Hey! I\'m working here!');
    try {
      this.bus.emit('toast', { text: `${kindLabel}: ${line}`, kind: 'warn', ttl: 4 });
    } catch { /* advisory only */ }
  },

  // INF-U6 v2: a worker shot past the escalation line screams, and the screaming
  // empties the site — every other job hull inside the scatter ring suspends too.
  _scatterWorkSite(victimEntry, victimJobId, threat) {
    if (!victimEntry) return;
    const victim = victimEntry.entityId != null && this.state.entities
      ? this.state.entities.get(victimEntry.entityId)
      : null;
    if (!victim || !victim.pos) return;
    const byId = this._byId();
    for (const jobId of Object.keys(byId)) {
      if (jobId === victimJobId) continue;
      const entry = byId[jobId];
      if (!entry || !entry.job || entry.job.corrupt || entry.control) continue;
      if (entry.job.phase === NPC_JOB_PHASE.COMPLETE || entry.job.phase === NPC_JOB_PHASE.FLEE) continue;
      const hull = entry.entityId != null && this.state.entities
        ? this.state.entities.get(entry.entityId)
        : null;
      if (!hull || !hull.pos) continue;
      const dx = hull.pos.x - victim.pos.x;
      const dz = hull.pos.z - victim.pos.z;
      if (dx * dx + dz * dz > PLAYER_THREAT_SCATTER_WU * PLAYER_THREAT_SCATTER_WU) continue;
      this.interruptJob(jobId, threat);
    }
  },

  // ── INF-U8: yard tender dispatch ──────────────────────────────────────────────
  _onPlayerDriveDown(p) {
    if (!p || p.subsystemId !== YARD_DISPATCH_DRIVE_ID) return;
    if (this.state == null || p.targetId !== this.state.playerId) return;
    this._requestYardDispatch();
  },

  _stepYardPending() {
    if (!this._yardPending) return;
    if (this._yardDispatch) {
      this._yardPending = false;
      return;
    }
    const now = finite(this.state.simTime, 0);
    if (now < finite(this._yardPendingNextT, 0)) return;
    if (!this._playerDriveDownNow()) {
      this._yardPending = false;
      return;
    }
    this._requestYardDispatch();
  },

  _onSaveLoadedYardCheck() {
    if (this.state == null || this._yardDispatch) return;
    if (!this._playerDriveDownNow()) return;
    this._requestYardDispatch();
  },

  // Combat-owned drive truth (same read as contactHail's tender-service check): a stale
  // disable stamp must never dispatch a truck for a healthy drive after Continue.
  _playerDriveDownNow() {
    const state = this.state;
    const runtime = state && state.combat && state.combat.entities
      && state.combat.entities[String(state.playerId)];
    const drive = runtime && runtime.subsystems && runtime.subsystems[YARD_DISPATCH_DRIVE_ID];
    return !!(drive && (drive.destroyed === true || drive.effectiveDisabled === true));
  },

  // A dead drive is a standing request: it stays pending (update() retries it every
  // YARD_PENDING_RETRY_S) until a truck is dispatched or the drive comes back. The cooldown only
  // throttles toasts and fresh spawns - it never strands a breakdown.
  _requestYardDispatch() {
    if (this._yardDispatch) {
      this._yardPending = false;
      return;
    }
    this._yardPending = true;
    const now = finite(this.state.simTime, 0);
    this._yardPendingNextT = now + YARD_PENDING_RETRY_S;
    if (isPlayerWanted(this.state)) {
      this._yardRefuse(now, 'Yard tender: we don\'t roll for WANTED hulls.');
      return;
    }
    let found = this._nearestYardTender();
    if (!found) found = this._reuseReturningOncallTender();
    if (!found) {
      if (now - (this._yardLastDispatchT || -Infinity) < YARD_DISPATCH_COOLDOWN_S) {
        this._yardRefuse(now, 'Yard tender: the last truck is still turning around \u2014 your call is queued.');
        return;
      }
      const oncall = this._spawnOncallTender();
      if (oncall && oncall.refusal) {
        this._yardRefuse(now, oncall.refusal);
        return;
      }
      if (oncall) found = oncall;
    }
    if (!found) {
      this._yardRefuse(now, 'No yard tender in range — you\'re on your own.');
      return;
    }
    const claimId = `yard-dispatch:${Number.isInteger(this.state.tick) ? this.state.tick : 0}`;
    const out = this.claimControl(found.jobId, { claimId, holder: 'yardDispatch' });
    if (!out || out.granted !== true) return;
    this._yardPending = false;
    this._yardDispatch = {
      jobId: found.jobId, claimId, arrived: false, repaired: false,
      lastRepairT: -Infinity, hotToastT: -Infinity,
    };
    this._yardLastDispatchT = now;
    if (this._oncall && this._oncall.jobId === found.jobId) this._oncall.phase = 'serve';
    if (this.bus && typeof this.bus.emit === 'function') {
      try {
        this.bus.emit('toast', { text: 'Yard tender en route — hold still.', kind: 'info', ttl: 4 });
        this.bus.emit('npcjobs:yardDispatch', { jobId: found.jobId, simTime: now });
      } catch { /* advisory only */ }
    }
  },

  _onPlayerDriveUp(p) {
    if (!p || p.subsystemId !== YARD_DISPATCH_DRIVE_ID) return;
    if (this.state == null || p.targetId !== this.state.playerId) return;
    this._yardPending = false;
    const dispatch = this._yardDispatch;
    if (!dispatch) return;
    const billed = dispatch.repaired === true;
    this.releaseControl(dispatch.jobId, dispatch.claimId);
    this._yardDispatch = null;
    this._sendOncallTenderHome(dispatch.jobId);
    if (this.bus && typeof this.bus.emit === 'function') {
      try {
        if (billed) {
          this.bus.emit('economy:chargeCredits', { amount: YARD_DISPATCH_FEE_CR, reason: 'yard_tender_callout' });
          this.bus.emit('toast', { text: `Drive's turning over. ${YARD_DISPATCH_FEE_CR} cr on the tab.`, kind: 'good', ttl: 4 });
        } else {
          this.bus.emit('toast', { text: 'Already turning over — no charge.', kind: 'info', ttl: 4 });
        }
        this.bus.emit('npcjobs:yardDispatchDone', { jobId: dispatch.jobId, billed });
      } catch { /* advisory only */ }
    }
  },

  _yardRefuse(now, text) {
    if (now - (this._yardLastRefuseT || -Infinity) < YARD_DISPATCH_COOLDOWN_S) return;
    this._yardLastRefuseT = now;
    if (this.bus && typeof this.bus.emit === 'function') {
      try {
        this.bus.emit('toast', { text, kind: 'warn', ttl: 4 });
      } catch { /* advisory only */ }
    }
  },

  _nearestYardTender() {
    const playerId = this.state && this.state.playerId;
    const player = playerId != null && this.state.entities
      ? this.state.entities.get(playerId)
      : null;
    if (!player || !player.pos) return null;
    const currentSector = this.state.world && this.state.world.currentSectorId;
    const byId = this._byId();
    let best = null;
    let bestD2 = Infinity;
    let bestId = '';
    for (const jobId of Object.keys(byId)) {
      const entry = byId[jobId];
      if (!entry || !entry.job || entry.job.kind !== NPC_JOB_KIND.TENDER) continue;
      if (entry.control || entry.job.corrupt || entry.job.phase === NPC_JOB_PHASE.COMPLETE) continue;
      if (entry.sectorId !== currentSector || entry.entityId == null) continue;
      const hull = this.state.entities.get(entry.entityId);
      if (!hull || hull.alive === false || !hull.pos) continue;
      const dx = hull.pos.x - player.pos.x;
      const dz = hull.pos.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > YARD_DISPATCH_RANGE_WU * YARD_DISPATCH_RANGE_WU) continue;
      if (d2 < bestD2 || (d2 === bestD2 && String(jobId) < bestId)) {
        best = { jobId, entry, hull };
        bestD2 = d2;
        bestId = String(jobId);
      }
    }
    return best;
  },

  // -- On-call yard tender ---------------------------------------------------------------------
  //
  // A repair yard answers a dead drive in any sector. The truck is a transient TENDER job: its
  // hull has no world record and no persistence mark, its job entry is skipped by serialize(),
  // and the existing dispatch flow (claimControl, travel, weld, bill on drive-up, release) runs
  // on it unchanged. After the weld it flies home under a second lease and is retired at the
  // station, so no hull is left loitering. One on-call truck at a time.

  _oncallStations() {
    const sectorId = this.state.world && this.state.world.currentSectorId;
    const live = this.state.world && this.state.world.activeSector
      && this.state.world.activeSector.stations;
    if (!sectorId || !Array.isArray(live)) return [];
    const sector = SECTORS.find((entry) => entry.id === sectorId);
    const out = [];
    for (const row of live) {
      const stationId = row && (row.stationId || (typeof row.id === 'string' ? row.id : null));
      if (!stationId || !row.pos || !Number.isFinite(row.pos.x) || !Number.isFinite(row.pos.z)) continue;
      const record = sector && (sector.stations || []).find((st) => st.id === stationId);
      if (!record || !Array.isArray(record.services) || !record.services.includes('repair')) continue;
      out.push({ stationId, record, pos: { x: row.pos.x, z: row.pos.z } });
    }
    return out;
  },

  /** Nearest in-range repair station that would serve the player, or the honest refusal. */
  _pickOncallStation(player) {
    let best = null;
    let bestD2 = Infinity;
    let refusal = null;
    let refusalD2 = Infinity;
    const refuse = (d2, text) => {
      if (d2 < refusalD2) { refusalD2 = d2; refusal = text; }
    };
    for (const station of this._oncallStations()) {
      const dx = station.pos.x - player.pos.x;
      const dz = station.pos.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > ONCALL_TENDER_RANGE_WU * ONCALL_TENDER_RANGE_WU) continue;
      const name = station.record.name || station.stationId;
      const outage = stationServiceOutage(this.state, station.stationId, 'repair');
      if (outage) {
        refuse(d2, `${name}'s repair bay is down (~${Math.max(1, Math.ceil(outage.remainingS / 60))} min) \u2014 you're on your own.`);
        continue;
      }
      const standing = this.state.factions && this.state.factions[station.record.factionId];
      const rep = standing && Number.isFinite(Number(standing.rep)) ? Number(standing.rep) : 0;
      if (!stationBerthAdmits(station.record, rep, this.state)) {
        refuse(d2, `${name} won't send a truck for you.`);
        continue;
      }
      if (d2 < bestD2 || (d2 === bestD2 && station.stationId < best.stationId)) {
        best = station;
        bestD2 = d2;
      }
    }
    return best ? { station: best } : { refusal };
  },

  _oncallHull() {
    const o = this._oncall;
    const hull = o && o.entityId != null && this.state.entities ? this.state.entities.get(o.entityId) : null;
    return hull && hull.alive !== false && hull.data && hull.data.onCallTender === true ? hull : null;
  },

  /** Returns { jobId, entry, hull } for a fresh on-call truck, { refusal } when a yard is in range
   *  but will not answer, or null when no repair yard is in range (the plain "on your own" line). */
  _spawnOncallTender() {
    const state = this.state;
    const player = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return null;
    if (this._oncall && this._oncallHull()) return null; // one at a time
    const picked = this._pickOncallStation(player);
    if (!picked.station) return picked.refusal ? { refusal: picked.refusal } : null;
    const { station } = picked;
    const sectorId = state.world.currentSectorId;
    const dx = player.pos.x - station.pos.x;
    const dz = player.pos.z - station.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const home = {
      x: station.pos.x + (dx / len) * ONCALL_TENDER_DEPART_WU,
      z: station.pos.z + (dz / len) * ONCALL_TENDER_DEPART_WU,
    };
    const spec = makeShipEntitySpec(ONCALL_TENDER_SHIP_ID, {
      team: 2,
      factionId: station.record.factionId || null,
      pos: home,
      rot: Math.atan2(dz, dx),
      fittings: [],
      ai: { archetype: 'passive', passive: true, spawnContext: 'yard_oncall', roe: 'hold_fire' },
    });
    spec.data = spec.data || {};
    const recordId = `oncall:${sectorId}:${station.stationId}`;
    const jobId = `job:${recordId}`;
    spec.data.onCallTender = true;
    spec.data.scanLabel = 'YARD TENDER \u2014 ON CALL';
    spec.data.sectorId = sectorId;
    spec.data.jobId = jobId;
    spec.data.jobKind = 'tender';
    spec.data.homeStationId = station.stationId;
    // R11: the depart point sits off the station hull on a lane traffic uses — a parked
    // tender is still a live body, so the shared contract seats it clear when it can.
    const tenderSeat = findClearSpawnPoint(state, {
      x: spec.pos.x, z: spec.pos.z,
      radius: Number.isFinite(spec.radius) ? spec.radius : 10,
      vel: spec.vel || null,
    });
    if (tenderSeat) { spec.pos.x = tenderSeat.x; spec.pos.z = tenderSeat.z; }
    const hull = this.helpers.spawnEntity(spec);
    if (!hull) return null;
    if (hull.data) hull.data.jobId = jobId;
    let job;
    try {
      job = createJob({
        id: jobId,
        kind: NPC_JOB_KIND.TENDER,
        sectorId,
        speed: 120,
        commissionS: ONCALL_JOB_SPAN_S,
        departS: ONCALL_JOB_SPAN_S,
        approachS: ONCALL_JOB_SPAN_S,
        workS: ONCALL_JOB_SPAN_S,
        route: [
          { id: 'berth', pos: { ...home }, label: 'Berth' },
          { id: 'client', pos: { x: player.pos.x, z: player.pos.z }, label: 'Client' },
        ],
      }, (state.meta && state.meta.seed) || 0);
    } catch {
      this._removeOncallHull(hull);
      return null;
    }
    const entry = {
      job,
      kind: job.kind,
      sectorId,
      worldRecordId: recordId,
      transient: true,
      entityId: hull.id,
      lastAdvanceSimT: finite(state.simTime, 0),
      threatId: null,
      towAttachmentId: null,
      towTargetId: null,
      towOwnerRef: null,
      towTargetRef: null,
      towNextScanSimT: 0,
    };
    this._byId()[jobId] = entry;
    this._invalidateJobIds();
    this._threatQueryDirty = true;
    this._oncall = {
      jobId, entityId: hull.id, stationId: station.stationId, home,
      phase: 'serve', returnClaimId: null, returnStartT: 0,
    };
    return { jobId, entry, hull };
  },

  _removeOncallHull(hull) {
    if (!hull) return;
    const attachments = this._combatAttachments();
    if (attachments && typeof attachments.listForEntity === 'function'
      && typeof attachments.breakAttachment === 'function') {
      for (const attachment of attachments.listForEntity(hull.id, true).slice()) {
        if (attachment && attachment.state === 'active') {
          attachments.breakAttachment(attachment, 'oncall_tender_retired', null);
        }
      }
    }
    const helpers = this.helpers;
    if (helpers && typeof helpers.removeEntity === 'function') {
      helpers.removeEntity(hull.id, { immediate: true, reason: 'oncall_tender_retired' });
    } else {
      hull.alive = false;
    }
  },

  _retireOncall(reason) {
    const o = this._oncall;
    this._oncall = null;
    if (!o) return;
    const hull = o.entityId != null && this.state.entities ? this.state.entities.get(o.entityId) : null;
    if (this._yardDispatch && this._yardDispatch.jobId === o.jobId) this._yardDispatch = null;
    const byId = this._byId();
    if (byId[o.jobId]) {
      byId[o.jobId].control = null;
      delete byId[o.jobId];
      this._invalidateJobIds();
    }
    if (hull && hull.data && hull.data.onCallTender === true) this._removeOncallHull(hull);
    if (this.bus && typeof this.bus.emit === 'function') {
      try { this.bus.emit('npcjobs:oncallTenderRetired', { jobId: o.jobId, reason }); } catch { /* advisory */ }
    }
  },

  /** Leftover on-call hulls (Continue, New Game) are removed so a re-request never doubles. */
  _retireOncallHulls() {
    this._oncall = null;
    const list = this.state && this.state.entityList;
    if (!Array.isArray(list)) return;
    for (const hull of list.slice()) {
      if (hull && hull.alive !== false && hull.data && hull.data.onCallTender === true) {
        this._removeOncallHull(hull);
      }
    }
  },

  /** A drive-down that arrives while the truck is flying home takes the same truck back. */
  _reuseReturningOncallTender() {
    const o = this._oncall;
    if (!o || o.phase !== 'return') return null;
    const entry = this._byId()[o.jobId];
    const hull = this._oncallHull();
    if (!entry || !hull) return null;
    if (entry.control && entry.control.claimId === o.returnClaimId) {
      this.releaseControl(o.jobId, o.returnClaimId);
    }
    return { jobId: o.jobId, entry, hull };
  },

  _sendOncallTenderHome(jobId) {
    const o = this._oncall;
    if (!o || o.jobId !== jobId) return;
    const entry = this._byId()[jobId];
    const hull = this._oncallHull();
    if (!entry || !hull || entry.sectorId !== (this.state.world && this.state.world.currentSectorId)) {
      this._retireOncall('truck_gone');
      return;
    }
    const claimId = `yard-oncall-return:${Number.isInteger(this.state.tick) ? this.state.tick : 0}`;
    const out = this.claimControl(jobId, { claimId, holder: 'yardOncallReturn' });
    if (!out || out.granted !== true) {
      this._retireOncall('claim_refused');
      return;
    }
    o.phase = 'return';
    o.returnClaimId = claimId;
    o.returnStartT = finite(this.state.simTime, 0);
  },

  _stepOncallTenderReturn() {
    const o = this._oncall;
    if (!o) return;
    const entry = this._byId()[o.jobId];
    const hull = this._oncallHull();
    if (!entry || !hull) {
      this._oncall = null;
      return;
    }
    if (o.phase !== 'return') return;
    if (!entry.control || entry.control.claimId !== o.returnClaimId) return;
    const now = finite(this.state.simTime, 0);
    const dx = o.home.x - hull.pos.x;
    const dz = o.home.z - hull.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= ONCALL_HOME_ARRIVE_WU || now - o.returnStartT >= ONCALL_RETURN_TIMEOUT_S) {
      this._retireOncall('home');
      return;
    }
    this._writeIntent(hull, dx / dist, dz / dist, dist > 600, Math.atan2(dz, dx));
  },

  _stepPlayerTenderDispatch(dt) {
    const dispatch = this._yardDispatch;
    if (!dispatch) return;
    const state = this.state;
    const entry = this._byId()[dispatch.jobId];
    const player = state.playerId != null && state.entities
      ? state.entities.get(state.playerId)
      : null;
    const hull = entry && entry.entityId != null && state.entities
      ? state.entities.get(entry.entityId)
      : null;
    const valid = entry && entry.control && entry.control.claimId === dispatch.claimId
      && hull && hull.alive !== false && hull.pos
      && player && player.alive !== false && player.pos
      && entry.sectorId === (state.world && state.world.currentSectorId);
    if (!valid) {
      const truckLost = entry && (!hull || hull.alive === false);
      this.releaseControl(dispatch.jobId, dispatch.claimId);
      this._yardDispatch = null;
      this._sendOncallTenderHome(dispatch.jobId);
      if (truckLost && this.bus && typeof this.bus.emit === 'function') {
        try {
          this.bus.emit('toast', { text: 'We lost the truck.', kind: 'warn', ttl: 4 });
        } catch { /* advisory only */ }
      }
      return;
    }
    const now = finite(state.simTime, 0);
    // Trucks, not gunships: hold clear of a hot breakdown until the sky clears.
    if (this._yardBreakdownHot(player)) {
      this._writeIntent(hull, 0, 0, false, hull.rot || 0, true);
      if (now - dispatch.hotToastT >= YARD_DISPATCH_HOT_TOAST_S) {
        dispatch.hotToastT = now;
        if (this.bus && typeof this.bus.emit === 'function') {
          try {
            this.bus.emit('toast', { text: 'Tender holding — too hot. Clear them or crawl to me.', kind: 'warn', ttl: 4 });
          } catch { /* advisory only */ }
        }
      }
      return;
    }
    const dx = player.pos.x - hull.pos.x;
    const dz = player.pos.z - hull.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > YARD_DISPATCH_ARRIVE_WU) {
      const nx = dist > 1e-6 ? dx / dist : 0;
      const nz = dist > 1e-6 ? dz / dist : 0;
      this._writeIntent(hull, nx, nz, dist > 600, Math.atan2(dz, dx));
      return;
    }
    this._writeIntent(hull, 0, 0, false, hull.rot || 0, true);
    if (!dispatch.arrived) {
      dispatch.arrived = true;
      if (this.bus && typeof this.bus.emit === 'function') {
        try {
          this.bus.emit('toast', { text: 'Tender alongside — welding.', kind: 'info', ttl: 4 });
        } catch { /* advisory only */ }
      }
    }
    if (now - dispatch.lastRepairT < YARD_DISPATCH_REPAIR_TICK_S) return;
    dispatch.lastRepairT = now;
    dispatch.repaired = true;
    if (this.bus && typeof this.bus.emit === 'function') {
      try {
        this.bus.emit('combat:repairSubsystem', {
          entityId: state.playerId,
          subsystemId: YARD_DISPATCH_DRIVE_ID,
          amount: 10000,
          reason: 'yard_tender_field_repair',
        });
      } catch { /* repair is load-bearing; a bus failure just retries next tick */ }
    }
  },

  _yardBreakdownHot(player) {
    return this._hotAt(player && player.pos);
  },

  /** Any non-passive hostile inside the hot ring around `pos` — shared by the player
   *  call-out and the crew response. Trucks do not weld inside a firefight. A lawful
   *  patrol standing over the wreck is ORDER, not heat — the same predicate the threat
   *  query uses (eligibleActiveHostile) decides what counts as danger. */
  _hotAt(pos) {
    if (!pos) return false;
    const list = queryLane(this.state, 'ships', this._hotShipScratch || (this._hotShipScratch = []), 'list');
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.alive === false || e.type !== 'ship' || e.team !== 1) continue;
      if (!eligibleActiveHostile(e)) continue;
      if (!e.pos) continue;
      const dx = e.pos.x - pos.x;
      const dz = e.pos.z - pos.z;
      if (dx * dx + dz * dz <= YARD_DISPATCH_HOT_WU * YARD_DISPATCH_HOT_WU) { list.length = 0; return true; }
    }
    list.length = 0;
    return false;
  },

  // ── INF-WF01 crew response: the yard's truck answers its own ─────────────────────────
  //
  // Until now the ONLY repair emitter in the game was the player's call-out: a working
  // hull whose drive was shot out anywhere sat dead forever while its job clock ran on.
  // design/VISION.md Part II gives every tender a sentence — "a tender services damaged
  // machinery" — and the Ceres authored chain (ev_tender_services_miner) owns only its own
  // staged cast. This closes the general relation: when a working crew hull's drive dies
  // within reach of a working tender, the tender's crew breaks off, flies to the casualty,
  // and welds it back into the shift. The player reads it as behavior (divert, hold
  // alongside, sparks, burn-away) and can change the outcome: protect it, shoot the truck,
  // or sit wanted on the wreck and watch the tender hold off.
  //
  // Ownership stays single-writer: the tender is driven through the same control lease the
  // player call-out uses; casualties that already belong to an authored Ceres incident
  // (data.ceresCausalEventId) are yielded; the player's own breakdown keeps INF-U8's path.
  // The casualty interrupts into FLEE with the attacker as threat — the kernel's own
  // distress state — so while it is dead in the water its route clock stops lying, and
  // after the weld the existing threat-clear machinery flies it out of danger and back to
  // work without a second resume path.

  _onDriveDown(p) {
    if (!p || p.subsystemId !== YARD_DISPATCH_DRIVE_ID) return;
    if (this.state == null) return;
    if (p.targetId === this.state.playerId) this._onPlayerDriveDown(p);
    else this._onCrewDriveDown(p);
  },

  _onDriveUp(p) {
    if (!p || p.subsystemId !== YARD_DISPATCH_DRIVE_ID) return;
    if (this.state == null) return;
    if (p.targetId === this.state.playerId) this._onPlayerDriveUp(p);
    else this._onCrewDriveUp(p);
  },

  // Reconstruct a standing request from the restored combat owner, never a saved numeric id
  // or a persisted control lease. This bounded job-bag scan also catches an unanswered crew
  // when its existing tender returns; it never spawns a second truck.
  _crewResponseOwnsFlight(entity) {
    const r = this._crewResponse;
    if (!r || !entity || entity.alive === false || this.state.entities?.get(entity.id) !== entity) return false;
    if (entity === r.tenderRef) return entity.occupantGeneration === r.tenderGeneration
      && this._byId()[r.jobId] === r.tenderEntry && r.tenderEntry.entityId === entity.id
      && entity.data?.worldRecordId === r.tenderEntry.worldRecordId && entity.data?.jobId === r.jobId
      && r.tenderEntry.control?.claimId === r.claimId;
    return entity === r.casualtyRef && entity.occupantGeneration === r.casualtyGeneration
      && this._byId()[r.casualtyJobId] === r.casualtyEntry
      && r.casualtyEntry.entityId === entity.id && !r.casualtyEntry.control
      && entity.data?.worldRecordId === r.casualtyEntry.worldRecordId && entity.data?.jobId === r.casualtyJobId;
  },

  _crewDriveState(entityId) {
    const drive = this.state?.combat?.entities?.[String(entityId)]?.subsystems?.[YARD_DISPATCH_DRIVE_ID];
    if (!drive) return null;
    if (drive.destroyed === true || drive.effectiveDisabled === true) return true;
    return drive.destroyed === false && drive.effectiveDisabled === false ? false : null;
  },

  _scanCrewCasualties() {
    if (this._crewResponse || !this.state) return;
    const now = finite(this.state.simTime, 0);
    if (now < this._crewScanNextT) return;
    this._crewScanNextT = now + CREW_RESPONSE_SCAN_S;
    const byId = this._byId();
    for (const jobId of this._jobIdList(byId)) {
      const entry = byId[jobId];
      if (!entry || entry.entityId == null || entry.sectorId !== this.state.world?.currentSectorId
        || entry.control || entry.job?.corrupt || entry.job?.phase === NPC_JOB_PHASE.COMPLETE
        || this._crewDriveState(entry.entityId) !== true) continue;
      const casualty = this.state.entities?.get(entry.entityId);
      if (!casualty || !this._nearestCrewTender(casualty)) continue;
      this._onCrewDriveDown({ targetId: entry.entityId, subsystemId: YARD_DISPATCH_DRIVE_ID });
      if (this._crewResponse) return;
    }
  },

  _onCrewDriveDown(p) {
    if (this.state == null || this._crewResponse) return;
    if (p.targetId == null || p.targetId === this.state.playerId) return;
    const now = finite(this.state.simTime, 0);
    if (now - finite(this._crewLastT, -Infinity) < CREW_RESPONSE_COOLDOWN_S) return;
    const casualty = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(p.targetId)
      : null;
    if (!casualty || casualty.alive === false || !casualty.pos || this._crewDriveState(casualty.id) === false) return;
    // An authored Ceres service incident (tender services miner / disabled hauler recovery)
    // owns its casualty end to end; a second responder would be a second owner of one story.
    // Other causal stamps are handoff choreography, not service — they do not block.
    if (casualty.data && CREW_RESPONSE_YIELD_CAUSAL_EVENTS.has(casualty.data.ceresCausalEventId)) return;
    // The cue stamp only exists while its chain link is live; the incident records are the
    // durable ownership truth and can exist before or without it. Match the casualty's stable
    // identity so a scripted disable can never have the tender claimed out from under its own
    // responder window — the incident then fails 'responder_control_refused' and the casualty
    // sits broken forever while a stolen tender idles on a response that resolves nothing.
    const casualtyWorldId = casualty.data && casualty.data.worldRecordId;
    const trafficState = this.state.traffic;
    if (casualtyWorldId && trafficState) {
      const disabledIncident = trafficState.ceresDisabledHaulerIncident;
      if (disabledIncident && disabledIncident.outcome == null
        && disabledIncident.haulerWorldRecordId === casualtyWorldId) return;
      const serviceIncident = trafficState.ceresTenderServiceIncident;
      if (serviceIncident && serviceIncident.state !== 'succeeded'
        && serviceIncident.state !== 'failed'
        && serviceIncident.minerWorldRecordId === casualtyWorldId) return;
    }
    const casualtyJobId = this._jobIdForEntity(p.targetId);
    if (casualtyJobId == null) return;
    const casualtyEntry = this._byId()[casualtyJobId];
    if (!casualtyEntry || !casualtyEntry.job || casualtyEntry.job.corrupt || casualtyEntry.control) return;
    if (casualtyEntry.job.phase === NPC_JOB_PHASE.COMPLETE) return;

    // The casualty's own distress: flee the attacker (the kernel's sticky threat state).
    // interruptJob is idempotent — a hull the player was already shooting is already fleeing.
    const attackerId = p.attackerId != null ? p.attackerId : null;
    const attacker = attackerId != null && this.state.entities
      ? this.state.entities.get(attackerId)
      : null;
    const threat = {
      entityId: attackerId,
      untilSimT: now + PLAYER_THREAT_FLEE_S,
      x: (attacker && attacker.pos) ? attacker.pos.x : casualty.pos.x,
      z: (attacker && attacker.pos) ? attacker.pos.z : casualty.pos.z,
    };
    this.interruptJob(casualtyJobId, threat);

    const found = this._nearestCrewTender(casualty);
    if (!found) {
      // Nobody on the clock within reach: the honest answer is the old one — the hull sits.
      // Still on the record, so the difference between "answered" and "unanswered" is data.
      this._emitCrewResponse('unanswered', { casualtyJobId, casualtyEntityId: p.targetId, attackerId });
      return;
    }
    const claimId = `crew-response:${Number.isInteger(this.state.tick) ? this.state.tick : 0}`;
    const out = this.claimControl(found.jobId, { claimId, holder: 'crewResponse' });
    if (!out || out.granted !== true) return;
    this._crewResponse = {
      jobId: found.jobId,
      claimId,
      casualtyJobId,
      casualtyEntityId: p.targetId,
      casualtyKind: casualtyEntry.job.kind,
      casualtyRef: casualty,
      casualtyGeneration: casualty.occupantGeneration,
      casualtyEntry,
      tenderRef: found.hull,
      tenderGeneration: found.hull.occupantGeneration,
      tenderEntry: found.entry,
      attackerId,
      arrived: false,
      weldStartT: -Infinity,
      welded: false,
      fallbackAt: -Infinity,
      holdToastT: -Infinity,
      holdSinceT: -Infinity,
    };
    this._crewLastT = now;
    this._crewToast(casualty.pos, `${crewKindLabel(casualtyEntry.job.kind)} drive is down — the yard tender breaks off to help.`, 'info');
    this._emitCrewResponse('dispatched', {
      jobId: found.jobId, casualtyJobId, casualtyEntityId: p.targetId, attackerId,
      pos: { x: casualty.pos.x, z: casualty.pos.z },
    });
  },

  /** Nearest working tender for a crew casualty: the player call-out's search, anchored on
   *  the casualty instead of the player and refusing to answer with the casualty itself. */
  _nearestCrewTender(casualty) {
    if (!casualty || !casualty.pos) return null;
    const currentSector = this.state.world && this.state.world.currentSectorId;
    const byId = this._byId();
    let best = null;
    let bestD2 = Infinity;
    let bestId = '';
    for (const jobId of this._jobIdList(byId)) {
      const entry = byId[jobId];
      if (!entry || !entry.job || entry.job.kind !== NPC_JOB_KIND.TENDER) continue;
      if (entry.control || entry.job.corrupt || entry.job.phase === NPC_JOB_PHASE.COMPLETE) continue;
      if (entry.sectorId !== currentSector || entry.entityId == null) continue;
      if (entry.transient === true) continue;
      if (entry.entityId === casualty.id) continue;
      const hull = this.state.entities.get(entry.entityId);
      if (!hull || hull.alive === false || !hull.pos || this._crewDriveState(hull.id) === true) continue;
      const dx = hull.pos.x - casualty.pos.x;
      const dz = hull.pos.z - casualty.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > CREW_RESPONSE_RANGE_WU * CREW_RESPONSE_RANGE_WU) continue;
      if (d2 < bestD2 || (d2 === bestD2 && String(jobId) < bestId)) {
        best = { jobId, entry, hull };
        bestD2 = d2;
        bestId = String(jobId);
      }
    }
    return best;
  },

  _stepCrewResponse(dt) {
    void dt;
    const response = this._crewResponse;
    if (!response) return;
    const state = this.state;
    const entry = this._byId()[response.jobId];
    const tender = entry && entry.entityId != null && state.entities
      ? state.entities.get(entry.entityId)
      : null;
    const casualty = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(response.casualtyEntityId)
      : null;
    const valid = entry && entry.control && entry.control.claimId === response.claimId
      && entry === response.tenderEntry && tender === response.tenderRef
      && tender.occupantGeneration === response.tenderGeneration
      && tender.alive !== false && tender.pos && this._crewDriveState(tender.id) !== true;
    if (!valid) {
      this._finishCrewResponse('responder_lost');
      return;
    }
    if (!casualty || casualty !== response.casualtyRef
      || casualty.occupantGeneration !== response.casualtyGeneration
      || this._byId()[response.casualtyJobId] !== response.casualtyEntry
      || response.casualtyEntry.entityId !== casualty.id
      || casualty.alive === false || !casualty.pos) {
      // The casualty died under the truck: the run is over, the yard goes home.
      this._finishCrewResponse('casualty_lost');
      return;
    }
    if (response.casualtyEntry.control) {
      // An authored handoff acquired this still-live crew. Yield, do not call it a death
      // or steal its new controller's hull to force the rescue to finish.
      this._finishCrewResponse('ownership_lost', 'casualty_claimed');
      return;
    }
    const now = finite(state.simTime, 0);
    if (this._crewDriveState(casualty.id) === false) {
      this._finishCrewResponse(response.welded ? 'repaired' : 'already_operational', 'combat_state');
      return;
    }
    if (response.welded && now > response.fallbackAt) {
      this._finishCrewResponse('repair_unconfirmed', 'timeout');
      return;
    }
    // Trucks, not gunships, for their own crews too: hold clear until the sky over the
    // casualty clears. A wanted attacker looming over the wreck holds the truck as well.
    const attacker = response.attackerId != null && state.entities
      ? state.entities.get(response.attackerId)
      : null;
    const attackerIsWantedPlayer = !!(attacker
      && (attacker.id === state.playerId
        || (attacker.data && attacker.data.isWingman === true))
      && isPlayerWanted(state));
    const attackerNear = !!(attacker && attacker.pos
      && Math.hypot(attacker.pos.x - casualty.pos.x, attacker.pos.z - casualty.pos.z)
        <= CREW_RESPONSE_HOT_WU);
    if (this._hotAt(casualty.pos) || (attackerNear && attackerIsWantedPlayer)) {
      if (!response.welded) { response.arrived = false; response.weldStartT = -Infinity; }
      if (!Number.isFinite(response.holdSinceT)) response.holdSinceT = now;
      if (now - response.holdSinceT > CREW_RESPONSE_HOLD_MAX_S) {
        // Nobody cleared the wreck: the yard's answer ends honestly and the truck goes home.
        this._crewToast(casualty.pos, 'No clear sky — the tender gives up and heads home.', 'warn');
        this._finishCrewResponse('gave_up');
        return;
      }
      this._writeIntent(tender, 0, 0, false, tender.rot || 0, true);
      if (now - response.holdToastT >= YARD_DISPATCH_HOT_TOAST_S) {
        response.holdToastT = now;
        this._crewToast(casualty.pos, 'Tender holding off — too hot to weld.', 'warn');
      }
      return;
    }
    response.holdSinceT = -Infinity;
    const dx = casualty.pos.x - tender.pos.x;
    const dz = casualty.pos.z - tender.pos.z;
    const dist = Math.hypot(dx, dz);
    // Flight V3 consumes local side/forward commands, not world X/Z. Match casualty drift
    // with the tender's authored RCS and settle outside both hulls before a continuous weld.
    const profile = resolvePropulsionProfile(tender, state);
    const pulse = profile.family === DRIVE_FAMILIES.PULSE_PLATE;
    const tenderRadius = hullEnvelopeWu(tender);
    const standoff = Math.max(tenderRadius + hullEnvelopeWu(casualty) + 22, 90);
    const closing = Math.min(35, Math.max(0, dist - standoff) * 0.5);
    let desiredX = (casualty.vel?.x || 0) + dx / Math.max(1, dist) * closing;
    let desiredZ = (casualty.vel?.z || 0) + dz / Math.max(1, dist) * closing;
    // The refinery tender starts beside a solid station. A straight pursuit through its
    // measured hull just spins the truck against the collider; skirt that existing hull.
    let detouring = false;
    const stations = queryLane(state, 'stations', this._crewStations || (this._crewStations = []));
    for (const station of stations) {
      if (!station.pos) continue;
      const sx = tender.pos.x - station.pos.x, sz = tender.pos.z - station.pos.z;
      const radius = hullEnvelopeWu(station) + tenderRadius + 18;
      const along = clamp(-(sx * dx + sz * dz) / Math.max(1, dist * dist), 0, 1);
      if (Math.hypot(sx + dx * along, sz + dz * along) >= radius) continue;
      const radial = Math.hypot(sx, sz), ux = sx / Math.max(1, radial), uz = sz / Math.max(1, radial);
      const cross = sx * (casualty.pos.z - station.pos.z) - sz * (casualty.pos.x - station.pos.x);
      const side = cross >= 0 ? 1 : -1;
      const outward = clamp((radius + 12 - radial) * 0.8, 0, 35);
      const tangent = radial < radius - 5 ? 0 : 25;
      desiredX = ux * outward - uz * side * tangent;
      desiredZ = uz * outward + ux * side * tangent;
      detouring = true;
      break;
    }
    stations.length = 0;
    const dvx = desiredX - (tender.vel?.x || 0);
    const dvz = desiredZ - (tender.vel?.z || 0);
    const c = Math.cos(tender.rot || 0), s = Math.sin(tender.rot || 0);
    const forward = dvx * c + dvz * s, side = -dvx * s + dvz * c;
    const main = pulse ? profile.rcsForwardAccel : profile.mainAccel;
    const reverse = pulse ? profile.rcsReverseAccel : profile.reverseAccel;
    const strafe = pulse ? profile.rcsStrafeAccel : profile.strafeAccel;
    this._writeIntent(tender, clamp(side / Math.max(1, strafe), -1, 1),
      clamp(forward / Math.max(1, forward < 0 ? reverse : main), -1, 1),
      false, Math.atan2(dz, dx), false);
    const relativeSpeed = Math.hypot((tender.vel?.x || 0) - (casualty.vel?.x || 0),
      (tender.vel?.z || 0) - (casualty.vel?.z || 0));
    if (detouring || dist > Math.max(CREW_RESPONSE_ARRIVE_WU, standoff + 12) || relativeSpeed > 8) {
      if (!response.welded) { response.arrived = false; response.weldStartT = -Infinity; }
      return;
    }
    if (!response.arrived) {
      response.arrived = true;
      response.weldStartT = now;
      this._crewToast(casualty.pos, `Tender alongside — welding the ${crewKindLabel(response.casualtyKind).toLowerCase()} back together.`, 'info');
      this._emitCrewResponse('welding', { jobId: response.jobId, casualtyJobId: response.casualtyJobId, pos: { x: casualty.pos.x, z: casualty.pos.z } });
      return;
    }
    if (!response.welded) {
      // The weld takes a working beat the player can watch — not an instant teleport-fix.
      if (now - response.weldStartT < CREW_RESPONSE_WELD_S) return;
      response.welded = true;
      response.fallbackAt = now + CREW_RESPONSE_CONFIRM_TIMEOUT_S;
      this._emitCrewResponse('welded', { jobId: response.jobId, casualtyJobId: response.casualtyJobId });
      if (this._crewResponse !== response) return;
      if (!this._crewResponseOwnsFlight(casualty) || !this._crewResponseOwnsFlight(tender)) {
        this._finishCrewResponse('ownership_lost');
        return;
      }
      try {
        this.bus.emit('combat:repairSubsystem', {
          entityId: response.casualtyEntityId,
          subsystemId: YARD_DISPATCH_DRIVE_ID,
          amount: 10000,
          reason: 'crew_field_repair',
        });
      } catch { /* Unconfirmed below; no timer can turn a failed command into a repair. */ }
      return;
    }
    // A missing confirmation releases the truck honestly, leaving the disabled casualty
    // eligible for a later attempt. It must never claim that the drive is turning over.
    if (now > response.fallbackAt) this._finishCrewResponse('repair_unconfirmed', 'timeout');
  },

  _onCrewDriveUp(p) {
    const response = this._crewResponse;
    if (!response || p.targetId !== response.casualtyEntityId
      || this.state.entities?.get(p.targetId) !== response.casualtyRef
      || response.casualtyRef.occupantGeneration !== response.casualtyGeneration
      || this._byId()[response.casualtyJobId] !== response.casualtyEntry
      || this._crewDriveState(p.targetId) !== false) return;
    this._finishCrewResponse('repaired', 'drive_up');
  },

  _finishCrewResponse(reason, via = null) {
    const response = this._crewResponse;
    if (!response) return;
    this._crewResponse = null;
    this.releaseControl(response.jobId, response.claimId);
    const casualty = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(response.casualtyEntityId)
      : null;
    if (reason === 'repaired' && casualty && casualty.pos) {
      // The casualty stays in its kernel flee state; the existing threat-clear machinery
      // flies it out of danger and resumes the shift once the attacker is beyond the
      // resume ring. No second resume path here.
      this._crewToast(casualty.pos, `Drive's turning over — the ${crewKindLabel(response.casualtyKind).toLowerCase()} is back on the clock.`, 'good');
    }
    this._emitCrewResponse(reason, {
      jobId: response.jobId, casualtyJobId: response.casualtyJobId,
      casualtyEntityId: response.casualtyEntityId, via,
    });
  },

  /** World-voice surface for the crew response, gated to what a player near the casualty
   *  could actually witness — no galaxy-wide narration of far-away work. */
  _crewToast(pos, text, kind) {
    if (!pos || !this.bus || typeof this.bus.emit !== 'function') return;
    const player = this.state.playerId != null && this.state.entities
      ? this.state.entities.get(this.state.playerId)
      : null;
    if (!player || !player.pos) return;
    const dx = player.pos.x - pos.x;
    const dz = player.pos.z - pos.z;
    if (dx * dx + dz * dz > CREW_RESPONSE_TOAST_RANGE_WU * CREW_RESPONSE_TOAST_RANGE_WU) return;
    try {
      this.bus.emit('toast', { text, kind: kind || 'info', ttl: 4 });
    } catch { /* advisory only */ }
  },

  _emitCrewResponse(stage, extra = {}) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const now = Number(this.state && this.state.simTime) || 0;
    try {
      this.bus.emit('npcjobs:crewResponse', {
        schema: 'spaceface.npcCrewResponse.v1',
        stage, simTime: now, ...extra,
      });
    } catch { /* advisory only */ }
  },

  _reconcileThreatResult(entry, resultId) {
    const job = entry.job;
    if (!job || job.corrupt || job.phase === NPC_JOB_PHASE.COMPLETE) return;
    const nearest = resultId != null && this.state.entities
      ? this.state.entities.get(resultId)
      : null;
    const observer = entry.entityId != null && this.state.entities
      ? this.state.entities.get(entry.entityId) : null;
    const liveHostile = this._isJobThreat(nearest, observer)
      ? nearest
      : null;
    const now = finite(this.state && this.state.simTime, 0);
    const violenceActive = Number.isFinite(entry.violenceUntilSimT) && now < entry.violenceUntilSimT;
    if (job.phase === NPC_JOB_PHASE.FLEE) {
      if (liveHostile) {
        entry.threatId = liveHostile.id;
        if (!violenceActive) this._clearViolenceStamp(entry);
        return;
      }
      if (violenceActive) return;
      // SF-082: the self-radius is clear but the remembered threat may still be parked on the
      // stop this leg was flying to — resuming then is flying straight back into the trap.
      const blocker = this._routeThreatBlocker(entry);
      if (blocker) {
        this._holdForRouteThreat(entry, blocker, now);
        return;
      }
      entry.routeHold = null;
      resume(job);
      // INF-073: the threat is gone and the worker returns — acknowledge the rescue once.
      for (const [jobId, candidate] of Object.entries(this._byId())) {
        if (candidate === entry) { this._noteResumed(entry, jobId, 'threat_clear'); break; }
      }
      entry.threatId = null;
      this._clearViolenceStamp(entry);
      return;
    }
    if (liveHostile) {
      interrupt(job, { entityId: liveHostile.id });
      entry.threatId = liveHostile.id;
    }
  },

  _isJobThreat(entity, observer = null) {
    if (!entity || entity.alive === false || entity.type !== 'ship') return false;
    if (entity.id === this.state?.playerId) return isPlayerWanted(this.state);
    if (!observer) return entity.team === 1 && eligibleActiveHostile(entity);
    if (isHostileForAI(this.state, observer, entity)) return true;
    // Neutral team-2 civilians still evade active team-1 threats even though the AI
    // engagement oracle correctly forbids them from engaging one another.
    return !!(observer && observer.team === 2 && entity.team === 1 && eligibleActiveHostile(entity));
  },

  /**
   * Live ship candidates for the threat scans, rebuilt at most once per tick per
   * index version. `_isJobThreat` only ever returns true for ships, so walking
   * the full `entities.values()` (rocks, wrecks, payloads) per call multiplied
   * the resume/threat checks by an order of magnitude for nothing.
   */
  _threatCandidates() {
    const state = this.state;
    const index = state && state.entityIndex;
    const entities = state && state.entities;
    const indexVersion = index && Number.isFinite(index.version) ? index.version : null;
    const tick = Number.isSafeInteger(state && state.tick) ? state.tick : null;
    const cache = this._threatCandidateCache;
    if (cache && cache.tick === tick && cache.indexVersion === indexVersion) return cache.list;
    const indexed = entityIndexReady(state)
      && (Array.isArray(index.ships) || Array.isArray(index.shipLike));
    const order = Array.isArray(state.entityList) ? 'list' : 'map';
    const source = queryLane(state, 'ships', this._threatShipScratch || (this._threatShipScratch = []), order);
    const list = [];
    for (let i = 0; i < source.length; i++) {
      const entity = source[i];
      if (!entity || entity.alive === false || entity.type !== 'ship') continue;
      // The index lanes track entityList, which a raw `entities.delete()` does not prune:
      // the removed ship can linger here with `alive` still true where the old map scan
      // could not see it. Membership must come from the map, not the lane row.
      if (entities && typeof entities.get === 'function' && entities.get(entity.id) !== entity) continue;
      list.push(entity);
    }
    source.length = 0;
    // Without an index version there is no cheap membership signal — keep the
    // legacy fresh-scan semantics rather than hide a mid-tick spawn or map delete.
    if (indexed && indexVersion != null) this._threatCandidateCache = { tick, indexVersion, list };
    return list;
  },

  /**
   * SF-082: the remembered threat is off the hull's resume ring — but is a hostile parked on
   * the stop this job would resume into? Any live job threat within the guard ring of the
   * pending stop closes the leg (not just the one that first interrupted — a second pirate on
   * the dock is the same trap). A patrol's route IS the fight, so it is exempt.
   */
  _routeThreatBlocker(entry) {
    const job = entry && entry.job;
    if (!job || job.corrupt || job.kind === NPC_JOB_KIND.PATROL) return null;
    let idx = job.routeIndex;
    const prior = job.preInterruptPhase;
    if (prior === NPC_JOB_PHASE.TRANSIT || prior === NPC_JOB_PHASE.RETURN) idx += 1;
    const wp = Array.isArray(job.route) ? job.route[idx] : null;
    if (!wp || !wp.pos) return null;
    const hull = entry.entityId != null && this.state.entities
      ? this.state.entities.get(entry.entityId)
      : null;
    const docked = this._stopContestedBy(wp.pos, hull);
    if (docked) return docked;
    // The dock is clear but the lane to it may not be: a hostile sitting on the leg this
    // hull must transit is the same ambush with a longer fuse. Resuming anyway is sailing
    // straight into the corridor the pirates already hold — the prior stop is the fallback.
    if (hull && hull.pos) return this._legContestedBy(hull.pos, wp.pos, hull);
    return null;
  },

  /**
   * The nearest live job threat lying within the route-guard band of the leg a hull would
   * resume along, or null when the corridor is clear. Guard-ring semantics match the dock
   * check: a pirate within the ring of the transit line IS the trap, wherever on it it sits.
   */
  _legContestedBy(from, to, observer = null) {
    if (!from || !to || !this.state.entities) return null;
    const lx = to.x - from.x;
    const lz = to.z - from.z;
    const len2 = lx * lx + lz * lz;
    let best = null;
    let bestD2 = ROUTE_GUARD_WU * ROUTE_GUARD_WU;
    for (const entity of this._threatCandidates()) {
      if (!this._isJobThreat(entity, observer) || !entity.pos) continue;
      const t = len2 > 1e-9
        ? Math.max(0, Math.min(1,
            ((entity.pos.x - from.x) * lx + (entity.pos.z - from.z) * lz) / len2))
        : 0;
      const px = from.x + lx * t;
      const pz = from.z + lz * t;
      const dx = entity.pos.x - px;
      const dz = entity.pos.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) { bestD2 = d2; best = entity; }
    }
    return best;
  },

  /** The nearest live job threat within the route-guard ring of a stop, or null when clear. */
  _stopContestedBy(pos, observer = null) {
    if (!pos || !this.state.entities) return null;
    let best = null;
    let bestD2 = ROUTE_GUARD_WU * ROUTE_GUARD_WU;
    for (const entity of this._threatCandidates()) {
      if (!this._isJobThreat(entity, observer) || !entity.pos) continue;
      const dx = entity.pos.x - pos.x;
      const dz = entity.pos.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) { bestD2 = d2; best = entity; }
    }
    return best;
  },

  /**
   * SF-082: choose and hold ONE safer continuation. The fallback is the nearest authored stop
   * at or behind the interrupted leg that sits outside the threat ring — falling back the way
   * it came, never pushing deeper past the guns — or, when no stop is safe, the hull's own
   * position. While held, the job cries for help on a bounded cadence: a real position, a real
   * cause, and a player who can end the wait by removing the threat. Route and manifest are
   * never mutated, so clearing the lane resumes the exact interrupted leg.
   */
  _holdForRouteThreat(entry, threat, now) {
    const job = entry.job;
    const hull = entry.entityId != null && this.state.entities
      ? this.state.entities.get(entry.entityId) : null;
    if (!entry.routeHold || entry.routeHold.threatId !== threat.id) {
      let px = hull && hull.pos ? hull.pos.x : 0;
      let pz = hull && hull.pos ? hull.pos.z : 0;
      let best = null;
      let bestD2 = Infinity;
      const lastIdx = Math.min(job.routeIndex, (job.route ? job.route.length : 1) - 1);
      for (let i = lastIdx; i >= 0; i--) {
        const wp = job.route[i];
        if (!wp || !wp.pos) continue;
        if (this._stopContestedBy(wp.pos, hull)) continue; // contested by any hostile to this worker
        const hd2 = (wp.pos.x - px) * (wp.pos.x - px) + (wp.pos.z - pz) * (wp.pos.z - pz);
        if (hd2 < bestD2) { bestD2 = hd2; best = wp; }
      }
      if (best) { px = best.pos.x; pz = best.pos.z; }
      entry.routeHold = {
        threatId: threat.id, x: px, z: pz,
        label: best ? routeHoldPlaceName(best) : null,
        since: now,
      };
    }
    // NOTICE-01: the cry's cadence lives on the entry, not the hold row — a recreated hold
    // (threat swap, or resume→re-hold on the next re-check) must not reset the clock and bark
    // again on the same cycle it cleared on. Once when the lane goes hot, then bounded: at most
    // one cry per ROUTE_HOLD_DISTRESS_S per hull.
    if (now - (entry.holdDistressT ?? -Infinity) >= ROUTE_HOLD_DISTRESS_S) {
      entry.holdDistressT = now;
      const kindLabel = { miner: 'Miner', hauler: 'Hauler', salvor: 'Salvor', tender: 'Tender', courier: 'Courier', patrol: 'Patrol' }[job.kind] || 'Crew';
      const where = entry.routeHold.label ? `at ${entry.routeHold.label}` : 'where I sit';
      if (this.bus && typeof this.bus.emit === 'function') {
        try {
          if (!openingQuiet(this.state)) this.bus.emit('toast', { text: `${kindLabel}: Lane's hot. Holding ${where}.`, kind: 'warn', ttl: 4 });
          this.bus.emit('npcjobs:distress', {
            jobId: job.id, kind: job.kind, sectorId: entry.sectorId || null,
            threatId: threat.id,
            hullId: hull ? hull.id : null,
            pos: hull && hull.pos ? { x: hull.pos.x, z: hull.pos.z } : null,
            hold: { x: entry.routeHold.x, z: entry.routeHold.z },
            simTime: now,
          });
        } catch { /* advisory only */ }
      }
    }
  },

  _threatResultWithWantedPlayer(request) {
    if (!request || !isPlayerWanted(this.state)) return request ? request.resultId : null;
    const player = this.state.entities && this.state.playerId != null
      ? this.state.entities.get(this.state.playerId)
      : null;
    if (!player || player.alive === false || player.type !== 'ship' || !player.pos) return request.resultId;
    const dx = player.pos.x - request.x;
    const dz = player.pos.z - request.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > request.radiusSq) return request.resultId;
    if (request.resultId == null || d2 < request.bestDistanceSq) return player.id;
    if (d2 === request.bestDistanceSq && String(player.id) < String(request.resultId)) return player.id;
    return request.resultId;
  },

  _onFarActorShelved(p) {
    if (!p || p.jobId == null) return;
    const byId = this._byId();
    const entry = byId[p.jobId] || byId['job:' + p.jobId];
    if (!entry || !entry.job) return;
    virtualize(entry.job);
    entry.entityId = null;
    entry.entityRef = null;
    entry.threatId = null;
    this._goneIndexDirty = true;
  },

  _onFarActorRestored(p) {
    if (!p || (p.jobId == null && !p.entity)) return;
    const simT = finite(this.state.simTime, 0);
    const byId = this._byId();
    const entry = (p.jobId && (byId[p.jobId] || byId['job:' + p.jobId])) || null;
    if (entry) this._tryRelink(entry, simT);
  },

  // ── sector transitions: virtualize on exit, re-link + advance on enter ───────────────────────
  _onSectorExit(p) {
    const sectorId = p && p.sectorId;
    if (!sectorId) return;
    if (this._oncall) this._retireOncall('sector_exit');
    const byId = this._byId();
    for (const jobId of Object.keys(byId)) {
      const entry = byId[jobId];
      if (!entry || entry.sectorId !== sectorId) continue;
      if (entry.orchardAssist) { this._finishTowAssist(entry,jobId,'sector_exit'); continue; }
      // Keep the record; drop the live link. lastAdvanceSimT already holds the last live-advance time,
      // which is (to within a tick) the exit time — the anchor the re-entry catch-up measures from.
      let ent = this._entryActorForCleanup(entry);
      const realTargetJobBinding = this._ceresRealTargetJobBinding(jobId);
      if (ent && realTargetJobBinding
        && !this._hasRetainedCeresRealTargetReleaseActor(jobId, entry, ent)) {
        // Exit virtualizes the authoritative job regardless, but actor cleanup belongs only to the
        // previously admitted exact object/data identity. A same-id clone or in-place semantic
        // reclassification is foreign authority and must keep its marker/brake byte-for-byte.
        ent = null;
      }
      clearRouteBrake(ent);
      if (ent && ent.data && ent.data.jobId === jobId) {
        delete ent.data.jobId;
        delete ent.data.jobPhase;
        delete ent.data.jobProgress;
      }
      this._clearTugAttachment(entry, 'npc_tow_sector_exit');
      virtualize(entry.job);
      if (entry.job.payload?.prospectorField) {
        entry._prospectorTarget = null;
        entry._prospectorNeedsRebind = true;
      }
      entry.entityId = null;
      entry.entityRef = null;
      entry.threatId = null;
      this._goneIndexDirty = true;
      this._clearViolenceStamp(entry);
    }
    if (sectorId === CERES_ACTIVITY_SECTOR_ID) {
      this._resetCeresEscortAuthority();
      this._resetCeresRealTargetAuthority();
    }
  },

  _onSectorEnter(p) {
    const sectorId = p && p.sectorId;
    if (!sectorId) return;
    // A sector handoff is exactly when scavenger/pirate rosters change — sweep on the next update
    // instead of waiting out the poll cadence.
    this._ceresSweepDirty = true;
    // Exit, deserialize/newGame, and seed changes own hard cache resets. Enter is a bounded
    // revalidation seam, including same-sector continuous handoffs; resetting here would erase a
    // previously admitted terminal identity before a persistent actor ambiguity can preserve it.
    // Re-link is done lazily in update() once the producer has rematerialized the hulls this tick;
    // an immediate pass here also catches hulls already present (continuous handoff).
    const simT = finite(this.state.simTime, 0);
    const byId = this._byId();
    for (const jobId of Object.keys(byId)) {
      const entry = byId[jobId];
      if (!entry || entry.sectorId !== sectorId) continue;
      if (entry.entityId == null) {
        this._tryRelink(entry, simT);
        continue;
      }
      const entity = this.state.entities && this.state.entities.get(entry.entityId);
      const realTargetBinding = this._ceresRealTargetJobBinding(jobId);
      if (entity && realTargetBinding
        && !this._hasRetainedCeresRealTargetMaterializedActor(jobId, entry, entity)) {
        if (this._hasRetainedCeresRealTargetActorAmbiguity(jobId, entry, entity)) {
          // A spawn seam may already have recorded this exact actor plus a malformed durable-record
          // contender. Preserve that fail-closed ambiguity for the real removal event, but do not use
          // enter to scan, admit terminal identity, or restore movement while uniqueness is false.
          // A same-key entry/job wrapper replacement must still consume pre-ambiguity terminal refs;
          // restoring the old wrappers later cannot revive authority without a legitimate seam.
          this._invalidateCeresRealTargetTerminalAuthorityIfReplaced(
            realTargetBinding,
            entry,
            entity,
          );
          continue;
        }
        // Same-sector enter may revalidate only an already-admitted materialized actor. A semantic
        // clone at the same numeric id cannot bootstrap authority from equal values; first admission
        // remains producer assignment, or virtual relink after a real lifecycle reset.
        this._clearCeresRealTargetsForJob(jobId, true);
        continue;
      }
      if (entity) this._refreshCeresRealTargetsForEntry(entry, entity);
    }
  },

  /** Find the rematerialized hull for a virtual job (by worldRecordId), advance the away time, materialize. */
  _tryRelink(entry, simT) {
    const entity = this._findEntityByRecordId(entry.worldRecordId);
    if (!entity) return false;
    const formationSlot = this._ceresFormationSlotForWorldRecordId(entry.worldRecordId);
    const realTargetActor = this._ceresRealTargetActorBinding(entry.worldRecordId);
    if (realTargetActor) {
      if (!this._isCanonicalCeresRealTargetEntry(realTargetActor, entry, entity, false)) return false;
      const authority = this._ensureCeresRealTargetAuthority();
      for (const binding of authority.bindings) {
        if (binding.jobId !== realTargetActor.jobId) continue;
        if ((binding.entryRef && binding.entryRef !== entry)
          || (binding.jobRef && binding.jobRef !== entry.job)
          || (binding.actorRef && binding.actorRef !== entity)
          || (binding.actorDataRef && binding.actorDataRef !== entity.data)
          || (binding.routeRef && binding.routeRef !== entry.job.route)) return false;
      }
    }
    // Advance the whole offscreen interval in ONE aggregated call, resuming across the (never-hit-in-
    // practice) transition cap so a pathological dt cannot silently drop transitions. NO sink here:
    // offscreen catch-up is historical — replaying thousands of past-phase intents on the live bus
    // would be both wrong (they didn't happen on-screen) and, under a pathological dt, unbounded.
    // The job STATE advances truthfully; only the current on-screen materialization is surfaced.
    const elapsed = Math.min(MAX_CATCHUP_S, Math.max(0, simT - finite(entry.lastAdvanceSimT, simT)));
    if (elapsed > 0 && entry.job.payload?.role !== 'sweeper' && !entry.job.payload?.prospectorField
        && !isTallyPassageJob(entry.job) && !entry.job.payload?.salvageIntakeWait && !entry.job.payload?.requirePhysicalArrival
        && entry.job.phase !== NPC_JOB_PHASE.COMPLETE) {
      let out = advance(entry.job, elapsed);
      let guard = 0;
      while (out.length && isTruncated(out[out.length - 1]) && guard++ < 100000) {
        const t = out[out.length - 1];
        out = advance(entry.job, finite(t.remainingDt, 0));
      }
    }
    entry.lastAdvanceSimT = simT;
    if (entry.job.phase === NPC_JOB_PHASE.COMPLETE) {
      // A hauler that finished its run while away: no live job to resume; hand the hull back.
      clearRouteBrake(entity);
      this._clearTugAttachment(entry, 'npc_tow_offscreen_complete');
      if (entity.data && entity.data.jobId === ('job:' + entry.worldRecordId)) delete entity.data.jobId;
      if (formationSlot) this._clearCeresFormationEntry(formationSlot, entry);
      delete this._byId()['job:' + entry.worldRecordId];
      this._invalidateJobIds();
      return true;
    }
    materialize(entry.job);
    forgetPallasSeamLife(entry);
    if (entry.job.payload?.prospectorField) {
      entry._prospectorTarget = null;
      entry._prospectorNeedsRebind = true;
    }
    entry.entityId = entity.id;
    entry.entityRef = entity;
    entry.threatId = null;
    this._goneIndexDirty = true;
    clearRouteBrake(entity);
    entity.data.jobId = 'job:' + entry.worldRecordId;
    entity.data.jobPhase = entry.job.phase;
    entity.data.jobProgress = Number.isFinite(entry.job.progress) ? entry.job.progress : 0;
    if (formationSlot) this._bindCeresFormationSlot(formationSlot, entry, entity);
    this._refreshCeresRealTargetsForEntry(entry, entity);
    return true;
  },

  _findEntityByRecordId(worldRecordId) {
    if (!worldRecordId) return null;
    const formationSlot = this._ceresFormationSlotForWorldRecordId(worldRecordId);
    const realTargetActor = this._ceresRealTargetActorBinding(worldRecordId);
    if (formationSlot || realTargetActor) {
      // This is the existing bounded rematerialization scan. Scan to the end only for the two exact
      // formation identities and the three admitted real-target actors so duplicates cannot be hidden
      // by first-match order. Steady drive never scans; it consumes the identities established here.
      if (formationSlot) {
        formationSlot.entryRef = null;
        formationSlot.jobRef = null;
        formationSlot.entityRef = null;
        formationSlot.dataRef = null;
        formationSlot.ambiguous = false;
      }
      let match = null;
      let count = 0;
      forEachLivingWorldActor(this.state, (entity) => {
        if (!entity.data
          || entity.data.worldRecordId !== worldRecordId
          || this.state.entities?.get(entity.id) !== entity) return;
        count++;
        if (count === 1) match = entity;
      });
      if (count !== 1) {
        if (formationSlot) formationSlot.ambiguous = count > 1;
        if (realTargetActor && count > 1) this._markCeresRealTargetActorAmbiguous(worldRecordId);
        return null;
      }
      if (realTargetActor && !this._isExactCeresRealTargetActor(realTargetActor, match, false)) {
        return null;
      }
      if (formationSlot) {
        formationSlot.entityRef = match;
        formationSlot.dataRef = match.data;
      }
      return match;
    }
    // Stable absent identities can stay virtual for seconds. Scan for a late
    // stamp once. Adds, removals, post-spawn registration and Continue all
    // change the carrier lane or replace the index.
    const lane = entityIndexLaneVersion(this.state, WORLD_RECORD_LANES);
    const index = this.state.entityIndex;
    let misses = lane >= 0 && missingWorkers.get(index);
    if (misses && misses.lane === lane && misses.ids.has(worldRecordId)) return null;
    const hit = indexedWorldRecordEntity(this.state, worldRecordId);
    if (isLivingWorldActor(hit)) return hit;
    if (hit) {
      // The record-id map resolved to a non-actor carrier; a living actor could still
      // carry the same record id past it (the old first-match scan would have found
      // it) — keep the actor-only scan for exactly that duplicate case.
      return findLivingWorldActor(this.state, (e) => !!(e.data && e.data.worldRecordId === worldRecordId));
    }
    if (lane >= 0) {
      if (!misses) missingWorkers.set(index, misses = { lane, ids: new Set() });
      if (misses.lane !== lane) {
        misses.lane = lane;
        misses.ids.clear();
      }
      misses.ids.add(worldRecordId);
    }
    return null;
  },

  _onEntityGone(p) {
    const id = p && (p.id != null ? p.id : p.entityId);
    if (id == null) return;
    // Save/restore and residency teardown are lifecycle moves, not deaths. The job bag is
    // authoritative across them and relinks to the durable hull after the world rebuilds.
    if (['save_restore', 'sector_residency', 'run_reset', 'virtualize'].includes(p && p.reason)) return;
    const entry = this._entryForEntity(id);
    if (entry) this.release('job:' + entry.worldRecordId);
    let towed = this._ensureGoneIndex().byTowTarget.get(id);
    if (!towed) return;
    if (towed.some((rec) => this._byId()[rec.jobId] !== rec.entry)) {
      // Same stale-slot class as _entryForEntity — rebuild once, then read the fresh bucket.
      this._goneIndexDirty = true;
      towed = this._ensureGoneIndex().byTowTarget.get(id) || null;
    }
    if (!towed) return;
    for (const rec of towed) this._clearTugAttachment(rec.entry, 'npc_tow_target_gone');
  },

  destroy() { this._ceresWinchingCleanup?.(); this._ceresWinchingCleanup = null;
    this._ceresNinthMouthCleanup?.(); this._ceresNinthMouthCleanup = null;
    this._cuttingCourtesyCleanup?.(); this._cuttingCourtesyCleanup = null;
    this._sharedCutCleanup?.(); this._sharedCutCleanup = null; },

  // ── save / restore ────────────────────────────────────────────────────────────────────────────
  // Physical receipts are retrieved from this owner; a bus payload is not service truth.
  lanternWardReceipt(receiptId) { return lanternWardCompletionReceipt(this, receiptId); },
  lanternWardStatus() { return lanternWardStatus(this); },
  lanternWardRepair(target) { return repairLanternWardLamp(this, target); },

  serialize() {
    const byId = this._byId();
    const out = { byId: {} };
    const ninthMouth = serializeCeresNinthMouth(this);
    if (ninthMouth) out.ceresNinthMouth = ninthMouth;
    const anchorSwing = serializeCeresAnchorSwing(this);
    if (anchorSwing) out.ceresAnchorSwing = anchorSwing;
    const ward = serializeLanternWard(this);
    if (ward) out.lanternWard = ward;
    if(this.state.npcJobs?.ceresWorkfleet)out.ceresWorkfleet=serializeCeresPlayerWinching(this.state,this.state.npcJobs.ceresWorkfleet);
    for (const jobId of Object.keys(byId)) {
      const entry = byId[jobId];
      if (!entry || !entry.job || entry.transient === true) continue;
      const job = serializeJob(entry.job);
      if (!job) continue;
      out.byId[jobId] = {
        job,
        kind: entry.kind || job.kind,
        sectorId: entry.sectorId || null,
        worldRecordId: entry.worldRecordId || null,
        // entityId is deliberately NOT persisted: entity ids are not stable across load. The job
        // re-links to its rematerialized hull by worldRecordId on the next sector enter.
        //
        // PQ-019B: `control` is deliberately NOT persisted either, for the same reason one step
        // further on. A lease is a LIVE relationship between a controller and a hull. After a load
        // `deserialize` virtualizes every job and nulls every entityId, so a restored lease would
        // name a hull that does not exist yet and a controller that no longer exists at all —
        // nobody left alive to release it. That is a permanently frozen patrol. Dropping the lease
        // on load is the only fail-safe answer, and it is why activeJobControlClaimsAfterTerminal
        // is trivially 0 across any reload.
        lastAdvanceSimT: finite(entry.lastAdvanceSimT, 0),
      };
      // SF-138: a live tow hire does NOT resume after load either (it rides the same dropped
      // lease) — but the fee was already billed, so the save must carry enough to settle the
      // account on restore: `_reportDroppedTowAssists` refunds and reports it on save:loaded.
      if (entry.towAssist) {
        out.byId[jobId].towAssist = {
          ...(entry.orchardAssist ? { orchard: true } : {}),
          missionId: entry.towAssist.missionId || null,
          feeCr: finite(entry.towAssist.feeCr, 0),
          targetWorldRecordId: entry.towAssist.targetWorldRecordId || null,
        };
      }
    }
    const couriers = this.state.npcJobs && this.state.npcJobs.siteCouriers;
    if (couriers && typeof couriers === 'object' && !Array.isArray(couriers) && Object.keys(couriers).length) {
      out.siteCouriers = JSON.parse(JSON.stringify(couriers));
    }
    // INF-071: standing handoff stock persists across Continue — material sitting at the
    // pocket does not vanish on load. Validated on the way back in (see deserialize).
    const lots = this.state.npcJobs && this.state.npcJobs.lots;
    if (lots && typeof lots === 'object' && !Array.isArray(lots) && Object.keys(lots).length) {
      out.lots = JSON.parse(JSON.stringify(lots));
    }
    // SF-078: survey marks are durable knowledge — a Continue restores what the sweep
    // already measured; the same freshness window decides whether it still steers work.
    const marks = this.state.npcJobs && this.state.npcJobs.surveyMarks;
    if (marks && typeof marks === 'object' && !Array.isArray(marks) && Object.keys(marks).length) {
      out.surveyMarks = JSON.parse(JSON.stringify(marks));
    }
    return out;
  },

  deserialize(data) {
    for (const _ of this.deserializeChunked(data)) { /* sync lane: every batch inline */ }
  },

  // Generator twin: the actor walk and each job record restore are atomic, so yields sit only
  // between those record boundaries — order and RNG consumption stay identical.
  *deserializeChunked(data) {
    clearCeresWorkfleetControls(this.state);
    clearLanternWardControls(this);
    this._crewResponse = null;
    this._crewLastT = -Infinity;
    this._crewScanNextT = 0;
    // A restore drops every lease and every transient hull: a dispatch in flight starts over from
    // the save:loaded drive check, and on-call trucks are never carried across a load.
    this._yardDispatch = null;
    this._yardPending = false;
    this._yardLastDispatchT = -Infinity;
    this._yardLastRefuseT = -Infinity;
    this._retireOncallHulls();
    // World re-entry happens before this restore step. An outgoing virtual job can therefore
    // briefly re-link to an incoming durable hull during the earlier sector:enter. The saved bag
    // below is authoritative; clear every live marker owned by this runtime before replacing it,
    // then save:loaded will re-link only jobs that actually exist in the incoming envelope.
    this._resetCeresEscortAuthority();
    this._resetCeresRealTargetAuthority();
    // Session-transient, same law as aftermathWrecks.lastAmbientNewsAt: a rewind to an earlier
    // save must not inherit a future timestamp that would suppress freight_short news for hours.
    this._shortRunNewsAt = {};
    // SF-138: dropped paid hires queued by the record walk below are reported once, on
    // save:loaded — a stale list must never double-refund across two restores.
    this._pendingTowAssistReports = [];
    forEachLivingWorldActor(this.state, (entity) => {
      if (entity.data && typeof entity.data.jobId === 'string'
        && entity.data.jobId.startsWith('job:')) {
        clearRouteBrake(entity);
        delete entity.data.jobId;
      }
      if (entity.data) {
        // Tow ids are live numeric joins. Combat persistence restores the attachment itself (when
        // applicable); the runtime adopts it on the next materialized tug tick, so stale markers
        // from a retired object must never block a new finite load.
        delete entity.data.npcTowAttachmentId;
        delete entity.data.npcTowJobId;
        delete entity.data.npcTowedByJobId;
      }
    });
    yield 'npcjobs-actor-sweep';
    const byId = {};
    const src = data && data.byId && typeof data.byId === 'object' ? data.byId : {};
    for (const jobId of Object.keys(src)) {
      const saved = src[jobId];
      if (!saved || !saved.job) continue;
      const job = restoreJob(saved.job);
      if (!job || job.corrupt) continue; // a corrupt save record is dropped, never resurrected
      virtualize(job); // all hulls are cleared on load; every job restores VIRTUAL until re-linked
      byId[jobId] = {
        job,
        kind: job.kind,
        sectorId: saved.sectorId || null,
        worldRecordId: saved.worldRecordId || null,
        // Old saves lack proof of a numeric field id's new occupant. A selected
        // ordinary Helios cutter takes an empty home turn before a fresh booking.
        heliosLegacyFaceUnbound: saved.sectorId === HELIOS_STARTER_SECTOR_ID
          && job.kind === NPC_JOB_KIND.MINER && !job.payload?.heliosWorkFace
          && this._heliosCutWaypoint(job)?.authored === false,
        entityId: null,
        lastAdvanceSimT: finite(saved.lastAdvanceSimT, 0),
        threatId: null,
        towAttachmentId: null,
        towTargetId: null,
        towOwnerRef: null,
        towTargetRef: null,
        towNextScanSimT: 0,
      };
      // A hire live at save time does not come back: the lease it rode is deliberately dropped
      // (see serialize). Queue the honest settlement — refund + report on save:loaded, where
      // every listener owner is already restored.
      const dropped = saved.towAssist;
      if (dropped && typeof dropped === 'object') {
        this._pendingTowAssistReports.push({
          jobId,
          orchard: dropped.orchard === true,
          missionId: typeof dropped.missionId === 'string' ? dropped.missionId : null,
          feeCr: finite(Number(dropped.feeCr), 0),
          targetWorldRecordId: dropped.targetWorldRecordId != null
            ? dropped.targetWorldRecordId : null,
        });
      }
      yield 'npcjobs-job';
    }
    this.state.npcJobs = { byId, siteCouriers: {}, lots: {}, surveyMarks: {}, revision: 0 };
    restoreLanternWard(this, data?.lanternWard ?? null);
    restoreCeresNinthMouth(this, data?.ceresNinthMouth ?? null);
    const ceresWorkfleet=restoreCeresWorkfleetJob(data?.ceresWorkfleet);
    if(ceresWorkfleet)this.state.npcJobs.ceresWorkfleet=ceresWorkfleet;
    const anchorSwing = restoreCeresAnchorSwing(data?.ceresAnchorSwing);
    if (anchorSwing) this.state.npcJobs.ceresAnchorSwing = anchorSwing;
    this._invalidateJobIds();
    if (data && data.siteCouriers && typeof data.siteCouriers === 'object' && !Array.isArray(data.siteCouriers)) {
      this.state.npcJobs.siteCouriers = JSON.parse(JSON.stringify(data.siteCouriers));
    }
    // INF-071: restore standing handoff stock, dropping malformed rows (a corrupt lot is
    // dropped, never resurrected — same fail-safe as corrupt job records above).
    if (data && data.lots && typeof data.lots === 'object' && !Array.isArray(data.lots)) {
      for (const [sectorId, lot] of Object.entries(data.lots)) {
        if (!sectorId || !lot || typeof lot !== 'object' || typeof lot.lotId !== 'string' || !lot.lotId) continue;
        this.state.npcJobs.lots[sectorId] = {
          lotId: lot.lotId,
          kind: 'ore',
          postedBy: typeof lot.postedBy === 'string' ? lot.postedBy : null,
          postedAt: Number.isFinite(Number(lot.postedAt)) ? Number(lot.postedAt) : 0,
          sectorId,
          ...(lot.pos && Number.isFinite(lot.pos.x) && Number.isFinite(lot.pos.z)
            ? { pos: { x: lot.pos.x, z: lot.pos.z } } : {}),
        };
      }
    }
    // SF-078: restore survey marks, dropping malformed rows (a corrupt mark is dropped,
    // never resurrected — same fail-safe as corrupt job records and lots above).
    if (data && data.surveyMarks && typeof data.surveyMarks === 'object' && !Array.isArray(data.surveyMarks)) {
      for (const [sectorId, rows] of Object.entries(data.surveyMarks)) {
        if (!sectorId || !Array.isArray(rows)) continue;
        const list = [];
        for (const row of rows) {
          if (!row || typeof row !== 'object' || typeof row.fieldId !== 'string' || !row.fieldId) continue;
          if (!row.pos || !Number.isFinite(Number(row.pos.x)) || !Number.isFinite(Number(row.pos.z))) continue;
          if (!Number.isFinite(Number(row.depletion)) || !Number.isFinite(Number(row.measuredAt))) continue;
          list.push({
            fieldId: row.fieldId,
            asteroidId: row.asteroidId != null ? row.asteroidId : null,
            pos: { x: Number(row.pos.x), z: Number(row.pos.z) },
            depletion: clamp(finite(Number(row.depletion), 0), 0, 1),
            measuredAt: Number(row.measuredAt),
            jobId: typeof row.jobId === 'string' ? row.jobId : null,
          });
        }
        if (list.length) this.state.npcJobs.surveyMarks[sectorId] = list.slice(-NPC_SURVEY_MARK_LEDGER_MAX);
      }
    }
    this._threatQueries?.reset();
    this._lastThreatQueryTick = null;
    this._threatQueryDirty = true;
    this._heliosStarterMinerRecordId = null;
    this._heliosStarterRockId = null;
  },
};

export default npcJobsRuntime;

