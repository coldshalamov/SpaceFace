// SEED-SW-32 — a stage offer can be Armory, Repair, or Treasure, and resolving it skips the wave.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ownedSwarmLegendaryIds } from '../src/data/swarmDraft.js';
import { ships } from '../src/systems/ships.js';
import { SWARM_WELD_PRICE, survivalDraft } from '../src/systems/survivalDraft.js';
import { CIRCUIT_SERVICES, circuitChoicesFor, circuitFor, circuitRoundFor, circuitTreasurePick } from '../src/systems/survivalCircuit.js';
import { ARENA, makeHarness, named, tickUntil, reachFirstRoute } from './helpers/derelictRoute.mjs';

function armHull(h) {
  h.player.data = { defId: 'ship_kestrel' };
  const registry = { get(name) { return name === 'ships' ? ships : null; } };
  ships.init({ state: h.state, bus: h.bus, helpers: {} });
  assert.equal(ships.buyShip({ defId: 'ship_kestrel', setActive: true, grant: true }), true);
  survivalDraft.init({ state: h.state, bus: h.bus, helpers: {}, registry });
  // The pilot hand owns draft. The Circuit shop opens in the following refit.
  assert.deepEqual(survivalDraft.currentOffers(), []);
  assert.ok(tickUntil(h, () => h.state.run.phase === 'refit', 800), 'the first bench opens');
}

function pick(h, offerId) {
  const before = named(h, 'run:circuitChoiceApplied').length;
  h.bus.emit('run:draftPickRequested', { offerId });
  const rows = named(h, 'run:circuitChoiceApplied');
  assert.equal(rows.length, before + 1, 'the draft answers the stop through the run');
  return rows.at(-1).payload;
}

function serviceChoice(run, serviceId) {
  return circuitChoicesFor(run).find((entry) => entry.kind === 'service' && entry.serviceId === serviceId);
}

function skipped(h, serviceId) {
  const circuit = circuitFor(h.state.run);
  assert.equal(circuit.status, 'route');
  assert.equal(circuit.clearedStages, 2);
  assert.equal(circuit.route.length, 2);
  assert.equal(circuit.service, undefined, 'the stop does not stay open after it resolves');
  assert.equal(circuit.route[1].nodeKind, 'service');
  assert.equal(circuit.route[1].arenaId, serviceId);
  assert.equal(circuit.route[1].nodeId, serviceId);
  assert.equal(h.state.run.wave, 8, 'the skipped stage is not fought');
  assert.equal(h.state.run.arenaId, ARENA, 'a service stop does not install a fight room');
  assert.equal(h.state.run.phase, 'refit');
}

test('seed 4242: the armory opens the bench, and leaving it skips the stage', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  const offered = circuitChoicesFor(h.state.run);
  assert.equal(offered.filter((entry) => entry.kind === 'route' && !entry.fight && !entry.node).length, 2);
  assert.equal(offered.filter((entry) => entry.kind === 'event').length, 1);
  assert.deepEqual(
    offered.filter((entry) => entry.kind === 'service').map((entry) => entry.serviceId),
    ['armory', 'repair', 'treasure'],
  );
  const repair = CIRCUIT_SERVICES.find((svc) => svc.id === 'repair');
  assert.equal(repair.cost, SWARM_WELD_PRICE, 'repair charges the same purse as a weld');

  armHull(h);
  const shelves = named(h, 'run:refitOffered').length;
  const planned = named(h, 'run:wavePlanned').length;
  const ends = named(h, 'run:endRequested').length;
  const credits = h.state.run.credits;
  const opened = pick(h, serviceChoice(h.state.run, 'armory').id);
  assert.equal(opened.accepted, true, opened.reason);
  assert.equal(h.state.run.phase, 'refit');
  assert.equal(circuitFor(h.state.run).service.id, 'armory');
  assert.equal(h.state.run.credits, credits, 'opening the bench is free');
  assert.equal(named(h, 'run:wavePlanned').length, planned);
  const bench = circuitChoicesFor(h.state.run);
  assert.deepEqual(bench.map((entry) => entry.kind), ['service_done']);
  assert.equal(named(h, 'run:refitOffered').length, shelves + 1, 'the service publishes fresh stock');
  const stock = named(h, 'run:refitOffered').at(-1).payload;
  assert.equal(survivalDraft.lastNotice(), 'Bench stop.');
  assert.ok(Array.isArray(stock.offers) && stock.offers.length > 0, 'the bench still has rows to buy');

  const left = pick(h, bench[0].id);
  assert.equal(left.accepted, true, left.reason);
  assert.equal(survivalDraft.lastNotice(), 'Stage skipped.');
  assert.equal(named(h, 'run:refitOffered').length, shelves + 2, 'leaving returns the pilot to the route choices');
  skipped(h, 'armory');
  assert.equal(named(h, 'run:wavePlanned').length, planned, 'leaving the bench does not start a wave');
  assert.equal(named(h, 'run:endRequested').length, ends);

  const next = circuitChoicesFor(h.state.run).find((entry) => entry.kind === 'route' && !entry.fight);
  const room = pick(h, next.id);
  assert.equal(room.accepted, true, room.reason);
  const running = circuitFor(h.state.run);
  assert.equal(running.status, 'running');
  assert.equal(running.route.length, 3);
  assert.equal(running.clearedStages, 2);
  assert.equal(h.state.run.arenaId, next.arenaId);
  assert.ok(survivalDraft.closeRefit());
  assert.ok(tickUntil(h, () => h.state.run.phase === 'wave_intro', 800), 'the following stage plans');
  assert.equal(h.state.run.wave, 9);
  assert.equal(circuitRoundFor(h.state.run, h.state.run.wave).stage, 3);
});

