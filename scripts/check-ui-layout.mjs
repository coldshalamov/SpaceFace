// check-ui-layout.mjs — geometric forensics over the live UI.
//
// Runs the same boot/open/close machinery as the UI grammar matrix, but instead of measuring
// type and budget it measures what the player's eye sees: text drawn under painted boxes,
// controls a click cannot reach, hover tooltips rendered UNDER the card that raised them,
// text clipped by its own container, and elements drawn off the viewport.
//
// The layout kit check (fh2-d-layout-kit-check) rides on the same probe: every registered
// surface (the manifest in ui-grammar-surfaces.mjs — there is no second screen list) is
// measured at every shown size (1280x720, 1920x1080, 2560x1440, 390x844 phone) and judged
// by judgeKitLayout: no child box exceeds its parent, no two interactive boxes overlap, no
// text box is clipped without a full-text path, and every control is at least 44px on touch.
// The per-screen size checks (new-game, station missions, mobile screens/receipts) measure
// screens that are rows in this same manifest; screens join the kit by moving onto the
// primitives, not by joining a second list here. The fh2-d-layout-kit-move-pause-settings
// screens (pause, settings, save-load, help) are folded in by name below: KIT_MOVE_SCREENS
// pins those four rows in the manifest, so dropping one fails the manifest audit instead of
// silently leaving the kit check without the screens it was built for. The swarm screens
// (game-over, crucible-results, pilot-cards) are pinned the same way in
// KIT_MOVE_SWARM_SCREENS, and the scrollWidth spill pass runs over the union of both
// rosters — a swarm screen spilling sideways is measured, not just presence-asserted.
//
// Every finding names the surface, the victim element, and the element covering it, so a row
// is a work order, not a mood.
//
// Usage:
//   node scripts/check-ui-layout.mjs                  all automatable surfaces, all show sizes
//   node scripts/check-ui-layout.mjs --only=title,flight
//   node scripts/check-ui-layout.mjs --only=title --sizes=1280x720,390x844
//   node scripts/check-ui-layout.mjs --viewport=1280x720   one size only (gates that pin a size)
//   node scripts/check-ui-layout.mjs --json=.devshots/ui-layout/report.json
//   node scripts/check-ui-layout.mjs --pixels         also measure text against the drawn ground
//   node scripts/check-ui-layout.mjs --headed
//
// Exit: 1 when any reachable surface produced findings — the same expected-red queue contract
// as the grammar matrix. NOT in the `check` chain; run it by name.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUTOMATABLE_SURFACES, auditManifest, orderForOneBoot, SURFACES } from './ui-grammar-surfaces.mjs';
import {
  dedupeFindings,
  hoverBegin,
  hoverDiff,
  hoverTriggers,
  judgeKitLayout,
  layoutProbe,
  SHOW_SIZES,
  summarizeFindings,
} from './lib/ui-layout-measure.mjs';
import { LEGIBILITY_PROBE, legibilityFindings } from './lib/ui-legibility.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

const args = parseArgs(process.argv.slice(2));

const HOVER_SETTLE_MS = 320;
const SETTLE_MS = 500;
const PIXEL_DIR = path.resolve(ROOT, '.devshots/ui-layout');

const KIT_MOVE_SCREENS = ['pause', 'settings', 'save-load', 'help'];
const KIT_MOVE_SWARM_SCREENS = ['game-over', 'crucible-results', 'pilot-cards'];
const KIT_OVERFLOW_SCREENS = [...KIT_MOVE_SCREENS, ...KIT_MOVE_SWARM_SCREENS];

