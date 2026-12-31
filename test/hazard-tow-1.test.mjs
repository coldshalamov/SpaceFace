// HAZARD-TOW-1 — the Arc Coil: a hazard the pilot latches and tows (ledger 26 rows 25-28).
//
// The owner's rule pinned here: the coil is real mass on the Line, a dormant trap that zaps one
// hostile on a slow clock, and — on the pilot's line — a fast chain through the pack by the shared
// hop rule (score, distance, id) on the shared proc budget. It never touches the pilot or an ally.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { PROC_COSTS, createLineage, lineageMetrics } from '../src/combat/attackLineage.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { runSession } from '../src/systems/runSession.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { resolveCombatProfile } from '../src/combat/runtime.js';
import {
  HAZARD_DISCHARGE_EVENT,
  HAZARD_HUM_EVENT,
  hazardTargetCandidates,
  planHazardSpots,
  walkHazardBurst,
} from '../src/systems/hazardTotems.js';
import { ARC_COIL, FOUNDRY_HAZARD_SPOTS, HAZARD_TOTEM_TAG, hazardTotemKind } from '../src/data/hazardTotems.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryHallFieldSpot } from '../src/data/foundryHall.js';

const FOUNDRY = 'helios_core';

const fields = { name: 'fields', init() { this.rows = new Map(); },
  registerEnvironmental(s) { this.rows.set(s.id, { ...s }); return this.rows.get(s.id); },
  registerExternal(s) { return this.registerEnvironmental(s); },
  updateExternal(id, patch) { const row = this.rows.get(id); if (row) Object.assign(row, patch); return row; },
  unregisterExternal(id) { return this.rows.delete(id); }, hasExternal(id) { return this.rows.has(id); } };

/** A Foundry Swarm round on the real survivalArena + combat kernel (no physics). */
function fixture(t, { wave = 6, practice = false } = {}) {
  const sim = createSimulation({ seed: 11, systems: [fields, runSession, survivalArena] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
  state.playerId = player.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }),
    arenaId: FOUNDRY, phase: 'wave_intro', wave, ...(practice ? { practice: true } : {}) };
  const arena = sim.registry.get('survivalArena');
  const events = [];
  for (const name of [HAZARD_DISCHARGE_EVENT, HAZARD_HUM_EVENT, 'hazard:totemMode', 'combat:damage', 'swarm:teach', 'audio:cue']) {
    bus.on(name, (payload) => events.push({ name, payload: structuredClone(payload) }));
  }
  const plan = planWave({ seed: 11, arenaId: FOUNDRY, wave });
  bus.emit('run:wavePlanned', { wave, plan, tick: state.tick });
  state.run.phase = 'active';
  noteSwarmPilotAction(state);
  const kernel = getCombatKernel(sim.registry.ctx);
  const coils = () => [...state.entities.values()].filter((e) => e && e.alive !== false && e.data && e.data[HAZARD_TOTEM_TAG]);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) { state.tick++; state.simTime += SIM_DT; arena.update(SIM_DT, state); }
  };
  const hostile = (pos, extra = {}) => sim.spawn({ type: 'drone', team: 1, pos: { ...pos }, vel: { x: 0, z: 0 },
    radius: 8, hull: extra.hull ?? 5000, hullMax: extra.hull ?? 5000, shield: 0, shieldMax: 0,
    data: { runCohort: 'survival', runWave: 1, ai: { huntPlayer: true }, ...(extra.data || {}) } });
  return { sim, state, bus, player, arena, kernel, events, coils, step, hostile };
}

function discharges(events, coilId) {
  return events.filter((e) => e.name === HAZARD_DISCHARGE_EVENT && (coilId == null || e.payload.coilId === coilId));
}

