#!/usr/bin/env node
// check:backend — the budget gate for the reference scene (doc 23 rows R2 + R21).
//
// It reads one reference capture (scripts/probe-owner-baseline.mjs, Swarm round 6 through the start-round seam),
// compares it line by line with the committed budgets in design/overhaul/backend-budgets.json and fails when any
// line got worse than its budget plus its run-to-run tolerance.
//
//   npm run check:backend                              run a fresh capture through the game lock, then score it
//   npm run check:backend -- --capture=<dir>           score a capture that already exists (reads <dir>/report.json)
//   npm run check:backend -- --ratchet                 on a full pass, tighten every line that improved beyond its
//                                                      tolerance. Budgets only ever tighten here; loosening one is
//                                                      a hand edit to the budgets file with a reason in the commit.
//
// Exit codes: 0 every line inside budget; 1 a line regressed or the capture is not usable; 2 the machine was busy
// with other work during the capture, or the ship count is outside the pinned reference band, so nothing was scored
// (not a pass, not a fail, never ratchets).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUDGETS_PATH = path.join(ROOT, 'design', 'overhaul', 'backend-budgets.json');
export const EXIT = Object.freeze({ PASS: 0, FAIL: 1, NOT_SCORED: 2 });

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Every budget line and where its number lives in the probe's report.json. The budgets file carries the value,
// the direction and the tolerance; this table only knows how to read the capture.
export const LINES = Object.freeze([
  { name: 'fps', unit: 'fps', what: 'frames per second while flying (clean frames)', get: (r) => num(r.analysis?.frames?.cleanLive?.fps) },
  { name: 'frameP95Ms', unit: 'ms', what: 'frame time p95', get: (r) => num(r.analysis?.frames?.cleanLive?.p95) },
  { name: 'over100PerMin', unit: '/min', what: 'frames longer than 100 ms, per minute of flight', get: (r) => {
    const f = r.analysis?.frames?.cleanLive; const n = num(f?.over100); const s = num(f?.seconds);
    return n === null || s === null || s <= 0 ? null : +(n / (s / 60)).toFixed(2);
  } },
  { name: 'cbP50Ms', unit: 'ms', what: 'main-thread frame callback p50', get: (r) => num(r.analysis?.frames?.cleanLive?.cbP50) },
  { name: 'worldClockSpreadMaxMs', unit: 'ms', what: 'largest gap between world layers in one frame (one clock = 0)', get: (r) => num(r.analysis?.clock?.spreadMs?.max) },
  { name: 'worldPace', unit: 'x', what: 'world seconds per wall second', get: (r) => num(r.analysis?.world?.pace) },
  { name: 'mirrorAgeP95Ms', unit: 'ms', what: 'age of the drawn world against the newest received world, p95', get: (r) => num(r.analysis?.mirror?.p95) },
  { name: 'workerCompleteStepP99WorstMs', unit: 'ms', what: 'sim step p99 in its worst window', get: (r) => num(r.analysis?.worker?.completeStepP99WorstWindow) },
  { name: 'memoryPeakTotalMb', unit: 'MB', what: 'peak private memory, all game processes', get: (r) => num(r.analysis?.memory?.peakTotalMb ?? r.memory?.peakTotalMb) },
  { name: 'programsAfterVeil', unit: '', what: 'shader programs built after the loading veil lifted', get: (r) => num(r.analysis?.programs?.afterVeil) },
  { name: 'programsOnGlass', unit: '', what: 'shader programs built while their object was on screen', get: (r) => num(r.analysis?.programs?.onGlass?.programs) },
  { name: 'bodiesLate', unit: '', what: 'ships whose real hull arrived late', get: (r) => num(r.analysis?.bodies?.shipsLateReal) },
  { name: 'texturesLate', unit: '', what: 'bodies drawn before their textures were ready (no image, decoding, transcoding or not uploaded)', get: (r) => num(r.analysis?.texturesLate?.bodies) },
  { name: 'presentedBodiesHidden', unit: '', what: 'bodies hidden again after they had already been presented (a new effect on a live ship must never blank it)', get: (r) => num(r.analysis?.presentedRefusals?.bodiesHidden) },
  { name: 'standIns', unit: '', what: 'stand-in bodies seen on screen', get: (r) => num(r.analysis?.bodies?.standInsOnScreen) },
  { name: 'frameCapSeen', unit: 'fps', what: 'frame caps seen during the fight (one value = the cap never changed)', get: (r) => {
    const v = r.analysis?.rounds?.fight?.frameCapSeen; return Array.isArray(v) && v.length ? v : null;
  } },
  { name: 'dynResMin', unit: 'x', what: 'lowest render scale seen during the fight', get: (r) => num(r.analysis?.rounds?.fight?.dynResMin) },
  { name: 'errors', unit: '', what: 'page errors', get: (r) => (Array.isArray(r.errors) ? r.errors.length : null) },
  { name: 'killFactLatencyP95Ms', unit: 'ms', what: 'world time from a kill to its explosion, p95', get: (r) => num(r.analysis?.killFacts?.latencyMs?.p95) },
  { name: 'killFactWallLatencyP95Ms', unit: 'ms', what: 'wall time from a kill to its explosion, p95', get: (r) => num(r.analysis?.killFacts?.wallLatencyMs?.p95) },
]);

