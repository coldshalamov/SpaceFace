// SWARM-LATE-ROUNDS-1 — rounds 11-29 each deliver the promise in their name.
//
// Three late rounds had no room mechanic behind their line: Rush Hour dealt an unrelated
// sideways card, Tailgate's heavy gated in like everything else, and The Choir had rings of
// zealots but no singer. This suite drives the three new room twists through the real
// producers (planWave, freightLane's own receipts, the warden guard link), then holds the
// name test: with the title hidden, a round's twist and printed opening identify it alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { FOUNDRY_FREIGHT_HALF_LENGTH } from '../src/data/foundryHall.js';
import {
  FREIGHT_RUSH_PERIOD_S, FREIGHT_SPEED_WU_S, FREIGHT_SPACING_WU, FREIGHT_STRING_COUNT,
} from '../src/systems/freightLane.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_COURSE } from '../src/data/swarmCourse.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { swarmTwistFor } from '../src/data/swarmTwists.js';
import { updateSwarmWarden } from '../src/ai/swarmSpecialistRuntime.js';
import { wardScreenTarget } from '../src/ai/specialistCounterplay.js';
import { specialistPlanForEntity } from '../src/ai/specialistPlans.js';
import { isCorePackCandidate as isPackCandidate } from '../src/ai/core/brain.js';
import { markCheapCohortMembers } from '../src/systems/tacticalAI.js';

const DT = 1 / 60;
const ARENA = FOUNDRY_ARENA_ID;
const SEED = 4242;
const LANE_HALF = FOUNDRY_FREIGHT_HALF_LENGTH;
const MIDPOINT_S = LANE_HALF / FREIGHT_SPEED_WU_S;
const CROSSING_S = (2 * LANE_HALF + FREIGHT_STRING_COUNT * FREIGHT_SPACING_WU) / FREIGHT_SPEED_WU_S;

function makeFields() {
  const live = new Map();
  return {
    registerEnvironmental(spec) { live.set(spec.id, spec); return spec; },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(id); },
    updateExternal(id, patch) { const row = live.get(id); if (row) Object.assign(row, patch); return row || null; },
    hasExternal(id) { return live.has(id); },
  };
}

