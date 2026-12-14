// Row 21 (HUNT-FIX-WORLD-5): in Ceres every scan pulse's SCAN RETURN card was replaced one tick
// later by the spectrum row, so distress, salvage and cache returns never kept a Track button.
// Spectrum returns get their own deck card; both cards stack and the scanner card keeps its verb.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createPromptDeck, setPromptDeck } from '../src/ui/promptDeck.js';
import { createSignalInvestigationPrompt } from '../src/ui/signalInvestigationPrompt.js';

const SCANNER_ROW = {
  id: 'signal:salvage-cache-7',
  classification: 'SALVAGE',
  confidence: 0.52,
  trackable: true,
  manualInvestigation: false,
  detail: 'Hull plate cache adrift off the lane.',
  strength: 0.44,
  distance: 820,
  scanCount: 2,
  pos: { x: 820, z: 0 },
};

const SPECTRUM_ROW = {
  id: 'spectrum:spectrum_echo_gallery',
  classification: 'UNRESOLVED RETURN',
  confidence: 0.3,
  trackable: true,
  manualInvestigation: true,
  detail: 'Move and pulse again',
  strength: 0.2,
  distance: 0,
  scanCount: 2,
  pos: { x: 0, z: 0 },
  spectrum: { caseId: 'spectrum_echo_gallery', revealed: false, resolved: false, tracks: [] },
};

function batch(row) {
  return { sectorId: 'sector_ceres_belt', scannedAt: 1, primary: row, signals: [row], total: 1 };
}

function buttonsUnder(node, out = []) {
  for (const child of node.children || []) {
    if (child.dataset && child.dataset.choiceId) out.push(child);
    buttonsUnder(child, out);
  }
  return out;
}

test('a spectrum return takes its own card and leaves the SCAN RETURN card with Track', () => {
  const sim = createSimulation({ seed: 4701, systems: [] });
  const { state, bus } = sim;
  state.mode = 'flight';
  const previous = globalThis.document;
  const doc = promptDeckDocument(1280, 800);
  globalThis.document = doc;
  const deck = createPromptDeck({ document: doc, state, bus });
  setPromptDeck(deck);
  const prompt = createSignalInvestigationPrompt({ state, bus });
  const tracked = [];
  bus.on('signal:track', (payload) => tracked.push(payload));

  try {
    // The scanner's ordinary pulse batch, then the spectrum row the system publishes next tick.
    bus.emit('signal:scanResults', batch(SCANNER_ROW));
    assert.equal(deck.hasDecision('signal:results'), true, 'scanner card raised');
    bus.emit('signal:scanResults', batch(SPECTRUM_ROW));

    assert.equal(deck.hasDecision('signal:results'), true, 'scanner card survives the spectrum row');
    assert.equal(deck.hasDecision('signal:spectrum'), true, 'spectrum row has its own card');
    const ids = deck.el.children.map((node) => node.dataset && node.dataset.deckId).filter(Boolean);
    assert.deepEqual(new Set(ids), new Set(['signal:results', 'signal:spectrum']), JSON.stringify(ids));

    // The scanner card is on the deck with its Track verb still offered.
    const scannerFrame = deck.el.children.find((node) => node.dataset?.deckId === 'signal:results');
    assert.ok(scannerFrame, 'scanner frame mounted');
    assert.ok(buttonsUnder(scannerFrame).some((btn) => btn.dataset.choiceId === 'track'),
      'SCAN RETURN still carries its Track button');

    assert.equal(prompt.track('test'), true, 'track routes through the deck');
    assert.equal(tracked.length, 1, JSON.stringify(tracked));
    assert.equal(tracked[0].signalId, SCANNER_ROW.id, 'Track claims the scanner record, not the spectrum case');

    // Leaving the sector clears the spectrum card with the rest of the deck.
    bus.emit('sector:exit', { from: 'sector_ceres_belt', to: 'sector_other' });
    assert.equal(deck.hasDecision('signal:spectrum'), false, 'sector exit removes the spectrum card');
    assert.equal(deck.hasDecision('signal:results'), false, 'sector exit clears the scanner card too');
  } finally {
    prompt.destroy();
    deck.destroy();
    setPromptDeck(null);
    globalThis.document = previous;
    sim.dispose();
  }
});

