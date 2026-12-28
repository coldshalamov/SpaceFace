import * as THREE from 'three';
import { STEEL as S, steelSheetUv, wearSteelSheet } from './arenaSets/foundrySteelSheet.js';
import { FIELD_PALETTE, FIELD_TRIM } from './swarmFieldTrim.generated.js';
import { Surface } from './machinedSurface.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { noDispose } from './visualResources.js';

// Both the counter and the installed gun carry this exact casting, down to
// the graffiti on the feed cover. The hall owns the paint and its lifetime.
const CUT = 0xad9f89, BLUED = 0x607387, OIL = 0x33353c, SOOT = 0x101013;
const RECT = [[0,0], [0,1], [1,1], [1,0]];
const LENS = [.35, .35, .95, .95];
const LIP = [.65, 1, 1, .65];

function buildHead() {
  const body = new Surface(), lens = new Surface(), uv = [];
  function panel(points, island, tint = 0xffffff, levels = null, coords = RECT) {
    body.face(points, tint, 1, levels);
    for (const [u, v] of coords) uv.push(...steelSheetUv(island, u, v));
  }
  // A course is a pair of rings, with the colour and occlusion at their
  // seam baked into the vertices. Returning the lip leaves a real bore.
  function turn(n, point, courses, rear, front) {
    const circle = Array.from({ length: n }, (_, i) => {
      const a = (i + .5) * Math.PI * 2 / n;
      return [Math.cos(a), Math.sin(a)];
    });
    const disk = circle.map(([a,b]) => [.5 + b*.5, .5 - a*.5]);
    let prev;
    for (const [x, r, color, shade = .62, island = S.rolled] of courses) {
      const ring = circle.map(([a,b]) => point(x, a*r, b*r));
      if (prev) {
        body.sleeve(prev, ring, color, shade);
        // Mirrored strips meet at the shoulders, without pinching the
        // middle of the tube or adding a split in its highlight.
        for (let i=0; i<n; i++) {
          const u = Math.abs(2*i/n - 1);
          uv.push(...steelSheetUv(island, u, .98), ...steelSheetUv(island, u, .02));
        }
      } else if (rear) panel([...ring].reverse(), S.rolled, rear, null, [...disk].reverse());
      prev = ring;
    }
    if (front) panel(prev, S.rolled, front, null, disk);
  }
  // Chamfered rectangular pressings run along the firing axis. Use a
  // full lid on the broad faces and bare steel on the four rubbed edges.
  function casing(a, b, y, z, h, w, cut, lid, side, end) {
    const outline = [[h,-w+cut],[h,w-cut],[h-cut,w],[-h+cut,w],[-h,w-cut],[-h,-w+cut],[-h+cut,-w],[h-cut,-w]];
    const at = x => outline.map(([v,u]) => [x,y+v,z+u]);
    const lo = at(a), hi = at(b);
    const cap = outline.map(([v,u]) => [.5+u/(2*w),.5-v/(2*h)]);
    panel([...lo].reverse(), end, 0xffffff, null, [...cap].reverse());
    panel(hi, end, 0xe1e1e1, null, cap);
    for (let i=0; i<8; i++) {
      const j = (i+1)%8, points = [lo[i],lo[j],hi[j],hi[i]];
      if (i === 0) panel(points, lid, 0xffffff, [.8,1,.96,.7]);
      else if (i === 2 && side === S.cheekTagged) {
        // The field repair behind the tag is a separate rolled strip.
        const split = a + .32*(b-a);
        const top = [split, y+h-cut, z+w], foot = [split, y-h+cut, z+w];
        panel([lo[i],lo[j],foot,top], S.tooth, 0xc5d0d0, [1,.36,.42,.9]);
        panel([top,foot,hi[j],hi[i]], side, 0xffffff, [.88,.45,.56,1]);
      } else if (i === 2) panel(points, side, 0xffffff, [1,.41,.52,1]);
      else if (i === 6) panel(points, side, 0xffffff, [.35,1,1,.47], [[1,1],[1,0],[0,0],[0,1]]);
      else panel(points, S.rolled, i===1 || i===7 ? CUT : OIL, LIP);
    }
  }

  // Slew bearing, black undercut and the bronze register above it.
  turn(16, (y,x,z) => [x,y,-z], [[.229,.442],[.28,.442,0xd6c9ad,.28,S.flange],[.301,.421,CUT],
    [.313,.39,OIL],[.347,.39,0x8b572d],[.373,.323,OIL],[.411,.315,OIL]], OIL, OIL);
  casing(-.415,.172,.419,0,.066,.323,.03,S.strap,S.rail,S.foot);
  casing(-.617,.085,.612,0,.181,.235,.049,S.shutter,S.flange,S.shutter);

  // Port magazine has a grin scratched through its red paint. Opposite
  // it, the much smaller ochre box houses the spent-case chute.
  casing(-.555,.002,.628,.357,.185,.127,.038,S.toothOchre,S.cheekTagged,S.tooth);
  casing(-.435,.018,.6,-.335,.128,.111,.028,S.rail,S.toothOchre,S.tooth);
  for (const side of [-1,1]) {
    const z = .323*side;
    casing(-.008,.184,.535,z,.151,.089,.032,S.tooth,S.hub,S.tooth);
    turn(8, (d,x,y) => [.083+x,.544+y*side,d*side],
      [[.407,.082],[.435,.082,BLUED],[.45,.062,CUT],[.45,.034,OIL]], null, BLUED);
  }
  // Five cold blued barrels clamped into a common jacket. Bare annular
  // faces sit in front of the dark liner inside each heat-stained mouth.
  const axis = (x,y,z) => [x,.615+y,z];
  turn(12, axis, [[.024,.233],[.119,.233,0xe3e5eb,.5,S.flange],[.14,.24,CUT],[.212,.24,0xce762a],
    [.234,.217,OIL],[.322,.217,0xcecdbe,.55,S.strap],[.347,.194,CUT]], null, OIL);
  turn(12, axis, [[.637,.181],[.662,.211,BLUED],[.686,.211,0xd47e29],
    [.762,.211,0xbecdda,.46,S.foot],[.782,.193,CUT]], OIL, OIL);
  for (let i=0; i<5; i++) {
    const a = i*Math.PI*2/5, y = .615+.119*Math.cos(a), z = .119*Math.sin(a);
    turn(8, (x,u,v) => [x,y+u,z+v], [[.342,.058],[.907,.058,BLUED,.22],[.915,.066,CUT],
      [.958,.066,0x8a5c50],[.979,.061,BLUED],[.979,.044,CUT,1],[.92,.043,SOOT]], null, SOOT);
  }

  // Hooded status windows. The crew on the floor sees the split rear
  // window, the pilot sees the same telltale between two scuffed rails.
  casing(-.545,-.086,.805,0,.041,.137,.015,S.spoke,S.strap,S.tooth);
  const light = points => lens.face(points, 0xffffff, 1, LENS);
  for (const [a,b] of [[-.446,-.239],[-.217,-.17]]) {
    light([[a,.848,-.046],[a,.848,.046],[b,.848,.046],[b,.848,-.046]]);
  }
  for (const [a,b] of [[-.153,.058],[.08,.15]]) {
    light([[-.619,.597,a],[-.619,.597,b],[-.619,.674,b],[-.619,.674,a]]);
  }
  for (const side of [-1,1]) {
    const z = side*.414;
    light([[.04,.618-side*.019,z],[.138,.618-side*.019,z],
      [.138,.618+side*.019,z],[.04,.618+side*.019,z]]);
  }
  const steel = body.geometry(true);
  steel.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const glass = lens.geometry(false);
  for (const geo of [steel, glass]) {
    geo.userData.spacefaceSharedAsset = true;
    packFieldGeometry(geo);
    noDispose(geo);
  }
  return { steel, glass };
}

