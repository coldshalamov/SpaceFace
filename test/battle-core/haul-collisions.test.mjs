// The haul has one owner and a moving disc for each seated wreck. Exercise the real
// haul manifest, outside writer, Blood collision pass and kill receipts without a boot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { HAUL, haulBreaks, haulSeat } from '../../src/data/haul.js';
import { haulStrengthNow, readHaul } from '../../src/combat/haulState.js';
import { LIGHT_KIND_IDS } from '../../src/data/lightKinds.js';
import { swarmBroodFamily } from '../../src/data/swarmBrood.js';
import { battle } from '../../src/systems/battle.js';
import { haul } from '../../src/systems/haul.js';

await preloadBattleCore();

function seatWreck(state, core, wreck) {
  const seat = haulSeat({ angle: Math.PI / 2, coreRadius: core.radius, radius: wreck.radius, seats: [] });
  const carry = Object.create(haul);
  carry._proxies = 0;
  state.haul = { ships: [], waiting: [] };
  carry._begin(state, core);
  state.haul.ships.push({ id: wreck.id, x: seat.x, z: seat.z, radius: wreck.radius, mass: wreck.mass, body: { mass: wreck.mass } });
  carry._rebuildCore(state, state.haul, core);
  return seat;
}

function room(t, { type = 'asteroid', released = false, rot = 0, spin = 0, speed = 140 } = {}) {
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, mass: 400, radius: 6, vel: { x: 0, z: 0 }, data: {} };
  const remains = type === 'payload' ? swarmBroodFamily('leecher').remains : null;
  const { radius, mass } = remains || { radius: 9, mass: 30 };
  const core = { id: 2, type, team: 1, alive: true, collides: true,
    pos: { x: 100, z: 0 }, rot, angVel: spin, radius, mass, vel: { x: speed, z: 0 },
    physicsBody: { radius, dynamic: true, mass, revision: 1 }, data: remains ? { broodRemain: remains } : {} };
  const wreck = { id: 3, type: 'wreck', alive: true, _haul: 'aboard', collides: false, physicsBody: false,
    radius: 12, mass: 24, pos: { x: 70, z: 70 }, data: {} };
  const state = { mode: 'flight', tick: 30, simTime: 0.5, run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 },
    playerId: 1, player: { tether: { active: true, targetId: core.id } }, entityList: [pilot, core, wreck] };
  state.entities = new Map(state.entityList.map(e => [e.id, e]));
  const paid = [], hit = [], mines = [];
  battle.init({ state, bus: { emit(name, e) {
    if (name === 'light:killed') paid.push(...e.rows);
    if (name.startsWith('mines:')) mines.push({ name, ...e });
  } },
    helpers: { routeCombatDamage(e) { hit.push(e.targetId); } } });
  t.after(() => battle.destroy());
  const seat = seatWreck(state, core, wreck);
  if (released) {
    state.player.tether.active = false;
    state.haulFlying = state.haul;
    state.haul = { ships: [], waiting: [] };
    haul._throw(state, core, speed);
  }
  const table = battle._ensureTable();
  table.follow(0, 0);
  table.begin();
  battle._writeSettings(table, 1 / 60, state, pilot, pilot);
  const write = (rows = table) => battle._writeOutside(rows, state, pilot, pilot);
  write();
  function cross(x, z, vx, vz) {
    const slot = table.spawn(battle.kinds().indexOf('wasp_swarmer', true), L.ENEMY, x, z, vx, vz, -1, 0);
    table.run();
    battle._drain(table);
    return table.dead(slot);
  }
  return { table, core, seat, wreck, state, write, paid, hit, cross, mines };
}

