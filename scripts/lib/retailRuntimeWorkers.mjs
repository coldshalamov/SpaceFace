import { existsSync } from 'node:fs';
import { readFile, mkdir, stat } from 'node:fs/promises';
import { join, dirname, posix, relative } from 'node:path';
import { RUNTIME_WORKERS } from '../../src/core/runtimeWorkerUrls.js';
import { PHYSICS_ASSETS, verifyPhysicsBytes } from '../../src/core/physicsModules.js';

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
 * Runtime-worker emission is two shapes, keyed on spec.type:
 *  - classic: a self-contained classic Worker build (no ESM imports possible)
 *    — emitted here, asserted import-free.
 *  - module: an ESM Worker that shares chunks with the main bundle — emitted as
 *    an extra entry in the main esbuild call so vendored deps (three/rapier and
 *    the whole sim) are deduped instead of re-bundled (~14 MB on the sim lane).
 *    The emitted file's imports resolve to shared chunks inside the deployment
 *    root, which every runtime route serves same-origin (Vercel https, dev http,
 *    Electron's loopback http server — nothing ships file://).
 */

/** Entries for the main esbuild call: 'workers/<basename>' → source path. */
export function moduleWorkerEntryPoints(root) {
  const entries = {};
  for (const spec of RUNTIME_WORKERS) {
    if (spec.type !== 'module') continue;
    entries[spec.output.replace(/\.m?js$/i, '')] = join(root, spec.source);
  }
  return entries;
}

// URL workers are separate module registries. The page's other entry scripts, on the other
// hand, share its registry. Follow both static and lazy edges in the final, folded graph.
export function assertRetailGraph({ outputs }, { root, outdir, entries }) {
  const prefix = relative(root, outdir).replaceAll('\\', '/') + '/';
  const page = new Set();
  const realms = [page];
  const linked = new Map();
  for (const [name, source] of Object.entries(entries)) {
    const file = prefix + name + '.js';
    const expected = relative(root, source).replaceAll('\\', '/');
    if (outputs[file]?.entryPoint !== expected) {
      throw new Error(`[bundle] wrong or missing retail entry ${file}, expected ${expected}`);
    }
    if (name.startsWith('workers/')) realms.push(new Set([file]));
    else page.add(file);
  }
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
  for (const files of realms) {
    const owner = new Map();
    for (const file of files) {
      const row = outputs[file];
      for (const edge of row.imports) files.add(edge.path);
      for (const [input, part] of Object.entries(row.inputs)) {
        // Ignore tree-shaken inputs and esbuild's synthetic helpers. A query or fragment
        // must not create a second identity for the same physical module.
        if (!part.bytesInOutput || input.startsWith('<') || input.startsWith('flight-wave:')) continue;
        const id = posix.normalize(input.replaceAll('\\', '/').split(/[?#]/, 1)[0]);
        if (/^(?:tests?|tools|scripts|src\/(?:testing|tools?))\/|\.(?:spec|test)\.[cm]?js$/.test(id)) {
          throw new Error(`[bundle] tooling module ${input} in retail chunk ${file}`);
        }
        if (owner.has(id)) {
          throw new Error(`[bundle] duplicate module ${id} in ${owner.get(id)} and ${file} (realm ${files.values().next().value})`);
        }
        owner.set(id, file);
      }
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

/** Emit each classic worker as a self-contained entry in its execution format. */
export async function buildRetailRuntimeWorkers({ esbuild, root, outdir }) {
  for (const spec of RUNTIME_WORKERS) {
    if (spec.type !== 'classic') continue;
    const outfile = join(outdir, spec.output);
    await mkdir(dirname(outfile), { recursive: true });
    const result = await esbuild.build({
      entryPoints: [join(root, spec.source)], outfile, bundle: true,
      format: spec.format, platform: 'browser', target: [...RETAIL_BROWSER_TARGETS],
      minify: true, treeShaking: true, sourcemap: false, legalComments: 'none',
      metafile: true, logLevel: 'warning',
      // Same build-time flags as the main bundle (scripts/build-bundle.mjs):
      // the one dev flag and the production marker, so worker code folds identically.
      define: {
        __SPACEFACE_PRODUCTION__: 'true',
        __SPACEFACE_DEV__: 'false',
      },
    });
    if (result.errors.length) throw new Error(`Runtime worker build failed: ${spec.id}`);
    for (const output of Object.values(result.metafile.outputs)) {
      if (output.imports.length) throw new Error(`Classic runtime worker must be self-contained: ${spec.id}`);
    }
    if (!(await stat(outfile)).size) throw new Error(`Runtime worker is empty: ${spec.output}`);
  }
}

/**
 * After the main bundle emits, prove each module worker's output exists and
 * every import specifier in it is a relative path resolving to a shipped file —
 * a bare specifier or missing chunk 404s the worker at runtime.
 */
export async function validateRetailModuleWorkers({ outdir }) {
  for (const spec of RUNTIME_WORKERS) {
    if (spec.type !== 'module') continue;
    const file = join(outdir, spec.output);
    const text = await readFile(file, 'utf8').catch(() => '');
    if (!text.length) throw new Error(`Runtime worker is empty or missing: ${spec.output}`);
    const dir = dirname(file);
    // Static `from`/`import "x"` and dynamic `import("x")` specifiers in the
    // minified ESM output all appear adjacent to these keywords. The keyword must be
    // a token of its own: not the tail of a string literal (`slot==="import"||...`),
    // an identifier (`xfrom`) or a member (`Array.from("…")`), all of which the
    // minifier also places next to a quote.
    for (const m of text.matchAll(/(?<![\w$.'"`])(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const specifier = m[1];
      if (!specifier.startsWith('.')) {
        throw new Error(`Runtime worker ${spec.id} imports '${specifier}' — must resolve inside the bundle`);
      }
      if (!existsSync(join(dir, specifier))) {
        throw new Error(`Runtime worker ${spec.id} import misses the bundle: ${specifier}`);
      }
    }
  }
}
