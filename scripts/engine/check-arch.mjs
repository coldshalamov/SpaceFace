// Architecture guard for the simulation: the sim never imports three or the DOM,
// never reads raw clocks, does trig only through detMath, stays below the large-file
// ceiling, and keeps src/core free of import cycles. Every ratchet number lives in
// ratchets.json and may only stay the same or shrink. Files come from `git ls-files src`.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RATCHETS_PATH = path.join(ROOT, 'scripts', 'engine', 'ratchets.json');
const SIM_PREFIXES = ['src/core/', 'src/systems/', 'src/sim/', 'src/ai/', 'src/combat/'];
const DETMATH_PATH = 'src/core/detMath.js';
const LARGE_THRESHOLD = 3500;

export function countLines(source) {
  if (source === '') return 0;
  const nl = (source.match(/\n/g) || []).length;
  return source.endsWith('\n') ? nl : nl + 1;
}

export function lineAt(text, index) {
  let line = 1;
  const stop = Math.min(index, text.length);
  for (let i = 0; i < stop; i++) if (text[i] === '\n') line++;
  return line;
}

// Replace comments (and, when stripStrings is set, string literals) with spaces.
// Length and newlines are preserved so offsets still map to the original line numbers.
function strip(source, stripStrings) {
  const out = source.split('');
  const n = source.length;
  let mode = 'code';
  const exprStack = [];
  let i = 0;
  const blank = (idx) => {
    const c = out[idx];
    if (c !== '\n' && c !== '\r') out[idx] = ' ';
  };
  while (i < n) {
    const c = source[i];
    const next = i + 1 < n ? source[i + 1] : '';
    if (mode === 'code') {
      if (c === '/' && next === '/') {
        blank(i); blank(i + 1); i += 2; mode = 'lineComment'; continue;
      }
      if (c === '/' && next === '*') {
        blank(i); blank(i + 1); i += 2; mode = 'blockComment'; continue;
      }
      if (c === "'") { if (stripStrings) blank(i); i++; mode = 'single'; continue; }
      if (c === '"') { if (stripStrings) blank(i); i++; mode = 'double'; continue; }
      if (c === '`') { if (stripStrings) blank(i); i++; mode = 'template'; continue; }
      if (exprStack.length > 0) {
        if (c === '{') { exprStack[exprStack.length - 1]++; i++; continue; }
        if (c === '}') {
          if (exprStack[exprStack.length - 1] === 0) {
            exprStack.pop();
            i++; mode = 'template'; continue;
          }
          exprStack[exprStack.length - 1]--; i++; continue;
        }
      }
      i++; continue;
    } else if (mode === 'lineComment') {
      if (c === '\n') { mode = 'code'; i++; continue; }
      blank(i); i++; continue;
    } else if (mode === 'blockComment') {
      if (c === '*' && next === '/') { blank(i); blank(i + 1); i += 2; mode = 'code'; continue; }
      blank(i); i++; continue;
    } else if (mode === 'single' || mode === 'double') {
      const quote = mode === 'single' ? "'" : '"';
      if (c === '\\') {
        if (stripStrings) blank(i);
        if (i + 1 < n) {
          if (stripStrings && source[i + 1] !== '\n' && source[i + 1] !== '\r') blank(i + 1);
          i += 2;
        } else i++;
        continue;
      }
      if (c === quote) { if (stripStrings) blank(i); i++; mode = 'code'; continue; }
      if (c === '\n') { mode = 'code'; i++; continue; }
      if (stripStrings) blank(i);
      i++; continue;
    } else if (mode === 'template') {
      if (c === '\\') {
        if (stripStrings) blank(i);
        if (i + 1 < n) {
          if (stripStrings && source[i + 1] !== '\n' && source[i + 1] !== '\r') blank(i + 1);
          i += 2;
        } else i++;
        continue;
      }
      if (c === '`') { if (stripStrings) blank(i); i++; mode = 'code'; continue; }
      if (c === '$' && next === '{') {
        i += 2; exprStack.push(0); mode = 'code'; continue;
      }
      if (stripStrings) blank(i);
      i++; continue;
    }
  }
  return out.join('');
}

export function stripCommentsAndStrings(source) {
  return strip(source, true);
}

