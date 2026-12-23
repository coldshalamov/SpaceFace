// X20 (absorbs R226/R359/R323/R457): area combat queries at high density — the fortify
// repulsor's armed field, the orbital lance / smart bomb disc, and the transverse snare's
// crossing scan. The packet's one behavioural fix lives in swarmCallins: the impulse pass
// and the damage pass used to gather the same disc twice per strike (identical bounds for
// the lance; anchored-included vs anchored-excluded for the bomb). The damage pass now
// reuses the impulse snapshot — impulses only queue (physicsAuthority queuePhysicsImpulse
// applies them next tick), so nothing moved, died or spawned between the old two gathers,
// and the bomb's anchored exclusion is the same isAnchoredPhysicalBody predicate its old
// query applied via includeAnchored:false. Every expectation below is hand-derived from
// the base narrow phases, cited per test. No other file changed: fortify walks only its
// own structures per tick, the floor has no area query, and the snare already scans
// through queryNearbyEntities + the payload index (proofs in the packet report).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { consumePhysicsCommand, consumeAnchoredPhysicsImpulse, hasPendingAnchoredPhysicsImpulse } from '../src/core/physicsAuthority.js';
import { recordStepSpatialSpawn } from '../src/core/spatialQuery.js';
import { makeEntity } from '../src/core/entity.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_CALLIN_RECORD_KIND } from '../src/data/swarmDraft.js';
import { runSession } from '../src/systems/runSession.js';
import { fields as fieldOwner } from '../src/systems/fields.js';
import { swarmFortify } from '../src/systems/swarmFortify.js';
import { sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { fieldBodyProfile } from '../src/systems/fields.js';
import {
  createSwarmCallinsDirector,
  LANCE_DAMAGE,
  LANCE_RADIUS_WU,
  SMART_BOMB_DAMAGE,
} from '../src/systems/swarmCallins.js';
import { masslineSnares } from '../src/systems/masslineSnares.js';
import { lineSweepContact } from '../src/systems/masslineImpacts.js';

const DT = 1 / 60;
const SEED = 4242;
// The ZC-seed rig's body spec: a schema-1 dynamic body the physical query admits.
const BODY = (over = {}) => ({
  schemaVersion: 1, dynamic: true, mass: 20, radius: 8, inertiaY: 1280, revision: 0, ...over,
});

// Iteration-counting roster: the physical query's no-step-grid fallback walks entityList
// once per gather (physicalEffects gatherPhysicalCandidates), so one strike examined
// 2 x length under the base shape and must examine length now.
class CountingArray extends Array {
  constructor(...items) { super(...items); this.examined = 0; }
  *[Symbol.iterator]() {
    for (const value of super[Symbol.iterator]()) { this.examined++; yield value; }
  }
}

function bootCallins({ stock = [] } = {}) {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const damagePackets = [];
  const h = { state, bus, emitted, damagePackets, onRoute: null, callins: null, player: null };
  const helpers = {
    routeCombatDamage(request) {
      damagePackets.push(request);
      if (h.onRoute) h.onRoute(request);
      return { ok: true };
    },
    spawnEntity(spec) {
      const entity = {
        ...spec,
        id: spec.id ?? state.nextEntityId++,
        occupantGeneration: 1,
        alive: spec.alive !== false,
        collides: spec.collides !== false,
        flags: { ...(spec.flags || {}) },
        data: { ...(spec.data || {}) },
        pos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 },
        prevPos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 },
        vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  const callins = createSwarmCallinsDirector(ctx);
  callins.init();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: 'helios_core' });
  state.run.modifiers = stock.map(([callinId, count]) => ({ kind: SWARM_CALLIN_RECORD_KIND, callinId, count }));
  state.run.phase = 'active';
  state.mode = 'flight';
  state.simTime = 0;
  state.input = { actions: {}, aimAngle: 0 };
  // Swap the roster for the counting one before any spawn pushes into it.
  state.entityList = new CountingArray(...state.entityList);
  const player = helpers.spawnEntity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 20, hull: 200, hullMax: 200, physicsBody: BODY(), data: {},
  });
  state.playerId = player.id;
  Object.assign(h, { callins, helpers, player });
  return h;
}

function spawnBody(h, { type = 'ship', team = 1, pos, vel = { x: 0, z: 0 }, radius = 8, mass = 20, ownerId = null, data = {} } = {}) {
  return h.helpers.spawnEntity({
    type, team, pos, vel, radius, mass, rot: 0, hull: 100, hullMax: 100, ownerId,
    physicsBody: BODY({ mass, radius }), data,
  });
}

function pressCallin(h) {
  h.state.input.actions.callIn = true;
  h.callins.update(DT, h.state);
  h.state.input.actions.callIn = false;
  h.callins.update(DT, h.state);
}

function strikeLances(h) {
  const telegraph = h.emitted.filter((e) => e.event === 'swarm:callinTelegraph').at(-1);
  assert.ok(telegraph, 'fixture: the press painted a lance');
  h.state.simTime = telegraph.payload.atS + DT;
  h.callins.update(DT, h.state);
}

const queuedImpulses = (entity) => consumePhysicsCommand(entity)?.impulses || [];
const packetTargets = (h) => h.damagePackets.map((p) => p.targetId);

