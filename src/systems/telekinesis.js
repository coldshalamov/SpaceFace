// Telekinesis on the right mouse button (owner's main feature, 2026-12-07).
//
// RMB eases the world into deep slow time. RMB drags lay up to four lit boxes; a left click aims from the catch
// and a drag sets a direction; releasing LMB throws everything the boxes catch along it, with one budget per cast
// spread over the total box area (src/data/telekinesis.js is the rulebook; render and HUD call the
// SAME pure functions, so what lights up is what gets thrown). Kill plates caught by a box
// instead gather into an orbit hold (up to six and a held-mass cap, one ring speed from the
// mean mass — src/data/telekinesis.js) and ride a DELIBERATE throw out toward the aim on a
// later cast: a left-drag throw gesture, or holding right mouse past the tap hold
// (TELEKINESIS_ORBIT_THROW_HOLD_S) with nothing boxed. A right-mouse TAP only peeks and
// leaves — it never throws the orbit and never spends the charge: defence is the next attack.
//
// This system is also the one owner of player-requested time on the core/timeEffects service. It
// absorbed the retired bulletTime system: the same time source and `bulletTime:start/end` bus
// events (audio low-pass and pitch hang off them), the settings game-speed assist, and the
// moment detector (src/systems/momentDetector.js, hosted here unchanged).
//
// Input: the input system turns raw mouse edges into `state.input.telekinesisEdges`
// ({ kind: 'right' | 'left' | 'cancel', pressed, x, z }; x, z the world cursor at that edge),
// reset each tick before this system runs. State: `state.player.telekinesis`, mirrored to the main
// thread with the rest of `player` (kept small so its leaf ships every pass). Transient: never
// meant to persist, reset on load and run start.
//
// Time: the sim only REQUESTS a scale with an easeMs; the clock hosts ease pacing in wall time
// (src/core/clock.js PacingRamp). Sim ticks stay fixed. Deterministic: state.simTime only.
import { stampPlayerThrow } from './collisionConsequences.js';
import { pilotHas } from '../data/pilotRecord.js';
import { createTimeEffects, normalizeGameSpeed, GAME_SPEED_TIME_SOURCE } from '../core/timeEffects.js';
import { PROMOTIONS_PER_TICK, queryPhysicalBodies, deliverPhysicalImpulseDetailed } from '../combat/physicalEffects.js';
import { readTumbleStatus } from '../combat/tumbleStatus.js';
import { ensureCombatant } from '../combat/runtime.js';
import { publishHitstunImpulse, recordImpulseProvenance, signedHitSide, THROW_CREDIT_MIN_SPEED_WU } from '../combat/impulseKernel.js';
import { momentDetector } from './momentDetector.js';
import { throwClearanceOffset } from './spawnClearance.js';
import {
  TELEKINESIS_TIME_SOURCE, TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS, TELEKINESIS_MIN_EDGE_WU,
  TELEKINESIS_AIM_WINDOW_S, TELEKINESIS_COLD_GRIP_S, TELEKINESIS_BURNING_STATUS_ID,
  TELEKINESIS_ORBIT_MAX_PLATES, TELEKINESIS_ORBIT_THROW_BOXES, TELEKINESIS_ORBIT_MAX_MASS,
  TELEKINESIS_ORBIT_SEAM_PLATE_HULL, TELEKINESIS_ORBIT_THROW_HOLD_S, TELEKINESIS_ORBIT_OWNER_PASS_S,
  telekinesisHasColdGrip, telekinesisMaxBoxes, telekinesisBoxBudget, telekinesisLevelFor, telekinesisRechargeFor,
  telekinesisFlameBurnTicks, telekinesisReleasesFrozen,
  telekinesisOwned, telekinesisBox, telekinesisBoxQuery, telekinesisBoxCatches, telekinesisCatches,
  telekinesisEligible, telekinesisDirection, telekinesisPointDirection, telekinesisImpulse, telekinesisRechargeS,
  salvoMember, compareSalvoMembers, salvoImpulse,
  telekinesisPlateBody, telekinesisOrbitAngularSpeed, telekinesisOrbitDesiredVelocity,
  telekinesisOrbitRingAngularSpeed, telekinesisOrbitRadiusFor,
} from '../data/telekinesis.js';
import { balanceFracture, inheritFractureCredit, reserveFracture } from './hullFracture.js';
import { stampCargoIdentity } from './lootShards.js';
import { applyCryoLock } from '../combat/cryoLock.js';
import { hasRelic } from '../data/relics.js';
import { haulTouched } from '../combat/haulState.js';
import { swarmPairLive } from '../data/swarmRanks.js';
import { isSwarmRun } from '../core/runState.js';

const LAST_CAST_IDS_MAX = 32;
// While a body stays boxed its hold has no end of its own: a far 'until' and a long tick budget, both
// replaced by the 2 s release stamp when the cast ends.
const COLD_GRIP_BOXED_S = 600;
const COLD_GRIP_BOXED_TICKS = 36000;
const SLOW_REQUEST = Object.freeze({
  scale: TELEKINESIS_SCALE, easeMs: TELEKINESIS_EASE_IN_MS, releaseEaseMs: TELEKINESIS_EASE_OUT_MS,
});

const _query = { center: { x: 0, z: 0 }, radius: 0 };
const _bodies = [];
const _clearanceBodies = [];
const _impulse = { x: 0, z: 0 };
const _desiredVelocity = { x: 0, z: 0 };
const _impulseOptions = { scaleEnvironment: false };
// The orbit hold is a continuous spring, not a one-off shove: per-tick impulses toward the
// slot velocity ride the continuous delivery lane the force fields use.
const _orbitImpulseOptions = { scaleEnvironment: false, continuous: true };

// Every telekinesis verb (hold, throw, shove, box) credits the hull to the pilot in the one impulse-provenance
// record the rope and the guns write, so the machines and the kill credit read a TK-moved hull as the player's.
function creditTelekinesis(state, body, { impulse, deltaV }, thrown) {
  // The grip can stop a fast ship without throwing it. Only an accepted release
  // arms Wrecking Ball. Record the impulse left after the target's protection.
  const ball = thrown && deltaV >= THROW_CREDIT_MIN_SPEED_WU && pilotHas(state, 'evolution_wrecking_ball');
  recordImpulseProvenance(body, {
    actorId: state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: state.tick | 0,
    magnitude: Math.hypot(impulse.x, impulse.z),
    // A committed throw is a power. Keeping the physical tag lets the grip
    // share the impulse path without buying the throw or the Line's bonus.
    ...(thrown ? { assistChain: { rootActorId: state.playerId, rootVerb: 'power_field',
      startedTick: state.tick, startedAt: state.simTime, hops: 0 } } : {}),
    ...(ball ? { by: state.playerId, at: state.simTime, impulse } : {}),
  });
}

