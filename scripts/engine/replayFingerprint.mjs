#!/usr/bin/env node
// Replay closure fingerprint (GATE-9) — the reuse key for the gate lockset stage.
//
// The lockset stage may skip the replay runs only when a recorded pass covers the
// exact inputs that would run now. "Exact" means the complete closure:
//   * runtime: node version, platform, arch (float/bit behaviour rides on these)
//   * configuration: package.json, package-lock.json, the replay manifest and
//     each selected replay's own spec (ticks, drivers, scripts, floors, custody)
//   * code: every module reachable from the behaviour-lock command and the sim
//     CLI entry — static imports, literal dynamic imports, literal requires,
//     and worker entry sources declared in module tables (`source: '...'`),
//     walked transitively. The behaviour-lock child is the same file re-spawned,
//     so it is covered by construction.
//   * fixtures and tapes: manifest input tapes, golden envelopes, and each
//     replay's recorded expected file.
// Builtins are part of the runtime. Unresolved package graphs cannot be reused.
//
// Fail-safe is the contract: anything that cannot be resolved to bytes — a
// missing file, a non-literal dynamic import, an unfindable package — makes
// the fingerprint incomplete, and an incomplete fingerprint never matches a
// record. A miss runs the deterministic check once; there is no partial reuse.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import nodeModule, { createRequire, isBuiltin } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve, sep } from 'node:path';

export const REPLAY_FINGERPRINT_SCHEMA = 'spaceface.replayFingerprint.v2';
export const REPLAY_FINGERPRINT_RECORD_SCHEMA = 'spaceface.replayFingerprintRecord.v2';
export const DEFAULT_MANIFEST_PATH = 'design/program/engine/replays/manifest.json';
export const DEFAULT_ENTRIES = Object.freeze([
  'scripts/engine/behaviour-lock.mjs',
  'scripts/sf-sim.mjs',
  // The headless service can be reached directly, without traversing the
  // browser launcher's Worker constructor. Include its entry table either way.
  'src/core/runtimeWorkerUrls.js',
]);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const relPosix = (root, file) => {
  const absRoot = resolve(root);
  const absFile = resolve(file);
  return absFile === absRoot || absFile.startsWith(absRoot + sep)
    ? absFile.slice(absRoot.length + 1).split(sep).join('/')
    : file.split(sep).join('/');
};

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// Read syntax, not the spelling of source text. Comments, minified imports,
// side effects, re-exports, escapes and template literals all occur in this graph.
// Resolve the parser lazily so a stripped export can still run the actual
// replays when the optional fingerprint cannot be produced.
const require = createRequire(import.meta.url);
function literal(node) {
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0].value.cooked;
  return null;
}

function moduleUrl(node) {
  const base = node?.arguments?.[1];
  return node?.type === 'NewExpression' && node.callee.name === 'URL'
    && base?.object?.type === 'MetaProperty' && base.object.meta.name === 'import' && base.property.name === 'url';
}

// modelTruth keeps Node-only fs out of browser bundling via an immutable
// 'node:' + 'fs/promises' binding. Resolve only statically proven builtins.
// Avoid constructing a scope graph for the usual literal-only module.
function localReferences(tree) {
  const { default: traverse } = require('@babel/traverse');
  const builtins = new Set();
  traverse(tree, {
    CallExpression(path) {
      // e.g. waveMaterialization's local seat predicate named "require".
      if (path.node.callee.name !== 'require') return;
      const binding = path.scope.getBinding('require');
      if (!binding?.constant || binding.kind !== 'const') return;
      const init = binding.path.node.init;
      if (init?.type === 'ArrowFunctionExpression' || (init?.type === 'ConditionalExpression'
          && init.consequent.type === 'ArrowFunctionExpression' && init.alternate.type === 'NullLiteral')) {
        builtins.add(path.node);
      }
    },
    ImportExpression(path) {
      const source = path.node.source;
      if (source.type !== 'Identifier') return;
      const binding = path.scope.getBinding(source.name);
      if (binding?.kind !== 'const' || !binding.constant) return;
      const init = binding.path.node.init;
      if (init?.operator !== '+' || literal(init.left) !== 'node:') return;
      const name = literal(init.right);
      if (name && isBuiltin('node:' + name)) builtins.add(source);
    },
  });
  return builtins;
}

