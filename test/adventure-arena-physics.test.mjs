import assert from 'node:assert/strict';
import test from 'node:test';

import { SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { updateAdventureArenaSites } from '../src/systems/adventureArenaSites.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { combat } from '../src/systems/combat.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { vfx } from '../src/render/vfx.js';

const forge = { x: -480, z: 17104 };
const slag = { x: -540, z: 15904 };

function fixture(pos) {
  const events = [];
  const bus = { emit: (name, payload) => events.push({ name, payload }) };
  const player = { id: 1, type: 'ship', pos: { ...pos }, vel: { x: 0, z: 0 }, mass: 40, data: {} };
  const state = {
    tick: 60, simTime: 1, mode: 'flight', run: { kind: 'adventure' }, playerId: 1, player: {},
    world: { currentSectorId: 'sector_vesta_forge' }, entities: new Map([[1, player]]),
  };
  const host = Object.assign(Object.create(collisionConsequences), { state, bus });
  const step = () => updateAdventureArenaSites(state, bus, SIM_DT, null);
  return { state, player, step, host, events: (name) => events.filter((e) => e.name === name).map((e) => e.payload) };
}

test('Forge banks top up normal speed once, with one signed feedback cue and no extra fitted bounce', () => {
  const h = fixture(forge);
  h.step();
  assert.match(h.events('toast')[0].text, /bank rocks and wrecks/);
  const body = { id: 2, type: 'wreck', pos: { ...forge }, vel: { x: -10, z: 28 },
    physicsBody: { dynamic: true, mass: 25 } };
  const wall = { id: 3, physicsBody: { dynamic: false } };
  const hit = { backend: 'rapier-dynamic', aId: body.id, bId: wall.id,
    normal: { x: 2, z: 0 }, preSolveClosingSpeed: 200, pos: { x: -462, z: 17104 } };
  const bank = () => h.host._tellLoadBank(body, wall, hit, h.state.tick);
  bank();
  bank();
  const kicks = consumePhysicsCommand(body).impulses;
  assert.equal(kicks.length, 1, 'the second plate cannot add the same impulse twice');
  assert.equal(kicks[0].x, -80 * 25, '90 WU/s desired, 10 already returned by Rapier');
  assert.equal(Math.abs(kicks[0].z), 0, 'the tangent stays untouched');
  assert.deepEqual(body.vel, { x: -10, z: 28 });
  const cues = h.events('combat:wallBank');
  assert.equal(cues.length, 1);
  assert.deepEqual(cues[0].pos, hit.pos);
  assert.equal(cues[0].normal.x, -1);
  assert.equal(cues[0].bounceSpeed, 90);
  h.state.tick += 40;
  Object.assign(hit, { aId: wall.id, bId: body.id, preSolveClosingSpeed: 900 });
  body.vel.x = 0;
  bank();
  assert.equal(consumePhysicsCommand(body).impulses[0].x, 120 * 25, 'opposite normal, bounded return');
  h.state.tick += 40;
  body.carry = { bounce: 1 };
  bank();
  assert.equal(consumePhysicsCommand(body), null);
  assert.equal(body.carry.bounce, 1, 'the fitted rank keeps its own spend');
});

test('Forge bank needs a live room, an eligible loose body, a fixed face and a meaningful impact', () => {
  const h = fixture(forge);
  const body = { id: 2, type: 'asteroid', pos: { ...forge }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: true, mass: 20 } };
  const wall = { id: 3, physicsBody: { dynamic: false } };
  const hit = { aId: body.id, bId: wall.id, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 180 };
  const expectQuiet = () => {
    h.host._tellLoadBank(body, wall, hit, ++h.state.tick);
    assert.equal(consumePhysicsCommand(body), null);
    assert.equal(h.events('combat:wallBank').length, 0);
  };
  expectQuiet();
  h.step();
  body.pos.x += 521;
  expectQuiet();
  body.pos.x = forge.x;
  wall.physicsBody.dynamic = true;
  expectQuiet();
  wall.physicsBody.dynamic = false;
  body.type = 'ship';
  expectQuiet();
  body.type = 'debris';
  hit.preSolveClosingSpeed = 39;
  expectQuiet();
  hit.preSolveClosingSpeed = 180;
  hit.normal.x = 0;
  expectQuiet();
  hit.normal.x = 1;
  h.state.run.kind = 'survival';
  expectQuiet();
  h.state.run.kind = 'adventure';
  h.player.pos.x += 521;
  h.step();
  expectQuiet();
});

