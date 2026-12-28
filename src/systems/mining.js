import { pilotHas } from '../data/pilotTree.js';
import { unclaimedCargoPodOwnerId } from './lawSecurity.js';
import { prospectorDeepYieldMult, prospectorYieldMult, prospectorBeamHeatScale, prospectorSeamRampCap } from '../data/pilotWork.js';
import {applyFundedBeamRepair, beamRepairReserve, beamRepairScrap} from './beamRepairResources.js';
import { isHeliosClaimCutter } from './heliosClaimOpening.js';
import { crackerRunLoadRecovery } from '../data/worldOneOffs.js';
import { stableRecordId } from '../world/worldRecords.js';
import { inheritWinnowSplit } from '../world/vestaWinnowRecovery.js';
import { inheritCharonSupplySplit } from '../world/charonSalvageSupply.js';
import { isCeresWorkfleetHardware } from '../data/ceresWorkfleetIdentity.js';
// Mining system (ARCHITECTURE §2.3 step 9). Owns asteroid extraction, ore ejection as
// collectible pickups, the magnet auto-collect pull, and wreck salvage.
//
// Drive: the context wheel's Mine Beam latch, gamepad LT, or touch Mine sets fireGroup to 2.
// The active mining beam
// runtime lives on state.player.miningBeam (gameState §3.5); we also honor a per-entity
// entity.data.miningBeam override if a future ships/outfitting pass writes one there.
//
// Each tick we shave miningBeam.dps*dt ore-HP off the soft-locked asteroid, accrue fractional
// ore, and release whole units in 25% ejection bursts (+ a final flush on destruction). Released
// ore either spawns drifting 'pickup' entities (magnet-pulled to the ship) or, when the beam has
// directToCargo, is credited straight to cargo. Salvage drains a wreck's pool the same way.
//
// Determinism (§0.5): all weighted ore rolls use state.rng() — never Math.random().
// Single-writer (§0.6): cargo is owned by the cargo module; we route ore through its addCargo
// helper / pickup:collected event and only fall back to a direct write while cargo is a stub.
import { MINING_NOISE_DANGER, ORES, ASTEROIDS, deriveAsteroidSeams, inheritChunkSeams, seamWorldPoint, asteroidSignatureFor, hasVolatilePocket } from '../data/mining.js';
import { swarmMagnetPickupBonus } from './runModifierReads.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { COMMODITY_BY_ID } from '../data/commodities.js';
import { MODULE_BY_ID } from '../data/modules.js';
import { hasStepSpatialQuery, queryNearbyEntities } from '../core/spatialQuery.js';
import { entityIndexVersion } from '../core/entityIndexRead.js';
import { entityIndexFresh, queryLane, queryTypes } from '../core/entityQuery.js';
import { queryEntities, rowDistance, CORE_FLAGS } from '../core/coreQuery.js';
import { collectDirtyIds, markDirty, DIRTY } from '../core/dirtyJournal.js';
import { queuePhysicsImpulse, isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { occupantGenerationOf } from '../core/entity.js';
import { promoteAsteroidFieldRock, queryAsteroidField } from '../world/asteroidField.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { bumpCollidesFlipEpoch, worldRecordCandidates } from '../world/livingWorldViews.js';
import { syncEntityCollisionIndexMembership } from '../core/entityIndex.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import {
  clearPickupAcceptanceRetry,
  finiteWholePickupAmount,
  PICKUP_ACCEPTANCE_RETRY_S,
  needsPickupRetryTick,
  pickupAcceptanceRetryBlocks,
  resolvePickupAcceptance,
  setPickupAcceptanceRetry,
  writePickupRemainder,
} from '../core/pickupAcceptance.js';
import { pickupCustodyIdentity } from '../core/pickupCustody.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { presentationAllowsPlayerFacingAction } from '../core/presentationAdmission.js';
import { verbAcceptsType } from '../data/interactionDescriptorCatalog.js';
import { describeEntity } from './interactionDescriptors.js';
import { isHostileToPlayer, isWreckLike, wreckScanned } from './scanner.js';
import { SECTOR_IMPULSE_DANGER_CAP } from './sectorSim.js';
import { resolveBeamVerb, spawnPayloadEntity, BEAM_CUE_IDS } from '../combat/industrialBeam.js';
import { announceWreckSettled, ownBodyOf, ownMassOf, settleFacts } from '../combat/haulState.js';
import { actionForWreck, poolForAction } from '../data/salvageActions.js';
import { ANVIL_ORCHARD, normalizeOrchardRecord, orchardPhase } from '../data/anvilOrchard.js';
import { isOrchardFrame, isOrchardPod } from '../data/anvilOrchardIdentity.js';
import { debrisCacheFor, spawnDebrisCachePods } from '../data/scanReveal.js';
import { removeCargo, addCargo, cargoHandlesPickups, slotFitFor, ensureSlots, syncItemsFromSlots, unitsPerSlotFor } from './cargo.js';
import { inShipStores } from './shipStores.js';
import { releaseRackLots } from './cargoCustody.js';
import { fillSlots } from '../data/cargoSlots.js';
import {
  claimRichSeamOpportunity,
  recordFieldExtraction,
  richSeamOpportunityForEntity,
} from './fieldDepletion.js';
import {
  captureResourceBodyRecord,
  ensureResourceBodies,
  upsertResourceBody,
} from '../world/resourceBodyRecords.js';
import {
  CREDIT_CHIP_KIND,
  isCreditChipPickup,
  isSalvageRightsItem,
  KILL_BURST_EJECT_SPEED_MAX,
  KILL_BURST_EJECT_SPEED_MIN,
  KILL_BURST_VEL_INHERIT,
  LOOT_OVERFLOW_SCRAP_RATE,
  SALVAGE_RIGHTS_KIND,
} from '../data/killRewards.js';
import { balanceFracture, inheritFractureCredit, reserveFracture, consumeLethalBlow, consumePendingSlamIfFresh, noteParts, heldBreakupBody, hullClassForMass, overkillNoteForKill, spawnFracturePieces, spawnKillPlates } from './hullFracture.js';
import { victimVisualFor } from './aftermathWrecks.js';
import {
  BEAM_BY_ID,
  BULK_HAUL_MIN_U,
  beamRangeFor,
  isBeamSplittableCargoPod,
  isBeamTargetEligible,
  isOpticLatticeCellData,
  weldableHullForBeam,
} from './miningBeamTargetingRead.js';
export { BULK_HAUL_MIN_U, beamRangeFor, isBeamTargetEligible } from './miningBeamTargetingRead.js';
import {
  SMALL_PICKUP_MAGNET_RANGE_WU,
  isCargoCanisterEntity,
  isSmallMagnetPickup,
} from '../core/pickupKind.js';
import { finite } from '../core/math.js';
export { isSmallMagnetPickup } from '../core/pickupKind.js';

export const PILOT_DEEP_BITE_MULT = 1.5;
export const PILOT_STEADY_BEAM_WEIGHT = 2;
export const PILOT_ORE_MAGNET_FLOOR = 240;
export const MAGNET_RANGE = SMALL_PICKUP_MAGNET_RANGE_WU; // CX-093: small pickups within 80 WU magnet-drift; bigger ones need the Line
export const MAGNET_ACCEL = 2400; // wu/s² snappy authority toward the seek velocity
// Relative approach speed while magnetized (added on top of the player's velocity so flybys collect).
export const MAGNET_APPROACH_MIN = 260;
export const MAGNET_APPROACH_MAX = 620;
export const RICH_CORE_CHANCE = 0.15;
export const RICH_CORE_DURATION_S = 3.5;
export const RICH_CORE_WINDOW_LO = 0.12;
export const RICH_CORE_WINDOW_HI = 0.22;
export const BULK_HAUL_PAY_MULT = 0.8;
export const BULK_HAUL_REFINERY_FEE = 0.06;
export const RICH_SEAM_HEAT_MULT = 1.35;
// Fracture: the largest fragment is the CORE CHUNK — the piece that is visibly too big to scoop and
// therefore has to be dragged home on the Massline (GDD §5.5's loop-lock; grammar §9.5.2 amputation
// 2). Before this existed, chunk yield was `parentYield * ratio(0.35-0.5) / count(2-3)`, capped at
// about 8u against a 20u threshold — so `bulkHaulPayoutForChunk`, `_onDocked` and the whole
// `src/ui/prompts/bulkHaulTag.js` system were unreachable code that had never run once.
// The core chunk is bonus ore (the parent has already paid out its full `yieldU` as loose ore before
// it fractures), so raising it adds income to the tether path rather than moving income onto it.
export const BULK_CORE_YIELD_FRAC = 0.85;  // of parent yieldU; >= 25u parent makes a haulable core
export const BULK_CORE_RADIUS_FRAC = 0.58; // parent radii — reads as oversized next to its siblings
export const BULK_CORE_MASS_FRAC = 0.6;    // parent mass; strictly lighter than the rock you just
                                           // tethered, so this cannot load a line harder than the
                                           // parent already could (Massline stays unbreakable).
const BEAM_REFUSAL_TEXT = Object.freeze({
  'no-target': 'The beam has nothing to take',
  'rock-mined-out': 'That rock is mined out',
  'worked-out': 'Nothing left to take',
  'not-alive': 'The beam lost that target',
  'no-cuttable-component': 'Nothing to cut on that',
  'wrong-type': 'The beam won\'t take that',
  'mined-out': 'Nothing left to take',
  'beam-locked': 'That body is locked to the site',
  'hull-intact': 'Nothing to repair there',
  'insufficient-resources': 'Repair needs credits or unsealed scrap; 1 scrap buys 20 HP.',
  'invalid-receiver': 'Can\'t send the load there',
  'no-cargo': 'No cargo to transfer',
  'presentation-unavailable': 'The beam won\'t work that',
  'operation-unavailable': 'That job isn\'t open',
  'operation-no-progress': 'The beam isn\'t moving that',
  'dependency-incomplete': 'Finish the prerequisite step on this site first',
  'section-already-cut': 'That section is already cut free',
  'payload-not-ready': 'Release the site payload before working that cradle',
  'payload-not-delivered': 'Seat the payload in the receiver first',
  'receiver-settled': 'That receiver has already settled its load',
  'state-unavailable': 'That site component is not ready for the beam',
  'component-state': 'That site component is not ready for the beam',
  'complete': 'That site work is already finished',
  'orchard-site-beam-required': 'Select the Orchard frame and use the World Site beam',
  'orchard-invalid-frame': 'That Orchard frame is not ready for the beam',
  'orchard-select-socket': 'Select an Orchard pod socket first',
  'orchard-phase-locked': 'The Orchard socket can only open in calm weather',
  'orchard-empty-socket': 'There is no pod retained in that socket',
  'orchard-socket-unavailable': 'That Orchard socket is not ready to release',
  'orchard-release-refused': 'The Orchard could not accept that release request',
  'orchard-pod-missing': 'The retained Orchard pod is missing',
  'orchard-handoff-refused': 'The Orchard pod is still mechanically secured',
});

const MINING_MINEABLE_TYPES = Object.freeze(['asteroid', 'wreck']);
const _miningOrchardPodScratch = [];
const _miningPayloadLaneScratch = [];
const _miningStationScratch = [];
const _miningClaimantScratch = [];

const PICKUP_RADIUS = 2.2;      // wu collectible radius
const PICKUP_COLLECT_PAD = 14;  // ship-radius pad for scoop contact (generous so flybys don't miss)

const PICKUP_TTL = 90;          // s before an uncollected pickup despawns
// A crew cut rides the persistent entity list so a save/continue (or a sector regen) keeps the
// titled chip for the working barge — which means every spilled chip is a serialized save row.
// An unblocked shift yields every work tick while the barge ferries one lot per round trip, so
// the live set needs a bound or the row count never plateaus (demo defect ledger D233). Past
// the cap the ore stays parked on the rock and re-spills — with its claim — when a chip leaves.
export const NPC_MINING_SPILL_CAP = 12;
// Hull-burst overhaul slice A (combat.arcadeLoot, design doc section 7). Placeholders; untuned.
const LOOT_HOMING_BEAT_S = 0.5;          // the burst reads before it starts to fall toward the hull
// Legacy combat ore uses the same recovery rate as a newly defeated hostile hull.
// F6: a credit-chip body pays exactly once, however its collection receipt repeats. The
// settled-receipt ledger below is session-scoped (reset in init) and capped; each settled
// chip records its grant reason plus its body id for receipts that carry no reason.
const SETTLED_CHIP_KEY_CAP = 4096;
const SALVAGE_TIME_DEFAULT = 6; // s to fully drain a wreck if combat didn't set one
// Claim-jump prosecution: re-protest cadence while the beam stays on a staked wreck.
const CLAIM_JUMP_PROTEST_COOLDOWN_S = 12;
const MINEABLE_QUERY_RADIUS_PAD = 64;
const NPC_SEAM_HIT_RADIUS = 14;
const SEAM_TRACK_S = 10;
const SEAM_TRACK_MAX = 0.2;
// SEAM_YIELD_OFF is a YIELD fraction, as its name has always claimed. Off-seam beam time delivers
// 35% of the ore per point of rock removed, so spraying a rock destroys it for a third of its ore.
// It used to be applied to extraction SPEED instead, which left total yield per rock identical and
// made aim cost nothing but patience — a penalty the player cannot see and therefore cannot learn
// from (grammar §9.5.3). Speed keeps a much gentler penalty so the beam still visibly bites harder
// on a seam; the money is in the yield term.
export const SEAM_YIELD_OFF = 0.35;
export const SEAM_SPEED_OFF = 0.7;
const SEAM_HIT_EVENT_INTERVAL = 0.5;
const BEAM_PICKUP_DIRECT_RADIUS = 60;
export const MINING_NOISE_GAIN_PER_S = 8;
export const MINING_NOISE_DECAY_PER_S = 3;
export { MINING_NOISE_DANGER };
// The size of the sector-danger blip one paid mining-noise episode buys (WORLD-33). Exported so
// sectorSim and the field-picture test share the same bounded magnitude.
export const MINING_NOISE_DANGER_IMPULSE = 0.05;
// Loud mining is supposed to attract interdiction (grammar §9.5.2 amputation 3). A threshold
// crossing emits one rate-limited `danger:miningNoise`; sectorSim owns the bounded field impulse
// it pays (WORLD-33), so "greed gets loud" (src/ui/panels/moduleRisk.js:76) is now true.
const MINING_NOISE_IMPULSE_COOLDOWN_S = 45; // one crossing may pay once per this window

// --- beam heat / vent rhythm ------------------------------------------------
// Fallbacks for a beam runtime whose tierId is missing from the BEAMS table.
const BEAM_HEAT_MAX = 100;
const BEAM_HEAT_RATE = 22;
const BEAM_COOL_RATE = 55;
// The amber band: from here to the peg, releasing pays a vent bonus that scales with how deep into
// the band you went. Wide on purpose (38% of the gauge, ~1.7 s on mk1) — this is a rhythm, not a
// reaction test, and the player is also flying and aiming.
export const BEAM_VENT_BAND_LO = 0.62;
// Fraction of the pulse's own ore paid as the vent bonus at the very top of the band.
export const BEAM_VENT_BONUS_MAX = 0.75;
// The gauge is a rhythm instrument, not a circuit breaker (owner ruling 2026-09-21: the old
// peg-lockout — beam dead until heat fell to a reset fraction, radiators dumping at a penalized
// rate, the pulse's stored bonus forfeited — shut the tool off and punished the player for
// mining, so it is gone). Heat only ever sizes the release bonus: a pegged gauge clamps at full
// and the beam keeps extracting at full rate, and cooling always runs at the tier's coolRate.
// Heat telemetry is a continuous signal on a 50 Hz bus; quantize it so HUD/audio consumers get a
// readable stream instead of one event per tick.
const BEAM_HEAT_EMIT_STEP = 0.02;

const ORE_BY_ID = new Map(ORES.map((o) => [o.id, o]));
const AST_BY_ID = new Map(ASTEROIDS.map((a) => [a.id, a]));

// ── FB-090 owner-local quiet latch ─────────────────────────────────────────────
// Mining's tick is a chain of self-gated no-ops at rest —
// parked-ore flush (empty lists), beam edge (not firing), heat cool (heat==0), rich-core watch
// (resolved), noise decay (noise==0), and the pickup sweep (empty pickup index, no dirty rows).
// The latch proves that rest state once, then skips the tail until a wake signal lands:
// fireGroup 2 polled live, spawn/loot/pickup membership bumps the entity-index version, the
// mining event handlers clear it directly, and a 0.5 s rescan bounds any stray writer.

/** Membership rescan while latched (0.5 s @ 60 Hz). */
const MINING_QUIET_RESCAN_TICKS = 30;

function publishMiningQuiet(state, latched) {
  const rt = state.miningRuntime || (state.miningRuntime = {});
  rt.quietLatched = !!latched;
}

function scatteredPosition(origin, dx, dz) {
  const pos = combatEventPosition(origin);
  pos.x += dx;
  pos.z += dz;
  return pos;
}

