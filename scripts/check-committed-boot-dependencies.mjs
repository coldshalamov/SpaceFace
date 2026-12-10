#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { init, parse } from 'es-module-lexer';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const documentUrl = new URL('https://spaceface.invalid/index.html');
const ref = process.argv[2] ?? 'HEAD';
if (process.argv.length > 3 || ref === '--help' || ref === '-h') {
  console.log('Usage: node scripts/check-committed-boot-dependencies.mjs [commit]');
  process.exit(process.argv.length > 3 ? 1 : 0);
}

// The lexer discovers literal imports. V8 verifies the syntax without executing source.
if (!vm.SourceTextModule) {
  const result = spawnSync(process.execPath, [
    ...process.execArgv, '--experimental-vm-modules', '--disable-warning=ExperimentalWarning',
    fileURLToPath(import.meta.url), ref,
  ], { cwd, stdio: 'inherit', windowsHide: true });
  if (result.error) console.error(result.error.message);
  process.exit(result.status ?? 1);
}

const workerCatalog = 'src/core/runtimeWorkerUrls.js';

function registeredWorkers(source) {
  // Runtime workers use calculated URLs, so their declared sources are separate graph roots.
  const workers = [...source.matchAll(/\bsource:\s*['"]([^'"]+\.m?js)['"]\s*,\s*output:\s*['"][^'"]+['"]\s*,\s*type:\s*['"](module|classic)['"]/g)];
  if (workers.length === 0) throw new Error(`No worker entries found in ${workerCatalog}`);
  return workers.map(([, file, type]) => [file, type]);
}

function localModule(url) {
  if (url.origin !== documentUrl.origin) return null;
  const file = decodeURIComponent(url.pathname.slice(1));
  return /\.m?js$/.test(file) && !file.startsWith('node_modules/') ? file : null;
}

function bootDocument(html) {
  const tags = html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
  const entries = [];
  const importMap = new Map();
  for (const [, attributes, body] of tags) {
    const type = attributes.match(/(?:^|\s)type\s*=\s*(['"])([^'"]+)\1/i)?.[2];
    if (type === 'importmap') {
      for (const [key, target] of Object.entries(JSON.parse(body).imports ?? {})) {
        if (!importMap.has(key)) importMap.set(key, target);
      }
    } else if (type === 'module') {
      const src = attributes.match(/(?:^|\s)src\s*=\s*(['"])([^'"]+)\1/i)?.[2];
      const file = src && localModule(new URL(src, documentUrl));
      if (file) entries.push(file);
    }
  }
  return { entries, mappings: [...importMap].sort(([a], [b]) => b.length - a.length) };
}

function resolveImport(specifier, importer, mappings) {
  if (!specifier) return null;
  if (/^(?:\.\.?\/|\/)/.test(specifier)) {
    return localModule(new URL(specifier, new URL(importer, documentUrl)));
  }
  for (const [key, target] of mappings) {
    if (specifier === key || (key.endsWith('/') && specifier.startsWith(key))) {
      return typeof target === 'string'
        ? localModule(new URL(target + specifier.slice(key.length), documentUrl))
        : null;
    }
  }
  return null;
}

// Keep one batch process open. A module is requested only after a reachable
// importer names it, so debug modules elsewhere in the tree are never read.
async function checkBootGraph(commit) {
  const git = spawn('git', ['cat-file', '--batch'], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(git, 'close').catch(error => [null, error.message]);
  git.stdin.on('error', error => git.stdout.destroy(error));
  git.on('error', error => git.stdout.destroy(error));
  const chunks = git.stdout[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0);

  async function fill() {
    const { value, done } = await chunks.next();
    if (done) throw new Error('git cat-file closed before completing the requested blob');
    buffer = buffer.length ? Buffer.concat([buffer, value]) : value;
  }

  async function readBlob(path) {
    if (/[\r\n\0]/.test(path)) throw new Error(`Invalid Git path: ${JSON.stringify(path)}`);
    git.stdin.write(`${commit}:${path}\n`);
    let headerEnd;
    while ((headerEnd = buffer.indexOf(0x0a)) < 0) await fill();
    const header = buffer.subarray(0, headerEnd).toString('utf8');
    buffer = buffer.subarray(headerEnd + 1);
    if (header.endsWith(' missing')) return null;
    const size = Number(header.match(/ blob (\d+)$/)?.[1]);
    if (!Number.isSafeInteger(size)) throw new Error(`Expected a committed blob for ${path}: ${header}`);
    while (buffer.length < size + 1) await fill();
    if (buffer[size] !== 0x0a) throw new Error(`Invalid Git blob frame for ${path}`);
    const source = buffer.subarray(0, size).toString('utf8');
    buffer = buffer.subarray(size + 1);
    return source;
  }

  try {
    const html = await readBlob('index.html');
    if (html === null) throw new Error('Committed index.html is missing');
    const { entries, mappings } = bootDocument(html);
    if (!entries.length) throw new Error('Committed index.html has no local JavaScript module entry');
    const queue = new Map(entries.map(file => [file, { importer: 'index.html', type: 'module' }]));
    queue.set(workerCatalog, { importer: 'browser worker catalog', type: 'module' });
    const missing = new Map();
    const invalid = new Map();
    for (const [file, { importer, type }] of queue) {
      const source = await readBlob(file);
      if (source === null) {
        missing.set(file, importer);
        continue;
      }
      try {
        if (type === 'classic') new vm.Script(source, { filename: file });
        else new vm.SourceTextModule(source, { identifier: file });
      } catch (error) {
        invalid.set(file, error.message);
        continue;
      }
      if (file === workerCatalog) {
        for (const [dependency, type] of registeredWorkers(source)) {
          queue.set(dependency, { importer: file, type });
        }
      }
      const [imports] = parse(source, file);
      for (const { specifier } of imports) {
        const dependency = resolveImport(specifier, file, mappings);
        if (dependency && !queue.has(dependency)) queue.set(dependency, { importer: file, type: 'module' });
      }
    }
    git.stdin.end();
    const [code, failure] = await closed;
    if (code !== 0) throw new Error(`git cat-file failed: ${failure ?? code}`);
    return { checked: queue.size, missing, invalid };
  } finally {
    if (git.exitCode === null) git.kill();
    await closed;
  }
}

try {
  const commit = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
    cwd, encoding: 'utf8', windowsHide: true,
  }).trim();
  await init();
  const { checked, missing, invalid } = await checkBootGraph(commit);
  for (const [file, importer] of missing) console.error(`Missing ${file} (imported by ${importer})`);
  for (const [file, reason] of invalid) console.error(`Invalid JavaScript in ${file}: ${reason}`);
  console.log(`${commit.slice(0, 10)}: checked ${checked} browser and worker files, ${missing.size} missing, ${invalid.size} invalid`);
  process.exitCode = missing.size || invalid.size ? 1 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
