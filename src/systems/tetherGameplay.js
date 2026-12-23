// Tether gameplay system (GDD 2.0 §4.3, BUILD_PLAN WS-D1).
// Consumes the locked input action contract and wires the existing SG-03/SG-02 attachment
// service into player flight. SG-02 owns momentum exchange; this system only targets,
// reels, cuts, and emits player-facing gameplay events.
//
// A precise pick gets first choice. On a missed player press the Line grabs
// the reachable surface closest to the press, or to the ship without aim.
// AL-HF-08: rock obstruction is answered by the production provider in world/asteroidField.js for
// ADMISSION only (selection and the fresh press both fail closed with the same blocked reason the
// latch will consume). A physics/terrain owner may still override isMasslineObstructed. A line
// already carried is never severed because a rock crosses it.
import { stampPlayerThrow } from './collisionConsequences.js';
import { openingLessonRock } from '../onboarding/openingQuiet.js';
import { lockedBody, lockedKind } from '../combat/aimPoint.js';
import { entityIndexLane, entityIndexReady } from '../core/entityIndexRead.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';
import {
  aimAffinity,
  copyMasslineReasons,
  createAimField,
  createMasslineRankScratch,
  MASSIVE_ANCHOR_MIN_MASS,
  rankMasslineIntent,
  stabilizeMasslineSelection,
} from '../combat/masslineTargetScoring.js';
import { automaticMasslineBreakAllowed, effectiveTetherMaxLength, latchReachAllowance, resolveWinchBrace, withinLatchReach, WINCH_BRACE } from '../combat/attachments.js';
import { tickLineHeadBehaviors, playerLineHeadId, tryBarbHook, trySealMark } from '../combat/lineHeadBehaviors.js';
import { stepLatchRepair } from '../combat/latchRepair.js';
import { entityLocalPointToWorld, worldPointToEntityLocal } from '../combat/geometry.js';
import { occupantGenerationOf } from '../core/entity.js';
import { INPUT_WINDOWS } from '../data/inputWindows.js';
import { hullClassForMass, seamAtContact } from '../data/hullFractureSeams.js';
import { carryFractureSocket, contextualAttachmentWorlds, towAnchorAtCenterOfMass } from './attachmentWorlds.js';
export { contextualAttachmentWorlds } from './attachmentWorlds.js';
import { hitContactGeometry, publishHitstunImpulse, signedHitSide } from '../combat/impulseKernel.js';
import { hasStepSpatialQuery, queryNearbyEntities, queryStepCandidates, STEP_MASK } from '../core/spatialQuery.js';
import {
  collectMasslineObstructionRocks,
  isMasslineObstructed as isAsteroidMasslineObstructed,
  promoteAsteroidFieldRock,
  queryAsteroidField,
} from '../world/asteroidField.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { isSwarmRun } from '../core/runState.js';
import { HAUL } from '../data/haul.js';
import { ropeKeepsBody } from '../combat/haulState.js';
import { isHostileToPlayer } from './scanner.js';
import { resolveEntitySelection } from '../ui/sim/stableSelection.js';
import { isMassSeedTetherEligible, massSeedLatchPreview } from './massSeed.js';
import { specialistPlanByEnemyId } from '../ai/specialistPlans.js';
import { lineSweepContact } from './masslineImpacts.js';
import { bodyMassT } from '../data/lineProgression.js';
import { THROW_CLASS_MAX_MASS } from '../data/survivalWaves.js';
import { createCadenceWinch, stepCadenceWinch, readCadencePair, rateCadenceTechnique } from './masslineControlLaw.js';
// FB-013 — the copy owner for first-use lines. Pure data (no DOM, no Three.js), the same module
// onboarding's _showHint speaks through, so a head's line and a rail line share one vocabulary.
import { firstUseLine } from '../onboarding/firstUse.js';
import { swarmReelRateScale } from './playerModifiers.js';
import { pilotHas } from '../data/pilotTree.js';
import { isFlungRelease } from './masslineThrow.js';
import { behindShutGate } from './foundryGate.js';
import { entityIsPresented, ledgerAwarePos, resolveWorldPresentationEntity } from '../world/presentationSources.js';

const TETHER_DEF_ID = 'tether_standard';
// The lines F holds. Saves can still restore a pilot line of the older massline definition.
const PLAYER_LINE_DEF_IDS = new Set([TETHER_DEF_ID, 'attachment_massline']);
// PQ-137.09 — the tag a shared helm loss carries, and the loop guard. A shared tumble never
// propagates again: one hit crosses the rope once, in the direction the rope actually runs.
const TETHER_SHARE_SOURCE = 'tether_share';
// A taut line transmits; a slack one does not. These are the attachment authority's own phases.
const TETHER_TAUT_PHASES = new Set(['capture', 'loaded', 'overload']);
// Bound on how many lines one tumble may cross in a tick (a hull can carry a massline and a
// bridle end at once; it can never carry a fleet of them).
const TETHER_SHARE_MAX_LINKS = 4;
export const TWIN_BRIDLE_DEF_ID = 'attachment_twin_bridle';
export const TWIN_BRIDLE_HEAD_ID = 'twin_bridle';
// PQ-031.00: the second latch is the throw, not a lingering setup mode. Keep the A endpoint
// alive for only the authored combat-range throw window; all elapsed time comes from simTime.
export const TWIN_BRIDLE_SETUP_S = 2;
export const ELASTIC_WHIP_HEAD_ID = 'elastic_whip';
export const ELASTIC_WHIP_SPRING_K = 260;
export const ELASTIC_WHIP_SPRING_ZETA = 0.28;
export const ELASTIC_WHIP_MAX_STRETCH_RATIO = 1.44;
export const ELASTIC_WHIP_GLOW_STRETCH_RATIO = 0.28;
const MONOFILAMENT_HEAD_ID = 'monofilament_sweep';
// FB-013 — every head announces itself: one hud:firstUse line per silent head, keyed to the
// head's defining event (tractor capture, coupler lock, sweep cut, whip snap). Copy lives in
// hudAttention.FIRST_USE_LINE; once-only bookkeeping rides state.player.hints like _showHint.
const HEAD_FIRST_USE_KEYS = Object.freeze({
  tractor: 'masslineTractor',
  frame_coupler: 'masslineCoupler',
  [MONOFILAMENT_HEAD_ID]: 'masslineSweep',
  [ELASTIC_WHIP_HEAD_ID]: 'masslineWhip',
});
// FB-006 — hitchhiking is a named state, not a traffic flag: a taut line to an anchor that
// outpaces the player by RIDE_SPEED_MARGIN_WU_S for RIDE_ENTER_S continuously IS a ride. The
// margin is absolute (a liner two hulls over is not a ride) and the window is sim-time, so a
// fixed seed reproduces it exactly.
export const RIDE_SPEED_MARGIN_WU_S = 6;
export const RIDE_ENTER_S = 0.5;
// TEACH-12 / INF-013: authored threshold where a latched body qualifies as a far heavier anchor
export const MASS_ANCHOR_RATIO = 3;
// The Monofilament head's cut cost: every taut cut loads the blade's own line with a fifth of its
// stored-load rating, on the same envelope as its tension. Cutting a few lines in one pass makes the
// blade sing; cutting five or more in a rush can part it after the warning. Slack never cuts.
export const MONOFILAMENT_CUT_LOAD = 0.2;
// Full reduced-mass coupling: the blade dumps its transverse momentum into what it cuts.
const MONOFILAMENT_SWEEP_COUPLING = 1;
const MONOFILAMENT_STAGGER_TRAVEL_PAD = 32;
export const NPC_LINE_CUT_TAUT_RATIO = 0.92;
export const HOSTILE_SWEEP_BEHAVIOUR = 'taut_one_pass';
const NPC_BRIDLE_CUT_COOLDOWN_TICKS = 90;
// SF-023 (PB-MASS-A): the cutter's commit window. A taut hostile blade whose gap to a player
// line is closing fast enough to bite inside this horizon publishes WHERE on the rope the cut
// lands — a located warning, distinct from the generic swing-threat alarm. The at-contact read
// stays with HOSTILE_SWEEP_* below; this is the approach half of the same geometry.
export const SWEEP_COMMIT_WINDOW_S = 1.2;
const SWEEP_COMMIT_MIN_CLOSING_WU_S = 8;   // slower "approach" never reaches the line in the window
const SWEEP_COMMIT_MAX_DISTANCE_WU = 96;   // farther approaches belong to the generic swing threat
// SF-024: a taut, commanded pull that produces no span change while a collidable body sits on the
// load or on the rope is a SNAG — a readable state, not a silent clip or a frozen control.
const SNAG_STRETCH_MIN_WU = 0.5;           // the rope must be genuinely loaded, not just taut
const SNAG_STALL_TICKS = 24;               // ~0.4 s of impeded pull before the snag speaks
const SNAG_CLEAR_TICKS = 6;                // solver-noise forgiveness before the mark clears
const SNAG_PULL_SPEED_MIN_WU_S = 14;       // a hauling hull is pull intent even without reel
const SNAG_TARGET_SPEED_MAX_WU_S = 6;      // a load slower than this is not progressing
const SNAG_SPAN_RATE_EPS_WU_S = 1;         // |span rate| below this = the pull is gaining nothing
const SNAG_CONTACT_MARGIN_WU = 3;          // contact grace between hull skins
const SNAG_QUERY_PAD_WU = 60;              // local obstacle search padding around the line
const NPC_BRIDLE_CUT_RANGE_WU = 180;
const NPC_ACE_BRIDLE_CUT_RANGE_WU = 220;
const NPC_ACE_BRIDLE_CUT_PHASES = new Set([
  'engine_flare', 'strike', 'commit', 'control', 'anchor_hold', 'broadside_fire', 'screen_hold', 'fire_window',
]);
const STRAIN_EVENT_INTERVAL_S = 0.2;
// PLAY-SWING (director 12-20): release adds at most 130 m/s along the flight
// path, capped at 45% of speed, rising with actual orbital angular speed — a
// full fast orbit throws clearly further than a lazy half turn.
const LINE_DETACH_BOOST_DV = 130;
const LINE_DETACH_SHARE = 0.45;
const LINE_DETACH_MIN_SPEED = 8;
// PLAY-SWING contact kick: the latch itself gives the pilot a small push along
// the swing tangent — 12% of the relative tangential speed, clamped [8, 30]
// m/s. No kick at relative rest (nothing to swing along), and none when the
// anchor is the lighter body (arm share under 0.5: the load swings instead).
const CONTACT_KICK_SHARE = 0.12;
const CONTACT_KICK_MIN_DV = 8;
const CONTACT_KICK_MAX_DV = 30;
const CONTACT_KICK_MIN_TANGENTIAL = 1;
const CAST_WINDOW_S = .2;
const RELATCH_COOLDOWN_S = 0.25;   // after cut/break — prevents same-press ghost re-latches
const CAPTURE_SLACK_S = 0.1;
const STRETCH_EPSILON = 0.05;
// Overnight B1: soft latch was pixel-tight at combat speed. Base grace is generous; Flyby Focus
// multiplies further via latchGraceScale(state). Exported for check:overnight:playable.
export const CURSOR_LATCH_GRACE = 64;
export const CURSOR_LATCH_GRACE_MAX = 128;
export const AIM_RAY_GRACE = 22;
export const AIM_RAY_GRACE_MAX = 64;
const ACQUISITION_REFRESH_S = 0.08;
const ACQUISITION_VALID_S = 0.28;
const INTENT_HISTORY_S = 0.28;
const STRONG_TURN_THRESHOLD = 0.42;
// A Swarm body counts as "in the aim" for the throwable-hostile preference at this cursor
// affinity (about two ship-lengths of cursor miss). Below it the cursor is pointing elsewhere.
const SWARM_AIM_FLOOR = 0.25;
const SWARM_PAINT_MARGIN = 0.30;
const SLINGSHOT_STATE_S = 1.0;
const SLINGSHOT_SPEED_MULT = 1.4;
const DRILL_APPROACH_CLEARANCE_WU = 12;
const DRILL_APPROACH_DISTANCE_EPSILON_WU = 3;
const DRILL_APPROACH_SPEED_EPSILON_WU_S = 5;
const DRILL_APPROACH_REST_LENGTH_EPSILON_WU = 0.25;
const DRILL_APPROACH_MAX_ACCEL_WU_S2 = 90;
const DRILL_APPROACH_POSITION_GAIN = 3.5;
const DRILL_APPROACH_VELOCITY_GAIN = 2.6;
const DRILL_APPROACH_MAX_SURFACE_WU = 220;
const DRILL_APPROACH_TIMEOUT_S = 8;
// The rover goes down once the ship is parked at the rock and steady. "Parked" used to also mean
// "the Line is exactly its commanded length", which a small rock can never satisfy: the parked gap
// is shorter than the Line's minimum length, so the Line hangs slack for ever and the approach
// timed out in silence. A slack Line at its minimum is settled, and a ship that has simply held
// station for this long is settled whatever the Line is doing (a spinning rock keeps moving its
// anchor, so the commanded length never stops changing).
const DRILL_APPROACH_STEADY_HOLD_S = 1.5;
// Presentation load (massline rung 04): phase floors so the cable reads "working" the moment the
// phase says so, even while the physical rating ratio (strain) is still low. strain*2.5 lets real
// tension overtake the floor. tether.load is presentation-only — tether.strain stays the untouched
// physical ratio, while tether.automaticBreakAllowed carries the attachment authority's canonical
// answer about whether that ratio can actually culminate in automatic failure.
const LOAD_STRAIN_GAIN = 2.5;
const LOAD_BASE_BY_PHASE = Object.freeze({ slack: 0, capture: 0.35, loaded: 0.55, overload: 0.9 });
// SFQ-B026 — the actionable tension estimate. The raw input is the SAME three-leg comparison the
// attachment authority's break decision reads (lastTension/lastImpulse/lastYank vs the live
// breakPolicy, src/combat/attachments.js updateTelemetryAndBreak) — real constraint load vs real
// breaking threshold, never invented from line length or phase. Only the DISPLAYED number is
// smoothed: fast attack so a climb toward the envelope is readable inside the 15-tick (250 ms)
// warning lease the authority grants, slower release so the bar does not chatter. The physical
// inputs and tether.strain are never smoothed or rescaled for presentation.
const ESTIMATE_ATTACK_TAU_S = 0.09;
const ESTIMATE_RELEASE_TAU_S = 0.35;
// Acquisition/snag domains: everything the Line can foul or grab except transient
// dressing and shots, which isAttachable/_snagObstacleEligible refuse anyway unless
// explicitly tetherable (a stamped fx/projectile keeps the exact-candidate route).
const ACQUIRE_TYPES = Object.freeze([
  'ship', 'drone', 'station', 'asteroid', 'wreck', 'debris', 'payload', 'pickup', 'prop',
  'planet', 'gate', 'container', 'fauna', 'mine', 'vectormine', 'charge', 'bomb', 'massSeed',
  'fieldEmitter', 'masslineSnareAnchor', 'beacon', 'derelict', 'rock',
]);
const SNAG_TYPES = Object.freeze([...ACQUIRE_TYPES, 'projectile']);
const _sameOccupant = (state, e) => { const cur = state?.entities?.get?.(e?.id); return !cur || cur === e; };
function releaseRestLength(state) {
  const telemetry = state && state.player && state.player.masslineTelemetry;
  const tether = state && state.player && state.player.tether;
  return finite(tether && tether.restLength, finite(telemetry && telemetry.restLength));
}
const TRANSIENT_NON_TETHERABLE_TYPES = new Set(['projectile', 'fx']);
const LARGE_BRIDLE_ENDPOINT_TYPES = new Set(['station', 'asteroid', 'massSeed', 'fieldEmitter', 'planet']);
const LINE_CONTROL_DENIAL_COPY = Object.freeze({
  load_limit: 'line load too high',
  minimum_length: 'minimum line length reached',
  maximum_length: 'maximum line length reached',
  reel_unavailable: 'winch unavailable',
  attachment_missing: 'line no longer attached',
  spool_out: 'the spool is out',
});
const CUT_DENIAL_COPY = Object.freeze({
  attachment_missing: 'line already gone',
  not_attachment_owner: 'not your line',
  physics_port_unavailable: 'winch unavailable',
  cut_rejected: 'the line holds',
});
// Fallback when a denial reason has no authored line: a readable phrase, never a raw slug.
function humanizeReasonSlug(reason) {
  return String(reason).replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}
const NO_REEL_RESULT = Object.freeze({ changed: false, reason: null, attachment: null });
// What the line shows and sounds like while the winch winds a catch in by itself: a reel held in.
const WINDING_IN = Object.freeze({ lineControl: true, lineLength: -1, orbitDirection: 0, pump: false });
const WOUND_IN_EPSILON_WU = 1e-3;

/** The player's own spool is dead. A hull with no spool subsystem is not blocked. */
export function playerTetherSpoolOut(state, player) {
  const book = state && state.combat && state.combat.entities;
  if (!book || !player || player.id == null) return false;
  const runtime = book[String(player.id)];
  const spool = runtime && runtime.subsystems && runtime.subsystems.subsystem_tether_spool;
  return !!(spool && spool.effectiveDisabled === true);
}

// ── OVH-01c2 — the Rigger's Pilot Tree reads (06 §2.2) ──────────────────────────────────────
// Pure pilot-record reads; every helper is the identity for a run with no pilot record, so
// Adventure, NPCs and a pick-less Swarm run stay byte-identical.

// rigger_quick_latch — inside 120 WU the latch answers immediately: the acquisition hold is dropped
// for a challenger that close, instead of waiting out the 200 ms Schmitt window (the press path
// already consumes a fresh snapshot on its own tick). The switch margin is only halved, never
// removed: with no margin at all two near-equal close targets traded the preview every tick and the
// reticle flickered (LATCH-2).
const QUICK_LATCH_RANGE_WU = 120;
const QUICK_LATCH_SWITCH_MARGIN = INPUT_WINDOWS.switchMargin * 0.5;
const QUICK_LATCH_INSTANT_MARGIN = INPUT_WINDOWS.instantMargin * 0.5;
function quickLatchChallengerNear(state, player, snapshot) {
  if (!pilotHas(state, 'rigger_quick_latch')) return false;
  const best = snapshot.ranked.find((record) => record.score > 0) || snapshot.ranked[0];
  if (!best || !player || !player.pos) return false;
  const entity = snapshot.byId.get(best.id);
  if (!entity || !entity.pos) return false;
  const surface = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z)
    - Math.max(0, finite(entity.radius, 0));
  return surface <= QUICK_LATCH_RANGE_WU;
}

/** One number from the pilot's hull signature (src/data/ships.js); 1 on every other hull. */
function hullRule(state, player, key) {
  return positive(player && player.id === state?.playerId ? player.data?.derived?.signature?.[key] : 1, 1);
}