export const mining = {
  name: 'mining',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._pickupScratch = [];
    this._releasedCargo = null;
    this._mineableScratch = [];
    this._magnetImpulse = { x: 0, y: 0, z: 0 };
    this._tenderScratch = [];         // WF-05 beam-tender candidate gather (ship domain)
    this._settledChipKeys = new Set(); // F6 once-only chip receipt ledger (session scope)
    this._tenderThanks = new Map();    // WF-05 weld-out receipt cooldown, per target (session scope)
    this._diag = {
      pickupScans: 0,
      pickupSpatialQueries: 0,
      pickupCandidates: 0,
      pickupsMagnetized: 0,
      pickupsCollected: 0,
      targetSpatialQueries: 0,
      targetCandidates: 0,
      tenderCandidates: 0,
    };

    this._beaming = false;     // was the player beam active last tick (start/stop edges)
    this._lockTargetId = null; // currently soft-locked asteroid/wreck id
    this._activeBeamLine = null;
    this._miningQuiet = null;  // FB-090 quiet latch
    // Vent rhythm bookkeeping. `_pulseOre` is the ore (fractional units) this beam-on window has
    // already delivered; venting inside the amber band cashes a fraction of it as a bonus burst.
    this._clearVentPulse();
    this._seamTrack = null;
    this._beamPegged = false;
    this._ventCarry = 0;
    this._ventCarryCommodityId = null;
    this._heatEmitPct = -1;
    this._noiseImpulseAt = -Infinity;
    this._ventTaught = false;

    const bus = this.bus;
    // FB-090: every subscription that can create tick work also drops the quiet latch; the
    // entity-index version signal inside update() is the redundant second wake.
    const wakeQuiet = () => { this._miningQuiet = null; };
    // Combat spawns a wreck on ship death so the player can salvage it.
    bus.on('entity:killed', (p) => { wakeQuiet(); this._onShipDestroyed(p); });
    // Combat loot drops → materialize as collectible pickups (shared pickup path).
    bus.on('loot:drop', (p) => { wakeQuiet(); this._onLootDrop(p); });
    // Only a deliberate player cut issues tether:cut. Breaks and NPC handoffs do
    // not. Match this body, never its neighbours or a later occupant of the id.
    bus.on('tether:cut', (p) => {
      if (p?.sourceId != null && p.sourceId !== this.state.playerId) return;
      const body = this.state.entities.get(p?.targetId);
      this._releasedCargo = body?.type === 'payload' ? body : null;
      if (this._releasedCargo) wakeQuiet();
    });
    // Collect ore/cargo pickups into the hold (physics emits this on contact; we also self-emit).
    bus.on('pickup:collected', (p) => { wakeQuiet(); this._onPickupCollected(p); });
    bus.on('dock:docked', (p) => { wakeQuiet(); this._onDocked(p); });
    // Hull-burst overhaul slice A (combat.arcadeLoot): leaving banks the loot still in flight.
    bus.on('dock:docked', () => { wakeQuiet(); this._bankCombatLoot(); });
    bus.on('jump:start', () => { wakeQuiet(); this._bankCombatLoot(); });
    bus.on('sector:exit', () => { wakeQuiet(); this._bankCombatLoot(); });
    // Fresh world context → drop the stale beam lock and vent bookkeeping (a save loaded
    // mid-beam must not carry pulse credit or a lock target into the restored field).
    const resetMiningSession = () => {
      wakeQuiet();
      this._releasedCargo = null;
      this._clearVentPulse();
      this._stopBeam();
      this._setLockTargetId(null);
      this._resetBeamHeat();
    };
    bus.on('sector:enter', resetMiningSession);
    bus.on('save:loaded', resetMiningSession);
    // Prime the heat-emit cache from the restored (post-reset) beam so the
    // first post-load tick does not re-emit an unchanged heat reading.
    bus.on('save:loaded', () => {
      const player = this.state.entities.get(this.state.playerId);
      const beam = player ? this._beamRuntime(player) : null;
      const heatMax = beam && beam.heatMax > 0 ? beam.heatMax : BEAM_HEAT_MAX;
      const pct = heatMax > 0 ? (Number.isFinite(beam?.heat) ? beam.heat : 0) / heatMax : 0;
      this._heatEmitPct = Math.round(pct / BEAM_HEAT_EMIT_STEP) * BEAM_HEAT_EMIT_STEP;
    });
    bus.on('game:new', resetMiningSession);
    // The slot owns earned ore with no rock left to spill from. The live
    // carrier list only indexes this sector and never crosses a restore.
    const clearCarriers = () => {
      this._parkedAsteroids = [];
      this._parkedRetryAt = null;
    };
    bus.on('sector:enter', clearCarriers);
    bus.on('save:loaded', () => this._rebindParkedOreAfterLoad());
    const newPilot = () => {
      clearCarriers();
      if (this.state.player?.mining) delete this.state.player.mining.pendingOre;
    };
    bus.on('game:new', newPilot);
    bus.on('game:newGame', newPilot);
  },

  // ---- main per-tick update -------------------------------------------------
  update(dt, state) {
    resetMiningDiagnostics(this._diag);
    const player = state.entities.get(state.playerId);
    const firing = !!player && player.alive && !player.flags.docked
      && state.mode === 'flight' && state.input.fireGroup === 2;
    if (!firing) {
      this._beamRefusalTold = null;
      this._beamSpentThisHold = false;
      this._emptyBeamTicks = 0;
    }

    let beam = null;
    if (player) beam = this._beamRuntime(player);

    // FB-090 quiet latch. Every piece of the tail is provably a no-op at rest when ALL of these
    // hold; the first unlatched tick is what settles them (creates the miningNoise field, emits
    // the beam-cold receipt, parks nothing), so they are arm conditions, not skips-with-drift:
    //   • !firing && !this._beaming        — no beam edge to process
    //   • beam heat fully cooled AND the cold receipt already emitted (else the emit edge is due)
    //   • miningNoise field exists at exactly 0 (undefined refuses so the first write lands)
    //   • richCore absent or resolved; parked ore lists empty; pickup+payload index empty
    //   • entity-index version stable and inside the 0.5 s rescan window
    // The gate below keeps all the real writes on the unlatched path; while latched, every
    // skipped call would only re-derive identical zeros.
    const membership = entityIndexVersion(state);
    const tick = state.tick | 0;
    const heatIdle = beam == null || (!(beam.heat > 0) && this._heatEmitPct === 0);
    const noiseIdle = !!(state.player && state.player.miningNoise === 0);
    const richCore = state.player && state.player.mining && state.player.mining.richCore;
    const coreIdle = !richCore || richCore.resolved === true;
    const parkedIdle = !(this._parkedAsteroids && this._parkedAsteroids.length)
      && !(state.player?.mining?.pendingOre?.length);
    const pickupsIdle = hasAuthoritativeEmptyPickupIndex(state);
    const stillQuiet = !firing
      && !this._beaming
      && heatIdle
      && noiseIdle
      && coreIdle
      && parkedIdle
      && pickupsIdle
      && membership != null;
    const quiet = this._miningQuiet;
    if (quiet
        && stillQuiet
        && quiet.membership === membership
        && ((tick - (quiet.armedTick | 0)) < MINING_QUIET_RESCAN_TICKS)) {
      publishMiningQuiet(state, true);
      return;
    }
    this._miningQuiet = stillQuiet ? { membership, armedTick: tick } : null;
    publishMiningQuiet(state, !!this._miningQuiet);

    this._flushParkedOre();
    if (player) {
      // Heat never gates the beam: a pegged gauge keeps extracting at full rate for as long as the
      // player holds the tool on the rock. The old peg-lockout read heat as a circuit breaker and
      // cut the beam off mid-hold, punishing exactly the sustained mining the tool exists for.
      if (firing && beam) this._runPlayerBeam(player, beam, dt, state);
      else this._stopBeam();
    }
    // Heat runs after the beam so the vent evaluated on a release edge reads the heat the player
    // actually let go at, and so cooling keeps ticking on every frame the beam is off.
    this._updateBeamHeat(beam, this._beaming, dt, state);
    this._updateRichCoreCharge(firing, dt, state);
    this._updateMiningNoise(this._beaming, dt, state);

    const cargoDirty = collectDirtyIds(state, DIRTY.CARGO | DIRTY.POSE | DIRTY.MEMBERSHIP, this._miningDirtyScratch || (this._miningDirtyScratch = []));
    if (firing || cargoDirty.length > 0 || !hasAuthoritativeEmptyPickupIndex(state)) {
      this._updatePickups(dt, state);
    }
  },

  // ---- beam runtime resolution ----------------------------------------------
  // The beam's mutable runtime (directToCargo/tierId) lives on the player record;
  // dps/range come from the BEAMS tier table keyed by tierId.
  _beamRuntime(player) {
    const beam = (player.data && player.data.miningBeam) || this.state.player.miningBeam;
    if (!beam) return null;
    const tier = BEAM_BY_ID.get(beam.tierId) || BEAM_BY_ID.get('beam_mk1');
    if (tier) {
      if (!beam.dps) beam.dps = tier.dps;
      if (!beam.range) beam.range = tier.range;
      // Heat is beam-tier state, not a per-save authored value: default it from the table but let an
      // outfitting/module pass override it by writing the field first.
      if (!(beam.heatMax > 0)) beam.heatMax = tier.heatMax || BEAM_HEAT_MAX;
      if (!(beam.heatRate > 0)) beam.heatRate = tier.heatRate || BEAM_HEAT_RATE;
      if (!(beam.coolRate > 0)) beam.coolRate = tier.coolRate || BEAM_COOL_RATE;
    }
    if (!Number.isFinite(beam.heat)) beam.heat = 0;
    return beam;
  },

  _noteBeamRefusal(reason) {
    const text = BEAM_REFUSAL_TEXT[reason];
    if (!text || !this.bus || this._beamRefusalTold === reason) return;
    this._beamRefusalTold = reason;
    this.bus.emit('toast', { text, kind: 'warn', ttl: 1.6 });
  },

  _runPlayerBeam(player, beam, dt, state) {
    const target = this._acquireTarget(player, beam.range, state);
    if (!target) {
      this._stopBeam();
      if (!this._beamSpentThisHold) {
        this._emptyBeamTicks = (this._emptyBeamTicks || 0) + 1;
        if (this._emptyBeamTicks >= 2) this._noteBeamRefusal('no-target');
      }
      return;
    }
    this._emptyBeamTicks = 0;
    this._beamSpentThisHold = false;

    // F12: the same beam, aimed at a jettisoned cargo pod, cracks it open — it never reaches the
    // verb resolver (pods are not mined), never consumes ammo, and never gains a lockout.
    if (isBeamSplittableCargoPod(target)) {
      return this._runCargoPodBeam(player, target, beam, dt, state);
    }

    // A source-tagged Orchard frame is not a generic salvage wreck. Its selected socket uses the
    // same contextual site beam input, but the native finite ledger and body owner remain the only
    // owners of opening progress and fixed-to-dynamic pod custody.
    if (isOrchardFrameClaim(target)) {
      return this._runOrchardBeam(player, target, beam, dt, state);
    }

    const desc = describeEntity(state, target);
    if (target.data && target.data.worldSiteId && target.data.worldSiteComponentId) {
      return this._runWorldSiteBeam(player, target, desc, beam, dt, state);
    }
    const toolState = {
      mode: (state.ui && state.ui.beamMode) || (state.player && state.player.beamMode) || 'auto',
      selectedComponentId: (state.ui && state.ui.componentSelection && state.ui.componentSelection.componentId) || null,
      credits: (state.player && state.player.credits) || 0,
      repairReserveHp: beamRepairReserve(state),
      repairScrapUnits: beamRepairScrap(state),
      cargo: (state.player && state.player.cargo && state.player.cargo.items) || {},
      receiver: (state.input && state.input.receiver) || null,
    };
    const resolved = resolveBeamVerb(desc, toolState);

    if (!resolved.ok) {
      this._stopBeam();
      this.bus.emit('beam:denied', { minerId: player.id, targetId: target.id, verb: resolved.verb, reason: resolved.reason });
      this._noteBeamRefusal(resolved.reason);
      return;
    }

    // A section already cut free is spent: holding the beam on the hulk must neither remint the
    // panel nor re-announce a fresh lock every tick. Refuse once, quietly, like any worked-out lot.
    if (resolved.verb === 'cut' && target.data && target.data.cutSpent === true
      && !cutRoutesToDrain(target)) {
      if (this._beaming) this._stopBeam();
      this._beamSpentThisHold = true;
      this._noteBeamRefusal('worked-out');
      return;
    }

    if (!this._beaming || this._lockTargetId !== target.id || this._activeVerb !== resolved.verb) {
      this._clearVentPulse();
      this._setLockTargetId(target.id);
      this._activeVerb = resolved.verb;
      this.bus.emit('mining:start', {
        minerId: player.id,
        targetId: target.id,
        verb: resolved.verb,
        position: { x: target.pos.x, z: target.pos.z }
      });
    }
    this._beaming = true;

    this._activeBeamLine = beamLineFor(player, target);
    if (this._activeBeamLine) this._activeBeamLine.verb = resolved.verb;

    // Pilot Tree, Mining (Adventure): prospector_deep_bite — the player's laser cuts ×1.5.
    const dps = (beam.dps || 18) * (beam.directToCargo ? 1.08 : 1)
      * (pilotHas(this.state, 'prospector_deep_bite') ? PILOT_DEEP_BITE_MULT : 1);
    switch (resolved.verb) {
      case 'extract':
        if (target.type === 'wreck') this._drainWreck(player, target, dps, dt);
        else this.applyMining(target.id, dps, dt, player.id);
        break;

      case 'cut':
        // The authored Vesta freighter still presents the familiar CUT interaction, but its
        // value lives in salvage's finite source ledger. Never route that gesture through the
        // generic cut-panel payload generator, which would create a second pool beside the wreck.
        // The same holds for an ordinary kill wreck already carrying a salvagePool: it is a
        // finite lot to strip, not a section to cut — otherwise its real pool never drains and
        // the beam just prints generic panels beside it forever.
        if (cutRoutesToDrain(target)) {
          this._drainWreck(player, target, dps, dt);
        } else {
          this._applyCut(player, target, resolved, dps, dt);
        }
        break;

      case 'repair':
        this._applyRepair(player, target, resolved, dps, dt);
        break;

      case 'transfer':
        this._applyTransfer(player, target, resolved, dps, dt);
        break;

      default:
        this.applyMining(target.id, dps, dt, player.id);
        break;
    }
  },

  _runOrchardBeam(player, target, _beam, _dt, state) {
    // A feed gesture stays a feed for its entire hold, even after the first pod appears.
    const planet = this.registry?.get?.('planetRuntime');
    if (planet?.isOrchardFeedGesture?.(state, target)) {
      if (!this._beaming || this._lockTargetId !== target.id || this._activeVerb !== 'orchard-feed') {
        this._setLockTargetId(target.id);
        this._activeVerb = 'orchard-feed';
        this.bus.emit('mining:start', { minerId: player.id, targetId: target.id, verb: 'transfer', position: { x: target.pos.x, z: target.pos.z } });
      }
      this._beaming = true;
      this._activeBeamLine = beamLineFor(player, target);
      if (this._activeBeamLine) this._activeBeamLine.verb = 'transfer';
      return { ok: true, duplicate: false, pending: true, moved: 0 };
    }
    const deny = (reason) => {
      if (this._beaming && this._lockTargetId === target.id) this._stopBeam();
      this.bus.emit('beam:denied', { minerId: player.id, targetId: target.id, verb: 'cut', reason });
      this._noteBeamRefusal(reason);
      return { ok: false, duplicate: false, reason, moved: 0 };
    };
    const data = target.data || {};
    if (!state.input?.actions?.siteBeam) return deny('orchard-site-beam-required');
    if (!isOrchardFrame(target) || data.worldSiteTargetable !== true
      || data.isLandmark !== true || data.landmarkId !== ANVIL_ORCHARD.id) {
      return deny('orchard-invalid-frame');
    }

    const descriptor = describeEntity(state, target);
    const selection = state.ui && state.ui.componentSelection;
    if (!selection || selection.targetId !== target.id || selection.stableKey !== descriptor.stableKey) {
      return deny('orchard-select-socket');
    }
    const component = descriptor.components.find((candidate) => candidate.componentId === selection.componentId);
    if (!component || component.kind !== 'machine' || component.verb !== 'mine'
      || component.operationId !== 'release' || !Number.isInteger(component.socket)
      || component.socket < 0 || component.socket >= ANVIL_ORCHARD.socketCount) {
      return deny('orchard-select-socket');
    }

    const row = normalizeOrchardRecord(state.sites && state.sites.anvilOrchard);
    if (!row || row.frameStatus !== 'intact') return deny('orchard-invalid-frame');
    const phase = orchardPhase(row, state.tick);
    if (!phase || phase.phase !== 'calm') return deny('orchard-phase-locked');
    const socket = component.socket;
    const slot = row.sockets[socket];
    const lot = slot && slot.lotId && row.lots.find((candidate) => candidate.id === slot.lotId);
    if (!slot || slot.status === 'empty' || !lot) return deny('orchard-empty-socket');
    const stowed = slot.status === 'stowed' && slot.operation === 'closed'
      && slot.handoff === 'fixed' && slot.progress === 0;
    const opening = slot.status === 'releasing' && slot.operation === 'opening'
      && slot.handoff === 'fixed';
    const openingComplete = slot.status === 'releasing' && slot.operation === 'open'
      && slot.handoff === 'fixed' && slot.progress === ANVIL_ORCHARD.openingSteps
      && slot.openedTick != null && slot.completedTick === slot.openedTick;
    if (!stowed && !opening && !openingComplete) return deny('orchard-socket-unavailable');

    // Re-issuing a held request is deliberately idempotent. It also explicitly re-arms a partial
    // finite opening after Continue, because saved history never recreates the native motor intent.
    if (stowed || opening) {
      const machinery = this.registry && this.registry.get && this.registry.get('environmentalMachinery');
      if (!machinery || typeof machinery.requestOrchardRelease !== 'function'
        || !machinery.requestOrchardRelease(target, socket)) return deny('orchard-release-refused');
    }

    const activeVerb = 'orchard-release';
    if (!this._beaming || this._lockTargetId !== target.id || this._activeVerb !== activeVerb) {
      this._setLockTargetId(target.id);
      this._activeVerb = activeVerb;
      this.bus.emit('mining:start', {
        minerId: player.id,
        targetId: target.id,
        verb: 'cut',
        position: { x: target.pos.x, z: target.pos.z },
      });
    }
    this._beaming = true;
    this._activeBeamLine = beamLineFor(player, target);
    if (this._activeBeamLine) this._activeBeamLine.verb = 'cut';

    if (!openingComplete) return { ok: true, duplicate: false, pending: true, moved: 0 };

    // The finite row is durable history, not evidence that a physical opening happened in this
    // session. Require native-tail evidence at or after the recorded open, with matching current
    // motor progress and authored collar values. A newer completed socket step may refresh this
    // evidence before the player resumes; the native owner's handoff gate remains authoritative.
    const physics = this.registry && this.registry.get && this.registry.get('physics');
    const pose = physics && typeof physics.readOrchardFramePose === 'function'
      ? physics.readOrchardFramePose(target) : null;
    const collars = data.orchardCollars;
    if (!pose || pose.kind !== 'completed-step' || pose.provenance !== 'native-tail'
      || !Number.isSafeInteger(pose.completedNativeTick) || !Number.isSafeInteger(pose.canonicalTick)
      || pose.canonicalTick < slot.openedTick || pose.progress?.[socket] !== ANVIL_ORCHARD.openingSteps
      || !collars || collars.progress?.[socket] !== ANVIL_ORCHARD.openingSteps
      || collars.cycles?.[socket] !== slot.cycle) {
      return { ok: true, duplicate: false, pending: true, moved: 0 };
    }

    let pod = null;
    for (const candidate of worldRecordCandidates(state, slot.lotId, _miningOrchardPodScratch)) {
      if (candidate && candidate.data && candidate.data.worldRecordId === slot.lotId) {
        if (pod) { pod = null; break; }
        pod = candidate;
      }
    }
    _miningOrchardPodScratch.length = 0;
    if (!pod || !isOrchardPod(pod) || pod.data.amount !== lot.units
      || pod.data.commodityId !== ANVIL_ORCHARD.commodityId) return deny('orchard-pod-missing');

    const owner = physics && physics._sg02;
    if (!owner || typeof owner.prepareOrchardPodHandoff !== 'function') return deny('orchard-handoff-refused');
    let stage = null;
    try {
      stage = owner.prepareOrchardPodHandoff(target, pod, socket, state);
      if (!stage || !stage.preflight() || !stage.commit()) {
        stage?.abort();
        return deny('orchard-handoff-refused');
      }
    } catch (_) {
      stage?.abort();
      return deny('orchard-handoff-refused');
    }

    this._stopBeam();
    return { ok: true, duplicate: false, pending: false, released: true, socket, podId: pod.id, moved: 1 };
  },

  _runWorldSiteBeam(player, target, descriptor, beam, dt, state) {
    const data = target.data || {};
    const componentId = data.worldSiteComponentId;
    const component = descriptor && descriptor.components
      && descriptor.components.find((candidate) => candidate.componentId === componentId);
    const sites = this.registry && this.registry.get && this.registry.get('asteroidSites');
    if (!presentationAllowsPlayerFacingAction(target, state)) {
      this.bus.emit('beam:denied', {
        minerId: player.id, targetId: target.id, verb: component && component.verb || 'extract',
        reason: 'presentation-unavailable',
      });
      this._noteBeamRefusal('presentation-unavailable');
      this._stopBeam();
      return { ok: false, duplicate: false, reason: 'presentation-unavailable', moved: 0 };
    }
    // A completed component advertises no verb or operation (its authored work is a durable
    // receipt), but the site kernel owns the request cursor for that finished operation. Route
    // rather than deny so a same-tick replay settles as an exact no-op instead of announcing a
    // denial the site record cannot act on.
    const completedOffer = component && component.active === false
      && component.inactiveReason === 'complete';
    if (component && component.active === false && !completedOffer) {
      const reason = component.inactiveReason || 'operation-unavailable';
      this.bus.emit('beam:denied', {
        minerId: player.id,
        targetId: target.id,
        verb: component.verb || 'extract',
        reason,
      });
      this._noteBeamRefusal(reason);
      this._stopBeam();
      return { ok: false, duplicate: false, reason, moved: 0 };
    }
    if (!completedOffer && (!component || !component.verb || !component.operationId)
      || !sites || typeof sites.applyWorldSiteBeamOperation !== 'function') {
      this.bus.emit('beam:denied', {
        minerId: player.id,
        targetId: target.id,
        verb: component && component.verb || 'extract',
        reason: 'operation-unavailable',
      });
      this._noteBeamRefusal('operation-unavailable');
      this._stopBeam();
      return { ok: false, reason: 'operation-unavailable' };
    }

    const dps = (beam.dps || 18) * (beam.directToCargo ? 1.08 : 1);
    const amount = component.verb === 'transfer' ? 1 : dps * dt;
    const starting = !this._beaming || this._lockTargetId !== target.id || this._activeVerb !== component.verb;
    const result = sites.applyWorldSiteBeamOperation({
      siteId: data.worldSiteId,
      componentId,
      verb: component.verb,
      amount,
      requestStreamId: 'player-industrial-beam',
      requestSequence: state.tick | 0,
      tick: state.tick | 0,
    });

    // A replay or a refusal is not a live cut. Drop the beam before any lock is taken so a
    // finished or rejected site job cannot keep the tool latched on.
    if (result.duplicate) {
      this._stopBeam();
      return result;
    }
    if (!result.ok || !(result.moved > 0)) {
      this.bus.emit('beam:denied', {
        minerId: player.id,
        targetId: target.id,
        verb: component.verb,
        reason: result.reason || 'operation-no-progress',
      });
      this._noteBeamRefusal(result.reason || 'operation-no-progress');
      this._stopBeam();
      return result;
    }

    this._setLockTargetId(target.id);
    this._activeVerb = component.verb;
    this._beaming = true;
    this._activeBeamLine = beamLineFor(player, target);
    if (this._activeBeamLine) this._activeBeamLine.verb = component.verb;

    if (starting) {
      this.bus.emit('mining:start', {
        minerId: player.id,
        targetId: target.id,
        verb: component.verb,
        position: { x: target.pos.x, z: target.pos.z },
      });
    }
    // The finishing tick is the last one the pilot should see. Close the cycle in the same
    // breath as the start edge so a completed cut, repair, or transfer does not stay latched.
    if (result.receipt && result.receipt.complete) this._stopBeam();
    return result;
  },

  _applyCut(player, target, resolved, dps, dt) {
    const d = target.data || (target.data = {});
    // The section comes free exactly once. Without this latch a held beam re-crossed the
    // threshold every few ticks and printed a fresh payload each time (a cargo printer).
    if (d.cutSpent === true) return;
    d.cutProgress = (d.cutProgress || 0) + dps * dt;
    const threshold = Number(d.cutThreshold) || 50;
    if (d.cutProgress >= threshold) {
      d.cutProgress = 0;
      d.cutSpent = true;
      const action = actionForWreck(target);
      const pool = action ? poolForAction(action) : { cmdty_scrap_metal: 4 };
      const radius = Math.max(3, Math.round((target.radius || 10) * 0.35));
      const payload = spawnPayloadEntity(this.state, {
        pos: scatteredPosition(target.pos, this.state.rng ? (this.state.rng() - 0.5) * 6 : 0,
          this.state.rng ? (this.state.rng() - 0.5) * 6 : 0),
        radius,
        mass: radius * 12,
        ownerId: player.id,
        factionId: player.factionId || 'player',
        salvagePool: pool,
        payloadType: action ? action.id : 'cut_panel'
      }, this.helpers);
      this.bus.emit('salvage:cutComplete', { minerId: player.id, targetId: target.id, payloadId: payload.id });
    }
  },

  _applyRepair(player, target, resolved, dps, dt) {
    const targetLife = target?.occupantGeneration;
    const playerLife = player?.occupantGeneration;
    const sector = this.state.world?.currentSectorId;
    const currentReceipt = () => this.state.mode === 'flight' && !this.state.save?.restoring
      && !this.state.ui?.docked && !this.state.player?.flags?.docked
      && this.state.world?.currentSectorId === sector
      && this.state.entities.get(target.id) === target && target.alive && target.occupantGeneration === targetLife
      && this.state.entities.get(this.state.playerId) === player && player.alive && player.occupantGeneration === playerLife;
    const heal = applyFundedBeamRepair(this, player, target, resolved.componentId, dps * dt * 2.0);
    // Payment/material notices may synchronously replace an occupant. The paid
    // work belongs to its original life; never credit a replacement with its receipt.
    if (!(heal > 0) || !currentReceipt()) return;
    this.bus.emit('beam:repaired', { targetId: target.id, healAmount: heal });
    if (!currentReceipt()) return;

    // WF-05 weld-out receipt: the moment the hull closes is the moment the player feels. One
    // cooled toast per casualty (simTime-driven, never wall time; session-scoped keys capped like
    // the settled-chip ledger), while the per-tick beam:repaired event keeps feeding the repair VFX.
    const weldedMax = Number(target.hullMax);
    const weldedNow = Number(target.hull);
    if (Number.isFinite(weldedMax) && weldedMax > 0 && Number.isFinite(weldedNow)
      && weldedNow >= weldedMax - 1e-6) {
      // Weld-out is a completion like fracture/strip: the rest of this hold must not nag
      // 'no-target' now that the casualty no longer resolves as a beam target.
      this._beamSpentThisHold = true;
      const now = Number(this.state && this.state.simTime) || 0;
      const lastThanks = this._tenderThanks.get(target.id);
      if (lastThanks == null || now - lastThanks >= BEAM_TENDER_THANKS_COOLDOWN_S) {
        if (this._tenderThanks.size >= TENDER_THANKS_KEY_CAP) this._tenderThanks.clear();
        this._tenderThanks.set(target.id, now);
        // An unresolved derelict keeps its scan-only identity even in the weld receipt.
        const label = (isWreckLike(target) && !wreckScanned(target))
          ? 'The hulk'
          : (describeEntity(this.state, target) || {}).label || 'The hull';
        try {
          this.bus.emit('toast', {
            text: `${label} is welded shut and underway — thanks for the weld.`,
            kind: 'info',
            ttl: 5,
          });
        } catch { /* advisory only */ }
      }
    }
  },

  _applyTransfer(player, target, resolved, dps, dt) {
    const hints = resolved.receiverHints || {};
    const qty = Math.max(1, Math.floor(dps * dt * 0.5));
    if (hints.type === 'site_machine' && hints.siteId && hints.machineId) {
      const sites = this.registry && this.registry.get && this.registry.get('asteroidSites');
      const items = (this.state.player && this.state.player.cargo && this.state.player.cargo.items) || {};
      const goodId = Object.keys(items)[0];
      if (sites && typeof sites.transferGoods === 'function' && goodId) {
        sites.transferGoods(hints.siteId, hints.machineId, goodId, qty, 'deposit');
      }
    } else if (hints.type === 'claim_store' && hints.bodyId) {
      const claims = this.registry && this.registry.get && this.registry.get('claims');
      const items = (this.state.player && this.state.player.cargo && this.state.player.cargo.items) || {};
      const goodId = Object.keys(items)[0];
      if (claims && typeof claims.deliverToClaim === 'function' && goodId) {
        claims.deliverToClaim(hints.bodyId, goodId, qty);
      }
    } else if (target && target.data) {
      const items = (this.state.player && this.state.player.cargo && this.state.player.cargo.items) || {};
      const goodId = Object.keys(items)[0];
      if (goodId) {
        const removed = removeCargo(this.state, goodId, qty);
        if (removed > 0) {
          target.data.salvagePool = target.data.salvagePool || {};
          target.data.salvagePool[goodId] = (target.data.salvagePool[goodId] || 0) + removed;
          // FND-LIFE-65: deposited units on an authored point are durable stock too.
          const td = target.data;
          if (td.persistenceOwner === 'salvage' && typeof td.salvagePointId === 'string' && td.salvagePointId && !td.salvageSourceKey) {
            const authoredApi = this.helpers && this.helpers.salvage;
            if (authoredApi && typeof authoredApi.noteAuthoredRemaining === 'function') {
              authoredApi.noteAuthoredRemaining({
                sectorId: td.homeSectorId || td.sectorId || (this.state.world && this.state.world.currentSectorId),
                salvagePointId: td.salvagePointId,
                remainingPool: td.salvagePool,
              });
            }
          }
        }
      }
    }
    this.bus.emit('beam:transferred', { targetId: target.id });
  },

  _setLockTargetId(id) {
    if (id !== this._lockTargetId) this._seamTrack = null;
    this._lockTargetId = id == null ? null : id;
    if (this.state && this.state.player) this.state.player.miningTargetId = this._lockTargetId;
  },

  _stopBeam() {
    if (!this._beaming) {
      this._activeBeamLine = null;
      return;
    }
    this._beaming = false;
    this._activeBeamLine = null;
    // Cash the vent BEFORE the stop receipt: the presentation orchestrator clears its mining cycle
    // on `mining:stop`, so a bonus emitted after it would arrive with no target to anchor to.
    this._resolveVent();
    this.bus.emit('mining:stop', { minerId: this.state.playerId, targetId: this._lockTargetId, position: null });
    this._setLockTargetId(null);
  },

  // ---- heat / vent rhythm ---------------------------------------------------
  // The pulse-timing half of mining (grammar §9.5.1/§9.5.2). Heat climbs while the beam works, the
  // amber band opens near the top, and letting go inside it cashes part of the pulse as bonus ore.
  // The gauge never gates the tool: holding through the peg keeps extracting at full rate, and
  // cooling always runs at the tier's coolRate once the beam is off — heat only sizes the bonus.
  _updateBeamHeat(beam, working, dt, state) {
    if (!beam) return;
    const heatMax = beam.heatMax > 0 ? beam.heatMax : BEAM_HEAT_MAX;
    const prev = Number.isFinite(beam.heat) ? beam.heat : 0;
    // X-07: peg from the START of the tick — the tick that reaches the peg still banks, and
    // the peg clock only accrues while already pegged so a clean release stays honest.
    this._beamPegged = !!(working && prev >= heatMax);
    if (this._beamPegged) this._pulsePeggedS = (this._pulsePeggedS || 0) + dt;
    let heat;
    if (working) {
      if (this._lockTargetId != null && state.player && state.player.miningTargetId == null) {
        this._lockTargetId = null;
      }
      const target = this._lockTargetId != null && state.entities && state.entities.get
        ? state.entities.get(this._lockTargetId)
        : null;
      const richSeam = target ? richSeamOpportunityForEntity(state, target) : null;
      const heatMult = richSeam && richSeam.state === 'open' ? RICH_SEAM_HEAT_MULT : 1;
      heat = Math.min(
        heatMax,
        // Clean Cut (Mining, t2): a steady hand runs the beam a third cooler.
        prev + (beam.heatRate > 0 ? beam.heatRate : BEAM_HEAT_RATE) * heatMult * prospectorBeamHeatScale(state) * dt,
      );
    } else {
      let cool = beam.coolRate > 0 ? beam.coolRate : BEAM_COOL_RATE;
      // Rock signature cooling (WS-F): cryo crust wicks heat faster, dense veins hold it.
      // ast_common_rock reads exactly 1, so a plain rock cools bit-identically to before.
      if (this._lockTargetId != null && state.entities && typeof state.entities.get === 'function') {
        const lockedTarget = state.entities.get(this._lockTargetId);
        if (lockedTarget && lockedTarget.type === 'asteroid') {
          cool *= asteroidSignatureFor(lockedTarget.data?.typeId)?.coolMult || 1;
        }
      }
      heat = Math.max(0, prev - cool * dt);
    }
    beam.heat = heat;
    // Volatile pocket rupture: an overheated peg held on a pocketed rock blows the pocket
    // open — loose ore scatters outward and the blowback vents the beam to half heat.
    if (this._beamPegged && (this._pulsePeggedS || 0) >= 1.5 && this._lockTargetId != null
      && state.entities && typeof state.entities.get === 'function') {
      const volatileTarget = state.entities.get(this._lockTargetId);
      if (volatileTarget && volatileTarget.type === 'asteroid' && volatileTarget.data
        && !volatileTarget.data._volatileResolved
        && hasVolatilePocket(state.world?.seed, volatileTarget.id, volatileTarget.data.typeId)) {
        volatileTarget.data._volatileResolved = 'ruptured';
        const volatileDef = AST_BY_ID.get(volatileTarget.data.typeId) || AST_BY_ID.get('ast_common_rock');
        this._spawnPickup(volatileTarget, volatileTarget.data.commodityId || this._dominantOre(volatileDef), 2, null, { tight: false });
        beam.heat = heatMax * 0.5;
        this._pulsePeggedS = 0;
        this.bus.emit('mining:volatileRuptured', { asteroidId: volatileTarget.id, pos: volatileTarget.pos });
        this.bus.emit('alert', { key: 'mining-volatile', sev: 'warn', text: 'VOLATILE POCKET RUPTURED — SCOOP LOOSE ORE!', ttl: 2.8 });
      }
    }
    const pct = heatMax > 0 ? heat / heatMax : 0;
    const prevPct = heatMax > 0 ? prev / heatMax : 0;

    if (prevPct < BEAM_VENT_BAND_LO && pct >= BEAM_VENT_BAND_LO) {
      this.bus.emit('mining:ventReady', {
        minerId: state.playerId, heat, heatMax, pct, bandLo: BEAM_VENT_BAND_LO,
      });
      // The chime itself now arrives via presentationOrchestrator's mining.vent.ready subscription
      // (-> presentation.mining.vent_ready -> sfx_vent_chime), which is the same sample this line
      // used to play directly. Measured: emitting both plays the chime twice on every crossing.
      // The alert below is NOT redundant — mining.vent.ready has no UI_CUES or CAPTIONS entry in
      // presentationAdapters, so the cue carries audio and vfx only.
      // The chime is the permanent signal. Spell it out in words until the player has actually
      // cashed a vent once — a rhythm nobody has been told about is just a beam that stops working.
      // Self-terminating on purpose: no counter to tune, no toast after you have learned the verb.
      if (!this._ventTaught) {
        this.bus.emit('alert', { key: 'mining-vent', sev: 'info', text: 'VENT READY — RELEASE BEAM', ttl: 1.6 });
      }
    }

    const quantized = Math.round(pct / BEAM_HEAT_EMIT_STEP) * BEAM_HEAT_EMIT_STEP;
    if (quantized !== this._heatEmitPct) {
      this._heatEmitPct = quantized;
      this.bus.emit('mining:heatChanged', {
        minerId: state.playerId,
        heat,
        heatMax,
        pct,
        band: pct >= BEAM_VENT_BAND_LO ? 'vent' : pct > 0 ? 'warm' : 'cold',
      });
    }
  },

  // Falling edge of the beam. Pays the vent bonus as real ore through the normal release path so it
  // lands in the hold, floats "+N <Ore>" like every other yield, and is worth exactly what the ore
  // is worth — no separate currency, no invisible stat.
  _clearVentPulse() {
    this._pulseOre = 0;
    this._pulseTargetId = null;
    this._pulseSource = null;
    this._pulseCommodityId = null;
    this._pulsePeggedS = 0;
  },

  _resolveVent() {
    const pulseOre = this._pulseOre;
    const targetId = this._pulseTargetId;
    const source = this._pulseSource;
    const commodityId = this._pulseCommodityId;
    // X-07: a clean cut cashed ≥85% depth with zero pegged seconds — read before the reset.
    const peggedS = this._pulsePeggedS || 0;
    this._clearVentPulse();
    if (!(pulseOre > 0)) return null;
    const player = this.state.entities.get(this.state.playerId);
    const beam = player ? this._beamRuntime(player) : null;
    if (!beam) return null;
    const heatMax = beam.heatMax > 0 ? beam.heatMax : BEAM_HEAT_MAX;
    const pct = heatMax > 0 ? (Number.isFinite(beam.heat) ? beam.heat : 0) / heatMax : 0;
    if (pct < BEAM_VENT_BAND_LO) return null;
    const depth = Math.min(1, (pct - BEAM_VENT_BAND_LO) / Math.max(1e-6, 1 - BEAM_VENT_BAND_LO));
    const clean = depth >= 0.85 && peggedS === 0;
    // X-07: the fraction a pulse earned carries to the next vent. A rhythm pulse on a common rock
    // banks ~1.3 u, so flooring each vent alone paid 0 and left holding the peg ahead of the
    // rhythm; carried, the rhythm's ~+65% lands in the hold as the plan numbers say.
    // The carry is ore of one commodity: a silicate fraction never cashes as a rarer ore.
    const id = commodityId || 'cmdty_silicate';
    if (this._ventCarryCommodityId !== id) this._ventCarry = 0;
    this._ventCarryCommodityId = id;
    const rawU = pulseOre * BEAM_VENT_BONUS_MAX * depth + (this._ventCarry || 0);
    const bonusU = Math.floor(rawU + 1e-9);
    this._ventCarry = Math.max(0, rawU - bonusU);
    if (!(bonusU > 0)) return null;
    this._ventTaught = true;
    const occupant = targetId != null ? this.state.entities.get(targetId) : null;
    const rock = source && source !== occupant?.data ? null : occupant;
    const pos = rock?.pos ? combatEventPosition(rock.pos) : (player.pos ? combatEventPosition(player.pos) : null);
    // Volatile pocket crack (WS-F): a perfectly clean vent on a pocketed rock splits the
    // pocket along the cut — half again the banked bonus, delivered through the same
    // hold/spill/park path so a full hold loses nothing.
    let deliverU = bonusU;
    if (clean === true && rock && rock.data && !rock.data._volatileResolved
      && hasVolatilePocket(this.state.world?.seed, rock.id, rock.data.typeId)) {
      rock.data._volatileResolved = 'cracked';
      const pocketBonus = Math.max(2, Math.round(bonusU * 0.5));
      deliverU = bonusU + pocketBonus;
      this.bus.emit('mining:volatileCracked', { asteroidId: rock.id, commodityId: id, bonusU: pocketBonus });
      this.bus.emit('toast', { text: `VOLATILE POCKET CRACKED — +${pocketBonus} bonus ore`, kind: 'good', ttl: 3 });
    }
    const accepted = this._giveCargo(id, deliverU, player.id);
    const rejected = Math.max(0, deliverU - accepted);
    let spilled = 0;
    if (rejected > 0 && rock) spilled = this._spawnPickup(rock, id, rejected, null, { tight: true });
    const parked = rejected - spilled;
    if (parked > 0) this._parkUnreleasedOre(rock && rock.data, id, parked, rock, true);
    this.bus.emit('mining:yield', {
      commodityId: id, qty: bonusU, acceptedAmount: accepted, pos, minerId: player.id, ventBonus: true,
    });
    // addCargo already emits cargo:full when the hold takes less than asked. A second emit
    // here counted one partial vent as two prospector failures.
    this.bus.emit('mining:ventBonus', {
      minerId: player.id,
      asteroidId: targetId,
      commodityId: id,
      qty: bonusU,
      pulseOreU: pulseOre,
      heatPct: pct,
      depth,
      clean,
      peggedS,
    });
    this.bus.emit('audio:cue', { id: 'sfx_mining_seam_reward', gain: 0.7 });
    return { qty: bonusU, commodityId: id, depth };
  },

  _resetBeamHeat() {
    const player = this.state.entities.get(this.state.playerId);
    const beam = player ? this._beamRuntime(player) : null;
    this._clearVentPulse();
    this._beamPegged = false;
    this._ventCarry = 0;
    this._ventCarryCommodityId = null;
    this._heatEmitPct = -1;
    if (!beam) return;
    beam.heat = 0;
  },

  _isValidMineableTarget(entity, ship, range, state = this.state) {
    if (!entity || !entity.alive) return false;
    // PQ-015: beam type-membership from the shared catalog (identical to the former asteroid|wreck
    // literal). The mined-out and range layers below are UNCHANGED.
    // F12: a jettisoned cargo pod is not `mine` membership — it is split, not mined — but the same
    // beam acquires it, so pod eligibility joins the gate here instead of the catalog table.
    // WF-05 beam-tender: a damaged non-hostile hull is mine-membership for the beam too — the
    // repair verb below it is real, and a held lock has to stay valid while the weld runs.
    if (!isBeamTargetEligible(entity, state)) return false;
    const dx = entity.pos.x - ship.pos.x, dz = entity.pos.z - ship.pos.z;
    const dist = Math.hypot(dx, dz);
    return dist <= range + (entity.radius || 0);
  },

  // Direction-only aiming keeps the acquired body locked until the beam is released.
  _acquireTarget(ship, range, state) {
    const inp = state.input;
    const tetherTarget = activeMineableTetherTarget(state, ship, range);
    if (tetherTarget !== undefined) return tetherTarget;

    const pointer = inp?.actions?.aimedMine && inp.aimIntentActive && !inp.aimFromStick
      && Number.isFinite(inp.aimWorld?.x) && Number.isFinite(inp.aimWorld?.z) ? inp.aimWorld : null;
    let locked = null;
    if (this._beaming && this._lockTargetId != null) {
      // Entity ids recycle: when the locked body dies, the lifetime sweep's
      // clearRecycledEntityPointers nulls player.miningTargetId but cannot reach this system's
      // private _lockTargetId. If the two disagree the locked body is already gone, and
      // entities.get would resolve the NEW occupant of the same number — one silent bite into a
      // rock the player never locked, or a wholesale lock transfer when it resolves a different
      // verb. A dead lock reports no-target this tick; the free aim scan may still pick the same
      // body next tick, but as a fresh lock with its own start edge.
      if (state.player && state.player.miningTargetId !== this._lockTargetId) return null;
      locked = state.entities.get(this._lockTargetId);
      if (!locked || !this._isValidMineableTarget(locked, ship, range, state)) return null;
      if (!pointer || Math.hypot(pointer.x - locked.pos.x, pointer.z - locked.pos.z) <= (locked.radius || 6)) return locked;
    }

    const selectedSiteIntent = state.input && state.input.actions && state.input.actions.siteBeam === true;
    const selected = selectedSiteIntent && state.player && state.player.targetId != null
      ? state.entities.get(state.player.targetId)
      : null;
    if (selected && selected.data && selected.data.worldSiteTargetable === true
      && this._isValidMineableTarget(selected, ship, range, state)) return selected;

    const aim = state.input.aimAngle || 0;
    const ax = Math.cos(aim), az = Math.sin(aim);
    let best = null, bestScore = -Infinity;
    let pointedRock = null, pointedDistance = Infinity;
    const mineables = mineablesNearShip(state, ship, range + MINEABLE_QUERY_RADIUS_PAD, this._mineableScratch);
    this._diag.targetSpatialQueries = mineables === this._mineableScratch ? 1 : 0;
    this._diag.targetCandidates = mineables.length;
    for (const e of mineables) {
      if (!e.alive) continue;
      if (!verbAcceptsType('mine', e.type) && !isBeamSplittableCargoPod(e)) continue; // PQ-015: shared beam membership (asteroid|wreck); F12: cargo pods split, not mine
      if (!presentationAllowsPlayerFacingAction(e, state)) continue;
      if (e.type === 'asteroid' && e.data && e.data.respawnAt != null) continue; // mined-out, awaiting respawn
      if (e.type === 'asteroid' && isOpticLatticeCellData(e.data)) continue;
      const dx = e.pos.x - ship.pos.x, dz = e.pos.z - ship.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + (e.radius || 0)) continue;
      if (pointer && e.type === 'asteroid') {
        const distance = Math.hypot(pointer.x - e.pos.x, pointer.z - e.pos.z);
        if (distance <= (e.radius || 6) && distance < pointedDistance) {
          pointedRock = e;
          pointedDistance = distance;
        }
      }
      const inv = 1 / (dist || 1);
      const dot = (dx * inv) * ax + (dz * inv) * az; // -1..1 alignment with the aim direction
      // alignment dominates so the cursor picks the rock; nearer breaks ties.
      const score = dot * 2 - dist / Math.max(1, range);
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (pointedRock) {
      return pointedRock.fieldResident
        ? promoteAsteroidFieldRock(state, pointedRock.id, this.helpers, 'mine') : pointedRock;
    }
    if (locked) return locked;
    // WF-05 beam-tender pass: limping non-hostile hulls join the SAME aim-biased scan, so the
    // cursor picks between rock and casualty with one rule. No new target key, no mode switch.
    // Scratch self-heals for partial hosts (lab/test hosts may build mining without init),
    // same contract as the dirty-scratch above.
    const tenderScratch = this._tenderScratch || (this._tenderScratch = []);
    const tenders = repairShipsNearShip(state, ship, range + MINEABLE_QUERY_RADIUS_PAD, tenderScratch);
    this._diag.tenderCandidates = tenders.length;
    for (const e of tenders) {
      if (!e.alive) continue;
      if (!repairableHullForBeam(e, state)) continue;
      if (!presentationAllowsPlayerFacingAction(e, state)) continue;
      const dx = e.pos.x - ship.pos.x, dz = e.pos.z - ship.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + (e.radius || 0)) continue;
      const inv = 1 / (dist || 1);
      const dot = (dx * inv) * ax + (dz * inv) * az; // -1..1 alignment with the aim direction
      const score = dot * 2 - dist / Math.max(1, range);
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (best && best.fieldResident) {
      best = promoteAsteroidFieldRock(this.state, best.id, this.helpers, 'mine') || best;
    }
    return best;
  },

  // ---- core extraction (callable so mining drones reuse the exact mechanic) --
  // Shave ore-HP, accrue fractional ore, release whole units on 25% ejection steps + final burst.
  // Returns the number of ore units released this call.
  applyMining(targetId, dps, dt, minerId = this.state.playerId) {
    const state = this.state;
    const ast = state.entities.get(targetId);
    if (!ast || !ast.alive || ast.type !== 'asteroid') return 0;
    if (isOpticLatticeCellData(ast.data)) return 0;
    const d = ast.data || (ast.data = {});
    // Core-anchored site rocks are beam-locked (ASTEROID_SITES_BRIEF §2): a developed asteroid
    // moves cargo through its physical port, never back out through the mining laser. Destroying
    // the rock would also orphan the machines inside it. asteroidSites.js stamps siteAnchored.
    if (d.siteAnchored) {
      this.bus.emit('mining:beamLocked', { asteroidId: ast.id, siteId: d.siteId || null });
      return 0;
    }
    this._ensureAsteroidSeams(ast);

    // Normalize ore-HP fields from whatever the spawner gave us (bootstrap uses oreHP/oreHPMax).
    const hpMax = d.oreHPMax || d.oreHP || ast.hullMax || 1;
    if (d.oreHPMax == null) d.oreHPMax = hpMax;
    if (d.oreHP == null) d.oreHP = (ast.hull != null && ast.hull > 0) ? ast.hull : hpMax;

    const def = AST_BY_ID.get(d.typeId) || AST_BY_ID.get('ast_common_rock');
    const yieldTotal = d.yieldU != null ? d.yieldU : this._defaultYield(def, hpMax);
    if (d.yieldU == null) d.yieldU = yieldTotal;
    if (d.isChunk && bulkChunkMass(ast) > BULK_HAUL_MIN_U) {
      this.bus.emit('mining:bulkRequiresTether', {
        asteroidId: ast.id,
        massU: bulkChunkMass(ast),
        commodityId: d.commodityId || this._dominantOre(def),
      });
      return 0;
    }
    if (d.pctEjected == null) d.pctEjected = 0;
    if (d._oreCarry == null) d._oreCarry = 0; // fractional ore awaiting a whole unit

    const miner = state.entities.get(minerId);
    const piloted = minerId === state.playerId;
    const impact = !piloted && isHeliosShiftCrew(miner, ast)
      ? this._nearestSeamPoint(ast, this._beamContactPoint(ast, miner, false))
      : this._beamContactPoint(ast, miner, piloted);
    const seam = this._seamYield(ast, impact, miner, piloted ? def.surfaceCut : null);
    const contact = (piloted && seam.point) || impact || this._surfacePoint(ast, miner);
    const workingBeam = piloted && this._beaming && this._lockTargetId === ast.id;
    const cutBonus = workingBeam ? this._trackSeamCut(ast, seam.index, dt) : 0;
    if (workingBeam && this._activeBeamLine) {
      this._activeBeamLine.bx = contact.x;
      this._activeBeamLine.bz = contact.z;
    }
    if (seam.onSeam) this._emitSeamHit(ast, d, state);

    const before = d.oreHP;
    const after = Math.max(0, before - dps * seam.speedMult * (1 + cutBonus) * dt);
    // A blocked final cut leaves the rock and its last ore available to the next beam tick.
    if (before > 0 && after === 0 && !d.isChunk && this._fractureAsteroid(ast, def, miner) === false) return 0;
    d.oreHP = after;
    ast.hull = d.oreHP; // keep the hull alias in sync
    const lost = before - d.oreHP;
    if (lost <= 0) return 0;

    const rotation = ast.rot || 0;
    const offsetX = contact.x - ast.pos.x;
    const offsetZ = contact.z - ast.pos.z;
    this.bus.emit('mining:tick', {
      contactPos: ast.pos.y ? combatEventPosition(contact, ast.pos.y) : contact,
      oreType: this._dominantOre(def),
      seamHit: seam.onSeam,
      yieldMult: seam.yieldMult,
      ...(piloted ? {
        seamGradePct: Math.round(100 * seam.yieldMult),
        cutBonusPct: Math.floor(100 * cutBonus + 1e-6),
        contactLocal: {
          x: offsetX * Math.cos(rotation) + offsetZ * Math.sin(rotation),
          z: offsetZ * Math.cos(rotation) - offsetX * Math.sin(rotation),
        },
      } : {}),
      sourceEntityId: minerId,
      targetId: ast.id,
    });

    // Continuous ore delivery (Mining 2.0 feel fix — see design/WORLD_OVERHAUL_2_1.md §Mining).
    // Convert the ore-HP shaved THIS tick straight into fractional ore units and release whole
    // units as they accrue, so gain trickles in lockstep with beam damage. Previously ore only
    // ejected when cumulative loss crossed 25% thresholds (EJECT_STEP), so the player saw long
    // silent beams punctuated by lump "dumps".
    //
    // `d.yieldU` is the rock's MAXIMUM, not a guarantee: Σ(per-tick loss) == hpMax, so a rock burned
    // entirely on-seam pays its full yieldU, and every off-seam tick pays SEAM_YIELD_OFF of what
    // that material was worth. Aim is therefore worth ore. (It used to be worth only time — the
    // multiplier was applied to extraction speed, which cancelled out of the total.)
    const pctNow = 1 - d.oreHP / hpMax;
    const destroyed = d.oreHP <= 0;
    const yieldPerHp = hpMax > 0 ? yieldTotal / hpMax : 0;
    // Seam Sense (Mining, t3): holding the beam on the seam ramps yield toward the cap over
    // the seam-track window — the same sustained-lock clock the cut bonus already reads.
    const seamRampCap = piloted ? prospectorSeamRampCap(state) : 1;
    const seamRamp = seamRampCap > 1 && seam.onSeam && this._seamTrack
      ? 1 + Math.max(0, Math.min(1, (this._seamTrack.elapsed || 0) / SEAM_TRACK_S)) * (seamRampCap - 1)
      : 1;
    const delivered = lost * yieldPerHp * seam.yieldMult * seamRamp;
    // prospector_motherlode - the player's rocks yield a third more ore.
    d._oreCarry += delivered * (piloted ? prospectorYieldMult(state) : 1);
    let richClaim = null;
    const claimKind = minerId === state.playerId ? 'player'
      : isHeliosClaimCutter(state, miner, ast) ? 'npc' : null;
    if (destroyed && claimKind) {
      richClaim = claimRichSeamOpportunity(state, {
        fieldId: d.fieldId,
        activityObjectSlotId: d.activityObjectSlotId,
        claimId: `${claimKind}-rich-seam:${minerId}:${ast.id}:${state.tick | 0}`,
        claimedByKind: claimKind,
        claimedById: minerId,
        resolution: claimKind === 'player' ? 'exploit' : 'work',
        simTime: state.simTime,
      });
      if (richClaim) {
        // prospector_deep_assay - deep seams pull a quarter more.
        d._oreCarry += richClaim.claimedBonusU * (piloted ? prospectorDeepYieldMult(state) : 1);
        d._richBonusPending = (d._richBonusPending || 0) + richClaim.claimedBonusU;
        d._richLotSource = {
          richOpportunityId: richClaim.opportunityId,
          richBonusU: richClaim.claimedBonusU,
          fieldId: d.fieldId,
          activityObjectSlotId: d.activityObjectSlotId,
          richResolution: richClaim.resolution || 'work',
          sourceOwner: claimKind,
        };
        recordFieldExtraction(state, {
          fieldId: d.fieldId,
          sectorId: d.sectorId || (state.world && state.world.currentSectorId) || null,
          extractedU: richClaim.claimedBonusU,
          asteroidId: ast.id,
          simTime: state.simTime,
          tick: state.tick,
          destroyed: false,
          event: 'rich_seam_bonus',
          source: claimKind === 'player' ? 'player_mining' : 'npc_mining',
          jobId: richClaim.claimId,
        });
        this.bus.emit('field:richSeamWorked', {
          ...richClaim,
          minerId,
          asteroidId: ast.id,
          commodityId: d.commodityId || this._dominantOre(def),
          extractedU: richClaim.claimedBonusU,
        });
      }
    }
    // Vent bookkeeping: how much ore this beam-on window has produced so far, and from what. Only
    // the player runs the vent rhythm — mining drones reuse applyMining and must not bank a bonus.
    if (piloted) {
      if (this._pulseSource && this._pulseSource !== d) this._clearVentPulse();
      // X-07: a pegged gauge stops banking — extraction stays full-rate and what was
      // already banked still pays; the peg only stops the accrual (owner ruling mining.js).
      if (!this._beamPegged) this._pulseOre += delivered;
      this._pulseTargetId = ast.id;
      this._pulseSource = d;
      this._pulseCommodityId = d.commodityId || this._dominantOre(def);
    }
    d.pctEjected = destroyed ? 1 : pctNow; // kept in sync for telemetry/readers
    d.miningWear = destroyed ? 1 : pctNow; // render hint: 0 = pristine, 1 = spent (progressive shrink/darken)
    let releaseUnits = Math.floor(d._oreCarry + 1e-9);
    d._oreCarry -= releaseUnits;
    if (destroyed && d._oreCarry > 1e-6) {
      releaseUnits += 1; // flush the final fractional remainder so small rocks still yield their last unit
      d._oreCarry = 0;
    }

    if (releaseUnits > 0) this._releaseOre(ast, def, releaseUnits, miner, d._richLotSource, d, destroyed);

    if (destroyed) {
      if (!d.isChunk) this._maybeExposeRichCore(ast, def, miner);
      this.bus.emit('asteroid:destroyed', { id: ast.id, typeId: d.typeId || (def && def.id), pos: combatEventPosition(ast.pos) });
      d.respawnAt = state.simTime + ((def && def.respawnSec) || 90); // world reads this to repopulate
      ast.alive = false;
      if (minerId === state.playerId && this._lockTargetId === ast.id) {
        this._beamSpentThisHold = true;
        this._noteBeamRefusal('rock-mined-out');
      }
      d.depletedAtT = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0);
    }
    // Rock regrowth's quiet clock starts at the last cut (src/data/rockRegrowth.js).
    d.lastMinedT = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0);
    persistTouchedResourceBody(state, ast);
    // The ledger row now says "spent"; the world leaves a worked-out core at the slot.
    if (destroyed && !d.isChunk) this.bus.emit('mining:rockSpent', { id: ast.id, fieldId: d.fieldId || null });
    return releaseUnits;
  },

  // A loose chip is a pending cut, never another pilot's or an old job's receipt.
  _starterCutTicket(commodityId) {
    return this.state.missions?.active?.find(m => m.status === 'active' && m.type === 'mining_quota'
      && m.params?.starterJobId === 'starter_hitch' && m.params.starterWorkdayVersion
      && m.destSectorId === this.state.world?.currentSectorId && m.params.cmdtyId === commodityId)?.id;
  },

  // Release `units` of ore: roll each unit's commodity from the asteroid's weighted table
  // (tier-gated, renormalized), then either credit cargo directly or eject magnet pickups.
  // `depleted` marks the rock's final burst: the shatter drops its remaining ore in a tight
  // cluster at the corpse instead of scattering it across the sector for the player to chase.
  _releaseOre(ast, def, units, miner, richLotSource = null, asteroidData = null, depleted = false) {
    const beam = miner ? this._beamRuntime(miner) : null;
    const direct = !!(beam && beam.directToCargo) && miner && miner.id === this.state.playerId;
    const rareOreChance = validRareOreChance(beam && beam.rareOreChance) && beam.rareOreChance > 0
      ? beam.rareOreChance
      : null;
    const rareOreTier = asteroidOreTier(ast, def);
    const buckets = new Map(); // collapse a burst of N units into a few pickups / yields
    for (let i = 0; i < units; i++) {
      // The Pulverizer's chance draw is part of the deterministic sim stream. A hit replaces this
      // one ordinary unit's weighted result; it never manufactures a bonus unit or reroutes cargo.
      const id = rareOreChance !== null && this.state.rng() < rareOreChance
        ? richOreForTier(rareOreTier)
        : this._rollOre(def, ast, miner && miner.id === this.state.playerId && pilotHas(this.state, 'prospector_steady_beam'));
      if (!id) continue;
      buckets.set(id, (buckets.get(id) || 0) + 1);
    }
    const rockData = asteroidData || (ast && ast.data) || null;
    // fh2-u-ore-purity: only the player's own cuts stamp lots (NPC crew piles keep their
    // exact existing shape). The batch seq makes lot ids unique per release with no rng draw.
    const playerMiner = !!(miner && this.state && miner.id === this.state.playerId);
    const purityBatchSeq = playerMiner && rockData ? (rockData._puritySeq = (rockData._puritySeq || 0) + 1) : 0;
    if (playerMiner) noteOreReleaseBatchForPurity(rockData, buckets);
    for (const [commodityId, qty] of buckets) {
      const cutTicket = playerMiner && this._starterCutTicket(commodityId);
      const purity = playerMiner ? orePurityFromTrack(rockData, commodityId) : null;
      const purityLot = purity != null ? { lotId: `ore-lot:${ast.id}:${purityBatchSeq}:${commodityId}`, purity } : null;
      const richQty = richLotSource && rockData && rockData._richBonusPending > 0
        ? Math.min(qty, rockData._richBonusPending)
        : 0;
      let acceptedIntoCargo = null;
      if (direct) {
        // Direct-feed still has to honor the hold cap. Overflow becomes magnet pickups — the
        // same spill the rich-bonus path already used — so a full hold cannot vanish extracted ore.
        // A failed spawn is not destruction: the units stay parked on this rock.
        const ordinaryQty = qty - richQty;
        let acceptedOrdinary = 0;
        if (ordinaryQty > 0) {
          acceptedOrdinary = this._giveCargo(commodityId, ordinaryQty, miner.id, purityLot);
          const rejectedOrdinary = Math.max(0, ordinaryQty - acceptedOrdinary);
          if (rejectedOrdinary > 0) {
            const spilled = this._spawnPickup(ast, commodityId, rejectedOrdinary, null,
              { tight: depleted, purityLot, cutTicket });
            if (spilled < rejectedOrdinary) {
              this._parkUnreleasedOre(rockData, commodityId, rejectedOrdinary - spilled, ast, true, null, purityLot, cutTicket);
            }
          }
        }
        let materializedRich = 0;
        let acceptedRich = 0;
        if (richQty > 0) {
          acceptedRich = this._giveCargo(commodityId, richQty, miner.id,
            { ...richLotSource, richQty, ...(purity != null ? { purity } : {}) });
          materializedRich += acceptedRich;
          const rejectedRich = Math.max(0, richQty - acceptedRich);
          if (rejectedRich > 0) {
            const spilledRich = this._spawnPickup(
              ast,
              commodityId,
              rejectedRich,
              { ...richLotSource, richQty: rejectedRich, ...(purity != null ? { purity } : {}) },
              { tight: depleted, purityLot, cutTicket },
            );
            materializedRich += spilledRich;
            if (spilledRich < rejectedRich) {
              const parkedRich = rejectedRich - spilledRich;
              this._parkUnreleasedOre(rockData, commodityId, parkedRich, ast, true, null, purityLot, cutTicket);
              materializedRich += parkedRich;
            }
          }
        }
        acceptedIntoCargo = acceptedOrdinary + acceptedRich;
        if (rockData && materializedRich > 0) {
          rockData._richBonusPending = Math.max(0, rockData._richBonusPending - materializedRich);
        }
      } else {
        // The working barge collects these same loose bodies. Keep the source on the pickup so
        // it cannot conjure a second hold from a completed job timer or steal the player's cut.
        const npcMiningSource = miner?.data?.minerShiftRockId === ast.id
          ? { minerWorldRecordId: miner.data.worldRecordId, fieldId: ast.data.fieldId } : null;
        if (qty > richQty) {
          const ordinary = qty - richQty;
          const spilledOrdinary = this._spawnPickup(ast, commodityId, ordinary, null, { tight: depleted, npcMiningSource, purityLot, cutTicket });
          if (spilledOrdinary < ordinary) {
            this._parkUnreleasedOre(rockData, commodityId, ordinary - spilledOrdinary, ast, false, npcMiningSource, purityLot, cutTicket);
          }
        }
        if (richQty > 0) {
          const spawnedRich = this._spawnPickup(ast, commodityId, richQty,
            { ...richLotSource, richQty, ...(purity != null ? { purity } : {}) },
            { tight: depleted, npcMiningSource, purityLot, cutTicket });
          const parkedRich = Math.max(0, richQty - spawnedRich);
          if (parkedRich > 0) this._parkUnreleasedOre(rockData, commodityId, parkedRich, ast, false, npcMiningSource, purityLot, cutTicket);
          if (rockData && (spawnedRich > 0 || parkedRich > 0)) rockData._richBonusPending -= spawnedRich + parkedRich;
        }
      }
      const yieldPayload = {
        commodityId,
        qty,
        pos: combatEventPosition(ast.pos),
        minerId: miner ? miner.id : null,
      };
      if (acceptedIntoCargo != null) yieldPayload.acceptedAmount = acceptedIntoCargo;
      else if (cutTicket) yieldPayload.acceptedAmount = 0;
      if (purity != null) yieldPayload.purity = purity;
      this.bus.emit('mining:yield', yieldPayload);
    }
    if (rockData && rockData._richBonusPending <= 0) {
      rockData._richBonusPending = 0;
      rockData._richLotSource = null;
    }
  },

  // Units that could not enter the hold and could not become a pickup stay on the rock.
  // They are not added to _oreCarry: that carry is released as a fresh roll on the next bite.
  _parkUnreleasedOre(rockData, commodityId, qty, srcEnt, toCargo, npcMiningSource = null, purityLot = null, cutTicket = null) {
    const left = finiteWholePickupAmount(qty);
    if (left <= 0) return 0;
    const lot = { commodityId, qty: left, toCargo: !!toCargo };
    if (cutTicket) lot.cutTicket = cutTicket;
    if (purityLot) lot.purityLot = { ...purityLot };
    // A parked crew cut keeps its title: the barge's lot re-spills as the same titled chip,
    // not as free scrap a thief could take without the law noticing.
    if (npcMiningSource) lot.npcMiningSource = { ...npcMiningSource };
    if (rockData && srcEnt?.id != null) {
      if (!Array.isArray(rockData.parkedOre)) rockData.parkedOre = [];
      rockData.parkedOre.push(lot);
      const carriers = this._parkedAsteroids ??= [];
      if (!carriers.includes(srcEnt)) carriers.push(srcEnt);
    } else if (toCargo) {
      const mining = this.state.player.mining ??= {};
      (mining.pendingOre ??= []).push(lot);
    }
    if (this._parkedRetryAt == null) {
      this._parkedRetryAt = (this.state && this.state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
    }
    return left;
  },

  _rebindParkedOreAfterLoad() {
    const state = this.state;
    this._miningQuiet = null;
    this._parkedRetryAt = null;
    this._parkedAsteroids = [];
    const entities = state.entities;
    const carriers = entities && typeof entities.values === 'function'
      ? entities.values()
      : (Array.isArray(state.entityList) ? state.entityList : []);
    for (const ent of carriers) {
      const lots = ent && ent.data && ent.data.parkedOre;
      if (!ent || !Array.isArray(lots) || !lots.length) continue;
      this._parkedAsteroids.push(ent);
    }
    if ((this._parkedAsteroids.length || (state.player?.mining?.pendingOre?.length))
      && this._parkedRetryAt == null) {
      this._parkedRetryAt = (Number(state.simTime) || 0) + PICKUP_ACCEPTANCE_RETRY_S;
    }
  },

  _flushParkedOre() {
    if (!this.state) return;
    const now = Number(this.state.simTime) || 0;
    if (this._parkedRetryAt != null && now < this._parkedRetryAt) return;
    const carriers = this._parkedAsteroids || [];
    const mining = this.state.player?.mining;
    const loose = mining?.pendingOre;
    if (!carriers.length && !loose?.length) return;
    const remaining = [];
    for (const ast of carriers) {
      const lots = ast && ast.data && ast.data.parkedOre;
      if (!ast || !Array.isArray(lots) || !lots.length) continue;
      const next = this._deliverParkedLots(ast, lots);
      ast.data.parkedOre = next;
      if (next.length) remaining.push(ast);
    }
    this._parkedAsteroids = remaining;
    if (loose?.length) {
      const pending = this._deliverParkedLots(null, loose);
      if (pending.length) mining.pendingOre = pending;
      else delete mining.pendingOre;
    }
    if (remaining.length || mining?.pendingOre?.length) {
      this._parkedRetryAt = now + PICKUP_ACCEPTANCE_RETRY_S;
    } else {
      this._parkedRetryAt = null;
    }
  },

  _deliverParkedLots(ast, lots) {
    const next = [];
    for (const lot of lots) {
      if (!lot || !(lot.qty > 0)) continue;
      let left = finiteWholePickupAmount(lot.qty);
      if (lot.toCargo) {
        const accepted = this._giveCargo(lot.commodityId, left, this.state.playerId, lot.purityLot || null);
        left -= accepted;
        if (accepted > 0) {
          const pos = ast?.pos ? combatEventPosition(ast.pos) : (lot.pos || null);
          this.bus.emit('mining:yield', {
            commodityId: lot.commodityId,
            qty: 0,
            acceptedAmount: accepted,
            pos,
            minerId: this.state.playerId,
            parkedFlush: true,
            ...(lot.cutTicket ? { cutTicket: lot.cutTicket } : {}),
            ...(lot.purityLot && lot.purityLot.purity != null ? { purity: lot.purityLot.purity } : {}),
          });
        }
      }
      if (left > 0 && ast) {
        const spilled = this._spawnPickup(ast, lot.commodityId, left, null,
          { tight: true, npcMiningSource: lot.npcMiningSource || null, purityLot: lot.purityLot || null, cutTicket: lot.cutTicket });
        left -= spilled;
      }
      if (left > 0) next.push({ ...lot, qty: left });
    }
    return next;
  },

  // weighted, tier-filtered ore pick using the deterministic sim RNG
  // prospector_steady_beam (Pilot Tree, Mining): the player's laser weights every ore but silicate
  // slag ×2 — more of the good ore, less slag. Same single rng draw per unit.
  _rollOre(def, ast, richer = false) {
    const table = (def && def.oreTable) || { cmdty_silicate: 0.7, cmdty_ore_iron: 0.3 };
    const tierCap = (ast.data && ast.data.tierCap != null) ? ast.data.tierCap : (def ? def.tierCap : 0);
    let total = 0;
    const entries = [];
    for (const id in table) {
      const ore = ORE_BY_ID.get(id);
      if (ore && ore.tier > tierCap) continue; // gated out → renormalize by skipping
      const weight = richer && id !== 'cmdty_silicate' ? table[id] * PILOT_STEADY_BEAM_WEIGHT : table[id];
      total += weight;
      entries.push([id, weight]);
    }
    if (!entries.length || total <= 0) return 'cmdty_silicate'; // never drop nothing
    let r = this.state.rng() * total;
    for (const [id, w] of entries) { r -= w; if (r <= 0) return id; }
    return entries[entries.length - 1][0];
  },

  // ---- pickups: spawn + magnet pull + collection ----------------------------
  _npcPickupLane() {
    if (!this.state) return [];
    return queryLane(this.state, 'pickups', this._npcPickupScratch || (this._npcPickupScratch = []), 'list');
  },

  // One pass over the pickup lane answers both spawn gates: the live heap this
  // crew's cut already waits in (merge target) and the bounded cross-crew working
  // set (`live`). A crew's cut accrues into one live pile per (miner record,
  // field): the working barge's lot is a physical heap beside the face, not a
  // fresh labeled parcel every bite. Per-bite chips each ride flags.persistent —
  // an unblocked shift yields every work tick while the barge ferries one lot per
  // round trip, so discrete chips mint save rows forever (D233). The pile grows
  // in amount instead — same ore, same title, same theft/collect paths, bounded
  // rows. The scan runs before any spawn, so `live` is the pre-spawn working set.
  _crewPileScan(commodityId, amount, npcMiningSource, allowMerge) {
    const recId = npcMiningSource && npcMiningSource.minerWorldRecordId;
    const fieldId = npcMiningSource && npcMiningSource.fieldId;
    const lane = this._npcPickupLane();
    let live = 0;
    let merged = 0;
    for (let i = 0; i < lane.length; i++) {
      const e = lane[i];
      if (!e || e.type !== 'pickup' || e.alive === false) continue;
      const d = e.data;
      const src = d && d.npcMiningSource;
      if (!src || src.minerWorldRecordId == null || src.podSplit === true) continue;
      live += 1;
      if (!allowMerge || merged > 0 || recId == null || fieldId == null) continue;
      if (src.minerWorldRecordId !== recId || src.fieldId !== fieldId) continue;
      if (d.commodityId !== commodityId || d.richLotSource) continue;
      d.amount = (finiteWholePickupAmount(d.amount) || 0) + amount;
      // Fresh ore on the heap renews the ordinary expiry clock where the rock set one.
      if (d.despawnAt != null) d.despawnAt = Math.max(d.despawnAt, this.state.simTime + PICKUP_TTL);
      merged = amount;
    }
    return { live, merged };
  },

  _spawnPickup(srcEnt, commodityId, amount, lotSource = null, opts = null) {
    if (!this.helpers || typeof this.helpers.spawnEntity !== 'function' || !(amount > 0)) return 0;
    if (opts?.npcMiningSource) {
      // A titled chip is a serialized persistent row; the working set stays bounded and the
      // overflow parks on the rock instead of minting a save row the barge can never reach.
      const scan = this._crewPileScan(commodityId, amount, opts.npcMiningSource, !lotSource);
      if (scan.merged > 0) return amount;
      if (scan.live >= NPC_MINING_SPILL_CAP) return 0;
    }
    const rng = this.state.rng;
    const tight = !!(opts && opts.tight);
    const ang = rng() * Math.PI * 2;
    // A depletion burst lands in a tight cluster inside the rock's own footprint so scooping the
    // corpse is one pass, not a chase; ordinary per-tick yields keep the wider scatter ring.
    const r = tight
      ? (srcEnt.radius || 6) * 0.45 + rng() * 2.5
      : (srcEnt.radius || 6) + 2 + rng() * 4;
    const speed = tight ? 2 + rng() * 3.5 : 8 + rng() * 10;
    const pickup = this.helpers.spawnEntity({
      type: 'pickup',
      pos: scatteredPosition(srcEnt.pos, Math.cos(ang) * r, Math.sin(ang) * r),
      vel: { x: Math.cos(ang) * speed, z: Math.sin(ang) * speed },
      radius: PICKUP_RADIUS, mass: 0.1,
      // Titled spills are taken only through the miner's own deliberate contact gate, never the
      // physics pickup vacuum that runs before cargo can state whether the hold accepted them.
      collides: !opts?.titledSpill,
      ...(opts?.npcMiningSource ? { flags: { persistent: true } } : {}),
      data: {
        kind: 'ore', commodityId, amount,
        ...(opts?.worldLoadSource ? { worldLoadSource: { ...opts.worldLoadSource } } : {}),
        // A split world-site payload spills durable site goods, not ordinary scrap: keep the
        // site provenance (objective/persistence bookkeeping) and never time it out in-sector.
        ...(!(srcEnt.data && srcEnt.data.worldSiteId) ? { despawnAt: this.state.simTime + PICKUP_TTL } : {}),
        ...(srcEnt.data && srcEnt.data.worldSiteId ? {
          worldSiteId: srcEnt.data.worldSiteId,
          worldSitePayloadId: srcEnt.data.worldSitePayloadId,
        } : {}),
        ...(opts?.npcMiningSource ? { npcMiningSource: { ...opts.npcMiningSource } } : {}),
        // Beamed-open titled freight keeps its owner: the spill is not free ore. Claimed so the
        // magnet leaves it for the pilot to choose, and titled in the same shape the law's
        // chip-theft door reads, so a witnessed scoop is still the owner's theft.
        ...(opts?.titledSpill ? {
          ownerId: opts.titledSpill.ownerId,
          claimedCargo: true,
          ...(opts.titledSpill.lawTitled ? {
            npcMiningSource: { minerWorldRecordId: String(opts.titledSpill.ownerId), podSplit: true },
          } : {}),
          ...(opts.titledSpill.ownerName != null ? { ownerName: opts.titledSpill.ownerName } : {}),
          ...(opts.titledSpill.cargoIdentity ? { cargoIdentity: { ...opts.titledSpill.cargoIdentity } } : {}),
          ...(opts.titledSpill.legality ? { legality: opts.titledSpill.legality } : {}),
        } : {}),
        ...(opts?.cutTicket ? { cutTicket: opts.cutTicket } : {}),
        ...(lotSource ? { richLotSource: lotSource } : {}),
        // fh2-u-ore-purity: separate from richLotSource so crew-pile merge and custody
        // checks keyed on richLotSource are untouched; cargo reads lotSource as a lot.
        ...(opts?.purityLot ? { lotSource: { ...opts.purityLot } } : {}),
      },
    });
    if (opts?.worldLoadSource && (this.state.entities.get(srcEnt.id) !== srcEnt
        || srcEnt.id !== opts.worldLoadSource.sourceId
        || srcEnt.occupantGeneration !== opts.worldLoadSource.sourceGeneration
        || srcEnt.data?.worldRecordId !== opts.worldLoadSource.recordId
        || !crackerRunLoadRecovery(srcEnt) || srcEnt.data.physicalCustodyOnly === true
        || srcEnt.alive === false)) {
      // Admission cannot pay an occupant that changed during a spawn callback.
      if (pickup && this.state.entities.get(pickup.id) === pickup) pickup.alive = false;
      return 0;
    }
    if (pickup && pickup.alive !== false) { inheritWinnowSplit(this.state, srcEnt, pickup); inheritCharonSupplySplit(this.state, srcEnt, pickup); }
    return pickup && pickup.alive !== false ? amount : 0;
  },

  _updatePickups(dt, state) {
    const releasedCargo = this._releasedCargo;
    this._releasedCargo = null;
    const player = state.entities.get(state.playerId);
    if (!player) return;
    // Fitted tractor modules publish magnetRange through derived (ships.getDerivedStats);
    // fall back to the legacy player.magnetRange knobs so labs/tests without fittings still work.
    // prospector_ore_magnet (Pilot Tree, Mining): loose ore drifts in from twice as far, with a
    // floor so a ship with no tractor fitted still feels it.
    const magnetBase = playerPickupMagnetRange(state, player);
    const magnet = pilotHas(state, 'prospector_ore_magnet')
      ? Math.max(magnetBase * 2, PILOT_ORE_MAGNET_FLOOR) : magnetBase;
    // Swarm Magnet drop (src/systems/swarmDrops.js): while its window is open every ordinary
    // pickup is inside the vacuum. Drops and repair cells keep the normal range.
    const dropMagnet = swarmDropMagnetRange(state);
    // Generous scoop so scrap doesn't require golf-putting the nose onto a gem.
    const collectRadius = (player.radius || 6) + PICKUP_COLLECT_PAD;
    const queryRadius = Math.max(magnet, dropMagnet, collectRadius) + PICKUP_RADIUS;
    const emptyPickupDomain = hasAuthoritativeEmptyPickupIndex(state);
    const pickups = emptyPickupDomain
      ? clearScratch(this._pickupScratch)
      : pickupsNearPlayer(state, player, queryRadius, this._pickupScratch, collectRadius, this._activeBeamLine);
    this._diag.pickupScans = 1;
    this._diag.pickupSpatialQueries = !emptyPickupDomain && pickups === this._pickupScratch ? 1 : 0;
    this._diag.pickupCandidates = pickups.length;
    this._diag.pickupsMagnetized = 0;
    this._diag.pickupsCollected = 0;
    const pvx = finite(player.vel && player.vel.x);
    const pvz = finite(player.vel && player.vel.z);
    for (const e of pickups) {
      if (!e.alive || (e.type !== 'pickup' && e.type !== 'payload')) continue;
      const pickupData = e.data || {};
      // A Switchyard freight car is a heavy rail body: rope it or rob its spilled pods, never vacuum it whole.
      if (pickupData.switchyardCarId) continue;
      if (pickupData.physicalCustodyOnly === true) continue;
      // Combat loot (the player's own kill burst) waits out its beat, then homes from ANY distance;
      // everything else keeps the ordinary magnet range.
      const combatLoot = e.type === 'pickup' && pickupData.combatLoot === true;
      const beatPending = combatLoot && state.simTime < finite(pickupData.homeAt);
      if (pickupData.anchored) continue;
      if (e.type === 'payload' && !payloadHasCollectibleContent(pickupData)) continue;
      // A towable body (47-A evidence spindle, rescue pods, the swing-lesson rock) is moved by the
      // tether, never vacuumed: it carries no salvage to collect, so the homing write only rammed a
      // 960 t spindle into the Kestrel at spawn and pinned it there, shoving the ship ~80 WU and
      // flinching the hull for seconds on every New Game. A follow-on pod that actually holds a
      // salvage pool is cargo: overlap collects it, and a live rope still blocks that below.
      if (pickupData.tetherPayload && !salvagePoolHasCargo(pickupData)) continue;
      // A facility-owned heist capsule is custody freight, not scrap: the magnet's velocity write
      // corrupts the fork's fresh-custody sample, and a collection would consume a mission load.
      if (pickupData.heistFacilityRole === 'cargo_capsule') continue;
      if (isMasslineLatchedPickup(state, player, e)) continue;
      const embargoUntil = Number(pickupData.pickupEmbargoUntil);
      if (Number.isFinite(embargoUntil) && state.simTime < embargoUntil) {
        // Jettison reaction mass must establish real separation before the generic magnet/direct
        // collector can reclaim it. `collides:false` on the authored spawn closes the parallel
        // physics-contact path during the same deterministic sim-time window.
        continue;
      }
      if (pickupAcceptanceRetryBlocks(
        pickupData,
        player.id,
        state.playerId,
        state.simTime,
        { state, pickup: e, collector: player },
      )) continue;
      // The embargo spawned this pod collides:false and no append ever re-runs — re-key the
      // collision buckets alongside the epoch bump or broadphase/splinter lanes ignore it.
      if (pickupData.jettisonedCargo && e.collides === false) {
        bumpCollidesFlipEpoch();
        e.collides = true;
        syncEntityCollisionIndexMembership(state.entityIndex, e);
      }
      if (e.type === 'pickup') {
        const beamCollection = this._collectPickupOnBeamLine(e, player);
        if (beamCollection) {
          if (beamCollection.accepted > 0 || beamCollection.legacyFullConsume) this._diag.pickupsCollected++;
          continue;
        }
      }
      const dx = player.pos.x - e.pos.x, dz = player.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz) || 1e-4;
      // Owned chips and marked salvage stay where the pilot can choose whether to scoop them.
      // Physical and beam collection still go through the normal custody and law checks.
      const claimed = pickupData.claimedCargo === true
        || (pickupData.npcMiningSource && typeof pickupData.npcMiningSource === 'object');
      const reach = dropMagnet > magnet && !pickupData.swarmDrop && !pickupData.swarmRepair ? dropMagnet : magnet;
      const magnetEligible = isSmallMagnetPickup(e);
      if (magnetEligible && !claimed && (combatLoot ? !beatPending : dist <= reach)) {
        // Homing vacuum: inherit player velocity, then accelerate relative approach.
        // An absolute speed cap used to make combat flybys miss (player ~combatSpeed, pickups
        // clamped below the ship's speed so they couldn't catch up). Cap relative approach only.
        const nx = dx / dist, nz = dz / dist;
        const rangeT = clamp01(dist / Math.max(1, reach));
        const approach = MAGNET_APPROACH_MIN + (MAGNET_APPROACH_MAX - MAGNET_APPROACH_MIN) * rangeT;
        // Closer scrap rushes in harder so final scoop doesn't feel floaty.
        const closeBoost = dist < collectRadius * 2.5 ? 1.4 : 1;
        const desiredVx = pvx + nx * approach * closeBoost;
        const desiredVz = pvz + nz * approach * closeBoost;
        const dvx = desiredVx - finite(e.vel && e.vel.x);
        const dvz = desiredVz - finite(e.vel && e.vel.z);
        const need = Math.hypot(dvx, dvz);
        const maxDv = MAGNET_ACCEL * dt * (closeBoost > 1 ? 1.8 : 1);
        if (!(e.vel)) e.vel = { x: 0, z: 0 };
        let appliedDvx, appliedDvz;
        if (need <= maxDv || need < 1e-6) {
          appliedDvx = desiredVx - e.vel.x;
          appliedDvz = desiredVz - e.vel.z;
          e.vel.x = desiredVx;
          e.vel.z = desiredVz;
        } else {
          const s = maxDv / need;
          appliedDvx = dvx * s;
          appliedDvz = dvz * s;
          e.vel.x = finite(e.vel.x) + appliedDvx;
          e.vel.z = finite(e.vel.z) + appliedDvz;
        }
        // Pickups/payloads are dynamic Rapier bodies: a bare entity.vel write only reaches the
        // solver through a teleport-class pose resync, so the vacuum "pulled" forever while
        // chips sat parked at spawn velocity (the A6 opening-slice starve-out). The authority
        // seam is the additive impulse — the same Δv = p/m contract fields.js uses for wells —
        // so the queued impulse is the applied Δv scaled by the solver's effective mass: the
        // combat runtime's physicsResponse.massScale (PINNED/UNMOORED) is part of that mass the
        // same way it is for bombs.js effectiveMass. The e.vel write above stays for the
        // compatibility backend and body-less test entities; the impulse is only queued for a
        // bound DYNAMIC spec — a spec'd-but-static body has no consumer for it.
        // Combat loot homes from any distance, but the physics owner only admits bodies near the player,
        // so a far pickup has no body for an impulse to act on and nothing else integrates it. Whether a
        // pickup HAS a live body is the owner's own answer: the port's applyImpulse returns false when it
        // holds no record for the entity (SG-02 telemetry is NOT a test for that: a production browser
        // publishes none). A body-less pickup is stepped directly (measured: 1500 and 3000 WU pickups
        // never moved before); once it comes inside the physics ring the owner builds its body from this
        // pose and takes over. A pickup that has a body takes the impulse ONLY (a direct step as well
        // would move it twice: the owner resyncs the stepped pose and integrates it again).
        let impulseMass = 0;
        if (e.physicsBody && typeof e.physicsBody === 'object' && isDynamicPhysicsBodyEntity(e)) {
          const specMass = finite(e.physicsBody.mass, 0);
          const entityMass = finite(e.mass, 0);
          const baseMass = specMass > 0 ? specMass : entityMass > 0 ? entityMass : 1;
          const scale = Number(state.combat && state.combat.entities
            && state.combat.entities[String(e.id)]
            && state.combat.entities[String(e.id)].physicsResponse
            && state.combat.entities[String(e.id)].physicsResponse.massScale) || 1;
          impulseMass = baseMass * Math.max(0.25, Math.min(8, scale));
        }
        let bodyless = false;
        if (combatLoot) {
          const port = this.helpers && this.helpers.combatPhysics;
          const accepted = impulseMass > 0 && port && typeof port.applyImpulse === 'function'
            && port.applyImpulse({
              entityId: e.id,
              impulse: { x: appliedDvx * impulseMass, z: appliedDvz * impulseMass },
              point: null,
              reason: 'loot_homing',
              tick: state.tick,
            }) === true;
          bodyless = !accepted;
        }
        if (bodyless) {
          e.pos.x += finite(e.vel.x) * dt;
          e.pos.z += finite(e.vel.z) * dt;
        } else if (!combatLoot && impulseMass > 0) {
          const impulse = this._magnetImpulse;
          impulse.x = appliedDvx * impulseMass;
          impulse.y = 0;
          impulse.z = appliedDvz * impulseMass;
          queuePhysicsImpulse(e, impulse);
        }
        this._diag.pickupsMagnetized++;
      }
      // direct collect on overlap (physics also emits pickup:collected on contact; idempotent via alive guard)
      const effectiveRadius = collectRadius + (e.radius || 0);
      if (dist <= effectiveRadius) {
        // A flyby must reach the freight in height too. Keep deliberate tow release
        // and the planar arrival of homing rewards independent of chase altitude.
        const physicalFreight = e.type === 'payload' || (!magnetEligible && !combatLoot
          && !isCreditChipPickup(pickupData) && (pickupData.commodityId || isCargoCanisterEntity(e)));
        if (physicalFreight && e !== releasedCargo
          && Math.hypot(dx, finite(player.pos.y) - finite(e.pos.y), dz) > effectiveRadius) continue;
        if (e.type === 'payload') {
          // Flying past or inspecting another pilot's cargo is never consent.
          // F can unload this tow on release even if no witness saw the latch.
          // The yard's outbound lot waits beside the berth: brushing it on the way in filled a new
          // pilot's whole hold with somebody else's freight before the first dock.
          if (e !== releasedCargo && (pickupData.yardTugLot === true || pickupData.ropeToTake === true
            || unclaimedCargoPodOwnerId(state, e, this.registry) != null)) continue;
          const collected = this._collectPayload(e, player);
          if (collected) this._diag.pickupsCollected++;
        } else {
          const acceptance = this._collectPickupViaEvent(e, player);
          if (acceptance.accepted > 0 || acceptance.legacyFullConsume) this._diag.pickupsCollected++;
        }
      }
    }
    state.miningRuntime = state.miningRuntime || {};
    state.miningRuntime.diagnostics = this._diag;
  },

  _collectPayload(payloadEntity, player) {
    if (!payloadEntity || !payloadEntity.alive || !player) return false;
    const data = payloadEntity.data || {};
    if (data.physicalCustodyOnly === true) return false;
    let collectedAny = false;
    if (data.salvagePool && typeof data.salvagePool === 'object' && Object.keys(data.salvagePool).length > 0) {
      // The drain writes through data.salvagePool itself each pass — the shared remainder
      // writer replaces a frozen pool object on data, so a reference captured before the
      // loop could go stale mid-manifest.
      // Occupancy at entry decides how disappearance reads mid-manifest: a pod
      // tracked in the map that vanishes (removed, or replaced) stops the loop;
      // a never-tracked body keeps the direct-call legacy path.
      const entitiesAtEntry = this.state && this.state.entities;
      const trackedAtEntry = !!(entitiesAtEntry && typeof entitiesAtEntry.has === 'function'
        && entitiesAtEntry.has(payloadEntity.id));
      for (const [commodityId, qty] of Object.entries(data.salvagePool)) {
        const requested = finiteWholePickupAmount(qty);
        if (requested <= 0) continue;
        // A replacement occupant of this id is a different pod: stop emitting the
        // vanished body's remaining manifest against the new body's number. The
        // same stop applies when the pod was removed from the map outright —
        // absence after tracked entry is a different body just as much as a
        // replacement occupant is.
        const entities = this.state && this.state.entities;
        const occupant = entities && typeof entities.get === 'function'
          ? entities.get(payloadEntity.id)
          : undefined;
        if (entities && typeof entities.get === 'function' && occupant !== payloadEntity
          && (trackedAtEntry || occupant !== undefined)) break;
        const eventPayload = {
          pickupId: payloadEntity.id,
          pickupGeneration: occupantGenerationOf(payloadEntity),
          collectorId: player.id,
          kind: 'cargo',
          amount: requested,
          commodityId,
          pos: combatEventPosition(payloadEntity.pos),
          ...(data.richLotSource ? { richLotSource: data.richLotSource } : {}),
          ...(data.worldSiteId ? {
            worldSiteId: data.worldSiteId,
            worldSitePayloadId: data.worldSitePayloadId,
          } : {}),
        };
        this.bus.emit('pickup:collected', eventPayload);
        const acceptance = resolvePickupAcceptance(eventPayload, requested);
        if (acceptance.accepted > 0) {
          collectedAny = true;
          if (commodityId === data.commodityId && !Object.isFrozen(data)
            && finiteWholePickupAmount(data.amount) === requested) {
            // The pool entry IS the pod's own quantity stamp — the jettisoned-cargo
            // contract stamps amount and salvagePool[commodityId] at the same figure.
            // Route the remainder through the shared writer so data.amount follows the
            // drain with every other mirror (custody, rich lot). A pool-only write
            // leaves amount stale, and the volatile-vent reader would then size a
            // split off units already delivered — a net unit mint. A frozen pod record
            // cannot take a remainder at all, so it keeps the direct pool write too.
            writePickupRemainder(data, acceptance.rejected);
          } else {
            // Manifest entries data.amount does not track — multi-commodity pools
            // carry no pod amount at all, and writePickupRemainder would mint one and
            // skip the drain — keep the direct pool write, replacing a frozen pool on
            // data under the remainder writer's own convention.
            const live = data.salvagePool;
            if (live && typeof live === 'object') {
              if (Object.isFrozen(live)) {
                const next = { ...live };
                if (acceptance.rejected > 0) next[commodityId] = acceptance.rejected;
                else delete next[commodityId];
                data.salvagePool = next;
              } else {
                live[commodityId] = acceptance.rejected;
                if (acceptance.rejected <= 0) delete live[commodityId];
              }
            }
          }
        }
        // A refused remainder stays on the pod under the same retry embargo the
        // single-body path stamps, instead of re-emitting every tick in range.
        if (acceptance.rejected > 0) {
          // A frozen pod record cannot take the stamp — the helper's ordinary
          // branch assigns onto data and throws in strict mode, aborting the
          // scoop. The orchard-protected path stamps through a WeakMap and
          // never touches the record, so it stays stampable while frozen.
          const orchardProtected = data.orchardId === 'anvil_storm_orchard'
            && data.orchardKind === 'pod';
          if (!Object.isFrozen(data) || orchardProtected) {
            const ownerRetryAt = Number(eventPayload.acceptanceRetryAt);
            setPickupAcceptanceRetry(
              data,
              player && player.id,
              Number.isFinite(ownerRetryAt)
                ? ownerRetryAt
                : (this.state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S,
              { state: this.state, pickup: payloadEntity, collector: player },
            );
          }
        }
      }
      const remainingPool = data.salvagePool && typeof data.salvagePool === 'object' ? data.salvagePool : {};
      if (Object.keys(remainingPool).length === 0) {
        payloadEntity.alive = false;
        clearPickupAcceptanceRetry(data);
      }
      this._syncWorldSiteRemainingPool(data);
    } else if (data.commodityId && data.amount > 0) {
      const acceptance = this._collectPickupViaEvent(payloadEntity, player);
      if (acceptance.accepted > 0 || acceptance.legacyFullConsume) collectedAny = true;
    }
    return collectedAny;
  },

  // A world-site payload pod's remaining contents are durable site state, not entity-local
  // scratch: every partial accept/split writes the depleted pool back to the durable record so
  // leave-and-return rematerializes only what was never taken.
  _syncWorldSiteRemainingPool(data) {
    const sites = this.state && this.state.sites;
    const record = sites && sites.worldById && data && sites.worldById[data.worldSiteId];
    const durable = record && record.payloads && data
      ? record.payloads[data.worldSitePayloadId]
      : null;
    if (!durable) return;
    const pool = data.salvagePool && typeof data.salvagePool === 'object' ? data.salvagePool : {};
    const remaining = {};
    for (const [commodityId, qty] of Object.entries(pool)) {
      const whole = Math.floor(Number(qty));
      if (commodityId && Number.isFinite(whole) && whole > 0) remaining[commodityId] = whole;
    }
    durable.remainingPool = remaining;
  },

  _onPickupCollected(p) {
    if (!p) return;
    if (p.pickupId != null) markDirty(this.state, p.pickupId, DIRTY.CARGO | DIRTY.MEMBERSHIP);
    if (p.collectorId != null) markDirty(this.state, p.collectorId, DIRTY.CARGO);
    if (p.collectorId !== this.state.playerId) return; // drones manage their own holds
    if (isCreditChipPickup(p) || isCreditChipPickup(this._pickupDataForEvent(p))) {
      this._collectCreditChip(p);
      return;
    }
    if (!p.commodityId) return;
    if (cargoHandlesPickups(this.state, this.bus)) return;
    const kind = p.kind || 'ore';
    if (kind === 'credits' || kind === CREDIT_CHIP_KIND || kind === 'module') return; // economy/ships own those
    const requested = finiteWholePickupAmount(p.amount);
    if (requested <= 0) {
      p.acceptedAmount = 0;
      p.rejectedAmount = 0;
      p.invalidAmount = true;
      return;
    }
    const pickupData = this._pickupDataForEvent ? this._pickupDataForEvent(p) : null;
    const accepted = this._directAddCargo(p.commodityId, requested,
      p.richLotSource || p.lotSource
        || (pickupData && (pickupData.richLotSource || pickupData.lotSource)) || null);
    p.acceptedAmount = accepted;
    p.rejectedAmount = Math.max(0, requested - accepted);
    if (p.rejectedAmount > 0) {
      p.acceptanceRetryAt = (this.state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
    }
  },

  // ---- wreck salvage --------------------------------------------------------
  // Combat kills leave a SALVAGE WRECK (the glowing debris mass) with a beam-drain pool.
  // Pocket scrap also spawns as magnetized pickups via loot:drop / lootShards — those fly in.
  // The wreck itself stays put; hold mining beam on it to strip the remaining salvagePool.
  _onShipDestroyed(p) {
    if (!p) return;
    if ((p.type !== 'ship' && p.victimClass !== 'ship') || p.shattered || p.swarmBreak?.chunks.length) return;
    const pos = p.pos || { x: 0, z: 0 };
    const aftermathOwner = this.registry?.get?.('aftermathWrecks');
    const aftermathPlan = aftermathOwner?.immediateWreckPlan?.(p);
    // Spend both notes during the synchronous kill. A fresh slam wins.
    const killTick = this.state.tick;
    const slamNote = consumePendingSlamIfFresh(this.state, p.id, killTick);
    const blow = consumeLethalBlow(this.state, p.id, killTick);
    const victim = this.state.entities?.get(p.id);
    const ownMass = (victim && ownMassOf(this.state, victim)) ?? p.mass;
    if (aftermathPlan?.deferred === true) {
      if (blow && !slamNote && !p.swarmBreak && !victim?.data?.boss && !victim?.data?.cargoManifest) {
        const note = overkillNoteForKill({ victim, blow, mass: ownMass });
        if (noteParts(note)) aftermathOwner?.deferFracture?.(aftermathPlan.markerId, victim, note);
      }
      return null;
    }
    const line = heldBreakupBody(this.state, p.id) ? this.registry?.get?.('tetherGameplay') : null;
    const rackOwner = victim?.data?.cargoManifest ? this.registry?.get?.('lootShards') : null;
    // Reuse the live marker's wreck on a duplicate notification.
    if (aftermathPlan && aftermathPlan.entityId != null) {
      const wreck = this.state.entities?.get(aftermathPlan.entityId) || null;
      line?.carryWreckSocket?.(victim, wreck);
      rackOwner?.settleBrokenRack?.(p, victim, wreck);
      return wreck;
    }

    const big = slamNote || (blow && overkillNoteForKill({ victim: victim || {
      id: p.id, type: 'ship', pos: p.pos, vel: p.vel, angVel: p.angVel, mass: p.mass, radius: 7,
    }, blow, mass: ownMass }));
    const note = noteParts(big) ? big : null;

    // A refused capital group leaves one wreck and cannot retry as a seam or plates.
    if (!p.swarmBreak && note && this.helpers && typeof this.helpers.spawnEntity === 'function') {
      const salvagePool = aftermathPlan?.spec?.data?.salvagePool || this._lootToPool();
      const fractured = spawnFracturePieces(this, note, {
        carrySocket: !!line,
        runCohort: victim?.data?.runCohort, runWave: victim?.data?.runWave,
        markerId: aftermathPlan && aftermathPlan.markerId,
        // Both fragments inherit the hull's appearance. Only the spine owns the marker.
        victimVisual: victimVisualFor(victim && victim.data, victim?.team),
        victimRadius: victim && Number.isFinite(victim.radius) ? victim.radius : null,
        salvagePool,
        bindAftermath: aftermathPlan && typeof aftermathOwner?.bindImmediateWreck === 'function'
          ? (entity) => aftermathOwner.bindImmediateWreck(aftermathPlan.markerId, entity)
          : null,
      });
      if (fractured?.pieces?.length) {
        const { pieces } = fractured;
        const main = pieces[pieces.length - 1], seam = pieces.length > 1 ? pieces[0] : null;
        line?.carryWreckSocket?.(victim, main, seam);
        rackOwner?.settleBrokenRack?.(p, victim, main, seam);
        // Goods never expire.
        if (seam?.data.salvageLots?.length) seam.ttl = Infinity;
        announceWreckSettled(this.bus, settleFacts(this.state, p), pieces);
        return pieces;
      }
    }

    const vx = Number(victim?.vel?.x ?? p?.vel?.x) || 0;
    const vz = Number(victim?.vel?.z ?? p?.vel?.z) || 0;
    const vy = finite(victim?.vel?.y, finite(p.vel?.y));
    const birthY = Number.isFinite(pos.y) ? pos.y : finite(victim?.pos?.y);
    const victimAngVel = Number(victim?.angVel ?? p?.angVel);
    const angVel = Number.isFinite(victimAngVel) && (p.swarmBreak || note || line || Math.abs(victimAngVel) > 0.05)
      ? victimAngVel
      : (((p.id || 1) * 9301 + 49297) % 233280 / 233280 - 0.5) * 1.5;
    const rot = Number(victim?.rot ?? p?.rot) || 0;
    const pitch = Number(victim?.pitch ?? p?.pitch) || 0;
    const bank = Number(victim?.bank ?? p?.bank) || 0;
    const rawMass = Number(ownMass);
    const mass = Number.isFinite(rawMass) && rawMass > 0 ? rawMass : 24;

    const spec = aftermathPlan && aftermathPlan.spec || {
      type: 'wreck',
      pos: combatEventPosition(pos, birthY),
      vel: vy ? { x: vx, y: vy, z: vz } : { x: vx, z: vz },
      angVel,
      rot,
      pitch,
      bank,
      radius: 7,
      mass,
      hull: 1,
      hullMax: 1,
      // Keep normalization from replacing the original mass with wreck density.
      physicsBody: { shape: 'capsule', mass },
      data: {
        parentType: 'ship',
        kind: 'wreck',
        proportions: WRECK_COLLIDER_PROPORTIONS,
        label: 'Salvage Wreck',
        scanLabel: 'Salvage Wreck',
        name: 'Salvage Wreck',
        loot: [],
        salvagePool: this._lootToPool(),
        salvageTimeLeft: SALVAGE_TIME_DEFAULT,
      },
    };
    const wreck = this.helpers.spawnEntity(spec);
    if (wreck && p.swarmBreak) inheritFractureCredit(this.state, victim, [wreck]);
    line?.carryWreckSocket?.(victim, wreck);
    if (wreck && aftermathPlan && aftermathOwner && typeof aftermathOwner.bindImmediateWreck === 'function') {
      aftermathOwner.bindImmediateWreck(aftermathPlan.markerId, wreck);
    }
    rackOwner?.settleBrokenRack?.(p, victim, wreck);
    // Only an ordinary, unroped pilot kill can shed extra plates.
    if (!p.swarmBreak && !note && !line && wreck && this.state && this.state.playerId != null && p.killerId === this.state.playerId) {
      spawnKillPlates(this, {
        victimId: p.id,
        pos: combatEventPosition(pos, birthY),
        vel: vy ? { x: vx, y: vy, z: vz } : { x: vx, z: vz },
        angVel,
        mass,
        radius: Number(victim?.radius) || 7,
        tick: killTick,
        markerId: aftermathPlan && aftermathPlan.markerId,
      }, {
        count: hullClassForMass(mass) === 'heavy' ? 2 : 1,
        remainder: wreck,
        victimVisual: victimVisualFor(victim && victim.data, victim?.team),
      });
    }
    if (wreck) announceWreckSettled(this.bus, settleFacts(this.state, p), [wreck]);
    return wreck;
  },

  // Default salvage contents for a destroyed ship (scrap + a chance of electronics).
  _lootToPool() {
    const rng = this.state.rng;
    const pool = { cmdty_scrap_metal: 2 + Math.floor(rng() * 3) };
    if (rng() < 0.5) pool.cmdty_salvage_electronics = 1;
    return pool;
  },

  // F12: held on a jettisoned cargo pod, the same starter beam accumulates split progress against
  // the pod's hull rating; reaching it spills the pod's commodity as loose pickup bodies and
  // consumes the pod exactly once. No ammo, no heat lock — the gauge law is unchanged.
  _runCargoPodBeam(player, pod, beam, dt, state) {
    if (!this._beaming || this._lockTargetId !== pod.id || this._activeVerb !== 'split') {
      this._setLockTargetId(pod.id);
      this._activeVerb = 'split';
      this.bus.emit('mining:start', {
        minerId: player.id,
        targetId: pod.id,
        verb: 'split',
        position: { x: pod.pos.x, z: pod.pos.z }
      });
    }
    this._beaming = true;

    this._activeBeamLine = beamLineFor(player, pod);
    if (this._activeBeamLine) this._activeBeamLine.verb = 'split';

    const dps = (beam.dps || 18) * (beam.directToCargo ? 1.08 : 1);
    const data = pod.data || (pod.data = {});
    const work = Math.max(1, pod.hullMax || pod.hull || 100);
    const prev = Number.isFinite(data.beamSplitProgress) ? data.beamSplitProgress : 0;
    data.beamSplitProgress = prev + dps * dt;
    if (data.beamSplitProgress >= work) this._splitCargoPod(player, pod);
  },

  _splitCargoPod(player, pod) {
    if (!pod || !pod.alive) return;
    const data = pod.data || {};
    const spills = [];
    const pool = data.salvagePool && typeof data.salvagePool === 'object' ? data.salvagePool : null;
    if (pool) {
      for (const [commodityId, qty] of Object.entries(pool)) {
        const whole = Math.floor(Number(qty));
        if (commodityId && whole > 0) spills.push([commodityId, whole]);
      }
    }
    if (!spills.length && typeof data.commodityId === 'string' && data.commodityId) {
      const whole = Math.floor(Number(data.amount));
      if (whole > 0) spills.push([data.commodityId, whole]);
    }
    // Titled cargo stays titled when the beam opens its pod (own jettison and already-adjudicated
    // lots return null here, so ordinary pod splitting stays untitled loose ore).
    const spillOwnerId = unclaimedCargoPodOwnerId(this.state, pod, this.registry);
    const titledSpill = spillOwnerId == null ? null : {
      ownerId: spillOwnerId,
      ownerName: typeof data.ownerName === 'string' ? data.ownerName : null,
      cargoIdentity: data.cargoIdentity && typeof data.cargoIdentity === 'object'
        ? { ...data.cargoIdentity } : null,
      legality: typeof data.legality === 'string' ? data.legality : null,
    };
    // Consume the pod before spawning so no observer can see the split source alive twice.
    pod.alive = false;
    data.salvagePool = {};
    writePickupRemainder(data, 0);
    // Site bookkeeping: the pool moved onto the spilled pickups; the durable record reads
    // empty until the payload capture folds live spills back into remainingPool.
    this._syncWorldSiteRemainingPool(data);
    const retained = {};
    let lawTitleStamped = false;
    for (const [commodityId, qty] of spills) {
      let remaining = qty;
      const bodies = Math.min(3, remaining);
      for (let i = 0; i < bodies; i++) {
        const share = i === bodies - 1 ? remaining : Math.ceil(remaining / (bodies - i));
        if (!(share > 0)) continue;
        const spillOpts = titledSpill
          ? { ...titledSpill, lawTitled: !lawTitleStamped } : null;
        const released = this._spawnPickup(pod, commodityId, share, null,
          { tight: true, ...(spillOpts ? { titledSpill: spillOpts } : {}) });
        if (released > 0) lawTitleStamped = true;
        remaining -= released;
        if (released < share) break;
      }
      if (remaining > 0) retained[commodityId] = remaining;
      if (remaining < qty) this.bus.emit('mining:podSplit', {
        minerId: player ? player.id : null,
        podId: pod.id,
        commodityId,
        qty: qty - remaining,
        position: { x: pod.pos.x, z: pod.pos.z },
      });
    }
    // Admission can refuse a pickup. Keep only that unspawned balance in the source body;
    // already emitted freight remains loose, so retry never repeats a successful spill.
    data.salvagePool = retained;
    const remainingU = Object.values(retained).reduce((sum, qty) => sum + qty, 0);
    writePickupRemainder(data, remainingU);
    if (remainingU > 0) {
      pod.alive = true;
      data.beamSplitProgress = 0;
    }
    this._syncWorldSiteRemainingPool(data);
    this._stopBeam();
  },

  _drainWreck(player, wreck, dps, dt) {
    if (wreck?.data?.physicalCustodyOnly === true) return 0;
    if (isCeresWorkfleetHardware(wreck)) return 0;
    const recovery = crackerRunLoadRecovery(wreck);
    if (recovery) return this._recoverRingLoad(player, wreck, recovery, dps, dt);
    const d = wreck.data || (wreck.data = {});
    const sourceKey = typeof d.salvageSourceKey === 'string' ? d.salvageSourceKey : null;
    const salvageApi = sourceKey && this.helpers && this.helpers.salvage;
    const source = salvageApi && typeof salvageApi.source === 'function' ? salvageApi.source(sourceKey) : null;
    // An authored source is a mirrored physical wreck, never an independent loot pool. Refresh
    // from salvage's ledger before calculating the beam release so a cutter/player race cannot
    // create value from a stale entity copy.
    if (sourceKey) {
      if (!source || source.extracted || source.remainingQty <= 0) {
        d.salvagePool = {};
        d._salvaged = true;
        wreck.alive = false;
        if (source && (source.extracted || !(source.remainingQty > 0))) {
          this._beamSpentThisHold = true;
          this._noteBeamRefusal('worked-out');
        }
        this._stopBeam();
        return;
      }
      d.salvagePool = { ...source.remainingPool };
    }
    let pool = d.salvagePool || (d.salvagePool = {});
    // FND-LIFE-65: an ordinary authored derelict point's remainder is durable campaign
    // stock owned by salvage — remember the pre-drain total so the write-through below
    // fires only when units actually moved (source-backed wrecks keep their own ledger).
    const authoredPointId = !sourceKey && d.persistenceOwner === 'salvage'
      && typeof d.salvagePointId === 'string' && d.salvagePointId ? d.salvagePointId : null;
    const authoredBeforeTotal = authoredPointId
      ? Object.values(pool).reduce((sum, qty) => sum + (Number(qty) > 0 ? Math.floor(Number(qty)) : 0), 0)
      : 0;
    if (d.salvageTimeLeft == null) d.salvageTimeLeft = SALVAGE_TIME_DEFAULT;
    if (d._total == null) d._total = Object.values(pool).reduce((a, b) => a + b, 0);
    if (d._carry == null) d._carry = 0;

    // drain proportionally over the salvage time, scaled by beam dps relative to the mk1 baseline
    const frac = (dt * Math.max(1, dps) / 18) / Math.max(0.001, SALVAGE_TIME_DEFAULT);
    d._carry += (d._total || 0) * frac;
    d.salvageTimeLeft = Math.max(0, d.salvageTimeLeft - dt);

    let remaining = Object.values(pool).reduce((a, b) => a + b, 0);
    let release = Math.floor(d._carry);
    if (d.salvageTimeLeft <= 0) release = remaining; // flush the rest at the end
    if (release > remaining) release = remaining;

    let got = {};
    const admitted = {};
    let n = release;
    if (sourceKey) {
      const requested = {};
      for (const id of Object.keys(pool).sort((a, b) => a.localeCompare(b))) {
        if (n <= 0) break;
        const take = Math.min(pool[id], n);
        if (take > 0) { requested[id] = take; n -= take; }
      }
      const drained = salvageApi && typeof salvageApi.drainSource === 'function'
        ? salvageApi.drainSource({
          sourceKey, minerId: player && player.id, requested,
          admit: (id, qty) => {
            admitted[id] = this._spawnPickup(wreck, id, qty);
            return admitted[id];
          },
        })
        : null;
      got = drained && drained.ok && drained.taken ? drained.taken : {};
      const takenTotal = Object.values(got).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
      d._carry = Math.max(0, d._carry - takenTotal);
      pool = drained && drained.source && drained.source.remainingPool
        ? { ...drained.source.remainingPool }
        : {};
      d.salvagePool = pool;
      remaining = drained && drained.source && Number.isFinite(drained.source.remainingQty)
        ? drained.source.remainingQty
        : 0;
    } else {
      for (const id in pool) {
        if (n <= 0) break;
        const take = Math.min(pool[id], n);
        if (take > 0) { pool[id] -= take; got[id] = (got[id] || 0) + take; n -= take; d._carry -= take; }
      }
      remaining = Object.values(pool).reduce((a, b) => a + b, 0);
    }
    for (const id in got) {
      const take = got[id];
      const spawned = admitted[id] ?? (d.salvageLots?.length
        ? releaseRackLots(d.salvageLots, id, take, (qty, source) => this._spawnPickup(wreck, id, qty, source))
        : this._spawnPickup(wreck, id, take));
      if (spawned > 0) {
        this.bus.emit('mining:yield', { commodityId: id, qty: spawned, pos: combatEventPosition(wreck.pos), minerId: player ? player.id : null });
      }
      if (spawned < take) {
        pool[id] = (pool[id] || 0) + (take - spawned);
        if (sourceKey && remaining <= 0) d.salvageSourceKey = null;
      }
    }
    if (authoredPointId) {
      const authoredAfterTotal = Object.values(pool)
        .reduce((sum, qty) => sum + (Number(qty) > 0 ? Math.floor(Number(qty)) : 0), 0);
      if (authoredAfterTotal !== authoredBeforeTotal) {
        const authoredApi = this.helpers && this.helpers.salvage;
        if (authoredApi && typeof authoredApi.noteAuthoredRemaining === 'function') {
          authoredApi.noteAuthoredRemaining({
            sectorId: d.homeSectorId || d.sectorId || (this.state.world && this.state.world.currentSectorId),
            salvagePointId: authoredPointId,
            remainingPool: pool,
          });
        }
      }
    }
    // The beam bypasses the salvage claim protocol (player drains via drainSource or the
    // direct pool, never _claimSource), so a staked wreck defends itself here: the flag
    // is the claim, and stripping another crew's stake is theft, prosecuted or not.
    this._protestClaimJump(player, wreck, got);
    // INF-U18 v2: the second honest approach — a biting beam cracks a sealed
    // cache in unscanned generic debris. Same deterministic roll as the scan
    // path, so scanning first and beaming first never double-pay.
    this._crackDebrisCache(wreck, got, sourceKey);

    remaining = Object.values(pool).reduce((a, b) => a + b, 0);
    if (remaining > 0) {
      wreck.alive = true;
      d.salvageTimeLeft = Math.max(dt, d.salvageTimeLeft);
    } else {
      this.bus.emit('salvage:completed', {
        wreckId: wreck.id,
        markerId: d.markerId || d.provenance && d.provenance.markerId || null,
        source: 'player_beam',
        loot: got,
        // Presentation needs the last pose: the mesh is removed the same tick alive flips, so the
        // collapse burst below masks the disappearance instead of a pop while the player watches.
        pos: combatEventPosition(wreck.pos),
        radius: Number.isFinite(wreck.radius) ? wreck.radius : 8,
      });
      // Mark recovered so the intervention loop reports recovered=true (it reads e.data._salvaged).
      // _drainWreck only runs while the player's salvage beam is on the wreck, so reaching completion
      // here means the player did recover cargo (vs an untouched wreck despawning).
      d._salvaged = true;
      wreck.alive = false;
      if (remaining <= 0) {
        this._beamSpentThisHold = true;
        this._noteBeamRefusal('worked-out');
      }
      this._stopBeam();
    }
  },

  _recoverRingLoad(player, wreck, recovery, dps, dt) {
    const state = this.state, d = wreck.data, life = wreck.occupantGeneration;
    const recordId = stableRecordId(state.meta?.seed || 1, d.homeSectorId, 'wreck', d.identityKey);
    const record = state.world.records?.byId?.[recordId];
    if (state.entities.get(wreck.id) !== wreck || !wreck.alive || d._salvaged
        || !Number.isSafeInteger(life) || life <= 0 || d.worldRecordId !== recordId
        || d.salvagePool?.[recovery.commodityId] !== recovery.amount
        || (record && (record.recordId !== recordId || record.identityKey !== d.identityKey
          || record.alive === false || record.outcome === 'destroyed' || record.outcome === 'defeated'))
        || this._recoveringRingLoad === wreck) return 0;
    // Reuse the existing wreck beam work. Nothing leaves the loaded mesh or its
    // 24t native body until the final cut admits the entire ordinary pickup.
    if (d.salvageTimeLeft == null) d.salvageTimeLeft = SALVAGE_TIME_DEFAULT;
    if (d._total == null) d._total = recovery.amount;
    if (d._carry == null) d._carry = 0;
    d._carry += d._total * (dt * Math.max(1, dps) / 18) / SALVAGE_TIME_DEFAULT;
    d.salvageTimeLeft = Math.max(0, d.salvageTimeLeft - dt);
    if (d.salvageTimeLeft > 0 && d._carry < recovery.amount) return 0;
    this._recoveringRingLoad = wreck;
    try {
      const spawned = this._spawnPickup(wreck, recovery.commodityId, recovery.amount, null, {
        worldLoadSource: { recordId, sourceId: wreck.id, sourceGeneration: life }, tight: true,
      });
      if (spawned !== recovery.amount) return 0;
      d.salvagePool = {};
      d._salvaged = true;
      wreck.alive = false;
      const loot = { [recovery.commodityId]: spawned };
      this.bus.emit('salvage:completed', { wreckId: wreck.id, source: 'player_beam', sourceGeneration: life, worldRecordId: recordId,
        markerId: null, loot, pos: combatEventPosition(wreck.pos), radius: wreck.radius });
      this._protestClaimJump(player, wreck, loot);
      this.bus.emit('mining:yield', { commodityId: recovery.commodityId, qty: spawned,
        pos: combatEventPosition(wreck.pos), minerId: player?.id ?? null });
      this._beamSpentThisHold = true;
      this._noteBeamRefusal('worked-out');
      this._stopBeam();
      return spawned;
    } finally { this._recoveringRingLoad = null; }
  },

  // INF-U18 v2+v3: crack the sealed cache once, on the first biting drain.
  // Authored mirrors stay exact (their ledger owns every unit) and loss-linked
  // hulls keep their story-or-cache separation — caches are the generic game.
  _crackDebrisCache(wreck, got, sourceKey) {
    const state = this.state;
    const d = (wreck && wreck.data) || {};
    if (!wreck || wreck.type !== 'wreck' || d.debrisCache != null) return null;
    if (sourceKey) return null;
    if (d.provenance && d.provenance.lossId) return null;
    const total = Object.values(got || {}).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
    if (!(total > 0)) return null;
    const seed = (state && state.meta && state.meta.seed) || 1;
    const cache = debrisCacheFor(wreck, seed);
    if (!cache) {
      d.debrisCache = 'empty';
      return null;
    }
    d.debrisCache = 'claimed';
    const now = (state && state.simTime) || 0;
    spawnDebrisCachePods(this.bus, wreck, cache, now);
    this.bus.emit('toast', {
      text: 'The beam cracked a sealed cache in the debris.',
      kind: 'good', ttl: 4,
    });
    this.bus.emit('scan:debrisCache', {
      entityId: wreck.id,
      wreckId: wreck.id,
      via: 'beam',
      kind: cache.kind,
      cold: cache.cold,
      lots: cache.lots.map((lot) => ({ ...lot })),
      at: now,
    });
    return cache;
  },

  // Another crew's stake, stripped by the player's beam: the crew protests, the theft
  // is reported through the real law owner entry (law alone decides jurisdiction and
  // witnesses; heat alone consumes an accepted receipt), and a jumped-claim receipt
  // goes out for ledger/memory readers. One protest per cooldown window per wreck.
  _protestClaimJump(player, wreck, got) {
    const state = this.state;
    const d = (wreck && wreck.data) || {};
    const claimantId = typeof d.salvorClaimedBy === 'string' && d.salvorClaimedBy ? d.salvorClaimedBy : null;
    if (!claimantId || claimantId === 'player' || claimantId.startsWith('player:')) return null;
    const total = Object.values(got || {}).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
    if (!(total > 0)) return null;
    const now = Number(state.simTime) || 0;
    const last = Number(d.claimJumpProtestAt);
    if (Number.isFinite(last) && now - last < CLAIM_JUMP_PROTEST_COOLDOWN_S) return null;
    d.claimJumpProtestAt = now;
    const visits = (d.claimJumpVisits | 0) + 1;
    d.claimJumpVisits = visits;
    // The wronged crew: their hull is the witness when it is still on site. A mission-spawned
    // claim crew carries its claim on `salvorClaimId` instead of a world record — the protest
    // resolves either stamp, so the bark names the hull that filed it.
    let victimEntityId = null;
    let crewName = 'Salvor crew';
    const index = state.entityIndex;
    const wrCarrier = entityIndexFresh(state) && index.byWorldRecordIdCount?.get(claimantId) === 1
      ? index.byWorldRecordId?.get(claimantId) : null;
    if (wrCarrier && wrCarrier.alive !== false && state.entities.get(wrCarrier.id) === wrCarrier
        && wrCarrier.data?.worldRecordId === claimantId) {
      victimEntityId = wrCarrier.id;
      crewName = wrCarrier.data.callsign || wrCarrier.data.shipName || wrCarrier.data.name || crewName;
    } else {
      const list = queryLane(state, 'shipLike', _miningClaimantScratch);
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e && e.alive !== false && e.data
          && (e.data.worldRecordId === claimantId || e.data.salvorClaimId === claimantId)) {
          victimEntityId = e.id;
          crewName = e.data.callsign || e.data.shipName || e.data.name || crewName;
          break;
        }
      }
      _miningClaimantScratch.length = 0;
    }
    const reportId = `claimjump:${wreck.id}:${claimantId}`;
    let receipt = null;
    const law = this.registry && this.registry.get && this.registry.get('lawSecurity');
    if (law && typeof law.reportIncident === 'function') {
      try {
        receipt = law.reportIncident({
          reportId,
          kind: 'payload_theft',
          offenderStableId: 'player',
          offenderEntityId: player ? player.id : null,
          payloadStableId: `salvage-claim:${wreck.id}`,
          pos: { x: wreck.pos.x, z: wreck.pos.z },
          causalTick: state.tick | 0,
          victim: { kind: 'entity', id: victimEntityId != null ? victimEntityId : claimantId, label: crewName },
          victimEntityId,
        });
      } catch {
        receipt = null;
      }
    }
    const accepted = !!(receipt && receipt.accepted === true);
    const opener = visits > 1 ? 'You again?! ' : '';
    const text = accepted
      ? `${crewName}: ${opener}That's our wreck, hauler — law's been called.`
      : `${crewName}: ${opener}That's our wreck, hauler — back off the claim.`;
    this.bus.emit('toast', { text, kind: 'salvageClaim', ttl: 4 });
    const jumped = {
      wreckId: wreck.id,
      claimantId,
      victimEntityId,
      crewName,
      offenderId: player ? player.id : null,
      took: { ...got },
      reportId,
      accepted,
      sectorId: state.world && state.world.currentSectorId ? state.world.currentSectorId : null,
      visits,
      t: now,
    };
    this.bus.emit('salvage:claimJumped', jumped);
    return jumped;
  },

  _onLootDrop(p) {
    if (!p) return;
    const pos = p.pos || { x: 0, z: 0 };
    const stub = { pos: combatEventPosition(pos), radius: 4 };
    const inheritX = (Number.isFinite(p.vel && p.vel.x) ? p.vel.x : 0) * KILL_BURST_VEL_INHERIT;
    const inheritY = (Number.isFinite(p.vel?.y) ? p.vel.y : 0) * KILL_BURST_VEL_INHERIT;
    const inheritZ = (Number.isFinite(p.vel && p.vel.z) ? p.vel.z : 0) * KILL_BURST_VEL_INHERIT;
    const burst = p.source === 'kill_burst' || (Array.isArray(p.items) && p.items.some(isCreditChipPickup));
    // Old physical kill bursts and scored-run chips keep their original homing and settlement.
    const combatLoot = p.source === 'kill_burst';
    for (const it of (p.items || [])) {
      if (!it) continue;
      if (isCreditChipPickup(it)) {
        const credits = finiteWholePickupAmount(it.credits != null ? it.credits : it.amount);
        if (credits <= 0) continue;
        this._spawnLootBurstPickup(stub, {
          combatLoot,
          kind: CREDIT_CHIP_KIND,
          amount: credits,
          credits,
          grantReason: typeof it.grantReason === 'string' ? it.grantReason : null,
          entitlementId: it.entitlementId ?? null,
          // The chip carries which wallet it belongs to (PQ-133 CRU-015). A Survival chip settles
          // into state.run.credits; everything else keeps the ordinary campaign route.
          wallet: typeof it.wallet === 'string' ? it.wallet : null,
          inheritX, inheritY,
          inheritZ,
        });
        continue;
      }
      if (isSalvageRightsItem(it)) {
        const rights = finiteWholePickupAmount(it.salvageRights != null ? it.salvageRights : it.amount);
        if (rights <= 0) continue;
        this._spawnLootBurstPickup(stub, {
          combatLoot,
          kind: SALVAGE_RIGHTS_KIND,
          amount: rights,
          grantReason: typeof it.grantReason === 'string' ? it.grantReason : null,
          inheritX, inheritY,
          inheritZ,
        });
        continue;
      }
      if (!it.commodityId) continue;
      if (burst) {
        this._spawnLootBurstPickup(stub, {
          combatLoot,
          kind: 'ore',
          commodityId: it.commodityId,
          amount: it.qty || 1,
          inheritX, inheritY,
          inheritZ,
        });
      } else {
        this._spawnPickup(stub, it.commodityId, it.qty || 1);
      }
    }
  },

  _spawnLootBurstPickup(srcEnt, opts) {
    if (!this.helpers || typeof this.helpers.spawnEntity !== 'function') return 0;
    const amount = finiteWholePickupAmount(opts && opts.amount);
    if (amount <= 0) return 0;
    const rng = this.state.rng;
    const ang = rng() * Math.PI * 2;
    const r = (srcEnt.radius || 6) + 2 + rng() * 4;
    const eject = KILL_BURST_EJECT_SPEED_MIN
      + rng() * (KILL_BURST_EJECT_SPEED_MAX - KILL_BURST_EJECT_SPEED_MIN);
    const inheritX = Number.isFinite(opts.inheritX) ? opts.inheritX : 0;
    const inheritZ = Number.isFinite(opts.inheritZ) ? opts.inheritZ : 0;
    const data = {
      kind: opts.kind || 'ore',
      amount,
      despawnAt: this.state.simTime + PICKUP_TTL,
    };
    if (opts.commodityId) data.commodityId = opts.commodityId;
    if (opts.combatLoot === true) {
      data.combatLoot = true;
      data.homeAt = this.state.simTime + LOOT_HOMING_BEAT_S;
    }
    if (opts.kind === CREDIT_CHIP_KIND || opts.kind === 'credits') {
      data.credits = amount;
      if (opts.grantReason) data.grantReason = opts.grantReason;
      if (opts.wallet) data.wallet = opts.wallet;
      if (opts.entitlementId != null) data.entitlementId = opts.entitlementId;
    }
    if (opts.kind === SALVAGE_RIGHTS_KIND) {
      // stuntGrammar settles the right on pickup:collected; the flag marks a consumed chit.
      data.salvageRights = amount;
      if (opts.grantReason) data.grantReason = opts.grantReason;
    }
    this.helpers.spawnEntity({
      type: 'pickup',
      pos: scatteredPosition(srcEnt.pos, Math.cos(ang) * r, Math.sin(ang) * r),
      vel: {
        x: inheritX + Math.cos(ang) * eject,
        ...(opts.inheritY ? { y: opts.inheritY } : {}),
        z: inheritZ + Math.sin(ang) * eject,
      },
      radius: PICKUP_RADIUS, mass: 0.1, collides: true,
      data,
    });
    return amount;
  },

  _pickupEntityForEvent(p) {
    if (!p || p.pickupId == null) return null;
    const entity = this.state && this.state.entities && this.state.entities.get
      ? this.state.entities.get(p.pickupId)
      : null;
    // A stamped receipt names one life of the id. If a replacement occupant
    // holds the number now, the receipt's provenance is not theirs to lend.
    // Unstamped receipts (physics contact, legacy emitters) keep the id read.
    if (entity && p.pickupGeneration != null
      && occupantGenerationOf(entity) !== p.pickupGeneration) return null;
    return entity;
  },

  _pickupDataForEvent(p) {
    const entity = this._pickupEntityForEvent(p);
    return entity && entity.data || null;
  },

  _collectCreditChip(p) {
    const pickup = this._pickupEntityForEvent(p);
    const pickupData = (pickup && pickup.data) || {};
    const requested = finiteWholePickupAmount(
      p.amount != null ? p.amount : (p.credits != null ? p.credits : pickupData.amount),
    );
    if (requested <= 0) {
      p.acceptedAmount = 0;
      p.rejectedAmount = 0;
      p.invalidAmount = true;
      return 0;
    }
    // The life this receipt names: the resolved body's own generation, else the
    // stamp the producer rode on the payload. An anonymous fallback reason keyed
    // on the bare number would collide with the next chip that recycles the id.
    const life = pickup ? occupantGenerationOf(pickup)
      : (p.pickupGeneration != null ? p.pickupGeneration : null);
    const reason = (typeof p.grantReason === 'string' && p.grantReason)
      || (typeof pickupData.grantReason === 'string' && pickupData.grantReason)
      || `kill:credit_chip:${p.pickupId != null ? p.pickupId : 'anon'}${life != null ? `:${life}` : ''}`;
    // Once-only settle. A same-tick duplicate still sees the live body's creditGranted flag,
    // but the body flag cannot outlive the body: after the consumed chip is swept, a repeated
    // receipt would resolve no entity at all and pay a second time. The session ledger closes
    // that hole — by grant reason always, and by body id for a receipt that carries no reason.
    // The body key is only consulted while the id is unresolvable, so a recycled live id keeps
    // its own flag/reason and can never be shadowed by a dead chip. Both the bare-number key
    // (unstamped duplicate receipts) and the life-scoped key are recorded.
    const settled = this._settledChipKeys || (this._settledChipKeys = new Set());
    const bodyKey = p.pickupId != null ? `body:${p.pickupId}` : null;
    const bodyLifeKey = bodyKey && life != null ? `${bodyKey}:${life}` : null;
    if (p.creditGranted === true || pickupData.creditGranted === true
      || settled.has(`reason:${reason}`)
      || (!pickup && bodyKey
        && (settled.has(bodyKey) || (bodyLifeKey && settled.has(bodyLifeKey))))) {
      p.acceptedAmount = requested;
      p.rejectedAmount = 0;
      return requested;
    }
    // Wallet routing (PQ-133 CRU-015): a chip stamped for a scored run MUST NOT reach campaign
    // economy. Collection is still owned here — the scoop, the acceptance, the consumed body — but
    // the CREDITS are settled by survivalRewards, which keeps the run's own chip ledger and pays
    // each chip exactly once however it leaves the board (scooped, despawned, or swept).
    //
    // Paying here as well was a real double-pay: this file and that ledger both settled the same
    // chip. One owner, one payment.
    //
    // NOTE for a later reader: on the run branch this function still reports the chip as accepted
    // and still stamps `creditGranted` — the body has to be consumed either way, and
    // resolvePickupAcceptance reads acceptedAmount to do it. So for a run chip that flag means
    // "handled", NOT "paid". Do not infer a payment from it.
    const wallet = (typeof p.wallet === 'string' && p.wallet)
      || (typeof pickupData.wallet === 'string' && pickupData.wallet)
      || null;
    if (wallet !== 'run') {
      this.bus.emit('economy:grantCredits', {
        amount: requested,
        reason,
        receiptId: reason,
      });
    }
    p.acceptedAmount = requested;
    p.rejectedAmount = 0;
    p.creditGranted = true;
    if (pickup && pickup.data) pickup.data.creditGranted = true;
    settled.add(`reason:${reason}`);
    if (bodyKey) settled.add(bodyKey);
    if (bodyLifeKey) settled.add(bodyLifeKey);
    while (settled.size > SETTLED_CHIP_KEY_CAP) settled.delete(settled.values().next().value);
    return requested;
  },

  _fractureAsteroid(ast, def, miner) {
    if (!ast || !ast.data || ast.data.isChunk) return;
    const rng = this.state.rng;
    const parentRadius = Math.max(1, ast.radius || ast.data.size || 6);
    const parentHp = Math.max(1, ast.data.oreHPMax || ast.hullMax || ast.hull || 1);
    const parentYield = Math.max(1, ast.data.yieldU || this._defaultYield(def, parentHp));
    // Pick a stable cut for this rock so a contested slot cannot reroll its size.
    const count = 2 + (hash32Local(this.state.meta?.seed, ast.id, parentHp) & 1);
    const admission = reserveFracture(this.state, count, { removals: 1 });
    if (!admission) return false;
    const specs = [];
    const body = ownBodyOf(this.state, ast); // one on the Rope may weigh in with ships aboard
    const mass = body?.mass || ast.mass || 200;
    const parentSeams = Array.isArray(ast.data.seams) ? ast.data.seams : [];
    const seamCount = Math.max(1, parentSeams.length - 1);
    // A large first chunk keeps enough ore for a tether haul to the refinery.
    const coreYield = Math.round(parentYield * BULK_CORE_YIELD_FRAC);
    const hasCore = coreYield > BULK_HAUL_MIN_U;
    for (let i = 0; i < count; i++) {
      const isCore = hasCore && i === 0;
      const playerExtractedCore = isCore && miner?.id === this.state.playerId
        && this.state.mode === 'flight'
        && !(this.state.run?.kind === 'survival'
          && this.state.run?.phase && this.state.run.phase !== 'inactive')
        && !this.state.physicsVenueSession
        && this.state.physicsVenue?.active !== true
        && !isRacingCorridorSession(this.state);
      const ratio = isCore ? BULK_CORE_RADIUS_FRAC : 0.35 + rng() * 0.15;
      const radius = parentRadius * ratio;
      const ang = (Math.PI * 2 * i) / count + rng() * 0.6;
      const dist = parentRadius * 0.45 + radius + 4;
      const oreHP = isCore
        ? Math.max(4, Math.round(parentHp * BULK_CORE_YIELD_FRAC))
        : Math.max(4, Math.round(parentHp * ratio / count));
      const yieldU = isCore ? coreYield : Math.max(1, Math.round(parentYield * ratio / count));
      const chunk = {
        type: 'asteroid',
        pos: { x: ast.pos.x + Math.cos(ang) * dist, z: ast.pos.z + Math.sin(ang) * dist },
        radius,
        physicsBody: { radius: asteroidColliderRadius(ast.data.typeId, radius) },
        mass: isCore ? mass * BULK_CORE_MASS_FRAC
          : hasCore ? mass * (1 - BULK_CORE_MASS_FRAC) / (count - 1) : mass / count,
        angVel: (rng() - 0.5) * (isCore ? 0.18 : 0.45),
        hull: oreHP, hullMax: oreHP, collides: true,
        data: {
          typeId: ast.data.typeId || def?.id || 'ast_common_rock',
          tier: ast.data.tier, tierCap: ast.data.tierCap,
          oreHP, oreHPMax: oreHP,
          yieldU, bulkMassU: yieldU,
          commodityId: this._dominantOre(def),
          basePrice: commodityBasePrice(this._dominantOre(def)),
          size: radius,
          pctEjected: 0,
          respawnSec: ast.data.respawnSec,
          fieldId: ast.data.fieldId,
          isChunk: true,
          bulkCore: isCore,
          ...(playerExtractedCore ? { extractedById: miner.id } : {}),
        },
        ...(playerExtractedCore ? { flags: { persistent: true } } : {}),
      };
      specs.push(chunk);
      chunk.data.seams = inheritChunkSeams(parentSeams, seamCount, radius, i);
      if (ast.data.scanHighlightUntil != null && ast.data.scanHighlightUntil > this.state.simTime) {
        chunk.data.scanHighlightUntil = ast.data.scanHighlightUntil;
        chunk.data.scanOreGlyph = ast.data.scanOreGlyph;
      }
    }
    balanceFracture(ast, specs, body);
    const chunks = admission.commit(this.helpers, specs, pieces => {
      inheritFractureCredit(this.state, ast, pieces);
      this.registry?.get?.('tetherGameplay')?.carryRadialSockets(ast, pieces);
      ast.alive = false;
    });
    if (!chunks) return false;
    for (const chunk of chunks) {
      this.bus.emit('asteroid:chunked', {
        parentId: ast.id, chunkId: chunk.id, minerId: miner ? miner.id : null,
        massU: chunk.data.yieldU, bulkCore: chunk.data.bulkCore,
        commodityId: chunk.data.commodityId,
      });
    }
    return true;
  },

  _maybeExposeRichCore(ast, def, miner) {
    const plan = richCorePlan(this.state && this.state.meta && this.state.meta.seed, ast, def);
    if (!plan.hasCore) return null;
    const runtime = this.state.player.mining || (this.state.player.mining = {});
    const core = {
      id: 'rich_core:' + ast.id,
      asteroidId: ast.id,
      commodityId: plan.commodityId,
      multiplier: plan.multiplier,
      windowPct: clamp(plan.windowPct + playerModSum(this.state, 'richCoreRingPctBonus'), RICH_CORE_WINDOW_LO, 0.5),
      durationS: RICH_CORE_DURATION_S,
      openedAt: this.state.simTime,
      expiresAt: this.state.simTime + RICH_CORE_DURATION_S,
      chargeStartedAt: null,
      resolved: false,
    };
    runtime.richCore = core;
    this.bus.emit('mining:richCoreExposed', {
      asteroidId: ast.id,
      commodityId: core.commodityId,
      multiplier: core.multiplier,
      windowPct: core.windowPct,
      durationS: core.durationS,
      minerId: miner ? miner.id : null,
    });
    return core;
  },

  _updateRichCoreCharge(firing, dt, state) {
    const runtime = state && state.player && state.player.mining;
    const core = runtime && runtime.richCore;
    if (!core || core.resolved) return;
    if (state.simTime > core.expiresAt) {
      this._resolveRichCore(core, 1);
      return;
    }
    if (firing) {
      if (core.chargeStartedAt == null) {
        core.chargeStartedAt = state.simTime;
        this.bus.emit('mining:richCoreChargeStart', { asteroidId: core.asteroidId });
      }
      core.chargeT = clamp(state.simTime - core.chargeStartedAt, 0, core.durationS);
      return;
    }
    if (core.chargeStartedAt != null) {
      const progress = clamp((state.simTime - core.chargeStartedAt) / Math.max(0.001, core.durationS), 0, 1);
      this._resolveRichCore(core, progress);
    }
  },

  _resolveRichCore(core, progress) {
    if (!core || core.resolved) return null;
    const half = Math.max(0, Number(core.windowPct) || RICH_CORE_WINDOW_LO) * 0.5;
    const hit = Math.abs((Number(progress) || 0) - 0.5) <= half;
    core.resolved = true;
    let qty = 0;
    let accepted = 0;
    if (hit) {
      qty = Math.max(3, Math.min(8, Math.round(core.multiplier || 3)));
      accepted = this._giveCargo(core.commodityId, qty, this.state.playerId);
      const rock = this.state.entities && this.state.entities.get && this.state.entities.get(core.asteroidId);
      const rejected = Math.max(0, qty - accepted);
      let spilled = 0;
      const cutTicket = rejected > 0 && this._starterCutTicket(core.commodityId);
      if (rejected > 0 && rock) spilled = this._spawnPickup(rock, core.commodityId, rejected, null, { tight: true, cutTicket });
      const parked = rejected - spilled;
      if (parked > 0) this._parkUnreleasedOre(rock && rock.data, core.commodityId, parked, rock, true, null, null, cutTicket);
      const pos = rock && rock.pos
        ? combatEventPosition(rock.pos)
        : null;
      this.bus.emit('mining:yield', {
        commodityId: core.commodityId, qty, acceptedAmount: accepted, pos, minerId: this.state.playerId, richCore: true,
      });
      this.bus.emit('mining:richCoreCompleted', {
        asteroidId: core.asteroidId, commodityId: core.commodityId, qty, acceptedAmount: accepted, multiplier: qty,
      });
    } else {
      this.bus.emit('mining:richCoreFizzle', { asteroidId: core.asteroidId, commodityId: core.commodityId });
      this.bus.emit('audio:cue', { id: 'mining_core_fizzle' });
    }
    if (this.state.player && this.state.player.mining && this.state.player.mining.richCore === core) {
      delete this.state.player.mining.richCore;
    }
    return { hit, qty, commodityId: core.commodityId };
  },

  _onDocked(p) {
    const stationId = p && p.stationId;
    if (!stationId || !isRefineryStation(this.state, stationId)) return;
    const chunk = this._activeBulkChunk();
    if (!chunk) return;
    const payout = bulkHaulPayoutForChunk(chunk);
    if (!(payout.credits > 0)) return;
    chunk.alive = false;
    this.bus.emit('economy:grantCredits', { amount: payout.credits, reason: 'mining:bulk_haul' });
    this.bus.emit('mining:bulkHaulDelivered', {
      stationId,
      chunkId: chunk.id,
      massU: payout.massU,
      commodityId: payout.commodityId,
      basePrice: payout.basePrice,
      gross: payout.gross,
      fee: payout.fee,
      credits: payout.credits,
    });
  },

  _activeBulkChunk() {
    const state = this.state;
    const tether = state.player && state.player.tether;
    const attach = state.combat && state.combat.attachments;
    const byId = attach && attach.byId || {};
    const candidates = [];
    const push = (id, generation) => {
      if (id != null) candidates.push({ id, generation: generation ?? null });
    };
    if (tether) {
      const att = tether.attachmentId != null ? byId[tether.attachmentId] : null;
      push(tether.targetId, att?.targetGeneration ?? tether.targetGeneration);
      push(tether.attachedId, tether.attachedGeneration);
    }
    for (const id in byId) {
      const a = byId[id];
      if (a && (a.ownerId === state.playerId || a.sourceId === state.playerId) && (a.targetId != null || a.bodyBId != null)) {
        push(a.targetId != null ? a.targetId : a.bodyBId,
          a.targetId != null ? a.targetGeneration : a.bodyBGeneration);
      }
    }
    for (const { id, generation } of candidates) {
      const e = state.entities.get(id);
      // A recorded life that no longer matches the occupant means the number
      // recycled: that body was never hauled in, so it must not pay out — or
      // be consumed — as the chunk the line delivered.
      if (generation != null && occupantGenerationOf(e) !== generation) continue;
      if (isBulkHaulChunk(e)) return e;
    }
    return null;
  },

  _collectPickupOnBeamLine(pickup, player) {
    const line = this._activeBeamLine;
    if (!line || !pickup || !pickup.data) return false;
    if (!pickup.data.commodityId && !isCreditChipPickup(pickup.data) && !isSalvageRightsItem(pickup.data)) return false;
    if (pointSegmentDistanceSq(pickup.pos.x, pickup.pos.z, line.ax, line.az, line.bx, line.bz) >
      BEAM_PICKUP_DIRECT_RADIUS * BEAM_PICKUP_DIRECT_RADIUS) return false;
    return this._collectPickupViaEvent(pickup, player);
  },

  _collectPickupViaEvent(pickup, player) {
    if (pickup?.data?.physicalCustodyOnly === true) return { accepted: 0, rejected: finiteWholePickupAmount(pickup.data.amount), legacyFullConsume: false };
    if (pickupAcceptanceRetryBlocks(
      pickup && pickup.data,
      player && player.id,
      this.state && this.state.playerId,
      this.state && this.state.simTime,
      { state: this.state, pickup, collector: player },
    )) {
      const parked = finiteWholePickupAmount(pickup.data.amount);
      if (this._convertOverflowToCredits(pickup, parked)) {
        pickup.alive = false;
        clearPickupAcceptanceRetry(pickup.data);
        return { accepted: 0, rejected: parked, legacyFullConsume: false, converted: true };
      }
      return {
        accepted: 0,
        rejected: parked,
        legacyFullConsume: false,
        deferred: true,
      };
    }
    const requested = finiteWholePickupAmount(pickup && pickup.data && pickup.data.amount);
    if (requested <= 0) {
      clearPickupAcceptanceRetry(pickup && pickup.data);
      pickup.alive = false;
      return { accepted: 0, rejected: 0, legacyFullConsume: false, invalidAmount: true };
    }
    // A titled pickup must not file theft when the hold refuses it: law listens before cargo and
    // uses acceptedAmount when present as the acceptance truth.
    const titledPickup = !!(pickup.data.claimedCargo === true || pickup.data.npcMiningSource);
    const holdRefuses = titledPickup && pickup.data.commodityId
      && finiteWholePickupAmount(Math.min(requested, slotFitFor(this.state, pickup.data.commodityId))) <= 0;
    const payload = {
      pickupId: pickup.id,
      pickupGeneration: occupantGenerationOf(pickup),
      collectorId: player.id,
      kind: pickup.data.kind || 'ore',
      amount: requested,
      commodityId: pickup.data.commodityId,
      pos: combatEventPosition(pickup.pos),
      ...(holdRefuses ? { acceptedAmount: 0, rejectedAmount: requested } : {}),
      ...(isCreditChipPickup(pickup.data) ? {
        credits: requested,
        grantReason: pickup.data.grantReason || null,
        // Which wallet the chip settles into (PQ-133 CRU-015); null keeps the campaign route.
        wallet: pickup.data.wallet || null,
      } : {}),
      ...(pickup.data.richLotSource ? {
        richLotSource: (() => {
          const source = pickup.data.richLotSource;
          const stamped = { ...source };
          // Clamp only the provenance quantity fields the source actually carries.
          // Vesta/Pallas cache lots stamp lotQty alone — injecting richQty: 0 would
          // shadow lotQty in cargo's reader (richQty != null wins) and silently drop
          // the lot's provenance on the mining collection path.
          for (const key of ['richQty', 'lotQty']) {
            if (stamped[key] == null) continue;
            stamped[key] = Math.min(requested, Math.max(0, Math.floor(Number(stamped[key]) || 0)));
          }
          return stamped;
        })(),
      } : {}),
      ...(pickup.data.lotSource ? { lotSource: { ...pickup.data.lotSource } } : {}),
      ...(pickup.data.worldSiteId ? {
        worldSiteId: pickup.data.worldSiteId,
        worldSitePayloadId: pickup.data.worldSitePayloadId,
      } : {}),
    };
    this.bus.emit('pickup:collected', payload);
    const acceptance = resolvePickupAcceptance(payload, requested);
    if (acceptance.rejected <= 0) {
      pickup.alive = false;
      clearPickupAcceptanceRetry(pickup.data);
    } else if (this._convertOverflowToCredits(pickup, acceptance.rejected)) {
      pickup.alive = false;
      clearPickupAcceptanceRetry(pickup.data);
    } else {
      if (acceptance.accepted > 0) writePickupRemainder(pickup.data, acceptance.rejected);
      const ownerRetryAt = Number(payload.acceptanceRetryAt);
      setPickupAcceptanceRetry(
        pickup.data,
        player && player.id,
        Number.isFinite(ownerRetryAt)
          ? ownerRetryAt
          : (this.state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S,
        { state: this.state, pickup, collector: player },
      );
    }
    return acceptance;
  },

  // Hull-burst overhaul slice A (combat.arcadeLoot): docking or jumping banks the combat loot still
  // in flight, so the payoff of a fight is never lost to a sector change. Every in-flight combat pickup
  // goes through the ordinary collection path (chips pay through the economy owner, ore goes into the
  // hold, refused ore converts to credits), so nothing here writes credits or cargo directly.
  _bankCombatLoot() {
    const state = this.state;
    const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    if (!player || !Array.isArray(state.entityList)) return 0;
    let banked = 0;
    const scratch = this._bankPickupScratch || (this._bankPickupScratch = []);
    // queryLane fills the scratch snapshot: collection can despawn the pickup mid-walk.
    const candidates = queryLane(state, 'pickups', scratch, entityIndexFresh(state) ? 'map' : 'list');
    for (let i = 0; i < candidates.length && banked < 256; i++) {
      const e = candidates[i];
      if (!e || e.alive === false || e.type !== 'pickup' || !e.data || e.data.combatLoot !== true) continue;
      clearPickupAcceptanceRetry(e.data);
      this._collectPickupViaEvent(e, player);
      banked++;
    }
    scratch.length = 0;
    return banked;
  },

  // Hull-burst overhaul slice A (combat.arcadeLoot): combat ore a full hold refuses pays credits
  // instead of floating and re-announcing itself every retry ("I don't want to weigh loot against my
  // pack"). Credits go through the economy owner (sole writer of state.player.credits). Run wallets
  // (Survival/Crucible) are never touched, and only the player's own kill burst is eligible.
  _convertOverflowToCredits(pickup, rejectedUnits) {
    const data = pickup && pickup.data;
    if (!data) return false;
    // Only loot the vacuum is allowed to pull (the same test as the homing write): owned chips,
    // marked salvage, site and custody freight keep their own rules. Credit chips are credits.
    if (data.claimedCargo === true || data.physicalCustodyOnly === true) return false;
    // A custody-identified pod (freight annotation, salvor claim, named owner) is somebody's
    // property: converting it to silent player cash bypasses the custody/law adjudication the
    // contact gate exists to run, and destroys the pod the claim-holder is flying to reach.
    if (pickupCustodyIdentity(data)) return false;
    if (data.npcMiningSource && typeof data.npcMiningSource === 'object') return false;
    if (data.worldSiteId || data.orchardId || data.richLotSource || data.heistFacilityRole) return false;
    if (isCreditChipPickup(data) || data.swarmRepair === true) return false; // medicine waits for a hurt pilot
    if (data.wallet === 'run') return false;
    const units = finiteWholePickupAmount(rejectedUnits);
    if (units <= 0) return false;
    const commodity = COMMODITY_BY_ID.get(data.commodityId);
    const unitValue = commodity && Number.isFinite(commodity.basePrice) ? commodity.basePrice : 10;
    const credits = Math.max(1, Math.floor(units * unitValue * LOOT_OVERFLOW_SCRAP_RATE));
    this.bus.emit('economy:grantCredits', {
      amount: credits,
      reason: `salvage:overflow:${data.commodityId || 'unknown'}`,
      receiptId: `salvage_overflow:${pickup.id}`,
    });
    this.bus.emit('loot:overflowConverted', {
      pickupId: pickup.id,
      commodityId: data.commodityId || null,
      units,
      credits,
      pos: combatEventPosition(pickup.pos),
    });
    return true;
  },

  // ---- cargo bridge (single-writer aware) -----------------------------------
  // Prefer the cargo module's writer; fall back to a direct, conservative write while cargo is a
  // stub so the early loop (mine → fill hold) is demonstrable. When cargo becomes real it wins.
  _giveCargo(commodityId, qty, collectorId, lotSource = null) {
    qty = finiteWholePickupAmount(qty);
    if (qty <= 0) return 0;
    const cargoSys = this.registry && this.registry.get && this.registry.get('cargo');
    if (cargoSys && typeof cargoSys.addCargo === 'function') {
      return cargoSys.addCargo(commodityId, qty, lotSource);
    }
    if (collectorId != null && collectorId !== this.state.playerId) return 0;
    return this._directAddCargo(commodityId, qty, lotSource);
  },

  _directAddCargo(commodityId, qty, lotSource = null) {
    qty = finiteWholePickupAmount(qty);
    if (qty <= 0) return 0;
    const cargo = this.state.player.cargo;
    if (!cargo) return 0;
    if (inShipStores(commodityId)) {
      // Store room may be unbounded. Only the cargo writer knows which
      // quantities belong in the magazine or personal effects, never slots.
      const mounted = cargoHandlesPickups(this.state, this.bus);
      const accepted = addCargo(this.state, commodityId, qty, lotSource);
      if (accepted > 0 && !mounted) {
        this.bus.emit('cargo:changed', { cargo, usedU: cargo.usedVolume, massT: cargo.usedMass });
      }
      return accepted;
    }
    ensureSlots(this.state, cargo);
    const ore = ORE_BY_ID.get(commodityId);
    const vol = (ore && ore.vol) || 1;
    const mass = (ore && ore.mass) || 1;
    // Same slot law as the mounted writer: slotFitFor, then the shared fill. The stub keeps its
    // own cargo:changed emit because the owner's bus binding is not mounted on this path.
    const accepted = Math.max(0, Math.min(qty, slotFitFor(this.state, commodityId)));
    if (accepted < qty && this.bus) this.bus.emit('cargo:full', { commodityId });
    if (accepted <= 0) return 0;
    fillSlots(cargo.slots, cargo.slotCount, commodityId, accepted, unitsPerSlotFor(this.state, commodityId));
    syncItemsFromSlots(cargo);
    cargo.usedVolume = (cargo.usedVolume || 0) + accepted * vol;
    cargo.usedMass = (cargo.usedMass || 0) + accepted * mass;
    if (lotSource && (typeof lotSource.richOpportunityId === 'string' || lotSource.lotId)) {
      if (!Array.isArray(cargo.richLots)) cargo.richLots = [];
      const lotId = lotSource.lotId || `rich-lot:${lotSource.richOpportunityId}`;
      const existing = cargo.richLots.find((row) => row && row.lotId === lotId && row.commodityId === commodityId);
      const lot = {
        lotId,
        commodityId,
        qty: accepted,
        ...(typeof lotSource.richOpportunityId === 'string' ? {
          richOpportunityId: lotSource.richOpportunityId,
          richBonusU: Math.max(0, Math.floor(Number(lotSource.richBonusU) || 0)),
          fieldId: lotSource.fieldId == null ? null : String(lotSource.fieldId),
          activityObjectSlotId: lotSource.activityObjectSlotId == null ? null : String(lotSource.activityObjectSlotId),
          resolution: lotSource.richResolution || lotSource.resolution || null,
          sourceOwner: lotSource.sourceOwner || 'player',
        } : {}),
        ...(lotSource.purity != null && Number.isFinite(Number(lotSource.purity))
          ? { purity: clamp01(Number(lotSource.purity)) } : {}),
      };
      if (existing) {
        const prevQty = existing.qty;
        existing.qty += accepted;
        if (lot.purity != null) {
          const prevPurity = existing.purity != null ? existing.purity : lot.purity;
          existing.purity = existing.qty > 0
            ? (prevPurity * prevQty + lot.purity * accepted) / existing.qty : lot.purity;
        }
      } else cargo.richLots.push(lot);
    }
    this.bus.emit('cargo:changed', { cargo, usedU: cargo.usedVolume, massT: cargo.usedMass });
    return accepted;
  },

  // ---- helpers --------------------------------------------------------------
  _updateMiningNoise(beaming, dt, state) {
    if (!state || !state.player) return;
    const before = clamp(state.player.miningNoise || 0, 0, 100);
    const delta = (beaming ? MINING_NOISE_GAIN_PER_S : -MINING_NOISE_DECAY_PER_S) * dt;
    const after = clamp(before + delta, 0, 100);
    state.player.miningNoise = after;
    if (before <= MINING_NOISE_DANGER && after > MINING_NOISE_DANGER) {
      this.bus.emit('danger:miningNoise', { level: after, threshold: MINING_NOISE_DANGER });
      this._raiseMiningNoiseDanger(after, state);
    }
  },

  // The attention meter's consequence. `danger:miningNoise` reports every crossing; the paid mark
  // goes through `sectorsim:impulse`, which sectorSim folds into the danger node as a bounded
  // `mining_noise` impulse. Rising danger lowers effective regional security, which
  // encounterDirector reads straight into its combat-pressure accrual: loud mining brings hunters.
  //
  // Rate-limited because the meter can re-cross the threshold every few seconds of beam time and an
  // unbounded drip would let one mining session dominate a sector's whole field history.
  _raiseMiningNoiseDanger(level, state) {
    const now = Number(state.simTime) || 0;
    if (now - this._noiseImpulseAt < MINING_NOISE_IMPULSE_COOLDOWN_S) return;
    const sectorId = state.world && state.world.currentSectorId;
    if (!sectorId) return;
    this._noiseImpulseAt = now;
    // One impulse, cut to the field cap. sectorSim folds it into the danger node; the kernel
    // then decays it. This does not spawn anyone — attention is the raised field, not a ship.
    const danger = Math.min(SECTOR_IMPULSE_DANGER_CAP, MINING_NOISE_DANGER_IMPULSE);
    this.bus.emit('sectorsim:impulse', { kind: 'mining_noise', sectorId, danger });
  },

  _ensureAsteroidSeams(ast) {
    const d = ast && ast.data || null;
    if (!d) return [];
    if (Array.isArray(d.seams)) return d.seams;
    d.seams = deriveAsteroidSeams(this.state.meta.seed, ast.id, ast.radius || d.size || 1, {
      hash32: this.helpers && this.helpers.hash32,
      mulberry32: this.helpers && this.helpers.mulberry32,
    });
    return d.seams;
  },

  _beamContactPoint(ast, miner, piloted) {
    if (!miner) return null;
    const pilotAim = piloted ? this.state.input?.aimAngle : null;
    const aim = Number.isFinite(pilotAim)
      ? pilotAim
      : Math.atan2(ast.pos.z - miner.pos.z, ast.pos.x - miner.pos.x);
    return rayCircleContact(miner.pos, aim, ast.pos, ast.radius || 6);
  },

  // A claim crew reads its own face: the beam goes on the seam nearest the side it works from.
  // Aimed at the rock's centre, a six-second shift landed off-seam and knocked nothing loose.
  _nearestSeamPoint(ast, contact) {
    let best = contact, bestDistance = Infinity;
    if (!contact) return best;
    for (const seam of this._ensureAsteroidSeams(ast)) {
      const point = seamWorldPoint(ast, seam);
      const distance = Math.hypot(point.x - contact.x, point.z - contact.z);
      if (distance < bestDistance) { best = point; bestDistance = distance; }
    }
    return best;
  },

  // Pointer aim names a point on the projected face. Stick aim cuts along the
  // projected ray. Both can reach the seam marks the scanner draws inside the rock.
  _seamYield(ast, impact, miner, profile) {
    const seams = this._ensureAsteroidSeams(ast);
    const off = {
      onSeam: false,
      yieldMult: profile?.shellYield ?? SEAM_YIELD_OFF,
      speedMult: profile?.shellSpeed ?? SEAM_SPEED_OFF,
    };
    if (!seams.length || !impact) return off;
    const input = this.state.input;
    const radius = ast.radius || 6;
    const width = profile ? clamp(radius * profile.seamWidth, 1.5, 9) : NPC_SEAM_HIT_RADIUS;
    const pointer = profile && input?.aimIntentActive && !input.aimFromStick ? input.aimWorld : null;
    const pointAim = pointer && Math.hypot(pointer.x - ast.pos.x, pointer.z - ast.pos.z) <= radius
      ? pointer : null;
    const angle = input?.aimAngle;
    const rayAim = profile && !pointAim && Number.isFinite(angle);
    const dx = rayAim ? Math.cos(angle) : 0;
    const dz = rayAim ? Math.sin(angle) : 0;
    let bestDistance = width;
    let best = null;
    for (let index = 0; index < seams.length; index++) {
      const point = seamWorldPoint(ast, seams[index]);
      let distance;
      if (rayAim) {
        const offsetX = point.x - miner.pos.x;
        const offsetZ = point.z - miner.pos.z;
        if (offsetX * dx + offsetZ * dz < 0) continue;
        distance = Math.abs(offsetX * dz - offsetZ * dx);
      } else {
        const aim = pointAim || impact;
        distance = Math.hypot(point.x - aim.x, point.z - aim.z);
      }
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      best = { onSeam: true, yieldMult: 1, speedMult: 1, index, point };
    }
    return best || off;
  },

  _trackSeamCut(asteroid, index, dt) {
    if (index == null) {
      this._seamTrack = null;
      return 0;
    }
    const previous = this._seamTrack;
    if (!previous || previous.source !== asteroid.data || previous.index !== index) {
      this._seamTrack = { source: asteroid.data, index, elapsed: 0 };
    }
    const track = this._seamTrack;
    const bonus = (track.elapsed / SEAM_TRACK_S) * SEAM_TRACK_MAX;
    track.elapsed = Math.min(SEAM_TRACK_S, track.elapsed + dt);
    return bonus;
  },

  _emitSeamHit(ast, data, state) {
    const last = data._lastSeamHitEventAt;
    if (last != null && state.simTime - last < SEAM_HIT_EVENT_INTERVAL) return;
    data._lastSeamHitEventAt = state.simTime;
    this.bus.emit('mining:seamHit', { asteroidId: ast.id });
  },

  _defaultYield(def, hpMax) {
    if (!def || !def.yieldU) return Math.max(1, Math.round(hpMax / 20));
    const [yLo, yHi] = def.yieldU;
    const [hpLo, hpHi] = def.hp || [hpMax, hpMax];
    if (hpHi === hpLo) return yLo;
    const t = Math.max(0, Math.min(1, (hpMax - hpLo) / (hpHi - hpLo)));
    return Math.max(1, Math.round(yLo + (yHi - yLo) * t));
  },

  _dominantOre(def) {
    const table = (def && def.oreTable) || null;
    if (!table) return 'cmdty_silicate';
    let bestId = null, bestW = -1;
    for (const id in table) { if (table[id] > bestW) { bestW = table[id]; bestId = id; } }
    return bestId || 'cmdty_silicate';
  },

  _surfacePoint(ast, miner) {
    if (!miner) return { x: ast.pos.x, z: ast.pos.z };
    const dx = miner.pos.x - ast.pos.x, dz = miner.pos.z - ast.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const r = ast.radius || 6;
    return { x: ast.pos.x + (dx / d) * r, z: ast.pos.z + (dz / d) * r };
  },
};

