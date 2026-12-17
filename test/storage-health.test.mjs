import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { encodeSfs } from '../src/save/store/sfsCodec.js';
import { createBus } from '../src/core/eventBus.js';
import { defaultSettings } from '../src/core/defaultSettings.js';
import { bootstrapProfileSettingsBeforeRegistry, readProfileSettings } from '../src/core/graphicsProfileBootstrap.js';
import { recordWorkerStop, WORKER_LAST_STOP_KEY } from '../src/core/blackBox.js';
import { createWorkerRestartSession } from '../src/core/gameStartRecovery.js';
import { installStartupJournal, STARTUP_JOURNAL_KEY } from '../src/core/startupJournal.js';
import { applyLaneSetting } from '../src/core/simLaneSharedCommands.js';
import { applySimCommandEnvelope } from '../src/sim/runtime/simCommandChannel.js';
import {
  createStorageHealth, isQuotaFailure, reportStorageQuotaFailure,
} from '../src/save/storageHealth.js';
import {
  syncSettingToLane, writeProfileSettingsToStorage,
} from '../src/save/profileSettings.js';
import {
  installPageProfile, openPageProfile, PAGE_PROFILE_SLOT, readPageProfileItem, writePageProfileItem,
} from '../src/save/store/saveFileStore.js';
import { openPlayerProfile, readTitleSettings } from '../src/save/store/playerProfile.js';
import STORAGE_KEYS from '../src/save/storageKeys.json' with { type: 'json' };
import { presentStartupFailure, STARTUP_RETRY_KEY } from '../src/ui/bootStartupFailure.js';
import {
  defaultSwarmStakeId, lastSwarmDoorPick, rememberSwarmDoorPick, rememberSwarmStake,
} from '../src/ui/crucibleLaunch.js';
import {
  doorSwarmRoundForecast, rememberedSwarmPilot,
} from '../src/data/swarmDoorRound.js';
import { installPhysicsVenueHooks, readPhysicsVenueRecords } from '../src/ui/physicsVenues.js';
import { createLedger, recordScore, scoreRun } from '../src/gallery/orbital/score.js';
import { awardRangeLicence, readRangeLicence, storeRangeLicence } from '../src/ui/rangeLicence.js';
import {
  readLearnedLineTechniques, storeLearnedLineTechniques,
} from '../src/ui/swarmJuiceHud.js';
import { createTitleContentLeg } from '../src/ui/titleEntry.js';
import { saveHeaderLine } from '../src/ui/screens/saveLoad.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { campaignFlight, campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));

test('the first committed save asks once, updates the Save header and warns once at 80%', async t => {
  const { save } = await campaignFlight(t);
  const { bus } = save;
  let usage = 64;
  let prompts = 0;
  const storage = {
    persisted: async () => false,
    persist: async () => { prompts++; return false; },
    estimate: async () => ({ usage, quota: 100 }),
  };
  const headers = [];
  const warnings = [];
  bus.on('storage:health', status => headers.push(saveHeaderLine({}, status)));
  bus.on('toast', value => { if (value.text.includes('Browser storage')) warnings.push(value); });
  const health = createStorageHealth({ nav: { storage }, bus });
  t.after(() => health.dispose());
  bus.emit('save:started', { slot: 'quick' });
  bus.emit('save:error', { slot: 'quick', reason: 'quota' });
  assert.equal(prompts, 0);
  assert.equal(await save.saveAsync('quick'), true);
  await settle();
  assert.match(headers[0], /Storage unprotected. Export a backup/);
  assert.doesNotMatch(headers[0], /% full/);
  assert.equal(warnings.length, 0);
  for (usage of [80, 80, 98]) {
    bus.emit('save:completed', { slot: 'quick' });
    await settle();
  }
  assert.equal(prompts, 1);
  assert.equal(warnings.length, 1);
  assert.equal(headers.length, 3);
  assert.match(headers[2], /98% full/);
});

