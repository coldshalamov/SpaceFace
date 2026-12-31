// Everything here only looks and reports. Only an explicit retire removes a checkout.
import { execFileSync, spawn } from 'node:child_process';
import { lstatSync, readdirSync } from 'node:fs';
import { access, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const day = 86400000;
const entries = path => readdir(path).catch(e => {
  if (e.code === 'ENOENT') return [];
  throw e;
});

const has = (...path) => access(join(...path)).then(() => true, () => false);
const gib = bytes => `${(bytes / 2 ** 30).toFixed(1)} GiB`;

// Agents name their copies by hand, so a copy of the game is known by what is in it, never by its name.
export async function isGameCopy(dir) {
  for (const at of [dir, ...['work', 'tree', 'base', 'mirror'].map(name => join(dir, name))]) {
    if (await has(at, 'src', 'systems') || await has(at, 'assets', 'ships') || await has(at, '.devshots')) return true;
    if (/"name":\s*"spaceface"/.test(await readFile(join(at, 'package.json'), 'utf8').catch(() => ''))) return true;
  }
  return false;
}

// Adds up files without following links, and stops at the cap: a pile past it needs no exact figure.
// Plain synchronous reads: these folders hold a million small files, and a promise for each took minutes.
export function weigh(dir, cap = Infinity, deadline = Infinity) {
  let bytes = 0;
  const todo = [dir];
  while (todo.length) {
    if (bytes > cap || Date.now() > deadline) return { bytes, whole: false };
    const at = todo.pop();
    let entries = [];
    try { entries = readdirSync(at, { withFileTypes: true }); } catch { /* closed to us, or just removed */ }
    for (const e of entries) {
      if (e.isDirectory()) todo.push(join(at, e.name));
      else if (e.isFile()) bytes += lstatSync(join(at, e.name), { throwIfNoEntry: false })?.size ?? 0;
    }
  }
  return { bytes, whole: true };
}

// The places that filled the drive in December: copies of the game in the temp folder, copies in
// folders beside the checkout, and raw recordings in .devshots. Each pile gets its own time, so one
// huge folder cannot hide the rest.
export async function piles(repo, { temp = tmpdir(), cap = Infinity, eachMs = Infinity } = {}) {
  const folders = async at => (await readdir(at, { withFileTypes: true }).catch(() => []))
    .filter(e => e.isDirectory()).map(e => join(at, e.name));
  const copies = [];
  for (const path of await folders(temp)) if (await isGameCopy(path)) copies.push(path);
  const beside = (await folders(dirname(repo))).filter(path => basename(path).startsWith(basename(repo) + '-'));
  const found = [];
  for (const [kind, paths] of Object.entries({ copy: copies, beside, recording: await folders(join(repo, '.devshots')) })) {
    for (const path of paths) found.push({ kind, path, ...weigh(path, cap, Date.now() + eachMs) });
  }
  return found.sort((a, b) => b.bytes - a.bytes);
}

const size = p => `${p.whole ? '' : 'over '}${gib(p.bytes)}`;

export async function inventory(repo, now = Date.now()) {
  let git = join(repo, '.git');
  if ((await lstat(git)).isFile()) {
    git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: repo, encoding: 'utf8', windowsHide: true }).trim();
  }
  const packs = join(git, 'objects', 'pack');
  const worktrees = await entries(join(git, 'worktrees'));
  const warnings = [];
  let bytes = 0, count = 0;
  for (const name of await entries(packs)) {
    if (!/^(?:tmp_pack_[a-zA-Z0-9]{6}|\.tmp-\d+-pack-[0-9a-f]+\.pack)$/.test(name)) continue;
    const file = await lstat(join(packs, name)).catch(() => null);
    if (file?.isFile() && now - file.mtimeMs > day / 2) {
      bytes += file.size;
      count++;
    }
  }
  if (count) warnings.push(`${count} temporary Git packs older than 12h (${(bytes / 2 ** 30).toFixed(2)} GiB). Check for interrupted Git jobs.`);
  if (worktrees.length > 3) warnings.push(`${worktrees.length} extra checkouts. Review finished jobs with git worktree list.`);
  const copies = await entries(join(repo, '.dev', 'pr-expansion', 'work'));
  if (copies.length) warnings.push(`${copies.length} PR scratch entries inside the checkout.`);
  return { worktrees, warnings };
}

