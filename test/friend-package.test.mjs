// GATE-FRIEND-ZIP: a zip made only from a checked release candidate, that opens on another computer
// and asks no update feed. No packer runs here: electron-builder is replaced by a fake that records
// what it was handed. Everything else is the real route: the real candidate check, the real stage and
// its proofs, the real zip, and the real shell reading the stamp the packer was given.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { appendFile, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path, { dirname, isAbsolute, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { readVerifiedCandidate, RELEASE_CANDIDATE_SCHEMA, webReleaseVerificationSteps } from '../scripts/deploy-web.mjs';
import { distFriend, removeOldCandidates } from '../scripts/dist-friend.mjs';
import { HOST_FILES } from '../scripts/lib/desktopReleaseHost.mjs';
import { assertPackedFolder, candidateFileMap, packCandidate } from '../scripts/lib/packageCandidate.mjs';
import { digestTree, RELEASE_BUILD_RECEIPT, RELEASE_RECEIPT_FILE } from '../scripts/lib/releasePackaging.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MAIN_PATH = join(ROOT, 'electron', 'main.cjs');
const shellRequire = createRequire(MAIN_PATH);
const COMMIT = 'a'.repeat(40);
// JSON is data here, so it is required rather than read as text.
const readJson = createRequire(import.meta.url);

async function put(root, name, contents) {
  await mkdir(dirname(join(root, name)), { recursive: true });
  await writeFile(join(root, name), contents);
}

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), 'sf-friend-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

// A project folder holding one candidate laid out as release:candidate publishes it.
async function project(t) {
  const root = await scratch(t);
  await copyFile(join(ROOT, 'package.json'), join(root, 'package.json'));
  await put(root, 'node_modules/electron/package.json', '{"version":"43.8.0"}');
  const folder = join(root, 'build', `rc-${COMMIT.slice(0, 12)}`);
  for (const file of HOST_FILES) {
    await mkdir(dirname(join(folder, 'host', file)), { recursive: true });
    await copyFile(join(ROOT, file), join(folder, 'host', file));
  }
  await put(folder, 'web/index.html', '<!doctype html>');
  await put(folder, 'web/assets/hull.bin', 'hull');
  const { digest } = await digestTree(join(folder, 'web'));
  await put(folder, `web/${RELEASE_RECEIPT_FILE}`,
    JSON.stringify({ schema: RELEASE_BUILD_RECEIPT, output: { digest } }));
  const policy = '{"headers":[]}';
  await put(folder, 'vercel.json', policy);
  await put(folder, 'release.json', JSON.stringify({
    schema: RELEASE_CANDIDATE_SCHEMA,
    sourceCommit: COMMIT,
    buildDigest: digest,
    hostDigest: (await digestTree(join(folder, 'host'))).digest,
    vercelConfigDigest: createHash('sha256').update(policy).digest('hex'),
    checks: ['clean bundle', ...webReleaseVerificationSteps().map(step => step.name), 'bundle digest']
      .map(name => ({ name, outcome: 'passed' })),
    verifiedAt: '2026-12-01T00:00:00.000Z',
    webRoot: 'web',
  }));
  return { root, folder, read: () => readVerifiedCandidate(root, folder) };
}

// The stage is gone by the time packing returns, so what it held is read while the packer runs.
function fakePacker({ fail = false } = {}) {
  const calls = [];
  const packer = async (job) => {
    calls.push({
      ...job,
      manifest: readJson(join(job.projectDir, 'package.json')),
      staged: (await digestTree(job.projectDir)).files.map(file => file.path),
    });
    if (fail) throw new Error('packer broke');
    await put(job.config.directories.output, `win-unpacked/${job.config.productName}.exe`, 'exe');
    // electron-builder copies the runtime folder as it lies, error log and all.
    await put(job.config.directories.output, 'win-unpacked/debug.log', 'ERROR: CreateFile failed');
  };
  return { calls, packer };
}

const stages = async () => (await readdir(tmpdir())).filter(name => name.startsWith('spaceface-friend-')).sort();

