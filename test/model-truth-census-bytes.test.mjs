// L2-15: the census bytes the main thread downloaded are handed to the sim worker once,
// zero-copy, and a realm that receives bytes never downloads again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { takeModelTruthCensusBytes, installModelTruthCensusBytes, isModelTruthCensusLoaded, modelTruthRows } from '../src/data/modelTruth.js';

// One realm, one singleton: node installs the census eagerly at import (by design, for
// scripts and tests), so the in-process sequence exercises the take/install contract directly.

test('the bytes are taken exactly once after load, then null', () => {
  const first = takeModelTruthCensusBytes();
  assert.ok(first instanceof ArrayBuffer, 'the first taker receives an ArrayBuffer');
  assert.ok(first.byteLength > 1000000, 'the real census is megabytes, not a stub');
  const rows = JSON.parse(new TextDecoder().decode(first)).rows.length;
  assert.ok(rows > 0, 'the bytes decode to the census rows');
  assert.equal(takeModelTruthCensusBytes(), null, 'the bytes are gone once taken');
});

test('a realm installing from bytes reads the census and never hands it onward', async () => {
  const bytes = await readFile(new URL('../src/data/modelTruthCensus.json', import.meta.url));
  installModelTruthCensusBytes(bytes);
  assert.equal(isModelTruthCensusLoaded(), true);
  assert.ok(modelTruthRows().length > 0, 'rows are readable in the installing realm');
  assert.equal(takeModelTruthCensusBytes(), null, 'the installing side drops the text at install');
});

test('the main-thread path: download, then exactly one taker', () => {
  // The singleton above is already installed, so the download path runs in a child realm.
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { loadModelTruthCensus, takeModelTruthCensusBytes, isModelTruthCensusLoaded, modelTruthRows } from '${new URL('../src/data/modelTruth.js', import.meta.url).href}';
    await loadModelTruthCensus();
    const rows = modelTruthRows().length;
    const first = takeModelTruthCensusBytes();
    const second = takeModelTruthCensusBytes();
    const rows2 = new TextDecoder().decode(first) ? JSON.parse(new TextDecoder().decode(first)).rows.length : 0;
    console.log(JSON.stringify({ rows, isBuffer: first instanceof ArrayBuffer, bytes: first ? first.byteLength : 0, second, rows2 }));
  `], { encoding: 'utf8', timeout: 30000 });
  const result = JSON.parse(out.trim().split(/\r?\n/).pop());
  assert.equal(result.isBuffer, true, 'the taker receives an ArrayBuffer');
  assert.ok(result.bytes > 1000000, 'the real census is megabytes, not a stub');
  assert.equal(result.second, null, 'the bytes are gone once taken');
  assert.equal(result.rows2, result.rows, 'the byte round-trip preserves every row');
});
