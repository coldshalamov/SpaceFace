import test from 'node:test';
import assert from 'node:assert/strict';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';
import { reserveFracture } from '../src/systems/hullFracture.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryBreachId, FOUNDRY_START_PRESS_ID } from '../src/data/foundryHall.js';
import { prepareFoundryPressApproach } from '../src/systems/foundryGate.js';
import { queryRoomSolid } from '../src/core/entityQuery.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import * as THREE from 'three';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundryBreaches } from '../src/render/arenaSets/foundryBreach.js';

test('Foundry patched steel opens under live fire and a flying rock, leaving solid towable steel', async t => {
  const { runtime, state, bus, player } = await bootFoundrySwarm();
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  const covers = hall.solids.filter(s => s.breach);
  assert.equal(covers.length, 83, 'every ingot stack, machine bed and sawn column is patched');
  assert.ok(covers.every(s => s.hallPiece === 'obstacle'));
  const events = [], kills = [], contacts = [];
  bus.on('survivalArena:breach', e => events.push(e));
  bus.on('entity:killed', e => kills.push(e.id));
  bus.on('physics:impact', e => contacts.push([e.aId, e.bId, e.preSolveClosingSpeed]));
  const target = covers.find(s => s.id === 'foundry_start_ingots_5');
  const panel = queryRoomSolid(state, 'survival-room-w0-' + target.id);
  const press = hall.presses.find(p => p.id === FOUNDRY_START_PRESS_ID);
  const approachTo = ({ x, z }) => prepareFoundryPressApproach(state, {
    via: [], offset: { x: x - press.pos.x, z: z - press.pos.z },
  }, 8);
  const from = { x: target.pos.x, z: target.pos.z + target.halfZ + 24 };
  const approach = approachTo(from);
  assert.ok(approach);
  assert.equal(approach.clear(from, target.pos), false);
  assert.equal(approachTo(target.pos), null, 'the patch blocks a new route');
  const rows = buildFoundryLevelRows();
  const { start } = rows.breaches.find(b => b.piece.id === target.id);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), rows.blocks.length);
  const view = createFoundryBreaches(mesh, rows.blocks, rows.breaches);
  const present = dt => {
    view.begin();
    for (const e of state.entityList) if (e.alive) view.observe(e);
    view.frame(dt, hall.at);
  };
  present(DT);
  assert.equal(mesh.instanceMatrix.version, 0, 'unchanged steel needs no uploads');
  const fire = damage => {
    const pos = { x: panel.pos.x, z: panel.pos.z + 38 };
    runtime.spawn({ type: 'projectile', pos, vel: { x: 0, z: -700 }, ownerId: player.id, team: player.team,
      collides: true, radius: 0.7, ttl: 1, data: { damage, damageType: 'kinetic', kind: 'bullet',
        weaponId: 'wpn_pulse_laser_s', maxDistance: 500, spawnPos: { ...pos } } });
    for (let n = 0; n < 4; n++) runtime.step(DT);
  };
  fire(13);
  assert.ok(panel.alive && panel.hull < panel.hullMax, 'a short burst dents the patch, hull ' + panel.hull);
  const held = [reserveFracture(state, 12)];
  runtime.step(DT);
  held.push(reserveFracture(state, 12));
  runtime.step(DT);
  held.push(reserveFracture(state, 7));
  fire(90);
  assert.ok(panel.alive && panel.hull > 0 && hall.solids.includes(target));
  assert.equal(events.length, 0);
  assert.equal(kills.includes(panel.id), false);
  assert.equal(queryRoomSolid(state, foundryBreachId(target.id, 1)), null);
  for (const reservation of held) reservation.cancel();
  fire(90);
  assert.equal(events.length, 1);
  assert.equal(events[0].rammed, false);
  assert.equal(kills.includes(panel.id), false);
  assert.ok(!state.entities.has(panel.id));
  assert.equal(approach.clear(from, target.pos), true, 'a route already under way sees the hole');
  assert.ok(approachTo(target.pos), 'new routes can use the breach immediately');
  const wall = covers.find(s => s.obstacle === 'bed' && s.halfX > s.halfZ);
  const { x, z } = wall.pos;
  const rock = runtime.spawn({ type: 'asteroid', radius: 12, mass: 65, hull: 500, hullMax: 500,
    pos: { x, z: z + 75 }, vel: { x: 0, z: -360 }, collides: true,
    physicsBody: { dynamic: true, mass: 65, radius: 12, ccd: true, material: 'rock' } });
  for (let n = 0; n < 24; n++) runtime.step(DT);
  assert.equal(events.length, 2, JSON.stringify([rock.pos, contacts.filter(c => c.includes(rock.id))]));
  assert.equal(events[1].rammed, true);
  assert.ok(rock.pos.z < z, 'the rock carries on through the hole ' + JSON.stringify(rock.pos));
  for (const s of [target, wall]) {
    assert.ok(!hall.solids.includes(s));
    for (const side of [-1, 1]) {
      const scrap = queryRoomSolid(state, foundryBreachId(s.id, side));
      assert.ok(scrap?.alive && scrap.collides && scrap.data.masslineTetherable);
      assert.ok(scrap.mass >= 45 && scrap._noMesh);
    }
  }
  const chunk = queryRoomSolid(state, foundryBreachId(target.id, 1));
  present(0.12);
  const transform = new THREE.Matrix4();
  mesh.getMatrixAt(start + 2, transform);
  assert.ok(Math.abs(transform.elements[12] - (chunk.pos.x - hall.at.x)) < 0.001);
  assert.ok(Math.abs(transform.elements[14] - (chunk.pos.z - hall.at.z)) < 0.001);
  mesh.getMatrixAt(start + 4, transform);
  assert.ok(transform.elements[13] > rows.blocks[start + 4][1], 'the infill spins up');
  present(1);
  mesh.getMatrixAt(start + 4, transform);
  assert.ok(transform.elements[13] < -100, 'no phantom steel across the lane');
  const pursuer = runtime.spawn({ ...makeShipEntitySpec('ship_hornet', {
    pos: { x: chunk.pos.x, z: chunk.pos.z - 56 }, factionId: 'faction_pirates',
  }), vel: { x: chunk.vel.x, z: chunk.vel.z + 220 } });
  const before = chunk.vel.z;
  for (let i = 0; i < 35; i++) runtime.step(DT);
  assert.ok(contacts.some(pair => pair.includes(chunk.id) && pair.includes(pursuer.id)),
    JSON.stringify([state.tick, state.mode, state.run.phase, chunk.pos, chunk.vel, pursuer.pos, pursuer.vel, contacts.filter(c => c.includes(chunk.id))]));
  assert.ok(!chunk.alive || chunk.vel.z > before + 2, 'the pursuer must shove real mass, or smash it, to get through');
  assert.ok(!pursuer.alive || Math.hypot(pursuer.vel.x, pursuer.vel.z) < 110, 'and it pays with most of its speed, or its hull');
  const arena = runtime.getSystem('survivalArena');
  const other = queryRoomSolid(state, foundryBreachId(target.id, -1));
  assert.ok(other.alive);
  arena._onWavePlanned({ wave: 2, plan: { ...state.run.wavePlan, wave: 2 } });
  assert.equal(queryRoomSolid(state, 'survival-room-w0-' + wall.id), null);
  assert.equal(queryRoomSolid(state, foundryBreachId(target.id, -1)), other);
  arena._teardown('new_game');
  assert.equal(other.alive, false);
});

