// C01-05 — the room does the twist: one focused check per course mechanic, each driven
// through the real producer payloads (planWave → run:wavePlanned/Started, freightLane's
// freight:* receipts, the attachments service, the purse seam) — never a fake interface.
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
import { SWARM_FORGE_PRICE, SWARM_TAP_PRICES } from '../src/data/swarmMods.js';
import { SWARM_FLOOR_CRATE_PRICE, SWARM_FLOOR_PLANS, SWARM_FLOOR_WALL_GUN_PRICE } from '../src/data/swarmFloor.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_CHARACTER_SHEET } from '../src/data/swarmCharacter.js';
import { FREIGHT_STRING_COUNT, FREIGHT_SPEED_WU_S, FREIGHT_SPACING_WU } from '../src/systems/freightLane.js';
import { FOUNDRY_FREIGHT_HALF_LENGTH } from '../src/data/foundryHall.js';
import {
  attachSectorDimmer,
  applySectorDimmer,
  resetSectorDimmerForTest,
  sectorDimmerStatus,
} from '../src/render/sectorDimmer.js';
import { makeFields } from './helpers/cryoFields.mjs';

const DT = 1 / 60;
// FOUNDRY-HALL-1: the Foundry is a closed level and its freight line runs tunnel mouth to tunnel
// mouth along the south wall, so string timings follow the level's lane, not the old 400-WU run.
const LANE_HALF = FOUNDRY_FREIGHT_HALF_LENGTH;
/** Seconds from departure until the lead container crosses the lane midpoint. */
const MIDPOINT_S = LANE_HALF / FREIGHT_SPEED_WU_S;
/** Seconds from departure until the whole string has left the far lip. */
const CROSSING_S = (2 * LANE_HALF + FREIGHT_STRING_COUNT * FREIGHT_SPACING_WU) / FREIGHT_SPEED_WU_S;
const ARENA = FOUNDRY_ARENA_ID;
const SEED = 4242;

/** Full sim-side boot: arena (freight+floor directors), wave owner, twist owner, kernel. */
function boot(wave, { ruleset = SWARM_RULESET, fly = false, bigSwarm = false, rawBus = createBus() } = {}) {
  const state = createGameState(SEED);
  if (bigSwarm) state.settings.gameplay.lightSwarm = true;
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
  // The pilot is a real entity — cohort spawn law reads it for anchors and targets.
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
  const run = createRunState({ kind: 'survival', ruleset, seed: SEED });
  run.arenaId = ARENA;
  run.wave = wave;
  run.phase = 'active';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  const kernel = getCombatKernel(ctx);

  const events = { warnings: [], departures: [], clears: [], released: [], retired: [], killed: [], riders: [] };
  bus.on('freight:warning', (p) => events.warnings.push({ ...p }));
  bus.on('freight:departed', (p) => events.departures.push(p));
  bus.on('freight:clear', (p) => events.clears.push({ ...p }));
  bus.on('freight:released', (p) => events.released.push({ ...p }));
  bus.on('entity:retired', (p) => events.retired.push({ ...p }));
  bus.on('entity:killed', (p) => events.killed.push({ ...p }));
  bus.on('swarm:freightRiders', (p) => events.riders.push(p));

  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset });
  assert.ok(plan && !plan.error && plan.swarm, `wave ${wave} plans a swarm block`);
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave, tick: 0 });

  function tick() {
    state.tick += 1;
    state.simTime = state.tick / 60;
    // Nothing flies in this host. A round that fields more than its doors hold needs the first
    // ships to leave the door, as they do in the game, or the ones behind them never get in.
    if (fly) {
      for (const e of state.entityList) {
        if (!e.alive || e.type !== 'ship' || e.data.runCohort !== 'survival') continue;
        const dx = player.pos.x - e.pos.x, dz = player.pos.z - e.pos.z, far = Math.hypot(dx, dz);
        if (far > 120) { e.pos.x += dx / far * 3; e.pos.z += dz / far * 3; }
      }
    }
    kernel.prePhysics(DT);
    survivalArena.update(DT, state);
    survivalWave.update(DT, state);
    swarmCourseTwists.update(DT, state);
    kernel.postPhysics(DT);
    // Headless integrator — same stand-in the freight tests use: apply the mirrored
    // servo force and integrate the driven bodies.
    for (const e of state.entityList) {
      const cmd = consumePhysicsCommand(e);
      if (e && e.alive !== false && cmd && cmd.control && e.data && e.data.freightString != null) {
        const m = Math.max(1, e.mass || 1);
        e.vel.x += (cmd.control.force.x / m) * DT;
        e.vel.z += (cmd.control.force.z / m) * DT;
      }
      if (e && e.alive !== false && e.data && e.data.freightString != null) {
        e.pos.x += (e.vel && e.vel.x || 0) * DT;
        e.pos.z += (e.vel && e.vel.z || 0) * DT;
      }
      if (cmd && cmd.impulses && cmd.impulses.length && e && e.alive !== false) {
        const mass = Math.max(1, e.mass || (e.physicsBody && e.physicsBody.mass) || 1);
        for (const imp of cmd.impulses) {
          if (e.vel) { e.vel.x += imp.x / mass; e.vel.z += imp.z / mass; }
        }
      }
    }
    // The real loop flushes the deferred queue at end of sim step — entity:spawned is a
    // queued event, so a headless tick owes the same drain or queued listeners never see it.
    rawBus.flush();
  }

  function tickN(n) { for (let i = 0; i < n; i++) tick(); }
  function tickUntil(simTime, maxTicks = 30000) {
    let n = 0;
    while (state.simTime < simTime && n++ < maxTicks) tick();
    assert.ok(n < maxTicks, `tickUntil(${simTime}) exceeded ${maxTicks} ticks`);
  }
  function entities() { return state.entityList.filter((e) => e && e.alive !== false); }
  function freightMembers() {
    return entities().filter((e) => e.data && e.data.freightString != null);
  }
  function attachments() {
    return Object.values((state.combat && state.combat.attachments.byId) || {})
      .filter((a) => a && a.state === 'active');
  }
  return {
    state, ctx, bus, kernel, plan, events, emitted, helpers, tick, tickN, tickUntil,
    entities, freightMembers, attachments,
    destroy() {
      survivalArena.destroy(); survivalWave.destroy();
      survivalRewards.destroy(); swarmDrops.destroy(); swarmCourseTwists.destroy();
      runSession.destroy(); kernel.dispose();
    },
  };
}

