import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFiringLane } from './helpers/swarmFiringLane.mjs';

const clean = { wave: 1, waveShots: 11, alive: true, phase: 'cleanup' };
const held = { wave: 2, waveShots: 200, alive: true, phase: 'active', waveDamage: 255,
  waveHits: 33, waveEnemyFire: 60, remaining: [{ hull: 180, dx: 47, dz: -70 }] };

test('a fixed line that beats every wave, a hung door and a distant straggler all fail the pressure check', () => {
  checkFiringLane(clean);
  checkFiringLane(held);
  checkFiringLane({ ...held, alive: false, phase: 'ended' });
  for (const change of [
    { phase: 'cleanup' }, { remaining: [] }, { remaining: [{ hull: 180, dx: 510, dz: -88 }] },
    { waveDamage: 0 }, { waveEnemyFire: 0 }, { waveShots: 0 }, { waveHits: 0 },
  ]) assert.throws(() => checkFiringLane({ ...held, ...change }));
});

test('the same opening and a real turn must clear under fire', () => {
  const tracked = { ...clean, turnAfter: 23 };
  checkFiringLane(tracked);
  checkFiringLane({ ...tracked, wave: 2, trackingStarted: { targetId: 303 } });
  assert.throws(() => checkFiringLane({ ...tracked, wave: 2 }), /actual target/);
  assert.throws(() => checkFiringLane({ ...held, turnAfter: 0 }), /must clear/);
  assert.throws(() => checkFiringLane({ ...tracked, wave: 3, alive: false }), /must clear/);
});