/** Pull the budget lines and the validity facts out of a probe report. Missing numbers come back as null. */
export function extract(report) {
  const r = report || {};
  const values = {};
  for (const line of LINES) { let v = null; try { v = line.get(r); } catch (_) { v = null; } values[line.name] = v ?? null; }
  return {
    values,
    ok: r.ok === true,
    failed: r.failed ? String(r.failed).split('\n')[0] : null,
    analysisError: r.analysisError ? String(r.analysisError).split('\n')[0] : null,
    hasAnalysis: !!r.analysis,
    capture: r.capture ?? null,
    startRound: r.seamLaunch?.wave ?? null,
    arenaId: r.seamLaunch?.arenaId ?? null,
    liveSeconds: num(r.analysis?.frames?.cleanLive?.seconds),
    shipsSeen: num(r.analysis?.bodies?.shipsSeen),
    shipsInWindow: num(r.analysis?.bodies?.shipsInWindow),
    otherLoadFraction: num(r.machine?.otherLoadFraction),
    commit: r.commit ?? null,
    dirtyTrackedFiles: r.dirtyTrackedFiles ?? null,
    startedAt: r.startedAt ?? null,
  };
}

const tolOf = (b) => Math.max(Math.abs(Number(b.budget) || 0) * (Number(b.tolerancePct) || 0) / 100, Number(b.toleranceAbs) || 0);
const round = (v) => +Number(v).toFixed(2);
const show = (v) => (Array.isArray(v) ? `[${v.join(', ')}]` : v === null || v === undefined ? 'missing' : String(v));

/**
 * Score one extracted capture against the budgets. Pure: no files, no clock.
 * Returns { status: 'pass'|'fail'|'busy', exitCode, rows, failures, improved, budgets }, where `budgets` is the
 * tightened copy when opts.ratchet is set and something improved (otherwise the input, untouched).
 */
