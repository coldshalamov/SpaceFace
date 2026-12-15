// scripts/launch.mjs sourceHash cache: a launch re-reads only source files whose size or mtime
// changed, and the stamp still equals a cold hash over the same tree. The tests spy on the real
// `node:fs` readFileSync seen by sourceHash (launch.mjs imports it as a live builtin binding).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ensurePlayerBundle, sourceHash } from '../scripts/launch.mjs';

const FIXED_MTIME = new Date('2024-01-02T03:04:05.000Z');
const LATER_MTIME = new Date('2024-06-07T08:09:10.000Z');
const SOURCE_FILES = {
  'src/main.js': 'export const answer = 1;\n',
  'package-lock.json': '{}\n',
  'scripts/lib/playerDevModeStub.mjs': 'export const dev = false;\n',
  'scripts/lib/retailFlightChunks.mjs': 'export const version = 1;\n',
  'scripts/lib/staticCachePolicy.cjs': 'module.exports = {};\n',
  'scripts/lib/renderPackageRuntimeTable.mjs': 'export const table = {};\n',
  'scripts/lib/bootDietPrefixes.mjs': 'export const prefixes = [];\n',
  'src/lib/util.js': 'export const twice = (n) => n * 2;\n',
  'styles/app.css': 'body { margin: 0; }\n',
  'index.html': '<!doctype html><title>SpaceFace</title>\n',
};
const realReadFileSync = fs.readFileSync;

function makeSourceTree(files = SOURCE_FILES) {
  const root = mkdtempSync(path.join(tmpdir(), 'sf-source-hash-'));
  for (const [file, body] of Object.entries(files)) {
    const absolute = path.join(root, ...file.split('/'));
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, body, 'utf8');
    utimesSync(absolute, FIXED_MTIME, FIXED_MTIME);
  }
  return root;
}

function makeCachePath() {
  return path.join(mkdtempSync(path.join(tmpdir(), 'sf-source-hash-cache-')), 'cache.json');
}

// Record every readFileSync path for the duration of one synchronous call. Patching the CJS
// exports object alone would not reach the named builtin imports, hence syncBuiltinESMExports.
function recordReads(run) {
  const reads = [];
  fs.readFileSync = (file, ...args) => {
    reads.push(path.resolve(String(file)));
    return realReadFileSync(file, ...args);
  };
  syncBuiltinESMExports();
  try {
    return { value: run(), reads };
  } finally {
    fs.readFileSync = realReadFileSync;
    syncBuiltinESMExports();
  }
}

function sourceReads(root, reads) {
  const prefix = `${path.resolve(root)}${path.sep}`;
  return reads.filter((file) => file.startsWith(prefix));
}

function withTree(run) {
  const root = makeSourceTree();
  const cachePath = makeCachePath();
  try {
    return run(root, cachePath);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(path.dirname(cachePath), { recursive: true, force: true });
  }
}

test('a second pass over an unchanged tree reads no file bodies and gives the same stamp', () => withTree((root, cachePath) => {
  const first = recordReads(() => sourceHash({ root, cachePath }));
  assert.equal(sourceReads(root, first.reads).length, Object.keys(SOURCE_FILES).length);

  const cache = JSON.parse(realReadFileSync(cachePath, 'utf8'));
  assert.deepEqual(Object.keys(cache).sort(), Object.keys(SOURCE_FILES).sort());
  for (const entry of Object.values(cache)) {
    assert.equal(typeof entry.size, 'number');
    assert.equal(typeof entry.mtimeMs, 'number');
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
  }

  const second = recordReads(() => sourceHash({ root, cachePath }));
  assert.equal(second.value, first.value);
  assert.deepEqual(sourceReads(root, second.reads), []);
}));

