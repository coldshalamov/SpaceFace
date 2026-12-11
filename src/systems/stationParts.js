// fh2-u-station-parts — a station part you can break: the fuel tank.
//
// First slice: ONE part (the fuel tank) on ONE station kind (trade_hub — Helios Station on the
// ordinary new-game route, where the tank sits on the approach side of the station in the opening
// frame). The tank is a real anchored body (a payload-pressure vessel with its own hp, spawned
// beside its station, shot by bolts and beams alike — beams reach it through the PART core flag,
// the same admission shield-pylon endpoints ride). Shooting it is shooting the station: law
// reads it lawful through protectedBodies and the existing crime rules open the same incident.
//
// WHEN IT BLOWS (entity:killed, the ordinary combat kill — explosion VFX, floor marks and the
// positioned death voice all ride that receipt, plus a routed explosive blast through the combat
// kernel, never a second blast path): the core crew starts rebuilding at once. A scorched wreck
// body stays on the spar where the tank stood, a welder drone holds station on it throwing arc
// sparks, and the berth's fuel consequence runs through the EXISTING price paths — docked refuel
// dearer (stationServiceMult), fuel-commodity buys dearer (the economy quote fold) — until the
// repair deadline (150 sim-seconds = six game hours on the 600 s world day) passes. Then the
// wreck and welder leave, a full tank stands again, and prices fall back on the same reads.
//
// STATE: state.stationParts[stationId].fuelTank is the live row (absent = intact full-hp tank,
// so old saves load intact by construction). The durable mirror rides story flags
// (STATION_PART_FLAGS_KEY) — the bouncer records pattern — because the save envelope's section
// table is another owner's lane; serialize()/deserialize() expose the same rows for it.
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import {
  STATION_PART_DEFS, STATION_PART_FLAGS_KEY, stationPartDefForStationType, stationPartsBag,
  stationPartRow, normalizeStationPartRow, stationLifeProfile,
} from '../data/stationLife.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';

const SYNC_PERIOD_S = 0.5;      // calendar-clock sweep cadence (the parts system rides that clock)
const SPARK_PERIOD_S = 2.5;     // welder arc cadence while a crew rebuilds
const SPARK_RANGE_WU = 1200;    // arcs only play near the action
const WELDER_HOLD_MARGIN_WU = 4;

function cloneRows(bag) {
  const out = {};
  if (!bag || typeof bag !== 'object') return out;
  for (const [stationId, byPart] of Object.entries(bag)) {
    const row = byPart && typeof byPart === 'object' ? normalizeStationPartRow(byPart.fuelTank) : null;
    if (row) out[stationId] = { fuelTank: row };
  }
  return out;
}

function rowsFromSource(source) {
  // Accept either a bare bag ({[stationId]: {fuelTank: row}}) or a serialize() envelope.
  const bag = source && typeof source === 'object' && source.parts && typeof source.parts === 'object'
    ? source.parts : source;
  return cloneRows(bag);
}

