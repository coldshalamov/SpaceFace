// Inventory is shallow and read-only. Only an explicit retire touches another checkout.
import { execFileSync, spawn } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const day = 86400000;
const entries = path => readdir(path).catch(e => {
  if (e.code === 'ENOENT') return [];
  throw e;
});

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
    if (!/^tmp_pack_[a-zA-Z0-9]{6}$/.test(name)) continue;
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
export async function dailyNotice(repo = root, notify = console.warn) {
  const dir = join(repo, '.devshots', 'fleet');
  const stamp = join(dir, 'housekeeping.timestamp');
  const now = Date.now();
  if (now - Number(await readFile(stamp, 'utf8').catch(() => 0)) < day) return;
  if (!(await lstat(join(repo, '.git'))).isDirectory()) return;
  const { warnings } = await inventory(repo, now);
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
  } else if (op === 'run' && cmd) process.exitCode = await scratch(cmd, args);
  else if (op === 'retire' && cmd && !args.length) await retire(root, cmd);
  else throw Error('Usage: node scripts/fleet/housekeeping.mjs [run command args... | retire path]');
}
