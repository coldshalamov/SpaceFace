import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAdventureObservation,
  createSwarmObservation,
  evaluateAdventureBotResult,
  evaluateSwarmBotResult,
  runShowRouteGate,
} from '../scripts/gate-show-route.mjs';

function passingSwarmFixture() {
  const metrics = { endReason: 'cleared-round-5', roundsCleared: [1, 2, 3, 4, 5], stuckAndDeadEnds: [] };
  const obs = createSwarmObservation();
  for (let wave = 1; wave <= 5; wave += 1) {
    obs.waveStarts[wave] = (wave - 1) * 45;
    obs.waveClears[wave] = { at: (wave - 1) * 45 + 38, admitted: 12, requested: 12, starved: false };
    obs.hostileSpawnsByWave[wave] = 12;
  }
  obs.boss = { id: 99, name: 'Iron Maw', spawnedAt: 172, engagedAt: 176, engageKind: 'combat:fire', killedAt: 211 };
  return { metrics, obs };
}

function emptySpawnSwarmFixture() {
  const fixture = passingSwarmFixture();
  fixture.obs.hostileSpawnsByWave = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  fixture.obs.boss = null;
  return fixture;
}

function passingAdventureFixture() {
  const metrics = { endReason: 'first-hour-payout' };
  const obs = createAdventureObservation();
  obs.milestones.initialUndock = 0;
  obs.milestones.beacon = 42;
  obs.milestones.heliosDock = 120;
  obs.milestones.jobAccepted = 180;
  obs.milestones.jobUndock = 210;
  obs.milestones.ambushCleared = 330;
  obs.milestones.payout = 460;
  return { metrics, obs };
}

function brokenDockAdventureFixture() {
  const metrics = { endReason: 'objective-timeout-heliosDock' };
  const obs = createAdventureObservation();
  obs.milestones.initialUndock = 0;
  obs.milestones.beacon = 35;
  obs.dockEvents = [];
  return { metrics, obs };
}

function tmpGateDir(label) {
  return mkdtempSync(join(tmpdir(), `spaceface-show-gate-${label}-`));
}

function pass(detail) {
  return { ok: true, detail };
}

function swarmResult(fixture) {
  const judged = evaluateSwarmBotResult(fixture.metrics, fixture.obs);
  return { ok: judged.ok, detail: judged.detail, log: JSON.stringify(fixture, null, 2) };
}

function adventureResult(fixture) {
  const judged = evaluateAdventureBotResult(fixture.metrics, fixture.obs);
  return { ok: judged.ok, detail: judged.detail, log: JSON.stringify(fixture, null, 2) };
}

function fixtureAdapters(overrides = {}) {
  return {
    sim: async () => pass('sim pass'),
    srcChecks: async () => pass('source checks pass'),
    swarm: async () => swarmResult(passingSwarmFixture()),
    adventure: async () => adventureResult(passingAdventureFixture()),
    realBoot: async () => pass('boot pass'),
    uiBench: async () => pass('ui pass'),
    ...overrides,
  };
}

async function runFixtureGate(label, adapters) {
  const out = tmpGateDir(label);
  const result = await runShowRouteGate({ noBoot: true, out, silent: true }, adapters);
  return { result, summary: readFileSync(result.summaryPath, 'utf8') };
}

test('the gate runs all non-boot steps in order against passing fixtures', async () => {
  const { result, summary } = await runFixtureGate('pass', fixtureAdapters());
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.steps.map((row) => row.id), [
    'sim-47a', 'src-checks', 'swarm-bot', 'adventure-bot', 'ui-bench',
  ]);
  assert.ok(result.steps.every((row) => row.ok));
  assert.match(summary, /GATE PASS/);
});

test('the gate catches the empty-spawn-table Swarm fixture at step 3 and stops', async () => {
  const adapters = fixtureAdapters({
    swarm: async () => swarmResult(emptySpawnSwarmFixture()),
  });
  const { result, summary } = await runFixtureGate('swarm-empty', adapters);
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.steps.map((row) => row.id), ['sim-47a', 'src-checks', 'swarm-bot']);
  const swarm = result.steps.at(-1);
  assert.equal(swarm.ok, false);
  assert.match(swarm.detail, /zero hostile hull spawns/);
  assert.match(summary, /FAIL 3 swarm-bot/);
  assert.doesNotMatch(summary, /PASS 4 adventure-bot/);
  assert.doesNotMatch(summary, /skipped/i);
});

test('the gate catches the dock-range-zero Adventure fixture at step 4 and stops', async () => {
  const adapters = fixtureAdapters({
    adventure: async () => adventureResult(brokenDockAdventureFixture()),
  });
  const { result, summary } = await runFixtureGate('dock-zero', adapters);
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.steps.map((row) => row.id), [
    'sim-47a', 'src-checks', 'swarm-bot', 'adventure-bot',
  ]);
  const adventure = result.steps.at(-1);
  assert.equal(adventure.ok, false);
  assert.match(adventure.detail, /Helios dock did not occur/);
  assert.match(summary, /FAIL 4 adventure-bot/);
  assert.doesNotMatch(summary, /PASS 6 ui-bench/);
  assert.doesNotMatch(summary, /skipped/i);
});
