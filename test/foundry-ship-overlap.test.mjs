import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

// INHERITED (pre-Blood game and current tree both): hostile hulls driven at each other hold
// entity-disc overlap for many ticks. Captured worst cases, centres vs summed radii:
//   orig + current, round 8 seed 5: ratio 0.34 / 0.32 (drifters r18+r18, centres ~12 apart)
//   orig, round 13 seed 5: ratio 0.45 (wasps r12+r13, centres 11.7 apart)
// No impulse provenance names these (the Rapier contact, not a weapon kick, owns the motion),
// and no ship centres entered partition steel, obstacle boxes or outside the enclosed hall in
// either version; a wasp sighted past the west face (round 8, tick 1321, both versions, rel
// x -2657 z 800) is inside the freight tunnel bore (lane z 800), which enclosed() admits.
// Force-driving two drifters into each other at the physics owner reproduces the sustained
// overlap (centres held near 22 WU, ratio ~0.6, for ~60 ticks): the per-tick helm force beats
// solver separation for hulls whose collider boxes are narrower than their entity discs.
// Marked todo with the captured input below; un-todo once the drive/separation owner decides
// whether entity discs or collider boxes define "inside each other".
test.todo('foundry B inherited: two drifters driven together must not hold disc overlap', async () => {
  const DT = 1 / 60;
  const a = { ...makeShipEntitySpec('ship_drifter', { pos: { x: -6, z: 0 } }), id: 365, alive: true };
  const b = { ...makeShipEntitySpec('ship_drifter', { pos: { x: 6, z: 0 } }), id: 383, alive: true };
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    let minAfterSettle = Infinity;
    for (let i = 0; i < 30; i++) {
      writePhysicsControl(a, { mode: 'helm', force: { x: 48 * 400, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'foundry-overlap-test' });
      writePhysicsControl(b, { mode: 'helm', force: { x: -48 * 400, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'foundry-overlap-test' });
      owner.syncFromEntities([a, b]);
      owner.step(DT);
      if (i >= 5) minAfterSettle = Math.min(minAfterSettle, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    }
    assert.ok(minAfterSettle >= 30, `centres held at ${minAfterSettle.toFixed(1)} WU under drive (radii sum 36)`);
  } finally { owner.dispose(); }
});
