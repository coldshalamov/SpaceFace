import test from 'node:test';
import { measureKeelbreaker, checkRun, checkShove } from './helpers/swarmKeelbreaker.mjs';

test('the lightened Maw charges at its written speed until stopped, and a wall opens its jaw', { timeout: 60_000 }, async t => {
  const lane = await measureKeelbreaker(170);
  t.diagnostic(JSON.stringify({ ...lane, path: undefined }));
  checkRun(lane);
});

test('a pilot the Keelbreaker catches is knocked away, not fired at the wall', { timeout: 60_000 }, async t => {
  const hit = await measureKeelbreaker(0);
  t.diagnostic(JSON.stringify({ ...hit, path: undefined }));
  checkShove(hit);
});
