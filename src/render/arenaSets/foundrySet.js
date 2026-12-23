import * as THREE from 'three';
import { createStaticWorldCells } from '../staticWorldCells.js';
import { ANISOTROPY_MAX } from '../canvasTextureStore.js';
import { foundryPlateShape } from '../../data/foundryPlate.js';
import {
  FOUNDRY_CRUSHER_PRESS,
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATEHOUSE, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z,
  FOUNDRY_HALL_SIDES, FOUNDRY_OBSTACLE_KINDS, FOUNDRY_WALL_TOP_Y,
} from '../../data/foundryHall.js';
import { setBackdropSuppressed } from '../backdropSuppression.js';
import { FOUNDRY_GATE_BACK_X, FOUNDRY_GATE_LAMP_S } from '../../data/foundryHall.js';
import { setCameraOccluderFloor } from '../cameraOccluders.js';
import { hash32 } from '../../core/rng.js';
import { DISC_BLACKOUT_S } from '../../data/saucer.js';
import { gpuParticlePoolForScene, setSceneParticleFloor } from '../vfx/gpuParticlePool.js';
import { createHallShafts } from '../post/hallShafts.js';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';
import {
  FOUNDRY_GRATE_TOP_Y, FOUNDRY_HEARTH_LANES, FOUNDRY_LEVEL_PLAN, FOUNDRY_PRESS_BED_GAPS, LEVEL_COLORS, buildFoundryLevelRows,
  foundryOccupancyBoxes,
} from './foundryLevelArchitecture.js';
import { FOUNDRY_LIGHT } from '../../data/lookMoods.js';
import { FOUNDRY_ARENA_ID } from '../../data/swarmArenaLayout.js';
import { machinedBoxGeometry } from '../arenaFinish.js';
import { loadAuthoredPart } from '../assetLoader.js';
import { getAssetResidency } from '../residencyManager.js';
import { isReleaseAssetMode } from '../releaseMode.js';
import { buildFoundryBillet, instantiatePackagedPrimitives } from '../visualFactory.js';
import { rehydrateDetachedGeometries, retainPackageGeometryCpu } from '../packageCpuDetach.js';
import { createFoundryStartPressMotion } from './foundryStartPressMotion.js';
import {
  PRESS_BEACON_SCALE_ALONG_X, PRESS_BEACON_SCALE_ALONG_Z,
  buildPressFrameRows, buildPressJawGeometry, buildPressTellBarRows,
} from './foundryPressMachinery.js';
import { createFoundryDoorMotion } from './foundryDoorMotion.js';
import { loadFoundryProps } from './foundryPropBake.js';
import { loadFoundryLightBake } from './foundryLightBakeClient.js';
import { createFoundryStoredLightDirection } from './foundryStoredLightDirection.js';
import { createFoundryEscapementGeometry } from './foundryEscapementGeometry.js';
import { createFoundryHeatGeometry, heatBox, heatCrust, heatFan, heatLane, heatTears } from './foundryHeatGeometry.js';
import { FOUNDRY_NIGHT_STEEL_TEXTURE, STEEL, publishSteelSheet, withSteelIslands } from './foundrySteelSheet.js';
import { forEachFoundryPlate, writeFoundryUnderfloor } from './foundryUnderfloor.js';
import { createFoundryStoredLight, makeFoundryBodyLightMaterial, makeFoundryStoredLightMaterial } from './foundryStoredLightMaterial.js';
import { createFoundryBreaches } from './foundryBreach.js';
import { bindFoundryStaticGeometry, createFoundryStaticSectorVisibility, foundryStaticSectorRanges } from './foundryStaticIndexPrefix.js';
import { lookupAsset } from '../assetIndex.js';
import { takeCachedStaticBatchGeometry, rememberStaticBatchGeometry, retainStaticBatchGeometry } from '../staticBatchGeometryCache.js';
import { partitionFoundryStaticChunks } from './foundryStaticSectors.js';
import { createFoundryTallyBoard, tallyBoardPulseAt } from './foundryTallyBoard.js';
import { foundryBackdropForRound } from '../../data/swarmArenaLadder.js';
import { FOUNDRY_LIVE_PRESS_IDS, FOUNDRY_STENCIL_TEXTURE_PATH, buildFoundryStencilGeometry, foundryStencilRows, createFoundryBackdrop,
  foundryRamFootprint, bindFoundryRamPaint, machineFootprints } from './foundryStencils.js';
import { circuitSignageRows } from './spaceArenaKit.js';
import { foundryMachinePhase } from '../../data/foundryMachineCycle.js';
import { crusherPhase } from '../../data/arenaModuleLibrary.js';
import { FOUNDRY_ESCAPEMENT, foundryEscapementTurn } from '../../data/environmentalMachinery.js';
import { FOUNDRY_BILLET, FOUNDRY_CRANE, foundryCraneTrolleyZ, foundryEscapementToy } from '../../data/foundryArenaPlan.js';
import { foundryGroundEventSpec } from './foundryEventLight.js';
import { createFoundryBossLook } from './foundryBossLook.js';
import { bossOf } from '../../systems/capitalBossRecord.js';
import { FOUNDRY_SIGHTLINE_ROW_TEST, foundryRowBlocksSightline, createMovingRowSightlineCutaway } from '../foundrySightlineCutaway.js';
import { nocturneForScene } from '../nocturne/bridge.js';
import { disposeSubtree } from '../disposeSubtree.js';
import { visitStandInBatchMeshes } from '../standInBatch.js';
import { markWideReceiver } from '../opaqueStateSort.js';
import { preloadThemedRocks } from './spaceStageSet.js';

export const FOUNDRY_PAINT_LIGHT_RESPONSE = 0.35;
export const FOUNDRY_DECK_LIGHT_RESPONSE = 1.9;
// Night Shift: a dark, near-neutral worn plate. The colour in the room belongs to the lamps and the fires, so the
// open deck stays quiet under the hulls and the heat at the machines has something dark to land on.
export const FOUNDRY_DECK_ALBEDO_LINEAR = 0.12;
/** Extra irradiance on standing structure, over the hemisphere fill and its third of the pools. */
export const FOUNDRY_STRUCTURE_FILL = 0.62;
export const FOUNDRY_GRATING_ALBEDO_LINEAR = 0.06;
/** The deck plate map: ONE scuffed plate per tile, gasket on all four edges (the plate UVs run 0..1). */
export const FOUNDRY_DECK_TEXTURE = 'assets/background/foundry-deck-x3.webp';
/** Mean linear luminance of the decoded deck plate tile (foundry-deck-x3.webp). */
export const FOUNDRY_WORN_STEEL_MEAN = 0.261;
/** The joints are well under the plate and never below 0.03 linear, so they read as lines, not holes. */
export const FOUNDRY_GROUT_ALBEDO_LINEAR = 0.0455;
const foundryGroutColor = () => new THREE.Color(0.9, 0.97, 1).multiplyScalar(FOUNDRY_GROUT_ALBEDO_LINEAR / (0.2126 * 0.9 + 0.7152 * 0.97 + 0.0722));
const DECK_FINISH_HUES = [0x43413f, 0x484441, 0x41403e, 0x464442, 0x444241];
const linearLuminance = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** The five plate finishes: the authored hues, scaled so plate x map lands on the albedo constant. */
export function foundryDeckAlbedoFinishes(target = FOUNDRY_DECK_ALBEDO_LINEAR) {
  const hues = DECK_FINISH_HUES.map(hex => new THREE.Color(hex));
  const mean = hues.reduce((sum, c) => sum + linearLuminance(c), 0) / hues.length;
  const scale = target / FOUNDRY_WORN_STEEL_MEAN / mean;
  return hues.map(c => c.multiplyScalar(scale).getHex());
}

// Old machine paint, bay by bay, worn back to the plate: primer red, faded ochre and shop green.
const DECK_PAINT_HUES = [0x5b3a30, 0x6b4827, 0x38473f];
/** Every colour a plate can wear: the five steels first, then the paints on the same scale. */
export function foundryDeckPalette() {
  const steel = foundryDeckAlbedoFinishes();
  const gain = 4; // a plate's colour is multiplied by its tile, whose mean is well under one
  return { steel, paint: DECK_PAINT_HUES.map(hex => new THREE.Color(hex).multiplyScalar(gain).getHex()) };
}

const bodyTintOwners = new WeakMap();

export function releaseFoundryBodyTint(mesh) {
  bodyTintOwners.get(mesh)?.(mesh);
}

function releaseDisposedBodyTint({ target }) {
  releaseFoundryBodyTint(target);
}

/** The factory floor's top (FOUNDRY-HALL-1): one height for the deck, the props and the sim. */
export const FOUNDRY_DECK_Y = FOUNDRY_FLOOR_TOP_Y;
const BAY = 130;
const BELT_LENGTH = 314;
const BELT_HEIGHT = 13;
const CRATES_PER_BELT = 6;
const BANK_CAPACITY = 8;
const PROP_ROOT = 'assets/ships/parts/places/';
const RELEASE_PROP_ROOT = 'assets/ships/release/parts/places/';
// The floor runs to the walls and on past them under the structure, fading to dark.
const FLOOR_APRON_X = 700;
const FLOOR_APRON_NORTH = 650;
const FLOOR_APRON_SOUTH = 520;

// Two recessed conveyors carry cargo across the wing floors at the middle partition gaps (belt
// top flush with the floor, so ships hover over them and nothing on them pokes through the play
// plane); the bays' own conveyor runs stand on the floor as solid machines.
const CONVEYORS = [-1, 1].map(side => ({
  x: side * 1525, z: -60, yaw: Math.PI / 2, fit: BELT_LENGTH,
  y: FOUNDRY_DECK_Y - BELT_HEIGHT + 1, height: BELT_HEIGHT,
}));
// Tall authored machinery stands past the far (south) wall, where the camera sees it over the
// wall (the camera sits on the north side: +z is screen up).
const RACKS = [
  { x: -2250, z: FOUNDRY_HALL_HALF_Z + 150, yaw: Math.PI, fit: 91 },
  { x: -950, z: FOUNDRY_HALL_HALF_Z + 160, yaw: Math.PI, fit: 91 },
  { x: 1150, z: FOUNDRY_HALL_HALF_Z + 150, yaw: Math.PI, fit: 91 },
  { x: 2300, z: FOUNDRY_HALL_HALF_Z + 160, yaw: Math.PI, fit: 91 },
];
const GANTRIES = [
  { x: -300, z: FOUNDRY_HALL_HALF_Z + 175, yaw: Math.PI, fit: 95 },
  { x: 1750, z: FOUNDRY_HALL_HALF_Z + 175, yaw: 0, fit: 95 },
];
// Hall-local seat of every hall piece, so the set finds the hall's centre from any live piece.
const HALL_LOCAL = new Map(FOUNDRY_LEVEL_PLAN.solids.map(toy => [toy.id, toy.local]));
const LEVEL_ROWS = buildFoundryLevelRows(FOUNDRY_LEVEL_PLAN);
const STENCIL_ROWS = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
/**
 * This hall is room 1 of Kiln's circuit: its number stencilled on the gatehouse wall in line with the crews' tag, on
 * whichever side of the tag the wall leaves wider. The same rows dress the open-space gates, so all three rooms
 * number their gates alike. Called at build time, never at module load: the kit reaches this file through the deck
 * helpers, so neither may run the other while the modules are still loading.
 */
export function foundryCircuitRows() {
  const tag = STENCIL_ROWS.find(row => row.wall);
  if (!tag) return [];
  const g = FOUNDRY_GATEHOUSE;
  const size = 44;
  const gap = 5;
  const side = tag.x > g.x ? -1 : 1; // the tag sits off centre: the numeral takes the wider side
  return circuitSignageRows({
    arenaId: FOUNDRY_ARENA_ID,
    gates: [{ id: 'foundry_gatehouse', face: { x: tag.x + side * (tag.size / 2 + gap + size / 2), y: tag.y, z: g.z - g.hz, size } }],
  });
}
// Each painted machine's amber work-light: the same footprints the chevrons ring, so the light, the paint and the
// kill zone cannot disagree. `machine` is the plan row for the clocked ones (hearth, smelters); presses read their motion.
const WARNING_LIGHTS = machineFootprints(FOUNDRY_LEVEL_PLAN).map(fp => ({
  ...fp, reach: Math.max(fp.halfX, fp.halfZ) + 36, machine: FOUNDRY_LEVEL_PLAN.machines.find(m => m.id === fp.id && m.kind !== 'press'),
}));
// The work-light ramps up fast, then pulses on the existing machine clock with a
// distinct dark gap (level 0) between scheduled pulses until the surge cuts it;
// pulse peaks stay at the old full 1.0 after the ramp. Steady under reduced flashing.
export const warningLevel = (age, flashReduce) => Math.min(1, age / 0.25) * (flashReduce ? 0.85 : Math.max(0, Math.sin(age * 18)));
const LIVE_PRESS_LAYOUT = [...FOUNDRY_LIVE_PRESS_IDS].map(id => {
  const press = FOUNDRY_LEVEL_PLAN.presses.find(row => row.id === id);
  const columns = FOUNDRY_LEVEL_PLAN.solids.filter(toy => toy.pressId === id);
  const lamps = LEVEL_ROWS.lamps.filter(([x, y, z]) => columns.some(column =>
    x === column.local.x && z === column.local.z && y === column.top + 1));
  return { press, lamps };
});
const LIVE_PRESS_LAMP_ROWS = LIVE_PRESS_LAYOUT.flatMap(layout => layout.lamps);
const PRESS_FRAME_ROWS = buildPressFrameRows(LIVE_PRESS_LAYOUT);
const PRESS_TELL_BAR_ROWS = buildPressTellBarRows(LIVE_PRESS_LAYOUT);
const PRESS_LAMP_COLORS = Object.freeze({
  off: new THREE.Color(0x000000),
  amber: new THREE.Color(0xffa13b),
  red: new THREE.Color(0xff3025),
});

// fh2-x-art-foundry: the press reads as teeth coming down through slats with live light in the gaps. The die beds
// and the smelter mouth grates are real slat faces with real openings (the slat strip's own texels on each slat,
// nothing drawn over a gap), each over a strip of the live heat glow; the live rams carry the toothed rack face,
// one tooth over each gap of the bed below.
export const FOUNDRY_PRESS_SLATS_TEXTURE = 'assets/background/foundry-press-slats-x3.webp';
export const FOUNDRY_PRESS_SLIDER_TEXTURE = 'assets/background/foundry-press-slider-x3.webp';
// The slat strip (1024 x 128) has a slat every 64 px, centred on multiples of 64 (half slats at both ends). Each slat's
// measured columns, so a slat face takes exactly its own texels and the black gaps become openings.
const SLAT_SPANS_PX = [[0, 16], [49, 81], [113, 147], [179, 212], [242, 277], [307, 341], [374, 408], [438, 468],
  [499, 531], [561, 593], [623, 657], [687, 718], [750, 783], [815, 848], [878, 910], [942, 974], [1006, 1023]];
const SLAT_PERIOD_PX = 64;
// Rows 0-19 are the ochre-striped rail, rows 107-127 the bolted rail; the slats run between them.
const SLAT_TOP_RAIL = 20 / 128;
const SLAT_BOTTOM_RAIL = 21 / 128;
// The rack strip: twelve ivory teeth, the first centred 47 px in, one every 84.8 px.
const RACK_FIRST_TOOTH_PX = 47;
const RACK_TOOTH_PITCH_PX = 84.8;
// Slats are dark navy steel: the gain lifts them to read as steel beside the deck plate, not as holes.
const GRATE_GAIN = 1.6;
// Ivory teeth sit near paint brightness; held under it so the rack stays a steel face under the stencils.
const RACK_GAIN = 0.8;
// The rack face rides just above the ram top and under the ram's stencilled stripe (0.12 up).
const RACK_LIFT = 0.06;
// fh2-x-foundry-art-2: the heat under a press's slats is the press's warning, so a press bed is cold steel at rest
// (the gaps hold only a faint warm seam) and heats only on its own stroke: red climbing through the warning, white-hot
// on the stroke, cooling as the ram lifts. Gantry presses stay cold; red under a press means it fires.
export const GRATE_GLOW_HEX = Object.freeze({ cold: 0x221009, warning: 0xff3325, surge: 0xffefd2 });
const GRATE_GLOW_Y = FOUNDRY_DECK_Y + 0.15;
const grateCold = new THREE.Color(GRATE_GLOW_HEX.cold);
const grateWarning = new THREE.Color(GRATE_GLOW_HEX.warning);
/**
 * A live press bed's glow for its stroke frame (foundryStartPressMotion: `phase`, `lamp`, `heat`), into `out`.
 * The warning lamp's off beats dim the climbing heat rather than drop it, so the bed pulses hotter and hotter.
 */
export function pressBedGlow(frame, out) {
  if (frame?.phase === 'surge') return out.setHex(GRATE_GLOW_HEX.surge);
  const heat = Number.isFinite(frame?.heat) ? frame.heat : 0;
  const level = frame?.phase !== 'warning' ? 0.6 * heat
    : frame.lamp === 'red' ? 0.4 + 0.6 * heat : 0.2 + 0.4 * heat;
  return out.copy(grateCold).lerp(grateWarning, level);
}

/** Open floor just outside a smelter's glowing face. Any nearer and the light starts inside the furnace and is masked. */
const smelterMouthZ = machine => machine.z - 6;

// A banked hearth: dull red-orange in the slots, brighter as the round's furnace swells.
const HEARTH_HEX = Object.freeze({ idle: 0xbf491a, swell: 0xe8762a });
const SMELTER_IDLE_HEX = 0x6c231b;

/** The glow under one grate's open slat span (between its rails): a heat row, hall-local. */
function grateGlowRow(grate) {
  const across = grate.depth * (1 - SLAT_TOP_RAIL - SLAT_BOTTOM_RAIL);
  const centre = grate.depth * (SLAT_BOTTOM_RAIL - SLAT_TOP_RAIL) / 2;
  // A bed of coals: each gap burns unevenly along its length and cools against both rails.
  const positions = [], gains = [], index = [];
  const bands = [.08, .55, .95, 1, .95, 1, .9, .5, .08];
  const columns = 2 * grate.gaps + 1;
  for (let j = 0; j < bands.length; j++) {
    const v = centre + across * (j / (bands.length - 1) - .5);
    for (let i = 0; i < columns; i++) {
      const u = grate.length * (i / (columns - 1) - .5);
      const k = gains.length;
      positions.push(grate.x + (grate.alongX ? u : v), GRATE_GLOW_Y, grate.z + (grate.alongX ? v : -u));
      const coal = .5 + .5 * Math.sin(i * 5.1 + j * 1.7) * Math.sin(i * 2.3 - j * 2.6);
      gains.push((i % 2 ? 1.5 : .05) * bands[j] * (.1 + .9 * coal * coal));
      if (i && j) index.push(k - columns - 1, k - 1, k, k, k - columns, k - columns - 1);
    }
  }
  return { positions, gains, index };
}

