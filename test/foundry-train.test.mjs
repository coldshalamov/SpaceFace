// The staged Foundry's one train, in the real game with real physics: it stands where the stage says, through
// clears and set-ups, hurts nobody while it stands, and once it is let out it is the pilot's weapon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGES, FOUNDRY_TRAIN, FOUNDRY_WALLS, foundryTrainPlace } from '../src/data/foundryStages.js';
import { FOUNDRY_FREIGHT_LANE_Z } from '../src/data/foundryHall.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { swarmKillClass } from '../src/systems/survivalRewards.js';
import { FREIGHT_CONTAINER_RADIUS, FREIGHT_PLAYER_HULL_FRACTION, FREIGHT_TRAIN_SPACING_WU, FREIGHT_STRING_COUNT, FREIGHT_TRAIN_ACCEL,
  FREIGHT_TRAIN_HOLD_S, FREIGHT_TRAIN_WARN_S, freightTrainRun } from '../src/systems/freightLane.js';
import { FOUNDRY_TRAIN_LEAVES_S } from '../src/systems/foundryEndings.js';
import { FOUNDRY_DOOR_FALL_S, FOUNDRY_DOOR_HOLD_S } from '../src/render/arenaSets/foundryOpenings.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const LEVEL = { through: 14 };
const TOLD = ['freight:train', 'freight:warning', 'freight:departed', 'freight:contact', 'alert', 'audio:cue', 'entity:killed',
  'run:awardRequested', 'run:waveCleared', 'run:wavePlanned'];

