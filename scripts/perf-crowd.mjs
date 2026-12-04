#!/usr/bin/env node
// THE speed scoreboard for crowded fights. A speed change lands only if this number improves.
//
//   node scripts/perf-crowd.mjs --label=<name> [--hardware]      real renderer, 1280x720, the Round 12 fight
//   node scripts/perf-crowd.mjs --label=<name> --sim-only        the same fight through the simulation alone
//   node scripts/perf-crowd.mjs --compare=<labelA>,<labelB>      delta of two saved runs (A is the baseline)
//
// Fixture: design/program/vm-fixtures/reference-round12-seed73311-600.json (Round 12, seed 73311, the
// crowded Foundry; 600 input ticks). Full mode reuses scripts/probe-adaptive-combat-pace.mjs (the same
// tape loader and frame ledger the VM lanes use) in its one-arm form, under the game lock, at fixed
// 1280x720 on the transfer route the VM lane uses. Round entry and the veil lift are the warm-up; the
// measured window is the tape's own 600 ticks, which the probe brackets with start/end world ticks.
// Sim-only reuses scripts/bench-sim-fight.mjs (the production step, no window, no GPU, no lock).
//
// Headline (full):  PERF crowd fps=<median displayed fps> p99=<frame gap ms> pace=<world pace>
//                   sim=<worker step p95 ms> prep=<render-prepare ms/frame> draw=<draw-submission ms/frame>
//                   calls=<median draw calls> undrawn600=<max solid bodies undrawn at 600 ms>
// Headline (sim):   PERF crowd-sim step p50=<ms> p95=<ms> max=<ms> cpu=<process CPU ms/step> hash=<state hash>
//                   cpu is the steadiest number on a loaded machine (wall time swings 2x with other agents' load).
//
// Results land in .devshots/perf-crowd/<label>/ (perf-crowd.json for full, sim-only.json for sim).
// Timings on a busy machine are indicative; the T4 VM is the judge. The sim-only state hash must be
// identical between runs of the same code; a moved hash means the change altered the fight itself.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TAPE = 'design/program/vm-fixtures/reference-round12-seed73311-600.json';
const TAPE_SHA256 = '9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b';
const OUT_ROOT = join(ROOT, '.devshots', 'perf-crowd');

const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));

if (argv.help || process.argv.length <= 2) {
  console.log(`Usage:
  node scripts/perf-crowd.mjs --label=<name> [--hardware]     full run (real renderer, game lock)
  node scripts/perf-crowd.mjs --label=<name> --sim-only [--runs=3]   simulation only, no renderer
  node scripts/perf-crowd.mjs --compare=<labelA>,<labelB> [--sim-only]   delta, A is the baseline
  --hardware   require a hardware D3D11 GPU (the T4 VM); without it the software renderer runs
  --runs=N     sim-only: repeat N times (default 3) and report the best (lowest) of each number
  --render-path=legacy|lean   full run: force SF_RENDER_PATH in the page (default: unset, each track's default)`);
  process.exit(process.argv.length <= 2 ? 1 : 0);
}

const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const sortedNums = (list) => list.filter(finite).sort((a, b) => a - b);
function percentile(list, p) {
  const s = sortedNums(list);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * p) - 1)] : null;
}
const median = (list) => percentile(list, 0.5);
const mean = (list) => { const s = list.filter(finite); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null; };
const round = (x, d = 2) => (finite(x) ? +x.toFixed(d) : null);
const fmt = (x, d = 2) => (finite(x) ? x.toFixed(d) : 'n/a');

function sourceStamp() {
  const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', windowsHide: true }).trim(); } catch { return null; } };
  const status = git('status', '--porcelain', '--untracked-files=no', '--', 'src');
  return { commit: git('rev-parse', 'HEAD'), srcDirty: !!status };
}

function validRenderPath(value) {
  if (value === undefined) return null;
  if (value !== 'legacy' && value !== 'lean') {
    console.error('Use --render-path=legacy or --render-path=lean');
    process.exit(2);
  }
  return value;
}

function validLabel(label) {
  if (typeof label !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(label)) {
    console.error('Choose --label=<letters, digits, . _ ->');
    process.exit(2);
  }
  return label;
}

function checkTape() {
  const sha = createHash('sha256').update(readFileSync(join(ROOT, TAPE))).digest('hex');
  if (sha !== TAPE_SHA256) throw new Error(`The Round 12 tape changed (sha256 ${sha}); the scoreboard fixture must stay fixed`);
}

// ---- sim-only -------------------------------------------------------------------------------

function simOnce(dir, index) {
  const out = join(dir, `sim-run-${index}.json`);
  const run = spawnSync(process.execPath, ['scripts/bench-sim-fight.mjs', '--scene=swarm12',
    `--reference-tape=${TAPE}`, '--hash', `--out=${out}`, `--label=perf-crowd-sim-${index}`],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`bench-sim-fight failed (${run.status}): ${(run.stderr || run.stdout).slice(-600)}`);
  const result = JSON.parse(readFileSync(out, 'utf8'));
  const row = Array.isArray(result) ? result[0] : result;
  if (!row || row.referenceTape?.status !== 'complete') throw new Error('The tape did not replay to completion');
  return row;
}

