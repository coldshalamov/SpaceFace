// A feat earned early in a cold one-press Swarm launch must still reach the Run Over recap.
// The title route never mounts the Swarm setup/results screens before the run, so feat
// collection has to start at the title press itself, before the launch request goes out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { runOverBuildPanelModel, runOverFeatTrackerFor } from '../src/ui/screens/crucible.js';

function memoryStorage() {
  clearCrucibleSetup();
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

// A bus with real listeners, like the live one the achievements ledger publishes on.
function liveBus() {
  const events = [];
  const listeners = new Map();
  return {
    events,
    emit(name, payload) {
      events.push({ name, payload });
      const list = listeners.get(name);
      if (list) for (const fn of [...list]) fn(payload);
    },
    on(name, fn) {
      const list = listeners.get(name) || [];
      list.push(fn);
      listeners.set(name, list);
      return () => {
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    },
  };
}

test('a feat earned in a cold one-press launch appears in the Run Over recap', async () => {
  memoryStorage(); // a fresh pilot: the title press takes the one-press launch route
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  await host._playSwarm({ bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } });
  assert.ok(bus.events.some((e) => e.name === 'game:new'), 'the press launched the run');

  // The run starts, then the achievements ledger earns a feat on the same bus — the exact
  // { id, wave } payload src/systems/achievements.js publishes. No setup or results screen
  // has mounted yet on this route, so collection must already be listening.
  bus.emit('run:started', {});
  bus.emit('feat:earned', { id: 'first_rope', wave: 1 });

  // The results plate reads this same tracker when it mounts at the end of the run.
  const tracker = runOverFeatTrackerFor(bus);
  assert.deepEqual(tracker.feats(), [{ id: 'first_rope', wave: 1 }],
    'the early feat was heard from the launch on, not lost before the plate mounted');
  const model = runOverBuildPanelModel(
    { ruleset: 'swarm', outcome: 'defeat', picks: [], damageTrail: [] },
    { featsEarned: tracker.feats() },
  );
  assert.deepEqual(model.feats, [{ id: 'first_rope', name: 'First Rope', wave: 1 }],
    'the Run Over build panel stamps the feat earned in the run');

  tracker.dispose();
  if (host._swarmDoorBusy) bus.emit('game:startFailed', { code: 'test_release' });
});