/**
 * Every surface of the hall that burns, as rows of one merged mesh: the hearth's lanes, each smelter's mouth, crown and
 * grate, the lift shaft behind the gate, and a row under every press bed. `fixtures` are the machines that flare on the hall clock (their span of rows);
 * `pressRow` is the live presses' own row.
 */
function foundryHeatRows() {
  const rows = [];
  const fixtures = [];
  const pressRow = new Map();
  for (const machine of FOUNDRY_LEVEL_PLAN.machines) {
    if (machine.kind === 'press') continue;
    const first = rows.length;
    if (machine.kind === 'hearth') {
      const { count, pitch, width, length, lift } = FOUNDRY_HEARTH_LANES;
      for (let i = 0; i < count; i++) rows.push(heatLane((i - (count - 1) / 2) * pitch, FOUNDRY_DECK_Y + lift, width, length, i));
    } else {
      // The mouth's face, and the live heat that shows through the slat grate in front of it.
      rows.push(heatBox([machine.x, FOUNDRY_DECK_Y + 11, machine.z - 14.25, 44, 12, 1.4]));
      const { hz, top } = FOUNDRY_OBSTACLE_KINDS.smelter;
      rows.push(heatCrust(machine.x, top + 0.5, machine.z - hz - 15, 46, 46, rows.length));
      const grate = LEVEL_ROWS.grates.find(row => row.kind === 'smelter' && row.id === machine.id);
      if (grate) rows.push(grateGlowRow(grate));
    }
    fixtures.push({ machine, first, end: rows.length, last: -1 });
  }
  // Every press bed has its heat row under the slats, cold; the live presses' rows follow their stroke.
  for (const grate of LEVEL_ROWS.grates) {
    if (grate.kind !== 'press') continue;
    pressRow.set(grate.id, rows.length);
    rows.push(grateGlowRow(grate));
  }
  // The lift shaft's fire, through the torn back wall of the gatehouse: seen when the door stands open.
  const gate = FOUNDRY_GATEHOUSE;
  const shaftRow = rows.push(heatTears(FOUNDRY_GATE_BACK_X - gate.dir * (gate.wall + 0.6), FOUNDRY_DECK_Y + 0.5, gate.z,
    gate.doorHalfWidth * 1.8, 26, -gate.dir)) - 1;
  return { rows, fixtures, pressRow, shaftRow };
}

/** Up-facing quads (x0..x1, z0..z1) with per-corner UVs, wound to face up, in one geometry with a colour lane. */
function quadGeometry(quads, gain, name) {
  const positions = new Float32Array(quads.length * 12);
  const normals = new Float32Array(quads.length * 12);
  const uvs = new Float32Array(quads.length * 8);
  const colors = new Float32Array(quads.length * 12).fill(gain);
  const indices = new Uint32Array(quads.length * 6);
  quads.forEach(({ x0, x1, z0, z1, y, uv }, i) => {
    [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(([x, z], k) => {
      positions.set([x, y, z], i * 12 + k * 3);
      normals[i * 12 + k * 3 + 1] = 1;
      uvs.set(uv[k], i * 8 + k * 2);
    });
    const b = i * 4;
    indices.set([b, b + 2, b + 1, b, b + 3, b + 2], i * 6);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = name;
  return geometry;
}

/** One grate-local rectangle (a along the slats' repeat, d across) placed in the hall, with its strip UVs. */
function grateQuad(grate, a0, a1, d0, d1, u0, u1, v0, v1) {
  const { x, z, alongX } = grate;
  // Corners in quad order (x0,z0), (x1,z0), (x1,z1), (x0,z1): u follows the slats' repeat axis, v runs across.
  return alongX
    ? { x0: x + a0, x1: x + a1, z0: z + d0, z1: z + d1, y: FOUNDRY_GRATE_TOP_Y, uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }
    : { x0: x + d0, x1: x + d1, z0: z + a0, z1: z + a1, y: FOUNDRY_GRATE_TOP_Y, uv: [[u0, v0], [u0, v1], [u1, v1], [u1, v0]] };
}

/** Every slat grate as real faces: two rails the full length and one face per slat, the gaps between them open. */
export function buildSlatGrateGeometry(grates = LEVEL_ROWS.grates) {
  const quads = [];
  for (const grate of grates) {
    const { length: L, depth: D, gaps } = grate;
    const pitch = L / gaps;
    const top = D / 2 - D * SLAT_TOP_RAIL;
    const bottom = -D / 2 + D * SLAT_BOTTOM_RAIL;
    const uEnd = gaps * SLAT_PERIOD_PX / 1024;
    quads.push(grateQuad(grate, -L / 2, L / 2, top, D / 2, 0, uEnd, 1 - SLAT_TOP_RAIL, 1));
    quads.push(grateQuad(grate, -L / 2, L / 2, -D / 2, bottom, 0, uEnd, 0, SLAT_BOTTOM_RAIL));
    for (let k = 0; k <= gaps; k++) {
      const [p0, p1] = SLAT_SPANS_PX[k];
      // A slat k sits at k pitches along the grate: its texels map back on the same scale, clipped to the ends.
      const at = px => Math.min(L / 2, Math.max(-L / 2, -L / 2 + pitch * px / SLAT_PERIOD_PX));
      const a0 = at(k === 0 ? 0 : p0);
      const a1 = at(k === gaps ? k * SLAT_PERIOD_PX : p1 + 1);
      const u0 = (k === 0 ? 0 : p0) / 1024;
      const u1 = (k === gaps ? k * SLAT_PERIOD_PX : p1 + 1) / 1024;
      if (a1 > a0) quads.push(grateQuad(grate, a0, a1, bottom, top, u0, u1, SLAT_BOTTOM_RAIL, 1 - SLAT_TOP_RAIL));
    }
  }
  return quadGeometry(quads, GRATE_GAIN, 'sf-foundry-slat-grates');
}

/**
 * The toothed rack face on each live ram's top, one quad per ram (posed every frame from the ram's own instance).
 * Its teeth sit over the die bed's gaps: tooth j over gap j, the bed's rails under the rack's rails.
 */
function buildPressRackGeometry() {
  const quads = LIVE_PRESS_LAYOUT.map(({ press }) => {
    const bed = LEVEL_ROWS.grates.find(grate => grate.kind === 'press' && grate.id === press.id);
    const pitch = bed.length / FOUNDRY_PRESS_BED_GAPS;
    const u = a => (RACK_FIRST_TOOTH_PX + ((a + bed.length / 2) / pitch - 0.5) * RACK_TOOTH_PITCH_PX) / 1024;
    // The ram spans the throat; corners in quad order with u along the throat, v across the ram.
    const [u0, u1] = [u(-bed.length / 2), u(bed.length / 2)];
    const uv = bed.alongX ? [[u0, 0], [u1, 0], [u1, 1], [u0, 1]] : [[u0, 0], [u0, 1], [u1, 1], [u1, 0]];
    return { x0: 0, x1: 0, z0: 0, z1: 0, y: 0, uv };
  });
  return quadGeometry(quads, RACK_GAIN, 'sf-foundry-press-racks');
}
// fh2-x-foundry-works: the Escapement, a toothed wheel let into the deck (wheel-local rows; the
// set turns the whole wheel one tooth a beat on the hall's machine clock, the clock the room bites
// on, and rests it where it stopped between rounds): one cut iron mesh (foundryEscapementGeometry), over a pit of
// molten light that flares white on the bite.
// Worn amber for the wheel and the crane: the hue marks the moving works, the value stays with the steel.
const WORKS_AMBER = 0x8a6538;
// The whole wheel is one instance at the origin; the tint only shows if the steel sheet never lands.
const ESCAPEMENT_WHEEL_ROW = [[0, 0, 0, 1, 1, 1, 0x4e5051]];
// Banked embers between bites: the warning and the white CLACK keep their full heat.
const ESCAPEMENT_PIT_HEX = Object.freeze({ calm: 0x762d12, warning: 0xf55719, surge: GRATE_GLOW_HEX.surge });
const ESCAPEMENT_PIT_SECTORS = 6;
function foundryEscapementPitRows() {
  // Six fans close the disc, from the locknut out to the bearing ring: the wheel turns over them in half-spoke steps.
  return Array.from({ length: ESCAPEMENT_PIT_SECTORS }, (_, i) =>
    heatFan(i * Math.PI / 3, Math.PI / 3, 10, 36, 0.6));
}
// The wheel's bite clock, hall-local: the same toy the room installs, so the pit flares on the CLACK.
const ESCAPEMENT_CLOCK = foundryEscapementToy({ x: 0, z: 0 });
// fh2-x-foundry-works: the bridge crane, in crane-local rows whose origin is the drop (mid-rail).
// The runway: two rails the length of the run and an amber stop tie at the near end.
const CRANE_RUN = FOUNDRY_CRANE.railLength;
const CRANE_RAIL_ROWS = [
  [-46, 34, 0, 10, 12, CRANE_RUN, 0x586376], [46, 34, 0, 10, 12, CRANE_RUN, 0x586376],
  [0, 34, -CRANE_RUN / 2 - 5, 106, 14, 10, WORKS_AMBER],
];
// The hoist house at the far end of the run (`stockZ`): a dark steel box hung off the runway over the
// flight deck, open toward the drop under an amber lintel. The trolley parks under its roof and takes
// on each billet there, then rolls out of its mouth with it.
const CRANE_HOUSE_Z = FOUNDRY_CRANE.stockZ;
const CRANE_HOUSE_ROWS = [
  [0, 124, CRANE_HOUSE_Z, 156, 8, 92, 0x39404b],
  [-75, 76, CRANE_HOUSE_Z, 6, 98, 92, 0x586376], [75, 76, CRANE_HOUSE_Z, 6, 98, 92, 0x586376],
  [0, 76, CRANE_HOUSE_Z + 46, 156, 98, 6, 0x4a515c],
  [0, 122, CRANE_HOUSE_Z - 46, 160, 12, 6, WORKS_AMBER],
];
// The trolley: end trucks on the low rails, legs up to the amber girder and its carriage, and the
// spreader with two amber jaws gripping the billet's sides (open after the drop). It
// hangs the billet at the clamp height the physics floor law holds it at (craneClearance).
const CRANE_BILLET_HALF_Y = 0.8 * FOUNDRY_BILLET.radius;
const CRANE_BILLET_Y = FOUNDRY_FLOOR_TOP_Y + CRANE_BILLET_HALF_Y + FOUNDRY_CRANE.clearance;
const CRANE_SPREADER_Y = CRANE_BILLET_Y + CRANE_BILLET_HALF_Y + 6;
const CRANE_JAW_X = 0.78 * FOUNDRY_BILLET.radius + 3;
const CRANE_TROLLEY_ROWS = [
  [0, 112, 0, 106, 13, 34, WORKS_AMBER],
  [-46, 44, 0, 16, 8, 40, 0x39404b], [46, 44, 0, 16, 8, 40, 0x39404b],
  [0, 120, 0, 36, 14, 30, 0x39404b],
  [0, CRANE_SPREADER_Y, 0, 80, 6, 16, 0x586376],
  [-CRANE_JAW_X, CRANE_SPREADER_Y - 24, 0, 5, 42, 22, WORKS_AMBER],
  [CRANE_JAW_X, CRANE_SPREADER_Y - 24, 0, 5, 42, 22, WORKS_AMBER],
  // The legs stand either side of the jaws' swing.
  ...[-1, 1].flatMap(x => [-1, 1].map(z => [x * 46, 78, z * 15, 10, 60, 6, 0x39404b])),
];
for (const row of [...CRANE_RAIL_ROWS, ...CRANE_HOUSE_ROWS, ...CRANE_TROLLEY_ROWS]) {
  row.push(0, row[6] === WORKS_AMBER ? STEEL.strap : STEEL.flange, STEEL.rail);
}
const CRANE_JAW_ROWS = [5, 6];
// How far each jaw swings out when the latch trips.
const CRANE_JAW_OPEN_WU = 12;
// A melted billet's sink through the deck, seconds.
const BILLET_MELT_S = 0.9;
// How long a door stays open after its last arrival.
const DOOR_HOLD_S = 2.6;
// A door's warning lamps spin up for this long before its leaves move (the gatehouse's round-one
// pack waits in the bay until the door stands open: src/systems/foundryGate.js).
const DOOR_LAMP_S = FOUNDRY_GATE_LAMP_S;
const DOOR_ARRIVAL_REACH = 260;
/** The gate door stays open while a run hull is this far (plus its radius) out of its plane. */
const GATE_CLEAR_MARGIN = 40;
/** The gate door opens for the pilot flying within this of its plane. */
const GATE_PILOT_REACH = 170;

function doorTop(door) {
  const side = FOUNDRY_HALL_SIDES[door.side];
  return FOUNDRY_WALL_TOP_Y[side ? side.top : 'north'] ?? 44;
}

// The horizontal deck occupies almost the entire screen. Its fixed, tightly fitted
// map needs one bilinear hardware comparison per fragment. The stock five-tap filter
// remains on the ships, rocks and authored prop materials.
function useDeckShadowFilter(material) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
        #define getShadow getDefaultShadow
      #endif
      #include <shadowmap_pars_fragment>
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
        #undef getShadow
        float getShadow( sampler2DShadow map, vec2 size, float intensity,
            float bias, float radius, vec4 coord ) {
          if (intensity <= 0.0) return 1.0;
          vec3 sampleCoord = coord.xyz / coord.w;
          sampleCoord.z += bias;
          if (any(lessThan(sampleCoord.xy, vec2(0.0))) ||
              any(greaterThan(sampleCoord, vec3(1.0)))) return 1.0;
          return mix(1.0, texture(map, sampleCoord), intensity);
        }
      #endif
    `);
  };
}

export function isFoundrySetEntry(event, arenaId, runKind = null) {
  return arenaId === FOUNDRY_ARENA_ID
    && (event === 'swarm:arenaEntered' || (event === 'sector:enter' && runKind === 'survival'));
}

/**
 * The hall's lamp set reads one tint cell (fh2-look-world-boss-arena-entry-look): every lens material
 * shares the cell, so one write moves them all and no lamp object changes.
 */
function useLampTint(material, tint) {
  material.vertexColors = true;
  material.onBeforeCompile = shader => {
    shader.uniforms.foundryLampTint = tint;
    shader.fragmentShader = `uniform vec3 foundryLampTint;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= foundryLampTint;');
  };
  material.customProgramCacheKey = () => 'foundry-lamp-tint-v1';
}

function freezeStaticMatrix(object) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
  return object;
}

/**
 * Drop one face group of a BoxGeometry (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z). The Foundry's camera
 * always looks down from above the deck, so the undersides of its non-shadow-casting blocks are never
 * seen; shadow casters keep every face (the shadow pass draws back faces).
 */
function dropBoxFace(geometry, face) {
  const index = geometry.getIndex();
  const kept = [];
  geometry.groups.forEach((group, i) => {
    if (i === face) return;
    for (let k = group.start; k < group.start + group.count; k++) kept.push(index.getX(k));
  });
  geometry.setIndex(kept);
  geometry.clearGroups();
  return geometry;
}

function buildSimpleBoxGeometry() {
  const geometry = dropBoxFace(new THREE.BoxGeometry(1, 1, 1), 3);
  if (geometry.getAttribute('uv')) geometry.deleteAttribute('uv');
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-simple-box';
  return geometry;
}

function buildDeckPlateGeometry() {
  // One top fan and four straight edges. Reuse corners within each face, never across
  // the hard normal seam between steel and grout.
  const c = 0.03;
  const h = 0.5;
  const ring = [
    [-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c],
    [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c],
  ];
  const positions = [];
  const normals = [];
  const indices = [];
  for (const [x, z] of ring) {
    positions.push(x, h, z);
    normals.push(0, 1, 0);
  }
  for (let i = 1; i < ring.length - 1; i++) indices.push(0, i + 1, i);
  for (let i = 0; i < ring.length; i++) {
    // The four corner cuts are 4 WU wide and 1.2 WU tall, sub-pixel from above: the plate keeps its
    // four straight sides (the visible grout seam) and its chamfered top outline.
    if (i % 2 === 1) continue;
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    const nx = ez / len, nz = -ex / len;
    const first = positions.length / 3;
    positions.push(a[0], -h, a[1], b[0], -h, b[1], b[0], h, b[1], a[0], h, a[1]);
    for (let j = 0; j < 4; j++) normals.push(nx, 0, nz);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  const uv = [];
  for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] + 0.5, positions[i + 2] + 0.5);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-deck-plate';
  return geometry;
}

