#!/usr/bin/env node
// Derives the wave table in src/ui/gameGraphWaves.js from the real import graph.
//
// The title chunk streams the game graph in while the player sits on the title. ESM evaluates a
// module once per URL and evaluates a module's imports first, so importing the graph's modules in
// DEPENDENCY (post-)ORDER breaks one ~900 ms evaluation burst into small bottom-up steps: each
// wave imports one module whose not-yet-evaluated imports are exactly the modules since the last
// wave, so a wave costs only its own increment.
//
// Roots, in the order the game has always evaluated them: src/main.js, then the presentation
// registry (the modules main.js does not import itself). three comes first on its own.
//
//   node scripts/gen-game-graph-waves.mjs          rewrite the generated table
//   node scripts/gen-game-graph-waves.mjs --check  reject stale output or invalid wave coverage
//   node scripts/gen-game-graph-waves.mjs --report print every wave's incremental size

import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// A committed export sits below the install. Resolve import-map URLs there without
// following any source or vendor paths back into the shared checkout.
const modules = createRequire(import.meta.url).resolve.paths('three').find(path =>
  path.endsWith('node_modules') && existsSync(path)) ?? join(ROOT, 'node_modules');
export function sourceModulePath(path) {
  return path.startsWith('node_modules/') ? join(modules, path.slice(13)) : join(ROOT, path);
}
const TARGET = join(ROOT, 'src/ui/gameGraphWaves.js');
const MODULES_TARGET = join(ROOT, 'src/ui/gameGraphModules.js');
const BEGIN = '// <generated:waves>';
const END = '// </generated:waves>';

/** Largest increment one wave may evaluate (raw source bytes). ~1.5-2.2 MB is 10-25 ms of eval. */
export const WAVE_TARGET_BYTES = 2_000_000;
export const WAVE_HARD_CEILING_BYTES = 2_200_000;
const FINAL_ROOTS = ['src/main.js', 'src/runtime/presentationRegistry.js'];

const IMPORT_RE = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'"`;()]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const MODULE_EXT_RE = /\.(m?js)$/i;

