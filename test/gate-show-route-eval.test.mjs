import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createSwarmObservation,
  createAdventureObservation,
  evaluateAdventureBotResult,
  evaluateSimReplayOutput,
  evaluateSwarmBotResult,
  evaluateUiBenchReport,
  parseGateArgs,
} from '../scripts/gate-show-route.mjs';

const REQUIRED_SHOTS = [
  'title', 'mainMenu', 'new-game', 'flight', 'crucibleHud', 'pause',
  'settings', 'game-over', 'pilot-tree-swarm', 'station-dock', 'station-hub', 'mobile-flight',
];

export function passingSwarmFixture() {
  const metrics = {
    endReason: 'cleared-round-5',
    roundsCleared: [1, 2, 3, 4, 5],
    stuckAndDeadEnds: [],
    simSeconds: 220,
    wallMs: 100000,
    speedup: 2.2,
  };
  const obs = createSwarmObservation();
  for (let wave = 1; wave <= 5; wave += 1) {
    obs.waveStarts[wave] = (wave - 1) * 45;
    obs.waveClears[wave] = { at: (wave - 1) * 45 + 38, admitted: 12, requested: 12, starved: false };
    obs.hostileSpawnsByWave[wave] = 12;
  }
  obs.boss = { id: 99, name: 'Iron Maw', spawnedAt: 172, engagedAt: 176, engageKind: 'combat:fire', killedAt: 211 };
  return { metrics, obs };
}

export function emptySpawnSwarmFixture() {
  const fixture = passingSwarmFixture();
  fixture.obs.hostileSpawnsByWave = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  fixture.obs.boss = null;
  return fixture;
}

export function passingAdventureFixture() {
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

export function brokenDockAdventureFixture() {
  const metrics = { endReason: 'objective-timeout-heliosDock' };
  const obs = createAdventureObservation();
  obs.milestones.initialUndock = 0;
  obs.milestones.beacon = 35;
  obs.dockEvents = [];
  return { metrics, obs };
}

test('package exposes the one-command show gate and the shot list names the required screens', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['gate:show'], 'node scripts/fleet/game-lock.mjs run -- node scripts/gate-show-route.mjs');
  const shots = readFileSync(new URL('../design/program/codex/gate-shots.txt', import.meta.url), 'utf8')
    .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  assert.deepEqual(shots, REQUIRED_SHOTS);
});

test('arguments default to the full gate and honor the no-boot measurement mode', () => {
  assert.equal(parseGateArgs([]).noBoot, false);
  assert.equal(parseGateArgs(['--no-boot']).noBoot, true);
  assert.equal(parseGateArgs(['--web-root=build/show-x']).webRoot, 'build/show-x');
  assert.throws(() => parseGateArgs(['--bogus']), /unknown gate option/);
});

test('sim replay evaluation requires the exact 47-A hash', () => {
  const hash = 'a'.repeat(64);
  assert.equal(evaluateSimReplayOutput(JSON.stringify({ sha256: hash, ok: true }), hash).ok, true);
  const moved = evaluateSimReplayOutput(JSON.stringify({ sha256: 'b'.repeat(64), ok: true }), hash);
  assert.equal(moved.ok, false);
  assert.match(moved.failure, /does not match/);
});


test('real boot evaluation requires all 23 playable cells', async () => {
  const { evaluateRealBootOutput } = await import('../scripts/gate-show-route.mjs');
  assert.equal(evaluateRealBootOutput('Game is playable — 23/23 checks passed (web root: live).').ok, true);
  assert.equal(evaluateRealBootOutput('Game is playable — 22/22 checks passed.').ok, false);
  assert.equal(evaluateRealBootOutput('GAME IS BROKEN — 1/23 checks failed').ok, false);
});

test('Swarm fixture evaluation passes a clean five-round run', () => {
  const { metrics, obs } = passingSwarmFixture();
  const judged = evaluateSwarmBotResult(metrics, obs);
  assert.equal(judged.ok, true, judged.failures.join('\n'));
});

test('Swarm fixture evaluation catches an emptied spawn table even if waves report cleared', () => {
  const { metrics, obs } = emptySpawnSwarmFixture();
  const judged = evaluateSwarmBotResult(metrics, obs);
  assert.equal(judged.ok, false);
  assert.match(judged.failures[0], /zero hostile hull spawns/);
});

