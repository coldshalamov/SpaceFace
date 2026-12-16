// Swarm run start is ONE blocking Plan over the run's manifest (render-frame.swarm-load).
// Pure: no boot, no renderer. The loader's Plan and the opening's gate are the real ones; the
// renderer and readiness wiring are pinned by source because they need a GL context to run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createSectorArchetypeBank, stackCastItems } from '../src/render/sectorArchetypeBank.js';
import { DEADLINE_CLASS, RESOURCE_STATE, createResidencyPlanTable } from '../src/render/residency/planTable.js';
import { levelStackFor } from '../src/render/contentManifest.js';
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
  assert.equal(planTable.gate(plan).complete, true);
  assert.equal(bank.loadProgress(FOUNDRY_ARENA_ID), 1);
  assert.equal(new Set(requested).size, expected.size, 'each file decoded once');
});

test('a live title load grows to the selected ship and launch capacity without reissuing files', async () => {
  const { bank, planTable } = setup();
  const arenaId = FOUNDRY_ARENA_ID;
  const playerShipId = 'ship_kestrel';
  const required = stackCastItems(levelStackFor({ mode: 'swarm', arenaId, playerShipId }), { includeMode: true });
  const calls = [];
  let release, releasePilot;
  const waiting = new Promise(resolve => { release = resolve; });
  const pilot = new Promise(resolve => { releasePilot = resolve; });
  let active = 0, peak = 0;
  const loadItem = async item => {
    calls.push(item.key);
    peak = Math.max(peak, ++active);
    await (item.key.endsWith('/kestrel.glb') ? pilot : waiting);
    active--;
    return {};
  };
  const options = { isSurvival: true, arenaId, loadItem };
  const title = bank.prefetchSector(arenaId, { ...options, owner: 'title', concurrency: 2 });
  await Promise.resolve();
  assert.equal(active, 2);
  const arrival = bank.loadSector(arenaId, { ...options, playerShipId, concurrency: 4 });
  assert.equal(title.cancel(), true, 'the title keeps its own lease across a change of ship');
  assert.deepEqual(bank.leaseTable(), { arrival: arenaId });
  await Promise.resolve();
  assert.equal(active, 4, 'launch borrows the additional lanes while the title requests are pending');
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(planTable.gate(bank.planOf(arenaId)).pending, 1, 'the last outstanding item is the selected ship');
  releasePilot();
  await arrival.ready;
  assert.equal(peak, 4);
  assert.deepEqual(calls.sort(), required.map(item => item.key).sort());
  assert.equal(bank.isSectorLoaded(arenaId), true);
});

test('retry during the final cancelled decode gets new capacity and ignores the retired result', async () => {
  const { bank, planTable } = setup();
  const arenaId = FOUNDRY_ARENA_ID;
  const options = { isSurvival: true, arenaId };
  const stops = [];
  const old = bank.loadSector(arenaId, { ...options, loadItem: item =>
    new Promise(resolve => stops.push({ resolve, key: item.key })) });
  await new Promise(resolve => setImmediate(resolve));
  old.cancel();
  stops[0].resolve({});
  await new Promise(resolve => setImmediate(resolve));
  const retry = [];
  const fresh = bank.loadSector(arenaId, { ...options, concurrency: 4, loadItem: item =>
    new Promise(resolve => retry.push({ resolve, key: item.key })) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(retry.length, 4);
  stops[1].resolve(null);
  await old.ready;
  assert.equal(planTable.gate(bank.planOf(arenaId)).failed, 0, 'cancelled work cannot mark the retry failed');
  for (let i = 0; i < retry.length; i++) {
    retry[i].resolve({});
    await new Promise(resolve => setImmediate(resolve));
  }
  await fresh.ready;
  assert.equal(bank.isSectorLoaded(arenaId), true);
});

test('a menu forecast that already finished cannot omit the chosen hull on retry', async () => {
  const { bank } = setup();
  const arenaId = FOUNDRY_ARENA_ID;
  const calls = [];
  const options = { isSurvival: true, arenaId, loadItem: async item => { calls.push(item.key); return {}; } };
  await bank.prefetchSector(arenaId, { ...options, owner: 'title' }).ready;
  bank.releaseAll();
  calls.length = 0;
  const load = bank.loadSector(arenaId, { ...options, playerShipId: 'ship_kestrel' });
  await load.ready;
  assert.deepEqual(calls, ['wholeships/kestrel.glb']);
  bank.releaseAll();
  const retry = bank.loadSector(arenaId, { ...options, playerShipId: 'ship_hornet' });
  assert.equal(load.cancel(), false, 'a retired handle cannot release the next arrival');
  await retry.ready;
  assert.equal(bank.isSectorLoaded(arenaId), true);
  assert.equal(bank.planOf(arenaId).keys.includes('wholeships/kestrel.glb'), false);
});

test('progress only moves forward as keys decode, a failed key settles without success, and a retry can complete it', () => {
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
  assert.equal(planTable.gate(plan).open, true, 'a terminal failed key opens the required gate, never a hang');
  assert.equal(planTable.gate(plan).settled, true);
  assert.equal(planTable.gate(plan).failed, 1);
  assert.equal(planTable.gate(plan).complete, false, 'only the completed required set reports success');
  assert.equal(last, 1);
  planTable.notePlanKey('b.glb', RESOURCE_STATE.REQUESTED);
  assert.equal(planTable.gate(plan).open, false, 'a retry closes the required gate again');
  planTable.notePlanKey('b.glb', RESOURCE_STATE.DECODED);
  assert.deepEqual(planTable.gate(plan), { open: true, complete: true, settled: true, pending: 0, failed: 0 });
});

test('the survival opening awaits the run plan before the arena cook', () => {
  const castAt = readinessSource.indexOf("startPhase('cast-decode')");
  const cookAt = readinessSource.indexOf('render.prepareLiveSectorBeforeFlight({ isActive })', castAt);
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
