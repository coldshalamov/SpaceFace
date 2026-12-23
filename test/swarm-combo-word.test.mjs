// fh2-feel-swarm-curve-32b — the named-combo word on the kill-word stencil surface:
// runSession's `run:comboSeen { id, name }` (once per combo per run) reaches the live
// swarmJuice detector, which stencils the pair name through `swarm:word`; the HUD's
// impact-popup path draws it once, one stencil at a time.
//
// Run: node --test test/swarm-combo-word.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmComboById } from '../src/data/swarmRanks.js';

function fakeNode() {
  return { textContent: '', hidden: true, dataset: {}, style: {} };
}

function boot() {
  const state = createGameState(9);
  state.mode = 'flight';
  state.simTime = 1;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, pos: { x: 30, z: -12 }, type: 'ship',
    hull: 200, hullMax: 200,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = 'active';
  state.run.wave = 2;
  swarmJuice.init({ state, bus, helpers: {}, timeEffects: createTimeEffects(state) });
  const hud = Object.create(swarmJuiceHud);
  hud.state = state;
  hud._popups = [];
  hud._calls = [];
  hud._impactPending = [];
  hud._popupPool = [fakeNode(), fakeNode()];
  return { state, bus, emitted, hud };
}

function drawWords(h) {
  const words = h.emitted.filter((x) => x.event === 'swarm:word');
  const from = h.wordCursor || 0;
  for (const e of words.slice(from)) {
    h.hud._queueImpactPopup(e.payload, e.payload.kind);
  }
  h.wordCursor = words.length;
  while (h.hud._impactPending.length) h.hud._showImpactPopup(h.hud._impactPending.shift());
}

test('a firestorm first-combination stencils FIRESTORM once through the kill-word surface', () => {
  const h = boot();
  try {
    const combo = swarmComboById('firestorm');
    // Exactly the fields runSession._fireCombo emits.
    h.bus.emit('run:comboSeen', { id: combo.id, name: combo.name });
    drawWords(h);
    const shown = h.hud._popups.filter((p) => p.kind === 'combo');
    assert.equal(shown.length, 1, 'one combo stencil is up');
    assert.equal(shown[0].text, 'FIRESTORM');
    assert.equal(shown[0].node.textContent, 'FIRESTORM');
    assert.deepEqual(shown[0].pos, { x: 30, z: -12 }, 'stencilled in the world at the ship, not on the HUD lane');

    h.bus.emit('run:comboSeen', { id: combo.id, name: combo.name });
    drawWords(h);
    assert.equal(h.hud._popups.filter((p) => p.text === 'FIRESTORM').length, 1,
      'the same pair never re-stencils in the run');

    const lance = swarmComboById('lance_wall');
    h.bus.emit('run:comboSeen', { id: lance.id, name: lance.name });
    drawWords(h);
    const words = h.hud._popups.filter((p) => p.kind !== 'score');
    assert.equal(words.length, 1, 'one stencil word at a time on the shared surface');
    assert.equal(words[0].text, 'LANCE WALL');
  } finally {
    swarmJuice.destroy();
  }
});