async function boot(t, startWave, stages = 8, hullId = 'ship_hornet') {
  const game = await bootFoundrySwarm({ hullId, startWave, request: { foundryStages: stages } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const heard = Object.fromEntries(TOLD.map((name) => [name, []]));
  for (const name of TOLD) bus.on(name, (p) => heard[name].push({ ...p, tick: state.tick }));
  const hall = activeFoundryHall(state);
  const at = (x, z = FOUNDRY_FREIGHT_LANE_Z) => ({ x: hall.at.x + x, z: hall.at.z + z });
  const cars = () => state.entityList.filter((e) => e.alive !== false && e.type === 'container').sort((a, b) => a.data.freightIndex - b.data.freightIndex);
  const enemies = () => state.entityList.filter((e) => e.alive !== false && e.type === 'ship' && e.id !== player.id && e.data?.runCohort === 'survival');
  /** The pilot is out of it unless a case says otherwise. */
  const put = (body, x, z, vel = { x: 0, z: 0 }) => {
    Object.assign(body.pos, at(x, z)); Object.assign(body.vel, vel);
    body.prevPos && Object.assign(body.prevPos, body.pos);
    (body.flags ??= {}).noInterp = true;
    runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { runtime.step(DT); each?.(); } };
  const spawn = (type, x, z) => {
    const spec = makeEnemySpawnSpec(type, 1, at(x, z));
    return runtime.spawn({ ...spec, data: { ...spec.data, runCohort: 'survival', runWave: state.run.wave } });
  };
  /** Shoot the round empty, take the break's first offer and go on until the next round is being fought. */
  const winRound = (each) => {
    const { kernel } = runtime.getSystem('combat');
    for (let i = 0; i < 60 * 60 && !(heard['run:wavePlanned'].length && state.run.phase === 'active'); i++) {
      const { run } = state;
      player.hull = player.hullMax;
      if (run.phase === 'active' && i % 4 === 0) for (const ship of enemies()) {
        kernel.routeDamage({ attackerId: player.id, targetId: ship.id, origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
          packet: scalarHitToDamagePacket({ damage: 9000, damageType: 'kinetic', pos: { ...ship.pos } }) });
      }
      // The freight door's round is won by going through the hole.
      if (run.phase === 'active' && run.wave === 4 && run.resolvedThreat >= run.threatBudget) put(player, FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight').x - 30, 870);
      if (run.phase === 'draft') {
        if (run.pilot?.offer) bus.emit('run:pilotCardRequested', { index: 0 });
        else bus.emit('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
      }
      step();
      each();
    }
  };
  const open = (wallId) => assert.ok(runtime.getSystem('survivalArena').foundryLevel.openWall(wallId, 'test'));
  const standsAt = (x) => {
    const found = cars();
    assert.equal(found.length, FREIGHT_STRING_COUNT, `five cars at tick ${state.tick}, phase ${state.run.phase}`);
    found.forEach((car, i) => assert.ok(Math.hypot(car.pos.x - at(x).x + i * FREIGHT_TRAIN_SPACING_WU, car.pos.z - at(x).z) < 1.5,
      `car ${i} is ${(car.pos.x - at(x).x + i * FREIGHT_TRAIN_SPACING_WU).toFixed(2)}, ${(car.pos.z - at(x).z).toFixed(2)} off its place, tick ${state.tick}`));
  };
  // Nothing can be hurt until the pilot has touched the stick.
  steer(state, player, 1, 0);
  step(2);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  return { ...game, heard, hall, at, cars, enemies, put, step, spawn, winRound, open, standsAt };
}
const local = (h, body) => body.pos.x - h.hall.at.x;

test('the stage alone says where the train stands, and its places are clear steel to steel', () => {
  const places = FOUNDRY_STAGES.map(({ round }) => foundryTrainPlace(LEVEL, round));
  assert.deepEqual(places.map((p) => (p === FOUNDRY_TRAIN.berth ? 'berth' : p === FOUNDRY_TRAIN.wedge ? 'wedge' : p)),
    ['berth', 'berth', 'berth', 'berth', 'wedge', 'wedge', 'wedge', 'wedge', null, null, null, null, null, null]);
  assert.equal(foundryTrainPlace(null, 4), null, 'no stamp, no train');
  assert.equal(foundryTrainPlace({ through: 4 }, 5), null, 'a round after the built stages has today\'s trains on the rail');
  const long = (FREIGHT_STRING_COUNT - 1) * FREIGHT_TRAIN_SPACING_WU + FREIGHT_CONTAINER_RADIUS;
  const { berth, wedge } = FOUNDRY_TRAIN;
  const box = FOUNDRY_SAFE_ROOMS.weighbridge;
  assert.ok(berth.x + FREIGHT_CONTAINER_RADIUS < box.x1 && berth.x - long > box.shutter, 'inside the Weighbridge, clear of its door and its shutter');
  const fuel = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
  assert.ok(wedge.x - long > fuel.x, 'the last car has cleared the yard');
});

test('a run pulls away, cruises and brakes to rest exactly where it was sent', () => {
  for (const [dist, speed] of [[1324, 140], [30, 140], [900, 240], [Infinity, 200]]) {
    let last = { s: 0, v: 0 };
    for (let t = 0; t < 30; t += DT) {
      const now = freightTrainRun(t, dist, speed, {});
      assert.ok(now.s >= last.s && now.s <= dist && now.v <= speed + 1e-9);
      assert.ok(Math.abs(now.v - last.v) <= FREIGHT_TRAIN_ACCEL * DT + 1e-9, 'no jump in speed');
      assert.ok(now.s - last.s <= (speed + 1) * DT, 'no jump in place');
      last = now;
    }
    if (dist < Infinity) assert.deepEqual([last.s, last.v], [dist, 0]);
  }
});

test('the train stands through a clear, a break and the next set-up, and is a fresh one after it', async (t) => {
  const h = await boot(t, 5);
  const { state, player, heard, cars } = h;
  // The fight is far away, so nothing dead is thrown at the cars, and distance does not put them to sleep.
  h.put(player, 60, -900);
  h.step(30);
  const first = cars().map((car) => car.id);
  const phases = new Set();
  h.winRound(() => {
    phases.add(state.run.phase);
    h.standsAt(FOUNDRY_TRAIN.wedge.x);
  });
  assert.equal(state.run.wave, 6);
  for (const phase of ['active', 'cleanup', 'draft', 'wave_intro']) assert.ok(phases.has(phase), `seen in ${phase}`);
  assert.ok(cars().every((car) => !first.includes(car.id)), 'round 6 has its own train');
  assert.deepEqual(heard['freight:train'].map((p) => [p.phase, p.lamp, p.tick >= heard['run:wavePlanned'][0].tick]), [['standing', 'low', true]]);
  assert.equal(heard['freight:departed'].length + heard['freight:warning'].length, 0, 'the timetable is off');
  assert.ok(!heard.alert.some((p) => /FREIGHT/i.test(p.text ?? '')));
  assert.equal(heard['freight:contact'].length, 0);
  assert.ok(!state.entityList.some((e) => e.data?.pl61Stowaway), 'nobody rides a standing train');
});

test('a resumed run finds the train where its stage has it, with nothing saved for it', async (t) => {
  for (const [round, place] of [[1, FOUNDRY_TRAIN.berth], [4, FOUNDRY_TRAIN.berth], [6, FOUNDRY_TRAIN.wedge]]) {
    const h = await boot(t, round);
    h.standsAt(place.x);
    const lead = h.cars()[0];
    assert.equal(lead.data.trainLead, true);
    assert.equal(h.cars().filter((car) => car.data.trainLead).length, 1);
    assert.ok(!('freightTrain' in h.state.run.telemetry));
  }
  const after = await boot(t, 5, 4);
  assert.equal(after.cars().length, 0, 'the slice ends at round 4: round 5 is today\'s');
});

test('a standing train hurts nobody, however hard they fly into it', async (t) => {
  const h = await boot(t, 5);
  const { player, state, heard } = h;
  h.put(player, 60, 600, { x: 0, z: 240 });
  const wasp = h.spawn('wasp_swarmer', 0, FOUNDRY_FREIGHT_LANE_Z + 34);
  const [hull, waspHull] = [player.hull, wasp.hull];
  let nearest = Infinity;
  h.step(180, () => {
    steer(state, player, 0, 1);
    if (wasp.alive) { wasp.pos.x = h.at(0).x; }
    nearest = Math.min(nearest, ...h.cars().map((car) => Math.hypot(car.pos.x - player.pos.x, car.pos.z - player.pos.z)));
    h.standsAt(FOUNDRY_TRAIN.wedge.x);
  });
  assert.ok(nearest < FREIGHT_CONTAINER_RADIUS + player.radius + 4, `the pilot reached it (${nearest.toFixed(1)})`);
  assert.equal(heard['freight:contact'].length, 0);
  const byTrain = h.cars().map((car) => car.id);
  assert.ok(player.hull >= hull || !byTrain.includes(state.player.lastHitBy), `hull ${player.hull} of ${hull}`);
  assert.equal(player.hull, hull);
  assert.equal(wasp.hull, waspHull);
});

test('door 1: the horn, a second and a half, then out over the pack to the wedge, and the kills are the pilot\'s', async (t) => {
  const h = await boot(t, 4);
  const { state, bus, player, heard } = h;
  h.put(player, 0, 200);
  h.standsAt(FOUNDRY_TRAIN.berth.x);
  const pack = [-1000, -820, -400, -100].map((x, i) => h.spawn('wasp_swarmer', x, FOUNDRY_FREIGHT_LANE_Z + (i % 2 ? 12 : -12)));
  const bruiser = h.spawn('bruiser_brawler', -600, FOUNDRY_FREIGHT_LANE_Z);
  const rows = [];
  bus.on('light:killed', (p) => rows.push(...(p.rows || [p])));
  const kills = [];
  bus.on('entity:killed', (p) => { const ship = p.type === 'ship' && pack.find((e) => e.id === p.id); if (ship) kills.push([ship, swarmKillClass(p, ship, state)]); });
  h.open('west_freight');
  const from = state.tick;
  const horns = () => heard['audio:cue'].filter((p) => p.id === 'sfx_hauler_foghorn');
  bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x });
  bus.emit('freight:trainSend', { toX: 900 });
  assert.equal(horns().length, 1, 'one horn, and a second request changes nothing');
  let movedAt = null, top = 0;
  h.step(60 * 13, () => {
    player.hull = player.hullMax;
    const [lead] = h.cars();
    // A small one, born in its way as it goes by.
    if (movedAt !== null && (state.tick - movedAt) % 60 === 30 && lead.vel.x > 100) {
      const { x, z } = h.at(local(h, lead) + 70);
      h.runtime.getHelpers().pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z, vx: 0, vz: 0 });
    }
    // Hold the pack on the rail: what is tested is the train, not where the ships choose to fly.
    if (movedAt === null && local(h, lead) > FOUNDRY_TRAIN.berth.x + 1) movedAt = state.tick;
    top = Math.max(top, lead.vel.x);
    for (const [i, ship] of pack.entries()) if (ship.alive && ship.data.freightCrushedBy == null) {
      Object.assign(ship.pos, h.at([-1000, -820, -400, -100][i], FOUNDRY_FREIGHT_LANE_Z + (i % 2 ? 12 : -12)));
    }
    if (bruiser.data.freightCrushedBy == null) Object.assign(bruiser.pos, h.at(-600));
  });
  const waited = (movedAt - from) / 60;
  assert.ok(waited >= FREIGHT_TRAIN_WARN_S && waited < FREIGHT_TRAIN_WARN_S + 0.25, `it moved ${waited.toFixed(2)} s after the horn`);
  assert.ok(top > 130 && top < 160, `at ${top.toFixed(0)}`);
  h.standsAt(FOUNDRY_TRAIN.wedge.x);
  assert.deepEqual(heard['freight:train'].map((p) => `${p.phase}/${p.lamp}`), ['warned/flare', 'running/full', 'standing/low']);
  assert.ok(pack.every((ship) => !ship.alive), 'every Wasp in its way is dead');
  assert.deepEqual(kills.map(([, cls]) => cls), pack.map(() => 'room'), 'and each pays as the pilot\'s own room kill');
  assert.ok(heard['freight:contact'].some((p) => p.targetId === bruiser.id && p.creditActorId === player.id));
  assert.ok(bruiser.hull < bruiser.hullMax * 0.6, 'a Bruiser is broken, not killed outright');
  assert.ok(rows.length >= 3 && rows.every((row) => row.credited && row.cause === 'terrain'), 'the small ones die in it as well');
  assert.ok(heard['run:awardRequested'].filter((p) => p.reason === 'kill' && p.roomPay > 1).length >= pack.length);
  assert.equal(heard['freight:departed'].length + heard['freight:warning'].length, 0);
  assert.ok(!heard.alert.some((p) => /FREIGHT/i.test(p.text ?? '')));
});

