// Repo-relative paths throughout, including on Windows. Never evaluate the candidate's code.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseJS } from '@babel/parser';
import traversal from '@babel/traverse';
import { init, parse } from 'es-module-lexer';
import { parseGitCatFileBatch } from './gitCatFileBatch.mjs';
import { cssGenerator } from '../generated.mjs';

await init;
const traverse = traversal.default ?? traversal;
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const BASELINE = 'test/src-reachability.baseline.json';
const dirs = ['src', 'scripts', 'tools', 'test', 'vendor'];
const code = /\.[cm]?js$/;
const testModule = /\.(?:test|spec)\.[cm]?js$/;
const isTest = file => /^(?:tests?|src\/testing)\//.test(file) || testModule.test(file);
const isTool = file => /^(?:scripts|tools|src\/tools?)\//.test(file);
const isPage = file => /^src\/(?:(?:ui|render|page|dom)\/|main\.js$)/.test(file);
const isSource = file => file.startsWith('src/') && code.test(file);
const input = file => code.test(file) || file.endsWith('.html') || file === BASELINE;

function* diskFiles(dir, prefix = '') {
  // Local scripts contain ignored scratch fragments. The release export has no .git or scratch files.
  if (!prefix && existsSync(join(dir, '.git'))) {
    const paths = git(dir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
      ...dirs, ':(glob)*.html', ':(glob)*.js', ':(glob)*.mjs', ':(glob)*.cjs']);
    for (const file of paths.toString().split('\0').filter(input)) {
      try { yield [file, readFileSync(join(dir, file), 'utf8')]; }
      catch (err) { if (err.code !== 'ENOENT') throw err; }
    }
    return;
  }
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    const file = prefix + entry.name;
    if (entry.isDirectory() && (prefix ? entry.name !== 'node_modules' : dirs.includes(file))) {
      yield* diskFiles(dir, file + '/');
    } else if (entry.isFile() && input(file)) {
      yield [file, readFileSync(join(dir, file), 'utf8')];
    }
  }
}

function git(dir, args, input) {
  return execFileSync('git', args, { cwd: dir, input, windowsHide: true, maxBuffer: 128 << 20 });
}

// Resolve HEAD once. Batch by object id, avoiding a separate Git tree lookup per module.
function* revisionFiles(dir, sha) {
  const tree = (...args) => git(dir, ['ls-tree', '--full-tree', '-z', ...args]).toString().split('\0');
  const entries = [...tree(sha), ...tree('-r', sha, '--', ...dirs)].filter(Boolean)
    .map(row => row.split('\t')).filter(([meta, file]) => meta.includes(' blob ') && input(file));
  for (let i = 0; i < entries.length; i += 2048) {
    const batch = entries.slice(i, i + 2048);
    const names = batch.map(([, file]) => file);
    const ids = batch.map(([meta]) => meta.split(' ')[2]);
    const data = git(dir, ['cat-file', '--batch'], ids.join('\n') + '\n');
    const blobs = parseGitCatFileBatch(data, names, { maxBlobBytes: 128 << 20 });
    for (const [j, name] of names.entries()) yield [name, blobs[j].toString()];
  }
}

