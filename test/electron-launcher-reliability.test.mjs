import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { desktopEnvironment } from '../scripts/launch.mjs';
import { HOST_FILES } from '../scripts/lib/desktopReleaseHost.mjs';
import {
  inspectElectronRuntime,
  isNodeVersionAtLeast,
  provisionElectronRuntime,
} from '../scripts/lib/electronRuntimeProvisioning.mjs';

const require = createRequire(import.meta.url);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const {
  evaluateLaunchOutcome,
  formatLaunchOutcome,
  isAssetPreloadFailureMessage,
  parseLaunchReceipts,
  resolveWebRoot,
  tailDiagnosticText,
} = require('../scripts/lib/electronLaunchProtocol.cjs');

const fakeProject = join(ROOT, 'project-source');
const fakeBundle = join(fakeProject, 'build', 'web');
assert.equal(resolveWebRoot({ packaged: false, projectRoot: fakeProject, bundleRoot: fakeBundle, exists: () => false }), fakeProject,
  'Electron dev must ignore stale/missing build output and serve the source route');
assert.equal(resolveWebRoot({ packaged: true, projectRoot: fakeProject, bundleRoot: fakeBundle, exists: () => true }), fakeBundle,
  'packaged Electron must serve the canonical bundled route');
assert.throws(
  () => resolveWebRoot({ packaged: true, projectRoot: fakeProject, bundleRoot: fakeBundle, exists: () => false }),
  (error) => error.code === 'SPACEFACE_PACKAGED_BUNDLE_MISSING' && /index\.html/.test(error.message),
  'an incomplete package must fail closed instead of serving source files',
);

const ready = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'window-ready', port: 41788 }],
});
assert.equal(ready.pass, true);
assert.equal(ready.code, 'launched');

const existing = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'existing-instance' }],
  exitCode: 0,
});
assert.equal(existing.pass, true, 'a second launch must focus and preserve the existing game');
assert.equal(existing.code, 'existing-instance');
assert.match(formatLaunchOutcome(existing), /already running/i);
assert.match(formatLaunchOutcome(existing), /window may still be opening/i);

const automationPort = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'port-conflict', owner: 'spaceface', port: 41788 }],
  exitCode: 1,
});
assert.equal(automationPort.pass, false);
assert.equal(automationPort.code, 'spaceface-port-conflict');
assert.match(formatLaunchOutcome(automationPort), /test|automation/i);
assert.match(formatLaunchOutcome(automationPort), /41788/);
assert.match(formatLaunchOutcome(automationPort), /not.*(closed|terminated|killed)/i);

const unrelatedPort = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'port-conflict', owner: 'other', port: 41788 }],
  exitCode: 1,
});
assert.equal(unrelatedPort.code, 'port-conflict');
assert.match(formatLaunchOutcome(unrelatedPort), /another program/i);

const assets = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'asset-preload-failed', message: 'authored preload timed out' }],
});
assert.equal(assets.code, 'asset-preload-failed');
assert.match(formatLaunchOutcome(assets), /asset/i);

const invalidPackage = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'package-invalid', code: 'SPACEFACE_PACKAGED_BUNDLE_MISSING', message: 'missing index.html' }],
  exitCode: 1,
});
assert.equal(invalidPackage.code, 'package-invalid');
assert.match(formatLaunchOutcome(invalidPackage), /incomplete/i);
assert.match(formatLaunchOutcome(invalidPackage), /did not fall back/i);

const navigation = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'navigation-failed', code: -102, message: 'ERR_CONNECTION_REFUSED' }],
});
assert.equal(navigation.code, 'navigation-failed');
assert.match(formatLaunchOutcome(navigation), /ERR_CONNECTION_REFUSED/);

const specificFailureWins = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [
    { status: 'navigation-failed', code: -102, message: 'ERR_CONNECTION_REFUSED' },
    { status: 'startup-failed', message: 'loadURL rejected' },
  ],
  exitCode: 1,
});
assert.equal(specificFailureWins.code, 'navigation-failed',
  'a later generic startup rejection must not hide the concrete navigation failure');

assert.equal(isAssetPreloadFailureMessage('[render] authored part library preload failed Error: timed out'), true);
assert.equal(isAssetPreloadFailureMessage('[SpaceFace] loaded game startup failed Error: authored ship assets not ready'), true);
assert.equal(isAssetPreloadFailureMessage('ordinary renderer warning'), false);

const missing = evaluateLaunchOutcome({ electronExists: false, receipts: [] });
assert.equal(missing.code, 'electron-missing');
assert.match(formatLaunchOutcome(missing), /npm install/i);

const pending = evaluateLaunchOutcome({
  electronExists: true,
  receipts: [{ status: 'server-ready', port: 41788 }],
  timedOut: true,
  childRunning: true,
});
assert.equal(pending.pass, false);
assert.equal(pending.pending, true);
assert.equal(pending.code, 'still-starting');
assert.match(formatLaunchOutcome(pending), /left running/i);

