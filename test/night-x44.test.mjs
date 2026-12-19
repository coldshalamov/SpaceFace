// X44 — board stability on the returned dock + second refresh (same update).
//
// The dock handler reads ensureBoard (missions.js dock:docked), and a docked
// turn-in can read it again in the same visit. At beat 4 on the live route,
// accepting a faction branch-intro (patrol at Helios) removes the offer from
// the slots while story.branch stays open until completion. Before: the
// needs-intro read looked only at the slots, so the very next refresh treated
// the flown intro as missing, rebuilt the whole board (new board object, full
// _generateOffers) and re-rolled the same intro onto it — the player could
// accept the same mission twice, and every desk read while the intro was in
// flight paid a full reconstruction. After: a flown intro satisfies the board
// (no rebuild, no repost, same slots in the same order), the roll itself
// declines while its branch intro is active (epoch rebuilds included), and a
// settled branch never reposts. A declined hauler side lot stays withdrawn
// across the same double refresh.
//
// Traces drive the exported missions object: ensureBoard (the seam the dock
// handler calls), acceptMission, postBoardOffer, declineHaulerSideLot.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as missionData from '../src/data/missions.js';
import { missions } from '../src/systems/missions.js';

const INTRO_TAG = missionData.STORY_BRANCH_INTRO_TAG;
const STATION = 'station_helios'; // faction_scn -> patrol branch intro
const REFRESH_SEC = missionData.MISSION_TUNING.refreshSec || 600;

class Bus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(name, fn) { const rows = this.handlers.get(name) || []; rows.push(fn); this.handlers.set(name, rows); }
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
}

function baseState() {
  return {
    meta: { seed: 44, playtimeS: 0 },
    seed: 44,
    tick: 0,
    simTime: 100,
    mode: 'flight',
    playerId: 1,
    player: {
      credits: 500000,
      researchPoints: 0,
      cargo: { items: {}, capVolume: 500, capMass: 500, usedVolume: 0, usedMass: 0 },
      stats: {},
    },
    missions: {
      boards: {},
      active: [],
      completedLog: [],
      receipts: [],
      nextId: 1,
      config: JSON.parse(JSON.stringify(missionData.MISSION_TUNING)),
    },
    // Beat 4 already reached on the live (embodied) route: accepting an intro
    // leaves the branch pending until completion instead of settling it.
    story: { beatIndex: 4, branch: null, flags: { embodied_route: true }, chainProgress: 0 },
    factions: { faction_scn: { rep: 500 } },
    world: { currentSectorId: 'sector_forge', activeSector: { stations: [] } },
    economy: { markets: {} },
    entities: new Map(),
    entityList: [],
    ui: { docked: false, dockedStationId: null, trackedMissionId: null },
    nav: {},
    settings: { gameplay: { tutorialHints: false } },
  };
}

function boot(state, helpers = {}) {
  const bus = new Bus();
  const sys = { ...missions };
  sys.init({
    state, bus,
    helpers: { voice: { say: () => true }, ...helpers },
    registry: { get: () => null },
  });
  return { bus, sys };
}

function register(state, e) {
  state.entities.set(e.id, e);
  state.entityList.push(e);
  return e;
}

const introOn = (board) => board.slots.find((o) => o && o.storyTag === INTRO_TAG);
const flownIntros = (state) => state.missions.active.filter((m) => m && m.storyTag === INTRO_TAG);

test('x44 accepted branch intro is not resurrected by the second board refresh', () => {
  const state = baseState();
  const { sys } = boot(state);
  register(state, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {}, isPlayer: true });

  const board1 = sys.ensureBoard(STATION);
  const intro = introOn(board1);
  assert.ok(intro, 'the beat-4 live board posts the patrol intro');
  assert.equal(intro.storyBranch, 'patrol');

  assert.equal(sys.acceptMission(intro.id), true, 'the intro accepts through the board seam');
  assert.equal(flownIntros(state).length, 1, 'exactly one intro mission is flown');
  assert.equal(state.story.branch, null, 'live route: accepting does not settle the branch');
  assert.equal(introOn(board1), undefined, 'the accepted intro leaves the slots');

  // Returned dock + second refresh in the same visit: ensureBoard again.
  const idsBefore = board1.slots.map((o) => o && o.id);
  const board2 = sys.ensureBoard(STATION);
  assert.equal(board2, board1, 'same-epoch second refresh reuses the board — no reconstruction');
  assert.deepEqual(board2.slots.map((o) => o && o.id), idsBefore,
    'selection and order are stable across the second refresh');
  assert.equal(introOn(board2), undefined, 'the flown intro is not resurrected');

  // The same mission cannot be assigned twice.
  assert.equal(sys.acceptMission(intro.id), false, 'no second acceptance of the flown intro');
  assert.equal(flownIntros(state).length, 1);

  // Epoch rollover while the intro is still flown: the rebuild must not roll
  // a second copy onto the fresh board.
  state.simTime += 2 * REFRESH_SEC;
  const board3 = sys.ensureBoard(STATION);
  assert.equal(introOn(board3), undefined, 'epoch rebuild does not repost the flown intro');
  assert.equal(flownIntros(state).length, 1);
});

