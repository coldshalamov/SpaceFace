// A read that failed, or a file that is damaged, must not cost the player what was
// saved before or what they do next.
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { applyQualityPreset } from '../src/core/videoSettingsDefaults.js';
import { defaultSettings } from '../src/core/defaultSettings.js';
import { readProfileSettings } from '../src/core/graphicsProfileBootstrap.js';
import { writeProfileSettingsToStorage } from '../src/save/profileSettings.js';
import { sanitizeRestoredSettings } from '../src/save/sanitize.js';
import { openPlayerProfile, readTitleSettings } from '../src/save/store/playerProfile.js';
import { createSaveFileStore, openPageProfile, PAGE_PROFILE_SLOT } from '../src/save/store/saveFileStore.js';
import { scrapBalance } from '../src/data/swarmScrap.js';
import KEYS from '../src/save/storageKeys.json' with { type: 'json' };
import { emptyCrucibleProfile, loadCrucibleMeta, mergeCrucibleProfiles, saveCrucibleMeta } from '../src/systems/survivalRecords.js';

const merge = { crucible: mergeCrucibleProfiles };

async function reopen(store) {
  const profile = openPlayerProfile(store, 'test', merge);
  await profile.ready;
  return profile;
}

// Fail the first `times` reads of these records with the store's own timeout message.
function slowReads(request, slots, times = 1) {
  const missed = {};
  return createSaveFileStore(async msg => {
    if (msg.op === 'read' && slots.includes(msg.slot) && (missed[msg.slot] = (missed[msg.slot] ?? 0) + 1) <= times)
      throw new Error('Player record read timed out');
    return request(msg);
  });
}

function chosenSettings() {
  const settings = defaultSettings();
  settings.uiScale = 1.4;
  settings.audio.music = 0.9;
  settings.video.brightness = 1.2;
  settings.video.resolution = 1080;
  settings.controls.bindings = { boost: ['KeyB'] };
  settings.controls.touch = { enabled: false };
  settings.accessibility.captions = true;
  settings.gameplay.lightSwarm = true;
  settings.completedFirstHour = true;
  return settings;
}

async function saveSettings(store, settings) {
  const profile = await reopen(store);
  writeProfileSettingsToStorage(profile, settings);
  assert.deepEqual(await profile.flush(), { ok: true });
}

function assertChoicesKept(saved) {
  assert.equal(saved.uiScale, 1.4);
  assert.equal(saved.audio.music, 0.9);
  assert.equal(saved.video.brightness, 1.2);
  assert.equal(saved.video.resolution, 1080);
  assert.deepEqual(saved.controls.bindings, { boost: ['KeyB'] });
  assert.equal(saved.controls.touch.enabled, false);
  assert.equal(saved.accessibility.captions, true);
  assert.equal(saved.gameplay.lightSwarm, true);
  assert.equal(saved.completedFirstHour, true);
}

for (const [name, times] of [['once', 1], ['twice', 2]]) {
  test('settings missed ' + name + ' at startup keep every stored choice when others change', async t => {
    const { root, request, store } = await campaignStore(t);
    await saveSettings(store, chosenSettings());
    const profile = openPlayerProfile(slowReads(request, ['settings'], times), 'test', merge);
    await profile.ready;
    assert.equal(profile.getItem(KEYS.profileKey), null);

    // The game runs on defaults and picks a picture for the GPU by itself.
    const live = defaultSettings();
    applyQualityPreset(live, 'low');
    live.video.firstRunPresetChosen = true;
    writeProfileSettingsToStorage(profile, live);
    live.audio.sfx = 0.2;
    live.gameplay.gameSpeed = 0.8;
    writeProfileSettingsToStorage(profile, live);
    assert.deepEqual(await profile.flush(), { ok: true });
    // The worker saves its own copy, which never had the automatic picture.
    const worker = sanitizeRestoredSettings(defaultSettings());
    worker.audio.sfx = 0.2;
    worker.gameplay.gameSpeed = 0.8;
    writeProfileSettingsToStorage(profile, worker);
    assert.deepEqual(await profile.flush(), { ok: true });

    let saved = readProfileSettings(await reopen(store));
    assertChoicesKept(saved);
    assert.equal(saved.audio.sfx, 0.2);
    assert.equal(saved.gameplay.gameSpeed, 0.8);

    // Changing one back to its default is still the player's latest choice.
    live.audio.sfx = defaultSettings().audio.sfx;
    writeProfileSettingsToStorage(profile, live);
    assert.deepEqual(await profile.flush(), { ok: true });
    saved = readProfileSettings(await reopen(store));
    assertChoicesKept(saved);
    assert.equal(saved.audio.sfx, defaultSettings().audio.sfx);
    assert.deepEqual((await readdir(join(root, 'profile'))).sort(), ['settings.bak', 'settings.sfs']);
  });
}

