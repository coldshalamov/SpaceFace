// B3 (SF_PHYS_CORE=1): free bodies fly in the crowd core; Rapier only holds bodies that can touch
// something. These pin the roster rule end to end through the real SG-02 owner:
//  - a free rock flying at a ship is back in Rapier before it can touch and the hit still lands;
//  - a tethered or line-bound rock never flies in the core, and a line request hands one back;
//  - a membrane impulse sends a core body back to Rapier with the impulse applied there;
//  - prepare passes hold membership; the flag off leaves the roster untouched;
//  - the JS near twin answers exactly as the wasm near grid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics, PHYSICS_LIVE_SYNC_OPTIONS } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import {
  createNearTable,
  loadFreeFlightCore,
  nearPair,
} from '../src/core/crowdCore/coreFreeFlight.js';

const DT = 1 / 60;

function ship(id, x, z, vx = 0, vz = 0) {
  return {
    id, type: 'ship', alive: true, isPlayer: id === 1, radius: 3, mass: 24,
    pos: { x, y: 0, z }, vel: { x: vx, y: 0, z: vz }, rot: 0, angVel: 0,
    data: { defId: 'ship_kestrel' }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48, dynamic: true, shape: 'ball', ccd: false, revision: 0 },
  };
}

function rock(id, x, z, vx = 0, vz = 0, data = {}) {
  return {
    id, type: 'asteroid', alive: true, radius: 6, mass: 400,
    pos: { x, y: 0, z }, vel: { x: vx, y: 0, z: vz }, rot: 0.3, angVel: 0.2,
    data, flags: {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 400, inertiaY: 800, dynamic: true, shape: 'ball', revision: 0 },
  };
}

async function withFlag(value, fn) {
  const before = process.env.SF_PHYS_CORE;
  if (value == null) delete process.env.SF_PHYS_CORE; else process.env.SF_PHYS_CORE = value;
  try { return await fn(); } finally {
    if (before == null) delete process.env.SF_PHYS_CORE; else process.env.SF_PHYS_CORE = before;
  }
}