// Touch only the requested disc. End the step at contact so AI never gets to steer
// the test ship out of the way or change its closing speed before the native pass.
function meet(h, id, { seat = false, along = -60, ward = false, shield = false, friendly = false } = {}) {
  const { table, core, state } = h;
  const { call, body, mark, out } = table.world;
  table.begin();
  h.write();
  const at = seat ? 2 : 1;
  const slot = table.spawn(battle.kinds().indexOf(id, state.run.ruleset === 'swarm'), L.ENEMY, 0, 0, along, 0);
  const offset = (out.O_R[at] + body.RAD[slot] - 1) * Math.SQRT1_2;
  body.X[slot] = out.O_X[at] + offset;
  body.Z[slot] = out.O_Z[at] + (seat ? offset : -offset);
  if (ward) mark.WARD[slot] = 1 << L.C_CRASH;
  if (shield) mark.FLAGS[slot] |= L.FLAG_SHIELDED;
  if (friendly) mark.TEAM[slot] = 0;
  const closing = (out.O_VX[at] - along + (seat ? out.O_VZ[at] : -out.O_VZ[at])) * Math.SQRT1_2;
  const targetMass = battle.kinds().rows[mark.KIND[slot]].MASS;
  const speed = Math.hypot(core.vel.x, core.vel.z);
  call.grid();
  call.collide();
  return { slot, dead: table.dead(slot), closing, targetMass, coreSpeed: speed };
}

for (const released of [false, true]) for (const seat of [false, true]) {
  test(`a ${released ? 'flying' : 'held'} haul's ${seat ? 'seat' : 'core'} breaks light ships by weight, Freight Train lifts the limit`, t => {
    const h = room(t, { speed: 100, released });
    const { state, core, table } = h;
    // A 30-tonne core towing a former 28-tonne hull carries 44 held and 58 flying.
    (released ? state.haulFlying : state.haul).ships[0].mass = 28;
    for (const train of [false, true]) {
      state.run.pilot = { nodes: train ? ['evolution_freight_train'] : [] };
      const strength = haulStrengthNow(state, readHaul(state, core));
      assert.equal(strength, train ? Infinity : released ? 58 : 44);
      for (const id of LIGHT_KIND_IDS) {
        const hit = meet(h, id, { seat });
        assert.equal(hit.dead, haulBreaks({ ...hit, strength }), `${id}: ${hit.targetMass} against ${strength}`);
        table.free(hit.slot);
      }
    }
  });
}

test('breaking a light Lancer on stone names the rock on this life alone', t => {
  const h = room(t, { speed: 190, released: true });
  const hit = meet(h, 'lancer_sniper');
  assert.ok(hit.dead);
  h.table.world.call.reap();
  battle._drain(h.table);
  assert.deepEqual(h.paid.map(row => [row.kind, row.credited, row.hitRock]), [['lancer_sniper', true, true]]);
  h.table.begin();
  const next = h.table.spawn(battle.kinds().indexOf('lancer_sniper', true), L.ENEMY, 0, 0);
  assert.equal(next, hit.slot);
  h.table.hit(next, 1000, L.C_SHOT, true);
  h.table.world.call.reap();
  battle._drain(h.table);
  assert.equal(h.paid.length, 2);
  assert.equal(h.paid[1].hitRock, undefined);
});

