#!/usr/bin/env node
// Photograph the game's REAL screen modules over stills. Never boot the game to photograph a menu.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listShotIds, resolveShot } from './lib/uiBenchCatalog.mjs';
import { parseBenchArgs, runUiBenchBatch } from './lib/uiBenchBatch.mjs';
import { createBenchArrival } from './lib/uiBenchArrival.mjs';
import { findBannedPlayerWords } from './lib/playerWords.mjs';
import { judgeAudit, formatAudit } from './lib/uiBenchAudit.mjs';
import { PNG } from 'pngjs';
import { readLock, stale } from './lib/gameLockOwnership.mjs';
import {
  BENCH_OPENERS, classifyRing, focusLimit, formatFocusVerdict, judgeArrowMoves, judgeFocusStop, judgePadGraph,
  imageDiffPixels, judgeTabOrder, ringBandContrast,
} from '../tools/ui-bench-controls.js';

// Yield only while a game boot holds the machine lock (replays and tests take headless slots, not the lock).
// Lead 2026-12-07: at idle priority on the busy shared machine, one station shot ran past 280 s and timed
// out with no output; at normal priority the same shot and focus walk finished in 232 s.
if (gameBootRunning()) { try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch { /* yield to the game */ } }
const ROOT = fileURLToPath(new URL('../', import.meta.url));
function gameBootRunning() { const owner = readLock(); return !!owner && !stale(owner); }
// --audit is this file's flag, not parseBenchArgs': parseOptions throws on an unknown flag.
const argv = process.argv.slice(2);
const audit = argv.includes('--audit');
const args = parseBenchArgs(audit ? argv.filter(a => a !== '--audit') : argv);
args.audit = audit;
// The audit's default route: the six screens the bench prints as its examples, at desk, small and
// phone sizes, in seconds with no game boot. An explicit --viewports or --shot keeps its choice.
if (audit) {
  if (!argv.some(a => a.startsWith('--viewport'))) {
    args.viewports = [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 844, height: 390 }];
    args.viewport = args.viewports[0];
  }
  if (!args.shots.length) args.shots = ['pause', 'settings', 'flight', 'station-market', 'title', 'chart'];
}
process.env.SPACEFACE_PLAYER_STORE_DIR = '';

if (args.list) {
  console.log('ui-bench screens (real DOM over a still — no game boot):\n');
  const groups = new Map();
  for (const id of listShotIds()) {
    const shot = resolveShot(id), key = [shot.screen, shot.tab || '', shot.overlay || '', shot.focus || ''].join('|');
    if (!groups.has(key)) groups.set(key, { shot, ids: [] });
    groups.get(key).ids.push(id);
  }
  for (const { shot, ids } of groups.values()) {
    const extra = [shot.tab && `tab ${shot.tab}`, shot.overlay, shot.focus && `focus ${shot.focus}`].filter(Boolean).join(', ');
    console.log(`  ${ids.join(', ')}${extra ? `  (${extra})` : ''}`);
  }
  console.log('\n  node scripts/ui-bench.mjs --shot=pause,settings --viewports=960x540,1920x1080 --walk');
} else {
  const unknown = args.shots.filter(id => !resolveShot(id));
  if (unknown.length) throw new Error(`Unknown screen ${unknown.join(', ')}; use --list`);
  const { startBenchServer } = await import('./lib/benchServer.mjs');
  const sourceOverlay = args['baseline-source'] ? path.resolve(ROOT, args['baseline-source']) : null;
  if (sourceOverlay && !path.relative(ROOT, sourceOverlay).replaceAll('\\', '/').startsWith('.devshots/')) {
    throw new Error('--baseline-source must name an ignored manifest under .devshots/');
  }
  const startSelectedServer = () => startBenchServer({ sourceOverlay });
  if (!args.shots.length) {
    const server = await startSelectedServer();
    const base = `${server.baseUrl}tools/ui-bench.html`;
    console.log('ui-bench is serving. Open a screen directly:');
    for (const id of ['pause', 'settings', 'flight', 'station-market', 'title', 'chart']) console.log(`  ${base}?screen=${id}&chrome=0`);
    console.log('\nIds: node scripts/ui-bench.mjs --list\nCtrl+C stops the server.');
    const stop = async () => { await server.close(); process.exitCode = 0; };
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
  } else {
    const { loadPlaywright } = await import('./lib/load-playwright.mjs');
    args.executablePath = process.env.SF_CHROMIUM || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
    const summary = await runUiBenchBatch({ args, root: ROOT, loadPlaywright, startServer: startSelectedServer, shoot });
    for (const cell of summary.cells) for (const error of cell.errors) console.error(`  ${cell.id}: ${error.kind}: ${error.message || error.url}`);
    for (const error of summary.errors) console.error(`ui-bench: ${error}`);
    console.log(`\nBatch report: ${path.join(args.out || '.devshots/ui-bench', 'report.json')}`);
    process.exitCode = summary.ok ? 0 : 1;
  }
}

