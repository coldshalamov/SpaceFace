// A road meeting: something under way that the pilot comes across between two places.
//
// One at a time. All the meetings of a sector wait their turn for one stretch of road, so he meets one, flies on
// through nothing, and meets the next. The first waits until he is under way; each sets out from beyond his view.
// A meeting he flies past is not spent: it goes to the back of the queue. One that ends is settled for this save
// (plantSupport keep), and what it left behind stands where it ended whenever he comes by again.
//
// Some have a place of their own instead (`place`): a find. It is always in the same empty spot, needs nobody's turn and
// waits as long as it takes. While he is beside one the road stays empty, and no meeting plays on its ground.
//
// Each is its own small idea in src/systems/plants. This file holds only what they share: whose turn it is,
// a cast that flies as ships do, leaves by flying away and never moves against his Rope, and one line at most.
import { queuePhysicsTorqueImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { hash32 } from '../core/rng.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';
import { coast, cruise, TURN_S } from './plantMotion.js';
import { actor, spawnActor } from './plantLane.js';
import { beginEncounter, inPilotsHands, keep, kept, listenIfPresent, liveLink, metOnArrivalAt, playerAttached, unsubscribeSafely } from './plantSupport.js';
import { makeShipEntitySpec } from './ships.js';
import { spawnJettisonedCargoPod } from './lootShards.js';
import { findClearSpawnPoint } from './spawnClearance.js';
import { besideFind, claimPlace, freeForTheTaking, groundIsFree, livedSceneIsOn, roadIsTaken, roadTakenBy, sinceFind } from './sceneGround.js';
import { requestTrafficReaction } from './trafficReactionLease.js';

export const ROAD = Object.freeze({
  firstS: 12,       // under way in a new sector before the first
  afterArrivalS: 75, // or this long, when somebody was already waiting where he came in
  gapS: 90,         // and this much nothing between one and the next
  aheadWu: 520,     // where it happens: ahead of a slow pilot...
  aheadS: 5,        // ...or as far as he flies in this long
  aheadMaxWu: 1000,
  unseenWu: 850,    // a cast sets out and leaves the world beyond this
  reachWu: 1000,    // how far from there it may play out and still be in this sector
  dockClearWu: 700, // the road, not the yard
  threatWu: 900,    // nobody starts one in the middle of his fight
  longestS: 150,    // he has not touched it by now, and it has gone on long enough
  againS: 600,      // one that came to nothing is not seen again this soon
  pastWu: 1900,     // he has flown on
  settledWu: 1500,  // near enough for what an old one left behind, or a find, to be standing there
  besideWu: 900,    // this near anything of a find's, he is at it
});

const MARK = 'roadMeeting:';
const BROKEN_OFF = 'broken off'; // somebody in it was killed and nothing else came of it: it does not happen again
// Only a gun or a charge is a shot. The jerk of a taut Rope hurts too, and so does the wall he dragged them into.
const SHOTS = /weapon|bomb|mine|dart|charge|explosion|missile|beam|projectile/;
const HARD_WU_S = 6; // a knock that moves a body this much is a knock, not a brush

// ---- whose turn it is ---------------------------------------------------------------------------

const roads = new WeakMap(); // state -> the one stretch of road in it

function roadOf(state, now) {
  const sector = state.world?.currentSectorId;
  let road = roads.get(state);
  if (!road || road.sector !== sector || now < road.at || now > road.at + 5) {
    const holder = road?.holder ?? null; // still flying beside him across a border
    const met = metOnArrivalAt(state);
    const wait = met != null && now - met < 5 ? ROAD.afterArrivalS : ROAD.firstS;
    road = { sector, holder, freeAt: now + wait, waiting: new Map(), at: now };
    roads.set(state, road);
  }
  road.at = now;
  return road;
}

/** Ask every turn. True once: the road is free, it has been quiet, and nobody ahead in the queue is waiting. */
function roadIsMine(road, scene, rank, now) {
  const row = road.waiting.get(scene) || { since: now };
  row.rank = rank;
  row.asked = now;
  road.waiting.set(scene, row);
  // Scenes take their turns one tick apart: wait until all of them have had one.
  if (road.holder || now < road.freeAt || now - row.since < 1) return false;
  for (const [other, theirs] of road.waiting) {
    if (now - theirs.asked > 1) road.waiting.delete(other);
    else if (theirs.rank < rank) return false;
  }
  road.waiting.delete(scene);
  road.holder = scene;
  roadTakenBy(scene.state, scene);
  return true;
}

function leaveRoad(state, scene, gapS = ROAD.gapS) {
  const road = state && roads.get(state);
  if (road?.holder !== scene) return;
  road.holder = null;
  roadTakenBy(state, null);
  road.freeAt = road.at + gapS;
}

// ---- where ----------------------------------------------------------------------------------------

const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function threatened(state, pilot) {
  for (const e of state.entityList || []) {
    if (e.type !== 'ship' || e.alive === false || e.id === state.playerId || !e.pos) continue;
    if ((e.data?.ai?.hostile === true || e.team === 1) && far(e.pos, pilot.pos) < ROAD.threatWu) return true;
  }
  return false;
}

/** A clear stretch ahead of the pilot, and which way he is going. Null when there is none here. */
function roadAhead(state, pilot, reach) {
  const speed = Math.hypot(pilot.vel?.x || 0, pilot.vel?.z || 0);
  const course = speed > 25 ? Math.atan2(pilot.vel.z, pilot.vel.x) : pilot.rot || 0;
  const wu = Math.max(ROAD.aheadWu, Math.min(ROAD.aheadMaxWu, speed * ROAD.aheadS));
  const docks = (state.entityIndex?.stations || state.entityList || []).filter((e) => e?.type === 'station' && e.pos);
  const at = (i) => {
    const bearing = course + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * 0.3;
    return { x: pilot.pos.x + Math.cos(bearing) * wu, z: pilot.pos.z + Math.sin(bearing) * wu };
  };
  const sectorId = state.world?.currentSectorId;
  const centre = sectorGlobalOrigin(sectorId);
  const inside = (SECTOR_BY_ID.get(sectorId)?.worldRadius || 4000) - reach;
  const free = groundIsFree(state);
  let spot = null;
  for (let i = 0; i < 21 && !spot; i += 1) { // straight ahead first, then further and further round
    const there = at(i);
    if (far(there, centre) > inside || docks.some((dock) => far(dock.pos, there) < ROAD.dockClearWu) || !free(there)) continue;
    spot = findClearSpawnPoint(state, { ...there, clearance: 90, attempts: 1 });
  }
  if (!spot) return null;
  return { x: spot.x, z: spot.z, course: Math.atan2(spot.z - pilot.pos.z, spot.x - pilot.pos.x) };
}

/** Where a find stands: its own spot, or the nearest ground to it with room between the rocks. Always the same one. */
function findSpot(state, place, room) {
  for (const clearance of [room, 90]) {
    const spot = findClearSpawnPoint(state, { x: place.x, z: place.z, clearance, attempts: 24,
      candidateAt: (i) => ({ x: place.x + Math.cos(i * 2.4) * i * 22, z: place.z + Math.sin(i * 2.4) * i * 22 }) });
    if (spot) return { x: spot.x, z: spot.z };
  }
  return { x: place.x, z: place.z };
}

/** The way from here to there, or a point beside the pilot when he is on it. */
function roundHim(from, to, him, room) {
  const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz);
  if (!him || !room || d < 1) return to;
  const hx = him.x - from.x, hz = him.z - from.z;
  const along = (hx * dx + hz * dz) / d, aside = (hx * dz - hz * dx) / d; // his place on that line
  if (along <= 0 || along >= d || Math.abs(aside) >= room) return to;
  const side = (aside > 0 ? -1 : 1) * room * 1.4;
  return { x: him.x + dz / d * side, z: him.z - dx / d * side };
}

