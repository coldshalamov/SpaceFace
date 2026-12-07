// Swarm run start is ONE blocking Plan over the run's manifest (render-frame.swarm-load).
// Pure: no boot, no renderer. The loader's Plan and the opening's gate are the real ones; the
// renderer and readiness wiring are pinned by source because they need a GL context to run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createSectorArchetypeBank, stackCastItems } from '../src/render/sectorArchetypeBank.js';
import { DEADLINE_CLASS, RESOURCE_STATE, createResidencyPlanTable } from '../src/render/residencyManager.js';
import { levelStackFor } from '../src/render/contentManifest.js';
import { swarmOpeningWaits } from '../src/render/pipelineReadiness.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';

const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const readinessSource = readFileSync(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');

function setup() {
  const planTable = createResidencyPlanTable({ fileBytesEstimate: 1024 * 1024 });
  const bank = createSectorArchetypeBank({ planTable, getPresetId: () => 'medium', warn: () => {} });
  return { bank, planTable };
}

test('the run Plan holds every file of the swarm stack, lowercase, and the veil waits on it', async () => {
  const { bank, planTable } = setup();
  const stack = levelStackFor({ mode: 'swarm', arenaId: FOUNDRY_ARENA_ID });
  const expected = new Set(stackCastItems(stack, { includeMode: true }).map((item) => item.key));
  assert.ok(expected.size > 0, 'the swarm manifest names files');
  for (const key of expected) assert.equal(key, key.toLowerCase(), 'the plan key is the lowercase file ref');
  const modeOnly = new Set(stackCastItems(stack, { includeMode: false }).map((item) => item.key));
  assert.ok(expected.size >= modeOnly.size, 'the mode tier (the cast) joins a Swarm run load');

  const requested = [];
  const loadItem = async (item) => { requested.push(item.key); return {}; };
  const handle = bank.loadSector(FOUNDRY_ARENA_ID, { owner: 'arrival', isSurvival: true, arenaId: FOUNDRY_ARENA_ID, loadItem });
  const plan = bank.planOf(FOUNDRY_ARENA_ID);
  assert.equal(plan.deadlineClass, DEADLINE_CLASS.BLOCKING);
  assert.deepEqual([...plan.keys].sort(), [...expected].sort());
  assert.equal(planTable.gate(plan).open, false, 'the gate is closed while any key is only requested');
  await handle.ready;
  assert.equal(planTable.gate(plan).open, true);
  assert.equal(bank.loadProgress(FOUNDRY_ARENA_ID), 1);
  assert.equal(new Set(requested).size, expected.size, 'each file decoded once');
});

test('progress only moves forward as keys decode, and a failed key opens the gate without a hang', () => {
  const planTable = createResidencyPlanTable({ fileBytesEstimate: 1024 * 1024 });
  const plan = planTable.createPlan({ id: 'swarm-test', keys: ['a.glb', 'b.glb', 'c.glb'], deadlineClass: DEADLINE_CLASS.BLOCKING });
  let last = planTable.progress(plan);
  assert.equal(last, 0);
  for (const [key, state] of [['a.glb', RESOURCE_STATE.DECODED], ['b.glb', RESOURCE_STATE.FAILED], ['c.glb', RESOURCE_STATE.DECODED]]) {
    assert.equal(planTable.gate(plan).open, false);
    planTable.notePlanKey(key, state);
    const now = planTable.progress(plan);
    assert.ok(now >= last, 'progress is monotonic');
    last = now;
  }
  assert.equal(planTable.gate(plan).open, true);
  assert.equal(planTable.gate(plan).failed, 1);
  assert.equal(last, 1);
});

test('the opening cook starts when the plan gate is open; phones also wait for the arena tail', () => {
  assert.deepEqual(swarmOpeningWaits({ gateOpen: false, phone: false }), { mayStartCook: false, mayResolve: true });
  assert.deepEqual(swarmOpeningWaits({ gateOpen: true, phone: false }), { mayStartCook: true, mayResolve: true });
  assert.deepEqual(swarmOpeningWaits({ gateOpen: true, phone: true, tailSettled: false }), { mayStartCook: true, mayResolve: false });
  assert.deepEqual(swarmOpeningWaits({ gateOpen: true, phone: true, tailSettled: true }), { mayStartCook: true, mayResolve: true });
});

test('the survival opening awaits the run plan before the arena cook', () => {
  const castAt = readinessSource.indexOf("startPhase('cast-decode')");
  const cookAt = readinessSource.indexOf('await awaited(waitForOpeningGpuResources(state', castAt);
  assert.ok(castAt > 0 && cookAt > castAt, 'the cast decode is awaited before GPU resources are waited on');
  assert.ok(readinessSource.includes('promises.swarmCastLoad'));
});

test('the run plan starts at game:scenePrepared and again after the loading-sector reset', () => {
  assert.match(rendererSource, /_beginSwarmRunLoad\(\) \{/);
  const hookAt = rendererSource.indexOf("'game:scenePrepared'");
  assert.ok(hookAt > 0);
  const hook = rendererSource.slice(hookAt, hookAt + 4000);
  assert.match(hook, /_beginSwarmRunLoad\(\)/);
  assert.match(rendererSource, /swarm:arenaEntered[\s\S]{0,1500}_beginSwarmRunLoad\(\)/);
});

test('the stock reserve, wave hold and first-picture flag are gone from the renderer', () => {
  for (const name of ['_beginFoundryWaveStockHold', 'run:waveStockHold', 'swarmFirstPictureLiftEnabled',
    '_buildRunFlightReserve', '_warmFoundryNextWave', 'SWARM_FIRST_PICTURE_DEFAULT', 'startRunFlightReserveBehindShell',
    '_foundryShipStockBuilding', '_noteFoundryFlightStockClaim', '_foundryStockHolds', 'prepareFoundryNextWave']) {
    assert.equal(rendererSource.includes(name), false, `${name} is deleted`);
  }
});
