// TK fire/freeze (fh2-feel-verbs-tk-fire-freeze): a Flame-held box lights what it catches at
// entry; Strong Mind rank 3 holds boxed bodies cold and leaves thrown bodies cryo-locked.
// Driven through the real telekinesis system and the real combat kernel status service, the
// way the Cold Grip tests in telekinesis-system.test.mjs drive them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { SWARM_RANK_FLAME_ID, SWARM_RANK_MIND_ID } from '../src/data/swarmRanks.js';
import {
  telekinesis, telekinesisLevel,
} from '../src/systems/telekinesis.js';
import {
  telekinesisHasColdGrip, telekinesisReleasesFrozen, telekinesisFlameBurnTicks,
  telekinesisFlameBurnTicksForRank, telekinesisFlameRank, telekinesisStrongMindRank,
} from '../src/data/telekinesis.js';
import { CRYO_LOCK_STATUS_ID, CRYO_LOCK_DURATION_TICKS } from '../src/combat/cryoLock.js';
import { createCombatKernel } from '../src/combat/kernel.js';

const DT = 1 / 60;
const BURNING = 'status_burning';
function ship(id, x, z, mass = 16, radius = 12) {
  return { id, occupantGeneration: id, type: 'ship', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius, mass, hull: 100, team: 1, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass, radius, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } };
}
function boot(nodes = []) {
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10); player.team = 0;
  const all = [player, ship(2, 100, 100), ship(4, 600, 600)];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.run = { ruleset: SWARM_RULESET, pilot: { nodes, points: {}, level: 5 } };
  state.entities = new Map(all.map((e) => [e.id, e])); state.entityList = all;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(all); primeCoreRows(state);
  state.input = { telekinesisEdges: [] };
  const bus = createBus();
  const effects = createTimeEffects(state);
  const system = Object.create(telekinesis);
  system.init({ state, bus, helpers: {}, registry: null, timeEffects: effects });
  const kernel = createCombatKernel({ state, bus, helpers: {} });
  const scheduled = [];
  const real = kernel.statuses.schedule.bind(kernel.statuses);
  kernel.statuses.schedule = (victim, rt, spec, ctx) => {
    scheduled.push({ id: victim.id, status: spec.id, stacks: spec.stacks, durationTicks: spec.durationTicks, attackerId: ctx && ctx.attackerId, sustainedBurn: !!(ctx && ctx.sustainedBurn) });
    return real(victim, rt, spec, ctx);
  };
  system.registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
  const step = (...edges) => {
    state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT;
    system.update(DT, state); kernel.prePhysics(DT);
  };
  const statusOf = (entityId, statusId) => state.combat?.entities?.[String(entityId)]?.statuses?.[statusId];
  return { state, system, kernel, scheduled, step, statusOf };
}
const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const repeat = (id, n) => Array.from({ length: n }, () => id);

function boxCast(h) {
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150)); // box catches ship 2 at (100,100)
}
function throwCast(h) {
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
}

test('rank to duration: Flame burns a boxed body for 3 to 11 seconds across five ranks, no Flame no burn', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(telekinesisFlameBurnTicksForRank), [0, 180, 300, 420, 540, 660, 660]);
  for (const [rank, ticks] of [[0, 0], [1, 180], [2, 300], [3, 420], [4, 540], [5, 660]]) {
    const h = boot(repeat(SWARM_RANK_FLAME_ID, rank));
    assert.equal(telekinesisFlameBurnTicks(h.state), ticks, `rank ${rank} pure read`);
    boxCast(h);
    const burns = h.scheduled.filter((s) => s.id === 2 && s.status === BURNING);
    if (rank === 0) {
      assert.equal(burns.length, 0, 'without Flame a boxed body does not burn');
    } else {
      assert.equal(burns.length, 1, `rank ${rank}: one burn scheduled at box entry`);
      assert.equal(burns[0].durationTicks, ticks, `rank ${rank}: ${ticks} ticks`);
      assert.equal(burns[0].stacks, 1, 'same single stack as a Flame gun hit');
      assert.equal(burns[0].attackerId, h.state.playerId, 'credited to the pilot');
      h.step(); h.step();
      const active = h.statusOf(2, BURNING);
      assert.ok(active, `rank ${rank}: the burn is live on the boxed body`);
      assert.equal(active.expiresTick - active.appliedTick, ticks, `rank ${rank}: live duration`);
    }
  }
});

test('a second box over a burning body refreshes it while boxed: one live stack, extended expiry', () => {
  const h = boot([SWARM_RANK_FLAME_ID]);
  boxCast(h);
  h.step(R(true, 80, 80)); // the first burn lands live on this tick
  const first = h.statusOf(2, BURNING);
  assert.ok(first, 'burning after the first box');
  assert.equal(first.stacks, 1, 'one stack after the first box');
  const firstExpiry = first.expiresTick;
  h.step(R(false, 150, 150)); // second box closes over the same body
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150)); // and a third, sequential
  const burns = h.scheduled.filter((s) => s.id === 2 && s.status === BURNING);
  assert.equal(burns.length, 3, 'each box entry re-lights the held body');
  assert.ok(burns.every((b) => b.durationTicks === 180 && b.stacks === 1 && b.sustainedBurn),
    'every refresh goes through the sustained-burn owner path, never a plain stack');
  const refreshed = h.statusOf(2, BURNING);
  assert.ok(refreshed, 'still burning after the refreshes');
  assert.equal(refreshed.stacks, 1, 'live stacks stay 1: refreshed, never stacked toward 3x DoT');
  assert.ok(refreshed.expiresTick > firstExpiry,
    `expiry extended by the later boxes (${firstExpiry} -> ${refreshed.expiresTick})`);
  const pendingBurns = h.state.combat.entities['2'].pendingStatuses.filter((p) => p.id === BURNING);
  assert.equal(pendingBurns.length, 0, 'no queued second burn waiting to stack on top');
  h.step(); h.step();
  assert.equal(h.statusOf(2, BURNING).stacks, 1, 'still one stack after the refresh ticks advance');
});

