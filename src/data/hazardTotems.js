// HAZARD-TOW-1 — towable hazards ("totems"): bodies with a power around them that the pilot latches
// and tows, so the mayhem follows the line (ledger 26 rows 25-28).
//
// Data only. One row per hazard kind; the sim owner (src/systems/hazardTotems.js) reads the row and
// branches on the row's `effect`, never on the kind's name, so a new kind (a neutron chunk that
// pulls, heat, radiation, a bell that tows a shield bubble) is a new row plus its own effect
// function, not a rewrite. The render modules (src/render/vfx/hazard*.js) read the same row for the look.
//
// Units: WU, seconds, tonnes (the physics owner's mass unit). The Swarm starter (Ricochet Runner, a
// Hornet) is a 36 t body in the live physics owner.

import { SHIP_BY_ID } from './ships.js';
import { SHIELD_PYLON_DEF } from './shieldPylons.js';

/** The entity data tag every hazard body carries (its value is the kind id). */
export const HAZARD_TOTEM_TAG = 'hazardTotem';

/**
 * The Arc Coil — Madame Kiln's forge capacitor. A squat steel drum wound in copper with one
 * blue-white core band. It is real mass on the line, indestructible,
 * and it never hurts the pilot or an ally.
 *
 *   dormant  — nobody holds it: it zaps ONE hostile inside a short reach on a slow clock (a trap and
 *              a landmark, telegraphed by the arcs crawling over its skin).
 *   charged  — the pilot's line is on it (and for `hotS` after letting go): a long reach, a fast
 *              clock, EVERY hostile inside the reach struck at once (up to `strikes`), then up to
 *              `hops` further hostiles by the shared hop rule. The coil trails ~100 WU behind the
 *              ship, so the ring sits over the pack chasing the pilot — that is the point.
 *
 * Damage is per hit, typed 'energy' through combat's damage route (shields, armour and the ion
 * channel all apply). Tuned by measurement on the real route with Swarm-feel specs at waves 1, 6
 * and 12 (test/hazard-tow-1.test.mjs pins it): charged, a Reaver (light raider) dies in 3 hits, a
 * Corsair in 4, a Bruiser in 6 and Swarm fodder in 1; dormant, fodder still dies in one zap. A boss
 * takes `bossShare` of each hit (a Dreadnought would need ~370) and is the chain's last choice.
 * Hitting more bodies at once does not make each body die faster, so the per-body table holds.
 */
export const ARC_COIL = Object.freeze({
  id: 'arc',
  label: 'Arc Coil',
  scanLabel: 'ARC COIL',
  radius: 24,
  // Heavy enough to swing wide but still pullable across the Foundry.
  mass: 36,
  hull: 100000,
  // The look (render reads these; sim never does).
  look: Object.freeze({
    bodyColor: 0x2b3036,
    copperColor: 0xb4693a,
    coreColor: 0x86ccff,
    arcColor: 0xd6f0ff,
    arcGlow: 0x7fc8ff,
    height: 30,
    // The storm a towed coil drags with it (presentation only). Ground strikes are short arcs
    // that jump from the drum to the deck/debris inside the reach ring, so a tow with nothing in
    // reach still reads as mayhem; they are drawn from a hash of the sim tick and the coil id.
    storm: Object.freeze({
      swirlCount: 3,
      groundStrikesPerS: 4.2,
      groundStrikeMinWu: 0.28,
      groundStrikeMaxWu: 0.96,
    }),
  }),
  dormant: Object.freeze({
    reachWu: 120,
    periodS: 1.2,
    damage: 30,
    hops: 0,
    hopRangeWu: 0,
    shoveWuS: 26,
  }),
  charged: Object.freeze({
    // 220 → 280 (HAZARD-TOW-1 continue #2, lead): the coil trails ~100 WU behind the ship and
    // chasers come from behind; the ring must reach them, not just the hull on the nose.
    reachWu: 280,
    periodS: 0.5,
    damage: 110,
    // A discharge strikes every hostile inside the reach at once (up to six bolts), then the
    // chain continues past the ring for up to two paid hops.
    strikes: 6,
    hops: 2,
    hopRangeWu: 170,
    shoveWuS: 46,
  }),
  // A released coil stays charged this long before it goes back to dormant.
  hotS: 2,
  // A boss takes this share of a hit.
  bossShare: 0.35,
  // The chain's shared proc budget. Two hops now cost 4 of the 6; the cap is the shared ceiling,
  // not a per-discharge allowance (the direct strikes inside the ring are the free payload).
  procBudget: 6,
  // While idle (nothing in reach) the coil looks again this often instead of waiting a whole period,
  // so the first zap on a hull that walks in is prompt; after a discharge the period rules.
  idleRecheckS: 0.1,
  // The largest mass a shove pays for: a boss is jolted by the same impulse a heavy is, not launched.
  shoveMassCap: 140,
  // How the hit is typed through combat's damage route.
  damageType: 'energy',
  audio: Object.freeze({
    // The strike itself is the audio owner's coil_strike on hazard:arcDischarge (charged gain
    // 0.55, dormant 0.4 there); the sim publishes the discharge receipt only.
    // A low electrical loop while the coil is on the line (and through its 2 s afterglow).
    humRecipe: 'sfx_hazard_coil_hum',
    humGain: 0.32,
  }),
  // One teaching card, the first time a pilot comes this close (the Swarm teaching lane).
  hint: Object.freeze({
    id: 'swarm:teach:hazard_arc_coil',
    mechanic: 'hazardTow',
    kicker: 'Hazard',
    title: 'Arc Coil',
    line: 'Rope the Arc Coil — tow it through them.',
    nearWu: 400,
  }),
});

