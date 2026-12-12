import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { telekinesis } from '../src/systems/telekinesis.js';

function setup(t) {
  const sim = createSimulation({ seed: 42, systems: [telekinesis] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = { ...state.run, ruleset: SWARM_RULESET,
    pilot: { nodes: ['conjurer_wide_mind'], points: {}, level: 5 } };
  state.playerId = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, team: 0, mass: 100,
    collides: true, radius: 10, hull: 200, hullMax: 200, data: {} }).id;
  const spawn = (x, z, vz = 0, radius = 3, fixed = false) => {
    const mass = fixed ? 5000 : 16;
    return sim.spawn({ type: 'asteroid', pos: { x, z }, vel: { x: 0, z: vz },
      mass, radius, hull: 100, hullMax: 100, collides: true, data: {},
      physicsBody: { schemaVersion: 1, dynamic: !fixed, mass, radius, inertiaY: mass * radius ** 2,
        shape: 'ball', material: 'rock', ccd: true } });
  };
  const edge = (...edges) => {
    state.tick++;
    state.simTime += SIM_DT;
    state.input.telekinesisEdges = edges;
    sim.registry.get('telekinesis').update(SIM_DT, state);
  };
  const box = ({ pos: { x, z } }, halfWidth = 8) => edge(
    { kind: 'right', pressed: true, x: x - halfWidth, z: z - 7 },
    { kind: 'right', pressed: false, x: x + halfWidth, z: z + 7 });
  const release = () => edge({ kind: 'left', pressed: true, x: 0, z: 0 },
    { kind: 'left', pressed: false, x: 100, z: 0 });
  return { state, bus, spawn, box, release };
}

test('six boxes hold their lanes through the native solver: only the outer four strike the jambs', async t => {
  const { state, spawn, box, release } = setup(t);
  const offsets = [-52, -32, -11, 11, 32, 52];
  const row = offsets.map((z, i) => spawn(80 + i % 3 * 12, z, i % 2 ? 6 : -6));
  const bottom = spawn(210, -42, 0, 17, true);
  const top = spawn(210, 42, 0, 17, true);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(state.entityList);
  for (let i = 5; i >= 0; i--) box(row[i], 7 + i);
  release();
  const { lastCast, readyAt } = state.player.telekinesis;
  assert.equal(lastCast.boxes.length, 6);
  assert.deepEqual(lastCast.ids, [2, 5, 1, 4, 0, 3].map(i => row[i].id), 'front first, then stable IDs');
  assert.ok(readyAt > state.simTime);
  const hits = new Map();
  for (let tick = 1; tick < 100 && row[2].pos.x < 240; tick++) {
    owner.step(SIM_DT, state.tick + tick);
    if (tick === 1) for (const rock of row) assert.ok(Math.abs(rock.vel.z) < 0.001);
    for (const event of owner.drainContactImpacts()) {
      for (const jamb of [bottom, top]) {
        if (event.aId === jamb.id) hits.set(event.bId, jamb.id);
        if (event.bId === jamb.id) hits.set(event.aId, jamb.id);
      }
    }
  }
  assert.deepEqual(row.map(rock => hits.get(rock.id)), [bottom.id, bottom.id, undefined, undefined, top.id, top.id]);
  for (const i of [2, 3]) {
    assert.ok(row[i].pos.x > 215, 'cleared the opening');
    assert.ok(Math.abs(row[i].pos.z - offsets[i]) < 0.01);
  }
});

test('a clear throw crosses the pilot along its own lane, a near wall keeps the live start', t => {
  const { spawn, box, release } = setup(t);
  const clear = spawn(-64, 10);
  const blocked = spawn(-64, -10);
  spawn(-34, -10, 0, 6, true);
  box(clear); box(blocked); release();
  assert.equal(clear.pos.z, 10);
  assert.ok(clear.pos.x > 0 && Math.hypot(clear.pos.x, clear.pos.z) > 13);
  assert.equal(blocked.pos.x, -64);
  assert.ok(consumePhysicsCommand(blocked), 'the near wall still receives the shot');
});

test('an obstructed exit refuses the shot without charging or pushing into the pilot', t => {
  const { state, bus, spawn, box, release } = setup(t);
  const rock = spawn(-64, 0);
  spawn(21, 0, 0, 6, true);
  const refused = [];
  bus.on('telekinesis:refused', e => refused.push(e.reason));
  box(rock); release();
  assert.deepEqual(refused, ['blocked_exit']);
  assert.equal(rock.pos.x, -64);
  assert.equal(consumePhysicsCommand(rock), null);
  assert.equal(state.player.telekinesis.readyAt, 0);
});

test('a recycled occupant in a caught box inherits neither command nor charge', t => {
  const { state, spawn, box, release } = setup(t);
  const rock = spawn(80, 0);
  box(rock);
  rock.occupantGeneration++;
  release();
  assert.deepEqual(state.player.telekinesis.lastCast.ids, []);
  assert.equal(consumePhysicsCommand(rock), null);
  assert.equal(state.player.telekinesis.readyAt, 0);
});
