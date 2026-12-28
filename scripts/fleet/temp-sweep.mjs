// Test copies, browser profiles and bench folders delete themselves when their run ends, but a run the
// laptop guard stops never gets that far: 3,900 were left in the temp folder by 23 Dec. The lock calls
// this after each run; `node scripts/fleet/temp-sweep.mjs` clears the whole backlog.
import { lstat, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Six random characters after a dash is Node's mkdtemp (and Playwright's); nothing else is touched.
const OURS = /^(owntree|playwright_chromiumdev_profile|playwright-artifacts|spaceface[\w .-]*|sf-(?!ws-|acp)[\w.-]*)[- ][A-Za-z0-9]{6}$/;
export function isStaleTempName(name) {
  const probe = /^SpaceFaceScratch-([1-9]\d{0,8})-[A-Za-z0-9]{6}$/.exec(name);
  if (!probe) return OURS.test(name);
  try {
    process.kill(Number(probe[1]), 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
}

export async function sweepTemp({ max = 25, olderThanMs = 12 * 3600_000, dir = tmpdir() } = {}) {
  let removed = 0;
  if (dir === tmpdir() && !process.env.CI) {
    await import('./housekeeping.mjs').then(m => m.dailyNotice()).catch(() => {});
  }
  for (const name of await readdir(dir).catch(() => [])) {
    if (removed >= max) break;
    if (!isStaleTempName(name)) continue;
    const path = join(dir, name);
    try {
      const at = await lstat(path);
      if (!at.isDirectory() || Date.now() - at.mtimeMs < olderThanMs) continue;
      await rm(path, { recursive: true, force: true }); // unlinks a junction, never follows it
      removed++;
    } catch { /* still open somewhere: the next run gets it */ }
  }
  return removed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`removed ${await sweepTemp({ max: Infinity })} old temporary folders`);
}
