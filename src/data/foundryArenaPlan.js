import { mulberry32 } from '../core/rng.js';
import { CRUSHER_CYCLE } from './arenaModuleLibrary.js';
import { foundryPlateShape } from './foundryPlate.js';
import { FOUNDRY_BAYS, FOUNDRY_CRUSHER_PRESS, FOUNDRY_GATEHOUSE, FOUNDRY_GATE_FACE_X, FOUNDRY_HALL_START,
  FOUNDRY_OBSTACLE_KINDS, FOUNDRY_START_PRESS_ID, foundryHallDefinition } from './foundryHall.js';
import { gateBearing } from './swarmArenaLayout.js';
import { FOUNDRY_PRESS_TIMING, FOUNDRY_PRESS_TRAP } from './foundryMachineCycle.js';
import { CINDER_SLUICE_CYCLES, CINDER_SLUICE_FIELD, FOUNDRY_ESCAPEMENT } from './environmentalMachinery.js';
import { lineClassForIndex } from './lineProgression.js';

// The crane's load: a steel billet, a hot square-section ingot drawn as Foundry steel with glowing
// edges (src/render/visualFactory.js buildFoundryBillet), sized to its floor collider.
// fh2-x-foundry-billet-hammer: the billet is a hammer, never a trap. It weighs exactly what the
// starting (class I) line holds in full control: the heaviest thing the round-one pilot can swing,
// so it slows the turn and the line strains, but the aim tag never reads TOO HEAVY on it and the
// line never parts for its weight.
// fh2-x-billet-on-the-line: its blow is authored, never read off its weight. Whether the crane drops
// it on a hull (any hull its footprint lands on, out to that hull's own edge) or a pilot's line swings
// or throws it into one at `strikeSpeed` or faster, it gives the billet's verdict: a boss loses
// `bossHullShare` of its hull, one of the best blows of its fight, and any other hull is flattened.
// `strikeSpeed` is the Line's own floor for a solid whip hit (masslineImpacts WHIP_IMPACT_SOLID).
// fh2-x-billet-one-blow: one billet, one blow. The blow is the Foundry's set-piece, not a club: the
// billet that lands it is spent and slumps to the deck as glowing slag, and the crane brings the next
// one on its own cycle. Only a live ship or drone takes it (never a wreck slab).
export const FOUNDRY_BILLET = Object.freeze({
  id: 'foundry_billet', kind: 'billet', propRole: 'billet', entityType: 'prop',
  material: 'crate', solid: true, dynamic: true, mass: lineClassForIndex(1).fullControlMassT, radius: 40,
  bossHullShare: 0.25, strikeSpeed: 55,
});

// Round one's first load: a crate spilled on the floor between the pilot's start and the gate, on the
// pack's way in. Lighter than any starter hull, so the aim tag reads TOW and one swing meets all three.
export const FOUNDRY_SPILL_CRATE = Object.freeze({
  id: 'foundry_spill_crate', kind: 'crate', propRole: 'spill_crate', entityType: 'prop', material: 'crate',
  hazardType: 'debris', solid: true, dynamic: true, mass: 10, radius: 18, x: -95, z: 248,
});

/**
 * True when a Line whip receipt (`tether:whipImpact`: `targetId` the whipped body, `victimId` the body
 * it met) is the billet's authored strike: a live billet off the crane's clamp, itself moving at
 * `strikeSpeed` or faster, meeting a live ship or drone at that speed. The room lands the blow, and the
 * whip's own momentum packet and the contact's craft damage stand down for this receipt, so the blow
 * never stacks. Pure, so every reader gets the same verdict whatever order the bus calls them in.
 */
