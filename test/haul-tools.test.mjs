// SIM-HAUL-TOOLS: a held haul belongs to the Rope (the pilot's Pull, Shove, Plow and Pin leave it
// alone), a haul in flight is an ordinary heavy body (Telekinesis throws it whole), and enemy fields
// move both, as before. Foundry harness; ships go aboard by real breaks.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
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
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { fields } from '../src/systems/fields.js';
import { massSeed, massSeedPick } from '../src/systems/massSeed.js';
import { plowPlan } from '../src/systems/plow.js';
import { haulHolds, haulTouched, pilotPowerHolds } from '../src/combat/haulState.js';
import { telekinesisBox, telekinesisBoxCatches } from '../src/data/telekinesis.js';
import { FIELD_DEFS } from '../src/data/fields.js';

test('Cold Grip, Orbit and Plow keep their live catches separate from the Rope', () => {
  const body = { id: 15, occupantGeneration: 4 };
  const player = { tether: { active: true, targetId: body.id } };
  const state = { player };
  const held = () => pilotPowerHolds(state, body);
  assert.equal(held(), false);
  const tk = player.telekinesis = { coldHeld: [15], orbit: [] };
  assert.ok(held());
  tk.coldHeld.length = 0;
  assert.equal(held(), false);
  state.fields = { plow: { held: [] } };
  for (const slots of [tk.orbit, state.fields.plow.held]) {
    slots.push({ id: 16, generation: body.occupantGeneration });
    assert.equal(held(), false);
    slots.push({ id: body.id, generation: body.occupantGeneration });
    assert.ok(held());
    body.occupantGeneration++;
    assert.equal(held(), false, 'a new life in the slot is free');
    slots.length = 0;
  }
});

test('an explicit haul lock keeps Pin on its post beside a loose cargo drop', () => {
  const pilot = { id: 1, pos: { x: 0, z: 0 }, radius: 12 };
  const core = { id: 2, type: 'payload', alive: true, pos: { x: 80, z: 0 }, radius: 7, mass: 10 };
  const drop = { ...core, id: 3, pos: { x: 83, z: 2 } };
  const entityList = [pilot, core, drop];
  const state = { playerId: pilot.id, player: { targetId: core.id, targetKind: 'object' },
    haul: { coreId: core.id, ships: [{ id: 4 }] }, input: { aimWorld: drop.pos },
    entityList, entities: new Map(entityList.map(e => [e.id, e])) };
  assert.equal(massSeedPick(pilot, state), null);
  state.player.targetId = drop.id;
  assert.equal(massSeedPick(pilot, state)?.target, drop);
  state.player.targetId = null;
  assert.equal(massSeedPick(pilot, state)?.target, drop, 'free aim can still stake the drop');
});