// ── Round 12 — Delivery ────────────────────────────────────────────────────────────────

test('Delivery: the Reaver package rides the first string in — spawned on the containers', () => {
  const h = boot(12);
  try {
    // The plan carries the rideFreight flag on the Reaver package and nothing dispatches
    // it through a gate.
    const riderEntries = h.plan.schedule.filter((e) => e.rideFreight === true);
    assert.equal(riderEntries.length, 1, 'exactly one schedule entry rides the freight');
    assert.equal(riderEntries[0].enemyId, 'reaver_pirate');
    h.tickUntil(21); // first string departs at t≈20
    assert.equal(h.events.riders.length, 1, 'the wave owner receipted the riders once');
    assert.equal(h.events.riders[0].riders.length, 3, 'three Reavers board the string');
    for (const pair of h.events.riders[0].riders) {
      const rider = h.state.entities.get(pair.id);
      const member = h.state.entities.get(pair.memberId);
      assert.equal(rider.data.runCohort, 'survival', 'the rider is a real cohort hostile');
      assert.equal(rider.data.swarmFreightRider.memberId, member.id, 'the ride stamp names its box');
      assert.equal(member.data.freightString, h.events.riders[0].stringId, 'the seat is a string member');
    }
    // The riders move WITH the string, seated at their containers.
    for (const pair of h.events.riders[0].riders) {
      const rider = h.state.entities.get(pair.id);
      const member = h.state.entities.get(pair.memberId);
      assert.ok(Math.abs(rider.pos.x - member.pos.x) < 60,
        `rider ${pair.id} stays seated (gap ${Math.abs(rider.pos.x - member.pos.x)})`);
    }
  } finally { h.destroy(); }
});

test('Delivery: riders detach at the lane midpoint and join the fight', () => {
  const h = boot(12);
  try {
    // First departure t≈20; the lead container crosses x=0 MIDPOINT_S later.
    h.tickUntil(20 + MIDPOINT_S + 3, 60000);
    assert.ok(h.events.riders.length >= 1, 'riders boarded');
    for (const pair of h.events.riders[0].riders) {
      const rider = h.state.entities.get(pair.id);
      assert.equal(rider.data.swarmFreightRider, null, 'the ride stamp cleared');
      assert.equal(rider.data.ai.activity.kind, 'attack_run', 'the rider fights on foot');
      // And it is no longer welded to its box — the seat writes stopped.
      const member = h.state.entities.get(pair.memberId);
      if (member && member.alive !== false) {
        const gapBefore = Math.abs(rider.pos.x - member.pos.x);
        h.tickN(30);
        const gapAfter = Math.abs(rider.pos.x - member.pos.x);
        assert.ok(gapAfter >= gapBefore, 'a detached rider stops tracking the box');
      }
    }
  } finally { h.destroy(); }
});

