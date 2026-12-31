// Tethys. The car travels along +X, riding the two amber rails at ±6.5 WU.
// Car castings use the yard's thousandths grid. Track is already in world units.
import * as THREE from 'three';
import { PICKUP_KIND } from '../core/pickupKind.js';
import { hash32 } from '../core/rng.js';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { plated, YARD_TRIM } from './relayStation.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { PICKUP_ROLE } from './vfx/fragmentFamilies.js';
import { getGeometry, getMaterial } from './visualResources.js';
import { worldPhase } from './worldFrame.js';

const { INSET, SHIELD, LOUVRE, CLAMP, STRAKE, DOOR } = YARD_TRIM;
const SIDES = [-1, 1];
const SUMP = 0x141921, IRON = 0x283341, WEB = 0x475462, PLATE = 0x6d7a84;
const STEEL = 0x9ca8ae, EDGE = 0xd4d3bd, OXIDE = 0x99452b, AMBER = 0xe49631;

// Positive-X end in winding order. Each entry paints the flat that follows it.
function extrusion(out, a, b, profile, ends) {
  const left = profile.map(([y,z]) => [a,y,z]);
  const right = profile.map(([y,z]) => [b,y,z]);
  for (let j = 0; j < profile.length; j++) {
    const k = (j + 1) % profile.length;
    const [, , ink, tile] = profile[j];
    out.face([left[j], left[k], right[k], right[j]], ink, 1, tile);
  }
  if (ends) {
    out.face(left.reverse(), ends);
    out.face(right, ends);
  }
}

// Each truck carries two pairs of flanged rollers. The axle ends and brakes
// sit outside the rail so the car keeps a low, broken silhouette from chase.
function truck(out, center) {
  out.part('SwitchyardFreightBogie');
  out.box([center,297,0], [765,154,1030], IRON);
  for (const side of SIDES) {
    out.box([center,340,side*536], [690,115,108], WEB);
    for (const x of [center-205, center+205]) {
      const rim = (r,z) => Array.from({ length: 8 }, (_, i) => {
        const a = (i + .5) * side * Math.PI / 4;
        return [x + r*Math.cos(a), 183 + r*Math.sin(a), side*z];
      });
      const tread = rim(178,397), lip = rim(178,569), hub = rim(102,615);
      for (let i = 0; i < 8; i++) {
        const k = (i + 1) % 8;
        out.face([tread[i],tread[k],lip[k],lip[i]], IRON);
        out.face([lip[i],lip[k],hub[k],hub[i]], i % 2 ? WEB : PLATE);
      }
      out.face(tread.reverse(), IRON);
      out.face(hub, SUMP);
      // The flat axle nut is inset into the outer boss.
      out.face([[x-51*side,132,side*617],[x+51*side,132,side*617],
        [x+51*side,234,side*617],[x-51*side,234,side*617]], STEEL);
    }
    out.box([center,258,side*571], [148,202,99], OXIDE);
  }
}

// Loads drag down on the centre lock. The channel flanges tuck behind
// the uprights at each end. The outside edge gets scraped bright by tugs.
function sideLocks(out, s) {
  out.part('SwitchyardFreightBrace');
  const side = (x,y,z) => [s*x,y,s*z];
  for (const h of SIDES) {
    const channel = (x, y, z) => side(h*x, y, z);
    const foot = channel(50,520,568), head = channel(430,897,568);
    const rim = channel(430,989,568), toe = channel(50,612,568);
    const faces = [
      [[foot,head,rim,toe], WEB],
      [[toe,rim,channel(430,989,523),channel(50,612,523)], STEEL],
      [[head,foot,channel(50,520,523),channel(430,897,523)], IRON],
    ];
    for (const [points, ink] of faces) out.face(h < 0 ? points.reverse() : points, ink);
  }
  // Broken black arrows follow the forward end on both sides of the load.
  const stencil = (x,y) => [x,y,s*529];
  for (const x of [-855,-723]) {
    for (const h of SIDES) {
      const points = [stencil(x,765),stencil(x+82,765),stencil(x+178,765+h*132),stencil(x+96,765+h*132)];
      out.face(h === s ? points : points.reverse(), SUMP);
    }
  }
  for (const x of [-1230,766]) {
    out.face([side(x,436,610),side(x+324,446,610),side(x+224,461,610),side(x+45,454,610)], EDGE);
  }
}

