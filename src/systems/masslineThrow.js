// Massline throw system (Wave M2 §3.3/§4.1, design/revamp/MASSLINE_PHYSICS_IDENTITY.md).
//
// The intent model in one sentence: F frees YOU, RMB throws THEM (input.js owns the RMB
// arbitration; we read actions.throwArm). Reeling is the physically-honest spin-up (conservation
// of angular momentum through the Rapier constraint); this system supplies the release
// precision the player's hardware can't. A taut release at the tangent sends the hull where the
// player's swing actually sent it: the solver's prediction names the meeting before the cut,
// never steers the hull into one after it. Missing is allowed, and missing is readable — the
// release validation receipt reports the divergence honestly. The player's own exit gains no
// free speed — selfSlingBonusDv stays zero. The line is not given a break timer, a heat limit,
// a snap load, or a stamina bar.
//
// Runs AFTER tetherGameplay/masslineTelemetry/masslineImpacts in UPDATE_ORDER so it reads settled
// tether state. NOT in the sf-sim curated harness; every behavioral path is additionally gated on
// massline2Flag('throw') so headless contract checks see a no-op. Writes ONLY its own
// state.massline2.throw subtree (outside the sim-snapshot whitelist and the save schema) and cuts
// the attachment through the same service tetherGameplay uses. The cut itself adds no free speed.
import { massline2Flag } from '../data/featureFlags.js';
import { MASSIVE_ANCHOR_MIN_MASS } from '../combat/masslineTargetScoring.js';
import { pilotHas } from '../data/pilotTree.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { captureEntitySelection, resolveEntitySelection } from '../ui/sim/stableSelection.js';
import { sampleThrowSolution, tetherPairKinematics } from '../combat/tetherFireControl.js';
import { fieldsRelevantAlongCorridor, sampleFieldAcceleration } from '../core/fields/fieldKernel.js';
import { occupantGenerationOf } from '../core/entity.js';
import { fieldBodyProfile, fieldEntityIsPrimed, fieldVelocityTermApplies } from './fields.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { forecastCadenceWindow } from '../combat/masslineReleaseGeometry.js';
import { readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { WHIP_IMPACT_SOLID, whipContactRadius } from './masslineImpacts.js';
import { resolveThrowWhoosh } from '../audio/masslineInstrument.js';
import { clearSwingTraceReleasePaint, paintSwingTraceRelease } from '../render/masslineSwingTrace.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { lockedBody } from '../combat/aimPoint.js';
import { solveLeadAngle } from '../combat/leadAngle.js';
import { trainingWheelsOn } from '../onboarding/trainingWheels.js';

// --- Dials (design doc §12) -----------------------------------------------------------------
const SNAP_WINDOW_MS = 90;          // forward-only queue ceiling; 5 fixed ticks at 60 Hz
// THROW-01 input buffer: a tap this long BEFORE the release window opens is held and fires when it opens
// (action-game buffering) instead of releasing early. Under the opening's training wheels it covers the
// whole wait from latch to window.
const SNAP_BUFFER_MS = 350;
// SF-2b (#5): the queue outlives the window it accepted the press for by this many ticks. The
// forecast that queues a press models a coasting swing; under thrust (W+D spin) the real window
// arrives up to one tick after the forecast, and a deadline at exactly the forecast tick cut the
// accepted press one tick early — off solution, a near miss the player had been promised.
const SNAP_DEADLINE_SLACK_TICKS = 1;
const CURSOR_AIM_GRACE = 48;        // wu of surface miss that still soft-snaps the throw aim
// CX-010 gap 2 — the two release-help windows by difficulty. Standard keeps the shipped numbers;
// Easy (the game's Casual profile) widens them; Hard and above stay Standard. One table so the
// pair cannot drift apart in a later tuning pass. The 2026-12-03 bot panel measured 7.7 % on
// Swarm at both Easy and Standard (1 hit in 13 qualified releases), so Easy pays the wider pair.
// R13-3: pressPromiseS is how far ahead of the next release window a press is held as a promise
// instead of throwing at once along the current tangent. Easy holds it up to 1.2 s; the rest keep
// THROW-01's 350 ms buffer.
export const THROW_ASSIST_BY_DIFFICULTY = Object.freeze({
  casual: Object.freeze({ snapWindowMs: 140, aimTargetGraceWu: 72, pressPromiseS: 1.2 }),
  standard: Object.freeze({ snapWindowMs: SNAP_WINDOW_MS, aimTargetGraceWu: CURSOR_AIM_GRACE, pressPromiseS: SNAP_BUFFER_MS / 1000 }),
  veteran: Object.freeze({ snapWindowMs: SNAP_WINDOW_MS, aimTargetGraceWu: CURSOR_AIM_GRACE, pressPromiseS: SNAP_BUFFER_MS / 1000 }),
  ironman: Object.freeze({ snapWindowMs: SNAP_WINDOW_MS, aimTargetGraceWu: CURSOR_AIM_GRACE, pressPromiseS: SNAP_BUFFER_MS / 1000 }),
});
const DEFAULT_THROW_ASSIST = THROW_ASSIST_BY_DIFFICULTY.standard;
// A plan reading calls the entry tier "Easy"; the save and Settings call it "Casual".
// R13-3: inside Swarm the stake is the difficulty the player picked at the door — Exhibition is
// Easy, every other stake is Standard. Outside Swarm the Settings difficulty still rules.
export function throwAssistFor(state) {
  const stake = state && state.run && state.run.telemetry && state.run.telemetry.swarmStake;
  if (stake) {
    return stake === 'exhibition' ? THROW_ASSIST_BY_DIFFICULTY.casual : THROW_ASSIST_BY_DIFFICULTY.standard;
  }
  const raw = state && state.settings && state.settings.gameplay
    && state.settings.gameplay.difficulty;
  const id = raw === 'easy' ? 'casual' : raw;
  return (id && THROW_ASSIST_BY_DIFFICULTY[id]) || DEFAULT_THROW_ASSIST;
}
// R45-MAW-AIM: director rule 3 — a release aimed within this many degrees of the Iron Maw's open
// jaw bends into it. Easy (Exhibition inside Swarm) gets 20, the rest 14.
export const MAW_BEND_DEG_BY_DIFFICULTY = Object.freeze({ casual: 20, standard: 14, veteran: 14, ironman: 14 });
export function mawBendDegFor(state) {
  return throwAssistFor(state) === THROW_ASSIST_BY_DIFFICULTY.casual
    ? MAW_BEND_DEG_BY_DIFFICULTY.casual : MAW_BEND_DEG_BY_DIFFICULTY.standard;
}
// The jaw only pulls a throw when the mouth is this close to the player.
const MAW_BEND_RANGE_WU = 700;
const MAW_MOUTH_SOURCE = 'maw-mouth';
const SLING_RELEASE_SPEED_FRACTION = 0; // compatibility export: no free release energy
const SLING_MIN_EXIT_SPEED = 25;    // "genuinely moving" bar (mirrors SNAP_CATCH_MIN_SPEED)
// Letting go of a held Line throws the body: it leaves with its swing velocity PLUS this launch,
// along the bearing to the aim point (owner 2026-12-07: hold the Line to tow, release to throw).
const LINE_LAUNCH_DV = 140;
const THROW_MIN_PAYLOAD_SPEED = 25; // don't auto-cut a parked payload — no throw below this
const AIM_QUERY_RADIUS = 220;       // cursor-aim entity search radius around aimWorld
const FLICK_AIM_RANGE = 240;
// RELEASE-TRUTH C4 — corridor-relevance horizon. Must equal the contact horizon the release
// solve actually claims (solveCadenceRelease's own 6 s default): a field intersecting that
// corridor anywhere can bend the claimed contact, so the preview must not call it irrelevant.
const THROW_FIELD_CORRIDOR_HORIZON_S = 6;

// THROW-02 — after a fast crossing, this hold keeps the sound from retriggering
// and lets a late tap cut immediately along the current tangent.
const RELEASE_WINDOW_MIN_S = 0.20;
// Keep that hold while the swing rides the edge of the release band.
const RELEASE_WINDOW_EXIT_MARGIN_WU = 12;

const AIMABLE_TYPES = new Set(['ship', 'drone', 'asteroid', 'station', 'wreck', 'payload']);
const THROW_ARM_COMBAT_ARCHETYPES = new Set([
  'pirate', 'raider', 'marauder', 'corsair', 'outlaw', 'brawler', 'sniper', 'swarmer',
  'hunter', 'mercenary', 'miniboss_capital',
]);

/** Hostile hulls, fractured chunks and tow payloads use the throw control. */
export function isThrowArmPayload(state) {
  const tether = state?.player?.tether;
  if (!tether?.active || tether.targetId == null) return false;
  const target = state.entities?.get(tether.targetId);
  if (!target || target.alive === false) return false;
  if (target.type === 'ship' || target.type === 'drone') {
    const player = state.entities?.get(state.playerId);
    if (player && isHostileToPlayer(target, player.team, state)) return true;
    // A passive combat hull still carries throwable mass. Civilian and rescue
    // hulls keep their weld and tow controls.
    const data = target.data || {};
    const ai = data.ai;
    const archetype = String((ai && (ai.archetype || ai.doctrine || ai.role))
      || data.role || data.scenarioRole || '').toLowerCase();
    return THROW_ARM_COMBAT_ARCHETYPES.has(archetype);
  }
  // Throwability is physical: any rock or wreck light enough to swing is ammunition. Only a body
  // at the anchor floor (a pivot you swing AROUND, not a thing you throw) stays on the rope.
  return target.type === 'payload' || isThrowableRock(target);
}

/** A rock or wreck light enough to throw: physical mass only, no per-content flag. */
export function isThrowableRock(entity) {
  if (!entity || (entity.type !== 'asteroid' && entity.type !== 'wreck')) return false;
  const mass = Number(entity.mass);
  return Number.isFinite(mass) && mass > 0 && mass < MASSIVE_ANCHOR_MIN_MASS;
}

// INF-016 — turning-target confidence. The intercept solver extrapolates the aim target
// ballistically, so a target changing course invalidates the release read without invalidating
// the geometry: reachability (can the payload get there) stays on the straight-line solver,
// while interception (is this the timed frame) degrades. Heading history is entity kinematics
// plus fixed ticks only — deterministic, no steering: the throw is never aimed for the player.
export const TURN_TRACK_WINDOW_TICKS = 15;
export const TURN_DEGRADE_RAD = 0.12;
export const TURN_MIN_SPEED = 15;
export function assessTargetTurn(track, targetId, vel, tick) {
  const t = Math.max(0, Math.trunc(Number(tick) || 0));
  if (targetId == null || !vel || !Number.isFinite(vel.x) || !Number.isFinite(vel.z)) {
    return { track: null, degraded: false, turnRate: 0 };
  }
  const speed = Math.hypot(vel.x, vel.z);
  let samples = track && track.id === targetId && Array.isArray(track.samples) ? track.samples : [];
  samples = [...samples.filter((s) => t - s.tick <= TURN_TRACK_WINDOW_TICKS), { vx: vel.x, vz: vel.z, tick: t }];
  const next = { id: targetId, samples };
  if (speed < TURN_MIN_SPEED) return { track: next, degraded: false, turnRate: 0 };
  const oldest = samples[0];
  const oldSpeed = Math.hypot(oldest.vx, oldest.vz);
  if (oldSpeed < TURN_MIN_SPEED || samples.length < 2) return { track: next, degraded: false, turnRate: 0 };
  const dot = oldest.vx * vel.x + oldest.vz * vel.z;
  const cos = Math.max(-1, Math.min(1, dot / (oldSpeed * speed)));
  const angle = Math.acos(cos);
  const windowS = Math.max(1 / 60, (t - oldest.tick) / 60);
  return { track: next, degraded: angle > TURN_DEGRADE_RAD, turnRate: angle / windowS };
}

const FALLBACK = Object.freeze({
  armed: false,
  payloadId: null,
  aimTargetId: null,
  aimSynthetic: false,
  releaseTarget: null,
  solution: null,
  selfSolution: null,
  lastThrow: null,
});

export const masslineThrow = {
  id: 'masslineThrow',
  name: 'masslineThrow',

  init(ctx) {
    this.destroy(); // Reinitialisation must not duplicate bus listeners.
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._aimScratch = [];
    this._mawAimScratch = {};
    // Pointer authority may persist for many fixed ticks. Keep both possible target shapes resident
    // so a held mouse/right-stick/touch aim mutates transient truth instead of allocating per tick.
    this._pointerEntityReleaseTarget = entityReleaseTarget(null, 'pointer');
    this._pointerPointReleaseTarget = pointReleaseTarget('point', 'pointer', 0, 0, 2);
    this._flickPointReleaseTarget = pointReleaseTarget('point', 'touch-flick', 0, 0, 2);
    this._mawMouthReleaseTarget = null;
    this._mawBoundReleaseTarget = null;
    this._windowWasOpen = false;
    this._windowOpenedAtS = null;
    this._windowAimGeneration = null;
    this._throwArmWasHeld = false;
    this._pendingSnap = null;
    this._throwPrediction = {};
    this._selfPrediction = {};
    this._throwTurnTrack = null;
    this._selfTurnTrack = null;
    this._pendingReleaseValidation = null;
    this._releaseLatchActive = false;
    this._releaseLatchPayloadId = null;
    this._releaseLatchAttachmentId = null;
    // Swing cache: telemetry wipes on the cut tick (the mirror is already inactive when it runs),
    // so the release consumers read last tick's settled swing from here.
    this._swing = null;
    this._armAuthorized = false;
    this._windowForecast = null;
    this._releaseAttemptTick = -1;
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      this._unsubs.push(this.bus.on('tether:cut', (p) => this._onManualCut(p || {})));
      // PIC-29: the swept ribbon fades in the grade this release already earned. Cleared on the
      // next latch so the following swing is neutral until it, too, is rated.
      this._unsubs.push(this.bus.on('tether:releaseRated', (p) => {
        paintSwingTraceRelease(null, p || {});
      }));
      this._unsubs.push(this.bus.on('tether:latched', () => {
        clearSwingTraceReleasePaint();
      }));
      this._unsubs.push(this.bus.on('tether:rebound', p => {
        if (!p?.socketCarried || p.ownerId !== this.state.playerId
            || this._releaseLatchAttachmentId !== p.attachmentId
            || this._releaseLatchPayloadId !== p.previousTargetId) return;
        // It is still the pilot's original pull. Keep a queued snap and its
        // chosen aim, but recompute the window for the lighter payload.
        this._releaseLatchPayloadId = p.targetId;
        this._windowForecast = null;
        this._throwPrediction = {};
        this._socketCarry = { ...p, tick: this.state.tick };
        const pending = this._pendingSnap;
        const prefix = String(p.previousTargetId) + ':';
        if (pending?.attachmentId === p.attachmentId && pending.identity?.startsWith(prefix)) {
          pending.identity = String(p.targetId) + ':' + pending.identity.slice(prefix.length);
        }
      }));
      this._unsubs.push(this.bus.on('input:worldGestureCancelled', () => this._resetCadenceThrow(this.state)));
      for (const name of ['save:loaded', 'game:new', 'game:started', 'sector:exit', 'sector:enter']) {
        this._unsubs.push(this.bus.on(name, () => this._resetCadenceThrow(this.state)));
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) { if (typeof off === 'function') off(); }
    this._unsubs = [];
  },

  _resetCadenceThrow(state) {
    if (state) writeIdle(ensureThrowSubtree(state));
    this._clearReleaseLatch();
    this._throwPrediction = {}; this._selfPrediction = {};
    this._throwTurnTrack = null; this._selfTurnTrack = null;
    this._swing = null; this._pendingSnap = null; this._windowForecast = null;
    this._pendingReleaseValidation = null; this._armAuthorized = false;
    this._releaseAttemptTick = -1; this._windowWasOpen = false;
    this._windowOpenedAtS = null;
    this._windowAimGeneration = null;
    this._mawBoundReleaseTarget = null;
    // A held input across a menu/load/latch boundary is NOT a new throw press.
    this._throwArmWasHeld = !!(state && state.input && state.input.actions && state.input.actions.throwArm);
  },

  update(dt, state) {
    const runtime = ensureThrowSubtree(state);
    this._settleReleaseValidation(state, runtime);
    const throwWindows = throwAssistFor(state);
    const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
    const tether = state.player && state.player.tether;
    if (!massline2Flag('throw') || state.mode !== 'flight' || !player || !player.alive
        || !tether || !tether.active || tether.targetId == null) {
      this._resetCadenceThrow(state);
      return;
    }
    const payload = state.entities.get(tether.targetId);
    if (!payload || payload.alive === false || !payload.pos || !payload.vel) {
      this._resetCadenceThrow(state);
      return;
    }
    const aimExclusion = combatAttachments(this)?.get?.(tether.attachmentId)?.releaseAimExclusion;
    const aimOrigin = aimExclusion ? resolveEntitySelection(state, aimExclusion) || payload : payload;
    this._syncReleaseTargetOnLatch(state, player, payload, tether, runtime, aimOrigin.id);
    const kin = tetherPairKinematics(player, payload);
    this._swing = { anchorId: payload.id, playerMass: Math.max(0.1, finite(player.mass, 1)),
      taut: String(tether.phase || 'slack') !== 'slack',
      load: String(tether.phase || 'slack') === 'slack' ? 0 : clamp01(finite(tether.load, 0)) };
    const actions = state.input?.actions;
    const flick = actions?.touchThrow;
    const carried = this._socketCarry;
    this._socketCarry = null;
    const flickPressed = !!flick && flick.attachmentId === tether.attachmentId
      && (flick.targetId === payload.id || (carried?.tick === state.tick && carried.attachmentId === tether.attachmentId
        && carried.targetId === payload.id && carried.previousTargetId === flick.targetId));
    const mouseArmed = !!actions?.throwArm;
    const armed = mouseArmed || flickPressed;
    const pressed = flickPressed || actions?.throwTap === true || (mouseArmed && !this._throwArmWasHeld);
    this._throwArmWasHeld = mouseArmed;
    if (!armed) this._armAuthorized = false;
    if (pressed) this._armAuthorized = true;
    runtime.armed = armed || !!this._pendingSnap;
    runtime.payloadId = payload.id;
    runtime.selfSolution = this._selfSolution(state, player, kin.omega);
    if (flickPressed) {
      const target = this._flickPointReleaseTarget;
      target.pos.x = payload.pos.x + flick.x * FLICK_AIM_RANGE;
      target.pos.z = payload.pos.z + flick.z * FLICK_AIM_RANGE;
      runtime.releaseTarget = target;
    }
    const touchRelease = flickPressed || this._pendingSnap?.touch === true;
    const aim = this._resolveThrowAim(state, player, payload, runtime, !touchRelease, aimOrigin);
    const assist = releaseAssistMode(state);
    // A completed flick is a discrete press. It can use the short snap window,
    // even if the pilot's held-button assist normally waits for a release arc.
    const mode = touchRelease && assist === 'arm' ? 'snap' : assist;
    const aimGeneration = occupantGenerationOf(aim?.entity);
    const identity = releasePredictionIdentity(payload.id, runtime.releaseTarget, aimGeneration);
    const pendingAction = this._pendingSnap?.lineActionReceipt;
    if (pendingAction && pendingAction.context !== this.registry?.get?.('input')?.getFlightActionContext?.()) {
      this.bus.emit('massline:releaseCancelled', { sourceId: player.id, payloadId: payload.id,
        reason: 'input_context_changed', tick: state.tick, lineActionReceipt: pendingAction });
      this._pendingSnap = null;
      this._armAuthorized = false;
      runtime.armed = armed;
      return;
    }
    // THROW-01: a queued click is a promise to throw. When the aim changes, including a
    // replacement in the same ID slot, release along the current swing rather than inherit
    // the old window. A replaced attachment or a lost aim still cancels.
    if (this._pendingSnap && this._pendingSnap.attachmentId === tether.attachmentId && aim
        && this._pendingSnap.identity !== identity) {
      this._executeThrow(state, player, payload, aim, {
        valid: false, errorRad: Math.PI, tolRad: 0, onSolution: false,
        interceptAngle: Math.atan2(payload.vel.z, payload.vel.x),
        payloadSpeed: Math.hypot(payload.vel.x, payload.vel.z), timeOfFlight: 0,
      }, 'snap-manual');
      return;
    }
    if (this._pendingSnap && (this._pendingSnap.identity !== identity
        || this._pendingSnap.attachmentId !== tether.attachmentId || !aim)) {
      const lineActionReceipt = this._pendingSnap.lineActionReceipt;
      this.bus.emit('massline:releaseCancelled', { sourceId: player.id, payloadId: payload.id,
        reason: 'release_identity_changed', tick: state.tick, ...(lineActionReceipt ? { lineActionReceipt } : {}) });
      this._pendingSnap = null;
      runtime.armed = armed;
      this._armAuthorized = false;
      runtime.solution = null; this._throwPrediction = {}; this._windowForecast = null;
      this._windowWasOpen = false;
      this._windowOpenedAtS = null;
      return; // A changed pointer/target never redirects an already queued release.
    }
    if (!aim) {
      runtime.aimTargetId = null; runtime.aimSynthetic = false; runtime.solution = null;
      this._windowForecast = null; this._windowWasOpen = false;
      this._windowOpenedAtS = null;
      // A manual throw without a selected target is still a legal cut, not a swallowed input.
      if (pressed && mode !== 'arm') this._executeThrow(state, player, payload, { entity: null }, {
        valid: false, errorRad: Math.PI, tolRad: 0, onSolution: false, interceptAngle: Math.atan2(payload.vel.z, payload.vel.x),
        payloadSpeed: Math.hypot(payload.vel.x, payload.vel.z), timeOfFlight: 0,
      }, actions?.throwLaunch === true && !flickPressed ? 'launch' : (mode === 'off' ? 'off' : 'snap-manual'));
      return;
    }
    const aimTargetId = aim.entity ? aim.entity.id : null;
    // The readable tail belongs to the aim that opened it. Point aims have no body
    // identity, so use the same coordinates and source as the forecast and queued press.
    const pointAimChanged = aimTargetId == null && this._windowForecast?.identity !== identity;
    if (runtime.aimTargetId !== aimTargetId || this._windowAimGeneration !== aimGeneration || pointAimChanged) {
      this._windowOpenedAtS = null;
    }
    runtime.aimTargetId = aimTargetId;
    this._windowAimGeneration = aimGeneration;
    runtime.aimSynthetic = !aim.entity;
    // INF-016: a turning aim target invalidates the cached pre-turn sample and degrades the
    // read. The geometry below still solves straight-line from current endpoints.
    const turn = assessTargetTurn(this._throwTurnTrack, aim.entity ? aim.entity.id : null,
      aim.entity ? aim.entity.vel : null, state.tick);
    this._throwTurnTrack = turn.track;
    if (turn.degraded) this._throwPrediction = {};
    const fieldSampler = this._buildFieldSampler(state, payload);
    const solution = sampleThrowSolution(this._throwPrediction, payload, aim.target, {
      tick: state.tick, omega: kin.omega, identity, fieldSampler,
      requireFresh: armed || pressed || !!this._pendingSnap,
    });
    solution.degraded = turn.degraded;
    solution.turnRate = turn.turnRate;
    solution.reachable = solution.valid === true;
    const raid = state.onboarding?.raid;
    // The lesson asks for a solid hit on its marked rock. A slow glide on the right
    // bearing should leave the pilot building speed instead of lighting the release cue.
    const slowRaidImpact = raid?.active === true && payload.data?.onboardingRaid === true
      && payload.id === raid.ids?.raider && aim.entity?.data?.raidRole === 'throwRock'
      && aimTargetId === raid.ids?.throwRock && solution.relativeSpeed < WHIP_IMPACT_SOLID;
    // A target can approach a parked payload and still yield a useful contact preview.
    // Arm signals readiness only once the payload itself can be released.
    const belowArmSpeed = mode === 'arm' && !(solution.payloadSpeed >= THROW_MIN_PAYLOAD_SPEED);
    if (turn.degraded || slowRaidImpact || belowArmSpeed) solution.onSolution = false;
    // The player gets a release read BEFORE committing, not only while the release is armed.
    // Forecast cost is bounded and runs at 15 Hz. The contact gate above is current-tick truth.
    const movingWinch = Math.abs(finite(tether.cadence && tether.cadence.reelVelocity)) > 2;
    if (!this._windowForecast || this._windowForecast.identity !== identity
        || this._windowForecast.coasting !== !movingWinch
        || state.tick < this._windowForecast.tick || state.tick - this._windowForecast.tick >= 4) {
      const nextWindow = movingWinch
        ? { model: 'coast', reliable: false, reason: 'coast_required', enterS: null, exitS: null, widthS: null }
        : forecastCadenceWindow(player, payload, aim.target, { restLength: tether.restLength, fieldAware: !!fieldSampler });
      this._windowForecast = { identity, tick: state.tick, coasting: !movingWinch, ...nextWindow };
    }
    const forecast = this._windowForecast;
    const ageS = Math.max(0, state.tick - forecast.tick) / 60;
    const window = { ...forecast,
      reliable: forecast.reliable && !movingWinch && !slowRaidImpact,
      reason: movingWinch ? 'coast_required' : forecast.reason,
      enterS: forecast.enterS == null ? null : Math.max(0, forecast.enterS - ageS),
      exitS: forecast.exitS == null ? null : Math.max(0, forecast.exitS - ageS) };
    if (!window.reliable || window.exitS === 0 && !solution.onSolution) window.enterS = null;
    solution.window = window;
    solution.timeToSolution = solution.onSolution ? 0 : window.enterS;
    const onNow = !!(solution.valid && solution.onSolution && !solution.decisionStale && !solution.degraded);
    // Keep the late-tap cut and sound hold, but publish only the current intercept
    // as ready. The hold cannot award an assisted release.
    const inBand = !!(solution.valid && !solution.decisionStale && !solution.degraded)
      && (!!solution.onSolution
        || finite(solution.missDistance, Infinity) <= RELEASE_WINDOW_EXIT_MARGIN_WU);
    const simNow = finite(state.simTime, state.tick / 60);
    const startWindowHold = onNow && this._windowOpenedAtS == null;
    if (startWindowHold) this._windowOpenedAtS = simNow;
    const heldWindowOpen = !slowRaidImpact && this._windowOpenedAtS != null
      && (simNow - this._windowOpenedAtS < releaseWindowHoldMinS(state) || inBand);
    if (!heldWindowOpen) this._windowOpenedAtS = null;
    solution.windowOpen = onNow;
    runtime.solution = mirrorSolution(runtime.solution, solution);
    if (onNow !== this._windowWasOpen) {
      if (startWindowHold) this.bus.emit('audio:cue', { id: 'massline.solutionLock' });
      this.bus.emit('massline:releaseWindow', { sourceId: player.id, payloadId: payload.id,
        targetId: runtime.aimTargetId, open: onNow, tick: state.tick,
        clearance: solution.clearance, relativeSpeed: solution.relativeSpeed });
    }
    this._windowWasOpen = onNow;
    // Flicking the held body is a powered launch. The stick's directional
    // release keeps the velocity earned from the swing.
    if (flickPressed && Number.isFinite(flick.strength)) {
      this._executeThrow(state, player, payload, aim, solution, 'launch', flick.strength);
      return;
    }
    if (pressed && actions?.throwLaunch === true && !flickPressed) {
      this._executeThrow(state, player, payload, aim, solution, 'launch');
      return;
    }
    if (mode === 'arm') {
      if (armed && this._armAuthorized && onNow) {
        this._executeThrow(state, player, payload, aim, solution, 'arm');
      }
      return;
    }
    if (mode === 'off') {
      if (pressed) this._executeThrow(state, player, payload, aim, solution, 'off');
      return;
    }
    if (this._pendingSnap) {
      if (onNow || state.tick >= this._pendingSnap.deadlineTick) {
        this._executeThrow(state, player, payload, aim, solution, onNow ? 'snap' : 'snap-manual');
      } else if (pressed) {
        // R13-3: a second press while the promise waits cuts the line now.
        this._executeThrow(state, player, payload, aim, solution, 'snap-manual');
      }
      return;
    }
    if (!pressed) return;
    if (heldWindowOpen) {
      this._executeThrow(state, player, payload, aim, solution, onNow ? 'snap' : 'snap-manual');
      return;
    }
    // R13-3: the difficulty row's press promise is how long an early press waits for the window:
    // Standard keeps THROW-01's 350 ms buffer, Easy waits up to 1.2 s.
    const bufferS = trainingWheelsOn(state, payload) ? Infinity : throwWindows.pressPromiseS;
    if (window.reliable && window.enterS > 0 && window.enterS <= bufferS) {
      this._pendingSnap = { identity, attachmentId: tether.attachmentId, touch: flickPressed,
        lineActionReceipt: !flickPressed ? this._readTapReceipt(state) : null,
        deadlineTick: state.tick + Math.ceil(window.enterS * 60 - 1e-6) + SNAP_DEADLINE_SLACK_TICKS };
      runtime.armed = true;
      return;
    }
    this._executeThrow(state, player, payload, aim, solution, 'snap-manual');
  },

  _readTapReceipt(state) {
    if (state.input?.actions?.throwTap !== true || state.input.actions.touchThrow) return null;
    const receipt = this.registry?.get?.('input')?.currentLineActionReceipt?.();
    return receipt?.phase === 'throw' && receipt.tick === state.tick ? receipt : null;
  },

  // Build a pure field-acceleration sampler for the release predictor, or null when no field
  // can bend THIS throw (so the predictor stays exactly ballistic — RELEASE-TRUTH C4). The
  // body profile is production's own (RELEASE-TRUTH C2): fieldBodyProfile is the same record
  // fields.js hands the kernel every tick, so earned coupling/resistance (combat multipliers
  // × authored fieldResponseMult, never target selection), boost, hitch, and kinematic status
  // reach the preview unchanged — and the kernel receives velocity through the same gate
  // production applies (ships/drones only, never a primed light). The corridor test keeps a
  // payload-excluded, zero-force, or provably disjoint field out of the solve entirely: an
  // irrelevant field must not downgrade a six-second ballistic contact to the field window.
  _buildFieldSampler(state, payload) {
    const snapshot = state.fields && Array.isArray(state.fields.snapshot) ? state.fields.snapshot : null;
    if (!snapshot || snapshot.length === 0) return null;
    const profile = fieldBodyProfile(payload, state);
    profile.primed = fieldEntityIsPrimed(this.registry, state, payload);
    // The corridor is the ballistic claim being protected: the release solve's full contact
    // horizon (solveCadenceRelease's own default), not the shorter field-integration window.
    const horizon = THROW_FIELD_CORRIDOR_HORIZON_S;
    const end = {
      x: finite(payload.pos && payload.pos.x) + finite(payload.vel && payload.vel.x) * horizon,
      z: finite(payload.pos && payload.pos.z) + finite(payload.vel && payload.vel.z) * horizon,
    };
    const relevant = fieldsRelevantAlongCorridor(snapshot, payload.pos, end, profile);
    if (relevant.length === 0) return null;
    const useVelocityTerm = fieldVelocityTermApplies(payload, profile);
    const simTime = state.simTime;
    const pS = { x: 0, z: 0 }, vS = { x: 0, z: 0 }, out = { ax: 0, az: 0 };
    return (px, pz, vx, vz) => {
      pS.x = px; pS.z = pz; vS.x = vx; vS.z = vz;
      return sampleFieldAcceleration(pS, useVelocityTerm ? vS : null, relevant, simTime, profile, out);
    };
  },

  _syncReleaseTargetOnLatch(state, player, payload, tether, runtime, excludedId = payload.id) {
    const attachmentId = tether && tether.attachmentId != null ? tether.attachmentId : null;
    const isNewLatch = !this._releaseLatchActive
      || this._releaseLatchPayloadId !== payload.id
      || (attachmentId != null && this._releaseLatchAttachmentId !== attachmentId);
    if (!isNewLatch) {
      // Continue can restore the line before onboarding restores the marked rock. Fill a
      // missing aim once that exact life is available, without changing a gesture in flight.
      if (!runtime.releaseTarget && !this._pendingSnap && !this._throwArmWasHeld) {
        const rock = markedRaiderReleaseRock(state, payload);
        if (rock) runtime.releaseTarget = seedReleaseTarget(state, player, payload, rock, excludedId);
      }
      return;
    }

    this._pendingSnap = null; this._windowForecast = null; this._armAuthorized = false; this._windowWasOpen = false;
    this._windowOpenedAtS = null;
    this._releaseLatchActive = true;
    this._releaseLatchPayloadId = payload.id;
    this._releaseLatchAttachmentId = attachmentId;
    this._mawBoundReleaseTarget = null;
    runtime.releaseTarget = seedReleaseTarget(state, player, payload, null, excludedId);
  },

  _clearReleaseLatch() {
    this._socketCarry = null;
    this._releaseLatchActive = false;
    this._releaseLatchPayloadId = null;
    this._releaseLatchAttachmentId = null;
  },

  _resolveThrowAim(state, player, payload, runtime, allowPointer = true, aimOrigin = payload) {
    // The jaw pull is per tick. Last tick's mouth point hands the throw back to the bind it
    // replaced, so a closing jaw resolves the original selection (stable stamp intact) again.
    if (this._mawMouthReleaseTarget && runtime.releaseTarget === this._mawMouthReleaseTarget) {
      runtime.releaseTarget = this._mawBoundReleaseTarget;
    }
    this._mawBoundReleaseTarget = null;
    const aim = this._resolveThrowAimCore(state, player, payload, runtime, allowPointer, aimOrigin);
    return this._bendThrowAimToMaw(state, player, runtime, aim, allowPointer) || aim;
  },

  // R45-MAW-AIM — director rule 3: a release aimed within mawBendDeg of the open jaw bends to it,
  // whichever device aimed it. The bearing is the pointer/stick/touch aim when one is active, else
  // the bound target, else the ship's nose; a bind on the Maw hull itself always means the mouth.
  _bendThrowAimToMaw(state, player, runtime, aim, allowPointer) {
    if (!this._mawAimScratch) this._mawAimScratch = {};
    const mouth = readIronMawMouth(state, this._mawAimScratch);
    if (!mouth || !player || !player.pos) return null;
    const px = finite(player.pos.x), pz = finite(player.pos.z);
    const mdx = mouth.x - px, mdz = mouth.z - pz;
    const mouthDistance = Math.hypot(mdx, mdz);
    if (mouthDistance > MAW_BEND_RANGE_WU) return null;
    const boss = mouth.boss;
    const boundToMaw = !!(aim && aim.entity && aim.entity.id === boss.id);
    if (!boundToMaw) {
      const aimWorld = state.input && state.input.aimWorld;
      const preciseAim = allowPointer && !!(state.input && state.input.aimIntentActive === true
        && aimWorld && Number.isFinite(aimWorld.x) && Number.isFinite(aimWorld.z));
      let bx = 0, bz = 0;
      if (preciseAim) {
        bx = aimWorld.x - px; bz = aimWorld.z - pz;
      } else if (aim && aim.target && aim.target.pos) {
        bx = finite(aim.target.pos.x) - px; bz = finite(aim.target.pos.z) - pz;
      }
      if (!(Math.hypot(bx, bz) > 1e-6)) {
        const rot = finite(player.rot, 0);
        bx = Math.cos(rot); bz = Math.sin(rot);
      }
      if (mouthDistance > 1e-6) {
        const off = Math.abs(angleDelta(Math.atan2(bz, bx), Math.atan2(mdz, mdx)));
        if (off > (mawBendDegFor(state) * Math.PI) / 180) return null;
      }
    }
    let target = this._mawMouthReleaseTarget;
    if (!target) {
      target = pointReleaseTarget('point', MAW_MOUTH_SOURCE, mouth.x, mouth.z, mouth.radius);
      this._mawMouthReleaseTarget = target;
    }
    target.pos.x = mouth.x;
    target.pos.z = mouth.z;
    target.radius = positive(mouth.radius, 2);
    target.bossId = boss.id;
    if (runtime.releaseTarget !== target) this._mawBoundReleaseTarget = runtime.releaseTarget;
    runtime.releaseTarget = target;
    return { entity: null, target: { pos: target.pos, vel: boss.vel || ZERO_VELOCITY, radius: target.radius } };
  },

  _resolveThrowAimCore(state, player, payload, runtime, allowPointer = true, aimOrigin = payload) {
    // The one aim point: a Tab / Shift-Tab lock is where the throw goes; the pointer only decides
    // when nothing is locked.
    const lock = lockedBody(state);
    if (lock && validReleaseEntity(lock, player.id, aimOrigin.id)) {
      let target = this._lockReleaseTarget;
      if (!target) target = this._lockReleaseTarget = entityReleaseTarget(null, 'selection');
      target.targetId = lock.id;
      target.stable = captureEntitySelection(lock) || undefined;
      runtime.releaseTarget = target;
      allowPointer = false;
    } else if (this._lockReleaseTarget && runtime.releaseTarget === this._lockReleaseTarget) {
      runtime.releaseTarget = null; // the lock was cleared: the pointer decides again
    }
    const aimWorld = state.input && state.input.aimWorld;
    const preciseAim = !!(state.input && state.input.aimIntentActive === true
      && aimWorld && Number.isFinite(aimWorld.x) && Number.isFinite(aimWorld.z));
    if (allowPointer && preciseAim) {
      const aimGraceWu = throwAssistFor(state).aimTargetGraceWu;
      const mouth = readIronMawMouth(state, this._mawAimScratch);
      if (mouth && Math.hypot(aimWorld.x - mouth.x, aimWorld.z - mouth.z) <= mouth.radius) {
        const target = this._pointerPointReleaseTarget;
        target.pos.x = mouth.x;
        target.pos.z = mouth.z;
        target.radius = mouth.radius;
        runtime.releaseTarget = target;
        return { entity: null, target: { pos: target.pos, vel: mouth.boss.vel || ZERO_VELOCITY, radius: target.radius } };
      }
      const candidates = queryNearbyEntities(
        state, { x: aimWorld.x, z: aimWorld.z }, AIM_QUERY_RADIUS, this._aimScratch, state.entityList || [],
      );
      let best = null;
      let bestMiss = Infinity;
      let bestCenterDistance = Infinity;
      for (const e of candidates) {
        if (!validReleaseEntity(e, player.id, aimOrigin.id)) continue;
        const centerDistance = Math.hypot(e.pos.x - aimWorld.x, e.pos.z - aimWorld.z);
        const miss = Math.max(0, centerDistance - Math.max(0, finite(e.radius, 0)));
        if (miss > aimGraceWu || miss > bestMiss) continue;
        // Overlapping footprints can both have zero miss. Prefer the nearer centre before
        // using a stable order for exact geometric ties.
        if (miss === bestMiss) {
          if (centerDistance > bestCenterDistance) continue;
          if (centerDistance === bestCenterDistance && String(e.id) >= String(best.id)) continue;
        }
        best = e;
        bestMiss = miss;
        bestCenterDistance = centerDistance;
      }
      if (best) {
        const target = this._pointerEntityReleaseTarget;
        target.kind = 'entity';
        target.source = 'pointer';
        target.targetId = best.id;
        target.pos = null;
        target.radius = 0;
        runtime.releaseTarget = target;
      } else {
        const target = this._pointerPointReleaseTarget;
        target.kind = 'point';
        target.source = 'pointer';
        target.targetId = null;
        target.pos.x = aimWorld.x;
        target.pos.z = aimWorld.z;
        target.radius = 2;
        runtime.releaseTarget = target;
      }
    }

    const releaseTarget = runtime.releaseTarget;
    if (!releaseTarget) return null;
    if (releaseTarget.targetId != null || releaseTarget.stable) {
      // A stamped bind re-proves its target every tick: the stable identity follows a
      // re-materialized body across sector re-entry and resolves closed on recycle — never
      // redirecting the release onto the unrelated body that now holds the slot. The bare id
      // remains the path for seeds that carry no stamp.
      const entity = releaseTarget.stable
        ? resolveEntitySelection(state, releaseTarget.stable)
        : (state.entities && state.entities.get ? state.entities.get(releaseTarget.targetId) : null);
      if (!validReleaseEntity(entity, player.id, aimOrigin.id)) {
        // A closed waypoint bind keeps the recorded fix as a point aim — the same fail-closed
        // place the seed and _resolveSelfAim fall back to — rather than dropping the throw.
        const waypoint = releaseTarget.source === 'waypoint' && state.nav ? state.nav.waypoint : null;
        if (waypoint && waypoint.pos && Number.isFinite(waypoint.pos.x) && Number.isFinite(waypoint.pos.z)) {
          runtime.releaseTarget = pointReleaseTarget(
            'waypoint', 'waypoint', waypoint.pos.x, waypoint.pos.z, positive(waypoint.arrivalRadius, 12),
          );
          return {
            entity: null,
            target: { pos: runtime.releaseTarget.pos, vel: ZERO_VELOCITY, radius: runtime.releaseTarget.radius },
          };
        }
        runtime.releaseTarget = null;
        return null;
      }
      if (entity.id === payload.id) {
        // The old aim body is now the payload. Keep its bearing from the original
        // Shift-Tab payload and project it ahead so the throw never aims into itself.
        const dx = entity.pos.x - aimOrigin.pos.x;
        const dz = entity.pos.z - aimOrigin.pos.z;
        const span = Math.hypot(dx, dz);
        if (span <= 1e-6) return null;
        const scale = Math.max(1, (positive(payload.radius, 0) + 2) / span);
        return { entity, target: { pos: { x: payload.pos.x + dx * scale, z: payload.pos.z + dz * scale },
          vel: ZERO_VELOCITY, radius: 2 } };
      }
      const radius = entity.data?.raidRole === 'throwRock' ? whipContactRadius(entity) : entity.radius;
      return {
        entity,
        target: { pos: entity.pos, vel: entity.vel || ZERO_VELOCITY, radius },
      };
    }
    const pos = releaseTarget.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
      runtime.releaseTarget = null;
      return null;
    }
    // A free point under the payload is already overlapped. That is no prospective
    // contact for a throw, even if the swept-disk solver could report a hit at t=0.
    if (Math.hypot(pos.x - payload.pos.x, pos.z - payload.pos.z) <= positive(payload.radius, 0)) return null;
    return {
      entity: null,
      target: { pos, vel: ZERO_VELOCITY, radius: positive(releaseTarget.radius, 2) },
    };
  },

  // Self-sling solution (case B): the PLAYER is the payload; the aim is the selected target.
  _selfSolution(state, player, omega) {
    const aim = this._resolveSelfAim(state);
    if (!aim) { this._selfTurnTrack = null; return null; }
    // INF-016: same turning-target rule as the throw read — a maneuvering self-sling
    // destination cannot leave a release-ready marker from its pre-turn course.
    const selfAimEntity = aim.targetId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(aim.targetId) : null;
    const selfTurn = assessTargetTurn(this._selfTurnTrack, aim.targetId,
      selfAimEntity ? selfAimEntity.vel : null, state.tick);
    this._selfTurnTrack = selfTurn.track;
    if (selfTurn.degraded) this._selfPrediction = {};
    const baseSpeed = Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z));
    const anticipatedBonusDv = selfSlingBonusDv(
      baseSpeed,
      this._swing && this._swing.load,
      this._swing && this._swing.taut,
    );
    const predictedSpeed = baseSpeed + anticipatedBonusDv;
    const speedScale = baseSpeed > 1 ? predictedSpeed / baseSpeed : 1;
    const solution = sampleThrowSolution(
      this._selfPrediction,
      {
        pos: player.pos,
        radius: player.radius,
        vel: {
          x: finite(player.vel && player.vel.x) * speedScale,
          z: finite(player.vel && player.vel.z) * speedScale,
        },
      },
      aim.target,
      {
        tick: state.tick,
        omega,
        identity: `${player.id}:${aim.kind}:${aim.targetId == null ? 'point' : aim.targetId}`,
      },
    );
    if (!solution.valid) return null;
    return {
      targetId: aim.targetId,
      targetKind: aim.kind,
      valid: true,
      reachable: true,
      degraded: selfTurn.degraded,
      turnRate: selfTurn.turnRate,
      errorRad: solution.errorRad,
      tolRad: solution.tolRad,
      onSolution: selfTurn.degraded ? false : solution.onSolution,
      timeToSolution: solution.timeToSolution,
      interceptAngle: solution.interceptAngle,
      payloadSpeed: solution.payloadSpeed,
      timeOfFlight: solution.timeOfFlight,
      sampleTick: solution.sampleTick,
      sampleAgeTicks: solution.sampleAgeTicks,
      sampleIntervalTicks: solution.sampleIntervalTicks,
      sampleSequence: solution.sampleSequence,
      sampled: solution.sampled,
      targetPos: { x: aim.target.pos.x, z: aim.target.pos.z },
      predicted: solution.predicted ? { ...solution.predicted } : null,
      anticipatedBonusDv,
    };
  },

  _resolveSelfAim(state) {
    const selectedId = state.player ? state.player.targetId : null;
    if (selectedId != null) {
      const selected = state.entities.get(selectedId);
      if (selected && selected.alive !== false && selected.pos) {
        return {
          targetId: selected.id,
          kind: 'entity',
          target: { pos: selected.pos, vel: selected.vel || { x: 0, z: 0 }, radius: selected.radius },
        };
      }
    }
    const waypoint = state.nav && state.nav.waypoint;
    if (!waypoint) return null;
    // The stable stamp is the authority for which entity the waypoint id meant: a durable
    // selection follows the re-materialized body across sector re-entry, and a transient one
    // resolves closed on recycle — never redirecting the throw onto the unrelated body that
    // now holds the slot. The bare id remains the path for waypoints that predate the stamp.
    const waypointEntity = waypoint.stable
      ? resolveEntitySelection(state, waypoint.stable)
      : (waypoint.targetEntityId != null ? state.entities.get(waypoint.targetEntityId) : null);
    if (waypointEntity && waypointEntity.alive !== false && waypointEntity.pos) {
      return {
        targetId: waypointEntity.id,
        kind: 'waypoint',
        target: { pos: waypointEntity.pos, vel: waypointEntity.vel || { x: 0, z: 0 }, radius: waypointEntity.radius },
      };
    }
    if (!waypoint.pos || !Number.isFinite(waypoint.pos.x) || !Number.isFinite(waypoint.pos.z)) return null;
    return {
      targetId: null,
      kind: 'waypoint',
      target: {
        pos: waypoint.pos,
        vel: { x: 0, z: 0 },
        radius: positive(waypoint.arrivalRadius, 12),
      },
    };
  },

  // Execute an armed throw: cut through the same attachment service tetherGameplay uses (its
  // reconcile pass emits the canonical tether:released/releaseRated next tick), then announce the
  // throw. masslineImpacts arms its sling tracker off the latch transition automatically, so the
  // shipped whip-impact/whip-damage chain composes with zero extra wiring.
  _executeThrow(state, player, payload, aim, solution, mode, strength = 1) {
    if (this._releaseAttemptTick === state.tick) return false;
    const attachments = combatAttachments(this);
    const attachmentId = state.player.tether.attachmentId;
    if (!attachments || attachmentId == null) return false;
    const lineActionReceipt = this._pendingSnap ? this._pendingSnap.lineActionReceipt : this._readTapReceipt(state);
    // INF-050 — snapshot the line's tension BEFORE the cut releases it; the throw whoosh
    // bends with the strain/load the sling actually let go with, not a flat authored voice.
    const tetherSnapshot = state.player && state.player.tether ? state.player.tether : null;
    const whoosh = resolveThrowWhoosh({
      strain: tetherSnapshot ? tetherSnapshot.strain : null,
      load: tetherSnapshot ? tetherSnapshot.load : null,
    });
    // FLOOR-GRAVITY-1 continue #3: a throw aimed at a craft tells the release how far that hull
    // is, so under a floor law the arc lands ON the hull instead of meeting its keel column in
    // the air. Unaimed throws keep the carry arc (the leads' option B reach).
    const aimedHull = aim?.entity && aim.entity.id !== payload.id && payload.pos && aim.entity.pos
      && (aim.entity.type === 'ship' || aim.entity.type === 'drone') ? aim.entity : null;
    const loftAim = aimedHull ? {
      distance: Math.hypot(aimedHull.pos.x - payload.pos.x, aimedHull.pos.z - payload.pos.z),
      radius: Math.max(0, Number(aimedHull.radius) || 0),
    } : null;
    const result = attachments.cut(attachmentId, player.id, 'tether_cut', loftAim ? { loftAim } : null);
    if (!result || !result.ok) return false;

    this._releaseAttemptTick = state.tick;
    this._armAuthorized = false;
    const runtime = ensureThrowSubtree(state);
    const releaseId = `massline:throw:${state.tick}:${payload.id}`;
    const prediction = predictionReceipt(solution);
    // The target-center bearing lives in the prediction. Cues follow the
    // physical tangent, which can hit a hull without crossing its center.
    const exitAngle = Math.atan2(finite(payload.vel?.z), finite(payload.vel?.x));
    const impulses = [];
    // OVH-01c2 rigger_sweet_spot — a release inside the lit window adds 25 % of the payload's
    // current speed along the swing the physics already earned. The impulse rides the same
    // authority every deliberate push uses; the swing's own exit is untouched without the node.
    let launched = false;
    if (mode === 'launch' && payload.pos) {
      // A launch goes where the player aimed whatever the rope was doing: the body's own velocity is
      // cancelled and replaced by the launch speed along the lead bearing (no intercept falls back to
      // the plain bearing inside the solver). The pilot throw nodes are a faster launch, never old
      // momentum handed back: whip snap +50 % (a body already whipping), Hurricane +100 %, and the
      // lead is solved at the final speed so the aim stays true.
      launched = true;
      const vx = finite(payload.vel && payload.vel.x);
      const vz = finite(payload.vel && payload.vel.z);
      const whipF = pilotHas(state, 'rigger_whip_snap')
        && Math.hypot(vx, vz) >= THROW_MIN_PAYLOAD_SPEED * 2 ? 0.5 : 0;
      const hurricaneF = pilotHas(state, 'rigger_hurricane') ? 1 : 0;
      const launchDv = LINE_LAUNCH_DV * strength;
      const launchSpeed = launchDv * (1 + whipF + hurricaneF);
      // With no aim at all (no lock, no pointer fix) the launch goes along the ship's nose.
      const bearing = aim && aim.target && aim.target.pos
        ? solveLeadAngle({ pos: payload.pos, vel: ZERO_VELOCITY },
          { pos: aim.target.pos, vel: aim.target.vel || ZERO_VELOCITY }, launchSpeed)
        : finite(player.rot);
      const mass = Math.max(0.1, finite(payload.physicsBody && payload.physicsBody.mass, finite(payload.mass, 1)));
      queuePhysicsImpulse(payload, { x: mass * (Math.cos(bearing) * launchSpeed - vx), y: 0,
        z: mass * (Math.sin(bearing) * launchSpeed - vz) });
      impulses.push({ source: 'line_launch', impulse: null, dvWu: launchDv, angle: bearing });
      if (whipF > 0) impulses.push({ source: 'pilot_whip_snap', impulse: null, dvWu: launchDv * whipF });
      if (hurricaneF > 0) impulses.push({ source: 'pilot_hurricane', impulse: null, dvWu: launchDv * hurricaneF });
    }
    const sweetSpotDv = mode === 'snap' && pilotHas(state, 'rigger_sweet_spot')
      ? queueSpeedFractionImpulse(payload, 0.25)
      : 0;
    if (sweetSpotDv > 0) impulses.push({ source: 'pilot_sweet_spot', impulse: null, dvWu: sweetSpotDv });
    // Pilot Tree (2026-11-20). rigger_whip_snap — a body already whipping round fast (twice the
    // throw floor) leaves half again as fast. rigger_hurricane (capstone) — every Line throw
    // leaves twice as fast. Both ride the same impulse authority as the sweet spot.
    const payloadSpeedNow = Math.hypot(finite(payload.vel && payload.vel.x), finite(payload.vel && payload.vel.z));
    const whipDv = !launched && pilotHas(state, 'rigger_whip_snap') && payloadSpeedNow >= THROW_MIN_PAYLOAD_SPEED * 2
      ? queueSpeedFractionImpulse(payload, 0.5) : 0;
    if (whipDv > 0) impulses.push({ source: 'pilot_whip_snap', impulse: null, dvWu: whipDv });
    const hurricaneDv = !launched && pilotHas(state, 'rigger_hurricane') ? queueSpeedFractionImpulse(payload, 1) : 0;
    if (hurricaneDv > 0) impulses.push({ source: 'pilot_hurricane', impulse: null, dvWu: hurricaneDv });
    // evolution_wrecking_ball — a Line throw is the player's kick: what it hits next is theirs.
    if (pilotHas(state, 'evolution_wrecking_ball') && payload.vel) {
      const mass = Math.max(0.1, finite(payload.physicsBody && payload.physicsBody.mass, finite(payload.mass, 1)));
      const impulse = { x: finite(payload.vel.x) * mass, z: finite(payload.vel.z) * mass };
      recordImpulseProvenance(payload, {
        tag: 'line_throw', actorId: player.id, appliedTick: state.tick | 0,
        magnitude: Math.hypot(impulse.x, impulse.z), by: player.id,
        at: finite(state.simTime, state.tick / 60), impulse, kickHops: 0,
      });
    }
    runtime.lastThrow = {
      releaseId,
      source: 'massline',
      physicsEarned: !!solution.valid,
      payloadId: payload.id,
      payloadGeneration: payload.occupantGeneration ?? null,
      aimTargetId: aim.entity ? aim.entity.id : null,
      aimTargetGeneration: aim.entity?.occupantGeneration ?? null,
      aimSynthetic: !aim.entity,
      errorRad: solution.errorRad,
      payloadSpeed: solution.payloadSpeed,
      exitSpeed: solution.payloadSpeed,
      exitAngle,
      mode,
      tick: state.tick,
      time: finite(state.simTime, state.tick / 60),
      // CX-010 miss attribution reads the release's own window read, not a reconstructed one.
      windowOpen: solution.windowOpen === true,
      prediction,
      correction: null,
      impulses,
      sweetSpotDv,
      cut: {
        accepted: true,
        attachmentId,
        reason: 'tether_cut',
      },
    };
    runtime.armed = false;
    runtime.solution = null;
    this._pendingSnap = null;
    this._pendingReleaseValidation = {
      releaseId,
      kind: 'throw',
      entityId: payload.id,
      source: 'massline',
      releaseTick: state.tick,
      prediction,
      impulses,
      releasePosition: { x: finite(payload.pos && payload.pos.x), z: finite(payload.pos && payload.pos.z) },
    };

    this.bus.emit('massline:throw', { ...runtime.lastThrow, ...(lineActionReceipt ? { lineActionReceipt } : {}) });
    this.bus.emit('audio:cue', {
      id: 'massline.throw',
      position: { x: payload.pos.x, z: payload.pos.z },
      gain: whoosh.gain,
      rate: whoosh.rate,
    });
    this.bus.emit('presentation:vfxCue', {
      id: 'massline.throw', lane: 'massline_throw',
      pos: { x: payload.pos.x, z: payload.pos.z },
      particles: 14, lights: 1,
      direction: exitAngle,
    });
    return true;
  },

  _settleReleaseValidation(state, runtime) {
    const pending = this._pendingReleaseValidation;
    if (!pending || state.tick <= pending.releaseTick) return;
    const entity = state.entities && state.entities.get ? state.entities.get(pending.entityId) : null;
    if (!entity || !entity.vel) {
      this._pendingReleaseValidation = null;
      return;
    }
    const actualAngle = Math.atan2(finite(entity.vel.z), finite(entity.vel.x));
    const predictedAngle = finite(pending.prediction && pending.prediction.interceptAngle, actualAngle);
    const divergenceRad = angleDelta(predictedAngle, actualAngle);
    const tolRad = Math.max(0, finite(pending.prediction && pending.prediction.tolRad, 0));
    const receipt = {
      schema: 'spaceface.masslineReleaseValidation.v1',
      releaseId: pending.releaseId,
      kind: pending.kind,
      source: pending.source,
      entityId: pending.entityId,
      releaseTick: pending.releaseTick,
      validatedTick: state.tick,
      prediction: { ...pending.prediction },
      actual: {
        angle: actualAngle,
        speed: Math.hypot(finite(entity.vel.x), finite(entity.vel.z)),
        velocity: { x: finite(entity.vel.x), z: finite(entity.vel.z) },
      },
      trajectory: releaseTrajectoryReceipt(pending, entity.vel),
      divergenceRad,
      withinTolerance: Math.abs(divergenceRad) <= tolRad,
      impulses: pending.impulses.map((entry) => ({
        ...entry,
        impulse: entry.impulse ? { ...entry.impulse } : null,
      })),
    };
    runtime.lastReleaseValidation = receipt;
    if (runtime.lastThrow && runtime.lastThrow.releaseId === receipt.releaseId) {
      runtime.lastThrow.validation = receipt;
    }
    if (runtime.lastSelfSling && runtime.lastSelfSling.releaseId === receipt.releaseId) {
      runtime.lastSelfSling.validation = receipt;
    }
    this._pendingReleaseValidation = null;
    this.bus.emit('massline:releaseValidated', receipt);
  },

  // Cut changes the constraint topology, not the player's velocity. Winch work/thrust already
  // earned the exit speed. Repeated cut/regrab is no longer a free 15%-per-cycle propulsion pump.
  // A taut tangent release is ballistics, not a promise: the hull flies on the velocity the
  // swing earned, and physics alone decides what it meets.
  _onManualCut(payload = {}) {
    const state = this.state;
    if (!massline2Flag('throw') || !state || state.mode !== 'flight') return;
    if (!this._swing) return;
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    if (!player || !player.alive || !player.vel) return;
    const speed = Math.hypot(finite(player.vel.x), finite(player.vel.z));
    if (speed < SLING_MIN_EXIT_SPEED || !this._swing.taut) return;
    const runtime = ensureThrowSubtree(state);
    const prediction = predictionReceipt(runtime.selfSolution || {});
    const releaseId = `massline:self-sling:${state.tick}:${player.id}`;
    const earnedBonus = selfSlingBonusDv(speed, this._swing.load, true);
    const receipt = { releaseId, source: 'massline', physicsEarned: true,
      targetId: runtime.selfSolution && runtime.selfSolution.targetId,
      anchorId: this._swing.anchorId, corrected: false, bonusDv: 0,
      selfSlingBonusDv: Math.round(earnedBonus), load: this._swing.load,
      exitAngle: Math.atan2(player.vel.z, player.vel.x), exitSpeed: speed, tick: state.tick,
      prediction, impulses: [], releasePosition: { x: finite(player.pos.x), z: finite(player.pos.z) } };
    runtime.lastSelfSling = receipt;
    this._pendingReleaseValidation = { releaseId, kind: 'self-sling', entityId: player.id,
      source: 'massline', releaseTick: state.tick, prediction, impulses: [],
      releasePosition: { ...receipt.releasePosition } };
    this.bus.emit('massline:selfSling', receipt);
    this.bus.emit('audio:cue', { id: 'massline.sling', position: { x: player.pos.x, z: player.pos.z } });
  },


};

