import test from 'node:test';
import assert from 'node:assert/strict';
// traffic.js first: the role ops and their owner import each other.
import '../src/systems/traffic.js';
import { trafficRoleOps } from '../src/systems/trafficRoleOps.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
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
