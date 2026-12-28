import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignHost } from './helpers/campaignStore.mjs';
import { registerLaneRpcHandler } from '../src/core/simLaneCommands.js';

import { save } from '../src/save/saveSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { latestContinueSave, mainMenuScreen } from '../src/ui/screens/mainMenu.js';
import { saveLoadScreen } from '../src/ui/screens/saveLoad.js';
import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const LEGACY = readFileSync(new URL('./fixtures/saves/continue-v26-free.json', import.meta.url), 'utf8');
const WHEN = '2026-10-15T10:00:00.000Z';

function currentEnvelope() {
  const prepared = save._prepareEnvelopeString(LEGACY);
  assert.equal(prepared.ok, true, 'the supported v26 fixture is playable through real migrations');
  return { fmt: 'spaceface-save', version: CURRENT_VERSION,
    savedAt: WHEN, playtimeS: 3600, data: prepared.data,
    checksum: fnv1a(JSON.stringify(prepared.data)) };
}

async function campaignPage(t) {
  const disk = await campaignHost(t, { boot: null });
  const { h, seed, root } = disk;
  const env = currentEnvelope();
  await seed('trip', '1', env);
  await seed('trip', 'auto', { ...env, savedAt: '2026-10-16T10:00:00.000Z' });
  await writeFile(join(root, 'campaigns', 'trip', 'auto.sfs'), '{truncated');
  const ctx = { bus: createBus(),
    state: { mode: 'menu', save: { currentSlot: null }, player: { ownedShips: [] },
      settings: { accessibility: { motionReduce: true } } } };
  ctx.registry = { get: createLaneSystemFacade(ctx) };
  for (const op of ['saveList', 'savePeekCardData', 'saveDelete']) {
    t.after(registerLaneRpcHandler(op, h.host.rpcHandlers.get(op)));
  }
  t.after(h.bus.on('save:deleted', payload => ctx.bus.emit('save:deleted', payload)));
  return { ...disk, ctx };
}

test('Continue chooses the newest verified SFS header, leaving damaged files for recovery', async t => {
  const { ctx, calls } = await campaignPage(t);
  const slots = await ctx.registry.get('save').listSlots();
  assert.equal(slots['trip:auto'].reason, 'damaged');
  assert.equal(slots['trip:1'].savedAt, WHEN);
  assert.deepEqual(calls.map(call => call.op), ['campaignIds', 'list'], 'listing does not request a body');
  const events = [];
  ctx.bus.on('game:load', payload => events.push(payload));
  mainMenuScreen._pick.call({
    _render() { this._latestSave = latestContinueSave(slots); },
    _showContinueFade() { events.push('fade'); },
  }, ctx, 'continue');
  assert.deepEqual(events, ['fade', { slot: 'trip:1', savedAt: WHEN, continued: true }]);
});

// Extend the fake DOM with the tree operations the Load screen mounts with.
function saveDom() {
  const doc = fakeDom(), make = doc.createElement;
  doc.createElement = (tag) => {
    const node = make(tag);
    node.remove = () => {
      if (node.parentNode) {
        const siblings = node.parentNode.children;
        siblings.splice(siblings.indexOf(node), 1);
        node.parentNode = null;
      }
    };
    const asNode = child => typeof child === 'string'
      ? Object.assign(make('#text'), { textContent: child }) : child;
    node.appendChild = child => {
      child = asNode(child); child.remove?.(); child.parentNode = node;
      node.children.push(child); return child;
    };
    node.insertBefore = (child, ref) => {
      child.remove?.(); child.parentNode = node;
      const at = node.children.indexOf(ref);
      node.children.splice(at < 0 ? node.children.length : at, 0, child); return child;
    };
    node.append = (...children) => children.forEach(child => node.appendChild(child));
    node.prepend = (...children) => children.reverse().forEach(child => node.insertBefore(asNode(child), node.firstChild));
    node.replaceChildren = (...children) => {
      for (const child of node.children) child.parentNode = null;
      node.children = []; node.append(...children);
    };
    // The non-animated list clears its old rows with innerHTML before repaint.
    Object.defineProperty(node, 'innerHTML', { set(value) { if (!value) node.replaceChildren(); } });
    node.insertAdjacentElement = (_where, child) => node.parentNode?.appendChild(child);
    node.removeEventListener = () => {};
    node.style.removeProperty = name => { delete node.style[name]; };
    node.querySelectorAll = selector => findAll(node, child => {
      if (child === node) return false;
      if (selector.startsWith('.')) return child.classList?.contains(selector.slice(1));
      return false;
    });
    node.querySelector = selector => node.querySelectorAll(selector)[0] || null;
    node.getContext = () => null;
    return node;
  };
  return doc;
}

