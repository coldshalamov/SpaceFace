// Procedural place geometry. Colliders and gameplay identity stay with the source entity.
import * as THREE from 'three';
import { hash32 } from '../core/rng.js';
import { resolveSectorWreckLandmark } from '../data/sectorVisualProfiles.js';
import { HABITATION_KIT_MODEL_BY_ID, ROCK_INTERIOR_KIT_MODEL_BY_ID } from '../data/everydaySpaceKitDressing.js';
import { NEST_BAFFLE_COLLIDER_ID, NEST_BAFFLE_PLACE_ID } from '../data/nestVisit.js';
import { buildAlienGrowthProp } from './faunaVisuals.js';
import { buildMachineProp } from './machineVisuals.js';
import { fitWorkfleetWreck } from './workfleetWrecks.js';
import { finishHabitationPart } from './habitationFinish.js';
import { mountRockInteriorFinish, finishRockInterior } from './rockInteriorFinish.js';

// ── Sector wreck landmarks (fh2-u-sector-landmarks) ──────────────────────────────────────
// Four named wreck POIs draw the shape their name promises instead of the shared dead
// hulk. Procedural neon-clockwork bodies: gunmetal plate, gear-tick glow dashes along the
// edges, built in the XZ plane at the entity's own radius so the drawn span matches the
// collider the sim already gives the POI. No GLB exists for these shapes by design — the
// fallback builder owns them, like the alien_growth_/machine_ families above.

let sectorLandmarkMaterials = null;
function getSectorLandmarkMaterials() {
  if (!sectorLandmarkMaterials) {
    const std = (color, roughness, metalness, emissive = 0x000000, emissiveIntensity = 0) => new THREE.MeshStandardMaterial({
      color, roughness, metalness, emissive, emissiveIntensity,
    });
    sectorLandmarkMaterials = {
      enamel: Object.assign(std(0xffffff, .57, .49), { vertexColors: true }),
      hull: std(0x3d4652, 0.5, 0.72),
      dark: std(0x22282f, 0.68, 0.55),
      worn: std(0x565e66, 0.62, 0.6),
      ice: std(0xdff4ff, 0.2, 0.05, 0x2f7f9f, 1.35),
      glowCyan: std(0x0b1518, 0.4, 0.2, 0x53e9ff, 2.4),
      glowAmber: std(0x180f08, 0.4, 0.2, 0xffa64d, 2.2),
      glowPale: std(0x10161a, 0.4, 0.2, 0xcfeeff, 1.35),
    };
  }
  return sectorLandmarkMaterials;
}

const sectorLandmarkGeometryCache = new Map();
function sectorLandmarkGeo(key, make) {
  if (!sectorLandmarkGeometryCache.has(key)) {
    const geometry = make();
    geometry.userData = { ...(geometry.userData || {}), spacefaceSharedAsset: true };
    sectorLandmarkGeometryCache.set(key, geometry);
  }
  return sectorLandmarkGeometryCache.get(key);
}

function sectorLandmarkMesh(name, geometry, material, parent) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Share one cube across all four kits. Dimensions belong to the mesh, so two
// parts with the same role can have different sizes regardless of build order.
let unitBox;
function boxMesh(name, material, parent, r, w, h, d) {
  unitBox ??= sectorLandmarkGeo('box', () => new THREE.BoxGeometry());
  const mesh = sectorLandmarkMesh(name, unitBox, material, parent);
  mesh.scale.set(w * r, h * r, d * r);
  return mesh;
}

function cylinder(top, base, height, segments) {
  return sectorLandmarkGeo(`cyl_${top}_${base}_${height}_${segments}`,
    () => new THREE.CylinderGeometry(top, base, height, segments));
}

function placeParts(root, prefix, r) {
  function pose(mesh, x, y, z, yaw) {
    mesh.position.set(x * r, y * r, z * r);
    if (yaw) mesh.rotation.y = yaw;
    return mesh;
  }
  return {
    box(name, mat, w, h, d, x, y, z, yaw) {
      return pose(boxMesh(prefix + name, mat, root, r, w, h, d), x, y, z, yaw);
    },
    add(name, geo, mat, x, y, z, yaw) {
      const mesh = sectorLandmarkMesh(prefix + name, geo, mat, root);
      mesh.scale.setScalar(r);
      return pose(mesh, x, y, z, yaw);
    },
  };
}

