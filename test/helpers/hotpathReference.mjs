// Test-only reference loading and strict, bounded-memory per-tick comparisons.
// Fixtures contain the original changed modules, so shallow CI needs no git history.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { closeSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import { inheritedOwnerHoldsLock } from '../../scripts/lib/gameLockOwnership.mjs';

export const HOTPATH_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const HOTPATH_MASTER = '7e6ff3e57efc596f02a633e0ce0fc6079825c501';

/** Each row names { path, fixture, sha256 }; hashes cover uncompressed bytes. */
export function installHotpathReference(rows) {
  const sources = new Map();
  for (const row of rows) {
    let bytes = readFileSync(resolve(HOTPATH_ROOT, row.fixture));
    if (row.fixture.endsWith('.gz')) bytes = gunzipSync(bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256,
      `Reference fixture changed: ${row.path}`);
    sources.set(pathToFileURL(resolve(HOTPATH_ROOT, row.path)).href, bytes.toString('utf8'));
  }
  return registerHooks({
    load(url, context, nextLoad) {
      const source = sources.get(url);
      return source === undefined ? nextLoad(url, context)
        : { format: 'module', source, shortCircuit: true };
    },
  });
}

/** Serialize immediately; later scratch reuse cannot rewrite an earlier tick. */
export function createHotpathTrace(path) {
  const fd = openSync(path, 'wx');
  const header = Buffer.alloc(4);
  let closed = false;
  return {
    write(snapshot) {
      assert.equal(closed, false);
      const bytes = serialize(snapshot);
      header.writeUInt32LE(bytes.length);
      writeSync(fd, header);
      writeSync(fd, bytes);
    },
    close() { if (!closed) { closed = true; closeSync(fd); } },
  };
}

function readFrame(fd) {
  const header = Buffer.alloc(4);
  const size = readSync(fd, header, 0, 4, null);
  if (size === 0) return null;
  assert.equal(size, 4, 'Truncated trace header');
  const length = header.readUInt32LE();
  assert.ok(length > 0 && length < 256 * 1024 * 1024, 'Invalid trace frame length');
  const bytes = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) {
    const count = readSync(fd, bytes, read, length - read, null);
    assert.ok(count > 0, 'Truncated trace frame');
    read += count;
  }
  return { value: deserialize(bytes) };
}

export function assertHotpathTracesEqual(referencePath, candidatePath, { ticks = 3600, label = 'owner' } = {}) {
  const reference = openSync(referencePath, 'r');
  const candidate = openSync(candidatePath, 'r');
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      const expected = readFrame(reference);
      const actual = readFrame(candidate);
      assert.ok(expected && actual, `${label}: missing tick ${tick}`);
      assert.deepStrictEqual(actual.value, expected.value,
        `${label}: owned state or ordered events differ at tick ${tick}`);
    }
    assert.equal(readFrame(reference), null, `${label}: extra reference ticks`);
    assert.equal(readFrame(candidate), null, `${label}: extra candidate ticks`);
  } finally { closeSync(reference); closeSync(candidate); }
}

/**
 * The child reads SF_HOTPATH_ARM and SF_HOTPATH_TRACE. It installs the frozen
 * modules before importing an owner and writes one public-state frame per tick.
 * Each fresh process owns its singleton/WeakMap/native state. The game lock also
 * works when this helper is already inside the acceptance runner's lock.
 */
export function runHotpathPair({ child, rows = [], ticks = 3600, label = 'owner', args = [], env = {} }) {
  const directory = mkdtempSync(join(tmpdir(), 'sf-hotpath-equality-'));
  const paths = {};
  try {
    for (const arm of ['reference', 'candidate']) {
      const path = join(directory, `${arm}.v8`);
      paths[arm] = path;
      const childArgs = [resolve(HOTPATH_ROOT, child), ...args];
      const commandArgs = inheritedOwnerHoldsLock() ? childArgs : [
        resolve(HOTPATH_ROOT, 'scripts/fleet/game-lock.mjs'), 'run', '--',
        process.execPath, ...childArgs,
      ];
      const result = spawnSync(process.execPath, commandArgs, {
        cwd: HOTPATH_ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, ...env, SF_HOTPATH_ARM: arm, SF_HOTPATH_TRACE: path,
          SF_HOTPATH_REFERENCE: JSON.stringify(rows), SF_HOTPATH_TICKS: String(ticks) },
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, `${label} ${arm} failed:\n${result.stdout}\n${result.stderr}`);
    }
    assertHotpathTracesEqual(paths.reference, paths.candidate, { ticks, label });
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
