import test from 'node:test';
import assert from 'node:assert/strict';
import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { captureFighterRows, restoredFighterRows } from '../src/ai/core/save.js';
import { setEntityDoctrine } from '../src/ai/doctrine.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { mines } from '../src/systems/mines.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { crossingRecipe } from '../src/ai/core/geometry.js';

function flight(kinds, solids = []) {
  const pilot = { id: 1, team: 0, type: 'ship', alive: true, data: {},
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 };
  const wing = kinds.map((kind, i) => ({
    id: 20 - i, team: 1, type: 'ship', alive: true, occupantGeneration: 1, radius: 14,
    pos: { x: 240, z: i * 75 }, vel: { x: 0, z: 0 }, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: kind, ai: { wingId: 'gate', huntPlayer: true,
      activity: { kind: 'attack_run', startedTick: 0 }, motive: 'arena_contract',
      engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry', approachTelegraph: 'engine_flare',
      noFireResponseWindowS: 1 } },
  }));
  const ships = [wing[0], pilot, ...wing.slice(1)];
  const state = { playerId: pilot.id, tick: 60, run: { kind: 'survival', phase: 'active' },
    entities: new Map([...ships, ...solids].map(e => [e.id, e])), entityList: [...ships, ...solids],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, physicsBodies: solids },
  };
  const brain = new AICoreBrain({ seed: 11 });
  const bus = createBus();
  function step() {
    state.simTime = ++state.tick / 60;
    for (const solid of solids) solid.collides ??= true;
    buildStepSpatialQuery(state);
    brain.step(state, { bus }, ships, state.tick);
  }
  return { state, bus, brain, pilot, wing, step };
}

test('a Dart lights the last visible lane, then cannot steer, brake or strafe away a hit', () => {
  const { state, brain, bus, step, wing: [dart], pilot } = flight(['detonator_dart']);
  const phases = [];
  bus.on('ai:doctrinePhase', e => phases.push(e.phase));
  for (let i = 0; i < 110 && !phases.length; i++) step();
  const rec = brain.records.get(dart.id);
  assert.equal(phases.at(-1), 'fuse_cue');
  // The Dart can still track a visible sidestep until commit. Lose sight
  // before moving so its last visible lane remains the original one.
  state.massline2 = { cloak: { active: true, radius: 50 } };
  pilot.pos.z += 180;
  step();
  assert.equal(rec.searching, true);
  assert.ok(Math.cos(rec.req.targetHeading) < -0.999);
  for (let i = 0; i < 50 && rec.phase !== PACK_PHASE.STRIKE; i++) step();
  assert.equal(rec.phase, PACK_PHASE.STRIKE);
  assert.deepEqual([rec.strikeX, rec.strikeZ], [-1, 0]);
  assert.ok(rec.req.forceLocal.forward > 0);
  dart.vel.z = 300;
  dart.rot = 0.66;
  step();
  assert.deepEqual(rec.req.forceLocal, { forward: 0, right: 0 });
  assert.equal(rec.req.torqueYaw, 0);
  assert.equal(rec.req.brake, false);
  for (let i = 0; i < 100 && rec.phase === PACK_PHASE.STRIKE; i++) step();
  assert.equal(phases.at(-1), 'breakaway');
});

test('a broken Wasp front keeps its missing tooth through commit and Continue', () => {
  const { state, brain, wing, step, bus } = flight(Array(5).fill('wasp_swarmer'));
  for (const [i, e] of wing.entries()) e.pos.z = (i - 2) * 32;
  const flares = [];
  bus.on('ai:telegraph', e => flares.push(e));
  for (let n = 0; n < 110 && !flares.length; n++) step();
  assert.equal(flares.length, 5);
  assert.deepEqual(brain.units.map(r => r.pass.slot), [0, 1, 2, 3, 4]);
  assert.ok(flares.every(e => e.waspWing === 'gate' && e.durationTicks === 15));
  const lead = brain.units[0].entity;
  lead.alive = false;
  step();
  const rows = JSON.parse(JSON.stringify(captureFighterRows(brain, state)));
  const resumed = new AICoreBrain({ seed: 11 });
  resumed.step(state, { bus, restoredFighters: restoredFighterRows(rows, state, new Map()) },
    state.entityList, state.tick);
  for (let i = 0; i < 14; i++) {
    step();
    resumed.step(state, { bus }, state.entityList, state.tick);
  }
  for (const run of [brain, resumed]) {
    assert.deepEqual(run.units.map(r => r.pass.slot), [1, 2, 3, 4]);
    assert.deepEqual(run.units.map(r => {
      assert.equal(r.phase, PACK_PHASE.STRIKE);
      const p = r.entity.pos;
      return Math.round(p.z - p.x * r.strikeZ / r.strikeX);
    }), [-66, 66, -132, 132]);
  }
  const legacy = captureFighterRows(brain, state);
  for (const row of legacy) delete row.pass;
  const old = new AICoreBrain({ seed: 11 });
  old.step(state, { bus, restoredFighters: restoredFighterRows(legacy, state, new Map()) },
    state.entityList, state.tick);
  assert.deepEqual(old.units.map(r => r.strikeZ), brain.units.map(r => r.strikeZ));
});

