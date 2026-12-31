import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const isTest = path => /^test\/.+\.(?:test|spec)\.mjs$/.test(path);
export const physicsFiles = ['src/core/battle/battle.wasm', 'vendor/rapier3d-compat/rapier.wasm'];

/** Keep named tests independent of the code index, including when a deleted owner breaks it. */
export async function focusedTestArgs(args, cwd = root) {
  const files = new Set(), missing = [];
  let tests = new Set();
  for (const arg of args) {
    const name = posix.normalize(arg.replaceAll('\\', '/'));
    const file = name.includes('/') ? name : (await import('../lib/locate.mjs')).sourceFor(name);
    if (!/^(?:src|scripts|test|tools\/art)\/[^,]+$/.test(file) && !physicsFiles.includes(file)) {
      throw new Error('No source or test for ' + arg + '. Try npm run sf -- where ' + arg);
    }
    if (files.has(file)) continue;
    files.add(file);
    if (!existsSync(join(cwd, file))) missing.push(file);
    else if (isTest(file)) tests.add(file);
  }
  if (missing.length) {
    // own-tree restores other deletions from HEAD. Check that same tree, including staged deletes.
    const tracked = new Set(execFileSync('git', ['--literal-pathspecs', 'ls-tree', '-rz', '--name-only', 'HEAD', '--', ...missing],
      { cwd, encoding: 'utf8', windowsHide: true }).split('\0'));
    for (const file of missing) {
      if (!tracked.has(file)) throw new Error('No file on disk or in HEAD: ' + file + '. Check the path.');
    }
    if (!tests.size) throw new Error('Deleted ' + missing[0] + '. Supply a live test path alongside your deletions.');
  }
  if (!tests.size && files.size) {
    const { discoverFocusedTests } = await import('../lib/locate.mjs');
    tests = await discoverFocusedTests([...files]);
  }
  if (!tests.size) throw new Error('Usage: npm test -- <system | src/path.js | test/name.test.mjs> [...paths]');
  for (const test of tests) files.add(test);
  return ['--own=' + [...files].join(','), '--', 'node', '--import=./scripts/test-kit/register.mjs', '--test', '--test-concurrency=1', ...tests];
}
