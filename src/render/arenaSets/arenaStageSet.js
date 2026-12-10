// Lit 3D arena stages for the eight non-Foundry Swarm arenas. The Foundry has its own authored
// set (foundrySet.js — untouched here). Each stage is a full-room industrial or organic deck at
// y = -62 below the flight plane: zero collisions, zero sim writes, zero runtime THREE.PointLight
// mutations (all practical local light pools ride Nocturne's pre-allocated GPU point-light slots),
// and zero rings. Static deck bays and girders are instanced; authored Blender LOD1 place GLBs are
// merged per material; movers advance in frame(dt) with zero per-frame allocation, translate cleanly
// through the renderer's floating-origin membrane, honor motionReduce/flashReduce, and dispose cleanly.
import * as THREE from 'three';
import {
  applyDeckShadowFilter,
  buildInstancedBlocks,
  freezeStaticMatrix,
  loadArenaAuthoredProps,
  loadSharedDeckTexture,
  neutralDeckTexture,
  releaseArenaPropResidency,
  settleStandardMaterial,
  sharedDeckPlateGeometry,
  sharedHexPlateGeometry,
  sharedSimpleBoxGeometry,
  sharedUnitCylinderGeometry,
} from './stageDeckUtils.js';
import { createLagrangeSet, createLagrangePrecompileNodes } from './lagrangeSet.js';
import { createCryoSet, createCryoPrecompileNodes } from './cryoSet.js';
import { createSpaceArenaPrecompileGroup } from './spaceArenaKit.js';
import { SWARM_RULESET } from '../../data/swarmMode.js';
import { disposeSubtree } from '../disposeSubtree.js';
import { markWideReceiver } from '../opaqueStateSort.js';

export const ARENA_STAGE_DECK_Y = -62;

// Palettes are hex triples: [deck, trim, accent-emissive]. Architecture notes ride each row so
// the eight rooms never read as recolors of one another.
export const ARENA_STAGE_SPECS = Object.freeze({
  ceres_belt: Object.freeze({
    label: 'Ceres Mining Belt',
    deck: 0x4a3a28, trim: 0x2e2418, accent: 0xffb347,
    grout: 0x1c150f,
    architecture: 'octagonal ochre-iron quarry deck, recessed ore-haulage trenches with moving hopper sleds, radial ore-barge docking ribs, pivoting quarry floodlight stanchions, drill platforms and breaker heads',
  }),
  tethys_hub: Object.freeze({
    label: 'Tethys Exchange',
    deck: 0x1e3a3c, trim: 0x6b5a2e, accent: 0x59d8e8,
    grout: 0x0f1c20,
    architecture: 'teal-and-brass orbital trade concourse, cross-axial customs transit canals with illuminated chevron lanes, painted brass bay aprons, overhead cargo gantries, sweeping searchlight booms, freight pods and customs pylons',
  }),
  lagrange_crucible: Object.freeze({
    label: 'Lagrange Rift',
    deck: 0x232a3a, trim: 0x1a2030, accent: 0x59d8e8,
    grout: 0x0d121d,
    architecture: 'slate-cobalt gravity-calibration drydock split by a deep saddle abyss trench, heavy transverse calibration ribs, twin magnetic guide rails, opposed counterweight calibrator arms, sensor masts and radiator banks',
  }),
  cinder_sluice: Object.freeze({
    label: 'Cinder Sluice',
    deck: 0x33241e, trim: 0x1e1410, accent: 0xff6a2a,
    grout: 0x160d09,
    architecture: 'scorched basalt-iron smelter floor bisected by a recessed molten-slag sluice trough under heavy cross-grate ribs, drifting ember slag bars, angled cast-iron heat-baffle blast walls, refinery tanks and slag haulers',
  }),
  cryo_drift: Object.freeze({
    label: 'Cryo Graveyard',
    deck: 0x2a3844, trim: 0x4a3a28, accent: 0x9adfff,
    grout: 0x141b24,
    architecture: 'split four-quadrant thermal deck — two frost-slate coolant quadrants and two amber-iron heat-exchanger quadrants — around an octagonal insulated hub with bladed floor cooling impellers and corner condenser towers',
  }),
  storm_lattice: Object.freeze({
    label: 'Storm Lattice',
    deck: 0x1c2030, trim: 0x12162a, accent: 0x9a6cff,
    grout: 0x0c0f1b,
    architecture: 'dark gunmetal induction substation floor inlaid with a recessed violet-cyan high-voltage busbar trench grid under heavy insulator grates, corner step-up transformer stacks with reciprocating collector vanes, relay towers',
  }),
  asteroid_mill: Object.freeze({
    label: 'Asteroid Mill',
    deck: 0x2e2a26, trim: 0x1a1814, accent: 0xffb347,
    grout: 0x151310,
    architecture: 'heavy iron-basalt ore-crushing mill floor opened into a sunken crusher pit exposing twin counter-turning spoked toothed crusher gears under safety cross-girders, hazard curbing, ore feed conveyors and breaker heads',
  }),
  the_hive: Object.freeze({
    label: 'The Hive',
    deck: 0x2a3020, trim: 0x1a2012, accent: 0x6cff9a,
    grout: 0x0f150c,
    architecture: 'hexagonal dark-chitin caldera floor fractured over recessed brood-green bioluminescent fissures, articulated outer chitin rib buttresses, clustered breathing spore-vent craters, half-swallowed derelict girders and cavern cliffs',
  }),
});

export const STAGE_ARENA_IDS = Object.freeze(Object.keys(ARENA_STAGE_SPECS));
const STAGE_ID_SET = new Set(STAGE_ARENA_IDS);

/**
 * True only when a non-Foundry stage arena is genuinely entered: the explicit swarm arena event,
 * or a sector entry while a survival run is active. The Foundry is never a stage arena.
 */
export function isArenaStageEntry(event, arenaId, runKind = null) {
  if (!STAGE_ID_SET.has(arenaId)) return false;
  return event === 'swarm:arenaEntered' || (event === 'sector:enter' && runKind === 'survival');
}

export function arenaStageRunForEntry(event, arenaId, run) {
  // world.enterSector emits the arena-only entry only for an authoritative Swarm run.
  return event === 'swarm:arenaEntered' && arenaId ? { arenaId, ruleset: SWARM_RULESET } : run;
}

const BAY = 84;
const DECK_HALF_SPAN = 595;
const TWO_PI = Math.PI * 2;

// Deterministic hash for subtle per-bay weathered tone & quarter-turn variation (zero Math.random).
function bayHash(r, c, salt = 0) {
  return Math.abs(((r + 17) * 37 + (c + 19) * 53 + (r * c) * 11 + salt * 7) | 0);
}

function makeFloorMaterial(cheapMat, own) {
  const mat = cheapMat
    ? new THREE.MeshLambertMaterial({ color: 0xffffff, map: neutralDeckTexture() })
    : new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x262628, shininess: 20, map: neutralDeckTexture() });
  applyDeckShadowFilter(mat);
  // Deck plates are a wide receiver: the opaque sort draws them after the hulls and props that
  // cover them (see markWideReceiver in opaqueStateSort.js).
  return markWideReceiver(own(mat));
}

function makeGroutMaterial(hex, own) {
  const mat = new THREE.MeshLambertMaterial({ color: hex });
  applyDeckShadowFilter(mat);
  return markWideReceiver(own(mat));
}

function makeSteelMaterial(cheapMat, own) {
  const mat = cheapMat
    ? new THREE.MeshLambertMaterial({ color: 0xffffff })
    : settleStandardMaterial(new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.72, metalness: 0.34,
    }));
  return own(mat);
}

function makeSolidMetalMaterial(hex, own, opts = {}) {
  return own(settleStandardMaterial(new THREE.MeshStandardMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.58,
    metalness: opts.metalness ?? 0.45,
  })));
}

function makeEmissiveAccentMaterial(baseHex, emissiveHex, intensity, own, opts = {}) {
  return own(settleStandardMaterial(new THREE.MeshStandardMaterial({
    color: baseHex,
    emissive: emissiveHex,
    emissiveIntensity: intensity,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.25,
  })));
}

function makeHdrCoreMaterial(hex, scalar, own) {
  return own(new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex).multiplyScalar(scalar),
  }));
}

/**
 * Tiny retained warmup group covering every material + instancing + shadow variant created by
 * `createArenaStageSet` so arena entry behind or after the loading veil incurs zero live links.
 */
export function createArenaStagePrecompileGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_ArenaStage_KeepAlive';
  const box = sharedSimpleBoxGeometry();
  const plate = sharedDeckPlateGeometry();
  const plane = new THREE.PlaneGeometry(1, 1);
  const identity = new THREE.Matrix4();
  const white = new THREE.Color(0xffffff);
  const noopOwn = (r) => r;

  const addSpec = (name, geo, mat, { instanced = false, instanceColor = false, receiveShadow = false } = {}) => {
    const obj = instanced ? new THREE.InstancedMesh(geo, mat, 1) : new THREE.Mesh(geo, mat);
    obj.name = name;
    obj.frustumCulled = false;
    obj.castShadow = false;
    obj.receiveShadow = receiveShadow;
    if (instanced) {
      obj.count = 1;
      obj.setMatrixAt(0, identity);
      if (instanceColor) obj.setColorAt(0, white);
    }
    group.add(obj);
  };

  // 1. Desktop & integrated textured deck plating (single-tap deck shadow filter + instanceColor).
  addSpec('SF_Precompile_StageDeckPhong', plate, makeFloorMaterial(false, noopOwn),
    { instanced: true, instanceColor: true, receiveShadow: true });
  addSpec('SF_Precompile_StageDeckLambert', plate, makeFloorMaterial(true, noopOwn),
    { instanced: true, instanceColor: true, receiveShadow: true });
  // Zero-g space kit: planet/limb shaders, shard instancing, plume, gate/buoy HDR pips.
  group.add(createSpaceArenaPrecompileGroup());
  for (const node of [createLagrangePrecompileNodes(), createCryoPrecompileNodes()]) {
    if (node) group.add(node);
  }
  // 2. Sub-deck foundation grout plane (single-tap deck shadow filter).
  addSpec('SF_Precompile_StageGrout', plane, makeGroutMaterial(0x161920, noopOwn),
    { instanced: false, receiveShadow: true });
  // 3. Instanced structural steel (desktop Standard & integrated Lambert).
  addSpec('SF_Precompile_StageSteelStd', box, makeSteelMaterial(false, noopOwn),
    { instanced: true, instanceColor: true, receiveShadow: true });
  addSpec('SF_Precompile_StageSteelLamb', box, makeSteelMaterial(true, noopOwn),
    { instanced: true, instanceColor: true, receiveShadow: true });
  // 4. Animated direct solid metal & pulsing emissive accent (unpatched canonical Standard).
  addSpec('SF_Precompile_StageMoverMetal', box, makeSolidMetalMaterial(0x2a2f36, noopOwn),
    { instanced: false, receiveShadow: true });
  addSpec('SF_Precompile_StageMoverMetalInst', box, makeSolidMetalMaterial(0x2a2f36, noopOwn),
    { instanced: true, receiveShadow: true });
  addSpec('SF_Precompile_StageAccentDirect', box, makeEmissiveAccentMaterial(0x1a1e24, 0xffb347, 1.0, noopOwn),
    { instanced: false, receiveShadow: false });
  addSpec('SF_Precompile_StageAccentInst', box, makeEmissiveAccentMaterial(0x1a1e24, 0xffb347, 1.0, noopOwn),
    { instanced: true, instanceColor: false, receiveShadow: false });
  // 5. Tight HDR emissive lamp/furnace/sluice cores (instanced & direct MeshBasicMaterial).
  addSpec('SF_Precompile_StageHdrCoreInst', box, makeHdrCoreMaterial(0xffb347, 2.2, noopOwn),
    { instanced: true, instanceColor: false, receiveShadow: false });
  addSpec('SF_Precompile_StageHdrCoreDirect', box, makeHdrCoreMaterial(0xffb347, 2.2, noopOwn),
    { instanced: false, receiveShadow: false });

  return group;
}

