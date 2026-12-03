#!/usr/bin/env node
// Photograph the game's REAL screen modules over stills. Never boot the game to photograph a menu.
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listShotIds, resolveShot } from './lib/uiBenchCatalog.mjs';
import { parseBenchArgs, runUiBenchBatch } from './lib/uiBenchBatch.mjs';
import { createBenchArrival } from './lib/uiBenchArrival.mjs';
import { findBannedPlayerWords } from './lib/playerWords.mjs';

try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch { /* yield to the game */ }
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = parseBenchArgs(process.argv.slice(2));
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
  const bg = args.bg ? `&bg=${encodeURIComponent(bgUrl(args.bg))}` : '';
  const phone = args.phone ? '&phone=1' : '';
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
  let findingCount = printFindings(report);
  console.log('  Open this PNG and look at it.');
  if (args.probe) await probe(page, args.probe);
  const walked = args.walk ? await walk(page, id, outDir, restoreArrival) : null;
  findingCount += walked?.actions.reduce((n, row) => n + (row.controlReachability?.length || 0), 0) || 0;
  // A flight shot whose HUD is not on screen, or whose HUD breaks the CX-138 inventory/seat,
  // is a failed photograph even though the page rendered cleanly.
  const hudBroken = (report.hudHidden?.length || 0) + (report.hudInventory?.length || 0);
  return { ok: (!walked || walked.complete) && hudBroken === 0, report, effectiveMode, findingCount, file: path.relative(ROOT, file), walk: walked,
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
    } catch (error) {
      const message = error.message.split('\n')[0];
      errors.push({ index, identity, kind: 'probe-error', message });
      console.log(`  control ${index + 1} probe failed: ${message}`);
    }
  }
  console.log('  Open every PNG this walk printed. Each line is one control synthetically activated from the arrival screen; this is behavior evidence, not pointer proof.');
  const attempted = actions.filter(row => row.attempted).length;
  return { complete: limit === controls.length && errors.length === 0, total: controls.length, attempted,
    untried: controls.length - attempted,
    activation: 'HTMLElement.click() behavior only; it does not prove a trusted pointer can reach the control',
    actions, errors };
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
