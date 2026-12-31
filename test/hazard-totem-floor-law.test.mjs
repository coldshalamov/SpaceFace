// HAZARD-TOTEM-FLOOR-PROOF — the Arc Coil still tows right on the Foundry floor.
//
// The gate for switching totems on under the floor law (advisor call 1): a coil you tow across the
// Foundry floor still drags the way it did, a coil you let go of skids and rests like the heavy
// steel drum it is, and the same tow replays identically. Real Rapier, the real Line, the floor
// law's own numbers (src/data/arenaFloorLaw.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { FOUNDRY_FLOOR_LAW, FLOOR_LAW_LOOSE_TYPES } from '../src/data/arenaFloorLaw.js';
import { ARC_COIL, INDUCTION_CRUCIBLE, HAZARD_TOTEM_TAG } from '../src/data/hazardTotems.js';
import { HAZARD_DISCHARGE_EVENT, hazardTotemSpawnSpec } from '../src/systems/hazardTotems.js';
import { bootFoundrySwarm, steer, DT } from './helpers/foundryHallRuntime.mjs';
import { resolveArenaFloorLaw } from '../src/systems/foundryHallRuntime.js';
import { arenaFloorShadowY } from '../src/render/contactShadowReceivers.js';

test('floor law is always on in bounded arenas, and open space has none', async () => {
  let world;
  try {
    world = await bootFoundrySwarm({ startWave: 6 });
    assert.ok(resolveArenaFloorLaw(world.state), 'the live Foundry has its floor law');
    assert.equal(arenaFloorShadowY(world.state), FOUNDRY_FLOOR_LAW.floorTopY);
    const coil = findCoil(world.state);
    assert.ok(coil && coil.pos.y < 0, 'the live coil rests below the hover plane');
    const space = { ...world.state, run: { ...world.state.run, arenaId: 'lagrange_crucible' } };
    assert.equal(resolveArenaFloorLaw(space), null);
    assert.equal(arenaFloorShadowY(space), null);
  } finally {
    world?.runtime.dispose();
  }
});

// ---- A: rest — the body on the SG-02 owner with the floor law, no rope -----------------------

const LAW = Object.freeze({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 9000, halfZ: 9000 });

function totemEntity(id, kindId, x, z) {
  const spec = hazardTotemSpawnSpec(kindId, `test_${kindId}`, { x, z });
  return { ...spec, id, alive: true, rot: 0, angVel: 0, vel: { x: 0, z: 0 } };
}

function runOwner(owner, entities, seconds, each) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    owner.syncFromEntities(entities);
    owner.step(DT);
    each?.(i, (i + 1) * DT);
  }
}