export const tetherGameplay = {
  id: 'tetherGameplay',
  name: 'tetherGameplay',

  init(ctx) {
    for (const unsubscribe of this._acquisitionUnsubs || []) unsubscribe();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._targetScratch = [];
    this._fieldTargetScratch = [];
    this._obstructionScratch = [];
    this._obstructionBounds = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
    this._eligibleScratch = [];
    this._deniedScratch = [];
    this._denialById = new Map();
    this._byId = new Map();
    this._eligibleIdSet = new Set();
    this._aimFieldScratch = {};
    this._aimAffScratch = {};
    this._rankScratch = createMasslineRankScratch();
    this._swarmThrowableScratch = [];
    this._resetRuntime('init');
    this._insideTetherUpdate = false;
    const onAuthorityBroken = (payload) => {
      // Cuts that happen inside update() already own their emit protocol. Authority breaks that
      // land later in the same tick (target gone, physics cut) must drop the HUD mirror immediately
      // so a freeze after MASSLINE BROKEN cannot keep painting TETHER LOCKED.
      if (this._insideTetherUpdate) return;
      const state = this.state;
      const kernel = combatKernel(this);
      const attachments = kernel && kernel.attachments;
      if (!attachments || !state) return;
      // D235 — the reconcile still runs now (mirror, latch cooldown, drill cancel all drop
      // inside this dispatch) but its tether:broke/tether:released echo defers to the next
      // update's _flushDeferredLineEcho: audio binds tether:broken after this system, so an
      // echo inside this dispatch reaches the crack verb before the snap's dedupe stamp and
      // double-voices crack THEN snap.
      this._reconcileActive(attachments, state, { deferEcho: true });
      const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
      const now = Number.isFinite(state.simTime) ? state.simTime : (state.tick || 0) / 60;
      if (player) this._reconcileTwinBridle(attachments, state, player, now);
    };
    this._acquisitionUnsubs = typeof this.bus?.on === 'function'
      ? [
          this.bus.on('save:loaded', () => this._resetRuntime('load', 'save_loaded')),
          this.bus.on('game:new', () => this._resetRuntime('newGame', 'new_game')),
          this.bus.on('game:started', () => this._resetRuntime('newGame', 'new_game')),
          this.bus.on('player:death', () => this._retirePlayerLines(this.state, 'endpoint_lost')),
          this.bus.on('player:respawn', () => this._retirePlayerLines(this.state, 'endpoint_lost')),
          this.bus.on('ship:controlChanging', () => this._retirePlayerLines(this.state, 'helm_transfer')),
          this.bus.on('sector:exit', () => this._resetRuntime('sector', 'sector_exit')),
          this.bus.on('sector:enter', () => this._resetRuntime('sector', 'sector_enter')),
          this.bus.on('tether:broken', onAuthorityBroken),
          this.bus.on('tether:latched', (payload) => {
            try {
              const st = this.state;
              if (!st || !payload || payload.targetId == null) return;
              const pl = st.entities && st.entities.get ? st.entities.get(st.playerId) : null;
              const target = st.entities.get(payload.targetId);
              if (!pl || !target) return;
              tryBarbHook(st, pl, target, this.bus);
              trySealMark(st, pl, target, this.bus);
            } catch (_) { /* head behavior never blocks a latch */ }
          }),
          this.bus.on('tether:releaseRated', (payload) => {
            try {
              const st = this.state;
              if (!st || !payload?.deliberate || payload.targetId == null
                || (payload.sourceId != null && payload.sourceId !== st.playerId)) return;
              const target = st.entities.get(payload.targetId);
              if (!target || target.alive === false || (payload.targetGeneration != null
                && occupantGenerationOf(target) !== payload.targetGeneration)) return;
              stampPlayerThrow(st, target);
              const headId = st.player && st.player.lineHeadId;
              const pl = st.entities && st.entities.get ? st.entities.get(st.playerId) : null;
              const head = headId || (pl && pl.data && pl.data.lineHeadId);
              if (head !== 'head_breaker' && head !== 'head_bell') return;
              if (target) {
                target.data.thrownByLineHead = head;
              }
            } catch (_) { /* stamp best-effort */ }
          }),
          this.bus.on('drill:approachRequested', (payload) => this._requestDrillApproach(payload)),
          this.bus.on('combat:tumbled', (payload) => this._shareHelmLoss(payload)),
          this.bus.on('ai:doctrinePhase', (payload) => this._handleNPCBridleCounterplay(payload)),
          this.bus.on('pickup:collected', (payload) => this._onLatchedPayloadAcceptance(payload)),
          this.bus.on('run:wavePlanned', (payload) => this._onSwarmRoundBoundary(payload)),
          // The plate's kick is already in the impulse authority. Drop the line on the
          // next tether tick so the tow is thrown instead of hauled back onto the rope.
          this.bus.on('charge:combo', (payload) => {
            if (payload && payload.combo === 'anchorKick') this._pendingLatchThrow = true;
          }),
        ]
      : [];
    this._resetPhaseMirror();
  },

  update(dt, state) {
    this._insideTetherUpdate = true;
    try {
      // D235 — the deferred authority-break echo goes out in this first in-update slot,
      // ahead of _updateTetherGameplay's mode/aliveness early-outs so a docked or dead
      // tick still delivers the receipt, and inside the flag so a nested tether:broken
      // still meets the update's own emit protocol.
      this._flushDeferredLineEcho(state);
      // OVH-07 Line heads: tie TTLs, magnet accretion, spore rot damping. Runs even when the
      // ordinary tether flow early-outs so world-to-world ties still expire on schedule.
      try {
        const kernel = combatKernel(this);
        tickLineHeadBehaviors(state, kernel && kernel.attachments, dt, this.bus);
      } catch (_) { /* line-head behavior never stalls the tether tick */ }
      this._updateTetherGameplay(dt, state);
    }
    finally { this._insideTetherUpdate = false; }
    // The line's own phase was just mirrored. Hull climbs only while that line is taut.
    if (state && state.mode === 'flight') stepLatchRepair(state, dt, this.bus);
  },

  _updateTetherGameplay(dt, state) {
    this._tickSlingshotState(state, dt);
    if (state.mode !== 'flight') {
      this._cancelDrillApproach('flight_exit');
      this._endTwinBridleForBoundary(state, 'flight_exit');
      this._resetRuntime('gesture');
      this._resetPhaseMirror();
      this._mirror(state, null, 0);
      this._clearAcquisitionPreview(state);
      return;
    }
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    if (!player || !player.alive || (player.flags && player.flags.docked)) {
      this._cancelDrillApproach('controller_unavailable');
      this._endTwinBridleForBoundary(state, 'controller_unavailable');
      this._resetRuntime('gesture');
      this._resetPhaseMirror();
      this._mirror(state, null, 0);
      this._clearAcquisitionPreview(state);
      return;
    }

    const kernel = combatKernel(this);
    const attachments = kernel && kernel.attachments;
    if (!attachments) {
      this._cancelDrillApproach('attachment_authority_unavailable');
      // Readable failure: missing attachment authority must not swallow a latch press silently.
      if (state.input?.actions?.tetherFire) {
        this.bus.emit('tether:latchDenied', {
          reason: 'attachment_authority_unavailable',
          ...this._lineActionFields(state, 'latch'),
        });
      }
      this._clearAcquisitionPreview(state);
      return;
    }

    const actions = state.input?.actions;
    const now = Number.isFinite(state.simTime) ? state.simTime : state.tick / 60;
    this._reconcileActive(attachments, state);
    this._adoptExisting(attachments, state);
    this._cutNpcLinesWithMonofilament(attachments, state, player, dt);
    this._staggerLightsWithMonofilament(attachments, state, player, dt);
    this._cutPlayerLinesWithHostileSweep(attachments, state, player);
    // The sweep breaks the line after the reconcile above, and the broken listener
    // no-ops while this update owns the tick. Drop the mirror now so the snap pill
    // is not cleared as if the cable were still live.
    this._reconcileActive(attachments, state);
    this._startPendingDrillApproach(attachments, state, player);
    this._reconcileTwinBridle(attachments, state, player, now);
    this._adoptTwinBridle(attachments, state, player);
    const masslineCommand = actions && actions.massline;
    const lineLengthCommand = masslineCommand && masslineCommand.lineControl
      ? finite(masslineCommand.lineLength, 0)
      : finite(actions && actions.reelDelta, 0);
    const reelHeld = lineLengthCommand < 0;
    const cadence = this._ensureCadenceRuntime(state, this._active && this._active.attachmentId);
    if (lineLengthCommand === 0) { cadence.winch.velocity = 0; cadence.winch.lastDelta = 0; cadence.phase = 'coast'; }

    // A short first-press buffer follows one moving life through a brief
    // obstruction. A new gesture or loss of pilot control cancels it.
    const pending = !this._active && !actions?.tetherFire && !actions?.tetherCut
      && !state.input?.blocked && !state.ui?.screenStack?.length
      && this._pendingCast?.player === player ? this._pendingCast : null;
    this._pendingCast = null;
    const forcedRelease = this._pendingLatchThrow || this._roundBoundaryCut;
    const roundCut = this._roundBoundaryCut && !this._pendingLatchThrow;
    this._pendingLatchThrow = this._roundBoundaryCut = false;
    if (this._active) {
      this._clearAcquisitionPreview(state);
      const boundAttachment = attachments.get(this._active.attachmentId);
      const target = state.entities.get(this._active.targetId);
      // Validate the endpoints before any deliberate cut can bill a recycled body.
      const lost = lostLineEndpoint(boundAttachment, player, target);
      if (lost) {
        if (boundAttachment?.state === 'active') attachments.cut(boundAttachment.id, player.id, lost);
        this._reconcileActive(attachments, state);
        return;
      }
      // The joint wins over the gesture's older mirror, even during a reel or
      // drill approach. One press ends custody and cannot acquire a second body.
      const cut = masslineCommand?.cut || actions?.tetherCut;
      if (cut || actions?.tetherFire || forcedRelease) {
        const phase = cut ? 'cut' : actions?.tetherFire ? 'latch' : null;
        const fields = phase && this._lineActionFields(state, phase);
        if (!forcedRelease && !this._drillApproach && cut && this._handOffSelectedPair(state, kernel, player, boundAttachment, target)) return;
        this._publishTow(attachments, state, player, target, boundAttachment, dt, masslineCommand, 0);
        this._cutActive(attachments, state, player, now, fields, roundCut && !phase);
        return;
      }
      const requestedApproach = this._drillApproach;
      const approachReelDelta = requestedApproach
        ? this._drillApproachReelDelta(attachments, state, player, target)
        : null;
      const approach = this._drillApproach;
      const effectiveLineLengthCommand = Number.isFinite(approachReelDelta)
        ? approachReelDelta
        : lineLengthCommand;
      const lineCommandIsAxis = !Number.isFinite(approachReelDelta);
      const spoolOut = playerTetherSpoolOut(state, player);
      let reelResult = NO_REEL_RESULT;
      if (spoolOut && effectiveLineLengthCommand !== 0) {
        this._emitLineControlDenied(state, 'spool_out', effectiveLineLengthCommand, boundAttachment);
      } else {
        reelResult = effectiveLineLengthCommand === 0
          ? NO_REEL_RESULT
          : this._reelActive(
          attachments,
          effectiveLineLengthCommand,
          dt,
          state,
          player,
          target,
          { normalizedAxis: lineCommandIsAxis },
        );
      }
      const approachSpooling = !!approach && effectiveLineLengthCommand !== 0;
      const winding = this._windIn(attachments, state, player, target, boundAttachment, dt,
        lineLengthCommand, !!approach || spoolOut);
      this._updateReelStrength(approachSpooling || reelHeld || !!winding, reelResult.changed || !!winding?.changed, dt);
      if (approach && approachSpooling && !reelResult.changed) {
        this._cancelDrillApproach(reelResult.reason || 'reel_rejected');
      }
      if (!approach && effectiveLineLengthCommand !== 0 && !reelResult.changed && reelResult.reason) {
        this._emitLineControlDenied(state, reelResult.reason, effectiveLineLengthCommand, reelResult.attachment);
      } else if (effectiveLineLengthCommand === 0 || reelResult.changed) {
        this._lastLineControlDenial = null;
      }
      if (approach && this._drillApproach) {
        if (this._drillApproachSettled(attachments, player, target, state)) this._completeDrillApproach(state);
        else this._queueDrillApproachAssist(attachments, player, target, dt, state);
      }
      this._updateSnag(state, player, target, boundAttachment, effectiveLineLengthCommand);
      this._publishTow(attachments, state, player, target, boundAttachment, dt,
        approach ? { lineControl: true, lineLength: effectiveLineLengthCommand, orbitDirection: 0, pump: false }
          : winding && !masslineCommand?.lineControl ? WINDING_IN : masslineCommand,
        winding ? WINDING_IN.lineLength : effectiveLineLengthCommand);
      return;
    }

    this._reelStrength = 0;
    this._resetPhaseMirror();
    this._mirror(state, null, 0);
    const drillIntent = this._takeDrillLatchIntent(now);
    const retry = !drillIntent && !masslineCommand?.cut && pending;
    const wantsLatch = !!retry || (!actions?.tetherCut && !masslineCommand?.cut && (!!actions?.tetherFire || !!drillIntent));
    const lineActionFields = retry ? retry.fields : actions?.tetherFire && !drillIntent ? this._lineActionFields(state, 'latch') : null;
    if (wantsLatch && playerTetherSpoolOut(state, player)) {
      this.bus.emit('tether:latchDenied', { reason: 'spool_out', ...lineActionFields });
      return;
    }
    const bridleHeadActive = player.data?.derived?.masslineHeadId === TWIN_BRIDLE_HEAD_ID;
    const remoteBridleActive = state.player?.remoteMassline?.active
      && state.player.remoteMassline.kind === TWIN_BRIDLE_HEAD_ID;
    if (bridleHeadActive || this._bridleSetup || this._bridleActive || remoteBridleActive) {
      if (this.helpers?.masslineSnares?.clearPreview) this.helpers.masslineSnares.clearPreview();
      this._handleTwinBridle(attachments, kernel, state, player, now, wantsLatch, masslineCommand, bridleHeadActive);
      return;
    }
    const snareHeadActive = player.data?.derived?.masslineHeadId === 'transverse_snare';
    const remoteSnareActive = state.player?.remoteMassline?.active
      && state.player.remoteMassline.kind === 'transverse_snare';
    if (snareHeadActive || remoteSnareActive) {
      // A Transverse Snare press is a separate world-to-world transaction. Do not let it fall
      // through and also create the ordinary player-to-target line. The snare owner consumes the
      // same normalized latch/cut command but never receives reel, thrust, facing, or brake input.
      this._clearAcquisitionPreview(state);
      const snare = this.helpers && this.helpers.masslineSnares;
      if (snare && typeof snare.handleInput === 'function') {
        snare.handleInput({ state, player, wantsLatch, masslineCommand });
      } else if (wantsLatch || (masslineCommand && masslineCommand.cut)) {
        this.bus.emit('tether:latchDenied', { reason: 'snare_authority_unavailable' });
      }
      return;
    }
    if (this.helpers?.masslineSnares?.clearPreview) this.helpers.masslineSnares.clearPreview();
    const def = attachmentDef(kernel, TETHER_DEF_ID);
    // The nearest-only programmatic mode and the rover's exact request bypass the scored preview.
    const nearestOnly = state.input?.tetherMode === 'nearest' || !!drillIntent;
    const captured = retry ? retry.receipt : wantsLatch && !nearestOnly ? actions.tetherPreview : null;
    let marked = captured?.selected;
    if (marked && !marked.pointerPick && def) {
      const reach = effectiveTetherMaxLength(def, player, state);
      if (state.player?.targetKind === 'object') {
        const lock = lockedBody(state);
        if (lock && marked.targetId !== lock.id && withinLatchReach(player.pos, ledgerAwarePos(lock, state), lock, reach)) marked = null;
      }
    }
    if (marked && def && !retry && lessonRockForPress(this, player, def, state, captured.aim, marked.targetId)) marked = null;
    let selectionReceipt = marked ? captured : null;
    const tickNow = Math.trunc(finite(state.tick));
    const publishedReceipt = nearestOnly ? null : selectionReceipt || state.masslineAcquisition;
    const publishedTargetId = publishedReceipt && publishedReceipt.selected
      ? publishedReceipt.selected.targetId
      : null;
    const standingWasRendered = !!publishedReceipt
      && this._lastPreviewTick === tickNow - 1
      && publishedReceipt.validUntil >= now;
    if (!def || nearestOnly) {
      this._clearAcquisitionPreview(state);
    } else if (wantsLatch && !marked && (captured || liveTetherPointer(state) || acquisitionCursorActive(state))) {
      selectionReceipt = this._refreshAcquisitionPreview(player, def, state, now, true, true, null, captured?.aim);
      this._lastPreviewTick = tickNow;
    } else if (!marked) {
      if (!wantsLatch || !standingWasRendered) {
        this._refreshAcquisitionPreview(player, def, state, now, !standingWasRendered);
      }
      // Whatever stands now is what masslineHud renders at the end of THIS tick, refreshed or not.
      this._lastPreviewTick = tickNow;
    }
    if (!wantsLatch) return;
    // Readable failure reasons (T04): never fail latch silently. The ORDER below is load-bearing —
    // cooldown outranks a missing def (pinned by T04 §3 in test/tether-latch-eligibility.test.mjs).
    this._lastLatchDenial = null;
    const commandLatch = !nearestOnly || !def ? null
      : drillIntent ? this._acquireDrillTarget(player, def, state, drillIntent.asteroidId)
        : this._acquireCommandTarget(player, def, state);
    if (!nearestOnly && !selectionReceipt) selectionReceipt = state.masslineAcquisition;
    const candidate = nearestOnly ? commandLatch?.entity
      : lineTarget(state, selectionReceipt?.selected?.targetId);
    const playerPress = !nearestOnly && (retry || masslineCommand?.latch);
    const cooling = now < this._noRelatchUntil && (this._noRelatchTargetId == null
      || !candidate || candidate.id === this._noRelatchTargetId);
    if (cooling && (!playerPress || !def || this._noRelatchTargetId == null)) {
      this.bus.emit('tether:latchDenied', { reason: 'cooldown', ...lineActionFields });
      this._sayRoverRefused(drillIntent, 'cooldown');
      return;
    }
    if (!def) {
      // Attachment authority's established reason when the def is absent from the catalog.
      this.bus.emit('tether:latchDenied', { reason: 'unknown_attachment_def', ...lineActionFields });
      this._sayRoverRefused(drillIntent, 'unknown_attachment_def');
      return;
    }
    let latch = nearestOnly ? commandLatch : cooling ? null
      : this._consumeAcquisitionReceipt(player, def, state, now, null, selectionReceipt);
    // Only a free player cast can change targets. Scripted and rover requests
    // keep their exact identity. Recheck if the preview went stale before F.
    if (playerPress) {
      if (cooling) this._lastLatchDenial = { reason: 'cooldown' };
      if (latch && attachments.targetSocketBlocker?.(def.id, latch.entity.id)) {
        this._lastLatchDenial = { reason: 'target_socket_unavailable', targetId: latch.entity.id };
        latch = null;
      }
      const aim = captured?.aim || selectionReceipt?.aim || liveTetherPointer(state);
      if (!latch && !cooling && !retry && aim?.active
          && canBufferCast(player, candidate, def, state, this._lastLatchDenial?.reason)) {
        this._pendingCast = { player, fields: lineActionFields, until: now + CAST_WINDOW_S,
          receipt: { ...selectionReceipt, validUntil: now + CAST_WINDOW_S + 1e-6,
            selected: { ...selectionReceipt.selected, occupantGeneration: occupantGenerationOf(candidate) } } };
        return;
      }
      if (retry && !latch && now + 1e-6 < retry.until
          && ['blocked', 'out-of-range'].includes(this._lastLatchDenial?.reason)) {
        this._pendingCast = retry;
        return;
      }
      if (!latch && !retry) {
        latch = this._acquireCommandTarget(player, def, state, {
          aim, attachments, now, lostId: this._lastLatchDenial?.reason === 'target-lost'
            ? selectionReceipt?.selected?.targetId ?? aim?.pickId : null,
        });
        if (latch) selectionReceipt = null;
      }
    }
    let target = latch && latch.entity;
    if (!target) {
      const denial = this._lastLatchDenial || { reason: 'no-target' };
      if (denial.reason === 'out-of-range' && candidate?.pos) {
        if (selectionReceipt?.aim?.active) denial.aim = selectionReceipt.aim;
        denial.distance = distance2d(player.pos, ledgerAwarePos(candidate, state));
        denial.reach = effectiveTetherMaxLength(def, player, state);
        denial.occupantGeneration = occupantGenerationOf(candidate);
      }
      if (denial.reason !== 'no-target' && denial.targetId == null
          && selectionReceipt?.aim?.active !== true && state.player?.targetKind === 'object') {
        const pick = lockedBody(state);
        if (pick) denial.targetId = pick.id;
      }
      this.bus.emit('tether:latchDenied', lineActionFields ? { ...denial, ...lineActionFields } : denial);
      this._sayRoverRefused(drillIntent, denial.reason);
      return;
    }
    if (target.fieldResident) {
      target = promoteAsteroidFieldRock(state, target.id, this.helpers, 'tether') || target;
    }

    // Both ends leave the tether socket, or the measured hardpoint when the body has no socket.
    const attachWorlds = contextualAttachmentWorlds(player, target, latch.targetWorld);
    const result = attachments.create({
      defId: TETHER_DEF_ID,
      ownerId: player.id,
      targetId: target.id,
      ...attachWorlds,
    });
    if (!result || !result.ok || !result.attachment) {
      // Row 484 ROCK-FLAIL: a second catch past the line's per-owner limit is offered to the
      // flail chain before it denies — chained wrecks on the Line ARE the endgame weapon.
      // rockCore owns the chain and stamps offer.accepted when the link takes.
      if (result && result.reason === 'owner_attachment_limit'
          && def && def.massline && target && target.id != null) {
        const offer = { targetId: target.id, ownerId: player.id, accepted: false };
        this.bus.emit('massline:flailOffer', offer);
        if (offer.accepted === true) {
          this.bus.emit('tether:latched', { attachmentId: null, targetId: target.id, flail: true, ...lineActionFields });
          return;
        }
      }
      // Passthrough of the attachment authority's existing result.reason (e.g. owner_attachment_limit).
      this.bus.emit('tether:latchDenied', {
        reason: (result && result.reason) || 'create_failed',
        targetId: target.id,
        ...lineActionFields,
      });
      this._sayRoverRefused(drillIntent, (result && result.reason) || 'create_failed');
      return;
    }

    this._noRelatchUntil = 0;
    this._noRelatchTargetId = null;
    this._active = {
      attachmentId: result.attachment.id,
      targetId: target.id,
      type: TETHER_DEF_ID,
    };
    const catchDv = this._contactKick(player, target);
    this._resetPhaseMirror();
    this._lastStrainT = -Infinity;
    // Publish before any latch listener runs. The next press, first solved
    // collision and first submitted picture must all see this same joint.
    // Keep the consumed receipt through this tick for the selection readers.
    this._mirror(state, target.id, 0, result.attachment.restLength, 'slack', null, 0,
      automaticMasslineBreakAllowed(def, player, target), result.attachment.tetherPolicy?.headId);
    if (drillIntent) {
      // The promoted rock may carry a new id; the approach names the body the line is really on.
      this._pendingDrillApproach = { asteroidId: target.id, attachmentId: result.attachment.id };
    }
    // Truthfulness receipt: the latch reports WHICH rendered candidate it consumed, so a mismatch
    // between what the player saw and what they got is observable rather than a bug report.
    const selectedEntry = selectionReceipt && selectionReceipt.selected;
    const pMass = bodyMassT(player);
    const tMass = bodyMassT(target);
    const massRatio = pMass > 0 ? tMass / pMass : 1;
    this.bus.emit('tether:latched', {
      sourceId: player.id,
      attachmentId: result.attachment.id,
      targetGeneration: result.attachment.targetGeneration,
      targetId: target.id,
      ...lineActionFields,
      catchDv,
      massRatio,
      type: TETHER_DEF_ID,
      selectionReceiptId: (selectionReceipt && selectionReceipt.id) || null,
      context: (selectedEntry && selectedEntry.context)
        || (state.player?.targetId === target.id ? 'selected' : 'nearby'),
      // Compare to the sampled keyboard mark or the standing receipt before any refresh.
      previewMatched: !!(selectedEntry && selectedEntry.targetId === target.id)
        && (publishedTargetId == null || publishedTargetId === target.id),
    });
    // FB-013 — the tractor's defining moment is the capture: one distinct receipt naming the
    // pull, and the head's first-use line once. Other heads announce on their own events.
    const captureHeadId = player && player.data && player.data.derived
      && player.data.derived.masslineHeadId;
    if (captureHeadId === 'tractor') {
      this.bus.emit('tether:tractorCapture', {
        sourceId: player.id,
        targetId: target.id,
        attachmentId: this._active && this._active.attachmentId,
      });
      this._announceHead(state, 'tractor', target.id);
    }
    this._reconcileActive(attachments, state);
  },

  _handleTwinBridle(attachments, kernel, state, player, now, wantsLatch, masslineCommand, headFitted) {
    if (this._bridleActive) {
      this._clearAcquisitionPreview(state);
      if ((masslineCommand && masslineCommand.cut) || wantsLatch) {
        this._cutTwinBridle(attachments, state, player, now);
      } else {
        const attachment = attachments.get(this._bridleActive.attachmentId);
        if (attachment && attachment.state === 'active') this._mirrorTwinBridle(state, attachment);
      }
      return true;
    }

    if (!headFitted) {
      this._cancelTwinBridleSetup(state, 'head_unavailable');
      return true;
    }

    if (this._bridleSetup && wantsLatch && state.input?.tetherMode === 'nearest') {
      // Ctrl+Massline is the explicit keyboard cancel. Selecting A again below is the same
      // gamepad/pointer-accessible cancel, so no modality needs a hidden third command.
      this._cancelTwinBridleSetup(state, 'player_cancel');
      return true;
    }

    const def = attachmentDef(kernel, TWIN_BRIDLE_DEF_ID);
    const nearestOnly = !this._bridleSetup && state.input?.tetherMode === 'nearest';
    // Second press: A is already the bridle's first endpoint, so admission is the remote
    // A→candidate pair the rope will actually span — never the controller→candidate line.
    const bridleSource = this._bridleSetup && state.entities && state.entities.get
      ? state.entities.get(this._bridleSetup.sourceId)
      : null;
    const tickNow = Math.trunc(finite(state.tick));
    const publishedReceipt = nearestOnly ? null : (state.masslineAcquisition || null);
    const standingWasRendered = !!publishedReceipt
      && this._lastPreviewTick === tickNow - 1
      && publishedReceipt.validUntil >= now;
    if (!def || nearestOnly) {
      this._clearAcquisitionPreview(state);
    } else {
      if (this._bridleSetup && !bridleSource) {
        // A despawned/demoted between presses: never preview on controller→candidate geometry —
        // the press dies at validateTwinBridlePair anyway; a wrong-segment status would misreport.
        this._clearAcquisitionPreview(state);
      } else if (!wantsLatch || !standingWasRendered) {
        this._refreshAcquisitionPreview(player, def, state, now, !standingWasRendered, false, bridleSource);
      }
      this._lastPreviewTick = tickNow;
    }
    if (this._bridleSetup && this._bridleSetup.lastDenial) {
      const previewTargetId = state.masslineAcquisition?.selected?.targetId ?? null;
      if (previewTargetId !== this._bridleSetup.lastDenialTargetId) {
        this._bridleSetup.lastDenial = null;
        this._bridleSetup.lastDenialTargetId = null;
        publishTwinBridleSetup(state, this._bridleSetup);
      }
    }
    if (!wantsLatch) return true;
    if (now < this._noRelatchUntil) {
      this._denyTwinBridle(state, 'cooldown');
      return true;
    }
    if (!def) {
      this._denyTwinBridle(state, 'unknown_attachment_def');
      return true;
    }

    this._lastLatchDenial = null;
    const latch = nearestOnly
      ? this._acquireCommandTarget(player, def, state)
      : this._consumeAcquisitionReceipt(player, def, state, now, bridleSource);
    let target = latch && latch.entity;
    if (!target) {
      this._denyTwinBridle(state, (this._lastLatchDenial && this._lastLatchDenial.reason) || 'no-target');
      return true;
    }
    if (target.fieldResident) {
      target = promoteAsteroidFieldRock(state, target.id, this.helpers, 'tether') || target;
    }

    const receiptId = nearestOnly ? null : (state.masslineAcquisition && state.masslineAcquisition.id) || null;
    if (!this._bridleSetup) {
      this._bridleSetup = {
        sourceId: target.id,
        sourceReceiptId: receiptId,
        selectedAt: now,
        expiresAt: now + TWIN_BRIDLE_SETUP_S,
        sectorId: currentSectorId(state),
        lastDenial: null,
        lastDenialTargetId: null,
      };
      publishTwinBridleSetup(state, this._bridleSetup);
      this._clearAcquisitionPreview(state);
      this.bus.emit('massline:bridleEndpointSelected', {
        endpoint: 'A',
        sourceId: target.id,
        selectionReceiptId: receiptId,
        expiresAt: this._bridleSetup.expiresAt,
      });
      return true;
    }

    const source = state.entities && state.entities.get ? state.entities.get(this._bridleSetup.sourceId) : null;
    if (source && source.id === target.id) {
      this._cancelTwinBridleSetup(state, 'player_cancel');
      return true;
    }
    const denial = validateTwinBridlePair(this, state, player, source, target, def);
    if (denial) {
      this._denyTwinBridle(state, denial, { sourceId: source && source.id, targetId: target.id });
      return true;
    }
    const existing = typeof attachments.listControlledBy === 'function'
      ? attachments.listControlledBy(player.id, true).find((entry) => entry.defId === TWIN_BRIDLE_DEF_ID)
      : null;
    if (existing) {
      this._denyTwinBridle(state, 'controller_attachment_limit', { attachmentId: existing.id });
      return true;
    }

    const attachWorlds = contextualRemoteAttachmentWorlds(source, target);
    const result = attachments.create({
      defId: TWIN_BRIDLE_DEF_ID,
      ownerId: source.id,
      targetId: target.id,
      controllerId: player.id,
      controlMode: TWIN_BRIDLE_HEAD_ID,
      ...attachWorlds,
    });
    if (!result || !result.ok || !result.attachment) {
      this._denyTwinBridle(state, (result && result.reason) || 'create_failed', {
        sourceId: source.id,
        targetId: target.id,
      });
      return true;
    }

    result.attachment.worldSectorId = currentSectorId(state);
    this._bridleActive = {
      attachmentId: result.attachment.id,
      sourceId: source.id,
      targetId: target.id,
    };
    const sourceReceiptId = this._bridleSetup.sourceReceiptId;
    this._clearTwinBridleSetup(state);
    this._clearAcquisitionPreview(state);
    this._mirrorTwinBridle(state, result.attachment);
    this.bus.emit('massline:bridleLinked', {
      attachmentId: result.attachment.id,
      sourceId: source.id,
      targetId: target.id,
      sourceReceiptId,
      targetReceiptId: receiptId,
    });
    this._tumbleBridledPair(state, source, target, result.attachment);
    return true;
  },

  // PQ-031.00 — the bolas is a throw. Relative speed at the second latch is the clothesline ΔV.
  // Each end feels only the share the other mass can yank: dV = ΔV * m_partner / (m + m_p).
  // Two lights both lose the helm (B11). A heavy's share falls under the hitstun floor, so it
  // keeps the stick. This owner still never writes velocity.
  _tumbleBridledPair(state, source, target, attachment) {
    if (!isBridleTumbleHull(source) || !isBridleTumbleHull(target)) return;
    const relX = finite(source.vel && source.vel.x) - finite(target.vel && target.vel.x);
    const relZ = finite(source.vel && source.vel.z) - finite(target.vel && target.vel.z);
    const deltaV = Math.hypot(relX, relZ);
    if (!(deltaV > 0)) return;
    const sourceMass = Math.max(
      0.1,
      finite(source.physicsBody && source.physicsBody.mass, finite(source.mass, 1)),
    );
    const targetMass = Math.max(
      0.1,
      finite(target.physicsBody && target.physicsBody.mass, finite(target.mass, 1)),
    );
    const sum = sourceMass + targetMass;
    this._publishBridleCatchHitstun(state, source, target, deltaV * (targetMass / sum), relX, relZ, attachment, source.id);
    this._publishBridleCatchHitstun(state, target, source, deltaV * (sourceMass / sum), -relX, -relZ, attachment, source.id);
  },

  _publishBridleCatchHitstun(state, victim, partner, deltaV, dirX, dirZ, attachment, sourceId) {
    if (!victim || victim.id === state.playerId) return;
    const victimMass = Math.max(
      0.1,
      finite(victim.physicsBody && victim.physicsBody.mass, finite(victim.mass, 1)),
    );
    const attackerMass = Math.max(
      0.1,
      finite(partner.physicsBody && partner.physicsBody.mass, finite(partner.mass, 1)),
    );
    // The ship whose rope this is: a player-fired web or bridle is owned by an NPC but controlled
    // by the player, so the controller wins; an NPC rope has no controller and stays its owner's.
    const actorId = attachment
      ? (attachment.controllerId ?? attachment.ownerId ?? sourceId)
      : sourceId;
    publishHitstunImpulse(this.bus, {
      source: TETHER_SHARE_SOURCE,
      victimId: victim.id,
      attackerId: partner.id,
      attackerMass,
      victimMass,
      deltaV,
      dirX,
      dirZ,
      hitSide: signedHitSide(victim, { dirX, dirZ }, null, victim.id),
      provenance: Object.freeze({
        schemaVersion: 1,
        kind: 'massline',
        source: 'twin_bridle',
        tag: 'twin_bridle_catch',
        partnerId: partner.id,
        actorId,
      }),
      tick: state.tick,
    });
  },

  _reconcileTwinBridle(attachments, state, player, now) {
    if (this._bridleSetup) {
      const published = state.masslineBridle;
      const publishedSource = published && published.sourceId;
      if (publishedSource == null || publishedSource !== this._bridleSetup.sourceId) {
        this._cancelTwinBridleSetup(state, 'endpoint_lost');
      } else {
        const source = state.entities?.get ? state.entities.get(this._bridleSetup.sourceId) : null;
        const sameSector = this._bridleSetup.sectorId === currentSectorId(state);
        if (!source || source.alive === false || !sameSector) {
          this._cancelTwinBridleSetup(state, sameSector ? 'endpoint_lost' : 'sector_changed');
        } else if (now >= this._bridleSetup.expiresAt) {
          this._cancelTwinBridleSetup(state, 'setup_expired');
        }
      }
    }
    if (!this._bridleActive) return;

    const attachment = attachments.get(this._bridleActive.attachmentId);
    if (!attachment || attachment.state !== 'active') {
      const reason = attachment && attachment.breakReason || 'line_broken';
      const ended = this._bridleActive;
      this._endTwinBridleMirror(state, reason);
      this.bus.emit('massline:bridleEnded', {
        attachmentId: ended && ended.attachmentId,
        sourceId: ended && ended.sourceId != null ? ended.sourceId : null,
        targetId: ended && ended.targetId != null ? ended.targetId : null,
        reason,
      });
      this._bridleActive = null;
      return;
    }

    const source = state.entities?.get ? state.entities.get(attachment.ownerId) : null;
    const target = state.entities?.get ? state.entities.get(attachment.targetId) : null;
    const sameSector = attachment.worldSectorId == null
      || attachment.worldSectorId === currentSectorId(state);
    if (!source || source.alive === false || !target || target.alive === false || !sameSector) {
      const reason = sameSector ? 'endpoint_lost' : 'sector_changed';
      attachments.cut(attachment.id, player.id, reason);
      this._endTwinBridleMirror(state, reason);
      this.bus.emit('massline:bridleEnded', {
        attachmentId: attachment.id,
        sourceId: attachment.ownerId != null ? attachment.ownerId : null,
        targetId: attachment.targetId != null ? attachment.targetId : null,
        reason,
      });
      this._bridleActive = null;
      return;
    }
    this._mirrorTwinBridle(state, attachment);
  },

  _adoptTwinBridle(attachments, state, player) {
    if (this._bridleActive || !this._bridleAdoptionPending) return;
    this._bridleAdoptionPending = false;
    if (typeof attachments.listControlledBy !== 'function') return;
    const controlled = attachments.listControlledBy(player.id, true)
      .filter((entry) => entry.defId === TWIN_BRIDLE_DEF_ID && entry.controlMode === TWIN_BRIDLE_HEAD_ID);
    const attachment = controlled.shift();
    for (const extra of controlled) attachments.cut(extra.id, player.id, 'controller_attachment_limit');
    if (!attachment) return;
    if (attachment.worldSectorId != null && attachment.worldSectorId !== currentSectorId(state)) {
      attachments.cut(attachment.id, player.id, 'sector_changed');
      return;
    }
    this._bridleActive = {
      attachmentId: attachment.id,
      sourceId: attachment.ownerId,
      targetId: attachment.targetId,
    };
    this._clearTwinBridleSetup(state);
    this._mirrorTwinBridle(state, attachment);
  },

  _cutTwinBridle(attachments, state, player, now) {
    if (!this._bridleActive) return false;
    const attachmentId = this._bridleActive.attachmentId;
    const sourceId = this._bridleActive.sourceId;
    const targetId = this._bridleActive.targetId;
    const result = attachments.cut(attachmentId, player.id, 'tether_cut');
    this._bridleActive = null;
    this._noRelatchUntil = now + RELATCH_COOLDOWN_S;
    this._noRelatchTargetId = null;
    this._endTwinBridleMirror(state, 'player_cut');
    if (result && result.ok) {
      this.bus.emit('massline:bridleCut', { attachmentId, sourceId, targetId });
    }
    return !!(result && result.ok);
  },

  _cancelTwinBridleSetup(state, reason) {
    if (!this._bridleSetup) return false;
    const sourceId = this._bridleSetup.sourceId;
    this._clearTwinBridleSetup(state);
    this._clearAcquisitionPreview(state);
    if (reason) this.bus.emit('massline:bridleSetupEnded', { sourceId, reason });
    return true;
  },

  _clearTwinBridleSetup(state) {
    this._bridleSetup = null;
    if (state && Object.prototype.hasOwnProperty.call(state, 'masslineBridle')) {
      delete state.masslineBridle;
    }
  },

  _denyTwinBridle(state, reason, detail = null) {
    if (this._bridleSetup) {
      this._bridleSetup.lastDenial = reason;
      this._bridleSetup.lastDenialTargetId = detail && detail.targetId != null
        ? detail.targetId
        : state.masslineAcquisition?.selected?.targetId ?? null;
      publishTwinBridleSetup(state, this._bridleSetup);
    }
    this.bus.emit('tether:latchDenied', {
      reason: `bridle_${reason}`,
      ...(detail || {}),
    });
  },

  _mirrorTwinBridle(state, attachment) {
    const mirror = ensureRemoteMasslineMirror(state);
    const source = state.entities?.get ? state.entities.get(attachment.ownerId) : null;
    const target = state.entities?.get ? state.entities.get(attachment.targetId) : null;
    const def = attachmentDef(combatKernel(this), attachment.defId);
    const telemetry = combatKernel(this)?.attachments?.solvedTelemetry?.(attachment.id) ?? attachmentTelemetry(this.helpers, attachment, state);
    const tension = Math.max(0, finite(telemetry && telemetry.tension, finite(attachment.lastTension)));
    const strain = constraintLoadRatio(attachment);
    let phase = telemetry && telemetry.phase ? normalizePhase(telemetry.phase) : 'slack';
    const breakRequested = telemetry && telemetry.breakRequested === true;
    if (breakRequested || attachment.nearBreakWarned || strain >= 0.75) phase = 'overload';
    else if (phase === 'slack' && tension > 0) phase = 'loaded';
    mirror.active = !!(source && source.alive && target && target.alive);
    mirror.kind = TWIN_BRIDLE_HEAD_ID;
    mirror.headId = TWIN_BRIDLE_HEAD_ID;
    mirror.phase = phase;
    mirror.sourceId = attachment.ownerId;
    mirror.targetId = attachment.targetId;
    mirror.attachmentId = attachment.id;
    mirror.caughtId = null;
    mirror.expiresAt = null;
    mirror.restLength = finite(attachment.restLength);
    mirror.strain = strain;
    mirror.load = computeTetherLoad(phase, strain);
    mirror.automaticBreakAllowed = automaticMasslineBreakAllowed(def, source, target);
    mirror.lastEndReason = null;
    if (source && target) {
      const emit = this._bridleShareKey !== attachment.id;
      if (emit) this._bridleShareKey = attachment.id;
      this._publishBridleLoadShare(state, source, target, attachment.id, emit);
    }
  },

  // VERB-20 — the bolas already splits the clothesline as m_partner / (m + m_p) on each end.
  // Those two fractions sum to 1. This only publishes them; the tumble law above is unchanged.
  _publishBridleLoadShare(state, source, target, attachmentId, emit = true) {
    if (!state || !source || !target) return null;
    const shares = bridleEndpointShares(
      positive(source.physicsBody && source.physicsBody.mass, positive(source.mass, 1)),
      positive(target.physicsBody && target.physicsBody.mass, positive(target.mass, 1)),
    );
    const mirror = ensureRemoteMasslineMirror(state);
    mirror.sourceShare = shares.source;
    mirror.targetShare = shares.target;
    mirror.shareSourceId = source.id;
    mirror.shareTargetId = target.id;
    if (!emit || !this.bus || typeof this.bus.emit !== 'function') return null;
    const payload = {
      schemaVersion: 1,
      kind: 'twin_bridle',
      attachmentId: attachmentId == null ? null : attachmentId,
      sourceId: source.id,
      targetId: target.id,
      fromId: source.id,
      toId: target.id,
      sourceShare: shares.source,
      targetShare: shares.target,
      shares: [shares.source, shares.target],
      share: shares.source,
      tick: state.tick | 0,
    };
    this.bus.emit('chain:tetherShare', payload);
    return payload;
  },

  // NPC counterplay stays on the AI's existing phase-change seam. The specialist plan owns the
  // visible attach-window telegraph; named aces get the same physical cutter during their authored
  // offensive phases. Only player-controlled Twin Bridles are eligible, so an NPC never cuts a
  // foreign NPC line or writes around the attachment authority.
  _handleNPCBridleCounterplay(payload) {
    if (!payload || payload.entityId == null) return null;
    const state = this.state;
    const actor = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.entityId)
      : null;
    if (!actor || actor.alive === false) return null;
    const data = actor.data || {};
    const enemyId = data.enemyTypeId || data.lootTableId || data.typeId || null;
    const plan = specialistPlanByEnemyId(enemyId || payload.doctrineId);
    const specialistCutter = !!(plan && plan.verb === 'cut_line');
    const aceCutter = isNamedAceEntity(actor);
    if (!specialistCutter && !aceCutter) return null;
    const phase = String(payload.phase || '');
    if (specialistCutter ? phase !== 'attach_window' : !NPC_ACE_BRIDLE_CUT_PHASES.has(phase)) return null;
    const rangeWu = specialistCutter
      ? positive(plan.cutRangeWu, NPC_BRIDLE_CUT_RANGE_WU)
      : NPC_ACE_BRIDLE_CUT_RANGE_WU;
    return cutNearestPlayerTwinBridle(this, actor, {
      rangeWu,
      reason: aceCutter ? 'ace_cut' : 'specialist_cut',
      tick: payload.tick,
    });
  },

  _endTwinBridleMirror(state, reason) {
    const mirror = state && state.player && state.player.remoteMassline;
    if (!mirror || mirror.kind !== TWIN_BRIDLE_HEAD_ID) return;
    mirror.active = false;
    mirror.kind = null;
    mirror.headId = null;
    mirror.phase = 'idle';
    mirror.sourceId = null;
    mirror.targetId = null;
    mirror.attachmentId = null;
    mirror.caughtId = null;
    mirror.expiresAt = null;
    mirror.restLength = 0;
    mirror.strain = 0;
    mirror.load = 0;
    mirror.sourceShare = null;
    mirror.targetShare = null;
    mirror.shareSourceId = null;
    mirror.shareTargetId = null;
    mirror.lastEndReason = reason || null;
    this._bridleShareKey = null;
  },

  _resetTwinBridleRuntime(state, reason = null, adoptionPending = false) {
    this._bridleSetup = null;
    this._bridleActive = null;
    this._bridleAdoptionPending = adoptionPending;
    if (state && Object.prototype.hasOwnProperty.call(state, 'masslineBridle')) delete state.masslineBridle;
    this._endTwinBridleMirror(state, reason);
  },

  _endTwinBridleForBoundary(state, reason) {
    const mirror = state && state.player && state.player.remoteMassline;
    const hasRuntime = !!(this._bridleSetup || this._bridleActive
      || (mirror && mirror.kind === TWIN_BRIDLE_HEAD_ID)
      || (state && Object.prototype.hasOwnProperty.call(state, 'masslineBridle')));
    if (!hasRuntime) return;
    const ended = this._bridleActive;
    const attachmentId = ended && ended.attachmentId;
    const attachments = combatKernel(this)?.attachments;
    if (attachmentId && attachments) attachments.cut(attachmentId, state.playerId, reason);
    this._cancelTwinBridleSetup(state, reason);
    this._resetTwinBridleRuntime(state, reason, false);
    if (attachmentId) {
      this.bus.emit('massline:bridleEnded', {
        attachmentId,
        sourceId: ended.sourceId != null ? ended.sourceId : null,
        targetId: ended.targetId != null ? ended.targetId : null,
        reason,
      });
    }
  },

  // A fitted Coupler can leave a web between two deliberately selected bodies.
  // Never pick a second body from hover, or search for a replacement during release.
  _handOffSelectedPair(state, kernel, player, primary, a) {
    const head = playerLineHeadId(state);
    if (head !== 'head_coupler' && head !== 'head_evidence_clamp') return false;
    const web = this.helpers?.masslineSnares;
    const b = lockedBody(state);
    const def = attachmentDef(kernel, 'attachment_snarl');
    if (!web?.couple || !b || b === a || !def || distance2d(a.pos, b.pos) > def.maxLength
        || validateAcquisitionTarget(this, player, b, def, state, null, a, 'named')) return false;
    if (!web.couple(primary, a, b, head === 'head_evidence_clamp')) return false;
    this._clearAcquisitionPreview(state);
    this._active = null;
    this._resetPhaseMirror();
    this._mirror(state, null, 0);
    return true;
  },

  _refreshAcquisitionPreview(player, def, state, now, force = false, pressOverride = false, admissionSource = null, capturedAim = null) {
    const intent = rememberAcquisitionIntent(this, state, player, now);
    const cursorMoved = acquisitionCursorMoved(this, state, capturedAim);
    if (!force && !intent.reversed && !cursorMoved && now - this._lastAcquisitionRefreshT < ACQUISITION_REFRESH_S) {
      return state.masslineAcquisition || null;
    }
    this._lastAcquisitionRefreshT = now;
    let snapshot = buildAcquisitionSnapshot(this, player, def, state, intent, admissionSource, capturedAim);
    const aim = snapshot.aim;
    // A canvas miss still has a world point. Preview the same reachable
    // surface as a fresh F press, without changing hover or gun targeting.
    if (!admissionSource && aim?.active && 'pickId' in aim && snapshot.denial
        && snapshot.denial !== 'target-lost'
        && !canBufferCast(player, lineTarget(state, aim.pickId), def, state, snapshot.denial)) {
      const attachments = combatKernel(this)?.attachments;
      const catchable = attachments && this._acquireCommandTarget(player, def, state, { aim, attachments, now });
      if (catchable) {
        const maxLength = effectiveTetherMaxLength(def, player, state);
        snapshot = pointerAcquisitionSnapshot(this, player, catchable.entity, state, { maxLength, intent, aim });
      }
    }
    recordAcquisitionAim(this, capturedAim || liveTetherPointer(state));
    if (!snapshot.ranked.length) {
      this._acquisitionMemory = null;
      state.masslineAcquisition = emptyAcquisitionReceipt(this, state, now, snapshot.denial || 'no-target', snapshot.aim);
      return state.masslineAcquisition;
    }

    const quickNear = !snapshot.pointerPick && quickLatchChallengerNear(state, player, snapshot);
    const stable = snapshot.pointerPick ? { selected: snapshot.ranked[0], memory: this._acquisitionMemory }
      : stabilizeMasslineSelection(
      snapshot.ranked,
      this._acquisitionMemory,
      now,
      {
        forceId: snapshot.context.forceId,
        forceSwitch: intent.reversed || pressOverride,
        // OVH-01c2 rigger_quick_latch — a challenger inside 120 WU owns the selection on its
        // first ranked tick: no acquisition hold to wait out before the press can take it. The
        // switch margin shrinks (half the normal one) rather than vanishing, so two near-equal
        // close targets cannot trade the preview every tick (LATCH-2).
        switchMargin: quickNear ? QUICK_LATCH_SWITCH_MARGIN : INPUT_WINDOWS.switchMargin,
        holdS: quickNear ? 0 : INPUT_WINDOWS.holdS,
        instantMargin: quickNear ? QUICK_LATCH_INSTANT_MARGIN : denseAimInstantMargin(snapshot.ranked),
      },
    );
    this._acquisitionMemory = stable.memory;
    if (!stable.selected) {
      state.masslineAcquisition = emptyAcquisitionReceipt(this, state, now, snapshot.denial || 'no-target');
      return state.masslineAcquisition;
    }
    state.masslineAcquisition = buildAcquisitionReceipt(
      this,
      state,
      now,
      snapshot,
      stable.selected,
      snapshot.denial || (now < this._noRelatchUntil && (this._noRelatchTargetId == null
        || stable.selected?.id === this._noRelatchTargetId) ? 'cooldown' : null)
        // THROW-01: the tag asks the same question the latch will: no free target socket = denied now.
        || (def ? combatKernel(this)?.attachments?.targetSocketBlocker?.(def.id, stable.selected.id) : null),
    );
    return state.masslineAcquisition;
  },

  _consumeAcquisitionReceipt(player, def, state, now, admissionSource = null, receipt = state.masslineAcquisition) {
    const selected = receipt && receipt.selected;
    if (!selected) {
      this._lastLatchDenial = { reason: receipt?.reason || 'no-target' };
      if (receipt?.aim?.active) this._lastLatchDenial.aim = receipt.aim;
      return null;
    }
    // A mark can still be on the glass after the worker's provisional preview expires.
    // Revalidate the life and physical reach chosen on that frame.
    const displayedByThisLife = receipt.displayed === true && receipt.sourceId === player.id
      && (receipt.sourceGeneration == null || receipt.sourceGeneration === occupantGenerationOf(player));
    if (receipt.displayed === true ? !displayedByThisLife : !(receipt.validUntil >= now)) {
      this._lastLatchDenial = { reason: 'preview-stale', targetId: selected.targetId };
      if (state.masslineAcquisition?.id === receipt.id) invalidateAcquisitionReceipt(state, 'preview-stale');
      return null;
    }
    if (selected.status !== 'ready' && !(selected.pointerPick
        && (selected.reason === 'blocked' || selected.reason === 'out-of-range'))) {
      this._lastLatchDenial = { reason: selected.reason || selected.status, targetId: selected.targetId };
      return null;
    }

    const target = lineTarget(state, selected.targetId);
    // A published pick whose occupant token no longer matches means the id recycled between
    // preview and press — the latch must name the dead pick as lost, not weld onto its heir.
    const denial = (selected.occupantGeneration != null && occupantGenerationOf(target) !== selected.occupantGeneration)
      ? 'target-lost'
      : validateAcquisitionTarget(this, player, target, def, state, null, admissionSource,
        selected.pointerPick ? 'named' : acquisitionModeFor(state, target, admissionSource));
    if (denial) {
      this._lastLatchDenial = { reason: denial, targetId: selected.targetId };
      if (state.masslineAcquisition?.id === receipt.id) invalidateAcquisitionReceipt(state, denial);
      return null;
    }
    return { entity: target, targetWorld: surfacePointToward(target, player.pos) };
  },

  // Explicit nearest commands measure from the ship. A missed F measures
  // from the pointer, without the hover hit radius.
  _acquireCommandTarget(player, def, state, fallback = null) {
    const lessonRock = lessonRockForPress(this, player, def, state, fallback?.aim);
    if (lessonRock) return { entity: lessonRock, targetWorld: surfacePointToward(lessonRock, player.pos) };
    const maxLength = effectiveTetherMaxLength(def, player, state);
    const entities = acquireCandidates(state, player.pos, maxLength + COMMAND_ACQUIRE_PAD,
      this._targetScratch ||= []);
    if (fallback) {
      for (const rock of queryAsteroidField(state, player.pos, maxLength + COMMAND_ACQUIRE_PAD,
        this._fieldTargetScratch ||= [])) appendExactCandidate(entities, rock);
    }
    const obstacles = collectAcquisitionObstacles(this, state, player, entities, maxLength);
    const aim = fallback?.aim;
    const point = aim?.active && Number.isFinite(aim.x) && Number.isFinite(aim.z) ? aim : player.pos;
    let nearest = null;
    let nearestSurfaceDistance = Infinity;
    let nearestRange = Infinity;
    for (const entity of entities) {
      if (!isAttachable(entity, player.id, state)) continue;
      if (fallback && (entity.id === fallback.lostId
          || (fallback.now < this._noRelatchUntil && entity.id === this._noRelatchTargetId))) continue;
      const surfaceDistance = Math.max(0, distance2d(point, entity.pos) - Math.max(0, finite(entity.radius)));
      const range = distance2d(player.pos, entity.pos);
      if (surfaceDistance > nearestSurfaceDistance || (surfaceDistance === nearestSurfaceDistance
          && (range > nearestRange || (range === nearestRange && compareEntityIds(entity, nearest) >= 0)))) continue;
      if (validateAcquisitionTarget(this, player, entity, def, state, obstacles, null, fallback ? 'named' : 'ranked', maxLength)) continue;
      if (fallback?.attachments.targetSocketBlocker?.(def.id, entity.id)) continue;
      nearest = entity;
      nearestSurfaceDistance = surfaceDistance;
      nearestRange = range;
    }
    if (!nearest) {
      if (!fallback) this._lastLatchDenial = { reason: 'no-target', maxLength };
      return null;
    }
    return { entity: nearest, targetWorld: surfacePointToward(nearest, player.pos) };
  },

  _clearAcquisitionPreview(state) {
    if (state && state.masslineAcquisition) state.masslineAcquisition = null;
    this._acquisitionMemory = null;
    this._lastAcquisitionRefreshT = -Infinity;
    this._lastAcquisitionAim = null;
    // Nothing stands, so nothing was rendered: the next press is a cold press and must rebuild.
    this._lastPreviewTick = null;
  },

  _resetAcquisitionRuntime(state) {
    if (state) state.masslineAcquisition = null;
    this._acquisitionMemory = null;
    this._acquisitionReceiptSeq = 0;
    this._lastAcquisitionRefreshT = -Infinity;
    this._lastAcquisitionAim = null;
    this._lastPreviewTick = null;
    this._recentIntent = { turn: 0, moveX: 0, moveZ: 0, at: -Infinity };
    this._lastStrongTurn = { sign: 0, at: -Infinity };
  },

  // Compatibility/test entrypoint. The live update path consumes the continuously visible receipt;
  // direct callers get the same contextual ranking in a one-shot receipt, never a weapon lock.
  _acquireTarget(player, def, state) {
    const now = Number.isFinite(state && state.simTime) ? state.simTime : finite(state && state.tick) / 60;
    this._targetScratch = this._targetScratch || [];
    this._recentIntent = this._recentIntent || { turn: 0, moveX: 0, moveZ: 0, at: -Infinity };
    this._lastStrongTurn = this._lastStrongTurn || { sign: 0, at: -Infinity };
    const intent = rememberAcquisitionIntent(this, state, player, now);
    const snapshot = buildAcquisitionSnapshot(this, player, def, state, intent);
    if (!snapshot.ranked.length) {
      this._lastLatchDenial = { reason: snapshot.denial || 'no-target' };
      return null;
    }
    const selected = snapshot.pointerPick ? snapshot.ranked[0]
      : stabilizeMasslineSelection(snapshot.ranked, null, now, {
        forceId: snapshot.context.forceId,
        forceSwitch: true,
      }).selected;
    if (!selected) {
      this._lastLatchDenial = { reason: snapshot.denial || 'no-target' };
      return null;
    }
    const target = snapshot.byId.get(selected.id);
    const denial = validateAcquisitionTarget(this, player, target, def, state, null, null,
      snapshot.pointerPick ? 'named' : acquisitionModeFor(state, target, null));
    if (denial) {
      this._lastLatchDenial = { reason: denial, targetId: selected && selected.id };
      return null;
    }
    return { entity: target, targetWorld: surfacePointToward(target, player.pos) };
  },

  // Transfer during the kill event while the victim still occupies its ID.
  carryWreckSocket(victim, remainder, seam = null) {
    return this.carryBreakSockets(victim, face =>
      seam && seamAtContact(hullClassForMass(victim.mass), face)?.id === seam.data.fractureSeamId ? seam : remainder);
  },
  // A radial break has no authored seam. Match the outward bearing in the old hull's frame.
  carryRadialSockets(victim, pieces) {
    return this.carryBreakSockets(victim, face => {
      let best = null, score = -Infinity;
      for (const piece of pieces) {
        const local = worldPointToEntityLocal(victim, piece.pos);
        const dot = (face.x * local.x + face.z * local.z) / (Math.hypot(local.x, local.z) || 1);
        if (dot > score) { best = piece; score = dot; }
      }
      return best;
    });
  },

  carryBreakSockets(victim, pick) {
    const service = combatKernel(this)?.attachments;
    if (!victim?.pos || !service?.listForEntity) return false;
    let moved = false;
    for (const line of service.listForEntity(victim.id, true)) {
      if (!carryFractureSocket(this.state, service, line, victim, pick)) continue;
      if (this._active?.attachmentId === line.id) {
        this._active.targetId = line.targetId;
        this._gripKey = `${line.id}|${line.targetId}`;
      }
      if (this._bridleActive?.attachmentId === line.id) {
        this._bridleActive.sourceId = line.ownerId;
        this._bridleActive.targetId = line.targetId;
      }
      moved = true;
    }
    return moved;
  },

  // Adopt a player-owned active tether we aren't tracking: after save-reload (this._active is
  // system-private and does not persist) or when a scenario script created the attachment. Keeps
  // the mirror/HUD/cable deterministic across reloads — without this, an uninterrupted run and a
  // reloaded run disagree about state.player.tether and the replay hash diverges.
  _adoptExisting(attachments, state) {
    if (this._active || typeof attachments.listForEntity !== 'function') return;
    const owned = attachments.listForEntity(state.playerId, true);
    for (const attachment of owned) {
      if (attachment.ownerId !== state.playerId || !PLAYER_LINE_DEF_IDS.has(attachment.defId)) continue;
      const target = state.entities.get(attachment.targetId);
      if (lostLineEndpoint(attachment, state.entities.get(state.playerId), target)) continue;
      this._active = {
        attachmentId: attachment.id,
        targetId: attachment.targetId,
        type: attachment.defId,
      };
      this._resetPhaseMirror();
      this._lastStrainT = -Infinity;
      return;
    }
  },

  _reconcileActive(attachments, state, options = null) {
    if (!this._active) return;
    const attachment = attachments.get(this._active.attachmentId);
    if (attachment && attachment.state === 'active') {
      if (attachment.ownerId === state.playerId && PLAYER_LINE_DEF_IDS.has(attachment.defId)) {
        this._active.targetId = attachment.targetId;
      } else {
        // A transfer leaves a real joint in the world, but it no longer belongs to F.
        this._active = null;
        this._cancelDrillApproach('helm_transfer');
        this._resetPhaseMirror();
        this._mirror(state, null, 0);
        this._clearAcquisitionPreview(state);
      }
      return;
    }
    const targetId = this._active.targetId;
    const reason = attachment && attachment.breakReason;
    const receiptOptions = { targetGeneration: attachment?.targetGeneration ?? null, breakReason: reason ?? null,
      deliberate: reason === 'tether_cut' };
    this._cancelDrillApproach(reason || 'attachment_missing');
    this._active = null;
    const now = Number.isFinite(state.simTime) ? state.simTime : state.tick / 60;
    this._noRelatchUntil = now + RELATCH_COOLDOWN_S;
    this._noRelatchTargetId = targetId;
    if (options && options.deferEcho) {
      // D235 — an out-of-update authority break lands here inside the tether:broken
      // dispatch, where this system's early binding still runs ahead of the audio
      // snap's dedupe stamp; echoing now would double-voice crack THEN snap. The
      // receipt is rated now, against the still-live mirror like every emitter,
      // and held for the next in-update _flushDeferredLineEcho — after every
      // tether:broken listener has run, the same order an in-update break produces.
      this._deferredLineEcho = {
        targetId,
        reason,
        releaseRated: rateRelease(state, targetId, receiptOptions),
      };
    } else if (reason === 'tether_cut') {
      this.bus.emit('tether:released', { targetId });
      // A cut that lands through reconcile (e.g. the self-sling manual cut) is still the
      // player's deliberate release — the apex read applies to it.
      this.bus.emit('tether:releaseRated', rateRelease(state, targetId, receiptOptions));
    } else {
      // The reason travels with the receipt so presentation can honor the same quiet law
      // tether:broken already follows (accepted handoffs and boundary breaks stay silent).
      this.bus.emit('tether:broke', { targetId, reason });
      this.bus.emit('tether:releaseRated', rateRelease(state, targetId, receiptOptions));
    }
    this._lastStrainT = -Infinity;
    this._resetPhaseMirror();
    this._mirror(state, null, 0);
    this._clearAcquisitionPreview(state);
  },

  // D235 — the held authority-break receipt. Emitted by the first update() after the
  // break: the whole tether:broken dispatch has run (the instrument snap already spoke
  // and stamped its dedupe tick), so the verb voice stands down on the stamp instead of
  // doubling its own layer — exactly like a break reconciled inside the update. Order
  // matches _reconcileActive's emitters: released/broke first, the rating second.
  _flushDeferredLineEcho(state) {
    const echo = this._deferredLineEcho;
    this._deferredLineEcho = null;
    if (!echo || !this.bus || typeof this.bus.emit !== 'function') return;
    if (echo.reason === 'tether_cut') {
      this.bus.emit('tether:released', { targetId: echo.targetId });
    } else {
      this.bus.emit('tether:broke', { targetId: echo.targetId, reason: echo.reason });
    }
    this.bus.emit('tether:releaseRated', echo.releaseRated);
  },

  _requestDrillApproach(payload = {}) {
    const asteroidId = payload && payload.asteroidId;
    const attachmentId = payload && payload.attachmentId;
    if (asteroidId == null) return false;
    if (attachmentId == null) {
      // One press sets the rover down: with no line on the rock yet, the Line is put on it by
      // this owner on its next tick, and the approach begins from that latch.
      const state = this.state;
      const now = state && Number.isFinite(state.simTime) ? state.simTime : 0;
      this._drillLatchIntent = { asteroidId, untilT: now + 2.5 };
      return true;
    }
    if (this._drillApproach
        && this._drillApproach.asteroidId === asteroidId
        && this._drillApproach.attachmentId === attachmentId) return false;
    if (this._pendingDrillApproach
        && this._pendingDrillApproach.asteroidId === asteroidId
        && this._pendingDrillApproach.attachmentId === attachmentId) return false;
    this._cancelDrillApproach('superseded');
    this._pendingDrillApproach = { asteroidId, attachmentId };
    return true;
  },

  /** A rover press that could not put the Line on its rock says why, in the pilot's terms. */
  _sayRoverRefused(drillIntent, reason) {
    if (!drillIntent || !this.bus || typeof this.bus.emit !== 'function') return;
    const text = reason === 'out-of-range' ? 'Too far to set the rover down. Fly closer to the rock.'
        : reason === 'cooldown' ? 'The Line is still rewinding. Set the rover down again in a moment.'
          : 'The Line could not take hold of that rock. Try from another side.';
    this.bus.emit('toast', { text, kind: 'warn', ttl: 4.5 });
  },

  /** The rover press waiting for a line, taken once. A stale press is dropped, never replayed. */
  _takeDrillLatchIntent(now) {
    const intent = this._drillLatchIntent;
    if (!intent) return null;
    this._drillLatchIntent = null;
    return now <= intent.untilT ? intent : null;
  },

  /** The rock the rover was sent to, admitted by the same reach and line-of-sight rules as any latch. */
  _acquireDrillTarget(player, def, state, asteroidId) {
    const maxLength = effectiveTetherMaxLength(def, player, state);
    const entity = state.entities && state.entities.get ? state.entities.get(asteroidId) : null;
    if (!entity || entity.alive === false || entity.type !== 'asteroid') {
      this._lastLatchDenial = { reason: 'no-target', maxLength };
      return null;
    }
    const obstacles = collectAcquisitionObstacles(this, state, player, [entity], maxLength);
    const refusal = validateAcquisitionTarget(this, player, entity, def, state, obstacles, null, 'named');
    if (refusal) {
      this._lastLatchDenial = { reason: refusal, targetId: entity.id, maxLength };
      return null;
    }
    return { entity, targetWorld: surfacePointToward(entity, player.pos) };
  },

  _startPendingDrillApproach(attachments, state, player) {
    const pending = this._pendingDrillApproach;
    if (!pending) return false;
    const asteroid = state.entities && state.entities.get ? state.entities.get(pending.asteroidId) : null;
    const attachment = attachments && typeof attachments.get === 'function'
      ? attachments.get(pending.attachmentId)
      : null;
    const valid = asteroid && asteroid.alive !== false && asteroid.type === 'asteroid'
      && attachment && attachment.state === 'active'
      && attachment.ownerId === player.id && attachment.targetId === asteroid.id
      && this._active && this._active.attachmentId === attachment.id && this._active.targetId === asteroid.id;
    if (!valid) {
      this._cancelDrillApproach('invalid_authority');
      return false;
    }
    const kernel = combatKernel(this);
    const def = attachmentDef(kernel, attachment.defId);
    const geometry = drillApproachGeometry(def, attachment, player, asteroid, state);
    if (!geometry) {
      this._cancelDrillApproach('invalid_geometry');
      return false;
    }
    const surfaceDistance = Math.max(0, geometry.currentCenterDistance
      - positive(player.radius, 0) - positive(asteroid.radius, 0));
    if (surfaceDistance > DRILL_APPROACH_MAX_SURFACE_WU) {
      this._cancelDrillApproach('out_of_range');
      return false;
    }
    const now = Number.isFinite(state.simTime) ? state.simTime : finite(state.tick) / 60;
    this._pendingDrillApproach = null;
    this._drillApproach = {
      asteroidId: asteroid.id,
      attachmentId: attachment.id,
      startedAt: now,
      startedTick: Math.max(0, Math.trunc(finite(state.tick))),
    };
    this.bus.emit('drill:approachStarted', {
      asteroidId: asteroid.id,
      attachmentId: attachment.id,
      startedTick: this._drillApproach.startedTick,
    });
    return true;
  },

  _drillApproachReelDelta(attachments, state, player, asteroid) {
    const approach = this._drillApproach;
    if (!approach) return null;
    const attachment = attachments && typeof attachments.get === 'function'
      ? attachments.get(approach.attachmentId)
      : null;
    const valid = asteroid && asteroid.alive !== false && asteroid.type === 'asteroid'
      && asteroid.id === approach.asteroidId
      && attachment && attachment.state === 'active'
      && attachment.ownerId === player.id && attachment.targetId === asteroid.id
      && this._active && this._active.attachmentId === attachment.id;
    if (!valid) {
      this._cancelDrillApproach('invalid_authority');
      return null;
    }
    const now = Number.isFinite(state.simTime) ? state.simTime : finite(state.tick) / 60;
    if (now - approach.startedAt > DRILL_APPROACH_TIMEOUT_S) {
      this._cancelDrillApproach('timeout');
      return null;
    }
    const policy = typeof attachments.reelPolicy === 'function' ? attachments.reelPolicy(attachment.id) : null;
    if (!(positive(policy && policy.reelRate, 0) > 0)) {
      this._cancelDrillApproach('reel_unavailable');
      return null;
    }
    const kernel = combatKernel(this);
    const def = attachmentDef(kernel, attachment.defId);
    const geometry = drillApproachGeometry(def, attachment, player, asteroid, state);
    if (!geometry) {
      this._cancelDrillApproach('invalid_geometry');
      return null;
    }
    const before = positive(attachment.restLength, geometry.desiredRestLength);
    return Math.abs(before - geometry.desiredRestLength) > DRILL_APPROACH_REST_LENGTH_EPSILON_WU
      ? geometry.desiredRestLength - before
      : 0;
  },

  _queueDrillApproachAssist(attachments, player, asteroid, dt, state) {
    if (!this._drillApproach || !(dt > 0)) return false;
    const attachment = attachments && typeof attachments.get === 'function'
      ? attachments.get(this._drillApproach.attachmentId)
      : null;
    const kernel = combatKernel(this);
    const def = attachment && attachmentDef(kernel, attachment.defId);
    const geometry = drillApproachGeometry(def, attachment, player, asteroid, state);
    if (!geometry) {
      this._cancelDrillApproach('invalid_geometry');
      return false;
    }
    const targetVx = finite(asteroid.vel && asteroid.vel.x);
    const targetVz = finite(asteroid.vel && asteroid.vel.z);
    let ax = (geometry.desiredPlayerCenter.x - finite(player.pos && player.pos.x)) * DRILL_APPROACH_POSITION_GAIN
      - (finite(player.vel && player.vel.x) - targetVx) * DRILL_APPROACH_VELOCITY_GAIN;
    let az = (geometry.desiredPlayerCenter.z - finite(player.pos && player.pos.z)) * DRILL_APPROACH_POSITION_GAIN
      - (finite(player.vel && player.vel.z) - targetVz) * DRILL_APPROACH_VELOCITY_GAIN;
    const accel = Math.hypot(ax, az);
    if (accel > DRILL_APPROACH_MAX_ACCEL_WU_S2) {
      const scale = DRILL_APPROACH_MAX_ACCEL_WU_S2 / accel;
      ax *= scale;
      az *= scale;
    }
    const mass = positive(player.physicsBody && player.physicsBody.mass, positive(player.mass, 1));
    return queuePhysicsImpulse(player, {
      x: ax * mass * dt,
      y: 0,
      z: az * mass * dt,
    });
  },

  _drillApproachSettled(attachments, player, asteroid, state) {
    const approach = this._drillApproach;
    const attachment = approach && attachments && typeof attachments.get === 'function'
      ? attachments.get(approach.attachmentId)
      : null;
    const kernel = combatKernel(this);
    const def = attachment && attachmentDef(kernel, attachment.defId);
    const geometry = drillApproachGeometry(def, attachment, player, asteroid, state);
    if (!geometry) return false;
    const distance = distance2d(player && player.pos, asteroid && asteroid.pos);
    const relativeSpeed = Math.hypot(
      finite(player && player.vel && player.vel.x) - finite(asteroid && asteroid.vel && asteroid.vel.x),
      finite(player && player.vel && player.vel.z) - finite(asteroid && asteroid.vel && asteroid.vel.z),
    );
    if (!(attachment && attachment.state === 'active')) return false;
    const parked = Number.isFinite(distance)
      && Math.abs(distance - geometry.desiredCenterDistance) <= DRILL_APPROACH_DISTANCE_EPSILON_WU
      && relativeSpeed <= DRILL_APPROACH_SPEED_EPSILON_WU_S;
    const now = state && Number.isFinite(state.simTime) ? state.simTime : finite(state && state.tick) / 60;
    if (!parked) { approach.steadySince = null; return false; }
    if (approach.steadySince == null) approach.steadySince = now;
    const reeled = Math.abs(finite(attachment.restLength, geometry.desiredRestLength) - geometry.desiredRestLength)
      <= DRILL_APPROACH_REST_LENGTH_EPSILON_WU;
    const slackOrTaut = geometry.restClamped
      ? geometry.currentEndpointDistance - attachment.restLength <= DRILL_APPROACH_REST_LENGTH_EPSILON_WU
      : Math.abs(geometry.currentEndpointDistance - attachment.restLength) <= DRILL_APPROACH_REST_LENGTH_EPSILON_WU;
    return (reeled && slackOrTaut) || now - approach.steadySince >= DRILL_APPROACH_STEADY_HOLD_S;
  },

  _completeDrillApproach(state) {
    const approach = this._drillApproach;
    if (!approach) return false;
    this._drillApproach = null;
    this._pendingDrillApproach = null;
    this.bus.emit('drill:approachCompleted', {
      asteroidId: approach.asteroidId,
      attachmentId: approach.attachmentId,
      startedTick: approach.startedTick,
      completedTick: Math.max(0, Math.trunc(finite(state && state.tick))),
    });
    return true;
  },

  _cancelDrillApproach(reason = 'cancelled') {
    const approach = this._drillApproach || this._pendingDrillApproach;
    this._drillApproach = null;
    this._pendingDrillApproach = null;
    if (!approach || !this.bus || typeof this.bus.emit !== 'function') return false;
    this.bus.emit('drill:approachCancelled', {
      asteroidId: approach.asteroidId,
      attachmentId: approach.attachmentId,
      reason,
    });
    // A press that ends with no rover says why. These are the ways an approach gives up on its
    // own; a pilot who cut the Line or flew off already knows.
    const text = reason === 'timeout' ? 'The ship could not hold steady beside that rock. Come to a stop near it and set the rover down again.'
      : reason === 'out_of_range' ? 'Too far to set the rover down. Fly closer to the rock.'
        : reason === 'target_lost' ? 'Lost the rock. Fly back to it and set the rover down again.'
          : null;
    if (text) this.bus.emit('toast', { text, kind: 'warn', ttl: 4.5 });
    return true;
  },

  _resetCadenceRuntime(state) {
    if (!state) return;
    state.masslineCadence = { version: 1, attachmentId: null, winch: createCadenceWinch(), phase: 'coast' };
    this._cadenceLastPhase = null;
  },

  _ensureCadenceRuntime(state, attachmentId) {
    const id = attachmentId == null ? null : attachmentId;
    if (!state.masslineCadence || state.masslineCadence.version !== 1
        || state.masslineCadence.attachmentId !== id) {
      this._resetCadenceRuntime(state);
      state.masslineCadence.attachmentId = id;
    }
    return state.masslineCadence;
  },

  _reelActive(attachments, reelDelta, dt, state, player, target, options = null) {
    if (!this._active || !Number.isFinite(reelDelta) || reelDelta === 0) return { changed: false, reason: null, attachment: null };
    const attachment = attachments.get(this._active.attachmentId);
    if (!attachment || attachment.state !== 'active') return { changed: false, reason: 'attachment_missing', attachment };
    const def = attachmentDef(combatKernel(this), attachment.defId);
    if (!def) return { changed: false, reason: 'unknown_attachment_def', attachment };
    const policy = typeof attachments.reelPolicy === 'function' ? attachments.reelPolicy(attachment.id) : null;
    const baseReelRate = policy && Number.isFinite(policy.reelRate) ? policy.reelRate : def.reelRate;
    // The deployed winch policy and the player-owned Long Reel upgrade set the motor rate.
    const modReel = player && player.id === (state && state.playerId) ? swarmReelRateScale(state) : 1;
    const reelRate = baseReelRate * modReel * hullRule(this.state, player, 'reelRateMult');
    const maxStep = positive(reelRate, 0) * Math.max(0, finite(dt));
    if (!(maxStep > 0)) return { changed: false, reason: 'reel_unavailable', attachment };
    const minLength = positive(def.minLength, 0);
    // PT-FIX-C item 2 / rigger_long_reel — the winch pays out to the policy's ONE scaled number
    // (attachments.js already folds the pilot's reach into tetherPolicy.maxLength). Only the
    // def fallback is scaled here, so a live policy is never doubled.
    const maxLength = positive(policy && policy.maxLength,
      effectiveTetherMaxLength(def, player, state) ?? Infinity);
    const before = finite(attachment.restLength);
    const maxTension = positive(policy && policy.break && policy.break.maxTension, Infinity);
    const automaticBreakAllowed = automaticMasslineBreakAllowed(def, player, target);
    const normalized = options && options.normalizedAxis === true;
    const runtime = this._ensureCadenceRuntime(state, attachment.id);
    let proposal = null, requested;
    if (normalized) {
      const command = state.input && state.input.actions && state.input.actions.massline;
      proposal = stepCadenceWinch(runtime.winch, {
        dt, axis: reelDelta, restLength: before, minLength, maxLength, reelRate,
        tension: finite(attachment.lastTension), maxTension, automaticBreakAllowed,
        pair: readCadencePair(player, target, before),
        orbit: !!(command && command.lineControl && Math.abs(finite(command.orbitDirection)) > 0.08),
        pump: !!(command && command.lineControl && command.pump),
      });
      requested = proposal.delta;
      runtime.phase = proposal.phase;
      if (proposal.reason) {
        runtime.winch.velocity = 0; runtime.winch.lastDelta = 0;
        return { changed: false, reason: proposal.reason, attachment, before, after: before };
      }
      if (Math.abs(requested) <= 1e-9) {
        runtime.winch = proposal.runtime;
        return { changed: false, reason: null, attachment, before, after: before };
      }
    } else {
      // The authored drill-approach operation requests world-unit DELTAS, not a player axis.
      // Keep its exact service contract and do not reshape it into a second approach controller.
      runtime.winch.velocity = 0;
      requested = clamp(reelDelta, -maxStep, maxStep);
      if (automaticBreakAllowed && requested < 0 && finite(attachment.lastTension) >= maxTension * 0.9) {
        return { changed: false, reason: 'load_limit', attachment, before, after: before };
      }
    }
    const delta = clamp(before + requested, minLength, maxLength) - before;
    if (Math.abs(delta) <= 1e-6) return { changed: false,
      reason: requested < 0 ? 'minimum_length' : 'maximum_length', attachment, before, after: before };
    const result = attachments.reel(attachment.id, delta, minLength);
    if (!result || !result.ok) {
      runtime.winch.velocity = 0; runtime.winch.lastDelta = 0;
      return { changed: false, reason: result && result.reason || 'reel_rejected', attachment, before, after: before };
    }
    const after = finite(result.attachment && result.attachment.restLength, finite(attachment.restLength, before));
    if (proposal) {
      proposal.runtime.velocity = (after - before) / dt;
      proposal.runtime.lastDelta = after - before;
      proposal.runtime.appliedWork = runtime.winch.appliedWork + Math.max(0, finite(attachment.lastTension)) * Math.max(0, before - after);
      runtime.winch = proposal.runtime;
    }
    return { changed: Math.abs(after - before) > 1e-6, reason: null,
      attachment: result.attachment || attachment, before, after };
  },

  /**
   * Swarm: what the pilot catches winds itself in to a length he can swing, at the winch's own rate, and
   * never pays out. One touch of the reel and the line is his for the rest of that catch. A Rope that
   * moves from a ship to its wreck is still the same catch. Returns what the winch did this tick, or null
   * when it is not winding. Nobody asked for this, so a refusal says nothing and is tried again.
   */
  _windIn(attachments, state, player, target, attachment, dt, pilotCommand, wait) {
    let wind = this._autoWind;
    if (!wind || wind.attachmentId !== attachment.id) {
      const load = isSwarmRun(state.run) ? resolvePhysicsBodySpec(target) : null;
      const on = !!load && load.dynamic && load.mass <= HAUL.swingMassRatio * resolvePhysicsBodySpec(player).mass
        && attachment.restLength - HAUL.swingLength > WOUND_IN_EPSILON_WU;
      wind = this._autoWind = { attachmentId: attachment.id, on, pulled: 0, settle: on ? HAUL.settleTicks : 0 };
    }
    if (pilotCommand !== 0) {
      wind.on = false;
      wind.settle = 0;
    }
    if (!(wind.settle > 0) || wait) return null;
    const line = attachments.solvedTelemetry?.(attachment.id) ?? attachmentTelemetry(this.helpers, attachment, state);
    if (line) this._settleCatch(wind, player, target, line);
    const over = attachment.restLength - HAUL.swingLength;
    if (wind.on && over > WOUND_IN_EPSILON_WU) return this._reelActive(attachments, -over, dt, state, player, target);
    wind.on = false;
    wind.settle--;
    return null;
  },

  /**
   * A line only pulls, so what the winch sped up would sail on past swinging length and into the ship, some
   * of it before the line is even in. Hold it back as it arrives there, an equal push on ship and load, and
   * never more than the line has pulled since the catch: the speed the pilot flies at it with stays his.
   */
  _settleCatch(wind, player, target, line) {
    wind.pulled += finite(line.springState?.lastImpulse);
    const tooFast = -line.relativeSpeed - HAUL.settleRate * Math.max(0, line.distance - HAUL.swingLength);
    const pilotMass = resolvePhysicsBodySpec(player).mass, loadMass = resolvePhysicsBodySpec(target).mass;
    const push = Math.min(wind.pulled, tooFast * pilotMass * loadMass / (pilotMass + loadMass));
    if (!(push > 0 && line.distance > 0)) return;
    wind.pulled -= push;
    const x = push * (line.targetWorld.x - line.sourceWorld.x) / line.distance;
    const z = push * (line.targetWorld.z - line.sourceWorld.z) / line.distance;
    queuePhysicsImpulse(target, { x, y: 0, z });
    queuePhysicsImpulse(player, { x: -x, y: 0, z: -z });
  },

  _emitLineControlDenied(state, reason, lineLengthCommand, attachment) {
    const direction = lineLengthCommand < 0 ? 'reel_in' : 'pay_out';
    const key = `${attachment && attachment.id || 'missing'}:${direction}:${reason}`;
    if (this._lastLineControlDenial === key) return;
    this._lastLineControlDenial = key;
    this.bus.emit('tether:lineControlDenied', {
      actorId: state.playerId,
      targetId: this._active && this._active.targetId,
      attachmentId: attachment && attachment.id || this._active && this._active.attachmentId,
      direction,
      reason,
    });
    const verb = direction === 'reel_in' ? 'reel-in' : 'pay-out';
    this.bus.emit('toast', {
      text: `Line ${verb} blocked: ${LINE_CONTROL_DENIAL_COPY[reason] || humanizeReasonSlug(reason)}`,
      kind: 'warn',
      ttl: 2,
    });
  },

  _updateReelStrength(reelHeld, reeled, dt) {
    const step = Math.max(0, Number(dt) || 0);
    const target = reelHeld ? (reeled ? 1 : 0.42) : 0;
    const rate = target > this._reelStrength ? 9 : 5;
    this._reelStrength += (target - this._reelStrength) * (1 - Math.exp(-rate * step));
    if (!reelHeld && this._reelStrength < 0.01) this._reelStrength = 0;
  },

  // Read the same solve on a release tick as on a tow tick. Only the audio
  // event is rate limited. The mirror and release rating need this tick's load.
  _publishTow(attachments, state, player, target, attachment, dt, command, lineLength) {
    const telemetry = attachments.solvedTelemetry?.(attachment.id) ?? attachmentTelemetry(this.helpers, attachment, state);
    const strain = constraintLoadRatio(attachment);
    const phase = this._phaseFor(state, attachment, dt, strain, telemetry);
    const def = attachmentDef(combatKernel(this), attachment.defId);
    this._tensionEstimate = stepTensionEstimate(this._tensionEstimate, strain, dt);
    this._mirror(state, target.id, strain, attachment.restLength, phase, command, lineLength,
      !!def && automaticMasslineBreakAllowed(def, player, target), attachment.tetherPolicy?.headId, telemetry);
    const now = Number.isFinite(state.simTime) ? state.simTime : state.tick / 60;
    if (now - this._lastStrainT >= STRAIN_EVENT_INTERVAL_S) {
      this._lastStrainT = now;
      this.bus.emit('tether:strain', { ratio: strain });
    }
  },

  _phaseFor(state, attachment, dt, strain, telemetry) {
    if (telemetry && telemetry.phase) return normalizePhase(telemetry.phase);

    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    const target = state.entities && state.entities.get ? state.entities.get(attachment.targetId) : null;
    if (!player || !target || !player.pos || !target.pos) return strain >= 0.75 ? 'overload' : 'loaded';

    const restLength = positive(attachment.restLength, 0);
    const distance = Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    const stretch = Math.max(0, distance - restLength);
    const phase = this._phaseMirror || (this._phaseMirror = createPhaseMirror());
    const step = Math.max(0, Number(dt) || 0);
    if (!(stretch > STRETCH_EPSILON)) {
      phase.slackS += step;
      phase.captureT = 0;
      phase.captureActive = false;
      phase.wasTaut = false;
      return 'slack';
    }

    if (!phase.wasTaut && phase.slackS >= CAPTURE_SLACK_S) {
      phase.captureActive = true;
      phase.captureT = 0;
    }
    phase.wasTaut = true;
    phase.slackS = 0;
    const def = attachmentDef(combatKernel(this), attachment.defId);
    const captureS = positive(def && def.spring && def.spring.captureS, 0.35);
    if (phase.captureActive && phase.captureT < captureS) {
      phase.captureT += step;
      if (phase.captureT >= captureS) phase.captureActive = false;
      return 'capture';
    }
    return strain >= 0.75 ? 'overload' : 'loaded';
  },

  _resetPhaseMirror() {
    this._phaseMirror = createPhaseMirror();
  },

  // The ONE reset of this system's private runtime. Every caller names its scope:
  //   init    - first build: every field exists, collections are fresh.
  //   load    - a save was restored: drop the run's private memory, re-adopt the canonical line.
  //   newGame - a new run: same. The boot replaces the attachment authority before the first
  //             flight tick, so the outgoing cache names a dead table and a recycled target
  //             id; _adoptExisting re-adopts any genuinely live line on the next tick.
  //   sector  - a sector boundary: the gesture, drill, acquisition, bridle and snag state end; the
  //             line and its tension smoother ride across.
  //   gesture - flight left (docked, dead, not in flight): only the denial echoes clear.
  _resetRuntime(scope, reason) {
    this._pendingCast = null;
    const state = this.state;
    const initial = scope === 'init';
    const wholeRun = initial || scope === 'load' || scope === 'newGame';
    if (initial) {
      this._reelStrength = 0;
      this._lastLatchDenial = null;
      this._bridleSetup = null;
      this._bridleActive = null;
      this._bridleShareKey = null;
      this._npcBridleCutTicks = new Map();
      this._monofilamentCutIds = new Set();
      this._monofilamentKickIds = new Set();
      this._monofilamentVictimScratch = [];
      this._monofilamentQueryCenter = { x: 0, z: 0 };
      this._monofilamentMass = null;
      this._hostileSweepCutIds = new Set();
      this._sweepCommitScratch = null;
      this._snagMirror = null;
      this._lineHold = null;
      this._snagScratch = [];
      this._snagQueryCenter = { x: 0, z: 0 };
      this._bridleAdoptionPending = true;
      this._pendingDrillApproach = null;
      this._drillApproach = null;
    }
    if (initial || scope === 'gesture') {
      this._lastLineControlDenial = null;
      this._lastCutDenial = null;
    }
    if (scope === 'gesture') return;
    if (wholeRun) {
      this._noRelatchUntil = -Infinity;
      this._noRelatchTargetId = null;
      // SFQ-B026: the display smoother is per-run state, never persisted. A re-adopted live line
      // must warm-start its estimate from 0 exactly like a cold-restarted load, or the uninterrupted
      // run and the reload disagree on tether.tensionEstimate for ~1 s (the release tau).
      this._tensionEstimate = 0;
      this._autoWind = null;
    }
    if (initial || scope === 'load' || scope === 'newGame') {
      // A load restores attachment ids but remaps live endpoints, and a new-game boot replaces
      // the authority table wholesale: either way the outgoing private endpoint cache is stale
      // (for newGame it names a recycled target id, so keeping it reconciles into a phantom
      // break in the new run). Drop it so _adoptExisting reads the canonical surviving line,
      // if any. _heldLoadId, _roundBoundaryCut and _lineArenaId are per-run state on the same terms.
      this._active = null;
      this._lastStrainT = -Infinity;
      this._heldLoadId = null;
      this._roundBoundaryCut = false;
      // The room the run is in, not null: game:started comes after the loading screen has planned round one.
      this._lineArenaId = state?.run?.arenaId ?? null;
    }
    // A held break receipt belongs to the pre-reset run; the restored line speaks for itself.
    this._deferredLineEcho = null;
    this._pendingLatchThrow = false;
    this._resetCadenceRuntime(state);
    if (!initial) this._cancelDrillApproach(reason);
    if (!initial && scope !== 'sector') {
      this._npcBridleCutTicks.clear();
      this._monofilamentCutIds.clear();
      this._monofilamentKickIds.clear();
      this._hostileSweepCutIds.clear();
      this._monofilamentLatchId = null;
    }
    if (initial) this._monofilamentLatchId = null;
    this._resetAcquisitionRuntime(state);
    if (scope === 'sector') this._endTwinBridleForBoundary(state, reason);
    else this._resetTwinBridleRuntime(state, initial ? null : reason, scope !== 'newGame');
    if (!initial) this._releaseSnagLatch(state, this._snag, 'ended');
    this._snag = null;
  },

  // The shared opening of both Monofilament passes: the player's own Line is the monofilament
  // blade, and it is taut. Returns the blade attachment (its anchor body is left in
  // this._monofilamentMass for the caller) and re-arms the per-latch cut and kick sets on a new line.
  _tautMonofilamentBlade(attachments, state, player) {
    this._monofilamentMass = null;
    if (!this._active || !player || !player.pos || !attachments) return null;
    const blade = attachments.get(this._active.attachmentId);
    if (!blade || blade.state !== 'active') return null;
    const headId = blade.tetherPolicy && blade.tetherPolicy.headId
      || player.data && player.data.derived && player.data.derived.masslineHeadId;
    if (headId !== MONOFILAMENT_HEAD_ID) return null;
    const mass = state.entities && state.entities.get && state.entities.get(blade.targetId);
    if (!mass || !mass.pos) return null;
    const span = Math.hypot(mass.pos.x - player.pos.x, mass.pos.z - player.pos.z);
    const rest = Number.isFinite(blade.restLength) && blade.restLength > 0 ? blade.restLength : span;
    const phase = state.player && state.player.tether && state.player.tether.phase;
    const taut = phase === 'loaded' || phase === 'overload' || span >= rest * NPC_LINE_CUT_TAUT_RATIO;
    if (!taut) return null;
    if (this._monofilamentLatchId !== blade.id) {
      this._monofilamentLatchId = blade.id;
      this._monofilamentCutIds.clear();
      this._monofilamentKickIds.clear();
    }
    this._monofilamentMass = mass;
    return blade;
  },

  // PQ-030.00 — a taut Monofilament line is a blade. Crossing an NPC tether severs that line in
  // one pass and dumps the blade's transverse momentum into both freed bodies. They keep whatever
  // velocity they already had; this owner never writes position or clamps given momentum.
  _cutNpcLinesWithMonofilament(attachments, state, player, dt) {
    const blade = this._tautMonofilamentBlade(attachments, state, player);
    if (!blade) return;
    const mass = this._monofilamentMass;

    const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (!byId || typeof byId !== 'object') return;
    const playerId = state.playerId;
    for (const other of Object.values(byId)) {
      if (!other || other.state !== 'active' || other.id === blade.id) continue;
      if (other.ownerId === playerId || other.targetId === playerId) continue;
      if (other.controllerId != null && String(other.controllerId) === String(playerId)) continue;
      if (this._monofilamentCutIds.has(other.id)) continue;
      const source = state.entities.get(other.ownerId);
      const target = state.entities.get(other.targetId);
      if (!source || !source.pos || !target || !target.pos) continue;
      if (!segmentsProperlyCross(player.pos, mass.pos, source.pos, target.pos)) continue;
      if (typeof attachments.breakAttachment !== 'function') continue;
      this._monofilamentCutIds.add(other.id);
      const result = attachments.breakAttachment(other, 'monofilament_sweep', player.id);
      if (result && result.ok) {
        const contact = segmentIntersection(player.pos, mass.pos, source.pos, target.pos)
          || { x: (source.pos.x + target.pos.x) * 0.5, z: (source.pos.z + target.pos.z) * 0.5 };
        impartMonofilamentMomentum(this.bus, state, source, player, mass, contact, this._monofilamentKickIds);
        impartMonofilamentMomentum(this.bus, state, target, player, mass, contact, this._monofilamentKickIds);
        const bladeLoad = loadMonofilamentBlade(attachments, blade);
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('massline:npcLineCut', {
            schemaVersion: 1,
            headId: MONOFILAMENT_HEAD_ID,
            bladeId: blade.id,
            attachmentId: other.id,
            ownerId: other.ownerId,
            targetId: other.targetId,
            bladeLoad,
            contact,
          });
          // FB-013 — the sweep's defining moment is its one-pass cut: announce the head once.
          this._announceHead(state, MONOFILAMENT_HEAD_ID, other.ownerId);
        }
      }
    }
  },

  // Lights the filament itself clips keep travelling: additive kick along the blade, then B11
  // decides helm-loss. Hit points are not a lever.
  _staggerLightsWithMonofilament(attachments, state, player, dt) {
    if (!player || !player.vel) return;
    const blade = this._tautMonofilamentBlade(attachments, state, player);
    if (!blade) return;
    const mass = this._monofilamentMass;

    const dx = finite(mass.pos.x) - finite(player.pos.x);
    const dz = finite(mass.pos.z) - finite(player.pos.z);
    const center = this._monofilamentQueryCenter || (this._monofilamentQueryCenter = { x: 0, z: 0 });
    center.x = finite(player.pos.x) + dx * 0.5;
    center.z = finite(player.pos.z) + dz * 0.5;
    const queryRadius = Math.hypot(dx, dz) * 0.5 + MONOFILAMENT_STAGGER_TRAVEL_PAD;
    const candidates = hasStepSpatialQuery(state)
      ? queryStepCandidates(state, center, queryRadius, this._monofilamentVictimScratch ||= [],
        STEP_MASK.CRAFT | STEP_MASK.FOOTPRINT)
      : entityIndexLane(state, 'shipLike') || queryLane(state, 'shipLike',
        this._monofilamentVictimScratch ||= [], Array.isArray(state.entityList) ? 'list' : 'map');
    const playerTeam = player.team;
    const step = Number.isFinite(dt) ? dt : 1 / 60;
    for (const victim of candidates) {
      if (!victim || !victim.alive || !victim.pos || !victim.vel || !_sameOccupant(state, victim)) continue;
      if (victim.type !== 'ship' && victim.type !== 'drone') continue;
      if (victim.id === player.id || victim.id === mass.id) continue;
      if (this._monofilamentKickIds.has(victim.id)) continue;
      if (!isHostileToPlayer(victim, playerTeam, state)) continue;
      const contact = lineSweepContact(player, mass, victim, step);
      if (!contact) continue;
      impartMonofilamentMomentum(this.bus, state, victim, player, mass, contact.pos, this._monofilamentKickIds);
    }
  },

  // PQ-030.02 — the tether-cutter specialist uses the same taut sweep against the player.
  // Hitch cannot fit the M module; the specialist plan is the head. Slack does not cut.
  _cutPlayerLinesWithHostileSweep(attachments, state, player) {
    if (!player || !player.pos || !attachments) return;
    const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (!byId || typeof byId !== 'object') return;
    const playerId = state.playerId;
    const playerTeam = player.team;
    const tick = Number.isFinite(state.tick) ? state.tick : null;
    const entities = state.entities;
    // One pass over the attachment map materializes both sides; the cross below is
    // O(cutters × player lines) over scratch rows instead of an O(A²) map re-walk.
    const blades = this._hostileSweepBladeScratch || (this._hostileSweepBladeScratch = []);
    const lines = this._hostileSweepLineScratch || (this._hostileSweepLineScratch = []);
    collectHostileSweepRows(byId, entities, playerId, playerTeam, state, tick, blades, lines);
    const read = { cutterId: null, bladeId: null, playerLineId: null, taut: false };
    for (const row of blades) {
      ensureCutterSweepHead(row.owner);
      if (!row.taut) continue;
      for (const line of lines) {
        const other = line.attachment;
        if (other.id === row.blade.id) continue;
        if (line.justCut) {
          if (read.cutterId == null) {
            read.cutterId = row.owner.id;
            read.bladeId = row.blade.id;
            read.playerLineId = other.id;
            read.taut = true;
          }
          continue;
        }
        if (!line.source || !line.target) continue;
        // The published read mirrors the observer, which knows nothing about
        // _hostileSweepCutIds — evaluate the crossing before the cut-side skip.
        if (!segmentsProperlyCross(row.owner.pos, row.mass.pos, line.source.pos, line.target.pos)) continue;
        if (read.cutterId == null) {
          read.cutterId = row.owner.id;
          read.bladeId = row.blade.id;
          read.playerLineId = other.id;
          read.taut = true;
        }
        if (this._hostileSweepCutIds.has(other.id)) continue;
        if (typeof attachments.breakAttachment !== 'function') continue;
        this._hostileSweepCutIds.add(other.id);
        const result = attachments.breakAttachment(other, 'monofilament_sweep', row.owner.id);
        if (result && result.ok) {
          // Severed lines read as justCut for any later blade this tick, matching the
          // observer's broken-this-tick predicate.
          line.justCut = true;
          const bladeLoad = loadMonofilamentBlade(attachments, row.blade);
          if (this.bus && typeof this.bus.emit === 'function') {
            this.bus.emit('massline:playerLineCut', {
              schemaVersion: 1,
              headId: MONOFILAMENT_HEAD_ID,
              bladeId: row.blade.id,
              attachmentId: other.id,
              cutterId: row.owner.id,
              ownerId: other.ownerId,
              targetId: other.targetId,
              bladeLoad,
            });
          }
        }
      }
    }
    // SF-023: the pre-contact half of the same rows — a taut blade whose gap is closing inside
    // the commit window publishes the bite point so the observer can locate the warning on the
    // threatened segment instead of a general enemy alarm.
    const commit = this._sweepCommitScratch || (this._sweepCommitScratch = {
      active: false, cutterId: null, bladeId: null, playerLineId: null,
      etaS: 0, severity: 0, x: 0, z: 0,
    });
    computeSweepCommit(blades, lines, commit);
    publishHostileSweepRead(state, read, commit);
  },

  // What the pilot can swing stays on the Rope into the next round, with everything stuck to it: he
  // opens that round by throwing it. A line to something fixed or far too heavy is cut, because it held
  // him at rest through the opening and thrust against it read as dead controls. So is a line into the
  // room he has just left. The cut is the ordinary one, seen and heard like any other.
  _onSwarmRoundBoundary(payload) {
    const run = this.state && this.state.run;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run && run.wave;
    if (!run || run.kind !== 'survival' || run.ruleset !== 'swarm') return;
    const moved = this._lineArenaId != null && this._lineArenaId !== run.arenaId;
    this._lineArenaId = run.arenaId;
    if (!(wave > 1)) return;
    this._pendingCast = null;
    if (this._active && (moved || !ropeKeepsBody(this.state, this.state.entities.get(this._active.targetId)))) {
      this._roundBoundaryCut = true;
    }
  },

  _lineActionFields(state, phase) {
    const input = this.registry?.get?.('input');
    const receipt = input?.currentLineActionReceipt?.();
    if (receipt?.phase !== phase || receipt.tick !== state.tick) return null;
    return { lineActionReceipt: { sequence: receipt.sequence, tick: receipt.tick, phase } };
  },

  // PLAY-SWING contact kick (director 12-20): one impulse on the pilot along
  // the swing tangent — the direction the ship is already travelling around
  // the anchor — queued through the same physics authority _launchOffLine
  // uses. Sized from the relative tangential speed: 12%, clamped [8, 30] m/s.
  // No kick at (near) relative rest, where there is no tangent of travel, and
  // none when the anchor is the lighter body (arm share under 0.5: the load
  // swings and the pilot tows). Mass still decides who moves (R12). Returns the kick, signed by the
  // way round the anchor it went; 0 for none.
  _contactKick(player, anchor) {
    if (!player?.pos || !player?.vel || !anchor?.pos || !anchor?.vel) return 0;
    const anchorMass = positive(anchor.physicsBody?.mass, positive(anchor.mass, 0));
    const playerMass = positive(player.physicsBody?.mass, positive(player.mass, 1));
    const armShare = anchor.physicsBody?.dynamic === false || !anchorMass
      ? 1 : anchorMass / (anchorMass + playerMass);
    if (!(armShare >= 0.5)) return 0;
    const rx = finite(player.pos.x) - finite(anchor.pos.x);
    const rz = finite(player.pos.z) - finite(anchor.pos.z);
    const radius = Math.hypot(rx, rz);
    if (!(radius > 1e-6)) return 0;
    const rvx = finite(player.vel.x) - finite(anchor.vel.x);
    const rvz = finite(player.vel.z) - finite(anchor.vel.z);
    const cross = rx * rvz - rz * rvx;
    const tangentialSpeed = Math.abs(cross) / radius;
    if (!(tangentialSpeed > CONTACT_KICK_MIN_TANGENTIAL)) return 0;
    const sign = Math.sign(cross);
    const dv = Math.min(CONTACT_KICK_MAX_DV,
      Math.max(CONTACT_KICK_MIN_DV, CONTACT_KICK_SHARE * tangentialSpeed)) * hullRule(this.state, player, 'latchKickMult');
    queuePhysicsImpulse(player, {
      x: playerMass * dv * (-rz / radius * sign),
      y: 0,
      z: playerMass * dv * (rx / radius * sign),
    });
    return dv * sign;
  },

  // Use the relative orbit, not hull yaw or cruise speed. Release along
  // the actual flight path, without rotating the ship or kicking its load.
  _launchOffLine(player, anchor, snapshot = null) {
    // P12: reuse the rating's frame-local snapshot only if all eight pos/vel
    // fields still match (the cut may have rewritten velocity or swapped the
    // occupant); otherwise fall through to the live re-read. The eight
    // Object.is checks alone prove reuse bit-identical: this launch consumes
    // only those fields plus the live player mass below, so refs, generations
    // and rest length never enter the math — a same-fields swap derives the
    // identical impulse from the live mass. Speed is derived here from the
    // validated vx/vz, not stored: hypot of identical inputs is bit-identical.
    const geometry = snapshot
      && Object.is(snapshot.ax, player?.pos?.x) && Object.is(snapshot.az, player?.pos?.z) && Object.is(snapshot.bx, anchor?.pos?.x) && Object.is(snapshot.bz, anchor?.pos?.z)
      && Object.is(snapshot.avx, player?.vel?.x) && Object.is(snapshot.avz, player?.vel?.z) && Object.is(snapshot.bvx, anchor?.vel?.x) && Object.is(snapshot.bvz, anchor?.vel?.z)
      ? snapshot : null;
    const x = geometry ? geometry.ax - geometry.bx : player.pos.x - anchor.pos.x;
    const z = geometry ? geometry.az - geometry.bz : player.pos.z - anchor.pos.z;
    const vx = finite(geometry ? geometry.avx : player.vel?.x);
    const vz = finite(geometry ? geometry.avz : player.vel?.z);
    const speed = Math.hypot(vx, vz);
    if (!(speed > LINE_DETACH_MIN_SPEED)) return 0;
    const cross = x * (vz - finite(geometry ? geometry.bvz : anchor.vel?.z))
      - z * (vx - finite(geometry ? geometry.bvx : anchor.vel?.x));
    const omega = Math.abs(cross) / Math.max(1, x * x + z * z);
    const dv = hullRule(this.state, player, 'launchMult')
      * Math.min(speed * LINE_DETACH_SHARE, LINE_DETACH_BOOST_DV * Math.tanh(omega / 2.8));
    if (!(dv > 0)) return 0;
    const mass = positive(player.physicsBody?.mass, positive(player.mass, 1));
    queuePhysicsImpulse(player, { x: mass * dv * vx / speed, y: 0, z: mass * dv * vz / speed });
    return dv;
  },

  /** Let go of the player's line the way F does (the Combat Lab's Let go button). */
  letGo(state) {
    const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    const attachments = combatKernel(this)?.attachments;
    if (!this._active || !player || !attachments || state.mode !== 'flight') return false;
    const now = Number.isFinite(state.simTime) ? state.simTime : state.tick / 60;
    const inside = this._insideTetherUpdate;
    this._insideTetherUpdate = true;
    try { return this._cutActive(attachments, state, player, now); }
    finally { this._insideTetherUpdate = inside; }
  },

  _cutActive(attachments, state, player, now, lineActionFields = null, roundCut = false) {
    if (!this._active) return false;
    const targetId = this._active.targetId;
    const attachment = attachments.get(this._active.attachmentId);
    const lost = lostLineEndpoint(attachment, player, state.entities.get(targetId));
    if (lost) {
      if (attachment?.state === 'active') attachments.cut(attachment.id, player.id, lost);
      this._reconcileActive(attachments, state);
      return !this._active;
    }
    const cutPayload = this._cutPayload(state, player, targetId);
    const phase = state.player.tether?.phase;
    // P12: one frame-local snapshot of the pair (the eight pos/vel fields + the
    // cadence pair) feeds the rating and the launch below; the cut between them
    // may invalidate it, in which case the launch re-reads live. Rest length is
    // read here only as readCadencePair's input, never stored on the snapshot.
    const snapshotPayload = state.entities.get(targetId);
    const pairSnapshot = {
      ax: player?.pos?.x, az: player?.pos?.z, bx: snapshotPayload?.pos?.x, bz: snapshotPayload?.pos?.z,
      avx: player?.vel?.x, avz: player?.vel?.z, bvx: snapshotPayload?.vel?.x, bvz: snapshotPayload?.vel?.z,
      pair: readCadencePair(player, snapshotPayload, releaseRestLength(state)) };
    // A slack let-go launches nothing. When it throws nothing either, it is a drop: soft and
    // wordless. A fast body leaving a slack line is still a throw (masslineThrow's one rule).
    const slackDrop = phase === 'slack' && !isFlungRelease(state, snapshotPayload);
    const releaseRating = rateRelease(state, targetId, { deliberate: true, slackDrop,
      targetGeneration: attachment.targetGeneration ?? null, pair: pairSnapshot.pair });
    // The new round cut it, not the pilot: nothing he gathered is thrown (src/systems/haul.js).
    if (roundCut) releaseRating.roundCut = true;
    const result = attachments.cut(attachment.id, player.id, 'tether_cut');
    if (!result || !result.ok) {
      const reason = result && result.reason || 'cut_rejected';
      this.bus.emit('tether:cutDenied', { targetId, attachmentId: this._active.attachmentId,
        reason, ...lineActionFields });
      const key = `${this._active.attachmentId || 'missing'}:${reason}`;
      if (this._lastCutDenial !== key) {
        this._lastCutDenial = key;
        this.bus.emit('toast', {
          text: `Line cut refused: ${CUT_DENIAL_COPY[reason] || humanizeReasonSlug(reason)}`,
          kind: 'warn',
          ttl: 2,
        });
      }
      return false;
    }
    // The mirrored line may already be gone when presentation sees the cut.
    // Report the kick actually queued, including zero for a fast slack release.
    cutPayload.launchDv = phase === 'loaded' || phase === 'overload'
      ? this._launchOffLine(player, state.entities.get(targetId), pairSnapshot) : 0;
    // A loaded throw can move only the payload. Keep its grade even if the
    // pilot earns no boost. Only an actual slack drop stays wordless.
    if (releaseRating.slackDrop) cutPayload.slackDrop = true;
    if (releaseRating.classification === 'razor') cutPayload.razor = true;
    this._emitWhipSnapIfStored(state, targetId);
    if (cutPayload.slingshot) this._grantSlingshotState(state, SLINGSHOT_STATE_S);
    this.bus.emit('tether:cut', lineActionFields ? { ...cutPayload, ...lineActionFields } : cutPayload);
    this.bus.emit('tether:released', { targetId, targetGeneration: attachment.targetGeneration });
    this.bus.emit('tether:releaseRated', releaseRating);
    this._active = null;
    this._cancelDrillApproach('tether_cut');
    this._lastLineControlDenial = null;
    this._lastCutDenial = null;
    // F is edge triggered. A second deliberate press can catch the same
    // body immediately. Involuntary breaks retain their recovery window.
    this._noRelatchUntil = now;
    this._noRelatchTargetId = null;
    this._resetPhaseMirror();
    this._mirror(state, null, 0);
    const def = attachmentDef(combatKernel(this), TETHER_DEF_ID);
    if (def && state.input?.tetherMode !== 'nearest') {
      this._refreshAcquisitionPreview(player, def, state, now, true, true);
    }
    return true;
  },

  _tickSlingshotState(state, dt) {
    const t = state && state.player && state.player.tether;
    if (!t) return;
    const next = Math.max(0, finite(t.slingshotT, 0) - Math.max(0, finite(dt, 0)));
    t.slingshotT = next;
    t.slingshot = next > 0;
  },

  _grantSlingshotState(state, seconds) {
    const player = state.player || (state.player = {});
    const t = player.tether || (player.tether = { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' });
    t.slingshotT = Math.max(finite(t.slingshotT, 0), positive(seconds, SLINGSHOT_STATE_S));
    t.slingshot = t.slingshotT > 0;
  },

  // FB-013 — every head announces itself: one first-use line per Massline head, spoken on the
  // head's first defining event through the hud:firstUse presentation path onboarding's _showHint
  // already uses. state.player.hints is the same once-only store, so a head line and a rail line
  // can never both queue behind one key.
  _announceHead(state, headId, entityId) {
    const key = headId && HEAD_FIRST_USE_KEYS[headId];
    if (!key || !state || !state.player || !this.bus || typeof this.bus.emit !== 'function') {
      return false;
    }
    if (!state.player.hints) state.player.hints = {};
    if (state.player.hints[key]) return false;
    state.player.hints[key] = true;
    this.bus.emit('hud:firstUse', { verbId: key, text: firstUseLine(key), entityId: entityId ?? null });
    return true;
  },

  // FB-006 — the ride derivation. Taut (loaded/overload) plus an anchor outpacing the player by
  // RIDE_SPEED_MARGIN_WU_S for RIDE_ENTER_S continuously names a ride on the tether mirror. The
  // anchor is never assumed to be a liner: express traffic merely owes its speed to this physics.
  // Once earned, a ride stays named until the line ends — the chip's numbers keep measuring, and
  // the release grade reads the truth at the cut.
  _updateRide(state, t, targetId) {
    const now = finite(state && state.simTime, 0);
    const dt = this._rideClock != null ? Math.max(0, now - this._rideClock) : 0;
    this._rideClock = now;
    if (!t || !t.active || targetId == null
      || (t.phase !== 'loaded' && t.phase !== 'overload')) {
      this._rideTautS = 0;
      if (t) t.ride = null;
      return;
    }
    const get = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get.bind(state.entities) : null;
    const anchor = get ? get(targetId) : null;
    const player = get ? get(state.playerId) : null;
    const speedOf = (e) => Math.hypot(finite(e && e.vel && e.vel.x), finite(e && e.vel && e.vel.z));
    const anchorSpeed = speedOf(anchor);
    const playerSpeed = speedOf(player);
    const faster = anchorSpeed > playerSpeed + RIDE_SPEED_MARGIN_WU_S;
    this._rideTautS = faster ? this._rideTautS + dt : 0;
    if (!t.ride || t.ride.active !== true) {
      if (this._rideTautS < RIDE_ENTER_S) {
        t.ride = null;
        return;
      }
      t.ride = {
        active: true,
        anchorId: targetId,
        since: now,
        startPlayerSpeed: playerSpeed,
        anchorSpeed,
        playerSpeed,
        speedGained: 0,
        heldS: 0,
      };
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('massline:rideStarted', {
          sourceId: state.playerId,
          targetId,
          attachmentId: t.attachmentId,
          anchorSpeed,
          tick: state.tick,
        });
      }
      this._announceRide(state, targetId);
      return;
    }
    t.ride.anchorSpeed = anchorSpeed;
    t.ride.playerSpeed = playerSpeed;
    t.ride.speedGained = Math.max(0, playerSpeed - finite(t.ride.startPlayerSpeed));
    t.ride.heldS = Math.max(0, now - finite(t.ride.since));
  },

  // FB-006 — the ride speaks the existing hitchhiking line once, through the same hud:firstUse
  // presentation path and the same once-only state.player.hints store onboarding's latch lesson
  // uses, so a ride and a latch can never double-speak one line.
  _announceRide(state, entityId) {
    const key = 'masslineHitchhiking';
    if (!state || !state.player) return false;
    if (!state.player.hints) state.player.hints = {};
    if (state.player.hints[key]) return false;
    state.player.hints[key] = true;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('hud:firstUse', { verbId: key, text: firstUseLine(key), entityId: entityId ?? null });
    }
    return true;
  },

  _emitWhipSnapIfStored(state, targetId) {
    const t = state && state.player && state.player.tether;
    if (!t || t.headId !== ELASTIC_WHIP_HEAD_ID) return false;
    const energy = finite(t.storedEnergy, 0);
    if (!(energy > 0)) return false;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('tether:whipSnap', {
        targetId,
        storedEnergy: energy,
        strainGlow: finite(t.strainGlow, 0),
      });
    }
    // FB-013 — the whip's defining moment is the snap: announce the head once.
    this._announceHead(state, ELASTIC_WHIP_HEAD_ID, targetId);
    return true;
  },

  _cutPayload(state, player, targetId) {
    const vx = finite(player && player.vel && player.vel.x, 0);
    const vz = finite(player && player.vel && player.vel.z, 0);
    const speed = Math.hypot(vx, vz);
    const maxSpeed = positive(player && player.maxSpeed, 120);
    return {
      targetId,
      velocity: { x: vx, z: vz },
      speed,
      slingshot: speed >= maxSpeed * SLINGSHOT_SPEED_MULT,
    };
  },

  // Mirror the tether state onto state.player.tether for HUD/VFX consumers (single-owner rule:
  // they read, we write). null targetId = no tether. restLength lets the cable visual compute
  // real slack (restLength - distance) instead of guessing from strain.
  /**
   * PQ-137.09 — "Tethered pairs share helm loss and inertia."
   *
   * A rope makes two hulls one body. When one end takes a helm-losing hit, the other end feels the
   * share the coupling actually transmits, and it feels it as an INTENT: this system publishes a
   * hitstun impulse and the one law (tumbleStates + resolveHitstunLaw) decides what that means for
   * the partner. It never writes the partner's velocity, never spins it by hand, and never grants
   * a helm loss the law would refuse.
   *
   * THE SHARE IS THE ROPE'S OWN INERTIA. For a coupled pair an impulse J landing on the victim
   * settles to a common velocity change of J/(m_v+m_p); the partner's part of that is
   *   dV_p = dV_v * m_v/(m_v+m_p) = dV_v * mu/m_p,
   * mu being the reduced mass the attachment spring already computes for its stiffness and damping
   * (`sg02DynamicBodyOwner._applyAttachmentSpring`: `reducedMass(owner, target)`). That function is
   * not exported, so the two-line form is written out here against the same two masses — it is the
   * same number, not a second model. A light hull hanging off a heavy one barely moves the heavy;
   * a heavy hull hanging off a light one nearly takes the light one with it.
   *
   * A SLACK LINE TRANSMITS NOTHING. The gate is the attachment authority's own phase, so the
   * rope's answer here and its answer in the solver cannot disagree.
   */
  // NXI-017: a receiver that takes only part of a latched load leaves that same record
  // selectable. Taking the last of it releases the line. This never mints a replacement pod.
  _onLatchedPayloadAcceptance(payload) {
    const state = this.state;
    if (!state || !payload || !this._active) return null;
    if (!(Math.floor(Number(payload.acceptedAmount) || 0) > 0)) return null;
    if (payload.pickupId == null || payload.pickupId !== this._active.targetId) return null;
    const target = state.entities && state.entities.get ? state.entities.get(payload.pickupId) : null;
    if (!target || (target.type !== 'payload' && target.type !== 'pickup')) return null;
    const accepted = Math.max(0, Math.floor(Number(payload.acceptedAmount) || 0));
    // Mining emits this before it subtracts, so the live pool still includes the request.
    const poolNow = latchedLoadRemaining(target);
    const remaining = poolNow == null
      ? Math.max(0, Math.floor(Number(payload.amount) || 0) - accepted)
      : Math.max(0, poolNow - accepted);
    if (remaining > 0) {
      const data = target.data || (target.data = {});
      if (!data.stableLoadId) data.stableLoadId = data.worldRecordId || `load:${target.id}`;
      this._heldLoadId = target.id;
      if (state.player && (state.player.targetId == null || state.player.targetId === target.id)) {
        state.player.targetId = target.id;
      }
      return { heldId: target.id, released: false };
    }
    this._releaseAcceptedLoad(state, target.id);
    return { heldId: null, released: true };
  },

  // Death and the recovery teleport can land in the same turn, before the next physics
  // reconcile sees alive === false. Break every live line that names the player now, so the
  // berth does not inherit a joint to the wreck. Pause and save:loaded do not come through here:
  // a restored line is adopted, not cut. A living selected body stays selected; a missing or
  // dead one is dropped so a recycled id cannot inherit the lock.
  _retirePlayerLines(state, reason) {
    if (!state) return 0;
    this._active = null;
    this._deferredLineEcho = null;
    this._cancelDrillApproach(reason || 'endpoint_lost');
    const playerId = state.playerId;
    const kernel = combatKernel(this);
    const attachments = kernel && kernel.attachments;
    const brokenIds = new Set();
    let broken = 0;
    if (attachments && playerId != null && typeof attachments.breakAttachment === 'function') {
      const rows = [];
      if (typeof attachments.listForEntity === 'function') {
        for (const row of attachments.listForEntity(playerId, true) || []) rows.push(row);
      }
      if (typeof attachments.listControlledBy === 'function') {
        for (const row of attachments.listControlledBy(playerId, true) || []) rows.push(row);
      }
      for (const row of rows) {
        if (!row || row.state !== 'active' || row.id == null || brokenIds.has(row.id)) continue;
        if (row.ownerId !== playerId && row.targetId !== playerId && row.controllerId !== playerId) continue;
        brokenIds.add(row.id);
        const result = attachments.breakAttachment(row, reason || 'endpoint_lost', playerId);
        if (result && result.ok) broken += 1;
      }
    }
    if (typeof this._endTwinBridleForBoundary === 'function') {
      this._endTwinBridleForBoundary(state, reason || 'endpoint_lost');
    }
    if (typeof this._resetPhaseMirror === 'function') this._resetPhaseMirror();
    if (typeof this._mirror === 'function') this._mirror(state, null, 0);
    const now = Number.isFinite(state.simTime) ? state.simTime : (state.tick || 0) / 60;
    this._noRelatchUntil = now + RELATCH_COOLDOWN_S;
    this._noRelatchTargetId = null;
    const playerState = state.player;
    if (playerState && playerState.targetId != null) {
      const target = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(playerState.targetId)
        : null;
      if (!target || target.alive === false) playerState.targetId = null;
    }
    return broken;
  },

  _releaseAcceptedLoad(state, targetId) {
    if (!this._active || this._active.targetId !== targetId) return false;
    const attachmentId = this._active.attachmentId;
    const kernel = combatKernel(this);
    const attachments = kernel && kernel.attachments;
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    // Drop the gameplay latch before the authority cut. The cut notifies tether:broken, and
    // reconcile would otherwise announce a second, reasonless break for the same load.
    this._active = null;
    this._heldLoadId = null;
    if (attachments && player && typeof attachments.cut === 'function') {
      attachments.cut(attachmentId, player.id, 'accepted');
    }
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('tether:broke', { targetId, reason: 'accepted' });
    }
    const now = Number.isFinite(state.simTime) ? state.simTime : (state.tick || 0) / 60;
    this._noRelatchUntil = now + RELATCH_COOLDOWN_S;
    this._noRelatchTargetId = targetId;
    this._resetPhaseMirror();
    if (state.player && state.player.targetId === targetId) state.player.targetId = null;
    this._mirror(state, null, 0);
    return true;
  },

  _shareHelmLoss(payload) {
    if (!payload || payload.victimId == null) return 0;
    // Loop guard: a shared tumble never shares again. One hit crosses each rope once.
    if (payload.source === TETHER_SHARE_SOURCE) return 0;
    const state = this.state;
    if (!state || !state.entities || typeof state.entities.get !== 'function') return 0;
    const deltaV = finite(payload.deltaV, 0);
    if (!(deltaV > 0)) return 0;
    const victim = state.entities.get(payload.victimId);
    if (!victim || victim.alive === false) return 0;
    const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
    if (!byId || typeof byId !== 'object') return 0;

    const victimMass = positive(victim.physicsBody && victim.physicsBody.mass, positive(victim.mass, 1));
    let shared = 0;
    for (const attachment of Object.values(byId)) {
      if (shared >= TETHER_SHARE_MAX_LINKS) break;
      if (!attachment || attachment.state !== 'active') continue;
      if (attachment.ownerId == null || attachment.targetId == null) continue;
      let partnerId = null;
      if (attachment.ownerId === victim.id) partnerId = attachment.targetId;
      else if (attachment.targetId === victim.id) partnerId = attachment.ownerId;
      if (partnerId == null || partnerId === victim.id) continue;
      const partner = state.entities.get(partnerId);
      if (!partner || partner.alive === false || !partner.pos) continue;

      const telemetry = attachmentTelemetry(this.helpers, attachment, state);
      // Fail OPEN only when the authority has no telemetry to give (no physics handle yet); when
      // it answers, its answer is the gate.
      if (telemetry && !TETHER_TAUT_PHASES.has(String(telemetry.phase || 'slack'))) continue;

      const partnerMass = positive(partner.physicsBody && partner.physicsBody.mass, positive(partner.mass, 1));
      const share = victimMass / (victimMass + partnerMass);
      const sharedDeltaV = deltaV * share;
      if (!(sharedDeltaV > 0)) continue;

      // The rope's direction, not the hit's: a coupled pair is pulled along the line between them.
      const dx = partner.pos.x - finite(victim.pos && victim.pos.x, 0);
      const dz = partner.pos.z - finite(victim.pos && victim.pos.z, 0);
      const len = Math.hypot(dx, dz);
      const dirX = len > 1e-6 ? dx / len : finite(payload.dirX, 1);
      const dirZ = len > 1e-6 ? dz / len : finite(payload.dirZ, 0);

      publishHitstunImpulse(this.bus, {
        source: TETHER_SHARE_SOURCE,
        victimId: partner.id,
        attackerId: victim.id,
        attackerMass: victimMass,
        victimMass: partnerMass,
        deltaV: sharedDeltaV,
        dirX,
        dirZ,
        hitSide: signedHitSide(partner, { x: dirX, z: dirZ }, {
          pos: {
            x: finite(partner.pos.x, 0),
            z: finite(partner.pos.z, 0) + Math.max(4, (partner.radius || 8) * 0.75),
          },
        }, partner.id),
        provenance: Object.freeze({
          schemaVersion: 1,
          kind: 'massline',
          source: 'share',
          tag: 'massline_share',
          attachmentId: attachment.id == null ? null : String(attachment.id),
          // The ship whose rope this is: a player-fired web or bridle is owned by an NPC but
          // controlled by the player, so the controller wins; an NPC rope stays its owner's.
          actorId: attachment.controllerId ?? attachment.ownerId,
        }),
        tick: state.tick,
      });
      this.bus.emit('chain:tetherShare', {
        schemaVersion: 1,
        attachmentId: attachment.id == null ? null : attachment.id,
        fromId: victim.id,
        toId: partner.id,
        deltaV: sharedDeltaV,
        sourceDeltaV: deltaV,
        share,
        // mu = m_v*m_p/(m_v+m_p): the coupled inertia the rope carries, published so a reader can
        // check the share against the spring's own number.
        reducedMass: (victimMass * partnerMass) / (victimMass + partnerMass),
        phase: telemetry ? telemetry.phase : null,
        cause: payload.source || payload.cause || null,
        tick: state.tick | 0,
      });
      shared += 1;
    }
    return shared;
  },

  // SF-024 (PB-MASS-A): a snag is a taut, commanded pull producing no span change while a
  // collidable body sits on the load or on the rope itself. Detection owns only a mirror read and
  // two events — the constraint solver is untouched, so hauling through, repositioning, and
  // cutting all remain live verbs while the mark is up.
  _updateSnag(state, player, target, attachment, lineLengthCommand) {
    const snag = this._snag || (this._snag = {
      attachmentId: null, targetId: null, obstacleId: null, obstacleKind: null,
      x: 0, z: 0, stallTicks: 0, clearTicks: 0, active: false,
      pendingObstacleId: null, pendingKind: null, pendingX: 0, pendingZ: 0,
    });
    const playerTether = state.player && state.player.tether;
    if (!attachment || !target || !target.pos || !player || !player.pos) {
      this._releaseSnagLatch(state, snag, 'ended');
      return;
    }
    const activeTargetId = this._active && this._active.targetId != null
      ? this._active.targetId : attachment.targetId;
    if (snag.attachmentId !== attachment.id || snag.targetId !== activeTargetId) {
      this._releaseSnagLatch(state, snag, 'ended');
      snag.attachmentId = attachment.id;
      snag.targetId = activeTargetId;
    }
    const dx = finite(target.pos.x) - finite(player.pos.x);
    const dz = finite(target.pos.z) - finite(player.pos.z);
    const span = Math.hypot(dx, dz);
    const restLength = positive(attachment.restLength, 0);
    const taut = restLength > 0 && span - restLength > SNAG_STRETCH_MIN_WU;
    const playerSpeed = Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z));
    const targetSpeed = Math.hypot(finite(target.vel && target.vel.x), finite(target.vel && target.vel.z));
    // Pull intent is a commanded reel-in OR a hull hauling the load bodily — a slack parked line
    // or a drifting load with no pull is not a snag even when it rests on a rock.
    const pullIntent = lineLengthCommand < -0.01
      || (taut && playerSpeed >= SNAG_PULL_SPEED_MIN_WU_S);
    let spanRate = 0;
    if (span > 1e-6) {
      const nx = dx / span;
      const nz = dz / span;
      spanRate = (finite(target.vel && target.vel.x) - finite(player.vel && player.vel.x)) * nx
        + (finite(target.vel && target.vel.z) - finite(player.vel && player.vel.z)) * nz;
    }
    const impeded = Math.abs(spanRate) <= SNAG_SPAN_RATE_EPS_WU_S
      && targetSpeed <= Math.max(SNAG_TARGET_SPEED_MAX_WU_S, playerSpeed * 0.2);
    let contact = null;
    if (taut && pullIntent && impeded) {
      contact = this._findSnagObstacle(state, player, target, span);
    }
    if (contact) {
      snag.stallTicks += 1;
      snag.clearTicks = 0;
      snag.pendingObstacleId = contact.obstacleId;
      snag.pendingKind = contact.kind;
      snag.pendingX = contact.x;
      snag.pendingZ = contact.z;
    } else {
      snag.stallTicks = 0;
      if (snag.active) {
        snag.clearTicks += 1;
        if (snag.clearTicks >= SNAG_CLEAR_TICKS) this._releaseSnagLatch(state, snag, 'cleared');
      }
    }
    if (!snag.active && snag.stallTicks >= SNAG_STALL_TICKS) {
      snag.active = true;
      snag.obstacleId = snag.pendingObstacleId;
      snag.obstacleKind = snag.pendingKind;
      snag.x = snag.pendingX;
      snag.z = snag.pendingZ;
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('tether:snagged', {
          attachmentId: snag.attachmentId,
          targetId: snag.targetId,
          obstacleId: snag.obstacleId,
          obstacleKind: snag.obstacleKind,
          x: snag.x,
          z: snag.z,
          tick: Number.isFinite(state.tick) ? state.tick : null,
        });
        this.bus.emit('toast', {
          text: 'LINE SNAGGED — haul through, reposition, or cut free.',
          kind: 'warn',
          ttl: 4,
        });
      }
    }
    if (snag.active && contact) {
      snag.obstacleId = contact.obstacleId;
      snag.obstacleKind = contact.kind;
      snag.x = contact.x;
      snag.z = contact.z;
    }
    if (playerTether) {
      if (snag.active) {
        const mirror = this._snagMirror || (this._snagMirror = {
          obstacleId: null, kind: null, x: 0, z: 0,
        });
        mirror.obstacleId = snag.obstacleId;
        mirror.kind = snag.obstacleKind;
        mirror.x = snag.x;
        mirror.z = snag.z;
        // Shared mutable mirror — readers (the HUD) consume it per frame and never retain it.
        playerTether.snag = mirror;
      } else {
        playerTether.snag = null;
      }
    }
  },

  // Nearest collidable body fouling the line: first the load itself touching a hull (the pinch
  // point sits where they meet), then a body clipping the rope span (the saw point). Non-solid
  // pickups and the endpoints themselves never count.
  _findSnagObstacle(state, player, target, span) {
    const px = finite(player.pos.x);
    const pz = finite(player.pos.z);
    const tx = finite(target.pos.x);
    const tz = finite(target.pos.z);
    const scratch = this._snagScratch ||= [];
    const center = this._snagQueryCenter || (this._snagQueryCenter = { x: 0, z: 0 });
    center.x = (px + tx) * 0.5;
    center.z = (pz + tz) * 0.5;
    const radius = span * 0.5 + SNAG_QUERY_PAD_WU;
    const nearby = hasStepSpatialQuery(state)
      ? queryNearbyEntities(state, center, radius, scratch)
      : entityIndexLane(state, 'collidables') || queryTypes(state, SNAG_TYPES, scratch,
        Array.isArray(state.entityList) ? 'list' : 'map');
    // Footprints can cross the line's search window from another cell. Keep
    // only those whose skin actually intersects the midpoint disc.
    let write = 0;
    for (const e of nearby) {
      if (!this._snagObstacleEligible(e, player, target)) continue;
      const dx = finite(e.pos.x) - center.x, dz = finite(e.pos.z) - center.z;
      const reach = radius + positive(e.radius, 0);
      if (dx * dx + dz * dz <= reach * reach) scratch[write++] = e;
    }
    scratch.length = write;
    const targetR = positive(target.radius, 4);
    let best = null;
    let bestD2 = Infinity;
    // Pass 1 — the load is touching the body.
    for (const e of scratch) {
      const ddx = finite(e.pos.x) - tx;
      const ddz = finite(e.pos.z) - tz;
      const reach = positive(e.radius, 0) + targetR + SNAG_CONTACT_MARGIN_WU;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 <= reach * reach && d2 < bestD2) {
        const point = closestPointOnSegment(e.pos.x, e.pos.z, px, pz, tx, tz);
        bestD2 = d2;
        best = { obstacleId: e.id, kind: 'contact', x: point.x, z: point.z };
      }
    }
    if (best) return best;
    // Pass 2 — a body is clipping the rope span; nearest to the load wins.
    for (const e of scratch) {
      const reach = positive(e.radius, 0) + SNAG_CONTACT_MARGIN_WU;
      const point = closestPointOnSegment(e.pos.x, e.pos.z, px, pz, tx, tz);
      if (!point) continue;
      const ddx = point.x - finite(e.pos.x);
      const ddz = point.z - finite(e.pos.z);
      if (ddx * ddx + ddz * ddz > reach * reach) continue;
      const distToTarget = (point.x - tx) * (point.x - tx) + (point.z - tz) * (point.z - tz);
      if (distToTarget < bestD2) {
        bestD2 = distToTarget;
        best = { obstacleId: e.id, kind: 'line', x: point.x, z: point.z };
      }
    }
    return best;
  },

  _snagObstacleEligible(e, player, target) {
    if (!e || e.alive === false || !e.pos) return false;
    if (e.id === player.id || e.id === target.id) return false;
    return e.collides !== false;
  },

  _releaseSnagLatch(state, snag, reason) {
    // Clear the mirror even when the latch is already gone: reset handlers and the inactive
    // _mirror path call this with this._snag === null, and a stale mirror must never outlive it.
    const t = state && state.player && state.player.tether;
    if (t) t.snag = null;
    if (!snag) return;
    if (snag.active && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('tether:snagCleared', {
        attachmentId: snag.attachmentId,
        targetId: snag.targetId,
        obstacleId: snag.obstacleId,
        reason,
        tick: Number.isFinite(state && state.tick) ? state.tick : null,
      });
    }
    snag.attachmentId = null;
    snag.targetId = null;
    snag.obstacleId = null;
    snag.obstacleKind = null;
    snag.pendingObstacleId = null;
    snag.pendingKind = null;
    snag.stallTicks = 0;
    snag.clearTicks = 0;
    snag.active = false;
  },

  _mirror(
    state,
    targetId,
    strain,
    restLength = 0,
    phase = 'slack',
    command = null,
    lineLengthCommand = 0,
    automaticBreakAllowed = false,
    headId = null,
    telemetry = null,
  ) {
    const player = state.player || (state.player = {});
    const t = player.tether || (player.tether = { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' });
    t.active = targetId != null;
    // A line that is gone (cut, broke, target lost, docked, sector boundary) takes its snag mark
    // with it — the latch lives on this system, the mirror field is the single reader surface.
    if (!t.active) this._releaseSnagLatch(state, this._snag, 'ended');
    t.targetId = targetId;
    t.strain = strain || 0;
    t.restLength = restLength || 0;
    t.phase = t.active ? normalizePhase(phase) : 'slack';
    t.load = t.active ? Math.max(computeTetherLoad(t.phase, t.strain),
      t.phase === 'slack' ? 0 : clamp(finite(telemetry?.overloadRatio), 0, 1)) : 0;
    // SFQ-B026 — the smoothed display read of real constraint load vs break threshold. A gone line
    // clears it with the rest of its mirror; consumers degrade to strain when the field is absent.
    t.tensionEstimate = t.active ? Math.min(2, Math.max(0, finite(this._tensionEstimate, 0))) : 0;
    if (!t.active) this._tensionEstimate = 0;
    t.attachmentId = this._active ? this._active.attachmentId : null;
    // THROW-01: when this line began, for the grip-grace window (heldBodyGrip.js).
    const gripKey = t.active ? `${t.attachmentId}|${t.targetId}` : null;
    if (gripKey !== this._gripKey) { this._gripKey = gripKey; t.latchedTick = gripKey ? state.tick : null; }
    t.lineControl = !!(t.active && command && command.lineControl);
    t.lineLengthRate = t.lineControl ? finite(lineLengthCommand, 0) : 0;
    t.orbitDirection = t.lineControl ? finite(command && command.orbitDirection, 0) : 0;
    t.pump = !!(t.lineControl && command && command.pump);
    t.reeling = !!(t.active && lineLengthCommand < 0);
    t.payingOut = !!(t.active && lineLengthCommand > 0);
    t.reelStrength = t.active ? finite(this._reelStrength, 0) : 0;
    // This is a mirror of the attachment authority's decision, not a second policy. Consumers must
    // fail closed: an absent/false flag means load telemetry is informational, never a break alarm.
    t.automaticBreakAllowed = !!(t.active && automaticBreakAllowed);
    // A deployed line snapshots its fitted head policy. Mirror that immutable attachment identity
    // instead of reading the player's current fitting, which may change while this line is active.
    t.headId = t.active && typeof headId === 'string' ? headId : null;
    // RW-01: the winch brace is a property of the live line (taut to a massive anchor), so it is
    // mirrored from the attachment authority's own resolver — never a second policy here.
    const brace = t.active ? resolveWinchBrace(state, state.playerId) : null;
    t.braced = !!brace;
    t.braceLoad = brace
      ? Math.min(1, finite(brace.attachment.braceLoadN, 0) / WINCH_BRACE.snapLoad)
      : 0;
    t.slingshotT = Math.max(0, finite(t.slingshotT, 0));
    t.slingshot = t.slingshotT > 0;
    const stretch = t.active ? finite(telemetry && telemetry.stretch, 0) : 0;
    const storedEnergy = t.active
      ? finite(telemetry && telemetry.storedEnergy, whipStoredEnergy(stretch))
      : 0;
    const strainGlow = t.active ? whipGlowFromStoredEnergy(storedEnergy, t.restLength) : 0;
    t.storedEnergy = storedEnergy;
    t.strainGlow = strainGlow;
    t.spentEnergy = t.active ? finite(telemetry && telemetry.spentEnergy, 0) : 0;
    const cadence = this._ensureCadenceRuntime(state, t.active ? t.attachmentId : null);
    const view = t.cadence || (t.cadence = {});
    view.version = 1;
    view.phase = t.active ? cadence.phase : 'idle';
    view.reelVelocity = t.active ? cadence.winch.velocity : 0;
    view.appliedWork = t.active ? cadence.winch.appliedWork : 0;
    if (t.active && this._cadenceLastPhase !== view.phase) {
      this._cadenceLastPhase = view.phase;
      this.bus.emit('massline:cadenceChanged', { sourceId: state.playerId, targetId,
        attachmentId: t.attachmentId, phase: view.phase, tick: state.tick });
    }
    // FB-013 — the frame coupler's defining moment is its rigid lock: the first taut phase of a
    // latch under that head. One distinct receipt, one first-use line, once per latch.
    if (t.active && t.headId === 'frame_coupler' && (t.phase === 'loaded' || t.phase === 'overload')) {
      if (this._couplerLockLatchedId !== t.attachmentId) {
        this._couplerLockLatchedId = t.attachmentId;
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('tether:couplerLock', {
            sourceId: state.playerId,
            targetId,
            attachmentId: t.attachmentId,
          });
        }
        this._announceHead(state, 'frame_coupler', targetId);
      }
    } else if (!t.active) {
      this._couplerLockLatchedId = null;
    }
    if (t.active && t.headId === ELASTIC_WHIP_HEAD_ID) {
      t.load = Math.max(t.load, strainGlow);
    }
    // FB-006 — the ride derivation runs where the live pair is already in hand, after every
    // other mirror field is final. Publishes t.ride for the HUD chip, the release grade and the
    // first-ride line; a slack/inactive line clears it.
    this._updateRide(state, t, targetId);
  },
};

