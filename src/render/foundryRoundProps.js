// The targets live in physics for the whole round. Make them readable through the
// overhead lens and through the nose camera, including when a drum is on the Line.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { getGeometry } from './visualResources.js';
import { PL68_TUNING } from '../systems/plants/pl68Leftovers.js';

const IRON = [0.24, 0.31, 0.39];
const WEAR = [1.55, 1.66, 1.72];
const OXIDE = [1.62, .086, .049];
const LACQUER = [2.21, .159, .072];
const OCHRE = [2.45, 1.42, .19];
const BRASS = [1.34, .7, .29];
const BURNISHED = [2.13, 1.38, .66];
const PATINA = [.37, .33, .25];

// Map the milled bands onto bare steel on the existing vessel sheet. A whole
// strip of that same sheet carries the warning paint on the drum's shoulders.
function fitting(geo, tint, u = .09, v = .20, width = .29, height = .10) {
  const uv = geo.getAttribute('uv');
  const colors = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u + width * uv.getX(i), v + height * uv.getY(i));
    colors.set(tint, i * 3);
  }
  return geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// A turned part is a sequence of ruled bands. Keep a sharp edge between cuts
// and a smooth normal around the circumference, including the seam.
function rawBand(parts, tint, bottom, top, y0, y1, segments) {
  const geo = new THREE.CylinderGeometry(top, bottom, y1 - y0, segments, 1, true)
    .translate(0, (y0 + y1) * .5, 0);
  // CylinderGeometry computes outward normals even on a descending cut.
  if (y1 < y0) {
    const n = geo.attributes.normal.array;
    for (let i = 0; i < n.length; ++i) n[i] = -n[i];
  }
  parts.push(fitting(geo, tint, 0, 0, 1, 1));
  return geo;
}

function cut(parts, tint, bottom, top, y0, y1, segments, faceScale = .107) {
  const geo = rawBand(parts, tint, bottom, top, y0, y1, segments);
  // Keep concentric cuts continuous across a dish. For the upright walls
  // unroll a strip of stock instead, preserving the width of the tool marks.
  const { position, uv } = geo.attributes;
  const height = y1 - y0, taper = top - bottom;
  const circumference = Math.PI * (top + bottom);
  // Read the bare strip in both directions around the two half turns.
  // The stock ends before the three black witness cuts on the sheet.
  // Both edges of the seam then land on the very same texel.
  const [left, row, width, rows] = STOCK;
  const depth = Math.hypot(height, taper) * 2 * width / circumference;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(height) > 1.25 * Math.abs(taper)) {
      const turn = Math.abs(uv.getX(i)*2 - 1);
      uv.setXY(i, (left + turn*width)/512, 1 - (row + rows/2 + (.5-uv.getY(i))*depth)/512);
    } else {
      uv.setXY(i, .47 + position.getX(i)*faceScale, .25 + position.getZ(i)*faceScale);
    }
  }
  return geo;
}

// One end of a red barrel. Each course starts where the last one ends,
// including the safety band. Leave no second wall under the crimp.
function pressureHead() {
  const half = [], sides = 16;
  let radius = .64, height = .445;
  function band(tint, r, y, foot, edge) {
    // The upright walls of the bung need a separate strip.
    const socket = height > .65 && Math.abs(y - height) > Math.abs(r - radius);
    const { position, color, uv } = (socket ? cut : rawBand)(half, tint, radius, r, height, y, sides).attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i), h = position.getY(i);
      // Four folded dogs at 45 degrees bite into the lacquer. Keep the
      // spaces between them bright red, even when the drum turns over.
      const underDog = h > .39 && h < .6 && Math.abs(Math.abs(x) - Math.abs(z)) < .04;
      const k = (i <= sides ? edge : foot) * (underDog ? .27 : 1);
      color.setXYZ(i, tint[0] * k, tint[1] * k, tint[2] * k);
      // Continuous scuffed stock across the dish and into the socket.
      if (socket) continue;
      if (height > .65) uv.setXY(i, .45 + x * .14, .25 + z * .14);
      else uv.setXY(i, (i % (sides + 1)) / sides, .19 + (h - .445) * .42);
    }
    radius = r;
    height = y;
  }
  band(SOCKET, .678, .479, .36, 1);
  band(IRON, .678, .545, .52, 1.75);
  band(OXIDE, .567, .666, .16, .81);
  band(WEAR, .524, .702, .37, .72);
  band(IRON, .482, .679, 1, .3);
  band(OXIDE, .292, .709, .97, .39);
  band(IRON, .253, .806, .29, 1.24);
  band(WEAR, .211, .815, .96, .64);
  band(IRON, .186, .744, .77, .16);
  half.push(fitting(new THREE.CircleGeometry(.186, sides), SOCKET, .4, .19, .1, .1)
    .rotateX(-Math.PI / 2).translate(0, .744, 0));
  return half;
}