/** Floor paint is 0.3 WU thick (0.75 px from the gameplay camera): one up-facing quad at the box's top. */
function buildPaintMarkGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(
    [-0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  // The floor's shared program reads a row's pigment only on a surface that declares vertex colour.
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeBoundingBox();
  geometry.boundingBox.min.y = -0.5; // keep the unit box's bounds: visibility cells union the full row box
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-paint-mark';
  return geometry;
}

/** The machinery box: one extra ring of vertices at mid height (the stored light is per vertex), no underside. */
function buildMachineBoxGeometry() {
  const geometry = dropBoxFace(new THREE.BoxGeometry(1, 1, 1, 1, 2, 1), 3);
  geometry.name = 'sf-foundry-machine-box';
  return geometry;
}

/** A small radial falloff (white centre, clear rim) shared by the light-pool and scorch decals. */
function blocks(root, name, geometry, material, rows, receives = true, casts = false) {
  const batch = new THREE.InstancedMesh(geometry, material, rows.length);
  batch.name = name;
  batch.receiveShadow = receives;
  batch.castShadow = casts;
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  rows.forEach(([x, y, z, width, height, depth, hex, yaw = 0], i) => {
    pose.position.set(x, y, z);
    pose.scale.set(width, height, depth);
    pose.rotation.y = yaw;
    pose.updateMatrix();
    batch.setMatrixAt(i, pose.matrix);
    if (hex != null) batch.setColorAt(i, color.setHex(hex));
  });
  freezeStaticMatrix(batch);
  root.add(batch);
  return batch;
}

/** A batch of the hall's own steel: each row's islands (slots 8 and 9) ride beside its matrix. */
function steelBlocks(root, name, geometry, material, rows, receives = true, casts = false) {
  return blocks(root, name, withSteelIslands(geometry, rows), material, rows, receives, casts);
}

function deckExtent() {
  return {
    minX: -(FOUNDRY_HALL_HALF_X + FLOOR_APRON_X),
    maxX: FOUNDRY_HALL_HALF_X + FLOOR_APRON_X,
    minZ: -(FOUNDRY_HALL_HALF_Z + FLOOR_APRON_NORTH),
    maxZ: FOUNDRY_HALL_HALF_Z + FLOOR_APRON_SOUTH,
  };
}

/**
 * Calls `visit(x, z, width, depth, bay, i)` for every steel plate the deck lays: the hall's own bays, then a plain
 * skirt of whole plates (bay -1) from its walls out under the works beyond them.
 */
function forEachDeckPlate(visit) {
  forEachFoundryPlate(visit);
  const { minX, maxX, minZ, maxZ } = deckExtent();
  let i = 0;
  const lay = (x0, x1, z0, z1) => {
    const cols = Math.round((x1 - x0) / BAY);
    const rows = Math.round((z1 - z0) / BAY);
    const w = (x1 - x0) / cols;
    const d = (z1 - z0) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) visit(x0 + (c + 0.5) * w, z0 + (r + 0.5) * d, w - 1, d - 1, -1, i++);
  };
  lay(minX, maxX, minZ, -FOUNDRY_HALL_HALF_Z);
  lay(minX, maxX, FOUNDRY_HALL_HALF_Z, maxZ);
  lay(minX, -FOUNDRY_HALL_HALF_X, -FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_HALF_Z);
  lay(FOUNDRY_HALL_HALF_X, maxX, -FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_HALF_Z);
}

function buildUnderfloorGeometry() {
  const { minX, maxX, minZ, maxZ } = deckExtent();
  return writeFoundryUnderfloor(new THREE.BufferGeometry(), THREE.BufferAttribute,
    { minX, maxX, minZ, maxZ, y: FOUNDRY_DECK_Y - 1.25 });
}

function buildDeck(root, planeMaterial, steel, plateGeometry) {
  // One sheet under the plates: the dark in their joints, and every open channel with the works running in it.
  // Its material is a wide receiver (see markWideReceiver in opaqueStateSort.js), so the opaque sort draws it after
  // the plates and early depth rejects all but the visible joints and channels.
  const foundation = new THREE.Mesh(buildUnderfloorGeometry(), planeMaterial);
  foundation.name = 'Foundry deck foundation';
  foundation.castShadow = false;
  foundation.receiveShadow = true;
  freezeStaticMatrix(foundation);

  const plate = [];
  const { steel: steels, paint: paints } = foundryDeckPalette();
  forEachDeckPlate((x, z, width, depth, bay, i) => {
    // A bay is one job of steel with a sheet or two let in later; better than one bay in four was painted once.
    const seed = hash32('foundry-plate', bay);
    const painted = bay >= 0 && seed % 100 < 28 && (seed >>> 9) % 5 !== i % 5;
    const finish = painted ? paints[(seed >>> 13) % paints.length]
      : steels[((seed >>> 5) + (hash32('foundry-plate', bay, i) % 3 === 0 ? i : 0)) % steels.length];
    plate.push([x, FOUNDRY_DECK_Y - 0.6, z, width, 1.2, depth, finish]);
  });
  const tiles = blocks(root, 'Foundry steel plating', plateGeometry, steel, plate, true, false);
  return { foundation, tiles };
}

/**
 * The deck plate map fills the screen at a grazing camera: the full mip chain on upload, trilinear between
 * levels and anisotropic, so the gaskets and roll lines stay crisp near and never shimmer far.
 */
function prepareDeckTexture(texture) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = ANISOTROPY_MAX;
  return texture;
}

/**
 * Every static mesh the set builds out of code, as real geometry x instance count, for
 * scripts/engine/triangle-budget.mjs (and test/foundry-triangle-budget.test.mjs). Mirrors the
 * mounting below: a mesh added there without a row here is caught by that test's source guard.
 */
export function foundryProceduralMeshes() {
  const plate = buildDeckPlateGeometry();
  const simple = buildSimpleBoxGeometry();
  const machine = buildMachineBoxGeometry();
  const lens = buildLampLens();
  const paintMark = buildPaintMarkGeometry();
  const machined = machinedBoxGeometry();
  let plates = 0;
  forEachDeckPlate(() => { plates++; });
  const { lamps, roof, blocks: levelBlocks, openings, paint: paintRows } = LEVEL_ROWS;
  const belts = CONVEYORS.length * 3;
  const doorCount = FOUNDRY_LEVEL_PLAN.doors.length;
  const rows = [
    ['Foundry deck foundation', buildUnderfloorGeometry(), 1],
    ['Foundry steel plating', plate, plates],
    ['Foundry machinery and trusses', machine, levelBlocks.length + openings.length + belts],
    ['Foundry work-lamp lenses', lens, lamps.filter(row => !LIVE_PRESS_LAMP_ROWS.includes(row)).length],
    ['Foundry gatehouse roof', simple, roof.length],
    ['Foundry floor paint', paintMark, paintRows.length],
    ['Foundry stencils', new THREE.PlaneGeometry(1, 1), STENCIL_ROWS.length],
    ['Foundry bridge crane', simple, CRANE_RAIL_ROWS.length],
    ['Foundry crane hoist house', simple, CRANE_HOUSE_ROWS.length],
    ['Foundry crane trolley', simple, CRANE_TROLLEY_ROWS.length],
    ['Foundry billet drop zone', buildDropStencil().geometry, 1],
    ['Foundry escapement wheel', createFoundryEscapementGeometry(), 1],
    ['Foundry escapement pit', createFoundryHeatGeometry(foundryEscapementPitRows()).geometry, 1],
    ['Foundry bank foundations (capacity)', machined, BANK_CAPACITY * 9],
    ['Foundry bank marker lenses (capacity)', lens, BANK_CAPACITY * 2],
    ['Foundry blast door leaves', simple, doorCount * 4],
    ['Foundry blast door lamps', lens, doorCount * 2],
    ['Foundry press rams', simple, LIVE_PRESS_LAYOUT.length + (LIVE_PRESS_LAYOUT.length - 1) * 4],
    ['Foundry press frames', simple, PRESS_FRAME_ROWS.length],
    ['Foundry press jaws', buildPressJawGeometry(), LIVE_PRESS_LAYOUT.length],
    ['Foundry press lamps', lens, LIVE_PRESS_LAMP_ROWS.length],
    ['Foundry press tell bars', simple, PRESS_TELL_BAR_ROWS.length],
    ['Foundry live hearth and mouths', createFoundryHeatGeometry(foundryHeatRows().rows).geometry, 1],
    ['Foundry slat grates', buildSlatGrateGeometry(), 1],
    ['Foundry press racks', buildPressRackGeometry(), 1],
  ];
  return rows.map(([name, geometry, instances]) => ({
    name, instances,
    trianglesEach: (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3,
  }));
}

// Cut away the procedural wall/machine instances that cross the camera→player ray. Instanced
// rows share one material, so alpha fade is unavailable; a near-zero-scale instance is the narrowest
// cutaway this row batch supports. Rows reappear only through the wider exit corridor, avoiding
// edge flicker while the camera swings.
export function createMachinerySightlineCutaway(mesh, rows) {
  const matrices = mesh.instanceMatrix;
  const authored = matrices.array.slice();
  const hidden = new Uint8Array(rows.length);
  const preparedRows = rows.map((row, index) => {
    const radius = Math.hypot(row[3] * 0.5, row[5] * 0.5) + FOUNDRY_SIGHTLINE_ROW_TEST.exit.padWu;
    return {
      index,
      row,
      minX: row[0] - radius,
      maxX: row[0] + radius,
      minZ: row[2] - radius,
      maxZ: row[2] + radius,
    };
  });
  const inverse = new THREE.Matrix4();
  const tiny = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  tiny.setPosition(0, -10000, 0);
  const cameraWorld = new THREE.Vector3();
  const cameraLocal = new THREE.Vector3();
  const focusLocal = new THREE.Vector3();
  let hiddenCount = 0;
  // Per-row cut flags, readable by anything painted on a row (the wall tag hides with its wall).
  mesh.userData.sightlineHidden = hidden;
  matrices.setUsage(THREE.DynamicDrawUsage);

  return (camera, focusWorld) => {
    const useCamera = !!(camera && focusWorld);
    if (useCamera) {
      camera.getWorldPosition(cameraWorld);
      inverse.copy(mesh.matrixWorld).invert();
      cameraLocal.copy(cameraWorld).applyMatrix4(inverse);
      focusLocal.copy(focusWorld).applyMatrix4(inverse);
    }

    const minX = useCamera ? Math.min(cameraLocal.x, focusLocal.x) : 0;
    const maxX = useCamera ? Math.max(cameraLocal.x, focusLocal.x) : 0;
    const minZ = useCamera ? Math.min(cameraLocal.z, focusLocal.z) : 0;
    const maxZ = useCamera ? Math.max(cameraLocal.z, focusLocal.z) : 0;
    let changed = false;
    for (let n = 0; n < preparedRows.length; n++) {
      const prepared = preparedRows[n];
      const i = prepared.index;
      if (mesh.userData.shearedRows?.[i]) {
        if (hidden[i]) { hidden[i] = 0; hiddenCount--; }
        continue;
      }
      const wasHidden = hidden[i] === 1;
      const test = wasHidden ? FOUNDRY_SIGHTLINE_ROW_TEST.exit : FOUNDRY_SIGHTLINE_ROW_TEST.enter;
      const inCorridorBounds = useCamera
        && prepared.maxX >= minX && prepared.minX <= maxX
        && prepared.maxZ >= minZ && prepared.minZ <= maxZ;
      const blocksSightline = inCorridorBounds
        && foundryRowBlocksSightline(prepared.row, cameraLocal, focusLocal, test);
      if (blocksSightline === wasHidden) continue;
      hidden[i] = blocksSightline ? 1 : 0;
      hiddenCount += blocksSightline ? 1 : -1;
      const target = blocksSightline ? tiny.elements : authored;
      const offset = blocksSightline ? 0 : i * matrices.itemSize;
      for (let j = 0; j < matrices.itemSize; j++) matrices.array[i * matrices.itemSize + j] = target[offset + j];
      matrices.addUpdateRange(i * matrices.itemSize, matrices.itemSize);
      changed = true;
    }
    if (changed) matrices.needsUpdate = true;
    mesh.userData.sightlineCutawayCount = hiddenCount;
    return changed;
  };
}

// The machinery row (a thin wall) a wall tag is sprayed on: the tag's x lies along it and its z is just off the face.
export function wallTagRowIndex(rows, tag) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (Math.abs(tag.x - row[0]) > row[3] * 0.5) continue;
    const face = row[2] - row[5] * 0.5;
    if (tag.z <= face && tag.z > face - 6 && tag.y >= row[1] - row[4] * 0.5 && tag.y <= row[1] + row[4] * 0.5) return i;
  }
  return -1;
}