function local(file, spec) {
  const path = spec.split(/[?#]/, 1)[0];
  if (path.startsWith('//')) return null;
  if (path.startsWith('/')) return posix.normalize(path).slice(1);
  if (path.startsWith('.')) return posix.join(posix.dirname(file), path);
  return null;
}

function htmlModules(html) {
  const sources = [], inline = [];
  for (const [, attrs, body] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\btype\s*=\s*["']module["']/i.test(attrs)) continue;
    const src = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (src) sources.push(/^[./]|:/.test(src) ? src : './' + src);
    else inline.push(body);
  }
  return { sources, body: inline.join('\n') };
}

// These are JS data declarations, not ESM imports. Read only the relevant AST nodes.
function collectEntries(file, body, roots) {
  if (!['scripts/build-bundle.mjs', 'src/core/runtimeWorkerUrls.js', 'src/audio/replayAudioTape.js'].includes(file)) return;
  const ast = parseJS(body, { sourceType: 'module' });
  traverse.cheap(ast, node => {
    if (node.type === 'VariableDeclarator' && node.id.name === 'entryPoints') {
      for (const prop of node.init.properties) {
        const call = prop.value;
        if (call?.callee?.name === 'join' && call.arguments[0].name === 'SRC') {
          roots.bundle.push(posix.join('src', ...call.arguments.slice(1).map(arg => arg.value)));
        }
      }
    }
    if (node.type === 'VariableDeclarator' && node.id.name === 'RUNTIME_WORKERS') {
      traverse.cheap(node.init, item => {
        if (item.type !== 'ObjectExpression') return;
        const field = name => item.properties.find(p => p.key.name === name)?.value.value;
        const id = field('id'), source = field('source');
        if (!id || !source) throw new Error('Expected literal runtime worker id and source');
        roots.worker.push(source);
        roots['worker:' + id] = [source];
      });
    }
    if (node.type === 'CallExpression' && node.callee.property?.name === 'addModule') {
      const url = node.arguments[0];
      if (url.type !== 'NewExpression' || url.callee.name !== 'URL' || !url.arguments[0].value) {
        throw new Error(file + ': expected literal worklet URL');
      }
      roots.worklet.push(local(file, url.arguments[0].value));
    }
  });
}

// Mirror the retail build's dropLabels and __SPACEFACE_DEV__ define for diagnostic imports.
// The raw worker and file closures still include these edges.
function debugRanges(body) {
  const ranges = [];
  traverse.cheap(parseJS(body, { sourceType: 'module' }), node => {
    if (node.type === 'LabeledStatement' && node.label.name === 'SF_DEBUG_ONLY') ranges.push(node.body);
    if (node.type !== 'IfStatement') return;
    const { left, operator, right } = node.test;
    if (operator === '||' && right.name === '__SPACEFACE_DEV__' && left.operator === '==='
      && left.left.operator === 'typeof' && left.left.argument.name === '__SPACEFACE_DEV__'
      && left.right.value === 'undefined') ranges.push(node.consequent);
  });
  return ranges;
}

const domNames = /\b(?:document|window|HTMLElement|HTMLCanvasElement|Element|DOMParser|NodeList|MutationObserver|ResizeObserver)\b/;
function usesDOM(body) {
  // Most matches are prose about time windows. Only build scopes for actual identifiers.
  const ast = parseJS(body, { sourceType: 'module' });
  let dom = false;
  let candidate = false;
  traverse.cheap(ast, node => {
    if (node.type === 'Identifier' && domNames.test(node.name)) candidate = true;
    if ((node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression')
      && ['globalThis', 'self'].includes(node.object.name)
      && domNames.test(node.computed ? node.property.value : node.property.name)) dom = true;
  });
  if (dom || !candidate) return dom;
  traverse(ast, {
    Program(path) {
      dom = Object.keys(path.scope.globals).some(name => domNames.test(name));
      path.stop();
    },
  });
  return dom;
}

function walk(entries, edges, debug = null) {
  const seen = new Set(entries);
  for (const file of seen) {
    for (const target of edges.get(file) ?? []) {
      if (!debug?.get(file)?.has(target)) seen.add(target);
    }
  }
  return seen;
}

function indexModules(files, baseline) {
  const roots = { index: [], bundle: [], worker: [], worklet: [], style: [], authoring: [], tool: [], test: [] };
  const edges = new Map(), bare = new Map(), debug = new Map(), domCandidates = new Map();
  const computed = new Map(), sources = [], errors = [];
  for (let [file, body] of files) {
    if (file === BASELINE) { baseline ??= JSON.parse(body); continue; }
    if (isSource(file)) sources.push(file);
    if (isTest(file) && (!isSource(file) || testModule.test(file))) roots.test.push(file);
    else if (isTool(file) && !isSource(file)) roots.tool.push(file);
    else if (file.endsWith('.html') && file !== 'index.html') roots.authoring.push(file);

    const deps = new Set();
    edges.set(file, deps);
    if (file.endsWith('.html')) {
      const html = htmlModules(body);
      for (const spec of html.sources) {
        const target = local(file, spec);
        if (target) deps.add(target);
      }
      body = html.body;
    }
    collectEntries(file, body, roots);
    if (isSource(file) && domNames.test(body)) domCandidates.set(file, body);
    let ranges;
    for (const entry of parse(body, file)[0]) {
      if (entry.type === 'import-meta' || entry.typeOnly) continue;
      if (entry.glob || entry.specifier == null) {
        const key = file + ' :: ' + body.slice(entry.start, entry.end).replace(/\r\n/g, '\n');
        computed.set(key, file);
        continue;
      }
      const target = local(file, entry.specifier);
      if (!target) {
        if (!bare.has(file)) bare.set(file, []);
        bare.get(file).push(entry.specifier);
        continue;
      }
      if (isSource(file) && entry.type === 'dynamic' && (isTest(target) || isTool(target))) {
        ranges ??= debugRanges(body);
        if (ranges.some(r => r.start <= entry.importStart && entry.importEnd <= r.end)) {
          if (!debug.has(file)) debug.set(file, new Set());
          if (!deps.has(target)) debug.get(file).add(target);
          roots.tool.push(target);
          deps.add(target);
          continue;
        }
      }
      debug.get(file)?.delete(target);
      deps.add(target);
    }
  }
  const declared = baseline?.computedImports ?? {};
  const unknown = [];
  for (const [key, file] of computed) {
    const targets = declared[key];
    if (!Array.isArray(targets)) { unknown.push(key); continue; }
    for (const target of targets) {
      if (!edges.has(target)) errors.push('Missing computed target: ' + target);
      debug.get(file)?.delete(target);
      edges.get(file).add(target);
    }
  }

  return { roots, edges, bare, debug, domCandidates, computed, sources, errors, baseline, unknown };
}

export function buildSourceGraph(files, declarations) {
  const { roots, edges, bare, debug, domCandidates, computed, sources, errors, baseline, unknown } =
    indexModules(files, declarations);
  roots.index = [...(edges.get('index.html') ?? [])];
  if (!roots.index.includes('src/ui/bootEntry.js')) errors.push('Missing index.html module script: src/ui/bootEntry.js');
  roots.style = [...(edges.get(cssGenerator) ?? [])].filter(isSource);
  for (const kind of ['bundle', 'worker:simLane', 'style', 'worklet']) {
    if (!roots[kind]?.length) errors.push('Missing entry points: ' + kind);
  }
  roots.player = [...new Set([...roots.index, ...roots.bundle])];
  for (const file of [...roots.player, ...roots.worker, ...roots.worklet, ...roots.style]) {
    if (!edges.has(file)) errors.push('Missing entry: ' + file);
  }
  const closures = {};
  for (const [key, entries] of Object.entries(roots)) {
    closures[key] = walk(entries, edges, ['test', 'tool', 'authoring'].includes(key) ? null : debug);
  }
  const sim = walk(roots['worker:simLane'] ?? [], edges);
  const pageEdges = new Set(), domEdges = new Set(), bareImports = [];
  const dom = new Set();
  for (const file of sim) {
    if (domCandidates.has(file) && usesDOM(domCandidates.get(file))) dom.add(file);
    for (const spec of bare.get(file) ?? []) bareImports.push(file + ' -> ' + spec);
  }
  for (const file of sim) {
    for (const target of edges.get(file) ?? []) {
      if (isPage(target)) pageEdges.add(file + ' -> ' + target);
      if (dom.has(target)) domEdges.add(file + ' -> ' + target);
    }
  }
  const shipping = new Set([...closures.player, ...closures.worker, ...closures.worklet]);
  const leaks = [...shipping].filter(file => isTool(file) || isTest(file));
  const offline = new Map(), orphans = [];
  for (const file of sources.sort()) {
    if (shipping.has(file) || closures.style.has(file)) continue;
    const kind = ['authoring', 'tool', 'test'].find(name => closures[name].has(file));
    if (kind) offline.set(file, kind);
    else orphans.push(file);
  }
  return { roots, closures, edges, sources, baseline, computed, unknown, errors, offline, orphans,
    pageEdges: [...pageEdges].sort(), domEdges: [...domEdges].sort(), bareImports, leaks };
}

function revision(dir, commit) {
  if (/^[0-9a-f]{40}$/.test(commit)) return commit;
  return git(dir, ['rev-parse', '--verify', '--end-of-options', commit + '^{commit}']).toString().trim();
}

export function sourceGraph({ dir = ROOT, commit, baseline } = {}) {
  if (!commit) return buildSourceGraph(diskFiles(dir), baseline);
  return buildSourceGraph(revisionFiles(dir, revision(dir, commit)), baseline);
}

// The owner index and lockset ask for several roots at one commit. Retain only that revision's
// edges, never its source text or a mutable working-tree scan.
let cached;
/** Return the raw ESM closure of a repo-relative entry, including itself, at one immutable revision. */
export function closureOf(root, commit, { dir = ROOT } = {}) {
  const sha = commit && revision(dir, commit);
  if (!sha || cached?.sha !== sha) {
    const { edges, unknown, computed, errors } = indexModules(sha ? revisionFiles(dir, sha) : diskFiles(dir));
    if (errors.length) throw new Error(errors.join('\n'));
    cached = { sha, edges, unknown, computed };
  }
  const file = posix.normalize(root.replaceAll('\\', '/'));
  if (!cached.edges.has(file)) throw new Error('Unknown source root: ' + file);
  const closure = walk([file], cached.edges);
  for (const key of cached.unknown) {
    if (closure.has(cached.computed.get(key))) throw new Error('Undeclared import: ' + key);
  }
  for (const path of closure) {
    if (code.test(path) && !cached.edges.has(path)) throw new Error('Missing module: ' + path);
  }
  return closure;
}