test('a title that missed the settings does not write its defaults over them', async t => {
  const { request, store } = await campaignStore(t);
  await saveSettings(store, chosenSettings());
  assert.equal(await readTitleSettings(slowReads(request, ['settings']).profile()), null);
  const profile = await reopen(store);
  const live = defaultSettings();
  live.audio.sfx = 0.2;
  writeProfileSettingsToStorage(profile, live);
  assert.deepEqual(await profile.flush(), { ok: true });
  const saved = readProfileSettings(await reopen(store));
  assertChoicesKept(saved);
  assert.equal(saved.audio.sfx, 0.2);
});

test('a missed read never trades the best Swarm build or taught tells for a lesser run', async t => {
  const { request, store } = await campaignStore(t);
  const best = { name: 'Long Haul', score: 9000, ranks: { hook: 3, brass: 1 }, pending: false };
  await saveSettings(store, { ...chosenSettings(), bestSwarmBuild: best, tellsAnswered: { FLYBY: 2, RAM: 1 } });
  const profile = openPlayerProfile(slowReads(request, ['settings']), 'test', merge);
  await profile.ready;
  const live = defaultSettings();
  live.bestSwarmBuild = { name: 'First Try', score: 100, ranks: { hook: 1, spark: 2 }, pending: true };
  live.tellsAnswered = { FLYBY: 1, HOOK: 1 };
  writeProfileSettingsToStorage(profile, live);
  assert.deepEqual(await profile.flush(), { ok: true });
  let saved = readProfileSettings(await reopen(store));
  assertChoicesKept(saved);
  assert.deepEqual(saved.bestSwarmBuild, best);
  assert.deepEqual(saved.tellsAnswered, { FLYBY: 2, RAM: 1, HOOK: 1 });
  live.bestSwarmBuild = { name: 'Better', score: 9500, ranks: { spark: 4 }, pending: true };
  writeProfileSettingsToStorage(profile, live);
  assert.deepEqual(await profile.flush(), { ok: true });
  saved = readProfileSettings(await reopen(store));
  assert.deepEqual(saved.bestSwarmBuild, live.bestSwarmBuild);
});

const garbage = new Uint8Array(200).fill(7);

async function damage(root, folder, slot) {
  for (const suffix of ['.sfs', '.bak']) await writeFile(join(root, folder, slot + suffix), garbage);
}

async function keptCopies(root, folder) {
  const names = (await readdir(join(root, folder))).filter(name => name.includes('.damaged-'));
  for (const name of names) assert.deepEqual(new Uint8Array(await readFile(join(root, folder, name))), garbage);
  return names.map(name => name.replace(/\d+$/, '')).sort();
}