for (const [kindId, kind] of [['arc', ARC_COIL], ['fire', INDUCTION_CRUCIBLE]]) {
  test(`${kind.label}: a shove skids, slows steadily and rests on the floor (steel on steel)`, async (t) => {
    assert.ok(FLOOR_LAW_LOOSE_TYPES.has('prop'), 'a totem is a prop: a loose body under the floor law');
    const mu = FOUNDRY_FLOOR_LAW.floorFriction * FOUNDRY_FLOOR_LAW.bodyFriction;
    assert.ok(Math.abs(mu - 0.3) < 1e-9, 'skid friction is 0.30');
    const decel = mu * FOUNDRY_FLOOR_LAW.gravity; // 45 WU/s^2: Coulomb friction on the floor
    const body = totemEntity(900, kindId, 0, 0);
    const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
    owner.setFloorLaw(LAW);
    try {
      runOwner(owner, [body], 4);
      const restY = body.pos.y;
      assert.ok(Number.isFinite(restY) && restY < 0, `it stands on the floor, below the hover plane (y=${restY})`);
      for (const speed of [200, 600]) {
        const x0 = body.pos.x;
        queuePhysicsImpulse(body, { x: speed * body.mass, y: 0, z: 0 });
        const speeds = [];
        let restAt = null;
        let minY = Infinity; let maxY = -Infinity;
        runOwner(owner, [body], 17, (i, tt) => {
          const v = Math.hypot(body.vel.x, body.vel.z);
          speeds.push(v);
          if (restAt == null && tt > 0.2 && v < 0.3) restAt = tt;
          minY = Math.min(minY, body.pos.y); maxY = Math.max(maxY, body.pos.y);
        });
        const skid = body.pos.x - x0;
        const expectT = speed / decel;
        t.diagnostic(`${kind.label} ${speed} WU/s: skid ${skid.toFixed(0)} WU (v^2/2a = ${(speed * speed / 2 / decel).toFixed(0)}), rests at ${restAt?.toFixed(2)} s (v/a = ${expectT.toFixed(2)}), y ${minY.toFixed(2)}..${maxY.toFixed(2)}`);
        assert.ok(skid > 0.6 * speed * speed / 2 / decel, 'it slid the heavy-steel distance, it did not stick');
        assert.ok(restAt != null, 'it came to rest');
        // Steel on steel: the measured stop time is the Coulomb one (v / mu g), within a quarter.
        assert.ok(restAt > expectT * 0.75 && restAt < expectT * 1.3, `rests at ${restAt} s, expected about ${expectT.toFixed(1)} s`);
        if (speed === 200) assert.ok(restAt < 6, `a 200 WU/s shove rests inside 6 s (${restAt})`);
        // Monotone: after the first contact frames the speed never climbs back.
        for (let i = 6; i < speeds.length; i++) assert.ok(speeds[i] <= speeds[i - 1] + 0.5, `speed rose at step ${i}: ${speeds[i - 1]} -> ${speeds[i]}`);
        assert.ok(minY > restY - 0.5, `no sinking (${minY} vs rest ${restY})`);
        assert.ok(maxY < restY + 0.5, `no hopping (${maxY} vs rest ${restY})`);
        const tail = [];
        runOwner(owner, [body], 2, () => tail.push(body.pos.y));
        assert.ok(Math.max(...tail) - Math.min(...tail) < 0.5, 'no jitter after rest');
        assert.ok(Math.abs(body.pos.y - restY) < 0.5, 'rests at the floor-contact height');
      }
    } finally { owner.dispose(); }
  });
}

// ---- B, C, D: the real runtime, the real Line ----------------------------------------------------

// A closed pentagon: each leg turns the ship 72 degrees, so the coil swings wide on every corner.
const LEGS = [0, 1, 2, 3, 4].map((k) => [Math.cos(Math.PI + k * 1.2566370614), Math.sin(Math.PI + k * 1.2566370614)]);
const LEG_TICKS = 150;

// Park the round's hostiles far off the tow route, alive: killing them ends the wave, and a wave
// ending cuts the Line. Leave every prop, field and wall in the court for both laps.
function clearHostiles(state) {
  for (const e of state.entities.values()) {
    if (e && e.alive !== false && e.team === 1 && (e.type === 'ship' || e.type === 'drone')) {
      e.pos.x = 9000 + e.id; e.pos.z = 9000; e.vel.x = 0; e.vel.z = 0;
    }
  }
}

function findCoil(state) {
  return [...state.entities.values()].find((e) => e.data && e.data[HAZARD_TOTEM_TAG] === 'arc' && e.data.hazardTotemSpot === 'arc_start');
}

function latch(world, coil, approachTicks = null, before = []) {
  const { runtime, state, player } = world;
  for (let i = 0; i < (approachTicks ?? 480); i++) {
    const dx = coil.pos.x - player.pos.x;
    const dz = coil.pos.z - player.pos.z;
    if (Math.hypot(dx, dz) > 140) steer(state, player, dx, dz);
    else { state.input.moveZ = 0; state.input.moveX = 0; }
    state.input.aimWorld = { x: coil.pos.x, z: coil.pos.z };
    // Aiming the gun doesn't select a Rope target. A blind F on this route
    // can tow the gravity core, then debris, before the coil is in reach.
    state.input.tetherPointer = { ...state.input.aimWorld, active: true, pickId: coil.id,
      pickGeneration: coil.occupantGeneration, pickDistance: Math.hypot(dx, dz) };
    const mark = state.masslineAcquisition;
    const press = approachTicks === null && i > 60 && i % 30 === 0
      && mark?.selected?.targetId === coil.id && mark.selected.status === 'ready'
      && mark.selected.occupantGeneration === coil.occupantGeneration;
    if (press || i + 1 === approachTicks) {
      assert.ok(!state.player.tether?.active);
      for (const body of [player, coil]) before.push(body.pos.x, body.pos.z, body.vel.x, body.vel.z, body.rot);
    }
    state.input.actions.tetherFire = press;
    state.input.actions.tetherPreview = press ? mark : null;
    clearHostiles(state);
    runtime.step(DT);
    if (press) assert.equal(state.player.tether?.targetId, coil.id, 'one press takes the marked body');
    state.input.actions.tetherPreview = null;
    state.input.tetherPointer = null;
    state.input.actions.tetherFire = false;
    if (state.player.tether && state.player.tether.active && state.player.tether.targetId === coil.id) return i + 1;
  }
  return false;
}

