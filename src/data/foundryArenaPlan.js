import { mulberry32 } from '../core/rng.js';
import { CRUSHER_CYCLE } from './arenaModuleLibrary.js';
import { foundryPlateShape } from './foundryPlate.js';
import { gateBearing } from './swarmArenaLayout.js';

const TAU = Math.PI * 2;

/** Mix (seed, wave) into a uint32 stream seed — same idiom as wavePlanStreamSeed/batchStreamSeed. */
export function arenaStreamSeed(seed, wave) {
  const label = `survival-arena-v1|w${wave}`;
  let h = (seed >>> 0) ^ 0x9e3779b9;
  for (let i = 0; i < label.length; i++) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  }
  h = (h ^ Math.imul(Number.isInteger(wave) ? wave : 0, 0x85ebca6b)) >>> 0;
  return h || 1;
}

export function point(anchor, dx, dz) {
  return { x: anchor.x + dx, z: anchor.z + dz };
}

export function alongBearing(anchor, bearing, distance) {
  return point(anchor, bearing.x * distance, bearing.z * distance);
}

/** Non-null so release bookkeeping can tag-check: only our own room solids ever die by tag. */
export const ARENA_ROOM_OWNER = 'survival-arena';

/** Foundry toys draw on their own seeded stream so the per-phase field draws stay byte-identical. */
const FOUNDRY_TOY_SALT = 0x1cd3e17;

/**
 * PURE authored Foundry furniture (PQ-133.04 R3). Foundry — helios_core — is the room that
 * teaches the bank: three reflective bank plates (material 'plate') in every authored phase,
 * gate posts marking the dominant arrival lane, the furnace block on the fire phases, and the
 * moving shutters on the shutter phases. `solid: true` toys materialize as immovable room
 * bodies; the shutters materialize dynamic and are commanded only through the SG-02 membrane.
 */
// Lamps where a working yard would hang them (render-only, `data.nocturne`): a sodium floodlight over
// each bank plate and a lamp on each arrival-gate post. Small pools on the floor, shade between.
const FOUNDRY_PLATE_NOCTURNE = Object.freeze({
  profile: 'dock',
  lights: Object.freeze([Object.freeze({ id: 'flood', profile: 'shop_amber', offset: Object.freeze([0, 30, 0]), intensity: 12000, range: 170, priority: 1 })]),
  medium: false,
});
export const FOUNDRY_GATE_NOCTURNE = Object.freeze({
  profile: 'dock',
  lights: Object.freeze([Object.freeze({ id: 'post', profile: 'shop_amber', offset: Object.freeze([0, 30, 0]), intensity: 9000, range: 140, priority: 1 })]),
  medium: false,
});
const FOUNDRY_FURNACE_NOCTURNE = Object.freeze({
  profile: 'industrial',
  lights: Object.freeze([Object.freeze({ id: 'pour', profile: 'pour_orange', offset: Object.freeze([0, 14, 0]), intensity: 36000, range: 230, priority: 3, importance: 1.8 })]),
  // A soft warm pall hugging the furnace, not a disc: the old 3.2-radius, 0.0026 medium scattered a 36000 point
  // light into one flat red plate over a third of the screen. The light itself still lands on hulls and rocks.
  medium: Object.freeze({ radii: Object.freeze([2.0, 0.9, 2.0]), density: 0.0006, color: 0xff9a5a, anisotropy: 0.4, extinction: 1, noise: 0.45 }),
});

// 12_SWARM_THE_PIT: every tenth Foundry round is a room-changing round — "the crusher wakes
// and the conveyor carries bodies toward it." The press parks just inside the freight lane's
// west mouth (the lane runs east→west through `at`), inside the rim ring, facing the flow.
export const FOUNDRY_CRUSHER_WAVE_PERIOD = 10;
const FOUNDRY_CRUSHER_MOUTH_WU = 330;
const FOUNDRY_CRUSHER_ANVIL_WU = 366;

