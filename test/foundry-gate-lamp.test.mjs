// The gate lamp of the Foundry level's first stage: in the real game with real physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { readRecentImpulseProvenance, recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { isTumbling } from '../src/combat/tumbleStatus.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { FOUNDRY_HALL_START } from '../src/data/foundryHall.js';
import { FOUNDRY_SPILL_CRATE } from '../src/data/foundryArenaPlan.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { OUT_OF_SIGHT_WU } from '../src/systems/foundryEndings.js';
import { FOUNDRY_GATE_LAMP } from '../src/systems/foundryGateLamp.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

async function boot(t, { startWave = 1, foundryStages = 4, ...options } = {}) {
  const game = await bootFoundrySwarm({ startWave, ...options, request: { foundryStages } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  const rung = [], cleared = [];
  bus.on('foundry:gateRung', (p) => rung.push({ ...p }));
  bus.on('run:waveCleared', (p) => cleared.push(p.wave));
  const lamps = () => state.entityList.filter((e) => e.alive !== false && e.data?.propRole === 'gate_lamp');
  const ships = () => state.entityList.filter((e) => e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival');
  const put = (body, x, z, vx = 0, vz = 0) => {
    Object.assign(body.pos, { x, z });
    Object.assign(body.vel, { x: vx, z: vz });
    if (body.prevPos) Object.assign(body.prevPos, body.pos);
    (body.flags ??= {}).noInterp = true;
    if (body === player) runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { if (player.alive) player.hull = player.hullMax; runtime.step(DT); if (each?.(i) === true) return; } };
  /** A real shot at a body, from where the shooter is. */
  const shoot = (shooter, target) => {
    const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
    runtime.getSystem('weapons')._spawnProjectile(shooter, { ...def, defId: def.id }, def,
      Math.atan2(target.pos.z - shooter.pos.z, target.pos.x - shooter.pos.x), null, false, state, { muzzle: { x: shooter.pos.x, z: shooter.pos.z } });
  };
  const sink = (target, damage = 9e5) => runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: target.id, origin: { kind: 'charge', id: 'test' },
    packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { ...target.pos } }) });
  /** All ten Wasps are here at once, long before the last of them was due. */
  const allCome = () => { step(60 * 5, () => ships().length === 10); assert.equal(ships().length, 10); };
  return { ...game, hall, rung, cleared, lamps, ships, put, step, shoot, sink, allCome };
}

test('stage 1 has one gate lamp, beside the door and clear of everything; no other round and no plain run has one', async (t) => {
  const h = await boot(t);
  const [lamp, ...more] = h.lamps();
  assert.equal(more.length, 0);
  assert.ok(Math.hypot(lamp.pos.x - h.hall.at.x - FOUNDRY_GATE_LAMP.x, lamp.pos.z - h.hall.at.z - FOUNDRY_GATE_LAMP.z) < 1, 'it stands where it was put');
  for (const body of h.state.entityList) {
    if (body === lamp || body.alive === false || !body.collides) continue;
    const box = body.data?.foundryHallBox;
    const gap = box
      ? Math.hypot(Math.max(0, Math.abs(body.pos.x - lamp.pos.x) - box.hx), Math.max(0, Math.abs(body.pos.z - lamp.pos.z) - box.hz))
      : Math.hypot(body.pos.x - lamp.pos.x, body.pos.z - lamp.pos.z) - body.radius;
    if (body.type !== 'ship') assert.ok(gap > lamp.radius, `${body.data?.roomToyId ?? body.type} is ${gap} away`);
  }
  assert.ok(Math.hypot(lamp.pos.x - h.player.pos.x, lamp.pos.z - h.player.pos.z)
    > 2 * Math.hypot(FOUNDRY_SPILL_CRATE.x, FOUNDRY_SPILL_CRATE.z - FOUNDRY_HALL_START.z), 'the crate is by far the nearer thing to rope');
  h.step(120);
  assert.equal(h.rung.length, 0, 'it does not ring by itself');
  const drawn = createVisualFactory().build(lamp);
  assert.ok(!drawn.userData.visualBuildFailed);
  assert.ok(drawn.getObjectByName('RouteBuoy_optic'), 'it is drawn as the lane buoy, lamp and all');
  assert.equal((await boot(t, { startWave: 2 })).lamps().length, 0);
  assert.equal((await boot(t, { foundryStages: 0 })).lamps().length, 0);
});

