// The section table replaced two hand-kept lists (_saveCapturePlan and _serializeDataSteps). The
// envelope checksum is insertion-order sensitive, so every capture lane must still write the exact
// bytes the lists did. The expected hashes were generated once from the pre-table code (HEAD
// 8511c2d0703) on fixed-seed production boots; see test/fixtures/save-capture-scenarios.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captureScenarios } from './fixtures/save-capture-scenarios.mjs';

const expected = JSON.parse(readFileSync(new URL('./fixtures/save-capture-bytes.expected.json', import.meta.url), 'utf8')).scenarios;
const actual = captureScenarios();

for (const name of Object.keys(expected)) {
  test(`capture bytes are unchanged: ${name}`, () => {
    const want = expected[name], got = actual[name];
    assert.deepEqual(got.keys, want.keys, 'envelope key order (the checksum order)');
    assert.equal(got.length, want.length, 'data bag byte length');
    assert.equal(got.sha256, want.sha256, 'synchronous serializeData bytes');
    assert.equal(got.planSha256, want.planSha256, 'chunked autosave plan bytes');
    assert.equal(got.stepsSha256, want.stepsSha256, 'time-sliced _serializeDataSteps bytes');
    assert.deepEqual(got.yieldLabels, want.yieldLabels, 'yield cadence of the time-sliced lane');
  });
}
