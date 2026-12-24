// Row 21 (HUNT-FIX-WORLD-5): in Ceres every scan pulse's SCAN RETURN card was replaced one tick
// later by the spectrum row, so distress, salvage and cache returns never kept a Track button.
// Spectrum returns get their own deck card; both cards stack and the scanner card keeps its verb.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createPromptDeck, setPromptDeck } from '../src/ui/promptDeck.js';
import { createSignalInvestigationPrompt } from '../src/ui/signalInvestigationPrompt.js';
import { promptDeckDocument } from './helpers/promptDeckDocument.mjs';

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