export function isBilletStrike(hit, billet, victim) {
  return !!hit && !!billet && !!victim && billet.alive !== false && billet.data?.propRole === FOUNDRY_BILLET.propRole
    && billet.data.craneHeld !== true
    && hit.relSpeed >= FOUNDRY_BILLET.strikeSpeed && hit.massSpeed >= FOUNDRY_BILLET.strikeSpeed
    && (hit.targetGeneration == null || billet.occupantGeneration === hit.targetGeneration)
    && victim.alive !== false && (victim.type === 'ship' || victim.type === 'drone')
    && (hit.victimGeneration == null || victim.occupantGeneration === hit.victimGeneration);
}

// fh2-x-foundry-works: the bridge crane is hall furniture and works from the first second of every
// round. Its rail runs up the first screen beside the start pocket (+x is screen left), clear of the
// round-one pack's waiting line inside the gatehouse door, the opening rocks, the ingot stacks, the
// press and the Escapement; (x, z) is the drop, mid-rail. `firstS` into the live round the trolley
// leaves the hoist house at the rail's far end (`stockZ` along the rail) with a billet clamped under
// it and runs it down to the drop in `travelS` (foundryCraneTrolleyZ); it hangs it `holdS`, the floor
// stencil lit for the last `warnS`, then the latch trips. The pilot can rope the load off the clamp at
// any point from the house to the drop: the pilot's line on a clamped load opens the jaws, a snatch,
// never a tug-of-war with the trolley. The next load leaves `restS` after the last one let go: one
// drop every 20 s. The crane keeps at most `maxLoads` of its billets on the deck: the next load out
// melts the oldest one nobody holds.
export const FOUNDRY_CRANE = Object.freeze({
  id: 'foundry_bridge_crane', kind: 'crane', verb: 'drop', hazardType: 'debris',
  x: 150, z: 280, railLength: 460, stockZ: 220,
  radius: FOUNDRY_BILLET.radius, clearance: 60,
  firstS: 6, travelS: 2.5, holdS: 3, warnS: 2, restS: 14.5, maxLoads: 3,
});

/**
 * The Powered Conveyor trial's current, laid over the Foundry's bank room: the world sluice's cone
 * (CINDER_SLUICE_FIELD, radius 620 / strength 150) with its mouth 200 WU upstream of `at` on `lane`,
 * so the combat lane is inside the wedge. Returns the cone field and the current toy the room and the
 * law dressing draw. Pure.
 */
export function planPoweredConveyor({ at = { x: 0, z: 0 }, lane = { x: 1, z: 0 } } = {}) {
  const apex = { x: at.x + lane.x * -200, z: at.z + lane.z * -200 };
  const dir = { x: lane.x, z: lane.z };
  const field = {
    kind: 'cone', center: apex, dir: { x: dir.x, z: dir.z }, radius: CINDER_SLUICE_FIELD.radius,
    strength: CINDER_SLUICE_FIELD.strength, falloff: CINDER_SLUICE_FIELD.falloff,
    halfAngleRad: CINDER_SLUICE_FIELD.halfAngleRad, edgeSoftRad: CINDER_SLUICE_FIELD.edgeSoftRad,
  };
  const toy = {
    id: 'powered_conveyor', kind: 'current', verb: 'carry', hazardType: 'debris_current', usable: true,
    center: { x: apex.x, z: apex.z }, dir: { x: dir.x, z: dir.z }, radius: CINDER_SLUICE_FIELD.radius,
    strength: CINDER_SLUICE_FIELD.strength, falloff: CINDER_SLUICE_FIELD.falloff,
    halfAngleRad: CINDER_SLUICE_FIELD.halfAngleRad, edgeSoftRad: CINDER_SLUICE_FIELD.edgeSoftRad,
    poweredCycle: true,
  };
  return { field, toy };
}

/**
 * The conveyor's warning / surge / calm clock, the world sluice's unregulated cycle keyed off elapsed
 * sim seconds (no rng, no wall clock). Strength is the sluice's in surge and 0 in warning and calm.
 */
