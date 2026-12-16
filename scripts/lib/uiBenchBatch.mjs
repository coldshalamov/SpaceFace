// Lifecycle and reporting for the EXISTING real-screen bench. No replacement UI or game startup.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseOptions, positiveInteger } from './agentLoopPlan.mjs';
import { isGenericResourceLoadConsoleError } from './browser-issues.mjs';

// Keep diagnostic state bounded per screen. A noisy page should produce a useful
// failure without allowing its event stream to become the workload under test.
const MAX_PAGE_REQUESTS = 10_000;
const MAX_OPTIONAL_RESPONSE_EVIDENCE = 64;
const MAX_PENDING_OPTIONAL_CONSOLE_ERRORS = 32;
const MAX_NAVIGATION_EVIDENCE = 64;
const MAX_NAVIGATION_CANCELLATIONS = 256;

// Timed bench modes (--time=<mode>): the frame-cost tapes ui-bench runs instead of stills
// (scripts/ui-bench.mjs runFlightHudFightTime). A timed shot through parseBenchArgs used to
// throw "Unknown option --time", so callers had to strip the flag by hand and the batch
// report never named the mode it ran in.
export const BENCH_TIME_MODES = Object.freeze(['flight-hud-fight']);

export function parseBenchArgs(argv) {
  const { options: o, positional } = parseOptions(argv, {
    list: 'boolean', walk: 'boolean', focus: 'boolean', demo: 'boolean', phone: 'boolean', headed: 'boolean', 'worst-case': 'boolean',
    shot: 'list', bg: 'value', out: 'value', query: 'value', probe: 'value', max: 'value', time: 'value',
    viewport: 'value', viewports: 'value', 'timeout-ms': 'value', 'baseline-source': 'value',
    'reduced-motion': 'value', 'forced-colors': 'value', 'executable-path': 'value',
  });
  if (o['reduced-motion'] && !['reduce', 'no-preference'].includes(o['reduced-motion'])) throw new Error('Invalid --reduced-motion');
  if (o['forced-colors'] && !['active', 'none'].includes(o['forced-colors'])) throw new Error('Invalid --forced-colors');
  if (o.time && !BENCH_TIME_MODES.includes(o.time)) throw new Error(`Unknown --time ${o.time}; known: ${BENCH_TIME_MODES.join(', ')}`);
  if (o.viewport && o.viewports) throw new Error('Use --viewport or --viewports, not both');
  const viewports = (o.viewports || o.viewport || (o.phone ? '390x844' : '1920x1080')).split(',').map(value => {
    const m = /^(\d+)x(\d+)$/.exec(value.trim());
    if (!m) throw new Error(`Invalid viewport: ${value}`);
    return { width: positiveInteger(m[1], 1920, 16384), height: positiveInteger(m[2], 1080, 16384) };
  });
  const unique = [...new Map(viewports.map(v => [`${v.width}x${v.height}`, v])).values()];
  return { ...o, shots: [...new Set([...(o.shot || []), ...positional].flatMap(s => s.split(',')).map(s => s.trim()).filter(Boolean))],
    time: o.time || null,
    max: positiveInteger(o.max, 24, 1000), viewport: unique[0], viewports: unique,
    timeoutMs: positiveInteger(o['timeout-ms'], 300_000, 300_000) };
}

function optionalResource(url, baseUrl) {
  try {
    const base = new URL(baseUrl);
    const request = new URL(url, base);
    if (request.origin !== base.origin) return null;
    if (request.pathname !== '/spaceface-release-build.json'
      && request.pathname !== '/favicon.ico'
      && request.pathname !== '/__spaceface_player_store') return null;
    return { href: request.href };
  } catch { return null; }
}

function responseMethod(response) {
  try {
    const request = typeof response?.request === 'function' ? response.request() : null;
    const method = typeof request?.method === 'function' ? request.method() : request?.method;
    const normalized = String(method || '').trim().toUpperCase();
    return normalized || null;
  } catch { return null; }
}

function consoleLocation(msg) {
  try {
    const location = typeof msg?.location === 'function' ? msg.location() : null;
    return location?.url || '';
  } catch { return ''; }
}

function consoleText(msg) {
  try { return typeof msg?.text === 'function' ? msg.text() : String(msg?.text || ''); }
  catch { return ''; }
}

function isResource404Console(msg) {
  const text = consoleText(msg);
  return isGenericResourceLoadConsoleError({ type: 'error', text }) && /\b404\b/.test(text);
}

function timeout(promise, ms, message) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

