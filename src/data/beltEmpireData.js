// src/data/beltEmpireData.js — Deep Strategy, Subterranean Engineering & Belt Empire Data Catalogs.
// Pure, deeply frozen game data with zero side effects and zero UI/Three.js imports.
// Combines Mindustry supply logistics, Alpha Centauri doctrine/engineering depth, SimCity heat/power
// coupling, and StarCraft fleet command structures for SpaceFace's two-tier asteroid gameplay.

// ---------------------------------------------------------------------------
// 1. Subterranean Synergies & Directives
// ---------------------------------------------------------------------------

export const SUBTERRANEAN_SYNERGY_RULES = Object.freeze({
  cryoRadius: 2,
  cryoCoolingPerUnit: 4.5,
  cryoMaxCooling: 13.5,
  cryoOverdriveSpeedBonus: 0.18,
  braceRadius: 2,
  braceStabilitySpeedBonus: 0.12,
  resonatorRadius: 2,
  resonatorYieldBonus: 0.25,
  capacitorCapacityMwS: 240,
  capacitorMaxDischargeMw: 10,
  massDriverLinkBoostPerMin: 36,
});

export const SITE_DIRECTIVES = Object.freeze([
  Object.freeze({
    id: 'standard',
    name: 'Steady',
    short: 'Steady',
    tag: 'STD',
    tone: 'cyan',
    speedMult: 1.0,
    powerDrawMult: 1.0,
    heatMult: 1.0,
    signatureMult: 1.0,
    yieldBonus: 0.0,
    summary: 'Normal pace. Nothing gained, nothing risked.',
  }),
  Object.freeze({
    id: 'overclock_burn',
    name: 'Run hot',
    short: 'Run hot',
    tag: 'OC',
    tone: 'coral',
    speedMult: 1.35,
    powerDrawMult: 1.25,
    heatMult: 1.4,
    signatureMult: 1.45,
    yieldBonus: 0.0,
    summary: 'Machines work 35% faster, make 40% more heat and are easier for raiders to find.',
  }),
  Object.freeze({
    id: 'stealth_dampened',
    name: 'Run quiet',
    short: 'Run quiet',
    tag: 'STL',
    tone: 'mint',
    speedMult: 0.85,
    powerDrawMult: 0.85,
    heatMult: 0.75,
    signatureMult: 0.45,
    yieldBonus: 0.0,
    summary: 'Much harder for raiders to find and 25% cooler, for 15% less work.',
  }),
  Object.freeze({
    id: 'conservation_annuity',
    name: 'Spare the veins',
    short: 'Spare veins',
    tag: 'CON',
    tone: 'gold',
    speedMult: 0.95,
    powerDrawMult: 0.8,
    heatMult: 0.8,
    signatureMult: 0.8,
    yieldBonus: 0.22,
    summary: 'Gentle digging: veins pay 22% more and machines draw 20% less power.',
  }),
  Object.freeze({
    id: 'cryo_superconduct',
    name: 'Run cold',
    short: 'Run cold',
    tag: 'CRY',
    tone: 'sky',
    speedMult: 1.25,
    powerDrawMult: 0.82,
    heatMult: 0.9,
    signatureMult: 0.9,
    yieldBonus: 0.1,
    summary: 'Needs a cryo condenser or cold rock: 25% faster, 10% more ore, less power lost.',
  }),
]);

export const SITE_DIRECTIVE_BY_ID = new Map(SITE_DIRECTIVES.map((d) => [d.id, d]));

// ---------------------------------------------------------------------------
// 2. Subterranean Geological Anomalies ("Mine Now vs. Tap Forever" Deep Puzzle)
// ---------------------------------------------------------------------------