// A row of short gear-tick glow dashes along a straight edge (local units, r = radius).
function sectorLandmarkTickRow(parent, name, material, r, fromX, toX, z, y, count, tickLen) {
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const tick = boxMesh(`${name}_${i}`, material, parent, r, tickLen, 0.006, 0.016);
    tick.position.set((fromX + (toX - fromX) * t) * r, y * r, z * r);
  }
}

function buildSectorWreckLandmarkProp(landmark, radius) {
  const mats = getSectorLandmarkMaterials();
  const r = Math.max(4, Number(radius) || landmark.radius || 42);
  const root = new THREE.Group();
  root.name = `SF_SectorLandmark_${landmark.shape}`;
  root.rotation.y = -Number(landmark.yawRad) || 0;

  if (landmark.shape === 'driller' || landmark.shape === 'freighter') {
    const kit = placeParts(root, landmark.shape + '_', r);
    fitWorkfleetWreck(landmark.shape, kit, sectorLandmarkGeo, mats);
  } else if (landmark.shape === 'cut_runner') {
    // C. a runner sheared in two: nose half and engine half drifted apart, cut rims lit.
    const fwdGroup = new THREE.Group();
    fwdGroup.name = 'cut_runner_fwd';
    // Look pass: halves drift further apart across the break and yaw away from
    // each other, so the shear reads as a V from above instead of one hull.
    fwdGroup.position.set(0.62 * r, 0.14 * r, 0.52 * r);
    fwdGroup.rotation.y = 0.95;
    root.add(fwdGroup);
    const fwdHull = boxMesh('cut_runner_fwd_hull', mats.hull, fwdGroup, r, 0.78, 0.32, 0.46);
    fwdHull.position.set(0, 0, 0);
    const nose = sectorLandmarkMesh('cut_runner_nose', sectorLandmarkGeo('lm_cut_nose', () => {
      const g = new THREE.ConeGeometry(0.24, 0.55, 10);
      g.rotateZ(-Math.PI / 2);
      return g;
    }), mats.worn, fwdGroup);
    nose.scale.setScalar(r);
    nose.position.set(0.62 * r, 0, 0);
    const aftGroup = new THREE.Group();
    aftGroup.name = 'cut_runner_aft';
    aftGroup.position.set(-0.62 * r, 0.04 * r, -0.48 * r);
    aftGroup.rotation.y = -0.75;
    root.add(aftGroup);
    const aftHull = boxMesh('cut_runner_aft_hull', mats.hull, aftGroup, r, 0.85, 0.34, 0.5);
    for (const side of [-1, 1]) {
      const engine = sectorLandmarkMesh(`cut_runner_engine_${side}`, sectorLandmarkGeo('lm_cut_engine', () => {
        const g = new THREE.CylinderGeometry(0.13, 0.17, 0.28, 10);
        g.rotateZ(Math.PI / 2);
        return g;
      }), mats.dark, aftGroup);
      engine.scale.setScalar(r);
      engine.position.set(-0.55 * r, 0, side * 0.14 * r);
    }
    // Lit sheared faces: a pale tick row across each cut plane.
    const cutFwd = boxMesh('cut_runner_cut_fwd', mats.glowPale, fwdGroup, r, 0.1, 0.52, 0.62);
    cutFwd.position.set(-0.42 * r, 0, 0);
    const cutAft = boxMesh('cut_runner_cut_aft', mats.glowPale, aftGroup, r, 0.1, 0.54, 0.66);
    cutAft.position.set(0.46 * r, 0, 0);
    sectorLandmarkTickRow(root, 'cut_runner_ticks', mats.glowCyan, r, -0.85, 0.8, 0.24, 0.28, 7, 0.06);
    for (let i = 0; i < 4; i += 1) {
      const shard = boxMesh(`cut_runner_shard_${i}`, mats.worn, root, r, 0.16, 0.08, 0.12);
      shard.position.set((i - 1.5) * 0.22 * r, 0.03 * r, (i % 2 ? 0.2 : -0.18) * r);
      shard.rotation.y = i * 0.8;
    }
  } else if (landmark.shape === 'ice_hull') {
    // D. a hull locked inside its ice: dark core under tilted pale ice plates.
    const core = boxMesh('ice_hull_core', mats.hull, root, r, 1.35, 0.34, 0.48);
    core.position.set(0, 0.1 * r, 0);
    const bridge = boxMesh('ice_hull_bridge', mats.dark, root, r, 0.32, 0.3, 0.34);
    bridge.position.set(0.45 * r, 0.34 * r, 0);
    const plates = [
      [-0.45, 0.3, 0.3], [-0.05, 0.34, -0.2], [0.38, 0.3, 0.24],
      [-0.25, 0.26, -0.3], [0.15, 0.24, 0.3], [-0.6, 0.2, -0.12],
    ];
    plates.forEach(([x, z, yaw], i) => {
      const plate = boxMesh(`ice_hull_plate_${i}`, mats.ice, root, r, 0.84, 0.28, 0.74);
      plate.position.set(x * r, (0.32 + (i % 3) * 0.04) * r, z * r);
      plate.rotation.set((i % 2 ? -1 : 1) * 0.12, yaw, (i % 3 - 1) * 0.14);
      // Bold cyan crack ticks laid across each plate top (look pass): the old
      // side tick rows sat inside the plates and never showed from above.
      for (let c = 0; c < 2; c += 1) {
        const crack = boxMesh(`ice_hull_crack_${i}_${c}`, mats.glowCyan, root, r, c ? 0.34 : 0.52, 0.035, 0.08);
        const along = (c ? 0.14 : -0.1) * r;
        crack.position.set(
          x * r + Math.cos(yaw) * along - Math.sin(yaw) * (c ? -0.08 : 0.06) * r,
          (0.48 + (i % 3) * 0.04) * r,
          z * r + Math.sin(yaw) * along + Math.cos(yaw) * (c ? -0.08 : 0.06) * r,
        );
        crack.rotation.y = yaw + (c ? 0.5 : -0.35);
      }
    });
    const prow = sectorLandmarkMesh('ice_hull_prow', sectorLandmarkGeo('lm_ice_prow', () => {
      const g = new THREE.ConeGeometry(0.3, 0.7, 4);
      g.rotateZ(-Math.PI / 2);
      return g;
    }), mats.ice, root);
    prow.scale.set(r, r * 0.55, r);
    prow.position.set(0.85 * r, 0.16 * r, 0);
    sectorLandmarkTickRow(root, 'ice_hull_ticks', mats.glowCyan, r, -0.62, 0.62, 0.4, 0.55, 8, 0.11);
    sectorLandmarkTickRow(root, 'ice_hull_ticks_b', mats.glowCyan, r, -0.62, 0.62, -0.4, 0.55, 8, 0.11);
  }
  root.userData.sectorLandmark = landmark.shape;
  root.userData.placeId = landmark.placeId;
  return root;
}