test('Delivery: a container cut loose before the midpoint carries its rider out of the fight', () => {
  const h = boot(12);
  try {
    h.tickUntil(21);
    assert.equal(h.events.riders.length, 1);
    const { riders } = h.events.riders[0];
    const member = h.freightMembers().find((m) => m.id === riders[0].memberId);
    assert.ok(member, 'the rider\'s container is live');
    // Cut before x=0 (the lane midpoint): the container is still west of centre.
    assert.ok(member.pos.x < 0, 'the cut lands before the midpoint');
    // The real release seam: sustained line tension over the hold envelope, exactly
    // like the freight-lane latch tests drive it.
    const attId = 'att_cut_test';
    h.state.combat.attachments.byId[attId] = {
      id: attId, defId: 'attachment_massline', ownerId: h.state.playerId ?? 1,
      targetId: member.id, controllerId: h.state.playerId, state: 'active',
      createdTick: h.state.tick, lastTension: 1e9, lastImpulse: 0, lastYank: 0,
      lastReelTick: h.state.tick,
    };
    const att = h.state.combat.attachments.byId[attId];
    for (let i = 0; i < 40; i++) { att.lastReelTick = h.state.tick; h.tick(); }
    assert.equal(h.events.released.some((r) => r.entityId === member.id && r.reason === 'line_tension'),
      true, 'the real freight owner cut the container loose');
    const rider = h.state.entities.get(riders[0].id);
    // Carried: the rider keeps its seat and tracks the ballistic box.
    assert.equal(rider.data.swarmFreightRider.memberId, member.id, 'the rider stays seated on the loose container');
    member.vel.x = 120;
    h.tick();
    assert.ok(Math.abs(rider.pos.x - member.pos.x) < 60, 'the seat follows the box as it sails');
    // The box sails; once it leaves the room the rider is routed, not a fight blocker.
    // At ordinary train speed this takes longer than the original midpoint
    // timeout. Stop at the real tunnel exit, before reaching its solid cap.
    const end = h.events.departures[0].x1;
    for (let i = 0; i < 60 * Math.ceil(CROSSING_S + 2) && member.pos.x < end; i++) {
      assert.ok(rider.data.swarmFreightRider, 'a moving rider stays aboard until the exit');
      member.vel.x = FREIGHT_SPEED_WU_S;
      member.pos.x += member.vel.x * DT;
      h.tick();
    }
    assert.equal(rider.data.ai.activity.kind, 'flee', 'a carried-away rider is routed out of the fight');
    assert.equal(swarmCourseTwists._ledger.facts.module.ridersCarried, 1,
      'a real line tension cut and a rider reaching the exit count together');
    h.tick();
    assert.equal(survivalWave._census().rows.find((row) => row.id === rider.id)?.actionable ?? false, false,
      'and the round no longer waits for it');
  } finally { h.destroy(); }
});

test('Delivery: a rider whose box is held on the Rope still steps off on its own clock', () => {
  const h = boot(12);
  try {
    h.tickUntil(21);
    const [seat] = h.events.riders[0].riders;
    const rider = h.state.entities.get(seat.id);
    const member = h.state.entities.get(seat.memberId);
    assert.ok(rider.data.transitCritical && member.data.transitCritical, 'the train and its rider stay awake across the room');
    const hold = member.pos.x;
    for (let i = 0; i < 60 * (MIDPOINT_S + 12) && rider.data.swarmFreightRider; i++) {
      member.pos.x = hold + (i % 2 ? 1 : -1); // never still, never past the middle
      h.tick();
    }
    assert.equal(rider.data.swarmFreightRider, null, 'the seat is given up');
    assert.equal(rider.data.ai.activity.kind, 'attack_run', 'and it comes for the pilot');
  } finally { h.destroy(); }
});

// ── Round 13 — Lights Out ──────────────────────────────────────────────────────────────

function fakeRig() {
  const mk = (intensity) => ({ intensity });
  return { _sectorPaletteRig: { lights: { ambient: mk(0.85), key: mk(1.7), rim: mk(0.7), fill: mk(0.35) } } };
}

test('Lights Out: the round asks the room for a quarter light, restored at the boundary', () => {
  resetSectorDimmerForTest();
  const rawBus = createBus();
  attachSectorDimmer(rawBus);
  const render = fakeRig();
  const h = boot(13, { rawBus });
  try {
    const asks = h.emitted.filter((e) => e.event === 'swarm:arenaLights');
    assert.equal(asks.length, 1, 'wave start issues one light request');
    assert.equal(asks[0].payload.level, 0.25);
    assert.equal(asks[0].payload.fadeS, 2);
    assert.equal(asks[0].payload.wave, 13);
    applySectorDimmer(render, 2);
    assert.equal(sectorDimmerStatus().reason, 'swarm_lights_out');
    assert.equal(render._sectorPaletteRig.lights.key.intensity, 1.7 * 0.25);
    // Round end restores authored light — same teardown path run:ended/save:loaded ride.
    h.bus.emit('run:waveCleared', { wave: 13 });
    const restore = h.emitted.filter((e) => e.event === 'swarm:arenaLights');
    assert.equal(restore.length, 2);
    assert.equal(restore[1].payload.level, 1);
    assert.equal(restore[1].payload.reason, 'swarm_lights_restore');
    assert.equal(restore[1].payload.wave, 13);
    assert.equal(restore[1].payload.fadeS, 2);
    applySectorDimmer(render, 2);
    assert.equal(render._sectorPaletteRig.lights.key.intensity, 1.7);
  } finally { h.destroy(); resetSectorDimmerForTest(); }
});

