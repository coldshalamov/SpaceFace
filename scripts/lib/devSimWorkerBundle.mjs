import { isAscii } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import esbuild from 'esbuild';
import { createSourceModuleUrlRewritePlugin } from './sourceModuleUrlRewrite.mjs';
import staticCachePolicy from './staticCachePolicy.cjs';
import { EAGER_COMPILE } from './eagerCompile.mjs';

function containedPath(root, candidate) {
  const absRoot = resolve(root);
  const absolute = resolve(candidate);
  const rel = relative(absRoot, absolute);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) {
    throw new Error(`Dev worker bundle input is outside the project root: ${candidate}`);
  }
  return absolute;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function fingerprint(bytes) {
  return bytes.length + ':' + sha256(bytes);
}

// STAB-04: a dev checkout is never quiet — editors and agents rewrite source files
// while a build runs. An input that loses the fingerprint race is almost always a
// write still finishing, so the build retries briefly, and once retries are spent
// the last verified bundle may serve instead of failing the worker request.
const MAX_BUILD_ATTEMPTS = 5;
const BUILD_RETRY_DELAY_MS = 150;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function oneLine(value) {
  return String(value == null ? '' : value).split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
}

// Marks "the tree moved under the build" — retried, and once retries are spent the
// last verified bundle may serve instead of failing. `file` is project-relative.
function inputChangedDuringBuild(message, file) {
  const error = new Error(message);
  error.devWorkerInputChanged = true;
  error.file = file;
  return error;
}

// Mid-write files can also surface inside esbuild as a failed read/resolve rather
// than a fingerprint mismatch; those retry like any other moving input.
function isTransientBuildRead(error) {
  const first = error && Array.isArray(error.errors) ? error.errors.find(Boolean) : null;
  return !!first && /Could not (read|resolve)|ENOENT/i.test(String(first.text || ''));
}

function firstBuildError(error) {
  const list = error && Array.isArray(error.errors) ? error.errors : null;
  return list ? list.find(Boolean) || null : null;
}

function failureFile(error) {
  if (error && typeof error.file === 'string' && error.file) return error.file.replace(/\\/g, '/');
  const location = firstBuildError(error) && firstBuildError(error).location;
  return location && location.file ? String(location.file).replace(/\\/g, '/') : null;
}

function failureSummary(error, attempts) {
  if (error && error.devWorkerInputChanged === true) {
    return `${oneLine(error.message)}${attempts > 1 ? ` (${attempts} attempts)` : ''}`;
  }
  const file = failureFile(error);
  const first = firstBuildError(error);
  const line = first && first.location && first.location.line;
  const where = file ? `${file}${line != null ? `:${line}` : ''}` : null;
  const detail = oneLine((first && first.text) || (error && error.message) || error);
  return where ? `${where}: ${detail}` : detail;
}

// The server's 503 log and the launchers' prewarm log print `error.stack ||
// error.message`; keeping the stack identical to the one-line message keeps that
// log a single plain sentence instead of a trace. The original error stays on
// `cause` for debugging.
function plainFailure(error, attempts) {
  const message = `Dev sim worker bundle could not be built: ${failureSummary(error, attempts)}`;
  const failure = new Error(message);
  failure.stack = message;
  failure.cause = error;
  return failure;
}

function parseImportMap(html, root, importMapPath) {
  const open = '<script type="importmap">';
  const start = html.indexOf(open);
  if (start < 0) throw new Error(`No canonical import map found in ${importMapPath}`);
  const bodyStart = start + open.length;
  const close = html.indexOf('</script>', bodyStart);
  if (close < 0) throw new Error(`Unclosed canonical import map in ${importMapPath}`);
  const parsed = JSON.parse(html.slice(bodyStart, close));
  if (parsed.scopes && Object.keys(parsed.scopes).length) {
    throw new Error('Dev worker bundling does not support scoped import-map entries');
  }
  const imports = parsed.imports || {};
  const entries = Object.entries(imports).map(([specifier, target]) => {
    if (typeof target !== 'string' || !(target.startsWith('./') || target.startsWith('../') || target.startsWith('/'))) {
      throw new Error(`Dev worker import-map target must be a local path: ${specifier}`);
    }
    const isPrefix = specifier.endsWith('/');
    if (isPrefix !== target.endsWith('/')) {
      throw new Error(`Dev worker import-map prefix key and target must both end with '/': ${specifier}`);
    }
    const targetPath = target.startsWith('/') ? target.slice(1) : target;
    return {
      specifier,
      targetRoot: containedPath(root, join(root, targetPath)),
      isPrefix,
    };
  });
  return entries;
}