// ---- one meeting ---------------------------------------------------------------------------------

/** What a scene's own functions are handed: the cast, the pilot, and the few things a cast can do. */
class Meeting {
  constructor(plant, plId, at) {
    this.plant = plant;
    this.plId = plId;
    this.at = { x: at.x, z: at.z };
    this.course = at.course || 0;
    this.cast = new Map();
    this.startedAt = plant.state.simTime || 0;
    this.sector = plant.state.world?.currentSectorId;
    this.spoke = false;
    this.ending = null;
    this.leaving = null;
    this.dead = new Set(); // parts that were killed: nobody plays them again, here or on a later visit
    this.standing = false; // this is what an earlier meeting left, set out again
  }

  get state() { return this.plant.state; }
  get now() { return Number(this.state.simTime) || 0; }
  get age() { return this.now - this.startedAt; }
  get pilot() { return this.state.entities.get(this.state.playerId); }

  /** A spot on the road: `along` it, the way the pilot flies, and `across` it. */
  spot(along, across = 0) {
    const c = Math.cos(this.course), s = Math.sin(this.course);
    return { x: this.at.x + c * along - s * across, z: this.at.z + s * along + c * across };
  }

  /** The body playing this part, or null once it is gone. */
  body(role) {
    const body = actor(this.state, this.cast.get(role));
    return body?.pos && body.alive !== false ? body : null;
  }

