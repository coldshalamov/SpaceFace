import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group, MeshBasicMaterial, Vector3 } from 'three';
import { mountServiceHoist } from '../src/render/serviceHoist.js';

test('Ninth Mouth hoists share cold steel and face each other clear of the extraction route', () => {
  const steel = new MeshBasicMaterial({ vertexColors: true });
  const irrelevant = new Group();
  for (const role of [undefined, 'barge', 'lamp:2', 'fallen_rock']) mountServiceHoist(irrelevant, role, steel);
  assert.equal(irrelevant.children.length, 0);

  const triangleCounts = [];
  for (const north of [true, false]) {
    const role = north ? 'shoulder_north' : 'shoulder_south';
    const dir = north ? 1 : -1;
    let shared;
    for (const fit of [.25, 3.25]) {
      const rock = new Group();
      rock.position.set(13, -7, -1);
      rock.scale.setScalar(fit);
      mountServiceHoist(rock, role, steel);
      assert.equal(rock.children.length, 1);
      const [kit] = rock.children;
      assert.ok(kit.isMesh && kit.material === steel);
      const g = kit.geometry;
      if (shared) assert.ok(g === shared);
      else {
        shared = g;
        assert.equal(g.groups.length, 0);
        assert.equal(g.attributes.position.count, g.attributes.color.count);
        assert.ok(g.attributes.normal.array.every(Number.isFinite));
        triangleCounts.push(g.index.count / 3);
      }
      const bounds = new Box3().setFromObject(rock);
      const origin = kit.getWorldPosition(new Vector3());
      assert.ok(Math.abs(origin.z - (north ? 86 : -87)) < 1e-4);
      assert.ok(kit.getWorldDirection(new Vector3()).z * dir > .999);
      // The four anchor bolts reach stone between 2 and 15 units behind the yoke.
      assert.ok((north ? origin.z - bounds.min.z : bounds.max.z - origin.z) > 15);
      assert.ok((north ? bounds.max.z : -bounds.min.z) < 94, 'leave the last 31 units to the centerline clear');
      const span = bounds.max.x - bounds.min.x;
      assert.ok(span > 48 && span < 50, 'the winch has a fixed working width regardless of GLB fit');
    }
  }
  assert.ok(triangleCounts[0] < 1050 && triangleCounts[1] < 810 && triangleCounts[1] < triangleCounts[0]);
  steel.dispose();
});
