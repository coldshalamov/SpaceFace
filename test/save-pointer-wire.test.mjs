import test from 'node:test';
import assert from 'node:assert/strict';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createBus } from '../src/core/eventBus.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { installPlayerProfile, openPlayerProfile } from '../src/save/store/playerProfile.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import KEYS from '../src/save/storageKeys.json' with { type: 'json' };

test('the title worker gets the opened profile on the press, and a replaced worker cannot write it', async t => {
  const { store, request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const profile = openPlayerProfile(store, 'test');
  host.playerReady = profile.ready;
  host.connectAttempt = profile.connectAttempt;
  const page = new SimWorkerHost(host);
  t.after(() => page.dispose());

  // The title warms a worker before the profile has opened; main.js sends it nothing until the press.
  function warm() {
    const init = Promise.withResolvers();
    let worker;
    page.start({
      WorkerImpl: class {
        constructor() { worker = this; }
        postMessage(msg, transfer) {
          if (msg.kind === 'init') init.resolve(structuredClone(msg, { transfer }));
        }
        terminate() {}
      },
    });
    worker.onmessage({ data: { kind: 'boot' } });
    return async () => {
      const settings = JSON.parse(profile.getItem(KEYS.profileKey));
      const lane = createSimLaneRuntime({ host: page, deferInit: true,
        state: { entities: new Map(), entityList: [], settings, meta: { seed: 1 },
          tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } },
        registry: {}, bus: createBus(), flags: { lane: 'worker', warnings: [], sab: false } });
      lane.runner.acceptIntent({ seed: 4242, door: 'flight', settings });
      const sent = await init.promise;
      async function ready() {
        worker.onmessage({ data: { kind: 'ready', seq: sent.seq,
          leanTransport: createLeanWorkerHarness({ init: sent, host: null }).ready } });
        await lane.readyPromise;
      }
      return { sent, ready };
    };
  }
  const savedMusic = async () => JSON.parse(new TextDecoder().decode(
    (await store.profile().read('settings')).payload)).audio.music;

  const press = warm();
  await profile.ready;
  profile.setItem(KEYS.profileKey, '{"audio":{"music":0.3}}');
  const opening = await press();
  const init = opening.sent;
  assert.equal(init.settings.audio.music, 0.3);
  assert.ok(init.savePort);
  const old = installPlayerProfile(init.playerProfile);
  assert.equal(JSON.parse(old.getItem(KEYS.profileKey)).audio.music, 0.3);
  assert.throws(() => old.setItem('sf.save.quick', '{}'), /Invalid player record/);
  old.setItem(KEYS.profileKey, '{"audio":{"music":0.5}}');
  assert.deepEqual(await old.flush(), { ok: true });
  assert.equal(await savedMusic(), 0.3, 'a worker that is not ready yet cannot change the file');
  await opening.ready();
  assert.deepEqual(await profile.flush(), { ok: true });
  assert.equal(await savedMusic(), 0.5);
  const saved = await store.profile().read('settings');

  page.dispose();
  const replacement = await warm()();
  await replacement.ready();
  const next = replacement.sent;
  const current = installPlayerProfile(next.playerProfile);
  assert.equal(current.getItem(KEYS.profileKey), old.getItem(KEYS.profileKey));
  old.setItem(KEYS.profileKey, '{"audio":{"music":0.9}}');
  assert.deepEqual(await current.flush(), { ok: true });
  assert.equal(profile.getItem(KEYS.profileKey), current.getItem(KEYS.profileKey));
  assert.equal((await store.profile().read('settings')).header.generation, saved.header.generation);
  next.playerProfile.port.close();
  next.savePort.close();
  init.savePort.close();
});