async function shoot(page, id, outDir, base) {
  const started = Date.now();
  const viewport = page.viewportSize() || { width: 1920, height: 1080 };
  // The audit's phone cell is 844x390 landscape at pixel ratio 1 (lead 22:15): mount the phone
  // layout, keep image pixels equal to CSS pixels.
  const auditPhone = args.audit && viewport.width === 844 && viewport.height === 390;
  const bg = args.bg ? `&bg=${encodeURIComponent(bgUrl(args.bg))}` : '';
  const phone = args.phone || auditPhone ? '&phone=1' : '';
  const extra = args.query ? `&${args.query}` : '';
  const worstCase = args['worst-case'] ? '&worstCase=1' : '';
  const url = `${base}?screen=${encodeURIComponent(id)}&chrome=0${phone}${extra}${worstCase}${bg}`;
  const restoreArrival = await createBenchArrival(page, url, { timeoutMs: args.timeoutMs });
  await restoreArrival();
  await settleAnimations(page);
  const file = path.join(outDir, `${safeName(id)}.png`);
  await page.screenshot({ path: file, timeout: args.timeoutMs });
  const report = await page.evaluate(() => window.BENCH.report());
  // Words a player must never read, checked against what the screen actually shows.
  report.bannedWords = findBannedPlayerWords(await page.evaluate(() => document.body.innerText))
    .map(hit => `"${hit.word}" (${hit.why}): …${hit.excerpt}…`);
  const effectiveMode = await page.evaluate(() => ({
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    forcedColors: matchMedia('(forced-colors: active)').matches,
    locale: document.documentElement.dataset.locale || document.documentElement.lang,
  }));
  console.log(`\n${id}  ${path.relative(ROOT, file)}  ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (report.broken) {
    console.log(`  NOT MOUNTABLE  ${report.broken}\n  Live route: node scripts/ui-look.mjs --only=${id}`);
    return { ok: false, report, file: path.relative(ROOT, file) };
  }
  if (report.overlay) console.log(`  overlay: ${report.overlay}`);
  if (report.visualFactoryFallbacks != null) console.log(`  visual fallbacks: ${report.visualFactoryFallbacks}`);
  let findingCount = printFindings(report);
  console.log('  Open this PNG and look at it.');
  // The audit block prints for every shot (--shot, --walk and --audit alike); only --audit folds
  // its hard lines into the cell's ok, so no existing caller's exit code changes.
  const auditResult = await screenAudit(page, { id, viewport, file });
  for (const line of formatAudit(auditResult)) console.log(line);
  findingCount += auditResult.hard.length;
  if (args.probe) await probe(page, args.probe);
  const walked = args.walk ? await walk(page, id, outDir, restoreArrival) : null;
  findingCount += walked?.actions.reduce((n, row) => n + (row.controlReachability?.length || 0), 0) || 0;
  findingCount += walked?.auditHard || 0;
  const focused = (args.walk || args.focus) ? await focusWalk(page, id, restoreArrival) : null;
  findingCount += focused?.traps.length || 0;
  // A flight shot whose HUD is not on screen, or whose HUD breaks the CX-138 inventory/seat,
  // is a failed photograph even though the page rendered cleanly.
  const hudBroken = (report.hudHidden?.length || 0) + (report.hudInventory?.length || 0);
  const auditHard = auditResult.hard.length + (walked?.auditHard || 0);
  return { ok: (!walked || walked.complete) && (!focused || focused.ok) && hudBroken === 0
      && (!args.audit || auditHard === 0),
    report, effectiveMode, findingCount, auditHard, file: path.relative(ROOT, file), walk: walked, focus: focused,
    visualReview: 'required; empty geometry findings do not prove a good picture' };
}

async function settleAnimations(page) {
  await page.evaluate(async () => {
    for (let pass = 0; pass < 3; pass++) {
      // Scroll- and view-driven animations show where the scroller sits; finishing one paints its
      // end state (e.g. Help's section row faded on its left edge at scroll 0), so leave them.
      const running = document.getAnimations()
        .filter(a => a.playState === 'running' && (!a.timeline || a.timeline === document.timeline));
      for (const animation of running) {
        if (animation.effect?.getTiming?.().iterations === Infinity) animation.pause();
        else { try { animation.finish(); } catch { /* unresolved effect */ } }
      }
      if (!running.length) break;
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
    }
    // Async posters (decoding="async", e.g. the Save/Load hull) and rAF text effects (orrery decrypt,
    // rolling counters) are not Web Animations, so finish() never reaches them: wait for every shown
    // image to decode and for the page text to hold still, each with a short cap.
    const capped = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))]);
    const shown = [...document.images].filter(img => img.getAttribute('src') && !img.hidden);
    await capped(Promise.all(shown.map(img => (img.complete ? Promise.resolve() : new Promise(resolve => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
    })).then(() => img.decode()).catch(() => {}))), 4000);
    // Fast path: most screens have no text effect running, so one frame-plus-a-beat of identical
    // text with no decrypt noise glyphs (text.js NOISE blocks) is enough. Only a moving page pays
    // for the 120ms quiet polls; a once-a-second clock rarely ticks inside the 50ms sample.
    const NOISE_BLOCKS = /[\u2596-\u259F]/;
    const textQuietBy = Date.now() + 2500;
    let last = document.body.innerText;
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 50)));
    const sample = document.body.innerText;
    const moving = sample !== last || NOISE_BLOCKS.test(sample);
    last = sample;
    for (let still = moving ? 0 : 2; still < 2 && Date.now() < textQuietBy;) {
      await new Promise(resolve => setTimeout(resolve, 120));
      const now = document.body.innerText;
      still = now === last ? still + 1 : 0;
      last = now;
      // A live ticker (clock, sim readout) never holds still: past the longest decrypt run
      // (~300ms + 70ms stagger per cell) with no noise glyphs left, stop waiting on it.
      if (Date.now() > textQuietBy - 1700 && !NOISE_BLOCKS.test(now)) break;
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

// The screen audit block: collect the visible runs from the live page (tools/ui-bench-controls.js
// collectAuditText), then judge them against the composited screenshot just written
// (scripts/lib/uiBenchAudit.mjs). Runs on the settled picture, after the screenshot, before anything
// else touches the page. NOT MOUNTABLE screens are skipped: shoot() returns before this is called.
async function screenAudit(page, { id, viewport, file, label }) {
  const collected = await page.evaluate(async ({ bars }) => {
    const controls = await import('/tools/ui-bench-controls.js');
    return { audit: controls.collectAuditText(document, { barSelectors: bars }), screenText: controls.screenTextForAudit(document) };
  }, { bars: ['#action-bar', '.sx-dock'] });
  const png = PNG.sync.read(readFileSync(file));
  return judgeAudit({
    id, viewport, png, file: label || path.relative(ROOT, file),
    records: collected.audit.records, usedColors: collected.audit.usedColors,
    tokenColors: collected.audit.tokenColors, screenText: collected.screenText,
  });
}

async function probe(page, selector) {
  const rows = await page.evaluate(async sel => {
    const out = []; let nodes;
    if (sel.startsWith('js:')) {
      try {
        // Existing developer-only diagnostic escape hatch; never player-truth evidence.
        // eslint-disable-next-line no-eval
        const value = await eval(sel.slice(3));
        return [{ note: typeof value === 'string' ? value : JSON.stringify(value) }];
      } catch (error) { return [{ error: error.message }]; }
    }
    if (sel.startsWith('text:')) {
      const needle = sel.slice(5).toLowerCase();
      nodes = [...document.querySelectorAll('body *')].filter(el => [...el.childNodes]
        .some(n => n.nodeType === 3 && n.nodeValue && n.nodeValue.toLowerCase().includes(needle)));
    } else { try { nodes = document.querySelectorAll(sel); } catch { return [{ error: 'bad selector' }]; } }
    for (const el of [...nodes].slice(0, 12)) {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      out.push({ tag: el.tagName.toLowerCase(), cls: (typeof el.className === 'string' ? el.className : '').slice(0, 70),
        box: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`,
        display: s.display, position: s.position, overflow: s.overflow, bg: (s.backgroundImage || '').slice(0, 64),
        flex: s.flex, minHeight: s.minHeight, height: s.height, gridArea: s.gridArea === 'auto / auto / auto / auto' ? '' : s.gridArea,
        parent: el.parentElement ? `${el.parentElement.tagName.toLowerCase()}.${String(el.parentElement.className || '').split(/[ \t]+/)[0]} ${getComputedStyle(el.parentElement).display} ${Math.round(el.parentElement.getBoundingClientRect().height)}h` : '' });
    }
    return out;
  }, selector).catch(error => [{ error: error.message }]);
  console.log(`  probe ${selector}: ${rows.length} match${rows.length === 1 ? '' : 'es'}`);
  for (const row of rows) {
    if (row.error) { console.log(`    ${row.error}`); continue; }
    if (row.note !== undefined) { console.log(`    ${row.note}`); continue; }
    console.log(`    ${row.tag}.${row.cls}\n      box ${row.box}  display:${row.display} position:${row.position} overflow:${row.overflow}`);
    if (row.bg && row.bg !== 'none') console.log(`      background-image ${row.bg}`);
    console.log(`      flex:${row.flex} min-height:${row.minHeight} height:${row.height}${row.gridArea ? ` grid-area:${row.gridArea}` : ''}\n      in ${row.parent}`);
  }
}