// ── Habitation kit (fh2-u-habitation-kit) ────────────────────────────────────
// Twelve reusable lived-in/garrison place parts: gunmetal and brass plate,
// amber gear-tick lit edges, lit windows. Procedural-only like the landmark
// bodies above — built in unit fractions of the dressing row's radius so the
// drawn span matches the row's collider radius. No steam, no fantasy.

let habitationMaterials = null;
function getHabitationMaterials() {
  if (!habitationMaterials) {
    habitationMaterials = {
      ...getSectorLandmarkMaterials(),
      // Fix round: habitation lit edges burn brighter than the shared landmark
      // glows so lit windows, hatch slits and gear-tick rows read at play zoom
      // (amber/cyan gear ticks, never steam). Shared landmark mats untouched.
      glowAmber: new THREE.MeshStandardMaterial({
        color: 0x2a1808, roughness: 0.35, metalness: 0.2, emissive: 0xffa64d, emissiveIntensity: 3.4,
      }),
      glowCyan: new THREE.MeshStandardMaterial({
        color: 0x0a1a20, roughness: 0.35, metalness: 0.2, emissive: 0x53e9ff, emissiveIntensity: 3.6,
      }),
      glowPale: new THREE.MeshStandardMaterial({
        color: 0x16202a, roughness: 0.4, metalness: 0.2, emissive: 0xcfeeff, emissiveIntensity: 2.2,
      }),
      brass: new THREE.MeshStandardMaterial({ color: 0x9a7434, roughness: 0.42, metalness: 0.85 }),
      cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05 }),
      paper: new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.85, metalness: 0.02,
        emissive: 0x33270f, emissiveIntensity: 0.35,
      }),
    };
  }
  return habitationMaterials;
}

function buildHabitationPartProp(placeId, radius) {
  const mats = getHabitationMaterials();
  const r = Math.max(3, Number(radius) || 10);
  const stem = String(placeId || '').replace(/^place_hab_/, '');
  const root = new THREE.Group();
  root.name = `SF_Habitation_${stem}`;
  root.userData.placeId = placeId;
  root.userData.colliderId = HABITATION_KIT_MODEL_BY_ID[placeId]?.colliderId
    || `habitation:${stem}`;
  return finishHabitationPart(root, stem, r, mats);
}

