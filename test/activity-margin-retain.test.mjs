/**
 * B1 validity-margin retain: every non-craft body keeps its stamp while its relative pose stays
 * inside the margin of every band its last full evaluation read. Twin worlds step the same
 * seeded random walk — one incremental, one explicitly requesting every evaluation — and the
 * stamps and every published list must match on every tick. SF_CLASSIFY_VERIFY is on for this
 * file, so each retained body is also fully re-evaluated inside the runtime.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SF_CLASSIFY_VERIFY = '1';
const runtimeModule = await import('../src/world/activityRuntime.js');
const {
  ensureActivityClassified,
  getClassifyMarginRetainStats,
  requestActivityReclassify,
} = runtimeModule;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BODY_TYPES = ['asteroid', 'payload', 'wreck', 'pickup', 'debris', 'station', 'beacon', 'fx', 'prop', 'gate'];

function makeWorld(seed) {
  const r = rng(seed);
  const player = {
    id: 1, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 }, radius: 6, maxSpeed: 120,
    data: { combat: {} }, flags: {},
  };
  const list = [player];
  for (let i = 0; i < 90; i++) {
    const type = BODY_TYPES[i % BODY_TYPES.length];
    const a = r() * Math.PI * 2;
    const d = 20 + r() * 900;
    const body = {
      id: 100 + i, type, alive: true,
      pos: { x: Math.cos(a) * d, z: Math.sin(a) * d },
      vel: { x: 0, z: 0 },
      radius: 4 + r() * 20,
      data: {}, flags: {},
    };
    if (type === 'station') body.data.dockRadius = 40 + r() * 40;
    if (type === 'station' && i % 20 === 5) {
      body._noMesh = true;
      body.physicsBody = { dynamic: false };
    }
    if (i % 7 === 3) body.vel = { x: (r() - 0.5) * 20, z: (r() - 0.5) * 20 };
    if (type === 'beacon' && i % 3 === 0) body.data.itinerary = { kind: 'drift' };
    list.push(body);
  }
  // One rock on a collision course with the player.
  list.push({ id: 900, type: 'asteroid', alive: true, pos: { x: 160, z: 0 }, vel: { x: -60, z: 0 },
    radius: 8, data: {}, flags: {} });
  const entities = new Map(list.map((e) => [e.id, e]));
  return {
    tick: 1,
    simTime: 1,
    playerId: 1,
    entities,
    entityList: list,
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true, version: 1, physicsStaticVersion: 1,
      projectiles: [], closedFormMovers: [],
    },
    camera: { zoom: 144, tilt: 60 },
    settings: { video: { fov: 50 } },
    runtime: { profileId: 'production' },
    player: {},
    combat: { trace: { events: [] } },
    world: { currentSectorId: 'sector_test', records: { byId: {} } },
    __rng: rng(seed ^ 0x9e3779b9),
  };
}

// One deterministic step of the scripted random walk. Both twins call this with the same seed.
function mutate(state) {
  const r = state.__rng;
  const player = state.entities.get(1);
  const t = state.tick;
  if (r() < 0.04) {
    player.vel.x = (r() - 0.5) * 240;
    player.vel.z = (r() - 0.5) * 240;
  }
  if (r() < 0.01) player.vel.x = player.vel.z = 0; // park
  player.pos.x += player.vel.x / 60;
  player.pos.z += player.vel.z / 60;
  if (t % 401 === 0) { player.pos.x += 700; player.pos.z -= 300; } // teleport
  if (t % 173 === 0) state.camera.zoom = state.camera.zoom === 144 ? 180 : 144; // zoom change
  for (const e of state.entityList) {
    if (e.isPlayer || !e.vel) continue;
    e.pos.x += e.vel.x / 60;
    e.pos.z += e.vel.z / 60;
  }
  const pick = (k) => state.entityList[1 + ((t * 31 + k * 17) % (state.entityList.length - 1))];
  if (t % 37 === 0) { const e = pick(1); e.data.jobId = e.data.jobId ? undefined : `job_${t}`; }
  if (t % 41 === 0) { const e = pick(2); e.flags.tethered = !e.flags.tethered; }
  if (t % 43 === 0) { const e = pick(3); e.data.escort = !e.data.escort; }
  if (t % 47 === 0) { const e = pick(4); e.data.itinerary = e.data.itinerary ? undefined : { kind: 'x' }; }
  if (t % 53 === 0) { const e = pick(5); e.data.nextEventAtT = state.simTime + 0.25; } // wake comes due
  if (t % 59 === 0) { const e = pick(6); e.data.visualRadius = e.data.visualRadius ? undefined : 70; }
  if (t % 61 === 0) state.player.miningTargetId = state.player.miningTargetId == null ? pick(7).id : null;
  if (t % 67 === 0) { // the player damages a body: a two-second damage pin that expires on its own
    state.combat.trace.events.push({ kind: 'damage', tick: t, attackerId: 1, targetId: pick(8).id });
  }
  if (t % 71 === 0) { const e = pick(9); e.radius *= 0.9; } // mined rock shrinks
  if (t % 211 === 0) { // re-arm the collision-course rock ahead of the player
    const rock = state.entities.get(900);
    rock.pos.x = player.pos.x + 120;
    rock.pos.z = player.pos.z;
    rock.vel.x = player.vel.x - 80;
    rock.vel.z = player.vel.z;
  }
  state.tick++;
  state.simTime += 1 / 60;
}

function snapshot(state, rt) {
  const stamps = [];
  for (const e of state.entityList) {
    const s = e.activity;
    stamps.push(s ? [e.id, s.simTier, s.presentationTier, s.pins.join(','), s.pinnedExact,
      s.nextEventAtT, s.graceUntilT] : [e.id, null]);
  }
  return {
    stamps,
    exact: [...rt.exactIds],
    near: [...rt.nearIds],
    abstract: [...rt.abstractIds],
    dormant: [...rt.dormantIds],
    glass: [...rt.glassIds],
    runway: [...rt.runwayIds],
    statics: rt.physicsStatics.map((e) => e.id),
    dynamics: rt.physicsDynamics.map((e) => e.id),
    wake: rt.wakeCandidates.map((e) => e.id),
    counts: { ...rt.counts },
    published: { ...state.activityRuntime.counts },
  };
}

test('margin retain matches a full evaluation on every tick of a random walk across band edges', () => {
  for (const seed of [7, 99991]) {
    const a = makeWorld(seed);
    const b = makeWorld(seed);
    const before = getClassifyMarginRetainStats();
    for (let i = 0; i < 1200; i++) {
      const sa = snapshot(a, ensureActivityClassified(a));
      for (const body of b.entityList) requestActivityReclassify(b, body);
      const sb = snapshot(b, ensureActivityClassified(b));
      if (JSON.stringify(sa) !== JSON.stringify(sb)) assert.deepEqual(sa, sb, `seed ${seed} tick ${a.tick}: retained world diverged from full evaluation`);
      mutate(a);
      mutate(b);
    }
    const after = getClassifyMarginRetainStats();
    assert.equal(after.verify, true);
    assert.ok(after.retained - before.retained > 15000,
      `seed ${seed}: retain must carry most bodies (retained ${after.retained - before.retained})`);
    assert.ok(after.verified - before.verified >= after.retained - before.retained,
      'every retained body is verified against a full evaluation');
  }
});

test('a body leaves the retain when it crosses the glass edge, and rejoins it after a full evaluation', () => {
  const state = makeWorld(5);
  const rock = state.entityList.find((e) => e.type === 'asteroid' && e.id !== 900);
  rock.vel = { x: 0, z: 0 };
  const player = state.entities.get(1);
  player.vel.x = player.vel.z = 0;
  rock.pos.x = player.pos.x + 10;
  rock.pos.z = player.pos.z;
  let rt = ensureActivityClassified(state);
  assert.equal(rock.activity.presentationTier, 'R0_GLASS');
  const half = rt.glassHalfX;
  // Walk the player away along +x... the rock's relative offset sweeps toward the -x glass edge.
  player.vel.x = 120;
  let leftGlass = -1;
  for (let i = 0; i < 600 && leftGlass < 0; i++) {
    mutateQuiet(state);
    rt = ensureActivityClassified(state);
    const dx = rock.pos.x - player.pos.x;
    const onGlass = Math.abs(dx) <= half + rock.radius;
    assert.equal(rock.activity.presentationTier === 'R0_GLASS', onGlass, `tick ${state.tick} dx ${dx}`);
    if (!onGlass) leftGlass = state.tick;
  }
  assert.ok(leftGlass > 0, 'rock must leave the glass');
});

test('zoom and tilt change the bodies crossing a band without waking a whole sector', () => {
  const moving = makeWorld(42), full = makeWorld(42);
  for (let i = 0; i < 40; i++) {
    moving.camera.zoom = full.camera.zoom = 144 + i * 2;
    moving.camera.tilt = full.camera.tilt = 60 + i / 4;
    moving.entities.get(1).maxSpeed = full.entities.get(1).maxSpeed = 400 + i * 5;
    for (const body of full.entityList) requestActivityReclassify(full, body);
    const rt = ensureActivityClassified(moving);
    assert.deepEqual(snapshot(moving, rt), snapshot(full, ensureActivityClassified(full)));
    if (i > 1) assert.ok(rt.classifyVisits < moving.entityList.length / 2, 'most bodies stayed in their bands');
    mutateQuiet(moving);
    mutateQuiet(full);
  }
});

function mutateQuiet(state) {
  const player = state.entities.get(1);
  player.pos.x += player.vel.x / 60;
  player.pos.z += player.vel.z / 60;
  state.tick++;
  state.simTime += 1 / 60;
}

test('a local mission fact written in place drops the retain on the next tick', () => {
  const state = makeWorld(11);
  const wreck = state.entityList.find((e) => e.type === 'wreck');
  wreck.vel = { x: 0, z: 0 };
  for (let i = 0; i < 5; i++) { ensureActivityClassified(state); mutateQuiet(state); }
  assert.ok(!wreck.activity.pins.includes('MISSION_CRITICAL'));
  wreck.data.jobId = 'job_live';
  ensureActivityClassified(state);
  assert.ok(wreck.activity.pins.includes('MISSION_CRITICAL'), 'an in-place job claim must pin the wreck');
  assert.equal(wreck.activity.simTier, 'S0_EXACT');
});

// The every-tick recheck asks a body's `data` only for keys it carries. A key missing from that
// list would leave a settled body deaf to the fact, so write each one in place, far off the glass.
test('every body fact written in place on a settled far body still takes effect on the next tick', () => {
  const pinned = (body) => body.activity.pins.includes('MISSION_CRITICAL');
  const cases = [
    ...['missionPinned', 'missionId', 'missionTag', 'activityActorSlotId', 'transitCritical', 'predationRole',
      'freightCustodyPersistence', 'freightCustody', 'activityObjectSlotId', 'jobId']
      .map((key) => ({ name: key, write: (b) => { b.data[key] = key === 'transitCritical' ? true : 'live'; }, check: pinned })),
    { name: 'tethered', write: (b) => { b.data.tethered = true; }, check: (b) => b.activity.pins.includes('TETHER_OR_ATTACHMENT_COMPONENT') },
    { name: 'escort', write: (b) => { b.data.escort = true; }, check: (b) => b.activity.pins.includes('ESCORT_OR_FOLLOW_RELATION') },
    { name: 'itinerary', write: (b) => { b.data.itinerary = { kind: 'drift' }; }, check: (b) => b.activity.simTier === 'S2_ABSTRACT' },
    { name: 'foundryHallPiece', write: (b) => { b.data.foundryHallPiece = true; }, check: (b) => b.activity.simTier === 'S1_NEAR' },
    { name: 'nextEventAtT', write: (b) => { b.data.nextEventAtT = 0; }, check: (b, rt) => rt.wakeCandidates.includes(b) },
    { name: 'ai', write: (b) => { b.data.ai = { nextEventAtT: 0 }; }, check: (b, rt) => rt.wakeCandidates.includes(b) },
    { name: 'worldRecordId', write: (b, s) => { s.world.records.byId.rec = { nextEventAtT: 0 }; b.data.worldRecordId = 'rec'; },
      check: (b, rt) => rt.wakeCandidates.includes(b) },
    ...[
      ['namedAceId', (b) => { b.data.namedAceId = 'ace'; }],
      ['aceMemory', (b) => { b.data.aceMemory = { aceId: 'ace' }; }],
      ['homeSectorId', (b) => { Object.assign(b.data, { homeSectorId: 'sector_test', persistenceOwner: 'palletJack' }); }],
      ['factionPresence', (b) => { b.data.factionPresence = { source: 'depth-program-k1' }; b.ai = { passive: false, combatant: true }; }],
    ].map(([name, write]) => ({ name, craft: true, write, check: pinned })),
  ];
  for (const { name, craft, write, check } of cases) {
    const state = makeWorld(11);
    const body = { id: 901, type: craft ? 'ship' : 'wreck', alive: true, pos: { x: 6000, z: 0 }, vel: { x: 0, z: 0 },
      radius: 8, data: {}, flags: {} };
    state.entityList.push(body);
    state.entities.set(body.id, body);
    let rt;
    for (let i = 0; i < 5; i++) { rt = ensureActivityClassified(state); mutateQuiet(state); }
    rt = ensureActivityClassified(state);
    assert.ok(!check(body, rt), `${name}: already true before the write`);
    mutateQuiet(state);
    write(body, state);
    rt = ensureActivityClassified(state);
    assert.ok(check(body, rt), `${name}: the in-place write was missed`);
  }
});
