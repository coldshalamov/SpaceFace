import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPEDITION_TOW_CLEARANCE, expeditionPointToWorld, expeditionSegmentDistance,
  expeditionVaultOpenPosition, generateExpeditionLayout,
} from '../src/features/derelictExpedition/layout.js';
import { pointInExpeditionJet } from '../src/features/derelictExpedition/choreography.js';
import { getExpeditionSiteLayout } from '../src/features/derelictExpedition/site.js';
import {
  acceptExpedition, createExpeditionRecord, markBodyMaterialized,
  normalizeExpeditionRecord, serializeExpeditionRecord,
} from '../src/features/derelictExpedition/model.js';
import { expeditionEntitySpec } from '../src/features/derelictExpedition/runtime.js';
import { buildExpeditionPresentation } from '../src/features/derelictExpedition/presentation.js';

function clearSweep(layout, from, to, radius, except) {
  for (const body of layout.bodies) {
    if (body.key === except) continue;
    const gap = expeditionSegmentDistance(body.position, from, to) - body.collisionRadius;
    assert.ok(gap >= radius - 1e-6, `${layout.variant}/${layout.seed}: ${body.key} leaves ${gap} wu for ${except}`);
  }
}

for (const variant of ['split_keel', 'shear_step', 'hooked_stern']) {
  test(`${variant} has its own tow approach and keeps the machinery operable`, () => {
    for (let seed = 0; seed < 32; seed++) {
      const layout = generateExpeditionLayout({ seed, variant });
      const byKey = Object.fromEntries(layout.bodies.map(body => [body.key, body]));
      const [, { center: vent }, { center: vault }] = layout.compartments;
      const { blackbox, core, vault_gate: plate } = byKey;
      assert.equal(layout.bodies.length, 36);

      // The machinery can move the full required distance before contacting
      // anything. A released plate leaves the spine and service breach clear.
      for (const [key, dz] of [['counterweight', -35], ['vent_baffle', -28], ['relay', 30]]) {
        const { position, radius } = byKey[key];
        clearSweep(layout, position, { x: position.x, z: position.z + dz }, radius, key);
      }
      const stop = expeditionVaultOpenPosition(layout);
      assert.ok(Math.abs(stop.z - plate.position.z - 70) < 1e-6);
      clearSweep(layout, plate.position, stop, plate.radius, plate.key);
      assert.ok(stop.x - vault.x >= plate.radius + EXPEDITION_TOW_CLEARANCE);
      assert.ok(stop.z - vault.z >= plate.radius + EXPEDITION_TOW_CLEARANCE);

      // Every fragment begins inside the jet. Both return racks still aim
      // across the inner shortcut. Neither release needs a spawned obstacle.
      const jet = layout.obstacles.vent;
      assert.equal(jet.debrisKeys.length, 6);
      for (const key of jet.debrisKeys) assert.ok(pointInExpeditionJet(byKey[key].position, jet));
      const { direction, shortcut: [left, right] } = layout.returnChoreography;
      assert.equal(layout.returnDebrisKeys.length, 6);
      for (const key of layout.returnDebrisKeys) {
        const { x, z } = byKey[key].position;
        const crossing = x + (left.z - z) * direction.x / direction.z;
        assert.ok(z < left.z && crossing > left.x && crossing < right.x, key);
      }

      const hint = buildExpeditionPresentation(null, layout, { playerPosition: vent }).hint;
      if (variant === 'split_keel') {
        clearSweep(layout, { x: 0, z: vent.z }, blackbox.position, EXPEDITION_TOW_CLEARANCE, 'blackbox');
        assert.match(hint, /straight run/);
      } else if (variant === 'shear_step') {
        const elbow = { x: vent.x + 10, z: vent.z };
        clearSweep(layout, { x: elbow.x, z: 260 }, elbow, EXPEDITION_TOW_CLEARANCE, 'blackbox');
        clearSweep(layout, elbow, blackbox.position, EXPEDITION_TOW_CLEARANCE, 'blackbox');
        assert.match(hint, /recorder side/);
      } else {
        const outside = { x: core.position.x, z: 260 };
        clearSweep(layout, core.position, outside, EXPEDITION_TOW_CLEARANCE, 'core');
        assert.ok(expeditionSegmentDistance(stop, core.position, outside) >= plate.radius + EXPEDITION_TOW_CLEARANCE);
        assert.match(hint, /Shove/);
      }
    }
  });
}

test('older Vesta saves keep the original hull, moved debris and working vault gate', () => {
  const layout = getExpeditionSiteLayout(4242);
  const record = createExpeditionRecord({ layout });
  acceptExpedition(record);
  // The original symmetric posts and a fragment moved by the pilot.
  for (const [room, { center }] of layout.compartments.entries()) {
    for (let i = 0; i < 4; i++) {
      record.bodies[`hull_${room}_${i}`].pos = expeditionPointToWorld(
        { x: i % 2 ? 62 : -62, z: i < 2 ? -76 : 76 }, center, layout.rotation);
    }
  }
  const shard = record.bodies.vent_debris_0;
  const pos = expeditionPointToWorld({ x: -24, z: -80 }, layout.compartments[1].center, layout.rotation);
  assert.ok(markBodyMaterialized(record, shard.key, { ...shard, pos, vel: { x: -4, z: 3 }, entityId: 8 }));
  const saved = serializeExpeditionRecord(record);
  const fresh = getExpeditionSiteLayout(saved.seed, saved);
  const restored = normalizeExpeditionRecord(saved, { layout: fresh });
  assert.equal(restored.bodies[shard.key].lifecycle, 'suspended');
  assert.deepEqual(restored.cargo, record.cargo);
  for (const body of fresh.bodies) {
    const spec = expeditionEntitySpec(body, restored.bodies[body.key]);
    const { x, z } = record.bodies[body.key].pos;
    assert.deepEqual(spec.pos, { x, y: 0, z }, body.key);
  }
  const stop = expeditionVaultOpenPosition(fresh, restored.bodies);
  const plate = restored.bodies.vault_gate.pos;
  const stern = restored.bodies.hull_2_3.pos;
  assert.ok(expeditionSegmentDistance(stern, plate, stop) > 22.5 + 18);
  assert.ok(Math.hypot(stop.x - plate.x, stop.z - plate.z) > EXPEDITION_TOW_CLEARANCE + 18);
});
