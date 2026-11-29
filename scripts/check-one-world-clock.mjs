#!/usr/bin/env node
// ONE WORLD CLOCK gate. Every world-space render module advances on the frame's WorldFrame
// (src/render/worldFrame.js). This scan fails when a module under src/render reads another clock:
//
//   wall   performance.now / Date.now
//   sim    the main-thread mirror's state.simTime (it only moves when a worker reply lands)
//   scale  state.timeScale (the fence already applies it; a second multiply double-scales)
//   rawdt  the renderer's raw frame deltas (_lastFrameDt, _presentationFrameDt, presentElapsedS, rawFrameDt)
//
// A read is allowed only three ways, each with a reason:
//   1. ALLOW   — the file is not world motion for that clock (UI, camera, telemetry, budgets, gates).
//   2. inline  — a `one-clock: <reason>` comment on the line or the line above (used in the two
//                large mixed files so each surviving read is individually justified).
//   3. DEBT    — not migrated yet. A per-file count that may only go DOWN. This is the honest list
//                of layers still on the old clocks; it is printed on every run.
// A stale ALLOW or DEBT entry (the file no longer reads that clock, or reads it less) also fails,
// so the lists cannot rot.
//
//   node scripts/check-one-world-clock.mjs            gate
//   node scripts/check-one-world-clock.mjs --report   print every counted read
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ALLOW, DEBT, EXCLUDED } from './one-world-clock-inventory.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const CLOCK_PATTERNS = Object.freeze({
  wall: /\b(?:performance\??\.now|Date\.now)\b/,
  sim: /\bstate\b[\w.?]*\??\.simTime\b|\bstate\s*&&\s*state\.simTime\b/,
  scale: /\bstate\b[\w.?]*\??\.timeScale\b/,
  rawdt: /\b(?:_lastFrameDt|_lastRawFrameDt|_presentationFrameDt|presentElapsedS|rawFrameDt)\b/,
});
const INLINE = /one-clock:\s*\S/;

function walk(dir, base, out) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.posix.join(base, name);
    if (statSync(full).isDirectory()) walk(full, rel, out);
    else if (name.endsWith('.js')) out.push({ full, rel });
  }
  return out;
}

function stripLineComment(line) {
  // Keep code, drop a trailing // comment (good enough for a lint: URLs in strings are not clocks).
  const at = line.indexOf('//');
  return at >= 0 ? line.slice(0, at) : line;
}

/** Count clock reads per kind in one source text. Lines covered by an inline reason do not count. */
export function countClockReads(text) {
  const lines = text.split(/\r?\n/);
  const counts = { wall: 0, sim: 0, scale: 0, rawdt: 0 };
  const hits = [];
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (inBlock) { if (trimmed.includes('*/')) inBlock = false; continue; }
    if (trimmed.startsWith('/*')) { if (!trimmed.includes('*/')) inBlock = true; continue; }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
    const code = stripLineComment(raw);
    const excused = INLINE.test(raw) || (i > 0 && INLINE.test(lines[i - 1]) && lines[i - 1].trim().startsWith('//'));
    for (const kind of Object.keys(CLOCK_PATTERNS)) {
      if (!CLOCK_PATTERNS[kind].test(code)) continue;
      if (excused) continue;
      counts[kind] += 1;
      hits.push({ kind, line: i + 1, text: trimmed.slice(0, 140) });
    }
  }
  return { counts, hits };
}

/**
 * Scan a render tree. `files` is [{ rel, text }]; inventories are plain objects:
 *   allow: { 'file.js': { wall?: reason, sim?: reason, scale?: reason, rawdt?: reason } }
 *   debt:  { 'file.js': { sim?: n, wall?: n, scale?: n, rawdt?: n } }
 */