// Above the light crate, off the gate's firing lane. From rest the pilot can
// choose either with the pointer. Their own blast reaches them as a shove.
export const FOUNDRY_OPENING_CRUCIBLE = Object.freeze({ x: -132, z: 307 });

/**
 * The Induction Crucible — a refractory pot inside a caged copper induction coil, crowned with a
 * toothed ring. Heat carried on the Line: a slow scorch pulse at rest, a short-lived sampled wake
 * when towed. The coil's neon climbs its turns in escapement steps and the crown's ticks step round
 * like a chronometer. Cracking the shell vents the melt and fills the crown toward rupture.
 */
export const INDUCTION_CRUCIBLE = Object.freeze({
  id: 'fire',
  effect: 'burning',
  label: 'Induction Crucible',
  scanLabel: 'INDUCTION CRUCIBLE',
  radius: 24,
  mass: SHIP_BY_ID.get('ship_kestrel').mass * 1.5,
  hull: ARC_COIL.hull,
  // The look (render reads these; sim never does). The body shares the Arc Coil's steel and copper.
  look: Object.freeze({
    bodyColor: 0x2b3036,
    copperColor: 0xb4693a,
    neonColor: 0xff5c1c,
    hotColor: 0xffd7a6,
    // The neon inlay on the coil's copper turns, bottom to top (body-local WU on the upright seat;
    // tools/blender/forge/ships/induction_crucible.py winds the turns at these heights).
    coilTurnY: Object.freeze([-12.6, -6.9, -1.2, 4.5]),
    coilTurnR: 21.1,
    // The dial on the crown ring's top face and the escapement's step rate, at rest and on the Line.
    crownTicks: 24,
    crownTickR: 20.1,
    crownY: 12.0,
    stepHz: Object.freeze({ dormant: 2.5, charged: 9 }),
    // The melt inside the mouth collar.
    meltR: 13.4,
    meltY: 9.6,
  }),
  dormant: Object.freeze({ reachWu: 90, periodTicks: 120 }),
  charged: Object.freeze({
    reachWu: 40,
    sampleTicks: 6,
    pointLimit: 15,
    pointLifetimeTicks: 90,
    targetCooldownTicks: 30,
  }),
  // One status-paint action pays the shared ledger; its recipients are direct payload, as the
  // coil's in-ring strikes are. The pulse therefore reaches every eligible hostile in its radius.
  procBudget: ARC_COIL.procBudget,
});

export const GRAVITY_CORE = Object.freeze({
  id: 'gravity', effect: 'pull', label: 'Gravity Core', scanLabel: 'GRAVITY CORE',
  radius: 20, mass: 90, hull: 100000, hotS: 2, shoveMassCap: 140,
  // Loose hulls inside the inner field fall onto the ball. One core's worth of ships fills the well.
  gather: Object.freeze({ reachWu: 160, acceleration: 320, speed: 180, pullBonus: 0.5 }),
  // crowd: the same pull as light ships feel it, a lasting well that drags on them. On the line it holds them.
  dormant: Object.freeze({ reachWu: 160, acceleration: 40, crowd: Object.freeze({ pull: 40, pow: 1, damp: 0 }) }),
  charged: Object.freeze({ reachWu: 300, acceleration: 120, damageRadius: 40, hullSharePerS: 0.08,
    crowd: Object.freeze({ pull: 240, pow: 1.3, damp: 4 }) }),
  damageType: 'energy', audio: ARC_COIL.audio,
  hint: Object.freeze({ id: 'swarm:teach:hazard_gravity_core', mechanic: 'hazardTow',
    kicker: 'Hazard', title: 'Gravity Core', line: 'Tow it past wrecks. Throw the whole ball.', nearWu: 400 }),
});

