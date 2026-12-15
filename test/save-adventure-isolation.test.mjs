import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignHost } from './helpers/campaignStore.mjs';
import { createBus } from '../src/core/eventBus.js';
import { crucibleHullSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { fnv1a } from '../src/save/checksum.js';
import { latestContinueSave, mainMenuScreen, presentTitleContinueLoadFailure } from '../src/ui/screens/mainMenu.js';
import { loadRowIds, loadSlotIntent, slotRowSubLine, stageActions } from '../src/ui/screens/saveLoad.js';
import { listCampaignSlots } from '../src/save/saveSlots.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import slots from './fixtures/saves-owner-1214/slots.json' with { type: 'json' };
import v26 from './fixtures/saves/continue-v26-free.json' with { type: 'json' };

function sealed(env) {
  return JSON.stringify({ ...env, checksum: fnv1a(JSON.stringify(env.data)) });
}


// The copied recovery *index* says Helios, but the two copied gzip bodies
// both contain Wasp flights. Exercise the intact-backup case with a separate
// v26 test world, never by treating that index as a recoverable save.
function earlierAdventure() {
  const { savedAt, playtimeS } = slots.index.auto._recoveryCard;
  const env = structuredClone(v26);
  env.data.meta.playtimeS = playtimeS;
  env.data.world.currentSectorId = 'sector_helios_prime';
  return sealed({ ...env, slot: 'auto', savedAt, playtimeS });
}

async function fromCopies(t, overrides = {}) {
  const fixture = await campaignHost(t, { boot: null });
  for (const [slot, env] of Object.entries({ ...slots, ...overrides })) {
    if (slot !== 'index') await fixture.seed('copy', slot, env);
  }
  return fixture;
}

test('the Swarm door, forced checkpoints, exit and run over never write Adventure storage', async t => {
  const door = createBus();
  let opts;
  door.on('game:new', payload => { opts = structuredClone(payload); });
  const setup = crucibleHullSetupFor({ hullId: 'ship_wasp', seed: 47, ruleset: 'swarm' }).value;
  assert.equal(requestCrucibleRun(door, setup, 'swarm'), true);
  assert.ok(opts.crucibleLaunch);
  const { h, calls } = await campaignHost(t, { boot: { kind: 'swarm', opts } });
  const writer = h.registry.get('save');
  const writes = [];
  h.bus.on('save:started', p => writes.push(p.slot));
  const send = async mode => {
    const reply = await h.send(0, { kind: 'mode', mode });
    for (const op of reply.storageOps || []) {
      if (/^sf\.(save\.(?!crucible_|achievements)|recovery\.)/.test(op.key)) writes.push(op.key);
    }
  };
  await send('flight');
  assert.equal(h.state.player.combatProfile, 'crucible');
  assert.equal(h.state.run.ruleset, 'swarm');
  const captured = writer.serialize('auto');
  assert.equal(captured.data.player.combatProfile, 'crucible');
  assert.equal(captured.mode, 'swarm');
  h.state.meta.playtimeS = 3600;
  writer.update(1 / 60, h.state);
  for (const event of ['dock:docked', 'dock:undocked', 'jump:arrive', 'mission:completed',
    'mission:failed', 'mission:expired', 'story:beatAdvanced', 'tutorial:finished', 'player:respawn']) {
    h.bus.emit(event, {});
  }
  for (const event of ['economy:tradeCompleted', 'ship:purchased', 'module:purchased']) {
    h.bus.emit(event, { price: 50000, total: 50000 });
  }
  h.bus.emit('game:save', { slot: 'quick' });
  assert.equal(writer.save('1'), false);
  assert.equal(await writer.saveAsync('quick'), false);
  assert.equal(writer._autosavePending, null);
  await send('paused');
  h.bus.emit('game:exitToMenu');
  assert.equal(writer.requestExitAutosave(), false);
  await writer.prepareForQuit();
  writer.cancelPreparedQuit();
  await send('flight');
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'death', tick: h.state.tick });
  assert.equal(writer.requestExitAutosave(), false);
  await send('menu');
  assert.deepEqual(writes, []);
  // A delayed write must be refused at commit even after the public entry checks.
  assert.equal((await writer._writeSnapshot(captured, captured.data)).ok, false);
  assert.equal(calls.length, 0);
  const verdict = await restorePrepareSaveJsonAsync(JSON.stringify(captured), CURRENT_VERSION);
  assert.equal(verdict.reason, 'swarm_run');
});