test('door 1 is fair: a pilot still on the rail 124 in front of it, half a second slow to the horn, is not hit in the lightest hull or the heaviest', async (t) => {
  for (const hullId of ['ship_hornet', 'ship_leviathan']) {
    const h = await boot(t, 4, 8, hullId);
    const { state, bus, player, heard } = h;
    const hits = () => heard['freight:contact'].filter((p) => p.player).length;
    // The others are kept at the far end: with none left the round is over, and a pilot cannot be hurt.
    const alone = () => { for (const ship of h.enemies()) Object.assign(ship.pos, h.at(900, -900)); };
    h.open('west_freight');
    // He has just thrown something down the lane, stands still on the rail with his nose at the crack, and
    // takes half a second to think. No boost.
    h.put(player, -1080, FOUNDRY_FREIGHT_LANE_Z);
    bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x });
    let n = 0;
    h.step(60 * 6, () => { alone(); if (++n > 30) steer(state, player, 0, -1); });
    assert.equal(hits(), 0, hullId);
    assert.ok(local(h, h.cars()[0]) > -900, 'and it did go by');
    // The same pilot asleep: it waits as long as it ever will, then takes its share of the hull and no more.
    bus.emit('freight:trainStand', { x: FOUNDRY_TRAIN.berth.x });
    Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
    player.hull = player.hullMax;
    h.put(player, -1080, FOUNDRY_FREIGHT_LANE_Z);
    bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x });
    const from = state.tick;
    h.step(60 * 5, alone);
    assert.equal(hits(), 1);
    const after = (heard['freight:contact'].find((p) => p.player).tick - from) / 60;
    assert.ok(after > FREIGHT_TRAIN_WARN_S + FREIGHT_TRAIN_HOLD_S && after < 4.5, `${hullId} hit ${after.toFixed(2)} s after the horn`);
    assert.ok(Math.abs(player.hull / player.hullMax - (1 - FREIGHT_PLAYER_HULL_FRACTION)) < 0.03, `${player.hull} of ${player.hullMax}`);
  }
});