export function evaluate(summary, budgets, opts = {}) {
  const guard = Number(budgets?.machine?.maxOtherLoadFraction ?? 0.25);
  const rows = []; const failures = []; const improved = [];
  const out = (status, extra = {}) => ({ status, exitCode: status === 'pass' ? EXIT.PASS : status === 'busy' ? EXIT.NOT_SCORED : EXIT.FAIL, rows, failures, improved, budgets, ...extra });

  // A capture that did not finish is a failure whatever the machine was doing.
  if (!summary.ok) { failures.push(`capture did not finish: ${summary.failed || 'report.ok is not true'}`); return out('fail'); }
  if (!summary.hasAnalysis) { failures.push(`capture has no analysis: ${summary.analysisError || 'report.analysis is missing'}`); return out('fail'); }

  // Machine-load guard, before any line is scored: a busy host neither fails a build nor ratchets one.
  if (summary.otherLoadFraction === null || summary.otherLoadFraction > guard) {
    return out('busy', { reason: summary.otherLoadFraction === null
      ? 'machine busy — not scored (the capture did not record other load on the machine)'
      : `machine busy — not scored (other programs used ${Math.round(summary.otherLoadFraction * 100)}% of the machine during the capture; the limit is ${Math.round(guard * 100)}%)` });
  }

  // The capture has to be the reference scene, or its numbers are not comparable.
  const scene = budgets.scene || {};
  if (scene.capture && summary.capture !== scene.capture) failures.push(`not the reference scene: capture is "${summary.capture}", the budgets are for "${scene.capture}"`);
  if (scene.startRound != null && summary.startRound !== scene.startRound) failures.push(`not the reference scene: started at round ${show(summary.startRound)}, the budgets are for round ${scene.startRound}`);
  if (scene.arenaId != null && summary.arenaId !== scene.arenaId) failures.push(`not the reference scene: arena ${show(summary.arenaId)}, the budgets are for ${scene.arenaId}`);
  if (scene.minLiveSeconds != null && !(summary.liveSeconds >= scene.minLiveSeconds)) failures.push(`flight too short to score: ${show(summary.liveSeconds)} s of clean flight, needs ${scene.minLiveSeconds} s`);

  // The fight itself is part of the reference scene. A capture whose hostile count falls outside the
  // pinned band is a different measurement, not a regression: do not score it and do not ratchet from it.
  const shipBand = scene.shipsInWindow;
  if (shipBand && (shipBand.min != null || shipBand.max != null)) {
    const min = num(shipBand.min); const max = num(shipBand.max); const ships = num(summary.shipsInWindow);
    if (ships === null || (min !== null && ships < min) || (max !== null && ships > max)) {
      return out('busy', { reason: `reference fight not pinned — not scored (ships in the fixed sim window ${show(ships)}, pinned band ${show(min)}–${show(max)})` });
    }
  }

  const known = new Set(LINES.map((l) => l.name));
  for (const name of Object.keys(budgets.lines || {})) if (!known.has(name)) failures.push(`${name}: the budgets file has a line this check cannot read`);

  for (const line of LINES) {
    const b = budgets.lines?.[line.name]; const measured = summary.values[line.name];
    const row = { name: line.name, unit: line.unit, direction: b?.direction ?? null, budget: b?.budget ?? null, tolerance: null, measured, pass: false, improved: false, shipsInWindow: summary.shipsInWindow ?? null };
    rows.push(row);
    if (!b) { failures.push(`${line.name}: no budget set (measured ${show(measured)})`); continue; }
    if (measured === null || measured === undefined) { failures.push(`${line.name}: budget ${show(b.budget)}, measured missing — the capture did not report it`); continue; }
    if (b.direction === 'single') {
      // One value for the whole fight. A null budget accepts any single value; a set budget also pins which one.
      const one = Array.isArray(measured) && measured.length === 1;
      row.pass = one && (b.budget === null || b.budget === undefined || measured[0] === b.budget);
      if (!row.pass) failures.push(`${line.name}: budget one value${b.budget != null ? ` (${b.budget})` : ''}, measured ${show(measured)}`);
      continue;
    }
    if (b.direction === 'exact') {
      row.pass = measured === b.budget;
      if (!row.pass) failures.push(`${line.name}: budget exactly ${show(b.budget)}, measured ${show(measured)}`);
      continue;
    }
    const tol = tolOf(b); row.tolerance = round(tol);
    if (b.direction === 'lower') {
      row.pass = measured <= b.budget + tol; row.improved = measured < b.budget - tol;
      if (!row.pass) failures.push(`${line.name}: budget ${show(b.budget)} ${line.unit} or lower (+${round(tol)} noise allowance), measured ${show(measured)}`);
    } else if (b.direction === 'higher') {
      row.pass = measured >= b.budget - tol; row.improved = measured > b.budget + tol;
      if (!row.pass) failures.push(`${line.name}: budget ${show(b.budget)} ${line.unit} or higher (-${round(tol)} noise allowance), measured ${show(measured)}`);
    } else if (b.direction === 'near') {
      // A target, not a ratchet: drifting either way is a regression (mirror age: later = latency, earlier = a
      // frozen mirror-paced layer). Never "improved", so it never ratchets.
      row.pass = Math.abs(measured - b.budget) <= tol;
      if (!row.pass) failures.push(`${line.name}: budget ${show(b.budget)} ${line.unit} ± ${round(tol)}, measured ${show(measured)}`);
    } else {
      failures.push(`${line.name}: the budgets file gives an unknown direction "${b.direction}"`);
    }
    if (row.pass && row.improved) improved.push({ name: line.name, from: b.budget, to: measured });
  }

  if (failures.length) return out('fail');

  // Ratchet: only on a full pass, only the lines that beat their budget by more than the noise allowance, and only
  // ever toward better. Exact and single-value lines are rules, not measurements; they never move.
  if (opts.ratchet && improved.length) {
    const next = JSON.parse(JSON.stringify(budgets));
    for (const i of improved) {
      const b = next.lines[i.name];
      const tighter = b.direction === 'lower' ? i.to < b.budget : i.to > b.budget;
      if (!tighter) continue;
      b.budget = i.to;
      b.setFrom = opts.captureLabel || b.setFrom || null;
      b.setCommit = summary.commit || null;
    }
    return out('pass', { budgets: next, ratcheted: true });
  }
  return out('pass');
}