test('Lights Out: the dimmer scales only the sector rig — and survives a palette rewrite', () => {
  resetSectorDimmerForTest();
  const raw = createBus();
  attachSectorDimmer(raw);
  const render = fakeRig();
  raw.emit('swarm:arenaLights', { level: 0.25, fadeS: 2, reason: 'swarm_lights_out', wave: 13 });
  // Two-second wall-paced fade: halfway through the room is dimming, not yet dark.
  applySectorDimmer(render, 1);
  assert.ok(sectorDimmerStatus().level > 0.25, 'mid-fade the room is still falling');
  applySectorDimmer(render, 1.2);
  assert.equal(sectorDimmerStatus().level, 0.25, 'the fade lands on the authored quarter');
  const lights = render._sectorPaletteRig.lights;
  assert.ok(Math.abs(lights.ambient.intensity - 0.85 * 0.25) < 1e-9);
  assert.ok(Math.abs(lights.key.intensity - 1.7 * 0.25) < 1e-9);
  // A palette transition rewriting the rig mid-dim re-bases the gain — never compounds.
  lights.key.intensity = 2.2; // e.g. a sector palette lerp landed a new authored value
  applySectorDimmer(render, 0.016);
  assert.ok(Math.abs(lights.key.intensity - 2.2 * 0.25) < 1e-9, 'the rig rewrite becomes the new base');
  applySectorDimmer(render, 0.016);
  assert.ok(Math.abs(lights.key.intensity - 2.2 * 0.25) < 1e-9, 'and the scale never stacks on itself');
  // Restore returns every light to its authored number.
  raw.emit('swarm:arenaLights', { level: 1, fadeS: 0.5, reason: 'swarm_lights_restore' });
  applySectorDimmer(render, 0.5);
  assert.equal(sectorDimmerStatus().level, 1);
  assert.equal(lights.ambient.intensity, 0.85);
  assert.equal(lights.key.intensity, 2.2);
  assert.equal(lights.rim.intensity, 0.7);
  assert.equal(lights.fill.intensity, 0.35);
  resetSectorDimmerForTest();
});

// ── Round 18 — Highway Robbery ─────────────────────────────────────────────────────────

test('Highway Robbery: a touching Reaver takes 15% of the purse through the debit seam and runs', () => {
  const h = boot(18);
  try {
    h.state.run.credits = 1000;
    h.tickUntil(3); // the opening package lands at tick 0 — a few ticks seats it
    const reavers = h.entities().filter((e) => e.data && e.data.lootTableId === 'reaver_pirate');
    assert.ok(reavers.length >= 4, `the Reaver package spawned (${reavers.length})`);
    const thief = reavers[0];
    assert.equal(thief.data.swarmThief.stolen, 0, 'the robber carries the thief stamp');
    // No dealt card rides this round — the robbery IS the event.
    const playerId = h.state.playerId;
    h.bus.emit('physics:impact', {
      aId: playerId, bId: thief.id, pos: { x: thief.pos.x, z: thief.pos.z },
      normal: { x: 1, z: 0 }, preSolveClosingSpeed: 80, tick: h.state.tick,
    });
    const spends = h.emitted.filter((e) => e.event === 'run:spendRequested');
    assert.equal(spends.length, 1, 'exactly one debit request left the purse');
    assert.equal(spends[0].payload.credits, 150, '15% of 1000');
    assert.equal(spends[0].payload.reason, 'swarm:theft');
    const spent = h.emitted.filter((e) => e.event === 'run:spent');
    assert.equal(spent.length, 1, 'the purse owner answered the debit');
    assert.equal(h.state.run.credits, 850, 'the run purse is 15% lighter');
    assert.equal(thief.data.swarmThief.stolen, 150);
    assert.equal(thief.data.ai.forceFlee, true, 'the thief runs the authored egress for the gate');
    // A second touch never steals twice.
    h.bus.emit('physics:impact', {
      aId: playerId, bId: thief.id, pos: { x: thief.pos.x, z: thief.pos.z },
      normal: { x: 1, z: 0 }, tick: h.state.tick,
    });
    assert.equal(h.emitted.filter((e) => e.event === 'run:spendRequested').length, 1);
    assert.equal(h.state.run.credits, 850);
  } finally { h.destroy(); }
});

