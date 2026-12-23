import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import {
  applyDomainPathUpdate,
  configureDomainMirroring,
  createDomainDiffer,
  createDomainMirroringProfile,
} from '../src/sim/runtime/simReadModel.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import {
  CIRCUIT_DESTINATIONS,
  circuitFor,
  circuitRoundFor,
  createCircuitState,
} from '../src/systems/survivalCircuit.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { difficultyForWave } from '../src/data/survivalActs.js';
import { summarizeRunBuild } from '../src/data/runModifiers.js';
import { normalizeMutators } from '../src/systems/survivalMutators.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmRoundPreview } from '../src/data/swarmLadder.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import {
  circuitPanelLines,
  swarmForecastForRun,
  swarmNextLine,
} from '../src/ui/screens/crucibleDraft.js';

function runAtShop() {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  run.phase = 'draft';
  run.wave = 1;
  run.arenaId = 'helios_core';
  run.credits = 350;
  run.arenaMutators = [];
  run.modifiers = [];
  run.telemetry = { ...(run.telemetry || {}), swarmStake: 'contender', threats: [] };
  return run;
}

// Kept parallel to survivalRun's ordinary-Swarm planner call; this pins the inputs the shop
// must share, not an alternate source of quota or pressure values.
function canonicalPlan(run, wave) {
  return planWave({
    seed: run.seed,
    arenaId: run.arenaId,
    wave,
    act: 0,
    difficulty: difficultyForWave(wave),
    mutators: normalizeMutators(run.arenaMutators),
    buildSummary: summarizeRunBuild(run.modifiers),
    mode: 'swarm',
    ruleset: run.ruleset,
    swarmStake: typeof run.telemetry?.swarmStake === 'string' ? run.telemetry.swarmStake : null,
    swarmThreats: Array.isArray(run.telemetry?.threats) ? run.telemetry.threats : null,
    circuitRound: null,
  });
}
const enemyName = new Map(ENEMY_TYPES.map((enemy) => [enemy.id, enemy.name]));

function runPlanThroughOwner(sourceRun, wave) {
  const run = structuredClone(sourceRun);
  run.wave = wave - 1;
  run.phase = 'wave_intro';
  const events = [];
  const listeners = new Map();
  const bus = {
    on(name, listener) {
      const rows = listeners.get(name) || [];
      rows.push(listener);
      listeners.set(name, rows);
      return () => rows.splice(rows.indexOf(listener), 1);
    },
    emit(name, payload) {
      events.push({ name, payload });
      for (const listener of [...(listeners.get(name) || [])]) listener(payload);
    },
  };
  const state = createGameState(run.seed);
  state.run = run;
  const owner = Object.assign({}, survivalRun);
  owner.init({ state, bus });
  owner._planCurrentWaveIntro(run);
  owner.destroy();
  return events.find((event) => event.name === 'run:wavePlanned')?.payload?.plan || null;
}