export function stepPoweredConveyor(elapsedS) {
  const { warningS, surgeS, calmS } = CINDER_SLUICE_CYCLES.unregulated;
  const period = warningS + surgeS + calmS;
  const raw = (Number.isFinite(elapsedS) ? elapsedS : 0) % period;
  const t = raw < 0 ? raw + period : raw;
  if (t < warningS) return { phase: 'warning', strength: 0, remainingS: warningS - t, periodS: period };
  if (t < warningS + surgeS) {
    return { phase: 'surge', strength: CINDER_SLUICE_FIELD.strength, remainingS: warningS + surgeS - t, periodS: period };
  }
  return { phase: 'calm', strength: 0, remainingS: period - t, periodS: period };
}

/**
 * The trolley's seat along the rail (z from the drop) `t` s into a run from `fromZ` to `toZ`: eased
 * out of the start and into the stop, at the loaded run's pace (`travelS` for the house-to-drop run).
 * The room carries the clamped billet on it and the Foundry set draws the trolley on it. Pure.
 */
export function foundryCraneTrolleyZ(t, fromZ = FOUNDRY_CRANE.stockZ, toZ = 0) {
  const span = Math.abs(toZ - fromZ);
  const runS = FOUNDRY_CRANE.travelS * span / FOUNDRY_CRANE.stockZ;
  const u = runS > 0 && Number.isFinite(t) ? Math.min(1, Math.max(0, t / runS)) : 1;
  return fromZ + (toZ - fromZ) * u * u * (3 - 2 * u);
}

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
const FOUNDRY_FURNACE_HALL_NOCTURNE = Object.freeze({ ...FOUNDRY_FURNACE_NOCTURNE, lights: Object.freeze([]) });

// 12_SWARM_THE_PIT: every tenth Foundry round is a room-changing round — "the crusher wakes
// and the conveyor carries bodies toward it." The press parks just inside the freight lane's
// west mouth (the lane runs east→west through `at`), inside the rim ring, facing the flow.
export const FOUNDRY_CRUSHER_WAVE_PERIOD = 10;
const FOUNDRY_CRUSHER_MOUTH_WU = FOUNDRY_CRUSHER_PRESS.x - 18;
export const FOUNDRY_CRUSHER_ANVIL_WU = FOUNDRY_CRUSHER_PRESS.x + 18;
const { warmup: START_PRESS_WARMUP, tell: pressTell, active: pressActive, period: pressPeriod } = FOUNDRY_PRESS_TIMING;
const START_PRESS_CYCLE = Object.freeze({ warningS: pressTell, surgeS: pressActive, calmS: pressPeriod - pressTell - pressActive });
// Round 4 sends packs to the mouth. Its second stroke falls at 18-19 s, when the
// measured approach reaches the throat, with the full warning before the shove.
const ROUND_FOUR_PRESS_WARMUP_S = 9.5;
// The level-one Wasp survives 44 WU/s; 45 is the first whole speed that kills it in one stamp.
const START_PRESS_RAM_SPEED_WU_S = 45;

export const FOUNDRY_SHOP_PRESS_BEAT_S = 2;
export const FOUNDRY_SHOP_PRESS_CYCLE = Object.freeze({
  warningS: 1.5, surgeS: 1, calmS: 4 * FOUNDRY_SHOP_PRESS_BEAT_S - 2.5,
});

// Clockwise from screen bottom-right (-x, -z). A missing corner leaves its beat silent.
export function foundryShopPresses(def = foundryHallDefinition()) {
  const bays = FOUNDRY_BAYS.filter(bay => bay.stamp === 'P');
  const out = [];
  for (const press of def.presses) {
    const column = def.solids.find(solid => solid.pressId === press.id);
    if (column?.bay !== 'P') continue;
    const { x, z } = press.local;
    let bay = bays[0];
    for (const b of bays) {
      if ((b.x - x) ** 2 + (b.z - z) ** 2 < (bay.x - x) ** 2 + (bay.z - z) ** 2) bay = b;
    }
    const corner = z < bay.z ? (x < bay.x ? 0 : 1) : (x > bay.x ? 2 : 3);
    out.push(Object.freeze({ id: press.id, offsetS: corner * FOUNDRY_SHOP_PRESS_BEAT_S }));
  }
  return Object.freeze(out.sort((a, b) => a.id < b.id ? -1 : 1));
}

