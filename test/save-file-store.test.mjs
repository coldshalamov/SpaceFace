import test from 'node:test';
import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { createGameServer } from '../scripts/lib/gameServer.cjs';
import { createSaveFileHost, browserSaveRoots } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore, SAVE_ROUTE } from '../src/save/store/saveFileStore.js';
import { listCampaignSlots, notifyCampaignChange } from '../src/save/saveSlots.js';
import { encodeSfs } from '../src/save/store/sfsCodec.js';
import { openRacingProfile } from '../src/save/store/racingProfile.js';
import { stageRacingSnapshot, racingStorage, racingSnapshot, installRacingProfile, applyRacingOp } from '../src/save/store/racingStorage.js';
import { simLaneQuitShortcut } from '../src/core/simLaneLaunchWait.js';
import { rememberRaceRecord, readRaceRecords, raceRecordKey } from '../src/systems/racingSteer.js';
import { observeRacingGhost, listRacingGhosts, clearRacingGhostByKey } from '../src/systems/racingGhosts.js';

async function sandbox(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'sf-sfs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const header = (generation, schema = 1) => ({
  kind: 'profile', campaignId: null, gameVersion: 'test', schema,
  savedAt: '2026-12-14T22:00:00Z', generation, playtime: 0, card: { name: 'Pilot' },
});
const bytes = n => new Uint8Array([0, n, 255]);
const disk = (root, options) => createSaveFileStore(createSaveFileHost(root, options).request);
const flight = (campaignId, generation) => ({ ...header(generation), kind: 'campaign', campaignId });

function legacyStore(records = {}) {
  const map = new Map();
  const storage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  for (const [key, time] of Object.entries(records)) rememberRaceRecord(storage, key, time);
  return storage;
}

function flakyProfile(root, failures) {
  const host = createSaveFileHost(root);
  const calls = [];
  const profile = createSaveFileStore(message => {
    calls.push(message.op);
    if (failures[message.op] > 0) {
      failures[message.op]--;
      throw new Error('Save I/O failed');
    }
    return host.request(message);
  }).profile();
  return { profile, calls };
}

function finishRace(storage, elapsed = 0.1) {
  const params = { courseId: 'course', racingContractId: 'trial', raceStartSimS: 0,
    gates: [{ x: 0, z: 0 }, { x: 10, z: 0 }], laps: 1 };
  const player = { alive: true, pos: { x: 0, z: 0 }, rot: 0, mass: 10 };
  const state = { simTime: 0, playerId: 1, entities: new Map([[1, player]]) };
  observeRacingGhost(params, player, state, { storage, events: [{ lap: 0, gateIndex: 0, elapsedS: 0 }] });
  player.pos.x = 10;
  state.simTime = elapsed;
  params.raceClean = true;
  const { tape } = observeRacingGhost(params, player, state, { storage, finish: true,
    events: [{ lap: 0, gateIndex: 1, elapsedS: elapsed, finished: true }] });
  const key = raceRecordKey(params, tape.meta.category);
  rememberRaceRecord(storage, key, elapsed);
  return key;
}

test('plain server.js mounts a disposable save route without touching player data', async t => {
  const root = await sandbox(t);
  const temp = await mkdtemp(path.join(root, 'temp-'));
  const home = path.join(root, 'player');
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const env = { ...process.env, PORT: String(port), SPACEFACE_DEV_SIM_WORKER_BUNDLE: '0',
    SPACEFACE_USER_CONTENT_DIR: '', TEMP: temp, TMP: temp, TMPDIR: temp,
    APPDATA: home, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home };
  delete env.SPACEFACE_PLAYER_STORE_DIR;
  // A normal exit runs cleanup on Windows too, where child.kill() forcibly terminates Node.
  const child = fork('server.js', [], { env, silent: true, windowsHide: true, timeout: 15000,
    execArgv: ['--import=data:text/javascript,process.once("disconnect",()=>process.exit(0))'] });
  const exited = once(child, 'exit');
  try {
    const [output] = await Promise.race([once(child.stdout, 'data'), exited]);
    assert.match(String(output), /server running/);
    const origin = 'http://127.0.0.1:' + port;
    const fetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, init) => fetch(new URL(url, origin), init));
    globalThis.location = new URL(origin);
    t.after(() => { delete globalThis.location; });
    const legacy = legacyStore({ realBest: 42 });
    const page = openRacingProfile(createSaveFileStore().profile(), 'test', legacy);
    await page.ready;
    assert.equal(legacy.getItem(imported), null, 'leave this origin available to the player launch');
    rememberRaceRecord(page, 'practice', 28);
    assert.deepEqual(await page.flush(), { ok: true });
    assert.equal((await readdir(root)).includes('player'), false);
    const dirs = await readdir(temp);
    assert.equal(dirs.length, 1);
    const stored = openRacingProfile(disk(path.join(temp, dirs[0], 'saves')).profile(), 'test');
    await stored.ready;
    assert.deepEqual(readRaceRecords(stored), { practice: 28 });
  } finally {
    if (child.connected) child.disconnect();
    await exited;
  }
  assert.deepEqual(await readdir(temp), []);
});

const imported = 'spaceface.racingImported.v1';

test('each origin merges its bests without bringing back an unchanged deleted ghost', async t => {
  const root = await sandbox(t);
  const file = disk(root).profile();
  const desktop = legacyStore({ home: 41, away: 60 });
  const key = finishRace(desktop);
  await openRacingProfile(file, 'test', desktop).ready;
  const browser = legacyStore({ home: 45, away: 55, newCourse: 30 });
  finishRace(browser, 0.08);
  const page = openRacingProfile(file, 'test', browser);
  await page.ready;
  assert.deepEqual(readRaceRecords(page), { home: 41, away: 55, newCourse: 30, [key]: 0.08 });
  assert.equal(listRacingGhosts(page)[0].elapsedS, 0.08);
  assert.ok(browser.getItem(imported));
  assert.ok(clearRacingGhostByKey(page, key).ok);
  assert.deepEqual(await page.flush(), { ok: true });
  const reload = openRacingProfile(file, 'test', browser);
  await reload.ready;
  assert.deepEqual(listRacingGhosts(reload), []);
  assert.equal((await file.read('racing')).header.generation, 3);
});

