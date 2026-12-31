import * as THREE from 'three';
import { gunSteelMaterial } from '../fittedGuns.js';
import { Surface } from '../machinedSurface.js';
import { getGeometry } from '../visualResources.js';
import { bodyDamageTier } from '../vfx/bodyHitRead.js';
import { carriageSteel, finishCarriageGeometry, trim } from './carriageFinish.js';
import { damageTierViews } from './shipDamage.js';

// The broad planes are recognition marks at 30 px. In chase the deep leading
// faces and canted ends carry the same colours. Sections run out from the hull
// [span, trailing X, leading X, crown Y, optional heel rake] in thousandths
// of a hull radius. Rake cuts the top (+) or bottom (-) of the rear face.
const COAL = 0x20252b, IRON = 0x566170, STEEL = 0xb7bbb3, BONE = 0xffedd2;
const VERMILION = 0xff4724, CHERRY = 0xdd1633, RUST = 0x882825, GOLD = 0xffb521;

// The Dart's safety glass sits behind the sliding warhead. The socket
// puts the lamp origin 35 thousandths above the spine. Sink the skirt
// through the curved deck and leave the entire front window exposed.
function fuseRing(aft, fore, span, cut, y) {
  return [[aft, y, cut - span], [aft, y, span - cut], [aft + cut, y, span],
    [fore - cut, y, span], [fore, y, span - cut], [fore, y, cut - span],
    [fore - cut, y, -span], [aft + cut, y, -span]];
}

function fuseCasting() {
  const metal = new Surface();
  const seat = fuseRing(-.78, .89, .69, .24, -.38);
  const waist = fuseRing(-.78, .89, .69, .24, -.09);
  const lip = fuseRing(-.73, .84, .64, .21, .025);
  const seal = fuseRing(-.63, .74, .54, .18, .07);
  metal.sleeve(seat, waist, IRON, .28);
  // Keep the machined chamfer sharp between the two softer cast rings.
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    metal.face([waist[i], waist[j], lip[j], lip[i]], STEEL, 1, [.52, .52, 1, 1]);
  }
  metal.sleeve(lip, seal, 0xb66026, .48);
  metal.face(seal, COAL);

  // A crimped strap wraps the tail of the glass. The two exposed
  // panes share one private lamp colour, including while captured.
  const outside = [[-.59, .04], [-.55, .51], [-.39, .68], [.39, .68], [.55, .51], [.59, .04]];
  const inside = [[-.45, .04], [-.44, .44], [-.33, .6], [.33, .6], [.44, .44], [.45, .04]];
  const at = i => {
    const [z, y] = outside[i], [v, h] = inside[i];
    return [[-.35, y, z], [-.24, y, z], [-.24, h, v], [-.35, h, v]];
  };
  let a = at(0);
  for (let i = 0; i < 5; i++) {
    const b = at(i + 1);
    metal.face([a[0], b[0], b[1], a[1]], i === 2 ? STEEL : IRON);
    metal.face([a[1], b[1], b[2], a[2]], COAL);
    metal.face([a[3], b[3], b[0], a[0]], IRON);
    a = b;
  }
  return metal.geometry(true);
}

function fuseWindow() {
  const glass = new Surface();
  const foot = fuseRing(-.57, .68, .48, .16, .06);
  const crown = fuseRing(-.55, .66, .47, .15, .48);
  const top = fuseRing(-.42, .53, .34, .11, .62);
  glass.sleeve(foot, crown, BONE, 1);
  glass.sleeve(crown, top, BONE, 1);
  glass.face(top, BONE);
  return glass.geometry(true).deleteAttribute('color');
}

export function dartFuseHousing(scale, material) {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(getGeometry('dart:casting', fuseCasting), gunSteelMaterial),
    new THREE.Mesh(getGeometry('dart:window', fuseWindow), material));
  root.scale.setScalar(scale);
  return root;
}

