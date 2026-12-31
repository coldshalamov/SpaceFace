import assert from 'node:assert/strict';
import test from 'node:test';
import { adventure } from './helpers/adventureHaul.mjs';
import { createRunState } from '../src/core/runState.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { haulMaySeat, haulStrengthNow, readHaul, readHaulHit } from '../src/combat/haulState.js';
import { HAUL } from '../src/data/haul.js';
import { GRAVITY_CORE, gravityLoad } from '../src/data/hazardTotems.js';
import { battle } from '../src/systems/battle.js';
import { SETTLE_TICKS } from '../src/systems/lightBodies.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { ensureSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';

// The real Lagrange core and its director, pilot input, settlement, Rope and native contact solver.
async function court(t, extra = []) {
  const run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 }),
    arenaId: 'lagrange_crucible', phase: 'active', wave: 1 };
  const h = await adventure(t, { run, before: [survivalRewards, survivalArena, ...extra] });
  const { state, pilot, bus, log } = h;
  ensureSwarmSpaceLevel(state);
  bus.emit('survivalArena:installed', { wave: 1 });
  const core = state.entityList.find(e => e.data?.hazardTotem === 'gravity');
  assert.ok(core);
  const modes = log('hazard:totemMode'), hums = log('hazard:totemHum'), settled = log('wreck:settled');
  const launch = log('haul:launched'), impacts = log('physics:impact');
  const enemy = (x, z, kind) => h.raider(core.pos.x - pilot.pos.x + x, core.pos.z - pilot.pos.z + z,
    kind, { runCohort: 'survival', runWave: 1 });
  const shoot = body => {
    for (let i = 0; i < 40 && body.alive; i++) h.registry.get('combat').kernel.routeDamage({
      attackerId: pilot.id, targetId: body.id,
      packet: scalarHitToDamagePacket({ damage: 6, damageType: 'kinetic', pos: { ...body.pos } }),
      origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
    });
    assert.equal(body.alive, false);
  };
  const well = () => {
    const rows = [];
    h.sim.helpers.lightAreas.get('hazardTotems')(p => rows.push(p));
    return rows[0];
  };
  h.key('KeyW');
  h.rope(core);
  h.key('BracketRight');
  assert.equal(state.player.tether.targetId, core.id);
  return { ...h, core, enemy, shoot, well, settled, launch, impacts,
    modes: () => modes.filter(p => p.coilId === core.id), hums: () => hums.filter(p => p.coilId === core.id) };
}

async function gather(t, count, extra) {
  const h = await court(t, extra);
  const { core, state } = h;
  const start = [core.mass, core.physicsBody.mass, core.physicsBody.inertiaY];
  const wasps = Array.from({ length: count }, (_, i) => {
    const angle = Math.PI * 2 * i / count;
    return h.enemy(105 * Math.cos(angle), 105 * Math.sin(angle));
  });
  for (const wasp of wasps) h.shoot(wasp);
  for (let i = 0; i < 150 && state.haul.ships.length < count; i++) {
    h.step();
    assert.deepEqual([core.mass, core.physicsBody.mass, core.physicsBody.inertiaY], start);
  }
  assert.equal(state.haul.ships.length, count);
  assert.equal(h.settled.length, count);
  for (const pickup of h.heard('haul:grew')) {
    const death = h.settled.find(e => e.pieceIds.includes(pickup.memberId));
    assert.ok(death && pickup.tick >= death.tick + HAUL.looseAgeTicks);
    assert.equal(pickup.victimId, null, 'a loose wreck picked up after the kill');
  }
  h.step(HAUL.seatEaseTicks);
  const record = h.owner._sg02.records.get(core.id);
  assert.deepEqual([core.mass, record.spec.mass, record.effectiveInertiaY], start);
  assert.equal(record.colliders.length, count + 1);
  assert.equal(h.aboard().every(w => !w.physicsBody && !w.collides), true);
  return h;
}

function throwAtSpeed(h, speed = 155) {
  const { core } = h;
  queuePhysicsImpulse(core, { x: (-speed - core.vel.x) * core.mass, y: 0, z: -core.vel.z * core.mass });
  h.step();
  h.rope(core);
  assert.equal(h.state.player.tether.active, false);
}

