import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { readProfileSettings } from '../src/core/graphicsProfileBootstrap.js';
import { applyFirstHourDefaults } from '../src/data/firstHourProfileKeys.js';
import { installPlayerProfile } from '../src/save/store/playerProfile.js';
import { save } from '../src/save/saveSystem.js';
import { saveCrucibleMeta, loadCrucibleMeta } from '../src/systems/survivalRecords.js';
import { BEATS, onboarding } from '../src/systems/onboarding.js';

// The pilot's own records, as the simulation reads them: one player profile, no campaign paths.
const storage = () => installPlayerProfile({ rows: {}, port: { postMessage() {}, addEventListener() {} } });
function start(store) {
  const state = createGameState(47);
  const bus = createBus();
  const owner = Object.create(save);
  owner.state = state; owner.bus = bus; owner._profile = store;
  bus.on('settings:changed', () => owner._writeProfileSettings());
  const system = Object.create(onboarding);
  system.init({ state, bus, helpers: { voice: { say: () => true } }, registry: null });
  bus.emit('game:started', {});
  return { state, bus, system };
}

test('handing in the first job persists completion and the next Adventure starts free', () => {
  const store = storage();
  const first = start(store);
  assert.equal(first.state.onboarding.finished, false);
  assert.equal(first.state.onboarding.currentBeat, -1);
  first.system.devJumpToBeat('ticket');
  first.bus.emit('mission:completed', { missionId: 'job-1', source: 'storyInstalled' });
  assert.equal(readProfileSettings(store).completedFirstHour, true);
  const second = start(store);
  assert.equal(second.state.onboarding.finished, true);
  assert.equal(BEATS[second.state.onboarding.currentBeat].key, 'free');
  assert.equal(second.state.onboarding.raid, null);
  assert.ok(!second.state.onboarding.rescue?.active);
});

test('Swarm rope and throw experience skips the corresponding lessons', () => {
  const store = storage();
  const meta = loadCrucibleMeta(store);
  meta.verbsDone.rope = 3; meta.verbsDone.throw = 3;
  assert.equal(saveCrucibleMeta(meta, store), true);
  const h = start(store);
  h.system._tryAdvanceBeat();
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'dock');
  assert.ok(!h.state.onboarding.rescue?.active);
  assert.equal(h.state.onboarding.raid, null);
});

test('a Swarm pilot who can rope but not throw still meets the raider the opening talks about', () => {
  const store = storage();
  const meta = loadCrucibleMeta(store);
  meta.verbsDone.rope = 3;
  assert.equal(saveCrucibleMeta(meta, store), true);
  const h = start(store);
  h.system._tryAdvanceBeat();
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'raider');
  assert.equal(h.state.onboarding.raid?.active, true);
  assert.equal(h.state.onboarding.beatDoneAt.raider ?? null, null, 'the beat is waiting on a real raider');
});

test('old profiles default to false and an old completed ticket migrates on load', () => {
  const store = storage();
  assert.equal(applyFirstHourDefaults('profile', { locale: 'en-US' }).completedFirstHour, false);
  const h = start(store);
  h.system.deserialize({ version: 2, active: false, finished: true, currentBeatKey: 'free', beatDoneAt: { ticket: 0 } });
  assert.equal(readProfileSettings(store).completedFirstHour, true);
  assert.equal(start(store).state.onboarding.finished, true);
});
