// Architecture guard for the simulation and the one ratchet tool: the sim never imports
// three or the DOM, never reads raw clocks, stays below the large-file ceiling, and keeps
// src/core free of import cycles. Row ratchets in `rows` hold either `absent` entries
// (a path or path:symbol that must be gone) or shrink-only per-file `count` rows. Every
// ratchet number lives in ratchets.json and may only stay the same or shrink.
// The pre-commit hook checks the changed blobs. GitHub checks the complete committed
// tree, including worker reachability and core cycles, with --export-commit.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { deleteSyntaxProblem } from '../lib/landingDeletes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIMITS = 'scripts/engine/ratchets.json';
const RATCHETS_PATH = path.join(ROOT, LIMITS);
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).trim();
const args = isMainModule() ? process.argv.slice(2) : [];
const indexed = args.includes('--index');
const exported = args.find(arg => arg.startsWith('--export-commit='))?.slice(16);
const from = args.find(a => a.startsWith('--base='))?.slice(7);
const base = indexed ? git('rev-parse', '--verify', from || 'HEAD') : from;
const candidate = indexed ? git('write-tree') : exported;
if (candidate != null && !/^[a-f0-9]{40,64}$/.test(candidate)) throw new Error('Invalid export check');
const root = candidate ? git('rev-parse', '--show-toplevel') : ROOT;
const staged = indexed && stagedPaths(root, base, candidate);
if (indexed && !staged.changed.size) process.exit(0);
// Loading the census also loads the parser and game manifest. A path-local check
// must not depend on a different builder's working copy of either one.
const { deadConnections } = indexed ? {} : await import('../lib/eventSurfaceScan.mjs');

export function stagedPaths(root, base, candidate) {
  const changed = new Set(), exportFiles = new Map();
  const raw = git('-C', root, 'diff-tree', '-r', '--raw', '--no-abbrev', '--no-renames', '-z',
    base, candidate, '--', 'src', 'test', LIMITS).split('\0');
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [, , , oid, status] = raw[i].split(' '), file = raw[i + 1];
    changed.add(file);
    if (status !== 'D') exportFiles.set(file, oid);
  }
  return { changed, exportFiles };
}

// The two live definitions used by the static checks must also come from the candidate.
async function definitions() {
  const dir = candidate ? fs.mkdtempSync(path.join(tmpdir(), 'sf-arch-')) : ROOT;
  try {
    if (candidate) {
      const files = ['src/sim/schedule.js', 'src/save/sectionRegistry.js', 'src/core/rng.js'];
      for (const [file, source] of readCommittedContents({ root, commit: candidate, files })) {
        const target = path.join(dir, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, source);
      }
    }
    return await Promise.all(['src/save/sectionRegistry.js', 'src/sim/schedule.js']
      .map(file => import(pathToFileURL(path.join(dir, file)))));
  } finally {
    if (candidate) fs.rmSync(dir, { recursive: true, force: true });
  }
}
const [{ captureEntropy }, { SYSTEM_DECLARATIONS, SYSTEM_CLOCK, getDeclaredSystemClock }] = await definitions();
const SIM_PREFIXES = ['src/core/', 'src/systems/', 'src/sim/', 'src/ai/', 'src/combat/'];
const LARGE_THRESHOLD = 3500;
// Test files allowed to read source, styles, documents or package.json as text by name.
// GATE-17 and triage never delete these. scripts/check-plain-words.mjs is listed for its
// generated en-US catalogue read; future source-graph and generator guards use the real
// API and keep their names here.
export const TESTS_READING_SOURCE_ALLOW = [
  'scripts/check-plain-words.mjs',
  'test/generated-inputs.test.mjs',
  'test/source-entry-roots.test.mjs',
  'test/behaviour-lock-floors.test.mjs',
  'test/drill-charge-save.test.mjs',
  'test/frame-clock-traces.test.mjs',
  'test/hud-marker-canvas.test.mjs',
  'test/input-ring.test.mjs',
  'test/opening-waypoint-ownership.test.mjs',
  'test/retail-frame-recorder.test.mjs',
  'test/run-reset-production-coverage.test.mjs',
  'test/save-mid-flight-read-only.test.mjs',
  'test/sim-worker-graph-no-bare-imports.test.mjs',
  'test/tether-presented-pointer-worker.test.mjs',
  'test/ui-css-sidecars.test.mjs',
  'test/worker-pause-input-lifecycle.test.mjs',
  'test/no-new-off-switches.test.mjs',
  'test/tab-lock.test.mjs',
  'test/f-line-toggle.test.mjs',
  'test/f-aim-over-hud.test.mjs',
  'test/pace-assist.test.mjs',
  'test/pace-assist-b.test.mjs',
  'test/pace-assist-c.test.mjs',
  'test/pace-assist-look.test.mjs',
];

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

const SOURCE_READ_PATTERNS = [
  /(?:^|[^A-Za-z0-9_])src\//,
  /(?:^|[^A-Za-z0-9_])styles\//,
  /\.md(?=[^A-Za-z0-9_]|$)/,
  /package\.json\b/,
];
const READ_CALL_RE = /(?:^|[^A-Za-z0-9_$])(?:readFileSync|readFile)\s*\(/g;

function readCallArguments(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return text.slice(openIndex + 1, i);
    }
  }
  return text.slice(openIndex + 1);
}

function isSourcePathString(text) {
  if (!text) return false;
  const normalized = String(text).replace(/\\/g, '/');
  return SOURCE_READ_PATTERNS.some((re) => re.test(normalized));
}

// Lexical fallback: count direct readFileSync/readFile calls whose argument names source.
function countSourceTextReadsLexical(source) {
  // Offsets are preserved by both strip passes. Find real calls in code (strings and
  // comments blanked), then read the original argument text (strings kept, comments blanked).
  const code = stripCommentsAndStrings(source);
  const noComments = stripCommentsPreserveStrings(source);
  READ_CALL_RE.lastIndex = 0;
  let count = 0;
  let match;
  while ((match = READ_CALL_RE.exec(code)) !== null) {
    const open = match.index + match[0].length - 1;
    const args = readCallArguments(noComments, open).replace(/\\/g, '/');
    if (SOURCE_READ_PATTERNS.some((re) => re.test(args))) count++;
  }
  return count;
}

let cachedParser;
function testParser() {
  if (cachedParser !== undefined) return cachedParser;
  try {
    const require = createRequire(import.meta.url);
    cachedParser = require('@babel/parser').parse || null;
  } catch {
    cachedParser = null;
  }
  return cachedParser;
}

const READ_CALL_NAMES = new Set(['readFileSync', 'readFile']);

function calleeName(callee) {
  if (!callee) return null;
  if (callee.type === 'Identifier') return callee.name;
  if ((callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression')
    && !callee.computed && callee.property?.type === 'Identifier') return callee.property.name;
  return null;
}

function walkAst(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const child of node) walkAst(child, fn); return; }
  if (typeof node.type === 'string') fn(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra'
      || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') continue;
    const value = node[key];
    if (value && typeof value === 'object') walkAst(value, fn);
  }
}

function evalPathExpr(node, vars, seen = new Set()) {
  if (!node) return '';
  switch (node.type) {
    case 'StringLiteral': return node.value;
    case 'TemplateLiteral': {
      let out = '';
      for (let i = 0; i < node.quasis.length; i++) {
        out += node.quasis[i].value.cooked ?? node.quasis[i].value.raw ?? '';
        if (i < node.expressions.length) out += evalPathExpr(node.expressions[i], vars, seen);
      }
      return out;
    }
    case 'BinaryExpression':
      return node.operator === '+'
        ? evalPathExpr(node.left, vars, seen) + evalPathExpr(node.right, vars, seen)
        : '';
    case 'Identifier': {
      if (seen.has(node.name)) return '';
      const init = vars.get(node.name);
      if (!init) return '';
      const next = new Set(seen);
      next.add(node.name);
      return evalPathExpr(init, vars, next);
    }
    case 'CallExpression':
    case 'OptionalCallExpression': {
      const name = calleeName(node.callee);
      if (name === 'fileURLToPath' || name === 'String' || name === 'decodeURIComponent') {
        return evalPathExpr(node.arguments?.[0], vars, seen);
      }
      if (name === 'join' || name === 'resolve') {
        return (node.arguments || []).map((arg) => evalPathExpr(arg, vars, seen)).filter(Boolean).join('/');
      }
      // Unknown wrappers in a path position (e.g. root('styles/ui.css')) carry the path
      // in their arguments.
      return (node.arguments || []).map((arg) => evalPathExpr(arg, vars, seen)).filter(Boolean).join('/');
    }
    case 'NewExpression':
      return calleeName(node.callee) === 'URL' ? evalPathExpr(node.arguments?.[0], vars, seen) : '';
    case 'ConditionalExpression':
      return `${evalPathExpr(node.consequent, vars, seen)} ${evalPathExpr(node.alternate, vars, seen)}`;
    case 'LogicalExpression':
      return `${evalPathExpr(node.left, vars, seen)} ${evalPathExpr(node.right, vars, seen)}`;
    case 'AwaitExpression': return evalPathExpr(node.argument, vars, seen);
    case 'ParenthesizedExpression': return evalPathExpr(node.expression, vars, seen);
    default: return '';
  }
}