async function boot(t, spawn) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage,
    survivalRewards, mining, haul, heroBeat, telekinesis, fields, massSeed] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  ensureFoundryHall(state);
  const enemy = (kind, x, z, vel = { x: 0, z: 0 }) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    spec.vel = vel;
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    const feel = swarmFeel(state);
    return sim.spawn(feel ? applySwarmFeelSpec(spec, kind, feel) : spec);
  };
  const crate = (x, z, vel) => sim.spawn({ type: 'payload', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 7, mass: 10, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const bodies = spawn({ enemy, crate });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  const launched = [], grew = [], thrown = [], deployed = [], stakeCast = [];
  bus.on('haul:launched', p => launched.push({ ...p, tick: state.tick }));
  bus.on('haul:grew', p => grew.push({ ...p, tick: state.tick }));
  bus.on('telekinesis:haulThrown', p => thrown.push({ ...p, tick: state.tick }));
  bus.on('massSeed:deployed', p => deployed.push({ ...p, tick: state.tick }));
  bus.on('massSeed:stakeCast', p => stakeCast.push({ ...p, tick: state.tick }));
  const press = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  };
  const tap = body => {
    press(body);
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    send(flightKeyDownDescriptor(state, { code: 'BracketRight' }, () => null));
    step();
    send(flightKeyUpDescriptor({ code: 'BracketRight' }));
  };
  const wake = () => {
    send(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    for (let i = 0; i < 3; i++) step();
    send(flightKeyUpDescriptor({ code: 'KeyW' }));
    step();
  };
  const run = (ticks, each = null) => { for (let i = 0; i < ticks; i++) { step(); each?.(); } };
  // Telekinesis through the mouse lane: cursor at the corner, button down/up, one step each.
  const aimAt = (x, z) => send({ type: 'cursorProjection', x, z });
  const mouse = (button, pressed, x, z) => {
    aimAt(x, z);
    send({ type: pressed ? 'mousedown' : 'mouseup', button, cursorWorld: { x, z } });
    step();
  };
  const castBox = (a, b, from, to) => {
    mouse(2, true, a.x, a.z);
    mouse(2, false, b.x, b.z);
    mouse(0, true, from.x, from.z);
    mouse(0, false, to.x, to.z);
  };
  return { state, bus, registry, ctx: registry.ctx, pilot, start, step, run, tap, wake, aimAt, castBox,
    launched, grew, thrown, deployed, stakeCast, ...bodies };
}

/** Rope the crate, swing it through one Wasp, and settle with the wreck aboard. */
function heldHaul(h) {
  h.step();
  h.tap(h.core);
  assert.equal(h.state.player.tether.active && h.state.player.tether.targetId, h.core.id, 'F puts the crate on the Rope');
  for (let i = 0; i < 150 && h.state.haul.ships.length === 0; i++) h.step();
  assert.equal(h.state.haul.ships.length, 1, 'the broken Wasp climbs aboard');
  for (let i = 0; i < 10; i++) h.step();
  assert.equal(h.state.haul.coreId, h.core.id);
}

function sendKey(h, code, pressed = true) {
  const d = pressed
    ? flightKeyDownDescriptor(h.state, { code }, () => null)
    : flightKeyUpDescriptor({ code });
  if (d) h.registry.get('input').ingestLaneDomEvent(d);
}

const velOf = body => ({ x: body.vel.x, z: body.vel.z });
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A 14-wide box whose inner edge sits on `ship`, reaching away from `core`: catches the ship, not the core. */
function shipOnlyBox(core, ship) {
  const dx = ship.pos.x - core.pos.x, dz = ship.pos.z - core.pos.z;
  const sx = Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) || 1 : 0;
  const sz = sx === 0 ? Math.sign(dz) || 1 : 0;
  const a = sx !== 0
    ? { x: ship.pos.x, z: ship.pos.z - 7 }
    : { x: ship.pos.x - 7, z: ship.pos.z };
  const b = sx !== 0
    ? { x: ship.pos.x + sx * 14, z: ship.pos.z + 7 }
    : { x: ship.pos.x + 7, z: ship.pos.z + sz * 14 };
  const box = telekinesisBox(a, b);
  assert.ok(box, 'the box is drawable');
  assert.ok(telekinesisBoxCatches(box, ship), 'the box catches the ship aboard');
  assert.equal(telekinesisBoxCatches(box, core), false, 'and not the core');
  return { a, b, box };
}

