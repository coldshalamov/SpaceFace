// The scoreboard reads check-smooth's stored results. A timing row does not identify
// the renderer: the retained capture's report does. Unqualified captures stay out.

import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROOT, gitCommitsSince, readJson, round } from '../util.mjs';

const SMOOTH = join(ROOT, '.devshots', 'smooth');
const HISTORY = join(SMOOTH, 'history.jsonl');
const DEFAULT_ROUTE = 'swarm-r6';
const DEFAULT_AGE_DAYS = 21;

function ageDays(at, now) {
  const t = Date.parse(at || '');
  return Number.isFinite(t) ? round((now - t) / 86_400_000, 2) : null;
}

function validEntry(entry, route) {
  return entry?.ok === true && entry.route === route && !entry.profiled && !entry.experiment && !entry.loaded
    && Number.isFinite(entry.asis?.p95) && entry.asis.p95 > 0
    && Number.isFinite(entry.asis?.p99) && entry.asis.p99 >= entry.asis.p95;
}

function captureProvenance(entry, report) {
  const timing = report?.modes?.asis?.all;
  const config = report?.config;
  const renderer = config?.gpu?.renderer;
  if (report?.ok !== true || report.profiled || report.traced || report.experiment
    || config?.gpu?.software !== false || typeof renderer !== 'string' || !renderer.trim()
    || timing?.p95 !== entry.asis.p95 || timing?.p99 !== entry.asis.p99) return null;
  const video = Object.fromEntries(Object.entries(config.video || {}).sort(([a], [b]) => a.localeCompare(b)));
  return {
    renderer,
    comparisonKey: JSON.stringify({
      route: entry.route, renderer, reference: entry.reference === true, seed: entry.seed ?? report.launch?.seed ?? null,
      canvas: config.canvas, pixelRatio: config.pixelRatio, displayHz: config.displayHz, frameCap: config.frameCap, video,
      seconds: entry.seconds, scheduling: report.scheduling?.judgedAs ?? entry.scheduling,
      workerTransport: report.realm?.coi ?? null,
    }),
  };
}

function readRetainedCapture(entry) {
  if (typeof entry.evidence !== 'string') return null;
  const artifact = basename(entry.evidence.replaceAll('\\', '/'));
  if (!artifact || artifact === '.' || artifact === '..') return null;
  return readJson(join(SMOOTH, artifact, 'report.json'), null);
}

// readCapture is injected by fixture tests. The real collector reads the existing report
// only for same-route rows until it has one sample and, when possible, two repeats.
export function summarizePerfHistory(entries = [], { route = DEFAULT_ROUTE, now = Date.now(), readCapture = readRetainedCapture } = {}) {
  const recent = [];
  let provenance = null;
  let latest = null;
  let onRoute = false;
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!validEntry(entry, route)) continue;
    onRoute = true;
    if (latest && (entry.commit !== latest.commit || entry.dirty !== 0)) continue;
    const capture = captureProvenance(entry, readCapture(entry));
    if (!capture || (provenance && capture.comparisonKey !== provenance.comparisonKey)) continue;
    if (!latest) {
      latest = entry;
      provenance = capture;
    }
    recent.unshift(entry);
    // A dirty count cannot identify a source snapshot, so it cannot validate a repeat.
    if (recent.length === 3 || !latest.commit || latest.dirty !== 0) break;
  }
  if (!latest) {
    return { available: false, reason: onRoute
      ? `no uninstrumented hardware capture qualified with retained renderer evidence for ${route}`
      : `no recorded ${route} run with comparable frame times` };
  }
  const p95s = recent.map(entry => entry.asis.p95);
  const p99s = recent.map(entry => entry.asis.p99);
  const loads = recent.map(entry => entry.loadS).filter(Number.isFinite);
  const band = xs => xs.length === 3 ? round(Math.max(...xs) - Math.min(...xs), 1) : null;
  return {
    available: true,
    values: {
      frameP95Ms: round(latest.asis.p95, 1),
      frameP99Ms: round(latest.asis.p99, 1),
      loadSeconds: Number.isFinite(latest.loadS) ? round(latest.loadS, 1) : null,
    },
    noise: {
      frameP95Ms: band(p95s), frameP99Ms: band(p99s), loadSeconds: band(loads), runs: recent.length,
      values: { frameP95Ms: p95s, frameP99Ms: p99s, loadSeconds: loads },
      basis: recent.length === 3
        ? `spread (max - min) of the last 3 hardware runs on ${route} at the same revision and settings`
        : `only ${recent.length} comparable hardware run(s) on ${route}; band unmeasured`,
    },
    source: {
      ...provenance, route,
      at: latest.at || null, commit: latest.commit || null, dirty: latest.dirty ?? null,
      evidence: latest.evidence || null, ageCommits: gitCommitsSince(latest.commit), ageDays: ageDays(latest.at, now),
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
  summary.stale = age == null || age > maxAgeDays;
  summary.note = age == null ? 'capture date is missing or invalid'
    : summary.stale ? `latest qualified ${route} run is ${age} days old; refresh with npm run check:smooth` : null;
  return summary;
}
