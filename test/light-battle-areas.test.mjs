// Blasts, mines, fields and room hazards on the light swarm: each owner's own code against a real table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { battle } from '../src/systems/battle.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import { schedulePhysicalBlast } from '../src/combat/physicalEffects.js';
import { bombs } from '../src/systems/bombs.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { mines } from '../src/systems/mines.js';
import { gyreSnare } from '../src/systems/gyreSnare.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { environmentMaterials } from '../src/systems/environmentMaterials.js';
import { swarmElites } from '../src/systems/swarmElites.js';
import { BOMB_DEFS } from '../src/data/bombs.js';
import { createRunState } from '../src/core/runState.js';

await preloadBattleCore();
const DT = 1 / 60;

function rig() {
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 24, rot: 0 };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} }, ui: {}, input: {}, world: {} };
  let nextId = 10;
  const spawnEntity = (spec) => {
    const e = { id: nextId++, alive: true, ...spec };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  };
  const helpers = { routeCombatDamage: () => ({ ok: true }), spawnEntity };
  const registry = { get: () => null };
  const ctx = { state, bus, helpers, registry };
  battle.init(ctx);
  const killed = [];
  bus.on('light:killed', (p) => killed.push(...p.rows));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  /** Rows held still where they are put, so only the thing under test moves them. */
  const rows = (...places) => {
    for (const [x, z] of places) helpers.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z });
    step();
    const t = helpers.lightTable();
    const slots = places.map(([x, z]) => {
      const i = [...Array(t.world.h[L.H_BHIGH]).keys()].find((s) => t.world.mark.CLASS[s] === L.ENEMY
        && Math.hypot(t.x(s) - x, t.z(s) - z) < 4);
      return i;
    });
    slots.forEach((i, at) => place(i, ...places[at]));
    t.world.call.grid();
    return slots;
  };
  const place = (i, x, z, vx = 0, vz = 0) => {
    const t = helpers.lightTable(), b = t.world.body;
    b.X[i] = x - t.origin.x; b.Z[i] = z - t.origin.z; b.VX[i] = vx; b.VZ[i] = vz;
  };
  const body = () => helpers.lightTable().world.body;
  return { bus, state, helpers, ctx, player, spawnEntity, step, rows, place, body, killed, pack: helpers.pack };
}

test('with no rows alive a blast, a mine and an area source do nothing at all', () => {
  const r = rig();
  r.pack.blast({ pos: { x: 0, z: 0 }, radius: 100, damage: 10, ownerId: 1 });
  r.pack.visit({ x: 0, z: 0 }, 100, () => assert.fail('no rows'));
  assert.equal(r.pack.rowIn({ x: 0, z: 0 }, 100), null);
  r.step(3);
  assert.equal(r.helpers.lightTable(), null);
  assert.equal(r.state.battle, undefined);
});

test('one blast rule: damage falls in a straight line, the thrown tumble, and an enemy blast pays nobody', () => {
  const r = rig();
  const [near, far] = r.rows([200, 0], [260, 0]);
  r.body().HULL[near] = r.body().HULL[far] = 100;
  r.pack.blast({ pos: { x: 190, z: 0 }, radius: 100, damage: 50, dv: 80, ownerId: 99 });
  const lost = (i) => 100 - r.body().HULL[i];
  const rad = r.body().RAD[near];
  assert.ok(Math.abs(lost(near) - 50 * (1 - Math.max(0, 10 - rad) / 100)) < 0.01, `near ${lost(near)}`);
  assert.ok(Math.abs(lost(far) - 50 * (1 - (70 - rad) / 100)) < 0.01, `far ${lost(far)}`);
  assert.ok(r.body().TUMBLE[near] > 1 && r.body().VX[near] > 0);
  assert.equal(r.body().CREDIT[near], 0);
});

test('a row a blast throws bowls into the next, and that kill is the pilot\'s', () => {
  const r = rig();
  const [thrown, hit] = r.rows([200, 0], [240, 0]);
  r.body().HULL[thrown] = r.body().HULL[hit] = 5;
  r.body().HULL[thrown] = 500;
  r.pack.blast({ pos: { x: 190, z: 0 }, radius: 12, damage: 1, dv: 400, ownerId: 1 });
  r.step(30);
  assert.ok(r.killed.some((k) => k.credited), JSON.stringify(r.killed.map((k) => [k.cause, k.credited])));
});

