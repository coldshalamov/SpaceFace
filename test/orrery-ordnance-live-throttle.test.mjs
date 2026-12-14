// While a power flash or aimed grip is live, the ordnance model refreshes at 10 Hz, not every frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountOrreryCluster, readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { previewOrdnanceState } from './fixtures/previewOrdnanceState.mjs';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';
import { enableHtmlMarkup } from './helpers/fake-dom-markup.mjs';

function installDom() {
  const prev = { doc: globalThis.document, win: globalThis.window };
  const doc = enableHtmlMarkup(fakeDom());
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.remove = () => {
      if (node.parentNode) node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
      node.parentNode = null;
    };
    return node;
  };
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const canvas = doc.createElement('canvas');
  canvas.id = 'gl-canvas';
  canvas.dispatchEvent = () => true;
  const lookup = doc.getElementById;
  doc.getElementById = (id) => (id === 'gl-canvas' ? canvas : lookup(id));
  globalThis.document = doc;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } };
  return { doc, restore() { globalThis.document = prev.doc; globalThis.window = prev.win; } };
}

const socket6 = (root) => findAll(root, (n) => n.getAttribute && n.getAttribute('data-slot') === '6')[0];

function countedState() {
  const state = previewOrdnanceState();
  state.entities.get(1).data.defId = 'ship_kestrel';
  let reads = 0;
  let fields = state.fields;
  Object.defineProperty(state, 'fields', { get() { reads++; return fields; }, set(v) { fields = v; }, configurable: true });
  return { state, reads: () => reads };
}

test('the mounted Rope key follows the displayed line between slow HUD updates', () => {
  const t = installDom();
  const { state } = countedState();
  const root = t.doc.createElement('div');
  const mounted = mountOrreryCluster(root, state, {});
  try {
    const player = state.entities.get(state.playerId);
    const keyword = () => findAll(socket6(root), n => n.className === 'orr-cluster__keyword')[0].textContent;
    mounted.update(state, player, true);
    assert.equal(keyword(), 'Let go');
    // The presentation owner can release ahead of the next player snapshot.
    state.render = { combatLine: { managed: true, tether: null } };
    mounted.update(state, player, false);
    assert.equal(keyword(), 'Rope');
    state.render.combatLine.tether = { targetId: 11, attachmentId: 'att_000001' };
    mounted.update(state, player, false);
    assert.equal(keyword(), 'Let go');
    assert.match(socket6(root).getAttribute('aria-label'), /Let go/);
  } finally {
    mounted.dispose();
    t.restore();
  }
});

test('a held or flashing power rebuilds the ordnance model at 10 Hz, not every frame', () => {
  const t = installDom();
  const realPerf = globalThis.performance;
  let clock = 1000;
  Object.defineProperty(globalThis, 'performance', { value: { now: () => (clock += 16.7) }, configurable: true, writable: true });
  try {
    const { state, reads } = countedState();
    const root = t.doc.createElement('div');
    const mounted = mountOrreryCluster(root, state, {});
    const player = state.entities.get(state.playerId);

    // Reads of state.fields per single readOrdnanceModel call.
    const before = reads();
    readOrdnanceModel(state, null);
    const perCall = reads() - before;
    assert.ok(perCall > 0, 'the ordnance path reads state.fields, so it can be counted');

    state.input = { actions: {} };
    mounted.update(state, player, false);
    const base = reads();
    state.input.actions = { tetherFire: true };
    mounted.update(state, player, false);
    assert.match(socket6(root).className, /is-firing/, 'the Line socket flashes on the press edge');
    state.input.actions = {};
    for (let i = 0; i < 30; i++) mounted.update(state, player, false);
    const rebuilds = Math.round((reads() - base) / perCall);
    assert.ok(rebuilds >= 4 && rebuilds <= 8, `ordnance rebuilt ${rebuilds} times over ~500 ms (was ~25 per-frame)`);
    assert.doesNotMatch(socket6(root).className, /is-firing/, 'the flash clears after it expires');
    mounted.dispose();
  } finally {
    Object.defineProperty(globalThis, 'performance', { value: realPerf, configurable: true, writable: true });
    t.restore();
  }
});
