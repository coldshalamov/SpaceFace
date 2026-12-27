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
function cut(parts, tint, bottom, top, y0, y1, segments = 24) {
  const geo = new THREE.CylinderGeometry(top, bottom, y1 - y0, segments, 1, true)
    .translate(0, (y0 + y1) * .5, 0);
  // CylinderGeometry computes outward normals even on a descending cut.
  if (y1 < y0) {
    const n = geo.attributes.normal.array;
    for (let i = 0; i < n.length; ++i) n[i] = -n[i];
  }
  parts.push(fitting(geo, tint));
  return geo;
}

// One end of a red barrel. Each course starts where the last one ends,
// including the safety band. Leave no second wall under the crimp.
function pressureHead() {
  const half = [], sides = 16;
  let radius = .619, height = 0;
  function band(tint, r, y, foot, edge) {
    const { position, color, uv } = cut(half, tint, radius, r, height, y, sides).attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i), h = position.getY(i);
      // Four folded dogs at 45 degrees bite into the lacquer. Keep the
      // spaces between them bright red, even when the drum turns over.
      const underDog = h > .39 && h < .6 && Math.abs(Math.abs(x) - Math.abs(z)) < .04;
      const k = (i <= sides ? edge : foot) * (underDog ? .27 : 1);
      color.setXYZ(i, tint[0] * k, tint[1] * k, tint[2] * k);
      // Continuous scuffed stock across the dish and into the socket.
      if (height > .65) uv.setXY(i, .45 + x * .14, .25 + z * .14);
      else uv.setXY(i, (i % (sides + 1)) / sides, .17 + h * .24);
    }
    radius = r;
    height = y;
  }
  band(OXIDE, .619, .297, 1.13, .57);
  band(OCHRE, .634, .371, .76, 1.08);
  band(LACQUER, .64, .445, .94, .42);
  band(IRON, .678, .479, .36, 1);
  band(WEAR, .678, .526, .65, 1.13);
  band(IRON, .638, .568, 1, .35);
  band(LACQUER, .567, .666, .47, 1.06);
  band(WEAR, .524, .702, .71, 1.14);
  band(IRON, .482, .679, 1, .3);
  band(OXIDE, .292, .709, .97, .39);
  band(IRON, .253, .806, .29, 1.24);
  band(WEAR, .211, .815, .96, .64);
  band(IRON, .186, .744, .77, .16);
  band(IRON, 0, .741, .15, .23);
  return half;
}