function endLock(out, s) {
  out.part('SwitchyardFreightDoorLock');
  out.box([s*1680,740,0], [86,109,896], IRON);
  const cap = (u,v) => [s*1728, 740+v, s*u];
  for (const h of SIDES) {
    const a = h*262;
    out.face([cap(a-104,-34),cap(a-104,34),cap(a+104,34),cap(a+104,-34)], STEEL, 1, CLAMP);
  }
  // Octagonal quarter-turn boss and a worn hand lever across the door seam.
  out.face(Array.from({length:8}, (_,i) => {
    const a = (i+.5)*Math.PI/4;
    return cap(122*Math.sin(a),122*Math.cos(a));
  }), AMBER);
  out.box([s*1738,740,0], [40,60,294], EDGE);
}

// Each of the spur's four scrap lots rides under a separate crossbar.
// The cut ends are bright, the folds still have their old coat of paint.
function scrapLoad(out) {
  out.part('SwitchyardBreakersLoad');
  const lots = [
    [865, 1125, 1060, 915, 1168, OXIDE, STEEL],
    [1010, 880, 1090, 1162, 897, WEB, OXIDE],
    [1180, 1090, 860, 1010, 930, STEEL, IRON],
    [826, 1030, 1140, 940, 1135, IRON, OXIDE],
  ];
  for (let j = 0; j < lots.length; j++) {
    const x = -240 + j * 480;
    const lot = lots[j];
    const edge = (i, s) => [x + s * 187, lot[i] + s * (i % 2 ? 48 : -32),
      (i - 2) * 174 + (i === 0 || i === 4 ? 0 : s * (j < 2 ? 62 : -52) * (i === 2 ? -.7 : 1))];
    for (let i = 0; i < 4; i++) {
      const a = edge(i,-1), b = edge(i+1,-1), c = edge(i+1,1), d = edge(i,1);
      const ink = [lot[5], WEB, lot[6], IRON][i];
      out.face([a,b,c], ink);
      out.face([a,c,d], i === j ? SUMP : ink);
    }
    // A sawn flange still sticking out of the compactor. Bury the bottom
    // and both ends in the load, keeping the lips below the corner castings.
    const z = j === 0 ? -180 : j === 1 ? 135 : j === 2 ? -225 : 4;
    const lip = (u, v, h) => [x + u, h + u * (j % 2 ? .25 : -.22), z + v + u * (j % 2 ? -.51 : .42)];
    const a = lip(-187,-29,1170), b = lip(-187,29,1170), c = lip(187,29,1170), d = lip(187,-29,1170);
    out.face([a,b,c,d], j === 2 ? AMBER : EDGE);
    out.face([a,d,lip(187,-29,822),lip(-187,-29,822)], IRON);
    out.face([c,b,lip(-187,29,822),lip(187,29,822)], WEB);
  }
}