function appendPickupCandidates(rows, out, center, range, scoop, beam) {
  if (!rows) return;
  for (let i = 0; i < rows.length; i++) {
    const e = rows[i];
    if (!e.alive) continue;
    const reach = Math.max(range, scoop + (e.radius || 0));
    if (e.pos && (Math.abs(e.pos.x - center.x) > reach || Math.abs(e.pos.z - center.z) > reach)) {
      // Contacts and homing are local except for the beam and kill rewards.
      // Collision reactivation and retry expiry also run outside that radius.
      const data = e.data;
      const remote = e.type === 'pickup' && (beam || data?.combatLoot);
      const reactivating = data?.jettisonedCargo && e.collides === false;
      if (!remote && !reactivating && !needsPickupRetryTick(data)) continue;
    }
    out.push(e);
  }
}

function appendIndexedPickupDomain(state, out, center, range, scoop, beam, freshIndex) {
  // Preserve admission order across list swap-removals. Snapshot both lanes before
  // the first collection can despawn a pickup or spend hold space.
  const scratch = _miningPayloadLaneScratch;
  const pickups = freshIndex ? freshIndex.pickups : queryLane(state, 'pickups', scratch, 'list');
  appendPickupCandidates(pickups, out, center, range, scoop, beam);
  const payloads = freshIndex ? freshIndex.payloads : queryLane(state, 'payloads', scratch, 'list');
  appendPickupCandidates(payloads, out, center, range, scoop, beam);
  scratch.length = 0;
  return out;
}