// ---------------------------------------------------------------------------
// Per-arena architecture builders. Each fills:
//   plateRows  -> chamfered square (or hex) deck plates (textured + receiveShadow)
//   steelRows  -> machined industrial girders, bulkheads, baffles, grates, safety markings
//   hdrHotRows -> primary HDR emissive cores (furnaces, beacons, slag, spores)
//   hdrAuxRows -> secondary HDR emissive cores (work lamps, lane ticks, cold/hot split cores)
//   lightDefs  -> 2-3 Nocturne practical light pools (never raw THREE.PointLights!)
//   propJobs   -> curated authored Blender LOD1 place GLBs mounted flush on deck
//   movers / sliders / pulsers -> zero-allocation mechanical animation hooks
// ---------------------------------------------------------------------------

function addFloorGrate(steelRows, x, z, w, d, slotCount, frameHex, barHex) {
  steelRows.push([x, 0.14, z, w, 0.28, d, frameHex]);
  const step = d / (slotCount + 1);
  for (let s = 1; s <= slotCount; s++) {
    steelRows.push([x, 0.45, z - d / 2 + s * step, w - 2.2, 0.46, 1.3, barHex]);
  }
}

function addHazardDashes(steelRows, x0, z0, x1, z1, count, w, d, hex) {
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    steelRows.push([x0 + (x1 - x0) * t, 0.14, z0 + (z1 - z0) * t, w, 0.24, d, hex]);
  }
}

function addWorkLampPost(steelRows, hdrRows, x, z, yaw, postHex, headHex, height = 28) {
  steelRows.push([x, 1.2, z, 9, 2.4, 9, postHex, yaw]);
  steelRows.push([x, height * 0.5, z, 2.6, height, 2.6, postHex, yaw]);
  steelRows.push([x, height + 1.4, z, 13, 3.6, 6, headHex, yaw]);
  hdrRows.push([x, height + 3.4, z, 8.5, 0.7, 2.2, null, yaw]);
}

function buildCeresBelt(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, unitCyl, accentMat, trimMetalMat, spin, slide, pulse } = ctx;
  const finishes = [0x463626, 0x3f3123, 0x4c3b2a, 0x423325, 0x3b2d20];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    const stagger = r % 2 === 0 ? 0 : BAY * 0.5;
    for (let c = -half; c <= half; c++) {
      const x = c * BAY + stagger;
      const z = r * BAY;
      // Octagonal quarry silhouette: clip outer diamond corners cleanly.
      if (Math.abs(x) + Math.abs(z) > 860 || Math.abs(x) > 590 || Math.abs(z) > 590) continue;
      // Twin recessed ore-haulage trenches along x = ±156.
      if (Math.abs(Math.abs(x) - 156) < 28 && Math.abs(z) < 480) continue;
      const h = bayHash(r, c, 1);
      plateRows.push([x, -0.6, z, BAY - 1.4, 1.2, BAY - 1.4, finishes[h % finishes.length], (h % 4) * Math.PI / 2]);
      if ((c - r * 2) % 6 === 0 && Math.abs(x) < 420 && Math.abs(z) < 420) {
        addFloorGrate(steelRows, x - 18, z + 14, 15, 24, 5, 0x241d17, 0x5b4a3a);
      }
    }
  }
  // Recessed ore-haulage trenches: steel rails, sleepers, hazard stripes, and animated ore hopper sleds.
  for (const side of [-1, 1]) {
    const tx = side * 156;
    steelRows.push([tx, -1.8, 0, 56, 1.6, 940, 0x1a1410]);
    for (const railOff of [-15, 15]) {
      steelRows.push([tx + railOff, 0.3, 0, 2.4, 2.2, 920, 0x625344]);
    }
    for (const curbOff of [-29, 29]) {
      steelRows.push([tx + curbOff, 1.4, 0, 4.5, 3.2, 940, 0x3b2f24]);
    }
    for (let z = -440; z <= 440; z += 36) {
      steelRows.push([tx, -0.5, z, 44, 1.2, 5, 0x2d241c]);
      steelRows.push([tx - side * 34, 0.16, z, 3.4, 0.28, 16, 0xa87632]);
    }
    // End-of-line ore tipper gantry portals cleanly framing the N/S ends of the haulage rails.
    for (const ez of [-465, 465]) {
      steelRows.push([tx, 10, ez, 66, 20, 18, 0x2a2018]);
      steelRows.push([tx, 21, ez, 54, 3, 14, 0x5c4a38]);
      hdrHotRows.push([tx, 23, ez, 24, 1.4, 2.6]);
    }
    // Animated ore-hopper sleds sliding smoothly down the haulage rails.
    for (let k = 0; k < 3; k++) {
      const sled = new THREE.Group();
      sled.name = 'ceres-ore-sled';
      const chassis = new THREE.Mesh(simpleBox, trimMetalMat);
      chassis.scale.set(28, 6, 38);
      chassis.position.y = 4.5;
      chassis.receiveShadow = true;
      sled.add(chassis);
      const hopper = new THREE.Mesh(simpleBox, trimMetalMat);
      hopper.scale.set(22, 5, 28);
      hopper.position.y = 9.2;
      hopper.receiveShadow = true;
      sled.add(hopper);
      const lamp = new THREE.Mesh(simpleBox, accentMat);
      lamp.scale.set(16, 1.6, 2.2);
      lamp.position.set(0, 7, side > 0 ? 19.4 : -19.4);
      sled.add(lamp);
      sled.position.set(tx, 0, 0);
      deck.add(sled);
      slide(sled, 'z', -410, 410, side * 15, (k / 3));
    }
  }
  // Six heavy radial ore-barge docking ribs flanking the E/W quarry walls (kept cleanly outside the N-S trenches).
  const ribAngles = [0, 0.56, -0.56, Math.PI, Math.PI + 0.56, Math.PI - 0.56];
  for (const a of ribAngles) {
    const dist = 395;
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist;
    const yaw = -a + Math.PI / 2;
    steelRows.push([cx, 3.2, cz, 16, 6.4, 108, 0x35291f, yaw]);
    steelRows.push([cx, 7.2, cz, 10, 2.6, 90, 0x5c4a38, yaw]);
    steelRows.push([Math.cos(a) * 458, 8, Math.sin(a) * 458, 28, 16, 18, 0x2b2119, yaw]);
    hdrHotRows.push([Math.cos(a) * 438, 9.6, Math.sin(a) * 438, 12, 1.6, 2.6, null, yaw]);
  }
  // Four diagonal quarry floodlight towers with slowly pivoting projector heads (no rings!).
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = sx * 265;
    const pz = sz * 265;
    steelRows.push([px, 2, pz, 22, 4, 22, 0x2a211a]);
    steelRows.push([px, 16, pz, 7, 28, 7, 0x3f3227]);
    const head = new THREE.Group();
    head.name = 'ceres-flood-projector';
    head.position.set(px, 31, pz);
    const housing = new THREE.Mesh(simpleBox, trimMetalMat);
    housing.scale.set(16, 5.5, 9);
    housing.receiveShadow = true;
    head.add(housing);
    const lens = new THREE.Mesh(simpleBox, accentMat);
    lens.scale.set(12, 2.6, 1.4);
    lens.position.set(0, -0.5, 4.8);
    head.add(lens);
    const mast = new THREE.Mesh(unitCyl, trimMetalMat);
    mast.scale.set(5, 4, 5);
    mast.position.y = -2.5;
    head.add(mast);
    deck.add(head);
    spin(head, 0.24 * sx * sz, 'y', 0.06 * sx * sz);
  }
  // Central quarry assay apron & amber work lamps.
  steelRows.push([0, 0.8, 0, 96, 1.6, 96, 0x34281e]);
  steelRows.push([0, 1.8, 0, 68, 1.2, 68, 0x4f3e2f]);
  addHazardDashes(steelRows, -44, -44, 44, -44, 5, 11, 2.8, 0xb88032);
  addHazardDashes(steelRows, -44, 44, 44, 44, 5, 11, 2.8, 0xb88032);
  addWorkLampPost(steelRows, hdrAuxRows, -96, -86, 0.4, 0x45382c, 0x5c4c3e, 26);
  addWorkLampPost(steelRows, hdrAuxRows, 96, 86, -2.7, 0x45382c, 0x5c4c3e, 26);
  pulse(accentMat, 1.15, 0.3, 1.3);

  lightDefs.push(
    { x: -156, y: ARENA_STAGE_DECK_Y + 32, z: -80, color: 0xffa83e, intensity: 3600, range: 155, priority: 3 },
    { x: 156, y: ARENA_STAGE_DECK_Y + 32, z: 80, color: 0xffa83e, intensity: 3600, range: 155, priority: 3 },
    { x: 0, y: ARENA_STAGE_DECK_Y + 36, z: 0, color: 0xffc67a, intensity: 2200, range: 135, priority: 2 },
  );

  propJobs.push(
    ['place_drill_platform', [
      { x: -290, z: -120, yaw: 0.4, fit: 92, maxHeight: 40 },
      { x: 290, z: 120, yaw: Math.PI + 0.4, fit: 92, maxHeight: 40 },
    ], 'Ceres drill platforms'],
    ['place_ceres_breaker_cutter_head', [
      { x: -270, z: 160, yaw: -0.6, fit: 74, maxHeight: 36 },
      { x: 270, z: -160, yaw: Math.PI - 0.6, fit: 74, maxHeight: 36 },
    ], 'Ceres breaker heads'],
    ['place_scrap_cage', [
      { x: -65, z: -260, yaw: 0, fit: 64, maxHeight: 32 },
      { x: 65, z: 260, yaw: Math.PI, fit: 64, maxHeight: 32 },
    ], 'Ceres ore cages'],
    ['place_worklight_tower', [
      { x: -220, z: -220, yaw: 0.8, fit: 54, maxHeight: 38 },
      { x: 220, z: 220, yaw: -2.3, fit: 54, maxHeight: 38 },
    ], 'Ceres quarry towers'],
  );
}