// Count calls in one test file's source that read src/, styles/, a markdown file or
// package.json as text (for example readFileSync('src/...') or readFile(new URL('../styles/x.css', ...))).
// The AST pass resolves constant paths and local readFile wrappers; a lexical pass is the fallback.
export function countSourceTextReads(source) {
  if (!/\breadFile(?:Sync)?\s*\(/.test(source)) return 0;
  const parse = testParser();
  if (parse) {
    let ast;
    try {
      ast = parse(source, { sourceType: 'unambiguous', errorRecovery: true });
    } catch {
      ast = null;
    }
    if (ast) {
      const vars = new Map();
      const helpers = new Map();
      const functions = [];
      walkAst(ast, (node) => {
        if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier' && node.init) {
          vars.set(node.id.name, node.init);
          if (node.init.type === 'ArrowFunctionExpression' || node.init.type === 'FunctionExpression') {
            functions.push([node.id.name, node.init]);
          }
        } else if (node.type === 'FunctionDeclaration' && node.id?.type === 'Identifier') {
          functions.push([node.id.name, node]);
        }
      });
      // Mark helpers whose body reaches a file read, propagating through helper calls.
      const readsNow = (node) => {
        let found = false;
        walkAst(node, (child) => {
          if (found || (child.type !== 'CallExpression' && child.type !== 'OptionalCallExpression')) return;
          const name = calleeName(child.callee);
          if (READ_CALL_NAMES.has(name) || helpers.has(name)) found = true;
        });
        return found;
      };
      let changed = true;
      while (changed) {
        changed = false;
        for (const [name, fn] of functions) {
          if (helpers.has(name)) continue;
          if (readsNow(fn)) { helpers.set(name, fn); changed = true; }
        }
      }
      let count = 0;
      walkAst(ast, (node) => {
        if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return;
        const name = calleeName(node.callee);
        if (READ_CALL_NAMES.has(name)) {
          if (isSourcePathString(evalPathExpr(node.arguments?.[0], vars))) count++;
          return;
        }
        const helper = helpers.get(name);
        if (helper && (helper.params || []).length > 0 && (node.arguments || []).length > 0) {
          if (node.arguments.some((arg) => isSourcePathString(evalPathExpr(arg, vars)))) count++;
        }
      });
      return count;
    }
  }
  return countSourceTextReadsLexical(source);
}