function drumHardware() {
  const positions = [], colors = [], uv = [], indices = [];
  function face(points, tint, gain, crown = false) {
    const start = positions.length / 3;
    if (!crown) mapCut(uv, points);
    for (const [i, p] of points.entries()) {
      positions.push(...p);
      const k = gain[i];
      colors.push(tint[0] * k, tint[1] * k, tint[2] * k);
      if (crown) uv.push(.47 + .14 * p[0], .24 + .14 * p[2]);
      if (i > 1) indices.push(start, start + i - 1, start + i);
    }
  }
  // The black and amber cuts share a diagonal on each flat. Keep them
  // flush so the stripe survives distance and a missing texture alike.
  for (let i = 0; i < 16; i++) {
    function point(t, r, y) {
      const a = i * Math.PI / 8, b = a + Math.PI / 8;
      return [r * ((1-t)*Math.sin(a) + t*Math.sin(b)), y, r * ((1-t)*Math.cos(a) + t*Math.cos(b))];
    }
    const lo = t => point(t, .619, .323), hi = t => point(t, .64, .445);
    face([lo(0), lo(.27), hi(.73), hi(0)], i % 2 ? OCHRE : SOCKET, [.87, .91, .51, .44]);
    face([lo(.27), lo(1), hi(1), hi(.73)], i % 2 ? SOCKET : OCHRE, [.91, .87, .44, .51]);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) * Math.PI / 2;
    const rail = x => [[.41, .618], [.47, .708], [.54, .708], [.61, .588]].map(([y, z]) =>
      [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)]);
    const l = rail(-.076), r = rail(.076);
    face([l[0], r[0], r[1], l[1]], IRON, [.18, .18, 1, 1]);
    face([l[1], r[1], r[2], l[2]], i % 2 ? BURNISHED : WEAR, [.55, .81, .72, .48]);
    face([l[2], r[2], r[3], l[3]], IRON, [1, 1, .16, .16]);
    face(l, IRON, [.24, 1, 1, .21]);
    face(r.reverse(), IRON, [.21, 1, 1, .24]);
  }
  // Two raised halves leave a real key slot below the protective rim.
  for (const s of [-1, 1]) {
    const crown = [], base = [], light = [];
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * .675, x = s * Math.cos(a), z = -s * Math.sin(a);
      crown.push([x * .163, .791, z * .163]);
      base.push([x * .177, .738, z * .177]);
      light.push(.76 + .39 * Math.cos(a));
    }
    face(crown, OCHRE, light, true);
    for (let i = 0; i < crown.length; ++i) {
      const j = (i + 1) % crown.length;
      face([base[i], base[j], crown[j], crown[i]], j === 0 ? IRON : BRASS, [.2, .2, 1, 1]);
    }
  }
  // Fold the warning diamond over the two facets meeting on the spine.
  const mark = (x, y, lift) => [x, y, .619 + lift - Math.abs(x) * Math.tan(Math.PI / 16)];
  for (const [w, lift, tint] of [[.237, .004, SOCKET], [.209, .009, [2.75, 1.65, .36]]]) {
    const bottom = mark(0, -w, lift), top = mark(0, w, lift);
    face([bottom, mark(w, 0, lift), top], tint, [.84, 1, 1]);
    face([bottom, top, mark(-w, 0, lift)], tint, [.84, 1, .91]);
  }
  // A split flame stencil follows the crease instead of sinking through it.
  for (const side of [-1, 1]) {
    const flame = [[0,-.109],[.071,-.076],[.103,-.017],[.081,side > 0 ? .061 : .034],[.033,.018],[.047,.085],[0,.145]];
    if (side < 0) flame.reverse();
    const points = flame.map(([x,y]) => mark(side*x, y, .016));
    const center = mark(0, -.024, .016);
    const start = positions.length / 3;
    for (const [i, p] of [center, ...points].entries()) {
      positions.push(...p);
      colors.push(.012, .016, .019);
      uv.push(.45 + .3*p[0], .25 + .3*p[1]);
      if (i > 1) indices.push(start, start + i - 1, start + i);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function pressureDrum() {
  // Wrap the battered lower row twice. The riveted plates sit behind the
  // placards and their three inspection cuts stay clear of the stencil.
  const shell = new THREE.CylinderGeometry(.619, .619, .646, 8, 1, true, -Math.PI/2, Math.PI);
  fitting(shell, OXIDE, 0, 1 - 442/512, 1, 122/512);
  const { color } = shell.attributes;
  const wear = [.38, .63, .69, .97, .71, .85, .6, .52, .38];
  for (let i = 0; i < color.count; ++i) {
    const k = wear[i % 9];
    color.setXYZ(i, k * OXIDE[0], k * OXIDE[1], k * OXIDE[2]);
  }
  const half = mergeCompatibleGeometries([shell, ...pressureHead(), drumHardware()]);
  return mergeCompatibleGeometries([half, half.clone().rotateX(Math.PI)]).rotateX(-Math.PI / 2);
}

export function buildVolatileDrum(entity, enamel) {
  const root = new THREE.Group();
  const drum = new THREE.Mesh(getGeometry('swarm:volatile-drum', pressureDrum), enamel);
  root.name = 'VolatileBarrel';
  drum.name = 'Red pressure drum and locking bands';
  drum.castShadow = drum.receiveShadow = true;
  drum.scale.setScalar(entity.radius || 7);
  root.userData.kind = entity.type;
  root.add(drum);
  return root;
}

// The tape runs over two folded edges. Measure the creases along the strip
// so the warning marks wrap down the side without collapsing at the turn.
function repairTape(side) {
  const tape = new THREE.PlaneGeometry(1, .151, 6, 2).rotateX(-Math.PI/2);
  const { position, uv } = tape.attributes;
  const over = side > 0;
  const heights = over ? [.642, .626, .58, .483] : [.614, .61, .58, .473];
  const lengths = [0, .514, .616, .72];
  const turn = side*.74;
  const halfFacet = Math.PI/16;
  const skew = turn - side*Math.PI/4;
  for (let i = 0; i < position.count; i++) {
    const edge = Math.abs(i%7 - 3), sign = Math.sign(i%7 - 3);
    const z = position.getZ(i) - side*.043;
    // At each wrap the two neighbouring facets meet at the 45 degree
    // vertex. Intersect the strip with the actual flat on either side.
    const radius = .59 + (heights[edge] - .44)*.2 + .005;
    const atFlat = a => (radius*Math.cos(halfFacet) - sign*z*Math.sin(a)) / Math.cos(a);
    const x = edge < 2 ? edge*.514 : Math.min(atFlat(skew - halfFacet), atFlat(skew + halfFacet));
    position.setXYZ(i, sign*x, heights[edge], z);
    uv.setXY(i, .5 + sign*lengths[edge]*.678, .242 + (uv.getY(i)-.5)*.102);
  }
  tape.computeVertexNormals();
  return fitting(tape, over ? OCHRE : [2.65,2.48,1.97], 0,0,1,1).rotateY(turn);
}

// The nuisance on the rail is a flying public address horn. Its motor pods
// double as earphones. The repair crew tapes the cracked flare back together.
function loudhailer(taped) {
  const porcelain = [2.92, 2.56, 1.79];
  const soot = [.058, .079, .11];
  const parts = [];
  // Sample one worn ingot across the flare. The coil casts a shadow in
  // the throat and the raised red rim catches against the deck.
  function band(tint, r0, r1, y0, y1, n, start, end, xOffset = 0) {
    const g = cut(parts, tint, r0, r1, y0, y1, n, xOffset ? .5 : .17);
    const { position, color } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const k = i > n ? start : end;
      color.setXYZ(i, tint[0]*k, tint[1]*k, tint[2]*k);
    }
    if (xOffset) g.translate(xOffset, 0, 0);
  }
  // The caps and all cuts share one rim. A decagon leaves slits against
  // the flare and a quarter turn puts its cap vertices between the corners.
  const sides = 16;
  band(IRON, .27, .39, -.64, -.49, sides, .58, 1.25);
  band(OCHRE, .39, .39, -.49, -.255, sides, 1, .65);
  band(WEAR, .39, .25, -.255, -.133, sides, .75, .39);
  band(IRON, .25, .25, -.133, .024, sides, .33, .76);
  parts.push(fitting(new THREE.CircleGeometry(.27, sides), IRON,.35,.14,.225,.225)
    .rotateX(Math.PI / 2).translate(0, -.64, 0));
  band(porcelain, .25, .59, .024, .44, sides, .54, 1);
  band(OXIDE, .59, .616, .44, .57, sides, .72, 1.21);
  band(porcelain, .616, .524, .57, .598, sides, .93, .81);
  band(WEAR, .524, .3, .598, .243, sides, .84, .19);
  band(soot, .3, .129, .243, .232, sides, .93, .62);
  band(IRON, .129, .196, .232, .424, sides, .36, 1.33);
  band(OCHRE, .196, .131, .424, .489, sides, .6, 1.23);
  band(OCHRE, .131, .061, .489, .478, sides, 1, .56);
  parts.push(fitting(new THREE.CircleGeometry(.061, sides), soot,.41,.2,.11,.11)
    .rotateX(-Math.PI/2).translate(0, .478, 0));
  // Six folded tabs crimp the porcelain flare into its red rim.
  // Leave the diagonals free for the repair on the following round.
  for (const i of [0, 1, 7, 8, 9, 15]) {
    const angle = i * Math.PI/8;
    parts.push(casting(0,.551,.61,.074,.107,.032,IRON).rotateY(angle));
    parts.push(casting(0,.592,.57,.074,.035,.109,BRASS).rotateY(angle));
  }

  for (const s of [-1, 1]) {
    const x = s * .714;
    parts.push(casting(s*.465,-.26,0,.31,.156,.238,WEAR));
    // Side cans with a rolled mouth and a recessed cut-out switch.
    band(IRON, .095, .213, -.496, -.395, 8, .62, 1.42, x);
    band(IRON, .213, .213, -.395, -.08, 8, .78, 1.07, x);
    band(OCHRE, .213, .191, -.08, -.02, 8, .74, 1.13, x);
    band(WEAR, .191, .129, -.02, -.026, 8, 1, .62, x);
    band(soot, .129, .102, -.026, -.051, 8, 1, .61, x);
    band(OXIDE, .102, .079, -.051, -.009, 8, .79, 1.23, x);
    parts.push(fitting(new THREE.CircleGeometry(.079, 8), LACQUER,.39,.18,.14,.14)
      .rotateX(-Math.PI/2).translate(x, -.009, 0));
    parts.push(fitting(new THREE.CircleGeometry(.095, 8), soot,.39,.18,.14,.14)
      .rotateX(Math.PI/2).translate(x, -.496, 0));
    for (const z of [-.15,.15]) pinHead(parts,x,-.021,z,.029,IRON);
    // Heat slots on the outboard flat of the two amplifier housings.
    for (const y of [-.314,-.249,-.184]) {
      const angle = Math.PI/8;
      parts.push(casting(0,y,.197,.119,.032,.018,soot).rotateY(s*(Math.PI/2-angle)).translate(x,0,0));
    }
    if (taped) parts.push(repairTape(s));
  }
  return mergeCompatibleGeometries(parts).rotateX(.68);
}

export function buildHeckler(entity, enamel) {
  const root = new THREE.Group();
  const taped = !!entity.data?.tapedUp;
  const geo = getGeometry(taped ? 'swarm:horn-repaired' : 'swarm:horn', () => loudhailer(taped));
  const drone = new THREE.Mesh(geo, enamel);
  root.name = 'HecklerDrone';
  drone.name = taped ? 'Cross-taped speaker' : 'Rail loudspeaker';
  drone.scale.setScalar(entity.radius || 5);
  drone.castShadow = drone.receiveShadow = true;
  root.userData.kind = 'prop';
  root.add(drone);
  return root;
}

// Pixel windows on pressure-shell.webp, measured from the top left. Keep the
// stamped diagonals on guards, the grab handle on the service door and the
// three witness cuts on replaceable steel. All use the existing enamel draw.
const STOCK = [183, 333, 112, 95];
const PANEL = [159, 317, 194, 129];
const STRIPE = [39, 342, 122, 78];
const CATCH = [166, 206, 180, 111];
const SOCKET = [.052, .074, .096];

// A captive pin with a dark seat. The bevel and inset face share a ring,
// leaving 12 vertices per fastener in the merged casting.
function pinHead(parts, x, y, z, r, tint, angle = 0) {
  const positions = [], colors = [], uv = [], indices = [];
  for (let i = 0; i < 6; ++i) {
    const a = i * Math.PI / 3, u = Math.sin(a), v = Math.cos(a);
    positions.push(r*u, -r*.19, r*v, r*u*.64, r*.23, r*v*.64);
    colors.push(...SOCKET, ...tint);
    uv.push(.46 + u*.06,.24 + v*.06,.46 + u*.0384,.24 + v*.0384);
    const j = 2*i, next = (j+2)%12;
    indices.push(j,next,next+1, j,next+1,j+1);
    if (i > 1) indices.push(1,j-1,j+1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  parts.push(g.rotateX(angle).translate(x, y, z));
}

// Unfold each cut in its own plane. Projecting the entire extrusion through
// one skew plane used to smear the metal almost to a line on certain bevels.
function mapCut(uv, points, window) {
  const across = new THREE.Vector3(0,1,0), along = new THREE.Vector3(0,0,1);
  if (points.length <= 4) {
    const start = new THREE.Vector3().fromArray(points[0]);
    across.fromArray(points[1]).sub(start).normalize();
    along.fromArray(points.at(-1)).sub(start);
    along.addScaledVector(across, -along.dot(across)).normalize();
  }
  const offset = uv.length;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  const p = new THREE.Vector3();
  for (const point of points) {
    p.fromArray(point);
    const u = p.dot(along), v = p.dot(across);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    uv.push(u, v);
  }
  const [x, y, w, h] = window || STOCK;
  const du = u1 - u0, dv = v1 - v0;
  const rotate = dv > du;
  const scale = Math.min(324, w / Math.max(du, dv), h / Math.min(du, dv));
  const sx = window ? w : scale * Math.max(du, dv);
  const sy = window ? h : scale * Math.min(du, dv);
  for (let i = offset; i < uv.length; i += 2) {
    const u = (uv[i] - u0) / du - .5, v = (uv[i+1] - v0) / dv - .5;
    uv[i] = (x + w/2 + sx * (rotate ? v : u)) / 512;
    uv[i+1] = 1 - (y + h/2 + sy * (rotate ? -u : v)) / 512;
  }
}

function casting(x, y, z, w, h, d, tint) {
  const g = fitting(new THREE.BoxGeometry(w, h, d), tint);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i += 4) {
    const coords = [];
    mapCut(coords, [0, 1, 2, 3].map(j => position.array.subarray(3*(i+j), 3*(i+j+1))));
    uv.array.set(coords, 2*i);
  }
  return g.translate(x, y, z);
}

// Unroll the skirt at its mean diameter, then project both flat ends at
// that same scale. A hexagon stamped into a cap stays a hexagon.
function turned(top, base, height, sides, tint, open = false) {
  const g = fitting(new THREE.CylinderGeometry(top, base, height, sides, 1, open), tint, 0, 0, 1, 1);
  const { position, uv } = g.attributes;
  const length = Math.PI * (top + base), breadth = Math.hypot(height, top - base);
  const density = Math.min(.24 / length, .18 / breadth);
  for (let i = 0; i < uv.count; i++) {
    const skirt = i < 2 * (sides + 1);
    const u = skirt ? (uv.getX(i) - .5) * length : position.getX(i);
    const v = skirt ? (uv.getY(i) - .5) * breadth : position.getZ(i);
    uv.setXY(i, .47 + u * density, .25 + v * density);
  }
  return g;
}

// Sections along X: station, centre height and offset, half height and
// breadth, exposed colour and light. Keep the bevels sharp without a
// second skin under the paint. The short square sections are the cutters.
function forgedRail(rows, square = false, lip = null, finish = null) {
  const profile = square ? [[-1,-1],[1,-1],[1,1],[-1,1]]
    : [[-1,-.73],[-.63,-1],[.63,-1],[1,-.73],[1,.73],[.63,1],[-.63,1],[-1,.73]];
  const sides = square ? ['left','top','right','bottom'] : [null,'left',null,'top',null,'right',null,'bottom'];
  const positions = [], colors = [], uv = [], indices = [];
  function face(points, tint, window) {
    const start = positions.length / 3;
    mapCut(uv, points, window);
    for (const [i, [x,y,z,k]] of points.entries()) {
      positions.push(x,y,z);
      colors.push(tint[0]*k,tint[1]*k,tint[2]*k);
      if (i >= 2) indices.push(start, start+i-1, start+i);
    }
  }
  let prev;
  for (const [station, [x,y,z,h,w,tint,light]] of rows.entries()) {
    const ring = profile.map(([v,u]) => [x,y+h*v,z+w*u,light*(.77+.23*v)]);
    if (!prev) face([...ring].reverse(), tint, finish?.back);
    else for (let i = 0; i < ring.length; i++) {
      const j = (i+1) % ring.length;
      const edge = square ? i === 1 : i === 2 || i === 4;
      face([prev[i],prev[j],ring[j],ring[i]], edge && lip ? lip : tint, finish?.[station]?.[sides[i]]);
    }
    prev = ring;
  }
  face(prev, rows.at(-1)[5]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function sweeperChassis() {
  const enamel = [.095, 1.12, .89], mint = [.31, 1.9, 1.51];
  const parts = [
    forgedRail([[-.717,-.04,0,.13,.36,WEAR,1.2],[-.63,-.027,0,.233,.45,WEAR,1.13],
      [.18,-.027,0,.223,.45,enamel,.93],[.35,-.076,0,.133,.38,IRON,.41]],false, mint,
      {back: CATCH, 2: {top: PANEL}}),
    // The vent bed sinks to black between the folded silver louvres.
    forgedRail([[-.61,.18,0,.045,.32,PATINA,.5],[-.54,.22,0,.065,.36,PATINA,1],
      [-.216,.22,0,.065,.36,IRON,.31],[-.147,.19,0,.024,.31,enamel,.54]]),
    forgedRail([[.011,.198,0,.035,.278,IRON,.4],[.079,.246,0,.082,.327,IRON,.94],
      [.194,.246,0,.082,.327,IRON,.65],[.261,.209,0,.04,.26,OCHRE,1.1]],true,null,
      {2: {top: [31, 68, 150, 26]}}),
    // Raised threshold at the intake. A short run of paint at each end
    // marks the nip point and the blackened sill sits beneath the hopper.
    casting(-.064,.2,0,.15,.032,.62,SOCKET),
  ];
  for (const side of [-1, 1]) {
    parts.push(fitting(new THREE.PlaneGeometry(.201,.124), OCHRE, .08,.18,.23,.145)
      .rotateX(-Math.PI/2).rotateY(Math.PI/2).translate(-.064,.217,side*.197));
  }
  for (let i = 0; i < 6; ++i) {
    // Two exposed faces per folded vent. Both feet disappear into the bed.
    const z = (i-2.5)*.105;
    parts.push(fitting(new THREE.PlaneGeometry(.297,.073),WEAR,.343,.169+i*.024,.245,.06)
      .rotateX(-.94).translate(-.373,.301,z+.011));
    parts.push(fitting(new THREE.PlaneGeometry(.297,.052),IRON,.36,.21,.22,.039)
      .rotateX(-2.54).translate(-.373,.301,z-.033));
  }
  // Strap the six louvres into their frame instead of leaving free ends.
  for (const x of [-.52,-.226]) {
    parts.push(casting(x,.305,0,.044,.053,.672,IRON));
    for (const side of [-1, 1]) pinHead(parts,x,.333,side*.296,.027,BRASS);
  }
  for (const s of [-1, 1]) {
    // Dark continuous track, swept mudguard and a tapered arm over the axle.
    const outer = s < 0 ? 'left' : 'right';
    parts.push(forgedRail([[-.675,-.122,0,.082,.079,IRON,.46],[-.53,-.155,0,.1615,.087,IRON,1],
      [.124,-.155,0,.1615,.087,IRON,.89],[.235,-.122,0,.082,.074,IRON,.39]],true,null,
      {2: {[outer]: PANEL}}).translate(0,0,s*.525));
    for (let i = 0; i < 5; i++) {
      parts.push(casting(-.46+i*.129,-.288,s*.525,.095,.057,.194,PATINA));
    }
    parts.push(forgedRail([[-.685,.016,0,.032,.06,IRON,.63],[-.526,.054,0,.07,.093,IRON,.86],
      [.133,.054,0,.07,.093,enamel,.97],[.245,.01,0,.035,.059,OCHRE,.95]], false, mint,
      {2: {top: [149, 319, 213, 46]}, 3: {top: STRIPE}}).translate(0,0,s*.5305));
    for (const x of [-.45,.061]) pinHead(parts,x,.126,s*.5305,.037,WEAR);
    parts.push(forgedRail([[.113,-.066,0,.084,.035,IRON,.3],[.54,-.082,0,.09,.035,OCHRE,1.08],
      [.693,-.082,0,.049,.024,OCHRE,.71]], true,null,{1: {[outer]: STRIPE}}).translate(0,0,s*.553));
    for (const x of [-.45,.08,.55]) {
      const y = x>.5 ? -.082 : -.161;
      parts.push(turned(.073,.097,.081,6,WEAR,true).rotateX(s*Math.PI/2).translate(x,y,s*.611));
      pinHead(parts,x,y,s*.634,.1,x>.5 ? BURNISHED : BRASS,s*Math.PI/2);
    }
  }
  // A screwed-down grease filler over the drive end of the roller.
  parts.push(turned(.113,.119,.144,8,SOCKET).translate(.131,.292,-.20));
  parts.push(turned(.087,.109,.078,8,OCHRE).translate(.131,.401,-.20));
  parts.push(casting(.131,.44,-.2,.131,.022,.032,IRON));
  return mergeCompatibleGeometries(parts);
}

function sweeperBrush() {
  const parts = [turned(.142,.142,1.04,10,IRON).rotateX(Math.PI/2)];
  // Each vane folds back to the centre to draw filings inward. A wide
  // dark root seats inside the drum and a narrow worn lip clears the deck.
  for (let i = 0; i < 10; ++i) {
    const tint = i % 5 ? PATINA : OCHRE;
    parts.push(forgedRail([[-.484,.166,-.05552,.0505,.027,tint,.53],
      [0,.166,.05552,.0505,.027,tint,1.1],[.484,.166,-.05552,.0505,.027,tint,.53]],true,i%5?BRASS:OCHRE)
      .rotateY(-Math.PI/2).rotateZ(i*Math.PI/5));
  }
  return mergeCompatibleGeometries(parts);
}

export function buildJanitor(entity, enamel) {
  const root = new THREE.Group();
  root.name = 'ScrapSweeper';
  root.userData.kind = 'prop';
  const body = new THREE.Mesh(getGeometry('swarm:janitor', sweeperChassis), enamel);
  body.scale.setScalar(entity.radius || 8);
  body.name = 'Mint collector and track guards';
  body.castShadow = body.receiveShadow = true;
  const brush = new THREE.Mesh(getGeometry('swarm:janitor-brush', sweeperBrush), enamel);
  brush.name = 'Scrap intake roller';
  brush.userData.animated = root.userData.animated = true;
  brush.position.set(.55, -.082, 0);
  body.add(brush);
  root.add(body);
  // Roll only as the actual sweeper crosses the deck. The brush stops
  // during a hit stop or pause and reverses on its return trip.
  brush.onBeforeRender = () => {
    const angle = -root.position.x / (.216 * body.scale.x);
    if (brush.rotation.z === angle) return;
    brush.rotation.z = angle;
    brush.updateMatrixWorld(true);
  };
  return root;
}

function jawHinge() {
  const parts = [
    forgedRail([[-.878,0,0,.121,.295,OXIDE,.96],[-.786,0,0,.196,.346,OXIDE,1.12],
      [-.601,0,0,.205,.363,IRON,.69],[-.355,0,0,.205,.363,IRON,.93],
      [-.267,0,0,.153,.32,IRON,.37]],false,PATINA,
      {back: [31, 341, 135, 80], 3: {left: PANEL, right: PANEL}}),
    // A rolled keeper behind the pivots and a raised housing for the live gauge.
    forgedRail([[-.723,.2,0,.018,.288,IRON,.42],[-.672,.2,0,.047,.326,WEAR,1.03],
      [-.602,.2,0,.022,.303,IRON,.3]],true),
    forgedRail([[-.451,.206,0,.027,.304,IRON,.23],[-.4,.237,0,.047,.32,IRON,.73],
      [-.33,.237,0,.047,.32,IRON,.92],[-.296,.209,0,.016,.29,PATINA,.58]],true),
  ];
  for (let i = 0; i < PL68_TUNING.maxSnaps; ++i) {
    parts.push(casting(0,0,0,.138,.083,.086,BRASS).rotateZ(.31)
      .translate(-.787,.181,.184*(i-1)));
  }
  for (const sign of [-1, 1]) {
    // Dark sockets around the bronze hex heads separate the moving arms.
    parts.push(turned(.136,.161,.495,8,SOCKET)
      .translate(-.492,0,sign*.165));
    parts.push(turned(.082,.107,.038,6,BURNISHED)
      .translate(-.492,.266,sign*.165));
    pinHead(parts,-.492,.286,sign*.165,.058,IRON);
    // Cotter access on each side of the spring block, below the charge bar.
    pinHead(parts,-.49,0,sign*.365,.087,WEAR,sign*Math.PI/2);
  }
  return mergeCompatibleGeometries(parts);
}

function shearBlade() {
  // Broad root, narrow throat, then a hooked, ground tip. The matching
  // underside shows on the opposite arm when the pivot flips through X.
  const hazard = {top: STRIPE, bottom: STRIPE};
  const paint = {top: PANEL, bottom: PANEL, left: PANEL, right: PANEL};
  const parts = [forgedRail([[.02,0,0,.084,.085,IRON,.23],
    [.243,0,.023,.131,.135,IRON,.48],[.344,0,.023,.131,.135,OCHRE,1.11],
    [.372,0,.022,.13,.134,SOCKET,.72],[.788,0,.016,.115,.12,LACQUER,.9],
    [1.028,0,.004,.104,.107,OXIDE,1.11],[1.058,0,.002,.102,.106,SOCKET,.64],
    [1.197,0,-.022,.102,.113,WEAR,.9],[1.2828,0,-.119,.059,.064,WEAR,1.31]],
    false,null,{2: hazard, 4: paint, 5: paint})];
  // Through-bolts on both faces retain the rack. Fit to the taper and
  // leave the throat free, including when the shears come together.
  for (const side of [-1, 1]) {
    for (const [x,h] of [[.45,.129],[.945,.11]]) {
      pinHead(parts,x,side*h,.019,.046,BURNISHED,side < 0 ? Math.PI : 0);
    }
  }
  for (let i = 0; i < 5; ++i) {
    // Rake the cutting flats back toward the pin. Recessed roots stay
    // dark so the five tips survive a distant overhead view.
    const steel = i === 1 ? BURNISHED : WEAR;
    parts.push(forgedRail([[.079,0,0,.082,.072,IRON,.25],[.135,0,-.015,.065,.053,IRON,.7],
      [.2135,0,-.038,.022,.018,steel,1.33]],true)
      .rotateY(Math.PI/2).translate(.418+i*.148,0,0));
  }
  return mergeCompatibleGeometries(parts);
}

export function buildIronJaw(entity, enamel, now, signal) {
  const root = new THREE.Group();
  root.name = 'IronMawJaw';
  root.userData.kind = 'prop';
  root.userData.animated = true;
  const hinge = new THREE.Mesh(getGeometry('swarm:jaw-pins', jawHinge), enamel);
  hinge.name = 'Iron Maw spring block';
  hinge.scale.setScalar(entity.radius || PL68_TUNING.jawRadius);
  hinge.castShadow = hinge.receiveShadow = true;
  root.add(hinge);
  const blades = [-1, 1].map(sign => {
    const blade = new THREE.Mesh(getGeometry('swarm:jaw-shears', shearBlade), enamel);
    blade.name = sign < 0 ? 'Upper cutting jaw' : 'Lower cutting jaw';
    blade.castShadow = blade.receiveShadow = blade.userData.animated = true;
    blade.position.set(-.492, 0, sign * .165);
    blade.rotation.x = sign < 0 ? Math.PI : 0;
    hinge.add(blade);
    return blade;
  });
  const gauge = new THREE.Mesh(getGeometry('swarm:jaw-arm', () => new THREE.BoxGeometry(.071, .019, .46)), signal);
  gauge.name = 'Remaining spring travel';
  gauge.position.set(-.381, .286, 0);
  gauge.userData.animated = true;
  hinge.add(gauge);
  let charge = entity.data.jawArmed === false ? 0 : 1;
  let snappedAt = -Infinity;
  const pose = () => {
    const age = Math.max(0, now() - snappedAt);
    const travel = Math.min(1, Math.max(0, (age - .25) / (PL68_TUNING.rearmS - .25)));
    const opening = age < .07 ? (1 - age / .07) : charge ? travel * travel * (3 - 2 * travel) : 0;
    for (const blade of blades) {
      // With X flipped, both local Y rotations sweep toward the middle.
      blade.rotation.y = -.046 - .385 * opening;
      blade.updateMatrixWorld(true);
    }
    gauge.scale.z = Math.max(.002, charge);
    gauge.position.y = charge ? .286 : .204;
    gauge.updateMatrixWorld(true);
    if (age >= PL68_TUNING.rearmS || (charge === 0 && age > .07)) {
      hinge.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
    }
  };
  pose();
  root.userData.onJawSnap = (snap, reducedMotion) => {
    charge = Math.max(0, 1 - snap / PL68_TUNING.maxSnaps);
    snappedAt = reducedMotion ? -Infinity : now();
    hinge.onBeforeRender = pose;
  };
  return root;
}

function struckPlate() {
  const parts = [];
  // A cast bronze plate. The high points are burnished by the striker,
  // the two grooves and the rim are dark with old grease and verdigris.
  cut(parts, IRON, .83, .94, -.22, -.13, 32);
  cut(parts, PATINA, .94, .97, -.13, .028, 32);
  cut(parts, BRASS, .97, .97, .028, .065, 32);
  cut(parts, BURNISHED, .97, .945, .065, .109, 32);
  cut(parts, PATINA, .945, .91, .109, .119, 32);
  cut(parts, BRASS, .91, .835, .119, .13, 32);
  cut(parts, IRON, .835, .762, .13, .131, 32);
  cut(parts, BURNISHED, .762, .738, .131, .152, 32);
  cut(parts, PATINA, .738, .689, .152, .159, 32);
  cut(parts, BRASS, .689, .538, .159, .209, 32);
  cut(parts, BURNISHED, .538, .51, .209, .226, 32);
  cut(parts, IRON, .51, .454, .226, .23, 32);
  cut(parts, BRASS, .454, .36, .23, .26, 32);
  cut(parts, PATINA, .36, .326, .26, .278, 32);
  cut(parts, BRASS, .326, .279, .278, .368, 32);
  cut(parts, BURNISHED, .279, .201, .368, .406, 32);
  cut(parts, BRASS, .201, .16, .406, .409, 32);
  cut(parts, PATINA, .16, .115, .409, .392, 32);
  const stamp = .115 * .107; // same projection as the surrounding dish, after the X turn
  parts.push(fitting(new THREE.CircleGeometry(.115, 32), WEAR,.47-stamp,.25+stamp,2*stamp,-2*stamp)
    .rotateX(-Math.PI / 2).translate(0, .392, 0));
  // Bake tarnish into the rings once, without a new material.
  for (const geo of parts) {
    const { position: p, color: c } = geo.attributes;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const wear = Math.cos(12 * x + 33 * z) * .09 + Math.sin(17 * x - 7 * z) * .075;
      const stain = .89 + wear - .22 * Math.max(0, -z - x * .5);
      c.setXYZ(i, c.getX(i) * stain, c.getY(i) * stain, c.getZ(i) * (.86 + wear));
    }
  }
  parts.push(fitting(new THREE.CircleGeometry(.83, 32), IRON,.35,.14,.225,.225)
    .rotateX(Math.PI / 2).translate(0, -.22, 0));
  for (let i = 0; i < 12; ++i) {
    const angle = i * Math.PI / 6;
    pinHead(parts,.798*Math.sin(angle),.138,.798*Math.cos(angle),.049,WEAR);
    // The double hammer marks left by the shop that cast it.
    if (i % 3 !== 0) continue;
    for (const offset of [-.03, .03]) {
      parts.push(casting(0,0,0,.026,.008,.103,PATINA)
        .rotateX(.3198).translate(offset, .19, .61).rotateY(i * Math.PI / 6));
    }
  }
  return mergeCompatibleGeometries(parts);
}

function hangingBracket() {
  const parts = [];
  for (const sign of [-1, 1]) {
    parts.push(casting(.64 * sign,.162,-.69,.095,.81,.115,IRON));
    parts.push(casting(.64 * sign,.51,-.69,.137,.156,.17,OCHRE));
    parts.push(turned(.071,.071,.18,8,WEAR)
      .rotateX(Math.PI / 2).translate(.64 * sign, .51, -.664));
    // The bronze trunnions seat on the rocking axis. They stay with
    // the yoke when the plate swings and the lamps come forward.
    parts.push(turned(.087,.087,.148,8,BRASS).rotateZ(Math.PI/2)
      .translate(.64*sign,.13,-.69));
    pinHead(parts,0,.717,0,.06,WEAR);
    parts.at(-1).rotateZ(-sign*Math.PI/2).translate(0,.13,-.69);
    parts.push(casting(0,0,0,.311,.053,.099,PATINA)
      .rotateZ(-sign*.73).translate(.517*sign,.49,-.69));
  }
  parts.push(casting(0,.65,-.69,1.58,.152,.156,IRON));
  parts.push(casting(0,.73,-.69,1.29,.028,.129,OCHRE));
  // Only the cap takes safety paint. Keep the spray off the narrow edges.
  const warning = parts.at(-1).attributes.uv;
  for (let i = 0; i < 4; ++i) warning.setXY(8+i, i%2, i < 2 ? .32 : .22);
  const stamp = casting(0,.646,-.679,.16,.147,.17,WEAR);
  for (let i = 0; i < 4; ++i) stamp.attributes.uv.setXY(16+i, i%2 ? .63 : .37, i < 2 ? .863 : .622);
  parts.push(stamp);
  return mergeCompatibleGeometries(parts);
}

function gongLamps() {
  const parts = [];
  for (let i = 0; i < 12; i++) {
    parts.push(new THREE.BoxGeometry(.197, .039, .055)
      .rotateX(.58).translate(0, .149, .794).rotateY((i + .5) * Math.PI / 6));
  }
  return mergeCompatibleGeometries(parts);
}

export function buildHangingGong(entity, enamel, now, signal) {
  const root = new THREE.Group();
  root.name = 'HangingGong';
  root.userData.kind = 'prop';
  root.userData.animated = true;
  const cradle = new THREE.Group();
  cradle.scale.setScalar(entity.radius || 18);
  const bracket = new THREE.Mesh(getGeometry('swarm:gong-bracket', hangingBracket), enamel);
  const plate = new THREE.Mesh(getGeometry('swarm:gong-bronze', struckPlate), enamel);
  plate.name = 'Suspended bronze striking plate';
  bracket.name = 'Gong yoke';
  bracket.castShadow = plate.castShadow = plate.receiveShadow = true;
  // One set of lenses behind the retaining ring. Raise them into the light on
  // a strike without changing a shared material or entering a shader variant.
  const lamps = new THREE.Mesh(getGeometry('swarm:gong-lamps', gongLamps), signal);
  lamps.name = 'Gong signal lenses';
  const pivot = new THREE.Group();
  // Only the yoke is rigid. The child matrix freezer visits each level
  // separately, including when this gong hasn't yet taken its first hit.
  pivot.userData.animated = plate.userData.animated = lamps.userData.animated = true;
  pivot.position.set(0, .13, -.69);
  plate.position.set(0, -.13, .69);
  plate.add(lamps);
  pivot.add(plate);
  cradle.add(bracket, pivot);
  root.add(cradle);
  let struck = -Infinity, lampAt = -Infinity, dx = 0, dz = 0, contrast = 1;
  const update = () => {
    const t = now();
    const age = Math.max(0, t - struck);
    const phase = age < 1.25 ? Math.sin(age * 25) * Math.exp(-age * 3.4) : 0;
    pivot.rotation.set(-dz * phase * .21, dx * phase * .21, dx * phase * .065);
    const light = Math.max(0, Math.min(1, 1 - (t - lampAt) / 1.2));
    // The hot half of the lens emerges from the metal and settles back in.
    lamps.position.y = -.053 + .061 * light * contrast;
    pivot.updateMatrixWorld(true);
    if (!light && age >= 1.25) plate.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
  };
  lamps.position.y = -.053;
  root.userData.onGongStrike = ({ dirX = 0, dirZ = 1, reducedMotion, reducedFlash, lampsOnly } = {}) => {
    lampAt = now();
    contrast = reducedFlash ? .28 : 1;
    if (!lampsOnly) {
      dx = dirX;
      dz = dirZ;
      struck = reducedMotion ? -Infinity : lampAt;
    }
    plate.onBeforeRender = update;
  };
  return root;
}
