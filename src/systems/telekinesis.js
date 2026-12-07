// Telekinesis on the right mouse button (owner's main feature, 2026-12-07).
//
// RMB eases the world into deep slow time. RMB drags lay up to four lit boxes; an LMB drag sets a
// direction; releasing LMB throws everything the boxes catch along it, with one budget per cast
// spread over the total box area (src/data/telekinesis.js is the rulebook; render and HUD call the
// SAME pure functions, so what lights up is what gets thrown).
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
import { createTimeEffects, normalizeGameSpeed, GAME_SPEED_TIME_SOURCE } from '../core/timeEffects.js';
import { publishAimLead } from '../combat/aimPoint.js';
import { queryPhysicalBodies, deliverPhysicalImpulseDetailed } from '../combat/physicalEffects.js';
import { momentDetector } from './momentDetector.js';
import {
  TELEKINESIS_TIME_SOURCE, TELEKINESIS_SCALE, TELEKINESIS_EASE_IN_MS, TELEKINESIS_EASE_OUT_MS,
  TELEKINESIS_AIM_WINDOW_S, TELEKINESIS_MAX_BOXES,
  telekinesisOwned, telekinesisBox, telekinesisBoxQuery, telekinesisBoxCatches, telekinesisCatches,
  telekinesisEligible, telekinesisDirection, telekinesisImpulse, telekinesisRechargeS,
} from '../data/telekinesis.js';

const LAST_CAST_IDS_MAX = 32;
const SLOW_REQUEST = Object.freeze({
  scale: TELEKINESIS_SCALE, easeMs: TELEKINESIS_EASE_IN_MS, releaseEaseMs: TELEKINESIS_EASE_OUT_MS,
});

const _query = { center: { x: 0, z: 0 }, radius: 0 };
const _bodies = [];
const _impulse = { x: 0, z: 0 };
const _impulseOptions = { scaleEnvironment: false };

export function createTelekinesisState() {
  return { phase: 'idle', boxes: [], level: 1, readyAt: 0, aimUntil: 0, vectorFrom: null, lastCast: null };
}

function ensureTelekinesis(state) {
  const player = state.player;
  if (!player) return null;
  const tk = player.telekinesis;
  if (!tk || typeof tk !== 'object' || !Array.isArray(tk.boxes)) {
    player.telekinesis = createTelekinesisState();
  }
  return player.telekinesis;
}

/** Telekinesis level: 1 plus owned level nodes (the Powers-branch nodes land with wave 2). */
export function telekinesisLevel() {
  return 1;
}

export const telekinesis = {
  id: 'telekinesis',
  name: 'telekinesis',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.timeEffects = ctx.timeEffects || createTimeEffects(ctx.state);
    this._gameSpeedApplied = null;
    this._rightFrom = null;
    this._enteringPress = false;
    this._moments = Object.create(momentDetector);
    this._moments.init(ctx);
    this._unsubs = [];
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
    // The one lead, mirrored for the HUD, radar and reticle (combat/aimPoint.js). Runs every flight tick.
    if (state.mode === 'flight') publishAimLead(state);

    const tk = ensureTelekinesis(state);
    if (!tk) return;
    tk.level = telekinesisLevel(state);
    const edges = state.input && state.input.telekinesisEdges;
    if (!this._flightLive(state)) {
      if (tk.phase === 'aim') this._leave(state, tk, 'interrupted');
      return;
    }
    if (Array.isArray(edges)) {
      for (let i = 0; i < edges.length; i++) this._edge(state, tk, edges[i]);
    }
    if (tk.phase === 'aim' && state.simTime >= tk.aimUntil) this._leave(state, tk, 'window');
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
        if (tk.phase === 'idle') {
          if (!telekinesisOwned(state)) return;
          if (state.simTime < tk.readyAt) {
            if (this.bus) this.bus.emit('telekinesis:refused', { reason: 'recharging', readyAt: tk.readyAt });
            return;
          }
          this._enter(state, tk);
          this._enteringPress = true;
        } else this._enteringPress = false;
        this._rightFrom = { x: edge.x, z: edge.z };
      } else if (tk.phase === 'aim' && this._rightFrom) {
        const box = telekinesisBox(this._rightFrom, edge);
        this._rightFrom = null;
        if (box) {
          if (tk.boxes.length < TELEKINESIS_MAX_BOXES) tk.boxes.push(box);
        } else if (tk.boxes.length === 0 && !this._enteringPress) {
          // A tap with nothing lit leaves. The tap that ENTERED aim does not: click once to
          // start, then drag.
          this._leave(state, tk, 'tap');
        }
        this._enteringPress = false;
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

  _enter(state, tk) {
    tk.phase = 'aim';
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
    tk.phase = 'idle';
    tk.boxes.length = 0;
    tk.vectorFrom = null;
    tk.aimUntil = 0;
    this._rightFrom = null;
    this._enteringPress = false;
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
        telekinesisImpulse(level, boxes, body, dir, _impulse);
        const delivery = deliverPhysicalImpulseDetailed(state, body, _impulse, evidence, _impulseOptions);
        if (!delivery.accepted) continue;
        thrown++;
        if (ids.length < LAST_CAST_IDS_MAX) ids.push(body.id);
      }
    }
    _bodies.length = 0;
    tk.lastCast = {
      tick: state.tick,
      boxes: boxes.map((box) => ({ x0: box.x0, z0: box.z0, x1: box.x1, z1: box.z1 })),
      dir: { x: dir.x, z: dir.z },
      ids,
    };
    if (thrown > 0) tk.readyAt = state.simTime + telekinesisRechargeS(level);
    if (this.bus) this.bus.emit('telekinesis:cast', { thrown, tick: state.tick, dir: tk.lastCast.dir });
    this._leave(state, tk, 'cast');
  },

  // Drop aim without needing a live flight state (mode change, dock, death, restore).
  _hardReset(refill) {
    this._rightFrom = null;
    this._enteringPress = false;
    const state = this.state;
    if (!state) return;
    const tk = state.player && state.player.telekinesis;
    const wasAim = !!(tk && tk.phase === 'aim');
    if (tk && typeof tk === 'object') {
      tk.phase = 'idle';
      if (Array.isArray(tk.boxes)) tk.boxes.length = 0;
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