test('the pilot rams the lamp: it rings once, all ten Wasps come, and the round still ends', async (t) => {
  const h = await boot(t);
  const [lamp] = h.lamps();
  h.put(h.player, lamp.pos.x, lamp.pos.z + 70, 0, -70);
  h.step(90, () => { steer(h.state, h.player, 0, -1); return h.rung.length > 0; });
  assert.deepEqual(h.rung.map(({ stageId, wave }) => [stageId, wave]), [['ten_wasps', 1]]);
  Object.assign(h.state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  h.allCome();
  h.put(h.player, lamp.pos.x, lamp.pos.z + 70);
  h.shoot(h.player, lamp);
  h.step(30);
  assert.equal(h.rung.length, 1, 'once is all');
  h.step(600, () => { h.ships().forEach((ship) => h.sink(ship)); return h.cleared.length > 0; });
  assert.deepEqual(h.cleared, [1]);
});

test('a shot of his rings it, and nothing that the pack does to it', async (t) => {
  const h = await boot(t);
  const [lamp] = h.lamps();
  h.step(60 * 4, () => h.ships().length > 0);
  const [wasp] = h.ships();
  const still = () => lamp.pos.x + lamp.pos.z;
  let was = still();
  h.put(wasp, lamp.pos.x + 20, lamp.pos.z + 80);
  h.shoot(wasp, lamp);
  h.step(30);
  assert.notEqual(still(), was, 'a Wasp has hit it');
  was = still();
  for (let i = 0; i < 3; i++) { h.put(wasp, lamp.pos.x, lamp.pos.z + 45, 0, -90); h.step(40); }
  assert.ok(Math.abs(still() - was) > 5, 'and shoved it');
  assert.equal(h.rung.length, 0);
  // One that he kicked earlier is no more his than the rest, once it flies itself again.
  const his = (body) => readRecentImpulseProvenance(body, h.state.tick, undefined, true)?.actorId === h.player.id;
  wasp.hull = wasp.hullMax = 1e6;
  was = still();
  for (let i = 0; i < 3; i++) {
    recordImpulseProvenance(wasp, { actorId: h.player.id, weaponId: 'wpn_concussion_cannon_m', tag: 'pilot_kick', appliedTick: h.state.tick, magnitude: 400 });
    h.put(wasp, lamp.pos.x, lamp.pos.z + 45, 0, -200);
    h.step(12);
    assert.equal(his(wasp), true);
    assert.equal(isTumbling(h.state, wasp), false);
  }
  assert.ok(Math.abs(still() - was) > 5, 'it has shoved the lamp too');
  assert.equal(h.rung.length, 0);
  h.put(wasp, lamp.pos.x + 300, lamp.pos.z);
  h.put(lamp, h.hall.at.x + FOUNDRY_GATE_LAMP.x, h.hall.at.z + FOUNDRY_GATE_LAMP.z);
  // From the way out of the hall: the crucible stands on its other side.
  h.put(h.player, lamp.pos.x + 80, lamp.pos.z - 50);
  h.shoot(h.player, lamp);
  h.step(30, () => h.rung.length > 0);
  assert.equal(h.rung.length, 1);
  h.allCome();
});

test('the Rope rings it, and so does the crate thrown at it', async (t) => {
  const h = await boot(t);
  const [lamp] = h.lamps();
  h.put(h.player, lamp.pos.x + 90, lamp.pos.z - 60);
  h.player.rot = Math.atan2(60, -90);
  h.step(240, (i) => {
    h.state.input.aimAngle = Math.atan2(lamp.pos.z - h.player.pos.z, lamp.pos.x - h.player.pos.x);
    h.state.input.aimWorld = { x: lamp.pos.x, z: lamp.pos.z };
    h.state.input.actions.tetherFire = i % 60 === 10 && !h.state.player.tether?.active;
    return h.rung.length > 0;
  });
  assert.equal(h.state.player.tether?.targetId, lamp.id);
  assert.equal(h.rung.length, 1);

  const g = await boot(t);
  const [post] = g.lamps();
  const crate = g.state.entityList.find((e) => e.data?.propRole === 'spill_crate');
  g.put(crate, post.pos.x, post.pos.z + 70, 0, -120);
  crate.data.thrownByPlayerUntil = g.state.simTime + 4;
  g.step(90, () => g.rung.length > 0);
  assert.equal(g.rung.length, 1);
});

/** Round 1 won with the pilot standing where he can see the lamp and the crate. */
async function won(t, options) {
  const h = await boot(t, options);
  const loose = () => h.state.entityList.filter((e) => e.alive !== false && ['gate_lamp', 'spill_crate'].includes(e.data?.propRole));
  const seen = loose();
  h.put(h.player, h.hall.at.x - 150, h.hall.at.z + 200);
  h.step(60 * 40, () => { steer(h.state, h.player, 0, h.player.pos.z > h.hall.at.z + 200 ? -1 : 1); h.ships().forEach((ship) => h.sink(ship)); return h.cleared.length > 0; });
  assert.deepEqual(h.cleared, [1]);
  Object.assign(h.state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  const away = (body) => Math.hypot(body.pos.x - h.player.pos.x, body.pos.z - h.player.pos.z);
  return { ...h, loose, seen, away };
}

test('the lamp and the crate outlast their round until the pilot cannot see them, and the lamp is dumb', async (t) => {
  const h = await won(t);
  const { state, player, rung, seen, bus } = h;
  const rings = rung.length;
  assert.equal(seen.length, 2);
  h.step(30);
  for (const body of seen) {
    assert.ok(h.away(body) < OUT_OF_SIGHT_WU);
    assert.equal(body.alive, true, `${body.data.propRole} is still there`);
  }
  // On into round 2, where he shoots the lamp and bumps it.
  h.step(60 * 20, () => {
    if (state.run.phase === 'draft') {
      if (state.run.pilot?.offer) bus.emit('run:pilotCardRequested', { index: 0 });
      else bus.emit('run:breathEndRequested', { wave: 1, runToken: state.run.retireToken });
    }
    return state.run.wave === 2 && state.run.phase === 'active';
  });
  assert.equal(state.run.phase, 'active');
  const [lamp] = h.lamps();
  assert.equal(lamp, seen.find((body) => body.data.propRole === 'gate_lamp'));
  h.put(player, lamp.pos.x + 80, lamp.pos.z - 50);
  h.shoot(player, lamp);
  h.step(30);
  const was = { ...lamp.pos };
  h.put(player, lamp.pos.x + 36, lamp.pos.z, -60, 0);
  player.rot = Math.PI;
  h.step(60, () => { steer(state, player, -1, 0); });
  assert.ok(Math.hypot(lamp.pos.x - was.x, lamp.pos.z - was.z) > 5, 'he has shoved it');
  assert.equal(rung.length, rings, 'it calls nobody after its round');
  // Then he leaves them behind, and only then are they gone.
  h.put(player, h.hall.at.x + 700, h.hall.at.z + 800);
  for (const body of seen) assert.ok(h.away(body) > OUT_OF_SIGHT_WU);
  h.step(3);
  assert.deepEqual(h.loose(), []);
});

test('the crate on his Rope stays with him after the round however far he takes it', async (t) => {
  const h = await won(t);
  const crate = h.seen.find((body) => body.data.propRole === 'spill_crate');
  Object.assign(h.state.player.tether, { active: true, targetId: crate.id });
  h.put(h.player, h.hall.at.x + 700, h.hall.at.z + 800);
  h.state.player.tether.active = true;
  h.runtime.getSystem('survivalArena').foundryLevel.update(h.state);
  assert.ok(h.away(crate) > OUT_OF_SIGHT_WU);
  assert.equal(h.state.entities.get(crate.id), crate);
  Object.assign(h.state.player.tether, { active: false, targetId: null });
  h.step(3);
  assert.notEqual(h.state.entities.get(crate.id), crate, 'and once he has let go of it out there it is cleared away');
});

test('what was left lying goes with the run, and a plain run clears its crate at once as before', async (t) => {
  const h = await won(t);
  h.step(5);
  assert.equal(h.loose().length, 2);
  h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  h.step(30);
  assert.deepEqual(h.seen.filter((body) => h.state.entities.get(body.id) === body && body.alive !== false), []);
  const plain = await won(t, { foundryStages: 0 });
  assert.deepEqual(plain.seen.map((body) => body.data.propRole), ['spill_crate']);
  assert.deepEqual(plain.loose(), []);
});