function runSim() {
  const label = validLabel(argv.label);
  const runs = Math.max(1, Number(argv.runs || 3) | 0);
  checkTape();
  const dir = join(OUT_ROOT, label);
  mkdirSync(dir, { recursive: true });
  const rows = [];
  for (let i = 0; i < runs; i++) rows.push(simOnce(dir, i + 1));
  // Best of N: on a busy machine, load only ever adds time, so the quietest run is the truest one.
  const pick = (key) => round(Math.min(...rows.map((r) => r[key]).filter(finite)), 2);
  const hashes = [...new Set(rows.map((r) => r.hash))];
  const headline = { stepP50: pick('p50'), stepP95: pick('p95'), stepMax: pick('max'), stepP99: pick('p99'),
    meanMs: pick('meanMs'), cpuMs: pick('cpuMeanMs'), worst10sMeanMs: pick('worst10sMeanMs'), ticks: rows[0].ticks, hash: hashes.join(',') };
  const result = { schema: 'spaceface.perf-crowd.sim.v1', label, at: new Date().toISOString(), ...sourceStamp(),
    tape: TAPE, tapeSha256: TAPE_SHA256, runs, headline, hashStable: hashes.length === 1,
    perRun: rows.map((r) => ({ p50: r.p50, p95: r.p95, p99: r.p99, max: r.max, meanMs: r.meanMs, cpuMs: r.cpuMeanMs, hash: r.hash })) };
  writeFileSync(join(dir, 'sim-only.json'), JSON.stringify(result, null, 2));
  console.log(`PERF crowd-sim step p50=${fmt(headline.stepP50)} p95=${fmt(headline.stepP95)} max=${fmt(headline.stepMax)} cpu=${fmt(headline.cpuMs)} hash=${headline.hash}`
    + (runs > 1 ? ` (best of ${runs})` : ''));
  if (hashes.length > 1) console.error('WARNING: the state hash differed between runs; the fight is not deterministic on this checkout.');
}

// ---- full -----------------------------------------------------------------------------------

function runProbe(probeArgs) {
  const direct = inheritedOwnerHoldsLock();
  const command = direct ? [process.execPath, ...probeArgs]
    : [process.execPath, 'scripts/fleet/game-lock.mjs', 'run', '--', process.execPath, ...probeArgs];
  return new Promise((resolveRun) => {
    const child = spawn(command[0], command.slice(1), { cwd: ROOT, stdio: 'inherit', windowsHide: true });
    child.on('exit', (code) => resolveRun(code ?? 1));
    child.on('error', () => resolveRun(1));
  });
}

function summarizeFull(arm) {
  const window = arm.motion?.window ?? [];
  const gaps = window.slice(1).map((row, i) => row.at - window[i].at);
  const medianGap = median(gaps);
  const col = (key) => window.map((row) => row[key]);
  const callsMedian = median(col('calls'));
  const undrawn = sortedNums(col('undrawn600'));
  return {
    fps: round(medianGap ? 1000 / medianGap : null, 1),
    p99: round(arm.motion?.submissionGapP99Ms, 1),
    p95: round(arm.motion?.submissionGapP95Ms, 1),
    pace: round(arm.motion?.absoluteWorldPace, 3),
    sim: round(arm.workerTiming?.completeStepMsP95, 1),
    simP50: round(arm.workerTiming?.completeStepMsP50, 1),
    simMax: round(arm.workerTiming?.completeStepMsMax, 1),
    prep: round(mean(col('prep')), 2),
    draw: round(mean(col('drawMs')), 2),
    post: round(mean(col('post')), 2),
    renderMean: round(mean(col('render')), 2),
    calls: callsMedian === null ? null : Math.round(callsMedian),
    undrawn600: undrawn.length ? undrawn[undrawn.length - 1] : null,
    frames: window.length, seconds: round(arm.motion?.seconds, 2), worldTicks: arm.motion?.completedWorldTicks,
    gaps50ms: arm.motion?.submissionGaps50Ms,
  };
}