// No URL-only abort exemption: require the harness's explicit navigation marker,
// an observed main-document commit, and a request belonging to the retired document.
// One method joins GET: the player-store flush is a PUT the bench's own profile write fires on
// unload. A harness reload replaces the document mid-flight, which is the bench ending the
// request, not a screen aborting a save — and every generation/timing check below still has to
// hold, so a PUT cut at any other moment is still reported.
export function benchNavigationCancellation(error, navigations, baseUrl) {
  const p = error?.provenance;
  const profileStoreFlush = p?.method === 'PUT' && (() => {
    try { return new URL(p.startUrl).pathname === '/__spaceface_player_store'; } catch { return false; }
  })();
  if (error?.kind !== 'requestfailed' || error.message !== 'net::ERR_ABORTED'
    || (p?.method !== 'GET' && !profileStoreFlush) || p.startInMainFrame !== true || p.resourceType === 'document') return null;
  const navigation = navigations.find(entry => entry.generation === p.currentMainNavigationGeneration);
  const marker = navigation?.harnessNavigation;
  if (!marker?.committed || !navigation.committedAt || navigation.failedAt
    || navigation.fromDocumentGeneration !== p.startDocumentGeneration
    || navigation.documentGeneration !== p.startDocumentGeneration + 1
    || marker.fromDocumentGeneration !== p.startDocumentGeneration) return null;
  try {
    const base = new URL(baseUrl), source = new URL(p.startDocumentUrl), target = new URL(navigation.url);
    if (source.origin !== base.origin || source.pathname !== '/tools/ui-bench.html'
      || target.href !== source.href || navigation.fromDocumentUrl !== source.href
      || navigation.committedUrl !== source.href || marker.url !== source.href
      || marker.fromDocumentUrl !== source.href || p.startFrameUrl !== source.href
      || new URL(error.url).origin !== base.origin || p.startUrl !== error.url) return null;
  } catch { return null; }
  const [started, failed, marked, requested, committed, completed] = [p.startedAt, p.failedAt,
    marker.startedAt, navigation.startedAt, navigation.committedAt, marker.completedAt].map(Date.parse);
  if (![started, failed, marked, requested, committed, completed].every(Number.isFinite)
    || started > committed || marked > requested || requested > committed || committed > completed
    || failed < requested || failed > completed) return null;
  const oldDocumentInFlight = p.currentDocumentGeneration === p.startDocumentGeneration && p.mainNavigationInProgress === true;
  const replacedDocument = p.currentDocumentGeneration === navigation.documentGeneration;
  if (!oldDocumentInFlight && !replacedDocument) return null;
  return { reason: 'harness-document-replacement', navigationGeneration: navigation.generation,
    fromDocumentGeneration: navigation.fromDocumentGeneration, toDocumentGeneration: navigation.documentGeneration,
    requestedAt: navigation.startedAt, committedAt: navigation.committedAt, completedAt: marker.completedAt };
}

