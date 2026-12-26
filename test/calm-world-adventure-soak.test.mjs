import { test } from 'node:test';
import { assertCalmWorld, TICKS } from './helpers/calmWorld.mjs';

test(`Adventure Helios, ${TICKS} ticks idle: no uncaused collision death`, async () => {
  await assertCalmWorld({ swarm: false });
});
