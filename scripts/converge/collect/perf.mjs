// The scoreboard reads check-smooth's stored results. A timing row does not identify
// the renderer: the retained capture's report does. Unqualified captures stay out.

import { existsSync, readFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, gitCommitsSince, readJson, round } from '../util.mjs';

const SMOOTH = join(ROOT, '.devshots', 'smooth');
const HISTORY = join(SMOOTH, 'history.jsonl');
const DEFAULT_ROUTE = 'swarm-r6';
const DEFAULT_AGE_DAYS = 21;
const NATIVE_CADENCE_WINDOW_MS = 20_000;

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

// Player-route cadence is a single source smoke, separate from the smooth history.
export function summarizeNativeCadence(report, artifact) {
  if (report == null) return { available: false, artifact, reason: 'Source report could not be read as JSON' };
  const results = Array.isArray(report.results) ? report.results : [];
  const hardware = results.find(row => row?.name === 'CHROMIUM_HARDWARE');
  const renderer = typeof hardware?.detail === 'string' ? hardware.detail.trim() : '';
  if (report.ok !== true || report.scope !== 'player-route' || report.sourceRoot !== true
    || report.runtime !== 'chromium' || report.chromiumHardware !== true || report.chromiumSoftware !== false
    || hardware?.pass !== true || !renderer) {
    return { available: false, artifact, reason: 'Expected a passing native Chromium hardware player-route source report' };
  }

  const doors = {};
  for (const door of ['SWARM', 'ADVENTURE']) {
    const result = results.find(row => row?.name === `${door}_THRUST`);
    const thrust = typeof result?.pass === 'boolean' ? { pass: result.pass, detail: result.detail ?? null } : null;
    const window = report.flightCadenceEvidence?.[door];
    if (window?.status !== 'captured' || window.measuredMs !== NATIVE_CADENCE_WINDOW_MS
      || !Number.isSafeInteger(window.submits) || window.submits < 2) {
      doors[door] = { available: false, reason: window?.reason || 'No complete 20-second cadence window', thrust };
      continue;
    }

    const startedAt = Number.isFinite(window.timeOriginMs) && Number.isFinite(window.startedAtMs)
      ? new Date(window.timeOriginMs + window.startedAtMs) : null;
    const worker = window.authoritativeWorker;
    const workerWindowTruncated = worker?.timingWindowTruncated > 0;
    const completeStep = !workerWindowTruncated && worker?.completeStepSamples > 0 && Number.isFinite(worker.completeStepMsP95)
      && Number.isFinite(worker.completeStepMsP99) ? {
        samples: worker.completeStepSamples,
        p50: worker.completeStepMsP50 ?? null,
        p95: worker.completeStepMsP95,
        p99: worker.completeStepMsP99,
        max: worker.completeStepMsMax ?? null,
        budgetMs: worker.completeStepBudgetMs ?? null,
        overBudget: worker.completeStepOverBudget ?? null,
        timingWindowTruncated: worker.timingWindowTruncated ?? null,
      } : null;
    doors[door] = {
      available: true, startedAt: Number.isFinite(startedAt?.getTime()) ? startedAt.toISOString() : null,
      measuredMs: window.measuredMs, submits: window.submits,
      startSettings: window.startSettings ?? null, endSettings: window.endSettings ?? null,
      fixed720Balanced: window.fixed720Balanced === true,
      intervalMs: window.intervalMs ?? null, pictureAgeAtSubmitMs: window.pictureAgeAtSubmitMs ?? null,
      completeStep, workerWindowTruncated, thrust,
    };
  }
  return { available: true, artifact, renderer, doors };
}

export function formatNativeCadence(cadence, outDir) {
  if (!cadence) return [];
  const lines = ['', '## Native source cadence', ''];
  const path = cadence.artifact ? relative(outDir, cadence.artifact) : '';
  const target = isAbsolute(path) ? pathToFileURL(path).href : path.split(sep).map(encodeURIComponent).join('/');
  const link = target ? ` [Source report](<${target}>)` : '';
  if (!cadence.available) return [...lines, `${cadence.reason}.${link}`];

  const cell = value => String(value).replace(/\s+/g, ' ').replaceAll('|', '\\|');
  const times = (...values) => values.map(value => Number.isFinite(value) ? value.toFixed(2) : '—').join(' / ');
  lines.push(
    `20-second native source smoke · accepted world submissions · display scanout unmeasured. ${cell(cadence.renderer)}.${link}`,
    '',
    '| Door | Window / accepted draws | Draw interval p50 / p95 / p99 (ms) | Selected packet age at draw p50 / p95 / p99 (ms) | Worker complete step p95 / p99 (ms) | Thrust after window |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const [door, window] of Object.entries(cadence.doors)) {
    const name = door === 'SWARM' ? 'Swarm' : 'Adventure';
    const thrust = window.thrust
      ? `${window.thrust.pass ? 'Pass' : 'Fail'}${window.thrust.detail ? ` · ${cell(window.thrust.detail)}` : ''}` : 'Unavailable';
    if (!window.available) {
      lines.push(`| ${name} | Unavailable · ${cell(window.reason)} | — | — | — | ${thrust} |`);
      continue;
    }

    const { intervalMs, pictureAgeAtSubmitMs: age, completeStep: step, startSettings: settings } = window;
    const raster = settings?.worldRaster;
    const preset = window.fixed720Balanced ? 'Balanced' : settings?.qualityPreset;
    const video = raster ? ` · ${raster.width}×${raster.height}, ${preset}, ${settings.frameCap} FPS cap` : '';
    const budget = Number.isFinite(step?.overBudget) && Number.isFinite(step.budgetMs)
      ? ` · ${step.overBudget}/${step.samples} over ${step.budgetMs} ms` : '';
    const worker = step ? `${times(step.p95, step.p99)}${budget}`
      : (window.workerWindowTruncated ? 'Unavailable · timing window truncated' : 'Unavailable');
    const startedAt = window.startedAt ? ` · ${window.startedAt}` : '';
    const interval = times(intervalMs?.p50, intervalMs?.p95, intervalMs?.p99);
    const packetAge = times(age?.p50, age?.p95, age?.p99);
    lines.push(`| ${name} | ${window.measuredMs / 1000} s / ${window.submits}${video}${startedAt} | ${interval} | ${packetAge} | ${worker} | ${thrust} |`);
  }
  return lines;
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
