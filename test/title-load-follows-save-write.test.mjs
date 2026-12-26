// Save here, then Main Menu. The old simulation can disappear while its accepted write is still
// waiting on disk. The mounted title must pick up the new slot from the page writer itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBus } from '../src/core/eventBus.js';
import { registerLaneRpcHandler } from '../src/core/simLaneCommands.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { onCampaignChange, notifyCampaignChange } from '../src/save/saveSlots.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { mainMenuScreen, titleLoadAvailable } from '../src/ui/screens/mainMenu.js';
import { installDom } from './helpers/mini-dom.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

function mountTitle(t) {
  const dom = installDom();
  const doc = dom.document, create = doc.createElement;
  const priorWindow = globalThis.window;
  doc.createElement = tag => {
    const node = create(tag);
    node.dataset = new Proxy({}, {
      set(target, key, value) {
        target[key] = value;
        node.attributes['data-' + String(key).replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = String(value);
        return true;
      },
    });
    node.style.removeProperty = name => { delete node.style[name]; };
    node.getClientRects = () => [{}];
    return node;
  };
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, innerWidth: 1600, innerHeight: 900,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  doc.addEventListener = doc.removeEventListener = () => {};
  const ctx = { state: { mode: 'menu', settings: {} }, bus: createBus(),
    screenManager: { hasScreen: () => true, pushScreen() {}, syncVisibility() {} } };
  ctx.registry = { get: createLaneSystemFacade(ctx) };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  t.after(() => {
    mainMenuScreen.onHide();
    mainMenuScreen.dispose();
    dom.restore();
    globalThis.window = priorWindow;
  });
  const reads = t.mock.method(mainMenuScreen, '_readCampaigns');
  mainMenuScreen.mount(root, ctx);
  mainMenuScreen.onShow(ctx);
  return { ctx, root, reads, settled: () => reads.mock.calls.at(-1).result };
}

test('an accepted campaign save updates a mounted title after the writing simulation detaches', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sf-title-campaign-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { request } = createSaveFileHost(dir);
  const sim = createSimHost();
  await sim.init({ profile: 'production', seed: 4242,
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) });
  sim.host.registry.get('save').helpers.saveFileStore = createSaveFileStore(request);
  const off = registerLaneRpcHandler('saveList', sim.host.rpcHandlers.get('saveList'));
  t.after(() => { off(); sim.shutdown(); });

  const { ctx, root, reads, settled } = mountTitle(t);
  const load = root.querySelector('[data-action="load"]');
  const adventure = root.querySelector('[data-action="newGame"]');
  await settled();
  assert.equal(load.disabled, true);
  const { promise, resolve } = Promise.withResolvers();
  const { host } = saveWriterHarness(t, {
    transport: request,
    onAccepted(job) { if (job.op === 'write' && job.scope.kind === 'campaigns') link.close(); },
    onReceipt(receipt) { if (receipt.scope.kind === 'campaigns') resolve(receipt); },
  });
  const link = host.connect({ kind: 'campaigns' });
  const savedAt = '2026-11-05T03:40:00.000Z';
  const slot = 'quick';
  const descriptor = { fmt: 'spaceface-save', version: CURRENT_VERSION, slot, savedAt, playtimeS: 1 };
  link.port.postMessage({ id: 1, type: 'file', payload: {
    op: 'write', campaignId: 'late', slot, descriptor, card: { sectorName: 'Helios Belt' },
    data: { entities: { player: { type: 'ship' } } }, options: {},
  } });
  const receipt = await promise;
  assert.equal(receipt.ok, true, receipt.reason);
  await settled();
  assert.equal(reads.mock.callCount(), 2);
  assert.equal(load.disabled, false, 'Load is available even at one second of play');
  assert.equal(mainMenuScreen._latestSave.slot, 'late:quick');
  assert.match(root.querySelector('.sf-menu-save-summary').textContent, /Helios Belt/);
  assert.match(adventure.title, /Quick.*Helios Belt/, 'Adventure exposes the displayed slot on the visible door');

  await host.profile().write('racing', { kind: 'profile', campaignId: null, savedAt, schema: 1,
    generation: 1, gameVersion: 'test', playtime: 0, card: {} }, new Uint8Array([1]));
  await host.drain();
  assert.equal(reads.mock.callCount(), 2, 'profile writes do not wake the title');
  mainMenuScreen.onHide();
  await createSaveFileStore(request).campaign('late').delete(slot);
  notifyCampaignChange();
  assert.equal(reads.mock.callCount(), 2, 'a hidden title waits until shown');
  mainMenuScreen.onShow(ctx);
  await settled();
  assert.equal(load.disabled, true, 'returning reads headers again after deletion');
  assert.equal(adventure.title, '', 'a deleted save no longer appears in the Adventure tooltip');
});

test('a released campaign listener ignores subsequent writer receipts', () => {
  let reads = 0;
  const off = onCampaignChange(() => { reads++; });
  notifyCampaignChange();
  off();
  notifyCampaignChange();
  assert.equal(reads, 1);
});

test('Load is available for any existing save, even one with almost no play time', () => {
  assert.equal(titleLoadAvailable({ slot: 'late:quick', meta: { playtimeS: 1 } }), true);
  assert.equal(titleLoadAvailable(null), false);
});