// Base law (physicalEffects admitCandidate): reach = radius + body.radius, centre distance
// strictly greater than reach is rejected, so distance == reach is IN. Final order is the
// gather sort: distance^2 to the centre, then compareIds (physicalEffects ordered()).
// Lance centre here is the aim point (320,0): player (0,0), aimAngle 0 (cos->x, sin->z).
test('(b) lance disc endpoints are inclusive at reach and hits land nearest-first, id tie-break', () => {
  const h = bootCallins({ stock: [['orbital_lance', 1]] });
  const C = { x: 320, z: 0 };
  const near = spawnBody(h, { pos: { x: C.x, z: C.z } });                    // d=0
  const edgeIn = spawnBody(h, { pos: { x: C.x + LANCE_RADIUS_WU + 8, z: C.z } }); // d=42 == reach
  const edgeOut = spawnBody(h, { pos: { x: C.x + LANCE_RADIUS_WU + 9, z: C.z } }); // d=43 > reach
  const tieB = spawnBody(h, { pos: { x: C.x, z: C.z - 20 } });              // d=20, lower id
  const tieA = spawnBody(h, { pos: { x: C.x, z: C.z + 20 } });              // d=20, higher id
  const centre2 = spawnBody(h, { pos: { x: C.x, z: C.z } });                // d=0, higher id than near
  // Put tieA ahead of tieB in the roster: order must still follow id, not roster position.
  const list = h.state.entityList;
  const ia = list.indexOf(tieA); const ib = list.indexOf(tieB);
  list[ia] = tieB; list[ib] = tieA;

  pressCallin(h);
  strikeLances(h);

  assert.deepEqual(packetTargets(h), [near.id, centre2.id, tieB.id, tieA.id, edgeIn.id]);
  for (const packet of h.damagePackets) {
    assert.equal(packet.packet.channels.kinetic, LANCE_DAMAGE, 'one authored packet per hull per strike');
    assert.equal(packet.origin.id, 'swarm_orbital_lance');
  }
  for (const body of [near, centre2, tieB, tieA, edgeIn]) {
    assert.equal(queuedImpulses(body).length, 1, 'exactly one shove per strike');
  }
  assert.equal(queuedImpulses(edgeOut).length, 0, 'one wu past reach takes nothing');
  assert.equal(queuedImpulses(h.player).length, 0, 'the player is never a lance target');
});

// Base law: the lance is point-sampled at the strike tick — queryPhysicalBodies admits on
// current positions only (no swept disc). A hull that was inside during the telegraph but
// left before the strike is missed; a hull that arrived by the strike tick is hit.
test('(c) lance crossing between ticks: only the strike-tick sample counts', () => {
  const h = bootCallins({ stock: [['orbital_lance', 1]] });
  const leaver = spawnBody(h, { pos: { x: 320, z: 0 } });
  const enterer = spawnBody(h, { pos: { x: 900, z: 0 } });

  pressCallin(h);
  leaver.pos = { x: 900, z: 0 };
  enterer.pos = { x: 330, z: 0 };
  strikeLances(h);

  assert.deepEqual(packetTargets(h), [enterer.id]);
  assert.equal(queuedImpulses(leaver).length, 0);
  assert.equal(queuedImpulses(enterer).length, 1);
});

// Base law: _tickLances resolves every due lance in push order, each gathering its own
// disc (swarmCallins _tickLances). Two columns 40 wu apart (reach 42 each) overlap on V.
// Lance 1 at (1000,0): A d0, V d20, B d40. Lance 2 at (1040,0): B d0, V d20, A d40.
test('(d) overlapping lance fields: the shared hull takes one packet and one shove per column', () => {
  const h = bootCallins({ stock: [['orbital_lance', 2]] });
  const A = spawnBody(h, { pos: { x: 1000, z: 0 } });
  const B = spawnBody(h, { pos: { x: 1040, z: 0 } });
  const V = spawnBody(h, { pos: { x: 1020, z: 0 } });

  h.state.player.tether = { active: true, targetId: A.id };
  pressCallin(h);
  h.state.player.tether = { active: true, targetId: B.id };
  pressCallin(h);
  strikeLances(h);

  assert.deepEqual(packetTargets(h), [A.id, V.id, B.id, B.id, V.id, A.id]);
  for (const body of [A, B, V]) assert.equal(queuedImpulses(body).length, 2, 'one shove per column');
});

// Base law: isHostileHull (swarmCallins) is alive + not-the-player + type ship/drone —
// there is no team check, so a team-0 escort in the column is thrown and packeted like
// any hull; only the player hull itself is exempt. The bomb's damage pass additionally
// excludes anchored bodies (its gather used includeAnchored:false): a landmark-flagged
// ship is thrown but takes no packet, and a loose pickup is thrown with no packet either.
test('(e) allied traffic: escorts are in the blast, the pilot and anchored/landmark hulls are not packeted', () => {
  const lance = bootCallins({ stock: [['orbital_lance', 1]] });
  const ally = spawnBody(lance, { team: 0, pos: { x: 10, z: 0 } });
  const hostile = spawnBody(lance, { team: 1, pos: { x: 20, z: 0 } });
  lance.state.player.tether = { active: true, targetId: ally.id };
  pressCallin(lance);
  strikeLances(lance);
  assert.deepEqual(packetTargets(lance), [ally.id, hostile.id]);
  assert.equal(queuedImpulses(ally).length, 1);
  assert.equal(queuedImpulses(lance.player).length, 0, 'the pilot standing in the column takes nothing');

  const bomb = bootCallins({ stock: [['smart_bomb', 1]] });
  const bombAlly = spawnBody(bomb, { team: 0, pos: { x: 50, z: 0 } });
  const bombHostile = spawnBody(bomb, { team: 1, pos: { x: 60, z: 0 } });
  const ore = spawnBody(bomb, { type: 'pickup', team: 0, pos: { x: 70, z: 0 } });
  const landmark = spawnBody(bomb, { team: 1, pos: { x: 80, z: 0 }, data: { landmark: true } });
  pressCallin(bomb);
  assert.deepEqual(packetTargets(bomb), [bombAlly.id, bombHostile.id]);
  for (const packet of bomb.damagePackets) assert.equal(packet.packet.channels.kinetic, SMART_BOMB_DAMAGE);
  assert.ok(queuedImpulses(bombAlly)[0].x > 0, 'the escort is thrown outward with the room');
  assert.equal(queuedImpulses(ore).length, 1, 'loose cargo rides the throw, no packet');
  assert.equal(queuedImpulses(bomb.player).length, 0);
  assert.equal(landmark.alive, true, 'fixture: the landmark hull was in the room and unpacketed');
});

// Base law: the impulse pass completes over the snapshot before the damage pass routes
// any packet, and the damage pass rechecks alive per visit (isHostileHull). A route
// callback that kills and unlists the NEXT hull mid-pass therefore skips only that
// hull's packet — its queued shove stands, and later hulls are neither skipped nor
// double-hit. The reused snapshot preserves exactly this: route callbacks cannot
// mutate the gathered array, only the roster it was taken from.
test('(f) a damage callback removing the next body mid-query skips only its packet', () => {
  const h = bootCallins({ stock: [['orbital_lance', 1]] });
  const d0 = spawnBody(h, { pos: { x: 320, z: 0 } });
  const d10 = spawnBody(h, { pos: { x: 330, z: 0 } });
  const d20 = spawnBody(h, { pos: { x: 340, z: 0 } });
  h.onRoute = (request) => {
    if (request.targetId !== d0.id) return;
    d10.alive = false;
    h.state.entities.delete(d10.id);
    h.state.entityList.splice(h.state.entityList.indexOf(d10), 1);
  };

  pressCallin(h);
  strikeLances(h);

  assert.deepEqual(packetTargets(h), [d0.id, d20.id]);
  assert.equal(queuedImpulses(d0).length, 1);
  assert.equal(queuedImpulses(d10).length, 1, 'the shove landed before the callback ever ran');
  assert.equal(queuedImpulses(d20).length, 1);
});

