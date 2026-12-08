import assert from 'node:assert/strict';
import test from 'node:test';
import {
  launchSwarmDoor, lastCrucibleSetup, clearCrucibleSetup, swarmDoorRoute, swarmRunsStarted, requestCrucibleRun, swarmPlaySetup,
} from '../src/ui/crucibleLaunch.js';
import { loadCrucibleMeta, saveCrucibleMeta, settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { SWARM_THREATS } from '../src/data/swarmThreats.js';

function memoryStorage() {
  clearCrucibleSetup();
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}
function recordingBus() {
  const events = [];
  return { events, emit(name, payload) { events.push({ name, payload }); }, on() { return () => {}; } };
}

test('a fresh pilot presses Swarm and launches round 1 on the Foundry with no Threat', () => {
  memoryStorage();
  assert.equal(swarmRunsStarted(), 0);
  assert.equal(swarmDoorRoute(), 'launch');
  const bus = recordingBus();
  assert.equal(launchSwarmDoor(bus), true);
  const sent = bus.events.find((e) => e.name === 'game:new');
  assert.ok(sent, 'the press emits the ordinary new-game request');
  const setup = lastCrucibleSetup();
  assert.equal(setup.arenaId, 'helios_core');
  assert.equal(setup.wave, 1);
  assert.equal(lastCrucibleSetup().swarmThreats, undefined);
  assert.equal(loadCrucibleMeta().runsStarted, 1, 'the launch counts once');
});

test('from run 2 the door asks for the card, and the card launch carries the picked Threats', () => {
  memoryStorage();
  launchSwarmDoor(recordingBus());
  assert.equal(swarmDoorRoute(), 'card');
  const bus = recordingBus();
  assert.equal(launchSwarmDoor(bus, { threats: [SWARM_THREATS[0].id, 'not_a_threat'] }), true);
  const sent = bus.events.find((e) => e.name === 'game:new');
  assert.ok(sent);
  assert.deepEqual(lastCrucibleSetup().swarmThreats, [SWARM_THREATS[0].id]);
  assert.equal(loadCrucibleMeta().runsStarted, 2);
});

test('an old save that already played counts as started, and a boot rehearsal never counts', () => {
  memoryStorage();
  const meta = loadCrucibleMeta();
  meta.records.lifetime = { ...(meta.records.lifetime || {}), runs: 3, deepestWave: 4 };
  delete meta.runsStarted;
  saveCrucibleMeta(meta);
  assert.equal(swarmDoorRoute(), 'card');
  memoryStorage();
  const setup = swarmPlaySetup();
  requestCrucibleRun(recordingBus(), { ...setup, bootRehearsal: true }, 'swarm');
  assert.equal(swarmRunsStarted(), 0);
});

test('the worker settling a run against its boot-time copy cannot send the pilot back to the one-press launch', () => {
  memoryStorage();
  const mainStorage = globalThis.localStorage;
  // The worker seeded its own copy before the bump: explicit runsStarted 0.
  const seeded = new Map([['sf.save.crucible_meta', mainStorage.getItem('sf.save.crucible_meta') ?? '']]);
  const workerCopy = loadCrucibleMeta();
  workerCopy.runsStarted = 0;
  const workerStorage = {
    getItem: (k) => (seeded.has(k) ? seeded.get(k) : null),
    setItem: (k, v) => { seeded.set(k, String(v)); },
    removeItem: (k) => { seeded.delete(k); },
  };
  saveCrucibleMeta(workerCopy, workerStorage);
  launchSwarmDoor(recordingBus());
  assert.equal(swarmDoorRoute(), 'card');
  const result = {
    outcome: 'defeat', seed: 11, ruleset: 'swarm', arenaId: 'helios_core', wave: 2, deepestWave: 2, wavesCleared: 1,
    highestRoundEntered: 2, lastRoundCleared: 1, roundThreatBudget: 100, roundThreatResolved: 50, score: 500, credits: 10, bestChain: 2,
  };
  const settled = settleCrucibleRun({ result, run: { kind: 'survival', ruleset: 'swarm', seed: 11, arenaId: 'helios_core' }, storage: workerStorage });
  assert.ok(settled, 'the worker settled the run');
  // The relay writes the worker's copy over main's, counter and all.
  mainStorage.setItem('sf.save.crucible_meta', workerStorage.getItem('sf.save.crucible_meta'));
  assert.equal(loadCrucibleMeta().runsStarted, 0, 'the relay really did reset the counter');
  assert.equal(swarmDoorRoute(), 'card', 'the second press still gets the card');
});

test('the Swarm door guard reads the shown mode and never blocks on an unknown one', async (t) => {
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const priorDocument = globalThis.document;
  t.after(() => { if (hadDocument) globalThis.document = priorDocument; else delete globalThis.document; });
  const press = async (shownMode, stateMode) => {
    memoryStorage();
    globalThis.document = { body: { dataset: shownMode === undefined ? {} : { gameMode: shownMode } } };
    const bus = recordingBus();
    const host = Object.create(mainMenuScreen);
    host._swarmDoorBusy = false;
    await host._playSwarm({ bus, state: stateMode === undefined ? {} : { mode: stateMode } });
    return bus.events.some((e) => e.name === 'game:new');
  };
  assert.equal(await press(undefined, undefined), true, 'an undefined mode does not block the door');
  assert.equal(await press('menu', 'flight'), true, 'the shown title mode wins over a lagged state copy');
  assert.equal(await press('flight', 'menu'), false, 'a non-menu shown mode blocks the door');
  assert.equal(await press(undefined, 'flight'), false, 'a non-menu state mode blocks when nothing is shown yet');
});