function combatAttachments(host) {
  const actions = host.registry && host.registry.get && host.registry.get('actions');
  if (actions && actions.kernel && actions.kernel.attachments) return actions.kernel.attachments;
  const combat = host.registry && host.registry.get && host.registry.get('combat');
  return combat && combat.kernel && combat.kernel.attachments ? combat.kernel.attachments : null;
}

export function releaseAssistMode(state) {
  const raw = state && state.settings && state.settings.gameplay
    && state.settings.gameplay.masslineReleaseAssist;
  // CADENCE retains M5: 'snap' is the default — the throw releases on the player's press with a 90 ms forgiveness
  // window, never silently on the first solution frame. 'arm' and 'off' remain authored choices.
  return raw === 'arm' || raw === 'off' ? raw : 'snap';
}

/**
 * OVH-01c2 rigger_sweet_spot — hold the sound and immediate late-tap
 * cut for longer. The speed burst itself requires a snap in _executeThrow.
 */
export function releaseWindowHoldMinS(state) {
  return RELEASE_WINDOW_MIN_S * (pilotHas(state, 'rigger_sweet_spot') ? 2 : 1);
}

function ensureThrowSubtree(state) {
  const root = state.massline2 || (state.massline2 = {});
  if (!root.throw) {
    root.throw = {
      armed: false, payloadId: null, aimTargetId: null, aimSynthetic: false,
      releaseTarget: null,
      solution: null, selfSolution: null, lastThrow: null, lastSelfSling: null,
      lastReleaseValidation: null,
    };
  }
  return root.throw;
}

