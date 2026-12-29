import { stampAssistChain } from '../src/combat/impulseKernel.js';
// An ordinary Swarm round in the production sim host, big swarm off: the Brood is planned as before, lives as rows,
// and its deaths reach the same owners.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { placeEntity } from '../src/sim/runtime/simScenarioDriver.js';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmBroodPopulation } from '../src/data/swarmBrood.js';
import * as L from '../src/core/battle/battleLayout.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBroodWaves } from '../src/systems/swarmBroodWaves.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, pack, brood;
const heard = [];
const player = () => state.entities.get(state.playerId);
const send = async (n) => { player().flags.invuln = true; await h.send(n); };
const said = (name) => heard.filter((e) => e.name === name).map((e) => e.p);

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions() } });
  state = h.state;
  for (const name of ['swarm:broodKills', 'run:awardRequested', 'swarm:broodRemains', 'swarm:broodDeathPositions', 'light:killed']) {
    h.bus.on(name, (p) => heard.push({ name, p }));
  }
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
  brood = h.runtime.getHelpers().broodRows;
  pack = h.runtime.getHelpers().pack;
  for (let i = 0; i < 1500 && !(brood.count() > 0); i++) await send(4);
});
after(() => h?.dispose());

test('round one brings its Brood as rows, within the planned population, and no light ships', () => {
  assert.equal(state.run.phase, 'active');
  assert.ok(brood.count() > 0 && brood.count() <= swarmBroodPopulation(1), `rows: ${brood.count()}`);
  assert.equal(pack.count(), 0, 'the Brood is not counted as light ships, so it cannot hold the round open');
});

test('killing them pays once, leaves wrecks, and is not told as light kills', async () => {
  const living = brood.count();
  heard.length = 0;
  const p = player();
  const struck = pack.strike({ pos: { x: p.pos.x, z: p.pos.z }, radius: 4000, damage: 1e6, ownerId: state.playerId });
  assert.equal(struck.killed, living);
  await send(3);
  const kills = said('swarm:broodKills');
  assert.equal(kills.reduce((n, k) => n + k.removedCount, 0), living);
  assert.equal(kills.reduce((n, k) => n + k.count, 0), living);
  assert.ok(said('run:awardRequested').some((a) => a.reason === 'brood' && a.credits > 0 && a.xp > 0));
  const sum = (list, key) => list.reduce((n, x) => n + x[key], 0);
  const awards = said('run:awardRequested').filter((a) => a.reason === 'brood');
  assert.equal(sum(awards, 'credits'), sum(kills, 'credits'), 'paid once');
  assert.equal(sum(awards, 'score'), sum(kills, 'score'));
  assert.equal(said('swarm:broodRemains').length, living, 'mites each leave husks');
  assert.equal(said('swarm:broodDeathPositions').reduce((n, d) => n + d.deaths.length, 0), living);
  assert.equal(said('light:killed').length, 0);
});

test('a later round plans, sweeps the last one away unpaid, and arrives as rows of its families', async () => {
  const arena = h.registry.get('swarmArena');
  for (const wave of [2, 21, 62, 90]) {
    heard.length = 0;
    arena._brood.prepareWave(state.run, wave);
    await send(2);
    assert.equal(brood.count(), 0, 'the old round is gone');
    assert.equal(said('swarm:broodKills').length, 0, 'gone without a kill told');
    arena._brood.spawnWave(state);
    await send(2);
    assert.ok(brood.count() > 0 && brood.count() <= swarmBroodPopulation(wave), `wave ${wave}: ${brood.count()}`);
  }
});

test('the Tendril grows its chain behind the head and loses it with the head', async () => {
  const arena = h.registry.get('swarmArena');
  arena._brood.prepareWave(state.run, 2);
  const p = player();
  const head = { id: 990001, type: 'ship', alive: true, team: 1, pos: { x: p.pos.x + 200, z: p.pos.z }, vel: { x: 0, z: 0 },
    radius: 8, mass: 200, data: { lootTableId: 'brood_tendril' } };
  // The planner is asked directly: the boss hull is only a place to follow here.
  const waves = h.runtime.getHelpers().broodRows;
  const links = [1, 2, 3].map((i) => waves.spawn('tendril', head.pos.x + 9 * i, head.pos.z));
  await send(2);
  for (let i = 1; i < links.length; i++) waves.chain(links[i], links[i - 1]);
  waves.chain(links[0], head.pos);
  await send(10);
  const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(Math.abs(gap(waves.pos(links[0]), head.pos) - 9) < 1.5, `head gap ${gap(waves.pos(links[0]), head.pos)}`);
  assert.ok(Math.abs(gap(waves.pos(links[1]), waves.pos(links[0])) - 9) < 1.5);
  waves.kill(links[0]);
  await send(2);
  assert.equal(waves.pos(links[0]), null);
  const before = waves.pos(links[1]);
  await send(30);
  assert.ok(gap(waves.pos(links[1]), before) > 15, 'a broken-off link flies on its own');
});

