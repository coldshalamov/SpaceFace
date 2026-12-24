// A reference brief the lead found already in the game (or cut by decision) stops counting as open work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { foundationLandingChecker } from '../scripts/lib/landingDeletes.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('a cut retires either kind of brief, but a built note only retires a reference brief', () => {
  const jobs = [
    { id: 'fh2-zz-never-tagged-built', built: 'src/example.js:1 already does this' },
    { id: 'fh2-zz-never-tagged-closed', closed: 'cut by decision: breaks a ruling' },
    { id: 'fh2-zz-never-tagged-open' },
    { id: 'fh2-zz-never-tagged-blank', built: '   ' },
    { id: 'ZZ-NEVER-TAGGED', domain: 'PLAY', built: 'a foundation row lands by its commit tag only' },
    { id: 'ZZ-CUT', domain: 'PLAY', closed: 'Cut by the director' },
    { id: 'ZZ-OPEN', domain: 'PLAY', closed: ' ' },
  ];
  const checker = foundationLandingChecker(jobs, { root });
  const state = id => checker.status(jobs.find(j => j.id === id));
  assert.equal(state('fh2-zz-never-tagged-built').landed, true, 'a built record must count as landed');
  assert.equal(state('fh2-zz-never-tagged-built').state, 'built');
  assert.match(state('fh2-zz-never-tagged-built').text, /^built: src\/example\.js:1/);
  assert.equal(state('fh2-zz-never-tagged-closed').landed, true, 'a closed record must count as landed');
  assert.equal(state('fh2-zz-never-tagged-closed').state, 'closed');
  assert.equal(state('fh2-zz-never-tagged-open').landed, false, 'a row with no record stays open');
  assert.equal(state('fh2-zz-never-tagged-blank').landed, false, 'a blank record is not a record');
  assert.equal(state('ZZ-NEVER-TAGGED').landed, false);
  assert.equal(state('ZZ-CUT').state, 'closed');
  assert.equal(state('ZZ-CUT').landed, true);
  assert.equal(state('ZZ-OPEN').landed, false);
});
