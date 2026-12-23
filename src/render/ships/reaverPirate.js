// SF-REACH Reaver Pirate — bespoke pirate-conversion hero asset (spec §8.5, Phase 3 §20).
//
// §8.5 reading: "predatory reuse." A pirate ship is a STOLEN base hull with altered posture — not a
// designed warship. So this is the visual opposite of the Concord's institutional symmetry: it is
// asymmetric, weapon-studded, tagged, and neglected. The important question (§8.5) is what they
// MAINTAIN because they need it to survive — so the guns and drive are functional, while cargo/service
// surfaces are cannibalized.
//
// Construction logic vs §8.5 bullets:
//   - "stolen base hull with altered posture"        -> a LOFTED civilian drifter hull pitched nose-up + banked
//   - "weapons mounted where cargo/service was"      -> a bolted-on Reaver_HeavyCannon replacing the cargo bay
//   - "strong local damage and replacement"          -> a Reaver_Repair_Panel (mismatched-color quadrant)
//   - "broken symmetry around function"              -> one oversized off-center cannon, one vestigial cargo door
//   - "overpaint, tags, and kill marks"              -> a crimson Reaver_Decal_Tag (punk spray + kill tallies)
//   - "neglected thermal and access surfaces"        -> scorched, bent Reaver_Radiator_* fins (exactly 2)
//   - "hot, unstable emission"                       -> oversaturated red-orange flickering drive
//
// Craft tier: matches the Kestrel. Lofted stolen-civilian hull + PBR hull material (panel albedo +
// normal map + roughness, extra grime) + bolted cannon + speed-reactive flickering drive + LOD
// reaction (drops the tag decal at distance) + readable damage (nav strobe fails, plume destabilizes,
// the vestigial cargo door sheds at critical). Built from shipKit.js shared primitives.
//
// Coordinate contract: +X forward, +Y up, +Z starboard, metres. collisionRadius ~16-18 (enemies.js).
import * as THREE from 'three';
import * as kit from './shipKit.js';
import { mergeCompatibleGeometries } from '../geometryMerge.js';

const COLOR = Object.freeze({
  hull: '#5a4a44',          // dirty brown-grey base — a sun-bleached stolen civilian hull
  patch: '#7a6a5a',         // the mismatched repair panel (replaced quadrant, different paint)
  rust: '#6b3f2b',          // neglected thermal/access surfaces (§8.5)
  graphite: '#15100e',      // scorched mechanical structure
  gunmetal: '#2a2520',
  tag: '#D8334A',           // Crimson Reach overpaint (faction_reach crimson)
  drive: '#ff5522',         // hot unstable emission (§8.5) — oversaturated red-orange
  driveCore: '#ffcc66',
  warning: '#c28b35',
});

const DESIGN_RADIUS = 16;

// Two cut-down plates on the port rail, only the aft one left on starboard.
// Sweep the outboard face of each box back to a blunt, chipped tip.
const TRIM = [
  { x: -3.1, side: -1, width: 2.3, span: 4.3, sweep: 3.2 },
  { x: -0.8, side: -1, width: 1.8, span: 3.1, sweep: 1.8, painted: true },
  { x: -2.5, side: 1, width: 2.5, span: 3.6, sweep: 2.7 },
];

function cutFin(box, { side, sweep }) {
  const p = box.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) * side > 0) p.setX(i, p.getX(i) * 0.22 - sweep);
  }
  box.computeVertexNormals();
  return box;
}

// The release Rig has an open truss, not the loft below. Its rails sit at ±1.2 m.
// Bake into the existing painted primitive before hull coordinates, instancing and
// CPU detach. The same decoder runs on context restore, so its buffers match.
export function registerReaverTrim(loader, metadata) {
  if (!/^sf\.render\.ashline-rig(?:-lod[12])?$/.test(metadata?.assetId)) return;
  loader.register(() => ({
    name: 'ReaverTrim',
    afterRoot({ scene }) {
      for (const row of metadata.runtime?.primitives || []) {
        if (!/^LOD[012]_MOTION_HULL_CORE_Hull$/.test(row.name) || !row.matrix) continue;
        const mesh = scene.getObjectByName(row.name);
        if (mesh?.material?.userData?.forgeShip !== 'ashline_rig') continue;
        const toLocal = new THREE.Matrix4().fromArray(row.matrix).invert();
        const fins = TRIM.map(fin => rigFin(fin, toLocal, mesh.geometry.attributes));
        const merged = mergeCompatibleGeometries([mesh.geometry, ...fins]);
        if (merged) mesh.geometry = merged;
      }
    },
  }));
}