function pickupsNearPlayer(state, player, radius, out, scoop, beam) {
  const index = state && state.entityIndex;
  // The maintained pickup/payload domain is authoritative once the index is fresh: the caller
  // re-filters every candidate by live distance, so reading the domain skips the per-tick
  // broadphase query entirely (it also sees non-colliding embargoed cargo the hash cannot).
  if (entityIndexFresh(state)
      && (Array.isArray(index.pickups) || Array.isArray(index.payloads))) {
    out.length = 0;
    return appendIndexedPickupDomain(state, out, player.pos, radius, scoop, beam, index);
  }
  if (hasStepSpatialQuery(state)) {
    return queryNearbyEntities(state, player && player.pos, radius, out);
  }
  if (index && (index.pickups || index.payloads)) {
    out.length = 0;
    return appendIndexedPickupDomain(state, out, player.pos, radius, scoop, beam);
  }
  return queryNearbyEntities(state, player && player.pos, radius, out, state && state.entityList);
}

function hasAuthoritativeEmptyPickupIndex(state) {
  const index = state && state.entityIndex;
  return !!(entityIndexFresh(state) &&
    Array.isArray(index.pickups) && index.pickups.length === 0 &&
    (!Array.isArray(index.payloads) || index.payloads.length === 0));
}

function clearScratch(out) {
  out.length = 0;
  return out;
}