test('at 155 WU/s a bare gravity core hits the Reaver but leaves it alive', async t => {
  const h = await court(t);
  const target = h.enemy(-105, 0, 'reaver_pirate');
  Object.assign(target.vel, { x: 0, z: 0 });
  throwAtSpeed(h);
  h.step(55);
  assert.ok(h.impacts.some(p => p.preSolveClosingSpeed > 140
    && [p.aId, p.bId].includes(h.core.id) && [p.aId, p.bId].includes(target.id)));
  assert.equal(target.alive, true);
  assert.equal(h.heard('run:awardRequested').length, 0);
});

async function bowl(t) {
  const h = await gather(t, 2);
  const { core, state } = h;
  const target = h.enemy(-105, 0, 'reaver_pirate');
  const next = h.enemy(-190, 0, 'reaver_pirate');
  for (const ship of [target, next]) Object.assign(ship.vel, { x: 0, z: 0 });
  const carried = readHaul(state, core);
  const mass = GRAVITY_CORE.mass + state.haul.ships.reduce((sum, ship) => sum + ship.body.mass, 0);
  assert.equal(h.well().pull, GRAVITY_CORE.charged.crowd.pull * (1 + gravityLoad(state.haul) * GRAVITY_CORE.gather.pullBonus));
  assert.equal(h.hums().length, 1);
  assert.deepEqual(h.modes().map(p => p.load), [0, 16 / 90, 32 / 90]);
  assert.equal(haulStrengthNow(state, carried), 56);
  assert.equal(target.mass, 60);
  const blows = [];
  h.bus.on('entity:killed', p => {
    if (p.id !== target.id && p.id !== next.id) return;
    const hit = readHaulHit(state, p.id, state.entities.get(p.id).occupantGeneration);
    blows.push([p.killerId, hit?.coreId]);
  });
  throwAtSpeed(h);
  assert.equal(h.launch.length, 1);
  assert.ok(Math.abs(h.launch[0].speed - 155) < 0.01);
  const mode = h.modes().at(-1), well = h.well();
  assert.ok(mode.inFlight && mode.reachWu > h.launch[0].radius);
  assert.equal(mode.reachWu, GRAVITY_CORE.gather.reachWu);
  assert.equal(well.r, mode.reachWu);
  assert.equal(well.damp, 0);
  assert.equal(well.pull, GRAVITY_CORE.charged.crowd.pull * (1 + mode.load * GRAVITY_CORE.gather.pullBonus));
  assert.ok(Math.abs(core.mass - mass) < 1e-6);
  assert.equal(haulStrengthNow(state, readHaul(state, core)), 72);
  for (let i = 0; i < 120 && next.alive; i++) h.step();
  h.step(3);
  assert.deepEqual(blows, [[h.pilot.id, core.id], [h.pilot.id, core.id]]);
  assert.deepEqual(h.heard('run:awardRequested').slice(-2).map(e => e.causePhrase), ['Thrown ball', 'Thrown ball']);
  assert.equal(h.heard('haul:burst').length, 0);
  assert.ok(Math.abs(core.vel.x + 155 * HAUL.carrySpeed ** 2) < 0.1, 'flies on through both contacts');
  return { pickup: h.heard('haul:grew').map(e => e.tick), hits: h.impacts.map(p => [p.tick, p.preSolveClosingSpeed]),
    mass, launch: h.launch[0].tick, speed: core.vel.x };
}

test('two real Wasp wrecks on the same throw bowl over two Reavers and pay twice on the same fixed steps', async t => {
  const first = await bowl(t);
  assert.deepEqual(await bowl(t), first);
  t.diagnostic(`Collected at ticks ${first.pickup.join(', ')}, released ${first.mass} t at ${first.launch}, left at ${Math.abs(first.speed).toFixed(2)} WU/s`);
});