test('x44 withdrawn side lot stays withdrawn; a settled branch never reposts its intro', () => {
  const state = baseState();
  const { sys } = boot(state);
  register(state, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {}, isPlayer: true });

  const board1 = sys.ensureBoard(STATION);
  const intro = introOn(board1);
  assert.ok(intro, 'the beat-4 live board posts the patrol intro');

  // Withdrawn leg: a hauler side lot posted at the Coalition dock, declined
  // there, must stay off the board across double refreshes (no sync reposts it).
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_coalition';
  const posted = sys.postBoardOffer({
    id: 'x44-side-lot',
    type: 'smuggling_run',
    stationId: 'station_coalition',
    destStationId: STATION,
    factionId: null,
    reward_cr: 480,
    collateral_cr: 0,
    preloadedCargo: true,
    params: { cmdtyId: 'cmdty_stolen_goods', qty: 1, haulerSideLot: true },
  });
  assert.equal(posted.ok, true);
  assert.equal(sys.declineHaulerSideLot('x44-side-lot'), true, 'the declined lot leaves the board');
  const lotBoard1 = sys.ensureBoard('station_coalition');
  const lotBoard2 = sys.ensureBoard('station_coalition');
  assert.equal(lotBoard2, lotBoard1, 'double refresh reuses the lot board');
  assert.ok(!lotBoard2.slots.some((o) => o && o.id === 'x44-side-lot'),
    'the withdrawn lot is not resurrected by either refresh');

  // Completed leg: accept the intro, then follow the settlement's durable
  // outcome (the mission leaves active, story.branch is stamped) and read
  // the board again — including across an epoch boundary.
  assert.equal(sys.acceptMission(intro.id), true);
  assert.equal(flownIntros(state).length, 1);
  state.missions.active = state.missions.active.filter((m) => m.storyTag !== INTRO_TAG);
  state.story.branch = 'patrol';
  delete state.story.flags.pick_a_side_pending;

  const settled1 = sys.ensureBoard(STATION);
  assert.equal(introOn(settled1), undefined, 'a settled branch does not repost its intro');
  state.simTime += 2 * REFRESH_SEC;
  const settled2 = sys.ensureBoard(STATION);
  assert.equal(introOn(settled2), undefined, 'nor across an epoch rebuild');
});

test('x44 legacy intro without storyBranch stamp still blocks repost and re-accept', () => {
  const state = baseState();
  const { sys } = boot(state);
  register(state, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {}, isPlayer: true });

  const board1 = sys.ensureBoard(STATION);
  const intro = introOn(board1);
  assert.ok(intro, 'the beat-4 live board posts the patrol intro');
  assert.equal(intro.storyBranch, 'patrol');
  assert.equal(sys.acceptMission(intro.id), true, 'the intro accepts through the board seam');

  // Old-save shape a live accept never writes any more: numeric tag, no stamp.
  // The faction still names the branch (storyBranchIntroForOffer derivation).
  const flown = state.missions.active.find((m) => m && m.storyTag === INTRO_TAG);
  assert.ok(flown, 'the live accept flies one intro');
  assert.equal(flown.factionId, intro.factionId, 'the flown intro carries its faction');
  delete flown.storyBranch;
  flown.storyTag = 4;
  assert.equal('storyBranch' in flown, false, 'legacy shape: no storyBranch field');
  const legacyFlown = () => state.missions.active.filter((m) => m && m.status === 'active'
    && (m.storyTag === INTRO_TAG || m.storyTag === 4)).length;
  assert.equal(legacyFlown(), 1);

  // Returned dock + second refresh in the same visit: same board, no repost.
  const idsBefore = board1.slots.map((o) => o && o.id);
  const board2 = sys.ensureBoard(STATION);
  assert.equal(board2, board1, 'legacy flown intro satisfies the board — no reconstruction');
  assert.deepEqual(board2.slots.map((o) => o && o.id), idsBefore,
    'selection and order are stable across the second refresh');
  assert.equal(introOn(board2), undefined, 'the legacy flown intro is not resurrected');
  assert.ok(!board2.slots.some((o) => o && o.id === intro.id), 'no second copy of the intro door');

  // The same mission cannot be assigned twice.
  assert.equal(sys.acceptMission(intro.id), false, 'no second acceptance of the legacy flown intro');
  assert.equal(legacyFlown(), 1);

  // Epoch rollover while the legacy intro is still flown: the rebuild declines the roll.
  state.simTime += 2 * REFRESH_SEC;
  const board3 = sys.ensureBoard(STATION);
  assert.equal(introOn(board3), undefined, 'epoch rebuild does not repost the legacy flown intro');
  assert.equal(legacyFlown(), 1);
});
