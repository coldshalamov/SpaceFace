// own-tree: run a command so it sees HEAD plus only YOUR edits.
//   node scripts/test-kit/own-tree.mjs --own=<path>[,<path>...] -- <command> [args...]
// Every tracked file that is modified or deleted in the working tree and not listed in --own is served to
// Node's module loader at its HEAD content (a trailing "/" in --own means a whole folder). Your own files and
// every clean file load from disk as usual. No worktree, no repo copy: only the dirty files' HEAD text goes to
// a temp dir that is removed when the command exits. The hook is passed through NODE_OPTIONS, so child
// processes (node --test workers, check:sim children, behaviour-lock jobs) inherit it. It composes with
// scripts/test-kit/register.mjs (the vendored-three resolve hook): both may be registered.
// Limitations: only module loads (.mjs/.js as ESM, .cjs, .json imports) are redirected. A file read with
// fs.readFileSync (fixtures, goldens, source-text tests) still reads the working tree. Other agents' staged
// brand-new files (not at HEAD) stay on disk. Only .js/.mjs/.cjs/.json files are served.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MODULE_EXT = /\.(mjs|js|cjs|json)$/i;

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
if (sep < 0 || sep === argv.length - 1) {
  console.error('usage: node scripts/test-kit/own-tree.mjs --own=<path>[,<path>...] -- <command> [args...]');
  process.exit(2);
}
const opts = argv.slice(0, sep);
const cmd = argv.slice(sep + 1);
let ownArg = '';
for (const o of opts) if (o.startsWith('--own=')) ownArg = o.slice(6);
const normPath = (p) => p.trim().split('\\').join('/').replace(/^\.\//, '').toLowerCase();
const own = ownArg.split(',').map(normPath).filter(Boolean);
const isOwn = (rel) => {
  const r = rel.toLowerCase();
  return own.some((o) => (o.endsWith('/') ? r.startsWith(o) : r === o));
};

function git(args, input) {
  const r = spawnSync('git', args, { input, maxBuffer: 1 << 30, cwd: process.cwd() });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ' failed: ' + String(r.stderr));
  return r.stdout;
}

const root = String(git(['rev-parse', '--show-toplevel'])).trim();

// Dirty tracked paths (modified, deleted, renamed-away) from porcelain v1 -z.
const status = String(git(['status', '--porcelain=v1', '-z', '--untracked-files=no'])).split('\0');
const dirty = new Set();
for (let i = 0; i < status.length; i++) {
  const e = status[i];
  if (e.length < 4) continue;
  const x = e[0];
  const y = e[1];
  const path = e.slice(3);
  if (x === 'R' || x === 'C') {
    const old = status[++i]; // the entry after a rename/copy is the source path
    if (x === 'R' && old) dirty.add(old);
  }
  if (x === 'A' && y !== 'D') continue; // staged add: not at HEAD
  dirty.add(path);
}
const wanted = [...dirty].filter((p) => MODULE_EXT.test(p) && !isOwn(p));

// One git cat-file --batch for all HEAD blobs.
const served = [];
const tmp = mkdtempSync(join(tmpdir(), 'owntree-'));
const cleanup = () => { try { rmSync(tmp, { recursive: true, force: true }); } catch {} };
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); process.exit(130); });

if (wanted.length) {
  const out = git(['cat-file', '--batch'], wanted.map((p) => 'HEAD:' + p).join('\n') + '\n');
  let pos = 0;
  for (const p of wanted) {
    const nl = out.indexOf(10, pos);
    const header = out.toString('utf8', pos, nl);
    pos = nl + 1;
    if (header.endsWith(' missing')) continue;
    const size = Number(header.split(' ')[2]);
    const body = out.subarray(pos, pos + size);
    pos += size + 1;
    const dest = join(tmp, 'tree', p);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, body);
    served.push(p);
  }
}
writeFileSync(join(tmp, 'files.json'), JSON.stringify(served));
console.log(`own-tree: serving ${served.length} files at HEAD (others' edits), own: ${own.join(', ') || '(none)'}`);

const importFlag = '--import=' + pathToFileURL(join(here, 'ownTreeRegister.mjs')).href;
const env = {
  ...process.env,
  OWNTREE_DIR: tmp.split('\\').join('/'),
  OWNTREE_ROOT: root.split('\\').join('/'),
  NODE_OPTIONS: ((process.env.NODE_OPTIONS || '') + ' ' + importFlag).trim(),
};
const q = (a) => (/[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a);
const child = spawn(q(cmd[0]), cmd.slice(1).map(q), { stdio: 'inherit', env, shell: true });
child.on('exit', (code, signal) => {
  cleanup();
  process.exit(code ?? (signal ? 1 : 0));
});
