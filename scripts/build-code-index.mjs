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
//          bus.on('x:y'), .on('x:y'), add('x:y', ...), bus.once('x:y'),
//          and on('x:y') where this file's `on` hands its argument to .on/.once
const EVENT_NAME = '[a-z][a-zA-Z0-9]*:[a-zA-Z][a-zA-Z0-9]*';
const EMIT_RE = new RegExp(`\\.emit\\(\\s*['"](${EVENT_NAME})['"]`, 'g');
const SUB_RE = new RegExp(`\\.on(?:ce)?\\(\\s*['"](${EVENT_NAME})['"]`, 'g');
const ADD_RE = new RegExp(`\\badd\\(\\s*['"](${EVENT_NAME})['"]`, 'g');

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

// Named helpers in one file that pass a parameter on to .on/.once, as a pattern for
// the literal calls of each: `const on = (event, fn) => ...`, `function listen(bus,
// name, fn)` and the method `_listen(event, fn) {`, called through `this`.
const HELPER_HEADS = [
  { head: /(?:\b(?:const|let|var)\s+|,\s*)([\w$]+)\s*=\s*(?:async\s+)?(?:function\s*)?\(/g },
  { head: /\bfunction\s+([\w$]+)\s*\(/g },
  { head: /^[ \t]*(?:async\s+)?(?!(?:if|for|while|switch|catch)\b)([\w$]+)\s*\(/gm, method: true },
];

function helperCalls(src) {
  const calls = new Map();
  if (!/\.on(?:ce)?(?:\?\.)?\(\s*[A-Za-z_$]/.test(src)) return [];
  for (const { head, method } of HELPER_HEADS) {
    for (const match of src.matchAll(head)) {
      const open = match.index + match[0].length - 1;
      const close = closingBracket(src, open);
      if (close < 0) continue;
      const next = /\s*(=>\s*|(?=\{))/y;
      next.lastIndex = close + 1;
      const arrow = next.exec(src);
      if (!arrow || (method && arrow[1])) continue;
      const from = next.lastIndex;
      const block = src[from] === '{';
      const end = block ? closingBracket(src, from) : src.indexOf('\n', from);
      if (block && end < 0) continue;
      const body = src.slice(from, end < 0 ? src.length : end);
      src.slice(open + 1, close).split(',').forEach((param, at) => {
        const name = param.trim().match(/^[\w$]*/)[0].replaceAll('$', '\\$');
        if (!name || !new RegExp(`\\.on(?:ce)?(?:\\?\\.)?\\(\\s*${name}\\s*[,)]`).test(body)) return;
        const callee = (method ? '\\bthis\\??\\.' : '(?<![\\w$.])') + match[1].replaceAll('$', '\\$');
        const before = `(?:(?:[\\w$.?]+|'[^']*'|"[^"]*")\\s*,\\s*){${at}}`;
        const call = `${callee}\\(\\s*${before}['"](${EVENT_NAME})['"]`;
        calls.set(call, new RegExp(call, 'g'));
      });
    }
  }
  return [...calls.values()];
}

export function scanEvents(src) {
  if (!src.includes(':')) return { emits: [], subs: [] };
  const lines = src.split(/\r?\n/);
  const emits = [];
  const subs = [];
  const subscribing = [[SUB_RE, 'on'], [ADD_RE, 'add'], ...helperCalls(src).map(re => [re, 'helper'])];
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    // skip comment-only lines (cheap pre-filter; // at start after whitespace)
    const trimmed = line.trimStart();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    let m;
    EMIT_RE.lastIndex = 0;
    while ((m = EMIT_RE.exec(line)) !== null) emits.push({ event: m[1], line: lineNo });
    const counted = new Set(); // end of each literal: a helper named `add` must not count twice
    for (const [re, kind] of subscribing) {
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        const end = m.index + m[0].length;
        if (counted.has(end)) continue;
        counted.add(end);
        subs.push({ event: m[1], line: lineNo, kind });
      }
    }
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
  evLines.push("> `bus.emit`/`.on`/`add('event', ...)` sites and calls to a file's own `.on` helpers.");
  evLines.push('> Use this to trace any event end-to-end:');
  evLines.push('> who emits it, who subscribes. Companion to `docs/MODULE_MAP.md` and');
  evLines.push('> `design/EVENT_TAXONOMY.md` (which covers only the telemetry-sink subset).');
  evLines.push('> This is a static source index: dynamic names, loops over event lists, imported helpers,');
  evLines.push('> emits through a helper such as `this._emit`, bus taps, and consumers in scripts or tests');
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
