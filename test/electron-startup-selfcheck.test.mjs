import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (relative) => readFileSync(path.join(ROOT, relative), 'utf8');

// The fuse plan: .devshots/codex/deep-review/plan/first-hour/audio-save.build-electron-fuses.md,
// section 3.2. electron-builder's generateFuseConfig only sets fuses that are named, so the plan's
// completeness is pinned here, not by the builder. Keys are FuseOptionsV1 (app-builder-lib).
const FUSE_PLAN = {
  runAsNode: false,
  enableCookieEncryption: true,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: true,
  enableEmbeddedAsarIntegrityValidation: true,
  onlyLoadAppFromAsar: true,
  loadBrowserProcessSpecificV8Snapshot: false,
  grantFileProtocolExtraPrivileges: false,
};
const HARDENING_OFF = [
  'runAsNode',
  'enableNodeOptionsEnvironmentVariable',
  'loadBrowserProcessSpecificV8Snapshot',
  'grantFileProtocolExtraPrivileges',
];
const HARDENING_ON = ['enableCookieEncryption', 'enableEmbeddedAsarIntegrityValidation', 'onlyLoadAppFromAsar'];

test('fuse plan is complete and exact', () => {
  const electronFuses = JSON.parse(read('package.json')).build.electronFuses;
  assert.deepEqual(electronFuses, FUSE_PLAN, 'build.electronFuses must name all eight fuses with the planned booleans and nothing else');
  for (const key of HARDENING_OFF) {
    assert.equal(electronFuses[key], false, `${key}: this fuse is part of the shipped hardening`);
  }
  for (const key of HARDENING_ON) {
    assert.equal(electronFuses[key], true, `${key}: this fuse is part of the shipped hardening`);
  }
  assert.equal(
    electronFuses.enableNodeCliInspectArguments,
    true,
    'enableNodeCliInspectArguments: kept on because scripts/check-electron-packaged-startup.mjs attaches through Playwright --inspect; flip together with that probe',
  );
});

test('no asar opt-out (OnlyLoadAppFromAsar would break the packaged app)', () => {
  const build = JSON.parse(read('package.json')).build;
  assert.ok(
    build.asar === undefined || build.asar === true,
    `build.asar must stay on (default) because build.electronFuses.onlyLoadAppFromAsar is true; got ${JSON.stringify(build.asar)}`,
  );
});

