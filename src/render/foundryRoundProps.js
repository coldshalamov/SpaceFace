// The targets live in physics for the whole round. Make them readable through the
// overhead lens and through the nose camera, including when a drum is on the Line.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { getGeometry } from './visualResources.js';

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
}

function pressureDrum() {
  const parts = [];
  // Lay the drum on its side. The spray stamp sits on the upper cheek and
  // the two end faces show the same orange valve inside a black crumple rim.
  const skin = new THREE.CylinderGeometry(.619, .619, 1.27, 20, 1, true, -Math.PI);
  parts.push(fitting(skin, OXIDE, 0, .119, 1, .762));
  for (const sign of [-1, 1]) {
    const half = [];
    cut(half, LACQUER, .632, .632, .22, .45, 20);
    cut(half, IRON, .633, .678, .452, .492, 20);
    cut(half, WEAR, .678, .678, .492, .524, 20);
    cut(half, IRON, .678, .648, .524, .57, 20);
    cut(half, LACQUER, .646, .579, .57, .666, 20);
    cut(half, IRON, .579, .508, .666, .706, 20);
    cut(half, WEAR, .508, .48, .706, .709, 20);
    cut(half, OXIDE, .48, .253, .709, .737, 20);
    cut(half, IRON, .253, .226, .737, .795, 10);
    cut(half, OCHRE, .226, 0, .795, .815, 10);
    half.push(fitting(new THREE.BoxGeometry(.11, .065, .41), IRON).translate(0, .834, 0));
    for (let i = 0; i < 6; i++) {
      const latch = fitting(new THREE.BoxGeometry(.113, .184, .061), i % 3 ? IRON : OCHRE);
      half.push(latch.translate(0, .53, .657).rotateY((i + .5) * Math.PI / 3));
    }
    for (const geo of half) parts.push(sign < 0 ? geo.rotateX(Math.PI) : geo);
  }
  // The yellow locking bands and central explosive diamond survive a long view.
  for (const sign of [-1, 1]) cut(parts, OCHRE, .634, .634, sign * .35 - .035, sign * .35 + .035, 20);
  for (const sign of [-1, 1]) {
    const plaque = fitting(new THREE.BoxGeometry(.32, .32, .042), OCHRE).rotateZ(Math.PI / 4);
    parts.push(plaque.translate(0, 0, sign * .63));
    parts.push(fitting(new THREE.BoxGeometry(.056, .17, .023), IRON).translate(0, .039, sign * .66));
    parts.push(fitting(new THREE.BoxGeometry(.056, .056, .023), IRON).translate(0, -.099, sign * .66));
  }
  return mergeCompatibleGeometries(parts).rotateX(-Math.PI / 2);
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
  const porcelain = [2.9, 2.57, 1.82];
  const parts = [];
  cut(parts, IRON, .27, .39, -.64, -.49, 12);
  cut(parts, OCHRE, .39, .39, -.49, -.255, 12);
  cut(parts, WEAR, .39, .25, -.255, -.133, 12);
  cut(parts, IRON, .25, .25, -.133, .024, 12);
  cut(parts, porcelain, .26, .59, .024, .44, 16);
  cut(parts, OXIDE, .59, .61, .44, .57, 16);
  cut(parts, porcelain, .61, .52, .57, .598, 16);
  // Reverse winding inside the horn, so only one side ever needs shading.
  cut(parts, IRON, .52, .29, .598, .243, 16);
  cut(parts, IRON, .29, .136, .243, .242, 16);
  cut(parts, WEAR, .136, .182, .242, .441, 10);
  cut(parts, OCHRE, .182, 0, .441, .49, 10);
  parts.push(fitting(new THREE.CircleGeometry(.27, 12), IRON).rotateX(Math.PI / 2).translate(0, -.64, 0));
  for (const s of [-1, 1]) {
    parts.push(fitting(new THREE.BoxGeometry(.366, .136, .238), WEAR).translate(s * .478, -.265, 0));
    parts.push(fitting(new THREE.CylinderGeometry(.183, .215, .43, 8), IRON).translate(s * .703, -.25, 0));
    parts.push(fitting(new THREE.CylinderGeometry(.138, .156, .07, 8), OCHRE).translate(s * .703, -.019, 0));
    parts.push(fitting(new THREE.CylinderGeometry(.10, .119, .05, 8), OXIDE).translate(s * .703, .027, 0));
    if (taped) {
      parts.push(fitting(new THREE.BoxGeometry(1.03, .026, .156), s > 0 ? OCHRE : WEAR)
        .rotateY(s * .72).translate(0, .619 + s * .014, 0));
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