function importMapPlugin(entries) {
  return {
    name: 'spaceface-source-import-map',
    setup(build) {
      build.onResolve({ filter: /^[^./]/ }, (args) => {
        if (isAbsolute(args.path)) return null;
        if (args.path.startsWith('node:')) {
          if (args.kind !== 'dynamic-import') {
            throw new Error(`Only guarded dynamic node builtins are preserved as external worker imports: ${args.path}`);
          }
          return { path: args.path, external: true };
        }
        const exact = entries.find((entry) => !entry.isPrefix && entry.specifier === args.path);
        if (exact) return { path: exact.targetRoot };
        const prefix = entries
          .filter((entry) => entry.isPrefix && args.path.startsWith(entry.specifier))
          .sort((a, b) => b.specifier.length - a.specifier.length)[0];
        if (!prefix) throw new Error(`No source import-map entry for bare worker import '${args.path}'`);
        const suffix = args.path.slice(prefix.specifier.length);
        return { path: containedPath(dirname(prefix.targetRoot), join(prefix.targetRoot, suffix)) };
      });
    },
  };
}

// The builder is a second process that keeps everything it parsed. The server that holds this provider
// lives as long as the game, so the builder leaves once nothing in this process is building.
let building = 0;

/** What a caller gets: one copy of the bytes. The text is read from them when somebody asks. */
function served(artifact, extra) {
  return {
    bytes: artifact.bytes,
    get code() { return artifact.bytes.toString('latin1'); },
    digest: artifact.digest,
    inputCount: artifact.fingerprints.size,
    fromDisk: !!artifact.fromDisk,
    ...extra,
  };
}

/**
 * Builds a fresh, debug-preserving in-memory ESM bundle for the source sim worker.
 * A verified artifact is returned only after every current graph input matches its
 * build fingerprint. In a live checkout a mid-build change is usually a write still
 * finishing, so the build retries a few times; when retries are spent and a
 * previously verified bundle exists, that last good bundle is served with a
 * warning instead of failing the boot. Other build failures surface as one plain
 * sentence naming the file.
 */
