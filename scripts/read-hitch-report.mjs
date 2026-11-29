#!/usr/bin/env node
// Plain-language reader for HITCH-RECORDER-1 reports.
//   node scripts/read-hitch-report.mjs <hitch-report.json>
//   node scripts/read-hitch-report.mjs            (lists reports in the player save dir)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function playerHitchDir(env = process.env) {
  const { resolvePlayerSaveDir } = require('./lib/playerSaveStore.cjs');
  return path.join(resolvePlayerSaveDir(env), 'hitch-reports');
}

export function listHitchReports(dir = playerHitchDir()) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^hitch-.*\.json$/i.test(name))
    .sort()
    .map((name) => {
      const file = path.join(dir, name);
      const stat = statSync(file);
      return { name, path: file, bytes: stat.size, mtimeMs: stat.mtimeMs };
    });
}

function ms(value, digits = 1) {
  return Number.isFinite(value) ? `${value.toFixed(digits)}ms` : '—';
}
function num(value, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}
function col(trace, name) {
  return Array.isArray(trace?.columns?.[name]) ? trace.columns[name] : [];
}
function at(column, index) {
  return Number.isFinite(column[index]) ? column[index] : 0;
}
function median(values) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  return list.length ? list[Math.floor((list.length - 1) / 2)] : 0;
}
function deltaText(now, before) {
  const delta = now - before;
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}ms`;
}
function eventLine(event, worstWallMs) {
  const t = Number.isFinite(event.wallMs) ? event.wallMs : 0;
  const rel = (t - worstWallMs) / 1000;
  const pieces = [`${rel >= 0 ? '+' : ''}${rel.toFixed(2)}s`, event.kind || 'event'];
  for (const [key, value] of Object.entries(event)) {
    if (['wallMs', 'wallEpochMs', 'kind', 'scripts'].includes(key) || value == null) continue;
    if (typeof value === 'number') pieces.push(`${key}=${Number.isFinite(value) ? +value.toFixed(2) : value}`);
    else if (typeof value === 'string' || typeof value === 'boolean') pieces.push(`${key}=${value}`);
  }
  if (Array.isArray(event.scripts) && event.scripts.length) {
    const script = event.scripts[0];
    pieces.push(`script=${script.invoker || script.sourceURL || 'unknown'} ${ms(script.duration || 0)}`);
  }
  return `  ${pieces.join('  ')}`;
}

export function normalizeHitchReport(report) {
  if (report && report.frameTruth && report.frameTruth.columns) return report;
  if (report && report.columns) {
    return {
      schema: 'spaceface.hitchReport.v1',
      capturedAtIso: null,
      reason: 'frame-truth-export',
      trigger: null,
      recorderCost: null,
      frameTruth: report,
    };
  }
  throw new Error('not a SpaceFace hitch report (missing frame truth columns)');
}

export function summarizeHitchReport(input) {
  const report = normalizeHitchReport(input);
  const trace = report.frameTruth;
  const wall = col(trace, 'wallMs');
  const raw = col(trace, 'rawFrameDtMs');
  const callback = col(trace, 'callbackMs');
  const frameCount = Math.min(wall.length, raw.length || wall.length);
  if (!frameCount) throw new Error('hitch report has no frame rows');
  let worst = 0;
  let worstValue = -1;
  for (let i = 0; i < frameCount; i++) {
    const value = Math.max(at(raw, i), at(callback, i));
    if (value > worstValue) { worstValue = value; worst = i; }
  }
  const worstWallMs = at(wall, worst);
  const beforeStart = worstWallMs - 2000;
  const before = [];
  for (let i = 0; i < worst; i++) if (at(wall, i) >= beforeStart) before.push(i);
  const columns = {
    raw: col(trace, 'rawFrameDtMs'), callback: col(trace, 'callbackMs'), present: col(trace, 'presentMs'),
    render: col(trace, 'renderMs'), ui: col(trace, 'uiMs'), vfx: col(trace, 'vfxMs'), feel: col(trace, 'feelMs'),
    steps: col(trace, 'steps'), simTime: col(trace, 'simTimeS'), tick: col(trace, 'tick'),
    entities: col(trace, 'entityCount'), ships: col(trace, 'shipCount'), spawns: col(trace, 'spawnsPerSec'),
    kills: col(trace, 'killsPerSec'), draws: col(trace, 'drawCalls'), programs: col(trace, 'programCount'),
    heap: col(trace, 'heapMB'), hostMemory: col(trace, 'hostMemoryMB'), replyAge: col(trace, 'replyAgeMs'),
    workerWork: col(trace, 'workerWorkMs'), presentedTime: col(trace, 'presentedTimeS'), cost: col(trace, 'recorderCostMs'),
  };
  const value = (name, i = worst) => at(columns[name], i);
  const medians = {};
  for (const name of ['raw', 'callback', 'present', 'render', 'ui', 'vfx', 'feel', 'steps', 'draws', 'heap', 'workerWork']) {
    medians[name] = median(before.map((i) => at(columns[name], i)));
  }
  const events = (Array.isArray(trace.events) ? trace.events : [])
    .filter((event) => Number.isFinite(event.wallMs) && event.wallMs >= beforeStart && event.wallMs <= worstWallMs + 1)
    .sort((a, b) => a.wallMs - b.wallMs);

  const timeline = [];
  const first = Math.max(0, worst - 120);
  const last = Math.min(frameCount - 1, worst + 30);
  let lastPrinted = -Infinity;
  for (let i = first; i <= last; i++) {
    const t = at(wall, i);
    if (i !== worst && t - lastPrinted < 240) continue;
    lastPrinted = t;
    timeline.push({
      relativeS: (t - worstWallMs) / 1000,
      raw: at(raw, i), callback: at(callback, i), render: at(columns.render, i), ui: at(columns.ui, i),
      steps: at(columns.steps, i), entities: at(columns.entities, i), ships: at(columns.ships, i),
      draws: at(columns.draws, i), heap: at(columns.heap, i), hostMemory: at(columns.hostMemory, i),
      worst: i === worst,
    });
  }
  if (!timeline.some((row) => row.worst)) {
    timeline.push({
      relativeS: 0, raw: at(raw, worst), callback: at(callback, worst), render: at(columns.render, worst),
      ui: at(columns.ui, worst), steps: at(columns.steps, worst), entities: at(columns.entities, worst),
      ships: at(columns.ships, worst), draws: at(columns.draws, worst), heap: at(columns.heap, worst),
      hostMemory: at(columns.hostMemory, worst), worst: true,
    });
    timeline.sort((a, b) => a.relativeS - b.relativeS);
  }
  return { report, trace, worst, worstWallMs, worstValue, before, medians, events, columns, timeline, value };
}

export function formatHitchReport(input, { file = null, reportDir = playerHitchDir() } = {}) {
  const s = summarizeHitchReport(input);
  const { report, trace, worst, worstWallMs, worstValue, medians, events, columns, timeline, value } = s;
  const lines = [];
  lines.push(`Hitch report${file ? `: ${file}` : ''}`);
  lines.push(`Captured: ${report.capturedAtIso || trace.exportedAtEpochMs || 'unknown'}  reason: ${report.reason || 'unknown'}`);
  lines.push(`Worst frame: ${ms(worstValue)} at recorder t=${(worstWallMs / 1000).toFixed(2)}s (ring row ${worst + 1} of ${col(trace, 'wallMs').length})`);
  lines.push('');
  lines.push('What grew on the worst frame (vs the prior two seconds):');
  for (const [label, name] of [
    ['frame gap', 'raw'], ['whole callback', 'callback'], ['present total', 'present'], ['render lane', 'render'],
    ['UI lane', 'ui'], ['VFX lane', 'vfx'], ['feel/camera lane', 'feel'], ['worker step cost', 'workerWork'],
  ]) {
    lines.push(`  ${label}: ${ms(value(name))} (${deltaText(value(name), medians[name])} from typical ${ms(medians[name])})`);
  }
  lines.push(`  sim steps: ${num(value('steps'))} (typical ${num(medians.steps, 1)})`);
  lines.push('');
  lines.push('World and GPU counts on the worst frame:');
  lines.push(`  entities ${num(value('entities'))}, ships ${num(value('ships'))}, spawns/s ${num(value('spawns'))}, kills/s ${num(value('kills'))}`);
  lines.push(`  draw calls ${num(value('draws'))}, shader programs ${num(value('programs'))}, sim time ${num(value('simTime'), 2)}s, tick ${num(value('tick'))}`);
  lines.push(`  JS heap ${num(value('heap'), 1)}MB (typical ${num(medians.heap, 1)}MB), host memory ${num(value('hostMemory'), 1)}MB`);
  lines.push(`  worker reply age ${ms(value('replyAge'), 0)}, presented world time ${num(value('presentedTime'), 2)}s`);
  if (report.recorderCost) {
    lines.push('');
    const cost = report.recorderCost;
    lines.push(`Recorder cost: mean ${num(cost.meanMs, 4)}ms, p95 ${num(cost.p95Ms, 4)}ms, max ${num(cost.maxMs, 4)}ms over ${cost.framesMeasured || 0} frames`);
  }
  lines.push('');
  lines.push('Events in the two seconds before the hitch:');
  if (!events.length) lines.push('  (none recorded)');
  else for (const event of events) lines.push(eventLine(event, worstWallMs));
  lines.push('');
  lines.push('Frame timeline around the hitch (usually one row every ~250ms; * is the worst frame):');
  lines.push('  time      frame   callback   render      ui  steps  ents  ships  draws    heap');
  for (const row of timeline) {
    lines.push(`  ${row.relativeS >= 0 ? '+' : ''}${row.relativeS.toFixed(2)}s${row.worst ? '*' : ' '}  ${ms(row.raw).padStart(7)}  ${ms(row.callback).padStart(8)}  ${ms(row.render).padStart(7)}  ${ms(row.ui).padStart(6)}  ${num(row.steps).padStart(5)}  ${num(row.entities).padStart(5)}  ${num(row.ships).padStart(5)}  ${num(row.draws).padStart(5)}  ${num(row.heap, 1).padStart(6)}MB`);
  }
  lines.push('');
  lines.push(`Reports in the player save dir (${reportDir}):`);
  const rows = listHitchReports(reportDir);
  if (!rows.length) lines.push('  (none)');
  else for (const row of rows) lines.push(`  ${row.name}  ${(row.bytes / 1024).toFixed(1)}KiB`);
  return lines.join('\n');
}

function usage() {
  return 'Usage: node scripts/read-hitch-report.mjs <hitch-report.json>\n       node scripts/read-hitch-report.mjs   (list reports in the player save dir)';
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const target = process.argv[2] ? path.resolve(ROOT, process.argv[2]) : null;
    if (!target) {
      const dir = playerHitchDir();
      const rows = listHitchReports(dir);
      console.log(`Reports in the player save dir (${dir}):`);
      if (!rows.length) console.log('  (none)');
      for (const row of rows) console.log(`  ${row.name}  ${(row.bytes / 1024).toFixed(1)}KiB  ${row.path}`);
    } else {
      const report = JSON.parse(readFileSync(target, 'utf8'));
      console.log(formatHitchReport(report, { file: target }));
    }
  } catch (error) {
    console.error(`${usage()}\n\n${error && error.message || error}`);
    process.exitCode = 1;
  }
}
