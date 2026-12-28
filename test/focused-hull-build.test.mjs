import test from 'node:test';
import assert from 'node:assert/strict';
import { promoteFocusedHullBuild, render } from '../src/render/renderer.js';
import { makeHoldExemptScanContext } from '../src/render/runtime/residencyAdmissionQueries.js';
import { PRESENTATION_TIER } from '../src/world/activityClassification.js';

function fixture() {
  const ship = (id, generation = id) => ({
    id, type: 'ship', alive: true, occupantGeneration: generation, radius: 10,
    pos: { x: 10, y: 0, z: 0 }, activity: { presentationTier: PRESENTATION_TIER.R0_GLASS },
    data: { defId: 'ship_wasp', enemyTypeId: 'wasp_swarmer' },
  });
  const pilotHull = { ...ship(1), isPlayer: true };
  const player = { targetId: 346, aimLead: { targetId: 346, targetGeneration: 346 },
    tether: { active: true, targetId: 341, targetGeneration: 442 } };
  const focus = ship(341, 442);
  const entities = new Map([pilotHull, ship(330), ship(346), focus, ship(347)].map(e => [e.id, e]));
  const queue = [300, 330, 346, 341, 347];
  const owner = {
    state: { mode: 'flight', playerId: 1, player, entities }, _meshes: new Map(),
    _meshBuildQueue: queue, _meshBuildQueueHead: 1, _meshBuildQueuedIds: new Set(queue.slice(1)),
  };
  return { owner, player, focus };
}

function promote(owner) {
  const active = [...owner._meshBuildQueuedIds];
  promoteFocusedHullBuild(owner, makeHoldExemptScanContext(owner.state));
  assert.equal(owner._meshBuildQueueHead, 1);
  assert.deepEqual([...owner._meshBuildQueuedIds], active);
  return owner._meshBuildQueue;
}

test('a newly tethered second-wave Wasp leads other visible ships without disturbing the queue', () => {
  const { owner } = fixture();
  assert.deepEqual(promote(owner), [300, 341, 330, 346, 347]);
  assert.deepEqual(promote(owner), [300, 341, 330, 346, 347]);
});

test('an inactive tether yields priority to the current target', () => {
  const { owner, player } = fixture();
  player.tether.active = false;
  assert.deepEqual(promote(owner), [300, 346, 330, 341, 347]);
});

test('a selected ship outside the camera cannot claim a visible build slot from focus alone', () => {
  const { owner, player, focus } = fixture();
  player.tether = null;
  player.targetId = focus.id;
  player.aimLead = { targetId: focus.id, targetGeneration: focus.occupantGeneration };
  focus.pos.x = 1e6;
  focus.activity.presentationTier = PRESENTATION_TIER.R3_UNLOADED;
  assert.deepEqual(promote(owner), [300, 330, 346, 341, 347]);
});

test('a stale aim lead cannot promote a new occupant of the same id', () => {
  const { owner, player } = fixture();
  player.tether = null;
  player.targetId = 341;
  player.aimLead = { targetId: 341, targetGeneration: 341 };
  assert.deepEqual(promote(owner), [300, 330, 346, 341, 347]);
});

test('focus cannot resurrect stale work or promote a distant or mounted hull', () => {
  for (const change of [
    ({ player }) => { player.tether.targetGeneration = 341; },
    ({ owner }) => owner._meshBuildQueuedIds.delete(341),
    ({ owner }) => owner.state.entities.delete(341),
    ({ focus }) => { focus.alive = false; },
    ({ owner, focus }) => owner._meshes.set(341, { userData: { presentationOccupantGeneration: focus.occupantGeneration } }),
    ({ focus }) => { focus.pos.x = 1e6; focus.activity.presentationTier = PRESENTATION_TIER.R3_UNLOADED; },
    ({ focus }) => { focus.type = 'asteroid'; },
    ({ owner }) => { owner._meshBuildQueue.splice(3, 1); owner._meshBuildQueue[0] = 341; },
  ]) {
    const row = fixture();
    row.player.targetId = null;
    change(row);
    const before = row.owner._meshBuildQueue.slice();
    assert.deepEqual(promote(row.owner), before, String(change));
  }
});

test('opening hold serves current visible packet hulls even after a previous life consumed their numbers', () => {
  const { owner, focus } = fixture();
  const pack = new Map([[focus.id, focus], [347, owner.state.entities.get(347)]]);
  owner.state.run = { kind: 'survival', phase: 'active' };
  owner.state.render = { combatActors: { active: true, entities: pack,
    owns: (id, generation) => pack.get(id)?.occupantGeneration === generation } };
  owner.state.entities.set(focus.id, { ...focus, alive: false, occupantGeneration: 1 });
  owner._holdExemptPersistentSkips = new Set([330, focus.id]);
  owner._holdExemptRepartition = true;
  owner._activityFrame = { renderGlassIds: new Set([330, 346, 341, 347]) };
  owner._drainMeshBuildQueue = (budget) => {
    assert.ok(budget > 0 && budget <= 3);
    return 0;
  };
  for (const _ of render._drainProtectedFirstFlightBuildsSteps.call(owner)) {}
  assert.equal(owner._holdExemptRemaining, 3);
  assert.deepEqual(owner._meshBuildQueue, [300, 341, 347, 346, 330]);
});

test('protected priority stays within the eligible prefix, including after a target swap', () => {
  const { owner } = fixture();
  const scan = makeHoldExemptScanContext(owner.state);
  assert.equal(promoteFocusedHullBuild(owner, scan, 3), false);
  assert.equal(promoteFocusedHullBuild(owner, scan, 4), true);
  assert.deepEqual(owner._meshBuildQueue, [300, 341, 330, 346, 347]);
});