test('a mined column topples: its top drum falls through the ships and comes to rest on the deck', async t => {
  const { runtime, state, player } = await bootFoundrySwarm();
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  for (const e of state.entityList) if (e.type === 'ship' && e.id !== player.id) e.alive = false;
  const column = hall.solids.find(s => s.id === 'foundry_obstacle_87');
  assert.ok(column.breach.column);
  const panel = queryRoomSolid(state, 'survival-room-w0-' + column.id);
  const at = { ...column.pos };
  Object.assign(player.pos, { x: at.x, z: at.z + 200 });
  const victim = runtime.spawn({ ...makeShipEntitySpec('ship_wasp', { pos: { x: at.x, z: at.z - 58 }, factionId: 'faction_pirates' }), vel: { x: 0, z: 0 } });
  runtime.step(DT);
  noteSwarmPilotAction(state);
  const hull = victim.hull + victim.shield;
  assert.ok(runtime.getSystem('survivalArena').breakCover(panel, player.id, {
    hit: { pos: { x: at.x, z: at.z + 26 } }, source: { kind: 'impulse_charge' }, channels: { kinetic: 80 } }));
  const [foot, top] = [-1, 1].map(side => queryRoomSolid(state, foundryBreachId(column.id, side)));
  assert.ok(top.pos.y > foot.pos.y + 30, 'one drum stands on the other');
  assert.ok(top.vel.z < foot.vel.z * 3, 'the top goes over, the foot barely moves');
  let met = null;
  for (let i = 0; i < 180; i++) {
    runtime.step(DT);
    if (met == null && (!victim.alive || victim.hull + victim.shield < hull)) met = i;
  }
  assert.ok(met != null && met < 60, 'it lands on the ship behind it, tick ' + met);
  assert.ok(Math.abs(top.pos.y - foot.pos.y) < 8, 'both lie on the deck: ' + [top.pos.y, foot.pos.y]);
  assert.ok(top.pos.z < at.z - 40, 'it fell away from the blast: ' + top.pos.z);
});

