// SWARM S7 — the character sheet as data. One row per ship archetype plus a thin surface for
// the Brood families (their full bodies already live in swarmBrood.js — this sheet names what
// the player should see: silhouette, hue, and the one tell). Lane S renders from this file;
// task 2 applies the size/speed/mass/protection overrides at materialization through the S1
// profile, so Adventure defs stay byte-identical.
//
// Row contract:
//   enemyId     — the SWARM_ROSTER id the wave owner fields
//   (no debut wave: the course cast is the one debut clock — swarmCastDebutWaveFor in swarmMode.js)
//   tier        — 'fodder' | 'light' | 'medium' | 'heavy'; heavy ⇒ mass >= HEAVY_AS_TERRAIN_MASS
//                 (the materialisation/protection band: hull-only fodder, shield supports)
//   dodgeTier   — the thrown-body table from design/overhaul/03_COMBAT.md §9. It is deliberately
//                 its own field: the sheet's materialisation band and the combat tier disagree on
//                 five authored hulls (Corsair/Reaver light, Zealot/Lancer/Anchor medium), and
//                 changing `tier` would also move mass, protection, and the fodder feel profile.
//   silhouette  — the shape key Lane S maps to geometry; two ships may share a silhouette key
//                 only if their hue differs (the sheet test pins hue+silhouette uniqueness)
//   scale       — draw-scale multiplier (collision radius is authoritative and never moves)
//   hue         — the emissive accent colour, in the hostile warm family (ghost excepted: it
//                 shimmers cold on purpose); hue goes on accents/engines, never a mesh tint
//   radius/mass/speed — the intended body numbers; materialization overrides the authored def
//   protection  — AUDIT C4: fodder 'hull' only; elites add 'armor'; supports add 'shield'.
//                 A listed layer must be VISIBLE (plating, a bubble) or it does not belong
//   abilityId   — the one thing it does, routed through an existing owner (doctrine, field,
//                 mine, tether, shield) — never a new combat system; null = plain fodder
//   tellId      — the in-world tell Lane S draws (>= 0.6 s before the ability lands); null is
//                 legal only on fodder rows, whose chip fire is under the floor by design
//   counter     — the exploit, one line, for callouts and the bestiary
//   counterLead — optional {stem, foundryHazard}: the counter's closing clause names a Foundry-only
//                 machine; off the Foundry the retry card swaps in the room's own hazard

export const SWARM_PROTECTION_LAYERS = Object.freeze(['hull', 'armor', 'shield']);

// The Bruiser's counter ends on a Foundry machine. Its stem is kept apart so a room without that
// machine can finish the line with its own hazard (swarmTeaching.swarmRetryCounterLine).
const BRUISER_COUNTER_STEM = 'Sidestep the charge and let it ram its pack';