function mirrorSolution(existing, solution) {
  const out = existing && typeof existing === 'object' ? existing : {};
  out.valid = solution.valid;
  out.relativeSpeed = solution.relativeSpeed;
  out.missDistance = solution.missDistance;
  out.clearance = solution.clearance;
  out.impactTime = solution.impactTime;
  out.impactPathIndex = solution.impactPathIndex;
  out.predictionHorizon = solution.predictionHorizon;
  out.model = solution.model;
  out.decisionTick = solution.decisionTick;
  out.decisionStale = solution.decisionStale === true;
  out.degraded = solution.degraded === true;
  out.turnRate = Number.isFinite(solution.turnRate) ? solution.turnRate : 0;
  out.reachable = solution.valid === true;
  out.window = solution.window || null;
  out.fieldAware = !!solution.fieldAware;
  out.projectedPath = solution.projectedPath || null;
  out.errorRad = solution.errorRad;
  out.tolRad = solution.tolRad;
  out.onSolution = solution.onSolution;
  out.windowOpen = solution.windowOpen === true;
  out.interceptAngle = solution.interceptAngle;
  out.payloadSpeed = solution.payloadSpeed;
  out.timeToSolution = solution.timeToSolution;
  out.timeOfFlight = solution.timeOfFlight;
  out.sampleTick = solution.sampleTick;
  out.sampleAgeTicks = solution.sampleAgeTicks;
  out.sampleIntervalTicks = solution.sampleIntervalTicks;
  out.sampleSequence = solution.sampleSequence;
  out.sampled = solution.sampled;
  out.predicted = solution.predicted ? { ...solution.predicted } : null;
  return out;
}