for (const released of [false, true]) {
  test(`a ${released ? 'thrown' : 'held'} load sweeps an armed light mine without recoil or a ship kill`, t => {
    const h = room(t, { speed: 80, released });
    const { table, state, mines } = h;
    const { call, body, mark, out } = table.world;
    const mineKind = battle.kinds().meta.findIndex(row => row?.id === 'mine');
    const touch = ({ seat = false, cool = 0, speed = 80, team = 1, height = 0 } = {}) => {
      table.begin();
      h.write();
      const at = seat ? 2 : 1;
      const i = table.spawn(mineKind, L.MINE, out.O_X[at] + out.O_R[at] + 4, out.O_Z[at]);
      body.COOL[i] = cool;
      mark.TEAM[i] = team;
      out.O_Y[at] = height;
      out.O_VX[at] = speed;
      call.grid();
      call.collide();
      const dead = table.dead(i);
      call.reap();
      battle._drain(table);
      if (!dead) table.free(i);
      return dead;
    };
    assert.ok(!touch({ cool: 0.1 }), 'still arming');
    assert.ok(!touch({ speed: 24 }), 'below the strike floor');
    assert.ok(!touch({ team: 0 }), 'friendly mine');
    assert.ok(!touch({ height: 50 }), 'different flight height');
    assert.deepEqual(mines, []);
    for (const seat of [true, false]) assert.ok(touch({ seat, speed: 25 }));
    assert.deepEqual(mines.map(r => r.name), Array(2).fill(['mines:struck', 'mines:triggered', 'mines:detonated']).flat());
    assert.deepEqual(mines.filter(r => r.name === 'mines:struck').map(r => r.custody), Array(2).fill(released ? 'throw' : 'line'));
    assert.notEqual(mines[0].mineId, mines[3].mineId);
    assert.deepEqual(mines.filter(r => r.name === 'mines:detonated').map(r => r.damage), [0, 0]);
    assert.deepEqual(h.paid, []);
    assert.deepEqual(h.hit, []);
    assert.equal((released ? state.haulFlying : state.haul).ships.length, 1);
    assert.equal(h.core.vel.x, 80);
  });
}

test('Freight Train needs speed on the core and into the hull, respects protection and pays once', t => {
  const h = room(t, { speed: 100 });
  const { core, state, table } = h;
  state.run.pilot = { nodes: ['evolution_freight_train'] };
  const survives = (name, options = {}) => {
    const hit = meet(h, 'reaver_pirate', options);
    assert.equal(hit.dead, false, name);
    table.free(hit.slot);
  };
  core.vel.x = HAUL.breakSpeed - 1;
  survives('a fast enemy cannot break itself against a slow core');
  core.vel.x = 100;
  survives('a glancing pass', { along: 60 });
  survives('a departing ship', { along: 110 });
  survives('a crash ward', { ward: true });
  survives('a linker shield', { shield: true });
  survives('a friendly hull', { friendly: true });
  core.data.burnsThrough = 60;
  survives('a furnace load stops at its own weight limit');
  delete core.data.burnsThrough;
  const hit = meet(h, 'reaver_pirate', { seat: true });
  assert.ok(hit.dead, 'a clean swing breaks the same full-hull Reaver');
  table.world.call.reap();
  battle._drain(table);
  assert.deepEqual(h.paid.map(row => [row.credited, row.how]), [[true, 'thrown']]);
});

test('an Adventure pilot needs an actual haul, and a bare Rope counts before any wrecks stick', t => {
  const h = room(t, { speed: 100 });
  const { core, state, table } = h;
  const pilot = state.entities.get(state.playerId);
  state.run = { kind: 'adventure' };
  state.player.pilot = { nodes: ['evolution_freight_train'] };
  battle._writeSettings(table, 1 / 60, state, pilot, pilot);
  state.haul = { ships: [], waiting: [] };
  core.physicsBody = { dynamic: true, radius: 9, mass: 30 };
  core.mass = 30;
  delete core._haul;
  const held = meet(h, 'reaver_pirate');
  assert.equal(held.dead, true);
  table.free(held.slot);
  state.player.tether.active = false;
  haul._throw(state, core, 100); // a credited collision, without a flying haul or a plough in flight
  const loose = meet(h, 'reaver_pirate');
  assert.equal(table.world.out.O_CREDIT[1], 1);
  assert.equal(loose.dead, false, 'credit alone is not a haul');
  assert.equal(table.world.out.O_HAULMASS[1], 0, 'the reused outside slot lost its strength');
});

test('the outboard wreck strikes a Wasp that misses the Rope core', t => {
  const { cross, paid, seat } = room(t);
  assert.equal(cross(105, seat.z + 7, -60, 0), true);
  assert.deepEqual(paid.map(row => [row.credited, row.how]), [[true, 'thrown']]);
});