// ── Rock-interior kit (fh2-u-rock-interior-kit) ─────────────────────────────
// Ten reusable manufactured-terrain parts for the inside of mined rock: cut
// bay frames with rock cheeks, slatted blast baffles, terraced cut faces with
// strata bands, ore rail runs, lamp rows, scaffold decks, crusher bays, shaft
// collars, conduit runs and shoring rib arches. Gunmetal and brass banding on
// cut rock, amber/cyan gear-tick lit edges. Procedural-only like the
// habitation kit — built in unit fractions of the dressing row's radius (42-55
// WU, spans 90-140 WU) so each part reads at the normal play camera. No steam,
// no fantasy.

let rockInteriorMaterials = null;
function getRockInteriorMaterials() {
  if (!rockInteriorMaterials) {
    rockInteriorMaterials = {
      ...getSectorLandmarkMaterials(),
      brass: new THREE.MeshStandardMaterial({ color: 0x9a7434, roughness: 0.42, metalness: 0.85 }),
      rock: new THREE.MeshStandardMaterial({ color: 0x77675a, roughness: 0.95, metalness: 0.04 }),
      rockDark: new THREE.MeshStandardMaterial({ color: 0x4c4239, roughness: 0.97, metalness: 0.03 }),
      shaft: new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 1, metalness: 0 }),
    };
  }
  return rockInteriorMaterials;
}

