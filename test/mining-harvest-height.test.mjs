import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { KILL_BURST_VEL_INHERIT } from '../src/data/killRewards.js';
import { mining } from '../src/systems/mining.js';
import { cargo, addCargo } from '../src/systems/cargo.js';

const ore = 'cmdty_ore_iron';

function rig() {
  const state = createGameState(7);
  const pilot = { id: 1, alive: true, pos: { x: 200, y: -12, z: 70 }, vel: { x: 4, y: 9, z: 2 }, data: {} };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.mode = 'flight';
  const born = [], events = [];
  let draws = 0;
  state.rng = () => { draws++; return .5; };
  const owner = Object.assign(Object.create(mining), {
    state, bus: { emit(type, payload) { events.push({ type, ...payload }); } },
    helpers: { spawnEntity(spec) { born.push(spec); return { ...spec, id: born.length + 1, alive: true }; } },
    _beamRuntime: () => ({ directToCargo: true }), _rollOre: () => ore,
    _giveCargo: () => 1, _stopBeam() {}, _noteBeamRefusal() {},
  });
  return { owner, pilot, state, born, events, draws: () => draws };
}

test('partial intake, cut panel and flying loot preserve the source deck without extra draws or units', () => {
  for (const y of [44, 0]) {
    const { owner, pilot, born, events, draws } = rig();
    const rock = { id: 5, radius: 8, pos: { x: 20, y, z: 30 }, data: {} };
    owner._releaseOre(rock, {}, 4, pilot);
    const target = { id: 6, type: 'wreck', pos: { ...rock.pos }, data: {} };
    owner._applyCut(pilot, target, {}, 60, 1);
    owner._applyCut(pilot, target, {}, 60, 1);
    owner._onLootDrop({ pos: rock.pos, vel: { x: 4, y: -y, z: 2 }, source: 'kill_burst',
      items: [{ commodityId: ore, qty: 2 }] });
    assert.equal(draws(), 8);
    assert.deepEqual(born.map(s => s.type), ['pickup', 'payload', 'pickup']);
    assert.equal(events[0].acceptedAmount, 1);
    assert.equal(born[0].data.amount, 3);
    assert.equal(born[2].data.amount, 2);
    const at = x => y ? { x, y, z: 30 } : { x, z: 30 };
    assert.deepEqual(events[0].pos, at(20));
    assert.deepEqual(born.map(s => s.pos), [at(8), at(20), at(12)]);
    assert.equal(born[2].vel.y, y ? -y * KILL_BURST_VEL_INHERIT : undefined);
  }
});

test('a spent wreck and its last ore and receipts agree after the body disappears', () => {
  const { owner, pilot, born, events } = rig();
  const wreck = { id: 6, type: 'wreck', alive: true, pos: { x: 40, y: -52, z: 0 },
    data: { salvagePool: { cmdty_scrap_metal: 3 }, salvageTimeLeft: 1 } };
  owner._drainWreck(pilot, wreck, 100, 1);
  assert.equal(wreck.alive, false);
  wreck.pos.y = 90;
  assert.deepEqual(born.map(s => [s.pos.y, s.data.amount]), [[-52, 3]]);
  assert.deepEqual(events.map(e => [e.type, e.pos.y]), [['mining:yield', -52], ['salvage:completed', -52]]);
});

test('a free-flight dump inherits vertical motion and leaves the hold once', () => {
  const { owner, state, born } = rig();
  assert.equal(addCargo(state, ore, 2), 2);
  assert.equal(cargo.jettison.call(owner, ore, 2), 2);
  assert.equal(cargo.jettison.call(owner, ore, 2), 0);
  assert.equal(born.length, 1);
  assert.equal(born[0].pos.y, -12);
  assert.equal(born[0].vel.y, 9);
  assert.deepEqual(born[0].data.salvagePool, { [ore]: 2 });
});