export const SUBTERRANEAN_ANOMALIES = Object.freeze([
  Object.freeze({
    id: 'pressurized_geode',
    name: 'Crystal geode',
    kind: 'crystal',
    bonusType: 'value_aura',
    magnitude: 0.2,
    lumpLoot: Object.freeze({ cmdty_crystal_lumin: 2, cmdty_crystal_silica: 3 }),
    summary: 'Leave the shell whole beside an extractor and the rock works 20% better. Crack it open for the crystals.',
  }),
  Object.freeze({
    id: 'cryo_brine_aquifer',
    name: 'Brine pocket',
    kind: 'cryo',
    bonusType: 'cooling_aura',
    magnitude: 5.5,
    lumpLoot: Object.freeze({ cmdty_ice_water: 5, cmdty_volatiles: 2 }),
    summary: 'A pocket of freezing brine. Left sealed, it cools the chambers beside it.',
  }),
  Object.freeze({
    id: 'ancient_slag_pocket',
    name: 'Fused core',
    kind: 'metal',
    bonusType: 'structural_brace',
    magnitude: 1.0,
    lumpLoot: Object.freeze({ cmdty_ore_titanium: 3, cmdty_ore_copper: 4 }),
    summary: 'A lump of fused nickel and titanium. Left alone, it holds the roof up around it.',
  }),
  Object.freeze({
    id: 'xenium_core_fissure',
    name: 'Humming fissure',
    kind: 'exotic',
    bonusType: 'power_aura',
    magnitude: 8,
    lumpLoot: Object.freeze({ cmdty_ore_platinoid: 2, cmdty_exotic_xenium: 1 }),
    summary: 'A magnetic crack. A Resonator or a Core touching it draws 8 MW from it.',
  }),
  Object.freeze({
    id: 'thermal_vent_chimney',
    name: 'Heat chimney',
    kind: 'vent',
    bonusType: 'heat_vent',
    magnitude: 4.0,
    lumpLoot: Object.freeze({ cmdty_gas_hydrogen: 4, cmdty_silicate: 5 }),
    summary: 'A porous shaft that carries waste heat out to space for as long as it is unbroken.',
  }),
  Object.freeze({
    id: 'ferrite_mag_lode',
    name: 'Magnet lode',
    kind: 'magnetic',
    bonusType: 'link_boost',
    magnitude: 10,
    lumpLoot: Object.freeze({ cmdty_ore_iron: 8, cmdty_ore_bronzium: 3 }),
    summary: 'A natural iron conductor. Cargo lanes beside it move 10 more units a minute.',
  }),
]);

export const SUBTERRANEAN_ANOMALY_BY_ID = new Map(SUBTERRANEAN_ANOMALIES.map((a) => [a.id, a]));

// ---------------------------------------------------------------------------
// 3. Twelve Orbital Belt Megastructures (Tiers 1-4)
// ---------------------------------------------------------------------------