function freightBody(spur) {
  const out = plated();
  const band = spur ? OXIDE : AMBER;
  truck(out,-1090);
  truck(out,1090);
  out.part('SwitchyardFreightSill');
  out.box([0,397,0], [3380,148,1120], IRON);
  for (const s of SIDES) {
    out.box([0,447,s*556], [3290,73,103], WEB);
    out.box([0,479,s*590], [3100,20,48], STEEL);
  }

  // Recessed panels between seven proud transverse hoops. Follow the route
  // stripe around the shoulders so the load reads from either camera.
  out.part('SwitchyardFreightBody');
  for (let i = 0; i < 6; i++) {
    const a = -1440 + 480*i;
    const enamel = i === 1 ? band : (i === 4 ? WEB : PLATE);
    const hatch = i === 1 ? SHIELD : i === 4 ? LOUVRE : INSET;
    extrusion(out, a, a+480, [
      ...(spur && i >= 2
        ? [[1135,-349,IRON], [760,-349,SUMP], [760,349,IRON]]
        : [[1135,-349,enamel,hatch]]),
      [1135,349,STEEL], [1012,524,enamel,STRAKE],
      [496,524,IRON], [451,451,SUMP], [451,-451,IRON],
      [496,-524,enamel,STRAKE], [1012,-524,STEEL],
    ]);
  }
  if (spur) scrapLoad(out);
  out.part('SwitchyardFreightRib');
  for (let i = 0; i < 7; i++) {
    const x = -1440 + i*480;
    const ink = i === 1 ? EDGE : i === 2 ? band : IRON;
    // Buried return edges leave the roof and both side flanges in one piece.
    extrusion(out,x-54,x+54,[
      [1180,-356,ink], [1180,356,ink], [1032,585,ink], [461,585,SUMP],
      [461,-585,ink], [1032,-585,ink],
    ], WEB);
    for (const s of SIDES) {
      // Cast shoe seats into the sill and rib. The buried back and bottom
      // need no metal.
      const shoe = (u,y,z) => [x+s*u,y,s*z];
      const a = shoe(-71,480,612), b = shoe(71,480,612), c = shoe(71,582,612), d = shoe(-71,582,612);
      const left = shoe(-71,582,524), right = shoe(71,582,524);
      out.face([a,b,c,d], i % 3 ? WEB : band, 1, CLAMP);
      out.face([d,c,right,left], PLATE);
      out.face([left,shoe(-71,480,524),a,d], IRON);
      out.face([c,b,shoe(71,480,524),right], IRON);
    }
  }
  // Dark lamp beds shelter the long row of glass from loading gear.
  for (const s of SIDES) out.box([0,1098,s*424], [3190,108,141], IRON);
  for (const s of SIDES) {
    sideLocks(out, s);
    out.part('SwitchyardFreightEndCap');
    out.box([s*1550,772,0], [172,724,1000], WEB);
    out.face([[s*1640,492,-394*s],[s*1640,1080,-394*s],[s*1640,1080,394*s],[s*1640,492,394*s]],
      STEEL, 1, DOOR);
    out.box([s*1661,786,0], [51,652,61], IRON);
    out.box([s*1660,1072,0], [94,90,890], band);
    endLock(out, s);
    out.part('SwitchyardFreightCornerPost');
    for (const z of SIDES) {
      out.box([s*1613,777,z*515], [200,842,202], IRON);
      out.box([s*1613,1150,z*515], [220,135,218], STEEL);
      const x = s*1613, w = z*515;
      out.face([[x-60,1221,w-50],[x-60,1221,w+50],[x+60,1221,w+50],[x+60,1221,w-50]], SUMP);
      out.face([[x-58*z,608,z*618],[x+58*z,608,z*618],[x+58*z,1020,z*618],[x-58*z,1020,z*618]],
        WEB, 1, STRAKE);
    }
    out.part('SwitchyardFreightCoupler');
    out.box([s*1649,401,0], [148,185,808], SUMP);
    out.box([s*1698,433,0], [118,176,299], WEB);
    out.face([[s*1760,362,-135*s],[s*1760,505,-135*s],[s*1760,505,135*s],[s*1760,362,135*s]],
      EDGE, 1, CLAMP);
  }
  return out.finish();
}

function gearTicks() {
  const out = createKitSurfaceBatch({ units: .001, painted: false });
  for (const side of SIDES) {
    out.part('SwitchyardFreightGearTick');
    for (let i = 0; i < 10; i++) {
      const x = -1350+i*300, z = side*432;
      // Bevelled glass, open only on the underside buried in the black bed.
      const lens = [[-1,-1],[-1,1],[1,1],[1,-1]];
      const top = lens.map(([a,b]) => [x+a*62,1196,z+b*43]);
      const base = lens.map(([a,b]) => [x+a*74,1152,z+b*62]);
      out.face(top);
      for (let j = 0; j < 4; j++) {
        const k = (j+1)%4;
        out.face([base[j],base[k],top[k],top[j]]);
      }
    }
  }
  return out.finish();
}

function metal(key, options) {
  return getMaterial(key, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial(options), SHARED_MATERIAL_ROLE.HULL));
}

function payload(shape, animated) {
  const root = new THREE.Group();
  Object.assign(root.userData, {
    kind: 'payload', interactionKind: 'payload', pickupKind: PICKUP_KIND.CARGO,
    pickupHalo: null, pickupRole: PICKUP_ROLE.POD, pickupShape: shape, animated,
  });
  return root;
}

