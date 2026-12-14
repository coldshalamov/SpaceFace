import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { BRACKET as C } from '../src/data/bracket.js';
import { bracket } from '../src/systems/bracket.js';
import { createRuckusFixture } from '../tools/ruckus/labRuntime.js';

async function court(t) {
  const sim = createSimulation({ seed: 21, systems: [bracket, physics] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.run.kind = 'adventure';
  state.world.currentSectorId = C.sectorId;
  const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, radius: 4, mass: 18, hull: 100, hullMax: 100,
    pos: { x: C.anchor.x, z: C.anchor.z + 70 },
    physicsBody: { dynamic: true, shape: 'ball', radius: 4, mass: 18, material: 'ship', useMeasuredSkin: false,
      contact: { linearDamping: 0, angularDamping: 0 } } });
  state.playerId = player.id;
  const system = registry.get('bracket'), world = registry.get('physics');
  t.after(() => { world._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.ok(await world.prepareBackend(state));
  sim.step();
  bus.emit('scan:pulse', { source: 'player-scanner', scannerId: player.id, seq: 1,
    pos: { x: player.pos.x, z: player.pos.z }, radius: 300 });
  sim.runTicks(Math.ceil(C.serveSeconds / SIM_DT) + 2);
  const ball = system._entity('ball');
  assert.ok(ball);
  // Seat the shot once. From here the solver carries the ball all the way to the goal or keeper.
  function strike(x, z, vx, vz) {
    const lead = 12 / Math.hypot(vx, vz);
    ball.pos.set(C.anchor.x + x, 0, C.anchor.z + z);
    player.pos.set(ball.pos.x - vx * lead, 0, ball.pos.z - vz * lead);
    player.vel.set(vx, 0, vz);
    world._sg02.resyncEntityPose(ball);
    world._sg02.resyncEntityPose(player);
  }
  return { sim, bus, system, ball, strike };
}

test('a ship sends the scrapball off the bumper and through the goal for one bank', async t => {
  const { sim, bus, system, ball, strike } = await court(t);
  const banks = [], shots = [];
  bus.on('bracket:bank', p => banks.push(p));
  bus.on('bracket:shotResolved', p => shots.push(p));
  // Aim at the inside face of the right bumper, then across the open side of the goal.
  strike(C.bumperX - C.bumperRadius - C.ballRadius - 6, C.bumperZ + 10, 30, -50);
  sim.runTicks(60 * 4);
  assert.ok(system._touchAt > 0);
  assert.equal(banks.length, 1);
  assert.equal(banks[0].ballId, ball.id);
  assert.equal(banks[0].bumperId, system._ids['bumper-right']);
  assert.deepEqual(shots, [{ round: 1, goal: true, bank: true, score: 1 }]);
});

test('the keeper can call a save on a ship-launched shot', async t => {
  const { sim, bus, system, strike } = await court(t);
  const saves = [], lines = [];
  bus.on('bracket:save', p => saves.push(p.keeperId));
  bus.on('bracket:voice', p => lines.push(p.key));
  sim.runTicks(60 * 4); // let the opening line finish
  strike(0, C.serveZ, 0, -45);
  sim.runTicks(60 * 3);
  assert.deepEqual(saves, [system._ids.keeper]);
  assert.deepEqual(lines, ['save']);
});

test('Ruckus measures a ship throw from the core at impact, even away from home', async t => {
  const f = await createRuckusFixture(null, { brake: false });
  t.after(() => f.destroy());
  f.scan();
  const core = f.core();
  core.pos.z += 40;
  f.player.pos.set(core.pos.x - 18, 0, core.pos.z);
  f.player.vel.set(55, 0, 0);
  f.owner.resyncEntityPose(core);
  f.owner.resyncEntityPose(f.player);
  const origin = { ...f.system._origin };
  for (let i = 0; i < 30 && f.system._touchedAt < 0; i++) f.step();
  assert.equal(f.system._touchedAt, f.state.simTime);
  assert.notDeepEqual(f.system._origin, origin);
  assert.deepEqual(f.system._origin, { x: core.pos.x, z: core.pos.z });
  f.run(2);
  assert.equal(f.system._phase, 'chase');
});
