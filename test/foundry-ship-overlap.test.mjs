import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { swarmPlacementIsClear } from '../src/systems/swarmSafety.js';

// INHERITED (pre-Blood game and current tree both): hostile hulls driven at each other hold
// entity-disc overlap for many ticks. Captured worst cases, centres vs summed radii:
//   orig + current, round 8 seed 5: ratio 0.34 / 0.32 (drifters r18+r18, centres ~12 apart)
//   orig, round 13 seed 5: ratio 0.45 (wasps r12+r13, centres 11.7 apart)
// No impulse provenance names these (the Rapier contact, not a weapon kick, owns the motion),
// and no ship centres entered partition steel, obstacle boxes or outside the enclosed hall in
// either version; a wasp sighted past the west face (round 8, tick 1321, both versions, rel
// x -2657 z 800) is inside the freight tunnel bore (lane z 800), which enclosed() admits.
// The captured pair starts 12 WU apart, already intersecting native convex pieces.
// Keep that recovery case separate from a collision between legally seated ships.
test.todo('foundry B inherited: two drifters driven together must not hold disc overlap', async () => {
  const { minAfterSettle } = await drivePair(6);
  assert.ok(minAfterSettle >= 30, `centres held at ${minAfterSettle.toFixed(1)} WU under drive (radii sum 36)`);
});

test('drifters approaching from clear Foundry seats make solid contact without driving through each other', async () => {
  const { minAfterSettle, contactTicks, separation, crossed, clear } = await drivePair(24);
  assert.ok(clear, 'the arrival check accepts both initial seats');
  assert.ok(contactTicks > 1, 'sustained helm input must produce real hull contacts');
  assert.ok(separation > -0.5, `deepest native separation ${separation} WU`);
  assert.equal(crossed, false);
  assert.ok(minAfterSettle >= 30, `centres held at ${minAfterSettle.toFixed(1)} WU under drive (radii sum 36)`);
});

async function drivePair(startX) {
  const DT = 1 / 60;
  const a = { ...makeShipEntitySpec('ship_drifter', { pos: { x: -startX, z: 0 } }), id: 365, alive: true, occupantGeneration: 1 };
  const b = { ...makeShipEntitySpec('ship_drifter', { pos: { x: startX, z: 0 } }), id: 383, alive: true, occupantGeneration: 1 };
  const clear = swarmPlacementIsClear({ entityList: [a] }, b.pos, b.radius);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    let minAfterSettle = Infinity, separation = Infinity, contactTicks = 0, crossed = false;
    for (let i = 0; i < 30; i++) {
      writePhysicsControl(a, { mode: 'helm', force: { x: 48 * 400, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'foundry-overlap-test' });
      writePhysicsControl(b, { mode: 'helm', force: { x: -48 * 400, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'foundry-overlap-test' });
      owner.syncFromEntities([a, b]);
      owner.step(DT);
      const contacts = owner.sampleSolidContacts(a.id, { targetId: b.id });
      if (contacts.length) contactTicks++;
      for (const point of contacts) separation = Math.min(separation, point.separation);
      crossed ||= a.pos.x >= b.pos.x;
      if (i >= 5) minAfterSettle = Math.min(minAfterSettle, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    }
    return { minAfterSettle, contactTicks, separation, crossed, clear };
  } finally { owner.dispose(); }
}