const signalExit = evaluateLaunchOutcome({
  receipts: [{ status: 'server-ready', port: 41788 }],
  exitCode: null,
  exitSignal: 'SIGTERM',
});
assert.equal(signalExit.code, 'electron-exited',
  'a terminated child is terminal even when no startup receipt or numeric exit code arrives');
assert.equal(signalExit.pending, false);
assert.match(formatLaunchOutcome(signalExit), /SIGTERM/);

const parsed = parseLaunchReceipts([
  JSON.stringify({ status: 'starting' }),
  'not-json',
  JSON.stringify({ status: 'window-ready', port: 41788 }),
].join('\n'));
assert.equal(parsed.receipts.length, 2);
assert.equal(parsed.malformedLineCount, 1, 'malformed receipt lines remain visible diagnostics');

const tailed = tailDiagnosticText(['old detail', 'middle detail', 'actual final error'].join('\n'), 2, 200);
assert.doesNotMatch(tailed, /old detail/);
assert.match(tailed, /middle detail/);
assert.match(tailed, /actual final error/);

assert.equal(isNodeVersionAtLeast('22.12.0', '22.12.0'), true);
assert.equal(isNodeVersionAtLeast('24.0.0', '22.12.0'), true);
assert.equal(isNodeVersionAtLeast('22.11.9', '22.12.0'), false);

const installedPackage = join(ROOT, 'package.json');
let provisioned = false;
let provisionSpawn = null;
const provisionResult = provisionElectronRuntime({
  root: ROOT,
  nodeVersion: '22.12.0',
  inspect() {
    return {
      ready: provisioned,
      code: provisioned ? 'ready' : 'electron-runtime-missing',
      packageJsonPath: installedPackage,
      packageRoot: ROOT,
      packageVersion: '43.2.0',
      declaredVersion: '43.2.0',
      installScript: installedPackage,
      overrideDistPath: null,
      runtimePath: join(ROOT, 'electron.exe'),
      runtimeRelativePath: 'electron.exe',
      runtimeVersion: provisioned ? '43.2.0' : null,
      failures: provisioned ? [] : ['runtime missing'],
    };
  },
  spawnSyncImpl(executable, args, options) {
    provisionSpawn = { executable, args, options };
    provisioned = true;
    return { status: 0 };
  },
});
assert.equal(provisionResult.provisioned, true);
assert.equal(provisionSpawn.executable, process.execPath);
assert.deepEqual(provisionSpawn.args, [installedPackage]);
assert.equal(provisionSpawn.options.stdio, 'inherit');
assert.throws(
  () => provisionElectronRuntime({
    root: ROOT,
    nodeVersion: '22.12.0',
    inspect: () => ({
      ready: false,
      code: 'electron-runtime-missing',
      packageJsonPath: installedPackage,
      packageVersion: '43.2.0',
      declaredVersion: '43.2.0',
      installScript: installedPackage,
      overrideDistPath: null,
      failures: ['runtime missing'],
    }),
    spawnSyncImpl: () => ({ status: 7 }),
  }),
  (error) => error.code === 'electron-provision-failed' && error.exitCode === 7,
  'the launcher must preserve the explicit Electron installer exit code',
);

let stalePackageInstallerRan = false;
assert.throws(
  () => provisionElectronRuntime({
    root: ROOT,
    nodeVersion: '22.12.0',
    inspect: () => ({
      ready: false,
      code: 'electron-package-version-mismatch',
      packageJsonPath: installedPackage,
      packageVersion: '31.7.7',
      declaredVersion: '43.2.0',
      installScript: installedPackage,
      overrideDistPath: null,
      failures: ['installed package is stale'],
    }),
    spawnSyncImpl: () => {
      stalePackageInstallerRan = true;
      return { status: 0 };
    },
  }),
  (error) => error.code === 'electron-package-version-mismatch' && /npm install/i.test(error.message),
  'a stale Electron npm package must not silently launch or provision the wrong major',
);
assert.equal(stalePackageInstallerRan, false);

const installedRuntime = inspectElectronRuntime({ root: ROOT });
const packageJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
// The contract is installed === declared; the literal moved with the 43.2.0 → 43.8.0 bump,
// so pin to the devDependency the launcher itself provisions against.
const declaredElectron = packageJson.devDependencies.electron;
assert.equal(installedRuntime.packageVersion, declaredElectron);
assert.equal(installedRuntime.declaredVersion, declaredElectron);
assert.equal(installedRuntime.packageJsonPath.endsWith(join('electron', 'package.json')), true);

