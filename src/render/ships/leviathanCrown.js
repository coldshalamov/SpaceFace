import * as THREE from 'three';
import { gunSteelMaterial, gunLensMaterial } from '../fittedGuns.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// The drowned cathedral grew from two ballast tanks. Coordinates are thousandths
// of the released flagship's radius, X forward, Y dorsal. Nothing reaches the
// flight deck, the four traversing gun beds or the engine face.
const BLACK = 0x0d111b, INK = 0x191f31, OIL = 0x255061, MAUVE = 0x504369;
const SEAL = 0x3d362e, BONE = 0xe7dab2, OLD = 0xa79172, EDGE = 0x8ca5aa;
const BLUE = 0x244aff, LILAC = 0x8066fc, ICE = 0x4ae2ff, WHITE = 0xd3fbff;
let crown;

// Hard across a bevel, continuous along its sweep. The enamel and its inlaid
// luminous channels share edges. There are no intersecting decal planes.
function casting() {
  const positions = [], colors = [], indices = [];
  const color = new THREE.Color();
  function band(rows, column, tint, reverse = false) {
    const first = positions.length / 3;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      for (let k = 0; k < 2; k++) {
        const p = row[column + k];
        color.setHex(typeof tint === 'function' ? tint(i, k) : tint);
        positions.push(p.x * .001, p.y * .001, p.z * .001);
        colors.push(Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255));
      }
      if (!i) continue;
      const a = first + i * 2 - 2;
      if (reverse) indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
      else indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  function finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.userData.spacefaceSharedAsset = true;
    return geometry;
  }
  return { band, finish };
}

// A fluted section like cuttlefish bone wrapped in black steel. The high keel
// splits the dark face, exposing a hairline of live tissue in the groove.
const section = [[-1,0],[-.76,-.53],[-.34,-1],[-.25,-1.025],[-.10,-1.03],
  [.18,-1.12],[.66,-.61],[1,-.18],[.74,.21],[.39,.24],[.2,.78],[-.31,.82],[-1,0]];
const shell = [MAUVE, INK, OIL, BLUE, BLACK, INK, OLD, BONE, SEAL, BLACK, OIL, INK];
const tusk = [INK, OIL, EDGE, ICE, SEAL, OLD, BONE, OLD, SEAL, INK, OLD, SEAL];
const quill = [BLACK, MAUVE, INK, OIL, BLACK, OIL, EDGE, INK, BLACK, INK, OIL, BLACK];

