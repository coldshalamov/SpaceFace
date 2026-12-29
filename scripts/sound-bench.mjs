#!/usr/bin/env node
// sound-bench: the game's real sounds as WAV files, without booting the game.
//   node scripts/fleet/game-lock.mjs run -- node scripts/sound-bench.mjs [--only=<ids|recipes|music|scenes>] [--out=<dir>] [--list]
//
// Every recipe in src/data/audioRecipes.js, each place's music in src/data/scoreSheet.js and the
// fight scenes in scripts/lib/soundBenchScenes.js, rendered by the game's own audio system on an OfflineAudioContext
// (synth, sample layers, buses, limiter, default settings) in headless Chromium. Each file gets a
// duration, peak, true peak and loudness from ffmpeg and a flag when it is silent, clipped or
// missing. Output: .devshots/sense/sounds/ with report.json. A recipe is played at the call-site
// gain 1; play() sites in the game often pass less.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { RECIPES } from '../src/data/audioRecipes.js';
import { PLACE_SCORES } from '../src/data/scoreSheet.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_PATH = '__sound-bench__.html';
// A fresh page every so often hands the renderer's memory back (this laptop has little to spare).
const PAGE_JOBS = 60;
export const SCENE_IDS = Object.freeze(['bed_no_shots', 'bed_calm', 'bed_spin', 'fight_heavy_kill', 'fight_rope_throw', 'fight_hull_breach', 'fight_haul_round']);
export const SILENT_PEAK_DB = -60;

export function parseArgs(argv) {
  const args = { only: null, out: '.devshots/sense/sounds', list: false, musicSeconds: 0 };
  for (const arg of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`unknown argument: ${arg}`);
    const [, key, value] = m;
    if (key === 'only' && value) args.only = value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (key === 'out' && value) args.out = value;
    else if (key === 'music-seconds' && Number(value) > 0) args.musicSeconds = Number(value);
    else if (key === 'list' && value === undefined) args.list = true;
    else if (key === 'check-sync' && value === undefined) args.checkSync = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return args;
}

export function buildCatalog(recipes = RECIPES, places = Object.keys(PLACE_SCORES), scenes = SCENE_IDS) {
  return [
    ...recipes.map((r) => ({ id: r.id, kind: 'recipe' })),
    ...places.map((id) => ({ id: `music_${id}`, kind: 'music' })),
    ...scenes.map((id) => ({ id, kind: 'scene' })),
  ];
}

/** `only` entries are ids, a kind group (recipes, music, scenes) or a prefix ending in `*`. */
export function selectJobs(catalog, only) {
  if (!only) return { jobs: catalog, unknown: [] };
  const picked = new Set();
  const unknown = [];
  for (const want of only) {
    const hits = catalog.filter((job) => job.id === want || job.kind === want || `${job.kind}s` === want
      || (want.endsWith('*') && job.id.startsWith(want.slice(0, -1))));
    if (!hits.length) unknown.push(want);
    for (const hit of hits) picked.add(hit);
  }
  return { jobs: catalog.filter((job) => picked.has(job)), unknown };
}

/** The same id renders the same noise and pitch draws whether it runs alone or in the full set. */
export function seedFor(id) {
  return createHash('sha1').update(String(id)).digest().readInt32LE(0);
}

export function samplePeak(channels) {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const v = Math.abs(channel[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

export const toDb = (linear) => (linear > 0 ? 20 * Math.log10(linear) : -Infinity);

/**
 * Frames up to the last audible sample, plus a short tail. Silence keeps `keepS`. The floor follows
 * the sound: a fixed one cuts the decay off a quiet cue and reports it as shorter than it is.
 */
export function audibleFrames(channels, sampleRate, keepS = 0.1) {
  const floor = 10 ** (Math.max(-90, Math.min(SILENT_PEAK_DB, toDb(samplePeak(channels)) - 45)) / 20);
  const length = channels[0].length;
  let last = -1;
  for (const channel of channels) {
    for (let i = length - 1; i > last; i--) {
      if (Math.abs(channel[i]) > floor) { last = i; break; }
    }
  }
  return Math.min(length, last + 1 + Math.round(keepS * sampleRate));
}

/** 16-bit PCM, or float32 when the render passes full scale so the overshoot survives. */
export function encodeWav(channels, sampleRate, frames = channels[0].length) {
  const float = samplePeak(channels) > 1;
  const count = channels.length;
  const bytes = float ? 4 : 2;
  const dataSize = frames * count * bytes;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVEfmt ', 8, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(float ? 3 : 1, 20);
  buf.writeUInt16LE(count, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * count * bytes, 28);
  buf.writeUInt16LE(count * bytes, 32);
  buf.writeUInt16LE(bytes * 8, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const v = channels[c][i];
      if (float) buf.writeFloatLE(v, at);
      else buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), at);
      at += bytes;
    }
  }
  return buf;
}

