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
// dearer (stationServiceMult), fuel-commodity buys dearer (the economy quote fold). The repair is
// a real contest (fh2-u-station-parts-F): progress only advances while the welder lives, so
// shooting the welder down freezes the deadline and the price spike runs until a replacement
// crew musters two game hours later and finishes the job. When the work completes the wreck and
// welder leave, a full tank stands again, and prices fall back on the same reads.
//
// STATE: state.stationParts[stationId].fuelTank is the live row (absent = intact full-hp tank,
// so old saves load intact by construction). The durable mirror rides story flags
// (STATION_PART_FLAGS_KEY) — the bouncer records pattern — because the save envelope's section
// table is another owner's lane; that mirror is the only save seam (there is no section-table
// serialize/deserialize pair: the save envelope clones state.story whole).
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { resolveCollisionProxyManifest, resolveCorridorAxisWorld } from '../data/collisionProxyManifests.js';
import {
  STATION_PART_DEFS, STATION_PART_FLAGS_KEY, stationPartDefForStationType, stationPartsBag,
  stationPartRow, normalizeStationPartRow, stationLifeProfile,
} from '../data/stationLife.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { entityIndexReady } from '../core/entityIndexRead.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';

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
      // bodyId -> stationId, captured at spawn: a kill receipt whose body already retired from
      // the live scans still names its station (the row would otherwise drop the kill).
      this._partStationByBody = new Map();
      this._welderBodyIds = new Set();
      this._wreckBodyIds = new Set();
      this._nextSyncAt = 0;
      this._stationScratch = [];
      this._payloadScratch = [];
      this._droneScratch = [];
      this._partBodyScratch = [];
      this._blastScratch = [];
      const on = (event, fn) => {
        const off = this.bus?.on?.(event, fn);
        if (typeof off === 'function') this._unsubs.push(off);
      };
      on('sector:enter', () => { this._nextSyncAt = 0; this._sync(); });
      // Entity ids recycle (the allocator hands a retired slot to the next spawn), so a
      // body-id binding from the outgoing session must not survive a load or a new game:
      // the _sync below re-registers only bodies that are actually live. Same precedent
      // as asteroidFormations clearing its destroyed-body set on save:loaded.
      on('save:loaded', () => {
        this._sparkAt.clear();
        this._partStationByBody?.clear(); this._welderBodyIds?.clear(); this._wreckBodyIds?.clear();
        this._restoreMirror(); this._nextSyncAt = 0; this._sync();
      });
      on('game:newGame', () => {
        this._sparkAt.clear();
        this._partStationByBody?.clear(); this._welderBodyIds?.clear(); this._wreckBodyIds?.clear();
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
      this._partStationByBody?.clear();
      this._welderBodyIds?.clear();
      this._wreckBodyIds?.clear();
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

    _registerBody(entity, stationId) {
      if (!entity || entity.id == null || !stationId) return;
      this._partStationByBody?.set(entity.id, stationId);
      if (entity.data?.stationPartWelder === true) this._welderBodyIds?.add(entity.id);
      if (entity.data?.stationPartWreck === true) this._wreckBodyIds?.add(entity.id);
    },

    // ── entity scans ──────────────────────────────────────────────────────────────────────────
    _adventure(state) {
      const kind = state?.run?.kind;
      // Survival/Crucible runs have no berths and no tanks; every other lane (adventure boot,
      // lab harnesses without a run kind) may host them.
      return kind !== 'survival';
    },
    _order(state) {
      return Array.isArray((state || this.state)?.entityList) ? 'list' : 'map';
    },
    _entityById(id) {
      const s = this.state;
      const direct = s?.entities?.get?.(id);
      if (direct) return direct;
      return Array.isArray(s?.entityList) ? (s.entityList.find((e) => e && e.id === id) || null) : null;
    },
    _partStation(e) {
      return !!(e && e.alive !== false && e.type === 'station'
        && e.pos && e.data && typeof e.data.stationId === 'string'
        && stationPartDefForStationType(e.data.stationTypeId)
        && e.data.isGate !== true && e.data.dockless !== true);
    },
    _stations(state = this.state) {
      const s = state || this.state;
      const lane = queryLane(s, 'stations', this._stationScratch || (this._stationScratch = []), this._order(s));
      const out = [];
      for (let i = 0; i < lane.length; i++) if (this._partStation(lane[i])) out.push(lane[i]);
      if (this._stationScratch) this._stationScratch.length = 0;
      return out;
    },
    _stationFor(state, stationId) {
      if (!state || !stationId) return null;
      const index = state.entityIndex;
      const indexed = entityIndexReady(state) && index?.byStationId instanceof Map
        ? index.byStationId.get(stationId) : null;
      if (this._partStation(indexed) && indexed.data.stationId === stationId) return indexed;
      const lane = queryLane(state, 'stations', this._stationScratch || (this._stationScratch = []), this._order(state));
      let found = null;
      for (let i = 0; i < lane.length; i++) {
        const station = lane[i];
        if (this._partStation(station) && station.data.stationId === stationId) { found = station; break; }
      }
      if (this._stationScratch) this._stationScratch.length = 0;
      return found;
    },
    _findPart(stationId, wreck) {
      const state = this.state;
      const lane = queryLane(state, 'payloads', this._payloadScratch || (this._payloadScratch = []), this._order(state));
      let found = null;
      for (let i = 0; i < lane.length; i++) {
        const e = lane[i];
        if (!e || !e.data) continue;
        if (e.data.stationPartId !== 'fuelTank' || e.data.stationId !== stationId) continue;
        const isWreck = e.data.stationPartWreck === true;
        if (wreck ? isWreck : !isWreck) { found = e; break; }
      }
      if (this._payloadScratch) this._payloadScratch.length = 0;
      return found;
    },
    _findWelder(stationId) {
      const state = this.state;
      const lane = queryLane(state, 'drones', this._droneScratch || (this._droneScratch = []), this._order(state));
      let found = null;
      for (let i = 0; i < lane.length; i++) {
        const e = lane[i];
        if (e && e.alive !== false && e.data?.stationPartWelder === true
          && e.data?.welderForStationId === stationId) { found = e; break; }
      }
      if (this._droneScratch) this._droneScratch.length = 0;
      return found;
    },
    _removeEntity(e) {
      // Unbind the body's id in the same breath: ids recycle, and a stale binding would
      // name this station for whatever hull takes the slot next.
      if (e && e.id != null) {
        this._partStationByBody?.delete(e.id);
        this._welderBodyIds?.delete(e.id);
        this._wreckBodyIds?.delete(e.id);
      }
      if (e && e.alive !== false && typeof this.helpers?.removeEntity === 'function') {
        try { this.helpers.removeEntity(e.id); } catch (_) { /* already retired */ }
      }
    },
    _removeOwned() {
      const state = this.state;
      const lane = queryTypes(state, ['payload', 'drone'],
        this._partBodyScratch || (this._partBodyScratch = []), this._order(state));
      const owned = [];
      for (let i = 0; i < lane.length; i++) {
        const e = lane[i];
        if (e && e.alive !== false && e.data
          && (e.data.stationPartId === 'fuelTank' || e.data.stationPartWelder === true)) owned.push(e);
      }
      if (this._partBodyScratch) this._partBodyScratch.length = 0;
      for (let i = 0; i < owned.length; i++) this._removeEntity(owned[i]);
    },

    /** Seat the tank on the flank of the actual approach lane. The hull's docking
     *  gap can be rotated away from the sector origin by the collision model. */
    _anchor(station, def) {
      const manifest = resolveCollisionProxyManifest(station);
      let a;
      if (manifest?.docking) {
        a = resolveCorridorAxisWorld(station, manifest).bearingRad + Math.PI / 3;
      } else {
        const origin = sectorGlobalOrigin(this.state?.world?.currentSectorId);
        const x = origin ? origin.x - station.pos.x : 0;
        const z = origin ? origin.z - station.pos.z : 0;
        a = (Math.hypot(x, z) > 1 ? Math.atan2(z, x) : 0) + 0.6;
      }
      const dx = Math.cos(a), dz = Math.sin(a);
      // Flush on the flank at the dock ring radius (dockRadius): the upright drum's wall sits
      // on the hull surface there and the bracket struts (drawn to the station, local -X) span
      // the shoulder wedge into the flank — mounted on the station, not floating off it. The
      // collider centre rides with the visual (same anchor feeds both specs).
      const dist = (station.data?.dockRadius || station.radius || 72) + def.radius * 1.15;
      return {
        x: station.pos.x + dx * dist, z: station.pos.z + dz * dist, dx, dz, ang: a,
      };
    },
    _seat(entity, { x, z, ang }) {
      if (!entity || !entity.pos) return;
      const dx = entity.pos.x - x, dz = entity.pos.z - z;
      if (dx * dx + dz * dz > 4) {
        entity.pos.x = x; entity.pos.z = z;
        entity.rot = ang + (entity.data?.stationPartWreck ? 0.4 : 0);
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
        homeSectorId: station.data.homeSectorId || station.data.sectorId || null,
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
      // The burnt drum keeps the tank's footprint (0.9x, slightly rotated in the cradle): the
      // same object, clearly dead — not a shrunken husk.
      const wreckRadius = Math.round(def.radius * 0.9);
      return {
        type: 'payload', pos: { x: anchor.x, z: anchor.z }, vel: { x: 0, z: 0 }, rot: (anchor.ang || 0) + 0.4,
        radius: wreckRadius, mass: def.mass, hull: 1, hullMax: 1, collides: true,
        team: 0, factionId: station.factionId || station.data.factionId || null,
        homeSectorId: station.data.homeSectorId || station.data.sectorId || null,
        physicsBody: { dynamic: false, ccd: false, mass: def.mass, radius: wreckRadius },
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
          factionId: station.factionId || station.data.factionId || null,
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
        if (!liveWreck && this.helpers?.spawnEntity) {
          this._registerBody(this.helpers.spawnEntity(this._wreckSpec(station, def, anchor)), stationId);
        }
        else if (liveWreck) this._seat(liveWreck, anchor);
        this._ensureWelder(station, def, anchor);
        return;
      }
      if (wreck) this._removeEntity(wreck);
      const welder = this._findWelder(stationId);
      if (welder) this._removeEntity(welder);
      if (tank) {
        this._seat(tank, anchor);
        if (row && row.state === 'damaged' && Number.isFinite(Number(row.hp))
          && Math.abs((Number(tank.hull) || 0) - Number(row.hp)) > 0.001) {
          tank.hull = Math.min(def.hp, Math.max(1, Number(row.hp)));
        }
        return;
      }
      if (this.helpers?.spawnEntity) {
        const hp = row && row.state === 'damaged' && Number.isFinite(Number(row.hp))
          ? Math.min(def.hp, Math.max(1, Number(row.hp))) : def.hp;
        this._registerBody(this.helpers.spawnEntity(this._tankSpec(station, def, anchor, hp)), stationId);
      }
    },

    _ensureWelder(station, def, anchor) {
      const stationId = station.data.stationId;
      const existing = this._findWelder(stationId);
      if (!existing) {
        // Crew contest: a shot-down welder is replaced only after the crew-replacement delay
        // (two game hours). Until the muster time the repair clock stays frozen in _sync.
        const row = stationPartRow(this.state, stationId, 'fuelTank');
        const nextAt = row && row.nextWelderAt != null && Number.isFinite(Number(row.nextWelderAt))
          ? Number(row.nextWelderAt) : null;
        if (nextAt != null && (Number(this.state?.simTime) || 0) < nextAt) return null;
      }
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
      if (spawned) {
        this._registerBody(spawned, stationId);
        // The replacement mustered: clear the contest bookkeeping so work resumes now.
        const row = stationPartRow(this.state, stationId, 'fuelTank');
        if (row && (row.nextWelderAt != null || row.welderDownAt != null)) {
          this._setRow(stationId, { ...row, welderDownAt: null, nextWelderAt: null, lastSyncAt: Number(this.state?.simTime) || 0 });
        }
      }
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
      const lane = queryLane(state, 'shipLike', this._blastScratch || (this._blastScratch = []), this._order(state));
      const targets = lane.slice();
      if (this._blastScratch) this._blastScratch.length = 0;
      for (let i = 0; i < targets.length; i++) {
        const e = targets[i];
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
      // The kill receipt is the producer on the ordinary route; when the body already retired
      // from the live scans, the spawn-time body->station map still names its station.
      const mappedStationId = this._partStationByBody?.get(p.id) || null;
      // The welder falling is the contest: stamp the replacement muster time now; _sync freezes
      // the repair clock until the replacement crew arrives. The id set is only a fallback for
      // a body that already retired from the live scans — a live victim without the welder
      // flag is a different hull that recycled the slot, never the crew (the same guard the
      // retired-tank branch below already applies).
      const retiredWelder = !victim && this._welderBodyIds?.has(p.id);
      if (data.stationPartWelder === true || retiredWelder) {
        const stationId = data.welderForStationId || mappedStationId;
        if (stationId) {
          const def = STATION_PART_DEFS.fuelTank;
          const now = Number(this.state?.simTime) || 0;
          const row = stationPartRow(this.state, stationId, def.id);
          if (row && row.state === 'repairing' && row.nextWelderAt == null) {
            this._setRow(stationId, { ...row, welderDownAt: now, nextWelderAt: now + def.welderReplaceS });
          }
        }
        return;
      }
      const stationId = data.stationId || mappedStationId;
      // A retired tank body carries no live data: the spawn-time map names it, and the wreck /
      // welder body-id sets keep a retired wreck or welder from reopening the tank's own row.
      const retiredTank = !victim && !!mappedStationId
        && !this._welderBodyIds?.has(p.id) && !this._wreckBodyIds?.has(p.id);
      if (!stationId || !(data.stationPartId === 'fuelTank' || retiredTank) || data.stationPartWreck === true) return;
      const def = STATION_PART_DEFS.fuelTank;
      const now = Number(this.state?.simTime) || 0;
      const prev = stationPartRow(this.state, stationId, def.id);
      if (prev && (prev.state === 'destroyed' || prev.state === 'repairing')) return; // one blow, one row
      const at = (victim && victim.pos) || p.pos || { x: 0, z: 0 };
      this._setRow(stationId, {
        hp: 0, state: 'repairing', destroyedAt: now, repairUntil: now + def.repairS,
        lastAttackerId: p.killerId != null ? p.killerId : prev?.lastAttackerId ?? null,
        welderDownAt: null, nextWelderAt: null, lastSyncAt: now,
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
      if (wreck) {
        this._partStationByBody?.delete(wreck.id);
        this._wreckBodyIds?.delete(wreck.id);
        this._removeEntity(wreck);
      }
      const welder = this._findWelder(stationId);
      if (welder) {
        this._partStationByBody?.delete(welder.id);
        this._welderBodyIds?.delete(welder.id);
        this._removeEntity(welder);
      }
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
      const def = STATION_PART_DEFS.fuelTank;
      // Capture every owned body's station for the kill-receipt fallback (bodies materialized
      // before this system booted, or restored by a load, register here on the first sweep).
      const ownedBodies = queryTypes(state, ['payload', 'drone'],
        this._partBodyScratch || (this._partBodyScratch = []), this._order(state));
      for (let i = 0; i < ownedBodies.length; i++) {
        const e = ownedBodies[i];
        if (!e || e.alive === false || !e.data) continue;
        if (e.data.stationPartWelder === true) this._registerBody(e, e.data.welderForStationId);
        else if (e.data.stationPartId === 'fuelTank') this._registerBody(e, e.data.stationId);
      }
      // No scratch clear yet: the orphan pass below reuses this same scan instead of
      // re-querying the lanes. Bodies the repair accounting removes read alive === false
      // (removeEntity stamps it synchronously); bodies it spawns sit on a live station
      // by construction and face the orphan check on the next sync — the same timing
      // _ensurePart's own spawns already had.
      // Repair accounting settles first. A repairing row with no finite deadline (a legacy
      // 'destroyed' row normalized on load, a hand-corrupt save) gets a fresh full crew window
      // now — it must never sit down forever. While the station is here and its welder is dead
      // the clock freezes: the deadline shifts by the elapsed step and the replacement muster
      // time stands, so the price spike lasts until the new crew arrives and finishes. An
      // expired row whose welder was never stamped down completes outright (the crew finished
      // while the station was away), as does any row whose station left the sector.
      const bag = state.stationParts;
      if (bag && typeof bag === 'object') {
        for (const stationId of Object.keys(bag)) {
          const row = stationPartRow(state, stationId, 'fuelTank');
          if (!row || row.state !== 'repairing') continue;
          const until = row.repairUntil != null && Number.isFinite(Number(row.repairUntil))
            ? Number(row.repairUntil) : null;
          if (until == null) {
            this._setRow(stationId, { ...row, repairUntil: now + def.repairS, lastSyncAt: now });
            continue;
          }
          const station = this._stationFor(state, stationId);
          const welderGone = !!station && !this._findWelder(stationId);
          // Only a stamped-down welder (shot down; _onKilled stamps the muster time) freezes the
          // clock. A merely not-yet-spawned welder is _ensurePart's job later in this same sync.
          const stampedDown = row.nextWelderAt != null && Number.isFinite(Number(row.nextWelderAt));
          if (welderGone && stampedDown) {
            const lastSyncAt = row.lastSyncAt != null && Number.isFinite(Number(row.lastSyncAt)) ? Number(row.lastSyncAt) : now;
            const step = Math.max(0, now - lastSyncAt);
            this._setRow(stationId, {
              ...row,
              repairUntil: until + step,
              welderDownAt: row.welderDownAt != null && Number.isFinite(Number(row.welderDownAt)) ? Number(row.welderDownAt) : now,
              lastSyncAt: now,
            });
            continue;
          }
          if (now >= Number(row.repairUntil)) this._completeRepair(stationId, station);
          else if (Number(row.lastSyncAt) !== now) {
            this._setRow(stationId, { ...row, lastSyncAt: now });
          }
        }
      }
      const stations = this._stations();
      const liveIds = new Set(stations.map((s) => s.data.stationId));
      // Orphans: parts whose station left the sector go with it — no husk drifting in a
      // neighbour's airspace, no welder holding a post in an empty sector. Reuses the
      // register scan above (ownedBodies); see the note there.
      const orphans = [];
      for (let i = 0; i < ownedBodies.length; i++) {
        const e = ownedBodies[i];
        if (!e || e.alive === false || !e.data) continue;
        const ownerStationId = e.data.stationPartWelder === true ? e.data.welderForStationId : e.data.stationId;
        if ((e.data.stationPartId === 'fuelTank' || e.data.stationPartWelder === true)
          && ownerStationId && !liveIds.has(ownerStationId)) {
          orphans.push(e);
        }
      }
      if (this._partBodyScratch) this._partBodyScratch.length = 0;
      for (let i = 0; i < orphans.length; i++) this._removeEntity(orphans[i]);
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
