import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { buildStepSpatialQuery, hasStepSpatialQuery } from '../src/core/spatialQuery.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { createStatusService, isFlammableBody } from '../src/combat/statuses.js';

function body(id, x, options = {}) {
  return { id, type: 'ship', alive: true, team: 1, radius: 10, mass: 20, collides: true,
    pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, hull: 1000, hullMax: 1000,
    data: {}, ...options };
}

function fixture(entities, { published = false } = {}) {
  const state = { tick: 0, simTime: 0, combat: {}, entities: new Map(entities.map(e => [e.id, e])),
    entityList: [...entities], meta: { seed: 4242 } };
  const catalog = createCombatCatalog();
  ensureCombatState(state);
  for (const entity of entities) ensureCombatant(state, entity, catalog);
  const bus = createBus();
  const service = createStatusService({ state, catalog, bus });
  const runtime = id => state.combat.entities[id];
  const step = (tick, order = entities) => {
    state.tick = tick;
    state.simTime = tick / 60;
    // Publication is tick-keyed: indexed arms re-prime on the beat they advance
    // (the roster was installed by fixture creation). Cold fixtures stay unpublished.
    if (published) {
      buildStepSpatialQuery(state);
      assert.equal(hasStepSpatialQuery(state), true, 'step grid published on this tick');
    }
    for (const entity of order) service.advance(entity, runtime(entity.id), () => ({ ok: true }));
  };
  const ignite = (id, durationTicks = 600) => {
    const entity = state.entities.get(id);
    assert.equal(service.schedule(entity, runtime(id), {
      id: 'status_burning', stacks: 1, durationTicks, applyTick: state.tick,
    }, { attackerId: 999 }).ok, true);
    service.advance(entity, runtime(id), () => ({ ok: true }));
  };
  const spreads = () => state.combat.trace.events.filter(e => e.kind === 'status.spread');
  return { state, catalog, service, bus, runtime, step, ignite, spreads };
}

test('D2: spread includes a 30 WU hull-edge gap and excludes 31 WU, only on the six-tick beat', () => {
  const source = body(1, 0), at30 = body(2, 50), at31 = body(3, 51);
  const h = fixture([source, at30, at31]);
  h.ignite(source.id);
  h.step(5);
  assert.equal(h.runtime(2).pendingStatuses.length, 0);
  h.step(6);
  assert.deepEqual(h.spreads().map(e => e.targetId), [2]);
  assert.equal(h.runtime(2).pendingStatuses[0].stacks, 1);
  assert.equal(h.runtime(3).pendingStatuses.length, 0);
  h.step(7);
  assert.equal(h.runtime(2).statuses.status_burning.stacks, 1);
  assert.equal(h.runtime(2).statuses.status_burning.attackerId, 999);
});

test('D2: the same source may re-ignite a recipient at 60 ticks, never earlier', () => {
  const source = body(1, 0), target = body(2, 50);
  const h = fixture([source, target]);
  h.ignite(source.id);
  for (let tick = 1; tick <= 65; tick++) h.step(tick);
  assert.deepEqual(h.spreads().filter(e => e.sourceId === 1).map(e => e.tick), [6]);
  h.step(66);
  assert.deepEqual(h.spreads().filter(e => e.sourceId === 1).map(e => e.tick), [6, 66]);
  h.step(67);
  assert.equal(h.runtime(2).statuses.status_burning.stacks, 2);
});

test('D2: sorted source/recipient ids make insertion and advance order irrelevant', () => {
  function run(reverse) {
    const entities = [body(90, 0), body(8, 50), body(3, 50), body(11, 50), body(20, 0)];
    if (reverse) entities.reverse();
    const h = fixture(entities);
    h.ignite(90);
    h.ignite(20);
    h.step(6, reverse ? [...entities].reverse() : entities);
    return h.spreads().map(({ sourceId, targetId, tick }) => ({ sourceId, targetId, tick }));
  }
  const expected = run(false);
  assert.deepEqual(run(true), expected);
  assert.deepEqual(expected.slice(0, 4).map(e => [e.sourceId, e.targetId]),
    [[20, 3], [20, 8], [20, 11], [20, 90]]);
});

test('D2: flammable hulls/cargo accept proximity fire; an unlit asteroid does not', () => {
  const h = fixture([body(1, 0), body(2, 50, { type: 'asteroid' })]);
  for (const type of ['ship', 'drone', 'wreck', 'crate']) {
    assert.equal(isFlammableBody(h.state, body(40, 0, { type })), true, type);
  }
  assert.equal(isFlammableBody(h.state, body(41, 0, { type: 'payload', data: { payloadType: 'jettisoned_cargo' } })), true);
  assert.equal(isFlammableBody(h.state, body(42, 0, { type: 'pickup', data: { kind: 'cargo' } })), true);
  assert.equal(isFlammableBody(h.state, body(43, 0, { type: 'prop', tags: ['flammable'] })), true);
  assert.equal(isFlammableBody(h.state, body(44, 0, { type: 'asteroid', tags: ['flammable'] })), false);
  h.ignite(1);
  h.step(6);
  assert.equal(h.runtime(2).pendingStatuses.length, 0);
  h.ignite(2);
  assert.equal(isFlammableBody(h.state, h.state.entities.get(2)), true);
  h.step(12);
  assert.ok(h.spreads().some(e => e.sourceId === 1 && e.targetId === 2));
});