function buildTethysHub(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, accentMat, trimMetalMat, spin, pulse } = ctx;
  const finishes = [0x1e393d, 0x1b3337, 0x224044, 0x192e32, 0x244246];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    for (let c = -half; c <= half; c++) {
      const x = c * BAY;
      const z = r * BAY;
      if (Math.abs(x) > 590 || Math.abs(z) > 590) continue;
      // Cross-axial sunken customs transit canals along x=0 and z=0 (outside central interchange pad).
      const onCanal = (Math.abs(x) < 34 && Math.abs(z) > 74) || (Math.abs(z) < 34 && Math.abs(x) > 74);
      if (onCanal) continue;
      const h = bayHash(r, c, 2);
      plateRows.push([x, -0.6, z, BAY - 1.4, 1.2, BAY - 1.4, finishes[h % finishes.length], (h % 4) * Math.PI / 2]);
    }
  }
  // Sunken cross-axial customs transit canals with illuminated cyan lane chevron bars (no rings!).
  steelRows.push([0, -2.0, 0, 68, 1.6, 1140, 0x0e1c20]);
  steelRows.push([0, -2.0, 0, 1140, 1.6, 68, 0x0e1c20]);
  for (const side of [-1, 1]) {
    // Brass-trimmed canal curbs.
    steelRows.push([side * 36, 1.4, 320, 5, 3.2, 490, 0x6c592e]);
    steelRows.push([side * 36, 1.4, -320, 5, 3.2, 490, 0x6c592e]);
    steelRows.push([320, 1.4, side * 36, 490, 3.2, 5, 0x6c592e]);
    steelRows.push([-320, 1.4, side * 36, 490, 3.2, 5, 0x6c592e]);
    // Bold Freelancer-style painted brass docking bay aprons in the 4 quadrants.
    for (const sz of [-1, 1]) {
      const bx = side * 168;
      const bz = sz * 168;
      steelRows.push([bx, 0.35, bz, 128, 0.7, 128, 0x263f43]);
      steelRows.push([bx, 0.75, bz - sz * 58, 118, 0.4, 8, 0x8e7238]);
      steelRows.push([bx - side * 58, 0.75, bz, 8, 0.4, 118, 0x8e7238]);
      // Bay identification stripe bars (1, 2, 3, 4 stripes per quadrant!).
      const stripes = (side > 0 ? 1 : 0) + (sz > 0 ? 2 : 0) + 1;
      for (let k = 0; k < stripes; k++) {
        steelRows.push([bx - 22 + k * 14, 0.9, bz, 6, 0.45, 34, 0xb89648]);
      }
      // Corner brass stanchions with tight cyan customs beacons.
      steelRows.push([bx + side * 66, 9, bz + sz * 66, 12, 18, 12, 0x5c4d29]);
      hdrHotRows.push([bx + side * 66, 18.8, bz + sz * 66, 7, 1.4, 7]);
    }
  }
  // Directional lane guide bars down all 4 concourse arms.
  for (let d = 110; d <= 510; d += 52) {
    for (const s of [-1, 1]) {
      hdrHotRows.push([0, 0.2, s * d, 22, 0.7, 3.2]);
      hdrHotRows.push([s * d, 0.2, 0, 3.2, 0.7, 22]);
    }
  }
  // Central square customs interchange plinth with brass miter framing & recessed inspection grates.
  steelRows.push([0, 0.9, 0, 124, 1.8, 124, 0x22383c]);
  steelRows.push([0, 1.8, 0, 80, 0.8, 80, 0x192b2f]);
  addFloorGrate(steelRows, -24, 0, 18, 44, 6, 0x122124, 0x3b585e);
  addFloorGrate(steelRows, 24, 0, 18, 44, 6, 0x122124, 0x3b585e);
  steelRows.push([0, 2.2, 0, 20, 0.6, 20, 0x7c6430]);
  for (const s of [-1, 1]) {
    steelRows.push([0, 2.0, s * 58, 120, 1.4, 5, 0x876c34]);
    steelRows.push([s * 58, 2.0, 0, 5, 1.4, 120, 0x876c34]);
  }
  // Four overhead cargo-gantry truss bridges spanning the outer concourse arms.
  for (const s of [-1, 1]) {
    const dist = s * 290;
    for (const leg of [-54, 54]) {
      steelRows.push([leg, 16, dist, 8, 32, 10, 0x3b494d]);
      steelRows.push([dist, 16, leg, 10, 32, 8, 0x3b494d]);
    }
    steelRows.push([0, 31, dist, 122, 5, 10, 0x6f5c30]);
    steelRows.push([dist, 31, 0, 10, 5, 122, 0x6f5c30]);
    hdrAuxRows.push([0, 34, dist, 42, 1.0, 2.2]);
    hdrAuxRows.push([dist, 34, 0, 2.2, 1.0, 42]);
  }
  // Two opposed sweeping customs searchlight booms cantilevered from opposite gantry hubs.
  for (const [bx, bz, dir] of [[-168, -168, 1], [168, 168, -1]]) {
    const boom = new THREE.Group();
    boom.name = 'tethys-searchlight-boom';
    boom.position.set(bx, 30, bz);
    const hub = new THREE.Mesh(simpleBox, trimMetalMat);
    hub.scale.set(14, 8, 14);
    hub.receiveShadow = true;
    boom.add(hub);
    const arm = new THREE.Mesh(simpleBox, trimMetalMat);
    arm.scale.set(82, 3.2, 5.2);
    arm.position.set(41, 1.5, 0);
    arm.receiveShadow = true;
    boom.add(arm);
    const lamp = new THREE.Mesh(simpleBox, accentMat);
    lamp.scale.set(14, 2.2, 4.4);
    lamp.position.set(78, 1.2, 0);
    boom.add(lamp);
    deck.add(boom);
    spin(boom, 0.28 * dir, 'y', 0.07 * dir);
  }
  pulse(accentMat, 1.2, 0.22, 0.9);

  lightDefs.push(
    { x: -168, y: ARENA_STAGE_DECK_Y + 34, z: -168, color: 0x4cd8ea, intensity: 3400, range: 155, priority: 3 },
    { x: 168, y: ARENA_STAGE_DECK_Y + 34, z: 168, color: 0x4cd8ea, intensity: 3400, range: 155, priority: 3 },
    { x: 0, y: ARENA_STAGE_DECK_Y + 34, z: 0, color: 0xffc970, intensity: 2500, range: 140, priority: 2 },
  );

  propJobs.push(
    ['place_customs_pylon', [
      { x: -245, z: -76, yaw: 0, fit: 68, maxHeight: 40 },
      { x: 245, z: 76, yaw: Math.PI, fit: 68, maxHeight: 40 },
      { x: -76, z: 245, yaw: Math.PI / 2, fit: 68, maxHeight: 40 },
      { x: 76, z: -245, yaw: -Math.PI / 2, fit: 68, maxHeight: 40 },
    ], 'Tethys customs pylons'],
    ['place_freight_platform', [
      { x: -260, z: 220, yaw: 0, fit: 110, maxHeight: 36 },
      { x: 260, z: -220, yaw: Math.PI, fit: 110, maxHeight: 36 },
    ], 'Tethys freight aprons'],
    ['place_container_rack', [
      { x: -280, z: -240, yaw: Math.PI / 2, fit: 86, maxHeight: 36 },
      { x: 280, z: 240, yaw: Math.PI / 2, fit: 86, maxHeight: 36 },
    ], 'Tethys cargo racks'],
    ['place_cargo_pod_standard', [
      { x: -168, z: 220, yaw: 0, fit: 26, maxHeight: 22 },
      { x: -135, z: 220, yaw: 0, fit: 26, maxHeight: 22 },
      { x: 168, z: -220, yaw: Math.PI, fit: 26, maxHeight: 22 },
      { x: 135, z: -220, yaw: Math.PI, fit: 26, maxHeight: 22 },
    ], 'Tethys cargo pods'],
    ['place_transfer_arm', [
      { x: -200, z: 120, yaw: 0.5, fit: 64, maxHeight: 38 },
      { x: 200, z: -120, yaw: Math.PI + 0.5, fit: 64, maxHeight: 38 },
    ], 'Tethys transfer cranes'],
  );
}