test('Continue and Load choose the verified earlier world, preserving the rejected primary', async t => {
  const run = structuredClone(slots.auto);
  run.summary.round = 2;
  const { h, save, store, seed } = await fromCopies(t, { auto: JSON.parse(earlierAdventure()) });
  await seed('copy', 'auto', run, 2);
  const disk = store.campaign('copy');
  const before = await disk.raw('auto');
  const cards = await save.listSlots();
  const latest = latestContinueSave(cards);
  assert.equal(latest.slot, 'copy:auto');
  assert.equal(latest.meta.integrity, 'recovery');
  assert.equal(slotRowSubLine(latest.meta), 'Earlier autosave · Helios Prime · Kestrel · 12 min');
  let label;
  mainMenuScreen._pick.call({
    _render() { this._latestSave = latest; },
    async _confirm({ choices }) { label = choices.find(c => c.value === 'continue').label; },
  }, {}, 'adventure');
  assert.ok(label.includes(slotRowSubLine(latest.meta)));
  assert.equal(await save.loadAsync('latest'), true);
  assert.equal(h.state.world.currentSectorId, 'sector_helios_prime');
  assert.equal(h.state.entities.get(h.state.playerId).data.defId, 'ship_kestrel');
  assert.deepEqual(await disk.raw('auto'), before);
  assert.equal((await disk.readBackup('auto')).header.schema, 26);
});

test('Continue takes the newest Round 1 Wasp from cold and live SFS reads', async t => {
  const { h, save, store } = await fromCopies(t);
  assert.equal(latestContinueSave(await listCampaignSlots(store)).slot, 'copy:auto');
  const cards = await save.listSlots();
  assert.equal(cards['copy:auto'].recoveryAvailable, false);
  const latest = latestContinueSave(cards);
  assert.equal(latest.slot, 'copy:auto');
  assert.equal(latest.meta.version, 32);
  assert.equal(latest.meta.summary.minutes, 2);
  assert.match(slotRowSubLine(latest.meta), /Wasp.*Ceres Belt.*2m/);
  assert.equal(await save.loadAsync('latest'), true);
  assert.equal(h.state.world.currentSectorId, 'sector_ceres_belt');
  assert.equal(h.state.entities.get(h.state.playerId).data.defId, 'ship_wasp');
  assert.equal(h.state.meta.playtimeS, 153);
});

test('a leaked profile clears on load and the earlier autosave is a separate Load choice protected from manual writes', async t => {
  const campaign = structuredClone(slots.auto);
  campaign.data.player.combatProfile = 'crucible';
  const { h, save, store } = await fromCopies(t, {
    auto: JSON.parse(sealed(campaign)), 'auto-2': JSON.parse(earlierAdventure()),
  });
  const before = await store.campaign('copy').raw('auto');
  const cards = await save.listSlots();
  assert.equal(latestContinueSave(cards).meta.shipName, 'ship_wasp');
  assert.equal(await save.loadAsync('latest'), true);
  assert.equal(h.state.player.combatProfile, undefined);
  assert.equal(h.state.world.currentSectorId, 'sector_ceres_belt');
  assert.equal(save._campaignSaveSuppressed(), false);
  const rows = loadRowIds(cards);
  const id = 'copy:auto-2';
  assert.ok(rows.includes(id));
  const earlier = cards[id];
  assert.equal(earlier.autoRank, 1);
  assert.match(slotRowSubLine(earlier), /Hitch.*Helios Prime.*12m/);
  assert.deepEqual(stageActions(earlier, true, true, id).map(item => item.action), ['load', 'delete']);
  const loaded = new Promise(resolve => h.bus.on('save:loaded', resolve));
  h.bus.emit('game:load', loadSlotIntent(id, earlier));
  await loaded;
  assert.equal(h.state.world.currentSectorId, 'sector_helios_prime');
  assert.deepEqual(await store.campaign('copy').raw('auto'), before);
});

