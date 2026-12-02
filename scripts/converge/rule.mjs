// CX-080 — the merge rule: a change must not lower a scoreboard number by more than its noise band.
//
// Pure comparison lives here so a test can hold the whole rule at once. The scoreboard calls
// `compareScores`, writes the rows into the daily report, and exits non-zero when a number dropped
// without an explanation. An explanation is recorded by id with a reason and printed as EXPLAINED;
// the agent then writes the same reason into its receipt.

import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { METRIC_BY_ID, METRICS } from './metrics.mjs';
import { CONVERGE_DIR, readJson } from './util.mjs';

function isMeasured(metric) {
  return metric?.status === 'measured' && Number.isFinite(metric.value);
}

function metricSource(score, row, source) {
  if (source === 'perf') return score?.perf?.source?.comparisonKey ?? null;
  if (source === 'gate') {
    const scope = row?.detail?.scope;
    return scope ? `${scope}:${row.detail.total}` : null;
  }
  return source;
}

function noiseFor(id, before, metric) {
  const raw = metric ? metric.noiseBand : null;
  const band = raw == null ? NaN : Number(raw);
  if (Number.isFinite(band) && band >= 0) return band;
  const def = METRIC_BY_ID[id];
  // A noisy measurement with no measured band is compared against a 5% floor so a missing band
  // cannot silently make every drop acceptable. Deterministic sources carry a real 0 band.
  if (def && (def.source === 'perf')) return Math.abs(Number(before)) * 0.05;
  return 0;
}

function worse(direction, after, before, band) {
  if (!Number.isFinite(after) || !Number.isFinite(before)) return false;
  return direction === 'higher' ? after < before - band : after > before + band;
}

function better(direction, after, before, band) {
  if (!Number.isFinite(after) || !Number.isFinite(before)) return false;
  return direction === 'higher' ? after > before + band : after < before - band;
}

export function normalizeAllows(allows = {}) {
  const map = new Map();
  const entries = Array.isArray(allows) ? allows : Object.entries(allows).map(([id, reason]) => `${id}:${reason}`);
  for (const raw of entries) {
    const text = String(raw);
    const at = text.indexOf(':');
    if (at < 0) continue;
    const id = text.slice(0, at).trim();
    const reason = text.slice(at + 1).trim();
    if (id && reason) map.set(id, reason);
  }
  return map;
}

export function compareScores(current, baseline, { allows = {} } = {}) {
  const allowMap = normalizeAllows(allows);
  const rows = [];
  if (!baseline) {
    return {
      comparable: false,
      reason: 'no baseline score to compare with',
      rows,
      blocked: false,
      regressions: [],
      explained: [],
      improved: [],
    };
  }
  const currentProfile = current?.panel?.profile || current?.profile || null;
  const baselineProfile = baseline?.panel?.profile || baseline?.profile || null;
  const profileMismatch = currentProfile && baselineProfile && currentProfile !== baselineProfile;
  const currentMetrics = current?.metrics || {};
  const baselineMetrics = baseline?.metrics || {};
  const ids = [...new Set([...Object.keys(baselineMetrics), ...Object.keys(currentMetrics)])];
  for (const id of ids) {
    const def = METRIC_BY_ID[id];
    if (!def) continue;
    const beforeRow = baselineMetrics[id];
    const afterRow = currentMetrics[id];
    const before = isMeasured(beforeRow) ? Number(beforeRow.value) : null;
    const after = isMeasured(afterRow) ? Number(afterRow.value) : null;
    const band = noiseFor(id, before, afterRow || beforeRow);
    const row = {
      id,
      label: def.label,
      unit: def.unit,
      direction: def.direction,
      before,
      after,
      band,
      status: 'ok',
      note: null,
    };
    if (before == null && after == null) row.status = 'unmeasured';
    else if (before == null) row.status = 'new';
    else if (after == null) {
      row.status = allowMap.has(id) ? 'explained' : 'lost';
      row.note = 'measurement disappeared';
      if (allowMap.has(id)) row.note = `${row.note}; explained: ${allowMap.get(id)}`;
    } else if (metricSource(current, afterRow, def.source) == null
      || metricSource(current, afterRow, def.source) !== metricSource(baseline, beforeRow, def.source)) {
      row.status = 'unmatched';
      row.note = 'measurements have different or undocumented capture conditions';
    } else if (worse(def.direction, after, before, band)) {
      if (allowMap.has(id)) {
        row.status = 'explained';
        row.note = allowMap.get(id);
      } else {
        row.status = 'regressed';
        const delta = after - before;
        row.note = `${delta > 0 ? '+' : ''}${roundForTable(delta)} ${def.unit} beyond ±${roundForTable(band)} band`;
      }
    } else if (better(def.direction, after, before, band)) row.status = 'improved';
    rows.push(row);
  }
  const regressions = rows.filter((r) => r.status === 'regressed' || r.status === 'lost');
  const explained = rows.filter((r) => r.status === 'explained');
  const improved = rows.filter((r) => r.status === 'improved');
  const unmatched = rows.some(row => row.status === 'unmatched');
  const blocked = !profileMismatch && regressions.length > 0;
  return {
    comparable: !profileMismatch && !unmatched,
    reason: profileMismatch
      ? `profile changed (${baselineProfile} -> ${currentProfile}); compare like with like before reading a trend`
      : unmatched ? 'gate or hardware evidence is not comparable to the baseline' : null,
    profile: currentProfile,
    baselineProfile,
    rows,
    blocked,
    regressions,
    explained,
    improved,
    baseline: {
      id: baseline.id || null,
      at: baseline.startedAt || baseline.at || null,
      commit: baseline.context?.commit || baseline.commit || null,
    },
  };
}

