// LAST_ARGUMENT_INTEGRATION_V1
import { LAST_ARGUMENT_ENEMY } from './lastArgument.js';
// src/data/enemies.js – canonical enemy role defs (base 8 + variety roles).
// 3-layer model: shield -> armor -> hull. Stats are BASE (pre-dangerTier scaling).
// shieldRegenCapable: only advanced hulls mount regenerating deflector modules; early enemies
// keep shields as a one-time buffer but shieldRegen is ignored unless this flag is true.
// weapon IDs use wpn_ prefix; loot drop IDs use cmdty_ prefix; shipId uses ship_ prefix.
// Pure data; specialist rows reuse their canonical finite source recipe.
//
// VISUALS: each enemy carries a `silhouette` field consumed ONLY by the render track
// (src/render/visualFactory.js). When present it overrides the ship-def family lookup so the
// enemy reads as its OWN hostile silhouette — not a recolored player hull. Values map to the
// ENEMY_FAMILY_BUILDERS table. shipId still drives gameplay stats; silhouette drives appearance.

// Early-game TTK contract (starter Pulse Laser S, dmg 8, ~5.5 rps, perfect hits):
//   wasp ~3s, reaver ~8–10s, corsair ~15s, bruiser tanky but never immune.
// armorFlat must stay well below starter shot damage — flat DR ≥ dmg zeroes residual damage
// after the shield layer and made bruisers literally unkillable with the Hitch gun.
import { KILNBACK_ENEMY } from './kilnback.js';
import { MOTH_ENEMY } from './mothlight.js';
import { PALLET_JACK_ENEMY } from './palletJack.js';
import { IRON_KRAKEN_ENEMIES } from './ironKraken.js';
import { frozenIndex } from './rowIndex.js';