test('the pilot\'s Pull, Shove, Plow and Pin leave the held haul as it was; Pin still plants its post', async t => {
  const make = async tt => {
    const h = await boot(tt, ({ enemy, crate }) => ({
      core: crate(170, -70, { x: 0, z: 120 }),
      wasp: enemy('wasp_swarmer', 170, 0),
    }));
    heldHaul(h);
    // Clear loose scrap from the Pin pad around the core, in both runs alike.
    const stray = [...h.state.entities.values()]
      .filter(e => (e.type === 'wreck' || e.type === 'debris') && !e._haul && apart(e.pos, h.core.pos) < 40)
      .map(e => e.id);
    for (const id of stray) h.ctx.helpers.removeEntity(id, { reason: 'test' });
    return h;
  };
  const aimPilotAtCore = hh => {
    const toward = Math.atan2(hh.core.pos.z - hh.pilot.pos.z, hh.core.pos.x - hh.pilot.pos.x);
    hh.pilot.rot = toward;
    const radial = { x: Math.cos(toward), z: Math.sin(toward) };
    hh.pilot.pos.x = hh.core.pos.x - radial.x * 60; hh.pilot.pos.z = hh.core.pos.z - radial.z * 60;
    hh.pilot.prevPos.x = hh.pilot.pos.x; hh.pilot.prevPos.z = hh.pilot.pos.z;
  };
  const control = await make(t);
  const before = velOf(control.core);
  aimPilotAtCore(control);
  control.run(30);
  const still = velOf(control.core);

  const h = await make(t);
  const ship = h.state.entities.get(h.state.haul.ships[0].id);
  assert.equal(haulHolds(h.state, h.core.id), true, 'the Rope haul holds its core');
  assert.equal(haulHolds(h.state, ship.id), true, 'and the ship aboard');
  assert.equal(haulHolds(h.state, h.pilot.id), false);
  assert.equal(haulTouched(h.state, body => body.id === ship.id), h.core, 'a touch on the ship aboard names the core');

  const fieldsSys = h.registry.get('fields');
  const corePos = { ...h.core.pos };
  fieldsSys.plantField(h.state, { kind: 'well', center: { x: corePos.x + 100, z: corePos.z }, ownerId: h.pilot.id, emitter: false });
  fieldsSys.plantField(h.state, { kind: 'repulsor', center: { x: corePos.x - 100, z: corePos.z }, ownerId: h.pilot.id, emitter: false });
  // The Plow's plan never takes the core, even nose-on inside the wedge.
  aimPilotAtCore(h);
  const plan = plowPlan(h.state, h.pilot, FIELD_DEFS.cone.radius, [], h.ctx.helpers, true);
  assert.equal(plan.some(row => row.body.id === h.core.id), false, 'Plow skips the held core');
  h.state.input.actions = h.state.input.actions || {};
  sendKey(h, 'Digit5');
  h.step();
  sendKey(h, 'Digit5', false);
  // Pin aimed at the held core reads as a post, never a stake and never "immune".
  h.state.player.targetId = h.core.id;
  h.state.player.targetKind = 'object';
  assert.equal(massSeedPick(h.pilot, h.state), null, 'Pin on the held core plants a post');
  const strayNow = [...h.state.entities.values()]
    .filter(e => (e.type === 'wreck' || e.type === 'debris') && !e._haul && apart(e.pos, h.core.pos) < 80)
    .map(e => e.id);
  for (const id of strayNow) h.ctx.helpers.removeEntity(id, { reason: 'test' });
  sendKey(h, 'Digit3');
  h.step(); h.step();
  sendKey(h, 'Digit3', false);
  assert.equal(h.deployed.length, 1, 'the Pin post lands');
  assert.equal(h.stakeCast.length, 0, 'nothing was staked');
  h.run(27);
  const after = velOf(h.core);
  assert.ok(Math.abs(after.x - still.x) < 1e-9 && Math.abs(after.z - still.z) < 1e-9,
    `held core keeps the control velocity (${after.x},${after.z}) vs (${still.x},${still.z}), from (${before.x},${before.z})`);
});

test('a bare crate on the Rope still answers Pull, and an enemy field still moves the held haul', async t => {
  const plain = await boot(t, ({ crate }) => ({ core: crate(170, -70, { x: 0, z: 0 }) }));
  plain.step();
  plain.tap(plain.core);
  assert.equal(plain.state.player.tether.active, true, 'the bare crate is on the Rope');
  plain.run(10);
  const plainVel = velOf(plain.core);

  const pulled = await boot(t, ({ crate }) => ({ core: crate(170, -70, { x: 0, z: 0 }) }));
  pulled.step();
  pulled.tap(pulled.core);
  pulled.run(10);
  pulled.registry.get('fields').plantField(pulled.state, {
    kind: 'well', center: { x: pulled.core.pos.x + 100, z: pulled.core.pos.z }, ownerId: pulled.pilot.id, emitter: false,
  });
  pulled.run(30);
  assert.ok(apart(velOf(pulled.core), plainVel) > 5, 'Pull moves the bare crate');

  const enemyField = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }),
    wasp: enemy('wasp_swarmer', 170, 0),
  }));
  heldHaul(enemyField);
  enemyField.run(30);
  const heldVel = velOf(enemyField.core);
  enemyField.registry.get('fields').plantField(enemyField.state, {
    kind: 'well', center: { x: enemyField.core.pos.x + 100, z: enemyField.core.pos.z },
    ownerId: enemyField.pilot.id + 4242, emitter: false,
  });
  enemyField.run(30);
  assert.ok(apart(velOf(enemyField.core), heldVel) > 5, 'an enemy well moves the held haul');
});