export const SWARM_CHARACTER_SHEET = Object.freeze([
  Object.freeze({
    enemyId: 'wasp_swarmer', name: 'Wasp Swarmer', tier: 'fodder', dodgeTier: 'fodder',
    silhouette: 'dart_swarm', scale: 1.0, hue: 0xffb42a,
    radius: 12, mass: 16, speed: 120,
    protection: Object.freeze(['hull']),
    abilityId: 'pack_strafe', tellId: null,
    counter: 'Swing one through its pack — the little ones are ammunition.',
  }),
  Object.freeze({
    enemyId: 'reaver_pirate', name: 'Reaver Pirate', tier: 'medium', dodgeTier: 'light',
    silhouette: 'wedge', scale: 1.15, hue: 0xff3524,
    radius: 18, mass: 60, speed: 110,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'pack_call', tellId: 'pack_call',
    counter: 'Kill the caller — its Wasps scatter when it dies.',
  }),
  Object.freeze({
    enemyId: 'choir_zealot', name: 'Choir Zealot', tier: 'fodder', dodgeTier: 'medium',
    silhouette: 'bell', scale: 1.1, hue: 0xff3fd4,
    radius: 12, mass: 17, speed: 95,
    protection: Object.freeze(['hull']),
    abilityId: 'ward_screen', tellId: 'screen_flare',
    counter: 'Shove it off its post — pull the guard off its charge first.',
  }),
  Object.freeze({
    enemyId: 'detonator_dart', name: 'Detonator Dart', tier: 'fodder', dodgeTier: 'fodder',
    silhouette: 'spike', scale: 0.8, hue: 0xfff3e0,
    radius: 8, mass: 20, speed: 140,
    protection: Object.freeze(['hull']),
    abilityId: 'detonate_ram', tellId: 'fuse_brighten',
    counter: 'Swing it lit into the pack — or shove it home to blow.',
  }),
  Object.freeze({
    enemyId: 'mine_layer_jackal', name: 'Mine-Layer Jackal', tier: 'medium', dodgeTier: 'medium',
    silhouette: 'squat', scale: 1.2, hue: 0xff7c1e,
    radius: 18, mass: 58, speed: 85,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'mine_wake', tellId: 'mine_blink',
    counter: 'Pull its mines into the pack — turn its own wake on it.',
  }),
  Object.freeze({
    enemyId: 'load_tug', name: 'Tug', tier: 'light', dodgeTier: 'medium',
    silhouette: 'plow', scale: 1.2, hue: 0xe8c46a,
    radius: 16, mass: 40, speed: 90,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'push_barge', tellId: 'load_draw',
    counter: 'Rope what it pushes — it lets go, and the load is yours to throw back.',
  }),
  Object.freeze({
    enemyId: 'lancer_sniper', name: 'Lancer Sniper', tier: 'light', dodgeTier: 'medium',
    silhouette: 'needle', scale: 1.3, hue: 0xff5c33,
    radius: 14, mass: 24, speed: 60,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'rail_charge', tellId: 'aim_beam',
    counter: 'Pin it during the charge — the shot goes wide.',
  }),
  Object.freeze({
    enemyId: 'picket', name: 'Picket', tier: 'light', dodgeTier: 'light',
    silhouette: 'missile_rack', scale: 1.15, hue: 0xc06bff,
    radius: 15, mass: 30, speed: 55,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'seeker_pair', tellId: 'rack_open',
    counter: 'Shoot its missiles, Shove them back or hit the rack from behind.',
  }),
  Object.freeze({
    enemyId: 'warden_escort', name: 'Warden Escort', tier: 'medium', dodgeTier: 'medium',
    silhouette: 'bulwark', scale: 1.35, hue: 0xffa53a,
    radius: 21, mass: 96, speed: 65,
    protection: Object.freeze(['hull', 'shield']),
    abilityId: 'guard_link', tellId: 'ward_link',
    counter: 'Shove it out of link range — the link drops.',
  }),
  Object.freeze({
    enemyId: 'corsair_raider', name: 'Corsair Raider', tier: 'medium', dodgeTier: 'light',
    silhouette: 'blade', scale: 1.1, hue: 0xd61f2c,
    radius: 18, mass: 36, speed: 130,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'ace_pass', tellId: 'charge_line',
    counter: 'Pin it mid-pass, or sidestep — it hits whatever is behind you.',
  }),
  Object.freeze({
    enemyId: 'quiet_ghost', name: 'Quiet Ghost', tier: 'light', dodgeTier: 'light',
    silhouette: 'shimmer', scale: 1.0, hue: 0xcfd8e8,
    radius: 13, mass: 22, speed: 105,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'cloak_strike', tellId: 'shimmer_ripple',
    counter: 'A field reveals it — hold it in the well until it dies.',
  }),
  Object.freeze({
    enemyId: 'customs_cutter', name: 'Customs Cutter', tier: 'medium', dodgeTier: 'medium',
    silhouette: 'box', scale: 1.2, hue: 0xffcf9e,
    radius: 18, mass: 62, speed: 90,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'emp_pulse', tellId: 'dish_glow',
    counter: 'Leave the cone — or shove it into its own pack.',
  }),
  Object.freeze({
    enemyId: 'pd_screen_escort', name: 'Point-Defense Screen', tier: 'medium', dodgeTier: 'medium',
    silhouette: 'pod', scale: 1.25, hue: 0xe8590c,
    radius: 20, mass: 75, speed: 55,
    protection: Object.freeze(['hull', 'shield']),
    abilityId: 'pd_screen', tellId: 'tracer_stream',
    counter: 'Pin the screen — then throw big past it.',
  }),
  Object.freeze({
    enemyId: 'patrol_lawman', name: 'Patrol Lawman', tier: 'medium', dodgeTier: 'medium',
    silhouette: 'plate', scale: 1.2, hue: 0xc9714a,
    radius: 18, mass: 140, speed: 95,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'plated_press', tellId: 'prow_lamps',
    counter: 'Get behind it — work the stern while it turns back.',
  }),
  Object.freeze({
    enemyId: 'tether_control_raider', name: 'Tether-Control Raider', tier: 'medium', dodgeTier: 'medium',
    silhouette: 'hook', scale: 1.15, hue: 0xb8433f,
    radius: 18, mass: 78, speed: 100,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'tether_tow', tellId: 'rope_shot',
    counter: 'Tow it into its own hazard — boost to snap the cable early.',
  }),
  Object.freeze({
    enemyId: 'bruiser_brawler', name: 'Bruiser Brawler', tier: 'heavy', dodgeTier: 'heavy',
    silhouette: 'wall', scale: 1.6, hue: 0x8f1d22,
    radius: 34, mass: 150, speed: 75,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'ram_wall', tellId: 'charge_line',
    counter: `${BRUISER_COUNTER_STEM}, or lead it into crushers.`,
    counterLead: Object.freeze({ stem: BRUISER_COUNTER_STEM, foundryHazard: 'crushers' }),
  }),
  Object.freeze({
    enemyId: 'field_anchor_controller', name: 'Anchor Controller', tier: 'heavy', dodgeTier: 'medium',
    silhouette: 'ring', scale: 1.5, hue: 0x8a2b4e,
    radius: 32, mass: 420, speed: 70,
    protection: Object.freeze(['hull', 'armor']),
    abilityId: 'gravity_anchor', tellId: 'anchor_ring',
    counter: 'Drop a bomb inside its ring — its well pulls the blast in.',
  }),
]);

