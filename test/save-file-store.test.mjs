import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createGameServer } from '../scripts/lib/gameServer.cjs';
import { createSaveFileHost, browserSaveRoot } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore, SAVE_ROUTE } from '../src/save/store/saveFileStore.js';
import { encodeSfs } from '../src/save/store/sfsCodec.js';
import { openRacingProfile } from '../src/save/store/racingProfile.js';
import { applyLaneSaveStorageOps } from '../src/core/simLaneMain.js';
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
  const root = browserSaveRoot({ SPACEFACE_PLAYER_STORE_DIR: sandboxDir }, sandboxDir);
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

  const legacy = new Map();
  const source = { getItem: key => legacy.get(key), setItem: (key, value) => legacy.set(key, value) };
  rememberRaceRecord(source, 'old-course', 54);
  const page = openRacingProfile(createSaveFileStore().profile(), 'test', source);
  await page.ready;
  assert.equal(readRaceRecords(page)['old-course'], 54);
  const ops = [];
  const worker = { getItem: key => page.getItem(key), setItem: (key, value) => ops.push({ op: 'set', key, value }) };
  const params = { courseId: 'course', racingContractId: 'trial', raceStartSimS: 0,
    gates: [{ x: 0, z: 0 }, { x: 10, z: 0 }], laps: 1 };
  const player = { alive: true, pos: { x: 0, z: 0 }, rot: 0, mass: 10 };
  const state = { simTime: 0, playerId: 1, entities: new Map([[1, player]]) };
  observeRacingGhost(params, player, state, { storage: worker, events: [{ lap: 0, gateIndex: 0, elapsedS: 0 }] });
  player.pos.x = 10;
  state.simTime = 0.1;
  params.raceClean = true;
  const { tape } = observeRacingGhost(params, player, state, { storage: worker, finish: true,
    events: [{ lap: 0, gateIndex: 1, elapsedS: 0.1, finished: true }] });
  const key = raceRecordKey(params, tape.meta.category);
  rememberRaceRecord(worker, key, 0.1);
  applyLaneSaveStorageOps(ops);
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

test('hosted web commits the file and its backup atomically, with no loopback request', async t => {
  const files = new Map();
  let abortWrite = false;
  const database = {
    createObjectStore() {},
    transaction(name, mode) {
      assert.equal(name, 'slots');
      const tx = {
        objectStore: () => ({
          get: key => ({ result: files.get(key) }),
          getAllKeys: () => ({ result: [...files.keys()] }),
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
  const profile = createSaveFileStore().profile();
  await profile.write('race', header(1), bytes(1));
  await profile.write('race', header(2), bytes(2));
  abortWrite = true;
  await assert.rejects(profile.write('race', header(3), bytes(3)), /quota/);
  assert.deepEqual((await profile.read('race')).payload, bytes(2));
  files.get('profile/race').file[0] ^= 1;
  assert.deepEqual(await profile.list(), [{ slot: 'race', header: header(1), recovery: true }]);
});