test('the packer gets the checked candidate, a named file list and a stamped package.json', async (t) => {
  const { root, folder, read } = await project(t);
  const candidate = await read();
  const map = await candidateFileMap(candidate);
  assert.equal(map.has('package.json'), false);
  assert.equal(map.get('build/web/index.html'), join(candidate.webRoot, 'index.html'));
  assert.equal(map.get('electron/main.cjs'), join(folder, 'host', 'electron', 'main.cjs'));

  const { calls, packer } = fakePacker();
  const packed = await packCandidate({ projectRoot: root, candidate, packer });
  const [{ config, manifest, staged, projectDir }] = calls;
  assert.ok(isAbsolute(config.directories.output), 'a relative output would be written into the stage');
  assert.equal(relative(root, config.directories.output), join('dist', 'friend'));
  assert.equal(packed.unpackedDir, join(config.directories.output, 'win-unpacked'));
  assert.equal(config.files.includes('**/*'), false);
  assert.ok(config.files.includes('build/web/**'));
  assert.ok(config.files.includes('package.json'));
  for (const file of HOST_FILES) {
    assert.ok(config.files.includes(file), `files must name ${file}`);
    assert.ok(staged.includes(file), `the stage must hold ${file}`);
  }
  assert.ok(staged.includes('build/web/index.html'));
  assert.equal(config.electronDist, join(root, 'node_modules', 'electron', 'dist'));
  assert.equal(config.electronVersion, '43.8.0');
  assert.equal(config.npmRebuild, false);
  assert.equal(config.electronFuses.onlyLoadAppFromAsar, true);

  assert.equal(manifest.type, 'module');
  assert.equal(manifest.main, 'electron/main.cjs');
  assert.equal(manifest.version, readJson(join(ROOT, 'package.json')).version);
  for (const key of ['scripts', 'build', 'devDependencies', 'optionalDependencies']) {
    assert.equal(key in manifest, false, `the staged package.json must drop ${key}`);
  }
  assert.deepEqual(manifest.dependencies, {});
  assert.equal(manifest.productName, 'SpaceFace');
  assert.equal(manifest.spacefaceDistribution, 'friend');
  assert.equal(manifest.spacefaceEdition, 'whole');
  assert.equal(existsSync(projectDir), false, 'the stage is removed');
});

test('a changed or missing byte refuses before the packer runs', async (t) => {
  const before = await stages();
  const damage = {
    'a changed web byte': folder => appendFile(join(folder, 'web', 'assets', 'hull.bin'), '!'),
    'a missing web byte': folder => rm(join(folder, 'web', 'assets', 'hull.bin')),
    'a changed host file': folder => appendFile(join(folder, 'host', 'electron', 'main.cjs'), '\n'),
  };
  for (const [what, hurt] of Object.entries(damage)) {
    const { root, folder, read } = await project(t);
    const candidate = await read();
    await hurt(folder);
    const { calls, packer } = fakePacker();
    await assert.rejects(packCandidate({ projectRoot: root, candidate, packer }),
      what === 'a changed host file' ? /desktop files of this candidate changed/ : /do not match the verified digest/, what);
    assert.equal(calls.length, 0, what);
  }
  await assert.rejects(candidateFileMap({ webRoot: ROOT }),
    { message: 'This candidate has no desktop files. Build it again.' });
  assert.deepEqual(await stages(), before, 'no stage is left behind');
});

test('the stage is removed when the packer throws', async (t) => {
  const { root, read } = await project(t);
  const { calls, packer } = fakePacker({ fail: true });
  await assert.rejects(packCandidate({ projectRoot: root, candidate: await read(), packer }), /packer broke/);
  assert.equal(existsSync(calls[0].projectDir), false);
});

test('the packed folder is refused when the exe, a file or a stamp is missing', async (t) => {
  const asar = shellRequire(shellRequire.resolve('@electron/asar', {
    paths: [shellRequire.resolve('app-builder-lib', { paths: [ROOT] })],
  }));
  const root = await scratch(t);
  await put(root, 'app/package.json', '{"spacefaceDistribution":"friend","spacefaceEdition":"whole"}');
  await put(root, 'app/build/web/index.html', 'page');
  await put(root, 'app/electron/main.cjs', 'shell');
  const unpackedDir = join(root, 'win-unpacked');
  await put(unpackedDir, 'SpaceFace.exe', 'exe');
  await mkdir(join(unpackedDir, 'resources'));
  await asar.createPackage(join(root, 'app'), join(unpackedDir, 'resources', 'app.asar'));
  const good = {
    projectRoot: ROOT, unpackedDir, productName: 'SpaceFace',
    paths: ['build/web/index.html', 'electron/main.cjs'], distribution: 'friend', edition: 'whole',
  };
  assertPackedFolder(good);
  assert.throws(() => assertPackedFolder({ ...good, paths: [...good.paths, 'build/web/gone.js'] }), /missing 1 file/);
  assert.throws(() => assertPackedFolder({ ...good, edition: 'free' }), /not stamped friend\/free/);
  assert.throws(() => assertPackedFolder({ ...good, productName: 'Another' }), /incomplete/);
});

