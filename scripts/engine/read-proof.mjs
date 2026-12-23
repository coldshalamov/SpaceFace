#!/usr/bin/env node
// Wave-proof reader: prints the one `proof` record every player session writes with its
// hitch ring (src/core/hitchRecorder.js, on visibilitychange/beforeunload/pagehide).
//   node scripts/engine/read-proof.mjs <hitch-ring.json>   (a saved session log)
//   node scripts/engine/read-proof.mjs <proof.json>        (an extracted proof record)
//   node scripts/engine/read-proof.mjs                     (newest ring log in the player save dir)
//   node scripts/engine/read-proof.mjs --compare <before.json> <after.json>
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listHitchReports } from '../read-hitch-report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WAVE_PROOF_SCHEMA = 'spaceface.waveProof.v1';

const DRAW_MISS_KEYS = ['popIn', 'overflow', 'lateBuild', 'lateCompile', 'hiddenAgain'];
const GPU_WORST_KEYS = ['gpuShadowMs', 'gpuWorldMs', 'gpuAoMs', 'gpuAtmoMs', 'gpuBloomMs', 'gpuCompositeMs', 'gpuTotalMs'];

function num(value, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function drawMissesOf(proof) {
  const misses = proof && proof.drawMisses;
  if (!misses || typeof misses !== 'object') return null;
  const out = {};
  for (const key of DRAW_MISS_KEYS) {
    const value = misses[key];
    out[key] = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : null;
  }
  return out;
}

// The goals a packaged session is read against: the `packaged` block beside the capture budgets,
// each held to a lane's p95. No file or no block only means no goal is printed.
function packagedGoals() {
  try {
    const budgets = JSON.parse(readFileSync(path.join(ROOT, 'design', 'overhaul', 'backend-budgets.json'), 'utf8'));
    return budgets.packaged && typeof budgets.packaged === 'object' ? budgets.packaged : {};
  } catch (_) {
    return {};
  }
}

const amount = (value) => String(Math.round(value * 10) / 10);

function goalText(p95, goal) {
  if (!Number.isFinite(p95)) return `goal ${amount(goal)}, not recorded`;
  return p95 > goal ? `goal ${amount(goal)}, over by ${amount(p95 - goal)}` : `goal ${amount(goal)}, met`;
}

function launchLine(row) {
  const gap = Number.isFinite(row?.firstTwentyGapMs)
    ? `longest gap in the first 20 s ${num(row.firstTwentyGapMs)} ms` : 'flight too short';
  const choosing = row?.choosingMs > 0
    ? ` (${num(row.choosingMs / 1000, 1)} s of it in the armory)` : '';
  return `${row?.again ? 'again' : 'launch'}  ${row?.door || 'unknown'}`
    + `  press to control ${num(row?.pressToControlMs / 1000, 1)} s${choosing}  ${gap}`;
}

/**
 * The proof record of a session log (or the record itself). Falls back to deriving one
 * from a ring report's own counters/spans so a log written before the proof field still
 * reads; such a fallback has no draw misses and says so by their absence.
 */
export function extractWaveProof(input) {
  if (!input || typeof input !== 'object') throw new Error('not a SpaceFace session log (expected an object)');
  if (input.proof && typeof input.proof === 'object') return input.proof;
  if (input.schema === WAVE_PROOF_SCHEMA) return input;
  if (input.schema === 'spaceface.hitchRing.v1') {
    return {
      schema: WAVE_PROOF_SCHEMA,
      sessionId: input.sessionId ?? null,
      startedAtIso: input.startedAtIso ?? null,
      writtenAtIso: input.writtenAtIso ?? null,
      reason: input.reason ?? null,
      sessionSeconds: input.sessionSeconds,
      frames: input.frames,
      meanFps: input.meanFps,
      framesOver25ms: input.framesOver25ms,
      worstMs: input.worstMs,
      gpu: input.gpu,
      classCounts: input.classCounts && typeof input.classCounts === 'object' ? input.classCounts : {},
      drawMisses: drawMissesOf(input),
      bootSpans: Array.isArray(input.boot?.spans) ? input.boot.spans : [],
      loadTimeouts: Array.isArray(input.boot?.timedOutStages) ? input.boot.timedOutStages : [],
    };
  }
  throw new Error('not a SpaceFace session log (no proof record and not a hitch-ring report)');
}

export function formatWaveProof(input, { file = null, before = null, beforeFile = null } = {}) {
  const proof = extractWaveProof(input);
  const baseline = before ? extractWaveProof(before) : null;
  const metric = (value, previous, digits = 0, overflowAt = Infinity) => {
    const current = num(value, digits);
    if (Number.isFinite(value) && value >= overflowAt) return `≥${current}`;
    if (!Number.isFinite(value) || !Number.isFinite(previous) || previous >= overflowAt) return current;
    const delta = value - previous;
    return `${current} (${delta < 0 ? '' : '+'}${num(delta, digits)})`;
  };
  const classes = proof.classCounts && typeof proof.classCounts === 'object' ? proof.classCounts : {};
  const classText = Object.entries(classes)
    .map(([name, count]) => `${name}=${metric(count, baseline?.classCounts?.[name])}`)
    .join(' ');
  const misses = drawMissesOf(proof);
  const baselineMisses = drawMissesOf(baseline);
  const spans = Array.isArray(proof.bootSpans) ? proof.bootSpans : [];
  const lines = [];
  lines.push(`Wave proof${file ? `: ${file}` : ''}`);
  if (baseline) lines.push(`Compared with ${beforeFile || baseline.sessionId || 'baseline'} (change in parentheses)`);
  lines.push(
    `session ${proof.sessionId || 'unknown'}  started ${proof.startedAtIso || 'unknown'}`
    + `  written ${proof.writtenAtIso || 'unknown'}  reason ${proof.reason || 'unknown'}`,
  );
  const header = `preset=${proof.presetId || '—'}  frameCap=${num(proof.frameCap)} Hz`;
  lines.push(baseline
    ? `${header}  (baseline preset=${baseline.presetId || '—'} frameCap=${num(baseline.frameCap)} Hz)`
    : header);
  lines.push(
    `frames ${metric(proof.frames, baseline?.frames)}  over25ms ${metric(proof.framesOver25ms, baseline?.framesOver25ms)}`
    + `  worst hitch ${metric(proof.worstMs, baseline?.worstMs, 1)}ms  sessionSeconds ${num(proof.sessionSeconds, 1)}`,
  );
  const frame = proof.frameTime;
  const oldFrame = baseline?.frameTime;
  const overflowAt = Array.isArray(frame?.bins) ? (frame.bins.length - 2) * frame.binWidthMs : Infinity;
  const frameMetric = (key) => metric(frame?.[key], oldFrame?.[key], 1, overflowAt);
  lines.push(`frame time (ms): p50=${frameMetric('p50Ms')}  p95=${frameMetric('p95Ms')}  p99=${frameMetric('p99Ms')}`);
  if (Array.isArray(frame?.bins) && Number.isFinite(frame.binWidthMs)) {
    const oldBins = oldFrame?.binWidthMs === frame.binWidthMs && oldFrame.bins?.length === frame.bins.length
      ? oldFrame.bins : null;
    const bins = [];
    for (let i = 0; i < frame.bins.length; i++) {
      if (!frame.bins[i] && !oldBins?.[i]) continue;
      const label = i === frame.bins.length - 1
        ? `>${(i - 1) * frame.binWidthMs}` : String(i * frame.binWidthMs);
      bins.push(`${label}=${metric(frame.bins[i], oldBins?.[i])}`);
    }
    lines.push(`frame histogram (ms bin upper bounds, overflow last): ${bins.join(' ') || '(empty)'}`);
  }
  lines.push('CPU lanes and draw counters:');
  const goals = packagedGoals();
  let furthest = null, scored = 0;
  for (const [key, lane] of Object.entries(proof.cpuLanes || {})) {
    const previous = baseline?.cpuLanes?.[key];
    const digits = key.endsWith('Ms') ? 2 : 0;
    const goal = goals[key];
    let verdict = '';
    if (goal > 0) {
      verdict = `  ${goalText(lane.p95, goal)}`;
      if (Number.isFinite(lane.p95)) {
        scored++;
        const share = (lane.p95 - goal) / goal;
        if (share > 0 && (!furthest || share > furthest.share)) furthest = { key, share };
      }
    }
    lines.push(`  ${key}  p50=${metric(lane.p50, previous?.p50, digits)}  p95=${metric(lane.p95, previous?.p95, digits)}  max=${metric(lane.max, previous?.max, digits)}${verdict}`);
  }
  if (!proof.cpuLanes) lines.push('  (not recorded)');
  else {
    for (const key of Object.keys(goals)) {
      if (!proof.cpuLanes[key]) lines.push(`  ${key}  not recorded`);
    }
    if (scored) {
      lines.push(`Furthest from its goal: ${furthest ? furthest.key : 'none, every recorded goal is met'}`);
    }
  }
  if (!Array.isArray(proof.launches)) lines.push('launches: not recorded');
  else if (!proof.launches.length) lines.push('launches: none reached control');
  else for (const row of proof.launches) lines.push(launchLine(row));
  const gpu = proof.gpu ?? input.gpu;
  const gpuMs = (value, previous) => value >= 0 ? metric(value, previous >= 0 ? previous : null, 2) : '—';
  lines.push(gpu ? `GPU timers ${gpu.status}  vendor tier ${gpu.vendorTier ?? '—'}` : 'GPU timers (not recorded)');
  for (const [group, pass] of Object.entries(gpu?.passes ?? {})) {
    const previous = baseline?.gpu?.passes?.[group];
    lines.push(`  ${group} (ms)  avg=${gpuMs(pass.avg, previous?.avg)}  max=${gpuMs(pass.max, previous?.max)}  samples=${metric(pass.samples, previous?.samples)}`);
  }
  const worst = input.worst?.[0];
  if (worst && Number.isFinite(worst.gpuTotalMs)) {
    const split = GPU_WORST_KEYS.map((key) => `${key}=${gpuMs(worst[key])}`).join('  ');
    lines.push(`  worst frame  ${split}`);
    lines.push(`  draws=${num(worst.drawCalls)}  triangles=${num(worst.triangles)}k  programs=${num(worst.programs)}`);
  }
  lines.push(`worldPace (worst 10 s): ${metric(proof.worldPace, baseline?.worldPace, 3)}  ticks/s=${metric(proof.worldTicksPerSecond, baseline?.worldTicksPerSecond, 2)}`);
  for (const key of ['simStepP99Ms', 'wakeLateP99Ms', 'inputToPhotonP95Ms']) {
    lines.push(`${key}: ${metric(proof[key], baseline?.[key], 2)}`);
  }
  lines.push(`autosaveMainMs (max per callback interval): ${metric(proof.autosaveMainMs, baseline?.autosaveMainMs, 2)}`);
  lines.push(`hitch classes: ${classText || '(none)'}`);
  lines.push(misses
    ? `drawMisses: ${DRAW_MISS_KEYS.map((key) => `${key}=${metric(misses[key], baselineMisses?.[key])}`).join(' ')}`
    : 'drawMisses: not recorded (renderer counters absent this session)');
  for (const row of proof.lateLinks || []) {
    lines.push(`built late  +${num(row.atMs / 1000, 1)} s  round ${row.round ?? '—'}  ${row.label}`);
  }
  for (const row of proof.longGaps || []) {
    lines.push(`long gap  ${row.ms} ms at ${num(row.atMs / 1000, 1)} s  round ${row.round ?? '—'}  page busy ${row.busyMs} ms${row.script ? ` (${row.script} ${row.scriptMs} ms)` : ''}`
      + `  sent ${num(row.uploadBytes / 1048576, 2)} MB  shaders ${row.links}, last ${row.lastLink ? `${row.lastLink} ${row.lastLinkAgoMs} ms before` : 'none'}`
      + `  simulation step ${row.simStepMs} ms, stalled ${row.simStallMs} ms`);
  }
  lines.push('boot stages:');
  if (!spans.length) lines.push('  (none recorded)');
  else {
    for (const span of spans) {
      const ms = Number.isFinite(span?.ms) ? `${span.ms}ms` : 'still open';
      lines.push(`  ${span?.name || 'unknown'} (${span?.kind || 'compute'}): ${ms}`);
    }
  }
  const timeouts = Array.isArray(proof.loadTimeouts) ? proof.loadTimeouts : [];
  if (timeouts.length) {
    const describe = (row) => {
      const pending = row?.pending == null ? ''
        : `, ${typeof row.pending === 'object' ? JSON.stringify(row.pending) : row.pending} pending`;
      return `${row?.stage || 'unknown'}(${Number.isFinite(row?.ms) ? `${row.ms}ms` : '?'}${pending})`;
    };
    lines.push(`load-stage timeouts: ${timeouts.map(describe).join(' ')}`);
  }
  return lines.join('\n');
}

/** Newest hitch-ring log in the player save dir that carries a readable proof. */
export function findLatestProofFile(dir) {
  const rows = listHitchReports(dir)
    .filter((row) => /^hitch-ring-.*\.json$/i.test(row.name))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const row of rows) {
    try {
      const report = JSON.parse(readFileSync(row.path, 'utf8'));
      extractWaveProof(report);
      return row.path;
    } catch (_) { /* a torn or foreign log never hides an older readable one */ }
  }
  return null;
}

