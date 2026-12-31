// own-tree: run a command against HEAD (or --base=<commit>) plus only YOUR edits.
//   node scripts/test-kit/own-tree.mjs [--base=<commit>] --own=<path>[,<path>...] -- <command> [args...]
// Every tracked file that is modified or deleted in the working tree and not listed in --own is served to
// Node's module loader at its HEAD content (a trailing "/" in --own means a whole folder). Your own files and
// clean files normally load from disk. The Battle build can change during any launch, so even a short
// run pins the binary, its data layout and the verifier. Long replay runs also pin other clean src modules
// after the initial diff. Use --snapshot-src for other long tests. The selected Git objects go to
// a temp dir that is removed when the command exits. The hook is passed through NODE_OPTIONS, so child
// processes (node --test workers, check:sim children, behaviour-lock jobs) inherit it. It composes with
// scripts/test-kit/register.mjs (the vendored-three resolve hook): both may be registered.
// Besides modules, pin the two physics binaries and the hull census read by Node. The census shapes every hull:
// another builder's open copy once made a test pass here and fail on GitHub. Other direct reads (fixtures,
// goldens, source-text tests) and staged brand-new files still see the working tree.
// To test a native rebuild, list the changed .wasm, layout and physicsModules.js together.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { inheritedOwnerHoldsLock } from '../lib/gameLockOwnership.mjs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { focusedTestArgs, physicsFiles } from './focused.mjs';

const here = dirname(fileURLToPath(import.meta.url));

let argv = process.argv.slice(2);
if (argv[0] === '--focused') {
  try {
    const verbose = argv.includes('--verbose');
    argv = await focusedTestArgs(argv.slice(1).filter(arg => arg !== '--verbose'));
    if (!verbose) argv.splice(argv.indexOf('--test'), 0, '--test-reporter=./scripts/test-kit/brief.mjs');
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
const sep = argv.indexOf('--');
if (sep < 0 || sep === argv.length - 1) {
  console.error('usage: node scripts/test-kit/own-tree.mjs [--base=<commit>] --own=<path>[,<path>...] -- <command> [args...]');
  process.exit(2);
}
// Put the overlay builder, test runner and every fork in one bounded Windows
// job before reading any blobs. A nested invocation already inherits that job.
if (process.platform === 'win32' && !process.env.SPACEFACE_TEST_JOB && !inheritedOwnerHoldsLock()) {
  process.argv = [process.execPath, join(here, '../fleet/game-lock.mjs'), 'run', '--',
    process.execPath, fileURLToPath(import.meta.url), ...argv];
  await import('../fleet/game-lock.mjs');
} else {
  await runOverlay();
}

async function runOverlay() {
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

// Machine safety (owner 12-13): take a shared heavy-work slot (bounded concurrency, staggered starts, a free-RAM floor)
// and give every child a heap ceiling, so several agents testing at once cannot crash the laptop.
const { acquireHeavySlot, withHeapCap } = await import(pathToFileURL(join(here, '..', 'fleet', 'host-slots.mjs')).href);
await acquireHeavySlot('own-tree:' + cmd.slice(0, 3).join(' ').slice(0, 80));

const root = String(git(['rev-parse', '--show-toplevel'])).trim();

// Compare directly with a single immutable commit. --no-renames returns a
// renamed-away path as a deletion. A new path has no earlier module to serve.
const requested = opts.find(o => o.startsWith('--base='))?.slice(7) || 'HEAD';
const base = String(git(['rev-parse', '--verify', '--end-of-options', requested + '^{commit}'])).trim();
const changed = git(['diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', '--diff-filter=MDT', base, '--',
  ':(icase)*.js', ':(icase)*.mjs', ':(icase)*.cjs', ':(icase)*.json', ...physicsFiles]);
const paths = new Set(String(changed).split('\0'));
// A fast rebuild can land between the initial diff, the import of the
// registry, and the first combat step. Read the three build outputs from
// the same revision even if they were all clean when the test started.
paths.add('src/core/battle/battle.wasm');
paths.add('src/core/battle/battleLayout.js');
paths.add('src/core/physicsModules.js');
// Each replay starts new processes. An initially clean import can acquire a new dependency
// between two launches. Serve the same packed sources to every child in a replay batch.
if (opts.includes('--snapshot-src') || cmd.some(s => s === 'check:sim' || /(?:^|[\\/])behaviour-lock\.mjs$/.test(s))) {
  for (const file of physicsFiles) paths.add(file);
  for (const p of String(git(['ls-tree', '-r', '-z', '--name-only', base, '--', 'src/'])).split('\0')) {
    if (/\.(?:[mc]?js|json)$/i.test(p)) paths.add(p);
  }
}
const wanted = [...paths].filter(p => p && !isOwn(p));

// One git cat-file --batch for all base blobs.
const served = [], pinned = [];
const tmp = mkdtempSync(join(tmpdir(), 'owntree-'));
const cleanup = () => { try { rmSync(tmp, { recursive: true, force: true }); } catch {} };
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); process.exit(130); });

