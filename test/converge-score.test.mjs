// CX-080 — the bot aggregation and the perf-band reading, on fixtures. These are the two places a
// scoreboard can quietly lie: a wrong denominator, or a "measured" band that was never measured.

import test from 'node:test';
import assert from 'node:assert/strict';

import { aggregateSessions, outcomeOf, powerKindsFromLog } from '../scripts/converge/collect/bots.mjs';
import { summarizePerfHistory } from '../scripts/converge/collect/perf.mjs';
import { summarizeGateReceipt } from '../scripts/converge/collect/gate.mjs';

function session(overrides = {}) {
  return outcomeOf({
    ok: true,
    mode: 'swarm',
    persona: 'gunner',
    seed: 73311,
    endReason: 'cleared-round-2',
    simSeconds: 100,
    wallMs: 120000,
    tenSecondTest: { windows: 10, passing: 7, percent: 70 },
    kills: { total: 12, room: 6, bullets: 4, other: 2, roomShareVsBullets: 0.6 },
    verbUse: { lineLatches: 3, throws: 1, swings: 0, powerCasts: 4, gunShots: 20, evasiveInputs: 5 },
    dangerReads: { telegraphs: 4, answered: 2, medianMs: 300, readings: [{ ms: 200 }, { ms: 400 }] },
    stuckAndDeadEnds: [{ kind: 'enemy-unreachable' }],
    intentLog: [
      { t: 1, text: 'casting SHOVE at ship 42' },
      { t: 2, text: 'casting PULL on ship 43' },
      { t: 3, text: 'latching asteroid 7 to throw at ship 42' },
    ],
    roundsCleared: [1, 2],
    final: { wave: 2, phase: 'active', playerAlive: true, entities: 20 },
    ...overrides,
  });
}

test('the ten-second test pools windows, it does not average percentages', () => {
  const a = session({ tenSecondTest: { windows: 10, passing: 10, percent: 100 } });
  const b = session({ tenSecondTest: { windows: 90, passing: 45, percent: 50 } });
  const agg = aggregateSessions([a, b]);
  assert.equal(agg.tenSecondWindows, 100);
  assert.equal(agg.tenSecondTestPercent, 55, '(10 + 45) / 100, not (100 + 50) / 2');
});

test('room-kill share adds room and bullet kills across the panel', () => {
  const a = session({ kills: { total: 10, room: 6, bullets: 4, other: 0 } });
  const b = session({ kills: { total: 10, room: 1, bullets: 9, other: 0 } });
  const agg = aggregateSessions([a, b]);
  assert.equal(agg.roomKills, 7);
  assert.equal(agg.bulletKills, 13);
  assert.equal(agg.roomKillShare, 0.35);
});

test('no kills means no share, never a fabricated zero', () => {
  const agg = aggregateSessions([session({ kills: { total: 0, room: 0, bullets: 0, other: 0 } })]);
  assert.equal(agg.roomKillShare, null);
});

test('the five powers, the Line and guns are counted from the pilot\'s own intent lines', () => {
  const log = [
    { text: 'casting SHOVE at ship 42' },
    { text: 'casting PULL on ship 43' },
    { text: 'casting PIN beside ship 44' },
    { text: 'throwing BOMB toward ship 45' },
    { text: 'raising RIG toward rock 9' },
    { text: 'latching asteroid 7 to throw at ship 42' },
  ];
  const kinds = powerKindsFromLog(log);
  assert.deepEqual(kinds, { pull: 1, shove: 1, pin: 1, bomb: 1, plow: 1 });
  const agg = aggregateSessions([session({ intentLog: log, verbUse: { lineLatches: 1, throws: 0, swings: 0, powerCasts: 5, gunShots: 3, evasiveInputs: 0 } })]);
  assert.equal(agg.verbCoverage, 7);
  assert.deepEqual(agg.verbKinds.sort(), ['bomb', 'guns', 'line', 'pin', 'plow', 'pull', 'shove']);
});

test('an incomplete panel reports the sessions that finished and counts the rest as lost', () => {
  const good = session();
  const bad = outcomeOf({ ok: false, mode: 'swarm', persona: 'rigger', seed: 73311, error: 'Flight action capacity exceeded' });
  const agg = aggregateSessions([good, bad]);
  assert.equal(agg.sessions, 2);
  assert.equal(agg.completed, 1);
  assert.equal(agg.deadEnds, 1);
  assert.equal(agg.dangerReadMedianMs, 300);
});

test('a failed child row keeps its error text for the receipt', () => {
  const row = outcomeOf({ ok: false, error: 'Flight action capacity exceeded at fire' });
  assert.equal(row.ok, false);
  assert.match(row.error, /capacity exceeded/);
  assert.equal(row.ten.windows, 0);
});

const hardwareSample = ({ p95 = 63, p99 = 84, ...overrides } = {}) => ({
  at: '2026-11-30T12:00:00Z', commit: 'ccc', dirty: 0, route: 'swarm-r6', seconds: 30, ok: true,
  asis: { p95, p99 }, loadS: 22, ...overrides,
});

const readFixtureCapture = entry => entry.missing ? null : ({
  ok: true,
  modes: { asis: { all: entry.asis } },
  config: {
    frameCap: entry.frameCap ?? 60,
    video: { qualityPreset: 'low' },
    gpu: { renderer: entry.software ? 'SwiftShader' : 'ANGLE (Intel D3D11)', software: entry.software ?? false },
  },
});

