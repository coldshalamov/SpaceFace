// B3 (SF_PHYS_CORE=1): core flight membership survives save and load through the SG-02 snapshot.
// A body the saved world does not hold flew in the core and flies there again after the load; the
// loaded continuation matches the straight run exactly, including a core rock that later returns
// to Rapier and hits a ship, and a saved world adopts natively (no unclaimed body refusal).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics, PHYSICS_LIVE_SYNC_OPTIONS } from '../src/core/physics.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';

const DT = 1 / 60;
const clone = value => JSON.parse(JSON.stringify(value));

function ship(id, x, z, vx = 0, vz = 0) {
  return {
    id, type: 'ship', alive: true, isPlayer: id === 1, radius: 3, mass: 24,
    pos: { x, y: 0, z }, vel: { x: vx, y: 0, z: vz }, rot: 0, angVel: 0,
    data: { defId: 'ship_kestrel' }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48, dynamic: true, shape: 'ball', ccd: false, revision: 0 },
  };
}

function rock(id, x, z, vx = 0, vz = 0, angVel = 0.2) {
  return {
    id, type: 'asteroid', alive: true, radius: 6, mass: 400,
    pos: { x, y: 0, z }, vel: { x: vx, y: 0, z: vz }, rot: 0.3, angVel,
    data: {}, flags: {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 400, inertiaY: 800, dynamic: true, shape: 'ball', revision: 0 },
  };
}

function scene() {
  return [
    ship(1, 0, 0),
    ship(2, 120, -40, -2, 1),
    rock(7, 900, 0, -150, 0),       // flies in the core, then closes on the player and hits
    rock(8, -300, 200, 2, 1, 0.7),  // drifts in the core the whole run
    rock(9, 300, -300, 0, 1, -1.1), // drifts in the core the whole run
    rock(10, 130, -40, 0, 0),       // sits beside ship 2: never leaves Rapier
  ];
}

async function withFlag(value, fn) {
  const before = process.env.SF_PHYS_CORE;
  if (value == null) delete process.env.SF_PHYS_CORE; else process.env.SF_PHYS_CORE = value;
  try { return await fn(); } finally {
    if (before == null) delete process.env.SF_PHYS_CORE; else process.env.SF_PHYS_CORE = before;
  }
}

async function rig(entities = scene()) {
  const state = createGameState(73);
  state.mode = 'flight';
  state.tick = 1;
  state.entityList = entities;
  state.entities = new Map(entities.map(entity => [entity.id, entity]));
  state.playerId = 1;
  const system = Object.create(physics);
  system.init({ state, bus: createBus(), helpers: {} });
  system._sg02 = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  return { state, system, get owner() { return system._sg02; } };
}

function run(r, ticks) {
  for (let i = 0; i < ticks; i++) {
    r.system._updateSg02DynamicAuthority(DT, r.state, PHYSICS_LIVE_SYNC_OPTIONS);
    r.state.tick++;
  }
}

const coreIds = r => (r.system._coreFlight ? [...r.system._coreFlight.set.rowById.keys()].sort() : []);
const poses = r => r.state.entityList.map(e => ({
  id: e.id, x: e.pos.x, z: e.pos.z, vx: e.vel.x, vz: e.vel.z, rot: e.rot, w: e.angVel,
}));

// A body record stores the yaw angle; Rapier keeps f32 cos/sin, so a rebuilt body can differ from the
// straight run by one f32 step of angle (~1e-7 rad). Everything else must match exactly.
function assertSamePoses(a, b, message) {
  assert.equal(a.length, b.length, message);
  for (let i = 0; i < a.length; i++) {
    const { rot: ra, ...restA } = a[i]; const { rot: rb, ...restB } = b[i];
    assert.deepEqual(restA, restB, message);
    assert.ok(Math.abs(ra - rb) < 1e-5, `${message}: yaw of body ${a[i].id} within f32 angle error`);
  }
}