/**
 * Read ffmpeg's `ebur128=peak=sample+true:metadata=1,ametadata=print` output: the summary (stderr)
 * for integrated loudness and peaks, the per-100 ms metadata (stdout) for the loudest 400 ms.
 */
export function parseEbur128(stdout, stderr) {
  const summary = String(stderr).slice(Math.max(0, String(stderr).lastIndexOf('Summary:')));
  const read = (pattern) => {
    const m = pattern.exec(summary);
    if (!m) return null;
    return m[1] === '-inf' ? -Infinity : Number(m[1]);
  };
  let momentary = null;
  for (const m of String(stdout).matchAll(/lavfi\.r128\.M=(-?[\d.]+|-?inf|nan)/g)) {
    const v = Number(m[1]);
    if (Number.isFinite(v) && (momentary === null || v > momentary)) momentary = v;
  }
  const integrated = read(/Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+|-inf) LUFS/);
  return {
    // -70 is the meter's floor: it means no 400 ms block passed the gate.
    lufs: integrated === null || integrated <= -70 ? null : integrated,
    momentary: momentary === null || momentary <= -70 ? null : momentary,
    peakDb: read(/Sample peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf) dBFS/),
    truePeakDb: read(/True peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf) dBFS/),
  };
}

export function flagsFor({ peakDb, truePeakDb, refused, sampleMissing, errors }) {
  const flags = [];
  if (refused) flags.push('MISSING(refused)');
  if (sampleMissing) flags.push('MISSING(sample)');
  if (!(peakDb > SILENT_PEAK_DB)) flags.push('SILENT');
  else if (peakDb >= -0.01) flags.push('CLIPPED');
  else if (truePeakDb > 0) flags.push('TRUE-PEAK-OVER');
  if (errors?.length) flags.push('ERROR');
  return flags;
}

function meterFile(file) {
  // Padded to half a second so a 20 ms tick still fills one momentary window.
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af',
    'apad=whole_dur=0.5,ebur128=peak=sample+true:metadata=1,ametadata=mode=print:file=-', '-f', 'null', '-'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 120_000 });
  if (result.status !== 0) throw new Error(`ffmpeg failed on ${file}: ${String(result.stderr).slice(-400)}`);
  return parseEbur128(result.stdout, result.stderr);
}

/** Runs before any page script. Time, timers and randomness belong to the render, not the machine. */
function installVirtualClock() {
  const native = { setTimeout: window.setTimeout.bind(window) };
  let now = 1000;
  let nextId = 1;
  const timers = new Map();
  const add = (fn, ms, args, repeat) => {
    const id = nextId++;
    const delay = Math.max(0, Number(ms) || 0);
    timers.set(id, { at: now + delay, fn, args, every: repeat ? Math.max(1, delay) : 0 });
    return id;
  };
  window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => add(() => fn(now), 16, [], false);
  window.cancelAnimationFrame = (id) => { timers.delete(id); };
  performance.now = () => now;
  Date.now = () => 1767225600000 + now;
  let seed = 1;
  Math.random = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // The audio system treats an automated browser as muted; this is the capture opt-in it reads.
  window.__SF_CAPTURE_AUDIO = true;
  window.__sfClock = {
    native,
    now: () => now,
    seed(value) { seed = value | 0; },
    advance(to) {
      for (let guard = 0; guard < 10000; guard++) {
        let due = null;
        for (const entry of timers) if (entry[1].at <= to && (!due || entry[1].at < due[1].at)) due = entry;
        if (!due) break;
        const [id, timer] = due;
        now = Math.max(now, timer.at);
        if (timer.every) timer.at += timer.every; else timers.delete(id);
        try { if (typeof timer.fn === 'function') timer.fn(...timer.args); } catch (error) { console.error('timer', error); }
      }
      now = Math.max(now, to);
    },
    // Between jobs the clock jumps on, so no cooldown from one render reaches the next.
    flush() { timers.clear(); now += 120000; },
  };
}

function pageHtml() {
  const index = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(index)?.[1];
  if (!importMap) throw new Error('index.html has no import map');
  return `<!doctype html><meta charset="utf-8"><title>sound-bench</title>
<script type="importmap">${importMap}</script>
<script type="module">import './scripts/lib/soundBenchPage.js';</script>`;
}