// The owner's own story: mine a wall, blow it, and the wall takes out the ship behind it.
test('a Bomb sticks to a wall and blows its steel through the ship on the far side', async t => {
  const { runtime, state, bus, player } = await bootFoundrySwarm();
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  for (const e of state.entityList) if (e.type === 'ship' && e.id !== player.id) e.alive = false;
  runtime.step(DT);
  const breaches = [];
  bus.on('survivalArena:breach', e => breaches.push(e));
  for (const id of ['foundry_start_ingots_4', hall.solids.find(s => s.obstacle === 'bed' && s.halfX > s.halfZ).id]) {
    const wall = hall.solids.find(s => s.id === id);
    const panel = queryRoomSolid(state, 'survival-room-w0-' + id);
    const seat = { x: wall.pos.x, z: wall.pos.z + wall.halfZ + 70 };
    Object.assign(player.pos, seat);
    player.vel.x = player.vel.z = 0;
    const victim = runtime.spawn({ ...makeShipEntitySpec('ship_wasp', {
      pos: { x: wall.pos.x - 14, z: wall.pos.z - wall.halfZ - 60 }, factionId: 'faction_pirates' }), vel: { x: 0, z: 0 } });
    runtime.step(DT);
    Object.assign(player.pos, seat);
    state.player.cargo.items.cmdty_impulse_charge = 1;
    state.input.aimAngle = -Math.PI / 2;
    state.input.aimWorld = { x: wall.pos.x, z: wall.pos.z };
    state.input.actions.chargeThrow = true;
    for (let i = 0; i < 70; i++) runtime.step(DT);
    const bomb = state.entityList.find(e => e.type === 'charge' && e.alive);
    assert.equal(bomb?.data.hostId, panel.id, 'the Bomb holds to the steel face');
    assert.ok(bomb.pos.z - wall.pos.z - wall.halfZ < 8, 'at the face, not out on a bounding circle');
    state.input.actions.chargeDetonate = true;
    for (let i = 0; i < 3; i++) { runtime.step(DT); state.input.actions.chargeDetonate = false; }
    assert.equal(panel.alive, false, id + ' gives to one Bomb');
    assert.ok(breaches.some(b => b.id === id && b.blasted));
    for (const side of [-1, 1]) {
      const slab = queryRoomSolid(state, foundryBreachId(id, side));
      assert.ok(slab.vel.z < -100, 'the steel leaves on the far side of the blast, ' + slab.vel.z);
      assert.equal(slab.data.lastThrowerId, player.id, 'and it is the pilot who threw it');
    }
    for (let i = 0; i < 90; i++) runtime.step(DT);
    assert.ok(!victim.alive || victim.hull + (victim.shield || 0) < 130, 'the ship behind the wall pays for it');
    victim.alive = false;
    for (let i = 0; i < 380; i++) runtime.step(DT);
  }
});