function buildLagrangeCrucible(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, accentMat, trimMetalMat, spin, pulse } = ctx;
  const finishes = [0x242e42, 0x20293b, 0x28344a, 0x1d2536, 0x2a364d];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    const stagger = r % 2 === 0 ? 0 : BAY * 0.5;
    for (let c = -half; c <= half; c++) {
      const x = c * BAY + stagger;
      const z = r * BAY;
      if (Math.abs(x) > 595 || Math.abs(z) > 575) continue;
      // Deep central gravity-saddle trench along z = 0 (open abyss revealing space below!).
      if (Math.abs(z) < 48 && Math.abs(x) < 520) continue;
      const h = bayHash(r, c, 3);
      plateRows.push([x, -0.6, z, BAY - 1.4, 1.2, BAY - 1.4, finishes[h % finishes.length], (h % 4) * Math.PI / 2]);
      if ((c + r) % 5 === 0 && Math.abs(z) > 90 && Math.abs(x) < 440) {
        addFloorGrate(steelRows, x, z, 24, 14, 4, 0x141a26, 0x3b4963);
      }
    }
  }
  // Heavy transverse calibration ribs spanning the central saddle trench (Dead Space rib-cut abyss).
  for (let x = -456; x <= 456; x += 76) {
    const centerRib = Math.abs(x) < 40;
    steelRows.push([x, -2.5, 0, centerRib ? 28 : 14, 4.5, 114, centerRib ? 0x384660 : 0x232d40]);
    steelRows.push([x, 0.5, 0, centerRib ? 16 : 6, 1.8, 108, 0x4b5d7a]);
    if (Math.abs(x) === 152 || Math.abs(x) === 304) {
      hdrAuxRows.push([x, 1.8, 0, 2.6, 0.8, 64]);
    }
  }
  // Twin parallel magnetic saddle guide rails flanking the central trench (z = ±56) with segmented vernier ticks.
  for (const side of [-1, 1]) {
    const rz = side * 56;
    steelRows.push([0, 2.2, rz, 1060, 4.4, 10, 0x2b364c]);
    steelRows.push([0, 5.0, rz, 1040, 1.6, 4.2, 0x526584]);
    // Stepped precision rail stanchions & segmented cyan calibration strips (industrial, not continuous neon bars).
    for (let x = -450; x <= 450; x += 90) {
      steelRows.push([x, 6.5, side * 66, 12, 13, 14, 0x1d2536]);
      steelRows.push([x, 13.5, side * 66, 14, 2, 16, 0x495b78]);
      hdrAuxRows.push([x, 15.0, side * 66, 6, 1.0, 2.4]);
      if (x < 450) hdrHotRows.push([x + 45, 6.2, rz, 28, 0.8, 1.6]);
    }
  }
  // Twin opposed grav-well anchor bays at x = ±180 (matching LAGRANGE_PYLON_SEP = 180!).
  for (const side of [-1, 1]) {
    const px = side * 180;
    // Heavy octagonal bulkhead housing + counter-pivoting twin grav-calibrator counterweight arms (NO rings!).
    steelRows.push([px, 1.6, 0, 74, 3.2, 128, 0x1f283b]);
    for (const sz of [-1, 1]) {
      steelRows.push([px, 10, sz * 64, 24, 20, 16, 0x2c3852]);
      hdrHotRows.push([px, 20.6, sz * 64, 14, 1.6, 4]);
    }
    const rotor = new THREE.Group();
    rotor.name = 'lagrange-calibrator-rotor';
    rotor.position.set(px, 14, 0);
    const hub = new THREE.Mesh(simpleBox, trimMetalMat);
    hub.scale.set(16, 10, 16);
    hub.receiveShadow = true;
    rotor.add(hub);
    for (const armDir of [-1, 1]) {
      const arm = new THREE.Mesh(simpleBox, trimMetalMat);
      arm.scale.set(52, 3.6, 6.5);
      arm.position.set(armDir * 30, 0, 0);
      arm.receiveShadow = true;
      rotor.add(arm);
      const pod = new THREE.Mesh(simpleBox, accentMat);
      pod.scale.set(10, 5.2, 9);
      pod.position.set(armDir * 56, 0, 0);
      rotor.add(pod);
    }
    deck.add(rotor);
    spin(rotor, 0.34 * side, 'y', 0.09 * side);
  }
  pulse(accentMat, 1.15, 0.3, 0.8);

  lightDefs.push(
    { x: -180, y: ARENA_STAGE_DECK_Y + 34, z: 0, color: 0x4cdcf2, intensity: 3800, range: 165, priority: 3 },
    { x: 180, y: ARENA_STAGE_DECK_Y + 34, z: 0, color: 0x4cdcf2, intensity: 3800, range: 165, priority: 3 },
    { x: 0, y: ARENA_STAGE_DECK_Y + 38, z: 0, color: 0x8bc2ff, intensity: 2200, range: 145, priority: 2 },
  );

  propJobs.push(
    ['place_sensor_mast', [
      { x: -240, z: -175, yaw: 0.3, fit: 66, maxHeight: 40 },
      { x: 240, z: -175, yaw: -0.3, fit: 66, maxHeight: 40 },
      { x: -240, z: 175, yaw: Math.PI - 0.3, fit: 66, maxHeight: 40 },
      { x: 240, z: 175, yaw: Math.PI + 0.3, fit: 66, maxHeight: 40 },
    ], 'Lagrange sensor masts'],
    ['place_maintenance_gantry', [
      { x: -60, z: -225, yaw: 0, fit: 96, maxHeight: 38 },
      { x: 60, z: 225, yaw: Math.PI, fit: 96, maxHeight: 38 },
    ], 'Lagrange calibration gantries'],
    ['place_radiator_bank', [
      { x: -320, z: -115, yaw: Math.PI / 2, fit: 74, maxHeight: 30 },
      { x: 320, z: 115, yaw: -Math.PI / 2, fit: 74, maxHeight: 30 },
      { x: -320, z: 115, yaw: Math.PI / 2, fit: 74, maxHeight: 30 },
      { x: 320, z: -115, yaw: -Math.PI / 2, fit: 74, maxHeight: 30 },
    ], 'Lagrange radiator banks'],
    ['place_extraction_mast', [
      { x: 190, z: -240, yaw: 0.5, fit: 68, maxHeight: 38 },
      { x: -190, z: 240, yaw: -2.6, fit: 68, maxHeight: 38 },
    ], 'Lagrange calibration towers'],
  );
}

function buildCinderSluice(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, accentMat, trimMetalMat, slide, pulse } = ctx;
  const finishes = [0x34241e, 0x2d1f19, 0x3a2921, 0x291b16, 0x36261f];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    const stagger = r % 2 === 0 ? 0 : BAY * 0.5;
    for (let c = -half; c <= half; c++) {
      const x = c * BAY + stagger;
      const z = r * BAY;
      if (Math.abs(x) > 595 || Math.abs(z) > 575) continue;
      // Recessed molten slag sluice trough running down z = 0.
      if (Math.abs(z) < 42) continue;
      const h = bayHash(r, c, 4);
      plateRows.push([x, -0.6, z, BAY - 1.4, 1.2, BAY - 1.4, finishes[h % finishes.length], (h % 4) * Math.PI / 2]);
      if ((c - r) % 4 === 0 && Math.abs(z) > 100 && Math.abs(x) < 440) {
        addFloorGrate(steelRows, x, z, 22, 16, 4, 0x1b120e, 0x4c372d);
      }
    }
  }
  // Recessed layered molten slag channel: dark basalt bed -> warm ember crust shoulders -> blazing narrow magma vein + slag chunks!
  steelRows.push([0, -3.4, 0, 1180, 2.0, 86, 0x140a07]);
  hdrAuxRows.push([0, -2.1, 0, 1140, 0.7, 36]); // lower amber crusted margins
  hdrHotRows.push([0, -1.6, 0, 1120, 0.8, 16]); // blazing central molten vein
  for (let x = -495; x <= 495; x += 90) {
    // Dark scorched slag crust islands breaking up the molten river.
    steelRows.push([x + 22, -1.0, (x % 180 === 0 ? 11 : -11), 24, 1.2, 14, 0x24140e, 0.25]);
  }
  for (const side of [-1, 1]) {
    steelRows.push([0, 2.2, side * 44, 1180, 5.2, 11, 0x2a1d17]);
    steelRows.push([0, 5.2, side * 44, 1180, 1.4, 5, 0x614434]);
    addHazardDashes(steelRows, -510, side * 53, 510, side * 53, 20, 22, 3.2, 0xb86d28);
  }
  // Heavy iron cross-grate ribs cutting the molten trough into Dead-Space-style furnace bands.
  for (let x = -540; x <= 540; x += 45) {
    steelRows.push([x, 1.4, 0, 11, 4.0, 84, 0x261a14]);
    steelRows.push([x, 3.6, 0, 6, 1.2, 82, 0x4a352b]);
  }
  // Animated flowing molten slag-crest bars sliding continuously downstream (+X) inside the trough.
  for (let k = 0; k < 6; k++) {
    const crest = new THREE.Mesh(simpleBox, accentMat);
    crest.name = 'cinder-slag-crest';
    crest.scale.set(56, 1.0, 30);
    crest.position.set(0, -0.7, 0);
    deck.add(crest);
    slide(crest, 'x', -440, 440, 42, k / 6);
  }
  // Angled cast-iron heat-baffle blast walls & recessed furnace underglow grates along both aprons.
  for (const side of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      const x = i * 115;
      // Blast wall buttress angled to deflect slag wash.
      steelRows.push([x, 12, side * 124, 24, 24, 8, 0x2c201b, side * 0.24, 0, side * 0.28]);
      steelRows.push([x, 22, side * 127, 20, 3.2, 10, 0x5c4234, side * 0.24, 0, side * 0.28]);
      // Recessed side furnace grate with tight orange ember core.
      steelRows.push([x + 56, 1.0, side * 170, 44, 2.0, 22, 0x211510]);
      hdrAuxRows.push([x + 56, 1.6, side * 170, 34, 0.8, 9]);
      for (let g = -2; g <= 2; g++) {
        steelRows.push([x + 56 + g * 7, 2.3, side * 170, 2.2, 1.2, 18, 0x3b2921]);
      }
    }
    // Flanking smelter work lamps.
    addWorkLampPost(steelRows, hdrAuxRows, -210, side * 90, side > 0 ? Math.PI : 0, 0x33241c, 0x543c2e, 28);
    addWorkLampPost(steelRows, hdrAuxRows, 210, side * 90, side > 0 ? Math.PI : 0, 0x33241c, 0x543c2e, 28);
  }
  pulse(accentMat, 1.35, 0.45, 1.9);

  lightDefs.push(
    { x: -160, y: ARENA_STAGE_DECK_Y + 30, z: 0, color: 0xff6220, intensity: 4400, range: 165, priority: 3 },
    { x: 160, y: ARENA_STAGE_DECK_Y + 30, z: 0, color: 0xff6220, intensity: 4400, range: 165, priority: 3 },
    { x: 0, y: ARENA_STAGE_DECK_Y + 34, z: 0, color: 0xff943d, intensity: 3200, range: 145, priority: 2 },
  );

  propJobs.push(
    ['place_claim_outpost_refinery', [
      { x: -240, z: -245, yaw: 0, fit: 112, maxHeight: 54 },
      { x: 240, z: 245, yaw: Math.PI, fit: 112, maxHeight: 54 },
    ], 'Cinder smelter refineries'],
    ['place_slurry_tank', [
      { x: -80, z: -245, yaw: 0, fit: 68, maxHeight: 36 },
      { x: 80, z: 245, yaw: Math.PI, fit: 68, maxHeight: 36 },
      { x: 280, z: -235, yaw: 0.4, fit: 68, maxHeight: 36 },
      { x: -280, z: 235, yaw: -2.7, fit: 68, maxHeight: 36 },
    ], 'Cinder slag tanks'],
    ['place_rhea_slag_hauler', [
      { x: 130, z: -255, yaw: 0.15, fit: 118, maxHeight: 40 },
      { x: -130, z: 255, yaw: Math.PI + 0.15, fit: 118, maxHeight: 40 },
    ], 'Cinder slag haulers'],
    ['place_conveyor_truss', [
      { x: -365, z: -215, yaw: 0, fit: 120, maxHeight: 28 },
      { x: 365, z: 215, yaw: Math.PI, fit: 120, maxHeight: 28 },
    ], 'Cinder slag trusses'],
  );
}

