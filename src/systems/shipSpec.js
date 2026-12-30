// One catalog calculation for flight, spawning, loadout previews and hull cards.
// Keep gameplay owners and live state mutations in ships.js.
import { SHIPS, SHIP_BY_ID, shipDefinitionFor } from '../data/ships.js';
import { resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { isModelTruthCensusLoaded } from '../data/modelTruth.js';
import { SAUCER_ID, SAUCER_WEAPON_SLOTS } from '../data/saucer.js';
import { FLIGHT_TUNING } from '../data/flightTuning.js';
import { hullFeelOf } from '../data/hullFeel.js';
import { buildSlotList, fits, sizeFits, mountClassOf, hardpointClassOf, mountRefusal } from '../data/rigShelves.js';
import { defById } from '../data/fittings.js';
import { TURRET_RING_OUTPUT, WEAPON_BY_ID, npcWeaponDef, usesOrdnance } from '../data/weapons.js';
import { MODULE_BY_ID } from '../data/modules.js';
import { BEAMS } from '../data/mining.js';
import { slotCountForCargoCap } from '../data/cargoSlots.js';
import { LINE_HEAD_BY_ID, PROVENANCE_TIERS } from '../data/lineProgression.js';
import { flightClassForHull, getLatticeRow, roleOperationalBiases } from '../data/shipRoleLattice.js';
import { swarmStarterProfileFor } from '../data/swarmStarterProfiles.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { resolveTravelCeiling } from '../core/flight/propulsionKernel.js';
import { normalizeNonStarterShipAppearance, normalizeShipAppearance } from '../core/shipAppearance.js';
import { normalizeLivingHull } from '../core/livingHull.js';

// SHIP_BY_ID and shipDefinitionFor come from the one ship definition (src/data/ships.js).
// A shared drive profile is authored as the lightest hull that carries it. Heavier or less
// agile hulls on the same drive derive their own feel from that reference instead of cloning it.
const DRIVE_REFERENCE_BY_ID = new Map();
for (const hull of SHIPS) {
  if (!hull || typeof hull.driveId !== 'string' || !hull.driveId) continue;
  const mass = Number(hull.mass);
  const handling = Number(hull.handling);
  if (!(mass > 0) || !(handling > 0)) continue;
  const current = DRIVE_REFERENCE_BY_ID.get(hull.driveId);
  if (!current || mass < current.mass || (mass === current.mass && handling > current.handling)) {
    DRIVE_REFERENCE_BY_ID.set(hull.driveId, { mass, handling });
  }
}

const BEAM_BY_ID = new Map(BEAMS.map((b) => [b.id, b]));
export function isWeaponFitting(id) { return WEAPON_BY_ID.has(id); }

// Any fittable def (weapon OR module) by id
export { defById };

// Heads share the existing Massline input grammar and are mutually exclusive fittings. This fixed
// priority is only a defensive read for manually-authored/old data; live fitting rejects multiples,
// so array slot order can never silently decide the active physics law.
const MASSLINE_HEAD_PRIORITY = Object.freeze({
  tractor: 1,
  elastic_whip: 2,
  frame_coupler: 3,
  monofilament_sweep: 4,
  transverse_snare: 5,
  twin_bridle: 6,
});
function masslineHeadIdForDef(def) {
  const id = def && def.mods && def.mods.masslineHeadId;
  return MASSLINE_HEAD_PRIORITY[id] ? id : null;
}

// The §7.1 behavior heads are the same kind of mutually exclusive fitting as the specialized-line
// heads above: live fitting rejects multiples (same findMasslineHeadConflict seam is extended in
// the fit UI), and this tier read keeps a malformed/manual fit deterministic — the rarest head
// wins rather than whichever array slot happens to come first.
function lineHeadIdForDef(def) {
  const id = def && def.mods && def.mods.lineHeadId;
  return LINE_HEAD_BY_ID[id] ? id : null;
}
function lineHeadTierFor(id) {
  const head = LINE_HEAD_BY_ID[id];
  const tier = head && PROVENANCE_TIERS[head.rarityFloor];
  return tier ? tier.index + 1 : 0;
}

/** Return the differently slotted head that makes this requested fit exclusive, checked per
 * axis: the §7.4 line-law heads (masslineHeadId) and the §7.1 behavior heads (lineHeadId) are
 * independent fittings — a hull runs one law and one behavior, e.g. twin_bridle + Breaker is a
 * legal ship. A head that carries both ids (Multi-latch) conflicts on both axes. */
export function findMasslineHeadConflict(fittings, slotIndex, requestedDef) {
  const wantsLaw = masslineHeadIdForDef(requestedDef) != null;
  const wantsBehavior = lineHeadIdForDef(requestedDef) != null;
  if (!wantsLaw && !wantsBehavior) return null;
  const safeFittings = Array.isArray(fittings) ? fittings : [];
  for (let index = 0; index < safeFittings.length; index += 1) {
    const fittedId = safeFittings[index];
    if (index === slotIndex || !fittedId) continue;
    const fittedDef = defById(fittedId);
    if (wantsLaw && masslineHeadIdForDef(fittedDef)) return fittedDef;
    if (wantsBehavior && lineHeadIdForDef(fittedDef)) return fittedDef;
  }
  return null;
}

const CONTROL_GUN_TOKEN_RE = /(gravity_marker|momentum_sink|concussion|rcs_disruptor|vector_mine)/;

// Legacy fallback for pre-explicit-loadout saves. NEW_GAME now fits this weapon directly; the
// fallback keeps old saves playable without letting the current starter gun hide from loadout UI.
const STARTER_WEAPON_ID = 'wpn_pulse_laser_s';
const DEFAULT_MINING_BEAM_TIER = 'beam_mk1'; // §0.10 Kestrel mines at 18 ore-HP/s

// ---- Weapon hardpoint facings (Phase 2) -----------------------------------------------------
// A hardpoint's facing is a base world angle offset from the nose. front faces forward, rear aft,
// left/right are broadsides, turret is omni (tracks within its turretArcDeg). A fixed hardpoint
// fires along (nose + facingAngle) and gimbal-assists toward the aim direction within GIMBAL_ARC.
export const FACING_ANGLE = { front: 0, right: Math.PI / 2, rear: Math.PI, left: -Math.PI / 2, turret: 0 };
export const GIMBAL_ARC_DEFAULT = 22 * Math.PI / 180;   // ~22° half-angle gimbal cone for fixed guns
export const PLAYER_GIMBAL_ARC = Math.PI;               // player fixed mounts bear full 360° around the hull
// Muzzle offset per facing (in ship-radius fractions) so shots visibly leave the hull at the mount.
export const FACING_OFFSET = { front: [0.8, 0], right: [0.1, 0.6], rear: [-0.8, 0], left: [0.1, -0.6], turret: [0.5, 0] };

// Handling / mass formulas. flight.js uses entity.thrust as a per-axis accel coefficient and
// vel += (a - drag*vel)*dt, so real terminal ~= thrust/drag; maxSpeed is the safety clamp.
// Constants are tuned so a fresh Kestrel (mass 18 + ion+booster+laser modules) lands on the
// current bootstrap feel: thrust~48, turnRate~3.0, maxSpeed~135, drag~1.25.
const BASE_TURN = 4.4;     // rad/s reference (before handling/mass/turnMult)
const SPEED_SCALE = 2.6;   // engine.topSpeed -> maxSpeed clamp scale
const THRUST_SCALE = 0.99; // engine.topSpeed -> thrust accel scale
const BASE_RADAR_RANGE = 4000;
const PLAYER_TURN_RATE_MULT = 0.78;
const PLAYER_TURN_RATE_CAP = 3.8;

const HULL_YAW_INERTIA_PER_MASS = new WeakMap();

function hullYawInertiaPerMass(shipDef) {
  if (!isModelTruthCensusLoaded() || !shipDef || typeof shipDef !== 'object') return null;
  const cached = HULL_YAW_INERTIA_PER_MASS.get(shipDef);
  if (cached !== undefined) return cached;

  const radius = Math.max(0.1, Number(shipDef.collisionRadius) || 1);
  const entity = { type: 'ship', radius, data: { defId: shipDef.id } };
  const manifest = resolveCollisionProxyManifest(entity);
  const vertices = manifest?.compactHull || manifest?.planarPolygon;
  let ratio = 0;
  if (Array.isArray(vertices) && vertices.length >= 3) {
    let twiceArea = 0;
    let polarMomentTimes12 = 0;
    for (let i = 0; i < vertices.length; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      const cross = a.x * b.z - b.x * a.z;
      twiceArea += cross;
      polarMomentTimes12 += cross * (
        a.x * a.x + a.x * b.x + b.x * b.x
        + a.z * a.z + a.z * b.z + b.z * b.z
      );
    }
    if (Number.isFinite(twiceArea) && Math.abs(twiceArea) > 1e-9
      && Number.isFinite(polarMomentTimes12)) {
      ratio = (polarMomentTimes12 / (6 * twiceArea)) * radius * radius;
    }
  }
  // Measured skins use the polygon's uniform-area polar moment. Unmeasured legacy hulls use a
  // disk estimate at the same collision radius, so their inertia remains dimensionally scaled.
  if (!(ratio > 0) || !Number.isFinite(ratio)) ratio = 0.5 * radius * radius;
  HULL_YAW_INERTIA_PER_MASS.set(shipDef, ratio);
  return ratio;
}

const FLIGHT_CLASS_TUNING = {
  scout: { accel: 1.05, strafe: 0.58, turn: 1.08, brake: 1.1, assist: 1.15, inertia: 0.92 },
  fighter: { accel: 1.18, strafe: 0.68, turn: 1.28, brake: 1.18, assist: 1.25, inertia: 0.75 },
  miner: { accel: 0.92, strafe: 0.46, turn: 0.82, brake: 0.95, assist: 1.18, inertia: 1.12 },
  hauler: { accel: 0.72, strafe: 0.36, turn: 0.58, brake: 0.86, assist: 1.08, inertia: 1.35 },
  capital: { accel: 0.42, strafe: 0.24, turn: 0.34, brake: 0.62, assist: 0.92, inertia: 1.85 },
};

/** Output an aimed gun keeps on this slot: TURRET_RING_OUTPUT on a ring, 1 everywhere else. "Output"
 *  is everything the round delivers — damage, splash, knock and tumble — so a concussion cannon on a
 *  ring shoves a third less too; the pilot who aims it keeps the whole hit. */
export function mountOutputFactor(def, slot) {
  if (!def || !slot) return 1;
  return hardpointClassOf(slot) === 'ring' && mountClassOf(def) === 'gun' ? TURRET_RING_OUTPUT : 1;
}

/** Refusal sentence for any slot/module pair the fit rule rejects; null when it fits. */
export function fitRefusalText(slot, def) {
  if (!slot || !def || fits(slot, def)) return null;
  const mount = mountRefusal(slot, def);
  if (mount) return mount;
  if (slot.type === def.slotType && !sizeFits(slot, def)) {
    return `${def.name} does not fit here: it is size ${def.size} and this ${slot.type} slot takes size ${slot.size}.`;
  }
  return `${def.name} does not fit this slot`;
}

function outfitLimit(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : Infinity;
}

/** Read the nested mass budgets for one loadout. This is deliberately separate from derived flight
 * mass: capacity decides whether a module may be fitted, while getDerivedStats remains the sole
 * authority for how the accepted mass changes flight. Legacy/custom hulls without authored caps
 * remain unrestricted instead of becoming unloadable. */
export function outfitBudgetForFittings(shipDefOrId, fittings = []) {
  const shipDef = typeof shipDefOrId === 'string' ? SHIP_BY_ID.get(shipDefOrId) : shipDefOrId;
  if (!shipDef) return null;
  const slots = buildSlotList(shipDef);
  const safeFittings = Array.isArray(fittings) ? fittings : [];
  let used = 0;
  let weaponUsed = 0;
  let engineUsed = 0;
  for (let index = 0; index < slots.length; index += 1) {
    const def = defById(safeFittings[index]);
    if (!def) continue;
    const mass = Math.max(0, Number(def.mass) || 0);
    used += mass;
    if (def.slotType === 'weapon') weaponUsed += mass;
    if (def.slotType === 'engine') engineUsed += mass;
  }
  const outfitSpace = outfitLimit(shipDef.outfitSpace);
  const weaponCapacity = outfitLimit(shipDef.weaponCapacity);
  const engineCapacity = outfitLimit(shipDef.engineCapacity);
  return Object.freeze({
    used,
    weaponUsed,
    engineUsed,
    outfitSpace,
    weaponCapacity,
    engineCapacity,
    fits: used <= outfitSpace && weaponUsed <= weaponCapacity && engineUsed <= engineCapacity,
  });
}

/** Return the first player-legible nested-budget violation for a prospective loadout. */
export function outfitBudgetBlocker(shipDefOrId, fittings = []) {
  const budget = outfitBudgetForFittings(shipDefOrId, fittings);
  if (!budget) return { reason: 'missing_fit_target', text: null };
  if (budget.weaponUsed > budget.weaponCapacity) {
    return {
      reason: 'weapon_capacity',
      text: 'Weapon capacity exceeded (' + budget.weaponUsed + '/' + budget.weaponCapacity + ' t)',
      budget,
    };
  }
  if (budget.engineUsed > budget.engineCapacity) {
    return {
      reason: 'engine_capacity',
      text: 'Engine capacity exceeded (' + budget.engineUsed + '/' + budget.engineCapacity + ' t)',
      budget,
    };
  }
  if (budget.used > budget.outfitSpace) {
    return {
      reason: 'outfit_space',
      text: 'Outfit space exceeded (' + budget.used + '/' + budget.outfitSpace + ' t)',
      budget,
    };
  }
  return null;
}

/** Resolve a fittings array (defIds | null, parallel to slots) into the equipped defs per slot. */
function resolveFittings(shipDef, fittings) {
  const slots = buildSlotList(shipDef);
  const out = [];
  for (let i = 0; i < slots.length; i++) {
    const id = fittings && fittings[i];
    out.push(id ? defById(id) : null);
  }
  return { slots, equipped: out };
}

/** Count capacity-bearing Drone Bays in compatible slots on one exact hull loadout. */
export function droneBayCountForFittings(defId, fittings = []) {
  const shipDef = SHIP_BY_ID.get(defId);
  if (!shipDef) return 0;
  const { slots, equipped } = resolveFittings(shipDef, fittings);
  let count = 0;
  for (let index = 0; index < equipped.length; index += 1) {
    const def = equipped[index];
    if (!def || !fits(slots[index], def)) continue;
    const value = def.mods && def.mods.droneBay;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) continue;
    const next = count + value;
    if (Number.isSafeInteger(next)) count = next;
  }
  return count;
}