test('cold grip at Strong Mind rank 3 only (plus the Adventure node as before)', () => {
  const gripFor = (nodes) => {
    const h = boot(nodes);
    return telekinesisHasColdGrip(h.state);
  };
  assert.equal(gripFor([]), false);
  assert.equal(gripFor(repeat(SWARM_RANK_MIND_ID, 1)), false);
  assert.equal(gripFor(repeat(SWARM_RANK_MIND_ID, 2)), false);
  assert.equal(gripFor(repeat(SWARM_RANK_MIND_ID, 3)), true, 'Strong Mind 3 turns Cold Grip on');
  assert.equal(gripFor(['conjurer_cold_grip']), true, 'the node still works on its own');
  // Through the live cast: rank 2 does not hold the boxed body, rank 3 does.
  for (const [rank, held] of [[2, false], [3, true]]) {
    const h = boot(repeat(SWARM_RANK_MIND_ID, rank));
    h.state.entities.get(2).vel = { x: 30, z: 0 };
    boxCast(h);
    const hold = h.scheduled.find((s) => s.id === 2 && s.status === 'status_tumbling');
    assert.equal(!!hold, held, `Strong Mind ${rank}: tumbling hold ${held ? 'scheduled' : 'absent'}`);
  }
});

test('cryo lock is applied at release only at Strong Mind 3, frozen for its flight', () => {
  for (const [nodes, frozen, label] of [
    [[], false, 'no ranks'],
    [repeat(SWARM_RANK_MIND_ID, 2), false, 'Strong Mind 2'],
    [['conjurer_cold_grip'], false, 'Cold Grip node alone'],
    [repeat(SWARM_RANK_MIND_ID, 3), true, 'Strong Mind 3'],
  ]) {
    const h = boot(nodes);
    boxCast(h);
    const beforeThrow = h.scheduled.filter((s) => s.status === CRYO_LOCK_STATUS_ID).length;
    throwCast(h);
    const locks = h.scheduled.filter((s) => s.id === 2 && s.status === CRYO_LOCK_STATUS_ID);
    assert.equal(beforeThrow, 0, `${label}: nothing frozen while merely boxed`);
    assert.equal(locks.length, frozen ? 1 : 0, `${label}: cryo at release ${frozen ? 'yes' : 'no'}`);
    if (frozen) {
      assert.equal(locks[0].durationTicks, CRYO_LOCK_DURATION_TICKS, 'the built 90-tick lock');
      assert.equal(locks[0].stacks, 1);
      assert.equal(locks[0].attackerId, h.state.playerId);
      h.step(); h.step();
      const active = h.statusOf(2, CRYO_LOCK_STATUS_ID);
      assert.ok(active, 'the thrown body is frozen');
      assert.equal(active.expiresTick - active.appliedTick, CRYO_LOCK_DURATION_TICKS);
    }
  }
});

test('fire and freeze cancel: at Strong Mind 3 the release freeze puts the box burn out', () => {
  const h = boot([...repeat(SWARM_RANK_FLAME_ID, 1), ...repeat(SWARM_RANK_MIND_ID, 3)]);
  boxCast(h);
  h.step(); h.step();
  assert.ok(h.statusOf(2, BURNING), 'burning while boxed');
  throwCast(h);
  h.step(); h.step();
  assert.ok(h.statusOf(2, CRYO_LOCK_STATUS_ID), 'frozen after the throw');
  assert.equal(h.statusOf(2, BURNING), undefined, 'the freeze put the burn out');
  for (let i = 0; i < 10; i++) h.step();
  assert.equal(h.statusOf(2, BURNING), undefined, 'the burn does not come back after the freeze');
});

test('without the ranks a cast schedules no element status at all', () => {
  const h = boot([]);
  h.state.entities.get(2).vel = { x: 30, z: 0 };
  boxCast(h);
  throwCast(h);
  assert.deepEqual(h.scheduled, [], 'plain cast: no burn, no cryo, no hold');
});

test('the same elemental cast twice leaves the same schedule (determinism)', () => {
  const go = () => {
    const h = boot([...repeat(SWARM_RANK_FLAME_ID, 2), ...repeat(SWARM_RANK_MIND_ID, 3)]);
    boxCast(h); h.step(); throwCast(h); h.step();
    return JSON.stringify(h.scheduled);
  };
  assert.equal(go(), go());
});

test('rank reads follow the record in force: run pilot first, then the player pilot', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  assert.equal(telekinesisStrongMindRank(h.state), 3);
  assert.equal(telekinesisReleasesFrozen(h.state), true);
  assert.equal(telekinesisLevel(h.state), 4, 'Strong Mind 3 is telekinesis level 4');
  h.state.run.pilot = { nodes: repeat(SWARM_RANK_FLAME_ID, 2), points: {}, level: 5 };
  assert.equal(telekinesisFlameRank(h.state), 2);
  assert.equal(telekinesisStrongMindRank(h.state), 0, 'the run record replaces, never merges');
});