function buildRockInteriorPartProp(placeId, radius) {
  const stem = String(placeId || '').replace(/^place_rockint_/, '');
  const size = Math.max(10, Number(radius) || 48);
  const root = new THREE.Group();
  root.name = `SF_RockInterior_${stem}`;
  root.userData.placeId = placeId;
  root.userData.colliderId = ROCK_INTERIOR_KIT_MODEL_BY_ID[placeId]?.colliderId
    || `rockInterior:${stem}`;
  if (mountRockInteriorFinish(root, stem, size)) return root;
  const mats = getRockInteriorMaterials();
  const r = 1; // Finish each fixed kit once in local units, then mount at the live dressing radius.
  const { box, add } = placeParts(root, `ri_${stem}_`, r);

  if (stem === 'bay_frame') {
    // Two cut-rock cheeks carrying a steel lintel: a made mouth in the face.
    for (const side of [-1, 1]) {
      box(`cheek_${side}`, mats.rock, 0.52, 1.05, 0.85, side * 0.78, 0.52, 0);
      box(`cheekband_${side}`, mats.brass, 0.58, 0.1, 0.92, side * 0.78, 0.18, 0);
      box(`cheeklamp_${side}`, mats.glowCyan, 0.14, 0.14, 0.08, side * 0.78, 0.86, 0.46);
    }
    box('lintel', mats.hull, 2.15, 0.24, 0.8, 0, 1.12, 0);
    box('lintelband', mats.brass, 2.2, 0.07, 0.86, 0, 0.98, 0);
    box('recess', mats.shaft, 1.05, 0.9, 0.1, 0, 0.5, -0.3);
    box('sill', mats.dark, 1.3, 0.09, 0.55, 0, 0.045, 0.18);
    sectorLandmarkTickRow(root, 'ri_bay_ticks', mats.glowAmber, r, -0.95, 0.95, 0.42, 1.12, 9, 0.12);
  } else if (stem === 'baffle_wall') {
    // Slatted blast baffle: angled louvres between brass posts, feet dug in.
    for (const side of [-1, 1]) {
      box(`post_${side}`, mats.brass, 0.12, 1.0, 0.16, side * 0.98, 0.5, 0);
      box(`foot_${side}`, mats.dark, 0.34, 0.1, 0.6, side * 0.98, 0.05, 0.05);
    }
    box('topbar', mats.hull, 2.1, 0.1, 0.14, 0, 1.02, 0);
    for (let i = 0; i < 4; i += 1) {
      const slat = box(`slat_${i}`, i % 2 ? mats.worn : mats.hull, 1.78, 0.2, 0.06, 0, 0.22 + i * 0.22, 0);
      slat.rotation.x = 0.62;
    }
    box('chevronslab', mats.brass, 0.5, 0.3, 0.05, 0, 0.86, 0.1);
    sectorLandmarkTickRow(root, 'ri_baffle_ticks', mats.glowAmber, r, -0.9, 0.9, 0.12, 1.12, 8, 0.12);
  } else if (stem === 'cut_face') {
    // Terraced stepped face: strata bands read as cut layers, survey pins lit.
    for (let i = 0; i < 4; i += 1) {
      box(`terrace_${i}`, i % 2 ? mats.rock : mats.rockDark, 2.2 - i * 0.18, 0.26, 0.5, 0, 0.13 + i * 0.27, -0.28 + i * 0.14);
      box(`strata_${i}`, mats.worn, 2.24 - i * 0.18, 0.07, 0.54, 0, 0.28 + i * 0.27, -0.28 + i * 0.14);
    }
    for (const side of [-1, 1]) box(`pin_${side}`, mats.glowCyan, 0.09, 0.09, 0.09, side * 1.02, 0.62, 0.3);
    box('surveypost', mats.brass, 0.08, 1.15, 0.08, 1.2, 0.57, 0.1);
    box('surveylamp', mats.glowAmber, 0.13, 0.13, 0.13, 1.2, 1.18, 0.1);
    sectorLandmarkTickRow(root, 'ri_cut_ticks', mats.glowAmber, r, -1.0, 1.0, 0.2, 1.22, 9, 0.12);
  } else if (stem === 'rail_run') {
    // Ore rails: twin bright rails on dark sleepers, ore lumps between, stops.
    for (const side of [-1, 1]) {
      box(`rail_${side}`, mats.worn, 2.5, 0.07, 0.09, 0, 0.14, side * 0.22);
      box(`railbed_${side}`, mats.dark, 2.5, 0.05, 0.16, 0, 0.07, side * 0.22);
    }
    for (let i = 0; i < 9; i += 1) {
      box(`sleeper_${i}`, mats.rockDark, 0.14, 0.05, 0.72, -1.1 + i * 0.275, 0.03, 0);
    }
    for (let i = 0; i < 5; i += 1) {
      box(`ore_${i}`, mats.rock, 0.16, 0.12, 0.16, -0.8 + i * 0.4, 0.1, i % 2 ? 0.08 : -0.08, i * 0.4);
    }
    for (const end of [-1, 1]) box(`stop_${end}`, mats.brass, 0.12, 0.3, 0.6, end * 1.3, 0.15, 0);
    sectorLandmarkTickRow(root, 'ri_rail_ticks', mats.glowCyan, r, -1.15, 1.15, 0.36, 0.2, 9, 0.12);
  } else if (stem === 'lamp_row') {
    // A lamp gantry strung over the cut: posts, beam, five hanging lamps.
    for (const side of [-1, 1]) {
      box(`post_${side}`, mats.dark, 0.11, 1.05, 0.11, side * 1.05, 0.52, 0);
      box(`foot_${side}`, mats.hull, 0.3, 0.09, 0.3, side * 1.05, 0.045, 0);
      box(`collar_${side}`, mats.brass, 0.16, 0.08, 0.16, side * 1.05, 0.92, 0);
    }
    box('beam', mats.hull, 2.35, 0.12, 0.12, 0, 1.06, 0);
    for (let i = 0; i < 5; i += 1) {
      const x = -0.84 + i * 0.42;
      add(`drop_${i}`, cylinder(0.025, 0.025, 0.16, 6), mats.dark, x, 0.95, 0);
      box(`head_${i}`, mats.brass, 0.17, 0.11, 0.17, x, 0.84, 0);
      box(`bulb_${i}`, mats.glowAmber, 0.13, 0.06, 0.13, x, 0.76, 0);
    }
    sectorLandmarkTickRow(root, 'ri_lamp_ticks', mats.glowCyan, r, -1.05, 1.05, 0.08, 1.16, 8, 0.12);
  } else if (stem === 'scaffold_deck') {
    // Two-deck scaffold with braces and a short stair: the working platform.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      box(`leg_${sx}_${sz}`, mats.dark, 0.09, 1.05, 0.09, sx * 0.8, 0.52, sz * 0.3);
    }
    for (const y of [0.5, 0.98]) {
      box(`deck_${y}`, mats.worn, 1.85, 0.07, 0.78, 0, y, 0);
      for (const sz of [-1, 1]) box(`deckrail_${sz}_${y}`, mats.brass, 1.85, 0.05, 0.05, 0, y + 0.16, sz * 0.36);
    }
    for (const sx of [-1, 1]) {
      const brace = box(`brace_${sx}`, mats.brass, 1.15, 0.06, 0.05, sx * 0.4, 0.5, 0.32);
      brace.rotation.z = sx * 0.9;
    }
    for (let i = 0; i < 4; i += 1) {
      box(`step_${i}`, mats.hull, 0.34, 0.05, 0.4, -1.05 + i * 0.08, 0.16 + i * 0.24, 0.1);
    }
    const block = add('block', cylinder(0.09, 0.09, 0.12, 10), mats.brass, 0.55, 0.82, 0.1);
    block.rotation.x = Math.PI / 2;
    sectorLandmarkTickRow(root, 'ri_scaf_ticks', mats.glowAmber, r, -0.85, 0.85, 0.42, 1.06, 7, 0.12);
  } else if (stem === 'crusher_bay') {
    // Jaw crusher housed in a bay: hopper on top, dark mouth, gear wheel front.
    box('housing', mats.hull, 1.5, 0.95, 0.9, 0, 0.48, -0.1);
    box('mouth', mats.shaft, 0.85, 0.55, 0.08, 0, 0.42, 0.37);
    for (const side of [-1, 1]) {
      const jaw = box(`jaw_${side}`, mats.worn, 0.16, 0.6, 0.08, side * 0.42, 0.44, 0.42);
      jaw.rotation.z = side * -0.22;
      box(`cheek_${side}`, mats.rockDark, 0.2, 1.0, 0.95, side * 0.85, 0.5, -0.1);
    }
    const hopper = add('hopper', cylinder(0.42, 0.2, 0.4, 12), mats.worn, 0, 1.14, -0.1);
    const wheel = add('gear', sectorLandmarkGeo('ri_crush_gear', () => new THREE.TorusGeometry(0.3, 0.07, 8, 20)), mats.brass, 0.62, 0.78, 0.38);
    box('gearhub', mats.dark, 0.12, 0.12, 0.12, 0.62, 0.78, 0.4);
    box('feedbed', mats.dark, 1.1, 0.09, 0.6, 0, 0.045, 0.35);
    sectorLandmarkTickRow(root, 'ri_crush_ticks', mats.glowAmber, r, -0.7, 0.7, 0.42, 0.12, 7, 0.12);
  } else if (stem === 'shaft_collar') {
    // Ring collar bolted over a dark shaft mouth, tick lamps around the ring.
    const ring = add('ring', sectorLandmarkGeo('ri_shaft_ring', () => new THREE.TorusGeometry(0.78, 0.15, 10, 28)), mats.brass, 0, 0.1, 0);
    ring.rotation.x = Math.PI / 2;
    const mouth = add('mouth', cylinder(0.8, 0.8, 0.08, 24), mats.shaft, 0, 0.05, 0);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      box(`tick_${i}`, i % 2 ? mats.glowAmber : mats.glowCyan, 0.18, 0.08, 0.18, Math.cos(a) * 0.78, 0.24, Math.sin(a) * 0.78, -a);
      box(`anchor_${i}`, mats.dark, 0.16, 0.12, 0.16, Math.cos(a + 0.39) * 1.02, 0.06, Math.sin(a + 0.39) * 1.02, -a);
    }
  } else if (stem === 'conduit_run') {
    // Pipe bundle on posts: three runs with junction boxes and a valve wheel.
    for (let i = -1; i <= 1; i += 1) {
      box(`post_${i}`, mats.dark, 0.1, 0.55, 0.1, i * 1.0, 0.27, 0);
      box(`foot_${i}`, mats.hull, 0.28, 0.08, 0.28, i * 1.0, 0.04, 0);
    }
    const runs = [[0.52, mats.worn], [0.68, mats.hull], [0.84, mats.brass]];
    runs.forEach(([y, mat], i) => {
      const pipe = add(`pipe_${i}`, cylinder(0.07, 0.07, 2.6, 10), mat, 0, y, (i - 1) * 0.16);
      pipe.rotation.z = Math.PI / 2;
    });
    for (const x of [-0.55, 0.55]) box(`jbox_${x}`, mats.dark, 0.24, 0.34, 0.3, x, 0.68, 0);
    const valve = add('valve', sectorLandmarkGeo('ri_cond_valve', () => new THREE.TorusGeometry(0.16, 0.035, 8, 16)), mats.glowCyan, 0.55, 0.86, 0.2);
    sectorLandmarkTickRow(root, 'ri_cond_ticks', mats.glowCyan, r, -1.15, 1.15, 0.2, 0.95, 9, 0.12);
  } else if (stem === 'support_rib') {
    // Shoring rib arch: banded legs and a segmented arc holding the cut open.
    for (const side of [-1, 1]) {
      box(`leg_${side}`, mats.dark, 0.22, 1.0, 0.5, side * 0.95, 0.5, 0);
      box(`legband_${side}`, mats.brass, 0.28, 0.12, 0.56, side * 0.95, 0.3, 0);
      box(`foot_${side}`, mats.rockDark, 0.45, 0.1, 0.7, side * 0.95, 0.05, 0);
    }
    const arc = [[-0.62, 1.06, 0.5], [-0.3, 1.22, 0.22], [0, 1.28, 0], [0.3, 1.22, -0.22], [0.62, 1.06, -0.5]];
    arc.forEach(([x, y, rz], i) => {
      const seg = box(`arc_${i}`, i === 2 ? mats.brass : mats.hull, 0.42, 0.16, 0.5, x, y, 0);
      seg.rotation.z = rz;
    });
    box('kingpost', mats.brass, 0.14, 0.3, 0.14, 0, 1.05, 0);
    sectorLandmarkTickRow(root, 'ri_rib_ticks', mats.glowAmber, r, -0.7, 0.7, 0.28, 1.38, 6, 0.12);
  } else {
    box('panel', mats.rockDark, 1.6, 0.8, 0.4, 0, 0.4, 0);
    sectorLandmarkTickRow(root, 'ri_panel_ticks', mats.glowAmber, r, -0.7, 0.7, 0.22, 0.86, 6, 0.12);
  }
  finishRockInterior(root, stem, size, mats);
  return root;
}