function orbitBody(state, entry) {
  const body = entry && state.entities?.get(entry.id);
  return body && (entry.generation == null || body.occupantGeneration === entry.generation) ? body : null;
}

export function createTelekinesisState() {
  return {
    phase: 'idle', boxes: [], level: 1, maxBoxes: 4, readyAt: 0, aimUntil: 0, vectorFrom: null,
    lastCast: null, orbit: [], castSeq: 0,
  };
}

function ensureTelekinesis(state) {
  const player = state.player;
  if (!player) return null;
  const tk = player.telekinesis;
  if (!tk || typeof tk !== 'object' || !Array.isArray(tk.boxes)) {
    player.telekinesis = createTelekinesisState();
  }
  const held = player.telekinesis;
  // Migration default: a save (or a test double) from before the plate orbit has no orbit
  // list; it reads as an empty hold, never a crash, and the plates stay loose bodies.
  if (!Array.isArray(held.orbit)) held.orbit = [];
  if (!Number.isFinite(held.castSeq)) held.castSeq = 0;
  return held;
}

/** Telekinesis level: 1 plus the owned level nodes (Strong Mind +1, Gravity Storm +2). */
export function telekinesisLevel(state) {
  return telekinesisLevelFor(state);
}

import { bindFirstHourVerbs } from './survivalRecords.js';

