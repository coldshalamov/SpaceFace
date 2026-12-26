import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../scripts/engine/render-port/ci.mjs';

const runs = ['gameplay parity', 'boot', 'architecture', 'check', 'all-tests', 'endurance']
  .map((workflowName, databaseId) => ({ workflowName, headSha: 'abc', headBranch: 'master',
    databaseId: databaseId + 1, status: 'completed', conclusion: 'success' }));
const code = rows => snapshot(rows, 'master', 'abc').code;
const change = update => [{ ...runs[0], ...update }, ...runs.slice(1)];

test('only the exact pushed revision and branch can complete the six checks', () => {
  assert.equal(code(runs), 0);
  assert.equal(code([]), 2);
  assert.equal(code(change({headSha: 'old'})), 2);
  assert.equal(code(change({headBranch: 'qa/performance-26'})), 2);
  assert.equal(code(runs.slice(0, -1)), 2);
});

test('partial evidence stays incomplete and a failure wins over a queued check', () => {
  for (const status of ['pending', 'queued', 'in_progress']) assert.equal(code(change({status})), 2);
  for (const conclusion of ['cancelled', 'skipped', 'neutral', '']) assert.equal(code(change({conclusion})), 2);
  assert.equal(code(change({conclusion: 'failure'}).slice(0, -1)), 1);
  assert.equal(code([...runs, {...runs[0], databaseId: 10, conclusion: 'timed_out'}]), 1);
  assert.equal(code([...runs, {...runs[0], workflowName: 'drawing proof', conclusion: 'failure'}]), 1);
});
