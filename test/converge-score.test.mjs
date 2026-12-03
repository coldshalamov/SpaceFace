// CX-080 — the bot aggregation and the perf-band reading, on fixtures. These are the two places a
// scoreboard can quietly lie: a wrong denominator, or a "measured" band that was never measured.

import test from 'node:test';
import assert from 'node:assert/strict';

import { aggregateSessions, outcomeOf, powerKindsFromLog } from '../scripts/converge/collect/bots.mjs';
import { formatNativeCadence, summarizeNativeCadence, summarizePerfHistory } from '../scripts/converge/collect/perf.mjs';
import { summarizeGateReceipt } from '../scripts/converge/collect/gate.mjs';
import { compareScores } from '../scripts/converge/rule.mjs';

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

test('the Line measures pool releases, grades and latched time without inventing a zero', () => {
  const a = session({
    throwHitWithin2s: {
      releases: 4, qualifiedReleases: 3, hits: 2, percent: 66.667, unresolved: 0,
      causes: { blocked: 1, noTarget: 0, outsideWindow: 0, targetMoved: 0 },
      misses: [{ t: 9, cause: 'blocked' }],
    },
    firstThrowS: 12.5,
    releaseGradeMix: {
      deliberate: { counts: { razor: 1, clean: 1, good: 0, messy: 1, total: 3 } },
      all: { counts: { razor: 2, clean: 1, good: 0, messy: 2, total: 5 } },
    },
    hummingbird: { latchedSeconds: 10, orbitSeconds: 4, share: 0.4 },
  });
  const b = session({
    throwHitWithin2s: {
      releases: 2, qualifiedReleases: 2, hits: 0, percent: 0, unresolved: 1,
      causes: { blocked: 0, noTarget: 0, outsideWindow: 1, targetMoved: 0 },
      misses: [{ t: 20, cause: 'outsideWindow' }],
    },
    firstThrowS: null,
    releaseGradeMix: {
      deliberate: { counts: { razor: 0, clean: 0, good: 0, messy: 1, total: 1 } },
      all: { counts: { razor: 0, clean: 0, good: 1, messy: 1, total: 2 } },
    },
    hummingbird: { latchedSeconds: 6, orbitSeconds: 3, share: 0.5 },
  });
  const agg = aggregateSessions([a, b]);
  assert.equal(agg.throwReleases, 5, 'the denominator is the qualified releases, not every throw');
  assert.equal(agg.throwHits, 2);
  assert.equal(agg.throwHitWithin2s, 40);
  assert.equal(agg.throwUnresolved, 1);
  assert.deepEqual(agg.throwMissCauses, { blocked: 1, noTarget: 0, outsideWindow: 1, targetMoved: 0 });
  assert.equal(agg.firstThrowMedianS, 12.5, 'a session with no hit does not contribute a fake time');
  assert.deepEqual(agg.releaseGradeMix.deliberate, { razor: 1, clean: 1, good: 0, messy: 2, total: 4 });
  assert.equal(agg.releaseGradeMix.cleanOrBetterShare, 0.5);
  assert.equal(agg.hummingbirdShare, 0.438);
  assert.equal(agg.hummingbirdLatchedSeconds, 16);
});

