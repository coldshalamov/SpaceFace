// Each world gets its own test process and the same CI deadline for all 18,000 ticks.
import { test } from 'node:test';
import { assertCalmWorld, TICKS } from './helpers/calmWorld.mjs';

test(`Swarm round 1, ${TICKS} ticks idle: uncaused bumps cost zero and kill nothing`, async () => {
  await assertCalmWorld({ swarm: true });
});
