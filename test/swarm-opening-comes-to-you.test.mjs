// The first minute decides everything: whatever the pilot does in the first ten seconds, a pack is in the
// picture and diving by the eighth, something is in reach of the Rope to swing through it, nothing shoots from outside the
// picture and nothing appears out of nothing on screen. Real rounds, real physics, simple pilots.
import assert from 'node:assert/strict';
import test from 'node:test';

import { FOUNDRY_PARTITION_X, foundryHallAnchorForStart, planFoundryHall } from '../src/data/foundryHall.js';
import { findFoundryDoorArrival, foundryBoostCrossing, foundryBoostObstructed } from '../src/systems/swarmSafety.js';
import { APPROACH_PILOTS, measureApproach, meets } from './helpers/swarmApproach.mjs';

test('Foundry doors distinguish a northbound boost deflected east from a deliberate turn', () => {
  const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: 0, z: 0 }) });
  const player = { id: 1, type: 'ship', radius: 14, rot: -Math.PI / 2, flags: { boosting: true },
    pos: { x: -61, z: -129 }, vel: { x: 0, z: -350 } };
  const state = { entities: new Map([[1, player]]), playerId: 1, entityList: [player],
    run: { wave: 1 }, input: { moveX: 0, moveZ: 1 } };
  // The machine behind the pilot still overlaps its bounding disc. The one
  // across the northbound path causes the real deflection on seed 73311.
  state.entityList.push({ type: 'station', radius: 39, pos: { x: -110, z: -110 } });
  assert.equal(foundryBoostObstructed(state, player, hall), false);
  state.entityList.push({ type: 'station', radius: 51, pos: { x: -119, z: -508 } });
  assert.equal(foundryBoostObstructed(state, player, hall), true);
  player.pos = { x: -54, z: -521 };
  player.vel = { x: 326, z: 47 };
  const seat = () => findFoundryDoorArrival(state, hall, { x: 1104, z: -968 }, 12);
  for (const wave of [1, 2]) {
    state.run.wave = wave;
    player.flags.boosting = true;
    state.input = { moveX: 0, moveZ: 1 };
    assert.ok(seat().z < -2000, 'the held course brings the pack through the north wall');
    state.input = { moveX: 1, moveZ: 0 };
    assert.ok(seat().x > 900, 'an intentional eastward push still chooses the east door');
    state.input.moveX = 0;
    assert.ok(seat().z < -2000, 'a centred Chase boost drives the nose');
    player.flags.boosting = false;
    assert.ok(seat().x > 900, 'without boost the ship continues along its drift');
  }
});

test('a centred Chase boost stages the pack at the passage ahead, never the freight slot', () => {
  const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: 0, z: 0 }) });
  const player = { id: 1, type: 'ship', radius: 14, rot: Math.PI / 4, flags: { boosting: true },
    pos: { x: -60, z: 26 }, vel: { x: -36, z: 154 } };
  const state = { entities: new Map([[1, player]]), playerId: 1, entityList: [player],
    run: { wave: 1 }, input: { moveX: 0, moveZ: 0, pitchIntent: 1 } };
  const crossing = foundryBoostCrossing(state, player, hall);
  assert.ok(crossing && crossing.z > 1000);
  const seat = () => findFoundryDoorArrival(state, hall, hall.gateDoor.pos, 12);
  assert.deepEqual(seat().openingCrossing, crossing);
  assert.ok(seat().x > 900 && seat().z < 450, 'they fly there from the actual blast door');
  player.rot = Math.atan2(hall.freightLane.at.z - player.pos.z, hall.at.x + FOUNDRY_PARTITION_X - player.pos.x);
  assert.equal(foundryBoostCrossing(state, player, hall), null);
  player.rot = Math.PI / 4;
  state.run.wave = 2;
  assert.equal(seat().openingCrossing, undefined, 'later rounds keep their own routes');
});