function predictionReceipt(solution) {
  return {
    valid: !!solution.valid,
    errorRad: finite(solution.errorRad, Math.PI),
    tolRad: Math.max(0, finite(solution.tolRad, 0)),
    onSolution: !!solution.onSolution,
    interceptAngle: finite(solution.interceptAngle, 0),
    payloadSpeed: Math.max(0, finite(solution.payloadSpeed, 0)),
    timeToSolution: Number.isFinite(solution.timeToSolution) ? solution.timeToSolution : null,
    timeOfFlight: Math.max(0, finite(solution.timeOfFlight, 0)),
    sampleTick: Math.max(0, Math.trunc(finite(solution.sampleTick, 0))),
    sampleAgeTicks: Math.max(0, Math.trunc(finite(solution.sampleAgeTicks, 0))),
    sampleIntervalTicks: Math.max(1, Math.trunc(finite(solution.sampleIntervalTicks, 1))),
    sampleSequence: Math.max(0, Math.trunc(finite(solution.sampleSequence, 0))),
    predicted: solution.predicted ? {
      x: finite(solution.predicted.x),
      z: finite(solution.predicted.z),
    } : null,
  };
}

export function selfSlingBonusDv(exitSpeed, lineLoad, taut) {
  const speed = Math.abs(finite(exitSpeed));
  const load = taut ? clamp01(finite(lineLoad)) : 0;
  if (speed < SLING_MIN_EXIT_SPEED || !(load > 0)) return 0;
  return speed * SLING_RELEASE_SPEED_FRACTION * load;
}