export function createDevSimWorkerBundleProvider({
  root,
  entryPoint = 'src/core/wholeSimBrowserWorker.js',
  importMapPath = 'index.html',
  buildApi = esbuild,
  maxAttempts = MAX_BUILD_ATTEMPTS,
  retryDelayMs = BUILD_RETRY_DELAY_MS,
} = {}) {
  if (!root) throw new TypeError('dev sim worker bundle provider requires the project root');
  const projectRoot = resolve(root);
  const entry = containedPath(projectRoot, join(projectRoot, entryPoint));
  const importMapFile = containedPath(projectRoot, join(projectRoot, importMapPath));
  const attempts = Number.isFinite(maxAttempts) && maxAttempts >= 1 ? Math.floor(maxAttempts) : MAX_BUILD_ATTEMPTS;
  const retryDelay = Number.isFinite(retryDelayMs) && retryDelayMs >= 0 ? retryDelayMs : BUILD_RETRY_DELAY_MS;
  let readyArtifact = null;
  let inFlight = null;

  // Keep one worker across server restarts. Inputs are still checked by content
  // on every delivery. A disk miss is never eligible for the live-edit fallback.
  const cache = buildApi === esbuild ? join(projectRoot, 'node_modules/.cache/spaceface/dev-sim.bin') : null;
  let toolKey;
  function cacheKey() {
    return toolKey ??= Promise.all(['devSimWorkerBundle.mjs', 'eagerCompile.mjs', 'sourceModuleUrlRewrite.mjs', 'staticCachePolicy.cjs']
      .map(name => readFile(new URL(name, import.meta.url))))
      .then(files => sha256(JSON.stringify([entry, importMapFile, esbuild.version, ...files.map(sha256)])));
  }

  async function readCache() {
    try {
      const file = await readFile(cache);
      const end = file.indexOf(10, 65);
      if (end < 66 || end === file.length - 1) return null;
      const digest = file.toString('ascii', 0, 64);
      if (sha256(file.subarray(65)) !== digest) return null;
      const { tools, inputs, importMapFingerprint } = JSON.parse(file.toString('utf8', 65, end));
      if (tools !== await cacheKey()) return null;
      const fingerprints = new Map(inputs.map(([name, stamp]) =>
        [containedPath(projectRoot, resolve(projectRoot, name)), stamp]));
      if (!fingerprints.has(entry)) return null;
      return { bytes: file.subarray(end + 1), digest, fingerprints, importMapFingerprint, fromDisk: true };
    } catch { return null; }
  }

  async function storeCache(artifact) {
    const temp = cache + '.' + randomUUID();
    try {
      await mkdir(dirname(cache), { recursive: true });
      // Write the header and raw bytes without allocating a second bundle.
      await writeFile(temp, [artifact.digest + '\n', artifact.header, artifact.bytes], { flag: 'wx' });
      await rename(temp, cache);
    } catch {
      await unlink(temp).catch(() => {});
    }
  }

  async function buildFresh() {
    const importMapBytes = await readFileOrChanged(importMapFile);
    const importMapFingerprint = fingerprint(importMapBytes);
    const html = importMapBytes.toString('utf8');
    const importMapEntries = parseImportMap(html, projectRoot, importMapPath);
    const capturedInputs = new Map();
    const result = await buildApi.build({
      absWorkingDir: projectRoot,
      entryPoints: [entry],
      outfile: join(projectRoot, '.dev-sim-worker-output.js'),
      bundle: true,
      splitting: false,
      format: 'esm',
      platform: 'browser',
      target: ['es2022'],
      // First line of the file: compile the whole simulation while the title is up, not one function at
      // a time during the first fight (see EAGER_COMPILE).
      banner: { js: EAGER_COMPILE },
      treeShaking: true,
      // The page keeps a worker's whole source text alive for as long as the worker runs. One
      // character outside ASCII makes the browser hold all of it at two bytes per character, so
      // the bundle is ASCII-only, without comments or indentation. Names are kept: stacks still
      // read as function names, and lineLimit keeps positions and devtools usable.
      minify: false,
      minifyWhitespace: true,
      charset: 'ascii',
      legalComments: 'none',
      lineLimit: 400,
      sourcemap: false,
      write: false,
      metafile: true,
      logLevel: 'silent',
      conditions: ['browser', 'default'],
      mainFields: ['browser', 'module', 'main'],
      plugins: [
        importMapPlugin(importMapEntries),
        createSourceModuleUrlRewritePlugin({
          root: projectRoot,
          onLoadInput(filePath, bytes) {
            capturedInputs.set(filePath, fingerprint(bytes));
          },
        }),
      ],
    });
    const outputs = result.outputFiles || [];
    const output = outputs.find((file) => file.path.endsWith('.js'));
    if (outputs.length !== 1 || !(output?.contents?.length || output?.text)) {
      throw new Error('Dev sim worker build must emit exactly one standalone JavaScript bundle');
    }
    const inputPaths = Object.keys(result.metafile?.inputs || {}).map((input) => {
      const absolute = isAbsolute(input) ? input : resolve(projectRoot, input);
      return containedPath(projectRoot, absolute);
    });
    // onLoad saw the original bytes, including JS before the URL transform.
    // Validate them together at handoff, after the potentially costly output encoding.
    const fingerprints = new Map();
    for (const filePath of inputPaths) {
      const stamp = capturedInputs.get(filePath);
      if (!stamp) throw new Error(`Dev sim worker input was not captured during build: ${relative(projectRoot, filePath)}`);
      fingerprints.set(filePath, stamp);
    }

    const bytes = output.contents && isAscii(output.contents)
      ? Buffer.from(output.contents.buffer, output.contents.byteOffset, output.contents.byteLength)
      : Buffer.from(staticCachePolicy.asciiSource(output.text), 'latin1');
    const inputs = [...fingerprints].map(([path, stamp]) => [relative(projectRoot, path), stamp])
      .sort(([a], [b]) => a.localeCompare(b));
    const header = JSON.stringify({ tools: cache ? await cacheKey() : null, inputs, importMapFingerprint }) + '\n';
    const digest = createHash('sha256').update(header).update(bytes).digest('hex');
    return { bytes, digest, fingerprints, importMapFingerprint, header };
  }

  // A file that cannot be re-read in the verification phase is treated as one more
  // input that moved mid-build — a write is usually still finishing (rename/save).
  async function readFileOrChanged(filePath) {
    try {
      return await readFile(filePath);
    } catch {
      const rel = relative(projectRoot, filePath);
      throw inputChangedDuringBuild(`Dev sim worker input changed during build: ${rel}`, rel);
    }
  }

  // Keep a small I/O window. Every file is compared by content, even when its
  // timestamp and size survive an editor's atomic replacement.
  async function staleInput(artifact) {
    const entries = artifact.fingerprints.entries();
    let stale = null;
    async function verify() {
      while (!stale) {
        const { value, done } = entries.next();
        if (done) return;
        const [file, expected] = value;
        if (fingerprint(await readFileOrChanged(file)) !== expected) stale = relative(projectRoot, file);
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, artifact.fingerprints.size) }, verify));
    if (fingerprint(await readFileOrChanged(importMapFile)) !== artifact.importMapFingerprint) {
      return relative(projectRoot, importMapFile);
    }
    return stale;
  }

  async function isCurrent(artifact) {
    if (!artifact) return false;
    try {
      return !(await staleInput(artifact));
    } catch {
      return false;
    }
  }

  // One build plus a serve-time freshness check is a single attempt. Mid-build or
  // mid-check movement retries — a write is usually still finishing — while real
  // build failures (syntax errors, genuinely missing files) fail immediately.
  async function buildWithRetries() {
    building += 1;
    try {
      return await buildAttempts();
    } finally {
      building -= 1;
      if (building === 0) await buildApi.stop?.();
    }
  }

  async function buildAttempts() {
    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const artifact = await buildFresh();
        const stale = await staleInput(artifact);
        if (!stale) return artifact;
        const kind = stale === relative(projectRoot, importMapFile) ? 'import map' : 'input';
        lastError = inputChangedDuringBuild(`Dev sim worker ${kind} changed during build: ${stale}`, stale);
      } catch (error) {
        if (error && error.devWorkerInputChanged === true) lastError = error;
        else if (isTransientBuildRead(error)) {
          lastError = inputChangedDuringBuild(
            oneLine(error && error.message) || 'a build input became unreadable', failureFile(error));
        } else {
          throw error;
        }
      }
      if (attempt < attempts) await delay(retryDelay);
    }
    throw lastError;
  }

  async function currentBundle() {
    const candidate = readyArtifact || (cache && await readCache());
    if (await isCurrent(candidate)) return candidate;
    const artifact = await buildWithRetries();
    if (cache) await storeCache(artifact);
    delete artifact.header;
    return artifact;
  }

  function buildOnce() {
    return inFlight ??= currentBundle().then(artifact => (readyArtifact = artifact))
      .finally(() => { inFlight = null; });
  }

  function warnFallback(error) {
    const file = failureFile(error) || 'a worker input';
    console.warn(`[dev-sim-worker] could not build a fresh sim worker bundle — ${file} kept changing; serving the last good bundle`);
  }

  return Object.freeze({
    async prewarm() {
      try {
        const artifact = await buildOnce();
        return { digest: artifact.digest };
      } catch (error) {
        if (error && error.devWorkerInputChanged === true && readyArtifact) {
          warnFallback(error);
          return { digest: readyArtifact.digest };
        }
        throw plainFailure(error, attempts);
      }
    },
    async getBundle() {
      let artifact;
      try {
        artifact = await buildOnce();
      } catch (error) {
        if (error && error.devWorkerInputChanged === true && readyArtifact) {
          warnFallback(error);
          return served(readyArtifact, { stale: true });
        }
        throw plainFailure(error, attempts);
      }
      return served(artifact);
    },
  });
}