test('the departure wall bursts what it has reached, and the rope swung fast kills what its line crosses', async () => {
  const rows = h.runtime.getHelpers().broodRows;
  h.registry.get('swarmArena')._brood.clear();
  await send(2);
  const p = player();
  const near = rows.spawn('mite', p.pos.x + 60, p.pos.z), far = rows.spawn('mite', p.pos.x - 300, p.pos.z);
  await send(1);
  rows.disc(p.pos.x, p.pos.z, 0, 0, 120);
  await send(2);
  assert.equal(rows.pos(near), null);
  assert.ok(rows.pos(far));
  // A load swinging at kill speed at the end of the line, with a mite half way along it.
  const at = rows.pos(far);
  const load = { id: 990002, type: 'payload', alive: true, pos: { x: p.pos.x + (at.x - p.pos.x) * 2, z: p.pos.z + (at.z - p.pos.z) * 2 },
    vel: { x: 0, z: 90 }, radius: 4, mass: 40, data: {} };
  state.entities.set(load.id, load);
  const before = state.player.tether;
  state.player.tether = { active: true, targetId: load.id };
  const system = h.registry.get('battle');
  system._whip(h.runtime.getHelpers().lightTable(), state);
  state.player.tether = before;
  state.entities.delete(load.id);
  await send(2);
  assert.equal(rows.pos(far), null);
});

test('a pilot well tells which Brood it caught', async () => {
  const rows = h.runtime.getHelpers().broodRows;
  h.registry.get('swarmArena')._brood.clear();
  await send(2);
  const p = player();
  rows.spawn('mite', p.pos.x + 60, p.pos.z);
  await send(1);
  const system = h.registry.get('battle'), registry = system.registry, told = [];
  const off = h.bus.on('fields:contacts', (payload) => told.push(payload));
  const well = { id: 'test_well', kind: 'well', ownerId: state.playerId, center: { x: p.pos.x + 90, z: p.pos.z },
    radius: 120, strength: 200, falloff: 1, innerRadius: 0, damping: 0 };
  system.registry = { get: (name) => (name === 'fields' ? { kernelList: () => [well] } : registry.get(name)) };
  await send(6);
  system.registry = registry;
  off?.();
  const rowContacts = told.flatMap((t) => t.contacts).filter((c) => String(c.targetId).startsWith('light:'));
  assert.ok(rowContacts.length >= 1);
  assert.ok(rowContacts[0].dx > 0, 'pulled toward the well');
});

test('a resting wreck is not set off by what runs into it, and a thrown one bursts once', () => {
  const system = h.registry.get('battle'), table = h.runtime.getHelpers().lightTable(), told = [];
  const off = h.bus.on('swarm:broodRemainsSpent', (p) => told.push(p.entityId));
  const wreck = { id: 990003, type: 'payload', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { broodRemain: { splashRadius: 30 } } };
  const spent = new Set();
  system._thrownWreck(table, wreck, 200, spent);
  assert.equal(told.length, 0);
  wreck.vel.x = 90;
  system._thrownWreck(table, wreck, 200, spent);
  system._thrownWreck(table, wreck, 200, spent);
  off?.();
  assert.deepEqual(told, [990003]);
});

test('the late reserve lands once, mid-round, inside the planned population', async () => {
  const arena = h.registry.get('swarmArena'), waves = arena._brood;
  let wave = 25;
  for (; wave < 60; wave++) {
    waves.prepareWave(state.run, wave);
    if (waves.owed().reserveBudget > 0) break;
  }
  const held = waves.owed().reserveBudget;
  assert.ok(held > 0, 'a late round holds a group back');
  heard.length = 0;
  const landed = [];
  const off = h.bus.on('swarm:broodReserve', (p) => landed.push(p));
  waves.spawnWave(state);
  await send(600);
  assert.equal(landed.length, 0, 'not at the open');
  await send(2400);
  off?.();
  assert.equal(landed.length, 1, 'once');
  assert.equal(state.run.phase, 'active');
  assert.equal(waves.owed().reserveBudget, 0);
  assert.equal(landed.reduce((n, p) => n + p.count, 0), held);
});

