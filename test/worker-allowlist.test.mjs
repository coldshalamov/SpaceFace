import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ALLOWED, checkWorkerSites, readTrackedSources } from '../scripts/check-worker-allowlist.mjs';

test('the real tree holds only the allowlisted worker sites', () => {
  assert.deepEqual(checkWorkerSites(readTrackedSources()), []);
});

test('an unlisted new Worker, scope.Worker or WorkerImpl site fails', () => {
  for (const body of ['new Worker(u)', 'new scope.Worker(u)', 'new self?.Worker(u)', 'new WorkerImpl(u)']) {
    const problems = checkWorkerSites({ 'src/ui/screens/rogue.js': `const w = ${body};` }, {}, {});
    assert.equal(problems.length, 1, body);
    assert.match(problems[0], /rogue\.js/);
  }
});

test('a worker mentioned only in a comment does not count', () => {
  assert.deepEqual(checkWorkerSites({ 'src/ui/x.js': '// new Worker(u)\n/* new Worker(u) */\nconst a = 1;' }, {}, {}), []);
});

test('a second site in an allowlisted file fails', () => {
  const file = Object.keys(ALLOWED)[0];
  assert.equal(checkWorkerSites({ [file]: 'new Worker(a); new Worker(b);' }, { [file]: 1 }, {}).length, 1);
});

test('deleting a worker file also requires deleting its allowance', () => {
  const problems = checkWorkerSites({}, { 'src/removed.js': 1 });
  assert.match(problems[0], /removed\.js: stale ALLOWED/);
});

test('a stale pending-deletion entry fails', () => {
  const pending = 'src/ui/gone.js';
  const problems = checkWorkerSites({ [pending]: 'export const gone = 1;' }, {}, { [pending]: 1 });
  assert.ok(problems.some((p) => p.includes('stale PENDING_DELETION')));
});

test('the UI worker files are gone', () => {
  assert.equal(existsSync(new URL('../src/ui/orrery/bootRingWorker.js', import.meta.url)), false);
});