/** Only seated wrecks feed the field. The haul uses the same ships' living mass for its impacts. */
export function gravityLoad(haul) {
  let mass = 0;
  if (haul) for (const ship of haul.ships) mass += ship.mass;
  return Math.min(1, mass / GRAVITY_CORE.mass);
}

export const HEAT_CORE = Object.freeze({
  id: 'heat', effect: 'hot_bubble', label: 'Heat Core', scanLabel: 'HEAT CORE',
  radius: 12, mass: 70, hull: 100000, hotS: 2,
  dormant: Object.freeze({ reachWu: 90 }), charged: Object.freeze({ reachWu: 220 }),
  hint: Object.freeze({ id: 'swarm:teach:hazard_heat_core', mechanic: 'hazardTow',
    kicker: 'Hazard', title: 'Heat Core', line: 'Rope the Heat Core. Cold packs shatter on it.', nearWu: 400 }),
});

/**
 * The Radiation Source — a spent reactor fuel assembly standing open in its cask. A field, not a
 * strike: on each tick every hull inside the reach takes one dose that falls off toward the edge.
 *   dormant  — hostiles only, a short reach on a slow clock: a trap and a landmark.
 *   charged  — the pilot's line is on it (and for `hotS` after letting go): a long reach, a fast
 *              clock, and THE SAME DOSE LANDS ON THE CARRIER. That honest price is the whole idea:
 *              tow it into a crowd, drop it, leave.
 * The field ticks whether or not anybody stands in it, so its pulse is a steady heartbeat that
 * shows where it reaches. Damage is per tick, typed 'energy' through combat's damage route
 * (shields, armour and the ion channel all apply), credited to the carrier while it is carried and
 * to the source itself when it stands alone. A boss takes `bossShare` of each dose.
 */
export const RADIATION_SOURCE = Object.freeze({
  id: 'radiation', effect: 'dose', label: 'Radiation Source', scanLabel: 'RADIATION SOURCE',
  radius: 16, mass: 54, hull: 100000, hotS: 2, bossShare: 0.35,
  dormant: Object.freeze({ reachWu: 120, periodS: 1.5, damage: 10, edgeShare: 0.4 }),
  charged: Object.freeze({ reachWu: 240, periodS: 0.5, damage: 16, edgeShare: 0.35 }),
  // How long a pulse takes to cross the reach, as a share of the tick's period (the look reads it).
  pulseShare: 0.9,
  damageType: 'energy',
  // The look (render reads these; sim never does).
  look: Object.freeze({
    bodyColor: 0x262b30,
    trimColor: 0x8f9499,
    caskColor: 0x1a1e22,
    rodColor: 0x3d444b,
    glowColor: 0xa9ea48,
    glowCoreColor: 0xf0ffd6,
    hazardColor: 0xd8b01f,
  }),
  hint: Object.freeze({ id: 'swarm:teach:hazard_radiation_source', mechanic: 'hazardTow',
    kicker: 'Hazard', title: 'Radiation Source', line: 'Rope the Radiation Source. Drop it in a crowd and leave: it doses you too.',
    nearWu: 400 }),
});

/**
 * The Shield Bell — a towable bell that holds a relation-selective bubble over everything inside it.
 * A hazard totem that is not a trap: it is the linked pylon wall (src/data/shieldPylons.js) rolled
 * into a disc. ONE shield rule: `shield.rule` names the pylon's, so whatever a pylon pair stops the
 * bubble stops (hostile rounds, beams, blasts, chain hops, hostile hulls and loose debris) and
 * whatever passes a pylon passes the bell (the pilot, allies, neutrals, force fields). Every stopped
 * contact pays the pylon's own price out of the pylon's own kind of pool (`shield.pool`): a wide
 * bubble is a thin bubble (capacity trades against its diameter as a wall's does against its span),
 * it strains, overloads offline and recovers on the pylon's clock.
 *   dormant  — nobody holds it: a pocket around the dropped bell.
 *   charged  — the pilot's line is on it (and for `hotS` after letting go): a wide bubble towed
 *              through the fight. Defence becomes a place you tow.
 * The bell body itself is real mass on the line, indestructible, and never hurts anyone.
 */
export const SHIELD_BELL = Object.freeze({
  id: 'shield_bell', effect: 'shield_bubble', label: 'Shield Bell', scanLabel: 'SHIELD BELL',
  radius: 18, mass: 64, hull: 100000, hotS: 2,
  shield: Object.freeze({ rule: 'pylon', pool: SHIELD_PYLON_DEF }),
  dormant: Object.freeze({ reachWu: 70 }),
  charged: Object.freeze({ reachWu: 120 }),
  // The look (render reads these; sim never does).
  look: Object.freeze({
    bodyColor: 0x262b31,
    trimColor: 0x9aa3ad,
    bellColor: 0x1a1f25,
    clapperColor: 0x6b7480,
    sheetColor: 0x7fdcff,
    sheetCoreColor: 0xeaffff,
  }),
  hint: Object.freeze({ id: 'swarm:teach:hazard_shield_bell', mechanic: 'hazardTow',
    kicker: 'Hazard', title: 'Shield Bell', line: 'Reel it close until the blue guards meet. Fire through them.',
    nearWu: 400 }),
});