// Preserve hard normals and the narrow trim seams, even at nose distance.
export function packFieldGeometry(geo) {
  function pack(name, Type, scale) {
    const attr = geo.attributes[name];
    if (!attr || attr.normalized) return;
    const packed = new Type(attr.array.length);
    for (let i = 0; i < packed.length; i++) packed[i] = Math.round(attr.array[i] * scale);
    geo.setAttribute(name, new THREE.BufferAttribute(packed, attr.itemSize, true));
  }
  pack('normal', Int16Array, 32767);
  pack('color', Uint8Array, 255);
  pack('uv', Uint16Array, 65535);
  return geo;
}

// Cryo and Lagrange have no hall to publish a sheet. Keep the same
// inspection panels, even on a cold start, without fetching a 2K image.
let fieldMap;
function standbySteel() {
  if (fieldMap) return fieldMap;
  const indices = atob(FIELD_TRIM);
  const bytes = new Uint8Array(indices.length * 8);
  for (let i = 0; i < indices.length * 2; i++) {
    const pair = indices.charCodeAt(i >> 1);
    const rgb = FIELD_PALETTE[i % 2 ? pair & 15 : pair >> 4];
    bytes[i*4] = rgb >> 16;
    bytes[i*4+1] = rgb >> 8;
    bytes[i*4+2] = rgb;
    bytes[i*4+3] = 255;
  }
  fieldMap = new THREE.DataTexture(bytes, 256, 128);
  fieldMap.name = 'FortifyFieldTrim';
  fieldMap.userData.spacefaceSharedAsset = true;
  fieldMap.colorSpace = THREE.SRGBColorSpace;
  fieldMap.minFilter = THREE.LinearMipmapLinearFilter;
  fieldMap.magFilter = THREE.LinearFilter;
  fieldMap.generateMipmaps = true;
  fieldMap.needsUpdate = true;
  return fieldMap;
}

let steelMaterial;
export function fieldSteel() {
  if (steelMaterial) return steelMaterial;
  const metal = stampSharedMaterialRole(wearSteelSheet(new THREE.MeshStandardMaterial({
    name: 'FortifyArmoredCasing', vertexColors: true, metalness: .53, roughness: .61,
  }), standbySteel), SHARED_MATERIAL_ROLE.HULL);
  metal.userData.spacefaceSharedAsset = true;
  steelMaterial = noDispose(metal);
  return steelMaterial;
}

let kit;
export function fieldGun() {
  if (kit) return kit;
  function lamp(name, color, power) {
    const m = new THREE.MeshBasicMaterial({ name, color, vertexColors: true });
    m.color.multiplyScalar(power);
    m.userData.spacefaceSharedAsset = true;
    return noDispose(m);
  }
  kit = {
    ...buildHead(), metal: fieldSteel(),
    idle: lamp('CounterLocked', 0xff9c1e, 2),
    live: lamp('FortifyEmitter:kinetic_turret', 0xffebbd, 4),
    damaged: lamp('FortifyDamagedEmitter', 0xff571d, 3),
    offline: lamp('FortifyOfflineEmitter', 0x313a3f, 1),
  };
  return kit;
}