/** Number of slots on a hull that can physically accept the canonical Drone Bay L. */
export function droneBayCompatibleSlotCount(defId) {
  const shipDef = SHIP_BY_ID.get(defId);
  const bayDef = MODULE_BY_ID.get('mod_drone_bay_l');
  if (!shipDef || !bayDef) return 0;
  return buildSlotList(shipDef).filter((slot) => fits(slot, bayDef)).length;
}

/** Add a positive finite fitted percentage without contaminating derived state. */
function addFinitePositivePct(current, value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return current;
  const next = current + value;
  return Number.isFinite(next) ? next : current;
}

function fittedWeaponRange(def, rangeMult = 1, acceleratorMult = 1) {
  // A sustained beam has no bolt speed to raise, so it converts HALF the fitted
  // accelerator pct into reach (fh2-refvid-02: +25% speed -> +12.5% reach,
  // +40% -> +20%, +65% -> +32.5%). Projectiles keep their authored range: a
  // faster bolt crosses the same metres sooner, never farther.
  const beamAccelMult = Number.isFinite(acceleratorMult) && acceleratorMult > 1
    ? 1 + (acceleratorMult - 1) / 2 : 1;
  return scaleWeaponRuntimeStat(def.range, def.continuous ? rangeMult * beamAccelMult : rangeMult);
}

/** Scale a runtime damage/range value from its immutable catalog base without overflow. */
export function scaleWeaponRuntimeStat(baseValue, multiplier) {
  const base = Number(baseValue);
  const factor = Number(multiplier);
  if (!Number.isFinite(base) || base < 0) return 0;
  if (!Number.isFinite(factor) || factor <= 0) return base;
  const result = base * factor;
  return Number.isFinite(result) ? result : base;
}

/** Build a render-facing fittings array (defId | null, parallel to buildSlotList order).
 *  NPC fittings pass through unchanged; their weapons[] are already real fittings. The only
 *  backfill path is the legacy pre-explicit starter-gun fallback for old player saves. */
export function fittingsForView(shipDef, fittings, weapons) {
  const slots = buildSlotList(shipDef);
  const view = new Array(slots.length).fill(null);
  for (let i = 0; i < slots.length; i++) {
    const id = fittings && fittings[i];
    if (id) view[i] = id;
  }
  // If a legacy fallback weapon resolved but the weapon slot is empty in fittings, backfill the
  // first matching weapon slot so the barrel renders. Current NEW_GAME loadouts fit it directly.
  if (weapons && weapons.length) {
    for (let i = 0; i < slots.length; i++) {
      if (slots[i].type !== 'weapon' || view[i]) continue;
      const w = weapons.find((ww) => ww.slotIndex === i);
      if (w && w.defId) { view[i] = w.defId; }
    }
  }
  return view;
}

/** Re-derive a render-facing fittings array purely from a resolved weapons[] list. Used by NPC
 *  spawners (combat/traffic) that bypass the fittings path and assign weapons directly — calling
 *  this keeps their `data.fittings` in sync so their barrels render at the right hardpoints. */
export function fittingsFromWeapons(shipDef, weapons) {
  return fittingsForView(shipDef, [], weapons || []);
}

function pickEngine(equipped) {
  for (const d of equipped) if (d && d.slotType === 'engine') return d;
  return null;
}

function pickThruster(equipped) {
  for (const d of equipped) if (d && d.slotType === 'thruster') return d;
  return null;
}

