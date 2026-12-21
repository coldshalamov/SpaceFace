import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { createEncounterChoicePrompt } from '../src/ui/encounterChoicePrompt.js';
import { createUiInput } from '../src/ui/input.js';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';

// The fake document helper registers every listener on one flat list. Real keydown routing at the
// document uses two phases: capture listeners (promptDeck + input guards) then bubble listeners
// (ui/input.js's Pause router). stopImmediatePropagation / stopPropagation must cut that short.
function wireDocument(doc) {
  const listeners = new Map();
  doc.addEventListener = (type, fn, options = false) => {
    const capture = options === true || !!options?.capture;
    const rows = listeners.get(type) || [];
    rows.push({ fn, capture });
    listeners.set(type, rows);
  };
  doc.removeEventListener = (type, fn, options = false) => {
    const capture = options === true || !!options?.capture;
    const rows = listeners.get(type) || [];
    listeners.set(type, rows.filter((row) => row.fn !== fn || row.capture !== capture));
  };
  return function dispatchKey(init = {}) {
    const event = {
      key: 'Escape', code: 'Escape', target: doc.body, repeat: false,
      ctrlKey: false, altKey: false, metaKey: false, shiftKey: false,
      defaultPrevented: false, propagationStopped: false, immediateStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() { this.immediateStopped = true; this.propagationStopped = true; },
      ...init,
    };
    const rows = [...(listeners.get('keydown') || [])];
    for (const capture of [true, false]) {
      for (const row of rows) {
        if (row.capture !== capture) continue;
        row.fn(event);
        if (event.immediateStopped) return event;
      }
      if (event.propagationStopped) return event;
    }
    return event;
  };
}

test('the first Escape during a live Swarm round opens Pause even with a wager decision up', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const doc = promptDeckDocument(1280, 720);
  const dispatchKey = wireDocument(doc);
  globalThis.document = doc;
  globalThis.window = doc.defaultView;

  const state = {
    mode: 'flight',
    simTime: 10,
    ui: {},
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm' },
  };
  const bus = createBus();
  const screens = [];
  const screenManager = {
    isOpen: () => screens.length > 0,
    pushScreen: (id) => { screens.push(id); },
    popScreen: () => screens.pop(),
    top: () => screens.at(-1) ?? null,
    getActiveScreenDef: () => null,
  };
  const deck = createPromptDeck({ document: doc, state, bus });
  const adapter = createEncounterChoicePrompt({ document: doc, state, bus });
  const input = createUiInput({ state, bus }, screenManager);
  const verdicts = [];
  bus.on('swarm:eventVerdict', (payload) => verdicts.push(payload));
  try {
    // The real round-start emitter payload carries no Kiln offer any more: the bet moved
    // to the between-round breath and raises no card in flight.
    bus.emit('run:waveStarted', { wave: 1, tick: 0, runToken: 'tidy3-run' });
    assert.equal(deck.hasDecision('swarm:kiln'), false, 'no Kiln card in flight');
    // A live deck decision of the kind the deck still owns (an arena-event wager):
    bus.emit('swarm:eventTelegraphed', {
      eventId: 'tidy3-event', wave: 1, name: 'Tidy3', telegraph: 'Hold fast.', wager: { score: 10 },
    });
    assert.equal(deck.hasDecision('swarm:event-wager'), true, 'a wager decision is live');
    assert.equal(deck.el.hidden, false);

    dispatchKey();

    assert.deepEqual(screens, ['pause'], 'the first Escape opens Pause exactly once');
    assert.equal(deck.hasDecision('swarm:event-wager'), true, 'Escape must not pass the wager or resolve the decision');
    assert.deepEqual(verdicts, [], 'no wager verdict is emitted by Escape');
  } finally {
    input.dispose();
    adapter.destroy();
    deck.destroy();
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});
