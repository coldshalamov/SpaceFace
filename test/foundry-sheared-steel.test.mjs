import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildFoundryLevelRows, foundryOccupancyBoxes } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundryBreaches } from '../src/render/arenaSets/foundryBreach.js';
import { createFoundryOccupancy } from '../src/render/arenaSets/foundryOccupancy.js';
import { foundryBreachId } from '../src/data/foundryHall.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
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

test('a breach releases its contact shadow and opens event light without erasing adjacent steel', () => {
  const { blocks, breaches } = buildFoundryLevelRows();
  const { piece, start, end } = breaches.find(b => b.piece.id === 'foundry_start_ingots_5');
  const { x, z } = piece.local;
  const rows = blocks.slice(start, end);
  const mesh = new THREE.InstancedMesh(hallBox(), new THREE.MeshBasicMaterial(), rows.length);
  const view = createFoundryBreaches(mesh, rows, [{ piece, start: 0, end: rows.length }]);
  const bounds = { minX: x - 90, minZ: z - 90, maxX: x + 90, maxZ: z + 90, width: 36, height: 36 };
  const grid = createFoundryOccupancy(bounds);
  const center = { x: 900, z: -600 };
  const frame = id => {
    view.begin();
    view.observe({ data: { foundryHallPiece: true, roomSolidId: id } });
    view.frame(.12, center);
  };
  const wall = 'survival-room-w0-' + piece.id;
  const blocked = () => grid.segmentBlocked(x, z - 50, x, z + 50);
  grid.setStatic([...foundryOccupancyBoxes(), [x - 23, z, 5, 4]]);
  grid.setBanks([{ x: x + 23, z, hx: 4, hz: 6, yaw: .5 }]);
  grid.panelChanged({ local: { x: x + 20, z: z + 19 }, halfX: 5, halfZ: 6 }, true);
  view.bindOccupancy(grid);
  grid.flush();
  frame(wall);
  const initial = grid.texture.image.data.slice();
  assert.ok(blocked());
  frame('other-hall-piece');
  assert.ok(!blocked());
  assert.ok(grid.solidAt(x - 23, z) && grid.solidAt(x + 23, z) && grid.solidAt(x + 20, z + 19));
  // Sample five units outside the front edge, clear of the overlapping fittings.
  const edge = 2 * (Math.floor((z + piece.halfZ + 5 - bounds.minZ) / grid.cellZ) * bounds.width
    + Math.floor((x - 5 - bounds.minX) / grid.cellX)) + 1;
  assert.ok(initial[edge] > 0 && grid.texture.image.data[edge] === 0, 'contact leaves with the shoe');
  const version = grid.texture.version;
  frame('other-hall-piece');
  assert.equal(grid.texture.version, version, 'flying straps do not republish the mask');
  const late = createFoundryOccupancy(bounds);
  late.setStatic(foundryOccupancyBoxes());
  view.bindOccupancy(late);
  late.flush();
  assert.equal(late.solidAt(x, z), false);
  view.bindOccupancy(grid);
  frame(wall);
  assert.deepEqual(grid.texture.image.data, initial);
  grid.dispose();
  late.dispose();
});

test('breaking overlapping steel under a tilted bank keeps the plate edge and its contact shadow', t => {
  const grid = createFoundryOccupancy({ minX: -100, minZ: -100, maxX: 100, maxZ: 100, width: 40, height: 40 });
  t.after(() => grid.dispose());
  const { halfWidth: hx, halfDepth: hz } = foundryPlateShape();
  const bank = { x: 0, z: 0, hx, hz, yaw: .4 };
  const left = { local: { x: 31, z: 7 }, halfX: .8, halfZ: 1 };
  const right = { local: { x: 34, z: 7 }, halfX: .8, halfZ: 1 };
  // The plate cuts the corner of this five-unit cell. Its centre is outside.
  const x = 30.25, z = 5.25;
  assert.ok(x * Math.sin(bank.yaw) + z * Math.cos(bank.yaw) < hz);
  grid.setStatic([]);
  grid.setBanks([bank]);
  grid.panelChanged(left, true);
  grid.panelChanged(right, true);
  grid.flush();
  const original = grid.texture.image.data.slice();
  const version = grid.texture.version;
  for (const piece of [left, right]) {
    grid.panelChanged(piece, false);
    grid.flush();
    assert.ok(grid.solidAt(x, z), 'an impact inside the bank must still be blocked');
    assert.equal(grid.texture.version, version, 'the occupied footprint did not change');
  }
  grid.setBanks([{ ...bank, x: -55 }]);
  grid.flush();
  assert.ok(!grid.solidAt(x, z), 'the opening appears when the bank moves away');
  grid.setBanks([bank]);
  grid.flush();
  assert.deepEqual(grid.texture.image.data, original, 'returning steel restores both mask channels');
});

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