function buildCryoDrift(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, unitCyl, accentMat, trimMetalMat, spin, pulse } = ctx;
  const coldFinishes = [0x243d50, 0x1f3547, 0x2a465c, 0x223a4d];
  const warmFinishes = [0x382519, 0x301f15, 0x3f2a1c, 0x2b1b12];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    for (let c = -half; c <= half; c++) {
      const x = c * BAY;
      const z = r * BAY;
      if (Math.abs(x) > 590 || Math.abs(z) > 590) continue;
      // Leave crisp thermal expansion trenches along x=0 and z=0.
      if (Math.abs(x) < 28 || Math.abs(z) < 28) continue;
      // cryoQuadrantKey: NW (x<0,z>0) and SE (x>0,z<0) are COLD; NE & SW are HOT.
      const isCold = (x < 0 && z > 0) || (x > 0 && z < 0);
      const h = bayHash(r, c, 5);
      const pal = isCold ? coldFinishes : warmFinishes;
      plateRows.push([x, -0.6, z, BAY - 1.4, 1.2, BAY - 1.4, pal[h % pal.length], (h % 4) * Math.PI / 2]);
      if ((c + r) % 4 === 0 && Math.abs(x) > 90 && Math.abs(z) > 90 && Math.abs(x) < 460 && Math.abs(z) < 460) {
        addFloorGrate(steelRows, x, z, 20, 20, 4, isCold ? 0x162633 : 0x24170f, isCold ? 0x4b7494 : 0x6b4d34);
      }
    }
  }
  // Cross-axial thermal isolation trenches + insulated octagonal center manifold hub.
  steelRows.push([0, -2.0, 0, 56, 1.6, 1180, 0x121821]);
  steelRows.push([0, -2.0, 0, 1180, 1.6, 56, 0x121821]);
  for (const s of [-1, 1]) {
    steelRows.push([s * 28, 1.3, 0, 4, 2.8, 1140, 0x384654]);
    steelRows.push([0, 1.3, s * 28, 1140, 2.8, 4, 0x384654]);
  }
  // Insulated center hub (matches CRYO_ISLAND_RADIUS = 48).
  steelRows.push([0, 1.6, 0, 104, 3.2, 104, 0x27303b]);
  steelRows.push([0, 3.6, 0, 74, 2.0, 74, 0x3b4857, Math.PI / 4]);
  steelRows.push([0, 5.2, 0, 40, 2.4, 40, 0x1c232b]);
  // Quadrant thermal conduit rails + recessed spinning bladed cooling turbine fans (NO rings!).
  for (const [sx, sz] of [[-1, 1], [1, -1], [1, 1], [-1, -1]]) {
    const isCold = (sx < 0 && sz > 0) || (sx > 0 && sz < 0);
    const qx = sx * 195;
    const qz = sz * 195;
    const trimHex = isCold ? 0x3e6682 : 0x704d30;
    const darkHex = isCold ? 0x182a38 : 0x261910;
    // Recessed square impeller shaft housing.
    steelRows.push([qx, 1.4, qz, 76, 3.2, 76, darkHex]);
    for (const edge of [-36, 36]) {
      steelRows.push([qx + edge, 3.4, qz, 6, 3.2, 78, trimHex]);
      steelRows.push([qx, 3.4, qz + edge, 78, 3.2, 6, trimHex]);
    }
    // Counter-spinning 4-bladed industrial cooling turbine impeller inside each quadrant shaft.
    const fan = new THREE.Group();
    fan.name = isCold ? 'cryo-cold-impeller' : 'cryo-hot-impeller';
    fan.position.set(qx, 3.2, qz);
    const hub = new THREE.Mesh(unitCyl, trimMetalMat);
    hub.scale.set(16, 5, 16);
    hub.receiveShadow = true;
    fan.add(hub);
    for (let b = 0; b < 4; b++) {
      const a = (b / 4) * TWO_PI;
      const blade = new THREE.Mesh(simpleBox, trimMetalMat);
      blade.scale.set(28, 1.6, 8);
      blade.position.set(Math.cos(a) * 18, 0, Math.sin(a) * 18);
      blade.rotation.set(0.28, -a, 0);
      blade.receiveShadow = true;
      fan.add(blade);
    }
    const core = new THREE.Mesh(simpleBox, accentMat);
    core.scale.set(8, 2.2, 8);
    core.position.y = 3.0;
    fan.add(core);
    deck.add(fan);
    spin(fan, (isCold ? 0.52 : -0.38), 'y', (isCold ? 0.12 : -0.09));

    // Heavy corner condenser/radiator tower at (±330, ±330).
    const tx = sx * 330;
    const tz = sz * 330;
    steelRows.push([tx, 16, tz, 26, 32, 26, darkHex]);
    for (let f = 0; f < 4; f++) {
      steelRows.push([tx, 7 + f * 7, tz, 34 - f * 3, 2.2, 34 - f * 3, trimHex]);
    }
    if (isCold) hdrHotRows.push([tx, 33, tz, 14, 1.8, 14]);
    else hdrAuxRows.push([tx, 33, tz, 14, 1.8, 14]);
    // Bolted industrial thermal manifold pipe trunks with short recessed sight-glass windows (not flat neon bars!).
    const pipeYaw = sx * sz > 0 ? -Math.PI / 4 : Math.PI / 4;
    steelRows.push([sx * 115, 2.0, sz * 115, 14, 3.6, 122, darkHex, pipeYaw]);
    for (const u of [-42, 0, 42]) {
      const px = sx * 115 + sx * u * 0.707;
      const pz = sz * 115 + sz * u * 0.707;
      steelRows.push([px, 3.8, pz, 17, 2.4, 8, trimHex, pipeYaw]);
      (isCold ? hdrHotRows : hdrAuxRows).push([px, 4.4, pz, 4.2, 0.8, 16, null, pipeYaw]);
    }
  }
  pulse(accentMat, 1.1, 0.28, 0.9);

  lightDefs.push(
    { x: -195, y: ARENA_STAGE_DECK_Y + 34, z: 195, color: 0x7ad8ff, intensity: 3600, range: 170, priority: 3 },
    { x: 195, y: ARENA_STAGE_DECK_Y + 34, z: -195, color: 0x7ad8ff, intensity: 3600, range: 170, priority: 3 },
    { x: 195, y: ARENA_STAGE_DECK_Y + 34, z: 195, color: 0xff9838, intensity: 3400, range: 165, priority: 3 },
  );

  propJobs.push(
    ['place_drill_platform_cold', [
      { x: -290, z: 110, yaw: 0.4, fit: 86, maxHeight: 38 },
      { x: 290, z: -110, yaw: Math.PI + 0.4, fit: 86, maxHeight: 38 },
    ], 'Cryo cold rigs'],
    ['place_anvil_condensate_pod', [
      { x: -115, z: 290, yaw: 0, fit: 68, maxHeight: 36 },
      { x: 115, z: -290, yaw: Math.PI, fit: 68, maxHeight: 36 },
    ], 'Cryo condensate pods'],
    ['place_radiator_bank', [
      { x: 290, z: 110, yaw: Math.PI / 2, fit: 82, maxHeight: 34 },
      { x: -290, z: -110, yaw: -Math.PI / 2, fit: 82, maxHeight: 34 },
      { x: 115, z: 290, yaw: 0, fit: 82, maxHeight: 34 },
      { x: -115, z: -290, yaw: Math.PI, fit: 82, maxHeight: 34 },
    ], 'Cryo thermal radiators'],
    ['place_rock_ice_monolith', [
      { x: -350, z: 250, yaw: 0.9, fit: 80, maxHeight: 36 },
      { x: 350, z: -250, yaw: -1.4, fit: 80, maxHeight: 36 },
    ], 'Cryo ice monoliths'],
  );
}

