// Grabbing a swarm body, through the production sim host: the Rope and telekinesis take a row, a full body
// plays it, and it goes back or dies as that row.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import * as L from '../src/core/battle/battleLayout.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { buildAcquisitionSnapshot } from '../src/systems/tetherAcquisition.js';
import { lightGrabOf } from '../src/core/battle/lightGrab.js';
import { isRecovering, isTumbling } from '../src/combat/tumbleStatus.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { swingOf } from '../src/core/flight/swingCommand.js';
import { masslineHud } from '../src/ui/masslineHud.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, pack, grab, battle;
const awards = [], killedEvents = [], lightKills = [], denied = [];
const player = () => state.entities.get(state.playerId);
const table = () => h.runtime.getHelpers().lightTable();
const step = async (n = 1) => { for (let i = 0; i < n; i++) { player().flags.invuln = true; await h.send(1); } };
const purse = () => h.registry.get('survivalRewards')._purse;
const wave = () => h.registry.get('survivalWave');
const fullShips = () => [...state.entities.values()].filter((e) => e.data?.lightRow);

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  h.bus.on('run:awardRequested', (p) => awards.push(p));
  h.bus.on('entity:killed', (p) => killedEvents.push(p));
  h.bus.on('light:killed', (p) => lightKills.push(p));
  h.bus.on('tether:latchDenied', (p) => denied.push(p));
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies >= 24); i++) {
    player().flags.invuln = true;
    await h.send(4);
  }
  pack = h.runtime.getHelpers().pack;
  battle = h.registry.get('battle');
  grab = lightGrabOf(state);
  // The wave stops sending and the ships leave, so every count below is the rows' own.
  const light = wave()._light;
  light.nextAt = Infinity;
});
after(() => h?.dispose());

/** A fresh row `ahead` of the pilot, born and in the grid. */
async function freshRow(dx = 140, dz = 0, id = 'wasp_swarmer') {
  const before = new Set(liveSlots());
  pack.spawn({ enemyId: id, swarm: true, x: player().pos.x + dx, z: player().pos.z + dz });
  await step(1);
  const slot = liveSlots().find((i) => !before.has(i));
  assert.ok(slot >= 0, 'row born');
  return slot;
}
function liveSlots(cls = L.ENEMY) {
  const w = table().world;
  return [...Array(w.h[L.H_BHIGH]).keys()].filter((i) => w.mark.CLASS[i] === cls && !(w.mark.FLAGS[i] & L.FLAG_DEAD));
}
const idOf = (slot) => `light:${slot}:${table().world.mark.GEN[slot]}`;
function clearRows() {
  for (const i of [...liveSlots(), ...liveSlots(L.PIECE), ...liveSlots(L.MINE)]) table().world.call.free(i);
}
function still(slot, dx, dz) {
  const w = table().world, p = player(), o = table().origin;
  w.body.X[slot] = p.pos.x + dx - o.x; w.body.Z[slot] = p.pos.z + dz - o.z;
  w.body.VX[slot] = w.body.VZ[slot] = 0;
}
/** F, with the pointer at a world point, through the live input system. */
async function pressF(at) {
  const point = () => ({ x: at.x, z: at.z, active: true, pickId: null, pickGeneration: null });
  const event = (d) => ({ kind: 'domEvent', d });
  player().flags.invuln = true;
  await h.send(1, event({ type: 'cursorProjection', x: at.x, z: at.z, tetherPointer: point() }),
    event(flightKeyDownDescriptor(state, { code: 'KeyF' }, point)));
  await h.send(1, event(flightKeyUpDescriptor({ code: 'KeyF' })));
}

