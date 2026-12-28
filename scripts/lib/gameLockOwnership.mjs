import { readFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// A committed export runs its own verifier, but must contend with boots in the
// checkout. Keep the actual path (Windows scratch cleanup rejects junctions).
const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const staging = dirname(root);
const exported = basename(root) === 'source' && /^\.rc-[a-f0-9]{12}-[\w-]+$/.test(basename(staging))
  && basename(dirname(staging)) === 'build';
// A linked worktree shares the laptop with its main checkout, so it queues on that checkout's lock.
export function mainCheckoutOf(dir) {
  let link;
  try { link = readFileSync(join(dir, '.git'), 'utf8'); } catch { return dir; } // a folder there means this is the main one
  const gitDir = /^gitdir:\s*(.+?)[\\/]worktrees[\\/][^\\/\r\n]+\s*$/.exec(link)?.[1];
  return gitDir && basename(gitDir) === '.git' ? dirname(resolve(dir, gitDir)) : dir;
}
export const GAME_LOCK_DIR = join(exported ? dirname(dirname(staging)) : mainCheckoutOf(root), '.devshots', 'fleet');
export const GAME_LOCK_PATH = join(GAME_LOCK_DIR, 'game.lock');
export const GAME_LOCK_OWNER_ENV = 'SPACEFACE_GAME_LOCK_OWNER';
const windows = process.platform === 'win32';
// Allow for boot-clock rounding when Windows has recycled a recorded process ID.
const beforeBootMs = windows ? Date.now() - uptime() * 1000 - 10_000 : -Infinity;

function alive(pid) {
  if (!Number.isInteger(pid) || pid < 1 || pid > 0x7fffffff) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}

export function readClaim(path) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let owner = null;
  try { owner = JSON.parse(text); } catch { /* malformed legacy lock */ }
  return { text, owner };
}

export function readLock() {
  try { return readClaim(GAME_LOCK_PATH)?.owner ?? null; } catch { return null; }
}

export function stale(owner) {
  return !owner || !Number.isFinite(owner.at) || owner.at < beforeBootMs || !alive(owner.pid);
}

export function samePath(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = resolve(a), right = resolve(b);
  return windows ? left.toLowerCase() === right.toLowerCase() : left === right;
}

// A stale inherited environment cannot claim the next holder's lock.
export function inheritedOwnerHoldsLock() {
  let inherited;
  try { inherited = JSON.parse(process.env[GAME_LOCK_OWNER_ENV] || 'null'); } catch { return false; }
  if (!inherited || !samePath(inherited.path, GAME_LOCK_PATH)) return false;
  const current = readLock();
  return !stale(current) && inherited.pid === current.pid && inherited.at === current.at;
}

export function requireGameLock(command) {
  if (inheritedOwnerHoldsLock()) return;
  console.error(`[game-lock] This probe requires an active game-lock. Run ${command}`);
  process.exit(2);
}