test('Highway Robbery: killing a loaded thief automatically restores exactly the missing Scrap', () => {
  const h = boot(18);
  try {
    h.state.run.credits = 1000;
    const earned = h.state.run.telemetry.scrapEarned;
    h.tickUntil(3);
    const thief = h.entities().find((e) => e.data && e.data.lootTableId === 'reaver_pirate');
    h.bus.emit('physics:impact', {
      aId: h.state.playerId, bId: thief.id,
      pos: { x: thief.pos.x, z: thief.pos.z }, normal: { x: 1, z: 0 }, tick: h.state.tick,
    });
    assert.equal(h.state.run.credits, 850);
    // The defeated robber returns the stolen purse even at a distance.
    h.bus.emit('entity:killed', { id: thief.id, tick: h.state.tick, cause: 'player_gun' });
    const bonus = h.emitted.filter((e) => e.event === 'swarm:bonusChip');
    assert.equal(bonus.length, 1);
    assert.equal(bonus[0].payload.credits, 150);
    assert.equal(bonus[0].payload.reason, 'swarm:theft');
    const drops = h.emitted.filter((e) => e.event === 'loot:drop');
    assert.deepEqual(drops, []);
    assert.equal(h.state.run.credits, 1000);
    assert.equal(h.state.run.telemetry.scrapEarned, earned, 'getting your own Scrap back earns nothing');
    const payouts = h.emitted.filter(e => e.event === 'combat:rewardPaid');
    assert.equal(payouts.length, 1);
    assert.equal(payouts[0].payload.credits, 150);
    assert.equal(payouts[0].payload.pos.x, thief.pos.x);
    h.bus.emit('entity:killed', { id: thief.id, tick: h.state.tick, cause: 'player_gun' });
    assert.equal(h.state.run.credits, 1000, 'death replay cannot return the purse twice');
  } finally { h.destroy(); }
});

test('Highway Robbery: an untouched purse lets the thief run empty-handed', () => {
  const h = boot(18);
  try {
    h.state.run.credits = 0;
    h.tickUntil(3);
    const thief = h.entities().find((e) => e.data && e.data.lootTableId === 'reaver_pirate');
    h.bus.emit('physics:impact', {
      aId: h.state.playerId, bId: thief.id,
      pos: { x: thief.pos.x, z: thief.pos.z }, normal: { x: 1, z: 0 }, tick: h.state.tick,
    });
    assert.equal(h.emitted.filter((e) => e.event === 'run:spendRequested').length, 0,
      'nothing in the purse, nothing debited');
    assert.equal(thief.data.ai.forceFlee, true, 'but the robber still runs for the gate');
  } finally { h.destroy(); }
});

// ── Round 19 — The Law ─────────────────────────────────────────────────────────────────

const LAW_IDS = new Set(['patrol_lawman', 'customs_cutter']);

test('The Law: amber lane lights hold the law hulls at the corridor edge until the string passes', () => {
  const h = boot(19);
  try {
    h.tickUntil(18); // first warning lands ~3 s before the 20 s departure
    assert.ok(h.events.warnings.length >= 1, 'the freight owner warned the room');
    const zLane = h.events.warnings[0].z0;
    const law = h.entities().filter((e) => e.data && e.data.runCohort === 'survival'
      && LAW_IDS.has(e.data.lootTableId));
    assert.ok(law.length >= 3, `law hulls are live (${law.length})`);
    for (const e of law) {
      const act = e.data.ai && e.data.ai.activity;
      assert.equal(act.kind, 'hail_hold', `law hull ${e.id} holds for the lights`);
      assert.equal(e.data.ai.roe, 'weapons_free', 'The Law waits — it does not go harmless');
      assert.ok(act.anchor && Math.abs(act.anchor.z - zLane) >= 70 - 1e-9,
        `the hold anchor sits outside the corridor (|${act.anchor.z - zLane}|)`);
    }
    const wasps = h.entities().filter((e) => e.data && e.data.runCohort === 'survival'
      && e.data.lootTableId === 'wasp_swarmer');
    for (const w of wasps) {
      assert.notEqual(w.data.ai.activity.kind, 'hail_hold', 'chaff does not observe the lights');
    }
    // Ride out the string — the lane clears and The Law goes back to work.
    h.tickUntil(20 + CROSSING_S + 4, 60000);
    const held = law.filter((e) => e.data.ai && e.data.ai.activity && e.data.ai.activity.kind === 'hail_hold');
    assert.equal(held.length, 0, 'every law hull released when the string passed');
    for (const e of law) {
      assert.equal(e.data.ai.activity.kind, 'attack_run', 'law resumes the hunt after the string');
    }
  } finally { h.destroy(); }
});