async function walk(page, id, outDir, restoreArrival) {
  const viewport = page.viewportSize() || { width: 1920, height: 1080 };
  let auditHard = 0;
  const controls = await page.evaluate(() => window.BENCH.controls());
  const limit = Math.min(controls.length, args.max), actions = [], errors = [];
  console.log(`  controls: ${controls.length}${controls.length > limit ? ` (trying ${limit}; --max= raises it)` : ''}`);
  for (let cursor = 0; cursor < limit; cursor++) {
    const inventory = controls[cursor];
    const { index, label: inventoryLabel, identity } = inventory;
    const row = { index, identity, inventoryLabel, status: 'untried' };
    actions.push(row);
    try {
      // A mount is navigation, not isolation: screen singletons, owners and their state survive
      // BENCH.goto. Start each control in a fresh document at the exact original fixture URL.
      await restoreArrival();
      await settleAnimations(page);
      const arrival = await page.evaluate(() => window.BENCH.signature());
      const hoveredControl = await controlFromInventory(page, 'hover', inventory);
      if (!hoveredControl.found) {
        row.missingAt = 'arrival';
        const message = `inventory control "${inventoryLabel || '(unlabeled)'}" is absent after reset; left untried`;
        errors.push({ index, identity, kind: 'missing-control', message });
        console.log(`  UNTRIED  ${message}`);
        continue;
      }
      const label = hoveredControl.label || inventoryLabel;
      row.label = label;
      await page.waitForTimeout(80);
      const hovered = await page.evaluate(() => window.BENCH.signature());
      const hoverEffect = describe(arrival, hovered), name = (label || '(unlabeled)').slice(0, 36).padEnd(36);
      row.hover = hoverEffect;
      if (hoverEffect !== 'no visible change' && hoverEffect !== 'disabled') {
        const hoverFile = path.join(outDir, `${safeName(id)}--hover-${String(index + 1).padStart(2, '0')}-${slug(label || String(index))}.png`);
        await page.screenshot({ path: hoverFile, timeout: args.timeoutMs });
        row.hoverFile = path.relative(ROOT, hoverFile);
        console.log(`  ${name} hover  ${hoverEffect}  ${row.hoverFile}`);
        await restoreArrival();
        await settleAnimations(page);
      }
      const beforeClick = await page.evaluate(() => window.BENCH.signature());
      const clickedControl = await controlFromInventory(page, 'click', inventory);
      if (!clickedControl.found) {
        row.missingAt = 'click';
        const message = `inventory control "${label || '(unlabeled)'}" disappeared before click; click left untried`;
        errors.push({ index, identity, kind: 'missing-control', message });
        console.log(`  UNTRIED  ${message}`);
        continue;
      }
      row.attempted = true;
      row.activationMethod = 'HTMLElement.click() — behavior-only; pointer reachability is measured separately';
      await page.waitForTimeout(160);
      await settleAnimations(page);
      const clicked = await page.evaluate(() => window.BENCH.signature()), clickEffect = describe(beforeClick, clicked);
      row.click = clickEffect;
      row.status = 'attempted';
      row.controlReachability = await page.evaluate(() => window.BENCH.reachability());
      for (const finding of row.controlReachability) console.log(`  UNREACHABLE after ${label}  ${finding}`);
      if (clickEffect === 'no visible change' || clickEffect === 'disabled') {
        console.log(`  ${name} synthetic activation  ${clickEffect}`);
        continue;
      }
      const clickFile = path.join(outDir, `${safeName(id)}--${String(index + 1).padStart(2, '0')}-${slug(label || 'control')}.png`);
      await page.screenshot({ path: clickFile, timeout: args.timeoutMs }); row.clickFile = path.relative(ROOT, clickFile);
      console.log(`  ${name} synthetic activation  ${clickEffect}  ${row.clickFile}`);
      // The same audit on each click-state PNG, labelled with that PNG's path (brief §3 step 3).
      const stateAudit = await screenAudit(page, { id, viewport, file: clickFile, label: path.relative(ROOT, clickFile) });
      for (const line of formatAudit(stateAudit)) console.log(line);
      auditHard += stateAudit.hard.length;
    } catch (error) {
      const message = error.message.split('\n')[0];
      errors.push({ index, identity, kind: 'probe-error', message });
      console.log(`  control ${index + 1} probe failed: ${message}`);
    }
  }
  console.log('  Open every PNG this walk printed. Each line is one control synthetically activated from the arrival screen; this is behavior evidence, not pointer proof.');
  const attempted = actions.filter(row => row.attempted).length;
  return { complete: limit === controls.length && errors.length === 0, total: controls.length, attempted, auditHard,
    untried: controls.length - attempted,
    activation: 'HTMLElement.click() behavior only; it does not prove a trusted pointer can reach the control',
    actions, errors };
}

