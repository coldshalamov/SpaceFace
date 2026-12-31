// The Bell and a held rock are covered through their real systems. Here arrange
// simultaneous crossings and a piercing shot too close together to fly by hand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DT, L, open, room, shoot, spawn } from './sim.mjs';
import { createPanelShotPass } from '../../src/combat/battleShieldShots.js';
import { makePanel, panelBounds } from '../../src/combat/pylonShieldGeometry.js';
import { PYLON_STATES } from '../../src/data/shieldPylons.js';

function lane() {
  const world = room(open(), { at: [0, 0] });
  world.h[L.H_ON] = 1;
  world.f[L.F_DT] = DT;
  const origin = { x: 64301.125, z: -86100.25 };
  const state = { playerId: 1, tick: 13, entities: new Map([[1, { id: 1, alive: true, team: 0 }]]),
    shieldPylons: { schemaVersion: 1, pairs: [], inbox: [], blocking: 0 } };
  const mirror = state.shieldPylons;
  const pass = createPanelShotPass(state);
  function wall(x, energy) {
    const panel = makePanel(origin.x + x, origin.z - 42, origin.x + x, origin.z + 42, 3);
    function end() {
      const id = state.entities.size + 1;
      state.entities.set(id, { id, alive: true, occupantGeneration: 7 });
      return { id, life: 7 };
    }
    const pair = { id: mirror.blocking++, ownerId: 1, state: PYLON_STATES.ACTIVE, a: end(), b: end(),
      panel, bounds: panelBounds(panel), energy, pending: 0 };
    mirror.pairs.push(pair);
    return pair;
  }
  const bolt = opts => shoot(world, { X: 150, Z: 0, VX: -180 / DT, VZ: 0, R: 2, LIFE: 2, DAMAGE: 9, TEAM: 1, ...opts });
  function fly() {
    world.call.grid();
    pass({ origin, world });
    const hits = [];
    world.drain((type, slot, gen, _x, _z, target) => {
      if (type === L.E_SHOTHIT) hits.push([slot, gen, target]);
    });
    return hits;
  }
  return { world, mirror, wall, bolt, fly };
}

test('a simultaneous volley breaks the nearer wall, then the farther wall, then reaches the pilot', () => {
  const { world, mirror, wall, bolt, fly } = lane();
  const rear = wall(40, 8), front = wall(80, 8);
  for (const i of [1, 2, 3]) bolt({ SHOOTER: i, SHOOTER_GEN: 7 });
  // The last bolt takes index zero after a hit. It gets a fresh sweep and
  // cannot be charged against the spent panel or inherit the first verdict.
  assert.deepEqual(fly(), [[1, 7, 0]]);
  assert.equal(world.h[L.H_QN], 0);
  assert.deepEqual(mirror.inbox.map(e => [e.pairId, e.sourceId, e.amount]),
    [[front.id, 'light:0:7', 9], [rear.id, 'light:2:7', 9]]);
});

test('the shield stops a piercing bolt after its first victim and before its second', () => {
  const { world, mirror, wall, bolt, fly } = lane();
  wall(65, 50);
  const a = spawn(world, 105, 0), b = spawn(world, 29, 0);
  world.mark.TEAM[a] = world.mark.TEAM[b] = 0;
  const before = [world.body.HULL[a], world.body.HULL[b]];
  bolt({ PIERCE: 2 });
  assert.deepEqual(fly(), []);
  assert.ok(world.body.HULL[a] < before[0]);
  assert.equal(world.body.HULL[b], before[1]);
  assert.equal(mirror.inbox.length, 1);
  assert.equal(world.h[L.H_QN], 0);
});

test('a short lifetime, a miss and an airborne lob never spend a panel or fly twice', () => {
  const { world, mirror, wall, bolt, fly } = lane();
  wall(70, 50);
  bolt({ LIFE: DT / 5 });
  bolt({ Z: 52 });
  bolt({ STYLE: 2, TX: -240, TZ: 0, SPAN: 2 });
  assert.deepEqual(fly(), []);
  assert.equal(world.h[L.H_QN], 2);
  assert.equal(mirror.inbox.length, 0);
  for (const i of [0, 1]) assert.ok(Math.abs(world.shot.Q_LIFE[i] - (2 - DT)) < 1e-5);
});
