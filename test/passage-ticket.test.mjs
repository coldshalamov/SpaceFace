// fh2-passage-ticket: a skipped/closed first conversation cannot swallow the
// chosen hull's starter job. Real producer route (lg-starter-jobs harness
// shape, seed 4242): real Helios board via ensureBoard, real Kessler reply,
// real acceptMission, real mining settlement. Dismissal = close the
// conversation and undock without accepting; return later (past a board
// epoch) and the same ticket must still be takeable exactly once.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { starterJobStepsDone } from '../src/data/starterJobs.js';
import { missions } from '../src/systems/missions.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';
import {
  kesslerStarterWorkReply,
} from '../src/ui/station/starterWorkdayConversation.js';

const SEED = 4242;
const STATION = 'station_helios';
const CHOICE = 'helios_local_work';

function helios() {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === 'station_helios');
    if (station) return { ...station, sectorId: sector.id };
  }
  return null;
}

function boot() {
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
  const sim = createSimulation({ seed: SEED, systems: [missions], updateOrder: [] });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 5000;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
  }];
  state.missions.starterJobStep = { starter_hitch: 1 }; // the iron is the second job
  const info = helios();
  state.world.currentSectorId = info.sectorId;
  const payouts = [];
  sim.bus.on('economy:grantCredits', (payload) => {
    if (payload && String(payload.reason || '').startsWith('mission:')) payouts.push(payload.amount);
  });
  return { sim, state, player, info, payouts, missionsSys: sim.registry.get('missions') };
}

function starterOffer(slots, step) {
  return (slots || []).find((offer) => offer && offer.params
    && offer.params.starterJobId === 'starter_hitch'
    && offer.params.starterStep === step) || null;
}

function dockAtHelios(h) {
  h.state.ui.docked = true;
  h.state.ui.dockedStationId = STATION;
}

test('close the first conversation, undock, return past a board epoch: ticket still takeable, completes once', () => {
  const h = boot();
  try {
    h.state.simTime = 100;
    dockAtHelios(h);
    const firstBoard = h.missionsSys.ensureBoard(STATION);
    const offered = starterOffer(firstBoard.slots, 2);
    assert.ok(offered, 'the iron is posted on the first dock');

    // The first conversation: Kessler shows the exact board offer. The pilot
    // closes it without accepting and undocks — dismissal, not acceptance.
    const seen = kesslerStarterWorkReply(h.state, STATION, CHOICE);
    assert.equal(seen.missionOffer, offered, 'conversation exposes the board ticket');
    h.state.ui.docked = false;
    assert.equal(kesslerStarterWorkReply(h.state, STATION, CHOICE).missionOffer, undefined,
      'away from the desk the conversation offers nothing');

    // Away past a board refresh epoch (600 s), then back at the same berth.
    h.state.simTime = 1300;
    dockAtHelios(h);
    const returned = h.missionsSys.ensureBoard(STATION);
    const again = starterOffer(returned.slots, 2);
    assert.ok(again, 'the same starter ticket is back on the Helios board after dismissal');
    assert.equal(again.id, offered.id, 'it is the existing ticket, not a different job');
    const reply = kesslerStarterWorkReply(h.state, STATION, CHOICE);
    assert.equal(reply.missionOffer, again, 'the desk re-exposes the ticket on return');

    // Take it from the board and fly it: accepted is the only active state.
    assert.equal(h.missionsSys.acceptMission(again.id), true, 'the returned ticket accepts');
    const iron = h.state.missions.active.find((row) => row.params && row.params.starterStep === 2);
    assert.ok(iron && iron.status === 'active', 'the accepted mission is active');
    assert.equal(starterOffer(h.missionsSys.ensureBoard(STATION).slots, 2), null,
      'accept consumes the board offer; no duplicate posts while active');
    assert.equal(kesslerStarterWorkReply(h.state, STATION, CHOICE).missionOffer, undefined,
      'the desk does not re-offer an accepted ticket');

    h.sim.bus.emit('mining:yield', {
      commodityId: iron.params.cmdtyId, qty: iron.objectiveTarget, minerId: h.state.playerId,
    });
    assert.equal(h.state.missions.active.some((row) => row.id === iron.id), false, 'the ticket settled');
    assert.equal(starterJobStepsDone(h.state, 'starter_hitch'), 2);
    assert.deepEqual(h.payouts, [560], 'the iron ticket paid once, at its board rate');

    // Settlement consumed the iron: a stale board row for it never revives,
    // and the desk/board move on to the next step only.
    returned.slots.push({ ...again });
    const after = h.missionsSys.ensureBoard(STATION);
    assert.equal(starterOffer(after.slots, 2), null, 'the settled step does not repost');
    assert.ok(starterOffer(after.slots, 3), 'the next starter step posts after settlement');
    assert.equal(kesslerStarterWorkReply(h.state, STATION, CHOICE).missionOffer.params.starterStep, 3);
  } finally { h.sim.dispose(); }
});

