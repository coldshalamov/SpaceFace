// Static event links and the actual schedule bindings, without loading game systems.
// Regenerate via node scripts/fresh.mjs --write --only=code-index.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SYSTEM_DECLARATIONS,
  PRODUCTION_UPDATE_ORDER,
} from '../src/runtime/authoritativeSystemManifest.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SRC = join(ROOT, 'src');

// Bindings are relative to src/sim/schedule.js. Share them with the live CLI.
export const systemLocations = SYSTEM_DECLARATIONS.map(d => ({
  ...d, file: rel(resolve(SRC, 'sim', d.binding.module)),
  order: PRODUCTION_UPDATE_ORDER.indexOf(d.id) + 1,
}));

// --- event extraction ---
// Matches: bus.emit('x:y'), this.bus.emit("x:y"), ctx.bus.emit('x:y'), .emit('x:y'),
//          bus.on('x:y'), .on('x:y'), add('x:y', ...), bus.once('x:y')
const EVENT_NAME = '[a-z][a-zA-Z0-9]*:[a-zA-Z][a-zA-Z0-9]*';
const EMIT_RE = new RegExp(`\\.emit\\(\\s*['"](${EVENT_NAME})['"]`, 'g');
const SUB_RE = new RegExp(`\\.on(?:ce)?\\(\\s*['"](${EVENT_NAME})['"]`, 'g');
const ADD_RE = new RegExp(`\\badd\\(\\s*['"](${EVENT_NAME})['"]`, 'g');

export function scanEvents(src) {
  if (!src.includes(':')) return { emits: [], subs: [] };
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
  return { emits, subs };
}

function rel(p) { return relative(ROOT, p).split(sep).join('/'); }

// --- render (pure: no file writes, deterministic output) ---
// One entry per file (in scan order), with a count when a file has several sites for the event.
function siteFiles(sites) {
  const counts = new Map();
  for (const x of sites) counts.set(x.file, (counts.get(x.file) || 0) + 1);
  return [...counts].map(([file, n]) => `\`${file}\`${n > 1 ? ` ×${n}` : ''}`).join(', ') || '—';
}

export function renderCodeIndex() {
  const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => rel(join(entry.parentPath ?? entry.path, entry.name))).sort();
  const byEvent = new Map(); // event → { emitters: [{file,line}], subscribers: [{file,line,kind}] }
  const byFile = new Map(); // file → { emits:[], subs:[] }

  for (const f of files) {
    const info = scanEvents(readFileSync(join(ROOT, f), 'utf8'));
    byFile.set(f, info);
    const { emits, subs } = info;
    for (const e of emits) {
      if (!byEvent.has(e.event)) byEvent.set(e.event, { emitters: [], subscribers: [] });
      byEvent.get(e.event).emitters.push({ file: f.slice(4), line: e.line });
    }
    for (const s of subs) {
      if (!byEvent.has(s.event)) byEvent.set(s.event, { emitters: [], subscribers: [] });
      byEvent.get(s.event).subscribers.push({ file: f.slice(4), line: s.line, kind: s.kind });
    }
  }

  const events = [...byEvent.keys()].sort();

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
  const sysLines = [
    '# SpaceFace system registry',
    '',
    'Generated from [the simulation schedule](../src/sim/schedule.js). Regenerate with `node scripts/fresh.mjs --write --only=code-index`.',
    'Rows follow initialization order. Step gives the scheduled update position before mode and clock filtering.',
    'A dash means there is no scheduled step. Event counts are literal sites in the linked module.',
    'Use `node scripts/sf.mjs where flight` to see its callers and tests, or look up an [event](EVENT_ROUTING.md).',
    '',
    '| System | Bound implementation | Lane | Step | Clock | Emits | Listens |',
    '|---|---|---|---:|---|---:|---:|',
  ];
  for (const { id, registryName, file, lane, order, update } of systemLocations) {
    const info = byFile.get(file);
    if (!info) throw new Error('Missing source for ' + id + ' at ' + file);
    const slot = registryName === id ? id : id + ' (' + registryName + ')';
    const clock = update ? update.clock + (update.period > 1 ? ' / ' + update.period : '') : '—';
    const link = '[' + file.slice(4) + '](../' + file + ')';
    sysLines.push('| ' + [slot, link, lane, order || '—', clock, info.emits.length, info.subs.length].join(' | ') + ' |');
  }

  return new Map([
    ['docs/EVENT_ROUTING.md', evLines.join('\n') + '\n'],
    ['docs/SYSTEM_REGISTRY.md', sysLines.join('\n') + '\n'],
  ]);
}

// --- CLI: delegate generation to scripts/fresh.mjs ---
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
    [join(ROOT, 'scripts', 'fresh.mjs'), '--write', '--only=code-index,module-map'],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
