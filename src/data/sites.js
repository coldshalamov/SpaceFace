// src/data/sites.js — asteroid site machine catalog + balance anchors.
// Design: design/ASTEROID_SITES_BRIEF.md. IDs use sm_ (site machine) / sr_ (site recipe)
// prefixes and are save-stable per src/data/AGENTS.md. Pure data only.
import { BELT_ORBITAL_STRUCTURES } from './beltEmpireData.js';
//
// The one law this data serves (brief §1): every machine reads its 8-cell contact ring.
// Solid neighbors feed it; hollow neighbors are access. Nothing in this table may grant
// output that ignores the ring for the geology machines, and nothing may compensate a
// machine for contacts the player drilled away.

// Per-minute yield of ONE solid contact cell, by what that cell is.
// 'matrix' = silicate matrix (drill tile type 'dirt'), 'basalt' = dense basalt ('rock').
// Ore veins pay their own commodity at a tier-scaled trickle: preserving a rich vein as a
// contact is a long-term annuity; drilling it out is an immediate lump. Both must stay real.
export const CONTACT_YIELD = {
  matrixPerMin: 1.2,       // cmdty_silicate from silicate matrix
  basaltPerMin: 0.45,      // cmdty_silicate from dense basalt (general mineral mass)
  orePerMinByTier: [1.2, 0.8, 0.45, 0.18, 0.06], // vein contact → that vein's ore, by ore tier 0-4
  oreValuePerMinCap: 24,   // nominal credits/min/contact; valuable veins cannot bypass the factory ladder
  gasPowerPerContact: 8,   // MW per gas contact (gas tap, generate mode)
  gasFeedPerMinPerContact: 1.0, // cmdty_gas_hydrogen per gas contact (feedstock mode)
  ventedGasFraction: 0.4,  // a vented seam pays this fraction of a sealed pocket
};

// What a cell does for the machine beside it besides paying out material (design/overhaul
// 05_ADVENTURE 3.3). Each is a reason to leave a cell in the rock: dig it out and the effect is
// gone for good.
//   Ice cools:      a processing machine with water ice in its ring runs faster.
//   Veins conduct:  a 4-connected run of solid crystal or copper vein carries power between the
//                   machines at its ends, with no cable laid. Dig one cell and the run is cut.
//   Basalt braces:  a heavy machine with basalt on three sides is seated in bedrock and does not
//                   shake a roof down.
export const CONTACT_RULES = Object.freeze({
  coolantOre: 'cmdty_ice_water',
  coolMultByContacts: Object.freeze([1, 1.5, 2]),   // 0, 1, 2 or more ice contacts
  cooledMachines: Object.freeze(['sm_refinery', 'sm_fabricator', 'sm_deep_synthesizer', 'sm_charge_press']),
  conductorOres: Object.freeze(['cmdty_crystal_silica', 'cmdty_crystal_lumin', 'cmdty_ore_copper']),
  braceBasaltContacts: 3,
});

// Good neighbours (the outside half of the board's puzzle). A claimed rock joined by a cargo or
// power line to a rock of ANOTHER trade runs faster: `liftPerTrade` for a perfectly dug neighbour,
// scaled down by how much of its rock that neighbour's machines really touch, one count per trade,
// `maxTrades` trades at most. So how a rock was dug matters to every rock around it, and five
// identical rocks in a row earn nothing from each other.
export const NEIGHBOUR_RULES = Object.freeze({
  liftPerTrade: 0.1,
  maxTrades: 3,
  plainShare: 0.5,            // a neighbour with no machine that reads rock (a fort, a relay)
  // What one machine needs around it to count as fully seated. An extractor is graded on VEIN:
  // five vein cells is a full seat and plain rock counts a fifth, because any extractor in a
  // one-cell tunnel touches six cells of plain rock for free (so does the stock layout a claim
  // from the belt view drops in). Reaching a vein and seating against it without digging it out
  // is the skill the grade is for.
  fullSeat: Object.freeze({ extractorVein: 5, plainRockWorth: 0.2, gasTap: 2 }),
  grades: Object.freeze([
    Object.freeze({ id: 'A', min: 0.8 }),
    Object.freeze({ id: 'B', min: 0.6 }),
    Object.freeze({ id: 'C', min: 0.35 }),
    Object.freeze({ id: 'D', min: 0 }),
  ]),
});

// Yard raids (systems/yardAlarm.js raises them, systems/yardRaid.js fights and charges them).
// A lost raid takes a share of each good waiting at the claim and switches one machine off for
// a while. Nothing is ever broken.
export const RAID_RULES = Object.freeze({
  lootShare: 0.2,             // of each good at the claim; the builder skill halves it
});

