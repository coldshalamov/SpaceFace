import assert from 'node:assert/strict';
import test from 'node:test';
import {
  launchSwarmDoor, lastCrucibleSetup, clearCrucibleSetup, swarmDoorRoute, swarmRunsStarted, requestCrucibleRun, swarmPlaySetup,
} from '../src/ui/crucibleLaunch.js';
import { loadCrucibleMeta, saveCrucibleMeta } from '../src/systems/survivalRecords.js';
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