test('totems are always on: a false setting cannot keep the coil out of the Foundry', (t) => {
  const h = fixture(t);
  assert.equal(h.coils().length, FOUNDRY_HAZARD_SPOTS.length, 'the hazards spawn with no switch touched on');
  h.state.settings.gameplay.hazardTotems = false;
  const ids = h.coils().map((c) => c.id).sort();
  h.bus.emit('run:wavePlanned', { wave: 7, plan: planWave({ seed: 11, arenaId: FOUNDRY, wave: 7 }), tick: h.state.tick });
  assert.deepEqual(h.coils().map((c) => c.id).sort(), ids, 'a false setting does not remove or re-seat them');
  h.step(240);
});

test('totems are always on: the authored hazards stand on clear Foundry floor and persist across rounds', (t) => {
  const h = fixture(t, { wave: 1, practice: true });
  const coils = h.coils();
  assert.equal(coils.length, FOUNDRY_HAZARD_SPOTS.length);
  const hall = activeFoundryHall(h.state);
  assert.ok(hall, 'a live Foundry hall');
  for (const coil of coils) {
    assert.equal(coil.type, 'prop');
    assert.ok(foundryHallFieldSpot(hall, coil.pos.x, coil.pos.z, coil.radius), `${coil.data.hazardTotemSpot} on clear floor`);
    assert.equal(coil.physicsBody.mass, hazardTotemKind(coil.data[HAZARD_TOTEM_TAG]).mass,
      'real authored mass on the body the physics owner reads');
    assert.equal(coil.physicsBody.dynamic, true);
  }
  const start = coils.find((c) => c.data.hazardTotemSpot === 'arc_start');
  const plannedStart = planHazardSpots(hall).find((s) => s.id === 'arc_start');
  assert.ok(Math.hypot(start.pos.x - plannedStart.pos.x, start.pos.z - plannedStart.pos.z) < 1,
    'the start coil stands at its planned spot');
  const d = Math.hypot(plannedStart.pos.x - hall.start.x, plannedStart.pos.z - hall.start.z);
  assert.ok(d < 450, `the start coil stands beside the start pocket (${d.toFixed(0)} WU)`);
  // A towed coil stays where the pilot left it when the next round is installed.
  start.pos.x += 90;
  const ids = coils.map((c) => c.id).sort();
  h.bus.emit('run:wavePlanned', { wave: 2, plan: planWave({ seed: 11, arenaId: FOUNDRY, wave: 2 }), tick: h.state.tick });
  assert.deepEqual(h.coils().map((c) => c.id).sort(), ids, 'round two keeps the same hazard bodies');
  assert.equal(start.alive, true);
  assert.deepEqual(planHazardSpots(hall).map((s) => s.id), FOUNDRY_HAZARD_SPOTS.map((s) => s.id));
});

test('each break brings one new tool without seating it on the pilot or an existing tow', t => {
  const h = fixture(t, { wave: 1 });
  const hall = activeFoundryHall(h.state);
  const seats = planHazardSpots(hall);
  const at = name => seats.find(s => s.id === name).pos;
  const placed = name => h.coils().filter(c => c.data.hazardTotemSpot === name);
  const plan = wave => {
    h.state.run.wave = wave;
    h.bus.emit('run:wavePlanned', { wave, plan: planWave({ seed: 11, arenaId: FOUNDRY, wave }), tick: h.state.tick });
  };
  const clear = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > a.radius + b.radius;
  assert.equal(placed('bell_apron').length, 0);
  Object.assign(h.player.pos, at('bell_apron'));
  plan(2);
  const [bell] = placed('bell_apron');
  assert.ok(bell && clear(bell, h.player));
  assert.ok(foundryHallFieldSpot(hall, bell.pos.x, bell.pos.z, bell.radius));
  assert.equal(placed('gravity_apron').length, 0);

  Object.assign(bell.pos, at('gravity_apron'));
  plan(3);
  plan(3);
  assert.deepEqual(placed('bell_apron').map(c => c.id), [bell.id]);
  assert.equal(bell.pos.x, at('gravity_apron').x);
  assert.equal(bell.pos.z, at('gravity_apron').z);
  const cores = placed('gravity_apron');
  assert.equal(cores.length, 1);
  assert.ok(clear(cores[0], bell) && clear(cores[0], h.player));
});