// The three Bourse scavengers fly the same stripped Rig. Their equipment
// stays bolted on while the crew lies low and after the ambush starts.
// Keep the rails below the port canopy and leave the split bow open.
const scavengerTools = {
  // Long swept knives cut off a courier's escape. One blade was shortened.
  enemy_reaver_interceptor: {
    lids: [trim.slide, trim.vane, trim.band, trim.rail, trim.blade],
    heels: [trim.stop, trim.blade, trim.collar, trim.shutter, trim.tooth],
    depth: 88,
    ribs: [[74, -176, 109, 78], [157, -232, 76, 86], [263, -341, 16, 108],
      [311, -376, -32, 118], [458, -562, -358, 143], [513, -684, -635, 173]],
    short: [[74, -176, 109, 78], [157, -232, 76, 86], [263, -341, 16, 108],
      [311, -376, -32, 118], [417, -511, -285, 134], [428, -512, -329, 140]],
    paint: [IRON, RUST, 0xe4d3b8, RUST, STEEL],
    aft: [COAL, RUST, BONE, RUST, STEEL],
  },
  // A stolen induction bank. The port gun has only a stump of its rail.
  enemy_reaver_skirmisher: {
    lids: [trim.slide, trim.shutter, trim.band, trim.rail, trim.band],
    heels: [trim.spar, trim.shutter, trim.stop, trim.collar, trim.latch],
    depth: 132,
    ribs: [[68, -343, 98, 92], [163, -390, 42, 120], [273, -281, 18, 139],
      [308, -319, 384, 152], [374, -296, 568, 161, 42], [417, -252, 449, 128]],
    short: [[68, -343, 98, 92], [163, -390, 42, 120], [273, -281, 18, 139],
      [308, -319, 58, 152], [374, -296, 44, 161, 42], [417, -252, 15, 139]],
    paint: [COAL, RUST, IRON, 0x8d999b, 0xae2922],
    aft: [COAL, IRON, RUST, STEEL, RUST],
  },
  // Twin sprung catch plates. One salvaged yellow heel still wears the
  // pale return of its dockyard owner.
  enemy_reaver_tug: {
    lids: [trim.slide, trim.band, trim.jaw, trim.ram, trim.band],
    portLid: trim.jaw, portPatch: 3,
    heels: [trim.stop, trim.shutter, trim.collar, trim.tooth, trim.latch],
    depth: 171,
    ribs: [[75, -136, 176, 75], [167, -103, 209, 69], [286, 35, 263, 79],
      [335, 62, 587, 108], [436, 179, 665, 133, -37], [458, 284, 571, 111]],
    paint: [IRON, RUST, COAL, 0xcc8934, COAL],
    aft: [COAL, RUST, IRON, 0xd79131, IRON],
  },
};