function ribs(metal, fire, side) {
  // Cross sections are transported in the bow plane. Mirroring changes the
  // winding, never the side of a rib that bears its ivory cutting edge.
  function grow(points, palette, steps = 13) {
    const path = new THREE.CatmullRomCurve3(points.map(([x,y,z]) => new THREE.Vector3(x,y,z)));
    const rows = [];
    // The thin barbs don't need the deep grooves on the main arches. Retain
    // their silhouette and the inset channel only on the parts with veins.
    const cuts = palette === quill ? [0,2,5,7,10,12] : steps < 13
      ? [0,2,3,4,5,7,10,12] : [0,1,2,3,4,5,6,7,8,9,10,11,12];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, k = t * (points.length - 1), j = Math.min(points.length - 2, Math.floor(k));
      const size = idx => THREE.MathUtils.lerp(points[j][idx], points[j + 1][idx], k - j);
      const center = path.getPoint(t), axis = path.getTangent(t);
      const inward = axis.clone().cross(new THREE.Vector3(1,0,0)).normalize();
      const keel = inward.clone().cross(axis).normalize();
      const span = size(3), height = size(4);
      rows.push(cuts.map(c => {
        const [u,v] = section[c];
        const tear = c === 7 && palette !== quill && (i + side) % 5 === 2;
        const p = center.clone().addScaledVector(keel, span * (tear ? .66 : u))
          .addScaledVector(inward, height * v).addScaledVector(axis, tear ? -span * .38 : 0);
        p.z *= side;
        return p;
      }));
    }
    for (let col = 0; col < cuts.length - 1; col++) {
      const c = cuts[col];
      const vein = c === 3 && palette !== quill;
      const tint = (i, k) => {
        if (vein) return i === 0 ? INK : i % 6 === 0 ? WHITE : i % 3 ? ICE : BLUE;
        if (i === steps) return c === 6 ? BONE : BLACK;
        if (c === 1 || c === 5) return (i + side + c + k) % 7 === 0 ? MAUVE : k ? palette[c] : BLACK;
        if (palette !== quill && c >= 5 && c < 8) {
          if ((i + side + k) % 5 === 2) return SEAL;
          if (c === 6 && k === 1) return OLD;
          if (c === 5 && k === 0) return INK;
        }
        return palette[c];
      };
      (vein ? fire : metal).band(rows, col, tint, side < 0);
    }
  }

  // The first arch hooks around the shoulder batteries. A low return through
  // the hull carries its weight. The upper tines leave open lancets between them.
  grow([[-139,0,432,26,12],[-120,75,414,43,27],[-157,170,349,32,19],
    [-197,238,241,22,15],[-218,283,145,13,10],[-234,331,96,.5,.5]], tusk, 17);
  grow([[-96,48,407,22,11],[-82,62,316,19,17],[-105,117,203,16,10],
    [-162,135,105,22,12]], shell, 10);
  grow([[-119,77,419,26,12],[-167,104,437,21,9],[-231,163,456,11,7],
    [-304,193,464,.4,.3]], quill, 9);

  // The split, starboard spike was torn open. Its port mate still reaches
  // past the mast. The void between them frames the old bridge light.
  const high = side < 0;
  grow([[-130,38,421,14,10],[-105,72,429,18,12],[-107,137,406,8,6],
    high ? [-154,184,377,.4,.3] : [-116,151,399,.4,.3]], quill, 8);
  // The mantle creeps forwards in two strands. One follows the landing bay
  // bulkhead. The other hooks beneath the retro throat and emerges at the bow.
  grow([[-205,243,207,20,13],[-159,199,155,28,15],[-55,152,117,22,12],
    [94,121,129,21,10],[169,118,135,13,9],[270,97,153,.6,.4]], shell, 13);
  grow([[54,109,126,16,9],[117,135,118,20,10],[163,172,98,9,6],
    high ? [219,183,95,.5,.4] : [183,180,97,.5,.4]], tusk, 8);
  grow([[184,12,197,20,10],[298,-9,211,21,14],[427,-8,205,18,12],
    [515,34,192,12,7],high ? [633,95,164,.5,.5] : [558,69,177,.4,.4]], quill, 12);
  grow([[-228,8,432,56,24],[-231,84,420,49,33],[-230,197,358,39,24],
    [-256,284,257,29,20],[-301,331,146,24,15],
    high ? [-367,405,81,14,9] : [-332,368,113,13,9],
    high ? [-468,452,50,.3,.3] : [-355,393,91,.5,.5]], shell, 20);
  grow([[-205,55,426,30,14],[-230,115,327,27,14],[-253,178,224,17,13],
    [-275,186,137,15,11],[-300,168,70,22,12]], tusk, 12);
  grow([[-233,146,389,24,13],[-245,232,367,15,11],[-296,328,320,12,9],
    high ? [-351,369,271,.6,.4] : [-322,335,295,.5,.5]], quill, 10);
  grow([[-233,60,438,27,14],[-277,90,453,20,11],[-354,153,459,13,9],
    [-453,174,446,.4,.3]], shell, 10);

  // The after pair encircle the eye. Low stern keels sweep back clear of
  // the torch motors and end in a second pair of thinner, broken needles.
  grow([[-482,8,429,42,20],[-469,95,417,43,28],[-449,200,355,35,21],
    [-459,281,247,24,15],[-503,319,161,18,12],[-557,322,93,13,11]], tusk, 17);
  grow([[-490,101,411,21,12],[-533,174,349,21,10],[-550,228,255,14,11],
    [-554,235,154,13,9],[-554,254,52,22,15]], shell, 13);
  grow([[-557,8,427,44,20],[-583,75,417,41,19],[-628,149,369,27,16],
    [-720,205,330,18,10],[-831,254,299,.5,.5]], shell, 14);
  grow([[-589,90,406,22,15],[-667,133,386,17,10],[-736,144,392,10,7],
    high ? [-803,169,406,.5,.5] : [-761,159,397,.5,.5]], quill, 9);
  grow([[-671,75,109,36,19],[-659,141,117,36,17],[-608,216,95,27,14],
    [-555,268,47,30,23]], shell, 10);
  grow([[-533,179,42,36,17],[-545,250,86,25,11],[-550,308,117,15,11],
    [-538,365,148,11,8],[-470,420,191,.5,.5]], quill, 12);
  // Recurved teeth pull the membrane open, rooted in the back of the socket.
  for (const [angle, length] of [[.56,high ? 41 : 51],[-.51,high ? 60 : 50],[1.12,67]]) {
    const point = (r, d, a, width) => {
      const p = orbit(r * Math.cos(a), r * .68 * Math.sin(a), d);
      return [p.x, p.y, p.z, width, width * .64];
    };
    grow([point(91,-21,angle,13), point(109,8,angle,11), point(90,31,angle * 1.07,7),
      point(length,39,angle * 1.17,.3)], angle < 0 ? tusk : shell, 8);
  }
}

function orbit(z, y, depth) {
  return new THREE.Vector3(-556 + .61 * y - .792 * depth, 322 + .792 * y + .61 * depth, z);
}