function roundForTable(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'n/a';
  if (Math.abs(n) >= 100) return String(Math.round(n));
  if (Math.abs(n) >= 10) return String(Math.round(n * 10) / 10);
  return String(Math.round(n * 100) / 100);
}

export function formatComparison(comparison) {
  const lines = [];
  const mark = {
    ok: 'OK', improved: 'UP', regressed: 'DOWN', explained: 'EXPLAINED', new: 'NEW', lost: 'LOST', unmeasured: '-', unmatched: 'UNMATCHED',
  };
  for (const row of comparison.rows) {
    const before = row.before == null ? 'n/a' : `${row.before}${row.unit === '%' ? '%' : ''}`;
    const after = row.after == null ? 'n/a' : `${row.after}${row.unit === '%' ? '%' : ''}`;
    lines.push(`${mark[row.status] || '?'}  ${row.label}: ${before} -> ${after} (±${row.band})${row.note ? ` — ${row.note}` : ''}`);
  }
  if (comparison.reason) lines.push(`NOTE  ${comparison.reason}`);
  return lines.join('\n');
}

// ---- CLI ---------------------------------------------------------------------------------------

function newestScore(excludePath, { profile = null, complete = false } = {}) {
  if (!existsSync(CONVERGE_DIR)) return null;
  const candidates = [];
  for (const name of readdirSync(CONVERGE_DIR)) {
    const path = join(CONVERGE_DIR, name, 'score.json');
    if (!existsSync(path)) continue;
    if (excludePath && path === resolve(excludePath)) continue;
    const score = readJson(path, null);
    if (!score || score.blocked || (complete && score.qualification?.complete !== true)) continue;
    if (profile && (score.panel?.profile || score.profile) !== profile) continue;
    candidates.push({ path, at: score.startedAt || name, score });
  }
  candidates.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return candidates[0] || null;
}

export function parseRuleArgs(argv) {
  const out = { score: null, baseline: 'auto', allow: [], json: false };
  for (const arg of argv) {
    if (arg === '--json') out.json = true;
    else if (arg.startsWith('--score=')) out.score = arg.slice(8);
    else if (arg.startsWith('--baseline=')) out.baseline = arg.slice(11);
    else if (arg.startsWith('--allow=')) out.allow.push(arg.slice(8));
  }
  return out;
}

async function main() {
  const args = parseRuleArgs(process.argv.slice(2));
  if (!args.score) {
    console.error('usage: node scripts/converge/rule.mjs --score=<score.json> [--baseline=<path|auto|none>] [--allow=id:reason]');
    process.exit(2);
  }
  const current = readJson(args.score, null);
  if (!current) {
    console.error(`cannot read score ${args.score}`);
    process.exit(2);
  }
  let baseline = null;
  let baselinePath = null;
  if (args.baseline !== 'none') {
    if (args.baseline === 'auto') {
      const found = newestScore(args.score, {
        profile: current.panel?.profile || current.profile || null,
        complete: current.qualification?.complete === true,
      });
      baseline = found?.score || null;
      baselinePath = found?.path || null;
    } else {
      baseline = readJson(args.baseline, null);
      baselinePath = args.baseline;
    }
  }
  const comparison = compareScores(current, baseline, { allows: args.allow });
  comparison.baselinePath = baselinePath;
  const verdict = current.blocked || comparison.blocked ? 'BLOCKED'
    : current.qualification?.complete !== true ? 'INCOMPLETE' : comparison.comparable ? 'PASS' : 'SKIPPED';
  if (args.json) console.log(JSON.stringify({ ...comparison, verdict, qualification: current.qualification ?? null }, null, 2));
  else {
    console.log(formatComparison(comparison));
    console.log(`RULE ${verdict}${verdict === 'INCOMPLETE' ? ': current evidence is incomplete' : ''}`);
  }
  process.exit(verdict === 'BLOCKED' || verdict === 'INCOMPLETE' ? 1 : 0);
}

const invoked = process.argv[1] && /rule\.mjs$/.test(process.argv[1].replaceAll('\\', '/'));
if (invoked) await main();