test('pinned Play improvements after import commit once and only a faster tape replaces a deleted ghost', async t => {
  const root = await sandbox(t);
  const { profile, calls } = flakyProfile(root, {});
  const legacy = legacyStore({ home: 41 });
  const key = finishRace(legacy);
  const page = openRacingProfile(profile, 'test', legacy);
  await page.ready;
  assert.deepEqual(JSON.parse(legacy.getItem(imported)), {
    records: { home: 41, [key]: 0.1 }, ghosts: { [key]: 0.1 },
  });
  assert.ok(clearRacingGhostByKey(page, key).ok);
  rememberRaceRecord(page, 'home', 35);
  await page.flush();

  rememberRaceRecord(legacy, 'away', 22);
  const changed = openRacingProfile(profile, 'test', legacy);
  await changed.ready;
  assert.deepEqual(listRacingGhosts(changed), [], 'a new record must not replay an old tape');
  clearRacingGhostByKey(legacy, key);
  finishRace(legacy, 0.12);
  const slower = openRacingProfile(profile, 'test', legacy);
  await slower.ready;
  assert.deepEqual(listRacingGhosts(slower), [], 'a slower replacement must not undo the deletion');

  rememberRaceRecord(legacy, 'home', 39);
  finishRace(legacy, 0.08);
  calls.length = 0;
  const improved = openRacingProfile(profile, 'test', legacy);
  await improved.ready;
  assert.deepEqual(calls, ['read', 'write']);
  assert.deepEqual(readRaceRecords(improved), { home: 35, away: 22, [key]: 0.08 });
  assert.equal(listRacingGhosts(improved)[0].elapsedS, 0.08);
  const marker = JSON.parse(legacy.getItem(imported));
  assert.deepEqual(marker, { records: { home: 39, away: 22, [key]: 0.08 }, ghosts: { [key]: 0.08 } });

  const writes = t.mock.method(legacy, 'setItem');
  const reload = openRacingProfile(profile, 'test', legacy);
  await reload.ready;
  assert.deepEqual(calls, ['read', 'write', 'read']);
  assert.equal(writes.mock.callCount(), 0);
  assert.equal(readRaceRecords(reload)[key], 0.08);
  assert.equal(listRacingGhosts(reload)[0].elapsedS, 0.08);
});

test('clearing a Play ghost removes its matching file copy but keeps the time to beat', async t => {
  const root = await sandbox(t);
  const file = disk(root).profile();
  const legacy = legacyStore();
  const key = finishRace(legacy);
  await openRacingProfile(file, 'test', legacy).ready;
  legacy.setItem('spaceface.racingGhosts.v1', '{"version":1,"tapes":[{}]}');
  const damaged = openRacingProfile(file, 'test', legacy);
  await damaged.ready;
  assert.equal(listRacingGhosts(damaged)[0].key, key, 'a rejected collection is not a deletion');
  assert.ok(clearRacingGhostByKey(legacy, key).ok);
  const cleared = openRacingProfile(file, 'test', legacy);
  await cleared.ready;
  assert.deepEqual(listRacingGhosts(cleared), []);
  assert.equal(readRaceRecords(cleared)[key], 0.1);
  finishRace(legacy, 0.12);
  const slower = openRacingProfile(file, 'test', legacy);
  await slower.ready;
  assert.deepEqual(listRacingGhosts(slower), []);
  finishRace(legacy, 0.09);
  const faster = openRacingProfile(file, 'test', legacy);
  await faster.ready;
  assert.equal(listRacingGhosts(faster)[0].elapsedS, 0.09);
});

test('the old flag gets one merge and the marker advances only for committed Play results', async t => {
  const root = await sandbox(t);
  const failures = {};
  const { profile, calls } = flakyProfile(root, failures);
  const legacy = legacyStore({ home: 45 });
  await openRacingProfile(profile, 'test', legacy).ready;
  legacy.setItem(imported, '1');
  const key = finishRace(legacy);
  failures.write = 1;
  const page = openRacingProfile(profile, 'test', legacy);
  await page.ready;
  assert.equal(legacy.getItem(imported), '1');
  finishRace(legacy, 0.09);
  assert.deepEqual(await page.flush(), { ok: true });
  assert.equal(JSON.parse(legacy.getItem(imported)).ghosts[key], 0.1);
  const reload = openRacingProfile(profile, 'test', legacy);
  await reload.ready;
  assert.equal(listRacingGhosts(reload)[0].elapsedS, 0.09);
  assert.deepEqual(calls, ['read', 'write', 'read', 'write', 'write', 'read', 'write']);
});

test('a racing flush failure stops quit before achievements prepare', async t => {
  const root = await sandbox(t);
  const failures = { write: Infinity };
  const { profile } = flakyProfile(root, failures);
  const racingProfile = openRacingProfile(profile, 'test', legacyStore({ home: 41 }));
  await racingProfile.ready;
  const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const registration = source.match(/window\.spacefaceShell\?\.onPrepareQuit\?\.\(async[\s\S]*?\n    \}\);/);
  assert.ok(registration);
  const owner = { prepareForQuit: () => ({ ok: true }) };
  const achievements = { prepareForQuit: t.mock.fn(() => ({ ok: true })) };
  let quit;
  runInNewContext(registration[0], {
    window: { spacefaceShell: { onPrepareQuit: fn => { quit = fn; } } },
    simLaneQuitShortcut, simLaneRuntime: { runner: { isClosed: () => false } }, simulation: { readyOk: true },
    ctx: { registry: new Map([['save', owner]]), achievements }, racingProfile,
  });
  assert.deepEqual(await quit(), { ok: false, reason: 'Save I/O failed' });
  assert.equal(achievements.prepareForQuit.mock.callCount(), 0);
  failures.write = 0;
  assert.deepEqual(await quit(), { ok: true });
  assert.equal(achievements.prepareForQuit.mock.callCount(), 1);
  const reopened = openRacingProfile(disk(root).profile(), 'test', legacyStore());
  await reopened.ready;
  assert.equal(readRaceRecords(reopened).home, 41, 'the retry committed the pending result to disk');
});