if (wanted.length) {
  const out = git(['cat-file', '--batch', '-z'], wanted.map((p) => base + ':' + p).join('\0') + '\0');
  // The Git batch is already a packed collection. Avoid hundreds of creates, stats
  // and deletes on Windows, and avoid copying unrelated modules into each child.
  writeFileSync(join(tmp, 'sources'), out);
  let pos = 0;
  for (const p of wanted) {
    const nl = out.indexOf(10, pos);
    const header = out.toString('utf8', pos, nl);
    pos = nl + 1;
    if (header.endsWith(' missing')) continue;
    const size = Number(header.split(' ')[2]);
    if (!Number.isSafeInteger(size) || size < 0 || pos + size >= out.length) throw new Error('Invalid Git object for ' + p);
    const census = p === 'src/data/modelTruthCensus.json'; // Read from disk by modelTruth.js, imported by others.
    if (physicsFiles.includes(p) || census) {
      // Keep binary bytes out of the JS loader. Each test process can read the
      // same temp file, without touching the checkout or rewriting a digest.
      const file = join(tmp, basename(p));
      writeFileSync(file, out.subarray(pos, pos + size));
      pinned.push([join(root, p), file]);
    }
    if (!physicsFiles.includes(p)) served.push([p, pos, size]);
    pos += size + 1;
  }
}
writeFileSync(join(tmp, 'files.json'), JSON.stringify(served));
const count = served.length + pinned.filter(([source]) => !source.endsWith('.json')).length;
console.log(`own-tree: serving ${count} files at ${requested} (${base.slice(0, 11)}), own: ${own.length > 5 ? own.length + ' paths' : own.join(', ') || '(none)'}`);

const importFlag = count ? '--import=' + pathToFileURL(join(here, 'ownTreeRegister.mjs')).href : '';
const env = {
  ...process.env,
  SPACEFACE_HEAVY_SLOT: '1',
  OWNTREE_DIR: tmp.split('\\').join('/'),
  OWNTREE_ROOT: root.split('\\').join('/'),
  OWNTREE_PHYSICS: pinned.length ? JSON.stringify(pinned) : '',
  NODE_OPTIONS: withHeapCap(((process.env.NODE_OPTIONS || '') + ' ' + importFlag).trim()),
};
// Node is the common case. Pass its arguments literally, including spaces and test regexes.
const node = /^(?:node|node\.exe)$/i.test(cmd[0]);
const shell = !node && process.platform === 'win32';
const quote = a => /[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a;
const child = shell
  ? spawn(cmd.map(quote).join(' '), { stdio: 'inherit', env, shell: true })
  : spawn(node ? process.execPath : cmd[0], cmd.slice(1), { stdio: 'inherit', env });
child.on('exit', (code, signal) => {
  cleanup();
  process.exit(code ?? (signal ? 1 : 0));
});
}
