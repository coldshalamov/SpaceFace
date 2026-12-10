// SpaceFace — law-arena machinery + boss dressing (PQ-133.08).
//
// Lagrange Crucible and Cinder Sluice are law arenas (src/systems/lagrangeCrucible.js /
// cinderSluiceArena.js): the room IS the mechanic, and until now its machinery existed only as
// force specs — two wells on invisible pylons, a cone current with no mouth, a shutter line with
// no bar, a crusher with no jaw. This module is the presentation owner for both halves of that
// debt, per docs/visual-assets/VFX_TECHNIQUE_STANDARD.md — real geometry on the field, never a
// camera-facing card:
//
//   ROOM — driven by the `survivalArena:installed`/`released` pair (survivalArena.js). Field
//   anchors get pylon machines or the Mill's toothed grind mouths at their centres; toy specs get shutter bars
//   across a→b, a crusher press working pos→anvil on the authored warning/surge/calm clock, and
//   a current mouth aimed down the cone. All clocks run off elapsed sim time through the same
//   pure helpers the sim uses (shutterPhase / crusherPhase / stepCinderMachinery), so the metal
//   is exactly in phase with the force it owns.
//
//   BOSS — the wave-10 boss of a law arena is a ROLE over the shared dreadnought hull
//   (`bossRole` in the arena module); materializeWaveBatch stamps data.bossDressing with the
//   role id. tidal_engine gets paired counter-rotating tide vanes around the spine; chain_tug
//   gets the aft winch array; manifold_warden its four coolant arms; grid_tyrant a relay-drone
//   ring; the Asteroid Mill's seam_crusher wears the opposed grind wheels and their ore train;
//   the Hive's queen_warden carries the brood clutch and its attendant ring. Same lifecycle
//   contract as forgeRegentCrown.js: lazy bind under mesh.userData.hull, build-in, idle
//   motion, kill release, mesh rebind, prune, done latch.
//
//   AFFIX — swarmElites stamps data.swarmAffix / data.swarmAffix2 on elite and champion
//   hulls (SWARM-06 §6.4); each stamp hangs a small per-trick machine on the spine —
//   a shielded dome, splitter pod twins, a volatile charge, a magnetic claw, a commander
//   mast, hasted fins — so the wave's named tricks are read off the body mid-chaos, not
//   only off the wave banner. Same lifecycle contract again.
//
// PURE RENDER-ONLY PRESENTATION: never mutates sim state; room props never become physics bodies
// (the law-arena toys are deliberately non-solid — a solid port would change the field digests).
// Transform edits stay on position/rotation/scale; shared geometries/materials are tagged
// spacefaceSharedAsset so boundary disposal never frees them. Driven by presentation frame dt
// (0 under freeze — the room holds its pose); motionReduce slows every mover and kills sweeps;
// flashReduce caps emissive pulses to a steady glow.

import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { recordMountedRootForUnreadyScan } from './bloom.js';
import { CRUSHER_CYCLE, crusherPhase, SHUTTER_CYCLE, shutterPhase } from '../data/arenaModuleLibrary.js';
import { CINDER_ARENA_ID, stepCinderMachinery } from '../systems/cinderSluiceArena.js';
import { POWERED_CONVEYOR_RULESET } from '../data/survivalMutators.js';
import { HOSTILE_TRIM } from '../data/palettes.js';
import { LAGRANGE_ARENA_ID } from '../systems/lagrangeCrucible.js';
import { CRYO_ARENA_ID } from '../systems/cryoDriftArena.js';
import { MILL_ARENA_ID, MILL_GRIND_STRENGTH } from '../systems/asteroidMillArena.js';
import { HIVE_ARENA_ID } from '../systems/theHiveArena.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import {
  STORM_ARENA_ID,
  STORM_CONDUCT_RANGE,
  STORM_RELAY_COUNT,
  STORM_RELAY_ORBIT,
  STORM_RELAY_PERIOD,
  buildConductivityGraph,
} from '../systems/stormLatticeArena.js';
import { WORKS_FURNACE_HEAT } from './industrialMaterialFamilies.js';
import { addHazardBand, addWorkLamp, arenaMaterials, machinedBoxGeometry } from './arenaFinish.js';
import { freezeStaticChildMatrices } from './staticChildMatrices.js';

const LAW_ARENA_IDS = new Set([LAGRANGE_ARENA_ID, CINDER_ARENA_ID, CRYO_ARENA_ID, STORM_ARENA_ID, MILL_ARENA_ID, HIVE_ARENA_ID]);
const BOSS_DRESSING_KINDS = new Set([
  'tidal_engine', 'chain_tug', 'manifold_warden', 'grid_tyrant', 'seam_crusher', 'queen_warden',
  'quarry_overseer', 'exchange_enforcer',
]);
const ARENA_CHAMPION_DRESSING = Object.freeze({
  ceres_belt: 'quarry_overseer',
  tethys_hub: 'exchange_enforcer',
});

// Cold polarity for pull machinery (wells, tide vanes); furnace ember for push/heat (repulsor,
// sluice throat, crusher faces). Two hues keep the room readable: cyan drags, orange shoves.
// The brood green is the Hive's own authored hue (broodPresentation.js marker rings).
const TIDE_HEX = 0x59d8e8;
const AMBER_HEX = 0xffb347;
const BROOD_HEX = 0x6cff9a;

// --- choreography (seconds / rad·s⁻¹) ---
const PYLON_SPIN = 0.22;
const PYLON_SPIN_REDUCED = 0.06;
const SHUTTER_SWEEP_PERIOD_S = 6.5;   // matches the authored calm half of the shutter cycle
const JAW_SLAM_FRAC = 0.22;           // first 22% of surge carries the stroke; the rest is hold
const MOUTH_ROLLER_RATE = 2.4;
const MOUTH_ROLLER_RATE_REDUCED = 0.5;
const VANE_RATE = 0.7;
const VANE_RATE_REDUCED = 0.16;
const WINCH_RATE = 0.45;
const WINCH_RATE_REDUCED = 0.12;
const GIMBAL_RATE = 0.5;          // manifold_warden arm tumble
const ORBIT_RATE = 0.4;           // grid_tyrant drone ring
const RELAY_SPARK_RATE = 5.0;     // storm relay beam flicker cadence
const GRIND_RATE = 0.55;          // normal turn for room grinders and seam_crusher wheels
const GRIND_RATE_REDUCED = 0.14;
const BROOD_ORBIT_RATE = 0.4;     // queen_warden attendant ring
const BROOD_ORBIT_RATE_REDUCED = 0.1;
const HIVE_BREATH_RATE = 0.7;     // one hive-heart inhale per wall-growth cadence (~9 s)
const HIVE_SEETHE_RATE = 5.5;     // the hot fields cannot sit still
const SAC_PULSE_RATE = 1.6;       // queen_warden sac bellows cadence (rad·s⁻¹ of the seethe)
const BUILD_S = 0.9;
const RELEASE_S = 0.55;
const RELEASE_FLING_WU = 26;

let _shared = null;
let _millGrindTeeth = null;
let _crusherJaw = null;

// The authored nodes stay in simulation-world coordinates. Move their shared root into
// the same frame as entity meshes, including when the presentation origin rebases.
function placeInRenderFrame(root, origin) {
  if (!root || !origin) return;
  const x = Number.isFinite(origin.x) ? -origin.x : 0;
  const z = Number.isFinite(origin.z) ? -origin.z : 0;
  if (root.position.x !== x || root.position.z !== z) {
    root.position.set(x, 0, z);
    // R4 companion — the freeze pins children's LOCAL matrices; the vendored per-frame walk
    // force-propagates a moved root either way, but an EXPLICIT world read under the stock
    // engine (node-side tests and probes resolve three to r186, whose updateWorldMatrix
    // gates on matrixWorldNeedsUpdate) would hand a frozen child the pre-rebase world.
    // Rebase rewrites are rare, so dirtying the whole subtree costs nothing.
    root.traverse((node) => { node.matrixWorldNeedsUpdate = true; });
  }
}

// R4 — every mover/tick/drum below writes transforms on its captured nodes each frame; every
// OTHER node a builder composes is posed once and never touched again. markAnimated stamps the
// freeze tool's own exclusion flag (shouldFreezeStaticChild reads userData.animated), so the
// per-install freeze pass can pin every static child's local matrix without pinning a part a
// mover still drives. Builders tag at the mover/tick/drum definition — the one place the full
// write set is named.
function markAnimated(...nodes) {
  for (const node of nodes) {
    if (node) (node.userData || (node.userData = {})).animated = true;
  }
}

function buildRadialFinGeometry(boxGeo) {
  // Four cantilevered industrial emitter/arc-horn fins in XY (zero closed ring).
  const pieces = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const arm = boxGeo.clone().scale(0.56, 0.16, 0.14).translate(0.76, 0, 0).rotateZ(a);
    const tip = boxGeo.clone().scale(0.18, 0.28, 0.20).translate(1.02, 0, 0).rotateZ(a);
    pieces.push(arm, tip);
  }
  const merged = mergeCompatibleGeometries(pieces);
  for (const p of pieces) p.dispose();
  merged.name = 'sf-law-radial-fins';
  return merged;
}

function buildVeinRootGeometry(boxGeo) {
  // Six splayed organic chitinous root veins radiating outward in XY (zero closed ring).
  const pieces = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.16;
    const len = i % 2 === 0 ? 0.68 : 0.52;
    const root = boxGeo.clone().scale(len, 0.11, 0.08).translate(0.56 + len * 0.42, 0, 0).rotateZ(a);
    const fork = boxGeo.clone().scale(0.28, 0.07, 0.06).translate(0.92, 0.10, 0).rotateZ(a + 0.22);
    pieces.push(root, fork);
  }
  const merged = mergeCompatibleGeometries(pieces);
  for (const p of pieces) p.dispose();
  merged.name = 'sf-law-vein-roots';
  return merged;
}

function buildCurbPadGeometry(boxGeo) {
  // Eight discrete perimeter armored curb bumpers with open gaps (never a closed ring).
  const pieces = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pad = boxGeo.clone().scale(0.14, 0.34, 0.11).translate(0.98, 0, 0).rotateZ(a);
    pieces.push(pad);
  }
  const merged = mergeCompatibleGeometries(pieces);
  for (const p of pieces) p.dispose();
  merged.name = 'sf-law-curb-pads';
  return merged;
}

function sharedAssets() {
  if (_shared) return _shared;
  // X1 style bible §3: arena machinery wears the same three-value, chamfered, manufactured
  // finish as a Forge hull. One machined unit box replaces the sharp primitive, so every
  // existing `scale.set(w, h, d)` keeps its datum and the silhouette gains a chamfer for free.
  const boxGeo = machinedBoxGeometry();
  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 20);
  const radialFinGeo = buildRadialFinGeometry(boxGeo);
  const veinRootGeo = buildVeinRootGeometry(boxGeo);
  const curbPadGeo = buildCurbPadGeometry(boxGeo);
  const finish = arenaMaterials();
  const darkMat = finish.dark;
  const metalMat = finish.mid;
  const plateMat = finish.light;
  const paintMat = finish.paint;
  const hazardMat = finish.hazard;
  const lampMat = finish.lamp;
  const chitinMat = new THREE.MeshStandardMaterial({
    color: 0x1e2618,
    metalness: 0.22,
    roughness: 0.78,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0x1d1008,
    emissive: new THREE.Color(WORKS_FURNACE_HEAT.emberHex),
    emissiveIntensity: WORKS_FURNACE_HEAT.darkIntensity,
    metalness: 0.4, roughness: 0.5,
  });
  const vaneMat = new THREE.MeshStandardMaterial({
    color: 0x485766, metalness: 0.62, roughness: 0.64,
  });
  const tideMat = new THREE.MeshStandardMaterial({
    color: 0x0a1418,
    emissive: new THREE.Color(TIDE_HEX),
    emissiveIntensity: 0.08,
    metalness: 0.35, roughness: 0.55,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0x181008,
    emissive: new THREE.Color(AMBER_HEX),
    emissiveIntensity: 0.08,
    metalness: 0.4, roughness: 0.5,
  });
  const broodMat = new THREE.MeshStandardMaterial({
    color: 0x0c1a10,
    emissive: new THREE.Color(BROOD_HEX),
    emissiveIntensity: 0.08,
    metalness: 0.25, roughness: 0.62,
  });
  for (const m of [chitinMat, emberMat, vaneMat, tideMat, amberMat, broodMat]) {
    m.customProgramCacheKey = () => '';
  }
  for (const res of [cylGeo, radialFinGeo, veinRootGeo, curbPadGeo, chitinMat, emberMat, vaneMat, tideMat, amberMat, broodMat]) {
    res.userData.spacefaceSharedAsset = true;
  }
  _shared = {
    boxGeo, cylGeo, radialFinGeo, veinRootGeo, curbPadGeo,
    darkMat, metalMat, plateMat, paintMat, hazardMat, lampMat, chitinMat,
    emberMat, vaneMat, tideMat, amberMat, broodMat,
  };
  return _shared;
}

function mesh(geo, mat, name) {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.userData.spacefaceSharedAsset = true;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

// The teeth travel with the jaw and share its material and draw. Dimensions are in the unit
// box's space; buildCrusherPress scales the finished mesh to the existing face dimensions.
function crusherJawGeometry(boxGeo) {
  if (_crusherJaw) return _crusherJaw;
  const pieces = [boxGeo.clone()];
  for (const z of [-0.36, -0.12, 0.12, 0.36]) {
    pieces.push(boxGeo.clone().scale(0.38, 0.58, 0.095).translate(0.62, 0.02, z));
  }
  _crusherJaw = mergeCompatibleGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  _crusherJaw.userData.spacefaceSharedAsset = true;
  _crusherJaw.name = 'sf-law-crusher-jaw';
  return _crusherJaw;
}

/**
 * Animated emissive parts get their OWN material instance (the module's shared seam materials are
 * written by several movers every frame — a shared instance would flicker to whoever ran last).
 * The clone is pushed into `sink` and disposed when the owning install/dressing is released;
 * the shared-asset tag is stripped so ordinary disposal paths may free it too.
 */
function cloneEmissive(mat, sink) {
  const clone = cloneMaterialPreservingShaderHooks(mat);
  if (clone.userData) delete clone.userData.spacefaceSharedAsset;
  if (Array.isArray(sink)) sink.push(clone);
  return clone;
}

// ---------------------------------------------------------------------------
// Room props. Every builder returns { root, mover } — mover is an optional per-frame callback
// (elapsedS, dt, reduced, calmFlash) — so updateRoom() is a flat loop over registered parts.
// ---------------------------------------------------------------------------

/** Pylon machine anchoring a well/repulsor centre. Well pulls cold, repulsor shoves hot. */
function buildFieldAnchor(field, sink) {
  const shared = sharedAssets();
  const hot = field && field.kind === 'repulsor';
  const seam = cloneEmissive(hot ? shared.emberMat : shared.tideMat, sink);
  const root = new THREE.Group();
  root.name = 'law_pylon';
  root.position.set(field.center.x, 0, field.center.z);

  // Tripod skirt + stacked drums: a heavy machine that owns the well, not a waypoint marker.
  const base = mesh(shared.boxGeo, shared.darkMat, 'law_pylon_base');
  base.scale.set(44, 6, 44);
  base.position.y = 3;
  root.add(base);
  // X1 finish: a safety band and a work lamp give the base a working-machine read at the
  // chase camera. Two draws, shared materials, no per-frame cost.
  addHazardBand(root, { width: 38, height: 1.1, depth: 1.2, y: 4.2, z: 22.1 });
  addWorkLamp(root, { width: 6, height: 1.2, depth: 1.2, y: 7.4, z: 22.1 });
  const collar = new THREE.Group();
  collar.name = 'law_pylon_collar';
  for (let i = 0; i < 3; i++) {
    const drum = mesh(shared.cylGeo, i === 1 ? shared.metalMat : shared.darkMat, 'law_pylon_drum');
    const r = 17 - i * 4.5;
    drum.scale.set(r, 7, r);
    drum.position.y = 6 + i * 8.5;
    collar.add(drum);
  }
  root.add(collar);
  const ring = mesh(shared.radialFinGeo, seam, 'law_pylon_seam');
  ring.rotation.x = Math.PI / 2; // emitter vanes -> XZ (zero closed ring)
  ring.scale.setScalar(18);
  ring.position.y = 36;
  root.add(ring);
  const vane = mesh(shared.boxGeo, seam, 'law_pylon_vane');
  vane.scale.set(46, 2.4, 4);
  vane.position.y = 46;
  collar.add(vane);
  markAnimated(collar, ring); // mover spins the collar stack and the seam ring
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse) {
      collar.rotation.y += (reduced ? PYLON_SPIN_REDUCED : PYLON_SPIN) * dt;
      ring.rotation.z -= (reduced ? PYLON_SPIN_REDUCED : PYLON_SPIN) * 0.6 * dt;
      seam.emissiveIntensity = calmFlash ? 0.85 : (hot ? 1.15 : 0.95) + pulse * 0.4;
    },
  };
}

