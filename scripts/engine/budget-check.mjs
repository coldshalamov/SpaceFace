#!/usr/bin/env node
// The sim budget gate (fh2-engine-sim-10): a change that allocates more, walks the entity list more,
// steps more systems, thinks more or fans out more hits per tick than design/program/engine/budget.json
// allows fails here, with an exit code, the moment it lands.
//
// The gate reads exact counters, never wall time (a +-20% noisy machine fails honest changes and invites
// re-runs). Each scene runs `bench-sim-fight --budget` (the production-shaped bench) in its own child
// started with --expose-gc under the shell semi-space flags (electron/main.cjs pins the nursery at
// 128 MB per semi-space, --min/--max-semi-space-size=128, forwarded to every isolate) so the bench's
// GC pacing matches the player's shell instead of Node's ~16 MB utilization settle.
// Millisecond means and p95 per system print as advisory rows and never set the exit code.
//
// Step p99/max (fh2-perf-p99-gate): the owner goal is p99 step, not mean, so the bench reports the
// overall step p99 and max per scene plus a wave-arrival and a mass-death burst segment (bench-rows/
// p99.mjs). Those millisecond rows are recorded per scene in budget.json at the current numbers and
// the lead reads them once per landed batch, tightening them per job; they NEVER set the exit code
// (a shared machine's wall time fails honest runs). Final goals at swarm12: p99 at most 8 ms and max
// at most 33 ms; the hard ceilings owned by the allocation job are 150 KB allocated per tick and
// 6 GC pauses a minute. --lower re-baselines only the exact counters, never the millisecond rows.
//
//   node scripts/engine/budget-check.mjs [--scenes=swarm6,swarm12,adventure,god,crowd40,crowd60] [--steps=1200 --warm=300]
//        [--bench-json=<file>]   compare a saved { scene: rows } JSON instead of running the bench (tests use this)
//        [--record]              write budget.json from this run (the first run after a job-05 style change)
//        [--lower]               re-baseline rows that came in LOWER (a job that cuts a row commits this)
//   Raising a row is the lead's edit of budget.json; this script never raises one.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BUDGET_PATH = join(ROOT, 'design/program/engine/budget.json');
export const BUDGET_SCHEMA = 'spaceface.simBudget.v1';
export const MARGIN = 1.10;
export const SCENES = Object.freeze({
  swarm6: ['--scene=swarm6'],
  swarm12: ['--scene=swarm12'],
  adventure: ['--scene=adventure'],
  god: ['--scene=swarm12', '--load=god'],
  crowd40: ['--scene=swarm12', '--crowd=40'],
  crowd60: ['--scene=swarm12', '--crowd=60'],
});
export const ROW_IDS = Object.freeze([
  'allocBytesPerTick', 'entityWalksPerTick', 'systemsPerTick', 'aiThinksPerTick', 'projectileHitsPerTick',
]);
/** Step p99/max milliseconds: recorded per scene, reported every run, never gating (see header). */
export const ADVISORY_ROW_IDS = Object.freeze([
  'stepP99Ms', 'stepMaxMs',
  'waveArrivalP99Ms', 'waveArrivalMaxMs',
  'massDeathP99Ms', 'massDeathMaxMs',
]);
export const ALL_ROW_IDS = Object.freeze([...ROW_IDS, ...ADVISORY_ROW_IDS]);
const BURST_TIMINGS = ['fields.publish', 'actions', 'sg02.publish', 'physics.impacts.fanout', 'tacticalAI', 'tacticalAI.sensors'];
const isCount = value => Number.isSafeInteger(value) && value >= 0;
/** The shell semi-space flags the bench child runs under (electron/main.cjs js-flags). */
export const SEMI_SPACE_FLAGS = Object.freeze(['--min-semi-space-size=128', '--max-semi-space-size=128']);

const round3 = (v) => Math.round(v * 1000) / 1000;

/** allowed = recorded x 1.10 (counters are exact, so the margin is tight). */
export function allowedFor(recorded) {
  return round3(recorded * MARGIN);
}

/**
 * Compare one bench output against the budget. `bench` is { scene: { rowId: number|null } }.
 * A recorded counter row that the bench no longer reports is a failure (a counter must not vanish
 * to pass); an over-allowance counter fails the gate. The p99/max millisecond rows are advisory:
 * they are compared and reported the same way (ok/over/lower/missing) but NEVER set `ok` — the
 * lead reads them per landed batch and tightens budget.json by hand. A bench row the budget does
 * not record yet is listed as "unrecorded" and does not fail.
 */