export function buildSwitchyardFreight(e, nowSec = worldPhase, yardEnamel) {
  const root = payload('switchyard_freight', true);
  const spur = e.data?.switchyardLoopId === 'spur';
  const shell = getGeometry('swyard:car:' + (spur ? 'spur' : 'main'), () => freightBody(spur));
  const enamel = yardEnamel && typeof document !== 'undefined' ? yardEnamel()
    : metal('swyard:enamel', { vertexColors: true, roughness: .55, metalness: .56 });
  const car = new THREE.Mesh(shell, enamel);
  car.name = 'SwitchyardFreightBody';
  const glass = cloneMaterialPreservingShaderHooks(metal('swyard:tick', {
    color: 0x3a2002, emissive: 0xff9b1f, emissiveIntensity: 1.6, roughness: .35, metalness: .2,
  }));
  const lamp = new THREE.Mesh(getGeometry('swyard:ticks', gearTicks), glass);
  lamp.name = 'SwitchyardFreightGearTick';
  const phase = (hash32(String(e.id)) % 100) / 100 * Math.PI * 2;
  lamp.onBeforeRender = () => {
    glass.emissiveIntensity = root.userData.pickupFlashReduced === true
      ? 1.6 : 1.55 + .55 * Math.sin(nowSec() * 1.7 + phase);
  };
  car.add(lamp);
  root.add(car);
  const scale = Math.max(1, e.radius || 13) * 1.05;
  root.scale.setScalar(scale);
  // The same body can derail and be towed back. Keep the tilt below the
  // world pose, which the snapshot and ordnance presentation own.
  let tilted;
  root.userData.updateSwitchyardCar = entity => {
    const derailed = entity.data?.switchyardDerailed === true;
    if (tilted === derailed) return;
    tilted = derailed;
    root.userData.visualLanguage = derailed ? 'switchyard-freight-derailed' : 'switchyard-freight';
    car.rotation.z = derailed ? .35 : 0;
    car.position.y = derailed ? -.18 / scale : 0;
    car.updateMatrix();
  };
  root.userData.updateSwitchyardCar(e);
  return root;
}

// Preserve the long-distance two-line signal and four lit ties. A dark
// support web below the polished head makes each line a rail at car height.
function track(len, lit) {
  const out = createKitSurfaceBatch({ units: 1, painted: !lit });
  for (const side of SIDES) {
    out.part(lit ? 'SwitchyardRailLine' : 'SwitchyardRailWeb');
    const z = side * 6.5;
    if (lit) {
      extrusion(out,-len/2,len/2,[
        [.25,z-.52], [.25,z+.52], [.07,z+.7], [-.65,z+.7],
        [-.65,z-.7], [.07,z-.7],
      ], 0xffffff);
    } else {
      out.box([0,-.74,z], [len,.28,2.1], WEB);
    }
  }
  for (let i = 0; i < 16; i++) {
    if ((i % 4 === 3) !== lit) continue;
    const x = len * (-.46 + i*.06);
    out.part('SwitchyardRailTie');
    out.box([x,-.6,0], [3,.7,20], 0x38332c);
    if (!lit) {
      out.part('SwitchyardRailClip');
      for (const s of SIDES) {
        const z = s*8.2;
        out.face([[x-1.18,-.24,z-.73],[x-1.18,-.24,z+.73],
          [x+1.18,-.24,z+.73],[x+1.18,-.24,z-.73]], PLATE);
      }
    }
  }
  return out.finish();
}

export function buildSwitchyardRail(e) {
  const root = payload('switchyard_rail', false);
  const len = Math.max(20, Number(e.data?.railLength) || 200);
  const line = metal('swrail:line-lit', {
    color: 0x9a6420, emissive: 0xcf7a1e, emissiveIntensity: .3, roughness: .5, metalness: .6,
  });
  const tie = metal('swrail:steel', { vertexColors: true, roughness: .72, metalness: .55 });
  for (const lit of [false, true]) {
    const name = lit ? 'SwitchyardRailLine' : 'SwitchyardRailTie';
    const mesh = new THREE.Mesh(getGeometry(name + ':' + len, () => track(len, lit)), lit ? line : tie);
    mesh.name = name;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  root.userData.visualBounds = { center: [0,-.35,0], size: [len,1.2,20] };
  root.userData.visualLanguage = 'switchyard-rail';
  return root;
}