/** Shutter bar spanning a→b: a dark beam that cuts the lane, with a cutter block sweeping it. */
function buildShutterBar(toy, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  const ax = toy.a.x, az = toy.a.z, bx = toy.b.x, bz = toy.b.z;
  const len = Math.max(8, Math.hypot(bx - ax, bz - az));
  const cx = (ax + bx) / 2, cz = (az + bz) / 2;
  const root = new THREE.Group();
  root.name = 'law_shutter';
  root.position.set(cx, 0, cz);
  root.rotation.y = -Math.atan2(bz - az, bx - ax); // local +X runs a->b

  const beam = mesh(shared.boxGeo, shared.darkMat, 'law_shutter_beam');
  beam.scale.set(len, 4.5, 7);
  beam.position.y = 5;
  root.add(beam);
  const lip = mesh(shared.boxGeo, seam, 'law_shutter_edge');
  lip.scale.set(len, 0.9, 1.6);
  lip.position.set(0, 7.6, 0);
  root.add(lip);
  for (const side of [-1, 1]) {
    const post = mesh(shared.boxGeo, shared.metalMat, 'law_shutter_post');
    post.scale.set(9, 16, 12);
    post.position.set(side * (len / 2), 6, 0);
    root.add(post);
    addHazardBand(root, {
      width: 9, height: 1.4, depth: 1.2, x: side * (len / 2), y: 7, z: 6.1,
    });
    addWorkLamp(root, {
      width: 3.2, height: 1, depth: 1, x: side * (len / 2), y: 13, z: 6.1,
    });
  }
  const cutter = mesh(shared.boxGeo, seam, 'law_shutter_cutter');
  cutter.scale.set(10, 7.5, 9.5);
  cutter.position.y = 5;
  root.add(cutter);
  markAnimated(cutter); // mover sweeps the cutter along the beam
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash) {
      // The law shutter never travels (non-solid cut line) — the cutter block sweeps the beam
      // on the authored shutter cycle so the edge reads as a working machine, not scenery.
      const clock = shutterPhase(toy, elapsed);
      const cyc = toy.cycle || SHUTTER_CYCLE;
      const period = Math.max(0.001, cyc.warningS + cyc.surgeS + cyc.calmS);
      const t = reduced ? 0.25 : (elapsed % period) / period;
      cutter.position.x = -len / 2 + 8 + (len - 16) * t;
      const hot = clock.phase === 'surge' ? 1.3 : clock.phase === 'warning' ? 0.9 : 0.55;
      seam.emissiveIntensity = calmFlash ? Math.min(hot, 0.85) : hot;
    },
  };
}

/** Crusher press: jaw plate slams pos→anvil on the authored warning/surge/calm clock. */
function buildCrusherPress(toy, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  const root = new THREE.Group();
  root.name = 'law_crusher';
  const px = toy.pos.x, pz = toy.pos.z;
  const dir = toy.dir && Number.isFinite(toy.dir.x) ? toy.dir : { x: 1, z: 0 };
  const yaw = -Math.atan2(dir.z, dir.x); // local +X runs jaw->anvil
  const anvil = toy.anvil || { x: px + dir.x * 30, z: pz + dir.z * 30 };
  const stroke = Math.max(6, Math.hypot(anvil.x - px, anvil.z - pz));
  root.position.set(px, 0, pz);
  root.rotation.y = yaw;

  // Guide rails the jaw rides, plus the anvil block it kills against.
  for (const side of [-1, 1]) {
    const rail = mesh(shared.boxGeo, shared.metalMat, 'law_crusher_rail');
    rail.scale.set(stroke + 26, 3.5, 3.5);
    rail.position.set(stroke / 2 + 8, 4, side * 16);
    root.add(rail);
  }
  const anvilBlock = mesh(shared.boxGeo, shared.darkMat, 'law_crusher_anvil');
  anvilBlock.scale.set(10, 18, 44);
  anvilBlock.position.set(stroke + 8, 7, 0);
  root.add(anvilBlock);
  addHazardBand(root, {
    width: 1.2, height: 40, depth: 1.6, x: stroke + 2.8, y: 8, z: 0, rotationY: Math.PI / 2,
  });
  addWorkLamp(root, { width: 2.4, height: 1.2, depth: 3, x: stroke + 8, y: 16.4, z: 0 });
  const jaw = new THREE.Group();
  jaw.name = 'law_crusher_jaw';
  const face = mesh(crusherJawGeometry(shared.boxGeo), shared.plateMat, 'law_crusher_face');
  face.scale.set(8, 16, 40);
  face.position.y = 7;
  jaw.add(face);
  const seamMesh = mesh(shared.boxGeo, seam, 'law_crusher_seam');
  seamMesh.scale.set(1.4, 12, 34);
  seamMesh.position.set(4.6, 7, 0);
  jaw.add(seamMesh);
  for (const side of [-1, 1]) {
    const ram = mesh(shared.cylGeo, shared.metalMat, 'law_crusher_ram');
    ram.rotation.z = Math.PI / 2; // cylinder axis -> local X
    ram.scale.set(3, 26, 3);
    ram.position.set(-14, 7, side * 12);
    jaw.add(ram);
  }
  root.add(jaw);
  markAnimated(jaw); // mover slams the jaw along the stroke (face/seam/rams ride inside)
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash) {
      // crusherPhase returns { phase, strength, remainingS } — phase progress derives from the
      // authored cycle (toy.cycle or CRUSHER_CYCLE) minus what remains.
      const clock = crusherPhase(toy, elapsed);
      const cyc = toy.cycle || CRUSHER_CYCLE;
      let travel;
      if (clock.phase === 'surge') {
        const progressed = Math.max(0, cyc.surgeS - clock.remainingS) / Math.max(0.001, cyc.surgeS);
        travel = Math.min(1, progressed / JAW_SLAM_FRAC);
      } else if (clock.phase === 'calm') {
        travel = Math.max(0, Math.min(1, clock.remainingS / Math.max(0.001, cyc.calmS)));
      } else {
        travel = 0; // warning: cocked open, seam climbing
      }
      jaw.position.x = travel * stroke;
      seam.emissiveIntensity = calmFlash
        ? 0.8
        : clock.phase === 'warning'
          ? 0.4 + 0.8 * Math.max(0, Math.min(1, 1 - clock.remainingS / Math.max(0.001, cyc.warningS)))
          : clock.phase === 'surge' ? 1.35 : 0.5;
    },
  };
}

/** Current mouth: the gate the cone current pours from — two baffles + a driven roller. */
function buildCurrentMouth(toy, isCinder, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  const root = new THREE.Group();
  root.name = 'law_current_mouth';
  const dir = toy.dir && Number.isFinite(toy.dir.x) ? toy.dir : { x: 1, z: 0 };
  root.position.set(toy.center.x, 0, toy.center.z);
  root.rotation.y = -Math.atan2(dir.z, dir.x); // local +X points downstream

  // Flume: two angled baffle plates forming a throat that opens downstream.
  for (const side of [-1, 1]) {
    const baffle = mesh(shared.boxGeo, shared.darkMat, 'law_mouth_baffle');
    baffle.scale.set(46, 9, 5);
    baffle.position.set(-6, 5.5, side * 17);
    baffle.rotation.y = side * 0.30; // flare outward toward +X
    root.add(baffle);
  }
  const sill = mesh(shared.boxGeo, shared.metalMat, 'law_mouth_sill');
  sill.scale.set(30, 3, 34);
  sill.position.set(-10, 1.5, 0);
  root.add(sill);
  addHazardBand(root, { width: 26, height: 0.8, depth: 1, x: -10, y: 2.4, z: 17.1 });
  addWorkLamp(root, { width: 4, height: 0.9, depth: 1, x: -10, y: 2.4, z: -17.1 });
  const throat = mesh(shared.boxGeo, seam, 'law_mouth_throat');
  throat.scale.set(2.2, 4.5, 26);
  throat.position.set(-14, 5, 0);
  root.add(throat);
  const roller = mesh(shared.cylGeo, shared.metalMat, 'law_mouth_roller');
  roller.rotation.x = Math.PI / 2; // cylinder axis -> local Z (across the throat)
  roller.scale.set(4.5, 26, 4.5);
  roller.position.set(-14, 9.5, 0);
  root.add(roller);
  markAnimated(roller); // mover drives the throat roller
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash) {
      // Cinder's machinery cycle IS the law clock; lagrange's little current toys run steady.
      const clock = isCinder ? stepCinderMachinery(elapsed) : { phase: 'surge', strength: 1 };
      const driving = clock.strength > 0;
      roller.rotation.y += (reduced ? MOUTH_ROLLER_RATE_REDUCED : MOUTH_ROLLER_RATE)
        * (driving ? 1 : 0.15) * dt;
      seam.emissiveIntensity = calmFlash
        ? 0.8
        : clock.phase === 'surge' ? 1.3 : clock.phase === 'warning' ? 0.7 : 0.35;
    },
  };
}

function millGrindTeethGeometry(boxGeo) {
  if (_millGrindTeeth) return _millGrindTeeth;
  const teeth = [];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    teeth.push(boxGeo.clone()
      .scale(2.6, 3.6, 1.8)
      .rotateY(-angle)
      .translate(Math.cos(angle) * 7.5, 0, Math.sin(angle) * 7.5));
  }
  // A wheel submits its rim as one mesh and reuses it across installs.
  _millGrindTeeth = mergeCompatibleGeometries(teeth);
  _millGrindTeeth.userData.spacefaceSharedAsset = true;
  return _millGrindTeeth;
}

/** The Mill's toothed wheels feed the throat in the direction of the installed cone. */
function buildGrindMouth(field, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  const root = new THREE.Group();
  root.name = 'mill_grind_mouth';
  const dir = field.dir ?? { x: 1, z: 0 };
  root.position.set(field.center.x, 0, field.center.z);
  root.rotation.y = -Math.atan2(dir.z, dir.x); // local +X points downstream

  const sill = mesh(shared.boxGeo, shared.metalMat, 'mill_grind_sill');
  sill.scale.set(34, 3.5, 40);
  sill.position.set(-8, 1.75, 0);
  root.add(sill);

  const wheels = [];
  const teethGeo = millGrindTeethGeometry(shared.boxGeo);
  for (const side of [-1, 1]) {
    const cheek = mesh(shared.boxGeo, shared.darkMat, 'mill_grind_cheek');
    cheek.scale.set(40, 10, 6);
    cheek.position.set(-4, 6, side * 22);
    cheek.rotation.y = side * 0.26;
    root.add(cheek);
    addHazardBand(root, { width: 30, height: 0.9, depth: 1.1, x: -4, y: 11.4, z: side * 22.4 });
    addWorkLamp(root, { width: 3.6, height: 1, depth: 1, x: -20, y: 7.5, z: side * 24.4 });

    const wheel = new THREE.Group();
    wheel.name = 'mill_grind_wheel';
    wheel.position.set(-6, 10.5, side * 9.5);
    const disc = mesh(shared.cylGeo, shared.metalMat, 'mill_grind_disc');
    disc.scale.set(7.5, 3.2, 7.5);
    wheel.add(disc, mesh(teethGeo, shared.plateMat, 'mill_grind_teeth'));
    root.add(wheel);
    wheels.push(wheel);
  }

  const throat = mesh(shared.boxGeo, seam, 'mill_grind_throat');
  throat.scale.set(2.4, 5, 30);
  throat.position.set(-16, 6, 0);
  root.add(throat);
  const grindStrength = Math.abs(field.strength) / MILL_GRIND_STRENGTH;
  markAnimated(...wheels); // mover counter-turns the two grind wheels (discs/teeth ride inside)
  return {
    root,
    mover(_elapsed, dt, reduced, calmFlash, pulse) {
      const step = (reduced ? GRIND_RATE_REDUCED : GRIND_RATE) * grindStrength * dt;
      wheels[0].rotation.y += step;
      wheels[1].rotation.y -= step;
      seam.emissiveIntensity = calmFlash ? 0.8 : 0.55 + pulse * 0.45;
    },
  };
}

// ---------------------------------------------------------------------------
// The Hive's living anchor — where the other law rooms stand machines, this one grows an organ.
// ---------------------------------------------------------------------------

/**
 * Hive heart: the breath made visible. A brood-green pod clutch on a flesh mound that inhales
 * on the room's own cadence, so the pull reads as something alive rather than a waypoint marker.
 * Hot fields (the seething heart chamber, the queen's repulsor berm) ripen to ember — same
 * drags-cold/shoves-hot read as every pylon — and the pheromone cone is a smaller vent on the
 * lane. No hazard bands or work lamps here: those are industrial tells, and this room is alive.
 */
function buildHiveHeart(field, sink) {
  const shared = sharedAssets();
  const hot = field && field.kind === 'repulsor';
  const vent = field && field.kind === 'cone';
  const seam = cloneEmissive(hot ? shared.emberMat : shared.broodMat, sink);
  const scale = vent ? 0.55 : 1;
  const root = new THREE.Group();
  root.name = 'hive_heart';
  root.position.set(field.center.x, 0, field.center.z);
  if (vent) {
    const dir = field.dir ?? { x: 1, z: 0 };
    root.rotation.y = -Math.atan2(dir.z, dir.x); // local +X runs with the current
  }

  // Flesh mound: dark organic chitinous base drums — never shiny chrome metal.
  for (let i = 0; i < 3; i++) {
    const drum = mesh(shared.cylGeo, i === 1 ? shared.chitinMat : shared.darkMat, 'hive_heart_flesh');
    const r = (24 - i * 6.5) * scale;
    drum.scale.set(r, 4.5 * scale, r);
    drum.position.y = (2.6 + i * 4.2) * scale;
    root.add(drum);
  }

  // The pod clutch: organ pods on a slow collar — the room's heart, breathing.
  const collar = new THREE.Group();
  collar.name = 'hive_heart_collar';
  collar.position.y = 14 * scale;
  const pods = [];
  for (let i = 0; i < 3; i++) {
    const pod = mesh(shared.cylGeo, seam, 'hive_heart_pod');
    pod.scale.set(6.5 * scale, 11 * scale, 6.5 * scale);
    const angle = (i / 3) * Math.PI * 2;
    pod.position.set(Math.cos(angle) * 9 * scale, 5 * scale, Math.sin(angle) * 9 * scale);
    pod.rotation.z = 0.18 * Math.cos(angle);
    pod.rotation.x = 0.18 * Math.sin(angle);
    collar.add(pod);
    pods.push(pod);
  }
  root.add(collar);

  // Splayed chitinous root veins on the floor: radiating organic reach, zero closed ring.
  const vein = mesh(shared.veinRootGeo, seam, 'hive_heart_vein');
  vein.rotation.x = Math.PI / 2; // splayed roots -> XZ
  vein.scale.setScalar(20 * scale);
  vein.position.y = 1.5 * scale;
  root.add(vein);
  markAnimated(collar, ...pods); // mover orbits the collar and swells the pods
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse, simNow) {
      // The inhale: pods swell on the breath rate; hot fields shiver — they cannot sit still.
      const rate = hot ? HIVE_SEETHE_RATE : HIVE_BREATH_RATE;
      const swell = reduced ? 0 : Math.sin(simNow * rate) * (hot ? 0.08 : 0.15);
      for (let i = 0; i < pods.length; i++) {
        pods[i].scale.y = (11 + 11 * swell) * scale;
      }
      collar.rotation.y += (reduced ? BROOD_ORBIT_RATE_REDUCED : BROOD_ORBIT_RATE) * 0.25 * dt;
      seam.emissiveIntensity = calmFlash ? 0.8 : (hot ? 1.15 : 0.95) + pulse * 0.4;
    },
  };
}

