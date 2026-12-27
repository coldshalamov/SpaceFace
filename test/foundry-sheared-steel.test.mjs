import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundryBreaches } from '../src/render/arenaSets/foundryBreach.js';
import { foundryBreachId } from '../src/data/foundryHall.js';
import { floorBodyHalfExtents } from '../src/core/physics/bodyRecord.js';

// The machinery batch deliberately omits -Y on its static boxes. Test against
// those actual five faces, including a sight line up through the sheared load.
function hallBox() {
  const g = new THREE.BoxGeometry();
  const index = Array.from(g.index.array);
  index.splice(g.groups[3].start, g.groups[3].count);
  g.clearGroups();
  return g.setIndex(index);
}

test('both sheared halves close, fit their floor boxes, keep their fittings and return to the hall', () => {
  const { blocks, breaches } = buildFoundryLevelRows();
  const center = { x: 41, z: -73 };
  const matrix = new THREE.Matrix4();
  const unit = new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5));
  for (const kind of ['pillar', 'ingots', 'bed']) {
    const { piece, start, end } = breaches.find(b => b.piece.obstacle === kind);
    const rows = blocks.slice(start, end);
    const mesh = new THREE.InstancedMesh(hallBox(), new THREE.MeshBasicMaterial(), rows.length);
    rows.forEach(([x, y, z, w, h, d], i) => mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z)));
    const initial = mesh.instanceMatrix.array.slice();
    const view = createFoundryBreaches(mesh, rows, [{ piece, start: 0, end: rows.length }]);
    function frame(id, body, dt = 1 / 60) {
      view.begin();
      view.observe({ data: { foundryHallPiece: true } });
      view.observe({ ...body, data: { roomSolidId: id } });
      view.frame(dt, center);
    }
    const wall = 'survival-room-w0-' + piece.id;
    const r = piece.breach.radius;
    const { hx, hy, hz } = floorBodyHalfExtents({ data: { shearedSteel: true } }, { radius: r });
    const extents = new THREE.Vector3(hx, hy, hz);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.1, -.74, .19));
    const translation = new THREE.Vector3(46, 17, -84);
    const pose = new THREE.Matrix4().makeRotationFromQuaternion(orientation).setPosition(translation);
    const inverse = pose.clone().invert();
    for (const side of [-1, 1]) {
      frame(wall);
      const id = foundryBreachId(piece.id, side);
      const body = { quat: orientation, pos: { x: center.x + translation.x, y: translation.y, z: center.z + translation.z } };
      frame(id, body, .12);
      mesh.getMatrixAt(4, matrix);
      assert.ok(matrix.elements[13] > rows[4][1], 'loose infill still spins away');
      frame(id, body, .89);
      const all = new THREE.Box3(), parts = [];
      for (let i = 0; i < rows.length; i++) {
        mesh.getMatrixAt(i, matrix);
        if (matrix.elements[13] < -1000) continue;
        assert.ok(matrix.determinant() > 0);
        const box = unit.clone().applyMatrix4(matrix.premultiply(inverse));
        parts.push(box);
        all.union(box);
      }
      assert.equal(parts.length, 4, 'loose straps retire and only one carried half remains');
      assert.ok(all.max.distanceTo(extents) < .001 && all.min.negate().distanceTo(extents) < .001);
      for (const fitting of parts.slice(1)) {
        assert.ok(fitting.intersectsBox(parts[0].clone().expandByScalar(.001)), 'fitting seated on its casing');
      }
      mesh.computeBoundingSphere();
      for (const sign of [-1, 1]) {
        const eye = new THREE.Vector3(0, sign * r * 2, 0).applyMatrix4(pose);
        const ray = new THREE.Raycaster(eye, translation.clone().sub(eye).normalize(), 0, 2 * r);
        assert.ok(ray.intersectObject(mesh).length, 'no open end when tumbling');
      }
      const version = mesh.instanceMatrix.version;
      frame(id, body);
      assert.equal(mesh.instanceMatrix.version, version, 'sleeping steel needs no matrix uploads');
      frame(wall);
      assert.deepEqual(mesh.instanceMatrix.array, initial);
      assert.ok(mesh.userData.shearedRows.every(flag => !flag), 'sightline cutaway owns the repaired rows');
    }
  }
});