// (g) Counting: with no step grid published the physical query's fallback walks the whole
// roster per gather. Base shape gathers twice per strike (impulse + damage) = 2 x roster;
// the fix gathers once. Failures under base: examined would be 62 for a 31-body roster.
test('(g) one strike examines the roster once, not once per pass (lance and bomb)', () => {
  const lance = bootCallins({ stock: [['orbital_lance', 1]] });
  const inLance = [320, 330, 340].map((x) => spawnBody(lance, { pos: { x, z: 0 } }));
  for (let i = 0; i < 27; i++) spawnBody(lance, { pos: { x: 5000 + i * 200, z: 0 } });
  const lanceTotal = lance.state.entityList.length;
  pressCallin(lance);
  lance.state.entityList.examined = 0;
  strikeLances(lance);
  assert.deepEqual(packetTargets(lance), inLance.map((b) => b.id));
  assert.ok(lance.state.entityList.examined <= lanceTotal,
    `lance strike examined ${lance.state.entityList.examined} of ${lanceTotal} (base shape: ${2 * lanceTotal})`);

  const bomb = bootCallins({ stock: [['smart_bomb', 1]] });
  const inBomb = [50, 60, 70].map((x) => spawnBody(bomb, { pos: { x, z: 0 } }));
  for (let i = 0; i < 27; i++) spawnBody(bomb, { pos: { x: 5000 + i * 200, z: 0 } });
  const bombTotal = bomb.state.entityList.length;
  bomb.state.entityList.examined = 0;
  pressCallin(bomb);
  assert.deepEqual(packetTargets(bomb), inBomb.map((b) => b.id));
  assert.ok(bomb.state.entityList.examined <= bombTotal,
    `bomb examined ${bomb.state.entityList.examined} of ${bombTotal} (base shape: ${2 * bombTotal})`);
});

// Base law (the (f) callback law applied to the bomb): the damage pass rechecks
// alive per visit (isHostileHull, swarmCallins _damageHostiles), so a route
// callback killing the next packetable hull mid-pass skips only its packet,
// exactly as the lance law (f). The anchored hull (data.isLandmark —
// physicalResponse isAnchoredPhysicalBody — not the data.landmark flag (e)
// used) sits nearer than the ties yet takes the throw into its recoil ledger
// (queuePhysicsImpulse's anchored branch, never the command vector) and no
// packet. This test does NOT pin tie order: `near` is both lowest-id and
// nearest, and the callback kills tieLow before its visit, so reverse-tie and
// id-only orderings produce the same packets here. Tie order is pinned by the
// next test, which has no callback kill.
test('(f) bomb callback killing the next hull mid-pass skips only its packet (anchored excluded)', () => {
  const h = bootCallins({ stock: [['smart_bomb', 1]] });
  const near = spawnBody(h, { pos: { x: 30, z: 0 } });                        // d30, lowest id
  const anchored = spawnBody(h, { pos: { x: -40, z: 0 }, data: { isLandmark: true } }); // d40, anchored
  const tieLow = spawnBody(h, { pos: { x: 60, z: 20 } });                     // d^2 4000, lower id
  const tieHigh = spawnBody(h, { pos: { x: 60, z: -20 } });                   // d^2 4000, higher id
  // Roster order: the high-id tie first, the near hull last. Packet order must not follow it.
  h.state.entityList.splice(0, h.state.entityList.length, h.player, tieHigh, anchored, tieLow, near);
  h.onRoute = (request) => {
    if (request.targetId !== near.id) return;
    tieLow.alive = false;
    h.state.entities.delete(tieLow.id);
    h.state.entityList.splice(h.state.entityList.indexOf(tieLow), 1);
  };

  pressCallin(h);

  assert.deepEqual(packetTargets(h), [near.id, tieHigh.id]);
  assert.equal(queuedImpulses(near).length, 1);
  assert.equal(queuedImpulses(tieLow).length, 1, 'the shove landed before the callback ever ran');
  assert.equal(queuedImpulses(tieHigh).length, 1);
  assert.equal(queuedImpulses(anchored).length, 0, 'anchored impulses never enter the physics command vector');
  assert.equal(hasPendingAnchoredPhysicsImpulse(anchored), true, 'the anchored hull takes the throw into its recoil ledger');
  assert.equal(packetTargets(h).includes(anchored.id), false, 'the anchored hull takes no packet');
  const anchoredShove = consumeAnchoredPhysicsImpulse(anchored);
  assert.ok(anchoredShove && anchoredShove.x < 0 && anchoredShove.z === 0,
    'the recoil shove points away from the bomb (anchored sits at x=-40, bomb at origin)');
  assert.equal(queuedImpulses(h.player).length, 0);
});

// Base law (bomb snapshot order pin): queryPhysicalBodies orders by
// (distance^2, id) (physicalEffects ordered, combat/physicalEffects.js:40,
// sorted at :116); _detonateSmartBomb routes packets in snapshot order
// (swarmCallins.js:224,241-242) and _damageHostiles visits them in that order
// (:254-262). Two equidistant hulls from the bomb centre at the origin —
// tieLow (60,20) and tieHigh (60,-20), both distance^2 4000, tieLow the lower
// id — packet id-ascending under BOTH roster permutations, with no callback
// kill to mask the order. A nearer hull carrying the highest id packets
// first, so an id-only ordering (distance ignored) also fails: correct order
// is (900, near), (4000, tieLow), (4000, tieHigh).
test('(b) bomb equidistant ties packet id-ascending under both roster permutations, no callback kill', () => {
  const h = bootCallins({ stock: [['smart_bomb', 2]] });
  const tieLow = spawnBody(h, { pos: { x: 60, z: 20 } });   // d^2 4000, lower id
  const tieHigh = spawnBody(h, { pos: { x: 60, z: -20 } }); // d^2 4000, higher id
  const near = spawnBody(h, { pos: { x: 30, z: 0 } });      // d^2 900, highest id
  const expected = [near.id, tieLow.id, tieHigh.id];

  // Permutation 1: high-id tie ahead of low-id tie in the roster, near last.
  h.state.entityList.splice(0, h.state.entityList.length, h.player, tieHigh, tieLow, near);
  pressCallin(h);
  assert.deepEqual(packetTargets(h), expected, 'roster permutation 1 (high tie first, near last)');

  // Permutation 2: pair relative order swapped, near first. No callback is
  // registered in either press, so nothing can skip or reorder a visit.
  h.damagePackets.length = 0;
  h.state.entityList.splice(0, h.state.entityList.length, h.player, near, tieLow, tieHigh);
  pressCallin(h);
  assert.deepEqual(packetTargets(h), expected, 'roster permutation 2 (low tie first, near first)');
  for (const body of [near, tieLow, tieHigh]) {
    assert.equal(queuedImpulses(body).length, 2, 'one shove per bomb, neither bomb masked');
  }
});