/**
 * The Brood surface — swarmBrood.js already owns their bodies, colours, attack language and
 * counters; this sheet names the family tell and the E1 draw scale so Lane S has one place to
 * read "what should the player see". `signature` is the one-line attack language for callouts.
 */
export const SWARM_BROOD_CHARACTER = Object.freeze([
  Object.freeze({ familyId: 'mite', debutWave: 1, drawScale: 1.5, tellId: null,
    signature: 'the horde itself — it flocks and dives' }),
  Object.freeze({ familyId: 'spitter', debutWave: 3, drawScale: 1.5, tellId: 'lob_marker',
    signature: 'lobs a marked acid arc' }),
  Object.freeze({ familyId: 'spore_drift', debutWave: 5, drawScale: 1.5, tellId: 'haze_drift',
    signature: 'a clinging haze — burn it, never fly it slow' }),
  Object.freeze({ familyId: 'charger', debutWave: 7, drawScale: 1.5, tellId: 'charge_line',
    signature: 'charge line, then a committed dash' }),
  Object.freeze({ familyId: 'lantern_cyst', debutWave: 9, drawScale: 1.5, tellId: 'prime_glow',
    signature: 'brightens, then bursts — the player\'s bomb' }),
  Object.freeze({ familyId: 'leecher', debutWave: 11, drawScale: 1.5, tellId: 'latch',
    signature: 'latches and slows — scrape it off on a wall' }),
  Object.freeze({ familyId: 'glassback', debutWave: 13, drawScale: 1.5, tellId: 'shell_glint',
    signature: 'guns ping off — only mass kills it' }),
  Object.freeze({ familyId: 'wake_eel', debutWave: 15, drawScale: 1.5, tellId: 'wake_ribbon',
    signature: 'rides the wake and wraps — held, it is a whip' }),
  Object.freeze({ familyId: 'bellows', debutWave: 17, drawScale: 1.5, tellId: 'swell',
    signature: 'swells on a hit — the second strike bursts it' }),
]);

/** The sheet row for a roster enemy id, or null. Pure. */
export function swarmCharacterFor(enemyId) {
  return ROW_BY_ENEMY_ID.get(enemyId) ?? null;
}

// Every ship asks each sensor turn; the sheet never changes. First row wins.
const ROW_BY_ENEMY_ID = new Map([...SWARM_CHARACTER_SHEET].reverse().map((row) => [row.enemyId, row]));

export function swarmCharacterStamp(row) {
  return {
    silhouette: row.silhouette,
    scale: row.scale,
    hue: row.hue,
    tier: row.tier,
    abilityId: row.abilityId,
    tellId: row.tellId,
  };
}

/** The brood surface row for a swarmBrood family id, or null. Pure. */
export function swarmBroodCharacterFor(familyId) {
  if (typeof familyId !== 'string') return null;
  for (const row of SWARM_BROOD_CHARACTER) if (row.familyId === familyId) return row;
  return null;
}
