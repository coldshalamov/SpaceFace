// SFQ-B202 — the flight cluster answers the next decision, and stays quiet when it should.
// The gun-hot line is SUPERSEDED by Wave B (fh2-refvid-01): player heat is deleted, so
// no hot-gun wording exists any more (the heat asserts below pin the new rule).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readClusterModel } from '../src/ui/orrery/hudAdapter.js';
import { POWER_SLOT } from '../src/ui/powerRail.js';
import { nextFlightDecision } from '../src/ui/orrery/nextDecision.js';

const QUIET = Object.freeze({
  hull: 80, hullMax: 100, shield: 40, shieldMax: 50, heat: 0.2,
  ordnance: { 1: { state: 'ready' } }, speed: 90, speedRef: 100,
});

test('SFQ-B202 a quiet cluster says nothing and a critical hull says break off', () => {
  assert.equal(nextFlightDecision(QUIET), '');
  assert.equal(nextFlightDecision(null), '');
  assert.equal(nextFlightDecision({ ...QUIET, hull: 29 }), 'Hull critical — disengage');
  assert.equal(nextFlightDecision({ ...QUIET, hull: 30 }), '');
  assert.equal(
    nextFlightDecision({ ...QUIET, hull: 20, shield: 0, heat: 0.9, ordnance: { 1: { state: 'empty' } }, speed: 200 }),
    'Hull critical — disengage',
  );
});

test('SFQ-B202 shield, empty ordnance, and the governed mark speak in that order (no gun-hot line: player heat deleted)', () => {
  assert.equal(nextFlightDecision({ ...QUIET, shield: 0 }), 'Shield down — protect the hull');
  assert.equal(nextFlightDecision({ ...QUIET, shield: 1 }), '');
  assert.equal(nextFlightDecision({ ...QUIET, shieldMax: 0, shield: 0, heat: 0.76 }), '', 'a stray heat field words nothing: the reading is retired');
  assert.equal(nextFlightDecision({ ...QUIET, heat: 0.99 }), '');
  assert.equal(
    nextFlightDecision({ ...QUIET, ordnance: { beam: { state: 'ready' }, rack: { state: 'empty', consumable: true } } }),
    'Out of ordnance — restock',
  );
  assert.equal(nextFlightDecision({ ...QUIET, speed: 103, speedRef: 100 }), '');
  assert.equal(nextFlightDecision({ ...QUIET, speed: 102, speedRef: 100 }), '');
});


test('a loaded production rail stays quiet when the detonate command has no deployed target', () => {
  const player = { id: 1, alive: true, hull: 80, hullMax: 100, shield: 40, shieldMax: 50,
    vel: { x: 200, z: 0 }, data: {}, flags: {}, pos: { x: 0, z: 0 }, maxSpeed: 100 };
  const state = { mode: 'flight', simTime: 0, playerId: 1, entities: new Map([[1, player]]),
    entityList: [player], player: { cargo: { items: { cmdty_impulse_charge: 3 } } }, fields: {},
    bombs: { rack: { cells: [{ id: 'bomb_frag', count: 2 }] }, selectedId: 'bomb_frag' } };
  const model = readClusterModel(state, player);
  // SHOVE carries the detonate since the five powers (2026-10-22): with nothing armed its key is the
  // repulsor, ready — never an empty consumable that could nag for a restock.
  assert.equal(model.ordnance[String(POWER_SLOT.shove)].state, 'ready');
  assert.equal(model.ordnance[String(POWER_SLOT.shove)].consumable, undefined);
  assert.equal(nextFlightDecision(model), '');
  state.player.cargo.items.cmdty_impulse_charge = 0;
  state.bombs.rack.cells[0].count = 0;
  assert.match(nextFlightDecision(readClusterModel(state, player)), /restock/);
});