function publishTwinBridleSetup(state, setup) {
  if (!state || !setup) return null;
  const view = state.masslineBridle && typeof state.masslineBridle === 'object'
    ? state.masslineBridle
    : (state.masslineBridle = {});
  view.schemaVersion = 1;
  view.phase = 'select_endpoint_b';
  view.sourceId = setup.sourceId;
  view.sourceReceiptId = setup.sourceReceiptId;
  view.selectedAt = setup.selectedAt;
  view.expiresAt = setup.expiresAt;
  view.lastDenial = setup.lastDenial || null;
  view.lastDenialTargetId = setup.lastDenialTargetId ?? null;
  return view;
}

function ensureRemoteMasslineMirror(state) {
  const player = state.player || (state.player = {});
  if (!player.remoteMassline || typeof player.remoteMassline !== 'object') {
    player.remoteMassline = {
      active: false,
      kind: null,
      headId: null,
      phase: 'idle',
      sourceId: null,
      targetId: null,
      attachmentId: null,
      caughtId: null,
      expiresAt: null,
      restLength: 0,
      strain: 0,
      load: 0,
      automaticBreakAllowed: true,
      lastEndReason: null,
      lastDenial: null,
    };
  }
  return player.remoteMassline;
}

function currentSectorId(state) {
  return state && state.world && state.world.currentSectorId != null
    ? state.world.currentSectorId
    : null;
}