test('a box over one outer ship throws the whole haul the tick after, one launch', { timeout: 180_000 }, async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }),
    wasp: enemy('wasp_swarmer', 170, 0),
  }));
  heldHaul(h);
  h.wake();
  const ship = h.state.entities.get(h.state.haul.ships[0].id);
  const { a, b } = shipOnlyBox(h.core, ship);
  const dir = { x: 1, z: 0.25 };
  const len = Math.hypot(dir.x, dir.z);
  dir.x /= len; dir.z /= len;
  const base = { ...h.core.pos };
  h.castBox(a, b, base, { x: base.x + dir.x * 120, z: base.z + dir.z * 120 });
  const atFire = velOf(h.core);
  const alongAtFire = atFire.x * dir.x + atFire.z * dir.z;
  h.step();
  assert.equal(h.launched.length, 1, 'one haul:launched for the whole lump');
  assert.equal(h.state.haulFlying?.coreId, h.core.id, 'the haul is in the air');
  const flyingShips = h.state.haulFlying.ships.length;
  assert.equal(flyingShips, 1, 'no ship left the haul');
  assert.equal(ship._haul, 'aboard', 'the ship is still aboard');
  assert.equal(h.thrown.length, 1, 'telekinesis:haulThrown fires once, the tick after');
  assert.equal(h.thrown[0].coreId, h.core.id);
  assert.equal(h.state.haulFlying.launchTick, h.state.tick, 'the burst clock starts again at the throw');
  h.run(3);
  const after = velOf(h.core);
  const along = after.x * dir.x + after.z * dir.z;
  assert.ok(along > alongAtFire + 20, `the lump moves along the drawn direction (${alongAtFire.toFixed(1)} -> ${along.toFixed(1)})`);
  assert.equal(h.state.haulFlying.ships.length, flyingShips, 'still whole after the throw');
});

test('the same box over a haul already in flight turns it', { timeout: 180_000 }, async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -130, { x: 0, z: 120 }),
    wasp: enemy('wasp_swarmer', 170, 0),
  }));
  h.step();
  h.tap(h.core);
  for (let i = 0; i < 150 && h.state.haul.ships.length === 0; i++) h.step();
  assert.equal(h.state.haul.ships.length, 1, 'the Wasp climbs aboard');
  h.tap(h.wasp); // F lets the haul fly on its own
  h.step(); h.step();
  assert.ok(h.state.haulFlying, 'the haul is in flight');
  h.wake();
  h.step(); h.step();
  assert.ok(h.state.haulFlying, 'still flying when the cast opens');
  const before = velOf(h.core);
  const dir = { x: before.z, z: -before.x };
  const len = Math.hypot(dir.x, dir.z) || 1;
  dir.x /= len; dir.z /= len;
  const at = { ...h.core.pos };
  const a = { x: at.x - 16, z: at.z - 16 }, b = { x: at.x + 16, z: at.z + 16 };
  const launchTick = h.state.haulFlying.launchTick;
  h.castBox(a, b, at, { x: at.x + dir.x * 120, z: at.z + dir.z * 120 });
  h.step();
  assert.equal(h.thrown.length, 1, 'the flying haul is thrown again');
  assert.equal(h.state.haulFlying?.launchTick, h.state.tick, 'its clock starts again');
  assert.ok(h.state.haulFlying.launchTick > launchTick);
  h.run(3);
  const after = velOf(h.core);
  const turns = (after.x - before.x) * dir.x + (after.z - before.z) * dir.z;
  assert.ok(turns > 20, `the flying haul turns toward the drawn direction (${turns.toFixed(1)})`);
});