async function runFull() {
  const label = validLabel(argv.label);
  const renderPath = validRenderPath(argv['render-path']);
  checkTape();
  const dir = join(OUT_ROOT, label);
  mkdirSync(dir, { recursive: true });
  const probeDir = join(dir, 'probe');
  const hardware = argv.hardware === true;
  const code = await runProbe(['scripts/probe-adaptive-combat-pace.mjs', `--tape=${TAPE}`, '--transfer',
    '--steady-only', '--crowd-sampler', ...(hardware ? ['--hardware'] : []),
    ...(renderPath ? [`--render-path=${renderPath}`] : []), `--out=${probeDir}`]);
  const reportPath = join(probeDir, 'report.json');
  const fail = (reason) => { console.log(`PERF crowd FAILED ${reason}`); process.exit(1); };
  if (!existsSync(reportPath)) fail(`(no report; probe exit ${code})`);
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const arm = report.arms?.find((a) => a.label === 'steady');
  if (!arm) fail('(no steady arm)');
  if (code !== 0 || report.status !== 'finished' || arm.errors?.length || arm.proof?.status !== 'complete' || !arm.motion) {
    fail(`(probe exit ${code}; ${arm.errors?.[0] ?? arm.stage ?? 'incomplete'})`);
  }
  const summary = summarizeFull(arm);
  const result = { schema: 'spaceface.perf-crowd.full.v1', label, at: new Date().toISOString(), ...sourceStamp(),
    tape: TAPE, tapeSha256: report.tapeSha256, viewport: report.viewport, backend: arm.backend ?? report.requestedBackend,
    requestedBackend: report.requestedBackend, transport: report.transport, ...(renderPath ? { renderPath } : {}),
    note: 'prep/draw/calls/undrawn600 are per displayed frame in the tape window; prep and draw lag one frame (the renderer records them after the draw returns).',
    headline: summary, proof: arm.proof ? { start: arm.proof.start, comparison: arm.proof.comparison } : null };
  writeFileSync(join(dir, 'perf-crowd.json'), JSON.stringify(result, null, 2));
  console.log(`PERF crowd fps=${fmt(summary.fps, 1)} p99=${fmt(summary.p99, 1)} pace=${fmt(summary.pace, 3)} sim=${fmt(summary.sim, 1)}`
    + ` prep=${fmt(summary.prep)} draw=${fmt(summary.draw)} calls=${summary.calls ?? 'n/a'} undrawn600=${summary.undrawn600 ?? 'n/a'}`
    + `${hardware ? '' : ' (software renderer)'}`);
}

// ---- compare --------------------------------------------------------------------------------

// For each key: which direction is better.
const FULL_KEYS = [['fps', 'higher'], ['p99', 'lower'], ['pace', 'higher'], ['sim', 'lower'], ['prep', 'lower'],
  ['draw', 'lower'], ['calls', 'lower'], ['undrawn600', 'lower']];
const SIM_KEYS = [['stepP50', 'lower'], ['stepP95', 'lower'], ['stepMax', 'lower'], ['meanMs', 'lower'], ['cpuMs', 'lower']];

function runCompare() {
  const labels = String(argv.compare).split(',').map((s) => s.trim());
  if (labels.length !== 2 || !labels.every(Boolean)) { console.error('Use --compare=<labelA>,<labelB>'); process.exit(2); }
  const load = (label, file) => {
    const path = join(OUT_ROOT, validLabel(label), file);
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  };
  const wantSim = argv['sim-only'] === true;
  let [a, b] = labels.map((l) => load(l, wantSim ? 'sim-only.json' : 'perf-crowd.json'));
  let keys = wantSim ? SIM_KEYS : FULL_KEYS;
  if (!a || !b) {
    if (!wantSim) {
      [a, b] = labels.map((l) => load(l, 'sim-only.json'));
      keys = SIM_KEYS;
    }
    if (!a || !b) { console.error(`No matching saved runs for ${labels.join(' and ')} under .devshots/perf-crowd`); process.exit(2); }
    console.error('No full runs for both labels; comparing sim-only results.');
  }
  const parts = [];
  let better = 0, worse = 0;
  for (const [key, good] of keys) {
    const x = a.headline[key], y = b.headline[key];
    if (!finite(x) || !finite(y)) { parts.push(`${key} n/a`); continue; }
    const delta = y - x;
    const pct = x ? (delta / x) * 100 : 0;
    const improved = good === 'lower' ? delta < 0 : delta > 0;
    const noise = Math.abs(pct) < 3;
    if (!noise) improved ? better++ : worse++;
    parts.push(`${key} ${x}->${y} (${delta >= 0 ? '+' : ''}${pct.toFixed(1)}%${noise ? ' ~' : improved ? ' better' : ' WORSE'})`);
  }
  console.log(`PERF crowd compare ${labels[0]} -> ${labels[1]}: ${parts.join('  ')}`);
  console.log(`  ${better} better, ${worse} worse (changes under 3% are noise); commits ${String(a.commit).slice(0, 10)}${a.srcDirty ? '+dirty' : ''} -> ${String(b.commit).slice(0, 10)}${b.srcDirty ? '+dirty' : ''}`);
  if (a.headline.hash && b.headline.hash && a.headline.hash !== b.headline.hash) {
    console.log(`  state hash moved (${a.headline.hash} -> ${b.headline.hash}): the fight itself changed, so this is not a like-for-like speed comparison.`);
  }
}

if (argv.compare) runCompare();
else if (argv['sim-only']) runSim();
else await runFull();
