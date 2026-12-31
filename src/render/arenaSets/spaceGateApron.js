// A jump ring's launch apron, in the unlit space between the rim and the
// incoming wave. One casting per gate, shared across every approach bearing.
import * as THREE from 'three';
import { THRESHOLD_WIDTH, THRESHOLD_THICKNESS, THRESHOLD_FAR_WU, THRESHOLD_NEAR_WU } from './circuitSignage.js';

export function gateApronGeometry(cryo) {
  const position = [], color = [], index = [];
  const tint = new THREE.Color();
  const depth = THRESHOLD_FAR_WU - THRESHOLD_NEAR_WU;
  // Across the gate, inward along the wave runway, and height above the sill.
  // The parent instance already supplies the dimensions and gate bearing.
  let side = 1;
  function vertex(x, t, h, hex) {
    position.push(Math.round(32767 * side * x / THRESHOLD_WIDTH),
      Math.round(32767 * (0.5 + h / THRESHOLD_THICKNESS)), Math.round(32767 * (0.5 - t / depth)));
    tint.setHex(hex);
    color.push(Math.round(tint.r * 65535), Math.round(tint.g * 65535), Math.round(tint.b * 65535));
    return position.length / 3 - 1;
  }
  function row(a, b, t, h, hex, rake = 0) {
    return [vertex(a, t, h, hex), vertex(b, t + rake, h, hex)];
  }
  function triangle(a, b, c) {
    if (side > 0) index.push(a, b, c);
    else index.push(a, c, b);
  }
  function strip(...rows) {
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = rows[i - 1], [d, c] = rows[i];
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  const pocket = 0x090e14, skirt = 0x121a22, steel = 0x26313a;
  // The lamp grazes the rack, not the whole runway. Cryo has safety-ochre
  // insulated shoes, the Rift has a pair of long, bare induction rails.
  const spill = cryo ? 0x694528 : 0x285367;
  const paint = cryo ? 0xaa6932 : 0x466578;
  const wear = cryo ? 0xc49760 : 0x7994a1;
  const bottom = -THRESHOLD_THICKNESS;
  const rear = row(-88, 88, 0, bottom, pocket);
  const front = row(-88, 88, depth, bottom, pocket);
  // Recess the continuous light in the rolled lip just behind the rack.
  const tray = [row(-88, 88, 0, -0.5, steel), row(-88, 88, 127, -0.5, pocket),
    row(-88, 88, 128, 0.45, spill), row(-88, 88, 130, 0.45, spill),
    row(-88, 88, depth, 0, skirt)];
  strip(rear, ...tray, front, rear);

  for (const hand of [1, -1]) {
    side = hand;
    const endCap = side === 1 ? 1 : 0;
    triangle(tray[0][endCap], rear[endCap], front[endCap]);
    for (let j = 1; j < tray.length; ++j) {
      triangle(tray[j - 1][endCap], front[endCap], tray[j][endCap]);
    }
    // Three overlapping armour leaves. The folded seams point into the room;
    // keep the broad dark field quiet under the number and crew tag.
    const wornEdge = side > 0 ? (cryo ? 0x655849 : 0x4a616e) : 0x3b434b;
    for (let i = 0; i < 3; ++i) {
      const t = i * 41 + 9;
      strip(row(0, 51, t, -0.5, 0x19222b, -7), row(0, 51, t + 37, 0.3, 0x202a35, -7));
      strip([vertex(0, t + 37, 0.3, steel), vertex(51, t + 30, 0.3, wornEdge)],
        row(0, 51, t + 39.5, -0.5, pocket, -7));
    }

    // Polished return rod visible between battered clamp shoes. Their
    // raked trailing edges and broad stripes share the wave direction.
    strip(row(66, 73, 2, -0.2, 0x32424f), row(66, 73, 80, -0.2, 0x52616c));
    strip(row(64, 66, 2, -0.2, 0x778590), row(64, 66, 80, -0.2, steel));
    const rake = cryo ? -8 : -14;
    for (const t of [17, 44, 71]) {
      const end = t + (cryo ? 23 : 19);
      const belt = t + (cryo ? 10 : 7);
      strip(row(58, 82, t, -0.45, pocket, rake), row(55, 87, t + 3, 0.55, steel, rake));
      strip(row(55, 87, t + 3, 0.55, wear, rake), row(55, 87, belt, 0.55, paint, rake));
      if (t === 71) {
        // The last shoe is the ram housing. Its flat cheek takes Kiln's
        // 36-unit tag at (59,100), with all vents outboard of the paint.
        strip(row(55, 87, belt, 0.55, steel, rake), row(55, 87, 118, 0.55, 0x1b242c),
          row(60, 82, 125, -0.45, pocket));
        for (const slot of [88, 98, 108]) {
          strip(row(79, 85, slot, 0.72, pocket), row(79, 85, slot + 4, 0.72, skirt));
        }
        continue;
      }
      strip(row(55, 87, belt, 0.55, 0x34424b, rake), row(55, 87, end - 5, 0.55, steel, rake),
        row(59, 83, end, -0.45, pocket, rake));
      strip(row(60, 75, end - 11 + 5 * rake / 32, 0.65, pocket, 15 * rake / 32),
        row(60, 75, end - 8 + 5 * rake / 32, 0.65, skirt, 15 * rake / 32));
    }
    // Leave real air between the eight teeth for the low chase view.
    for (let i = 0; i < 4; ++i) {
      const x = 11 + 22 * i;
      // Insulated cleats on the ice runway. In the Rift the outer
      // induction teeth hook back in pairs toward the long centre rails.
      const half = cryo ? 7.5 : 5.5;
      const tip = cryo ? 6.4 : 3.3;
      const offset = cryo ? 0 : (i % 2 ? -2 : 2);
      const reach = cryo ? 142 : 142 - i * 1.4;
      const root = row(x - half, x + half, 132, 0, spill);
      const toe = row(x - half, x + half, reach - 3, 0, steel);
      const bevel = row(x + offset - tip, x + offset + tip, reach, -1.6, wear);
      const foot = row(x + offset - tip, x + offset + tip, reach, bottom, skirt);
      const base = row(x - half, x + half, 132, bottom, skirt);
      strip(root, toe, bevel, foot, base);
      strip([root[1], base[1]], [toe[1], foot[1]]);
      strip([base[0], root[0]], [foot[0], toe[0]]);
      triangle(toe[1], foot[1], bevel[1]);
      triangle(toe[0], bevel[0], foot[0]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  // Instance-local coordinates stay within [-1,1]. At full gate width the
  // packed step is 0.0054 world units, well below the thinnest clearance.
  geometry.setAttribute('position', new THREE.Int16BufferAttribute(position, 3, true));
  // Preserve the dark-end gradients when converted to linear colour.
  geometry.setAttribute('color', new THREE.Uint16BufferAttribute(color, 3, true));
  geometry.setIndex(index);
  return geometry;
}
