import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import { createEarlyPressCapture, createGameGraphWaves } from '../src/ui/gameGraphWaves.js';
import { createTitleContentLeg, presentTitle } from '../src/ui/titleEntry.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { WHOLE_SHIP_FILE_BY_DEF_ID } from '../src/data/wholeShipVisualIdentity.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';

const hull = (id) => lookupAsset(WHOLE_SHIP_FILE_BY_DEF_ID[id]).releaseGlb;
const swarm = hull('ship_hornet');
const adventure = hull('ship_kestrel');

function fixture() {
  const work = [], requests = [];
  const preferences = new Map();
  const profile = {
    getItem: key => (preferences.has(key) ? preferences.get(key) : null),
    setItem: (key, value) => preferences.set(key, value),
  };
  const win = {
    location: { protocol: 'https:' }, navigator: {},
    async fetch(url, options) { requests.push({ url, ...options }); return new Response('model'); },
  };
  const doc = {
    baseURI: 'https://example.org/build/', getElementById: () => ({ textContent: '["./runtime.js"]' }),
    createElement: () => ({}), createDocumentFragment: () => ({ appendChild: link => work.push(link.href) }),
    head: { appendChild() {} },
  };
  const bus = createBus();
  const runner = createTitleDwellRunner({ requestFrame() {} });
  const waves = createGameGraphWaves({ runner, waves: [{ id: 'boot', load: async () => work.push('graph') }] });
  runner.registerLane(waves.lane);
  const content = createTitleContentLeg({ win, doc, profile });
  const early = createEarlyPressCapture({ bus, runner, waves, onPress: content.stop });
  const show = () => presentTitle({
    win, doc, runner, early, content, loadingPresenter: { hide() { work.push('interactive'); } },
    warmDecoders() { work.push('decoder'); return new Promise(() => {}); },
  });
  return { win, doc, bus, runner, waves, early, content, show, work, requests, preferences, profile };
}

test('a slow decoder cannot delay the title and no graph hints run before paint', async () => {
  const rig = fixture();
  const visible = rig.show();
  pumpUiFrame(16);
  await visible;
  assert.equal(rig.runner.isStarted(), true);
  assert.deepEqual(rig.work, ['interactive']);
  pumpUiFrame(32);
  assert.deepEqual(rig.work, ['interactive', 'https://example.org/build/runtime.js', 'decoder']);
  await rig.content.start();
  assert.deepEqual(rig.requests.map(req => req.url), [swarm, adventure]);
  assert.ok(rig.requests.every(req => req.cache === 'force-cache' && req.priority === 'low'));
});

test('Continue before paint owns the veil, drains once and reaches the game once', async () => {
  const rig = fixture();
  const visible = rig.show();
  const payload = { slot: 'auto' };
  rig.bus.emit('game:load', payload);
  pumpUiFrame(16);
  await visible;
  await rig.waves.ready;
  assert.equal(rig.runner.isAborted(), true);
  assert.deepEqual(rig.work, ['graph', 'https://example.org/build/runtime.js']);
  assert.deepEqual(rig.early.take(), [{ name: 'game:load', payload }]);
  assert.deepEqual(rig.early.take(), []);
  assert.deepEqual(rig.requests, []);
});

test('a different setup cancels the pending model and remembers the actual door', async () => {
  const { win, doc, content, requests, preferences, profile } = fixture();
  const fetch = win.fetch;
  win.fetch = (url, options) => {
    if (url !== swarm) return fetch(url, options);
    return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason));
      content.promote('adventure');
    });
  };
  await content.start();
  assert.equal(preferences.get('sf.lastDoor'), 'adventure');
  assert.deepEqual(requests.map(req => [req.url, req.priority]), [[adventure, 'auto']]);
  win.fetch = fetch;
  requests.length = 0;
  await createTitleContentLeg({ win, doc, profile }).start();
  assert.deepEqual(requests.map(req => req.url), [adventure, swarm]);
});

test('a handoff during the first fetch stops the second, and metered links never speculate', async () => {
  const { win, doc, content, requests } = fixture();
  const fetch = win.fetch;
  win.fetch = (...args) => { content.stop(); return fetch(...args); };
  await content.start();
  assert.equal(requests[0].signal.aborted, true);
  win.navigator.connection = { saveData: true };
  await createTitleContentLeg({ win, doc }).start();
  assert.equal(requests.length, 1);
});