export function stripCommentsPreserveStrings(source) {
  return strip(source, false);
}

function isSimFile(filePath) {
  if (!(filePath.endsWith('.js') || filePath.endsWith('.mjs'))) return false;
  return SIM_PREFIXES.some((p) => filePath.startsWith(p));
}

// Only .js/.mjs source has meaningful lines; binary and generated data
// (png, wasm, json, md, svg, html) are never capped or scanned for sim rules.
function isSourceFile(filePath) {
  return filePath.endsWith('.js') || filePath.endsWith('.mjs');
}

// Scan one file's source. Returns hits with 1-based line numbers plus counts.
// Import paths need their strings, so three-imports read the comments-only text
// while document/window and Math.* read the fully stripped text.
export function scanFile(filePath, source) {
  const full = stripCommentsAndStrings(source);
  const noComments = stripCommentsPreserveStrings(source);
  const threeDomHits = [];
  const threePatterns = [
    { re: /\bimport\s+[^;]*?\bfrom\s+['"](three(?:\/[^'"]*)?)['"]/g, keyword: 'import' },
    { re: /\bimport\s+['"](three(?:\/[^'"]*)?)['"]/g, keyword: 'import' },
    { re: /\bimport\s*\(\s*['"](three(?:\/[^'"]*)?)['"]\s*\)/g, keyword: 'import' },
    { re: /\brequire\s*\(\s*['"](three(?:\/[^'"]*)?)['"]\s*\)/g, keyword: 'require' },
    { re: /\bexport\s+[^;]*?\bfrom\s+['"](three(?:\/[^'"]*)?)['"]/g, keyword: 'export' },
  ];
  for (const { re, keyword } of threePatterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(noComments)) !== null) {
      if (full.slice(m.index, m.index + keyword.length) !== keyword) continue;
      threeDomHits.push({
        line: lineAt(noComments, m.index),
        kind: 'three-import',
        detail: `imports '${m[1]}'`,
      });
    }
  }
  const domPatterns = [
    { re: /\bdocument\b/g, kind: 'document' },
    { re: /\bwindow\b/g, kind: 'window' },
  ];
  for (const { re, kind } of domPatterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(full)) !== null) {
      threeDomHits.push({ line: lineAt(full, m.index), kind, detail: `uses '${kind}'` });
    }
  }
  threeDomHits.sort((a, b) => a.line - b.line);

  const rawClockHits = [];
  const clockPatterns = [
    { re: /\bMath\s*\.\s*random\b/g, pattern: 'Math.random' },
    { re: /\bDate\s*\.\s*now\b/g, pattern: 'Date.now' },
    { re: /\bperformance\s*\.\s*now\b/g, pattern: 'performance.now' },
    { re: /\bnew\s+Date\s*\(/g, pattern: 'new Date' },
  ];
  for (const { re, pattern } of clockPatterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(full)) !== null) {
      rawClockHits.push({ line: lineAt(full, m.index), pattern });
    }
  }
  rawClockHits.sort((a, b) => a.line - b.line);

  const trigHits = [];
  if (filePath !== DETMATH_PATH) {
    const re = /\bMath\s*\.\s*(atan2|sin|cos|tan|pow|exp|log)\b/g;
    let m;
    while ((m = re.exec(full)) !== null) {
      trigHits.push({ line: lineAt(full, m.index), pattern: `Math.${m[1]}` });
    }
    trigHits.sort((a, b) => a.line - b.line);
  }

  return {
    threeDomHits,
    rawClockHits,
    rawClockCount: rawClockHits.length,
    trigHits,
    trigCount: trigHits.length,
    lineCount: countLines(source),
  };
}

function resolveRelative(fromFile, specifier) {
  const slash = fromFile.lastIndexOf('/');
  const dir = slash === -1 ? '' : fromFile.slice(0, slash);
  const raw = dir === '' ? specifier : `${dir}/${specifier}`;
  const parts = [];
  for (const seg of raw.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { parts.pop(); continue; }
    parts.push(seg);
  }
  return parts.join('/');
}

