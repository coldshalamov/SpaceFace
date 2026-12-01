#!/usr/bin/env node
// WEB-FIRST-RUN-1: the cold path a stranger walks on the deployed web build.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/measure-web-first-run.mjs [options]
//
// Serves build/web with the production headers from vercel.json (scripts/serve-web-release.mjs),
// opens it in a fresh Chromium profile with an empty HTTP cache through a 50 Mbps pipe, and
// records what a stranger waits through:
//   - bytes and seconds to the title being interactive (overlay gone, main menu painted);
//   - bytes and seconds from the Swarm door click to the first flight frame (veil lifted, HUD up);
//   - the five largest requests before each of those moments;
//   - the AudioContext state after the first click and after the run starts;
//   - the quality preset chosen at launch (documentElement.dataset.sfQualityPreset);
//   - the controls card and title screenshots, plus the plain refusal page.
//
// Options:
//   --runs=<n>              cold runs (default 1)
//   --mbps=<n>              download throttle (default 50; 0 disables)
//   --latency-ms=<n>        network latency (default 40)
//   --from-url=<url>        use an already-running server instead of spawning the static one
//   --out=<dir>             evidence folder (default .devshots/web-first-run/<stamp>)
//   --headed                show the browser
//   --skip-refusals         skip the WebGL2/phone refusal probes
//   --title-timeout-ms=<n>  bound on the title (default 240000)
//   --flight-timeout-ms=<n> bound on the Swarm launch (default 180000)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true];
}));
const RUNS = Math.max(1, Number(argv.runs ?? 1));
const MBPS = Math.max(0, Number(argv.mbps ?? 50));
const LATENCY_MS = Math.max(0, Number(argv['latency-ms'] ?? 40));
const OUT = path.resolve(String(argv.out || `.devshots/web-first-run/${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`));
const HEADED = argv.headed === true || argv.headed === 'true';
const SKIP_REFUSALS = argv['skip-refusals'] === true || argv['skip-refusals'] === 'true';
const TITLE_TIMEOUT_MS = Number(argv['title-timeout-ms'] ?? 240_000);
const FLIGHT_TIMEOUT_MS = Number(argv['flight-timeout-ms'] ?? 180_000);
const WEB_ROOT = path.resolve(ROOT, String(argv.dir || 'build/web'));
const FROM_URL = argv['from-url'] ? String(argv['from-url']) : null;
mkdirSync(OUT, { recursive: true });

// One init script, evaluated before the document's own scripts: it stamps the exact frame the
// title becomes usable, the frame the veil lifts into flight, and the audio/GPU facts a stranger's
// own browser would hold. It reads only public DOM and platform APIs.
const INIT_SCRIPT = `(() => {
  const M = window.__SF_FIRST_RUN__ = {
    startedAt: performance.now(),
    titleInteractiveAt: null,
    swarmClickAt: null,
    launchClickAt: null,
    flightAt: null,
    bootTeachSeenAt: null,
    audioContexts: [],
    gpu: null,
    resources: [],
    errors: [],
  };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) M.resources.push({
        name: e.name, initiator: e.initiatorType || null,
        start: Math.round(e.startTime), dur: Math.round(e.duration),
        transfer: e.transferSize || 0, encoded: e.encodedBodySize || 0, decoded: e.decodedBodySize || 0,
      });
    }).observe({ type: 'resource', buffered: true });
  } catch (e) {}
  // The GPU the player's own browser exposes, read once from a throwaway context.
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      M.gpu = {
        renderer: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || ''),
        vendor: ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '') : String(gl.getParameter(gl.VENDOR) || ''),
        webgl2: true,
      };
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    } else M.gpu = { renderer: 'none', vendor: 'none', webgl2: false };
  } catch (e) { M.gpu = { renderer: 'unavailable', vendor: 'unavailable', webgl2: false }; }
  // AudioContext is minted lazily on the first gesture. Keep the live objects for the probe and
  // wrap resume() so the state after the click is a read, not an inference.
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const Wrapped = function (...args) {
        const ctx = new AC(...args);
        M.audioContexts.push(ctx);
        return ctx;
      };
      Wrapped.prototype = AC.prototype;
      Object.setPrototypeOf(Wrapped, AC);
      window.AudioContext = Wrapped;
      if (window.webkitAudioContext) window.webkitAudioContext = Wrapped;
    }
  } catch (e) {}
  const visible = (el) => !!el && el.getClientRects().length > 0
    && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const overlayGone = () => {
    const overlay = document.getElementById('boot-overlay');
    return !overlay || getComputedStyle(overlay).display === 'none';
  };
  let titleFrames = 0;
  const tick = () => {
    const now = performance.now();
    const title = document.querySelector('[data-screen="mainMenu"]');
    if (M.titleInteractiveAt === null && overlayGone() && visible(title)) {
      titleFrames += 1;
      if (titleFrames >= 2) M.titleInteractiveAt = now;
    }
    if (M.bootTeachSeenAt === null && visible(document.querySelector('[data-boot-teach]'))) {
      M.bootTeachSeenAt = now;
    }
    if (M.swarmClickAt !== null && M.flightAt === null) {
      const hud = document.getElementById('hud');
      // The screen manager keeps the title node in the DOM; "left the title" is visibility, not
      // existence. Flight is the first painted frame where the veil is gone, the HUD is up, and
      // the title is no longer on screen.
      if (overlayGone() && visible(hud) && !visible(title)) M.flightAt = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Capture-phase listeners see the click even if a screen's own handler stops propagation.
  M.clicks = [];
  document.addEventListener('click', (event) => {
    const target = event.target && event.target.closest ? event.target.closest('button,[data-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-action');
    M.clicks.push({ at: Math.round(performance.now()), action: action || null,
      text: String(target.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90) });
    if (M.clicks.length > 40) M.clicks.shift();
    if (action === 'swarm' && M.swarmClickAt === null) M.swarmClickAt = performance.now();
    if ((target.classList && target.classList.contains('sf-swarm-enter-key'))
        || /launch swarm/i.test(String(target.textContent || ''))) {
      if (M.launchClickAt === null) M.launchClickAt = performance.now();
    }
  }, true);
  window.addEventListener('error', (e) => M.errors.push(String(e.message || e.type || 'error')));
  window.addEventListener('unhandledrejection', (e) => M.errors.push('unhandled: ' + String(e.reason && e.reason.message || e.reason)));
})()`;