const miningFieldScratch = [];

function mineablesNearShip(state, ship, radius, out) {
  const index = entityIndexFresh(state) ? state.entityIndex : null;
  const published = hasStepSpatialQuery(state);
  const nearby = published ? queryNearbyEntities(state, ship.pos, radius, out)
    : index?.mineables ?? queryTypes(state, MINING_MINEABLE_TYPES, out);
  const wreckHits = queryEntities(
    state,
    ship.pos.x,
    ship.pos.z,
    radius,
    miningCombatScratch,
    CORE_FLAGS.WRECK,
  );
  const fieldHits = queryAsteroidField(state, ship.pos, radius, miningFieldScratch);
  // F12: jettisoned cargo pods live on the payloads index, not `mineables` — the beam acquires
  // them to split them, so they ride the same spatial gather without joining that index.
  // The published grid includes payloads and core's same-step spawn supplement.
  // An empty local result must not turn an ordinary beam search into a sector scan.
  const podHits = published ? null : index?.payloads ?? queryLane(state, 'payloads', _miningPayloadLaneScratch);
  if (!wreckHits.length && !fieldHits.length && !podHits?.length) return nearby;
  const merged = nearby === out ? nearby : nearby.slice();
  const seen = miningMineableSeen;
  seen.clear();
  for (let i = 0; i < merged.length; i++) {
    const e = merged[i];
    if (e && e.id != null) seen.add(e.id);
  }
  for (let i = 0; i < wreckHits.length; i++) {
    const e = wreckHits[i];
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    merged.push(e);
  }
  for (let i = 0; i < fieldHits.length; i++) {
    const e = fieldHits[i];
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    merged.push(e);
  }
  for (let i = 0; i < (podHits?.length ?? 0); i++) {
    const e = podHits[i];
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    merged.push(e);
  }
  _miningPayloadLaneScratch.length = 0;
  return merged;
}