test('a missed Wasp carries its line, banks away from the last fix and yields to a catch', () => {
  const { state, brain, pilot, wing: [e], step } = flight(['wasp_swarmer']);
  for (let i = 0; i < 120 && brain.records.get(e.id)?.phase !== PACK_PHASE.STRIKE; i++) step();
  const rec = brain.records.get(e.id);
  assert.equal(rec.phase, PACK_PHASE.STRIKE);
  pilot.pos.z = 65;
  e.pos.x = 0;
  step();
  assert.equal(rec.closest, 65, 'the motor records the closest fix even between decisions');
  e.pos.x = -190;
  for (let i = 0; i < 40 && rec.phase !== PACK_PHASE.RECOVER; i++) step();
  assert.equal(rec.phase, PACK_PHASE.RECOVER);
  assert.equal(rec.pass.slot, -1);
  pilot.pos.z = -90;
  for (let i = 0; i < 18; i++) step();
  assert.ok(Math.cos(rec.req.targetHeading) < -0.98, 'no immediate turn back toward a sidestep');
  for (let i = 0; i < 19; i++) step();
  assert.ok(Math.sin(rec.req.targetHeading) < -0.25, 'banks away from the remembered positive-Z fix');
  state.player = { tether: { active: true, attachmentId: 17 } };
  state.combat = { attachments: { byId: { 17: { ownerId: pilot.id, targetId: e.id, state: 'active' } } } };
  step();
  assert.equal(brain.has(e.id), false);
});

test('one ordered wing spreads solid reads, keeps all motors and breaks away after a warned burst', () => {
  const { state, brain, pilot, wing, step, bus } = flight(Array(6).fill('wasp_swarmer'));
  const told = new Set(), fired = new Set(), extended = new Set();
  bus.on('ai:telegraph', e => told.add(e.entityId));
  bus.on('ai:doctrinePhase', e => { if (e.phase === 'extend' && fired.has(e.entityId)) extended.add(e.entityId); });
  for (let i = 0; i < 188; i++) {
    step();
    if (i === 0) {
      assert.deepEqual(brain.squadShips, [pilot]);
      assert.deepEqual(brain.units.map(r => r.id), [15, 16, 17, 18, 19, 20]);
      assert.equal(brain.flightSum[4], wing.length);
    } else if (i <= 3) assert.equal(brain.lastStats.hazardQueries, 2);
    for (const e of wing) {
      assert.equal(brain.records.get(e.id).req.tick, state.tick);
      if (e.data.intent?.fire) {
        assert.ok(told.has(e.id));
        fired.add(e.id);
      }
    }
  }
  assert.ok(extended.size > 0, 'a real firing pass ends in recovery');
  const hull = wing[0];
  setEntityDoctrine(hull, { activity: { kind: 'attack_run', reason: 'swarm_fortify:siege', targetId: 41 } });
  step();
  assert.deepEqual(brain.squadShips, [hull, pilot], 'the squad planner takes the named siege order');
  assert.equal(brain.has(hull.id), false);
  assert.ok(!hull.data.ai.coreOwned && !hull.data.intent?.fire);
});

