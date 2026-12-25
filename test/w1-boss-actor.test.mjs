// W1-BOSS-ACTOR — the Iron Maw is the fight its score wrote, and its bar is its health.
//
// Swarm materializes a score-backed champion from a stock enemy row only for its model; the
// body it fights with is the score's own `capital_hull` actor (680 hull, no shield, no armour
// for the Iron Maw). The live boss bar, the run-over's last read and the Adventure overlay all
// read one boss record, so a hull hit moves the bar and a torn plate moves a pip.

import test from 'node:test';
import assert from 'node:assert/strict';

import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { capitalOrderKey } from '../src/ai/capitalBossOrders.js';
import { SWARM_RULESET, swarmBossFor } from '../src/data/swarmMode.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { survivalHud } from '../src/ui/survivalHud.js';
import { buildCapitalBossRecord, capitalBossMeterFraction } from '../src/systems/capitalBossRecord.js';
import { capitalBossReadouts } from '../src/presentation/capitalBossPresentation.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';

function boot(wave, ruleset = SWARM_RULESET) {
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
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', team: 0 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  state.run = createRunState({ kind: 'survival', ruleset, seed: SEED });
  state.run.arenaId = ARENA;
  state.run.phase = 'active';
  state.run.wave = wave;

  const ctx = { state, bus, helpers };
  survivalWave.init(ctx);
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  swarmJuice.init(ctx);
  return { state, bus, emitted, spawned, capSys };
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalWave.update(DT);
    h.capSys.update(DT);
    swarmJuice.update(DT, h.state);
  }
}

function planFor(wave, ruleset = SWARM_RULESET) {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset });
  assert.ok(!plan.error, `wave ${wave} plans`);
  return plan;
}

function startWave(h, wave) {
  h.bus.emit('run:wavePlanned', { wave, plan: planFor(wave, h.state.run.ruleset) });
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

test('an Iron Maw spawned through Swarm is the score actor: 680 hull, no shield, no armour', () => {
  const h = boot(5);
  startWave(h, 5);
  const maw = capitalBody(h);
  assert.ok(maw, 'the wave fields the Iron Maw as a capital champion');
  const actor = IRON_MAW.actors.find((a) => a.role === 'capital_hull');
  assert.equal(maw.hull, 680);
  assert.equal(maw.hullMax, 680);
  assert.equal(maw.shield, 0);
  assert.equal(maw.shieldMax, 0);
  assert.equal(maw.armorHp, 0);
  assert.equal(maw.armorMax, 0);
  assert.equal(maw.shieldRegenRate, 0);
  // 8ab8d800d0 (SIM-MAW-BIG): Swarm fields the Maw twice the size — the score
  // actor's 420/28 stays the Adventure hull; Swarm fights swarmHull 1200/56.
  assert.equal(maw.mass, IRON_MAW.swarmHull.mass);
  assert.equal(maw.radius, IRON_MAW.swarmHull.radius);
  assert.equal(maw.maxSpeed, actor.maxSpeed);
  h.capSys.destroy();
});

test('after 340 hull damage the live bar, the record and the run-over all read 0.5 with both plates attached', () => {
  const h = boot(5);
  startWave(h, 5);
  const maw = capitalBody(h);
  tick(h, 3);
  maw.hull -= 340;
  tick(h, 20);

  const fight = Object.values(fightStore(h).fights).find((f) => f.bossId === maw.id);
  assert.ok(fight && fight.plates.length === 2 && fight.plates.every((p) => p.attached),
    'both authored plates are still on');

  const record = buildCapitalBossRecord(h.state, fight);
  assert.equal(record.winMeter, 'hull');
  assert.equal(record.plates.length, 2);
  assert.ok(record.plates.every((p) => p.attached));
  assert.equal(capitalBossMeterFraction(record), 0.5);

  const vitals = survivalHud._bossVitals(h.state);
  assert.ok(vitals, 'the champion bar is up');
  assert.equal(vitals.pct, 0.5, 'the bar is the boss hull, not the plate count');
  assert.equal(vitals.plates.length, 2, 'plates ride along as pips');

  const hps = h.emitted.filter((e) => e.event === 'swarm:bossHp').map((e) => e.payload);
  assert.ok(hps.length > 0, 'the run-over feed publishes');
  assert.equal(hps.at(-1).frac, 0.5, 'the run-over reads the same 0.5');

  const readout = capitalBossReadouts(h.state, []).find((r) => r && r.fightId === fight.fightId);
  assert.equal(readout.meterFraction, 0.5, 'the Adventure overlay reads the same 0.5');
  assert.equal(readout.pips.length, 2);

  // A torn plate darkens a pip and leaves the bar where the guns put it.
  fight.plates[0].attached = false;
  const after = survivalHud._bossVitals(h.state);
  assert.equal(after.pct, 0.5);
  assert.deepEqual(after.plates.map((p) => p.attached), [false, true]);
  h.capSys.destroy();
});