test('damaged settings start again through the page writer and the damaged bytes are kept', async t => {
  const { root, request, store } = await campaignStore(t);
  await saveSettings(store, chosenSettings());
  await damage(root, 'profile', 'settings');
  const { host } = saveWriterHarness(t, { transport: async msg => {
    // Electron reports a host error with the channel in front.
    try { return await request(msg); }
    catch (error) { throw new Error("Error invoking remote method 'spaceface:save-file': Error: " + error.message); }
  } });
  const profile = openPlayerProfile(host, 'test', merge);
  await profile.ready;
  assert.equal(profile.failures.size, 1, 'the page can still say the settings were lost');
  const live = defaultSettings();
  live.audio.music = 0.1;
  writeProfileSettingsToStorage(profile, live);
  assert.deepEqual(await profile.flush(), { ok: true });
  assert.equal(profile.failures.size, 0);
  assert.equal(readProfileSettings(await reopen(store)).audio.music, 0.1);
  assert.deepEqual(await keptCopies(root, 'profile'), ['settings.bak.damaged-', 'settings.sfs.damaged-']);
  assert.deepEqual((await store.profile().list()).map(row => row.slot), ['settings']);
});

test('settings damaged while the game is open are written again in full', async t => {
  const { root, store } = await campaignStore(t);
  await saveSettings(store, chosenSettings());
  const profile = await reopen(store);
  await damage(root, 'profile', 'settings');
  const live = chosenSettings();
  live.audio.sfx = 0.3;
  writeProfileSettingsToStorage(profile, live);
  assert.deepEqual(await profile.flush(), { ok: true });
  const saved = readProfileSettings(await reopen(store));
  assertChoicesKept(saved);
  assert.equal(saved.audio.sfx, 0.3);
});

test('damaged preferences accept new choices, at startup and mid-session', async t => {
  const { root, store } = await campaignStore(t);
  const options = { install: false, legacyStorage: null, origin: 'test' };
  const seed = openPageProfile(store.profile(), options);
  seed.setItem(KEYS.pageKeys.lastDoor, 'swarm');
  assert.deepEqual(await seed.flush(), { ok: true });

  await damage(root, 'profile', PAGE_PROFILE_SLOT);
  seed.setItem(KEYS.pageKeys.swarmLastStake, 'veteran');
  assert.deepEqual(await seed.flush(), { ok: true });
  let next = openPageProfile(store.profile(), options);
  assert.equal((await next.ready)[KEYS.pageKeys.lastDoor], 'swarm');

  await damage(root, 'profile', PAGE_PROFILE_SLOT);
  next = openPageProfile(store.profile(), options);
  await next.ready;
  assert.match(next.lastError.message, /Damaged save$/);
  next.setItem(KEYS.pageKeys.lastDoor, 'adventure');
  assert.deepEqual(await next.flush(), { ok: true });
  next = openPageProfile(store.profile(), options);
  assert.deepEqual(await next.ready, { [KEYS.pageKeys.lastDoor]: 'adventure' });
  assert.equal((await keptCopies(root, 'profile')).length, 4);
});

function swarmProfile(bounty, ownedHulls, runsStarted) {
  const bag = emptyCrucibleProfile();
  Object.assign(bag.hangar, { bounty, ownedHulls });
  bag.scrap = { earned: 1000, paid: { hull: [400] }, settled: ['run:old'] };
  bag.runsStarted = runsStarted;
  return bag;
}

for (const missed of [['meta'], ['crucible'], ['meta', 'crucible']]) {
  test('Swarm progress survives a missed read of ' + missed.join(' and '), async t => {
    const { request, store } = await campaignStore(t);
    const first = await reopen(store);
    const old = swarmProfile(500, ['ship_kestrel'], 4);
    old.records.lifetime.bestScore = 900;
    saveCrucibleMeta(old, first);
    assert.deepEqual(await first.flush(), { ok: true });

    const profile = openPlayerProfile(slowReads(request, missed), 'test', merge);
    await profile.ready;
    const bag = loadCrucibleMeta(profile);
    const held = scrapBalance(bag);
    bag.scrap.earned += 60;
    assert.equal(scrapBalance(bag), held + 60);
    bag.records.lifetime.runs = 1;
    saveCrucibleMeta(bag, profile);
    assert.deepEqual(await profile.flush(), { ok: true });
    for (const view of [profile, await reopen(store)]) {
      const saved = loadCrucibleMeta(view);
      assert.equal(saved.scrap.earned, 1060);
      assert.equal(scrapBalance(saved), 500 + 400 + 660, 'old wallet, old ship, and what is left of the Scrap');
      assert.deepEqual(saved.scrap.paid, { hull: [400] });
      assert.ok(saved.hangar.ownedHulls.includes('ship_kestrel'));
      assert.equal(saved.runsStarted, 4);
      assert.equal(saved.records.lifetime.bestScore, 900);
      assert.equal(saved.records.lifetime.runs, 1);
    }
  });
}

