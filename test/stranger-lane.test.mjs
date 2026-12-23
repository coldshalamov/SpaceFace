import assert from 'node:assert/strict';
import test from 'node:test';
import { __setStrangersForTest, pickStranger, tickLivedVignettes } from '../src/systems/livedWorldDirector.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { isDustLaneEncounter } from '../src/data/dustLane.js';
import { isOpeningSettling } from '../src/onboarding/opportunityAdmission.js';

const SECTOR = 'sector_ceres_belt';
const mark = sectorLocalToGlobalForSector({ x: 0, z: 0 }, SECTOR);
const fake = {
  id: 'stranger_test',
  livedVignette: true,
  zoneTypes: ['mining_belt'],
  title: 'TEST',
  stranger: { sectorId: SECTOR, at: { x: 0, z: 0 }, noticeR: 700, minSimS: 0 },
};

function playerAt(distance) {
  return { id: 1, type: 'ship', alive: true, pos: { x: mark.x + distance, z: mark.z } };
}

function makeRuntime(distance) {
  const pos = { x: mark.x + distance, z: mark.z };
  const state = {
    mode: 'flight',
    simTime: 1000,
    world: { currentSectorId: SECTOR },
    playerId: 1,
    entities: new Map([[1, { id: 1, type: 'ship', alive: true, pos }]]),
    entityList: [],
    encounterDirector: { live: {}, stats: {} },
    meta: { seed: 1 },
    ui: {},
    player: { flags: {} },
    onboarding: { finishedAt: 0 },
  };
  const requests = [];
  const director = {
    requestAuthoredEncounter: (payload) => {
      requests.push(payload);
      state.encounterDirector.stats.fired = (state.encounterDirector.stats.fired || 0) + 1;
      return { ok: true };
    },
  };
  const runtime = { state, registry: { get: (n) => (n === 'encounterDirector' ? director : null) } };
  return { runtime, state, requests, director };
}

test('(a)(b3)(e) end-to-end: fires at 650, quiet 0.5s later, retry after 600s', () => {
  const { runtime, state, requests } = makeRuntime(650);
  assert.equal(isOpeningSettling(state), false);
  __setStrangersForTest([fake]);
  try {
    tickLivedVignettes(runtime);
    assert.equal(requests.length, 1, 'one stranger request at 650');
    assert.deepEqual(requests[0].anchor, mark);
    assert.equal(requests[0].force, true);
    assert.equal(requests[0].shapeId, 'stranger_test');

    state.simTime = 1000.5;
    tickLivedVignettes(runtime);
    assert.equal(requests.length, 1, 'second tick 0.5s later adds no request');

    const dir = state.encounterDirector;
    const player = playerAt(650);
    assert.equal(pickStranger(dir, SECTOR, player, 1000 + 599, [fake]), null, 'still on retry at t+599');
    const again = pickStranger(dir, SECTOR, player, 1000 + 601, [fake]);
    assert.ok(again, 'stranger returns at t+601');
    assert.equal(again.enc.id, 'stranger_test');
    assert.deepEqual(again.mark, mark);
  } finally {
    __setStrangersForTest(null);
  }
});

test('(b) 750 away is outside the notice ring', () => {
  const dir = { stats: {} };
  assert.equal(pickStranger(dir, SECTOR, playerAt(750), 1000, [fake]), null);
});

test('(b2) inner ring: 300 away is null, 550 away is the stranger', () => {
  const dir = { stats: {} };
  assert.equal(pickStranger(dir, SECTOR, playerAt(300), 1000, [fake]), null);
  const found = pickStranger(dir, SECTOR, playerAt(550), 1000, [fake]);
  assert.ok(found);
  assert.equal(found.enc.id, 'stranger_test');
  assert.deepEqual(found.mark, mark);
});

test('(c) wrong sector never picks', () => {
  const dir = { stats: {} };
  assert.equal(pickStranger(dir, 'sector_helios_prime', playerAt(650), 1000, [fake]), null);
});

test('(d) resolved stranger never picks again', () => {
  const dir = { stats: { livedSeen: { stranger_test: 'a' } } };
  assert.equal(pickStranger(dir, SECTOR, playerAt(650), 1000, [fake]), null);
  assert.equal(pickStranger(dir, SECTOR, playerAt(550), 999999, [fake]), null);
});

test('(f) minSimS in the future blocks the pick', () => {
  const late = { ...fake, stranger: { sectorId: SECTOR, at: { x: 0, z: 0 }, noticeR: 700, minSimS: 2000 } };
  const dir = { stats: {} };
  assert.equal(pickStranger(dir, SECTOR, playerAt(650), 1000, [late]), null);
});

test('pickStranger leaves dir.stats untouched (quiet)', () => {
  const dir = { stats: {} };
  pickStranger(dir, SECTOR, playerAt(750), 1000, [fake]);
  assert.deepEqual(dir.stats, {});
});

test('(g) dust lane excludes strangers', () => {
  const base = {
    id: 'dust_probe',
    deck: 'civilian',
    tier: 'ambient',
    zoneTypes: ['trade_lane'],
    gates: { externalOnly: true },
  };
  assert.equal(isDustLaneEncounter({ ...base, stranger: { sectorId: SECTOR, at: { x: 0, z: 0 } } }), false);
  assert.equal(isDustLaneEncounter({ ...base }), true);
});