/** The real sim-side boot the course twist suite uses: arena (freight+floor), wave, twists. */
function boot(wave) {
  const state = createGameState(SEED);
  const rawBus = createBus();
  const emitted = [];
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    emit(event, payload) {
      emitted.push({ event, payload });
      rawBus.emit(event, payload);
    },
  };
  const budget = makeBudgetApi(state);
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? state.nextEntityId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      bus.emit('entity:spawned', { id: entity.id, type: entity.type, entity });
      return entity;
    },
    removeEntity(id) {
      const e = state.entities.get(id);
      if (e) { e.alive = false; bus.emit('entity:destroyed', { id, entity: e }); }
    },
  };
  const player = { id: state.nextEntityId++, alive: true, type: 'ship', team: 1,
    pos: { x: 0, z: -120 }, vel: { x: 0, z: 0 }, radius: 10, mass: 60, hull: 200, hullMax: 200, data: {} };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  rawBus.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  const fields = makeFields();
  const registry = { get: (name) => name === 'fields' ? fields : null };
  const ctx = { state, bus, helpers, registry };
  runSession.init(ctx);
  survivalArena.init(ctx);
  survivalWave.init(ctx);
  survivalRewards.init(ctx);
  swarmDrops.init(ctx);
  swarmCourseTwists.init(ctx);
  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  run.arenaId = ARENA;
  run.wave = wave;
  run.phase = 'active';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  const kernel = getCombatKernel(ctx);

  const events = { warnings: [], departures: [], riders: [], released: [] };
  bus.on('freight:warning', (p) => events.warnings.push({ ...p }));
  bus.on('freight:departed', (p) => events.departures.push({ ...p, members: p.members }));
  bus.on('swarm:freightRiders', (p) => events.riders.push(p));
  bus.on('freight:released', (p) => events.released.push({ ...p }));

  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  assert.ok(plan && !plan.error && plan.swarm, `wave ${wave} plans a swarm block`);
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave, tick: 0 });

  function tick() {
    state.tick += 1;
    state.simTime = state.tick / 60;
    kernel.prePhysics(DT);
    survivalArena.update(DT, state);
    survivalWave.update(DT, state);
    swarmCourseTwists.update(DT, state);
    kernel.postPhysics(DT);
    for (const e of state.entityList) {
      const cmd = consumePhysicsCommand(e);
      if (e && e.alive !== false && cmd && cmd.control && e.data && e.data.freightString != null) {
        const m = Math.max(1, e.mass || 1);
        e.vel.x += (cmd.control.force.x / m) * DT;
        e.vel.z += (cmd.control.force.z / m) * DT;
        e.pos.x += (e.vel.x || 0) * DT;
        e.pos.z += (e.vel.z || 0) * DT;
      }
      if (cmd && cmd.impulses && cmd.impulses.length && e && e.alive !== false) {
        const mass = Math.max(1, e.mass || (e.physicsBody && e.physicsBody.mass) || 1);
        for (const imp of cmd.impulses) {
          if (e.vel) { e.vel.x += imp.x / mass; e.vel.z += imp.z / mass; }
        }
      }
    }
    rawBus.flush();
  }
  function tickN(n) { for (let i = 0; i < n; i++) tick(); }
  function tickUntil(simTime, maxTicks = 40000) {
    let n = 0;
    while (state.simTime < simTime && n++ < maxTicks) tick();
    assert.ok(n < maxTicks, `tickUntil(${simTime}) exceeded ${maxTicks} ticks`);
  }
  function entities() { return state.entityList.filter((e) => e && e.alive !== false); }
  return {
    state, ctx, bus, plan, events, emitted, helpers, tick, tickN, tickUntil, entities,
    destroy() {
      survivalArena.destroy(); survivalWave.destroy();
      survivalRewards.destroy(); swarmDrops.destroy(); swarmCourseTwists.destroy();
      runSession.destroy(); kernel.dispose();
    },
  };
}

// ── Round 16 — Rush Hour ──────────────────────────────────────────────────────────────

test('Rush Hour: the lane runs at double cadence and both ways for the round', () => {
  const h = boot(16);
  try {
    // The room mechanic owns the round; no dealt card runs over it.
    const req = h.emitted.filter((e) => e.event === 'freight:rushRequested');
    assert.equal(req.length, 1, 'the round asks the freight owner exactly once');
    assert.equal(req[0].payload.periodS, FREIGHT_RUSH_PERIOD_S);
    assert.equal(req[0].payload.alternateDir, true);
    const lane = survivalArena._freight.diagnostics();
    assert.equal(lane.periodS, FREIGHT_RUSH_PERIOD_S, 'the lane accepted the doubled cadence');
    assert.equal(lane.alternateDir, true);
    // The first rush string is pulled forward; the amber still leads by the authored beat.
    h.tickUntil(7);
    assert.ok(h.events.warnings.length >= 1, 'the first rush string is warned');
    assert.ok(h.events.warnings[0].t <= 5.2, `warning lands before the pulled-forward departure (${h.events.warnings[0].t})`);
    h.tickUntil(9);
    assert.equal(h.events.departures.length, 1, 'the first string departed');
    // Two strings on the doubled clock, entering from opposite mouths.
    h.tickUntil(30);
    assert.ok(h.events.departures.length >= 2, 'a second string inside 30 s (the ordinary lane owes one)');
    const [a, b] = h.events.departures;
    assert.notEqual(a.dir, b.dir, 'the next string runs the other way — both lanes are running');
    for (const member of b.members) {
      assert.equal(Math.sign(member.vx), Math.sign(b.dir), 'the reversed string enters moving its own way');
    }
  } finally { h.destroy(); }
});

test('Rush Hour: the cast is a full pack drawn from five kinds', () => {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 16, ruleset: SWARM_RULESET });
  const kinds = new Set(plan.schedule.map((e) => e.enemyId));
  assert.ok(kinds.size >= 5, `the round fields a full mix (${kinds.size} kinds)`);
  const opening = plan.packages.reduce((sum, p) => sum + p.count, 0);
  assert.equal(opening, 19, 'the authored opening stands');
});

