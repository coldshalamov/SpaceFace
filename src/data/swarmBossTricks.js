// SWARM-BOSSES-1 — the five late champions' authored tricks.
//
// Doc 12 gives each boss ONE trick with a physical answer. The rotation row names the champion
// and its score; this table is the trick half: the words, the tuning, and the pure geometry the
// sim system (src/systems/swarmBossTricks.js) applies. Nothing here writes state.
//
// The five, in the Pit's own order:
//   10 Corsair Wing      five ships, one mind          tie two, or throw a body through them
//   15 Mirrorjaw Foreman copies the last gun that hit  it cannot copy a rock
//   20 The Yardmaster    the crane controls the freight it cannot take a container at speed
//   25 The Anvil         too heavy to move             move everything else into it
//   30 The Forge Regent  three stages                   keep things off the belt; crack the crown
//
// Rounds 1-9 are not represented: their golden is byte-frozen (test/swarm-course-golden.test.mjs).

import { WEAPONS } from './weapons.js';

export const SWARM_BOSS_TRICK_VERSION = 1;

// ---- round 10 · Corsair Wing ----------------------------------------------------------------

/** Wing spacing the squad keeps while the formation holds, in world units. */
export const CORSAIR_WING_SPACING_WU = 60;
/** A broken wing stays broken for this long before it re-forms (sim ticks). */
export const CORSAIR_WING_BREAK_TICKS = 240;
/** A wing that was never physically broken still re-forms on this cadence (sim ticks). */
export const CORSAIR_WING_REFORM_TICKS = 480;
/** The first parallel pass after a scatter commits to the old five places, even if a ship is gone. */
export const CORSAIR_WING_LINEUP_TICKS = 75;
export const CORSAIR_WING_VOLLEY_TICKS = 48;
export const CORSAIR_WING_SLOT_TOLERANCE = 17;
/** Heavy chunks one downed raider leaves — hand-sized ammunition, not confetti. */
export const CORSAIR_WING_CHUNKS_PER_DEATH = 2;
export const CORSAIR_WING_CHUNK_MASS_T = Object.freeze([90, 140]);
export const CORSAIR_WING_CHUNK_RADIUS_WU = Object.freeze([14, 18]);
/** An impact with a body moving at least this fast scatters the wing (world units/s). */
export const CORSAIR_WING_SCATTER_SPEED_WU_S = 80;

// ---- round 15 · Mirrorjaw Foreman -----------------------------------------------------------

/** The score beat that fires the copied gun back. */
export const MIRROR_ECHO_BEAT_ID = 'mirror_echo';
/** The "1-s gun burst" the physical answer is measured against. */
export const MIRROR_ECHO_BURST_SECONDS = 1;
/** A thrown body hurts the Foreman this many times more than a collision ordinarily would. */
export const MIRRORJAW_COLLISION_MULT = 3;
/** Fallback when nothing has been copied yet — a plain kinetic knock, never a silent beat. */
export const MIRROR_ECHO_FALLBACK = Object.freeze({ damage: 10, damageType: 'kinetic' });

// ---- round 20 · The Yardmaster --------------------------------------------------------------

/** A container (or cut-loose box) must arrive at least this fast to derail the crane. */
export const YARDMASTER_CONTAINER_SPEED_WU_S = 90;
/** The derail stagger — exactly three seconds on the fixed clock. */
export const YARDMASTER_STAGGER_TICKS = 180;
/** The core opening the stagger buys (the same window the weak-spot multiplier reads). */
export const YARDMASTER_CORE_MULT = 2;

// ---- round 25 · The Anvil -------------------------------------------------------------------

/**
 * Thrown-body momentum -> hull damage. Momentum is mass (t) x closing speed (WU/s), so a
 * 40 t rock at 300 WU/s deals 40 x 300 x 0.0085 = 102 on a 1,200 hull — 8.5 %, over the
 * authored 8 % bar. Guns are the other half: ANVIL_GUN_DAMAGE_MULT turns a Wasp's burst into
 * 8 % of its own damage on the Anvil.
 */
export const ANVIL_MOMENTUM_DAMAGE_SCALE = 0.0085;
export const ANVIL_MOMENTUM_CAP_FRACTION = 0.25;
export const ANVIL_GUN_DAMAGE_MULT = 0.08;
/** One contact pays once; a pair of bodies cannot farm the same touch for ticks. */
export const ANVIL_CONTACT_REPEAT_TICKS = 12;

// ---- round 30 · The Forge Regent ------------------------------------------------------------

