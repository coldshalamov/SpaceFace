#!/usr/bin/env node
// CX-080 — the convergence scoreboard.
//
//   node scripts/converge/score.mjs [options]
//
// Runs the fixed bot panel (CX-007) and the gate checks, reads the recorded frame-time evidence,
// compares every number with the previous run of the same profile, and writes:
//
//   .devshots/converge/<stamp>/score.json     every number, its noise band and its source
//   .devshots/converge/<stamp>/summary.md     the same in one table
//   .devshots/converge/<stamp>/bots/...       one directory per session, with its logs
//   .devshots/converge/<stamp>/gate/*.log     each gate step's full output
//   .devshots/converge/DAILY.md               the trend, the top failing rubric items, the gaps
//   .devshots/converge/history.jsonl          one line per run, for the next day's trend
//
// Options:
//   --profile=quick|daily|full   which fixed panel to run (default daily)
//   --jobs=N                     sessions in parallel (default the profile's, capped by cores)
//   --repeat=N                   run the panel N times and measure each number's spread (default 1)
//   --skip-bots                  gate and artifacts only (a fast check while the machine is busy)
//   --no-gate                    skip the gate steps
//   --baseline=auto|<path>|none  what to compare against (default auto: newest same-profile score)
//   --allow=id:reason            record a known drop so it does not block (write it in the receipt)
//   --label=<text>               a short note for this run, copied into the daily report
//   --out=<dir>                  write somewhere other than .devshots/converge/<stamp>
//   --perf-route=swarm-r6        which recorded smooth route supplies the frame numbers
//   --max-perf-age-days=3        treat a frame/load source older than this as not current
//   --gate-budget-scale=2        give the show-route gate a longer budget on a loaded machine
//   --write-baseline             when this run is green, save it as scripts/converge/baseline.json
//                                (the durable baseline a clean CI checkout can compare against)
//   --review=<review.json>       attach a frame review made in its own directory
//
// Exit 0 when every gate step passed, every planned bot session finished, no number dropped
// beyond its band, and the frame review raised no blocker. Exit 1 otherwise.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, relative } from 'node:path';
import { collectBots } from './collect/bots.mjs';
import { collectGate } from './collect/gate.mjs';
import { collectPerf } from './collect/perf.mjs';
import { collectDiagnostics } from './collect/static.mjs';
import { METRIC_BY_ID, scoredMetrics, unavailableMetrics } from './metrics.mjs';
import { adventureSessions, panelSessions, resolveProfile, swarmSessions, verbCeiling } from './profiles.mjs';
import { compareScores, formatComparison } from './rule.mjs';
import {
  CONVERGE_DIR, ROOT, gitCommit, gitDirtyCount, readJson, readText, round, stamp, writeJson,
} from './util.mjs';

// ---- arguments ---------------------------------------------------------------------------------