test('a released haul meeting one Wasp with both circles pays once', t => {
  const { cross, paid } = room(t, { released: true });
  assert.equal(cross(105, 8, -60, 0), true);
  assert.deepEqual(paid.map(row => [row.credited, row.how]), [[true, 'thrown']]);
});

test('a surviving Reaver crossing the overlap takes one hit per haul, again on a later step', t => {
  const { table } = room(t, { speed: 100 });
  const { body, mark, call, drain } = table.world;
  // Relative speed 160. One step earlier both circles were clear of the r18 Reaver.
  const slot = table.spawn(battle.kinds().indexOf('reaver_pirate', true), L.ENEMY, 123, 5.5, -60, 0);
  for (let pass = 0; pass < 2; pass++) {
    if (pass) table.begin();
    body.X[slot] = 123; body.Z[slot] = 5.5;
    body.VX[slot] = -60; body.VZ[slot] = 0;
    const life = body.HULL[slot] + body.SHIELD[slot];
    const flags = mark.FLAGS[slot];
    call.grid();
    call.collide();
    assert.equal(mark.FLAGS[slot], flags, 'contact bits do not leak out of the collision pass');
    const events = [];
    drain(type => events.push(type));
    assert.ok(!table.dead(slot) && body.HULL[slot] + body.SHIELD[slot] < life);
    for (const type of [L.E_HURT, L.E_CRASH, L.E_SHOVE]) {
      assert.equal(events.filter(e => e === type).length, 1, `step ${pass}, event ${type}`);
    }
  }
});

test('held and flying hauls can both strike the same hull, and reused rows lose their groups', t => {
  const { table, state, wreck, write } = room(t, { speed: 100, released: true });
  const second = { id: 4, type: 'asteroid', alive: true, collides: true, radius: 9, mass: 30, rot: 0,
    pos: { x: 146, z: 11 }, vel: { x: -100, z: 0 }, physicsBody: { ...state.haulFlying.coreBody }, data: {} };
  const other = { ...wreck, id: 5 };
  state.entities.set(second.id, second);
  state.entities.set(other.id, other);
  state.entityList.push(second, other);
  state.player.tether = { active: true, targetId: second.id };
  seatWreck(state, second, other);
  write();
  const { out, h, call, drain } = table.world;
  const groups = () => [...out.O_HAUL.subarray(0, h[L.H_ON])];
  assert.deepEqual(groups(), [0, -2, 3, -2, 3]);
  table.spawn(battle.kinds().indexOf('reaver_pirate', true), L.ENEMY, 123, 5.5, -60, 0);
  call.grid();
  call.collide();
  const contacts = [];
  drain((type, slot, gen, x, z, at) => { if (type === L.E_CRASH) contacts.push(out.O_HAUL[at]); });
  assert.deepEqual(contacts, [-2, 3]);
  state.haul = { ships: [], waiting: [] };
  state.haulFlying = null;
  write();
  assert.deepEqual(groups(), [0, 0, 0], 'recycled carriers cannot inherit the old compound');
});

test('a rotating seat uses its solved point velocity and position even with the core at rest', t => {
  const { table, core, seat, wreck, cross, paid } = room(t, { rot: Math.PI / 2, spin: 2, speed: 0 });
  const { out } = table.world;
  assert.equal(out.O_R[1], Math.fround(HAUL.coreCollider * core.radius));
  assert.equal(out.O_R[2], Math.fround(HAUL.shipCollider * wreck.radius));
  assert.equal(out.O_X[2], Math.fround(core.pos.x - seat.z));
  assert.equal(out.O_VZ[2], Math.fround(-2 * seat.z));
  assert.equal(cross(76.2, -5, 0, 60), true);
  assert.equal(paid.filter(row => row.credited).length, 1);
});

test('the other side of a lopsided haul stays open', t => {
  const { cross, paid } = room(t);
  assert.equal(cross(105, -23.8, -60, 0), false);
  assert.equal(paid.length, 0);
});