// ── Nest bay baffle (fh2-u-nest-baffle) ─────────────────────────────────────
// One continuous heavy removable baffle: a solid-centred slab with a bolted
// perimeter frame, grab lugs at the corners, weld ribs across the face and
// amber/cyan gear-tick lit edges (neon clockwork, never steam). Built in unit
// fractions of the door body's radius (12 WU): the slab spine spans ~2.8x
// radius wide so it reads at play zoom on the carrier flank, and its census
// skin (skin:place_nest_baffle) is the matching solid collider: one 32.4 x 12
// WU slab footprint in plan. The corner grab lugs and the lit tick strips are
// dressing outside that solid. Procedural-only like the habitation/rock-interior
// kits; no GLB ever resolves for it.
function buildNestBaffleProp(placeId, radius) {
  const mats = getHabitationMaterials();
  const r = Math.max(6, Number(radius) || 12);
  const root = new THREE.Group();
  root.name = 'SF_NestBaffle';
  root.userData.placeId = placeId;
  root.userData.colliderId = NEST_BAFFLE_COLLIDER_ID;
  const { box, add } = placeParts(root, 'nb_', r);

  // Solid centre slab and its thinner worn face plate: visibly closed, no hole.
  box('slab', mats.hull, 2.8, 0.34, 1.05, 0, 0.17, 0);
  box('face', mats.worn, 2.45, 0.12, 0.78, 0, 0.4, 0);
  // Bolted perimeter frame: two long rails and two end cheeks in brass-banded dark plate.
  for (const side of [-1, 1]) {
    box(`rail_${side}`, mats.dark, 2.95, 0.2, 0.14, 0, 0.3, side * 0.56);
    box(`railband_${side}`, mats.brass, 2.95, 0.07, 0.17, 0, 0.43, side * 0.56);
    box(`cheek_${side}`, mats.dark, 0.16, 0.3, 1.2, side * 1.45, 0.22, 0);
  }
  // Weld ribs across the face (Reach salvage repairs): three heavy cross bars.
  for (const x of [-0.85, 0, 0.85]) {
    box(`rib_${x}`, mats.brass, 0.18, 0.14, 0.95, x, 0.5, 0);
  }
  // Centre hub and ring: the grab/load point a tether latch reads.
  const hub = add('hub', cylinder(0.34, 0.4, 0.22, 16), mats.dark, 0, 0.52, 0);
  const ring = add('ring', sectorLandmarkGeo('nb_ring', () => new THREE.TorusGeometry(0.3, 0.07, 8, 20)), mats.brass, 0, 0.66, 0);
  ring.rotation.x = Math.PI / 2;
  box('hubcap', mats.glowCyan, 0.2, 0.1, 0.2, 0, 0.72, 0);
  // Grab lugs at the four corners: protruding clevis blocks with brass collars.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(`lug_${sx}_${sz}`, mats.dark, 0.34, 0.26, 0.3, sx * 1.52, 0.2, sz * 0.5);
    box(`lugcollar_${sx}_${sz}`, mats.brass, 0.38, 0.08, 0.34, sx * 1.52, 0.36, sz * 0.5);
    box(`bolt_${sx}_${sz}`, mats.glowAmber, 0.12, 0.12, 0.12, sx * 1.52, 0.44, sz * 0.5);
  }
  // Lit gear-tick edges: amber along the carrier-facing long edge, cyan along
  // the outer edge, so the seated baffle reads from play zoom on both flanks.
  // The amber edge is the pull affordance: a slow, cheap pulse on a private
  // material clone (one per baffle root) until the player first latches it.
  // Shared landmark mats are never mutated, and the update allocates nothing.
  const amberEdge = mats.glowAmber.clone();
  const amberBase = Math.max(1.6, Number(amberEdge.emissiveIntensity) || 2.2);
  const PULSE_RATE = 0.42;
  sectorLandmarkTickRow(root, 'nb_ticks_amber', amberEdge, r, -1.3, 1.3, -0.56, 0.52, 9, 0.16);
  sectorLandmarkTickRow(root, 'nb_ticks_cyan', mats.glowCyan, r, -1.3, 1.3, 0.56, 0.52, 9, 0.16);
  root.userData.updateAuthoredMotion = (live, now, a11y) => {
    const latched = live && live.data
      && (live.data.latchedBy === 'player' || live.data.torn === true || live.data.nestDetached === true);
    if (latched || (a11y && (a11y.reducedFlash === true || a11y.reducedMotion === true))) {
      amberEdge.emissiveIntensity = amberBase;
      return;
    }
    const wave = 0.5 + 0.5 * Math.sin((Number(now) || 0) * Math.PI * 2 * PULSE_RATE);
    amberEdge.emissiveIntensity = amberBase * (0.62 + 0.38 * wave);
  };
  root.userData.nestBafflePulse = { material: amberEdge, base: amberBase, rate: PULSE_RATE };
  return root;
}