// The keyboard and pad walk. It adds to the click walk, never replaces it: clicks answer "does the control
// do something", this answers "can a keyboard or pad player get to it". Each part starts from a fresh
// arrival (T3) so a stop focused in one part cannot leak into the next. Pad Accept is the browser's
// click() on the focused node (input.js padAccept), proven by scripts/check-gamepad-screens.mjs.
function inInventory(key) { return typeof key === 'string' && !key.startsWith('?'); }

async function focusWalk(page, id, restoreArrival) {
  const started = Date.now();
  const viewport = page.viewportSize() || { width: 1920, height: 1080 };
  const phone = !!args.phone || viewport.width < 700;
  const limit = focusLimit({ phone, viewport });
  const traps = [], notes = [];
  const addTraps = (list) => { for (const t of list) if (!traps.some(o => o.kind === t.kind && o.label === t.label && o.detail === t.detail)) traps.push(t); };
  // A fresh document without the picture-quiet wait: focus does not need the text effects to finish.
  const fresh = async () => {
    await restoreArrival();
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        if (a.effect?.getTiming?.().iterations === Infinity) a.pause(); else { try { a.finish(); } catch { /* unresolved effect */ } }
      }
    });
  };
  const controls = (fn, arg) => page.evaluate(async ({ fn, arg }) => (await import('/tools/ui-bench-controls.js'))[fn](document, arg), { fn, arg });
  const active = () => page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve()));
    return (await import('/tools/ui-bench-controls.js')).readActiveStop(document);
  });
  const press = async (key) => { await page.keyboard.press(key); return active(); };
  const signature = () => page.evaluate(() => window.BENCH.signature());
  const changed = (a, b) => a.screen !== b.screen || a.text !== b.text || a.popup !== b.popup || a.log !== b.log;

  // 1. TAB CYCLE, with the ring read at every stop.
  await fresh();
  const inventory = await controls('readFocusInventory');
  await controls('resetFocusStart');
  const cap = 2 * (inventory.length + 5);
  const forward = [], records = [];
  let closed = false;
  for (let n = 0; n < cap; n++) {
    const r = await press('Tab');
    const prev = r.prevKey === null || r.prevKey === undefined ? null : records.findLast(rec => rec.key === r.prevKey);
    if (prev && r.prevStyle && !prev.unfocused) {
      prev.unfocused = r.prevStyle;
      // A ring the control's own style does not show (a child, a pseudo-element, a lifted row) is still
      // a ring if the picture changes: compare the same box focused and unfocused.
      const css = classifyRing(prev.stop.style, prev.unfocused).kind;
      if ((css === 'none' || css === 'fill') && prev.image) {
        try {
          const clip = prev.image.clip;
          const still = PNG.sync.read(await page.screenshot({ clip, timeout: args.timeoutMs }));
          prev.pixelDiff = imageDiffPixels(prev.image.image, still);
        } catch { prev.pixelDiff = null; }
      }
    }
    if (r.state === 'body') { closed = true; break; } // headless wraps to the page: the cycle's end, not a loss (T4)
    if (forward.some(s => s.key === r.key)) { closed = r.key === forward[0].key; break; }
    const rec = { key: r.key, stop: r.stop, unfocused: null, image: null };
    // A spring or a transition may still be moving the control: read the box again until it holds still.
    for (let settle = 0; settle < 5; settle++) {
      const now = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
        const b = document.activeElement?.getBoundingClientRect?.();
        resolve(b ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height } : null);
      })));
      if (!now) break;
      const still = ['left', 'top', 'width', 'height'].every(k => Math.abs(now[k] - rec.stop.rect[k]) < 0.5);
      rec.stop.rect = now;
      if (still) break;
    }
    const rr = rec.stop.rect;
    const clip = { x: Math.max(0, Math.floor(rr.left - 16)), y: Math.max(0, Math.floor(rr.top - 16)) };
    clip.width = Math.min(viewport.width, Math.ceil(rr.right + 16)) - clip.x;
    clip.height = Math.min(viewport.height, Math.ceil(rr.bottom + 16)) - clip.y;
    if (!r.stop.hiddenBy && clip.width > 0 && clip.height > 0 && records.length < 120) {
      try { const image = PNG.sync.read(await page.screenshot({ clip, timeout: args.timeoutMs })); rec.image = { image, clip: { ...clip }, origin: { x: clip.x, y: clip.y }, scale: image.width / clip.width }; }
      catch { rec.image = null; }
    }
    records.push(rec);
    forward.push({ key: r.key, label: r.stop.label });
  }
  const ring = { visible: 0, total: records.length, weakest: null, unmeasured: 0, unmeasuredWhy: 'no screenshot' };
  let smallest = null;
  for (const rec of records) {
    let kind = classifyRing(rec.stop.style, rec.unfocused);
    if (kind.kind === 'none' && rec.pixelDiff >= 8) { kind = { kind: 'fill', color: null, width: 0, expand: 0 }; }
    let ringContrast = null;
    if (kind.kind === 'outline' || kind.kind === 'shadow') {
      if (kind.color && rec.image) {
        const rr = rec.stop.rect, e = kind.expand;
        ringContrast = ringBandContrast(rec.image.image, rec.image.origin,
          { left: rr.left - e, top: rr.top - e, right: rr.right + e, bottom: rr.bottom + e }, kind.color, rec.image.scale)?.ratio ?? null;
      }
    }
    if (kind.kind !== 'none') ring.visible++;
    if (typeof ringContrast === 'number') { if (!ring.weakest || ringContrast < ring.weakest.ratio) ring.weakest = { ratio: ringContrast, label: rec.stop.label }; }
    else ring.unmeasured++;
    const verdict = judgeFocusStop({ ...rec.stop, ring: kind, ringContrast }, { phone, viewport });
    addTraps(verdict.traps);
    for (const note of verdict.notes) if (!notes.includes(note)) notes.push(note);
    const w = Math.round(rec.stop.rect.width), h = Math.round(rec.stop.rect.height);
    if (!rec.stop.hiddenBy && w > 0 && h > 0 && (!smallest || Math.min(w, h) < Math.min(smallest.width, smallest.height))) smallest = { width: w, height: h, label: rec.stop.label };
  }
  if (ring.unmeasured) ring.unmeasuredWhy = records.some(rec => rec.image) ? 'fill change or browser default' : 'no screenshot';

  // 2. SHIFT+TAB: from the first stop, the exact reverse.
  let reverse = [];
  if (forward.length && closed) {
    await fresh();
    await controls('resetFocusStart');
    const first = await press('Tab');
    reverse = first.state === 'stop' ? [{ key: first.key, label: first.stop.label }] : [];
    for (let n = 0; n < cap && reverse.length < forward.length; n++) {
      const r = await press('Shift+Tab');
      if (r.state === 'body') continue;
      if (reverse.some(s => s.key === r.key)) break;
      reverse.push({ key: r.key, label: r.stop.label });
    }
  }

  // 3. ARROW KEYS from each of the first --max stops, each from a refocused stop.
  await fresh();
  const arrivalScreen = (await signature()).screen;
  const moves = [], arrowReached = new Set();
  const arrowStops = forward.filter(s => inInventory(s.key));
  for (const stop of arrowStops.slice(0, args.max)) {
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      if (!(await controls('focusInventoryKey', stop.key))) break;
      const r = await press(key);
      const move = { from: stop.label, key, to: stop.label, toState: 'same' };
      if (r.state === 'body') { move.to = ''; move.toState = 'body'; }
      else if (r.key !== stop.key) { move.to = r.stop.label; move.toState = 'stop'; move.hiddenBy = r.stop.hiddenBy; if (inInventory(r.key)) arrowReached.add(r.key); }
      moves.push(move);
    }
    if ((await signature()).screen !== arrivalScreen) await fresh();
  }
  if (arrowStops.length > args.max) notes.push(`arrow moves skipped past --max (${args.max} of ${arrowStops.length} stops)`);
  addTraps(judgeArrowMoves(moves));
  addTraps(judgeTabOrder({ forward, reverse, closed, inventory, arrowReached: [...arrowReached] }));

  // 4. PAD GRAPH: the game's own targeting over the screen's pad-focusable list.
  await fresh();
  const pad = await page.evaluate(async () => {
    try {
      const input = await import('/src/ui/input.js');
      const c = await import('/tools/ui-bench-controls.js');
      const screens = document.getElementById('screens');
      const here = window.BENCH.screen;
      const root = screens?.querySelector(`[data-screen="${here}"]`)
        || [...(screens?.querySelectorAll('[data-screen]') || [])].find(el => el.style.display !== 'none') || screens || document.body;
      const all = input.listGamepadFocusables(root);
      const shown = all.filter(el => c.isVisibleElement(el, window));
      const label = el => c.controlLabel(el) || el.getAttribute('title') || el.tagName.toLowerCase();
      const hits = [];
      const nodes = shown.map((el, id) => {
        const edges = {};
        for (const dir of ['up', 'down', 'left', 'right']) {
          const to = input.padFocusTarget(all, el, dir);
          const at = to ? shown.indexOf(to) : -1;
          edges[dir] = at >= 0 ? at : null;
          if (to && at < 0) hits.push({ from: label(el), dir, to: label(to), why: c.hiddenReason(to, window) || 'not shown' });
          else if (to) { to.focus({ preventScroll: true }); if (document.activeElement !== to) hits.push({ from: label(el), dir, to: label(to), why: 'refuses focus' }); }
        }
        return { id, label: label(el), edges };
      });
      return { nodes, hits };
    } catch (error) { return { error: String(error.message || error).split('\n')[0] }; }
  });
  let padReport;
  if (pad.error) {
    padReport = { items: 0, reached: 0, deadEnds: 0, error: pad.error };
    addTraps([{ kind: 'PAD LOAD', label: '', detail: `pad targeting did not load: ${pad.error}` }]);
  } else {
    const verdict = judgePadGraph(pad.nodes);
    addTraps(verdict.traps);
    for (const hit of pad.hits) addTraps([{ kind: 'HIDDEN', label: hit.from, detail: `d-pad ${hit.dir} lands on "${hit.to}", which is unusable (${hit.why})` }]);
    padReport = { items: pad.nodes.length, reached: verdict.reached, deadEnds: verdict.deadEnds };
  }

  // 5. ACCEPT: Enter and Space on button stops.
  await fresh();
  const accept = { tried: 0, acted: 0 };
  const buttons = forward.filter(s => inInventory(s.key));
  const isButton = await page.evaluate(async (keys) => {
    const c = await import('/tools/ui-bench-controls.js');
    const els = c.focusInventoryElements(document), all = c.readFocusInventory(document).map(row => row.key);
    return keys.map(k => { const el = els[all.indexOf(k)]; return !!el && (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button')
      && !el.disabled && el.getAttribute('aria-disabled') !== 'true'; });
  }, buttons.map(s => s.key));
  const testable = buttons.filter((_, i) => isButton[i]).slice(0, args.max);
  // Enter and Space must reach the control as a click (a pad's Accept is that same click). The click is
  // caught and stopped on the way, so nothing opens and no reload is needed between stops; a custom key
  // handler that acts without a click is told by a picture change instead.
  const armAccept = () => page.evaluate(() => {
    window.__sfAcceptClicks = 0;
    window.addEventListener('click', (event) => { window.__sfAcceptClicks++; event.preventDefault(); event.stopImmediatePropagation(); }, true);
  });
  await armAccept();
  for (const stop of testable) {
    accept.tried++;
    let acted = false;
    for (const key of ['Enter', 'Space']) {
      if (!(await controls('focusInventoryKey', stop.key))) break;
      const before = await signature();
      await page.evaluate(() => { window.__sfAcceptClicks = 0; });
      await page.keyboard.press(key);
      await active();
      const clicks = await page.evaluate(() => window.__sfAcceptClicks);
      if (clicks > 0) { acted = true; break; }
      if (changed(before, await signature())) { acted = true; await fresh(); await armAccept(); break; }
    }
    if (acted) accept.acted++;
    else addTraps([{ kind: 'ACCEPT DEAD', label: stop.label, detail: 'Enter and Space do not activate it' }]);
  }

  // 6. BACK: Escape, then the screen's own Back or Close control (the bench has no input router).
  const screen = resolveShot(id)?.screen || id;
  const opener = BENCH_OPENERS[screen];
  let back = 'none (root screen)';
  await fresh();
  const spy = () => page.evaluate(() => {
    const bus = window.__BENCH_BUS;
    window.__sfBackKeys = [];
    window.__sfBackRoot = document.querySelector('#screens [data-screen]');
    if (bus && !bus.__sfSpied) { const emit = bus.emit; bus.emit = function (key, payload) { window.__sfBackKeys.push(key); return emit.call(this, key, payload); }; bus.__sfSpied = true; }
  });
  const returned = async (before) => page.evaluate((b) => {
    const gone = !document.querySelector(`#screens [data-screen="${b.screen}"]`) || window.BENCH.screen !== b.screen;
    // The bench's stub manager pops by mounting the screen again: a new root node is a pop.
    const remounted = !!window.__sfBackRoot && !window.__sfBackRoot.isConnected;
    return gone || remounted || (window.__sfBackKeys || []).some(k => /^ui:(pop|close|replace)Screen$/.test(k));
  }, before);
  await spy();
  const sig0 = await signature();
  await page.keyboard.press('Escape');
  const afterEscape = await active();
  if (opener) {
    await page.waitForTimeout(100);
    if (await returned(sig0)) back = `to ${opener} (Escape)`;
    else {
      await fresh(); await spy();
      const clicked = await page.evaluate(() => {
        // A control whose own action is back/close wins over one that only has the word in its text
        // (a "Close" choice in a camera row is not the way out of the screen).
        const all = [...document.querySelectorAll('#screens button, #screens [role="button"], #screens a')].filter(e => e.getClientRects().length);
        const el = all.find(e => /^(back|close)$/.test(e.dataset?.action || ''))
          || all.find(e => /\b(back|close)\b/i.test((e.getAttribute('aria-label') || e.textContent || '').trim()));
        if (el) el.click();
        return !!el;
      });
      await page.waitForTimeout(100);
      if (clicked && await returned(sig0)) back = `to ${opener} (Back control)`;
      else { back = 'stranded'; addTraps([{ kind: 'BACK stranded', label: screen, detail: `neither Escape nor a Back control returned to ${opener}` }]); }
    }
  } else if (afterEscape.state === 'stop' && afterEscape.stop.hiddenBy) {
    back = 'stranded';
    addTraps([{ kind: 'BACK stranded', label: afterEscape.stop.label, detail: `Escape leaves focus on something hidden (${afterEscape.stop.hiddenBy})` }]);
  }

  const report = {
    id, viewport, phone,
    tab: { labels: forward.map(s => s.label), closed },
    reverse: { count: reverse.length, matches: !traps.some(t => t.kind === 'REVERSE ORDER' || (t.kind === 'KEYBOARD-TRAP')) },
    arrows: { moves: moves.length, lost: moves.filter(m => m.toState === 'body').length },
    pad: padReport, accept, back,
    boxes: { smallest, limit },
    ring, notes, traps,
  };
  console.log(formatFocusVerdict(report));
  console.log(`  (focus walk ${((Date.now() - started) / 1000).toFixed(1)}s)`);
  return { ok: traps.length === 0, ...report, arrows: { ...report.arrows, list: moves.length }, findings: traps };
}