async function tow(approachTicks = null) {
  const towed = approachTicks === null;
  const world = await bootFoundrySwarm({ startWave: 6 });
  const { runtime, state, player } = world;
  try {
    const coil = findCoil(world.state);
    assert.ok(coil, 'the start coil exists');
    // Fly the same approach on the control lap. Coasting for an arbitrary
    // two seconds changes both the pilot's initial momentum and the route.
    const before = [];
    const latchTick = latch(world, coil, approachTicks, before);
    if (towed) assert.ok(latchTick, 'the Line latched the coil');
    const digest = [];
    let minY = Infinity; let maxY = -Infinity; let dist = 0;
    let above = 0, peakTicks = 0, peakAt = 0;
    let last = { x: player.pos.x, z: player.pos.z };
    let ticks = 0;
    for (const [lx, lz] of LEGS) {
      for (let i = 0; i < LEG_TICKS; i++) {
        steer(state, player, lx, lz, { boost: false });
        clearHostiles(state);
        runtime.step(DT);
        ticks++;
        dist += Math.hypot(player.pos.x - last.x, player.pos.z - last.z);
        last = { x: player.pos.x, z: player.pos.z };
        if (towed) {
          const y = coil.pos.y;
          if (y > maxY) peakAt = ticks;
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
          above = y > FOUNDRY_FLOOR_LAW.hoverY + 3 ? above + 1 : 0;
          peakTicks = Math.max(peakTicks, above);
        }
        if (ticks % 60 === 0) {
          digest.push([player.pos.x, player.pos.z, coil.pos.x, coil.pos.y || 0, coil.pos.z].map((v) => v.toFixed(3)).join(','));
        }
      }
    }
    if (towed) assert.ok(state.player.tether.active, 'still on the line after the five legs');
    return { meanSpeed: dist / (ticks * DT), digest, minY, maxY, latchTick, peakTicks, peakAt, before };
  } finally { runtime.dispose(); }
}

let towOnce = null;
test('towing the coil costs the pilot about 13 percent of mean speed on the same approach', async (t) => {
  towOnce ??= await tow();
  const free = await tow(towOnce.latchTick);
  assert.deepEqual(free.before, towOnce.before, 'same positions, velocities and headings just before F');
  const drop = (1 - towOnce.meanSpeed / free.meanSpeed) * 100;
  const result = `F at step ${towOnce.latchTick}, free ${free.meanSpeed.toFixed(1)} WU/s, towed ${towOnce.meanSpeed.toFixed(1)} WU/s, drop ${drop.toFixed(1)} %`;
  t.diagnostic(result);
  assert.ok(Math.abs(drop - 13) <= 6, `documented -13 percent, tolerance 6 points (${result})`);
});

test('a towed coil clears the floor and stays within three WU above hover', async (t) => {
  towOnce ??= await tow();
  t.diagnostic(`coil y ${towOnce.minY.toFixed(2)}..${towOnce.maxY.toFixed(2)}, peak at tick ${towOnce.peakAt}, longest excursion ${towOnce.peakTicks} ticks`);
  assert.ok(towOnce.minY > FOUNDRY_FLOOR_LAW.floorTopY, `the coil is never under the floor (${towOnce.minY})`);
  // Measured: the drum rests at about -4.8 and the bucking Rope hops it about 7 WU,
  // topping out about 2.2 WU above the ships' hover plane (y = 0); hoverY + 3 is the allowance kept here.
  assert.ok(towOnce.maxY < FOUNDRY_FLOOR_LAW.hoverY + 3, `a hop tops out about 2.2 WU above the hover plane, inside the 3 WU allowance (${towOnce.maxY})`);
});