// ---------------------------------------------------------------------------
// PQ-133.09 — Cryo Drift + Storm Lattice room machinery.
// ---------------------------------------------------------------------------

/** Cryo coolant tank / heat manifold — the portable pockets the quadrant law reads. */
function buildCryoProp(pos, isHeat, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(isHeat ? shared.emberMat : shared.tideMat, sink);
  const root = new THREE.Group();
  root.name = isHeat ? 'cryo_manifold' : 'cryo_tank';
  root.position.set(pos.x, 0, pos.z);
  const cradle = mesh(shared.boxGeo, shared.darkMat, 'cryo_prop_cradle');
  cradle.scale.set(40, 4, 26);
  cradle.position.y = 2;
  root.add(cradle);
  if (isHeat) {
    // Heat manifold: a vertical vent stack — fins climbing out of the bay.
    const stack = new THREE.Group();
    stack.name = 'cryo_manifold_stack';
    for (let i = 0; i < 4; i++) {
      const fin = mesh(shared.boxGeo, i % 2 ? shared.metalMat : shared.darkMat, 'cryo_manifold_fin');
      fin.scale.set(26 - i * 4, 3.2, 20 - i * 3);
      fin.position.y = 6 + i * 5;
      fin.rotation.y = i * 0.35;
      stack.add(fin);
    }
    root.add(stack);
    const glow = mesh(shared.boxGeo, seam, 'cryo_manifold_glow');
    glow.scale.set(2, 26, 2);
    glow.position.y = 15;
    root.add(glow);
    markAnimated(stack); // mover turns the fin stack
    return {
      root,
      mover(elapsed, dt, reduced, calmFlash, pulse, simNow) {
        stack.rotation.y += (reduced ? 0.05 : 0.18) * dt;
        seam.emissiveIntensity = calmFlash ? 0.85 : 1.0 + pulse * 0.5;
      },
    };
  }
  // Coolant tank: a horizontal drum on the cradle with a slow-turning vent collar.
  const drum = mesh(shared.cylGeo, shared.metalMat, 'cryo_tank_drum');
  drum.rotation.z = Math.PI / 2; // axis -> X
  drum.scale.set(11, 34, 11);
  drum.position.y = 13;
  root.add(drum);
  for (const side of [-1, 1]) {
    const cap = mesh(shared.cylGeo, shared.darkMat, 'cryo_tank_cap');
    cap.rotation.z = Math.PI / 2;
    cap.scale.set(12.5, 3, 12.5);
    cap.position.set(side * 18, 13, 0);
    root.add(cap);
  }
  const collar = mesh(shared.radialFinGeo, seam, 'cryo_tank_collar');
  collar.rotation.y = Math.PI / 2; // radial pressure fins in YZ (zero closed ring)
  collar.scale.setScalar(13);
  collar.position.set(0, 13, 0);
  root.add(collar);
  markAnimated(collar); // mover turns the vent collar
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse) {
      collar.rotation.x += (reduced ? 0.05 : 0.2) * dt;
      seam.emissiveIntensity = calmFlash ? 0.8 : 0.9 + pulse * 0.4;
    },
  };
}

/** Bank plate: a tilted banked deck the wave can kick — pos + normal + halfWidth. */
function buildBankPlate(toy, sink) {
  const shared = sharedAssets();
  const isHeat = toy.id === 'heat_plate';
  const seam = cloneEmissive(isHeat ? shared.emberMat : shared.tideMat, sink);
  const root = new THREE.Group();
  root.name = `law_plate_${toy.id}`;
  root.position.set(toy.pos.x, 0, toy.pos.z);
  const n = toy.normal && Number.isFinite(toy.normal.x) ? toy.normal : { x: 0, z: 1 };
  root.rotation.y = -Math.atan2(n.z, n.x); // local +X faces the incoming body
  const half = Math.max(6, Number.isFinite(toy.halfWidth) ? toy.halfWidth : 28);

  // The deck and every trim piece ride one leaned frame, so the working face keeps a
  // coplanar, manufactured read at the gameplay camera. Local +X is the working face.
  const deck = new THREE.Group();
  deck.name = 'law_plate_deck';
  deck.position.set(0, 9, 0);
  deck.rotation.z = -0.42; // leaned back, like a banked wall
  root.add(deck);

  // 1 — the light bank surface (the light primary value).
  const plate = mesh(shared.boxGeo, shared.plateMat, 'law_plate_face');
  plate.scale.set(2.5, 16, half * 2);
  deck.add(plate);

  // 2 — one dark recessed channel through the face: the top view keeps a real dark share
  // instead of collapsing to one light value.
  const channel = mesh(shared.boxGeo, shared.darkMat, 'law_plate_channel');
  channel.scale.set(1.6, 8.4, half * 1.5);
  channel.position.set(0.5, 0, 0);
  deck.add(channel);

  // The room hue reads as a thin powered seam inside the channel (lit point 1 of 2).
  const edge = mesh(shared.boxGeo, seam, 'law_plate_edge');
  edge.scale.set(1.0, 1.1, half * 1.2);
  edge.position.set(1.32, 0, 0);
  deck.add(edge);

  // 3 — two mid-value clamp rails across the deck. They overhang the ends like real
  // hold-downs, so the silhouette reads as a clamped slab, not a card.
  for (const y of [-5.3, 5.3]) {
    const rail = mesh(shared.boxGeo, shared.metalMat, 'law_plate_clamp_rail');
    rail.scale.set(0.9, 1.5, half * 2 + 6);
    rail.position.set(1.55, y, 0);
    deck.add(rail);
  }

  // 4 — one hazard band, only on the working edge (never wrapped onto the deck).
  addHazardBand(deck, {
    width: half * 1.8, height: 1.3, depth: 0.6, x: 1.55, y: -7.0, z: 0, rotationY: Math.PI / 2,
  });

  // 5 — lamp housing at the TOP edge with the lamp proud of it (lit point 2 of 2). The
  // housing straddles the lip so it survives the 60° chase view instead of sitting in the
  // plate's shadow at the base.
  const housing = mesh(shared.boxGeo, shared.metalMat, 'law_plate_lamp_housing');
  housing.scale.set(4.6, 2.2, half * 1.6);
  housing.position.set(0.2, 8.3, 0);
  deck.add(housing);
  const lamp = mesh(shared.boxGeo, shared.lampMat, 'law_plate_lamp');
  lamp.scale.set(1.4, 1.2, half * 1.5);
  lamp.position.set(2.55, 8.3, 0);
  deck.add(lamp);

  // 6 — foundation skirt: the plate is welded to the floor, not floating.
  const foot = mesh(shared.boxGeo, shared.darkMat, 'law_plate_foot');
  foot.scale.set(14, 3, half * 2 + 8);
  foot.position.set(-4, 1.5, 0);
  root.add(foot);

  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse) {
      seam.emissiveIntensity = calmFlash ? 0.7 : 0.55 + pulse * 0.35;
    },
  };
}

/**
 * Cryo quadrant frame: the thermal map is world-axis-aligned through `at` (cryoQuadrantKey),
 * so the room's law is drawn as two crossing rails plus a corner post per quadrant tinted by
 * the phase's thermal map, and the insulated island as a squat drum skirt at the centre.
 */
function buildCryoRoomFrame(roomSpec, sink) {
  const shared = sharedAssets();
  const root = new THREE.Group();
  root.name = 'cryo_frame';
  const at = roomSpec.at || { x: 0, z: 0 };
  const fieldR = Math.max(60, Number.isFinite(roomSpec.fieldRadius) ? roomSpec.fieldRadius : 420);
  root.position.set(at.x, 0, at.z);
  const parts = { root };

  for (const yaw of [0, Math.PI / 2]) {
    const rail = mesh(shared.boxGeo, shared.darkMat, 'cryo_frame_rail');
    rail.scale.set(fieldR * 2, 1.6, 2.6);
    rail.position.y = 0.8;
    rail.rotation.y = yaw;
    root.add(rail);
  }

  // Insulated island pad: dark gunmetal thermal hub with discrete armored perimeter curb blocks (zero ring!).
  const islandR = Number.isFinite(roomSpec.islandRadius) ? roomSpec.islandRadius : 48;
  const island = mesh(shared.cylGeo, shared.darkMat, 'cryo_island');
  island.scale.set(islandR, 4, islandR);
  island.position.y = 2;
  root.add(island);
  const islandRim = mesh(shared.curbPadGeo, shared.metalMat, 'cryo_island_rim');
  islandRim.rotation.x = Math.PI / 2;
  islandRim.scale.setScalar(islandR);
  islandRim.position.y = 4.4;
  root.add(islandRim);

  // One corner post per quadrant, emissive-tinted by the authored thermal map.
  const posts = [];
  const thermal = roomSpec.thermal || {};
  const keys = ['nw', 'ne', 'sw', 'se'];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    // cryoQuadrantKey puts nw/ne at +z. That is player north — the top of the flight view.
    const sx = key === 'ne' || key === 'se' ? 1 : -1;
    const sz = key === 'nw' || key === 'ne' ? 1 : -1;
    const post = new THREE.Group();
    post.name = `cryo_post_${key}`;
    post.position.set(sx * fieldR * 0.5, 0, sz * fieldR * 0.5);
    const mast = mesh(shared.boxGeo, shared.darkMat, 'cryo_post_mast');
    mast.scale.set(7, 30, 7);
    mast.position.y = 15;
    post.add(mast);
    const lampMat = cloneEmissive(
      thermal[key] === 'hot' ? shared.emberMat : shared.tideMat, sink);
    const lamp = mesh(shared.cylGeo, lampMat, 'cryo_post_lamp');
    lamp.scale.set(4, 3, 4);
    lamp.position.y = 32;
    post.add(lamp);
    root.add(post);
    posts.push({ post, lampMat, hot: thermal[key] === 'hot' });
  }
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse, simNow) {
      for (let i = 0; i < posts.length; i++) {
        const entry = posts[i];
        entry.lampMat.emissiveIntensity = calmFlash
          ? 0.75
          : (entry.hot ? 1.1 : 0.85) + (reduced ? 0 : pulse * 0.4);
      }
    },
  };
}

/** Storm conductor pylon: mast + coil ring — a node of the conductivity graph. */
function buildStormPylon(node, index, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.tideMat, sink);
  const root = new THREE.Group();
  root.name = `storm_pylon_${node.id || index}`;
  root.position.set(node.pos.x, 0, node.pos.z);
  const foot = mesh(shared.cylGeo, shared.darkMat, 'storm_pylon_foot');
  foot.scale.set(16, 4, 16);
  foot.position.y = 2;
  root.add(foot);
  const mast = mesh(shared.cylGeo, shared.vaneMat, 'storm_pylon_mast');
  mast.scale.set(4.5, 44, 4.5);
  mast.position.y = 24;
  root.add(mast);
  const coil = mesh(shared.radialFinGeo, seam, 'storm_pylon_coil');
  coil.rotation.x = Math.PI / 2;
  coil.scale.setScalar(11);
  coil.position.y = 46;
  root.add(coil);
  const crown = mesh(shared.cylGeo, shared.plateMat, 'storm_pylon_crown');
  crown.scale.set(7, 4, 7);
  crown.position.y = 50;
  root.add(crown);
  const phase = index * 0.7;
  markAnimated(coil); // mover spins the conductor coil
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse, simNow) {
      coil.rotation.z += (reduced ? 0.06 : 0.3) * dt;
      seam.emissiveIntensity = calmFlash
        ? 0.7
        : 0.7 + (reduced ? 0 : 0.45 * Math.max(0, Math.sin(simNow * 2.2 + phase)));
    },
  };
}

/**
 * Storm relay: a buoy that rides the same orbit the sim computes. The pose math mirrors
 * `orbitNodePose` (combat/orbitNodes.js) term-for-term on the authored storm constants —
 * inline so the render loop allocates nothing, and exact so the buoy IS the conductive pose.
 */
function buildStormRelay(at, index, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.amberMat, sink);
  const root = new THREE.Group();
  root.name = `storm_relay_${index}`;
  const body = mesh(shared.cylGeo, shared.darkMat, 'storm_relay_body');
  body.scale.set(7, 8, 7);
  body.position.y = 8;
  root.add(body);
  const coil = mesh(shared.radialFinGeo, seam, 'storm_relay_coil');
  coil.rotation.x = Math.PI / 2;
  coil.scale.setScalar(8.5);
  coil.position.y = 14;
  root.add(coil);
  const mast = mesh(shared.boxGeo, shared.metalMat, 'storm_relay_mast');
  mast.scale.set(2.4, 18, 2.4);
  mast.position.y = 16;
  root.add(mast);
  const spark = mesh(shared.boxGeo, seam, 'storm_relay_spark');
  spark.scale.set(1.4, 5, 1.4);
  spark.position.y = 27;
  root.add(spark);
  const basePhase = (index / STORM_RELAY_COUNT) * Math.PI * 2;
  // The mover re-poses the ROOT itself along the orbit (mirroring orbitNodePose) and spins
  // the coil — both stay out of the freeze.
  markAnimated(root, coil);
  return {
    root,
    mover(elapsed, dt, reduced, calmFlash, pulse, simNow) {
      // orbitNodePose(host, index, count, radius, simTime, periodTicks) — same arithmetic:
      // phase = (i/n)·τ + (simTime·60/periodTicks)·τ ; pos = host + r·(cos,sin).
      const phase = basePhase
        + ((Math.max(0, simNow || elapsed) * 60) / STORM_RELAY_PERIOD) * Math.PI * 2;
      root.position.set(
        at.x + Math.cos(phase) * STORM_RELAY_ORBIT,
        0,
        at.z + Math.sin(phase) * STORM_RELAY_ORBIT,
      );
      coil.rotation.z += (reduced ? 0.15 : 0.8) * dt;
      seam.emissiveIntensity = calmFlash
        ? 0.7
        : 0.75 + (reduced ? 0 : 0.4 * Math.sin(simNow * RELAY_SPARK_RATE + index));
    },
  };
}