function buildStormLattice(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, unitCyl, accentMat, trimMetalMat, spin, pulse, own } = ctx;
  const finishes = [0x1c2132, 0x181c2b, 0x20263a, 0x161a28];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    for (let c = -half; c <= half; c++) {
      const x = c * BAY;
      const z = r * BAY;
      if (Math.abs(x) > 590 || Math.abs(z) > 590) continue;
      const h = bayHash(r, c, 6);
      plateRows.push([x, -0.6, z, BAY - 1.8, 1.2, BAY - 1.8, finishes[h % finishes.length], (h % 4) * Math.PI / 2]);
      if ((c + r) % 4 === 0 && Math.abs(x) > 100 && Math.abs(z) > 100 && Math.abs(x) < 460 && Math.abs(z) < 460) {
        addFloorGrate(steelRows, x, z, 22, 16, 4, 0x111524, 0x353f5c);
      }
    }
  }
  // Industrial high-voltage transformer substation cable trenches (heavy dark steel & copper busbars,
  // localized ceramic insulator terminals — NO wall-to-wall neon Tron grid lines!).
  const gridOffsets = [-252, -84, 84, 252];
  for (const off of gridOffsets) {
    // Recessed dark armored cable channels (X and Z).
    steelRows.push([0, 0.5, off, 1100, 1.4, 18, 0x101422]);
    steelRows.push([off, 0.5, 0, 18, 1.4, 1100, 0x101422]);
    // Copper/bronze heavy busbar rails seated inside the steel channel.
    const isOuter = Math.abs(off) > 150;
    const busHex = isOuter ? 0x4b425e : 0x384b60;
    steelRows.push([0, 1.4, off, 1080, 0.8, 5.2, busHex]);
    steelRows.push([off, 1.4, 0, 5.2, 0.8, 1080, busHex]);
    // Bolted steel trench cover cleats & small localized substation insulator status beads at nodes.
    for (let k = -420; k <= 420; k += 84) {
      steelRows.push([k, 2.0, off, 16, 1.8, 22, 0x262d45]);
      steelRows.push([off, 2.0, k, 22, 1.8, 16, 0x262d45]);
      if (Math.abs(k) === 84 || Math.abs(k) === 252) {
        (isOuter ? hdrHotRows : hdrAuxRows).push([k, 3.2, off, 5.5, 0.7, 5.5]);
      }
    }
  }
  // Central substation collector plinth (insulated octagonal concrete-and-steel pad).
  steelRows.push([0, 1.6, 0, 104, 3.2, 104, 0x161a2c]);
  steelRows.push([0, 3.6, 0, 70, 2.2, 70, 0x28304a, Math.PI / 4]);
  addFloorGrate(steelRows, 0, 0, 36, 36, 5, 0x111524, 0x3b4668);
  // Six hexagonal-ring relay pedestals matching STORM_PYLON_RADIUS (recessed steel bases on deck).
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TWO_PI;
    const px = Math.cos(a) * 140;
    const pz = Math.sin(a) * 140;
    steelRows.push([px, 3.0, pz, 24, 6, 24, 0x222840, -a]);
    steelRows.push([px, 6.4, pz, 14, 1.6, 14, 0x394366, -a]);
    hdrAuxRows.push([px, 7.6, pz, 5.5, 0.8, 5.5, null, -a]);
  }
  // Four corner high-voltage step-up transformer stacks with rotating cantilevered collector vanes (NO rings!).
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = sx * 252;
    const pz = sz * 252;
    steelRows.push([px, 3, pz, 46, 6, 46, 0x15192a]);
    steelRows.push([px, 19, pz, 18, 30, 18, 0x242b42]);
    // Stacked horizontal cooling fin plates (square, chamfered industrial transformer stack).
    for (let k = 0; k < 4; k++) {
      steelRows.push([px, 10 + k * 7, pz, 30 - k * 2, 1.8, 30 - k * 2, 0x3b4466]);
    }
    const rotor = new THREE.Group();
    rotor.name = 'storm-transformer-rotor';
    rotor.position.set(px, 34, pz);
    const cap = new THREE.Mesh(unitCyl, trimMetalMat);
    cap.scale.set(14, 5, 14);
    cap.receiveShadow = true;
    freezeStaticMatrix(cap);
    rotor.add(cap);
    const fins = [];
    const tips = [];
    for (let v = 0; v < 3; v++) {
      const a = (v / 3) * TWO_PI;
      const x = Math.cos(a);
      const z = Math.sin(a);
      fins.push([x * 14, 0, z * 14, 22, 4.5, 4.2, null, -a]);
      tips.push([x * 25, 0, z * 25, 4.5, 5.2, 4.8, null, -a]);
    }
    buildInstancedBlocks(rotor, 'storm-transformer-fins', simpleBox, trimMetalMat, fins,
      { colored: false, own });
    buildInstancedBlocks(rotor, 'storm-transformer-tips', simpleBox, accentMat, tips,
      { receiveShadow: false, colored: false, own });
    deck.add(rotor);
    spin(rotor, 0.48 * sx * sz, 'y', 0.12 * sx * sz);
  }
  pulse(accentMat, 1.25, 0.42, 2.2);

  lightDefs.push(
    { x: -210, y: ARENA_STAGE_DECK_Y + 36, z: -210, color: 0x8e5eff, intensity: 4000, range: 175, priority: 3 },
    { x: 210, y: ARENA_STAGE_DECK_Y + 36, z: 210, color: 0x8e5eff, intensity: 4000, range: 175, priority: 3 },
    { x: 0, y: ARENA_STAGE_DECK_Y + 36, z: 0, color: 0x4ad8ff, intensity: 3000, range: 160, priority: 2 },
  );

  propJobs.push(
    ['place_anvil_storm_orchard', [
      { x: -330, z: 0, yaw: Math.PI / 2, fit: 98, maxHeight: 42 },
      { x: 330, z: 0, yaw: -Math.PI / 2, fit: 98, maxHeight: 42 },
    ], 'Storm collector arrays'],
    ['place_claim_outpost_relay', [
      { x: 0, z: -320, yaw: 0, fit: 74, maxHeight: 40 },
      { x: 0, z: 320, yaw: Math.PI, fit: 74, maxHeight: 40 },
      { x: -320, z: 252, yaw: 0.7, fit: 68, maxHeight: 38 },
      { x: 320, z: -252, yaw: -2.4, fit: 68, maxHeight: 38 },
    ], 'Storm substation relays'],
    ['place_extraction_mast', [
      { x: -168, z: -310, yaw: 0.3, fit: 68, maxHeight: 38 },
      { x: 168, z: 310, yaw: -2.8, fit: 68, maxHeight: 38 },
    ], 'Storm induction towers'],
    ['place_radiator_bank', [
      { x: 168, z: -310, yaw: 0, fit: 74, maxHeight: 30 },
      { x: -168, z: 310, yaw: Math.PI, fit: 74, maxHeight: 30 },
    ], 'Storm transformer coolers'],
  );
}

function buildAsteroidMill(ctx) {
  const { deck, plateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, unitCyl, accentMat, trimMetalMat, spin, pulse, own } = ctx;
  trimMetalMat.color.setHex(0x56534d);
  const finishes = [0x332f2b, 0x2c2824, 0x39342f, 0x282420];
  const half = 7;
  for (let r = -half; r <= half; r++) {
    const stagger = r % 2 === 0 ? 0 : BAY * 0.5;
    for (let c = -half; c <= half; c++) {
      const x = c * BAY + stagger;
      const z = r * BAY;
      if (Math.abs(x) > 595 || Math.abs(z) > 585) continue;
      // Sunken central rotary crusher pit (300 x 190 WU opening in the mill floor).
      if (Math.abs(x) < 155 && Math.abs(z) < 98) continue;
      const h = bayHash(r, c, 7);
      plateRows.push([x, -0.6, z, BAY - 1.4, 1.2, BAY - 1.4, finishes[h % finishes.length], (h % 4) * Math.PI / 2]);
      if ((c + r * 2) % 5 === 0 && Math.abs(x) > 190 && Math.abs(z) < 460) {
        addFloorGrate(steelRows, x, z, 18, 26, 5, 0x1a1714, 0x4f4942);
      }
    }
  }
  // Sunken crusher pit floor, heavy reinforced pit curbing, and safety cross-girders.
  steelRows.push([0, -7.5, 0, 326, 2.0, 212, 0x14120f]);
  for (const s of [-1, 1]) {
    steelRows.push([0, 1.8, s * 104, 336, 5.2, 12, 0x2b2723]);
    steelRows.push([s * 162, 1.8, 0, 12, 5.2, 220, 0x2b2723]);
    addHazardDashes(steelRows, -148, s * 114, 148, s * 114, 10, 18, 3.8, 0xc28a2e);
    addHazardDashes(steelRows, s * 172, -92, s * 172, 92, 6, 3.8, 18, 0xc28a2e);
    // Overhead safety cross-girders spanning the crusher pit.
    steelRows.push([s * 110, 4.0, 0, 9, 3.2, 206, 0x3b3530]);
    // Glowing crusher inspection strip lights under the pit rim.
    hdrHotRows.push([0, 0.8, s * 96, 250, 1.2, 2.4]);
  }
  // Twin counter-turning heavy spoked toothed crusher mill-gears recessed in the pit (NO torus rings!).
  // Rotates on Y so radial steel spokes & forged teeth mesh dramatically from the top-down view!
  for (const [gx, dir] of [[-76, 1], [76, -1]]) {
    const wheel = new THREE.Group();
    wheel.name = 'mill-crusher-gear';
    wheel.position.set(gx, -3.2, 0);
    const hub = new THREE.Mesh(unitCyl, trimMetalMat);
    hub.scale.set(34, 8, 34);
    hub.receiveShadow = true;
    wheel.add(hub);
    freezeStaticMatrix(hub);
    const forgedParts = [];
    const wearStrips = [[0, 4.4, 0, 10, 1.6, 10]];
    // Six massive radial spokes + 12 hardened forged-iron crusher teeth with subtle ember wear-edges.
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * TWO_PI;
      forgedParts.push([Math.cos(a) * 35, 0, Math.sin(a) * 35, 66, 4.2, 9, null, -a]);
    }
    for (let t = 0; t < 12; t++) {
      const a = (t / 12) * TWO_PI;
      forgedParts.push([Math.cos(a) * 63, 0, Math.sin(a) * 63, 16, 6.5, 36, null, -a]);
      forgedParts.push([Math.cos(a) * 74, 0.8, Math.sin(a) * 74, 13, 5.4, 10, null, -a]);
      if (t % 3 === 0) {
        wearStrips.push([Math.cos(a) * 79, 2.2, Math.sin(a) * 79, 3.4, 1.4, 6.8, null, -a]);
      }
    }
    buildInstancedBlocks(wheel, 'mill-crusher-forged-parts', simpleBox, trimMetalMat, forgedParts,
      { colored: false, own });
    buildInstancedBlocks(wheel, 'mill-crusher-wear-strips', simpleBox, accentMat, wearStrips,
      { receiveShadow: false, colored: false, own });
    deck.add(wheel);
    spin(wheel, 0.38 * dir, 'y', 0.09 * dir);
  }
  // Twin flank ore-feed aprons (z = ±210, matching MILL_GRIND_OFFSET = 210!) with hazard rails & work lamps.
  for (const side of [-1, 1]) {
    const fz = side * 210;
    steelRows.push([0, 1.6, fz, 540, 3.2, 34, 0x26221e]);
    for (let x = -240; x <= 240; x += 24) {
      steelRows.push([x, 3.6, fz, 5, 1.2, 28, 0x524c44]);
    }
    addWorkLampPost(steelRows, hdrAuxRows, -185, side * 140, side > 0 ? Math.PI : 0, 0x3b3530, 0x595148, 28);
    addWorkLampPost(steelRows, hdrAuxRows, 185, side * 140, side > 0 ? Math.PI : 0, 0x3b3530, 0x595148, 28);
  }
  pulse(accentMat, 1.05, 0.25, 1.3);

  lightDefs.push(
    { x: -85, y: ARENA_STAGE_DECK_Y + 32, z: 0, color: 0xffb040, intensity: 3600, range: 160, priority: 3 },
    { x: 85, y: ARENA_STAGE_DECK_Y + 32, z: 0, color: 0xffb040, intensity: 3600, range: 160, priority: 3 },
    { x: 0, y: ARENA_STAGE_DECK_Y + 34, z: 180, color: 0xffd288, intensity: 2300, range: 140, priority: 2 },
  );

  propJobs.push(
    ['place_ceres_breaker_cutter_head', [
      { x: -245, z: -90, yaw: 0, fit: 84, maxHeight: 38 },
      { x: 245, z: 90, yaw: Math.PI, fit: 84, maxHeight: 38 },
      { x: -245, z: 90, yaw: 0, fit: 84, maxHeight: 38 },
      { x: 245, z: -90, yaw: Math.PI, fit: 84, maxHeight: 38 },
    ], 'Mill breaker heads'],
    ['place_conveyor_truss', [
      { x: 0, z: -265, yaw: 0, fit: 260, maxHeight: 28 },
      { x: 0, z: 265, yaw: Math.PI, fit: 260, maxHeight: 28 },
    ], 'Mill ore feed trusses'],
    ['place_conveyor_barge', [
      { x: -290, z: -220, yaw: 0.2, fit: 105, maxHeight: 34 },
      { x: 290, z: 220, yaw: Math.PI + 0.2, fit: 105, maxHeight: 34 },
    ], 'Mill ore barges'],
    ['place_rock_metallic_ore_monolith', [
      { x: -340, z: 0, yaw: 0.7, fit: 92, maxHeight: 38 },
      { x: 340, z: 0, yaw: -2.1, fit: 92, maxHeight: 38 },
    ], 'Mill ore monoliths'],
  );
}