test('a grant or existing protection reads correctly, and a disposed session stays quiet', async () => {
  for (const existing of [false, true]) {
    const bus = createBus();
    let prompts = 0;
    let estimates = 0;
    const storage = {
      persisted: async () => existing, persist: async () => { prompts++; return true; },
      estimate: async () => { estimates++; return { usage: 90, quota: 100 }; },
    };
    const health = createStorageHealth({ nav: { storage }, bus });
    bus.emit('save:completed', { slot: 'auto' });
    await settle();
    assert.match(saveHeaderLine({}, health.status), /Storage protected.*90% full/);
    health.dispose();
    bus.emit('save:completed', { slot: 'auto' });
    await settle();
    assert.equal(prompts, existing ? 0 : 1);
    assert.equal(estimates, 1);
  }
});

test('desktop, missing and throwing browser APIs make no durability claim', async () => {
  const bus = createBus();
  const reject = async () => { throw Error('storage blocked'); };
  const normal = { persisted: async () => false, persist: async () => false,
    estimate: async () => ({ usage: 1, quota: 2 }) };
  assert.equal(createStorageHealth({ bus, nav: { storage: normal }, shell: {} }), null);
  assert.equal(createStorageHealth({ bus, nav: {} }), null);
  for (const method of Object.keys(normal)) {
    const nav = { storage: { ...normal, [method]: reject } };
    const health = createStorageHealth({ nav, bus });
    bus.emit('save:completed', { slot: 'auto' });
    await settle();
    assert.equal(health.status, null);
    assert.doesNotMatch(saveHeaderLine({}, health.status), /Storage/);
    health.dispose();
  }
});