test('an active run, a retired hull and pre-window saves refuse on the title and offer Delete in Load', async t => {
  const run = structuredClone(slots.auto);
  run.data.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 0 };
  const { h, save } = await fromCopies(t, { auto: JSON.parse(sealed(run)) });
  const cards = await save.listSlots();
  assert.equal(slotRowSubLine(cards['copy:3']), "Older version, can't be continued");
  assert.equal(latestContinueSave(cards), null, 'every seeded slot is unavailable');
  let failure;
  h.bus.on('save:error', payload => { failure = payload; });
  for (const [id, reason, words] of [['auto', 'swarm_run', /Autosave.*Swarm.*Adventure/],
    ['3', 'older_version', /Slot 3.*older version/]]) {
    assert.equal(cards['copy:' + id].reason, reason);
    assert.equal(await save.loadAsync('copy:' + id), false);
    assert.equal(failure.reason, reason);
    const plate = { setAttribute() {} };
    assert.equal(presentTitleContinueLoadFailure(plate, failure), true);
    assert.match(plate.textContent, words);
    assert.deepEqual(stageActions(cards['copy:' + id], true, false, id).map(item => item.action), ['newGame', 'delete']);
    assert.equal(await save.deleteSlot('copy:' + id), true);
  }
  for (const slot of ['quick', 'm2-seamless-world']) {
    const id = 'copy:' + slot;
    assert.equal(cards[id].reason, 'older_version');
    assert.equal(slotRowSubLine(cards[id]), "Older version, can't be continued");
    assert.equal(await save.loadAsync(id), false);
    assert.equal(failure.reason, 'older_version');
    const plate = { setAttribute() {} };
    assert.equal(presentTitleContinueLoadFailure(plate, failure), true);
    assert.match(plate.textContent, /older version/i);
    assert.deepEqual(stageActions(cards[id], true, false, id).map(item => item.action), ['newGame', 'delete']);
  }
});

test('deleting Auto from slot 2 keeps its exit autosave and leaves the manual save intact', async t => {
  const { h, save, store } = await fromCopies(t, { 2: { ...slots.auto, slot: '2' } });
  const disk = store.campaign('copy');
  const before = await disk.raw('2');
  assert.equal(await save.loadAsync('copy:2'), true);
  await h.send(1, { kind: 'mode', mode: 'flight' });
  await h.send(0, { kind: 'mode', mode: 'paused' });
  assert.ok(await save.saveAsync('auto'));
  assert.equal(await save.deleteSlot('copy:auto'), true);
  assert.equal(await save.deleteSlot('copy:auto-2'), true);
  assert.equal(await disk.read('auto'), null);
  h.bus.emit('game:exitToMenu', { source: 'pause' });
  assert.equal(await save._activePacedSave?.promise, true);
  const exit = await restorePrepareSaveJsonAsync(new TextDecoder().decode((await disk.read('auto')).payload), CURRENT_VERSION);
  assert.equal(exit.env.data.world.currentSectorId, 'sector_ceres_belt');
  assert.equal(exit.env.data.meta.seed, h.state.meta.seed);
  assert.deepEqual(await disk.raw('2'), before);
  assert.equal(await save.loadAsync('2'), true);
  assert.equal(await save.deleteSlot('2'), true);
  assert.equal(await save.requestExitAutosave({ paced: true }), true);
  assert.ok(await disk.read('auto-2'));
});