// ---- transverse snare (masslineSnares _scanCrossings) -------------------------
// Harness mirrors test/massline-transverse-snare-head.test.mjs: preview from player
// (0,0) aiming (100,0) deploys the segment (100,80)->(100,-80) (length 160).
function snareBus() {
  const listeners = new Map();
  return {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    emit(type, payload) { for (const fn of listeners.get(type) || []) fn(payload); },
  };
}

function snareBody(spec) {
  const entity = makeEntity({
    alive: true, collides: spec.collides !== false, mass: spec.mass || 40,
    hull: 100, hullMax: 100, rot: spec.rot || 0, thrust: spec.thrust || 0, ...spec,
  });
  entity.id = spec.id;
  return entity;
}

function bootSnare(victimSpecs) {
  const bus = snareBus();
  const player = snareBody({
    id: 1, type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6,
    data: { derived: { masslineHeadId: 'transverse_snare' } },
  });
  const victims = victimSpecs.map((spec) => snareBody(spec));
  const state = {
    mode: 'flight', tick: 100, simTime: 5, playerId: player.id, player: {},
    input: { aimWorld: { x: 100, z: 0 }, actions: {} },
    entities: new Map([[player.id, player], ...victims.map((v) => [v.id, v])]),
    entityList: [player, ...victims],
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true,
      shipLike: [player, ...victims], payloads: [],
    },
  };
  let nextId = 20;
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = nextId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const attachments = fakeSnareAttachments(state);
  const registry = { get: (id) => (id === 'combat' ? { kernel: { attachments } } : null) };
  const system = Object.create(masslineSnares);
  system.init({ state, bus, helpers, registry });
  return { state, bus, helpers, attachments, system, player, victims };
}

function fakeSnareAttachments(state) {
  const byId = new Map();
  let next = 1;
  const rebindCalls = [];
  return {
    rebindCalls,
    create(spec) {
      const owner = state.entities.get(spec.ownerId);
      const target = state.entities.get(spec.targetId);
      if (!owner || !target) return { ok: false, reason: 'endpoint_missing' };
      const attachment = {
        id: `att_${next++}`, defId: spec.defId, ownerId: spec.ownerId, targetId: spec.targetId,
        controllerId: spec.controllerId, controlMode: spec.controlMode, state: 'active',
        restLength: Math.hypot(target.pos.x - owner.pos.x, target.pos.z - owner.pos.z),
        lastTension: 0, lastImpulse: 0, nearBreakWarned: false,
      };
      byId.set(attachment.id, attachment);
      return { ok: true, attachment };
    },
    get: (id) => byId.get(id) || null,
    cut: (id) => {
      const attachment = byId.get(id);
      if (!attachment || attachment.state !== 'active') return { ok: false };
      attachment.state = 'broken';
      return { ok: true, attachment };
    },
    rebind(id, actorId, spec) {
      const attachment = byId.get(id);
      rebindCalls.push({ id, actorId, spec });
      if (!attachment || attachment.state !== 'active') return { ok: false };
      attachment.ownerId = spec.ownerId;
      attachment.targetId = spec.targetId;
      attachment.controllerId = spec.controllerId;
      attachment.controlMode = spec.controlMode;
      attachment.restLength = Math.hypot(spec.targetWorld.x - spec.sourceWorld.x, spec.targetWorld.z - spec.sourceWorld.z);
      return { ok: true, attachment };
    },
  };
}

function deploySnare(h) {
  h.system.handleInput({ state: h.state, player: h.player, wantsLatch: false });
  h.state.tick += 1; h.state.simTime += DT;
  h.system.handleInput({ state: h.state, player: h.player, wantsLatch: true, masslineCommand: { latch: true } });
  h.system.update(DT, h.state);
  h.state.tick += 1; h.state.simTime += DT;
  h.system.update(DT, h.state); // endpoints admitted, attachment created
  h.state.tick += 1; h.state.simTime += 0.4; // past the 0.35 s arm delay
}

// Base law (masslineImpacts lineSweepContact): the along-line fraction t must satisfy
// 0.08 < t < 0.92 (SWEEP_ENDPOINT_MARGIN) — endpoint-body hits stay out of the sweep.
// Crossing at z=-60: t = 140/160 = 0.875, caught. At z=-75: t = 155/160 = 0.96875, past it.
test('(b) snare endpoints: crossings inside the 0.08 margin are caught, past it are not', () => {
  for (const [z, caught] of [[-60, true], [-75, false]]) {
    const h = bootSnare([{
      id: 2, type: 'ship', team: 1, pos: { x: 100.5, z }, vel: { x: 60, z: 0 }, radius: 4,
      data: { ai: { forcePlayerTarget: true } },
    }]);
    deploySnare(h);
    h.system.update(DT, h.state);
    assert.equal(h.attachments.rebindCalls.length, caught ? 1 : 0, `z=${z}`);
    if (caught) assert.equal(h.attachments.rebindCalls[0].spec.targetId, 2);
  }
});