test('every BrowserWindow keeps the renderer boundary', () => {
  const main = read('electron/main.cjs');
  // cdcb81d3ba removed the player-store migration window; the game window is the only
  // BrowserWindow left, so the law is now "every window", counted against constructions.
  const windows = (main.match(/new BrowserWindow\(/g) || []).length;
  assert.ok(windows >= 1, 'the shell builds its game window');
  for (const [pattern, label] of [
    [/contextIsolation:\s*true/g, 'contextIsolation: true'],
    [/nodeIntegration:\s*false/g, 'nodeIntegration: false'],
    [/sandbox:\s*true/g, 'sandbox: true'],
    [/webSecurity:\s*true/g, 'webSecurity: true'],
  ]) {
    const count = (main.match(pattern) || []).length;
    assert.equal(count, windows, `${label} must be set on every BrowserWindow; found ${count} for ${windows} window(s)`);
  }
  assert.doesNotMatch(main, /nodeIntegration:\s*true/, 'no window may enable nodeIntegration');
  assert.doesNotMatch(main, /sandbox:\s*false/, 'no window may disable the sandbox');
});

test('shell does not need what the fuses remove', () => {
  const electronDir = path.join(ROOT, 'electron');
  const cjsFiles = readdirSync(electronDir).filter((name) => name.endsWith('.cjs'));
  assert.ok(cjsFiles.length > 0, 'expected the electron shell sources to exist');
  for (const name of cjsFiles) {
    const source = read(path.join('electron', name));
    // Comments may legitimately mention a fuse name; only code counts as a use.
    const code = source.replace(/^\s*\/\/.*$/gm, '');
    for (const line of code.split('\n')) {
      if (line.includes('ELECTRON_RUN_AS_NODE')) {
        assert.match(line, /\bdelete\b/, `${name}: ELECTRON_RUN_AS_NODE may only be deleted, never used (the runAsNode fuse is off)`);
      }
    }
    assert.doesNotMatch(code, /\bloadFile\s*\(/, `${name}: the shell serves the game over http and must not load loose files (onlyLoadAppFromAsar is on)`);
    assert.doesNotMatch(code, /\bloadURL\s*\(\s*['"]file:/, `${name}: the shell must not load file:// URLs (grantFileProtocolExtraPrivileges is off)`);
    // collectRuntimeIdentity in main.cjs reads process.execPath for build info; only passing it to
    // spawn/fork would break under the runAsNode fuse, so only that pattern is forbidden here.
    assert.doesNotMatch(
      code,
      /(?:\bspawn|\bfork)\s*\((?:[^()]|\([^()]*\))*process\.execPath/,
      `${name}: the shell must not spawn itself as Node (the runAsNode fuse is off)`,
    );
  }
});

test('packaged binary matches the fuse plan', async (t) => {
  const exePath = path.join(ROOT, 'dist', 'win-unpacked', 'SpaceFace.exe');
  if (!existsSync(exePath)) return t.skip('no packaged build at dist/win-unpacked/SpaceFace.exe');
  if (!existsSync(path.join(ROOT, 'node_modules', '@electron', 'fuses'))) return t.skip('no @electron/fuses package');

  const { getCurrentFuseWire } = await import('@electron/fuses');
  // FuseState wire bytes (node_modules/@electron/fuses/dist/constants.d.ts):
  // DISABLE=48 ('0'), ENABLE=49 ('1'), REMOVED=114, INHERIT=144.
  const DISABLE = 48;
  const ENABLE = 49;
  // FuseV1Options wire indices (node_modules/@electron/fuses/dist/config.d.ts).
  const names = [
    'RunAsNode',
    'EnableCookieEncryption',
    'EnableNodeOptionsEnvironmentVariable',
    'EnableNodeCliInspectArguments',
    'EnableEmbeddedAsarIntegrityValidation',
    'OnlyLoadAppFromAsar',
    'LoadBrowserProcessSpecificV8Snapshot',
    'GrantFileProtocolExtraPrivileges',
    'WasmTrapHandlers',
  ];
  const expected = new Map([
    [0, DISABLE], // runAsNode
    [1, ENABLE], // enableCookieEncryption
    [2, DISABLE], // enableNodeOptionsEnvironmentVariable
    // Named exception: kept on because scripts/check-electron-packaged-startup.mjs attaches through
    // Playwright --inspect; flip together with that probe.
    [3, ENABLE], // enableNodeCliInspectArguments
    [4, ENABLE], // enableEmbeddedAsarIntegrityValidation
    [5, ENABLE], // onlyLoadAppFromAsar
    [6, DISABLE], // loadBrowserProcessSpecificV8Snapshot
    [7, DISABLE], // grantFileProtocolExtraPrivileges
    // Electron 43's wire has a ninth slot the plan cannot name: WasmTrapHandlers ships ENABLE in the
    // electron 43.8.0 binary and electron-builder 26.17.0 exposes no key for it, so flipFuses leaves
    // the slot untouched. Pinning it keeps any wire change failing loudly here.
    [8, ENABLE], // WasmTrapHandlers (Electron's shipped default)
  ]);

  const wire = await getCurrentFuseWire(exePath);
  assert.equal(wire.version, '1', 'fuse wire schema version changed; update @electron/fuses and this test');
  const indices = Object.keys(wire)
    .filter((key) => key !== 'version')
    .map(Number)
    .sort((a, b) => a - b);
  assert.deepEqual(
    indices,
    [...expected.keys()],
    `Electron's fuse wire changed shape: indices [${indices}] with states ${JSON.stringify(wire)}; a new fuse is not covered by the plan`,
  );
  for (const [index, want] of expected) {
    assert.equal(
      wire[index],
      want,
      `fuse ${index} (${names[index]}) is ${wire[index]} (${wire[index] === ENABLE ? 'ENABLE' : wire[index] === DISABLE ? 'DISABLE' : 'other'}), want ${want} (${want === ENABLE ? 'ENABLE' : 'DISABLE'}); full wire ${JSON.stringify(wire)}`,
    );
  }
});