function median(values) {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  return xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
}

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

function fmtSeconds(ms) {
  return Number.isFinite(ms) ? `${(ms / 1000).toFixed(2)} s` : '—';
}

function nowStamp() { return Date.now(); }

async function startBuildServer() {
  if (!existsSync(path.join(WEB_ROOT, 'index.html'))) {
    throw new Error(`no build at ${WEB_ROOT} — run npm run build:bundle`);
  }
  // The measurement server precompresses once and paces every response, including workers and the
  // boot film. The generic serve-web-release compresses brotli on demand (41 s for the 6.6 MB
  // chunk), which would time the server instead of the game.
  const args = [path.join(ROOT, 'scripts/serve-web-build.mjs'), '--port=0', `--root=${WEB_ROOT}`, '--quiet'];
  if (MBPS > 0) args.push(`--mbps=${MBPS}`);
  if (LATENCY_MS > 0) args.push(`--latency-ms=${LATENCY_MS}`);
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let settled = false;
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('serve-web-build did not print a URL in 180s')), 180_000);
    const onData = (buf) => {
      const text = String(buf);
      const match = text.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
      if (match && !settled) {
        settled = true; clearTimeout(timer); resolve(match[0]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (buf) => process.stderr.write(String(buf)));
    child.once('exit', (code) => {
      if (!settled) { clearTimeout(timer); reject(new Error(`serve-web-release exited ${code}`)); }
    });
  });
  return {
    url,
    async close() {
      try { child.kill(); } catch { /* already gone */ }
      await new Promise((resolve) => { if (child.exitCode != null) return resolve(); child.once('exit', resolve); setTimeout(resolve, 3000); });
    },
  };
}

function attachNetworkMeter(context, page) {
  return context.newCDPSession(page).then(async (session) => {
    await session.send('Network.enable');
    await session.send('Network.setCacheDisabled', { cacheDisabled: true });
    const urls = new Map();
    const bytes = [];
    let total = 0;
    session.on('Network.requestWillBeSent', (e) => {
      if (e.request && e.request.url) urls.set(e.requestId, e.request.url);
    });
    session.on('Network.dataReceived', (e) => {
      const n = Number(e.encodedDataLength) || Number(e.dataLength) || 0;
      if (!n) return;
      total += n;
      bytes.push({ at: nowStamp(), total, url: urls.get(e.requestId) || null });
    });
    return {
      bytesAt(wallMs) {
        let best = 0;
        for (const row of bytes) { if (row.at <= wallMs) best = row.total; else break; }
        return best;
      },
      topBefore(wallMs, count = 5) {
        const byUrl = new Map();
        let previous = 0;
        for (const row of bytes) {
          if (row.at > wallMs) break;
          const delta = row.total - previous;
          previous = row.total;
          if (row.url) byUrl.set(row.url, (byUrl.get(row.url) || 0) + delta);
        }
        return [...byUrl.entries()].sort((a, b) => b[1] - a[1]).slice(0, count)
          .map(([url, size]) => ({ url, bytes: size }));
      },
      close() { try { session.detach(); } catch { /* detached with the page */ } },
    };
  });
}

