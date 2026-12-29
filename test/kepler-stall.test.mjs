import assert from 'node:assert/strict';
import test from 'node:test';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { economy } from '../src/systems/economy.js';
import { pl215SomebodysStall as plant, stallPosition, STALL_TUNING, PL_215_BOUGHT_BACK_EVENT } from '../src/systems/plants/pl215SomebodysStall.js';
import { fly } from './helpers/frontierLandmarkPilot.mjs';

const sector = STALL_TUNING.sectorId;
const post = stallPosition(sectorLocalToGlobalForSector({ x: -520, z: 720 }, sector));

async function visit(t, view = 'overhead', offset = { x: 18, z: 50 }) {
  const f = await fly(t, sector, view, { x: post.x + offset.x, z: post.z + offset.z }, -Math.PI / 2, 4242, [economy, plant]);
  const { state, sim } = f;
  state.player.credits = NEW_GAME.credits;
  const stall = sim.registry.get(plant.name);
  const sales = [], charged = [];
  sim.bus.on(PL_215_BOUGHT_BACK_EVENT, event => sales.push(event.priceCr));
  sim.bus.on('credits:changed', event => charged.push([event.delta, event.reason]));
  function wait(seconds) {
    for (let i = 0; i < 6 * seconds; i++) {
      f.step(10);
      stall.update(1 / 6, state);
      sim.bus.flush();
    }
  }
  wait(1.5);
  const item = f.find(d => d.pl215Item);
  assert.ok(item);
  return { ...f, wait, stall, item, sales, charged };
}

test("Somebody's Stall · a slow pass through the original payment circle is free", async t => {
  const f = await visit(t, 'overhead', { x: 50, z: 102 });
  const start = f.snap(f.pilot);
  let inside = 0;
  f.hold('KeyW', true);
  for (let i = 0; i < 36; i++) {
    if (i === 2) f.hold('KeyW', false);
    f.wait(1 / 6);
    if (Math.hypot(f.pilot.pos.x - f.item.pos.x, f.pilot.pos.z - f.item.pos.z) <= STALL_TUNING.buyRadiusWu) inside++;
  }
  assert.ok(inside >= 8 && f.pilot.pos.z < f.item.pos.z - 60,
    JSON.stringify([start, f.snap(f.pilot), f.snap(f.item), inside, f.impacts]));
  assert.deepEqual(f.charged, []);
  assert.deepEqual(f.sales, []);
});

test("Somebody's Stall · a stock ship that waits by the merchandise owes nothing", async t => {
  const f = await visit(t);
  f.wait(6);
  assert.equal(f.state.player.credits, NEW_GAME.credits);
  assert.deepEqual(f.charged, []);
  assert.deepEqual(f.sales, []);
  assert.ok(f.notes.some(n => n.includes('206 cr') && n.includes('F')), JSON.stringify(f.notes));
  f.tap('KeyF', f.item);
  f.wait(1);
  assert.equal(f.state.player.tether.targetId, f.item.id, JSON.stringify(f.notes));
  f.tap('KeyF', f.item);
  f.wait(.5);
  f.tap('KeyC', f.item);
  assert.equal(f.state.player.tether.active, false);
  assert.equal(f.state.player.credits, NEW_GAME.credits);
  assert.deepEqual(f.sales, []);
});

test("Somebody's Stall · agree to a quoted price on the live line once per night", async t => {
  const f = await visit(t, 'racing');
  f.state.settings.controls = { bindings: { scanPulse: ['KeyK'], tether: ['KeyL'] } };
  f.tap('KeyL', f.item);
  f.wait(1);
  assert.equal(f.state.player.tether.targetId, f.item.id, JSON.stringify(f.notes));
  assert.ok(f.notes.some(n => n.includes('206 cr') && n.includes('K buys') && n.includes('L to pass')), JSON.stringify(f.notes));
  f.tap('KeyK', f.item);
  f.wait(2);
  assert.deepEqual(f.sales, [206], JSON.stringify([f.notes, f.state.player.tether, f.snap(f.pilot), f.snap(f.item)]));
  assert.equal(f.state.player.credits, NEW_GAME.credits - 206);
  assert.deepEqual(f.charged, [[-206, 'pl215_somebodys_stall']]);
  assert.equal(f.stall._crateId, null);
  assert.equal(f.state.player.tether.active, false);
  assert.ok(f.notes.some(n => n.includes('a runner')));
  f.stall.destroy();
  f.stall.init(f.sim);
  f.wait(2);
  assert.equal(f.stall._crateId, null);
  assert.deepEqual(f.sales, [206]);
});

test("Somebody's Stall · borrowed ID and an unpaid save cannot retire a foreign crate", async t => {
  const f = await visit(t);
  const { state, item, stall } = f;
  f.tap('KeyF', item);
  f.wait(1);
  assert.equal(state.player.tether.targetId, item.id);
  const substitute = { ...item, occupantGeneration: item.occupantGeneration + 1, data: { name: 'Contract haul' } };
  state.entities.set(item.id, substitute);
  try {
    stall.destroy();
    assert.equal(state.entities.get(item.id)?.data?.name, 'Contract haul');
  } finally {
    state.entities.set(item.id, item);
  }
  stall.init(f.sim);
  f.wait(1.5);
  assert.equal(stall._crateId, item.id, 'adopt the persistent lot without an extra stock');
  f.tap('KeyC', item);
  f.wait(1.5);
  assert.equal(state.player.credits, NEW_GAME.credits, 'a restored rope is not a fresh quote');
  assert.equal(state.entityList.filter(e => e.alive && e.data?.pl215Item).length, 1);
});