test('the start coil arrives in round 6, once, in the planning breath; Practice places it at once', (t) => {
  const h = fixture(t, { wave: 1 });
  const hall = activeFoundryHall(h.state);
  const startCoils = () => h.coils().filter((c) => c.data.hazardTotemSpot === 'arc_start');
  assert.equal(startCoils().length, 0, 'no start coil in round 1');
  const close = h.coils().filter(c => Math.hypot(c.pos.x - hall.start.x, c.pos.z - hall.start.z) <= 1000);
  assert.deepEqual(close.map(c => c.data.hazardTotem), ['fire'], 'only the Crucible starts near the pilot');
  h.state.run.wave = 6;
  h.bus.emit('run:wavePlanned', { wave: 6, plan: planWave({ seed: 11, arenaId: FOUNDRY, wave: 6 }), tick: h.state.tick });
  assert.equal(startCoils().length, 1, 'exactly one start coil from round 6');
  const planned = planHazardSpots(hall).find((s) => s.id === 'arc_start');
  assert.ok(Math.hypot(startCoils()[0].pos.x - planned.pos.x, startCoils()[0].pos.z - planned.pos.z) < 1,
    'the coil stands at its own spot');
  h.state.run.wave = 7;
  h.bus.emit('run:wavePlanned', { wave: 7, plan: planWave({ seed: 11, arenaId: FOUNDRY, wave: 7 }), tick: h.state.tick });
  assert.equal(startCoils().length, 1, 'still one in round 7');

  const p = fixture(t, { wave: 1, practice: true });
  assert.equal(p.coils().filter((c) => c.data.hazardTotemSpot === 'arc_start').length, 1,
    'Practice places the start coil at once');
});

test('the coil passes the tether latch eligibility and carries the loose-mass tether socket', (t) => {
  const h = fixture(t);
  const coil = h.coils()[0];
  assert.equal(isAttachable(coil, h.player.id, h.state), true);
  const profile = resolveCombatProfile(coil, h.kernel.catalog || h.kernel.getCatalog?.() || { profiles: new Map() });
  if (profile) assert.ok(profile.sockets.some((s) => s.tags.includes('tether')), 'a tether socket');
  const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  assert.equal(line.ok, true, `the attachment authority accepts the coil (${line.reason})`);
});

test('a charged discharge strikes every hostile in reach at once, then hops only beyond the ring', () => {
  const at = (id, x, z, score = 1) => ({ id, pos: { x, z }, score, valid: true });
  const field = [at(9, 60, 20), at(3, 80, 0), at(5, 90, 0), at(7, 210, 0), at(4, 300, 0), at(2, 320, 40)];
  const lineage = () => createLineage({ spec: { digest: 't', constraints: { lineageProcBudget: 6, sameTargetCooldownTicks: 0, generationMax: 8, childMax: 2 },
    trajectory: {}, propagation: {} }, lineageId: 'test', createdTick: 0 });
  const walk = walkHazardBurst({ x: 0, z: 0 }, field, lineage(), { reach: 100, strikes: 3, hops: 2, hopRange: 200 });
  // The three in reach by distance (score ties), then the chain leaves the ring: 210, then 300.
  assert.deepEqual(walk.hits.map((h) => h.id), [9, 3, 5, 7, 4]);
  assert.deepEqual(walk.hits.map((h) => h.hop), [0, 0, 0, 1, 2]);
  const shuffled = walkHazardBurst({ x: 0, z: 0 }, [...field].reverse(), lineage(), { reach: 100, strikes: 3, hops: 2, hopRange: 200 });
  assert.deepEqual(shuffled.hits.map((h) => h.id), [9, 3, 5, 7, 4], 'insertion order changes nothing');
  assert.equal(new Set(walk.hits.map((h) => h.id)).size, walk.hits.length, 'no revisit');
  // The six-bolt cap: a seventh body inside the ring is left for the next discharge.
  const crowd = Array.from({ length: 8 }, (_, i) => at(20 + i, 20 + i * 8, 0));
  const capped = walkHazardBurst({ x: 0, z: 0 }, crowd, lineage(), { reach: 200, strikes: 6, hops: 2, hopRange: 170 });
  assert.equal(capped.hits.filter((h) => h.hop === 0).length, 6, 'up to six bolts leave the coil');
  assert.ok(capped.hits.every((h) => h.pos.x <= 60), 'and the two beyond the cap are not chained from inside the ring');
  // Score still rules the hop: a boss (score 0) is the last choice even when it is nearest.
  const boss = [at(31, 210, 0, 0), at(32, 215, 0, 1), at(33, 40, 0)];
  const bossWalk = walkHazardBurst({ x: 0, z: 0 }, boss, lineage(), { reach: 100, strikes: 6, hops: 2, hopRange: 200 });
  assert.deepEqual(bossWalk.hits.map((h) => h.id), [33, 32, 31]);
});

