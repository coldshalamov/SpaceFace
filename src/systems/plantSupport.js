import { hash32 } from '../core/rng.js';
import { clamp } from '../core/math.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { liveSwarmRunInProgress } from '../core/runState.js';
import { plantStationById, syncPlantAnchor } from './plantEntityViews.js';
import { beginEncounter, beginOwned, listen, listenIfPresent, unsubscribeSafely } from './plantLifecycle.js';
import { requestTrafficReaction } from './trafficReactionLease.js';
import { isCorridorSector, sectorGlobalOrigin, sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';
import { SECTORS } from '../data/sectors.js';
export * from './plantLifecycle.js';

// Shared by encounter definitions in both modes. Methods run on the individual plant;
// state, entity ownership and subscriptions always stay on that instance.
export function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** The Swarm run this plant may act in, or null. */
export function liveRun() {
  return liveSwarmRunInProgress(this.state);
}

/** The same, for a plant that acts only in the named phases. */
export const runDuring = phases => function () {
  const run = liveSwarmRunInProgress(this.state);
  return run && phases.includes(run.phase) ? run : null;
};

/** A Rope that was let go stays in the book for a while, marked broken. Only a live one holds anything. */
export function liveLink(link) {
  return !!link && (link.state == null || link.state === 'active');
}

export function playerAttached(state, body) {
  const links = state.combat?.attachments?.byId;
  for (const id in links) {
    const link = links[id];
    if (liveLink(link) && String(link.targetId) === String(body.id) && String(link.ownerId) === String(state.playerId)) return true;
  }
  return false;
}

/**
 * The pilot's Line has this body, or his throw still carries it. Until then a scene neither steers
 * it nor takes it away: a scene whose time is up waits for him to let go.
 */
export function inPilotsHands(state, body, now) {
  return !!body && (playerAttached(state, body) || Number(body.data?.thrownByPlayerUntil) > now);
}

// One encounter's capped memory ledger. A clock that ran backwards makes a row
// fresh again. At the cap, rows the caller calls stale (and rewound ones) go
// first, then the oldest; without isStale only the oldest go.
export function cappedRow(memory, key, now, cap, makeRow, isStale) {
  let row = memory.get(key);
  if (row && !(now >= row.lastAt)) row = null;
  if (!row) {
    if (memory.size >= cap) {
      if (isStale) {
        for (const [id, old] of memory) {
          if (!(now >= old.lastAt) || isStale(old, now)) memory.delete(id);
        }
      }
      while (memory.size >= cap) memory.delete(memory.keys().next().value);
    }
    row = makeRow(now);
    memory.set(key, row);
  }
  return row;
}

// Roadside traffic owns its actors and story memory. Individual encounters
// override cleanup for props with leases, and subscribe to their own actions
// after the shared travel and world-replacement listeners.
export const traffic = Object.freeze({
  destroy: destroyOwned,
  _flight: inFlight,
  _now: numericTime,
  _player: playerEntity,
  _entity: findEntity,
  _remove: removeOwned,
  _retire: retireOwned,
  _despawnOwned: despawnOwned,
  _sweepExpired: sweepExpired,
  _dist: distance,
  _cue: spatialCue,
  _comms: trafficComms,
  _capMemory() {
    while (this._memory.size >= this._memoryCap) {
      this._memory.delete(this._memory.keys().next().value);
    }
  },
});

// The chance roll belongs to arrival, before the scene checks its own refusals,
// debts and other conditions. Repeat visits use the same seed and sector.
// Strangers who may be waiting where a pilot comes in. Each used to roll for itself, and eight to fourteen of them
// stood about the same gate talking at once. Those whose roll comes up now take turns: one an arrival.
const arrivals = new WeakMap(); // state -> { waiting: Set of moments, turns, at, sectorId, chosen }

const rollsUp = (tuning, seed, sectorId) => hash32(seed, sectorId, tuning.plId, 'spawn') % 100 < tuning.spawnChancePct;

function waitForArrivals(plant) {
  if (!plant.state) return;
  let row = arrivals.get(plant.state);
  if (!row) arrivals.set(plant.state, row = { waiting: new Set(), turns: new Map(), at: null, sectorId: null, chosen: null });
  row.waiting.add(plant);
}

function chosenOnArrival(plant, seed, sectorId) {
  const { state } = plant;
  waitForArrivals(plant);
  const row = arrivals.get(state);
  const now = plant._now();
  if (row.at === now && row.sectorId === sectorId) return row.chosen === plant;
  let best = null, least = Infinity;
  for (const other of row.waiting) {
    const { tuning } = other._onSectorEnter;
    if (other.state !== state || !rollsUp(tuning, seed, sectorId)) continue;
    const rank = (row.turns.get(tuning.plId) || 0) * 2 ** 32 + hash32(seed, sectorId, tuning.plId, 'turn');
    if (rank < least) { least = rank; best = other; }
  }
  Object.assign(row, { at: now, sectorId, chosen: best });
  if (best) row.turns.set(best._onSectorEnter.tuning.plId, (row.turns.get(best._onSectorEnter.tuning.plId) || 0) + 1);
  return best === plant;
}

/** When somebody was last waiting where the pilot came in, or null. */
export function metOnArrivalAt(state) {
  const row = arrivals.get(state);
  return row?.chosen ? row.at : null;
}

export function chanceOnArrival(tuning, start) {
  return Object.assign(function onSectorEnter(payload) {
    if (this._resetSector) this._resetSector();
    else this._reset('sector_enter');
    if (!this._flight()) return;
    const sectorId = payload?.sectorId || this.state.world?.currentSectorId || 's1';
    const seed = this.state.meta?.seed ?? 1;
    if (!rollsUp(tuning, seed, sectorId) || !chosenOnArrival(this, seed, sectorId)) return;
    start.call(this, seed, sectorId);
  }, { tuning });
}

export function beginTraffic(plant, ctx) {
  beginOwned(plant, ctx);
  const on = listen(plant);
  if (plant._onSectorEnter?.tuning) waitForArrivals(plant);
  if (plant._onSectorEnter) on('sector:enter', (p) => plant._onSectorEnter(p));
  on('sector:exit', () => {
    if (plant._onSectorExit) plant._onSectorExit();
    else if (plant._resetSector) plant._resetSector();
    else plant._reset('sector_exit');
  });
  return on;
}

// Preserve each encounter's own clock, including time elapsed while idle.
// Meetings sleep with no actors or memories. Independent stories may start
// from an empty ledger (a new crossing, or a radio call).
export function trafficTurn(dt) {
  if (!this.state || !this.bus) return;
  this._accum += finite(dt);
  if (this._accum < 1) return;
  this._accum = 0;
  const occupied = this._owned.size || this._memory.size || leavingByPlant.get(this)?.size;
  if (!occupied && !this._stepTraffic) return;
  const now = this._now();
  if (occupied) this._sweepExpired(now);
  if (!this._flight()) return;
  stepLeaving(this);
  if (this._stepTraffic) this._stepTraffic(now);
  else {
    const enc = this._memory.get('enc');
    if (enc) this._stepEncounter(enc, now);
  }
}

export function destroySession() {
  unsubscribeSafely(this);
  this._resetSession();
}

export function simulationTime() {
  return timeOf(this.state);
}

// Radio and tow observers also accept a plain array in standalone scenes.
// Only search the supplied roster. A missing id cannot fall back to a stale list.
export function rosterEntity(state, id) {
  if (id == null) return null;
  const entities = state?.entities;
  if (typeof entities?.get === 'function') return entities.get(id) || null;
  return Array.isArray(entities) ? entities.find(e => e && e.id === id) || null : null;
}

export function findEntity(id) {
  const s = this.state;
  if (id == null || !s) return null;
  if (s.entities && typeof s.entities.get === 'function') return s.entities.get(id) || null;
  if (Array.isArray(s.entityList)) return s.entityList.find((e) => e && e.id === id) || null;
  return null;
}

export function playerEntity() {
  const s = this.state;
  return s && s.entities && typeof s.entities.get === 'function' ? s.entities.get(s.playerId) : null;
}

export function despawnOwned() {
  if (this.helpers && typeof this.helpers.removeEntity === 'function') {
    for (const id of [...(this._owned ? this._owned.keys() : [])]) this.helpers.removeEntity(id);
  }
  if (this._owned) this._owned.clear();
}

export function destroyOwned() {
  for (const off of this._unsubs || []) off();
  this._unsubs = [];
  this._despawnOwned();
  if (this._memory) this._memory.clear();
}

export function numericTime() {
  return finite(this.state && this.state.simTime, 0);
}

export function removeOwned(id) {
  if (id == null) return;
  this._owned.delete(id);
  if (this.helpers && typeof this.helpers.removeEntity === 'function') this.helpers.removeEntity(id);
}

/** This one's part is over. It goes now, or as soon as the pilot lets go of it. */
export function retireOwned(id, now) {
  const row = this._owned.get(id);
  if (row && inPilotsHands(this.state, this.state.entities?.get?.(id), now)) row.expiresAt = now;
  else this._remove(id);
}

// A stranger ship must be created and removed out of the pilot's sight, and stay awake
// flying there: past the near radius it sleeps (activityClassification S3/S4) unless its
// spec carries transitCritical before spawn. OUT_OF_SIGHT_WU is the silentMechanics range.
export const OUT_OF_SIGHT_WU = 640;

export function markTransitCritical(spec) {
  if (spec) {
    spec.data = spec.data || {};
    spec.data.transitCritical = true;
  }
  return spec;
}

const sectorRadiusById = new Map(SECTORS.map((s) => [s.id, finite(s.worldRadius, 4000) || 4000]));

/** A place out of sight of `from` with nothing in it, turning a little further round each try.
 *  When `from` is inside a corridor sector the place must stay inside it too (membership and
 *  hard edge), so a pilot near the edge does not get a stranger spawned in the next sector over. */
export function clearFarPoint(state, from, bearing, distWu = OUT_OF_SIGHT_WU) {
  const sectorId = state?.world?.currentSectorId;
  const origin = sectorId && isCorridorSector(sectorId) ? sectorGlobalOrigin(sectorId) : null;
  const bound = origin ? (sectorRadiusById.get(sectorId) || 4000) + 500 : Infinity;
  const fromInside = !!origin && sectorMembershipAtGlobal(from) === sectorId
    && Math.hypot(finite(from && from.x) - origin.x, finite(from && from.z) - origin.z) <= bound;
  for (let i = 1; i <= 4; i++) {
    const x = finite(from && from.x) + Math.cos(bearing + 0.35 * i) * distWu;
    const z = finite(from && from.z) + Math.sin(bearing + 0.35 * i) * distWu;
    if (fromInside && (sectorMembershipAtGlobal({ x, z }) !== sectorId
      || Math.hypot(x - origin.x, z - origin.z) > bound)) continue;
    const taken = (state && state.entityList || []).some((e) => e.alive !== false && e.pos
      && Math.hypot(e.pos.x - x, e.pos.z - z) < finite(e.radius) + 40);
    if (!taken) return { x, z };
  }
  return null;
}

/** Leased intent chasing a point (with the lead's velocity matched): the lease intent is in
 *  the ship's own frame (moveZ forward along its heading, moveX right), so the world-space
 *  err vector is rotated by the ship's rot here, as rideInWake does. */
export function chaseIntent(ent, targetPos, leadVel) {
  const dx = finite(targetPos && targetPos.x) - finite(ent && ent.pos && ent.pos.x);
  const dz = finite(targetPos && targetPos.z) - finite(ent && ent.pos && ent.pos.z);
  const d = Math.hypot(dx, dz) || 1;
  const closing = Math.min(d, 90);
  const wantX = finite(leadVel && leadVel.x) + (dx / d) * closing;
  const wantZ = finite(leadVel && leadVel.z) + (dz / d) * closing;
  const errX = wantX - finite(ent && ent.vel && ent.vel.x);
  const errZ = wantZ - finite(ent && ent.vel && ent.vel.z);
  const rot = finite(ent && ent.rot, 0);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const forward = errX * c + errZ * s;
  const right = errZ * c - errX * s;
  const profile = resolvePropulsionProfile(ent, null);
  const main = Math.max(1, finite(profile.mainAccel));
  const strafe = Math.max(1, finite(profile.strafeAccel));
  const reverse = Math.max(1, finite(profile.reverseAccel));
  return {
    moveX: clamp((right / strafe) * 2, -1, 1),
    moveZ: clamp(forward / (forward < 0 ? reverse : main) * 2, -1, 1),
    boost: false, brake: false, fire: false, fireGroup: null,
    aimAngle: Math.hypot(wantX, wantZ) > 8 ? Math.atan2(wantZ, wantX) : rot,
  };
}

/** Leased intent flying straight away from the pilot (the silentMechanics see-off). */
export function awayIntent(entPos, pilotPos) {
  return {
    moveX: 0, moveZ: 1, boost: false, brake: false, fire: false, fireGroup: null,
    aimAngle: Math.atan2(finite(entPos && entPos.z) - finite(pilotPos && pilotPos.z),
      finite(entPos && entPos.x) - finite(pilotPos && pilotPos.x)),
  };
}

// The one see-off registry: a plant says "send these off" once (sendOff), and stepLeaving
// steers them away from the pilot each turn, removing each only out of sight. The registry
// lives outside the plant's memory/owned rows, so it keeps working after the scene's own
// row is gone and after a reset that only clears those rows; dropLeaving on a sector
// teardown (the world, and the ships in it, are being replaced) forgets it instead.
const leavingByPlant = new WeakMap();

export function sendOff(plant, ids) {
  if (!plant || ids == null) return;
  let set = leavingByPlant.get(plant);
  if (!set) leavingByPlant.set(plant, set = new Set());
  for (const id of Array.isArray(ids) ? ids : [ids]) {
    if (id != null) set.add(id);
  }
}

export function dropLeaving(plant) {
  leavingByPlant.delete(plant);
}

function removeLeaving(plant, id) {
  if (typeof plant._remove === 'function') plant._remove(id);
  else {
    plant._owned?.delete(id);
    plant.helpers?.removeEntity?.(id);
  }
}

/** One see-off step for a plant: steer each leaving ship away, remove the ones out of sight. */
export function stepLeaving(plant) {
  const set = plant && leavingByPlant.get(plant);
  if (!set || !set.size) return;
  const state = plant.state;
  const player = typeof plant._player === 'function' ? plant._player() : rosterEntity(state, state?.playerId);
  const pilotPos = player && player.pos ? player.pos : null;
  if (!pilotPos) return;
  for (const id of [...set]) {
    const ent = typeof plant._entity === 'function' ? plant._entity(id) : rosterEntity(state, id);
    if (!ent) { set.delete(id); continue; }
    if (ent.alive !== false && ent.pos && distance(ent.pos, pilotPos) < OUT_OF_SIGHT_WU) {
      requestTrafficReaction(plant, ent, awayIntent(ent.pos, pilotPos), 3);
    } else {
      removeLeaving(plant, id);
      set.delete(id);
    }
  }
}

export function voiceTraffic(id, text, ttl = 5) {
  if (this.helpers?.voice && typeof this.helpers.voice.say === 'function') {
    this.helpers.voice.say({ channel: 'comms', id, text, kind: 'traffic', ttl });
  } else {
    this.bus?.emit('voice:say', { channel: 'comms', id, text, ttl });
  }
}

export function destroyContext() {
  unsubscribeSafely(this);
  this._reset();
  this.state = null;
  this.bus = null;
}

export function timeOf(s) {
  return Number.isFinite(s?.simTime) ? s.simTime : (Number.isFinite(s?.tick) ? s.tick / 60 : 0);
}

export function distance(a, b) {
  if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.z) || !Number.isFinite(b.x) || !Number.isFinite(b.z)) return Infinity;
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function inFlight() {
  return !!this.state && (this.state.mode == null || this.state.mode === 'flight');
}

