// CX-080 — frame time and load time, read from the perf evidence the project already records.
//
// `scripts/check-smooth.mjs` boots the real route, measures presented frame time and load, and
// appends one JSON line per run to `.devshots/smooth/history.jsonl`. That is the one owner of this
// measurement; the scoreboard reads it instead of building a second frame timer. A fresh sample
// comes from running that tool (it is the project's own command), and the scoreboard then reads it.
//
// The noise band for these numbers is the spread of the last three recorded runs on the same route
// — the plan's "three repeated runs" — not a number invented here. Deterministic bot metrics carry
// a band of 0 and say why.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, gitCommitsSince, round } from '../util.mjs';

const HISTORY = join(ROOT, '.devshots', 'smooth', 'history.jsonl');
const DEFAULT_ROUTE = 'swarm-r6';
const DEFAULT_AGE_DAYS = 21;

function ageDays(at, now) {
  const t = Date.parse(at || '');
  if (!Number.isFinite(t)) return null;
  return round((now - t) / 86_400_000, 2);
}

function validEntry(entry) {
  return entry && entry.ok !== false && entry.asis
    && entry.asis.p95 != null && entry.asis.p99 != null
    && Number.isFinite(Number(entry.asis.p95)) && Number.isFinite(Number(entry.asis.p99));
}

// Pure so the variance rule is testable without the history file.
export function summarizePerfHistory(entries = [], { route = DEFAULT_ROUTE, now = Date.now() } = {}) {
  const all = entries.filter(validEntry);
  if (!all.length) return { available: false, reason: 'no recorded smooth run with frame times' };
  const onRoute = all.filter((e) => String(e.route || '') === route);
  const pool = onRoute.length ? onRoute : all.filter((e) => String(e.route || '').startsWith('swarm'));
  if (!pool.length) return { available: false, reason: `no recorded ${route} or swarm smooth run` };
  const recent = pool.slice(-3);
  const latest = recent[recent.length - 1];
  const p95s = recent.map((e) => Number(e.asis.p95)).filter(Number.isFinite);
  const p99s = recent.map((e) => Number(e.asis.p99)).filter(Number.isFinite);
  const loads = recent.map((e) => (e.loadS == null ? null : Number(e.loadS))).filter(Number.isFinite);
  const band = (xs) => (xs.length >= 3 ? round(Math.max(...xs) - Math.min(...xs), 1) : null);
  const p95 = Number(latest.asis.p95);
  const p99 = Number(latest.asis.p99);
  const loadS = latest.loadS == null ? NaN : Number(latest.loadS);
  return {
    available: true,
    values: {
      frameP95Ms: Number.isFinite(p95) ? round(p95, 1) : null,
      frameP99Ms: Number.isFinite(p99) ? round(p99, 1) : null,
      loadSeconds: Number.isFinite(loadS) ? round(loadS, 1) : null,
    },
    noise: {
      frameP95Ms: band(p95s),
      frameP99Ms: band(p99s),
      loadSeconds: band(loads),
      runs: recent.length,
      values: {
        frameP95Ms: p95s,
        frameP99Ms: p99s,
        loadSeconds: loads,
      },
      basis: recent.length >= 3
        ? `spread (max - min) of the last ${recent.length} recorded runs on ${latest.route}`
        : `only ${recent.length} recorded run(s) on ${latest.route}; band unmeasured`,
    },
    source: {
      route: latest.route,
      at: latest.at || null,
      commit: latest.commit || null,
      dirty: latest.dirty ?? null,
      evidence: latest.evidence || null,
      ageCommits: gitCommitsSince(latest.commit),
      ageDays: ageDays(latest.at, now),
      fellBackFrom: onRoute.length ? null : route,
    },
  };
}

export function collectPerf({ route = DEFAULT_ROUTE, maxAgeDays = DEFAULT_AGE_DAYS, now = Date.now() } = {}) {
  if (!existsSync(HISTORY)) {
    return { available: false, reason: `no ${HISTORY.replace(ROOT, '').replaceAll('\\', '/')} yet` };
  }
  const lines = readFileSync(HISTORY, 'utf8').split(/\r?\n/).filter(Boolean);
  const entries = [];
  for (const line of lines) {
    try { entries.push(JSON.parse(line)); } catch { /* one bad line must not hide the rest */ }
  }
  const summary = summarizePerfHistory(entries, { route, now });
  if (!summary.available) return summary;
  const age = summary.source.ageDays;
  summary.stale = Number.isFinite(age) && age > maxAgeDays;
  summary.note = summary.stale
    ? `latest recorded ${summary.source.route} run is ${age} days old; run npm run check:smooth to refresh it`
    : null;
  return summary;
}