test('every hop pays the shared proc budget; an exhausted budget suppresses the next hop', () => {
  const at = (id, x) => ({ id, pos: { x, z: 0 }, score: 1, valid: true });
  const field = [at(1, 40), at(2, 100), at(3, 160), at(4, 220), at(5, 280)];
  const spec = (budget) => ({ digest: 't', constraints: { lineageProcBudget: budget, sameTargetCooldownTicks: 0, generationMax: 8, childMax: 2 },
    trajectory: {}, propagation: {} });
  const full = createLineage({ spec: spec(ARC_COIL.procBudget), lineageId: 'a', createdTick: 0 });
  const walk = walkHazardBurst({ x: 0, z: 0 }, field, full,
    { reach: 50, strikes: 1, hops: ARC_COIL.charged.hops, hopRange: 70 });
  assert.equal(walk.hits.length, 1 + ARC_COIL.charged.hops, 'the free in-ring strike plus two paid hops');
  assert.equal(lineageMetrics(full).consumed, ARC_COIL.charged.hops * PROC_COSTS.chain, 'each hop paid PROC_COSTS.chain');
  const thin = createLineage({ spec: spec(PROC_COSTS.chain * 2 + 1), lineageId: 'b', createdTick: 0 });
  const short = walkHazardBurst({ x: 0, z: 0 }, field, thin, { reach: 50, strikes: 1, hops: 3, hopRange: 70 });
  assert.equal(short.hits.length, 3, 'two hops paid, the third refused');
  assert.equal(short.suppressed.length, 1);
  assert.equal(short.suppressed[0].reason, 'proc_budget');
});

test('it never targets the pilot or an ally, and a neutral hull is not a target', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.x = coil.pos.x + 40; h.player.pos.z = coil.pos.z;
  const near = { x: coil.pos.x + 60, z: coil.pos.z };
  const callIn = h.sim.spawn({ type: 'drone', team: h.player.team, ownerId: h.player.id, pos: { ...near },
    vel: { x: 0, z: 0 }, radius: 8, hull: 100, hullMax: 100, data: { swarmCallin: 'drone_wing' } });
  const wingman = h.sim.spawn({ type: 'ship', team: h.player.team, pos: { x: near.x, z: near.z + 20 },
    vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: { isWingman: true } });
  const neutral = h.sim.spawn({ type: 'ship', team: 2, pos: { x: near.x, z: near.z - 20 },
    vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: { ai: { passive: true } } });
  const list = hazardTargetCandidates(h.state, coil.pos, 600);
  assert.deepEqual(list.map((c) => c.id), [], 'nobody here is a target');
  // Latched and charged, with a hostile in reach: only the hostile is struck.
  const foe = h.hostile({ x: coil.pos.x - 70, z: coil.pos.z });
  const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  assert.equal(line.ok, true, line.reason);
  h.step(180);
  const struck = new Set(discharges(h.events, coil.id).flatMap((e) => e.payload.hits.map((x) => x.id)));
  assert.ok(struck.has(foe.id), 'the hostile is struck');
  for (const friend of [h.player, callIn, wingman, neutral]) {
    assert.equal(struck.has(friend.id), false, `entity ${friend.id} is never struck`);
    assert.equal(h.events.some((e) => e.name === 'combat:damage' && e.payload.targetId === friend.id), false);
  }
  assert.equal(h.player.hull, 300);
});

