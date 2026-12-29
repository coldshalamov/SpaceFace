import test from 'node:test';
import assert from 'node:assert/strict';
import { createTacticalAISystem, shapeAdventureSenseManeuverRequest } from '../src/systems/tacticalAI.js';
import { ADVENTURE_LEASH_WU, LOST_PLAYER_RETURN_S, SENSE_STATE, evaluateAdventureSense } from '../src/ai/adventureSenses.js';
import { PALLET_JACK } from '../src/data/palletJack.js';
import { dressingBlocksManeuver } from '../src/core/physicalObstacleQuery.js';

function fixture({ specialist = true, interval = 2, sensed = null, contacts = [], production = false } = {}) {
  const actor = { id: 2, type: 'ship', alive: true, team: 1, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 20, data: { ai: { passive: false },
      intent: { fire: false }, combat: {}, weapons: [],
      ...(specialist ? { lootTableId: PALLET_JACK.enemyId, palletJack: { phase: 'approach',
        flightPoint: { x: 100, z: 0 }, flightVelocity: { x: 0, z: 0 }, faceAngle: 0, loaded: false } } : {}) } };
  const state = { tick: 0, simTime: 0, playerId: 1, player: { heat: 0 },
    entities: new Map([[actor.id, actor]]), entityList: [actor], combat: { trace: { events: [] } } };
  const requests = []; let selections = 0;
  const options = { seed: 79,
    config: { runtime: { decisionIntervalTicks: interval, memberBatchSize: 1, memberBatchSpreadTicks: 3 }, trace: { enabled: false } },
    sensors: { frameFor(entityId, tick) { return { tick, self: { id: entityId, team: 1,
      pos: sensed?.pos ?? actor.pos, vel: sensed?.vel ?? actor.vel, rot: sensed?.rot ?? actor.rot,
      radius: actor.radius, hullFraction: 1,
      energyFraction: 1, heatFraction: 0, disabled: false, tethered: false,
      capabilities: ['drive'], subsystemFractions: {}, activity: null, roe: 'hold_fire', combatDoctrineId: null }, contacts, events: [] }; } },
    roster: { listSquads(tick) { return [{ id: 'pallet-fixture', doctrine: 'patrol', faction: 'fixture', tick,
      members: [{ id: actor.id, capabilities: ['drive'], combatDoctrineId: null, team: 1,
        alive: true, pos: actor.pos, passive: false, playerId: 1, playerTeam: 0,
        authorityOrigin: actor.pos, authorityRadius: 500 }] }]; } },
    maneuver: { request(value) { requests.push(value); return true; } },
    actionPortFactory: () => ({ list: () => { selections++; return []; }, canStart: () => ({ ok: false }), start: () => null,
      status: () => 'idle', interrupt: () => true }),
  };
  const { sensors: aiSensors, roster: aiRoster, maneuver: aiManeuver, ...defaults } = options;
  if (production) defaults.config.enemyMind = { enabled: false };
  const tactical = createTacticalAISystem(production ? defaults : options);
  tactical.init({ state, bus: null, helpers: production ? { aiSensors, aiRoster, aiManeuver } : {} });
  return { actor, state, tactical, requests, selections: () => selections,
    step() { state.tick++; state.simTime = state.tick / 60; tactical.update(1 / 60, state); return requests.at(-1); } };
}

test('Pallet waypoints reach the real planner on the hull decision slot; the goal flies between', () => {
  const h = fixture();
  try {
    const first = h.step();
    assert.ok(first.forceLocal.forward > 0, 'a load ahead produces forward force, not an idle squad hold');
    assert.equal(first.reason, 'pallet-jack-physical-freight');
    const replay = h.step();
    assert.ok(replay.forceLocal.forward > 0, 'the frozen steering goal keeps driving toward the load between decisions');
    assert.equal(replay.reason, 'pallet-jack-physical-freight');
    h.actor.data.palletJack.flightPoint = { x: -100, z: 0 };
    h.actor.data.palletJack.faceAngle = Math.PI / 2;
    const beforeDecisions = h.selections();
    let turned = null;
    for (let i = 0; i < 6 && !turned; i++) {
      const request = h.step();
      if (request.forceLocal.forward < 0) turned = request;
    }
    assert.ok(turned, 'the hull decision slot picks up the moved load waypoint');
    assert.ok(turned.torqueYaw > 0, 'the authored facing reaches actual yaw torque');
    assert.ok(h.selections() - beforeDecisions <= 2, 'the moved waypoint costs at most the scheduled selections');
  } finally { h.tactical.destroy(); }
});