async function mountLoad(t) {
  const { ctx, seed } = await campaignPage(t);
  const keys = ['document', 'matchMedia', 'Worker'];
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  const doc = saveDom();
  Object.assign(globalThis, { document: doc, Worker: undefined,
    matchMedia: () => ({ matches: true }) });
  const root = doc.createElement('div');
  t.after(() => {
    saveLoadScreen.onHide();
    saveLoadScreen.dispose();
    keys.forEach((key, i) => {
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i]);
      else delete globalThis[key];
    });
  });
  const reads = t.mock.method(saveLoadScreen, '_readCampaigns');
  saveLoadScreen.mount(root, ctx);
  saveLoadScreen.onShow(ctx);
  const rows = () => Object.fromEntries(
    findAll(root, node => node.dataset?.id && node.classList?.contains('sf-slot'))
      .map(node => [node.dataset.id, node]));
  return { ctx, doc, root, seed, rows, settled: () => reads.mock.calls.at(-1).result };
}

test('mounted Load reads fresh headers on open and after a deletion receipt', async t => {
  const { ctx, root, rows, seed, settled } = await mountLoad(t);
  assert.ok(!rows()['trip:1'], 'no provisional card before the asynchronous list resolves');
  await settled();
  assert.equal(rows()['trip:1'].classList.contains('empty'), false);
  assert.doesNotMatch(rows()['trip:1'].textContent, /Campaign \d+ · /, 'one campaign keeps room for the save name');
  assert.match(rows()['trip:1'].textContent, /played/);
  assert.match(rows()['trip:auto'].textContent, /Damaged save/);
  const sub = findAll(root, node => node.classList?.contains('k-t-emph'))[0];
  assert.match(sub.textContent, /Oct 15, 2026/, 'last flown follows the readable slot');
  await seed('second', '1', { ...currentEnvelope(), savedAt: '2026-10-17T10:00:00.000Z' });
  assert.equal(await ctx.registry.get('save').deleteSlot('trip:auto'), true);
  await settled();
  assert.ok(!rows()['trip:auto']);
  assert.match(rows()['second:1'].textContent, /played/);
  const first = rows()['trip:1'].textContent.match(/Campaign (\d+) · /);
  const second = rows()['second:1'].textContent.match(/Campaign (\d+) · /);
  assert.ok(first && second && first[1] !== second[1], 'multiple campaigns retain distinct prefixes');
  assert.match(rows()['trip:1'].textContent, /played/, 'same slot name in two campaigns stays distinct');
  assert.match(sub.textContent, /Oct 17, 2026/);
});

test('the Load screen keys match the words they print and reach the same verbs', async t => {
  const { ctx, root, doc, settled } = await mountLoad(t);
  await settled();
  const footWord = (action) => findAll(root, node => node.dataset?.action === action)[0];
  const exportBtn = footWord('export');
  assert.equal(exportBtn?.getAttribute('aria-keyshortcuts'), 'E', 'Export prints its key');
  const exportCap = findAll(exportBtn, node => node.classList?.contains('dp-kbd'))[0];
  assert.equal(exportCap?.textContent, 'E', 'the E cap is on the Export word');
  let exports = 0;
  const original = saveLoadScreen._export;
  saveLoadScreen._export = () => { exports += 1; };
  t.after(() => { saveLoadScreen._export = original; });
  assert.equal(saveLoadScreen.onKey({ key: 'e', target: doc.body }, ctx), true,
    'E is claimed while the Load screen is top');
  assert.equal(exports, 1, 'E runs the Export verb, not a second path');
});

test('a late campaign write is visible on the next facade read without a sync event', async t => {
  const { ctx, seed } = await campaignPage(t);
  const facade = ctx.registry.get('save');
  const before = await facade.listSlots();
  assert.equal(latestContinueSave(before).slot, 'trip:1');
  await seed('new', 'quick', { ...currentEnvelope(), savedAt: '2026-10-17T10:00:00.000Z' });
  assert.equal(latestContinueSave(await facade.listSlots()).slot, 'new:quick');
  assert.equal(before['new:quick'], undefined, 'previous reads are detached');
});

test('paused SFS completion and delete wake the worker reply queue without advancing simulation', async t => {
  const source = readFileSync(new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url), 'utf8');
  const start = source.indexOf('function requestAsyncSaveReply()');
  const end = source.indexOf('let localClockWakeChannel', start);
  assert.ok(start >= 0 && end > start);
  const ticks = [];
  let wake;
  const { h, save, store } = await campaignHost(t, {
    hostOptions: { onAsyncSaveReady: () => wake?.() },
    initExtra: { bridgeAll: true },
  });
  await h.send(0, { kind: 'mode', mode: 'paused' });
  const time = h.state.simTime;
  const scope = {
    chain: Promise.resolve(),
    simulation: h.lane,
    localClock: { enabled: true, stopped: false, active: false, scale: 0,
      saveReplyQueued: false, lifecycleGeneration: 0 },
    runLocalClockTick: async force => {
      assert.equal(force, true);
      const reply = await h.send(0);
      ticks.push(...reply.events.map(event => event.t));
    },
    postErrorToMain: message => { throw new Error(message.message); },
  };
  runInNewContext(source.slice(start, end), scope);
  wake = scope.requestAsyncSaveReply;
  assert.equal(await save.saveAsync('quick'), true);
  await scope.chain;
  assert.ok(ticks.includes('save:completed'));
  ticks.length = 0;
  const [id] = await store.campaignIds();
  assert.equal(await save.deleteSlot(id + ':quick'), true);
  await scope.chain;
  assert.ok(ticks.includes('save:deleted'));
  assert.equal(h.state.simTime, time);
});
