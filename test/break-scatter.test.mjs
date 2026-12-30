// Break-scatter (fh2-break-scatter): a seam split moves the victim's sealed lots onto
// the freed carriers by id — one custody change per lot, conserved quantities, and no
// second sale (the manifestPayloadDropped stamp makes any later transfer a no-op).
// Covers the immediate lane (live victim) and the deferred lane (plan-time manifest
// snapshot), plus the residue-retained subtraction on the spine pool.
//
// Run: node --test test/break-scatter.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { transferRackLots } from '../src/systems/cargoCustody.js';
import { planDeferredFracture, spawnFracturePieces } from '../src/systems/hullFracture.js';

function loadedVictim() {
  return {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0,
    mass: 900, radius: 14, flags: {}, name: 'MV Test',
    data: {
      cargoManifest: {
        manifestId: 'man_test_1',
        lines: [
          { lotId: 'lot_alpha', commodityId: 'cmdty_grain', qty: 8 },
          { lotId: 'lot_beta', commodityId: 'cmdty_ore_iron', qty: 5 },
        ],
      },
    },
  };
}

function fixture(victim) {
  const { state, helpers } = createSimulation({ seed: 7 });
  const bus = createBus();
  const custody = [];
  bus.on('freight:custodyChanged', p => custody.push(p));
  if (victim) helpers.spawnEntity(victim);
  return { state, helpers, bus, custody };
}

const noteFor = (victim) => ({
  victimId: victim.id, victimGeneration: victim.occupantGeneration,
  pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0, mass: 900, radius: 14, closingSpeed: 40,
});

test('an immediate seam split moves sealed lots by id onto the carriers', () => {
  const victim = loadedVictim();
  const { state, helpers, bus, custody } = fixture(victim);
  const spawned = spawnFracturePieces({ state, helpers, bus }, noteFor(victim));
  assert.ok(spawned?.pieces?.length === 2, 'the hull parts into two pieces');

  const lots = spawned.pieces.flatMap(p => p.data.salvageLots || []);
  assert.deepEqual(lots.map(l => l.lotId).sort(), ['lot_alpha', 'lot_beta'],
    'every sealed lot landed on a carrier with its id intact');

  const pooled = {};
  for (const piece of spawned.pieces) {
    for (const [id, qty] of Object.entries(piece.data.salvagePool || {})) pooled[id] = (pooled[id] || 0) + qty;
  }
  assert.equal(pooled.cmdty_grain, 8, 'grain quantity conserved');
  assert.equal(pooled.cmdty_ore_iron, 5, 'ore quantity conserved');

  assert.equal(custody.length, 2, 'one custody change per lot');
  assert.deepEqual(custody.map(c => c.lotId).sort(), ['lot_alpha', 'lot_beta']);
  assert.ok(custody.every(c => c.reason === 'rack_severed' && spawned.pieces.some(p => p.id === c.holderId)),
    'custody names the receiving carrier');
  assert.equal(victim.data.manifestPayloadDropped, true, 'the victim stamp prevents a second move');

  // The kill lane re-runs the transfer after the fracture: it must no-op.
  const [spine, rack] = [spawned.pieces[1], spawned.pieces[0]];
  assert.equal(transferRackLots(victim, spine, rack, null, bus, () => {}), false,
    'a second transfer cannot sell the same lots twice');
  assert.equal(custody.length, 2, 'no second custody wave');
});

test('a retained residue already in the spine pool is replaced, not doubled', () => {
  const victim = loadedVictim();
  const { state, helpers, bus } = fixture(victim);
  // The marker pool already reserved lot_alpha's grain on the spine spec.
  const spawned = spawnFracturePieces({ state, helpers, bus }, noteFor(victim), {
    salvagePool: { cmdty_grain: 8, cmdty_scrap_metal: 2 },
    retainedFreight: { cmdty_grain: 8 },
  });
  assert.ok(spawned?.pieces?.length === 2);
  const pooled = {};
  for (const piece of spawned.pieces) {
    for (const [id, qty] of Object.entries(piece.data.salvagePool || {})) pooled[id] = (pooled[id] || 0) + qty;
  }
  assert.equal(pooled.cmdty_grain, 8, 'residue replaced by the actual lot, never counted twice');
});

test('the deferred lane moves lots from the plan-time manifest snapshot', () => {
  const victim = loadedVictim();
  const { state, helpers, bus, custody } = fixture(victim);
  const plan = planDeferredFracture(state, victim, noteFor(victim), {}, 0.5);
  assert.ok(plan?.cargoManifest?.lines?.length === 2, 'the plan snapshots the manifest with the dead life');

  const spawned = spawnFracturePieces({ state, helpers, bus }, plan.note, { deferred: plan });
  assert.ok(spawned?.pieces?.length === 2, 'the deferred pair still spawns');
  const lots = spawned.pieces.flatMap(p => p.data.salvageLots || []);
  assert.deepEqual(lots.map(l => l.lotId).sort(), ['lot_alpha', 'lot_beta']);
  assert.equal(custody.length, 2, 'deferred lots emit custody changes too');
  assert.ok(custody.every(c => c.carrierId === victim.id), 'custody still names the original carrier hull');
  const seamPiece = spawned.pieces[0];
  if (seamPiece.data.salvageLots?.length) {
    assert.equal(seamPiece.ttl, Infinity, 'lots on the seam piece never expire with the tear-off clock');
  }
});

test('an older deferred plan without a manifest snapshot transfers nothing and does not crash', () => {
  const victim = loadedVictim();
  const { state, helpers, bus, custody } = fixture(victim);
  const plan = planDeferredFracture(state, victim, noteFor(victim), {}, 0.5);
  delete plan.cargoManifest;
  const spawned = spawnFracturePieces({ state, helpers, bus }, plan.note, { deferred: plan });
  assert.ok(spawned?.pieces?.length === 2, 'the pair spawns as before');
  assert.equal(custody.length, 0, 'no lots, no custody changes');
});
