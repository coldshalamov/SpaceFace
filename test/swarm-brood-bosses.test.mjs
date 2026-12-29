// SWARM-07 B3 — the Brood champions: the Brood Queen at wave 65 and the Tendril at wave 70
// (15ac70e8a2 moved every champion onto waves 5, 10, 15, ... in one ordinal boss walk).
//
// Both are REAL entities on the shipped capital machinery (the FB-024 contract): the wave's
// plan carries a single champion package, the hull materializes through the ordinary cohort
// path, and `capitalBoss:start` hands it to the authored score. The Queen's flood is the
// brood cohort itself — her wave fields nothing but mites at the full population curve. The
// Tendril's body is the brood engine's segment chain: light bodies that trail the champion
// hull, split Centipede-style when a middle link dies, and collapse when the head does.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { capitalOrderKey } from '../src/ai/capitalBossOrders.js';
import {
  SWARM_RULESET, swarmBossFor, swarmCatalogIssues, swarmEligibleEnemyIds,
} from '../src/data/swarmMode.js';
import {
  swarmBroodPlan, swarmBroodPopulation, swarmBroodBossFor,
  TENDRIL_HEAD_LOOT_ID, TENDRIL_SEG_PER_WORM, TENDRIL_SEG_SPACING,
  SWARM_BROOD_MAX,
} from '../src/data/swarmBrood.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';

function boot(wave) {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(packet) { return packet; },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
    // Mirrors the production batch contract (coreSystem.spawnEntityBatch): construct the
    // whole group, settle once, return the bodies — hullFracture.commit requires it.
    spawnEntityBatch(specs, settle) {
      const bodies = specs.map((spec) => {
        const id = state.nextEntityId++;
        const entity = {
          ...spec,
          id,
          alive: true,
          pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        };
        state.entities.set(id, entity);
        state.entityList.push(entity);
        spawned.push(entity);
        return entity;
      });
      settle?.(bodies);
      return bodies;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', team: 0 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  state.run.arenaId = ARENA;
  state.run.phase = 'active';
  state.run.wave = wave;

  const ctx = { state, bus, helpers };
  survivalWave.init(ctx);
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  return { state, bus, emitted, spawned, capSys };
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalWave.update(DT);
    h.capSys.update(DT);
  }
}

function planFor(wave) {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  assert.ok(!plan.error, `wave ${wave} plans`);
  return plan;
}

function startWave(h, wave) {
  h.bus.emit('run:wavePlanned', { wave, plan: planFor(wave) });
  h.bus.emit('run:waveStarted', { wave });
  tick(h, 2);
}

function cohort(h) {
  return h.spawned.filter((e) => e.data && e.data.runCohort === SURVIVAL_COHORT_TAG);
}
function capitalBody(h) {
  return cohort(h).find((e) => e.data.missionTag === 'capital_boss');
}
function fightStore(h) {
  return h.state.capitalBossEncounters;
}
function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

test('the rotation walks the champions — the brood champions land at waves 65 and 70', () => {
  // 15ac70e8a2: one ordinal boss walk on every fifth wave (no body text beyond the subject).
  const walk = [[5, 'iron_maw'], [10, 'corsair_wing'], [15, 'mirrorjaw_foreman'],
    [20, 'yardmaster'], [25, 'the_anvil'], [30, 'forge_regent'], [65, 'brood_queen'],
    [70, 'brood_tendril'], [75, 'nest_carrier'], [80, 'casket_worm'], [85, 'furnace_maw'],
    [90, 'yardmaster'], [95, 'adjudicator_44c'], [100, 'hive_hulk']];
  for (const [wave, id] of walk) {
    const boss = swarmBossFor(wave);
    assert.equal(boss && boss.id, id, `wave ${wave}`);
  }
  assert.equal(swarmBossFor(105).id, 'iron_maw', 'the rotation wraps after the deep table');
  const w65 = planFor(65).swarm;
  assert.equal(w65.bossScoreId, 'capital_boss_brood_queen');
  assert.equal(w65.bossEnemyId, 'brood_queen');
  assert.equal(w65.bossRoom, 'brood_nest');
  const w70 = planFor(70).swarm;
  assert.equal(w70.bossScoreId, 'capital_boss_tendril');
  assert.equal(w70.bossEnemyId, 'brood_tendril');
  assert.equal(w70.bossRoom, 'coil_field');
  for (const wave of [65, 70]) {
    const champions = planFor(wave).packages.filter((p) => p.champion === true);
    assert.equal(champions.length, 1, `wave ${wave} fields one capital hull`);
    assert.equal(champions[0].count, 1);
  }
  // The whole rotation still validates — the new rows name shipped ids end to end.
  assert.deepEqual(swarmCatalogIssues(), []);
});