// ── Round 20 — The Yardmaster ──────────────────────────────────────────────────────────

test('The Yardmaster: the lane reverses twice behind a fresh amber, and strings run both ways', () => {
  const h = boot(20);
  try {
    // First string departs east at ~20 s; the first reversal lands at tick 25*60.
    h.tickUntil(26);
    const reversals = h.events.warnings.filter((w) => w.reversal === true);
    assert.equal(reversals.length, 1, 'the first throw repaints the amber at once');
    assert.equal(reversals[0].dir, -1, 'the next string runs west');
    assert.equal(reversals[0].requestedBy, 'swarm:yardmaster');
    // The 60 s string departs reversed: containers spawn at the east lip and travel west.
    h.tickUntil(61);
    const reversed = h.events.departures.find((d) => d.dir === -1);
    assert.ok(reversed, 'a string departed in the reversed direction');
    for (const seat of reversed.members) {
      assert.ok(seat.vx < 0, 'reversed members enter moving west');
      assert.ok(seat.x > 0, 'reversed members spawn at the east lip');
    }
    // Second throw at tick 65*60 — back to east, with its own amber first.
    h.tickUntil(66);
    const throwsTwo = h.events.warnings.filter((w) => w.reversal === true);
    assert.equal(throwsTwo.length, 2, 'the Yardmaster threw the lane twice');
    assert.equal(throwsTwo[1].dir, 1, 'the lane runs east again');
    // And the reversed string exits at the WEST lip — the direction flip is real motion.
    h.tickUntil(60 + CROSSING_S + 4, 60000);
    const westExit = h.events.retired.find((r) => r.reason === 'freight-west-exit');
    assert.ok(westExit, 'the reversed string left through the west end');
  } finally { h.destroy(); }
});

// ── Round 22 — Chain Gang ──────────────────────────────────────────────────────────────

test('Chain Gang: the cast flies in shackled pairs through the attachments service', () => {
  const h = boot(22, { fly: true });
  try {
    // Physics authority stub: the real create() path (def lookup, socket select,
    // endpoint validation) runs for real — only the Rapier handle is faked.
    h.helpers.combatPhysics = {
      createAttachment: (input) => `ph_${input.attachmentId}`,
      cutAttachment: () => true,
      setAttachmentReel: () => true,
      getAttachmentTelemetry: () => null,
    };
    // The cast lands across the opening ticks; let the gang finish pairing plus the
    // odd man's grace window.
    h.tickUntil(4);
    const cohort = h.entities().filter((e) => e.data && e.data.runCohort === 'survival' && e.type === 'ship');
    assert.ok(cohort.length >= 15, `round 22 fields its cast (got ${cohort.length})`);
    const links = h.attachments().filter((a) => a.defId === 'attachment_snarl');
    assert.ok(links.length >= 7, `the gang is chained (${links.length} links)`);
    // Every member names a partner — at most one may still wait out the odd-man
    // grace while a reinforcement lands.
    const unbound = cohort.filter((e) => e.data.swarmGangPartner == null);
    assert.ok(unbound.length <= 1, `at most one hull runs unchained (got ${unbound.length})`);
    // Each link binds two DISTINCT living cohort members at tether sockets.
    for (const link of links) {
      const a = h.state.entities.get(link.ownerId);
      const b = h.state.entities.get(link.targetId);
      assert.ok(a && b && a !== b, 'a link binds two different gang members');
      assert.equal(link.defId, 'attachment_snarl');
    }
    // Killing one member breaks its shackle through the service's own sweep — the
    // partner is freed, the record retires.
    const victim = cohort.find((e) => e.data.swarmGangPartner != null);
    const partnerId = victim.data.swarmGangPartner;
    h.helpers.removeEntity(victim.id);
    h.tickN(2);
    const freed = h.state.entities.get(partnerId);
    assert.ok(freed, 'the partner survives');
    const stillBound = h.attachments().filter((a) => a.ownerId === victim.id || a.targetId === victim.id);
    assert.equal(stillBound.length, 0, 'a dead member\'s shackles retire with it');
  } finally { h.destroy(); }
});

// ── Round 24 — Everything Must Go ──────────────────────────────────────────────────────

