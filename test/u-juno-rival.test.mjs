import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  JUNO_RIVAL_EVENT,
  JUNO_RIVAL_LEDGER_CAP,
  JUNO_RIVAL_TOWNS,
  isJunoRivalEligibleOffer,
  missions as missionsProto,
  normalizeJunoRivalLedger,
} from '../src/systems/missions.js';
import { PL20_JUNO_TOOK_EVENT, pl20JC } from '../src/systems/plants/pl20JC.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { save as saveProto } from '../src/save/saveSystem.js';

// fh2-u-juno-rival — through the live producers only: a real ensureBoard
// board is generated, the clock crosses a board-refresh epoch, and the real
// dock:docked handler (which credits inside ensureBoard before refresh) runs.
// No ledger entry, hail, or board row is hand-set (the cap/dedupe fixture at
// the end is the one exception: it stands in for a saved board snapshot).

function makeHarness(seed) {
  const state = createGameState(seed);
  state.simTime = 0;
  state.player.credits = 999999;
  const bus = createBus();
  const voiceCalls = [];
  const helpers = {
    hash32,
    mulberry32,
    voice: {
      say: (req) => {
        voiceCalls.push(req);
        return true;
      },
    },
  };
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
  return { state, bus, missions, plant, toasts, rivalEvents, hailEvents, voiceCalls, helpers, registry };
}

const CERES = 'station_ceres';
const DRIFT = 'station_drift';
const REACH = 'station_reach';

function creditViaDock(seed, stationId) {
  const h = makeHarness(seed);
  const board = h.missions.ensureBoard(stationId);
  assert.ok(board && Array.isArray(board.slots), `${stationId} posts a real board`);
  h.boardTitles = Object.fromEntries(board.slots.map((o) => [o.id, o.title]));
  h.state.simTime = 600; // cross the board-refresh epoch: epoch-0 rows expire
  h.bus.emit('dock:docked', { stationId });
  return h;
}

