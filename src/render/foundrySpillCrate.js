import * as THREE from 'three';
import { STEEL, steelSheetUv } from './arenaSets/foundrySteelSheet.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';

// The lifting cage stands proud of five stamped doors. Build only its outside
// skin. Each quadrant shares its cut corner with the next face, so there is
// no buried box behind a post and no second panel under a recessed door.
const WALL = .72, LID = .54;
export function spillCrateSteel(radius) {
  const positions = [], uv = [], indices = [];
  let turn = 0;
  function face(island, a, b, c, d, u = 0, v = 0, right = 1, bottom = 1) {
    const i = positions.length / 3;
    for (const [x, y, z] of [a, b, c, d]) {
      if (turn === 0) positions.push(x, y, z);
      if (turn === 1) positions.push(z, y, -x);
      if (turn === 2) positions.push(-x, y, -z);
      if (turn === 3) positions.push(-z, y, x);
    }
    uv.push(...steelSheetUv(island, u, bottom), ...steelSheetUv(island, right, bottom),
      ...steelSheetUv(island, right, v), ...steelSheetUv(island, u, v));
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  face(STEEL.shutter, [-.5,LID,.5], [.5,LID,.5], [.5,LID,-.5], [-.5,LID,-.5]);
  face(STEEL.tooth, [-.56,-.61,-.56], [.56,-.61,-.56], [.56,-.61,.56], [-.56,-.61,.56]);
  for (; turn < 4; turn++) {
    // A strip runs up the wall and over the rim. Map the hatch's middle
    // panel at its painted aspect. The yellow latch stays below the type.
    const strip = (island, w, y, z, w2, y2, z2, ...crop) =>
      face(island, [-w,y,z], [w,y,z], [w2,y2,z2], [-w2,y2,z2], ...crop);
    strip(STEEL.foot, .56,-.61,.56, .56,-.61,.79);
    for (const x of [-.56, 0]) {
      face(STEEL.spoke, [x,-.61,.79], [x+.56,-.61,.79], [x+.56,-.42,.79], [x,-.42,.79]);
    }
    strip(STEEL.flange, .56,-.42,.79, .50,-.36,WALL);
    strip(STEEL.shutter, .5,-.36,WALL, .50,.36,WALL, 0,.075,1,.795);
    strip(STEEL.rail, .50,.36,WALL, .56,.42,.79);
    strip(STEEL.strap, .56,.42,.79, .56,.56,.79);
    strip(STEEL.flange, .56,.56,.79, .56,.61,.74);
    strip(STEEL.spoke, .56,.61,.74, .56,.61,.56);
    strip(STEEL.rail, .56,.61,.56, .50,LID,.5);
    // Guard castings wrap around the corners. Take a single column of
    // fasteners from the ochre plate so they stay round on the tall posts.
    for (const s of [-1, 1]) {
      const edge = (island, a, b, c, d, ...crop) => s > 0
        ? face(island, a, b, c, d, ...crop) : face(island, b, a, d, c, ...crop);
      const x = s * .56, outer = s * .71;
      edge(STEEL.column, [s*.5,-.36,WALL], [x,-.42,.79], [x,.42,.79], [s*.5,.36,WALL]);
      edge(STEEL.toothOchre, [x,-.61,.79], [outer,-.61,.82], [outer,.56,.82], [x,.56,.79],
        .045,0,.33,1);
      edge(STEEL.tooth, [x,.56,.79], [outer,.56,.82], [s*.69,.61,.74], [x,.61,.74]);
      edge(STEEL.toothOchre, [x,.61,.74], [s*.69,.61,.74], [s*.715,.61,.715], [x,.61,.56]);
      edge(STEEL.foot, [x,-.61,.56], [s*.765,-.61,.765], [outer,-.61,.82], [x,-.61,.79]);
    }
    face(STEEL.column, [.71,-.61,.82], [.82,-.61,.71], [.82,.56,.71], [.71,.56,.82], .16,0,.84,1);
    face(STEEL.toothOchre, [.71,.56,.82], [.82,.56,.71], [.74,.61,.69], [.69,.61,.74]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo.scale(radius, radius, radius);
}

// The crew sprayed the lid and both ends. The returns only have the
// maker's stencil. One paint draw stays with the load on the rope.
export function spillCratePaint(radius) {
  const lid = new THREE.PlaneGeometry(.99, .99).rotateZ(Math.PI).rotateX(-Math.PI/2).translate(0, LID + .004, 0);
  const front = new THREE.PlaneGeometry(.99, .71).translate(0, 0, WALL + .004);
  const side = new THREE.PlaneGeometry(.99, .15).rotateY(Math.PI / 2).translate(WALL + .004, .084, 0);
  const uv = side.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, (140 + uv.getY(i) * 40) / 256);
  return mergeCompatibleGeometries([lid, front, front.clone().rotateY(Math.PI),
    side, side.clone().rotateY(Math.PI)]).scale(radius, radius, radius);
}