export const BELT_ORBITAL_STRUCTURES = Object.freeze({
  turret: Object.freeze({
    id: 'turret',
    tier: 1,
    name: 'Turret',
    short: 'Turret',
    role: 'defense',
    cost: Object.freeze({ cmdty_alloys: 2, cmdty_electronics: 1 }),
    altCost: Object.freeze({ cmdty_ore_iron: 5, cmdty_ore_titanium: 2 }),
    podRiskReduction: 0.035,
    defenseRating: 25,
    powerDeltaMw: -1,
    summary: 'A gun on the rock. Adds 25 guard and loses you fewer couriers.',
  }),
  sensor: Object.freeze({
    id: 'sensor',
    tier: 1,
    name: 'Beacon',
    short: 'Beacon',
    role: 'logistics',
    cost: Object.freeze({ cmdty_electronics: 2, cmdty_silicate: 2 }),
    altCost: Object.freeze({ cmdty_silicate: 4, cmdty_ore_copper: 2 }),
    podRiskReduction: 0.025,
    turnaroundBonus: 0.08,
    defenseRating: 10,
    powerDeltaMw: -1,
    summary: 'Guides couriers in: they turn round 8% faster.',
  }),
  solar_sail: Object.freeze({
    id: 'solar_sail',
    tier: 1,
    name: 'Solar sail',
    short: 'Solar',
    role: 'power',
    cost: Object.freeze({ cmdty_purified_silica: 2, cmdty_refined_metals: 2 }),
    altCost: Object.freeze({ cmdty_silicate: 6, cmdty_ore_copper: 3 }),
    defenseRating: 5,
    powerDeltaMw: 8,
    summary: 'A sail in full sun. Adds 8 MW to the rock.',
  }),
  drone_dock: Object.freeze({
    id: 'drone_dock',
    tier: 1,
    name: 'Drone berth',
    short: 'Berth',
    role: 'fleet',
    cost: Object.freeze({ cmdty_refined_metals: 3, cmdty_electronics: 2 }),
    altCost: Object.freeze({ cmdty_ore_iron: 8, cmdty_ore_copper: 4 }),
    defenseRating: 8,
    powerDeltaMw: -2,
    droneSlotsBonus: 2,
    summary: 'Room for two more drones.',
  }),
  mass_relay: Object.freeze({
    id: 'mass_relay',
    tier: 2,
    name: 'Mass relay',
    short: 'Relay',
    role: 'logistics',
    cost: Object.freeze({ cmdty_alloys: 3, cmdty_comp_circuitry: 1, cmdty_control_unit: 1 }),
    altCost: Object.freeze({ cmdty_refined_metals: 8, cmdty_electronics: 4 }),
    defenseRating: 12,
    powerDeltaMw: -4,
    linkRangeMult: 1.75,
    linkRateBonusPerMin: 24,
    summary: 'Lines from this rock carry 24 more units a minute and reach 1.75 times as far.',
  }),
  shield_dome: Object.freeze({
    id: 'shield_dome',
    tier: 2,
    name: 'Shield',
    short: 'Shield',
    role: 'defense',
    cost: Object.freeze({ cmdty_comp_hullplate: 2, cmdty_comp_circuitry: 1, cmdty_fuel_cells: 1 }),
    altCost: Object.freeze({ cmdty_alloys: 5, cmdty_electronics: 4 }),
    defenseRating: 60,
    podRiskReduction: 0.05,
    stormImmune: true,
    powerDeltaMw: -6,
    summary: 'Adds 60 guard, loses you fewer couriers and keeps belt storms off the rock.',
  }),
  storage_silo: Object.freeze({
    id: 'storage_silo',
    tier: 2,
    name: 'Silo',
    short: 'Silo',
    role: 'logistics',
    cost: Object.freeze({ cmdty_comp_hullplate: 2, cmdty_regocrete: 3 }),
    altCost: Object.freeze({ cmdty_refined_metals: 6, cmdty_silicate: 8 }),
    defenseRating: 6,
    powerDeltaMw: 0,
    storageBonusU: 300,
    summary: 'Room for 300 more units of stock.',
  }),
  refinery_barge: Object.freeze({
    id: 'refinery_barge',
    tier: 2,
    name: 'Casting barge',
    short: 'Barge',
    role: 'industry',
    cost: Object.freeze({ cmdty_regocrete: 4, cmdty_refined_metals: 3, cmdty_control_unit: 1 }),
    altCost: Object.freeze({ cmdty_ore_iron: 10, cmdty_silicate: 10 }),
    defenseRating: 8,
    powerDeltaMw: -3,
    passiveRegocretePerMin: 1.5,
    summary: 'Casts 1.5 regocrete a minute from the dust around the rock.',
  }),
  trade_terminal: Object.freeze({
    id: 'trade_terminal',
    tier: 3,
    name: 'Trading post',
    short: 'Post',
    role: 'commerce',
    cost: Object.freeze({ cmdty_comp_circuitry: 2, cmdty_control_unit: 2, cmdty_alloys: 3 }),
    altCost: Object.freeze({ cmdty_electronics: 6, cmdty_alloys: 6 }),
    defenseRating: 18,
    powerDeltaMw: -4,
    salePriceMult: 1.15,
    turnaroundBonus: 0.12,
    summary: 'Traders dock at the rock itself: sales pay 15% more and couriers turn round 12% faster.',
  }),
  flak_battery: Object.freeze({
    id: 'flak_battery',
    tier: 3,
    name: 'Flak ring',
    short: 'Flak',
    role: 'defense',
    cost: Object.freeze({ cmdty_alloys: 4, cmdty_comp_hullplate: 3, cmdty_munitions: 3 }),
    altCost: Object.freeze({ cmdty_alloys: 8, cmdty_refined_metals: 8 }),
    defenseRating: 75,
    podRiskReduction: 0.06,
    powerDeltaMw: -4,
    summary: 'A ring of heavy guns. Adds 75 guard.',
  }),
  cryo_radiator_array: Object.freeze({
    id: 'cryo_radiator_array',
    tier: 3,
    name: 'Radiator wings',
    short: 'Radiators',
    role: 'thermal',
    cost: Object.freeze({ cmdty_alloys: 3, cmdty_purified_silica: 4, cmdty_ice_water: 2 }),
    altCost: Object.freeze({ cmdty_refined_metals: 6, cmdty_ice_water: 4 }),
    defenseRating: 8,
    powerDeltaMw: -2,
    thermalSinkBonus: 12,
    summary: 'Big radiators that carry the heat of the machines inside out to space.',
  }),
  orbital_shipyard: Object.freeze({
    id: 'orbital_shipyard',
    tier: 4,
    name: 'Drydock',
    short: 'Drydock',
    role: 'fleet',
    cost: Object.freeze({ cmdty_quantum_cores: 1, cmdty_comp_hullplate: 4, cmdty_control_unit: 3 }),
    altCost: Object.freeze({ cmdty_comp_circuitry: 3, cmdty_alloys: 8 }),
    defenseRating: 50,
    powerDeltaMw: 12,
    droneSlotsBonus: 4,
    hullRepairPerMin: 8,
    summary: 'The top of the tree: 12 MW, four more drones, and repairs for friendly ships nearby.',
  }),
});