test('title setting, paused edit, page writers and restart persist via profile handle without altering campaigns', async t => {
  const { store, request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const priorLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem() { throw new Error('localStorage read forbidden on live page profile path'); },
      setItem() { throw new Error('localStorage write forbidden on live page profile path'); },
      removeItem() { throw new Error('localStorage remove forbidden on live page profile path'); },
    },
  });
  t.after(() => {
    installPageProfile(null, { clearMemory: true });
    if (priorLocal) Object.defineProperty(globalThis, 'localStorage', priorLocal);
    else delete globalThis.localStorage;
  });

  // 1. Seed a durable Adventure campaign before any page or settings writes.
  const seedLink = host.connect({ kind: 'campaigns' });
  const seedHost = await createSimTestHost({ initExtra: { savePort: seedLink.port } });
  const seedSave = seedHost.registry.get('save');
  assert.equal(await seedSave.saveAsync('quick'), true);
  const [campaignId] = await store.campaignIds();
  assert.ok(campaignId, 'campaign created');
  const campaignBefore = await store.campaign(campaignId).raw('quick');
  assert.ok(campaignBefore && campaignBefore.byteLength > 0);
  seedHost.dispose();
  seedLink.close();

  // 2. Title hydration + title setting edit + page persistence writers through the profile handle.
  const pagePrefs = openPageProfile(store.profile(), { gameVersion: 'test' });
  await pagePrefs.ready;
  const titleState = { settings: defaultSettings() };
  bootstrapProfileSettingsBeforeRegistry(titleState, await readTitleSettings(store.profile()));
  const player = openPlayerProfile(host, 'test');
  await player.ready;
  pagePrefs.bindHandle(host.profile(), 'test');

  titleState.settings.audio.music = 0.21;
  titleState.settings.glassPreset = 'fighter';
  const laneCopy = { settings: defaultSettings() };
  assert.equal(syncSettingToLane(titleState, { section: 'audio', key: 'music', value: 0.21 }, (s, key, val) => applyLaneSetting(laneCopy, key, val)), true);
  assert.equal(syncSettingToLane(titleState, { section: null, key: 'glassPreset', value: 'fighter' }, (s, key, val) => applyLaneSetting(laneCopy, key, val)), true);
  assert.equal(laneCopy.settings.audio.music, 0.21);
  assert.equal(laneCopy.settings.glassPreset, 'fighter');
  assert.equal(writeProfileSettingsToStorage(player, titleState.settings), true);
  // Synchronous read from hydrated profile reflects the title setting immediately.
  assert.equal(readProfileSettings(player).audio.music, 0.21);
  assert.equal(readProfileSettings(player).glassPreset, 'fighter');

  // Exercise page persistence producers: title door, Swarm door pick & stake, range licence,
  // learned line techniques, physics venues, first-run splash & missionLog trace flags.
  const titleRequests = [];
  const win = {
    location: { protocol: 'https:' },
    navigator: {},
    async fetch(url) { titleRequests.push(url); return new Response('model'); },
  };
  const doc = { hidden: false };
  const leg = createTitleContentLeg({ win, doc, profile: pagePrefs });
  leg.promote('adventure');
  rememberSwarmDoorPick({
    arenaId: 'cryo_drift',
    hullId: 'ship_atlas',
    gunDefId: 'wpn_concussion_cannon_s',
    pilotId: 'rook',
  });
  rememberSwarmStake('veteran');
  storeRangeLicence(awardRangeLicence(null, 'slalom', 22.5));
  storeLearnedLineTechniques(new Set(['sling', 'whip']));
  writePageProfileItem(STORAGE_KEYS.pageKeys.firstRunIntroSeen, '1');
  writePageProfileItem(STORAGE_KEYS.pageKeys.missionLogTraced, '1');
  const venueBus = createBus();
  const unhookVenue = installPhysicsVenueHooks(venueBus, () => ({
    state: { mode: 'flight' },
    pageProfile: pagePrefs,
  }));
  t.after(unhookVenue);
  const galleryLedger = createLedger();
  const galleryScore = scoreRun({ winTick: 120, limitTicks: 600, contacts: 2, cuts: 1 });
  recordScore(galleryLedger, 'og-a1-straight-cue', galleryScore);
  venueBus.emit('orbital-gallery:finished', { ledger: galleryLedger });

  // 3. Paused edit in a live simulation: synchronous profile update + durable commit.
  const runLink = host.connect({ kind: 'campaigns' });
  const simHost = await createSimTestHost({
    initExtra: { savePort: runLink.port, playerProfile: player.connectPlayer() },
  });
  t.after(() => { simHost.dispose(); runLink.close(); });
  simHost.state.mode = 'paused';
  simHost.state.settings.audio.music = 0.21;
  simHost.state.settings.glassPreset = 'fighter';
  simHost.state.settings.gameplay.autosaveIntervalS = 60;
  simHost.state.settings.gameplay.hitPips = false;
  assert.equal(writeProfileSettingsToStorage(player, simHost.state.settings), true);
  simHost.bus.emit('settings:changed', { section: 'gameplay', key: 'autosaveIntervalS', value: 60 });
  simHost.bus.emit('settings:changed', { section: 'gameplay', key: 'hitPips', value: false });
  assert.equal(readProfileSettings(player).gameplay.autosaveIntervalS, 60);
  assert.equal(readProfileSettings(player).gameplay.hitPips, false);

  assert.deepEqual(await player.flush(), { ok: true });
  assert.deepEqual(await pagePrefs.flush(), { ok: true });

  // 4. Restart: fresh handles on the same store hydrate every setting and page record synchronously.
  installPageProfile(null, { clearMemory: true });
  const restartedPage = openPageProfile(store.profile(), { gameVersion: 'test' });
  await restartedPage.ready;
  const restartedState = { settings: defaultSettings() };
  assert.equal(bootstrapProfileSettingsBeforeRegistry(restartedState, await readTitleSettings(store.profile())), true);
  const restartedPlayer = openPlayerProfile(host, 'test');
  await restartedPlayer.ready;
  assert.equal(restartedState.settings.audio.music, 0.21);
  assert.equal(restartedState.settings.glassPreset, 'fighter');
  assert.equal(restartedState.settings.gameplay.autosaveIntervalS, 60);
  assert.equal(restartedState.settings.gameplay.hitPips, false);
  assert.equal(readProfileSettings(restartedPlayer).gameplay.autosaveIntervalS, 60);

  assert.equal(readPageProfileItem(STORAGE_KEYS.pageKeys.lastDoor), 'adventure');
  assert.equal(readPageProfileItem(STORAGE_KEYS.pageKeys.firstRunIntroSeen), '1');
  assert.equal(readPageProfileItem(STORAGE_KEYS.pageKeys.missionLogTraced), '1');
  assert.deepEqual(lastSwarmDoorPick(), {
    arenaId: 'cryo_drift',
    hullId: 'ship_atlas',
    guns: { ship_atlas: 'wpn_concussion_cannon_s' },
    pilotId: 'rook',
  });
  assert.equal(defaultSwarmStakeId(), 'veteran');
  assert.equal(doorSwarmRoundForecast().arenaId, 'cryo_drift');
  assert.equal(doorSwarmRoundForecast().stakeId, 'veteran');
  assert.equal(rememberedSwarmPilot()?.id, 'rook');
  assert.equal(readRangeLicence().rungs.slalom.medal, 3);
  assert.deepEqual([...readLearnedLineTechniques()], ['sling', 'whip']);
  assert.equal(readPhysicsVenueRecords().gallery.best['og-a1-straight-cue'].total, galleryScore.total);

  // 5. Confirm profile handle ownership and zero mutation of Adventure campaigns or Swarm slots.
  const profileSlots = (await store.profile().list()).map(row => row.slot).sort();
  assert.ok(profileSlots.includes('settings'));
  assert.ok(profileSlots.includes(PAGE_PROFILE_SLOT));
  assert.deepEqual(await store.swarm().list(), []);
  assert.deepEqual(await store.campaignIds(), [campaignId]);
  assert.deepEqual(await store.campaign(campaignId).raw('quick'), campaignBefore);
});

