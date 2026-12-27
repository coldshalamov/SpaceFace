import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Raycaster, Scene, Vector3 } from 'three';
import { createArenaStageSet } from '../src/render/arenaSets/arenaStageSet.js';

for (const [id, count] of [['cryo_drift', 16], ['lagrange_crucible', 50]]) {
  test(id + ' deck lights clear their casings and sit on steel', () => {
    const scene = new Scene();
    const stage = createArenaStageSet(scene, id, { spaceRun: false });
    try {
      scene.updateMatrixWorld();
      const steel = scene.getObjectByName('arena-stage-machinery-' + id);
      const matrix = new Matrix4();
      const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
      let checked = 0;
      for (const bank of ['hot', 'aux']) {
        const glass = scene.getObjectByName('arena-stage-hdr-' + bank + '-' + id);
        for (let i = 0; i < glass.count; i++) {
          glass.getMatrixAt(i, matrix);
          matrix.premultiply(glass.matrixWorld);
          // The first fixed steel hit at both ends and the centre must
          // land between the top and bottom of this particular lens.
          for (const z of [-.44, 0, .44]) {
            ray.ray.origin.set(0, .5, z).applyMatrix4(matrix);
            ray.ray.origin.y += 60;
            const depth = ray.intersectObject(steel)[0]?.distance - 60;
            assert.ok(depth > .001 && depth <= matrix.elements[5] + .001,
              bank + ' ' + i + ' at ' + z + ' has steel depth ' + depth);
          }
          checked++;
        }
      }
      assert.equal(checked, count);
    } finally {
      stage.dispose();
    }
  });
}