export const BELT_ORBITAL_STRUCTURE_LIST = Object.freeze(Object.values(BELT_ORBITAL_STRUCTURES));

// ---------------------------------------------------------------------------
// 4. Autonomous Belt Fleet Drones
// ---------------------------------------------------------------------------

export const BELT_DRONE_TYPES = Object.freeze({
  harvester: Object.freeze({
    id: 'harvester',
    name: 'Harvester drone',
    short: 'Harvester',
    cost: Object.freeze({ cmdty_refined_metals: 2, cmdty_electronics: 1 }),
    altCost: Object.freeze({ cmdty_ore_iron: 5, cmdty_silicate: 4 }),
    harvestRatePerMin: 4.5,
    rangeWu: 1100,
    defenseRating: 4,
    summary: 'Flies to unclaimed rocks nearby and brings their ore back to this claim.',
  }),
  shuttle: Object.freeze({
    id: 'shuttle',
    name: 'Shuttle drone',
    short: 'Shuttle',
    cost: Object.freeze({ cmdty_alloys: 2, cmdty_fuel_cells: 1, cmdty_electronics: 1 }),
    altCost: Object.freeze({ cmdty_refined_metals: 5, cmdty_silicate: 5 }),
    linkBoostPerMin: 12,
    podSpeedBonus: 0.1,
    defenseRating: 4,
    summary: 'Lines from this rock carry 12 more units a minute and couriers run 10% faster.',
  }),
  patrol: Object.freeze({
    id: 'patrol',
    name: 'Patrol drone',
    short: 'Patrol',
    cost: Object.freeze({ cmdty_alloys: 2, cmdty_electronics: 2, cmdty_munitions: 1 }),
    altCost: Object.freeze({ cmdty_ore_iron: 6, cmdty_ore_titanium: 2 }),
    defenseRating: 20,
    podRiskReduction: 0.02,
    summary: 'Circles your claims and meets raiders. Adds 20 guard.',
  }),
});

export const BELT_DRONE_TYPE_LIST = Object.freeze(Object.values(BELT_DRONE_TYPES));

// ---------------------------------------------------------------------------
// 5. Interior Subterranean Blueprint Library (Mindustry-Style Schematics)
// ---------------------------------------------------------------------------
// Coordinates are relative to (anchorCol, anchorRow) and support 0/90/180/270 rotation.