export function scanOneWorldClock({ files, allow = {}, debt = {}, excluded = null } = {}) {
  const failures = [];
  const debtRows = [];
  const seen = new Set();
  let debtTotal = 0;
  for (const file of files) {
    if (excluded && excluded.test(file.rel)) continue;
    seen.add(file.rel);
    const { counts, hits } = countClockReads(file.text);
    const allowed = allow[file.rel] || {};
    const owed = debt[file.rel] || {};
    for (const kind of Object.keys(counts)) {
      const n = counts[kind];
      const entry = allowed[kind];
      const reason = entry == null ? null : (typeof entry === 'string' ? entry : entry.reason);
      const max = entry && typeof entry === 'object' && Number.isFinite(entry.max) ? entry.max : null;
      const cap = owed[kind];
      if (entry != null && cap != null) failures.push(`${file.rel}: ${kind} is listed in both ALLOW and DEBT`);
      if (entry != null) {
        if (!String(reason || '').trim()) failures.push(`${file.rel}: ALLOW ${kind} has no reason`);
        if (n === 0) failures.push(`${file.rel}: stale ALLOW ${kind} — the file no longer reads that clock; remove the entry`);
        if (max != null && n > max) {
          failures.push(`${file.rel}: ${n} ${kind} reads, ALLOW pins ${max} (${reason}). New world motion must read the WorldFrame (src/render/worldFrame.js):\n`
            + hits.filter((h) => h.kind === kind).map((h) => `    ${file.rel}:${h.line}  ${h.text}`).join('\n'));
        } else if (max != null && n < max) {
          failures.push(`${file.rel}: ALLOW ${kind} pins ${max} but only ${n} remain — lower the pin`);
        }
        continue;
      }
      if (cap != null) {
        if (n > cap) {
          failures.push(`${file.rel}: ${n} ${kind} reads, DEBT allows ${cap}. New world motion must read the WorldFrame (src/render/worldFrame.js):\n`
            + hits.filter((h) => h.kind === kind).map((h) => `    ${file.rel}:${h.line}  ${h.text}`).join('\n'));
        } else if (n < cap) {
          failures.push(`${file.rel}: DEBT ${kind} is ${cap} but only ${n} remain — lower the entry (or delete it at 0)`);
        }
        if (n > 0) { debtRows.push({ file: file.rel, kind, reads: n }); debtTotal += n; }
        continue;
      }
      if (n > 0) {
        failures.push(`${file.rel}: ${n} unlisted ${kind} read(s). World motion reads the WorldFrame (src/render/worldFrame.js); `
          + `UI/camera/telemetry needs an ALLOW entry or an inline "one-clock: <reason>":\n`
          + hits.filter((h) => h.kind === kind).map((h) => `    ${file.rel}:${h.line}  ${h.text}`).join('\n'));
      }
    }
  }
  for (const rel of Object.keys(allow)) if (!seen.has(rel)) failures.push(`${rel}: ALLOW names a file that is not scanned (deleted or excluded)`);
  for (const rel of Object.keys(debt)) if (!seen.has(rel)) failures.push(`${rel}: DEBT names a file that is not scanned (deleted or excluded)`);
  return { ok: failures.length === 0, failures, debtRows, debtTotal, scanned: seen.size };
}

export function loadRenderFiles(root = ROOT) {
  return walk(path.join(root, 'src', 'render'), '', []).map((f) => ({ rel: f.rel, text: readFileSync(f.full, 'utf8') }));
}

function main() {
  const report = process.argv.includes('--report');
  const files = loadRenderFiles();
  const result = scanOneWorldClock({ files, allow: ALLOW, debt: DEBT, excluded: EXCLUDED });
  if (report) {
    for (const file of files) {
      if (EXCLUDED.test(file.rel)) continue;
      const { hits } = countClockReads(file.text);
      for (const h of hits) console.log(`${h.kind}\t${file.rel}:${h.line}\t${h.text}`);
    }
  }
  const byKind = {};
  for (const row of result.debtRows) byKind[row.kind] = (byKind[row.kind] || 0) + row.reads;
  console.log(`[one-clock] scanned ${result.scanned} render modules; not yet on the world clock: ${result.debtTotal} reads in ${new Set(result.debtRows.map((r) => r.file)).size} files ${JSON.stringify(byKind)}`);
  if (!result.ok) {
    console.error(`[one-clock] FAIL (${result.failures.length})`);
    for (const failure of result.failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  console.log('[one-clock] ok');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
