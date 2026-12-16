import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createPresentationJournal } from '../src/core/presentationJournal.js';
import { ColumnVec3, TransformTable } from '../src/core/transformTable.js';
import { createGameState } from '../src/core/gameState.js';

test('lifetimeSweep does not recycle or drop the current player wreck', () => {
  const sim = createSimulation({ seed: 3, systems: [] });
  const player = sim.spawn({ type: 'ship', pos: { x: 8, z: -4 } });
  sim.state.playerId = player.id;
  const playerId = player.id;

  const npc = sim.spawn({ type: 'ship', pos: { x: 40, z: 0 } });
  const npcId = npc.id;

  player.alive = false;
  npc.alive = false;
  sim.step(SIM_DT);

  assert.equal(sim.state.entities.get(playerId), player, 'defeated player must remain addressable');
  assert.equal(player.alive, false);
  assert.ok(!sim.state.freeIds.includes(playerId), 'player id must not return to the allocator');
  assert.equal(sim.helpers.player(), player);

  assert.equal(sim.state.entities.get(npcId), undefined, 'ordinary dead ships still despawn');
  assert.ok(sim.state.freeIds.includes(npcId));

  const extra = sim.spawn({ type: 'projectile', pos: { x: 1, z: 1 } });
  assert.notEqual(extra.id, playerId, 'a later spawn must not steal the player id');
  assert.equal(sim.state.entities.get(playerId), player);
});

test('lifetimeSweep does not expire the current player via TTL', () => {
  const sim = createSimulation({ seed: 11, systems: [] });
  const player = sim.spawn({ type: 'ship', ttl: 0 });
  sim.state.playerId = player.id;

  sim.step(SIM_DT);

  assert.equal(player.alive, true, 'player hull is not a timed entity');
  assert.equal(sim.state.entities.get(player.id), player);
});

// The sweep is the publisher: which lives does it hand the presentation journal as moved?
function publishingSim(update) {
  const published = [];
  const journal = createPresentationJournal(256);
  const record = journal.recordTransformIfChanged;
  const spy = { ...journal, recordTransformIfChanged(tick, entity) {
    const sequence = record(tick, entity);
    if (sequence) published.push(entity.id);
    return sequence;
  } };
  const sim = createSimulation({ seed: 7, systems: [{ name: 'writer', update }], presentationJournal: spy });
  return { sim, published };
}

test('a write to a resting body is published in the step that made it, however it is written', () => {
  let write = null;
  const { sim, published } = publishingSim(() => { write?.(); write = null; });
  const bodies = [0, 1, 2, 3].map((i) => sim.spawn({ type: 'ship', pos: { x: 100 * i, z: 0 } }));
  const [component, method, replaced, still] = bodies;
  for (let i = 0; i < 3; i++) sim.step(SIM_DT);
  published.length = 0;
  write = () => {
    component.pos.x += 2;
    method.pos.addScaledVector({ x: 0, y: 0, z: 1 }, 3);
    replaced.pos = { x: 205, y: 0, z: 0 };
  };
  sim.step(SIM_DT);
  for (const body of [component, method, replaced]) assert.ok(published.includes(body.id), `body ${body.id}`);
  assert.equal(published.includes(still.id), false);
  sim.dispose();
});

