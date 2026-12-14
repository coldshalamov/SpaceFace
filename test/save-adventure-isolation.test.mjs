import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { settleLaneStorageCheck } from '../src/sim/runtime/simRealm.js';
import { createBus } from '../src/core/eventBus.js';
import { crucibleHullSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SAVE_GZIP_FORMAT, restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { fnv1a } from '../src/save/checksum.js';
import { latestContinueSave, mainMenuScreen, presentTitleContinueLoadFailure } from '../src/ui/screens/mainMenu.js';
import { loadRowIds, loadSlotIntent, slotRowSubLine, stageActions } from '../src/ui/screens/saveLoad.js';
import { createCampaignSlotReader } from '../src/save/saveSlotIdentity.js';
import { settingsScreen } from '../src/ui/screens/settings.js';
import slots from './fixtures/saves-owner-1214/slots.json' with { type: 'json' };
import v26 from './fixtures/saves/continue-v26-free.json' with { type: 'json' };

function ownerKeys() {
  return Object.fromEntries(Object.entries(slots).map(([id, env]) => ['sf.save.' + id, JSON.stringify(env)]));
}

function sealed(env) {
  return JSON.stringify({ ...env, checksum: fnv1a(JSON.stringify(env.data)) });
}

function compressed(raw) {
  const { version, savedAt, checksum } = JSON.parse(raw);
  return JSON.stringify({ fmt: SAVE_GZIP_FORMAT, gz: 1, version, savedAt, checksum,
    payload: gzipSync(raw).toString('base64') });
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

async function fromKeys(t, keys, hostOptions) {
  const h = await createSimTestHost({ boot: null, hostOptions, initExtra: { initialSharedStoreKeys: keys } });
  t.after(() => h.dispose());
  const save = h.registry.get('save');
  await save._saveBootPrime;
  await save._slotIndexValidationInFlight?.promise;
  return { h, save };
}

test('the Swarm door, forced checkpoints, exit and run over never write Adventure storage', async t => {
  const door = createBus();
  let opts;
  door.on('game:new', payload => { opts = structuredClone(payload); });
  const setup = crucibleHullSetupFor({ hullId: 'ship_wasp', seed: 47, ruleset: 'swarm' }).value;
  assert.equal(requestCrucibleRun(door, setup, 'swarm'), true);
  assert.ok(opts.crucibleLaunch);
  const h = await createSimTestHost({ boot: { kind: 'swarm', opts } });
  t.after(() => h.dispose());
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
  assert.equal(writer._writeSlot('auto', captured).ok, false);
  const verdict = await restorePrepareSaveJsonAsync(JSON.stringify(captured), CURRENT_VERSION);
  assert.equal(verdict.reason, 'swarm_run');
});

test('Continue and Load choose the verified earlier world, preserving the rejected primary', async t => {
  const keys = ownerKeys();
  const run = structuredClone(slots.auto);
  run.summary.round = 2;
  keys['sf.save.auto'] = sealed(run);
  const index = structuredClone(slots.index);
  index.auto._blobHash = fnv1a(keys['sf.save.auto']);
  keys['sf.save.index'] = JSON.stringify(index);
  keys['sf.recovery.auto'] = compressed(keys['sf.save.auto']);
  keys['sf.recovery.index'] = earlierAdventure();
  const { h, save } = await fromKeys(t, keys);
  const cards = save.listSlots();
  const latest = latestContinueSave(cards);
  assert.equal(latest.slot, 'auto');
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
  assert.equal(save._rawForBlobKey('sf.save.auto'), keys['sf.save.auto']);
  assert.equal(save._rawForBlobKey('sf.recovery.auto'), keys['sf.recovery.auto']);
});

test('Continue takes the owner’s newest Round 1 Wasp, even before the index is validated', async t => {
  const keys = ownerKeys();
  const title = createCampaignSlotReader(key => keys[key]);
  assert.equal(latestContinueSave(title.index).slot, 'auto');
  const { h, save } = await fromKeys(t, keys);
  const cards = save.listSlots();
  assert.equal(loadRowIds(cards).includes('earlier-auto'), false, 'the index alone cannot supply a backup');
  const latest = latestContinueSave(cards);
  assert.equal(latest.slot, 'auto');
  assert.equal(latest.meta.version, 32);
  assert.equal(latest.meta.summary.minutes, 2);
  assert.match(slotRowSubLine(latest.meta), /Wasp.*Ceres Belt.*2m/);
  assert.equal(await save.loadAsync('latest'), true);
  assert.equal(h.state.world.currentSectorId, 'sector_ceres_belt');
  assert.equal(h.state.entities.get(h.state.playerId).data.defId, 'ship_wasp');
  assert.equal(h.state.meta.playtimeS, 153);
});

test('a leaked profile clears on load and the earlier autosave is a separate, read-only Load choice', async t => {
  const keys = ownerKeys();
  const campaign = structuredClone(slots.auto);
  campaign.data.player.combatProfile = 'crucible';
  keys['sf.save.auto'] = compressed(sealed(campaign));
  keys['sf.recovery.auto'] = compressed(earlierAdventure());
  const { h, save } = await fromKeys(t, keys);
  const cards = save.listSlots();
  assert.equal(latestContinueSave(cards).meta.shipName, 'ship_wasp');
  assert.equal(await save.loadAsync('latest'), true);
  assert.equal(h.state.player.combatProfile, undefined);
  assert.equal(h.state.world.currentSectorId, 'sector_ceres_belt');
  assert.equal(save._campaignSaveSuppressed(), false);
  const rows = loadRowIds(cards);
  const id = rows[rows.indexOf('auto') + 1];
  const earlier = cards.auto.earlierAutosave;
  assert.equal(slotRowSubLine(earlier), 'Earlier autosave · Helios Prime · Kestrel · 12 min');
  assert.deepEqual(stageActions(earlier, true, true, id).map(item => item.action), ['load']);
  const loaded = new Promise(resolve => h.bus.on('save:loaded', resolve));
  h.bus.emit('game:load', loadSlotIntent(id, earlier));
  await loaded;
  assert.equal(h.state.world.currentSectorId, 'sector_helios_prime');
  assert.equal(save._rawForBlobKey('sf.save.auto'), keys['sf.save.auto']);
});

test('an active run and a retired hull explain the refusal on the title and offer Delete in Load', async t => {
  const keys = ownerKeys();
  const run = structuredClone(slots.auto);
  run.data.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 0 };
  keys['sf.save.auto'] = sealed(run);
  const { h, save } = await fromKeys(t, keys);
  const cards = save.listSlots();
  assert.equal(slotRowSubLine(cards[3]), "Older version, can't be continued");
  assert.equal(latestContinueSave(cards).slot, 'quick');
  let failure;
  h.bus.on('save:error', payload => { failure = payload; });
  for (const [id, reason, words] of [['auto', 'swarm_run', /Autosave.*Swarm.*Adventure/],
    ['3', 'older_version', /Slot 3.*older version/]]) {
    assert.equal(cards[id].reason, reason);
    assert.equal(await save.loadAsync(id), false);
    assert.equal(failure.reason, reason);
    const plate = { setAttribute() {} };
    assert.equal(presentTitleContinueLoadFailure(plate, failure), true);
    assert.match(plate.textContent, words);
    assert.deepEqual(stageActions(cards[id], true, false, id).map(item => item.action), ['newGame', 'delete']);
    assert.equal(save.deleteSlot(id), true);
  }
  for (const [slot, sector] of [['quick', 'sector_vesta_forge'], ['m2-seamless-world', 'sector_tethys_junction']]) {
    assert.equal(await save.loadAsync(slot), true);
    assert.equal(h.state.world.currentSectorId, sector);
    const ship = h.state.entities.get(h.state.playerId);
    assert.equal(ship.data.defId, 'ship_kestrel');
    assert.ok(ship.alive && ship.hull > 0 && Number.isFinite(ship.pos.x));
  }
});

test('deleting Auto from slot 2 keeps its exit autosave and leaves the manual save intact', async t => {
  const keys = ownerKeys();
  keys['sf.save.2'] = sealed({ ...slots.quick, slot: '2' });
  const disk = { ...keys };
  let relay;
  const { h, save } = await fromKeys(t, keys, { onAsyncSaveReady: () => relay?.() });
  assert.equal(await save.loadAsync('2'), true);
  await h.send(1, { kind: 'mode', mode: 'flight' });
  await h.send(0, { kind: 'mode', mode: 'paused' });
  assert.equal(h.state.save.currentSlot, '2');
  assert.equal(save.deleteSlot('auto'), true);
  // This host runs without a browser. Acknowledge the worker's actual check
  // only after applying its writes to the disposable main-side store.
  relay = () => {
    for (const { op, key, value } of h.lane.drainStorageOps() || []) {
      if (op === 'set') disk[key] = value;
      if (op === 'remove') delete disk[key];
      if (op === 'check') settleLaneStorageCheck(key, {
        ok: Object.entries(value).every(([k, v]) => (disk[k] ?? null) === v),
      });
    }
  };
  relay();
  assert.equal(disk['sf.save.auto'], undefined);
  h.bus.emit('game:exitToMenu', { source: 'pause' });
  assert.equal(await save._activePacedSave?.promise, true);
  const exit = await restorePrepareSaveJsonAsync(disk['sf.save.auto'], CURRENT_VERSION);
  assert.equal(exit.env.data.world.currentSectorId, 'sector_vesta_forge');
  assert.equal(exit.env.data.meta.seed, h.state.meta.seed);
  assert.equal(disk['sf.save.2'], keys['sf.save.2']);
  assert.equal(await save.loadAsync('2'), true);
  assert.equal(save.deleteSlot('2'), true);
  assert.equal(save.requestExitAutosave(), false);
});

test('a real New Game after loading a wanted pilot starts as clean as the first launch', async t => {
  const { h, save } = await fromKeys(t, ownerKeys());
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
  assert.equal(await save.loadAsync('auto'), true);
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
    _latestSave: latestContinueSave(save.listSlots()),
    async _confirm() { confirmations++; return true; },
  }, { bus: h.bus, screenManager: { pushScreen: id => opened.push(id) } }, 'newGame');
  await Promise.resolve();
  assert.equal(confirmations, 1);
  assert.deepEqual(opened, ['newGame']);
  assert.deepEqual(await launch(), fresh);
  assert.equal(save.save('auto'), true);
  await h.send(0, { kind: 'mode', mode: 'paused' });
  assert.equal(save.deleteSlot('auto'), true);
  assert.equal(save.requestExitAutosave(), false);
  await h.send(1, { kind: 'mode', mode: 'flight' });
  assert.equal(save.requestAutosave('respawn', { force: true }), true);
});