async function loadFrom(live, payload, paced) {
  const loaded = await rig(clone(live.state.entityList));
  loaded.state.tick = live.state.tick;
  loaded.system.deserialize(clone(payload), { deferNative: true });
  if (paced) {
    const steps = loaded.system.completeRestoreSteps({});
    let out = steps.next();
    while (!out.done) out = steps.next();
  } else {
    loaded.system.completeRestore({});
  }
  return loaded;
}

for (const paced of [false, true]) {
  test(`save and reload with core-flown bodies continues exactly (${paced ? 'paced' : 'one-step'} restore)`, async () => {
    await withFlag('1', async () => {
      const live = await rig();
      try {
        run(live, 60);
        assert.deepEqual(coreIds(live), [7, 8, 9], 'three free rocks fly in the core at the save');
        const payload = clone(live.system.serialize());
        assert.ok(payload && payload.schema === 5);
        for (const id of ['7', '8', '9']) assert.ok(!payload.bodyOrder.includes(id), `core rock ${id} is not in the saved world`);
        assert.ok(payload.bodyOrder.includes('10'), 'the rock beside a ship is');
        assert.deepEqual(payload.coreFlightAttitude.map(row => row[0]), [7, 8, 9],
          'the exact attitude of each core rock rides beside the saved world');

        const loaded = await loadFrom(live, payload, paced);
        try {
          assert.equal(loaded.state.physicsRuntime?.nativeRestore?.mode, 'body-records', 'the saved body records rebuild the world');
          assert.equal(loaded.state.physicsRuntime?.nativeRestore?.exact, true);
          assert.deepEqual(coreIds(loaded), [7, 8, 9], 'the same rocks fly in the core after the load');
          assert.deepEqual(poses(loaded), poses(live));
          let rockReturned = false;
          for (let i = 0; i < 300; i++) {
            run(live, 1); run(loaded, 1);
            assert.deepEqual(coreIds(loaded), coreIds(live), `tick ${i}: core membership matches`);
            assertSamePoses(poses(loaded), poses(live), `tick ${i}: every body matches the straight run`);
            if (!coreIds(live).includes(7)) rockReturned = true;
          }
          assert.ok(rockReturned, 'the closing rock went back to Rapier during the continuation');
          assert.ok(Math.hypot(live.state.entityList[0].vel.x, live.state.entityList[0].vel.z) > 10,
            'and it hit the player ship');
        } finally { loaded.owner.dispose(); }
      } finally { live.owner.dispose(); }
    });
  });
}

test('a save taken with the flag off loads with the flag on: free bodies in the saved world stay in Rapier until their recheck', async () => {
  const { live, payload } = await withFlag(null, async () => {
    const r = await rig();
    run(r, 40);
    return { live: r, payload: clone(r.system.serialize()) };
  });
  try {
    await withFlag('1', async () => {
      const loaded = await loadFrom(live, payload, false);
      try {
        assert.equal(loaded.state.physicsRuntime?.nativeRestore?.mode, 'body-records');
        assert.deepEqual(coreIds(loaded), [], 'every saved body is adopted by Rapier');
        run(loaded, 40);
        assert.deepEqual(coreIds(loaded), [7, 8, 9], 'the free rocks move to the core on their own recheck ticks');
      } finally { loaded.owner.dispose(); }
    });
  } finally { live.owner.dispose(); }
});

test('a save taken with the flag on loads with the flag off: core bodies are minted from their saved poses', async () => {
  const { live, payload } = await withFlag('1', async () => {
    const r = await rig();
    run(r, 60);
    return { live: r, payload: clone(r.system.serialize()) };
  });
  try {
    await withFlag(null, async () => {
      const loaded = await loadFrom(live, payload, false);
      try {
        // The saved records lack the core rocks, so those bodies are minted from their entity
        // scalars on the same rebuild; every body is then Rapier's and the run goes on.
        assert.equal(loaded.state.physicsRuntime?.nativeRestore?.mode, 'body-records');
        run(loaded, 30);
        for (const id of [7, 8, 9, 10]) assert.ok(loaded.owner.records.has(id), `rock ${id} is in Rapier`);
        assert.equal(loaded.system._coreFlight, undefined);
      } finally { loaded.owner.dispose(); }
    });
  } finally { live.owner.dispose(); }
});
