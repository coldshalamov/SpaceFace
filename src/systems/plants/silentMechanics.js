// PL-293 The silent mechanics — "Two tugs appear beside your stalled line, rotate it off the
// lane, set it somewhere safe, and leave without a word on any channel.
// Let them work; or send them a bill for the tow — tugs bill back, once, with interest"
//
// A chance meeting on the ordinary route: the player is TOWING something (a live tow through
// the shared towWatch view) and is stalled (speed under stalledSpeedWu for stalledForS of
// sweeps). Two tugs fly in from out of sight, draw up either side of the towed body, and rotate it
// off the lane — bounded perpendicular impulses through the physics authority — stop it there
// (and stamp the body) and fly off again WITHOUT A WORD on any channel.
//
// - Let them work: keep clear (outside interfereRangeWu of a tug) and never snap a line on
//   a tug. The work completes; the body carries the set-safe stamp.
// - Send them a bill: snapping a massline ONTO a tug is you holding them for pay. They bill
//   back, once, with interest: after the work, one bounded impulse to YOUR hull at the
//   interest multiple of their per-second tow — still wordless.
//
// Invariants:
// - Deterministic: state.simTime / state.meta.seed / hash32 only; no Math.random/Date.now.
// - No Three.js / DOM imports. Tug steering is the traffic reaction lease (abort on refusal);
//   impulses go through queuePhysicsImpulse, never a direct vel write.
// - Physical: the rotate-off is a real impulse on the real towed body.
// - Bounded Maps capped by tuning.memoryCap; caps: two tugs, one billing, one meeting.
// - Nothing runs while docked; the player is never the NPC.

import * as encounter from '../plantSupport.js';
import { finite } from '../plantSupport.js';
import { makeShipEntitySpec } from '../ships.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { requestTrafficReaction, rideInWake } from '../trafficReactionLease.js';
import { attachTowWatch, towTargetIdOf } from './towWatch.js';
import { hash32 } from '../../core/rng.js';

export const SILENT_MECHANICS_EVENT = 'plants:silentMechanics';

export const SILENT_MECHANICS_TUNING = Object.freeze({
  plId: 'pl293',
  spawnChancePct: 55,
  tugCount: 2,                 // two tugs, never more
  stalledSpeedWu: 6,           // "your stalled line": barely moving
  stalledForS: 4,              // and stalled for this long
  workRangeWu: 30,             // tug this close to its side is on the job
  interfereRangeWu: 45,        // stay outside this of a tug to let them work
  workWindowS: 8,              // the rotate-off takes this long
  swingSpeedWu: 12,            // the line comes off the lane this fast
  setDownS: 2,                 // the last of the window stops the body again
  rotateImpulsePerSec: 12,     // the most either does to the body's speed in a second
  underWayWu: 18,              // the pilot is flying again: let go of his tow
  billInterestMult: 1.5,       // "tugs bill back, once, with interest"
  billImpulsePerSec: 80,       // the billing yank on the player's hull
  billWindowS: 1.2,
  outOfSightWu: 640,           // they come from here, and are gone once back out here
  lateS: 45,                   // could not get to it: give up
  besideWu: 12,                // the gap they leave to the body
  strangerTtlS: 300,
  memoryCap: 8,
});

export const SILENT_MECHANICS_CALLSIGN = 'SILENT TUG';
const AT_REST = Object.freeze({ x: 0, z: 0 });

/**
 * Pure rotate-off impulse: perpendicular to the player-body lane (the lane is the line from
 * the player to their towed body), sign picks the free side, magnitude per tuning.
 */
export function tugRotateImpulse(playerPos, bodyPos, magnitude) {
  const px = finite(playerPos && playerPos.x);
  const pz = finite(playerPos && playerPos.z);
  const bx = finite(bodyPos && bodyPos.x);
  const bz = finite(bodyPos && bodyPos.z);
  let lx = bx - px;
  let lz = bz - pz;
  const len = Math.hypot(lx, lz);
  if (len <= 1e-6) { lx = 1; lz = 0; } else { lx /= len; lz /= len; }
  const mag = finite(magnitude, 0);
  return { x: -lz * mag, z: lx * mag };
}

