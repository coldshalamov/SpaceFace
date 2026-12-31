// The isolated contact lane keeps the real Hornet, wing admission, input, solver,
// opening press, combat and ledger. No enemy autopilot or round clear is simulated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCollisionLaw } from '../src/combat/impulseKernel.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { swarmLevel } from '../src/data/swarmMode.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { waveOwnerId } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';

const seed = 73311, wave = 10;

async function feedAce(t, play) {
  const h = await openingFlight({ course: false, seed });
  const { state, sim, bus, pilot, aimAt, send } = h;
  t.after(h.close);
  const { arenaId, ruleset } = state.run;
  state.run.wave = wave;
  const ctx = { state, bus, registry: sim.registry, helpers: {
    ...sim.helpers, spawnBudget: makeBudgetApi(state), spawnEntity: spec => sim.spawn(spec),
  } };
  const wing = Object.create(swarmBossTricks), course = Object.create(swarmCourseTwists);
  wing.init(ctx);
  course.init(ctx);
  const plan = planWave({ seed, arenaId, wave, ruleset });
  bus.emit('run:wavePlanned', { wave, plan });
  const champion = plan.schedule.find(row => row.champion && row.enemyId === 'corsair_raider');
  assert.ok(champion);
  const hall = ensureFoundryHall(state);
  assert.ok(hall);
  const ram = planFoundryToys({ at: hall.at, phase: 'boss', lane: { x: 1, z: 0 },
    across: { x: 0, z: 1 }, spin: 0, wave, seed, hall, machines: ['crusher'] })
    .find(toy => toy.id === 'foundry_start_press_ram');
  const room = Object.assign(Object.create(survivalArena), {
    state, bus, ctx, _wave: wave, _hall: { hall, machineStartedAt: null }, _toys: [ram],
  });
  const posts = hall.solids.filter(piece => piece.pressId === ram.pressId);
  assert.equal(posts.length, 2);
  room._standSolids({ hall, ids: [], solids: new Map() }, posts);
  const receipt = materializeWaveBatch(ctx, { ...champion, ownerId: waveOwnerId(wave),
    count: 1, swarm: true, seed, wave, arenaId,
    positions: [{ x: pilot.pos.x - 77, z: pilot.pos.z - 61 }],
    level: swarmLevel(wave), distance: champion.distance ?? plan.swarm.spawnDistance,
    bossName: plan.swarm.bossLabel, trickId: plan.swarm.bossTrickId });
  assert.equal(receipt.admitted, 1);
  bus.emit('run:waveStarted', { wave });
  const ace = state.entities.get(receipt.spawnedIds[0]);
  assert.equal(ace.data.boss?.kind, 'swarm');
  assert.equal(ace.data.swarmBossWing, 'corsair_wing');
  assert.equal(ace.data.swarmBossWingWave, wave);
  const step = () => { h.step(); room._tickToys(1 / 60, state); };
  const mouse = (button, down, { x, z }) => {
    aimAt({ x, z });
    send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld: { x, z } });
    step();
  };
  const bites = [], kills = [], clocks = [];
  bus.on('entity:killed', e => { if (e.id === ace.id) kills.push([e.killerId, e.cause, e.provenance?.kind]); });
  bus.on('combat:crushed', e => { if (e.entityId === ace.id) bites.push(e); });
  bus.on('foundry:machineClock', e => clocks.push([state.tick, e.trapTellS]));
  let shots = 0;
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id && !e.detonation) shots++; });
  const dist = () => Math.hypot(ace.pos.x - ram.anvil.x, ace.pos.z - ram.anvil.z);
  const limit = play === 'healthy' ? 142 : 68;
  const lethal = play === 'feed';
  if (play !== 'fresh') {
    let firing = false;
    for (let i = 0; i < 510 && ace.alive && ace.hull > limit; i++) {
      // Fire single rounds once a second slug could kill the softened ace.
      const fire = ace.hull > 85 || !state.entityList.some(e =>
        e.alive && e.type === 'projectile' && e.ownerId === pilot.id);
      if (fire !== firing) {
        mouse(0, fire, ace.pos);
        firing = fire;
      } else {
        aimAt(ace.pos);
        step();
      }
    }
    if (firing) mouse(0, false, ace.pos);
    assert.ok(ace.alive && shots > 0 && ace.hull <= limit);
  }
  while (state.tick <= ram.trap.armS * 60) step();
  const { x, z } = ace.pos;
  const before = dist(), beforeHull = ace.hull;
  const half = 20;
  mouse(2, true, { x: x - half, z: z - half });
  mouse(2, false, { x: x + half, z: z + half });
  mouse(0, true, { x, z });
  mouse(0, false, { x: ram.anvil.x - (play === 'wide' ? 145 : 0), z: ram.anvil.z });
  assert.deepEqual(state.player.telekinesis.lastCast.ids, [ace.id]);
  const launch = Math.hypot(ace.vel.x, ace.vel.z);
  let nearest = before;
  for (let i = 0; i < 190 && ace.alive && !bites.length; i++) {
    step();
    nearest = Math.min(nearest, dist());
  }
  const facts = course._ledger.facts;
  const stroke = bites[0];
  t.diagnostic(`${shots} rounds, ${beforeHull.toFixed(1)} hull at release, nearest ${nearest.toFixed(1)} WU`
    + (stroke ? `, strike ${stroke.speed.toFixed(1)} WU/s, ${ace.hull.toFixed(1)} hull left` : ', clear miss'));
  assert.ok(before > ram.anvilRadius);
  assert.equal(clocks.some(([, tell]) => tell === ram.trap.tellS), play !== 'wide',
    `Before ${before.toFixed(1)} WU, launch ${launch.toFixed(1)} WU/s, now ${dist().toFixed(1)} WU`);
  if (play === 'wide') {
    assert.ok(nearest > ram.anvilRadius && ace.alive);
    assert.equal(bites.length, 0);
  } else {
    assert.equal(bites.length, 1);
    assert.equal(stroke.attackerId, pilot.id);
    assert.equal(stroke.lethal, lethal);
    assert.equal(stroke.machineId, ram.id);
    assert.ok(stroke.speed > 140);
    assert.equal(stroke.damage, resolveCollisionLaw({ closingSpeed: stroke.speed, mass: ace.mass }).cap);
    if (play === 'healthy') assert.ok(ace.hull > 0 && ace.hull < beforeHull);
  }
  if (!lethal) {
    assert.ok(ace.alive);
    assert.equal(kills.length, 0);
    assert.ok(!facts.module.pressedAce);
    return;
  }
  assert.deepEqual(kills, [[pilot.id, 'crusher', 'crusher_jaws']]);
  assert.equal(facts.module.pressedAce, true);
  assert.equal(facts.roomKills, 1);
}

for (const play of ['fresh', 'healthy', 'feed', 'wide']) {
  test('Corsair Wing starter gun and boxed throw into the armed press, ' + play, t => feedAce(t, play));
}