test('departing pilots draw the second pack across the floor through a real side door', () => {
  const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: 0, z: 0 }) });
  const player = { id: 1, radius: 14, type: 'ship', rot: Math.PI / 2, flags: { boosting: true },
    pos: { x: 0, z: 75 }, vel: { x: 0, z: 320 } };
  const state = { playerId: 1, entities: new Map([[1, player]]), entityList: [player],
    run: { wave: 1 }, input: { moveX: 0, moveZ: 1 } };
  const seat = () => findFoundryDoorArrival(state, hall, hall.gateDoor.pos, 12);
  const south = seat();
  const running = () => findFoundryDoorArrival(state, hall, hall.gateDoor.pos, 12, { crossingSpeed: 120 });
  const first = running(), v = first.entryVelocity;
  // Either wall can win the tie. The ship must fly inward from that
  // door and south toward its crossing, whichever one the hall chose.
  assert.ok(v.x * (first.openingCrossing.x - first.x) > 0 && v.z > 0
    && Math.abs(Math.hypot(v.x, v.z) - 210) < 1e-6,
    'a long crossing starts at sustained hunt speed, short of a distant sprint');
  // A stationary seat here looks clear. Its first half-second of flight is blocked.
  const rock = { id: 2, type: 'asteroid', radius: 12, pos: { x: first.x + v.x / 2, z: first.z + v.z / 2 } };
  state.entities.set(rock.id, rock);
  state.entityList.push(rock);
  const next = running();
  assert.ok(next.x !== first.x || next.z !== first.z);
  state.entities.delete(rock.id);
  state.entityList.pop();
  assert.ok(Math.abs(south.x) > 900 && south.z > 200, JSON.stringify(south));
  assert.ok(south.openingCrossing.z > hall.freightLane.at.z);
  assert.ok(Math.abs(south.x) < 1000, 'the pack uses the inside of the door on a long crossing');
  assert.ok(south.openingCrossing.z > 1400 && south.openingCrossing.z < 1700,
    'meet a southbound boost before the end wall');
  player.rot = -Math.PI / 4;
  player.pos = { x: 50, z: -50 };
  player.vel = { x: 170, z: -170 };
  const diagonal = seat();
  assert.equal(running().entryVelocity, undefined, 'the short turn comes out of the door under its own power');
  assert.ok(diagonal.x > 900 && diagonal.z < -700 && diagonal.openingCrossing.z < diagonal.z);
  assert.ok(diagonal.openingCrossing.x < diagonal.x && diagonal.openingCrossing.z > -1370,
    'meet the pilot on this side of the bend');
  player.rot = -Math.PI / 2;
  player.pos = { x: 0, z: -145 };
  player.vel = { x: 0, z: -365 };
  state.entityList.push({ type: 'station', radius: 51, pos: { x: 0, z: -510 } });
  const north = seat();
  assert.ok(Math.abs(north.x) > 900 && north.z < -700 && north.z > -1200, JSON.stringify(north));
  assert.equal(north.openingCrossing, undefined, 'a stopped pilot has no passage to race toward');
  assert.ok(findFoundryDoorArrival(state, hall, hall.gateDoor.pos, 12, { openingBay: true }).x < -280);
});

test('a pilot under way without his boost is met by a door ahead, never by the gatehouse behind him', () => {
  const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: 0, z: 0 }) });
  const player = { id: 1, radius: 14, type: 'ship', rot: 0, flags: {}, pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 } };
  const state = { playerId: 1, entities: new Map([[1, player]]), entityList: [player], run: { wave: 1 }, input: { moveX: 0, moveZ: 1 } };
  const seat = () => findFoundryDoorArrival(state, hall, hall.gateDoor.pos, 12);
  assert.ok(seat().x < -280, 'waiting, he is shown the gatehouse');
  player.vel = { x: 190, z: 0 };
  assert.ok(seat().x > 900, 'flying east');
  player.pos = { x: 0, z: 90 };
  player.vel = { x: 0, z: 190 };
  const south = seat();
  assert.ok(Math.abs(south.x) > 900 && south.openingCrossing.z > 500 && south.openingCrossing.z < 900,
    'flying south he is cut off where he will be, not at the end wall: ' + JSON.stringify(south));
  player.pos = { x: 0, z: -90 };
  player.vel = { x: 0, z: -190 };
  assert.ok(seat().z < -700, 'flying north');
  player.pos = { x: 48, z: -47 };
  player.vel = { x: 120, z: -120 };
  const northeast = seat();
  assert.ok(northeast.x > 900 && northeast.z < -700, 'flying northeast, never the door level behind him: ' + JSON.stringify(northeast));
  state.run.wave = 2;
  assert.ok(seat().x < -280 && seat().z > -200, 'later rounds keep their own doors');
});

for (const [who, fly] of Object.entries(APPROACH_PILOTS)) {
  test(`Foundry round one: a pilot who ${who} meets the pack by the eighth second`, { timeout: 240_000 }, async () => {
    meets(await measureApproach(fly, {}), who);
  });
}

for (const arenaId of ['lagrange_crucible', 'cryo_drift']) {
  test(`${arenaId} round one comes to a pilot who sits still`, { timeout: 240_000 }, async () => {
    meets(await measureApproach(APPROACH_PILOTS['sits still'], { arenaId }), arenaId);
  });
}
