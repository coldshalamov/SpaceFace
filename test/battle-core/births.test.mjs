// A round is owed the bodies it asked for: a full table makes them late, never lost, and a table emptied under
// the round gives back what it took.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
import { ensureFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { foundryLightSeats } from '../../src/systems/swarmSafety.js';
import { FOUNDRY_ARENA_ID } from '../../src/data/swarmArenaLayout.js';
import { preloadBattleCore, BATTLE_CAPS } from '../../src/core/battle/battleCore.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { DT } from './broodNew.mjs';

await preloadBattleCore();

function rig() {
  const bus = createBus();
  const pilot = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 24, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, pilot]]), entityList: [pilot], settings: { gameplay: {} } };
  battle.init({ state, bus, helpers: {}, registry: { get: () => null } });
  const cohort = { born: 0, cancelled: 0, withdrawn: 0 };
  const ask = (x) => battle.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z: 0, cohort });
  const birth = () => battle._birth(battle._ensureTable(), pilot);
  return { bus, state, pack: battle.pack, table: () => battle._ensureTable(), cohort, ask, birth };
}
/** Leaves `free` rows in a table filled with bodies nobody asked this round for. */
function fill(table, free) {
  const rows = [];
  while (table.world.h[L.H_BLIVE] < BATTLE_CAPS.bodies - free) rows.push(table.spawn(1, L.ENEMY, 2000 + rows.length, 2000));
  return rows;
}

function foundry() {
  const r = rig(), { state } = r;
  Object.assign(state.run, { arenaId: FOUNDRY_ARENA_ID, wave: 2, seed: 73311 });
  state.settings.gameplay.lightSwarm = true;
  const hall = ensureFoundryHall(state), pilot = state.entities.get(1);
  function rock(x, z, radius) {
    const e = { id: state.entityList.length + 1, type: 'asteroid', alive: true, pos: { x, z }, radius };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  }
  return { ...r, hall, pilot, rock };
}

function checkWaspLane(seat, pilot, rocks, x, z, open = false) {
  const dx = x - pilot.pos.x, dz = z - pilot.pos.z, reach = Math.hypot(dx, dz);
  const at = seat(Math.atan2(dz, dx), reach, 'wasp_swarmer');
  assert.ok(at);
  const drift = Math.hypot(at.x - x, at.z - z);
  assert.ok(open ? drift < 1e-6 : drift > 1, `bearing at ${x},${z}`);
  assert.ok(Math.abs(Math.hypot(at.x - pilot.pos.x, at.z - pilot.pos.z) - reach) < 1e-6);
  // A Wasp flies 90 WU at cruise over the arrival lookahead.
  for (let i = 0; i <= 90; i++) {
    const px = at.x + (pilot.pos.x - at.x) * i / reach, pz = at.z + (pilot.pos.z - at.z) * i / reach;
    for (const r of rocks) assert.ok(Math.hypot(px - r.pos.x, pz - r.pos.z) >= 12 + r.radius);
  }
}

test('Foundry light births keep their range but can fly out of the four-rock pocket', () => {
  const { state, pilot, rock, hall } = foundry();
  Object.assign(pilot.pos, { x: -57, z: 301 });
  const rocks = [rock(-308, 346, 34), rock(-308, 422, 34), rock(-384, 346, 13), rock(-384, 422, 13)];
  const seat = foundryLightSeats(state, hall);
  // Seed 73311, round two. Row 6:1 was born inside the second rock.
  // A spawn at the centre fits but the 8 WU gap ahead cannot pass a 24 WU Wasp.
  checkWaspLane(seat, pilot, rocks, -315, 399);
  checkWaspLane(seat, pilot, rocks, -346, 384);
  checkWaspLane(seat, pilot, rocks, 205, 301, true);
});

test('a Big swarm arc keeps the open gate mouth and avoids narrow approaches between the rock rows', () => {
  const { state, pilot, rock, hall } = foundry();
  const seat = foundryLightSeats(state, hall);
  checkWaspLane(seat, pilot, [], -288, 17, true);
  checkWaspLane(seat, pilot, [], -283, 78);
  Object.assign(pilot.pos, { x: -147, z: 248 });
  const rocks = [];
  for (const x of [-308, -384, -460]) for (const z of [270, 346, 422]) {
    rocks.push(rock(x, z, x === -384 ? 13 : 34));
  }
  // Seed 73311: three legal births with 2–7 WU to spare, each blocked
  // a little further in.
  const fresh = foundryLightSeats(state, hall);
  for (const [x, z] of [[-413, 320], [-404, 404], [-399, 396]]) {
    checkWaspLane(fresh, pilot, rocks, x, z);
  }
});

test('a moving load can cross the arrival, and the same lane opens when it is leaving', () => {
  const { state, pilot, rock, hall } = foundry();
  const load = rock(175, 45, 13);
  load.vel = { x: 0, z: -120 };
  checkWaspLane(foundryLightSeats(state, hall), pilot, [], 220, 0);
  load.vel.z = 120;
  checkWaspLane(foundryLightSeats(state, hall), pilot, [], 220, 0, true);
});