/** Validate only the authored A↔B rope. The controller ship is never considered an endpoint. */
export function validateTwinBridlePair(host, state, player, source, target, def) {
  if (!isAttachable(source, player && player.id) || !isAttachable(target, player && player.id)) {
    return 'endpoint_lost';
  }
  if (source.id === target.id) return 'same_endpoint';
  // PT-FIX-C item 2 — the bridle pair admits what the pilot's reel reaches, the same ONE scale
  // the bridle attachment's own policy maxLength carries (attachments.js).
  const maxLength = effectiveTetherMaxLength(def, player, state) ?? 480;
  const worlds = contextualRemoteAttachmentWorlds(source, target);
  const physicalDistance = Math.hypot(
    worlds.targetWorld.x - worlds.sourceWorld.x,
    worlds.targetWorld.z - worlds.sourceWorld.z,
  );
  if (physicalDistance > maxLength) return 'pair_out_of_range';
  // Stations and planets stay anchors only: two scenery masses cannot bridle each other.
  // A moving heavy NPC is a legal second endpoint. Whether it notices the line is mass and
  // momentum, not an admission flag.
  if (isLargeBridleEndpoint(source) && isLargeBridleEndpoint(target)) return 'two_heavy_endpoints';
  if (activeAttachmentPathExists(state, source.id, target.id)) return 'attachment_cycle';
  // The bridle has no player endpoint: the rope runs source→target, so the geometry checked is
  // that remote pair, and the remote source stands in the override's `player` field (identity
  // exclusion only — the controller ship is never a third endpoint). Both ends are excluded by
  // identity inside the provider.
  if (masslineObstructed(host, state, source, target, worlds, null, 'named')) return 'blocked';
  return null;
}