const SHOP_PRESSES = foundryShopPresses();
export const FOUNDRY_SHOP_PRESS_IDS = Object.freeze(SHOP_PRESSES.map(press => press.id));

// All working beds share one striking face, aimed away from the pilot's start.
function hallRam(press, start, cycle, firstWarningDelayS, shop = false) {
  const anvil = { ...press.pos };
  const dir = press.yaw % 2 === 0 ? { x: 0, z: anvil.z >= start.z ? 1 : -1 }
    : { x: anvil.x >= start.x ? 1 : -1, z: 0 };
  return {
    id: shop ? 'foundry_shop_press_ram_' + press.id : 'foundry_start_press_ram',
    kind: 'crusher', ram: true, hallPress: true, pressId: press.id, ...(shop && { shop }),
    verb: 'kill', hazardType: 'debris', usable: true,
    pos: alongBearing(anvil, dir, -46), anvil, dir,
    radius: 60, strength: 240, anvilRadius: FOUNDRY_PRESS_TRAP.anvilRadius, falloff: 1.08,
    halfAngleRad: Math.PI / 9, edgeSoftRad: 0.1,
    cycle: { ...cycle }, firstWarningDelayS, ramSpeedWuS: START_PRESS_RAM_SPEED_WU_S,
  };
}

/** True when hall-local (x, z) is on the gatehouse or in its door's apron (plate radius padded). */
function onGatehouseApron(x, z) {
  const g = FOUNDRY_GATEHOUSE;
  const pad = 70;
  const lo = Math.min(g.x - g.hx, FOUNDRY_GATE_FACE_X - g.dir * 150) - pad;
  const hi = Math.max(g.x + g.hx, FOUNDRY_GATE_FACE_X - g.dir * 150) + pad;
  return x >= lo && x <= hi && Math.abs(z - g.z) <= g.hz + pad;
}

// The round-one pilot is seated in the start pocket; a bank plate that lands on it covers the
// ship (its slab is wider than the hull) and, before this rule, the ring of plates could stand
// right on the spawn (the plates are seeded before the pilot is lifted in, so the runtime
// clearOfPilot push never applies). A plate keeps the packet's hull-plus-40 margin off it.
export const FOUNDRY_BANK_IDS = Object.freeze(['foundry_plate_1', 'foundry_plate_2', 'foundry_plate_3']);
const BANK = foundryPlateShape({ halfWidth: 48, referenceRadius: 26 });
const PLATE_RADIUS_WU = BANK.radius;
/** The widest Swarm hull's collision radius (src/data/ships.js); the ring clears that one too. */
const SPAWN_HULL_RADIUS_WU = 45;
export const FOUNDRY_SPAWN_PLATE_CLEAR_WU = PLATE_RADIUS_WU + SPAWN_HULL_RADIUS_WU + 40;

/** True when hall-local (x, z) is close enough to the start pocket to hide the pilot. */
function onStartPocket(x, z) {
  const dx = x - FOUNDRY_HALL_START.x;
  const dz = z - FOUNDRY_HALL_START.z;
  return dx * dx + dz * dz < FOUNDRY_SPAWN_PLATE_CLEAR_WU * FOUNDRY_SPAWN_PLATE_CLEAR_WU;
}

function onCrusherPress(x, z) {
  const press = FOUNDRY_CRUSHER_PRESS;
  const { hx, hz } = FOUNDRY_OBSTACLE_KINDS.press;
  const dx = Math.max(0, Math.abs(x - press.x) - hz);
  const dz = Math.max(0, Math.abs(z - press.z) - hx);
  return dx * dx + dz * dz < PLATE_RADIUS_WU ** 2;
}