// ── Round 27 — Tailgate ───────────────────────────────────────────────────────────────

test('Tailgate: the heavy rides the string past the midpoint, then fights when the pass ends', () => {
  const h = boot(27);
  try {
    const riding = h.plan.schedule.filter((e) => e.rideFreight === true);
    assert.equal(riding.length, 1, 'exactly one schedule entry rides the freight');
    assert.equal(riding[0].enemyId, 'bruiser_brawler', 'the rider is the heavy');
    h.tickUntil(21);
    assert.equal(h.events.riders.length, 1, 'the wave owner receipted the rider once');
    const pair = h.events.riders[0].riders[0];
    const rider = h.state.entities.get(pair.id);
    const member = h.state.entities.get(pair.memberId);
    assert.equal(rider.data.lootTableId, 'bruiser_brawler', 'the heavy is on the box');
    assert.equal(rider.data.swarmFreightRider.memberId, member.id);
    // Past the midpoint the heavy is STILL riding — that is what makes it a tailgate.
    h.tickUntil(20 + MIDPOINT_S + 3);
    assert.ok(rider.data.swarmFreightRider != null, 'the heavy does not step off at the midpoint');
    assert.ok(Math.abs(rider.pos.x - member.pos.x) < 60, 'the rider stays seated on the passing box');
    // The string leaves the room; the heavy steps off where the pass ends and fights.
    h.tickUntil(20 + CROSSING_S + 4);
    assert.equal(rider.data.swarmFreightRider, null, 'the ride ends with the pass');
    assert.equal(rider.data.ai.activity.kind, 'attack_run', 'the heavy joins the fight after the pass');
  } finally { h.destroy(); }
});

// ── Round 23 — The Choir ──────────────────────────────────────────────────────────────

test('The Choir: one zealot sings, its guard link carries the pack, and killing it drops the song', () => {
  const h = boot(23);
  try {
    h.tickN(3);
    const zealots = h.entities().filter((e) => e.data && e.data.lootTableId === 'choir_zealot');
    const singers = zealots.filter((e) => e.data.swarmChoirSinger === true);
    assert.equal(singers.length, 1, 'exactly one singer in the ring');
    const singer = singers[0];
    const ward = zealots.find((e) => e !== singer);
    assert.ok(ward, 'there is a pack to sing to');
    // The singer is a zealot carrying the warden's plan and guard link, and it leaves the
    // pack brain so the tactical stack can hold the screen.
    assert.equal(specialistPlanForEntity(singer)?.verb, 'ward_screen', 'the singer runs the warden verb');
    assert.equal(isPackCandidate(singer, h.state), false, 'the singer leaves the pack brain');
    assert.equal(isPackCandidate(ward, h.state), true, 'the rest of the pack stays on the pack brain');
    // Put the pair in link range on one shot line, then let the real warden runtime elect
    // the link. The singer is a zealot, but the guard machinery is the warden's own.
    singer.pos = { x: 0, z: 0 };
    ward.pos = { x: 100, z: 0 };
    h.state.tick = 10;
    const verb = updateSwarmWarden(h.state, singer, 'screen_hold', 0, 10, false);
    assert.ok(verb && verb.targetId === ward.id, 'the singer guards its nearest packmate');
    const attacker = { id: 999001, pos: { x: -200, z: 0 } };
    const screen = wardScreenTarget(h.state, attacker, ward, { kind: 'weapon' });
    assert.equal(screen && screen.id, singer.id, 'a shot on the packmate routes through the singer');
    // Break the song: a dead singer screens nothing.
    singer.alive = false;
    const after = wardScreenTarget(h.state, attacker, ward, { kind: 'weapon' });
    assert.equal(after, null, 'the halos drop with the singer');
  } finally { h.destroy(); }
});