test('mine: the pilot\'s mine trips on a row and wounds it; an enemy mine ignores rows until one is thrown into it', () => {
  const r = rig();
  mines.init(r.ctx);
  const [a] = r.rows([300, 0]);
  const own = mines.placeMine({ pos: { x: 320, z: 0 }, armDelayS: 0, telegraph: false, vel: { x: 0, z: 0 } });
  const hull = r.body().HULL[a];
  mines.update(DT, r.state);
  assert.equal(own.alive, false);
  assert.ok(r.body().HULL[a] < hull);

  const [b] = r.rows([600, 0]);
  const theirs = mines.placeMine({ ownerId: 50, team: 1, pos: { x: 620, z: 0 }, armDelayS: 0, telegraph: false, vel: { x: 0, z: 0 } });
  mines.update(DT, r.state);
  assert.equal(theirs.alive, true, 'its own side');
  r.helpers.lightTable().push(b, 1, 0, 0.5, true);
  r.place(b, 612, 0, 60, 0);
  r.helpers.lightTable().world.call.grid();
  mines.update(DT, r.state);
  assert.equal(theirs.alive, false, 'thrown row set it off');
});

test('bomb: a row trips the fuze, its blast burns, the well pulls and crushes, tar slows', () => {
  const r = rig();
  bombs.init(r.ctx);
  const [a] = r.rows([400, 0]);
  const data = { bombId: 'bomb_frag', ownerId: 1, armed: true };
  assert.equal(bombs._rowAtFuze(r.state, { pos: { x: 410, z: 0 } }, data), true);
  assert.equal(bombs._rowAtFuze(r.state, { pos: { x: 410, z: 0 } }, { ...data, ownerId: 50 }), false);
  r.body().HULL[a] = 1000;
  bombs._blastVictims(r.state, { pos: { x: 390, z: 0 }, def: BOMB_DEFS.bomb_thermite, ownerId: 1, originId: 0, trigger: 'fuze' });
  assert.ok(r.body().HULL[a] < 1000, 'damage');
  assert.ok(r.body().TUMBLE[a] > 0, 'tumbles');
  assert.ok(r.body().BURN[a] > 0, 'burns');

  for (const [id, check] of [['bomb_singularity', (i) => { assert.ok(r.body().VX[i] < 0, 'pulled'); assert.ok(r.body().HULL[i] < 1000, 'crushed'); }],
    ['bomb_goo', (i) => assert.ok(r.body().MIRE[i] > 0.1, 'slowed')]]) {
    const def = BOMB_DEFS[id];
    const [i] = r.rows([800, id === 'bomb_goo' ? 500 : 0]);
    r.body().HULL[i] = 1000;
    const at = { x: 796, z: id === 'bomb_goo' ? 500 : 0 };
    bombs._active = [{ alive: true, pos: at, data: { phase: 'field', bombId: def.id, ownerId: 1, fieldStartedAt: r.state.simTime } }];
    r.step(20);
    check(i);
    bombs._active = [];
  }
  bombs.destroy?.();
});

test('impulse charge: the blast reaches rows through the one door; an unrooted dart spares its own side', () => {
  const r = rig();
  const [a] = r.rows([200, 0]);
  r.body().HULL[a] = 1000;
  const request = (extra) => ({ center: { x: 190, z: 0 }, radius: 60, helpers: r.helpers, onBody() {},
    payload: { kind: 'impulse_charge', sourceId: 1, damage: 20, baseImpulse: 600 }, ...extra });
  schedulePhysicalBlast(r.state, request({ sparesRows: true }));
  assert.equal(r.body().HULL[a], 1000);
  schedulePhysicalBlast(r.state, request());
  assert.ok(r.body().HULL[a] < 1000);
  impulseCharges.helpers = r.helpers;
});

