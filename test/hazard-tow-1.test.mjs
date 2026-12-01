// HAZARD-TOW-1 — the Arc Coil: a hazard the pilot latches and tows (ledger 26 rows 25-28).
//
// The owner's rule pinned here: the coil is real mass on the Line, a dormant trap that zaps one
// hostile on a slow clock, and — on the pilot's line — a fast chain through the pack by the shared
// hop rule (score, distance, id) on the shared proc budget. It never touches the pilot or an ally,
// and with the flag off it is not there at all.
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
  hazardTargetCandidates,
  planFoundryHazardSpots,
  walkHazardChain,
} from '../src/systems/hazardTotems.js';
import { ARC_COIL, FOUNDRY_HAZARD_SPOTS, HAZARD_TOTEM_TAG, hazardTotemsEnabled } from '../src/data/hazardTotems.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryHallFieldSpot } from '../src/data/foundryHall.js';

const FOUNDRY = 'helios_core';

const fields = { name: 'fields', init() { this.rows = new Map(); },
  registerEnvironmental(s) { this.rows.set(s.id, { ...s }); return this.rows.get(s.id); },
  registerExternal(s) { return this.registerEnvironmental(s); },
  updateExternal(id, patch) { const row = this.rows.get(id); if (row) Object.assign(row, patch); return row; },
  unregisterExternal(id) { return this.rows.delete(id); }, hasExternal(id) { return this.rows.has(id); } };

function withFlag(on, fn) {
  const prev = process.env.SF_HAZARD_TOTEMS;
  process.env.SF_HAZARD_TOTEMS = on ? '1' : '0';
  try { return fn(); } finally {
    if (prev === undefined) delete process.env.SF_HAZARD_TOTEMS; else process.env.SF_HAZARD_TOTEMS = prev;
  }
}

/** A Foundry Swarm round on the real survivalArena + combat kernel (no physics). */
function fixture(t, { flag = true, detach = false } = {}) {
  return withFlag(flag, () => {
    const sim = createSimulation({ seed: 11, systems: [fields, runSession, survivalArena] });
    t.after(() => sim.dispose());
    const { state, bus, helpers } = sim;
    helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
    state.mode = 'flight';
    const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
    state.playerId = player.id;
    state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }),
      arenaId: FOUNDRY, phase: 'wave_intro', wave: 1 };
    const arena = sim.registry.get('survivalArena');
    if (detach) arena._hazards = null;
    const events = [];
    for (const name of [HAZARD_DISCHARGE_EVENT, 'hazard:totemMode', 'combat:damage', 'swarm:teach', 'audio:cue']) {
      bus.on(name, (payload) => events.push({ name, payload: structuredClone(payload) }));
    }
    const plan = planWave({ seed: 11, arenaId: FOUNDRY, wave: 1 });
    bus.emit('run:wavePlanned', { wave: 1, plan, tick: state.tick });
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
  });
}

function discharges(events, coilId) {
  return events.filter((e) => e.name === HAZARD_DISCHARGE_EVENT && (coilId == null || e.payload.coilId === coilId));
}

test('flag OFF: nothing spawns, no id shift, no rng draw — the round is the round without the owner', (t) => {
  assert.equal(withFlag(false, () => hazardTotemsEnabled({ settings: { gameplay: {} } })), false);
  const off = fixture(t, { flag: false });
  const bare = fixture(t, { flag: false, detach: true });
  assert.equal(off.coils().length, 0, 'no coil with the flag off');
  const ids = (h) => [...h.state.entities.keys()].join(',');
  assert.equal(ids(off), ids(bare), 'the same entity ids as a round with no hazard owner at all');
  assert.equal(off.state.rng(), bare.state.rng(), 'the shared rng stream is untouched');
  withFlag(false, () => off.step(240));
  assert.equal(discharges(off.events).length, 0);
});