function matchesName(filePath, patterns) {
  return patterns.some((pattern) => {
    if (typeof pattern !== 'string' || pattern === '') return false;
    if (!pattern.includes('*')) return filePath === pattern;
    const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${escaped}$`).test(filePath);
  });
}

// Per-file source-read counts for a map of { testPath: source }. Allowed names are skipped.
export function countTestsReadingSource(sources, allow = []) {
  const entries = sources instanceof Map
    ? [...sources.entries()]
    : Array.isArray(sources) ? sources : Object.entries(sources || {});
  const counts = {};
  for (const [file, source] of entries) {
    if (matchesName(file, allow)) continue;
    const n = countSourceTextReads(String(source || ''));
    if (n > 0) counts[file] = n;
  }
  return Object.fromEntries(Object.keys(counts).sort().map((file) => [file, counts[file]]));
}

// Absent entries share the landing gate's one parser (landingDeletes.deleteSyntaxProblem):
// an entry the gate would call invalid fails here too, with the same detail text.
function absentRowSyntaxFailures(rowId, row) {
  if (!row || row.kind !== 'absent') return [];
  const failures = [];
  for (const entry of row.entries || []) {
    const problem = deleteSyntaxProblem(entry);
    if (problem) failures.push(`[${rowId}] invalid absent entry: ${problem.detail}`);
  }
  return failures;
}

export function absentEntrySyntaxFailures(ratchet) {
  const failures = [];
  for (const rowId of Object.keys(ratchet?.rows || {}).sort()) {
    failures.push(...absentRowSyntaxFailures(rowId, ratchet.rows[rowId]));
  }
  return failures;
}

// `absent` row entries are paths or path:symbol pairs. Return the entries still present.
// An entry the shared parser rejects can never count as absent, so it reads as present
// here; evaluateRatchets reports its syntax problem separately instead.
export function findPresentAbsentEntries(entries, { hasPath, readFile }) {
  const present = [];
  for (const entry of entries || []) {
    if (typeof entry !== 'string' || entry === '') continue;
    if (deleteSyntaxProblem(entry)) { present.push(entry); continue; }
    const colon = entry.indexOf(':');
    if (colon === -1) {
      if (hasPath(entry)) present.push(entry);
      continue;
    }
    const file = entry.slice(0, colon);
    const symbol = entry.slice(colon + 1);
    if (symbol === '') {
      if (hasPath(file)) present.push(entry);
      continue;
    }
    const text = readFile(file);
    if (typeof text === 'string' && text.includes(symbol)) present.push(entry);
  }
  return present;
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

// AST scan for three module imports and unbound DOM globals. Falls back to the stripped
// lexical scan when the parser is unavailable or rejects the source, so the guard never
// silently passes.
const THREE_SPEC_RE = /^three(?:\/|$)/;
const DOM_GLOBALS = new Set(['window', 'document', 'navigator']);

function sortThreeDomHits(hits) {
  hits.sort((a, b) => (a.line - b.line)
    || a.kind.localeCompare(b.kind)
    || a.detail.localeCompare(b.detail));
  return hits;
}

function scanThreeDomLexical(source) {
  const full = stripCommentsAndStrings(source);
  const noComments = stripCommentsPreserveStrings(source);
  const hits = [];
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
      hits.push({
        line: lineAt(noComments, m.index),
        kind: 'three-import',
        detail: `imports '${m[1]}'`,
      });
    }
  }
  const domPatterns = [
    { re: /\bdocument\b/g, kind: 'document' },
    { re: /\bwindow\b/g, kind: 'window' },
    { re: /\bnavigator\b/g, kind: 'navigator' },
  ];
  for (const { re, kind } of domPatterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(full)) !== null) {
      hits.push({ line: lineAt(full, m.index), kind, detail: `uses '${kind}'` });
    }
  }
  return sortThreeDomHits(hits);
}

function makeScope(kind) {
  return { kind, bindings: new Set() };
}

function collectPatternNames(pattern, names) {
  if (!pattern || typeof pattern !== 'object') return;
  switch (pattern.type) {
    case 'Identifier':
      names.add(pattern.name);
      return;
    case 'ObjectPattern':
      for (const prop of pattern.properties || []) {
        if (!prop) continue;
        if (prop.type === 'RestElement') collectPatternNames(prop.argument, names);
        else collectPatternNames(prop.value ?? prop.argument, names);
      }
      return;
    case 'ArrayPattern':
      for (const el of pattern.elements || []) collectPatternNames(el, names);
      return;
    case 'AssignmentPattern':
      collectPatternNames(pattern.left, names);
      return;
    case 'RestElement':
      collectPatternNames(pattern.argument, names);
      return;
    case 'TSParameterProperty':
      collectPatternNames(pattern.parameter, names);
      return;
    default:
      return;
  }
}

function declarePattern(pattern, scope) {
  const names = new Set();
  collectPatternNames(pattern, names);
  for (const name of names) scope.bindings.add(name);
}

function scanThreeDomAst(source) {
  const parse = testParser();
  if (!parse) return null;
  let ast;
  try {
    ast = parse(source, { sourceType: 'unambiguous', errorRecovery: true, plugins: ['importAttributes'] });
  } catch {
    return null;
  }
  const program = ast?.type === 'Program' ? ast : ast?.program;
  if (!program || program.type !== 'Program') return null;
  const hits = [];
  const scopes = [];
  const currentScope = () => scopes[scopes.length - 1];
  const isBound = (name) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i].bindings.has(name)) return true;
    }
    return false;
  };
  const addThreeHit = (node, spec) => {
    hits.push({
      line: node.loc?.start?.line ?? 1,
      kind: 'three-import',
      detail: `imports '${spec}'`,
    });
  };
  const noteSourceImport = (node) => {
    const sourceNode = node?.source;
    if (sourceNode?.type === 'StringLiteral' && THREE_SPEC_RE.test(sourceNode.value)) {
      addThreeHit(node, sourceNode.value);
    }
  };
  const noteCallImport = (node) => {
    const callee = node.callee;
    const dynamicImport = !!callee && (callee.type === 'Import'
      || (callee.type === 'Identifier' && callee.name === 'import'));
    const requireCall = callee?.type === 'Identifier' && callee.name === 'require';
    if (!dynamicImport && !requireCall) return;
    const arg = node.arguments?.[0];
    if (arg?.type === 'StringLiteral' && THREE_SPEC_RE.test(arg.value)) {
      addThreeHit(node, arg.value);
    }
  };

  function collectBlockDeclarations(statements, scope) {
    for (const raw of statements || []) {
      if (!raw) continue;
      if (raw.type === 'ExportNamedDeclaration') {
        if (raw.declaration) collectBlockDeclarations([raw.declaration], scope);
        continue;
      }
      if (raw.type === 'ExportDefaultDeclaration') {
        const decl = raw.declaration;
        if (decl && (decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration')
          && decl.id?.type === 'Identifier') {
          scope.bindings.add(decl.id.name);
        }
        continue;
      }
      if (raw.type === 'VariableDeclaration') {
        if (raw.kind !== 'var') {
          for (const decl of raw.declarations || []) declarePattern(decl.id, scope);
        }
      } else if ((raw.type === 'FunctionDeclaration' || raw.type === 'ClassDeclaration')
        && raw.id?.type === 'Identifier') {
        scope.bindings.add(raw.id.name);
      } else if (raw.type === 'ImportDeclaration') {
        for (const spec of raw.specifiers || []) {
          if (spec.local?.type === 'Identifier') scope.bindings.add(spec.local.name);
        }
      }
    }
  }

  // Hoisted var and function declarations for a function/program scope. Nested functions
  // (and class static blocks) own their own scopes, so do not descend into them.
  function collectVarBindings(node, scope) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) collectVarBindings(child, scope);
      return;
    }
    const type = node.type;
    if (!type) return;
    if (type === 'FunctionDeclaration') {
      if (node.id?.type === 'Identifier') scope.bindings.add(node.id.name);
      return;
    }
    if (type === 'FunctionExpression' || type === 'ArrowFunctionExpression'
      || type === 'ObjectMethod' || type === 'ClassMethod' || type === 'ClassPrivateMethod'
      || type === 'StaticBlock') {
      return;
    }
    if (type === 'VariableDeclaration') {
      if (node.kind === 'var') {
        for (const decl of node.declarations || []) declarePattern(decl.id, scope);
      }
      return;
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra'
        || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments'
        || key === 'range') continue;
      const value = node[key];
      if (value && typeof value === 'object') collectVarBindings(value, scope);
    }
  }

  function visitPatternExprs(pattern) {
    if (!pattern || typeof pattern !== 'object') return;
    switch (pattern.type) {
      case 'Identifier':
        return;
      case 'ObjectPattern':
        for (const prop of pattern.properties || []) {
          if (!prop) continue;
          if (prop.type === 'RestElement') visitPatternExprs(prop.argument);
          else {
            if (prop.computed) visitNode(prop.key);
            visitPatternExprs(prop.value);
          }
        }
        return;
      case 'ArrayPattern':
        for (const el of pattern.elements || []) visitPatternExprs(el);
        return;
      case 'AssignmentPattern':
        visitPatternExprs(pattern.left);
        visitNode(pattern.right);
        return;
      case 'RestElement':
        visitPatternExprs(pattern.argument);
        return;
      case 'TSParameterProperty':
        visitPatternExprs(pattern.parameter);
        return;
      default:
        visitNode(pattern);
    }
  }

  function visitBlock(node) {
    const blockScope = makeScope('block');
    collectBlockDeclarations(node.body, blockScope);
    scopes.push(blockScope);
    for (const stmt of node.body || []) visitNode(stmt);
    scopes.pop();
  }

  function visitFunction(node) {
    if (node.type === 'FunctionDeclaration' && node.id?.type === 'Identifier') {
      currentScope().bindings.add(node.id.name);
    }
    const fnScope = makeScope('function');
    if (node.id?.type === 'Identifier') fnScope.bindings.add(node.id.name);
    for (const param of node.params || []) declarePattern(param, fnScope);
    scopes.push(fnScope);
    if (node.body?.type === 'BlockStatement') collectVarBindings(node.body.body, fnScope);
    for (const param of node.params || []) visitPatternExprs(param);
    if (node.body) {
      if (node.body.type === 'BlockStatement') visitBlock(node.body);
      else visitNode(node.body);
    }
    scopes.pop();
  }

  function visitStaticBlock(node) {
    const fnScope = makeScope('function');
    scopes.push(fnScope);
    collectVarBindings(node.body, fnScope);
    const blockScope = makeScope('block');
    collectBlockDeclarations(node.body, blockScope);
    scopes.push(blockScope);
    for (const stmt of node.body || []) visitNode(stmt);
    scopes.pop();
    scopes.pop();
  }

  function visitClass(node) {
    if (node.type === 'ClassDeclaration' && node.id?.type === 'Identifier') {
      currentScope().bindings.add(node.id.name);
    }
    const classScope = makeScope('class');
    if (node.id?.type === 'Identifier') classScope.bindings.add(node.id.name);
    scopes.push(classScope);
    if (node.superClass) visitNode(node.superClass);
    for (const el of node.body?.body || []) {
      if (!el) continue;
      switch (el.type) {
        case 'ClassMethod':
        case 'ClassPrivateMethod':
          if (el.computed) visitNode(el.key);
          visitFunction(el);
          break;
        case 'ClassProperty':
        case 'PropertyDefinition':
        case 'ClassAccessorProperty':
          if (el.computed) visitNode(el.key);
          if (el.value) visitNode(el.value);
          break;
        case 'ClassPrivateProperty':
          if (el.value) visitNode(el.value);
          break;
        case 'MethodDefinition':
          if (el.computed) visitNode(el.key);
          visitNode(el.value);
          break;
        case 'StaticBlock':
          visitStaticBlock(el);
          break;
        default:
          visitNode(el);
      }
    }
    scopes.pop();
  }

  function visitNode(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visitNode(child);
      return;
    }
    switch (node.type) {
      case 'Identifier':
        if (DOM_GLOBALS.has(node.name) && !isBound(node.name)) {
          hits.push({
            line: node.loc?.start?.line ?? 1,
            kind: node.name,
            detail: `uses '${node.name}'`,
          });
        }
        return;
      case 'ImportDeclaration':
        noteSourceImport(node);
        return;
      case 'ExportNamedDeclaration':
        if (node.source) {
          noteSourceImport(node);
        } else if (!node.declaration) {
          for (const spec of node.specifiers || []) {
            if (spec.type === 'ExportSpecifier') visitNode(spec.local);
          }
        }
        if (node.declaration) visitNode(node.declaration);
        return;
      case 'ExportAllDeclaration':
        noteSourceImport(node);
        return;
      case 'ExportDefaultDeclaration':
        if (node.declaration) visitNode(node.declaration);
        return;
      case 'ExportSpecifier':
        visitNode(node.local);
        return;
      case 'ImportSpecifier':
      case 'ImportDefaultSpecifier':
      case 'ImportNamespaceSpecifier':
        return;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        visitFunction(node);
        return;
      case 'ObjectMethod':
      case 'ClassMethod':
      case 'ClassPrivateMethod':
        if (node.computed) visitNode(node.key);
        visitFunction(node);
        return;
      case 'ClassDeclaration':
      case 'ClassExpression':
        visitClass(node);
        return;
      case 'BlockStatement':
        visitBlock(node);
        return;
      case 'StaticBlock':
        visitStaticBlock(node);
        return;
      case 'VariableDeclaration':
        for (const decl of node.declarations || []) {
          visitPatternExprs(decl.id);
          if (decl.init) visitNode(decl.init);
        }
        return;
      case 'SwitchStatement': {
        visitNode(node.discriminant);
        const switchScope = makeScope('block');
        for (const item of node.cases || []) collectBlockDeclarations(item.consequent, switchScope);
        scopes.push(switchScope);
        for (const item of node.cases || []) {
          if (item.test) visitNode(item.test);
          for (const stmt of item.consequent || []) visitNode(stmt);
        }
        scopes.pop();
        return;
      }
      case 'ForStatement': {
        const loopScope = makeScope('loop');
        scopes.push(loopScope);
        if (node.init) {
          if (node.init.type === 'VariableDeclaration' && node.init.kind !== 'var') {
            for (const decl of node.init.declarations || []) declarePattern(decl.id, loopScope);
          }
          visitNode(node.init);
        }
        if (node.test) visitNode(node.test);
        if (node.update) visitNode(node.update);
        if (node.body) visitNode(node.body);
        scopes.pop();
        return;
      }
      case 'ForInStatement':
      case 'ForOfStatement': {
        const loopScope = makeScope('loop');
        scopes.push(loopScope);
        if (node.left) {
          if (node.left.type === 'VariableDeclaration' && node.left.kind !== 'var') {
            for (const decl of node.left.declarations || []) declarePattern(decl.id, loopScope);
          }
          visitNode(node.left);
        }
        if (node.right) visitNode(node.right);
        if (node.body) visitNode(node.body);
        scopes.pop();
        return;
      }
      case 'CatchClause': {
        const catchScope = makeScope('block');
        if (node.param) declarePattern(node.param, catchScope);
        scopes.push(catchScope);
        if (node.param) visitPatternExprs(node.param);
        if (node.body) visitNode(node.body);
        scopes.pop();
        return;
      }
      case 'LabeledStatement':
        if (node.body) visitNode(node.body);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'MetaProperty':
      case 'PrivateName':
      case 'StringLiteral':
      case 'NumericLiteral':
      case 'BooleanLiteral':
      case 'NullLiteral':
      case 'RegExpLiteral':
      case 'BigIntLiteral':
      case 'DecimalLiteral':
      case 'ThisExpression':
      case 'Super':
      case 'Directive':
      case 'DirectiveLiteral':
      case 'TemplateElement':
      case 'ImportAttribute':
        return;
      case 'MemberExpression':
      case 'OptionalMemberExpression':
        visitNode(node.object);
        if (node.computed) visitNode(node.property);
        return;
      case 'ObjectProperty':
      case 'Property':
        if (node.computed) visitNode(node.key);
        visitNode(node.value);
        return;
      case 'MethodDefinition':
        if (node.computed) visitNode(node.key);
        visitNode(node.value);
        return;
      case 'PropertyDefinition':
      case 'ClassProperty':
      case 'ClassAccessorProperty':
        if (node.computed) visitNode(node.key);
        if (node.value) visitNode(node.value);
        return;
      case 'ClassPrivateProperty':
        if (node.value) visitNode(node.value);
        return;
      case 'CallExpression':
      case 'OptionalCallExpression':
        noteCallImport(node);
        if (node.callee && node.callee.type !== 'Import') visitNode(node.callee);
        for (const arg of node.arguments || []) visitNode(arg);
        return;
      case 'ImportExpression':
        if (node.source?.type === 'StringLiteral') {
          if (THREE_SPEC_RE.test(node.source.value)) addThreeHit(node, node.source.value);
        } else {
          visitNode(node.source);
        }
        if (node.options) visitNode(node.options);
        return;
      case 'TemplateLiteral':
        for (const expr of node.expressions || []) visitNode(expr);
        return;
      case 'TaggedTemplateExpression':
        visitNode(node.tag);
        visitNode(node.quasi);
        return;
      default: {
        for (const key of Object.keys(node)) {
          if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra'
            || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments'
            || key === 'range') continue;
          const value = node[key];
          if (value && typeof value === 'object') visitNode(value);
        }
      }
    }
  }

  const programScope = makeScope('function');
  scopes.push(programScope);
  collectVarBindings(program.body, programScope);
  collectBlockDeclarations(program.body, programScope);
  for (const stmt of program.body || []) visitNode(stmt);
  scopes.pop();
  return sortThreeDomHits(hits);
}

// Scan one file's source. Returns hits with 1-based line numbers plus counts.
export function scanFile(filePath, source) {
  const full = stripCommentsAndStrings(source);
  const threeDomHits = scanThreeDomAst(source) ?? scanThreeDomLexical(source);

  const rawClockHits = [];
  const clockPatterns = [
    { re: /\bMath\s*\.\s*random\b/g, pattern: 'Math.random' },
    { re: /\bDate\s*\.\s*now\b/g, pattern: 'Date.now' },
    { re: /\bperformance\s*\.\s*now\b/g, pattern: 'performance.now' },
    { re: /\bnew\s+Date\s*\(\s*\)/g, pattern: 'new Date' },
  ];
  for (const { re, pattern } of clockPatterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(full)) !== null) {
      rawClockHits.push({ line: lineAt(full, m.index), pattern });
    }
  }
  rawClockHits.sort((a, b) => a.line - b.line);

  return {
    threeDomHits,
    rawClockHits,
    rawClockCount: rawClockHits.length,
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

// Test sources as they exist at one commit. Reading committed blobs (never the working tree)
// keeps another agent's uncommitted test edit from moving the testsReadingSource count.
export function readCommittedTestSources({ root = ROOT, commit = 'HEAD' } = {}) {
  const listed = spawnSync('git', ['grep', '-l', '-I', '-F', 'readFile', commit, '--', 'test'], {
    cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20,
  });
  if (listed.error) throw listed.error;
  if (listed.status === 1) return new Map();
  if (listed.status !== 0) {
    const err = `${listed.stderr || ''}`.trim();
    if (/pathspec 'test' did not match/i.test(err)) return new Map();
    throw new Error(`git grep test sources at ${commit} failed: ${err}`);
  }
  const prefix = `${commit}:`;
  const files = [...new Set(listed.stdout.split(/\r?\n/).map((line) => (
    line.startsWith(prefix) ? line.slice(prefix.length) : line)).filter(Boolean))]
    .filter((file) => /\.(?:mjs|js|cjs)$/i.test(file));
  return readCommittedContents({ root, commit, files });
}

// Absent coverage metadata also fails. Deleting the list must never turn it green.
export function measureSaveEntropy(entropy) {
  const count = Array.isArray(entropy?.uncovered) ? entropy.uncovered.length : 1;
  return { counts: count ? { 'src/save/saveSystem.js': count } : {} };
}

export function measureTestsReadingSource(row, options = {}) {
  const allow = Array.isArray(row?.allow) ? row.allow : TESTS_READING_SOURCE_ALLOW;
  const sources = options.changed ? readCommittedContents({
    ...options, files: [...options.changed].filter(file => /^test\/.*\.[cm]?js$/i.test(file) && options.exportFiles.has(file)),
  }) : readCommittedTestSources(options);
  return { counts: countTestsReadingSource(sources, allow) };
}

function listAllTrackedFiles({ root = ROOT, commit } = {}) {
  const args = commit ? ['ls-tree', '-rz', '--full-tree', commit] : ['ls-files', '-z'];
  const out = execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  const files = new Map();
  for (const row of out.split('\0')) {
    if (!row) continue;
    // The tree already gives us the exact blob id. Looking up tree:path once
    // per module made Git walk the same large directory thousands of times.
    const tab = commit ? row.indexOf('\t') : -1;
    files.set(row.slice(tab + 1), commit ? row.slice(row.lastIndexOf(' ', tab) + 1, tab) : null);
  }
  return files;
}

// Contents of tracked files at one commit, read through Git (never the working tree).
// --export-commit uses this so another agent's uncommitted edits cannot look like ours.
function readCommittedContents({ root = ROOT, commit, files, exportFiles }) {
  const contents = new Map();
  if (!files.length) return contents;
  const input = files.map(file => exportFiles?.get?.(file) || `${commit}:${file}`).join('\n') + '\n';
  const batch = spawnSync('git', ['cat-file', '--batch', '--buffer'], {
    cwd: root, input, windowsHide: true, maxBuffer: 256 << 20,
  });
  if (batch.error) throw batch.error;
  if (batch.status !== 0) {
    throw new Error(`git cat-file --batch at ${commit} failed: ${`${batch.stderr || ''}`.trim()}`);
  }
  const out = batch.stdout;
  let at = 0;
  for (const file of files) {
    const eol = out.indexOf(0x0a, at);
    if (eol < 0) throw new Error('Missing Git blob: ' + file);
    const header = out.toString('utf8', at, eol);
    at = eol + 1;
    const [oid, type, size] = header.split(' ');
    const length = Number(size);
    if (!/^[a-f0-9]+$/i.test(oid || '') || type !== 'blob' || !Number.isFinite(length) || at + length > out.length) throw new Error('Invalid Git blob: ' + file);
    contents.set(file, out.toString('utf8', at, at + length));
    at += length + 1;
  }
  return contents;
}

// Clock and pump rows folded from the one-world-clock scan and the one-frame-loop allow-list.
// Each row is a shrink-only per-file count under rows; baselines live in ratchets.json.
export const CLOCK_ROW_IDS = [
  'rawClockReads',
  'rawFramePumps',
  'presentationSimTimeReads',
  'renderTimeScaleReads',
  'renderRawFrameDtReads',
  'privateDt',
  'pacingScaleReads',
  'runnerAlphaReads',
  'accumulatorReads',
  'getGamepads',
  'globalKeyListeners',
];

const CLOCK_CLIENT_PREFIXES = [
  'src/render/', 'src/ui/', 'src/audio/', 'src/runtime/',
  'src/features/', 'src/presentation/', 'src/core/',
];
const RAW_CLOCK_EXCLUDED = new Set([
  'src/core/wallNow.js',
  'src/render/gpuTimers.js',
  'src/core/presentationRunner.js',
]);
const RAW_PUMP_EXCLUDED = new Set([
  'src/core/presentationRunner.js',
  'src/ui/uiFrameClock.js',
]);
const RAW_CLOCK_RE = /\bMath\s*\.\s*random\b|\bDate\s*\.\s*now\b|\bperformance\s*\.\s*now\b|\bnew\s+Date\s*\(\s*\)/g;
const RAW_PUMP_CALL_RE = /(?:^|[^\w$])(?:[\w$]+\??\.)*(?:requestAnimationFrame|setInterval)\s*\(/g;
const RENDER_CLOCK_PATTERNS = {
  presentationSimTimeReads: /\bstate\b[\w.?]*\??\.simTime\b|\bstate\s*&&\s*state\.simTime\b/,
  renderTimeScaleReads: /\bstate\b[\w.?]*\??\.timeScale\b/,
  renderRawFrameDtReads: /\b(?:_lastFrameDt|_lastRawFrameDt|_presentationFrameDt|presentElapsedS|rawFrameDt)\b/,
};
const PRIVATE_DT_RE = /\(\s*(?:now|t|time|ts|timestamp|at|nowMs|seconds?|sec)\s*-\s*(?:last\w*|prev\w*|previous\w*|this\._last\w*|this\.last\w*|_last\w*|\w*last\w*)\s*\)\s*\/\s*1000/i;
const PACING_SCALE_RE = /\b(?:easedPacingScale|isTimedPacing|samplePacingRamp)\b/g;
const RUNNER_ALPHA_CALL_RE = /\??\.\s*interpolationAlpha\s*\(/g;
const ACCUMULATOR_REF_RE = /\bstate\b[\w.?]*\??\.accumulator\b|\bstate\s*&&\s*state\.accumulator\b/g;
const GAMEPAD_POLL_RE = /\.\s*getGamepads\b/;
const GLOBAL_KEY_LISTENER_RE = /\b(?:window|document|win|doc|documentRef|globalThis|self)(?:\s*\??\.\s*defaultView)?\s*\??\.\s*addEventListener\s*(?:\?\.)?\s*\(\s*['"](?:keydown|keyup)['"]/;

function isClockSourceFile(filePath) {
  return /\.m?js$/.test(filePath) && !/\.test\.m?js$/.test(filePath) && !/\.generated\.js$/.test(filePath);
}

function isClientClockFile(filePath) {
  return CLOCK_CLIENT_PREFIXES.some((prefix) => filePath.startsWith(prefix));
}

function sourceEntries(sources) {
  if (sources instanceof Map) return [...sources.entries()];
  return Object.entries(sources || {});
}

function countRegexMatches(text, pattern) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  let n = 0;
  while (re.exec(text) !== null) n++;
  return n;
}

function countMatchingLines(text, pattern) {
  let n = 0;
  for (const line of String(text || '').split(/\r?\n/)) if (pattern.test(line)) n++;
  return n;
}

function countRawFramePumps(filePath, strippedCode) {
  if (RAW_PUMP_EXCLUDED.has(filePath)) return 0;
  return countRegexMatches(strippedCode, RAW_PUMP_CALL_RE);
}

function countRenderClockLines(text, strippedCode, pattern) {
  const codeLines = strippedCode.split(/\r?\n/);
  const rawLines = String(text || '').split(/\r?\n/);
  let n = 0;
  for (let i = 0; i < codeLines.length; i++) {
    if (!pattern.test(codeLines[i])) continue;
    const line = rawLines[i] || '';
    const prev = i > 0 ? (rawLines[i - 1] || '') : '';
    const excused = /one-clock:\s*\S/.test(line)
      || (/^\s*\/\//.test(prev) && /one-clock:\s*\S/.test(prev));
    if (!excused) n++;
  }
  return n;
}

function countAccumulatorReads(code) {
  const re = new RegExp(ACCUMULATOR_REF_RE.source, 'g');
  let n = 0;
  let match;
  while ((match = re.exec(code)) !== null) {
    const after = code.slice(match.index + match[0].length);
    if (/^\s*(?:=(?!=)|[+\-*/%&|^]=|\?\?=|&&=|\|\|=|\+\+|--)/.test(after)) continue;
    n++;
  }
  return n;
}

// Measure several clock rows from a { path: source } Map or object in one pass. The rule is
// decided by row id so ratchets.json stays plain per-file counts.
export function measureClockRows(rowIds, sources) {
  const wanted = new Set(rowIds);
  const out = {};
  for (const id of rowIds) out[id] = {};
  const add = (id, file, n) => {
    if (wanted.has(id) && n > 0) out[id][file] = n;
  };
  for (const [file, source] of sourceEntries(sources)) {
    if (!isClockSourceFile(file)) continue;
    const text = String(source || '');
    let codeNoStrings = null;
    let codeKeepStrings = null;
    const noStrings = () => (codeNoStrings ??= stripCommentsAndStrings(text));
    const keepStrings = () => (codeKeepStrings ??= stripCommentsPreserveStrings(text));
    if (wanted.has('rawClockReads') && !file.startsWith('src/testing/') && !RAW_CLOCK_EXCLUDED.has(file)) {
      add('rawClockReads', file, countRegexMatches(noStrings(), RAW_CLOCK_RE));
    }
    if (wanted.has('rawFramePumps')) add('rawFramePumps', file, countRawFramePumps(file, keepStrings()));
    if (file.startsWith('src/render/')) {
      for (const id of ['presentationSimTimeReads', 'renderTimeScaleReads', 'renderRawFrameDtReads']) {
        if (wanted.has(id)) add(id, file, countRenderClockLines(text, keepStrings(), RENDER_CLOCK_PATTERNS[id]));
      }
    }
    if (isClientClockFile(file)) {
      if (wanted.has('privateDt')) add('privateDt', file, countMatchingLines(noStrings(), PRIVATE_DT_RE));
      if (wanted.has('pacingScaleReads') && file !== 'src/core/timeEffects.js') {
        add('pacingScaleReads', file, countRegexMatches(noStrings(), PACING_SCALE_RE));
      }
      if (wanted.has('runnerAlphaReads')) add('runnerAlphaReads', file, countRegexMatches(noStrings(), RUNNER_ALPHA_CALL_RE));
      if (wanted.has('accumulatorReads')) add('accumulatorReads', file, countAccumulatorReads(noStrings()));
    }
    if (file !== 'src/core/inputCapture.js') {
      if (wanted.has('getGamepads')) add('getGamepads', file, countMatchingLines(noStrings(), GAMEPAD_POLL_RE));
      if (wanted.has('globalKeyListeners')) add('globalKeyListeners', file, countMatchingLines(keepStrings(), GLOBAL_KEY_LISTENER_RE));
    }
  }
  for (const id of rowIds) {
    out[id] = { counts: Object.fromEntries(Object.keys(out[id]).sort().map((file) => [file, out[id][file]])) };
  }
  return out;
}

export function measureClockRow(rowId, sources) {
  if (!CLOCK_ROW_IDS.includes(rowId)) throw new Error(`check-arch: unknown clock row '${rowId}'`);
  return measureClockRows([rowId], sources)[rowId];
}

function sortedCounts(counts) {
  return Object.fromEntries(Object.keys(counts).sort().map((file) => [file, counts[file]]));
}

function sortedDetails(details) {
  return Object.fromEntries(Object.keys(details).sort().map((file) => [file, details[file]]));
}

// Per-file size ceilings: every source file over the giant threshold is a count row entry
// seeded at its line count. Growth, a new giant file and a file crossing the threshold fail;
// a lower count prints GATE-5's --tighten command and --tighten removes a file below it.
export function measureLargeFiles(sources) {
  const counts = {};
  for (const [file, source] of sourceEntries(sources)) {
    if (!isSourceFile(file)) continue;
    const lines = countLines(String(source || ''));
    if (lines > LARGE_THRESHOLD) counts[file] = lines;
  }
  return { counts: sortedCounts(counts) };
}

// Resolve the module files src/sim/schedule.js registers as non-glass systems. Glass owners
// are the HUD, voice, platform and render systems on the main lane; every other registered
// system belongs to the simulation closure a page module must not pull in by import.
function registeredNonGlassSystemModules() {
  const modules = new Map();
  for (const declaration of SYSTEM_DECLARATIONS) {
    const modulePath = resolveRelative('src/sim/schedule.js', declaration.binding.module);
    const glass = getDeclaredSystemClock(declaration.id) === SYSTEM_CLOCK.GLASS;
    if (!modules.has(modulePath)) modules.set(modulePath, []);
    modules.get(modulePath).push({ id: declaration.id, glass });
  }
  const nonGlass = new Map();
  for (const [modulePath, entries] of modules) {
    const ids = entries.filter((entry) => !entry.glass).map((entry) => entry.id).sort();
    if (ids.length > 0) nonGlass.set(modulePath, ids);
  }
  return nonGlass;
}

const REGISTERED_NON_GLASS_MODULES = registeredNonGlassSystemModules();
const PRESENTATION_BOUNDARY_PREFIXES = ['src/ui/', 'src/render/', 'src/audio/'];

// Static imports, re-exports and literal dynamic imports. Comments and string bodies are
// blanked for the token position check; the specifier comes from the string-preserving pass.
function extractModuleSpecifiers(source) {
  const noComments = stripCommentsPreserveStrings(source);
  const code = stripCommentsAndStrings(source);
  const found = [];
  const patterns = [
    /\b(import|export)\s+(?:[^;'"`]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\b(import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(noComments)) !== null) {
      const keyword = match[1];
      if (code.slice(match.index, match.index + keyword.length) !== keyword) continue;
      found.push({ spec: match[2], line: lineAt(noComments, match.index) });
    }
  }
  return found;
}

