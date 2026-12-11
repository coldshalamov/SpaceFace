// Telekinesis on the right mouse button (owner's main feature, 2026-12-07).
//
// RMB eases the world into deep slow time. RMB drags lay up to four lit boxes; an LMB drag sets a
// direction; releasing LMB throws everything the boxes catch along it, with one budget per cast
// spread over the total box area (src/data/telekinesis.js is the rulebook; render and HUD call the
// SAME pure functions, so what lights up is what gets thrown). Kill plates caught by a box
// instead gather into an orbit hold (up to six, fixed radius, mass-scaled angular speed —
// src/data/telekinesis.js) and ride the cast's throw gesture, or a right-mouse tap, out
// toward the aim on a later cast: defence is the next attack.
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
import { stampThrownCarry } from './collisionConsequences.js';
import { createTimeEffects, normalizeGameSpeed, GAME_SPEED_TIME_SOURCE } from '../core/timeEffects.js';
import { queryPhysicalBodies, deliverPhysicalImpulseDetailed } from '../combat/physicalEffects.js';
import { ensureCombatant } from '../combat/runtime.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { momentDetector } from './momentDetector.js';
import {
  TELEKINESIS_TIME_SOURCE, TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS,
  TELEKINESIS_AIM_WINDOW_S, TELEKINESIS_COLD_GRIP_S, TELEKINESIS_BURNING_STATUS_ID,
  TELEKINESIS_ORBIT_MAX_PLATES, TELEKINESIS_ORBIT_THROW_BOXES,
  telekinesisHasColdGrip, telekinesisMaxBoxes, telekinesisLevelFor, telekinesisRechargeFor,
  telekinesisFlameBurnTicks, telekinesisReleasesFrozen,
  telekinesisOwned, telekinesisBox, telekinesisBoxQuery, telekinesisBoxCatches, telekinesisCatches,
  telekinesisEligible, telekinesisDirection, telekinesisImpulse, telekinesisRechargeS,
  telekinesisPlateBody, telekinesisOrbitAngularSpeed, telekinesisOrbitDesiredVelocity,
} from '../data/telekinesis.js';
import { applyCryoLock } from '../combat/cryoLock.js';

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
const _impulse = { x: 0, z: 0 };
const _desiredVelocity = { x: 0, z: 0 };
const _impulseOptions = { scaleEnvironment: false };
// The orbit hold is a continuous spring, not a one-off shove: per-tick impulses toward the
// slot velocity ride the continuous delivery lane the force fields use.
const _orbitImpulseOptions = { scaleEnvironment: false, continuous: true };