/** Static conductor wire between two graph nodes — a drawn edge of the lattice. */
function buildConductorWire(aPos, bPos, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.tideMat, sink);
  const len = Math.max(2, Math.hypot(bPos.x - aPos.x, bPos.z - aPos.z));
  const wire = mesh(shared.boxGeo, seam, 'storm_wire');
  wire.scale.set(len, 0.7, 0.7);
  wire.position.set((aPos.x + bPos.x) / 2, 42, (aPos.z + bPos.z) / 2);
  wire.rotation.y = -Math.atan2(bPos.z - aPos.z, bPos.x - aPos.x);
  return {
    root: wire,
    mover(elapsed, dt, reduced, calmFlash, pulse, simNow) {
      seam.emissiveIntensity = calmFlash
        ? 0.45
        : 0.35 + (reduced ? 0 : 0.2 * Math.sin(simNow * 3.1 + aPos.x * 0.01));
    },
  };
}

// ---------------------------------------------------------------------------
// Boss dressing — role assemblies over the shared dreadnought hull (+X local is the nose).
// ---------------------------------------------------------------------------

function bossDressingKindFor(entity, arenaId = null) {
  const data = entity && entity.data;
  const kind = data && data.bossDressing && data.bossDressing.kind;
  if (BOSS_DRESSING_KINDS.has(kind)) return kind;
  if (data && data.boss != null && data.boss.kind !== 'commander' && arenaId) {
    const fallback = ARENA_CHAMPION_DRESSING[arenaId];
    if (fallback && BOSS_DRESSING_KINDS.has(fallback)) return fallback;
  }
  return null;
}

/** Tidal Engine: sleek counter-rotating cyan-edged vane drums astride a low-profile armored spine + outboard intake cowls. */
function buildTidalVanes(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.tideMat, sink);
  seamMat.emissive.multiplyScalar(0.44);
  const group = new THREE.Group();
  group.name = 'tidal_engine_dressing';
  const drums = [];
  const drumGeo = shared.cylGeo;
  const paddlePose = new THREE.Object3D();
  paddlePose.scale.set(radiusWu * 0.075, radiusWu * 0.14, radiusWu * 0.042);
  const tipOffset = new THREE.Matrix4().makeScale(0.76, 0.09, 0.58).setPosition(0, 0.517, 0);
  const tipMatrix = new THREE.Matrix4();
  // Low-profile dark armored dorsal saddle rail hugging the dreadnought spine.
  const spine = mesh(shared.boxGeo, shared.darkMat, 'tidal_engine_spine');
  spine.scale.set(radiusWu * 0.72, radiusWu * 0.11, radiusWu * 0.22);
  spine.position.set(radiusWu * 0.04, radiusWu * 0.28, 0);
  group.add(spine);
  for (const side of [-1, 1]) {
    const cowl = mesh(shared.boxGeo, shared.darkMat, 'tidal_engine_cowl');
    cowl.scale.set(radiusWu * 0.52, radiusWu * 0.10, radiusWu * 0.15);
    cowl.position.set(radiusWu * 0.04, radiusWu * 0.22, side * radiusWu * 0.48);
    group.add(cowl);
    const vent = mesh(shared.boxGeo, seamMat, 'tidal_engine_vent');
    vent.scale.set(radiusWu * 0.36, radiusWu * 0.022, radiusWu * 0.026);
    vent.position.set(radiusWu * 0.04, radiusWu * 0.272, side * radiusWu * 0.48);
    group.add(vent);
  }
  for (const xOff of [0.26, -0.18]) {
    const drum = new THREE.Group();
    drum.name = 'tidal_vane_drum';
    drum.position.set(radiusWu * xOff, radiusWu * 0.36, 0);
    const core = mesh(drumGeo, shared.darkMat, 'tidal_vane_core');
    core.rotation.z = Math.PI / 2; // axis -> X (nose axis)
    const r = radiusWu * 0.22;
    core.scale.set(0.11 * radiusWu, r, r);
    drum.add(core);
    const paddles = new THREE.InstancedMesh(shared.boxGeo, shared.vaneMat, 6);
    const tips = new THREE.InstancedMesh(shared.boxGeo, seamMat, 6);
    paddles.name = 'tidal_vane_paddle';
    tips.name = 'tidal_vane_tip';
    for (let i = 0; i < paddles.count; i++) {
      const a = (i / 6) * Math.PI * 2;
      paddlePose.position.set(0, Math.cos(a) * r * 1.04, Math.sin(a) * r * 1.04);
      paddlePose.rotation.x = a;
      paddlePose.updateMatrix();
      paddles.setMatrixAt(i, paddlePose.matrix);
      tips.setMatrixAt(i, tipMatrix.multiplyMatrices(paddlePose.matrix, tipOffset));
    }
    for (const batch of [paddles, tips]) {
      batch.userData.spacefaceSharedAsset = true;
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      drum.add(batch);
      // The boss owns the instance buffers as well as its cloned seam material.
      sink.push(batch);
    }
    group.add(drum);
    drums.push({ drum, dir: drums.length === 0 ? 1 : -1 });
  }
  const seam = mesh(shared.boxGeo, seamMat, 'tidal_engine_seam');
  seam.position.set(radiusWu * 0.04, radiusWu * 0.34, 0);
  seam.scale.set(radiusWu * 0.56, radiusWu * 0.022, radiusWu * 0.038);
  group.add(seam);
  markAnimated(...drums.map((d) => d.drum)); // driveBossDrums turns both vane drums
  return { group, drums, seamMat };
}

/** Chain Tug: dark forged-iron aft winch gantry + flanked steel spools + swinging stern hoist & armored bow ram. */
function buildChainTug(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.amberMat, sink);
  const group = new THREE.Group();
  group.name = 'chain_tug_dressing';
  const drums = [];
  for (const side of [-1, 1]) {
    const drum = new THREE.Group();
    drum.name = 'chain_winch_drum';
    drum.position.set(radiusWu * -0.28, radiusWu * 0.26, side * radiusWu * 0.46);
    const spool = mesh(shared.cylGeo, shared.darkMat, 'chain_winch_spool');
    spool.rotation.x = Math.PI / 2; // axis -> Z (lateral)
    const r = radiusWu * 0.14;
    spool.scale.set(r, radiusWu * 0.18, r);
    drum.add(spool);
    // Dark forged steel drum cheeks with thin machined rim accents (never loud yellow slabs).
    for (const fl of [-0.085, 0.085]) {
      const flange = mesh(shared.cylGeo, shared.metalMat, 'chain_winch_wrap');
      flange.rotation.x = Math.PI / 2;
      flange.scale.set(r * 1.24, radiusWu * 0.028, r * 1.24);
      flange.position.z = fl * radiusWu;
      drum.add(flange);
    }
    group.add(drum);
    drums.push({ drum, dir: side });
  }
  const beam = mesh(shared.boxGeo, shared.darkMat, 'chain_tug_beam');
  beam.scale.set(radiusWu * 0.14, radiusWu * 0.10, radiusWu * 0.98);
  beam.position.set(radiusWu * -0.28, radiusWu * 0.36, 0);
  group.add(beam);
  // Dark armored furnace slag-plow across the bow with a thin recessed hazard stripe.
  const prow = mesh(shared.boxGeo, shared.darkMat, 'chain_tug_prow');
  prow.scale.set(radiusWu * 0.13, radiusWu * 0.10, radiusWu * 0.62);
  prow.position.set(radiusWu * 0.56, radiusWu * 0.22, 0);
  group.add(prow);
  const prowEdge = mesh(shared.boxGeo, shared.hazardMat, 'chain_tug_prow_edge');
  prowEdge.scale.set(radiusWu * 0.03, radiusWu * 0.04, radiusWu * 0.56);
  prowEdge.position.set(radiusWu * 0.63, radiusWu * 0.25, 0);
  group.add(prowEdge);
  const hook = mesh(shared.boxGeo, shared.metalMat, 'chain_tug_hook');
  hook.scale.set(radiusWu * 0.12, radiusWu * 0.22, radiusWu * 0.12);
  hook.position.set(radiusWu * -0.48, radiusWu * 0.18, 0);
  group.add(hook);
  const seam = mesh(shared.boxGeo, seamMat, 'chain_tug_seam');
  seam.scale.set(radiusWu * 0.055, radiusWu * 0.035, radiusWu * 0.84);
  seam.position.set(radiusWu * -0.28, radiusWu * 0.42, 0);
  group.add(seam);
  markAnimated(hook, ...drums.map((d) => d.drum)); // updateBossDressing swings the hook; drums winch
  return { group, drums, seamMesh: seam, seamMat, hook };
}

let manifoldHousing = null;

function manifoldHousingGeometry(source) {
  if (manifoldHousing) return manifoldHousing;
  const geometry = source.clone();
  geometry.name = 'sf-manifold-housing';
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const colors = new Float32Array(positions.count * 3);
  const shell = new THREE.Color(0x283440);
  const flutes = new THREE.Color(0x687780);
  const recess = new THREE.Color(0x141c24);
  const edge = new THREE.Color(0x536473);
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    if (Math.abs(normals.getY(i)) > 0.9) {
      color.copy(x * x + z * z > 0.5 ? edge : recess);
    } else {
      // The flutes follow the drum axis. Preserve the indexed shell and its silhouette.
      const stripe = 0.5 + 0.5 * Math.cos(5 * Math.atan2(z, x));
      const accent = positions.getY(i) < 0 ? 0.20 : 0.45;
      color.copy(shell).lerp(flutes, stripe * accent);
    }
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.userData.spacefaceSharedAsset = true;
  manifoldHousing = geometry;
  return geometry;
}

/**
 * Manifold Warden (Cryo): four sleek articulated frost/heat radiator booms on a compact dark
 * dorsal rotor hub — `arms: 4`, `method: 'tumbling_subsystems'`.
 */
function buildManifoldWarden(radiusWu, sink) {
  const shared = sharedAssets();
  const housingGeometry = manifoldHousingGeometry(shared.cylGeo);
  const housingFinish = arenaMaterials().threeValue;
  const coldSeam = cloneEmissive(shared.tideMat, sink);
  const hotSeam = cloneEmissive(shared.emberMat, sink);
  const group = new THREE.Group();
  group.name = 'manifold_warden_dressing';
  const collar = new THREE.Group();
  collar.name = 'manifold_collar';
  collar.position.set(radiusWu * 0.04, radiusWu * 0.34, 0);
  group.add(collar);
  // Compact dark gunmetal spine rotor hub (low profile, zero toy-hat silhouette).
  const hub = mesh(housingGeometry, housingFinish, 'manifold_collar_ring');
  hub.rotation.z = Math.PI / 2;
  hub.scale.set(radiusWu * 0.16, radiusWu * 0.20, radiusWu * 0.16);
  collar.add(hub);
  const arms = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const arm = new THREE.Group();
    arm.name = 'manifold_arm';
    arm.rotation.x = a;
    collar.add(arm);
    const boom = mesh(shared.boxGeo, shared.metalMat, 'manifold_boom');
    boom.scale.set(radiusWu * 0.065, radiusWu * 0.38, radiusWu * 0.065);
    boom.position.y = radiusWu * 0.34;
    arm.add(boom);
    const pod = mesh(housingGeometry, housingFinish, 'manifold_pod');
    pod.scale.set(radiusWu * 0.085, radiusWu * 0.18, radiusWu * 0.085);
    pod.position.y = radiusWu * 0.54;
    arm.add(pod);
    const tip = mesh(shared.boxGeo, i % 2 ? hotSeam : coldSeam, 'manifold_tip');
    tip.scale.set(radiusWu * 0.075, radiusWu * 0.055, radiusWu * 0.075);
    tip.position.y = radiusWu * 0.65;
    arm.add(tip);
    arms.push({ arm, phase: a });
  }
  const seam = mesh(shared.boxGeo, coldSeam, 'manifold_seam');
  seam.position.set(radiusWu * -0.26, radiusWu * 0.30, 0);
  seam.scale.set(radiusWu * 0.29, radiusWu * 0.029, radiusWu * 0.065);
  group.add(seam);
  const drums = [{ drum: collar, dir: 1 }];
  markAnimated(collar, ...arms.map((a) => a.arm)); // drums roll the collar; tick gimbals the arms
  return {
    group, drums, seamMat: coldSeam,
    tick(rec, simTime, dt, reduced, calmFlash) {
      // Tumbling subsystems: each arm gimbals on its own phase; the hot tips breathe
      // counter-phase against the cold seam the generic driver writes.
      const rate = reduced ? 0.15 : GIMBAL_RATE;
      for (let i = 0; i < arms.length; i++) {
        arms[i].arm.rotation.x = arms[i].phase + Math.sin(simTime * rate + arms[i].phase) * 0.3;
      }
      hotSeam.emissiveIntensity = calmFlash
        ? 0.6
        : 0.55 + 0.35 * Math.max(0, Math.sin(simTime * 1.7 + Math.PI));
    },
  };
}

/**
 * Grid Tyrant (Storm): armored high-voltage substation mast with crossed arc-horn arms plus
 * four compact armored relay drones orbiting cleanly on cantilevered trusses.
 */
function buildGridTyrant(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.amberMat, sink);
  const group = new THREE.Group();
  group.name = 'grid_tyrant_dressing';
  const mast = mesh(shared.cylGeo, shared.darkMat, 'tyrant_mast');
  mast.scale.set(radiusWu * 0.07, radiusWu * 0.44, radiusWu * 0.07);
  mast.position.set(radiusWu * 0.06, radiusWu * 0.44, 0);
  group.add(mast);
  // Crossed high-voltage substation transformer arms & crisp amber arc cap (zero torus ring).
  const crossBar = mesh(shared.boxGeo, shared.metalMat, 'tyrant_crossbar');
  crossBar.scale.set(radiusWu * 0.09, radiusWu * 0.06, radiusWu * 0.78);
  crossBar.position.set(radiusWu * 0.06, radiusWu * 0.52, 0);
  group.add(crossBar);
  const crown = mesh(shared.boxGeo, seamMat, 'tyrant_crown');
  crown.scale.set(radiusWu * 0.14, radiusWu * 0.055, radiusWu * 0.14);
  crown.position.set(radiusWu * 0.06, radiusWu * 0.68, 0);
  group.add(crown);
  const ringGroup = new THREE.Group();
  ringGroup.name = 'tyrant_drone_ring';
  ringGroup.position.set(radiusWu * -0.06, radiusWu * 0.30, 0);
  group.add(ringGroup);
  const drones = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.x = a;
    ringGroup.add(holder);
    const strut = mesh(shared.boxGeo, shared.darkMat, 'tyrant_drone_strut');
    const r = radiusWu * 0.56;
    strut.scale.set(radiusWu * 0.036, r * 0.76, radiusWu * 0.036);
    strut.position.y = r * 0.42;
    holder.add(strut);
    const drone = mesh(shared.boxGeo, shared.metalMat, 'tyrant_drone');
    drone.scale.set(radiusWu * 0.10, radiusWu * 0.10, radiusWu * 0.10);
    drone.position.y = r;
    holder.add(drone);
    const lamp = mesh(shared.boxGeo, seamMat, 'tyrant_drone_lamp');
    lamp.scale.set(radiusWu * 0.055, radiusWu * 0.055, radiusWu * 0.055);
    lamp.position.y = r * 1.12;
    holder.add(lamp);
    drones.push({ holder, drone, phase: a });
  }
  const drums = [{ drum: ringGroup, dir: 1 }];
  markAnimated(ringGroup, ...drones.map((d) => d.drone)); // drums roll the ring; tick tumbles the drones
  return {
    group, drums, seamMat,
    tick(rec, simTime, dt, reduced) {
      const rate = reduced ? 0.4 : 1.4;
      for (let i = 0; i < drones.length; i++) {
        drones[i].drone.rotation.x += rate * dt;
        drones[i].drone.rotation.y += rate * 0.6 * dt;
      }
    },
  };
}