// PQ-176.01 — DRIVE AND THRUSTER SPLIT.
//
// The drive owns forward thrust and top speed; the manoeuvring thrusters own turn torque, strafe
// and brake. Before this, a fitted engine changed only the legacy stat block and the Travel Burn
// ceiling, and NOTHING a player could fit changed how a V3 hull turned — the two halves of "how
// does my ship handle" were one authored drive profile with no player input at all.
//
// Both references are the baseline tier-1 parts, and both are neutral. An unfitted hull (every NPC,
// every bench spawn) and the shipped starter fit therefore multiply by exactly one, which is why
// this split moves no golden: only a deliberately refitted bay changes anything.
const REFERENCE_DRIVE_ACCEL_MULT = 1.0;   // mod_engine_ion_m
const REFERENCE_DRIVE_TOP_SPEED = 70;     // mod_engine_ion_m
export const DRIVE_SCALED_ACCEL_KEYS = Object.freeze(['mainAccel', 'maxAccel', 'rcsForwardAccel', 'fieldAccel']);
// The drive owns TOP speed, and top speed lives ABOVE the governed cap. FEEL_CONTRACT B3 measures
// the crossing time at the cap and the camera only opens ABOVE it, so a purchasable drive must
// never raise the cap itself: a Warp Coil that lifts `combatSpeed` (or `maxSpeed`, which IS the
// cap on the gravimetric hulls) hands the camera a ship it cannot hold and re-breaks PQ-137.03.
// The drive's travel authority is `travelCeilingMult` -- propulsionKernel's own words, 'drive-tier
// upgrades hang off this' -- plus the boost ceiling, both of which sit above the cap by design.
export const DRIVE_SCALED_SPEED_KEYS = Object.freeze(['boostMaxSpeed']);
const THRUSTER_TURN_KEYS = Object.freeze(['yawAccel', 'yawBrake']);
// The bay owns TORQUE. The yaw-rate ceiling is the balance between that torque and the hull's own
// damping, so it follows on the square root: a bay with twice the authority does not give the hull
// twice the top rotation rate, it gets there far sooner and holds a tighter arc. Scaling it
// linearly turned an interceptor into a cursor (FEEL_CONTRACT §C: "a controllable mass").
const THRUSTER_RATE_KEYS = Object.freeze(['maxYawRate']);
const THRUSTER_STRAFE_KEYS = Object.freeze(['strafeAccel', 'rcsStrafeAccel', 'brakeStrafeAccel', 'trimAccel']);
const THRUSTER_BRAKE_KEYS = Object.freeze(['reverseAccel', 'brakeAccel', 'maxBrakeAccel', 'rcsReverseAccel']);

function positiveMult(value, fallback = 1) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Scale a set of profile keys off the AUTHORED base, so repeated recomputes never compound. */
function scaleProfileKeys(target, base, keys, mult) {
  if (!(mult > 0) || mult === 1) return;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const authored = base[key];
    if (Number.isFinite(authored)) target[key] = authored * mult;
  }
}

/** How a fitted engine module advances the hull's authored drive. Neutral with nothing fitted. */
function driveScaling(engine) {
  if (!engine || engine === FALLBACK_ENGINE) return { accel: 1, speed: 1 };
  const mods = engine.mods || {};
  return {
    accel: positiveMult(mods.accelMult) / REFERENCE_DRIVE_ACCEL_MULT,
    speed: positiveMult(mods.topSpeed, REFERENCE_DRIVE_TOP_SPEED) / REFERENCE_DRIVE_TOP_SPEED,
  };
}

/** The manoeuvring set in the bay, or the hull's authored stock set. Stock is exactly neutral. */
export function thrusterScaling(shipDef, equipped) {
  const fitted = pickThruster(equipped || []);
  const stock = fitted ? null : (shipDef && shipDef.thrusterId ? MODULE_BY_ID.get(shipDef.thrusterId) : null);
  const def = fitted || stock;
  const mods = (def && def.mods) || {};
  return {
    id: def ? def.id : null,
    name: def ? def.name : null,
    fitted: !!fitted,
    turn: positiveMult(mods.turnMult),
    strafe: positiveMult(mods.strafeMult),
    brake: positiveMult(mods.brakeMult),
  };
}

// Default engine modifiers when no engine module is fitted (a ship must still move). Mirrors the
// Ion Thruster M baseline so an un-outfitted hull is sluggish but functional.
const FALLBACK_ENGINE = {
  topSpeed: 60,
  accelMult: 0.9,
  turnMult: 0.9,
  mass: 0,
  mods: { topSpeed: 60, accelMult: 0.9, turnMult: 0.9, travelCeilingMult: 1.0 },
};
function engineMods(def) {
  const m = (def && def.mods) || (def === FALLBACK_ENGINE ? FALLBACK_ENGINE.mods : null);
  return {
    topSpeed: (m && m.topSpeed) || FALLBACK_ENGINE.mods.topSpeed,
    accelMult: (m && m.accelMult) || FALLBACK_ENGINE.mods.accelMult,
    turnMult: (m && m.turnMult) || FALLBACK_ENGINE.mods.turnMult,
    travelCeilingMult: Number.isFinite(m && m.travelCeilingMult) && m.travelCeilingMult > 0
      ? m.travelCeilingMult
      : FALLBACK_ENGINE.mods.travelCeilingMult,
  };
}

// PQ-176.00 — MASS IS THE LAW.
//
// A drive makes FORCE. The propulsion catalog authors accelerations because that is what the
// kernel's solver consumes (`makeResult` turns them back into force with `acceleration * body.mass`),
// so before this law a hull's accelerations were the same whether its hold was empty or carrying
// three hundred tonnes: mass cancelled out and a gun boat flew exactly like a scout.
//
// The fix is one division in the one place that already owns derived flight state. Every
// acceleration in the derived profile is divided by the overload ratio (operational mass ÷ the
// hull's authored `designMass`). Nothing writes velocity, nothing adds drag, no cap is placed on
// momentum the ship was GIVEN: the hull's own motor simply pushes a heavier ship less hard, which
// is the only honest way for cargo and hardware to be felt in the hands.
//
// Three deliberate boundaries:
//   * `ceiling: 1` — being LIGHTER than the rating buys nothing. A hull at or under its design mass
//     flies bit-identically to how it flew before this law, which keeps every bare-hull bench, every
//     NPC (they spawn unfitted) and every default-fit tape exactly where it was.
//   * `exponent` below 1 — the raw a = F/m curve makes a full hold a two-hundred-tonne brick on an
//     eighteen-tonne scout. Softening the exponent keeps the whole load range legible in the hands
//     instead of saturating at the floor after the first few tonnes.
//   * `floor` — no fit can ever make a hull unsteerable. Same shape, and the same reason, as
//     TERRAIN_CRUMPLE_LAW.massFloor.
//
// Speeds are NOT scaled. Mass costs you acceleration — how long you take to get there and how long
// you take to stop — never the ceiling you are governed to. That is the FEEL_CONTRACT §C reading of
// "a controllable mass, not a cursor".
export const MASS_LOAD_LAW = Object.freeze({
  exponent: 0.65,
  floor: 0.30,
  ceiling: 1,
});

// Every acceleration-shaped key a propulsion profile may carry, across all five drive families.
// Speeds (`combatSpeed`, `precisionSpeed`, `maxSpeed`, `boostMaxSpeed`, `travelCeiling`), rate caps
// (`maxYawRate`) and solver instructions are deliberately absent.
const MASS_SCALED_PROFILE_KEYS = Object.freeze([
  'mainAccel', 'reverseAccel', 'strafeAccel',
  'maxAccel', 'maxBrakeAccel',
  'rcsForwardAccel', 'rcsReverseAccel', 'rcsStrafeAccel',
  'fieldAccel', 'trimAccel',
  'yawAccel', 'yawBrake',
  'baseImpulseDv', 'maxImpulseDv',
]);

// SWARM-TUNE-1 — hull shape is continuous, not a boolean overload cliff. The shared drive is
// reference-shaped on its lightest hull; every other hull keeps less speed, acceleration and yaw
// authority as its own operational mass rises or its handling falls. Mass is the stronger term in
// yaw/accel, while handling dominates the helm. Speed moves least: mass decides how quickly a hull
// gets there and how wide it turns, while the drive family still owns the cruise ladder.
const HULL_DRIVE_ACCEL_MASS_EXPONENT = 0.15;
const HULL_DRIVE_SHAPE = Object.freeze({
  speedMassExponent: 0.08,
  speedHandlingExponent: 0.20,
  accelMassExponent: HULL_DRIVE_ACCEL_MASS_EXPONENT,
  accelHandlingExponent: 0.35,
  turnMassExponent: 0.15,
  turnHandlingExponent: 0.45,
  minScale: 0.35,
  maxScale: 1.35,
});
const HULL_SPEED_PROFILE_KEYS = Object.freeze([
  'precisionSpeed', 'combatSpeed', 'maxSpeed', 'boostMaxSpeed', 'travelCeiling',
]);
const HULL_ACCEL_PROFILE_KEYS = Object.freeze([
  'mainAccel', 'reverseAccel', 'strafeAccel',
  'maxAccel', 'maxBrakeAccel',
  'rcsForwardAccel', 'rcsReverseAccel', 'rcsStrafeAccel',
  'fieldAccel', 'trimAccel',
  'baseImpulseDv', 'maxImpulseDv',
]);
const HULL_TURN_PROFILE_KEYS = Object.freeze(['yawAccel', 'yawBrake', 'maxYawRate']);

function boundedHullScale(value) {
  if (!Number.isFinite(value) || value <= 0) return HULL_DRIVE_SHAPE.minScale;
  return Math.max(HULL_DRIVE_SHAPE.minScale, Math.min(HULL_DRIVE_SHAPE.maxScale, value));
}

/** Reference mass/handling for the lightest hull carrying this drive. */
export function driveReferenceForHull(shipDefOrId) {
  const shipDef = typeof shipDefOrId === 'string' ? SHIP_BY_ID.get(shipDefOrId) : shipDefOrId;
  const fallbackMass = Number(shipDef && shipDef.mass);
  const fallbackHandling = Number(shipDef && shipDef.handling);
  const reference = shipDef && shipDef.driveId ? DRIVE_REFERENCE_BY_ID.get(shipDef.driveId) : null;
  return reference || {
    mass: Number.isFinite(fallbackMass) && fallbackMass > 0 ? fallbackMass : 1,
    handling: Number.isFinite(fallbackHandling) && fallbackHandling > 0 ? fallbackHandling : 1,
  };
}

export { HULL_DRIVE_ACCEL_MASS_EXPONENT };