test('flag ON: three coils stand in the Foundry hall on clear floor and persist across rounds', (t) => {
  const h = fixture(t);
  const coils = h.coils();
  assert.equal(coils.length, FOUNDRY_HAZARD_SPOTS.length);
  const hall = activeFoundryHall(h.state);
  assert.ok(hall, 'a live Foundry hall');
  for (const coil of coils) {
    assert.equal(coil.type, 'prop');
    assert.ok(foundryHallFieldSpot(hall, coil.pos.x, coil.pos.z, coil.radius), `${coil.data.hazardTotemSpot} on clear floor`);
    assert.equal(coil.physicsBody.mass, ARC_COIL.mass, 'real authored mass on the body the physics owner reads');
    assert.equal(coil.physicsBody.dynamic, true);
  }
  const start = coils.find((c) => c.data.hazardTotemSpot === 'arc_start');
  const d = Math.hypot(start.pos.x - hall.start.x, start.pos.z - hall.start.z);
  assert.ok(d < 320, `the start coil is in the first frame beside the start pocket (${d.toFixed(0)} WU)`);
  // A towed coil stays where the pilot left it when the next round is installed.
  start.pos.x += 90;
  const ids = coils.map((c) => c.id).sort();
  withFlag(true, () => h.bus.emit('run:wavePlanned', { wave: 2, plan: planWave({ seed: 11, arenaId: FOUNDRY, wave: 2 }), tick: h.state.tick }));
  assert.deepEqual(h.coils().map((c) => c.id).sort(), ids, 'round two keeps the same three bodies');
  assert.equal(start.alive, true);
  assert.deepEqual(planFoundryHazardSpots(hall).map((s) => s.id), FOUNDRY_HAZARD_SPOTS.map((s) => s.id));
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

test('chain order is score, then distance, then id — never insertion order — and never revisits', () => {
  const at = (id, x, z, score = 1) => ({ id, pos: { x, z }, score, valid: true });
  const field = [at(9, 100, 12), at(3, 100, -12), at(5, 60, 0, 0), at(7, 220, 0), at(4, 330, 0)];
  const lineage = () => createLineage({ spec: { digest: 't', constraints: { lineageProcBudget: 6, sameTargetCooldownTicks: 0, generationMax: 8, childMax: 3 },
    trajectory: {}, propagation: {} }, lineageId: 'test', createdTick: 0 });
  const walk = walkHazardChain({ x: 0, z: 0 }, field, lineage(), { reach: 220, hops: 3, hopRange: 170 });
  // score 1 beats the nearer score-0 body; the equal-distance tie goes to the lower id; no body twice.
  assert.deepEqual(walk.hits.map((h) => h.id), [3, 9, 7, 4]);
  const onlyBoss = walkHazardChain({ x: 0, z: 0 }, [at(5, 60, 0, 0)], lineage(), { reach: 220, hops: 3, hopRange: 170 });
  assert.deepEqual(onlyBoss.hits.map((h) => h.id), [5], 'a score-0 body (a boss) is struck when it is all there is');
  const shuffled = walkHazardChain({ x: 0, z: 0 }, [...field].reverse(), lineage(), { reach: 220, hops: 3, hopRange: 170 });
  assert.deepEqual(shuffled.hits.map((h) => h.id), [3, 9, 7, 4], 'insertion order changes nothing');
  assert.equal(new Set(walk.hits.map((h) => h.id)).size, walk.hits.length, 'no revisit');
});

test('every hop pays the shared proc budget; an exhausted budget suppresses the next hop', () => {
  const at = (id, x) => ({ id, pos: { x, z: 0 }, score: 1, valid: true });
  const field = [at(1, 50), at(2, 150), at(3, 250), at(4, 350), at(5, 450)];
  const spec = (budget) => ({ digest: 't', constraints: { lineageProcBudget: budget, sameTargetCooldownTicks: 0, generationMax: 8, childMax: 3 },
    trajectory: {}, propagation: {} });
  const full = createLineage({ spec: spec(ARC_COIL.procBudget), lineageId: 'a', createdTick: 0 });
  const walk = walkHazardChain({ x: 0, z: 0 }, field, full, { reach: 220, hops: ARC_COIL.charged.hops, hopRange: 170 });
  assert.equal(walk.hits.length, 1 + ARC_COIL.charged.hops, 'the strike plus three paid hops');
  assert.equal(lineageMetrics(full).consumed, ARC_COIL.charged.hops * PROC_COSTS.chain, 'each hop paid PROC_COSTS.chain');
  const thin = createLineage({ spec: spec(PROC_COSTS.chain * 2 + 1), lineageId: 'b', createdTick: 0 });
  const short = walkHazardChain({ x: 0, z: 0 }, field, thin, { reach: 220, hops: 3, hopRange: 170 });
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
  withFlag(true, () => h.step(180));
  const struck = new Set(discharges(h.events, coil.id).flatMap((e) => e.payload.hits.map((x) => x.id)));
  assert.ok(struck.has(foe.id), 'the hostile is struck');
  for (const friend of [h.player, callIn, wingman, neutral]) {
    assert.equal(struck.has(friend.id), false, `entity ${friend.id} is never struck`);
    assert.equal(h.events.some((e) => e.name === 'combat:damage' && e.payload.targetId === friend.id), false);
  }
  assert.equal(h.player.hull, 300);
});

test('dormant: one hostile inside 120 WU, every 1.2 s; latched: 220 WU, every 0.5 s, chaining', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.x = coil.pos.x + 900; h.player.pos.z = coil.pos.z; // far: the hint and the line are elsewhere
  const inDormant = h.hostile({ x: coil.pos.x + 100, z: coil.pos.z });
  const second = h.hostile({ x: coil.pos.x + 100, z: coil.pos.z + 130 });
  const third = h.hostile({ x: coil.pos.x + 100, z: coil.pos.z + 260 });
  const outside = h.hostile({ x: coil.pos.x - 180, z: coil.pos.z });
  withFlag(true, () => h.step(Math.round(6 / SIM_DT)));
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
  // The pilot latches: the coil charges, reaches 220 and chains through all three.
  const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  assert.equal(line.ok, true, line.reason);
  const before = h.events.length;
  withFlag(true, () => h.step(Math.round(3 / SIM_DT)));
  const charged = discharges(h.events.slice(before), coil.id);
  assert.ok(h.events.slice(before).some((e) => e.name === 'hazard:totemMode' && e.payload.mode === 'charged' && e.payload.reachWu === 220));
  assert.ok(charged.length >= 5 && charged.length <= 7, `~0.5 s cadence over 3 s (${charged.length})`);
  const ids = charged[0].payload.hits.map((x) => x.id);
  assert.deepEqual(ids, [inDormant.id, second.id, third.id], 'strike in reach, then hop on inside 170 WU by the shared rule');
  assert.ok(charged.every((d) => d.payload.charged === true));
  // The charged reach is 220: with the near hulls gone, the one at 180 WU is struck.
  for (const e of [inDormant, second, third]) e.pos.x += 2000;
  const mark = h.events.length;
  withFlag(true, () => h.step(Math.round(0.6 / SIM_DT)));
  const far = discharges(h.events.slice(mark), coil.id);
  assert.ok(far.length >= 1 && far[0].payload.hits[0].id === outside.id, 'charged reach strikes at 180 WU');
  // Cut the line: hot for 2 s, then dormant again.
  h.kernel.attachments.cut(line.attachment.id, h.player.id, 'pilot');
  const cutAt = h.state.simTime;
  withFlag(true, () => h.step(Math.round(3 / SIM_DT)));
  const mode = h.events.filter((e) => e.name === 'hazard:totemMode' && e.payload.coilId === coil.id).pop();
  assert.equal(mode.payload.mode, 'dormant');
  assert.ok(Math.abs(mode.payload.atSim - (cutAt + ARC_COIL.hotS)) < 0.1, 'stays hot ~2 s after release');
});

test('a hit lands through the damage route with a shove, credited to the pilot only when charged', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.x = coil.pos.x + 900;
  const foe = h.hostile({ x: coil.pos.x + 80, z: coil.pos.z });
  withFlag(true, () => h.step(Math.round(1.5 / SIM_DT)));
  const zap = h.events.find((e) => e.name === 'combat:damage' && e.payload.targetId === foe.id);
  assert.ok(zap, 'combat:damage receipt');
  assert.equal(zap.payload.attackerId, coil.id, 'a dormant trap is the coil\'s own hit');
  h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.player.id, targetId: coil.id });
  const before = h.events.length;
  withFlag(true, () => h.step(Math.round(1 / SIM_DT)));
  const charged = h.events.slice(before).find((e) => e.name === 'combat:damage' && e.payload.targetId === foe.id);
  assert.equal(charged?.payload.attackerId, h.player.id, 'on the pilot\'s line the kill is the pilot\'s');
  assert.ok(h.events.some((e) => e.name === 'audio:cue' && e.payload.id === ARC_COIL.audio.charged && e.payload.position));
});