const batches = {
  'Play SpaceFace.bat': '--build=player --shell=desktop',
  'Play SpaceFace in Browser.bat': '--build=player --shell=browser',
  'SpaceFace Dev.bat': '--build=dev --shell=desktop',
  'SpaceFace Dev in Browser.bat': '--build=dev --shell=browser',
};
for (const [file, flags] of Object.entries(batches)) {
  assert.ok(existsSync(join(ROOT, file)), `${file} must exist`);
  assert.ok(readFileSync(join(ROOT, file), 'utf8').includes(`node scripts\\launch.mjs ${flags}`),
    `${file} must run the one launcher with ${flags}`);
}
for (const removed of [
  'Play SpaceFace - Show.bat',
  'SpaceFace-Desktop.bat',
  'SpaceFace.bat',
  'scripts/launch-player.mjs',
  'scripts/launch-electron.mjs',
  'scripts/launch-browser.mjs',
]) {
  assert.equal(existsSync(join(ROOT, removed)), false, `${removed} is a redundant launcher and must be gone`);
}
const launcher = readFileSync(join(ROOT, 'scripts/launch.mjs'), 'utf8');
const main = readFileSync(join(ROOT, 'electron/main.cjs'), 'utf8');

const launcherTmp = mkdtempSync(join(tmpdir(), 'sf-launcher-env-'));
try {
  const devEnv = desktopEnvironment({
    build: 'dev',
    webRoot: null,
    launchReceipt: join(launcherTmp, 'receipt.jsonl'),
    launchLog: join(launcherTmp, 'launch.log'),
    storeDir: launcherTmp,
    baseEnv: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SPACEFACE_WEB_ROOT: 'C:\\stale-build' },
  });
  assert.equal(Object.keys(devEnv).find((key) => key.toUpperCase() === 'ELECTRON_RUN_AS_NODE') ?? null, null,
    'the launch child is GUI Electron even when the caller uses Node mode');
  assert.equal(devEnv.SPACEFACE_WEB_ROOT, '', 'the dev desktop route must not inherit a stale player root');
  assert.equal(devEnv.SPACEFACE_PLAYER_STORE_DIR, launcherTmp);
  assert.equal(devEnv.NODE_ENV, 'development');

  const playerEnv = desktopEnvironment({
    build: 'player',
    webRoot: 'C:\\build\\web',
    launchReceipt: join(launcherTmp, 'receipt.jsonl'),
    launchLog: join(launcherTmp, 'launch.log'),
    storeDir: launcherTmp,
    baseEnv: { ...process.env },
  });
  assert.equal(playerEnv.SPACEFACE_WEB_ROOT, 'C:\\build\\web');
  assert.equal(playerEnv.NODE_ENV, 'production');
} finally {
  rmSync(launcherTmp, { recursive: true, force: true });
}

assert.match(launcher, /provisionElectronRuntime/);
assert.match(launcher, /SPACEFACE_PLAYER_STORE_DIR/,
  'desktop launcher must hand the shared player save directory to Electron');
assert.doesNotMatch(launcher, /require\(['"]electron['"]\)/,
  'executable discovery must not execute Electron index.js and trigger a hidden download');
assert.match(launcher, /installed\s*===\s*declared/,
  'the launcher must refresh stale Electron package metadata before runtime provisioning');
assert.equal(packageJson.scripts.electron, 'node scripts/launch.mjs --build=dev --shell=desktop');
// engines floor+cap: Node 22.13+ required (f423252fdd, "require the Node the lint tool
// needs"), 25 excluded — the deploy chain's runtime window; the pin tracks the declared
// range rather than the bare floor.
assert.equal(packageJson.engines.node, '>=22.13.0 <25');
assert.match(main, /existing-instance/);
assert.match(main, /port-conflict/);
assert.match(main, /navigation-failed/);
assert.match(main, /window-ready/);
assert.match(main, /startup-failed/);
assert.match(main, /asset-preload-failed/);
assert.doesNotMatch(launcher + main, /taskkill|Stop-Process|process\.kill/i,
  'the player launcher must never terminate ambient or existing game processes');
for (const requiredMainModule of [
  'scripts/lib/gameServer.cjs',
  'scripts/lib/electronLaunchProtocol.cjs',
  'scripts/lib/saveFileHost.cjs',
  'scripts/lib/storeWriter.cjs',
  'src/save/store/saveFileStore.js',
  'src/save/store/sfsCodec.js',
  'scripts/lib/staticCachePolicy.cjs',
  'src/core/wallNow.js',
]) {
  assert(packageJson.build.files.includes(requiredMainModule),
    `packaged Electron must include main-process module ${requiredMainModule}`);
}
// The release host's list is what the desktop shell runs from. server.js is the browser route and
// never travels in the installer; everything else on it must, or the packaged game stops at start.
for (const hostFile of HOST_FILES) {
  if (hostFile === 'server.js') continue;
  assert(packageJson.build.files.includes(hostFile), `npm run dist must pack the host file ${hostFile}`);
}
// And back: a shell file only the installer carries is missing from the release Play starts.
for (const packed of packageJson.build.files.filter((file) => /^(?:electron|scripts|src)\//.test(file))) {
  assert(HOST_FILES.includes(packed), `the desktop release host must carry ${packed}`);
}
assert(packageJson.build.files.includes('electron/main.cjs'));
assert(packageJson.build.files.includes('electron/preload.cjs'));
assert.equal(packageJson.build.files.includes('electron/**'), false,
  'packaging must not include development-only Electron utilities');

console.log('PASS Electron launcher reliability: explicit provisioning, preserved process ownership, actionable diagnostics');