// Stroke is the fore/aft travel, lift and roll of the rigid carriage. The
// central gap is real, including at full travel. Guns, lamps and exhaust
// remain at their authored sockets.
const tools = {
  ...scavengerTools,
  // A forked, swept yellow jacket. The two tips pull back and lift together
  // when the swarm folds into an attack pass.
  wasp_swarmer: {
    lids: [trim.slide, trim.vane, trim.band, trim.jaw, trim.band],
    heels: [trim.stop, trim.shutter, trim.collar, trim.blade, trim.stop],
    stroke: [-172, 38, 0], depth: 95,
    ribs: [[58, -116, 327, 88], [183, -167, 262, 89], [388, -325, 75, 119],
      [453, -379, 12, 133], [584, -498, -207, 169], [649, -540, -400, 192]],
    paint: [COAL, GOLD, COAL, GOLD, BONE],
    // The swept bars wrap around the trailing edge. Leave a dark cuff
    // beside the motor so the two wings stay separate at chase distance.
    aft: [COAL, GOLD, COAL, GOLD, IRON],
  },
  // Two thick explosive lobes, porcelain caps and a black retaining hoop.
  // Leave the lamp aft of the split warhead, even as the arming shoe slides.
  detonator_dart: {
    lids: [trim.slide, trim.charge, trim.band, trim.band, trim.rail],
    heels: [trim.stop, trim.latch, trim.collar, trim.collar, trim.stop],
    stroke: [108, 32, 0], depth: 214,
    ribs: [[38, 203, 676, 148], [109, 168, 739, 188, 41], [275, 132, 655, 210, 64],
      [353, 137, 608, 190, 28], [460, 169, 513, 144, 15], [495, 244, 427, 93]],
    paint: [COAL, VERMILION, COAL, BONE, RUST],
    aft: [COAL, VERMILION, COAL, BONE, RUST],
  },
  // The ace presents one long scythe, with a short counterweight on
  // the opposite side. It banks further into the existing pass animation.
  corsair_raider: {
    lids: [trim.slide, trim.vane, trim.band, trim.jaw, trim.band],
    heels: [trim.stop, trim.blade, trim.collar, trim.shutter, trim.shoe],
    stroke: [91, 14, 0.14], depth: 114,
    ribs: [[95, -381, 180, 115], [236, -322, 155, 132, 19], [370, -240, 173, 137, 33],
      [462, -150, 225, 125, 33], [608, 61, 380, 115, 18], [694, 278, 533, 152]],
    short: [[95, -381, 180, 115], [236, -322, 155, 132, 19], [300, -336, 78, 150, 22],
      [344, -360, 22, 164, 12], [406, -407, -119, 191, -19], [435, -411, -283, 214, -32]],
    paint: [COAL, CHERRY, BONE, CHERRY, CHERRY],
    aft: [COAL, CHERRY, BONE, CHERRY, RUST],
  },
  // Parallel, long-stroke induction rails either side of the muzzle.
  lancer_sniper: {
    lids: [trim.band, trim.rail, trim.slide, trim.rail, trim.band],
    heels: [trim.stop, trim.collar, trim.stop, trim.collar, trim.stop],
    stroke: [211, 9, 0], depth: 104,
    ribs: [[56, -450, 691, 127], [98, -490, 706, 154, 26], [164, -490, 707, 162, 26],
      [191, -428, 654, 152], [243, -394, 250, 119, -21], [262, -318, 184, 93]],
    paint: [VERMILION, 0xdfffe9, COAL, STEEL, VERMILION],
    // Two pale ceramic rail ends, isolated from the steel cradle.
    aft: [VERMILION, 0xdfffe9, COAL, IRON, VERMILION],
  },
  // Square shields with replaceable corners, shoved forward to ram.
  bruiser_brawler: {
    lids: [trim.slide, trim.ram, trim.band, trim.jaw, trim.rail],
    portLid: trim.vane,
    heels: [trim.stop, trim.latch, trim.collar, trim.tooth, trim.stop],
    stroke: [119, 4, 0], depth: 258,
    ribs: [[76, 281, 713, 181], [179, 211, 762, 251, 66], [355, 173, 762, 267, 66],
      [401, 225, 743, 244, -28], [555, 161, 739, 219, -28], [593, 199, 696, 179]],
    paint: [IRON, 0xab2429, COAL, CHERRY, STEEL],
    // The return on the replaceable outer shoe folds under the red ram.
    aft: [IRON, 0xab2429, COAL, CHERRY, STEEL],
  },
  // Rubber-faced jaws around the load, closing the gap to the wreck.
  load_tug: {
    lids: [trim.slide, trim.jaw, trim.band, trim.rail, trim.band],
    heels: [trim.stop, trim.tooth, trim.collar, trim.latch, trim.stop],
    stroke: [130, -15, 0], depth: 178,
    ribs: [[117, 121, 487, 195], [229, 67, 534, 173, 42], [315, 109, 752, 157, 42],
      [372, 229, 778, 156], [448, 432, 771, 159, -32], [492, 458, 732, 134, -32]],
    paint: [IRON, GOLD, COAL, 0xffd971, COAL],
    aft: [COAL, GOLD, COAL, 0xffd971, COAL],
  },
  // A broad pack leader with mismatched salvage outriggers. The recovery
  // vanes rake down aft and kick sideways as it rocks into its pass.
  reaver_pirate: {
    lids: [trim.slide, trim.vane, trim.band, trim.ram, trim.band],
    portLid: trim.jaw,
    heels: [trim.stop, trim.shutter, trim.collar, trim.latch, trim.stop],
    stroke: [-92, 8, -0.18], depth: 165,
    ribs: [[99, -489, 214, 135], [201, -510, 146, 176], [318, -608, 94, 155],
      [354, -619, 24, 140], [452, -659, -225, 98], [477, -641, -271, 73]],
    paint: [COAL, RUST, COAL, VERMILION, STEEL],
    // Only the port outrigger has a pale replacement shoe.
    aft: [COAL, RUST, COAL, VERMILION, IRON],
    portPatch: 3,
  },
};
const stock = new Map();

// The lip is bright on top and deep enough to catch the light head-on.
// Each side gets a closed cut at the break. Taking a corner off exposes
// the dark backing instead of leaving a hole through to the sky.
function section([span, aft, fore, y, rake = 0], side, depth) {
  const z = side * span;
  const bevel = Math.min((fore - aft) * .22, depth * .32);
  return [[aft + Math.max(0, rake), y - bevel, z], [fore - bevel, y, z], [fore, y - bevel, z],
    [fore, y - depth, z], [aft + Math.max(0, -rake), y - depth, z]];
}

