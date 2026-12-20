import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GATE_SHOTS,
  createSwarmObservation,
  adventureCompletion,
  evaluateAdventureBotResult,
  evaluateLeanBootReport,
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
  return {
    endReason: 'first-hour-payout',
    adventureMilestones: {
      initialUndock: 0, beacon: 42, heliosDock: 120, jobAccepted: 180,
      jobUndock: 210, ambushCleared: 330, payout: 460,
    },
  };
}

export function brokenDockAdventureFixture() {
  return { endReason: 'objective-timeout-heliosDock', adventureMilestones: { initialUndock: 0, beacon: 35 } };
}

test('package exposes the one-command show gate and the shot list names the required screens', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['gate:show'], 'node scripts/fleet/game-lock.mjs run -- node scripts/gate-show-route.mjs');
  assert.deepEqual([...GATE_SHOTS], REQUIRED_SHOTS);
});

test('arguments default to the full gate and honor the no-boot measurement mode', () => {
  assert.equal(parseGateArgs([]).noBoot, false);
  assert.equal(parseGateArgs(['--no-boot']).noBoot, true);
  assert.equal(parseGateArgs(['--web-root=build/show-x']).webRoot, 'build/show-x');
  assert.throws(() => parseGateArgs(['--bogus']), /unknown gate option/);
});

// GATE-15: the lean step judges through the shared playerJourney contract, not a
// private subset list. A report missing a control or recovery row now refuses here
// exactly as it refuses the fleet gate.
test('a lean build must pass the shared player journey contract', async () => {
  const { PLAYER_JOURNEY_ROWS } = await import('../scripts/lib/playerJourney.mjs');
  const webRoot = join(process.cwd(), 'build', 'show-x');
  const results = PLAYER_JOURNEY_ROWS.map(name => ({ name, pass: true }));
  const report = {
    ok: true, scope: 'player-route', webRoot, sourceRoot: false,
    chromiumHardware: true, chromiumSoftware: false, results,
  };
  assert.equal(evaluateLeanBootReport(report, webRoot).ok, true);
  assert.match(evaluateLeanBootReport(report, webRoot).detail, /shared player journey passed/);
  assert.equal(evaluateLeanBootReport(report, 'build/show-y').ok, false);
  assert.equal(evaluateLeanBootReport({ ...report, sourceRoot: true }, webRoot).ok, false);
  assert.equal(evaluateLeanBootReport({ ...report, chromiumHardware: false }, webRoot).ok, false);
  assert.match(evaluateLeanBootReport({ ...report, results: results.filter(row => row.name !== 'SWARM_AGAIN_THRUST') }, webRoot).detail,
    /Missing or duplicate player check SWARM_AGAIN_THRUST/);
  assert.match(evaluateLeanBootReport({ ...report, results: results.filter(row => row.name !== 'SWARM_AGAIN_CONTROL') }, webRoot).detail,
    /Missing or duplicate player check SWARM_AGAIN_CONTROL/);
  assert.match(evaluateLeanBootReport({
    ...report,
    results: results.map(row => row.name === 'SWARM_FOCUS' ? { ...row, pass: false } : row),
  }, webRoot).detail, /Invalid player-bundle report or wrong retail root/);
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
  listeners.get('capitalBoss:started')({ fightId: 'swarm:w3', bossId: 77 });
  state.simTime = 178;
  listeners.get('capitalBoss:telegraph')({ fightId: 'swarm:w3', beatId: 'port_battery' });
  cleanup();
  assert.equal(obs.boss.id, 77);
  assert.equal(obs.boss.engagedAt, 178);
  assert.equal(obs.boss.engageKind, 'capitalBoss:telegraph');
});

test('Adventure fixture evaluation passes an ordered first-hour route', () => {
  const judged = evaluateAdventureBotResult(passingAdventureFixture());
  assert.equal(judged.ok, true, judged.failures.join('\n'));
});

test('Adventure fixture evaluation catches a dock that never becomes available', () => {
  const judged = evaluateAdventureBotResult(brokenDockAdventureFixture());
  assert.equal(judged.ok, false);
  assert.match(judged.failures[0], /Helios dock did not occur/);
});

test('Adventure fixture evaluation enforces the 180 second objective spacing', () => {
  const metrics = passingAdventureFixture();
  const milestones = metrics.adventureMilestones;
  milestones.ambushCleared = milestones.jobUndock + 181;
  milestones.payout = milestones.ambushCleared + 20;
  const judged = evaluateAdventureBotResult(metrics);
  assert.equal(judged.ok, false);
  assert.ok(judged.failures.some((line) => /first-haul ambush cleared advanced 181s/.test(line)));
});

test('Adventure gate requires its route payout even when another completion was reported', () => {
  const metrics = passingAdventureFixture();
  delete metrics.adventureMilestones.payout;
  const judged = evaluateAdventureBotResult(metrics);
  assert.equal(judged.ok, false);
  assert.match(judged.detail, /payout did not occur/);
  assert.equal(adventureCompletion({ state: { simTime: 511 }, adventureMilestones: metrics.adventureMilestones }),
    'objective-timeout-payout');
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
