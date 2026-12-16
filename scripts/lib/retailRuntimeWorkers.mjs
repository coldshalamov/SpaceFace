import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, posix, relative } from 'node:path';
import { init as initModuleLexer, parse as parseModule } from 'es-module-lexer';
import { RUNTIME_WORKERS } from '../../src/core/runtimeWorkerUrls.js';
import { PHYSICS_ASSETS, verifyPhysicsBytes } from '../../src/core/physicsModules.js';

const moduleLexerReady = initModuleLexer();

// Syntax floor, not a claim that every device meeting it has enough GPU memory.
export const RETAIL_BROWSER_TARGETS = Object.freeze(['chrome110', 'safari16']);

// Validate the staged files themselves before promotion. A copy receipt
// alone cannot detect a source binary out of step with its bindings.
export async function validateRetailPhysicsAssets(outdir) {
  for (const asset of Object.values(PHYSICS_ASSETS)) {
    await verifyPhysicsBytes(asset, await readFile(join(outdir, asset.destination)));
  }
}

/**
 * Runtime workers are entries in the one production build (the page and every
 * worker share its split chunks, vendor modules and build defines). A classic
 * worker cannot share that graph, so the registry must stay module-only: one
 * graph packages every realm instead of a second self-contained worker build.
 */
export function moduleWorkerEntryPoints(root) {
  const entries = {};
  for (const spec of RUNTIME_WORKERS) {
    if (spec.type !== 'module') {
      throw new Error(`[bundle] runtime worker ${spec.id} must be a module entry in the one player graph`);
    }
    entries[spec.output.replace(/\.m?js$/i, '')] = join(root, spec.source);
  }
  return entries;
}

const TOOLING_MODULE = /^(?:tests?|tools?|scripts|src\/(?:testing|tools?))\//;