function rigFin(fin, toLocal, attributes) {
  const { x, side, width, span, painted } = fin;
  const box = cutFin(new THREE.BoxGeometry(width, 0.32, span), fin);
  box.translate(x, 0.3, side * (0.85 + span / 2)).applyMatrix4(toLocal);
  // Sample the plain plate patch the Rig's own hull panels use, not the whole 0..1 sheet.
  const uv = box.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, -0.02 + uv.getX(i) * 0.78, 0.58 + uv.getY(i) * 0.38);
  box.computeTangents();
  // Match the package's quantized buffers, including painted vertex colour.
  const count = box.attributes.position.count;
  for (const [name, source] of Object.entries(attributes)) {
    const values = box.attributes[name];
    if (!values && name !== 'color') continue;
    const size = source.itemSize;
    const packed = new THREE.BufferAttribute(new source.array.constructor(count * size), size, source.normalized);
    packed.gpuType = source.gpuType;
    for (let i = 0; i < count; i++) {
      if (name === 'color') packed.setXYZ(i, 1, painted ? 0.16 : 0.82, 0.75);
      else for (let j = 0; j < size; j++) packed.setComponent(i, j, values.getComponent(i, j));
    }
    box.setAttribute(name, packed);
  }
  return box;
}

/**
 * Build the bespoke Reaver Pirate mesh (a converted stolen civilian hull, §8.5).
 * @param {object} entity - the ship entity (reads radius for scale; default ~16).
 * @returns {THREE.Group} the ship mesh, with userData.hull (bankable), sockets, renderContract.
 */