function drumHardware() {
  const positions = [], colors = [], uv = [], indices = [];
  function face(points, tint, gain) {
    const start = positions.length / 3;
    for (const [i, p] of points.entries()) {
      positions.push(...p);
      const k = gain[i];
      colors.push(tint[0] * k, tint[1] * k, tint[2] * k);
      uv.push(.47 + .14 * p[0], .24 + .11 * p[2]);
      if (i > 1) indices.push(start, start + i - 1, start + i);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) * Math.PI / 2;
    const rail = x => [[.41, .618], [.47, .708], [.54, .708], [.61, .588]].map(([y, z]) =>
      [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)]);
    const l = rail(-.076), r = rail(.076);
    face([l[0], r[0], r[1], l[1]], IRON, [.18, .18, 1, 1]);
    face([l[1], r[1], r[2], l[2]], i % 2 ? BURNISHED : OCHRE, [.85, 1.13, 1, .81]);
    face([l[2], r[2], r[3], l[3]], IRON, [1, 1, .16, .16]);
    face(l, IRON, [.24, 1, 1, .21]);
    face(r.reverse(), IRON, [.21, 1, 1, .24]);
  }
  // Two raised halves leave a real key slot below the protective rim.
  for (const s of [-1, 1]) {
    const crown = [], base = [], light = [];
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * .45, x = s * Math.cos(a), z = -s * Math.sin(a);
      crown.push([x * .163, .791, z * .163]);
      base.push([x * .177, .738, z * .177]);
      light.push(.76 + .39 * Math.cos(a));
    }
    face(crown, OCHRE, light);
    for (let i = 0; i < 7; ++i) {
      const j = (i + 1) % 7;
      face([base[i], base[j], crown[j], crown[i]], i === 6 ? IRON : BRASS, [.2, .2, 1, 1]);
    }
  }
  // Fold the warning diamond over the two facets meeting on the spine.
  const mark = (x, y, lift) => [x, y, .619 + lift - Math.abs(x) * Math.tan(Math.PI / 16)];
  for (const [w, lift, tint] of [[.234, .003, IRON], [.208, .007, OCHRE]]) {
    const bottom = mark(0, -w, lift), top = mark(0, w, lift);
    face([bottom, mark(w, 0, lift), top], tint, [.84, 1, 1]);
    face([bottom, top, mark(-w, 0, lift)], tint, [.84, 1, .91]);
  }
  for (const [lo, hi] of [[-.131, -.068], [-.038, .121]]) {
    face([mark(-.032, lo, .016), mark(.032, lo, .016), mark(.032, hi, .016), mark(-.032, hi, .016)],
      IRON, [.17, .17, .24, .24]);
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
  const half = mergeCompatibleGeometries([...pressureHead(), drumHardware()]);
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

// The nuisance on the rail is a flying public address horn. Its motor pods
// double as earphones. The repair crew tapes the cracked flare back together.
function loudhailer(taped) {
  const porcelain = [2.92, 2.56, 1.79];
  const soot = [.058, .079, .11];
  const parts = [];
  // Sample one worn ingot across the flare. The coil casts a shadow in
  // the throat and the raised red rim catches against the deck.
  function band(tint, r0, r1, y0, y1, n, start, end, xOffset = 0) {
    const g = cut(parts, tint, r0, r1, y0, y1, n);
    const { position, color, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i);
      const k = i > n ? start : end;
      color.setXYZ(i, tint[0]*k, tint[1]*k, tint[2]*k);
      uv.setXY(i, .48 + (x + xOffset)*.13, .27 + z*.14 + position.getY(i)*.03);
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
  parts.push(fitting(new THREE.CircleGeometry(.27, sides), IRON).rotateX(Math.PI / 2).translate(0, -.64, 0));
  band(porcelain, .25, .59, .024, .44, sides, .54, 1);
  band(OXIDE, .59, .616, .44, .57, sides, .72, 1.21);
  band(porcelain, .616, .524, .57, .598, sides, .93, .81);
  band(WEAR, .524, .3, .598, .243, sides, .84, .19);
  band(soot, .3, .129, .243, .232, sides, .93, .62);
  band(IRON, .129, .196, .232, .424, sides, .36, 1.33);
  band(OCHRE, .196, .131, .424, .489, sides, .6, 1.23);
  band(OCHRE, .131, .061, .489, .478, sides, 1, .56);
  parts.push(fitting(new THREE.CircleGeometry(.061, sides), soot).rotateX(-Math.PI/2).translate(0, .478, 0));

  for (const s of [-1, 1]) {
    const x = s * .714;
    parts.push(fitting(new THREE.BoxGeometry(.31, .156, .238), WEAR).translate(s * .465, -.26, 0));
    // Side cans with a rolled mouth and a recessed cut-out switch.
    band(IRON, .095, .213, -.496, -.395, 8, .62, 1.42, x);
    band(IRON, .213, .213, -.395, -.08, 8, .78, 1.07, x);
    band(OCHRE, .213, .191, -.08, -.02, 8, .74, 1.13, x);
    band(WEAR, .191, .129, -.02, -.026, 8, 1, .62, x);
    band(soot, .129, .102, -.026, -.051, 8, 1, .61, x);
    band(OXIDE, .102, .079, -.051, -.009, 8, .79, 1.23, x);
    parts.push(fitting(new THREE.CircleGeometry(.079, 8), LACQUER)
      .rotateX(-Math.PI/2).translate(x, -.009, 0));
    parts.push(fitting(new THREE.CircleGeometry(.095, 8), soot).rotateX(Math.PI/2).translate(x, -.496, 0));
    if (taped) {
      // Creased tape bridges the break, then folds over both lips.
      const tape = new THREE.PlaneGeometry(1.28, .151, 6, 1).rotateX(-Math.PI/2);
      const { position, uv } = tape.attributes;
      for (let i = 0; i < position.count; i++) {
        const j = i % 7, edge = Math.abs(j-3), side = Math.sign(j-3);
        const px = side * [0, .48, .592, .61][edge], pz = position.getZ(i) - s*.043;
        const col = edge === 0 ? (s > 0 ? .624 : .603) : [.6, .608, .594, .493][edge];
        position.setXYZ(i, px, col, pz);
        uv.setX(i, .5 + px * .72);
      }
      tape.computeVertexNormals();
      parts.push(fitting(tape, s > 0 ? OCHRE : porcelain).rotateY(s * .74));
    }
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

function casting(x, y, z, w, h, d, tint) {
  return fitting(new THREE.BoxGeometry(w, h, d), tint).translate(x, y, z);
}

// Sections along X: station, centre height and offset, half height and
// breadth, exposed colour and light. Keep the bevels sharp without a
// second skin under the paint. The short square sections are the cutters.
function forgedRail(rows, square = false, lip = null) {
  const profile = square ? [[-1,-1],[1,-1],[1,1],[-1,1]]
    : [[-1,-.73],[-.63,-1],[.63,-1],[1,-.73],[1,.73],[.63,1],[-.63,1],[-1,.73]];
  const positions = [], colors = [], uv = [], indices = [];
  function face(points, tint) {
    const start = positions.length / 3;
    for (const [i, [x,y,z,k]] of points.entries()) {
      positions.push(x,y,z);
      colors.push(tint[0]*k,tint[1]*k,tint[2]*k);
      uv.push(.24 + .16*x + .13*z, .25 + .13*y - .054*z);
      if (i >= 2) indices.push(start, start+i-1, start+i);
    }
  }
  let prev;
  for (const [x,y,z,h,w,tint,light] of rows) {
    const ring = profile.map(([v,u]) => [x,y+h*v,z+w*u,light*(.77+.23*v)]);
    if (!prev) face([...ring].reverse(), tint);
    else for (let i = 0; i < ring.length; i++) {
      const j = (i+1) % ring.length;
      const edge = square ? i === 1 : i === 2 || i === 4;
      face([prev[i],prev[j],ring[j],ring[i]], edge && lip ? lip : tint);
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
  const enamel = [.13, 1.39, 1.08], mint = [.29, 1.92, 1.51];
  const parts = [
    forgedRail([[-.717,-.04,0,.13,.36,WEAR,.64],[-.63,-.027,0,.233,.45,WEAR,1.13],
      [.18,-.027,0,.223,.45,enamel,.93],[.35,-.076,0,.133,.38,IRON,.41]]),
    // The vent bed sinks to black between the folded silver louvres.
    forgedRail([[-.61,.18,0,.045,.32,PATINA,.5],[-.54,.22,0,.065,.36,PATINA,1],
      [-.216,.22,0,.065,.36,IRON,.31],[-.147,.19,0,.024,.31,enamel,.54]]),
    forgedRail([[.011,.198,0,.035,.278,IRON,.4],[.079,.246,0,.082,.327,IRON,.94],
      [.194,.246,0,.082,.327,IRON,.65],[.261,.209,0,.04,.26,OCHRE,1.1]],true),
    fitting(new THREE.PlaneGeometry(.171,.62), OCHRE, .024,.642,.241,.168)
      .rotateX(-Math.PI/2).translate(-.009,.207,0),
  ];
  for (let i = 0; i < 6; ++i) {
    // Two exposed faces per folded vent. Both feet disappear into the bed.
    const z = (i-2.5)*.105;
    parts.push(fitting(new THREE.PlaneGeometry(.297,.073),WEAR)
      .rotateX(-.94).translate(-.373,.301,z+.011));
    parts.push(fitting(new THREE.PlaneGeometry(.297,.052),PATINA)
      .rotateX(-2.54).translate(-.373,.301,z-.033));
  }
  for (const s of [-1, 1]) {
    // Dark continuous track, swept mudguard and a tapered arm over the axle.
    parts.push(forgedRail([[-.675,-.122,0,.082,.079,IRON,.46],[-.53,-.155,0,.1615,.087,IRON,1],
      [.124,-.155,0,.1615,.087,IRON,.89],[.235,-.122,0,.082,.074,IRON,.39]], true).translate(0,0,s*.525));
    parts.push(forgedRail([[-.685,.016,0,.032,.06,enamel,.63],[-.526,.054,0,.07,.093,enamel,1.15],
      [.133,.054,0,.07,.093,enamel,.89],[.245,.01,0,.035,.059,enamel,.51]], false, mint).translate(0,0,s*.5305));
    parts.push(forgedRail([[.113,-.066,0,.084,.035,IRON,.3],[.54,-.082,0,.09,.035,OCHRE,1.08],
      [.693,-.082,0,.049,.024,OCHRE,.71]], true).translate(0,0,s*.553));
    for (const x of [-.45,.08,.55]) {
      const pin = new THREE.CylinderGeometry(.073,.097,.081,6,1,true);
      parts.push(fitting(pin, WEAR).rotateX(s*Math.PI/2).translate(x,x>.5?-.082:-.161,s*.611));
      parts.push(fitting(new THREE.CircleGeometry(.073,6),x>.5?BRASS:IRON).rotateZ(Math.PI/6)
        .rotateY(s<0 ? Math.PI : 0).translate(x,x>.5?-.082:-.161,s*.6515));
    }
  }
  parts.push(fitting(new THREE.CylinderGeometry(.087,.113,.122,8),OCHRE).translate(.131,.39,-.20));
  return mergeCompatibleGeometries(parts);
}

function sweeperBrush() {
  const parts = [fitting(new THREE.CylinderGeometry(.142,.142,1.04,10),IRON).rotateX(Math.PI/2)];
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
    forgedRail([[-.878,0,0,.121,.295,OXIDE,.65],[-.786,0,0,.196,.346,OXIDE,1.12],
      [-.601,0,0,.205,.363,IRON,.69],[-.355,0,0,.205,.363,IRON,.93],
      [-.267,0,0,.153,.32,IRON,.37]],false,PATINA),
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
    parts.push(fitting(new THREE.CylinderGeometry(.136,.161,.495,8), PATINA)
      .translate(-.492,0,sign*.165));
    parts.push(fitting(new THREE.CylinderGeometry(.082,.107,.038,6), OCHRE)
      .translate(-.492,.266,sign*.165));
  }
  return mergeCompatibleGeometries(parts);
}

function shearBlade() {
  // Broad root, narrow throat, then a hooked, ground tip. The matching
  // underside shows on the opposite arm when the pivot flips through X.
  const parts = [forgedRail([[.02,0,0,.084,.085,IRON,.23],
    [.243,0,.023,.131,.135,IRON,.48],[.344,0,.023,.131,.135,LACQUER,1.14],
    [.788,0,.016,.115,.12,OXIDE,.55],
    [1.058,0,.002,.102,.106,OXIDE,1.11],[1.197,0,-.022,.102,.113,WEAR,.68],
    [1.2828,0,-.119,.059,.064,WEAR,1.31]])];
  for (let i = 0; i < 5; ++i) {
    // Rake the cutting flats back toward the pin. Recessed roots stay
    // dark so the five tips survive a distant overhead view.
    const steel = i === 1 ? BURNISHED : WEAR;
    parts.push(forgedRail([[.079,0,0,.082,.072,IRON,.25],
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
  parts.push(fitting(new THREE.CircleGeometry(.115, 32), WEAR).rotateX(-Math.PI / 2).translate(0, .392, 0));
  // Planar projection across the face keeps the wear continuous all the way
  // into the dent. Bake tarnish into the rings once, without a new material.
  for (const geo of parts) {
    const { position: p, color: c, uv } = geo.attributes;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      uv.setXY(i, .459 + .114 * x, .256 + .102 * z);
      const wear = Math.cos(12 * x + 33 * z) * .09 + Math.sin(17 * x - 7 * z) * .075;
      const stain = .89 + wear - .22 * Math.max(0, -z - x * .5);
      c.setXYZ(i, c.getX(i) * stain, c.getY(i) * stain, c.getZ(i) * (.86 + wear));
    }
  }
  parts.push(fitting(new THREE.CircleGeometry(.83, 32), IRON).rotateX(Math.PI / 2).translate(0, -.22, 0));
  for (let i = 0; i < 12; ++i) {
    parts.push(fitting(new THREE.CylinderGeometry(.032, .043, .048, 6), WEAR)
      .translate(0, .144, .798).rotateY(i * Math.PI / 6));
    // The double hammer marks left by the shop that cast it.
    if (i % 3 !== 0) continue;
    for (const offset of [-.03, .03]) {
      parts.push(fitting(new THREE.BoxGeometry(.026, .008, .103), PATINA)
        .rotateX(.3198).translate(offset, .19, .61).rotateY(i * Math.PI / 6));
    }
  }
  return mergeCompatibleGeometries(parts);
}

function hangingBracket() {
  const parts = [];
  for (const sign of [-1, 1]) {
    parts.push(fitting(new THREE.BoxGeometry(.095, .81, .115), IRON).translate(.64 * sign, .162, -.69));
    parts.push(fitting(new THREE.BoxGeometry(.137, .156, .17), OCHRE).translate(.64 * sign, .51, -.69));
    parts.push(fitting(new THREE.CylinderGeometry(.071, .071, .18, 8), WEAR)
      .rotateX(Math.PI / 2).translate(.64 * sign, .51, -.664));
  }
  parts.push(fitting(new THREE.BoxGeometry(1.58, .152, .156), IRON).translate(0, .65, -.69));
  parts.push(fitting(new THREE.BoxGeometry(1.29, .028, .129), OCHRE, .01, .645, .279, .18)
    .translate(0, .73, -.69));
  parts.push(fitting(new THREE.BoxGeometry(.359, .139, .17), WEAR, .364, .635, .269, .222)
    .translate(0, .645, -.679));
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
