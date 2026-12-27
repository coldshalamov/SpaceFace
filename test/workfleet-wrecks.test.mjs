import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { resolveSectorWreckLandmark } from '../src/data/sectorVisualProfiles.js';
import { buildFallbackPlaceProp } from '../src/render/proceduralPlaces.js';

function wreck(poiId, size = 1) {
  const { sectorId, radius } = resolveSectorWreckLandmark(poiId);
  const visual = buildFallbackPlaceProp({
    radius: radius * size, data: { poiId, sectorId, placeId: 'place_dead_hulk' },
  });
  visual.updateMatrixWorld(true);
  return visual;
}

// Cast in part coordinates so each POI keeps its authored yaw and scale.
function surface(root, name, origin, direction) {
  const part = root.getObjectByName(name);
  const ray = new Raycaster(part.localToWorld(new Vector3(...origin)),
    new Vector3(...direction).transformDirection(part.matrixWorld));
  const hit = ray.intersectObject(part, false)[0];
  assert.ok(hit, `missing front face on ${name}`);
  return part.worldToLocal(hit.point);
}

test('the worn auger stands proud of the shaft instead of disappearing inside the cone', () => {
  const drill = wreck('poi_driller');
  for (const x of [.315, .615, .965]) {
    // Probe the metal beside the first turn's cut edge on the centerline.
    const top = name => surface(drill, name, [x, 1, .025], [0, -1, 0]).y;
    assert.ok(top('driller_bore') > top('driller_mast') + .03, `buried cutting edge at ${x}`);
  }
});

test('a stern approach sees into the blind chamber behind the freighter bell', () => {
  const ship = wreck('poi_freighter');
  const depth = z => surface(ship, 'freighter_bell', [-2, .12, z], [1, 0, 0]).x;
  assert.ok(depth(0) > depth(.305) + .14);
});

// Original triangle and vertex ceilings, with a lower submission budget.
for (const [id, triangles, vertices] of [['poi_driller', 424, 775], ['poi_freighter', 372, 724]]) {
  test(`${id} shares immutable castings across visits and stays inside its mesh budget`, () => {
    const first = wreck(id), next = wreck(id, .5);
    let draws = 0, indices = 0, points = 0;
    first.traverse(part => {
      if (!part.isMesh) return;
      const other = next.getObjectByName(part.name);
      assert.ok(part.geometry === other.geometry && part.material === other.material);
      assert.equal(part.scale.x, 2 * other.scale.x);
      assert.equal(part.geometry.userData.spacefaceSharedAsset, true);
      assert.equal(part.material.transparent, false);
      draws++;
      indices += part.geometry.index.count;
      points += part.geometry.attributes.position.count;
    });
    assert.ok(draws > 0 && draws <= 11 && indices <= 3 * triangles && points <= vertices,
      `${draws} draws, ${indices / 3} triangles, ${points} vertices`);
  });
}