export function buildReaverPirate(entity) {
  const root = new THREE.Group();
  root.name = 'Reaver_Pirate';
  root.userData.kind = 'ship';
  root.userData.assetId = 'SF_REACH_REAVER_PIRATE';

  const hull = new THREE.Group(); hull.name = 'Reaver_Pirate_Hull';
  root.add(hull); root.userData.hull = hull;

  const seed = kit.hashSeed(COLOR.hull + COLOR.tag);
  const hullMat = kit.pbrHullMaterial({ hull: COLOR.hull, accent: COLOR.tag, seed, panelCount: 10, metalness: 0.18, roughness: 0.78 });
  hullMat.name = 'Reaver_Hull';
  const patchMat = kit.pbrHullMaterial({ hull: COLOR.patch, accent: COLOR.tag, seed: seed + 2, panelCount: 6, metalness: 0.14, roughness: 0.82 });
  patchMat.name = 'Reaver_Patch';
  const rustMat = kit.standardMaterial(COLOR.rust, 0.92, 0.06); rustMat.name = 'Reaver_Rust';
  const graphiteMat = kit.machineryMaterial(COLOR.graphite, 0.6, 0.66); graphiteMat.name = 'Reaver_Graphite';
  const gunmetalMat = kit.machineryMaterial(COLOR.gunmetal, 0.5, 0.72); gunmetalMat.name = 'Reaver_Gunmetal';
  const tagGlowMat = kit.shadedSignal(COLOR.tag, 0.62); tagGlowMat.name = 'Reaver_TagGlow';

  // ---- stolen civilian drifter hull: a LOFTED multirole fuselage, PITCHED (altered posture, §8.5) ----
  // The base hull is symmetric, but we tilt the whole assembly nose-up + a slight roll to read as
  // "repurposed." A lofted shell reads as a real stolen civilian hull, not a crate of boxes.
  const baseGroup = new THREE.Group(); baseGroup.name = 'Reaver_BaseHull'; baseGroup.rotation.z = 0.06; hull.add(baseGroup);
  const REAVER_SECTIONS = [
    { x: -8.5,  halfY: 0.9,  halfZ: 1.8 },
    { x: -3.0,  halfY: 1.5,  halfZ: 2.3 },
    { x: 3.0,   halfY: 1.55, halfZ: 2.4 },
    { x: 8.0,   halfY: 1.2,  halfZ: 1.9 },
    { x: 12.5,  halfY: 0.3,  halfZ: 0.4 },
  ];
  const pressureHull = kit.addMesh(baseGroup, kit.loftXGeometry(REAVER_SECTIONS, 10), hullMat, 'Reaver_Pressure_Hull');
  pressureHull.castShadow = true;

  // Bake the loft's pitch into the boxes so the existing hull-level graphite and
  // crimson batches can absorb them. Leave both damage parts and radiators alone.
  baseGroup.updateMatrix();
  for (const fin of TRIM) {
    const { x, side, width, span, painted } = fin;
    const seat = kit.sectionAt(REAVER_SECTIONS, x);
    if (!seat.halfZ) continue;
    const plate = kit.addBox(hull, painted ? tagGlowMat : graphiteMat, 'Reaver_Trim',
      [width, 0.32, span], [x, 0.2, side * (seat.halfZ - 0.55 + span / 2)]);
    cutFin(plate.geometry, fin);
    plate.applyMatrix4(baseGroup.matrix);
  }

  // ---- mismatched repair panel (strong local damage + replacement, §8.5) ----
  // One quadrant of the hull is a visibly different-color replacement panel — reads as battle damage
  // repaired with whatever was available. Kept separate so its name survives the merge.
  const repairSec = kit.sectionAt(REAVER_SECTIONS, 2.0);
  const repairPanel = kit.addBox(baseGroup, patchMat, 'Reaver_Repair_Panel', [3.2, Math.min(1.35, repairSec.halfY * 1.1), 0.08], [2.0, 0.15, repairSec.halfZ - 0.05]);
  repairPanel.castShadow = true;
  repairPanel.userData.keepSeparate = true;

  // ---- broken symmetry: ONE oversized off-center cannon (weapons where cargo was, §8.5) ----
  // The cargo bay on the starboard side is gone — replaced by a bolted-on heavy gun pod. The port
  // side keeps a vestigial cargo door. This asymmetry-around-function is the core pirate read.
  const cannon = new THREE.Group(); cannon.name = 'Reaver_HeavyCannon';
  cannon.userData.keepSeparate = true; // group survives the merge (checked by name)
  const barrel = kit.addCylinderX(cannon, gunmetalMat, 'Reaver_Cannon_Barrel', 0.6, 7.0, [3.0, 0.8, 0], 12);
  barrel.castShadow = true;
  kit.addBox(cannon, graphiteMat, 'Reaver_Cannon_Mount', [2.0, 1.4, 1.8], [-1.0, 0.6, 0]);
  // muzzle brake + cooling rings on the cannon (reads as a real heavy gun)
  kit.addTorusX(cannon, gunmetalMat, 'Reaver_Cannon_Muzzle', 0.62, 0.08, [6.2, 0.8, 0], 8, 12);
  kit.addTorusX(cannon, gunmetalMat, 'Reaver_Cannon_Ring1', 0.66, 0.05, [4.2, 0.8, 0], 8, 10);
  hull.add(cannon);
  cannon.position.set(1.2, 0.15, 1.85); // planted on the starboard flank, barrel still clear of the hull

  // vestigial port cargo door (the other side wasn't weaponized) — a named secondary part shed at critical
  const doorSec = kit.sectionAt(REAVER_SECTIONS, 1.0);
  const cargoDoor = kit.addBox(baseGroup, patchMat, 'Reaver_CargoDoor_Port', [2.2, Math.min(1.15, doorSec.halfY), 0.08], [1.0, 0.05, -(doorSec.halfZ - 0.05)]);
  cargoDoor.castShadow = true;
  cargoDoor.userData.keepSeparate = true;
  cargoDoor.userData.damageRole = 'secondary';

  // ---- neglected/scorched radiator fins (neglected thermal surfaces, §8.5) — EXACTLY 2 ----
  // Bent, not groomed. Kept separate so both Reaver_Radiator_* names survive the merge.
  const radiators = [];
  for (const side of [-1, 1]) {
    const finSec = kit.sectionAt(REAVER_SECTIONS, -3.0);
    const fin = kit.addBox(baseGroup, rustMat, `Reaver_Radiator_${side < 0 ? 'Port' : 'Starboard'}`, [2.6, 0.08, 1.15], [-3.0, finSec.halfY * 0.35, side * (finSec.halfZ + 0.15)]);
    fin.rotation.z = side * -0.12;
    fin.castShadow = true;
    fin.userData.keepSeparate = true;
    radiators.push(fin);
  }

  // ---- overpaint tag + kill marks (punk decal, §8.5) ----
  // Crimson spray tag + kill tallies (style 'punk'). Kept separate so the LOD reaction drops it at
  // distance and so its Reaver_Decal_Tag name survives the merge.
  const tagDecalMat = kit.noseArtMaterial({ style: 'punk', accent: COLOR.tag, seed: seed + 11, tally: 7 });
  const tagSec = kit.sectionAt(REAVER_SECTIONS, 2.4);
  const tagDecal = kit.addDecal(hull, tagDecalMat, 'Reaver_Decal_Tag', [2.2, Math.min(1.05, tagSec.halfY * 0.85)], [2.4, 0.2, tagSec.halfZ - 0.04], [0, 0, 0]);

  // ---- hot unstable drive: a single oversized crude nozzle (hot emission, §8.5) ----
  // Oversaturated red-orange, flickering (the flicker flag destabilizes the plume + fan cadence).
  const drive = kit.buildDrive(hull, {
    name: 'Reaver_Drive', position: [-8.95, 0.15, 0], radius: 0.78, length: 1.05,
    materials: { dark: graphiteMat, accent: tagGlowMat },
    driveColor: COLOR.drive, coreColor: COLOR.driveCore, driveGlowOpacity: 0.62, flicker: true,
  });

  // ---- a dim red nav strobe on the spine (the one maintained light — they need it to dock) ----
  // Its damage animation must not dim the drive accent and other tag-colored details.
  const navMat = kit.emissiveMaterial(COLOR.tag, 1.05); navMat.name = 'Reaver_Nav_Strobe_Material';
  const navSec = kit.sectionAt(REAVER_SECTIONS, 0.5);
  const navLight = kit.addBox(hull, navMat, 'Reaver_Nav_Strobe', [0.16, 0.06, 0.06], [0.5, navSec.halfY * 0.9, 0]);
  navLight.userData.damageRole = 'navLight';
  navLight.userData.keepSeparate = true;
  const navLightBase = [navLight.material.emissiveIntensity];

  // ---- greeble: cannibalized surface detail (denser + grimier than a maintained hull) ----
  kit.scatterGreeble(hull, {
    R: DESIGN_RADIUS, length: 1.8, halfWidth: 0.15, height: 0.12, density: 0.55, seed: seed + 7,
    materials: { primary: patchMat, dark: graphiteMat, glow: tagGlowMat }, xMin: -0.30, xMax: 0.20,
  });

  // ---- sockets ----
  kit.addSocket(hull, 'SOCKET_Weapon_Front', [11.2, 0.95, 1.85], 'weapon'); // the off-center cannon muzzle
  kit.addSocket(hull, 'SOCKET_Engine_Main', [-8.6, 0.3, 0], 'engine', [-1, 0, 0]);
  kit.addSocket(hull, 'SOCKET_Trail_Main', [-8.9, 0.3, 0], 'vfx', [-1, 0, 0]);
  kit.addSocket(hull, 'SOCKET_Camera_Focus', [0, 0.4, 0], 'camera');

  // ---- finalize: merge static plates, wire LOD (drop tag decal at distance), hot flickering drive,
  //      and readable damage (nav strobe fails, vestigial cargo door sheds at critical). ----
  kit.mergeStaticByMaterial(hull, new Set([repairPanel, cargoDoor, cannon, tagDecal, ...radiators, navLight, drive.fan, drive.driveCore, drive.plume]));

  kit.finalizeShip({
    root, hull, entity, designRadius: DESIGN_RADIUS,
    decals: [tagDecal],
    driveParts: drive,
    damageParts: { navLights: [navLight], navLightBase, driveCore: drive.driveCore, plume: drive.plume, secondary: [cargoDoor], armor: [] },
  });

  root.userData.renderContract = {
    coordinateSystem: '+X forward, +Y up, +Z starboard',
    authoredMetres: true,
    nominalDimensions: [26, 5, 13],
    sockets: 4,
    drawCallTarget: '<= 16 before post-processing',
    factionGrammar: '§8.5 pirate — stolen hull, altered posture, broken symmetry, hot emission',
    damageStates: ['operational', 'stressed', 'damaged', 'critical', 'destruction'],
    version: 2,
  };
  return root;
}