test('dormant: one hostile inside 120 WU, every 1.2 s; latched: 280 WU, every 0.5 s, striking all in reach', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.x = coil.pos.x + 900; h.player.pos.z = coil.pos.z; // far: the hint and the line are elsewhere
  const inDormant = h.hostile({ x: coil.pos.x + 100, z: coil.pos.z });
  const second = h.hostile({ x: coil.pos.x + 100, z: coil.pos.z + 130 });
  const third = h.hostile({ x: coil.pos.x + 100, z: coil.pos.z + 260 });
  const outside = h.hostile({ x: coil.pos.x - 180, z: coil.pos.z });
  h.step(Math.round(6 / SIM_DT));
  const dormant = discharges(h.events, coil.id);
  assert.ok(dormant.length >= 4 && dormant.length <= 6, `~1.2 s cadence over 6 s (${dormant.length})`);
  for (const d of dormant) {
    assert.equal(d.payload.charged, false);
    assert.equal(d.payload.hits.length, 1, 'dormant zaps one target');
    assert.equal(d.payload.hits[0].id, inDormant.id, 'nearest in reach; never the one at 180 WU');
    assert.ok([second.id, third.id].every((id) => !d.payload.hits.some((x) => x.id === id)));
  }
  const gaps = dormant.slice(1).map((d, i) => d.payload.atSim - dormant[i].payload.atSim);
  for (const g of gaps) assert.ok(Math.abs(g - ARC_COIL.dormant.periodS) < 0.05, `dormant gap ${g}`);
  // The pilot latches: the coil charges, reaches 280 and strikes all three at once.
  const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  assert.equal(line.ok, true, line.reason);
  const before = h.events.length;
  h.step(Math.round(3 / SIM_DT));
  const charged = discharges(h.events.slice(before), coil.id);
  assert.ok(h.events.slice(before).some((e) => e.name === 'hazard:totemMode' && e.payload.mode === 'charged' && e.payload.reachWu === ARC_COIL.charged.reachWu));
  assert.ok(charged.length >= 5 && charged.length <= 7, `~0.5 s cadence over 3 s (${charged.length})`);
  const ids = charged[0].payload.hits.map((x) => x.id);
  assert.deepEqual(ids, [inDormant.id, second.id, outside.id, third.id], 'every hostile in reach in one discharge, by the shared rule');
  assert.ok(charged.every((d) => d.payload.charged === true));
  assert.equal(charged[0].payload.strikes, 4, 'four bolts left the coil at once');
  assert.ok(charged[0].payload.hits.every((h2) => h2.hop === 0), 'all four are in-ring strikes, not chain hops');
  // The charged reach is 280: the one at 180 WU stays struck when the near hulls leave.
  for (const e of [inDormant, second, third]) e.pos.x += 2000;
  const mark = h.events.length;
  h.step(Math.round(0.6 / SIM_DT));
  const far = discharges(h.events.slice(mark), coil.id);
  assert.ok(far.length >= 1 && far[0].payload.hits[0].id === outside.id, 'charged reach strikes at 180 WU');
  // Cut the line: hot for 2 s, then dormant again.
  h.kernel.attachments.cut(line.attachment.id, h.player.id, 'pilot');
  const cutAt = h.state.simTime;
  h.step(Math.round(3 / SIM_DT));
  const mode = h.events.filter((e) => e.name === 'hazard:totemMode' && e.payload.coilId === coil.id).pop();
  assert.equal(mode.payload.mode, 'dormant');
  assert.ok(Math.abs(mode.payload.atSim - (cutAt + ARC_COIL.hotS)) < 0.1, 'stays hot ~2 s after release');
});