test('a Wasp brakes at the actual level box and uses the cleared lane before its next query', () => {
  const wall = { id: 44, type: 'station', alive: true, pos: { x: 185, z: 0 }, radius: 190,
    data: { levelSolidBox: { hx: 24, hz: 150 } } };
  const { brain, wing: [, hull], step } = flight(['wasp_swarmer', 'wasp_swarmer'], [wall]);
  hull.vel.x = -112;
  step();
  const rec = brain.records.get(hull.id);
  assert.equal(rec.hz[0], 209);
  assert.ok(rec.req.brake);
  const sampled = rec.hzTick;
  wall.collides = false;
  step();
  assert.equal(rec.hzTick, sampled);
  assert.equal(rec.req.brake, false);
  assert.ok(rec.req.forceLocal.forward > 0 || Math.abs(rec.req.forceLocal.right) > 0);
});

test('destroyed cover leaves the next hazard refresh and a spawn joins it', () => {
  const rock = (id, x, z) => ({ id, type: 'asteroid', alive: true, pos: { x, z }, radius: 20,
    vel: { x: 0, z: 0 }, data: {} });
  const solids = [rock(41, 140, 0)];
  const { state, brain, wing: [wasp], step } = flight(['wasp_swarmer'], solids);
  const sampled = () => {
    const rec = brain.records.get(wasp.id);
    return rec.hzBodies.slice(0, rec.hzCount).map(body => body.id);
  };
  step();
  assert.deepEqual(sampled(), [41]);
  solids[0].alive = false;
  const next = rock(42, wasp.pos.x, 120);
  solids.push(next);
  state.entityList.push(next);
  state.entities.set(next.id, next);
  for (let i = 0; i < 4; i++) step();
  assert.deepEqual(sampled(), [42]);
});

test('a guard finishes its thrown-body reaction while a Wasp keeps its lane', () => {
  const rock = { id: 41, type: 'asteroid', alive: true, pos: { x: 30, z: 5 }, radius: 14,
    vel: { x: 195, z: 0 }, data: {} };
  const { brain, wing: [guard, wasp], step } = flight(['choir_zealot', 'wasp_swarmer'], [rock]);
  for (let i = 0; i < 20; i++) {
    step();
    // The approaching mass brushes across the centre line while the
    // escort is still reacting. An open escape must not flip sides.
    if (i === 3) rock.pos.z = -1;
    rock.pos.x += rock.vel.x / 60;
  }
  const rec = brain.records.get(guard.id);
  assert.ok(rec.dodgeUntil > rec.req.tick && rec.dodgeZ < 0);
  assert.equal(brain.records.get(wasp.id).dodgeUntil, 0);
  guard.occupantGeneration++;
  step();
  assert.equal(brain.records.get(guard.id).dodgeUntil, 0, 'pool reuse clears the previous pilot’s dodge');
});

test('a thrown slab warns only the pilots in its sweep, breaks ties in source order and clears on deflection', () => {
  const slab = (id, z) => ({ id, type: 'wreck', alive: true, radius: 15, data: {},
    pos: { x: 580, z }, vel: { x: -500, z: 0 } });
  const first = slab(50, 0), second = slab(49, 0), stray = slab(51, 1200);
  const { brain, wing: [near, far], step } = flight(['choir_zealot', 'choir_zealot'], [first, second, stray]);
  far.pos.z = 520;
  step();
  const rec = brain.records.get(near.id);
  assert.deepEqual(rec.incoming.map(b => b.id), [first.id, second.id]);
  assert.equal(rec.dodgeBodyId, first.id);
  assert.equal(brain.records.get(far.id).incoming.length, 0);
  first.vel.x = second.vel.x = 500;
  step();
  assert.equal(rec.dodgeBodyId, null);
  assert.equal(rec.incoming.length, 0);
});

test('a Wasp flanks a rock covering the pilot and warns only after the lane clears', () => {
  const rock = { id: 44, type: 'asteroid', alive: true, collides: true, pos: { x: 110, z: 0 },
    vel: { x: 0, z: 0 }, radius: 42, mass: 500, data: {} };
  const { step, wing: [wasp], brain, bus } = flight(['wasp_swarmer'], [rock]);
  const cues = [];
  bus.on('ai:telegraph', e => cues.push(e));
  for (let i = 0; i < 96; i++) step();
  assert.equal(cues.length, 0);
  assert.ok(Math.abs(brain.records.get(wasp.id).req.forceLocal.right) > 0.1, 'turns around cover');
  rock.pos.z = 110;
  step();
  assert.equal(cues[0]?.entityId, wasp.id);
});