// Packed fill (design/overhaul 05_ADVENTURE 3.3 "Backfill"). One cast block sets one dug cell
// solid again: it counts as matrix for every machine beside it, so a contact wasted by careless
// digging can be bought back. It is the only way a hollow cell in a claim ever closes on purpose.
export const PACKED_FILL = Object.freeze({
  id: 'fill',
  name: 'Packed fill',
  cost: Object.freeze({ cmdty_regocrete: 1 }),
});

// The six starter machines (brief §3). `power` < 0 draws from the network, > 0 generates.
// `cost` is the §3 local + imported split: Regocrete is producible on-site later; the
// Machine Control Unit is the imported part that gives ship hauling industrial meaning.
export const SITE_MACHINES = [
  {
    id: 'sm_massline_core',
    name: 'Claim Spike',
    short: 'Spike',
    verb: 'anchor',
    ladder: null,
    desc: 'The claim spike. Powers the rock and marks it yours. Every claim starts with one.',
    power: 12,
    usesGeology: false,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_refined_metals: 1 },
    installS: 8,
    unique: true, // one command/power core per asteroid; the first install owns persistence
  },
  {
    id: 'sm_extractor',
    name: 'Drill',
    short: 'Drill',
    verb: 'extract',
    ladder: 1,
    desc: 'Continuously works every solid contact face: silicate matrix, dense basalt, and live ore veins each pay their own material.',
    power: -6,
    usesGeology: true,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1 },
    installS: 6,
  },
  {
    id: 'sm_winch',
    name: 'Winch',
    short: 'Winch',
    verb: 'haul',
    ladder: 2,
    unique: true,
    desc: 'Release a haul gently by the hook to cut every wreck into Scrap Metal. Throw it fast to fight. The hook also reels in loose chunks.',
    power: -2,
    usesGeology: false,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_refined_metals: 1 },
    installS: 5,
    winch: {
      hookOffsetWu: 30, catchWu: 140, maxCatchSpeed: 220, reelSpeed: 70, takeWu: 20,
      scanEveryTicks: 6, maxReels: 2, wreckScrapPerMass: 0.25, wreckScrapMax: 40,
      // A whole haul let go beside the hook: how fast it comes in, one ship at a time, and when it gives up.
      landSpeed: 120, landEveryTicks: 18, landTicks: 900,
    },
  },
  {
    id: 'sm_gas_tap',
    name: 'Gas Tap',
    short: 'Gas Tap',
    verb: 'generate',
    ladder: 6,
    desc: 'Safely interfaces sealed gas pockets without breaching them. Choose power, hydrogen for fuel cells and advanced controllers, or a split of both.',
    power: 0, // contributes via mode + gas contacts; see CONTACT_YIELD
    usesGeology: true,
    requiresContact: 'gas',
    modes: ['generate', 'feedstock', 'split'],
    defaultMode: 'generate',
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_refined_metals: 1 },
    installS: 6,
  },
  {
    id: 'sm_refinery',
    name: 'Smelter',
    short: 'Smelter',
    verb: 'transform',
    ladder: 3,
    desc: 'Processes lane-fed materials with power. Matching preserved mineral and gas faces accelerate the selected recipe; bare floor still works.',
    power: -8,
    usesGeology: false,
    modes: ['sr_smelt_iron', 'sr_fuse_silica', 'sr_blend_alloys', 'sr_synthesize_fuel', 'sr_melt_scrap'],
    defaultMode: 'sr_smelt_iron',
    cost: { cmdty_regocrete: 4, cmdty_control_unit: 1, cmdty_refined_metals: 2 },
    installS: 7,
    slag: { perUnits: 4, apronMax: 10, mass: 8, radius: 5, hotS: 30, apronWu: 70, leaveWu: 260 },
  },
  {
    id: 'sm_fabricator',
    name: 'Press',
    short: 'Press',
    verb: 'fabricate',
    ladder: 4,
    desc: 'Discrete assembly line. Preserved specialist veins accelerate matched builds. Courier mode maintains the fleet and replaces lost pods.',
    power: -10,
    usesGeology: false,
    modes: ['sr_fab_courier', 'sr_cast_regocrete', 'sr_fab_electronics',
      'sr_fab_hullplate', 'sr_fab_circuitry', 'sr_fab_control_unit'],
    defaultMode: 'sr_fab_courier',
    cost: { cmdty_regocrete: 3, cmdty_control_unit: 1, cmdty_electronics: 2 },
    installS: 7,
  },
  {
    id: 'sm_cargo_port',
    name: 'Cargo Port',
    short: 'Cargo Port',
    verb: 'route',
    ladder: null,
    desc: 'Buffers exports, launches courier pods and adds 12 units/min of throughput to its material network. The laser never touches refined output.',
    power: -4,
    usesGeology: false,
    storeBonus: 120,
    cost: { cmdty_regocrete: 5, cmdty_control_unit: 1, cmdty_electronics: 1 },
    installS: 8,
  },
  {
    id: 'sm_shuttle_dock',
    name: 'Shuttle Pad',
    short: 'Pad',
    verb: 'route',
    ladder: 5,
    desc: 'Berths one reusable shuttle drone. It carries a full export load to the station, sells it, buys return goods with half the proceeds and flies the lane home — escort it, intercept it, or lose it and pay for a replacement hull at the dock.',
    power: -6,
    usesGeology: false,
    storeBonus: 60,
    cost: { cmdty_regocrete: 5, cmdty_control_unit: 1, cmdty_refined_metals: 2, cmdty_electronics: 1 },
    installS: 9,
  },
  {
    id: 'sm_robot_factory',
    name: 'Robot Bay',
    short: 'Robots',
    verb: 'fabricate',
    ladder: 7,
    desc: 'Assembles excavation robots from lane-fed parts — one hull a minute, up to four aloft per factory. A finished robot flies itself to a wild rock and digs its ore straight into your lane stock. Shoot one down and the factory builds its replacement.',
    power: -8,
    usesGeology: false,
    modes: ['sr_build_robot'],
    defaultMode: 'sr_build_robot',
    cost: { cmdty_regocrete: 4, cmdty_control_unit: 1, cmdty_refined_metals: 2, cmdty_electronics: 1 },
    installS: 8,
  },
  {
    id: 'sm_charge_press',
    name: 'Charge Press',
    short: 'Charge Press',
    verb: 'fabricate',
    ladder: null,
    desc: 'Casts bore-charge pucks from metals and fuel cells. Pressed stock lives on this rock — the rig spends it before it ever bills the wallet.',
    power: -6,
    usesGeology: false,
    modes: ['sr_press_charge'],
    defaultMode: 'sr_press_charge',
    cost: { cmdty_regocrete: 3, cmdty_control_unit: 1, cmdty_comp_circuitry: 1 },
    installS: 7,
  },
  {
    id: 'sm_auto_drill',
    name: 'Auto-Bore Head',
    short: 'Auto-Drill',
    verb: 'extract',
    ladder: null,
    desc: 'An anchored auger chewing its contact ring on its own cadence — matrix and basalt only. It will never open a vein or a pocket; that judgment stays yours.',
    power: -5,
    usesGeology: true,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_alloys: 1 },
    installS: 7,
  },
  {
    id: 'sm_relay',
    name: 'Site Relay',
    short: 'Relay',
    verb: 'anchor',
    ladder: null,
    desc: 'Raises the site signature and its reach — remote status readout and a tighter courier turnaround, at the cost of being louder about it.',
    power: -2,
    usesGeology: false,
    cost: { cmdty_regocrete: 1, cmdty_electronics: 2 },
    installS: 5,
  },
  {
    id: 'sm_cryo_condenser',
    name: 'Cryo-Coolant Condenser',
    short: 'Cryo',
    verb: 'route',
    ladder: null,
    desc: 'Pumps liquid coolant across nearby machinery within 2 cells, preventing thermal throttling even in dense halls. Boosted by water ice or matrix contacts.',
    power: -4,
    usesGeology: false,
    coolingBoost: 4.5,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_purified_silica: 2 },
    installS: 6,
  },
  {
    id: 'sm_radiator_mast',
    name: 'Radiator Mast',
    short: 'Mast',
    verb: 'route',
    ladder: null,
    desc: 'Fin stack ducted into the rock it touches. It sheds a neighbour\'s heat into solid contact rock within 2 cells — the better the rock around the mast, the more it sheds. A mast in a hollow hall sheds nothing.',
    power: 0,
    usesGeology: true,
    coolingRadius: 2,
    mastCoolingPerRockSink: 2.2,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_refined_metals: 1 },
    installS: 6,
  },
  {
    id: 'sm_coolant_loop',
    name: 'Coolant Loop',
    short: 'Loop',
    verb: 'route',
    ladder: null,
    desc: 'Powered pump loop that carries a neighbour\'s heat to the rock around the loop within 2 cells. Solid rock around the loop carries more; a loop in a hollow pocket carries almost none.',
    power: -3,
    usesGeology: false,
    coolingRadius: 2,
    loopCoolingBase: 2,
    loopCoolingPerSolidContact: 1.6,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_electronics: 1, cmdty_purified_silica: 1 },
    installS: 6,
  },
  {
    id: 'sm_seismic_brace',
    name: 'Hydraulic Pillar Brace',
    short: 'Brace',
    verb: 'anchor',
    ladder: null,
    desc: 'Locks ceiling spans across open caverns, preventing harmonic roof fractures between nearby refineries and fabricators.',
    power: -1,
    usesGeology: false,
    braceRadius: 2,
    cost: { cmdty_regocrete: 3, cmdty_alloys: 1 },
    installS: 5,
  },
  {
    id: 'sm_capacitor_bank',
    name: 'Subterranean Capacitor Bank',
    short: 'Capacitor',
    verb: 'generate',
    ladder: null,
    desc: 'Buffers 240 MW·s of surplus grid power and discharges up to 10 MW during peak brownouts or laser spikes.',
    power: 0,
    capacitorMwS: 240,
    maxDischargeMw: 10,
    usesGeology: false,
    cost: { cmdty_regocrete: 2, cmdty_electronics: 2, cmdty_ore_copper: 2 },
    installS: 5,
  },
  {
    id: 'sm_battery_bank',
    name: 'Battery Bank',
    short: 'Battery',
    verb: 'generate',
    ladder: null,
    desc: '480 MW·s of buffer feeding the same site power pool as a capacitor bank. Surplus charges it; a brownout draws it down before machines throttle.',
    power: 0,
    batteryMwS: 480,
    maxDischargeMw: 10,
    usesGeology: false,
    cost: { cmdty_regocrete: 3, cmdty_electronics: 2, cmdty_refined_metals: 1 },
    installS: 6,
  },
  {
    id: 'sm_deep_synthesizer',
    name: 'Lattice Synth',
    short: 'Synth',
    verb: 'fabricate',
    ladder: 9,
    desc: 'High-pressure molecular forge assembling Polymers, Microchips, Medical Supplies, and endgame Quantum Cores. Loves crystal and exotic veins.',
    power: -14,
    usesGeology: false,
    modes: ['sr_synth_polymers', 'sr_synth_microchips', 'sr_synth_medical', 'sr_synth_quantum_core'],
    defaultMode: 'sr_synth_microchips',
    cost: { cmdty_regocrete: 4, cmdty_control_unit: 2, cmdty_comp_circuitry: 2 },
    installS: 9,
  },
  {
    id: 'sm_mass_driver',
    name: 'Mass Driver',
    short: 'Driver',
    verb: 'route',
    ladder: 8,
    desc: 'Electromagnetic launch rail accelerating inter-asteroid cargo packets by +36 u/min per powered driver.',
    power: -12,
    usesGeology: false,
    linkBoostPerMin: 36,
    cost: { cmdty_regocrete: 5, cmdty_control_unit: 2, cmdty_alloys: 3 },
    installS: 9,
  },
  {
    id: 'sm_harmonic_resonator',
    name: 'Geodesic Vein Exciter',
    short: 'Resonator',
    verb: 'extract',
    ladder: null,
    desc: 'Broadcasts tuned seismic harmonics within 2 cells, accelerating adjacent Extractors and Gas Taps by +25% and exposing deep anomalies.',
    power: -5,
    usesGeology: false,
    yieldAuraBonus: 0.25,
    cost: { cmdty_regocrete: 2, cmdty_control_unit: 1, cmdty_electronics: 2 },
    installS: 6,
  },
  {
    id: 'sm_bank_plate',
    name: 'Bank Plate',
    short: 'Plate',
    verb: 'anchor',
    ladder: null,
    desc: 'A reflective slab bolted beside the rock. Bank-capable fire turns off its face — yours and the enemy\'s. Aim it with its facing in the Site drawer.',
    power: 0,
    usesGeology: false,
    // Facings are orientations, not recipes: the Site drawer's mode verb aims the slab.
    // 'square' faces the rock (a radial shot returns); the cants turn it; 'away' faces out.
    modes: ['square', 'cant_clockwise', 'cant_counterclockwise', 'away'],
    defaultMode: 'square',
    // The same authored plate datum the Foundry bank and the swarm Reflector Fin bank off.
    plate: Object.freeze({ halfWidth: 48, referenceRadius: 26 }),
    cost: { cmdty_regocrete: 3, cmdty_refined_metals: 2 },
    installS: 6,
  },
];

