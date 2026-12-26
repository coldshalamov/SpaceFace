// PQ-032.00 — beats 1-3 are physical set pieces with headline verbs, and a tow job's cargo has to be
// fetched: it never lands inside the yard it is bound for.
// The books themselves are played with their real receipts in story-spine-route.test.mjs, and B3's
// receivers are covered by slate-core.test.mjs and maw-recovery.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import {
  AUTHORED_SET_PIECE_HEADLINE,
  PQ032_BEAT_SET_PIECES,
  STORY_BEATS,
  listPq032SpineSetPieces,
} from '../src/data/missions.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  buildMissionBoardContract,
  validateEmbodiedDialogue,
  validateEmbodiedMissions,
} from '../src/story/campaign47a/index.js';
import { missions } from '../src/systems/missions.js';
import { world } from '../src/systems/world.js';

const SEED = 3200;
// src/systems/missionShared.js PHYSICAL_BERTH_WU. Mirrored so a silent change shows up here.
const PHYSICAL_BERTH_WU = 700;

function printSpine() {
  for (const row of listPq032SpineSetPieces()) {
    console.log(`PQ-032.00 ${row.id} ${row.headlineVerb} (${row.setPiece})`);
  }
}

test('PQ-032.00 leftover set pieces name physical headline verbs', () => {
  printSpine();
  // PQ032_BEAT_SET_PIECES is DERIVED from STORY_BEATS (src/data/missions.js), so the deepEqual rows
  // and the `beat.headlineVerb === row.headlineVerb` check below are self-referential — they pin the
  // spelling of the table, not any behaviour. The load-bearing assertions in this test are the
  // buildMissionBoardContract ones: what the station board actually posts.
  //
  // W-BOOKS-0-2 / W-BOOKS-3-4 (§34.7): B1–B3 play the authored book lists, so only B3's
  // long tow keeps the leftover single set-piece row — the wrecking-ball contract and the
  // pod rescue moved into the book-contract flow.
  assert.equal(PQ032_BEAT_SET_PIECES.length, 1);
  assert.deepEqual(PQ032_BEAT_SET_PIECES.map((row) => row.id), [
    'bigger_boat',
  ]);
  assert.deepEqual(PQ032_BEAT_SET_PIECES.map((row) => row.headlineVerb), [
    'tow',
  ]);
  assert.deepEqual(PQ032_BEAT_SET_PIECES.map((row) => row.setPiece), [
    'variance adjustment + feed the maw + foreman',
  ]);
  assert.deepEqual(PQ032_BEAT_SET_PIECES.map((row) => row.physicalType), [
    'tow_recovery',
  ]);
  for (const row of PQ032_BEAT_SET_PIECES) {
    const beat = STORY_BEATS[row.beat];
    assert.equal(beat.id, row.id);
    assert.equal(beat.headlineVerb, row.headlineVerb);
    assert.equal(beat.authoredSetPieceId, row.authoredSetPieceId);
    const offer = buildMissionBoardContract(row.beat, { seed: SEED, epoch: 1 });
    assert.ok(offer, `${row.id} must post a board contract`);
    assert.equal(offer.type, row.physicalType);
    assert.equal(offer.params.authoredSetPieceId, row.authoredSetPieceId);
    assert.equal(offer.params.completionMethods.length, 2);
    assert.match(offer.title, AUTHORED_SET_PIECE_HEADLINE);
    assert.equal(offer.title.toLowerCase().startsWith(row.headlineVerb), true);
  }
  assert.deepEqual(validateEmbodiedMissions(), { ok: true, errors: [] });
  assert.deepEqual(validateEmbodiedDialogue(), { ok: true, errors: [] });
});

// A jump lands the pilot 650-710 WU from Expanse Refinery and the cargo is placed 220-300 WU around
// the pilot, so without a guard it could start inside the delivery radius and docking paid for it.
test('PQ-032.00 a live jump leaves tow cargo outside the delivery radius, and docking alone pays nothing', () => {
  const sector = SECTORS.find((row) => row.id === 'sector_io_reach');
  const origin = sector.stations.find((row) => row.id === 'station_reach');
  const expanse = ['sector_charon_expanse', 'station_expanse'];
  const runs = [0, 1, 2, 3, 4, 5].map((i) => [SEED + i, ...expanse]);
  // Ash Cache authors its cargo 200 WU out. The last run puts a rock on the cargo's spot and places
  // it again: it must go sideways, neither into the yard nor into the rock.
  runs.push([SEED, 'sector_ashfall_reach', 'station_ashcache'], [3204, ...expanse, true]);
  for (const [seed, destSectorId, destStationId, blocked] of runs) {
    const sim = createSimulation({ seed, systems: [missions, world], updateOrder: [] });
    const { state } = sim;
    state.mode = 'flight';
    state.player.credits = 250000;
    const player = sim.spawn({
      type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      hull: 200, hullMax: 200, radius: 8,
    });
    state.playerId = player.id;
    state.onboarding = { active: false, finished: true };
    const jobs = sim.registry.get('missions');
    const offer = jobs._rollOffer('tow_recovery', { ...origin, sectorId: sector.id }, () => 0.25,
      jobs._epoch(), 0, { attachConditions: false });
    Object.assign(offer, { destSectorId, destStationId, collateral_cr: 0, minRep: 0 });
    delete offer.factionId;
    state.missions.boards[origin.id] = { refreshEpoch: 0, slots: [offer] };
    state.world.currentSectorId = sector.id;
    state.ui.docked = true;
    state.ui.dockedStationId = origin.id;
    assert.equal(jobs.acceptMission(offer.id), true);
    state.ui.docked = false;
    sim.registry.get('world').enterSector(destSectorId,
      { fromJump: true, via: 'jump', fromSectorId: sector.id });
    player.pos.x = state.world.entryPoint.x;
    player.pos.z = state.world.entryPoint.z;
    jobs.spawnTargetsForSector(destSectorId);
    const mission = state.missions.active.find((row) => row.type === 'tow_recovery');
    let core = state.entities.get(mission.targetEntityIds[0]);
    if (blocked) {
      const spot = { x: core.pos.x, z: core.pos.z };
      core.alive = false;
      mission.targetEntityIds.length = 0;
      sim.spawn({ type: 'asteroid', team: 2, pos: { ...spot }, vel: { x: 0, z: 0 }, radius: 30,
        mass: 500, hull: 500, hullMax: 500, collides: true });
      jobs.spawnTargetsForSector(destSectorId);
      core = state.entities.get(mission.targetEntityIds[0]);
      assert.ok(Math.hypot(core.pos.x - spot.x, core.pos.z - spot.z) > core.radius + 30,
        'the cargo is clear of the rock on its spot');
    }
    const berth = [...state.entities.values()].find((row) => row.type === 'station'
      && row.data?.stationId === destStationId);
    assert.ok(Math.hypot(core.pos.x - berth.pos.x, core.pos.z - berth.pos.z) > PHYSICAL_BERTH_WU,
      `seed ${seed}: the core must start outside the delivery radius`);
    player.pos.x = berth.pos.x + 40;
    player.pos.z = berth.pos.z;
    sim.bus.emit('dock:docked', { stationId: destStationId });
    assert.equal(mission.status, 'active', `seed ${seed}: docking without the core pays nothing`);
    sim.dispose();
  }
});