  /** A body set out by other means joins the cast. */
  adopt(role, body) {
    if (!body) return null;
    body.data.plants = { ...body.data.plants, [this.plId]: { role } };
    this.cast.set(role, { id: body.id, body });
    return body;
  }

  roleOf(id) {
    for (const [role, ref] of this.cast) if (ref.id === id && actor(this.state, ref)) return role;
    return null;
  }

  add(role, spec) {
    if (this.standing && this.dead.has(role)) return null;
    spec.data = { ...spec.data, plants: { ...spec.data?.plants, [this.plId]: { role } } };
    const ref = spawnActor(this.plant, spec);
    if (ref) this.cast.set(role, ref);
    return this.body(role);
  }

  /** A hull with a drive that holds on to space (the Hornet's) will not do: it stops dead the moment it is asked for nothing. */
  ship(role, defId, pos, heading, { name, archetype = 'hauler', factionId = 'faction_free', radius = 0, mass = 0 } = {}) {
    const spec = makeShipEntitySpec(defId, { team: 2, factionId, pos: { x: pos.x, z: pos.z }, rot: heading,
      ai: { archetype, passive: true } });
    spec.rot = heading;
    if (radius) spec.radius = radius; // smaller than its kind: a drone
    if (mass) spec.mass = mass;
    if (name) spec.data.callsign = name;
    return this.add(role, spec);
  }

