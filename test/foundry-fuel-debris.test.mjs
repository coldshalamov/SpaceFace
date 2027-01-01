// The staged Foundry's blown fuel wall leaves three real steel chunks on the yard floor, clear of the rail and
// pilot, lying there into round 4 and cleared safely after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isThrowableRock } from '../src/combat/masslinePayload.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { foundryHallFieldSpot, foundryHallOnFreightStrip } from '../src/data/foundryHall.js';
import { FOUNDRY_WALLS } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { FOUNDRY_FUEL_DEBRIS } from '../src/systems/foundryLevel.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { DT, bootFoundrySwarm } from './helpers/foundryHallRuntime.mjs';

const FUEL = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');

async function boot(t, startWave = 3) {
  const game = await bootFoundrySwarm({ startWave, request: { foundryStages: 4 } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  const level = runtime.getSystem('survivalArena').foundryLevel;
  player.hull = player.hullMax = 1e6;
  const put = (x, z) => {
    Object.assign(player.pos, { x: hall.at.x + x, z: hall.at.z + z });
    Object.assign(player.vel, { x: 0, z: 0 });
    if (player.prevPos) Object.assign(player.prevPos, player.pos);
    (player.flags ??= {}).noInterp = true;
    runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  const step = (n = 1) => { for (let i = 0; i < n; i++) runtime.step(DT); };
  const chunks = () => state.entityList.filter((e) => e.alive !== false && e.data?.fuelWallDebris === true);
  const local = (body) => ({ x: body.pos.x - hall.at.x, z: body.pos.z - hall.at.z });
  step(2);
  return { ...game, hall, level, put, step, chunks, local };
}

test('the blown fuel wall leaves three throwable steel chunks beside it, clear of the rail and pilot', async (t) => {
  const h = await boot(t);
  const { hall, level, player, put, step, chunks, local } = h;
  assert.equal(level.stage()?.id, 'hot_potato');
  assert.equal(level.wallState('fuel_wall'), 'live');
  const [firstSeat] = FOUNDRY_FUEL_DEBRIS.seats;
  put(firstSeat.x, firstSeat.z);
  assert.ok(level.openWall('fuel_wall', 'body', { hitX: hall.at.x - 616, hitZ: hall.at.z + 790, byPilot: true }));
  const got = chunks();
  assert.equal(got.length, FOUNDRY_FUEL_DEBRIS.count);
  const playerRadius = Number.isFinite(player.radius) ? player.radius : 10;
  for (const body of got) {
    assert.equal(body.type, 'wreck');
    assert.equal(resolvePhysicsBodySpec(body).dynamic, true);
    assert.ok(body.collides && body.mass > 0 && body.radius > 0);
    assert.equal(body.data.masslineTetherable, true);
    assert.equal(body.data.majorDebris, true);
    assert.ok(isThrowableRock(body), 'light enough for the Rope');
    const { x, z } = local(body);
    assert.ok(x < FUEL.x - 24 && FUEL.x - x < 180, `by the fallen wall: x ${x}`);
    assert.ok(z > FUEL.z - FUEL.half && z < FUEL.z + FUEL.half, `along the wall: z ${z}`);
    assert.ok(foundryHallFieldSpot(hall, body.pos.x, body.pos.z, body.radius), `on open floor: ${x},${z}`);
    assert.ok(!foundryHallOnFreightStrip(hall, body.pos.z, body.radius), `off the rail: z ${z}`);
    assert.ok(Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z) >= body.radius + playerRadius + 32,
      `clear of the pilot: ${x},${z}`);
  }
  assert.equal(new Set(got.map((body) => body.id)).size, 3);
  step(10);
  assert.deepEqual(chunks().map((body) => body.id).sort(), got.map((body) => body.id).sort(), 'they stay alive');
  for (const body of chunks()) {
    assert.ok(foundryHallFieldSpot(hall, body.pos.x, body.pos.z, body.radius), 'still on open floor');
    assert.ok(!foundryHallOnFreightStrip(hall, body.pos.z, body.radius), 'still off the rail');
  }
  assert.equal(level.openWall('fuel_wall', 'body'), false);
  step(2);
  assert.equal(chunks().length, 3, 'only once');
});

test('the chunks lie there into round 4 and clear away only when unseen', async (t) => {
  const h = await boot(t);
  const { state, bus, level, put, step, chunks } = h;
  put(1000, 0);
  assert.ok(level.openWall('fuel_wall', 'body', { byPilot: true }));
  step(2);
  assert.equal(chunks().length, 3);
  bus.emit('run:waveCleared', { wave: 3, runToken: state.run.retireToken });
  step(2);
  assert.equal(chunks().length, 3, 'the chunks survive the room they came from');
  state.run.wave = 4;
  bus.emit('run:wavePlanned', { wave: 4, plan: planWave({ seed: state.run.seed, arenaId: state.run.arenaId, wave: 4, ruleset: 'swarm' }) });
  step(2);
  assert.equal(state.run.wave, 4);
  assert.equal(chunks().length, 3, 'still lying by the wall in round 4');
  put(-700, 650);
  step(3);
  bus.emit('run:waveCleared', { wave: 4, runToken: state.run.retireToken });
  step(3);
  assert.equal(chunks().length, 3, 'not taken from under the pilot\'s eyes');
  put(1000, 0);
  step(3);
  assert.equal(chunks().length, 0, 'gone once he cannot see them');
});