// ------------------------------------------------------------------ command line

function parseArgs(list) {
  const a = {};
  for (const s of list) { const m = /^--([^=]+)(?:=(.*))?$/.exec(s); if (m) a[m[1]] = m[2] === undefined ? true : m[2]; }
  return a;
}

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

// MEASURE-SPLIT-1 (report lines only): the two probe summary lines, mirrored
// here so the gate output ranks the split and the slow applies without a new
// budget line. Prints on every outcome (pass, fail, or busy); missing
// analysis (an older capture) prints n/a.
export function printMeasureLines(report) {
  const A = report && report.analysis;
  const R = A && A.renderSplit;
  if (R) {
    const f = (x) => (x == null ? 'n/a' : String(x));
    console.log(`  ${'render-split'.padEnd(30)} ${`prepare ${f(R.prepare && R.prepare.p50)}/${f(R.prepare && R.prepare.p95)} draw ${f(R.draw && R.draw.p50)}/${f(R.draw && R.draw.p95)} post ${f(R.post && R.post.p50)}/${f(R.post && R.post.p95)} resid ${f(R.sumResidual && R.sumResidual.p95)}ms`.padStart(9)}   measurement only (no budget)`);
  } else {
    console.log(`  ${'render-split'.padEnd(30)} ${'n/a'.padStart(9)}   measurement only (no budget)`);
  }
  const S = A && A.slowApply;
  if (S) {
    const types = (S.topTypes || []).map((x) => `${x.type} x${x.count} worst ${x.worstMs}ms`).join(', ') || 'none';
    const max = S.maxMs == null ? 'n/a' : (+S.maxMs).toFixed(1);
    // The owner first: the counts in `top` are what the slow reply carried, not what cost the time.
    const owner = (S.owners || [])[0];
    const ownerText = owner ? `owner ${owner.listener} ${owner.listenerMs}ms of ${owner.applyMs}ms (${owner.mode || '?'}); ` : '';
    console.log(`  ${'slow-applies'.padEnd(30)} ${`${S.slowApplies} ring (max ${max}ms) ${ownerText}top: ${types}`.padStart(9)}   measurement only (no budget)`);
  } else {
    console.log(`  ${'slow-applies'.padEnd(30)} ${'n/a'.padStart(9)}   measurement only (no budget)`);
  }
}

function runFreshCapture(scene) {
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const out = path.join(ROOT, '.devshots', 'perf', `check-backend-${stamp}`);
  const probeArgs = Array.isArray(scene?.probeArgs) && scene.probeArgs.length ? scene.probeArgs : ['--capture=swarm', '--start-round=6', '--max-min=3'];
  console.log(`[check:backend] reference capture -> ${rel(out)} (waits for the game lock, then about eight minutes)`);
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'fleet', 'game-lock.mjs'), 'run', '--',
    process.execPath, path.join(ROOT, 'scripts', 'probe-owner-baseline.mjs'), ...probeArgs, `--out=${out}`], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, SF_LOCK_NO_JOB: process.env.SF_LOCK_NO_JOB || '1' } });
  if (res.error) console.log(`[check:backend] the capture could not start: ${res.error.message}`);
  return out;
}

