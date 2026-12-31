// Room hazards reach swarm rows through each owner's own code against a real table: the Kilnback's heat cone,
// loose props, the pylon wall, the star's slingshot, the press trap, the billet drop and a card-trick burst.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { battle } from '../src/systems/battle.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import { RoomSolids, survivalArena } from '../src/systems/survivalArena.js';
import { shieldPylons } from '../src/systems/shieldPylons.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { createSwarmCardTricks } from '../src/systems/swarmCardTricks.js';
import { LAGRANGE_SLINGSHOT_OUTER_RADIUS } from '../src/systems/lagrangeCrucible.js';
import { LAGRANGE_CORE } from '../src/data/lagrangeLevel.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { makePanel } from '../src/combat/pylonShieldGeometry.js';
import { SWARM_RANK_PIERCE_ID } from '../src/data/swarmRanks.js';
import { createPilotProgress, createRunState } from '../src/core/runState.js';

await preloadBattleCore();
const DT = 1 / 60;

function rig(registered = {}) {
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 24, rot: 0, shield: 0 };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} }, ui: {}, input: {}, world: {} };
  const helpers = { routeCombatDamage: () => ({ ok: true }) };
  const registry = { get: (name) => registered[name] || null };
  const ctx = { state, bus, helpers, registry };
  battle.init(ctx);
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = (...places) => {
    for (const [x, z] of places) helpers.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z });
    step();
    const t = helpers.lightTable();
    const slots = places.map(([x, z]) => [...Array(t.world.h[L.H_BHIGH]).keys()]
      .find((s) => t.world.mark.CLASS[s] === L.ENEMY && Math.hypot(t.x(s) - x, t.z(s) - z) < 4));
    slots.forEach((i, at) => place(i, ...places[at]));
    t.world.call.grid();
    return slots;
  };
  const place = (i, x, z, vx = 0, vz = 0) => {
    const t = helpers.lightTable(), b = t.world.body;
    b.X[i] = x - t.origin.x; b.Z[i] = z - t.origin.z; b.VX[i] = vx; b.VZ[i] = vz;
    b.HULL[i] = b.HULLMAX[i] = 1000; b.SHIELD[i] = 0;
  };
  const table = () => helpers.lightTable();
  return { bus, state, helpers, ctx, player, step, rows, place, table, body: () => table().world.body };
}

test('the Kilnback heat cone takes hull from the rows in it and no others', () => {
  const cone = { kind: 'cone', center: { x: 300, z: 0 }, dir: { x: 1, z: 0 }, radius: 200, halfAngleRad: 0.4, ownerId: 9,
    thermal: { kind: 'burn', damagePerSecond: 60 } };
  const r = rig({ fields: { kernelList: () => [cone] } });
  const [inside, outside] = r.rows([400, 0], [400, 150]);
  r.step(60);
  assert.ok(r.body().HULL[inside] < 960, `hull ${r.body().HULL[inside]}`);
  assert.equal(r.body().HULL[outside], 1000);
});

test('a loose prop in the room is a solid to rows', () => {
  const prop = { id: 40, type: 'prop', alive: true, collides: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, radius: 20, mass: 500, team: 0, data: {} };
  const r = rig({ survivalArena: { roomProps: () => [prop] } });
  r.rows([200, 0]);
  r.step();
  const { out, h } = r.table().world;
  assert.ok([...Array(h[L.H_ON]).keys()].some((i) => out.O_R[i] === 20), 'written with the outside bodies');
  prop.data.craneHeld = true;
  r.step();
  assert.ok(![...Array(h[L.H_ON]).keys()].some((i) => out.O_R[i] === 20), 'on the crane it is overhead');
  const solids = survivalArena._roomSolids = new RoomSolids([['billet', prop], ['wall', { type: 'station' }]]);
  assert.deepEqual(survivalArena.roomProps(), [prop]);
  const next = { type: 'prop' };
  solids.set('billet', next);
  assert.deepEqual(survivalArena.roomProps(), [next], 'the next billet takes the last one\'s place');
  solids.delete('billet');
  assert.deepEqual(survivalArena.roomProps(), []);
  survivalArena._roomSolids = null;
});