export const ASTEROID_BLUEPRINTS = Object.freeze([
  Object.freeze({
    id: 'bp_starter_pocket',
    name: 'Starter pocket',
    tag: 'EXT',
    tier: 1,
    powerNetMw: 2,
    summary: 'A Core, an extractor and a cargo port on one cable and one lane. It mines at once.',
    cells: Object.freeze([
      Object.freeze({ dc: 0, dr: 0, machineId: 'sm_massline_core', power: true, lane: true }),
      Object.freeze({ dc: -1, dr: 1, machineId: 'sm_extractor', power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 1, machineId: null, power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 2, machineId: 'sm_cargo_port', power: true, lane: true }),
    ]),
  }),
  Object.freeze({
    id: 'bp_smelter_crucible',
    name: 'Two extractors and a smelter',
    tag: 'SMELT',
    tier: 1,
    powerNetMw: -10,
    summary: 'Two extractors feeding an iron smelter along one cargo lane.',
    cells: Object.freeze([
      Object.freeze({ dc: -1, dr: 0, machineId: 'sm_extractor', power: true, lane: true }),
      Object.freeze({ dc: 1, dr: 0, machineId: 'sm_extractor', power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 0, machineId: null, power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 1, machineId: 'sm_refinery', mode: 'sr_smelt_iron', power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 2, machineId: 'sm_cargo_port', power: true, lane: true }),
    ]),
  }),
  Object.freeze({
    id: 'bp_cryo_foundry',
    name: 'Alloy and hull plate foundry',
    tag: 'FAB',
    tier: 2,
    powerNetMw: -18,
    summary: 'A Smelter blends alloys and a Press makes hull plate on the same lane.',
    cells: Object.freeze([
      Object.freeze({ dc: 0, dr: 0, machineId: null, power: true, lane: true }),
      Object.freeze({ dc: 1, dr: 0, machineId: 'sm_refinery', mode: 'sr_blend_alloys', power: true, lane: true }),
      Object.freeze({ dc: -1, dr: 0, machineId: 'sm_fabricator', mode: 'sr_fab_hullplate', power: true, lane: true }),
    ]),
  }),
  Object.freeze({
    id: 'bp_capacitor_spine',
    name: 'Gas power plant',
    tag: 'PWR',
    tier: 2,
    powerNetMw: 0, // Output depends on gas contacts at the chosen seat.
    summary: 'A Gas Tap set to generate power from adjacent gas pockets.',
    cells: Object.freeze([
      Object.freeze({ dc: 0, dr: 0, machineId: 'sm_gas_tap', mode: 'generate', power: true, lane: true }),
    ]),
  }),
  Object.freeze({
    id: 'bp_resonator_cluster',
    name: 'Twin drills',
    tag: 'HARV',
    tier: 2,
    powerNetMw: -12,
    summary: 'Two Drills share a power cable and a material lane.',
    cells: Object.freeze([
      Object.freeze({ dc: 0, dr: 0, machineId: null, power: true, lane: true }),
      Object.freeze({ dc: -1, dr: 0, machineId: 'sm_extractor', power: true, lane: true }),
      Object.freeze({ dc: 1, dr: 0, machineId: 'sm_extractor', power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 1, machineId: null, power: true, lane: true }),
    ]),
  }),
  Object.freeze({
    id: 'bp_synthesizer_vault',
    name: 'Synthesizer vault',
    tag: 'QNT',
    tier: 3,
    powerNetMw: -26,
    summary: 'A Lattice Synth makes microchips beside a Mass Driver for shipping.',
    cells: Object.freeze([
      Object.freeze({ dc: 0, dr: 0, machineId: 'sm_deep_synthesizer', mode: 'sr_synth_microchips', power: true, lane: true }),
      Object.freeze({ dc: 0, dr: 1, machineId: 'sm_mass_driver', power: true, lane: true }),
    ]),
  }),
]);

export const ASTEROID_BLUEPRINT_BY_ID = new Map(ASTEROID_BLUEPRINTS.map((b) => [b.id, b]));

// ---------------------------------------------------------------------------
// 6. Alpha Centauri-Style Belt Doctrines (4 Branches x 3 Tiers = 12 Techs)
// ---------------------------------------------------------------------------

