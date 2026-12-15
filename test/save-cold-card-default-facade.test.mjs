import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBus } from '../src/core/eventBus.js';
import { registerLaneRpcHandler } from '../src/core/simLaneCommands.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { saveLoadScreen } from '../src/ui/screens/saveLoad.js';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { campaignIo } from '../src/save/store/saveIoWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

// A small Ring campaign written with the production SFS encoder.
async function writeRing(store, { scarCount = 17, grudge = true, unreadable = false } = {}) {
  const scars = Array.from({ length: scarCount }, (_, i) => ({
    id: `slam:${i + 1}:port bow`, cause: 'slam', surface: 'craft', band: 'hard',
    facing: 'port bow', atT: i + 1, tick: i + 1, patchedAtT: null,
  }));
  const data = {
    entities: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } },
    player: { activeShipIndex: 0, heat: 0, bounty: 0, ownedShips: [{
      defId: 'ship_kestrel', fittings: [], livingHull: {
        schema: 'spaceface.livingHull.v1', historyVersion: 2, scars,
        repairPatches: 0, killTally: 0, updatedAtT: 17,
      },
    }] },
    aceMemory: grudge ? { ace_edda: { id: 'ace_edda', name: 'Edda', fled: true,
      defeated: false, returnTier: 1, fleeCount: 1, returnsBigger: true } } : {},
  };
  const meta = { savedAt: '2026-11-05T03:40:00.000Z', playtimeS: 180,
    credits: 5000, shipName: 'ship_kestrel', label: 'Cracker Run' };
  const campaignId = 'ring', slot = 'quick';
  const handle = store.campaign(campaignId);
  if (unreadable) {
    // The SFS header is intact, but its payload isn't a save envelope.
    await handle.write(slot, { kind: 'campaign', campaignId, schema: CURRENT_VERSION, gameVersion: 'test',
      savedAt: meta.savedAt, generation: 1, playtime: meta.playtimeS, card: meta }, new TextEncoder().encode('{'));
  } else {
    const descriptor = { fmt: 'spaceface-save', version: CURRENT_VERSION, slot, ...meta };
    const result = await campaignIo(store, { op: 'write', campaignId, slot, descriptor, data, card: meta, options: {} });
    assert.equal(result.ok, true);
  }
  return handle.raw(slot);
}

let host;
before(async () => {
  host = createSimHost();
  await host.init({ profile: 'production', seed: 4242,
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) });
  for (const op of ['saveList', 'savePeekCardData']) assert.equal(typeof host.host.rpcHandlers.get(op), 'function');
});
after(() => host?.shutdown());

// Extend the existing DOM stub only with normal DOM tree operations used by Save.
// Forced colours selects its non-animated layout; canvas has no graphics context.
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

async function mountColdCard(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sf-cold-card-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createSaveFileStore(createSaveFileHost(dir).request);
  const raw = await writeRing(store, options);
  const owner = host.host.registry.get('save');
  owner.helpers.saveFileStore = store;

  const keys = ['document', 'matchMedia', 'Worker'];
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  const doc = saveDom();
  Object.assign(globalThis, { document: doc, Worker: undefined, matchMedia: () => ({ matches: true }) });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ctx = { bus: createBus(), state: { mode: 'menu', save: { currentSlot: null },
    player: { ownedShips: [] }, settings: { accessibility: { motionReduce: true } } } };
  ctx.registry = { get: createLaneSystemFacade(ctx) };
  // Observe the real lane's requests and await the disk and RPC continuations.
  const lists = [], previews = [];
  const connect = (op, calls) => registerLaneRpcHandler(op, args => {
    const result = host.host.rpcHandlers.get(op)(args);
    calls.push({ args, result });
    return result;
  });
  const offList = connect('saveList', lists);
  const offPreview = connect('savePeekCardData', previews);
  const screen = saveLoadScreen, root = doc.createElement('div');
  t.after(() => {
    screen.onHide(); screen.dispose(); offList(); offPreview();
    delete owner.helpers.saveFileStore;
    keys.forEach((key, i) => {
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i]);
      else delete globalThis[key];
    });
  });
  const fields = () => Object.fromEntries(findAll(root, node => node.dataset?.portraitField)
    .map(node => [node.dataset.portraitField, node.textContent]));
  const headers = async () => {
    const result = await lists.at(-1).result;
    await new Promise(setImmediate);
    return result.value;
  };
  const settle = async () => {
    t.mock.timers.tick(180);
    await previews.at(-1).result;
    await new Promise(setImmediate);
  };
  screen.mount(root, ctx);
  screen.onShow(ctx);
  const cards = await headers();
  return { ctx, screen, fields, store, raw, headers, settle, cards, previews, lists };
}

test('mounted Load lists verified campaign headers before requesting any body', async t => {
  const card = await mountColdCard(t);
  assert.deepEqual(Object.keys(card.cards), ['ring:quick']);
  assert.equal(card.cards['ring:quick'].generation, 1);
  assert.equal(card.previews.length, 0);
  assert.equal(card.fields().scars, 'Record not read');
  assert.equal(card.fields().grudge, 'Record not read');
});

test('the default facade reads the selected SFS portrait once, and reopens with fresh headers', async t => {
  const card = await mountColdCard(t);
  await card.settle();
  const fields = card.fields();
  assert.match(fields.scars, /port bow, hard.*and 14 more/);
  assert.match(fields.grudge, /Edda hates you/);
  assert.equal(fields.repairs, 'No yard repairs');
  assert.deepEqual(card.previews.map(call => call.args), [{ slot: 'ring:quick', backup: false }]);
  assert.deepEqual(await card.store.campaign('ring').raw('quick'), card.raw, 'preview preserves the SFS bytes');
  card.screen.refresh(card.ctx);
  assert.deepEqual(card.fields(), fields);
  assert.equal(card.previews.length, 1);
  card.screen.onHide();
  const replacement = await writeRing(card.store, { scarCount: 4, grudge: false });
  card.screen.onShow(card.ctx);
  const cards = await card.headers();
  assert.equal(card.lists.length, 2);
  assert.equal(cards['ring:quick'].generation, 2);
  assert.equal(card.fields().scars, 'Record not read', 'never paint the superseded portrait');
  await card.settle();
  assert.match(card.fields().scars, /and 1 more/);
  assert.equal(card.fields().grudge, 'No one hunts you');
  assert.equal(card.previews.length, 2);
  assert.deepEqual(await card.store.campaign('ring').raw('quick'), replacement);
});

test('unreadable payload stays unknown after the production owner refuses it', async t => {
  const card = await mountColdCard(t, { unreadable: true });
  await card.settle();
  assert.equal(card.fields().scars, 'Record not read');
  assert.equal(card.fields().grudge, 'Record not read');
  assert.equal(card.previews.length, 1);
  assert.deepEqual(await card.store.campaign('ring').raw('quick'), card.raw);
});

test('a verified clean campaign shows factual clean history only after preview', async t => {
  const card = await mountColdCard(t, { scarCount: 0, grudge: false });
  assert.equal(card.fields().scars, 'Record not read');
  await card.settle();
  assert.equal(card.fields().scars, 'Clean plates');
  assert.equal(card.fields().grudge, 'No one hunts you');
});