/**
 * The three hull-shape multipliers applied to a shared drive before fitted parts compose.
 *
 * Keyed on the hull's AUTHORED mass and handling, never on the operational (cargo + parts) mass.
 * A hull's identity is the hull the player bought: what it is carrying changes how quickly it
 * gets moving (MASS_LOAD_LAW) and never the speed it is governed to. Keying this on the live
 * operational mass made a loaded hold and a heavier engine module move `combatSpeed` and the
 * travel ceiling, which is the exact line this file draws two hundred lines above: "Mass costs
 * you acceleration — how long you take to get there and how long you take to stop — never the
 * ceiling you are governed to."
 */
export function hullDriveShapeScales(shipDefOrId) {
  const shipDef = typeof shipDefOrId === 'string' ? SHIP_BY_ID.get(shipDefOrId) : shipDefOrId;
  const reference = driveReferenceForHull(shipDef);
  const mass = Number(shipDef && shipDef.mass);
  const handling = Number(shipDef && shipDef.handling);
  if (!(mass > 0) || !(handling > 0) || !(reference.mass > 0) || !(reference.handling > 0)) {
    return Object.freeze({ speed: 1, accel: 1, turn: 1 });
  }
  const massRatio = reference.mass / mass;
  const handlingRatio = handling / reference.handling;
  return Object.freeze({
    speed: boundedHullScale(
      Math.pow(massRatio, HULL_DRIVE_SHAPE.speedMassExponent)
      * Math.pow(handlingRatio, HULL_DRIVE_SHAPE.speedHandlingExponent),
    ),
    accel: boundedHullScale(
      Math.pow(massRatio, HULL_DRIVE_SHAPE.accelMassExponent)
      * Math.pow(handlingRatio, HULL_DRIVE_SHAPE.accelHandlingExponent),
    ),
    turn: boundedHullScale(
      Math.pow(massRatio, HULL_DRIVE_SHAPE.turnMassExponent)
      * Math.pow(handlingRatio, HULL_DRIVE_SHAPE.turnHandlingExponent),
    ),
  });
}

/** The hull's authored drive rating, in operational tonnes. Hulls without one fall back to the dry
 *  hull mass so a hand-authored or legacy def is never divided by zero or silently over-rated. */
export function designMassForHull(shipDefOrId) {
  const shipDef = typeof shipDefOrId === 'string' ? SHIP_BY_ID.get(shipDefOrId) : shipDefOrId;
  if (!shipDef) return 0;
  const authored = Number(shipDef.designMass);
  if (Number.isFinite(authored) && authored > 0) return authored;
  const dry = Number(shipDef.mass);
  return Number.isFinite(dry) && dry > 0 ? dry : 0;
}

/**
 * How much of its authored acceleration this hull keeps at `operationalMass`.
 * 1 at or under the rating, falling toward MASS_LOAD_LAW.floor as the ship is loaded past it.
 */
export function massLoadFactor(shipDefOrId, operationalMass) {
  const design = designMassForHull(shipDefOrId);
  const mass = Number(operationalMass);
  if (!(design > 0) || !Number.isFinite(mass) || !(mass > 0)) return MASS_LOAD_LAW.ceiling;
  if (mass <= design) return MASS_LOAD_LAW.ceiling;
  const raw = Math.pow(design / mass, MASS_LOAD_LAW.exponent);
  if (!Number.isFinite(raw)) return MASS_LOAD_LAW.floor;
  return Math.max(MASS_LOAD_LAW.floor, Math.min(MASS_LOAD_LAW.ceiling, raw));
}

/** Build the complete propulsion profile once per derived-stat recompute. The underlying profile is
 * the hull's authored drive, with class/mass retained for legacy fallback. PQ-176.01: the fitted drive advances forward thrust (DRIVE_SCALED_ACCEL_KEYS)
 * and boost top speed (DRIVE_SCALED_SPEED_KEYS), the thruster bay advances turning/strafe/brake,
 * and the engine's travelCeilingMult moves Travel Burn V-MAX. The governed cap (combatSpeed/maxSpeed)
 * and the drive's identity/family are never for sale; the ship's operational mass is the one thing
 * that moves its accelerations after fitting (MASS_LOAD_LAW). */
function buildDerivedPropulsion(shipDef, flightClass, ratedMass, engine, equipped) {
  const base = resolvePropulsionProfile({ driveId: shipDef.driveId, flightClass, mass: ratedMass });
  const mult = engineMods(engine).travelCeilingMult;
  const hullShape = hullDriveShapeScales(shipDef);
  const shaped = { ...base };
  // SHIP-TRIAD-1: a hull can own its straight-line identity as explicitly as its helm. The shared
  // drive remains the baseline; speedMult moves every governed/travel ceiling and accelMult moves
  // the force answers, so a light hull can be honestly fast without cloning another drive profile.
  const speedControl = shipDef.speedControl || null;
  const speedMult = positiveMult(speedControl && speedControl.speedMult, 1);
  const accelMult = positiveMult(speedControl && speedControl.accelMult, 1);
  scaleProfileKeys(shaped, base, HULL_SPEED_PROFILE_KEYS, hullShape.speed * speedMult);
  scaleProfileKeys(shaped, base, HULL_ACCEL_PROFILE_KEYS, hullShape.accel * accelMult);
  scaleProfileKeys(shaped, base, HULL_TURN_PROFILE_KEYS, hullShape.turn);
  // SHIP-TRIAD-1: the starter hulls own their helm identity explicitly. The shared drive gives a
  // sane baseline, but turn rate, yaw acceleration and yaw braking are three separate feel axes —
  // a light hull can be quick without being twitchy only when braking outranks the rate ceiling.
  const yawControl = shipDef.yawControl || null;
  if (yawControl) {
    if (Number.isFinite(yawControl.rateMult)) shaped.maxYawRate *= yawControl.rateMult;
    if (Number.isFinite(yawControl.accelMult)) shaped.yawAccel *= yawControl.accelMult;
    if (Number.isFinite(yawControl.brakeMult)) shaped.yawBrake *= yawControl.brakeMult;
  }
  const derived = {
    ...shaped,
    travelCeiling: resolveTravelCeiling(shaped) * mult,
  };

  // PQ-176.01, in order: the drive advances forward thrust and top speed, the thruster bay advances
  // turning, strafe and brake, and then PQ-176.00's overload law divides every acceleration by what
  // the ship is carrying past its rating. Hull shape comes first so the fitted part multiplies the
  // hull the player actually bought, never the shared catalog clone. Applied in that order, "I
  // fitted a bigger drive" and "I loaded the hold" compose instead of overwriting each other.
  const drive = driveScaling(engine);
  const thruster = thrusterScaling(shipDef, equipped);
  scaleProfileKeys(derived, shaped, DRIVE_SCALED_ACCEL_KEYS, drive.accel);
  scaleProfileKeys(derived, shaped, DRIVE_SCALED_SPEED_KEYS, drive.speed);
  scaleProfileKeys(derived, shaped, THRUSTER_TURN_KEYS, thruster.turn);
  scaleProfileKeys(derived, shaped, THRUSTER_RATE_KEYS, Math.sqrt(thruster.turn));
  scaleProfileKeys(derived, shaped, THRUSTER_STRAFE_KEYS, thruster.strafe);
  scaleProfileKeys(derived, shaped, THRUSTER_BRAKE_KEYS, thruster.brake);

  const load = massLoadFactor(shipDef, ratedMass);
  if (load < 1) {
    for (let i = 0; i < MASS_SCALED_PROFILE_KEYS.length; i += 1) {
      const key = MASS_SCALED_PROFILE_KEYS[i];
      const current = derived[key];
      if (Number.isFinite(current)) derived[key] = current * load;
    }
  }
  derived.designMass = designMassForHull(shipDef);
  derived.massLoadFactor = load;
  derived.driveAccelMult = drive.accel;
  derived.driveSpeedMult = drive.speed;
  // The travel ceiling is where a fitted drive's speed actually lands, so the screen needs the
  // multiplier that moved IT -- quoting the boost ratio next to a travel number reads as a lie.
  derived.driveTravelMult = mult;
  derived.thrusterTurnMult = thruster.turn;
  derived.thrusterStrafeMult = thruster.strafe;
  derived.thrusterBrakeMult = thruster.brake;
  derived.thrusterId = thruster.id;
  // Infinity is a runtime solver instruction, not authoritative entity state. Keep finite envelope
  // limits in the descriptor; an omitted limit is hydrated back to Infinity by the profile owner.
  if (!Number.isFinite(derived.solverSpeedLimit)) delete derived.solverSpeedLimit;
  return Object.freeze(derived);
}

/** Role lattice owns flight-class identity; fallback keeps legacy string matching. */
function flightClassForShip(shipDef) {
  return flightClassForHull(shipDef);
}