/** Pure: is the player interfering (inside a tug's work space)? */
export function isInterfering(distWu, tuning = SILENT_MECHANICS_TUNING) {
  return Number.isFinite(distWu) && distWu < tuning.interfereRangeWu;
}

export const silentMechanicsPlant = {
  modes: ['flight'],
  name: 'plants293',

  init(ctx) {
    encounter.beginEncounter(this, ctx);
    this._owned = new Map();
    this._memory = new Map();
    this._tugTowMemory = new Map();
    this._stalledTicks = 0;
    this._accum = 0;
    const on = encounter.listen(this);
    on('sector:enter', () => this._reset('sector_enter'));
    on('sector:exit', () => this._reset('sector_exit'));
    on('tether:snapCatch', (p) => this._onSnapCatch(p));
    attachTowWatch(this, 'silentMechanics', () => this._tugTowMemory);
  },

  update(dt) {
    const s = this.state;
    if (!s || !this.bus) return;
    const now = finite(s.simTime, 0);
    this._sweepExpired(now);
    if (!this._flight()) return;
    const enc = this._memory.get('enc');
    const player = this._player();
    if (!player || !player.pos) return;

    // Stalled-line detection: a live tow, nearly stopped, for stalledForS of sweeps.
    const thisAccum = (this._accum += finite(dt, 0));
    if (thisAccum >= 1) {
      this._accum = 0;
      if (!enc) this._watchStalled(player, now);
    }

    this._seeOff(player);
    const job = this._memory.get('job');
    if (!job) return;
    const body = this._entity(job.bodyId);
    if (!body || body.alive === false) { this._endJob('body_gone'); return; }
    if (Math.hypot(finite(player.vel?.x), finite(player.vel?.z)) >= SILENT_MECHANICS_TUNING.underWayWu) {
      this._endJob('under_way');
      return;
    }

    // Each tug draws up on its own side of the body and keeps its gap while the body swings.
    let onSite = 0;
    let anyAlive = false;
    for (const tugId of job.tugIds) {
      const tug = this._entity(tugId);
      if (!tug || tug.alive === false) continue;
      anyAlive = true;
      const gap = finite(body.radius) + finite(tug.radius);
      const held = rideInWake(this, tug, { pos: body.pos, vel: AT_REST }, gap + SILENT_MECHANICS_TUNING.besideWu, 3);
      if (held && this._dist(tug.pos, body.pos) <= gap + SILENT_MECHANICS_TUNING.workRangeWu) onSite += 1;
    }
    if (!anyAlive) { this._endJob('tugs_gone'); return; }
    if (job.workUntil == null && now - job.startedAt > SILENT_MECHANICS_TUNING.lateS) { this._endJob('late'); return; }

    // The work: rotate the line off the lane once both tugs are on it.
    if (onSite >= SILENT_MECHANICS_TUNING.tugCount && job.workUntil == null) {
      job.workUntil = now + SILENT_MECHANICS_TUNING.workWindowS;
      job.startedWorkAt = now;
      this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'work_started', bodyId: job.bodyId, t: now });
    }
    if (job.workUntil != null) {
      if (now < job.workUntil) {
        // Swing the body off the lane, then bring it to rest. A push with no speed to stop at threw a
        // pilot's 960-ton load away at 225.
        const T = SILENT_MECHANICS_TUNING;
        const want = tugRotateImpulse(player.pos, body.pos, job.workUntil - now > T.setDownS ? T.swingSpeedWu : 0);
        const dvx = want.x - finite(body.vel?.x), dvz = want.z - finite(body.vel?.z);
        const share = Math.min(1, T.rotateImpulsePerSec * Math.max(dt, 1 / 60) / (Math.hypot(dvx, dvz) || 1));
        const mass = finite(body.mass, 1) || 1;
        queuePhysicsImpulse(body, { x: dvx * share * mass, z: dvz * share * mass }, { tick: s.tick });
      } else if (!job.settled) {
        // Set somewhere safe: the stamp is the work order's receipt.
        job.settled = true;
        body.data = body.data || {};
        body.data.plants = { ...(body.data.plants || {}), [SILENT_MECHANICS_TUNING.plId]: { setSafe: true, at: now } };
        this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'set_safe', bodyId: job.bodyId, t: now });
        this._endJob('done');
      }
    }
  },

  destroy() {
    for (const off of this._unsubs || []) off();
    this._unsubs = [];
    this._despawnOwned();
    if (this._memory) this._memory.clear();
    if (this._tugTowMemory) this._tugTowMemory.clear();
  },

  // ---- internals ----

  _flight: encounter.inFlight,
  _now: encounter.numericTime,
  _dist: encounter.distance,
  _player: encounter.playerEntity,
  _entity: encounter.findEntity,

  _capMemory() {
    while (this._memory.size >= SILENT_MECHANICS_TUNING.memoryCap) {
      this._memory.delete(this._memory.keys().next().value);
    }
  },

  _watchStalled(player, now) {
    const speed = Math.hypot(finite(player.vel && player.vel.x), finite(player.vel && player.vel.z));
    if (speed >= SILENT_MECHANICS_TUNING.stalledSpeedWu) { this._stalledTicks = 0; return; }
    this._stalledTicks += 1;
    if (this._stalledTicks * 1 < SILENT_MECHANICS_TUNING.stalledForS) return;
    const bodyId = towTargetIdOf(this.state, this._tugTowMemory, now);
    const body = bodyId == null ? null : this._entity(bodyId);
    if (!body?.pos || body.data?.plants?.[SILENT_MECHANICS_TUNING.plId]) return;
    // Chance gate: a seeded slice of stalled lines gets adopted.
    const s = this.state;
    const seed = (s.meta && s.meta.seed) != null ? s.meta.seed : 1;
    const sectorId = (s.world && s.world.currentSectorId) || 's1';
    if (hash32(seed, sectorId, SILENT_MECHANICS_TUNING.plId, 'stall') % 100 >= SILENT_MECHANICS_TUNING.spawnChancePct) return;
    this._startJob(body, player);
  },

  _startJob(body, player) {
    if (this._owned.size >= SILENT_MECHANICS_TUNING.tugCount) return;
    const tugs = [];
    // From the far side of the load, so the pilot sees them come over it.
    const bearing = Math.atan2(finite(body.pos.z) - finite(player.pos.z), finite(body.pos.x) - finite(player.pos.x));
    for (let i = 0; i < SILENT_MECHANICS_TUNING.tugCount; i++) {
      const pos = this._clearSpot(body.pos, bearing, i === 0 ? 0.35 : -0.35);
      const tug = pos && this._spawnTug(pos);
      if (tug) tugs.push(tug.id);
    }
    if (tugs.length < SILENT_MECHANICS_TUNING.tugCount) {
      for (const id of tugs) this._remove(id);
      return;
    }
    this._capMemory();
    this._memory.set('job', {
      bodyId: body.id,
      tugIds: tugs,
      workUntil: null,
      startedWorkAt: null,
      settled: false,
      billedBack: false,
      demandedAt: null,
      startedAt: this._now(),
    });
    this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'tugs_arrived', bodyId: body.id, tugIds: tugs, t: this._now() });
  },

  /** A place out of sight with nothing in it, turning a little further round each try. */
  _clearSpot(from, bearing, turn) {
    const { outOfSightWu } = SILENT_MECHANICS_TUNING;
    for (let i = 1; i <= 4; i++) {
      const x = finite(from.x) + Math.cos(bearing + turn * i) * outOfSightWu;
      const z = finite(from.z) + Math.sin(bearing + turn * i) * outOfSightWu;
      const taken = (this.state.entityList || []).some((e) => e.alive !== false && e.pos
        && Math.hypot(e.pos.x - x, e.pos.z - z) < finite(e.radius) + 40);
      if (!taken) return { x, z };
    }
    return null;
  },

  _spawnTug(pos) {
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return null;
    const spec = makeShipEntitySpec('ship_hawser', {
      team: 2, factionId: 'faction_free', pos: { x: pos.x, z: pos.z },
      ai: { archetype: 'tug', passive: true },
    });
    spec.data.transitCritical = true; // it must keep flying where the pilot cannot see it
    const ent = spawnEntity(spec);
    if (!ent || ent.id == null) return null;
    ent.data = ent.data || {};
    ent.data.plants = { ...(ent.data.plants || {}), [SILENT_MECHANICS_TUNING.plId]: { role: 'silent_tug' } };
    ent.data.callsign = SILENT_MECHANICS_CALLSIGN;
    this._owned.set(ent.id, { kind: 'tug', expiresAt: this._now() + SILENT_MECHANICS_TUNING.strangerTtlS });
    return ent;
  },

  // A line snapped onto a tug is the player holding them for pay — the bill.
  _onSnapCatch(p) {
    if (!this._flight() || !p) return;
    const job = this._memory.get('job');
    if (!job || !p.targetId) return;
    if (!job.tugIds.includes(p.targetId)) return;
    job.demandedAt = this._now();
    this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'billed', tugId: p.targetId, t: job.demandedAt });
  },

  _endJob(reason) {
    const job = this._memory.get('job');
    if (!job) return;
    this._memory.delete('job');
    const now = this._now();
    // "tugs bill back, once, with interest": the yank lands as they leave. No words.
    if (job.demandedAt != null && !job.billedBack) {
      const player = this._player();
      const tug = this._entity(job.tugIds[0]);
      if (player && tug && tug.pos && player.pos && reason === 'done') {
        job.billedBack = true;
        // The yank is along the line from tug to player — they haul back on you as they go.
        const dx = finite(player.pos.x) - finite(tug.pos.x);
        const dz = finite(player.pos.z) - finite(tug.pos.z);
        const len = Math.hypot(dx, dz) || 1;
        const mass = finite(player.mass, 1) || 1;
        const mag = SILENT_MECHANICS_TUNING.billImpulsePerSec * SILENT_MECHANICS_TUNING.billInterestMult
          * SILENT_MECHANICS_TUNING.billWindowS;
        queuePhysicsImpulse(player,
          { x: (dx / len) * mag * mass, z: (dz / len) * mag * mass }, { tick: this.state.tick });
        this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'billed_back', bodyId: job.bodyId, t: now });
      }
    }
    this._memory.set('leaving', job.tugIds);
    this._stalledTicks = 0;
    this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'left_wordless', reason, t: now });
  },

  /** They fly off, away from the pilot, and are gone once he cannot see them. */
  _seeOff(player) {
    const leaving = this._memory.get('leaving');
    if (!leaving) return;
    const still = leaving.filter((id) => {
      const tug = this._entity(id);
      if (tug?.pos && tug.alive !== false && this._dist(tug.pos, player.pos) < SILENT_MECHANICS_TUNING.outOfSightWu) {
        requestTrafficReaction(this, tug, {
          moveX: 0, moveZ: 1, boost: false, brake: false, fire: false, fireGroup: null,
          aimAngle: Math.atan2(tug.pos.z - player.pos.z, tug.pos.x - player.pos.x),
        }, 3);
        return true;
      }
      this._remove(id);
      return false;
    });
    if (still.length) this._memory.set('leaving', still);
    else this._memory.delete('leaving');
  },

  _remove: encounter.removeOwned,
  _sweepExpired: encounter.sweepExpired,
  _despawnOwned: encounter.despawnOwned,

  _reset(reason) {
    this._despawnOwned();
    if (this._memory) this._memory.clear();
    if (this._tugTowMemory) this._tugTowMemory.clear();
    this._stalledTicks = 0;
    if (this.bus && reason === 'sector_exit') {
      this.bus.emit(SILENT_MECHANICS_EVENT, { kind: 'reset', reason, t: this._now() });
    }
  },
};
