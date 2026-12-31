// INPUT-KEYS-1 — strafe labels name the key the player's layout prints, and a saved key
// that another action owns never also strafes. The Comma press drives the real input tick
// (applyFlightKeyEvent + sim.step), never a hand-fed field.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { actionForCode } from '../src/core/inputCapture.js';
import {
  binding,
  formatBindingCode,
  readKeyboardLayout,
  resolveActionLabel,
} from '../src/data/inputBindingLabels.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { controlSections, rigStations } from '../src/ui/screens/help.js';
import { codeToLabel, resolveSlotLabels } from '../src/ui/powerRail.js';

function stateWith(bindings) {
  return {
    settings: { controls: bindings ? { bindings } : {}, gameplay: {} },
    mode: 'flight',
    ui: {},
  };
}

async function setLayout(map) {
  await readKeyboardLayout({ getLayoutMap: async () => map });
}

test('AZERTY layout: Help and the power rail print the glyph the Comma/Period keys carry', async () => {
  const azerty = new Map([['Comma', ';'], ['Period', ':']]);
  try {
    await setLayout(azerty);
    assert.equal(formatBindingCode('Comma'), ';');
    assert.equal(formatBindingCode('Period'), ':');

    const state = stateWith(null);
    assert.equal(resolveActionLabel(state, 'strafeLeft'), ';', 'the label resolver Help prints');
    assert.equal(resolveActionLabel(state, 'strafeRight'), ':');

    const flight = controlSections(state).find((s) => s[0] === 'Flight')[1];
    for (const action of ['strafeLeft', 'strafeRight']) {
      assert.ok(flight.some((row) => row[1] === action), `Help teaches ${action}`);
    }
    const rig = new Map(rigStations(state).map((s) => [s.id, s]));
    assert.equal(rig.get('strafeLeft').kb.main, ';', 'the Help rig station prints the AZERTY glyph');
    assert.equal(rig.get('strafeRight').kb.main, ':');

    assert.equal(codeToLabel('Comma'), ';', 'the power rail label comes from the same table');
    const slots = resolveSlotLabels({ pull: ['Comma'], rig: ['Period'] });
    assert.equal(slots[1], ';');
    assert.equal(slots[5], ':');
  } finally {
    await setLayout(null);
  }
});

test('no layout map: punctuation falls back to the US glyph, and a non-glyph map value does too', async () => {
  try {
    await setLayout(null);
    assert.equal(formatBindingCode('Comma'), ',');
    assert.equal(formatBindingCode('Period'), '.');
    const state = stateWith(null);
    assert.equal(resolveActionLabel(state, 'strafeLeft'), ',');
    assert.equal(codeToLabel('Comma'), ',');

    // A layout map value that is not one visible character ('Dead', a space) names no keycap.
    await setLayout(new Map([['Comma', 'Dead'], ['Period', ' ']]));
    assert.equal(formatBindingCode('Comma'), ',', 'multi-character map values fall back');
    assert.equal(formatBindingCode('Period'), '.', 'a blank map value is not a visible glyph');
  } finally {
    await setLayout(null);
  }
});

test('a saved Comma cycleBomb owns Comma outright: strafeLeft resolves empty and Comma answers cycleBomb', () => {
  const state = stateWith({ cycleBomb: ['Comma'] });
  assert.deepEqual(binding(state, 'strafeLeft'), [], 'the stock strafe seat loses its taken key');
  assert.deepEqual(binding(state, 'strafeRight'), ['Period'], 'the untaken partner key stays');
  assert.deepEqual(binding(state, 'cycleBomb'), ['Comma']);
  assert.equal(actionForCode(state, 'Comma'), 'cycleBomb');
  assert.equal(resolveActionLabel(state, 'strafeLeft'), '', 'Help prints no phantom strafe key');
});

test('the explicit-owner rule covers every action, and follows in-place rebinds on the same bindings object', () => {
  const state = stateWith({ pull: ['Digit2'] });
  assert.deepEqual(binding(state, 'shove'), ['Numpad2', 'Mouse5'], 'only the stolen number key moves');
  assert.equal(actionForCode(state, 'Digit2'), 'pull');
  assert.equal(actionForCode(state, 'Numpad2'), 'shove');
  assert.equal(resolveActionLabel(state, 'shove'), 'Num 2');
  // The Settings screen mutates this same object in place on the main lane; the cached
  // owner map must not serve the pre-rebind world.
  const bindings = {};
  const live = stateWith(bindings);
  assert.deepEqual(binding(live, 'strafeLeft'), ['Comma']);
  bindings.cycleBomb = ['Comma'];
  assert.deepEqual(binding(live, 'strafeLeft'), [], 'an in-place rebind takes effect next read');
  delete bindings.cycleBomb;
  assert.deepEqual(binding(live, 'strafeLeft'), ['Comma'], 'removing the owner restores the stock seat');

  const boostState = stateWith({ tether: ['ShiftLeft'] });
  assert.deepEqual(binding(boostState, 'boost'), ['ShiftRight'], 'the old boost/tether rule still holds');
});

test('a fresh profile still strafes on Comma/Period', () => {
  const state = stateWith(null);
  assert.deepEqual(binding(state, 'strafeLeft'), ['Comma']);
  assert.deepEqual(binding(state, 'strafeRight'), ['Period']);
  assert.equal(actionForCode(state, 'Comma'), 'strafeLeft');
  assert.equal(actionForCode(state, 'Period'), 'strafeRight');
});

function boot(bindings = null) {
  const sim = createSimulation({ seed: 4931, bus: createBus(), systems: [input] });
  const { state } = sim;
  state.mode = 'flight';
  const p = sim.spawn({ ...makeShipEntitySpec('ship_kestrel', { pos: { x: 0, z: 0 }, rot: 0 }), isPlayer: true });
  state.playerId = p.id;
  state.world = { ...(state.world || {}), currentSectorId: 'sector_a' };
  state.player.cargo = { items: { cmdty_impulse_charge: 2 } };
  state.bombs = { selectedId: 'bomb_frag', rack: { cells: [{ id: 'bomb_frag', count: 3 }] } };
  if (bindings) state.settings.controls = { ...(state.settings.controls || {}), bindings };
  const host = sim.registry.get('input');
  const key = (code, pressed) => applyFlightKeyEvent(host, { code, pressed });
  return { sim, state, host, key };
}

test('through the input tick: a rebound Comma cycles ordnance without strafing; a fresh Comma strafes', () => {
  const remap = boot({ cycleBomb: ['Comma'] });
  remap.key('Comma', true);
  remap.sim.step();
  assert.equal(remap.state.input.actions.cycleBomb, true, 'the Comma press cycles ordnance');
  assert.equal(remap.state.input.moveX, 0, 'and does not strafe left');
  remap.sim.step();
  assert.equal(remap.state.input.actions.cycleBomb, false, 'holding Comma does not re-cycle');
  assert.equal(remap.state.input.moveX, 0, 'still no strafe while held');
  remap.key('Comma', false);
  remap.sim.step();

  const fresh = boot();
  fresh.key('Comma', true);
  fresh.sim.step();
  assert.equal(fresh.state.input.actions.cycleBomb, false, 'a fresh profile has no Comma cycle seat');
  assert.equal(fresh.state.input.moveX, -1, 'a fresh Comma press strafes left');
  fresh.key('Comma', false);
  fresh.sim.step();
  fresh.key('Period', true);
  fresh.sim.step();
  assert.equal(fresh.state.input.moveX, 1, 'a fresh Period press strafes right');
  fresh.key('Period', false);
  fresh.sim.step();
});