for (const [wave, spot] of [[2, 'bell_apron'], [3, 'gravity_apron']]) {
  test(`a Hornet can tow ${spot} out of the opening pocket on the first leg`, async t => {
    const world = await bootFoundrySwarm({ startWave: wave });
    const { state, player, runtime } = world;
    try {
      const load = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === spot);
      assert.ok(load && latch(world, load), `the marked ${spot} is reachable`);
      const start = player.pos.x, from = load.pos.x;
      for (let i = 0; i < LEG_TICKS; i++) {
        steer(state, player, ...LEGS[0]);
        clearHostiles(state);
        runtime.step(DT);
      }
      const shipTravel = start - player.pos.x, loadTravel = from - load.pos.x;
      const result = `${spot} in ${LEG_TICKS * DT} s: pilot ${shipTravel.toFixed(1)} WU, load ${loadTravel.toFixed(1)} WU`;
      t.diagnostic(result);
      assert.ok(state.player.tether?.active, `${spot} stayed on the line`);
      assert.equal(state.player.tether?.targetId, load.id);
      assert.ok(Math.min(shipTravel, loadTravel) > player.radius + load.radius, `both bodies must make headway (${result})`);
    } finally { runtime.dispose(); }
  });
}

test('towed coil under floor law replays identically', async () => {
  towOnce ??= await tow();
  const again = await tow();
  assert.deepEqual(again.digest, towOnce.digest, 'a second tow in the same process matches every 60 ticks');
  const fresh = await tow();
  assert.deepEqual(fresh.digest, towOnce.digest, 'a second fresh world matches too');
  assert.ok(towOnce.digest.length >= 12);
});

test('a latched coil strikes every hostile in the 280 WU reach at once (cap 6), and the shoved hulls stay on the plane', async () => {
  const world = await bootFoundrySwarm({ startWave: 6 });
  const { makeEnemySpawnSpec } = await import('../src/systems/enemySpawnSpec.js');
  const { levelForWave } = await import('../src/systems/waveMaterialization.js');
  const { runtime, state, bus } = world;
  try {
  const coil = findCoil(state);
  assert.ok(latch(world, coil));
  clearHostiles(state);
  const discharges = [];
  bus.on(HAZARD_DISCHARGE_EVENT, (p) => { if (p.coilId === coil.id) discharges.push(structuredClone(p)); });
  const wasps = [[90, 0], [-120, 60], [0, 150], [160, 100], [-60, -200]].map(([dx, dz]) => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', levelForWave(1), { x: coil.pos.x + dx, z: coil.pos.z + dz });
    // The pilot's hostility rule: a hunting round cohort, the way a planned wave spawns it.
    spec.data = { ...(spec.data || {}), runCohort: 'survival', runWave: 1, ai: { ...((spec.data && spec.data.ai) || {}), huntPlayer: true } };
    return runtime.spawn(spec);
  });
  const ids = new Set(wasps.map((w) => w.id));
  let maxPlaneError = 0;
  for (let i = 0; i < 90 && !discharges.some((d) => d.charged && d.hits.some((h) => ids.has(h.id))); i++) {
    for (const w of wasps) if (w.alive !== false) maxPlaneError = Math.max(maxPlaneError, Math.abs(w.pos.y || 0));
    runtime.step(DT);
  }
  const first = discharges.find((d) => d.charged && d.hits.some((h) => ids.has(h.id)));
  assert.ok(first, 'a charged discharge struck the pack');
  const struck = new Set(first.hits.map((h) => h.id));
  for (const id of ids) assert.ok(struck.has(id), `wasp ${id} was in reach and was struck by the same discharge`);
  assert.ok(first.hits.length <= ARC_COIL.charged.strikes + ARC_COIL.charged.hops, 'bounded by the six-bolt cap plus two hops');
  assert.ok(first.strikes <= ARC_COIL.charged.strikes);
  for (let i = 0; i < 60; i++) {
    runtime.step(DT);
    for (const w of wasps) if (w.alive !== false) maxPlaneError = Math.max(maxPlaneError, Math.abs(w.pos.y || 0));
  }
  assert.ok(maxPlaneError < 0.5, `knocked hulls never leave the play plane (${maxPlaneError})`);
  assert.ok((coil.pos.y || 0) < 0, 'the coil under them is still on the floor');
  } finally { runtime.dispose(); }
});
