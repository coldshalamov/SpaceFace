// Swarm event director (SWARM_PROGRAM S4) — the semi-curated layer of the swarm armory.
//
// Arms on run:waveStarted during 'active': the card is read off the seeded event tables
// (src/data/swarmEvents.js), telegraphed through the one-voice `alert` seam, then spent through
// the shipped seams only — fields.updateExternal to run an installed field hot, a temporary
// registerEnvironmental for pulse fields, mines:placeRequest for a drift (its own owner cap is
// the bound), and one helpers.spawnEntity pickup for the supply pod. No entity writes, no
// direct state mutation — the room stays the writer.
//
// The telegraph is a WAGER, not ambient pressure. While the windup runs, the card's own
// `wager` terms ride `swarm:eventTelegraphed` (deadlineAt is the fire line — one clock);
// the deck adapter answers on `swarm:eventVerdict`. ENGAGE fires the event as authored and
// pays the stated bounty score; REFUSE stands the room down — pressure and payout both
// forfeit. An unanswered card resolves to its authored `wager.timeout` — every shipped
// telegraph declares the event as already inbound, so they all read 'accept' (opt-out).
//
// This file deliberately registers no manifest slot of its own. The director is hosted by
// survivalArena — it already ticks at the exact slot this work needs ("Arena toys intercept
// shots and update field strengths before fields and physics resolve this tick"), and
// survivalArena owns the installed-field ledger the surge kind needs to reach. Field slots,
// mine caps and the teardown on rearm/ended are inherited, not re-declared.

import { mulberry32 } from '../core/rng.js';
import { finiteWholePickupAmount } from '../core/pickupAcceptance.js';
import { countOwnerMines, MINE_OWNER_CAP } from './mines.js';
import { gateBearing } from './waveMaterialization.js';
import { swarmEventFor, swarmMinorEventFor, SWARM_EVENT_BY_ID } from '../data/swarmEvents.js';

export const SWARM_EVENT_FIELD_ID = 'swarm_event_field';
export const SWARM_EVENT_MINE_OWNER = 'survival-arena';
export const SWARM_EVENT_POD_KIND = 'swarm_supply_pod';
/** Seconds a pod rides before the ordinary despawn sweep takes it — matches the repair cell. */
export const SWARM_EVENT_POD_TTL_S = 18;
/** The award reason the bounty score pays under — one receipt the earn line can read. */
export const SWARM_EVENT_BOUNTY_REASON = 'swarm:eventBounty';

const TAU = Math.PI * 2;

/**
 * The wager terms a card lays, normalized. `timeout` is the default an unanswered wager
 * resolves to at the fire line — read off the card's own data so the framing stays authored.
 * A malformed/missing timeout reads 'refuse': an event that cannot state its default must
 * not impose itself on the player.
 */
export function swarmEventWager(event) {
  const wager = event && event.wager;
  if (!wager || typeof wager !== 'object') return null;
  return {
    score: Number.isFinite(wager.score) ? Math.round(wager.score) : 0,
    timeout: wager.timeout === 'accept' ? 'accept' : 'refuse',
  };
}

function simTimeOf(state) {
  return state && Number.isFinite(state.simTime) ? state.simTime : 0;
}

function liveSwarmRun(state) {
  const run = state && state.run;
  if (!run || typeof run !== 'object') return null;
  if (run.kind !== 'survival' || run.ruleset !== 'swarm') return null;
  return run;
}

function playerPosOf(state) {
  if (!state || state.playerId == null || !state.entities) return null;
  const entity = typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  const pos = entity && entity.pos;
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? { x: pos.x, z: pos.z } : null;
}

/**
 * The frame a pulse field or mine drift needs: the fight's anchor and the bearings the room
 * install already used. `lane` is the arrival gate's bearing, `across` the perpendicular the
 * sweep rides, `spin` the room's own bearing — reproducing planArenaInstall's stream so a field
 * named 'spin' lands where the room's lean already put it.
 */
export function swarmEventFrame({ at, laneGate, seed, wave } = {}) {
  const anchor = at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: at.x, z: at.z } : { x: 0, z: 0 };
  const rng = mulberry32(((seed >>> 0) || 1) ^ Math.imul((Number(wave) || 0) + 1, 0x9e3779b9));
  const spin = rng() * TAU;
  const lane = gateBearing(laneGate);
  const across = rng() < 0.5 ? { x: -lane.z, z: lane.x } : { x: lane.z, z: -lane.x };
  return { at: anchor, lane, across, spin: { x: Math.cos(spin), z: Math.sin(spin) } };
}