function buildFlightModel({ shipDef, flightClass, totalMass, massRatio, handling, thrust, turnRate, maxSpeed, drag, bankFactor }) {
  const t = FLIGHT_CLASS_TUNING[flightClass] || FLIGHT_CLASS_TUNING.scout;
  const hullInertiaPerMass = hullYawInertiaPerMass(shipDef);
  // Handling still shapes commanded angular acceleration above. Passive contact/impulse inertia
  // comes from the hull's measured planar mass footprint; flightV3 and AI scale their requested
  // angular acceleration by this value before the native body divides torque by its inertia.
  const inertia = Math.max(1, hullInertiaPerMass == null
    ? (totalMass / Math.max(0.3, handling)) * t.inertia
    : totalMass * hullInertiaPerMass * t.inertia);
  const maxYawRate = Math.min(turnRate * PLAYER_TURN_RATE_MULT * t.turn, PLAYER_TURN_RATE_CAP);
  return {
    flightClass,
    mass: totalMass,
    inertia,
    mainAccel: thrust * t.accel,
    reverseAccel: thrust * FLIGHT_TUNING.reverseThrustScale * t.accel,
    strafeAccel: thrust * t.strafe,
    angularAccel: Math.max(5, turnRate * 8.5 * t.turn / Math.sqrt(Math.max(0.4, massRatio))),
    angularBrake: Math.max(12, turnRate * 15 * t.brake / Math.pow(Math.max(0.4, massRatio), 0.25)),
    maxYawRate,
    linearDrag: drag,
    lateralDrag: drag * 0.42,
    assistStrength: t.assist,
    reverseBrake: 2.4 + 0.35 * handling,
    maxSpeed,
    boostMult: FLIGHT_TUNING.boostThrustMult,
    normalMaxSpeedMult: FLIGHT_TUNING.normalMaxSpeedMult,
    boostMaxSpeedMult: FLIGHT_TUNING.boostMaxSpeedMult,
    bankMax: 0.68,
    bankFactor,
    role: shipDef.role || 'ship',
  };
}

/**
 * getDerivedStats(defId, fittings, player) -> full derived stat block (§0.6, §3.4.1).
 * Folds equipped module modifiers over the hull base, applies player.efficiencyMods, and
 * recomputes handling from mass. Starts the ship at FULL hull/shield/cap.
 */
/** Module mass the derived-stat fold adds. Cards print this, not a second copy. */
export function moduleSimMass(def) {
  const mass = Number(def && def.mass);
  return Number.isFinite(mass) ? mass : 0;
}

export function moduleSimPrice(def) {
  const price = Number(def && def.price);
  return Number.isFinite(price) ? price : 0;
}

/** Numbers a hull card is allowed to print. Same function the simulation folds. */
export function catalogHullFacts(defId, fittings = [], player = null) {
  const derived = getDerivedStats(defId, fittings, player);
  const ship = typeof defId === 'string' ? SHIP_BY_ID.get(defId) : defId;
  const weapon = Number.isFinite(derived.weaponDmgMult) ? derived.weaponDmgMult : 1;
  return {
    price: ship && Number.isFinite(ship.price) ? ship.price : 0,
    speed: derived.pilotSpeed,
    mass: derived.operationalMass,
    cargo: derived.cargoCap,
    shield: derived.shieldMax,
    hull: derived.hullMax,
    weapon,
  };
}

export function getDerivedStats(defId, fittings = [], player = null) {
  const key = derivedStatsKey(defId, fittings, player);
  const hit = derivedStatsCache.get(key);
  if (hit) {
    // LRU refresh; the clone keeps the canonical immune to key-rebinding writers (combat).
    derivedStatsCache.delete(key);
    derivedStatsCache.set(key, hit);
    return { ...hit };
  }
  const fresh = computeDerivedStats(defId, fittings, player);
  if (derivedStatsCache.size >= DERIVED_STATS_CACHE_MAX) {
    const oldest = derivedStatsCache.keys().next();
    if (!oldest.done) derivedStatsCache.delete(oldest.value);
  }
  derivedStatsCache.set(key, fresh);
  return { ...fresh };
}

/**
 * INF-097: derived-stat memo. Shipworks re-derives the same hull composition on every
 * refresh/hover, and each full fold walks every fitted module. The cache keys on the EXACT
 * inputs the fold reads (hull, positional fittings, the player fields that alter numbers:
 * efficiency mults/presence, cargo usedMass, identity flags, combat profile). Any change that
 * alters numbers misses the key and recomputes — invalidation is structural, not manual.
 *
 * Contract: the cached canonical is never handed out. Every call returns a fresh TOP-LEVEL
 * clone, because combat rebinds `derived.propulsion` on entity-owned blocks and ship code
 * stores blocks on entities. Nested blocks (propulsion, flightModel, roleIdentity) are shared
 * and must be treated read-only — replace keys, never mutate in place (no such writer exists).
 * LRU-bounded (64) so ghost-hover spam cannot grow it.
 *
 * The key does NOT cover catalog contents (SHIPS / MODULES records): the game treats them as
 * immutable authored data and nothing in src/ writes them. A fixture that patches a catalog
 * record in place (e.g. `MODULES[i].mods.radarRangePct = NaN`) must call
 * resetDerivedStatsCache() after the patch AND after restoring it, or it reads a stale entry.
 */
const DERIVED_STATS_CACHE_MAX = 64;
const derivedStatsCache = new Map();

/** Drop every memoized derived block. Test seam for in-place catalog patches (see above). */
export function resetDerivedStatsCache() {
  derivedStatsCache.clear();
}

function derivedStatsKey(defId, fittings, player) {
  const eff = (player && player.efficiencyMods) || {};
  return JSON.stringify([
    defId ?? null,
    isModelTruthCensusLoaded(),
    Array.isArray(fittings) ? fittings : [],
    player ? {
      s: eff.shieldRegenMult, e: eff.energyRegenMult, c: eff.cargoCapMult,
      h: eff.hiddenCargoPct, k: eff.scannerCloak, ep: player.efficiencyMods != null,
      m: player.cargo && player.cargo.usedMass,
      ip: player.isPlayer, id: player.id, st: player.stats != null, cp: player.combatProfile,
    } : null,
  ]);
}

