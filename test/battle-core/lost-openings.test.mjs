// Lost opening rules (audit rows 53, 79, 87, 91, 95-101, 125, 239): the Bank opening, credited-death
// reports, supply cells, the Tendril head and the charger lane. Master numbers: see REPORT.md.
// Hosts: broodNew rows (87, 239), the battle rig (53, 79, 95, 99, 100, 125), the plan room (97, 101).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { swarmSupply, SWARM_REPAIR_KIND } from '../../src/systems/swarmSupply.js';
import { createSwarmLegendaryDirector } from '../../src/systems/swarmLegendaries.js';
import { SWARM_LEGENDARY_RECORD_KIND } from '../../src/data/swarmDraft.js';
import { createBroodWaves } from '../../src/systems/swarmBroodWaves.js';
import { swarmArena, SWARM_DEBRIS_MAX } from '../../src/systems/swarmArena.js';
import { swarmBroodPopulation, TENDRIL_SEG_PER_WORM, TENDRIL_HEAD_LOOT_ID } from '../../src/data/swarmBrood.js';
import { createSimulation } from '../../src/core/sim.js';
import { actions } from '../../src/systems/actions.js'; import { flightV3 } from '../../src/systems/flightV3.js';
import { physics } from '../../src/core/physics.js'; import { combat } from '../../src/systems/combat.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../../src/systems/ships.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { newRoom, rowOf, DT, L } from './broodNew.mjs';
await preloadBattleCore();
// ---- the battle rig (rows on the game's own writers), one shared host ----
let nextId = 100;
function rig() {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const hurts = [], helpers = { routeCombatDamage: (r) => hurts.push(r) };
  const registry = { get: (n) => (n === 'swarmChain' ? { livePayMultiplier: () => 1 } : null) };
  battle.init({ state, bus, helpers, registry });
  const heard = [];
  for (const name of ['swarm:broodKills', 'run:awardRequested', 'swarm:broodRemains', 'swarm:broodDeathPositions']) bus.on(name, (p) => heard.push({ name, p }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = helpers.broodRows, table = () => helpers.lightTable();
  const add = (kind, x, z) => { const t = rows.spawn(kind, x, z, null); step(); return t; };
  const put = (entity) => { const e = { id: nextId++, alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 40, data: {}, ...entity };
    state.entities.set(e.id, e); state.entityList.push(e); const lane = { payload: 'payloads', asteroid: 'asteroids', wreck: 'wrecks' }[e.type];
    if (lane) state.entityIndex[lane].push(e); else state.entityIndex.shipLike.push(e); return e; };
  const pin = (t, x, z) => { const w = table().world, p = rows.pos(t);
    w.body.X[t.slot] += x - p.x; w.body.Z[t.slot] += z - p.z; w.body.VX[t.slot] = w.body.VZ[t.slot] = 0; };
  const said = (name) => heard.filter((e) => e.name === name).map((e) => e.p);
  const paid = () => said('swarm:broodKills').reduce((n, k) => n + k.count, 0);
  return { bus, state, run, player, helpers, rows, table, add, step, put, pin, said, paid, hurts };
}
const wavesOn = (r) => createBroodWaves({ state: () => r.state, emit: (n, p) => r.bus.emit(n, p),
  spawn: (kind, x, z, m) => r.rows.spawn(kind, x, z, m), aim: (t, dx, dz) => r.rows.aim(t, dx, dz), steady: (t) => r.rows.steady(t),
  chain: (t, lead, tie) => r.rows.chain(t, lead, tie), kill: (t) => r.rows.kill(t), phase: (t) => r.rows.phase(t), pos: (t) => r.rows.pos(t),
  holdFire: (t) => r.rows.holdFire(t), live: () => r.rows.live(), clear: () => r.rows.clear(), cull: (x, z, b) => r.rows.cull(x, z, b),
  anger: (x, z) => r.rows.anger(x, z), disc: (x, z, d, w) => r.rows.disc(x, z, d, w) });
const rockAt = (x, z, radius, extra = {}) => ({ type: 'asteroid', pos: { x, z }, radius, mass: 50,
  physicsBody: { schemaVersion: 1, dynamic: true, radius, mass: 50, material: 'rock' }, ...extra });
// ---- the wave-plan room (stand-in bodies), as in swarm-brood-plan.test.mjs ----
function room(wave, { arenaId = 'crucible_probe', seed = 7 } = {}) {
  const state = createGameState(seed);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { wave, phase: 'active', arenaId, arenaMutators: [] });
  const pilot = { id: state.nextEntityId++, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 400, rot: 0, data: {} };
  state.playerId = pilot.id; state.entities.set(pilot.id, pilot); state.entityList.push(pilot);
  const born = [], held = [], aimed = [], angered = [], steadied = new Set(), events = [];
  const waves = createBroodWaves({ state: () => state, emit: (name, p) => events.push({ name, p }), clear: () => {},
    spawn: (kind, x, z, member) => { const b = { kind, x, z, member, phase: L.IDLE, dead: false }; born.push(b); return b; }, phase: (b) => (b.dead ? -1 : b.phase),
    pos: (b) => (b.dead ? null : { x: b.x, z: b.z }), holdFire: (b) => held.push(b), aim: (b, dx, dz) => aimed.push({ b, dx, dz }), steady: (b) => steadied.add(b), anger: (x, z) => angered.push({ x, z }),
    live: () => born.filter((b) => !b.dead).map((b) => ({ alive: true, pos: { x: b.x, z: b.z }, radius: 3, vel: { x: 0, z: 0 } })) });
  waves.prepareWave(state.run, wave);
  const step = (seconds = 1) => { state.simTime += seconds; waves.step(state); };
  return { state, pilot, born, held, aimed, angered, steadied, events, waves, step };
}
function bank() {
  let r = null;
  for (let wave = 7; wave < 30 && !r; wave++) {
    const tried = room(wave, { arenaId: 'helios_core' });
    const rock = { id: 9001, type: 'asteroid', alive: true, collides: true, pos: { x: 88, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, mass: 40,
      data: { swarmArenaDebris: true }, physicsBody: { schemaVersion: 1, dynamic: true, radius: 6, mass: 40, material: 'rock' } };
    tried.state.entities.set(rock.id, rock); tried.state.entityList.push(rock);
    if (tried.waves.canPrepareBank(tried.state)) r = tried;
  }
  assert.ok(r, 'a round that can stage the Bank');
  r.waves.spawnWave(r.state);
  const [first, spit, second] = r.born;
  assert.deepEqual([first.kind, spit.kind, second.kind], ['charger', 'spitter', 'charger']);
  r.held.length = 0;
  const quiet = () => { r.held.length = 0; r.step(DT); return r.held; };
  return { ...r, first, spit, second, quiet };
}
test('87 native strafe and brake use the clear flank while the real Charger passes into the original stone', () => {
  // Table form of the native beat: pilot steps to the flank (z > 40) in windup and stops;
  // the committed pass meets the stone and dies unpaid, the stone unmoved.
  const r = newRoom('charger', { at: [[180, 0]], rocks: [[90, 0, 12]] });
  assert.ok(r.until(() => r.phase() === L.WINDUP, 6) < 6);
  r.pilot.z = 70; r.pilot.vx = r.pilot.vz = 0;
  assert.ok(r.until(() => !r.alive(), 8) < 8, 'the charger passes into the stone');
  assert.equal(r.hurts().length, 0, 'the flank is clear and hull stays whole');
  assert.ok(r.pilot.z > 40); assert.deepEqual([r.w.out.O_X[1], r.w.out.O_Z[1]], [90, 0], 'the original stone never moved');
  const died = r.said(L.E_DIED).find((e) => e.slot === r.slots[0]);
  assert.ok(died && died.b === 0, 'the terrain death pays no award');
});
test('239 charger: the lane is as wide as the pass that hurts, and exactly that far', () => {
  const run = (delta) => {
    const r = newRoom('charger', { at: [[250, 0]] }); // pilot radius 6 (broodNew default)
    assert.ok(r.until(() => r.phase() === L.WINDUP, 8) < 8);
    const b = r.w.body, i = r.slots[0], hx = b.HX[i], hz = b.HZ[i];
    let width = 0; const p = r.w.p; for (let row = 0; row < r.w.h[L.H_PN]; row++) if (p[row * L.P_W] === i) width = p[row * L.P_W + 17];
    const half = rowOf('charger').RADIUS + 6, along = rowOf('charger').DASHSPEED * rowOf('charger').STRIKE * 0.33;
    r.pilot.x = b.X[i] + hx * along - hz * (half + delta); r.pilot.z = b.Z[i] + hz * along + hx * (half + delta);
    r.until(() => r.phase(i) === L.RECOVER, 4);
    return { r, width, half };
  };
  const inside = run(-1), outside = run(1);
  assert.ok(near2(inside.width, inside.half, 0.01), `drawn half-width ${inside.width} == hurt half-width ${inside.half}`);
  assert.equal(inside.r.hurts().length, 1, 'one wu inside the drawn lane hurts once');
  assert.equal(inside.r.hurts()[0].damage, rowOf('charger').DAMAGE);
  assert.equal(outside.r.hurts().length, 0, 'one wu outside it misses');
});
const near2 = (a, b, slack) => Math.abs(a - b) <= slack;
test('53 native Brood explosion kills open the ordinary scoopable recovery opportunity', { todo: 'Blood: cells spawn at the first-death place, not the blast place' }, () => {
  const r = rig();
  r.player.hull = 40; r.player.hullMax = 200;
  const spawned = [];
  swarmSupply.init({ state: r.state, bus: r.bus, helpers: { spawnEntity(spec) {
    const e = { ...spec, id: nextId++, alive: true };
    r.state.entities.set(e.id, e); r.state.entityList.push(e); spawned.push(e); return e;
  } } });
  try {
    const first = r.add('mite', 380, -80);
    for (let n = 1; n < 12; n++) r.add('mite', 320 + (n % 4 - 1.5) * 40, -80 + (Math.floor(n / 4) - 1) * 40);
    r.pin(first, 380, -80); r.helpers.pack.strike({ pos: { x: 320, z: -80 }, radius: 200, damage: 1e6, cause: 'explosive', ownerId: 1 }); r.step(2);
    assert.equal(r.paid(), 12, 'the blast pays for the pack');
    const cells = r.state.entityList.filter((e) => e.alive !== false && e.data?.kind === SWARM_REPAIR_KIND);
    assert.equal(cells.length, 2, 'floor(12 / interval(0.2)=5) cells, ration-bounded');
    assert.deepEqual(cells[0].pos, { x: 320, z: -80 }, 'the cells sit at the blast place'); assert.ok(Number.isFinite(cells[0].data.despawnAt));
    const reward = r.said('run:awardRequested')[0];
    assert.ok(Math.hypot(reward.killReward.pos.x - 380, reward.killReward.pos.z + 80) < 30, `the payout stands at the first earned body: ${JSON.stringify(reward.killReward.pos)}`);
    r.bus.emit('pickup:collected', { pickupId: cells[0].id, collectorId: 1 });
    assert.equal(r.player.hull, 84, 'one scoop heals 22% of 200');
  } finally { swarmSupply.destroy(); }
});
test('79 credited Brood deaths report their own positions and shove cells and chain segments', () => {
  const r = rig();
  (r.run.modifiers ??= []).push({ kind: SWARM_LEGENDARY_RECORD_KIND, legendaryId: 'domino' });
  const registry = { get: (n) => (n === 'swarmArena' ? { applyLegendaryShove: ({ center }) => r.rows.shove(center) }
    : n === 'swarmChain' ? { livePayMultiplier: () => 1 } : null) };
  const director = createSwarmLegendaryDirector({ state: r.state, bus: r.bus,
    helpers: { combatPhysics: { applyImpulse: () => true } }, registry }); director.init();
  const dead = r.add('mite', 100, 0), surv = r.add('mite', 160, 0), w = r.table().world; r.pin(dead, 100, 0); r.pin(surv, 160, 0);
  r.table().crush(dead.slot, 9999, L.C_BLAST, true); r.step();
  const batch = r.said('swarm:broodDeathPositions').at(-1);
  assert.equal(batch.deaths.length, 1); assert.equal(batch.deaths[0].key, `light:${dead.slot}:${dead.gen}`);
  assert.deepEqual(batch.deaths[0].pos, { x: 100, z: 0 }, 'the receipt carries the cell own place');
  director.update(DT, r.state); assert.ok(w.body.VX[surv.slot] > 1, `the surviving cell is shoved outward: ${w.body.VX[surv.slot]}`);
  const segA = r.add('tendril', 220, 0), segB = r.add('tendril', 280, 0);
  r.pin(segA, 220, 0); r.pin(segB, 280, 0);
  r.table().crush(segA.slot, 9999, L.C_BLAST, true); r.step();
  const segBatch = r.said('swarm:broodDeathPositions').at(-1);
  assert.equal(segBatch.deaths[0].key, `light:${segA.slot}:${segA.gen}`); assert.deepEqual(segBatch.deaths[0].pos, { x: 220, z: 0 });
  director.update(DT, r.state); assert.ok(Math.abs(w.body.VX[segB.slot]) > 1, `the surviving link takes the shove: ${w.body.VX[segB.slot]}`);
  const before = w.body.VX[segB.slot];
  r.bus.emit('swarm:broodDeathPositions', segBatch); director.update(DT, r.state);
  assert.equal(w.body.VX[segB.slot], before, 'a replayed batch does not re-shove');
  if (director.destroy) director.destroy();
});
test('95 a redirected real stone intercepts the committed pass and leaves its horn plate', () => {
  const r = rig(), t = r.add('charger', 180, 0);
  r.put(rockAt(90, 0, 12));
  for (let n = 0; n < 480 && r.rows.phase(t) >= 0; n++) r.step();
  assert.ok(r.rows.phase(t) < 0, 'the stone ends the committed pass');
  assert.equal(r.paid(), 0, 'the terrain kill pays nothing');
  const remains = r.said('swarm:broodRemains'); assert.ok(remains.some((p) => p.familyId === 'charger' && p.kind === 'horn_plate'), `horn plate left: ${JSON.stringify(remains)}`);
  assert.ok(remains.length && Math.abs(remains[0].pos.x - 90) < 45, 'at the contact');
});
test('97 an out-of-reach staged Spitter releases the next Charger without waiting eight seconds', () => {
  const r = bank();
  r.first.dead = true; r.quiet(); // first flies off: the spitter has the floor
  r.pilot.pos.x = r.spit.x - 400; r.pilot.pos.z = r.spit.z; // the staged lob is out of reach (210+40)
  const t0 = r.state.simTime; let released = false;
  for (let n = 0; n < 150 && !released; n++) released = !r.quiet().includes(r.second);
  assert.ok(released, 'the second charger is released');
  assert.ok(r.state.simTime - t0 < 2.5, `released in ${r.state.simTime - t0}s, not the 8s timeout`);
});
test('101 a pilot leaving the staged second Charger does not silence nearby unrelated attackers', () => {
  const r = bank(); // staging holds only its own three (swarmBroodWaves stepBank)
  const u = { kind: 'charger', x: r.pilot.pos.x + 150, z: 0, member: null, phase: L.WINDUP, dead: false }; r.born.push(u);
  r.held.length = 0; r.step(DT);
  assert.ok(!r.held.includes(u), 'an unrelated attacker keeps its own beat while the Bank stages');
  assert.ok(r.held.includes(r.spit) && r.held.includes(r.second), 'the staged pair is still held');
  r.pilot.pos.x = r.second.x - 400; r.pilot.pos.z = r.second.z; // the pilot leaves the second charger behind
  assert.ok(!r.quiet().includes(r.second), 'left behind, the second charger is let go, not silenced into the pack');
  r.held.length = 0; u.phase = L.WINDUP; r.step(DT);
  assert.ok(!r.held.includes(u), 'unrelated attackers still act after the pilot leaves');
});
test('125 the head dying collapses the whole body â€” the knot comes apart', () => {
  const r = rig();
  r.run.wave = 70;
  const head = r.put({ type: 'ship', pos: { x: 300, z: 0 }, vel: { x: 10, z: 0 }, radius: 8, mass: 400, data: { lootTableId: TENDRIL_HEAD_LOOT_ID } });
  const waves = wavesOn(r);
  waves.prepareWave(r.run, 70);
  assert.equal(waves.owed().tendrilMode, true, 'wave 70 fields the Tendril');
  const links = () => { const w = r.table().world, kind = battle.kinds().broodIndexOf('tendril'); let n = 0;
    for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i] === L.ENEMY && w.mark.KIND[i] === kind && !(w.mark.FLAGS[i] & L.FLAG_DEAD)) n++; return n; };
  waves.step(r.state); r.step();
  waves.step(r.state); r.step();
  assert.equal(links(), TENDRIL_SEG_PER_WORM);
  head.alive = false;
  waves.step(r.state); r.step(2);
  assert.equal(links(), 0, 'the body died with the head');
  assert.equal(r.paid(), TENDRIL_SEG_PER_WORM, 'every link paid out on the collapse');
  waves.step(r.state); r.step();
  assert.equal(links(), 0, 'the collapse is terminal; no new knot grows');
});
function arenaStub(r, waves) {
  const arena = Object.create(swarmArena);
  arena.state = r.state; arena._brood = waves; arena._ids = [];
  const spawned = [];
  arena.helpers = { spawnEntity(spec) {
    const e = { ...spec, id: 9000 + spawned.length, alive: true };
    r.state.entities.set(e.id, e); r.state.entityList.push(e);
    if (e.type === 'asteroid') r.state.entityIndex.asteroids.push(e);
    spawned.push(e); return e;
  } };
  return { arena, spawned };
}
test('99 ordinary arena wave callbacks offer the composition against their live terrain', () => {
  const r = rig();
  r.player.rot = 0;
  const waves = wavesOn(r);
  let wave = 0;
  for (wave = 7; wave < 30; wave++) { r.run.wave = wave; r.run.arenaId = 'helios_core'; waves.prepareWave(r.run, wave); if (waves.canPrepareBank(r.state)) break; }
  assert.ok(wave < 30 && waves.canPrepareBank(r.state), 'a Bank-eligible round');
  const { arena } = arenaStub(r, waves);
  const id = arena._prepareBankStone(r.run, r.state.simTime);
  assert.ok(id != null, 'the arena supplies a reachable pebble before Brood admission');
  assert.equal(r.state.entities.get(id).data.bankOpportunity, true, 'the admitted rock carries the opportunity mark');
  waves.spawnWave(r.state); r.step(2);
  const w = r.table().world, first = battle.kinds().broodFirst;
  let slot = -1; for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i] === L.ENEMY && w.mark.KIND[i] >= first) { slot = i; break; } // first born row
  assert.ok(slot >= 0); assert.equal(w.mark.KIND[slot], battle.kinds().broodIndexOf('charger'), 'the first spawned family is the Bank charger');
});
test('100 a full debris budget falls back to the ordinary wave without adding or moving rocks', () => {
  const r = rig();
  r.run.arenaId = 'helios_core';
  const waves = wavesOn(r);
  waves.prepareWave(r.run, 7);
  for (let i = 0; i < SWARM_DEBRIS_MAX; i++) r.put(rockAt(1000 + i * 50, 0, 8, { data: { swarmArenaDebris: true } }));
  const before = r.state.entityIndex.asteroids.map((e) => ({ ...e.pos }));
  const { arena, spawned } = arenaStub(r, waves);
  assert.equal(arena._prepareBankStone(r.run, r.state.simTime), null, 'a full room gets no Bank stone');
  assert.equal(spawned.length, 0, 'and creates none');
  assert.deepEqual(r.state.entityIndex.asteroids.map((e) => e.pos), before, 'no rock moved');
  const o = waves.owed();
  const total = (o.pending || []).reduce((n, p) => n + p.count, 0) + o.reserveBudget + o.splitterReserve + o.motherReserve + o.machineReserve + o.sacBudget; // population intact
  assert.equal(total, swarmBroodPopulation(7), 'the ordinary wave population is intact');
});
test('91 stock Line input can move and release the admitted stone during the first pass', async () => {
  const sim = createSimulation({ seed: 4242, systems: [actions, flightV3, physics, combat, tetherGameplay, swarmArena, battle] });
  const { state, bus } = sim;
  try {
    state.mode = 'flight'; state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }), { phase: 'active', wave: 7, arenaId: 'helios_core', arenaMutators: [] });
    const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, { isPlayer: true, team: 0, pos: { x: 0, z: 0 }, rot: 0,
      fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules) }));
    state.playerId = player.id;
    assert.equal(await sim.registry.get('physics').prepareBackend(state, {}), true);
    bus.emit('run:wavePlanned', { wave: 7 }); bus.emit('run:waveStarted', { wave: 7 });
    const rock = state.entityList.find((e) => e.alive && e.data?.bankOpportunity);
    assert.ok(rock, 'the Bank stone is admitted'); const start = { ...rock.pos };
    const d0 = Math.hypot(start.x - player.pos.x, start.z - player.pos.z);
    assert.ok(d0 >= 80 && d0 <= 95, `stone at ${d0} wu`);
    let attached = false, cut = false, dash = false, recovery = false, releasedAt = null, cutTick = -1;
    bus.on('tether:attached', (p) => { if (p.targetId === rock.id) attached = true; });
    bus.on('tether:cut', (p) => { if (p.targetId === rock.id) cut = true; });
    Object.assign(state.input, { aimWorld: { ...rock.pos }, aimIntentActive: true, pointerScreen: { active: true, x: 0, y: 0 }, actions: { tetherFire: true } });
    sim.step(DT); state.input.actions.tetherFire = false;
    const chargerKind = battle.kinds().broodIndexOf('charger');
    for (let i = 0; i < 320; i++) { // master ran 180; the table charger first wait + windup lands the recovery past it here
      state.input.moveX = i > 60 ? -1 : 0; state.input.moveZ = 0; state.input.actions.tetherCut = dash && !cut;
      sim.step(DT);
      const w = (sim.helpers.lightTable?.() || battle._table)?.world;
      if (w) for (let s = 0; s < w.h[L.H_BHIGH]; s++) if (w.mark.CLASS[s] === L.ENEMY && w.mark.KIND[s] === chargerKind) {
        if (w.mark.PHASE[s] === L.STRIKE) dash = true; if (dash && w.mark.PHASE[s] === L.RECOVER) recovery = true; }
      if (cut && !releasedAt) { releasedAt = { ...rock.pos }; cutTick = i; }
      if (cutTick >= 0 && i === cutTick + 20) assert.ok(Math.hypot(rock.pos.x - releasedAt.x, rock.pos.z - releasedAt.z) > 1, 'the released rock retains motion');
    }
    const moved = Math.hypot(rock.pos.x - start.x, rock.pos.z - start.z);
    assert.ok(attached, `Line took the stone (attached=${attached} cut=${cut} moved=${moved.toFixed(1)})`); assert.ok(dash && recovery, `the first charger completed its pass (dash=${dash} recovery=${recovery} cut=${cut} moved=${moved.toFixed(1)})`);
    assert.ok(cut, 'Line let go'); assert.ok(moved > 5, 'native forces moved the rock');
  } finally { sim.dispose(); }
});