try {
  const problems = auditManifest(SURFACES);
  for (const id of [...KIT_MOVE_SCREENS, ...KIT_MOVE_SWARM_SCREENS]) {
    if (!AUTOMATABLE_SURFACES.some((s) => s.id === id)) {
      problems.push(`kit-move screen '${id}' is missing from the automatable surface list (kit-move rows must stay in the kit check)`);
    }
  }
  if (problems.length) {
    console.error('FAIL check:ui:layout — the surface manifest itself is malformed:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
  } else {
    const selected = args.only
      ? AUTOMATABLE_SURFACES.filter((s) => args.only.includes(s.id))
      : AUTOMATABLE_SURFACES;
    if (args.only && selected.length !== args.only.length) {
      const missing = args.only.filter((id) => !selected.some((s) => s.id === id));
      throw new Error(`--only names unknown surface(s): ${missing.join(', ')}`);
    }
    const viewports = args.viewport
      ? [normalizeSize(args.viewport)]
      : (args.sizes ? args.sizes.map(normalizeSize) : SHOW_SIZES.map(normalizeSize));
    const report = await auditAllSurfaces(selected, viewports);
    printReport(report);
    if (args.json) writeJson(args.json, report);
    process.exitCode = report.surfacesWithFindings > 0 || report.surfacesOpened < report.expectedOpens ? 1 : 0;
  }
} catch (error) {
  console.error(error && error.stack ? error.stack : String(error));
  process.exitCode = 1;
}

// ------------------------------------------------------------------ args

function parseSize(text, flag) {
  const m = /^(\d+)x(\d+)$/.exec(text);
  if (!m) throw new Error(`${flag} expects WxH sizes, e.g. --viewport=1280x720`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

/** A phone-width size boots as a touch device (the game's mobile mode keys off coarse
 * pointer detection at boot, so a narrow desktop window is not a phone). */
function normalizeSize(size) {
  return { width: size.width, height: size.height, touch: size.touch === true || size.width <= 480 };
}

function parseArgs(argv) {
  const parsed = { headed: argv.includes('--headed'), json: null, only: null, pixels: argv.includes('--pixels'), viewport: null, sizes: null };
  for (const arg of argv) {
    if (arg.startsWith('--json=')) parsed.json = arg.slice('--json='.length);
    if (arg.startsWith('--only=')) parsed.only = arg.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean);
    if (arg.startsWith('--viewport=')) parsed.viewport = parseSize(arg.slice('--viewport='.length), '--viewport');
    if (arg.startsWith('--sizes=')) {
      parsed.sizes = arg.slice('--sizes='.length).split(',').map((s) => s.trim()).filter(Boolean)
        .map((s) => parseSize(s, '--sizes'));
      if (!parsed.sizes.length) throw new Error('--sizes names no sizes');
    }
  }
  if (parsed.viewport && parsed.sizes) throw new Error('--viewport and --sizes are mutually exclusive');
  return parsed;
}

// ------------------------------------------------------------------ runtime audit

/** Every registered surface at every shown size, one boot pass per size, merged by screen. */
async function auditAllSurfaces(surfaces, viewports) {
  const bySurface = new Map();
  let surfacesOpened = 0;
  let totalFindings = 0;
  const ruleCounts = {};
  for (const viewport of viewports) {
    const run = await auditAtViewport(surfaces, viewport);
    surfacesOpened += run.surfacesOpened;
    totalFindings += run.totalFindings;
    for (const [rule, count] of Object.entries(run.ruleCounts)) {
      ruleCounts[rule] = (ruleCounts[rule] || 0) + count;
    }
    const sizeKey = `${viewport.width}x${viewport.height}`;
    for (const result of Object.values(run.results)) {
      let entry = bySurface.get(result.surfaceId);
      if (!entry) {
        entry = { surfaceId: result.surfaceId, found: false, byViewport: {}, findings: [] };
        bySurface.set(result.surfaceId, entry);
      }
      entry.byViewport[sizeKey] = { found: result.found, error: result.error || null, findings: result.findings };
      entry.found = entry.found || result.found;
      for (const finding of result.findings) entry.findings.push({ ...finding, viewport: sizeKey });
    }
  }
  const results = Object.fromEntries(bySurface);
  return {
    results,
    viewports,
    surfacesOpened,
    expectedOpens: surfaces.length * viewports.length,
    surfacesWithFindings: Object.values(results).filter((entry) => entry.findings.length > 0).length,
    totalFindings,
    ruleCounts,
  };
}

async function auditAtViewport(surfaces, viewport) {
  const {
    closeSurface,
    ensureFlightIdle,
    openBootWithRetry,
    openSurface,
    startFreshServer,
  } = await import('./capture-ui-matrix.mjs');
  const { loadPlaywright } = await import('./lib/load-playwright.mjs');
  const { chromium } = await loadPlaywright({ disposableScratch: true });

  // One shown size per boot pass. The caller picks the sizes: the kit show sizes by
  // default, or one pinned size (--viewport) for gates recorded at a single size.
  const touch = viewport.touch === true || viewport.width <= 480;
  const kitFindingsFor = (probe) => judgeKitLayout({
    boxes: (probe && probe.kitBoxes) || [], touch, surfaceId: probe && probe.surfaceId,
  });
  const probeFindings = (probe) => [...((probe && probe.findings) || []), ...kitFindingsFor(probe)];
  const ordered = orderForOneBoot(surfaces);
  const preLaunchIds = new Set(ordered.filter((s) => s.entry.kind === 'boot' || s.entry.kind === 'boot-nested').map((s) => s.id));
  const destructive = ordered.filter((s) => s.destructive || s.isolatedBoot);
  const mainRun = ordered.filter((s) => !preLaunchIds.has(s.id) && !s.destructive && !s.isolatedBoot);
  let stopAtMenu = null;
  if (mainRun.length === 0) {
    const checksNewGame = ordered.some(s => preLaunchIds.has(s.id)
      && (s.id === 'new-game' || s.entry.parent === 'new-game'));
    stopAtMenu = checksNewGame ? 'new-game' : 'title';
  }

  const results = {};
  const record = (surface, result) => {
    result.findings = dedupeFindings(result.findings || []);
    results[surface.id] = result;
    const n = result.findings.length;
    const mark = !result.found ? 'no ' : n ? `${String(n).padStart(2)} ` : 'ok ';
    const at = `${surface.id}@${viewport.width}x${viewport.height}`;
    console.log(`  ${mark} ${at.padEnd(32)}${result.found ? (n ? `findings` : '') : `— ${result.error || 'not opened'}`}`);
    for (const finding of result.findings.slice(0, 6)) {
      console.log(`       ${finding.rule.padEnd(17)} ${finding.victim}${finding.occluder ? `  under ${finding.occluder}` : ''}${finding.detail ? `  (${finding.detail})` : ''}`);
    }
    if (n > 6) console.log(`       … ${n - 6} more`);
  };

  const auditSurface = async (page, surface, context = {}) => {
    const opened = await openSurface(page, surface, context);
    if (!opened.ok) {
      return { surfaceId: surface.id, found: false, error: opened.reason, findings: [] };
    }
    // Async content (save strips, contract rows, populated lists) lands after the open latch —
    // a probe on the first paint measures a surface the player never sees.
    await page.waitForTimeout(SETTLE_MS);
    const probe = await page.evaluate(layoutProbe, {
      surfaceId: surface.id,
      selectors: surface.root || [],
    });
    const findings = probeFindings(probe);
    if (probe.found && KIT_OVERFLOW_SCREENS.includes(surface.id)) {
      findings.push(...await hOverflowFindings(page, surface));
    }
    // The rendered-pixel pass (`--pixels`): geometry cannot see text that is under nothing but
    // still unreadable because of what is DRAWN behind it. Only run on surfaces we opened.
    if (args.pixels && probe.found) {
      try {
        const shot = await page.screenshot({ type: 'png' });
        const candidates = await page.evaluate(LEGIBILITY_PROBE, { selectors: surface.root || [] });
        const pixelFindings = legibilityFindings(shot, candidates);
        if (pixelFindings.length) {
          // The gate emits the frame it judged: a finding without the picture is a rumour, and the
          // stills loop (docs/UI_VISUAL_ITERATION.md) is what an agent is supposed to look at.
          mkdirSync(PIXEL_DIR, { recursive: true });
          const file = path.join(PIXEL_DIR, `${surface.id}.pixels.png`);
          writeFileSync(file, shot);
          for (const finding of pixelFindings) finding.evidence = file;
        }
        findings.push(...pixelFindings);
      } catch (error) {
        findings.push({ rule: 'text-against-render', victim: surface.id, detail: `pixel pass failed: ${error && error.message ? error.message : String(error)}` });
      }
    }
    if (probe.found) {
      findings.push(...await hoverPass(page, surface, findings));
    }
    return { surfaceId: surface.id, found: probe.found, error: probe.error || null, findings };
  };

  // Hover pass: for each real pointer hover, whatever the hover reveals must be topmost at its
  // own centre. A tip hit-testing under its own panel is the "mouseover box under the box" bug.
  // A lit hover plate covering text that was clean at rest is caught by re-running the geometry
  // probe while the pointer is down and keeping only the findings the hover induced.
  const hoverPass = async (page, surface, restFindings) => {
    const findings = [];
    const restKeys = new Set((restFindings || []).map((f) => `${f.rule}|${f.victim}|${f.occluder || ''}`));
    const triggers = await page.evaluate(hoverTriggers, surface.root || []);
    for (const trigger of triggers) {
      try {
        await page.evaluate(hoverBegin);
        await page.mouse.move(trigger.x, trigger.y);
        await page.waitForTimeout(HOVER_SETTLE_MS);
        const revealed = await page.evaluate(hoverDiff);
        const underHover = await page.evaluate(layoutProbe, {
          surfaceId: surface.id,
          selectors: surface.root || [],
        });
        for (const finding of probeFindings(underHover)) {
          const key = `${finding.rule}|${finding.victim}|${finding.occluder || ''}`;
          if (restKeys.has(key)) continue;
          restKeys.add(key); // a hover defect reported once, not once per trigger
          findings.push({ ...finding, detail: `while hovering ${trigger.path}${trigger.text ? ` "${trigger.text}"` : ''}${finding.detail ? ` — ${finding.detail}` : ''}` });
        }
        for (const el of revealed) {
          if (el.buriedBy) {
            findings.push({
              rule: 'hover-buried',
              victim: `${el.path}${el.text ? ` "${el.text}"` : ''} (hover of ${trigger.path}${trigger.text ? ` "${trigger.text}"` : ''})`,
              occluder: el.buriedBy,
            });
          }
          if (el.clippedAway) {
            findings.push({
              rule: 'hover-clipped',
              victim: `${el.path}${el.text ? ` "${el.text}"` : ''} (hover of ${trigger.path}${trigger.text ? ` "${trigger.text}"` : ''})`,
              occluder: `clipped by ${el.clippedAway}`,
            });
          }
          if (el.offscreen) {
            findings.push({
              rule: 'hover-offscreen',
              victim: `${el.path}${el.text ? ` "${el.text}"` : ''} (hover of ${trigger.path})`,
              detail: `rect ${el.rect.left},${el.rect.top} ${el.rect.w}x${el.rect.h}`,
            });
          }
        }
        await page.mouse.move(0, 0);
        await page.waitForTimeout(60);
      } catch (error) {
        findings.push({ rule: 'hover-error', victim: `${trigger.path} on ${surface.id}`, detail: error.message });
      }
    }
    return findings;
  };

  // Kit-move spill measurement (fh2-d-layout-kit-move-pause-settings fix round): a real
  // scrollWidth pass over the four kit screens at each measured size. The kit geometry
  // rules exempt a spill inside a scrollable ancestor (paint-cropped), so a too-wide row
  // in a scrolling stack could pass unmeasured; this names every shown element whose own
  // content is wider than its box. An element that is itself a horizontal scroller is
  // exempt: its scrollWidth over clientWidth is how scrolling works.
  const hOverflowFindings = async (page, surface) => {
    const spills = await page.evaluate((selectors) => {
      const out = [];
      const roots = [];
      for (const sel of selectors || []) {
        try { for (const el of document.querySelectorAll(sel)) roots.push(el); } catch (_) {}
      }
      const label = (el) => {
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
        const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        return `${String(el.tagName || '').toLowerCase()}${cls ? '.' + cls : ''}${text ? ` "${text}"` : ''}`;
      };
      const seen = new Set();
      for (const root of roots) {
        for (const el of [root, ...root.querySelectorAll('*')]) {
          if (seen.has(el) || !(el.scrollWidth > el.clientWidth + 1) || !(el.clientWidth > 0)) continue;
          seen.add(el);
          const view = el.ownerDocument && el.ownerDocument.defaultView;
          const style = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(el) : null;
          if (style && (style.overflowX === 'auto' || style.overflowX === 'scroll')) continue;
          const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
          if (!rect || !(rect.width > 0 && rect.height > 0)) continue;
          out.push({ victim: label(el), detail: `scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}` });
          if (out.length >= 12) return out;
        }
      }
      return out;
    }, surface.root || []);
    return spills.map((spill) => ({ rule: 'h-overflow', victim: spill.victim, detail: spill.detail }));
  };

  let server = await startFreshServer();
  // The spawned static server can die mid-run (a wedged goto costs four 120 s retries of pure
  // waiting). Probe it before every boot and restart on a fresh port instead.
  const serverUrl = async () => {
    try {
      const response = await fetch(server.baseUrl, { signal: AbortSignal.timeout(8000) });
      if (response.ok) return server.baseUrl;
    } catch (_) {}
    console.warn('  !! dev server unresponsive — restarting it');
    server.kill();
    server = await startFreshServer();
    return server.baseUrl;
  };
  let browser = null;
  try {
    browser = await chromium.launch({ headless: !args.headed });
  } catch (error) {
    server.kill();
    throw new Error(`chromium.launch failed (server torn down): ${error.message}`);
  }

  console.log(`check:ui:layout — geometric forensics over ${surfaces.length} automatable surfaces`);
  console.log(`renderer: ${args.headed ? 'headed Chromium' : 'headless Chromium'} — viewport ${viewport.width}x${viewport.height}${touch ? ' (touch device)' : ''}\n`);

  try {
    const menuPhase = async (page, stageId) => {
      for (const surface of ordered) {
        if (!preLaunchIds.has(surface.id)) continue;
        const isStage = surface.id === stageId;
        const isChildOfStage = surface.entry.kind === 'boot-nested' && surface.entry.parent === stageId;
        if (!isStage && !isChildOfStage) continue;
        try {
          if (isStage) await page.waitForTimeout(SETTLE_MS);
          const result = isStage
            ? {
              surfaceId: surface.id,
              found: true,
              findings: probeFindings(await page.evaluate(layoutProbe, {
                surfaceId: surface.id, selectors: surface.root || [],
              })),
            }
            : await auditSurface(page, surface, { stage: stageId });
          if (isStage) {
            result.findings.push(...await hoverPass(page, surface));
          }
          record(surface, result);
          if (!isStage) await closeSurface(page, surface).catch(() => {});
        } catch (error) {
          record(surface, { surfaceId: surface.id, found: false, error: `menu phase: ${error.message}`, findings: [] });
        }
      }
    };

    let boot = null;
    try {
      if (preLaunchIds.size > 0 || mainRun.length > 0) {
        boot = await openBootWithRetry({
          browser, baseUrl: await serverUrl(), viewport, menuPhase, stopAtMenu,
        }, stopAtMenu ? 1 : undefined);
      }
    } catch (error) {
      // A diagnostic audit reports what it saw — a failed boot is a row, not the end of the run.
      console.warn(`  !! main boot failed: ${error.message}`);
      for (const surface of [...ordered.filter(s => preLaunchIds.has(s.id)), ...mainRun]) {
        if (!results[surface.id]) {
          record(surface, { surfaceId: surface.id, found: false, error: `boot failed: ${error.message}`, findings: [] });
        }
      }
    }
    try {
      if (boot) for (const surface of mainRun) {
        try {
          record(surface, await auditSurface(boot.page, surface));
        } catch (error) {
          record(surface, { surfaceId: surface.id, found: false, error: error.message, findings: [] });
        }
        const closed = await closeSurface(boot.page, surface).catch((error) => ({ ok: false, reason: error.message }));
        if (!closed.ok) console.warn(`  !! ${closed.reason} — later surfaces may be measured through it`);
        try {
          await ensureFlightIdle(boot.page);
        } catch (error) {
          console.warn(`  !! could not return to idle flight after ${surface.id}: ${error.message}`);
        }
      }
    } finally {
      if (boot) await boot.close().catch(() => {});
    }

    for (const surface of destructive) {
      let isolated = null;
      try {
        isolated = await openBootWithRetry({ browser, baseUrl: await serverUrl(), viewport });
      } catch (error) {
        record(surface, { surfaceId: surface.id, found: false, error: `boot failed: ${error.message}`, findings: [] });
      }
      if (!isolated) continue;
      try {
        record(surface, await auditSurface(isolated.page, surface));
      } catch (error) {
        record(surface, { surfaceId: surface.id, found: false, error: error.message, findings: [] });
      } finally {
        await isolated.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }

  let surfacesWithFindings = 0;
  let surfacesOpened = 0;
  let totalFindings = 0;
  const ruleCounts = {};
  for (const result of Object.values(results)) {
    if (result.found) surfacesOpened += 1;
    if (result.findings.length) surfacesWithFindings += 1;
    totalFindings += result.findings.length;
    for (const rule of Object.keys(summarizeFindings(result.findings))) {
      ruleCounts[rule] = (ruleCounts[rule] || 0) + summarizeFindings(result.findings)[rule];
    }
  }
  return { results, surfacesOpened, surfacesWithFindings, totalFindings, ruleCounts, viewport };
}

// ------------------------------------------------------------------ output

function printReport(report) {
  console.log('\nlayout forensics — summary');
  if (report.viewports && report.viewports.length) {
    console.log(`  sizes measured:     ${report.viewports.map((v) => `${v.width}x${v.height}`).join(', ')}`);
  }
  console.log(`  surfaces opened:    ${report.surfacesOpened}${report.expectedOpens ? ` of ${report.expectedOpens} screen-sizes` : ''}`);
  console.log(`  surfaces flagged:   ${report.surfacesWithFindings}`);
  console.log(`  findings (deduped): ${report.totalFindings}`);
  if (report.totalFindings) {
    console.log('  by rule:');
    for (const [rule, count] of Object.entries(report.ruleCounts).sort((a, b) => b[1] - a[1])) {
      console.log(`    ${rule.padEnd(18)} ${count}`);
    }
    const failing = [];
    for (const entry of Object.values(report.results || {})) {
      for (const [size, sized] of Object.entries(entry.byViewport || {})) {
        if (sized.findings && sized.findings.length) failing.push(`${entry.surfaceId}@${size}`);
      }
    }
    if (failing.length) {
      console.log('\n  failing screens (each finding above names the box that broke):');
      for (const name of failing) console.log(`    ${name}`);
    }
    console.log('\n  Each finding above names the victim and the element covering it.');
    console.log('  A surface that did not open is a reachability failure, not a clean row.');
  }
}

function writeJson(file, report) {
  const target = path.isAbsolute(file) ? file : path.join(ROOT, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(report, null, 2));
  console.log(`\njson: ${path.relative(ROOT, target)}`);
}
