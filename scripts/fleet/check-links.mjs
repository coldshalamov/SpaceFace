#!/usr/bin/env node
// Does every module of a commit find what it imports? A few seconds, no game, no checkout.
//   node scripts/fleet/check-links.mjs            the last commit
//   node scripts/fleet/check-links.mjs <commit>
//   node scripts/fleet/check-links.mjs --folder   the shared folder, unsaved edits included
// A landing that takes some of a job's lines and leaves a file behind passes `node --check` and stops the
// game at the title with "does not provide an export named" (four times by 23 Dec). own-commit.sh runs this.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { init, parse } from 'es-module-lexer';
import { BatchReader } from '../lib/gitCatFileBatch.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ENTRIES = ['src/ui/bootEntry.js', 'src/main.js', 'src/core/wholeSimBrowserWorker.js',
  'src/audio/audioPcmWorker.js', 'src/render/glbPrepassWorker.js', 'src/save/saveWorkerEntry.js'];

// Take the object IDs once. Reading a "clean" path from disk is racy even
// immediately after git diff, and HEAD can advance while esbuild walks.
function commitReader(rev, cwd) {
  const tree = execFileSync('git', ['--no-lazy-fetch', 'ls-tree', '-r', '-z', rev, '--', 'src', 'assets', 'styles'],
    { cwd, maxBuffer: 1 << 28, encoding: 'utf8' });
  const blobs = new Map();
  for (const line of tree.split('\0')) {
    const tab = line.indexOf('\t');
    if (tab > 0 && /\.(?:m?js|json)$/.test(line)) blobs.set(line.slice(tab + 1), line.slice(line.lastIndexOf(' ', tab) + 1, tab));
  }
  const git = spawn('git', ['--no-lazy-fetch', 'cat-file', '--batch'], { cwd, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const paths = [], waiting = [];
  const reader = new BatchReader(paths);
  let failure;
  function fail(error) {
    failure ??= error;
    for (const entry of waiting.splice(0)) entry.reject(failure);
  }
  const closed = new Promise(resolve => git.once('close', code => {
    if (code || waiting.length) fail(new Error('git cat-file closed before the import graph was read'));
    resolve();
  }));
  git.on('error', fail);
  git.stdin.on('error', fail);
  git.stdout.on('data', chunk => {
    try {
      for (const body of reader.push(chunk)) {
        const item = waiting.shift();
        if (body === null) item.reject(new Error('Missing local Git blob for ' + item.path));
        else item.resolve(body.toString('utf8'));
      }
    } catch (error) {
      fail(error);
      git.stdin.end();
    }
  });
  return {
    has: path => blobs.has(path),
    read: path => new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      paths.push(path);
      waiting.push({ resolve, reject, path });
      git.stdin.write(blobs.get(path) + '\n');
    }),
    async close() {
      git.stdin.end();
      await closed;
      if (failure) throw failure;
      reader.finish();
    },
  };
}

function folderReader(cwd) {
  return { has: (path) => existsSync(join(cwd, path)), read: async (path) => readFileSync(join(cwd, path), 'utf8'), close() {} };
}

// Only what a module asks for and what it offers, on the lines it stands on. Handing esbuild the whole
// game cost 3.5 GB after every commit, on a laptop where six builders commit.
function doors(source, path) {
  let imports, exports;
  try { [imports, exports] = parse(source, path); } catch { return source; }
  let text = '', at = 0;
  const skip = to => { text += source.slice(at, to).replace(/[^\n]+/g, ''); };
  for (const i of imports) {
    if (!i.specifier || i.importStart < at) continue;
    skip(i.importStart);
    text += (i.type === 'dynamic' ? `import(${JSON.stringify(i.specifier)})` : source.slice(i.importStart, i.importEnd)) + ';';
    at = i.importEnd;
  }
  skip(source.length);
  const own = exports.filter(e => !imports.some(i => i.importStart === e.exportStart)).map(e => `export { own$ as ${JSON.stringify(e.name)} };`);
  return `${text}\nconst own$ = 0;${own.join('')}`;
}

/** @returns {Promise<string[]>} one line for each import that finds nothing; empty when the game links. */
export async function brokenLinks({ rev = 'HEAD', folder = false, cwd = ROOT, entries = ENTRIES } = {}) {
  const { build } = await import('esbuild');
  await init();
  const files = folder ? folderReader(cwd) : commitReader(rev, cwd);
  const plugin = { name: 'commit', setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path, importer, kind }) => {
      if (kind === 'entry-point') return { path: posix.normalize(path), namespace: 'tree' };
      if (!/^\.{0,2}\//.test(path)) return { path, external: true };
      const at = posix.normalize(posix.join(posix.dirname(importer), path)).replace(/[?#].*$/, '');
      if (!/\.(?:m?js|json)$/.test(at) || at.startsWith('vendor/')) return { path, external: true };
      return files.has(at) ? { path: at, namespace: 'tree' } : { errors: [{ text: `${path} is not there` }] };
    });
    b.onLoad({ filter: /.*/, namespace: 'tree' }, async ({ path }) => (
      path.endsWith('.json') ? { contents: '{}', loader: 'json' } : { contents: doors(await files.read(path), path), loader: 'js' }));
  } };
  try {
    // The unbundled game prefetches these strings. A moved file no longer
    // has an import for esbuild to visit, but still produces a startup 404.
    const list = 'src/ui/gameGraphModules.js';
    const missing = [];
    if (files.has(list)) {
      const source = await files.read(list);
      for (const [, path] of source.matchAll(/^\s*"([^"]+\.js)",?\s*$/gm)) {
        const target = posix.join(posix.dirname(list), path);
        if (!files.has(target)) missing.push(`${list}  prefetch target ${target} is missing. Run node scripts/fresh.mjs --head --write --only=game-graph,modulepreload`);
      }
    }
    await build({ entryPoints: entries.filter(files.has), bundle: true, write: false, outdir: 'out', format: 'esm',
      logLevel: 'silent', logLimit: 0, plugins: [plugin] });
    return missing;
  } catch (error) {
    if (!error.errors?.length) throw error;
    return [...new Set(error.errors.map((e) => `${e.location ? `${e.location.file.replace(/^tree:/, '')}:${e.location.line}  ` : ''}${e.text.replace(/tree:/g, '')}`))];
  } finally {
    await files.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = process.argv[2];
  const folder = arg === '--folder';
  const broken = await brokenLinks({ folder, rev: folder ? undefined : arg || 'HEAD' });
  const what = folder ? 'The shared folder' : `Commit ${arg || 'HEAD'}`;
  if (broken.length) {
    console.error(`${what} will not start: ${broken.length} import${broken.length > 1 ? 's find' : ' finds'} nothing.\n${broken.slice(0, 12).map((b) => '  ' + b).join('\n')}`);
    process.exitCode = 1;
  } else console.log(`${what} links.`);
}