test('the hum starts on the latch, follows the 2 s afterglow, and stops on release', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  assert.equal(line.ok, true, line.reason);
  h.step(3);
  const on = h.events.filter((e) => e.name === HAZARD_HUM_EVENT && e.payload.coilId === coil.id);
  assert.equal(on.length, 1, 'one start edge');
  assert.equal(on[0].payload.on, true);
  assert.equal(on[0].payload.recipeId, ARC_COIL.audio.humRecipe);
  assert.equal(on[0].payload.gain, ARC_COIL.audio.humGain);
  assert.ok(on[0].payload.position, 'positioned on the coil');
  h.kernel.attachments.cut(line.attachment.id, h.player.id, 'pilot');
  h.step(Math.round(1.9 / SIM_DT));
  assert.equal(h.events.filter((e) => e.name === HAZARD_HUM_EVENT && e.payload.on === false).length, 0, 'still hot');
  h.step(Math.round(0.3 / SIM_DT));
  const off = h.events.filter((e) => e.name === HAZARD_HUM_EVENT && e.payload.coilId === coil.id && e.payload.on === false);
  assert.equal(off.length, 1, 'one stop edge after the afterglow');
});

test('a hit lands through the damage route with a shove, credited to the pilot only when charged', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.x = coil.pos.x + 900;
  const foe = h.hostile({ x: coil.pos.x + 80, z: coil.pos.z });
  h.step(Math.round(1.5 / SIM_DT));
  const zap = h.events.find((e) => e.name === 'combat:damage' && e.payload.targetId === foe.id);
  assert.ok(zap, 'combat:damage receipt');
  assert.equal(zap.payload.attackerId, coil.id, 'a dormant trap is the coil\'s own hit');
  h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  const before = h.events.length;
  h.step(Math.round(1 / SIM_DT));
  const charged = h.events.slice(before).find((e) => e.name === 'combat:damage' && e.payload.targetId === foe.id);
  assert.equal(charged?.payload.attackerId, h.player.id, 'on the pilot\'s line the kill is the pilot\'s');
  // The discharge receipt is the audio owner's cue (its coil_strike voice, charged 0.55);
  // the sim no longer also emits a borrowed shield voice on audio:cue.
  assert.ok(h.events.some((e) => e.name === HAZARD_DISCHARGE_EVENT && e.payload.charged === true && e.payload.origin));
});

test('the first-time teaching card speaks once, when the pilot first comes within 400 WU', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.z = coil.pos.z;
  h.player.pos.x = coil.pos.x + 900;
  const cardsForCoil = () => h.events.filter(e => e.name === 'swarm:teach' && e.payload.id === ARC_COIL.hint.id);
  h.step(30);
  assert.equal(cardsForCoil().length, 0);
  h.player.pos.x = coil.pos.x + 380;
  h.state.settings = { gameplay: { tutorialHints: false } };
  h.step(30);
  assert.equal(cardsForCoil().length, 0, 'hints off: silent, and not spent');
  h.state.settings = { gameplay: { tutorialHints: true } };
  h.step(30);
  h.player.pos.x = coil.pos.x + 900;
  h.step(30);
  h.player.pos.x = coil.pos.x + 100;
  h.step(30);
  const cards = cardsForCoil();
  assert.equal(cards.length, 1);
  assert.equal(cards[0].payload.line, ARC_COIL.hint.line);
});

// ---- the real authority: production runtime, real Rapier, the real Line --------------------------