export function bearingPoint(frame, bearing, dist) {
  const dir = bearing === 'lane' ? frame.lane
    : bearing === 'across' ? frame.across
    : bearing === 'spin' ? frame.spin
    : { x: 0, z: 0 }; // 'center' and 'player' resolve on the frame's anchor
  const d = Number.isFinite(dist) ? dist : 0;
  return { x: frame.at.x + dir.x * d, z: frame.at.z + dir.z * d };
}

/**
 * The director object survivalArena hosts. `init(ctx)` takes the same context a system would;
 * `update(dt, state)` is called by the host's slot; `teardown(reason)` calms and clears.
 */
export function createSwarmEventDirector(ctx) {
  const api = {
    name: 'swarmEvents',
    _armed: null,     // { event, fireAt, wave, verdict } — telegraphed, waiting to spend
    _live: null,      // { event, until, restores:[{id, strength}], fieldId, podId }
    /** Live supply pods: pickupId -> the credits stamped on it at spawn. */
    _pods: new Map(),

    init() {
      this._state = ctx && ctx.state;
      this._bus = ctx && ctx.bus;
      this._helpers = ctx && ctx.helpers;
      this._registry = ctx && ctx.registry;
      this._unsubs = [];
      if (this._bus && typeof this._bus.on === 'function') {
        this._unsubs.push(this._bus.on('run:waveStarted', (p) => this._onWaveStarted(p)));
        this._unsubs.push(this._bus.on('run:waveCleared', () => this.teardown('wave_cleared')));
        this._unsubs.push(this._bus.on('run:ended', () => this.teardown('run_ended')));
        // Victory skips run:ended; the next run:started must still tear down armed event timers.
        this._unsubs.push(this._bus.on('run:started', () => this.teardown('run_started')));
        this._unsubs.push(this._bus.on('pickup:collected', (p) => this._onPodCollected(p)));
        this._unsubs.push(this._bus.on('swarm:eventVerdict', (p) => this._onVerdict(p)));
      }
    },

    destroy() {
      this.teardown('destroy');
      for (const off of this._unsubs || []) if (typeof off === 'function') off();
      this._unsubs = [];
    },

    /** The host hands over the frame it installed with — bearings come from the same room. */
    setFrame(frame) { this._frame = frame; },
    /** The host's installed field specs — surge needs their authored strengths to overdrive. */
    setInstalledFields(specs) { this._installedFields = Array.isArray(specs) ? specs : []; },

    /**
     * The overdrive factor a per-tick strength write must carry for this field — the surge
     * factor while the field id is inside the live window, 1 otherwise. Rooms whose law
     * rewrites strengths every tick (the cinder machinery) read it here; restoring the
     * authored strength is then just the window ending.
     */
    fieldStrengthScale(id) {
      const live = this._live;
      if (!live || !live.event || live.event.kind !== 'surge') return 1;
      const surged = (live.restores || []).some((entry) => entry && entry.id === id);
      return surged && Number.isFinite(live.event.factor) ? live.event.factor : 1;
    },

    _onWaveStarted(payload) {
      const state = this._state;
      const run = liveSwarmRun(state);
      if (!run || run.phase !== 'active') return;
      const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
      // Major band first, then the minor off-beats — the bands are disjoint by construction,
      // so the fallback can never book a second event onto an event or boss wave.
      const event = swarmEventFor({ arenaId: run.arenaId, wave, seed: run.seed })
        || swarmMinorEventFor({ arenaId: run.arenaId, wave, seed: run.seed });
      if (!event) return;
      // Telegraph first, spend later — the player reads the card's wager before the room
      // plays it. deadlineAt IS the fire line: the deck and the director share one clock.
      const now = simTimeOf(state);
      const fireAt = now + event.windupS;
      // Breadcrumbs is the pilot's minefield. The level origin may be across the hall.
      // Commit to the launch lane at the tell, so flying away can dodge the entire drift.
      const launch = wave === 8 && event.kind === 'mines' && playerPosOf(state);
      if (launch && this._frame) this._frame = { ...this._frame, at: { x: launch.x, z: launch.z } };
      this._armed = { event, fireAt, wave, verdict: null };
      if (this._bus) {
        this._bus.emit('alert', {
          key: `swarm-event-${event.id}`,
          sev: event.band === 'minor' ? 'info' : 'warn',
          text: event.telegraph,
          ttl: 5,
        });
        this._bus.emit('swarm:eventTelegraphed', {
          wave, eventId: event.id, windupS: event.windupS,
          deadlineAt: fireAt,
          name: event.name,
          telegraph: event.telegraph,
          kind: event.kind,
          band: event.band || 'major',
          wager: swarmEventWager(event),
        });
      }
    },

    /**
     * The player's answer to an armed wager. First verdict wins (the deck resolves its card
     * on choose, so a second can only arrive from a stale adapter). REFUSE stands the room
     * down immediately — the event never fires and the bounty never pays. ENGAGE just keeps
     * the arm: the event still fires on its authored line, never early.
     */
    _onVerdict(payload) {
      const armed = this._armed;
      if (!armed || !payload || armed.verdict != null) return;
      if (payload.eventId !== armed.event.id) return;
      if (Number.isInteger(payload.wave) && payload.wave !== armed.wave) return;
      armed.verdict = payload.accept === true ? 'accepted' : 'refused';
      if (armed.verdict === 'refused') {
        this._armed = null;
        this._emitEvent('declined', this._state, armed.event, {});
      }
    },

    update(_dt, state) {
      const st = state || this._state;
      const now = simTimeOf(st);
      if (this._armed && now >= this._armed.fireAt) {
        const armed = this._armed;
        this._armed = null;
        const event = armed.event;
        const wager = swarmEventWager(event);
        // The wager resolves at the fire line: a refused arm is already dropped, so the
        // only question left is an UNANSWERED card's authored default. A card with no wager
        // at all fires as it always did — pre-wager tables degrade to ambient, not silence.
        const declined = armed.verdict === 'refused'
          || (armed.verdict == null && wager != null && wager.timeout === 'refuse');
        if (declined) {
          this._emitEvent('declined', st, event, {});
        } else {
          this._live = { event, until: event.windowS > 0 ? now + event.windowS : now, restores: [] };
          if (wager && wager.score > 0 && this._bus) {
            this._bus.emit('run:awardRequested', {
              score: wager.score, reason: SWARM_EVENT_BOUNTY_REASON, wave: armed.wave,
            });
          }
          this._spend(event, st);
          if (event.windowS <= 0) this._finishLive(st);
        }
      }
      if (this._live && this._live.until != null && now >= this._live.until) this._finishLive(st);
    },

    _spend(event, state) {
      const live = this._live;
      if (!live) return;
      switch (event.kind) {
        case 'surge': {
          // Overdrive every field the room installed — the authored strengths came in with the
          // wave plan, so calm is a restore, not a guess.
          const fields = this._fields();
          const installed = this._installedFields || [];
          for (const spec of installed) {
            if (!spec || typeof spec.id !== 'string' || !fields) continue;
            const authored = Number.isFinite(spec.strength) ? spec.strength : 0;
            const patched = fields.updateExternal(spec.id, { strength: authored * event.factor });
            if (patched != null) live.restores.push({ id: spec.id, strength: authored });
          }
          this._emitEvent('spend', state, event, { surged: live.restores.length });
          break;
        }
        case 'pulse': {
          const fields = this._fields();
          const spec = event.field;
          if (!fields || !spec || !this._frame) break;
          const player = playerPosOf(state);
          const at = spec.bearing === 'player' && player ? player : this._frame.at;
          const frame = { ...this._frame, at };
          const center = bearingPoint(frame, spec.bearing, spec.dist || 0);
          const dir = spec.bearing && spec.bearing !== 'player' && spec.bearing !== 'center'
            ? (bearingPoint(frame, spec.bearing, 1)) : null;
          const record = fields.registerEnvironmental({
            id: SWARM_EVENT_FIELD_ID,
            kind: spec.kind,
            center,
            dir: dir && spec.kind === 'cone' ? { x: dir.x - at.x, z: dir.z - at.z } : undefined,
            radius: spec.radius,
            strength: spec.strength,
            damping: spec.damping,
            falloff: spec.falloff,
            halfAngleRad: spec.halfAngleRad,
            ...(spec.kind === 'well' ? { wellConsequences: { grindPriming: false, exitHitstun: false } } : {}),
            createdAt: simTimeOf(state),
          });
          if (record != null) live.fieldId = SWARM_EVENT_FIELD_ID;
          this._emitEvent('spend', state, event, { pulsed: record != null });
          break;
        }
        case 'mines': {
          // Flank berms alongside the arrival lane: leaves the spawn corridor open so mines
          // survive long enough for the player to grab, throw, or shove enemies into them.
          if (!this._bus || !this._frame) break;
          // The room and card share six slots. Keep the authored placement
          // order even when only the first pair fits. That leaves a free flank.
          const requested = Math.max(1, Math.min(4, Math.trunc(event.count) || 4));
          const before = countOwnerMines(state, SWARM_EVENT_MINE_OWNER);
          const count = Math.min(requested, Math.max(0, MINE_OWNER_CAP - before));
          const flank = bearingPoint(this._frame, 'lane', 185);
          const flankOffsets = [-185, -125, 125, 185];
          const team = this._playerTeam(state);
          for (let i = 0; i < count; i++) {
            const offset = requested === 4 ? flankOffsets[i]
              : (i % 2 === 0 ? -1 : 1) * (125 + Math.floor(i / 2) * 60);
            this._bus.emit('mines:placeRequest', {
              ownerId: SWARM_EVENT_MINE_OWNER,
              pos: {
                x: flank.x + this._frame.across.x * offset,
                z: flank.z + this._frame.across.z * offset,
              },
              team,
              armDelayS: 3,
            });
          }
          const placed = countOwnerMines(state, SWARM_EVENT_MINE_OWNER) - before;
          this._emitEvent('spend', state, event, { mines: placed, requested });
          break;
        }
        case 'supply': {
          const helpers = this._helpers;
          const pos = this._frame ? bearingPoint(this._frame, 'across', 140) : null;
          if (!helpers || typeof helpers.spawnEntity !== 'function' || !pos) break;
          const spawned = helpers.spawnEntity({
            type: 'pickup',
            pos,
            vel: { x: 0, z: 0 },
            radius: 6,
            mass: 0.1,
            collides: true,
            data: {
              kind: SWARM_EVENT_POD_KIND,
              amount: event.credits,
              swarmSupplyPod: true,
              despawnAt: simTimeOf(state) + SWARM_EVENT_POD_TTL_S,
            },
          });
          const id = spawned && typeof spawned === 'object' ? spawned.id : spawned;
          if (id != null) {
            live.podId = id;
            this._pods.set(id, Number.isFinite(event.credits) ? event.credits : 0);
          }
          this._emitEvent('spend', state, event, { podId: id ?? null });
          break;
        }
        default:
          break;
      }
    },

    _finishLive(state) {
      const live = this._live;
      if (!live) return;
      this._live = null;
      const fields = this._fields();
      for (const restore of live.restores || []) {
        if (fields) fields.updateExternal(restore.id, { strength: restore.strength });
      }
      if (live.fieldId && fields) fields.unregisterExternal(live.fieldId);
      this._emitEvent('calm', state, live.event, {});
    },

    _onPodCollected(payload) {
      const id = payload && payload.pickupId;
      if (id == null || !this._pods.has(id)) return;
      const credits = this._pods.get(id);
      // Refuse on the receipt before anything is spent: every physical collector resolves
      // acceptance off this same payload, so a wrong collector's touch leaves the pod alive
      // on the field for the pilot instead of voiding pod and credits in one contact.
      // The pod's worth is also its physical quantity, so the stamps speak in credits.
      payload.acceptedAmount = 0;
      payload.rejectedAmount = finiteWholePickupAmount(credits);
      // Same collector gate as the repair cell: NPC/drone collection never pays the player's
      // wallet (the publishers disagree on shape, so absent still claims).
      if (payload.collectorId != null && this._state && payload.collectorId !== this._state.playerId) return;
      this._pods.delete(id);
      payload.acceptedAmount = payload.rejectedAmount;
      payload.rejectedAmount = 0;
      // The run wallet takes the pod's stamped worth — award is the only credits write path.
      // Supply events finish the same tick they spend (windowS 0), so _live is already gone
      // at collect time; the pod's own ledger entry is the truth.
      if (this._bus) this._bus.emit('run:awardRequested', { credits, reason: 'swarm:supplyPod' });
    },

    teardown(reason) {
      // A wave that cleared mid-surge must calm the room, not leave it running hot.
      if (this._live) this._finishLive(this._state);
      // A wave ending mid-windup stands the wager down — the deck retires its card on the
      // same 'declined' receipt a refuse emits, instead of lingering to its deadline.
      if (this._armed) {
        const armed = this._armed;
        this._armed = null;
        this._emitEvent('declined', this._state, armed.event, {});
      }
      // Pods outlive the wave ledger on purpose: a spawned pod still on the board (18 s TTL)
      // and scooped after the clear must still pay. Entries die on collect or with the director.
      this._lastTeardown = reason;
    },

    _emitEvent(verb, state, event, extra) {
      if (!this._bus) return;
      this._bus.emit('swarm:event', {
        verb,
        eventId: event && event.id,
        wave: state && state.run && state.run.wave,
        ...extra,
      });
    },

    _fields() {
      return this._registry && typeof this._registry.get === 'function'
        ? this._registry.get('fields') : null;
    },

    _playerTeam(state) {
      const entity = state && state.playerId != null && state.entities
        && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
      return entity && Number.isInteger(entity.team) ? entity.team : 0;
    },
  };
  return api;
}