// Git for Windows can recurse into a node_modules junction during worktree
// removal and empty the shared installation. Unlink just the junction first.
export async function retire(repo, path) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true });
  const tree = await realpath(path);
  const linked = git('worktree', 'list', '--porcelain', '-z').split('\0\0').slice(1);
  const entry = linked.find(row => row.startsWith('worktree ') && !relative(tree, row.split('\0')[0].slice(9)));
  if (!entry || /\0(?:locked|prunable)\b/.test(entry) || !relative(tree, await realpath(repo))) {
    throw Error('Expected another unlocked linked checkout of this repository');
  }
  if (git('-C', tree, 'status', '--porcelain', '--untracked-files=normal')) throw Error('Checkout has unsaved changes');
  const deps = join(tree, 'node_modules');
  const link = await lstat(deps).catch(err => {
    if (err.code !== 'ENOENT') throw err;
  });
  if (link?.isSymbolicLink()) await unlink(deps);
  git('worktree', 'remove', '--', tree);
}

// Called after the game lock releases. One small timestamp read on later runs.
export async function dailyNotice(repo = root, notify = console.warn, { temp = tmpdir(), eachMs = 4000 } = {}) {
  const dir = join(repo, '.devshots', 'fleet');
  const stamp = join(dir, 'housekeeping.timestamp');
  const now = Date.now();
  if (now - Number(await readFile(stamp, 'utf8').catch(() => 0)) < day) return;
  if (!(await lstat(join(repo, '.git'))).isDirectory()) return;
  const { warnings } = await inventory(repo, now);
  const heavy = (await piles(repo, { temp, cap: 2 ** 31, eachMs })).filter(p => p.bytes > 2 ** 31 || !p.whole);
  if (heavy.length) warnings.push(`Large leftovers: ${heavy.map(p => `${p.path} (${size(p)})`).join(', ')}. Remove any you made.`);
  await mkdir(dir, { recursive: true });
  await writeFile(stamp, String(now));
  if (warnings.length) notify('[spaceface] ' + warnings.join(' '));
}

// Each child owns one disposable output directory. Copy keepers out before exit.
export async function scratch(command, args) {
  const dir = await mkdtemp(join(tmpdir(), `SpaceFaceScratch-${process.pid}-`));
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        stdio: 'inherit', windowsHide: true, env: { ...process.env, SF_SCRATCH: dir },
      });
      child.once('error', reject);
      child.once('close', code => resolve(code ?? 1));
    });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [op, cmd, ...args] = process.argv.slice(2);
  if (!op) {
    const { worktrees, warnings } = await inventory(root);
    console.log('Linked checkouts:', worktrees.join(', ') || 'none');
    for (const warning of warnings) console.log(warning);
    const found = await piles(root, { cap: 20 * 2 ** 30, eachMs: 15_000 });
    for (const [kind, label] of Object.entries({
      copy: 'Copies of the game in the temp folder', beside: 'Folders beside the checkout', recording: 'Recordings in .devshots',
    })) {
      const rows = found.filter(p => p.kind === kind);
      console.log(`${label}: ${size({ bytes: rows.reduce((sum, p) => sum + p.bytes, 0), whole: rows.every(p => p.whole) })} in ${rows.length}`);
      for (const p of rows.slice(0, 8)) if (p.bytes > 2 ** 28 || !p.whole) console.log(`  ${size(p)}  ${p.path}`);
    }
  } else if (op === 'run' && cmd) process.exitCode = await scratch(cmd, args);
  else if (op === 'retire' && cmd && !args.length) await retire(root, cmd);
  else throw Error('Usage: node scripts/fleet/housekeeping.mjs [run command args... | retire path]');
}