const fmt = (v, digits = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '-' : v.toFixed(digits));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const catalog = buildCatalog();
  if (args.list) {
    for (const job of catalog) console.log(`${job.kind}\t${job.id}`);
    return 0;
  }
  const { jobs, unknown } = selectJobs(catalog, args.only);
  if (unknown.length) throw new Error(`no such sound: ${unknown.join(', ')} (--list prints them)`);
  const out = resolve(ROOT, args.out);
  mkdirSync(out, { recursive: true });

  const { startBenchServer } = await import('./lib/benchServer.mjs');
  const { loadPlaywright } = await import('./lib/load-playwright.mjs');
  let server = null;
  let browser = null;
  const rows = [];
  let samples = null;
  try {
    server = await startBenchServer();
    const { chromium } = await loadPlaywright();
    browser = await chromium.launch({ headless: true, executablePath: process.env.SF_CHROMIUM || undefined });
    if (args.checkSync) {
      const { checkScoreSync } = await import('./audio/score-sync.mjs');
      const probe = await browser.newPage();
      try { await checkScoreSync(probe, server.baseUrl, encodeWav); }
      finally { await probe.close(); }
      if (!args.only) return 0;
    }
    const pageLog = [];
    const url = `${server.baseUrl}${PAGE_PATH}`;
    let context = null;
    let page = null;
    const freshPage = async () => {
      await context?.close();
      context = await browser.newContext();
      page = await context.newPage();
      page.on('response', response => {
        if (response.status() >= 400) pageLog.push(`${response.status()} ${response.url()}`);
      });
      page.on('pageerror', (error) => pageLog.push(String(error.message || error)));
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') pageLog.push(msg.text().slice(0, 300));
      });
      await page.addInitScript(installVirtualClock);
      await page.route(url, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: pageHtml() }));
      await page.goto(url);
      try {
        await page.waitForFunction(() => !!window.soundBench, null, { timeout: 60_000 });
      } catch {
        throw new Error(`the bench page did not load:\n${pageLog.slice(0, 8).join('\n')}`);
      }
      samples = await page.evaluate(() => window.soundBench.loadSamples());
      if (samples.missing.length) console.log(`samples that did not load: ${samples.missing.join(', ')}`);
    };

    console.log('seconds   peak   true    LUFS  loud400  flags        file');
    for (const [index, job] of jobs.entries()) {
      if (index % PAGE_JOBS === 0) await freshPage();
      let result;
      try {
        result = await page.evaluate((request) => window.soundBench.render(request),
          { id: job.id, kind: job.kind, seed: seedFor(job.id), musicSeconds: args.musicSeconds });
        if (result.error) throw new Error(result.error);
      } catch (error) {
        // One sound that cannot render must not lose the rest of the run.
        const message = String(error.message || error).split('\n')[0];
        rows.push({ id: job.id, kind: job.kind, errors: [message], flags: ['MISSING(failed)'] });
        console.log(`${'-'.padStart(7)}  failed: ${job.id}: ${message}`);
        continue;
      }
      const channels = result.channels.map((b64) => {
        const bytes = Buffer.from(b64, 'base64');
        return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      });
      const frames = job.kind === 'recipe' ? audibleFrames(channels, result.sampleRate) : channels[0].length;
      const file = join(out, `${job.id}.wav`);
      writeFileSync(file, encodeWav(channels, result.sampleRate, frames));
      const meter = meterFile(file);
      const row = {
        id: job.id,
        kind: job.kind,
        file,
        seconds: Math.round((frames / result.sampleRate) * 1000) / 1000,
        ...meter,
        loop: result.loop,
        sample: result.sample || undefined,
        about: result.about,
        score: result.score?.length ? result.score : undefined,
        cues: job.kind === 'scene' ? result.cues : undefined,
        errors: result.errors.length ? result.errors : undefined,
        flags: flagsFor({ ...meter, refused: result.refused, sampleMissing: result.sampleMissing, errors: result.errors }),
      };
      rows.push(row);
      console.log(`${fmt(row.seconds, 2).padStart(7)} ${fmt(row.peakDb).padStart(6)} ${fmt(row.truePeakDb).padStart(6)} `
        + `${fmt(row.lufs).padStart(7)} ${fmt(row.momentary).padStart(8)}  ${(row.flags.join(',') || 'ok').padEnd(12)} ${job.id}.wav`);
      if (result.elementary !== 'mounted' && job.kind === 'scene') console.log(`  engine/rope voice: ${result.elementary}`);
      for (const error of result.errors) console.log(`  ${error.split('\n').slice(0, 3).join(' | ')}`);
    }
    writeFileSync(join(out, 'report.json'), `${JSON.stringify({
      at: new Date().toISOString(),
      only: args.only,
      samples,
      pageLog: [...new Set(pageLog)].slice(0, 40),
      rows,
    }, null, 1)}\n`);
    const flagged = rows.filter((row) => row.flags.length);
    console.log(`\n${rows.length} files in ${out}; ${flagged.length} flagged.`);
    for (const row of flagged) console.log(`  ${row.flags.join(',')}  ${row.id}`);
    return 0;
  } finally {
    try { await browser?.close(); } finally { await server?.close(); }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code; }, (error) => {
    console.error(`sound-bench: ${error.message || error}`);
    process.exitCode = 1;
  });
}