export const BELT_DOCTRINES = Object.freeze([
  // Branch 1: Deep Core Extraction
  Object.freeze({
    id: 'doc_deep_core_1',
    branch: 'deep_core',
    tier: 1,
    name: 'Deeper bite',
    costCredits: 600,
    prereq: null,
    effectKey: 'extractorYieldMult',
    effectValue: 0.15,
    summary: 'Extractors and gas taps on every claim make 15% more.',
  }),
  Object.freeze({
    id: 'doc_deep_core_2',
    branch: 'deep_core',
    tier: 2,
    name: 'Tighter seats',
    costCredits: 1800,
    prereq: 'doc_deep_core_1',
    effectKey: 'processBonusBonus',
    effectValue: 0.15,
    summary: 'Smelters and fabricators can gain 15% more speed from the rock beside them.',
  }),
  Object.freeze({
    id: 'doc_deep_core_3',
    branch: 'deep_core',
    tier: 3,
    name: 'Heart of the rock',
    costCredits: 4200,
    prereq: 'doc_deep_core_2',
    effectKey: 'extractorYieldMult',
    effectValue: 0.25,
    summary: 'Another 25% from every extractor, and odd finds left sealed give twice as much.',
  }),

  // Branch 2: Cryo-Thermodynamics & Grid Efficiency
  Object.freeze({
    id: 'doc_cryo_1',
    branch: 'thermodynamics',
    tier: 1,
    name: 'Brine cooling',
    costCredits: 550,
    prereq: null,
    effectKey: 'coolingBonus',
    effectValue: 2.5,
    summary: 'Every machine in every claim sheds more heat.',
  }),
  Object.freeze({
    id: 'doc_cryo_2',
    branch: 'thermodynamics',
    tier: 2,
    name: 'Cold power lines',
    costCredits: 1600,
    prereq: 'doc_cryo_1',
    effectKey: 'powerTransferEffBonus',
    effectValue: 0.12,
    summary: 'A power line between rocks delivers 97% of what goes in, up from 85%.',
  }),
  Object.freeze({
    id: 'doc_cryo_3',
    branch: 'thermodynamics',
    tier: 3,
    name: 'Lossless wiring',
    costCredits: 3800,
    prereq: 'doc_cryo_2',
    effectKey: 'powerDrawDiscount',
    effectValue: 0.15,
    summary: 'Every machine you own draws 15% less power.',
  }),

  // Branch 3: Autonomous Swarm Logistics
  Object.freeze({
    id: 'doc_swarm_1',
    branch: 'swarm',
    tier: 1,
    name: 'Faster lines',
    costCredits: 650,
    prereq: null,
    effectKey: 'linkRateBonus',
    effectValue: 8,
    summary: 'Every cargo line between rocks carries 8 more units a minute.',
  }),
  Object.freeze({
    id: 'doc_swarm_2',
    branch: 'swarm',
    tier: 2,
    name: 'Drone swarms',
    costCredits: 2000,
    prereq: 'doc_swarm_1',
    effectKey: 'droneEfficiencyMult',
    effectValue: 0.3,
    summary: 'Harvester drones gather 30% faster and every claim holds one more drone.',
  }),
  Object.freeze({
    id: 'doc_swarm_3',
    branch: 'swarm',
    tier: 3,
    name: 'Belt freight',
    costCredits: 4500,
    prereq: 'doc_swarm_2',
    effectKey: 'laneCapacityBonus',
    effectValue: 60,
    summary: 'Every claim stores 60 more units and mass drivers throw 25% faster.',
  }),

  // Branch 4: Bastion Sovereignty
  Object.freeze({
    id: 'doc_bastion_1',
    branch: 'sovereignty',
    tier: 1,
    name: 'Safer couriers',
    costCredits: 500,
    prereq: null,
    effectKey: 'podLossReduction',
    effectValue: 0.03,
    summary: 'You lose fewer couriers on every route.',
  }),
  Object.freeze({
    id: 'doc_bastion_2',
    branch: 'sovereignty',
    tier: 2,
    name: 'Stronger guard',
    costCredits: 1750,
    prereq: 'doc_bastion_1',
    effectKey: 'defenseBonusPct',
    effectValue: 0.35,
    summary: 'Turrets, flak and patrol drones give 35% more guard.',
  }),
  Object.freeze({
    id: 'doc_bastion_3',
    branch: 'sovereignty',
    tier: 3,
    name: 'Better contracts',
    costCredits: 4000,
    prereq: 'doc_bastion_2',
    effectKey: 'charterPayoutBonus',
    effectValue: 0.25,
    summary: 'Charters and courier sales pay 25% more.',
  }),
]);