test('the Rope takes a row: one full body at the same place with the same life, and the row is held', async () => {
  clearRows();
  const slot = await freshRow(120, 0);
  still(slot, 120, 0);
  const w = table().world;
  // Tough enough to live through being towed into the pilot.
  w.body.HULLMAX[slot] = 500;
  w.body.HULL[slot] = 499;
  const hull = w.body.HULL[slot], gen = w.mark.GEN[slot];
  const at = { x: table().x(slot), z: table().z(slot) };
  const enemies = state.battle.enemies, count = pack.count();
  await pressF(at);
  const bodies = fullShips();
  assert.equal(bodies.length, 1, `denied: ${JSON.stringify(denied.at(-1))}`);
  const body = bodies[0];
  assert.equal(body.type, 'ship');
  assert.ok(Math.hypot(body.pos.x - at.x, body.pos.z - at.z) < 2, "same place, one step on");
  assert.equal(body.hull, hull);
  assert.equal(body.armorHp, 0);
  assert.equal(w.mark.CLASS[slot], L.HELD);
  assert.equal(w.mark.GEN[slot], gen);
  assert.equal(state.player.tether.targetId, body.id, 'joint made in the same step');
  assert.equal(pack.count(), count, 'the wave still owes it');
  await step(3);
  assert.equal(state.battle.enemies, enemies);
  assert.ok(state.player.tether.active, 'the line holds');
});

test('cut and calm, the body becomes its row again with its present life, and nothing is told', async () => {
  const body = fullShips()[0];
  const { slot, gen } = body.data.lightRow;
  body.hull -= 2;
  const hull = body.hull, kills = killedEvents.length, told = lightKills.length, paid = awards.length;
  await step(20);
  await pressF(body.pos);
  await step(2);
  assert.ok(!state.player.tether.active, 'cut');
  for (let i = 0; i < 900 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0, 'settled');
  const w = table().world;
  assert.equal(w.mark.CLASS[slot], L.ENEMY, 'its row again');
  assert.equal(w.mark.GEN[slot], gen);
  assert.ok(body.hull <= hull);
  assert.equal(w.body.HULL[slot], Math.fround(body.hull), 'its present hull');
  assert.equal(killedEvents.length, kills);
  assert.equal(lightKills.length, told);
  assert.equal(awards.length, paid);
});

