import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GAME_LOCK_OWNER_ENV } from '../scripts/lib/gameLockOwnership.mjs';

test('playable acquires the game lock before loading Playwright and reuses an inherited lock', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'spaceface-playable-lock-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scripts = join(root, 'scripts');
  const lib = join(scripts, 'lib');
  const fleet = join(scripts, 'fleet');
  mkdirSync(lib, { recursive: true });
  mkdirSync(fleet);
  const lockDir = join(root, '.devshots', 'fleet');
  mkdirSync(lockDir, { recursive: true });
  const lockPath = join(lockDir, 'game.lock');
  const script = join(scripts, 'check-game-playable.mjs');
  for (const path of [
    'check-game-playable.mjs', 'lib/gameLockOwnership.mjs', 'lib/titleRoute.mjs',
    'lib/electronTestIsolation.mjs', 'lib/electronLaunchProtocol.cjs', 'lib/quietLaunch.mjs',
    'lib/playwrightCspPolling.mjs', 'lib/browser-issues.mjs',
    'lib/glDrawErrorObserver.mjs', 'lib/playerWebRoot.mjs',
  ]) {
    copyFileSync(new URL(`../scripts/${path}`, import.meta.url), join(scripts, path));
  }
  // check-game-playable imports probeSaves (a src/save-backed module) for its save
  // routes; the lock fixture never reaches them, so stub the module like load-playwright
  // below instead of copying the save store tree into the temp root.
  writeFileSync(join(lib, 'probeSaves.mjs'), `
    export function probeStore() { throw new Error('probeSaves stub: no save store in the lock fixture'); }
    export function playerStore() { throw new Error('probeSaves stub: no save store in the lock fixture'); }
    export async function copyCampaigns() { throw new Error('probeSaves stub: no save store in the lock fixture'); }
  `);
  writeFileSync(join(lib, 'load-playwright.mjs'), `
    import { inheritedOwnerHoldsLock } from './gameLockOwnership.mjs';
    export function loadPlaywright() {
      console.log(JSON.stringify({
        holding: inheritedOwnerHoldsLock(),
        via: process.env.FIXTURE_GAME_LOCK,
        args: process.argv.slice(2),
      }));
      process.exit(27);
    }
  `);
  writeFileSync(join(fleet, 'game-lock.mjs'), `
    import assert from 'node:assert/strict';
    import { spawnSync } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { GAME_LOCK_PATH, GAME_LOCK_OWNER_ENV } from '../lib/gameLockOwnership.mjs';
    assert.deepEqual(process.argv.slice(2, 5), ['run', '--', 'node']);
    const owner = { pid: process.pid, at: Date.now(), path: GAME_LOCK_PATH };
    writeFileSync(GAME_LOCK_PATH, JSON.stringify(owner));
    const child = spawnSync(process.execPath, process.argv.slice(5), {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, FIXTURE_GAME_LOCK: 'acquired', [GAME_LOCK_OWNER_ENV]: JSON.stringify(owner) },
    });
    process.exit(child.status ?? 1);
  `);

  const help = spawnSync(process.execPath, [script, '--help'], {
    cwd: root, encoding: 'utf8', timeout: 5_000, windowsHide: true,
  });
  assert.ifError(help.error);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /^Usage: node scripts\/check-game-playable\.mjs/);
  assert.equal(existsSync(lockPath), false, 'help must return before acquiring the game lock');

  const args = ['--electron', '--real-saves', '--slot', 'a slot "quoted"', '--verbose'];
  const run = (owner, via) => {
    const env = { ...process.env, FIXTURE_GAME_LOCK: via };
    delete env[GAME_LOCK_OWNER_ENV];
    if (owner) env[GAME_LOCK_OWNER_ENV] = JSON.stringify(owner);
    const result = spawnSync(process.execPath, [script, ...args], {
      env, cwd: root, encoding: 'utf8', timeout: 30_000, windowsHide: true,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 27, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.deepEqual(run(null, 'direct'), { holding: true, via: 'acquired', args });

  const owner = { pid: process.pid, at: Date.now(), path: lockPath };
  writeFileSync(lockPath, JSON.stringify(owner));
  assert.deepEqual(run(owner, 'inherited'), { holding: true, via: 'inherited', args });
  assert.deepEqual(run({ ...owner, at: owner.at - 1 }, 'stale'), {
    holding: true, via: 'acquired', args,
  });
});