test('a train that is running as the round is won runs on through the next set-up to its place', async (t) => {
  const h = await boot(t, 4);
  const { state, bus, player, heard } = h;
  h.put(player, 0, -900);
  h.open('west_freight');
  // Slow, so that it is still on its way when round 5 is set up.
  bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x, speed: 40 });
  const ids = h.cars().map((car) => car.id);
  let last = local(h, h.cars()[0]), planned = null;
  const goesOn = () => {
    const cars = h.cars();
    assert.deepEqual(cars.map((car) => car.id), ids, `the same five cars at tick ${state.tick}, ${state.run.phase}`);
    const x = local(h, cars[0]);
    assert.ok(Math.abs(x - last) < 2, `no jump at tick ${state.tick}: ${last.toFixed(1)} to ${x.toFixed(1)}`);
    if (planned === null && heard['run:wavePlanned'].length) planned = x;
    last = x;
  };
  h.winRound(goesOn);
  assert.equal(state.run.wave, 5);
  assert.ok(planned > FOUNDRY_TRAIN.berth.x + 50 && planned < FOUNDRY_TRAIN.wedge.x - 50, `on its way at the set-up (${planned?.toFixed(0)})`);
  h.step(60 * 30, () => { player.hull = player.hullMax; goesOn(); });
  h.standsAt(FOUNDRY_TRAIN.wedge.x);
  assert.equal(heard['freight:train'].at(-1).phase, 'standing');
});