// Bank-plate facings: rotation offsets (radians) from the face that points at the rock.
// One definition for the catalog row above, the installed machine's orientation field,
// and the exterior body the site system materializes from it.
export const BANK_PLATE_FACINGS = Object.freeze([
  Object.freeze({ id: 'square', offsetRad: 0 }),
  Object.freeze({ id: 'cant_clockwise', offsetRad: 42 * Math.PI / 180 }),
  Object.freeze({ id: 'cant_counterclockwise', offsetRad: -42 * Math.PI / 180 }),
  Object.freeze({ id: 'away', offsetRad: Math.PI }),
]);

export function bankPlateFacingOffset(mode) {
  const facing = BANK_PLATE_FACINGS.find((row) => row.id === mode);
  return facing ? facing.offsetRad : 0;
}

/** Rotate `inward` (the unit vector pointing at the rock) by an orientation offset. */
export function bankPlateFaceNormal(inward, offsetRad) {
  const off = Number.isFinite(offsetRad) ? offsetRad : 0;
  const cos = Math.cos(off);
  const sin = Math.sin(off);
  return { x: inward.x * cos - inward.z * sin, z: inward.x * sin + inward.z * cos };
}

// Refinery modes run CONTINUOUSLY (units/min with fractional carry). Fabricator recipes are
// DISCRETE builds (load inputs, assemble for buildS, unload the batch). Distinct verbs and feel.
// Contact bonuses change speed, never material bills: preserve selected faces to specialize a
// processing pocket. All commodity batches earn at least 20% gross margin at catalog baseline.
export const SITE_RECIPES = [
  {
    id: 'sr_smelt_iron', machine: 'sm_refinery', name: 'Smelt Iron',
    inputs: { cmdty_ore_iron: 2 }, output: { cmdty_refined_metals: 1 },
    inputRatePerMin: 3,
    contactOres: ['cmdty_ore_iron'],
  },
  {
    id: 'sr_melt_scrap', machine: 'sm_refinery', name: 'Melt Scrap',
    inputs: { cmdty_scrap_metal: 3 }, output: { cmdty_refined_metals: 1 },
    inputRatePerMin: 6,
  },
  {
    id: 'sr_fuse_silica', machine: 'sm_refinery', name: 'Fuse Silica',
    inputs: { cmdty_silicate: 3 }, output: { cmdty_purified_silica: 1 },
    inputRatePerMin: 4.5,
    contactKinds: ['matrix', 'basalt'],
  },
  {
    id: 'sr_cast_regocrete', machine: 'sm_fabricator', name: 'Cast Regocrete',
    inputs: { cmdty_silicate: 2, cmdty_refined_metals: 1 }, output: { cmdty_regocrete: 2 },
    buildS: 45,
    contactKinds: ['matrix', 'basalt'],
  },
  {
    id: 'sr_fab_electronics', machine: 'sm_fabricator', name: 'Print Electronics',
    inputs: { cmdty_purified_silica: 2, cmdty_refined_metals: 1 }, output: { cmdty_electronics: 3 },
    buildS: 45,
    contactOres: ['cmdty_ore_copper', 'cmdty_ore_silverium', 'cmdty_ore_goldium'],
  },
  {
    id: 'sr_fab_courier', machine: 'sm_fabricator', name: 'Assemble Courier Pod',
    inputs: { cmdty_refined_metals: 1, cmdty_purified_silica: 1, cmdty_electronics: 1 },
    output: { pod: 1 },
    buildS: 90,
    contactOres: ['cmdty_ore_titanium'],
  },
  // Industry expansion: existing commodities, machines and production owner. No market-price
  // overrides, no bonus-income tick. Rare feedstocks gate local controller manufacturing;
  // importing your first controllers remains the bootstrap, not a circular recipe demand.
  {
    id: 'sr_blend_alloys', machine: 'sm_refinery', name: 'Blend Structural Alloys',
    inputs: { cmdty_ore_iron: 2, cmdty_ore_titanium: 1 },
    output: { cmdty_alloys: 1 }, inputRatePerMin: 3,
    contactOres: ['cmdty_ore_titanium'],
  },
  {
    id: 'sr_synthesize_fuel', machine: 'sm_refinery', name: 'Synthesize Fuel Cells',
    inputs: { cmdty_gas_hydrogen: 1, cmdty_ore_iron: 1, cmdty_silicate: 1 },
    output: { cmdty_fuel_cells: 1 }, inputRatePerMin: 4,
    contactKinds: ['gas'],
  },
  {
    id: 'sr_fab_hullplate', machine: 'sm_fabricator', name: 'Press Hull Plate',
    inputs: { cmdty_refined_metals: 1, cmdty_silicate: 3 }, output: { cmdty_comp_hullplate: 2 },
    buildS: 55,
    contactOres: ['cmdty_ore_titanium'],
  },
  {
    id: 'sr_fab_circuitry', machine: 'sm_fabricator', name: 'Etch Circuitry',
    inputs: { cmdty_purified_silica: 1, cmdty_ore_copper: 2 },
    output: { cmdty_comp_circuitry: 1 }, buildS: 75,
    contactOres: ['cmdty_ore_copper', 'cmdty_ore_silverium', 'cmdty_ore_goldium'],
  },
  {
    id: 'sr_fab_control_unit', machine: 'sm_fabricator', name: 'Assemble Machine Controller',
    inputs: { cmdty_comp_circuitry: 1, cmdty_alloys: 1, cmdty_silicate: 2, cmdty_fuel_cells: 1 },
    output: { cmdty_control_unit: 3 }, buildS: 180,
    contactOres: ['cmdty_ore_platinoid', 'cmdty_ore_platinium', 'cmdty_ore_einsteinium'],
  },
  {
    // Pressed pucks never enter a lane — they stack on the asteroid as chargeStock the drill
    // spends before credits. `outOfLane` keeps the fabricator step from asking a store for room,
    // and the output id still has to satisfy the planner's lowercase goods-id rule.
    id: 'sr_press_charge', machine: 'sm_charge_press', name: 'Press Bore Charge',
    inputs: { cmdty_refined_metals: 1, cmdty_fuel_cells: 1 }, output: { charge_puck: 1 },
    buildS: 60, outOfLane: true,
  },
  {
    // A finished robot never enters a lane — it leaves the factory as a flying body owned by
    // the site (see EXCAVATION_ROBOT in data/automation.js for hull/speed/yield). `outOfLane`
    // keeps the fabricator step from asking a store for room, like the charge press.
    id: 'sr_build_robot', machine: 'sm_robot_factory', name: 'Build Excavation Robot',
    inputs: { cmdty_refined_metals: 2, cmdty_electronics: 1, cmdty_control_unit: 1 }, output: { robot: 1 },
    buildS: 60, outOfLane: true,
  },
  {
    id: 'sr_synth_polymers', machine: 'sm_deep_synthesizer', name: 'Synthesize Polymers',
    inputs: { cmdty_gas_hydrogen: 1, cmdty_silicate: 2 }, output: { cmdty_polymers: 1 },
    buildS: 50,
    contactKinds: ['gas', 'matrix'],
  },
  {
    id: 'sr_synth_microchips', machine: 'sm_deep_synthesizer', name: 'Fab Microchips',
    inputs: { cmdty_purified_silica: 1, cmdty_ore_copper: 2 }, output: { cmdty_microchips: 1 },
    buildS: 55,
    contactOres: ['cmdty_ore_copper', 'cmdty_crystal_silica'],
  },
  {
    id: 'sr_synth_medical', machine: 'sm_deep_synthesizer', name: 'Distill Medical Kits',
    inputs: { cmdty_ice_water: 2, cmdty_purified_silica: 1 }, output: { cmdty_medical: 1 },
    buildS: 50,
    contactOres: ['cmdty_ice_water'],
  },
  {
    id: 'sr_synth_quantum_core', machine: 'sm_deep_synthesizer', name: 'Assemble Quantum Core',
    inputs: { cmdty_comp_circuitry: 1, cmdty_crystal_lumin: 1 }, output: { cmdty_quantum_cores: 1 },
    buildS: 110,
    contactOres: ['cmdty_crystal_lumin', 'cmdty_exotic_xenium'],
  },
];