export function buildFallbackPlaceProp(entity, placeFile = '') {
  const data = entity?.data || {};
  const radius = data.scale ? data.scale * 10 : entity?.radius;
  const placeId = data.placeId || String(placeFile || '').replace(/^places\//, '').replace(/\.glb$/, '');
  const group = new THREE.Group();
  group.name = `SF_PlaceFallback_${placeId}`;
  group.userData.kind = 'place';
  group.userData.placeId = placeId;
  group.userData.renderContract = {
    assetBoundary: 'GLTFKit v1 â€” authored world-place prop fallback',
    gracefulFallback: true,
  };
  if (placeId.startsWith('alien_growth_')) {
    const growth = buildAlienGrowthProp(placeId, radius);
    // Adjacent roots grow at different angles from the same slip. Keep
    // hand-placed deck seams (no entity id) in their authored orientation.
    if (entity?.id != null) {
      const seed = hash32('growth', entity.id, placeId);
      growth.rotation.y = (seed & 255) * Math.PI / 128;
      growth.scale.y = .7 + .3 * ((seed >>> 8) & 255) / 255;
    }
    group.add(growth);
  }
  // Verge-Layer machine layer (doc 07): `machine_<prop>` placeIds resolve to pale-metal
  // machine geometry â€” procedurally distinct from the organic kit on purpose.
  if (placeId.startsWith('machine_')) {
    group.add(buildMachineProp(placeId, radius));
  }
  // fh2-u-sector-landmarks: the four assigned wreck POIs draw their own procedural
  // landmark body instead of the shared dead hulk (entity placeId/collider unchanged).
  const sectorLandmark = resolveSectorWreckLandmark(entity);
  if (sectorLandmark) {
    group.add(buildSectorWreckLandmarkProp(
      sectorLandmark,
      radius || sectorLandmark.radius,
    ));
    group.userData.sectorLandmark = sectorLandmark.shape;
  }
  let part;
  if (placeId.startsWith('place_hab_')) {
    part = buildHabitationPartProp(placeId, radius || 10);
    group.userData.habitationKit = placeId;
  } else if (placeId.startsWith('place_rockint_')) {
    part = buildRockInteriorPartProp(placeId, radius || 48);
    group.userData.rockInteriorKit = placeId;
  } else if (placeId === NEST_BAFFLE_PLACE_ID) {
    part = buildNestBaffleProp(placeId, radius || 12);
    group.userData.nestBaffle = placeId;
    // The renderer drives the top-level prop root; the baffle's own amber-edge
    // pulse lives on the inner part so it keeps one private material clone.
    if (typeof part.userData.updateAuthoredMotion === 'function') {
      group.userData.updateAuthoredMotion = (live, now, a11y, state) =>
        part.userData.updateAuthoredMotion(live, now, a11y, state);
    }
  }
  if (part) {
    group.add(part);
    group.userData.colliderId = part.userData.colliderId;
  }
  return group;
}