test('Settings requires a hold, then the worker deletes all Adventure generations and keeps side records', async t => {
  const keys = ownerKeys();
  keys['sf.recovery.auto'] = earlierAdventure();
  keys['sf.recovery.index'] = earlierAdventure();
  keys['sf.recovery.hidden'] = keys['sf.save.quick'];
  const keep = ['sf.settings.profile.v1', 'sf.save.crucible_meta', 'sf.save.achievements', 'sf.save.crucible_resume'];
  for (const name of keep) keys[name] = JSON.stringify({ name });
  const { h, save } = await fromKeys(t, keys);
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
  for (const op of reply.storageOps) {
    if (op.op === 'remove') delete keys[op.key];
    if (op.op === 'set') keys[op.key] = op.value;
  }
  assert.deepEqual(save.listSlots(), {});
  for (const name of keep) assert.equal(keys[name], JSON.stringify({ name }));
  assert.deepEqual(JSON.parse(keys['sf.save.index']), {});
  for (const name of ['sf.save.3', 'sf.save.auto', 'sf.save.quick', 'sf.save.m2-seamless-world',
    'sf.recovery.auto', 'sf.recovery.index', 'sf.recovery.hidden']) assert.equal(keys[name], undefined, name);
  h.dispose();
  const reboot = await createSimTestHost({ boot: null, initExtra: { initialSharedStoreKeys: keys } });
  try { assert.equal(latestContinueSave(reboot.registry.get('save').listSlots()), null); }
  finally { reboot.dispose(); }
});