test('Swarm fixture evaluation catches slow rounds, a late boss, and unreachable enemies', () => {
  const { metrics, obs } = passingSwarmFixture();
  obs.waveClears[2].at = obs.waveStarts[2] + 181;
  metrics.stuckAndDeadEnds = [{ kind: 'enemy-unreachable', id: 44, seconds: 20.5 }];
  obs.boss.engagedAt = obs.boss.spawnedAt + 16;
  const judged = evaluateSwarmBotResult(metrics, obs);
  assert.equal(judged.ok, false);
  assert.ok(judged.failures.some((line) => /round 2 lasted 181s/.test(line)));
  assert.ok(judged.failures.some((line) => /unreachable for 20\.5s/.test(line)));
  assert.ok(judged.failures.some((line) => /engaged after 16s/.test(line)));
});


test('Swarm observation treats an authored capital telegraph as boss engagement', async () => {
  const { instrumentSwarmObservation } = await import('../scripts/gate-show-route.mjs');
  const obs = createSwarmObservation();
  const listeners = new Map();
  const bus = {
    on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event); },
  };
  const boss = { id: 77, type: 'ship', team: 1, alive: true, data: { typeId: 'dreadnought_boss', name: 'Iron Maw' } };
  const state = {
    simTime: 172,
    run: { wave: 5 },
    entityList: [boss],
    entities: new Map([[77, boss]]),
  };
  const cleanup = instrumentSwarmObservation(obs)({ state, bus });
  listeners.get('capitalBoss:started')({ fightId: 'swarm:w5', bossId: 77 });
  state.simTime = 178;
  listeners.get('capitalBoss:telegraph')({ fightId: 'swarm:w5', beatId: 'port_battery' });
  cleanup();
  assert.equal(obs.boss.id, 77);
  assert.equal(obs.boss.engagedAt, 178);
  assert.equal(obs.boss.engageKind, 'capitalBoss:telegraph');
});

test('Adventure fixture evaluation passes an ordered first-hour route', () => {
  const { metrics, obs } = passingAdventureFixture();
  const judged = evaluateAdventureBotResult(metrics, obs);
  assert.equal(judged.ok, true, judged.failures.join('\n'));
});

test('Adventure fixture evaluation catches a dock that never becomes available', () => {
  const { metrics, obs } = brokenDockAdventureFixture();
  const judged = evaluateAdventureBotResult(metrics, obs);
  assert.equal(judged.ok, false);
  assert.match(judged.failures[0], /Helios dock did not occur/);
});

test('Adventure fixture evaluation enforces the 180 second objective spacing', () => {
  const { metrics, obs } = passingAdventureFixture();
  obs.milestones.ambushCleared = obs.milestones.jobUndock + 181;
  obs.milestones.payout = obs.milestones.ambushCleared + 20;
  const judged = evaluateAdventureBotResult(metrics, obs);
  assert.equal(judged.ok, false);
  assert.ok(judged.failures.some((line) => /first-haul ambush cleared advanced 181s/.test(line)));
});

test('UI bench evaluation passes clean cells and catches layout/type findings', () => {
  const findingKeys = ['tangled', 'buried', 'severed', 'overlaps', 'clipped', 'offscreen', 'dead', 'controlReachability', 'bannedWords'];
  const emptyReport = () => Object.fromEntries(findingKeys.map((key) => [key, []]));
  const cleanReport = {
    schema: 'spaceface.uiBenchBatch.v1',
    errors: [],
    cells: REQUIRED_SHOTS.map((id) => ({ id, ok: true, errors: [], report: emptyReport() })),
  };
  assert.equal(evaluateUiBenchReport(cleanReport, REQUIRED_SHOTS).ok, true);
  const dirty = JSON.parse(JSON.stringify(cleanReport));
  dirty.cells[3].report.tangled = ['speed label overlaps hull readout'];
  dirty.cells[5].report.dead = ['empty panel'];
  const judged = evaluateUiBenchReport(dirty, REQUIRED_SHOTS);
  assert.equal(judged.ok, false);
  assert.ok(judged.failures.some((line) => /flight: tangled type/.test(line)));
  assert.ok(judged.failures.some((line) => /pause: empty box/.test(line)));
});