/** The two authored stage doors, as a fraction of hull. */
export const REGENT_STAGE2_HULL = 0.66;
export const REGENT_STAGE3_HULL = 0.33;
/** Stage 1 — bodies within this radius are dragged toward the furnace mouth. */
export const REGENT_DRAG_RADIUS_WU = 300;
// Enough to bring a resting wreck 160 units out to the lip during the 2.2 s tell.
export const REGENT_DRAG_ACCEL_WU_S2 = 75;
export const REGENT_DRAG_INTERVAL_TICKS = 12;
/** Stage 3 — the crown overheats on this cadence and the crack opens for four seconds. */
export const REGENT_CRACK_TICKS = 240;
export const REGENT_CRACK_PERIOD_TICKS = 420;
export const REGENT_FIRST_CRACK_DELAY_TICKS = 90;
export const REGENT_WEAK_SPOT_MULT = 2;
// Returning 95 tonnes at launch speed cracks a fresh final act, while a
// nudge or a newly ejected plate cannot hurt the Regent on its own.
export const REGENT_RETURN_MIN_SPEED = 55;
export const REGENT_RETURN_FULL_SPEED = 145;
export const REGENT_RETURN_HULL_FRACTION = 0.48;

// ---- the five, by rotation row id -----------------------------------------------------------

/**
 * `kilnLine` is Madame Kiln's one line at the boss card. Every line is eight words or fewer and
 * marked `// DRAFT copy` — the lead rewrites them; the trick text itself is final.
 */
export const SWARM_BOSS_TRICKS = Object.freeze({
  corsair_wing: Object.freeze({
    version: SWARM_BOSS_TRICK_VERSION,
    id: 'corsair_wing',
    wave: 10,
    label: 'Corsair Wing',
    kind: 'formation',
    enemyIds: Object.freeze(['corsair_raider']),
    squadId: 'swarm:boss:corsair_wing',
    // DRAFT copy
    kilnLine: 'Five of them. One mind. How dull.',
    breakLine: 'Five minds. Now none.',
    line: 'Tie two together, or put a body through the formation.',
  }),
  mirrorjaw_foreman: Object.freeze({
    version: SWARM_BOSS_TRICK_VERSION,
    id: 'mirrorjaw_foreman',
    wave: 15,
    label: 'Mirrorjaw Foreman',
    kind: 'mirror',
    enemyIds: Object.freeze(['mirrorjaw_foreman']),
    // DRAFT copy
    kilnLine: 'It copies your gun. Throw a rock.',
    line: 'It cannot copy a rock. The prow reflects; the stern does not.',
  }),
  yardmaster: Object.freeze({
    version: SWARM_BOSS_TRICK_VERSION,
    id: 'yardmaster',
    wave: 20,
    label: 'The Yardmaster',
    kind: 'crane',
    enemyIds: Object.freeze(['yardmaster']),
    // DRAFT copy
    kilnLine: 'My crane. My freight. My room.',
    line: 'The crane owns the lanes. A container at speed owns the crane.',
  }),
  the_anvil: Object.freeze({
    version: SWARM_BOSS_TRICK_VERSION,
    id: 'the_anvil',
    wave: 25,
    label: 'The Anvil',
    kind: 'anvil',
    enemyIds: Object.freeze(['the_anvil']),
    // DRAFT copy
    kilnLine: 'Heavy, darling. Throw the whole room.',
    line: 'Guns barely scratch it. Everything else in the room is ammunition.',
  }),
  forge_regent: Object.freeze({
    version: SWARM_BOSS_TRICK_VERSION,
    id: 'forge_regent',
    wave: 30,
    label: 'Forge Regent',
    kind: 'regent',
    enemyIds: Object.freeze(['forge_regent']),
    // DRAFT copy
    kilnLine: 'Feed the furnace. Then feed it slag.',
    line: 'Stage one feeds the room in; stage two pours it back; stage three walks out.',
  }),
});

/** The authored trick for a rotation row id, or null (the Iron Maw and every capital with no trick). */
export function swarmBossTrickFor(bossId) {
  return typeof bossId === 'string' && Object.hasOwn(SWARM_BOSS_TRICKS, bossId)
    ? SWARM_BOSS_TRICKS[bossId] : null;
}

/** Kiln's boss-card line for a round, or null when the round is not one of the five tricks. */
export function swarmBossKilnLineFor(wave) {
  if (wave === 5) return 'Feed the Maw its own room.';
  for (const trick of Object.values(SWARM_BOSS_TRICKS)) {
    if (trick.wave === wave) return trick.kilnLine;
  }
  return null;
}

