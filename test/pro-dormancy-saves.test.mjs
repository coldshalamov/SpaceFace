import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { save } from '../src/save/saveSystem.js';
import { updateSystemScope, isSystemScopeReady } from '../src/core/worldActivityManager.js';

// An explicit authority fixture, not a conversion of the field owner. Its real
// save-plan slot lets this test exercise world and owner restore ordering through
// the complete envelope rather than copying the new cursor bag by hand.
const fixtureOwner = {
  name: 'fieldDepletion',
  init({ state }) { this.state = state; state.workFixtureValue = 123; },
  serialize() { return { fixtureValue: this.state.workFixtureValue }; },
  deserialize(data) { this.state.workFixtureValue = data?.fixtureValue ?? 123; },
};

function boot(seed = 47) {
  const sim = createSimulation({ seed, systems: [world, fixtureOwner, save] });
  sim.state.mode = 'flight';
  sim.state.world.currentSectorId = 'sector_helios_prime';
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true,
    pos: { x: 120, z: -80 }, vel: { x: 0, z: 0 },
    hull: 140, hullMax: 140, radius: 6,
    data: { defId: 'ship_kestrel', fittings: [], weapons: [] } });
  sim.state.playerId = player.id;
  sim.registry.get('save')._suppressUnloadExitSave = true;
  return sim;
}

function at(sim, tick) { sim.state.tick = tick; sim.state.simTime = tick / 60; }
function rule(value) { return (Math.imul(value, 1664525) + 1013904223) >>> 0; }

function diskRoundTrip(sim) {
  const disk = JSON.parse(JSON.stringify(sim.registry.get('save').serialize('quick')));
  const next = boot(991);
  assert.equal(next.registry.get('save').loadEnvelope(disk, 'quick'), true);
  assert.deepEqual(next.state.world.systemActivity, disk.data.world.systemActivity);
  assert.equal(next.state.workFixtureValue, sim.state.workFixtureValue);
  sim.dispose();
  return next;
}

test('real save envelopes resume dormant and mid-replay cursors without changing the result', () => {
  const results = [];
  for (const saveTick of [null, 1800, 4200]) {
    let sim = boot();
    let expected = 123;
    let wakeTick;
    try {
      for (let tick = 1; tick <= 7200; tick++) {
        at(sim, tick);
        expected = rule(expected);
        const options = { sectorId: 'sector_charon_orbit', medianWork: 20,
          wake: tick > 3600,
          replayOne() { sim.state.workFixtureValue = rule(sim.state.workFixtureValue); return { done: true }; },
          applyCurrent() { sim.state.workFixtureValue = rule(sim.state.workFixtureValue); } };
        const result = updateSystemScope(sim.state, 'fieldDepletion', options);
        assert.ok(result.work <= 2);
        if (tick === saveTick) {
          sim = diskRoundTrip(sim);
          if (tick > 3600) {
            assert.equal(updateSystemScope(sim.state, 'fieldDepletion', options).work, 0,
              'restoring inside a tick cannot replenish its spent replay budget');
          }
        }
        if (tick <= 3600) assert.equal(isSystemScopeReady(sim.state, 'fieldDepletion', options), false);
        if (result.ready) {
          wakeTick = tick;
          assert.equal(sim.state.workFixtureValue, expected);
          break;
        }
      }
      assert.equal(wakeTick, 7199);
      results.push({ value: sim.state.workFixtureValue, wakeTick,
        activity: structuredClone(sim.state.world.systemActivity) });
    } finally { sim.dispose(); }
  }
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], results[0]);
});

test('old envelopes omit the optional bag and invalid dormant history is rejected before restore', () => {
  const source = boot();
  const target = boot(777);
  try {
    at(source, 30);
    at(target, 100);
    const original = JSON.parse(JSON.stringify(source.registry.get('save').serialize('quick')));
    assert.equal(Object.hasOwn(original.data.world, 'systemActivity'), false);
    updateSystemScope(target.state, 'fieldDepletion', { sectorId: 'away' });
    assert.ok(target.state.world.systemActivity);
    assert.equal(target.registry.get('save').loadEnvelope(original, 'quick'), true);
    assert.equal(target.state.world.systemActivity, undefined);

    updateSystemScope(source.state, 'fieldDepletion', { sectorId: 'away' });
    const invalid = JSON.parse(JSON.stringify(source.registry.get('save').serialize('quick')));
    invalid.data.world.systemActivity.systems.fieldDepletion['sector:away'].processedThroughTick = 9000;
    delete invalid.checksum;
    const before = { tick: target.state.tick, value: target.state.workFixtureValue,
      activity: target.state.world.systemActivity, sector: target.state.world.currentSectorId };
    const errors = [];
    const off = target.bus.on('save:error', event => errors.push(event));
    assert.equal(target.registry.get('save').loadEnvelope(invalid, 'quick'), false);
    off();
    assert.deepEqual({ tick: target.state.tick, value: target.state.workFixtureValue,
      activity: target.state.world.systemActivity, sector: target.state.world.currentSectorId }, before);
    assert.ok(errors.some(error => error.reason === 'invalid_system_activity'));
  } finally { target.dispose(); source.dispose(); }
});