export function parseModuleSpecifiers(source, file = '') {
  const { parse } = require('@babel/parser');
  const workerTable = file === 'src/core/runtimeWorkerUrls.js';
  const physicsTable = file === 'src/core/physicsModules.js';
  const tree = parse(source, { sourceType: 'unambiguous', createImportExpressions: true,
    attachComment: false, allowReturnOutsideFunction: true });
  const refs = [];
  let local;
  const add = (node, kind) => {
    const specifier = literal(node);
    refs.push(specifier ? { kind, specifier } : { kind, specifier: null, dynamic: true });
  };
  const pending = [tree.program];
  while (pending.length) {
    const node = pending.pop();
    // Flight and save workers participate in the replay. Browser-only decode
    // and PCM workers never run in the headless host. Their declarations are
    // still hashed in the table, without pulling in graphics/audio toolchains.
    if (workerTable && node.type === 'ObjectExpression') {
      const id = node.properties.find(prop => (prop.key?.name ?? prop.key?.value) === 'id');
      if (['prepass', 'audioPcm'].includes(literal(id?.value))) continue;
    }
    // Some simulation modules import UI helpers. A UI URL's href is a string,
    // not a file read. Preserve traversal for imports in its argument, but
    // don't open web art directories, style links or image bytes as modules.
    if (file.startsWith('src/ui/') && node.type === 'MemberExpression'
        && node.property.name === 'href' && moduleUrl(node.object)) {
      pending.push(...node.object.arguments);
      continue;
    }
    // The headless host has no renderer. Only omit the conditional GPU compiler
    // import guarded by the presence of that renderer's compileAsync method.
    // An unconditional dependency or a changed guard is walked normally.
    if (file === 'src/render/residencyManager.js' && node.type === 'ConditionalExpression') {
      const guard = node.test.operator === '&&' ? node.test.right : null;
      const target = node.consequent.argument;
      if (guard?.operator === '===' && literal(guard.right) === 'function'
          && guard.left.operator === 'typeof' && guard.left.argument.object?.name === 'renderer'
          && guard.left.argument.property?.name === 'compileAsync'
          && node.consequent.type === 'AwaitExpression' && target.type === 'ImportExpression'
          && literal(target.source) === './pipelineReadiness.js') {
        pending.push(node.test, node.alternate);
        continue;
      }
    }
    if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration'
        || (node.type === 'ExportNamedDeclaration' && node.source)) add(node.source, 'import');
    else if (node.type === 'ImportExpression') {
      if (node.source.type !== 'Identifier' || !(local ??= localReferences(tree)).has(node.source)) {
        add(node.source, 'dynamic-import');
      }
    }
    else if (node.type === 'CallExpression' && node.callee.name === 'require') {
      if (!(local ??= localReferences(tree)).has(node)) add(node.arguments[0], 'require');
    }
    else if (node.type === 'ObjectProperty' && (node.key.name ?? node.key.value) === 'source'
        && (workerTable || physicsTable || /\.[cm]?js$/.test(literal(node.value)))) {
      add(node.value, physicsTable ? 'physics-asset' : 'worker-entry');
    }
    else if (node.type === 'NewExpression') {
      const [first] = node.arguments;
      // Node reads the pinned PHYSICS_ASSETS rows via '../../' + asset.source.
      // Hash every actual WASM file, not just the hashes claimed in the table.
      const tableLookup = physicsTable && first?.operator === '+' && literal(first.left) === '../../'
        && first.right?.object?.name === 'asset' && first.right.property?.name === 'source' && !first.right.computed;
      if (moduleUrl(node) && !tableLookup) add(first, 'url');
      if (['Worker', 'SharedWorker'].includes(node.callee.name) && !moduleUrl(first)) {
        add(first, 'worker-entry');
      }
    }
    for (const key in node) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) pending.push(child);
      } else if (value?.type) pending.push(value);
    }
  }
  if (physicsTable && !refs.some(ref => ref.kind === 'physics-asset')) add(null, 'physics-asset');
  if (workerTable && !refs.some(ref => ref.kind === 'worker-entry')) add(null, 'worker-entry');
  return refs;
}

function tryFile(file) {
  try { return statSync(file).isFile() ? resolve(file) : null; }
  catch { return null; }
}

