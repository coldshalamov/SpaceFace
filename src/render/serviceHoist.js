// Paired ore hoists still sunk into the service cut. No. 9 ran downhill.
// Each cage, rope core, number plate and claw shares one cold steel draw.
import { Mesh } from 'three';
import { Surface } from './machinedSurface.js';
import { getGeometry } from './visualResources.js';
import { claw, guard, yoke } from './serviceHoist.generated.js';

const ALLOY = 0xa7b5b6, GRIT = 0x485463, WEB = 0x344250, OIL = 0x191d28;
const ENAMEL = 0xe58a25, WORN = 0xf7bd60, WIRE = 0xb56b39, SALT = 0xeee2bf;

function press(out, { vertices, indices }, coat, edge) {
  const first = out.positions.length / 3;
  const paint = [coat, GRIT, OIL, edge];
  for (let i = 0; i < vertices.length; i += 4) {
    const packed = vertices[i + 3];
    const c = out.paint.setHex(paint[packed & 3]).multiplyScalar((packed >> 2) / 255);
    // The export is Y-up. Rotate +90 about X to face into the mine.
    out.positions.push(vertices[i], -vertices[i + 2], vertices[i + 1]);
    out.colors.push(c.r, c.g, c.b);
  }
  for (const index of indices) out.indices.push(first + index);
}

function ring(x, y, z, r, n) {
  const points = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2 * Math.PI / n;
    points.push([x + r * Math.cos(a), y + r * Math.sin(a), z]);
  }
  return points;
}

function pin(out, x, y, start, end, radius, paint, count = 6) {
  const face = ring(x, y, end, radius, count);
  out.sleeve(ring(x, y, start, radius, count), face, paint, .29);
  out.face(face, paint, .84);
}

// Recessed stencil. The open gap at the waist is the bridge on the
// stamping die. The same bay number reads from either wall.
function stencil(out) {
  function stripe(x0, y0, x1, y1, width, color = SALT, z = 33.6) {
    const k = .5 * width / Math.hypot(x1 - x0, y1 - y0);
    const u = (y1 - y0) * k, v = (x0 - x1) * k;
    out.face([[x0+u,y0+v,z], [x1+u,y1+v,z], [x1-u,y1-v,z], [x0-u,y0-v,z]], color);
  }
  out.face([[68,-52,33.3],[193,-52,33.3],[219,-29,33.3],[219,53,33.3],[68,53,33.3]], WEB);
  for (const x of [105, 177]) {
    stripe(x-18, 36, x+18, 36, 13);
    stripe(x+22, 35, x+22, -30, 14);
    stripe(x-18, -36, x+18, -36, 13);
    stripe(x-22, 30, x-22, 2, 14);
    if (x === 105) stripe(x-22, -4, x-22, -30, 14);
    else stripe(x-21, -4, x+19, -4, 12);
  }
  for (let x = 85; x < 177; x += 21) stripe(x, -84, x+13, -62, 12, OIL);
}

function rope(out, broken) {
  // Cable leaves the crown tangentially. Its far end is pulled out of
  // the anchorage below the broken guard on the south wall.
  const path = broken
    ? [[-86,66,35],[-191,55,34],[-221,-20,33],[-204,-109,39],[-131,-177,47],[-88,-180,22]]
    : [[-86,66,35],[-191,64,35],[-228,48,34],[-258,-11,33],[-247,-150,30],[-218,-212,-255]];
  let previous;
  for (let i = 0; i < path.length; i++) {
    const [x,y,z] = path[i];
    const a = path[i-1] || path[i], b = path[i+1] || path[i];
    const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
    const xy = Math.hypot(dx,dy), length = Math.hypot(xy,dz);
    const u = 8 / xy, v = 8 * dz / (xy * length), w = 8 * xy / length;
    const rim = [[x-dy*u,y+dx*u,z], [x-dx*v,y-dy*v,z+w],
      [x+dy*u,y-dx*u,z], [x+dx*v,y+dy*v,z-w]];
    if (previous) out.sleeve(previous, rim, WIRE, .68);
    previous = rim;
  }
  if (broken) out.face(previous, WORN);
}

export function serviceHoistGeometry(broken) {
  const out = new Surface();
  // The steel shafts go through the outer shoulders into uncut stone.
  for (const x of [-252, 248]) for (const y of [-58, 67]) {
    pin(out, x, y, -352, 8, 34, WEB, 8);
  }
  press(out, yoke, broken ? 0x78463a : 0x42717a, ALLOY);
  const x = -79, y = 0;
  pin(out, x, y, -35, 13, 101, OIL, 16);
  pin(out, x, y, 12, 24, 94, GRIT, 16);
  pin(out, x, y, 24, 43, 72, WIRE, 20);
  rope(out, broken);
  if (!broken) {
    press(out, claw, ENAMEL, WORN);
    pin(out, -253, 78, 46, 57, 13, ALLOY);
    pin(out, -253, -83, 46, 57, 13, ALLOY);
  }
  // Through bolts, keyed axle and a dark bore. The jammed capstan on
  // the south side has thrown the front cheek and most of the dog teeth.
  pin(out, x, y, 42, 50, broken ? 50 : 91, broken ? OIL : 0x96856c, 16);
  if (!broken) pin(out, x, y, 49, 51, 78, WEB, 16);
  pin(out, x, y, 49, 67, 43, broken ? GRIT : ENAMEL, 10);
  pin(out, x, y, 66, 76, 23, ALLOY);
  pin(out, x, y, 76, 77, 12, OIL);
  for (let i = 0; i < 8; i++) {
    if (broken && i > 2) continue;
    const a = Math.PI * i / 4;
    pin(out, x + 62*Math.cos(a), y + 62*Math.sin(a), broken ? 42 : 50, 58, 8, ALLOY);
  }
  press(out, guard, broken ? 0xb14c25 : ENAMEL, WORN);
  stencil(out);
  pin(out, 243, -51, 32, 41, 9, ALLOY);
  pin(out, 252, 66, 32, 39, 7, ALLOY);
  return out.geometry(true);
}

// Seat after the authored rock has been fitted. The quarry's physical
// proxy and the usable width of the service cut stay exactly as authored.
export function mountServiceHoist(group, role, material) {
  const broken = role === 'shoulder_south';
  if (!broken && role !== 'shoulder_north') return;
  const geometry = getGeometry('service-cut:' + role, () => serviceHoistGeometry(broken));
  const kit = new Mesh(geometry, material);
  kit.name = broken ? 'NinthMouth_ShearedWinch' : 'NinthMouth_BrakedWinch';
  const k = 1 / group.scale.x;
  if (broken) kit.rotation.y = Math.PI;
  kit.scale.setScalar(k / 12);
  kit.position.set(broken ? -17 : 24, broken ? 19 : 23, broken ? -87 : 86)
    .sub(group.position).multiplyScalar(k);
  kit.receiveShadow = true;
  group.add(kit);
}