function extractImportEdges(filePath, source, coreFileSet) {
  const noComments = stripCommentsPreserveStrings(source);
  const full = stripCommentsAndStrings(source);
  const edges = [];
  const patterns = [
    /\bimport\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(noComments)) !== null) {
      if (full.slice(m.index, m.index + 6) !== 'import') continue;
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      const resolved = resolveRelative(filePath, spec);
      let target = null;
      if (coreFileSet.has(resolved)) target = resolved;
      else if (coreFileSet.has(`${resolved}.js`)) target = `${resolved}.js`;
      if (target === null) continue;
      edges.push({ from: filePath, to: target, line: lineAt(noComments, m.index) });
    }
  }
  return edges;
}

// Tarjan strongly-connected components over the src/core import graph.
// A cycle is an SCC with more than one file, or a single file importing itself.
export function findCoreCycles(fileContents) {
  const names = [...fileContents.keys()].sort();
  const coreFileSet = new Set(names);
  const adj = new Map(names.map((n) => [n, new Set()]));
  const edgeList = [];
  for (const name of names) {
    const content = fileContents.get(name) || '';
    for (const e of extractImportEdges(name, content, coreFileSet)) {
      adj.get(e.from).add(e.to);
      edgeList.push(e);
    }
  }
  const indexOf = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  let counter = 0;
  const cycles = [];
  function strongconnect(v) {
    indexOf.set(v, counter); low.set(v, counter); counter++;
    stack.push(v); onStack.add(v);
    for (const w of adj.get(v)) {
      if (!indexOf.has(w)) {
        strongconnect(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), indexOf.get(w)));
      }
    }
    if (low.get(v) === indexOf.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1) cycles.push(comp.sort());
      else if (adj.get(v).has(v)) cycles.push([v]);
    }
  }
  for (const name of names) if (!indexOf.has(name)) strongconnect(name);
  cycles.sort((a, b) => a.join(',').localeCompare(b.join(',')));
  return { cycles, edges: edgeList };
}

