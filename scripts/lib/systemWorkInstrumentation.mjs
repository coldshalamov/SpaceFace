// Node-only, opt-in collection-loop probes. Source files are never rewritten.
// Rules are deliberately structural and exported with every report for audit.
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve, relative } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { parse } from '@babel/parser';
import { createSystemWorkCounters, installSystemWorkCounters } from '../../src/core/systemWorkCounters.js';
import { createHotpathCounterAdapter, createSystemHotpathProfile } from './systemHotpathProfile.mjs';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const COLLECTION_METHODS = new Set(['forEach', 'map', 'filter', 'find', 'findIndex', 'some', 'every', 'reduce', 'reduceRight', 'flatMap']);
const EXCLUDED = /^(?:src\/(?:render|ui|audio|presentation|data|localization)\/)|(?:\/sg02DynamicBodyOwner\.js$)|(?:\/systemWorkCounters\.js$)|(?:\/simStepProfiler\.js$)|(?:\/authoritativeSimStep\.js$)/;
const STRING_NAMES = /^(?:str|s|text|name|key|id|value|source|input|path|hex|hash|chars|bytes|buffer|digits|indices|matrix|vertices|positions|normals|uvs)$/i;

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'comments' || key === 'tokens') continue;
    if (Array.isArray(value)) { for (const item of value) if (item?.type) walk(item, visit); }
    else if (value?.type) walk(value, visit);
  }
}

function shortExpression(source, node) {
  return source.slice(node.start, node.end).replace(/\s+/g, ' ').slice(0, 180);
}

function rootName(node) {
  while (node?.type === 'MemberExpression' || node?.type === 'OptionalMemberExpression') node = node.object;
  return node?.type === 'Identifier' ? node.name : null;
}

function isStringWalk(source, node) {
  const text = source.slice(node.start, node.end);
  return /\.(?:charCodeAt|codePointAt|charAt)\s*\(/.test(text);
}

function recordIndexedLoop(source, node) {
  if (isStringWalk(source, node)) return false;
  const declaration = node.init?.type === 'VariableDeclaration' ? node.init.declarations[0] : null;
  const index = declaration?.id?.name;
  if (!index) return false;
  let record = false;
  walk(node.body, item => {
    if (item.type !== 'MemberExpression' || !item.computed || item.property?.name !== index) return;
    if (STRING_NAMES.test(rootName(item.object) || '')) return;
    // Indexing a collection is a record visit. Fixed arithmetic loops without a
    // collection read, and byte/string/matrix walks, have no selected probe.
    record = true;
  });
  return record;
}

export function instrumentCollectionLoops(source, path) {
  if (EXCLUDED.test(path)) return { source, sites: [] };
  const ast = parse(source, { sourceType: 'module', allowReturnOutsideFunction: false });
  const edits = [];
  const sites = [];
  const selected = new Set();
  function instrument(body, node, rule, expression) {
    if (!body || selected.has(body.start)) return;
    selected.add(body.start);
    const id = `${path}:${node.loc.start.line}:${node.loc.start.column + 1}`;
    const probe = `globalThis.__sfSystemWorkCounter.visit(${JSON.stringify(id)});`;
    sites.push({ id, rule, expression });
    if (body.type === 'BlockStatement') edits.push([body.start + 1, probe]);
    else if (node.type === 'ArrowFunctionExpression') {
      edits.push([body.start, `(${probe.slice(0, -1)},`], [body.end, ')']);
    } else edits.push([body.start, `{${probe}`], [body.end, '}']);
  }
  walk(ast, node => {
    if (node.type === 'ForOfStatement' || node.type === 'ForInStatement') {
      if (node.right.type === 'StringLiteral' || STRING_NAMES.test(rootName(node.right) || '') || isStringWalk(source, node)) return;
      instrument(node.body, node, node.type === 'ForOfStatement' ? 'for-of-record' : 'for-in-record', shortExpression(source, node.right));
    } else if (node.type === 'ForStatement' && recordIndexedLoop(source, node)) {
      instrument(node.body, node, 'indexed-record', shortExpression(source, node.test || node));
    } else if (node.type === 'WhileStatement' && /\.(?:shift|pop)\s*\(/.test(source.slice(node.start, node.end))) {
      instrument(node.body, node, 'queue-record', shortExpression(source, node.test));
    } else if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression'
        && COLLECTION_METHODS.has(node.callee.property?.name)) {
      const callback = node.arguments[0];
      if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(callback?.type)) return;
      if (STRING_NAMES.test(rootName(node.callee.object) || '')) return;
      instrument(callback.body, callback, `collection-${node.callee.property.name}`, shortExpression(source, node.callee.object));
    }
  });
  edits.sort((a, b) => b[0] - a[0]);
  let transformed = source;
  for (const [at, value] of edits) transformed = transformed.slice(0, at) + value + transformed.slice(at);
  return { source: transformed, sites };
}