export const BELT_DOCTRINE_BY_ID = new Map(BELT_DOCTRINES.map((d) => [d.id, d]));

// ---------------------------------------------------------------------------
// 7. Belt Weather Events & Station Industrial Charters
// ---------------------------------------------------------------------------

export const BELT_WEATHER_TYPES = Object.freeze([
  Object.freeze({
    id: 'calm_drift',
    name: 'Calm',
    durationS: 120,
    heatDelta: 0,
    powerMult: 1.0,
    podRiskDelta: 0,
    tone: 'mint',
    summary: 'Clear space across the belt. Nothing helped, nothing hurt.',
  }),
  Object.freeze({
    id: 'solar_flare',
    name: 'Solar surge',
    durationS: 75,
    heatDelta: 2.5,
    powerMult: 1.35,
    podRiskDelta: 0.04,
    tone: 'amber',
    summary: 'Solar sails give 35% more power, but rocks without a shield run hotter.',
  }),
  Object.freeze({
    id: 'micrometeorite_squall',
    name: 'Grit storm',
    durationS: 80,
    heatDelta: -1.0,
    powerMult: 0.9,
    podRiskDelta: 0.06,
    tone: 'coral',
    summary: 'Flying grit costs you more couriers unless turrets or a shield cover the rock.',
  }),
  Object.freeze({
    id: 'rich_comet_pass',
    name: 'Comet trail',
    durationS: 90,
    heatDelta: -3.0,
    powerMult: 1.05,
    podRiskDelta: -0.01,
    yieldMult: 1.2,
    tone: 'sky',
    summary: 'Ice vapour cools every rock, and extractors and harvesters bring in 20% more.',
  }),
]);

export const BELT_CHARTER_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'charter_regocrete_sprawl',
    name: 'A second claim',
    tier: 1,
    requirement: Object.freeze({ type: 'site_count', target: 2 }),
    rewardCredits: 450,
    summary: 'Hold two claimed rocks in this belt.',
  }),
  Object.freeze({
    id: 'charter_mindustry_conduit',
    name: 'Two lines',
    tier: 1,
    requirement: Object.freeze({ type: 'active_links', target: 2 }),
    rewardCredits: 650,
    summary: 'Keep two cargo or power lines running between your claims.',
  }),
  Object.freeze({
    id: 'charter_alloy_stream',
    name: 'Metal quota',
    tier: 2,
    requirement: Object.freeze({ type: 'export_units', goodId: 'cmdty_refined_metals', target: 25 }),
    rewardCredits: 950,
    summary: 'Ship or stock 25 units of refined metals across your claims here.',
  }),
  Object.freeze({
    id: 'charter_bastion_ring',
    name: 'A guarded belt',
    tier: 2,
    requirement: Object.freeze({ type: 'defense_rating', target: 80 }),
    rewardCredits: 1200,
    summary: 'Reach a guard of 80 with turrets, shields, flak or patrol drones.',
  }),
  Object.freeze({
    id: 'charter_quantum_forge',
    name: 'Deep works',
    tier: 3,
    requirement: Object.freeze({ type: 'fabricate_tier3', target: 1 }),
    rewardCredits: 2200,
    summary: 'Run an exotic lattice synthesizer or an orbital drydock anywhere in this belt.',
  }),
  Object.freeze({
    id: 'charter_autonomous_hive',
    name: 'Four drones',
    tier: 3,
    requirement: Object.freeze({ type: 'drone_count', target: 4 }),
    rewardCredits: 1650,
    summary: 'Keep four drones flying: harvesters, shuttles or patrols.',
  }),
]);
