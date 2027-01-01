// Magnet Load: loose wrecks near the haul climb on, and far ones are seen coming.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { mining } from '../src/systems/mining.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { haul } from '../src/systems/haul.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { combat } from '../src/systems/combat.js';
import { createRunState } from '../src/core/runState.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { HAUL } from '../src/data/haul.js';
import * as haulState from '../src/combat/haulState.js';
import { readHaulHit } from '../src/combat/haulState.js';
import { entityLocalPointToWorld } from '../src/combat/geometry.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';

async function boot(t, spawn, { ruleset = 'swarm', hall = ruleset === 'swarm', walls = false, from = null, ship = 'ship_kestrel', also = [] } = {}) {
  const sim = createSimulation({ seed: 4, systems: [...(walls ? [survivalArena] : []), input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining, haul, heroBeat, ...also] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset, seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const pilot = sim.spawn(makeShipEntitySpec(ship, { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  const plan = hall ? ensureFoundryHall(state) : null;
  if (from) {
    start.x += from.x;
    start.z += from.z;
    Object.assign(pilot.pos, start);
    Object.assign(pilot.prevPos, start);
  }
  if (walls) registry.get('survivalArena')._materializeHall(plan);
  const enemy = (kind, x, z, vel = { x: 0, z: 0 }, { type = 'ship', rot = 0, data = {} } = {}) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = vel;
    spec.type = type;
    spec.rot = rot;
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 }, data);
    // What a real round stamps on every body it sends in (waveMaterialization): it hunts the pilot.
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    const feel = swarmFeel(state);
    return sim.spawn(feel ? applySwarmFeelSpec(spec, kind, feel) : spec);
  };
  const crate = (x, z, vel) => sim.spawn({ type: 'payload', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 7, mass: 10, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const wreck = (x, z) => sim.spawn({ type: 'wreck', pos: { x: start.x + x, y: -12, z: start.z + z }, vel: { x: 0, z: 0 },
    radius: 10, mass: 16, hull: 1, hullMax: 1, physicsBody: { shape: 'capsule', mass: 16 }, data: { kind: 'wreck' } });
  const rock = (x, z, vel = { x: 0, z: 0 }) => sim.spawn({ type: 'asteroid', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 9, mass: 30, hull: 40, hullMax: 40, physicsBody: { mass: 30, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  const bodies = spawn({ enemy, crate, wreck, rock });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  assert.equal(!!system._sg02._floorLaw, hall, hall ? 'flown over the hall floor' : 'flown with no floor');
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  // What the bus really carried. `note` is read inside the kill, as the wreck owners will read it.
  const hits = [], kills = [], pays = [], grew = [], dropped = [], settled = [], shed = [], lost = [];
  const launched = [], caught = [], bursts = [], beats = [];
  bus.on('haul:launched', p => launched.push({ ...p, tick: state.tick }));
  bus.on('haul:caught', p => caught.push({ ...p, tick: state.tick }));
  bus.on('haul:burst', p => bursts.push({ ...p, tick: state.tick }));
  bus.on('hero:beat', p => beats.push({ ...p, tick: state.tick }));
  bus.on('haul:grew', p => grew.push({ ...p, tick: state.tick, mass: state.entities.get(p.coreId).mass }));
  bus.on('haul:dropped', p => dropped.push({ ...p, tick: state.tick }));
  bus.on('wreck:settled', p => settled.push({ ...p, tick: state.tick }));
  bus.on('haul:shed', p => shed.push({ ...p, tick: state.tick }));
  bus.on('haul:lost', p => lost.push({ ...p, tick: state.tick }));
  bus.on('physics:impact', p => hits.push({ tick: p.tick, a: p.aId, b: p.bId, closing: p.preSolveClosingSpeed }));
  bus.on('entity:killed', p => {
    const generation = state.entities.get(p.id)?.occupantGeneration;
    kills.push({ id: p.id, tick: state.tick, killerId: p.killerId, mass: p.mass, generation, note: readHaulHit(state, p.id, generation) });
  });
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') pays.push(p); });
  const met = (a, b) => hits.find(h => (h.a === a.id && h.b === b.id) || (h.a === b.id && h.b === a.id));
  const press = (body, picked) => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    if (picked) Object.assign(point, { pickId: body.id, pickGeneration: body.occupantGeneration });
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  };
  // One touch of the reel with it: a catch left alone winds itself in (test/rope-swing-length.test.mjs),
  // and these swings are aimed along the line at the length it was caught at.
  const tap = (body, picked = false) => {
    press(body, picked);
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    send(flightKeyDownDescriptor(state, { code: 'BracketRight' }, () => null));
    step();
    send(flightKeyUpDescriptor({ code: 'BracketRight' }));
  };
  /** The Rope breaks: nobody let go. */
  const snap = () => {
    registry.get('combat').kernel.attachments.breakAttachment(state.player.tether.attachmentId, 'overload', 'test_break');
    step();
    assert.equal(state.player.tether.active, false, 'the Rope is gone');
  };
  // The round holds all harm until the pilot's first input, so make one.
  const wake = () => {
    send(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    for (let i = 0; i < 3; i++) step();
    send(flightKeyUpDescriptor({ code: 'KeyW' }));
    step();
  };
  const shootDead = (body, damage = 6) => {
    for (let i = 0; i < 40 && body.alive; i++) registry.get('combat').kernel.routeDamage({
      attackerId: pilot.id, targetId: body.id,
      packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { ...body.pos } }),
      origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
    });
    assert.equal(body.alive, false, 'the shots kill it');
  };
  const run = (ticks, each = null) => { for (let i = 0; i < ticks; i++) { step(); each?.(); } };
  const native = body => system._sg02.records.get(body.id);
  const body = id => state.entities.get(id);
  const aboard = () => state.haul.ships.map(ship => body(ship.id));
  return { state, bus, system, ctx: registry.ctx, haul: registry.get('haul'), pilot, start, plan, spawn: sim.spawn, step, run, tap, press, snap, wake, shootDead, met, native, body, aboard,
    hits, kills, pays, grew, dropped, settled, shed, lost, launched, caught, bursts, beats, ...bodies };
}

const speed = body => Math.hypot(body.vel.x, body.vel.z);

function offSeat(h) {
  return h.state.haul.ships.map(ship => {
    const at = entityLocalPointToWorld(h.core, ship), { pos } = h.body(ship.id);
    assert.equal(pos.y, 0);
    return Math.hypot(pos.x - at.x, pos.z - at.z);
  });
}

function drive(h, x, z) {
  const { mass } = h.core.physicsBody;
  queuePhysicsImpulse(h.core, { x: (x - h.core.vel.x) * mass, y: 0, z: (z - h.core.vel.z) * mass });
}


// ---- Magnet Load

function magnet(h) {
  h.state.run.pilot = { points: {}, nodes: ['rigger_magnet_load'], banked: 0, offer: null };
}

const gapOf = (h, wreck) => Math.hypot(h.core.pos.x - wreck.pos.x, h.core.pos.z - wreck.pos.z) - h.core.radius - wreck.radius;

/** A still crate on the Rope and a Wasp shot dead `z` WU off it, one tick short of old enough to stick. */
async function stillWreck(t, z, { card = true, ruleset = 'swarm' } = {}) {
  const h = await boot(t, ({ enemy, crate }) => ({ core: crate(100, 0, { x: 0, z: 0 }), wasp: enemy('wasp_swarmer', 100, z) }), { ruleset });
  if (card) magnet(h);
  h.step();
  h.tap(h.core);
  h.wake();
  assert.equal(h.state.player.tether.targetId, h.core.id);
  h.shootDead(h.wasp);
  for (let i = 0; i < 30 && !h.settled.length; i++) h.step();
  assert.ok(h.settled.length, 'the wreck stands');
  h.run(h.settled[0].tick + HAUL.looseAgeTicks - 1 - h.state.tick);
  return { h, wreck: h.body(h.settled[0].pieceIds[0]) };
}

test('with Magnet Load a wreck 100 WU off climbs on and takes 14 ticks to sit', async t => {
  const { h, wreck } = await stillWreck(t, 117);
  t.diagnostic(`gap ${gapOf(h, wreck).toFixed(1)} WU`);
  assert.ok(gapOf(h, wreck) > 80 && gapOf(h, wreck) < 110, 'about 100 WU hull to hull');
  assert.equal(haulState.haulClimbRange?.(h.state), HAUL.magnet.range);
  assert.ok(!wreck._haul, 'not yet twenty ticks old');
  h.run(2);
  assert.equal(wreck._haul, 'aboard');
  assert.equal(h.state.haul.ships[0].easeTicks, HAUL.magnet.easeTicks);
  h.run(6);
  assert.ok(offSeat(h)[0] > 1, 'still travelling at six ticks');
  h.run(HAUL.magnet.easeTicks - 6);
  assert.ok(offSeat(h)[0] < 1e-6, 'in its seat fourteen ticks after it stuck');
});

test('with Magnet Load a wreck on the rim still sits in six ticks', async t => {
  const { h, wreck } = await stillWreck(t, -20);
  h.run(2);
  assert.equal(wreck._haul, 'aboard');
  assert.equal(h.state.haul.ships[0].easeTicks, HAUL.seatEaseTicks);
  h.run(HAUL.seatEaseTicks);
  assert.ok(offSeat(h)[0] < 1e-6, 'in its seat six ticks after it stuck');
});

test('with Magnet Load a wreck 125 WU off stays where it lies', async t => {
  const { h, wreck } = await stillWreck(t, 142);
  t.diagnostic(`gap ${gapOf(h, wreck).toFixed(1)} WU`);
  assert.ok(gapOf(h, wreck) > 112, 'past the card reach');
  h.run(30);
  assert.ok(!wreck._haul);
  assert.equal(h.grew.length, 0);
});

test('without Magnet Load a wreck 100 WU off stays where it lies', async t => {
  const { h, wreck } = await stillWreck(t, 117, { card: false });
  assert.ok(gapOf(h, wreck) > 80, 'the same distance as the card case');
  h.run(30);
  assert.ok(!wreck._haul);
  assert.equal(h.grew.length, 0);
});

test('Magnet Load gives no reach outside a Swarm run', async t => {
  const { h, wreck } = await stillWreck(t, 117, { ruleset: null });
  assert.equal(haulState.haulClimbRange?.(h.state), 0);
  h.run(30);
  assert.ok(!wreck._haul);
  assert.equal(h.grew.length, 0);
});

test('a full haul takes nothing, card or no card', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(100, 0, { x: 0, z: 0 }),
    wasps: [40, -40, 60, -60, 80, -80, 100, -100].map(z => enemy('wasp_swarmer', 100, z)),
    last: enemy('wasp_swarmer', 170, 0),
  }));
  magnet(h);
  h.haul.law = { ...HAUL, climbRange: 4000 };
  h.step();
  h.tap(h.core);
  h.wake();
  for (const wasp of h.wasps) h.shootDead(wasp);
  for (let i = 0; i < 150 && h.state.haul.ships.length < HAUL.cap; i++) h.step();
  assert.equal(h.state.haul.ships.length, HAUL.cap, 'the haul is full');
  h.haul.law = { ...HAUL };
  h.shootDead(h.last);
  for (let i = 0; i < 30 && !h.settled.some(p => p.victimId === h.last.id); i++) h.step();
  const wreck = h.body(h.settled.find(p => p.victimId === h.last.id).pieceIds[0]);
  t.diagnostic(`last wreck gap ${gapOf(h, wreck).toFixed(1)} WU`);
  assert.ok(gapOf(h, wreck) < HAUL.magnet.range, 'well within the card reach');
  h.run(40);
  assert.ok(!wreck._haul);
  assert.equal(h.state.haul.ships.length, HAUL.cap);
});

test('a haul in the air takes nothing', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(100, 0, { x: 0, z: 0 }),
    near: enemy('wasp_swarmer', 100, -20),
    far: enemy('wasp_swarmer', 200, 0),
  }));
  magnet(h);
  h.step();
  h.tap(h.core);
  h.wake();
  h.shootDead(h.near);
  for (let i = 0; i < 60 && h.state.haul.ships.length < 1; i++) h.step();
  assert.equal(h.state.haul.ships.length, 1, 'one wreck aboard before letting go');
  h.shootDead(h.far);
  for (let i = 0; i < 30 && !h.settled.some(p => p.victimId === h.far.id); i++) h.step();
  const far = h.body(h.settled.find(p => p.victimId === h.far.id).pieceIds[0]);
  t.diagnostic(`far wreck gap ${gapOf(h, far).toFixed(1)} WU`);
  assert.ok(gapOf(h, far) < HAUL.magnet.range, 'within reach of the haul on the Rope');
  h.tap(h.core);
  assert.ok(h.state.haulFlying, 'the haul is in the air');
  h.run(30);
  assert.ok(!far._haul, 'nothing climbed on in the air');
  if (h.state.haulFlying) assert.ok(!h.state.haulFlying.ships.some(ship => ship.id === far.id));
});