test('the prewarm seam sees single-enemy boss rows — the eligible-ids fix', () => {
  // Reading boss.packages directly made every capital champion invisible to the launch/dwell
  // prewarm. bossPackagesFor is the seam; the ids the wave actually fields must appear.
  assert.ok(swarmEligibleEnemyIds(15).has('mirrorjaw_foreman'), 'the Foreman prewarms');
  assert.ok(swarmEligibleEnemyIds(65).has('brood_queen'), 'the Queen prewarms');
  assert.ok(swarmEligibleEnemyIds(70).has('brood_tendril'), 'the Tendril prewarms');
});

test('the queen wave fields the flood — every body a mite, at the full population curve', () => {
  // The flood is the fight: her signature is still a room of nothing but mites. SWARM-RAMP-2
  // rewrote the size of that room — the old assertion pinned the withdrawn 400-body horde;
  // the new rule is the forty-body cap, with champion rounds keeping the full room.
  const plan = swarmBroodPlan(65, () => 0.5);
  assert.equal(plan.length, 1, 'one family, nothing else');
  assert.equal(plan[0].id, 'mite');
  assert.equal(plan[0].count, swarmBroodPopulation(65));
  assert.equal(swarmBroodPopulation(65), SWARM_BROOD_MAX,
    'her flood is the forty-body cap, not the withdrawn four-hundred-body horde');
  assert.equal(swarmBroodPopulation(60), SWARM_BROOD_MAX,
    'an ordinary champion wave also keeps the full capped room');
  assert.equal(swarmBroodBossFor(65), 'brood_queen');
  assert.equal(swarmBroodBossFor(70), 'brood_tendril');
  assert.equal(swarmBroodBossFor(60), null, 'other champions carry no brood rule');
  assert.equal(swarmBroodBossFor(71), null, 'ordinary waves carry no brood boss');
});

test('the queen lands as a real capital boss and her score runs the fight', () => {
  const h = boot(65);
  startWave(h, 65);
  const boss = capitalBody(h);
  assert.ok(boss, 'the Queen hull is a real cohort body');
  assert.equal(boss.data.lootTableId, 'brood_queen');
  assert.equal(boss.data.runWave, 65);
  assert.equal(boss.data.bountyHunt, undefined, 'capital champions never enter the hunter path');

  const fight = fightStore(h).fights['swarm:w65'];
  assert.ok(fight, 'capitalBoss:start opened a fight record');
  assert.equal(fight.encounterId, 'capital_boss_brood_queen');
  assert.equal(fight.bossId, boss.id);
  assert.equal(fight.targetId, h.state.playerId);

  const order = fightStore(h).orders[capitalOrderKey(boss.id)];
  assert.ok(order, 'the boss hull is under a capital order');
  assert.equal(order.scoreOwnsAttacks, true);

  // The score runs on its own observation: past the intro the fight starts and the flood's
  // language telegraphs through the ordinary capital seam.
  tick(h, 620);
  assert.equal(fight.started, true, 'the score is running on the live pair');
  assert.ok(named(h, 'capitalBoss:started').length > 0);
  assert.ok(named(h, 'capitalBoss:telegraph').length > 0, 'her beats telegraph before they land');
});