test('a failed startup read blocks race writes until a successful reopen merges the finish', async t => {
  const root = await sandbox(t);
  const legacy = legacyStore({ earlier: 31 });
  const { profile, calls } = flakyProfile(root, { read: 3 });
  const page = openRacingProfile(profile, 'test', legacy);
  assert.deepEqual(await page.ready, {});
  const key = finishRace(page);
  const result = await page.flush();
  assert.deepEqual(calls, ['read', 'read', 'read']);
  assert.equal(result.ok, false);
  assert.equal(legacy.getItem(imported), null);
  assert.deepEqual(await readdir(root), []);
  assert.deepEqual(await page.flush(), { ok: true });
  const reload = openRacingProfile(disk(root).profile(), 'test');
  await reload.ready;
  assert.deepEqual(readRaceRecords(reload), { earlier: 31, [key]: 0.1 });
  assert.equal(listRacingGhosts(reload)[0].key, key);
});

test('quit retries failed writes and reports a persistent failure once per unsaved result', async t => {
  const root = await sandbox(t);
  const legacy = legacyStore({ earlier: 31 });
  const failures = { write: 1 };
  const { profile, calls } = flakyProfile(root, failures);
  const page = openRacingProfile(profile, 'test', legacy);
  await page.ready;
  assert.equal(legacy.getItem(imported), null);
  assert.deepEqual(await page.flush(), { ok: true });
  assert.deepEqual(calls, ['read', 'write', 'write']);
  assert.ok(legacy.getItem(imported));
  failures.write = Infinity;
  rememberRaceRecord(page, 'lap', 33);
  assert.deepEqual(await page.flush(), { ok: false, reason: 'Save I/O failed' });
  assert.deepEqual(await page.flush(), { ok: true });
  rememberRaceRecord(page, 'lap', 29);
  assert.equal((await page.flush()).ok, false);
  failures.write = 0;
  assert.deepEqual(await page.flush(), { ok: true });
  const reload = openRacingProfile(disk(root).profile(), 'test');
  await reload.ready;
  assert.deepEqual(readRaceRecords(reload), { earlier: 31, lap: 29 });
});

test('empty legacy collections and read errors alone never create a racing file or block quit', async t => {
  const root = await sandbox(t);
  const legacy = legacyStore();
  legacy.setItem('spaceface.racingGhosts.v1', JSON.stringify({ version: 1, tapes: [] }));
  const { profile, calls } = flakyProfile(root, { read: 1 });
  for (let attempt = 0; attempt < 2; attempt++) {
    const page = openRacingProfile(profile, 'test', legacy);
    await page.ready;
    assert.deepEqual(await page.flush(), { ok: true });
  }
  assert.ok(legacy.getItem(imported));
  assert.deepEqual(calls, ['read', 'read']);
  assert.deepEqual(await readdir(root), []);
});