function computeDerivedStats(defId, fittings = [], player = null) {
  const shipDef = shipDefinitionFor(defId);
  const eff = (player && player.efficiencyMods) || {};
  const miningYieldMult = 1; // not applied to ship stats; mining system reads efficiencyMods itself
  const shieldRegenMult = eff.shieldRegenMult || 1;
  const energyRegenMult = eff.energyRegenMult || 1;
  const cargoCapMult = eff.cargoCapMult || 1;
  const { equipped, slots } = resolveFittings(shipDef, fittings);
  const droneBayCount = droneBayCountForFittings(defId, fittings);

  // (1) additive flats + mass + cargo pct + utility aggregates
  let shieldFlat = 0, shieldRegenFlat = 0, hullFlat = 0, cargoFlat = 0, cargoCapPct = 0;
  let weaponRangePct = 0;
  let weaponDmgPct = 0;
  let weaponProjSpeedPct = 0;
  let radarRangePct = 0;
  let hullRepairOOC = 0;
  // FB-054 — afterburner burn envelope: top-speed gain, burn length, cooldown. Capability
  // ratings like jumpDriveTier/hullRepairOOC — a valid fitted slot is required, max wins.
  // A hull can be born with a burner; a fitted one may outdo it, never shorten it.
  const hullBurn = shipDef.signature || {};
  let boostTopSpeedPct = hullBurn.burnTopSpeedPct || 0, boostDurS = hullBurn.burnDurS || 0, boostCdS = hullBurn.burnCdS || 0;
  // Every hull has its authored T1 drive. Fitted drive modules can only advance that capability;
  // the world owner resolves the canonical jump_tN key against its supported drive table.
  let jumpDriveTier = 1;
  let moduleMass = 0, continuousDrain = 0;
  let tetherSpoolMult = 1, tetherReelRateMult = 1;
  let ramDamageDealtMult = 0;
  let magnetRange = 0;
  let lootMagnetRange = 0;
  let masslineHeadId = null;
  // §7.1 behavior heads: derived id only here — the behavior payload resolves in derivedForOwned
  // where the fitted instance (and its provenance) is reachable; the derived-stats cache key
  // covers defs, not instances.
  let lineHeadId = null, lineHeadTier = 0;
  // TOY CHEST T13: a trophy head's higher break ceiling. Only a module that IS a Massline head can
  // carry it, and heads are mutually exclusive, so this can never raise another head's line.
  let masslineLoadCapacityMult = 1;
  let swingDrive = false;
  let towFlail = false;
  let phaseBlink = false;
  // Hull burst: ONE per hull. The higher rank wins, ties break by kind name, so a hand-edited fit
  // with two burst modules is deterministic instead of slot-ordered.
  let hullBurstKind = shipDef.id === SAUCER_ID ? 'saucer_horizon' : null;
  let hullBurstRank = shipDef.id === SAUCER_ID ? 1 : 0;
  let controlWeaponCount = 0;
  let chaffCount = 0;
  let ecmCount = 0;
  let hiddenCargoPct = Math.max(0, Math.min(1, Number(eff.hiddenCargoPct) || 0));
  let scannerCloak = Math.max(0, Math.min(1, Number(eff.scannerCloak) || 0));
  let damageReductionMult = 1; // multiplicative stacking of hardeners (§ formulas)
  const miningSlotsTotal = slots.reduce((count, slot) => count + (slot.type === 'mining' ? 1 : 0), 0);
  let miningSlotsFilled = 0;
  for (let index = 0, length = equipped.length; index < length; index += 1) {
    const d = equipped[index] || null;
    if (!d) continue;
    moduleMass += moduleSimMass(d);
    continuousDrain += d.energyDraw || 0;
    const mods = d.mods || {};
    shieldFlat += mods.shieldFlat || 0;
    shieldRegenFlat += mods.shieldRegenFlat || 0;
    hullFlat += mods.hullFlat || 0;
    cargoFlat += mods.cargoFlat || 0;
    cargoCapPct += mods.cargoCapPct || 0;
    // Fire-control is an ordinary additive stat modifier, not a capability rating. Only a
    // compatible fitted slot may contribute, so malformed hand-authored arrays cannot grant it.
    const occupiesCompatibleSlot = fits(slots[index], d);
    if (occupiesCompatibleSlot) {
      if (slots[index].type === 'mining') miningSlotsFilled += 1;
      if (slots[index].type === 'weapon' && CONTROL_GUN_TOKEN_RE.test(d.id || '')) {
        controlWeaponCount += 1;
      }
      weaponRangePct = addFinitePositivePct(weaponRangePct, mods.weaponRangePct);
      weaponDmgPct = addFinitePositivePct(weaponDmgPct, mods.weaponDmgPct);
      weaponProjSpeedPct = addFinitePositivePct(weaponProjSpeedPct, mods.weaponProjSpeedPct);
      // Radar is a sensory capability: valid compatible modules select the strongest authored
      // coverage rather than stacking duplicate arrays. Reject a finite-but-unrepresentable value
      // here so it cannot discard an earlier usable range during final scaling.
      if (typeof mods.radarRangePct === 'number'
        && Number.isFinite(mods.radarRangePct)
        && mods.radarRangePct > radarRangePct) {
        const candidateRadarRange = BASE_RADAR_RANGE * (1 + mods.radarRangePct);
        if (Number.isFinite(candidateRadarRange) && candidateRadarRange > 0) {
          radarRangePct = mods.radarRangePct;
        }
      }
      // Drive tier is a capability rating: strongest compatible fitted module wins. Keep the
      // source primitive-only so hand-authored/malformed module records cannot leak NaN, strings,
      // or objects into the world jump state machine.
      if (typeof mods.jumpDriveTier === 'number'
        && Number.isFinite(mods.jumpDriveTier)
        && Number.isInteger(mods.jumpDriveTier)
        && mods.jumpDriveTier > 0) {
        jumpDriveTier = Math.max(jumpDriveTier, mods.jumpDriveTier);
      }
      // Autonomous hull repair is a capability rating. It must come from a valid fitted utility
      // module, and the strongest fitted variant wins instead of stacking repair per slot.
      if (typeof mods.hullRepairOOC === 'number'
        && Number.isFinite(mods.hullRepairOOC)
        && mods.hullRepairOOC > 0) {
        hullRepairOOC = Math.max(hullRepairOOC, mods.hullRepairOOC);
      }
      // FB-054 — the afterburner's three authored numbers are capability ratings the same way:
      // strongest compatible fitted burner wins, never summed across slots.
      if (Number.isFinite(mods.boostTopSpeedPct) && mods.boostTopSpeedPct > 0) {
        boostTopSpeedPct = Math.max(boostTopSpeedPct, mods.boostTopSpeedPct);
      }
      if (Number.isFinite(mods.boostDurS) && mods.boostDurS > 0) {
        boostDurS = Math.max(boostDurS, mods.boostDurS);
      }
      if (Number.isFinite(mods.boostCdS) && mods.boostCdS >= 0) {
        boostCdS = Math.max(boostCdS, mods.boostCdS);
      }
      const countermeasureKind = mods && mods.countermeasure && mods.countermeasure.kind;
      if (countermeasureKind === 'chaff') chaffCount += 1;
      else if (countermeasureKind === 'ecm') ecmCount += 1;
    }
    if (Number.isFinite(mods.tetherSpoolMult) && mods.tetherSpoolMult > 0) {
      tetherSpoolMult = Math.max(tetherSpoolMult, mods.tetherSpoolMult);
    }
    if (Number.isFinite(mods.tetherReelRateMult) && mods.tetherReelRateMult > 0) {
      tetherReelRateMult = Math.max(tetherReelRateMult, mods.tetherReelRateMult);
    }
    if (Number.isFinite(mods.ramDamageDealtMult) && mods.ramDamageDealtMult > 0) {
      ramDamageDealtMult = Math.max(ramDamageDealtMult, mods.ramDamageDealtMult);
    }
    // Tractor magnet radius is a capability rating (max wins) — mining scoop reads derived.magnetRange.
    if (Number.isFinite(mods.magnetRange) && mods.magnetRange > 0) {
      magnetRange = Math.max(magnetRange, mods.magnetRange);
    }
    // Salvage reach is a capability rating (max wins) — lootShards reads derived.lootMagnetRange.
    if (Number.isFinite(mods.lootMagnetRange) && mods.lootMagnetRange > 0) {
      lootMagnetRange = Math.max(lootMagnetRange, mods.lootMagnetRange);
    }
    // Pendulum dash and tow-as-weapon are capability flags: the verb exists or it does not.
    // Malformed/manual data cannot half-grant them — truthy only, and only from a fitted slot
    // the hull actually has (same slot-compat gate the countermeasure kinds use below).
    if (occupiesCompatibleSlot && mods.swingDrive) swingDrive = true;
    if (occupiesCompatibleSlot && mods.towFlail) towFlail = true;
    if (occupiesCompatibleSlot && mods.phaseBlink) phaseBlink = true;
    if (occupiesCompatibleSlot && typeof mods.hullBurst === 'string' && mods.hullBurst) {
      const rank = Number.isFinite(mods.hullBurstRank) && mods.hullBurstRank > 0 ? Math.trunc(mods.hullBurstRank) : 1;
      if (rank > hullBurstRank || (rank === hullBurstRank && mods.hullBurst < hullBurstKind)) {
        hullBurstKind = mods.hullBurst;
        hullBurstRank = rank;
      }
    }
    // Specialized heads are fitted capabilities, not input modes. Live fitting keeps them mutually
    // exclusive; fixed priority makes malformed/manual data deterministic instead of slot-ordered.
    const candidateHeadId = masslineHeadIdForDef(d);
    if (candidateHeadId && Number.isFinite(mods.loadCapacityMult) && mods.loadCapacityMult > 1) {
      masslineLoadCapacityMult = Math.max(masslineLoadCapacityMult, mods.loadCapacityMult);
    }
    if ((MASSLINE_HEAD_PRIORITY[candidateHeadId] || 0) > (MASSLINE_HEAD_PRIORITY[masslineHeadId] || 0)) {
      masslineHeadId = candidateHeadId;
    }
    const candidateLineHeadId = lineHeadIdForDef(d);
    const candidateLineTier = candidateLineHeadId ? lineHeadTierFor(candidateLineHeadId) : 0;
    if (candidateLineTier > lineHeadTier
      || (candidateLineTier === lineHeadTier && candidateLineHeadId && (!lineHeadId || candidateLineHeadId < lineHeadId))) {
      lineHeadId = candidateLineHeadId;
      lineHeadTier = candidateLineTier;
    }
    // Smuggling utilities are capability ratings, not additive economy bonuses. Taking the
    // strongest fitted module prevents stacking the same hidden volume or scan evasion twice.
    if (Number.isFinite(mods.hiddenCargoPct)) {
      hiddenCargoPct = Math.max(hiddenCargoPct, Math.max(0, Math.min(1, mods.hiddenCargoPct)));
    }
    if (Number.isFinite(mods.scannerCloak)) {
      scannerCloak = Math.max(scannerCloak, Math.max(0, Math.min(1, mods.scannerCloak)));
    }
    if (mods.damageReductionPct) damageReductionMult *= (1 - mods.damageReductionPct);
  }

  // (2) mass + handling baseline — role lattice biases operating-mass feel + handling identity.
  // Catalog dry/cargo mass stay truthful; opMassBias only scales the flight massRatio so haulers
  // wallow and scouts stay light without inventing new HP currencies.
  const lattice = getLatticeRow(shipDef.id);
  const biases = roleOperationalBiases(shipDef.id);
  const baseMass = shipDef.mass;
  const cargoMass = Math.max(0, Number(player && player.cargo && player.cargo.usedMass) || 0);
  // Ballast weighs on the Rope and in a crash, and never on the drive: everything about free flight
  // below reads `ratedMass`, what the fit itself loads the hull with.
  const swarmProfile = player && player.combatProfile === 'crucible' ? swarmStarterProfileFor(shipDef.id) : null;
  const ballastMass = swarmProfile ? swarmProfile.ballastT : 0;
  const ratedMass = baseMass + moduleMass + cargoMass;
  const dryMass = baseMass + moduleMass + ballastMass;
  const totalMass = dryMass + cargoMass;
  const feelMass = ratedMass * biases.opMassBias;
  const massRatio = feelMass / Math.max(0.001, baseMass);
  const handling = (shipDef.handling || 1) * biases.handlingBias;
  // Banking: per-hull roll-into-turn aggressiveness. Heavier loads bank less (mass dampens it),
  // so a fully-loaded freighter feels even more ponderous in a turn.
  const bankFactor = (shipDef.bankFactor != null ? shipDef.bankFactor : 0.6) / Math.sqrt(massRatio);

  const speedMass = 2 / (1 + massRatio);     // 1.0 at hull baseline, falls as mass grows
  const turnMass = 1.4 / (0.4 + massRatio);

  // (3) engine-derived movement.
  // The semi-Newtonian model gives steady-state speed = thrust/drag. Previously thrust/drag was
  // ~1/3 of maxSpeed, so ships crept and never reached their own ceiling (felt dead). We now solve
  // thrust from a desired CRUISE velocity so every hull actually reaches a satisfying speed, and
  // pick drag for responsiveness (~1/drag is the accelerate/stop time constant in seconds).
  const engine = pickEngine(equipped) || FALLBACK_ENGINE;
  const eng = engineMods(engine);
  const maxSpeed = eng.topSpeed * SPEED_SCALE * handling * speedMass;   // boost ceiling
  const drag = 1.7 + 0.6 * massRatio;                                   // ~0.4–0.6s time constant
  const cruiseFrac = Math.min(0.85, 0.60 + 0.14 * eng.accelMult);       // 0.72 baseline; better engines cruise faster
  const cruise = maxSpeed * cruiseFrac;
  const thrust = cruise * drag * THRUST_SCALE * biases.thrustBias;      // terminal velocity ≈ cruise
  const turnRate = BASE_TURN * eng.turnMult * handling * turnMass * biases.turnBias;
  // PQ-176.01: the compatibility flight model already carries the DRIVE half -- `maxSpeed` is built
  // from `eng.topSpeed` and `cruiseFrac` from `eng.accelMult` two lines up -- so re-applying the
  // drive multipliers here would count the same engine twice (a Warp Coil would read 1.86x on top
  // of a maxSpeed that is already 130-based). The one half this model never had is the BAY, so the
  // bay is the only thing added: a Vernier Cluster moves the fit screen's agility bar, and the
  // Warp Coil moves its top-speed bar the way it always did.
  const splitThruster = thrusterScaling(shipDef, equipped);
  const legacyTurnRate = turnRate * splitThruster.turn;
  const legacyThrust = thrust;
  const legacyMaxSpeed = maxSpeed;

  // (4) health / energy / cargo — hull/shield stay catalog-truthful (no fake tank currency).
  // Resilient Self-Recharging Shields (docs/GAMEPLAY_QOL_OVERHAUL.md §4):
  // Across all player hulls, shields act as a generous regenerative buffer (3x capacity, 3.5x regen).
  const isPlayerHull = Boolean(player && (player.isPlayer !== false && (player.isPlayer || player.id === 'player' || player.efficiencyMods != null || player.stats != null)));
  const adventureShieldAssist = isPlayerHull && player.combatProfile !== 'crucible';
  const playerShieldMult = adventureShieldAssist ? 3.0 : 1.0;
  const playerShieldRegenMult = adventureShieldAssist ? 3.5 : 1.0;

  const hullMax = shipDef.hull * (swarmProfile ? swarmProfile.hullMult : 1) + hullFlat;
  const shieldMax = (shipDef.shield * (swarmProfile ? swarmProfile.shieldMult : 1) + shieldFlat) * playerShieldMult;
  const shieldRegenRate = ((shipDef.baseShieldRegen * playerShieldRegenMult) + shieldRegenFlat) * shieldRegenMult;
  const capMax = shipDef.energyCap;
  const capRegen = shipDef.energyRegen * energyRegenMult;
  const cargoCap = Math.floor((shipDef.cargo + cargoFlat) * (1 + cargoCapPct) * cargoCapMult);
  const weaponRangeMult = weaponRangePct + 1;
  const weaponDmgMult = (weaponDmgPct + 1) * (swarmProfile ? swarmProfile.weaponDmgMult : 1);
  const weaponProjSpeedMult = weaponProjSpeedPct + 1;
  const radarRangeMult = radarRangePct + 1;
  let maxWeaponRange = 0;
  for (let index = 0; index < equipped.length; index += 1) {
    const def = equipped[index];
    if (!def || def.slotType !== 'weapon' || !fits(slots[index], def)) continue;
    const runtimeRange = fittedWeaponRange(def, weaponRangeMult, weaponProjSpeedMult);
    if (runtimeRange > maxWeaponRange) maxWeaponRange = runtimeRange;
  }
  const rawRadarRange = BASE_RADAR_RANGE * radarRangeMult;
  const radarRange = Number.isFinite(rawRadarRange) && rawRadarRange > 0
    ? rawRadarRange
    : BASE_RADAR_RANGE;

  // (5) boost/dash config (Phase 3). regenRate rides the energy efficiency multiplier so better
  // power systems help boost recharge. A ship with no boost block gets a near-zero pool (can't boost).
  const bdef = shipDef.boost || {};
  // A doubled reservoir should not double the wait between runs. Preserve each hull's authored
  // recovery time by scaling recharge with the larger meter.
  const boostRegen = (bdef.regenRate || 18) * 2 * energyRegenMult;
  const flightClass = flightClassForShip(shipDef);
  const propulsion = buildDerivedPropulsion(shipDef, flightClass, ratedMass, engine, equipped);
  const feel = hullFeelOf(shipDef.id);
  // What a pilot cruises at in this hull. Flight applies the same share live (propulsionCatalog.js).
  const pilotSpeed = (propulsion.combatSpeed || propulsion.maxSpeed || legacyMaxSpeed) * (feel ? feel.cruise : 1);
  const flightModel = buildFlightModel({
    shipDef,
    flightClass,
    totalMass,
    massRatio,
    handling,
    thrust: legacyThrust,
    turnRate: legacyTurnRate,
    maxSpeed: legacyMaxSpeed,
    drag,
    bankFactor,
  });

  const roleIdentity = lattice
    ? {
      shipId: lattice.shipId,
      role: lattice.role,
      roleLabel: lattice.roleLabel,
      flightClass: lattice.flightClass,
      shortWhy: lattice.shortWhy,
      primaryCareers: lattice.primaryCareers,
      upgradeAdjacency: lattice.upgradeAdjacency,
      counterRoles: lattice.counterRoles,
    }
    : null;

  if (shipDef.id === SAUCER_ID) {
    hullBurstKind = 'saucer_horizon'; hullBurstRank = 1;
    lootMagnetRange = Math.max(lootMagnetRange, 300);
  }

  return {
    hull: hullMax, hullMax,
    armorHp: 0, armorMax: 0, armorFlat: 0,
    shield: shieldMax, shieldMax,
    shieldRegenRate, shieldRegenDelay: 3,
    cap: capMax, capMax, capRegen,
    thrust: legacyThrust, turnRate: legacyTurnRate, maxSpeed: legacyMaxSpeed, drag,
    bankFactor,
    flightClass,
    flightModel,
    propulsion,
    pilotSpeed,
    dryMass, ballastMass, cargoMass, operationalMass: totalMass,
    operationalFeelMass: feelMass,
    // PQ-176.00: the hull's drive rating and how much of its authored acceleration this fit keeps.
    // The fit screen reads these to say, in words, what loading the ship costs you.
    designMass: propulsion.designMass,
    massLoadFactor: propulsion.massLoadFactor,
    mass: totalMass, radius: shipDef.collisionRadius || 14,
    tetherSpoolMult, tetherReelRateMult, masslineHeadId, masslineLoadCapacityMult, magnetRange,
    lineHeadId,
    // The hull's one rule (src/data/ships.js): the frozen authored block. Rules read this, never a hull id.
    signature: shipDef.signature || null,
    lootMagnetRange, swingDrive, towFlail, phaseBlink, hullBurstKind, hullBurstRank,
    weaponRangePct,
    weaponDmgPct,
    weaponProjSpeedPct,
    radarRangePct,
    weaponRangeMult,
    weaponDmgMult,
    weaponProjSpeedMult,
    radarRangeMult,
    radarRange,
    jumpDriveTier: `jump_t${jumpDriveTier}`,
    hullRepairOOC,
    droneBayCount,
    cargoCap,
    cargoSlots: slotCountForCargoCap(cargoCap),
    maxWeaponRange,
    controlWeaponCount,
    chaffCount,
    ecmCount,
    miningSlotsFilled,
    miningSlotsTotal,
    boost: {
      max: bdef.max || 0,
      drainRate: bdef.drainRate || 40,
      regenRate: boostRegen,
      dashImpulse: (feel && feel.boostPush) || bdef.dashImpulse || 0,
      dashCooldown: bdef.dashCooldown || 3,
      // FB-054 afterburner envelope (zero without a fitted burner): topSpeedPct scales the boost
      // speed cap while a burn runs, burnDurS bounds one burn, burnCdS gates the next light.
      topSpeedPct: boostTopSpeedPct,
      burnDurS: boostDurS,
      burnCdS: boostCdS,
    },
    // informational extras (read by combat/ui; not part of the flat copy)
    continuousDrain, damageReductionMult, hiddenCargoPct, scannerCloak, ramDamageDealtMult,
    // M5 role lattice identity (recomputed; not serialized)
    roleIdentity,
    roleBiases: biases,
  };
}