test('a second taker in one step gets the same body; a full round cannot refuse an enemy that already exists', async () => {
  clearRows();
  const slot = await freshRow(200, 0);
  const id = idOf(slot);
  const budget = h.runtime.getHelpers().spawnBudget;
  const used0 = budget.current();
  const filled = budget.request(budget.available(), 'survival-wave:test-fill');
  const full = budget.current();
  const first = grab.take(id), second = grab.take(id);
  assert.ok(first, 'taken at a full budget');
  assert.equal(first, second);
  assert.equal(fullShips().length, 1);
  assert.equal(budget.current(), full + 1, 'the body is counted');
  assert.equal(budget.request(1, 'survival-wave:test-more'), 0, 'and nothing new gets in over the cap');
  for (let i = 0; i < 900 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
  await step(2);
  assert.equal(budget.current(), full, 'settled: its slot came back');
  // Dying as a body gives the slot back too.
  const again = grab.take(idOf(slot));
  assert.ok(again);
  h.registry.get('combat').kill(again, state.playerId, { origin: { kind: 'collision' } });
  await step(3);
  assert.equal(budget.current(), full, 'dead: its slot came back');
  assert.equal(budget.release('survival-wave:test-fill'), filled);
  assert.equal(budget.current(), used0);
});

test('a thrown body bowls through rows, and every death is paid and counted once', async () => {
  clearRows();
  await step(30);
  const p = purse(), light = wave()._light;
  const dead0 = p.dead, waveDead0 = light.dead, awards0 = awards.length, kills0 = killedEvents.length, told0 = lightKills.length;
  // The chain tier has its own test (light-battle): flat pay here, so the counting is exact.
  const chain = h.registry.get('swarmChain'), tier = chain.livePayMultiplier;
  chain.livePayMultiplier = () => 1;
  const owed0 = { ...p.owed };
  const slot = await freshRow(160, 0);
  still(slot, 160, 0);
  table().world.body.HULLMAX[slot] = table().world.body.HULL[slot] = 500;
  const group = [];
  for (let i = 0; i < 5; i++) group.push(await freshRow(230, -24 + i * 12));
  group.forEach((s, i) => still(s, 230, -24 + i * 12));
  still(slot, 160, 0);
  await step(1);
  group.forEach((s, i) => still(s, 230, -24 + i * 12));
  const gens = group.map((s) => table().world.mark.GEN[s]);
  const tk = h.registry.get('telekinesis'), p0 = player().pos;
  const cast = state.player.telekinesis;
  cast.level ||= 1;
  cast.castSeq = (cast.castSeq || 0) + 1;
  cast.boxes = [{ x0: p0.x + 145, z0: p0.z - 15, x1: p0.x + 175, z1: p0.z + 15 }];
  cast.vectorFrom = { x: p0.x + 160, z: p0.z };
  tk._fire(state, cast, { x: p0.x + 400, z: p0.z });
  const body = fullShips()[0];
  assert.ok(body, 'telekinesis threw a row');
  for (let i = 0; i < 90; i++) {
    for (const s of group) if (table().world.mark.CLASS[s] === L.ENEMY) { table().world.body.VX[s] = table().world.body.VZ[s] = 0; }
    await step(1);
  }
  const alive = (s, i) => table().world.mark.CLASS[s] === L.ENEMY && table().world.mark.GEN[s] === gens[i];
  const ploughed = 5 - group.filter(alive).length;
  assert.ok(ploughed >= 1, `the thrown body killed rows: ${ploughed}`);
  // Now it dies as a full body, by the game's own kill owner.
  const bodies = fullShips();
  if (bodies.length) h.registry.get('combat').kill(bodies[0], state.playerId, { origin: { kind: 'collision' } });
  await step(20);
  const dead = p.dead - dead0;
  assert.equal(dead, ploughed + 1, 'purse count: the ploughed rows and the thrown one, once each');
  assert.equal(light.dead - waveDead0, dead, 'wave remainder');
  assert.equal(lightKills.slice(told0).reduce((n, e) => n + e.count, 0), dead, 'combo events');
  chain.livePayMultiplier = tier;
  // Bowled into another body pays as a room kill, 2.5 slices.
  const shares = lightKills.slice(told0).flatMap((e) => e.rows).reduce((n, row) => n + (row.cause === 'terrain' ? 2.5 : 1), 0);
  assert.ok(shares > dead, 'something was bowled over');
  const slice = (pot, had) => Math.floor(had + pot * shares / p.total + 1e-6) - Math.floor(had + 1e-6);
  const paid = awards.slice(awards0).filter((a) => a.reason === 'kill');
  assert.equal(paid.reduce((s, a) => s + a.credits, 0), slice(p.credits, owed0.credits));
  assert.equal(paid.reduce((s, a) => s + a.xp, 0), slice(p.xp, owed0.xp));
  // The thrown body may smash room steel; only ships would be full-ship kills.
  assert.equal(killedEvents.slice(kills0).filter((k) => k.type === 'ship').length, 0, 'no full-ship kill for a light body');
  assert.equal(fullShips().length, 0);
});

test('a warded, latched, winding-up, burning or tumbling row can be taken and comes back sound', async () => {
  clearRows();
  const slot = await freshRow(180, 0);
  const w = table().world;
  w.mark.WARD[slot] = 1 << L.C_SHOT;
  w.mark.PHASE[slot] = 4; // latched
  w.body.BURN[slot] = 3; w.body.HEAT[slot] = 1; w.body.HULL[slot] = w.body.HULLMAX[slot] = 500;
  w.body.TUMBLE[slot] = 1; w.body.SPIN[slot] = 0.5;
  const body = grab.take(idOf(slot));
  assert.ok(body);
  assert.equal(w.mark.CLASS[slot], L.HELD);
  await step(2);
  assert.ok(state.combat.entities[body.id]?.statuses?.status_burning, 'the fire came along');
  for (let i = 0; i < 1200 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
  assert.equal(w.mark.CLASS[slot], L.ENEMY);
  assert.equal(w.mark.WARD[slot], 1 << L.C_SHOT);
  assert.notEqual(w.mark.PHASE[slot], 4);
  assert.equal(w.body.TUMBLE[slot], 0);
});

test('wreck pieces can be taken, settle back as pieces, and never count as enemies', async () => {
  clearRows();
  const slot = await freshRow(150, 0);
  table().hit(slot, 1e6, L.C_SHOT, true);
  await step(2);
  const piece = liveSlots(L.PIECE)[0];
  assert.ok(piece >= 0, 'pieces born');
  const count = pack.count(), gen = table().world.mark.GEN[piece];
  table().world.body.LIFE[piece] = 30;
  const body = grab.take(idOf(piece));
  assert.equal(body.type, 'wreck');
  assert.equal(pack.count(), count);
  for (let i = 0; i < 900 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
  assert.equal(table().world.mark.CLASS[piece], L.PIECE);
  assert.equal(table().world.mark.GEN[piece], gen);
});

test('telekinesis boxes lift rows, no more than the lift limit', async () => {
  clearRows();
  for (let i = 0; i < 20; i++) await freshRow(200 + (i % 5) * 18, -40 + Math.floor(i / 5) * 24);
  const slots = liveSlots();
  slots.forEach((s, i) => still(s, 200 + (i % 5) * 18, -40 + Math.floor(i / 5) * 24));
  await step(1);
  const tk = h.registry.get('telekinesis');
  const p = player();
  tk._boxLives.clear();
  tk._catchBox(state, state.player.telekinesis ||= { orbit: [], boxes: [], coldHeld: [], castSeq: 1 },
    { x0: p.pos.x + 150, z0: p.pos.z - 90, x1: p.pos.x + 320, z1: p.pos.z + 90 });
  assert.equal(fullShips().length, 12);
  assert.equal(pack.count(), 20);
  tk._boxLives.clear();
  for (let i = 0; i < 900 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
  assert.equal(liveSlots().length, 20);
});

test('a save holds no grabbed body, and a reset takes it with the table', async () => {
  clearRows();
  const slot = await freshRow(160, 0);
  const body = grab.take(idOf(slot));
  const saved = h.registry.get('save').serialize('light-grab');
  const text = JSON.stringify(saved);
  assert.ok(!text.includes('"lightRow"'), 'no grabbed body in the save');
  assert.ok(saved);
  h.bus.emit('sector:exit', {});
  assert.equal(state.entities.get(body.id), undefined);
  assert.equal(grab.heldEnemies(), 0);
  assert.equal(pack.count(), 0);
  assert.equal(table().world.h[L.H_BLIVE], 0);
  await step(3);
  assert.equal(fullShips().length, 0);
});

test('a save taken while one is on the Rope holds no line, combat record or body for it', async () => {
  clearRows();
  await step(90);
  // Astern: a Foundry prop stands 110 ahead by now, and F over it rightly takes the prop.
  const slot = await freshRow(-110, 0);
  still(slot, -110, 0);
  table().world.body.HULLMAX[slot] = table().world.body.HULL[slot] = 2000;
  table().world.body.BURN[slot] = 5;
  await pressF({ x: table().x(slot), z: table().z(slot) });
  await step(3);
  const body = fullShips()[0];
  assert.equal(state.player.tether.targetId, body?.id);
  // The save owner keeps a towed body for several reasons (an unfinished stunt is one): the strictest of them.
  body.flags.persistent = true;
  const { data } = h.registry.get('save').serialize('light-grab-roped');
  const id = String(body.id);
  assert.ok(![data.entities.player, ...data.entities.persistent].some((row) => String(row?.id) === id), 'no body');
  assert.deepEqual(Object.values(data.combat.attachments.byId).filter((a) => a.targetRef?.saveId === id), [], 'no line');
  assert.ok(!JSON.stringify(data.combat).includes(`"saveId":"${id}"`), 'no combat record');
  await pressF(body.pos);
  for (let i = 0; i < 1500 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
});

test('a held row killed by other damage routes dies once, and a removed body leaves no ghost', async () => {
  clearRows();
  const before = lightKills.length;
  const slot = await freshRow(170, 0);
  const body = grab.take(idOf(slot));
  h.runtime.getHelpers().routeCombatDamage
    ? h.runtime.getHelpers().routeCombatDamage({ attackerId: state.playerId, targetId: body.id, origin: { kind: 'test', id: 'x' },
      packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic', pos: body.pos, source: { kind: 'test', id: 'x' } }) })
    : h.registry.get('combat').ensureKernel().routeDamage({ attackerId: state.playerId, targetId: body.id, origin: { kind: 'test', id: 'x' },
      packet: scalarHitToDamagePacket({ damage: 1e6, damageType: 'kinetic', pos: body.pos, source: { kind: 'test', id: 'x' } }) });
  await step(20);
  assert.equal(lightKills.slice(before).reduce((n, e) => n + e.removedCount, 0), 1);
  assert.equal(pack.count(), 0);
  const other = await freshRow(170, 0);
  const gone = grab.take(idOf(other));
  h.runtime.getHelpers().removeEntity(gone.id, { immediate: true, reason: 'test' });
  await step(2);
  assert.equal(pack.count(), 0);
  assert.equal(grab.heldEnemies(), 0);
});

test('a wave with its last enemy on the Rope is not clear; the run ending takes the body', async () => {
  clearRows();
  const slot = await freshRow(170, 0);
  const body = grab.take(idOf(slot));
  await step(2);
  assert.equal(wave()._lightOwed(), true);
  assert.equal(pack.count(), 1);
  h.bus.emit('run:ended', {});
  assert.equal(state.entities.get(body.id), undefined);
  assert.equal(pack.count(), 0);
});

test('rope: tow a row, let it go into a group with F, and the kills are the pilot\'s', async () => {
  clearRows();
  await step(90);
  const dead0 = purse().dead, told0 = lightKills.length;
  const slot = await freshRow(110, 0);
  still(slot, 110, 0);
  table().world.body.HULLMAX[slot] = table().world.body.HULL[slot] = 2000;
  await pressF({ x: table().x(slot), z: table().z(slot) });
  const body = fullShips()[0];
  assert.equal(state.player.tether.targetId, body?.id);
  await step(30);
  // A swing's worth of speed, given by the game's own impulse door, then the line is let go.
  const { deliverPhysicalImpulseDetailed } = await import('../src/combat/physicalEffects.js');
  const ahead = { x: body.pos.x - player().pos.x, z: body.pos.z - player().pos.z };
  const length = Math.hypot(ahead.x, ahead.z);
  ahead.x /= length; ahead.z /= length;
  const group = [];
  for (let i = 0; i < 4; i++) group.push(await freshRow(300 + i, 300));
  const place = () => group.forEach((s, i) => {
    if (table().world.mark.CLASS[s] !== L.ENEMY) return;
    const side = -15 + i * 10;
    still(s, body.pos.x - player().pos.x + ahead.x * 30 - ahead.z * side, body.pos.z - player().pos.z + ahead.z * 30 + ahead.x * side);
  });
  place();
  deliverPhysicalImpulseDetailed(state, body, { x: ahead.x * body.mass * 200, z: ahead.z * body.mass * 200 }, { kind: 'telekinesis',
    tag: 'telekinesis', actorId: state.playerId, tick: state.tick,
    provenance: { actorId: state.playerId, weaponId: null, tag: 'telekinesis', tick: state.tick } });
  await pressF(body.pos);
  await step(40);
  assert.ok(!state.player.tether.active, 'let go');
  const dead = purse().dead - dead0;
  assert.ok(dead >= 1, `ploughed by the released body: ${dead}`);
  assert.equal(lightKills.slice(told0).reduce((n, e) => n + e.count, 0), dead, 'all credited');
  for (let i = 0; i < 900 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
});

test('a wreck piece is roped with F and thrown by telekinesis', async () => {
  clearRows();
  await step(90);
  const slot = await freshRow(110, 0);
  table().hit(slot, 1e6, L.C_SHOT, true);
  await step(2);
  const piece = liveSlots(L.PIECE)[0];
  for (const i of liveSlots(L.PIECE).slice(1)) table().world.call.free(i);
  still(piece, 100, 0);
  table().world.body.LIFE[piece] = 30;
  await pressF({ x: table().x(piece), z: table().z(piece) });
  const body = fullShips()[0];
  assert.equal(body?.type, 'wreck', `denied: ${JSON.stringify(denied.at(-1))}`);
  assert.equal(state.player.tether.targetId, body.id);
  await step(30);
  await pressF(body.pos);
  await step(5);
  assert.ok(!state.player.tether.active, 'let go');
  const tk = h.registry.get('telekinesis'), cast = state.player.telekinesis, p0 = player().pos;
  const { x, z } = body.pos;
  cast.castSeq += 1;
  cast.boxes = [{ x0: x - 12, z0: z - 12, x1: x + 12, z1: z + 12 }];
  cast.vectorFrom = { x, z };
  tk._fire(state, cast, { x: x + (x - p0.x), z: z + (z - p0.z) });
  assert.ok(cast.lastCast.ids.includes(body.id), 'thrown');
  for (let i = 0; i < 900 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
});

test('the view snapped to a real hull beside the pointer: F on a row still takes the row', async () => {
  clearRows();
  await step(90);
  const enemy = await freshRow(140, 60);
  still(enemy, 140, 60);
  const real = grab.take(idOf(enemy));
  // Stand-in for "some other full body": the same body without its light stamp is an ordinary ship to the Rope.
  const slot = await freshRow(120, 0);
  still(slot, 120, 0);
  table().world.body.HULLMAX[slot] = table().world.body.HULL[slot] = 500;
  const tether = h.registry.get('tetherGameplay');
  const def = h.registry.get('combat').kernel.catalog.attachments.get('tether_standard');
  const at = { x: table().x(slot), z: table().z(slot) };
  const aim = { ...at, active: true, pickId: real.id, pickGeneration: real.occupantGeneration };
  const snapshot = buildAcquisitionSnapshot(tether, player(), def, state,
    { dir: { x: 1, z: 0 }, turn: 0, reversed: false }, null, aim);
  assert.equal(snapshot.denial, null);
  assert.equal(snapshot.ranked[0].id ?? snapshot.ranked[0].targetId ?? snapshot.ranked[0].entity?.id, idOf(slot));
  // And the press that carries the page's own mark of that hull.
  const mark = { aim, displayed: false, validUntil: state.simTime + 1, sourceId: state.playerId, id: 'page',
    selected: { targetId: real.id, occupantGeneration: real.occupantGeneration, pointerPick: true, status: 'ready' } };
  await h.send(1, { kind: 'domEvent', d: { type: 'cursorProjection', x: at.x, z: at.z, tetherPointer: aim } },
    { kind: 'domEvent', d: { ...flightKeyDownDescriptor(state, { code: 'KeyF' }, () => aim), tetherPreview: mark } });
  await h.send(1, { kind: 'domEvent', d: flightKeyUpDescriptor({ code: 'KeyF' }) });
  const taken = state.entities.get(state.player.tether.targetId);
  assert.equal(taken?.data?.lightRow?.slot, slot, `denied: ${JSON.stringify(denied.at(-1))}`);
  await pressF(taken.pos);
  for (let i = 0; i < 1500 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0);
});

test('a joint that cannot be made puts the row straight back', async () => {
  clearRows();
  await step(90);
  const slot = await freshRow(110, 0);
  still(slot, 110, 0);
  const helpers = h.runtime.getHelpers();
  const physics = helpers.combatPhysics;
  let refused = 0;
  helpers.combatPhysics = { ...physics, createAttachment: () => { refused++; return false; } };
  try { await pressF({ x: table().x(slot), z: table().z(slot) }); }
  finally { helpers.combatPhysics = physics; }
  assert.ok(refused >= 1);
  assert.equal(fullShips().length, 0);
  assert.equal(table().world.mark.CLASS[slot], L.ENEMY);
});

test('right-drag a box over rows and left-drag an arrow, through the mouse: they are lifted and thrown', async () => {
  clearRows();
  await step(400);
  for (let i = 0; i < 3; i++) await freshRow(200, -20 + i * 20);
  liveSlots().forEach((s, i) => still(s, 200, -20 + i * 20));
  const cast = state.player.telekinesis;
  cast.readyAt = 0;
  const p0 = { x: player().pos.x, z: player().pos.z };
  const mouse = async (type, button, dx, dz) => {
    const x = p0.x + dx, z = p0.z + dz;
    await h.send(1, { kind: 'domEvent', d: { type: 'cursorProjection', x, z } },
      { kind: 'domEvent', d: { type, button, cursorWorld: { x, z, active: true } } });
  };
  await mouse('mousedown', 2, 170, -45);
  await mouse('mouseup', 2, 240, 45);
  assert.equal(state.player.telekinesis.boxes.length, 1, 'one box');
  assert.equal(fullShips().length, 3, 'lifted');
  await mouse('mousedown', 0, 200, 0);
  await mouse('mouseup', 0, 500, 0);
  // The box may also lift a loose barrel that drifted in.
  assert.equal(state.player.telekinesis.lastCast?.ids.filter((id) => fullShips().some((e) => e.id === id)).length, 3, 'thrown');
  for (let i = 0; i < 1500 && fullShips().length; i++) await step(1);
  const pending = fullShips();
  assert.equal(pending.length, 0, pending.length ? JSON.stringify(pending.map(e => ({
    id: e.id, row: e.data.lightRow, speed: Math.hypot(e.vel.x, e.vel.z), position: [e.pos.x, e.pos.z],
    carry: e.carry?.expiresTick, tick: state.tick, time: state.simTime,
    thrownUntil: e.data.thrownByPlayerUntil, orbitUntil: e.data.orbitThrownUntil,
    lifting: h.registry.get('telekinesis')._boxLives.has(e.id),
    tumbling: isTumbling(state, e), recovering: isRecovering(state, e),
  }))) : undefined);
});

test('a grabbed piece is drawn with the light lump it was', async () => {
  const { ensureLightHullBytes } = await import('../src/render/lightHulls.js');
  const { lightPieceMesh } = await import('../src/render/lightPieceMesh.js');
  await ensureLightHullBytes();
  const mesh = lightPieceMesh({ radius: 5, data: { lightRow: { slot: 4 } } });
  assert.equal(mesh.children[0].geometry.name, 'LightHull_piece1');
  assert.equal(mesh.children[0].scale.x, 5);
  assert.equal(lightPieceMesh({ radius: 5, data: {} }), null);
});

test('a reused slot is a new life: the old handle takes nothing', async () => {
  clearRows();
  const slot = await freshRow(170, 0);
  const old = idOf(slot);
  clearRows();
  const next = await freshRow(170, 0);
  assert.equal(next, slot);
  assert.equal(grab.record(old), null);
  assert.equal(grab.take(old), null);
});

test('a new row crossing the press point cannot steal a submitted catch before F reaches the worker', async () => {
  clearRows();
  const first = await freshRow(140, 30);
  const other = await freshRow(140, 0);
  still(first, 140, 30);
  still(other, 140, 0);
  const marked = grab.take(idOf(first));
  const catches = [];
  const off = h.bus.on('tether:latched', event => catches.push(event));
  async function pressOn(body, id) {
    const point = { x: table().x(other), z: table().z(other), screenX: 810, screenY: 320,
      active: true, pickId: body.id, pickGeneration: body.occupantGeneration };
    const mark = masslineHud._displayedAcquisition(state, player(), { id, aim: point, presentedPointer: true,
      selected: { targetId: body.id, occupantGeneration: body.occupantGeneration, pointerPick: true, status: 'ready' } });
    const page = { ...state, render: { getSubmittedLineMark: () => mark } };
    const down = flightKeyDownDescriptor(page, { code: 'KeyF' }, () => point);
    assert.equal(down.tetherPreview, mark);
    await h.send(1, { kind: 'domEvent', d: down });
    await h.send(1, { kind: 'domEvent', d: flightKeyUpDescriptor({ code: 'KeyF' }) });
    return state.entities.get(state.player.tether.targetId);
  }
  const caught = await pressOn(marked, 'pointer:41');
  assert.equal(caught?.id, marked.id);
  assert.equal(table().world.mark.CLASS[other], L.ENEMY);
  await pressF(marked.pos);
  const next = await pressOn(grab.record(idOf(other)), 'pointer:42');
  assert.equal(next?.data.lightRow?.slot, other);
  assert.deepEqual(catches.map(c => [c.selectionReceiptId, c.previewMatched]),
    [['pointer:41', true], ['pointer:42', true]], 'conversion to a full body preserves the marked life');
  off();
  await pressF(next.pos);
});

// A Swarm run cannot be loaded (its slots are protected), so this drives the two events a load raises.
test('a row slung off the Rope leaves far harder than a plain let-go, with Shift on the F and a tenth of a second late', async () => {
  const key = (code, on) => ({ kind: 'domEvent', d: (on ? flightKeyDownDescriptor : flightKeyUpDescriptor)(...(on ? [state, { code }, () => null] : [{ code }])) });
  const press = async (...events) => { player().flags.invuln = true; await h.send(1, ...events); };
  const slings = [], off = h.bus.on('massline:sling', (p) => slings.push(p));
  const fling = async (late) => {
    clearRows();
    for (let i = 0; i < 1500 && fullShips().length; i++) await step(1);
    const p = player();
    p.boost.energy = p.boost.max;
    const slot = await freshRow(-90, 0), w = table().world;
    still(slot, -90, 0);
    w.body.HULLMAX[slot] = w.body.HULL[slot] = 5000;
    // Across it, at speed: the swing starts with the catch.
    p.vel.x = 0; p.vel.z = 190; p.rot = Math.PI / 2;
    await pressF({ x: table().x(slot), z: table().z(slot) });
    const body = fullShips()[0];
    assert.equal(state.player.tether.targetId, body?.id, `denied: ${JSON.stringify(denied.at(-1))}`);
    await press(key('KeyW', true), key('KeyD', true));
    for (let i = 0; i < 400 && swingOf(p).round < 3; i++) await step(1);
    assert.ok(swingOf(p).round >= 3, 'half a lap');
    const cut = () => ({ x: body.pos.x, z: body.pos.z, active: true, pickId: null, pickGeneration: null });
    if (late === 0) await press(key('ShiftLeft', true), { kind: 'domEvent', d: flightKeyDownDescriptor(state, { code: 'KeyF' }, cut) });
    else await press({ kind: 'domEvent', d: flightKeyDownDescriptor(state, { code: 'KeyF' }, cut) });
    assert.ok(!state.player.tether.active, 'cut');
    const before = Math.hypot(body.vel.x, body.vel.z);
    if (late > 0) { await step(late - 1); await press(key('ShiftLeft', true)); }
    await step(3);
    const after = Math.hypot(body.vel.x, body.vel.z), alive = body.alive !== false;
    await press(...['KeyW', 'KeyD', 'KeyF', 'ShiftLeft'].map((code) => key(code, false)));
    return { before, after, alive, slot, gen: w.mark.GEN[slot] };
  };
  const plain = await fling(null);
  assert.equal(slings.length, 0);
  assert.ok(plain.after < plain.before + 10, `a plain let-go adds nothing: ${plain.before} to ${plain.after}`);
  for (const late of [0, 6]) {
    const thrown = await fling(late), sling = slings.at(-1);
    assert.equal(slings.length, late ? 2 : 1);
    assert.ok(thrown.alive && thrown.after > thrown.before + 0.8 * sling.loadDv && sling.loadDv > 100,
      `${late} steps late: ${thrown.before} to ${thrown.after}, ${sling.loadDv} of it the sling`);
  }
  off?.();
  clearRows();
  for (let i = 0; i < 1500 && fullShips().length; i++) await step(1);
  assert.equal(fullShips().length, 0, 'and it settles into its row again');
});

test('loading a save while one is held leaves no body and no row', async () => {
  clearRows();
  const slot = await freshRow(170, 0);
  grab.take(idOf(slot));
  await step(2);
  h.bus.emit('save:restoring', {});
  h.bus.emit('save:loaded', {});
  await step(2);
  assert.equal(fullShips().length, 0);
  assert.equal(grab.heldEnemies(), 0);
  assert.equal(pack.count(), 0);
});

test('the table never refused or lost anything', () => {
  assert.equal(table().world.h[L.H_EDROP], 0);
  assert.equal(table().world.h[L.H_REFUSED], 0);
});
