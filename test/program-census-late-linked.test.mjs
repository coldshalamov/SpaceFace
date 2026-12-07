import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgramCensus } from '../src/render/precompile.js';

// A program that links after the load is complete is a hitch the player feels. The census
// must name it so a boot can say which material linked late.
test('program census names the programs linked after loadComplete', () => {
  const programs = [{ name: 'SF_A' }, { name: 'SF_B' }];
  const renderer = { info: { programs } };
  const census = createProgramCensus(renderer, { now: () => 0 });
  assert.deepEqual(census.lateLinked(), [], 'before the load completes nothing is late');
  assert.equal(census.loadComplete(), 2);
  assert.deepEqual(census.lateLinked(), [], 'a program linked during the load is not late');
  programs.push({ name: 'SF_C' }, { cacheKey: 'keyed' });
  assert.deepEqual(census.lateLinked(), ['SF_C', 'keyed']);
  assert.equal(census.loadComplete(), 2, 'the load count stays frozen at the first call');
});