function contextualRemoteAttachmentWorlds(source, target) {
  return {
    sourceWorld: remoteAttachmentWorld(source, target && target.pos),
    targetWorld: remoteAttachmentWorld(target, source && source.pos),
  };
}

function remoteAttachmentWorld(entity, toward) {
  if (!entity || !entity.pos) return { x: 0, y: 0, z: 0 };
  // Moving payloads/craft attach through COM. A hull-offset world-to-world rope would apply yaw
  // torque and become an accidental facing controller; static scenery keeps the visible surface hit.
  if (towAnchorAtCenterOfMass(entity)) {
    return { x: entity.pos.x, y: 0, z: entity.pos.z };
  }
  return surfacePointToward(entity, toward);
}

function isLargeBridleEndpoint(entity) {
  if (!entity) return false;
  if (LARGE_BRIDLE_ENDPOINT_TYPES.has(entity.type)) return true;
  const body = entity.physicsBody;
  if (body && typeof body === 'object' && body.dynamic === false) return true;
  const mass = Number(body && body.mass != null ? body.mass : entity.mass);
  return Number.isFinite(mass) && mass >= MASSIVE_ANCHOR_MIN_MASS;
}

function isNamedAceEntity(entity) {
  const data = entity && entity.data || {};
  const ai = data.ai || {};
  return data.namedAceId != null
    || data.aceId != null
    || ai.namedAceId != null
    || ai.aceId != null
    || data.named === true
    || data.ace === true
    || data.isAce === true;
}