async function measureRun(playwright, baseUrl, runIndex) {
  const browser = await playwright.chromium.launch({
    headless: !HEADED,
    args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
    bypassCSP: false,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 240)); });
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${String(err && err.message || err).slice(0, 240)}`));
  await page.addInitScript(INIT_SCRIPT);
  const meter = await attachNetworkMeter(context, page);
  await page.goto(`${baseUrl}/`, { waitUntil: 'commit', timeout: 60_000 });
  // Map the page's performance clock onto this process's wall clock once, at the first readable
  // moment. The CDP byte meter timestamps in wall time; adding a fresh nav start would smear both.
  const navStartWall = await page.evaluate(() => Date.now() - performance.now()).catch(() => Date.now());

  // The teaching card belongs to the loading screen; catch it while it and a real percent are up,
  // not after the title owns the frame.
  const loadingShot = (async () => {
    const seen = await page.waitForFunction(() => {
      const card = document.querySelector('[data-boot-teach]');
      const pct = document.querySelector('[data-loading-pct]');
      const value = pct ? parseInt(String(pct.textContent || ''), 10) : 0;
      return !!card && card.getClientRects().length > 0 && Number.isFinite(value) && value >= 8;
    }, null, { timeout: 12_000, polling: 100 }).then(() => true).catch(() => false);
    if (!seen) return null;
    const text = await page.evaluate(() => {
      const card = document.querySelector('[data-boot-teach]');
      return card ? card.innerText.replace(/\s+/g, ' ').trim() : null;
    }).catch(() => null);
    await page.screenshot({ path: path.join(OUT, `run${runIndex}-loading.png`), timeout: 30_000 }).catch(() => {});
    return text;
  })();
  const titleWall = await page.waitForFunction(
    () => (window.__SF_FIRST_RUN__ && window.__SF_FIRST_RUN__.titleInteractiveAt) || null,
    null, { timeout: TITLE_TIMEOUT_MS, polling: 'raf' },
  ).then((handle) => handle.jsonValue()).catch(async (error) => {
    const state = await page.evaluate(() => {
      const overlay = document.getElementById('boot-overlay');
      return {
        url: location.href,
        overlay: overlay ? { display: getComputedStyle(overlay).display, hidden: overlay.classList.contains('hidden'), text: overlay.innerText.slice(0, 600) } : null,
        title: !!document.querySelector('[data-screen="mainMenu"]'),
        bodyText: document.body.innerText.slice(0, 600),
        errors: (window.__SF_FIRST_RUN__ && window.__SF_FIRST_RUN__.errors) || [],
        resources: ((window.__SF_FIRST_RUN__ && window.__SF_FIRST_RUN__.resources) || []).slice(-8),
      };
    }).catch(() => null);
    await page.screenshot({ path: path.join(OUT, `run${runIndex}-title-timeout.png`), timeout: 30_000 }).catch(() => {});
    writeFileSync(path.join(OUT, `run${runIndex}-title-timeout.json`), `${JSON.stringify({ error: String(error), state, consoleErrors }, null, 2)}\n`);
    throw error;
  });
  const loadingCardText = await loadingShot;
  await page.screenshot({ path: path.join(OUT, `run${runIndex}-title.png`), timeout: 30_000 }).catch(() => {});

  // The controls card is painted while the boot veil is still up; capture it there, not at title.
  const cardAtTitle = await page.evaluate(() => {
    const card = document.querySelector('[data-boot-teach]');
    return card ? { present: true, text: card.innerText, visible: card.getClientRects().length > 0 } : { present: false };
  });

  // A first click anywhere must unlock audio. The title's own Full screen word is that first
  // click when it exists (it is also the packet's full-screen control); otherwise the Swarm door is.
  const beforeClickAudio = await page.evaluate(() => ({
    contexts: window.__SF_FIRST_RUN__.audioContexts.length,
    states: window.__SF_FIRST_RUN__.audioContexts.map((ctx) => ctx.state),
  }));
  const fullscreenButton = page.locator('[data-screen="mainMenu"] button[data-action="fullscreen"]');
  let fullscreen = { present: false };
  if (await fullscreenButton.count() > 0) {
    fullscreen = { present: true, label: (await fullscreenButton.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() };
    await fullscreenButton.click({ timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(500);
    fullscreen.entered = await page.evaluate(() => !!document.fullscreenElement).catch(() => false);
    if (fullscreen.entered) {
      await page.evaluate(() => document.exitFullscreen && document.fullscreenElement && document.exitFullscreen()).catch(() => {});
      await page.waitForTimeout(300);
    }
  }
  const afterClickAudio = await page.waitForFunction(() => {
    const M = window.__SF_FIRST_RUN__;
    const states = (M.audioContexts || []).map((ctx) => ctx.state);
    return states.length && states.some((s) => s === 'running') ? { contexts: states.length, states } : null;
  }, null, { timeout: 15_000, polling: 100 }).then((h) => h.jsonValue()).catch(async () => {
    const states = await page.evaluate(() => (window.__SF_FIRST_RUN__.audioContexts || []).map((ctx) => ctx.state));
    return { contexts: states.length, states, timedOut: true };
  });

  // The Swarm door is the run's own first click.
  await page.locator('[data-screen="mainMenu"] button[data-action="swarm"]').click({ timeout: 30_000 });

  // The Swarm setup screen lands next; press its own launch word immediately (a stranger's
  // shortest route, not a dwell).
  const launchWord = page.locator('button.sf-swarm-enter-key', { hasText: /launch swarm/i }).first();
  await launchWord.waitFor({ state: 'visible', timeout: 60_000 }).catch(() => {});
  // The setup screen may still be settling its ship list; a refused word is not a launch.
  await page.waitForFunction(() => {
    const button = document.querySelector('button.sf-swarm-enter-key');
    return !!button && button.getAttribute('aria-disabled') !== 'true';
  }, null, { timeout: 60_000, polling: 200 }).catch(() => {});
  await launchWord.click({ timeout: 30_000 }).catch(async () => {
    // A fresh profile has no stored hull; the screen may still be settling. Try its Enter key.
    await page.keyboard.press('Enter');
  });
  const flightWall = await page.waitForFunction(
    () => (window.__SF_FIRST_RUN__ && window.__SF_FIRST_RUN__.flightAt) || null,
    null, { timeout: FLIGHT_TIMEOUT_MS, polling: 'raf' },
  ).then((handle) => handle.jsonValue()).catch(async (error) => {
    const state = await page.evaluate(() => {
      const M = window.__SF_FIRST_RUN__ || {};
      const overlay = document.getElementById('boot-overlay');
      const hud = document.getElementById('hud');
      const visible = (el) => !!el && el.getClientRects().length > 0
        && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
      return {
        overlay: overlay ? { display: getComputedStyle(overlay).display, hidden: overlay.classList.contains('hidden'), text: overlay.innerText.slice(0, 700) } : null,
        hudVisible: visible(hud),
        titleVisible: visible(document.querySelector('[data-screen="mainMenu"]')),
        screens: [...document.querySelectorAll('#screens > [data-screen]')].map((el) => ({
          id: el.getAttribute('data-screen'), visible: visible(el),
          text: el.innerText.replace(/\s+/g, ' ').trim().slice(0, 120),
        })).slice(0, 12),
        bodyClass: document.body.className,
        clicks: M.clicks || [],
        marks: { titleInteractiveAt: M.titleInteractiveAt, swarmClickAt: M.swarmClickAt,
          launchClickAt: M.launchClickAt, flightAt: M.flightAt, bootTeachSeenAt: M.bootTeachSeenAt },
        audio: (M.audioContexts || []).map((ctx) => ctx.state),
        errors: M.errors || [],
      };
    }).catch(() => null);
    await page.screenshot({ path: path.join(OUT, `run${runIndex}-flight-timeout.png`), timeout: 30_000 }).catch(() => {});
    writeFileSync(path.join(OUT, `run${runIndex}-flight-timeout.json`), `${JSON.stringify({ error: String(error), state, consoleErrors }, null, 2)}\n`);
    throw error;
  });
  const marks = await page.evaluate(() => {
    const M = window.__SF_FIRST_RUN__;
    return {
      titleInteractiveAt: M.titleInteractiveAt,
      swarmClickAt: M.swarmClickAt,
      launchClickAt: M.launchClickAt,
      flightAt: M.flightAt,
      bootTeachSeenAt: M.bootTeachSeenAt,
      audio: (M.audioContexts || []).map((ctx) => ctx.state),
      gpu: M.gpu,
      qualityPreset: document.documentElement.dataset.sfQualityPreset || null,
      qualitySource: document.documentElement.dataset.sfQualitySource || null,
      clicks: M.clicks || [],
      resources: M.resources.slice(-1200),
      errors: M.errors,
    };
  });
  await page.screenshot({ path: path.join(OUT, `run${runIndex}-flight.png`), timeout: 30_000 }).catch(() => {});
  // A short presented-frame sample: what the first seconds of flight feel like, not a benchmark.
  const flightFrames = await page.evaluate(async () => {
    const times = [];
    let last = performance.now();
    await new Promise((done) => {
      let count = 0;
      const tick = (now) => {
        times.push(now - last); last = now;
        if (++count >= 150) done(); else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const sorted = times.slice(5).sort((a, b) => a - b);
    const at = (p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : null;
    return { samples: sorted.length, p50: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] || null };
  }).catch(() => null);

  const titleWallNow = navStartWall + marks.titleInteractiveAt;
  const swarmWallNow = navStartWall + marks.swarmClickAt;
  const flightWallNow = navStartWall + marks.flightAt;
  const launchWallNow = navStartWall + (marks.launchClickAt ?? marks.swarmClickAt);

  const resourcesBefore = (wallMs) => marks.resources
    .filter((r) => navStartWall + r.start + r.dur <= wallMs)
    .sort((a, b) => b.transfer - a.transfer).slice(0, 5)
    .map((r) => ({ url: r.name, bytes: r.transfer, encoded: r.encoded, ms: r.dur }));

  const report = {
    run: runIndex,
    mbps: MBPS,
    latencyMs: LATENCY_MS,
    title: {
      ms: marks.titleInteractiveAt,
      bytes: meter.bytesAt(titleWallNow),
      top: meter.topBefore(titleWallNow),
      completedTop: resourcesBefore(titleWallNow),
    },
    swarm: {
      doorClickAt: marks.swarmClickAt,
      launchClickAt: marks.launchClickAt,
      flightAt: marks.flightAt,
      doorToFlightMs: marks.flightAt != null && marks.swarmClickAt != null ? marks.flightAt - marks.swarmClickAt : null,
      launchToFlightMs: marks.flightAt != null && marks.launchClickAt != null ? marks.flightAt - marks.launchClickAt : null,
      bytes: meter.bytesAt(flightWallNow) - meter.bytesAt(swarmWallNow),
      totalBytes: meter.bytesAt(flightWallNow),
      topFromDoor: meter.topBefore(flightWallNow).map((row) => row),
      topFromLaunch: meter.topBefore(flightWallNow),
      completedTop: resourcesBefore(flightWallNow),
    },
    audio: { beforeClick: beforeClickAudio, afterClick: afterClickAudio, atFlight: marks.audio },
    fullscreen,
    flightFrames,
    quality: { preset: marks.qualityPreset, source: marks.qualitySource, gpu: marks.gpu },
    controlsCardAtTitle: cardAtTitle,
    controlsCardWhileLoading: loadingCardText,
    consoleErrors,
    pageErrors: marks.errors,
  };
  await meter.close();
  await browser.close();
  return report;
}

async function probeRefusals(playwright, baseUrl) {
  const results = {};
  // WebGL2 missing: a context that refuses every 3D context before the page's own gate runs.
  {
    const browser = await playwright.chromium.launch({ headless: true, args: ['--mute-audio'] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
        return original.call(this, type, ...args);
      };
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(600);
    results.noWebgl2 = await page.evaluate(() => ({
      text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 400),
      bootOverlayVisible: (() => { const o = document.getElementById('boot-overlay'); return !!o && getComputedStyle(o).display !== 'none'; })(),
      tryAnyway: !!document.querySelector('a[href*="tryAnyway"]'),
    }));
    await page.screenshot({ path: path.join(OUT, 'refusal-no-webgl2.png') }).catch(() => {});
    await browser.close();
  }
  // Phone: the iPhone profile a person in the room would hold.
  {
    const browser = await playwright.chromium.launch({ headless: true, args: ['--mute-audio'] });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(600);
    results.phone = await page.evaluate(() => ({
      text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 400),
      bootOverlayVisible: (() => { const o = document.getElementById('boot-overlay'); return !!o && getComputedStyle(o).display !== 'none'; })(),
    }));
    await page.screenshot({ path: path.join(OUT, 'refusal-phone.png') }).catch(() => {});
    await browser.close();
  }
  return results;
}

function renderTable(report) {
  const line = (label, ms, bytes) => `| ${label} | ${fmtSeconds(ms)} | ${fmtBytes(bytes)} |`;
  return [
    '| Moment | Seconds | Bytes downloaded |',
    '|---|---:|---:|',
    line('Title interactive', report.title.ms, report.title.bytes),
    line('Swarm door → first flight frame', report.swarm.doorToFlightMs, report.swarm.bytes),
    line('Launch press → first flight frame', report.swarm.launchToFlightMs, null),
    '',
    `Flight frames: p50 ${report.flightFrames?.p50?.toFixed?.(1) ?? '—'} ms · p95 ${report.flightFrames?.p95?.toFixed?.(1) ?? '—'} ms`
      + ` · max ${report.flightFrames?.max?.toFixed?.(1) ?? '—'} ms`,
    '',
    'Largest requests before the title:',
    ...report.title.top.map((r) => `- ${fmtBytes(r.bytes)}  ${r.url}`),
    '',
    'Largest requests before the first flight frame:',
    ...report.swarm.topFromLaunch.map((r) => `- ${fmtBytes(r.bytes)}  ${r.url}`),
  ].join('\n');
}

async function main() {
  const playwright = await loadPlaywright({ disposableScratch: true });
  const server = FROM_URL ? null : await startBuildServer();
  const baseUrl = FROM_URL || server.url;
  const reports = [];
  try {
    for (let i = 1; i <= RUNS; i++) {
      console.log(`[first-run] run ${i}/${RUNS} on ${baseUrl} at ${MBPS || 'unthrottled'} Mbps`);
      const report = await measureRun(playwright, baseUrl, i);
      reports.push(report);
      // Flush each run before the next one starts: a lock timeout or a browser crash must not
      // take the measurement that already finished with it.
      writeFileSync(path.join(OUT, `run${i}.json`), `${JSON.stringify(report, null, 2)}\n`);
      const frames = report.flightFrames;
      console.log(`[first-run] title ${fmtSeconds(report.title.ms)} / ${fmtBytes(report.title.bytes)}`
        + ` · Swarm ${fmtSeconds(report.swarm.doorToFlightMs)} / ${fmtBytes(report.swarm.bytes)}`
        + ` · audio ${JSON.stringify(report.audio.afterClick.states)}`
        + ` · quality ${report.quality.preset || '—'} (${report.quality.source || '—'})`
        + ` · frames p50 ${frames && frames.p50 ? frames.p50.toFixed(1) : '—'} ms`
        + ` p95 ${frames && frames.p95 ? frames.p95.toFixed(1) : '—'} ms`);
      console.log(renderTable(report));
    }
    const refusals = SKIP_REFUSALS ? null : await probeRefusals(playwright, baseUrl);
    if (refusals) writeFileSync(path.join(OUT, 'refusals.json'), `${JSON.stringify(refusals, null, 2)}\n`);
    const summary = {
      schema: 'spaceface.webFirstRun.v1',
      generatedAt: new Date().toISOString(),
      baseUrl,
      webRoot: path.relative(ROOT, WEB_ROOT).replace(/\\/g, '/'),
      mbps: MBPS,
      latencyMs: LATENCY_MS,
      runs: reports,
      median: {
        titleMs: median(reports.map((r) => r.title.ms)),
        titleBytes: median(reports.map((r) => r.title.bytes)),
        doorToFlightMs: median(reports.map((r) => r.swarm.doorToFlightMs)),
        flightBytes: median(reports.map((r) => r.swarm.bytes)),
      },
      refusals,
    };
    writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`[first-run] report ${path.join(OUT, 'report.json')}`);
    if (refusals) {
      console.log(`[first-run] refusal(no WebGL2): ${refusals.noWebgl2.text}`);
      console.log(`[first-run] refusal(phone): ${refusals.phone.text}`);
    }
    const failed = reports.some((r) => !Number.isFinite(r.title.ms) || !Number.isFinite(r.swarm.doorToFlightMs));
    process.exitCode = failed ? 1 : 0;
  } finally {
    await server?.close();
  }
}

main().catch((error) => {
  console.error('[first-run] FAILED', error);
  process.exit(1);
});