test('The Choir: no second singer is elected after the first dies', () => {
  const h = boot(23);
  try {
    h.tickN(3);
    const first = h.entities().find((e) => e.data && e.data.swarmChoirSinger === true);
    assert.ok(first);
    h.helpers.removeEntity(first.id);
    h.bus.emit('entity:killed', { id: first.id, tick: h.state.tick });
    h.tickN(120);
    const singers = h.entities().filter((e) => e.data && e.data.swarmChoirSinger === true);
    assert.equal(singers.length, 0, 'the song stays broken for the rest of the round');
  } finally { h.destroy(); }
});

// ── The stack fix every role-problem enemy depends on ────────────────────────────────

test('a role-problem hull keeps its verb — the cheap-cohort stamp never demotes it', () => {
  const body = (id, enemyId, counterVerb) => ({
    id, type: 'ship', alive: true, pos: { x: id, z: 0 },
    data: {
      lootTableId: enemyId,
      ...(counterVerb ? { counterVerb } : {}),
      ai: { cohortRecipe: 'fodder_river' },
    },
  });
  const warden = body(1, 'warden_escort', 'well');
  const screen = body(2, 'pd_screen_escort', 'well');
  const anchor = body(3, 'field_anchor_controller', 'rope');
  const jackal = body(4, 'mine_layer_jackal', 'shove');
  const wasp = body(5, 'wasp_swarmer', null);
  const list = [warden, screen, anchor, jackal, wasp];
  markCheapCohortMembers({}, list);
  for (const e of [warden, screen, anchor, jackal]) {
    assert.equal(e.data.ai.passive, undefined,
      `${e.data.lootTableId} must stay on the tactical stack — its verb lives there`);
    assert.equal(e.data.ai.allowPassiveManeuver, undefined);
  }
  assert.equal(wasp.data.ai.passive, true, 'plain fodder still takes the cheap passive lane');
  assert.equal(wasp.data.ai.allowPassiveManeuver, false);
});

// ── The name test ─────────────────────────────────────────────────────────────────────

test('with its name hidden, each late round\'s twist and printed cast identify it alone', () => {
  const seen = new Map();
  for (let wave = 11; wave <= 29; wave++) {
    if ([15, 20, 25].includes(wave)) continue; // boss rounds belong to SWARM-BOSSES-1
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
    const twist = swarmTwistFor(wave, ARENA);
    const signature = JSON.stringify({
      twist: twist ? twist.id : null,
      cast: plan.packages.map((p) => [p.enemyId, p.count, p.gateGroup, p.atTick, p.debut === true, p.staged === true]),
    });
    assert.ok(!seen.has(signature), `rounds ${seen.get(signature)} and ${wave} are indistinguishable without their names`);
    seen.set(signature, wave);
    // And the signature is not empty: the round prints a real cast.
    assert.ok(plan.packages.length >= 3, `round ${wave} prints a cast`);
    const course = SWARM_COURSE[wave - 1];
    assert.ok(course && course.name, `round ${wave} keeps its authored name`);
  }
});

test('every late round fields the enemy its name promises', () => {
  const promised = {
    11: ['warden_escort'],
    13: ['quiet_ghost'],
    14: ['field_anchor_controller'],
    16: ['reaver_pirate', 'corsair_raider'],
    17: ['pd_screen_escort', 'bruiser_brawler'],
    18: ['reaver_pirate'],
    19: ['patrol_lawman', 'customs_cutter'],
    21: ['bruiser_brawler'],
    22: ['tether_control_raider'],
    23: ['choir_zealot'],
    26: ['warden_escort'],
    27: ['bruiser_brawler'],
    28: ['quiet_ghost', 'customs_cutter', 'choir_zealot'],
    29: ['reaver_pirate', 'corsair_raider'],
  };
  for (const [wave, ids] of Object.entries(promised)) {
    const cast = swarmCastFor(Number(wave));
    assert.ok(cast, `round ${wave} has a cast`);
    const fielded = new Set([...cast.stream.map((e) => e.enemyId), ...cast.packages.map((p) => p.enemyId)]);
    for (const id of ids) {
      assert.ok(fielded.has(id), `round ${wave} fields ${id}`);
    }
  }
});