test('a cached distant sensor frame cannot drive the tug through a matching live fork slot', () => {
  // Nine ticks at the normal jettison speed are enough to fly past the entire socket.
  const sensed = { pos: { x: 91, z: 0 }, vel: { x: 60, z: 0 }, rot: 0 };
  const h = fixture({ sensed });
  try {
    h.actor.pos.x = 100;
    h.actor.vel.x = 60;
    h.actor.data.palletJack.flightVelocity.x = 60;
    const request = h.step();
    assert.equal(request.forceLocal.forward, 0, 'no extra thrust when aligned and coasting with the load');
    assert.equal(request.goal.selfX, 100);
    assert.equal(sensed.pos.x, 91, 'the tactical frame stays untouched');
  } finally { h.tactical.destroy(); }
});

function freightCourse(row, initialSpeed = 0) {
  // Ceres contact at the stall. The solid centre is 16 across, 32 ahead.
  const rock = { id: 3, kind: 'hazard', tags: ['cold_dressing', 'solid'], alive: true, valid: true,
    visible: true, pos: { x: 16, z: 32 }, vel: { x: 0, z: 0 }, radius: 42, planarRadius: 42 };
  const h = fixture({ contacts: [rock], production: true, interval: 1 });
  try {
    h.state.world = { currentSectorId: 'sector_ceres_belt', dressing: { byId: new Map() } };
    if (row) h.state.world.dressing.byId.set(rock.id, { ...rock, type: 'fx', collides: true,
      physicsBody: { shape: 'ball', material: 'station', radius: rock.radius, dynamic: false }, ...row });
    const view = h.actor.data.palletJack;
    h.actor.rot = view.faceAngle = Math.PI / 2;
    view.flightPoint = { x: 67, z: 300 };
    view.flightVelocity.z = 60;
    h.actor.vel.z = initialSpeed;
    const first = h.step().goal;
    h.actor.vel.z = 5;
    const moving = h.step().goal;
    h.state.world.dressing.byId.clear();
    const removed = h.step().goal;
    return { first, moving, removed };
  } finally { h.tactical.destroy(); }
}

test('a tug pinned by a solid outside the combat roster steers off its face while the freight drifts', () => {
  const { first, moving, removed } = freightCourse({});
  assert.equal(first.strafe, 1, 'the planned clearance needs the full lateral drive');
  assert.ok(first.pointX < 0, 'steer around the left shoulder of the rock');
  assert.ok(first.pointZ > 0, 'keep moving along the freight lane');
  assert.ok(moving.pointX < 0, 'keep the detour when the first thrust breaks the stall');
  assert.equal(removed.pointX, 67, 'a retired obstacle releases the detour on the next decision');
  assert.equal(freightCourse({}, 60).first.pointX, 67, 'a passing tug stays on its course');
});

test('a stale dressing contact cannot steer a tug around a missing, distant or ghost body', () => {
  for (const row of [null, { alive: false }, { collides: false }, { homeSectorId: 'another' }, { pos: { x: 160, z: 320 } },
    { physicsBody: { shape: 'ball', material: 'massline_sensor', radius: 42, dynamic: false } }]) {
    const { first } = freightCourse(row);
    assert.equal(first.pointX, 67);
    assert.equal(first.pointZ, 300);
  }
});

test('a moving slot avoids a passage monolith only if the braking path intersects its live 3D hull', () => {
  const rock = { id: 3, type: 'fx', alive: true, collides: true, pos: { x: 0, z: 80 }, rot: 0, radius: 36,
    physicsBody: { shape: 'ball', material: 'station', radius: 36, dynamic: false },
    data: { placeId: 'place_rock_silicate_monolith', passageStoneScale: 3 } };
  const tug = { id: 2, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 60 }, radius: 20, flightModel: { reverseAccel: 30 } };
  const state = { world: { dressing: { byId: new Map([[rock.id, rock]]) } }, entities: new Map([[tug.id, tug]]) };
  const blocks = () => dressingBlocksManeuver(state, rock.id, tug, false, true);
  assert.equal(blocks(), true, '60 units of braking travel reach the stone');
  assert.equal(dressingBlocksManeuver(state, rock.id, tug, false, false), false, 'ordinary steering stays unchanged');
  tug.pos.y = 125;
  assert.equal(blocks(), false, 'passing above the same planar footprint is clear');
  tug.pos.y = 0;
  tug.vel.z = -60;
  assert.equal(blocks(), false, 'moving away');
  tug.vel.z = 30;
  assert.equal(blocks(), false, '15 units of braking travel stop short');
});