export async function runUiBenchBatch({ args, root, loadPlaywright, startServer, shoot }) {
  const out = path.resolve(root, args.out || '.devshots/ui-bench');
  mkdirSync(out, { recursive: true });
  const started = performance.now();
  const summary = { schema: 'spaceface.uiBenchBatch.v1', nonPromoting: true, gameBoots: 0,
    timeMode: args.time || null,
    sourceOverlayManifest: args['baseline-source'] || null,
    browserLaunches: 0, ok: false, cells: [], errors: [],
    note: 'Real screen modules over fixture state. Walk activation uses HTMLElement.click() and is behavior-only; it does not prove pointer reachability. Inspect PNGs. Fixture actions do not prove live game transitions, asset loading or performance.' };
  let server, browser;
  const save = () => writeFileSync(path.join(out, 'report.json'), JSON.stringify(summary, null, 2) + '\n');
  try {
    server = await startServer();
    const { chromium } = await loadPlaywright();
    browser = await chromium.launch({ headless: !args.headed, executablePath: args['executable-path'] || undefined });
    summary.browserLaunches = 1;
    for (const viewport of args.viewports) for (const id of args.shots) {
      const cellStart = performance.now(), errors = [];
      const cell = { id, viewport, ok: false, errors, requests: 0, mainNavigations: [], navigationCancellations: [] };
      const folder = args.viewports.length > 1 ? path.join(out, `${viewport.width}x${viewport.height}`) : out;
      mkdirSync(folder, { recursive: true });
      let context, collecting = true;
      let flushPendingOptionalConsole = () => {};
      try {
        // Reuse the expensive browser process; isolate storage, listeners, focus and fixtures.
        context = await browser.newContext({ viewport,
          reducedMotion: args['reduced-motion'] || 'no-preference', forcedColors: args['forced-colors'] || 'none',
          ...(args.phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true }
            // the audit's phone cell is flagged a phone by ui-bench, so it has to be a touch screen too
            : args.audit && viewport.width === 844 && viewport.height === 390 ? { isMobile: true, hasTouch: true } : {}) });
        const page = await context.newPage();
        page.setDefaultTimeout(args.timeoutMs);
        // A control walk deliberately reloads the fixture. Preserve request/document
        // generations so an abort can be traced to that reload or to the preview owner.
        // Only an explicitly marked, completed fixture reload can classify its old-document
        // cancellations separately; every unproven request failure still fails the cell.
        const requestEvidence = new WeakMap();
        let mainNavigationGeneration = 0, documentGeneration = 0, mainNavigationInProgress = false;
        let lastMainNavigation = null;
        let activeHarnessNavigation = null;
        const read = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };
        const documentUrl = () => read(() => page.url(), '');
        page.on('spaceface:bench-navigation-start', marker => {
          activeHarnessNavigation = { sequence: marker.sequence, url: marker.url, startedAt: new Date().toISOString(),
            fromDocumentUrl: documentUrl(), fromDocumentGeneration: documentGeneration, committed: false };
        });
        page.on('spaceface:bench-navigation-end', marker => {
          if (!activeHarnessNavigation || activeHarnessNavigation.sequence !== marker.sequence
            || activeHarnessNavigation.url !== marker.url) return;
          activeHarnessNavigation.committed = marker.committed === true;
          activeHarnessNavigation.completedAt = new Date().toISOString();
          activeHarnessNavigation = null;
        });
        page.on('framenavigated', frame => {
          if (!collecting || frame !== read(() => page.mainFrame())) return;
          documentGeneration++;
          mainNavigationInProgress = false;
          if (lastMainNavigation) {
            lastMainNavigation.committedAt = new Date().toISOString();
            lastMainNavigation.documentGeneration = documentGeneration;
            lastMainNavigation.committedUrl = read(() => frame.url(), '');
          }
        });
        const pendingOptionalConsole = [];
        const optionalResponseCredits = new Map();
        let optionalResponseCount = 0;
        const addOptionalResponseEvidence = href => {
          const pendingIndex = pendingOptionalConsole.findIndex(entry => entry.href === href);
          if (pendingIndex >= 0) {
            pendingOptionalConsole.splice(pendingIndex, 1);
            return;
          }
          if (optionalResponseCount >= MAX_OPTIONAL_RESPONSE_EVIDENCE) return;
          optionalResponseCredits.set(href, (optionalResponseCredits.get(href) || 0) + 1);
          optionalResponseCount++;
        };
        const consumeOptionalResponseEvidence = href => {
          const count = optionalResponseCredits.get(href) || 0;
          if (!count) return false;
          if (count === 1) optionalResponseCredits.delete(href);
          else optionalResponseCredits.set(href, count - 1);
          optionalResponseCount--;
          return true;
        };
        flushPendingOptionalConsole = () => {
          for (const entry of pendingOptionalConsole) errors.push({ ...entry.error, unmatchedOptional404: true });
          pendingOptionalConsole.length = 0;
        };
        page.on('pageerror', e => { if (collecting) errors.push({ kind: 'pageerror', message: e.message || String(e) }); });
        page.on('console', msg => {
          if (!collecting || msg.type() !== 'error') return;
          const url = consoleLocation(msg);
          const error = { kind: 'console', message: consoleText(msg), ...(url ? { url } : {}) };
          const resource = optionalResource(url, server.baseUrl);
          if (!resource || !isResource404Console(msg)) {
            errors.push(error);
            return;
          }
          if (consumeOptionalResponseEvidence(resource.href)) return;
          if (pendingOptionalConsole.length < MAX_PENDING_OPTIONAL_CONSOLE_ERRORS) {
            pendingOptionalConsole.push({ href: resource.href, error });
          } else {
            errors.push({ ...error, unmatchedOptional404: true });
          }
        });
        page.on('request', request => {
          cell.requests = Math.min(cell.requests + 1, MAX_PAGE_REQUESTS);
          if (!collecting) return;
          const startedAt = Date.now();
          const frame = read(() => request.frame());
          const isMainNavigation = !!frame && read(() => request.isNavigationRequest(), false)
            && frame === read(() => page.mainFrame());
          if (isMainNavigation) {
            mainNavigationGeneration++;
            mainNavigationInProgress = true;
            lastMainNavigation = { generation: mainNavigationGeneration, startedAt: new Date(startedAt).toISOString(),
              fromDocumentUrl: documentUrl(), fromDocumentGeneration: documentGeneration, url: request.url(),
              harnessNavigation: activeHarnessNavigation?.url === request.url() ? activeHarnessNavigation : null };
            if (cell.mainNavigations.length < MAX_NAVIGATION_EVIDENCE) cell.mainNavigations.push(lastMainNavigation);
          }
          requestEvidence.set(request, { startedAt, url: request.url(), documentUrl: documentUrl(),
            frameUrl: read(() => request.frame().url()), documentGeneration, mainNavigationGeneration,
            mainNavigationInProgress, isMainNavigation, inMainFrame: !!frame && frame === read(() => page.mainFrame()) });
        });
        page.on('requestfailed', request => {
          if (!collecting) return;
          const start = requestEvidence.get(request), failedAt = Date.now();
          errors.push({ kind: 'requestfailed', url: request.url(), message: request.failure()?.errorText || 'request failed',
            provenance: { startedAt: start ? new Date(start.startedAt).toISOString() : null,
              failedAt: new Date(failedAt).toISOString(), elapsedMs: start ? failedAt - start.startedAt : null,
              startUrl: start?.url || null, startDocumentUrl: start?.documentUrl || null,
              startFrameUrl: start?.frameUrl || null, startDocumentGeneration: start?.documentGeneration ?? null,
              startInMainFrame: start?.inMainFrame === true,
              startMainNavigationGeneration: start?.mainNavigationGeneration ?? null,
              currentDocumentUrl: documentUrl(), currentDocumentGeneration: documentGeneration,
              currentMainNavigationGeneration: mainNavigationGeneration, mainNavigationInProgress,
              lastMainNavigation: lastMainNavigation ? { ...lastMainNavigation } : null,
              resourceType: read(() => request.resourceType()), method: read(() => request.method()),
              probeMode: (args.walk || args.focus) ? 'synthetic-control-walk' : 'arrival-capture' } });
          if (start?.isMainNavigation && start.mainNavigationGeneration === mainNavigationGeneration) {
            mainNavigationInProgress = false;
            if (lastMainNavigation) lastMainNavigation.failedAt = new Date(failedAt).toISOString();
          }
        });
        page.on('response', response => {
          const url = response.url();
          if (!collecting || response.status() < 400) return;
          const resource = optionalResource(url, server.baseUrl);
          const method = responseMethod(response);
          if (resource && response.status() === 404 && method === 'GET') {
            addOptionalResponseEvidence(resource.href);
            return;
          }
          errors.push({ kind: 'http', status: response.status(), url, method: method || 'unknown' });
        });
        const result = await timeout(shoot(page, id, folder, `${server.baseUrl}tools/ui-bench.html`),
          args.timeoutMs, `Cell ${id} exceeded ${args.timeoutMs}ms; remaining cells can still run`);
        // A Chrome resource error may arrive before its response event. Only a
        // response observed in this page can close that candidate.
        flushPendingOptionalConsole();
        for (let index = 0; index < errors.length;) {
          const classification = benchNavigationCancellation(errors[index], cell.mainNavigations, server.baseUrl);
          if (!classification || cell.navigationCancellations.length >= MAX_NAVIGATION_CANCELLATIONS) { index++; continue; }
          cell.navigationCancellations.push({ ...errors[index], classification });
          errors.splice(index, 1);
        }
        Object.assign(cell, result, { ok: result?.ok === true && errors.length === 0 });
      } catch (error) {
        flushPendingOptionalConsole();
        errors.push({ kind: 'harness', message: error?.message || String(error) });
      }
      finally {
        flushPendingOptionalConsole();
        collecting = false; // Context teardown cancels pending requests; that is not a screen defect.
        if (context) {
          try { await timeout(context.close(), 5000, 'Context cleanup timed out'); }
          catch (error) { errors.push({ kind: 'cleanup', message: error.message }); cell.ok = false; }
        }
        cell.durationMs = performance.now() - cellStart;
        summary.cells.push(cell); save();
      }
    }
  } catch (error) { summary.errors.push(error?.message || String(error)); }
  finally {
    if (browser) {
      try { await timeout(browser.close(), 5000, 'Browser cleanup timed out'); }
      catch (error) { summary.errors.push(error.message); }
    }
    if (server) {
      try { await timeout(server.close(), 5000, 'Server cleanup timed out'); }
      catch (error) { summary.errors.push(error.message); }
    }
    summary.durationMs = performance.now() - started;
    summary.ok = summary.errors.length === 0 && summary.cells.length === args.shots.length * args.viewports.length
      && summary.cells.length > 0 && summary.cells.every(c => c.ok && c.errors.length === 0);
    save();
  }
  return summary;
}