test('a wallet missed at startup comes back without waiting for a write', async t => {
  const { request, store } = await campaignStore(t);
  const first = await reopen(store);
  saveCrucibleMeta(swarmProfile(500, [], 1), first);
  assert.deepEqual(await first.flush(), { ok: true });
  const profile = openPlayerProfile(slowReads(request, ['meta']), 'test', merge);
  await profile.ready;
  assert.equal(loadCrucibleMeta(profile).hangar.bounty, 0);
  assert.deepEqual(await profile.flush(), { ok: true });
  assert.equal(loadCrucibleMeta(profile).hangar.bounty, 500);
  assert.equal(profile.failures.size, 0);
});

test('a missed Swarm checkpoint is never replaced by a run started without it', async t => {
  const { request, store } = await campaignStore(t);
  const first = await reopen(store);
  const old = JSON.stringify({ data: { wave: 9 } });
  first.setItem(KEYS.crucibleResumeKey, old);
  assert.deepEqual(await first.flush(), { ok: true });
  const profile = openPlayerProfile(slowReads(request, ['resume']), 'test', merge);
  await profile.ready;
  profile.setItem(KEYS.crucibleResumeKey, JSON.stringify({ data: { wave: 2 } }));
  assert.equal((await profile.flush()).ok, false);
  profile.setItem(KEYS.crucibleResumeKey, JSON.stringify({ data: { wave: 3 } }));
  await profile.flush();
  assert.equal((await reopen(store)).getItem(KEYS.crucibleResumeKey), old);
});

test('a damaged wallet is left alone and does not stop Swarm records saving', async t => {
  const { root, store } = await campaignStore(t);
  const first = await reopen(store);
  saveCrucibleMeta(swarmProfile(500, [], 1), first);
  assert.deepEqual(await first.flush(), { ok: true });
  await damage(root, 'swarm', 'meta');
  const profile = await reopen(store);
  const bag = loadCrucibleMeta(profile);
  bag.records.lifetime.bestScore = 1200;
  saveCrucibleMeta(bag, profile);
  assert.equal((await profile.flush()).reason, 'Damaged save');
  assert.equal(loadCrucibleMeta(await reopen(store)).records.lifetime.bestScore, 1200);
  assert.deepEqual((await readdir(join(root, 'swarm'))).sort(), ['meta.bak', 'meta.sfs']);
  for (const name of ['meta.bak', 'meta.sfs'])
    assert.deepEqual(new Uint8Array(await readFile(join(root, 'swarm', name))), garbage);
});

test('a readable backup is never set aside', async t => {
  const { root, store } = await campaignStore(t);
  await saveSettings(store, defaultSettings());
  await saveSettings(store, chosenSettings());
  await writeFile(join(root, 'profile', 'settings.sfs'), garbage);
  await assert.rejects(store.profile().write('settings', { kind: 'profile', campaignId: null, schema: 1,
    gameVersion: 'test', savedAt: 0, generation: 1, playtime: 0, card: {} }, new Uint8Array([1]), null),
  /Save generation changed$/);
  assert.deepEqual((await readdir(join(root, 'profile'))).sort(), ['settings.bak', 'settings.sfs']);
});