test('shop forecast follows canonical stake, Threat, modifier and mutator plan inputs', () => {
  const run = runAtShop();
  const expectedAt = (wave) => {
    const plan = canonicalPlan(run, wave);
    const authored = swarmRoundPreview({ arenaId: run.arenaId, wave, seed: run.seed });
    const forecast = swarmForecastForRun(run, wave);
    assert.ok(plan && plan.swarm);
    assert.equal(forecast.killTarget, plan.swarm.killTarget);
    assert.equal(forecast.concurrent, plan.swarm.concurrent);
    assert.deepEqual(forecast.roster, [...new Set(plan.swarm.roster
      .filter((entry) => entry.weight > 0)
      .map((entry) => enemyName.get(entry.enemyId))
      .filter(Boolean))]);
    assert.equal(forecast.newcomer, plan.swarm.newcomer?.name || null);
    assert.deepEqual(forecast.boss, plan.swarm.boss && plan.swarm.bossLabel
      ? { label: plan.swarm.bossLabel } : null);
    assert.equal(forecast.zone.name, authored.zone.name);
    assert.equal(forecast.event?.name || null, authored.event?.name || null);
    return forecast;
  };

  const base = expectedAt(2);
  // DEMO-SWARM-BUDGET-1 — wave 2 owes its approved round budget (16) from
  // swarmCourseCast.js (director 2026-11-20), and every stake rides its own pressure leg
  // off that figure.
  assert.equal(base.killTarget, 16,
    'approved round budgets in swarmCourseCast.js (director 2026-11-20)');
  assert.equal(base.concurrent, 11);
  let line = swarmNextLine(base);
  // Plain words (R18, design/overhaul/04_SWARM.md): 'up to 11 at once', not the planner's 'room cap 11'.
  assert.match(line, /16 to clear, up to 11 at once/,
    'approved round budgets in swarmCourseCast.js (director 2026-11-20)');
  assert.doesNotMatch(line, /11 in the room|admissions/i);
  // EC-Z01 — the next round's own question rides the forecast as its inbound line.
  assert.ok(line.endsWith(`· ${swarmCourseFor(2).question}`), line);

  run.telemetry.swarmStake = 'exhibition';
  assert.equal(expectedAt(2).killTarget, 10,
    'exhibition rides the approved round-2 budget — approved round budgets in swarmCourseCast.js (director 2026-11-20)');
  run.telemetry.swarmStake = 'veteran';
  assert.equal(expectedAt(2).killTarget, 18,
    'veteran rides the approved round-2 budget — approved round budgets in swarmCourseCast.js (director 2026-11-20)');
  run.telemetry.swarmStake = 'ironbound';
  assert.equal(expectedAt(2).killTarget, 21,
    'ironbound rides the approved round-2 budget — approved round budgets in swarmCourseCast.js (director 2026-11-20)');

  run.telemetry.swarmStake = 'contender';
  run.telemetry.threats = ['thick_pack'];
  const threatened = expectedAt(2);
  assert.equal(threatened.killTarget, 22,
    'contender + thick_pack rides the approved round-2 budget — approved round budgets in swarmCourseCast.js (director 2026-11-20)');
  assert.equal(threatened.concurrent, 15);

  run.modifiers = [{ kind: 'weapon', offerId: 'throw', verb: 'Throw', defId: 'wpn_concussion_cannon_m', wave: 1 }];
  run.arenaMutators = ['heavies_only'];
  const changedBuild = expectedAt(2);
  assert.deepEqual(changedBuild.roster, ['Bruiser Brawler', 'Corsair Raider', 'Anchor Controller']);

  run.arenaMutators = [];
  run.modifiers = [];
  const boss = expectedAt(20);
  // ca74e15f3328 (C01-01) authored the course's own boss map — the Yardmaster holds
  // round 20; the Foreman now keeps round 15.
  assert.equal(boss.boss?.label, 'The Yardmaster');
  assert.match(swarmNextLine(boss), /boss: The Yardmaster/);
  assert.doesNotMatch(swarmNextLine(boss), /inbound:/, 'a round without a question shows none');
  const newcomer = expectedAt(14);
  // 4757ab2081e1 (C01-04) authored cast debuts on the course rounds — the Anchor
  // Controller's first sighting is round 14's cast row; the generated roster clock
  // (fromWave 22) is no longer where a debut is announced.
  assert.equal(newcomer.newcomer, 'Anchor Controller');
  assert.match(swarmNextLine(newcomer), /new: Anchor Controller/);
});

