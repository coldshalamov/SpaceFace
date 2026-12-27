// SEED-SW-01..07 — the swarm call-in director, hosted by survivalArena on the same fixed slot as
// the legendary director. The armory sells charges as spent stock (data/swarmDraft.js owns the
// catalog and the run ledger); this file owns the runtime: what a fire or a call-in DOES.
//
//   smart bomb    a room blast around the pilot (SW-01)
//   orbital lance paints ≥0.8 s, then strikes (SW-03)
//   turret drop   an allied turret fights this wave (SW-04)
//   drone wing    four escorts fly this wave (SW-05)
//   shield dome   a planted external repulsor wall on a clock (SW-06)
//   decoy         a soft, fast body the pack's own vote converges on (SW-07)
//
// Every one waits on the run's own ledger for the Call-in press (the wheel's slice, R17), so a run
// picked up again still has what it bought; the press spends the oldest. Nothing here rides the Bomb key. Called allies are real team-0 combat bodies ("team: 0 — the AI auto-targets
// team-1 hostiles", the wingmen contract) spawned through the arena's spawn seam and removed by
// the wave teardown — nothing here persists, and nothing here reads a save.
//
// Every physical effect runs on the fixed tick (the legendary file's law): an input edge only
// enqueues; the blast, the strike and the spawns resolve in update().

import { deliverPhysicalImpulse, queryPhysicalBodies } from '../combat/physicalEffects.js';
import { queryLane } from '../core/entityQuery.js';
import { isAnchoredPhysicalBody } from '../core/physicalResponse.js';
import { solveLeadAngle } from '../combat/leadAngle.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { spendSwarmCallin, swarmCallinById, swarmCallinCount, swarmCallinPile } from '../data/swarmDraft.js';
import { runLifetime } from './runSession.js';
import { makeShipEntitySpec } from './ships.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { swarmFieldRadiusScale } from './runModifierReads.js';

/** The smart bomb's blast: radius, throw speed, and the packet a hostile hull inside it takes. */
export const SMART_BOMB_RADIUS_WU = 240;
export const SMART_BOMB_MAX_DV_WU_S = 95;
export const SMART_BOMB_DAMAGE = 46;
/** The lance: the paint must be visible for at least this long before the column lands. */
export const LANCE_TELEGRAPH_S = 0.8;

/** The one word the room hears when a charge goes off — Zombies' `LANCE!` beat. */
export const SWARM_CALLIN_CALLOUT = Object.freeze({
  smart_bomb: 'BOMB!',
  orbital_lance: 'LANCE!',
  turret_drop: 'TURRET!',
  drone_wing: 'WING!',
  shield_dome: 'DOME!',
  decoy: 'DECOY!',
});
export const LANCE_RADIUS_WU = 34;
export const LANCE_MAX_DV_WU_S = 60;
export const LANCE_DAMAGE = 70;
/** What each called gun fires: one round at the nearest thing, on its own beat (sim ticks). */
export const ALLY_RANGE_WU = 320;
const ALLY_BEAT = Object.freeze({ turret_drop: 9, drone_wing: 24 });
const ALLY_GUN = WEAPON_BY_ID.get('wpn_autocannon_s');
const ALLY_MOUNT = Object.freeze({ defId: ALLY_GUN.id, slotIndex: 0, damageType: 'kinetic',
  dmg: ALLY_GUN.dmg, projSpeed: ALLY_GUN.projSpeed, range: ALLY_RANGE_WU });
/** The dome: how long the planted wall holds, and the rim the pack is stopped at. */
export const DOME_DURATION_S = 6;
export const DOME_RADIUS_WU = 190;
export const DOME_STRENGTH = 120;
/** The turret drop: one heavy body that holds where it lands. */
export const TURRET_SHIP_ID = 'ship_ironback';
/** The drone wing: four light fighters. */
export const WING_SHIP_ID = 'ship_wasp';
export const WING_COUNT = 4;
/** The decoy: one soft, fast body the pack prefers by its own doctrine vote. */
export const DECOY_SHIP_ID = 'ship_wasp';
export const DECOY_TTL_S = 7;