test('with nowhere to stop it runs off the end of the rail, and another can come in behind it', async (t) => {
  const h = await boot(t, 5);
  const { bus, player, heard } = h;
  h.put(player, 0, -900);
  h.open('east_freight');
  bus.emit('freight:trainSend', { speed: 230 });
  h.step(60 * 14, () => { player.hull = player.hullMax; });
  assert.equal(h.cars().length, 0);
  assert.deepEqual(heard['freight:train'].slice(-1).map((p) => [p.phase, p.count]), [['gone', 0]]);
  bus.emit('freight:trainSend', { dir: -1, toX: 2000, cars: 3 });
  h.step(60 * 9, () => { player.hull = player.hullMax; });
  assert.deepEqual(h.cars().map((car) => Math.round(local(h, car))), [2000, 2037, 2074], 'three cars from the east tunnel, facing west');
  assert.ok(h.cars().every((car) => Math.abs(car.vel.x) < 1));
  bus.emit('freight:trainStand', { x: 500 });
  h.step();
  assert.equal(h.cars().length, 5);
  assert.equal(Math.round(local(h, h.cars()[0])), 500);
  h.state.run.telemetry.foundryLevel = null;
  h.step();
  assert.equal(h.cars().length, 0, 'the next run has no level: the train goes with the last one');
});

test('without a stage the timetable runs as ever, and nobody can call a scripted train', async (t) => {
  for (const [round, stages] of [[4, 0], [5, 4]]) {
    const h = await boot(t, round, stages);
    h.bus.emit('freight:trainStand', { x: 0 });
    h.bus.emit('freight:trainSend', {});
    h.step();
    assert.equal(h.cars().length, 0);
    h.step(60 * 21, () => { h.player.hull = h.player.hullMax; });
    assert.equal(h.heard['freight:warning'].length, 1);
    assert.equal(h.heard['freight:departed'].length, 1);
    assert.ok(h.heard.alert.some((p) => /FREIGHT/i.test(p.text ?? '')));
    assert.equal(h.heard['freight:train'].length, 0);
    assert.equal(h.cars().length, FREIGHT_STRING_COUNT);
  }
});