/**
 * Seam Crusher (Asteroid Mill): opposed forged-iron outboard mill wheels with hardened teeth +
 * low-profile dorsal ore-conveyor trough and recessed furnace discharge vent.
 */
function buildSeamCrusher(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.emberMat, sink);
  const group = new THREE.Group();
  group.name = 'seam_crusher_dressing';
  const drums = [];
  for (const side of [-1, 1]) {
    const wheel = new THREE.Group();
    wheel.name = 'seam_grind_wheel';
    wheel.position.set(radiusWu * -0.04, radiusWu * 0.26, side * radiusWu * 0.52);
    const cone = mesh(shared.cylGeo, shared.darkMat, 'seam_grind_cone');
    cone.rotation.x = Math.PI / 2; // cylinder axis -> Z: the wheel face stands outboard
    cone.scale.set(radiusWu * 0.24, radiusWu * 0.10, radiusWu * 0.24);
    wheel.add(cone);
    const face = mesh(shared.cylGeo, shared.metalMat, 'seam_grind_face');
    face.rotation.x = Math.PI / 2;
    face.scale.set(radiusWu * 0.14, radiusWu * 0.13, radiusWu * 0.14);
    face.position.z = side * radiusWu * 0.03;
    wheel.add(face);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const tooth = mesh(shared.boxGeo, i % 2 ? shared.metalMat : shared.darkMat, 'seam_grind_tooth');
      tooth.position.set(Math.cos(a) * radiusWu * 0.23, Math.sin(a) * radiusWu * 0.23, 0);
      tooth.rotation.z = a;
      tooth.scale.set(radiusWu * 0.085, radiusWu * 0.055, radiusWu * 0.11);
      wheel.add(tooth);
    }
    group.add(wheel);
    drums.push({ drum: wheel, axis: 'z', dir: side });
  }
  // Low-profile dark iron ore trough hugging the spine.
  const trough = mesh(shared.boxGeo, shared.darkMat, 'seam_ore_trough');
  trough.scale.set(radiusWu * 0.78, radiusWu * 0.06, radiusWu * 0.22);
  trough.position.set(radiusWu * 0.02, radiusWu * 0.28, 0);
  group.add(trough);
  const oreTrain = new THREE.Group();
  oreTrain.name = 'seam_ore_train';
  oreTrain.position.copy(trough.position);
  group.add(oreTrain);
  const ore = [];
  for (let i = 0; i < 5; i++) {
    const lump = mesh(shared.boxGeo, i % 2 ? shared.metalMat : shared.darkMat, 'seam_ore_lump');
    lump.scale.set(radiusWu * 0.06, radiusWu * 0.055, radiusWu * 0.06);
    lump.position.y = radiusWu * 0.055;
    oreTrain.add(lump);
    ore.push({ lump, u: i / 5 });
  }
  // Recessed furnace exhaust slit aft of the trough (sleek bar, never a chunky orange brick).
  const chuteLip = mesh(shared.boxGeo, shared.darkMat, 'seam_crusher_lip');
  chuteLip.position.set(radiusWu * -0.40, radiusWu * 0.30, 0);
  chuteLip.scale.set(radiusWu * 0.09, radiusWu * 0.07, radiusWu * 0.44);
  group.add(chuteLip);
  const seam = mesh(shared.boxGeo, seamMat, 'seam_crusher_seam');
  seam.position.set(radiusWu * -0.44, radiusWu * 0.31, 0);
  seam.scale.set(radiusWu * 0.035, radiusWu * 0.04, radiusWu * 0.36);
  group.add(seam);
  markAnimated(...drums.map((d) => d.drum), ...ore.map((o) => o.lump)); // wheels grind; lumps march
  return {
    group, drums, seamMat,
    tick(rec, simTime, dt, reduced) {
      // Ore lumps march aft-to-nose down the trough and tumble — the mill at work.
      const rate = reduced ? 0.05 : 0.18;
      for (const o of ore) {
        o.u = (o.u + rate * dt) % 1;
        o.lump.position.x = radiusWu * (-0.36 + o.u * 0.72);
        o.lump.rotation.x += dt * (reduced ? 0.4 : 1.3);
        o.lump.rotation.y += dt * (reduced ? 0.25 : 0.8);
      }
    },
  };
}

/**
 * Queen Warden (the Hive): dark-chitin brood sacs nestled along the dorsal spine with recessed
 * bio-green gill vents + four compact orbiting chitin attendant spore pods. Zero rings.
 */
function buildQueenWarden(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.broodMat, sink);
  const group = new THREE.Group();
  group.name = 'queen_warden_dressing';

  // Compact organic brood sac clutch seated cleanly on the dreadnought's upper carapace.
  const clutch = new THREE.Group();
  clutch.name = 'queen_sac_clutch';
  clutch.position.set(radiusWu * 0.02, radiusWu * 0.34, 0);
  group.add(clutch);
  const collar = mesh(shared.cylGeo, shared.chitinMat, 'queen_clutch_collar');
  collar.rotation.z = Math.PI / 2;
  collar.scale.set(radiusWu * 0.18, radiusWu * 0.22, radiusWu * 0.18);
  clutch.add(collar);
  const sacs = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const sac = mesh(shared.cylGeo, shared.chitinMat, 'queen_sac');
    const r = radiusWu * (0.13 + (i === 0 ? 0.02 : 0));
    sac.scale.set(r, radiusWu * 0.22, r);
    sac.position.set(0, Math.cos(a) * radiusWu * 0.24, Math.sin(a) * radiusWu * 0.24);
    sac.rotation.x = a; // pod axis points radially out of the hub
    clutch.add(sac);
    const glow = mesh(shared.cylGeo, seamMat, 'queen_sac_glow');
    glow.scale.set(0.36, 0.14, 0.36);
    glow.position.y = 0.54;
    sac.add(glow);
    sacs.push({ sac, phase: i * 2.1, baseY: sac.scale.y });
  }

  // Compact chitin attendant pods orbiting cleanly outside the flanks.
  const ringGroup = new THREE.Group();
  ringGroup.name = 'queen_attendant_ring';
  ringGroup.position.set(radiusWu * -0.08, radiusWu * 0.28, 0);
  group.add(ringGroup);
  const attendants = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.x = a;
    ringGroup.add(holder);
    const pod = mesh(shared.cylGeo, shared.chitinMat, 'queen_attendant');
    const r = radiusWu * 0.54;
    pod.scale.set(radiusWu * 0.085, radiusWu * 0.13, radiusWu * 0.085);
    pod.position.y = r;
    holder.add(pod);
    const tip = mesh(shared.cylGeo, seamMat, 'queen_attendant_glow');
    tip.scale.set(radiusWu * 0.042, radiusWu * 0.045, radiusWu * 0.042);
    tip.position.y = r * 1.12;
    holder.add(tip);
    attendants.push({ pod, phase: a });
  }
  const drums = [{ drum: ringGroup, dir: 1 }];
  const seam = mesh(shared.boxGeo, seamMat, 'queen_warden_seam');
  seam.position.set(radiusWu * -0.32, radiusWu * 0.30, 0);
  seam.scale.set(radiusWu * 0.22, radiusWu * 0.05, radiusWu * 0.14);
  group.add(seam);
  markAnimated(
    ringGroup, ...sacs.map((s) => s.sac), ...attendants.map((a) => a.pod),
  );
  return {
    group, drums, seamMat,
    tick(rec, simTime, dt, reduced, calmFlash) {
      const rate = reduced ? 0.5 : SAC_PULSE_RATE;
      for (const s of sacs) {
        const swell = 1 + (reduced ? 0.04 : 0.16) * Math.sin(simTime * rate + s.phase);
        s.sac.scale.y = s.baseY * swell;
      }
      for (const a of attendants) {
        a.pod.position.y = radiusWu * (0.54 + 0.035 * Math.sin(simTime * rate * 0.8 + a.phase));
      }
      void calmFlash;
    },
  };
}

/**
 * Quarry Overseer (Ceres Belt): heavy industrial mining dreadnought — sleek dark-iron quarry bridge
 * with crisp amber floodlight bar + twin forward-reaching outboard rotary rock-cutter drums.
 */
function buildQuarryOverseer(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.amberMat, sink);
  const group = new THREE.Group();
  group.name = 'quarry_overseer_dressing';
  const drums = [];
  // Sleek armored dark-iron quarry command deck with thin hazard trim strip (never a flat yellow block).
  const bridge = mesh(shared.boxGeo, shared.darkMat, 'quarry_bridge');
  bridge.scale.set(radiusWu * 0.46, radiusWu * 0.12, radiusWu * 0.38);
  bridge.position.set(radiusWu * -0.06, radiusWu * 0.30, 0);
  group.add(bridge);
  const roofHazard = mesh(shared.boxGeo, shared.hazardMat, 'quarry_bridge_trim');
  roofHazard.scale.set(radiusWu * 0.05, radiusWu * 0.025, radiusWu * 0.36);
  roofHazard.position.set(radiusWu * -0.22, radiusWu * 0.37, 0);
  group.add(roofHazard);
  const floodBar = mesh(shared.boxGeo, seamMat, 'quarry_flood_bar');
  floodBar.scale.set(radiusWu * 0.06, radiusWu * 0.05, radiusWu * 0.34);
  floodBar.position.set(radiusWu * 0.18, radiusWu * 0.35, 0);
  group.add(floodBar);
  // Twin outboard quarry cutter drums mounted on forward armored excavator booms.
  for (const side of [-1, 1]) {
    const boom = mesh(shared.boxGeo, shared.darkMat, 'quarry_cutter_boom');
    boom.scale.set(radiusWu * 0.62, radiusWu * 0.09, radiusWu * 0.11);
    boom.position.set(radiusWu * 0.24, radiusWu * 0.22, side * radiusWu * 0.50);
    group.add(boom);
    const cutter = new THREE.Group();
    cutter.name = 'quarry_cutter_drum';
    cutter.position.set(radiusWu * 0.56, radiusWu * 0.22, side * radiusWu * 0.52);
    const core = mesh(shared.cylGeo, shared.darkMat, 'quarry_cutter_core');
    core.rotation.x = Math.PI / 2;
    core.scale.set(radiusWu * 0.15, radiusWu * 0.16, radiusWu * 0.15);
    cutter.add(core);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bit = mesh(shared.boxGeo, i % 2 === 0 ? shared.hazardMat : shared.metalMat, 'quarry_cutter_bit');
      bit.position.set(Math.cos(a) * radiusWu * 0.16, Math.sin(a) * radiusWu * 0.16, 0);
      bit.rotation.z = a;
      bit.scale.set(radiusWu * 0.08, radiusWu * 0.045, radiusWu * 0.11);
      cutter.add(bit);
    }
    group.add(cutter);
    drums.push({ drum: cutter, axis: 'z', dir: side });
  }
  markAnimated(...drums.map((d) => d.drum));
  return { group, drums, seamMat };
}

/**
 * Exchange Enforcer (Tethys Hub): corporate customs flagship — dark-slate bridge with thin brass
 * insignia rail, slim outboard cargo lockdown clamp jaws, and crisp rotating dorsal searchlight bar.
 */
function buildExchangeEnforcer(radiusWu, sink) {
  const shared = sharedAssets();
  const seamMat = cloneEmissive(shared.tideMat, sink);
  const group = new THREE.Group();
  group.name = 'exchange_enforcer_dressing';
  const drums = [];
  // Sleek dark-slate customs inspection deck with narrow ochre-brass pinstripe.
  const deck = mesh(shared.boxGeo, shared.darkMat, 'enforcer_deck');
  deck.scale.set(radiusWu * 0.52, radiusWu * 0.12, radiusWu * 0.34);
  deck.position.set(radiusWu * 0.02, radiusWu * 0.30, 0);
  group.add(deck);
  const brassTrim = mesh(shared.boxGeo, shared.hazardMat, 'enforcer_brass_trim');
  brassTrim.scale.set(radiusWu * 0.44, radiusWu * 0.025, radiusWu * 0.05);
  brassTrim.position.set(radiusWu * 0.02, radiusWu * 0.37, 0);
  group.add(brassTrim);
  // Twin slim steel outboard cargo lockdown clamp jaws with crisp cyan sensor tips.
  for (const side of [-1, 1]) {
    const clamp = mesh(shared.boxGeo, shared.darkMat, 'enforcer_clamp');
    clamp.scale.set(radiusWu * 0.54, radiusWu * 0.085, radiusWu * 0.11);
    clamp.position.set(radiusWu * 0.16, radiusWu * 0.22, side * radiusWu * 0.50);
    group.add(clamp);
    const tip = mesh(shared.boxGeo, seamMat, 'enforcer_clamp_lamp');
    tip.scale.set(radiusWu * 0.08, radiusWu * 0.06, radiusWu * 0.07);
    tip.position.set(radiusWu * 0.44, radiusWu * 0.24, side * radiusWu * 0.50);
    group.add(tip);
  }
  // Sleek dorsal rotating customs searchlight turret bar (sweeps on Y).
  const scanner = new THREE.Group();
  scanner.name = 'enforcer_scanner_boom';
  scanner.position.set(radiusWu * -0.04, radiusWu * 0.44, 0);
  const hub = mesh(shared.cylGeo, shared.darkMat, 'enforcer_scanner_hub');
  hub.scale.set(radiusWu * 0.10, radiusWu * 0.10, radiusWu * 0.10);
  scanner.add(hub);
  const bar = mesh(shared.boxGeo, shared.metalMat, 'enforcer_scanner_bar');
  bar.scale.set(radiusWu * 0.06, radiusWu * 0.045, radiusWu * 0.78);
  scanner.add(bar);
  for (const end of [-1, 1]) {
    const lens = mesh(shared.boxGeo, seamMat, 'enforcer_scanner_lens');
    lens.scale.set(radiusWu * 0.08, radiusWu * 0.055, radiusWu * 0.08);
    lens.position.set(0, 0, end * radiusWu * 0.39);
    scanner.add(lens);
  }
  group.add(scanner);
  drums.push({ drum: scanner, axis: 'y', dir: 1 });
  markAnimated(scanner);
  return { group, drums, seamMat };
}

const BOSS_BUILDERS = {
  tidal_engine: buildTidalVanes,
  chain_tug: buildChainTug,
  manifold_warden: buildManifoldWarden,
  grid_tyrant: buildGridTyrant,
  seam_crusher: buildSeamCrusher,
  queen_warden: buildQueenWarden,
  quarry_overseer: buildQuarryOverseer,
  exchange_enforcer: buildExchangeEnforcer,
};

// Per-kind [normal, reduced] drum rates — the kind's own motion signature. Kinds absent
// here ride the default vane rates (tidal_engine, manifold_warden both do).
const VANE_SPIN = Object.freeze([VANE_RATE, VANE_RATE_REDUCED]);
const BOSS_SPIN_RATES = Object.freeze({
  chain_tug: Object.freeze([WINCH_RATE, WINCH_RATE_REDUCED]),
  grid_tyrant: Object.freeze([ORBIT_RATE, ORBIT_RATE * 0.3]),
  seam_crusher: Object.freeze([GRIND_RATE, GRIND_RATE_REDUCED]),
  queen_warden: Object.freeze([BROOD_ORBIT_RATE, BROOD_ORBIT_RATE_REDUCED]),
  quarry_overseer: Object.freeze([GRIND_RATE * 1.15, GRIND_RATE_REDUCED]),
  exchange_enforcer: Object.freeze([0.52, 0.14]),
});