export const HAZARD_TOTEM_KINDS = Object.freeze({
  arc: ARC_COIL, fire: INDUCTION_CRUCIBLE, gravity: GRAVITY_CORE, heat: HEAT_CORE, radiation: RADIATION_SOURCE,
  shield_bell: SHIELD_BELL,
});

// Unordered pairs share one effect regardless of which body the pilot tows.
export const HAZARD_TOTEM_COMBOS = Object.freeze([
  Object.freeze({ kinds: Object.freeze(['radiation', 'shield_bell']), name: 'Sterile Burn', joinR: 144, periodS: 1.5, damage: 48 }),
  Object.freeze({ kinds: Object.freeze(['arc', 'shield_bell']), name: 'Storm Bubble', joinR: 144, periodS: 1.5, damage: 110 }),
]);

export function comboForPair(a, b) {
  return HAZARD_TOTEM_COMBOS.find((row) => (row.kinds[0] === a && row.kinds[1] === b)
    || (row.kinds[0] === b && row.kinds[1] === a)) || null;
}

export function hazardTotemKind(kindId) {
  return (typeof kindId === 'string' && HAZARD_TOTEM_KINDS[kindId]) || null;
}

/**
 * Where the Foundry's coils stand, in hall-local WU (src/data/foundryHall.js frame: +x is screen
 * LEFT, +z is screen UP). One is in sight of the start pocket (0, 260): screen-left and up of the
 * pilot behind the start ingots, clear of the Crate spots, the taps, the hearth and the optic fuse
 * berth, so it is in the first frame after the gatehouse. It arrives in round 6 (fromRound):
 * in rounds 1-5 its arcs melt a hauled swarm before a new pilot learns the haul.
 * fh2-x-billet-one-blow: it stands off the
 * bridge crane's whole trolley line (x 150, from the drop at z 280 to the hoist house), more than a
 * billet's and a coil's radius clear on the side away from the start pocket, so a billet snatched off
 * the clamp never rides the coil and the crane never drops onto it. (The old spot, 180 320, sat on the
 * start ingots, and the clear-spot walk put the coil on the drop.) Two stand on the open wing floors
 * at the middle partition gaps, where packs pour through from the wing doors.
 */
export const FOUNDRY_HAZARD_SPOTS = Object.freeze([
  Object.freeze({ id: 'arc_start', kind: 'arc', x: 300, z: 440, fromRound: 6 }),
  Object.freeze({ id: 'arc_wing_west', kind: 'arc', x: -1525, z: -60 }),
  Object.freeze({ id: 'arc_wing_east', kind: 'arc', x: 1525, z: -60 }),
  Object.freeze({ id: 'fire_wing_west', kind: 'fire', x: -1365, z: -60 }),
  // Flank the starting pocket. The rear attack brings a short protective
  // tow into play. The next pack gives the pilot a use for the wreckage.
  Object.freeze({ id: 'bell_apron', kind: 'shield_bell', x: 52, z: 176, fromRound: 2 }),
  Object.freeze({ id: 'gravity_apron', kind: 'gravity', x: 80, z: 329, fromRound: 3 }),
]);

export const HAZARD_SPOTS_BY_ARENA = Object.freeze({
  helios_core: FOUNDRY_HAZARD_SPOTS,
  cryo_drift: Object.freeze([Object.freeze({ id: 'heat_manifold', kind: 'heat', propRole: 'heat' })]),
  lagrange_crucible: Object.freeze([
    Object.freeze({ id: 'gravity_start', kind: 'gravity', x: 150, z: 60 }),
    Object.freeze({ id: 'arc_south', kind: 'arc', x: 450, z: 260 }),
    // North of the start pocket, off the crossing lane's mouth: a field-free stand a pilot
    // flies toward and meets (446 WU from the start, so its card waits for the approach).
    Object.freeze({ id: 'radiation_north', kind: 'radiation', x: 10, z: -220 }),
    // South-west of the start pocket, past the cove and the south wall gun's lane.
    Object.freeze({ id: 'shield_bell_south', kind: 'shield_bell', x: -100, z: 640 }),
  ]),
});

// Site-local placement, clear of the Forge yard's approach lane.
export const HAZARD_SPOTS_BY_SITE = Object.freeze({
  zone_vesta_forge: Object.freeze([Object.freeze({ id: 'arc_yard', kind: 'arc', x: 220, z: 100 })]),
});