function eye(metal, fire) {
  // A slit of absolute dark behind a chipped edge. Intersect each ray with
  // the pupil and the lid separately so the iris fibres converge at a point.
  const rings = [];
  const segments = 96;
  for (let i = 0; i <= segments; i++) {
    const a = i * Math.PI * 2 / segments, u = Math.cos(a), v = Math.sin(a);
    const nick = Math.sin(29 * a) + .7 * Math.cos(13 * a);
    const r = 1 / ((Math.abs(u + v * .08) / 14) ** 1.25 + (Math.abs(v) / 44) ** 1.25) ** .8 + nick;
    const rim = 1 / Math.hypot(u / 79, v / 54) + 1.5 * nick;
    const ray = (radius, d, shift = 0) => orbit(u * radius - v * shift, v * radius + u * shift, d);
    const lid = (w, h, d) => orbit(w * u, v * h * (1 - .22 * Math.abs(u)), d);
    rings.push([ray(0,8),ray(r * .85,13),ray(r,30),ray(r + 1.4,33),
      ray(r + .17 * (rim - r),34,nick),ray(r + .43 * (rim - r),29,2 + nick),
      ray(r + .76 * (rim - r),20,-nick),ray(rim,11),ray(rim + 2,10),
      lid(92,64,18), lid(96,67,17), lid(103,70,11 + nick * 3), lid(116,80,-6),
      lid(103,67,-20),lid(83,54,-36),lid(31,26,-48),lid(0,0,-51)]);
  }
  const lid = [BLACK, SEAL, OLD, INK, MAUVE, BLACK, OIL, BLACK];
  for (let c = 0; c < 8; c++) {
    fire.band(rings, c, (i, k) => {
      const tooth = (i % segments * 59) % 37;
      if (c < 2) return c && k ? 0x080626 : 0x010208;
      if (c === 2) return tooth < 14 ? BLUE : WHITE;
      if (c === 7) return tooth > 27 ? LILAC : 0x111230;
      const spoke = (tooth * tooth + c * 2 + k) % 23;
      if (spoke < 3) return WHITE;
      if (tooth < 12) return c + k > 4 ? 0x020421 : 0x153d9a;
      if (c + k > 5) return tooth < 27 ? 0x160e42 : 0x2825ac;
      return spoke < 11 ? ICE : BLUE;
    });
    metal.band(rings, c + 8, (i, k) => c === 2 && i % 4 === k ? BONE : lid[c]);
  }
}

function leviathanArt() {
  if (crown) return crown;
  const steel = casting(), light = casting();
  ribs(steel, light, -1);
  ribs(steel, light, 1);
  eye(steel, light);
  crown = [steel.finish(), light.finish()];
  return crown;
}

export function installLeviathanCrown(hull, entity, ownedMaterials) {
  if (entity?.data?.defId !== 'ship_leviathan' || !(entity.isPlayer || entity.data.showFittedGuns)) return;
  const core = hull?.getObjectByName('MOTION_HULL_CORE');
  if (!core || core.getObjectByName('Leviathan_Ribcage')) return;
  const primary = core.getObjectByName('LOD0_MOTION_HULL_CORE_Hull');
  if (primary?.material?.userData?.forgeShip !== 'leviathan') return;
  for (const name of ['Hull', 'Armor']) {
    const node = core.getObjectByName('LOD0_MOTION_HULL_CORE_' + name);
    if (!node?.material?.isMeshStandardMaterial) continue;
    const finish = cloneMaterialPreservingShaderHooks(node.material);
    finish.userData.spacefaceSharedAsset = false;
    finish.userData.spacefaceBatchKey = finish.uuid;
    const wear = finish.userData.spacefaceHullWear;
    if (wear) finish.userData.spacefaceHullWear = { ...wear, strength: .86 };
    finish.metalness = Math.max(.55, finish.metalness);
    finish.roughness = Math.max(.30, finish.roughness * .79);
    node.material = finish;
    ownedMaterials.push(finish);
  }
  // Survey in the hull frame, then bind to the live articulated core so the two
  // parts bank as one. Keep the shared buffers, authored markers and pivots intact.
  core.updateWorldMatrix(true, false);
  const frame = core.matrixWorld.clone().invert().multiply(hull.matrixWorld);
  const art = leviathanArt();
  for (let i = 0; i < art.length; i++) {
    const mesh = new THREE.Mesh(art[i], i ? gunLensMaterial : gunSteelMaterial);
    mesh.name = i ? 'Leviathan_Iris' : 'Leviathan_Ribcage';
    mesh.userData.keepSeparate = true;
    mesh.receiveShadow = !i && primary.receiveShadow;
    mesh.applyMatrix4(frame);
    core.add(mesh);
  }
}