// Margin bracket + strictness pin for lineSweepContact (masslineImpacts.js):
// SWEEP_ENDPOINT_MARGIN = 0.08 (:44); the gate rejects iff
// t <= 0.08 || t >= 1 - 0.08 (:540). Live snare route: preview from player
// (0,0) aiming (100,0) gives source (100,80), target (100,-80)
// (masslineSnares.js:66-80), and snareContact forwards
// lineSweepContact(source, target, ...) (:794), so with dx=0, dz=-160,
// lengthSq=25600 and victim z: t = (80-z)/160. The four dyadic z values make
// rz*dz an exact integer and t an exact dyadic fraction — no rounding
// ambiguity: z=67.34375 -> t=2025/25600=0.0791015625 (reject),
// z=67.1875 -> t=2050/25600=0.080078125 (caught),
// z=-67.1875 -> t=0.919921875 (caught), z=-67.34375 -> t=0.9208984375
// (reject). All other gates pass identically (signed distance 0.5 inside the
// 4.75 band, transverse speed 60 >= 25; masslineImpacts.js:544-558), so
// caught-ness is decided by the t-gate alone, bracketing the margin to
// [81/1024, 41/512). The (b) test above brackets only [0.03125, 0.125).
test('(b) snare endpoints: dyadic probes bracket the 0.08 margin to [81/1024, 41/512)', () => {
  for (const [z, caught] of [[67.34375, false], [67.1875, true], [-67.1875, true], [-67.34375, false]]) {
    const h = bootSnare([{
      id: 2, type: 'ship', team: 1, pos: { x: 100.5, z }, vel: { x: 60, z: 0 }, radius: 4,
      data: { ai: { forcePlayerTarget: true } },
    }]);
    deploySnare(h);
    h.system.update(DT, h.state);
    assert.equal(h.attachments.rebindCalls.length, caught ? 1 : 0, `z=${z} t=${(80 - z) / 160}`);
    if (caught) assert.equal(h.attachments.rebindCalls[0].spec.targetId, 2);
  }
});

// Exact-boundary strictness pin, calling the predicate directly: with owner
// (0,0) -> target (0,1024), dz=1024 and lengthSq=2^20, so every arithmetic
// step below is a power-of-two scaling and computed t is exact. Companions
// just inside both ends (z=84 -> t=0.08203125; z=940 -> t=0.91796875) return
// contacts, proving the remaining gates pass in this geometry (normal
// (-1,0), signed distance -0.5, previous +0.5, band 4.75, |transverse| 60
// >= WHIP_IMPACT_MIN_SPEED 25; masslineImpacts.js:542-558). At the boundary
// itself: z = 0.08*1024 makes computed t the margin double itself (same
// literal as :44, scaled exactly), so line 540's t <= margin rejects ->
// null; a '<' mutant would fall through to the companion-proven contact.
// z = (1-0.08)*1024 likewise makes t exactly the 1-margin threshold double
// (identical arithmetic to :540's RHS), so t >= threshold rejects -> null;
// a '>' mutant is killed the same way.
test('(b) snare sweep boundary: exact t=0.08 and t=0.92 reject (strict <= / >=)', () => {
  const owner = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const target = { pos: { x: 0, z: 1024 }, vel: { x: 0, z: 0 } };
  const victimAt = (z) => ({ pos: { x: 0.5, z }, vel: { x: 60, z: 0 }, radius: 4 });

  const insideLow = lineSweepContact(owner, target, victimAt(84), DT);
  assert.ok(insideLow && insideLow.transverseSpeed === 60, 'fixture: just inside the low end contacts');
  const insideHigh = lineSweepContact(owner, target, victimAt(940), DT);
  assert.ok(insideHigh && insideHigh.transverseSpeed === 60, 'fixture: just inside the high end contacts');
  assert.equal(lineSweepContact(owner, target, victimAt(0.08 * 1024), DT), null,
    't exactly equals the 0.08 margin: <= rejects');
  assert.equal(lineSweepContact(owner, target, victimAt((1 - 0.08) * 1024), DT), null,
    't exactly equals the 1-0.08 threshold: >= rejects');
});

// Base law: lineSweepContact is swept — it tests the signed-distance interval
// [now - transverseSpeed*dt, now] against the contact band (radius + 0.75). At sample
// x=106 the hull sits 6 wu past the line, outside the 4.75 band (a point sample would
// miss); one tick earlier at vel 600 it was at signed -4, inside the band, so the
// crossing between ticks is caught.
test('(c) snare crossing between ticks is caught by the swept interval, not the sample', () => {
  const h = bootSnare([{
    id: 2, type: 'ship', team: 1, pos: { x: 106, z: 0 }, vel: { x: 600, z: 0 }, radius: 4,
    data: { ai: { forcePlayerTarget: true } },
  }]);
  deploySnare(h);
  h.system.update(DT, h.state);
  assert.equal(h.attachments.rebindCalls.length, 1);
  assert.equal(h.attachments.rebindCalls[0].spec.targetId, 2);
  assert.equal(h.state.player.remoteMassline.caughtId, 2);
});

// Base law: _scanCrossings evaluates every candidate with the pure contact test and
// selects the lowest id (compareIds) before any callback fires; _catch runs once,
// after selection. Two simultaneous crossers: id 3 wins over id 5 regardless of roster
// order, and a caught-listener killing the loser cannot produce a second catch.
test('(f) snare simultaneous crossers: lowest id is caught once, the loser callback changes nothing', () => {
  const h = bootSnare([
    { id: 5, type: 'ship', team: 1, pos: { x: 100.5, z: 10 }, vel: { x: 60, z: 0 }, radius: 4, data: { ai: { forcePlayerTarget: true } } },
    { id: 3, type: 'ship', team: 1, pos: { x: 100.5, z: -10 }, vel: { x: 60, z: 0 }, radius: 4, data: { ai: { forcePlayerTarget: true } } },
  ]);
  let loserKilledByCallback = false;
  h.bus.on('massline:snareCaught', () => { h.victims[0].alive = false; loserKilledByCallback = true; });
  deploySnare(h);
  h.system.update(DT, h.state);
  assert.equal(h.attachments.rebindCalls.length, 1);
  assert.equal(h.attachments.rebindCalls[0].spec.targetId, 3);
  assert.equal(h.state.player.remoteMassline.caughtId, 3);
  assert.equal(loserKilledByCallback, true, 'fixture: the callback really ran during the catch');
});