// Do not guess package exports, extension fallbacks or Node's conditional
// imports. The lockfile does not prove the bytes in an installed package.
// An unsupported edge incurs a real replay, never a cache hit.
function resolveReference(root, file, specifier, kind, packages, addFile) {
  if (kind === 'worker-entry' || kind === 'physics-asset') return tryFile(resolve(root, specifier.replace(/^\//, '')));
  try {
    if (kind !== 'url' && !/^\.\.?\//.test(specifier)) {
      // Ask Node for the ESM entry, including conditional exports and addons.
      // import.meta.resolve is rooted at this tool, so first prove that the
      // importer sees the same package. Nested installs fail closed.
      const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
      const meta = nodeModule.findPackageJSON(name, pathToFileURL(file));
      if (!meta || meta !== nodeModule.findPackageJSON(name, import.meta.url)) return null;
      const dir = dirname(meta);
      const target = kind === 'require' ? createRequire(file).resolve(specifier)
        : fileURLToPath(import.meta.resolve(specifier));
      if (!target.startsWith(dir + sep)) return null;
      packages.set(dir, 'node_modules/' + name);
      addFile(meta, 'package');
      return tryFile(target);
    }
    if (kind === 'require') return tryFile(createRequire(file).resolve(specifier));
    return tryFile(fileURLToPath(new URL(specifier, pathToFileURL(file))));
  } catch { return null; }
}

// Walk the code closure from the entry files. Returns input rows for every
// file reached and every unresolved reference that must invalidate reuse.
function walkCodeClosure({ root, entries }) {
  const inputs = new Map();
  const unresolved = [];
  const queue = [];
  const seen = new Set();
  const packages = new Map();
  const inputPath = file => {
    for (const [dir, name] of packages) {
      if (file.startsWith(dir + sep)) return name + '/' + relPosix(dir, file);
    }
    return file.startsWith(root + sep) ? relPosix(root, file) : null;
  };
  const addFile = (file, kind) => {
    const abs = resolve(file);
    if (seen.has(abs)) return;
    seen.add(abs);
    queue.push({ file: abs, kind });
  };
  for (const entry of entries) {
    const file = tryFile(resolve(root, entry));
    if (file) addFile(file, 'code');
    else unresolved.push({ from: String(entry), specifier: String(entry), reason: 'entry not found' });
  }
  for (const { file, kind } of queue) {
    const rel = inputPath(file);
    if (!rel) {
      unresolved.push({ from: file, specifier: file, reason: 'outside the replay tree' });
      continue;
    }
    let bytes;
    try { bytes = readFileSync(file); } catch (error) {
      unresolved.push({ from: rel, specifier: rel, reason: `unreadable: ${error.message}` });
      continue;
    }
    inputs.set(`file:${rel}`, { path: rel, sha256: sha256(bytes), kind });
    if (rel.endsWith('.json') || rel.endsWith('.wasm')) continue;
    let refs;
    try { refs = parseModuleSpecifiers(bytes.toString('utf8'), rel); }
    catch (error) {
      unresolved.push({ from: rel, specifier: rel, reason: 'cannot parse dependency graph: ' + error.message });
      break;
    }
    for (const { specifier, kind: refKind, dynamic } of refs) {
      if (dynamic || !specifier) {
        unresolved.push({ from: rel, specifier: '<dynamic>', reason: 'non-literal import cannot be fingerprinted' });
        continue;
      }
      if (['import', 'dynamic-import', 'require'].includes(refKind) && isBuiltin(specifier)) continue;
      const target = resolveReference(root, file, specifier, refKind, packages, addFile);
      if (!target || !inputPath(target)) {
        unresolved.push({ from: rel, specifier, reason: 'cannot resolve to a file' });
      } else {
        addFile(target, ['worker-entry', 'physics-asset'].includes(refKind) ? refKind : 'code');
      }
    }
  }
  return { inputs: [...inputs.values()], unresolved };
}

function addHashedFile(inputs, unresolved, root, relPath, kind, from) {
  const file = resolve(root, relPath);
  try {
    const rel = relPosix(root, file);
    inputs.set(`${kind}:${rel}`, { path: rel, sha256: sha256(readFileSync(file)), kind });
  } catch {
    unresolved.push({ from, specifier: relPath, reason: 'input file missing or unreadable' });
  }
}

// Manifest-driven inputs: the manifest itself, package configuration, each
// replay spec, its tape/golden fixtures and its recorded expected file.
function manifestInputs({ root, manifestPath }) {
  const inputs = new Map();
  const unresolved = [];
  const specs = [];
  const manifestRel = relPosix(root, resolve(root, manifestPath));
  addHashedFile(inputs, unresolved, root, manifestPath, 'manifest', manifestRel);
  addHashedFile(inputs, unresolved, root, 'package.json', 'config', manifestRel);
  addHashedFile(inputs, unresolved, root, 'package-lock.json', 'config', manifestRel);
  let manifest = null;
  try { manifest = JSON.parse(readFileSync(resolve(root, manifestPath), 'utf8')); }
  catch { unresolved.push({ from: manifestRel, specifier: manifestPath, reason: 'manifest unreadable' }); }
  const ids = new Set();
  if (!Array.isArray(manifest?.replays) || !manifest.replays.length) {
    unresolved.push({ from: manifestRel, specifier: '<replays>', reason: 'no replay selection' });
    return { inputs: [...inputs.values()], unresolved, specs, manifestRel };
  }
  if (manifest.replays.some(spec => spec?.reloadExact)) {
    addHashedFile(inputs, unresolved, root, 'plans/first-hour/fh2-jobs.json', 'config', manifestRel);
  }
  for (const spec of manifest.replays) {
    if (!spec?.id || ids.has(spec.id)) {
      unresolved.push({ from: manifestRel, specifier: '<replay>', reason: 'missing or duplicate replay id' });
      continue;
    }
    ids.add(spec.id);
    specs.push(spec);
    for (const tape of [spec.inputs, spec.driver?.tape]) {
      if (tape) addHashedFile(inputs, unresolved, root, tape, 'tape', manifestRel);
    }
    // sf-sim-cli reads the scenario as data through the realm filesystem.
    // There is no import edge from the CLI to this file.
    if (spec.kind === 'sf-sim-47a') {
      addHashedFile(inputs, unresolved, root, 'src/data/scenarios/47a.scenario.json', 'fixture', manifestRel);
    }
    if (spec.golden) addHashedFile(inputs, unresolved, root, spec.golden, 'fixture', manifestRel);
    const expected = join(dirname(resolve(root, manifestPath)), `${spec.id}.expected.json`);
    addHashedFile(inputs, unresolved, root, relPosix(root, expected), 'expected', manifestRel);
  }
  return { inputs: [...inputs.values()], unresolved, specs, manifestRel };
}

export function computeReplayFingerprint({
  root,
  manifestPath = DEFAULT_MANIFEST_PATH,
  entries = DEFAULT_ENTRIES,
  runtime = { node: process.version, platform: process.platform, arch: process.arch },
} = {}) {
  if (!root) throw new Error('computeReplayFingerprint needs a root');
  const absRoot = resolve(root);
  const code = walkCodeClosure({ root: absRoot, entries });
  const manifest = manifestInputs({ root: absRoot, manifestPath });
  const byKey = new Map();
  for (const row of [...code.inputs, ...manifest.inputs]) byKey.set(`${row.kind}:${row.path}`, row);
  const inputs = [...byKey.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const unresolved = [...code.unresolved, ...manifest.unresolved]
    .sort((a, b) => (`${a.from}:${a.specifier}` < `${b.from}:${b.specifier}` ? -1 : 1));
  const lines = [
    `runtime ${runtime.node} ${runtime.platform} ${runtime.arch}`,
    ...inputs.map((row) => `input ${row.kind} ${row.path} ${row.sha256}${row.version ? ` ${row.version}` : ''}`),
    ...manifest.specs.map((spec) => `spec ${spec.id} ${sha256(canonical(spec))}`),
    ...unresolved.map((row) => `unresolved ${row.from} ${row.specifier}`),
  ];
  return {
    schema: REPLAY_FINGERPRINT_SCHEMA,
    digest: sha256(lines.join('\n')),
    complete: entries.length > 0 && unresolved.length === 0,
    runtime,
    replayIds: manifest.specs.map((spec) => spec.id),
    inputs,
    unresolved,
  };
}

// Only a recorded, complete pass whose digest still matches may be reused.
// An incomplete run is never recorded, and a tampered record reads as none.
export function replayFingerprintMatches(recorded, current, replayIds = current?.replayIds) {
  return Boolean(recorded && current?.complete && recorded.complete === true
    && recorded.schema === REPLAY_FINGERPRINT_RECORD_SCHEMA
    && replayIds?.length && recorded.replays === replayIds.length
    && JSON.stringify(recorded.replayIds) === JSON.stringify(replayIds)
    && recorded.outcome === 'passed' && recorded.digest === current.digest);
}

export function readReplayFingerprintRecord(path) {
  try {
    const { checksum, ...record } = JSON.parse(readFileSync(path, 'utf8'));
    if (checksum !== sha256(JSON.stringify(record))) return null;
    if (record.schema !== REPLAY_FINGERPRINT_RECORD_SCHEMA) return null;
    return record;
  } catch { return null; }
}

export function writeReplayFingerprintRecord(path, {
  fingerprint, commit = null, replays = 0, replayIds = fingerprint?.replayIds,
} = {}) {
  if (!fingerprint?.complete || !replayIds?.length || replays !== replayIds.length) return false;
  const record = {
    schema: REPLAY_FINGERPRINT_RECORD_SCHEMA,
    digest: fingerprint.digest,
    complete: true,
    outcome: 'passed',
    commit,
    replays,
    replayIds,
    inputs: (fingerprint.inputs ?? []).map((row) => row.path),
  };
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify({ ...record, checksum: sha256(JSON.stringify(record)) }, null, 2)}\n`);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  return true;
}