export function planFoundryToys({ phase, at, lane, across, spin, wave, seed }) {
  const rng = mulberry32((arenaStreamSeed(seed, wave) ^ FOUNDRY_TOY_SALT) >>> 0);
  const toys = [];
  for (let i = 0; i < 3; i++) {
    const bearing = spin + (i / 3) * TAU + (rng() - 0.5) * 0.5;
    const distance = 240 + rng() * 70;
    const pos = alongBearing(at, { x: Math.cos(bearing), z: Math.sin(bearing) }, distance);
    const length = Math.hypot(pos.x - at.x, pos.z - at.z) || 1;
    toys.push({
      id: `foundry_plate_${i + 1}`,
      kind: 'plate',
      verb: 'bank',
      material: 'plate',
      hazardType: 'debris',
      solid: true,
      pos,
      nocturne: FOUNDRY_PLATE_NOCTURNE,
      normal: { x: (at.x - pos.x) / length, z: (at.z - pos.z) / length },
      halfWidth: 48,
      referenceRadius: 26,
      radius: foundryPlateShape({ halfWidth: 48, referenceRadius: 26 }).radius,
    });
  }
  const mouth = alongBearing(at, lane, 320);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    toys.push({
      id: `foundry_gate_${i === 0 ? 'a' : 'b'}`,
      kind: 'gate',
      material: 'gate',
      hazardType: 'debris_current',
      solid: true,
      pos: point(mouth, across.x * 110 * side, across.z * 110 * side),
      radius: 16,
      nocturne: FOUNDRY_GATE_NOCTURNE,
    });
  }
  if (phase === 'furnace_active' || phase === 'boss') {
    toys.push({
      id: 'foundry_furnace',
      kind: 'furnace',
      verb: 'consume',
      material: 'furnace',
      hazardType: 'nebula',
      solid: true,
      pos: { x: at.x, z: at.z },
      radius: 34,
      // The furnace is the hottest thing in the room: its own light and a short pall of haze
      // (render-only; src/render/nocturne reads `data.nocturne`). Phones skip it.
      nocturne: FOUNDRY_FURNACE_NOCTURNE,
    });
  }
  // The room-changing round's own machine. Non-solid like every law toy — the jaws are a
  // field verdict (stepCrusher), not a wall, and whatever the pilot throws down the lane is
  // what gets crumpled.
  if (Number.isInteger(wave) && wave > 0 && wave % FOUNDRY_CRUSHER_WAVE_PERIOD === 0) {
    toys.push({
      id: 'foundry_crusher',
      kind: 'crusher',
      verb: 'kill',
      hazardType: 'debris',
      usable: true,
      throwable: false,
      pos: { x: at.x + FOUNDRY_CRUSHER_MOUTH_WU, z: at.z },
      anvil: { x: at.x + FOUNDRY_CRUSHER_ANVIL_WU, z: at.z },
      dir: { x: 1, z: 0 },
      radius: 72,
      strength: 720,
      anvilRadius: 22,
      falloff: 1.08,
      halfAngleRad: 0.42,
      edgeSoftRad: 0.1,
      cycle: { ...CRUSHER_CYCLE },
    });
  }
  if (phase === 'shutter_slow' || phase === 'shutter_alternating') {
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const center = point(at, across.x * 230 * side, across.z * 230 * side);
      const dir = { x: across.x * -side, z: across.z * -side };
      const tangent = { x: -dir.z, z: dir.x };
      const half = 60;
      toys.push({
        id: `foundry_shutter_${i === 0 ? 'a' : 'b'}`,
        kind: 'shutter',
        verb: 'cut',
        material: 'shutter',
        hazardType: 'debris',
        solid: true,
        dynamic: true,
        pos: center,
        a: point(center, tangent.x * -half, tangent.z * -half),
        b: point(center, tangent.x * half, tangent.z * half),
        dir,
        surgeDistance: 96,
        radius: 20,
      });
    }
  }
  return toys;
}

/**
 * The Ricochet Foundry's edge (design/game/15_ARENA_FLOORS, composition rules): a ring of twelve bank
 * plates standing where the room ends, so the player always sees the rim and a thrown body visibly
 * rebounds off it. Spacing leaves a ship-wide gap between plates (a rail, not a sealed drum), the
 * ring sits beyond the seeded rock band (340 + 44) and the shops, and inside the spawn leash, so no
 * arrival, rock or pad is touched. These are room solids, not toys: they stay out of the toy cap and
 * out of the camera frame the toys define.
 */
export const FOUNDRY_RIM_COUNT = 12;
export const FOUNDRY_RIM_RADIUS_WU = 410;
export const FOUNDRY_RIM_HALF_WIDTH_WU = 70;

export function planFoundryRim({ at } = {}) {
  const ax = at && Number.isFinite(at.x) ? at.x : 0;
  const az = at && Number.isFinite(at.z) ? at.z : 0;
  const shape = foundryPlateShape({ halfWidth: FOUNDRY_RIM_HALF_WIDTH_WU, referenceRadius: 26 });
  const rim = [];
  for (let i = 0; i < FOUNDRY_RIM_COUNT; i++) {
    // Offset half a step so no plate sits dead on a compass gate lane (the lanes are the doors).
    const bearing = (i + 0.5) * TAU / FOUNDRY_RIM_COUNT;
    const cx = Math.cos(bearing);
    const cz = Math.sin(bearing);
    rim.push({
      id: `foundry_rim_${i + 1}`,
      kind: 'plate',
      verb: 'bank',
      material: 'plate',
      hazardType: 'debris',
      solid: true,
      rim: true,
      pos: { x: ax + cx * FOUNDRY_RIM_RADIUS_WU, z: az + cz * FOUNDRY_RIM_RADIUS_WU },
      normal: { x: -cx, z: -cz },
      halfWidth: FOUNDRY_RIM_HALF_WIDTH_WU,
      referenceRadius: 26,
      radius: shape.radius,
    });
  }
  return rim;
}

// The authority's non-idle room frame. Preserve both draws and their order.
export function planArenaFurnitureFrame({ seed, wave, laneGate }) {
  const rng = mulberry32(arenaStreamSeed(seed, wave));
  const spin = rng() * TAU;                                  // the room's own bearing
  const lean = { x: Math.cos(spin), z: Math.sin(spin) };
  const lane = gateBearing(laneGate);                        // the bearing the fight arrives on
  const across = rng() < 0.5
    ? { x: -lane.z, z: lane.x }
    : { x: lane.z, z: -lane.x };                             // which way the lane gets swept
  return { spin, lean, lane, across };
}

// Exact Foundry furniture projection for render consumers that have no arena lifecycle.
export function planFoundryFurniture({ arenaPhase = 'idle', at = { x: 0, z: 0 }, wave = 1, seed = 1, laneGate = 'front' } = {}) {
  if (arenaPhase === 'idle') {
    const lane = gateBearing(laneGate);
    return planFoundryToys({ phase: arenaPhase, at, lane, across: { x: -lane.z, z: lane.x }, spin: 0, wave, seed });
  }
  const { spin, lane, across } = planArenaFurnitureFrame({ seed, wave, laneGate });
  return planFoundryToys({ phase: arenaPhase, at, lane, across, spin, wave, seed });
}
