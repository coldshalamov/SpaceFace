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
  const post = [
    [-.61, .67, .78], [-.54, .71, .82], [-.33, .71, .82],
    [-.24, .625, .788], [.25, .625, .788], [.34, .71, .82],
    [.5, .71, .82], [.56, .67, .79],
  ];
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
    // Two dog catches bite into each end of the lid. The side walls
    // carry the small stencil, with a recessed grip below it.
    // Build a return around the grip so it still has depth on the rope.
    if (turn % 2 === 0) {
      for (const x of [-.32,.32]) {
        const height = LID + (.61 - LID) * 2 / 3; // Meets the rim at z=.54.
        const path = [[.413,LID], [.455,height], [.54,height]];
        for (let i=1; i<path.length; i++) {
          const [z,y] = path[i-1], [Z,Y] = path[i];
          face(i === 2 ? STEEL.toothOchre : STEEL.rail,
            [x-.087,Y,Z], [x+.087,Y,Z], [x+.087,y,z], [x-.087,y,z]);
        }
        for (const s of [-1,1]) {
          const a = x+s*.087, low = [a,LID,.413], high = [a,height,.455];
          const outer = [a,height,.54], foot = [a,LID,.5];
          if (s>0) face(STEEL.tooth,low,high,outer,foot);
          else face(STEEL.tooth,foot,outer,high,low);
        }
      }
    } else {
      // The hand recess is dark. The lip stands out even when the rest
      // of this cheek turns away from the furnace.
      strip(STEEL.rail, .38,-.315,WALL, .31,-.245,.781);
      strip(STEEL.spoke, .31,-.245,.781, .31,-.106,.781);
      strip(STEEL.toothOchre, .31,-.106,.781, .38,-.05,WALL, .08,.44,.92,.57);
      for (const s of [-1,1]) {
        const a = [s*.31,-.245,.781], b = [s*.38,-.315,WALL];
        const c = [s*.38,-.05,WALL], d = [s*.31,-.106,.781];
        if (s>0) face(STEEL.flange,a,b,c,d);
        else face(STEEL.flange,b,a,d,c);
      }
    }
    // Close the top and bottom of the cage against the four corner castings.
    for (const s of [-1, 1]) {
      const edge = (island, a, b, c, d, ...crop) => s > 0
        ? face(island, a, b, c, d, ...crop) : face(island, b, a, d, c, ...crop);
      const x = s * .56, outer = s * .67;
      edge(STEEL.column, [s*.5,-.36,WALL], [x,-.42,.79], [x,.42,.79], [s*.5,.36,WALL]);
      edge(STEEL.tooth, [x,.56,.79], [outer,.56,.79], [s*.69,.61,.74], [x,.61,.74]);
      edge(STEEL.toothOchre, [x,.61,.74], [s*.69,.61,.74], [s*.715,.61,.715], [x,.61,.56]);
      edge(STEEL.foot, [x,-.61,.56], [s*.725,-.61,.725], [outer,-.61,.78], [x,-.61,.79]);
    }
    // Each corner shares a worn lifting post with the next face. The
    // loading shoes take the knocks. Recess the web between them.
    for (let i=1; i<post.length; i++) {
      const [a,u,v] = post[i-1], [b,p,q] = post[i];
      const collar = i === 2 || i === 6;
      for (const s of [-1,1]) {
        const outside = [s*u,a,v], end = [s*p,b,q];
        const near = [s*.56,a,.79], far = [s*.56,b,.79];
        const island = collar ? STEEL.toothOchre : i === 4 ? STEEL.column : STEEL.flange;
        if (s > 0) face(island, near,outside,end,far);
        else face(island, outside,near,far,end);
      }
      face(collar ? STEEL.toothOchre : i === 4 ? STEEL.column : STEEL.rail,
        [u,a,v], [v,a,u], [q,b,p], [p,b,q]);
    }
    face(STEEL.toothOchre, [.67,.56,.79], [.79,.56,.67], [.74,.61,.69], [.69,.61,.74]);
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