export const SITE_BALANCE = {
  // Material lane networks (brief §2: aggregated flow, not per-item sim).
  laneThroughputPerMin: 12,  // total units/min a lane network may move (intake + output)
  laneThroughputPerPort: 12, // one port expands only its connected material network
  processBonusPerContact: 0.15,
  maxProcessBonus: 0.6,
  laneStoreBase: 80,         // units a bare lane network can hold
  laneStorePerCell: 12,      // the lane IS the buffer — more track, more buffer
  // Courier pods (brief §6: cheap, one-way, high attrition, sold at destination).
  podCapacity: 12,           // units of cargo per launch
  podLaunchCooldownS: 20,
  podTravelSBase: 50,
  podTravelSPerDanger: 40,   // × sector dangerIndex (0..1)
  podLossBase: 0.03,
  podLossPerDanger: 0.3,     // × sector dangerIndex, capped below
  podLossCap: 0.35,
  podSalvageMult: 0.92,      // destination pays slightly under spot for pod-freight
  defaultPodTarget: 4,
  maxPodTarget: 24,
  // Reusable shuttle tier (fh2-u-shuttle-drones): one hull berths at a Shuttle Dock, flies a
  // round trip on the same lane/loss math as pods, and returns bought goods to the site lane.
  shuttleCapacity: 24,         // units of cargo per outbound launch (2 pod loads)
  shuttleLaunchCooldownS: 20,
  shuttleTravelFactor: 0.8,    // × podTravelS — a crewed drone flies the lane faster than a pod
  shuttleReturnBudgetShare: 0.5, // share of credited sale proceeds spent on return goods
  shuttleReturnGoods: ['cmdty_electronics', 'cmdty_control_unit', 'cmdty_refined_metals'],
  shuttleReplacementCostCr: 1500, // a lost hull is replaced at the dock, charged to the wallet
  shuttleLaneDistanceWu: 900,  // fallback lane length when no station body is live to aim at
  // Production cadence (s of simTime between site production steps).
  tickS: 1,
  autoDrillBiteS: 8,      // powered seconds per auto-bore bite
  chargeRackMax: 6,       // pucks the press keeps on the rock before idling
  relayPodTravelFactor: 0.75, // a powered relay cuts courier turnaround
  salvageRefundFraction: 0.5, // kit share a dismantle hands back
  // New claims hold construction supplies and every recipe feedstock. A fresh port must
  // not sell the inputs out from under its factory; the player can explicitly export any good.
  exportDefaultOff: [
    'cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_ore_titanium', 'cmdty_scrap_metal',
    'cmdty_silicate', 'cmdty_gas_hydrogen', 'cmdty_ice_water', 'cmdty_crystal_lumin',
    'cmdty_regocrete', 'cmdty_electronics', 'cmdty_control_unit',
    'cmdty_refined_metals', 'cmdty_purified_silica',
    'cmdty_alloys', 'cmdty_comp_circuitry', 'cmdty_fuel_cells',
  ],
  ledgerMax: 40,             // receipts kept per site
  // Inter-asteroid Field Architect & Mindustry-style supply links
  linkRangeWu: 2600,         // max world-unit span for inter-asteroid transfer & power links
  linkMaterialRatePerMin: 18, // units/min streamed across an active material transfer line
  linkPowerEfficiency: 0.85,  // fraction of net surplus MW delivered across a power grid tether
  linkMaxPerSite: 6,          // max outgoing links per asteroid site
  maxDefensesPerSite: 8,      // max exterior orbital structures per asteroid site
  maxDronesPerSite: 6,        // baseline autonomous belt drones per site
  fieldCommissionCost: Object.freeze({ cmdty_regocrete: 4, cmdty_control_unit: 1 }),
  fieldCommissionAltCost: Object.freeze({ cmdty_ore_iron: 6, cmdty_silicate: 6 }),
  fieldDefenseTypes: BELT_ORBITAL_STRUCTURES,
};