test('a train is not let out while a wall stands across its way, and no horn sounds for it', async (t) => {
  const h = await boot(t, 4);
  const { bus, player, heard } = h;
  h.put(player, 0, 200);
  const nothing = (why) => {
    h.step(60 * 3, () => { player.hull = player.hullMax; });
    h.standsAt(FOUNDRY_TRAIN.berth.x);
    assert.equal(heard['freight:train'].length + heard['audio:cue'].filter((p) => p.id === 'sfx_hauler_foghorn').length, 0, why);
  };
  bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x });
  nothing('door 1 is shut');
  // The round sends the train itself as this door falls. Here only the test sends it.
  h.runtime.getSystem('survivalWave')._trainSent = true;
  h.open('west_freight');
  bus.emit('freight:trainSend', { toX: 1400 });
  bus.emit('freight:trainSend', {});
  nothing('door 2 is shut, further down the same rail');
  bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x });
  h.step();
  assert.equal(heard['freight:train'].at(-1).phase, 'warned', 'as far as door 2 the way is open');
});

test('a train sent a second time hits what it hit the first time', async (t) => {
  const h = await boot(t, 5);
  const { bus, player, heard } = h;
  h.put(player, 0, -900);
  const bruiser = h.spawn('bruiser_brawler', 300, FOUNDRY_FREIGHT_LANE_Z);
  const run = (toX) => {
    const before = heard['freight:contact'].length;
    bruiser.hull = bruiser.hullMax;
    bus.emit('freight:trainSend', { toX });
    h.step(60 * 9, () => {
      player.hull = player.hullMax;
      // Held between the two places until it is hit, and out of the way after.
      Object.assign(bruiser.pos, heard['freight:contact'].length > before ? h.at(300, -600) : h.at(300));
      Object.assign(bruiser.vel, { x: 0, z: 0 });
    });
    assert.equal(heard['freight:train'].at(-1).phase, 'standing');
    assert.equal(heard['freight:contact'].length - before, 1, `one hit on the way to ${toX}`);
    assert.ok(bruiser.hull < bruiser.hullMax * 0.6, `${bruiser.hull} of ${bruiser.hullMax}`);
  };
  run(700);
  run(FOUNDRY_TRAIN.wedge.x);
});

test('the timetable waits for the last staged train to clear the rail, then gives its whole warning', async (t) => {
  const h = await boot(t, 6);
  const { state, bus, player, heard } = h;
  h.put(player, 0, -900);
  h.open('east_freight');
  bus.emit('freight:trainSend', { speed: 40 });
  const ids = h.cars().map((car) => car.id);
  h.winRound(() => {});
  assert.equal(state.run.wave, 7, 'round 7 has no stage');
  const left = () => heard['freight:train'].find((p) => p.phase === 'gone');
  assert.ok(!left(), 'and the train is still on its way out');
  for (let i = 0; i < 60 * 70 && !heard['freight:departed'].length; i++) {
    h.step();
    player.hull = player.hullMax;
    // Somebody is left alive, so the round goes on.
    for (const ship of h.enemies()) { ship.hull = ship.hullMax; Object.assign(ship.pos, h.at(-900, -900)); }
    if (!left()) assert.ok(h.cars().every((car) => ids.includes(car.id)), `one train on the rail at tick ${state.tick}`);
  }
  assert.equal(heard['freight:departed'].length, 1);
  assert.equal(heard['freight:warning'].length, 1);
  assert.ok(heard['freight:warning'][0].tick >= left().tick, 'the horn after the rail is clear');
  assert.ok(heard['freight:departed'][0].tick - heard['freight:warning'][0].tick >= 60 * 3 - 1, 'and three seconds before it leaves');
});