test('the first-time teaching card speaks once, when the pilot first comes within 400 WU', (t) => {
  const h = fixture(t);
  const coil = h.coils().find((c) => c.data.hazardTotemSpot === 'arc_start');
  h.player.pos.x = coil.pos.x + 900;
  withFlag(true, () => h.step(30));
  assert.equal(h.events.filter((e) => e.name === 'swarm:teach').length, 0);
  h.player.pos.x = coil.pos.x + 380;
  withFlag(true, () => h.step(30));
  h.player.pos.x = coil.pos.x + 900;
  withFlag(true, () => h.step(30));
  h.player.pos.x = coil.pos.x + 100;
  withFlag(true, () => h.step(30));
  const cards = h.events.filter((e) => e.name === 'swarm:teach');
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
  const prev = process.env.SF_HAZARD_TOTEMS;
  process.env.SF_HAZARD_TOTEMS = '1';
  t.after(() => { if (prev === undefined) delete process.env.SF_HAZARD_TOTEMS; else process.env.SF_HAZARD_TOTEMS = prev; });
  const { runtime, state, bus, player } = await bootFoundrySwarm({});
  const modes = [];
  bus.on('hazard:totemMode', (p) => modes.push(p));
  const coil = [...state.entities.values()].find((e) => e.data && e.data.hazardTotemSpot === 'arc_start');
  assert.ok(coil, 'the start coil exists on the real runtime');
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
  // Tow it away: the coil follows on the line (it is real mass, not a picture).
  const from = { x: coil.pos.x, z: coil.pos.z };
  for (let i = 0; i < 180; i++) { steer(state, player, -1, 0.3); runtime.step(DT); }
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