function buildTheHive(ctx) {
  const { deck, hexPlateRows, steelRows, hdrHotRows, hdrAuxRows, lightDefs, propJobs,
    simpleBox, accentMat, trimMetalMat, spin, pulse } = ctx;
  const finishes = [0x242d1c, 0x1e2617, 0x2a3421, 0x1a2114, 0x2e3924];
  // Interlocking chamfered hexagonal chitin/basalt caldera tiles with recessed organic bio-craters.
  const hexR = 54;
  const dx = hexR * 1.54;
  const dz = hexR * Math.sqrt(3) * 1.03;
  const bioPitCenters = [];
  for (let q = -7; q <= 7; q++) {
    for (let r = -7; r <= 7; r++) {
      const x = q * dx;
      const z = r * dz + (Math.abs(q) % 2 === 1 ? dz * 0.5 : 0);
      const dist = Math.hypot(x, z);
      if (dist > 575) continue;
      // Leave discrete fractured hex pits at mid-radius so recessed bioluminescence glows FROM INSIDE the cracks!
      const h = bayHash(r, q, 8);
      if (dist > 115 && dist < 360 && (h % 9 === 0)) {
        bioPitCenters.push([x, z, h]);
        continue;
      }
      const tiltY = ((h % 5) - 2) * 0.35;
      hexPlateRows.push([x, -0.6 + tiltY, z, hexR * 1.94, 2.2, hexR * 1.94, finishes[h % finishes.length], 0]);
    }
  }
  // Recessed bioluminescent brood craters seated strictly inside the open fractured hex pits (never clipping tiles!).
  for (const [px, pz, h] of bioPitCenters) {
    const yaw = (h % 6) * (Math.PI / 3);
    steelRows.push([px, -2.2, pz, 76, 1.4, 76, 0x0e140a, yaw]);
    hdrHotRows.push([px, -1.2, pz, 24, 0.7, 14, null, yaw]);
    // Raised jagged dark-chitin lip ridges framing the sunken brood pit.
    for (let p = 0; p < 3; p++) {
      const a = yaw + (p / 3) * TWO_PI;
      steelRows.push([px + Math.cos(a) * 26, 2.6, pz + Math.sin(a) * 26, 16, 5.2, 8, 0x1b2414, -a, 0, 0.28]);
    }
  }
  // Central brood-heart sump (deep hex pit with slow-turning organic spore fronds).
  steelRows.push([0, -2.0, 0, 92, 2.0, 92, 0x141b10, Math.PI / 6]);
  hdrHotRows.push([0, -0.8, 0, 42, 0.9, 42, null, Math.PI / 6]);
  const heartClutch = new THREE.Group();
  heartClutch.name = 'hive-heart-clutch';
  heartClutch.position.set(0, 1.5, 0);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TWO_PI;
    const rib = new THREE.Mesh(simpleBox, trimMetalMat);
    rib.scale.set(22, 3.6, 7);
    rib.position.set(Math.cos(a) * 30, 1.5, Math.sin(a) * 30);
    rib.rotation.set(0, -a, -0.35);
    rib.receiveShadow = true;
    heartClutch.add(rib);
    const tip = new THREE.Mesh(simpleBox, accentMat);
    tip.scale.set(5, 2.2, 4.5);
    tip.position.set(Math.cos(a) * 18, 2.5, Math.sin(a) * 18);
    tip.rotation.y = -a;
    heartClutch.add(tip);
  }
  deck.add(heartClutch);
  spin(heartClutch, 0.18, 'y', 0.05);

  // Eight faceted spore-vent crater clusters (NO bare spheres/hemispheres!).
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TWO_PI + 0.18;
    const dist = i % 2 === 0 ? 225 : 300;
    const vx = Math.cos(a) * dist;
    const vz = Math.sin(a) * dist;
    steelRows.push([vx, 2.4, vz, 30, 4.8, 30, 0x1b2315, -a]);
    steelRows.push([vx, 5.4, vz, 20, 3.8, 20, 0x26311d, -a + 0.5]);
    hdrHotRows.push([vx, 7.6, vz, 9, 2.0, 9, null, -a]);
    // Flanking chitinous vent petals.
    for (let p = 0; p < 3; p++) {
      const pa = a + (p / 3) * TWO_PI;
      steelRows.push([vx + Math.cos(pa) * 14, 5.2, vz + Math.sin(pa) * 14, 8, 7, 5, 0x1f2818, -pa, 0, 0.32]);
    }
  }
  // Six sweeping articulated chitinous rib buttresses curving inward around the caldera rim (NO torus rings!).
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TWO_PI;
    const segments = [
      { r: 460, y: 8, len: 38, h: 16, w: 18, tilt: 0.2 },
      { r: 428, y: 20, len: 36, h: 13, w: 14, tilt: 0.55 },
      { r: 398, y: 31, len: 32, h: 10, w: 11, tilt: 0.92 },
    ];
    for (const seg of segments) {
      const rx = Math.cos(a) * seg.r;
      const rz = Math.sin(a) * seg.r;
      steelRows.push([rx, seg.y, rz, seg.len, seg.h, seg.w, 0x1d2616, -a, 0, seg.tilt]);
    }
    hdrAuxRows.push([Math.cos(a) * 418, 24, Math.sin(a) * 418, 16, 1.6, 3.0, null, -a, 0, 0.65]);
  }
  // Crooked half-swallowed derelict industrial girders consumed by the Hive floor.
  steelRows.push([-145, 2.6, 130, 94, 5.5, 11, 0x3b3830, 0.48, 0.08, 0.14]);
  steelRows.push([160, 2.4, -145, 86, 5.0, 10, 0x3b3830, -0.62, -0.06, -0.12]);
  pulse(accentMat, 1.15, 0.45, 1.15);

  lightDefs.push(
    { x: 0, y: ARENA_STAGE_DECK_Y + 34, z: 0, color: 0x52f088, intensity: 3600, range: 175, priority: 3 },
    { x: -195, y: ARENA_STAGE_DECK_Y + 32, z: -130, color: 0x4ae07a, intensity: 3000, range: 150, priority: 3 },
    { x: 195, y: ARENA_STAGE_DECK_Y + 32, z: 130, color: 0xb8e048, intensity: 2600, range: 145, priority: 2 },
  );

  propJobs.push(
    ['place_rock_slag_monolith', [
      { x: -290, z: -160, yaw: 0.6, fit: 108, maxHeight: 40 },
      { x: 290, z: 160, yaw: Math.PI + 0.6, fit: 108, maxHeight: 40 },
    ], 'Hive dark caldera rock'],
    ['place_rock_cooked_rock_monolith', [
      { x: -240, z: 245, yaw: 1.1, fit: 98, maxHeight: 40 },
      { x: 240, z: -245, yaw: -2.0, fit: 98, maxHeight: 40 },
    ], 'Hive baked monoliths'],
    ['place_wasp_frag_bow', [
      { x: -170, z: -250, yaw: 0.9, fit: 74, maxHeight: 30 },
      { x: 180, z: 240, yaw: -2.1, fit: 74, maxHeight: 30 },
    ], 'Hive consumed wreckage bow'],
    ['place_wasp_frag_aft', [
      { x: 85, z: -315, yaw: 2.3, fit: 70, maxHeight: 30 },
      { x: -95, z: 315, yaw: -0.7, fit: 70, maxHeight: 30 },
    ], 'Hive consumed wreckage aft'],
    ['place_dead_hulk', [
      { x: 270, z: -90, yaw: -0.9, fit: 118, maxHeight: 36 },
      { x: -275, z: 95, yaw: 2.2, fit: 112, maxHeight: 36 },
    ], 'Hive swallowed hulks'],
  );
}

