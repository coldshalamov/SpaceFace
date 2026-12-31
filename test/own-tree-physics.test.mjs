// Exercise the actual launcher with a tiny Git repo. Never move the live physics assets.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { focusedTestArgs } from '../scripts/test-kit/focused.mjs';

const launcher = fileURLToPath(new URL('../scripts/test-kit/own-tree.mjs', import.meta.url));
const register = new URL('../scripts/test-kit/register.mjs', import.meta.url).href;
const registry = 'src/core/physicsModules.js';
const battle = 'src/core/battle/battle.wasm';
const rapier = 'vendor/rapier3d-compat/rapier.wasm';
const probe = 'test/native.test.mjs';
// A valid module with one custom section. The last byte distinguishes the builds.
const wasm = n => Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, 3, 1, 120, n]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'owntree physics-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // Start an independent test worker inside the same bounded job.
  const options = { cwd, env, encoding: 'utf8', windowsHide: true };
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], options);
  const write = (file, bytes) => writeFileSync(join(cwd, file), bytes);
  // Keep the real compiler and digest verifier intact. Only the test manifest
  // names the miniature modules instead of the shipping binaries.
  const pin = n => write(registry, `
    import { PHYSICS_ASSETS as assets } from './loader.js';
    export { compilePhysicsAsset } from './loader.js';
    export const PHYSICS_ASSETS = {
      battle: { ...assets.battle, sha256: '${sha(wasm(n))}' },
      rapier: { ...assets.rapier, sha256: '${sha(wasm(2))}' }
    };`);
  for (const dir of ['test', 'src/core/battle', 'src/runtime', 'vendor/rapier3d-compat']) mkdirSync(join(cwd, dir), { recursive: true });
  write('package.json', '{"type":"module"}');
  copyFileSync(new URL('../src/core/physicsModules.js', import.meta.url), join(cwd, 'src/core/loader.js'));
  write('src/runtime/bootFetch.js', 'export function fetchBootBytes() { throw Error("unexpected fetch"); }');
  write(battle, wasm(1));
  write(rapier, wasm(2));
  write('battle.wasm', wasm(4)); // Same basename, independent of the game.
  pin(1);
  git('init', '-q');
  git('add', '--', battle, rapier, registry);
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=none',
    'commit', '--no-gpg-sign', '-qm', 'two native modules', '--', battle, rapier, registry);
  // Production goes through getBuiltinModule().promises, the native battle tests through
  // readFileSync. Both must see the same bytes. The published asset path and hash stay intact.
  write(probe, `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { readFile } from 'node:fs/promises';
    import { PHYSICS_ASSETS, compilePhysicsAsset } from '../src/core/physicsModules.js';
    if (process.argv[2] || process.env.CHANGE_BATTLE_AFTER_IMPORT) writeFileSync(PHYSICS_ASSETS.battle.source, 'late edit');
    const results = [];
    for (const asset of [PHYSICS_ASSETS.battle, PHYSICS_ASSETS.rapier]) {
      let mark;
      try {
        const compiled = await compilePhysicsAsset(asset);
        mark = new Uint8Array(WebAssembly.Module.customSections(compiled, 'x')[0])[0];
      } catch (e) { mark = e.message; }
      const bytes = readFileSync(new URL(asset.source, new URL('../', import.meta.url)));
      results.push([asset.source, mark, bytes.at(-1), (await readFile(asset.source)).at(-1)]);
    }
    if (readFileSync('battle.wasm').at(-1) !== 4) throw Error('wrong file intercepted');
    console.log('native-results', JSON.stringify(results));`);
  const run = (own = '', snapshot = false, lateEdit = false) => {
    // Run an isolated test subprocess on the ordinary path, then exercise a
    // direct command (including late changes on disk) for the replay path.
    const output = execFileSync(process.execPath, [launcher, '--own=' + own, ...(snapshot ? ['--snapshot-src'] : []),
      '--', 'node', '--import=' + register, ...(snapshot ? [probe, 'mutate'] : ['--test', probe])],
      lateEdit ? { ...options, env: { ...env, CHANGE_BATTLE_AFTER_IMPORT: '1' } } : options);
    return JSON.parse(output.match(/native-results (.+)/)[1]);
  };
  return { cwd, run, pin, write, git };
}

const committed = [[battle, 1, 1, 1], [rapier, 2, 2, 2]];

test('ordinary tests isolate native edits including a staged binary and a missing file', t => {
  const { cwd, write, git, run } = fixture(t);
  write(battle, wasm(3));
  git('add', '--', battle);
  rmSync(join(cwd, rapier));
  assert.deepEqual(run(), committed);
  git('diff', '--exit-code', '--', battle); // The staged edit is still on disk.
});

test('a native builder can opt in to its own bytes and the real digest check still rejects a mismatch', async t => {
  const { cwd, write, pin, run } = fixture(t);
  const args = await focusedTestArgs([battle, rapier, registry, probe], cwd);
  write(battle, wasm(3));
  pin(3);
  assert.deepEqual(run(), committed);
  assert.deepEqual(run(args[0].slice('--own='.length)), [[battle, 3, 3, 3], committed[1]]);
  assert.deepEqual(run(battle), [[battle, 'Incompatible physics asset: battle.wasm', 3, 3], committed[1]]);
});

test('even a short test sees one Battle build when the compiler finishes after import', t => {
  const { run } = fixture(t);
  assert.deepEqual(run('', false, true), committed);
});

test('a replay snapshot pins native files that are clean when the launcher starts', t => {
  const { run } = fixture(t);
  assert.deepEqual(run('', true), committed);
});

test('the hull census read from disk is the committed one, unless it is yours', t => {
  const { cwd, git, write } = fixture(t);
  const census = 'src/data/modelTruthCensus.json', reader = 'test/census.mjs';
  mkdirSync(join(cwd, 'src/data'));
  write(census, '{"rows":"committed"}');
  git('add', '--', census);
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=none',
    'commit', '--no-gpg-sign', '-qm', 'census', '--', census);
  write(census, '{"rows":"someone else, still open"}');
  write(reader, `import { readFileSync } from 'node:fs';
    import rows from '../${census}' with { type: 'json' };
    console.log('census', JSON.parse(readFileSync(new URL('../${census}', import.meta.url), 'utf8')).rows, '|', rows.rows);`);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const read = own => execFileSync(process.execPath, [launcher, '--own=' + own, '--', 'node', reader],
    { cwd, env, encoding: 'utf8', windowsHide: true }).match(/census (.+)/)[1];
  assert.equal(read(''), 'committed | committed');
  assert.equal(read(census), 'someone else, still open | someone else, still open');
});