test('an off-line Reaver bends toward the throw but costs no hull or wrecks on a miss', async t => {
  const h = await gather(t, 3);
  const { core } = h;
  const ships = h.aboard();
  const target = h.enemy(-120, 70, 'reaver_pirate');
  Object.assign(target.vel, { x: 0, z: 0 });
  const hull = target.hull, shield = target.shield;
  throwAtSpeed(h);
  const path = core.pos.z, z = target.pos.z;
  let closest = z;
  for (let i = 0; i <= HAUL.flightTicks && !h.heard('haul:burst').length; i++) {
    assert.equal(h.well().r, GRAVITY_CORE.gather.reachWu);
    h.step();
    closest = Math.min(closest, target.pos.z);
  }
  assert.ok(closest < z - 2, 'the well follows the throw');
  assert.ok(Math.abs(core.pos.z - path) < 0.1, 'the throw did not steer toward the target');
  assert.equal(target.shield, shield);
  const [out] = h.heard('haul:burst');
  assert.ok(ships.every(ship => ship.vel.x === core.vel.x && ship.vel.z === core.vel.z));
  assert.equal(out.reason, 'glass');
  assert.equal(out.struck, 0);
  assert.ok(target.alive);
  assert.equal(target.hull, hull);
  assert.equal(core.mass, GRAVITY_CORE.mass);
  h.step(5);
  assert.equal(h.well().pull, GRAVITY_CORE.charged.crowd.pull);
  assert.equal(h.modes().at(-1).load, 0);
  h.step(120);
  assert.equal(h.well().pull, GRAVITY_CORE.dormant.crowd.pull);
});

test('the gravity core fills eight seats and never charges for missing ships', async t => {
  const h = await gather(t, HAUL.cap);
  assert.equal(h.well().pull, GRAVITY_CORE.charged.crowd.pull * 1.5);
  assert.equal(h.modes().at(-1).load, 1);
  const spare = h.enemy(-110, 0);
  h.shoot(spare);
  h.step(100);
  assert.equal(h.state.haul.ships.length, HAUL.cap);
  assert.equal(h.heard('haul:grew').length, HAUL.cap);
  h.aboard().slice(2).forEach(w => { w.alive = false; });
  h.step(2);
  assert.equal(h.modes().at(-1).load, 32 / 90);
});

test('a protected wreck and one beyond the inner field stay loose', async t => {
  const h = await court(t);
  const pinned = h.enemy(-90, 0), far = h.enemy(-240, 0);
  h.shoot(pinned);
  h.shoot(far);
  for (let i = 0; i < 30 && h.settled.length < 2; i++) h.step();
  const piece = ship => h.state.entities.get(h.settled.find(p => p.victimId === ship.id).pieceIds[0]);
  const cargo = piece(pinned), distant = piece(far);
  cargo.data.missionPinned = true;
  h.step(80);
  assert.ok(cargo.alive && distant.alive);
  assert.equal(h.heard('haul:grew').length, 0);
  cargo.data.missionPinned = false;
  h.step(100);
  assert.deepEqual(h.aboard().map(e => e.id), [cargo.id]);
});

test('catching the flying core restores its tow weight and field, a broken line drops the hulls', async t => {
  const h = await gather(t, 2);
  const { core, state } = h, ships = h.aboard();
  throwAtSpeed(h, 100);
  h.step(5);
  h.rope(core);
  h.step();
  assert.equal(state.haulFlying, null);
  assert.equal(state.haul.coreId, core.id);
  assert.equal(core.mass, GRAVITY_CORE.mass);
  assert.equal(core.physicsBody.inertiaY, 18000);
  assert.equal(h.modes().at(-1).load, 32 / 90);
  assert.equal(h.well().r, GRAVITY_CORE.charged.reachWu);
  assert.ok(h.well().pull > GRAVITY_CORE.charged.crowd.pull);
  h.registry.get('combat').kernel.attachments.breakAttachment(state.player.tether.attachmentId, 'overload', 'test_break');
  h.step(3);
  assert.equal(h.heard('haul:dropped').length, 1);
  assert.equal(h.launch.length, 1);
  assert.equal(h.modes().at(-1).load, 0);
  assert.ok(ships.every(ship => ship.collides && ship.physicsBody));
});

test('the same cast pulls a nearby Blood fighter in and leaves one beyond the field alone', async t => {
  await preloadBattleCore();
  const h = await gather(t, 2, [battle]);
  const { state, core, pilot } = h;
  throwAtSpeed(h);
  const rows = h.registry.get('battle'), table = rows._ensureTable();
  table.follow(pilot.pos.x, pilot.pos.z);
  table.begin();
  rows._writeSettings(table, 1 / 60, state, pilot, pilot);
  rows._writeZones(table, state);
  const { call, body } = table.world;
  const kind = rows.kinds().indexOf('reaver_pirate', true);
  const place = z => table.spawn(kind, L.ENEMY, core.pos.x, core.pos.z + z);
  const near = place(80), far = place(180);
  const hp = body.HULL[near] + body.SHIELD[near];
  call.grid();
  call.zones();
  const kick = h.well().pull * 0.5 * table.F[L.F_FIELDREF] * body.INVM[near] / 60;
  assert.ok(kick > 0 && Math.abs(body.VZ[near] + kick) < 1e-4);
  assert.equal(body.VX[near], 0);
  assert.equal(body.HULL[near] + body.SHIELD[near], hp);
  assert.equal(body.VZ[far], 0);
});

