import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { bindPlants, FLIGHT_PLANT_STRIDE } from '../src/runtime/plantRuntime.js';
import { createWindowWarmer, WINDOW_WARMER_TUNING, windowPointFor } from '../src/systems/plants/windowWarmer.js';
import { yourWakePlant, PLANTS_WAKE_SCATTER_EVENT } from '../src/systems/plants/yourWake.js';

test('the live plant hub reopens a new world, restores the clerk and never removes a recycled id', t => {
  const bus = createBus();
  const state = { mode: 'flight', tick: 0, simTime: 0, playerId: 1, entities: new Map() };
  const add = e => {
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  };
  let id = 10;
  const helpers = {
    spawnEntity: spec => add({ ...spec, id: id++, alive: true }),
    removeEntity: key => state.entities.delete(key),
  };
  function replace(story, recycledId) {
    state.world = { currentSectorId: WINDOW_WARMER_TUNING.sectorId };
    state.tick = 0;
    state.simTime = 185;
    state.story = story;
    state.entities.clear();
    state.entityList = [];
    const station = add({ id: 2, type: 'station', alive: true, pos: { x: 0, z: 0 },
      data: { stationId: WINDOW_WARMER_TUNING.stationId } });
    const pos = windowPointFor(station);
    add({ id: 1, type: 'ship', alive: true, pos, vel: { x: 200, z: 0 }, data: {} });
    add({ id: 3, type: 'ship', alive: true, pos, data: { working: true } });
    if (recycledId != null) add({ id: recycledId, type: 'asteroid', alive: true, pos, data: {} });
  }
  replace({ flags: {} });
  const hub = bindPlants({ 1: createWindowWarmer(), 2: { ...yourWakePlant } });
  hub.init({ state, helpers, bus });
  t.after(() => hub.destroy());
  let scatters = 0;
  bus.on(PLANTS_WAKE_SCATTER_EVENT, () => scatters++);
  function step(count = FLIGHT_PLANT_STRIDE) {
    for (let i = 0; i < count; i++) {
      hub.update(1 / 60, state);
      state.tick++;
      state.simTime += 1 / 60;
    }
    const windows = [...state.entities.values()].filter(e => e.data?.plantsPl280Window);
    assert.equal(windows.length, 1);
    return windows[0];
  }
  const first = step();
  assert.equal(first.data.lampsFlashing, true);
  assert.equal(scatters, 1);
  // Use the real two-night loiter trigger to produce the persistent story flag.
  for (const night of [0, 1]) {
    state.simTime = 215 + night * WINDOW_WARMER_TUNING.dayLengthS;
    step(660);
  }
  const saved = structuredClone(state.story);
  assert.equal(saved.flags.plantsPl280ClosedForGood, true);
  const before = scatters;
  replace({ flags: {} }, first.id);
  hub.newGame();
  const fresh = step();
  assert.equal(state.entities.get(first.id)?.type, 'asteroid');
  assert.equal(fresh.data.lampsFlashing, true);
  assert.equal(scatters, before + 1, 'the new crew does not inherit the old crew cooldown');
  bus.emit('save:restoring', {}); // the old world is still here, as in a real load
  replace(saved, fresh.id);
  bus.emit('save:loaded', {});
  const restored = step();
  assert.equal(state.entities.get(fresh.id)?.type, 'asteroid');
  assert.equal(restored.data.lampsFlashing, false);
  assert.match(restored.data.scanLabel, /CLOSED/);
  assert.equal(scatters, before + 2);
});
