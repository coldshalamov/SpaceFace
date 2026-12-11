import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  JUNO_RIVAL_EVENT,
  JUNO_RIVAL_TOWNS,
  missions as missionsProto,
  normalizeJunoRivalLedger,
} from '../src/systems/missions.js';
import { PL20_JUNO_TOOK_EVENT, pl20JC } from '../src/systems/plants/pl20JC.js';

// fh2-u-juno-rival — through the live producers only: a real ensureBoard
// board is generated, the clock crosses a board-refresh epoch, and the real
// dock:docked handler (which credits before ensureBoard refreshes) runs.
// No ledger entry, hail, or board row is hand-set.

function makeHarness(seed) {
  const state = createGameState(seed);
  state.simTime = 0;
  state.player.credits = 999999;
  const bus = createBus();
  const helpers = { hash32, mulberry32, voice: { say: () => true } };
  const registry = { get: () => null };
  const missions = Object.create(missionsProto);
  missions.init({ state, bus, helpers, registry });
  const plant = Object.create(pl20JC);
  plant.init({ state, bus, helpers, registry });
  const toasts = [];
  const rivalEvents = [];
  const hailEvents = [];
  bus.on('toast', (p) => toasts.push(p && p.text));
  bus.on(JUNO_RIVAL_EVENT, (p) => rivalEvents.push(p));
  bus.on(PL20_JUNO_TOOK_EVENT, (p) => hailEvents.push(p));
  return { state, bus, missions, plant, toasts, rivalEvents, hailEvents };
}

const CERES = 'station_ceres';

test('an expired-unclaimed job at Ceres is credited to Juno deterministically, the town hails her, and nobody is paid', () => {
  const runOnce = () => {
    const h = makeHarness(47);
    const board = h.missions.ensureBoard(CERES);
    assert.ok(board.slots.some((o) => o.id === 'mo_station_ceres_0_1'),
      'the real Ceres board posts the job Juno will take');
    const creditsBefore = h.state.player.credits;
    h.state.simTime = 600; // cross the board-refresh epoch: epoch-0 rows expire
    h.bus.emit('dock:docked', { stationId: CERES });
    return { h, creditsBefore };
  };

  const first = runOnce();
  const { h } = first;
  assert.equal(h.state.missions.junoRivalLedger.length, 1);
  const entry = h.state.missions.junoRivalLedger[0];
  assert.equal(entry.offerId, 'mo_station_ceres_0_1');
  assert.equal(entry.stationId, CERES);
  assert.equal(entry.town, JUNO_RIVAL_TOWNS[CERES].town);
  assert.equal(entry.title, 'Escort a convoy to Cut Refinery');
  assert.ok(entry.rewardCr > 0, 'the ledger records (but does not pay) the posted reward');

  // The town hail: PL-20 speaks, naming Juno and the skipped job — on the
  // dock that refreshed the board. A solo take is not a shared job.
  assert.equal(h.rivalEvents.length, 1);
  assert.equal(h.rivalEvents[0].offerId, entry.offerId);
  assert.equal(h.hailEvents.length, 1);
  const hail = h.toasts.find((t) => typeof t === 'string' && t.includes('Juno Castellane'));
  assert.ok(hail, 'a toast names Juno Castellane');
  assert.match(hail, /Ceres Refinery desk/);
  assert.match(hail, /Escort a convoy to Cut Refinery/);
  assert.equal(h.state.world.junoRivalLastHail.offerId, entry.offerId);
  assert.notEqual(h.state.world.junoJobTogether, true, 'Juno took it alone — no shared-job mark update');

  // Gone from the board, reward paid to nobody.
  assert.equal(h.missions.ensureBoard(CERES).slots.some((o) => o.id === entry.offerId), false);
  assert.equal(h.state.player.credits, first.creditsBefore);

  // Same seed, same board, same expiry: the same credit, every run.
  const second = runOnce();
  assert.deepEqual(second.h.state.missions.junoRivalLedger, h.state.missions.junoRivalLedger);
});

test('an accepted job is never credited to Juno, even when its board epoch expires', () => {
  // Seed 1 at Ceres: mo_station_ceres_0_0 is the first job Juno's roll would
  // credit (roll 0.222 < 0.25) — and the player can really accept it.
  const h = makeHarness(1);
  const board = h.missions.ensureBoard(CERES);
  const target = board.slots.find((o) => o.id === 'mo_station_ceres_0_0');
  assert.ok(target, 'the real board posts the would-be Juno job');
  assert.equal(h.missions.acceptMission(target.id), true, 'the player really takes the job');
  assert.equal(h.state.missions.active.some((m) => m.sourceOfferId === target.id), true);

  h.state.simTime = 600;
  h.bus.emit('dock:docked', { stationId: CERES });

  assert.equal(
    (h.state.missions.junoRivalLedger || []).some((row) => row.offerId === target.id),
    false,
    'Juno never takes a job the player accepted',
  );
  assert.equal(h.rivalEvents.some((p) => p.offerId === target.id), false);
  assert.equal(
    h.state.missions.active.some((m) => m.sourceOfferId === target.id && m.status === 'active'),
    true,
    'the accepted job is still the player\'s after the board epoch rolled',
  );
});

test('the Juno ledger defaults for an old save and survives save/load normalization', () => {
  const h = makeHarness(47);
  // Old save: the field does not exist at all. Its default is "absent, read
  // as empty" — materialising [] would change every untouched save's shape.
  delete h.state.missions.junoRivalLedger;
  h.bus.emit('save:loaded', {});
  assert.equal(h.state.missions.junoRivalLedger, undefined);
  assert.deepEqual(normalizeJunoRivalLedger(h.state.missions.junoRivalLedger), []);

  // A saved ledger round-trips through the load normalization untouched.
  const saved = [{
    offerId: 'mo_station_ceres_0_1', stationId: CERES, town: 'Ceres Refinery',
    sectorId: 'sector_ceres_belt', title: 'Escort a convoy to Cut Refinery',
    type: 'escort', expiredEpoch: 1, atSimTime: 600, rewardCr: 5406,
  }];
  h.state.missions.junoRivalLedger = JSON.parse(JSON.stringify(saved));
  h.bus.emit('save:loaded', {});
  assert.deepEqual(h.state.missions.junoRivalLedger, saved);

  assert.deepEqual(normalizeJunoRivalLedger(undefined), []);
  assert.deepEqual(normalizeJunoRivalLedger('garbled'), []);
  assert.deepEqual(normalizeJunoRivalLedger([{ nope: true }]), []);
});