const miningCombatScratch = [];
const miningMineableSeen = new Set();

function isOrchardFrameClaim(entity) {
  const data = entity && entity.data || {};
  return entity && entity.type === 'wreck'
    && (data.orchardId === ANVIL_ORCHARD.id && data.orchardKind === 'frame'
      || entity.physicsBody?.collisionProxyManifest?.id === 'anvil-orchard:frame:source-v1');
}

// --- WF-05 beam-tender: the beam can finally reach a hull that needs it ----------------------
// The repair verb has been resolvable for any damaged ship since PQ-016
// (src/combat/industrialBeam.js isRepairOnlyTarget → checkIsDamaged), and its handler, credit
// cost, green beam styling (vfx.js shader verb 2) and repair VFX recipe were all live — but every
// acquisition gate in this file only ever considered asteroid|wreck|pod, so the player could never
// actually point the beam at a casualty. A ship that has lost real hull and is not hostile joins
// the beam's candidate set. Hostiles never do: the beam is a tool, not a way to heal your enemy
// mid-fight. One law — the beam tends; the guns fight.
export const BEAM_TENDER_DAMAGE_FRAC = 0.85; // hull at or below this fraction of max reads "limping"
const BEAM_TENDER_THANKS_COOLDOWN_S = 120;   // one weld-out thanks per casualty per window
const TENDER_THANKS_KEY_CAP = 4096;          // session-scoped, mirrors SETTLED_CHIP_KEY_CAP