function liveSwarmRun(state) {
  const run = state && state.run;
  if (!run || typeof run !== 'object') return null;
  if (!isSwarmRuleset(run.ruleset)) return null;
  if (run.phase !== 'active' && run.phase !== 'draft') return null;
  return run;
}

function playerIdOf(state) {
  return state ? state.playerId : null;
}

function shipPos(state) {
  const id = playerIdOf(state);
  const ship = id != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(id) : null;
  return ship && ship.pos && Number.isFinite(ship.pos.x) && Number.isFinite(ship.pos.z) ? ship.pos : null;
}

/** The pilot, or a ship out on his side: a called turret, the wing, a wingman. No strike touches them. */
function isFriendly(state, body) {
  if (body.id === playerIdOf(state)) return true;
  return (body.type === 'ship' || body.type === 'drone') && body.team != null
    && body.team === state.entities?.get?.(playerIdOf(state))?.team;
}

function isHostileHull(state, body) {
  return !!body && body.alive !== false && (body.type === 'ship' || body.type === 'drone') && !isFriendly(state, body);
}

const hullsInRoom = [];

/** The closest ship out for the pilot and nearer than `range`, or null. */
function nearestHostileHull(state, from, range) {
  let best = null;
  queryLane(state, 'shipLike', hullsInRoom, 'list');
  for (const body of hullsInRoom) {
    if (!body.pos || !(body.hull > 0) || body.data?.runCohort !== 'survival' || !isHostileToPlayer(body, 0, state)) continue;
    const away = Math.hypot(body.pos.x - from.x, body.pos.z - from.z);
    if (away < range) { range = away; best = body; }
  }
  hullsInRoom.length = 0;
  return best;
}

function aimPoint(state) {
  const pos = shipPos(state);
  if (!pos) return null;
  const ship = state.entities && typeof state.entities.get === 'function' ? state.entities.get(playerIdOf(state)) : null;
  const input = state.input || {};
  const fallback = ship && Number.isFinite(ship.rot) ? ship.rot : 0;
  const angle = Number.isFinite(input.aimAngle) ? input.aimAngle : fallback;
  const dist = 320;
  // The input owner's own convention (input.js mints aimAngle as atan2(dz, dx) and aims
  // aimWorld with cos→x, sin→z, the same pairing every gun consumer uses): the lance paints
  // THE aim point, not a quarter-turn off it.
  return { x: pos.x + Math.cos(angle) * dist, z: pos.z + Math.sin(angle) * dist };
}

/**
 * The director survivalArena hosts. `init(ctx)` takes the same context a system would;
 * `update(dt, state)` runs on the host's fixed slot; `teardown(reason)` clears wave-scoped calls.
 */
