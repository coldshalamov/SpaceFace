// A feat earned early in a cold Swarm launch (title door -> setup screen Launch) must still reach
// the Run Over recap. The setup screen owns the launch, so the title door installs the tracker
// before opening it and feat collection starts before the run, not when the Run Over plate mounts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { clearCrucibleSetup, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { requestSharedCrucibleRun } from '../src/ui/screens/shareCode.js';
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

test('a feat earned in a cold Swarm launch appears in the Run Over recap', async () => {
  memoryStorage();
  const bus = liveBus();
  const host = Object.create(mainMenuScreen);
  host._swarmDoorBusy = false;
  await host._playSwarm({ bus, screenManager: { mode: () => 'menu' }, state: { mode: 'menu' } });
  assert.ok(bus.events.some((e) => e.name === 'ui:pushScreen' && e.payload?.id === 'crucible'),
    'the title door opens the Crucible setup screen');
  assert.equal(bus.events.some((e) => e.name === 'game:new'), false,
    'the title press does not launch by itself; the setup screen owns Launch');
  assert.equal(requestSharedCrucibleRun(bus, swarmPlaySetup(), 'swarm'), true);
  assert.ok(bus.events.some((e) => e.name === 'game:new'), 'the setup Launch starts the run');

  // The run starts, then the achievements ledger earns a feat on the same bus — the exact
  // { id, wave } payload src/systems/achievements.js publishes. No results screen has mounted
  // yet on this route, so collection must already be listening from the title press.
  // The door loads the results code in the background; a real run starts long after it lands.
  await new Promise((resolve) => setTimeout(resolve, 0));
  bus.emit('run:started', {});
  bus.emit('feat:earned', { id: 'first_rope', wave: 1 });

  // The results plate reads this same tracker when it mounts at the end of the run.
  const tracker = runOverFeatTrackerFor(bus);
  assert.deepEqual(tracker.feats(), [{ id: 'first_rope', wave: 1 }],
    'the early feat was heard from the launch on, not lost before the plate mounted');
  const model = runOverBuildPanelModel({ featsEarned: tracker.feats() });
  assert.deepEqual(model.feats, [{ id: 'first_rope', name: 'Hooked one', wave: 1 }],
    'the Run Over build panel stamps the feat earned in the run');

  tracker.dispose();
});