function swarm(...extra) {
  const sim = createSimulation({ seed: 42, systems: [createTacticalAISystem(), aiPorts, ...extra] });
  const { state } = sim;
  state.mode = 'flight';
  state.tick = 120;
  state.simTime = 2;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6 };
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, mass: 38, radius: 12,
    hull: 100, hullMax: 100, pos: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  return { sim, state, pilot };
}

function armedPilot(sim, kind, x, z, wingId) {
  const spec = makeEnemySpawnSpec(kind, 2, { x, z }, {
    motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
    startedTick: 0, noFireResponseWindowS: 1,
  });
  spec.rot = Math.atan2(-z, -x);
  spec.data.runCohort = 'survival';
  Object.assign(spec.data.ai, { huntPlayer: true, forcePlayerTarget: true, hostileTeams: [0],
    wingId, roe: 'weapons_free', activity: { kind: 'attack_run', startedTick: 0 } });
  return sim.spawn(spec);
}

test('a raider flies the warned lane past a late dodge, then breaks off when wounded', t => {
  const { sim, state, pilot } = swarm();
  t.after(() => sim.dispose());
  const raider = armedPilot(sim, 'reaver_pirate', 250, 0);
  const cues = [], phases = [];
  sim.bus.on('ai:telegraph', e => cues.push(e));
  sim.bus.on('ai:doctrinePhase', e => phases.push(e));
  sim.runTicks(8);
  const brain = sim.helpers.aiCore;
  assert.ok(brain.has(raider.id));
  assert.equal(cues.length, 1);
  assert.equal(cues[0].kind, 'engine_flare');
  for (let i = 0; i < 60 && !raider.data.intent?.fire; i++) sim.runTicks(1);
  assert.ok(raider.data.intent?.fire);
  assert.ok(state.tick >= cues[0].tick + 36);
  const row = brain.records.get(raider.id);
  pilot.pos.z = 125;
  sim.runTicks(7);
  assert.ok(row.dirX < -0.8 && Math.abs(row.dirZ) < 0.25, 'fly the crossing instead of curling after the pilot');
  assert.equal(row.fire.combatDoctrine.aimCommit.bearing, cues[0].aimCommit.bearing);
  raider.hull = 1;
  sim.runTicks(1);
  assert.ok(!raider.data.intent?.fire);
  assert.ok(phases.some(e => e.phase === 'wounded_fallback'));
});

test('a wing budgets announced passes together and frees a lane on a withdrawal', t => {
  const { sim } = swarm();
  t.after(() => sim.dispose());
  const members = Array.from({ length: 4 }, (_, i) =>
    armedPilot(sim, i % 2 ? 'corsair_raider' : 'reaver_pirate', 245, (i - 1.5) * 85, 'red'));
  sim.runTicks(12);
  const brain = sim.helpers.aiCore;
  const warned = e => !!brain.records.get(e.id)?.fire.combatDoctrine?.aimCommit;
  const limit = crossingRecipe(brain.seed, 'red').tokens.close_attack;
  assert.ok(members.every(e => brain.has(e.id)));
  assert.equal(members.filter(warned).length, limit);
  const lead = members.find(warned);
  const reserve = members.filter(e => !warned(e));
  setEntityDoctrine(lead, { activity: { kind: 'flee' } });
  sim.runTicks(8);
  assert.ok(!warned(lead) && !lead.data.intent?.fire);
  assert.ok(reserve.some(warned));
  assert.equal(members.filter(warned).length, limit);
  const named = members.find(warned);
  named.data.swarmBossWing = 'corsair_wing';
  sim.runTicks(1);
  assert.ok(!brain.has(named.id), 'the wing commander takes over immediately');
});

function specialist(kind = 'lancer_sniper', ...systems) {
  const { sim, state, pilot } = swarm(...systems);
  const spec = makeEnemySpawnSpec(kind, 2, { x: 280, z: 0 }, {
    motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
    startedTick: 0, noFireResponseWindowS: 1,
  });
  spec.rot = Math.PI - 0.14;
  spec.data.runCohort = 'survival';
  Object.assign(spec.data.ai, { huntPlayer: true, forcePlayerTarget: true, hostileTeams: [0],
    roe: 'weapons_free', activity: { kind: 'attack_run', startedTick: 0 } });
  const actor = sim.spawn(spec);
  const cues = [], phases = [];
  sim.bus.on('ai:telegraph', p => { if (p.entityId === actor.id) cues.push(p); });
  sim.bus.on('ai:doctrinePhase', p => { if (p.entityId === actor.id) phases.push(p); });
  return { sim, state, pilot, actor, cues, phases };
}

