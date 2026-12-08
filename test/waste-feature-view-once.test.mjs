// Towjaw builds its view once per tick; Breakwater Spur rebuilds its view only when something it
// shows changed. Results stay identical: same view contents, fewer builds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { TOWJAW } from '../src/features/towjaw/catalog.js';
import { createTowjawRuntime, createTowjawSystem, getActiveTowjawRuntime } from '../src/features/towjaw/runtime.js';

const DT = 1 / 60;

test('towjaw: the view built for the tick is the one presentation, the step result and the published view share', () => {
  const sim = createSimulation({ seed: 4242, systems: [combat], updateOrder: [] });
  const { state, bus, helpers, registry } = sim;
  state.mode = 'flight'; state.simTime = 9000; state.world.currentSectorId = TOWJAW.sectorId;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 10000, hullMax: 10000, radius: 8, mass: 24 });
  state.playerId = player.id;
  const runtime = createTowjawRuntime({ state, bus, helpers, registry });
  const system = createTowjawSystem();
  try {
    assert.equal(runtime.start({ encounterId: 'waste-view-once', sectorId: TOWJAW.sectorId, origin: { x: 300, z: 0 }, seed: 4242 }).ok, true);
    system.init(registry.ctx);
    const seen = [];
    runtime.setPresentation({ onEvents(events, view) { seen.push(view); }, destroy() {} });
    for (let i = 0; i < 5; i++) {
      state.tick++; state.simTime += DT;
      const result = system.update(DT, state);
      assert.equal(seen.length, i + 1, 'presentation saw one view for the tick');
      assert.strictEqual(seen[i], result.state, 'presentation and step result share one view');
      assert.strictEqual(state.towjawView, result.state, 'published view is that same object');
      assert.ok(result.state.world, 'the view carries the world observation');
    }
    // A repeat call inside the same tick (calendar or render callback) still publishes a view.
    const again = system.update(DT, state);
    assert.deepEqual(again.commands, []);
    assert.strictEqual(state.towjawView, again.state);
    // A tick that disposes the runtime publishes no view, as before.
    state.world.currentSectorId = "waste-elsewhere";
    state.tick++; state.simTime += DT;
    system.update(DT, state);
    assert.equal(state.towjawView, null);
    assert.equal(getActiveTowjawRuntime(state), null);
  } finally { system.destroy(); runtime.dispose(); sim.dispose(); }
});