test('gyre snare: the open beam tugs rows toward the maw', () => {
  const r = rig();
  gyreSnare.init(r.ctx);
  gyreSnare._rt.phase = 'beaming';
  gyreSnare._rt.beamWake = 0.15;
  const maw = gyreSnare._maw(r.player, { x: 0, z: 0 });
  const nose = gyreSnare._noseDir(r.player, { x: 0, z: 0 });
  const [a] = r.rows([maw.x + nose.x * 60, maw.z + nose.z * 60]);
  r.step(3);
  assert.ok(r.body().VX[a] * nose.x + r.body().VZ[a] * nose.z < -5, 'toward the maw');
  gyreSnare._rt.phase = 'off';
  gyreSnare.destroy?.();
});

test('arena: a current carries, a surging jaw kills what the pilot put there, a furnace burns the same', () => {
  const r = rig();
  survivalArena.init(r.ctx);
  survivalArena._hall = null;
  const tick = (toys) => {
    survivalArena._toys = toys;
    survivalArena._installedAt = r.state.simTime - 1;
    survivalArena._installedFields = [];
    survivalArena._tickToys(DT, r.state);
  };
  const [a] = r.rows([300, 0]);
  // Measure the current against the Wasp's own approach, then isolate the field
  // on a stationary row. Its thrust alone can almost exactly cancel the current.
  r.step(2);
  const chasing = r.body().VX[a];
  r.place(a, 300, 0);
  tick([{ id: 'c', kind: 'current', center: { x: 260, z: 0 }, dir: { x: 1, z: 0 }, radius: 120, strength: 200 }]);
  r.step(2);
  assert.ok(chasing < 0 && r.body().VX[a] > chasing + 1, 'the current also carries an active pursuer');
  r.place(a, 300, 0);
  const flags = r.helpers.lightTable().world.mark.FLAGS;
  flags[a] |= L.FLAG_NOSTEER;
  r.step(2);
  flags[a] &= ~L.FLAG_NOSTEER;
  assert.ok(r.body().VX[a] > 1, 'carried');

  const [mine, stray] = r.rows([600, 0], [600, 20]);
  r.helpers.lightTable().push(mine, 0, 0, 0, true);
  for (const i of [mine, stray]) r.body().VX[i] = 200;
  const jaw = { id: 'j', kind: 'crusher', ram: true, pos: { x: 600, z: 0 }, anvil: { x: 600, z: 0 }, radius: 80, anvilRadius: 40,
    strength: 100, dir: { x: 1, z: 0 }, ramSpeedWuS: 500, firstWarningDelayS: 0, cycle: { warningS: 0, surgeS: 100, calmS: 1 } };
  tick([jaw]);
  const t = r.helpers.lightTable();
  assert.equal(t.dead(mine), true);
  assert.equal(t.dead(stray), false);

  const [hot, cool] = r.rows([900, 0], [900, 30]);
  t.push(hot, 0, 0, 0, true);
  tick([{ id: 'f', kind: 'furnace', effect: 'reentry_burn', sourceCenter: { x: 900, z: -50 }, innerRadius: 20, outerRadius: 120 }]);
  assert.ok(r.body().BURN[hot] > 0);
  assert.equal(r.body().BURN[cool], 0);
  survivalArena._toys = [];
});

test('cryo room: its cold slows rows; an arena mine wants the pilot to have put the row there', () => {
  const r = rig();
  survivalArena.init(r.ctx);
  const [a] = r.rows([200, 0]);
  survivalArena._chillRows({ active: true, at: { x: 0, z: 0 }, props: { coolant: [{ x: 200, z: 0 }], heat: [] } });
  assert.ok(r.body().MIRE[a] > 0.1, `mire ${r.body().MIRE[a]}`);
  mines.init(r.ctx);
  r.state.run.ruleset = 'swarm';
  const mine = mines.placeMine({ ownerId: 'survival-arena', team: 0, pos: { x: 210, z: 0 }, armDelayS: 0, telegraph: false, vel: { x: 0, z: 0 } });
  mines.update(DT, r.state);
  assert.equal(mine.alive, true, 'nobody put it there');
  r.helpers.lightTable().push(a, 0, 0, 0, true);
  const hull = r.body().HULL[a];
  mines.update(DT, r.state);
  assert.equal(mine.alive, false);
  assert.ok(r.body().HULL[a] < hull);
});