export function compareBudget(budget, bench) {
  const rows = [];
  let ok = true;
  const scenes = (budget && budget.scenes) || {};
  const judge = (scene, id, advisory) => {
    const recorded = scenes[scene][id];
    if (recorded == null) return;
    const got = bench && bench[scene];
    const actual = got ? got[id] : undefined;
    const allowed = allowedFor(recorded);
    let status;
    if (actual == null || !Number.isFinite(actual)) status = 'missing';
    else if (actual > allowed) status = 'over';
    else if (actual < recorded) status = 'lower';
    else status = 'ok';
    if (!advisory && (status === 'missing' || status === 'over')) ok = false;
    rows.push({ scene, row: id, recorded, allowed, actual: actual ?? null, status, advisory });
  };
  for (const scene of Object.keys(scenes)) {
    for (const id of ROW_IDS) judge(scene, id, false);
    for (const id of ADVISORY_ROW_IDS) judge(scene, id, true);
    const got = bench && bench[scene];
    // These are absolute admission limits. Unlike a measured mean there is no
    // 10% allowance. A quiet rescan can visit one thirtieth of this scene's roster.
    for (const [key, limit] of Object.entries(scenes[scene].maxPerTick || {})) {
      const actual = got?.maxPerTick?.[key];
      const roster = got?.maxPerTick?.combatRoster;
      const allowed = key === 'combatRescan'
        ? (isCount(roster) && isCount(limit?.slices) && limit.slices > 0 ? Math.ceil(roster / limit.slices) : null)
        : limit;
      const status = !isCount(allowed) || !isCount(actual) ? 'missing' : actual > allowed ? 'over' : 'ok';
      if (status !== 'ok') ok = false;
      rows.push({ scene, row: 'maxPerTick.' + key, recorded: allowed, allowed, actual: actual ?? null,
        status, advisory: false });
    }
    if (got) {
      for (const id of ALL_ROW_IDS) {
        if (scenes[scene][id] == null && got[id] != null) {
          rows.push({ scene, row: id, recorded: null, allowed: null, actual: got[id], status: 'unrecorded', advisory: !ROW_IDS.includes(id) });
        }
      }
    }
  }
  if (bench) {
    for (const scene of Object.keys(bench)) {
      if (!scenes[scene]) rows.push({ scene, row: '*', recorded: null, allowed: null, actual: null, status: 'unrecorded' });
    }
  }
  return { ok, rows };
}

// A busy scene may have a different projectile mix at each checkpoint.
// Compare retained totals. Type counts, transient 60-tick heap delta and
// the longest step stay in the report to explain any growth.
export function compareSoak(policy, samples) {
  const rows = [];
  const valid = Array.isArray(samples) && samples.length === 3
    && [3600, 36000, 72000].every((tick, i) => samples[i]?.tick === tick
      && samples[i]?.writes >= tick && samples[i]?.rows > 0);
  for (const row of ['heap', 'entities', 'pendingSpawns', 'listeners', 'tableBytes', 'replyTail', 'hitchSlots']) {
    const recorded = samples?.[0]?.retained?.[row];
    const actual = samples?.[2]?.retained?.[row];
    const allowed = Math.floor(recorded * (100 + policy.maxGrowthPercent) / 100);
    const missing = !valid || !samples.every(sample => isCount(sample.retained?.[row])) || !isCount(allowed);
    rows.push({ scene: 'swarm12', row, recorded, actual, allowed,
      status: missing ? 'missing' : actual > allowed ? 'over' : 'ok' });
  }
  return { rows, maxGrowthPercent: policy.maxGrowthPercent, ok: rows.every(r => r.status === 'ok') };
}

/** A budget built from a bench output (the first run records everything it measured, counters and p99/max alike). */
export function recordBudget(bench, previous = null) {
  const scenes = { ...((previous && previous.scenes) || {}) };
  for (const scene of Object.keys(bench)) {
    const { maxPerTick: caps, allocBytesPerTick: prior } = scenes[scene] || {};
    if (prior != null && !(Number.isFinite(bench[scene].allocBytesPerTick) && bench[scene].allocBytesPerTick <= prior))
      throw new Error('Cannot raise or omit ' + scene + '.allocBytesPerTick');
    scenes[scene] = caps ? { maxPerTick: caps } : {};
    for (const id of ALL_ROW_IDS) if (bench[scene][id] != null) scenes[scene][id] = round3(bench[scene][id]);
  }
  return { ...previous, schema: BUDGET_SCHEMA, margin: MARGIN, scenes };
}

/**
 * Lower every counter row that came in below its record; never raises one. The p99/max
 * millisecond rows are deliberately left alone: re-baselining wall time down on a quiet minute
 * would chase noise, so those move only when the lead tightens budget.json by hand.
 * Returns the new budget and what moved.
 */
export function lowerBudget(budget, bench) {
  const next = JSON.parse(JSON.stringify(budget));
  const moved = [];
  for (const scene of Object.keys(next.scenes || {})) {
    for (const id of ROW_IDS) {
      const was = next.scenes[scene][id];
      const now = bench && bench[scene] ? bench[scene][id] : null;
      if (was != null && now != null && Number.isFinite(now) && round3(now) < was) {
        next.scenes[scene][id] = round3(now);
        moved.push({ scene, row: id, from: was, to: round3(now) });
      }
    }
  }
  return { budget: next, moved };
}

/** The BUDGET_ROWS line the bench prints, from its stdout. */
export function parseBenchRows(stdout) {
  const line = String(stdout).split(/\r?\n/).reverse().find((l) => l.startsWith('BUDGET_ROWS '));
  return line ? JSON.parse(line.slice('BUDGET_ROWS '.length)) : null;
}

