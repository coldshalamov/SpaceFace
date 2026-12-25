// Open-world radio stays out of a live Swarm arena (doc 20); Swarm-authored lines still draw.
// Run: node --test test/comms-arena-gate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createComms, arenaGatesComms } from '../src/ui/comms.js';
import { installDom, liveRows, liveText } from './helpers/arenaCommsDocument.mjs';

function stateFor(run) {
  return { mode: 'station', ui: { docked: true }, settings: {}, nav: null, onboarding: null, simTime: 500, playerId: 1,
    player: { tether: { active: false } }, entities: { get: () => null }, factions: {}, story: { beatIndex: 4, flags: {} }, run };
}

test('arena gate: live survival run of any ruleset, inactive and no run are not', () => {
  assert.equal(arenaGatesComms(stateFor({ kind: 'survival', phase: 'active', ruleset: 'swarm' }), {}), true);
  assert.equal(arenaGatesComms(stateFor({ kind: 'survival', phase: 'active', ruleset: 'other' }), {}), true);
  assert.equal(arenaGatesComms(stateFor({ kind: 'survival', phase: 'inactive' }), {}), false);
  assert.equal(arenaGatesComms(stateFor(null), {}), false);
  assert.equal(arenaGatesComms(stateFor({ kind: 'survival', phase: 'active' }), { swarmAuthored: true }), false);
});

test('a live arena draws no open-world radio line; Swarm-authored lines and the quiet map still do', () => {
  const dom = installDom();
  const bus = createBus();
  const state = stateFor({ kind: 'survival', phase: 'active', ruleset: 'arcade' });
  state.mode = 'flight'; state.ui = {};
  const comms = createComms({ bus, state });
  try {
    const feed = dom.doc.getElementById('sf-comms');
    bus.emit('comms:popup', { sender: 'Dock control, Coalition HQ', text: 'The yard is flush.', category: 'personal' });
    assert.equal(liveRows(feed).length, 0, 'radio held out of the arena');
    bus.emit('comms:popup', { sender: 'MADAME KILN', text: 'Keep the line taut.', category: 'personal', swarmAuthored: true });
    assert.match(liveText(feed), /Keep the line taut/);
    state.run = { kind: 'survival', phase: 'inactive' };
    state.mode = 'station'; state.ui = { docked: true };
    bus.emit('comms:popup', { sender: 'Dock control', text: 'Repair is cheap.', category: 'personal' });
    assert.match(liveText(feed), /Repair is cheap/);
  } finally { comms.destroy(); dom.restore(); }
});