function usage() {
  return 'Usage: node scripts/engine/read-proof.mjs [hitch-ring.json | proof.json]\n'
    + '       node scripts/engine/read-proof.mjs --compare before.json after.json';
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const args = process.argv.slice(2);
    const compare = args[0] === '--compare';
    if (compare ? args.length !== 3 : args.length > 1) throw new Error('expected one session log or two with --compare');
    const beforeFile = compare ? path.resolve(ROOT, args[1]) : null;
    const arg = compare ? args[2] : args[0];
    const file = arg ? path.resolve(ROOT, arg) : findLatestProofFile();
    if (!file) throw new Error('no hitch-ring session log with a proof record found in the player save dir');
    for (const input of compare ? [beforeFile, file] : [file]) {
      if (!existsSync(input)) throw new Error(`file not found: ${input}`);
    }
    const before = compare ? JSON.parse(readFileSync(beforeFile, 'utf8')) : null;
    const report = JSON.parse(readFileSync(file, 'utf8'));
    console.log(formatWaveProof(report, { file, before, beforeFile }));
    const misses = extractWaveProof(report).drawMisses;
    if (misses?.lateCompile > 0 || misses?.popIn > 0) {
      console.error('FAIL: session recorded a late compile or pop-in');
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`${usage()}\n\n${error && error.message || error}`);
    process.exitCode = 1;
  }
}