function resolveSourceSpecifier(fromFile, specifier, known) {
  if (!specifier.startsWith('.')) return null;
  const base = resolveRelative(fromFile, specifier);
  for (const candidate of [base, `${base}.js`, `${base}.mjs`, `${base}/index.js`]) {
    if (known.has(candidate)) return candidate;
  }
  return null;
}

// presentationBoundary: a page module (src/ui, src/render, src/audio) may not import a module
// that src/sim/schedule.js registers as a non-glass system. Counts edges per page file.
export function measurePresentationBoundary(sources, targets = REGISTERED_NON_GLASS_MODULES) {
  const counts = {};
  const details = {};
  for (const [file, source] of sourceEntries(sources)) {
    if (!isSourceFile(file)) continue;
    if (!PRESENTATION_BOUNDARY_PREFIXES.some((prefix) => file.startsWith(prefix))) continue;
    for (const { spec, line } of extractModuleSpecifiers(String(source || ''))) {
      const target = resolveSourceSpecifier(file, spec, targets);
      if (!target) continue;
      counts[file] = (counts[file] || 0) + 1;
      const names = targets.get(target).map((id) => `'${id}'`).join(', ');
      (details[file] ||= []).push(
        `line ${line} imports ${spec} (${target}: registered non-glass system ${names})`,
      );
    }
  }
  return { counts: sortedCounts(counts), details: sortedDetails(details) };
}