const ARENA_BUILDERS = Object.freeze({
  ceres_belt: buildCeresBelt,
  tethys_hub: buildTethysHub,
  // Non-Swarm runs (Gauntlet/practice) keep the shipped deck stage; the Swarm run delegates
  // these two rooms to their open-space sets instead.
  lagrange_crucible: buildLagrangeCrucible,
  cinder_sluice: buildCinderSluice,
  cryo_drift: buildCryoDrift,
  storm_lattice: buildStormLattice,
  asteroid_mill: buildAsteroidMill,
  the_hive: buildTheHive,
});

// Secondary HDR fixture tint per arena (pairs with spec.accent for two-tone practical contrast).
const AUX_CORE_HEX = Object.freeze({
  ceres_belt: 0xffd596,
  tethys_hub: 0xffd284,
  lagrange_crucible: 0x9adfff,
  cinder_sluice: 0xffaa44,
  cryo_drift: 0xff9a38,
  storm_lattice: 0x4cd8ff,
  asteroid_mill: 0xffd890,
  the_hive: 0xc2f058,
});

export function createArenaStageSet(scene, arenaId, opts = {}) {
  const spec = ARENA_STAGE_SPECS[arenaId] || null;
  // The two open-space levels own their stages (no deck, no sub-deck, no bay plates) on the
  // Swarm route. Gauntlet/practice keep the shipped deck stage because their room law is
  // pilot-anchored and does not build the space level's static hulls.
  if (opts.spaceRun !== false) {
    if (arenaId === 'lagrange_crucible') return createLagrangeSet(scene, { ...opts, spec });
    if (arenaId === 'cryo_drift') return createCryoSet(scene, { ...opts, spec });
  }
  const omitDeck = opts.omitDeck === true;
  const root = new THREE.Group();
  root.name = `arena-stage-${arenaId || 'unknown'}`;
  const center = { x: 0, z: 0 };
  const local = { x: 0, z: 0 };
  const resources = new Set();
  const own = (r) => { if (r) resources.add(r); return r; };
  const movers = [];   // { obj, axis:'x'|'y'|'z', rate, reducedRate }
  const sliders = [];  // { obj, axis:'x'|'z', min, max, speed, phase }
  const pulsers = [];  // { mat, base, amp, rate, phase }
  const lights = [];
  const lightDefs = [];
  let disposed = false;

  const renderer = opts.renderer || null;
  const nocturne = opts.nocturne || null;
  const integratedTier = opts.gpu?.tier === 'integrated' || opts.gpu?.tier === 'software';
  const cheapMat = integratedTier;

  function spin(obj, rate, axis = 'y', reducedRate = rate * 0.25) {
    movers.push({ obj, axis, rate, reducedRate });
  }
  function slide(obj, axis, min, max, speed, phase = 0) {
    sliders.push({ obj, axis, min, max, speed, phase });
  }
  function pulse(material, base, amp, rate, phase = 0) {
    pulsers.push({ mat: material, base, amp, rate, phase });
    material.emissiveIntensity = base;
  }

  const deck = new THREE.Group();
  deck.name = `arena-stage-deck-${arenaId || 'unknown'}`;
  deck.position.y = ARENA_STAGE_DECK_Y;
  root.add(deck);

  let ready = Promise.resolve();

  if (spec) {
    const simpleBox = sharedSimpleBoxGeometry();
    const unitCyl = sharedUnitCylinderGeometry();
    const plateGeo = sharedDeckPlateGeometry();
    const hexPlateGeo = sharedHexPlateGeometry();

    const floorMat = makeFloorMaterial(cheapMat, own);
    const groutMat = makeGroutMaterial(spec.grout ?? spec.trim, own);
    const steelMat = makeSteelMaterial(cheapMat, own);
    const trimMetalMat = makeSolidMetalMaterial(spec.trim, own, { roughness: 0.54, metalness: 0.48 });
    const accentMat = makeEmissiveAccentMaterial(spec.trim, spec.accent, 1.1, own);
    const hdrHotMat = makeHdrCoreMaterial(spec.accent, 2.4, own);
    const hdrAuxMat = makeHdrCoreMaterial(AUX_CORE_HEX[arenaId] ?? 0xffd5a0, 1.7, own);

    const plateRows = [];
    const hexPlateRows = [];
    const steelRows = [];
    const hdrHotRows = [];
    const hdrAuxRows = [];
    const propJobs = [];

    // Sub-deck foundation slab (a wide receiver: drawn after the deck plates for early-Z rejection).
    // `omitDeck` is the zero-g escape hatch: no floor bays, no foundation plane, no fill-rate.
    if (!omitDeck) {
      const foundationGeo = own(new THREE.PlaneGeometry(DECK_HALF_SPAN * 2.02, DECK_HALF_SPAN * 2.02));
      const foundation = new THREE.Mesh(foundationGeo, groutMat);
      foundation.name = `arena-stage-foundation-${arenaId}`;
      foundation.rotation.x = -Math.PI / 2;
      foundation.position.y = -2.6;
      foundation.castShadow = false;
      foundation.receiveShadow = true;
      freezeStaticMatrix(foundation);
      deck.add(foundation);
    }

    const builder = omitDeck ? null : ARENA_BUILDERS[arenaId];
    if (builder) {
      builder({
        deck, spec, plateRows, hexPlateRows, steelRows, hdrHotRows, hdrAuxRows,
        lightDefs, propJobs, simpleBox, unitCyl, accentMat, trimMetalMat, spin, slide, pulse, own,
      });
    }

    if (!omitDeck) {
      buildInstancedBlocks(deck, `arena-stage-plates-${arenaId}`, plateGeo, floorMat, plateRows,
        { receiveShadow: true, castShadow: false, colored: true, own });
      buildInstancedBlocks(deck, `arena-stage-hex-plates-${arenaId}`, hexPlateGeo, floorMat, hexPlateRows,
        { receiveShadow: true, castShadow: false, colored: true, own });
      buildInstancedBlocks(deck, `arena-stage-machinery-${arenaId}`, simpleBox, steelMat, steelRows,
        { receiveShadow: true, castShadow: false, colored: true, own });
      buildInstancedBlocks(deck, `arena-stage-hdr-hot-${arenaId}`, simpleBox, hdrHotMat, hdrHotRows,
        { receiveShadow: false, castShadow: false, colored: false, own });
      buildInstancedBlocks(deck, `arena-stage-hdr-aux-${arenaId}`, simpleBox, hdrAuxMat, hdrAuxRows,
        { receiveShadow: false, castShadow: false, colored: false, own });
    }

    // Practical local light pools ride Nocturne's pre-allocated fixed GPU slots — NEVER mint
    // raw THREE.PointLights on the scene, so the scene's light signature stays constant.
    if (nocturne && typeof nocturne.createLight === 'function') {
      for (let i = 0; i < lightDefs.length; i++) {
        const def = lightDefs[i];
        try {
          const light = nocturne.createLight(`arena-stage:${arenaId}:${i}`, 'point', {
            color: def.color,
            intensity: def.intensity,
            range: def.range,
            priority: def.priority ?? 2,
            stationary: true,
          });
          lights.push({ light, def });
        } catch { /* registry full or headless mock: stage geometry & emissives still read */ }
      }
    }

    const isActive = () => !disposed && !opts.signal?.aborted;
    const deckTexReady = loadSharedDeckTexture(opts.loadDeckTexture || null).then((tex) => {
      if (disposed || !tex) return;
      floorMat.map = tex;
      floorMat.needsUpdate = false; // USE_MAP was already 1 via neutralDeckTexture — zero shader recompile!
    });
    const propsReady = loadArenaAuthoredProps({
      parent: deck,
      jobs: propJobs,
      renderer,
      arenaId,
      own,
      isActive,
      loadPart: opts.loadPart,
      cheapMat,
      signal: opts.signal,
    });
    ready = Promise.all([deckTexReady, propsReady]).then(() => undefined);
  }

  if (scene && typeof scene.add === 'function') scene.add(root);

  let clockS = 0;
  const stageSet = {
    root,
    center,
    arenaId,
    spec,
    ready,
    frame(dt, frameOpts = {}) {
      // Accept either frame(dt, { motionReduce, flashReduce, membrane }) or frame(dt, membrane).
      const membrane = frameOpts && typeof frameOpts.toLocal === 'function'
        ? frameOpts
        : (frameOpts && frameOpts.membrane && typeof frameOpts.membrane.toLocal === 'function'
          ? frameOpts.membrane : null);
      const motionReduce = frameOpts?.motionReduce === true;
      const flashReduce = frameOpts?.flashReduce === true;
      const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
      clockS += safeDt;

      for (let i = 0; i < movers.length; i++) {
        const mv = movers[i];
        const rate = motionReduce ? mv.reducedRate : mv.rate;
        if (rate === 0) continue;
        mv.obj.rotation[mv.axis] += rate * safeDt;
      }
      for (let i = 0; i < sliders.length; i++) {
        const sl = sliders[i];
        const span = sl.max - sl.min;
        if (span <= 0) continue;
        const speed = motionReduce ? sl.speed * 0.25 : sl.speed;
        sl.phase = (sl.phase + (speed * safeDt) / span) % 1;
        if (sl.phase < 0) sl.phase += 1;
        sl.obj.position[sl.axis] = sl.min + sl.phase * span;
      }
      for (let i = 0; i < pulsers.length; i++) {
        const p = pulsers[i];
        // flashReduce locks the emission steady at its base level — no rhythmic brightness.
        p.mat.emissiveIntensity = flashReduce
          ? p.base
          : p.base + p.amp * Math.sin(clockS * p.rate + p.phase);
      }

      if (membrane) membrane.toLocal(center, local);
      else { local.x = center.x; local.z = center.z; }
      root.position.set(local.x, 0, local.z);

      for (let i = 0; i < lights.length; i++) {
        const { light, def } = lights[i];
        light.position.set(def.x + local.x, def.y, def.z + local.z);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (root.parent && typeof root.parent.remove === 'function') root.parent.remove(root);
      else if (scene && typeof scene.remove === 'function') scene.remove(root);
      for (let i = 0; i < lights.length; i++) {
        try { lights[i].light.dispose?.(); } catch { /* already unregistered */ }
      }
      lights.length = 0;
      disposeSubtree(root, { extra: resources });
      resources.clear();
      movers.length = 0;
      sliders.length = 0;
      pulsers.length = 0;
      releaseArenaPropResidency(renderer, arenaId);
    },
  };
  return stageSet;
}