// ---- pure geometry / arithmetic -------------------------------------------------------------

/**
 * The wing's five slots on a circle whose adjacent spacing is exactly `spacingWu`. PURE.
 * A five-slot ring at 60 WU spacing is the "five as one" shape: every member's nearest
 * neighbour is one spacing away, which is what the formation law measures.
 */
export function corsairFormationSlots(count = 5, spacingWu = CORSAIR_WING_SPACING_WU) {
  const n = Math.max(2, Math.trunc(Number(count) || 5));
  const spacing = Math.max(1, Number(spacingWu) || CORSAIR_WING_SPACING_WU);
  const radius = spacing / (2 * Math.sin(Math.PI / n));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2;
    out.push({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
  }
  return out;
}

/** Nearest-neighbour distance in a slot set. PURE; Infinity for fewer than two slots. */
export function nearestSlotSpacing(slots) {
  let best = Infinity;
  const list = Array.isArray(slots) ? slots : [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const d = Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * What one second of a gun's fire is worth, from the weapon's own authored numbers. PURE.
 * The Mirrorjaw test compares a thrown body against this; the echo fires the same burst back.
 */
export function weaponBurst(weaponId, seconds = MIRROR_ECHO_BURST_SECONDS) {
  const def = WEAPONS.find((weapon) => weapon && weapon.id === weaponId) || null;
  if (!def) return null;
  const window = Math.max(0, Number(seconds) || 0);
  // Burst guns author dmg x rof; a continuous beam authors dps with rof 0, so its second
  // of fire is its dps. Never let a real gun copy for zero.
  const authored = Math.max(0, Number(def.dmg) || 0) * Math.max(0, Number(def.rof) || 0);
  const perSecond = authored > 0 ? authored : Math.max(0, Number(def.dps) || 0);
  const damage = perSecond * window;
  return {
    weaponId: def.id,
    name: typeof def.name === 'string' ? def.name : def.id,
    damage,
    damageType: typeof def.damageType === 'string' ? def.damageType : 'kinetic',
  };
}

/** A thrown body's momentum damage on the Anvil: mass (t) x closing speed (WU/s) x scale. PURE. */
export function anvilThrownDamage({ massT = 0, speedWu = 0, hullMax = 0 } = {}) {
  const mass = Math.max(0, Number(massT) || 0);
  const speed = Math.max(0, Number(speedWu) || 0);
  const hull = Math.max(1, Number(hullMax) || 1);
  const raw = mass * speed * ANVIL_MOMENTUM_DAMAGE_SCALE;
  return Math.min(hull * ANVIL_MOMENTUM_CAP_FRACTION, raw);
}

/** The stagger a container impact buys: three seconds at/above the authored speed, else none. */
export function yardmasterStaggerTicks(speedWu) {
  const speed = Number(speedWu) || 0;
  return speed >= YARDMASTER_CONTAINER_SPEED_WU_S ? YARDMASTER_STAGGER_TICKS : 0;
}

/** The Regent's stage from its hull fraction. PURE: <= 33 % is III, <= 66 % is II. */
export function regentStageFor(hullFraction) {
  const fraction = Number.isFinite(hullFraction) ? hullFraction : 1;
  if (fraction <= REGENT_STAGE3_HULL) return 3;
  if (fraction <= REGENT_STAGE2_HULL) return 2;
  return 1;
}

/**
 * The impulse one drag tick lays on a body. PURE: points from the body at the furnace mouth,
 * scaled by the body's own mass so every body falls at the same authored acceleration.
 * `dt` is seconds; the caller applies it every REGENT_DRAG_INTERVAL_TICKS.
 */
export function regentDragImpulse(body, mouth, dt = REGENT_DRAG_INTERVAL_TICKS / 60) {
  if (!body || !body.pos || !mouth) return null;
  const dx = (Number(mouth.x) || 0) - (Number(body.pos.x) || 0);
  const dz = (Number(mouth.z) || 0) - (Number(body.pos.z) || 0);
  const distance = Math.hypot(dx, dz);
  if (!(distance > 1) || distance > REGENT_DRAG_RADIUS_WU) return null;
  const mass = Math.max(1, Number(body.mass) || Number(body.physicsBody && body.physicsBody.mass) || 1);
  const dv = REGENT_DRAG_ACCEL_WU_S2 * Math.max(0, Number(dt) || 0);
  return { x: (dx / distance) * mass * dv, z: (dz / distance) * mass * dv, distance };
}
