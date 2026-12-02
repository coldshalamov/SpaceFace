import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

function sourceFiles(list) {
  const files = list.split(',');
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

export function captureBenchSourceSnapshots(root, ref, list) {
  const files = sourceFiles(list);
  const checkout = realpathSync(root);
  const revision = git(checkout, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).toString().trim();
  const head = git(checkout, 'rev-parse', '--verify', 'HEAD').toString().trim();
  return {
    baseline: { kind: 'git', revision, files: files.map(file => [file,
      git(checkout, 'cat-file', 'blob', `${revision}:${file}`).toString('base64')]) },
    candidate: { kind: 'working-tree', revision: head, files: files.map(file => [file,
      readFileSync(canonicalSourcePath(checkout, file)).toString('base64')]) },
  };
}

export function installBenchSourceSnapshot(root, snapshot) {
  if (typeof nodeModule.registerHooks !== 'function') {
    throw new Error('Source comparison requires Node with node:module.registerHooks');
  }
  sourceFiles(snapshot.files.map(([file]) => file).join(','));
  const checkout = realpathSync(root);
  const sources = new Map();
  const files = [];
  for (const [file, encoded] of snapshot.files) {
    const url = pathToFileURL(canonicalSourcePath(checkout, file)).href;
    const source = Buffer.from(encoded, 'base64');
    sources.set(url, { file, source, loaded: false });
    files.push({ path: file, sha256: createHash('sha256').update(source).digest('hex') });
  }
  const hook = nodeModule.registerHooks({
    load(url, context, nextLoad) {
      const row = sources.get(url.split(/[?#]/, 1)[0]);
      if (!row) return nextLoad(url, context);
      row.loaded = true;
      return { format: 'module', source: row.source, shortCircuit: true };
    },
  });
  return {
    finish() {
      hook.deregister();
      const missing = [...sources.values()].filter(row => !row.loaded).map(row => row.file);
      if (missing.length) throw new Error(`Source modules not loaded by the benchmark: ${missing.join(', ')}`);
      return { kind: snapshot.kind, revision: snapshot.revision, files };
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