test('no qualified release is no share, never a fabricated zero', () => {
  const agg = aggregateSessions([session({
    throwHitWithin2s: {
      releases: 2, qualifiedReleases: 0, hits: 0, percent: null,
      causes: { blocked: 0, noTarget: 0, outsideWindow: 0, targetMoved: 0 },
      misses: [],
    },
    firstThrowS: null,
    releaseGradeMix: { deliberate: { counts: { total: 0 } }, all: { counts: { total: 0 } } },
    hummingbird: { latchedSeconds: 0, orbitSeconds: 0, share: null },
  })]);
  assert.equal(agg.throwHitWithin2s, null);
  assert.equal(agg.firstThrowMedianS, null);
  assert.equal(agg.releaseGradeMix.cleanOrBetterShare, null);
  assert.equal(agg.hummingbirdShare, null);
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

const nativeCadenceArtifact = '.devshots/play-route/source 720/report.json';
function nativeCadenceReport() {
  const settings = {
    resolution: 720, frameCap: 60, qualityMode: 'manual', qualityPreset: 'medium',
    worldRaster: { width: 1280, height: 720, path: 'bloom' },
  };
  const window = (startedAtMs, submits, intervalMs, pictureAgeAtSubmitMs, p95, p99, overBudget) => ({
    status: 'captured', timeOriginMs: Date.UTC(2026, 11, 2), startedAtMs, measuredMs: 20000,
    startSettings: settings, endSettings: settings, fixed720Balanced: true,
    submits, intervalMs, pictureAgeAtSubmitMs,
    authoritativeWorker: {
      completeStepSamples: 1200, completeStepMsP95: p95, completeStepMsP99: p99,
      completeStepBudgetMs: 8, completeStepOverBudget: overBudget, timingWindowTruncated: 0,
    },
  });
  return {
    ok: true, scope: 'player-route', sourceRoot: true,
    runtime: 'chromium', chromiumHardware: true, chromiumSoftware: false,
    results: [
      { name: 'CHROMIUM_HARDWARE', pass: true, detail: 'ANGLE (Intel D3D11)' },
      { name: 'SWARM_THRUST', pass: true, detail: 'moved 128.24, speed 0.3 → 184.9' },
      { name: 'ADVENTURE_THRUST', pass: true, detail: 'moved 140.07, speed 0.0 → 194.4' },
    ],
    flightCadenceEvidence: {
      SWARM: window(1000, 402, { p50: 44, p95: 73, p99: 92 }, { p50: 41, p95: 58, p99: 78 }, 9.39, 11.42, 195),
      ADVENTURE: window(25000, 312, { p50: 64, p95: 80, p99: 86 }, { p50: 50, p95: 69, p99: 92 }, 23.36, 28.49, 1043),
    },
  };
}

test('native source cadence renders both doors with separate post-window movement evidence', () => {
  const report = nativeCadenceReport();
  const cadence = summarizeNativeCadence(report, nativeCadenceArtifact);
  assert.equal(cadence.available, true);
  assert.equal(cadence.artifact, nativeCadenceArtifact);
  assert.equal(cadence.doors.SWARM.startedAt, '2026-12-02T00:00:01.000Z');
  assert.equal(cadence.doors.ADVENTURE.startedAt, '2026-12-02T00:00:25.000Z');
  assert.equal(cadence.doors.ADVENTURE.startSettings.frameCap, 60);
  const summary = formatNativeCadence(cadence, '.devshots/converge/run').join('\n');
  assert.match(summary, /20-second native source smoke · accepted world submissions · display scanout unmeasured/);
  assert.match(summary, /Thrust after window/);
  assert.match(summary, /\| Swarm \| 20 s \/ 402.*44.00 \/ 73.00 \/ 92.00.*41.00 \/ 58.00 \/ 78.00.*9.39 \/ 11.42 · 195\/1200 over 8 ms.*Pass · moved 128.24/);
  assert.match(summary, /\| Adventure \| 20 s \/ 312.*64.00 \/ 80.00 \/ 86.00.*50.00 \/ 69.00 \/ 92.00.*23.36 \/ 28.49 · 1043\/1200 over 8 ms.*Pass · moved 140.07/);
  assert.ok(summary.includes('[Source report](<../../play-route/source%20720/report.json>)'));
  const daily = formatNativeCadence(cadence, '.devshots/converge').join('\n');
  assert.ok(daily.includes('[Source report](<../play-route/source%20720/report.json>)'));
  assert.equal(summarizePerfHistory([report]).available, false);
  assert.equal(summarizePerfHistory([hardwareSample()], { readCapture: () => report }).available, false);
});

test('native cadence marks unavailable evidence at the report, door, and worker levels', () => {
  assert.equal(summarizeNativeCadence(null, nativeCadenceArtifact).available, false);
  const report = nativeCadenceReport();
  assert.equal(summarizeNativeCadence({ ...report, sourceRoot: false }, nativeCadenceArtifact).available, false);
  assert.equal(summarizeNativeCadence({ ...report, results: report.results.slice(1) }, nativeCadenceArtifact).available, false);
  report.flightCadenceEvidence.SWARM = { status: 'unavailable', reason: 'Witness did not arm' };
  delete report.flightCadenceEvidence.ADVENTURE.authoritativeWorker;
  const cadence = summarizeNativeCadence(report, nativeCadenceArtifact);
  assert.equal(cadence.doors.SWARM.available, false);
  assert.equal(cadence.doors.ADVENTURE.available, true);
  assert.equal(cadence.doors.ADVENTURE.completeStep, null);
  const markdown = formatNativeCadence(cadence, '.devshots/converge').join('\n');
  assert.match(markdown, /Swarm.*Unavailable · Witness did not arm.*Pass · moved 128.24/);
  assert.match(markdown, /Adventure.*\| Unavailable \| Pass · moved 140.07/);

  const incomplete = nativeCadenceReport();
  incomplete.flightCadenceEvidence.SWARM.measuredMs = 15000;
  incomplete.flightCadenceEvidence.ADVENTURE.authoritativeWorker.timingWindowTruncated = 1;
  const partial = summarizeNativeCadence(incomplete, nativeCadenceArtifact);
  assert.equal(partial.doors.SWARM.available, false);
  assert.equal(partial.doors.ADVENTURE.completeStep, null);
  assert.match(formatNativeCadence(partial, '.devshots/converge').join('\n'), /timing window truncated/);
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
    hardwareSample({ p95: 73, p99: 92, sourceSmoke: true }),
  ];
  const report = nativeCadenceReport();
  const perf = summarizePerfHistory(entries, {
    route: 'swarm-r6', readCapture: entry => entry.sourceSmoke ? report : readFixtureCapture(entry),
  });
  assert.equal(perf.available, true);
  assert.equal(perf.values.frameP95Ms, 63);
  assert.equal(perf.values.frameP99Ms, 84);
  assert.equal(perf.values.loadSeconds, 22);
  assert.equal(perf.noise.frameP95Ms, 6);
  assert.equal(perf.noise.frameP99Ms, 10);
  assert.equal(perf.noise.loadSeconds, 4);
  assert.equal(perf.source.renderer, 'ANGLE (Intel D3D11)');
  assert.match(perf.noise.basis, /last 3/);

  const frameP95Ms = { status: 'measured', value: perf.values.frameP95Ms, noiseBand: perf.noise.frameP95Ms };
  const score = { perf, metrics: { frameP95Ms } };
  const baseline = { perf, metrics: { frameP95Ms: { ...frameP95Ms, value: 55 } } };
  const verdict = compareScores(score, baseline);
  assert.equal(verdict.blocked, true);
  const diagnostics = { nativeCadence: summarizeNativeCadence(report, nativeCadenceArtifact) };
  assert.deepEqual(compareScores({ ...score, diagnostics }, baseline), verdict);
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