test('Everything Must Go: ninety seconds at half price on every till, chip on the glass', () => {
  const h = boot(24);
  try {
    // The doubling rides the stream: the authored 19-body opening stands, twice the crowd fields
    // at once, and the round ends with the sale, not on a kill count.
    const bodies = (rows) => rows.reduce((sum, e) => sum + (e.count || 0), 0);
    assert.equal(bodies(h.plan.schedule.filter((e) => !e.chaffSurge)), 19, 'the authored opening stands inside the room\'s burst law');
    assert.equal(bodies(h.plan.schedule.filter((e) => e.chaffSurge)), 18, 'and the last twenty seconds pour Wasps');
    assert.equal(h.plan.swarm.killTarget, 0);
    assert.equal(h.plan.swarm.durationTicks, 90 * 60, 'the round lasts as long as its countdown');
    assert.equal(h.plan.swarm.pressureScale, 2, 'twice the crowd fields at once');
    h.tickN(2);
    // The twist asked, the floor owner answered: every pad re-priced at half.
    const repriced = h.emitted.filter((e) => e.event === 'swarm:floorRepriced');
    assert.ok(repriced.length >= 1, 'the floor receipted the sale');
    assert.equal(repriced[0].payload.factor, 0.5);
    const pads = h.entities().filter((e) => e.data && e.data.swarmFloorPad);
    assert.ok(pads.length >= 5, `the floor is armed (${pads.length} pads)`);
    for (const pad of pads) {
      const rec = pad.data.swarmFloorPad;
      if (rec.kind === 'wall_gun') {
        const spec = SWARM_FLOOR_PLANS.helios_core.wallGuns.find((g) => g.id === rec.padId);
        assert.equal(rec.price, Math.max(1, Math.floor((spec.price ?? SWARM_FLOOR_WALL_GUN_PRICE) * 0.5)),
          `wall gun ${rec.padId} at half of its authored price (${rec.price})`);
      } else if (rec.kind === 'crate') {
        assert.equal(rec.price, SWARM_FLOOR_CRATE_PRICE * 0.5, `crate at half (${rec.price})`);
      } else if (rec.kind === 'forge') {
        // 4d2a6c4dca re-priced the Forge at 3500 (the old 5000 was the passive-income-era
        // price); the half-price sale follows the live till, not a copied number.
        assert.equal(rec.price, SWARM_FORGE_PRICE * 0.5, `forge at half (${rec.price})`);
      } else if (rec.kind === 'tap') {
        assert.equal(rec.price, SWARM_TAP_PRICES[0] * 0.5, `first tap step at half (${rec.price})`);
      }
      if (rec.price != null) assert.ok(rec.label.endsWith(` · ${rec.price}`) || rec.label.includes(String(rec.price)),
        `the tag the player reads moved with the till (${rec.label})`);
    }
    // The countdown chip is posted on the presentation flag the HUD reads.
    const chip = h.state.render && h.state.render.swarmTwistChip;
    assert.ok(chip, 'the sale chip is on the glass');
    assert.ok(chip.endsAtSimTime > h.state.simTime, 'the chip counts down');
    assert.equal(chip.totalS, 90);
    // Ninety seconds out, the room restores its own price book and the chip leaves.
    h.tickUntil(91);
    const restores = h.emitted.filter((e) => e.event === 'swarm:floorRepriced' && e.payload.factor === 1);
    assert.ok(restores.length >= 1, 'the sale ends on its own clock');
    assert.equal(h.state.render.swarmTwistChip, null, 'the chip left the glass');
    const cratePad = pads.find((e) => e.data.swarmFloorPad.kind === 'crate');
    assert.equal(cratePad.data.swarmFloorPad.price, SWARM_FLOOR_CRATE_PRICE, 'the till restored');
  } finally { h.destroy(); }
});

// ── Round 28 — Black Friday ────────────────────────────────────────────────────────────