function parseArgs(argv) {
  const out = {
    profile: 'daily',
    jobs: null,
    repeat: 1,
    skipBots: false,
    noGate: false,
    baseline: 'auto',
    allow: [],
    label: '',
    out: null,
    perfRoute: 'swarm-r6',
    maxPerfAgeDays: 3,
    gateBudgetScale: 1,
    writeBaseline: false,
    review: null,
  };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    if (key === 'skip-bots') out.skipBots = true;
    else if (key === 'no-gate') out.noGate = true;
    else if (key === 'allow') out.allow.push(value);
    else if (key === 'profile') out.profile = value;
    else if (key === 'jobs') out.jobs = Math.max(1, Number.parseInt(value, 10) || 1);
    else if (key === 'repeat') out.repeat = Math.max(1, Math.min(5, Number.parseInt(value, 10) || 1));
    else if (key === 'baseline') out.baseline = value;
    else if (key === 'label') out.label = value;
    else if (key === 'out') out.out = value;
    else if (key === 'perf-route') out.perfRoute = value;
    else if (key === 'max-perf-age-days') out.maxPerfAgeDays = Math.max(1, Number.parseInt(value, 10) || 3);
    else if (key === 'gate-budget-scale') out.gateBudgetScale = Math.max(1, Number.parseInt(value, 10) || 1);
    else if (key === 'write-baseline') out.writeBaseline = true;
    else if (key === 'review') out.review = value;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const startedAt = new Date();
const startedMs = Date.now();
const profile = resolveProfile(args.profile);
const cores = cpus().length || 4;
const jobs = Math.max(1, Math.min(args.jobs || profile.jobs, cores - 1));
const runDir = args.out ? args.out : join(CONVERGE_DIR, stamp(startedAt));
mkdirSync(runDir, { recursive: true });
mkdirSync(join(runDir, 'bots'), { recursive: true });
mkdirSync(join(runDir, 'gate'), { recursive: true });

const log = (line) => console.log(`[converge] ${line}`);
log(`CX-080 scoreboard — profile ${profile.id}, ${jobs} job(s), repeat ${args.repeat}`);
log(`output ${runDir.replaceAll('\\', '/').replace(`${ROOT.replaceAll('\\', '/')}/`, '')}`);

// ---- metrics -----------------------------------------------------------------------------------

function metric(id, value, extra = {}) {
  const def = METRIC_BY_ID[id];
  if (!def) throw new Error(`unknown metric ${id}`);
  const number = value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
  const band = extra.noiseBand === null || extra.noiseBand === undefined ? null : Number(extra.noiseBand);
  return {
    id,
    label: def.label,
    unit: def.unit,
    direction: def.direction,
    source: def.source,
    status: number == null ? 'no-data' : 'measured',
    value: number,
    noiseBand: Number.isFinite(band) ? band : null,
    noiseBasis: extra.noiseBasis || 'deterministic: fixed seeds, so repeated runs are identical',
    ...extra,
  };
}

function spread(values) {
  const xs = values.filter(Number.isFinite);
  if (xs.length < 2) return null;
  return round(Math.max(...xs) - Math.min(...xs), 3);
}

// ---- collect -----------------------------------------------------------------------------------

const sessions = panelSessions(profile);
const planned = args.skipBots ? 0 : sessions.length;
const repeatRows = [];
const gatePromise = args.noGate ? Promise.resolve(null) : collectGate({ outDir: runDir, budgetScale: args.gateBudgetScale, log });

if (args.skipBots) log('bots skipped (--skip-bots)');
else {
  for (let rep = 0; rep < args.repeat; rep += 1) {
    if (args.repeat > 1) log(`--- panel repeat ${rep + 1}/${args.repeat} ---`);
    const repDir = args.repeat > 1 ? join(runDir, `repeat-${rep + 1}`) : runDir;
    const bots = await collectBots({ sessions, outDir: repDir, jobs, log });
    repeatRows.push(bots.aggregate);
    if (rep === 0) writeJson(join(runDir, 'bots', 'panel.json'), bots);
  }
}

const headline = repeatRows[0] || null;
const botNoise = {};
if (repeatRows.length > 1) {
  for (const id of ['tenSecondTestPercent', 'roomKillShare', 'verbCoverage', 'deadEnds', 'sessionsCompleted']) {
    const key = id === 'sessionsCompleted' ? 'completed' : id;
    botNoise[id] = spread(repeatRows.map((r) => (r[key] == null ? null : Number(r[key]))));
  }
}

const gate = await gatePromise;
if (gate) log(`gate: ${gate.passed}/${gate.total} steps passed${gate.failure ? ` — FAILED: ${gate.failure}` : ''}`);

const perf = collectPerf({ route: args.perfRoute, maxAgeDays: args.maxPerfAgeDays });
if (perf.available) {
  log(`perf: p95 ${perf.values.frameP95Ms} ms, p99 ${perf.values.frameP99Ms} ms, load ${perf.values.loadSeconds} s (${perf.source.route} @ ${perf.source.commit})`
    + `${perf.stale ? ` — STALE: ${perf.note}, excluded from the score` : ''}`);
} else log(`perf: unavailable — ${perf.reason}`);

const diagnostics = collectDiagnostics();
// CX-007 pairs an evasive input with the OLDEST unanswered telegraph inside four seconds, not the
// nearest one before it, so this median is inflated and is not a scoreboard number until that
// pairing is fixed. It stays as a diagnostic so the fix is visible, never as a bar to chase.
diagnostics.dangerReadProxy = {
  kind: 'diagnostic',
  value: headline ? headline.dangerReadMedianMs : null,
  samples: headline ? headline.dangerSamples : null,
  caveat: 'CX-007 runner picks the oldest open telegraph within 4 s; the readable-reaction median '
    + 'is inflated and must not be scored until the pairing is fixed.',
};

// ---- assemble ----------------------------------------------------------------------------------

const metrics = {};
const botNoiseBasis = repeatRows.length > 1
  ? `spread of ${repeatRows.length} repeated panels`
  : 'deterministic: fixed seeds, so repeated runs are identical';

if (headline) {
  metrics.tenSecondTestPercent = metric('tenSecondTestPercent', headline.tenSecondTestPercent, {
    noiseBand: botNoise.tenSecondTestPercent || 0,
    noiseBasis: botNoiseBasis,
    detail: { windows: headline.tenSecondWindows, passing: Math.round((headline.tenSecondTestPercent / 100) * headline.tenSecondWindows), sessions: headline.completed },
  });
  metrics.roomKillShare = metric('roomKillShare', headline.roomKillShare, {
    noiseBand: botNoise.roomKillShare || 0,
    noiseBasis: botNoiseBasis,
    detail: { room: headline.roomKills, bullets: headline.bulletKills },
  });
  metrics.verbCoverage = metric('verbCoverage', headline.verbCoverage, {
    noiseBand: botNoise.verbCoverage || 0,
    noiseBasis: botNoiseBasis,
    detail: { kinds: headline.verbKinds, powers: headline.powers, verbs: headline.verbs, ceiling: verbCeiling(profile) },
  });
  metrics.deadEnds = metric('deadEnds', headline.deadEnds, {
    noiseBand: botNoise.deadEnds || 0,
    noiseBasis: botNoiseBasis,
  });
  metrics.sessionsCompleted = metric('sessionsCompleted', headline.completed, {
    noiseBand: 0,
    noiseBasis: 'count of this run\'s fixed panel, not a sample',
    detail: { planned: headline.sessions },
  });
}

if (gate) {
  metrics.gateStepsPassed = metric('gateStepsPassed', gate.passed, {
    noiseBand: 0,
    noiseBasis: 'count of gate steps, not a sample',
    detail: { total: gate.total, route: gate.route, failure: gate.failure, steps: gate.steps },
  });
}

if (perf.available && !perf.stale) {
  metrics.frameP95Ms = metric('frameP95Ms', perf.values.frameP95Ms, {
    noiseBand: perf.noise.frameP95Ms,
    noiseBasis: perf.noise.basis,
    detail: { runs: perf.noise.runs, values: perf.noise.values.frameP95Ms },
  });
  metrics.frameP99Ms = metric('frameP99Ms', perf.values.frameP99Ms, {
    noiseBand: perf.noise.frameP99Ms,
    noiseBasis: perf.noise.basis,
    detail: { runs: perf.noise.runs, values: perf.noise.values.frameP99Ms },
  });
  metrics.loadSeconds = metric('loadSeconds', perf.values.loadSeconds, {
    noiseBand: perf.noise.loadSeconds,
    noiseBasis: perf.noise.basis,
    detail: { runs: perf.noise.runs, values: perf.noise.values.loadSeconds },
  });
}

const unavailable = [
  ...unavailableMetrics().map((m) => ({ id: m.id, label: m.label, owner: m.owner, tool: m.tool, reason: 'the owning measurement tool is not built yet' })),
];
if (!headline) unavailable.push({ id: 'bots', label: 'Every bot metric', owner: 'CX-007', tool: 'node scripts/converge/score.mjs --profile=daily', reason: 'bots skipped this run (--skip-bots)' });
if (!gate) unavailable.push({ id: 'gate', label: 'Gate steps', owner: 'CX-006', tool: 'npm run gate:show', reason: 'gate skipped this run (--no-gate)' });
if (!perf.available || perf.stale) {
  unavailable.push({
    id: 'perf',
    label: 'Frame and load times',
    owner: 'CX-001',
    tool: 'npm run check:smooth',
    reason: perf.available ? perf.note : perf.reason,
  });
}

const wallMs = Date.now() - startedMs;
const score = {
  schema: 'spaceface.convergeScore.v1',
  id: stamp(startedAt),
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  wallMs,
  context: {
    commit: gitCommit(),
    dirtyPaths: gitDirtyCount(),
    node: process.version,
    platform: process.platform,
    cores,
    jobs,
  },
  panel: {
    profile: profile.id,
    note: profile.note,
    personas: profile.personas,
    seeds: profile.seeds,
    swarmRounds: profile.swarmRounds,
    adventure: profile.adventureSessions,
    repeat: args.repeat,
    plannedSessions: planned,
    swarmSessions: swarmSessions(profile).length,
    adventureSessions: adventureSessions(profile).length,
    jobs,
  },
  metrics,
  noise: {
    method: repeatRows.length > 1
      ? `each number's band is the spread (max - min) of ${repeatRows.length} repeated panels`
      : 'bands are 0 for deterministic bot/gate counts (fixed seeds and a fixed panel); frame and load '
        + 'bands are the spread of the last three recorded smooth runs on the same route',
    repeatedPanels: repeatRows,
    perMetricSpread: botNoise,
  },
  gate,
  perf,
  diagnostics,
  unavailable,
  bots: headline,
  botSessions: headline ? (readJson(join(runDir, 'bots', 'panel.json'), null)?.rows || []) : [],
  label: args.label || null,
};

// ---- compare and report ------------------------------------------------------------------------

function findBaseline() {
  if (args.baseline === 'none') return null;
  if (args.baseline !== 'auto') return { path: args.baseline, score: readJson(args.baseline, null) };
  const committedPath = join(ROOT, 'scripts', 'converge', 'baseline.json');
  const local = [];
  if (!existsSync(CONVERGE_DIR)) return existsSync(committedPath)
    ? { path: committedPath, score: readJson(committedPath, null) } : null;
  const candidates = local;
  for (const name of readdirSync(CONVERGE_DIR)) {
    const path = join(CONVERGE_DIR, name, 'score.json');
    if (!existsSync(path) || path === join(runDir, 'score.json')) continue;
    const other = readJson(path, null);
    if (!other) continue;
    if ((other.panel?.profile || other.profile) !== profile.id) continue;
    candidates.push({ path, at: other.startedAt || name, score: other });
  }
  candidates.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (candidates[0]) return candidates[0];
  // A clean checkout has no local history. The committed baseline is the durable comparison, and
  // it is written only by a green run (`--write-baseline`).
  return existsSync(committedPath) ? { path: committedPath, score: readJson(committedPath, null) } : null;
}

const baseline = findBaseline();
const comparison = compareScores(score, baseline?.score || null, { allows: args.allow });
comparison.baselinePath = baseline?.path || null;
score.comparison = comparison;

const review = readJson(args.review ? String(args.review) : join(runDir, 'review.json'), null);
const hardFailures = [];
if (review && Number(review.summary?.blockers) > 0) {
  hardFailures.push({ kind: 'review', detail: `${review.summary.blockers} frame-review blocker(s) raised` });
}
if (gate && gate.pass !== true) hardFailures.push({ kind: 'gate', detail: gate.failure || 'a gate step failed' });
if (!args.skipBots && headline && headline.completed < headline.sessions) {
  hardFailures.push({
    kind: 'bots',
    detail: `${headline.sessions - headline.completed} of ${headline.sessions} bot sessions did not finish`,
  });
}
score.hardFailures = hardFailures;
score.blocked = hardFailures.length > 0 || comparison.blocked;

score.review = review ? { path: args.review || join(runDir, 'review.json'), summary: review.summary || null } : null;

writeJson(join(runDir, 'score.json'), score);

if (args.writeBaseline) {
  if (score.blocked) {
    console.log('[converge] baseline not written: this run is blocked, so it cannot be the reference');
  } else {
    const committedPath = join(ROOT, 'scripts', 'converge', 'baseline.json');
    writeJson(committedPath, { ...score, baselineOf: score.id });
    console.log(`[converge] baseline written: ${relative(ROOT, committedPath)}`);
  }
}

// ---- summary.md --------------------------------------------------------------------------------

function fmt(value, unit) {
  if (value == null) return 'n/a';
  if (unit === '%') return `${value}%`;
  if (unit === 'share') return `${Math.round(value * 100)}%`;
  if (unit === 'of 7' || unit === 'steps' || unit === 'count') return `${value} ${unit}`;
  return `${value} ${unit}`;
}

function metricLine(id) {
  const m = metrics[id];
  if (!m) return `| ${METRIC_BY_ID[id].label} | n/a | — | — | not measured this run |`;
  const row = comparison.rows.find((r) => r.id === id);
  const of = m.id === 'verbCoverage' ? ` of ${m.detail?.ceiling ?? 7}` : null;
  const now = of ? `${m.value ?? 'n/a'}${of}` : fmt(m.value, m.unit);
  const before = row && row.before != null
    ? (of ? `${row.before}${of}` : fmt(row.before, m.unit)) : '—';
  const status = row ? row.status.toUpperCase() : 'FIRST RUN';
  const band = Number.isFinite(m.noiseBand) ? `±${m.noiseBand}` : '—';
  const extra = m.detail?.total ? ` (of ${m.detail.total})` : '';
  return `| ${m.label} | ${now} | ${before} | ${band} | ${status}${extra} |`;
}

const tableRows = scoredMetrics().map((m) => metricLine(m.id)).join('\n');
const minutes = (wallMs / 60000).toFixed(1);
const targetMet = wallMs <= 25 * 60 * 1000;
const summaryLines = [
  `# Convergence scoreboard — ${score.id}`,
  '',
  args.skipBots
    ? `Profile **${profile.id}**: bots skipped, panel would run ${swarmSessions(profile).length} Swarm + ${adventureSessions(profile).length} Adventure sessions. Commit \`${score.context.commit}\` (${score.context.dirtyPaths} working-tree paths).`
    : `Profile **${profile.id}**: ${planned} bot sessions (${swarmSessions(profile).length} Swarm, ${adventureSessions(profile).length} Adventure), `
      + `${args.repeat} repeat(s), ${jobs} jobs. Commit \`${score.context.commit}\` (${score.context.dirtyPaths} working-tree paths).`,
  `Wall **${minutes} min** — the plan's bar is ≤ 25 min: **${targetMet ? 'MET' : 'MISSED'}** on this machine under this load.`,
  '',
  '| Metric | Now | Previous | Band | Status |',
  '|---|---:|---:|---:|---|',
  tableRows,
  '',
  gate
    ? `Gate (${gate.route}): ${gate.passed}/${gate.total} steps passed, ${(gate.wallMs / 1000).toFixed(1)} s.${gate.failure ? ` First failure: ${gate.failure}` : ''}`
    : 'Gate: skipped.',
  perf.available
    ? `Frame evidence: ${perf.source.route} recorded ${perf.source.at}, commit ${perf.source.commit}, ${perf.source.ageCommits ?? '?'} commits ago.${perf.note ? ` ${perf.note}` : ''}`
    : `Frame evidence: unavailable — ${perf.reason}`,
  perf.available && perf.stale
    ? `Frame and load numbers are **excluded from the score** this pass: the newest recorded run is older than ${args.maxPerfAgeDays} days, so it is context, not a current measurement.`
    : null,
  review ? `Frame review: ${review.summary?.captured ?? '?'} of ${review.summary?.moments ?? '?'} moments captured, ${review.summary?.blockers ?? 0} blocker(s).` : 'Frame review: not run this pass (node scripts/converge/review.mjs).',
  '',
  comparison.comparable
    ? (score.blocked ? '**RULE: BLOCKED**' : '**RULE: PASS** — no number dropped beyond its band.')
    : `**RULE: SKIPPED** — ${comparison.reason}`,
].filter((line) => line !== null);
for (const failure of hardFailures) summaryLines.push(`- Hard failure (${failure.kind}): ${failure.detail}`);
if (comparison.regressions.length) {
  summaryLines.push('', 'Regressions:');
  for (const r of comparison.regressions) summaryLines.push(`- ${r.label}: ${fmt(r.before, r.unit)} -> ${fmt(r.after, r.unit)} — ${r.note}`);
}
writeFileSync(join(runDir, 'summary.md'), `${summaryLines.join('\n')}\n`);

// ---- DAILY.md ----------------------------------------------------------------------------------

function recentHistory() {
  const path = join(CONVERGE_DIR, 'history.jsonl');
  if (!existsSync(path)) return [];
  const lines = [];
  try {
    for (const line of readText(path).split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { lines.push(JSON.parse(line)); } catch { /* one bad line */ }
    }
  } catch { /* no history yet */ }
  return lines;
}

const historyRow = {
  at: score.startedAt,
  id: score.id,
  profile: profile.id,
  commit: score.context.commit,
  label: score.label,
  wallMin: Number(minutes),
  blocked: score.blocked,
  metrics: Object.fromEntries(Object.entries(metrics).map(([id, m]) => [id, m.value])),
  verbCeiling: metrics.verbCoverage?.detail?.ceiling ?? null,
  gate: gate ? `${gate.passed}/${gate.total}` : null,
  sessions: headline ? `${headline.completed}/${headline.sessions}` : null,
  review: review ? { captured: review.summary?.captured ?? null, blockers: review.summary?.blockers ?? null } : null,
};
try {
  const { appendFileSync, mkdirSync } = await import('node:fs');
  mkdirSync(CONVERGE_DIR, { recursive: true });
  appendFileSync(join(CONVERGE_DIR, 'history.jsonl'), `${JSON.stringify(historyRow)}\n`);
} catch { /* evidence only */ }

const history = recentHistory().slice(-10);
const failingCriteria = review ? failingCriteriaOf(review) : [];
const daily = [];
daily.push('# Convergence — daily report');
daily.push('');
daily.push(`**${score.startedAt.slice(0, 10)}** · profile \`${profile.id}\` · commit \`${score.context.commit}\` · `
  + `${minutes} min · ${targetMet ? 'within' : 'over'} the 25-minute bar${score.label ? ` · ${score.label}` : ''}`);
daily.push('');
daily.push('## Scoreboard');
daily.push('');
daily.push('| Metric | Now | Previous | Band | Status |');
daily.push('|---|---:|---:|---:|---|');
daily.push(tableRows);
daily.push('');
daily.push(`Rule: ${comparison.comparable ? (score.blocked ? '**BLOCKED**' : 'pass') : `skipped (${comparison.reason})`}`
  + ` · Bot sessions: ${headline ? `${headline.completed}/${headline.sessions}` : 'skipped'}`
  + ` · Gate: ${gate ? `${gate.passed}/${gate.total}` : 'skipped'}`);
daily.push('');
daily.push('## Top failing rubric items');
daily.push('');
if (failingCriteria.length) for (const row of failingCriteria.slice(0, 5)) daily.push(`- **${row.criterion}** (${row.moment}): ${row.evidence}`);
else daily.push(review ? '- none this pass' : '- not reviewed this pass (`node scripts/converge/review.mjs --sheet`, then fill and score it)');
daily.push('');
daily.push('## Not measurable yet');
daily.push('');
for (const row of unavailable) daily.push(`- **${row.label}** — owner ${row.owner}, tool \`${row.tool}\`. ${row.reason}`);
daily.push('');
daily.push('## Recent runs');
daily.push('');
daily.push('| When | Profile | Wall | Blocked | Ten-second | Room share | Verbs | Gate |');
daily.push('|---|---|---:|---|---:|---:|---:|---|');
for (const row of history.slice().reverse()) {
  const m = row.metrics || {};
  daily.push(`| ${String(row.at).slice(0, 16).replace('T', ' ')} | ${row.profile} | ${row.wallMin} min | ${row.blocked ? 'yes' : 'no'} | `
    + `${m.tenSecondTestPercent ?? 'n/a'}${m.tenSecondTestPercent != null ? '%' : ''} | ${m.roomKillShare ?? 'n/a'} | `
    + `${m.verbCoverage ?? 'n/a'}/${row.verbCeiling ?? 7} | ${row.gate ?? 'n/a'} |`);
}
daily.push('');
daily.push('## What this pass is allowed to say');
daily.push('');
daily.push('- The bot numbers are a conservative proxy for bar §8.2 (a ten-second window needs both an action and a receipt).');
daily.push('- Frame and load numbers are read from the last recorded smooth run; they are not re-measured by this command, and a source older than three days is excluded rather than passed off as current.');
daily.push('- A green scoreboard is not a visual verdict: the frame review grades the moments, and a passing test is not a look.');
writeFileSync(join(CONVERGE_DIR, 'DAILY.md'), `${daily.join('\n')}\n`);

function failingCriteriaOf(reviewDoc) {
  const rows = [];
  for (const moment of reviewDoc.moments || []) {
    for (const criterion of moment.criteria || []) {
      if (criterion.verdict === 'fail') rows.push({ moment: moment.id, criterion: criterion.id, evidence: criterion.evidence });
    }
    for (const blocker of moment.blockers || []) {
      if (blocker.raised) rows.push({ moment: moment.id, criterion: blocker.id, evidence: blocker.evidence });
    }
  }
  return rows;
}

// ---- console -----------------------------------------------------------------------------------

console.log('');
console.log(summaryLines.join('\n'));
console.log('');
if (comparison.rows.length) console.log(formatComparison(comparison));
console.log('');
console.log(`wrote ${join(runDir, 'score.json').replaceAll('\\', '/').replace(`${ROOT.replaceAll('\\', '/')}/`, '')}`);
console.log(`wrote .devshots/converge/DAILY.md`);
process.exit(score.blocked ? 1 : 0);