test('a standing pylon wall turns rows back', () => {
  const r = rig();
  const [hit, away] = r.rows([300, 4], [300, 200]);
  r.body().VZ[hit] = -80;
  shieldPylons.helpers = r.helpers;
  shieldPylons._turnRows({ pairs: [{ state: 'active', panel: makePanel(200, 0, 400, 0, 6) }] });
  assert.ok(r.body().VZ[hit] > 0, `vz ${r.body().VZ[hit]}`);
  assert.equal(r.body().VZ[away], 0);
  for (let i = 0; i < 10; i++) shieldPylons._turnRows({ pairs: [{ state: 'active', panel: makePanel(200, 0, 400, 0, 6) }] });
  assert.ok(r.body().VZ[hit] <= 30.01, `still touching, not flung: ${r.body().VZ[hit]}`);
});

test('the star slings a row that goes round in its band', () => {
  const r = rig();
  const at = { x: 0, z: 0 }, cx = at.x + LAGRANGE_CORE.x, cz = at.z + LAGRANGE_CORE.z;
  r.player.pos = { x: cx, z: cz };
  const radius = LAGRANGE_SLINGSHOT_OUTER_RADIUS - 20;
  const [i] = r.rows([cx + radius, cz]);
  swarmArena.helpers = r.helpers;
  swarmArena._slingshotPasses = new WeakMap();
  swarmArena._rowProxies = null;
  let angle = 0, slung = 0;
  for (let k = 0; k < 60; k++) {
    angle += 0.02;
    const out = k < 50 ? radius : LAGRANGE_SLINGSHOT_OUTER_RADIUS + 20;
    r.place(i, cx + Math.cos(angle) * out, cz + Math.sin(angle) * out, -Math.sin(angle) * 200, Math.cos(angle) * 200);
    r.table().world.call.grid();
    r.state.tick++;
    swarmArena._slingRows(r.state, { at });
    if (Math.hypot(r.body().VX[i], r.body().VZ[i]) > 250) slung++;
  }
  assert.equal(slung > 0, true);
});

test('a row the pilot sent into the press bed springs the trap, on his account', () => {
  const r = rig();
  survivalArena.init(r.ctx);
  const [i] = r.rows([300, 0]);
  const toy = { id: 'p', kind: 'crusher', ram: true, anvil: { x: 300, z: 0 }, pos: { x: 300, z: 0 }, radius: 60, anvilRadius: 30,
    cycle: { warningS: 1, surgeS: 1, calmS: 10 }, cycleOriginS: 0, firstWarningDelayS: 100,
    trap: { bedHalfX: 40, bedHalfZ: 40, minSpeedWuS: 50, provenanceTicks: 120, armS: 0, warningS: 0.5, surgeS: 0.5, calmS: 5 } };
  const foundry = { machineStartedAt: 0, at: { x: 300, z: 0 } };
  r.body().VX[i] = 120;
  survivalArena._tickPressTrap(toy, foundry, r.state, 5);
  assert.equal(toy.trapAtS, undefined, 'a row nobody sent does not');
  r.table().push(i, 0, 0, 0, true);
  survivalArena._tickPressTrap(toy, foundry, r.state, 5);
  assert.equal(toy.trapAtS, r.state.simTime);
  assert.equal(toy.trapAttackerId, 1);
});

test('a billet dropped on rows flattens them and is spent', () => {
  const r = rig();
  survivalArena.init(r.ctx);
  r.state.run.arenaId = FOUNDRY_ARENA_ID;
  const billet = { id: 50, type: 'prop', alive: true, pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, radius: 22, mass: 200, data: { propRole: 'billet' } };
  r.state.entities.set(50, billet);
  const [under, clear] = r.rows([300, 0], [500, 0]);
  survivalArena._onBilletLanding({ entityId: 50, x: 300, z: 0, speed: 100 });
  assert.equal(r.table().dead(under), true);
  assert.equal(r.table().dead(clear), false);
  assert.equal(billet.data.billetSpent, true);
});

test('a card-trick burst takes hull from the rows around it', () => {
  const r = rig();
  r.state.run.pilot = { ...createPilotProgress(), nodes: Array(3).fill(SWARM_RANK_PIERCE_ID) };
  const director = createSwarmCardTricks(r.ctx);
  director.init();
  const [near, far] = r.rows([300, 0], [900, 0]);
  r.bus.emit('projectile:spent', { ownerId: 1, targetId: null, x: 310, z: 0 });
  director.update();
  assert.ok(r.body().HULL[near] < 1000, `hull ${r.body().HULL[near]}`);
  assert.equal(r.body().HULL[far], 1000);
  director.dispose?.();
});