test('an expired-unclaimed job at Ceres is credited to Juno deterministically, the town hails her, and nobody is paid', () => {
  let boardSlotTitle;
  const runOnce = () => {
    const h = makeHarness(47);
    const board = h.missions.ensureBoard(CERES);
    assert.ok(board.slots.some((o) => o.id === 'mo_station_ceres_0_1'),
      'the real Ceres board posts the job Juno will take');
    boardSlotTitle = board.slots.find((o) => o.id === 'mo_station_ceres_0_1').title;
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
  assert.equal(entry.title, boardSlotTitle, 'the credited job is the board job that expired');
  assert.ok(entry.rewardCr > 0, 'the ledger records (but does not pay) the posted reward');

  // The town hail: PL-20 speaks, naming Juno and the skipped job — on the
  // dock that refreshed the board. A solo take is not a shared job.
  assert.equal(h.rivalEvents.length, 1);
  assert.equal(h.rivalEvents[0].offerId, entry.offerId);
  assert.equal(h.hailEvents.length, 1);
  const hail = h.toasts.find((t) => typeof t === 'string' && t.includes('Juno Castellane'));
  assert.ok(hail, 'a toast names Juno Castellane');
  assert.match(hail, /Ceres Refinery desk/);
  assert.ok(hail.includes(entry.title), 'the hail names the credited job');
  assert.equal(h.state.world.junoRivalLastHail.offerId, entry.offerId);
  assert.notEqual(h.state.world.junoJobTogether, true, 'Juno took it alone — no shared-job mark update');

  // Her bark line is spoken too, through the director admission gate.
  assert.equal(h.voiceCalls.length, 1, 'the hail is spoken once');
  assert.equal(h.voiceCalls[0].channel, 'bark');
  assert.match(h.voiceCalls[0].text, /Juno Castellane/);
  assert.ok(h.voiceCalls[0].text.includes(entry.title), 'the bark names the credited job');

  // Gone from the board, reward paid to nobody.
  assert.equal(h.missions.ensureBoard(CERES).slots.some((o) => o.id === entry.offerId), false);
  assert.equal(h.state.player.credits, first.creditsBefore);

  // Same seed, same board, same expiry: the same credit, every run.
  const second = runOnce();
  assert.deepEqual(second.h.state.missions.junoRivalLedger, h.state.missions.junoRivalLedger);
});

test('Drift and Reach credit Juno with their own towns, titles, and hail lines', () => {
  // Seed 47 at Drift: mo_station_drift_0_1 is the first passing roll.
  const drift = creditViaDock(47, DRIFT);
  assert.equal(drift.state.missions.junoRivalLedger.length, 1);
  const driftEntry = drift.state.missions.junoRivalLedger[0];
  assert.equal(driftEntry.offerId, 'mo_station_drift_0_1');
  assert.equal(driftEntry.stationId, DRIFT);
  assert.equal(driftEntry.town, JUNO_RIVAL_TOWNS[DRIFT].town);
  assert.equal(driftEntry.sectorId, 'sector_pallas_drift');
  assert.equal(driftEntry.title, drift.boardTitles[driftEntry.offerId]);
  const driftHail = drift.toasts.find((t) => typeof t === 'string' && t.includes('Juno Castellane'));
  assert.ok(driftHail, 'Drift hails her');
  assert.match(driftHail, /Drift Market clerk/);
  assert.ok(driftHail.includes(driftEntry.title), 'the Drift hail names the credited job');
  assert.equal(drift.voiceCalls.length, 1);

  // Seed 1 at Reach: mo_station_reach_0_3 is the crediting roll.
  const reach = creditViaDock(1, REACH);
  assert.equal(reach.state.missions.junoRivalLedger.length, 1);
  const reachEntry = reach.state.missions.junoRivalLedger[0];
  assert.equal(reachEntry.offerId, 'mo_station_reach_0_3');
  assert.equal(reachEntry.stationId, REACH);
  assert.equal(reachEntry.town, JUNO_RIVAL_TOWNS[REACH].town);
  assert.equal(reachEntry.sectorId, 'sector_io_reach');
  assert.equal(reachEntry.title, reach.boardTitles[reachEntry.offerId]);
  const reachHail = reach.toasts.find((t) => typeof t === 'string' && t.includes('Juno Castellane'));
  assert.ok(reachHail, 'Reach hails her');
  assert.match(reachHail, /Reach Station/);
  assert.ok(reachHail.includes(reachEntry.title), 'the Reach hail names the credited job');
  assert.equal(reach.voiceCalls.length, 1);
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

test('a starter job is never credited to Juno, even expired on a town board', () => {
  const h = makeHarness(47);
  // The starter chain posts for the hull the pilot owns (new-game precondition).
  h.state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: ['mod_drill_amp'] }];
  h.state.player.activeShipIndex = 0;
  const helios = h.missions.ensureBoard('station_helios');
  assert.ok(helios && Array.isArray(helios.slots), 'the real Helios board posts');
  const starter = helios.slots.find((o) => o.source === 'starterJob' || o.source === 'starterEpisode');
  assert.ok(starter, 'the real Helios board posts a starter row');
  assert.equal(isJunoRivalEligibleOffer(starter, 'station_helios', 9999), false);
  assert.equal(isJunoRivalEligibleOffer(starter, CERES, 9999), false);

  // Defensive case, from that real starter body: expired on a town board,
  // its source tag still excludes it from the credit pass.
  h.state.missions.boards[CERES] = {
    refreshEpoch: 0,
    slots: [{ ...starter, stationId: CERES, expiresAtEpoch: 1 }],
  };
  h.state.simTime = 600;
  assert.equal(h.missions._creditExpiredJobsToJuno(CERES), null);
  assert.deepEqual(normalizeJunoRivalLedger(h.state.missions.junoRivalLedger), []);
  assert.equal(h.rivalEvents.length, 0);
});

test('the scanner-hail refresh seam credits Juno exactly once (ensureBoard is the single refresh path)', () => {
  // scanner.js resident hail calls missions.ensureBoard(stationId) before
  // docking — that exact call must not bypass her.
  const h = makeHarness(47);
  h.missions.ensureBoard(CERES);
  h.state.simTime = 600;
  h.missions.ensureBoard(CERES);
  assert.equal(h.state.missions.junoRivalLedger.length, 1);
  assert.equal(h.state.missions.junoRivalLedger[0].offerId, 'mo_station_ceres_0_1');
  assert.equal(h.hailEvents.length, 1);
  assert.equal(h.voiceCalls.length, 1);

  // The dock that follows finds the board already refreshed: no double credit.
  h.bus.emit('dock:docked', { stationId: CERES });
  assert.equal(h.state.missions.junoRivalLedger.length, 1);
  assert.equal(h.hailEvents.length, 1);
});

test('the Juno ledger defaults for an old save and survives save/load normalization', () => {
  const h = makeHarness(47);
  // Old save: the field does not exist at all. Its default is "absent, read
  // as empty" — materialising [] would change every untouched save's shape.
  delete h.state.missions.junoRivalLedger;
  h.bus.emit('save:loaded', {});
  assert.equal(h.state.missions.junoRivalLedger, undefined);
  assert.deepEqual(normalizeJunoRivalLedger(h.state.missions.junoRivalLedger), []);

  // A saved ledger round-trips through the load normalization untouched,
  // and the dedupe list is derived from it.
  const saved = [{
    offerId: 'mo_station_ceres_0_1', stationId: CERES, town: 'Ceres Refinery',
    sectorId: 'sector_ceres_belt', title: 'Escort a convoy to Cut Refinery',
    type: 'escort', expiredEpoch: 1, atSimTime: 600, rewardCr: 5406,
  }];
  h.state.missions.junoRivalLedger = JSON.parse(JSON.stringify(saved));
  h.bus.emit('save:loaded', {});
  assert.deepEqual(h.state.missions.junoRivalLedger, saved);
  assert.deepEqual(h.state.missions.junoRivalCreditedIds, ['mo_station_ceres_0_1']);

  assert.deepEqual(normalizeJunoRivalLedger(undefined), []);
  assert.deepEqual(normalizeJunoRivalLedger('garbled'), []);
  assert.deepEqual(normalizeJunoRivalLedger([{ nope: true }]), []);
});

test('a real credit round-trips through serialize/deserialize and the save fallback, and is never credited twice', () => {
  // Earn a real credit on the pre-refresh seam: the credited row is still
  // posted when the save is taken, so the reload must dedupe it.
  const h = makeHarness(47);
  h.missions.ensureBoard(CERES);
  h.state.simTime = 600;
  const entry = h.missions._creditExpiredJobsToJuno(CERES);
  assert.ok(entry, 'the real credit pass credits Juno');
  assert.equal(entry.offerId, 'mo_station_ceres_0_1');

  // The REAL producer seam the shipped test skipped: serialize() itself.
  const saved = JSON.parse(JSON.stringify(h.missions.serialize()));
  assert.ok('junoRivalLedger' in saved, 'serialize() writes the ledger key');
  assert.equal(saved.junoRivalLedger.length, 1);
  assert.equal(saved.junoRivalLedger[0].offerId, entry.offerId);
  assert.ok(saved.junoRivalCreditedIds.includes(entry.offerId), 'serialize() writes the dedupe list');

  // Fresh harness, real chunked deserialize + save:loaded.
  const h2 = makeHarness(47);
  h2.missions.deserialize(saved);
  h2.bus.emit('save:loaded', {});
  assert.deepEqual(h2.state.missions.junoRivalLedger, h.state.missions.junoRivalLedger);
  assert.ok(h2.state.missions.junoRivalCreditedIds.includes(entry.offerId));

  // The credited row is still posted and expired on the restored board:
  // the reloaded credit pass must not credit it (or hail) twice.
  h2.state.simTime = 600;
  h2.missions._creditExpiredJobsToJuno(CERES);
  assert.equal(
    h2.state.missions.junoRivalLedger.filter((row) => row.offerId === entry.offerId).length,
    1,
    'a previously credited job is not credited twice after reload',
  );
  assert.equal(h2.rivalEvents.some((p) => p.offerId === entry.offerId), false);

  // The fallback restore (saveSystem with no missions system registered).
  const fb = Object.create(saveProto);
  fb.state = { missions: { boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null } };
  fb.registry = { get: () => null };
  fb._restoreMissions(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(fb.state.missions.junoRivalLedger, h.state.missions.junoRivalLedger);
  assert.deepEqual(fb.state.missions.junoRivalCreditedIds, h.state.missions.junoRivalCreditedIds);

  // Old-save fixture: no ledger keys at all loads empty — and can still credit.
  const oldSaved = JSON.parse(JSON.stringify(saved));
  delete oldSaved.junoRivalLedger;
  delete oldSaved.junoRivalCreditedIds;
  const h3 = makeHarness(47);
  h3.missions.deserialize(oldSaved);
  h3.bus.emit('save:loaded', {});
  assert.equal(h3.state.missions.junoRivalLedger, undefined);
  assert.deepEqual(normalizeJunoRivalLedger(h3.state.missions.junoRivalLedger), []);
  h3.state.simTime = 600;
  h3.missions.ensureBoard(CERES);
  assert.equal(h3.state.missions.junoRivalLedger.length, 1, 'an old save credits normally afterwards');
});

test('the ledger caps at the newest 60 and dedupe survives trimming for offers still on a board', () => {
  const rows = Array.from({ length: JUNO_RIVAL_LEDGER_CAP + 10 }, (_, i) => ({
    offerId: `mo_station_ceres_0_${i}`, stationId: CERES, town: 'Ceres Refinery', title: `Job ${i}`,
  }));
  const trimmed = normalizeJunoRivalLedger(rows);
  assert.equal(trimmed.length, JUNO_RIVAL_LEDGER_CAP);
  assert.equal(trimmed[0].offerId, 'mo_station_ceres_0_10', 'the oldest rows trim first');
  assert.equal(trimmed[trimmed.length - 1].offerId, `mo_station_ceres_0_${rows.length - 1}`);
  // Duplicate ids keep their newest occurrence.
  const dup = normalizeJunoRivalLedger([rows[0], { ...rows[0], title: 'newer' }]);
  assert.equal(dup.length, 1);
  assert.equal(dup[0].title, 'newer');

  // Saved-board snapshot fixture: the oldest ledger id's offer is STILL
  // posted (expired) on the Ceres board. Trimming must not forget it.
  const h = makeHarness(47);
  h.state.missions.junoRivalLedger = JSON.parse(JSON.stringify(rows));
  h.state.missions.boards[CERES] = {
    refreshEpoch: 0,
    slots: [{ id: 'mo_station_ceres_0_0', stationId: CERES, type: 'mine', title: 'Mine the old seam', expiresAtEpoch: 1, reward_cr: 100 }],
  };
  h.state.simTime = 600;
  h.missions._creditExpiredJobsToJuno(CERES);
  assert.equal(h.state.missions.junoRivalLedger.length, JUNO_RIVAL_LEDGER_CAP);
  assert.equal(
    h.state.missions.junoRivalLedger.some((row) => row.offerId === 'mo_station_ceres_0_0'),
    false,
    'the trimmed row is gone from the ledger',
  );
  assert.ok(
    h.state.missions.junoRivalCreditedIds.includes('mo_station_ceres_0_0'),
    'dedupe still remembers the trimmed id while its offer is on a board',
  );
  assert.equal(h.rivalEvents.length, 0, 'the trimmed-but-posted job is not credited again');
});

test('the next town hail reads the previous hail record, and the bark repeat guard holds', () => {
  const h = makeHarness(47);
  // Init the real director on this run's state first (its live-game wiring;
  // the director's own internal lines go to a separate sink so only the
  // Juno hails count below), so its admission gate holds line memory here.
  barkDirector.init({
    state: h.state, bus: h.bus, helpers: { voice: { say: () => true } }, registry: h.registry,
  });
  // The hail plant finds the director through the session registry (dddb3d308a),
  // so the harness has to hand it over or the gate is silently skipped.
  h.registry.get = (name) => (name === 'barkDirector' ? barkDirector : null);
  try {
    h.missions.ensureBoard(CERES);
    h.missions.ensureBoard(DRIFT);
    h.state.simTime = 600;
    h.bus.emit('dock:docked', { stationId: CERES });
    h.bus.emit('dock:docked', { stationId: DRIFT });
    assert.deepEqual(
      h.state.missions.junoRivalLedger.map((row) => row.stationId),
      [CERES, DRIFT],
    );

    const ceresHail = h.toasts.find((t) => typeof t === 'string' && t.includes('Ceres Refinery desk'));
    const driftHail = h.toasts.find((t) => typeof t === 'string' && t.includes('Drift Market clerk'));
    assert.ok(ceresHail && driftHail);
    const ledger = h.state.missions.junoRivalLedger;
    assert.ok(driftHail.includes(ledger[1].title), 'the hail names the job she just took');
    assert.ok(driftHail.includes(ledger[0].title),
      'the next hail mentions the job she took before it');
    assert.equal(h.state.world.junoRivalLastHail.offerId, 'mo_station_drift_0_1');
    assert.equal(h.voiceCalls.length, 2, 'both hails are spoken (different lines, different towns)');

    // The same credit again inside the repeat window: the toast still lands
    // (the town says it), the voice does not (same town speaker, same event).
    const voiceBefore = h.voiceCalls.length;
    const toastsBefore = h.toasts.length;
    h.bus.emit(JUNO_RIVAL_EVENT, h.rivalEvents[h.rivalEvents.length - 1]);
    assert.equal(h.toasts.length, toastsBefore + 1, 'the hail text still shows');
    assert.equal(h.voiceCalls.length, voiceBefore, 'the bark director repeat guard refuses a repeat');
  } finally {
    barkDirector.destroy();
  }
});