function main() {
  const argv = parseArgs(process.argv.slice(2));
  const budgetsPath = argv.budgets ? path.resolve(String(argv.budgets)) : BUDGETS_PATH;
  if (!existsSync(budgetsPath)) { console.log(`check:backend FAIL: no budgets file at ${rel(budgetsPath)}`); return EXIT.FAIL; }
  const budgets = JSON.parse(readFileSync(budgetsPath, 'utf8'));
  const started = Date.now();
  const dir = argv.capture && argv.capture !== true ? path.resolve(String(argv.capture)) : runFreshCapture(budgets.scene);
  const reportPath = path.join(dir, 'report.json');
  if (!existsSync(reportPath)) { console.log(`check:backend FAIL: the capture left no report at ${rel(reportPath)}`); return EXIT.FAIL; }
  // MEASURE-SPLIT-1 (report lines only): keep the report for the two
  // measurement lines below. Scoring is unchanged.
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const summary = extract(report);
  const result = evaluate(summary, budgets, { ratchet: argv.ratchet === true, captureLabel: rel(dir) });

  // The machine-readable summary of this capture, beside the probe's own files.
  try {
    writeFileSync(path.join(dir, 'summary.json'), `${JSON.stringify({ schema: 'spaceface.backendSummary.v1', capture: rel(dir), ...summary,
      check: { status: result.status, failures: result.failures, improved: result.improved, reason: result.reason || null, budgets: rel(budgetsPath) } }, null, 1)}\n`);
  } catch (_) { /* a read-only capture folder still gets scored */ }

  console.log(`check:backend  ${rel(dir)}  commit ${summary.commit ?? '?'} (+${summary.dirtyTrackedFiles ?? '?'} files modified)  ships-in-window ${show(summary.shipsInWindow)}  ships ${show(summary.shipsSeen)}  flight ${show(summary.liveSeconds)} s  other load ${show(summary.otherLoadFraction)}`);
  printMeasureLines(report);
  if (result.status === 'busy') { console.log(result.reason); return result.exitCode; }
  for (const row of result.rows) {
    const want = row.direction === 'exact' ? `= ${show(row.budget)}` : row.direction === 'single' ? `one value${row.budget != null ? ` (${row.budget})` : ''}`
      : `${row.direction === 'lower' ? '<=' : '>='} ${show(row.budget)}${row.tolerance ? ` (noise ${row.tolerance})` : ''}`;
    console.log(`  ${row.pass ? (row.improved ? 'better' : 'ok    ') : 'WORSE '}  ${row.name.padEnd(30)} ${show(row.measured).padStart(9)}   budget ${want}   ships-in-window ${show(row.shipsInWindow)}`);
  }
  if (result.status === 'fail') {
    console.log(`check:backend FAIL — ${result.failures.length} budget${result.failures.length === 1 ? '' : 's'} broken:`);
    for (const f of result.failures) console.log(`  ${f}`);
    return result.exitCode;
  }
  if (result.ratcheted) {
    writeFileSync(budgetsPath, `${JSON.stringify(result.budgets, null, 2)}\n`);
    console.log(`check:backend PASS — budgets tightened in ${rel(budgetsPath)}:`);
    for (const i of result.improved) console.log(`  ${i.name}: ${i.from} -> ${i.to}`);
  } else if (result.improved.length) {
    console.log(`check:backend PASS — ${result.improved.length} line${result.improved.length === 1 ? '' : 's'} beat the budget (${result.improved.map((i) => i.name).join(', ')}); run with --ratchet to lock that in`);
  } else {
    console.log('check:backend PASS');
  }
  if (!argv.capture) console.log(`[check:backend] took ${Math.round((Date.now() - started) / 1000)} s`);
  return result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main();