const READ_ME = `SPACEFACE

To start
1. Unzip the whole folder. Do not run the game from inside the zip.
2. Open SpaceFace The Foundry.exe.
3. Windows may warn you. Choose More info, then Run anyway. It warns about any game it has not met.
The first start can take half a minute.

To play
Press Swarm. The game teaches the rest. Mouse and keyboard, or a controller.

What it needs
Windows 10 or 11, 64-bit, and 8 GB of memory.

Your saves
They stay on this computer, in %APPDATA%\\SpaceFace\\saves. The game sends nothing anywhere.

If it stops
Open it again. Then tell whoever gave it to you what you were doing.

To remove it
Delete the folder. Delete %APPDATA%\\SpaceFace as well if you want the saves gone.
`.replace(/\n/g, '\r\n');

test('dist:friend zips one "SpaceFace game" folder with its read-me and leaves Play alone', async (t) => {
  const { root, folder } = await project(t);
  const old = letter => `rc-${letter.repeat(12)}`;
  for (const [letter, day] of [['b', 1], ['c', 2], ['d', 3], ['e', 4]]) {
    await put(root, `build/${old(letter)}/release.json`, JSON.stringify({ verifiedAt: `2026-01-0${day}T00:00:00Z` }));
  }
  const lines = [];
  const { packer } = fakePacker();
  const made = await distFriend(folder, {
    projectRoot: root, productName: 'SpaceFace The Foundry', packer, log: line => lines.push(line),
  });

  assert.equal(made.zip, join(root, 'dist', 'friend', `SpaceFace-${COMMIT.slice(0, 12)}.zip`));
  assert.equal(made.sha256, createHash('sha256').update(await readFile(made.zip)).digest('hex'));
  assert.ok(lines.some(line => line.includes(made.sha256)));
  assert.ok(lines.some(line => / MB$/.test(line)));
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  const listed = spawnSync(tar, ['-tf', made.zip], { encoding: 'utf8', windowsHide: true }).stdout.split(/\r?\n/);
  assert.ok(listed.includes('SpaceFace game/SpaceFace The Foundry.exe'), listed.join(', '));
  assert.ok(listed.includes('SpaceFace game/READ ME.txt'), listed.join(', '));
  assert.equal(listed.some(name => name.endsWith('debug.log')), false, 'no error log travels with the game');
  const readMe = spawnSync(tar, ['-xOf', made.zip, 'SpaceFace game/READ ME.txt'],
    { encoding: 'utf8', windowsHide: true }).stdout;
  assert.equal(readMe, READ_ME);
  assert.equal(existsSync(join(root, 'dist', 'friend', 'SpaceFace game')), false, 'the unpacked folder is removed');
  assert.equal(existsSync(join(root, 'dist', 'friend', 'win-unpacked')), false);
  assert.equal(existsSync(join(root, 'build', 'player-release.json')), false);
  // With no selection file at all the clean-up still runs: the newest three stay.
  assert.deepEqual((await readdir(join(root, 'build'))).sort(), [`rc-${COMMIT.slice(0, 12)}`, old('d'), old('e')]);
});

test('the clean-up keeps what Play and the web preview point at, and removes nothing on a guess', async (t) => {
  const root = await scratch(t);
  const name = letter => `rc-${letter.repeat(12)}`;
  for (const [letter, day] of [['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', 5], ['f', 6]]) {
    await put(root, `build/${name(letter)}/release.json`, JSON.stringify({ verifiedAt: `2026-01-0${day}T00:00:00Z` }));
  }
  await put(root, 'build/player-release.json', 'half written');
  await assert.rejects(removeOldCandidates(root), SyntaxError);
  assert.equal((await readdir(join(root, 'build'))).length, 7);

  await put(root, 'build/player-release.json', JSON.stringify({ sourceCommit: 'a'.repeat(40) }));
  await put(root, 'build/web-preview.json', JSON.stringify({ sourceCommit: 'b'.repeat(40) }));
  assert.deepEqual(await removeOldCandidates(root), [name('c')]);
  assert.deepEqual((await readdir(join(root, 'build'))).sort(),
    ['player-release.json', name('a'), name('b'), name('d'), name('e'), name('f'), 'web-preview.json']);
});

function emitter(base = {}) {
  const listeners = new Map();
  return Object.assign(base, {
    on(type, listener) { listeners.set(type, [...(listeners.get(type) || []), listener]); return this; },
    once(type, listener) { return this.on(type, listener); },
    emit(type, ...args) { for (const listener of listeners.get(type) || []) listener(...args); },
  });
}

