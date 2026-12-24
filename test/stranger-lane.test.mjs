import assert from 'node:assert/strict';
import test from 'node:test';
import { __setStrangersForTest, pickStranger, tickLivedVignettes } from '../src/systems/livedWorldDirector.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { isDustLaneEncounter } from '../src/data/dustLane.js';
import { createSimulation } from '../src/core/sim.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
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

// The people who are really out there, through the real director: a pilot flies the line from a gate
// or a dock towards the next place and somebody hails.
const ROUTES = {
  tin_hymn: ['sector_helios_prime', { x: 1280, z: -420 }, { x: -2388, z: 1592 }],
  dark_cones: ['sector_ceres_belt', { x: 1870, z: -1230 }, { x: -1100, z: 620 }],
  relief_lamp: ['sector_vesta_forge', { x: 900, z: -1890 }, { x: -480, z: 720 }],
  cold_kettle: ['sector_tethys_junction', { x: 1050, z: 380 }, { x: -2520, z: 120 }],
  skiff_saturday: ['sector_tethys_junction', { x: 1050, z: 380 }, { x: -2310, z: 1610 }],
};

function realFlight(id) {
  const [sectorId, from, to] = ROUTES[id];
  const sim = createSimulation({ seed: 4242, systems: [encounterDirector] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 1000;
  state.world.currentSectorId = sectorId;
  const director = sim.registry.get('encounterDirector');
  let nextId = 9e5;
  director.helpers = { ...director.helpers, spawnEntity: (opts) => {
    const e = { id: nextId++, type: opts.type || 'ship', alive: true, pos: { ...opts.pos }, vel: { x: 0, z: 0 },
      rot: 0, radius: 10, mass: 100, data: opts.data || {} };
    state.entities.set(e.id, e);
    return e;
  } };
  const a = sectorLocalToGlobalForSector(from, sectorId);
  const b = sectorLocalToGlobalForSector(to, sectorId);
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const player = { id: 1, type: 'ship', alive: true, pos: { ...a }, vel: { x: 0, z: 0 }, rot: 0, radius: 10, mass: 100, data: {} };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  const done = [];
  bus.on('encounter:resolved', (p) => done.push(p));
  const dir = () => state.encounterDirector;
  /** Move `distance` along the line in one-second steps, asking the lane each second. */
  const fly = (distance, stop) => {
    for (let d = 0; d < distance; d += 100) {
      player.pos.x += (b.x - a.x) / length * 100;
      player.pos.z += (b.z - a.z) / length * 100;
      state.simTime += 1;
      tickLivedVignettes({ state, registry: sim.registry });
      if (stop?.()) return true;
    }
    return false;
  };
  const wait = (seconds) => {
    for (let i = 0; i < seconds && dir().live[`lived:${id}`]; i++) {
      state.simTime += 1;
      director.update(1, state);
    }
  };
  return { sim, state, bus, player, done, dir, fly, wait, length };
}

for (const id of Object.keys(ROUTES)) {
  test(`${id}: hails a pilot on the ordinary route, and an answer settles it for good`, () => {
    const t = realFlight(id);
    try {
      const live = () => t.dir().live[`lived:${id}`];
      assert.ok(t.fly(t.length, () => !!live()), 'the scene starts on the way');
      assert.equal(live().data.stranger, true);
      t.wait(12);
      const enc = ENCOUNTERS[id];
      t.bus.emit('encounter:choose', { encounterId: `lived:${id}`, choiceId: enc.choices[0].id });
      t.wait(5);
      assert.equal(t.done.at(-1).outcome, enc.choices[0].id);
      assert.equal(t.dir().stats.livedSeen[id], enc.choices[0].id);
      assert.equal(pickStranger(t.dir(), ROUTES[id][0], t.player, 1e6, [enc]), null);
    } finally { t.sim.dispose?.(); }
  });
}

test('flying past is not an answer: no grudge, and they are there on a later pass', () => {
  const t = realFlight('dark_cones');
  try {
    t.fly(t.length, () => !!t.dir().live['lived:dark_cones']);
    t.player.pos.x += 5000;
    t.wait(90);
    assert.equal(t.done.at(-1).outcome, 'aborted:walked_away');
    assert.equal(t.dir().stats.livedSeen?.dark_cones, undefined);
    assert.ok(t.dir().stats.strangerRetryAt.dark_cones > 1000, 'back after the retry');
  } finally { t.sim.dispose?.(); }
});