test('Slag crossings send a short cold or hot mark only for the pilot and the live load', () => {
  const h = fixture({ x: slag.x - 15, z: slag.z });
  h.state.player.tether = { active: true, targetId: 2 };
  for (const id of [2, 3, 4]) h.state.entities.set(id, {
    id, type: 'asteroid', vel: { x: 0, z: 0 }, pos: { x: slag.x - 16, z: slag.z + id * 10 },
    radius: 80, data: {}, mass: 30,
  });
  const marker = { id: 5, pos: { ...h.player.pos }, vel: { x: 5, z: 0 }, physicsBody: false };
  h.state.entities.set(marker.id, marker);
  h.step();
  for (let n = 0; n < 6; n++) { h.state.simTime += 0.1; h.step(); }
  for (const body of h.state.entities.values()) body.pos.x = slag.x;
  h.step();
  h.step();
  const marks = h.events('presentation:vfxCue');
  assert.equal(consumePhysicsCommand(marker), null, 'the cold field ignores nonphysical markers');
  assert.deepEqual(marks.map((cue) => [cue.targetId, cue.thermalKind]),
    [[1, 'coolant'], [2, 'coolant'], [1, 'heat'], [2, 'heat']]);
  assert.equal(consumePhysicsCommand(h.player).impulses[0].x, 30 * h.player.mass,
    'crossing exactly at the centre still delivers the outward kick');
  const sprites = [];
  const owner = Object.assign(Object.create(vfx), {
    _scene: {}, _spawnSprite: (...args) => { sprites.push(args); return {}; },
  });
  for (const mark of marks) {
    const wire = projectBridgeEvent('presentation:vfxCue', mark);
    assert.equal(wire.lane, 'presentation');
    assert.equal(wire.dropped, false);
    owner._onPresentationCue(wire.flat);
    assert.ok(owner._lastThermalMark.life <= 0.6 && owner._lastThermalMark.radius <= 52);
    assert.equal(owner._lastThermalMark.lights, 0);
    assert.equal(owner._lastThermalMark.color, mark.thermalKind === 'coolant' ? '#7ec8e8' : '#e85a20');
    assert.equal(sprites.at(-1)[1], mark.pos.x);
    assert.equal(sprites.at(-1)[3], mark.pos.z);
  }
  assert.equal(sprites.length, 4);
});

async function arenaRuntime(t, center) {
  const runtime = createAuthoritativeRuntime({ seed: 468, systems: [collisionConsequences, tumbleStates, physics, combat] });
  t.after(() => runtime.dispose());
  const { state } = runtime;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.world.currentSectorId = 'sector_vesta_forge';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.playerId = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, player: state.player, pos: { x: center.x, z: center.z - 230 },
  })).id;
  assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
  return runtime;
}

function spawnRock(runtime, x, z, vx, vz, fixed = false) {
  const radius = fixed ? 56 : 12;
  const mass = fixed ? 4000 : 35;
  return runtime.spawn({
    type: 'asteroid', team: 9, pos: { x, z }, vel: { x: vx, z: vz }, radius, mass, collides: true,
    hull: 1e6, hullMax: 1e6, data: {},
    physicsBody: { schemaVersion: 1, radius, mass, inertiaY: 12000, dynamic: !fixed, ccd: !fixed,
      material: fixed ? 'station' : 'rock', revision: 0 },
  });
}

test('Rapier returns a loose rock faster off a Forge plate than an identical plate outside', async (t) => {
  const runtime = await arenaRuntime(t, forge);
  const { state, bus } = runtime;
  const banks = [];
  bus.on('combat:wallBank', (p) => banks.push(p));
  const tracks = [forge.z, forge.z + 630].map((z) => {
    spawnRock(runtime, forge.x, z, 0, 0, true);
    return spawnRock(runtime, forge.x - 160, z, 180, 0);
  });
  const contacts = new Set();
  bus.on('physics:impact', (p) => { contacts.add(p.aId); contacts.add(p.bId); });
  for (let n = 0; n < 60; n++) {
    updateAdventureArenaSites(state, bus, SIM_DT, null);
    runtime.step(SIM_DT);
  }
  const [inside, outside] = tracks;
  assert.ok(tracks.every((rock) => contacts.has(rock.id)), 'both control lanes struck a fixed plate');
  assert.deepEqual(banks.map((b) => b.entityId), [inside.id]);
  const wire = projectBridgeEvent('combat:wallBank', banks[0]);
  assert.equal(wire.dropped, false);
  const cue = wire.flat;
  assert.ok(Math.hypot(cue.pos.x - forge.x, cue.pos.z - forge.z) < 80, 'sparks stay at the plate in world space');
  assert.ok(cue.normal.x < -0.9, 'the hit throws sparks back toward the approaching load');
  t.diagnostic(`Forge rebound ${-inside.vel.x} WU/s, control ${-outside.vel.x} WU/s`);
  assert.ok(inside.vel.x < -65 && inside.vel.x > -95, `Forge rebound ${inside.vel.x}`);
  assert.ok(outside.vel.x > -50 && outside.vel.x <= 0, `ordinary rebound ${outside.vel.x}`);
});

test('Rapier slows a loose body on the cold side of Slag while the hot side coasts', async (t) => {
  const runtime = await arenaRuntime(t, slag);
  const { state, bus } = runtime;
  const cold = spawnRock(runtime, slag.x - 200, slag.z, 0, 60);
  const hot = spawnRock(runtime, slag.x + 200, slag.z, 0, 60);
  for (let n = 0; n < 30; n++) {
    updateAdventureArenaSites(state, bus, SIM_DT, null);
    runtime.step(SIM_DT);
  }
  t.diagnostic(`Slag after 30 steps, cold ${cold.vel.z} WU/s, warm ${hot.vel.z} WU/s`);
  assert.ok(cold.vel.z > 25 && cold.vel.z < 35, `cold speed ${cold.vel.z}`);
  assert.ok(hot.vel.z > 55, `coasting speed ${hot.vel.z}`);
});