test('quota refusal reports through storageHealth, preserves incumbent profile and campaign, and recovers on retry', async t => {
  const { store, request } = await campaignStore(t);
  let full = false;
  const { host } = saveWriterHarness(t, {
    transport: call => {
      if (full && call.op === 'write') {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      return request(call);
    },
  });
  t.after(() => installPageProfile(null, { clearMemory: true }));

  // Seed campaign + initial profile records.
  const link = host.connect({ kind: 'campaigns' });
  const simHost = await createSimTestHost({ initExtra: { savePort: link.port } });
  assert.equal(await simHost.registry.get('save').saveAsync('quick'), true);
  const [campaignId] = await store.campaignIds();
  const campaignBefore = await store.campaign(campaignId).raw('quick');
  simHost.dispose();
  link.close();

  const bus = createBus();
  let prompts = 0;
  const navStorage = {
    persisted: async () => false,
    persist: async () => { prompts++; return false; },
    estimate: async () => ({ usage: 96, quota: 100 }),
  };
  const health = createStorageHealth({ nav: { storage: navStorage }, bus });
  t.after(() => health.dispose());
  const toasts = [];
  const healthUpdates = [];
  bus.on('toast', item => toasts.push(item));
  bus.on('storage:health', item => healthUpdates.push(item));

  const onError = source => (error, info) => {
    if (isQuotaFailure(error) || info?.quota) {
      reportStorageQuotaFailure({ bus, health, error, source, slot: info?.slot ?? source });
    }
  };
  const player = openPlayerProfile(host, 'test');
  player.onWriteError = onError('profile');
  await player.ready;
  const pagePrefs = openPageProfile(host.profile(), {
    gameVersion: 'test',
    onWriteError: onError('page'),
  });
  await pagePrefs.ready;

  const settings = defaultSettings();
  settings.audio.music = 0.4;
  writeProfileSettingsToStorage(player, settings);
  rememberSwarmStake('exhibition');
  assert.deepEqual(await player.flush(), { ok: true });
  assert.deepEqual(await pagePrefs.flush(), { ok: true });
  const settingsGen1 = (await store.profile().read('settings')).header.generation;
  const pageGen1 = (await store.profile().read(PAGE_PROFILE_SLOT)).header.generation;

  // Trigger quota refusal on both settings and page writes.
  full = true;
  settings.audio.music = 0.9;
  writeProfileSettingsToStorage(player, settings);
  rememberSwarmStake('veteran');
  const playerFail = await player.flush();
  const pageFail = await pagePrefs.flush();
  await settle();

  assert.equal(playerFail.ok, false);
  assert.equal(pageFail.ok, false);
  assert.equal(pageFail.quota, true);
  assert.equal(prompts, 0, 'quota refusal must not prompt for browser storage permission');
  assert.equal(health.lastQuotaFailure?.reason, 'quota');
  assert.equal(health.status?.quotaExceeded, true);
  assert.match(saveHeaderLine({}, health.status), /100% full/);
  assert.equal(toasts.length, 1, 'quota warning toast is emitted once per episode');
  assert.match(toasts[0].text, /Storage is full/);
  assert.equal(healthUpdates.length >= 1, true);
  // Incumbent files and Adventure campaign stay intact.
  assert.equal((await store.profile().read('settings')).header.generation, settingsGen1);
  assert.equal((await store.profile().read(PAGE_PROFILE_SLOT)).header.generation, pageGen1);
  assert.deepEqual(await store.campaign(campaignId).raw('quick'), campaignBefore);

  // Desktop / no-navigator.storage fallback still reports quota cleanly without throwing.
  const desktopBus = createBus();
  const desktopToasts = [];
  desktopBus.on('toast', item => desktopToasts.push(item));
  assert.equal(reportStorageQuotaFailure({
    bus: desktopBus, health: null, error: new Error('ENOSPC: no space left on device'), source: 'page',
  }), true);
  assert.equal(desktopToasts.length, 1);
  assert.match(desktopToasts[0].text, /Storage is full/);

  // Free space: retry commits pending dirty profile + page writes and clears quota status.
  full = false;
  assert.deepEqual(await player.flush(), { ok: true });
  assert.deepEqual(await pagePrefs.flush(), { ok: true });
  assert.equal((await store.profile().read('settings')).header.generation, settingsGen1 + 1);
  assert.equal((await store.profile().read(PAGE_PROFILE_SLOT)).header.generation, pageGen1 + 1);
  assert.deepEqual(await store.campaign(campaignId).raw('quick'), campaignBefore);
  bus.emit('save:completed', { slot: 'quick' });
  await settle();
  assert.equal(health.lastQuotaFailure, null);
  assert.equal(health.status?.quotaExceeded, undefined);
});

test('the browser save route keeps a disk-full refusal recognisable to storageHealth', async t => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-quota-route-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { route } = createSaveFileHost(root, {
    afterStep(step) {
      if (step === 'write') throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    },
  });
  const bytes = await encodeSfs({
    kind: 'profile', campaignId: null, schema: 1, gameVersion: 'test',
    savedAt: new Date(0).toISOString(), generation: 1, playtime: 0, card: { name: 'page-prefs' },
  }, new TextEncoder().encode('{}'));
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ op: 'write', kind: 'profile', campaignId: null, slot: 'page-prefs' })) {
    query.set(key, JSON.stringify(value));
  }
  const req = {
    method: 'POST', url: '/__spaceface_saves?' + query.toString(),
    headers: { 'content-type': 'application/octet-stream' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(bytes); },
  };
  const out = {
    status: 0, body: '',
    setHeader() {}, writeHead(status) { this.status = status; }, end(body) { this.body = String(body ?? ''); },
  };
  await route.handle(req, out);
  assert.equal(out.status, 400);
  assert.match(out.body, /quota/i);
  assert.equal(isQuotaFailure(new Error(out.body)), true);
});