test('kill the writer at each filesystem boundary, recover and reclaim its dead lock', async t => {
  const root = await sandbox(t);
  const profile = disk(root).profile();
  for (const step of ['write', 'sync', 'verify', 'backup', 'rename', 'directory']) {
    await profile.write(step, header(1), bytes(1));
    // No finally blocks or simulated exception cleanup run in the crashed shell.
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { createSaveFileHost } from './scripts/lib/saveFileHost.cjs';
      import { createSaveFileStore } from './src/save/store/saveFileStore.js';
      const host = createSaveFileHost(process.argv[1], { afterStep: s => {
        if (s === process.argv[2]) process.exit(47);
      } });
      await createSaveFileStore(host.request).profile().write(process.argv[2], ${JSON.stringify(header(2))}, new Uint8Array([0,2,255]));
    `, root, step], { windowsHide: true, timeout: 15000, encoding: 'utf8' });
    assert.equal(child.status, 47, step + ': ' + child.stderr);
    const reopened = disk(root).profile();
    const expected = ['rename', 'directory'].includes(step) ? 2 : 1;
    assert.deepEqual(await reopened.read(step), {
      header: header(expected), payload: bytes(expected), recovery: step === 'backup',
    });
    const listed = (await reopened.list()).find(row => row.slot === step);
    assert.deepEqual(listed, { slot: step, header: header(expected), recovery: step === 'backup' });
    await reopened.write(step, header(3), bytes(3));
    assert.deepEqual((await reopened.read(step)).payload, bytes(3));
  }
});

test('independent hosts serialize the entire commit and reject a stale generation', async t => {
  const root = await sandbox(t);
  const steps = [];
  const writer = id => disk(root, { afterStep: step => steps.push([id, step]) }).profile();
  const outcomes = await Promise.allSettled([1, 2].map(id => writer(id).write('race', header(id), bytes(id), null)));
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
  assert.match(outcomes.find(row => row.status === 'rejected').reason.message, /generation changed/);
  const winner = outcomes[0].status === 'fulfilled' ? 1 : 2;
  assert.deepEqual(steps, [
    ...['write', 'sync', 'verify', 'backup', 'rename', 'directory'].map(step => [winner, step]),
    [3 - winner, 'write'], [3 - winner, 'sync'],
  ]);
  assert.deepEqual((await disk(root).profile().read('race')).payload, bytes(winner));
});

test('mode and campaign identity are checked by both handle and receiving host', async t => {
  const root = await sandbox(t);
  const host = createSaveFileHost(root);
  const store = createSaveFileStore(host.request);
  const campaign = { ...header(1), kind: 'campaign', campaignId: 'flight-a' };
  await assert.rejects(store.swarm().write('resume', campaign, bytes(1)), /scope/);
  await assert.rejects(store.campaign('flight-b').write('auto', campaign, bytes(1)), /scope/);
  await assert.rejects(store.profile().write('../swarm', header(1), bytes(1)), /slot/);
  assert.throws(() => store.campaign('../profile'), /scope/);
  await assert.rejects(host.request({ op: 'write', kind: 'swarm', campaignId: null,
    slot: 'resume', bytes: await encodeSfs(campaign, bytes(1)) }), /scope/);
  await store.campaign('flight-a').write('auto', campaign, bytes(1));
  assert.equal(await store.campaign('flight-b').read('auto'), null);
  assert.deepEqual(await store.swarm().list(), []);
  assert.deepEqual(await readdir(path.join(root, 'campaigns', 'flight-a')), ['auto.sfs']);
});

test('campaign discovery reads folders and recovery status directly, even for broken saves', async t => {
  const root = await sandbox(t);
  const store = disk(root);
  assert.deepEqual(await store.campaignIds(), []);
  const campaign = store.campaign('beta');
  await campaign.write('quick', flight('beta', 1), bytes(1), null);
  await store.campaign('alpha').write('auto', flight('alpha', 1), bytes(2));
  await mkdir(path.join(root, 'campaigns', 'bad id'));
  await writeFile(path.join(root, 'campaigns', 'stray'), bytes(0));
  assert.deepEqual(await store.campaignIds(), ['alpha', 'beta']);
  assert.equal((await campaign.list())[0].hasBackup, false);
  assert.equal(await campaign.readBackup('quick'), null);
  await campaign.write('quick', flight('beta', 2), bytes(2), 1);
  assert.deepEqual(await campaign.list(), [
    { slot: 'quick', header: flight('beta', 2), recovery: false, hasBackup: true, backupHeader: flight('beta', 1) },
  ]);
  assert.deepEqual((await campaign.readBackup('quick')).payload, bytes(1));
  const dir = path.join(root, 'campaigns', 'beta');
  const backup = path.join(dir, 'quick.bak');
  const primary = path.join(dir, 'quick.sfs');
  await writeFile(primary, bytes(5));
  assert.deepEqual(await campaign.raw('quick'), bytes(5));
  assert.deepEqual(await campaign.list(), [
    { slot: 'quick', header: flight('beta', 1), recovery: true, hasBackup: true },
  ]);
  await writeFile(backup, bytes(6));
  assert.deepEqual(await campaign.list(), [{ slot: 'quick', damaged: true }]);
  await assert.rejects(campaign.readBackup('quick'), /Damaged/);
  await assert.rejects(campaign.read('quick'), /Damaged/);
  await campaign.delete('quick');
  assert.deepEqual(await readdir(dir), []);
  assert.equal(await campaign.raw('quick'), null);
  const foreign = await encodeSfs(flight('alpha', 3), bytes(3));
  await writeFile(backup, foreign);
  await writeFile(primary, foreign);
  await assert.rejects(campaign.readBackup('quick'), /scope/);
  await assert.rejects(campaign.raw('quick'), /scope/);
  assert.deepEqual(await campaign.list(), []);
});

test('a newer incumbent is protected even when only the backup survives', async t => {
  const root = await sandbox(t);
  const profile = disk(root).profile();
  const primary = path.join(root, 'profile', 'race.sfs');
  const backup = path.join(root, 'profile', 'race.bak');
  await profile.write('race', header(1, 2), bytes(1));
  await assert.rejects(profile.write('race', header(2), bytes(2)), /Newer save schema/);
  await rename(primary, backup);
  await assert.rejects(profile.write('race', header(2), bytes(2)), /Newer save schema/);
  assert.deepEqual((await profile.read('race')).payload, bytes(1));
  await profile.write('race', header(2, 2), bytes(2));
  const good = await readFile(backup);
  const bad = await readFile(primary);
  bad[bad.length - 1] ^= 1;
  await writeFile(primary, bad);
  assert.equal((await profile.read('race')).recovery, true);
  await profile.write('race', header(3, 2), bytes(3));
  assert.deepEqual(await readFile(backup), good, 'never promote a damaged primary');
  await profile.delete('race');
  assert.deepEqual(await profile.list(), []);
  assert.equal(await profile.read('race'), null);
});

test('dev server and desktop share one racing file, including worker writes, ghost deletion and reload', async t => {
  const sandboxDir = await sandbox(t);
  const { saveRoot: root } = browserSaveRoots({ SPACEFACE_PLAYER_STORE_DIR: sandboxDir }, []);
  assert.equal(root, path.join(sandboxDir, 'saves'));
  const host = createSaveFileHost(root);
  const server = createGameServer({ root: sandboxDir, extraRoutes: [host.route] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, init) => fetch(new URL(url, origin), init));
  globalThis.location = new URL(origin);
  t.after(() => { delete globalThis.location; });
  const foreign = await fetch(origin + SAVE_ROUTE + '?op=%22list%22', {
    method: 'POST', headers: { Origin: 'https://other.example', 'Content-Type': 'application/octet-stream' },
  });
  assert.equal(foreign.status, 403);

  const browser = createSaveFileStore();
  const campaign = disk(root).campaign('loopback');
  await campaign.write('manual', flight('loopback', 1), bytes(1));
  await campaign.write('manual', flight('loopback', 2), bytes(2));
  assert.deepEqual(await browser.campaignIds(), ['loopback']);
  const shared = browser.campaign('loopback');
  assert.deepEqual((await shared.readBackup('manual')).payload, bytes(1));
  assert.deepEqual(await shared.raw('manual'), await campaign.raw('manual'));

  const source = legacyStore({ 'old-course': 54 });
  const page = openRacingProfile(createSaveFileStore().profile(), 'test', source);
  await page.ready;
  assert.equal(readRaceRecords(page)['old-course'], 54);
  const finishes = [];
  stageRacingSnapshot(racingSnapshot(page), (key, value) => finishes.push({ op: 'set', key, value }));
  const key = finishRace(racingStorage());
  installRacingProfile(page);
  for (const finish of finishes) assert.equal(applyRacingOp(finish), true);
  assert.deepEqual(await page.flush(), { ok: true });
  const desktop = openRacingProfile(disk(root).profile(), 'test');
  await desktop.ready;
  assert.equal(readRaceRecords(desktop)[key], 0.1);
  assert.equal(listRacingGhosts(desktop)[0].key, key);
  assert.ok(clearRacingGhostByKey(desktop, key).ok);
  rememberRaceRecord(desktop, 'old-course', 48);
  assert.deepEqual(await desktop.flush(), { ok: true });
  // The original window still has the deleted tape and the 54-second time.
  rememberRaceRecord(page, 'old-course', 50);
  rememberRaceRecord(page, 'other-course', 19);
  assert.deepEqual(await page.flush(), { ok: true });
  const reload = openRacingProfile(createSaveFileStore().profile(), 'test', source);
  await reload.ready;
  assert.equal(readRaceRecords(reload)[key], 0.1);
  assert.equal(readRaceRecords(reload)['old-course'], 48);
  assert.equal(readRaceRecords(reload)['other-course'], 19);
  assert.deepEqual(listRacingGhosts(reload), []);
  assert.deepEqual((await createSaveFileStore().profile().list()).map(row => row.slot), ['racing']);
  assert.equal(readRaceRecords(source)[key], undefined);
});

// Hosted discovery narrows getAllKeys with an IDBKeyRange instead of scanning
// the whole slots store. This fake implements the same bound semantics
// (inclusive lower, exclusive upper), returns keys in IDB order, and records
// every key a query visited so tests can prove unrelated keys were not read.
function inKeyRange(key, range) {
  if (!range) return true;
  if (range.lower !== undefined && (range.lowerOpen ? key <= range.lower : key < range.lower)) return false;
  if (range.upper !== undefined && (range.upperOpen ? key >= range.upper : key > range.upper)) return false;
  return true;
}
function rangedGetAllKeys(files, range, queries) {
  const visited = [...files.keys()].sort().filter(key => inKeyRange(key, range));
  queries?.push({
    lower: range?.lower, upper: range?.upper,
    lowerOpen: range?.lowerOpen, upperOpen: range?.upperOpen, visited,
  });
  return { result: visited };
}
function installFakeIDBKeyRange(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'IDBKeyRange');
  Object.defineProperty(globalThis, 'IDBKeyRange', {
    configurable: true,
    value: {
      bound: (lower, upper, lowerOpen = false, upperOpen = false) =>
        Object.freeze({ lower, upper, lowerOpen, upperOpen }),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'IDBKeyRange', previous);
    else delete globalThis.IDBKeyRange;
  });
}

test('hosted web commits the file and its backup atomically, with no loopback request', async t => {
  installFakeIDBKeyRange(t);
  const files = new Map();
  let abortWrite = false;
  const database = {
    createObjectStore() {},
    transaction(name, mode) {
      assert.equal(name, 'slots');
      const tx = {
        objectStore: () => ({
          get: key => ({ result: files.get(key) }),
          getAllKeys: range => rangedGetAllKeys(files, range),
          put(value, key) {
            assert.equal(mode, 'readwrite');
            if (!abortWrite) files.set(key, structuredClone(value));
            return { result: key };
          },
        }),
      };
      queueMicrotask(() => {
        if (abortWrite && mode === 'readwrite') {
          tx.error = new Error('quota');
          tx.onabort();
        } else tx.oncomplete();
      });
      return tx;
    },
  };
  globalThis.indexedDB = { open() {
    const request = { result: database };
    queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, task) => task() } });
  globalThis.location = new URL('https://game.example/');
  t.after(() => {
    delete globalThis.location;
    delete globalThis.indexedDB;
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  });
  const hosted = createSaveFileStore();
  const profile = hosted.profile();
  await hosted.campaign('north').write('auto', flight('north', 1), bytes(1));
  await hosted.campaign('north').write('quick', flight('north', 1), bytes(1));
  await hosted.campaign('east').write('auto', flight('east', 1), bytes(1));
  await profile.write('race', header(1), bytes(1));
  assert.deepEqual(await hosted.campaignIds(), ['east', 'north']);
  await assert.rejects(hosted.campaign('north').write('auto', flight('north', 2), bytes(2), null), /generation/);
  await profile.write('race', header(2), bytes(2));
  abortWrite = true;
  await assert.rejects(profile.write('race', header(3), bytes(3)), /quota/);
  assert.deepEqual((await profile.read('race')).payload, bytes(2));
  files.get('profile/race').file[0] ^= 1;
  assert.deepEqual(await profile.list(), [{ slot: 'race', header: header(1), recovery: true }]);
  // Only a caller that expects no readable record starts again, and the
  // damaged copies stay in the database under a name no listing returns.
  abortWrite = false;
  files.get('profile/race').backup[0] ^= 1;
  const damaged = structuredClone(files.get('profile/race'));
  await assert.rejects(profile.write('race', header(3), bytes(3), 2), /Damaged save$/);
  await profile.write('race', header(1), bytes(3), null);
  assert.deepEqual(await profile.list(), [{ slot: 'race', header: header(1), recovery: false }]);
  const kept = [...files.keys()].filter(key => key.startsWith('profile/race.damaged-'));
  assert.deepEqual(kept.map(key => files.get(key)), [damaged]);
});

test('hosted open failure rejects its shared callers and the next read opens again', async t => {
  installFakeIDBKeyRange(t);
  const files = new Map();
  const connections = [];
  let openCount = 0;
  let firstRequest = null;
  function makeDatabase() {
    const db = {
      closed: false,
      onversionchange: null,
      onclose: null,
      close() { this.closed = true; },
      createObjectStore() {},
      transaction(name, mode, options) {
        assert.equal(name, 'slots');
        assert.equal(options?.durability, 'strict');
        const tx = {
          error: null,
          oncomplete: null,
          onabort: null,
          objectStore: () => ({
            get: key => ({ result: files.get(key) }),
            getAllKeys: range => rangedGetAllKeys(files, range),
            put(value, key) { files.set(key, structuredClone(value)); return { result: key }; },
            delete(key) { files.delete(key); return { result: undefined }; },
          }),
        };
        queueMicrotask(() => tx.oncomplete?.());
        return tx;
      },
    };
    connections.push(db);
    return db;
  }
  globalThis.indexedDB = { open() {
    openCount++;
    const request = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    if (openCount === 1) { firstRequest = request; return request; }
    request.result = makeDatabase();
    queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); });
    return request;
  } };
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, task) => task() } });
  globalThis.location = new URL('https://game.example/');
  t.after(() => {
    delete globalThis.location;
    delete globalThis.indexedDB;
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  });
  const hosted = createSaveFileStore();
  const failure = new Error('transient open failure');
  const firstRead = hosted.profile().read('race');
  const secondRead = hosted.campaign('north').read('auto');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(openCount, 1, 'both operations share the one gated open');
  assert.ok(firstRequest);
  firstRequest.error = failure;
  firstRequest.onerror();
  await assert.rejects(firstRead, error => error === failure);
  await assert.rejects(secondRead, error => error === failure);
  assert.equal(await hosted.profile().read('race'), null);
  assert.equal(openCount, 2, 'the next ordinary read opens again');
  await hosted.profile().write('race', header(1), bytes(1));
  assert.deepEqual((await hosted.profile().read('race')).payload, bytes(1));
  assert.equal(openCount, 2, 'the recovered connection is shared');
  assert.equal(connections.length, 1);
  const live = connections[0];
  live.onversionchange();
  assert.equal(live.closed, true);
  assert.deepEqual((await hosted.profile().read('race')).payload, bytes(1));
  assert.equal(openCount, 3, 'versionchange forces exactly one reopen');
  assert.equal(connections.length, 2);
  const replacement = connections[1];
  assert.equal(replacement.closed, false);
  live.onclose();
  live.onversionchange();
  assert.deepEqual((await hosted.profile().read('race')).payload, bytes(1));
  await hosted.profile().write('race', header(2), bytes(2));
  assert.deepEqual((await hosted.profile().read('race')).payload, bytes(2));
  assert.equal(openCount, 3, 'delayed events from the old connection keep the replacement');
  assert.equal(replacement.closed, false);
});

test('a synchronous hosted open throw rejects its caller and the next write opens again', async t => {
  installFakeIDBKeyRange(t);
  const files = new Map();
  let openCount = 0;
  const failure = new Error('sync open failure');
  function makeDatabase() {
    return {
      createObjectStore() {},
      transaction(name, mode, options) {
        assert.equal(name, 'slots');
        assert.equal(options?.durability, 'strict');
        const tx = {
          error: null,
          oncomplete: null,
          onabort: null,
          objectStore: () => ({
            get: key => ({ result: files.get(key) }),
            getAllKeys: range => rangedGetAllKeys(files, range),
            put(value, key) { files.set(key, structuredClone(value)); return { result: key }; },
            delete(key) { files.delete(key); return { result: undefined }; },
          }),
        };
        queueMicrotask(() => tx.oncomplete?.());
        return tx;
      },
    };
  }
  globalThis.indexedDB = { open() {
    openCount++;
    if (openCount === 1) throw failure;
    const request = { result: makeDatabase(), error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); });
    return request;
  } };
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, task) => task() } });
  globalThis.location = new URL('https://game.example/');
  t.after(() => {
    delete globalThis.location;
    delete globalThis.indexedDB;
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  });
  const hosted = createSaveFileStore();
  await assert.rejects(hosted.profile().read('race'), error => error === failure);
  assert.equal(openCount, 1);
  await hosted.profile().write('race', header(1), bytes(1));
  assert.deepEqual((await hosted.profile().read('race')).payload, bytes(1));
  assert.equal(openCount, 2, 'the write after a synchronous throw opens again');
});

function installHostedDatabase(t) {
  installFakeIDBKeyRange(t);
  const files = new Map();
  const queries = [];
  const database = {
    createObjectStore() {},
    transaction(name, mode, options) {
      assert.equal(name, 'slots');
      assert.equal(options?.durability, 'strict');
      const tx = {
        error: null,
        oncomplete: null,
        onabort: null,
        objectStore: () => ({
          get: key => ({ result: files.get(key) }),
          getAllKeys: range => rangedGetAllKeys(files, range, queries),
          put(value, key) { files.set(key, structuredClone(value)); return { result: key }; },
          delete(key) { files.delete(key); return { result: undefined }; },
        }),
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };
  const previousIndexedDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  globalThis.indexedDB = { open() {
    const request = { result: database, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => { request.onupgradeneeded(); request.onsuccess(); });
    return request;
  } };
  const previousLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, task) => task() } });
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  globalThis.location = new URL('https://game.example/');
  t.after(() => {
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    else delete globalThis.location;
    if (previousIndexedDB) Object.defineProperty(globalThis, 'indexedDB', previousIndexedDB);
    else delete globalThis.indexedDB;
    if (previousLocks) Object.defineProperty(navigator, 'locks', previousLocks);
    else delete navigator.locks;
  });
  return { files, queries };
}

test('hosted saves without Web Locks keep both generations readable but refuse mutations', async t => {
  const { files } = installHostedDatabase(t);
  const pilot = createSaveFileStore().campaign('east');
  await pilot.write('auto', flight('east', 1), bytes(1));
  await pilot.write('auto', flight('east', 2), bytes(2));
  const before = structuredClone(files);
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  const store = createSaveFileStore();
  assert.deepEqual(await store.campaignIds(), ['east']);
  const campaign = store.campaign('east');
  assert.equal((await campaign.list())[0].slot, 'auto');
  await assert.rejects(campaign.write('auto', flight('east', 3), bytes(3)), /save_locks_unavailable/);
  await assert.rejects(campaign.delete('auto'), /save_locks_unavailable/);
  await assert.rejects(store.profile().write('race', header(1), bytes(1)), /save_locks_unavailable/);
  assert.deepEqual(files, before);
  assert.deepEqual((await campaign.read('auto')).payload, bytes(2));
  assert.deepEqual((await campaign.readBackup('auto')).payload, bytes(1));
  assert.deepEqual(await campaign.raw('auto'), before.get('campaigns/east/auto').file);
});

test('hosted discovery visits only campaign keys first, then only each folder', async t => {
  const { files, queries } = installHostedDatabase(t);
  const hosted = createSaveFileStore();
  const swarmHeader = { ...header(1), kind: 'swarm' };
  await hosted.campaign('north').write('auto', flight('north', 1), bytes(1));
  await hosted.campaign('north').write('auto', flight('north', 2), bytes(2));
  await hosted.campaign('north').write('quick', flight('north', 1), bytes(3));
  await hosted.campaign('north-2').write('auto', flight('north-2', 1), bytes(4));
  await hosted.campaign('north-2').write('quick', flight('north-2', 1), bytes(5));
  await hosted.campaign('north-2').write('quick', flight('north-2', 2), bytes(6));
  await hosted.campaign('east').write('auto', flight('east', 1), bytes(7));
  await hosted.profile().write('race', header(1), bytes(8));
  await hosted.profile().write('race', header(2), bytes(9));
  await hosted.swarm().write('resume', swarmHeader, bytes(10));
  // Corrupt primaries after sealing the writes: north/auto keeps only its
  // backup, north-2/quick loses both copies and is damaged.
  files.get('campaigns/north/auto').file[0] ^= 1;
  const damaged = files.get('campaigns/north-2/quick');
  damaged.file[0] ^= 1;
  damaged.backup[0] ^= 1;
  // Stray keys prove the range is only a pre-filter: exact validation in
  // campaignIds/slots still rejects bare, empty and extra-segment keys, and
  // successor-equal keys fall outside the exclusive upper bound.
  for (const key of ['campaigns/north', 'campaigns/north/', 'campaigns/north/auto/extra',
    'campaigns/north-2', 'campaigns/north0', 'campaigns0north/auto', 'profile0/race']) {
    files.set(key, { file: bytes(9), backup: undefined });
  }
  queries.length = 0;
  assert.deepEqual(await hosted.campaignIds(), ['east', 'north', 'north-2']);
  assert.deepEqual(queries, [{
    lower: 'campaigns/', upper: 'campaigns0', lowerOpen: false, upperOpen: true,
    visited: ['campaigns/east/auto', 'campaigns/north', 'campaigns/north-2',
      'campaigns/north-2/auto', 'campaigns/north-2/quick', 'campaigns/north/',
      'campaigns/north/auto', 'campaigns/north/auto/extra', 'campaigns/north/quick',
      'campaigns/north0'],
  }]);
  queries.length = 0;
  assert.deepEqual(await hosted.campaign('north').list(), [
    { slot: 'auto', header: flight('north', 1), recovery: true, hasBackup: true },
    { slot: 'quick', header: flight('north', 1), recovery: false, hasBackup: false },
  ]);
  assert.deepEqual(queries, [{
    lower: 'campaigns/north/', upper: 'campaigns/north0', lowerOpen: false, upperOpen: true,
    visited: ['campaigns/north/', 'campaigns/north/auto', 'campaigns/north/auto/extra', 'campaigns/north/quick'],
  }]);
  queries.length = 0;
  assert.deepEqual(await hosted.campaign('north-2').list(), [
    { slot: 'auto', header: flight('north-2', 1), recovery: false, hasBackup: false },
    { slot: 'quick', damaged: true },
  ]);
  assert.deepEqual(queries, [{
    lower: 'campaigns/north-2/', upper: 'campaigns/north-20', lowerOpen: false, upperOpen: true,
    visited: ['campaigns/north-2/auto', 'campaigns/north-2/quick'],
  }]);
  queries.length = 0;
  assert.deepEqual(await hosted.campaign('east').list(), [
    { slot: 'auto', header: flight('east', 1), recovery: false, hasBackup: false },
  ]);
  assert.deepEqual(queries, [{
    lower: 'campaigns/east/', upper: 'campaigns/east0', lowerOpen: false, upperOpen: true,
    visited: ['campaigns/east/auto'],
  }]);
  queries.length = 0;
  assert.deepEqual(await hosted.profile().list(), [{ slot: 'race', header: header(2), recovery: false }]);
  assert.deepEqual(queries, [{
    lower: 'profile/', upper: 'profile0', lowerOpen: false, upperOpen: true,
    visited: ['profile/race'],
  }]);
  queries.length = 0;
  assert.deepEqual(await hosted.swarm().list(), [{ slot: 'resume', header: swarmHeader, recovery: false }]);
  assert.deepEqual(queries, [{
    lower: 'swarm/', upper: 'swarm0', lowerOpen: false, upperOpen: true,
    visited: ['swarm/resume'],
  }]);
  queries.length = 0;
  const cards = await listCampaignSlots(hosted, 'north');
  assert.deepEqual(Object.keys(cards).sort(),
    ['east:auto', 'north-2:auto', 'north-2:quick', 'north:auto', 'north:quick']);
  assert.equal(cards['north:auto'].active, true);
  assert.equal(cards['north-2:auto'].active, false);
  assert.equal(cards['north:auto'].integrity, 'recovery');
  assert.equal(cards['north:auto'].generation, 1);
  assert.equal(cards['north-2:quick'].reason, 'damaged');
  assert.equal(cards['north-2:quick'].generation, undefined);
  // One campaign scan, then folder scans in sorted campaign order. Together
  // the folder scans visit each campaign-folder key once and no other folder.
  assert.deepEqual(queries.map(query => [query.lower, query.upper]), [
    ['campaigns/', 'campaigns0'],
    ['campaigns/east/', 'campaigns/east0'],
    ['campaigns/north/', 'campaigns/north0'],
    ['campaigns/north-2/', 'campaigns/north-20'],
  ]);
  const folderVisits = queries.slice(1).flatMap(query => query.visited);
  assert.equal(new Set(folderVisits).size, folderVisits.length);
  assert.deepEqual([...folderVisits].sort(), [
    'campaigns/east/auto', 'campaigns/north-2/auto', 'campaigns/north-2/quick',
    'campaigns/north/', 'campaigns/north/auto', 'campaigns/north/auto/extra', 'campaigns/north/quick',
  ].sort());
  assert.ok(folderVisits.every(key => key.startsWith('campaigns/')));
  const forNorth2 = await listCampaignSlots(hosted, 'north-2');
  assert.equal(forNorth2['north-2:auto'].active, true);
  assert.equal(forNorth2['north:auto'].active, false);
  assert.equal(cards['north:auto'].active, true, 'each caller keeps its own active flags');
});

// A list already in flight when a write completes must not settle its
// waiters on the pre-write snapshot: originator and joiner share one pass,
// the completion bump forces exactly one shared re-read.
test('write completing during an in-flight list re-reads once for originator and joiner', async () => {
  const rows = [{ slot: 'auto', header: flight('beta', 1), recovery: false }];
  let listRequests = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let holdNextList = true;
  const request = msg => {
    if (msg.op === 'list') {
      listRequests++;
      const snapshot = [...rows];
      if (holdNextList) { holdNextList = false; return gate.then(() => snapshot); }
      return snapshot;
    }
    if (msg.op === 'write') {
      rows.push({ slot: msg.slot, header: flight('beta', 2), recovery: false });
      return null;
    }
    throw new Error('unexpected save op ' + msg.op);
  };
  const campaign = createSaveFileStore(request).campaign('beta');
  const originator = campaign.list();
  const joiner = campaign.list();
  await campaign.write('quick', flight('beta', 2), bytes(2), 1);
  release();
  const [first, second] = await Promise.all([originator, joiner]);
  assert.deepEqual(first.map(row => row.slot), ['auto', 'quick']);
  assert.deepEqual(second.map(row => row.slot), ['auto', 'quick']);
  assert.equal(listRequests, 2, 'dispatch snapshot plus one shared re-read');
});

test('a rejected write preserves verified rows for every waiting reader', async () => {
  const rows = [{ slot: 'auto', header: flight('beta', 1), recovery: false }];
  let listRequests = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let holdNextList = true;
  const request = msg => {
    if (msg.op === 'list') {
      listRequests++;
      const snapshot = [...rows];
      if (holdNextList) { holdNextList = false; return gate.then(() => snapshot); }
      return snapshot;
    }
    if (msg.op === 'write') throw new Error('write failed');
    throw new Error('unexpected save op ' + msg.op);
  };
  const campaign = createSaveFileStore(request).campaign('beta');
  const originator = campaign.list();
  const joiner = campaign.list();
  await assert.rejects(campaign.write('quick', flight('beta', 2), bytes(2), 1), /write failed/);
  release();
  const [first, second] = await Promise.all([originator, joiner]);
  assert.deepEqual(first.map(row => row.slot), ['auto']);
  assert.deepEqual(second.map(row => row.slot), ['auto']);
  assert.equal(listRequests, 2, 'both readers share one refresh after an uncertain commit');
});

test('a failed promotion refreshes a concurrent list from the actual recovery file', async t => {
  const root = await sandbox(t);
  let interrupt = false;
  const host = createSaveFileHost(root, { afterStep(step) {
    if (interrupt && step === 'backup') throw new Error('promotion interrupted');
  } });
  let release, captured;
  const gate = new Promise(resolve => { release = resolve; });
  const snapshot = new Promise(resolve => { captured = resolve; });
  const campaign = createSaveFileStore(async msg => {
    const reply = await host.request(msg);
    if (msg.op === 'list') { captured(); await gate; }
    return reply;
  }).campaign('beta');
  await campaign.write('quick', flight('beta', 1), bytes(1), null);
  const listing = campaign.list();
  await snapshot;
  interrupt = true;
  try {
    await assert.rejects(campaign.write('quick', flight('beta', 2), bytes(2), 1), /promotion interrupted/);
  } finally { release(); }
  const [row] = await listing;
  assert.equal(row.recovery, true);
  assert.equal(row.header.generation, 1);
  assert.deepEqual((await campaign.read('quick')).payload, bytes(1));
});

test('a new listing cannot join the prior snapshot between its last read and promise delivery', async () => {
  let started, release;
  const reading = new Promise(resolve => { started = resolve; });
  const snapshot = new Promise(resolve => { release = resolve; });
  let reads = 0;
  const campaign = createSaveFileStore(() => {
    if (++reads > 1) return [];
    started();
    return snapshot;
  }).campaign('beta');
  const first = campaign.list();
  await reading;
  release([{ slot: 'auto', header: flight('beta', 1) }]);
  // Let the awaiting read finish. Its promise reactions have not run yet.
  await Promise.resolve();
  const second = campaign.list();
  assert.equal((await first).length, 1);
  assert.deepEqual(await second, [], 'a newly emptied folder is visible immediately');
});

test('Continue shares reads across callers, refreshing earlier folders after a save receipt', async () => {
  let generation = 1, busy = false, passes = 0;
  const store = createSaveFileStore(async ({ op, campaignId }) => {
    if (op === 'campaignIds') { passes++; return ['alpha', 'beta']; }
    assert.equal(op, 'list');
    assert.equal(busy, false, 'finish verifying one campaign before reading the next');
    busy = true;
    await Promise.resolve();
    busy = false;
    if (campaignId === 'beta' && generation === 1) {
      generation++;
      notifyCampaignChange();
    }
    return [{ slot: 'auto', header: flight(campaignId, generation) }];
  });
  const [alpha, beta] = await Promise.all([
    listCampaignSlots(store, 'alpha'), listCampaignSlots(store, 'beta'),
  ]);
  assert.equal(passes, 2, 'one scan plus one shared refresh');
  assert.equal(alpha['alpha:auto'].generation, 2);
  assert.equal(beta['alpha:auto'].generation, 2);
  assert.equal(alpha['alpha:auto'].active, true);
  assert.equal(beta['alpha:auto'].active, false);
});