function driveBossDrums(rec) {
  for (const d of rec.drums) {
    d.drum.rotation[d.axis || 'x'] = rec.spinAngle * d.dir + (d.phase || 0);
  }
}

function easeOutCubic(t) {
  const u = 1 - t;
  return 1 - u * u * u;
}

// ---------------------------------------------------------------------------
// Elite affix marks (SWARM-06 §6.4) — the stamped trick, worn as hardware.
//
// swarmElites stamps data.swarmAffix (and data.swarmAffix2 on the veteran band); this layer
// hangs a distinct little machine on the spine per stamp so mid-chaos the trick is read off
// the hull, not off a wave banner. Same lifecycle as the boss dressing above: lazy bind
// under mesh.userData.hull, build-in, idle motion on sim time, fling release on kill, mesh
// rebind, prune. A champion boss can carry both — the records run side by side. Only
// entity-backed bodies ever carry affixes (the stamp pass never reaches the buffer-drawn
// brood), so a mesh-bound mark covers every hull the trick can land on.
//
// The silhouette carries the identity; the hue stays in the hostile warm family
// (HOSTILE_TRIM in palettes.js — cool light is reserved for the player and friendlies):
//   shielded  — a squat dome with a warm rim, the bubble's wall made metal   (amber)
//   splitter  — twin pods on a yoke, the two wasps it becomes                (ember)
//   volatile  — a charge drum with a hot collar; the drum shivers            (ember)
//   magnetic  — a two-prong claw that pinches over the field                 (amber, crimson claw tips)
//   commander — a mast, pennant and rally lamp                               (crimson — feeds the cohort)
//   hasted    — swept fins raked aft with hot tips                           (ember — it runs hot)
//   cover / diver / rider — the law-room tells, lit warm like every other mark (amber/ember)
// A veteran's pair is joined by a dark collar so two tricks read as double-marked at a
// glance. Mark meshes ride the 'sf-swarm-threat' name prefix so name-based probes and
// passes can find a mark by the family it belongs to.
// ---------------------------------------------------------------------------

const AFFIX_MARK_ROOT = 'sf-swarm-threat-affix';
const AFFIX_VETERAN_BAND_NAME = 'sf-swarm-threat-affix-band';
// Spine anchors in radiusWu fractions: the primary rides forward, the veteran second rides
// aft — a late second stamp never shifts the primary's mark.
const AFFIX_ANCHOR_PRIMARY = 0.26;
const AFFIX_ANCHOR_SECOND = -0.38;
const AFFIX_MARK_DECK = 0.55;       // deck height the marks mount at
const AFFIX_MARK_DECK_VETERAN = 0.5;
const AFFIX_VOLATILE_SHIVER = 21;   // the charge's nervous tremble (rad·s⁻¹)

/** Shielded: the bubble's wall made metal — a squat dome with a warm rim at its foot. */
function buildAffixShielded(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.amberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.medium);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-shielded';
  const rim = mesh(shared.curbPadGeo, seam, 'sf-swarm-threat-affix-shielded-rim');
  rim.rotation.x = Math.PI / 2; // bumper blocks lie flat — zero closed ring
  rim.scale.setScalar(r * 0.2);
  rim.position.y = -r * 0.05;
  group.add(rim);
  const dome = mesh(shared.cylGeo, shared.darkMat, 'sf-swarm-threat-affix-shielded-dome');
  dome.scale.set(r * 0.16, r * 0.11, r * 0.16);
  group.add(dome);
  const crown = mesh(shared.boxGeo, shared.plateMat, 'sf-swarm-threat-affix-shielded-crown');
  crown.scale.set(r * 0.05, r * 0.05, r * 0.05);
  crown.position.y = r * 0.08;
  group.add(crown);
  return { group };
}

/** Splitter: the two wasps it bursts into, carried as pods on a yoke — twin bumps, one hull. */
function buildAffixSplitter(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.light);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-splitter';
  const yoke = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-splitter-yoke');
  yoke.scale.set(r * 0.07, r * 0.05, r * 0.5);
  group.add(yoke);
  const pods = [];
  for (const side of [-1, 1]) {
    const pod = mesh(shared.cylGeo, shared.darkMat, 'sf-swarm-threat-affix-splitter-pod');
    pod.rotation.z = Math.PI / 2; // axis -> X: a little hull nose-forward
    pod.scale.set(r * 0.07, r * 0.24, r * 0.07);
    pod.position.set(0, r * 0.05, side * r * 0.21);
    group.add(pod);
    const tip = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-splitter-tip');
    tip.scale.set(r * 0.05, r * 0.05, r * 0.05);
    tip.position.set(r * 0.13, 0, 0); // the pod's nose, child of the turned pod
    pod.add(tip);
    pods.push({ pod, side, baseY: pod.position.y });
  }
  markAnimated(...pods.map((p) => p.pod)); // tick strains the twin pods on their berths
  return {
    group,
    tick(mark, simTime, dt, reduced) {
      if (reduced) return;
      // The pods strain on their berths, off-phase — two bodies already trying to leave.
      for (const p of pods) {
        p.pod.position.y = p.baseY + Math.sin(simTime * 3.2 + p.side * 1.7) * r * 0.02;
      }
    },
  };
}

/** Volatile: the death-charge as a drum on the spine — hot collar, nervous shiver. */
function buildAffixVolatile(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-volatile';
  const drum = mesh(shared.cylGeo, shared.metalMat, 'sf-swarm-threat-affix-volatile-drum');
  drum.scale.set(r * 0.1, r * 0.24, r * 0.1);
  group.add(drum);
  const collar = mesh(shared.radialFinGeo, seam, 'sf-swarm-threat-affix-volatile-collar');
  collar.rotation.x = Math.PI / 2;
  collar.scale.setScalar(r * 0.12);
  group.add(collar);
  const tip = mesh(shared.cylGeo, seam, 'sf-swarm-threat-affix-volatile-tip');
  tip.scale.set(r * 0.045, r * 0.06, r * 0.045);
  tip.position.y = r * 0.15;
  group.add(tip);
  markAnimated(drum); // tick shivers the charge drum
  return {
    group,
    tick(mark, simTime, dt, reduced) {
      if (reduced) return;
      // The charge shivers on its mount — the throw-me read is that it cannot sit still.
      drum.position.x = Math.sin(simTime * AFFIX_VOLATILE_SHIVER) * r * 0.006;
      drum.position.z = Math.cos(simTime * AFFIX_VOLATILE_SHIVER * 0.8) * r * 0.006;
    },
  };
}

/** Magnetic: a two-prong claw reaching past the nose — the pinch that drags chips in. */
function buildAffixMagnetic(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.amberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.medium);
  const tipMat = cloneEmissive(shared.emberMat, sink);
  tipMat.emissive.setHex(HOSTILE_TRIM.heavy);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-magnetic';
  const base = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-magnetic-base');
  base.scale.set(r * 0.16, r * 0.05, r * 0.12);
  group.add(base);
  const prongs = [];
  for (const side of [-1, 1]) {
    const prong = new THREE.Group();
    prong.name = 'sf-swarm-threat-affix-magnetic-prong';
    prong.position.set(r * 0.04, r * 0.04, side * r * 0.05);
    prong.rotation.y = -side * 0.5; // arms splay outboard — a claw opening forward
    group.add(prong);
    const arm = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-magnetic-arm');
    arm.scale.set(r * 0.3, r * 0.04, r * 0.05);
    arm.position.x = r * 0.15;
    prong.add(arm);
    const tip = mesh(shared.boxGeo, tipMat, 'sf-swarm-threat-affix-magnetic-tip');
    tip.scale.set(r * 0.05, r * 0.07, r * 0.07);
    tip.position.x = r * 0.3;
    prong.add(tip);
    prongs.push({ prong, side });
  }
  markAnimated(...prongs.map((p) => p.prong)); // tick pinches the claw
  return {
    group,
    tick(mark, simTime, dt, reduced) {
      // A slow pinch — the pull is always working at something.
      const pinch = reduced ? 0.5 : 0.5 + Math.sin(simTime * 2.6) * 0.12;
      for (const p of prongs) p.prong.rotation.y = -p.side * pinch;
    },
  };
}

/** Commander: the rally mast — pennant forward, a lamp the cohort reads over the pack. */
function buildAffixCommander(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.heavy);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-commander';
  const mast = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-commander-mast');
  mast.scale.set(r * 0.045, r * 0.52, r * 0.045);
  mast.position.y = r * 0.26;
  group.add(mast);
  const pennant = mesh(shared.boxGeo, shared.plateMat, 'sf-swarm-threat-affix-commander-pennant');
  pennant.scale.set(r * 0.2, r * 0.035, r * 0.06);
  pennant.position.set(r * 0.11, r * 0.44, 0);
  group.add(pennant);
  const lamp = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-commander-lamp');
  lamp.scale.set(r * 0.08, r * 0.08, r * 0.08);
  lamp.position.y = r * 0.55;
  group.add(lamp);
  return { group };
}

/** Hasted: swept fins raked aft with hot tips — the third-again legs worn as wings. */
function buildAffixHasted(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-hasted';
  const keel = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-hasted-keel');
  keel.scale.set(r * 0.3, r * 0.045, r * 0.05);
  group.add(keel);
  const fins = [];
  for (const side of [-1, 1]) {
    const fin = mesh(shared.boxGeo, shared.metalMat, 'sf-swarm-threat-affix-hasted-fin');
    fin.scale.set(r * 0.26, r * 0.025, r * 0.09);
    fin.position.set(-r * 0.05, r * 0.05, side * r * 0.11);
    fin.rotation.y = side * 0.6; // swept back — the chevron opens aft
    group.add(fin);
    const tip = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-hasted-tip');
    tip.scale.set(r * 0.05, r * 0.03, r * 0.05);
    tip.position.set(-r * 0.14, 0, 0); // hot trailing edge, child of the swept fin
    fin.add(tip);
    fins.push({ fin, side });
  }
  markAnimated(...fins.map((f) => f.fin)); // tick flutters the swept fins
  return {
    group,
    tick(mark, simTime, dt, reduced) {
      const flutter = reduced ? 0.6 : 0.6 + Math.sin(simTime * 7.5) * 0.06;
      for (const f of fins) f.fin.rotation.y = f.side * flutter;
    },
  };
}

/** Rider: a dropped keel that reads the room current — cold plate, one lit leading edge,
 *  and an aft needle vane that swings to the water it rides. The drive-cut trick made metal. */
function buildAffixRider(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.amberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.medium);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-rider';
  const keel = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-rider-keel');
  keel.scale.set(r * 0.34, r * 0.03, r * 0.04);
  group.add(keel);
  const edge = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-rider-edge');
  edge.scale.set(r * 0.34, r * 0.012, r * 0.012);
  edge.position.y = -r * 0.02; // the leading edge the current presses on
  group.add(edge);
  const needle = mesh(shared.boxGeo, shared.metalMat, 'sf-swarm-threat-affix-rider-needle');
  needle.scale.set(r * 0.03, r * 0.025, r * 0.22);
  needle.position.z = -r * 0.24; // aft, reading the water the hull just left
  group.add(needle);
  // A steady V opens only during the drive-cut window, so the actionable state remains
  // distinguishable with reduced motion or flashing disabled.
  const current = new THREE.Group();
  current.name = 'sf-swarm-threat-affix-rider-current';
  current.visible = false;
  for (const side of [-1, 1]) {
    const rail = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-rider-current-rail');
    rail.scale.set(r * 0.24, r * 0.025, r * 0.035);
    rail.position.set(-r * 0.22, r * 0.04, side * r * 0.19);
    rail.rotation.y = side * 0.55;
    current.add(rail);
  }
  group.add(current);
  markAnimated(needle); // tick swings the reading needle (current toggles visibility only)
  return {
    group,
    tick(mark, simTime, dt, reduced, active) {
      current.visible = active === true;
      // The needle swings across the keel line, slow — the hull is reading, not racing.
      const swing = reduced ? 0.3 : 0.3 + Math.sin(simTime * 1.9) * 0.22;
      needle.rotation.y = swing;
    },
  };
}

/** Coverseek: a broad hug-plate hung low on one side with a peek notch — the hull pressed
 *  against its stone. The plate's seam edge lights only while a hold is actually live, so the
 *  actionable state survives reduced motion. */
function buildAffixCover(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.amberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.medium);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-cover';
  const plate = mesh(shared.boxGeo, shared.metalMat, 'sf-swarm-threat-affix-cover-plate');
  plate.scale.set(r * 0.09, r * 0.035, r * 0.4);
  plate.position.z = r * 0.3; // hung off one flank — the side the stone sits on
  group.add(plate);
  const notch = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-cover-notch');
  notch.scale.set(r * 0.045, r * 0.2, r * 0.06);
  notch.position.set(0, r * 0.06, r * 0.16); // the peek slot the hull aims around
  group.add(notch);
  const lip = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-cover-lip');
  lip.scale.set(r * 0.095, r * 0.012, r * 0.03);
  lip.position.set(0, 0, r * 0.5); // the lit edge a muzzle peeks past
  plate.add(lip);
  markAnimated(plate); // tick leans the hug-plate (lip toggles visibility only)
  return {
    group,
    tick(mark, simTime, dt, reduced, active) {
      lip.visible = active === true;
      const lean = reduced ? 0.34 : 0.34 + Math.sin(simTime * 1.3) * 0.08;
      plate.rotation.x = lean; // settled low — a hull leaning on its stone
    },
  };
}

/** Diver: a committed bow — two swept chines meeting forward at a lit nose point the pull
 *  will bend, and an aft vane holding the dive bearing. The nose lights only while a commit
 *  is live, so the actionable state survives reduced motion or flashing disabled. */
function buildAffixDiver(r, sink) {
  const shared = sharedAssets();
  const seam = cloneEmissive(shared.emberMat, sink);
  seam.emissive.setHex(HOSTILE_TRIM.light);
  const group = new THREE.Group();
  group.name = 'sf-swarm-threat-affix-diver';
  for (const side of [-1, 1]) {
    const chine = mesh(shared.boxGeo, shared.metalMat, `sf-swarm-threat-affix-diver-chine-${side > 0 ? 'stb' : 'pt'}`);
    chine.scale.set(r * 0.03, r * 0.02, r * 0.3);
    chine.position.set(side * r * 0.1, 0, r * 0.18);
    chine.rotation.y = side * -0.42; // swept forward to the point
    group.add(chine);
  }
  const vane = mesh(shared.boxGeo, shared.darkMat, 'sf-swarm-threat-affix-diver-vane');
  vane.scale.set(r * 0.02, r * 0.16, r * 0.05);
  vane.position.z = -r * 0.26; // aft, holding the committed bearing
  group.add(vane);
  const nose = mesh(shared.boxGeo, seam, 'sf-swarm-threat-affix-diver-nose');
  nose.scale.set(r * 0.035, r * 0.014, r * 0.06);
  nose.position.z = r * 0.36; // the lit point the well bends
  group.add(nose);
  markAnimated(vane); // tick trims the dive vane (nose toggles visibility only)
  return {
    group,
    tick(mark, simTime, dt, reduced, active) {
      nose.visible = active === true;
      const hold = reduced ? 0.1 : 0.1 + Math.sin(simTime * 2.4) * 0.05;
      vane.rotation.x = hold;
    },
  };
}

