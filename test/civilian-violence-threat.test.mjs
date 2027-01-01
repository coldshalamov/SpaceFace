import test from 'node:test';
import assert from 'node:assert/strict';
// traffic.js first: the role ops and their owner import each other.
import '../src/systems/traffic.js';
import { trafficRoleOps } from '../src/systems/trafficRoleOps.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { requestTrafficReaction } from '../src/systems/trafficReactionLease.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

// A worker is told to run from an attacker. A hit nobody dealt (a blast, a bare incident) has a
// place but nobody behind it: the hurt hull must not become the thing its neighbours run from.
for (const [who, self] of [['a neighbour', false], ['the struck worker itself', true]]) {
  test(`an unattributed hit gives ${who} a site and no pursuer`, () => {
    const hull = (id, data) => ({ id, type: 'ship', alive: true, pos: { x: id, z: 0 }, vel: { x: 0, z: 0 }, data });
    const worker = hull(8, { trafficRole: 'miner', jobId: 'j8' });
    const victim = self ? worker : hull(7, { trafficRole: 'miner' });
    const calls = [];
    const owner = {
      _lastCivilianAlarmAt: 10,
      _violenceThreatScratch: {},
      _nearbyViolence: () => ({ x: 5, z: 0, attackerId: null, victimId: victim.id }),
      _broadcastCivilianDistress() {},
      _emitCivilianViolenceFlee() {},
      helpers: { npcJobs: { interrupt: (jobId, threat) => calls.push({ jobId, ...threat }) } },
    };
    const state = { simTime: 10, world: { currentSectorId: 'sector_helios' }, entities: new Map([[worker.id, worker], [victim.id, victim]]) };
    trafficRoleOps._reactCivilianViolence.call(owner, worker, { role: 'miner' }, [], state);
    assert.equal(calls.length, 1, 'the shift is still interrupted');
    assert.equal(calls[0].entityId, null);
    assert.equal(calls[0].x, 5, 'the site of the hit is what it keeps clear of');
  });
}

// A pulse plate stores charge while boost is held and fires when it is let go, after the danger is over.
for (const [shipId, boosts] of [['ship_ironback', false], ['ship_kestrel', true]]) {
  test(`${shipId} flees a raider ${boosts ? 'on boost' : 'without storing up a burst'}`, () => {
    const hull = makeShipEntitySpec(shipId, { team: 2, pos: { x: 100, z: 0 }, rot: 0 });
    Object.assign(hull, { id: 5, alive: true, rot: 0, vel: { x: 0, z: 0 } });
    const raider = { id: 9, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
    let sent = null;
    const owner = Object.assign(Object.create(npcJobsRuntime), {
      state: { simTime: 1, entities: new Map([[5, hull], [9, raider]]) },
      _writeIntent: (entity, moveX, moveZ, boost) => { sent = { moveZ, boost }; },
    });
    owner._drive({ kind: 'hauler', threatId: 9, job: { phase: 'flee', route: [], routeIndex: 0, payload: {} } }, hull);
    assert.equal(sent.boost, boosts);
    assert.ok(sent.moveZ > 0.9, 'it still runs');
  });
}

// Loose cargo in the way makes a fleeing worker swerve, but never toward the gun it is running from.
for (const [what, speed, pod] of [
  ['its own load trailing on the escape side', -30, 160],
  ['ore between it and the raider while it still drifts that way', -100, 40],
  ['ore ahead on the way out', 100, 200],
]) {
  test(`a fleeing worker keeps its nose off the raider with ${what}`, () => {
    const hull = makeShipEntitySpec('ship_kestrel', { team: 2, pos: { x: 100, z: 0 }, rot: 0 });
    Object.assign(hull, { id: 5, alive: true, rot: speed < 0 ? Math.PI : 0, vel: { x: speed, z: 0 } });
    const raider = { id: 9, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
    const ore = { id: 7, type: 'cargo', alive: true, pos: { x: pod, z: 0 }, vel: { x: 0, z: 0 }, radius: 5 };
    const sent = {};
    const owner = Object.assign(Object.create(npcJobsRuntime), {
      state: { simTime: 1, entities: new Map([[5, hull], [9, raider], [7, ore]]), entityList: [hull, raider, ore] },
      _writeIntent: (entity, moveX, moveZ, boost, aim) => Object.assign(sent, { boost, aim }),
    });
    owner._drive({ kind: 'hauler', threatId: 9, job: { phase: 'flee', route: [], routeIndex: 0, payload: {} } }, hull);
    assert.ok(Math.cos(sent.aim) > 0, `aims ${sent.aim.toFixed(2)} rad; the raider is at 3.14`);
    if (speed > 0) assert.ok(Math.abs(sent.aim) > 0.5 && !sent.boost, 'it swerves before it boosts');
  });
}

for (const [shipId, boosts] of [['ship_ironback', false], ['ship_kestrel', true]]) {
  test(`${shipId} shooed off a wreck leaves ${boosts ? 'on boost' : 'on its jets, not on a stored burst'}`, () => {
    const hull = makeShipEntitySpec(shipId, { team: 2, pos: { x: 0, z: 0 }, rot: 0 });
    Object.assign(hull, { id: 5, alive: true, rot: 0, vel: { x: 0, z: 0 } });
    const host = { state: { simTime: 1, entities: new Map([[5, hull]]) }, helpers: {} };
    assert.equal(requestTrafficReaction(host, hull, { moveX: 0, moveZ: 1, boost: true, aimAngle: 0 }, 8), true);
    assert.equal(hull.data.intent.boost, boosts);
    assert.equal(hull.data.intent.moveZ, 1, 'it still hurries off');
  });
}

// Above its cap a hull only coasts, so a thrown worker has to brake before it can go back to work.
// On the pilot's Rope it goes where he drags it, and a Rope he let go or another ship's line changes nothing.
const rope = (ownerId, state) => ({ r: { ownerId, targetId: 5, state } });
for (const [speed, brakes, byId, what] of [
  [300, true, {}, 'thrown off its leg brakes first'],
  [20, false, {}, 'at its working pace keeps driving'],
  [300, false, rope(1, 'active'), "dragged on the pilot's Rope does not brake against him"],
  [300, true, rope(1, 'broken'), 'brakes once the pilot lets go'],
  [300, true, rope(2, 'active'), "on somebody else's line still brakes"],
]) {
  test(`a working barge ${what}`, () => {
    const hull = makeShipEntitySpec('ship_ironback', { team: 2, pos: { x: 100, z: 0 }, rot: 0 });
    Object.assign(hull, { id: 5, alive: true, rot: 0, vel: { x: 0, z: speed } });
    let sent = null;
    const owner = Object.assign(Object.create(npcJobsRuntime), {
      state: { simTime: 1, tick: 60, playerId: 1, combat: { attachments: { byId } }, entities: new Map([[5, hull]]), world: { currentSectorId: 'sector_helios_prime' } }, registry: { get: () => null }, helpers: {},
      _writeIntent: (entity, moveX, moveZ, boost, aim, brake = false) => { sent = { moveZ, brake }; },
    });
    owner._drive({ kind: 'miner', job: { id: 'j', kind: 'miner', phase: 'transit', speed: 20, routeIndex: 0, legElapsedS: 1, payload: {},
      route: [{ id: 'pad', pos: { x: 0, z: 0 } }, { id: 'face', pos: { x: 900, z: 0 } }] } }, hull);
    assert.equal(sent.brake, brakes);
  });
}
