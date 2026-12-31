// A round is owed the bodies it asked for: a full table makes them late, never lost, and a table emptied under
// the round gives back what it took.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { survivalWave } from '../../src/systems/survivalWave.js';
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