export const SITE_SPECIALIZATIONS = Object.freeze({
  fabrication: Object.freeze({ id: 'fabrication', label: 'Fabricating', tag: 'FAB', tone: 'gold' }),
  smelting: Object.freeze({ id: 'smelting', label: 'Smelting', tag: 'SMELT', tone: 'amber' }),
  powerhouse: Object.freeze({ id: 'powerhouse', label: 'Power', tag: 'PWR', tone: 'cyan' }),
  bastion: Object.freeze({ id: 'bastion', label: 'Guard post', tag: 'DEF', tone: 'mint' }),
  extraction: Object.freeze({ id: 'extraction', label: 'Mining', tag: 'EXT', tone: 'rust' }),
  outpost: Object.freeze({ id: 'outpost', label: 'Bare claim', tag: 'OUTPOST', tone: 'muted' }),
});

/**
 * Pure classifier deriving an asteroid site's trade from the machines installed in it (and, for
 * a rock with no working machine, from the guards built around it).
 */
export function classifySiteSpecialization(site) {
  if (!site) return SITE_SPECIALIZATIONS.outpost;
  const machines = site.machines instanceof Map
    ? [...site.machines.values()]
    : Array.isArray(site.machines) ? site.machines : [];
  const counts = {};
  for (const m of machines) {
    const id = m?.defId || m?.machineId;
    if (!id) continue;
    counts[id] = (counts[id] || 0) + 1;
  }
  const defenses = Array.isArray(site.defenses) ? site.defenses : [];
  // A rock's trade is what the machines INSIDE it do, and nothing else. A power line run out of a
  // mine, or two turrets parked beside it, does not change what the rock does. It must not: the
  // good-neighbours rule (NEIGHBOUR_RULES) pays rocks of different trades for being joined, so a
  // trade a player could flip with a cable or a turret would be free speed for two identical rocks.
  if ((counts.sm_deep_synthesizer || 0) > 0 || (counts.sm_fabricator || 0) > 0 || (counts.sm_charge_press || 0) > 0 || (counts.sm_robot_factory || 0) > 0) {
    return SITE_SPECIALIZATIONS.fabrication;
  }
  if ((counts.sm_refinery || 0) > 0) {
    return SITE_SPECIALIZATIONS.smelting;
  }
  if ((counts.sm_extractor || 0) > 0 || (counts.sm_auto_drill || 0) > 0) {
    return SITE_SPECIALIZATIONS.extraction;
  }
  if ((counts.sm_gas_tap || 0) > 0) {
    return SITE_SPECIALIZATIONS.powerhouse;
  }
  // No working machine at all: a rock kept only to guard the others is a trade of its own.
  if (defenses.length >= 2 || ((counts.sm_relay || 0) > 0 && defenses.length >= 1)) {
    return SITE_SPECIALIZATIONS.bastion;
  }
  return SITE_SPECIALIZATIONS.outpost;
}