test('page-originated settings replay to the worker as presentation-only so the page write is not clobbered', () => {
  const events = [];
  const bus = { emit(type, payload) { events.push({ type, payload }); } };
  const payload = { section: 'controls', key: 'touch', value: { scale: 1.25, layout: 'lefty' } };
  applySimCommandEnvelope({ t: 'bus', p: { emit: 'settings:changed', payload } },
    { state: { settings: {} }, bus });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'settings:changed');
  assert.equal(events[0].payload.persist, false);
  assert.deepEqual(events[0].payload.value, payload.value);
  assert.equal('persist' in payload, false, 'the wire payload is not mutated');
  applySimCommandEnvelope({ t: 'bus', p: { emit: 'settings:changed',
    payload: { section: 'audio', key: null, persist: false, source: 'save-load' } } },
  { state: { settings: {} }, bus });
  assert.equal(events[1].payload.persist, false);
  assert.equal(events[1].payload.source, 'save-load');
});

test('ephemeral tab diagnostics stay distinct from profile storage and legacy page keys import once', async t => {
  const { store } = await campaignStore(t);
  t.after(() => installPageProfile(null, { clearMemory: true }));

  const pageKeySet = new Set(Object.values(STORAGE_KEYS.pageKeys));
  const tabKeySet = new Set(Object.values(STORAGE_KEYS.ephemeralTabKeys));
  for (const key of tabKeySet) {
    assert.equal(pageKeySet.has(key), false, `${key} stays out of durable pageKeys`);
  }

  // Legacy localStorage keys import once on first open and never re-import on a temporary store.
  const legacyMap = new Map([
    [STORAGE_KEYS.pageKeys.lastDoor, 'adventure'],
    [STORAGE_KEYS.pageKeys.swarmLastStake, 'contender'],
    [STORAGE_KEYS.ephemeralTabKeys.workerRestart, '{"attempts":1}'],
    ['sf.save.quick', '{"ignored":true}'],
  ]);
  const legacyStorage = {
    getItem: key => (legacyMap.has(key) ? legacyMap.get(key) : null),
    setItem() { throw new Error('must never write back to legacy localStorage'); },
  };
  const imported = openPageProfile(store.profile(), {
    gameVersion: 'test',
    legacyStorage,
    origin: 'https://play.example',
  });
  await imported.ready;
  assert.equal(imported.getItem(STORAGE_KEYS.pageKeys.lastDoor), 'adventure');
  assert.equal(imported.getItem(STORAGE_KEYS.pageKeys.swarmLastStake), 'contender');
  assert.equal(imported.getItem(STORAGE_KEYS.ephemeralTabKeys.workerRestart), null);
  assert.equal(imported.getItem('sf.save.quick'), null);

  // Page profile rejects ephemeral tab keys, Adventure slots, Swarm slots and settings key.
  for (const forbidden of [
    ...tabKeySet,
    STORAGE_KEYS.profileKey,
    STORAGE_KEYS.achievementsKey,
    STORAGE_KEYS.crucibleMetaKey,
    STORAGE_KEYS.crucibleResumeKey,
    'sf.save.quick',
    'sf.recovery.auto',
  ]) {
    assert.throws(() => imported.setItem(forbidden, '1'), /Invalid page profile key/, forbidden);
  }

  // Ephemeral tab diagnostics stay on sessionStorage and never touch profile or campaign stores.
  const tabMap = new Map();
  const sessionStorage = {
    getItem: key => (tabMap.has(key) ? tabMap.get(key) : null),
    setItem: (key, value) => tabMap.set(key, String(value)),
    removeItem: key => tabMap.delete(key),
  };
  const priorWin = globalThis.window;
  globalThis.window = { sessionStorage, setTimeout: () => 1, clearTimeout() {}, location: { reload() {} } };
  try {
    recordWorkerStop({ meta: { version: 'test', seed: 1 }, tick: 42 }, 'heartbeat');
    assert.ok(tabMap.has(WORKER_LAST_STOP_KEY));
    const restart = createWorkerRestartSession(globalThis.window);
    assert.equal(restart.restart({ slot: 'quick' }, () => {}), true);
    assert.ok(tabMap.has(STORAGE_KEYS.ephemeralTabKeys.workerRestart));
    restart.cancelReload();
    assert.equal(presentStartupFailure({ storage: sessionStorage, reload: () => {}, setTimer: () => {} }), 'retrying');
    assert.ok(tabMap.has(STARTUP_RETRY_KEY));
    const journalBus = createBus();
    const journal = installStartupJournal({ bus: journalBus, state: { mode: 'menu' }, host: { sessionStorage } });
    assert.ok(tabMap.has(STARTUP_JOURNAL_KEY));
    journal.dispose();
  } finally {
    if (priorWin === undefined) delete globalThis.window;
    else globalThis.window = priorWin;
  }

  assert.deepEqual((await store.profile().list()).map(row => row.slot), [PAGE_PROFILE_SLOT]);
  assert.deepEqual(await store.campaignIds(), []);
  assert.deepEqual(await store.swarm().list(), []);

  // Source contract: none of the migrated page writers call localStorage.setItem.
  const stripComments = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  for (const rel of [
    'src/ui/crucibleLaunch.js',
    'src/ui/screens/newGame.js',
    'src/ui/screens/missionLog.js',
    'src/ui/physicsVenues.js',
    'src/ui/rangeLicence.js',
    'src/ui/swarmJuiceHud.js',
    'src/ui/titleEntry.js',
  ]) {
    const src = stripComments(fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'));
    assert.doesNotMatch(src, /\blocalStorage\s*\.\s*setItem\b/, `${rel} must not call localStorage.setItem`);
  }
});