// Acquisition bar (free cursor scan): the casualty has to read as limping before the beam steals
// the lock. Hold bar (weldableHullForBeam, the resolver's own "damaged" truth): once the weld is
// running it must be allowed to FINISH — dropping the lock at 85% would strand every job mid-weld.
function repairableHullForBeam(entity, state) {
  if (!weldableHullForBeam(entity, state)) return false;
  const hullMax = Number(entity.hullMax);
  const hull = Number(entity.hull);
  return hull <= hullMax * BEAM_TENDER_DAMAGE_FRAC;
}

// Same shape as mineablesNearShip's indexed-domain fast path: the maintained ships domain is
// authoritative once the index is ready (the caller still live-filters by distance), and the
// entity-list fallback keeps headless fixtures working. Drones keep their own index domain, so
// the free scan sees ships; a tethered drone is still weldable through activeMineableTetherTarget.
function repairShipsNearShip(state, ship, radius, out) {
  const ships = queryLane(state, 'ships', out, 'list');
  const r2 = radius * radius;
  let n = 0;
  for (let i = 0; i < ships.length; i++) {
    const e = ships[i];
    if (!e || !e.pos) continue;
    const dx = e.pos.x - ship.pos.x, dz = e.pos.z - ship.pos.z;
    if (dx * dx + dz * dz <= r2) ships[n++] = e;
  }
  ships.length = n;
  return ships;
}

