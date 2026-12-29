import assert from 'node:assert/strict';
import test from 'node:test';
import { readProfileSettings } from '../src/core/graphicsProfileBootstrap.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { installAchievements, loadAchievementBag } from '../src/systems/achievements.js';
import {
  CRUCIBLE_RESUME_STORAGE_KEY, loadCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { SURVIVAL_CLEANUP_TICKS, WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { buildSwarmAgainRequest, requestCrucibleRun, swarmPlaySetup, swarmResumeSetup } from '../src/ui/crucibleLaunch.js';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createSimTestHost } from '../src/testing/simTestHost.js';

async function launch(t, host, setup) {
  const profile = openPlayerProfile(host, 'test');
  await profile.ready;
  const page = createBus();
  let opts;
  page.on('game:new', payload => { opts = structuredClone(payload); });
  assert.ok(requestCrucibleRun(page, setup ?? swarmResumeSetup(swarmResumeFor(loadCrucibleMeta())), 'swarm'));
  const link = host.connect({ kind: 'campaigns' });
  const h = await createSimTestHost({ boot: { kind: 'swarm', opts },
    initExtra: { savePort: link.port, playerProfile: profile.connectPlayer() } });
  let closed = false;
  function close() {
    if (!closed) { h.dispose(); link.close(); }
    closed = true;
  }
  t.after(close);
  return { h, close, profile, save: h.registry.get('save'), machine: h.registry.get('survivalRun') };
}

function enterRound({ h, machine }) {
  h.bus.emit('run:loadoutReady', {});
  h.bus.emit('run:openingPrepareRequested', {});
  for (let i = 0; i < 2 && h.state.run.pilot?.offer; i++) h.bus.emit('run:pilotCardRequested', { index: 0 });
  h.bus.emit('run:breathEndRequested', {});
  h.bus.emit('run:draftResolved', {});
  machine.update(1 / 60);
  h.bus.emit('run:waveIntroComplete', {});
  machine.update(1 / 60);
  assert.equal(h.state.run.phase, 'active');
}

test('quit at the break, reopen the Swarm door and resume that round, then lose it', async t => {
  const { request, store } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const first = await launch(t, host, swarmPlaySetup({ seed: 4242 }));
  enterRound(first);
  assert.ok((await first.save.prepareForQuit()).ok, 'the opening round has no checkpoint due');
  assert.equal(await store.swarm().read('resume'), null);
  assert.equal(first.h.state.run.wave, 1);
  first.h.bus.emit(WAVE_CLEARED_SEAM, { wave: 1 });
  first.machine.update(1 / 60);
  assert.equal(first.h.state.run.phase, 'cleanup');
  // Round one's draft is automatic. Stop at the checkpoint before the next update advances it.
  for (let i = 0; i < SURVIVAL_CLEANUP_TICKS && first.h.state.run.phase === 'cleanup'; i++) first.machine.update(1 / 60);
  assert.equal(first.h.state.run.phase, 'draft');
  assert.ok((await first.save.drainProfileWrites()).ok);
  const checkpoint = await store.swarm().read('resume');
  assert.ok(checkpoint);
  const credits = first.h.state.run.credits;
  let rejectedKey;
  useCrucibleMetaStorage({
    getItem: key => first.profile.getItem(key),
    setItem(key) { rejectedKey = key; throw new Error('checkpoint storage unavailable'); },
  });
  try {
    assert.deepEqual(await first.save.prepareForQuit(), { ok: false, reason: 'pending-save-failed' });
    assert.equal(rejectedKey, CRUCIBLE_RESUME_STORAGE_KEY);
    assert.deepEqual(await store.swarm().read('resume'), checkpoint, 'a refused quit preserves the previous checkpoint');
  } finally {
    useCrucibleMetaStorage(null);
  }
  assert.ok((await first.save.prepareForQuit()).ok);
  assert.ok((await store.swarm().read('resume')).header.generation > checkpoint.header.generation);
  first.close();
  const second = await launch(t, host);
  assert.equal(second.h.state.run.seed, 4242);
  assert.equal(second.h.state.run.credits, credits);
  assert.equal(second.h.state.run.telemetry.startWave, 2);
  enterRound(second);
  assert.equal(second.h.state.run.wave, 2);
  second.h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_down', tick: second.h.state.tick });
  assert.ok((await second.save.prepareForQuit()).ok);
  assert.equal(await store.swarm().read('resume'), null, 'neither the slot nor its backup survives defeat');
  assert.deepEqual(await store.campaignIds(), []);
  second.close();
  const again = await launch(t, host, buildSwarmAgainRequest().setup);
  enterRound(again);
  assert.equal(again.h.state.run.wave, 1);
  assert.equal(again.h.state.run.credits, 0);
  assert.equal(again.h.state.run.xp, 0);
  assert.deepEqual(again.h.state.run.pilot.nodes, []);
  assert.equal(await store.swarm().read('resume'), null);
  again.close();
});

test('erasing Adventure through the save owner preserves medals, settings and Swarm progress', async t => {
  const { request, store } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const profile = openPlayerProfile(host, 'test');
  await profile.ready;
  const bus = createBus();
  const state = createGameState(2);
  const medals = installAchievements({ bus, state });
  t.after(() => medals.dispose({ flush: false }));
  bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.ok(medals.isUnlocked('berth_assigned'));
  assert.ok((await medals.prepareForQuit()).ok);
  assert.ok(requestCrucibleRun(bus, swarmPlaySetup({ seed: 4242 }), 'swarm'));
  assert.ok((await profile.flush()).ok);
  const link = host.connect({ kind: 'campaigns' });
  const h = await createSimTestHost({ initExtra: { savePort: link.port, playerProfile: profile.connectPlayer() } });
  t.after(() => { h.dispose(); link.close(); });
  const save = h.registry.get('save');
  h.state.settings.gameplay.autosaveIntervalS = 90;
  h.bus.emit('settings:changed', { section: 'gameplay', key: 'autosaveIntervalS', value: 90 });
  assert.ok(await save.saveAsync('quick'));
  assert.ok((await save.drainProfileWrites()).ok);
  assert.ok((await store.campaignIds()).length);
  assert.ok(await save.eraseAdventureSaves());
  assert.deepEqual(await save.listSlots(), {});
  const reopened = openPlayerProfile(host, 'test');
  await reopened.ready;
  assert.ok(loadAchievementBag().unlocked.berth_assigned);
  assert.equal(loadCrucibleMeta().runsStarted, 1);
  assert.equal(readProfileSettings(reopened).gameplay.autosaveIntervalS, 90);
  assert.ok(await store.profile().read('achievements'));
  assert.ok(await store.profile().read('crucible'));
  assert.ok(await store.swarm().read('meta'));
});
