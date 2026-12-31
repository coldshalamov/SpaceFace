import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createFoundryLevel } from '../src/systems/foundryLevel.js';

test('one bell per lamp, then one late call at an intact door and none after it falls', () => {
  const bus = createBus();
  const run = { kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: 73311,
    wave: 1, retireToken: 1, telemetry: { foundryLevel: { through: 4 } } };
  const state = { run, entities: new Map(), simTime: 0, tick: 0, player: {} };
  ensureFoundryHall(state);
  const lamp = { id: 32, alive: true, data: {}, pos: { x: 7, z: 8 } };
  const level = createFoundryLevel({ state, bus, _roomIds: [], _spawnRoomSolid: () => lamp });
  const rings = [], late = [], walls = [], cues = [];
  bus.on('audio:cue', p => cues.push(p.id));
  bus.on('foundry:gateRung', p => rings.push(p));
  bus.on('foundry:lateShips', p => late.push(p));
  bus.on('foundry:wall', p => walls.push(p));
  level.startStage(run.wave);
  state.player.tether = { active: true, targetId: lamp.id };
  level.update(state);
  level.update(state);
  assert.deepEqual(rings.map(p => p.wave), [1]);
  assert.deepEqual(cues, ['sfx_core_bell']);
  run.wave = 3;
  level.startStage(run.wave);
  level.noteProgress({ wave: run.wave, remaining: 0 });
  level.update(state);
  assert.equal(late[0]?.wallId, 'fuel_wall');
  assert.equal(late[0]?.serial, 0);
  assert.ok(level.openWall('fuel_wall', 'dart', { bodyId: 51, byPilot: true }));
  state.simTime += 12;
  level.update(state);
  assert.equal(late.length, 1);
  assert.deepEqual(walls.filter(p => p.how === 'dart').map(p => [p.wallId, p.to, p.bodyId]),
    [['fuel_wall', 'open', 51]]);
});

test('a heavy strike peels one strap and only leaving the Weighbridge asks to end the break', () => {
  const bus = createBus();
  const run = { kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: 73311,
    wave: 4, retireToken: 8, telemetry: { foundryLevel: { through: 4 } } };
  const pilot = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const state = { run, entities: new Map([[1, pilot]]), entityList: [pilot], playerId: 1, simTime: 0, tick: 1 };
  const hall = ensureFoundryHall(state);
  const level = createFoundryLevel({ state, bus });
  const straps = [], leave = [];
  bus.on('foundry:strap', p => straps.push(p));
  bus.on('run:breathEndRequested', p => leave.push(p));
  level.startStage(run.wave);
  const wall = hall.innerWalls.find(piece => piece.wallId === 'west_freight');
  state.entities.set(2, { id: 2, type: 'asteroid', alive: true, physicsBody: { mass: 80, dynamic: true }, radius: 10, data: {},
    occupantGeneration: 1, pos: { ...wall.pos }, vel: { x: -90, z: 0 } });
  state.entities.set(3, { id: 3, data: { roomToyId: wall.id } });
  level.noteImpact({ aId: 2, aGeneration: 1, bId: 3, tick: 1, preSolveClosingSpeed: 90,
    normal: { x: -1, z: 0 }, pos: wall.pos });
  level.settleImpacts({ tick: 1 });
  assert.deepEqual(straps.map(p => [p.bodyId, p.mass, p.left]), [[2, 80, 2]]);
  level.openWall('west_freight', 'body');
  level.endRound(run.wave);
  run.phase = 'draft';
  pilot.pos = { x: hall.at.x - 1320, z: hall.at.z + 680 };
  level.update(state);
  assert.equal(leave.length, 0);
  pilot.pos.x = hall.at.x;
  level.update(state);
  level.update(state);
  assert.deepEqual(leave, [{ wave: 4, runToken: 8 }]);
});