test('a thrown wreck outside the gravity core itself hits and pays against a light ship', async t => {
  await preloadBattleCore();
  const h = await gather(t, 2, [battle]);
  const { state, core, pilot } = h;
  const rows = h.registry.get('battle');
  throwAtSpeed(h);
  const paid = h.log('light:killed');
  const table = rows._ensureTable();
  table.follow(pilot.pos.x, pilot.pos.z);
  table.begin();
  rows._writeSettings(table, 1 / 60, state, pilot, pilot);
  rows._writeOutside(table, state, pilot, pilot);
  const { out, call, body } = table.world;
  const totems = state.entityList.filter(e => e.alive && e.data?.hazardTotem);
  assert.ok(totems.some(e => e.data.hazardTotem === 'shield_bell'));
  for (const prop of totems) {
    if (prop === core) continue;
    assert.equal(rows._outside.filter(e => e === prop).length, 1, prop.data.hazardTotem);
  }
  const indices = rows._outside.flatMap((entity, i) => entity === core ? [i] : []);
  assert.equal(indices.length, 3);
  const [base, a, b] = indices;
  assert.deepEqual(indices.map(i => out.O_HAUL[i]), indices.map(() => -(base + 1)));
  assert.equal(out.O_HAULMASS[base], 72);
  const front = out.O_X[a] < out.O_X[b] ? a : b;
  const slot = table.spawn(rows.kinds().indexOf('reaver_pirate', true), L.ENEMY, 0, 0, 0, 0);
  body.X[slot] = out.O_X[front] - out.O_R[front] - body.RAD[slot] + 1;
  body.Z[slot] = out.O_Z[front];
  assert.ok(out.O_X[base] - body.X[slot] > out.O_R[base] + body.RAD[slot]);
  call.grid();
  call.collide();
  assert.ok(table.dead(slot));
  call.reap();
  rows._drain(table);
  assert.deepEqual(paid.flatMap(p => p.rows.map(row => [row.credited, row.how])), [[true, 'thrown']]);
});

async function lightCourt(t) {
  await preloadBattleCore();
  const h = await court(t, [battle]);
  const rows = h.registry.get('battle'), table = rows._ensureTable();
  table.follow(h.pilot.pos.x, h.pilot.pos.z);
  const { body, k, mark, call } = table.world;
  const wasp = rows.kinds().indexOf('wasp_swarmer', true);
  const kind = k[wasp * L.K_W + L.K_PIECEKIND];
  const piece = (x, z, age = HAUL.looseAgeTicks) => {
    const slot = table.spawn(kind, L.PIECE, h.core.pos.x + x, h.core.pos.z + z);
    body.LIFE[slot] -= age / 60;
    return slot;
  };
  const touch = () => {
    call.grid();
    return h.registry.get('haul')._touch(1 / 60, h.state);
  };
  return { ...h, table, rows, wasp, kind, piece, touch, body, k, mark };
}

