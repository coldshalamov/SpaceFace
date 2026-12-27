import test from 'node:test';
import assert from 'node:assert/strict';
import { reason, verdict } from '../scripts/engine/render-port/review.mjs';

test('batch ordinary edits but ask early at risky boundaries or on a short final batch', () => {
  assert.equal(reason(4, ['src/ui/paint.js'], 900, false), 'building');
  assert.equal(reason(5, ['src/ui/paint.js'], 900, false), 'five packets');
  assert.equal(reason(6, ['src/ui/paint.js'], 900, true), 'five packets');
  assert.equal(reason(1, [], 30000, false), 'large batch');
  for (const file of ['src/core/simLaneMain.js', 'src/save/store/io.js', 'src/render/renderer.js',
    'src/core/physics/sleepPolicy.js', 'src/runtime/simWorkerChannel.js', 'src/ui/input.js', 'index.html']) {
    assert.equal(reason(1, [file], 10, false), 'sensitive boundary', file);
  }
  assert.equal(reason(1, [], 100, true), 'strategic checkpoint');
});

test('a missing result, ambiguity, a CLI error or a different reviewer cannot count as approval', () => {
  const pass = { subtype: 'success', is_error: false, modelUsage: { 'claude-sonnet-5-6': {} }, result: 'PASS\nChecked range' };
  assert.equal(verdict(pass), 'PASS');
  assert.equal(verdict({...pass, result: 'BLOCK\nWrong tick order'}), 'BLOCK');
  for (const change of [{modelUsage: {}}, {modelUsage: {other: {}}}, {is_error: true}, {subtype: 'timeout'},
    {result: ''}, {result: 'Maybe PASS'}, {result: 'INCOMPLETE\nMissing test'}]) {
    assert.equal(verdict({...pass, ...change}), 'INCOMPLETE');
  }
});