// One pass, strings kept: a line comment naming a folder with a star after its slash must not open a block comment.
function stripComments(source) {
  return source.replace(/(['"])(?:\\.|(?!\1)[^\\\n])*\1|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (m) => (m[0] === '/' ? m.replace(/[^\n]/g, ' ') : m));
}

function importmap() {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const m = html.match(/<script\s+type="importmap"[^>]*>([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]).imports || {} : {};
}

function resolveBare(spec, map) {
  let target = map[spec];
  if (target == null) {
    let best = 0;
    for (const key of Object.keys(map)) {
      if (key.endsWith('/') && spec.startsWith(key) && key.length > best) {
        best = key.length;
        target = map[key] + spec.slice(key.length);
      }
    }
  }
  return typeof target === 'string' && target.startsWith('./') ? posix.normalize(target.slice(2)) : null;
}

/** Static imports of one module as repo-relative paths, in source order. */
const importCache = new Map();
export function staticImportsOf(path, map) {
  if (importCache.has(path)) return importCache.get(path);
  const out = readImports(path, map);
  importCache.set(path, out);
  return out;
}
function readImports(path, map) {
  const abs = sourceModulePath(path);
  if (!existsSync(abs) || !MODULE_EXT_RE.test(path)) return [];
  const source = stripComments(readFileSync(abs, 'utf8'));
  const out = [];
  for (const m of source.matchAll(IMPORT_RE)) {
    const spec = m[1];
    const target = spec.startsWith('.')
      ? posix.normalize(posix.join(posix.dirname(path), spec))
      : resolveBare(spec, map);
    if (target && MODULE_EXT_RE.test(target)) out.push(target);
  }
  return out;
}

/** Dependency (post-)order of the closure of `roots`, ESM's own evaluation order. */
export function postOrder(roots, map, preloaded = new Set()) {
  const seen = new Set();
  const order = [];
  const visit = (path) => {
    if (seen.has(path) || preloaded.has(path)) return;
    seen.add(path);
    for (const dep of staticImportsOf(path, map)) visit(dep);
    order.push(path);
  };
  for (const root of roots) visit(root);
  return order;
}

/** Modules `entry` would evaluate that `seen` has not: its own dependency order, minus what ran. */
function increment(entry, map, seen) {
  return postOrder([entry], map, seen);
}

/** The title chunk's own closure: already evaluated when the first wave runs. */
export function titleClosure(map = importmap()) {
  return new Set(postOrder(['src/ui/bootEntry.js', 'src/ui/titleEntry.js'], map, new Set()));
}

export function computeWaves() {
  const map = importmap();
  // Each candidate can appear in many overlapping prefixes. Stat each file once.
  const sizes = new Map();
  const sizeOf = (p) => {
    if (!sizes.has(p)) sizes.set(p, statSync(sourceModulePath(p), { throwIfNoEntry: false })?.size ?? 0);
    return sizes.get(p);
  };
  const bytesOf = (list) => list.reduce((n, p) => n + sizeOf(p), 0);
  const threeEntry = resolveBare('three', map);
  const seen = titleClosure(map);
  const first = increment(threeEntry, map, seen);
  for (const m of first) seen.add(m);
  const waves = [{ specifier: 'three', modules: first.length, bytes: bytesOf(first) }];
  // The ORIGINAL evaluation order (main.js, then the registry), minus what already ran. Each step below is a
  // literal import whose unseen closure is EXACTLY the next slice of that order, in that order, so every
  // import cycle resolves the way it always has: cutting anywhere else would enter a cycle from the other side.
  const order = postOrder(FINAL_ROOTS, map, new Set(seen));
  const pushStep = (path, added) => {
    for (const m of added) seen.add(m);
    waves.push({ specifier: posix.relative('src/ui', path), modules: added.length, bytes: bytesOf(added), path });
  };
  let i = 0;
  while (i < order.length) {
    if (seen.has(order[i])) { i++; continue; }
    let best = null;
    let prefix = 0;
    for (let j = i; j < order.length; j++) {
      const path = order[j];
      prefix += sizeOf(path);
      if (prefix > WAVE_TARGET_BYTES && best) break;
      if (!path.startsWith('src/')) continue;
      const added = increment(path, map, seen);
      if (added.length !== j - i + 1 || added.some((m, k) => m !== order[i + k])) continue;
      best = { path, added };
    }
    if (!best) throw new Error('no entry reproduces the evaluation order at ' + order[i]);
    pushStep(best.path, best.added);
    i += best.added.length;
  }
  return waves;
}

/**
 * Every source module the game graph adds to the title chunk (what the waves evaluate), as specifiers
 * relative to src/ui. The title fetches these in the background, at low priority, from its first
 * interactive frame; evaluation stays one wave per presented frame.
 */
export function expectedModules() {
  const map = importmap();
  const title = titleClosure(map);
  const mods = postOrder(FINAL_ROOTS, map, title).filter((m) => m.startsWith('src/') && !title.has(m));
  const lines = mods.map((m) => '  ' + JSON.stringify(posix.relative('src/ui', m)) + ',');
  return '// Generated by scripts/gen-game-graph-waves.mjs from the import graph. Do not edit by hand;\n'
    + '// `node scripts/gen-game-graph-waves.mjs --check` fails when it drifts. Loaded only on the unbundled\n'
    + '// (source) route: the retail build lists its own chunks in the page instead (scripts/build-bundle.mjs).\n'
    + 'export const GAME_GRAPH_MODULES = Object.freeze([\n' + lines.join('\n') + '\n]);\n';
}

/** Consecutive steps share one wave while their increments fit: one wave in flight, small wave count. */
function groupSteps(steps) {
  const groups = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last && step.path && last.steps[0].path && last.bytes + step.bytes <= WAVE_TARGET_BYTES) {
      last.steps.push(step); last.bytes += step.bytes; last.modules += step.modules;
    } else groups.push({ steps: [step], bytes: step.bytes, modules: step.modules });
  }
  return groups;
}

const rel = (step) => (step.path ? posix.relative('src/ui', step.path) : 'three');
const importSpec = (step) => (step.path ? (rel(step).startsWith('.') ? rel(step) : './' + rel(step)) : 'three');

function render(steps) {
  const lines = [BEGIN, '// Generated by scripts/gen-game-graph-waves.mjs from the import graph. Do not edit by hand;',
    '// `node scripts/gen-game-graph-waves.mjs --check` fails when the table stops covering the graph.',
    'export const GAME_GRAPH_WAVES = Object.freeze(['];
  for (const group of groupSteps(steps)) {
    const specs = group.steps.map(importSpec);
    const id = JSON.stringify(group.steps[group.steps.length - 1].path || 'three');
    const load = specs.length === 1
      ? `() => import(${JSON.stringify(specs[0])})`
      : `async () => { ${specs.map((x) => `await import(${JSON.stringify(x)});`).join(' ')} }`;
    lines.push(`  Object.freeze({ id: ${id}, load: ${load} }),`);
  }
  lines.push(']);', END);
  return lines.join('\n');
}

export function expectedBlock() { return render(computeWaves()); }

/** The waves of a committed table: each wave's literal import specifiers as repo paths. */
export function parseTable(text) {
  const map = importmap();
  const three = resolveBare('three', map);
  return text.split('Object.freeze({ id:').slice(1).map((chunk) => [...chunk.matchAll(/import\("([^"]+)"\)/g)]
    .map((m) => (m[1] === 'three' ? three : posix.normalize(posix.join('src/ui', m[1])))));
}

/**
 * Validate a committed table against the live graph: it must still reach every module main.js and the
 * presentation registry reach, in dependency order (a wave only ever evaluates what earlier waves
 * left), and no wave may evaluate more than the ceiling. Returns a list of problems.
 */
export function validateTable(waveEntries) {
  const map = importmap();
  const problems = [];
  const sizeOf = (p) => { try { return statSync(sourceModulePath(p)).size; } catch { return 0; } };
  const seen = titleClosure(map);
  const three = resolveBare('three', map);
  waveEntries.forEach((entries, i) => {
    let bytes = 0;
    for (const entry of entries) {
      if (!existsSync(sourceModulePath(entry))) { problems.push('wave ' + i + ' names a module that does not exist: ' + entry); continue; }
      const added = postOrder([entry], map, seen);
      for (const m of added) seen.add(m);
      bytes += added.reduce((n, m) => n + sizeOf(m), 0);
    }
    // A wave that is ONE import may be a whole import cycle (a strongly connected group enters from one side or
    // not at all), which cannot be cut smaller without changing how the cycle resolves.
    if (bytes > WAVE_HARD_CEILING_BYTES && entries.length > 1) problems.push('wave ' + i + ' (' + entries[entries.length - 1] + ') evaluates ' + bytes + ' bytes, over the ' + WAVE_HARD_CEILING_BYTES + ' ceiling: run node scripts/gen-game-graph-waves.mjs');
  });
  const all = postOrder(FINAL_ROOTS, map, new Set());
  const missing = all.filter((m) => !seen.has(m));
  if (missing.length) problems.push(missing.length + ' modules are not in any wave (first: ' + missing[0] + '): run node scripts/gen-game-graph-waves.mjs');
  const flat = waveEntries.flat();
  if (flat[0] !== three) problems.push('the first wave must be the bare specifier three');
  if (flat[flat.length - 1] !== FINAL_ROOTS[FINAL_ROOTS.length - 1]) problems.push('the last wave must be ' + FINAL_ROOTS[FINAL_ROOTS.length - 1]);
  if (!flat.includes(FINAL_ROOTS[0])) problems.push('main.js must be a wave: an early press imports it directly');
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const waves = computeWaves();
  if (process.argv.includes('--report')) {
    for (const g of groupSteps(waves)) console.log(String(g.bytes).padStart(9), String(g.modules).padStart(5), g.steps.length + ' step(s) to', g.steps[g.steps.length - 1].path || 'three');
    console.log('waves', groupSteps(waves).length, 'steps', waves.length, 'max', Math.max(...groupSteps(waves).map((g) => g.bytes)));
    process.exit(0);
  }
  const block = render(waves);
  const text = readFileSync(TARGET, 'utf8');
  const a = text.indexOf(BEGIN);
  const b = text.indexOf(END);
  if (a < 0 || b < a) { console.error('gameGraphWaves.js has no generated markers'); process.exit(1); }
  const current = text.slice(a, b + END.length);
  if (process.argv.includes('--check')) {
    const entries = parseTable(current);
    const problems = validateTable(entries);
    if (current.replaceAll('\r\n', '\n') !== block) problems.push('src/ui/gameGraphWaves.js is stale');
    if (problems.length) { for (const p of problems) console.error('[game-graph-waves] ' + p); process.exit(1); }
    const haveMods = existsSync(MODULES_TARGET) ? readFileSync(MODULES_TARGET, 'utf8') : '';
    if (haveMods !== expectedModules()) { console.error('[game-graph-waves] src/ui/gameGraphModules.js is stale; run node scripts/gen-game-graph-waves.mjs'); process.exit(1); }
    console.log('game graph wave table ok (' + entries.length + ' waves)');
  } else {
    writeFileSync(TARGET, text.slice(0, a) + block + text.slice(b + END.length));
    writeFileSync(MODULES_TARGET, expectedModules());
    console.log('wrote ' + groupSteps(waves).length + ' waves');
  }
}

/**
 * ESM evaluates a module after its imports, except inside an import cycle, where the module entered first
 * runs LAST and its partner reads it before it is initialised. Entering the graph in waves instead of from
 * main.js changes which member of a cycle is entered first. Returns the back edges (importer, dependency
 * evaluated after it) of the wave order that the original main.js order does not have: each is a module
 * whose cycle partner now initialises in the opposite order.
 */
export function newCycleOrderHazards(waveEntries) {
  const map = importmap();
  const position = (order) => new Map(order.map((m, i) => [m, i]));
  const backEdges = (order) => {
    const at = position(order);
    const out = new Set();
    for (const importer of order) {
      for (const dep of staticImportsOf(importer, map)) {
        if (at.has(dep) && at.get(dep) > at.get(importer)) out.add(importer + ' -> ' + dep);
      }
    }
    return out;
  };
  const seen = titleClosure(map);
  const newOrder = [...seen];
  for (const entry of waveEntries.flat()) {
    const added = postOrder([entry], map, seen);
    for (const m of added) { seen.add(m); newOrder.push(m); }
  }
  const oldOrder = postOrder([...FINAL_ROOTS], map, new Set());
  const before = backEdges(oldOrder);
  return [...backEdges(newOrder)].filter((edge) => !before.has(edge));
}
