// The committed battle core: it must match its sources and load with no imports.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { layoutSource } from '../engine/battle/gen-layout.mjs';
import { checkHash, devOverlay } from '../scripts/engine/build-battle.mjs';
import * as L from '../src/core/battle/battleLayout.js';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../src/core/physicsModules.js';

test('a changed .blood file cannot ship without a rebuild', () => {
  assert.deepEqual(checkHash(), [], 'run node scripts/engine/build-battle.mjs and commit the result');
});

test('the core loads with nothing imported', async () => {
  assert.deepEqual(WebAssembly.Module.imports(await compilePhysicsAsset(PHYSICS_ASSETS.battle)), []);
});

const layout = readFileSync(new URL('../engine/battle/layout.blood', import.meta.url), 'utf8');
function change(name, value) {
  const changed = layout.replace(new RegExp(`^pub const ${name}: u64 = \\d+`, 'm'), `pub const ${name}: u64 = ${value}`);
  assert.notEqual(changed, layout, name);
  return changed;
}

test('independent tables and cause codes can share numbers, and gaps are legal', () => {
  // C_X and C_NONE, X and KIND all use zero. Leave room for another kind field.
  assert.ok(layoutSource(change('K_W', L.K_W + 1)).includes(`export const K_W = ${L.K_W + 1};`));
  assert.doesNotThrow(() => layoutSource(layout + '\npub const NONE: u64 = 0\npub const EMPTY: u64 = 0'));
});

test('a field cannot silently alias another lane or run off the end of its table', () => {
  for (const [name, value, reason] of [
    ['H_OCAP', 0, /H_BCAP.*H_OCAP/], ['Z', 0, /X.*Z/], ['CLASS', 0, /KIND.*CLASS/],
    ['C_Z', 0, /C_X.*C_Z/], ['K_SHIELD', 0, /K_HULL.*K_SHIELD/],
    ['O_HAUL', L.O_COLS, /O_HAUL.*O_COLS/], ['Q_Z', L.Q_COLS, /Q_Z.*Q_COLS/], ['Z_X', L.Z_W, /Z_X.*Z_W/],
    ['F_TOLDN', L.F_LINE + L.LINE_MAX - 1, /F_LINE.*F_TOLDN/], ['F_TOLD', L.F_LEN - 1, /F_TOLD.*F_LEN/],
    ['FULL_W_FLY_Z', L.FULL_FLY_CAP - 1, /FULL_W_FLY_X.*FULL_W_FLY_Z/],
    ['Q_X', -1, /Q_X/], ['Q_X', 0.5, /Q_X/], ['Q_X', '0 + 1', /Q_X/],
  ]) assert.throws(() => layoutSource(change(name, value)), reason, name);
  assert.throws(() => layoutSource(layout + '\npub const Q_X: u64 = 1'), /duplicate offset Q_X/);
  assert.throws(() => layoutSource(layout.replace('pub const U_COLS:', '// pub const U_COLS:')), /KIND.*U_COLS/);
});

test('--dev puts its core and its layout under every way a test loads them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'battle-overlay-'));
  try {
    // The committed core with an empty custom section "dev": it runs the same but is another file.
    const wasm = Buffer.concat([readFileSync(new URL(`../${PHYSICS_ASSETS.battle.source}`, import.meta.url)), Buffer.from([0, 4, 3, 100, 101, 118])]);
    const env = devOverlay(dir, wasm, layoutSource(change('K_W', L.K_W + 1)));
    const script = `
      import { compiled, WASM } from './test/battle-core/host.mjs';
      import * as L from './src/core/battle/battleLayout.js';
      import { compilePhysicsAsset, PHYSICS_ASSETS } from './src/core/physicsModules.js';
      const marks = [compiled(WASM), await compilePhysicsAsset(PHYSICS_ASSETS.battle)]
        .map((module) => WebAssembly.Module.customSections(module, 'dev').length);
      console.log(JSON.stringify([...marks, L.K_W, new URL(PHYSICS_ASSETS.battle.source).protocol]));`;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script],
      { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(child.stdout.trim(), JSON.stringify([1, 1, L.K_W + 1, 'file:']), child.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