// Last on the booted room: it ends the round. A blast from a system after the battle step can take Brood in the very
// step the round is cleared (the old engine paid inside the call).
test('Brood killed in the step that clears the round is still paid', async () => {
  const arena = h.registry.get('swarmArena'), wave = h.registry.get('survivalWave');
  arena._brood.prepareWave(state.run, 2);
  arena._brood.spawnWave(state);
  await send(2);
  assert.equal(state.run.phase, 'active');
  const living = brood.count(), p = player();
  assert.ok(living > 0);
  heard.length = 0;
  assert.equal(pack.strike({ pos: { x: p.pos.x, z: p.pos.z }, radius: 4000, damage: 1e6, ownerId: state.playerId }).killed, living);
  wave._finishWave(state.run);
  // survivalRun updates later in the same step and leaves 'active' before the battle system runs again.
  h.registry.get('survivalRun').update(1 / 60);
  assert.equal(state.run.phase, 'cleanup');
  await send(3);
  assert.equal(said('swarm:broodKills').reduce((n, k) => n + k.count, 0), living);
  assert.ok(said('run:awardRequested').some((a) => a.reason === 'brood' && a.credits > 0 && a.xp > 0));
});

// The planner alone, in an open room: the booted arena above offers no lane for a debut seat.
test('a debut member arrives alone, and its family follows when it falls', () => {
  const room = createGameState(7);
  room.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 }),
    { wave: 9, phase: 'active', arenaId: CRUCIBLE_ARENA_ID, arenaMutators: [] });
  const pilot = { id: room.nextEntityId++, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 400, rot: 0, data: {} };
  room.playerId = pilot.id;
  room.entities.set(pilot.id, pilot);
  room.entityList.push(pilot);
  const born = [];
  const waves = createBroodWaves({ state: () => room, emit: () => {}, clear: () => {},
    spawn: (kind) => { const body = { kind, dead: false }; born.push(body); return body; },
    phase: (body) => (body.dead ? -1 : L.IDLE), pos: () => null, live: () => [] });
  waves.prepareWave(room.run, 9);
  const planned = waves.owed().pending.find((p) => p.id === 'lantern_cyst').count;
  const cysts = () => born.filter((b) => b.kind === 'lantern_cyst');
  waves.spawnWave(room);
  assert.ok(planned > 1);
  assert.equal(cysts().length, 1, 'one alone; the rest are held');
  const step = () => { room.simTime += 1; waves.step(room); };
  step();
  assert.equal(cysts().length, 1);
  cysts()[0].dead = true;
  step();
  assert.equal(cysts().length, planned, 'the held share follows');
});

// What it means in a round is in lagrange-star.test.mjs: a pack born among its wave's ships outlives their take-off.
test('an enemy ship under its own power is no ram to the Brood it came with', () => {
  const p = player(), system = h.registry.get('battle'), table = h.runtime.getHelpers().lightTable();
  const ram = (team) => {
    system._writeOutside(table, state, p, { id: 990003, type: 'ship', alive: true, team, pos: { ...p.pos }, vel: { x: 200, z: 0 }, radius: 12, mass: 40, data: {} });
    return table.world.out.O_RAM[0];
  };
  assert.equal(ram(p.team + 1), 0);
  assert.equal(ram(p.team), 1, 'a friend at speed still is');
  // Brushed by the pilot, an ally carries his mark for a few seconds, but what it runs into is not his doing.
  const ally = { id: 990004, type: 'ship', alive: true, team: p.team, pos: { ...p.pos }, vel: { x: 200, z: 0 }, radius: 12, mass: 40, data: {} };
  const credit = () => { system._writeOutside(table, state, p, ally); return table.world.out.O_CREDIT[0]; };
  stampAssistChain(ally, { rootActorId: state.playerId, rootVerb: 'ram', startedAt: state.simTime, startedTick: state.tick, hops: 0 });
  assert.equal(credit(), 0);
  ally.type = 'asteroid';
  assert.equal(credit(), 1, 'a rock with the same mark is his');
});

test('a pilot kicked by one Brood pass is braced for the next, and open again some seconds later', async () => {
  const p = player(), system = h.registry.get('battle');
  brood.clear();
  await send(12 * 60); // the rounds above have already thrown him about
  const start = { x: p.pos.x, z: p.pos.z, rot: p.rot };
  const kick = async (isBrood) => {
    const before = { x: p.vel.x, z: p.vel.z };
    system._shove(p, { x: 1, z: 0 }, 46, isBrood);
    await send(1);
    return Math.hypot(p.vel.x - before.x, p.vel.z - before.z) > 20;
  };
  assert.equal(await kick(true), true, 'the first pass throws him');
  assert.equal(await kick(true), false, 'the next, a moment later, only hurts');
  assert.equal(await kick(false), true, 'a push that is no Brood attack is not refused');
  await send(12 * 60);
  // The two pushes can leave the pilot pinned against the Foundry ingots.
  // Repeat on the same open lane with the same hull and its live brace clock.
  placeEntity(p, start.x, start.z, start.rot);
  assert.equal(await kick(true), true, 'and he can be thrown again');
});