test('shop values agree with survivalRun’s actual planning handler, not a parallel planner fixture', () => {
  const run = runAtShop();
  run.telemetry.swarmStake = 'ironbound';
  run.telemetry.threats = ['thick_pack'];
  run.modifiers = [{ kind: 'weapon', offerId: 'throw', verb: 'Throw', defId: 'wpn_concussion_cannon_m', wave: 1 }];
  run.arenaMutators = ['heavies_only'];
  const actual = runPlanThroughOwner(run, 2);
  const forecast = swarmForecastForRun(run, 2);
  assert.ok(actual?.swarm);
  assert.equal(forecast.killTarget, actual.swarm.killTarget);
  assert.equal(forecast.concurrent, actual.swarm.concurrent);
  assert.deepEqual(forecast.roster, [...new Set(actual.swarm.roster
    .filter((entry) => entry.weight > 0)
    .map((entry) => enemyName.get(entry.enemyId))
    .filter(Boolean))]);

  // A later ordinary-Swarm boss forecast also agrees with the production owner plan.
  run.telemetry.threats = [];
  run.arenaMutators = [];
  run.modifiers = [];
  const actualBoss = runPlanThroughOwner(run, 20);
  const bossForecast = swarmForecastForRun(run, 20);
  assert.equal(bossForecast.killTarget, actualBoss.swarm.killTarget);
  assert.equal(bossForecast.concurrent, actualBoss.swarm.concurrent);
  assert.equal(bossForecast.boss.label, actualBoss.swarm.bossLabel);
});
test('domain wire publishes the merged Bench purchase snapshot', async () => {
  configureDomainMirroring(createDomainMirroringProfile('station'));
  const sourceRun = runAtShop();
  sourceRun.phase = 'refit';
  sourceRun.wave = 10;
  const sourceState = {
    run: sourceRun,
    survivalDraftPublic: {
      offers: [], wave: sourceRun.wave, notice: null,
      reroll: { open: true, credits: sourceRun.credits },
      preparation: null, generation: 0, refitRows: [],
    },
  };
  const differ = createDomainDiffer();
  const roots = new Map();
  const applyWire = (updates) => {
    for (const update of structuredClone(updates)) applyDomainPathUpdate(roots, update);
  };
  applyWire(differ.diff(sourceState, 0).updates);

    // Worker-side result publication replaces the detached public snapshot. Mirror the
    // production host hook by invoking the same differ API here: only existing run descendants
    // are invalidated, so changed canonical planner inputs can accompany this result pass.
    sourceRun.credits = 214;
    sourceRun.telemetry.swarmStake = 'exhibition';
    sourceRun.modifiers = [{ kind: 'weapon', offerId: 'throw', verb: 'Throw', defId: 'wpn_concussion_cannon_m', wave: 1 }];
    sourceState.survivalDraftPublic = {
      ...sourceState.survivalDraftPublic,
      notice: 'Patched +20 hull.',
      reroll: { open: true, credits: 214 },
      offers: [], refitRows: [],
    };
    assert.ok(differ.invalidateSubtree('run') > 0, 'shop result invalidates existing run descendants only');
    const resultPass = differ.diff(sourceState, 1);
    const resultUpdates = structuredClone(resultPass.updates);
    const resultPaths = new Set(resultUpdates.map((update) => update.segs.join('.')));
    for (const path of ['survivalDraftPublic', 'run.credits', 'run.telemetry', 'run.modifiers']) {
      assert.ok(resultPaths.has(path), `${path} accompanies the same component result pass`);
    }
    applyWire(resultUpdates);

    const mirroredRun = roots.get('run');
    const mirroredDraft = roots.get('survivalDraftPublic');
    assert.equal(mirroredRun.credits, 214);
    assert.equal(mirroredRun.telemetry.swarmStake, 'exhibition');
    assert.equal(mirroredRun.modifiers[0].defId, 'wpn_concussion_cannon_m');
    assert.equal(mirroredDraft.reroll.credits, 214);

});

test('unavailable forecast inputs return no line rather than throwing or inventing a base plan', () => {
  const run = runAtShop();
  assert.equal(swarmForecastForRun(null, 2), null);
  assert.equal(swarmForecastForRun(run, 0), null);
  assert.equal(swarmForecastForRun({ ...run, arenaId: 'not_a_real_arena' }, 2), null);
  assert.equal(swarmForecastForRun({ ...run, modifiers: null, arenaMutators: null, telemetry: null }, 2)?.killTarget, 16,
    'the unstaked fallback still answers the approved round-2 budget — approved round budgets in swarmCourseCast.js (director 2026-11-20)');
});