test('a Jackal on the shared motor warns before it seeds a single three-mine wake', t => {
  const { sim, state, actor, cues } = specialist('mine_layer_jackal', mines);
  t.after(() => sim.dispose());
  const wake = () => state.entityList.filter(e => e.alive && e.type === 'mine');
  for (let i = 0; i < 60 && !cues.length; i++) sim.runTicks(1);
  assert.ok(sim.helpers.aiCore.has(actor.id));
  assert.equal(cues[0]?.kind, 'wake_mines');
  assert.equal(wake().length, 0);
  sim.runTicks(35);
  assert.equal(wake().length, 0);
  sim.runTicks(64);
  assert.equal(wake().length, 3);
  assert.equal(cues.length, 2, 'one forecast and one placement mark');
  assert.equal(cues[0].phase, 'wake_cue');
  assert.equal(cues[1].mineId, wake()[0].id);
  assert.ok(cues[1].tick - cues[0].tick >= 36);
});

test('the Lancer paints the forecast bearing, fires after its charge and breaks off on a close pass', () => {
  const { sim, pilot, actor, cues } = specialist();
  try {
    for (let i = 0; i < 60 && !cues.length; i++) sim.runTicks(1);
    const rec = sim.helpers.aiCore.records.get(actor.id);
    assert.equal(rec?.fire.combatDoctrine?.phase, 'charge_cue');
    const bearing = rec.fire.combatDoctrine.aimCommit.bearing;
    assert.equal(cues.length, 1);
    assert.equal(cues[0].kind, 'weapon_charge');
    assert.equal(cues[0].attackLine.heading, bearing);
    assert.notEqual(bearing, actor.rot, 'a turning hull cannot drag the warning off the shot');
    assert.ok(cues[0].durationTicks >= 36);
    assert.ok(!actor.data.intent?.fire);
    actor.rot = bearing;
    sim.runTicks(cues[0].durationTicks);
    assert.equal(rec.fire.combatDoctrine.phase, 'fire_window');
    assert.equal(actor.data.intent?.fire, true, actor.data.intent?.fireBlockReason);
    pilot.pos.x = actor.pos.x - 80;
    sim.runTicks(1);
    assert.equal(rec.fire.combatDoctrine.phase, 'retreat');
    assert.ok(!actor.data.intent.fire);
  } finally { sim.dispose(); }
});

test('dragging cover into a Lancer charge cancels its lane and earns a fresh warning', () => {
  const { sim, actor, cues, phases } = specialist();
  try {
    const rock = sim.spawn({ type: 'asteroid', collides: true, radius: 34,
      mass: 250, pos: { x: 140, z: 110 }, data: {} });
    for (let i = 0; i < 60 && !cues.length; i++) sim.runTicks(1);
    assert.equal(cues.length, 1);
    rock.pos.z = 0;
    sim.runTicks(1);
    assert.equal(phases.at(-1).phase, 'cancelled');
    assert.ok(!actor.data.intent?.fire);
    rock.pos.z = 110;
    sim.runTicks(56);
    assert.equal(cues.length, 2);
    assert.ok(cues[1].durationTicks >= 36);
    assert.ok(!actor.data.intent?.fire);
  } finally { sim.dispose(); }
});

function bruisers(count) {
  const { sim, state, pilot } = swarm();
  const wing = Array.from({ length: count }, (_, i) => sim.spawn({ type: 'ship', team: 1,
    radius: 34, mass: 160, hull: 280, hullMax: 280, pos: { x: 240, z: i * 65 }, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: 'bruiser_brawler', weapons: [{ defId: 'wpn_autocannon_m' }],
      ai: { combatDoctrineId: 'brawler_commit', activity: { kind: 'attack_run', startedTick: 0 },
        huntPlayer: true, forcePlayerTarget: true, hostileTeams: [0], roe: 'weapons_free',
        motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
        approachTelegraph: 'engine_flare', noFireResponseWindowS: 1 } } }));
  return { sim, state, pilot, wing };
}