  /** A loose thing with weight, drawn as freight. */
  freight(role, pos, { radius = 8, mass = 20, hull = 120, type = 'cargo', label, rot = 0, ...data } = {}) {
    return this.add(role, { type, pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 }, rot, radius, mass, hull, hullMax: hull,
      collides: true, physicsBody: { mass }, data: { masslineTetherable: true, ...(label ? { scanLabel: label } : null), ...data } });
  }

  /** Real goods, left to whoever scoops them. No part of the cast: they stay when it goes. */
  goods(commodityId, amount, pos, vel = { x: 0, z: 0 }) {
    return spawnJettisonedCargoPod(this.state, { commodityId, amount, radius: 5, pos, vel }, this.plant.helpers);
  }

  /** What the pilot has on his Rope that is no part of this. */
  stranger() {
    for (const link of Object.values(this.state.combat?.attachments?.byId || {})) {
      if (!liveLink(link) || String(link.ownerId) !== String(this.state.playerId) || this.roleOf(link.targetId)) continue;
      const body = this.state.entities.get(link.targetId);
      if (body?.pos && body.alive !== false && body.type !== 'asteroid' && body.type !== 'station') return body;
    }
    return null;
  }

  /** A crate the pilot set down here for them: his to give, and out of his hands. */
  offered(role, wu) {
    if (!this.body(role)) return null;
    return (this.state.entityList || []).find((e) => e.alive !== false && e.pos && e.data?.playerJettisonOrigin
      && freeForTheTaking(e) && this.gap(role, e.pos) < wu && !playerAttached(this.state, e)) || null;
  }

  take(body) { this.plant.helpers.removeEntity?.(body.id); }

  held(role) {
    const body = this.body(role);
    return !!body && inPilotsHands(this.state, body, this.now);
  }

  roped(role) {
    const body = this.body(role);
    return !!body && playerAttached(this.state, body);
  }

  gap(role, other) {
    const a = this.body(role)?.pos;
    const b = typeof other === 'string' ? this.body(other)?.pos : other;
    return a && b ? far(a, b) : Infinity;
  }

  /** Ask a ship for this velocity, reached no faster than its engine could. False while the pilot has it. */
  fly(role, vx, vz, { accel = 60, face = null } = {}) {
    const body = this.body(role);
    if (!body) return false;
    if (inPilotsHands(this.state, body, this.now)) { coast(body); return false; }
    const heading = face ?? (Math.hypot(vx, vz) > 4 ? Math.atan2(vz, vx) : body.rot || 0);
    if (body.type === 'ship') {
      requestTrafficReaction(this.plant, body, { moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null, brake: false,
        aimAngle: heading }, 2);
    }
    const dx = vx - (body.vel.x || 0), dz = vz - (body.vel.z || 0);
    const want = Math.hypot(dx, dz), k = want > 0 ? Math.min(1, accel * TURN_S / want) : 0;
    cruise(body, body.vel.x + dx * k, body.vel.z + dz * k);
    return true;
  }

  /** Fly to a point and stop there, giving the pilot this much room on the way, and `others` of the cast a berth. */
  goTo(role, pos, speed, { accel = 60, face = null, room = 70, others = [], berth = 42 } = {}) {
    const body = this.body(role);
    if (!body) return false;
    const there = pos;
    pos = roundHim(body.pos, there, this.pilot?.pos, room);
    if (pos === there) {
      let first = Infinity;
      for (const other of others) {
        const at = other === role ? null : this.body(other)?.pos, d = this.gap(role, at);
        const way = at && d < first ? roundHim(body.pos, there, at, berth) : there;
        if (way !== there) { pos = way; first = d; }
      }
    }
    const dx = pos.x - body.pos.x, dz = pos.z - body.pos.z, d = Math.hypot(dx, dz) || 1;
    const v = Math.min(speed, Math.sqrt(accel * d), d / TURN_S);
    return this.fly(role, dx / d * v, dz / d * v, { accel, face: face ?? (d > 25 ? null : body.rot) });
  }

  spin(role, radS) {
    const body = this.body(role);
    if (!body || inPilotsHands(this.state, body, this.now)) return;
    queuePhysicsTorqueImpulse(body, { x: 0, y: (radS - (body.angVel || 0)) * resolvePhysicsBodySpec(body).inertiaY, z: 0 },
      { source: 'plants:motion' });
  }

  /** Come round no faster than this. For a ship that stands where it is and looks about. */
  turnTo(role, heading, radS = 0.8) {
    const body = this.body(role);
    if (!body) return;
    const off = Math.atan2(Math.sin(heading - (body.rot || 0)), Math.cos(heading - (body.rot || 0)));
    this.fly(role, 0, 0, { accel: 40, face: (body.rot || 0) + Math.max(-radS, Math.min(radS, off)) });
  }

  /** Which way from one of them to a body, or a point. */
  bearing(role, other) {
    const a = this.body(role)?.pos, b = typeof other === 'string' ? this.body(other)?.pos : other;
    return a && b ? Math.atan2(b.z - a.z, b.x - a.x) : 0;
  }

  /** A ship's running lights bright for this long, and once more after. Only ships have them: anything else must move. */
  lamps(role, seconds = 1.2) {
    const body = this.body(role);
    // The drawing holds them bright until 1.78 s are left (computeNearMissLampFlash).
    if (body) Object.assign(body.data, { lampsFlashing: true, lampFlashUntil: this.now + seconds + 1.78 });
  }

  /** A meeting speaks once, whatever happens in it. */
  say(sender, text) {
    if (this.spoke) return;
    this.spoke = true;
    this.plant.bus.emit('comms:popup', { id: `plants:${this.plId}:line`, sender, category: 'traffic', text, ttl: 6, persist: false });
  }

  pay(amount) {
    this.plant.bus.emit('economy:grantCredits', { amount, reason: `plants:${this.plId}` });
  }

  /** The part is over: this body stays in the world where it is, and is nobody's any more. */
  letGo(role) { this.cast.delete(role); }

  drop(role) {
    const body = this.body(role);
    if (!body || inPilotsHands(this.state, body, this.now)) return false;
    this.cast.delete(role);
    this.plant.helpers.removeEntity?.(body.id);
    return true;
  }

  /** Nothing came of it. They fly on, nothing is remembered, and it can happen another day. */
  part({ away = {}, speed = 110, trail = null } = {}) {
    if (this.ending) return;
    this.ending = 'parted';
    this.parted = true;
    this.leaving = { away, speed, stay: [], trail };
  }

  /**
   * Settled, for good. `at` is where its mark stands from now on; `stay` names the bodies that are that mark already.
   * `trail(m)` gets a turn while they go, for what they pull after them.
   * The rest leave: each ship flies off on its own heading (`away`), the others go once nobody can see them.
   */
  end(ending, { at: where, stay = [], away = {}, speed = 90, note, trail = null } = {}) {
    if (this.ending) return;
    const at = where || this.at;
    this.ending = ending;
    this.at = { x: at.x, z: at.z };
    this.leaving = { away, speed, stay, trail };
    this.remember(note);
  }

  /** It had ended, and now it has ended otherwise: what stands there from now on is this instead. */
  turnsInto(ending, { at, note } = {}) {
    if (!this.ending && !this.standing) return this.end(ending, { at, note });
    this.ending = ending;
    if (at) this.at = { x: at.x, z: at.z };
    this.remember(note);
  }

  remember(note) {
    keep(this.plant, MARK + this.plId, { ending: this.ending || BROKEN_OFF, sector: this.state.world?.currentSectorId,
      x: Math.round(this.at.x), z: Math.round(this.at.z), rot: Math.round((this.course || 0) * 100) / 100,
      ...(note == null ? null : { note }), ...(this.dead.size ? { dead: [...this.dead] } : null) });
  }

  /** One of them was killed. Whatever comes of the meeting, he does not turn up again: not even after a load. */
  lost(role) {
    const body = actor(this.state, this.cast.get(role));
    this.dead.add(role);
    const mark = kept(this.plant, MARK + this.plId);
    if (mark) keep(this.plant, MARK + this.plId, { ...mark, dead: [...this.dead] });
    else if (body?.type === 'ship') this.remember();
  }
}

