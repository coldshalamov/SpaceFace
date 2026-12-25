import test from 'node:test';
import assert from 'node:assert/strict';
// traffic.js first: the role ops and their owner import each other.
import '../src/systems/traffic.js';
import { trafficRoleOps } from '../src/systems/trafficRoleOps.js';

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
