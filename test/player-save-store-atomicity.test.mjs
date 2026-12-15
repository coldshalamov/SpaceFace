import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

for (const step of ['write', 'sync', 'verify', 'backup']) {
  test('a failure after ' + step + ' preserves the prior settings and removes the temp file', async t => {
    const { store, root } = await campaignStore(t);
    const first = openPlayerProfile(store, 'test');
    await first.ready;
    first.setItem(key, '{"settings":{"uiScale":1}}');
    assert.ok((await first.flush()).ok);
    const broken = createSaveFileHost(root, { afterStep(at) { if (at === step) throw new Error('disk full'); } });
    const second = openPlayerProfile(createSaveFileStore(broken.request), 'test');
    await second.ready;
    second.setItem(key, '{"settings":{"uiScale":2}}');
    assert.equal((await second.flush()).ok, false);
    const recovered = openPlayerProfile(store, 'test');
    await recovered.ready;
    assert.equal(recovered.getItem(key), first.getItem(key));
    assert.ok(!(await readdir(join(root, 'profile'))).some(name => name.endsWith('.tmp')));
  });
}