test('Black Friday: one of each of the eight drops lands, and the whole sheet fields', () => {
  const h = boot(28, { fly: true });
  try {
    h.tickN(3);
    // The deal: eight drops, one of each house id, through the drop owner's receipts.
    const deal = h.emitted.filter((e) => e.event === 'swarm:dropDropped'
      && e.payload.reason === 'swarm:black_friday');
    const dealIds = new Set(deal.map((e) => e.payload.dropId));
    assert.equal(deal.length, 8, 'the twist dealt eight drops');
    assert.equal(dealIds.size, 8, 'every drop type fell exactly once');
    for (const id of dealIds) {
      assert.ok(['full_rack', 'heavy_hands', 'dead_weight', 'magnet',
        'big_bang', 'double_scrap', 'loose_cannon', 'free_forge'].includes(id), `house id ${id}`);
    }
    // The goods are real pickups on the floor, inside the despawn law like any drop.
    const goods = h.entities().filter((e) => e.data && e.data.swarmDrop === true);
    assert.equal(goods.length, 8, 'the deal is on the floor');
    for (const g of goods) assert.ok(g.data.despawnAt > h.state.simTime, 'the deal lives under drop law');
    const pilot = h.state.entities.get(h.state.playerId);
    assert.equal(new Set(goods.map(g => g.pos.x + ',' + g.pos.z)).size, 8);
    for (const g of goods) {
      const radius = Math.hypot(g.pos.x - pilot.pos.x, g.pos.z - pilot.pos.z);
      assert.ok(Math.abs(radius - 110) < 0.01, 'each pickup starts one short flight away');
    }
    const magnet = goods.find(g => g.data.dropId === 'magnet');
    const claim = { pickupId: magnet.id, collectorId: pilot.id, kind: magnet.data.kind };
    h.bus.emit('pickup:collected', claim);
    h.tickN(1);
    assert.equal(claim.acceptedAmount, 1);
    assert.equal(h.emitted.filter(e => e.event === 'swarm:dropCollected' && e.payload.dropId === 'magnet').length, 1);
    // A duplicate cannot take another hull's seat. Check identities at
    // both ends, including delayed arrivals after the first seats free up.
    const roster = new Set(SWARM_CHARACTER_SHEET.map(row => row.enemyId));
    assert.ok(roster.has('picket'), 'the missile rack has a seat in Black Friday');
    const types = new Set(h.plan.schedule.map((e) => e.enemyId));
    assert.deepEqual(types, roster, 'the schedule carries the complete ship roster');
    h.tickUntil(1);
    let cohort = h.entities().filter((e) => e.data && e.data.runCohort === 'survival' && e.type === 'ship');
    assert.ok(cohort.length <= 30, 'the cap owns the ceiling');
    // Free the ledger: the held half of the sheet dispatches once bodies resolve.
    for (const e of cohort.slice(0, 8)) h.helpers.removeEntity(e.id);
    h.tickUntil(12);
    cohort = h.entities().filter((e) => e.data && e.data.runCohort === 'survival' && e.type === 'ship');
    const seen = new Set([
      ...h.emitted.filter((e) => e.event === 'entity:spawned')
        .map((e) => e.payload && e.payload.entity && e.payload.entity.data && e.payload.entity.data.lootTableId),
    ].filter(Boolean));
    assert.deepEqual(seen, roster, 'every scheduled hull actually entered the room');
  } finally { h.destroy(); }
});

// ── Round 29 — Quiet ───────────────────────────────────────────────────────────────────

test('Quiet: forty silent seconds on the chip, then every gate opens at once', () => {
  const h = boot(29, { fly: true });
  try {
    // The silence is named and counting on the presentation seam.
    const chip = h.state.render.swarmTwistChip;
    assert.ok(chip && chip.label === 'QUIET', 'the hold announces itself');
    assert.ok(Math.abs(chip.endsAtSimTime - (h.state.simTime + 40)) < 1e-9, 'the hold owes forty seconds');
    // Nothing gates in while the room holds its breath.
    h.tickUntil(39);
    assert.equal(
      h.entities().filter((e) => e.data && e.data.runCohort === 'survival' && e.type === 'ship').length,
      0, 'the silence is real — no body fields inside forty seconds');
    // Then every owed package is due at once: the planner slid the whole authored
    // schedule to the hold's far side.
    const spawnTimes = [];
    h.bus.on('entity:spawned', (p) => {
      if (p && p.entity && p.entity.data && p.entity.data.runCohort === 'survival') {
        spawnTimes.push(h.state.simTime);
      }
    });
    h.tickUntil(41);
    assert.ok(spawnTimes.length >= 15, `the flood arrives as a flood (got ${spawnTimes.length})`);
    // The gates open together. A second row waits for the first to clear the door.
    assert.ok(spawnTimes.filter((t) => t === spawnTimes[0]).length >= 8, 'the first row is through on one tick');
    assert.ok(spawnTimes.at(-1) - spawnTimes[0] <= 1.05, 'and the rest are in within a second');
    assert.ok(spawnTimes[0] >= 40, 'the flood owes the hold its forty seconds first');
    const turns = h.emitted.filter(e => e.event === 'swarm:roundTurn');
    assert.deepEqual(turns.map(e => [e.payload.wave, e.payload.turnOn]), [[29, 'twist']]);
    assert.ok(Math.abs(turns[0].payload.atS - 40) <= DT, 'ten-kill window starts as the gates open');
    assert.ok(h.state.render.swarmTwistChip == null, 'the silence lets go the moment the flood lands');
  } finally { h.destroy(); }
});

test('Quiet in the big swarm: the crowd does not wait, so no forty seconds are counted down', () => {
  const h = boot(29, { fly: true, bigSwarm: true });
  try {
    h.tickUntil(1);
    assert.ok(h.state.render?.swarmTwistChip == null);
  } finally { h.destroy(); }
});