// Per-affix builder + the seam's breath cadence (rad·s⁻¹). Volatile races; commander is the
// slow steady heartbeat the cohort flies on.
const AFFIX_MARKS = Object.freeze({
  shielded: Object.freeze({ build: buildAffixShielded, pulse: 2.0 }),
  splitter: Object.freeze({ build: buildAffixSplitter, pulse: 2.6 }),
  volatile: Object.freeze({ build: buildAffixVolatile, pulse: 4.8 }),
  magnetic: Object.freeze({ build: buildAffixMagnetic, pulse: 3.1 }),
  commander: Object.freeze({ build: buildAffixCommander, pulse: 1.5 }),
  hasted: Object.freeze({ build: buildAffixHasted, pulse: 3.9 }),
  cover: Object.freeze({ build: buildAffixCover, pulse: 1.9 }),
  diver: Object.freeze({ build: buildAffixDiver, pulse: 2.5 }),
  rider: Object.freeze({ build: buildAffixRider, pulse: 2.2 }),
});

export function createLawArenaDressing() {
  const bossRecords = new Map();
  const affixRecords = new Map();
  // Mesh → record side index: boundMesh is already the boundary root identity,
  // so releases probe the index instead of scanning every record per batch.
  const boundIndex = new Map();
  const affixBoundIndex = new Map();
  const room = {
    root: null, parts: [], clones: [], installedAtSim: 0, arenaId: null,
    relayWires: [], pylonPositions: [],
  };
  let stormCue = null;
  let stormLatestGeneration = 0;
  let stormLatestSerial = 0;

  function clearStormCue() {
    if (!stormCue) return;
    if (stormCue.root.parent) stormCue.root.parent.remove(stormCue.root);
    for (const material of stormCue.materials) material.dispose();
    stormCue = null;
  }

  // Geometry comes from the simulation's committed walk, never the decorative orbit wires.
  function handleStormWarning(payload, scene, onPresented, frameOrigin) {
    if (!payload || !scene || !Number.isSafeInteger(payload.wave)
      || !Number.isSafeInteger(payload.roomGeneration) || payload.roomGeneration < 1
      || !Number.isSafeInteger(payload.serial) || payload.serial < 1
      || !Number.isFinite(payload.expiresAtSim) || !Number.isFinite(payload.atSim)
      || payload.expiresAtSim <= payload.atSim || !Array.isArray(payload.segments)
      || !Array.isArray(payload.nodes) || payload.segments.length < 1 || payload.segments.length > 8
      || payload.nodes.length < 1 || payload.nodes.length > 9) return false;
    if (payload.roomGeneration < stormLatestGeneration
      || (payload.roomGeneration === stormLatestGeneration && payload.serial <= stormLatestSerial)) return false;
    if (!payload.segments.every(s => [s.ax, s.az, s.bx, s.bz].every(Number.isFinite))
      || !payload.nodes.every(n => Number.isFinite(n.x) && Number.isFinite(n.z)
        && Number.isFinite(n.radius) && n.radius > 0 && n.radius <= 100)) return false;
    clearStormCue();
    stormLatestGeneration = payload.roomGeneration;
    stormLatestSerial = payload.serial;
    const shared = sharedAssets(), materials = [];
    const warning = cloneEmissive(shared.amberMat, materials);
    warning.emissiveIntensity = 1.15;
    const root = new THREE.Group();
    const wires = [], rings = [];
    root.name = 'storm_discharge_warning';
    for (const segment of payload.segments) {
      const wire = mesh(shared.boxGeo, warning, 'storm_discharge_warning_segment');
      wire.scale.set(Math.max(1, Math.hypot(segment.bx - segment.ax, segment.bz - segment.az)), 1.5, 2.5);
      wire.position.set((segment.ax + segment.bx) / 2, 43, (segment.az + segment.bz) / 2);
      wire.rotation.y = -Math.atan2(segment.bz - segment.az, segment.bx - segment.ax);
      root.add(wire);
      wires.push(wire);
    }
    for (const node of payload.nodes) {
      const ring = mesh(shared.curbPadGeo, warning, 'storm_discharge_warning_node');
      ring.rotation.x = Math.PI / 2;
      ring.position.set(node.x, 43, node.z);
      ring.scale.setScalar(node.radius);
      root.add(ring);
      rings.push(ring);
    }
    placeInRenderFrame(root, frameOrigin);
    scene.add(root);
    stormCue = { root, materials, wave: payload.wave, roomGeneration: payload.roomGeneration,
      serial: payload.serial, expiresAtSim: payload.expiresAtSim, onPresented, presented: false, wires, rings };
    return true;
  }

  function handleStormEnd(payload) {
    if (!stormCue || !payload || payload.wave !== stormCue.wave
      || payload.roomGeneration !== stormCue.roomGeneration || payload.serial !== stormCue.serial) return false;
    clearStormCue();
    return true;
  }

  function handleStormResolve(payload) {
    if (!stormCue || !payload || payload.wave !== stormCue.wave
      || payload.roomGeneration !== stormCue.roomGeneration || payload.serial !== stormCue.serial) return false;
    if (!Number.isFinite(payload.atSim) || !Array.isArray(payload.segments) || !Array.isArray(payload.nodes)
      || payload.segments.length > stormCue.wires.length || payload.nodes.length > stormCue.rings.length
      || !payload.segments.every(s => [s.ax, s.az, s.bx, s.bz].every(Number.isFinite))
      || !payload.nodes.every(n => Number.isFinite(n.x) && Number.isFinite(n.z))) {
      clearStormCue(); return false;
    }
    if (!payload.nodes.length) { clearStormCue(); return true; }
    for (let i = 0; i < stormCue.wires.length; i++) {
      const wire = stormCue.wires[i], segment = payload.segments[i];
      wire.visible = !!segment;
      if (!segment) continue;
      wire.scale.set(Math.max(1, Math.hypot(segment.bx - segment.ax, segment.bz - segment.az)), 2, 3.5);
      wire.position.set((segment.ax + segment.bx) / 2, 43, (segment.az + segment.bz) / 2);
      wire.rotation.y = -Math.atan2(segment.bz - segment.az, segment.bx - segment.ax);
    }
    for (let i = 0; i < stormCue.rings.length; i++) {
      const ring = stormCue.rings[i], node = payload.nodes[i];
      ring.visible = !!node;
      if (node) ring.position.set(node.x, 43, node.z);
    }
    stormCue.root.name = 'storm_discharge_arc';
    stormCue.expiresAtSim = payload.atSim + 0.3;
    return true;
  }

  function resetStormPresentation() {
    clearStormCue();
    stormLatestGeneration = 0;
    stormLatestSerial = 0;
  }

  function invalidateStormPresentation() {
    if (!stormCue) return;
    const { wave, roomGeneration, serial, onPresented } = stormCue;
    clearStormCue();
    if (typeof onPresented === 'function') onPresented({ wave, roomGeneration, serial, available: false });
  }

  function releaseRoom() {
    if (room.root && room.root.parent) room.root.parent.remove(room.root);
    for (const mat of room.clones) mat.dispose();
    room.root = null;
    room.parts = [];
    room.clones = [];
    room.arenaId = null;
    room.relayWires = [];
    room.pylonPositions = [];
  }

  function handleInstall(payload, scene, frameOrigin) {
    clearStormCue();
    releaseRoom();
    if (!payload || !scene) return;
    const arenaId = payload.arenaId;
    const conveyor = payload.lawId === POWERED_CONVEYOR_RULESET;
    if (!LAW_ARENA_IDS.has(arenaId) && !conveyor) return;
    // The authored Rift already draws its two wells and radial throat. Keep the
    // old pylons and directional press on the legacy, pilot-anchored route.
    if (arenaId === LAGRANGE_ARENA_ID && payload.spaceLevel) return;
    const root = new THREE.Group();
    root.name = 'law_arena_room';
    const parts = [];
    const clones = [];

    const fields = Array.isArray(payload.fieldSpecs) ? payload.fieldSpecs : [];
    const toys = Array.isArray(payload.toySpecs) ? payload.toySpecs : [];

    // Field anchors: lagrange wells/repulsors are the pylons; cinder's cone is dressed by its
    // current mouth (deduped below) while its boss-phase ballast well gets the anchor too.
    // Cryo/Storm fields are occupancy markers (strength 0) — their furniture comes from
    // roomSpec, so zero-force markers never grow a pylon.
    for (const field of fields) {
      if (!field || !field.center) continue;
      if (!(Number.isFinite(field.strength) && field.strength !== 0)) continue;
      if (field.kind === 'cone' && (arenaId === CINDER_ARENA_ID || conveyor)) {
        const backed = toys.find((t) => t && t.kind === 'current' && t.center
          && Math.hypot(t.center.x - field.center.x, t.center.z - field.center.z) <= 12);
        if (backed) continue; // the mouth owns this anchor
      }
      const part = arenaId === MILL_ARENA_ID && field.kind === 'cone'
        ? buildGrindMouth(field, clones)
        : arenaId === HIVE_ARENA_ID
          ? buildHiveHeart(field, clones)
          : buildFieldAnchor(field, clones);
      parts.push(part);
      root.add(part.root);
    }
    for (const toy of toys) {
      // Foundry solids already render from their live bodies; the trial adds only the mouth.
      if (conveyor && toy.kind !== 'current') continue;
      let part = null;
      if (toy.kind === 'shutter' && toy.a && toy.b) part = buildShutterBar(toy, clones);
      else if (toy.kind === 'crusher' && toy.pos) part = buildCrusherPress(toy, clones);
      else if (toy.kind === 'current' && toy.center) {
        part = buildCurrentMouth(toy, arenaId === CINDER_ARENA_ID || toy.poweredCycle === true, clones);
      } else if (toy.kind === 'plate' && toy.pos) {
        part = buildBankPlate(toy, clones);
      }
      if (part) {
        parts.push(part);
        root.add(part.root);
      }
    }

    // PQ-133.09 — the law-specific rooms: Cryo's quadrant frame + coolant/manifold props,
    // Storm's pylon ring, graph wires and orbiting relays.
    const spec = payload && payload.roomSpec;
    if (arenaId === CRYO_ARENA_ID && spec && spec.at) {
      // The space stage owns the Graveyard's full silhouette and channel framing.
      if (!payload.spaceLevel) {
        const frame = buildCryoRoomFrame(spec, clones);
        parts.push(frame);
        root.add(frame.root);
      }
      const props = spec.props || { coolant: [], heat: [] };
      for (const pos of props.coolant || []) {
        const part = buildCryoProp(pos, false, clones);
        parts.push(part);
        root.add(part.root);
      }
      for (const pos of props.heat || []) {
        const part = buildCryoProp(pos, true, clones);
        parts.push(part);
        root.add(part.root);
      }
    } else if (arenaId === STORM_ARENA_ID && spec && spec.at) {
      const pylons = Array.isArray(spec.pylons) ? spec.pylons : [];
      const relays = Array.isArray(spec.relays) ? spec.relays : [];
      // Conductor wires are the conductivity graph drawn once at install — same edges the
      // sim's buildConductivityGraph produces for these nodes on this island.
      const nodes = pylons.concat(relays).map((n) => ({
        id: n.id, pos: n.pos, conductive: true,
        score: n.id && String(n.id).indexOf('relay') === 0 ? 2 : 1,
      }));
      const graph = buildConductivityGraph(nodes, {
        at: spec.at,
        islandRadius: Number.isFinite(spec.islandRadius) ? spec.islandRadius : undefined,
      });
      for (const edge of graph.edges) {
        const a = graph.nodesById.get(edge.a);
        const b = graph.nodesById.get(edge.b);
        if (!a || !b) continue;
        const wire = buildConductorWire(a.pos, b.pos, clones);
        parts.push(wire);
        root.add(wire.root);
      }
      for (let i = 0; i < pylons.length; i++) {
        const part = buildStormPylon(pylons[i], i, clones);
        parts.push(part);
        root.add(part.root);
        room.pylonPositions.push({ x: pylons[i].pos.x, z: pylons[i].pos.z });
      }
      for (let i = 0; i < relays.length; i++) {
        const part = buildStormRelay(spec.at, i, clones);
        parts.push(part);
        root.add(part.root);
        // A live feed wire per relay: allocated once, re-aimed every frame to the relay's
        // nearest graph node — the lattice visibly rewires as the relays orbit.
        const shared = sharedAssets();
        const beam = mesh(shared.boxGeo, cloneEmissive(shared.amberMat, clones), 'storm_relay_feed');
        beam.position.y = 30;
        markAnimated(beam); // updateRoom re-aims each feed beam at the nearest node every frame
        root.add(beam);
        room.relayWires.push({ relay: part, beam });
      }
    }
    room.root = root;
    room.parts = parts;
    room.clones = clones;
    room.installedAtSim = Number.isFinite(payload.installedAtSim) ? payload.installedAtSim : 0;
    room.arenaId = arenaId;
    placeInRenderFrame(root, frameOrigin);
    scene.add(root);
    // R4 — the room is fully posed at install; every child the movers do not drive (tagged
    // animated at build) gets its local matrix pinned, so updateMatrixWorld stops recomposing
    // the dressing every frame. The room root itself keeps posing via placeInRenderFrame —
    // the freeze only ever pins children. A later graft under a frozen subtree re-marks
    // through add()/attach() and walks normally until a re-freeze.
    freezeStaticChildMatrices(root);
    return parts.length;
  }

  function handleReleased() {
    clearStormCue();
    releaseRoom();
  }

  function updateRoom(simTime, frameDt, options, frameOrigin) {
    if (stormCue) {
      placeInRenderFrame(stormCue.root, frameOrigin);
      if (Number.isFinite(simTime) && simTime >= stormCue.expiresAtSim) clearStormCue();
      else if (!stormCue.presented) {
        stormCue.presented = true;
        if (typeof stormCue.onPresented === 'function') stormCue.onPresented({ wave: stormCue.wave,
          roomGeneration: stormCue.roomGeneration, serial: stormCue.serial });
      }
    }
    if (!room.root) return;
    placeInRenderFrame(room.root, frameOrigin);
    const dt = Math.max(0, frameDt || 0); // the WorldFrame dt
    const reduced = !!(options && options.reducedMotion);
    const calmFlash = !!(options && options.reducedFlash);
    const simNow = Number.isFinite(simTime) ? simTime : 0;
    const elapsed = Math.max(0, simNow - room.installedAtSim);
    const pulse = calmFlash ? 0 : 0.5 + 0.5 * Math.sin(simNow * 1.7);
    for (let i = 0; i < room.parts.length; i++) {
      const mover = room.parts[i].mover;
      if (mover) mover.call(room.parts[i], elapsed, dt, reduced, calmFlash, pulse, simNow);
    }
    // Relay feed wires: re-aim each live beam from its relay buoy to the nearest conductor
    // node — same "range + conductive" rule the graph uses, without rebuilding it per frame.
    for (let i = 0; i < room.relayWires.length; i++) {
      const rw = room.relayWires[i];
      const rp = rw.relay.root.position;
      let best = null;
      let bestD2 = STORM_CONDUCT_RANGE * STORM_CONDUCT_RANGE;
      for (let j = 0; j < room.pylonPositions.length; j++) {
        const p = room.pylonPositions[j];
        const dx = p.x - rp.x;
        const dz = p.z - rp.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= bestD2) { bestD2 = d2; best = p; }
      }
      if (!best) { rw.beam.visible = false; continue; }
      rw.beam.visible = true;
      const len = Math.max(1, Math.sqrt(bestD2));
      rw.beam.scale.set(len, 0.8, 0.8);
      rw.beam.position.set((rp.x + best.x) / 2, 30, (rp.z + best.z) / 2);
      rw.beam.rotation.y = -Math.atan2(best.z - rp.z, best.x - rp.x);
      rw.beam.material.emissiveIntensity = calmFlash ? 0.5
        : 0.5 + (reduced ? 0 : 0.3 * Math.sin(simNow * RELAY_SPARK_RATE + i));
    }
  }

  // ---- affix marks (entity-driven, same lifecycle as the boss dressing) ----

  function detachAffix(rec) {
    if (!rec) return;
    if (rec.group && rec.group.parent) rec.group.parent.remove(rec.group);
    if (rec.boundMesh && affixBoundIndex.get(rec.boundMesh) === rec) {
      affixBoundIndex.delete(rec.boundMesh);
    }
    rec.boundMesh = null;
    rec.boundParent = null;
  }

  function disposeAffix(rec) {
    detachAffix(rec);
    for (const mark of rec.marks) {
      for (const mat of mark.mats) mat.dispose();
    }
    rec.marks = [];
    rec.group = null;
  }

  /**
   * (Re)build the mark set inside the record's group: the primary rides the forward anchor,
   * the veteran second the aft anchor, and a dark collar joins a pair. Old marks release
   * their clone materials — a late second stamp never re-clones the primary's seams.
   */
  function rebuildAffixMarks(rec, entity) {
    if (!rec.group) {
      rec.group = new THREE.Group();
      rec.group.name = AFFIX_MARK_ROOT;
      rec.group.scale.setScalar(0.0001);
    }
    for (const mark of rec.marks) {
      if (mark.group && mark.group.parent) mark.group.parent.remove(mark.group);
      for (const mat of mark.mats) mat.dispose();
    }
    rec.marks = [];
    const staleBand = rec.group.getObjectByName(AFFIX_VETERAN_BAND_NAME);
    if (staleBand) rec.group.remove(staleBand);

    const ids = [];
    if (AFFIX_MARKS[rec.affix1]) ids.push(rec.affix1);
    if (rec.affix2 && rec.affix2 !== rec.affix1 && AFFIX_MARKS[rec.affix2]) ids.push(rec.affix2);
    const r = Math.max(8, entity.radius || entity.collisionRadius || 40);
    const anchors = ids.length > 1 ? [AFFIX_ANCHOR_PRIMARY, AFFIX_ANCHOR_SECOND] : [AFFIX_ANCHOR_PRIMARY];
    const deck = ids.length > 1 ? AFFIX_MARK_DECK_VETERAN : AFFIX_MARK_DECK;
    for (let i = 0; i < ids.length; i++) {
      const spec = AFFIX_MARKS[ids[i]];
      const mats = [];
      const built = spec.build(r, mats);
      built.group.position.set(anchors[i] * r, deck * r, 0);
      rec.group.add(built.group);
      rec.marks.push({ id: ids[i], group: built.group, mats, tick: built.tick || null, pulse: spec.pulse });
    }
    if (ids.length > 1) {
      const shared = sharedAssets();
      const band = mesh(shared.curbPadGeo, shared.darkMat, AFFIX_VETERAN_BAND_NAME);
      band.rotation.x = Math.PI / 2;
      band.scale.setScalar(r * 0.52);
      band.position.y = r * 0.28;
      rec.group.add(band);
    }
    // R4 — freeze after the last positioning write (the anchors above, the band): the mark
    // groups and band are posed once per rebuild; the ticks' nodes are tagged animated. The
    // record root itself stays live — updateAffixMarks scales it in and flings it out.
    freezeStaticChildMatrices(rec.group);
  }

  /**
   * The per-frame half, driven from updateBossDressing's visit: read the stamps the elites
   * runtime wrote, keep the mark set honest, animate, release on kill. Reads entity.data
   * only — presentation never rewrites the stamp.
   */
  function updateAffixMarks(entity, mesh_, simTime, frameDt, options) {
    const data = entity.data;
    const affix1 = data && typeof data.swarmAffix === 'string' ? data.swarmAffix : null;
    const affix2 = data && typeof data.swarmAffix2 === 'string' ? data.swarmAffix2 : null;
    let rec = affixRecords.get(entity.id);
    if (!affix1 && !affix2) {
      if (rec) { disposeAffix(rec); affixRecords.delete(entity.id); }
      return;
    }
    if (!rec) {
      rec = {
        affix1: null, affix2: null,
        boundMesh: null, boundParent: null, group: null, marks: [],
        phase: 'build', clock: 0, releaseClock: 0,
      };
      affixRecords.set(entity.id, rec);
    }
    if (rec.affix1 !== affix1 || rec.affix2 !== affix2) {
      rec.affix1 = affix1;
      rec.affix2 = affix2;
      rebuildAffixMarks(rec, entity);
    }
    if (rec.phase === 'done' || !rec.group) return;
    const parent = (mesh_.userData && mesh_.userData.hull) || mesh_;
    if (rec.boundMesh !== mesh_ || rec.boundParent !== parent) {
      detachAffix(rec);
      parent.add(rec.group);
      recordMountedRootForUnreadyScan(rec.group);
      // R4 — same re-freeze as the boss bind: the pass re-composes and re-dirties every
      // frozen child, so an explicit world read right after the re-seat reads fresh.
      freezeStaticChildMatrices(rec.group);
      rec.boundMesh = mesh_;
      rec.boundParent = parent;
      const displaced = affixBoundIndex.get(mesh_);
      // A mesh re-seat steals the index entry — clear the displaced owner's bound field.
      if (displaced && displaced !== rec) {
        displaced.boundMesh = null;
        displaced.boundParent = null;
      }
      affixBoundIndex.set(mesh_, rec);
    }
    // Authored ships scale `hull` by entity.radius (shipKit finalizeShip); divide back so
    // world-unit dressing matches the hull 1:1 on both procedural (scale=1) and authored hulls.
    const invParentScale = 1 / Math.max(0.01, Math.abs(parent.scale?.x || 1));

    const reduced = !!(options && options.motionReduce);
    const calmFlash = !!(options && options.flashReduce);
    const life = entity.occupantGeneration ?? null;
    const rideActive = entity.alive !== false && (data?.swarmRideTellLife != null
      ? data.swarmRideTellLife === life && data.swarmRideActive === true
      : !!data?.swarmRide && data.swarmRide.life === life);
    const coverActive = entity.alive !== false && !!data?.swarmCover
      && data.swarmCover.life === life;
    const diveActive = entity.alive !== false && !!data?.swarmDive
      && data.swarmDive.life === life;
    const dt = Math.max(0, frameDt || 0);
    const simNow = Number.isFinite(simTime) ? simTime : 0;
    rec.clock += dt;
    if (rec.phase !== 'release' && entity.alive === false) {
      rec.phase = 'release';
      rec.releaseClock = 0;
    }

    if (rec.phase === 'build' || rec.phase === 'spin') {
      const buildT = Math.min(1, rec.clock / BUILD_S);
      rec.group.scale.setScalar(Math.max(0.0001, easeOutCubic(buildT)) * invParentScale);
      for (let i = 0; i < rec.marks.length; i++) {
        const mark = rec.marks[i];
        if (mark.tick) mark.tick(mark, simNow, dt, reduced,
          (mark.id === 'rider' && rideActive) || (mark.id === 'cover' && coverActive)
          || (mark.id === 'diver' && diveActive));
        for (const mat of mark.mats) {
          mat.emissiveIntensity = calmFlash
            ? 0.7
            : 0.7 + (reduced ? 0 : 0.4 * Math.sin(simNow * mark.pulse + i * 1.7));
        }
      }
      if (rec.phase === 'build' && buildT >= 1) rec.phase = 'spin';
    } else if (rec.phase === 'release') {
      rec.releaseClock += dt;
      const rt = Math.min(1, rec.releaseClock / RELEASE_S);
      for (const mark of rec.marks) {
        if (mark.tick) mark.tick(mark, simNow, dt, reduced);
        for (const mat of mark.mats) mat.emissiveIntensity = Math.max(0.08, 1.1 * (1 - rt));
      }
      rec.group.scale.setScalar(Math.max(0.0001, 1 - rt) * invParentScale);
      rec.group.position.y += RELEASE_FLING_WU * dt * rt * invParentScale;
      if (rt >= 1) {
        detachAffix(rec);
        rec.phase = 'done';
      }
    }
  }

  // ---- boss dressing (entity-driven, crown-style lifecycle) ----

  function detachBoss(rec) {
    if (!rec) return;
    if (rec.group && rec.group.parent) rec.group.parent.remove(rec.group);
    // Ownership-checked: a displaced entry now names a different rec — its
    // live mapping must survive this detach.
    if (rec.boundMesh && boundIndex.get(rec.boundMesh) === rec) boundIndex.delete(rec.boundMesh);
    rec.boundMesh = null;
    rec.boundParent = null;
  }

  function disposeBoss(rec) {
    detachBoss(rec);
    for (const mat of rec.clones) mat.dispose();
    rec.clones = [];
    rec.group = null;
  }

  function updateBossDressing(entity, mesh_, simTime, frameDt, options) {
    if (!entity || entity.id == null || !mesh_) return;
    // The elite's affix marks ride this same visit — a champion boss can carry both layers.
    updateAffixMarks(entity, mesh_, simTime, frameDt, options);
    const kind = bossDressingKindFor(entity, options && options.arenaId);
    let rec = bossRecords.get(entity.id);
    if (!kind) {
      if (rec) { disposeBoss(rec); bossRecords.delete(entity.id); }
      return;
    }
    // Reused entity IDs across in-session runs can switch arena boss role — rebuild cleanly.
    if (rec && rec.kind !== kind) {
      disposeBoss(rec);
      bossRecords.delete(entity.id);
      rec = null;
    }
    if (!rec) {
      rec = {
        kind, boundMesh: null, boundParent: null, group: null, drums: null, seamMat: null,
        hook: null, clones: [], tick: null, phase: 'build', clock: 0, spinAngle: 0, releaseClock: 0,
      };
      bossRecords.set(entity.id, rec);
    }
    if (rec.phase === 'done') return;
    const parent = (mesh_.userData && mesh_.userData.hull) || mesh_;
    // Authored-ship admission repoints mesh_.userData.hull from the hidden fallback to the live
    // authored hull while keeping mesh_ identical — re-seat on parent change as well as mesh change.
    if (rec.boundMesh !== mesh_ || rec.boundParent !== parent) {
      detachBoss(rec);
      if (!rec.group) {
        const built = BOSS_BUILDERS[kind](
          Math.max(8, entity.radius || entity.collisionRadius || 40), rec.clones);
        rec.group = built.group;
        rec.drums = built.drums;
        rec.seamMat = built.seamMat;
        rec.hook = built.hook || null;
        rec.tick = built.tick || null;
      }
      parent.add(rec.group);
      recordMountedRootForUnreadyScan(rec.group);
      // R4 — pin the assembly's static children (drums/tick nodes are tagged animated). Runs
      // on re-seat too, where its real value is the re-compose/re-dirty: every frozen child's
      // matrixWorldNeedsUpdate is set again, so an explicit world read right after the
      // re-seat reads fresh.
      freezeStaticChildMatrices(rec.group);
      rec.boundMesh = mesh_;
      rec.boundParent = parent;
      const displaced = boundIndex.get(mesh_);
      // A mesh re-seat steals the index entry — clear the displaced owner's
      // bound field so its later detach can't delete our live mapping.
      if (displaced && displaced !== rec) {
        displaced.boundMesh = null;
        displaced.boundParent = null;
      }
      boundIndex.set(mesh_, rec);
    }
    // Authored ship hulls carry scale = entity.radius (shipKit finalizeShip); normalize so
    // radiusWu-sized boss superstructures render at exact world scale on both authored & test hulls.
    const invParentScale = 1 / Math.max(0.01, Math.abs(parent.scale?.x || 1));

    const reduced = !!(options && options.motionReduce);
    const calmFlash = !!(options && options.flashReduce);
    const dt = Math.max(0, frameDt || 0); // the WorldFrame dt
    rec.clock += dt;
    const alive = entity.alive !== false;
    if (rec.phase !== 'release' && !alive) {
      rec.phase = 'release';
      rec.releaseClock = 0;
    }
    const spin = BOSS_SPIN_RATES[kind] || VANE_SPIN;
    const spinRate = reduced ? spin[1] : spin[0];

    if (rec.phase === 'build' || rec.phase === 'spin') {
      const buildT = Math.min(1, rec.clock / BUILD_S);
      const s = easeOutCubic(buildT);
      rec.group.scale.setScalar(Math.max(0.0001, s) * invParentScale);
      rec.spinAngle += spinRate * Math.min(1, buildT * 1.5) * dt;
      driveBossDrums(rec);
      if (rec.tick) rec.tick(rec, simTime, dt, reduced, calmFlash);
      if (rec.seamMat) {
        rec.seamMat.emissiveIntensity = calmFlash
          ? 0.8
          : 0.35 + buildT * 0.75 + (reduced ? 0 : 0.15 * Math.sin(simTime * 1.9));
      }
      if (rec.hook) {
        rec.hook.rotation.z = reduced ? 0 : 0.12 * Math.sin(simTime * 0.9);
      }
      if (rec.phase === 'build' && buildT >= 1) rec.phase = 'spin';
    } else if (rec.phase === 'release') {
      rec.releaseClock += dt;
      const rt = Math.min(1, rec.releaseClock / RELEASE_S);
      rec.spinAngle += spinRate * (1 - rt) * dt;
      driveBossDrums(rec);
      if (rec.tick) rec.tick(rec, simTime, dt, reduced, calmFlash);
      rec.group.scale.setScalar(Math.max(0.0001, 1 - rt) * invParentScale);
      rec.group.position.y += RELEASE_FLING_WU * dt * rt * invParentScale;
      if (rec.seamMat) rec.seamMat.emissiveIntensity = Math.max(0.08, 1.1 * (1 - rt));
      if (rt >= 1) {
        detachBoss(rec);
        rec.phase = 'done';
      }
    }
  }

  function releaseEntityMesh(entityId) {
    const rec = bossRecords.get(entityId);
    if (rec) detachBoss(rec);
    const affixRec = affixRecords.get(entityId);
    if (affixRec) detachAffix(affixRec);
  }

  function releaseMesh(mesh_) {
    if (!mesh_) return;
    detachBoss(boundIndex.get(mesh_));
    detachAffix(affixBoundIndex.get(mesh_));
  }

  // Batched twin for mass-despawn sweeps: O(pending.size) via the index.
  function releaseMeshSet(meshes) {
    if (!meshes || meshes.size === 0) return;
    for (const mesh_ of meshes) {
      detachBoss(boundIndex.get(mesh_));
      detachAffix(affixBoundIndex.get(mesh_));
    }
  }

  function prune(activeEntityIds) {
    if (!activeEntityIds || typeof activeEntityIds.has !== 'function') return;
    for (const id of bossRecords.keys()) {
      if (!activeEntityIds.has(id)) {
        disposeBoss(bossRecords.get(id));
        bossRecords.delete(id);
      }
    }
    for (const id of affixRecords.keys()) {
      if (!activeEntityIds.has(id)) {
        disposeAffix(affixRecords.get(id));
        affixRecords.delete(id);
      }
    }
  }

  function peekRoom() {
    return room.root ? {
      root: room.root, parts: room.parts, arenaId: room.arenaId,
      relayWires: room.relayWires, pylonPositions: room.pylonPositions,
    } : null;
  }

  function peekBoss(entityId) {
    return bossRecords.get(entityId) || null;
  }

  function peekAffix(entityId) {
    return affixRecords.get(entityId) || null;
  }

  return {
    handleInstall, handleReleased, handleStormWarning, handleStormResolve, handleStormEnd,
    resetStormPresentation, invalidateStormPresentation, updateRoom,
    updateBossDressing, releaseEntityMesh, releaseMesh, releaseMeshSet, prune,
    peekRoom, peekBoss, peekAffix,
  };
}

export const globalLawArenaDressing = createLawArenaDressing();
