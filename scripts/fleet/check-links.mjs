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

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ENTRIES = ['src/ui/bootEntry.js', 'src/main.js', 'src/core/wholeSimBrowserWorker.js',
  'src/audio/audioPcmWorker.js', 'src/render/glbPrepassWorker.js', 'src/save/saveWorkerEntry.js'];

/** The commit's files. What the shared folder holds unchanged is read from disk, because this repository's
 *  thousands of packs make git slow; one `git cat-file --batch` reads the rest. */
function commitReader(rev, cwd) {
  const names = new Set(execFileSync('git', ['ls-tree', '-r', '--name-only', '-z', rev, '--', 'src', 'assets', 'styles'],
    { cwd, maxBuffer: 1 << 28 }).toString('utf8').split('\0').filter(Boolean));
  const edited = new Set(execFileSync('git', ['diff', '--name-only', '-z', rev, '--', 'src', 'assets', 'styles'],
    { cwd, maxBuffer: 1 << 28 }).toString('utf8').split('\0'));
  const git = spawn('git', ['cat-file', '--batch'], { cwd, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const waiting = [];
  let held = Buffer.alloc(0);
  git.stdout.on('data', (chunk) => {
    held = held.length ? Buffer.concat([held, chunk]) : chunk;
    for (;;) {
      const eol = held.indexOf(10);
      if (eol < 0 || !waiting.length) return;
      const size = Number(held.toString('latin1', 0, eol).split(' ')[2]);
      if (held.length < eol + 1 + size + 1) return;
      waiting.shift()(held.toString('utf8', eol + 1, eol + 1 + size));
      held = held.subarray(eol + 1 + size + 1);
    }
  });
  return {
    has: (path) => names.has(path),
    read: (path) => (edited.has(path)
      ? new Promise((done) => { waiting.push(done); git.stdin.write(`${rev}:${path}\n`); })
      : readFileSync(join(cwd, path), 'utf8')),
    close: () => new Promise((done) => { git.once('close', done); git.stdin.end(); }),
  };
}

function folderReader(cwd) {
  return { has: (path) => existsSync(join(cwd, path)), read: async (path) => readFileSync(join(cwd, path), 'utf8'), close() {} };
}

/** @returns {Promise<string[]>} one line for each import that finds nothing; empty when the game links. */
export async function brokenLinks({ rev = 'HEAD', folder = false, cwd = ROOT, entries = ENTRIES } = {}) {
  const { build } = await import('esbuild');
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
      { contents: await files.read(path), loader: path.endsWith('.json') ? 'json' : 'js' }));
  } };
  try {
    await build({ entryPoints: entries.filter(files.has), bundle: true, write: false, outdir: 'out', format: 'esm',
      logLevel: 'silent', logLimit: 0, plugins: [plugin] });
    return [];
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