// Base law (masslineSnares _scanCrossings payload lane): released site payloads ride
// non-colliding sensor bodies, so they never enter the spatial/shipLike lane; the
// dedicated entityIndex.payloads loop is the only path that can catch one. A payload
// crossing the armed segment (100,80)->(100,-80) at (100.5,0) is therefore caught
// exactly once through that loop alone — deleting the payload loop misses it entirely.
test('(b) snare payload lane: a non-colliding payload crosser is caught once via the payload index', () => {
  const h = bootSnare([]);
  const payload = snareBody({
    id: 7, type: 'payload', team: 1, pos: { x: 100.5, z: 0 }, vel: { x: 60, z: 0 }, radius: 4,
    collides: false, data: {},
  });
  payload.collides = false; // sensor body: fixture states the lane isolation itself
  assert.equal(h.state.entityIndex.shipLike.includes(payload), false, 'fixture: payload sits outside the ship lane');
  h.state.entities.set(payload.id, payload);
  h.state.entityIndex.payloads.push(payload);
  deploySnare(h);
  h.system.update(DT, h.state);
  assert.equal(h.attachments.rebindCalls.length, 1);
  assert.equal(h.attachments.rebindCalls[0].spec.targetId, 7);
  assert.equal(h.state.player.remoteMassline.caughtId, 7);
});

// ---- fortify repulsor (swarmFortify arming + fields gather/kernel) ------------
// Harness mirrors swarm-fortify.test.mjs's repulsor cadence rig. The pylon field is
// radius 150, strength 180, maxAffected 8 (data/swarmFortify.js); six probes sit inside
// it, so the cap never binds. Gather order is the physical query's (distance^2, id);
// the energised set is the kernel's fieldAffectsBody over the field's filters
// (excludeIds [pilot], excludeOwnerIds [pilot], and no excludeTeams because the pilot
// is team 0 — physicalStructureSpec adds the team filter only for a non-zero team).
test('(a) repulsor at high density: gather order is distance/id, energised set follows the filters', () => {
  const listeners = new Map();
  const bus = {
    on(event, fn) {
      const rows = listeners.get(event) || [];
      rows.push(fn);
      listeners.set(event, rows);
      return () => listeners.set(event, (listeners.get(event) || []).filter((row) => row !== fn));
    },
    emit(event, payload) { for (const fn of [...(listeners.get(event) || [])]) fn(payload); },
  };
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 27 });
  run.phase = 'draft'; run.wave = 1; run.credits = 200;
  const state = { run, playerId: 1, tick: 0, simTime: 0, entities: new Map(), entityList: [], fields: null };
  const player = { id: 1, type: 'ship', alive: true, collides: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, team: 0 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: state.entities.size + 100, alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      bus.emit('entity:spawned', { id: entity.id, entity });
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return false;
      state.entities.delete(id);
      state.entityList.splice(state.entityList.indexOf(entity), 1);
      return true;
    },
  };
  try {
    runSession.init({ state, bus });
    fieldOwner.init({ state, bus, helpers: {} });
    swarmFortify.init({ state, bus, helpers, registry: new Map([['runSession', runSession], ['fields', fieldOwner]]) });
    bus.emit('run:wavePlanned', { wave: 1 });
    const runToken = swarmFortify.getReadModel().runToken;
    const receipt = swarmFortify.build({ requestId: 1, runToken, deviceId: 'repulsor_pylon', socketId: 'front-near' });
    assert.equal(receipt.accepted, true);
    const pylon = [...state.entities.values()].find((entity) => entity.data?.swarmFortify?.deviceId === 'repulsor_pylon');
    const fieldId = pylon.data.fieldAnchor.fieldId;

    state.run.phase = 'active';
    state.tick = 90;
    swarmFortify.update();
    fieldOwner._syncAnchoredFields(state, state.fields);
    const liveField = fieldOwner._kernel.get(fieldId);
    assert.equal(liveField.strength, 180, 'the pulse arms at tick 90 (intervalTicks 90)');

    // The pilot leaves the arena; probes are placed by offset from the pylon itself.
    player.pos = { x: 10000, z: 0 };
    const probeBody = {
      schemaVersion: 1, dynamic: true, mass: 2, radius: 8, inertiaY: 64, revision: 0,
    };
    const probes = [
      { id: 201, type: 'pickup', team: 0, dx: 35, dz: 0 },
      { id: 202, type: 'drone', team: 2, dx: -50, dz: 0 },
      { id: 200, type: 'ship', team: 1, dx: 35, dz: 0 },
      { id: 203, type: 'pickup', team: 0, dx: 0, dz: 80 },
      { id: 205, type: 'pickup', team: 0, dx: 20, dz: 0, ownerId: 1 },
      { id: 206, type: 'ship', team: 0, dx: 0, dz: -60, ownerId: 'escort-owner' },
      { id: 204, type: 'pickup', team: 0, dx: 151, dz: 0 },
    ].map(({ dx, dz, ...rest }) => ({
      alive: true, collides: true, vel: { x: 0, z: 0 }, radius: 8, ownerId: null, data: {},
      ...rest, pos: { x: pylon.pos.x + dx, z: pylon.pos.z + dz }, physicsBody: { ...probeBody },
    }));
    for (const probe of probes) {
      state.entities.set(probe.id, probe);
      state.entityList.push(probe);
    }
    const byId = new Map(probes.map((probe) => [probe.id, probe]));

    // Gather (the fields owner's own per-field query): geometric disc r<=150 over dynamic
    // bodies, ordered by (distance^2, id): 205 d2=400, 200/201 d2=1225 (id breaks the tie,
    // roster order has 201 first), 202 d2=2500, 206 d2=3600, 203 d2=6400. 204 at 151 is out;
    // the pylon itself is not dynamic and drops at eligibility.
    const gathered = fieldOwner._collectFieldCandidates(liveField, state, []);
    assert.deepEqual(gathered.map((b) => b.id), [205, 200, 201, 202, 206, 203]);

    const accel = (probe) => sampleFieldAcceleration(
      probe.pos, { x: 0, z: 0 }, [liveField], 0, fieldBodyProfile(probe, state));
    assert.ok(accel(byId.get(201)).ax > 0, 'ore is pushed outward (+x side)');
    assert.ok(accel(byId.get(200)).ax > 0, 'the hostile ship at the same spot is pushed outward');
    assert.ok(accel(byId.get(202)).ax < 0, 'the drone on the -x side is pushed -x');
    assert.ok(accel(byId.get(203)).az > 0, 'ore on the +z side is pushed +z');
    assert.ok(accel(byId.get(206)).az < 0, 'the team-0 escort (not the pilot) still feels the pulse');
    assert.deepEqual(accel(byId.get(205)), { ax: 0, az: 0 }, 'pilot-owned cargo is filtered by owner id');
    assert.deepEqual(accel(byId.get(204)), { ax: 0, az: 0 }, 'one wu past the 150 radius feels nothing');
    assert.deepEqual(
      sampleFieldAcceleration({ x: pylon.pos.x + 35, z: pylon.pos.z }, player.vel, [liveField], 0, fieldBodyProfile(player, state)),
      { ax: 0, az: 0 }, 'the pilot hull itself is excluded by identity');

    // Live energiser drive (additive): the kernel sample above never ticks the
    // accelerator membership/force pass (fields.js _applyForces), where the duplicated
    // excludeOwnerIds filter (fieldStepAccelerator fieldAffectsSlot) and the
    // maxAffected cap (gather sort, then admit break) actually live. Six more passing
    // probes put 11 filter-passing bodies in the field against a cap of 8. Hand-derived
    // distances from the pylon: existing passing 200/201 d35, 202 d50, 206 d60, 203 d80
    // (205 d20 is pilot-owned); new 305 d15, 304 d25, 303 d45, 302 d55, 301 d70, 300 d90.
    // Nearest-8 passing in (distSq, id) order: 305, 304, 200, 201, 303, 202, 302, 206.
    // Roster/id-first-8 would admit 200, 201, 202, 203, 206, 300, 301, 302 instead;
    // ignoring excludeOwnerIds would admit 205 and drop 206.
    // Rig precondition (traced): the step grid was built by the gather above at the
    // frozen tick 90 and is keyed (tick, entityList identity) (spatialQuery
    // currentGrid); syncStepSpatialQuery only refits existing rows, so bodies born
    // after that build join only via the production spawn seam
    // recordStepSpatialSpawn (coreSystem spawn paths; spatialQuery spawned
    // supplements). The six live probes register through it below — a bare
    // entityList push leaves them invisible to the membership gather (affected 5).
    const liveProbes = [
      { id: 300, type: 'pickup', team: 0, dx: -90, dz: 0 },
      { id: 301, type: 'pickup', team: 0, dx: 70, dz: 0 },
      { id: 302, type: 'pickup', team: 0, dx: 0, dz: -55 },
      { id: 303, type: 'pickup', team: 0, dx: 0, dz: 45 },
      { id: 304, type: 'pickup', team: 0, dx: -25, dz: 0 },
      { id: 305, type: 'pickup', team: 0, dx: 15, dz: 0 },
    ].map(({ dx, dz, ...rest }) => ({
      alive: true, collides: true, vel: { x: 0, z: 0 }, radius: 8, mass: 2, ownerId: null, data: {},
      occupantGeneration: 1, flags: {},
      ...rest, pos: { x: pylon.pos.x + dx, z: pylon.pos.z + dz }, physicsBody: { ...probeBody },
    }));
    for (const probe of liveProbes) {
      state.entities.set(probe.id, probe);
      state.entityList.push(probe);
      recordStepSpatialSpawn(state, probe);
    }
    state.mode = 'flight';
    state.input = state.input || { actions: {} };
    fieldOwner._syncAnchoredFields(state, state.fields);
    const appliedLive = fieldOwner._applyForces(DT, state, state.fields);
    assert.equal(appliedLive.affected, 8, 'the repulsor cap admits exactly eight bodies live');
    const liveCounts = new Map();
    for (const probe of [...probes, ...liveProbes]) {
      const impulses = queuedImpulses(probe);
      liveCounts.set(probe.id, impulses.length);
      if (impulses.length > 0) {
        assert.ok(Math.hypot(impulses[0].x, impulses[0].z) > 0, `probe ${probe.id} consumed a real shove`);
      }
    }
    assert.equal(liveCounts.get(205), 0, 'pilot-owned cargo consumes no live impulse (excludeOwnerIds in the accelerator filter)');
    const consumedLive = [...liveCounts.entries()]
      .filter(([, count]) => count > 0)
      .map(([id]) => id)
      .sort((a, b) => a - b);
    assert.deepEqual(consumedLive, [200, 201, 202, 206, 302, 303, 304, 305],
      'live cap selection is nearest-8 by (distSq, id), not roster/id-first-8');
    for (const id of [300, 301, 203, 204]) {
      assert.equal(liveCounts.get(id), 0, `probe ${id} is past the cap (or the radius) and consumes nothing`);
    }
    assert.equal(queuedImpulses(player).length, 0, 'the pilot hull consumes nothing live');
  } finally {
    swarmFortify.destroy();
    runSession.destroy();
    for (const off of fieldOwner._lifecycleUnsubs || []) if (typeof off === 'function') off();
    fieldOwner._lifecycleUnsubs = [];
    fieldOwner._kernel?.clear?.();
    fieldOwner.state = null;
    fieldOwner.bus = null;
  }
});