test('touching one file re-reads only that file and moves the stamp', () => withTree((root, cachePath) => {
  const cold = recordReads(() => sourceHash({ root, cachePath }));

  // Same byte length, new mtime: only the cache's size/mtime key can notice this file changed.
  const touched = path.join(root, 'src', 'main.js');
  writeFileSync(touched, 'export const answer = 2;\n', 'utf8');
  utimesSync(touched, LATER_MTIME, LATER_MTIME);

  const warm = recordReads(() => sourceHash({ root, cachePath }));
  assert.deepEqual(sourceReads(root, warm.reads), [path.resolve(touched)]);
  assert.notEqual(warm.value, cold.value);
}));

test('a corrupt cache file falls back to a full hash with the cold stamp and repairs itself', () => withTree((root, cachePath) => {
  const cold = recordReads(() => sourceHash({ root, cachePath }));
  assert.equal(sourceReads(root, cold.reads).length, Object.keys(SOURCE_FILES).length);

  writeFileSync(cachePath, '{ this is not json', 'utf8');
  const corrupt = recordReads(() => sourceHash({ root, cachePath }));
  assert.equal(corrupt.value, cold.value);
  assert.equal(sourceReads(root, corrupt.reads).length, Object.keys(SOURCE_FILES).length);

  const repaired = recordReads(() => sourceHash({ root, cachePath }));
  assert.equal(repaired.value, cold.value);
  assert.deepEqual(sourceReads(root, repaired.reads), []);
}));

// Exercise the launcher's real cache decision on a tiny checkout. Only the costly
// production bundle command is replaced. The receipt uses build-bundle's v2 shape.
function playerFixture(t) {
  const root = makeSourceTree();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const webRoot = path.join(root, 'build', 'web');
  const receipt = path.join(webRoot, 'spaceface-release-build.json');
  const stamp = path.join(root, 'build', 'player-build-stamp.json');
  const publish = (digest) => {
    mkdirSync(webRoot, { recursive: true });
    writeFileSync(path.join(webRoot, 'index.html'), 'player');
    writeFileSync(receipt, JSON.stringify({ schema: 'spaceface.releaseBuild.v2', output: { digest } }));
  };
  const launch = (build, dryBuild = false) => ensurePlayerBundle({ root, build, dryBuild, log() {} });
  return { root, webRoot, receipt, stamp, publish, launch };
}

test('Play reuses the matching published receipt and rejects a different web build under the same source stamp', async t => {
  const { root, webRoot, receipt, stamp, publish, launch } = playerFixture(t);
  const first = 'a'.repeat(64);
  const other = 'b'.repeat(64);
  const unexpected = () => assert.fail('a warm launch must not rebuild');
  assert.deepEqual(await launch(() => publish(first)), { webRoot, expectedDigest: first });
  assert.equal(JSON.parse(realReadFileSync(stamp, 'utf8')).buildDigest, first);
  assert.equal((await launch(unexpected)).expectedDigest, first);
  publish(other);
  assert.equal((await launch(unexpected, true)).expectedDigest, other, '--no-build still uses the supplied output');
  assert.equal((await launch(() => publish(first))).expectedDigest, first);
  writeFileSync(receipt, '{corrupt');
  assert.equal((await launch(() => publish(first))).expectedDigest, first);
  writeFileSync(path.join(root, 'scripts/lib/retailFlightChunks.mjs'), 'export const version = 20;');
  assert.equal((await launch(() => publish(other))).expectedDigest, other);
  assert.equal((await launch(unexpected)).expectedDigest, other);
});

test('an edit during packaging or a missing output receipt cannot mint a current Play stamp', async t => {
  const { root, stamp, receipt, publish, launch } = playerFixture(t);
  await assert.rejects(launch(() => {
    publish('a'.repeat(64));
    writeFileSync(path.join(root, 'src/main.js'), 'export const answer = 22;');
  }), /inputs changed during the build/);
  assert.equal(fs.existsSync(stamp), false);
  await assert.rejects(launch(() => rmSync(receipt)), /complete bundle and receipt/);
  assert.equal(fs.existsSync(stamp), false);
});
