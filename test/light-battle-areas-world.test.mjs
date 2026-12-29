// A mine, a bomb and a burning floor on the light swarm, inside the production sim host.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import * as L from '../src/core/battle/battleLayout.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, pack;
const events = [];
const awards = [];
const player = () => state.entities.get(state.playerId);
const send = async (n, ...commands) => {
  const reply = await h.send(n, ...commands);
  events.push(...(reply?.events || []));
  return reply;
};
const rows = () => h.runtime.getHelpers().lightTable()?.world;

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  h.bus.on('run:awardRequested', (p) => awards.push(p));
  await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies >= 24); i++) {
    player().flags.invuln = true;
    await send(4);
  }
  pack = h.runtime.getHelpers().pack;
});
after(() => h?.dispose());

/** The living enemy rows, as slots. */
const enemies = () => {
  const world = rows();
  return [...Array(world.h[L.H_BHIGH]).keys()].filter((i) => world.mark.CLASS[i] === L.ENEMY && !(world.mark.FLAGS[i] & L.FLAG_DEAD));
};
const table = () => h.runtime.getHelpers().lightTable();
/** Hold one tough row at an offset from the pilot; returns its slot. */
function hold(dx, dz) {
  const i = enemies()[0], b = rows().body, p = player(), t = table();
  b.X[i] = p.pos.x + dx - t.origin.x;
  b.Z[i] = p.pos.z + dz - t.origin.z;
  b.VX[i] = b.VZ[i] = 0;
  b.HULL[i] = b.HULLMAX[i] = 1000;
  b.SHIELD[i] = 0;
  return i;
}

test('a mine the pilot laid trips on a row in the real step', async () => {
  player().flags.invuln = true;
  const i = hold(300, 0);
  await send(1);
  const gen = rows().mark.GEN[i];
  const b = rows().body;
  const mine = h.runtime.getHelpers().placeMine({ pos: { x: table().x(i), z: table().z(i) }, armDelayS: 0, vel: { x: 0, z: 0 } });
  assert.ok(mine, 'placed');
  await send(2);
  assert.equal(mine.alive, false, 'tripped');
  assert.ok(rows().mark.GEN[i] === gen && b.HULL[i] < 1000, `hull ${b.HULL[i]}`);
});

test('a bomb dropped into the swarm hurts and throws rows', async () => {
  const bombsSystem = h.registry.get('bombs');
  const i = hold(120, 0);
  await send(1);
  const p = player(), t = table(), b = rows().body;
  const near = { x: t.x(i) - 6, z: t.z(i) };
  const before = b.HULL[i];
  const bomb = bombsSystem.drop(p, 'bomb_frag', state);
  assert.ok(bomb, 'the pilot can drop one');
  bomb.pos.x = near.x; bomb.pos.z = near.z; bomb.vel.x = bomb.vel.z = 0;
  bomb.data.armed = true; bomb.data.armedAt = state.simTime;
  for (let n = 0; n < 90 && bomb.alive; n++) await send(1);
  assert.equal(bomb.alive, false, 'went off');
  assert.ok(b.HULL[i] < before, `hull ${b.HULL[i]}`);
});

test('a burning floor lights the rows the pilot put on it, and they lose hull to the fire', async () => {
  const arena = h.registry.get('survivalArena');
  const i = hold(400, 0);
  await send(1);
  const t = table(), b = rows().body;
  const at = { x: t.x(i), z: t.z(i) - 60 };
  arena._deferredFields = null;
  arena._toys = [{ id: 'test-furnace', kind: 'furnace', effect: 'reentry_burn', sourceCenter: at, innerRadius: 10, outerRadius: 140 }];
  t.push(i, 0, 0, 0, true);
  await send(1);
  assert.ok(b.BURN[i] > 0, 'alight');
  const before = b.HULL[i];
  await send(60);
  assert.ok(b.HULL[i] < before, `hull ${b.HULL[i]}`);
});

test('a hazard totem standing alone hurts the rows around it: the arc shocks, the fire coil lights them', async () => {
  const coil = (spot) => state.entityList.find((e) => e.alive !== false && e.data?.hazardTotemSpot === spot);
  for (const [spot, hit] of [['arc_wing_west', (i) => rows().body.HULL[i] < 1000], ['fire_wing_west', (i) => rows().body.BURN[i] > 0]]) {
    const at = coil(spot);
    assert.ok(at, spot);
    const i = hold(500, 0), b = rows().body;
    const place = () => {
      b.X[i] = at.pos.x + 40 - table().origin.x;
      b.Z[i] = at.pos.z - table().origin.z;
      b.VX[i] = b.VZ[i] = 0;
    };
    for (let n = 0; n < 600 && !hit(i); n++) { player().flags.invuln = true; place(); await send(1); }
    assert.ok(hit(i), spot);
  }
});