// electron/main.cjs as a packaged game runs it, with Electron faked and the real updater gate. Only
// the file the stamp is read from is swapped for a copy of the one the packer was handed.
async function bootPackagedShell(t, stampFile) {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'sf-friend-shell-'));
  t.after(() => rmSync(tmpRoot, { recursive: true, force: true }));
  const receipts = [];
  const updates = [];
  let updaterLoads = 0;
  const windows = [];
  const app = emitter({
    isPackaged: true,
    commandLine: { appendSwitch() {} },
    getVersion: () => '0.0.0',
    getPath: name => join(tmpRoot, name),
    setPath() {},
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    quit() { this.emit('before-quit'); },
    exit(code) { throw new Error(`unexpected app.exit(${code})`); },
  });
  function BrowserWindow() {
    const webContents = emitter({
      session: { setPermissionCheckHandler() {}, setPermissionRequestHandler() {} },
      isDestroyed: () => false,
      getURL() { return this.url || 'about:blank'; },
      setWindowOpenHandler() {},
      send() {},
    });
    const win = emitter({
      webContents,
      isFullScreen: () => false,
      setFullScreen() {},
      removeMenu() {},
      isDestroyed: () => false,
      isVisible: () => true,
      isMinimized: () => false,
      isFocused: () => true,
      show() {},
      async loadURL(url) { webContents.url = url; webContents.emit('did-finish-load'); this.emit('ready-to-show'); },
    });
    windows.push(win);
    return win;
  }
  BrowserWindow.getAllWindows = () => windows;
  const steamworks = shellRequire('./steamworks.cjs');
  const autoUpdate = shellRequire('./autoUpdate.cjs');
  const stubs = {
    electron: {
      app, BrowserWindow, powerMonitor: emitter(), ipcMain: emitter({ handle() {} }), crashReporter: { start() {} },
    },
    './steamworks.cjs': {
      ...steamworks,
      resolveDistribution: options => steamworks.resolveDistribution({ ...options, packageJsonPath: stampFile }),
    },
    './autoUpdate.cjs': {
      configureAutoUpdate(options) {
        const result = autoUpdate.configureAutoUpdate({
          ...options, loadUpdater: () => { updaterLoads += 1; return null; },
        });
        updates.push(result);
        return result;
      },
    },
    '../scripts/lib/gameServer.cjs': {
      createGameServer: () => emitter({
        listen(port, _host, done) { this.port = port; done(); },
        address() { return { port: this.port }; },
        close(done) { done(); },
      }),
    },
    '../scripts/lib/electronLaunchProtocol.cjs': {
      ELECTRON_STARTUP_TIMEOUT_MS: 90_000,
      appendLaunchReceipt(_file, status, details) { receipts.push({ status, details }); },
      isAllowedElectronListenerPort: () => true,
      isAssetPreloadFailureMessage: () => false,
      resolveElectronLaunchConfig: () => ({
        isolatedEvidence: false, port: 41788, userDataDir: join(tmpRoot, 'userData'), lockNamespace: 'player',
      }),
      resolveWebRoot: ({ projectRoot }) => projectRoot,
    },
  };
  vm.runInNewContext(readFileSync(MAIN_PATH, 'utf8'), {
    __dirname: path.join(ROOT, 'electron'),
    console,
    URL,
    setTimeout,
    clearTimeout,
    module: { exports: {} },
    exports: {},
    process: emitter({
      env: { APPDATA: join(tmpRoot, 'appdata') },
      platform: 'win32',
      execPath: join(tmpRoot, 'SpaceFace.exe'),
      resourcesPath: join(tmpRoot, 'resources'),
      versions: { electron: '43.8.0', chrome: '150.0.0', node: '24.18.0', v8: '15.0.0' },
      pid: 4343,
      uptime: () => 3,
      exit() {},
    }),
    require: specifier => (Object.hasOwn(stubs, specifier) ? stubs[specifier] : shellRequire(specifier)),
  }, { filename: MAIN_PATH });
  for (let i = 0; i < 4; i += 1) await new Promise(resolve => setImmediate(resolve));
  return { receipts, updates, updaterLoads };
}

test('the shell of a friend package asks no update feed and never loads the updater', async (t) => {
  const { root, read } = await project(t);
  const { calls, packer } = fakePacker();
  await packCandidate({ projectRoot: root, candidate: await read(), packer });
  await put(root, 'stamp.json', JSON.stringify(calls[0].manifest));
  const shell = await bootPackagedShell(t, join(root, 'stamp.json'));
  assert.deepEqual(shell.updates, [{ enabled: false, reason: 'friend-build' }]);
  assert.equal(shell.updaterLoads, 0);
  assert.ok(shell.receipts.some(r => r.status === 'update-skipped' && r.details.reason === 'friend-build'));
});
