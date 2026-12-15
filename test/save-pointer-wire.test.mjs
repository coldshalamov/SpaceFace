import test from 'node:test';
import assert from 'node:assert/strict';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { installPlayerProfile, openPlayerProfile } from '../src/save/store/playerProfile.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import KEYS from '../src/save/storageKeys.json' with { type: 'json' };

test('title init transfers one profile after open and replacement revokes the old port', async t => {
  const { store, request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const profile = openPlayerProfile(store, 'test');
  const gate = Promise.withResolvers();
  host.playerReady = gate.promise;
  host.connectPlayer = profile.connectPlayer;
  const page = new SimWorkerHost(host);
  t.after(() => page.dispose());
  function start() {
    const init = Promise.withResolvers();
    const channel = page.start({
      WorkerImpl: class {
        postMessage(msg, transfer) {
          if (msg.kind === 'init') init.resolve(structuredClone(msg, { transfer }));
        }
        terminate() {}
      },
      initFields: { withPoseChannel: false, get settings() {
        return JSON.parse(profile.getItem(KEYS.profileKey));
      } },
      censusFetchText: async () => '{}',
    });
    channel.raw.onmessage({ data: { kind: 'boot' } });
    return init.promise;
  }
  const opening = start();
  await profile.ready;
  profile.setItem(KEYS.profileKey, '{"audio":{"music":0.3}}');
  gate.resolve();
  const init = await opening;
  assert.equal(init.settings.audio.music, 0.3);
  assert.ok(init.savePort);
  const old = installPlayerProfile(init.playerProfile);
  assert.equal(JSON.parse(old.getItem(KEYS.profileKey)).audio.music, 0.3);
  assert.throws(() => old.setItem('sf.save.quick', '{}'), /Invalid player record/);
  old.setItem(KEYS.profileKey, '{"audio":{"music":0.5}}');
  assert.deepEqual(await old.flush(), { ok: true });
  const saved = await store.profile().read('settings');
  assert.equal(JSON.parse(new TextDecoder().decode(saved.payload)).audio.music, 0.5);
  page.dispose();
  const next = await start();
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