test('seed 4242: repair tops a damaged hull for run credits and skips the stage', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  armHull(h);
  const planned = named(h, 'run:wavePlanned').length;
  const sound = pick(h, serviceChoice(h.state.run, 'repair').id);
  assert.equal(sound.accepted, false);
  assert.match(sound.reason, /sound/);
  assert.equal(named(h, 'run:spent').length, 0);
  assert.equal(circuitFor(h.state.run).clearedStages, 1);

  h.player.hull = 40;
  const broke = pick(h, serviceChoice(h.state.run, 'repair').id);
  assert.equal(broke.accepted, false);
  assert.match(broke.reason, /credits/);
  assert.equal(h.player.hull, 40, 'a refused repair leaves the damage');
  assert.equal(h.state.run.credits, 0);
  assert.equal(named(h, 'run:spent').length, 0);

  h.bus.emit('run:awardRequested', { credits: 100, reason: 'test:chip' });
  const paid = pick(h, serviceChoice(h.state.run, 'repair').id);
  assert.equal(paid.accepted, true, paid.reason);
  assert.equal(h.player.hull, h.player.hullMax);
  assert.equal(h.state.run.credits, 60);
  assert.equal(named(h, 'run:spent').filter((entry) => entry.payload
    && entry.payload.reason === 'circuit_repair').length, 1);
  assert.equal(named(h, 'run:awarded').filter((entry) => entry.payload
    && entry.payload.reason === 'circuit_repair_refund').length, 0);
  assert.equal(survivalDraft.lastNotice(), 'Hull restored.');
  skipped(h, 'repair');
  assert.equal(named(h, 'run:wavePlanned').length, planned);
});

test('seed 4242: treasure sells one seeded legendary for its own purse and skips the stage', () => {
  const h = makeHarness();
  reachFirstRoute(h);
  armHull(h);
  const choice = serviceChoice(h.state.run, 'treasure');
  const expected = circuitTreasurePick(h.state.run.seed, choice.stage, h.state.run.wave, []);
  assert.ok(expected && expected.price > 0, 'the box has a priced legendary');
  const planned = named(h, 'run:wavePlanned').length;
  const broke = pick(h, choice.id);
  assert.equal(broke.accepted, false);
  assert.match(broke.reason, /credits/);
  assert.deepEqual(ownedSwarmLegendaryIds(h.state.run), []);
  assert.equal(named(h, 'run:spent').length, 0);
  assert.equal(circuitFor(h.state.run).clearedStages, 1);

  h.bus.emit('run:awardRequested', { credits: expected.price, reason: 'test:chip' });
  const paid = pick(h, serviceChoice(h.state.run, 'treasure').id);
  assert.equal(paid.accepted, true, paid.reason);
  assert.equal(paid.treasure.id, expected.id);
  assert.equal(h.state.run.credits, 0, 'the purse pays the legendary price, not zero');
  assert.ok(ownedSwarmLegendaryIds(h.state.run).includes(expected.id));
  assert.equal(named(h, 'run:spent').filter((entry) => entry.payload
    && entry.payload.reason === 'circuit_treasure' && entry.payload.credits === expected.price).length, 1);
  assert.equal(named(h, 'run:awarded').filter((entry) => entry.payload
    && entry.payload.reason === 'circuit_treasure_refund').length, 0, 'a kept legendary is not refunded');
  assert.match(survivalDraft.lastNotice(), new RegExp(expected.name));
  skipped(h, 'treasure');
  assert.equal(named(h, 'run:wavePlanned').length, planned);
});