/** True when a bank plate at hall-local (x, z) would stand over the crane's drop or the Escapement. */
function onHallMachine(x, z) {
  for (const m of [FOUNDRY_CRANE, FOUNDRY_ESCAPEMENT]) {
    if ((x - m.x) ** 2 + (z - m.z) ** 2 < (PLATE_RADIUS_WU + m.radius + 20) ** 2) return true;
  }
  return false;
}

/** The capital the gatehouse bay is authored for (src/data/foundryHall.js, the bay's own note). */
const BOSS_RADIUS_WU = 60;
/** A plate clears the capital's hull as it comes in: no slab in the straight run from the gate. */
export const FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU = BOSS_RADIUS_WU + PLATE_RADIUS_WU;

/** True when hall-local (x, z) stands in the capital's straight lane from the gate to the centre. */
function onGateLane(hall, x, z) {
  const door = hall && hall.gateDoor;
  if (!door || !door.local) return false;
  // A capital may carry straight out to the start before turning down toward the hearth.
  if (Math.hypot(x, z - Math.max(0, Math.min(FOUNDRY_HALL_START.z, z))) < FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU) {
    return true;
  }
  const ax = door.local.x;
  const az = door.local.z;
  const dx = -ax;
  const dz = -az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq)) : 0;
  const nx = ax + dx * t;
  const nz = az + dz * t;
  return Math.hypot(x - nx, z - nz) < FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU;
}


// Hall-local loose-rock stockpiles. The gate pile reuses the six first-screen rocks authored in
// foundryHall.js so round one's rope lesson stays exactly where the door offers it; the other
// piles sit in open machine aisles. Restocking is the live owner's job, never a ring around the pilot.
export const FOUNDRY_ROCK_STOCKPILES = Object.freeze([
  Object.freeze({ id: 'gate_court', x: -110, z: FOUNDRY_HALL_START.z, count: 6 }),
  Object.freeze({ id: 'west_aisle', x: -900, z: 0, count: 4 }),
  Object.freeze({ id: 'east_aisle', x: 900, z: 0, count: 4 }),
  Object.freeze({ id: 'north_aisle', x: 0, z: -700, count: 4 }),
]);

const STOCKPILE_OFFSETS = Object.freeze([
  Object.freeze([-42, -32]), Object.freeze([38, -24]), Object.freeze([-12, 44]), Object.freeze([48, 36]),
]);

/** Pure world-space rock spots for the hall stockpiles. `hall.openingRocks` owns the gate pile's exact seats. */
export function planFoundryRockStockpiles(hall) {
  if (!hall || !hall.at) return [];
  return FOUNDRY_ROCK_STOCKPILES.map((pile) => {
    const spots = pile.id === 'gate_court'
      ? (hall.openingRocks || []).slice(0, pile.count).map((spot, index) => ({
        x: spot.x, z: spot.z, radius: spot.radiusWu, material: 'rock', index,
      }))
      : STOCKPILE_OFFSETS.slice(0, pile.count).map(([dx, dz], index) => ({
        x: hall.at.x + pile.x + dx, z: hall.at.z + pile.z + dz,
        radius: 12 + (index % 2), material: index % 3 === 1 ? 'metal' : 'rock', index,
      }));
    return Object.freeze({
      ...pile,
      x: hall.at.x + pile.x,
      z: hall.at.z + pile.z,
      spots: Object.freeze(spots),
    });
  });
}