function releaseTrajectoryReceipt(pending, actualVelocity) {
  const prediction = pending.prediction || {};
  const releasePosition = pending.releasePosition || { x: 0, z: 0 };
  const timeOfFlight = Math.max(0, finite(prediction.timeOfFlight, 0));
  const predictedPosition = prediction.predicted ? {
    x: finite(prediction.predicted.x),
    z: finite(prediction.predicted.z),
  } : null;
  const actualProjectedPosition = {
    x: finite(releasePosition.x) + finite(actualVelocity && actualVelocity.x) * timeOfFlight,
    z: finite(releasePosition.z) + finite(actualVelocity && actualVelocity.z) * timeOfFlight,
  };
  return {
    timeOfFlight,
    releasePosition: { x: finite(releasePosition.x), z: finite(releasePosition.z) },
    predictedPosition,
    actualProjectedPosition,
    divergenceWU: predictedPosition
      ? Math.hypot(
        actualProjectedPosition.x - predictedPosition.x,
        actualProjectedPosition.z - predictedPosition.z,
      )
      : null,
  };
}

function angleDelta(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function writeIdle(runtime) {
  runtime.armed = false;
  runtime.payloadId = null;
  runtime.aimTargetId = null;
  runtime.aimSynthetic = false;
  runtime.releaseTarget = null;
  runtime.solution = null;
  runtime.selfSolution = null;
}

function finite(v, fb = 0) { return Number.isFinite(v) ? v : fb; }
function positive(v, fb) { return Number.isFinite(v) && v > 0 ? v : fb; }
function clamp01(v) { return Math.max(0, Math.min(1, finite(v))); }

// OVH-01c2 — the Rigger's release pays: rigger_sweet_spot's perfect-release burst (+25 % of
// current speed) and rigger_whip_snap's mid-swing fling (to ×1.5, i.e. +50 %). One shared push:
// along the body's own velocity, through the physics authority like every deliberate impulse,
// on the mass the solver will use. Returns the queued Δv (0 when nothing moved).
function queueSpeedFractionImpulse(body, fraction) {
  if (!body || body.alive === false || !body.vel) return 0;
  const vx = finite(body.vel.x), vz = finite(body.vel.z);
  const speed = Math.hypot(vx, vz);
  if (!(speed > 1e-6)) return 0;
  const mass = Math.max(0.1, finite(body.physicsBody && body.physicsBody.mass, finite(body.mass, 1)));
  const dv = speed * fraction;
  queuePhysicsImpulse(body, { x: (vx / speed) * mass * dv, y: 0, z: (vz / speed) * mass * dv });
  return dv;
}

const ZERO_VELOCITY = Object.freeze({ x: 0, z: 0 });

function markedRaiderReleaseRock(state, payload) {
  const raid = state.onboarding?.raid;
  const waypoint = state.nav?.waypoint;
  if (raid?.active !== true || payload.data?.onboardingRaid !== true || payload.id !== raid.ids?.raider
    || waypoint?.onboarding !== true || waypoint.markerId !== 'onboarding:raid'
    || waypoint.presentationEntityId == null || waypoint.presentationEntityId !== raid.ids?.throwRock
    || !Number.isSafeInteger(waypoint.presentationEntityGeneration)) return null;
  const rock = state.entities?.get(waypoint.presentationEntityId);
  return rock?.alive !== false && rock?.type === 'asteroid' && rock.data?.raidRole === 'throwRock'
    && rock.occupantGeneration === waypoint.presentationEntityGeneration ? rock : null;
}

function seedReleaseTarget(state, player, payload, raidRock = null, excludedId = payload.id) {
  const selectedId = state.player ? state.player.targetId : null;
  if (selectedId != null && selectedId !== excludedId && selectedId !== player.id) {
    const selected = state.entities && state.entities.get ? state.entities.get(selectedId) : null;
    if (validReleaseEntity(selected, player.id, excludedId)) {
      const target = entityReleaseTarget(selected.id, 'selection');
      // The scrubber never walks this record — stamp the bind at seed so _resolveThrowAim
      // re-proves it and a despawn+recycle mid-swing cannot redirect the release (review).
      const stable = captureEntitySelection(selected);
      if (stable) target.stable = stable;
      return target;
    }
  }

  const waypoint = state.nav && state.nav.waypoint;
  if (!waypoint) return null;
  // Same stamp contract as _resolveSelfAim: a stable bind follows the re-materialized body and
  // resolves closed on recycle; the bare id only serves unstamped waypoints. The stamp rides the
  // seeded record so _resolveThrowAim re-proves it every tick — a post-seed swap cannot strand
  // the throw onto the slot's new occupant.
  const waypointEntity = waypoint.stable
    ? resolveEntitySelection(state, waypoint.stable)
    : (waypoint.targetEntityId != null && state.entities && state.entities.get
      ? state.entities.get(waypoint.targetEntityId) : null);
  if (validReleaseEntity(waypointEntity, player.id, excludedId)) {
    const target = entityReleaseTarget(waypointEntity.id, 'waypoint', 'waypoint');
    if (waypoint.stable) target.stable = waypoint.stable;
    return target;
  }
  const rock = raidRock || markedRaiderReleaseRock(state, payload);
  if (rock) {
    const target = entityReleaseTarget(rock.id, 'raid-waypoint', 'waypoint');
    target.stable = captureEntitySelection(rock);
    return target;
  }
  if (!waypoint.pos || !Number.isFinite(waypoint.pos.x) || !Number.isFinite(waypoint.pos.z)) return null;
  return pointReleaseTarget(
    'waypoint',
    'waypoint',
    waypoint.pos.x,
    waypoint.pos.z,
    positive(waypoint.arrivalRadius, 12),
  );
}

function validReleaseEntity(entity, playerId, payloadId) {
  return !!(entity
    && entity.id !== playerId
    && entity.id !== payloadId
    && entity.alive !== false
    && entity.pos
    && Number.isFinite(entity.pos.x)
    && Number.isFinite(entity.pos.z)
    && AIMABLE_TYPES.has(entity.type));
}

function entityReleaseTarget(targetId, source, kind = 'entity') {
  return { kind, source, targetId, pos: null, radius: 0 };
}

function pointReleaseTarget(kind, source, x, z, radius) {
  return {
    kind,
    source,
    targetId: null,
    pos: { x: finite(x), z: finite(z) },
    radius: positive(radius, 2),
  };
}

function releasePredictionIdentity(payloadId, releaseTarget, aimGeneration) {
  if (!releaseTarget) return `${String(payloadId)}:none`;
  const kind = String(releaseTarget.kind || 'point');
  const source = String(releaseTarget.source || 'unknown');
  // R45-MAW-AIM: the mouth rides the moving boss, so its point changes every tick. Name it by the
  // boss so a held press and the open window survive the Maw's own motion.
  if (source === MAW_MOUTH_SOURCE && releaseTarget.bossId != null) {
    return `${String(payloadId)}:${kind}:${source}:boss:${String(releaseTarget.bossId)}`;
  }
  if (releaseTarget.targetId != null) {
    return `${String(payloadId)}:${kind}:${source}:entity:${String(releaseTarget.targetId)}:${aimGeneration ?? ''}`;
  }
  const pos = releaseTarget.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
    return `${String(payloadId)}:${kind}:${source}:invalid`;
  }
  // A point aim is named by its kind and source, never its coordinates: a pointer or stick that
  // drifts a pixel is the same aim, so a queued throw is never cancelled by tiny motion.
  return `${String(payloadId)}:${kind}:${source}:point`;
}

export { FALLBACK };