test('the queen\'s call lands real damage and act II requests her brood_screen wing', () => {
  const h = boot(65);
  startWave(h, 65);
  const boss = capitalBody(h);
  assert.ok(boss, 'the Queen hull is a real cohort body');
  const player = h.state.entities.get(h.state.playerId);
  // Park the pilot inside the call's band: 130 wu sits inside brood_call's 30-230 ring (and
  // inside the engage bubble), so the first authored cast has a body inside its shape when
  // the tell expires — the machinery is shared with the covered capitals; this pins the
  // Queen's own packet actually reaching the damage port.
  player.pos.x = boss.pos.x + 130;
  player.pos.z = boss.pos.z;

  // 180 intro + 150 transition, then a 126-tick tell — the call is act I's whole opening.
  tick(h, 520);
  const hits = named(h, 'capitalBoss:hit').filter((e) => e.payload.targetId === player.id);
  assert.ok(hits.length > 0, 'a live cast reached active with the pilot inside the shape');
  assert.equal(hits[0].payload.beatId, 'brood_call', 'the call is the first thing she throws');
  const damages = named(h, 'capitalBoss:damage').filter((e) => e.payload.targetId === player.id);
  assert.ok(damages.length > 0, 'the hit routes through the one damage port');
  assert.equal(damages[0].payload.origin && damages[0].payload.origin.kind, 'capital_score');
  assert.equal(damages[0].payload.attackerId, boss.id);
  assert.equal(damages[0].payload.packet.channels.kinetic, 6, 'the authored packet pays out');

  // Hurt her past the nest's 0.62 threshold — the screen request is the score's own ask,
  // stamped through the survival port exactly like the Foreman's covered screen.
  boss.hull = Math.floor(boss.hullMax * 0.5);
  tick(h, 40);
  const requests = named(h, 'capitalBoss:wingRequested');
  const screen = requests.find((e) => e.payload.wing && e.payload.wing.id === 'brood_screen');
  assert.ok(screen, 'act II asks for the brood_screen wing');
  const memberIds = named(h, 'survivalWave:cohortJoined').flatMap((e) => e.payload.ids || []);
  assert.equal(memberIds.length, 2, 'the screen fields its two authored bodies');
  const members = memberIds.map((id) => h.state.entities.get(id)).filter(Boolean);
  for (const member of members) {
    assert.equal(member.data.capitalWingGrammar, 'warden_screen');
    assert.equal(member.data.capitalWingTwist, 'protect_the_pack');
    assert.equal(member.data.runCohort, SURVIVAL_COHORT_TAG);
  }
});

test('the tendril lands as a real capital boss on wave 70', () => {
  const h = boot(70);
  startWave(h, 70);
  const boss = capitalBody(h);
  assert.ok(boss, 'the Tendril head hull landed');
  assert.equal(boss.data.lootTableId, 'brood_tendril');
  const fight = fightStore(h).fights['swarm:w70'];
  assert.ok(fight);
  assert.equal(fight.encounterId, 'capital_boss_tendril');
  tick(h, 200);
  assert.equal(fight.started, true);
});

// --- the body behind the head: the engine's segment chain ---------------------------------

function tendrilStep(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    h.engine.step(h.state);
  }
}

function addTendrilHead(h, x = 120, z = 0, vx = -30, vz = 0) {
  const head = {
    id: h.state.nextEntityId++, alive: true, type: 'ship', team: 2,
    pos: { x, z }, vel: { x: vx, z: vz }, radius: 26, mass: 300,
    data: { lootTableId: TENDRIL_HEAD_LOOT_ID, runCohort: SURVIVAL_COHORT_TAG },
  };
  h.state.entities.set(head.id, head);
  h.state.entityList.push(head);
  return head;
}