export const SITE_MACHINE_BY_ID = new Map(SITE_MACHINES.map((m) => [m.id, m]));
export const SITE_RECIPE_BY_ID = new Map(SITE_RECIPES.map((r) => [r.id, r]));
// One material bill per product across the site, hold and outpost consumers.
// Keep the first (primary) recipe per output good so alternate-feedstock recipes
// (e.g. sr_melt_scrap -> cmdty_refined_metals) do not overwrite the canonical bill.
// Machine cadence and work durations remain owned by each production system.
export const MATERIAL_RECIPE_BY_GOOD = Object.freeze((() => {
  const byGood = {};
  for (const recipe of SITE_RECIPES) {
    const outputs = Object.keys(recipe.output);
    if (outputs.length !== 1) continue;
    const good = outputs[0];
    if (good in byGood) continue;
    byGood[good] = Object.freeze({
      id: recipe.id,
      name: recipe.name,
      inputs: Object.freeze({ ...recipe.inputs }),
      output: Object.freeze({ ...recipe.output }),
    });
  }
  return byGood;
})());

// AL-LG-13/14 (build map row 402): the ONE refinery recipe book. A claim Industrial Refinery
// runs the same continuous recipes a site sm_refinery runs, never its own private map. Copper is
// metal feedstock here; circuitry needs a fabricator (sr_fab_circuitry). The copper smelt lives
// only in this table so SITE_RECIPES (planner, census, margin checks) is unchanged.
// Table order IS the pick order: multi-input recipes first so a partner ore is not starved.
const CLAIM_REFINERY_SITE_IDS = ['sr_blend_alloys', 'sr_synthesize_fuel', 'sr_smelt_iron', 'sr_melt_scrap', 'sr_fuse_silica'];
const IRON_SMELT_RECIPE = SITE_RECIPE_BY_ID.get('sr_smelt_iron');
export const CLAIM_REFINERY_RECIPES = Object.freeze([
  ...CLAIM_REFINERY_SITE_IDS.map((id) => {
    const r = SITE_RECIPE_BY_ID.get(id);
    return Object.freeze({ id: r.id, name: r.name, inputs: Object.freeze({ ...r.inputs }), output: Object.freeze({ ...r.output }) });
  }),
  Object.freeze({ id: 'claim_smelt_copper', name: 'Smelt Copper',
    inputs: Object.freeze({ cmdty_ore_copper: IRON_SMELT_RECIPE.inputs.cmdty_ore_iron }),
    output: Object.freeze({ ...IRON_SMELT_RECIPE.output }) }),
]);
export const CLAIM_REFINERY_INPUT_IDS = Object.freeze(
  [...new Set(CLAIM_REFINERY_RECIPES.flatMap((r) => Object.keys(r.inputs)))].sort());
