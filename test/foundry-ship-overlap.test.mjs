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
// Drifter's native polygon is 31.21 x 12.34 WU (entity disc r=18, radii sum 36), so legal
// beam-to-beam contact sits at ~12 WU (ratio ~0.33) with zero native hull penetration.
test('drifters approaching beam-to-beam from clear seats hold solid contact near hull width without penetrating', async () => {
  const { minAfterSettle, contactTicks, separation, crossed, clear } = await drivePair(24, 'z');
  assert.ok(clear, 'the arrival check accepts both initial seats');
  assert.ok(contactTicks > 1, 'sustained helm input must produce real hull contacts');
  assert.ok(separation > -0.5, `deepest native separation ${separation} WU`);
  assert.equal(crossed, false);
  assert.ok(minAfterSettle >= 11 && minAfterSettle < 14, `beam-to-beam centres held at ${minAfterSettle.toFixed(1)} WU`);
});

test('drifters approaching from clear Foundry seats make solid contact without driving through each other', async () => {
  const { minAfterSettle, contactTicks, separation, crossed, clear } = await drivePair(24);
  assert.ok(clear, 'the arrival check accepts both initial seats');
  assert.ok(contactTicks > 1, 'sustained helm input must produce real hull contacts');
  assert.ok(separation > -0.5, `deepest native separation ${separation} WU`);
  assert.equal(crossed, false);
  assert.ok(minAfterSettle >= 30, `centres held at ${minAfterSettle.toFixed(1)} WU under drive (radii sum 36)`);
});

async function drivePair(start, axis = 'x') {
  const DT = 1 / 60;
  const posA = axis === 'z' ? { x: 0, z: -start } : { x: -start, z: 0 };
  const posB = axis === 'z' ? { x: 0, z: start } : { x: start, z: 0 };
  const forceA = axis === 'z' ? { x: 0, y: 0, z: 48 * 400 } : { x: 48 * 400, y: 0, z: 0 };
  const forceB = axis === 'z' ? { x: 0, y: 0, z: -48 * 400 } : { x: -48 * 400, y: 0, z: 0 };
  const a = { ...makeShipEntitySpec('ship_drifter', { pos: posA }), id: 365, alive: true, occupantGeneration: 1 };
  const b = { ...makeShipEntitySpec('ship_drifter', { pos: posB }), id: 383, alive: true, occupantGeneration: 1 };
  const clear = swarmPlacementIsClear({ entityList: [a] }, b.pos, b.radius);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    let minAfterSettle = Infinity, separation = Infinity, contactTicks = 0, crossed = false;
    for (let i = 0; i < 30; i++) {
      writePhysicsControl(a, { mode: 'helm', force: forceA, torque: { x: 0, y: 0, z: 0 }, source: 'foundry-overlap-test' });
      writePhysicsControl(b, { mode: 'helm', force: forceB, torque: { x: 0, y: 0, z: 0 }, source: 'foundry-overlap-test' });
      owner.syncFromEntities([a, b]);
      owner.step(DT);
      const contacts = owner.sampleSolidContacts(a.id, { targetId: b.id });
      if (contacts.length) contactTicks++;
      for (const point of contacts) separation = Math.min(separation, point.separation);
      crossed ||= axis === 'z' ? a.pos.z >= b.pos.z : a.pos.x >= b.pos.x;
      if (i >= 5) minAfterSettle = Math.min(minAfterSettle, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    }
    return { minAfterSettle, contactTicks, separation, crossed, clear };
  } finally { owner.dispose(); }
}