function makeCarriage(tool) {
  const skin = new Surface();
  const uv = [];
  function panel(side, start, end, seal) {
    const ribs = side < 0 && tool.short || tool.ribs;
    const face = (points, color, cell, value = 1, tint, reverse = false) => {
      const [x, y, w, h] = cell;
      const u = x + 2.5, v = y + 2.5, r = x + w - 2.5, t = y + h - 2.5;
      // Caps run from the trailing upper corner around the nose bevel.
      // Reverse the UV winding with the face so both runners travel forward.
      const corners = points.length === 5
        ? [[u, t - (t-v)*.32], [r - (r-u)*.1, t], [r, t - (t-v)*.32], [r, v], [u, v]]
        : [[u, v], [r, v], [r, t], [u, t]];
      if ((side < 0) !== reverse) { points.reverse(); tint?.reverse(); corners.reverse(); }
      for (const [s, t] of corners) uv.push(s, t);
      skin.face(points, color, value, tint);
    };
    let a = section(ribs[start], side, tool.depth);
    if (start === 0) face(a.slice(), IRON, trim.spar);
    for (let i = start; i < end; i++) {
      const b = section(ribs[i + 1], side, tool.depth);
      const color = tool.paint[i];
      // The hand tally stays on one plate. The Reaver's scavenged port
      // corner is an old tug jaw with a pale return, not a matched pair.
      const lid = side < 0 && tool.lids[i] === trim.ram ? tool.portLid : tool.lids[i];
      face([a[0], b[0], b[1], a[1]], color === COAL && lid === trim.slide ? IRON : color,
        lid, 1, [.46, .69, 1.3, 1.07]);
      face([a[1], b[1], b[2], a[2]], color === COAL ? IRON : BONE, trim.plain, .89);
      face([a[2], b[2], b[3], a[3]], color, trim.shoe, 1, [1.2, 1, .46, .43]);
      face([a[3], b[3], b[4], a[4]], color, trim.plain, .39);
      // Shade the underside and keep the replacement enamel below white.
      const patch = side < 0 && tool.portPatch === i;
      face([a[4], b[4], b[0], a[0]], patch ? BONE : tool.aft[i],
        tool.heels[i], patch ? .56 : 1, [.26, .4, 1.09, .91]);
      a = b;
    }
    // An exposed cut shows two lines trapped between the spar webs.
    // The root uses the opposite winding from the outboard cut.
    face(a, seal, trim.spar, 1, null, true);
  }
  // Lay the survivors down first. Each damage tier is a shorter prefix of
  // the same buffers. The centre remains legible even under critical damage.
  panel(1, 0, 3, COAL);
  panel(-1, 0, 3, COAL);
  const critical = skin.indices.length;
  panel(1, 3, 4, IRON);
  const wounded = skin.indices.length;
  panel(1, 4, 5, STEEL);
  const chipped = skin.indices.length;
  panel(-1, 3, 5, STEEL);
  const whole = skin.geometry(true);
  finishCarriageGeometry(whole, uv);
  return damageTierViews(whole, [skin.indices.length, chipped, wounded, critical]);
}

function carriageViews(id) {
  let views = stock.get(id);
  if (!views) stock.set(id, views = Object.freeze(makeCarriage(tools[id])));
  return views;
}

// The admission mesh can read the same outline in thousandths of a
// hull radius without mounting a live weapon or loading its material.
export function intactCarriageGeometry(id) {
  return Object.hasOwn(tools, id) ? carriageViews(id)[0] : null;
}

function mountCarriage(hull, geometry, name) {
  const carriage = new THREE.Mesh(geometry, carriageSteel(gunSteelMaterial));
  carriage.name = name;
  carriage.userData.keepSeparate = true;
  carriage.scale.setScalar(.001);
  carriage.updateMatrix();
  carriage.matrixAutoUpdate = false;
  hull.add(carriage);
  return carriage;
}

// The inner frame survives the last damage tier. Keep it at rest without
// re-arming a Dart's warhead or installing live attack and damage drivers.
export function mountWreckCarriage(hull, id) {
  if (id === 'detonator_dart' || !Object.hasOwn(tools, id)) return null;
  return mountCarriage(hull, carriageViews(id)[3], 'WreckCarriage_' + id);
}

export function fitHostileHardware(root, entity) {
  const d = entity.data;
  const scavenger = Object.hasOwn(scavengerTools, d?.assetRef);
  if (!scavenger && entity.team !== 1) return;
  const id = scavenger ? d.assetRef : d?.enemyTypeId || d?.lootTableId || d?.archetypeId;
  if (!Object.hasOwn(tools, id)) return;
  const hull = root.userData.hull;
  const tool = tools[id];
  const views = carriageViews(id);
  const carriage = mountCarriage(hull, views[bodyDamageTier(entity.hull, entity.hullMax)], 'AttackCarriage_' + id);
  // Only this live attachment may switch between the four shared index
  // prefixes. Keep geometry references out of serializable userData.
  carriage.sfAttackCarriageViews = views;

  const damage = root.userData.updateDamageState;
  root.userData.updateDamageState = (live, now) => {
    damage?.(live, now);
    if (live.hull > 0) carriage.geometry = views[bodyDamageTier(live.hull, live.hullMax)];
  };
  if (!tool.stroke) return;
  const [travel, lift, roll] = tool.stroke;
  let shown = 0;
  hull.userData.setAttackStroke = charge => {
    if (shown === charge) return;
    shown = charge;
    carriage.position.set(travel * .001 * charge, lift * .001 * charge, 0);
    carriage.rotation.x = roll * charge;
    carriage.updateMatrix();
  };
}