/** Fly off, and be gone only once nobody can see it. */
function stepAway(m) {
  const { away, speed, stay } = m.leaving;
  const pilot = m.pilot;
  m.leaving.trail?.(m);
  for (const role of [...m.cast.keys()]) {
    const body = m.body(role);
    if (!body) { m.cast.delete(role); continue; }
    if (stay.includes(role)) continue;
    if (!pilot || far(body.pos, pilot.pos) > ROAD.unseenWu) { m.drop(role); continue; }
    if (body.type !== 'ship') continue;
    const heading = away[role] ?? away.all ?? Math.atan2(body.pos.z - pilot.pos.z, body.pos.x - pilot.pos.x);
    away[role] = heading;
    // Round the pilot, not through him: a ship on its way out must not take him along on its nose.
    m.goTo(role, { x: body.pos.x + Math.cos(heading) * 2000, z: body.pos.z + Math.sin(heading) * 2000 }, speed, { room: 90 });
  }
  return [...m.cast.keys()].every((role) => stay.includes(role));
}

/**
 * enter(m)         set the cast out; return false when it cannot
 * turn(m, dt)      once every sixth of a second
 * reach            how far from the spot it needs room, inside the sector
 * struck(m, role, how)   the pilot shot, rammed, hit (with something he holds or threw) or killed one of the cast
 * hears            { 'cargo:jettisoned'(m, payload) {} , ... } while it is on
 * neverOver        struck and hears go on being told after an ending, and on later visits: for a thing that stays live
 * after            { ending(m, mark) {} }  what stands there from then on: set out with the same calls as a cast
 * lingers(m, dt)   optional: a turn for what stands there
 * place            { sector, x, z, course, room } for a find: where it is in its sector's own coordinates, which way it
 *                  lies, and how much room it wants between the rocks. Without it, a meeting on the road
 * outgrown(data)   true for a body an older build saved for this scene, which this one no longer knows: a load clears it
 */