function listSrcFiles() {
  const out = execFileSync('git', ['ls-files', 'src'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\n').map((s) => s.trim()).filter((s) => s !== '');
}

// Single pass: every src file is read from disk exactly once per run.
export function collectCurrent() {
  const allFiles = listSrcFiles();
  const threeDomHits = {};
  const rawClockPerFile = {};
  const rawClockHits = {};
  const trigHits = [];
  let trigTotal = 0;
  const largeFiles = [];
  const largeFileLines = {};
  const coreContents = new Map();
  for (const file of allFiles) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const lineCount = countLines(content);
    if (isSourceFile(file) && lineCount > LARGE_THRESHOLD) {
      largeFiles.push(file);
      largeFileLines[file] = lineCount;
    }
    if (isSimFile(file)) {
      const scan = scanFile(file, content);
      if (scan.threeDomHits.length > 0) threeDomHits[file] = scan.threeDomHits;
      if (scan.rawClockCount > 0) {
        rawClockPerFile[file] = scan.rawClockCount;
        rawClockHits[file] = scan.rawClockHits;
      }
      trigTotal += scan.trigCount;
      for (const h of scan.trigHits) trigHits.push({ file, line: h.line, pattern: h.pattern });
    }
    if (file.startsWith('src/core/') && isSourceFile(file)) {
      coreContents.set(file, content);
    }
  }
  largeFiles.sort();
  const { cycles, edges } = findCoreCycles(coreContents);
  return {
    threeDomHits,
    rawClockPerFile,
    rawClockHits,
    trigTotal,
    trigHits,
    largeFiles,
    largeFileLines,
    coreCycles: cycles,
    cycleEdges: edges,
  };
}

function sortedCycleKey(cycle) {
  return [...cycle].sort().join(',');
}

function normalizeRatchetCycles(cycles) {
  return (cycles || []).map((c) => [...c].sort());
}

// Compare current scans against the ratchet. Missing fields default to empty so
// tests can pass small fixtures. Returns failures (file:line) and suggestions
// with the new lower value when a ratchet could shrink.
export function evaluateRatchets(current, ratchet) {
  const failures = [];
  const suggestions = [];
  const curThree = current.threeDomHits || {};
  const curClock = current.rawClockPerFile || {};
  const curClockHits = current.rawClockHits || {};
  const curTrig = typeof current.trigTotal === 'number' ? current.trigTotal : 0;
  const curTrigHits = current.trigHits || [];
  const curLarge = [...(current.largeFiles || [])].sort();
  const curLargeLines = current.largeFileLines || {};
  const curCycles = (current.coreCycles || []).map((c) => [...c].sort());
  const curEdges = current.cycleEdges || [];

  const allowlist = [...(ratchet.threeDomAllowlist || [])].sort();
  const ratClock = ratchet.rawClockPerFile || {};
  const ratTrig = typeof ratchet.trigTotal === 'number' ? ratchet.trigTotal : 0;
  const ratLarge = [...(ratchet.largeFiles || [])].sort();
  const ratCycles = normalizeRatchetCycles(ratchet.coreCycles || []);

  for (const file of Object.keys(curThree).sort()) {
    if (allowlist.includes(file)) continue;
    for (const h of curThree[file]) {
      failures.push(`${file}:${h.line} three/DOM violation (${h.kind}): ${h.detail}`);
    }
  }
  const stillAllowlisted = allowlist.filter((f) => f in curThree);
  const stale = allowlist.filter((f) => !(f in curThree));
  if (stale.length > 0) {
    suggestions.push(
      `threeDomAllowlist could shrink ${allowlist.length} -> ${stillAllowlisted.length}: remove ${stale.join(', ')}; new value: ${JSON.stringify(stillAllowlisted.sort())}`,
    );
  }

  for (const file of Object.keys(curClock).sort()) {
    const hits = curClockHits[file] || [];
    if (!(file in ratClock)) {
      for (const h of hits.length > 0 ? hits : [{ line: 0, pattern: '' }]) {
        const at = h.line > 0 ? `${file}:${h.line}` : file;
        failures.push(`${at} raw clock use (${h.pattern || 'Math.random/Date.now/performance.now'}) in new file (no ratchet entry; count ${curClock[file]})`);
      }
      continue;
    }
    if (curClock[file] > ratClock[file]) {
      for (const h of hits.length > 0 ? hits : [{ line: 0, pattern: '' }]) {
        const at = h.line > 0 ? `${file}:${h.line}` : file;
        failures.push(`${at} raw clock count ${curClock[file]} exceeds ratchet ${ratClock[file]} for ${file} (${h.pattern || 'raw clock'})`);
      }
    }
  }
  for (const file of Object.keys(ratClock).sort()) {
    const cur = curClock[file];
    if (cur === undefined) {
      suggestions.push(`rawClockPerFile['${file}'] dropped ${ratClock[file]} -> 0; remove the entry from ratchets.json`);
    } else if (cur < ratClock[file]) {
      suggestions.push(`rawClockPerFile['${file}'] dropped ${ratClock[file]} -> ${cur}; set rawClockPerFile['${file}'] to ${cur}`);
    }
  }

  if (curTrig > ratTrig) {
    failures.push(`trigTotal ${curTrig} exceeds ratchet ${ratTrig} (increase of ${curTrig - ratTrig})`);
    for (const h of curTrigHits) failures.push(`${h.file}:${h.line} trig use (${h.pattern}) outside detMath.js`);
  } else if (curTrig < ratTrig) {
    suggestions.push(`trigTotal dropped ${ratTrig} -> ${curTrig}; set trigTotal to ${curTrig}`);
  }

  const ratLargeSet = new Set(ratLarge);
  for (const file of curLarge) {
    if (!ratLargeSet.has(file)) {
      failures.push(`${file}: ${curLargeLines[file] || '?'} lines (over ${LARGE_THRESHOLD}, new large file)`);
    }
  }
  const curLargeSet = new Set(curLarge);
  const staleLarge = ratLarge.filter((f) => !curLargeSet.has(f));
  if (staleLarge.length > 0) {
    suggestions.push(
      `largeFiles could shrink ${ratLarge.length} -> ${curLarge.length}: remove ${staleLarge.join(', ')}; new value: ${JSON.stringify(curLarge)}`,
    );
  }

  const ratKeys = new Set(ratCycles.map(sortedCycleKey));
  for (const cycle of curCycles) {
    if (!ratKeys.has(sortedCycleKey(cycle))) {
      failures.push(`new import cycle: ${cycle.join(' -> ')} -> ${cycle[0]}`);
      const inCycle = new Set(cycle);
      for (const e of curEdges.filter((x) => inCycle.has(x.from) && inCycle.has(x.to))) {
        failures.push(`${e.from}:${e.line} imports ${e.to} (in cycle ${sortedCycleKey(cycle)})`);
      }
    }
  }
  const curKeys = new Set(curCycles.map(sortedCycleKey));
  const staleCycles = ratCycles.filter((c) => !curKeys.has(sortedCycleKey(c)));
  if (staleCycles.length > 0) {
    const kept = ratCycles.filter((c) => curKeys.has(sortedCycleKey(c)));
    suggestions.push(
      `coreCycles could shrink ${ratCycles.length} -> ${kept.length}: remove ${staleCycles.map(sortedCycleKey).join(' | ')}; new value: ${JSON.stringify(kept)}`,
    );
  }

  return { ok: failures.length === 0, failures, suggestions };
}

function loadRatchets() {
  const raw = fs.readFileSync(RATCHETS_PATH, 'utf8');
  return JSON.parse(raw);
}

function ratchetsFromCurrent(current) {
  const rawPerFile = {};
  for (const file of Object.keys(current.rawClockPerFile).sort()) {
    rawPerFile[file] = current.rawClockPerFile[file];
  }
  return {
    threeDomAllowlist: Object.keys(current.threeDomHits).sort(),
    rawClockPerFile: rawPerFile,
    trigTotal: current.trigTotal,
    largeFiles: [...current.largeFiles].sort(),
    coreCycles: (current.coreCycles || []).map((c) => [...c].sort()),
  };
}

function summarizeRatchets(ratchet) {
  const clockTotal = Object.values(ratchet.rawClockPerFile || {}).reduce((a, b) => a + b, 0);
  return [
    `three/DOM allowlist: ${(ratchet.threeDomAllowlist || []).length}`,
    `raw-clock uses: ${clockTotal} across ${Object.keys(ratchet.rawClockPerFile || {}).length} files`,
    `trig uses: ${ratchet.trigTotal || 0}`,
    `files over ${LARGE_THRESHOLD} lines: ${(ratchet.largeFiles || []).length}`,
    `core cycles: ${(ratchet.coreCycles || []).length}`,
  ];
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === `file://${entry.replace(/\\/g, '/')}`
      || fileURLToPath(import.meta.url) === path.resolve(entry);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const record = process.argv.includes('--record');
  const current = collectCurrent();
  if (record) {
    // Keep keys this script does not own (e.g. simStepWire) instead of dropping them.
    let existing;
    try {
      existing = loadRatchets();
    } catch {
      existing = {};
    }
    const ratchet = { ...existing, ...ratchetsFromCurrent(current) };
    fs.writeFileSync(RATCHETS_PATH, `${JSON.stringify(ratchet, null, 2)}\n`);
    console.log('recorded scripts/engine/ratchets.json');
    for (const line of summarizeRatchets(ratchet)) console.log(line);
    process.exit(0);
  }
  let ratchet;
  try {
    ratchet = loadRatchets();
  } catch {
    console.error('check-arch: scripts/engine/ratchets.json missing; run: node scripts/engine/check-arch.mjs --record');
    process.exit(1);
  }
  for (const key of ['threeDomAllowlist', 'rawClockPerFile', 'trigTotal', 'largeFiles', 'coreCycles']) {
    if (!(key in ratchet)) {
      console.error(`check-arch: ratchets.json is missing '${key}'`);
      process.exit(1);
    }
  }
  const { ok, failures, suggestions } = evaluateRatchets(current, ratchet);
  for (const f of failures) console.error(`check-arch FAIL ${f}`);
  for (const s of suggestions) console.log(`check-arch note: ${s}`);
  if (!ok) {
    console.error(`check-arch: ${failures.length} violation(s); ratchets may only stay the same or shrink`);
    process.exit(1);
  }
  console.log('check-arch ok');
  for (const line of summarizeRatchets(ratchet)) console.log(`check-arch: ${line}`);
  process.exit(0);
}