async function controlFromInventory(page, action, { index, identity }) {
  return page.evaluate(({ action, index, identity }) => {
    const resolve = window.BENCH[action];
    const semantic = resolve(identity);
    if (semantic.found) return semantic;
    // Duplicate identities are intentionally not resolved by the generic helper. Use their saved
    // position only when a fresh inventory confirms the exact same identity still occupies it.
    if (window.BENCH.controls()[index]?.identity === identity) return resolve(index);
    return semantic;
  }, { action, index, identity });
}

function describe(before, after) {
  if (after.disabled) return 'disabled';
  const notes = [];
  if (before.screen !== after.screen) notes.push(`opened ${after.screen}`);
  if (before.text !== after.text) notes.push('picture changed');
  if (before.popup !== after.popup) notes.push(after.popup > before.popup ? 'opened a layer' : 'closed a layer');
  if (before.log !== after.log && !notes.length) notes.push('asked for something; the picture stayed');
  return notes.length ? notes.join('; ') : 'no visible change';
}
function printFindings(report) {
  const rows = [['tangled', 'ON TOP OF'], ['buried', 'BURIED'], ['severed', 'CUT OFF'], ['overlaps', 'OVERLAP'],
    ['clipped', 'CLIPPED'], ['offscreen', 'OFF FRAME'], ['dead', 'EMPTY BOX'], ['controlReachability', 'UNREACHABLE'],
    ['hudHidden', 'HUD HIDDEN'], ['hudInventory', 'HUD CONTRACT'],
    ['bannedWords', 'BANNED WORD']];
  let total = 0;
  for (const [key, tag] of rows) for (const row of report[key] || []) { console.log(`  ${tag}  ${row}`); total++; }
  if (Number.isFinite(report.hudCoverage)) console.log(`  HUD coverage  ${report.hudCoverage}% of the picture`);
  if (!total) console.log('  measured: no tangled, buried, cut-off or offscreen type, no empty boxes, no banned words, and primary controls reachable');
  return total;
}
function bgUrl(value) {
  if (/^https?:\/\//.test(value) || value.startsWith('/') || value.startsWith('../')) return value;
  return `../${value.replace(/^\.\//, '')}`;
}
function safeName(id) { return String(id).replace(/[^a-z0-9_-]+/gi, '-'); }
function slug(value) { return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'control'; }