export function createStationParts() {
  return {
    name: 'stationParts',

    init(ctx) {
      this.destroy();
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.helpers = ctx.helpers || {};
      this.registry = ctx.registry || null;
      this._unsubs = [];
      this._sparkAt = new Map();   // stationId -> simTime of last welder arc (session only)
      this._nextSyncAt = 0;
      const on = (event, fn) => {
        const off = this.bus?.on?.(event, fn);
        if (typeof off === 'function') this._unsubs.push(off);
      };
      on('sector:enter', () => { this._nextSyncAt = 0; this._sync(); });
      on('save:loaded', () => { this._sparkAt.clear(); this._restoreMirror(); this._nextSyncAt = 0; this._sync(); });
      on('game:newGame', () => {
        this._sparkAt.clear();
        const bag = stationPartsBag(this.state);
        if (bag) for (const k of Object.keys(bag)) delete bag[k];
        this._writeMirror();
        this._removeOwned();
        this._nextSyncAt = 0;
        this._sync();
      });
      on('combat:damage', (p) => this._onDamage(p));
      on('entity:killed', (p) => this._onKilled(p));
      this._restoreMirror();
      this._sync();
    },

    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      this._removeOwned();
    },

    // ── durable row mirror (story flags; absent key = every tank intact) ──────────────────────
    _flags() {
      const s = this.state;
      if (!s) return null;
      if (!s.story || typeof s.story !== 'object') s.story = {};
      if (!s.story.flags || typeof s.story.flags !== 'object') s.story.flags = {};
      return s.story.flags;
    },
    _writeMirror() {
      const flags = this._flags();
      if (!flags) return;
      const rows = cloneRows(this.state?.stationParts);
      if (Object.keys(rows).length) flags[STATION_PART_FLAGS_KEY] = rows;
      else delete flags[STATION_PART_FLAGS_KEY];
    },
    _restoreMirror() {
      const flags = this._flags();
      const restored = flags ? rowsFromSource(flags[STATION_PART_FLAGS_KEY]) : {};
      const bag = stationPartsBag(this.state);
      if (!bag) return;
      for (const k of Object.keys(bag)) delete bag[k];
      Object.assign(bag, restored);
    },
    _setRow(stationId, row) {
      const bag = stationPartsBag(this.state);
      if (!bag || !stationId) return;
      if (row) bag[stationId] = { fuelTank: row };
      else delete bag[stationId];
      this._writeMirror();
    },

    serialize() {
      return { version: 1, parts: cloneRows(this.state?.stationParts) };
    },
    deserialize(data) {
      if (!data || typeof data !== 'object') return;
      const restored = rowsFromSource(data);
      const bag = stationPartsBag(this.state);
      if (!bag) return;
      for (const k of Object.keys(bag)) delete bag[k];
      Object.assign(bag, restored);
      this._sparkAt?.clear();
      this._writeMirror();
      this._nextSyncAt = 0;
    },

    // ── entity scans ──────────────────────────────────────────────────────────────────────────
    _adventure(state) {
      const kind = state?.run?.kind;
      // Survival/Crucible runs have no berths and no tanks; every other lane (adventure boot,
      // lab harnesses without a run kind) may host them.
      return kind !== 'survival';
    },
    _entities(state) {
      const s = state || this.state;
      if (Array.isArray(s?.entityList)) return s.entityList;
      if (s?.entities && typeof s.entities.values === 'function') return [...s.entities.values()];
      return [];
    },
    _entityById(id) {
      const s = this.state;
      return s?.entities?.get?.(id) || this._entities(s).find((e) => e && e.id === id) || null;
    },
    _stations() {
      return this._entities().filter((e) => e && e.alive !== false && e.type === 'station'
        && e.pos && e.data && typeof e.data.stationId === 'string'
        && stationPartDefForStationType(e.data.stationTypeId)
        && e.data.isGate !== true && e.data.dockless !== true);
    },
    _findPart(stationId, wreck) {
      for (const e of this._entities()) {
        if (!e || e.alive === false || !e.data) continue;
        if (e.data.stationPartId !== 'fuelTank' || e.data.stationId !== stationId) continue;
        const isWreck = e.data.stationPartWreck === true;
        if (wreck ? isWreck : !isWreck) return e;
      }
      return null;
    },
    _findWelder(stationId) {
      for (const e of this._entities()) {
        if (e && e.alive !== false && e.data?.stationPartWelder === true
          && e.data?.welderForStationId === stationId) return e;
      }
      return null;
    },
    _removeEntity(e) {
      if (e && e.alive !== false && typeof this.helpers?.removeEntity === 'function') {
        try { this.helpers.removeEntity(e.id); } catch (_) { /* already retired */ }
      }
    },
    _removeOwned() {
      for (const e of this._entities()) {
        if (e && e.alive !== false && e.data
          && (e.data.stationPartId === 'fuelTank' || e.data.stationPartWelder === true)) {
          this._removeEntity(e);
        }
      }
    },

    /** The tank's berth on its station: approach-side (toward the sector origin), swung 0.6 rad
     *  off the dock lane, clear of the station's main collision sphere. Deterministic. */
    _anchor(station, def) {
      const origin = sectorGlobalOrigin(this.state?.world?.currentSectorId);
      let dx = 1, dz = 0;
      if (origin && station.pos) {
        dx = origin.x - station.pos.x; dz = origin.z - station.pos.z;
        const len = Math.hypot(dx, dz);
        if (len > 1) { dx /= len; dz /= len; } else { dx = 1; dz = 0; }
      }
      const a = Math.atan2(dz, dx) + 0.6;
      dx = Math.cos(a); dz = Math.sin(a);
      // Outboard of the dock ring (dockRadius), not tucked into the collision sphere: the tank
      // must read as its own mounted vessel on the approach side, clear of the ring silhouette.
      const dist = (station.data?.dockRadius || station.radius || 72) + def.radius * 0.35;
      return {
        x: station.pos.x + dx * dist, z: station.pos.z + dz * dist, dx, dz, ang: a,
      };
    },
    _seat(entity, x, z) {
      if (!entity || !entity.pos) return;
      const dx = entity.pos.x - x, dz = entity.pos.z - z;
      if (dx * dx + dz * dz > 4) {
        entity.pos.x = x; entity.pos.z = z;
        if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
      }
    },

    _tankSpec(station, def, anchor, hp) {
      const stationId = station.data.stationId;
      const stationName = station.data.name || stationId;
      return {
        type: 'payload', pos: { x: anchor.x, z: anchor.z }, vel: { x: 0, z: 0 }, rot: anchor.ang || 0,
        radius: def.radius, mass: def.mass, hull: hp, hullMax: def.hp, collides: true,
        team: 0, factionId: station.factionId || station.data.factionId || null,
        physicsBody: { dynamic: false, ccd: false, mass: def.mass, radius: def.radius },
        flags: { persistent: true },
        data: {
          stationPartId: 'fuelTank', stationId, stationTypeId: def.stationTypeId,
          factionId: station.factionId || station.data.factionId || null,
          payloadType: 'station_fuel_tank', masslineTetherable: false,
          name: `${stationName} fuel tank`, scanLabel: 'Fuel Tank',
          label: `${stationName} fuel tank`,
        },
      };
    },
    _wreckSpec(station, def, anchor) {
      const stationId = station.data.stationId;
      const stationName = station.data.name || stationId;
      return {
        type: 'payload', pos: { x: anchor.x, z: anchor.z }, vel: { x: 0, z: 0 }, rot: anchor.ang || 0,
        radius: Math.round(def.radius * 0.62), mass: def.mass, hull: 1, hullMax: 1, collides: true,
        team: 0, factionId: station.factionId || station.data.factionId || null,
        physicsBody: { dynamic: false, ccd: false, mass: def.mass, radius: Math.round(def.radius * 0.62) },
        flags: { persistent: true, invuln: true },
        data: {
          stationPartId: 'fuelTank', stationPartWreck: true, stationId, stationTypeId: def.stationTypeId,
          factionId: station.factionId || station.data.factionId || null,
          payloadType: 'station_fuel_tank', masslineTetherable: false,
          name: `${stationName} fuel tank wreck`, scanLabel: 'Fuel Tank Wreck',
          label: `${stationName} fuel tank wreck`,
        },
      };
    },
    _welderSpec(station, def, anchor) {
      const stationId = station.data.stationId;
      const post = { x: anchor.x + anchor.dx * (def.radius + 12), z: anchor.z + anchor.dz * (def.radius + 12) };
      return {
        type: 'drone', pos: post, vel: { x: 0, z: 0 }, rot: 0,
        radius: 6, mass: 40, hull: 150, hullMax: 150, collides: true,
        team: 0, factionId: station.factionId || station.data.factionId || null,
        homeSectorId: station.data.homeSectorId || station.data.sectorId || null,
        data: {
          stationPartWelder: true, welderForStationId: stationId,
          parentType: 'story_prop',
          name: 'Repair crew welder', scanLabel: 'Repair Crew Welder',
          label: 'Repair Crew Welder',
        },
      };
    },
    _welderPost(def, anchor) {
      return { x: anchor.x + anchor.dx * (def.radius + 12), z: anchor.z + anchor.dz * (def.radius + 12) };
    },

    _ensurePart(station) {
      const def = stationPartDefForStationType(station.data.stationTypeId);
      if (!def) return;
      const stationId = station.data.stationId;
      const row = stationPartRow(this.state, stationId, def.id);
      const anchor = this._anchor(station, def);
      const tank = this._findPart(stationId, false);
      const wreck = this._findPart(stationId, true);
      const down = !!row && (row.state === 'destroyed' || row.state === 'repairing');
      if (down) {
        if (tank) this._removeEntity(tank);
        const liveWreck = wreck && wreck.alive !== false ? wreck : null;
        if (!liveWreck && this.helpers?.spawnEntity) this.helpers.spawnEntity(this._wreckSpec(station, def, anchor));
        else if (liveWreck) this._seat(liveWreck, anchor.x, anchor.z);
        this._ensureWelder(station, def, anchor);
        return;
      }
      if (wreck) this._removeEntity(wreck);
      const welder = this._findWelder(stationId);
      if (welder) this._removeEntity(welder);
      if (tank) {
        this._seat(tank, anchor.x, anchor.z);
        if (row && row.state === 'damaged' && Number.isFinite(Number(row.hp))
          && Math.abs((Number(tank.hull) || 0) - Number(row.hp)) > 0.001) {
          tank.hull = Math.min(def.hp, Math.max(1, Number(row.hp)));
        }
        return;
      }
      if (this.helpers?.spawnEntity) {
        const hp = row && row.state === 'damaged' && Number.isFinite(Number(row.hp))
          ? Math.min(def.hp, Math.max(1, Number(row.hp))) : def.hp;
        this.helpers.spawnEntity(this._tankSpec(station, def, anchor, hp));
      }
    },

    _ensureWelder(station, def, anchor) {
      const stationId = station.data.stationId;
      const existing = this._findWelder(stationId);
      if (existing) {
        const post = this._welderPost(def, anchor);
        if (post && existing.pos && (existing.mass > 0)) {
          const dx = post.x - existing.pos.x, dz = post.z - existing.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > WELDER_HOLD_MARGIN_WU) {
            const vx = existing.vel && Number.isFinite(existing.vel.x) ? existing.vel.x : 0;
            const vz = existing.vel && Number.isFinite(existing.vel.z) ? existing.vel.z : 0;
            queuePhysicsImpulse(existing, {
              x: ((dx / d) * 8 - vx) * existing.mass,
              z: ((dz / d) * 8 - vz) * existing.mass,
            }, { tick: this.state?.tick });
          }
        }
        return existing;
      }
      if (!this.helpers?.spawnEntity) return null;
      const spawned = this.helpers.spawnEntity(this._welderSpec(station, def, anchor));
      return spawned || null;
    },

    _routeDamage(request) {
      if (typeof this.helpers?.routeCombatDamage === 'function') return this.helpers.routeCombatDamage(request);
      const combat = this.registry?.get?.('combat');
      if (combat?.kernel && typeof combat.kernel.routeDamage === 'function') return combat.kernel.routeDamage(request);
      if (typeof combat?.ensureKernel === 'function') return combat.ensureKernel().routeDamage(request);
      const actions = this.registry?.get?.('actions');
      if (actions?.kernel && typeof actions.kernel.routeDamage === 'function') return actions.kernel.routeDamage(request);
      this.bus?.emit?.('combat:routeDamage', request);
      return null;
    },

    _blast(state, stationId, def, at, killerId) {
      for (const e of this._entities(state)) {
        if (!e || e.alive === false || !e.pos) continue;
        if (e.type !== 'ship' && e.type !== 'drone') continue;
        if (e.data?.stationPartWelder === true) continue; // the crew drone rides out its own fire
        const dx = e.pos.x - at.x, dz = e.pos.z - at.z;
        const d = Math.hypot(dx, dz);
        if (d > def.blastRadius) continue;
        const damage = Math.max(5, def.blastDamage * (1 - 0.6 * (d / def.blastRadius)));
        this._routeDamage({
          attackerId: killerId != null ? killerId : null,
          targetId: e.id,
          packet: scalarHitToDamagePacket({
            damage, damageType: 'explosive',
            pos: { x: at.x, z: at.z },
            source: { kind: 'stationPart', id: stationId },
          }),
          origin: { kind: 'explosion', id: 'fuelTank', stationId },
        });
      }
    },

    _announce(stationId, text, category, ttl = 8) {
      const profile = stationLifeProfile(this.state, stationId);
      this.bus?.emit?.('comms:popup', {
        id: `stationpart_fuel_${stationId}_${Math.floor(Number(this.state?.simTime) || 0)}`,
        sender: profile ? `${profile.stationName} public address` : 'Station public address',
        category, persist: false, text, ttl,
      });
    },

    _onDamage(p) {
      if (!p || !(Number(p.applied) > 0) || p.targetId == null) return;
      const target = this._entityById(p.targetId);
      if (!target || target.data?.stationPartId !== 'fuelTank' || target.data?.stationPartWreck === true) return;
      const stationId = target.data.stationId;
      const def = STATION_PART_DEFS.fuelTank;
      const hull = p.after && Number.isFinite(Number(p.after.hull)) ? Number(p.after.hull) : Number(target.hull);
      if (!Number.isFinite(hull)) return;
      const prev = stationPartRow(this.state, stationId, def.id);
      if (prev && (prev.state === 'destroyed' || prev.state === 'repairing')) return; // the kill owns the row now
      if (hull <= 0) {
        this._setRow(stationId, {
          hp: 0, state: 'damaged', destroyedAt: prev?.destroyedAt ?? null, repairUntil: null,
          lastAttackerId: p.attackerId != null ? p.attackerId : prev?.lastAttackerId ?? null,
        });
        return;
      }
      this._setRow(stationId, {
        hp: Math.min(def.hp, hull), state: 'damaged',
        destroyedAt: prev?.destroyedAt ?? null, repairUntil: null,
        lastAttackerId: p.attackerId != null ? p.attackerId : prev?.lastAttackerId ?? null,
      });
    },

    _onKilled(p) {
      if (!p || p.id == null) return;
      const victim = this._entityById(p.id);
      const data = victim?.data || {};
      // The kill receipt is the producer on the ordinary route; pos/type ride it when the body
      // is already retired from the live scans.
      const stationId = data.stationId || (p.type === 'payload' ? null : null);
      if (!stationId || data.stationPartId !== 'fuelTank' || data.stationPartWreck === true) return;
      const def = STATION_PART_DEFS.fuelTank;
      const now = Number(this.state?.simTime) || 0;
      const prev = stationPartRow(this.state, stationId, def.id);
      if (prev && (prev.state === 'destroyed' || prev.state === 'repairing')) return; // one blow, one row
      const at = (victim && victim.pos) || p.pos || { x: 0, z: 0 };
      this._setRow(stationId, {
        hp: 0, state: 'repairing', destroyedAt: now, repairUntil: now + def.repairS,
        lastAttackerId: p.killerId != null ? p.killerId : prev?.lastAttackerId ?? null,
      });
      this._blast(this.state, stationId, def, at, p.killerId);
      const profile = stationLifeProfile(this.state, stationId);
      const stationName = profile ? profile.stationName : (data.name || 'The station');
      this.bus?.emit?.('toast', {
        text: `${stationName} fuel tank is burning — pump prices are up until the crew rebuilds it.`,
        kind: 'warn', ttl: 7,
      });
      this._announce(stationId,
        `${profile ? `${profile.prefix} crew` : 'Crew'} to the fuel farm — the tank is down and the pumps run dear until she's rebuilt.`,
        'warning');
      this._nextSyncAt = 0;
      this._sync();
    },

    _completeRepair(stationId, station) {
      this._setRow(stationId, null);
      this._sparkAt.delete(stationId);
      const wreck = this._findPart(stationId, true);
      if (wreck) this._removeEntity(wreck);
      const welder = this._findWelder(stationId);
      if (welder) this._removeEntity(welder);
      const profile = stationLifeProfile(this.state, stationId);
      const stationName = profile ? profile.stationName : stationId;
      this.bus?.emit?.('toast', {
        text: `${stationName} fuel tank rebuilt — pump prices are back to normal.`,
        kind: 'good', ttl: 6,
      });
      this._announce(stationId, 'The fuel tank stands again. Pump prices are normal — mind your lanes.', 'info', 7);
      if (station) this._ensurePart(station);
    },

    _spark(stationId, def, anchor) {
      const state = this.state;
      const now = Number(state?.simTime) || 0;
      const last = this._sparkAt.get(stationId);
      if (Number.isFinite(last) && now - last < SPARK_PERIOD_S) return;
      const player = state?.playerId != null ? this._entityById(state.playerId) : null;
      if (player?.pos && Math.hypot(player.pos.x - anchor.x, player.pos.z - anchor.z) > SPARK_RANGE_WU) return;
      this._sparkAt.set(stationId, now);
      const wreck = this._findPart(stationId, true);
      const welder = this._findWelder(stationId);
      this.bus?.emit?.('presentation:vfxCue', {
        id: 'stationPart.weld', lane: 'utility', particles: 14, lights: 1, magnitude: 0.8,
        position: { x: anchor.x, z: anchor.z }, material: 'energy',
        sourceId: welder ? welder.id : null, targetId: wreck ? wreck.id : null,
        flashReduced: true,
      });
      this.bus?.emit?.('audio:cue', { id: 'sfx_station_machinery', position: { x: anchor.x, z: anchor.z }, gain: 0.25 });
    },

    _sync() {
      const state = this.state;
      if (!state) return;
      if (!this._adventure(state)) { this._removeOwned(); return; }
      const now = Number(state.simTime) || 0;
      // Repair deadlines settle first: an expired row clears (and its price consequence ends)
      // whether or not its station is in this sector — the crew works berth-side regardless.
      const bag = state.stationParts;
      if (bag && typeof bag === 'object') {
        for (const stationId of Object.keys(bag)) {
          const row = stationPartRow(state, stationId, 'fuelTank');
          if (row && row.state === 'repairing' && Number.isFinite(Number(row.repairUntil))
            && now >= Number(row.repairUntil)) {
            const station = this._stations().find((s) => s.data.stationId === stationId) || null;
            this._completeRepair(stationId, station);
          }
        }
      }
      const stations = this._stations();
      const liveIds = new Set(stations.map((s) => s.data.stationId));
      // Orphans: parts whose station left the sector go with it — no husk drifting in a
      // neighbour's airspace, no welder holding a post in an empty sector.
      for (const e of [...this._entities()]) {
        if (!e || e.alive === false || !e.data) continue;
        const ownerStationId = e.data.stationPartWelder === true ? e.data.welderForStationId : e.data.stationId;
        if ((e.data.stationPartId === 'fuelTank' || e.data.stationPartWelder === true)
          && ownerStationId && !liveIds.has(ownerStationId)) {
          this._removeEntity(e);
        }
      }
      for (const station of stations) {
        this._ensurePart(station);
        const row = stationPartRow(state, station.data.stationId, 'fuelTank');
        if (row && row.state === 'repairing') {
          const def = stationPartDefForStationType(station.data.stationTypeId);
          if (def) this._spark(station.data.stationId, def, this._anchor(station, def));
        }
      }
    },

    update(dt, state) {
      const s = state || this.state;
      if (!s) return;
      if (s !== this.state) this.state = s;
      const now = Number(s.simTime) || 0;
      if (now < (Number(this._nextSyncAt) || 0)) return;
      this._nextSyncAt = now + SYNC_PERIOD_S;
      this._sync();
    },
  };
}

export const stationParts = createStationParts();
export default stationParts;