export function roadMeeting({ name, plId, enter, turn, reach = ROAD.reachWu, struck = null, hears = {}, after = {}, lingers = null,
  neverOver = false, place = null, outgrown = null }) {
  const home = place && claimPlace(plId, place);
  return {
    name, modes: ['flight'],
    road: !place, // met on the way between places, not at one: the measuring tool waits for it
    place: home,
    init(ctx) {
      beginEncounter(this, ctx, { nullableBus: true });
      this._on = null;     // the meeting under way
      this._left = null;   // what the settled one left, while he is near it
      this._passed = 0;
      this._again = 0;
      this._just = false;
      this._was = null;    // where the pilot was last turn
      const on = listenIfPresent(this);
      const listening = () => (neverOver ? this._on || this._left : this._on?.ending ? null : this._on);
      for (const [event, fn] of Object.entries(hears)) {
        on(event, (payload) => { const m = payload && listening(); if (m) fn(m, payload); });
      }
      on('entity:killed', (hit) => {
        const m = this._on || this._left, role = hit?.id != null && m?.roleOf(hit.id);
        if (role) m.lost(role);
      });
      on('save:loaded', () => {
        // Goods outlast a save and a cast does not. What was still part of a meeting would lie there for good, and again after each load.
        const settled = kept(this, MARK + plId);
        for (const body of [...(this.state?.entityList || [])]) {
          if (body.data && ((!settled && body.data.plants?.[plId]) || outgrown?.(body.data))) this.helpers.removeEntity?.(body.id);
        }
      });
      if (!struck) return;
      const tell = (id, how) => {
        const m = listening(), role = m && m.roleOf(id);
        if (role) struck(m, role, how);
      };
      on('combat:damage', (hit) => { // a scrape along his hull is told below, and so is the shot that killed
        if (hit?.attackerId !== this.state.playerId || hit.targetId === hit.attackerId || !SHOTS.test(hit.origin?.kind ?? 'weapon')) return;
        if (!(this.state.entities.get(hit.targetId)?.hull <= 0)) tell(hit.targetId, 'shot');
      });
      on('entity:killed', (hit) => { if (hit?.id != null) tell(hit.id, 'killed'); });
      on('physics:impact', (hit) => {
        if (!hit || !listening()) return;
        for (const [id, other] of [[hit.aId, hit.bId], [hit.bId, hit.aId]]) {
          const body = this.state.entities.get(id), by = this.state.entities.get(other);
          if (!body || !by || !((hit.impulse || hit.dp || 0) > body.mass * HARD_WU_S)) continue;
          if (other === this.state.playerId) tell(id, 'rammed');
          else if (inPilotsHands(this.state, by, this.state.simTime)) tell(id, 'hit');
        }
      });
    },
    destroy() {
      unsubscribeSafely(this);
      if (this._on && this.helpers) this._clear(this._on);
      if (this._left && this.helpers) this._clear(this._left);
      leaveRoad(this.state, this);
      this.state = this.bus = this.helpers = null;
      this._on = this._left = this._was = null;
      this._just = false;
      this._passed = this._again = 0;
    },
    _clear(m) {
      for (const role of [...m.cast.keys()]) { const body = m.body(role); if (body) this.helpers.removeEntity?.(body.id); }
      m.cast.clear();
    },
    update(dt, state) {
      if (!this.state || state !== this.state || state.mode !== 'flight' || state.run?.kind === 'survival') return;
      const pilot = state.entities.get(state.playerId);
      if (!pilot?.pos || pilot.alive === false || typeof this.helpers?.spawnEntity !== 'function') return;
      const now = Number(state.simTime) || 0;
      const arrived = !this._was || far(this._was, pilot.pos) > 300;
      this._was = { x: pilot.pos.x, z: pilot.pos.z };
      const road = roadOf(state, now);
      if (this._on) return this._step(this._on, dt, pilot);
      const mark = kept(this, MARK + plId);
      if (mark) return this._stand(mark, dt, pilot, arrived);
      if (openingQuiet(state) || now < this._again) return;
      if (home) return this._stage(state, pilot, arrived);
      const rank = this._passed * 2 ** 32 + hash32(state.meta?.seed ?? 1, state.world?.currentSectorId, plId);
      if (!roadIsMine(road, this, rank, now)) return;
      const at = threatened(state, pilot) || sinceFind(state, now) < ROAD.gapS || livedSceneIsOn(state) ? null : roadAhead(state, pilot, reach);
      const m = at && new Meeting(this, plId, at);
      if (m && enter(m) !== false) { this._on = m; return; }
      if (m) this._clear(m);
      leaveRoad(state, this, 6); // no room here: somebody else may fit
      this._passed += 1;
    },
    /** A find is there before he is. It is never set out under his eyes, unless he has only just arrived himself. */
    _stage(state, pilot, arrived) {
      if (state.world?.currentSectorId !== home.sector || roadIsTaken(state)) return;
      const wu = far(home, pilot.pos);
      if (wu > ROAD.settledWu || (!arrived && wu < ROAD.unseenWu)) return;
      const m = new Meeting(this, plId, { ...findSpot(state, home, place.room || 220), course: place.course || 0 });
      if (enter(m) !== false) this._on = m; else this._clear(m);
    },
    _step(m, dt, pilot) {
      if (home && [...m.cast.keys()].some((role) => m.gap(role, pilot.pos) < ROAD.besideWu)) besideFind(m.state, m.now);
      if (m.ending) {
        // The road is his again as soon as it is over; the cast is still on its way out.
        leaveRoad(m.state, this);
        if (!stepAway(m)) return;
        this._on = null;
        if (m.parted) { this._passed += 1; this._again = m.now + ROAD.againS; }
        this._left = m.cast.size ? m : null; // what stayed is the mark
        this._just = !m.cast.size;           // they have only now flown off; they are not back yet
        return;
      }
      let nearest = Infinity;
      for (const role of m.cast.keys()) nearest = Math.min(nearest, m.gap(role, pilot.pos));
      if (nearest > ROAD.pastWu) { // he flew on; another day, perhaps
        this._clear(m);
        this._on = null;
        if (home) return; // and it will be there when he comes back
        this._passed += 1;
        this._again = m.now + ROAD.againS;
        leaveRoad(m.state, this);
        return;
      }
      if (!home && m.age > ROAD.longestS && ![...m.cast.keys()].some((role) => m.held(role))) return m.part();
      turn(m, dt);
    },
    _stand(mark, dt, pilot, arrived) {
      const near = mark.sector === this.state.world?.currentSectorId && far(mark, pilot.pos) < ROAD.settledWu;
      if (this._left) {
        if (home && far(mark, pilot.pos) < ROAD.besideWu) besideFind(this.state, Number(this.state.simTime) || 0);
        if (far(mark, pilot.pos) > ROAD.pastWu && [...this._left.cast.keys()].every((role) => this._left.gap(role, pilot.pos) > ROAD.unseenWu)) {
          this._clear(this._left);
          this._left = null;
        } else lingers?.(this._left, dt, mark);
        return;
      }
      // It was there before he came: never set out under his eyes, unless he has only just arrived himself.
      if (this._just && !arrived && far(mark, pilot.pos) < ROAD.pastWu) return;
      this._just = false;
      if (!near || !after[mark.ending] || (!arrived && far(mark, pilot.pos) < ROAD.unseenWu)) return;
      const m = new Meeting(this, plId, { x: mark.x, z: mark.z, course: mark.rot });
      m.spoke = true; // it has had its say
      m.standing = true;
      m.dead = new Set(mark.dead);
      after[mark.ending](m, mark);
      this._left = m;
    },
  };
}
