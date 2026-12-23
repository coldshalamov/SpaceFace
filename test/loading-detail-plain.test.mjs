import test from 'node:test';
import assert from 'node:assert/strict';
import { plainWorkDetail } from '../src/ui/loadingPresenter.js';

test('counted work remains available to diagnostics in plain words', () => {
  const lines = [3, 9, 17].map((done) => plainWorkDetail(
    { kind: 'programs', completed: done, total: 40 },
    { total: 40, milestones: 0 },
  ));
  assert.deepEqual(lines, [
    'Lights warmed — 3 of 40',
    'Lights warmed — 9 of 40',
    'Lights warmed — 17 of 40',
  ]);
});