function physicalModuleId(input) {
  return posix.normalize(input.replaceAll('\\', '/').split(/[?#]/, 1)[0]);
}

/**
 * One linked graph for every page and worker entry. URL workers are separate
 * module registries; the page's own entry scripts share its registry. Follow
 * both static and lazy edges in the final, folded graph and assert:
 *  - every declared entry exists and still points at its declared source;
 *  - every module has one identity in the shipped tree (the same physical
 *    source cannot be emitted twice, in one realm or across realms);
 *  - no tooling, test, probe or bench module enters any realm;
 *  - every emitted file is reachable from an entry from its realm closure.
 */
export function assertRetailGraph({ outputs }, { root, outdir, entries }) {
  const prefix = relative(root, outdir).replaceAll('\\', '/') + '/';
  const page = new Set();
  const realmRows = [{ name: 'page', files: page }];
  const workerSources = new Map(RUNTIME_WORKERS.map(spec => [
    spec.output.replace(/\.m?js$/i, ''), spec.source,
  ]));
  for (const [name, source] of Object.entries(entries)) {
    const file = prefix + name + '.js';
    const expected = relative(root, source).replaceAll('\\', '/');
    if (outputs[file]?.entryPoint !== expected) {
      throw new Error(`[bundle] wrong or missing retail entry ${file}, expected ${expected}`);
    }
    if (name.startsWith('workers/')) {
      if (workerSources.get(name) !== expected) {
        throw new Error(`[bundle] worker entry ${name} is not declared by RUNTIME_WORKERS (${expected})`);
      }
      realmRows.push({ name: `worker:${name.slice('workers/'.length)}`, files: new Set([file]) });
    } else {
      page.add(file);
    }
  }
  for (const name of workerSources.keys()) {
    if (!entries[name]) throw new Error(`[bundle] missing runtime worker entry ${prefix}${name}.js`);
  }
  const linked = new Map();
  for (const [file, row] of Object.entries(outputs)) {
    const path = file.slice(prefix.length);
    if (!file.startsWith(prefix) || posix.normalize(path) !== path || path.startsWith('../') || path.startsWith('/')) {
      throw new Error(`[bundle] linked output escapes the release: ${file}`);
    }
    for (const edge of row.imports) {
      if (!Object.hasOwn(outputs, edge.path)) throw new Error(`[bundle] missing linked import ${file} -> ${edge.path}`);
    }
    linked.set(path, row.sha256);
  }
  const reachable = new Set();
  for (const realm of realmRows) {
    for (const file of realm.files) {
      reachable.add(file);
      for (const edge of outputs[file]?.imports || []) realm.files.add(edge.path);
    }
  }
  for (const file of Object.keys(outputs)) {
    if (!reachable.has(file)) throw new Error(`[bundle] linked output is unreachable from every entry: ${file}`);
  }
  const realmOf = file => realmRows.filter(realm => realm.files.has(file)).map(realm => realm.name).join('+') || 'unreachable';
  // One source module, one linked chunk, across the whole shipped tree. A
  // query or fragment must not mint a second copy of the same physical module.
  const owner = new Map();
  for (const [file, row] of Object.entries(outputs)) {
    for (const [input, part] of Object.entries(row.inputs)) {
      // Ignore tree-shaken inputs and esbuild's synthetic helpers.
      if (!part.bytesInOutput || input.startsWith('<') || input.startsWith('flight-wave:')) continue;
      const id = physicalModuleId(input);
      if (TOOLING_MODULE.test(id) || /\.(?:spec|test)\.[cm]?js$/.test(id)) {
        throw new Error(`[bundle] tooling module ${input} in retail chunk ${file} (${realmOf(file)})`);
      }
      if (owner.has(id)) {
        const first = owner.get(id);
        throw new Error(`[bundle] duplicate module ${id} in ${first.file} (${realmOf(first.file)}) and ${file} (${realmOf(file)})`);
      }
      owner.set(id, { file, input });
    }
  }
  return linked;
}

// The receipt already hashes the staged tree. Bind those bytes to the linker, so replacing
// a worker or shared chunk before the first receipt cannot bless a mixed generation.
export function assertRetailGraphBytes(linked, files) {
  const missing = new Map(linked);
  for (const { path, sha256 } of files) {
    if (!missing.has(path)) continue;
    if (!sha256 || sha256 !== missing.get(path)) throw new Error(`[bundle] linked digest mismatch: ${path}`);
    missing.delete(path);
  }
  if (missing.size) throw new Error(`[bundle] missing staged chunk: ${missing.keys().next().value}`);
}

// Import/re-export specifiers in minified ESM output, read with the real module lexer: a
// minified template literal can contain the words `from "…"` (THREE.GLTFLoader warns about
// `from "srgb-linear"`), which a regex misreads as an import. Dynamic imports of Node builtins
// remain in Node-only runtime guards esbuild cannot fold away (`if (isNodeRuntime) await
// import("node:fs/promises")`); those never execute in a browser page or worker realm.
function moduleImportSpecifiers(text) {
  return parseModule(text)[0]
    .filter(row => typeof row.specifier === 'string' && !row.glob && row.type !== 'import-meta')
    .filter(row => !(row.type === 'dynamic' && row.specifier.startsWith('node:')))
    .map(row => row.specifier);
}

/**
 * After the main bundle emits, prove every emitted module worker exists and
 * every import specifier in it resolves inside the deployment root.
 */
export async function validateRetailModuleWorkers({ outdir }) {
  await moduleLexerReady;
  for (const spec of RUNTIME_WORKERS) {
    if (spec.type !== 'module') {
      throw new Error(`[bundle] runtime worker ${spec.id} must be a module entry in the one player graph`);
    }
    const file = join(outdir, spec.output);
    const text = await readFile(file, 'utf8').catch(() => '');
    if (!text.length) throw new Error(`Runtime worker is empty or missing: ${spec.output}`);
    const dir = dirname(file);
    for (const specifier of moduleImportSpecifiers(text)) {
      if (!specifier.startsWith('.')) {
        throw new Error(`Runtime worker ${spec.id} imports '${specifier}' — must resolve inside the bundle`);
      }
      if (!existsSync(join(dir, specifier))) {
        throw new Error(`Runtime worker ${spec.id} import misses the bundle: ${specifier}`);
      }
    }
  }
}

/**
 * Every JavaScript file in the shipped bundle inventory (page entries, screen
 * chunks and worker entries) is self-contained: every static and dynamic import
 * is a relative specifier that resolves to another file in the same inventory.
 * A bare or missing specifier would 404 or fail resolution at runtime.
 */
export async function validateRetailModuleImports({ outdir, files, read = readFile }) {
  await moduleLexerReady;
  const shipped = new Set(files.map(file => typeof file === 'string' ? file : file.path));
  for (const file of shipped) {
    if (!/\.m?js$/.test(file)) continue;
    const text = await read(outdir ? join(outdir, file) : file, 'utf8');
    if (!text.length) throw new Error(`Shipped module is empty: ${file}`);
    const dir = posix.dirname(file);
    for (const specifier of moduleImportSpecifiers(text)) {
      if (!specifier.startsWith('.')) {
        throw new Error(`Shipped module ${file} imports '${specifier}' — must resolve inside the bundle`);
      }
      const target = posix.normalize(posix.join(dir, specifier));
      if (target.startsWith('../') || target.startsWith('/') || !shipped.has(target)) {
        throw new Error(`Shipped module ${file} import misses the bundle: ${specifier}`);
      }
    }
  }
}
