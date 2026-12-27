import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import { thresholdForGate, THRESHOLD_TOP_Y } from '../src/render/arenaSets/circuitSignage.js';
import { mountPerimeterGatesAndBuoys } from '../src/render/arenaSets/spaceArenaKit.js';

for (const arenaId of ['cryo_drift', 'lagrange_crucible']) {
  test(`${arenaId} launches through a single packed apron batch with the rack facing into the room`, () => {
    const { gates } = spaceLevelFor(arenaId);
    const owned = new Set();
    const { group } = mountPerimeterGatesAndBuoys({
      root: new THREE.Group(), own(item) { owned.add(item); return item; },
    }, { gates });
    const batch = group.getObjectByName('space-arena-gate-thresholds');
    assert.equal(batch.count, gates.length);
    assert.ok(!group.getObjectByName('space-arena-gate-plating'));
    const { geometry, material } = batch;
    assert.ok(owned.has(geometry) && owned.has(batch) && owned.has(material));
    assert.ok(material.isMeshBasicMaterial && material.vertexColors && !material.fog);
    assert.ok(geometry.index.count / 3 < 21 * 12, 'one box, twelve plates and eight teeth before batching');
    const bytes = [geometry.index, ...Object.values(geometry.attributes), batch.instanceMatrix]
      .reduce((size, attribute) => size + attribute.array.byteLength, 0);
    assert.ok(bytes <= gates.length * 21 * 64, 'fits in the old instance matrix budget alone');

    const ray = new THREE.Raycaster();
    for (const gate of gates) {
      const { dir, perp } = thresholdForGate(gate);
      const hit = (x, t, below = false) => {
        ray.ray.origin.set(gate.pos.x + x * perp.x + t * dir.x, below ? -40 : 0,
          gate.pos.z + x * perp.z + t * dir.z);
        ray.ray.direction.set(0, below ? 1 : -1, 0);
        return ray.intersectObject(batch, false)[0];
      };
      for (const sign of [-1, 1]) {
        assert.ok(hit(sign * 11, 140) && hit(sign * 11, 140, true), 'teeth have both top and underside');
        assert.ok(!hit(sign * 22, 140), 'open air between teeth');
        const stripe = hit(sign * 68, 17.5);
        const color = geometry.attributes.color;
        const i = stripe.face.a;
        assert.equal(color.getX(i) > color.getZ(i), arenaId === 'cryo_drift', 'ochre insulation or cold rail');
      }
      const plate = hit(0.5, 48);
      assert.ok(plate.point.y >= THRESHOLD_TOP_Y - 0.51 && plate.point.y < THRESHOLD_TOP_Y + 1,
        'a solid face below the stencil and the flight lane');
    }
    for (const item of owned) item.dispose();
  });
}