const PROGRAMS = 'src/render/flightPrograms.generated.js';

export function measureFlightPrograms(source) {
  const ast = testParser()(source, { sourceType: 'module' });
  const collection = ast.program.body.flatMap(node => node.declaration?.declarations ?? [])
    .find(item => item.id.name === 'collection')?.init;
  if (collection?.type !== 'ArrayExpression' || collection.elements.some(e => !e || e.type === 'SpreadElement')) {
    throw new Error(PROGRAMS + ': expected a static collection array');
  }
  return { counts: { [PROGRAMS]: collection.elements.length } };
}

// The drawing core's counts (design/program/engine/TARGET.md 5.2): only the core may add to the
// scene, make or patch materials, load or upload textures and hide the unready. Each row counts
// matching lines per file under src/render, so its total is what `git grep -nE` counts.
export const DRAWING_CORE_PATTERNS = {
  renderSceneAdds: /scene\.add\(/,
  renderMaterialNews: /new (THREE\.)?(Mesh(Standard|Physical|Basic|Lambert|Phong|Depth)Material|(Raw)?ShaderMaterial|SpriteMaterial|PointsMaterial|LineBasicMaterial)\(/,
  renderCompileHooks: /onBeforeCompile *=([^=]|$)/,
  renderTextureLoaders: /new THREE\.TextureLoader\(/,
  renderTextureInits: /\.initTexture\(/,
  renderPendingWrites: /\.(pipelinesPending|geometryPending) *=([^=]|$)/,
};

export function measureDrawingCore(rowId, sources) {
  const counts = {};
  for (const [file, source] of sourceEntries(sources)) {
    if (!file.startsWith('src/render/') || !isSourceFile(file)) continue;
    const found = countMatchingLines(source, DRAWING_CORE_PATTERNS[rowId]);
    if (found > 0) counts[file] = found;
  }
  return { counts: sortedCounts(counts) };
}

// File growth is judged per commit, so an ordinary fix never meets a shared number and a
// split file nets to zero. A commit past this many net source lines has to say why.
export const COMMIT_GROWTH_LIMIT = 300;

export function netSourceGrowth(numstat) {
  return String(numstat).split('\n').reduce((sum, row) => {
    const [added, removed, file] = row.split('\t');
    return file && isSourceFile(file) ? sum + Number(added) - Number(removed) : sum;
  }, 0);
}

const CLOCK_ROW_CACHE = new WeakMap();
export function measureDeadConnections(sources, declarations = SYSTEM_DECLARATIONS) {
  const counts = {}, details = {};
  for (const { key, files, loss } of deadConnections(sources, declarations)) {
    const id = key.startsWith('unheard ') || key.startsWith('unsent ') ? key : key + ' in ' + files[0];
    counts[id] = 1;
    details[id] = [loss + ' in ' + files.join(', ')];
  }
  return { counts, details };
}

const COUNT_ROW_MEASURERS = {
  deadConnections: (row, options) => measureDeadConnections(options.sources),
  saveEntropyUncovered: () => measureSaveEntropy(captureEntropy({ state: {} })),
  testsReadingSource: measureTestsReadingSource,
  largeFiles: (row, options) => measureLargeFiles(options.sources || {}),
  presentationBoundary: (row, options) => measurePresentationBoundary(options.sources || {}),
  flightPrograms: (row, options) => measureFlightPrograms(options.sources.get(PROGRAMS)),
};
for (const rowId of Object.keys(DRAWING_CORE_PATTERNS)) {
  COUNT_ROW_MEASURERS[rowId] = (row, options) => measureDrawingCore(rowId, options.sources || {});
}
for (const rowId of CLOCK_ROW_IDS) {
  COUNT_ROW_MEASURERS[rowId] = (row, options) => {
    let cache = CLOCK_ROW_CACHE.get(options);
    if (!cache) {
      cache = measureClockRows(CLOCK_ROW_IDS, options.sources || {});
      CLOCK_ROW_CACHE.set(options, cache);
    }
    return cache[rowId];
  };
}

function measureRows(ratchet, options = {}) {
  const rowDefs = ratchet && ratchet.rows
    ? ratchet.rows
    : { testsReadingSource: { kind: 'count', allow: TESTS_READING_SOURCE_ALLOW, counts: {} } };
  const measurements = {};
  let trackedFiles = options.exportFiles;
  for (const [rowId, row] of Object.entries(rowDefs)) {
    if (!row || typeof row !== 'object') throw new Error(`check-arch: row '${rowId}' is not an object`);
    if (row.kind === 'count') {
      const measure = COUNT_ROW_MEASURERS[rowId];
      if (!measure) throw new Error(`check-arch: count row '${rowId}' has no measurer`);
      if (options.changed && (rowId === 'deadConnections' ||
          (rowId === 'flightPrograms' && !options.changed.has(PROGRAMS)))) continue;
      measurements[rowId] = measure(row, options);
    } else if (row.kind === 'absent') {
      trackedFiles ??= listAllTrackedFiles(options);
      const readFile = (file) => {
        if (options.commit) {
          if (!trackedFiles.has(file)) return null;
          try {
            return execFileSync('git', ['show', `${options.commit}:${file}`], { cwd: options.root ?? ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
          } catch {
            return null;
          }
        }
        const full = path.join(ROOT, file);
        if (fs.existsSync(full)) return fs.readFileSync(full, 'utf8');
        if (!trackedFiles.has(file)) return null;
        try {
          return execFileSync('git', ['show', `${options.commit ?? 'HEAD'}:${file}`], { cwd: options.root ?? ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
        } catch {
          return null;
        }
      };
      const hasPath = (file) => options.commit
        ? trackedFiles.has(file)
        : trackedFiles.has(file) || fs.existsSync(path.join(ROOT, file));
      measurements[rowId] = { present: findPresentAbsentEntries(row.entries || [], { hasPath, readFile }) };
    }
  }
  return measurements;
}

// Single pass: every src file is read exactly once per run. With --export-commit every
// file comes from that commit's Git blobs, never the working tree; otherwise from disk.
// Row measurements use the ratchet's row definitions (their allow-lists and absent entries).
export function collectCurrent(ratchet = null, options = {}) {
  const exportFiles = options.exportFiles ?? (options.commit ? listAllTrackedFiles(options) : null);
  const allFiles = (exportFiles ? [...exportFiles.keys()] : listSrcFiles())
    .filter(file => file.startsWith('src/') && isSourceFile(file) && (!options.changed || options.changed.has(file)));
  const sources = options.commit
    ? readCommittedContents({ ...options, exportFiles, files: allFiles })
    : new Map();
  const threeDomHits = {};
  const coreContents = new Map();
  for (const file of allFiles) {
    if (!options.commit) {
      // A file deleted but not yet committed is still in `git ls-files`; skip it.
      if (!exportFiles && !fs.existsSync(path.join(ROOT, file))) continue;
      sources.set(file, fs.readFileSync(path.join(ROOT, file), 'utf8'));
    }
    const content = sources.get(file);
    if (!options.changed && file.startsWith('src/core/')) coreContents.set(file, content);
    if (isSimFile(file)) {
      const scan = scanFile(file, content);
      if (scan.threeDomHits.length > 0) threeDomHits[file] = scan.threeDomHits;
    }
  }
  const { cycles, edges } = options.changed ? {} : findCoreCycles(coreContents);
  return {
    threeDomHits,
    coreCycles: cycles,
    cycleEdges: edges,
    rows: measureRows(ratchet, { ...options, exportFiles, sources }),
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
  const curCycles = (current.coreCycles || []).map((c) => [...c].sort());
  const curEdges = current.cycleEdges || [];

  const allowlist = [...(ratchet.threeDomAllowlist || [])].sort();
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

  const rows = ratchet.rows || {};
  const curRows = current.rows || {};
  for (const rowId of Object.keys(rows).sort()) {
    const row = rows[rowId] || {};
    if (row.kind === 'absent') {
      failures.push(...absentRowSyntaxFailures(rowId, row));
      const present = new Set(curRows[rowId]?.present || []);
      for (const entry of row.entries || []) {
        if (deleteSyntaxProblem(entry)) continue;
        if (present.has(entry)) failures.push(`[${rowId}] ${entry}: absent row entry is still present`);
      }
    } else if (row.kind === 'count') {
      const ratCounts = row.counts || {};
      const curCounts = curRows[rowId]?.counts || {};
      for (const file of Object.keys(curCounts).sort()) {
        const cur = curCounts[file];
        if (!(cur > 0)) continue;
        const curDetails = curRows[rowId]?.details?.[file] || [];
        const addFailure = (message) => {
          failures.push(message);
          for (const detail of curDetails) failures.push(`[${rowId}] ${file}: ${detail}`);
        };
        if (!(file in ratCounts)) {
          addFailure(`[${rowId}] ${file}: count ${cur} in new file (no ratchet entry)`);
        } else if (cur > ratCounts[file]) {
          addFailure(`[${rowId}] ${file}: count ${cur} exceeds ratchet ${ratCounts[file]}`);
        }
      }
      let fromTotal = 0;
      let toTotal = 0;
      const changed = [];
      for (const file of Object.keys(ratCounts).sort()) {
        const cur = curCounts[file] || 0;
        const was = ratCounts[file];
        if (cur < was) {
          changed.push(`${file} ${was} -> ${cur}`);
          fromTotal += was;
          toTotal += cur;
        }
      }
      if (changed.length > 0) {
        const ratTotal = Object.values(ratCounts).reduce((a, b) => a + b, 0);
        const curTotal = Object.values(curCounts).reduce((a, b) => a + b, 0);
        suggestions.push(
          `[${rowId}] total ${curTotal} across ${Object.keys(curCounts).length} files is below ratchet ${ratTotal} across ${Object.keys(ratCounts).length} files; changed ${fromTotal} -> ${toTotal}: ${changed.join(', ')}; run: node scripts/engine/check-arch.mjs --tighten`,
        );
      }
    } else {
      failures.push(`[${rowId}] unknown row kind '${row.kind}'`);
    }
  }

  return { ok: failures.length === 0, failures, suggestions };
}

// Lower every count row to the current per-file counts. Call only after evaluateRatchets
// passed, so this can never add a file or raise a number.
export function tightenRatchets(ratchet, current) {
  const next = JSON.parse(JSON.stringify(ratchet));
  const curRows = current.rows || {};
  for (const [rowId, row] of Object.entries(next.rows || {})) {
    if (!row || row.kind !== 'count') continue;
    const curCounts = curRows[rowId]?.counts || {};
    const tightened = {};
    for (const file of Object.keys(row.counts || {}).sort()) {
      const cur = curCounts[file] || 0;
      const old = row.counts[file];
      if (cur > 0 && cur <= old) tightened[file] = cur;
    }
    row.counts = tightened;
  }
  return next;
}

// A reason lives beside the numbers. An old explanation cannot authorize a later increase.
export function needsReason(before, after) {
  const added = (next = [], prev = []) => next.some(item => !prev.includes(item));
  for (const row of Object.values(after.rows)) {
    if (row.kind === 'count' && Object.values(row.counts).some(n => !Number.isSafeInteger(n) || n < 0)) {
      throw new Error('check-arch FAIL limits must be nonnegative integers');
    }
  }
  if (added(after.threeDomAllowlist, before.threeDomAllowlist)
    || added(after.coreCycles.map(sortedCycleKey), before.coreCycles.map(sortedCycleKey))) return true;
  for (const [id, old] of Object.entries(before.rows)) {
    const row = after.rows[id];
    if (row?.kind !== old.kind || added(row.allow, old.allow) || added(old.entries, row.entries)) return true;
    for (const [file, value] of Object.entries(row.counts ?? {})) {
      if (value > (old.counts[file] ?? 0)) return true;
    }
  }
  return false;
}

// Use the exact same rule for a staged tree and a published commit. A later explanation
// (or a later deletion) must not hide the change that consumed the budget.
function checkChange(root, parent, tree, stats, failures) {
  const growth = netSourceGrowth(stats);
  const limitsChanged = stats.split('\n').some(line => line.endsWith('\t' + LIMITS));
  if (!limitsChanged && growth <= COMMIT_GROWTH_LIMIT) return;
  if (limitsChanged) {
    const read = revision => JSON.parse(git('-C', root, 'show', revision + ':' + LIMITS));
    const before = read(parent), after = read(tree);
    const raised = needsReason(before, after);
    const reason = typeof after.changeReason === 'string' && after.changeReason.trim();
    if (reason && reason !== before.changeReason?.trim()) return;
    if (raised) failures.push(`${tree.slice(0, 10)}: explain the raised limit in ratchets.json changeReason in this commit`);
  }
  if (growth > COMMIT_GROWTH_LIMIT) failures.push(`[growth] ${tree.slice(0, 10)} adds ${growth} net source lines (limit ${COMMIT_GROWTH_LIMIT})`);
}

export function changeFailures({ root, base, candidate, indexed = false }) {
  const failures = [];
  if (indexed) {
    // Check the incoming commits as CI does. Charge clean paths against Git's
    // merge, and only conflicted paths against our parent. Conflict markers
    // must never count as deleted source or be parsed as ratchets JSON.
    const mergeFile = path.resolve(root, git('-C', root, 'rev-parse', '--git-path', 'MERGE_HEAD'));
    const incoming = fs.existsSync(mergeFile) && fs.readFileSync(mergeFile, 'utf8').trim();
    let parent = base;
    let conflicts = [];
    if (incoming && /^[a-f0-9]{40,64}$/.test(incoming)) {
      failures.push(...changeFailures({ root, base, candidate: incoming }));
      const merged = spawnSync('git', ['-C', root, 'merge-tree', '--write-tree', '--name-only', '-z', '--no-messages', base, incoming],
        { encoding: 'utf8', windowsHide: true });
      const [tree, ...paths] = (merged.stdout || '').split('\0');
      // Fall back to the first parent on unsupported Git or incomplete output.
      if (/^[a-f0-9]{40,64}$/.test(tree) && paths.at(-1) === ''
          && (merged.status === 0 || (merged.status === 1 && paths.length > 1))) {
        parent = tree;
        conflicts = paths.filter(p => p === LIMITS || p.startsWith('src/'));
      }
    }
    const stats = (from, paths) => git('-C', root, 'diff-tree', '-r', '--no-renames', '--numstat', from, candidate, '--', ...paths);
    const clean = stats(parent, ['src', LIMITS, ...conflicts.map(p => ':(exclude,literal)' + p)]);
    const resolved = conflicts.length ? stats(base, conflicts.map(p => ':(literal)' + p)) : '';
    checkChange(root, conflicts.includes(LIMITS) ? base : parent, candidate, clean + '\n' + resolved, failures);
    return failures;
  }
  // GitHub supplies the start of the push or PR. A standalone export checks the tip
  // and the last edit to the limits, even if later commits touched other files.
  const range = base && !/^0+$/.test(base);
  if (range && !/^[a-f0-9]{40,64}$/.test(base)) throw new Error('Invalid export base');
  const revs = range ? ['--no-merges', base + '..' + candidate] : ['--no-walk', candidate,
    git('-C', root, 'log', '-1', '--format=%H', candidate, '--', LIMITS) || candidate];
  const changes = git('-C', root, '-c', 'core.quotePath=false', 'log', '--format=@%H %P',
    '--numstat', '--no-renames', ...revs, '--', 'src', LIMITS);
  for (const block of changes.split(/^@/m).filter(Boolean)) {
    const [head, ...stats] = block.split('\n');
    const [sha, parent] = head.split(' ');
    if (parent) checkChange(root, parent, sha, stats.join('\n'), failures);
  }
  return failures;
}

function loadRatchets() {
  const raw = candidate && !args.includes('--record')
    ? execFileSync('git', ['show', candidate + ':' + LIMITS], { cwd: root, encoding: 'utf8' })
    : fs.readFileSync(RATCHETS_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  const failures = absentEntrySyntaxFailures(parsed);
  if (failures.length > 0) {
    const error = new Error(
      `check-arch: invalid absent entries in scripts/engine/ratchets.json:\n${failures.join('\n')}`,
    );
    error.absentSyntaxFailures = failures;
    throw error;
  }
  return parsed;
}

function ratchetsFromCurrent(current, existing = {}) {
  const existingRows = existing.rows && Object.keys(existing.rows).length > 0
    ? existing.rows
    : { testsReadingSource: { kind: 'count', allow: TESTS_READING_SOURCE_ALLOW, counts: {} } };
  const rows = {};
  for (const rowId of Object.keys(existingRows).sort()) {
    const row = { ...existingRows[rowId] };
    if (row.kind === 'count') {
      rows[rowId] = { ...row, counts: { ...(current.rows?.[rowId]?.counts || {}) } };
    } else {
      rows[rowId] = row;
    }
  }
  return {
    threeDomAllowlist: Object.keys(current.threeDomHits).sort(),
    coreCycles: (current.coreCycles || []).map((c) => [...c].sort()),
    rows,
  };
}

function summarizeRatchets(ratchet) {
  const lines = [
    `three/DOM allowlist: ${(ratchet.threeDomAllowlist || []).length}`,
    `core cycles: ${(ratchet.coreCycles || []).length}`,
  ];
  for (const [rowId, row] of Object.entries(ratchet.rows || {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (row?.kind === 'count') {
      const counts = row.counts || {};
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      if (rowId === 'largeFiles') {
        lines.push(`row largeFiles: ${Object.keys(counts).length} files over ${LARGE_THRESHOLD} lines (${total} lines)`);
      } else {
        lines.push(`row ${rowId}: ${total} across ${Object.keys(counts).length} files`);
      }
    } else if (row?.kind === 'absent') {
      lines.push(`row ${rowId}: ${(row.entries || []).length} absent entries`);
    }
  }
  return lines;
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
  const tighten = process.argv.includes('--tighten');
  if ((record || tighten) && indexed) throw new Error('Cannot rewrite limits from the index');
  if (record && tighten) {
    console.error('check-arch: use either --record or --tighten, not both');
    process.exit(2);
  }
  // Keep keys this script does not own (e.g. simStepWire) instead of dropping them.
  let existing;
  try {
    existing = loadRatchets();
  } catch (error) {
    // An invalid absent entry is a load failure, not a missing file: never fall
    // through to recording over the ratchets that carry the bad entry.
    if (error?.absentSyntaxFailures) {
      for (const f of error.absentSyntaxFailures) console.error(`check-arch FAIL ${f}`);
      process.exit(1);
    }
    existing = null;
  }
  const options = { root, commit: candidate, ...staged };
  const changeErrors = candidate && !record ? changeFailures({ root, base, candidate, indexed }) : [];
  const current = collectCurrent(existing, options);
  if (record) {
    const ratchet = { ...(existing || {}), ...ratchetsFromCurrent(current, existing || {}) };
    delete ratchet.rawClockPerFile;
    delete ratchet.largeFiles;
    const syntaxFailures = absentEntrySyntaxFailures(ratchet);
    if (syntaxFailures.length > 0) {
      for (const f of syntaxFailures) console.error(`check-arch FAIL ${f}`);
      process.exit(1);
    }
    fs.writeFileSync(RATCHETS_PATH, `${JSON.stringify(ratchet, null, 2)}\n`);
    console.log('recorded scripts/engine/ratchets.json');
    for (const line of summarizeRatchets(ratchet)) console.log(line);
    process.exit(0);
  }
  if (!existing) {
    console.error('check-arch: scripts/engine/ratchets.json missing; run: node scripts/engine/check-arch.mjs --record');
    process.exit(1);
  }
  const ratchet = existing;
  for (const key of ['threeDomAllowlist', 'coreCycles', 'rows']) {
    if (!(key in ratchet)) {
      console.error(`check-arch: ratchets.json is missing '${key}'`);
      process.exit(1);
    }
  }
  const { ok, failures, suggestions } = evaluateRatchets(current, ratchet);
  if (tighten) {
    if (!ok) {
      for (const f of failures) console.error(`check-arch FAIL ${f}`);
      console.error(`check-arch: ${failures.length} violation(s); fix growth before tightening`);
      process.exit(1);
    }
    const tightened = tightenRatchets(ratchet, current);
    fs.writeFileSync(RATCHETS_PATH, `${JSON.stringify(tightened, null, 2)}\n`);
    console.log('tightened scripts/engine/ratchets.json');
    for (const line of summarizeRatchets(tightened)) console.log(line);
    process.exit(0);
  }
  failures.push(...changeErrors);
  for (const f of failures) console.error(`check-arch FAIL ${f}`);
  if (indexed && !failures.length) process.exit(0);
  const verbose = args.includes('--verbose');
  if (!options.changed && verbose) for (const s of suggestions) console.log(`check-arch note: ${s}`);
  if (!ok || failures.length) {
    console.error(`check-arch: ${failures.length} violation(s). Delete what you replace, make room in the file, or connect the message. `
      + 'If the growth is deliberate, raise the number in scripts/engine/ratchets.json (growth needs none), '
      + 'write a new changeReason there, and commit that file with your change.');
    process.exit(1);
  }
  console.log('check-arch ok' + (!verbose && suggestions.length ? ` (${suggestions.length} notes, --verbose for details)` : ''));
  if (verbose) for (const line of summarizeRatchets(ratchet)) console.log(`check-arch: ${line}`);
  process.exit(0);
}