test('a leech payload pins its victim once without a second hit from the attached wreck', t => {
  const { table, core } = room(t, { type: 'payload' });
  const { body, out, call, drain } = table.world;
  const slot = table.spawn(battle.kinds().indexOf('wasp_swarmer', true), L.ENEMY, 105, 4, -60, 0);
  const life = body.HULL[slot];
  assert.equal(out.O_GLUE[2], 0);
  assert.equal(out.O_SALVAGE[2], 0);
  call.grid();
  call.collide();
  const spent = [];
  drain((type, row, gen, x, z, id) => { if (type === L.E_SPENT) spent.push(id); });
  assert.deepEqual(spent, [core.id]);
  assert.equal(body.MIRE[slot], core.data.broodRemain.glueS);
  assert.equal(body.HULL[slot], life);
});

test('a live ship’s outboard wreck passes friendly shots and takes the enemy hit for its hull', t => {
  const { table, core, seat, wreck, hit } = room(t, { type: 'ship', speed: 0 });
  const { h, shot, call } = table.world;
  // Both shots sweep through the seat clear of the core. Only its own team's shot keeps flying.
  for (const team of [core.team, 0]) {
    const i = h[L.H_QN]++;
    shot.Q_X[i] = core.pos.x - 14;
    shot.Q_Z[i] = seat.z;
    shot.Q_VX[i] = 1800;
    shot.Q_TEAM[i] = team;
    shot.Q_LIFE[i] = 1;
    shot.Q_DAMAGE[i] = 5;
  }
  call.grid();
  call.shots();
  battle._drain(table);
  assert.deepEqual(hit, [core.id]);
  assert.equal(h[L.H_QN], 1);
  assert.equal(shot.Q_TEAM[0], core.team);
  assert.ok(shot.Q_X[0] > core.pos.x + wreck.radius);
});

test('two Wasps shoving the core and its outboard wreck share one ship speed cap', t => {
  const { table, core, seat } = room(t, { type: 'ship', speed: 0 });
  const { body, call, drain, f } = table.world;
  const slots = [0, seat.z].map(z => table.spawn(battle.kinds().indexOf('wasp_swarmer', true),
    L.ENEMY, core.pos.x + 9, z, -180, 0));
  call.grid();
  call.collide();
  for (const slot of slots) assert.ok(body.VX[slot] > -180, 'both contacts were solved');
  const rows = [];
  let jx = 0, jz = 0;
  drain((type, slot, gen, x, z, row, dx, dz) => {
    if (type === L.E_SHOVE) { rows.push(row); jx += dx; jz += dz; }
  });
  const speed = Math.hypot(jx, jz) / core.mass;
  const cap = f[L.F_DT] * f[L.F_SHOVE];
  assert.ok(Math.abs(speed - cap) < 1e-5, `ship gained ${speed}, cap ${cap}`);
  assert.deepEqual(rows, [1], 'one aggregate impulse goes to the core');
});

test('a ship carrying a wreck takes one blast, and the extra disc cannot evict another body', t => {
  const { table, core, hit, state, write } = room(t, { type: 'ship' });
  assert.equal(table.world.h[L.H_ON], 3);
  battle._drain({ ...table, world: { ...table.world, drain(tell) {
    tell(L.E_BLAST, -1, 0, core.pos.x, core.pos.z, 30, 9, 0, 1, 0, 0, 7);
  } } });
  assert.deepEqual(hit, [core.id]);
  const other = { id: 4, type: 'asteroid', alive: true, radius: 4, pos: { x: -60, z: 60 }, mass: 10, data: {} };
  state.entities.set(other.id, other);
  state.entityList.push(other);
  write({ ...table, world: { ...table.world, caps: { ...table.world.caps, outside: 3 } } });
  assert.equal(table.world.h[L.H_ON], 3);
  assert.deepEqual(battle._outside.map(e => e.id), [1, 2, 4]);
  assert.equal(battle._unseen, 1);
});