// Existing deterministic Prompt Deck DOM fixture, copied from test/ceres-anchor-winching.test.mjs;
// not browser layout evidence.
function promptDeckDocument(width, height) {
  const listeners = new Map();
  const make = (tagName) => {
    const node = {
      tagName, id: '', className: '', textContent: '', hidden: false, disabled: false,
      children: [], attrs: {}, dataset: {}, listeners: {}, parentNode: null,
      style: { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } },
      get firstElementChild() { return this.children[0] || null; },
      get lastElementChild() { return this.children.at(-1) || null; },
      get nextElementSibling() {
        const siblings = this.parentNode?.children || [];
        return siblings[siblings.indexOf(this) + 1] || null;
      },
      get childElementCount() { return this.children.length; },
      appendChild(child) { detach(child); child.parentNode = this; this.children.push(child); return child; },
      append(...children) { for (const child of children) this.appendChild(child); },
      insertBefore(child, ref) {
        if (child === ref) return child;
        detach(child); child.parentNode = this;
        const index = ref ? this.children.indexOf(ref) : -1;
        if (index < 0) this.children.push(child); else this.children.splice(index, 0, child);
        return child;
      },
      replaceChildren(...children) { for (const child of [...this.children]) detach(child); this.append(...children); },
      remove() { detach(this); },
      contains(target) { return target === this || this.children.some((child) => child.contains(target)); },
      // Class selectors only (Prompt Deck's open-card mirror asks for '.sf-prompt').
      querySelector(selector) {
        const cls = selector.startsWith('.') ? selector.slice(1) : null;
        if (!cls) throw new Error(`fixture querySelector supports class selectors only: ${selector}`);
        for (const child of this.children) { if (child.classList.contains(cls)) return child; const hit = child.querySelector(selector); if (hit) return hit; }
        return null;
      },
      setAttribute(name, value) { this.attrs[name] = String(value); },
      getAttribute(name) { return this.attrs[name] ?? null; },
      removeAttribute(name) { delete this.attrs[name]; },
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
      removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((item) => item !== fn); },
      click() { for (const fn of this.listeners.click || []) fn({ target: this, preventDefault() {}, stopPropagation() {} }); },
    };
    function detach(child) {
      const siblings = child.parentNode?.children;
      const index = siblings?.indexOf(child) ?? -1;
      if (index >= 0) siblings.splice(index, 1);
      child.parentNode = null;
    }
    node.classList = {
      add(...names) { node.className = [...new Set([...node.className.split(/\s+/), ...names])].filter(Boolean).join(' '); },
      remove(...names) { node.className = node.className.split(/\s+/).filter((name) => name && !names.includes(name)).join(' '); },
      contains(name) { return node.className.split(/\s+/).includes(name); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !node.classList.contains(name) : !!force;
        if (shouldAdd) node.classList.add(name); else node.classList.remove(name);
        return shouldAdd;
      },
    };
    return node;
  };
  const head = make('head');
  const body = make('body');
  body.id = 'ui-root';
  const documentElement = make('html');
  documentElement.classList.add('sf-reduce-motion');
  const viewListeners = new Map();
  const defaultView = {
    innerWidth: width,
    innerHeight: height,
    addEventListener(type, fn) { (viewListeners.get(type) || viewListeners.set(type, new Set()).get(type)).add(fn); },
    removeEventListener(type, fn) { viewListeners.get(type)?.delete(fn); },
  };
  const doc = {
    head, body, documentElement, defaultView,
    createElement: make,
    getElementById(id) {
      if (id === 'ui-root') return body;
      const find = (node) => node.id === id ? node : node.children.map(find).find(Boolean) || null;
      return find(head) || find(body);
    },
    addEventListener(type, fn) { (listeners.get(type) || listeners.set(type, new Set()).get(type)).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, event) { for (const fn of listeners.get(type) || []) fn({ ...event, preventDefault() {}, stopImmediatePropagation() {} }); },
  };
  return doc;
}