test('the heavy warns once, commits to a point beyond the pilot and respects a hold order immediately', () => {
  const { sim, pilot, wing: [heavy] } = bruisers(1);
  try {
    const cues = [], phases = [];
    sim.bus.on('ai:telegraph', p => { if (p.entityId === heavy.id) cues.push(p); });
    sim.bus.on('ai:doctrinePhase', p => { if (p.entityId === heavy.id) phases.push(p); });
    sim.runTicks(44);
    const rec = sim.helpers.aiCore.records.get(heavy.id);
    assert.ok(rec?.req);
    assert.equal(cues.length, 1);
    assert.ok(cues[0].attackLine && cues[0].aimCommit);
    const commit = phases.find(p => p.phase === 'commit');
    assert.ok(commit && commit.tick - cues[0].tick >= 36);
    assert.equal(commit.aimCommit.bearing, cues[0].aimCommit.bearing);
    assert.equal(heavy.data.intent?.fire, true, 'the announced pass really fires');
    const point = rec.fire.combatDoctrine.flightPoint;
    assert.ok(point.x < 0, 'will overshoot');
    pilot.pos.z = 180;
    sim.runTicks(7);
    assert.deepEqual(rec.fire.combatDoctrine.flightPoint, point, 'does not chase a late dodge');
    heavy.data.ai.roe = 'hold_fire';
    sim.runTicks(1);
    assert.ok(!heavy.data.intent?.fire && !rec.fire.combatDoctrine);
    assert.equal(phases.at(-1).phase, 'cancelled');
  } finally { sim.dispose(); }
});

test('an early sidestep makes the Bruiser wave off, and a siege order cancels a live lane', () => {
  const { sim, pilot, wing: [left, right] } = bruisers(2);
  try {
    const phases = [];
    sim.bus.on('ai:doctrinePhase', p => phases.push(p));
    sim.runTicks(8);
    const brain = sim.helpers.aiCore;
    assert.equal(brain.inspect(left.id).doctrineId, 'brawler_commit');
    assert.ok(brain.records.get(right.id).fire.combatDoctrine?.aimCommit);
    setEntityDoctrine(right, { activity: { kind: 'attack_run', reason: 'swarm_fortify:siege', targetId: 41 } });
    pilot.pos.z = 180;
    sim.runTicks(8);
    assert.ok(phases.some(p => p.entityId === left.id && p.phase === 'breakaway'));
    assert.ok(phases.some(p => p.entityId === right.id && p.phase === 'cancelled'));
    assert.ok(!left.data.intent?.fire && !brain.has(right.id));
  } finally { sim.dispose(); }
});

test('sensor slots distribute the heavy wing, while steering and hit reactions stay live', () => {
  const { sim, state, wing } = bruisers(6);
  try {
    sim.runTicks(1);
    const brain = sim.helpers.aiCore;
    assert.equal(brain.lastStats.sensorRows, 1, 'admission also spreads sight checks');
    assert.equal(brain.inspect(wing[0].id).doctrineId, 'brawler_commit');
    for (let i = 0; i < 6; i++) {
      sim.runTicks(1);
      assert.equal(brain.lastStats.sensorRows, 1);
      for (const heavy of wing) assert.equal(brain.records.get(heavy.id).req.tick, state.tick);
    }
    const hit = wing.find(e => brain.records.get(e.id).thinkSlot !== (state.tick + 1) % 6);
    hit.hull -= 30;
    sim.runTicks(1);
    assert.equal(brain.lastStats.sensorRows, 2);
    const rock = sim.spawn({ type: 'asteroid', collides: true, radius: 30, mass: 250,
      pos: { x: 120, z: 0 }, vel: { x: -130, z: 0 }, data: {} });
    sim.runTicks(4);
    const lead = brain.records.get(wing[0].id);
    assert.equal(lead.req.brake, false);
    assert.ok(lead.hzBodies.includes(rock));
    rock.vel.x = 190;
    sim.runTicks(1);
    assert.ok(lead.req.brake, 'braces against a returned rock even off its sensing slot');
  } finally { sim.dispose(); }
});

