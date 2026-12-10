// fh2-engine-sim-32 — proximity fuses read the census, not every ship ever:
// the detonator fuse ticks over the tagged detonator lane (zero darts = zero hulls visited),
// a live dart is still in that lane after save:loaded, and the mine fuse's nearest-wins answer
// matches the old ship-like walk on a 50-hull fixture.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { mines } from '../src/systems/mines.js';
import { combat } from '../src/systems/combat.js';
import { npcCrossfireAdmits } from '../src/combat/damage.js';
import { DETONATOR_TAG, entityListWalkCount, queryTagged } from '../src/core/entityQuery.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';

const DART_DEF = ENEMY_TYPES.find((e) => e.id === 'detonator_dart');

function boot(seed) {
  const sim = createSimulation({ seed, systems: [mines, impulseCharges, combat] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_test_proximity';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
    hull: 200, hullMax: 200, shield: 0, shieldMax: 0, armorHp: 0, data: {},
  });
  state.playerId = player.id;
  return {
    sim, state, bus, player,
    charges: sim.registry.get('impulseCharges'),
    minesSys: sim.registry.get('mines'),
  };
}

function tickSystem(t, n = 1) {
  for (let i = 0; i < n; i++) {
    t.state.tick += 1;
    t.state.simTime += SIM_DT;
    t.charges.update(SIM_DT, t.state);
  }
}

test('zero detonator darts: the fuse tick performs no ship-like walk', () => {
  const t = boot(7101);
  for (let i = 0; i < 30; i++) {
    t.sim.spawn({
      type: 'ship', team: 1, pos: { x: 1000 + i * 40, z: 300 }, radius: 10,
      hull: 80, hullMax: 80, shield: 0, armorHp: 0, data: {},
    });
  }
  // Reconcile the index the way a core tick does, then measure manual fuse ticks.
  t.sim.runTicks(2);
  assert.deepEqual(queryTagged(t.state, DETONATOR_TAG), [], 'no dart is on the census');
  const detonations = [];
  t.bus.on('detonator:detonated', (p) => detonations.push(p));
  const walksBefore = entityListWalkCount();
  tickSystem(t, 10);
  assert.equal(entityListWalkCount(), walksBefore,
    'ten fuse ticks with zero darts visited zero hulls (no entity-list walk)');
  assert.equal(detonations.length, 0);
});

test('a live dart stays on the census across save:loaded and still pops on proximity', () => {
  const t = boot(7102);
  const dart = t.sim.spawn({
    type: 'ship', team: 1, pos: { x: 900, z: 0 }, radius: 10, mass: 20,
    hull: 34, hullMax: 34, shield: 0, armorHp: 0,
    data: { detonator: { ...DART_DEF.detonator } },
  });
  t.sim.runTicks(1);
  assert.ok(queryTagged(t.state, DETONATOR_TAG).includes(dart), 'the spawn put the dart on the census');

  const detonations = [];
  t.bus.on('detonator:detonated', (p) => detonations.push(p));
  tickSystem(t, 2);
  assert.equal(detonations.length, 0, 'a dart far from any hostile stays quiet');

  t.bus.emit('save:loaded', {});
  assert.ok(queryTagged(t.state, DETONATOR_TAG).includes(dart),
    'the dart is still on the census after the load boundary');

  dart.pos.x = 30; // the player (team 0) is now inside the 56 WU fuse ring
  tickSystem(t, 1);
  assert.equal(detonations.length, 1, 'the restored dart pops on its ring');
  assert.equal(detonations[0].entityId, dart.id);
  assert.equal(detonations[0].trigger, 'proximity');
  tickSystem(t, 3);
  assert.equal(detonations.length, 1, 'exactly one pop, never a second from the spent fuse');
});

test('mine fuse: nearest-wins matches the old lane walk on a 50-hull fixture (exact tie included)', () => {
  const t = boot(7103);
  const owner = t.sim.spawn({
    type: 'ship', team: 1, pos: { x: 212, z: 0 }, radius: 14,
    hull: 100, hullMax: 100, shield: 0, armorHp: 0, data: {},
  });
  const mine = t.minesSys.placeMine({
    ownerId: owner.id, pos: { x: 200, z: 0 }, team: 1, armDelayS: 0, telegraph: false,
  });
  assert.ok(mine, 'the mine placed');
  assert.equal(mine.data.armed, true);

  // 50 hulls around the mine: teammates and the owner sit closest but are IFF-excluded,
  // fillers ring outside the 55 WU trigger disc, and two eligible hostiles tie at exactly
  // 30 WU — the earlier-spawned (lower id) hull is the old walk's winner.
  t.sim.spawn({ type: 'ship', team: 1, pos: { x: 210, z: 0 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  const tieA = t.sim.spawn({ type: 'ship', team: 2, pos: { x: 230, z: 0 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  const tieB = t.sim.spawn({ type: 'drone', team: 2, pos: { x: 200, z: 30 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  const farther = t.sim.spawn({ type: 'ship', team: 2, pos: { x: 200, z: -45 }, radius: 10, hull: 80, hullMax: 80, data: {} });
  assert.ok(tieA.id < tieB.id, 'fixture sanity: the tie pair spawns in id order');
  for (let i = 0; i < 43; i++) {
    const angle = (i / 43) * Math.PI * 2;
    t.sim.spawn({
      type: i % 2 ? 'drone' : 'ship', team: 2,
      pos: { x: 200 + Math.cos(angle) * (90 + i * 7), z: Math.sin(angle) * (90 + i * 7) },
      radius: 10, hull: 80, hullMax: 80, data: {},
    });
  }

  // The old walk, replayed as an oracle over the live list in lane order.
  let expected = null;
  let expectedDistance = Infinity;
  for (const e of t.state.entityList) {
    if (!e || !e.alive || e.id === mine.id || (e.type !== 'ship' && e.type !== 'drone')) continue;
    if (e.id === owner.id) continue;
    if (e.team != null && e.team === mine.team
      && !npcCrossfireAdmits(t.state, owner, e, { kind: 'mine', id: mine.id })) continue;
    const distance = Math.hypot(e.pos.x - mine.pos.x, e.pos.z - mine.pos.z);
    if (distance > mine.data.triggerRadius) continue;
    if (distance < expectedDistance) { expectedDistance = distance; expected = e; }
  }
  assert.equal(expected.id, tieA.id, 'oracle sanity: the tied earlier hull wins the old walk');
  assert.ok(farther.id > tieB.id);

  const triggered = [];
  t.bus.on('mines:triggered', (p) => triggered.push(p));
  t.minesSys.update(SIM_DT, t.state);
  assert.equal(triggered.length, 1, 'the mine trips exactly once');
  assert.equal(triggered[0].targetId, expected.id,
    'the radius-query fuse picks the same nearest hull as the old walk');
  assert.equal(mine.alive, false);
});