test('D2: the shared rolling second admits at most six spreads and stacks never exceed three', () => {
  const h = fixture([body(1, 0), ...Array.from({ length: 20 }, (_, i) => body(i + 2, 40))]);
  h.ignite(1);
  for (let tick = 1; tick <= 240; tick++) {
    h.step(tick);
    for (const runtime of Object.values(h.state.combat.entities)) {
      assert.ok((runtime.statuses.status_burning?.stacks || 0) <= 3);
    }
  }
  const spreads = h.spreads();
  assert.equal(spreads.filter(e => e.tick === 6).length, 6);
  for (const event of spreads) {
    assert.ok(spreads.filter(e => e.tick > event.tick - 60 && e.tick <= event.tick).length <= 6);
  }
});

test('D2: the step grid includes large hull edges and loose cargo lanes', () => {
  const source = body(1, 0), wide = body(2, 140, { radius: 100 });
  const crate = body(3, 50, { type: 'payload', collides: false, data: { payloadType: 'jettisoned_cargo' } });
  const h = fixture([source, wide, crate], { published: true });
  h.state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true, payloads: [crate], pickups: [], wrecks: [] };
  h.ignite(1);
  h.step(6);
  assert.deepEqual(h.spreads().map(e => e.targetId), [2, 3]);
});

test('D2: expired sources and immune recipients produce no ignition or budget charge', () => {
  const h = fixture([body(1, 0), ...Array.from({ length: 8 }, (_, i) => body(i + 2, 40))]);
  h.runtime(2).immunityTags = ['thermal_immune'];
  h.runtime(3).immunityTags = ['thermal_immune'];
  h.ignite(1, 12);
  h.step(6);
  assert.deepEqual(h.spreads().map(e => e.targetId), [4, 5, 6, 7, 8, 9]);
  h.step(12);
  assert.equal(h.spreads().filter(e => e.sourceId === 1).length, 6);
});

test('D2: hull-edge checks use authored collider radii, including burning rocks beyond hash cells', () => {
  const source = body(1, 0, { type: 'asteroid', physicsBody: { radius: 16 } });
  const at30 = body(2, 56), at31 = body(3, 57);
  const h = fixture([source, at30, at31]);
  h.ignite(1);
  h.step(6);
  assert.deepEqual(h.spreads().filter(e => e.sourceId === 1).map(e => e.targetId), [2]);

  const ship = body(10, 0);
  const rock = body(11, 148.5, { type: 'asteroid', radius: 70, physicsBody: { radius: 108.5 } });
  const indexed = fixture([ship, rock], { published: true });
  indexed.ignite(10);
  indexed.ignite(11);
  indexed.step(6);
  assert.ok(indexed.spreads().some(e => e.sourceId === 10 && e.targetId === 11));
});

test('D2: recycled recipient ids do not inherit another occupant’s cooldown', () => {
  const source = body(1, 0), target = body(2, 50, { occupantGeneration: 1 });
  const h = fixture([source, target]);
  h.ignite(1);
  h.step(6);
  const replacement = body(2, 50, { occupantGeneration: 2 });
  h.state.entities.set(2, replacement);
  h.state.entityList[1] = replacement;
  ensureCombatant(h.state, replacement, h.catalog);
  h.step(12, [source, replacement]);
  assert.deepEqual(h.spreads().filter(e => e.sourceId === 1).map(e => e.tick), [6, 12]);
});

test('D2: stale burned runtimes cannot ignite from recycled ids or make a fresh asteroid flammable', () => {
  const observer = body(1, 10000), oldSource = body(2, 0, { occupantGeneration: 7 });
  const neighbor = body(3, 50);
  const h = fixture([observer, oldSource, neighbor]);
  h.ignite(2);
  oldSource.alive = false;
  const replacement = body(2, 0, { type: 'projectile', occupantGeneration: 8 });
  h.state.entities.set(2, replacement); h.state.entityList[1] = replacement;
  // The global batch runs before this recycled body's combat row could be rebuilt.
  h.step(6, [observer, neighbor]);
  assert.deepEqual(h.spreads(), []);
  assert.equal(h.runtime(3).pendingStatuses.length, 0);

  const source = body(10, 0), oldRock = body(11, 50, { type: 'asteroid', occupantGeneration: 9 });
  const rocks = fixture([source, oldRock]);
  rocks.ignite(10); rocks.ignite(11);
  oldRock.alive = false;
  const coldRock = body(11, 50, { type: 'asteroid', occupantGeneration: 10 });
  rocks.state.entities.set(11, coldRock); rocks.state.entityList[1] = coldRock;
  assert.equal(isFlammableBody(rocks.state, coldRock), false);
  rocks.step(6, [source]);
  assert.deepEqual(rocks.spreads(), []);
});

test('D2: burning environmental bodies advance through the existing combat roster', () => {
  const rock = body(7, 0, { type: 'asteroid' });
  const state = { tick: 0, simTime: 0, combat: {}, entities: new Map([[rock.id, rock]]),
    entityList: [rock], meta: { seed: 4242 } };
  const bus = createBus();
  const kernel = createCombatKernel({ state, bus, helpers: {} });
  const runtime = ensureCombatant(state, rock, kernel.catalog);
  assert.equal(kernel.statuses.schedule(rock, runtime, {
    id: 'status_burning', stacks: 1, applyTick: 0,
  }, { attackerId: 999 }).ok, true);
  assert.deepEqual(state.combat.markedEnvironment, [7]);
  kernel.prePhysics(1 / 60);
  assert.equal(runtime.statuses.status_burning.stacks, 1);
  state.tick = 120; state.simTime = 2;
  kernel.prePhysics(1 / 60);
  assert.equal(runtime.statuses.status_burning, undefined);
  kernel.dispose();
});