export function spatialCue(id, pos, gain = 0.8, rate = 1) {
  this.bus.emit('audio:cue', { id, position: pos ? { x: pos.x, z: pos.z } : null, gain, rate });
}

export function storyFlags() {
  const flags = this.state?.story?.flags;
  return flags ? flags : (this.state?.story ? (this.state.story.flags = {}) : null);
}

// The one place a moment keeps what must outlive a load: the save's story flags. New Game clears
// them with the story and an older save brings back its own. The default key says "settled".
export function keep(plant, key = `${plant.name}Done`, value = true) {
  const story = (plant.state.story ||= {});
  (story.flags ||= {})[key] = value;
  return value;
}

export function kept(plant, key = `${plant.name}Done`) {
  return plant.state?.story?.flags?.[key];
}

// A claim moment follows the newest rock the pilot holds. The saved claims already say which, so
// the moment keeps no copy and a save written before today brings it back too.
export function claimedRock(plant) {
  const body = plant.state?.claims?.bodies?.at(-1);
  const x = Number(body?.x ?? body?.pos?.x);
  const z = Number(body?.z ?? body?.pos?.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { bodyId: body.id ?? null, sectorId: body.sectorId ?? null, x, z, at: Number(body.claimedAt) || 0 };
}

export function sweepExpired(now) {
  const leaving = leavingByPlant.get(this);
  for (const [id, row] of this._owned) {
    if (leaving && leaving.has(id)) continue; // on its way out: stepLeaving removes it out of sight
    if (Number.isFinite(row.expiresAt) && now >= row.expiresAt
      && !inPilotsHands(this.state, this.state.entities?.get?.(id), now)) this._remove(id);
  }
}

export function destroyAndReset() {
  unsubscribeSafely(this);
  this._reset();
}

export function trafficPopup(id, sender, text, ttl = 6) {
  this.bus?.emit('comms:popup', { id, sender, category: 'traffic', text, ttl, persist: false });
}

export function destroyAfterCleanup() {
  if (!this._unsubs) { this.state = null; this.bus = null; return; }
  unsubscribeSafely(this);
  this._cleanup();
   this.state = null;
  this.bus = null;
}

export function hullKey(s, ent) {
  return String(ent?.id ?? s?.playerId ?? 'unknown');
}

export function currentEntity(id) {
  const s = this.state;
  if (id == null || !s || !s.entities || typeof s.entities.get !== 'function') return null;
  return s.entities.get(id) || null;
}

export function longTrafficPopup(id, sender, text, ttl = 8) {
  this.bus?.emit('comms:popup', { id, sender, category: 'traffic', text, ttl, persist: false });
}

export function emitEvent(type, payload) {
  this.bus?.emit(type, payload);
}

export function lookup(id) {
  return this.state?.entities?.get ? this.state.entities.get(id) : null;
}

export function trafficComms(id, sender, text, ttl) {
  this.bus.emit('comms:popup', { id, sender, category: 'traffic', text, ttl });
}

export function stationById(stationId) {
  const s = this.state;
  const idx = s && s.entityIndex;
  const list = (idx && Array.isArray(idx.stations)) ? idx.stations
    : (s && Array.isArray(s.entityList) ? s.entityList : []);
  for (const st of list) {
    if (!st || st.alive === false || st.type !== 'station') continue;
    const sid = (st.data && st.data.stationId) || st.id;
    if (sid === stationId) return st;
  }
  return null;
}

export function nearestGate(pos) {
  const s = this.state;
  const list = (s.entityIndex && Array.isArray(s.entityIndex.stations)) ? s.entityIndex.stations : [];
  let best = null;
  let bestD = Infinity;
  for (const st of list) {
    const d = st && st.data;
    if (!st || st.alive === false || st.type !== 'station' || !d || d.isGate !== true) continue;
    const dist = this._dist(st.pos, pos);
    if (dist < bestD) { bestD = dist; best = st; }
  }
  return best;
}

export function playCue(id, gain = 0.45) {
  this.bus?.emit('audio:cue', { id, gain });
}

export function lookupMap(id) {
  return this.state && this.state.entities && typeof this.state.entities.get === 'function'
    ? this.state.entities.get(id) : null;
}

export function destroyAndClear() {
  unsubscribeSafely(this);
  this._clear();
  this.state = null;
  this.bus = null;
  this.helpers = {};
}

export function destroyAndDespawn() {
  unsubscribeSafely(this);
  this._despawnAll();
  this.state = null;
  this.bus = null;
  this.helpers = {};
}

export function say(channel, id, text, ttl) {
  const voice = this.helpers && this.helpers.voice;
  if (voice && typeof voice.say === 'function') {
    voice.say({ channel, id, text, ttl });
    return;
  }
  this.bus.emit('voice:say', { channel, id, text, ttl });
}

export function playerPosition() {
  const s = this.state;
  const ent = s?.entities?.get && s.playerId != null ? s.entities.get(s.playerId) : null;
  const px = Number((ent && ent.pos && ent.pos.x) ?? (s?.player?.pos && s.player.pos.x));
  const pz = Number((ent && ent.pos && ent.pos.z) ?? (s?.player?.pos && s.player.pos.z));
  if (!Number.isFinite(px) || !Number.isFinite(pz)) return null;
  return { x: px, z: pz };
}

export function entityOf(s, id) {
  return id != null && typeof s?.entities?.get === 'function' ? s.entities.get(id) : null;
}

// Station scenes keep their own physical props and decisions. Travel and load
// retire those props immediately, including when the plant's slot is asleep.
export function beginVisit(plant, ctx) {
  beginEncounter(plant, ctx);
  plant._visiting = false;
}

// Scene clocks pause when anchors or actors are absent. Each scene calls
// this where its own clock advances, retaining the full step on a crossing.
export function visitSecond(plant, dt) {
  plant._acc += finite(dt);
  if (plant._acc < 1) return 0;
  const step = plant._acc;
  plant._acc = 0;
  return step;
}

// A local scene can own scenery anywhere in its sector, without a station.
// Its own turn controls cadence (some props move between one-second checks).
function localTurn(dt, state) {
  const s = state || this.state;
  if (!s || (s.mode && s.mode !== 'flight')) return;
  if (s.world?.currentSectorId !== this.sectors[0]) {
    if (this._visiting) this._leaveVisit();
    return;
  }
  // Only a visit in the bound world owns teardown through its helpers.
  if (s === this.state) this._visiting = true;
  this._visit(s, dt);
}

export function localVisit(tuning, leave) {
  return {
    sectors: Object.freeze([tuning.sectorId]),
    update: localTurn,
    _leaveVisit() {
      this._visiting = false;
      leave(this);
    },
  };
}

export function bindLocalVisit(plant) {
  const on = listenIfPresent(plant);
  const leave = () => plant._leaveVisit();
  on('sector:exit', (p = {}) => {
    if (!p.sectorId || p.sectorId === plant.sectors[0]) leave();
  });
}

export function bindVisit(plant) {
  const on = listenIfPresent(plant);
  on('sector:exit', () => { plant._visiting = false; plant._drop(); });
  on('save:loaded', () => {
    // A restored plant prop row (same stable marker family) is adopted by its owner instead
    // of dropped and lazily re-spawned on a later tick; older saves still reset and restage.
    if (typeof plant._adoptRestoredProps === 'function' && plant._adoptRestoredProps()) return;
    plant._resetSession(); // reads back what this save already settled
    if (typeof plant._materializeOnLoad === 'function') plant._materializeOnLoad();
  });
  if (plant._onImpact) on('physics:impact', (payload = {}) => {
    if (plant.sectors.includes(plant.state?.world?.currentSectorId)) plant._onImpact(payload);
  });
  return on;
}

export function destroyOutpost() {
  if (this._unsubs) {
    unsubscribeSafely(this);
    this._drop();
    this._clearLedger?.();
  }
  this.state = this.bus = null;
  this.helpers = {};
}

function visitStation(state) {
  return plantStationById(state, this.stationId, this.portOnly);
}

function visitTurn(dt, state) {
  const s = state || this.state;
  if (!s || (s.mode !== 'flight' && (!this.outpost || s.mode))) return;
  if (s.world?.currentSectorId !== this.sectors[0]) {
    // Standalone callers may change sectors without emitting sector:exit.
    if (this._visiting) this._leaveVisit();
    return;
  }
  let step = dt;
  if (this.outpost) {
    step = visitSecond(this, dt);
    if (!step) return;
  }
  let station = this._station(s);
  if (this.outpost) station = syncPlantAnchor(this, station);
  if (!station?.pos) {
    if (!this.outpost) this._drop();
    return;
  }
  this._visiting = true;
  this._visit(s, station, step);
}

function leaveVisit() {
  this._visiting = false;
  this._drop();
}

export function stationVisit(tuning, { portOnly = false, outpost = false } = {}) {
  return {
    sectors: Object.freeze([tuning.sectorId]), stationId: tuning.stationId,
    portOnly: portOnly || outpost, outpost,
    _station: visitStation, _leaveVisit: leaveVisit, update: visitTurn,
  };
}

// Standalone plant harnesses use an update method. The hub leaves these
// encounters subscribed but never schedules an empty turn.
export function eventOnly() {}