export const telekinesis = {
  id: 'telekinesis',
  name: 'telekinesis',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry || null;
    this.timeEffects = ctx.timeEffects || createTimeEffects(ctx.state);
    this._gameSpeedApplied = null;
    this._boxLives = new Map();
    this._rightFrom = null;
    this._rightPressedAt = null;
    this._haulThrow = null;
    this._moments = Object.create(momentDetector);
    this._moments.init(ctx);
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') this._unsubs.push(bindFirstHourVerbs(this.bus, this.state));
    if (!this.bus || typeof this.bus.on !== 'function') return;
    // A restore, new game, death, dock or leaving flight must never leave a slow-time request
    // behind (a mode-scoped system stops getting update() when the mode changes, so this is
    // event-driven, not polled). Load and run start also refill the charge.
    const reset = (refill, loaded) => () => {
      this._hardReset(refill);
      if (loaded) this._retireStaleOrbitStamps(this.state);
    };
    for (const event of ['save:restoring', 'save:loaded', 'game:started', 'game:newGame', 'run:started',
      'run:ended', 'game:exitToMenu', 'dock:docked', 'player:death',
      'sector:exit', 'jump:chargeStart']) {
      this._unsubs.push(this.bus.on(event, reset(event === 'save:loaded' || event === 'game:started'
        || event === 'game:newGame' || event === 'run:started', event === 'save:loaded')));
    }
    // A new round keeps what the pilot is holding: plates go on orbiting and a throw under way lands.
    // Only the card screens close the aim, and only the end of the run lets everything go.
    this._unsubs.push(this.bus.on('run:transitioned', ({ phase } = {}) => {
      if (phase === 'victory' || phase === 'ended') { this._hardReset(false); return; }
      const tk = this.state?.player?.telekinesis;
      if ((phase === 'draft' || phase === 'refit') && tk?.phase === 'aim') this._leave(this.state, tk, 'interrupted');
    }));
    this._unsubs.push(this.bus.on('mode:changed', ({ mode } = {}) => {
      if (mode !== 'flight') this._hardReset(false);
    }));
  },

  // Finish the wait without disturbing a live box, an orbit or a throw in flight.
  finishRecharge() {
    const tk = this.state.player?.telekinesis;
    if (tk) tk.readyAt = 0;
  },

  destroy() {
    if (this._moments) this._moments.destroy();
    this._moments = null;
    this._hardReset(false);
    for (const off of this._unsubs || []) { if (typeof off === 'function') off(); }
    this._unsubs = [];
  },

  update(dt, state) {
    // A haul caught by yesterday's cast throws whole now that it flies at its true weight.
    if (this._haulThrow && this._haulThrow.tick < state.tick) {
      const pending = this._haulThrow;
      this._haulThrow = null;
      // FLAIL (Strong Mind + Long Reel): the line was never let go, so the load swings back on it.
      const flail = swarmPairLive(state.run, 'flail') && state.haul?.coreId === pending.coreId;
      const flying = flail ? state.haul : state.haulFlying;
      const core = flying && flying.coreId === pending.coreId && flying.coreGen === pending.generation
        && state.entities ? state.entities.get(pending.coreId) : null;
      if (core && core.alive !== false && core.occupantGeneration === pending.generation) {
        telekinesisImpulse(pending.level, pending.boxes, core, pending.dir, _impulse,
          hasRelic(state, 'relic_counterweight'), pending.boxBudget);
        const evidence = {
          kind: 'telekinesis', tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
          provenance: {
            actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick,
            throwAim: pending.aim,
          },
        };
        const delivery = deliverPhysicalImpulseDetailed(state, core, _impulse, evidence, _impulseOptions);
        if (delivery.accepted) {
          creditTelekinesis(state, core, delivery, true);
          stampPlayerThrow(state, core);
          if (flail) this.bus?.emit('swarm:pair', { id: 'flail', x: core.pos.x, z: core.pos.z });
        }
        if (this.bus) this.bus.emit('telekinesis:haulThrown', {
          coreId: pending.coreId, coreGeneration: pending.generation,
        });
      }
    }
    // The settings game-speed assist rides its own time-effects source; min-wins composition keeps
    // slow time or a pause at their scale. A save restore drops every request, so while assisted
    // the idempotent set repeats each tick.
    const gs = normalizeGameSpeed(state.settings && state.settings.gameplay && state.settings.gameplay.gameSpeed);
    if (this.timeEffects) {
      if (gs < 1) {
        this.timeEffects.set(GAME_SPEED_TIME_SOURCE, { scale: gs });
        this._gameSpeedApplied = gs;
      } else if (this._gameSpeedApplied !== 1) {
        this.timeEffects.clear(GAME_SPEED_TIME_SOURCE);
        this._gameSpeedApplied = 1;
      }
    }
    this._moments.update(dt, state);

    const tk = ensureTelekinesis(state);
    if (!tk) return;
    tk.level = telekinesisLevel(state);
    tk.maxBoxes = telekinesisMaxBoxes(state); // the render's drawing limit reads this
    const edges = state.input && state.input.telekinesisEdges;
    if (!this._flightLive(state)) {
      if (tk.phase === 'aim') this._leave(state, tk, 'interrupted');
      return;
    }
    if (tk.coldHeld) this._pruneLostGrips(state, tk);
    if (Array.isArray(edges)) {
      for (let i = 0; i < edges.length; i++) this._edge(state, tk, edges[i]);
    }
    if (tk.phase === 'aim' && state.simTime >= tk.aimUntil) this._leave(state, tk, 'window');
    // Held plates keep circling outside a cast too: the orbit is a hold, not part of aim.
    this._driveOrbit(state, tk, dt);
  },

  _flightLive(state) {
    if (state.mode !== 'flight') return false;
    if (state.ui && (state.ui.docked || state.ui.dockedStationId != null)) return false;
    const stack = state.ui && state.ui.screenStack;
    if (Array.isArray(stack) && stack.length > 0) return false;
    const player = state.entities && state.entities.get(state.playerId);
    return !!(player && player.alive !== false && player.pos);
  },

  _edge(state, tk, edge) {
    if (!edge) return;
    if (edge.kind === 'right') {
      if (edge.pressed) {
        // A reseat only moves the drag corner of a cast that is open now; one that lands after the cast
        // ended in this same step (a throw, then RMB up) must not open aim again.
        if (edge.reseat && tk.phase !== 'aim') return;
        if (tk.phase === 'idle') {
          if (!telekinesisOwned(state)) return;
          if (state.simTime < tk.readyAt) {
            if (this.bus) this.bus.emit('telekinesis:refused', { reason: 'recharging', readyAt: tk.readyAt });
            return;
          }
          this._enter(state, tk);
        }
        this._rightFrom = { x: edge.x, z: edge.z };
        this._rightPressedAt = Number.isFinite(state.simTime) ? state.simTime : null;
      } else if (tk.phase === 'aim' && this._rightFrom) {
        const box = telekinesisBox(this._rightFrom, edge);
        this._rightFrom = null;
        if (box) {
          if (tk.boxes.length < telekinesisMaxBoxes(state)) {
            tk.boxes.push(box);
            // Plates in a fresh box gather into the orbit hold instead of waiting in the
            // cast to be thrown with it (fh2-u-plate-orbit); everything else is unchanged.
            this._catchBox(state, tk, box);
            if (telekinesisHasColdGrip(state)) this._coldGrip(state, box);
            this._igniteBoxed(state, box);
          }
        } else if (tk.boxes.length === 0) {
          // No box and no drag: only a DELIBERATE hold throws the orbit (D4). A peek tap —
          // the press that opened aim, let go inside the tap hold — just leaves, keeps every
          // plate circling and spends no charge, exactly as a tap with nothing held always
          // did. Holding right mouse past TELEKINESIS_ORBIT_THROW_HOLD_S sim seconds is the
          // deliberate release: every earlier-cast plate throws toward the release point.
          const heldS = this._rightPressedAt != null && Number.isFinite(state.simTime)
            ? state.simTime - this._rightPressedAt : 0;
          if (heldS >= TELEKINESIS_ORBIT_THROW_HOLD_S) this._releaseOrbitTap(state, tk, edge);
          else this._leave(state, tk, 'tap');
        }
      }
    } else if (edge.kind === 'cancel') {
      this._rightFrom = null;
      this._rightPressedAt = null;
      tk.vectorFrom = null;
      if (tk.phase !== 'aim') return;
      // A cancel always ends the cast, boxes or none. The input system drops its right-button hold
      // when it sends a cancel, so no button is still down to keep aim open: staying in aim with the
      // boxes cleared was a stuck near-freeze until the window ran out.
      this._leave(state, tk, 'cancel');
    } else if (edge.kind === 'left' && tk.phase === 'aim') {
      if (edge.pressed) tk.vectorFrom = { x: edge.x, z: edge.z };
      else if (tk.vectorFrom) this._fire(state, tk, edge);
    }
  },

  // Cold Grip: a body inside a freshly closed box stops dead (a counter-impulse cancels its velocity) and
  // loses control (status_tumbling, the same fact the AI reads as decontrolled) for as long as it stays
  // boxed, then for TELEKINESIS_COLD_GRIP_S more seconds after the throw or the leave (_coldRelease).
  // tumbleStates ends a tumble when simTime reaches data.until, so the open-ended hold carries a far
  // 'until' and a long tick budget; the release re-stamps both to now + 2 s.
  _holdStatus(state, body, kernel, ticks, untilS) {
    const now = Number.isFinite(state.simTime) ? state.simTime : state.tick / 60;
    const runtime = ensureCombatant(state, body, kernel.catalog);
    // Cold Grip arrests translation only. Hand off the live rotation on
    // both edges, including a catch during the pilot's recovery roll.
    const spin = readTumbleStatus(state, body)?.data ?? body.data?.tumbleRecover;
    const data = { kind: 'weapon_tumble', source: 'cold_grip', startedAt: now, until: now + untilS };
    if (Number.isFinite(spin?.pitchAngle) && Number.isFinite(spin.rollAngle)) {
      data.pitchAngle = spin.pitchAngle;
      data.rollAngle = spin.rollAngle;
      data.pitchVel = spin.pitchVel;
      data.rollVel = spin.rollVel;
      data.tumbleDrag = spin.tumbleDrag;
      data.phase = 'over';
    }
    kernel.statuses.schedule(body, runtime, {
      id: 'status_tumbling', stacks: 1, durationTicks: ticks, applyTick: state.tick,
      data,
    }, { attackerId: state.playerId, actionId: null });
  },

  _coldRelease(state) {
    // The held ids live on the cast record (state.player.telekinesis.coldHeld), so a save and reload
    // while bodies are boxed still releases them. The field exists only while something is held.
    const tk = state && state.player && state.player.telekinesis;
    const held = tk && tk.coldHeld;
    if (!Array.isArray(held)) return;
    const kernel = this._kernel();
    if (kernel) {
      for (let i = 0; i < held.length; i++) {
        const body = state.entities && state.entities.get(held[i]);
        if (!body || body.alive === false || !this._sameCatch(body)) continue;
        this._holdStatus(state, body, kernel, Math.ceil(TELEKINESIS_COLD_GRIP_S * 60), TELEKINESIS_COLD_GRIP_S);
      }
    }
    delete tk.coldHeld;
  },

  // Prune before consuming release edges. A body that inherited a dead ship's
  // numeric id must never receive the old ship's immobilization on release.
  _pruneLostGrips(state, tk) {
    const held = tk.coldHeld;
    if (!held.length) return;
    for (let i = held.length - 1; i >= 0; i--) {
      const id = held[i];
      const body = state.entities.get(id);
      if (body && body.alive !== false && !body.dead && !body.removed
          && this._sameCatch(body)) continue;
      held.splice(i, 1);
    }
    if (!held.length && tk.phase === 'aim') this._leave(state, tk, 'interrupted');
  },

  _kernel() {
    const combat = this.registry && this.registry.get && this.registry.get('combat');
    return combat && combat.kernel && combat.kernel.statuses && combat.kernel.catalog ? combat.kernel : null;
  },

  _coldGrip(state, box) {
    const kernel = this._kernel();
    const tk = ensureTelekinesis(state);
    telekinesisBoxQuery(box, _query);
    queryPhysicalBodies(state, _query.center, _query.radius, this.helpers, _bodies, {
      collisionRadii: true,
      lightRows: this._lightLift(),
      contains: (body) => telekinesisBoxCatches(box, body),
    });
    for (let i = 0; i < _bodies.length; i++) {
      const body = _bodies[i];
      if (body._haul || !telekinesisEligible(body, state.playerId) || !this._sameCatch(body)) continue;
      // An orbiting plate is already held — by the orbit spring, not the cold grip.
      if (this._orbitHas(tk, body.id)) continue;
      const mass = Math.max(0, Number(body.mass) || 0);
      const vx = Number(body.vel && body.vel.x) || 0; const vz = Number(body.vel && body.vel.z) || 0;
      if (mass > 0 && Math.hypot(vx, vz) > 0.5) {
        _impulse.x = -vx * mass; _impulse.z = -vz * mass;
        const gripped = deliverPhysicalImpulseDetailed(state, body, _impulse, {
          kind: 'telekinesis', tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
          provenance: { actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick },
        }, _impulseOptions);
        if (gripped.accepted) creditTelekinesis(state, body, gripped, false);
      }
      if (kernel && body.type !== 'mine') {
        this._holdStatus(state, body, kernel, COLD_GRIP_BOXED_TICKS, COLD_GRIP_BOXED_S);
        if (!Array.isArray(tk.coldHeld)) tk.coldHeld = [];
        if (!tk.coldHeld.includes(body.id)) tk.coldHeld.push(body.id);
      }
    }
    _bodies.length = 0;
  },

  // Flame (fh2 tk-fire-freeze): a body a freshly closed box catches catches fire on entry, for
  // 3 s plus 2 s per Flame rank above 1, refreshed by each further box over it. Same status,
  // stacks (one) and attacker as a Flame gun hit; only the duration differs. No Flame, no work.
  // sustainedBurn: a refresh extends the one live burn's expiry (statuses owner path) instead of
  // stacking a second/third DoT packet on it — refreshed while boxed, never multiplied by boxes.
  // The status owner refuses the burn while cryo-locked and cryo clears it, so fire and freeze
  // cancel in the owner's rules, not here.
  _igniteBoxed(state, box) {
    const durationTicks = telekinesisFlameBurnTicks(state);
    if (!durationTicks) return;
    const kernel = this._kernel();
    if (!kernel) return;
    const tk = ensureTelekinesis(state);
    telekinesisBoxQuery(box, _query);
    queryPhysicalBodies(state, _query.center, _query.radius, this.helpers, _bodies, {
      collisionRadii: true,
      lightRows: this._lightLift(),
      contains: (body) => telekinesisBoxCatches(box, body),
    });
    for (let i = 0; i < _bodies.length; i++) {
      const body = _bodies[i];
      if (body._haul || !telekinesisEligible(body, state.playerId) || !this._sameCatch(body) || body.type === 'mine') continue;
      if (this._orbitHas(tk, body.id)) continue;
      const runtime = ensureCombatant(state, body, kernel.catalog);
      kernel.statuses.schedule(body, runtime, {
        id: TELEKINESIS_BURNING_STATUS_ID, stacks: 1, durationTicks,
      }, { attackerId: state.playerId, actionId: null, sustainedBurn: true });
    }
    _bodies.length = 0;
  },

  // Strong Mind 3 (fh2 tk-fire-freeze): a thrown body leaves cryo-locked, frozen through its
  // flight. applyCryoLock owns the lock's id, stacks and duration; the schedule is the same one
  // the volatile-cryo and tether-web emitters use, credited to the pilot. _coldRelease (run by
  // _leave right after the throw) still restamps the boxed hold on top.
  _freezeThrown(state, body, kernel) {
    const locked = applyCryoLock({
      vx: Number(body.vel && body.vel.x) || 0,
      vz: Number(body.vel && body.vel.z) || 0,
    }, 1);
    const runtime = ensureCombatant(state, body, kernel.catalog);
    kernel.statuses.schedule(body, runtime, {
      id: locked.statusId, stacks: locked.stacks, durationTicks: locked.durationTicks,
    }, { attackerId: state.playerId, actionId: null });
  },

  _enter(state, tk) {
    tk.phase = 'aim';
    tk.castSeq = (Number.isFinite(tk.castSeq) ? tk.castSeq : 0) + 1;
    tk.boxes.length = 0;
    tk.vectorFrom = null;
    tk.aimUntil = state.simTime + TELEKINESIS_AIM_WINDOW_S;
    this.timeEffects.set(TELEKINESIS_TIME_SOURCE, SLOW_REQUEST);
    if (!this.bus) return;
    this.bus.emit('bulletTime:start', { energy: 1, scale: TELEKINESIS_SCALE, easeMs: TELEKINESIS_EASE_IN_MS });
    this.bus.emit('audio:cue', { id: 'massline.bulletTimeIn' });
    this.bus.emit('telekinesis:enter', { aimUntil: tk.aimUntil });
    // The zoom kiss on entry is the camera's: render/feel.js listens for telekinesis:enter.
  },

  _leave(state, tk, reason) {
    const wasAim = tk.phase === 'aim';
    this._coldRelease(state);
    this._boxLives.clear();
    tk.phase = 'idle';
    tk.boxes.length = 0;
    tk.vectorFrom = null;
    tk.aimUntil = 0;
    this._rightFrom = null;
    this._rightPressedAt = null;
    this.timeEffects.clear(TELEKINESIS_TIME_SOURCE, { easeMs: TELEKINESIS_EASE_OUT_MS });
    if (wasAim && this.bus) {
      this.bus.emit('bulletTime:end', { energy: 1, reason, easeMs: TELEKINESIS_EASE_OUT_MS });
      this.bus.emit('audio:cue', { id: 'massline.bulletTimeOut' });
      this.bus.emit('telekinesis:end', { reason });
    }
  },

  // Throw everything the boxes catch. Ends aim whether or not anything was caught; the charge is
  // spent only when at least one body actually moved.
  _fire(state, tk, edge) {
    const player = state.entities.get(state.playerId);
    const drag = telekinesisDirection(tk.vectorFrom, edge);
    tk.vectorFrom = null;
    let sumX = 0, sumZ = 0;
    const boxes = tk.boxes;
    const level = tk.level;
    const seen = new Set();
    const salvo = [];
    const freezeKernel = telekinesisReleasesFrozen(state) ? this._kernel() : null;
    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b];
      telekinesisBoxQuery(box, _query);
      queryPhysicalBodies(state, _query.center, _query.radius, this.helpers, _bodies, {
        collisionRadii: true,
        lightRows: this._lightLift(),
        contains: (body) => telekinesisBoxCatches(box, body),
      });
      for (let i = 0; i < _bodies.length; i++) {
        const body = _bodies[i];
        if (seen.has(body.id)) continue;
        seen.add(body.id);
        if (body._haul) continue;
        if (!telekinesisEligible(body, state.playerId) || !telekinesisCatches(boxes, body)) continue;
        // A plate gathered into the orbit this cast is held, not thrown with the boxes.
        if (this._orbitHas(tk, body.id)) continue;
        if (!this._sameCatch(body)) continue;
        // Counted against the lift limit; tick -1 so Cold Grip does not read it as boxed this instant.
        if (body.data?.lightRow && !this._boxLives.has(body.id)) {
          this._boxLives.set(body.id, { body, generation: body.occupantGeneration, tick: -1 });
        }
        salvo.push(body);
        sumX += body.pos.x;
        sumZ += body.pos.z;
      }
    }
    _bodies.length = 0;
    // A box over any part of a haul throws the whole lump, one tick on, at its true weight.
    const haulCore = haulTouched(state, body => telekinesisCatches(boxes, body));
    const dir = drag || telekinesisPointDirection(edge, player?.pos,
      sumX + (haulCore?.pos.x ?? 0), sumZ + (haulCore?.pos.z ?? 0), salvo.length + (haulCore ? 1 : 0));
    if (!dir) return; // stay in aim
    for (let i = 0; i < salvo.length; i++) salvo[i] = salvoMember(player, salvo[i], dir);
    if (haulCore) {
      this._haulThrow = {
        coreId: haulCore.id,
        generation: haulCore.occupantGeneration ?? null,
        dir: { x: dir.x, z: dir.z },
        aim: { x: edge.x, z: edge.z },
        level, boxBudget: telekinesisBoxBudget(state),
        boxes: boxes.map(box => ({ x0: box.x0, z0: box.z0, x1: box.x1, z1: box.z1 })),
        tick: state.tick,
      };
      if (state.haul && state.haul.coreId === haulCore.id && !swarmPairLive(state.run, 'flail')) {
        this.registry?.get?.('tetherGameplay')?.letGo?.(state);
      }
    }
    // A throw gesture also releases the plates held from earlier casts, along the same aim
    // and charged to the same cast budget (the boxes when this cast drew any, otherwise the
    // reference box). Plates gathered by this very cast stay in orbit.
    const ids = this._launchSalvo(
      state, tk, dir, edge, boxes.length ? boxes : TELEKINESIS_ORBIT_THROW_BOXES, freezeKernel, salvo,
    );
    if (haulCore) ids.push(haulCore.id);
    const thrown = ids.length;
    if (ids.length > LAST_CAST_IDS_MAX) ids.length = LAST_CAST_IDS_MAX;
    tk.lastCast = {
      tick: state.tick,
      boxes: boxes.map((box) => ({ x0: box.x0, z0: box.z0, x1: box.x1, z1: box.z1 })),
      dir: { x: dir.x, z: dir.z },
      ids,
    };
    if (thrown > 0) tk.readyAt = state.simTime + telekinesisRechargeFor(state, level);
    if (this.bus) this.bus.emit('telekinesis:cast', { thrown, tick: state.tick, dir: tk.lastCast.dir });
    this._leave(state, tk, 'cast');
  },

  // --- Plate orbit (fh2-u-plate-orbit) ---------------------------------------------------
  // Plates boxed by a cast gather here instead of being thrown with it. Each entry is
  // { id, angle, cast }: the slot angle around the ship and the cast that gathered it (a
  // plate releases on a later cast's throw, never the cast that gathered it). The plates
  // themselves are ordinary bodies — the orbit is the hold spring below, never a graphic,
  // and a shot meets a plate through the ordinary projectile-body collision path.

  _orbitHas(tk, id) {
    return Array.isArray(tk?.orbit) && tk.orbit.some((entry) => entry && entry.id === id);
  },

  // The orbit stamp (D1/D2): set at capture, cleared on throw, release, death, splice and
  // every hard reset. Only a stamped plate blocks hostile fire and sheds hull.
  _stampOrbitPlate(state, body) {
    if (!body || !body.data) body.data = {};
    body.data.orbitHeld = true;
    body.data.orbitHeldBy = state.playerId;
    if (Number(body.hullMax) < TELEKINESIS_ORBIT_SEAM_PLATE_HULL) {
      body.hullMax = TELEKINESIS_ORBIT_SEAM_PLATE_HULL;
      body.hull = Math.max(Number(body.hull) || 0, TELEKINESIS_ORBIT_SEAM_PLATE_HULL);
    }
  },

  _clearOrbitStamp(state, body) {
    if (!body || !body.data || body.data.orbitHeldBy !== state.playerId) return;
    delete body.data.orbitHeld;
    delete body.data.orbitHeldBy;
  },

  // A save drops the telekinesis record wholesale (saveSystem serializePlayerRecord skips
  // 'telekinesis') but keeps entity data verbatim, and restore respawns each body under a
  // fresh occupant generation. A plate saved mid-orbit therefore returns stamped with no
  // orbit entry to reach it through — the generation-checked entry loop misses it forever
  // (a permanent projectile shield and sleep exemption on a loose body). A load
  // releases the hold, so retire any stamp this owner left behind.
  _retireStaleOrbitStamps(state) {
    const rows = state.entities && typeof state.entities.values === 'function'
      ? state.entities.values() : (state.entityList || []);
    for (const body of rows) {
      if (body && body.data && body.data.orbitHeld === true) {
        delete body.data.orbitHeld;
        delete body.data.orbitHeldBy;
      }
    }
  },

  _orbitHeldMass(state, tk) {
    let total = 0;
    for (const entry of tk.orbit || []) {
      const body = orbitBody(state, entry);
      if (body && body.alive !== false) total += Math.max(0, Number(body.mass) || 0);
    }
    return total;
  },

  // A box lifts no more light enemies than it can wake rocks in one query, counting the ones already lifted.
  _lightLift() {
    let lifted = 0;
    for (const { body } of this._boxLives.values()) if (body.data?.lightRow) lifted++;
    return PROMOTIONS_PER_TICK - lifted;
  },

  _sameCatch(body) {
    const captured = this._boxLives.get(body.id);
    return !captured || (captured.body === body && captured.generation === body.occupantGeneration);
  },

  // A cast owns the lives it actually caught. A fly-by over empty box
  // space or the replacement for a dead ship hasn't been gripped.
  forEachBoxedShip(visit) {
    const tk = this.state.player?.telekinesis;
    if (tk?.phase !== 'aim') return;
    for (const { body, generation } of this._boxLives.values()) {
      if (body.type === 'ship' && body.occupantGeneration === generation && this.state.entities.get(body.id) === body
          && telekinesisEligible(body, this.state.playerId) && telekinesisCatches(tk.boxes, body)) visit(body);
    }
  },

  _catchBox(state, tk, box) {
    if (!Array.isArray(tk.orbit)) tk.orbit = [];
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    telekinesisBoxQuery(box, _query);
    queryPhysicalBodies(state, _query.center, _query.radius, this.helpers, _bodies, {
      collisionRadii: true,
      lightRows: this._lightLift(),
      contains: (body) => telekinesisBoxCatches(box, body),
    });
    let heldMass = this._orbitHeldMass(state, tk);
    for (let i = 0; i < _bodies.length; i++) {
      const body = _bodies[i];
      if (body._haul || !telekinesisEligible(body, state.playerId) || !this._sameCatch(body)) continue;
      if (!this._boxLives.has(body.id)) {
        this._boxLives.set(body.id, { body, generation: body.occupantGeneration, tick: state.tick });
        if (body.type === 'mine') this.registry?.get?.('mines')?.handleMine(body);
      }
      if (tk.orbit.length >= TELEKINESIS_ORBIT_MAX_PLATES) continue;
      if (!telekinesisPlateBody(body, state.playerId)) continue;
      if (this._orbitHas(tk, body.id)) continue;
      // The mass budget (D5): the count cap alone let six 110-mass boss plates orbit. Past
      // the held-mass cap the plate stays loose and the refusal says why, in words.
      const plateMass = Math.max(0, Number(body.mass) || 0);
      if (heldMass + plateMass > TELEKINESIS_ORBIT_MAX_MASS) {
        if (this.bus) this.bus.emit('telekinesis:refused', {
          reason: 'orbit_mass_cap',
          message: 'Orbit full — that plate is too heavy to gather',
          heldMass, plateMass, cap: TELEKINESIS_ORBIT_MAX_MASS,
        });
        continue;
      }
      heldMass += plateMass;
      this._stampOrbitPlate(state, body);
      let angle = Math.atan2(
        (Number(body.pos.z) || 0) - (Number(player.pos.z) || 0),
        (Number(body.pos.x) || 0) - (Number(player.pos.x) || 0),
      );
      // Keep slots apart: two plates gathered off the same bearing do not stack on one slot.
      for (let guard = 0; guard < 16; guard++) {
        const clash = tk.orbit.some((entry) => {
          const d = Math.atan2(Math.sin(entry.angle - angle), Math.cos(entry.angle - angle));
          return Math.abs(d) < 0.45;
        });
        if (!clash) break;
        angle += 0.45;
      }
      tk.orbit.push({
        id: body.id, generation: body.occupantGeneration, angle, cast: tk.castSeq | 0,
      });
    }
    _bodies.length = 0;
  },

  // The kill owner calls while the original life, cargo and throw are still live.
  shatterOrbitPlate(body) {
    const { state, helpers } = this;
    const orbit = state.player.telekinesis?.orbit;
    const entry = orbit?.find(row => row.id === body.id && row.generation === body.occupantGeneration);
    if (!entry) return true;
    const admission = reserveFracture(state, 3, { removals: 1 });
    if (!admission) return false;
    const specs = [];
    const { x: px, z: pz } = body.pos;
    const plateRadius = Math.max(2, body.radius);
    const chipRadius = Math.max(1.6, plateRadius * 0.35);
    const chipMass = (body.physicsBody?.mass || body.mass) / 3;
    for (let i = 0; i < 3; i++) {
      const a = (Number(entry.angle) || 0) + (i * Math.PI * 2) / 3;
      const dx = Math.cos(a); const dz = Math.sin(a);
      specs.push({
        type: 'wreck',
        pos: { x: px + dx * plateRadius, z: pz + dz * plateRadius },
        vel: { x: dx * 18, z: dz * 18 },
        angVel: (i % 2 ? -1 : 1) * 1.4,
        radius: chipRadius,
        mass: chipMass,
        hull: 1, hullMax: 1,
        ttl: 60,
        collides: true,
        physicsBody: {
          schemaVersion: 1, shape: 'capsule', radius: chipRadius, mass: chipMass,
          inertiaY: 0.5 * chipMass * chipRadius * chipRadius, dynamic: true, material: 'debris', revision: 0,
        },
        data: {
          parentType: 'ship', kind: 'wreck', label: 'Plate Shards', scanLabel: 'Plate Shards',
          name: 'Plate Shards', plateShard: true, collisionTearOff: true, physicalBreakup: true,
          loot: [], salvagePool: { cmdty_scrap_metal: 1 }, salvageTimeLeft: 6,
        },
      });
    }
    const data = body.data;
    if (data.salvagePool) {
      for (const spec of specs) spec.data.salvagePool = {};
      specs[0].data.salvagePool = data.salvagePool;
      specs[0].data.salvageTimeLeft = data.salvageTimeLeft ?? 6;
    }
    // An uncut sealed lot travels on one durable chip, including through Continue.
    if (data.salvageLots?.some(lot => lot.qty > 0)) {
      const rack = specs[0];
      delete rack.ttl;
      rack.flags = { persistent: true };
      rack.homeSectorId = body.homeSectorId ?? data.homeSectorId;
      Object.assign(rack.data, { salvageLots: data.salvageLots, manifestId: data.manifestId,
        sourceVictimId: data.sourceVictimId, homeSectorId: rack.homeSectorId });
      stampCargoIdentity(rack.data, data);
    }
    balanceFracture(body, specs);
    return !!admission.commit(helpers, specs, pieces => {
      inheritFractureCredit(state, body, pieces);
      helpers.removeEntity(body.id, { reason: 'combat_killed' });
      this._clearOrbitStamp(state, body);
      orbit.splice(orbit.indexOf(entry), 1);
    });
  },

  _driveOrbit(state, tk, dt) {
    if (!Array.isArray(tk.orbit) || tk.orbit.length === 0) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || player.alive === false) return;
    const stepDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    const evidence = {
      kind: 'telekinesis', tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
      provenance: { actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick },
    };
    // Drop retired plates first,
    // then drive the survivors as ONE ring (D10): a single angular speed from the mean
    // mass, slots re-spaced toward even each tick, radius still reading mass.
    const alive = [];
    for (let i = tk.orbit.length - 1; i >= 0; i--) {
      const entry = tk.orbit[i];
      const body = orbitBody(state, entry);
      const hullDead = !!(body && Number.isFinite(body.hull) && body.hull <= 0);
      if (!body || body.alive === false || body.dead === true || body.removed === true || !body.pos || hullDead) {
        if (body) this._clearOrbitStamp(state, body);
        tk.orbit.splice(i, 1);
        continue;
      }
      alive.push({ entry, body });
    }
    if (alive.length === 0) return;
    const bodies = alive.map(({ body }) => body);
    const omega = telekinesisOrbitRingAngularSpeed(bodies);
    const meanMass = bodies.reduce((sum, b) => sum + Math.max(0, Number(b.mass) || 0), 0) / bodies.length;
    for (const { entry } of alive) {
      entry.angle = (Number.isFinite(entry.angle) ? entry.angle : 0) + omega * stepDt;
    }
    // Even spacing by rank: the lowest slot anchors, every other plate eases toward its
    // even slot (2.5/s) — offsets survive, laps no longer cluster the ring.
    if (alive.length > 1) {
      const byAngle = [...alive].sort((a, b) => a.entry.angle - b.entry.angle);
      const anchor = byAngle[0].entry.angle;
      const step = (Math.PI * 2) / alive.length;
      const gain = Math.min(1, 2.5 * stepDt);
      for (let rank = 0; rank < byAngle.length; rank++) {
        const entry = byAngle[rank].entry;
        const target = anchor + rank * step;
        let delta = target - entry.angle;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        entry.angle += delta * gain;
      }
    }
    for (const { entry, body } of alive) {
      telekinesisOrbitDesiredVelocity({
        playerPos: player.pos, playerVel: player.vel, platePos: body.pos,
        angle: entry.angle, omega,
        radius: telekinesisOrbitRadiusFor(body, meanMass),
      }, _desiredVelocity);
      const mass = Math.max(0, Number(body.mass) || 0);
      if (mass <= 0) continue;
      _impulse.x = (_desiredVelocity.x - (Number(body.vel && body.vel.x) || 0)) * mass;
      _impulse.z = (_desiredVelocity.z - (Number(body.vel && body.vel.z) || 0)) * mass;
      if (Math.hypot(_impulse.x, _impulse.z) > 0) {
        _orbitImpulseOptions.dt = stepDt;
        deliverPhysicalImpulseDetailed(state, body, _impulse, evidence, _orbitImpulseOptions);
      }
    }
  },

  // One cast, one ordering and one impulse per life, including plates from
  // previous casts. A newly caught plate stays in orbit for the next throw.
  _launchSalvo(state, tk, dir, aim, boxes, freezeKernel, salvo = []) {
    const pilot = state.entities.get(state.playerId);
    for (const entry of tk.orbit) {
      if (!entry || entry.cast >= tk.castSeq) continue;
      const body = orbitBody(state, entry);
      if (!telekinesisPlateBody(body, state.playerId) || body.hull <= 0) continue;
      salvo.push(salvoMember(pilot, body, dir, true));
    }
    salvo.sort(compareSalvoMembers);
    // Only a release carries an aim. Orbit steering and Cold Grip queue the same
    // impulse kind. A facing-only release has no point to range against.
    const throwAim = aim ? { x: aim.x, z: aim.z } : null;
    const evidence = {
      kind: 'telekinesis', tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
      provenance: { actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick, throwAim },
    };
    const ids = [];
    let blocked = false;
    const weightless = hasRelic(state, 'relic_counterweight');
    const boxBudget = boxes === TELEKINESIS_ORBIT_THROW_BOXES ? 1 : telekinesisBoxBudget(state);
    for (const { body, generation, orbit, lateral } of salvo) {
      if (state.entities.get(body.id) !== body || body.occupantGeneration !== generation
        || !telekinesisEligible(body, state.playerId)) continue;
      // Live ordnance always starts where it actually is, including behind the
      // pilot. It gets neither the plate shield nor an artificial safe launch.
      const mine = body.type === 'mine';
      const offset = mine ? 0 : throwClearanceOffset(state, pilot, body, dir, lateral, _clearanceBodies);
      if (offset == null) { blocked = true; continue; }
      const stopping = this._boxLives.get(body.id)?.tick === state.tick && telekinesisHasColdGrip(state);
      const launch = !stopping && (salvo.length > 1 || orbit || mine) ? salvoImpulse : telekinesisImpulse;
      launch(tk.level, boxes, body, dir, _impulse, weightless, boxBudget);
      const delivery = deliverPhysicalImpulseDetailed(state, body, _impulse, evidence, _impulseOptions);
      if (!delivery.accepted) continue;
      if (offset > 0) {
        body.pos.x += dir.x * offset;
        body.pos.z += dir.z * offset;
        this.registry?.get?.('physics')?._sg02?.resyncEntityPose?.(body);
      }
      if (orbit) {
        this._clearOrbitStamp(state, body);
        body.data.orbitThrownUntil = (Number(state.simTime) || 0) + TELEKINESIS_ORBIT_OWNER_PASS_S;
        const slot = tk.orbit.findIndex(entry => entry.id === body.id);
        if (slot >= 0) tk.orbit.splice(slot, 1);
      }
      creditTelekinesis(state, body, delivery, !mine);
      if (body.type === 'ship' || body.type === 'drone') {
        publishHitstunImpulse(this.bus, {
          source: 'weapon', victimId: body.id, attackerId: state.playerId,
          attackerMass: pilot.physicsBody?.mass ?? pilot.mass, victimMass: body.physicsBody?.mass ?? body.mass,
          deltaV: delivery.deltaV, dirX: dir.x, dirZ: dir.z,
          hitSide: signedHitSide(body, dir, { pos: pilot.pos }, body.id),
          provenance: { ...evidence.provenance, appliedTick: state.tick }, tick: state.tick,
        });
      }
      if (mine) this.registry?.get?.('mines')?.handleMine(body, true);
      else {
        stampPlayerThrow(state, body);
        if (!orbit && isSwarmRun(state.run) && state.player.tether?.targetId === body.id)
          this._throwLine(state, body);
        if (freezeKernel) this._freezeThrown(state, body, freezeKernel);
      }
      ids.push(body.id);
    }
    if (blocked) this.bus?.emit('telekinesis:refused', {
      reason: 'blocked_exit', message: 'No clear throw past your hull. Aim to one side.',
    });
    return ids;
  },

  // A lone catch never enters the compound haul path. Keep the same bargain
  // on an accepted box throw. F still owns a deliberate cut on this frame.
  _throwLine(state, body) {
    const t = state.player.tether, actions = state.input?.actions;
    if (!t.active || actions?.tetherFire || actions?.tetherCut || actions?.massline?.cut) return;
    const joint = this._kernel()?.attachments?.get(t.attachmentId);
    if (joint?.state !== 'active' || joint.ownerId !== state.playerId || joint.targetId !== body.id
      || (joint.targetGeneration != null && joint.targetGeneration !== body.occupantGeneration)) return;
    if (swarmPairLive(state.run, 'flail')) this.bus?.emit('swarm:pair', { id: 'flail', x: body.pos.x, z: body.pos.z });
    else this.registry.get('tetherGameplay')?.letGo(state);
  },

  // The deliberate right-mouse HOLD release with no box (D4): orbit release toward the
  // release point (or the ship's facing) when plates from an earlier cast are held; plain
  // leave otherwise. A tap never reaches here — see the hold gate in _edge.
  _releaseOrbitTap(state, tk, edge) {
    const held = Array.isArray(tk.orbit)
      ? tk.orbit.some((entry) => entry && (entry.cast | 0) < (tk.castSeq | 0))
      : false;
    const player = state.entities && state.entities.get(state.playerId);
    if (!held || !player || !player.pos) {
      this._leave(state, tk, 'tap');
      return;
    }
    const rot = Number(player.rot) || 0;
    const dir = telekinesisDirection(player.pos, edge, { x: Math.cos(rot), z: Math.sin(rot) });
    if (!dir) {
      this._leave(state, tk, 'tap');
      return;
    }
    const freezeKernel = telekinesisReleasesFrozen(state) ? this._kernel() : null;
    const aim = Math.hypot(edge.x - player.pos.x, edge.z - player.pos.z) >= TELEKINESIS_MIN_EDGE_WU ? edge : null;
    const ids = this._launchSalvo(state, tk, dir, aim, TELEKINESIS_ORBIT_THROW_BOXES, freezeKernel);
    tk.lastCast = {
      tick: state.tick, boxes: [], dir: { x: dir.x, z: dir.z }, ids,
    };
    if (ids.length > 0) tk.readyAt = state.simTime + telekinesisRechargeFor(state, tk.level);
    if (this.bus) this.bus.emit('telekinesis:cast', { thrown: ids.length, tick: state.tick, dir: tk.lastCast.dir });
    this._leave(state, tk, 'tap');
  },

  // Drop aim without needing a live flight state (mode change, dock, death, restore).
  _hardReset(refill) {
    this._rightFrom = null;
    this._rightPressedAt = null;
    this._haulThrow = null;
    const state = this.state;
    if (state) this._coldRelease(state);
    this._boxLives?.clear();
    if (!state) return;
    const tk = state.player && state.player.telekinesis;
    const wasAim = !!(tk && tk.phase === 'aim');
    if (tk && typeof tk === 'object') {
      tk.phase = 'idle';
      if (Array.isArray(tk.boxes)) tk.boxes.length = 0;
      // Death, dock, mode change and restore release the plate hold: the plates stay in the
      // world as loose bodies with whatever velocity they last held, and no id outlives them.
      // Their orbit stamps clear with the hold (D1/D2): a restored or docked plate is loose
      // wreckage again, never a stale shield.
      if (Array.isArray(tk.orbit)) {
        for (const entry of tk.orbit) {
          const body = orbitBody(state, entry);
          if (body) this._clearOrbitStamp(state, body);
        }
        tk.orbit.length = 0;
      }
      tk.vectorFrom = null;
      tk.aimUntil = 0;
      if (refill) { tk.readyAt = 0; tk.lastCast = null; }
    }
    if (this.timeEffects) this.timeEffects.clear(TELEKINESIS_TIME_SOURCE, { easeMs: TELEKINESIS_EASE_OUT_MS });
    if (wasAim && this.bus) {
      this.bus.emit('bulletTime:end', { energy: 1, reason: 'reset', easeMs: TELEKINESIS_EASE_OUT_MS });
      this.bus.emit('telekinesis:end', { reason: 'reset' });
    }
  },
};