test('material detonation and elite bursts reach rows', () => {
  const r = rig();
  environmentMaterials.state = r.state;
  environmentMaterials.bus = r.bus;
  environmentMaterials.helpers = r.helpers;
  environmentMaterials.registry = r.ctx.registry;
  const [a] = r.rows([200, 0]);
  r.body().HULL[a] = 1000;
  environmentMaterials._detonate({ id: 40, type: 'asteroid', pos: { x: 190, z: 0 }, radius: 10, data: {} }, { actorId: 1 });
  const afterRock = r.body().HULL[a];
  assert.ok(afterRock < 1000, 'rock');
  swarmElites.state = r.state;
  swarmElites.bus = r.bus;
  swarmElites.helpers = r.helpers;
  swarmElites._emit = () => {};
  swarmElites._blast({ id: 41, pos: { x: 190, z: 0 } }, 1, 'volatile');
  assert.ok(r.body().HULL[a] < afterRock, 'volatile');
});

test('a charge with a full-damage ring gives rows the whole hit inside it, then falls to the rim', () => {
  const r = rig();
  const [inside, outside] = r.rows([270, 0], [330, 0]);
  r.body().HULL[inside] = r.body().HULL[outside] = 500;
  schedulePhysicalBlast(r.state, { center: { x: 190, z: 0 }, radius: 160, fullRadius: 90, helpers: r.helpers, onBody() {},
    payload: { kind: 'impulse_charge', sourceId: 1, damage: 120, baseImpulse: 0 } });
  assert.ok(Math.abs(500 - r.body().HULL[inside] - 120) < 0.01, `inside ${500 - r.body().HULL[inside]}`);
  const lost = 500 - r.body().HULL[outside];
  assert.ok(lost > 20 && lost < 80, `outside ${lost}`);
});

test('a cook-off with no hull near still bursts among the rows', () => {
  const r = rig();
  impulseCharges.state = r.state;
  impulseCharges.bus = r.bus;
  impulseCharges.helpers = r.helpers;
  impulseCharges._blastScratch = [];
  const [a] = r.rows([200, 0]);
  r.body().HULL[a] = 1000;
  let told = 0;
  r.bus.on('charge:detonated', () => told++);
  impulseCharges._pendingCookoffs = [{ id: 90, pos: { x: 190, z: 0 }, killerId: 1, assistChain: null }];
  impulseCharges._resolveLightCookoffs(r.state);
  assert.ok(r.body().HULL[a] < 1000);
  assert.equal(told, 1);
});

test('the pilot\'s repulsion trap trips on a row; an enemy\'s does not', () => {
  const r = rig();
  impulseCharges.helpers = r.helpers;
  r.rows([200, 0]);
  const def = { triggerRadius: 52 };
  assert.equal(impulseCharges._rowAtTrap(r.state, { pos: { x: 220, z: 0 }, team: 0 }, 1, def), true);
  assert.equal(impulseCharges._rowAtTrap(r.state, { pos: { x: 220, z: 0 }, team: 1 }, 50, def), false);
});

test('outside Swarm an arena mine a row walked into pays nobody', () => {
  const r = rig();
  mines.init(r.ctx);
  r.state.run.ruleset = 'survival';
  const [a] = r.rows([200, 0]);
  r.body().HULL[a] = 1;
  const mine = mines.placeMine({ ownerId: 'survival-arena', team: 0, pos: { x: 210, z: 0 }, armDelayS: 0, telegraph: false, vel: { x: 0, z: 0 } });
  mines.update(DT, r.state);
  assert.equal(mine.alive, false);
  r.step(2);
  assert.ok(r.killed.length && r.killed.every((k) => !k.credited), JSON.stringify(r.killed.map((k) => k.credited)));
});

test('a chain reactor with no hull to jump to takes a row', () => {
  const r = rig();
  swarmElites.state = r.state;
  swarmElites.helpers = r.helpers;
  swarmElites._emit = () => {};
  const [a] = r.rows([200, 0]);
  r.body().HULL[a] = 1000;
  swarmElites._chainReactor({ id: 41, pos: { x: 190, z: 0 } }, r.player, r.state.run, 1);
  assert.ok(r.body().HULL[a] < 1000);
});

test('a torn-down room leaves no current behind', () => {
  const r = rig();
  survivalArena.init(r.ctx);
  survivalArena._rowFields = [{ stale: true }];
  survivalArena._reset();
  assert.deepEqual(survivalArena._rowFields, []);
});