async function rig(entities) {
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

function tick(r) {
  r.system._updateSg02DynamicAuthority(DT, r.state, PHYSICS_LIVE_SYNC_OPTIONS);
  r.state.tick++;
}

const inCore = (r, id) => !!r.system._coreFlight && r.system._coreFlight.set.has(id);
const inRapier = (r, id) => r.owner.records.has(id);

test('a free rock closing on a ship at 300 WU/s is back in Rapier before it can touch, and the hit lands', async () => {
  const flown = await withFlag('1', async () => {
    const ents = [ship(1, 0, 0), rock(7, 600, 0, -300, 0)];
    const r = await rig(ents);
    let sawCore = false;
    let returnedAt = null;
    const path = [];
    for (let i = 0; i < 140; i++) {
      tick(r);
      const rk = ents[1];
      path.push([rk.pos.x, rk.pos.z, ents[0].vel.x]);
      // Exactly one owner at a time.
      assert.notEqual(inCore(r, 7), inRapier(r, 7), `tick ${i}: the rock has exactly one owner`);
      if (inCore(r, 7)) {
        sawCore = true;
        // While the core flies it nothing can be within contact reach of it.
        assert.ok(rk.pos.x - ents[0].pos.x > 6 + 3 + 5, `tick ${i}: a core rock is never within one step of the hull`);
      } else if (sawCore && returnedAt === null) returnedAt = rk.pos.x - ents[0].pos.x;
    }
    assert.ok(sawCore, 'the rock flew in the core while open space lay ahead of it');
    assert.ok(returnedAt !== null && returnedAt > 6 + 3 + 5 * 3,
      `the rock was handed back to Rapier with ticks to spare (gap ${returnedAt})`);
    assert.ok(ents[0].vel.x < -100, `the ship took the hit (vel ${ents[0].vel.x})`);
    return path;
  });
  const straight = await withFlag(null, async () => {
    const ents = [ship(1, 0, 0), rock(7, 600, 0, -300, 0)];
    const r = await rig(ents);
    assert.equal(r.system._coreFlight, undefined, 'flag off never builds core flight state');
    const path = [];
    for (let i = 0; i < 140; i++) {
      tick(r);
      path.push([ents[1].pos.x, ents[1].pos.z, ents[0].vel.x]);
    }
    return path;
  });
  // The core flies Rapier's own free motion from Rapier's own attitude, and the returning body
  // resumes it exactly, so the rock's path and the ship's hit are bit-identical to the straight run.
  for (let i = 0; i < flown.length; i++) {
    for (let k = 0; k < 3; k++) {
      assert.equal(flown[i][k], straight[i][k], `tick ${i} component ${k}: core vs Rapier`);
    }
  }
});

test('a tethered rock and a line-bound rock never fly in the core; a line request hands a core rock back', async () => {
  await withFlag('1', async () => {
    const ents = [
      ship(1, 0, 0),
      rock(7, 300, 200, 1, 0, { tethered: true }),
      rock(8, -300, 200, 1, 0),
      rock(9, 300, -300, 0, 1),
    ];
    const r = await rig(ents);
    for (let i = 0; i < 40; i++) tick(r);
    assert.equal(inCore(r, 7), false, 'a tethered rock stays in Rapier');
    assert.equal(inRapier(r, 7), true);
    assert.equal(inCore(r, 8), true, 'a free rock in open space flies in the core');
    assert.equal(inCore(r, 9), true, 'a second free rock flies in the core');
    // A towline request: the port hands rock 8 back to Rapier first, then the line forms.
    const port = r.system._sg02CombatPhysics;
    const made = port.createAttachment({
      attachmentId: 'b3-line', defId: 'towline', ownerId: 1, targetId: 8,
      sourceWorld: { x: 0, y: 0, z: 0 }, targetWorld: { x: ents[2].pos.x, y: 0, z: ents[2].pos.z },
    });
    assert.ok(made && made.targetId === 8, 'the line forms on a body the core just handed back');
    assert.equal(inCore(r, 8), false);
    assert.equal(inRapier(r, 8), true);
    for (let i = 0; i < 80; i++) {
      tick(r);
      assert.equal(inCore(r, 8), false, `tick ${i}: a line-bound rock never flies in the core`);
      assert.equal(inCore(r, 7), false, `tick ${i}: a tethered rock never flies in the core`);
    }
    // Rock 9 still flies free and keeps its straight-line motion.
    assert.equal(inCore(r, 9), true);
  });
});

test('a moving membrane impulse sends a core body back to Rapier with the impulse applied there', async () => {
  await withFlag('1', async () => {
    const ents = [ship(1, 0, 0), rock(8, -300, 200, 2, 1)];
    const r = await rig(ents);
    for (let i = 0; i < 40; i++) tick(r);
    assert.equal(inCore(r, 8), true);
    const vx0 = ents[1].vel.x;
    queuePhysicsImpulse(ents[1], { x: 400 * 10, y: 0, z: 0 });
    tick(r);
    assert.equal(inCore(r, 8), false, 'the throw goes to Rapier, which stamps it');
    assert.equal(inRapier(r, 8), true);
    assert.ok(Math.abs(ents[1].vel.x - (vx0 + 10)) < 1e-3, `the impulse landed (vel ${ents[1].vel.x})`);
    // Yaw kicks alone fly in the core.
    for (let i = 0; i < 700; i++) tick(r);
    assert.equal(inCore(r, 8), true, 'once the throw hold passes the rock flies in the core again');
  });
});

test('a direct port impulse on a core body moves it in the core exactly as the owner would', async () => {
  const run = flag => withFlag(flag, async () => {
    const ents = [ship(1, 0, 0), rock(8, -300, 200, 2, 1)];
    const r = await rig(ents);
    for (let i = 0; i < 40; i++) tick(r);
    const coreBefore = inCore(r, 8);
    r.system._sg02CombatPhysics.applyImpulse({
      entityId: 8, impulse: { x: 1200, y: 0, z: -800 }, point: { x: ents[1].pos.x + 2, y: 0, z: ents[1].pos.z + 1 },
    });
    for (let i = 0; i < 20; i++) tick(r);
    return { coreBefore, x: ents[1].pos.x, z: ents[1].pos.z, rot: ents[1].rot, w: ents[1].angVel };
  });
  const flown = await run('1');
  const straight = await run(null);
  assert.equal(flown.coreBefore, true);
  assert.equal(straight.coreBefore, false);
  for (const k of ['x', 'z', 'rot', 'w']) {
    assert.ok(Math.abs(flown[k] - straight[k]) < 1e-3, `${k}: core ${flown[k]} vs Rapier ${straight[k]}`);
  }
});

test('prepare passes hold membership; only live passes take or return bodies', async () => {
  await withFlag('1', async () => {
    const ents = [ship(1, 0, 0), rock(8, -300, 200, 2, 1)];
    const r = await rig(ents);
    for (let i = 0; i < 40; i++) tick(r);
    assert.equal(inCore(r, 8), true);
    for (let i = 0; i < 5; i++) r.system._updateSg02DynamicAuthority(0, r.state, { requireDynamicMints: false });
    assert.equal(inCore(r, 8), true, 'a prepare pass leaves the core body in the core');
    assert.equal(inRapier(r, 8), false, 'and never mints it into Rapier');
  });
});

test('flag off: the owner holds every body and no core flight state exists', async () => {
  await withFlag(null, async () => {
    const ents = [ship(1, 0, 0), rock(8, -300, 200, 2, 1), rock(9, 300, -300, 0, 1)];
    const r = await rig(ents);
    for (let i = 0; i < 70; i++) tick(r);
    assert.equal(r.system._coreFlight, undefined);
    assert.equal(inRapier(r, 8), true);
    assert.equal(inRapier(r, 9), true);
    assert.deepEqual(r.system.coreFlightCensus(), { bodies: 0, taken: 0, returned: 0 });
    assert.equal(Object.keys(r.system._diag).some(k => k.startsWith('coreFree')), false, 'nothing rides the diagnostics');
  });
});

test('the JS near twin answers every query exactly as the wasm near grid', async () => {
  const core = await loadFreeFlightCore(64, null, 512);
  const js = createNearTable(512);
  let seed = 12345;
  const rand = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  for (let round = 0; round < 30; round++) {
    const n = 20 + Math.floor(rand() * 300);
    const nq = Math.min(n, 1 + Math.floor(rand() * 60));
    for (let i = 0; i < n; i++) {
      const big = rand() < 0.05;
      const row = {
        cx: (rand() - 0.5) * 4000, cz: (rand() - 0.5) * 4000,
        hx: big ? rand() * 600 : (rand() < 0.2 ? rand() * 40 : 0),
        hz: big ? rand() * 600 : (rand() < 0.2 ? rand() * 40 : 0),
        rr: rand() * 30, vx: (rand() - 0.5) * 600, vz: (rand() - 0.5) * 600,
      };
      for (const t of [core.near, js]) for (const k in row) t.cols[k][i] = row[k];
    }
    for (let q = 0; q < nq; q++) {
      const solid = Math.floor(rand() * n);
      const k = rand() < 0.5 ? 1 : 2;
      for (const t of [core.near, js]) { t.cols.qSolid[q] = solid; t.cols.qK[q] = k; }
    }
    core.near.run(n, nq, 3.5, 8 / 60);
    js.run(n, nq, 3.5, 8 / 60);
    for (let q = 0; q < nq; q++) {
      assert.equal(core.near.cols.qOut[q], js.cols.qOut[q], `round ${round} query ${q}`);
    }
  }
  // The pair predicate is the spec range r_a + r_b + 3.5 + |dv| * 8 ticks.
  assert.equal(nearPair(0, 0, 6, 0, 0, 1, 30, 0, 0, 0, 6, 0, 0, 3.5, 8 / 60), false);
  assert.equal(nearPair(0, 0, 6, 0, 0, 1, 15.5, 0, 0, 0, 6, 0, 0, 3.5, 8 / 60), true);
  assert.equal(nearPair(0, 0, 6, 300, 0, 1, 55, 0, 0, 0, 6, 0, 0, 3.5, 8 / 60), true);
  assert.equal(nearPair(0, 0, 6, 300, 0, 1, 56, 0, 0, 0, 6, 0, 0, 3.5, 8 / 60), false);
});