test('the perf band uses three same-revision hardware repeats with matching settings', () => {
  const entries = [
    hardwareSample({ p95: 88, p99: 110, frameCap: 30 }),
    hardwareSample({ p95: 60, p99: 80, loadS: 20 }),
    hardwareSample({ p95: 66, p99: 90, loadS: 24 }),
    hardwareSample({ p95: 70, p99: 99, commit: 'bbb' }),
    hardwareSample(),
    hardwareSample({ p95: 25, p99: 40, software: true }),
    hardwareSample({ p95: 31, p99: 42, profiled: true }),
  ];
  const perf = summarizePerfHistory(entries, { route: 'swarm-r6', readCapture: readFixtureCapture });
  assert.equal(perf.available, true);
  assert.equal(perf.values.frameP95Ms, 63);
  assert.equal(perf.values.frameP99Ms, 84);
  assert.equal(perf.values.loadSeconds, 22);
  assert.equal(perf.noise.frameP95Ms, 6);
  assert.equal(perf.noise.frameP99Ms, 10);
  assert.equal(perf.noise.loadSeconds, 4);
  assert.equal(perf.source.renderer, 'ANGLE (Intel D3D11)');
  assert.match(perf.noise.basis, /last 3/);
});

test('a dirty hardware capture can be observed but cannot prove repeat variance', () => {
  const entries = [hardwareSample(), hardwareSample(), hardwareSample({ dirty: 4 })];
  const perf = summarizePerfHistory(entries, { route: 'swarm-r6', readCapture: readFixtureCapture });
  assert.equal(perf.available, true);
  assert.equal(perf.noise.frameP95Ms, null);
  assert.equal(perf.noise.runs, 1);
  assert.match(perf.noise.basis, /unmeasured/);
});

test('software, missing provenance and another route cannot stand in for hardware', () => {
  const entries = [
    hardwareSample({ route: 'swarm-r3' }), hardwareSample({ software: true }), hardwareSample({ missing: true }),
  ];
  const perf = summarizePerfHistory(entries, { route: 'swarm-r6', readCapture: readFixtureCapture });
  assert.equal(perf.available, false);
  assert.match(perf.reason, /no uninstrumented hardware capture.*swarm-r6/);
});

test('no recorded run is unavailable, not a pass', () => {
  const perf = summarizePerfHistory([], { route: 'swarm-r6' });
  assert.equal(perf.available, false);
  assert.match(perf.reason, /no recorded/);
});

const gateReceipt = (mode, ids) => ({
  schema: 'spaceface.showRouteGate.v1', ok: true, mode,
  steps: ids.map(id => ({ id, ok: true, durationMs: 15 })),
});
const noBootSteps = ['sim-47a', 'src-checks', 'swarm-bot', 'adventure-bot', 'ui-bench'];

test('a successful no-boot gate records all five requested steps without qualifying real boot', () => {
  const gate = summarizeGateReceipt(gateReceipt('no-boot', noBootSteps), { childOk: true });
  assert.equal(gate.pass, true);
  assert.equal(gate.complete, false);
  assert.equal(gate.passed, 5);
  assert.equal(gate.total, 5);
});

test('a green process cannot substitute for the requested gate receipt or a missing step', () => {
  assert.equal(summarizeGateReceipt(null, { childOk: true }).pass, false);
  const missing = summarizeGateReceipt(gateReceipt('full', noBootSteps), { withBoot: true, childOk: true });
  assert.equal(missing.pass, false);
  assert.equal(missing.total, 6);
  assert.match(missing.failure, /omitted/);
  const fullSteps = [...noBootSteps.slice(0, -1), 'real-boot', 'ui-bench'];
  const full = summarizeGateReceipt(gateReceipt('full', fullSteps), { withBoot: true, childOk: true });
  assert.equal(full.pass, true);
  assert.equal(full.complete, true);
});

// ---- the fixed panel ---------------------------------------------------------------------------
// The plan's panel must not quietly shrink: six personas, two seeds, ten Swarm rounds, and an
// Adventure route per seed. The profiles are the contract the merge rule compares across runs.

import { PROFILES, adventureSessions, panelSessions, swarmSessions } from '../scripts/converge/profiles.mjs';
import { PERSONAS } from '../src/testing/bots/personas.js';

test('the full panel is the plan\'s panel: six personas, two seeds, Swarm 1-10', () => {
  const full = PROFILES.full;
  assert.deepEqual([...full.personas].sort(), Object.keys(PERSONAS).sort());
  assert.equal(full.seeds.length, 2);
  assert.deepEqual(full.swarmRounds, [1, 10]);
  const swarm = swarmSessions(full);
  assert.equal(swarm.length, 12, '6 personas x 2 seeds');
  assert.equal(new Set(swarm.map((s) => `${s.persona}:${s.seed}`)).size, 12, 'no duplicate swarm session');
  const adventure = adventureSessions(full);
  assert.equal(adventure.length, 2, 'the first hour once per seed');
  assert.ok(adventure.every((s) => s.route === 'first-hour'));
});

test('every profile names real personas and a fixed session list', () => {
  for (const profile of Object.values(PROFILES)) {
    for (const persona of profile.personas) assert.ok(PERSONAS[persona], `${profile.id}: unknown persona ${persona}`);
    const sessions = panelSessions(profile);
    const keys = sessions.map((s) => `${s.mode}:${s.persona}:${s.seed}:${(s.rounds || []).join('-')}`);
    assert.equal(new Set(keys).size, keys.length, `${profile.id}: session list has duplicates`);
    assert.ok(profile.note.length > 20, `${profile.id}: says what it covers`);
  }
});

test('the hourly quick panel is small and does not run the Adventure route', () => {
  const quick = PROFILES.quick;
  assert.ok(panelSessions(quick).length <= 3, 'a smoke panel of a few sessions');
  assert.equal(adventureSessions(quick).length, 0, 'the route runs in the daily and full panels');
});