test('a won round takes the freight door away itself, and the train comes out all the same', async (t) => {
  const h = await boot(t, 4);
  const { state, bus, player, heard } = h;
  h.put(player, -900, 600);
  bus.emit('run:waveCleared', { wave: 4, runToken: state.run.retireToken });
  const from = state.tick;
  let moved = null;
  h.step(60 * 14, () => {
    player.hull = player.hullMax;
    if (moved === null && local(h, h.cars()[0]) > FOUNDRY_TRAIN.berth.x + 1) moved = state.tick;
  });
  assert.notEqual(state.run.phase, 'active', 'all of it in the break');
  assert.deepEqual(heard['freight:train'].map((p) => p.phase), ['warned', 'running', 'standing']);
  h.standsAt(FOUNDRY_TRAIN.wedge.x);
  assert.ok((moved - from) / 60 >= FOUNDRY_TRAIN_LEAVES_S);
  // One horn: the round, which sends it when something breaks the door, keeps out of it.
  assert.equal(heard['audio:cue'].filter((p) => p.id === 'sfx_hauler_foghorn').length, 1);
});

test('the round sends the train as its door falls: a pilot sitting in the hole sees the door down and a whole warning', async (t) => {
  const h = await boot(t, 4);
  const { state, player, heard } = h;
  const alone = () => { for (const ship of h.enemies()) Object.assign(ship.pos, h.at(900, -900)); };
  h.put(player, FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight').x + 40, FOUNDRY_FREIGHT_LANE_Z);
  h.open('west_freight');
  const from = state.tick;
  let hull = null, moved = null;
  h.step(60 * 6, () => {
    alone();
    if (moved === null && local(h, h.cars()[0]) > FOUNDRY_TRAIN.berth.x + 1) { moved = (state.tick - from) / 60; hull = player.hull; }
  });
  const told = heard['freight:train'].map((p) => [p.phase, (p.tick - from) / 60]);
  assert.deepEqual(told.map(([phase]) => phase).slice(0, 2), ['warned', 'running']);
  assert.ok(told[0][1] < 0.1, 'the lamp and the horn as the door goes');
  const down = FOUNDRY_DOOR_HOLD_S + FOUNDRY_DOOR_FALL_S;
  assert.ok(moved - down >= FREIGHT_TRAIN_WARN_S, `${moved.toFixed(2)} s, with the door down at ${down}`);
  assert.equal(hull, player.hullMax, 'nothing has touched him until it moves');
  const [hit] = heard['freight:contact'].filter((p) => p.player);
  assert.ok((hit.tick - from) / 60 >= FOUNDRY_TRAIN_LEAVES_S + FREIGHT_TRAIN_HOLD_S, 'and it holds its brakes for him as well');
});

test('a quick pilot who starts round 5 beside the running train sees it out: it never blinks away in front of him', async (t) => {
  const h = await boot(t, 4, 4);
  const { state, bus, player, heard } = h;
  h.put(player, -900, 600);
  h.open('west_freight');
  bus.emit('freight:trainSend', { toX: FOUNDRY_TRAIN.wedge.x, speed: 40 });
  // He keeps level with it, so it is in his sight the whole time.
  const beside = () => {
    const [car] = h.cars();
    if (car && heard['run:wavePlanned'].length) h.put(player, local(h, car) - 60, 560);
  };
  h.winRound(beside);
  assert.equal(state.run.wave, 5, 'a round with no train of its own');
  assert.equal(h.cars().length, FREIGHT_STRING_COUNT, 'still on the rail beside him');
  h.step(60 * 70, () => { player.hull = player.hullMax; beside(); });
  const told = heard['freight:train'].map((p) => p.phase);
  assert.deepEqual(told.slice(-3), ['warned', 'running', 'gone'], 'the horn again, then off the end of the rail');
  assert.equal(h.cars().filter((car) => car.data.scriptedTrain).length, 0);
});