/** The P99_ROWS line the bench prints (bench-rows/p99.mjs), from its stdout. */
export function parseP99Rows(stdout) {
  const line = String(stdout).split(/\r?\n/).reverse().find((l) => l.startsWith('P99_ROWS '));
  return line ? JSON.parse(line.slice('P99_ROWS '.length)) : null;
}

export function formatReport(result) {
  const out = [result.maxGrowthPercent != null
    ? 'long fight retention (growth allowance ' + result.maxGrowthPercent + '%)'
    : 'sim budget gate (mean allowance = recorded x ' + MARGIN + ', maxPerTick exact, timings advisory)'];
  for (const r of result.rows) {
    const tag = r.status.toUpperCase().padEnd(10);
    const adv = r.advisory ? '  advisory (ms: lead reads, never gates)' : '';
    out.push(`  ${tag} ${r.scene.padEnd(10)} ${r.row.padEnd(22)} actual ${r.actual ?? '-'}  recorded ${r.recorded ?? '-'}  allowed ${r.allowed ?? '-'}${adv}`);
  }
  out.push(result.ok ? 'BUDGET OK' : 'BUDGET FAILED: a counter row is over its allowance or no longer reported');
  return out.join('\n');
}

function runScene(scene, argv) {
  const dir = join(ROOT, '.devshots/budget');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, scene + '.json');
  const args = [
    '--expose-gc', ...SEMI_SPACE_FLAGS,
    join(ROOT, 'scripts/bench-sim-fight.mjs'), ...SCENES[scene], '--budget', `--steps=${argv.steps || 1200}`,
    `--warm=${argv.warm || 300}`, `--out=${out}`,
  ];
  const res = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) {
    const text = String(res.stderr || res.stdout || '');
    throw new Error(`bench failed for ${scene} (exit ${res.status}): ${text.slice(0, 400)} ... ${text.slice(-400)}`);
  }
  const rows = parseBenchRows(res.stdout);
  if (!rows) throw new Error(`bench printed no BUDGET_ROWS for ${scene}`);
  const p99 = parseP99Rows(res.stdout);
  if (p99) for (const id of ADVISORY_ROW_IDS) if (p99[id] != null) rows[id] = p99[id];
  let advisory = [];
  try {
    const report = JSON.parse(readFileSync(out, 'utf8'));
    const arm = Array.isArray(report) ? report[0] : report;
    const systems = arm?.systems || [];
    advisory = systems.filter((s) => !s.nested).slice(0, 6)
      .map((s) => `${s.id} ${s.msPerTick} p95 ${s.p95}`);
    for (const id of BURST_TIMINGS) {
      const row = systems.find(s => s.id === id);
      advisory.push(`${id} max ${row?.max ?? '-'}`);
    }
  } catch (_) { /* advisory only */ }
  return { rows, advisory };
}

async function main() {
  const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }));
  const previous = existsSync(BUDGET_PATH) ? JSON.parse(readFileSync(BUDGET_PATH, 'utf8')) : null;
  const bench = {};
  const advisory = {};
  if (typeof argv['bench-json'] === 'string') {
    const saved = JSON.parse(readFileSync(resolve(ROOT, argv['bench-json']), 'utf8'));
    if (Array.isArray(saved) && saved[0]?.soak) {
      const result = compareSoak(previous.soak, saved[0].soak);
      console.log(formatReport(result));
      return result.ok ? 0 : 1;
    }
    Object.assign(bench, saved);
  } else {
    const wanted = typeof argv.scenes === 'string' ? argv.scenes.split(',').filter(Boolean)
      : (argv.record === true || !previous ? Object.keys(SCENES) : Object.keys(previous.scenes));
    for (const scene of wanted) {
      if (!SCENES[scene]) throw new Error('unknown scene ' + scene);
      const r = runScene(scene, argv);
      bench[scene] = r.rows;
      advisory[scene] = r.advisory;
    }
  }
  if (argv.record === true) {
    writeFileSync(BUDGET_PATH, JSON.stringify(recordBudget(bench, previous), null, 2) + '\n');
    console.log('recorded ' + Object.keys(bench).join(', ') + ' to design/program/engine/budget.json');
    return 0;
  }
  if (!previous) { console.error('no design/program/engine/budget.json: run once with --record'); return 1; }
  const result = compareBudget(previous, bench);
  console.log(formatReport(result));
  for (const scene of Object.keys(advisory)) {
    console.log(`advisory ms (varies by run and machine, never gates) ${scene}: ` + advisory[scene].join(', '));
  }
  if (argv.lower === true && result.ok) {
    const { budget, moved } = lowerBudget(previous, bench);
    if (moved.length) {
      writeFileSync(BUDGET_PATH, JSON.stringify(budget, null, 2) + '\n');
      console.log('re-baselined down: ' + moved.map((m) => `${m.scene}.${m.row} ${m.from} -> ${m.to}`).join(', '));
    }
  }
  return result.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (err) => { console.error(String(err && err.stack || err)); process.exitCode = 2; });
}
