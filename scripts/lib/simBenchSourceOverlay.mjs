import { serialize } from 'node:v8';
import { readGitCatFileBatch } from './gitCatFileBatch.mjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

function sourceFiles(list) {
  const files = Array.isArray(list) ? list : list.split(',');
  for (const file of files) {
    if (!file.startsWith('src/') || !file.endsWith('.js') || /[\\:\0]/.test(file)
        || file.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error(`Expected a repo-relative src/*.js path, got ${JSON.stringify(file)}`);
    }
  }
  if (new Set(files).size !== files.length) throw new Error('Source module paths must be distinct');
  return files;
}

function git(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString().trim()}`);
  return result.stdout;
}

function canonicalSourcePath(root, file) {
  const path = realpathSync(resolve(root, file));
  if (relative(root, path).split(sep).join('/') !== file) {
    throw new Error(`Expected exact source path ${file}, got ${path}`);
  }
  return path;
}

// A deleted module still has to resolve in the old graph. A new module must
// never leak into it. Keep absence explicit in both arms, including renames.
function changedSources(root, revision) {
  const files = (...args) => git(root, ...args, '--', 'src/*.js').toString().split('\0').filter(Boolean);
  return [...new Set([
    ...files('diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', revision),
    ...files('ls-files', '-z', '--others', '--exclude-standard'),
  ])].sort();
}

export async function captureBenchSourceSnapshots(root, ref, list = 'changed') {
  const checkout = realpathSync(root);
  const revision = git(checkout, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).toString().trim();
  const head = git(checkout, 'rev-parse', '--verify', 'HEAD').toString().trim();
  const changed = list === 'changed';
  const files = changed ? changedSources(checkout, revision) : sourceFiles(list);
  if (!files.length) throw new Error('No changed src JavaScript files to compare');
  const blobs = await readGitCatFileBatch(revision, files, { cwd: checkout });
  const baseline = { kind: 'git', revision, changed, files: [] };
  const candidate = { kind: 'working-tree', revision: head, changed, files: [] };
  for (const [i, file] of files.entries()) {
    const prior = blobs[i];
    let live = null;
    try {
      live = readFileSync(canonicalSourcePath(checkout, file));
    } catch (error) {
      if (!changed || error.code !== 'ENOENT' || !prior) throw error;
    }
    if (!prior && !changed) throw new Error(`Missing source module ${file} at ${ref}`);
    baseline.files.push([file, prior ?? null]);
    candidate.files.push([file, live]);
  }
  // Private pipe to children of this exact Node executable. Encode each arm
  // once across all rounds and pass the source bytes through without base64.
  const pack = snapshot => ({ revision: snapshot.revision, input: serialize(snapshot) });
  return { baseline: pack(baseline), candidate: pack(candidate) };
}

export function installBenchSourceSnapshot(root, { kind, revision, changed, files: modules }) {
  if (typeof nodeModule.registerHooks !== 'function') {
    throw new Error('Source comparison requires Node with node:module.registerHooks');
  }
  sourceFiles(modules.map(([file]) => file));
  const checkout = realpathSync(root);
  const sources = new Map();
  const files = [];
  for (const [file, source] of modules) {
    const url = pathToFileURL(resolve(checkout, file)).href;
    sources.set(url, { file, source, loaded: false });
  }
  const hook = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL && /^(?:\.{0,2}\/|file:)/.test(specifier)) {
        const url = new URL(specifier, context.parentURL).href;
        const row = sources.get(url.split(/[?#]/, 1)[0]);
        if (row) {
          if (!row.source) throw new Error(`${row.file} is absent in ${kind} snapshot`);
          return { url, shortCircuit: true, format: 'module' };
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      const row = sources.get(url.split(/[?#]/, 1)[0]);
      if (!row) return nextLoad(url, context);
      if (!row.loaded) files.push({ path: row.file, sha256: createHash('sha256').update(row.source).digest('hex') });
      row.loaded = true;
      return { format: 'module', source: row.source, shortCircuit: true };
    },
  });
  return {
    finish() {
      hook.deregister();
      if (!changed) {
        const missing = [...sources.values()].filter(row => !row.loaded).map(row => row.file);
        if (missing.length) throw new Error(`Source modules not loaded by the benchmark: ${missing.join(', ')}`);
      }
      sources.clear();
      return { kind, revision, files };
    },
  };
}

export function benchSourceMismatch(results, expectedTicks) {
  const first = results[0];
  if (!first || results.some(row => row.ticks !== expectedTicks || !row.hash || !row.populationHash)) {
    return 'Missing measured ticks, state hash, or population fingerprint';
  }
  if (results.some(row => row.hash !== first.hash)) return 'State hashes differ';
  if (results.some(row => row.populationHash !== first.populationHash)) return 'Populations differ';
  return null;
}
