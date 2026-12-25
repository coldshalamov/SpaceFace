// SEED-SW-34 — a stage offer can be a mystery box: a sealed card on the armory counter that
// sells one seeded, hull-legal fitting for run credits; refusing it still runs the stage. Seed 4242.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ships } from '../src/systems/ships.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { CIRCUIT_MYSTERY, circuitChoicesFor, circuitFor, circuitMysteryOffer, circuitRoundFor } from '../src/systems/survivalCircuit.js';
import { SEED, ARENA, makeHarness, named, tickUntil, reachFirstRoute } from './helpers/derelictRoute.mjs';

function armHull(h) {
  h.player.data = { defId: 'ship_kestrel' };
  const registry = { get(name) { return name === 'ships' ? ships : null; } };
  ships.init({ state: h.state, bus: h.bus, helpers: {} });
  assert.equal(ships.buyShip({ defId: 'ship_kestrel', setActive: true, grant: true }), true);
  survivalDraft.init({ state: h.state, bus: h.bus, helpers: {}, registry });
  assert.ok(tickUntil(h, () => h.state.run.phase === 'refit'));
}

function pick(h, offerId) {
  const before = named(h, 'run:circuitChoiceApplied').length;
  h.bus.emit('run:draftPickRequested', { offerId });
  const rows = named(h, 'run:circuitChoiceApplied');
  assert.equal(rows.length, before + 1, 'the draft answers the node through the run');
  return rows.at(-1).payload;
}

function mysteryChoice(h) {
  return circuitChoicesFor(h.state.run).find((entry) => entry.node === 'mystery') || null;
}

test('seed 4242: the box sells one seeded hull-legal fitting and the stage still fights', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  const box = mysteryChoice(h);
  assert.ok(box, 'the route offers the mystery box beside the rooms');
  assert.equal(box.kind, 'route', 'the box is a stage pick, not a second screen');
  assert.equal(box.label, CIRCUIT_MYSTERY.label);

  armHull(h);
  const applied = pick(h, box.id);
  assert.equal(applied.accepted, true, applied.reason);
  const committed = circuitFor(h.state.run);
  assert.equal(committed.status, 'running');
  const stop = committed.route[committed.route.length - 1];
  assert.equal(stop.nodeId, CIRCUIT_MYSTERY.id, 'the stop is recorded on the route');
  assert.equal(stop.arenaId, ARENA, 'the stage fights where the run already stands');
  assert.equal(h.state.run.arenaId, ARENA, 'no relocation');
  assert.equal(h.state.run.phase, 'refit');

  // The sealed card sits on the service counter for this stop only.
  const row = survivalDraft.currentOffers().find((entry) => entry.id === 'svc_mystery_box');
  assert.ok(row, 'the sealed card is on the counter');
  assert.equal(row.price, CIRCUIT_MYSTERY.cost);
  assert.equal(row.service, 'mystery');
  assert.equal(row.available, false, 'an empty purse cannot buy the crate');
  assert.match(row.unavailableReason, /Short \d+ Scrap/);

  const expected = circuitMysteryOffer(h.state, SEED, 2);
  assert.ok(expected && expected.defId, 'seed 4242 has a legal pull for the kestrel');
  assert.deepEqual(circuitMysteryOffer(h.state, SEED, 2), expected, 'the pull is seeded');

  h.bus.emit('run:awardRequested', { credits: 100, reason: 'test:chip' });
  assert.equal(h.state.run.credits, 100);
  assert.equal(survivalDraft.currentOffers().find((entry) => entry.id === 'svc_mystery_box').available, true);
  const spentBefore = named(h, 'run:spent').length;
  h.bus.emit('run:draftPickRequested', { offerId: 'svc_mystery_box' });
  assert.equal(h.state.run.credits, 100 - CIRCUIT_MYSTERY.cost);
  assert.equal(named(h, 'run:spent').length, spentBefore + 1);
  const owned = h.state.player.ownedShips[h.state.player.activeShipIndex];
  assert.equal(owned.fittings[expected.slotIndex], expected.defId, 'the pull bolts on where the box said');
  assert.equal(named(h, 'run:awarded').filter((entry) => entry.payload
    && /refund/i.test(String(entry.payload.reason || ''))).length, 0, 'a delivered pull is not refunded');
  const rebought = survivalDraft.currentOffers().find((entry) => entry.id === 'svc_mystery_box');
  assert.equal(rebought.available, false, 'one crate per stop');

  assert.ok(survivalDraft.closeRefit());
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro', 800), 'the stage still plans');
  assert.equal(circuitRoundFor(h.state.run, 5).stage, 2);
});

test('seed 4242: refusing the box leaves the stage as a plain fight', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  armHull(h);
  const applied = pick(h, mysteryChoice(h).id);
  assert.equal(applied.accepted, true, applied.reason);
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'test:chip' });
  const spentBefore = named(h, 'run:spent').length;
  const fittings = JSON.stringify(h.state.player.ownedShips[0].fittings);
  // Never touch the crate — launch straight into the stage.
  assert.ok(survivalDraft.closeRefit());
  assert.equal(named(h, 'run:spent').length, spentBefore, 'a refused box charges nothing');
  assert.equal(JSON.stringify(h.state.player.ownedShips[0].fittings), fittings, 'nothing was fitted');
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro', 800), 'the stage plans');
  const round = circuitRoundFor(h.state.run, 5);
  assert.equal(round.stage, 2);
  assert.equal(round.fight, null, 'no pressure tag rides the stop — a plain fight');
  assert.equal(round.pressureMul, 1);
});