function choir() {
  const f = flight(Array(4).fill('choir_zealot'));
  for (const [i, e] of f.wing.entries()) e.pos.z = [-60, -20, -5, 85][i];
  const phases = [];
  f.bus.on('ai:doctrinePhase', p => { if (p.screenPost) phases.push(p); });
  for (let i = 0; i < 160 && !phases.length; i++) f.step();
  assert.equal(phases[0]?.phase, 'screen_hold');
  const screen = f.brain.screens.get('gate');
  assert.equal(phases[0].entityId, screen.anchor.id);
  assert.ok(screen.post.nz < 0, 'the wing extends further to +z, leaving -z exposed');
  return { ...f, ...screen, phases };
}

test('the Choir guards one bank through a reversal and releases the second pass on crossing', () => {
  const { brain, pilot, step, post, phases, first, second, anchor } = choir();
  const before = { ...post };
  assert.equal(second.phase, PACK_PHASE.APPROACH);
  pilot.pos.z = 150;
  step();
  assert.deepEqual(anchor.screenPost, before);
  first.entity.pos.x = post.x - 5;
  step();
  assert.equal(brain.screens.get('gate').wait, null);
  for (let i = 0; i < 140 && phases.length < 2; i++) step();
  assert.equal(phases[1]?.phase, 'screen_release');
  assert.equal(anchor.screenPost, null);
  assert.equal(second.phase !== PACK_PHASE.APPROACH, true);
});

for (const cause of ['grab', 'death']) test('Choir breaks once on ' + cause + ' and committed escorts finish', () => {
  const { state, step, phases, first, second, anchor, brain } = choir();
  const committed = first.phase !== PACK_PHASE.APPROACH;
  if (cause === 'death') anchor.entity.alive = false;
  else {
    state.player = { tether: { active: true, attachmentId: 4 } };
    state.combat = { attachments: { byId: { 4: { id: 4, ownerId: state.playerId, state: 'active',
      targetId: anchor.id, targetGeneration: anchor.generation } } } };
  }
  step();
  assert.equal(phases[1]?.phase, 'screen_broken');
  assert.equal(brain.has(anchor.id), false);
  if (committed) assert.equal(first.peel, undefined);
  else assert.ok(first.peel.z < second.peel.z);
  assert.ok(second.peel.until > state.tick);
  for (let i = 0; i < 55; i++) step();
  assert.equal(phases.filter(p => p.phase === 'screen_broken').length, 1);
  assert.ok(state.tick >= second.peel.until);
});

test('the live post draws only its outer shoulder, then loses every stroke immediately on grab', async () => {
  const { Scene } = await import('three');
  const { PowerFx } = await import('../src/render/vfx/kit/powerFx.js');
  const { SHEET_KIND } = await import('../src/render/vfx/kit/forceSheets.js');
  const { createDoctrineTellMethods } = await import('../src/render/vfx/doctrineTellVfx.js');
  const { state, bus, phases, step, anchor, post } = choir();
  const fx = new PowerFx(new Scene());
  const presenter = { state, _powerFx: fx, ...createDoctrineTellMethods({}) };
  bus.on('ai:doctrinePhase', p => presenter._onDoctrineTellPhase(p));
  presenter._onDoctrineTellPhase(phases[0]);
  fx.update(1 / 60, state);
  // The post's three held arcs are BOUNDARY_ARC sheets: B = arc start, radius, arc span.
  const arcs = () => {
    const [, B, , D] = fx.sheets.arrays;
    return Array.from({ length: fx.sheets.sustainedCursor }, (_, i) => i)
      .filter(i => D[4 * i + 3] === SHEET_KIND.BOUNDARY_ARC)
      .map(i => ({ start: B[4 * i], radius: B[4 * i + 1], span: B[4 * i + 2] }));
  };
  assert.equal(arcs().length, 3);
  for (const { start, radius, span } of arcs()) {
    assert.equal(radius, 28);
    for (const a of [start, start + span]) assert.ok(Math.cos(a) * post.nx + Math.sin(a) * post.nz > 0);
  }
  state.player = { tether: { active: true, attachmentId: 4 } };
  state.combat = { attachments: { byId: { 4: { id: 4, ownerId: state.playerId, state: 'active',
    targetId: anchor.id, targetGeneration: anchor.generation } } } };
  step();
  fx.update(1 / 60, state);
  assert.equal(arcs().length, 0);
  fx.dispose();
});