/** Resolve equipped weapon modules into the data.weapons[] runtime list (§ shared shape). */
export function buildWeaponList(shipDef, fittings, isPlayer, derivedStats = null, legacyWeaponFallback = true) {
  const { slots, equipped } = resolveFittings(shipDef, fittings);
  const weapons = [];
  for (let i = 0; i < equipped.length; i++) {
    const d = equipped[i];
    if (!d || d.slotType !== 'weapon') continue;
    // An illegal mount (a launcher on a turret ring in a save older than the mount law) fires
    // nothing, the same way it already counts for nothing in getDerivedStats; save:loaded moves it
    // to inventory with its sentence.
    if (!fits(slots[i], d)) continue;
    weapons.push(makeWeaponRuntime(d, slots[i], i, isPlayer, derivedStats));
  }
  // Alien emitters are part of the ship, not inventory. Empty mounts recover their emitter
  // on construction, refit, ship switch and old-save load, without minting sellable copies.
  if (isPlayer && shipDef.id === SAUCER_ID) {
    let ordinal = 0;
    for (const slot of slots) {
      if (slot.type !== 'weapon') continue;
      const def = WEAPON_BY_ID.get(SAUCER_WEAPON_SLOTS[ordinal++]);
      if (!def || weapons.some(w => w.slotIndex === slot.index)) continue;
      const weapon = makeWeaponRuntime(def, { ...slot, facing: 'turret' }, slot.index, true, derivedStats);
      weapon.intrinsic = true;
      weapons.push(weapon);
    }
    return weapons.sort((a, b) => a.slotIndex - b.slotIndex);
  }
  // Legacy player saves before the explicit NEW_GAME weapon may still have no weapon fitted. Prefer
  // a front-facing slot so the fallback starter gun never fires backward or as an unturreted mount.
  if (weapons.length === 0 && isPlayer && legacyWeaponFallback) {
    const wslot = slots.find((s) => s.type === 'weapon' && (s.facing === 'front' || !s.facing))
               || slots.find((s) => s.type === 'weapon');
    const w = WEAPON_BY_ID.get(STARTER_WEAPON_ID);
    if (wslot && w) weapons.push(makeWeaponRuntime(w, wslot, wslot.index, isPlayer, derivedStats));
  }
  return weapons;
}

