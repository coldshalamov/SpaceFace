// Packet 02: a telegraph's displayed footprint IS the damage query. The Brood's spitter splash,
// acid pool and charger lane draw their footprints through the same functions the engine's damage
// queries call (combat/telegraphFootprint.js) with the engine's own victim radius, and these tests
// stand a pilot exactly on each drawn rim against the REAL engine: one wu inside is hurt, one wu
// outside is not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import {
  BROOD_CHARGER_WINDUP_S,
  BROOD_SPITTER_POOL_RADIUS,
  BROOD_SPITTER_SPLASH_RADIUS,
  BROOD_SPITTER_WINDUP_S,
  SWARM_BROOD_FAMILIES,
  SWARM_BROOD_MAX,
} from '../src/data/swarmBrood.js';
import {
  circleHitRadius, corridorHalfWidth, dashReach, telegraphUrgency,
} from '../src/combat/telegraphFootprint.js';
import { vfx } from '../src/render/vfx.js';

const DT = 1 / 60;

function stepSeconds(h, seconds) {
  const ticks = Math.max(1, Math.round(seconds / DT));
  for (let i = 0; i < ticks; i++) { h.state.simTime += DT; h.state.tick += 1; h.engine.step(h.state); }
}

function isolate(engine, familyId) {
  const idx = SWARM_BROOD_FAMILIES.findIndex((f) => f.id === familyId);
  let keep = -1;
  for (let i = 0; i < SWARM_BROOD_MAX; i++) if (engine.census().body.alive[i] && engine.census().body.family[i] === idx) { keep = i; break; }
  for (let k = 0; k < SWARM_BROOD_MAX; k++) if (engine.census().body.alive[k] && k !== keep) engine._killDirectForTest(k, 'terrain');
  return keep;
}

test('the helpers are the query conventions, unchanged', () => {
  assert.equal(circleHitRadius(26, 6), 29);
  assert.equal(circleHitRadius(26, NaN), 26);
  assert.equal(corridorHalfWidth(8, 6), 14);
  assert.equal(dashReach(210, 1), 210);
  assert.equal(telegraphUrgency(0, 1), 0);
  assert.equal(telegraphUrgency(2, 1), 1);
  assert.equal(telegraphUrgency(0.25, 1), 0.25);
});