function activeMineableTetherTarget(state, ship, range) {
  if (!state || !ship) return undefined;
  const ids = [];
  const tether = state.player && state.player.tether;
  if (tether && tether.active && tether.targetId != null) ids.push(tether.targetId);
  const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId || {};
  for (const att of Object.values(attachments)) {
    if (!att || att.state !== 'active' || att.ownerId !== state.playerId || att.targetId == null) continue;
    if (att.defId !== 'tether_standard' && att.defId !== 'attachment_massline') continue;
    ids.push(att.targetId);
  }
  if (!ids.length) return undefined;
  for (const id of ids) {
    const tableDist = rowDistance(state, id, ship.pos.x, ship.pos.z);
    const target = state.entities && state.entities.get && state.entities.get(id);
    if (!target || !target.alive
      || (target.type !== 'asteroid' && target.type !== 'wreck' && !isBeamSplittableCargoPod(target)
        && !weldableHullForBeam(target, state))) continue;
    // Optic lattices are not ore — same guard as _isValidMineableTarget / _acquireTarget.
    if (target.type === 'asteroid' && isOpticLatticeCellData(target.data)) continue;
    const dist = tableDist != null ? tableDist : Math.hypot(target.pos.x - ship.pos.x, target.pos.z - ship.pos.z);
    const allowed = Math.max(0, Number(range) || 0) + (target.radius || 0) + (ship.radius || 0);
    return dist <= allowed ? target : null;
  }
  return undefined;
}

export function persistTouchedResourceBody(state, ast) {
  if (!state || !ast || ast.type !== 'asteroid') return null;
  const d = ast.data || {};
  const captured = captureResourceBodyRecord(ast, {
    sectorId: ast.homeSectorId || d.homeSectorId || d.sectorId
      || (state.world && state.world.currentSectorId),
    fieldId: d.fieldId,
    slotId: d.activityObjectSlotId || d.asteroidSlotId || d.slotId,
    simTime: Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0),
  });
  if (!captured) return null;
  const opts = { npcJobs: state.npcJobs };
  const stored = upsertResourceBody(ensureResourceBodies(state.world, opts), captured, opts);
  if (stored && ast.data) ast.data.resourceBodyId = stored.recordId;
  return stored;
}

function resetMiningDiagnostics(diag) {
  if (!diag) return;
  diag.pickupScans = 0;
  diag.pickupSpatialQueries = 0;
  diag.pickupCandidates = 0;
  diag.pickupsMagnetized = 0;
  diag.pickupsCollected = 0;
  diag.targetSpatialQueries = 0;
  diag.targetCandidates = 0;
  diag.tenderCandidates = 0;
}

// fh2-u-ore-purity: a lot's purity is its commodity's share of every unit this rock has
// released so far — a single-ore rock stamps 1.0, a mixed rock stamps each kind at its
// share. Cumulative (not per-trickle) so a one-unit tick off a mixed rock is not "pure",
// and counted over the WHOLE release before any bucket stamps, so bucket order in the
// burst cannot crown the first kind pure. Pure arithmetic: no rng draw, no stream shift.
function noteOreReleaseBatchForPurity(rockData, buckets) {
  if (!rockData || !buckets) return;
  if (!rockData._purityTrack || typeof rockData._purityTrack !== 'object') {
    rockData._purityTrack = { total: 0, counts: {} };
  }
  const track = rockData._purityTrack;
  for (const [commodityId, qty] of buckets) {
    if (!(qty > 0)) continue;
    track.total += qty;
    track.counts[commodityId] = (track.counts[commodityId] || 0) + qty;
  }
}

function orePurityFromTrack(rockData, commodityId) {
  const track = rockData && rockData._purityTrack;
  if (!track || !(track.total > 0)) return null;
  return (track.counts[commodityId] || 0) / track.total;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, Number(n) || 0));
}

function clamp01(n) {
  return clamp(n, 0, 1);
}

function beamLineFor(player, target) {
  return {
    ax: player.pos.x,
    az: player.pos.z,
    bx: target.pos.x,
    bz: target.pos.z,
  };
}

function rayCircleContact(origin, aim, center, radius) {
  const dx = Math.cos(aim);
  const dz = Math.sin(aim);
  const ox = origin.x - center.x;
  const oz = origin.z - center.z;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t0 = (-b - root) / 2;
  const t1 = (-b + root) / 2;
  const t = t0 >= 0 ? t0 : t1 >= 0 ? t1 : null;
  if (t == null) return null;
  return { x: origin.x + dx * t, z: origin.z + dz * t };
}

function isHeliosShiftCrew(miner, ast) {
  const data = miner?.data;
  return data?.minerShiftRockId === ast.id && (data.activityActorSlotId === 'helios_starter_cutter'
    || data.activityActorSlotId === 'helios_seam_miner');
}

function pointSegmentDistanceSq(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const len2 = vx * vx + vz * vz;
  if (len2 <= 1e-9) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / len2, 0, 1);
  const cx = ax + vx * t;
  const cz = az + vz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

function hash32Local(...args) {
  let h = 0x811c9dc5;
  const s = args.join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function unitHash(...args) {
  return hash32Local(...args) / 4294967296;
}

export function richCoreWindowPctForTier(tier) {
  const t = clamp(tier, 0, 5) / 5;
  return RICH_CORE_WINDOW_HI + (RICH_CORE_WINDOW_LO - RICH_CORE_WINDOW_HI) * t;
}

// Phase 2b #10 (tuning lab): within a tier the rich-core ore is the CHEAPEST rare, then id. The tie
// used to break on id alone, so cmdty_gem_emerald (1676 cr, the dearest tier-3 rare) won every tier
// 0–3 core by alphabet: one core on a starter rock paid 5–13k cr, the loop's income swung by a
// coefficient of variation ~0.9 and cores were 70–96 % of a session's credits. Cheapest-first pays
// cmdty_ore_platinoid (140 cr) x 3–8 there — about one minute of ordinary mining per core.
function richOreForTier(tier) {
  const target = Math.max(1, Math.floor(Number(tier) || 0) + 1);
  const sorted = ORES.slice().sort((a, b) => (a.tier - b.tier)
    || (Number(a.baseValue) || 0) - (Number(b.baseValue) || 0) || a.id.localeCompare(b.id));
  const rare = sorted.find((ore) => ore.tier >= target && ore.tags && ore.tags.includes('rare'));
  const tiered = sorted.find((ore) => ore.tier >= target);
  return (rare || tiered || sorted[sorted.length - 1] || { id: 'cmdty_ore_iron' }).id;
}

function validRareOreChance(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function asteroidOreTier(ast, def) {
  const tier = ast && ast.data && ast.data.tier;
  if (Number.isFinite(tier)) return tier;
  return Number.isFinite(def && def.tierCap) ? def.tierCap : 0;
}

export function richCorePlan(seed, asteroid, def = null) {
  const id = asteroid && asteroid.id || 'asteroid';
  const roll = unitHash(seed || 0, id, 'rich_core');
  const tier = asteroid && asteroid.data && asteroid.data.tier != null
    ? asteroid.data.tier
    : def && def.tierCap || 0;
  const mult = 3 + Math.floor(unitHash(seed || 0, id, 'rich_core_mult') * 6);
  return {
    hasCore: roll < RICH_CORE_CHANCE,
    roll,
    multiplier: Math.max(3, Math.min(8, mult)),
    commodityId: richOreForTier(tier),
    windowPct: richCoreWindowPctForTier(tier),
  };
}

function commodityBasePrice(commodityId) {
  const c = COMMODITY_BY_ID.get(commodityId);
  const ore = ORE_BY_ID.get(commodityId);
  return (c && Number(c.basePrice)) || (ore && Number(ore.baseValue)) || 1;
}

function bulkChunkMass(chunk) {
  const d = chunk && chunk.data || {};
  return Math.max(0, Number(d.bulkMassU != null ? d.bulkMassU : d.yieldU != null ? d.yieldU : chunk && chunk.mass) || 0);
}

function chunkCommodity(chunk) {
  const d = chunk && chunk.data || {};
  return d.commodityId || 'cmdty_ore_iron';
}

export function bulkHaulPayoutForChunk(chunk) {
  const commodityId = chunkCommodity(chunk);
  const massU = bulkChunkMass(chunk);
  const basePrice = Math.max(0, Number(chunk && chunk.data && chunk.data.basePrice) || commodityBasePrice(commodityId));
  const gross = massU * basePrice * BULK_HAUL_PAY_MULT;
  const fee = gross * BULK_HAUL_REFINERY_FEE;
  return {
    massU,
    commodityId,
    basePrice,
    gross,
    fee,
    credits: Math.round(gross - fee),
  };
}

function isBulkHaulChunk(e) {
  return !!(e && e.alive !== false && e.type === 'asteroid' && e.data && e.data.isChunk && bulkChunkMass(e) > BULK_HAUL_MIN_U);
}

function isRefineryStation(state, stationId) {
  if (!state || !stationId) return false;
  const index = state.entityIndex;
  let entity = entityIndexFresh(state) && index && index.byStationId instanceof Map
    ? index.byStationId.get(stationId) : null;
  if (!(entity && entity.alive !== false && entity.type === 'station')) {
    const stations = queryLane(state, 'stations', _miningStationScratch, 'list');
    entity = null;
    for (let i = 0; i < stations.length; i++) {
      const candidate = stations[i];
      if (candidate && candidate.alive !== false && candidate.type === 'station'
        && candidate.data && candidate.data.stationId === stationId) {
        entity = candidate;
        break;
      }
    }
    _miningStationScratch.length = 0;
  }
  const data = entity && entity.data;
  if (data && (data.stationTypeId === 'refinery' || data.type === 'refinery' || data.kind === 'refinery')) return true;
  for (const sector of Object.values(state.world && state.world.sectors || {})) {
    for (const station of sector.stations || []) {
      if (station && station.id === stationId) return station.type === 'refinery' || (station.services || []).includes('refine');
    }
  }
  return false;
}

function playerModSum(state, key) {
  if (!state || !key) return 0;
  const player = state.entities && state.entities.get && state.entities.get(state.playerId);
  const fittings = player && player.data && Array.isArray(player.data.fittings) ? player.data.fittings : [];
  let sum = 0;
  for (const id of fittings) {
    const mod = id && MODULE_BY_ID.get(id);
    const value = mod && mod.mods && Number(mod.mods[key]);
    if (Number.isFinite(value)) sum += value;
  }
  return sum;
}

/** Reach of the Swarm Magnet drop while its window is open (0 otherwise). Written by swarmDrops. */
export const SWARM_DROP_MAGNET_RANGE = 6000;
export function swarmDropMagnetRange(state) {
  const until = state && state.swarmDropMagnetUntil;
  return Number.isFinite(until) && Number.isFinite(state.simTime) && state.simTime < until
    ? SWARM_DROP_MAGNET_RANGE : 0;
}

/**
 * Ore-pickup magnet radius for the ordinary freeflight scoop.
 * Single resolve path: max(MAGNET_RANGE floor, ships-owned derived.magnetRange).
 * If derived is missing (lab fixtures), re-scan fittings once so the scoop still works.
 * Exported for focused characterization tests (not a new runtime policy layer).
 */
export function playerPickupMagnetRange(state, playerEntity = null) {
  const player = playerEntity
    || (state && state.entities && state.entities.get && state.entities.get(state.playerId))
    || null;
  const derived = player && player.data && player.data.derived;
  let fromDerived = derived && Number(derived.magnetRange);
  if (!(Number.isFinite(fromDerived) && fromDerived > 0)) {
    fromDerived = maxFittedMagnetRange(player);
  }
  const range = Number.isFinite(fromDerived) && fromDerived > MAGNET_RANGE ? fromDerived : MAGNET_RANGE;
  return range + swarmMagnetPickupBonus(state);
}

function maxFittedMagnetRange(player) {
  if (!player || !player.data) return 0;
  const fittings = Array.isArray(player.data.fittings) ? player.data.fittings : [];
  let max = 0;
  for (const id of fittings) {
    const mod = id && MODULE_BY_ID.get(id);
    const value = mod && mod.mods && Number(mod.mods.magnetRange);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max;
}

/**
 * Returns true if an entity is latched/tethered to the player via Massline rope,
 * preventing _updatePickups from magnet-vacuuming or scooping it into the hold.
 * Covers state.player.tether, player.tether, combat.attachments authority,
 * player.masslineTelemetry, and entity-level latched/tethered flags.
 */
function salvagePoolHasCargo(data) {
  const pool = data && data.salvagePool;
  if (!pool || typeof pool !== 'object') return false;
  for (const qty of Object.values(pool)) {
    if (finiteWholePickupAmount(qty) > 0) return true;
  }
  return false;
}

/** A CUT on a wreck that already owns a finite ledger/pool strips that lot instead of minting panels. */
function cutRoutesToDrain(target) {
  const d = target && target.type === 'wreck' ? target.data : null;
  if (!d) return false;
  return !!d.salvageSourceKey || (d.physicalCustodyOnly !== true && salvagePoolHasCargo(d));
}

function payloadHasCollectibleContent(data) {
  const pool = data && data.salvagePool;
  if (pool && typeof pool === 'object' && Object.keys(pool).length > 0) {
    return salvagePoolHasCargo(data);
  }
  return !!(data && data.commodityId && finiteWholePickupAmount(data.amount) > 0);
}

export function isMasslineLatchedPickup(state, player, entity) {
  if (!entity) return false;
  const id = entity.id;
  if (id == null) return false;
  const idStr = String(id);

  // 1. Direct flags on entity or entity.data. A bare tether payload is a tow, not scrap.
  //    One that holds a salvage pool is cargo unless a live rope is actually on it.
  const d = entity.data;
  if (d && (d.masslineLatched || d.latched || d.tethered)) return true;
  if (d && d.tetherPayload && !salvagePoolHasCargo(d)) return true;
  if (entity.masslineLatched || entity.latched || entity.tethered) return true;

  // 2. state.player.tether mirror or player.tether entity field. The mirror's only live id is
  //    targetId — tetherGameplay mirrors it from the attachment record; attachedId and
  //    targetEntityId have no writers. A recycled id can still name the stale occupant until
  //    the authority sweeps, so validate against the tether's own record when it stamps one.
  const attachments = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  const entityGen = occupantGenerationOf(entity);
  const tether = (state && state.player && state.player.tether) || (player && player.tether);
  if (tether && tether.active !== false) {
    if (tether.targetId != null && (tether.targetId === id || String(tether.targetId) === idStr)) {
      const rec = attachments && tether.attachmentId != null ? attachments[tether.attachmentId] : null;
      const recGen = rec && rec.targetGeneration;
      if (recGen == null || recGen === entityGen) return true;
    }
  }

  // 3. state.player.masslineTelemetry
  const telem = state && state.player && state.player.masslineTelemetry;
  if (telem && telem.targetId != null && (telem.targetId === id || String(telem.targetId) === idStr)) {
    return true;
  }

  // 4. Combat attachments authority (SG-02 / SG-03). Only att.targetId is a live field —
  //    attachedId/bodyBId/targetEntityId have no writers. Generation-proof the read the same
  //    way the authority's occupantMismatch does: a recorded generation that no longer matches
  //    the live occupant means the id was recycled; legacy records without a stamp keep the
  //    bare read.
  const playerId = (player && player.id != null) ? player.id : (state && state.playerId);
  if (attachments && typeof attachments === 'object') {
    const pStr = playerId != null ? String(playerId) : null;
    for (const att of Object.values(attachments)) {
      if (!att || att.state === 'broken' || att.state === 'detached' || att.state === 'pruned') continue;
      const isPlayerAttachment = pStr != null && (
        (att.ownerId != null && String(att.ownerId) === pStr) ||
        (att.sourceId != null && String(att.sourceId) === pStr) ||
        (att.bodyAId != null && String(att.bodyAId) === pStr)
      );
      if (isPlayerAttachment) {
        if (att.targetId != null && (att.targetId === id || String(att.targetId) === idStr)
          && (att.targetGeneration == null || att.targetGeneration === entityGen)) return true;
      }
    }
  }

  return false;
}