// A single translucent pass over the deck. The paint is cut to the strike radius,
// while the billet's shadow grows independently. All distances here are in radii.
const DROP_LAMP_ROWS = 4;
function buildDropStencil() {
  const positions = [], colors = [], index = [], lamps = [];
  const vertex = (x, z, r, g, b, a) => {
    positions.push(x, 0, z);
    colors.push(r, g, b, a);
  };
  const strip = i => index.push(i - 2, i, i - 1, i, i + 1, i - 1);
  // The square shadow has soft shoulders. Draw it first so the hazard paint stays legible.
  const edges = [-1, -.72, .72, 1];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const k = positions.length / 3;
    vertex(edges[i], edges[j], 0, 0, 0, Math.max(Math.abs(edges[i]), Math.abs(edges[j])) === 1 ? 0 : .84);
    if (i && j) index.push(k - 5, k - 1, k, k, k - 4, k - 5);
  }
  // Chipped hazard paint, in diagonal strips. Break the ends and leave a
  // narrow clear space between passes of the roller.
  for (let line = -5; line <= 5; line++) {
    const u = line * .177;
    for (let step = 0; step <= 18; step++) {
      const k = positions.length / 3;
      for (const side of [-1, 1]) {
        const flake = Math.sin((line * 12.9 + step * 78.2 + side * 37.7) * 437.5);
        const across = u + side * (.056 - (flake > .72 ? .03 : 0));
        const along = (step / 9 - 1) * Math.sqrt(1 - across * across);
        const wear = .56 + .08 * flake;
        vertex(.8 * across - .6 * along, .6 * across + .8 * along, .84, .16, .012, wear);
      }
      if (step) strip(k);
    }
  }
  // Lamps let into the deck run inwards from four sides and stop at the true limit. They stand
  // outside the strike because the load hangs between them and the eye: seen from straight above it
  // covers one and a half radii of floor. The pair across the rails starts beyond them.
  for (let row = 0; row < DROP_LAMP_ROWS; row++) {
    lamps.push(positions.length / 3);
    for (const [ux, uz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const base = (ux ? 1.6 : 1.14) + (DROP_LAMP_ROWS - 1 - row) * .36;
      const start = positions.length / 3;
      for (const across of [-.34, 0, .34]) for (const dx of [-.11, -.064, -.02, .028, .067, .11]) {
        const out = base + .62 * Math.abs(across) + dx;
        vertex(ux * out - uz * across, uz * out + ux * across, 0, 0, 0, .9);
      }
      for (let j = 1; j <= 2; j++) for (let i = 1; i < 6; i++) {
        const k = start + j * 6 + i;
        index.push(k - 7, k - 1, k, k, k - 6, k - 7);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.Float32BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', color);
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  const gain = [.009, .28, 1.6, 1.1, .17, .012];
  function advance(progress, steady) {
    const size = steady ? 1 : .42 + .58 * progress;
    for (let i = 0; i < 16; i++) position.setXYZ(i, positions[i * 3] * size, 0, positions[i * 3 + 2] * size);
    position.needsUpdate = true;
    for (let row = 0; row < lamps.length; row++) {
      const chase = steady ? 1 : .5 + .5 * Math.cos((progress * 4.5 - row / lamps.length) * Math.PI * 2);
      for (let i = 0; i < 72; i++) {
        const hot = gain[i % 6] * (i % 18 < 6 || i % 18 >= 12 ? .64 : 1);
        color.setXYZ(lamps[row] + i, hot * (.3 + 1.6 * chase), hot * (.03 + chase * .75), hot * .14 * chase);
      }
    }
    color.needsUpdate = true;
  }
  return { geometry, advance };
}

// Recessed glass and its dark metal seat occupy the old unit lens box.
function buildLampLens(tint = null) {
  const geometry = new THREE.PlaneGeometry(1, 1, 2, 2).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position, colors = [];
  const tr = tint ? tint.r : 1, tg = tint ? tint.g : 1, tb = tint ? tint.b : 1;
  for (let i = 0; i < p.count; i++) {
    const centre = i === 4;
    const gain = centre ? 2.85 : i % 2 ? .24 : .025;
    p.setY(i, centre ? .5 : i % 2 ? .15 : -.5);
    colors.push(gain * tr, gain * tg, gain * tb);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function buildMachinery(root, steel, simpleBox, fixtures) {
  const rows = [...LEVEL_ROWS.blocks, ...LEVEL_ROWS.openings];
  const { lamps } = LEVEL_ROWS;
  const y = FOUNDRY_DECK_Y;
  // The recessed conveyor beds in the wings (belts flush with the floor).
  for (const belt of CONVEYORS) {
    rows.push([belt.x, y - 6, belt.z, 25, 12, BELT_LENGTH + 30, 0x1d2124]);
    for (const edge of [-1, 1]) rows.push([belt.x + edge * 14, y + 0.6, belt.z, 3, 1.2, BELT_LENGTH + 30, LEVEL_COLORS.hazard]);
  }
  const machinery = steelBlocks(root, 'Foundry machinery and trusses', simpleBox, steel, rows, true, false);
  // Floor zones: bay outlines, lanes, door chevrons, gap thresholds, smelter grates (flat paint).
  const lenses = blocks(root, 'Foundry work-lamp lenses', fixtures.workLens, fixtures.lamp,
    lamps.filter(row => !LIVE_PRESS_LAMP_ROWS.includes(row)), false, false);
  const gateRoof = steelBlocks(root, 'Foundry gatehouse roof', simpleBox, steel, LEVEL_ROWS.roof, true, false);
  return { machinery, gateRoof, lenses, rows };
}

// The arena camera never brings these set pieces close: a cargo pod is ~40-100 px on screen, a
// rack or gantry a few hundred. The three big wing pieces (racks, gantries, trusses seen over the
// far wall, a few hundred px) keep their authored LOD1 body; pods and the bays' machines are 40-150 px
// and mount LOD2. scripts/engine/decimate-place-lods.mjs trims both levels for exactly this camera
// (CX-001: the hall was half the frame's triangles), the way the whole-ship LOD picks LOD1 below 240 px.
// Pieces that never move are merged into one mesh per material (mountStaticChunksMerged).
const SET_PIECE_LOD = 'lod1';
const STATIC_PROP_LOD = 'lod2';


/**
 * Every authored prop the set mounts: [glb stem, placements, mesh name, lod, instanced]. One table for
 * the set and for scripts/engine/triangle-budget.mjs, so the budget counts what is really mounted.
 */
export function foundryPropJobs() {
  return [
    ['place_conveyor_truss', CONVEYORS, 'Foundry conveyor truss', SET_PIECE_LOD],
    ['place_container_rack', RACKS, 'Foundry panel racks', SET_PIECE_LOD],
    ['place_maintenance_gantry', GANTRIES, 'Foundry maintenance gantries', SET_PIECE_LOD],
    // The bays' authored machines (racks, gantries, conveyor trusses), at the camera's LOD, drawn
    // INSTANCED: one draw per prop primitive for all of them. (Merging them into the static chunk
    // pool failed whenever the package had released its CPU arrays, which left every primitive of
    // every placement a mesh of its own: +110 draw calls on the gate fight.)
    ['place_container_rack', LEVEL_ROWS.props.racks, 'Foundry bay racks', STATIC_PROP_LOD, true],
    ['place_maintenance_gantry', LEVEL_ROWS.props.gantries, 'Foundry bay gantries', STATIC_PROP_LOD, true],
    ['place_conveyor_truss', LEVEL_ROWS.props.trusses, 'Foundry bay conveyors', STATIC_PROP_LOD, true],
    // The conveyor lines' cargo is the authored pod, not a flat painted box: the same body the
    // wing belts carry, instanced on the same six material leaves for every pod on the floor.
    ['place_cargo_pod_standard', LEVEL_ROWS.props.cargo, 'Foundry bay cargo', STATIC_PROP_LOD, true],
    ['place_cargo_pod_standard', CONVEYORS.flatMap(belt => Array.from({ length: CRATES_PER_BELT }, () =>
      ({ x: belt.x, z: 0, y: FOUNDRY_DECK_Y + 1, yaw: belt.yaw, fit: 12 }))), 'Foundry cargo', STATIC_PROP_LOD],
  ];
}

function primitiveLod(primitive) {
  const tag = primitive && primitive.tags && primitive.tags.lod;
  if (tag) return String(tag).toLowerCase();
  const match = /LOD([012])[_-]/i.exec(String(primitive && primitive.name || ''));
  return match ? `lod${match[1]}` : null;
}

// One derived record per (source record, lod): the merged-geometry cache in visualFactory is keyed
// by record identity, so re-entering the Foundry reuses the merged buffers instead of minting new ones.
const lodRecords = new WeakMap();

/** The record re-expressed at one authored LOD (presented as lod0 so the merge path applies). */
export function recordAtLod(record, lod = SET_PIECE_LOD) {
  const primitives = record && Array.isArray(record.primitives) ? record.primitives : null;
  if (!primitives || !primitives.some((p) => primitiveLod(p) === lod)) return record;
  let byLod = lodRecords.get(record);
  if (!byLod) lodRecords.set(record, byLod = new Map());
  if (byLod.has(lod)) return byLod.get(lod);
  const picked = [];
  for (const primitive of primitives) {
    const level = primitiveLod(primitive);
    if (level === null) { picked.push(primitive); continue; }
    if (level !== lod) continue;
    picked.push({
      ...primitive,
      name: String(primitive.name || '').replace(/LOD[012]([_-])/i, 'LOD0$1'),
      tags: { ...(primitive.tags || {}), lod: 'lod0' },
    });
  }
  const derived = { ...record, primitives: picked };
  byLod.set(lod, derived);
  return derived;
}

function recordAtPreferredLod(record, preferredLod = STATIC_PROP_LOD) {
  const picked = recordAtLod(record, preferredLod);
  return picked !== record ? picked : recordAtLod(record, SET_PIECE_LOD);
}

function textureIdentityKey(texture) {
  if (!texture) return 'none';
  const sourceKey = texture.userData?.spacefaceSharedImageSourceKey
    || texture.source?.uuid
    || texture.image?.src
    || texture.uuid;
  return `${sourceKey}:${texture.wrapS}:${texture.wrapT}:${texture.channel || 0}`;
}

function staticMaterialKey(material) {
  if (!material || Array.isArray(material) || material.transparent || material.alphaTest > 0) return null;
  if (!material.isMeshStandardMaterial && !material.isMeshBasicMaterial
      && !material.isMeshPhongMaterial && !material.isMeshLambertMaterial) return null;
  const programKey = typeof material.customProgramCacheKey === 'function'
    ? String(material.customProgramCacheKey()) : '';
  const emissiveHex = material.emissive ? material.emissive.getHexString() : '000000';
  const emissiveIntensity = Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 0;
  const lampChannel = material.userData?.spacefaceLampBusChannel || material.userData?.lampBus || '';
  const role = material.userData?.spacefaceMaterialRole || '';
  const textures = [
    textureIdentityKey(material.map),
    textureIdentityKey(material.normalMap),
    textureIdentityKey(material.roughnessMap),
    textureIdentityKey(material.metalnessMap),
    textureIdentityKey(material.aoMap),
    textureIdentityKey(material.emissiveMap),
  ].join('/');
  const isLambert = material.isMeshLambertMaterial === true;
  return [
    material.type,
    programKey,
    isLambert ? '' : role,
    lampChannel,
    isLambert ? '0' : Number(material.roughness ?? 1).toFixed(3),
    isLambert ? '0' : Number(material.metalness ?? 0).toFixed(3),
    isLambert ? '0' : Number(material.envMapIntensity ?? 1).toFixed(3),
    material.dithering ? 1 : 0,
    material.flatShading ? 1 : 0,
    emissiveHex,
    emissiveHex === '000000' ? '0.000' : emissiveIntensity.toFixed(3),
    textures,
  ].join('|');
}

const _mergeVec = new THREE.Vector3();
const _mergeNormal = new THREE.Vector3();
const _mergeNormalMat = new THREE.Matrix3();

function mergeStaticChunkGeometries(chunks, bakeVertexColors, projectedSteel = false) {
  const first = chunks[0].geometry;
  // Only the single stored-light hall draw derives steel UVs from hall position and normal.
  // Its initial Lambert material also has no map. Keep all authored streams on the other paths.
  const candidateAttrs = projectedSteel ? ['position', 'normal'] : ['position', 'normal', 'tangent', 'uv'];
  const attrNames = candidateAttrs.filter((name) => {
    const ref = first.getAttribute(name);
    if (!ref) return false;
    return chunks.every(({ geometry }) => {
      const a = geometry.getAttribute(name);
      return !!a && a.itemSize === ref.itemSize;
    });
  });
  if (!attrNames.includes('position')) return null;

  let vertexTotal = 0;
  let indexTotal = 0;
  for (const { geometry } of chunks) {
    const pos = geometry.getAttribute('position');
    if (!pos || pos.count <= 0) return null;
    // A package geometry whose CPU arrays were released after upload cannot be read back: leave
    // those pieces unmerged (they draw from their own GPU buffers through the fallback path).
    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      if (!a.array || a.array.length < a.count * a.itemSize) return null;
    }
    if (geometry.index && (!geometry.index.array || geometry.index.array.length < geometry.index.count)) return null;
    vertexTotal += pos.count;
    indexTotal += geometry.index ? geometry.index.count : pos.count;
  }
  if (vertexTotal <= 0 || vertexTotal > 2000000) return null;

  const out = {};
  for (const name of attrNames) {
    out[name] = new Float32Array(vertexTotal * first.getAttribute(name).itemSize);
  }
  if (bakeVertexColors) out.color = new Float32Array(vertexTotal * 3);
  const index = vertexTotal <= 65535 ? new Uint16Array(indexTotal) : new Uint32Array(indexTotal);

  let vOffset = 0;
  let iOffset = 0;
  for (const { geometry, matrix, material } of chunks) {
    const pos = geometry.getAttribute('position');
    const count = pos.count;
    const det = matrix.determinant();
    const flipWinding = det < 0;
    _mergeNormalMat.getNormalMatrix(matrix);

    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      const size = a.itemSize;
      const dst = out[name];
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * size;
        if (name === 'position') {
          _mergeVec.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix4(matrix);
          dst[o] = _mergeVec.x; dst[o + 1] = _mergeVec.y; dst[o + 2] = _mergeVec.z;
        } else if (name === 'normal') {
          _mergeNormal.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix3(_mergeNormalMat).normalize();
          dst[o] = _mergeNormal.x; dst[o + 1] = _mergeNormal.y; dst[o + 2] = _mergeNormal.z;
        } else if (name === 'tangent' && size === 4) {
          _mergeNormal.set(a.getX(v), a.getY(v), a.getZ(v)).transformDirection(matrix);
          dst[o] = _mergeNormal.x; dst[o + 1] = _mergeNormal.y; dst[o + 2] = _mergeNormal.z;
          dst[o + 3] = flipWinding ? -a.getW(v) : a.getW(v);
        } else {
          for (let c = 0; c < size; c++) {
            dst[o + c] = c === 0 ? a.getX(v) : c === 1 ? a.getY(v) : c === 2 ? a.getZ(v) : a.getW(v);
          }
        }
      }
    }

    if (bakeVertexColors) {
      const tint = material.color;
      const r = tint ? tint.r : 1;
      const g = tint ? tint.g : 1;
      const b = tint ? tint.b : 1;
      const srcColor = geometry.getAttribute('color');
      const dst = out.color;
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * 3;
        if (srcColor) {
          dst[o] = srcColor.getX(v) * r;
          dst[o + 1] = srcColor.getY(v) * g;
          dst[o + 2] = srcColor.getZ(v) * b;
        } else {
          dst[o] = r; dst[o + 1] = g; dst[o + 2] = b;
        }
      }
    }

    if (geometry.index) {
      const srcIdx = geometry.index;
      if (flipWinding) {
        for (let k = 0; k < srcIdx.count; k += 3) {
          index[iOffset + k] = srcIdx.getX(k) + vOffset;
          index[iOffset + k + 1] = srcIdx.getX(k + 2) + vOffset;
          index[iOffset + k + 2] = srcIdx.getX(k + 1) + vOffset;
        }
      } else {
        for (let k = 0; k < srcIdx.count; k++) index[iOffset + k] = srcIdx.getX(k) + vOffset;
      }
      iOffset += srcIdx.count;
    } else if (flipWinding) {
      for (let k = 0; k < count; k += 3) {
        index[iOffset + k] = vOffset + k;
        index[iOffset + k + 1] = vOffset + k + 2;
        index[iOffset + k + 2] = vOffset + k + 1;
      }
      iOffset += count;
    } else {
      for (let k = 0; k < count; k++) index[iOffset + k] = vOffset + k;
      iOffset += count;
    }
    vOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  for (const name of attrNames) {
    merged.setAttribute(name, new THREE.BufferAttribute(out[name], first.getAttribute(name).itemSize));
  }
  if (bakeVertexColors) merged.setAttribute('color', new THREE.BufferAttribute(out.color, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// The integrated/software tier draws the hall's authored props on Lambert (one light response,
// no PBR IBL) instead of Standard. Lambert shades the same normal and AO maps as Standard, so
// the authored surface detail — the racks' ribs and fasteners, the pods' panel seams — survives
// the demotion; only roughness and metalness go, and these props are painted steel whose read is
// their normal/colour detail, not a highlight.
export function demoteStaticMaterialForIntegrated(material, own) {
  if (!material || !material.isMeshStandardMaterial || material.transparent || material.alphaTest > 0
      || material.userData?.spacefaceLampBusChannel || material.userData?.lampBus) {
    return material;
  }
  const next = own(new THREE.MeshLambertMaterial({
    color: material.color ? material.color.clone() : new THREE.Color(0xffffff),
    map: material.map || null,
    normalMap: material.normalMap || null,
    aoMap: material.aoMap || null,
    aoMapIntensity: Number.isFinite(material.aoMapIntensity) ? material.aoMapIntensity : 1,
    emissive: material.emissive ? material.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: material.emissiveMap || null,
    emissiveIntensity: Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 1,
    vertexColors: !!material.vertexColors,
    side: material.side,
    flatShading: !!material.flatShading,
    fog: material.fog !== false,
    dithering: !!material.dithering,
    name: material.name || '',
  }));
  if (next.normalMap && material.normalScale && material.normalScale.isVector2) {
    next.normalScale.copy(material.normalScale);
  }
  if (material.userData) next.userData = { ...material.userData };
  return next;
}

function coalesceMaterialBuckets(chunks, own, keepSingleInFallback = false, integratedTier = false) {
  const buckets = new Map();
  const fallback = [];
  const demoted = integratedTier ? new Map() : null;
  const demote = (material) => {
    if (!integratedTier || !material) return material;
    let cached = demoted.get(material);
    if (!cached) {
      cached = demoteStaticMaterialForIntegrated(material, own);
      demoted.set(material, cached);
    }
    return cached;
  };
  const mergePostDemote = integratedTier;
  for (const chunk of chunks) {
    const mat = mergePostDemote ? demote(chunk.material) : chunk.material;
    const key = staticMaterialKey(mat);
    if (!key || !chunk.geometry?.isBufferGeometry) {
      fallback.push(integratedTier ? { ...chunk, material: demote(chunk.material) } : chunk);
      continue;
    }
    let bucket = buckets.get(key);
    if (!bucket) { bucket = []; buckets.set(key, bucket); }
    bucket.push(mergePostDemote ? { ...chunk, material: mat } : chunk);
  }
  const merged = [];
  for (const bucket of buckets.values()) {
    const baseMaterial = bucket[0].material;
    const baseColorHex = baseMaterial.color ? baseMaterial.color.getHex() : 0xffffff;
    const hasDistinctColors = bucket.some((c) => (c.material.color ? c.material.color.getHex() : 0xffffff) !== baseColorHex);
    const hasAnyVertexColors = bucket.some((c) => !!c.geometry.getAttribute('color'));
    const bakeVertexColors = hasDistinctColors || hasAnyVertexColors;
    if (keepSingleInFallback && bucket.length === 1 && !bakeVertexColors) {
      const single = bucket[0];
      fallback.push(integratedTier ? { ...single, material: demote(single.material) } : single);
      continue;
    }
    const mergedGeometry = mergeStaticChunkGeometries(bucket, bakeVertexColors);
    if (!mergedGeometry) {
      for (const item of bucket) fallback.push(integratedTier ? { ...item, material: demote(item.material) } : item);
      continue;
    }
    own(mergedGeometry);
    let material = baseMaterial;
    if (bakeVertexColors && typeof baseMaterial.clone === 'function') {
      material = own(cloneMaterialPreservingShaderHooks(baseMaterial));
      if (material.color) material.color.setHex(0xffffff);
      material.vertexColors = true;
      material.needsUpdate = true;
    }
    material = demote(material);
    merged.push({ name: bucket[0].name, geometry: mergedGeometry, material });
  }
  return { merged, fallback };
}

function mountStaticChunksMerged(root, chunks, own, integratedTier = false) {
  const { merged, fallback } = coalesceMaterialBuckets(chunks, own, false, integratedTier);
  for (const item of merged) {
    const mesh = new THREE.Mesh(item.geometry, item.material);
    mesh.name = 'Foundry static props';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    freezeStaticMatrix(mesh);
    root.add(mesh);
  }
  for (const item of fallback) {
    const mesh = new THREE.Mesh(item.geometry, item.material);
    mesh.name = item.name || 'Foundry static prop';
    mesh.applyMatrix4(item.matrix);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    freezeStaticMatrix(mesh);
    root.add(mesh);
  }
}

function mountPart(root, record, placements, name, batches, own, staticChunks = null, preferredLod = STATIC_PROP_LOD, integratedTier = false) {
  const model = new THREE.Group();
  model.name = name;
  const mountedRecord = recordAtPreferredLod(record, preferredLod);
  instantiatePackagedPrimitives(mountedRecord, model);
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) return false;
  const centre = bounds.getCenter(new THREE.Vector3());
  centre.y = bounds.min.y;
  const size = bounds.getSize(new THREE.Vector3());
  const pose = new THREE.Object3D();
  const anchor = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const moving = name === 'Foundry cargo';
  const poses = placements.map(({ x, y = FOUNDRY_DECK_Y, z, yaw = 0, fit, height }) => {
    const scale = fit / Math.max(size.x, size.y, size.z);
    pose.scale.set(scale, height && size.y > 0 ? height / size.y : scale, scale);
    pose.rotation.y = yaw;
    pose.position.set(x, y, z).sub(anchor.copy(centre).multiply(pose.scale).applyQuaternion(pose.quaternion));
    pose.updateMatrix();
    return pose.matrix.clone();
  });
  if (!moving && staticChunks) {
    for (const mesh of model.children) {
      mesh.updateMatrix();
      for (const poseMatrix of poses) {
        staticChunks.push({
          name,
          geometry: mesh.geometry,
          material: mesh.material,
          matrix: new THREE.Matrix4().multiplyMatrices(poseMatrix, mesh.matrix),
        });
      }
    }
    return model.children.length > 0 && poses.length > 0;
  }
  const localChunks = model.children.map((mesh) => {
    mesh.updateMatrix();
    return {
      name,
      geometry: mesh.geometry,
      material: mesh.material,
      matrix: mesh.matrix.clone(),
    };
  });
  const { merged, fallback } = coalesceMaterialBuckets(localChunks, own, true, integratedTier);
  const entries = [
    ...merged.map((item) => ({ ...item, primitive: null })),
    ...fallback.map((item) => ({ ...item, primitive: item.matrix })),
  ];
  for (const { geometry, material, primitive } of entries) {
    const batch = own(new THREE.InstancedMesh(geometry, material, placements.length));
    batch.name = name;
    batch.receiveShadow = true;
    // The authored kits contain fine ribs and fasteners. The structural silhouettes cast.
    batch.castShadow = false;
    if (moving) {
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.frustumCulled = false;
      batches.push({ batch, poses, primitive });
    } else {
      poses.forEach((poseMatrix, i) => batch.setMatrixAt(i, primitive ? matrix.multiplyMatrices(poseMatrix, primitive) : poseMatrix));
    }
    freezeStaticMatrix(batch);
    root.add(batch);
  }
  return entries.length > 0 && placements.length > 0;
}

// The static placements are fixed for this module. The same four release files feed every
// occurrence, including the pods. A source override must always go through its own loader.
export function foundryStaticKey(files) {
  const hashes = [];
  for (const file of files) {
    const hash = lookupAsset(`${RELEASE_PROP_ROOT}${file}.glb`)?.hash;
    if (!hash) return '';
    hashes.push(hash);
  }
  return 'foundry-props-v1|' + hashes.join('|');
}

export function foundryProductKey(key, jobs) {
  return JSON.stringify([key, FOUNDRY_DECK_Y, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z,
    jobs.filter(job => job[2] !== 'Foundry cargo')]);
}

export async function packFoundryStatics(loaded, active) {
  const statics = loaded.filter(row => row.record && row.name !== 'Foundry cargo');
  const geometries = new Set(statics.flatMap(({ record, preferredLod }) =>
    recordAtPreferredLod(record, preferredLod).primitives.map(row => row.geometry)));
  const release = retainPackageGeometryCpu(geometries);
  try {
    await rehydrateDetachedGeometries(geometries);
    if (!active()) return null;
    const chunks = [];
    for (const { record, placements, name, preferredLod } of statics) {
      mountPart(null, record, placements, name, null, null, chunks, preferredLod);
    }
    const { sectors, fallback } = partitionFoundryStaticChunks(chunks);
    const ordered = !fallback.length;
    const input = ordered ? sectors.flatMap(sector => sector.chunks) : chunks;
    const geometry = input.length && mergeStaticChunkGeometries(input, true, true);
    if (geometry && ordered) geometry.userData.foundrySectors = foundryStaticSectorRanges(sectors);
    return geometry || null;
  } finally {
    release();
  }
}

function* createFoundrySetSteps(scene, {
  renderer, loadPart = loadAuthoredPart, loadDeckTexture = null, gpu = null, shadows = true,
  requireAuthoredProps = false, signal,
} = {}) {
  if (requireAuthoredProps && !renderer) throw new Error('Foundry authored props require a renderer');
  // The hall is anchored. Only a changed hall anchor or floating origin needs to force
  // descendant world matrices to follow the root.
  const root = freezeStaticMatrix(new THREE.Group());
  root.name = 'Foundry industrial deck';
  const integratedTier = gpu?.tier === 'integrated' || gpu?.tier === 'software';
  const cheapMat = integratedTier;
  const shareDeckProgram = cheapMat && !shadows;
  const center = { x: 0, z: 0 };
  const local = { x: 0, z: 0 };
  const resources = new Set();
  const own = resource => { resources.add(resource); return resource; };
  let disposed = false;
  const active = () => !disposed && !signal?.aborted;
  const bakeReady = renderer ? loadFoundryLightBake() : null;
  let storedLight = null;
  // The round's bank plates as moving solids for the light mask; applied now or when the bake lands.
  let bankSolids = [];
  function publishBankSolids() {
    if (!storedLight) return;
    storedLight.occupancy.setBanks(bankSolids);
    storedLight.occupancy.flush();
  }
  const bodyMaterials = new WeakMap();
  const tintedMeshes = new Map();
  function releaseBodyTint(mesh) {
    const binding = tintedMeshes.get(mesh);
    if (!binding) return;
    tintedMeshes.delete(mesh);
    bodyTintOwners.delete(mesh);
    if (mesh.isInstancedMesh) mesh.removeEventListener('dispose', releaseDisposedBodyTint);
    if (mesh.material === binding.material) mesh.material = binding.source;
    if (--binding.users > 0) return;
    bodyMaterials.delete(binding.source);
    binding.material.dispose();
  }

  function tintBody(mesh) {
    // Leave transient 2-frame hit-flash clones untouched so hullHitFlash.swapOut can restore the
    // existing Foundry-tinted material cleanly instead of baking the flash emissive into a new clone.
    if (!mesh.isMesh || mesh.material?.userData?.sfHitFlashClone
      || tintedMeshes.get(mesh)?.material === mesh.material) return;
    releaseFoundryBodyTint(mesh);
    const source = mesh.material;
    if (!source || source.transparent || source.wireframe
      || (!source.isMeshStandardMaterial && !source.isMeshPhongMaterial && !source.isMeshLambertMaterial)) return;
    let binding = bodyMaterials.get(source);
    if (!binding) {
      binding = { source, material: makeFoundryBodyLightMaterial(source, storedLight), users: 0 };
      bodyMaterials.set(source, binding);
    }
    binding.users++;
    tintedMeshes.set(mesh, binding);
    bodyTintOwners.set(mesh, releaseBodyTint);
    if (mesh.isInstancedMesh) mesh.addEventListener('dispose', releaseDisposedBodyTint);
    mesh.material = binding.material;
  }
  let lightDirectionField = null;
  let lightBakeStats = null;
  const storedWorldMatrix = new THREE.Matrix4();
  function syncStoredLightSpace() {
    root.updateWorldMatrix(true, false);
    if (storedWorldMatrix.equals(root.matrixWorld)) return;
    storedWorldMatrix.copy(root.matrixWorld);
    storedLight.worldToHall.copy(storedWorldMatrix).invert();
  }
  const canLoadDeckTexture = loadDeckTexture !== null || (typeof document !== 'undefined' && typeof Image !== 'undefined');
  // Every image the hall reads comes through one loader: the caller's hook, else the browser's own.
  const loadSetTexture = loadDeckTexture
    ? path => Promise.resolve().then(() => loadDeckTexture(path))
    : canLoadDeckTexture ? path => new THREE.TextureLoader().loadAsync(path) : null;
  // The level's walls and machines are dark steel: both draw through the instance-tint
  // stored-light program, so each block's authored colour reaches the screen.
  const steel = own(cheapMat
    ? new THREE.MeshLambertMaterial({ color: 0xffffff })
    : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.12, color: 0xffffff }));
  // A closed hall has no sky. The shared deep-space environment (normalised bright for hull
  // reflections) lit the level's dark steel near-white and pale blue; the level is lit only by its
  // key, its practicals and its pools, so the steel takes none of it.
  if (steel.isMeshStandardMaterial) steel.envMapIntensity = 0;
  // Floor paint is flat worn paint: no sheen, no panel seams, no sky.
  const paint = own(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }));
  const floor = markWideReceiver(own(steel.clone()));
  // The map replaces its own mean in one material write. Compacted instances
  // keep their exact colours through streaming, a missing map and the light bake.
  floor.color.setScalar(FOUNDRY_WORN_STEEL_MEAN);
  const grout = markWideReceiver(own(new THREE.MeshLambertMaterial({ color: foundryGroutColor() })), { underlay: true });
  if (!shareDeckProgram) {
    useDeckShadowFilter(floor);
    useDeckShadowFilter(grout);
  }
  // One tint cell for every lamp lens in the hall (work lamps, bank markers, door and press lamps). A
  // boss round moves it white to furnace amber; white the rest of the time, so the lenses are unchanged.
  const lampTint = { value: new THREE.Vector3(1, 1, 1) };
  const bossLook = createFoundryBossLook();
  let bossHulls = 0;
  let pilotFlying = false;
  let runRound = 1;
  // A hall left while its skyline is still loading drops the image instead of owning it after dispose.
  const backdrop = createFoundryBackdrop(root, own, GANTRIES, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, loadSetTexture
    && (path => loadSetTexture(path).then(texture => (active() ? texture : (texture?.dispose?.(), null)))));
  backdrop.set(foundryBackdropForRound(runRound));
  // One opaque unlit material for every lamp lens, warning beacon, press tell bar, hearth, mouth,
  // press bed and escapement pit. Per-fixture brightness is baked into vertex colours (and press
  // state into instanceColour) so repeated housing lenses stay below bloom while door warnings keep
  // their bright cores, all sharing the boss tint cell and breaker blackout scalar.
  const fixtures = {
    lens: own(buildLampLens()),
    workLens: own(buildLampLens(new THREE.Color(FOUNDRY_LIGHT.lampCore).multiplyScalar(0.55))),
    warningLens: own(buildLampLens(new THREE.Color(FOUNDRY_LIGHT.lampCore).multiplyScalar(1.15))),
    lamp: own(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })),
  };
  useLampTint(fixtures.lamp, lampTint);
  const box = machinedBoxGeometry();
  const simpleBox = own(buildSimpleBoxGeometry());
  const machineBox = own(buildMachineBoxGeometry());
  const paintMark = own(buildPaintMarkGeometry());
  const plateGeometry = own(buildDeckPlateGeometry());
  const { foundation, tiles } = buildDeck(root, grout, floor, plateGeometry);
  own(foundation.geometry);
  yield 'foundation';
  let deckReady = null;
  // The deck plates take the gasketed plate map; the walls, machines and props keep the cold-rolled steel
  // grain (their stored-light program projects it in hall space), loaded beside it.
  let structureSteel = null;
  let retireSteelSheet = null;
  let steelReady = null;
  const applyDeckTexture = texture => {
    if (texture?.isTexture !== true) throw new Error('Foundry deck texture is unavailable');
    if (!active()) return texture.dispose();
    floor.map = own(prepareDeckTexture(texture));
    floor.color.setScalar(1);
    floor.needsUpdate = true;
  };
  const applySteelTexture = texture => {
    if (texture?.isTexture !== true) throw new Error('Foundry structure steel texture is unavailable');
    if (!active()) return texture.dispose();
    structureSteel = own(prepareDeckTexture(texture));
    retireSteelSheet = publishSteelSheet(structureSteel);
  };
  if (loadSetTexture) {
    // Through the caller's hook a missing map is an error; the browser's own loader keeps the solid steel finish.
    const keepSolid = loadDeckTexture ? undefined : () => {};
    deckReady = loadSetTexture(FOUNDRY_DECK_TEXTURE).then(applyDeckTexture, keepSolid);
    steelReady = loadSetTexture(FOUNDRY_NIGHT_STEEL_TEXTURE).then(applySteelTexture, keepSolid);
  }
  fixtures.paint = paint;
  yield 'materials';
  const { machinery, gateRoof, lenses, rows: machineryRows } = buildMachinery(root, steel, machineBox, fixtures);
  const breaches = createFoundryBreaches(machinery, machineryRows, LEVEL_ROWS.breaches);
  const publishMachinerySightlineCutaway = createMachinerySightlineCutaway(machinery, machineryRows);
  yield 'machinery';
  const paintMesh = blocks(root, 'Foundry floor paint', paintMark, paint, LEVEL_ROWS.paint);
  // The die beds and smelter grates: one static draw of real slat faces, hidden until the slat strip lands.
  const grateMaterial = own(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, name: 'foundry-slat-grates' }));
  const grateMesh = new THREE.Mesh(own(buildSlatGrateGeometry()), grateMaterial);
  grateMesh.name = 'Foundry slat grates';
  grateMesh.receiveShadow = true;
  grateMesh.visible = false;
  freezeStaticMatrix(grateMesh);
  root.add(grateMesh);
  const rackMaterial = own(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, name: 'foundry-press-racks' }));
  // The trim strips repeat along their length (U) and clamp across (V); full mip chain, trilinear, anisotropic.
  const applyTrimStrip = (material, mesh) => texture => {
    if (texture?.isTexture !== true) return;
    if (!active()) return texture.dispose();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = ANISOTROPY_MAX;
    material.map = own(texture);
    material.needsUpdate = true;
    mesh.visible = true;
  };
  // Stencils and spray tags (bay numbers, lane arrows, hazard marks, the X-eyed smiley): one static mesh
  // over the paint, invisible (opacity 0) until its worn-paint atlas has loaded.
  const stencil = own(new THREE.MeshLambertMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, name: 'foundry-stencils',
  }));
  // The two live rams share this existing draw with the floor.
  const stencilFloorRows = STENCIL_ROWS.filter(row => !row.wall);
  const stencilMesh = new THREE.Mesh(own(buildFoundryStencilGeometry(stencilFloorRows)), stencil);
  stencilMesh.name = 'Foundry stencils';
  stencilMesh.receiveShadow = true;
  stencilMesh.frustumCulled = false;
  stencilMesh.renderOrder = -1;
  freezeStaticMatrix(stencilMesh);
  root.add(stencilMesh);
  // The big wall tag is its own mesh (same material), with the hall's circuit number beside it: both hide with the
  // wall row they are sprayed on whenever the sightline cutaway shrinks that wall, so neither hangs in mid-air.
  const wallTag = new THREE.Mesh(own(buildFoundryStencilGeometry([...STENCIL_ROWS, ...foundryCircuitRows()].filter(row => row.wall))), stencil);
  wallTag.name = 'Foundry wall tag';
  wallTag.frustumCulled = false;
  wallTag.renderOrder = -1;
  freezeStaticMatrix(wallTag);
  root.add(wallTag);
  const wallTagRow = wallTagRowIndex(machineryRows, STENCIL_ROWS.find(row => row.wall) ?? { x: 0, y: 0, z: 0 });
  const applyStencilTexture = texture => {
    if (texture?.isTexture !== true) return;
    if (!active()) return texture.dispose();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = ANISOTROPY_MAX;
    stencil.map = own(texture);
    stencil.needsUpdate = true;
    stencil.opacity = 1;
  };
  // A missing optional atlas leaves the plain deck: no stencils, nothing else changes.
  const stencilReady = loadSetTexture
    ? loadSetTexture(FOUNDRY_STENCIL_TEXTURE_PATH).then(applyStencilTexture, () => {})
    : Promise.resolve();
  let staticRows = createStaticWorldCells(root, [tiles, paintMesh, lenses]);
  // Architecture appends a housing for every lens in lamp order. Live
  // presses have their own warning bank, outside this packed work-light draw.
  const lampSeats = LEVEL_ROWS.lamps.map((row, i) => LIVE_PRESS_LAMP_ROWS.includes(row)
    ? -1 : LEVEL_ROWS.blocks.length - LEVEL_ROWS.lamps.length + i).filter(i => i >= 0);
  const hiddenLamps = new Uint8Array(lampSeats.length);
  const tallyBoard = createFoundryTallyBoard(root, own);
  const { rows: heatRows, fixtures: heatFixtures, pressRow: pressGlowRow, shaftRow } = foundryHeatRows();
  // The fire keeps its baked falloff in vertex colours; hearth, mouths, beds, the Escapement's pit
  // and all opaque lamps share the single unlit material (1-instance batches match the lamp shader).
  const heat = createFoundryHeatGeometry(heatRows, 'sf-foundry-heat');
  const pit = createFoundryHeatGeometry(foundryEscapementPitRows(), 'sf-foundry-escapement-pit');
  const heatMesh = blocks(root, 'Foundry live hearth and mouths', own(heat.geometry), fixtures.lamp,
    [[0, 0, 0, 1, 1, 1]], false, false);
  heatMesh.frustumCulled = false; // it spans the hall
  const heatColor = new THREE.Color(GRATE_GLOW_HEX.cold);
  for (const row of pressGlowRow.values()) heat.setRow(row, heatColor);
  heat.setRow(shaftRow, heatColor.setHex(HEARTH_HEX.swell));
  for (const { machine, first, end } of heatFixtures) {
    heatColor.setHex(machine.kind === 'hearth' ? HEARTH_HEX.idle : SMELTER_IDLE_HEX);
    for (let row = first; row < end; row++) heat.setRow(row, heatColor);
  }
  // Runway, hoist house and trolley share the hall's steel.
  const crane = steelBlocks(root, 'Foundry bridge crane', simpleBox, steel, CRANE_RAIL_ROWS, false, false);
  const craneHouse = steelBlocks(root, 'Foundry crane hoist house', simpleBox, steel, CRANE_HOUSE_ROWS, false, false);
  const craneTrolley = steelBlocks(root, 'Foundry crane trolley', simpleBox, steel, CRANE_TROLLEY_ROWS, false, false);
  craneTrolley.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (const mesh of [crane, craneHouse, craneTrolley]) {
    mesh.position.set(FOUNDRY_CRANE.x, 0, FOUNDRY_CRANE.z + (mesh === craneTrolley ? FOUNDRY_CRANE.stockZ : 0));
    mesh.updateMatrix();
  }
  // The rails and house are fixed. The trolley's jaws can open while cut away.
  const publishRailCutaway = createMachinerySightlineCutaway(crane, CRANE_RAIL_ROWS);
  const publishCraneHouseCutaway = createMachinerySightlineCutaway(craneHouse, CRANE_HOUSE_ROWS);
  const publishTrolleyCutaway = createMovingRowSightlineCutaway(craneTrolley, CRANE_TROLLEY_ROWS.length, { edgeWu: 0 });
  // The load the trolley takes home when a round clear takes the live billet off the clamp: the
  // billet's own build, hidden the rest of the time.
  const craneLoadProxy = buildFoundryBillet({ radius: FOUNDRY_BILLET.radius });
  craneLoadProxy.name = 'Foundry crane load';
  craneLoadProxy.visible = false;
  root.add(craneLoadProxy);
  // A billet the crane melts down sinks glowing into the deck where it lay (two, for the rare tick
  // that melts the one on the drop and the oldest on the deck together).
  const billetMelts = [0, 1].map(() => {
    const body = buildFoundryBillet({ radius: FOUNDRY_BILLET.radius });
    body.name = 'Foundry billet melt';
    body.visible = false;
    root.add(body);
    return { body, left: 0 };
  });
  // The trolley's run: along the rail from `fromZ` to `toZ` starting at sim time `at` (null: on the
  // next drawn frame), riding with the room's live load `carry` while the clamp holds it.
  const trolley = { z: FOUNDRY_CRANE.stockZ, fromZ: FOUNDRY_CRANE.stockZ, toZ: FOUNDRY_CRANE.stockZ,
    at: -Infinity, carry: null, jawsOpen: false };
  let craneFlashReduce = false;
  const jawPose = new THREE.Object3D();
  // The trolley runs home from where it stands (at sim time `at`; null: the next drawn frame),
  // jaws open, or still gripping the round's load when the round took it off the clamp.
  const sendTrolleyHome = (at, withLoad) => {
    trolley.carry = null;
    trolley.fromZ = trolley.z;
    trolley.toZ = FOUNDRY_CRANE.stockZ;
    trolley.at = Number.isFinite(at) ? at : null;
    craneLoadProxy.visible = withLoad;
    craneLoadProxy.position.set(FOUNDRY_CRANE.x, CRANE_BILLET_Y, FOUNDRY_CRANE.z + trolley.z);
    setCraneJaws(!withLoad);
  };
  const setCraneJaws = open => {
    if (trolley.jawsOpen === open) return;
    trolley.jawsOpen = open;
    for (const row of CRANE_JAW_ROWS) {
      const [x, y, z, w, h, d] = CRANE_TROLLEY_ROWS[row];
      jawPose.position.set(x + Math.sign(x) * (open ? CRANE_JAW_OPEN_WU : 0), y, z);
      jawPose.scale.set(w, h, d);
      jawPose.rotation.set(0, 0, open ? Math.sign(x) * 0.35 : 0);
      jawPose.updateMatrix();
      craneTrolley.setMatrixAt(row, jawPose.matrix);
    }
    craneTrolley.instanceMatrix.needsUpdate = true;
    craneTrolley.computeBoundingSphere();
  };
  const stencilDrop = buildDropStencil();
  const dropMaterial = own(fixtures.lamp.clone());
  dropMaterial.transparent = true;
  dropMaterial.depthWrite = false;
  dropMaterial.color.setScalar(1);
  useLampTint(dropMaterial, lampTint);
  const dropLight = freezeStaticMatrix(new THREE.Mesh(own(stencilDrop.geometry), dropMaterial));
  dropLight.name = 'Foundry billet drop zone';
  dropLight.visible = false;
  root.add(dropLight);
  let dropAt = 0;
  let litBillet = null;
  // The crane and the Escapement are hall furniture: drawn on their hall-local seats in every round
  // and between rounds, at rest until the hall's machine clock runs (the presses do the same).
  const escapement = blocks(root, 'Foundry escapement wheel', createFoundryEscapementGeometry(), steel, ESCAPEMENT_WHEEL_ROW, false, true);
  const escapementPit = blocks(root, 'Foundry escapement pit', own(pit.geometry), fixtures.lamp,
    [[0, 0, 0, 1, 1, 1]], false, false);
  const paintPit = hex => {
    heatColor.setHex(hex);
    for (let i = 0; i < ESCAPEMENT_PIT_SECTORS; i++) pit.setRow(i, heatColor);
  };
  paintPit(ESCAPEMENT_PIT_HEX.calm);
  for (const mesh of [escapement, escapementPit]) {
    mesh.position.set(FOUNDRY_ESCAPEMENT.x, FOUNDRY_DECK_Y, FOUNDRY_ESCAPEMENT.z);
    mesh.updateMatrix();
  }
  // The wheel's angle: it turns from `escapementBase` while the clock runs and rests where it
  // stopped when the clock stops, so no round start or round clear ever snaps it.
  let escapementAngle = 0;
  let escapementBase = 0;
  let escapementEpoch = null;
  let escapementHex = ESCAPEMENT_PIT_HEX.calm;
  root.add(foundation);
  for (const object of root.children) if (object.isInstancedMesh) own(object);
  yield 'level-rows';

  const blank = [0, 0, 0, 1, 1, 1, 0xffffff];
  const blankUncolored = [0, 0, 0, 1, 1, 1];
  const walls = own(steelBlocks(root, 'Foundry bank foundations', box, steel,
    Array(BANK_CAPACITY * 9).fill(blank), true, true));
  let publishBankSightlineCutaway = null;
  const bankLenses = own(blocks(root, 'Foundry bank marker lenses', fixtures.workLens, fixtures.lamp,
    Array(BANK_CAPACITY * 2).fill(blankUncolored), false, false));
  walls.count = bankLenses.count = 0;
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const cargo = [];
  const cargoFrustum = new THREE.Frustum();
  const cargoProjection = new THREE.Matrix4();
  const cargoBounds = CONVEYORS.map(belt => new THREE.Box3(
    new THREE.Vector3(belt.x - 25, FOUNDRY_DECK_Y - 10, belt.z - BELT_LENGTH),
    new THREE.Vector3(belt.x + 25, FOUNDRY_DECK_Y + 30, belt.z + BELT_LENGTH)));
  const cargoWorldBounds = new THREE.Box3();
  let cargoVisibility = 3;
  let elapsed = 0;
  let lightElapsed = 0;
  let breakerAt = null;
  let lastUnlitGain = 1;
  let housePulse = 0;
  let machineStartedAt = null;
  // R13-6: per-press trap clocks — `{ originS, tellS, surgeS }` in machine-elapsed units,
  // keyed by pressId. Rebuilt on each `foundry:machineClock` trap receipt so the visible tell
  // is the same short clock the crusher's verdict reads.
  const pressTrapClocks = new Map();
  let roundFurnace = 0;
  let furnaceFlare = false;
  let bankWave = null;
  const owner = 'foundry-arena-set';
  // Blast doors: two leaves (each with a chevron band) and two warning lamps per door, animated
  // in place from hall-local seats. One dynamic instanced draw for all leaves, one for all lamps.
  const doors = FOUNDRY_LEVEL_PLAN.doors.map(door => ({
    door, open: 0, target: 0, closeAt: 0, lampsAt: 0, top: doorTop(door),
  }));
  const gateDoor = doors.find(d => d.door.opening === true) || null;
  const leaves = own(steelBlocks(root, 'Foundry blast door leaves', simpleBox, steel,
    Array(doors.length * 4).fill(blank), true, false));
  const doorLamps = own(blocks(root, 'Foundry blast door lamps', fixtures.warningLens, fixtures.lamp,
    Array(doors.length * 2).fill(blankUncolored), false, false));
  const updateDoorMotion = createFoundryDoorMotion({
    doors, leaves, doorLamps, leafColor: LEVEL_COLORS.leaf, hazardColor: LEVEL_COLORS.hazard,
  });
  for (const mesh of [leaves, doorLamps]) {
    mesh.matrixAutoUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
  }
  const ramHeight = 6;
  const ramY = FOUNDRY_DECK_Y + 30 + ramHeight / 2;
  const ramRows = LIVE_PRESS_LAYOUT.map(({ press }) => {
    const { x, z, width, depth } = foundryRamFootprint(press);
    return [x, ramY, z, width, ramHeight, depth, LEVEL_COLORS.piston, 0, STEEL.rail, STEEL.rail];
  });
  // A raised ram is an open rim, so a pilot sees through it to the bed; its strike face closes for the stroke. The crusher
  // keeps its lid. Each rim has four slots of its own after the faces.
  const rim = 6;
  const rimIndex = LIVE_PRESS_LAYOUT.map(({ press }, i) => {
    if (press.id === FOUNDRY_CRUSHER_PRESS.id) return null;
    const [x, y, z, width, , depth, ...finish] = ramRows[i];
    for (const side of [-1, 1]) ramRows.push([x + side * (width - rim) / 2, y, z, rim, ramHeight, depth, ...finish]);
    for (const side of [-1, 1]) ramRows.push([x, y, z + side * (depth - rim) / 2, width - rim * 2, ramHeight, rim, ...finish]);
    return ramRows.length - 4;
  });
  const ramMesh = own(steelBlocks(root, 'Foundry press rams', simpleBox, steel, ramRows, true, false));
  ramMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ramMesh.frustumCulled = false;
  const publishRamCutaway = createMovingRowSightlineCutaway(ramMesh, ramRows.length);
  // Static industrial press superstructure (yokes, collars, bolsters, slide guide channels).
  const frameMesh = own(steelBlocks(root, 'Foundry press frames', simpleBox, steel, PRESS_FRAME_ROWS, true, false));
  const publishFrameCutaway = createMachinerySightlineCutaway(frameMesh, PRESS_FRAME_ROWS);
  // Moving 3D forged toothed jaws aligned with every live press's bed gaps, driven by each press's dropWu.
  const jawRows = LIVE_PRESS_LAYOUT.map(({ press }) => {
    const { x, z } = foundryRamFootprint(press);
    return [x, ramY, z, 1, 1, 1, LEVEL_COLORS.piston, press.yaw % 2 === 1 ? Math.PI / 2 : 0];
  });
  const jawGeometry = own(buildPressJawGeometry());
  const jawMesh = own(blocks(root, 'Foundry press jaws', jawGeometry, steel, jawRows, true, false));
  jawMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  jawMesh.frustumCulled = false;
  const jawHidden = new Uint8Array(jawRows.length);
  const jawCutPose = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  const jawCamWorld = new THREE.Vector3();
  const jawCamLocal = new THREE.Vector3();
  const jawFocusLocal = new THREE.Vector3();
  const jawInvWorld = new THREE.Matrix4();
  const jawBoundsRows = LIVE_PRESS_LAYOUT.map(({ press }) => {
    const { x, z } = foundryRamFootprint(press);
    const alongZ = press.yaw % 2 === 0;
    const offset = 21.8;
    return [
      alongZ ? [x, ramY, z - offset, 92, 6.6, 7.2, 0, 0] : [x - offset, ramY, z, 7.2, 6.6, 92, 0, 0],
      alongZ ? [x, ramY, z + offset, 92, 6.6, 7.2, 0, 0] : [x + offset, ramY, z, 7.2, 6.6, 92, 0, 0],
    ];
  });
  jawMesh.userData.sightlineHidden = jawHidden;
  const publishJawCutaway = (camera, focusWorld) => {
    const useCamera = !!(camera && focusWorld);
    if (useCamera) {
      camera.getWorldPosition(jawCamWorld);
      jawInvWorld.copy(jawMesh.matrixWorld).invert();
      jawCamLocal.copy(jawCamWorld).applyMatrix4(jawInvWorld);
      jawFocusLocal.copy(focusWorld).applyMatrix4(jawInvWorld);
    }
    let changed = false;
    let hiddenCount = 0;
    for (let i = 0; i < livePresses.length; i++) {
      const bars = jawBoundsRows[i];
      const dropY = ramY - (livePresses[i].frame?.dropWu ?? 0);
      bars[0][1] = dropY;
      bars[1][1] = dropY;
      const wasHidden = jawHidden[i] === 1;
      const test = wasHidden ? FOUNDRY_SIGHTLINE_ROW_TEST.exit : FOUNDRY_SIGHTLINE_ROW_TEST.enter;
      const blocksView = useCamera
        && (foundryRowBlocksSightline(bars[0], jawCamLocal, jawFocusLocal, test)
          || foundryRowBlocksSightline(bars[1], jawCamLocal, jawFocusLocal, test));
      if (blocksView) hiddenCount++;
      if (blocksView === wasHidden) continue;
      jawHidden[i] = blocksView ? 1 : 0;
      if (blocksView) {
        jawCutPose.setPosition(bars[0][0], dropY, bars[0][2]);
        jawMesh.setMatrixAt(i, jawCutPose);
      } else {
        posedJaw.copy(livePresses[i].raisedJaw);
        posedJaw.elements[13] -= livePresses[i].frame?.dropWu ?? 0;
        jawMesh.setMatrixAt(i, posedJaw);
      }
      changed = true;
    }
    if (changed) jawMesh.instanceMatrix.needsUpdate = true;
    jawMesh.userData.movingSightlineCutawayCount = hiddenCount;
    return changed;
  };
  // Keep each press lamp seated at its column centre, enlarged into a readable overhead beacon bar.
  const enlargedPressLampRows = LIVE_PRESS_LAYOUT.flatMap(({ press, lamps }) => {
    const scale = press.yaw % 2 === 1 ? PRESS_BEACON_SCALE_ALONG_X : PRESS_BEACON_SCALE_ALONG_Z;
    return lamps.map(([x, y, z]) => [x, y, z, scale[0], scale[1], scale[2]]);
  });
  const pressLamps = own(blocks(root, 'Foundry press lamps', fixtures.lens, fixtures.lamp,
    enlargedPressLampRows, false, false));
  // Four corner tell bars on every live press yoke, sharing fixtures.lamp and lamp state.
  // Give the tell bar geometry a constant vertex colour so it matches pressLamps' USE_COLOR program.
  const tellBarGeometry = own(simpleBox.clone());
  tellBarGeometry.setAttribute('color', new THREE.Float32BufferAttribute(
    new Float32Array(tellBarGeometry.attributes.position.count * 3).fill(1.45), 3));
  const pressTellBars = own(blocks(root, 'Foundry press tell bars', tellBarGeometry, fixtures.lamp,
    PRESS_TELL_BAR_ROWS, false, false));
  pressTellBars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PRESS_TELL_BAR_ROWS.length * 3), 3);
  pressTellBars.instanceColor.setUsage(THREE.DynamicDrawUsage);
  const publishTellBarCutaway = createMachinerySightlineCutaway(pressTellBars, PRESS_TELL_BAR_ROWS);
  const raisedJawPose = new THREE.Matrix4();
  const posedJaw = new THREE.Matrix4();
  const livePresses = LIVE_PRESS_LAYOUT.map(({ press }, ramIndex) => {
    jawMesh.getMatrixAt(ramIndex, raisedJawPose);
    return {
      id: press.id,
      toy: null,
      frame: null,
      elapsedS: -1,
      lastJawDropWu: 0,
      lastTellLamp: 'off',
      raisedJaw: raisedJawPose.clone(),
      paint: bindFoundryRamPaint(stencilMesh.geometry, stencilFloorRows, press.id, ramY + ramHeight / 2 + 0.12),
      motion: createFoundryStartPressMotion({ ramMesh, ramIndex, lampMesh: pressLamps,
        firstLampIndex: ramIndex * 2, openFrameIndex: rimIndex[ramIndex] }),
      glowRow: pressGlowRow.get(press.id),
      glow: new THREE.Color(GRATE_GLOW_HEX.cold),
    };
  });
  function syncPressJawAndTells(press, index) {
    const frame = press.frame;
    const dropWu = frame?.dropWu ?? 0;
    if (dropWu !== press.lastJawDropWu) {
      if (jawHidden[index] !== 1) {
        posedJaw.copy(press.raisedJaw);
        posedJaw.elements[13] -= dropWu;
        jawMesh.setMatrixAt(index, posedJaw);
        jawMesh.instanceMatrix.needsUpdate = true;
      }
      press.lastJawDropWu = dropWu;
    }
    const lamp = frame?.lamp ?? 'off';
    if (lamp !== press.lastTellLamp) {
      const tint = PRESS_LAMP_COLORS[lamp] ?? PRESS_LAMP_COLORS.off;
      const first = index * 4;
      for (let k = 0; k < 4; k++) pressTellBars.setColorAt(first + k, tint);
      pressTellBars.instanceColor.needsUpdate = true;
      press.lastTellLamp = lamp;
    }
  }
  const warningPresses = WARNING_LIGHTS.map(light => livePresses.find(row => row.id === light.id));
  pressLamps.instanceColor.setUsage(THREE.DynamicDrawUsage);
  // The toothed rack face on each live ram's top: shown with the closed face, riding the stroke, gone with the cutaway.
  const rackGeometry = own(buildPressRackGeometry());
  rackGeometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const rackMesh = new THREE.Mesh(rackGeometry, rackMaterial);
  rackMesh.name = 'Foundry press racks';
  rackMesh.receiveShadow = true;
  rackMesh.frustumCulled = false;
  rackMesh.visible = false;
  freezeStaticMatrix(rackMesh);
  root.add(rackMesh);
  const rackPose = new THREE.Matrix4();
  const rackSeats = livePresses.map(() => [NaN, NaN, NaN, NaN, NaN]);
  function syncPressRacks() {
    const position = rackGeometry.attributes.position;
    let moved = false;
    livePresses.forEach((press, i) => {
      ramMesh.getMatrixAt(i, rackPose);
      const e = rackPose.elements; // rams are never turned: the diagonal is the box size
      const shown = press.frame?.fullFace === true && e[5] > ramHeight / 2;
      const seat = rackSeats[i];
      const y = shown ? e[13] + e[5] / 2 + RACK_LIFT : -1e4;
      if (seat[0] === e[12] && seat[1] === y && seat[2] === e[14] && seat[3] === e[0] && seat[4] === e[10]) return;
      seat[0] = e[12]; seat[1] = y; seat[2] = e[14]; seat[3] = e[0]; seat[4] = e[10];
      const hx = shown ? e[0] / 2 : 0;
      const hz = shown ? e[10] / 2 : 0;
      [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].forEach(([dx, dz], k) => position.setXYZ(i * 4 + k, e[12] + dx, y, e[14] + dz));
      moved = true;
    });
    if (moved) position.needsUpdate = true;
  }
  syncPressRacks();
  const stripsReady = loadSetTexture ? Promise.all([
    loadSetTexture(FOUNDRY_PRESS_SLATS_TEXTURE).then(applyTrimStrip(grateMaterial, grateMesh), () => {}),
    loadSetTexture(FOUNDRY_PRESS_SLIDER_TEXTURE).then(applyTrimStrip(rackMaterial, rackMesh), () => {}),
  ]) : Promise.resolve();
  let pressInstalledAtSim = null;
  // Presses the sim has run since this install (`pressSpoke`). A round's crusher stays seated until
  // then: the sim holds it while the room is opening, and a stroke drawn then would bite nothing.
  const spokenPresses = new Set();
  const seenArrivals = new Set();
  let arrivalWave = null;
  let hallAnchorEntity = null;
  let hallFound = false;
  scene.add(root);
  setSceneParticleFloor(scene, FOUNDRY_DECK_Y);
  const shafts = createHallShafts(scene, root, FOUNDRY_GATEHOUSE, FOUNDRY_DECK_Y, heatFixtures);
  yield 'lights';
  const assetRoot = isReleaseAssetMode() ? RELEASE_PROP_ROOT : PROP_ROOT;
  let publishStaticSectorVisibility = null;
  const jobs = foundryPropJobs();
  const key = renderer && assetRoot === RELEASE_PROP_ROOT && loadPart === loadAuthoredPart
      && !globalThis.__SF_DEV_SOURCE_ASSETS__ ? foundryStaticKey(new Set(jobs.map(job => job[0]))) : '';
  const cached = key && takeCachedStaticBatchGeometry(key);
  let releaseProps = cached && retainStaticBatchGeometry(cached);
  const sources = new Map();
  const loadJob = async ([file, placements, name, preferredLod, instanced = false]) => {
    if (!sources.has(file)) sources.set(file, loadPart(`${assetRoot}${file}.glb`, {
      renderer, slot: 'place', optional: !requireAuthoredProps, signal,
      residencyOwner: owner, isResidencyOwnerActive: active,
    }));
    const record = await sources.get(file);
    if (requireAuthoredProps && !record?.primitives?.length) throw new Error(`${name} did not load authored geometry`);
    return { record, placements, name, preferredLod, instanced };
  };
  async function mountProps() {
    // The conveyor still needs an independent model. Fetch it alongside the static room.
    const moving = jobs.filter(job => job[2] === 'Foundry cargo');
    const [bake, shipped, loaded] = await Promise.all([
      bakeReady,
      key && !cached ? loadFoundryProps(foundryProductKey(key, jobs), signal) : null,
      Promise.all((key ? moving : jobs).map(loadJob)),
    ]);
    if (!active()) { shipped?.dispose(); return; }
    if (key && !cached && !shipped) {
      const fixed = await Promise.all(jobs.filter(job => job[2] !== 'Foundry cargo').map(loadJob));
      loaded.unshift(...fixed);
      if (!active()) return;
    }
    if (bake) {
      let product = cached || shipped || await packFoundryStatics(loaded, active);
      if (!active()) { if (product && !cached) product.dispose(); return; }
      if (product) {
        if (!cached && key && product.userData.foundrySectors && (shipped || loaded.every(row => row.record?.renderPackage))) {
          product = rememberStaticBatchGeometry(key, product);
          releaseProps = retainStaticBatchGeometry(product);
        }
        const geometry = releaseProps ? bindFoundryStaticGeometry(product) : product;
        const material = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
        const roomProps = new THREE.Mesh(own(geometry), material);
        roomProps.name = 'Foundry static props';
        freezeStaticMatrix(roomProps);
        root.add(roomProps);
        const ranges = product.userData.foundrySectors;
        if (ranges) publishStaticSectorVisibility = createFoundryStaticSectorVisibility(
          roomProps, ranges, releaseProps ? product.index.array : null);
        const moving = loaded.find(row => row.name === 'Foundry cargo');
        if (moving?.record) mountPart(root, moving.record, moving.placements, moving.name, cargo, own, null, moving.preferredLod, cheapMat);
        return;
      }
    }
    const staticChunks = [];
    for (const { record, placements, name, preferredLod, instanced } of loaded) {
      const mounted = record?.primitives?.length
        && mountPart(root, record, placements, name, cargo, own, instanced ? null : staticChunks, preferredLod, cheapMat);
      if (requireAuthoredProps && !mounted) throw new Error(`${name} did not mount authored geometry`);
    }
    if (staticChunks.length > 0) mountStaticChunksMerged(root, staticChunks, own, cheapMat);
  }
  const propsReady = renderer ? mountProps() : Promise.resolve();
  // The hall's slag and scrap rocks are resident with its props, so none pops in at the reveal.
  const rocksReady = preloadThemedRocks({ arenaId: FOUNDRY_ARENA_ID, renderer, isActive: active, signal, loadPart, owner });
  const ready = Promise.all([propsReady, deckReady, bakeReady, stencilReady, rocksReady, steelReady, backdrop.ready, stripsReady]).then(([, , bake]) => {
    if (!bake || !active()) return;
    storedLight = createFoundryStoredLight(bake, own, backdrop.rim, renderer);
    lightBakeStats = {
      width: bake.width, height: bake.height, bakeMs: bake.bakeMs, cacheHit: bake.cacheHit === true,
      // Where the hall's light came from, so a cold-launch receipt can prove the shipped bake
      // landed instead of assuming it: 'shipped' the prebaked file, 'cache' a prior IndexedDB
      // copy, 'worker' the runtime fallback the row exists to make rare.
      source: bake.shipped === true ? 'shipped' : bake.cacheHit === true ? 'cache' : 'worker',
    };
    syncStoredLightSpace();
    storedLight.occupancy.setStatic(foundryOccupancyBoxes());
    // Furnace mouths and the hearth are live splat sources: the stored pools carry their slow authored
    // light, these carry the flare and flicker on top. One splat per fixture, no per-particle light.
    storedLight.eventLight.setSustained(heatFixtures.map(({ machine }) => (machine.kind === 'hearth'
      ? { x: machine.x, z: machine.z, radius: 95, colorHex: FOUNDRY_LIGHT.furnace.color, intensity: 0.24 }
      : { x: machine.x, z: smelterMouthZ(machine), radius: 80, colorHex: FOUNDRY_LIGHT.furnace.color, intensity: 0.20 })));
    storedLight.eventLight.setMachineWarnings([
      ...WARNING_LIGHTS.map(({ x, z, reach }) => ({ x, z, reach })),
      { x: FOUNDRY_CRANE.x, z: FOUNDRY_CRANE.z, reach: FOUNDRY_BILLET.radius + 32 },
    ]);
    publishBankSolids();
    storedLight.eventLight.warm();
    lightDirectionField = createFoundryStoredLightDirection(bake);
    // The deck is a lit surface: the stored pools reach it and the hemisphere fill
    // keeps it from going black; hazard paint keeps its lower response so hulls stay ahead of it.
    const deck = markWideReceiver(own(makeFoundryStoredLightMaterial(floor, storedLight, { floor: true, floorLightResponse: FOUNDRY_DECK_LIGHT_RESPONSE, lambert: cheapMat })));
    const painted = own(makeFoundryStoredLightMaterial(paint, storedLight, { floor: true, floorLightResponse: FOUNDRY_PAINT_LIGHT_RESPONSE, lambert: true }));
    const joint = markWideReceiver(own(makeFoundryStoredLightMaterial(grout, storedLight, { floor: true, lambert: true })), { underlay: true });
    const stenciled = own(makeFoundryStoredLightMaterial(stencil, storedLight, { floor: true, floorLightResponse: 0.8, lambert: true }));
    stenciled.transparent = true;
    stenciled.opacity = stencil.opacity;
    stenciled.depthWrite = false;
    stenciled.polygonOffset = true;
    stenciled.polygonOffsetFactor = -2;
    stenciled.polygonOffsetUnits = -2;
    // The slat grates and the rams' rack faces are lit as the deck is, by the light stored at their place in the hall.
    const grates = own(makeFoundryStoredLightMaterial(grateMaterial, storedLight, { floor: true, lambert: true }));
    const racks = own(makeFoundryStoredLightMaterial(rackMaterial, storedLight, { floor: true, lambert: true }));
    const materials = new Map([[paint, painted], [grout, joint], [stencil, stenciled],
      [grateMaterial, grates], [rackMaterial, racks]]);
    // Keep the authored foot, face and worn lip on every machine. The gatehouse roof, wheel
    // and crane use the same box coordinates and steel as the press and walls.
    // Everything the pilot steers around takes the shop fill, so it stands off the deck.
    const tintedStructure = own(makeFoundryStoredLightMaterial(steel, storedLight,
      { wornSteel: structureSteel, instanceTint: true, lambert: cheapMat, fill: FOUNDRY_STRUCTURE_FILL }));
    for (const mesh of [machinery, gateRoof, walls, leaves, ramMesh, frameMesh, jawMesh, escapement, crane, craneHouse, craneTrolley]) {
      mesh.material = tintedStructure;
    }
    tiles.material = deck;
    const propMaterials = new Map();
    for (const object of root.children) {
      const material = materials.get(object.material);
      if (object !== tiles && material) object.material = material;
      else if (object.isMesh && /^Foundry (static props|panel racks|maintenance gantries|bay |conveyor truss|cargo)/.test(object.name)
        && !Array.isArray(object.material)) {
        let next = propMaterials.get(object.material);
        if (!next) {
          next = own(makeFoundryStoredLightMaterial(object.material, storedLight, { wornSteel: structureSteel, lambert: cheapMat }));
          propMaterials.set(object.material, next);
        }
        object.material = next;
      }
    }
    renderer.initTexture?.(storedLight.uniforms.foundryLayers.value);
    if (stencil.map) renderer.initTexture?.(stencil.map);
    for (const map of [grateMaterial.map, rackMaterial.map]) if (map) renderer.initTexture?.(map);
  });

  function updateCargo() {
    for (const { batch, poses, primitive } of cargo) {
      if (!cargoVisibility) {
        batch.count = 0;
        continue;
      }
      let count = 0;
      for (let i = 0; i < poses.length; i++) {
        const beltIndex = Math.floor(i / CRATES_PER_BELT);
        if (!(cargoVisibility & (1 << beltIndex))) continue;
        const belt = CONVEYORS[beltIndex];
        const phase = (elapsed * 11 + (i % CRATES_PER_BELT) * BELT_LENGTH / CRATES_PER_BELT) % BELT_LENGTH;
        matrix.copy(poses[i]);
        matrix.elements[14] += belt.z + (belt.x < 0 ? 1 : -1) * (phase - BELT_LENGTH / 2);
        batch.setMatrixAt(count++, primitive ? matrix.multiply(primitive) : matrix);
      }
      batch.count = count;
      if (count > 0) batch.instanceMatrix.needsUpdate = true;
    }
  }

  function setBankBlock(batch, index, bank, x, y, z, width, height, depth, hex, rowsOut = null) {
    const { rot, pos } = bank;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    pose.position.set(pos.x - center.x + x * cos + z * sin, y, pos.z - center.z - x * sin + z * cos);
    pose.rotation.y = rot;
    pose.scale.set(width, height, depth);
    pose.updateMatrix();
    batch.setMatrixAt(index, pose.matrix);
    if (hex != null) batch.setColorAt(index, color.setHex(hex));
    if (rowsOut) rowsOut[index] = [pose.position.x, y, pose.position.z, width, height, depth, hex, rot];
  }

  return {
    root, center, ready,
    applyStaticSectorVisibility(camera, focusWorld = null) {
      let visibility = 3;
      if (camera && cargo.length > 0) {
        cargoProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        cargoFrustum.setFromProjectionMatrix(cargoProjection);
        backdrop.cull(cargoFrustum, cargoWorldBounds, camera);
        visibility = 0;
        for (let i = 0; i < cargoBounds.length; i++) {
          if (cargoFrustum.intersectsBox(cargoWorldBounds.copy(cargoBounds[i]).applyMatrix4(root.matrixWorld))) {
            visibility |= 1 << i;
          }
        }
      }
      if (visibility !== cargoVisibility) {
        cargoVisibility = visibility;
        updateCargo();
      }
      const rowsChanged = staticRows?.publish(camera) ?? false;
      const propsChanged = publishStaticSectorVisibility?.(camera) ?? false;
      const cutawayChanged = publishMachinerySightlineCutaway?.(camera, focusWorld) ?? false;
      if (cutawayChanged) {
        const hidden = machinery.userData.sightlineHidden;
        for (let i = 0; i < lampSeats.length; i++) hiddenLamps[i] = hidden[lampSeats[i]];
        staticRows?.setHiddenRows(lenses, hiddenLamps);
      }
      if (wallTagRow >= 0) wallTag.visible = machinery.userData.sightlineHidden[wallTagRow] !== 1;
      const bankCutawayChanged = publishBankSightlineCutaway?.(camera, focusWorld) ?? false;
      const ramChanged = publishRamCutaway(camera, focusWorld);
      const frameChanged = publishFrameCutaway(camera, focusWorld);
      const jawChanged = publishJawCutaway(camera, focusWorld);
      const tellBarChanged = publishTellBarCutaway(camera, focusWorld);
      if (ramChanged) syncPressRacks();
      const craneHouseChanged = publishCraneHouseCutaway(camera, focusWorld);
      const railChanged = publishRailCutaway(camera, focusWorld);
      const trolleyChanged = publishTrolleyCutaway(camera, focusWorld);
      return rowsChanged || propsChanged || cutawayChanged || bankCutawayChanged || ramChanged
        || frameChanged || jawChanged || tellBarChanged
        || craneHouseChanged || railChanged || trolleyChanged;
    },
    get lightDirectionField() { return lightDirectionField; },
    get lightBakeStats() { return lightBakeStats; },
    get gateOpen() { return gateDoor?.open ?? 0; },
    get machineEpoch() { return machineStartedAt; },
    installArenaToys(toySpecs, installedAtSim, foundryMachineStartedAt = installedAtSim, fieldSpecs = []) {
      const installed = Number.isFinite(installedAtSim) && Array.isArray(toySpecs);
      pressInstalledAtSim = installed ? installedAtSim : null;
      machineStartedAt = installed && Number.isFinite(foundryMachineStartedAt) ? foundryMachineStartedAt : null;
      pressTrapClocks.clear();
      // The hall's crane and Escapement stay drawn through a round's install and release; only
      // the round's drop stencil goes out with the round.
      dropLight.visible = false;
      litBillet = null;
      // A load still on the clamp when the room goes (a restore, a release with no receipt) rides home.
      if (!installed && trolley.carry != null) sendTrolleyHome(null, true);
      const furnace = installed && toySpecs.some(toy => toy?.id === 'foundry_furnace');
      const field = furnace && fieldSpecs.find(spec => spec.kind === 'repulsor');
      roundFurnace = furnace ? (field?.strength ?? 105) / 231 : 0;
      furnaceFlare = false;
      spokenPresses.clear();
      for (let i = 0; i < livePresses.length; i++) {
        const press = livePresses[i];
        press.toy = installed ? toySpecs.find(toy => toy?.kind === 'crusher' && toy.pressId === press.id) ?? null : null;
        if (!press.toy) {
          press.frame = press.motion.update(null, 0);
          press.paint(press.frame);
          syncPressJawAndTells(press, i);
          pressBedGlow(press.frame, color);
          if (!color.equals(press.glow) && press.glowRow != null) {
            press.glow.copy(color);
            heat.setRow(press.glowRow, color);
          }
        }
      }
      syncPressRacks();
    },
    pressSpoke(pressId) { spokenPresses.add(pressId); },
    updateTally(wave, remaining) { tallyBoard?.update(wave, remaining); },
    pulseHouse(seconds = 0.15) {
      const hold = Number.isFinite(seconds) && seconds > 0 ? seconds : 0.15;
      housePulse = Math.max(housePulse, hold);
    },
    setFurnaceFlare(active) { furnaceFlare = active; },
    startMachines(startedAt) { machineStartedAt = startedAt; },
    warnCrane(p) {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p.z) || !(p.radius > 0)) return;
      litBillet = p.entityId;
      dropAt = p.releaseAt;
      stencilDrop.advance(0, craneFlashReduce);
      dropLight.position.set(p.x - center.x, FOUNDRY_DECK_Y + 1.1, p.z - center.z);
      dropLight.scale.set(p.radius, 1, p.radius);
      dropLight.updateMatrix();
      dropLight.visible = true;
    },
    // fh2-x-foundry-works: the trolley leaves the hoist house with the billet the room has clamped
    // under it and rides with that load down the rail (the room carries it on the same law).
    craneLoad(p) {
      if (!Number.isFinite(p?.departAt)) return;
      trolley.carry = p.entityId ?? null;
      trolley.fromZ = FOUNDRY_CRANE.stockZ;
      trolley.toZ = 0;
      trolley.at = p.departAt;
      craneLoadProxy.visible = false;
      setCraneJaws(false);
    },
    // The latch trips (or the rope takes the load, or the round clears): the trolley runs home from
    // where it stands, jaws open, or with the round's load in its jaws when the round took it.
    releaseCrane(p) {
      if (litBillet === p?.entityId) {
        dropLight.visible = false;
        litBillet = null;
      }
      if (p?.entityId == null || p.entityId !== trolley.carry) return;
      sendTrolleyHome(p.at, p.cancelled === true);
    },
    // The crane melts down a billet where it lies: it sinks glowing into the deck under a slag
    // flash and embers.
    reclaimBillet(p) {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p.z)) return;
      const x = p.x - center.x;
      const z = p.z - center.z;
      const melt = billetMelts[0].left <= billetMelts[1].left ? billetMelts[0] : billetMelts[1];
      melt.left = BILLET_MELT_S;
      melt.body.position.set(x, FOUNDRY_DECK_Y + CRANE_BILLET_HALF_Y, z);
      melt.body.visible = true;
      storedLight?.eventLight.pulse(x, z,
        foundryGroundEventSpec('slagSpit', '', { distance: 100, intensityScale: craneFlashReduce ? 0.5 : 1 }));
      const pool = gpuParticlePoolForScene(scene);
      if (!pool) return;
      for (let i = 0, count = craneFlashReduce ? 6 : 14; i < count; i++) {
        const seed = hash32('foundry_billet_reclaim', p.entityId, i);
        pool.spawnEmber(local.x + x, FOUNDRY_DECK_Y + 8, local.z + z, ((seed & 255) / 255 - 0.5) * 36,
          18 + ((seed >>> 8) & 15), (((seed >>> 16) & 255) / 255 - 0.5) * 36, seed);
      }
    },
    // R13-6: a trap-fired stroke restarts the start press's cycle at the trap stamp with the
    // trap's short tell and surge. `trapAtS` is sim time, `epochS` the hall's machine epoch the
    // sim sent with it; the clock the press motion reads is in machine-elapsed units, the same
    // units crusherPhase's clock takes. A fresh object per receipt so the motion resamples.
    trapMachineClock(trapAtS, tellS, surgeS, epochS, pressId = 'foundry_start_press') {
      if (!Number.isFinite(trapAtS) || !Number.isFinite(epochS)) return;
      pressTrapClocks.set(pressId || 'foundry_start_press', { originS: trapAtS - epochS, tellS, surgeS });
    },
    anchorHall(at) {
      center.x = at.x;
      center.z = at.z;
      hallAnchorEntity = null;
      hallFound = true;
      setBackdropSuppressed(owner, true);
      setCameraOccluderFloor(owner, FOUNDRY_DECK_Y);
    },
    // Tint the hidden roster exemplars the way the round tints its live hulls (the same tintBody),
    // so a batch specimen minted from them carries the SAME Foundry program key the round's batch
    // will. Returns a release that puts every exemplar's own material back, or null before the
    // stored light has landed (callers then warm the untinted family, as before).
    tintExemplars(roots) {
      if (!storedLight) return null;
      const touched = [];
      for (const root of roots ?? []) {
        root?.traverse?.((mesh) => {
          if (!mesh.isMesh || tintedMeshes.has(mesh)) return;
          tintBody(mesh);
          if (tintedMeshes.has(mesh)) touched.push(mesh);
        });
      }
      return () => { for (const mesh of touched) releaseBodyTint(mesh); };
    },
    tintBodies(records, asteroidPool, scene) {
      if (!storedLight) return;
      if (scene) visitStandInBatchMeshes(scene, tintBody);
      for (const record of records ?? []) {
        if (record.visible !== false && record.viewCulled !== true) record.mesh?.traverse(tintBody);
      }
      if (asteroidPool && !asteroidPool.disposed) {
        for (const bucket of asteroidPool.variants) {
          if (bucket.mesh) tintBody(bucket.mesh);
          if (bucket.retiring?.mesh) tintBody(bucket.retiring.mesh);
        }
        for (const bucket of asteroidPool.keyed.values()) {
          if (bucket.mesh) tintBody(bucket.mesh);
          if (bucket.retiring?.mesh) tintBody(bucket.retiring.mesh);
        }
      }
    },
    installBanks(entities, wave = 0) {
      // The boss hulls in the hall (fh2-look-world-boss-arena-entry-look): live hulls carrying the one
      // boss record. Read here, where the set already holds the room's rows every frame.
      if (runRound !== wave) backdrop.set(foundryBackdropForRound(wave));
      runRound = wave;
      bossHulls = 0;
      pilotFlying = false;
      breaches.begin();
      for (const entity of entities) {
        if (!entity || entity.alive === false) continue;
        if (entity.type === 'station' || entity.type === 'wreck') breaches.observe(entity);
        if (entity.isPlayer === true) pilotFlying = true;
        else if (bossOf(entity)) bossHulls++;
      }
      // 1) The hall: find its centre once from any live hall piece (pos minus hall-local seat).
      if (!hallFound || hallAnchorEntity?.alive === false) {
        hallFound = false;
        for (const entity of entities) {
          const id = entity?.data?.foundryHallPiece ? entity.data.roomToyId : null;
          const seat = id ? HALL_LOCAL.get(id) : null;
          if (!seat || entity.alive === false || !entity.pos) continue;
          center.x = entity.pos.x - seat.x;
          center.z = entity.pos.z - seat.z;
          hallAnchorEntity = entity;
          hallFound = true;
          // The level is the whole world in here: no sky, no space, nothing ducks into the floor.
          setBackdropSuppressed(owner, true);
          setCameraOccluderFloor(owner, FOUNDRY_DECK_Y);
          break;
        }
      }
      // 2) Blast doors: a pack arriving in a door's mouth grinds that door open.
      let openingPackInBay = false;
      if (hallFound) {
        if (arrivalWave !== wave) { arrivalWave = wave; seenArrivals.clear(); }
        for (const entity of entities) {
          if (!entity || entity.type !== 'ship' || entity.alive === false || entity.data?.runCohort !== 'survival') continue;
          if (seenArrivals.has(entity.id)) continue;
          seenArrivals.add(entity.id);
          const lx = entity.pos.x - center.x;
          const lz = entity.pos.z - center.z;
          let best = null;
          let bestD = DOOR_ARRIVAL_REACH;
          for (const d of doors) {
            const dd = Math.hypot(lx - d.door.local.x, lz - d.door.local.z);
            if (dd < bestD) { bestD = dd; best = d; }
          }
          if (best) {
            if (best.target !== 1 && best.open < 0.001) best.lampsAt = elapsed;
            best.target = 1;
            best.closeAt = elapsed + DOOR_LAMP_S + DOOR_HOLD_S;
          }
        }
        // The gate door never shuts on a hull: it stands open while anything of the run is still in
        // the gatehouse bay or across its door plane (a boss takes seconds to clear it), and it
        // opens for the pilot flying up to it, so its leaves never close through a ship.
        if (gateDoor) {
          const door = gateDoor.door;
          let busy = false;
          let pilotOnly = true;
          for (const entity of entities) {
            if (!entity || entity.alive === false || !entity.pos) continue;
            const pilot = entity.isPlayer === true;
            if (!pilot && (entity.type !== 'ship' || entity.data?.runCohort !== 'survival')) continue;
            const r = Math.max(0, Number(entity.radius) || 0);
            const lx = entity.pos.x - center.x - door.local.x;
            const lz = entity.pos.z - center.z - door.local.z;
            const s = lx * door.normal.x + lz * door.normal.z;
            const a = lx * door.along.x + lz * door.along.z;
            const reach = pilot ? GATE_PILOT_REACH : r + GATE_CLEAR_MARGIN;
            if (s > reach || s < -2 * FOUNDRY_GATEHOUSE.hx - r || Math.abs(a) > FOUNDRY_GATEHOUSE.hz + r) continue;
            busy = true;
            if (!pilot) {
              pilotOnly = false;
              if ((wave === 1 || wave === 3) && s <= r) openingPackInBay = true;
            }
          }
          if (busy) {
            if (gateDoor.target !== 1 && gateDoor.open < 0.001) {
              // A hull arriving gets the warning beat; the pilot's own approach opens at once.
              gateDoor.lampsAt = pilotOnly ? elapsed - DOOR_LAMP_S : elapsed;
            }
            gateDoor.target = 1;
            gateDoor.closeAt = Math.max(gateDoor.closeAt, elapsed + DOOR_HOLD_S);
          }
        }
      }
      // 2b) The gatehouse roof lifts away while the pilot is inside the bay (the gate door opens
      // for the pilot, so the bay is a dark alcove the pilot may enter).
      if (hallFound) {
        let inBay = false;
        for (const entity of entities) {
          if (!entity || entity.isPlayer !== true || !entity.pos) continue;
          const lx = entity.pos.x - center.x;
          const lz = entity.pos.z - center.z;
          inBay = Math.abs(lx - FOUNDRY_GATEHOUSE.x) <= FOUNDRY_GATEHOUSE.hx + 8
            && Math.abs(lz - FOUNDRY_GATEHOUSE.z) <= FOUNDRY_GATEHOUSE.hz + 8;
          break;
        }
        // Cut away the roof, not the blast door. Show the first three waiting
        // under the warning lights before the leaves start to grind apart.
        gateRoof.visible = !inBay && !openingPackInBay;
        tallyBoard?.setVisible(gateRoof.visible);
      }
      // 3) The round's own bank plates stand on foundations down to the floor.
      if (bankWave === wave) return false;
      const banks = [];
      for (const entity of entities) {
        if (!entity || entity.alive === false || entity.data?.roomKind !== 'plate' || entity.data.foundryHallPiece) continue;
        const id = entity.data.roomToyId;
        if (entity.data.roomSolidId && !entity.data.roomSolidId.startsWith(`survival-room-w${wave}-`)) continue;
        if (!id?.startsWith('foundry_plate_')) continue;
        banks.push(entity);
      }
      if (!hallFound && banks.length === 0) return false;
      bankWave = wave;
      const wallRows = [];
      let i = 0;
      let j = 0;
      for (const bank of banks.slice(0, BANK_CAPACITY)) {
        const shape = foundryPlateShape(bank);
        const { halfWidth: w, halfDepth: d, halfHeight: h } = shape;
        const height = -FOUNDRY_DECK_Y - h;
        setBankBlock(walls, i++, bank, 0, FOUNDRY_DECK_Y + height / 2, 0, w * 2, height, d * 2, 0x484d51, wallRows);
        setBankBlock(walls, i++, bank, 0, -h - 2, 0, w * 2, 4, d * 2, 0x70573c, wallRows);
        for (let panel = -2; panel <= 2; panel++) {
          setBankBlock(walls, i++, bank, panel * w * 0.36, FOUNDRY_DECK_Y + height * 0.55, d - 1, w * 0.29, height * 0.6, 2, 0x6a6862, wallRows);
        }
        for (const edge of [-1, 1]) {
          setBankBlock(walls, i++, bank, edge * w * 0.88, -h - 8, d - 1, w * 0.13, 6, 2, 0x7b6238, wallRows);
          setBankBlock(bankLenses, j++, bank, edge * w * 0.73, -h - 3, d, 4, 1.6, 1.2);
        }
      }
      bankSolids = banks.slice(0, BANK_CAPACITY).map(bank => {
        const { halfWidth, halfDepth } = foundryPlateShape(bank);
        return { x: bank.pos.x - center.x, z: bank.pos.z - center.z, hx: halfWidth, hz: halfDepth, yaw: bank.rot };
      });
      publishBankSolids();
      walls.count = i;
      bankLenses.count = j;
      publishBankSightlineCutaway = wallRows.length > 0
        ? createMachinerySightlineCutaway(walls, wallRows)
        : null;
      for (const mesh of [walls, bankLenses]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
      return true;
    },
    frame(dt, membrane, options = {}) {
      const { simTime, flashReduce = false } = options;
      elapsed += dt;
      breaches.frame(dt, center);
      // A boss round: the hall's lamps go furnace amber and its own light dims with the mood.
      const boss = bossLook.step(dt, bossHulls, pilotFlying, runRound, { flashReduce });
      lampTint.value.set(boss.lamp[0], boss.lamp[1], boss.lamp[2]);
      if (membrane) membrane.toLocal(center, local);
      else { local.x = center.x; local.z = center.z; }
      if (root.position.x !== local.x || root.position.y !== 0 || root.position.z !== local.z) {
        root.position.set(local.x, 0, local.z);
        root.updateMatrix();
      }
      backdrop.frame(options.motionReduce || !options.camera?.position ? 0 : options.camera.position.x - local.x);
      // The hall's moving parts that ride with live bodies (the presses, the Escapement's teeth,
      // the crane's trolley) are drawn at the sim time the frame's bodies are drawn at, never a step ahead of them.
      const drawnNow = Number.isFinite(options.presentedTimeS) ? options.presentedTimeS : simTime;
      const pressElapsed = pressInstalledAtSim == null || !Number.isFinite(drawnNow) ? -1 : drawnNow - pressInstalledAtSim;
      const machineElapsed = machineStartedAt == null || !Number.isFinite(drawnNow) ? -1 : drawnNow - machineStartedAt;
      for (let i = 0; i < livePresses.length; i++) {
        const press = livePresses[i];
        const hallClock = press.toy?.hallPress === true || press.id === 'foundry_start_press';
        press.elapsedS = hallClock ? machineElapsed : pressElapsed;
        const waiting = !hallClock && press.toy?.ram !== true && !spokenPresses.has(press.id);
        press.frame = press.motion.update(waiting ? null : press.toy, press.elapsedS, options,
          pressTrapClocks.get(press.id) ?? null);
        press.paint(press.frame);
        syncPressJawAndTells(press, i);
        pressBedGlow(press.frame, color);
        if (!color.equals(press.glow) && press.glowRow != null) {
          press.glow.copy(color);
          heat.setRow(press.glowRow, color);
        }
      }
      syncPressRacks();
      // The Escapement reads the hall's machine clock, as survivalArena bites on it: still and
      // calm until the round is live, then a tooth a beat with the pit flaring on the CLACK.
      const wheelElapsed = machineStartedAt == null ? -1 : drawnNow - machineStartedAt;
      const wheelRunning = machineStartedAt != null && wheelElapsed >= 0;
      if (wheelRunning) {
        if (escapementEpoch !== machineStartedAt) {
          escapementEpoch = machineStartedAt;
          escapementBase = escapementAngle;
        }
        const angle = escapementBase + foundryEscapementTurn(wheelElapsed);
        if (angle !== escapementAngle) {
          escapementAngle = angle;
          escapement.rotation.y = -angle;
          escapement.updateMatrix();
        }
      } else escapementEpoch = null;
      // The trolley stays over the billet the room carries down the rail on the same law
      // (foundryCraneTrolleyZ).
      craneFlashReduce = flashReduce;
      if (dropLight.visible) {
        const progress = Number.isFinite(dropAt) && Number.isFinite(drawnNow) ? 1 - (dropAt - drawnNow) / FOUNDRY_CRANE.warnS : 0;
        stencilDrop.advance(Math.max(0, Math.min(1, progress)), flashReduce || options.motionReduce);
      }
      if (Number.isFinite(drawnNow)) {
        if (trolley.at == null) trolley.at = drawnNow;
        const trolleyZ = foundryCraneTrolleyZ(drawnNow - trolley.at, trolley.fromZ, trolley.toZ);
        if (trolleyZ !== trolley.z) {
          trolley.z = trolleyZ;
          craneTrolley.position.z = FOUNDRY_CRANE.z + trolleyZ;
          craneTrolley.updateMatrix();
        }
        if (craneLoadProxy.visible) {
          // The round's load rides home in the jaws and is put away inside the house.
          if (trolley.carry == null && trolleyZ === trolley.toZ) craneLoadProxy.visible = false;
          else craneLoadProxy.position.set(FOUNDRY_CRANE.x, CRANE_BILLET_Y, FOUNDRY_CRANE.z + trolleyZ);
        }
      }
      for (const melt of billetMelts) {
        if (!melt.body.visible) continue;
        melt.left -= dt;
        if (melt.left <= 0) { melt.body.visible = false; continue; }
        const k = 1 - melt.left / BILLET_MELT_S;
        melt.body.position.y = FOUNDRY_DECK_Y + CRANE_BILLET_HALF_Y - k * k * (2 * CRANE_BILLET_HALF_Y + 2);
      }
      const bite = wheelRunning ? crusherPhase(ESCAPEMENT_CLOCK, wheelElapsed).phase : 'calm';
      const pitHex = ESCAPEMENT_PIT_HEX[bite] ?? ESCAPEMENT_PIT_HEX.calm;
      if (pitHex !== escapementHex) {
        escapementHex = pitHex;
        paintPit(pitHex);
      }
      let hearthSwell = Math.min(1, furnaceFlare ? Math.max(150 / 231, roundFurnace * 2.2) : roundFurnace);
      for (const fixture of heatFixtures) {
        const clock = foundryMachinePhase(fixture.machine, machineElapsed);
        const active = clock?.phase === 'surge';
        const hearth = fixture.machine.kind === 'hearth';
        const warning = clock?.phase === 'warning' && (flashReduce || Math.floor(clock.time * 5) % 2 === 0);
        if (hearth && active) hearthSwell = 1;
        // A furnace spits slag onto the deck the moment it surges: one orange pool at its mouth.
        if (!hearth) {
          if (active && !fixture.surging) {
            const mouthZ = smelterMouthZ(fixture.machine);
            storedLight?.eventLight.pulse(fixture.machine.x, mouthZ,
              foundryGroundEventSpec('slagSpit', '', { distance: 100, intensityScale: flashReduce ? 0.5 : 1 }));
            const pool = gpuParticlePoolForScene(scene);
            if (pool) {
              const count = flashReduce ? 4 : 8;
              const cycleStart = simTime - clock.time;
              for (let i = 0; i < count; i++) {
                const seed = hash32(fixture.machine.id, Math.round(cycleStart * 60), i);
                pool.spawnEmber(local.x + fixture.machine.x, FOUNDRY_DECK_Y + 3, local.z + mouthZ,
                  ((seed & 255) / 255 - 0.5) * 20, 16 + ((seed >>> 8) & 15), 12 + ((seed >>> 16) & 15), seed);
              }
            }
          }
          fixture.surging = active;
        }
        const hex = active ? GRATE_GLOW_HEX.surge : warning ? GRATE_GLOW_HEX.warning : hearth ? (hearthSwell > 0 ? HEARTH_HEX.swell : HEARTH_HEX.idle) : SMELTER_IDLE_HEX;
        if (hex === fixture.last) continue;
        fixture.last = hex;
        color.setHex(hex);
        for (let i = fixture.first; i < fixture.end; i++) heat.setRow(i, color);
      }
      updateCargo();
      updateDoorMotion(dt, elapsed, pose.rotation.y);
      if (storedLight) {
        if (hallFound) lightElapsed += dt;
        syncStoredLightSpace();
        storedLight.dials.set(Math.min(1, lightElapsed / 1.2),
          (1 + (flashReduce ? 0 : 0.08 * Math.sin(lightElapsed * 8.7)) + 0.60 * hearthSwell) * boss.fire,
          gateDoor?.open ?? 0);
        // The works under the floor and the crane overhead keep one slow clock; a player who asked for less motion sees them stand.
        if (!options.motionReduce) storedLight.works.x = (storedLight.works.x + dt) % 3600;
        storedLight.housePulse.value = (housePulse > 0 && !flashReduce ? 1.15 : 1) * boss.house;
        // The illegal flight: somebody pulls the breaker as the disc lifts. The fires, floods, gate and
        // grates die in two kicks, and the rays own the room until the field wall brings it all back.
        // On the sim's clock, so the lights are still up when the loading cover lifts.
        breakerAt = options.saucerFlight ? breakerAt ?? simTime : null;
        const breakerS = breakerAt == null ? 0 : simTime - breakerAt;
        const dead = breakerS > DISC_BLACKOUT_S[1]
          || (!flashReduce && breakerS > DISC_BLACKOUT_S[0] && breakerS < DISC_BLACKOUT_S[0] + 0.16);
        const lit = dead ? 0.04 : 1;
        storedLight.dials.y *= lit;
        storedLight.dials.z *= lit;
        storedLight.housePulse.value *= lit;
        storedLight.works.y = lit;
        if (lit !== lastUnlitGain) {
          lastUnlitGain = lit;
          fixtures.lamp.color.setScalar(lit);
        }
        storedLight.eventLight.setSustainedGain(storedLight.dials.y);
        WARNING_LIGHTS.forEach((light, i) => {
          let level = 0;
          if (light.machine) {
            const clock = foundryMachinePhase(light.machine, machineElapsed);
            if (clock?.phase === 'warning') level = warningLevel(clock.time, flashReduce);
          } else {
            const press = warningPresses[i];
            const frame = press?.frame;
            if (frame?.phase === 'warning') {
              level = warningLevel(Math.max(0, press.elapsedS - frame.sampledAtS) + 0.05, flashReduce);
            } else if (frame?.phase === 'surge') {
              level = 1;
            } else if (frame?.heat > 0) {
              level = frame.heat * 0.45;
            }
          }
          storedLight.eventLight.setMachineWarning(i, level);
        });
        storedLight.eventLight.setMachineWarning(WARNING_LIGHTS.length, dropLight.visible ? .85 : 0);
        storedLight.eventLight.update(dt, nocturneForScene(scene)?.registry, options.camera, storedLight.worldToHall);
        housePulse = Math.max(0, housePulse - dt);
      }
      if (hallFound) shafts.frame(dt, options.camera, gpuParticlePoolForScene(scene), elapsed,
        gateDoor?.open ?? 0, storedLight?.dials.y ?? 1, options.motionReduce || flashReduce, storedLight?.worldToHall);
      // The tally board rides the same sustained row as the hall light above: one
      // gain, no second clock. Reduced flash holds the board steady at full warmth.
      tallyBoard?.setPulse(flashReduce || !storedLight ? 1 : tallyBoardPulseAt(storedLight.dials.y));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      retireSteelSheet?.();
      bossLook.reset();
      staticRows = null;
      publishBankSightlineCutaway = null;
      setBackdropSuppressed(owner, false);
      setCameraOccluderFloor(owner, null);
      shafts.dispose();
      setSceneParticleFloor(scene, null);
      root.removeFromParent();
      for (const mesh of tintedMeshes.keys()) releaseBodyTint(mesh);
      root.traverse(object => { if (object.castShadow) object.castShadow = false; });
    disposeSubtree(root, { extra: resources });
    if (releaseProps) releaseProps();
    resources.clear();
      getAssetResidency(renderer)?.releaseOwner(owner, 'foundry-set-exit');
    },
  };
}


export function createFoundrySet(scene, options = {}) {
  const steps = createFoundrySetSteps(scene, options);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}
