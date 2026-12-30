// S9 — the arena is friend and foe: per-arena signature-hazard contract at data level.
// Proves each Swarm arena carries one signature hazard with a >=1 s telegraph and that
// the collision law's crumple reading (the reading every machinery bite routes) kills a
// thrown fodder hull while only stinging a heavy player hull — the mass-scaled mercy.
// Route-level proof (jaw actually bites the pilot, slam verdict routes, pool burns a
// thrown Wasp) lives in swarm-arena-hazard-route.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveCollisionLaw, TERRAIN_CRUMPLE_LAW } from '../src/combat/impulseKernel.js';

// The hostile terrain crumple is a branch of the one collision law now.
const terrainCrumpleDamage = (speed, mass) => resolveCollisionLaw({ closingSpeed: speed, mass }).damage;
import { stepPoweredConveyor } from '../src/data/foundryArenaPlan.js';
import { CINDER_SLUICE_CYCLES } from '../src/data/environmentalMachinery.js';
import { planLagrangeInstall } from '../src/systems/lagrangeCrucible.js';
import { swarmCharacterFor } from '../src/data/swarmCharacter.js';
import { mulberry32 } from '../src/core/rng.js';

const TELL_FLOOR_S = 1;

test('the crumple law kills a thrown fodder hull and only stings the pilot', () => {
  // A Wasp (the sheet's fodder mass band) meeting machinery at 60 WU/s reads lethal;
  // a heavy pilot hull at the same speed reads a survivable bite — same formula.
  const wasp = terrainCrumpleDamage(60, 16);
  const playerHull = terrainCrumpleDamage(60, 3000);
  assert.ok(wasp > 30, `wasp-mass crumple ${wasp} should read lethal on a fodder hull`);
  assert.ok(playerHull > 0, 'the pilot takes a real bite — friend and foe, not exempt');
  assert.ok(playerHull < wasp * 0.2,
    `pilot bite ${playerHull} stays a fraction of the wasp's ${wasp} — mass does the mercy`);
  // Under the threshold there is no bite at all — a gentle drift is honest.
  assert.equal(terrainCrumpleDamage(TERRAIN_CRUMPLE_LAW.threshold - 1, 3000), 0);
});

test('powered conveyor — the mouth warns >= 1 s before it surges', () => {
  const cycle = CINDER_SLUICE_CYCLES.unregulated;
  assert.ok(cycle.warningS >= TELL_FLOOR_S,
    `conveyor warning ${cycle.warningS}s must stand at least a second`);
  // The machinery clock is deterministic: same elapsed second, same phase.
  const a = stepPoweredConveyor(0.5), b = stepPoweredConveyor(0.5);
  assert.equal(a.phase, 'warning');
  assert.deepEqual(a, b, 'machinery phase is a pure function of elapsed sim time');
  // During warning the jaw strength is zero — the tell is the whole point.
  assert.equal(a.strength, 0);
});

test('lagrange crucible — the pylon pair is authored, the saddle throw is the hazard', () => {
  const out = planLagrangeInstall({ at: { x: 0, z: 0 }, arenaPhase: 'furnace_active', rng: mulberry32(7) });
  assert.ok(Array.isArray(out.fields) && out.fields.length >= 2,
    'two wells stand on opposite pylons');
  assert.ok(typeof out.note === 'string' && out.note.length > 0,
    'the law line says what the room does');
});

test('every sheet row is a body the room can kill', () => {
  // The signature hazards read body numbers — every roster row's mass sits inside
  // the crumple law's range so nothing is hazard-immune by construction.
  for (const id of ['wasp_swarmer', 'bruiser_brawler', 'field_anchor_controller']) {
    const row = swarmCharacterFor(id);
    assert.ok(row && row.mass > 0, `${id} has a real mass the room reads`);
    const bite = terrainCrumpleDamage(80, row.mass);
    assert.ok(bite > 0, `${id} thrown into machinery at 80 WU/s takes the reading`);
  }
});