export function createSwarmCallinsDirector(ctx) {
  const api = {
    name: 'swarmCallins',

    init() {
      this._state = ctx && ctx.state;
      this._bus = ctx && ctx.bus;
      this._helpers = ctx && ctx.helpers;
      this._registry = ctx && ctx.registry;
      this._unsubs = [];
      this._lances = [];
      this._allies = [];
      this._domes = [];
      this._prevCallin = false;
      this._shownPile = { life: null, pending: 0, callinId: null };
    },

    destroy() {
      for (const off of this._unsubs || []) if (typeof off === 'function') off();
      this._unsubs = [];
    },

    /** Wave teardown: called bodies leave with their wave; stocked charges and pending strikes stay. */
    teardown() {
      this._releaseAllies();
      this._releaseDomes();
    },

    /** Live state, for tests and diagnostics. Read-only. */
    callinState() {
      return {
        lances: this._lances.length,
        allies: this._allies.length,
        domes: this._domes.length,
        queued: swarmCallinPile(this._state?.run).pending,
      };
    },

    /** The fixed tick. The Call-in edge is read here too — the host's slot owns the whole resolution. */
    update(_dt, state) {
      const st = state || this._state;
      const run = liveSwarmRun(st);
      if (!run || st.mode !== 'flight') return;
      this._tickLances(st);
      this._expireDomes(st);
      this._expireAllies(st);
      this._alliesShoot(st);
      this._readCallinPress(st, run);
      this._publishPile(st, run);
    },

    /** The wheel's Call-in slice rides this: it names the next charge, and only while a round is on. */
    _publishPile(st, run) {
      const pile = swarmCallinPile(run);
      const pending = run.phase === 'active' ? pile.pending : 0;
      const callinId = pending ? pile.next : null;
      const shown = this._shownPile;
      const life = runLifetime(run);
      if (shown.pending === pending && shown.callinId === callinId && (!pending || shown.life === life)) return;
      this._shownPile = { life, pending, callinId };
      this._emit(st, 'swarm:callinQueued', { pending, callinId });
      if (pending) {
        this._emit(st, 'swarm:teach', { id: 'swarm:callin', verb: 'contextWheel', kicker: 'Call-in',
          line: `${swarmCallinById(callinId).name} ready. Pick it off the wheel.` });
      }
    },

    _readCallinPress(st, run) {
      const actions = st.input && st.input.actions;
      const pressed = !!(actions && actions.callIn === true);
      const edge = pressed && !this._prevCallin;
      this._prevCallin = pressed;
      // Between rounds there is nothing to hit and a called ship would leave with the break.
      if (!edge || run.phase !== 'active') return;
      const { next } = swarmCallinPile(run);
      if (next) this.callIn(st, run, next);
    },

    // ---- the strikes (SW-01 smart bomb, SW-03 orbital lance) --------------------------------

    _paintLance(st) {
      const target = this._latchedTarget(st) || aimPoint(st);
      if (!target) return false;
      const atS = (st.simTime || 0) + LANCE_TELEGRAPH_S;
      this._lances.push({ atS, x: target.x, z: target.z });
      this._emit(st, 'swarm:callinTelegraph', { callinId: 'orbital_lance', x: target.x, z: target.z, atS,
        pos: { x: target.x, z: target.z }, radius: LANCE_RADIUS_WU, leadS: LANCE_TELEGRAPH_S });
      return true;
    },

    /** The hull the player's line is holding, when the lance has a better target than the aim. */
    _latchedTarget(st) {
      const tether = st.player && st.player.tether;
      const id = tether && tether.active ? tether.targetId : null;
      const body = id != null && st.entities && typeof st.entities.get === 'function' ? st.entities.get(id) : null;
      return body && body.pos && Number.isFinite(body.pos.x) ? { x: body.pos.x, z: body.pos.z } : null;
    },

    _detonateSmartBomb(st, pos) {
      const myId = playerIdOf(st);
      // A01-05 Wide Bore: the Bomb power's reach rides the one run-modifier scale.
      const radiusWu = SMART_BOMB_RADIUS_WU * swarmFieldRadiusScale(st);
      // The throw: every physical body in the room but the pilot's own side is thrown outward.
      const bodies = queryPhysicalBodies(st, pos, radiusWu, this._helpers, []);
      for (const body of bodies) {
        if (!body || isFriendly(st, body)) continue;
        let dx = body.pos.x - pos.x;
        let dz = body.pos.z - pos.z;
        let d = Math.hypot(dx, dz);
        if (d < 1e-3) { dx = 0; dz = 1; d = 1; } // a body hugging the bomb still takes the radial throw
        const falloff = 1 - Math.min(1, d / radiusWu);
        const dv = SMART_BOMB_MAX_DV_WU_S * (0.35 + 0.65 * falloff);
        deliverPhysicalImpulse(st, body, { x: (dx / d) * dv * (body.mass || 1), z: (dz / d) * dv * (body.mass || 1) }, {
          source: 'swarm_smart_bomb', cause: 'bomb',
        });
      }
      // The break: hostile hulls in the radius take one real packet through the combat seam.
      // Reuse the throw's snapshot: impulses above only queue (physics applies them later), so
      // nothing moved, died or spawned between the gathers. The damage pass drops anchored
      // bodies — the same predicate its old second query used via includeAnchored:false.
      (this._helpers?.pack || this._helpers?.brood)?.strike({ pos, radius: radiusWu, damage: SMART_BOMB_DAMAGE, dv: SMART_BOMB_MAX_DV_WU_S,
        edge: 0.35, cause: 'explosive', ownerId: myId });
      this._damageHostiles(st, pos, radiusWu, SMART_BOMB_DAMAGE, 'swarm_smart_bomb',
        bodies.filter((body) => !isAnchoredPhysicalBody(body)));
      this._emit(st, 'swarm:smartBomb', { pos: { x: pos.x, z: pos.z }, radius: radiusWu });
    },

    // `bodies` is the caller's impulse snapshot over these same bounds (already gathered with
    // includeAnchored:false, or filtered to match it): reusing it keeps the candidate set, the
    // distance/id order and the per-visit alive recheck identical to a second gather.
    _damageHostiles(st, pos, radiusWu, damage, weaponId, bodies = null) {
      const route = this._helpers && this._helpers.routeCombatDamage;
      if (typeof route !== 'function' || !(damage > 0)) return;
      const list = bodies || queryPhysicalBodies(st, pos, radiusWu, this._helpers, [], { includeAnchored: false });
      for (const body of list) {
        if (!isHostileHull(st, body)) continue;
        route({
          attackerId: playerIdOf(st),
          targetId: body.id,
          packet: { channels: { kinetic: damage }, statuses: [], hit: { pos: { x: body.pos.x, z: body.pos.z } } },
          origin: { kind: 'weapon', id: weaponId },
        });
      }
    },

    _tickLances(st) {
      if (!this._lances.length) return;
      const now = st.simTime || 0;
      const due = this._lances.filter((lance) => lance.atS <= now);
      if (!due.length) return;
      this._lances = this._lances.filter((lance) => lance.atS > now);
      for (const lance of due) {
        const bodies = queryPhysicalBodies(st, lance, LANCE_RADIUS_WU, this._helpers, [], { includeAnchored: false });
        for (const body of bodies) {
          if (!isHostileHull(st, body)) continue;
          let dx = body.pos.x - lance.x;
          let dz = body.pos.z - lance.z;
          let d = Math.hypot(dx, dz);
          if (d < 1e-3) { dx = 0; dz = 1; d = 1; } // a body dead-center still takes the column's shove
          deliverPhysicalImpulse(st, body, { x: (dx / d) * LANCE_MAX_DV_WU_S * (body.mass || 1), z: (dz / d) * LANCE_MAX_DV_WU_S * (body.mass || 1) }, {
            source: 'swarm_orbital_lance', cause: 'strike',
          });
        }
        (this._helpers?.pack || this._helpers?.brood)?.strike({ pos: lance, radius: LANCE_RADIUS_WU, damage: LANCE_DAMAGE, dv: LANCE_MAX_DV_WU_S,
          cause: 'explosive', ownerId: playerIdOf(st) });
        this._damageHostiles(st, lance, LANCE_RADIUS_WU, LANCE_DAMAGE, 'swarm_orbital_lance', bodies);
        this._emit(st, 'swarm:callinStrike', { callinId: 'orbital_lance', x: lance.x, z: lance.z,
          pos: { x: lance.x, z: lance.z }, radius: LANCE_RADIUS_WU });
      }
    },

    // ---- the called charges (SW-04 turret, SW-05 wing, SW-06 dome, SW-07 decoy) -------------

    /** Fire one held charge. It leaves the ledger only when the room took it. */
    callIn(st, run, callinId) {
      const pos = shipPos(st);
      if (!pos || swarmCallinCount(run, callinId) <= 0) return false;
      let ok = false;
      if (callinId === 'smart_bomb') { this._detonateSmartBomb(st, pos); ok = true; }
      else if (callinId === 'orbital_lance') ok = this._paintLance(st);
      else if (callinId === 'turret_drop') ok = this._callTurret(st, pos);
      else if (callinId === 'drone_wing') ok = this._callWing(st, pos);
      else if (callinId === 'shield_dome') ok = this._callDome(st, pos);
      else if (callinId === 'decoy') ok = this._callDecoy(st, pos);
      if (ok) {
        spendSwarmCallin(run, callinId);
        this._emit(st, 'swarm:announce', { kind: 'callin', text: SWARM_CALLIN_CALLOUT[callinId] });
      }
      return ok;
    },

    /** One allied combat body, spawned through the arena seam and tracked for the teardown. */
    _spawnAlly(st, spec, ttlS) {
      const spawn = this._helpers && this._helpers.spawnEntity;
      if (typeof spawn !== 'function') return null;
      const body = spawn(spec);
      if (body) this._allies.push({ body, deadlineS: (st.simTime || 0) + (Number.isFinite(ttlS) ? ttlS : Infinity) });
      return body;
    },

    _callTurret(st, pos) {
      const spec = makeShipEntitySpec(TURRET_SHIP_ID, {
        team: 0,
        factionId: 'faction_scn',
        pos: { x: pos.x, z: pos.z },
        ai: {
          archetype: 'guard',
          squadId: 'swarm_callin',
          motive: 'player_command',
          holdPosition: true,
          engagementTrigger: 'always',
        },
      });
      spec.data = spec.data || {};
      spec.data.swarmCallin = 'turret_drop';
      const body = this._spawnAlly(st, spec);
      if (body) this._emit(st, 'swarm:callinDeployed', { callinId: 'turret_drop', id: body.id });
      return !!body;
    },

    _callWing(st, pos) {
      let spawned = 0;
      for (let i = 0; i < WING_COUNT; i += 1) {
        const angle = (Math.PI * 2 * i) / WING_COUNT;
        const spec = makeShipEntitySpec(WING_SHIP_ID, {
          team: 0,
          factionId: 'faction_scn',
          pos: { x: pos.x + Math.sin(angle) * 26, z: pos.z + Math.cos(angle) * 26 },
          ai: {
            archetype: 'interceptor',
            squadId: 'swarm_callin',
            motive: 'player_command',
            engagementTrigger: 'always',
            combatDoctrineId: 'interceptor_flyby',
          },
        });
        spec.data = spec.data || {};
        spec.data.swarmCallin = 'drone_wing';
        if (this._spawnAlly(st, spec)) spawned += 1;
      }
      if (spawned) this._emit(st, 'swarm:callinDeployed', { callinId: 'drone_wing', count: spawned });
      return spawned > 0;
    },

    _callDome(st, pos) {
      const fields = this._fields();
      if (!fields || typeof fields.registerExternal !== 'function') return false;
      const untilS = (st.simTime || 0) + DOME_DURATION_S;
      const record = fields.registerExternal({
        id: 'swarm_callin_shield_dome',
        kind: 'repulsor',
        center: { x: pos.x, z: pos.z },
        ownerId: playerIdOf(st),
        radius: DOME_RADIUS_WU,
        strength: DOME_STRENGTH,
        damping: 0,
        falloff: 1.4,
      });
      if (!record) return false;
      this._domes.push({ untilS });
      this._emit(st, 'swarm:callinDeployed', { callinId: 'shield_dome', x: pos.x, z: pos.z, radiusWu: DOME_RADIUS_WU });
      return true;
    },

    _callDecoy(st, pos) {
      const input = st.input || {};
      const angle = Number.isFinite(input.aimAngle) ? input.aimAngle : 0;
      const spec = makeShipEntitySpec(DECOY_SHIP_ID, {
        team: 0,
        factionId: 'faction_scn',
        // The thrown lure drops ahead of the aim line, the same cos→x/sin→z pairing the
        // input owner and every gun consumer share.
        pos: { x: pos.x + Math.cos(angle) * 14, z: pos.z + Math.sin(angle) * 14 },
        ai: {
          archetype: 'guard',
          squadId: 'swarm_callin',
          motive: 'hold',
          engagementTrigger: 'never',
        },
      });
      spec.data = spec.data || {};
      spec.data.swarmCallin = 'decoy';
      const body = this._spawnAlly(st, spec, DECOY_TTL_S);
      if (body) this._emit(st, 'swarm:callinDeployed', { callinId: 'decoy', id: body.id });
      return !!body;
    },

    _fields() {
      return this._registry && typeof this._registry.get === 'function' ? this._registry.get('fields') : null;
    },

    _expireDomes(st) {
      if (!this._domes.length) return;
      const now = st.simTime || 0;
      const fields = this._fields();
      this._domes = this._domes.filter((dome) => {
        if (now < dome.untilS) return true;
        if (fields && typeof fields.unregisterExternal === 'function') fields.unregisterExternal('swarm_callin_shield_dome');
        return false;
      });
    },

    /** The one trigger a called ally has: the nearest thing in the room, mite or ship. */
    _alliesShoot(st) {
      if (!this._allies.length) return;
      const arena = this._registry?.get?.('swarmArena');
      const weapons = this._registry?.get?.('weapons');
      const pack = this._helpers?.pack;
      if ((!pack && typeof arena?.queryBroodTarget !== 'function') || typeof weapons?._spawnProjectile !== 'function') return;
      for (const [i, { body }] of this._allies.entries()) {
        const beat = ALLY_BEAT[body?.data?.swarmCallin];
        if (!beat || body.alive === false || (st.tick + i * 6) % beat !== 0) continue;
        const ask = { from: body.pos, range: ALLY_RANGE_WU };
        const mite = pack ? pack.nearest(ask) : arena.queryBroodTarget(ask);
        const target = nearestHostileHull(st, body.pos, mite ? Math.hypot(mite.pos.x - body.pos.x, mite.pos.z - body.pos.z) : ALLY_RANGE_WU) || mite;
        if (!target) continue;
        const dir = solveLeadAngle(body, target, ALLY_MOUNT.projSpeed);
        weapons._spawnProjectile(body, ALLY_MOUNT, ALLY_GUN, dir, target, false, st, {});
        this._emit(st, 'combat:fire', { ownerId: body.id, ownerGeneration: body.occupantGeneration,
          weaponId: ALLY_GUN.id, hardpointIdx: 0, origin: { x: body.pos.x, z: body.pos.z }, dir });
      }
    },

    _expireAllies(st) {
      if (!this._allies.length) return;
      const now = st.simTime || 0;
      this._allies = this._allies.filter((entry) => {
        if (!entry.body || entry.body.alive === false) return false;
        if (now < entry.deadlineS) return true;
        this._despawn(entry.body);
        return false;
      });
    },

    _releaseAllies() {
      for (const entry of this._allies) {
        if (!entry.body || entry.body.alive === false) continue;
        this._despawn(entry.body);
      }
      this._allies.length = 0;
    },

    /** Remove one called body through the arena's own seam, or honestly kill it without one. */
    _despawn(body) {
      const despawn = this._helpers && this._helpers.despawnEntity;
      if (typeof despawn === 'function') despawn.call(this._helpers, body.id);
      else body.alive = false;
    },

    _releaseDomes() {
      const fields = this._fields();
      if (this._domes.length && fields && typeof fields.unregisterExternal === 'function') {
        fields.unregisterExternal('swarm_callin_shield_dome');
      }
      this._domes.length = 0;
    },

    _emit(st, event, payload) {
      if (this._bus && typeof this._bus.emit === 'function') this._bus.emit(event, payload);
    },
  };
  return api;
}