test('direct deaths use the current swap-pop positions without polling the bound population', t => {
  const sim = createSimulation({ seed: 13, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const core = sim.registry.get('core');
  const front = sim.spawn({ type: 'station' });
  const still = sim.spawn({ type: 'station' });
  const aft = sim.spawn({ type: 'ship', factionId: 'pirates' });
  const last = sim.spawn({ type: 'station', id: 5000 });
  const life = Object.getOwnPropertyDescriptor(still, 'alive');
  let reads = 0;
  Object.defineProperty(still, 'alive', { ...life, get() { reads++; return life.get.call(this); } });
  core.lifetimeSweep(SIM_DT, state);
  assert.equal(reads, 0, 'quiet sweep does not read unrelated station lives');
  last.alive = false;
  aft.alive = false;
  aft.alive = false;
  assert.equal(state.transforms.deaths.size, 2, 'writes coalesce before the sweep');
  sim.helpers.removeEntity(front.id, { immediate: true });
  const replacement = sim.spawn({ type: 'ship' });
  assert.equal(replacement.id, front.id);
  front.alive = true;
  front.alive = false;
  const events = [];
  sim.bus.on('entity:destroyed', ({ entity }) => {
    events.push(entity.id);
    if (entity === aft) replacement.alive = false;
  });
  core.lifetimeSweep(SIM_DT, state);
  assert.deepEqual(events, [front.id, aft.id, last.id]);
  assert.equal(state.entities.get(replacement.id), replacement, 'the flush wrote after the boundary');
  assert.equal(reads, 0, 'a populated death list does not scan unrelated lives either');
  core.lifetimeSweep(SIM_DT, state);
  assert.deepEqual(events, [front.id, aft.id, last.id, replacement.id]);
  assert.deepEqual(state.entityList, [still]);
  assert.equal(state.transforms.deaths.size, 0);
});

test('bound expiry, table overflow and plain gunfire retire together while a revived hull stays', t => {
  const state = createGameState(7, new TransformTable({ capacity: 2 }));
  const sim = createSimulation({ state, systems: [] });
  t.after(() => sim.dispose());
  const hull = sim.spawn({ type: 'ship' });
  const timed = sim.spawn({ type: 'pickup', ttl: SIM_DT });
  const plain = sim.spawn({ type: 'station' });
  const bolt = sim.helpers.spawnGunBolt({ pos: {}, vel: {}, ttl: 1, radius: 1, data: { kind: 'bullet' } });
  const events = [];
  sim.bus.on('entity:destroyed', ({ id }) => events.push(id));
  hull.alive = false;
  hull.alive = true;
  for (const e of [plain, bolt]) {
    assert.equal(Object.getOwnPropertyDescriptor(e, 'alive').value, true);
    e.alive = false;
  }
  sim.step(SIM_DT);
  assert.deepEqual(events, [bolt.id, plain.id, timed.id]);
  assert.deepEqual(state.entityList, [hull]);
  assert.equal(state.entityIndex.unbound.size, 0);
  hull.alive = false;
  sim.step(SIM_DT);
  assert.equal(state.entities.size, 0);
});

test('merged deaths and unbound entries remove each body once in descending order, keeping survivors', t => {
  const state = createGameState(7, new TransformTable({ capacity: 3 }));
  const sim = createSimulation({ state, systems: [] });
  t.after(() => sim.dispose());
  const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 } });
  state.playerId = player.id;
  const revived = sim.spawn({ type: 'ship', pos: { x: 10, z: 0 } });
  const doomed = sim.spawn({ type: 'station', pos: { x: 20, z: 0 } });
  const burst = sim.spawn({ type: 'station', pos: { x: 30, z: 0 } });
  const tail = sim.spawn({ type: 'station', pos: { x: 40, z: 0 } });
  assert.deepEqual(
    [state.entityIndex.unbound.has(doomed), state.entityIndex.unbound.has(burst), state.entityIndex.unbound.has(tail)],
    [false, true, true],
    'overflow and foreign bodies without bound life sit in the dense unbound set',
  );

  revived.alive = false;
  revived.alive = true;
  doomed.alive = false;
  burst.alive = false;
  state.entityIndex.unbound.add(doomed); // stale foreign lane entry proves the merge is compacted uniquely
  const destroyed = [];
  sim.bus.on('entity:destroyed', ({ entity }) => destroyed.push(entity));
  sim.step(SIM_DT);
  assert.deepEqual(destroyed, [burst, doomed], 'expiries retire highest index first, each body once');
  assert.deepEqual(state.entityList, [player, revived, tail], 'the survivor after both swap-pops stays');
  assert.equal(revived.alive, true, 'revived bound hull stays');
  assert.equal(tail.alive, true, 'unbound survivor stays');
  assert.equal(state.entities.get(player.id), player);
  assert.equal(state.transforms.deaths.size, 0);
  assert.equal(state.entityIndex.unbound.has(burst), false);
  assert.equal(state.entityIndex.unbound.has(tail), true);
});

test('changing pilots retires the previous dead hull and keeps the current player', t => {
  const sim = createSimulation({ seed: 5, systems: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const first = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 } });
  state.playerId = first.id;
  first.alive = false;
  const second = sim.spawn({ type: 'ship', pos: { x: 12, z: 0 } });
  state.playerId = second.id;
  sim.step(SIM_DT);
  assert.equal(state.entities.get(first.id), undefined, 'the replaced dead pilot is released');
  assert.ok(state.freeIds.includes(first.id));
  assert.equal(state.entities.get(second.id), second, 'the current player stays addressable');
  assert.equal(sim.helpers.player(), second);
});

test('a deferred spawn is clocked in the sweep that drains it and carries its release reason', t => {
  const sim = createSimulation({ seed: 17, systems: [] });
  t.after(() => sim.dispose());
  const events = [];
  sim.bus.on('entity:destroyed', ({ entity, reason }) => events.push({ entity, reason }));
  let spawned = null;
  assert.equal(sim.helpers.pendingEntitySpawnJobs(), 0);
  sim.helpers.deferEntitySpawnJob(() => {
    spawned = sim.helpers.spawnEntity({
      type: 'pickup', ttl: Infinity, pos: { x: 5, z: 2 },
      data: {
        despawnAt: sim.state.simTime,
        despawnAtReason: { at: sim.state.simTime, reason: 'deferred_field_expired' },
      },
    });
  }, 1);
  assert.equal(sim.helpers.pendingEntitySpawnJobs(), 1);
  sim.step(SIM_DT);
  assert.ok(spawned, 'the drain materialized the body');
  assert.equal(sim.helpers.pendingEntitySpawnJobs(), 0);
  assert.equal(sim.state.entities.has(spawned.id), false);
  assert.deepEqual(events.map(event => [event.entity.id, event.reason]), [[spawned.id, 'deferred_field_expired']]);
  assert.deepEqual(sim.state.entityList, []);
});

test('Core retires the whole row of a body that replaced its vectors', () => {
  const { sim } = publishingSim(() => {});
  const wreck = sim.spawn({ type: 'wreck', pos: { x: 3, z: 4 }, vel: { x: 1, z: 0 } });
  const transforms = sim.state.transforms;
  const slot = ColumnVec3.slotOf(wreck.pos), held = [wreck.pos, wreck.prevPos, wreck.vel];
  wreck.pos = { x: 30, y: 0, z: 40 }; wreck.prevPos = { x: 30, y: 0, z: 40 }; wreck.vel = { x: 0, y: 0, z: 0 };
  const before = transforms.count;
  sim.helpers.removeEntity(wreck.id, { immediate: true });
  assert.equal(transforms.count, before - 1);
  const next = sim.spawn({ type: 'ship', pos: { x: -10, z: -20 } });
  assert.equal(ColumnVec3.slotOf(next.pos), slot, 'the row is reused');
  for (const vector of held) vector.set(500, 0, 500);
  assert.deepEqual([next.pos.x, next.pos.z, next.prevPos.x, next.vel.x], [-10, -20, -10, 0]);
  sim.dispose();
});