test('on the real runtime the pilot latches the coil with the Line, tows real mass, and the tuning holds', async (t) => {
  const { bootFoundrySwarm, steer, DT } = await import('./helpers/foundryHallRuntime.mjs');
  const { makeEnemySpawnSpec } = await import('../src/systems/enemySpawnSpec.js');
  const { applySwarmFeelSpec, levelForWave } = await import('../src/systems/waveMaterialization.js');
  const { swarmFeel } = await import('../src/data/swarmFeelProfile.js');
  const { scalarHitToDamagePacket } = await import('../src/combat/damage.js');
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: 6 });
  const modes = [];
  bus.on('hazard:totemMode', (p) => modes.push(p));
  const coil = [...state.entities.values()].find((e) => e.data && e.data.hazardTotemSpot === 'arc_start');
  assert.ok(coil, 'the start coil exists on the real runtime');
  const home = { x: player.pos.x, z: player.pos.z };
  // Fly at it, aim, press the Line.
  let latched = false;
  for (let i = 0; i < 480 && !latched; i++) {
    const dx = coil.pos.x - player.pos.x;
    const dz = coil.pos.z - player.pos.z;
    if (Math.hypot(dx, dz) > 140) steer(state, player, dx, dz);
    else { state.input.moveZ = 0; state.input.moveX = 0; }
    state.input.aimWorld = { x: coil.pos.x, z: coil.pos.z };
    state.input.actions.tetherFire = i > 60 && i % 30 === 0;
    runtime.step(DT);
    state.input.actions.tetherFire = false;
    latched = !!(state.player.tether && state.player.tether.active && state.player.tether.targetId === coil.id);
  }
  assert.ok(latched, 'the Line latched the coil');
  // Tow it away: the coil follows on the line (it is real mass, not a picture). Head back
  // toward the start pocket the pilot set out from — open floor in every round's plan.
  const from = { x: coil.pos.x, z: coil.pos.z };
  for (let i = 0; i < 180; i++) {
    const dx = home.x - player.pos.x, dz = home.z - player.pos.z;
    const m = Math.hypot(dx, dz) || 1;
    steer(state, player, dx / m, dz / m);
    runtime.step(DT);
  }
  assert.ok(state.player.tether.active, 'still on the line after a 3 s tow');
  assert.ok(Math.hypot(coil.pos.x - from.x, coil.pos.z - from.z) > 150, 'the coil was towed');
  assert.ok(modes.some((m) => m.coilId === coil.id && m.mode === 'charged' && m.latched), 'latching charged the coil');
  // Tuning on the real damage route, Swarm-feel specs (fodder rewrite included).
  const kernel = getCombatKernel(runtime.ctx || { state, bus });
  const hitsToKill = (id, wave, damage) => {
    const spec = makeEnemySpawnSpec(id, levelForWave(wave), { x: 9000, z: 9000 + wave * 50 });
    applySwarmFeelSpec(spec, id, swarmFeel(state));
    const e = runtime.spawn(spec);
    let n = 0;
    while (e.alive !== false && e.hull > 0 && n < 50) {
      n++;
      kernel.routeDamage({ attackerId: state.playerId, targetId: e.id,
        packet: scalarHitToDamagePacket({ damage, damageType: ARC_COIL.damageType, pos: e.pos }), origin: { kind: 'hazard_arc' } });
    }
    e.alive = false;
    return n;
  };
  const C = ARC_COIL.charged.damage;
  const D = ARC_COIL.dormant.damage;
  const counts = {};
  for (const wave of [1, 12]) {
    counts[`reaver@${wave}`] = hitsToKill('reaver_pirate', wave, C);
    counts[`bruiser@${wave}`] = hitsToKill('bruiser_brawler', wave, C);
    counts[`wasp@${wave}`] = hitsToKill('wasp_swarmer', wave, C);
    counts[`waspDormant@${wave}`] = hitsToKill('wasp_swarmer', wave, D);
  }
  t.diagnostic(`discharges to kill: ${JSON.stringify(counts)}`);
  for (const wave of [1, 12]) {
    assert.ok(counts[`reaver@${wave}`] >= 2 && counts[`reaver@${wave}`] <= 3, 'a light raider dies in 2-3 charged discharges');
    assert.ok(counts[`bruiser@${wave}`] >= 5 && counts[`bruiser@${wave}`] <= 7, 'a Bruiser in ~6');
    assert.equal(counts[`wasp@${wave}`], 1, 'fodder in one');
    assert.equal(counts[`waspDormant@${wave}`], 1, 'a dormant zap still pops fodder');
  }
});