test('a saved standing offer survives repair with its original terms and identity', () => {
  const h = boot();
  try {
    h.state.simTime = 1300; // epoch 2: a stamp of expiresAtEpoch 1 is long past
    dockAtHelios(h);
    const board = h.missionsSys.ensureBoard(STATION);
    const live = starterOffer(board.slots, 2);
    assert.ok(live, 'the iron is posted');
    // Simulate the saved row an older build left on the board.
    live.expiresAtEpoch = 1;
    assert.equal(kesslerStarterWorkReply(h.state, STATION, CHOICE).missionOffer, undefined,
      'the desk never presents an expired row as a live posting');

    const synced = h.missionsSys.ensureBoard(STATION);
    const fresh = starterOffer(synced.slots, 2);
    assert.equal(fresh, live, 'repair does not reroll an agreed ticket');
    assert.ok(fresh, 'the sync keeps the unfinished ticket posted');
    assert.ok(!(Number.isFinite(fresh.expiresAtEpoch) && fresh.expiresAtEpoch <= 2),
      'the replacement starter ticket carries no dead expiry');
    assert.equal(kesslerStarterWorkReply(h.state, STATION, CHOICE).missionOffer, fresh);
    assert.equal(h.missionsSys.acceptMission(fresh.id), true, 'the recovered ticket accepts');
  } finally { h.sim.dispose(); }
});

test('the three standing Helios jobs stay available when a pilot spends several epochs away', () => {
  const h = boot();
  try {
    h.state.simTime = 1300;
    dockAtHelios(h);
    const desk = h.missionsSys.ensureBoard(STATION);
    const rows = desk.slots.filter(row => row.source === 'firstBoard');
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.equal(row.expiresAtEpoch, undefined, row.id);
      row.expiresAtEpoch = 1;
    }
    const fixed = h.missionsSys.ensureBoard(STATION).slots.filter(row => row.source === 'firstBoard');
    assert.deepEqual(fixed.map(row => row.id), rows.map(row => row.id));
    assert.ok(fixed.every(row => row.expiresAtEpoch === undefined));
  } finally { h.sim.dispose(); }
});

test('only an accepted starter mission blocks the posting; a retained dead row does not swallow it', () => {
  const h = boot();
  try {
    h.state.simTime = 100;
    dockAtHelios(h);
    const board = h.missionsSys.ensureBoard(STATION);
    const offered = starterOffer(board.slots, 2);
    assert.ok(offered);
    // A stale retained row that is not an accepted mission, and no board row.
    board.slots = board.slots.filter((offer) => offer !== offered);
    h.state.missions.active.push({ ...offered, status: 'failed' });
    const synced = h.missionsSys.ensureBoard(STATION);
    assert.ok(starterOffer(synced.slots, 2),
      'a non-active row does not block the unfinished ticket posting');
    assert.equal(kesslerStarterWorkReply(h.state, STATION, CHOICE).missionOffer.id, offered.id,
      'the desk exposes the ticket again');
  } finally { h.sim.dispose(); }
});
