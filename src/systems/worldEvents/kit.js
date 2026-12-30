import { isAnchoredPhysicalBody } from '../../core/physicalResponse.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { queryNearbyEntities } from '../../core/spatialQuery.js';
import { looseBodyHull } from '../../data/combatDefs.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { WORLD_EVENT_BODY_CAP, worldEventLeadPos, worldEventPathHeading } from '../../data/worldEvents.js';
import { spawnJettisonedCargoPod } from '../lootShards.js';
import { makeShipEntitySpec } from '../ships.js';
import { isStrippedEventResident } from '../../world/legacyEventResidents.js';
import { releaseTrafficReaction, requestTrafficReaction } from '../trafficReactionLease.js';

export function steerImpulse(body, vx, vz, rate, dt) {
  const k = Math.min(1, rate * dt);
  return {
    x: (vx - body.vel.x) * body.mass * k,
    z: (vz - body.vel.z) * body.mass * k,
  };
}

function point(p) {
  return { x: p?.x ?? 0, z: p?.z ?? 0 };
}

// One kit per flight plant. Residents and their scratch outlive individual occurrences.
export function makeWorldEventKit(host) {
  const { state, helpers, bus } = host;
  const owned = new Map();
  const residents = new Map();
  const givenWay = new Set();
  const scratch = new Map();
  const candidates = [];
  const spoken = new Set();
  let messageId = 0;

  function spawn(spec, opts) {
    if (owned.size + residents.size >= WORLD_EVENT_BODY_CAP) return null;
    const { resident, scanLabel, lamp } = opts;
    const data = spec.data;
    data.worldEvent = resident ? 'resident:' + resident : kit.occKey;
    data.nonHostile = true;
    data.transientSector = true;
    data.scanLabel = scanLabel;
    if (lamp) data.worldEventLamp = { color: lamp.color, pattern: lamp.pattern };
    const body = helpers.spawnEntity(spec);
    if (!body) return null;
    // Core may recycle a destroyed body's id across the two lifetimes.
    (resident ? owned : residents).delete(body.id);
    (resident ? residents : owned).set(body.id, body);
    return body;
  }

  function steerClamped(body, vx, vz, maxSpeed, rate) {
    const speed = Math.hypot(vx, vz);
    const scale = speed > maxSpeed ? maxSpeed / speed : 1;
    return kit.steer(body, vx * scale, vz * scale, rate);
  }

  function remove(body) {
    // A load can replace the roster and reuse an old event body's id.
    if (helpers.removeEntity && state.entities.get(body.id) === body) {
      helpers.removeEntity(body.id, { immediate: true });
    } else {
      body.alive = false;
    }
  }

  const kit = {
    owned, residents, givenWay,
    occKey: null, eventId: null, sectorId: null, dt: 0,
    begin(eventId, occKey, sectorId) {
      kit.eventId = eventId;
      kit.occKey = occKey;
      kit.sectorId = sectorId;
    },
    residentsOf(eventId) {
      const tag = 'resident:' + eventId;
      return [...residents.values()].filter(b => b.alive && b.data.worldEvent === tag);
    },
    scratch(eventId) {
      if (!scratch.has(eventId)) scratch.set(eventId, {});
      return scratch.get(eventId);
    },

    ship(hullId, factionId, pos, opts = {}) {
      return spawn(makeShipEntitySpec(hullId, {
        team: 0, factionId, pos: point(pos), rot: opts.rot || 0, ai: null,
      }), opts);
    },
    payload(payloadType, opts) {
      const { mass = 10, radius = 4, pos, vel } = opts;
      return spawn({
        type: 'payload', alive: true, collides: true, mass, radius,
        pos: point(pos), vel: point(vel), physicsBody: { dynamic: true, mass },
        hull: 40, hullMax: 40,
        data: {
          kind: 'payload', payloadType, masslineTetherable: true, tetherable: true,
          physicalCustodyOnly: true, salvagePool: {},
        },
      }, opts);
    },
    wreck(opts) {
      const { mass, radius, pos, vel } = opts;
      return spawn({
        type: 'wreck', mass, radius, collides: true, pos: point(pos), vel: point(vel),
        hull: looseBodyHull(mass), hullMax: looseBodyHull(mass),
        data: { tetherable: true },
      }, opts);
    },
    rock(opts) {
      const { radius, pos, vel } = opts;
      const mass = Math.round(4 * radius * radius);
      return spawn({
        type: 'asteroid', radius, mass, pos: point(pos), vel: point(vel),
        collides: true, hull: 300, hullMax: 300,
        physicsBody: {
          schemaVersion: 1, radius, mass, inertiaY: Math.round(0.4 * mass * radius * radius),
          dynamic: true, ccd: false, material: 'asteroid', revision: 0,
        },
        data: { typeId: 'ast_common_rock', tier: 0, tierCap: 0, size: radius },
      }, opts);
    },

    impulse(body, imp) {
      return queuePhysicsImpulse(body, imp, { tick: state.tick });
    },
    steer(body, vx, vz, rate = 2) {
      if (kit.roped(body.id)) return false;
      kit.impulse(body, steerImpulse(body, vx, vz, rate, kit.dt));
      return true;
    },
    goTo(body, p, speed) {
      const dx = p.x - body.pos.x, dz = p.z - body.pos.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 10) return kit.steer(body, 0, 0);
      return kit.steer(body, dx / distance * speed, dz / distance * speed);
    },
    hold(body, p, maxSpeed) {
      return steerClamped(body, (p.x - body.pos.x) * 0.8, (p.z - body.pos.z) * 0.8, maxSpeed, 2);
    },
    follow(body, leader, gap) {
      const { pos, vel, rot } = leader;
      const speed = Math.hypot(vel.x, vel.z);
      const hx = speed > 2 ? vel.x / speed : Math.cos(rot);
      const hz = speed > 2 ? vel.z / speed : Math.sin(rot);
      return steerClamped(body,
        vel.x + (pos.x - hx * gap - body.pos.x) * 1.5,
        vel.z + (pos.z - hz * gap - body.pos.z) * 1.5, speed + 40, 3);
    },
    track(body, row) {
      const now = kit.now();
      const p = kit.at(worldEventLeadPos(row, now + 1));
      const h = worldEventPathHeading(row, now);
      return steerClamped(body,
        h.x * row.speedWuS + (p.x - body.pos.x) * 0.8,
        h.z * row.speedWuS + (p.z - body.pos.z) * 0.8, row.speedWuS + 20, 2);
    },
    push(body, dvx, dvz) {
      return kit.impulse(body, { x: dvx * body.mass, z: dvz * body.mass });
    },

    roped(id) {
      return Object.values(state.combat?.attachments?.byId || {}).some(a =>
        a && String(a.targetId) === String(id) && String(a.ownerId) === String(state.playerId));
    },
    player() { return state.entities.get(state.playerId); },
    dist(a, b) {
      const p = a.pos ?? a, q = b.pos ?? b;
      return Math.hypot(p.x - q.x, p.z - q.z);
    },
    near(pos, r) {
      const bodies = queryNearbyEntities(state, pos, r, candidates, state.entityList);
      return bodies.filter(b => b?.alive && kit.dist(b, pos) <= r);
    },
    traffic() {
      const ships = [];
      for (const rec of state.traffic?.freighters || []) {
        const body = rec && state.entities.get(rec.id);
        if (body?.alive) ships.push(body);
      }
      return ships;
    },
    loose(b) {
      if (!b?.alive || b.id === state.playerId || isAnchoredPhysicalBody(b)) return false;
      return b.type === 'wreck' || b.type === 'payload' || b.type === 'pickup'
        || (b.type === 'asteroid' && b.physicsBody?.dynamic === true);
    },
    at(local) { return sectorLocalToGlobalForSector(local, kit.sectorId); },
    now() { return state.simTime; },

    giveWay(ent) {
      const granted = requestTrafficReaction(host, ent, {
        moveX: 0, moveZ: 0, boost: false, fire: false, fireGroup: null,
        aimAngle: ent.rot || 0, brake: true,
      }, 1);
      if (granted) givenWay.add(ent.id);
      return granted;
    },
    release(ent) {
      releaseTrafficReaction(host, ent);
      givenWay.delete(ent.id);
    },
    releaseAll() {
      // The lease is keyed by id even if the freighter has since left the roster.
      for (const id of givenWay) kit.release(state.entities.get(id) ?? { id });
    },

    emit(name, payload) { bus.emit(name, payload); },
    say(sender, text) {
      kit.emit('comms:popup', { id: 'we:' + ++messageId, sender, category: 'traffic', text, ttl: 6 });
    },
    sayOnce(tag, sender, text) {
      const key = kit.occKey + ':' + tag;
      if (spoken.has(key)) return;
      spoken.add(key);
      kit.say(sender, text);
    },
    // A replaced world (loaded save / new game) replays its clocks from the top:
    // the flavour history of the old world must not swallow its lines.
    resetSpoken() { spoken.clear(); },
    cue(id, pos) { kit.emit('audio:cue', { id, position: pos, gain: 0.8, rate: 1 }); },
    pay(amount, reason) { kit.emit('economy:grantCredits', { amount, reason }); },
    stand(factionId, delta, reason) { kit.emit('faction:repDelta', { factionId, delta, reason }); },
    heat(delta, reason) { kit.emit('heat:add', { delta, reason }); },
    keepsake(id, label) { kit.emit('history:trinket', { id, label }); },
    shop(type, stationId, commodityId, durationS) {
      kit.emit('mission:forceEvent', {
        type, stationId, commodityId, duration: durationS, cause: 'world_event:' + kit.eventId,
      });
    },
    spill(commodityId, amount, pos, vel, ownerName) {
      return spawnJettisonedCargoPod(state, {
        commodityId, amount, radius: 8, pos, vel, ownerId: null, ownerName,
      }, helpers);
    },
    flag(key) { return state.story.flags['we_' + key]; },
    bump(key, n = 1) { return kit.setFlag(key, (kit.flag(key) ?? 0) + n); },
    setFlag(key, value) {
      state.story.flags['we_' + key] = value;
      return value;
    },

    retire(id) {
      const body = owned.get(id) ?? residents.get(id);
      if (!body) return;
      owned.delete(id);
      residents.delete(id);
      remove(body);
    },
    disown(id) {
      const body = owned.get(id) ?? residents.get(id);
      // A rain rock the pilot keeps must also survive the next orphan sweep.
      if (body) delete body.data.worldEvent;
      owned.delete(id);
      residents.delete(id);
    },
    retireAll() {
      for (const id of owned.keys()) kit.retire(id);
      kit.releaseAll();
    },
    retireResidents() {
      for (const id of residents.keys()) kit.retire(id);
      scratch.clear();
    },
    sweepOrphans() {
      // Immediate removal compacts the live list.
      for (let i = state.entityList.length - 1; i >= 0; i--) {
        const b = state.entityList[i];
        if ((typeof b?.data?.worldEvent === 'string' || isStrippedEventResident(b, state))
          && owned.get(b.id) !== b && residents.get(b.id) !== b) remove(b);
      }
    },
  };
  return kit;
}