export function planFoundryToys({ phase, at, lane, across, spin, wave, seed, hall = null, machines = null }) {
  const machineSet = new Set(Array.isArray(machines)
    ? machines
    : [
      ...(phase === 'furnace_active' || phase === 'boss' ? ['furnace'] : []),
      ...(phase === 'shutter_slow' || phase === 'shutter_alternating' ? ['shutters'] : []),
      ...(Number.isInteger(wave) && wave > 0 && wave % FOUNDRY_CRUSHER_WAVE_PERIOD === 0 ? ['crusher'] : []),
    ]);
  const rng = mulberry32((arenaStreamSeed(seed, wave) ^ FOUNDRY_TOY_SALT) >>> 0);
  const toys = [];
  for (let i = 0; i < FOUNDRY_BANK_IDS.length; i++) {
    let bearing = spin + (i / FOUNDRY_BANK_IDS.length) * TAU + (rng() - 0.5) * 0.5;
    const distance = 240 + rng() * 70;
    let pos = alongBearing(at, { x: Math.cos(bearing), z: Math.sin(bearing) }, distance);
    // FOUNDRY-HALL-1: in the closed level a plate never stands on the gatehouse, in the mouth
    // round one pours out of, on the start pocket the pilot is lifted into, or in the capital's
    // straight run in from the gate; it swings a sixth of a turn round the room instead (no
    // extra RNG).
    for (let k = 0; hall && k < 5
      && (onGatehouseApron(pos.x - at.x, pos.z - at.z)
        || onStartPocket(pos.x - at.x, pos.z - at.z)
        || onCrusherPress(pos.x - at.x, pos.z - at.z)
        || onHallMachine(pos.x - at.x, pos.z - at.z)
        || onGateLane(hall, pos.x - at.x, pos.z - at.z)); k++) {
      bearing += TAU / 6;
      pos = alongBearing(at, { x: Math.cos(bearing), z: Math.sin(bearing) }, distance);
    }
    const length = Math.hypot(pos.x - at.x, pos.z - at.z) || 1;
    toys.push({
      id: FOUNDRY_BANK_IDS[i],
      kind: 'plate',
      verb: 'bank',
      material: 'plate',
      hazardType: 'debris',
      solid: true,
      pos,
      // In the closed hall the stored light bake carries the overhead lamps; a plate lamp is only for the open yard.
      ...(hall ? {} : { nocturne: FOUNDRY_PLATE_NOCTURNE }),
      normal: { x: (at.x - pos.x) / length, z: (at.z - pos.z) / length },
      halfWidth: BANK.halfWidth,
      referenceRadius: BANK.referenceRadius,
      radius: BANK.radius,
    });
  }
  const mouth = alongBearing(at, lane, 320);
  // In the closed hall the blast doors are the gates; free-standing gate posts would only
  // clutter the floor in front of them.
  for (let i = 0; i < (hall ? 0 : 2); i++) {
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
  if (machineSet.has('furnace')) {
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
      // The bake's FIRE lamp at the hall centre is the furnace glow; in the hall only the pall of haze stays.
      nocturne: hall ? FOUNDRY_FURNACE_HALL_NOCTURNE : FOUNDRY_FURNACE_NOCTURNE,
    });
  }
  const startPress = hall?.presses?.find(press => press.id === FOUNDRY_START_PRESS_ID);
  if (startPress) {
    const alongZ = startPress.yaw % 2 === 0;
    const ram = hallRam(startPress, hall.start, START_PRESS_CYCLE,
      wave === 4 ? ROUND_FOUR_PRESS_WARMUP_S : START_PRESS_WARMUP);
    toys.push(ram);
    // R13-6: the press is a trap, not only a metronome. Its bed (the machine's full footprint)
    // trips a short stroke when a hostile or a body the pilot set moving enters it, and the
    // stroke flattens the whole bed. The room owner keeps the trap's clock on this record.
    const k = FOUNDRY_OBSTACLE_KINDS.press;
    ram.trap = {
      bedHalfX: alongZ ? k.hx : k.hz,
      bedHalfZ: alongZ ? k.hz : k.hx,
      armS: FOUNDRY_PRESS_TRAP.armS,
      minSpeedWuS: FOUNDRY_PRESS_TRAP.minSpeedWuS,
      tellS: FOUNDRY_PRESS_TRAP.tellS,
      surgeS: FOUNDRY_PRESS_TRAP.surgeS,
      provenanceTicks: FOUNDRY_PRESS_TRAP.provenanceTicks,
    };
    ram.trapAtS = null;
    ram.cycleOriginS = null;
  }
  // The room-changing round's own machine. Non-solid like every law toy — the jaws are a
  // field verdict (stepCrusher), not a wall, and whatever the pilot throws down the lane is
  // what gets crumpled.
  if (machineSet.has('crusher')) {
    toys.push({
      id: 'foundry_crusher',
      pressId: FOUNDRY_CRUSHER_PRESS.id,
      kind: 'crusher',
      verb: 'kill',
      hazardType: 'debris',
      usable: true,
      pos: point(at, FOUNDRY_CRUSHER_MOUTH_WU, FOUNDRY_CRUSHER_PRESS.z),
      anvil: point(at, FOUNDRY_CRUSHER_ANVIL_WU, FOUNDRY_CRUSHER_PRESS.z),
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
  if (machineSet.has('shutters')) {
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
  if (hall) {
    // The hall's own machines run in every round of the run: the bridge crane and the Escapement.
    toys.push({ ...FOUNDRY_CRANE, pos: point(at, FOUNDRY_CRANE.x, FOUNDRY_CRANE.z) });
    toys.push(foundryEscapementToy(at));
    for (const { id, offsetS } of SHOP_PRESSES) {
      const press = hall.presses?.find(p => p.id === id);
      if (press) toys.push(hallRam(press, hall.start, FOUNDRY_SHOP_PRESS_CYCLE, START_PRESS_WARMUP + offsetS, true));
    }
    if (wave === 1) toys.push({ ...FOUNDRY_SPILL_CRATE, pos: point(at, FOUNDRY_SPILL_CRATE.x, FOUNDRY_SPILL_CRATE.z) });
  }
  return toys;
}

/**
 * The Escapement as the room runs it, seated on the hall anchor `at` (the Foundry set passes the
 * hall origin for its hall-local wheel). A ram with no shove: on the CLACK every body whose centre is
 * on the wheel's face is bitten at the wheel's closing speed (survivalArena._crushBody). Its clock is
 * the hall's machine clock, `firstWarningDelayS` included. Non-solid; the Foundry set draws the wheel.
 */
export function foundryEscapementToy(at) {
  const wheel = FOUNDRY_ESCAPEMENT;
  const center = point(at, wheel.x, wheel.z);
  return {
    id: wheel.id, kind: 'escapement', ram: true, verb: 'kill', hazardType: 'debris', usable: true,
    x: wheel.x, z: wheel.z, pos: center, anvil: { ...center }, dir: { x: 1, z: 0 },
    radius: wheel.radius, anvilRadius: wheel.radius, strength: 0, teeth: wheel.teeth,
    cycle: { ...wheel.cycle }, firstWarningDelayS: wheel.firstWarningDelayS, ramSpeedWuS: wheel.biteSpeedWuS,
  };
}

// The quiet Foundry ring is fixed. Other frames keep both draws and their order.
export function planArenaFurnitureFrame({ seed, wave, laneGate, arenaPhase }) {
  const lane = gateBearing(laneGate);
  if (arenaPhase === 'idle') {
    return { spin: 0, lane, across: { x: -lane.z, z: lane.x } };
  }
  const rng = mulberry32(arenaStreamSeed(seed, wave));
  const spin = rng() * TAU;                                  // the room's own bearing
  const lean = { x: Math.cos(spin), z: Math.sin(spin) };
  const across = rng() < 0.5
    ? { x: -lane.z, z: lane.x }
    : { x: lane.z, z: -lane.x };                             // which way the lane gets swept
  return { spin, lean, lane, across };
}

// Exact Foundry furniture projection for render consumers that have no arena lifecycle.
export function planFoundryFurniture({ arenaPhase = 'idle', hall = null, at = hall?.at ?? { x: 0, z: 0 },
  wave = 1, seed = 1, laneGate = 'front', machines = null } = {}) {
  const { spin, lane, across } = planArenaFurnitureFrame({ seed, wave, laneGate, arenaPhase });
  return planFoundryToys({ phase: arenaPhase, at, lane, across, spin, wave, seed, hall, machines });
}
