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

import {
  MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS, BESPOKE_FORWARD_ADAPTERS,
} from '../src/core/mainToSimEventSurface.js';
import { busReceiver, classifyLiteralArg, eventCalls, scanLocalEventHelpers } from './lib/eventSurfaceScan.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SRC = join(ROOT, 'src');

// Bindings are relative to src/sim/schedule.js. Share them with the live CLI.
export const systemLocations = SYSTEM_DECLARATIONS.map(d => ({
  ...d, file: rel(resolve(SRC, 'sim', d.binding.module)),
  order: PRODUCTION_UPDATE_ORDER.indexOf(d.id) + 1,
}));

export const isEventName = name => /^[\w.-]+(?::[\w.-]+)+$/.test(name);

// This describes the page-bus bridge. A direct laneBusEmit bypasses it.
export function pageToWorker(name) {
  if (MAIN_TO_SIM_BUS_EVENTS.has(name)) return BESPOKE_FORWARD_ADAPTERS.has(name) ? 'forwarded (bespoke)' : 'forwarded';
  return KNOWN_UNFORWARDED_BUS_EVENTS.has(name) ? 'known-unforwarded' : 'unlisted';
}

// Index of the bracket closing the `(` or `{` at `open`, else -1. Comments and quoted
// text are skipped roughly. A quote with no partner on its line is ordinary text.
export function closingBracket(src, open) {
  const first = src[open], last = first === '(' ? ')' : '}';
  for (let i = open, depth = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const block = src[i + 1] === '*';
      const end = src.indexOf(block ? '*/' : '\n', i + 2);
      if (end < 0) break;
      i = block ? end + 1 : end;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && (c === '`' || src[j] !== '\n')) j += src[j] === '\\' ? 2 : 1;
      if (src[j] === c) i = j;
    } else if (c === first) depth++;
    else if (c === last && --depth === 0) return i;
  }
  return -1;
}

// Keep offsets intact while excluding code samples in comments and quoted text.
const quoted = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*"|\x60(?:\\.|[^\x60\\])*\x60/g;
export function scanEvents(src, only = null) {
  const emits = [], subs = [];
  if (!/['"\x60][\w.-]+:[\w:.-]+['"\x60]/.test(src) ||
      !/\b(?:on|once|emit|queue|laneBusEmit)\s*(?:\?\.)?\s*\(/.test(src)) return { emits, subs };
  let literals = 0;
  const code = src.replace(quoted, token => {
    const name = token.slice(1, -1);
    if (token[0] === '/' || !isEventName(name)) return ' '.repeat(token.length);
    if (!only || name === only) literals++;
    return token;
  });
  if (!literals) return { emits, subs };
  const hits = [];
  let relay = false;
  for (const match of eventCalls(code)) {
    const [, receiver, verb, arg] = match;
    if (!busReceiver(receiver)) continue;
    const value = arg.trim();
    if (/^[\w$]+$/.test(value)) relay = true;
    else for (const type of classifyLiteralArg(value).types) hits.push({ type, verb, offset: match.index });
  }
  for (const call of code.matchAll(/\blaneBusEmit\s*(?:\?\.)?\s*\(\s*['"\x60]([\w:.-]+)['"\x60]/g)) {
    hits.push({ type: call[1], verb: 'laneBusEmit', offset: call.index });
  }
  // If all requested literals were direct calls, there is nothing left to resolve.
  if (relay && hits.filter(hit => !only || hit.type === only).length < literals) {
    hits.push(...scanLocalEventHelpers(src, classifyLiteralArg, { subscriptions: true }));
  }
  let at = 0, line = 1;
  const seen = new Set();
  for (const { type, verb, offset } of hits.sort((a, b) => a.offset - b.offset)) {
    if (!isEventName(type) || (only && only !== type)) continue;
    const site = offset + ':' + verb + ':' + type;
    if (seen.has(site)) continue;
    seen.add(site);
    while (at < offset) if (src[at++] === '\n') line++;
    const sites = verb === 'on' || verb === 'once' ? subs : emits;
    sites.push({ event: type, line, kind: verb });
  }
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
  evLines.push('> Regenerate with `npm run build:indexes`. Use `node scripts/sf.mjs where render:canvas-replaced` for lines and tests.');
  evLines.push('> Literal sends (including queue), subscriptions and local bus wrappers under `src/`. Dynamic names, imported');
  evLines.push('> helpers and table entries can be absent. A missing endpoint alone does not establish that an event is unused.');
  evLines.push('> [Page to worker](../src/core/mainToSimEventSurface.js) describes page bus forwarding. Direct `laneBusEmit` calls bypass it.');
  evLines.push('>');
  evLines.push(`> ${events.length} events · ${[...byEvent.values()].reduce((a, e) => a + e.emitters.length + e.subscribers.length, 0)} routing sites.`);
  evLines.push('');
  evLines.push('## By event (alphabetical)');
  evLines.push('');
  // Files, not line numbers: the gate checks this product, and a line number moves with every unrelated edit.
  evLines.push('| Event | Emitters (file) | Subscribers (file) | Page to worker |');
  evLines.push('|---|---|---|---|');
  for (const ev of events) {
    const { emitters, subscribers } = byEvent.get(ev);
    const e = siteFiles(emitters);
    const s = siteFiles(subscribers);
    evLines.push(`| \`${ev}\` | ${e} | ${s} | ${pageToWorker(ev)} |`);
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
