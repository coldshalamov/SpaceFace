import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { addCargo } from '../src/systems/cargo.js';
import { economy as economyProto } from '../src/systems/economy.js';
import { createUiInput } from '../src/ui/input.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';

class Target {
  constructor() { this.body = { tagName: 'BODY' }; this.activeElement = this.body; this.documentElement = { classList: { add() {}, remove() {} } }; }
  addEventListener() {}
  removeEventListener() {}
  getElementById() { return null; }
}
function harness(withCargo) {
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  globalThis.document = new Target(); globalThis.window = new Target();
  const state = createGameState(42); state.mode = 'flight'; state.player.credits = 5000;
  state.run = { kind: 'adventure', phase: 'active' };
  if (withCargo) assert.ok(addCargo(state, 'cmdty_filament_sample', 1));
  const bus = createBus();
  const economy = Object.create(economyProto);
  economy.init({ state, bus, registry: { get: () => null }, helpers: {} });
  economy._rng = () => 0;
  const deck = { spec: null, offerDecision(spec) { this.spec = spec; return true; },
    hasDecision() { return !!this.spec; }, updateDecision(id, changes) { Object.assign(this.spec, changes); },
    resolveDecision() { this.spec = null; } };
  setPromptDeck(deck);
  const input = createUiInput({ state, bus }, { isOpen: () => false, getActiveScreenDef: () => null, pushScreen() {}, popScreen() {} });
  const docks = [], scans = [];
  bus.on('dock:docked', p => docks.push(p));
  bus.on('contraband:scanned', p => scans.push(p));
  bus.emit('dock:range', { stationId: 'station_helios', inRange: true });
  return { state, bus, deck, docks, scans, close() { input.dispose(); setPromptDeck(null); globalThis.document = previousDocument; globalThis.window = previousWindow; } };
}

test('ordinary dock proceeds without a biohazard question', () => {
  const h = harness(false);
  try { h.bus.emit('touch:uiAction', { action: 'dock' }); assert.equal(h.deck.spec, null); assert.equal(h.docks.length, 1); }
  finally { h.close(); }
});

test('declaring a live lot holds ingress, charges the fee and keeps the cargo', () => {
  const h = harness(true); const realTimeout = globalThis.setTimeout; let finish;
  globalThis.setTimeout = fn => { finish = fn; return 1; };
  try {
    h.bus.emit('touch:uiAction', { action: 'dock' });
    assert.equal(h.docks.length, 0); assert.equal(h.deck.spec.headline, 'Biohazard cargo aboard');
    h.deck.spec.onChoose('declare'); assert.equal(h.docks.length, 0); assert.ok(finish);
    finish(); assert.equal(h.docks.length, 1); assert.equal(h.docks[0].biohazardChoice, 'declare');
    assert.equal(h.state.player.credits, 4900); assert.equal(h.state.player.cargo.items.cmdty_filament_sample, 1);
  } finally { globalThis.setTimeout = realTimeout; h.close(); }
});

test('hiding a live lot resolves through the existing customs fine and seizure', () => {
  const h = harness(true);
  try {
    h.bus.emit('touch:uiAction', { action: 'dock' }); assert.equal(h.docks.length, 0);
    h.deck.spec.onChoose('hide');
    assert.equal(h.docks.length, 1); assert.equal(h.docks[0].biohazardChoice, 'hide');
    assert.equal(h.scans.length, 1); assert.ok(h.scans[0].fine > 0);
    assert.ok(h.state.player.credits < 5000); assert.ok(!h.state.player.cargo.items.cmdty_filament_sample);
  } finally { h.close(); }
});
