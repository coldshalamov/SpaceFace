// Dormant-arena gates read a maintained entity tag instead of walking entityList each tick.
process.env.SF_QUERY_VERIFY = '1';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { syncEntityTags, auditEntityQueries, registeredEntityTags, entityIndexFresh, queryTagged } from '../src/core/entityQuery.js';
import { runSession } from '../src/systems/runSession.js';
import { frontierHomesteads, FRONTIER_LIVE_TAG } from '../src/systems/faction_frontier.js';
import { fulfillmentRoutes, FULFILLMENT_TRAIN_TAG } from '../src/systems/faction_fulfillment.js';

const body = (sim, data = {}, x = 200, type = 'wreck') => sim.spawn({
  type, team: 0, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 24,
  hull: 100, hullMax: 100, collides: true, data,
});
function boot(system) {
  const bus = createBus();
  const sim = createSimulation({ seed: 1729, bus, systems: [runSession, system], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'dormancy_tag_test';
  state.playerId = body(sim, {}, 0, 'ship').id;
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 1729 });
  assert.equal(state.run.kind, 'survival');
  return { sim, state, sys: sim.registry.get(system.name) };
}
test('tags are registered once and stay inside the budget', () => {
  const tags = registeredEntityTags();
  assert.equal(tags.filter((t) => t === FRONTIER_LIVE_TAG).length, 1);
  assert.equal(tags.filter((t) => t === FULFILLMENT_TRAIN_TAG).length, 1);
  assert.ok(tags.length <= 30);
});

for (const variant of ['spawn-literal', 'write-after-spawn']) {
  test(`frontier update goes dormant, wakes on a marker (${variant}) and sleeps again when it dies`, () => {
    const { sim, state, sys } = boot(frontierHomesteads);
    sim.step();
    let ticked = 0;
    const real = sys._tickBarnAttempt;
    sys._tickBarnAttempt = function (...a) { ticked++; return real.apply(this, a); };
    sys.update(1 / 60, state);
    assert.equal(ticked, 0, 'dormant: no tick without a marker');
    let e;
    if (variant === 'spawn-literal') e = body(sim, { frontierRaider: true });
    else { e = body(sim, {}); sys.update(1 / 60, state); assert.equal(ticked, 0); e.data.homestead = true; syncEntityTags(state, e); }
    auditEntityQueries(state);
    sys.update(1 / 60, state);
    assert.equal(ticked, 1, 'marker wakes the system');
    e.alive = false;
    syncEntityTags(state, e);
    sys.update(1 / 60, state);
    assert.equal(ticked, 1, 'dead marker goes dormant again');
  });
}

test('frontier dormant gate is served by the fresh index and agrees with the stale-index walk', () => {
  const { sim, state, sys } = boot(frontierHomesteads);
  sim.step();
  assert.equal(entityIndexFresh(state), true);
  assert.deepEqual(queryTagged(state, FRONTIER_LIVE_TAG, []), []);
  body(sim, { homesteadFrame: true });
  assert.equal(queryTagged(state, FRONTIER_LIVE_TAG, []).length, 1);
  state.entityIndex._sourceLength = -1;
  assert.equal(entityIndexFresh(state), false);
  assert.equal(queryTagged(state, FRONTIER_LIVE_TAG, []).length, 1, 'stale fallback walk agrees');
});

test('fulfillment train lane lists live trains and drops dead ones', () => {
  const { sim, state } = boot(fulfillmentRoutes);
  sim.step();
  const train = body(sim, { fulfillmentTrain: true, routeId: 'x', legIndex: 0 }, 300, 'ship');
  auditEntityQueries(state);
  const sys = sim.registry.get(fulfillmentRoutes.name);
  sys.update(1 / 60, state);
  assert.ok(String(train.id) in state.fulfillment.trains, 'live train has a record');
  train.alive = false;
  syncEntityTags(state, train);
  auditEntityQueries(state);
  sys.update(1 / 60, state);
  assert.ok(!(String(train.id) in state.fulfillment.trains), 'dead train record dropped');
});