function makeWeaponRuntime(def, slot, slotIndex, isPlayer = false, derivedStats = null) {
  if (!isPlayer) def = npcWeaponDef(def); // R5 retunes the player's starter only
  // Hardpoint facing (Phase 2): turret/gimbal tracking determines how a gun acquires its aim.
  const tracking = def.tracking || 'fixed';
  const facing = (slot && slot.facing) || 'front';
  const facingAngle = FACING_ANGLE[facing] != null ? FACING_ANGLE[facing] : 0;
  const turretArc = def.turretArcDeg ? def.turretArcDeg * Math.PI / 180 : 0;
  // turret mounts track freely within their arc; fixed mounts gimbal-assist within GIMBAL_ARC;
  // homing weapons lock a target and steer in flight (no gimbal — they fire toward the target).
  const isTurret = facing === 'turret' || tracking === 'auto_turret';
  const isHoming = tracking === 'homing';
  const gimbalArc = def.id === 'wpn_incinerator_m' ? 0 : (isTurret ? (turretArc || Math.PI)
    : (isHoming ? Math.PI : (isPlayer ? PLAYER_GIMBAL_ARC : GIMBAL_ARC_DEFAULT)));
  const muzzleOffset = FACING_OFFSET[facing] || FACING_OFFSET.front;
  // PQ-176.02: an aimed gun on a turret ring aims itself and pays the ring's output margin.
  const mountClass = mountClassOf(def);
  const hardpointClass = hardpointClassOf(slot) || 'fixed';
  const mountOutput = mountOutputFactor(def, slot);
  const fitDmgMult = Number(derivedStats && derivedStats.weaponDmgMult);
  const dmgMult = (Number.isFinite(fitDmgMult) && fitDmgMult > 0 ? fitDmgMult : 1) * mountOutput;
  return {
    slotIndex, defId: def.id, name: def.name, facing, facingAngle, gimbalArc, muzzleOffset,
    mountClass, hardpointClass, mountOutput,
    dmg: scaleWeaponRuntimeStat(def.dmg, dmgMult), rof: def.rof, energyCost: def.energyCost,
    ...(def.splashDmg != null ? {
      splashDmg: scaleWeaponRuntimeStat(def.splashDmg, dmgMult),
    } : {}),
    // Knock pays the mount margin (not the fit's damage multiplier — fire control is a damage stat).
    ...(mountOutput !== 1 && Number.isFinite(Number(def.impulsePerHit)) ? {
      impulsePerHit: scaleWeaponRuntimeStat(def.impulsePerHit, mountOutput),
    } : {}),
    ...(mountOutput !== 1 && Number.isFinite(Number(def.tumbleTorque)) ? {
      tumbleTorque: scaleWeaponRuntimeStat(def.tumbleTorque, mountOutput),
    } : {}),
    heat: def.heatPerShot || def.heatPerSec || 0, heatMax: def.heatMax || 100,
    // Heat dissipation is an NPC law now (player guns carry no heat); the authored rate
    // flows unscaled so enemy vent timing is unchanged.
    heatDissip: def.heatDissip,
    // Wave B accelerators: a PLAYER fit's projectile-speed pct scales the mount's own
    // projSpeed for lead and launch. Ordnance keeps its authored flight,
    // and continuous beams convert half the pct into reach (fittedWeaponRange).
    // NPC mounts keep authored stats.
    projSpeed: isPlayer && Number.isFinite(def.projSpeed) && !usesOrdnance(def)
      ? scaleWeaponRuntimeStat(def.projSpeed, derivedStats && derivedStats.weaponProjSpeedMult)
      : def.projSpeed,
    range: fittedWeaponRange(def, derivedStats?.weaponRangeMult, isPlayer ? derivedStats?.weaponProjSpeedMult : 1),
    spread: def.spreadDeg || 0,
    tracking, lockTimeS: def.lockTimeS || 0,
    damageType: def.damageType, arc: turretArc ? { turret: turretArc } : (gimbalArc ? { gimbal: gimbalArc } : 'fixed'),
    _cooldown: 0, _heat: 0,
  };
}

/** Place each default-fitted module/weapon defId into its first compatible empty slot. */
export function fittingsFromDefaultModules(defId, moduleIds) {
  const shipDef = shipDefinitionFor(defId);
  const slots = buildSlotList(shipDef);
  const fittings = new Array(slots.length).fill(null);
  for (const mid of moduleIds || []) {
    const def = defById(mid);
    if (!def) continue;
    const idx = slots.findIndex((s, i) => fittings[i] == null && fits(s, def));
    if (idx >= 0) fittings[idx] = mid;
  }
  return fittings;
}

function validRareOreChance(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** Resolve the equipped mining laser into data.miningBeam, defaulting the player Kestrel to mk1. */
export function buildMiningBeam(shipDef, fittings, isPlayer) {
  const { slots, equipped } = resolveFittings(shipDef, fittings);
  let mod = null;
  for (let i = 0; i < equipped.length; i++) {
    const d = equipped[i];
    if (d && d.slotType === 'mining' && fits(slots[i], d)) { mod = d; break; }
  }
  let beam = null;
  if (mod) {
    // map the mining module's dps onto the canonical beam tier table (§0.11)
    beam = BEAMS.find((b) => b.dps === mod.dps) || null;
    return {
      tierId: beam ? beam.id : DEFAULT_MINING_BEAM_TIER,
      dps: mod.dps, range: mod.range, directToCargo: !!mod.directToCargo,
      ...(validRareOreChance(mod.rareOreChance) ? { rareOreChance: mod.rareOreChance } : {}),
    };
  }
  if (isPlayer) {
    const b = BEAM_BY_ID.get(DEFAULT_MINING_BEAM_TIER);
    return {
      tierId: DEFAULT_MINING_BEAM_TIER,
      dps: b.dps, range: b.range, directToCargo: false,
    };
  }
  return null;
}

/**
 * makeShipEntitySpec(defId, opts) -> a spawnEntity spec (type:'ship') with the derived stat fields
 * copied onto the top level AND a full data block per the shared shape (§3.4.1).
 */
export function makeShipEntitySpec(defId, { team = 0, factionId = null, fittings = [], appearance = null, livingHull = null, isPlayer = false, player = null, pos = null, rot = 0, ai = null, legacyWeaponFallback = true } = {}) {
  const shipDef = shipDefinitionFor(defId);
  const derived = getDerivedStats(shipDef.id, fittings, player);
  const weapons = buildWeaponList(shipDef, fittings, isPlayer, derived || null, legacyWeaponFallback);
  const miningBeam = buildMiningBeam(shipDef, fittings, isPlayer);

  return {
    type: 'ship', factionId, team, isPlayer: !!isPlayer,
    pos: pos || { x: 0, z: 0 }, rot,
    radius: derived.radius, mass: derived.mass,
    flightClass: derived.flightClass, flightModel: derived.flightModel,
    propulsion: derived.propulsion,
    // flat health/energy/flight fields (flight + physics read these directly) — §shared shape
    hull: derived.hull, hullMax: derived.hullMax,
    armorHp: derived.armorHp, armorMax: derived.armorMax, armorFlat: derived.armorFlat,
    shield: derived.shield, shieldMax: derived.shieldMax,
    shieldRegenRate: derived.shieldRegenRate, shieldRegenDelay: derived.shieldRegenDelay,
    cap: derived.cap, capMax: derived.capMax, capRegen: derived.capRegen,
    thrust: derived.thrust, turnRate: derived.turnRate, maxSpeed: derived.maxSpeed, drag: derived.drag,
    // Phase 3 boost/dash runtime: energy starts full; dashCdT is the current cooldown countdown.
    boost: {
      energy: derived.boost.max, max: derived.boost.max,
      drainRate: derived.boost.drainRate, regenRate: derived.boost.regenRate,
      dashImpulse: derived.boost.dashImpulse, dashCd: derived.boost.dashCooldown, dashCdT: 0,
      topSpeedPct: derived.boost.topSpeedPct,
      burnDurS: derived.boost.burnDurS, burnCdS: derived.boost.burnCdS,
    },
    data: {
      defId: shipDef.id,
      derived,
      weapons,
      miningBeam,
      // Effective loadout (defId | null, parallel to buildSlotList order) for the render track to
      // read tier + place visible props. Current starter weapons are explicit fittings; legacy
      // fallback weapons are still backfilled here so old saves show the barrel they can fire.
      fittings: fittingsForView(shipDef, fittings, weapons),
      appearance: appearance
        ? (shipDef.id === 'ship_kestrel' && !isPlayer
          ? normalizeNonStarterShipAppearance(appearance, shipDef.id)
          : normalizeShipAppearance(appearance, shipDef.id))
        : null,
      // Worker presentation retains spawn data when control moves between existing entities.
      // Record the legacy Kestrel's original personal-mark default on the physical hull.
      ...(shipDef.id === 'ship_kestrel' && !appearance ? { kestrelPersonalMarkAtSpawn: !!isPlayer } : {}),
      livingHull: isPlayer ? normalizeLivingHull(livingHull, 0) : null,
      combat: { targetId: null, lockTarget: null, lockProgress: 0 },
      intent: null,
      ai,
      factionId, team,
      lootTableId: null, bountyCr: 0,
    },
  };
}