// The cooldown ledger is keyed actor:attachment and attachment ids only ever grow, so an entry
// that has outlived the cooldown can never block a cut again — a missing key already reads as
// "ready". Dropping the expired ones on every write bounds the map to the cuts of the last
// cooldown window instead of one row per bridle ever cut in the session.
function pruneExpiredBridleCuts(ticks, currentTick) {
  for (const [key, lastTick] of ticks) {
    if (!Number.isFinite(lastTick) || currentTick - lastTick >= NPC_BRIDLE_CUT_COOLDOWN_TICKS) ticks.delete(key);
  }
}

function cutNearestPlayerTwinBridle(host, actor, { rangeWu, reason, tick } = {}) {
  const state = host && host.state;
  const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  const kernel = combatKernel(host);
  const attachments = kernel && kernel.attachments;
  if (!byId || typeof byId !== 'object' || !attachments
      || typeof attachments.breakAttachment !== 'function') return null;

  const playerId = state.playerId;
  const range = positive(rangeWu, NPC_BRIDLE_CUT_RANGE_WU);
  const rangeSq = range * range;
  let nearest = null;
  let nearestDistanceSq = Infinity;
  for (const attachment of Object.values(byId)) {
    if (!attachment || attachment.state !== 'active' || attachment.defId !== TWIN_BRIDLE_DEF_ID) continue;
    if (attachment.controllerId == null || String(attachment.controllerId) !== String(playerId)) continue;
    const source = state.entities && state.entities.get ? state.entities.get(attachment.ownerId) : null;
    const target = state.entities && state.entities.get ? state.entities.get(attachment.targetId) : null;
    if (!source || source.alive === false || !target || target.alive === false) continue;
    const distanceSq = distanceToSegmentSq(actor.pos, source.pos, target.pos);
    if (distanceSq > rangeSq) continue;
    if (distanceSq < nearestDistanceSq
        || (distanceSq === nearestDistanceSq
          && String(attachment.id).localeCompare(String(nearest && nearest.id)) < 0)) {
      nearest = attachment;
      nearestDistanceSq = distanceSq;
    }
  }
  if (!nearest) return null;

  const currentTick = Number.isFinite(tick) ? Math.trunc(tick)
    : Number.isFinite(state.tick) ? Math.trunc(state.tick) : 0;
  const key = `${String(actor.id)}:${String(nearest.id)}`;
  const lastTick = host._npcBridleCutTicks && host._npcBridleCutTicks.get(key);
  if (Number.isFinite(lastTick) && currentTick - lastTick < NPC_BRIDLE_CUT_COOLDOWN_TICKS) return null;
  const result = attachments.breakAttachment(nearest, reason || 'specialist_cut', actor.id);
  if (!result || !result.ok) return null;
  if (!host._npcBridleCutTicks) host._npcBridleCutTicks = new Map();
  pruneExpiredBridleCuts(host._npcBridleCutTicks, currentTick);
  host._npcBridleCutTicks.set(key, currentTick);
  if (host.bus && typeof host.bus.emit === 'function') {
    host.bus.emit('massline:npcCounterplay', {
      schemaVersion: 1,
      verb: 'cut_bridle',
      role: reason === 'ace_cut' ? 'ace' : 'specialist',
      actorId: actor.id,
      attachmentId: nearest.id,
      reason: reason || 'specialist_cut',
      tick: currentTick,
    });
  }
  return {
    verb: 'cut_bridle',
    ok: true,
    role: reason === 'ace_cut' ? 'ace' : 'specialist',
    attachmentId: nearest.id,
  };
}

function distanceToSegmentSq(point, start, end) {
  if (!point || !start || !end) return Infinity;
  const px = Number(point.x);
  const pz = Number(point.z);
  const ax = Number(start.x);
  const az = Number(start.z);
  const bx = Number(end.x);
  const bz = Number(end.z);
  if (![px, pz, ax, az, bx, bz].every(Number.isFinite)) return Infinity;
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const projection = lengthSq > 1e-9
    ? clamp(((px - ax) * dx + (pz - az) * dz) / lengthSq, 0, 1)
    : 0;
  const nearestX = ax + dx * projection;
  const nearestZ = az + dz * projection;
  return (px - nearestX) ** 2 + (pz - nearestZ) ** 2;
}

function activeAttachmentPathExists(state, sourceId, targetId) {
  const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!byId || typeof byId !== 'object') return false;
  const adjacency = new Map();
  const connect = (a, b) => {
    if (!adjacency.has(a)) adjacency.set(a, []);
    adjacency.get(a).push(b);
  };
  for (const attachment of Object.values(byId)) {
    if (!attachment || attachment.state !== 'active') continue;
    if (attachment.ownerId == null || attachment.targetId == null) continue;
    connect(attachment.ownerId, attachment.targetId);
    connect(attachment.targetId, attachment.ownerId);
  }
  const pending = [sourceId];
  const visited = new Set([sourceId]);
  while (pending.length) {
    const id = pending.shift();
    for (const next of adjacency.get(id) || []) {
      if (next === targetId) return true;
      if (visited.has(next)) continue;
      visited.add(next);
      pending.push(next);
    }
  }
  return false;
}

function rememberAcquisitionIntent(host, state, player, now) {
  const inp = state && state.input || {};
  // In twin-stick, input.js derives turnIntent from nose-to-aim lag
  // (turnIntentFromAim: true). That is the nose slewing behind the aim, never a manual turn
  // asking for a sideways orbit anchor — only genuine hand yaw drives turn-side bias and reversals.
  const turn = inp.turnIntentFromAim === true ? 0 : clamp(finite(inp.turnIntent), -1, 1);
  const moveX = clamp(finite(inp.moveX), -1, 1);
  const moveZ = clamp(finite(inp.moveZ), -1, 1);
  const active = Math.abs(turn) > 0.06 || Math.abs(moveX) > 0.06 || Math.abs(moveZ) > 0.06;
  if (active) {
    host._recentIntent.turn = turn;
    host._recentIntent.moveX = moveX;
    host._recentIntent.moveZ = moveZ;
    host._recentIntent.at = now;
  }
  const recent = active || now - host._recentIntent.at <= INTENT_HISTORY_S
    ? host._recentIntent
    : { turn: 0, moveX: 0, moveZ: 0, at: -Infinity };
  const strongSign = Math.abs(turn) >= STRONG_TURN_THRESHOLD ? Math.sign(turn) : 0;
  const reversed = strongSign !== 0
    && host._lastStrongTurn.sign !== 0
    && strongSign !== host._lastStrongTurn.sign
    && now - host._lastStrongTurn.at <= INTENT_HISTORY_S;
  if (strongSign !== 0) {
    host._lastStrongTurn.sign = strongSign;
    host._lastStrongTurn.at = now;
  }
  return {
    turn: recent.turn,
    moveX: recent.moveX,
    moveZ: recent.moveZ,
    dir: intentWorldDirection(player, recent),
    reversed,
  };
}

function intentWorldDirection(player, intent) {
  const rot = finite(player && player.rot);
  const fx = Math.cos(rot);
  const fz = Math.sin(rot);
  const rx = -fz;
  const rz = fx;
  const forward = Math.max(0.35, Math.max(0, finite(intent && intent.moveZ)));
  const lateral = finite(intent && intent.moveX) + finite(intent && intent.turn) * 1.05;
  const x = fx * forward + rx * lateral;
  const z = fz * forward + rz * lateral;
  const length = Math.hypot(x, z);
  return length > 1e-6 ? { x: x / length, z: z / length } : { x: fx, z: fz };
}

function lostLineEndpoint(attachment, player, target) {
  if (!attachment || attachment.state !== 'active' || !player?.alive || attachment.ownerId !== player.id
    || (attachment.ownerGeneration != null && occupantGenerationOf(player) !== attachment.ownerGeneration)) return 'endpoint_lost';
  if (!target || target.alive === false || attachment.targetId !== target.id
    || !Number.isFinite(target.pos?.x) || !Number.isFinite(target.pos?.z)
    || (attachment.targetGeneration != null && occupantGenerationOf(target) !== attachment.targetGeneration)) return 'target_lost';
  return null;
}

function lineTarget(state, id) {
  if (id == null) return null;
  // The sim list also holds spent Swarm wrecks. Distant traffic and dormant
  // rocks live in the same world tables the submitted picture resolves.
  return state.entities?.get?.(id) || resolveWorldPresentationEntity(state, id);
}

export const LINE_EDGE_PX = 48;

// A real canvas supplies the submitted pick. Aim sticks, world taps and
// headless flights have only a projection of the bodies' physical bounds.
export function pickTetherPointerTarget(candidates, point, player, state, project) {
  if ('pickId' in point) return lineTarget(state, point.pickId);
  const scratch = {};
  const cursor = project?.(point, scratch);
  const screen = Number.isFinite(cursor?.x) && Number.isFinite(cursor?.y) && !cursor.behind;
  const px = screen ? cursor.x : point.x;
  const py = screen ? cursor.y : point.z;
  let best = null;
  let bestDistance = LINE_EDGE_PX;
  let bestRange = Infinity;
  for (const candidate of candidates) {
    if (!isAttachable(candidate, player.id, state)) continue;
    const pos = screen ? project(candidate.pos, scratch) : candidate.pos;
    if (!pos || pos.behind) continue;
    const dx = pos.x - px, dy = (screen ? pos.y : pos.z) - py;
    let radius = Math.max(0, finite(candidate.radius));
    if (screen && radius) {
      const edge = project({ x: candidate.pos.x + radius, z: candidate.pos.z }, scratch);
      if (edge && !edge.behind) radius = Math.hypot(edge.x - px - dx, edge.y - py - dy);
    }
    const distance = Math.max(0, Math.hypot(dx, dy) - radius);
    if (!Number.isFinite(distance) || distance > bestDistance) continue;
    const range = distance2d(player.pos, candidate.pos);
    if (distance === bestDistance && (range > bestRange
        || (range === bestRange && compareEntityIds(candidate, best) >= 0))) continue;
    best = candidate;
    bestDistance = distance;
    bestRange = range;
  }
  return best;
}

/**
 * The first F of the game takes the rock the lesson marks, wherever the mouse happens to rest: a
 * passing hauler near the cursor never steals it. A cursor squarely on another body the Rope can take
 * still means that body, and so does a Shift-Tab pick in reach. Null once the lesson is over, or when
 * the rock is out of reach or behind something.
 */
export function lessonRockForPress(host, player, def, state, pointer, pickedId = pointer?.pickId) {
  const rock = openingLessonRock(state);
  if (!rock || !player?.pos) return null;
  const maxLength = effectiveTetherMaxLength(def, player, state);
  const wanted = (body) => body && body !== rock && body.pos
    && !validateAcquisitionTarget(host, player, body, def, state, null, null, 'named', maxLength);
  if (state.player?.targetKind === 'object' && wanted(lockedBody(state))) return null;
  if (pointer?.active === true && Number.isFinite(pointer.x) && Number.isFinite(pointer.z)) {
    const picked = pickedId !== undefined ? lineTarget(state, pickedId)
      : pickTetherPointerTarget(acquireCandidates(state, pointer, maxLength, host._targetScratch ||= []),
        pointer, player, state, host.helpers?.worldToScreen);
    if (picked?.pos && distance2d(pointer, picked.pos) <= Math.max(0, finite(picked.radius)) && wanted(picked)) return null;
  }
  return validateAcquisitionTarget(host, player, rock, def, state, null, null, 'named', maxLength) ? null : rock;
}

export function buildAcquisitionSnapshot(host, player, def, state, intent, admissionSource = null, capturedAim = null) {
  const maxLength = effectiveTetherMaxLength(def, player, state);
  const aimPoint = aimWorldFor(player, state, maxLength);
  const pointer = capturedAim || liveTetherPointer(state);
  const lessonRock = admissionSource ? null : lessonRockForPress(host, player, def, state, pointer);
  if (lessonRock) {
    return pointerAcquisitionSnapshot(host, player, lessonRock, state, { maxLength, intent,
      aim: { x: lessonRock.pos.x, z: lessonRock.pos.z, active: true } });
  }
  const aimSample = pointer || { active: false };
  const pointerActive = !admissionSource && aimSample.active === true
    && Number.isFinite(aimSample.x) && Number.isFinite(aimSample.z);
  if (pointerActive) {
    let pointed;
    if ('pickId' in pointer) {
      // The view already resolved foreground depth and the 48px edge. Never
      // redo that search around the ship, even if the pictured body is gone.
      pointed = lineTarget(state, pointer.pickId);
      if (pointer.pickId != null && (!pointed || (pointer.pickGeneration != null
          && pointer.pickGeneration !== occupantGenerationOf(pointed)))) {
        return { ...emptyAcquisitionSnapshot('target-lost', intent), aim: pointer };
      }
    } else {
      const candidates = acquireCandidates(state, pointer, maxLength, host._targetScratch ||= []);
      const field = queryAsteroidField(state, pointer, maxLength, host._fieldTargetScratch ||= []);
      const exactGather = beginExactCandidateGather(host);
      for (const rock of field) appendExactCandidateOnce(candidates, rock, exactGather);
      releaseExactCandidateGather(exactGather);
      pointed = pickTetherPointerTarget(candidates, pointer, player, state, host.helpers?.worldToScreen);
    }
    if (!pointed && !('pickId' in pointer) && state.player?.targetKind === 'object') pointed = lockedBody(state);
    if (!pointed?.pos) return { ...emptyAcquisitionSnapshot('no-target', intent), aim: pointer };
    const snapshot = pointerAcquisitionSnapshot(host, player, pointed, state, { maxLength, intent, aim: pointer });
    snapshot.denial = validateAcquisitionTarget(host, player, pointed, def, state, null, null, 'named', maxLength);
    return snapshot;
  }
  const cursorActive = !admissionSource && (capturedAim || 'tetherPointer' in (state.input || {}))
    ? pointerActive : acquisitionCursorActive(state);
  const aimField = createAimField(player, {
    active: cursorActive,
    point: aimPoint,
    fromStick: state.input?.aimFromStick === true,
    scale: latchGraceScale(state),
    heading: intent.dir,
  }, host._aimFieldScratch || (host._aimFieldScratch = {}));
  const hostileOf = (entity) => isHostileToPlayer(entity, player.team, state);

  const reach = maxLength + latchReachAllowance(null, maxLength);
  const focus = state.player && state.player.flybyFocus;
  const focusTarget = focus && focus.active && focus.targetId != null && state.entities?.get
    ? state.entities.get(focus.targetId)
    : null;
  const selectedPayloadId = masslineSelectedPayloadTargetId(state);
  const routeId = masslineRouteTargetId(state);
  const queryRadius = Math.max(reach, maxLength + CURSOR_LATCH_GRACE_MAX);
  const candidates = acquireCandidates(state, player.pos, queryRadius, host._targetScratch ||= []);
  const fieldHits = queryAsteroidField(state, player.pos, queryRadius, host._fieldTargetScratch ||= []);
  const exactGather = beginExactCandidateGather(host);
  for (let i = 0; i < fieldHits.length; i++) appendExactCandidateOnce(candidates, fieldHits[i], exactGather);
  appendExactCandidateOnce(candidates, selectedPayloadId != null && state.entities?.get
    ? state.entities.get(selectedPayloadId) : null, exactGather);
  appendExactCandidateOnce(candidates, focusTarget, exactGather);
  appendExactCandidateOnce(candidates, lockedKind(state, lockedBody(state)) === 'object' ? lockedBody(state) : null, exactGather);
  appendExactCandidateOnce(candidates, routeId != null && state.entities?.get ? state.entities.get(routeId) : null, exactGather);
  releaseExactCandidateGather(exactGather);

  // One obstacle batch for every candidate's prospective segment: the dormant field is walked
  // once per snapshot instead of once per candidate. In Twin Bridle's second press the segments
  // are the remote A→candidate pairs the bridle will actually span.
  const obstacles = collectAcquisitionObstacles(host, state, player, candidates, maxLength, admissionSource);

  const physicallyEligible = host._eligibleScratch || (host._eligibleScratch = []);
  const deniedCandidates = host._deniedScratch || (host._deniedScratch = []);
  const denialById = host._denialById || (host._denialById = new Map());
  const byId = host._byId || (host._byId = new Map());
  const physicallyEligibleIds = host._eligibleIdSet || (host._eligibleIdSet = new Set());
  physicallyEligible.length = 0;
  deniedCandidates.length = 0;
  denialById.clear();
  byId.clear();
  physicallyEligibleIds.clear();
  // A Shift-Tab object is a named request, like a bridle pair or the rover drill: a loose rock sitting in
  // front of it never refuses or swaps it (in a rock pile the pick is usually behind another rock). Range,
  // a station hull and the body's own class still refuse it.
  for (let i = 0; i < candidates.length; i++) {
    const entity = candidates[i];
    if (!isAttachable(entity, player.id, state) || byId.has(entity.id)) continue;
    byId.set(entity.id, entity);
    const denial = validateAcquisitionTarget(host, player, entity, def, state, obstacles, admissionSource,
      acquisitionModeFor(state, entity, admissionSource), maxLength);
    if (!admissionSource && denial === 'out-of-range') continue;
    denialById.set(entity.id, denial);
    if (denial) deniedCandidates.push(entity);
    else {
      physicallyEligible.push(entity);
      physicallyEligibleIds.add(entity.id);
    }
  }
  physicallyEligible.sort(compareEntityIds);
  // The denied list feeds ranking only when nothing is eligible, so its order matters only
  // then (failure receipts rank it). With an eligible pick it stays unsorted and unused.
  if (!physicallyEligible.length) deniedCandidates.sort(compareEntityIds);
  // Without a pointer an in-reach Shift-Tab pick can still report a real
  // obstruction. A scanner lock outside the line's reach has no claim on F.
  if (!admissionSource && state.player && state.player.targetKind === 'object') {
    const selected = lockedBody(state);
    const selectedDenial = selected ? denialById.get(selected.id) : null;
    if (selectedDenial) return emptyAcquisitionSnapshot(selectedDenial, intent);
  }
  // Priority is allowed to choose only inside the physically valid set. Retain invalid records
  // solely when no valid body exists so the receipt can still explain blocked/out-of-range truth.
  let rankingCandidates = physicallyEligible.length ? physicallyEligible : deniedCandidates;
  if (!rankingCandidates.length) return emptyAcquisitionSnapshot('no-target', intent);

  const focusId = focusTarget
    && physicallyEligibleIds.has(focusTarget.id)
    && isAuthorizedFocusTarget(state, player, focusTarget)
    ? focusTarget.id
    : null;
  // The pilot's Shift-Tab object (combat/targetSelect.js) is a command, not a guess: a selected object
  // in reach is what the Line ropes, ahead of the nearest-throwable fallback and the cursor. A Tab-locked
  // hostile is the AIM, not the rope's catch: it is where the throw goes, so it never claims the press
  // (owner 2026-12-07: hold F ropes the selected object, then the nearest; release throws at the lock).
  const lock = lockedBody(state);
  const lockId = lock && physicallyEligibleIds.has(lock.id) && lockedKind(state, lock) === 'object'
    ? lock.id : null;
  const eligibleSelectedPayloadId = physicallyEligibleIds.has(selectedPayloadId) ? selectedPayloadId : null;
  const eligibleRouteId = physicallyEligibleIds.has(routeId) ? routeId : null;

  // The scanner's explicit payload choice leases the fallback. Other context is weighted.
  const forceId = eligibleSelectedPayloadId;
  // The Swarm throw-assist narrows the press to throwable hostiles near the cursor, but never past a
  // Shift-Tab object in reach: the selection decides (owner 2026-12-07), and a narrowed list without
  // the lock would rope the hostile under the cursor instead (lane 1, 12-07: F roped Wasp 352 with
  // rock 331 selected).
  if (cursorActive && physicallyEligible.length > 0 && forceId == null && lockId == null) {
    const aimed = swarmCursorCandidates(host, physicallyEligible, player, state, aimField);
    if (aimed.length) rankingCandidates = aimed;
  }
  let ranked = rankMasslineIntent(player, rankingCandidates, {
    maxRange: maxLength,
    aimField,
    scratch: host._rankScratch,
    turnIntent: intent.turn,
    focusId,
    routeId: eligibleRouteId,
    selectedId: eligibleSelectedPayloadId,
    omitOutOfCone: true,
    isHostile: hostileOf,
    isObstructed: (entity) => denialById.get(entity.id) === 'blocked',
    ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
    // The ranker and admission share the same surface allowance.
    reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
  });
  // The first lesson of the game is one press of the Line key near a rock, with the mouse wherever
  // it happens to be (issue #1352: zero latches in a minute of trying). When the aim cone holds
  // nothing worth taking, the press falls back to the best throwable body in reach, nearest first.
  // Named admissions (Twin Bridle's second press, the rover's drill) keep their exact request.
  if (!admissionSource && forceId == null && !hasLiveRankedRecord(ranked)) {
    const reachRanked = rankNearestInReach(host, player, physicallyEligible, denialById, intent, maxLength, state, hostileOf);
    if (reachRanked) ranked = reachRanked;
  }
  // The lock outranks everything the pointer did not deliberately paint: if the pick is not a body
  // the cursor sits on, the locked body in reach is the pick (it beats the nearest-throwable fallback).
  let leaseId = forceId;
  if (lockId != null && forceId == null && !admissionSource) {
    const first = ranked.find((record) => record.score > 0);
    const painted = first && first.id !== lockId && first.reasons.context.source === 'cursor-paint'
      && state.player.targetKind !== 'object';
    if (!painted && !(first && first.id === lockId)) {
      const locked = rankMasslineIntent(player, rankingCandidates, {
        maxRange: maxLength,
        aimField,
        scratch: host._rankScratch,
        turnIntent: intent.turn,
        focusId,
        routeId: eligibleRouteId,
        selectedId: lockId,
        omitOutOfCone: true,
        isHostile: hostileOf,
        isObstructed: (entity) => denialById.get(entity.id) === 'blocked',
        ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
        reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
      });
      if (locked.some((record) => record.id === lockId && record.score > 0)) { ranked = locked; leaseId = lockId; }
    }
  }
  const lead = ranked.find((record) => record.score > 0) || ranked[0];
  const leadContext = lead && lead.reasons && lead.reasons.context;
  const context = {
    id: leadContext ? leadContext.id : 'precision-pick',
    label: leadContext ? leadContext.label : 'PICK',
    source: leadContext ? leadContext.source : 'general-pick',
    forceId: leaseId,
  };
  return { ranked, byId, context, intent, aim: aimSample, maxLength, denial: null };
}

function pointerAcquisitionSnapshot(host, player, picked, state, { maxLength, intent, aim }) {
  const aimField = createAimField(player, { active: true, point: aim, heading: intent.dir },
    host._aimFieldScratch ||= {});
  const ranked = rankMasslineIntent(player, [picked], {
    maxRange: maxLength, aimField, scratch: host._rankScratch, selectedId: picked.id,
    isHostile: (entity) => isHostileToPlayer(entity, player.team, state),
    ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
    reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
  });
  const context = ranked[0].reasons.context;
  context.source = 'cursor-paint';
  const byId = host._byId ||= new Map();
  byId.clear();
  byId.set(picked.id, picked);
  return {
    ranked, byId, context: { ...context, forceId: picked.id }, intent, aim,
    maxLength, denial: null, pointerPick: true,
  };
}

function hasLiveRankedRecord(ranked) {
  for (let i = 0; i < ranked.length; i++) if (ranked[i].score > 0) return true;
  return false;
}

/**
 * Reach fallback for a press whose aim cone is empty: every physically eligible body scored with no
 * aim ray at all (so the cone cannot refuse it), then ordered the way a newcomer expects. A body
 * the Line can actually throw (not a station-class mass) comes first, then the nearest surface, then
 * the lowest id. Pure geometry, no clock and no rng, so the pick replays exactly. Returns null when
 * nothing in reach scores, leaving the cone's own refusal reasons in place.
 */
function rankNearestInReach(host, player, eligible, denialById, intent, maxLength, state, hostileOf) {
  if (!eligible.length) return null;
  const field = createAimField(player, { active: false, scale: 1, heading: intent.dir },
    host._reachFieldScratch || (host._reachFieldScratch = {}));
  field.rayDir = null;
  field.heading = null;
  field.shipForward = null;
  const scratch = host._reachRankScratch || (host._reachRankScratch = createMasslineRankScratch());
  const records = rankMasslineIntent(player, eligible, {
    maxRange: maxLength,
    aimField: field,
    scratch,
    isHostile: hostileOf,
    isObstructed: (entity) => denialById.get(entity.id) === 'blocked',
    ownershipOf: (entity) => masslineScoringOwnership(entity, player, state),
    reachAllowanceOf: (entity) => latchReachAllowance(entity, maxLength),
  });
  if (!hasLiveRankedRecord(records)) return null;
  const byId = host._byId;
  const throwable = (record) => {
    const entity = byId && byId.get(record.id);
    const mass = bodyMassT(entity);
    return entity && entity.type !== 'station' && !(mass > MASSIVE_ANCHOR_MIN_MASS) ? 0 : 1;
  };
  const surface = (record) => {
    const entity = byId && byId.get(record.id);
    return Math.max(0, finite(record.reasons.distance) - Math.max(0, finite(entity && entity.radius)));
  };
  records.sort((a, b) => ((b.score > 0) - (a.score > 0))
    || (throwable(a) - throwable(b))
    || (surface(a) - surface(b))
    || compareEntityIds(a, b));
  return records;
}

function acquisitionCursorMoved(host, state, capturedAim) {
  const prev = host._lastAcquisitionAim;
  if (!prev) return false;
  const point = capturedAim || liveTetherPointer(state);
  const active = point?.active === true;
  if (active !== prev.active) return true;
  if (!active) return false;
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;
  // A tiny pointer move can cross the midpoint between overlapping hulls.
  // The idle refresh interval applies only while the world point is still.
  return point.x !== prev.x || point.z !== prev.z
    || point.pickId !== prev.pickId || point.pickGeneration !== prev.pickGeneration;
}

function recordAcquisitionAim(host, aimPoint) {
  const active = aimPoint?.active === true;
  if (!active || !aimPoint || !Number.isFinite(aimPoint.x) || !Number.isFinite(aimPoint.z)) {
    host._lastAcquisitionAim = { active: false, x: 0, z: 0 };
    return;
  }
  host._lastAcquisitionAim = { active: true, x: aimPoint.x, z: aimPoint.z,
    pickId: aimPoint.pickId, pickGeneration: aimPoint.pickGeneration };
}

/**
 * AIM-01 helps a slightly missed throw in Swarm after clear intent has been resolved. Rank local
 * bodies with the normal cursor affinity. If that group includes throwable hostiles, let them win
 * ambiguous paints on nearby scenery. Away from that group, ordinary contextual aim still works.
 */