export const ENEMY_TYPES = [

  {
    id: 'wasp_swarmer', name: 'Wasp Swarmer', kind: 'Wasp', shipId: 'ship_wasp',
    silhouette: 'drone_swarm', factionId: 'faction_reach',
    aiArchetype: 'swarmer', levelRange: [1, 3],
    combatDoctrineId: 'interceptor_flyby',
    hull: 55, armor: 8, armorFlat: 0, shield: 25, shieldRegen: 5, cap: 60, capRegen: 20,
    // A readable approach and a weak hull keep early packs answerable with movement and recoil.
    combatSpeed: 105,
    maxSpeed: 118, accel: 96, turnRate: 2.35, collisionRadius: 12, mass: 16,
    // A short pack strike needs a burst, not two isolated rounds. Doctrine closes the gun
    // between passes; rounds stay below the starter's pulse damage and the hull stays fragile.
    weapons: [{ id: 'wpn_pulse_laser_s', dmgOverride: 6, rofOverride: 8 }],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 180, leashRadius: 2200 },
    physicalClass: 'ammunition',
    telegraph: { bark: 'warn', line: 'The pack turns as one — the whole swarm burns in together.', cue: 'engine_flare' },
    counterHint: 'Swing one through its pack — it is light enough to throw.',
    behavior: 'strafe/orbit, packs of 3-6',
    bountyCr: 120, shipClass: 'fighter',
    loot: {
      creditsRange: [20, 60],
      drops: [{ id: 'cmdty_scrap_metal', chance: 0.5, qtyRange: [1, 3] }],
    },
  },
  {
    // Unarmed: what it shoves is the attack, and roping that takes it away (src/ai/kinds/tug.js).
    id: 'load_tug', name: 'Tug', kind: 'Tug', shipId: 'ship_hawser',
    silhouette: 'trader_haul', factionId: 'faction_reach',
    aiArchetype: 'pirate', levelRange: [2, 5],
    combatDoctrineId: 'escort_screen',
    hull: 90, armor: 16, armorFlat: 1, shield: 30, shieldRegen: 5, cap: 80, capRegen: 20,
    maxSpeed: 100, accel: 80, turnRate: 1.6, collisionRadius: 16, mass: 40,
    weapons: [],
    aiDoctrine: { defaultActivity: 'escort', roe: 'weapons_free', preferredRange: 120, leashRadius: 2400 },
    physicalClass: 'specialist',
    telegraph: { bark: 'warn', line: 'That Tug is pushing a load at you. Rope the load.', cue: 'weapon_charge' },
    counterHint: 'Rope what it pushes — it lets go, and the load is yours to throw back.',
    behavior: 'pushes loose wreckage ahead of itself as cover, then shoves it at you',
    bountyCr: 240, shipClass: 'gunship',
    loot: {
      creditsRange: [50, 130],
      drops: [{ id: 'cmdty_scrap_metal', chance: 0.6, qtyRange: [2, 5] }],
    },
  },
  {
    id: 'lancer_sniper', name: 'Lancer Sniper', kind: 'Lancer', shipId: 'ship_wasp',
    silhouette: 'sniper_lance', factionId: 'faction_reach',
    aiArchetype: 'sniper', levelRange: [2, 5],
    combatDoctrineId: 'ranged_disengager',
    hull: 70, armor: 12, armorFlat: 1, shield: 50, shieldRegen: 6, cap: 120, capRegen: 22,
    maxSpeed: 126, accel: 84, turnRate: 1.5, collisionRadius: 14, mass: 24,
    weapons: [{ id: 'wpn_railgun_m', dmgOverride: 40, rofOverride: 0.7, projSpeedOverride: 700, rangeOverride: 1100 }],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 280, leashRadius: 3000 },
    physicalClass: 'ammunition',
    telegraph: { bark: 'warn', line: 'A rail lance charging at standoff. Break its line or close under cover.', cue: 'weapon_charge' },
    counterHint: 'Pin it during the charge — the shot goes wide.',
    behavior: 'kite at max range, retreat when closed',
    bountyCr: 260, shipClass: 'fighter',
    loot: {
      creditsRange: [60, 140],
      drops: [
        { id: 'cmdty_electronics', chance: 0.4, qtyRange: [1, 2] },
        { id: 'cmdty_scrap_metal',  chance: 0.6, qtyRange: [2, 4] },
      ],
    },
  },
  {
    id: 'picket', name: 'Picket', kind: 'Picket', shipId: 'ship_wasp',
    silhouette: 'missile_rack', factionId: 'faction_reach',
    aiArchetype: 'sniper', levelRange: [3, 6],
    combatDoctrineId: 'ranged_disengager',
    hull: 60, armor: 8, armorFlat: 0, shield: 0, shieldRegen: 0, cap: 90, capRegen: 16,
    maxSpeed: 96, accel: 60, turnRate: 1.1, collisionRadius: 15, mass: 30,
    weapons: [{ id: 'wpn_missile_rack_m', dmgOverride: 30, rofOverride: 1 / 6, projSpeedOverride: 240, rangeOverride: 520 }],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 360, leashRadius: 3000 },
    directionalArmor: { frontArcDeg: 160, frontMult: 0.5, rearArcDeg: 120, rearMult: 3 },
    physicalClass: 'ammunition',
    telegraph: { bark: 'warn', line: 'Missile rack opening. Shoot the missiles or Shove them back.', cue: 'weapon_charge' },
    counterHint: 'Shoot its missiles, Shove them back or hit the rack from behind.',
    behavior: 'stays nose-on to launch a pair of seekers. Its bare stern takes triple damage.',
    bountyCr: 220, shipClass: 'fighter',
    loot: {
      creditsRange: [50, 120],
      drops: [
        { id: 'cmdty_electronics', chance: 0.5, qtyRange: [1, 2] },
        { id: 'cmdty_scrap_metal', chance: 0.5, qtyRange: [1, 3] },
      ],
    },
  },
  {
    id: 'detonator_dart', name: 'Detonator Dart', kind: 'Dart', shipId: 'ship_wasp',
    silhouette: 'detonator_dart', factionId: 'faction_reach',
    aiArchetype: 'kamikaze', levelRange: [2, 5],
    combatDoctrineId: 'detonator_run',
    // A warhead with an engine strapped to it: fastest hull on the roster, inside the throw
    // class (mass <= 32), and deliberately killable in a couple of pulse hits — the fight is
    // WHERE it dies, not whether. Difficulty lives in the blast, never in hit points.
    hull: 34, armor: 4, armorFlat: 0, shield: 0, shieldRegen: 0, cap: 40, capRegen: 20,
    combatSpeed: 150,
    maxSpeed: 150, accel: 132, turnRate: 1.7, collisionRadius: 10, mass: 20,
    weapons: [],
    // ImpulseCharges owns this fuse: proximity pops it near any hostile hull and death pops it
    // wherever it lands — tethering it into a wingman converts the whole package. The blast is
    // indiscriminate, so the numbers are the lesson: be somewhere else, or put it somewhere else.
    detonator: { blastRadius: 96, damage: 60, impulse: 520, triggerRange: 56 },
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 60, leashRadius: 2600 },
    physicalClass: 'ammunition',
    telegraph: {
      bark: 'warn',
      line: 'Fuse burning. That dart is a flying bomb — shove it, sling it, or put it down before it arrives.',
      cue: 'detonator_fuse',
    },
    counterHint: 'Swing it lit into its pack, or shove it back to blow on them.',
    behavior: 'closes fast on one straight run, telegraphs a fuse, detonates on proximity or death',
    bountyCr: 140, shipClass: 'drone',
    loot: {
      creditsRange: [15, 50],
      drops: [{ id: 'cmdty_scrap_metal', chance: 0.4, qtyRange: [1, 2] }],
    },
  },
  {
    id: 'bruiser_brawler', name: 'Bruiser Brawler', kind: 'Bruiser', shipId: 'ship_bastion',
    silhouette: 'bruiser_armor', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [3, 7],
    combatDoctrineId: 'brawler_commit',
    hull: 280, armor: 80, armorFlat: 3, shield: 90, shieldRegen: 12, shieldRegenCapable: true, cap: 180, capRegen: 24,
    maxSpeed: 112, accel: 52, turnRate: 0.95, collisionRadius: 20, mass: 70,
    // dmgOverride pins the pre-row-482 chip damage: the shared pulse S was retuned to the
    // player's nudge role (weapons.js, 2026-10-23); the bruiser keeps its authored 8.
    weapons: [{ id: 'wpn_autocannon_m' }, { id: 'wpn_autocannon_m' }, { id: 'wpn_pulse_laser_s', dmgOverride: 8 }],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 240, leashRadius: 2400 },
    physicalClass: 'terrain',
    telegraph: { bark: 'warn', line: 'The bruiser is squaring its prow for a committed run. Slip the pass and take the flank.', cue: 'engine_flare' },
    counterHint: 'Sidestep the charge and let it ram its own pack.',
    behavior: 'close to <250wu, circle-strafe, relentless pursue',
    bountyCr: 520, shipClass: 'gunship',
    loot: {
      creditsRange: [120, 300],
      drops: [
        { id: 'cmdty_ore_iron',    chance: 0.6, qtyRange: [3, 8] },
        { id: 'wpn_autocannon_m',  chance: 0.05, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'mule_trader', name: 'Fleeing Trader', kind: 'Trader', shipId: 'ship_mule',
    silhouette: 'trader_haul', factionId: 'faction_free',
    aiArchetype: 'fleeing_trader', levelRange: [1, 6],
    combatDoctrineId: null,
    hull: 140, armor: 30, armorFlat: 1, shield: 60, shieldRegen: 8, cap: 100, capRegen: 14,
    maxSpeed: 133, accel: 63, turnRate: 1.2, collisionRadius: 18, mass: 55,
    weapons: [{ id: 'wpn_flak_turret_s', defensiveOnly: true }],
    aiDoctrine: { defaultActivity: 'transit', roe: 'defensive', preferredRange: 280, leashRadius: 2600 },
    physicalClass: 'terrain',
    telegraph: { bark: 'scan', line: 'A hold full of something worth hauling. Pressed, it burns for the lane.', cue: 'engine_flare' },
    counterHint: 'Runs for the nearest berth — snare or cut its drive before it clears the lane.',
    behavior: 'flee to nearest station/lane, boost when threatened, shoots only if cornered',
    bountyCr: 0, illegalToKill: true, shipClass: 'frigate',
    loot: {
      creditsRange: [200, 800],
      drops: [
        { id: 'cmdty_consumer_goods', chance: 0.5, qtyRange: [4, 12] },
        { id: 'cmdty_refined_metals', chance: 0.4, qtyRange: [3, 8] },
        { id: 'cmdty_electronics',    chance: 0.25, qtyRange: [2, 5] },
      ],
    },
  },
  {
    id: 'reaver_pirate', name: 'Reaver Pirate', kind: 'Reaver', shipId: 'ship_drifter',
    silhouette: 'pirate_swoop', factionId: 'faction_reach',
    aiArchetype: 'pirate', levelRange: [1, 8],
    combatDoctrineId: 'interceptor_flyby',
    hull: 120, armor: 30, armorFlat: 1, shield: 50, shieldRegen: 10, cap: 160, capRegen: 22,
    maxSpeed: 112, accel: 78, turnRate: 1.55, collisionRadius: 18, mass: 60,
    weapons: [{ id: 'wpn_autocannon_s' }, { id: 'wpn_pulse_laser_s', dmgOverride: 6 }, { id: 'wpn_missile_rack_m', occasional: true }],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 260, leashRadius: 2600 },
    reinforcements: {
      packageId: 'reaver_swarm_screen',
      type: 'wasp_swarmer', count: [1, 2], hullThreshold: 0.3,
    },
    physicalClass: 'terrain',
    telegraph: { bark: 'warn', line: 'A pirate hull stalking the lane — it presses, calls the swarm, runs when broken.', cue: 'pirate_stalk' },
    counterHint: 'Kill the caller — its Wasps scatter when it dies.',
    behavior: 'aggressive pursue+attack, calls 1-2 swarmers, flees at <20% hull',
    bountyCr: 340, shipClass: 'gunship',
    loot: {
      creditsRange: [100, 400],
      drops: [
        { id: 'cmdty_stolen_goods',  chance: 0.5, qtyRange: [2, 6] },
        { id: 'wpn_pulse_laser_s',   chance: 0.08, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'corsair_raider', name: 'Corsair Raider', kind: 'Raider', shipId: 'ship_hornet',
    silhouette: 'corsair_blade', factionId: 'faction_reach',
    aiArchetype: 'pirate', levelRange: [4, 10],
    combatDoctrineId: 'interceptor_flyby',
    hull: 180, armor: 45, armorFlat: 2, shield: 80, shieldRegen: 12, shieldRegenCapable: true, cap: 200, capRegen: 26,
    // INF-026: throwable interceptor. Was mass 64 — nearly 3x its ship_hornet hull (24), so the
    // reference concussion shove never broke the helm-loss floor (u < 0.14, T = 0) and a throw-floor
    // swing exceeded the production line's break budget: it could never be ammunition. Now hull 24
    // + 8 for the permanent autocannon M — the lancer standard (wasp 16 + 8 railgun M = 24).
    maxSpeed: 147, accel: 119, turnRate: 2.1, collisionRadius: 18, mass: 32,
    weapons: [{ id: 'wpn_autocannon_m' }, { id: 'wpn_plasma_cannon_m', occasional: true }],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 260, leashRadius: 2800 },
    physicalClass: 'ammunition',
    telegraph: { bark: 'warn', line: 'The ace is lining a pass. Throw mass at it — do not chase its guns.', cue: 'weapon_charge' },
    counterHint: 'Pin it mid-pass, or sidestep — it hits whatever is behind you.',
    behavior: 'mid-tier pirate elite, frontier ambush packs',
    bountyCr: 620, shipClass: 'gunship',
    loot: {
      creditsRange: [200, 600],
      drops: [
        { id: 'cmdty_stolen_goods',  chance: 0.5, qtyRange: [3, 8] },
        { id: 'cmdty_alloys',        chance: 0.35, qtyRange: [2, 6] },
        { id: 'wpn_plasma_cannon_m', chance: 0.06, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'patrol_lawman', name: 'Patrol Interceptor', kind: 'Patrol', shipId: 'ship_hornet',
    silhouette: 'patrol_interdict', factionId: 'faction_scn',
    aiArchetype: 'brawler', levelRange: [3, 9],
    combatDoctrineId: 'interceptor_flyby',
    hull: 200, armor: 50, armorFlat: 2, shield: 100, shieldRegen: 14, shieldRegenCapable: true, cap: 220, capRegen: 28,
    maxSpeed: 140, accel: 65, turnRate: 1.15, collisionRadius: 18, mass: 70,
    weapons: [{ id: 'wpn_pulse_laser_m' }, { id: 'wpn_flak_turret_s' }],
    aiDoctrine: { defaultActivity: 'patrol_route', roe: 'lawful_wanted_only', preferredRange: 320, leashRadius: 2600 },
    // The interceptor and the customs cutter share the Hornet hull and patrol_interdict
    // silhouette — the physical read has to be carried by geometry, not a paint job. The
    // pursuit prow is plated for running down a wanted ship head-on; the stern is exposed
    // for exactly as long as an overshoot takes to come back around.
    directionalArmor: { frontArcDeg: 120, frontMult: 0.65, rearArcDeg: 130, rearMult: 1.25 },
    physicalClass: 'terrain',
    telegraph: { bark: 'warn', line: 'Interceptor squaring its plated prow for pursuit. Cross the pass and work the stern.', cue: 'engine_flare' },
    counterHint: 'Get behind it — work the stern while it turns back.',
    behavior: 'lawful patrol; hostile only if player wanted; assists at Trusted+ rep',
    bountyCr: 0, factionLawful: true, shipClass: 'gunship',
    loot: {
      creditsRange: [0, 0],
      drops: [{ id: 'cmdty_munitions', chance: 0.3, qtyRange: [1, 3] }],
    },
  },
  {
    id: 'dreadnought_boss', name: "Dreadnought 'Iron Maw'", kind: 'Maw', shipId: 'ship_leviathan',
    silhouette: 'dreadnought_enemy', factionId: 'faction_vael',
    aiArchetype: 'miniboss_capital', levelRange: [10, 15],
    combatDoctrineId: 'capital_broadside',
    hull: 6000, armor: 2200, armorFlat: 3, shield: 2400, shieldRegen: 60, shieldRegenCapable: true, shieldRegenDelay: 6, cap: 2000, capRegen: 40,
    maxSpeed: 49, accel: 21, turnRate: 0.3, collisionRadius: 60, mass: 2000,
    weapons: [
      { id: 'wpn_torpedo_l',      count: 2, turret: true },
      { id: 'wpn_heavy_beam_l',   count: 2, turret: true },
      { id: 'wpn_autocannon_m',   count: 6, turret: true },
      { id: 'wpn_flak_turret_s',  count: 4, turret: true },
    ],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 260, leashRadius: 3400 },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn',
      line: 'Iron Maw is rolling broadside. Cross its bow before the batteries align.',
      cue: 'broadside_charge',
    },
    counterHint: 'Cross the bow or stern during the charge; the next salvo shifts to the opposite flank.',
    // FB-020: every mount is a destructible turret subsystem — shoot the guns off the rails and
    // the fight phases on physical mount loss. First edge vents the screen; the last edge is the
    // desperation battery. The old hull-fraction `phases` table is gone: the health bar no longer
    // drives the fight, the guns do.
    subsystems: { turretHp: 300, phaseAtTurretsLost: [4, 10] },
    reinforcements: {
      packageId: 'iron_maw_screen',
      // The screen vents when the first turret edge falls (4 mounts) — the authored beat —
      // with the hull threshold kept as the mercy trigger for a hull that bypasses its guns.
      type: 'wasp_swarmer', count: [2, 4], turretsLostAtLeast: 4, hullThreshold: 0.35,
    },
    // FB-020: the bow is an armored plate until the second turret edge tears it — shots inside
    // the prow arc bank off (bossSurface), and only then does the PROW RIB window open for bonus
    // damage. The class default (rear reactor vent) would punish the authored counterHint.
    prowSurface: { arcDeg: 70, material: 'iron_plate' },
    weakPoint: { label: 'PROW RIB', arcCenter: 0, arcHalfWidth: 0.40, bonusMult: 1.35, hint: 'BOW', opensAtTurretEdge: 2 },
    behavior: 'slow fortress, destructible turrets, vents swarmers on mount loss, desperation battery at the second edge',
    bountyCr: 12000, shipClass: 'capital',
    loot: {
      creditsRange: [4000, 9000],
      guaranteed: [{ id: 'cmdty_exotic_xenium', qtyRange: [10, 25] }],
      drops: [
        { id: 'cmdty_quantum_cores', chance: 1.0, qtyRange: [1, 3] },
        { id: 'wpn_siege_lance_l',   chance: 0.5, qtyRange: [1, 1] },
      ],
      blueprint: true,
    },
  },
  // ── Variety roles (append-only; reuse existing AI archetypes / doctrines / silhouettes) ──
  {
    id: 'mine_layer_jackal', name: 'Mine-Layer Jackal', kind: 'Jackal', shipId: 'ship_drifter',
    silhouette: 'jackal_rack', factionId: 'faction_reach',
    aiArchetype: 'pirate', levelRange: [3, 8],
    combatDoctrineId: 'mine_layer_wake',
    hull: 110, armor: 28, armorFlat: 1, shield: 45, shieldRegen: 8, cap: 150, capRegen: 20,
    maxSpeed: 105, accel: 72, turnRate: 1.45, collisionRadius: 18, mass: 58,
    weapons: [
      { id: 'wpn_autocannon_s' },
      { id: 'wpn_missile_rack_m', occasional: true },
      { id: 'wpn_flak_turret_s', defensiveOnly: true },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 240, leashRadius: 2500 },
    physicalClass: 'specialist',
    telegraph: { bark: 'warn', line: 'Wake is salted. Turn now or fly through our work.', cue: 'wake_mines' },
    counterHint: 'Pull its mines into the pack — use its wake against it.',
    behavior: 'mines the wake, prefers cargo and wrecks over clean kills, breaks when outnumbered',
    bountyCr: 380, shipClass: 'gunship',
    loot: {
      creditsRange: [90, 280],
      drops: [
        { id: 'cmdty_stolen_goods', chance: 0.45, qtyRange: [2, 5] },
        { id: 'cmdty_scrap_metal', chance: 0.55, qtyRange: [2, 6] },
        { id: 'wpn_missile_rack_m', chance: 0.05, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'pd_screen_escort', name: 'Point-Defense Screen', kind: 'Escort', shipId: 'ship_bastion',
    silhouette: 'bruiser_armor', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [4, 9],
    // FB-018: the screen is the row's identity, not an override table entry — the escort holds
    // its ward-facing slot in every spawn path, survival waves included.
    combatDoctrineId: 'escort_screen',
    hull: 200, armor: 55, armorFlat: 2, shield: 80, shieldRegen: 11, shieldRegenCapable: true, cap: 190, capRegen: 24,
    maxSpeed: 100, accel: 80, turnRate: 1.5, collisionRadius: 20, mass: 75,
    weapons: [
      { id: 'wpn_flak_turret_s' },
      { id: 'wpn_flak_turret_s' },
      { id: 'wpn_autocannon_m' },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 240, leashRadius: 2200 },
    physicalClass: 'specialist',
    telegraph: { bark: 'warn', line: 'Point-defense curtain spinning up. Hold missiles.', cue: 'pd_curtain' },
    counterHint: 'Pin the screen — then throw big past it.',
    behavior: 'screens a leader or wreck claim; shreds missiles and light craft at mid range',
    bountyCr: 480, shipClass: 'gunship',
    loot: {
      creditsRange: [110, 320],
      drops: [
        { id: 'cmdty_munitions', chance: 0.5, qtyRange: [2, 5] },
        { id: 'cmdty_alloys', chance: 0.35, qtyRange: [1, 4] },
        { id: 'wpn_flak_turret_s', chance: 0.06, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'customs_cutter', name: 'Customs Cutter', kind: 'Cutter', shipId: 'ship_hornet',
    silhouette: 'customs_prow', factionId: 'faction_scn',
    aiArchetype: 'brawler', levelRange: [2, 7],
    combatDoctrineId: 'interceptor_flyby',
    hull: 160, armor: 40, armorFlat: 1, shield: 90, shieldRegen: 12, shieldRegenCapable: true, cap: 200, capRegen: 26,
    maxSpeed: 135, accel: 108, turnRate: 1.9, collisionRadius: 18, mass: 62,
    weapons: [
      { id: 'wpn_pulse_laser_m' },
      { id: 'wpn_emp_disruptor_m', occasional: true },
      { id: 'wpn_flak_turret_s', defensiveOnly: true },
    ],
    aiDoctrine: { defaultActivity: 'patrol_route', roe: 'lawful_wanted_only', preferredRange: 320, leashRadius: 2600 },
    // Same Hornet hull as the interceptor — the cutter's
    // differentiator is its plated boarding prow. Within a narrow 90° nose arc an eligible
    // ricochet shot banks off the plate instead of landing; every other contact is the
    // ordinary hull. The boss-surface machinery resolves the verdict per contact.
    prowSurface: { arcDeg: 90, material: 'plate' },
    physicalClass: 'specialist',
    telegraph: { bark: 'scan', line: 'Customs sweep resolving. Answer it clean or the plated prow comes aboard.', cue: 'scan_sweep' },
    counterHint: 'Leave the cone, or shove it into its own pack.',
    behavior: 'lawful interdiction cutter; hostile only if wanted or contraband scan fails; assists Trusted+ pilots',
    bountyCr: 0, factionLawful: true, shipClass: 'gunship',
    loot: {
      creditsRange: [0, 0],
      drops: [{ id: 'cmdty_electronics', chance: 0.25, qtyRange: [1, 2] }],
    },
  },
  {
    id: 'choir_zealot', name: 'Choir Zealot', kind: 'Zealot', shipId: 'ship_wasp',
    silhouette: 'drone_swarm', factionId: 'faction_choir',
    aiArchetype: 'swarmer', levelRange: [3, 8],
    // FB-017: not a faster wasp — a guardian. The zealot bodies the lane between its marked
    // packmate and whatever is pressing it, so a Choir pack reads as screen-plus-strikers,
    // not more of the same swarm. Hull parity with the wasp keeps the difference behavioral.
    combatDoctrineId: 'escort_screen',
    hull: 55, armor: 10, armorFlat: 0, shield: 40, shieldRegen: 6, cap: 90, capRegen: 22,
    maxSpeed: 125, accel: 105, turnRate: 2.1, collisionRadius: 12, mass: 17,
    weapons: [
      { id: 'wpn_pulse_laser_s', dmgOverride: 4, rofOverride: 2.6 },
      { id: 'wpn_missile_rack_m', occasional: true },
    ],
    aiDoctrine: { defaultActivity: 'screen', roe: 'weapons_free', preferredRange: 200, leashRadius: 2300 },
    // The dart to the ward's defense runs nose-first: a narrow boarding plate banks clean shots
    // while it interposes — peel it off the marked hull before working the pack.
    prowSurface: { arcDeg: 90, material: 'plate' },
    // A guardian role on a throw-weight hull: mass says ammunition, and the honest counter is
    // pitching it aside or burning through it to the ward — the role shows in doctrine, not class.
    physicalClass: 'ammunition',
    telegraph: { bark: 'warn', line: 'The Choir shields its marked own — the zealot bodies the lane to the ward.', cue: 'engine_flare' },
    counterHint: 'Shove it off its post — pull the guard off its charge first.',
    behavior: 'ideological pack guardian; screens the marked ally, darts at whatever breaches it',
    bountyCr: 200, shipClass: 'fighter',
    loot: {
      creditsRange: [30, 90],
      drops: [
        { id: 'cmdty_scrap_metal', chance: 0.4, qtyRange: [1, 3] },
        { id: 'cmdty_medical', chance: 0.2, qtyRange: [1, 2] },
      ],
    },
  },
  {
    id: 'quiet_ghost', name: 'Quiet Ghost', kind: 'Ghost', shipId: 'ship_wasp',
    silhouette: 'sniper_lance', factionId: 'faction_quiet',
    aiArchetype: 'sniper', levelRange: [4, 10],
    // FB-017: the stalker variant — same hull as the lancer, a different problem. It only opens
    // a firing corridor from beyond the player's lock band and relocates to the opposite flank
    // after every shot.
    combatDoctrineId: 'ranged_stalker',
    hull: 70, armor: 15, armorFlat: 1, shield: 55, shieldRegen: 8, cap: 140, capRegen: 24,
    maxSpeed: 130, accel: 90, turnRate: 1.7, collisionRadius: 13, mass: 22,
    weapons: [
      { id: 'wpn_railgun_m', dmgOverride: 36, rofOverride: 0.65, projSpeedOverride: 720, rangeOverride: 1050 },
      { id: 'wpn_emp_disruptor_m', occasional: true },
    ],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 620, leashRadius: 3200 },
    // The stealth work is doctrine, not mass: the body is still throw-weight, and break-lock +
    // close-under-cover is the counter either way. Ammunition is the honest physical read.
    physicalClass: 'ammunition',
    telegraph: { bark: 'scan', line: 'Ghost already has the shot.', cue: 'sensor_ghost' },
    counterHint: 'A field reveals it — hold it in the well until it dies.',
    behavior: 'low-signature sniper; disengages after first alpha, returns from a new bearing',
    bountyCr: 420, shipClass: 'fighter',
    loot: {
      creditsRange: [80, 220],
      drops: [
        { id: 'cmdty_stolen_goods', chance: 0.4, qtyRange: [1, 4] },
        { id: 'cmdty_electronics', chance: 0.35, qtyRange: [1, 3] },
        { id: 'wpn_railgun_m', chance: 0.04, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'tether_control_raider', name: 'Tether-Control Raider', kind: 'Wrangler', shipId: 'ship_hornet',
    silhouette: 'corsair_blade', factionId: 'faction_reach',
    aiArchetype: 'pirate', levelRange: [5, 11],
    combatDoctrineId: 'tether_control_raider',
    hull: 170, armor: 42, armorFlat: 2, shield: 85, shieldRegen: 11, shieldRegenCapable: true,
    cap: 210, capRegen: 28,
    maxSpeed: 132, accel: 96, turnRate: 1.75, collisionRadius: 18, mass: 78,
    weapons: [{ id: 'wpn_autocannon_m' }, { id: 'wpn_emp_disruptor_m', occasional: true }],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 260, leashRadius: 2800 },
    rareSpecialist: true,
    physicalClass: 'specialist',
    telegraph: { bark: 'warn', line: 'Enemy reeling a line onto you. Move, break its anchor, or outweigh it.', cue: 'attach_spool' },
    counterHint: 'Tow it into its own hazard before the cable settles.',
    behavior: 'rare specialist; telegraphs a Massline attach then contests the player line until displaced, broken, or outmassed',
    bountyCr: 700, shipClass: 'gunship',
    loot: {
      creditsRange: [180, 520],
      drops: [
        { id: 'cmdty_stolen_goods', chance: 0.5, qtyRange: [3, 8] },
        { id: 'cmdty_electronics', chance: 0.35, qtyRange: [1, 4] },
        { id: 'cmdty_quantum_cores', chance: 0.06, qtyRange: [1, 1] },
      ],
    },
  },
  {
    id: 'warden_escort', name: 'Warden Escort', kind: 'Warden', shipId: 'ship_bastion',
    silhouette: 'warden_screen', factionId: 'faction_vael',
    aiArchetype: 'guardian', levelRange: [4, 9],
    combatDoctrineId: 'escort_screen',
    hull: 420, armor: 90, armorFlat: 3, shield: 110, shieldRegen: 13, shieldRegenCapable: true,
    cap: 190, capRegen: 26,
    maxSpeed: 96, accel: 78, turnRate: 1.4, collisionRadius: 21, mass: 96,
    // dmgOverride pins the pre-row-482 chip damage (shared pulse S retuned to the player's
    // nudge role in weapons.js, 2026-10-23); the warden keeps its authored 8.
    weapons: [{ id: 'wpn_autocannon_m' }, { id: 'wpn_pulse_laser_s', dmgOverride: 8 }],
    aiDoctrine: { defaultActivity: 'screen', roe: 'weapons_free', preferredRange: 150, leashRadius: 2600 },
    physicalClass: 'specialist',
    telegraph: { bark: 'warn', line: 'Enemy screen deploying. The warden is guarding the pack, not hunting you.', cue: 'engine_flare' },
    counterHint: 'Shove it out of link range — the link drops.',
    behavior: 'plants a screen between the nearest packmate and the pressing threat; darts only when the ward is breached',
    bountyCr: 560, shipClass: 'guardian',
    loot: {
      creditsRange: [140, 340],
      drops: [
        { id: 'cmdty_scrap_metal', chance: 0.6, qtyRange: [3, 7] },
        { id: 'cmdty_electronics', chance: 0.3, qtyRange: [1, 3] },
      ],
    },
  },
  {
    id: 'field_anchor_controller', name: 'Anchor Controller', kind: 'Anchor', shipId: 'ship_bastion',
    silhouette: 'anchor_dish', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [5, 11],
    combatDoctrineId: 'field_anchor_controller',
    hull: 360, armor: 105, armorFlat: 3, shield: 120, shieldRegen: 10, shieldRegenCapable: true,
    cap: 210, capRegen: 24,
    maxSpeed: 48, accel: 30, turnRate: 0.65, collisionRadius: 32, mass: 420,
    anchored: true, // row 491: a fixture unit — the snare field is the weapon; it does not pursue
    weapons: [
      { id: 'wpn_flak_turret_s', defensiveOnly: true },
      { id: 'wpn_autocannon_m' },
    ],
    aiDoctrine: { defaultActivity: 'screen', roe: 'weapons_free', preferredRange: 480, leashRadius: 2800 },
    fieldAnchor: {
      defKey: 'anchorSnare',
      spinupTicks: 45,
      radius: 235,
      strength: 185,
      damping: 3.2,
      maxAffected: 12,
      presentationTag: 'environmental',
    },
    physicalClass: 'specialist',
    telegraph: { bark: 'warn', line: 'Anchor field winding. Break radius or move the hull.', cue: 'field_spool' },
    counterHint: 'Drop a bomb inside its ring — its well pulls the blast in.',
    behavior: 'slow command hull; drags a snare field that breaks when the hull dies or moves with it when thrown',
    bountyCr: 780, shipClass: 'gunship',
    loot: {
      creditsRange: [180, 520],
      drops: [
        { id: 'cmdty_alloys', chance: 0.5, qtyRange: [2, 6] },
        { id: 'cmdty_electronics', chance: 0.35, qtyRange: [1, 4] },
        { id: 'cmdty_quantum_cores', chance: 0.08, qtyRange: [1, 1] },
      ],
    },
  },
  // PQ-133.04: Foundry wave-ten ram. Reuses the live committed-brawler doctrine,
  // Bastion body and weapon/kill owners. Support comes from the wave's six budgeted
  // swarmers, never an unbudgeted reinforcement hook. Directional reflective armor
  // and external rear machinery require the shared surface/subsystem owners.
  // INF-025 implements the prow/stern split as authored directionalArmor on the shared
  // damage router; stern hits additionally fall on the standard aft drive-subsystem volume.
  {
    id: 'mirrorjaw_foreman', name: 'Mirrorjaw Foreman', kind: 'Mirrorjaw', shipId: 'ship_bastion',
    silhouette: 'bruiser_armor', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [4, 4],
    // DUST P6 (BS-7): the Foreman is the roster's committed ram and KEEPS the committed-ram
    // flight — at mass 420 (heavy band) interceptor_flyby flies the brawler_commit profile
    // (combatDoctrine.flightProfileFor), so the passes, cues and gun windows are unchanged —
    // but its DECLARED identity and its pilot mind no longer read "generic fourth brawler":
    // the raider mind (cunning duelist hunting the stern) replaces the shared rookie/bulwark
    // profile, and the row is data-distinct from every other heavyweight. Kilnback and Pallet
    // Jack keep brawler_commit (their rows live in their own canonical files).
    combatDoctrineId: 'interceptor_flyby',
    hull: 720, armor: 120, armorFlat: 2, shield: 160, shieldRegen: 0,
    cap: 240, capRegen: 26,
    maxSpeed: 96, accel: 52, turnRate: 0.55, collisionRadius: 32, mass: 420,
    weapons: [
      { id: 'wpn_concussion_cannon_m' },
      { id: 'wpn_pulse_laser_s', dmgOverride: 6, rofOverride: 2.4 },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 220, leashRadius: 2400 },
    // INF-025: the positioning problem. The mirror prow sheds head-on fire (frontMult) while the
    // exposed stern machinery takes bonus damage (rearMult), so circling or baiting a pass and
    // shooting the stern changes the outcome; face-tanking does not. Routed by the shared damage
    // router off hit geometry; rear hits additionally strike the aft drive subsystem volume.
    directionalArmor: { frontArcDeg: 150, frontMult: 0.25, rearArcDeg: 150, rearMult: 1.6 },
    // PQ-133.04 R4: the prow is authored SURFACE machinery, not just a damage multiplier. Within
    // the same 150° forward arc the directional armor already sheds, an eligible ricochet shot
    // BANKS off the mirror plate (surfaceResponseFor('plate') = reflect, the Foundry room's own
    // material); outside the arc the contact is ordinary armor and the shot is consumed. The
    // verdict is resolved per contact by src/combat/bossSurface.js off this authoring — the same
    // normalized-arc convention as resolveDirectionalArmor (+X local is the nose). Zero bounty and
    // no loot stay exactly as authored below.
    prowSurface: { arcDeg: 150, material: 'plate' },
    // SWARM-BOSSES-1 — the other half of "it cannot copy a rock": a thrown body's collision
    // damage lands three times as hard on the Foreman. `swarmBossTricks` stamps the live hull;
    // src/combat/damage.js reads the stamp (optional, so every other body is byte-identical).
    // Surface identity of the hull itself, so a physics-issued receipt at this body carries the
    // authored material instead of the shapeless default. Fail-closed elsewhere: an entity without
    // this stamp still resolves the verdict, but the kernel refuses the bank on a non-reflective
    // receipt — damage, never a fabricated bounce.
    surfaceMaterial: 'plate',
    physicalClass: 'specialist',
    telegraph: {
      bark: 'warn', cue: 'engine_flare',
      line: 'Foreman committing. Mirror prow sheds head-on fire — cross its charge and work the stern.',
    },
    counterHint: 'Cross its committed pass and shoot the stern through the slow turn; head-on fire sheds off the prow. Or throw a swarmer into the hull.',
    behavior: 'heavy committed ram; slow recovery turn, concussion pressure and six wave-owned escorts',
    // Zero pay is load-bearing: the survival boundary test pins boss kills at zero campaign
    // economy, and combat.js pays d.bountyCr/d.loot without a run-ownership gate. Open-route
    // foreman pay needs a cohort-scoped payout seam first — do not price this row directly.
    bountyCr: 0, shipClass: 'gunship',
    loot: null,
  },
  // PQ-133.07 (CRU-043): the Foundry FINALE. Wave thirty does not replay the wave-ten Foreman —
  // the Mirrorjaw core returns as the Forge Regent, under a wider crown than the Foreman's prow.
  //
  // It is a DIFFERENT PROBLEM, not a bigger health bar (master plan §14 "no HP inflation"): its
  // defensive numbers are the Foreman's, and what changed is the geometry and the gun.
  //   * directionalArmor / prowSurface arc 150° -> 180°: the crown sheds more of the head-on
  //     hemisphere, so the correct answer is to cross its committed pass and work the stern — a
  //     wider no-bank zone, not a thicker wall.
  //   * the light pulse repeater becomes a sustained furnace beam: the finale reads as the room's
  //     own heat turned on the player, matching the wave's "furnace control" identity.
  // The rotating crown / plate machinery is an authored presentation asset (GPU lane); the systems
  // identity, telegraph and kill geometry ship here. Zero pay and no loot stay as for the Foreman:
  // combat pays d.bountyCr/d.loot without a run-ownership gate, and this is a survival boss.
  {
    id: 'forge_regent', name: 'Forge Regent', kind: 'Regent', shipId: 'ship_bastion',
    silhouette: 'bruiser_armor', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [4, 4],
    // DUST P6 (BS-7): the Regent stops replaying the Foreman's doctrine. The light repeater is
    // gone; the furnace BEAM is a telegraphed lance — close under the crown, cue, land one long
    // burn, then PEEL while the crown hauls around. The peel beat IS the authored counterplay
    // ("cross the pass and work the stern"): the slow turn away is the punish window. The
    // wave-30 authored score still stamps its own doctrine (capital-boss/regent.js).
    combatDoctrineId: 'shield_breaker',
    hull: 720, armor: 120, armorFlat: 2, shield: 160, shieldRegen: 0,
    cap: 240, capRegen: 26,
    maxSpeed: 96, accel: 52, turnRate: 0.55, collisionRadius: 32, mass: 420,
    weapons: [
      { id: 'wpn_concussion_cannon_m' },
      { id: 'wpn_beam_laser_m' },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 220, leashRadius: 2400 },
    directionalArmor: { frontArcDeg: 180, frontMult: 0.2, rearArcDeg: 180, rearMult: 1.7 },
    prowSurface: { arcDeg: 180, material: 'plate' },
    surfaceMaterial: 'plate',
    // Presentation-only dressing for the render lane (src/render/forgeRegentCrown.js): the wider
    // crown the systems side authors as 180° directional armor reads in the room as a collar of
    // mirror plates rotating around the bow. Combat numbers stay untouched by this field.
    bossDressing: { kind: 'forge_crown' },
    physicalClass: 'specialist',
    telegraph: {
      bark: 'warn', cue: 'engine_flare',
      line: 'Forge Regent takes the furnace. Mirror crown wider than the Foreman — cross the pass and work the stern.',
    },
    counterHint: 'The crown sheds the whole front half. Cross its committed pass and shoot the stern, or bank a shot off the room plate into the exposed back.',
    behavior: 'finale committed ram under the furnace crown; wider mirror plate, sustained furnace beam and the room\'s own system',
    bountyCr: 0, shipClass: 'gunship',
    loot: null,
  },
  // SWARM-BOSSES-1 — the Pit's round-25 champion. The Anvil is the one boss that is not a
  // flight problem: a 2,400 t emplacement gun on the screen-wall floor. It carries no shield,
  // no dodge and no committed pass; its score (capital-boss/anvil.js) is all stationary
  // sectors. The authored answer lives in two optional data stamps the trick system applies:
  // `data.weaponDamageMult` (guns land at 8 %) and thrown-body momentum damage scaled by the
  // body's own mass and closing speed. Zero pay and no loot, like every survival champion.
  {
    id: 'the_anvil', name: 'The Anvil', kind: 'Anvil', shipId: 'ship_leviathan',
    silhouette: 'dreadnought_enemy', factionId: 'faction_reach',
    aiArchetype: 'miniboss_capital', levelRange: [8, 12],
    combatDoctrineId: 'capital_broadside',
    hull: 1200, armor: 0, armorFlat: 0, shield: 0, shieldRegen: 0,
    cap: 280, capRegen: 24,
    // Enough drive to be walked in through the gate; the score holds it at brake from the
    // first act, and 2,400 t does the rest of the "will not move" work.
    maxSpeed: 60, accel: 14, turnRate: 0.4, collisionRadius: 38, mass: 2400,
    weapons: [
      { id: 'wpn_autocannon_m', count: 3, turret: true },
      { id: 'wpn_flak_turret_s', count: 2, turret: true },
    ],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 220, leashRadius: 2600 },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn', cue: 'engine_flare',
      line: 'The Anvil is a floor gun. Guns barely scratch it — everything loose in the room is the weapon.',
    },
    counterHint: 'Throw the room into it: a rock, a container, an enemy, a torn plate. Momentum is the damage.',
    behavior: 'stationary 2,400 t emplacement; 8 % gun response, momentum-scaled thrown-body damage',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  // SWARM-07 B3 — the Brood champions (SWARM_EXPANSION §4 B3). Both are REAL combat entities:
  // they materialize through the same wave package path as the Foreman and hand their hull to
  // the authored score the wave owner starts (`capitalBoss:start`). Ordinary brood stay light
  // bodies in the second population; these two are its named set-pieces. Zero pay and no loot
  // for the same reason the Foreman and Regent carry none: combat pays d.bountyCr/d.loot without
  // a run-ownership gate, and a survival boss must not leak campaign economy.
  //
  // THE BROOD QUEEN. Not a bigger wasp — the room's mother. She is ponderous until the hunt:
  // the three egg sacs are her guns AND her weak points (turret mounts, destructible through
  // the ordinary subsystem machinery — a dead sac goes silent), and the sacs hang off her
  // stern so the weak arc and the mounts tell one story. Her flood is the brood cohort itself:
  // her wave's plan fields nothing but mites at full population.
  {
    id: 'brood_queen', name: 'Brood Queen', kind: 'Queen', shipId: 'ship_saucer',
    silhouette: 'drone_swarm', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [4, 4],
    combatDoctrineId: 'pack_pursuit',
    hull: 900, armor: 140, armorFlat: 2, shield: 0, shieldRegen: 0,
    cap: 300, capRegen: 30,
    maxSpeed: 92, accel: 30, turnRate: 1.0, collisionRadius: 34, mass: 520,
    weapons: [
      // The three sacs: each turret mount is a destructible subsystem (subsystems.turretHp),
      // so "break the sacs" is a literal verb — a dead mount goes silent through the ordinary
      // weaponBankReadiness gate, and she enters her last act spitting nothing.
      { id: 'wpn_plasma_cannon_m', count: 3, turret: true, dmgOverride: 9, rofOverride: 0.7 },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 260, leashRadius: 2400 },
    subsystems: { turretHp: 220 },
    // FB-020 weak-point pattern (the Iron Maw's prow rib), moved to her stern: the egg sacs
    // hang off the back — her back is the soft part, and the same arc the mounts occupy.
    weakPoint: {
      label: 'BROOD SAC', arcCenter: Math.PI, arcHalfWidth: 0.62,
      bonusMult: 1.55, hint: 'The sacs hang off her stern. Cross the lunge and work her back.',
    },
    physicalClass: 'specialist',
    telegraph: {
      bark: 'warn', cue: 'pd_curtain',
      line: 'The broodmother floods the room. Her sacs are the weak points — her own brood is ammunition.',
    },
    counterHint: 'The sacs are her guns and her soft arc — cross her committed lunge, work the stern, and feed the flood back to her.',
    behavior: 'broodmother: floods the room with mites, spits acid fans off three sac mounts, then hunts when the sacs are broken',
    bountyCr: 0, shipClass: 'gunship',
    loot: null,
  },
  //
  // THE TENDRIL. A giant segmented worm through the asteroid field — the head is this real
  // hull (a committed weave that cannot turn mid-pass), and its trailing body is the brood
  // engine's segment chain: light bodies that follow the head, split when a middle segment
  // dies, and collapse when the head does. Sling it into itself: feed the weave a rock.
  {
    id: 'brood_tendril', name: 'The Tendril', kind: 'Tendril', shipId: 'ship_hornet',
    silhouette: 'drone_swarm', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [4, 4],
    // DUST P6 (BS-7): the worm is not a fourth committed ram. Its fight is the brood's fight —
    // the head strikes in SHORT pack passes (tight strike band, quick extend) while the trailing
    // chain plays the swarm; swarm_pack gives the head the pack's synchronized pass rhythm and
    // the brood mind's bait/flank bias. The authored weave score still stamps its own doctrine
    // (capital-boss/tendril.js).
    combatDoctrineId: 'swarm_pack',
    hull: 640, armor: 100, armorFlat: 1, shield: 0, shieldRegen: 0,
    cap: 260, capRegen: 26,
    maxSpeed: 95, accel: 35, turnRate: 0.65, collisionRadius: 26, mass: 300,
    weapons: [
      // A light sting so the head is never free to ignore you between weaves — the body
      // trailing it is the real weapon.
      { id: 'wpn_pulse_laser_s', dmgOverride: 7, rofOverride: 1.6 },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 190, leashRadius: 2400 },
    physicalClass: 'specialist',
    telegraph: {
      bark: 'warn', cue: 'engine_flare',
      line: 'A worm works the field. It cannot turn mid-weave — put a rock on the line.',
    },
    counterHint: 'The weave is committed before it starts — sidestep and feed it a rock; break a middle segment and the body splits and hunts on its own.',
    behavior: 'segmented worm: committed weave passes with a trailing chain that splits when a mid segment dies and collapses when the head does',
    bountyCr: 0, shipClass: 'gunship',
    loot: null,
  },
  {
    id: 'scissorwake', name: 'Scissorwake', kind: 'Scissorwake', shipId: 'ship_hornet',
    silhouette: 'corsair_blade', factionId: 'faction_reach', aiArchetype: 'pirate',
    combatDoctrineId: 'scissorwake', levelRange: [2, 6],
    hull: 105, armor: 14, armorFlat: 1, shield: 25, shieldRegen: 0,
    cap: 160, capRegen: 20, maxSpeed: 220, accel: 240, turnRate: 3.8,
    collisionRadius: 17, mass: 28, weapons: [],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 120, leashRadius: 1800 },
    rareSpecialist: true, physicalClass: 'specialist', shipClass: 'fighter', bountyCr: 320,
    telegraph: { bark: 'warn', line: 'Cutter opening. Move the line or move the cutter.', cue: 'attach_spool' },
    counterHint: 'Move off its line, or throw the cutter itself.',
    behavior: 'light engineered cutter; locks one crossing, misses when displaced, exposes its side in recovery',
    loot: { creditsRange: [80, 180], drops: [{ id: 'cmdty_electronics', chance: 0.45, qtyRange: [1, 2] }] },
  },
  // ── W-COLOSSI (build_map row 547, expansion 07 §5) ─────────────────────────────────────
  // Six more named set-piece hulls the wave owner hands to an authored capital score. The law
  // they share: no health bar — the boss IS its physical parts. The score's plates tear off on
  // a held line and leave tetherable slabs; the mounts below are destructible turret
  // subsystems through the ordinary machinery; and the weak arc is authored where the body
  // says it should be. Zero pay and no loot for the same reason the other survival champions
  // carry none: combat pays d.bountyCr/d.loot without a run-ownership gate.
  //
  // NEST CARRIER — a Reach freighter gutted into a wasp nest (Charon custom: two belly doors,
  // the launch bays behind them, then the drive). Ponderous hauler; its guns are gunwale
  // mounts between the door tracks, and its "flood" is the score's wasp wing. The belly is
  // the soft arc: the doors and the bays behind them all live underneath.
  {
    id: 'nest_carrier', name: 'Nest Carrier', kind: 'Carrier', shipId: 'ship_atlas',
    silhouette: 'trader_haul', factionId: 'faction_reach',
    aiArchetype: 'miniboss_capital', levelRange: [8, 12],
    combatDoctrineId: 'capital_broadside',
    hull: 460, armor: 110, armorFlat: 2, shield: 0, shieldRegen: 0,
    cap: 260, capRegen: 24,
    maxSpeed: 58, accel: 22, turnRate: 0.45, collisionRadius: 30, mass: 520,
    weapons: [
      // Gunwale mounts between the door tracks — destructible through the ordinary turret
      // subsystem machinery. Kill a mount and that flank of the launch wash goes quiet.
      { id: 'wpn_autocannon_m', count: 2, turret: true },
    ],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 240, leashRadius: 2600 },
    // DUST P6 (BS-7): the nest's fight now phases on the gunwale mounts themselves — one mount
    // down is one flank of the launch wash quiet (edge 1), both down is the brood pouring out of
    // a bare hull (edge 2). These edges are also the act key for the NEST CARRIER broadside
    // variant — see CAPITAL_BROADSIDE_ACT_VARIANTS in src/ai/combatDoctrine.js, which matches
    // this exact edge authoring.
    subsystems: { turretHp: 180, phaseAtTurretsLost: [1, 2] },
    weakPoint: {
      label: 'BELLY DOORS', arcCenter: -Math.PI / 2, arcHalfWidth: 0.55,
      bonusMult: 1.45, hint: 'The nest is under the hull — work the doors off and the bays are open.',
    },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn', cue: 'pd_curtain',
      line: 'A Reach gut-job is birthing wasps. The belly doors are the nest — tear them and take the fight inside.',
    },
    counterHint: 'Latch a belly door and pull it free, then feed the nest its own wasps — every door and every wasp is ammunition.',
    behavior: 'gutted freighter nursery: belly launch washes, gunwale mounts, wasp wing; the belly is the soft arc',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  // CASKET WORM — the segmented derelict-worm first sighted at the Ceres wreck (07 §5: "cut
  // the middle for the pain loop"). A real hull that fights like the Tendril's grave-bred
  // cousin: committed slither passes, a trailing rake, and three armored segment plates —
  // fore, mid, aft — that tear free one at a time as ammunition. The mid segment covers the
  // drive, so cutting the middle literally slows the thing.
  {
    id: 'casket_worm', name: 'Casket Worm', kind: 'Worm', shipId: 'ship_ironback',
    silhouette: 'dreadnought_enemy', factionId: 'faction_reach',
    aiArchetype: 'brawler', levelRange: [4, 6],
    // DUST P6 (BS-7): the grave-worm does not trade passes — it GRINDS. pack_pursuit holds the
    // press ring without breakaways and answers a wounded segment with the pack's bounded
    // fallback toward cover ("cut the middle for the pain loop": the mid segment covers the
    // drive, and a crippled hull fights hurt rather than kiting). The authored slither score
    // still stamps its own doctrine (capital-boss/casket-worm.js).
    combatDoctrineId: 'pack_pursuit',
    hull: 560, armor: 100, armorFlat: 1, shield: 0, shieldRegen: 0,
    cap: 280, capRegen: 26,
    maxSpeed: 88, accel: 32, turnRate: 0.55, collisionRadius: 28, mass: 380,
    weapons: [
      // The head's bite-maw: a light spit so it is never free to ignore you between passes —
      // the body raking behind the head is the real weapon.
      { id: 'wpn_plasma_cannon_m', dmgOverride: 8, rofOverride: 0.8 },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 190, leashRadius: 2600 },
    weakPoint: {
      label: 'MID SEGMENT', arcCenter: Math.PI, arcHalfWidth: 0.5,
      bonusMult: 1.35, hint: 'Cut the middle — the tail half keeps the pain loop.',
    },
    physicalClass: 'specialist',
    telegraph: {
      bark: 'warn', cue: 'engine_flare',
      line: 'A derelict worm works the grave. The segments are separate — cut the middle and feed the rest to itself.',
    },
    counterHint: 'Every segment plate is ammunition — tear the middle out from under it and throw it back at the head.',
    behavior: 'segmented derelict worm: committed slither passes, trailing rake, three tearable segment plates',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  // FURNACE MAW — the Vesta furnace that learned to eat ships (07 §5: "radiator plates,
  // the feeding cavity — the hot plates ignite spores"). A squat industrial eater that
  // opens its belly cavity to feed; the radiator plates hanging off its flanks are the
  // armor you rip, and the cavity behind them is the weak arc you feed.
  {
    id: 'furnace_maw', name: 'Furnace Maw', kind: 'Furnace', shipId: 'ship_ironback',
    silhouette: 'bruiser_armor', factionId: 'faction_pitborn',
    aiArchetype: 'miniboss_capital', levelRange: [8, 12],
    combatDoctrineId: 'capital_broadside',
    hull: 680, armor: 150, armorFlat: 3, shield: 80, shieldRegen: 0,
    cap: 300, capRegen: 28,
    maxSpeed: 62, accel: 26, turnRate: 0.5, collisionRadius: 34, mass: 560,
    weapons: [
      // Jaw-mount chew guns — three destructible turrets ringing the mouth.
      { id: 'wpn_plasma_cannon_m', count: 3, turret: true, dmgOverride: 9, rofOverride: 0.7 },
      { id: 'wpn_flak_turret_s', defensiveOnly: true },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 220, leashRadius: 2600 },
    // DUST P6 (BS-7): the furnace phases on its JAWS — one chew mount cold is the radiator
    // trouble starting (edge 1), all three dead is a starving desperation battery (edge 3). These
    // edges are also the act key for the FURNACE MAW broadside variant — see
    // CAPITAL_BROADSIDE_ACT_VARIANTS in src/ai/combatDoctrine.js, which matches this exact edge
    // authoring.
    subsystems: { turretHp: 200, phaseAtTurretsLost: [1, 3] },
    weakPoint: {
      label: 'FEEDING CAVITY', arcCenter: 0, arcHalfWidth: 0.5,
      bonusMult: 1.5, hint: 'The maw is the way in — a hot plate fed back to it is the best ammunition in the room.',
    },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn', cue: 'broadside_charge',
      line: 'The furnace is eating. Its radiator plates glow — rip them loose and feed them back.',
    },
    counterHint: 'Rip a radiator plate and feed it to the maw — the cavity only opens to feed, and the hot plates are the best ammunition in the room.',
    behavior: 'industrial furnace eater: thermal blooms, committed feeding passes, tearable radiator plates and a mouth weak arc',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  // YARDMASTER — the Pitborn's Katamari colossus: a magnet core wearing a ball of accreted
  // wreck (07 §5: "accreted wreck pieces, piece by piece — the magnet core last"). The
  // score's plates are the biggest accreted chunks; the core is the deepest tear. Its flak
  // mounts are junk guns bolted into the pile — destructible like everything it wears.
  {
    id: 'yardmaster', name: 'The Yardmaster', kind: 'Yardmaster', shipId: 'ship_colossus',
    silhouette: 'bruiser_armor', factionId: 'faction_pitborn',
    aiArchetype: 'miniboss_capital', levelRange: [10, 14],
    combatDoctrineId: 'capital_broadside',
    hull: 980, armor: 160, armorFlat: 2, shield: 0, shieldRegen: 0,
    cap: 340, capRegen: 30,
    maxSpeed: 70, accel: 40, turnRate: 0.7, collisionRadius: 40, mass: 680,
    weapons: [
      // Junk guns bolted into the pile — each mount is a destructible turret subsystem.
      { id: 'wpn_flak_turret_s', count: 3, turret: true },
      { id: 'wpn_concussion_cannon_m' },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 210, leashRadius: 2800 },
    subsystems: { turretHp: 200 },
    weakPoint: {
      label: 'MAGNET CORE', arcCenter: Math.PI, arcHalfWidth: 0.42,
      bonusMult: 1.5, hint: 'The core is the heart under the pile — strip it piece by piece.',
    },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn', cue: 'broadside_charge',
      line: 'The Yardmaster is rolling wreckage. Every piece of it is ammunition — take it apart.',
    },
    counterHint: 'The ball is held together by one magnet core — rip the accreted pieces, throw them back, and take the core last.',
    behavior: 'accreted wreck ball: committed rolling passes, magnet sweeps, piece-by-piece teardown with the core deepest',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  // ADJUDICATOR 44-C — a Helix paperwork capital that fights by closing the room around you
  // (07 §5: "seal emitters, the seizure clamp, the gate weld"). Ref-file voice, interdict
  // geometry: seal emitters on the flanks, a bow seizure clamp, and the last act literally
  // welds the exit. The clamp and the emitters are the parts — the torn clamp slab is the
  // best thing in the room to throw.
  {
    id: 'adjudicator_44c', name: 'Adjudicator 44-C', kind: 'Adjudicator', shipId: 'ship_warden',
    silhouette: 'patrol_interdict', factionId: 'faction_helix',
    aiArchetype: 'miniboss_capital', levelRange: [10, 14],
    combatDoctrineId: 'capital_broadside',
    hull: 640, armor: 140, armorFlat: 2, shield: 200, shieldRegen: 12,
    cap: 320, capRegen: 30,
    maxSpeed: 74, accel: 30, turnRate: 0.6, collisionRadius: 30, mass: 420,
    weapons: [
      // Seal emitters — ion lances on destructible mounts; a dead emitter loses its rail.
      { id: 'wpn_emp_disruptor_m', count: 2, turret: true },
      { id: 'wpn_pulse_laser_m' },
    ],
    aiDoctrine: { defaultActivity: 'attack_run', roe: 'weapons_free', preferredRange: 230, leashRadius: 2800 },
    subsystems: { turretHp: 170 },
    weakPoint: {
      label: 'SEAL HOUSING', arcCenter: Math.PI, arcHalfWidth: 0.5,
      bonusMult: 1.4, hint: 'The emitters sit in the stern housing — the audit papers are thin back there.',
    },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn', cue: 'lawful_interdict',
      line: 'Adjudicator 44-C declares the lane closed for audit. The seal emitters and the clamp are detachable — the paperwork is not.',
    },
    counterHint: 'Tear the seal emitters to kill the rails, then pull the seizure clamp — its own clamp is the best thing in the room to throw.',
    behavior: 'gate official: rail lanes, committed seizure runs, clamp that welds the room shut; all its hardware detaches',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  // HIVE-HULK — the deep-tide capital the bloom moved into (07 §5: "coupling nodes, armour
  // plates, bay doors, the core node — nodes kill a panic cascade, bays are full of mites,
  // the armour is T4 ammunition"). The largest parts pile outside the Iron Maw: four tearable
  // plates including two coupling nodes that share the line-tether cover — both must come
  // free before the hulk's spool is bare — plus the bay doors, which are rope-only: the
  // hulk never sheds its own hoard.
  {
    id: 'hive_hulk', name: 'Hive-Hulk', kind: 'Hulk', shipId: 'ship_leviathan',
    silhouette: 'dreadnought_enemy', factionId: 'faction_reach',
    aiArchetype: 'miniboss_capital', levelRange: [12, 16],
    combatDoctrineId: 'capital_broadside',
    hull: 1100, armor: 180, armorFlat: 3, shield: 0, shieldRegen: 0,
    cap: 380, capRegen: 32,
    maxSpeed: 52, accel: 18, turnRate: 0.4, collisionRadius: 44, mass: 720,
    weapons: [
      // Mite-spitters grown over four old mounts — destructible turret subsystems.
      { id: 'wpn_plasma_cannon_m', count: 4, turret: true, dmgOverride: 10, rofOverride: 0.6 },
    ],
    aiDoctrine: { defaultActivity: 'reposition', roe: 'weapons_free', preferredRange: 260, leashRadius: 3000 },
    subsystems: { turretHp: 240 },
    weakPoint: {
      label: 'CORE NODE', arcCenter: -Math.PI / 2, arcHalfWidth: 0.45,
      bonusMult: 1.5, hint: 'The bloom keeps its heart amidships under the bays — strip to it.',
    },
    physicalClass: 'terrain',
    telegraph: {
      bark: 'warn', cue: 'pd_curtain',
      line: 'Something moved into that hulk. Coupling nodes, armour, bay doors — it is all parts, and it is all ammunition.',
    },
    counterHint: 'Cut the coupling nodes to panic the hoard, tear the armour belt, and rope the bay doors — the hulk never gives a part up on its own.',
    behavior: 'bloom-colonized capital: ion node cascades, armour plates, mite bays, the deepest parts pile in the roster',
    bountyCr: 0, shipClass: 'capital',
    loot: null,
  },
  LAST_ARGUMENT_ENEMY,
  KILNBACK_ENEMY,
  MOTH_ENEMY,
  PALLET_JACK_ENEMY,
  ...IRON_KRAKEN_ENEMIES,
];

export const ENEMY_BY_ID = frozenIndex(ENEMY_TYPES);

// Frozen rows that join ENEMY_TYPES from other modules cannot grow a field. Their short
// kind lives here so an arrow never prints the article or the leading adjective.
const KIND_BY_ID = Object.freeze({
  last_argument: 'Argument',
  kilnback: 'Kilnback',
  mothlight: 'Mothlight',
  pallet_jack: 'Pallet',
  enemy_iron_kraken: 'Kraken',
  enemy_iron_kraken_colossus: 'Colossus',
});
const KIND_ARTICLE = /^(?:the|a|an)$/i;

/** The short kind a stranger reads on an edge arrow or the radar. An authored word wins;
 *  otherwise the last word of the name, never the article "The". */
export function enemyKindWord(row) {
  const id = row && typeof row === 'object' ? row.id : '';
  const authored = (row && typeof row === 'object' && typeof row.kind === 'string' && row.kind.trim())
    || KIND_BY_ID[id]
    || '';
  if (authored && !KIND_ARTICLE.test(authored)) return authored;
  const name = typeof row === 'string' ? row : (row && row.name) || '';
  const words = String(name).replace(/['"]/g, '').split(/\s+/).filter(Boolean);
  for (let i = words.length - 1; i >= 0; i -= 1) {
    if (!KIND_ARTICLE.test(words[i])) return words[i];
  }
  return '';
}

// One column table per field consumers read (FH1 pack-derived-tables), built once at load in
// row order; a reader's own defaulting stays at its read. ENEMY_KIND_WORD_BY_ID needs the
// function and KIND_BY_ID above it, so it lives here, after them.
export const ENEMY_NAME_BY_ID = frozenIndex(ENEMY_TYPES, (e) => e.id, (e) => e.name);
export const ENEMY_MASS_BY_ID = frozenIndex(ENEMY_TYPES, (e) => e.id, (e) => e.mass);
export const ENEMY_KIND_WORD_BY_ID = frozenIndex(ENEMY_TYPES, (e) => e.id, (e) => enemyKindWord(e));

// ── DUST P6 (BS-7): authored Enemy Mind archetypes ─────────────────────────────
// The 9-verb utility mind (src/ai/enemyMind) reads a pilot's personality from this
// doctrine-keyed table, authored next to the fiction it describes. Precedence per pilot:
// per-entity trait overrides (fixtures) > this table > the constructor profile
// (production default 'crew'). Traits are BASE values — the runtime still draws the same
// seven seeded variations around them, so no RNG stream changes. `weights` are verb-weight
// overrides on the shared mind tuning (validated against ENEMY_MIND_TUNING keys): they shape
// WHICH verbs win, never hull points, damage, or aim. Unlisted doctrines keep the constructor
// profile unchanged (interceptor_flyby stays 'raider', ranged_disengager stays 'veteran').
export const ENEMY_MIND_ARCHETYPES = Object.freeze({
  // THE BROOD — swarm_pack (wasp packs via ENEMY_DOCTRINE_OVERRIDES, brood wings, the Tendril's
  // head). Many light hulls, one mind: they orbit the pack ring, offer chases, and never hold
  // one lane long. Bait and flank lead; commitment is deliberately flickering.
  swarm_pack: Object.freeze({
    label: 'brood',
    traits: Object.freeze({ courage: 0.58, discipline: 0.40, loyalty: 0.55, cunning: 0.80, aggression: 0.76, patience: 0.34 }),
    weights: Object.freeze({
      pressBase: 0.34,      // the ring works as a pack, not as duelists holding a lane
      flankBase: 0.47,      // crossing lanes are the pack's whole geometry
      baitBase: 0.40,       // a light hull offering a chase is brood tactics
      withdrawBase: 0.20,   // a spent wasp cycles out without drama
      switchMargin: 0.09,   // flick between verbs — the swarm reads as restless
      minCommit: 0.70,      // short commitments, quick re-positioning
      occupiedLanePenalty: 0.62, // scatter wide: lane-mates fan out instead of queueing
    }),
  }),
  // THE GRINDER — pack_pursuit (brood queen, Casket Worm, swarm-mode pursuers). Heavy hulls
  // that grind: press the ring, read a chase and punish it, commit slowly and for the long
  // haul. No feints, few breaks — the grind IS the pressure.
  pack_pursuit: Object.freeze({
    label: 'grinder',
    traits: Object.freeze({ courage: 0.74, discipline: 0.70, loyalty: 0.78, cunning: 0.52, aggression: 0.82, patience: 0.86 }),
    weights: Object.freeze({
      pressBase: 0.56,      // the press ring is home
      punishBase: 0.92,     // a chased wingmate is a free kill — grinders read pursuit
      withdrawBase: 0.18,   // stubborn: pressure does not easily buy distance
      minCommit: 1.60,      // slow, long commitments
      switchMargin: 0.21,   // and slow to abandon one
      retentionBonus: 0.10,
      withdrawFear: 0.72,   // fear must climb high before the grind relents
    }),
  }),
  // THE SPECTER — ranged_stalker (Quiet Ghost). A skirmisher that works the flank, spends its
  // one shot, and is gone before the answer arrives. Flank-and-withdraw replaces any press.
  ranged_stalker: Object.freeze({
    label: 'specter',
    traits: Object.freeze({ courage: 0.48, discipline: 0.74, loyalty: 0.44, cunning: 0.86, aggression: 0.40, patience: 0.82 }),
    weights: Object.freeze({
      pressBase: 0.28,      // never the hull that holds attention
      flankBase: 0.52,      // the next volley always arrives from a new bearing
      withdrawBase: 0.32,   // disengaging after the shot is the identity, not cowardice
      survivalWeight: 0.95, // a found ghost is a dead ghost
      cunningWeight: 0.42,  // cunning drives the plan — it is all timing
      switchMargin: 0.12,
    }),
  }),
  // THE BULWARK — brawler_commit (Bruiser line, Mirrorjaw Foreman). No feints, no flight:
  // hold the attention, commit the mass, punish the overshoot. Slow to commit and slower to
  // let go — the readable heaviness IS the counterplay window.
  brawler_commit: Object.freeze({
    label: 'bulwark',
    traits: Object.freeze({ courage: 0.82, discipline: 0.56, loyalty: 0.50, cunning: 0.34, aggression: 0.88, patience: 0.74 }),
    weights: Object.freeze({
      pressBase: 0.56,      // the whole point of the hull
      punishBase: 0.86,     // an overshoot is prey
      baitBase: 0.16,       // a bulwark does not pretend to run
      withdrawBase: 0.16,   // or leave
      minCommit: 1.50,      // committed means committed
      switchMargin: 0.19,
      retentionBonus: 0.09,
    }),
  }),
});

/** DUST P6: the authored mind archetype for a combat doctrine id, or null (constructor profile). */
export function enemyMindArchetypeFor(combatDoctrineId) {
  return ENEMY_MIND_ARCHETYPES[String(combatDoctrineId)] || null;
}

/**
 * Row 463 elite-intent vocabulary: the hulls a player must be able to read before they fire —
 * authored bosses (isBoss / encounterBoss / missionBoss spawn marks), remembered aces, nemesis
 * rivals, and archetype rare specialists. Doctrine-driven combatants already telegraph through
 * combatDoctrine; this predicate names the elite set that can fire with no doctrine tell at all.
 * Pure read — never mutates the entity.
 */
export function isEliteCombatant(entity) {
  const data = entity && entity.data;
  if (!data || typeof data !== 'object') return false;
  if (data.boss?.kind === 'sector' || data.encounterBoss != null) return true;
  if (data.aceMemory || data.nemesis) return true;
  const def = ENEMY_BY_ID.get(data.lootTableId || data.enemyTypeId);
  return !!(def && def.rareSpecialist === true);
}
