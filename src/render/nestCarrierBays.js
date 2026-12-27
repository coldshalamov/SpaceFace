import * as THREE from 'three';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';
import { gunSteelMaterial } from './fittedGuns.js';

// Charon's conversion leaves the Reach Span's spine and deck exposed. The
// launch tracks stay with the hull when the two detachable doors are torn off.
// Dimensions in WU at the flown radius of 30, +X bow, +Y deck, ±Z launch.
const R = 30;
let rails;

function launchBays() {
  const b = createKitSurfaceBatch({ units: 1 });
  const oxblood = 0x842f38, iron = 0x434853, rim = 0x99958a, soot = 0x191d25;
  const ochre = 0xd56a27, ivory = 0xefe0ba;
  for (const side of [-1, 1]) {
    const part = name => b.part((side > 0 ? 'Starboard ' : 'Port ') + name);
    const box = (x, y, z, l, h, w, color) => b.box([x,y,side*z], [l,h,w], color);
    function face(points, color, gain) {
      if (side < 0) points.reverse();
      b.face(points, color, gain);
    }
    // Stagger the knuckles in plan and bevel the outboard top and bottom.
    // The inner edge of each cheek runs back to the narrow spine under the
    // headstock, rather than hanging in space between the Span's containers.
    function casting(y, half, bevel, stations, color) {
      let prev;
      for (const [x, inside, outer] of stations) {
        const z = side * outer, i = side * inside, t = y + half, d = y - half;
        const ring = [[x,d,i],[x,t,i],[x,t,z-side*bevel],[x,t-bevel,z],
          [x,d+bevel,z],[x,d,z-side*bevel]];
        if (!prev) face([...ring].reverse(), iron);
        else for (let j = 0; j < 6; j++) {
          const k = (j+1)%6;
          face([prev[j],prev[k],ring[k],ring[j]], j === 2 ? rim : j === 0 ? iron : color,
            j >= 4 ? .52 : 1);
        }
        prev = ring;
      }
      face(prev, iron);
    }
    part('launch frame');
    casting(-.5, 1.66, .51, [[-18.1,2,5.7],[-16.2,1.2,7.27],[-12.17,1.2,8.54]], oxblood);
    casting(-.5, 1.66, .51, [[12.17,1.2,8.45],[15.1,1.2,7.12],[19.6,2,4.43]], oxblood);
    casting(.94, .46, .27, [[-12.2,6.21,8.53],[-10,6.21,8.84],[10,6.21,8.84],[12.2,6.21,8.44]], iron);
    casting(-2.09, .47, .26, [[-12.21,6.24,8.54],[-10,6.24,8.83],[10,6.24,8.83],[12.21,6.24,8.44]], oxblood);
    for (const x of [-12,-4,4,12]) {
      box(x,-.56,7.84,.69,2.24,1.34,iron);
      box(x,-.55,8.54,.34,1.65,.12,ochre);
    }
    for (const x of [-8,0,8]) {
      part('launch throat ' + (2 + x/8));
      box(x,-.57,6.64,7.46,2.15,.33,soot);
      // Guide shoes run out of the dark opening onto the lower sill.
      for (const dx of [-2.44, 2.44]) {
        box(x+dx,-1.51,7.82,.31,.29,2.04,rim);
        box(x+dx,-1.51,8.86,.32,.3,.09,ochre);
      }
      // Recessed honeycomb cradle, bright interlock under the brow.
      casting(-.55,.71,.32,[[x-1.95,6.67,7.03],[x-1.27,6.67,7.68],
        [x+1.27,6.67,7.68],[x+1.95,6.67,7.03]], iron);
      box(x,-.56,7.71,1.89,.7,.12,soot);
      box(x,-.44,7.79,1.17,.16,.06,0xffb33b);
      box(x,1.46,7.64,6.95,.17,1.37,oxblood);
      box(x,.78,8.81,5.8,.32,.08,ochre);
      // One, two, three ivory hatch marks read from above and down the side.
      for (let j = 0; j < 2+x/8; j++) {
        const dx = x - 2.67 + .62*j;
        face([[dx,1.56,side*8.3],[dx+.38,1.56,side*8.3],
          [dx+.85,1.56,side*7.05],[dx+.47,1.56,side*7.05]], ivory);
      }
    }
    part('warning shoulders');
    for (const dir of [-1,1]) {
      box(dir*14.12,1.21,5.43,2.5,.16,1.57,iron);
      for (let j = 0; j < 3; j++) {
        const x = dir*(13.38+j*.7);
        face([[x-.31,1.31,side*6.16],[x+.05,1.31,side*6.16],
          [x+.31,1.31,side*4.7],[x-.05,1.31,side*4.7]], ochre);
      }
      // Recessed black vent field follows the two different shoulder tapers.
      const flank = x => side * (dir > 0 ? 8.45 - (x-12.17)*1.33/2.93 : 8.54 - (x-12.17)*1.27/4.03);
      const inset = (x, y, depth) => [dir*x, y, flank(x) + side*depth];
      const slit = (x, w, bottom, top, depth, color) => {
        const points = [inset(x,bottom,depth), inset(x+w,bottom,depth), inset(x+w,top,depth), inset(x,top,depth)];
        face(dir < 0 ? points.reverse() : points, color);
      };
      slit(12.58,2.41,-1.12,.18,.03,soot);
      for (let j = 0; j < 4; j++) slit(12.8+j*.52,.23,-1.06,.12,.07,0x707178);
      slit(12.62,.99,.26,.43,.04,ivory);
    }
  }
  return b.finish();
}

export function mountNestCarrierBays(hull, flownRadius = 1) {
  rails ??= launchBays();
  const mesh = new THREE.Mesh(rails, gunSteelMaterial);
  mesh.userData.keepSeparate = true;
  mesh.name = 'Nest Carrier launch bays';
  mesh.scale.setScalar(flownRadius / R);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  hull.add(mesh);
  return mesh;
}