function swarmCursorCandidates(host, eligible, player, state, aimField) {
  const throwable = host._swarmThrowableScratch || (host._swarmThrowableScratch = []);
  throwable.length = 0;
  const run = state && state.run;
  if (!(run && run.kind === 'survival' && run.ruleset === 'swarm')) return throwable;
  const team = player && player.team;
  const affScratch = host._aimAffScratch || (host._aimAffScratch = {});
  let bestThrowable = 0;
  let bestOther = 0;
  for (let i = 0; i < eligible.length; i++) {
    const entity = eligible[i];
    const aff = aimAffinity(aimField, player, entity, affScratch);
    if (!aff.inCone) continue;
    const aim = aff.cursor;
    if (isThrowableSwarmHostile(entity, team, state)) {
      if (aim >= SWARM_AIM_FLOOR) throwable.push(entity);
      if (aim > bestThrowable) bestThrowable = aim;
    } else if (aim > bestOther) bestOther = aim;
  }
  // A deliberate paint on a room solid, pickup or anchor stands: the preference only fires when the
  // cursor is about as near a throwable hostile as it is to whatever else it covers.
  if (!(throwable.length && bestThrowable >= bestOther - SWARM_PAINT_MARGIN)) {
    throwable.length = 0;
  }
  return throwable;
}

function isThrowableSwarmHostile(entity, team, state) {
  if (!isHostileToPlayer(entity, team, state)) return false;
  if (entity && entity.data && entity.data.physicalClass === 'ammunition') return true;
  const mass = bodyMassT(entity);
  return Number.isFinite(mass) && mass > 0 && mass <= THROW_CLASS_MAX_MASS;
}

function emptyAcquisitionSnapshot(denial, intent) {
  return {
    ranked: [],
    byId: new Map(),
    context: { id: 'precision-pick', label: 'PICK', source: 'none', forceId: null },
    intent,
    aim: null,
    maxLength: 390,
    denial,
  };
}

function buildAcquisitionReceipt(host, state, now, snapshot, selectedRecord, overrideReason = null) {
  const selected = acquisitionReceiptEntry(snapshot, selectedRecord, overrideReason);
  const alternatives = [];
  for (let i = 0; i < snapshot.ranked.length && alternatives.length < 3; i++) {
    const record = snapshot.ranked[i];
    if (selectedRecord && record.id === selectedRecord.id) continue;
    alternatives.push(acquisitionReceiptEntry(snapshot, record, null));
  }
  return {
    schemaVersion: 1,
    id: `massline-acquisition:${++host._acquisitionReceiptSeq}`,
    publishedTick: Math.max(0, Math.trunc(finite(state && state.tick))),
    publishedAt: now,
    validUntil: now + ACQUISITION_VALID_S,
    selected,
    alternatives,
    aim: snapshot.aim,
    intent: {
      turn: snapshot.intent.turn,
      moveX: snapshot.intent.moveX,
      moveZ: snapshot.intent.moveZ,
      source: selectedRecord && selectedRecord.reasons && selectedRecord.reasons.context
        ? selectedRecord.reasons.context.source : snapshot.context.source,
      hostileContext: selected ? selected.hostileContext : false,
    },
    reason: selected ? selected.reason : 'no-target',
  };
}

function emptyAcquisitionReceipt(host, state, now, reason, aim = null) {
  return {
    schemaVersion: 1,
    id: `massline-acquisition:${++host._acquisitionReceiptSeq}`,
    publishedTick: Math.max(0, Math.trunc(finite(state && state.tick))),
    publishedAt: now,
    validUntil: now + ACQUISITION_VALID_S,
    selected: null,
    alternatives: [],
    aim,
    intent: null,
    reason,
  };
}

function acquisitionReceiptEntry(snapshot, record, overrideReason) {
  if (!record) return null;
  const target = snapshot.byId.get(record.id);
  const contextReason = record.reasons && record.reasons.context;
  const statusReason = overrideReason || reasonForScoringRecord(record);
  const nextReady = snapshot.ranked.find((candidate) => candidate.id !== record.id && candidate.score > 0);
  const gap = record.score > 0 ? record.score - finite(nextReady && nextReady.score) : 0;
  const pickContext = contextReason || snapshot.context;
  const exact = (snapshot.context.forceId != null && snapshot.context.forceId === record.id)
    || !!(contextReason && (contextReason.explicit
      || (contextReason.source === 'cursor-paint' && contextReason.axes && contextReason.axes.aim >= 0.8)));
  const seedPreview = target && target.type === 'massSeed' ? massSeedLatchPreview(target) : null;
  const entry = {
    targetId: record.id,
    ...(snapshot.pointerPick ? { pointerPick: true } : null),
    // The receipt is consumed after publication; if the id recycled in between, this token is
    // the proof the picked body is still the one the preview named.
    occupantGeneration: occupantGenerationOf(target),
    targetType: target && target.type || 'unknown',
    targetLabel: masslineTargetLabel(target),
    context: pickContext.id,
    // The cursor owns this pick and it is a hostile: downstream assist weighting reads this.
    hostileContext: !!(contextReason && contextReason.source === 'cursor-paint' && contextReason.hostile),
    intentLabel: pickContext.label,
    confidence: clamp01((exact ? 0.62 : 0.42) + record.score * 0.32 + Math.max(0, gap) * 0.7),
    score: record.score,
    rating: record.rating,
    status: statusReason ? statusForReason(statusReason) : 'ready',
    reason: statusReason,
    // Ranking records live in the host's scratch pool and are rewritten by the next refresh, so a
    // published entry takes its own copy (the receipt also crosses the worker boundary serialized).
    reasons: copyMasslineReasons(record),
  };
  // Eligible seeds already passed isAttachable. The flag is the same one the latch gate reads.
  if (seedPreview) {
    entry.isMassSeedTetherEligible = seedPreview.isMassSeedTetherEligible;
    entry.seedStateWord = seedPreview.word;
  }
  return entry;
}

/** Each end of a bridle feels m_partner / (m + m_p). The two fractions sum to 1. */
export function bridleEndpointShares(sourceMass, targetMass) {
  const source = Math.max(0.1, finite(sourceMass, 1));
  const target = Math.max(0.1, finite(targetMass, 1));
  const sum = source + target;
  return { source: target / sum, target: source / sum };
}

function reasonForScoringRecord(record) {
  if (!record || record.score > 0) return null;
  if (record.rating === 'protected') return 'protected';
  if (record.rating === 'blocked') return 'blocked';
  const gate = record.reasons && record.reasons.gate;
  if (record.rating === 'immovable') return gate || 'immovable';
  // 'degenerate distance' means the body is co-located with the ship to within 1e-6, so the pure
  // scorer cannot compute a bearing and declines to rank it. That is a numerical limit, not a
  // gameplay one — a body you are physically overlapping is the least ambiguous grab there is, and
  // validateAcquisitionTarget (the physical eligibility authority) accepts it. Report READY and let
  // the latch's own revalidation be the judge, rather than inventing an 'invalid-target' denial the
  // player cannot act on.
  if (gate === 'degenerate distance') return null;
  return 'out-of-range';
}

function statusForReason(reason) {
  if (reason === 'protected') return 'protected';
  if (reason === 'blocked') return 'blocked';
  if (reason === 'out-of-range') return 'out-of-range';
  if (reason === 'cooldown') return 'cooldown';
  if (reason === 'immovable' || /^line tier \d+ required$/.test(reason || '')) return 'immovable';
  return 'invalid';
}

/**
 * SFQ-B021 — an ineligible class denies with its specific reason, not a generic invalid, so the
 * advertised receipt (and the HUD pill that quotes it) tells the player which class refused them.
 * The class checks mirror isAttachable's gates in the same order; the function is only read after
 * isAttachable has already said no.
 */
export function acquisitionDenialReason(entity, playerId) {
  if (!entity || entity.id === playerId || !entity.alive) return 'target-lost';
  if (entity.physicsBody === false) return 'scripted-body';
  const siteRole = entity.data?.role;
  if (siteRole === 'world_site_component' || siteRole === 'world_site_collision') return 'site-machinery';
  if (entity.data?.masslineTetherable === false || entity.flags?.masslineTetherable === false) return 'not-tetherable';
  // The mirror of isAttachable's gates includes its explicit-flag branch (AL-HF-07): a body the
  // publish-eligibility path admits — the L torpedo — must never be quoted as not-tetherable.
  const explicitlyTetherable = entity.data?.masslineTetherable === true
    || entity.flags?.masslineTetherable === true;
  if (!explicitlyTetherable && TRANSIENT_NON_TETHERABLE_TYPES.has(entity.type)) return 'not-tetherable';
  // A solid the main thread never draws (a Foundry hall wall or machine) is machinery to the pilot, not cargo.
  if (!entityIsPresented(entity)) return 'site-machinery';
  return 'target-lost';
}

/** A crowded aim needs a wider decisive lead before the sight jumps between neighbours. */
function denseAimInstantMargin(ranked) {
  let inAim = 0;
  if (Array.isArray(ranked)) {
    for (let i = 0; i < ranked.length; i++) if (ranked[i] && ranked[i].score > 0) inAim++;
  }
  return inAim >= INPUT_WINDOWS.denseCount ? INPUT_WINDOWS.instantMarginDense : INPUT_WINDOWS.instantMargin;
}

// A named request (a bridle pair, the rover drill, the pilot's Shift-Tab object) is never refused or swapped
// by a loose rock sitting on the line; the ranked pick lets a centred rock stand in for the aim.
function acquisitionModeFor(state, target, admissionSource) {
  if (admissionSource) return 'named';
  if (!target || !state || !state.player || state.player.targetKind !== 'object') return 'ranked';
  const selected = lockedBody(state);
  return selected && selected.id === target.id ? 'named' : 'ranked';
}

// Give a crossing hostile a fraction of a second to clear cover or enter
// range. The actual attachment still requires a clear, in-range segment.
function canBufferCast(player, target, def, state, reason) {
  if ((reason !== 'blocked' && reason !== 'out-of-range') || !target?.pos
      || (target.type !== 'ship' && target.type !== 'drone')
      || !isHostileToPlayer(target, player.team, state)) return false;
  if (reason === 'blocked') return true;
  const dx = player.pos.x - target.pos.x, dz = player.pos.z - target.pos.z;
  const closing = dx * (finite(target.vel?.x) - finite(player.vel?.x))
    + dz * (finite(target.vel?.z) - finite(player.vel?.z));
  const range = Math.hypot(dx, dz);
  const reach = effectiveTetherMaxLength(def, player, state);
  return closing > 0 && range <= reach + latchReachAllowance(target, reach)
    + Math.min(40, CAST_WINDOW_S * closing / range);
}

function validateAcquisitionTarget(host, player, target, def, state, obstacles = null, admissionSource = null,
  mode = 'ranked', maxLength = effectiveTetherMaxLength(def, player, state)) {
  if (!isAttachable(target, player && player.id, state)) {
    return acquisitionDenialReason(target, player && player.id);
  }
  if (!withinLatchReach(player.pos, ledgerAwarePos(target, state), target, maxLength)) return 'out-of-range';
  if (behindShutGate(state, target)) return 'blocked';
  // Twin Bridle's second press is admitted on the remote A→candidate pair, the same segment the
  // pair validator and the bridle's own create call use. The controller ship is never an endpoint.
  const endpoints = admissionSource
    ? bridleAcquisitionEndpoints(admissionSource, target)
    : acquisitionAttachmentEndpoints(player, target);
  if (!endpoints) return 'blocked';
  if (masslineObstructed(host, state, admissionSource || player, target, endpoints, obstacles, mode)) return 'blocked';
  return null;
}

function invalidateAcquisitionReceipt(state, reason) {
  const receipt = state && state.masslineAcquisition;
  if (!receipt || !receipt.selected) return;
  state.masslineAcquisition = {
    ...receipt,
    selected: {
      ...receipt.selected,
      status: statusForReason(reason),
      reason,
    },
    reason,
  };
}

/** Endpoint geometry for an ordinary player↔target line, resolved exactly the way the latch's
 * `attachments.create` call resolves it: both ends through contextualAttachmentWorlds, with the
 * acquired surface point as the fallback anchor for the target. */
function acquisitionAttachmentEndpoints(player, target) {
  const acquiredTargetWorld = target && target.pos ? surfacePointToward(target, player && player.pos) : null;
  return contextualAttachmentWorlds(player, target, acquiredTargetWorld);
}

/** Endpoint geometry for the Twin Bridle's SECOND press (A already selected): the remote A→candidate
 * pair the bridle will actually span, exactly as validateTwinBridlePair and the bridle's
 * `attachments.create` call resolve it. The controller ship is never an endpoint, so endpoint A's
 * own body must not be forced onto a clear controller→candidate line. */
function bridleAcquisitionEndpoints(source, target) {
  if (!source || !source.pos || !target || !target.pos) return null;
  return contextualRemoteAttachmentWorlds(source, target);
}

/**
 * Obstruction admission. An injected `helpers.isMasslineObstructed` still wins (it receives the
 * full request, including the physical endpoints, so an external owner can answer with the same
 * geometry the latch will use); with no override the production rock provider answers. Either
 * way a thrown check fails closed.
 */
function masslineObstructed(host, state, player, target, endpoints = null, obstacles = null, mode = 'ranked') {
  const report = { blocker: null, rock: null };
  const request = {
    state,
    player,
    target,
    sourceWorld: endpoints && endpoints.sourceWorld ? endpoints.sourceWorld : null,
    targetWorld: endpoints && endpoints.targetWorld ? endpoints.targetWorld : null,
    obstacles: Array.isArray(obstacles) ? obstacles : null,
    report,
    rocks: 'note',
  };
  const check = host && host.helpers && host.helpers.isMasslineObstructed;
  if (typeof check === 'function') {
    try {
      return check(request) === true;
    } catch (_) {
      return true;
    }
  }
  try {
    // The rope never refuses for loose matter in the way. Only a station hull refuses; a rock
    // sitting dead centre on the line stands in for the aimed target in the ranked set (the sight
    // shows it before the press), and a named target (rover drill, Twin Bridle pair) is never
    // swapped or refused by a rock.
    if (isAsteroidMasslineObstructed(request) === true) return true;
    if (mode !== 'ranked') return false;
    const rock = report.rock;
    return !!(rock && rock.centred && rock.rock && rock.rock.id !== target.id && isAttachable(rock.rock, player && player.id, state));
  } catch (_) {
    return true;
  }
}

/**
 * One obstacle batch for the reachable attachment segments. Untetherable bodies can still
 * obstruct those segments. The ranking pass handles denials separately. Injected obstruction
 * providers retain the original obstacle batch. The returned scratch is for synchronous use.
 */
function collectAcquisitionObstacles(host, state, player, candidates, maxLength, admissionSource = null) {
  const useReachableBounds = typeof host.helpers?.isMasslineObstructed !== 'function';
  const scratch = host._obstructionScratch || (host._obstructionScratch = []);
  const bounds = host._obstructionBounds || (host._obstructionBounds = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 });
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  let any = false;
  for (let i = 0; i < candidates.length; i++) {
    const entity = candidates[i];
    if (!entity || !entity.pos) continue;
    if (useReachableBounds && (!isAttachable(entity, player.id, state)
      || !withinLatchReach(player.pos, ledgerAwarePos(entity, state), entity, maxLength))) continue;
    const worlds = admissionSource
      ? bridleAcquisitionEndpoints(admissionSource, entity)
      : acquisitionAttachmentEndpoints(player, entity);
    if (!worlds) continue;
    const ax = worlds.sourceWorld && worlds.sourceWorld.x;
    const az = worlds.sourceWorld && worlds.sourceWorld.z;
    const bx = worlds.targetWorld && worlds.targetWorld.x;
    const bz = worlds.targetWorld && worlds.targetWorld.z;
    if (!Number.isFinite(ax) || !Number.isFinite(az) || !Number.isFinite(bx) || !Number.isFinite(bz)) continue;
    if (ax < minX) minX = ax;
    if (bx < minX) minX = bx;
    if (ax > maxX) maxX = ax;
    if (bx > maxX) maxX = bx;
    if (az < minZ) minZ = az;
    if (bz < minZ) minZ = bz;
    if (az > maxZ) maxZ = az;
    if (bz > maxZ) maxZ = bz;
    any = true;
  }
  if (!any) {
    scratch.length = 0;
    return scratch;
  }
  bounds.minX = minX;
  bounds.minZ = minZ;
  bounds.maxX = maxX;
  bounds.maxZ = maxZ;
  return collectMasslineObstructionRocks(state, bounds, scratch);
}

// A GUN SOLUTION IS NOT A CURSOR. The latch ranking forbids weapon-aim coupling BY CONTRACT —
// cursor proximity is opt-in player intent, never reticle state — and the aim axis carries enough
// weight to decide the pick on its own.
//
// The pointer (state.input.aimWorld) is always the physical cursor now: the guns' lead point is
// combat/aimPoint.js's, never written into it, so there is no synthesised aim to exclude here.
// The dedicated device sample cannot inherit a lead point, stick magnetism, or a virtual nose aim.
function liveTetherPointer(state) {
  const input = state?.input;
  if (!input) return null;
  if ('tetherPointer' in input) return input.tetherPointer;
  if (!acquisitionCursorActive(state) || (input.autoFire && input.autoAim?.targetId != null)) return null;
  return input.aimWorld && { ...input.aimWorld, active: true,
    screenX: input.aimFromStick ? null : input.pointerScreen?.x,
    screenY: input.aimFromStick ? null : input.pointerScreen?.y };
}

function acquisitionCursorActive(state) {
  const input = state && state.input;
  if (!input) return false;
  // Live input stamps this every tick for pointer, gamepad, and touch aim. An explicit false (or a
  // malformed value) is authoritative; only legacy/direct fixtures without the property fall back
  // to the older pointer bit.
  if (Object.prototype.hasOwnProperty.call(input, 'aimIntentActive')) {
    return input.aimIntentActive === true;
  }
  const pointer = input.pointerScreen;
  return pointer && pointer.active === true;
}

function masslineRouteTargetId(state) {
  const nav = state && state.nav;
  const waypoint = nav && nav.waypoint;
  if (waypoint) {
    if (waypoint.stable) {
      // The stamped bind is the authority for which entity the armed course meant: a durable
      // bind follows the re-materialized body, and a closed stamp means the slot's occupant is
      // not the course target — returning the bare id would inject (and prioritize) an
      // unrelated body into acquisition.
      const entity = resolveEntitySelection(state, waypoint.stable);
      if (entity && entity.alive) return entity.id;
    } else if (waypoint.targetEntityId != null) {
      return waypoint.targetEntityId;
    }
  }
  const autopilot = nav && nav.autopilot;
  if (autopilot) {
    if (autopilot.stable) {
      const entity = resolveEntitySelection(state, autopilot.stable);
      return entity && entity.alive ? entity.id : null;
    }
    return autopilot.targetEntityId != null ? autopilot.targetEntityId : null;
  }
  return null;
}

function latchedLoadRemaining(entity) {
  const data = entity && entity.data;
  if (!data) return null;
  const pool = data.salvagePool;
  if (pool && typeof pool === 'object') {
    let total = 0;
    let any = false;
    for (const qty of Object.values(pool)) {
      any = true;
      const whole = Math.floor(Number(qty) || 0);
      if (whole > 0) total += whole;
    }
    if (any) return total;
  }
  if (Number.isFinite(data.amount)) return Math.max(0, Math.floor(data.amount));
  return null;
}

function selectedLoadSelectable(entity) {
  if (!entity || entity.alive === false) return false;
  if (entity.data?.role === 'world_site_payload' && entity.data.worldSiteTargetable === true) {
    const left = latchedLoadRemaining(entity);
    return left == null || left > 0;
  }
  if ((entity.type === 'payload' || entity.type === 'pickup') && entity.data?.stableLoadId) {
    const left = latchedLoadRemaining(entity);
    return left == null || left > 0;
  }
  return false;
}

function masslineSelectedPayloadTargetId(state) {
  const selectedId = state && state.player && state.player.targetId;
  const selected = selectedId != null && state.entities?.get ? state.entities.get(selectedId) : null;
  // A released World Site payload is explicitly exposed through the scanner target cycle. Honor
  // that deliberate player selection ahead of an inactive/stale navigation receipt so Tab + Space
  // is a complete public delivery interaction. A partial unload keeps the same stable load
  // selectable; an emptied load is not a target (NXI-017).
  if (selectedLoadSelectable(selected)) return selectedId;
  return null;
}

function appendExactCandidate(candidates, entity) {
  if (!entity || candidates.some((candidate) => candidate && candidate.id === entity.id)) return;
  candidates.push(entity);
}

/**
 * One ID set per candidate gather in buildAcquisitionSnapshot (pointer branch and main
 * branch). The set is owner-local scratch on the host, cleared when the gather begins and
 * released when its appends finish, so no gathered id is retained between gathers. It is
 * seeded lazily from the already-assembled base array on the first non-null supplement —
 * a gather with no additions never walks the base — and seeding only records ids: any
 * duplicates already in the base array stay exactly as they were. Set membership matches
 * === for every id except NaN (numeric and string ids stay distinct, -0/+0 stay equal),
 * which appendExactCandidateOnce handles explicitly.
 */
function beginExactCandidateGather(host) {
  const ids = host._candidateIdSet || (host._candidateIdSet = new Set());
  ids.clear();
  return { ids, seeded: false };
}

function appendExactCandidateOnce(candidates, entity, gather) {
  if (!entity) return;
  const id = entity.id;
  // NaN never satisfies ===, so the old full scan appended every NaN-id supplement and no
  // NaN id ever blocked another body. Set.has would match NaN (SameValueZero), so NaN
  // bypasses the set entirely: always appended, never recorded as blocking.
  if (id !== id) {
    candidates.push(entity);
    return;
  }
  if (!gather.seeded) {
    gather.seeded = true;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (candidate && candidate.id === candidate.id) gather.ids.add(candidate.id);
    }
  }
  if (gather.ids.has(id)) return;
  gather.ids.add(id);
  candidates.push(entity);
}

function releaseExactCandidateGather(gather) {
  gather.ids.clear();
  gather.seeded = false;
}

function masslineTargetLabel(target) {
  const data = target && target.data;
  const label = data && (data.displayName || data.name || data.label);
  if (typeof label === 'string' && label.trim()) return label.trim();
  const type = target && target.type || 'target';
  return type === 'asteroid' ? 'Anchor' : type.charAt(0).toUpperCase() + type.slice(1);
}

function combatKernel(host) {
  const actions = host.registry && host.registry.get && host.registry.get('actions');
  if (actions && actions.kernel) return actions.kernel;
  const combat = host.registry && host.registry.get && host.registry.get('combat');
  return combat && combat.kernel ? combat.kernel : null;
}

function attachmentDef(kernel, id) {
  return kernel && kernel.catalog && kernel.catalog.attachments && kernel.catalog.attachments.get(id) || null;
}

function attachmentTelemetry(helpers, attachment, state) {
  const physics = helpers && helpers.combatPhysics;
  if (!physics || typeof physics.getAttachmentTelemetry !== 'function') return null;
  try {
    return physics.getAttachmentTelemetry({
      attachmentId: attachment.id,
      physicsHandle: attachment.physicsHandle,
      tick: state && state.tick,
    });
  } catch (_) {
    return null;
  }
}

function normalizePhase(value) {
  if (value === 'capture' || value === 'loaded' || value === 'overload') return value;
  return 'slack';
}

// Presentation load (rung 04): 0..1 "how worked is the line" for HUD/VFX ordinary glow.
// load = clamp(max(strain * LOAD_STRAIN_GAIN, LOAD_BASE_BY_PHASE[phase]), 0, 1)
// Guarantees: inactive/slack ≈ 0 (no floor, strain ~0), capture ≥ 0.35 the moment the line goes
// taut, loaded ≥ 0.55 even at low strain, overload ≥ 0.9. Never mutates strain.
export function whipStoredEnergy(stretch, k = ELASTIC_WHIP_SPRING_K) {
  const s = Number.isFinite(stretch) && stretch > 0 ? stretch : 0;
  const stiffness = Number.isFinite(k) && k > 0 ? k : ELASTIC_WHIP_SPRING_K;
  return 0.5 * stiffness * s * s;
}

export function whipGlowFromStoredEnergy(
  energy,
  restLength,
  k = ELASTIC_WHIP_SPRING_K,
  readableStretchRatio = ELASTIC_WHIP_GLOW_STRETCH_RATIO,
) {
  const stiffness = Number.isFinite(k) && k > 0 ? k : ELASTIC_WHIP_SPRING_K;
  const stretch = energy > 0 && stiffness > 0 ? Math.sqrt((2 * energy) / stiffness) : 0;
  return whipStrainGlow(stretch, restLength, readableStretchRatio);
}

export function whipStrainGlow(stretch, restLength, readableStretchRatio = ELASTIC_WHIP_GLOW_STRETCH_RATIO) {
  const s = Number.isFinite(stretch) && stretch > 0 ? stretch : 0;
  const rest = Number.isFinite(restLength) && restLength > 0 ? restLength : 0;
  const ratio = Number.isFinite(readableStretchRatio) && readableStretchRatio > 0
    ? readableStretchRatio
    : ELASTIC_WHIP_GLOW_STRETCH_RATIO;
  if (!(rest > 0)) return 0;
  return clamp(s / (rest * ratio), 0, 1);
}

export function computeTetherLoad(phase, strain) {
  const base = LOAD_BASE_BY_PHASE[normalizePhase(phase)] || 0;
  const s = Number.isFinite(strain) && strain > 0 ? strain : 0;
  return clamp(Math.max(s * LOAD_STRAIN_GAIN, base), 0, 1);
}

// SFQ-B026 — display smoothing ONLY. Fast attack (a climb toward the envelope is readable inside
// the authority's 15-tick warning lease), slower release (the bar does not chatter, and slack
// decays to an exact 0). The physical inputs this was computed from are never smoothed.
export function stepTensionEstimate(prev, raw, dt) {
  const from = Number.isFinite(prev) && prev > 0 ? prev : 0;
  const target = Number.isFinite(raw) && raw > 0 ? raw : 0;
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
  if (!(step > 0)) return from;
  const tau = target > from ? ESTIMATE_ATTACK_TAU_S : ESTIMATE_RELEASE_TAU_S;
  const next = from + (target - from) * (1 - Math.exp(-step / tau));
  return next < 1e-4 ? 0 : next;
}

// The line's one load envelope, read from its owner: updateTelemetryAndBreak publishes
// attachment.loadRatio (measured tension and stored reaction load against the rating the break is
// decided by — fitted spool, trophy head and Line Class included). The display never recomputes it.
export function constraintLoadRatio(attachment) {
  const ratio = attachment && attachment.loadRatio;
  return Number.isFinite(ratio) && ratio > 0 ? Math.min(2, ratio) : 0;
}

// CADENCE release rating reads the current pair, before cut authority clears its mirror.
// Technique is tangency and earned relative speed; the physical break rating remains telemetry.
// No claim about hitting a victim is made here: the throw forecast owns that separate question.
//
// sourceId — WHY IT IS HERE, do not drop it. A release rating is a judgement of the PLAYER'S
// technique; the tethered body is the cue's target, but the player is its source. The presentation
// pipeline reads that: presentationOrchestrator._emitCue falls back to payload.sourceId, and
// cueSchema.inferRelevance returns 0.88 for "the player is the source". Without it the cue has no
// identity at all and falls through to the DISTANCE table (0.72/0.52/0.28/0.08), which lands under
// presentationAdapters.PLAYER_LANE_RELEVANCE_FLOOR (0.8) — so the HUD toast AND the accessibility
// caption for every clean release were silently dropped at every distance. That is the bug
// scripts/check-massline-release-feedback.mjs caught: the "no double-toast" assertion was counting
// ZERO. Grammar rule 2: if the player cannot see it, it does not exist.
// SLINGSHOT APEX (the "you nailed that" read): a deliberate cut let go at the crest of the swing.
// The gate is deliberately strict — a clean-class release AND current omega still within reach of
// the best the swing ever produced, on a swing that was real to begin with. A break, a target
// loss, or a casual release never qualifies: emitters mark deliberate releases only.
const APEX_RELEASE_MIN_SCORE = 0.65;        // 'clean' or better technique
const APEX_RELEASE_MIN_OMEGA = 0.45;        // rad/s — the swing itself has to be a swing
const APEX_RELEASE_OMEGA_RATIO = 0.88;      // release inside 12% of the observed crest

export function rateRelease(state, targetId, opts) {
  const telemetry = state && state.player && state.player.masslineTelemetry;
  const tether = state && state.player && state.player.tether;
  const owner = state && state.entities && state.entities.get && state.entities.get(state.playerId);
  const payload = state && state.entities && state.entities.get && state.entities.get(targetId);
  // Receipt facts are captured before the line mirror is cleared. An attachment's generation
  // wins over an ID lookup, which might already name a replacement body.
  const targetGeneration = opts && Object.hasOwn(opts, 'targetGeneration')
    ? opts.targetGeneration : occupantGenerationOf(payload);
  const receiptTarget = payload && targetGeneration != null
    && occupantGenerationOf(payload) === targetGeneration ? payload : null;
  const restLength = releaseRestLength(state);
  const pair = opts?.pair ?? readCadencePair(owner, payload, restLength);
  // A drop (the cut decides: slack, nothing thrown) earns no swing or apex. The deliberate
  // release receipt still stands for deliveries.
  const slackDrop = opts?.deliberate === true && opts?.slackDrop === true;
  const rating = slackDrop
    ? { slackDrop: true, releaseScore: 0, classification: 'messy', technique: 'slack', speedReadiness: 0 }
    : rateCadenceTechnique(pair, { phase: tether && tether.phase });
  const apexOmega = finite(telemetry && telemetry.maxAngularSpeedSinceLatch);
  const omegaNow = Math.abs(finite(pair.omega));
  const playerSpeed = Math.hypot(finite(owner && owner.vel && owner.vel.x), finite(owner && owner.vel && owner.vel.z));
  // FB-006 — a release out of a ride grades the ride: how much of the anchor's speed the pilot
  // kept at the cut. The ride mirror is still live here (the emitters rate before clearing it).
  const ride = tether && tether.ride && tether.ride.active === true ? tether.ride : null;
  const rideGrade = ride
    ? {
      anchorSpeed: finite(ride.anchorSpeed),
      speedGained: finite(ride.speedGained),
      keptFraction: finite(ride.anchorSpeed) > 0.5
        ? clamp01(playerSpeed / finite(ride.anchorSpeed))
        : 0,
    }
    : null;
  return {
    targetId, sourceId: state && state.playerId != null ? state.playerId : null,
    targetGeneration,
    targetX: Number.isFinite(receiptTarget?.pos?.x) ? receiptTarget.pos.x : null,
    targetZ: Number.isFinite(receiptTarget?.pos?.z) ? receiptTarget.pos.z : null,
    tonnageU: receiptTarget ? bodyMassT(receiptTarget) : null,
    load: tether?.targetId === targetId && Number.isFinite(tether.load) ? tether.load : null,
    receiptStrain: tether?.targetId === targetId && Number.isFinite(tether.strain) ? tether.strain : null,
    breakReason: opts?.breakReason ?? null,
    // CV-THROW-1: deliberate marks a player release — the grade verdict teaches only
    // intentional cuts; breaks and target loss emit the rating for evidence, not coaching.
    deliberate: !!(opts && opts.deliberate === true),
    ...rating, scoringVersion: 'cadence.v1', observedTick: state && state.tick,
    radialSpeed: pair.radialSpeed, tangentialSpeed: pair.tangentialSpeed,
    angularSpeed: pair.omega, distance: pair.distance, restLength,
    strain: finite(tether && tether.strain, finite(telemetry && telemetry.strain)),
    playerSpeed,
    maxStrainSinceLatch: finite(telemetry && telemetry.maxStrainSinceLatch),
    maxTangentialSpeedSinceLatch: finite(telemetry && telemetry.maxTangentialSpeedSinceLatch),
    maxAngularSpeedSinceLatch: apexOmega,
    // FB-006 — the ride's kept-speed receipt, present only when the release ended a ride.
    ride: rideGrade,
    // True only on a deliberate cut released at the crest of a real swing. Breaks and target
    // loss emit this rating too; they are never an apex.
    releasedAtApex: !!(opts && opts.deliberate === true)
      && pair.valid === true
      && rating.releaseScore >= APEX_RELEASE_MIN_SCORE
      && apexOmega >= APEX_RELEASE_MIN_OMEGA
      && omegaNow >= apexOmega * APEX_RELEASE_OMEGA_RATIO,
  };
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function createPhaseMirror() {
  return { slackS: CAPTURE_SLACK_S, captureT: 0, captureActive: false, wasTaut: false };
}

function aimWorldFor(player, state, range) {
  const aim = state.input?.aimWorld;
  if (Number.isFinite(aim?.x) && Number.isFinite(aim?.z)) return { x: aim.x, z: aim.z };
  const angle = Number.isFinite(state.input?.aimAngle) ? state.input.aimAngle : (player.rot || 0);
  return {
    x: player.pos.x + Math.cos(angle) * range,
    z: player.pos.z + Math.sin(angle) * range,
  };
}

// Massline is a physical command, not a catalog verb. New world-object types do not need a
// separate eligibility-list edit before a player can deliberately attach to them.
/** VERB-12 — a wreck made in this swarm round can be roped before the shop. */
export function survivalRoundWreckLatchLegal(entity, state) {
  if (!entity || entity.alive === false || entity.type !== 'wreck' || !entity.pos) return false;
  const data = entity.data || {};
  if (data.runCohort !== 'survival') return false;
  const run = state && state.run;
  if (run && (run.phase === 'shop' || run.phase === 'inactive')) return false;
  const wave = data.runWave;
  const current = run && (run.wave != null ? run.wave : run.waveIndex);
  if (wave != null && current != null && Number(wave) !== Number(current)) return false;
  return Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z);
}

