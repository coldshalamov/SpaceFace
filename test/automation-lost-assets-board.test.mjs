// The operations board paints the persistent lost-assets list on its own refresh, on the main thread.
// It used to be monkey-patched in by the sim's AutomationSystem through import('../ui/automationSummary.js'),
// which in the retail build dragged the page boot into the sim worker (12-13) and never reached the page's board.
import test from 'node:test';
import assert from 'node:assert/strict';
import { automation } from '../src/systems/automation.js';
import { automationScreen } from '../src/ui/screens/automationPanel.js';

class FakeNode {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.attrs = {}; this.style = {}; this.textContent = ''; this.parent = null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
  querySelector(selector) {
    assert.equal(selector, '[data-lost-assets]');
    return this.children.find(c => 'lostAssets' in c.dataset) || null;
  }
}

test('a loss the sim records shows on the operations board at its next refresh', () => {
  const state = { simTime: 12, automation: { meta: { lostAssetsLog: [] } } };
  // The live writer: AutomationSystem._loseAsset appends the row the board reads.
  automation._loseAsset.call({ state, meta: () => state.automation.meta, bus: { emit() {} } },
    'drone', { id: 'drone-1' }, 240, 'sector_helios_prime');

  const previous = globalThis.document;
  globalThis.document = { createElement: tag => new FakeNode(tag) };
  try {
    const body = new FakeNode('div');
    const board = Object.create(automationScreen);
    Object.assign(board, {
      _root: body, _els: { body }, _bodySig: 'same', _bodySignature: () => 'same',
      _syncHeader() {}, _syncTabs() {},
    });
    board.refresh({ state });
    const list = body.querySelector('[data-lost-assets]');
    assert.ok(list, 'the board carries the lost-assets list');
    assert.match(list.textContent, /^drone · .+ · 240 cr$/);
    assert.equal(list.attrs['aria-label'], 'Lost assets');
    assert.equal(list.style.whiteSpace, 'pre-line', 'each loss reads on its own line');

    state.automation.meta.lostAssetsLog.length = 0;
    board.refresh({ state });
    assert.equal(body.querySelector('[data-lost-assets]'), null, 'an empty log leaves no stale list');
  } finally {
    if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
  }
});