test('a blocked Big swarm arc is still owed and can enter the real table after cover moves', () => {
  const { state, bus, pack, rock, birth } = foundry();
  const cover = rock(0, 0, 500);
  survivalWave.init({ state, bus, helpers: { pack } });
  try {
    bus.emit('run:wavePlanned', { wave: 2, plan: { ok: true, completionRules: {},
      schedule: [{ atTick: 0, enemyId: 'wasp_swarmer', count: 16, gateGroup: 0, role: 'mass' }],
      swarm: { killTarget: 16, concurrent: 10, spawnDistance: 250, roster: [{ enemyId: 'wasp_swarmer', role: 'mass', weight: 1 }] } } });
    const light = survivalWave._light, total = light.total;
    survivalWave._cursor = 0;
    survivalWave._dispatchLight(state.run);
    assert.equal(light.sent, 0);
    assert.equal(light.refused, 0);
    assert.equal(pack.count(), 0);
    assert.equal(survivalWave._lightOwed(), true);
    cover.pos.x = 1200;
    for (let i = 0; i < Math.ceil(total / light.shape.size); i++) {
      survivalWave._cursor = light.nextAt;
      survivalWave._dispatchLight(state.run);
      birth();
    }
    assert.equal(light.total, total);
    assert.equal(light.sent, total);
    assert.equal(light.cohort.born, total);
    assert.equal(pack.living(), total);
  } finally { survivalWave.destroy(); }
});

test('a full table keeps the rest waiting, in the order and at the places they were asked for', () => {
  const r = rig(), rows = fill(r.table(), 2);
  for (let i = 0; i < 5; i++) assert.equal(r.ask(500 + i), true);
  r.birth();
  assert.equal(r.cohort.born, 2);
  assert.equal(r.pack.count() - r.pack.living(), 3, 'three wait, and still count as owed');
  r.birth();
  assert.equal(r.cohort.born, 2, 'no row, no birth');
  assert.equal(r.table().world.h[L.H_REFUSED], 0, 'nothing was refused');
  for (const slot of rows.slice(0, 2)) r.table().free(slot);
  r.birth();
  assert.equal(r.cohort.born, 4);
  assert.deepEqual(rows.slice(0, 2).map((s) => Math.round(r.table().x(s))).sort(), [502, 503]);
  assert.equal(r.pack.count() - r.pack.living(), 1);
});

test('a Brood ticket behind a full table is still waiting, not gone', () => {
  const r = rig(), rows = fill(r.table(), 0);
  const kindId = battle.kinds().meta[battle.kinds().broodFirst].id;
  const ticket = battle.brood.spawn(kindId, 400, 0);
  assert.ok(ticket, kindId);
  r.birth();
  assert.equal(ticket.gone, false);
  assert.equal(battle.brood.phase(ticket), L.IDLE);
  r.table().free(rows[0]);
  r.birth();
  assert.equal(ticket.slot, rows[0]);
});

test('a body no table can ever hold is refused at the door', () => {
  const r = rig();
  assert.equal(r.pack.spawn({ enemyId: 'no_such', x: 0, z: 0, cohort: r.cohort }), false);
  assert.equal(r.pack.spawn({ enemyId: 'wasp_swarmer', x: NaN, z: 0, cohort: r.cohort }), false);
  assert.deepEqual(r.cohort, { born: 0, cancelled: 0, withdrawn: 0 });
});

test('an emptied table gives back the waiting and the living; the dead stay dead', () => {
  const r = rig();
  for (let i = 0; i < 6; i++) r.ask(500 + i * 40);
  battle.update(DT, r.state);
  assert.equal(r.cohort.born, 6);
  const [first] = r.pack.targetsNear({ x: 500, z: 0 }, 15);
  assert.equal(r.pack.strikeTarget(first.id, { damage: 999, ownerId: 1 }), true);
  battle.update(DT, r.state);
  r.ask(900); r.ask(940);
  r.bus.emit('sector:enter', {});
  assert.deepEqual(r.cohort, { born: 6, cancelled: 2, withdrawn: 5 });
  assert.equal(r.pack.count(), 0);
  r.bus.emit('sector:enter', {});
  assert.deepEqual(r.cohort, { born: 6, cancelled: 2, withdrawn: 5 }, 'told once');
});

test('the round asks again for what came back, stops waiting for what can never be born, and ends', () => {
  const alive = [];
  let refuse = 0;
  const pack = { spawn: (s) => (refuse-- > 0 ? false : (alive.push(s), true)), count: () => alive.length, living: () => alive.length };
  const bus = createBus();
  const state = { mode: 'flight', playerId: 1, simTime: 0, tick: 0, settings: { gameplay: { lightSwarm: true } },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, alive: true }]]),
    run: Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 2 }) };
  survivalWave.init({ state, bus, helpers: { pack } });
  bus.emit('run:wavePlanned', { wave: 2, plan: { ok: true, completionRules: {},
    schedule: [{ atTick: 0, enemyId: 'wasp_swarmer', count: 10, gateGroup: 0, role: 'mass' }],
    swarm: { killTarget: 20, concurrent: 10, spawnDistance: 700, roster: [{ enemyId: 'wasp_swarmer', role: 'mass', weight: 1, fromWave: 1 }] } } });
  const light = survivalWave._light, total = light.total;
  let tick = 0;
  const go = (n) => { for (let i = 0; i < n; i++) { survivalWave._cursor = tick++; survivalWave._dispatchLight(state.run); survivalWave._countLight(); } };
  refuse = 3;
  go(600);
  assert.equal(light.refused, 3);
  assert.equal(light.total, total - 3);
  assert.equal(alive.length, total - 3);
  // The table is emptied: four waiting, the rest alive.
  light.cohort.born = total - 7;
  light.cohort.cancelled = 4;
  light.cohort.withdrawn = total - 7;
  alive.length = 0;
  assert.equal(survivalWave._lightOwed(), false, 'before it looks');
  go(600);
  assert.equal(alive.length, total - 3, 'every one asked for again');
  assert.equal(light.sent, light.total);
  assert.equal(light.peak, total - 3);
  alive.length = 0;
  go(60);
  assert.equal(survivalWave._lightOwed(), false);
  survivalWave.destroy();
});