export function installSystemWorkInstrumentation({ outputPath = null,
  profileMode = process.env.SPACEFACE_SIM_HOTPATH || null,
  sourceRef = process.env.SPACEFACE_SIM_WORK_SOURCE_REF || null,
  adapterRef = process.env.SPACEFACE_SIM_WORK_ADAPTER_REF || null,
  recordVisits = !profileMode,
} = {}) {
  if (globalThis.__sfSystemWorkCounter) return globalThis.__sfSystemWorkCounter;
  const observer = profileMode ? createSystemHotpathProfile({ mode: profileMode,
    capacity: Number(process.env.SPACEFACE_SIM_PROFILE_CAPACITY || 8192) }) : null;
  if (observer && recordVisits) throw new Error('Collection probes cannot be combined with timing/allocation samples');
  const counter = observer ? createHotpathCounterAdapter(observer) : createSystemWorkCounters();
  const inventory = [];
  const sourceHashes = Object.create(null);
  const measurementSourceHashes = Object.fromEntries([
    'scripts/lib/systemHotpathProfile.mjs', 'scripts/lib/systemWorkInstrumentation.mjs',
    'scripts/profile-sim-hotpath.mjs', 'scripts/bench-sim-fight.mjs', 'scripts/sf-sim.mjs', 'scripts/sf-sim-cli.mjs',
  ].map(path => [path, createHash('sha256').update(readFileSync(resolve(ROOT, path))).digest('hex')]));
  const referenceBlobs = new Map();
  const referenceCommit = sourceRef ? execFileSync('git', ['rev-parse', `${sourceRef}^{commit}`],
    { cwd: ROOT, encoding: 'utf8' }).trim() : null;
  const adapterCommit = adapterRef ? execFileSync('git', ['rev-parse', `${adapterRef}^{commit}`],
    { cwd: ROOT, encoding: 'utf8' }).trim() : null;
  const adapterPaths = ['src/core/authoritativeSimStep.js', 'src/core/sim.js'];
  if (referenceCommit) {
    const listing = execFileSync('git', ['ls-tree', '-r', referenceCommit, '--', 'src'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    for (const line of listing.split('\n')) {
      const match = line.match(/^\d+ blob ([0-9a-f]+)\t(.+)$/);
      if (match) referenceBlobs.set(match[2], match[1]);
    }
    if (adapterCommit) for (const path of adapterPaths) referenceBlobs.set(path,
      execFileSync('git', ['rev-parse', `${adapterCommit}:${path}`], { cwd: ROOT, encoding: 'utf8' }).trim());
  }
  globalThis.__sfSystemWorkCounter = counter;
  installSystemWorkCounters(counter);
  const hooks = registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (!url.startsWith('file:') || loaded.format !== 'module') return loaded;
      const path = relative(ROOT, fileURLToPath(url)).replace(/\\/g, '/');
      if (!path.startsWith('src/') || !path.endsWith('.js')) return loaded;
      let source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source).toString('utf8');
      if (referenceCommit) {
        const expected = referenceBlobs.get(path);
        if (!expected && path !== 'src/core/systemWorkCounters.js') throw new Error(`Source absent from reference: ${path}`);
        const actual = createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
        if (expected && actual !== expected) source = execFileSync('git', ['cat-file', 'blob', expected],
          { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      }
      sourceHashes[path] = createHash('sha256').update(source).digest('hex');
      if (!recordVisits || EXCLUDED.test(path)) return { ...loaded, source };
      const changed = instrumentCollectionLoops(source, path);
      inventory.push(...changed.sites);
      return { ...loaded, source: changed.source };
    },
  });
  counter.coverage = () => ({
    rules: ['for-of-record', 'for-in-record', 'indexed-record', 'collection callback'],
    exclusions: ['presentation/UI/audio/data modules', 'private native body owner', 'string/byte/matrix loops', 'native solver internals'],
    attribution: 'collection visits synchronously performed by the current registered system invocation, including helpers',
    sites: inventory.slice().sort((a, b) => a.id.localeCompare(b.id)),
    collectionProbesEnabled: recordVisits,
    sourceHashes,
    measurementSourceHashes,
    referenceCommit,
    adapterCommit,
    adapterPaths: adapterCommit ? adapterPaths : [],
    measurementAdapterSha256: createHash('sha256').update(readFileSync(resolve(ROOT, 'src/core/systemWorkCounters.js'))).digest('hex'),
  });
  counter.flushMeasurements = () => observer?.flush();
  counter.dispose = () => { observer?.dispose(); hooks.deregister(); installSystemWorkCounters(null); delete globalThis.__sfSystemWorkCounter; };
  counter.writeOutput = () => {
    if (!outputPath) return;
    const target = resolve(outputPath);
    mkdirSync(resolve(target, '..'), { recursive: true });
    const serialized = JSON.stringify({ ...counter.snapshot(), coverage: counter.coverage() }) + '\n';
    writeFileSync(target, target.endsWith('.gz') ? gzipSync(serialized) : serialized);
  };
  if (outputPath) process.on('beforeExit', counter.writeOutput);
  return counter;
}