export function isAttachable(entity, playerId, state) {
  // A wreck stuck to a haul has no body for the Rope to hold.
  if (entity && entity._haul === 'aboard') return false;
  if (!entity || !entity.pos || entity.id === playerId) return false;
  if (!Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return false;
  // The Line never takes a body the main thread cannot draw: a mesh-less solid (a Foundry hall wall or
  // machine, a setpiece collider) has no presented mirror, so a rope to it grabs nothing the pilot can
  // see (cloud playtest 2026-12-07: F roped hall obstacle 215). The mirror's own predicate decides.
  // The industrial-disaster bodies their own packet ships are drawn too: entityIsPresented knows both routes.
  if (!entityIsPresented(entity)) return false;
  if (survivalRoundWreckLatchLegal(entity, state)) return true;
  if (!entity.alive) return false;
  if (entity.data?.masslineTetherable === false || entity.flags?.masslineTetherable === false) return false;
  const explicitlyTetherable = entity.data?.masslineTetherable === true
    || entity.flags?.masslineTetherable === true;
  if (!explicitlyTetherable && TRANSIENT_NON_TETHERABLE_TYPES.has(entity.type)) return false;
  // NXI-022 — the offer follows the physics. An entity whose pose is authored `physicsBody: false`
  // has no body in the SG-02 index, so the line has nothing to pull on: scripted machine proxies,
  // fauna and closed-form route actors move by their owner's script and are never advertised as
  // throwable cargo. Site machinery keeps that exclusion even when solid — its kinematic body
  // (material 'station', mass 1e9) is terrain whose cycle the site runtime owns, never tow load.
  // Loose payloads released beside it carry dynamic bodies and stay offered (NXB-006).
  if (entity.physicsBody === false) return false;
  const siteRole = entity.data?.role;
  if (siteRole === 'world_site_component' || siteRole === 'world_site_collision') return false;
  // A Mass Seed is ineligible before frame lock (travelling/locking/collapsing): it publishes
  // its own eligibility so a premature latch can never attach to a still-moving deployable.
  if (entity.type === 'massSeed') return isMassSeedTetherEligible(entity);
  return true;
}

/**
 * Runtime ownership resolution for T03 rankMasslineTargets (T04).
 * - own: player-owned deployables / wingman-tagged craft
 * - station: station-class entities (gated protected)
 * - hostile: existing isHostileToPlayer resolution
 * - ally: friendly-team ships/drones (eligible but damped by the scorer)
 * - neutral: everything else (asteroids, wrecks, passive traffic, …)
 */
function resolveMasslineOwnership(entity, player, state) {
  if (!entity) return 'neutral';
  if (entity.type === 'station') return 'station';
  // PQ-011: the player's own Mass Seed is the ONE own-deployable that must stay latch-eligible —
  // anchoring to your seed is the feature's point. It scores as neutral (no own-protection gate,
  // no ally damping); the phase gate in isAttachable still keeps it ineligible before lock.
  if (entity.type === 'massSeed') return 'neutral';

  const playerId = player && player.id;
  const ownerId = entity.ownerId ?? entity.data?.ownerId ?? entity.data?.owner ?? null;
  if (playerId != null && ownerId != null && ownerId === playerId) return 'own';
  if (entity.data?.isWingman === true) return 'own';
  if (entity.data?.echoOfPlayer === true) return 'own';

  if (isHostileToPlayer(entity, player && player.team, state)) return 'hostile';

  if ((entity.type === 'ship' || entity.type === 'drone')
      && player
      && entity.team === player.team
      && entity.id !== playerId) {
    return 'ally';
  }

  return 'neutral';
}

/**
 * Ownership as the SCORER may use it — a ranking signal only, never an eligibility gate.
 *
 * masslineTargetScoring gates 'own' and 'station' to rating 'protected' ("you cannot throw what you
 * are"). That gate is a real part of the pure scorer's contract and stays intact there, but it is
 * not the rule this game runs on: commit 4d00867e made Massline attachment purely physical ("a
 * physical command, not a catalog verb"), and the shipped behaviour is that you CAN deliberately
 * haul your own wingman, anchor to your own deployable, or swing off a station — anchoring to a big
 * immovable body is core play, not an error. Feeding those two values through would silently delete
 * that affordance the moment the scorer went live.
 *
 * So: eligibility stays where it belongs (isAttachable + range + obstruction, resolved by
 * validateAcquisitionTarget), and the scorer sees only the ranking half — an ally is still damped
 * below a comparable hostile, a hostile still gets its bonus.
 */
function masslineScoringOwnership(entity, player, state) {
  const ownership = resolveMasslineOwnership(entity, player, state);
  return ownership === 'own' || ownership === 'station' ? 'neutral' : ownership;
}

const COMMAND_ACQUIRE_PAD = 512;
const ATTACHABLE_INDEX_BUCKETS = Object.freeze([
  'shipLike', 'stations', 'wrecks', 'asteroids', 'payloads', 'pickups', 'mines', 'charges', 'bombs',
  'damageables',
]);

// The flight grid includes sensor payloads and pickups. Before publication
// gather into our own scratch as named picks and dormant rocks are appended.
function acquireCandidates(state, center, radius, scratch) {
  if (hasStepSpatialQuery(state)) return queryNearbyEntities(state, center, radius, scratch);
  if (!entityIndexReady(state)) {
    return queryTypes(state, ACQUIRE_TYPES, scratch, Array.isArray(state.entityList) ? 'list' : 'map');
  }
  scratch.length = 0;
  for (const lane of ATTACHABLE_INDEX_BUCKETS) {
    const list = state.entityIndex[lane];
    if (list) for (const entity of list) scratch.push(entity);
  }
  return scratch;
}

function compareEntityIds(a, b) {
  if (Number.isFinite(a.id) && Number.isFinite(b.id)) return a.id - b.id;
  if (Number.isFinite(a.id)) return -1;
  if (Number.isFinite(b.id)) return 1;
  const aId = String(a.id);
  const bId = String(b.id);
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

function isAuthorizedFocusTarget(state, player, target) {
  if (!isAttachable(target, player?.id)) return false;
  if (target.type !== 'ship' && target.type !== 'drone') return false;
  const training = target.data?.onboardingTraining === true
    && target.data?.trainingFocusEligible === true;
  return training || isHostileToPlayer(target, player?.team, state);
}

/** Presentation/play scale: Flyby Focus and future assists widen latch without changing physics. */
export function latchGraceScale(state) {
  const focus = state && state.player && state.player.flybyFocus;
  if (focus && focus.active) return Math.max(1, Number(focus.latchScale) || 2.4);
  return 1;
}

export function cursorAimScore(entity, aim, player, ux, uz, rayLength, state = null) {
  const radius = Math.max(0, finite(entity && entity.radius));
  const dxAim = aim.x - entity.pos.x;
  const dzAim = aim.z - entity.pos.z;
  const aimDistance = Math.hypot(dxAim, dzAim);
  const surfaceMiss = Math.max(0, aimDistance - radius);
  const scale = latchGraceScale(state);
  const cursorGrace = Math.min(CURSOR_LATCH_GRACE_MAX * scale, (CURSOR_LATCH_GRACE + radius * 0.85) * scale);
  if (surfaceMiss <= cursorGrace) {
    return {
      score: surfaceMiss * 2 + Math.max(0, Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z) - radius) * 0.015,
      targetWorld: surfacePointToward(entity, aim),
    };
  }

  const dx = entity.pos.x - player.pos.x;
  const dz = entity.pos.z - player.pos.z;
  const along = dx * ux + dz * uz;
  if (along < -radius || along > rayLength + radius) return { score: Infinity, targetWorld: null };
  const perp = Math.abs(dx * uz - dz * ux);
  const rayGrace = Math.min(AIM_RAY_GRACE_MAX * scale, (AIM_RAY_GRACE + radius * 0.7) * scale);
  if (Math.max(0, perp - radius) > rayGrace) return { score: Infinity, targetWorld: null };
  const closest = {
    x: player.pos.x + ux * clamp(along, 0, rayLength),
    z: player.pos.z + uz * clamp(along, 0, rayLength),
  };
  return {
    score: 1000 + Math.max(0, perp - radius) * 12 + along * 0.04,
    targetWorld: surfacePointToward(entity, closest),
  };
}

function surfacePointToward(entity, worldPoint) {
  const radius = Math.max(0, finite(entity && entity.radius));
  if (!(radius > 0) || !worldPoint) return { x: entity.pos.x, y: 0, z: entity.pos.z };
  const dx = finite(worldPoint.x, entity.pos.x) - entity.pos.x;
  const dz = finite(worldPoint.z, entity.pos.z) - entity.pos.z;
  const d = Math.hypot(dx, dz);
  if (!(d > 1e-6)) return { x: entity.pos.x, y: 0, z: entity.pos.z };
  const contactRadius = radius * 0.72;
  return {
    x: entity.pos.x + dx / d * contactRadius,
    y: 0,
    z: entity.pos.z + dz / d * contactRadius,
  };
}

function distance2d(a, b) {
  if (!a || !b) return Number.NaN;
  return Math.hypot(finite(a.x) - finite(b.x), finite(a.z) - finite(b.z));
}

function drillApproachGeometry(def, attachment, player, asteroid, state = null) {
  const playerCenter = finitePoint(player && player.pos);
  const asteroidCenter = finitePoint(asteroid && asteroid.pos);
  const sourceAnchorLocal = finitePoint(attachment && attachment.sourceAnchorLocal);
  const targetAnchorLocal = finitePoint(attachment && attachment.targetAnchorLocal);
  if (!playerCenter || !asteroidCenter || !sourceAnchorLocal || !targetAnchorLocal
      || !Number.isFinite(player && player.rot) || !Number.isFinite(asteroid && asteroid.rot)) return null;
  const dx = playerCenter.x - asteroidCenter.x;
  const dz = playerCenter.z - asteroidCenter.z;
  const currentCenterDistance = Math.hypot(dx, dz);
  if (!(currentCenterDistance > 1e-6)) return null;
  const desiredCenterDistance = positive(asteroid && asteroid.radius, 0)
    + positive(player && player.radius, 0)
    + DRILL_APPROACH_CLEARANCE_WU;
  const desiredPlayerCenter = {
    x: asteroidCenter.x + dx / currentCenterDistance * desiredCenterDistance,
    z: asteroidCenter.z + dz / currentCenterDistance * desiredCenterDistance,
  };
  const sourceWorld = entityLocalPointToWorld(player, sourceAnchorLocal);
  const targetWorld = entityLocalPointToWorld(asteroid, targetAnchorLocal);
  if (!finitePoint(sourceWorld) || !finitePoint(targetWorld)) return null;
  const desiredSourceWorld = {
    x: sourceWorld.x + desiredPlayerCenter.x - playerCenter.x,
    z: sourceWorld.z + desiredPlayerCenter.z - playerCenter.z,
  };
  const desiredEndpointDistance = distance2d(desiredSourceWorld, targetWorld);
  const currentEndpointDistance = distance2d(sourceWorld, targetWorld);
  if (!Number.isFinite(desiredEndpointDistance) || !Number.isFinite(currentEndpointDistance)) return null;
  const minLength = positive(def && def.minLength, 0);
  // PT-FIX-C item 2 — the drill approach desires lengths the policy would admit: the pilot's
  // own reach, never more (and the attachment's tetherPolicy clamp agrees downstream).
  const maxLength = attachment.tetherPolicy?.maxLength ?? effectiveTetherMaxLength(def, player, state) ?? Infinity;
  if (maxLength < minLength) return null;
  return {
    desiredCenterDistance,
    desiredPlayerCenter,
    desiredRestLength: clamp(desiredEndpointDistance, minLength, maxLength),
    // The parked gap is shorter than the Line can be: it will hang slack at its minimum.
    restClamped: desiredEndpointDistance < minLength,
    currentCenterDistance,
    currentEndpointDistance,
  };
}

function finitePoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.z)
    ? { x: point.x, z: point.z }
    : null;
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function segmentsProperlyCross(a, b, c, d) {
  const o1 = orient2d(a, b, c);
  const o2 = orient2d(a, b, d);
  const o3 = orient2d(c, d, a);
  const o4 = orient2d(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function segmentIntersection(a, b, c, d) {
  const den = (a.x - b.x) * (c.z - d.z) - (a.z - b.z) * (c.x - d.x);
  if (!(Math.abs(den) > 1e-12)) return null;
  const t = ((a.x - c.x) * (c.z - d.z) - (a.z - c.z) * (c.x - d.x)) / den;
  const u = ((a.x - c.x) * (a.z - b.z) - (a.z - c.z) * (a.x - b.x)) / den;
  if (!(t > 0) || !(t < 1) || !(u > 0) || !(u < 1)) return null;
  return { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z), t };
}

function twoBodyReducedMass(a, b) {
  const am = bodyMassT(a);
  const bm = bodyMassT(b);
  return am > 0 && bm > 0 ? (am * bm) / (am + bm) : 0;
}

function sweepKickVector(player, mass, contact) {
  if (!player || !player.pos || !mass || !mass.pos) return null;
  const dx = finite(mass.pos.x) - finite(player.pos.x);
  const dz = finite(mass.pos.z) - finite(player.pos.z);
  const len = Math.hypot(dx, dz);
  if (!(len > 1e-6)) return null;
  const nx = -dz / len;
  const nz = dx / len;
  const t = Number.isFinite(contact && contact.t)
    ? Math.max(0, Math.min(1, contact.t))
    : parameterOnSegment(player.pos, mass.pos, contact);
  const lvx = finite(player.vel && player.vel.x) * (1 - t) + finite(mass.vel && mass.vel.x) * t;
  const lvz = finite(player.vel && player.vel.z) * (1 - t) + finite(mass.vel && mass.vel.z) * t;
  const signed = lvx * nx + lvz * nz;
  const speed = Math.abs(signed);
  if (!(speed > 1e-6)) return null;
  const sign = signed >= 0 ? 1 : -1;
  return { nx: nx * sign, nz: nz * sign, speed, reducedMass: twoBodyReducedMass(player, mass), t };
}

function parameterOnSegment(a, b, p) {
  if (!p) return 0.5;
  const dx = finite(b.x) - finite(a.x);
  const dz = finite(b.z) - finite(a.z);
  const lenSq = dx * dx + dz * dz;
  if (!(lenSq > 1e-12)) return 0.5;
  return Math.max(0, Math.min(1, ((finite(p.x) - finite(a.x)) * dx + (finite(p.z) - finite(a.z)) * dz) / lenSq));
}

export function impartMonofilamentMomentum(bus, state, body, player, mass, contact, kickIds) {
  if (!body || body.alive === false || !body.pos) return;
  if (body.id === player.id || body.id === mass.id) return;
  if (kickIds && kickIds.has(body.id)) return;
  const kick = sweepKickVector(player, mass, contact);
  if (!kick) return;
  const bodyM = bodyMassT(body);
  const bladeM = kick.reducedMass;
  if (!(bodyM > 0) || !(bladeM > 0)) return;
  const mu = (bladeM * bodyM) / (bladeM + bodyM);
  const impulseMag = mu * kick.speed * MONOFILAMENT_SWEEP_COUPLING;
  if (!(impulseMag > 0)) return;
  const jx = kick.nx * impulseMag;
  const jz = kick.nz * impulseMag;
  queuePhysicsImpulse(body, { x: jx, y: 0, z: jz });
  const cx = finite(contact && contact.x, finite(body.pos.x));
  const cz = finite(contact && contact.z, finite(body.pos.z));
  // P12: the torque lever and the hitstun side read the same contact vector
  // (body centre -> contact) — derive it once for this application.
  const contactGeometry = hitContactGeometry(body, { dirX: kick.nx, dirZ: kick.nz }, { pos: { x: cx, z: cz } }, body.id);
  queuePhysicsTorqueImpulse(body, { x: 0, y: contactGeometry.rx * jz - contactGeometry.rz * jx, z: 0 });
  if (kickIds) kickIds.add(body.id);
  if (body.type !== 'ship' && body.type !== 'drone') return;
  if (body.id === state.playerId) return;
  publishHitstunImpulse(bus, {
    source: 'monofilament_sweep',
    victimId: body.id,
    attackerId: player.id,
    attackerMass: bladeM,
    victimMass: bodyM,
    deltaV: kick.speed,
    dirX: kick.nx,
    dirZ: kick.nz,
    hitSide: contactGeometry.hitSide,
    provenance: Object.freeze({
      schemaVersion: 1,
      kind: 'massline',
      source: 'monofilament_sweep',
      tag: 'monofilament_sweep_cut',
      victimId: body.id,
    }),
    tick: state.tick,
  });
}

// The cut is paid by the blade's own line, through its owner (the attachment service).
function loadMonofilamentBlade(attachments, blade) {
  return typeof attachments.addStoredLoad === 'function'
    ? attachments.addStoredLoad(blade, MONOFILAMENT_CUT_LOAD)
    : 0;
}

function cutterEnemyId(entity) {
  const data = entity && entity.data || {};
  return data.enemyTypeId || data.lootTableId || data.typeId || null;
}

function ensureCutterSweepHead(entity) {
  if (!entity) return;
  const data = entity.data || (entity.data = {});
  const derived = data.derived && typeof data.derived === 'object' ? data.derived : (data.derived = {});
  derived.masslineHeadId = MONOFILAMENT_HEAD_ID;
}

function isBridleTumbleHull(entity) {
  return !!(entity && entity.alive !== false && (entity.type === 'ship' || entity.type === 'drone'));
}

function hostileSweepCutter(entity, state, playerTeam) {
  if (!entity || entity.alive === false) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  if (!isHostileToPlayer(entity, playerTeam, state)) return false;
  const plan = specialistPlanByEnemyId(cutterEnemyId(entity));
  if (plan && plan.verb === 'cut_line') return true;
  const headId = entity.data && entity.data.derived && entity.data.derived.masslineHeadId;
  return headId === MONOFILAMENT_HEAD_ID;
}

function playerOwnedMassline(attachment, playerId) {
  if (!attachment || playerId == null) return false;
  return attachment.ownerId === playerId
    || attachment.targetId === playerId
    || (attachment.controllerId != null && String(attachment.controllerId) === String(playerId));
}

// One O(A) materialization of the hostile sweep: taut (or slack) cutter blades in
// `blades`, player-relevant lines in `lines` — both in byId order so the nested
// cross keeps the original first-match ordering. `lines` mixes severed-this-tick
// rows (justCut) with still-active rows exactly as the old inline loops saw them.
function collectHostileSweepRows(byId, entities, playerId, playerTeam, state, tick, blades, lines) {
  blades.length = 0;
  lines.length = 0;
  const canGet = entities && typeof entities.get === 'function';
  for (const id in byId) {
    if (!Object.prototype.hasOwnProperty.call(byId, id)) continue;
    const a = byId[id];
    if (!a) continue;
    if (a.state === 'active') {
      if (canGet) {
        const owner = entities.get(a.ownerId);
        if (owner && owner.alive !== false && owner.id !== playerId
            && hostileSweepCutter(owner, state, playerTeam)) {
          const mass = entities.get(a.targetId);
          let taut = false;
          if (mass && mass.pos && owner.pos) {
            const span = Math.hypot(mass.pos.x - owner.pos.x, mass.pos.z - owner.pos.z);
            const rest = Number.isFinite(a.restLength) && a.restLength > 0 ? a.restLength : span;
            taut = span >= rest * NPC_LINE_CUT_TAUT_RATIO;
          }
          blades.push({ blade: a, owner, mass: taut ? mass : null, taut });
        }
        if (playerOwnedMassline(a, playerId)) {
          const source = entities.get(a.ownerId);
          const target = entities.get(a.targetId);
          lines.push({
            attachment: a,
            source: source && source.pos ? source : null,
            target: target && target.pos ? target : null,
            justCut: false,
          });
        }
      }
    } else if (a.state === 'broken'
        && a.breakReason === 'monofilament_sweep'
        && a.brokenTick === tick
        && playerOwnedMassline(a, playerId)) {
      lines.push({ attachment: a, source: null, target: null, justCut: true });
    }
  }
}

// Published once per tick by _cutPlayerLinesWithHostileSweep so the threat observer
// reads the sweep the cutter already computed instead of re-walking the map.
const hostileSweepReads = new WeakMap();

function publishHostileSweepRead(state, read, commit) {
  if (!state) return;
  let slot = hostileSweepReads.get(state);
  if (!slot) {
    slot = {
      tick: null, cutterId: null, bladeId: null, playerLineId: null, taut: false,
      commit: {
        active: false, cutterId: null, bladeId: null, playerLineId: null,
        etaS: Infinity, severity: 0, x: 0, z: 0,
      },
    };
    hostileSweepReads.set(state, slot);
  }
  slot.tick = Number.isFinite(state.tick) ? state.tick : null;
  slot.cutterId = read.cutterId;
  slot.bladeId = read.bladeId;
  slot.playerLineId = read.playerLineId;
  slot.taut = read.taut;
  const slotCommit = slot.commit;
  if (commit && commit.active) {
    slotCommit.active = true;
    slotCommit.cutterId = commit.cutterId;
    slotCommit.bladeId = commit.bladeId;
    slotCommit.playerLineId = commit.playerLineId;
    slotCommit.etaS = commit.etaS;
    slotCommit.severity = commit.severity;
    slotCommit.x = commit.x;
    slotCommit.z = commit.z;
  } else {
    slotCommit.active = false;
  }
}

// Read-only: a taut hostile sweep is crossing (or just severed) a player Massline.
// Writes into `out` when provided so the threat observer allocates nothing per tick.
export function readTautHostileSweepCrossing(state, player, out) {
  const result = out || {
    cutterId: null,
    bladeId: null,
    playerLineId: null,
    taut: false,
  };
  result.cutterId = null;
  result.bladeId = null;
  result.playerLineId = null;
  result.taut = false;
  if (!player || !state) return null;
  const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!byId || typeof byId !== 'object') return null;
  const tick = Number.isFinite(state.tick) ? state.tick : null;
  const published = hostileSweepReads.get(state);
  // tick null means this state's clock is unreadable — the slot's freshness cannot be trusted,
  // so fall through to the direct compute instead of accepting a possibly-stale published read.
  if (published && tick !== null && published.tick === tick) {
    if (!published.taut) return null;
    result.cutterId = published.cutterId;
    result.bladeId = published.bladeId;
    result.playerLineId = published.playerLineId;
    result.taut = true;
    return result;
  }
  // No published read this tick (the cutter path did not run) — compute directly.
  const playerId = state.playerId;
  const playerTeam = player.team;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  const blades = [];
  const lines = [];
  collectHostileSweepRows(byId, entities, playerId, playerTeam, state, tick, blades, lines);
  for (const row of blades) {
    if (!row.taut) continue;
    for (const line of lines) {
      const other = line.attachment;
      if (other.id === row.blade.id) continue;
      const crossing = line.justCut
        || (line.source && line.target
          && segmentsProperlyCross(row.owner.pos, row.mass.pos, line.source.pos, line.target.pos));
      if (!crossing) continue;
      result.cutterId = row.owner.id;
      result.bladeId = row.blade.id;
      result.playerLineId = other.id;
      result.taut = true;
      return result;
    }
  }
  return null;
}

// Ericson-style closest points between segment (a→b) and segment (c→d), 2D on the XZ plane.
// Writes {s, t, ax, az, cx, cz} into out — s/t parametrize each segment, a*/c* the closest
// points — or returns null when both segments are degenerate.
function closestSegmentPoints(a, b, c, d, out) {
  const d1x = b.x - a.x;
  const d1z = b.z - a.z;
  const d2x = d.x - c.x;
  const d2z = d.z - c.z;
  const rx = a.x - c.x;
  const rz = a.z - c.z;
  const A = d1x * d1x + d1z * d1z;
  const E = d2x * d2x + d2z * d2z;
  const F = d2x * rx + d2z * rz;
  const C = d1x * rx + d1z * rz;
  let s;
  let t;
  if (A <= 1e-9 && E <= 1e-9) return null;
  if (A <= 1e-9) {
    s = 0;
    t = clamp(F / E, 0, 1);
  } else if (E <= 1e-9) {
    t = 0;
    s = clamp(-C / A, 0, 1);
  } else {
    const B = d1x * d2x + d1z * d2z;
    const denom = A * E - B * B;
    s = denom > 1e-9 ? clamp((B * F - C * E) / denom, 0, 1) : 0;
    t = (B * s + F) / E;
    if (t < 0) {
      t = 0;
      s = clamp(-C / A, 0, 1);
    } else if (t > 1) {
      t = 1;
      s = clamp((B - C) / A, 0, 1);
    }
  }
  out.s = s;
  out.t = t;
  out.ax = a.x + d1x * s;
  out.az = a.z + d1z * s;
  out.cx = c.x + d2x * t;
  out.cz = c.z + d2z * t;
  return out;
}

const sweepCommitScratch = { s: 0, t: 0, ax: 0, az: 0, cx: 0, cz: 0 };

// SF-023: the commit read. For each taut hostile blade vs each live player line, find the
// closest approach point and the speed at which the gap is closing (the blade point's velocity
// relative to the line point's velocity, projected along the gap). When the blade can reach the
// rope inside SWEEP_COMMIT_WINDOW_S the bite is committed — publish the closest point on the
// player line as the bite location. The at-contact crossing read keeps ownership of the sever
// tick; this is only the approach warning, so crossing or already-severed lines are excluded.
function computeSweepCommit(blades, lines, out) {
  out.active = false;
  out.cutterId = null;
  out.bladeId = null;
  out.playerLineId = null;
  out.etaS = Infinity;
  out.severity = 0;
  const p = sweepCommitScratch;
  for (const row of blades) {
    if (!row.taut || !row.mass || !row.owner || !row.owner.pos || !row.mass.pos) continue;
    for (const line of lines) {
      const other = line.attachment;
      if (!other || other.id === row.blade.id || line.justCut) continue;
      if (!line.source || !line.target || !line.source.pos || !line.target.pos) continue;
      if (segmentsProperlyCross(row.owner.pos, row.mass.pos, line.source.pos, line.target.pos)) {
        continue;
      }
      const hit = closestSegmentPoints(
        row.owner.pos, row.mass.pos, line.source.pos, line.target.pos, p);
      if (!hit) continue;
      const gx = p.cx - p.ax;
      const gz = p.cz - p.az;
      const dist = Math.hypot(gx, gz);
      if (!(dist > 1e-6) || dist > SWEEP_COMMIT_MAX_DISTANCE_WU) continue;
      const bladeVx = finite(row.owner.vel && row.owner.vel.x)
        + (finite(row.mass.vel && row.mass.vel.x) - finite(row.owner.vel && row.owner.vel.x)) * p.s;
      const bladeVz = finite(row.owner.vel && row.owner.vel.z)
        + (finite(row.mass.vel && row.mass.vel.z) - finite(row.owner.vel && row.owner.vel.z)) * p.s;
      const lineVx = finite(line.source.vel && line.source.vel.x)
        + (finite(line.target.vel && line.target.vel.x)
          - finite(line.source.vel && line.source.vel.x)) * p.t;
      const lineVz = finite(line.source.vel && line.source.vel.z)
        + (finite(line.target.vel && line.target.vel.z)
          - finite(line.source.vel && line.source.vel.z)) * p.t;
      const closing = (gx * (bladeVx - lineVx) + gz * (bladeVz - lineVz)) / dist;
      if (closing < SWEEP_COMMIT_MIN_CLOSING_WU_S) continue;
      const etaS = dist / closing;
      if (!(etaS <= SWEEP_COMMIT_WINDOW_S) || etaS >= out.etaS) continue;
      out.active = true;
      out.cutterId = row.owner.id;
      out.bladeId = row.blade.id;
      out.playerLineId = other.id;
      out.etaS = etaS;
      out.severity = clamp(1 - etaS / SWEEP_COMMIT_WINDOW_S, 0, 1);
      out.x = p.cx;
      out.z = p.cz;
    }
  }
  return out.active ? out : null;
}

// Read-only: a taut hostile blade is committed to biting a player Massline inside the commit
// window — the pre-contact half of readTautHostileSweepCrossing, carrying the bite point.
export function readHostileSweepCommit(state, player, out) {
  const result = out || {
    active: false, cutterId: null, bladeId: null, playerLineId: null,
    etaS: Infinity, severity: 0, x: 0, z: 0,
  };
  result.active = false;
  result.cutterId = null;
  result.bladeId = null;
  result.playerLineId = null;
  result.etaS = Infinity;
  result.severity = 0;
  if (!player || !state) return null;
  const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!byId || typeof byId !== 'object') return null;
  const tick = Number.isFinite(state.tick) ? state.tick : null;
  const published = hostileSweepReads.get(state);
  if (published && tick !== null && published.tick === tick) {
    const commit = published.commit;
    if (!commit || commit.active !== true) return null;
    result.active = true;
    result.cutterId = commit.cutterId;
    result.bladeId = commit.bladeId;
    result.playerLineId = commit.playerLineId;
    result.etaS = commit.etaS;
    result.severity = commit.severity;
    result.x = commit.x;
    result.z = commit.z;
    return result;
  }
  const playerId = state.playerId;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  const blades = [];
  const lines = [];
  collectHostileSweepRows(byId, entities, playerId, player.team, state, tick, blades, lines);
  if (!computeSweepCommit(blades, lines, result)) return null;
  return result;
}

function orient2d(a, b, p) {
  return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
}

// Closest point on segment (a→b) to p, 2D XZ. Returns {x, z, t}; a degenerate span returns a.
function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 <= 1e-9) return { x: ax, z: az, t: 0 };
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  return { x: ax + dx * t, z: az + dz * t, t };
}

function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}
