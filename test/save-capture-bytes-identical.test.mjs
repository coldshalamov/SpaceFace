// The pre-drill fixture pins the order of the existing sections. All live
// capture lanes must produce identical bytes including the new drill section.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captureScenarios } from './fixtures/save-capture-scenarios.mjs';

const expected = JSON.parse(readFileSync(new URL('./fixtures/save-capture-bytes.expected.json', import.meta.url), 'utf8')).scenarios;
const actual = captureScenarios();

for (const name of Object.keys(expected)) {
  test(`capture bytes agree across the live save lanes: ${name}`, () => {
    const want = expected[name], got = actual[name];
    const keys = [...want.keys];
    keys.splice(keys.indexOf('world') + 1, 0, 'drill');
    keys.splice(keys.indexOf('entropy'), 0, 'runIds', 'barkDirector');
    assert.deepEqual(got.keys, keys, 'envelope key order (the checksum order)');
    assert.equal(got.planSha256, got.sha256, 'chunked autosave matches synchronous capture');
    assert.equal(got.stepsSha256, got.sha256, 'time-sliced capture matches synchronous capture');
    assert.deepEqual(got.yieldLabels.filter(label => label !== 'serialize:drill'), want.yieldLabels);
  });
}
