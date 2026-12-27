// SEED-SW-31 — a stage offer can open a two-answer derelict card at refit. Seed 4242.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ships } from '../src/systems/ships.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { CIRCUIT_DESTINATIONS, CIRCUIT_EVENT, circuitChoicesFor, circuitFor, circuitRoundFor, circuitSalvageOffer } from '../src/systems/survivalCircuit.js';
import { makeHarness, named, tickUntil, reachFirstRoute } from './helpers/derelictRoute.mjs';

const STAGE_ROOM = CIRCUIT_DESTINATIONS[2][0].arenaId;

function armHull(h) {
  h.player.data = { defId: 'ship_kestrel' };
  const registry = { get(name) { return name === 'ships' ? ships : null; } };
  ships.init({ state: h.state, bus: h.bus, helpers: {} });
  assert.equal(ships.buyShip({ defId: 'ship_kestrel', setActive: true, grant: true }), true);
  survivalDraft.init({ state: h.state, bus: h.bus, helpers: {}, registry });
  const offerId = circuitChoicesFor(h.state.run).find(entry => entry.kind === 'event').id;
  assert.equal(h.state.run.phase, 'draft');
  assert.equal(survivalDraft.resolvePick({ offerId }), false, 'the pilot hand cannot open a derelict');
  assert.equal(named(h, 'run:draftPickRejected').at(-1).payload.reason, 'circuit_stale');
  assert.equal(circuitFor(h.state.run).card, undefined);
  assert.ok(tickUntil(h, () => h.state.run.phase === 'refit', 800));
}

function pick(h, offerId) {
  const before = named(h, 'run:circuitChoiceApplied').length;
  h.bus.emit('run:draftPickRequested', { offerId });
  const rows = named(h, 'run:circuitChoiceApplied');
  assert.equal(rows.length, before + 1, 'the draft answers the card through the run');
  return rows.at(-1).payload;
}

test('seed 4242: salvaging the derelict pays, fits a part, and the stage still fights', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  const offered = circuitChoicesFor(h.state.run);
  const event = offered.find((entry) => entry.kind === 'event');
  assert.ok(event, 'the route offers the derelict beside the rooms');
  assert.equal(event.line, CIRCUIT_EVENT.line);
  assert.equal(offered.filter((entry) => entry.kind === 'route' && !entry.fight && !entry.node).length, 2);

  armHull(h);
  const opened = pick(h, event.id);
  assert.equal(opened.accepted, true, opened.reason);
  assert.equal(h.state.run.phase, 'refit', 'the card stays open at the bench');
  const card = circuitFor(h.state.run);
  assert.equal(card.status, 'route');
  assert.equal(card.card.id, 'derelict');
  const answers = circuitChoicesFor(h.state.run);
  assert.deepEqual(answers.map((entry) => entry.kind), ['salvage', 'leave']);

  const broke = pick(h, answers[0].id);
  assert.equal(broke.accepted, false);
  assert.match(broke.reason, /credits/);
  assert.equal(circuitFor(h.state.run).card.id, 'derelict', 'a refused salvage leaves the card up');
  assert.equal(h.state.run.credits, 0);

  h.bus.emit('run:awardRequested', { credits: 100, reason: 'test:chip' });
  assert.equal(h.state.run.credits, 100);
  const offer = circuitSalvageOffer(h.state);
  assert.ok(offer && offer.defId, 'the hull has a legal salvage fitting');
  const shieldBefore = Number(h.player.shield) || 0;
  const endsBefore = named(h, 'run:endRequested').length;
  const resolvedBefore = named(h, 'run:refitClosed').length;
  const paid = pick(h, circuitChoicesFor(h.state.run).find((entry) => entry.kind === 'salvage').id);
  assert.equal(paid.accepted, true, paid.reason);
  assert.equal(h.state.run.credits, 70);
  assert.equal(named(h, 'run:spent').filter((entry) => entry.payload
    && entry.payload.reason === 'circuit_derelict_salvage').length, 1);
  assert.equal(named(h, 'run:awarded').filter((entry) => entry.payload
    && entry.payload.reason === 'circuit_derelict_refund').length, 0, 'a fitted salvage is not refunded');
  const owned = h.state.player.ownedShips[h.state.player.activeShipIndex];
  assert.equal(owned.fittings[offer.slotIndex], offer.defId);
  assert.ok((Number(h.player.shield) || 0) > shieldBefore, 'the fitted part changes the ship');
  const running = circuitFor(h.state.run);
  assert.equal(running.status, 'running');
  assert.equal(running.card, undefined);
  assert.equal(h.state.run.arenaId, STAGE_ROOM);
  assert.equal(running.route[1].arenaId, STAGE_ROOM);
  assert.equal(h.state.run.phase, 'refit');
  assert.equal(h.state.player.moduleInventory.length, 0, 'the part is fitted directly');
  assert.equal(named(h, 'run:refitClosed').length, resolvedBefore, 'answering does not auto-launch');
  assert.equal(named(h, 'run:endRequested').length, endsBefore);

  assert.ok(survivalDraft.closeRefit());
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro', 800), 'the stage fight plans');
  assert.equal(h.state.run.arenaId, STAGE_ROOM);
  assert.equal(circuitRoundFor(h.state.run, 5).stage, 2);
});

test('seed 4242: leaving the derelict pays nothing and still installs the stage', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  armHull(h);
  const event = circuitChoicesFor(h.state.run).find((entry) => entry.kind === 'event');
  const opened = pick(h, event.id);
  assert.equal(opened.accepted, true, opened.reason);
  h.bus.emit('run:awardRequested', { credits: 50, reason: 'test:chip' });
  const endsBefore = named(h, 'run:endRequested').length;
  const spentBefore = named(h, 'run:spent').length;
  const leave = circuitChoicesFor(h.state.run).find((entry) => entry.kind === 'leave');
  const fittings = JSON.stringify(h.state.player.ownedShips[0].fittings);
  const applied = pick(h, leave.id);
  assert.equal(applied.accepted, true, applied.reason);
  assert.equal(h.state.run.credits, 50, 'leaving pays nothing');
  assert.equal(named(h, 'run:spent').length, spentBefore);
  assert.equal(JSON.stringify(h.state.player.ownedShips[0].fittings), fittings, 'leaving fits nothing');
  const running = circuitFor(h.state.run);
  assert.equal(running.status, 'running');
  assert.equal(running.card, undefined);
  assert.equal(h.state.run.arenaId, STAGE_ROOM);
  assert.equal(h.state.run.phase, 'refit');
  assert.equal(named(h, 'run:endRequested').length, endsBefore);
  assert.ok(survivalDraft.closeRefit());
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro', 800), 'the stage fight plans');
  assert.equal(circuitRoundFor(h.state.run, 5).stage, 2);
});