// Every telekinesis verb (hold, throw, shove, box) credits the hull to the pilot in the one impulse-provenance
// record the rope and the guns write, so the machines and the kill credit read a TK-moved hull as the player's.
function creditTelekinesis(state, body, impulse) {
  recordImpulseProvenance(body, {
    actorId: state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: state.tick | 0,
    magnitude: Math.hypot(impulse.x, impulse.z),
  });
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
    this._rightFrom = null;
    this._moments = Object.create(momentDetector);
    this._moments.init(ctx);
    this._unsubs = [];
    if (this.bus && typeof this.bus.on === 'function') this._unsubs.push(bindFirstHourVerbs(this.bus, this.state));
    if (!this.bus || typeof this.bus.on !== 'function') return;
    // A restore, new game, death, dock or leaving flight must never leave a slow-time request
    // behind (a mode-scoped system stops getting update() when the mode changes, so this is
    // event-driven, not polled). Load and run start also refill the charge.
    const reset = (refill) => () => this._hardReset(refill);
    for (const event of ['save:restoring', 'save:loaded', 'game:started', 'game:newGame', 'run:started',
      'run:transitioned', 'run:ended', 'game:exitToMenu', 'dock:docked', 'player:death',
      'sector:exit', 'jump:chargeStart']) {
      this._unsubs.push(this.bus.on(event, reset(event === 'save:loaded' || event === 'game:started'
        || event === 'game:newGame' || event === 'run:started')));
    }
    this._unsubs.push(this.bus.on('mode:changed', ({ mode } = {}) => {
      if (mode !== 'flight') this._hardReset(false);
    }));
  },

  destroy() {
    if (this._moments) this._moments.destroy();
    this._moments = null;
    this._hardReset(false);
    for (const off of this._unsubs || []) { if (typeof off === 'function') off(); }
    this._unsubs = [];
  },

  update(dt, state) {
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
      } else if (tk.phase === 'aim' && this._rightFrom) {
        const box = telekinesisBox(this._rightFrom, edge);
        this._rightFrom = null;
        if (box) {
          if (tk.boxes.length < telekinesisMaxBoxes(state)) {
            tk.boxes.push(box);
            // Plates in a fresh box gather into the orbit hold instead of waiting in the
            // cast to be thrown with it (fh2-u-plate-orbit); everything else is unchanged.
            this._captureOrbitPlates(state, tk, box);
            if (telekinesisHasColdGrip(state)) this._coldGrip(state, box);
            this._igniteBoxed(state, box);
          }
        } else if (tk.boxes.length === 0) {
          // A tap with no box and no drag leaves at once, the tap that opened aim included: hold and
          // drag to cast, so aim is never left open at the crawl with nothing to do. With plates
          // held from an earlier cast, the same tap is the release: every orbiting plate throws
          // toward the tap point (or the ship's facing), spending the cast charge like any throw.
          this._releaseOrbitTap(state, tk, edge);
        }
      }
    } else if (edge.kind === 'cancel') {
      this._rightFrom = null;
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
    kernel.statuses.schedule(body, runtime, {
      id: 'status_tumbling', stacks: 1, durationTicks: ticks, applyTick: state.tick,
      data: { kind: 'weapon_tumble', startedAt: now, until: now + untilS },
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
        if (!body || body.alive === false) continue;
        this._holdStatus(state, body, kernel, Math.ceil(TELEKINESIS_COLD_GRIP_S * 60), TELEKINESIS_COLD_GRIP_S);
      }
    }
    delete tk.coldHeld;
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
      contains: (body) => telekinesisBoxCatches(box, body),
    });
    for (let i = 0; i < _bodies.length; i++) {
      const body = _bodies[i];
      if (!telekinesisEligible(body, state.playerId)) continue;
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
        if (gripped.accepted) creditTelekinesis(state, body, _impulse);
      }
      if (kernel) {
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
      contains: (body) => telekinesisBoxCatches(box, body),
    });
    for (let i = 0; i < _bodies.length; i++) {
      const body = _bodies[i];
      if (!telekinesisEligible(body, state.playerId)) continue;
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
    tk.phase = 'idle';
    tk.boxes.length = 0;
    tk.vectorFrom = null;
    tk.aimUntil = 0;
    this._rightFrom = null;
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
    const fallback = player && player.pos ? { x: edge.x - player.pos.x, z: edge.z - player.pos.z } : null;
    const dir = telekinesisDirection(tk.vectorFrom, edge, fallback);
    tk.vectorFrom = null;
    if (!dir) return; // nothing aimable: stay in aim
    const boxes = tk.boxes;
    const level = tk.level;
    const seen = new Set();
    const ids = [];
    let thrown = 0;
    const evidence = {
      kind: 'telekinesis', tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
      provenance: { actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick },
    };
    const freezeKernel = telekinesisReleasesFrozen(state) ? this._kernel() : null;
    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b];
      telekinesisBoxQuery(box, _query);
      queryPhysicalBodies(state, _query.center, _query.radius, this.helpers, _bodies, {
        collisionRadii: true,
        contains: (body) => telekinesisBoxCatches(box, body),
      });
      for (let i = 0; i < _bodies.length; i++) {
        const body = _bodies[i];
        if (seen.has(body.id)) continue;
        seen.add(body.id);
        if (!telekinesisEligible(body, state.playerId) || !telekinesisCatches(boxes, body)) continue;
        // A plate gathered into the orbit this cast is held, not thrown with the boxes.
        if (this._orbitHas(tk, body.id)) continue;
        telekinesisImpulse(level, boxes, body, dir, _impulse);
        const delivery = deliverPhysicalImpulseDetailed(state, body, _impulse, evidence, _impulseOptions);
        if (!delivery.accepted) continue;
        creditTelekinesis(state, body, _impulse);
        stampThrownCarry(state, body);
        if (freezeKernel) this._freezeThrown(state, body, freezeKernel);
        thrown++;
        if (ids.length < LAST_CAST_IDS_MAX) ids.push(body.id);
      }
    }
    _bodies.length = 0;
    // A throw gesture also releases the plates held from earlier casts, along the same aim
    // and charged to the same cast budget (the boxes when this cast drew any, otherwise the
    // reference box). Plates gathered by this very cast stay in orbit.
    const orbitIds = this._throwOrbitPlates(
      state, tk, dir, boxes.length ? boxes : TELEKINESIS_ORBIT_THROW_BOXES, freezeKernel,
    );
    thrown += orbitIds.length;
    for (const id of orbitIds) if (ids.length < LAST_CAST_IDS_MAX) ids.push(id);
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

  _captureOrbitPlates(state, tk, box) {
    if (!Array.isArray(tk.orbit)) tk.orbit = [];
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    telekinesisBoxQuery(box, _query);
    queryPhysicalBodies(state, _query.center, _query.radius, this.helpers, _bodies, {
      collisionRadii: true,
      contains: (body) => telekinesisBoxCatches(box, body),
    });
    for (let i = 0; i < _bodies.length; i++) {
      if (tk.orbit.length >= TELEKINESIS_ORBIT_MAX_PLATES) break;
      const body = _bodies[i];
      if (!telekinesisPlateBody(body, state.playerId)) continue;
      if (this._orbitHas(tk, body.id)) continue;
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
      tk.orbit.push({ id: body.id, angle, cast: tk.castSeq | 0 });
    }
    _bodies.length = 0;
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
    for (let i = tk.orbit.length - 1; i >= 0; i--) {
      const entry = tk.orbit[i];
      const body = entry && state.entities && state.entities.get(entry.id);
      // A plate that died, shattered or left the world drops out of the hold silently;
      // its body (or its absence) is the ordinary loose-debris outcome, never an orphan id.
      if (!body || body.alive === false || body.dead === true || body.removed === true || !body.pos
        || (Number.isFinite(body.hull) && body.hull <= 0)) {
        tk.orbit.splice(i, 1);
        continue;
      }
      const omega = telekinesisOrbitAngularSpeed(body);
      entry.angle = (Number.isFinite(entry.angle) ? entry.angle : 0) + omega * stepDt;
      telekinesisOrbitDesiredVelocity({
        playerPos: player.pos, playerVel: player.vel, platePos: body.pos,
        angle: entry.angle, omega,
      }, _desiredVelocity);
      const mass = Math.max(0, Number(body.mass) || 0);
      if (mass <= 0) continue;
      _impulse.x = (_desiredVelocity.x - (Number(body.vel && body.vel.x) || 0)) * mass;
      _impulse.z = (_desiredVelocity.z - (Number(body.vel && body.vel.z) || 0)) * mass;
      if (Math.hypot(_impulse.x, _impulse.z) <= 0) continue;
      _orbitImpulseOptions.dt = stepDt;
      deliverPhysicalImpulseDetailed(state, body, _impulse, evidence, _orbitImpulseOptions);
    }
  },

  // Throw every plate held from an earlier cast along `dir`, charged to `boxes` through the
  // ordinary cast impulse, credited and carried exactly like a boxed throw. Plates gathered
  // by the current cast stay held. Returns the ids actually thrown.
  _throwOrbitPlates(state, tk, dir, boxes, freezeKernel) {
    if (!Array.isArray(tk.orbit) || tk.orbit.length === 0) return [];
    const castSeq = tk.castSeq | 0;
    const releasable = tk.orbit.filter((entry) => entry && (entry.cast | 0) < castSeq);
    if (releasable.length === 0) return [];
    tk.orbit = tk.orbit.filter((entry) => entry && (entry.cast | 0) >= castSeq);
    const evidence = {
      kind: 'telekinesis', tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
      provenance: { actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick },
    };
    const ids = [];
    for (const entry of releasable) {
      const body = state.entities && state.entities.get(entry.id);
      if (!body || !telekinesisPlateBody(body, state.playerId)) continue;
      telekinesisImpulse(tk.level, boxes, body, dir, _impulse);
      const delivery = deliverPhysicalImpulseDetailed(state, body, _impulse, evidence, _impulseOptions);
      if (!delivery.accepted) continue;
      creditTelekinesis(state, body, _impulse);
      stampThrownCarry(state, body);
      if (freezeKernel) this._freezeThrown(state, body, freezeKernel);
      ids.push(body.id);
    }
    return ids;
  },

  // The right-mouse tap with no box: plain leave when nothing is held, orbit release toward
  // the tap point (or the ship's facing) when plates from an earlier cast are held.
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
    const ids = this._throwOrbitPlates(state, tk, dir, TELEKINESIS_ORBIT_THROW_BOXES, freezeKernel);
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
    const state = this.state;
    if (state) this._coldRelease(state);
    if (!state) return;
    const tk = state.player && state.player.telekinesis;
    const wasAim = !!(tk && tk.phase === 'aim');
    if (tk && typeof tk === 'object') {
      tk.phase = 'idle';
      if (Array.isArray(tk.boxes)) tk.boxes.length = 0;
      // Death, dock, mode change and restore release the plate hold: the plates stay in the
      // world as loose bodies with whatever velocity they last held, and no id outlives them.
      if (Array.isArray(tk.orbit)) tk.orbit.length = 0;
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
