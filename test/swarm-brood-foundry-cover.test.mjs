import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { BROOD_ATTACK_ARRIVAL_S, createBroodEngine } from '../src/systems/swarmBrood.js';

// Exercise the same 80-unit attack either across the back wall or through
// the opening between the two jambs. Only the Brood owner advances.
function encounter(wave, family, doorway = false) {
  const seed = 4242, state = createGameState(seed);
  const pilot = {
    id: state.nextEntityId++, alive: true, type: 'ship', team: 0, radius: 6, mass: 400,
    pos: { x: -1900, y: 0, z: -2200 }, vel: { x: 0, z: 0 },
  };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.entityList.push(pilot);
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true, shipLike: [pilot], asteroids: [], stations: [] };
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { phase: 'active', wave, arenaId: FOUNDRY_ARENA_ID });
  state.mode = 'flight';
  const hall = ensureFoundryHall(state);
  let back;
  for (const piece of hall.solids) {
    if (piece.hallPiece !== 'gatehouse') continue;
    const wall = {
      id: state.nextEntityId++, type: 'station', alive: true, collides: true, pos: piece.pos, radius: piece.radius,
      physicsBody: { dynamic: false, material: 'station', radius: piece.radius, collisionProxyManifest: piece.collisionProxyManifest },
      data: { foundryHallBox: { hx: piece.halfX, hz: piece.halfZ } },
    };
    state.entities.set(wall.id, wall);
    state.entityList.push(wall);
    state.entityIndex.stations.push(wall);
    if (piece.id === 'foundry_gatehouse_back') back = wall;
  }
  const x = doorway ? hall.gateDoor.pos.x : back.pos.x;
  const sign = doorway ? -1 : 1;
  pilot.pos.x = x + sign * 36;
  pilot.pos.z = back.pos.z;
  const hits = [], kills = [], bus = createBus();
  const engine = createBroodEngine({
    bus, getState: () => state, fieldList: () => null,
    routeDamage(request) { hits.push(request.origin.id); return { ok: true }; },
  });
  engine.prepareWave(state.run, wave);
  engine.spawnWave(state);
  state.simTime += BROOD_ATTACK_ARRIVAL_S;
  const { body, beamLanes } = engine.census();
  const i = body.family.findIndex((f, j) => body.alive[j] && body.liveFamilyId[f] === family);
  assert.ok(i >= 0, family);
  // Move the attacker out of the spawn cluster before retiring neighbours
  // whose death bursts can otherwise destroy the turret.
  body.px[i] = body.teleX[i] = x - sign * 44;
  body.pz[i] = body.teleZ[i] = back.pos.z;
  body.vx[i] = family === 'sawblade' ? sign * 120 : 0;
  body.vz[i] = body.timer[i] = 0;
  for (let j = 0; j < body.alive.length; j++) {
    if (body.alive[j] && j !== i) engine._killDirectForTest(j, 'terrain');
  }
  assert.ok(body.alive[i]);
  bus.on('swarm:broodKills', receipt => kills.push(receipt));
  function advance(ticks) {
    for (let n = 0; n < ticks; n++) {
      state.simTime += 1 / 60;
      state.tick++;
      engine.step(state);
    }
  }
  return { body, i, hits, kills, advance, back, beamLanes };
}

test('a Charger spends its committed pass on the steel before it can hit the pilot', () => {
  const { body, i, hits, kills, advance, back } = encounter(7, 'charger');
  advance(80);
  assert.deepEqual(hits, []);
  assert.equal(body.alive[i], 0);
  assert.ok(Math.abs(body.px[i] - (back.pos.x - back.data.foundryHallBox.hx - body.liveFamilyRadius[body.family[i]])) < .001);
  assert.deepEqual(kills.map(k => k.cause), ['terrain']);
});

test('a sawblade rebounds from the back wall without biting through it', () => {
  const { body, i, hits, advance, back } = encounter(32, 'sawblade');
  advance(60);
  assert.deepEqual(hits, []);
  assert.ok(body.alive[i] && body.vx[i] < 0 && body.px[i] < back.pos.x - 44);
});

test('the drawn beam stops at steel and extends immediately once cover is removed', () => {
  const { beamLanes, advance, hits, back } = encounter(64, 'beam_turret');
  advance(94);
  const b = beamLanes.alive.indexOf(1);
  assert.ok(b >= 0 && beamLanes.reach[b] > 0 && beamLanes.reach[b] < 40);
  advance(9);
  assert.deepEqual(hits, []);
  back.collides = false;
  advance(1);
  assert.equal(beamLanes.reach[b], beamLanes.range[b]);
  assert.deepEqual(hits, ['machine_beam']);
});

for (const [wave, family, source] of [[7, 'charger', 'brood_charger'], [32, 'sawblade', 'machine_sawblade'], [64, 'beam_turret', 'machine_beam']]) {
  test(`${family} still hits through the clear gatehouse doorway`, () => {
    const { hits, advance } = encounter(wave, family, true);
    advance(family === 'beam_turret' ? 125 : 80);
    assert.deepEqual(hits, [source]);
  });
}
