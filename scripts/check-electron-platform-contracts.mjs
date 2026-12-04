#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  inspectElectronRuntime,
  isNodeVersionAtLeast,
  MINIMUM_ELECTRON_HOST_NODE,
} from './lib/electronRuntimeProvisioning.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (relative) => readFileSync(path.join(ROOT, relative), 'utf8');
const packageJson = JSON.parse(read('package.json'));
const electronMain = read('electron/main.cjs');
const electronShipPreview = read('electron/shipPreview.cjs');
const launcher = read('scripts/launch.mjs');
const batch = read('Play SpaceFace.bat');
const devBatch = read('SpaceFace Dev.bat');
const workflow = read('.github/workflows/check.yml');

assert.equal(isNodeVersionAtLeast(process.versions.node, MINIMUM_ELECTRON_HOST_NODE), true,
  `Electron 43 tooling requires Node ${MINIMUM_ELECTRON_HOST_NODE} or newer`);
assert.equal(packageJson.engines?.node, '>=22.12.0 <25');
assert.match(workflow, /node-version:\s*['"]22['"]/,
  'CI must run the supported Electron host-Node line');
assert.match(String(packageJson.devDependencies?.electron || ''), /^\d+\.\d+\.\d+$/,
  'the Electron target must be a concrete version');
assert.match(String(packageJson.devDependencies?.['electron-builder'] || ''), /^\^?\d+\.\d+\.\d+$/,
  'packaging must use electron-builder');
const winConfig = packageJson.build?.win || {};
assert.equal(winConfig.target, 'nsis', 'Windows packaging must produce the NSIS installer');
assert.equal(winConfig.artifactName, 'SpaceFace-Setup-${version}.${ext}');
assert.ok(winConfig.icon, 'the Windows package must name its icon');
const macTarget = packageJson.build?.mac?.target;
assert.ok(macTarget === 'dmg' || (Array.isArray(macTarget) && macTarget.includes('dmg')),
  'mac build must produce a dmg artifact (additional formats are allowed)');
assert.equal(packageJson.build?.linux?.target, 'AppImage');
for (const relative of [
  'electron/main.cjs',
  'electron/preload.cjs',
  'scripts/lib/gameServer.cjs',
  'scripts/lib/electronLaunchProtocol.cjs',
]) {
  assert.equal(existsSync(path.join(ROOT, relative)), true, `packaged Electron file is missing: ${relative}`);
}

assert.match(launcher, /provisionElectronRuntime\(\{ root: ROOT \}\)/,
  'the source launcher must explicitly provision the selected Electron runtime');
assert.doesNotMatch(launcher, /require\(['"]electron['"]\)/,
  'the source launcher must not execute Electron index.js during discovery');
assert.match(launcher, /installed\s*===\s*declared/,
  'the Windows launcher must refresh stale Electron package metadata before runtime provisioning');
assert.match(batch, /node scripts\\launch\.mjs --build=player --shell=desktop/,
  'the player desktop launcher must run the one launcher script');
assert.match(devBatch, /node scripts\\launch\.mjs --build=dev --shell=desktop/,
  'the dev desktop launcher must run the one launcher script');
assert.doesNotMatch(batch + devBatch, /node_modules\\\.bin\\electron\.cmd/);

for (const preference of [
  /contextIsolation:\s*true/,
  /nodeIntegration:\s*false/,
  /sandbox:\s*true/,
  /webSecurity:\s*true/,
  /allowRunningInsecureContent:\s*false/,
  /experimentalFeatures:\s*false/,
]) {
  assert.match(electronMain, preference);
}
assert.match(electronMain, /setWindowOpenHandler/);
assert.match(electronMain, /will-navigate/);
assert.match(electronMain, /setPermissionCheckHandler/);
assert.match(electronMain, /setPermissionRequestHandler/);
assert.match(electronMain, /permission !== 'pointerLock'/);
assert.match(electronMain, /webContents !== win\.webContents/);
assert.match(electronMain, /console-message', \(details\)/,
  'Electron 43 console messages must consume the single details event object');
assert.match(electronShipPreview, /console-message', \(details\)/,
  'the development preview must use the same Electron 43 console event contract');
for (const source of [electronMain, electronShipPreview]) {
  assert.doesNotMatch(source, /console-message', \([^)]*,[^)]*\)/,
    'deprecated positional console-message listeners emit a runtime warning');
}
assert.match(electronMain, /const ELECTRON_CONTENT_SECURITY_POLICY\s*=/,
  'the Electron shell must publish an explicit Content Security Policy');
assert.match(electronMain, /script-src\s+'self'/i,
  'the Electron CSP must restrict scripts to the application origin');
assert.match(electronMain, /object-src\s+'none'/i,
  'the Electron CSP must disable plugin/object content');
assert.match(electronMain, /connect-src[^;]*\bblob:/i,
  'the Electron CSP must preserve GLTF embedded-texture blob fetches');
const pageCsp = electronMain.match(/const ELECTRON_CONTENT_SECURITY_POLICY = "([^"]+)"/)?.[1] || '';
const workerCsp = electronMain.match(/const ELECTRON_KTX2_WORKER_CONTENT_SECURITY_POLICY = "([^"]+)"/)?.[1] || '';
assert.doesNotMatch(pageCsp, /script-src[^;]*'unsafe-eval'/i,
  'the Electron page CSP must never grant string evaluation');
assert.match(workerCsp, /script-src[^;]*'unsafe-eval'/i,
  'only the external KTX2 transcoder worker may receive its required string-evaluation permission');
assert.match(electronMain,
  /staticHeadersByPath:[\s\S]*KTX2_TRANSCODER_WORKER_PATH[\s\S]*ELECTRON_KTX2_WORKER_CONTENT_SECURITY_POLICY/,
  'the KTX2 worker CSP must be scoped to its exact external worker response');
assert.match(electronMain, /staticHeaders:\s*\{\s*'Content-Security-Policy': ELECTRON_CONTENT_SECURITY_POLICY\s*\}/,
  'the Electron-owned server must attach the policy to the canonical route response');

const runtime = inspectElectronRuntime({ root: ROOT });
assert.equal(runtime.packageVersion, packageJson.devDependencies.electron,
  'installed Electron package metadata must match the declared version');

console.log(JSON.stringify({
  pass: true,
  hostNode: process.versions.node,
  electronPackage: runtime.packageVersion,
  runtimeProvisioned: runtime.ready,
  targets: {
    win: packageJson.build.win.target,
    mac: packageJson.build.mac.target,
    linux: packageJson.build.linux.target,
  },
}, null, 2));
