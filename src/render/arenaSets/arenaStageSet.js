// Lit 3D arena stages for the two non-Foundry Swarm rooms. The Foundry has its own authored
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
import { createStaticWorldCells } from '../staticWorldCells.js';

export const ARENA_STAGE_DECK_Y = -62;

// Palettes are hex triples: [deck, trim, accent-emissive]. Architecture notes ride each row so
// the rooms never read as recolors of one another.
export const ARENA_STAGE_SPECS = Object.freeze({
  lagrange_crucible: Object.freeze({
    label: 'Lagrange Rift',
    deck: 0x232a3a, trim: 0x1a2030, accent: 0x59d8e8,
    grout: 0x0d121d,
    architecture: 'slate-cobalt gravity-calibration drydock split by a deep saddle abyss trench, heavy transverse calibration ribs, twin magnetic guide rails, opposed counterweight calibrator arms, sensor masts and radiator banks',
  }),
  cryo_drift: Object.freeze({
    label: 'Cryo Graveyard',
    deck: 0x2a3844, trim: 0x4a3a28, accent: 0x9adfff,
    grout: 0x141b24,
    architecture: 'split four-quadrant thermal deck — two frost-slate coolant quadrants and two amber-iron heat-exchanger quadrants — around an octagonal insulated hub with bladed floor cooling impellers and corner condenser towers',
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
  return markWideReceiver(own(mat), { underlay: true });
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
    // The two inboard indicators cross the 3.2-high anchor beds. Let only
    // the cap of each rib emerge through the bed beneath its glass.
    const capTop = Math.abs(x) === 152 ? 3.7 : 1.4;
    steelRows.push([x, -2.5, 0, centerRib ? 28 : 14, 4.5, 114, centerRib ? 0x384660 : 0x232d40]);
    steelRows.push([x, capTop - .9, 0, centerRib ? 16 : 6, 1.8, 108, 0x4b5d7a]);
    if (Math.abs(x) === 152 || Math.abs(x) === 304) {
      hdrAuxRows.push([x, capTop + .4, 0, 2.6, 0.8, 64]);
    }
  }
  // Twin parallel magnetic saddle guide rails flanking the central trench (z = ±56) with segmented vernier ticks.
  for (const side of [-1, 1]) {
    const rz = side * 56;
    steelRows.push([0, 2.2, rz, 1060, 4.4, 10, 0x2b364c]);
    steelRows.push([0, 5.0, rz, 1040, 1.6, 4.2, 0x526584]);
    // Stepped precision rail stanchions & segmented cyan calibration strips (industrial, not continuous neon bars).
    for (let x = -450; x <= 450; x += 90) {
      // At the anchors, key these shorter posts into the outboard faces
      // of the tall pylon pair so both calibration marks stay visible.
      const postZ = side * (Math.abs(x) === 180 ? 78 : 66);
      steelRows.push([x, 6.5, postZ, 12, 13, 14, 0x1d2536]);
      steelRows.push([x, 13.5, postZ, 14, 2, 16, 0x495b78]);
      hdrAuxRows.push([x, 15.0, postZ, 6, 1.0, 2.4]);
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
      // Quadrant finish: NW (x<0,z>0) and SE (x>0,z<0) read COLD; NE & SW read HOT.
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
    const glass = isCold ? hdrHotRows : hdrAuxRows;
    glass.push([tx, 32.7, tz, 14, 1.8, 14]);
    // Bolted industrial thermal manifold pipe trunks with short recessed sight-glass windows (not flat neon bars!).
    // Local +Z is the trunk's long axis. Each 8-wide band is followed
    // by a 16-wide window along the same run, with a one-unit land.
    const pipeYaw = sx * sz * Math.PI / 4;
    steelRows.push([sx * 115, 2.0, sz * 115, 14, 3.6, 122, darkHex, pipeYaw]);
    for (const u of [-42, 0, 42]) {
      const band = 115 + (u - 7) * Math.SQRT1_2;
      const lens = 115 + (u + 6) * Math.SQRT1_2;
      steelRows.push([sx * band, 3.8, sz * band, 17, 2.4, 8, trimHex, pipeYaw]);
      glass.push([sx * lens, 4.05, sz * lens, 4.2, 0.8, 16, null, pipeYaw]);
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

const ARENA_BUILDERS = Object.freeze({
  // Non-Swarm runs (Gauntlet/practice) keep the shipped deck stage; the Swarm run delegates
  // these two rooms to their open-space sets instead.
  lagrange_crucible: buildLagrangeCrucible,
  cryo_drift: buildCryoDrift,
});

// Secondary HDR fixture tint per arena (pairs with spec.accent for two-tone practical contrast).
const AUX_CORE_HEX = Object.freeze({
  lagrange_crucible: 0x9adfff,
  cryo_drift: 0xff9a38,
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

  let staticRows = null;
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
      const cellBatches = [];
      const solid = { own, cellBatches };
      const core = { own, cellBatches, receiveShadow: false, colored: false };
      buildInstancedBlocks(deck, `arena-stage-plates-${arenaId}`, plateGeo, floorMat, plateRows, solid);
      buildInstancedBlocks(deck, `arena-stage-hex-plates-${arenaId}`, hexPlateGeo, floorMat, hexPlateRows, solid);
      buildInstancedBlocks(deck, `arena-stage-machinery-${arenaId}`, simpleBox, steelMat, steelRows, solid);
      buildInstancedBlocks(deck, `arena-stage-hdr-hot-${arenaId}`, simpleBox, hdrHotMat, hdrHotRows, core);
      buildInstancedBlocks(deck, `arena-stage-hdr-aux-${arenaId}`, simpleBox, hdrAuxMat, hdrAuxRows, core);
      // Poses are local to the lowered deck. Movers and late prop mounts stay independent.
      staticRows = createStaticWorldCells(deck, cellBatches);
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
    applyStaticSectorVisibility(camera) {
      return staticRows?.publish(camera) ?? false;
    },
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
      staticRows = null;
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
