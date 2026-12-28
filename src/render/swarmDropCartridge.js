import * as THREE from 'three';
import { Surface } from './machinedSurface.js';

// Broad apertures in a dark metal face. The shortest strokes still span
// several pixels on a 30px cartridge. Coordinates are in the lens plane.
function cutLens(id, cut) {
  switch (id) {
    case 'full_rack':
      for (const x of [-7, 0, 7]) cut([x-2,-8, x+2,-8, x+2,5, x,9, x-2,5]);
      break;
    case 'heavy_hands':
      // Two successive impacts.
      for (const x of [-9, 1]) cut([x,-9, x+5,-9, x+9,0, x+5,9, x,9, x+4,0]);
      break;
    case 'dead_weight':
      cut([-10,-8, 10,-8, 7,4, 4,4, 4,9, -4,9, -4,4, -7,4], [
        [-1.6,4, -1.6,7, 1.6,7, 1.6,4],
      ]);
      break;
    case 'magnet':
      cut([-9,9, -9,-4, -4,-9, 4,-9, 9,-4, 9,9, 4,9, 4,-2, 2,-4, -2,-4, -4,-2, -4,9]);
      break;
    case 'big_bang':
      cut([-10,0, -5,3, -7,8, -2,5, 0,10, 3,5, 8,7, 5,2, 10,0, 5,-3, 7,-8,
        2,-5, 0,-10, -3,-5, -8,-7, -5,-2]);
      break;
    case 'double_scrap':
      cut([-8,9, 5,9, 8,6, 8,0, -2,-5, 8,-5, 8,-9, -8,-9, -8,-3, 3,3, 3,5, -8,5]);
      break;
    case 'loose_cannon':
      cut([-7,-8, 7,-8, 7,-5, 4,-3, 4,0, 9,5, 9,9, 5,9, 0,4, -4,4, -7,1]);
      break;
    case 'free_forge':
      cut([-10,7, 10,7, 10,2, 6,2, 3,-2, 3,-5, 7,-6, 7,-9, -6,-9, -6,-6, -3,-5,
        -3,-2, -6,0, -10,4]);
      break;
    default:
      cut([-9,0, 0,9, 9,0, 0,-9]);
  }
}

export function swarmDropCartridgeGeometry(id) {
  const body = new Surface();
  const outline = [[-.69,.33],[-.4,.61],[.4,.61],[.69,.33],[.69,-.33],[.4,-.61],[-.4,-.61],[-.69,-.33]];
  // Turned lip on each edge, a recessed instrument window and a waist
  // between the two shoulders. All dark faces share the existing shell.
  let previous;
  for (const [y, scale] of [[-.25,.87],[-.19,1],[-.09,1],[-.06,.93],
    [.075,.93],[.105,1],[.20,1],[.25,.93],[.25,.82],[.195,.78]]) {
    const ring = outline.map(([x,z]) => [x*scale,y,z*scale]);
    if (previous) body.sleeve(previous,ring,0xffffff,1);
    else body.face(ring.slice().reverse(),0xffffff);
    previous = ring;
  }
  body.face(previous,0xffffff);
  const shellCount = body.indices.length;
  // Four recessed edge windows carry the same colour in low chase.
  for (const s of [-1,1]) {
    const x = s*.645, z = s*.571;
    body.face([[x,-.055,s*.215],[x,-.055,-s*.215],[x,.07,-s*.215],[x,.07,s*.215]],0xffffff);
    body.face([[-s*.225,-.055,z],[s*.225,-.055,z],[s*.225,.07,z],[-s*.225,.07,z]],0xffffff);
  }
  function contour(values) {
    const points = [];
    for (let i=0; i<values.length; i+=2) points.push(new THREE.Vector2(values[i]*.043, values[i+1]*.043));
    return points;
  }
  cutLens(id, (values, holes = []) => {
    const path = contour(values), inner = holes.map(contour);
    const indices = THREE.ShapeUtils.triangulateShape(path, inner);
    const first = body.positions.length / 3;
    for (const p of path.concat(...inner)) {
      body.positions.push(p.x, .207, -p.y);
      body.colors.push(1,1,1);
    }
    for (const [a,b,c] of indices) body.indices.push(first+a, first+b, first+c);
  });
  const geometry = body.geometry(true);
  geometry.deleteAttribute('color'); // both finishes own their hue
  geometry.addGroup(0, shellCount, 0);
  geometry.addGroup(shellCount, body.indices.length - shellCount, 1);
  return geometry;
}