test('a light Wasp pays once, its loose pieces fall in, and a dropped piece returns to its own row', async t => {
  const h = await lightCourt(t);
  const { table, core, state, rows, mark } = h;
  const paid = h.log('light:killed');
  const slot = table.spawn(h.wasp, L.ENEMY, core.pos.x + 75, core.pos.z);
  table.hit(slot, 1e6, L.C_SHOT, true);
  h.step(HAUL.looseAgeTicks);
  assert.equal(h.aboard().length, 0);
  assert.equal(paid.flatMap(p => p.rows).length, 1);
  const receipts = h.heard('run:awardRequested').length;
  for (let i = 0; i < 150 && !h.aboard().length; i++) h.step();
  const [wreck] = h.aboard();
  assert.ok(wreck?.data.lightRow, 'the native well pulled a real fragment into contact');
  const { slot: bit, gen } = wreck.data.lightRow;
  assert.equal(wreck.mass, HAUL.looseMinMass);
  assert.equal(h.heard('haul:grew')[0].victimId, null);
  assert.equal(core.mass, GRAVITY_CORE.mass);
  assert.equal(readHaul(state, core).livingMass, wreck.mass);
  h.step(SETTLE_TICKS + 2);
  assert.ok(rows.bodies.isHeld(wreck.id));
  assert.equal(mark.CLASS[bit], L.HELD);
  assert.equal(wreck.physicsBody, false);
  h.registry.get('combat').kernel.attachments.breakAttachment(state.player.tether.attachmentId, 'overload', 'test_break');
  h.step(SETTLE_TICKS + 2);
  assert.equal(haulMaySeat(state, wreck, 0), false, 'cannot demote and rejoin inside the return wait');
  assert.equal(mark.CLASS[bit], L.HELD);
  h.step(HAUL.returnWaitTicks);
  assert.equal(rows.bodies.isHeld(wreck.id), false);
  assert.equal(mark.CLASS[bit], L.PIECE);
  assert.equal(mark.GEN[bit], gen);
  h.body.LIFE[bit] = 1 / 60;
  h.step(3);
  assert.equal(table.live(bit, gen), false, 'the original slot expires normally');
  assert.notEqual(mark.CLASS[bit], L.HELD);
  assert.equal(paid.flatMap(p => p.rows).length, 1);
  assert.equal(h.heard('run:awardRequested').length, receipts);
  assert.equal(h.settled.length, 0);
});

test('only live, old enough, unclaimed light scrap at the towed hull can stick, one piece per step', async t => {
  const h = await lightCourt(t);
  const { rows, mark, body, piece, table, core, touch } = h;
  const aimed = piece(23, 0);
  const held = rows.bodies.take(`light:${aimed}:${mark.GEN[aimed]}`);
  const distant = piece(90, 0);
  const young = piece(24, 0, HAUL.looseAgeTicks - 1);
  const expired = piece(-24, 0);
  body.LIFE[expired] = 0;
  const dead = piece(0, 24);
  table.hit(dead, 1e6, L.C_SHOT, true);
  const enemy = table.spawn(h.wasp, L.ENEMY, core.pos.x, core.pos.z - 20);
  assert.equal(touch(), false);
  assert.ok(rows.bodies.isHeld(held.id) && !held._haul, 'the pilot already owns this one');
  assert.equal(mark.CLASS[enemy], L.ENEMY);
  assert.equal(mark.CLASS[distant], L.PIECE);
  assert.equal(mark.CLASS[young], L.PIECE);
  const candidates = [piece(-25, 0), piece(0, -25)];
  const mass = h.kind * L.K_W + L.K_MASS;
  const actual = h.k[mass];
  h.k[mass] = HAUL.looseMinMass - 1;
  assert.equal(touch(), false);
  h.k[mass] = actual;
  assert.equal(touch(), true);
  assert.equal(h.aboard().length, 1);
  assert.deepEqual(candidates.map(i => mark.CLASS[i]), [L.HELD, L.PIECE]);
  assert.equal(h.aboard()[0].data.lightRow.slot, candidates[0]);
});

test('a full gravity ball leaves the next fragment in the table without even asking for a grab', async t => {
  const h = await lightCourt(t);
  for (let i = 0; i < HAUL.cap; i++) {
    const angle = i * 2 * Math.PI / HAUL.cap;
    h.piece(25 * Math.cos(angle), 25 * Math.sin(angle));
    h.step();
    assert.equal(h.aboard().length, i + 1);
  }
  const next = h.piece(-25, 0);
  const query = t.mock.method(h.table, 'picks');
  assert.equal(h.touch(), false);
  assert.equal(query.mock.callCount(), 0);
  assert.equal(h.mark.CLASS[next], L.PIECE);
  assert.equal(h.aboard().length, HAUL.cap);
  assert.equal(readHaul(h.state, h.core).livingMass, HAUL.cap * HAUL.looseMinMass);
  throwAtSpeed(h);
  assert.equal(h.core.mass, GRAVITY_CORE.mass + HAUL.cap * HAUL.looseMinMass);
  assert.equal(h.state.haulFlying.ships.length, HAUL.cap);
  h.step(SETTLE_TICKS + 1);
  assert.ok(h.state.haulFlying.ships.every(s => h.rows.bodies.isHeld(s.id)));
});