test('a real New Game after loading a wanted pilot starts as clean as the first launch', async t => {
  const { h, save } = await fromCopies(t);
  const snapshot = () => {
    const { state: s } = h;
    return structuredClone({
      hull: s.entities.get(s.playerId).data.defId, credits: s.player.credits,
      cargo: s.player.cargo.items, wanted: s.player.wantedTier, heat: s.player.heat,
      sector: s.world.currentSectorId, missions: s.missions.active.map(m => [m.id, m.title, m.objectiveProgress]),
    });
  };
  const launch = async () => {
    const reply = await h.send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', op: 'newGameBoot', id: 'fresh', args: { opts: { seed: 47 } } });
    assert.equal(reply.rpcAcks.find(a => a.id === 'fresh').result.ok, true);
    await h.send(0, { kind: 'mode', mode: 'flight' });
    return snapshot();
  };
  const fresh = await launch();
  assert.equal(await save.loadAsync('copy:auto'), true);
  const loaded = snapshot();
  assert.equal(loaded.wanted, 'impound');
  assert.equal(loaded.hull, 'ship_wasp');
  assert.equal(loaded.credits, 5404);
  assert.ok(Object.keys(loaded.cargo).length);
  assert.equal(loaded.sector, 'sector_ceres_belt');
  assert.notDeepEqual(loaded.missions, fresh.missions);
  let confirmations = 0;
  const opened = [];
  mainMenuScreen._pick.call({
    _latestSave: latestContinueSave(await save.listSlots()),
    async _confirm() { confirmations++; return true; },
  }, { bus: h.bus, screenManager: { pushScreen: id => opened.push(id) } }, 'newGame');
  await Promise.resolve();
  assert.equal(confirmations, 1);
  assert.deepEqual(opened, ['newGame']);
  assert.deepEqual(await launch(), fresh);
  assert.equal(await save.saveAsync('auto'), true);
  await h.send(0, { kind: 'mode', mode: 'paused' });
  assert.equal(await save.deleteSlot('auto'), true);
  assert.equal(await save.requestExitAutosave({ paced: true }), true);
  await h.send(1, { kind: 'mode', mode: 'flight' });
  assert.equal(save.requestAutosave('respawn', { force: true }), true);
});

test('Settings requires a hold, then the worker deletes all Adventure generations and keeps side records', async t => {
  const { h, save, store, seed } = await fromCopies(t);
  await seed('another', 'quick', slots.quick);
  await seed('copy', 'quick', slots.quick, 2);
  const keep = [store.swarm(), store.profile()];
  for (const [i, handle] of keep.entries()) await handle.write('side', {
    kind: i ? 'profile' : 'swarm', campaignId: null, schema: 1, gameVersion: 'fixture',
    savedAt: 1, playtime: 0, generation: 1, card: {},
  }, new Uint8Array([42]));
  let confirmed = false;
  let reply;
  const screen = { _confirmReset(options) {
    assert.equal(options.holdToConfirm, true);
    assert.equal(options.danger, true);
    return confirmed;
  } };
  const erase = () => settingsScreen._eraseAdventureSaves.call(screen, {
    bus: h.bus, registry: { get: () => ({ async eraseAdventureSaves() {
      reply = await h.send(0, { kind: 'rpc', id: 'erase', op: 'saveDelete', args: { allAdventure: true } });
      return reply.rpcAcks.find(a => a.id === 'erase')?.result?.result;
    } }) },
  });
  await erase();
  assert.equal(reply, undefined);
  confirmed = true;
  await erase();
  assert.equal(reply.rpcAcks.find(a => a.id === 'erase')?.result?.result, true);
  assert.deepEqual(await save.listSlots(), {});
  assert.deepEqual(await listCampaignSlots(store), {});
  for (const handle of keep) assert.deepEqual((await handle.read('side')).payload, new Uint8Array([42]));
});