test('ordinary pilots keep their normal idle squad maneuver', () => {
  const h = fixture({ specialist: false });
  try { assert.equal(h.step().forceLocal.forward, 0); }
  finally { h.tactical.destroy(); }
});

test('losing the pilot beyond the leash returns patrols to post but leaves freight steering and cold guns intact', () => {
  const h = fixture();
  try {
    const player = { id: 1, pos: { x: 0, z: 0 }, team: 0, alive: true, type: 'ship' };
    h.state.entities.set(player.id, player);
    h.state.entityList.push(player);
    const tug = h.actor;
    tug.data.palletJackActorId = PALLET_JACK.actorId;
    tug.data.ai.encounterId = 'pallet-jack:physical-freight';
    assert.equal(evaluateAdventureSense(h.state, tug, player, { nowS: 0 }).state, SENSE_STATE.ENGAGED);
    tug.pos.x = ADVENTURE_LEASH_WU + 100;
    assert.equal(evaluateAdventureSense(h.state, tug, player, { nowS: LOST_PLAYER_RETURN_S + 1 }).state,
      SENSE_STATE.RETURNING);
    const request = h.step();
    assert.ok(request.forceLocal.forward < 0, 'overshoot needs reverse thrust');
    assert.equal(request.targetHeading, tug.data.palletJack.faceAngle);
    assert.equal(request.holdFire, true);

    const ordinary = shapeAdventureSenseManeuverRequest({ ...request, reason: 'patrol' }, h.state);
    assert.equal(ordinary.senseMode, 'return_to_post');
    assert.equal(ordinary.forceLocal.forward, 0.75);
    assert.equal(ordinary.targetHeading, Math.PI);
    assert.equal(ordinary.holdFire, true);
  } finally { h.tactical.destroy(); }
});

test('ordinary cargo payloads are sensed as objectives; unrelated payloads, empty cargo, and out-of-range loads are not', async () => {
  const { createSimulation } = await import('../src/core/sim.js');
  const { aiPorts } = await import('../src/systems/aiPorts.js');
  const { spawnJettisonedCargoPod } = await import('../src/systems/lootShards.js');
  const sim = createSimulation({ seed: 79, systems: [aiPorts] });
  try {
    const actor = sim.spawn({ type: 'ship', team: 1, hull: 160, hullMax: 160, radius: 20,
      mass: 100, pos: { x: 0, z: 0 }, data: { ai: { sensorRange: 700 }, weapons: [] } });
    const helpers = sim.registry.ctx.helpers;
    const cargo = spawnJettisonedCargoPod(sim.state, { commodityId: 'cmdty_electronics', amount: 3,
      unitMass: 20, pos: { x: 50, z: 0 }, vel: { x: -5, z: 0 } }, helpers);
    const unrelated = sim.spawn({ type: 'payload', pos: { x: 70, z: 0 }, radius: 3, mass: 20, data: {} });
    const empty = sim.spawn({ type: 'payload', pos: { x: 80, z: 0 }, radius: 3, mass: 20,
      data: { kind: 'cargo', commodityId: 'cmdty_electronics', amount: 0 } });
    const far = spawnJettisonedCargoPod(sim.state, { commodityId: 'cmdty_electronics', amount: 3,
      unitMass: 20, pos: { x: 2000, z: 0 } }, helpers);
    const frame = helpers.aiSensors.frameFor(actor.id, sim.state.tick);
    const target = frame.contacts.find(contact => contact.id === cargo.id);
    assert.equal(target?.kind, 'objective');
    assert.deepEqual(target.vel, { x: -5, z: 0 });
    // Solid non-cargo payloads read as navigation hazards (ce28f74785dd), never objectives.
    for (const other of [unrelated, empty]) {
      const seen = frame.contacts.find(c => c.id === other.id);
      assert.equal(seen?.kind, 'hazard');
    }
    assert.equal(frame.contacts.some(c => c.id === far.id), false);
  } finally { sim.dispose(); }
});
