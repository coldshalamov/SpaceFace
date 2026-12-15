// Auto-generates docs/EVENT_ROUTING.md, docs/SYSTEM_REGISTRY.md and docs/MODULE_MAP.md by scanning src/.
// Run: `npm run build:indexes` (or `node scripts/build-code-index.mjs`).
//
// Why this exists: the codebase has 187+ bus events across 408+ subscription sites with no
// routing map. Agents tracing "who emits combat:fire / who handles it" had to grep 400+ sites
// fresh every time. This regenerates the map in <100ms so it never rots.
//
// Zero dependencies (Node built-ins only), matches the repo's check-script convention.
// Scans src/**/*.js for: bus.emit('event:name') / .on('event:name') / add('event:name', ...)
// and sim/schedule.js for the system list + update order. Emits markdown tables.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PRODUCTION_INIT_ORDER,
  PRODUCTION_UPDATE_ORDER,
} from '../src/runtime/authoritativeSystemManifest.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SRC = join(ROOT, 'src');

// --- file walker (recursive, .js only) ---
function walkJs(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkJs(p, out);
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

// --- event extraction ---
// Matches: bus.emit('x:y'), this.bus.emit("x:y"), ctx.bus.emit('x:y'), .emit('x:y'),
//          bus.on('x:y'), .on('x:y'), add('x:y', ...), bus.once('x:y')
const EVENT_NAME = '[a-z][a-zA-Z0-9]*:[a-zA-Z][a-zA-Z0-9]*';
const EMIT_RE = new RegExp(`\\.emit\\(\\s*['"](${EVENT_NAME})['"]`, 'g');
const SUB_RE = new RegExp(`\\.on(?:ce)?\\(\\s*['"](${EVENT_NAME})['"]`, 'g');
const ADD_RE = new RegExp(`\\badd\\(\\s*['"](${EVENT_NAME})['"]`, 'g');

function scanFile(path, namedSystems) {
  const src = readFileSync(path, 'utf8');
  for (const [, name] of src.matchAll(/name:\s*['"]([\w-]+)['"]/g)) {
    if (!namedSystems.has(name)) namedSystems.set(name, path);
  }
  const lines = src.split(/\r?\n/);
  const emits = [];
  const subs = [];
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    // skip comment-only lines (cheap pre-filter; // at start after whitespace)
    const trimmed = line.trimStart();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    let m;
    EMIT_RE.lastIndex = 0;
    while ((m = EMIT_RE.exec(line)) !== null) emits.push({ event: m[1], line: lineNo });
    SUB_RE.lastIndex = 0;
    while ((m = SUB_RE.exec(line)) !== null) subs.push({ event: m[1], line: lineNo, kind: 'on' });
    ADD_RE.lastIndex = 0;
    while ((m = ADD_RE.exec(line)) !== null) subs.push({ event: m[1], line: lineNo, kind: 'add' });
  });
  return { emits, subs, lineCount: lines.length };
}

function rel(p) { return relative(ROOT, p).split(sep).join('/'); }

function shortRel(p) {
  // "src/systems/combat.js" → "systems/combat.js"; "src/render/vfx.js" → "render/vfx.js"
  return rel(p).replace(/^src\//, '');
}

// Code-point comparison so ordering does not depend on the platform's locale or path separator.
function comparePaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// --- registry order (shared schedule) ---
function parseRegistry() {
  return {
    initOrder: [...PRODUCTION_INIT_ORDER],
    updateOrder: [...PRODUCTION_UPDATE_ORDER],
  };
}

// Map slot name → likely file. Most systems live in src/systems/<name>.js; some differ.
const slotToFile = {
  flight: ['systems/flightV3.js'],
  ai: ['systems/tacticalAI.js'],
  render: ['render/renderer.js'],
  vfx: ['render/vfx.js'],
  feel: ['render/feel.js'],
  audio: ['audio/audioSystem.js'],
  ui: ['ui/uiRoot.js'],
  save: ['save/saveSystem.js'],
  core: ['core/coreSystem.js'],
  physics: ['core/physics.js'],
  input: ['systems/input.js'],
};

function findFile(slot, namedSystems) {
  const candidates = slotToFile[slot] || [`systems/${slot}.js`, `${slot}.js`];
  for (const c of candidates) {
    const full = join(SRC, c);
    try { statSync(full); return full; } catch { /* try next */ }
  }
  return namedSystems.get(slot);
}

// The UPDATE_ORDER array uses the resolved slot variables (aiSlot, flightSlot). Normalize to the
// canonical slot name so the table reads "ai" / "flight" and resolves to the LIVE file.
function normalizeSlot(slot) {
  if (slot === 'aiSlot') return 'ai';
  if (slot === 'flightSlot') return 'flight';
  return slot;
}

// --- render (pure: no file writes, deterministic output) ---
// One entry per file (in scan order), with a count when a file has several sites for the event.
function siteFiles(sites) {
  const counts = new Map();
  for (const x of sites) counts.set(x.file, (counts.get(x.file) || 0) + 1);
  return [...counts].map(([file, n]) => `\`${file}\`${n > 1 ? ` ×${n}` : ''}`).join(', ') || '—';
}

export function renderCodeIndex() {
  const files = walkJs(SRC).sort((a, b) => comparePaths(rel(a), rel(b)));
  const byEvent = new Map(); // event → { emitters: [{file,line}], subscribers: [{file,line,kind}] }
  const byFile = new Map(); // file → { emits:[], subs:[] }
  const namedSystems = new Map();

  for (const f of files) {
    const info = scanFile(f, namedSystems);
    byFile.set(f, info);
    const { emits, subs } = info;
    for (const e of emits) {
      if (!byEvent.has(e.event)) byEvent.set(e.event, { emitters: [], subscribers: [] });
      byEvent.get(e.event).emitters.push({ file: shortRel(f), line: e.line });
    }
    for (const s of subs) {
      if (!byEvent.has(s.event)) byEvent.set(s.event, { emitters: [], subscribers: [] });
      byEvent.get(s.event).subscribers.push({ file: shortRel(f), line: s.line, kind: s.kind });
    }
  }

  const events = [...byEvent.keys()].sort();
  const { initOrder, updateOrder } = parseRegistry();

  // --- EVENT_ROUTING.md ---
  const evLines = [];
  evLines.push('# Event Routing Map — auto-generated');
  evLines.push('');
  evLines.push('> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Scans `src/**/*.js` for');
  evLines.push("> `bus.emit`/`.on`/`add('event', ...)` sites. Use this to trace any event end-to-end:");
  evLines.push('> who emits it, who subscribes. Companion to `docs/MODULE_MAP.md` and');
  evLines.push('> `design/EVENT_TAXONOMY.md` (which covers only the telemetry-sink subset).');
  evLines.push('> This is a static source index: dynamic names, bus taps, and consumers in scripts or tests');
  evLines.push('> are not listed. A missing endpoint does not establish that an event is unused.');
  evLines.push('>');
  evLines.push(`> ${events.length} events · ${[...byEvent.values()].reduce((a, e) => a + e.emitters.length + e.subscribers.length, 0)} routing sites.`);
  evLines.push('');
  evLines.push('## By event (alphabetical)');
  evLines.push('');
  // Files, not line numbers: the gate checks this product, and a line number moves with every unrelated edit.
  evLines.push('| Event | Emitters (file) | Subscribers (file) |');
  evLines.push('|---|---|---|');
  for (const ev of events) {
    const { emitters, subscribers } = byEvent.get(ev);
    const e = siteFiles(emitters);
    const s = siteFiles(subscribers);
    evLines.push(`| \`${ev}\` | ${e} | ${s} |`);
  }
  evLines.push('');
  evLines.push('## Events with no statically indexed emitter');
  evLines.push('');
  const dead = events.filter((e) => byEvent.get(e).emitters.length === 0);
  if (dead.length) {
    for (const e of dead) evLines.push(`- \`${e}\` — ${byEvent.get(e).subscribers.length} subscriber(s)`);
  } else {
    evLines.push('(none)');
  }
  evLines.push('');
  evLines.push('## Events with no statically indexed subscriber');
  evLines.push('');
  const orphan = events.filter((e) => byEvent.get(e).subscribers.length === 0);
  if (orphan.length) {
    for (const e of orphan) evLines.push(`- \`${e}\` — ${byEvent.get(e).emitters.length} emitter(s)`);
  } else {
    evLines.push('(none)');
  }

  // --- SYSTEM_REGISTRY.md ---
  // For each system in update order: file, emits, subs, top events.
  const sysLines = [];
  sysLines.push('# System Registry — auto-generated');
  sysLines.push('');
  sysLines.push('> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Derives the system list,');
  sysLines.push('> init/update order, and per-system event emissions/subscriptions by scanning `src/`.');
  sysLines.push('> The init and update orders are projections of `src/sim/schedule.js`.');
  sysLines.push('>');
  sysLines.push('> The `flight` slot is always `flightV3` and the `ai` slot is always the tactical AI;');
  sysLines.push("> defaults: `aiBackend:'sg06-tactical'`, `physicsBackend:'rapier-dynamic'`.");
  sysLines.push('');
  sysLines.push('## Init order (registration order)');
  sysLines.push('');
  sysLines.push('```');
  sysLines.push(initOrder.map(normalizeSlot).join(' → '));
  sysLines.push('```');
  sysLines.push('');
  sysLines.push('## Update order (per-tick order)');
  sysLines.push('');
  sysLines.push('```');
  sysLines.push(updateOrder.map(normalizeSlot).join(' → '));
  sysLines.push('```');
  sysLines.push('');
  sysLines.push('## Per-system detail');
  sysLines.push('');
  sysLines.push('| Slot | Likely file | Emits (count) | Subscribes (count) | Top events |');
  sysLines.push('|---|---|---|---|---|');

  for (const rawSlot of updateOrder) {
    const slot = normalizeSlot(rawSlot);
    const f = findFile(slot, namedSystems);
    if (!f) { sysLines.push(`| \`${slot}\` | *(not found)* | — | — | — |`); continue; }
    const info = byFile.get(f);
    const emitCount = info.emits.length;
    const subCount = info.subs.length;
    // top events = most-emitted
    const evCount = new Map();
    for (const e of info.emits) evCount.set(e.event, (evCount.get(e.event) || 0) + 1);
    const top = [...evCount.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, 3)
      .map(([e, n]) => `\`${e}\`×${n}`)
      .join(', ');
    const fileLabel = slot === 'flight' || slot === 'ai' ? `\`${shortRel(f)}\` (+ legacy)` : `\`${shortRel(f)}\``;
    sysLines.push(`| \`${slot}\` | ${fileLabel} | ${emitCount} | ${subCount} | ${top || '—'} |`);
  }

  sysLines.push('');
  sysLines.push('## Render-phase order (every animation frame)');
  sysLines.push('');
  sysLines.push('`render.prepareFrame` → `render.drawPreparedFrame` (or `render.renderFrame`) → `vfx.update` → `feel.frame` → `ui.frame`');
  sysLines.push('');
  sysLines.push('See `src/runtime/presentationRegistry.js` `renderUpdate()` and root `AGENTS.md` §8 for rationale.');

  return new Map([
    ['docs/EVENT_ROUTING.md', evLines.join('\n') + '\n'],
    ['docs/SYSTEM_REGISTRY.md', sysLines.join('\n') + '\n'],
  ]);
}

// --- CLI: delegate generation to scripts/generated.mjs ---
function isMainModule() {
  if (!process.argv[1]) return false;
  const main = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? main.toLowerCase() === self.toLowerCase()
    : main === self;
}

if (isMainModule()) {
  const result = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts', 'generated.mjs'), '--write', '--only=code-index,module-map'],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