// Cap-boundary tie pin for the live accelerator path (the (a) test above pins
// the 200/201 tie only on the _collectFieldCandidates gather; its live cap
// assertion sorts the consumed ids, and the tie sits at ranks 3-4, never
// straddling the cap). Here an equidistant pair competes for the LAST slot:
// seven nearer passing bodies (distSq 225..3364) plus ids 400/401, both
// distSq 3600 from the pylon, against maxAffected 8 (data/swarmFortify.js
// repulsor field; fieldStepAccelerator fm.maxAffected :817). The accelerator
// sorts forceable slots by compareSlotsByDist — (sortDistSq, id)
// (:144-146, sort at :971 when count > cap) — then admits in order until
// fieldAffected >= maxAffected (:1055,1072-1074). Sorted passing order is
// 310..316 (ranks 1-7), 400 (rank 8), 401 (rank 9): only 400 is admitted.
// This pin kills only the REVERSED id tie-break at
// fieldStepAccelerator.js:144: 400 and 401 are equidistant (distSq 3600) and
// straddle the last slot, so (sortDistSq, id) admits 400 (rank 8) only.
// It does NOT kill a distSq-only stable sort or roster-first-8 selection:
// candidates arrive id-sorted (queryFieldBodies -> queryStepRadius ->
// orderBodies, src/core/spatialQuery.js:406, under 48 entries), erasing
// registration order before the accelerator sort at
// fieldStepAccelerator.js:971, so a stable distSq-only sort still admits
// 400 — indistinguishable here. The no-sort/roster-first-8 mutant is killed
// by the earlier live-cap test above, not this one. Admission is read per
// body from its queued impulse — no sorted-set assertion.
test('(a) repulsor cap boundary: equidistant pair straddling the last slot admits the lower id live', () => {
  const listeners = new Map();
  const bus = {
    on(event, fn) {
      const rows = listeners.get(event) || [];
      rows.push(fn);
      listeners.set(event, rows);
      return () => listeners.set(event, (listeners.get(event) || []).filter((row) => row !== fn));
    },
    emit(event, payload) { for (const fn of [...(listeners.get(event) || [])]) fn(payload); },
  };
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 27 });
  run.phase = 'draft'; run.wave = 1; run.credits = 200;
  const state = { run, playerId: 1, tick: 0, simTime: 0, entities: new Map(), entityList: [], fields: null };
  const player = { id: 1, type: 'ship', alive: true, collides: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, team: 0 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: state.entities.size + 100, alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      bus.emit('entity:spawned', { id: entity.id, entity });
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return false;
      state.entities.delete(id);
      state.entityList.splice(state.entityList.indexOf(entity), 1);
      return true;
    },
  };
  try {
    runSession.init({ state, bus });
    fieldOwner.init({ state, bus, helpers: {} });
    swarmFortify.init({ state, bus, helpers, registry: new Map([['runSession', runSession], ['fields', fieldOwner]]) });
    bus.emit('run:wavePlanned', { wave: 1 });
    const runToken = swarmFortify.getReadModel().runToken;
    const receipt = swarmFortify.build({ requestId: 1, runToken, deviceId: 'repulsor_pylon', socketId: 'front-near' });
    assert.equal(receipt.accepted, true);
    const pylon = [...state.entities.values()].find((entity) => entity.data?.swarmFortify?.deviceId === 'repulsor_pylon');
    const fieldId = pylon.data.fieldAnchor.fieldId;

    state.run.phase = 'active';
    state.tick = 90;
    swarmFortify.update();
    fieldOwner._syncAnchoredFields(state, state.fields);
    const liveField = fieldOwner._kernel.get(fieldId);
    assert.equal(liveField.strength, 180, 'the pulse arms at tick 90 (intervalTicks 90)');

    // The pilot leaves the arena; probes are placed by offset from the pylon.
    player.pos = { x: 10000, z: 0 };
    const probeBody = {
      schemaVersion: 1, dynamic: true, mass: 2, radius: 8, inertiaY: 64, revision: 0,
    };
    const makeProbe = ({ dx, dz, ...rest }) => ({
      alive: true, collides: true, vel: { x: 0, z: 0 }, radius: 8, mass: 2, ownerId: null, data: {},
      occupantGeneration: 1, flags: {},
      ...rest, pos: { x: pylon.pos.x + dx, z: pylon.pos.z + dz }, physicsBody: { ...probeBody },
    });
    const nearer = [
      { id: 310, type: 'pickup', team: 0, dx: 15, dz: 0 },
      { id: 311, type: 'pickup', team: 0, dx: -25, dz: 0 },
      { id: 312, type: 'ship', team: 1, dx: 0, dz: 35 },
      { id: 313, type: 'drone', team: 2, dx: 0, dz: -45 },
      { id: 314, type: 'pickup', team: 0, dx: 50, dz: 0 },
      { id: 315, type: 'ship', team: 0, dx: -55, dz: 0 },
      { id: 316, type: 'pickup', team: 0, dx: 0, dz: 58 },
    ].map(makeProbe);
    for (const probe of nearer) {
      state.entities.set(probe.id, probe);
      state.entityList.push(probe);
    }
    const byId = new Map(nearer.map((probe) => [probe.id, probe]));

    // Build the tick-90 step grid over the nearer batch (same precondition as
    // the (a) test above: bodies born after this build join via supplements).
    assert.deepEqual(
      fieldOwner._collectFieldCandidates(liveField, state, []).map((b) => b.id),
      [310, 311, 312, 313, 314, 315, 316],
      'fixture: gather over the nearer batch is (distSq, id) order');

    // Tie pair at distSq 3600, higher id registered first through the spawn
    // seam. Registration order does not decide admission here: upstream
    // orderBodies id-sorts candidates (src/core/spatialQuery.js:406) before
    // the accelerator sort, so this pin kills only a reversed id tie-break
    // (fieldStepAccelerator.js:144), not a stable distSq-only sort.
    const tieHigh = makeProbe({ id: 401, type: 'drone', team: 2, dx: 0, dz: -60 });
    const tieLow = makeProbe({ id: 400, type: 'ship', team: 1, dx: 60, dz: 0 });
    for (const probe of [tieHigh, tieLow]) {
      state.entities.set(probe.id, probe);
      state.entityList.push(probe);
      recordStepSpatialSpawn(state, probe);
    }
    byId.set(400, tieLow);
    byId.set(401, tieHigh);

    state.mode = 'flight';
    state.input = state.input || { actions: {} };
    fieldOwner._syncAnchoredFields(state, state.fields);
    const applied = fieldOwner._applyForces(DT, state, state.fields);
    assert.equal(applied.affected, 8, 'the repulsor cap admits exactly eight bodies live');
    for (const id of [310, 311, 312, 313, 314, 315, 316]) {
      assert.equal(queuedImpulses(byId.get(id)).length, 1, `nearer probe ${id} admitted`);
    }
    const lowImpulses = queuedImpulses(tieLow);
    assert.equal(lowImpulses.length, 1, 'lower tie id takes the last admitted slot');
    assert.ok(Math.hypot(lowImpulses[0].x, lowImpulses[0].z) > 0, 'probe 400 consumed a real shove');
    assert.equal(queuedImpulses(tieHigh).length, 0, 'higher tie id is past the cap and consumes nothing');
    assert.equal(queuedImpulses(player).length, 0, 'the pilot hull consumes nothing live');
  } finally {
    swarmFortify.destroy();
    runSession.destroy();
    for (const off of fieldOwner._lifecycleUnsubs || []) if (typeof off === 'function') off();
    fieldOwner._lifecycleUnsubs = [];
    fieldOwner._kernel?.clear?.();
    fieldOwner.state = null;
    fieldOwner.bus = null;
  }
});
