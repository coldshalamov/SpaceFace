// src/data/modules.js – canonical non-weapon modules.
// IDs use mod_ prefix per ARCHITECTURE §0.4. requiresTech refs use tech_ prefix.
// Covers: shields, engines, cargo, mining lasers, utility. The only import is userContent.js,
// which merges validated user-dropped JSON records onto the shipped table (PQ-172.00 — bottom).

import {
  userContentCandidates, claimUserContentId, acceptUserContent, rejectUserContent,
} from './userContent.js';
import { BLACK_FLAG_MODULES } from './shipjackEquipment.js';
import { LINE_HEAD_MODULES } from './lineProgression.js';
import { ADVENTURE_HOUR_ONE_OFFERS } from './pilotAdventure.js';
import { ADVENTURE_TRAIT_MAP_BY_ID } from './adventureTraitMap.js';
import { TWIN_MOUNT_RANK } from './swarmRanks.js';
// PORT-PRO-FIVE KINETIC CATALYSTS: three mutually exclusive salvage-only utility
// relics. Records live with the feature so fitting exclusivity stays one writer.
import { CATALYST_MODULES } from '../features/kineticCatalysts/catalog.js';

const SHIPPED_MODULES = [
  ...BLACK_FLAG_MODULES,
  ...CATALYST_MODULES,
  // ===================== FIRST-HAUL RACK (DUST P2a, 2026-10-31) =====================
  // The honest early rung. Story beats pay 400-3,000 cr and the Foothold wage is 6,000 cr/h, but
  // the cheapest existing fitting was 4,000 cr (Stripped RCS / Cargo Scanner S) — the first
  // *earned* purchase landed hours out, not inside the first 30 minutes. These tier-0 parts are
  // ungated (no requiresTech), so every yard rack stocks them, including the first-route stations
  // (Helios, Ceres, Tycho) a 0-2h pilot actually berths at. Every mods key below is one the
  // derived-stats fold in systems/ships.js (or the mining scoop floor in systems/mining.js)
  // already reads — no new mechanics, no repriced ladder, no credit writer.
  {
    // The cheap hull patch: bolt-on plates over the old seams. hullFlat is additive on every hull.
    id: 'mod_hull_patch_kit_s', name: 'Third-Owner Patch Kit', slotType: 'utility', size: 'S', tier: 0, mass: 1, price: 900,
    energyDraw: 0, mods: { hullFlat: 30 },
    description: 'Surplus plate, third owner, still mil-spec where it counts. Covers the seams the last war opened.',
  },
  {
    // The parking brake: better stopping, nothing else. Replaces the stock neutral RCS set;
    // turn and slide stay exactly 1.0, so the Vernier cluster above it keeps its whole job.
    id: 'mod_harbor_brake_s', name: 'Harbor Brake Set S', slotType: 'thruster', size: 'S', tier: 0, mass: 2, price: 1400,
    energyDraw: 0, mods: { turnMult: 1.0, strafeMult: 1.0, brakeMult: 1.25 },
    description: 'Yard-issue docking brakes with the inspection stamps still on. Reverse thrust answers like it means it.',
  },
  {
    // The first cargo module that fits the starter hull's S cargo bay — before this row the only
    // S cargo fitting in the catalog was the 38,000 cr Smuggler Hold.
    id: 'mod_cargo_net_s', name: 'Deck Cargo Net S', slotType: 'cargo', size: 'S', tier: 0, mass: 1, price: 1600,
    energyDraw: 0, mods: { cargoFlat: 20 },
    description: 'Kiln-back cask webbing, re-stretched and re-stamped. The hold carries more; the manifest does not care.',
  },
  {
    // The miner's wide mouth: ore pickup radius 800 -> 900 wu (systems/mining.js resolves
    // max(MAGNET_RANGE floor, derived.magnetRange)). Loot Magnet Ring S (lootShards) and the
    // faction Deep-Scoop Array are different systems and keep their own tiers.
    id: 'mod_scoop_ring_s', name: 'Wide-Mouth Scoop Ring S', slotType: 'utility', size: 'S', tier: 0, mass: 2, price: 1800,
    energyDraw: 1, mods: { magnetRange: 900 },
    description: 'A wider mouth on the ore scoop. Rocks you used to chase now drift in on their own.',
  },
  {
    // The shield liner: thin, legal, felt. Strictly under the Shield Booster S (60/2 at 6,000 cr),
    // which remains the clear upgrade.
    id: 'mod_shield_liner_s', name: 'Shield Liner S', slotType: 'shield', size: 'S', tier: 0, mass: 1, price: 2400,
    energyDraw: 1, mods: { shieldFlat: 15, shieldRegenFlat: 1 },
    description: 'Emitter liner on a roll, surplus of a fleet that no longer files claims. Thin, but it holds.',
  },

  // ===================== SHIELDS =====================
  {
    id: 'mod_shield_booster_s', name: 'Shield Booster S', slotType: 'shield', size: 'S', tier: 1, mass: 3, price: 6000,
    energyDraw: 2, mods: { shieldFlat: 60, shieldRegenFlat: 2 },
  },
  {
    id: 'mod_shield_capacitor_m', name: 'Shield Capacitor M', slotType: 'shield', size: 'M', tier: 2, mass: 6, price: 19000, requiresTech: 'tech_deflector_theory',
    energyDraw: 4, mods: { shieldFlat: 180, shieldRegenFlat: 6 },
  },
  {
    id: 'mod_shield_aegis_l', name: 'Aegis Shield L', slotType: 'shield', size: 'L', tier: 4, mass: 14, price: 95000, requiresTech: 'tech_hardened_deflectors',
    energyDraw: 9, mods: { shieldFlat: 520, shieldRegenFlat: 14 },
  },
  {
    id: 'unique_choir_bell_aegis', baseId: 'mod_shield_aegis_l', name: 'Choir-Bell Aegis', slotType: 'shield', size: 'L', tier: 4, mass: 14, price: 0,
    energyDraw: 13.5, purchasable: false, unique: true, salvageOnly: true,
    mods: { shieldFlat: 650, shieldRegenFlat: 14, reactiveMissileKnockback: { usesPerEncounter: 1 } },
    variantBonuses: { shieldFlatPct: 0.25, energyDrawPct: 0.50, missileKnockbackUsesPerEncounter: 1 },
  },

  // ===================== ENGINES (exactly 1 per ship) =====================
  {
    // visuals.glow tints the fitted nacelle's drive core + plume (PQ-176.04 — the drive is the
    // one module every hull already shows; swapping it must change the glow, not add a pod).
    id: 'mod_engine_ion_m', name: 'Ion Thruster M', slotType: 'engine', size: 'M', tier: 1, mass: 6, price: 7000,
    energyDraw: 4, mods: { topSpeed: 70, accelMult: 1.0, turnMult: 1.0, travelCeilingMult: 1.0 },
    visuals: { glow: '#8fd4ff' },
  },
  {
    id: 'mod_engine_fusion_m', name: 'Fusion Drive M', slotType: 'engine', size: 'M', tier: 2, mass: 9, price: 24000, requiresTech: 'tech_drive_tuning',
    energyDraw: 7, mods: { topSpeed: 95, accelMult: 1.3, turnMult: 1.15, travelCeilingMult: 1.15 },
    visuals: { glow: '#ffb154' },
  },
  {
    // Same bay and price band as Fusion: short straights recover quickly, long runs give up speed.
    // Manoeuvring stays with the RCS bay; an engine does not secretly buy braking or yaw authority.
    id: 'mod_engine_sprint_m', name: 'Sprint Drive M', slotType: 'engine', size: 'M', tier: 2, mass: 8, price: 23500, requiresTech: 'tech_drive_tuning',
    energyDraw: 9, mods: { topSpeed: 85, accelMult: 1.65, turnMult: 1.0, travelCeilingMult: 1.05 },
    visuals: { glow: '#ff8064' },
  },
  {
    // The other side of the trade: long straights reward committing early; getting moving is slower.
    id: 'mod_engine_endurance_m', name: 'Endurance Drive M', slotType: 'engine', size: 'M', tier: 2, mass: 8, price: 23500, requiresTech: 'tech_drive_tuning',
    energyDraw: 5, mods: { topSpeed: 115, accelMult: 0.95, turnMult: 1.0, travelCeilingMult: 1.30 },
    visuals: { glow: '#72e4c5' },
  },
  {
    id: 'mod_engine_warp_l', name: 'Warp Coil L', slotType: 'engine', size: 'L', tier: 3, mass: 18, price: 70000, requiresTech: 'tech_graviton_drives',
    energyDraw: 12, mods: { topSpeed: 130, accelMult: 1.6, turnMult: 1.25, travelCeilingMult: 1.30 },
    visuals: { glow: '#b48cff' },
  },
  {
    id: 'unique_pale_coil_warp_drive', baseId: 'mod_engine_warp_l', name: 'Pale-Coil Warp Drive', slotType: 'engine', size: 'L', tier: 3, mass: 18, price: 0,
    energyDraw: 12, purchasable: false, unique: true, salvageOnly: true,
    visuals: { glow: '#d8f4ff' },
    mods: { topSpeed: 149.5, accelMult: 1.6, turnMult: 1.25, travelCeilingMult: 1.40, microJumpBlink: { usesPerEncounter: 1 } },
    variantBonuses: { topSpeedPct: 0.15, microJumpBlinkUsesPerEncounter: 1 },
  },

  // ===================== MANOEUVRING THRUSTERS (PQ-176.01) =====================
  // The drive owns going somewhere: forward thrust, and the speed the governor lets you hold.
  // These own everything else — turning, strafing and stopping — so "fast but clumsy" and "nimble
  // but slow" are two real builds of one hull instead of two words for the same ship.
  //
  // Every hull ships with a stock set (its authored `thrusterId`), and the stock set is exactly
  // neutral: one point on every axis. A ship with an empty thruster bay therefore flies precisely
  // as it always did, and every number below is a deliberate trade the player made.
  //
  // `mods.turnMult` scales yaw acceleration, yaw braking and the yaw-rate ceiling.
  // `mods.strafeMult` scales lateral thrust. `mods.brakeMult` scales reverse and braking thrust.
  {
    id: 'mod_thruster_stock_s', name: 'Stock RCS Cluster S', slotType: 'thruster', size: 'S', tier: 0, mass: 0, price: 0,
    purchasable: false, energyDraw: 0, mods: { turnMult: 1.0, strafeMult: 1.0, brakeMult: 1.0 },
  },
  {
    id: 'mod_thruster_stock_m', name: 'Stock RCS Cluster M', slotType: 'thruster', size: 'M', tier: 0, mass: 0, price: 0,
    purchasable: false, energyDraw: 0, mods: { turnMult: 1.0, strafeMult: 1.0, brakeMult: 1.0 },
  },
  {
    id: 'mod_thruster_stock_l', name: 'Stock RCS Cluster L', slotType: 'thruster', size: 'L', tier: 0, mass: 0, price: 0,
    purchasable: false, energyDraw: 0, mods: { turnMult: 1.0, strafeMult: 1.0, brakeMult: 1.0 },
  },
  {
    // The racer's choice: strip the manoeuvring bells off, keep the mass, point the nose and pray.
    // Pairs with a big drive to make a hull that arrives first and cannot do anything when it does.
    id: 'mod_thruster_stripped_s', name: 'Stripped RCS S', slotType: 'thruster', size: 'S', tier: 1, mass: 1, price: 4000,
    energyDraw: 0, mods: { turnMult: 0.68, strafeMult: 0.62, brakeMult: 0.78 },
  },
  {
    id: 'mod_thruster_vernier_m', name: 'Vernier Cluster M', slotType: 'thruster', size: 'M', tier: 2, mass: 7, price: 21000,
    requiresTech: 'tech_drive_tuning', energyDraw: 3, mods: { turnMult: 1.42, strafeMult: 1.50, brakeMult: 1.34 },
  },
  {
    id: 'mod_thruster_gimbal_l', name: 'Gimbal Thruster Array L', slotType: 'thruster', size: 'L', tier: 3, mass: 16, price: 58000,
    requiresTech: 'tech_graviton_drives', energyDraw: 6, mods: { turnMult: 1.70, strafeMult: 1.85, brakeMult: 1.52 },
  },

  // ===================== CARGO =====================
  {
    id: 'mod_cargo_pod_m', name: 'Cargo Pod M', slotType: 'cargo', size: 'M', tier: 1, mass: 4, price: 5000,
    energyDraw: 0, mods: { cargoFlat: 50 },
  },
  {
    id: 'mod_cargo_expander_l', name: 'Hold Expander L', slotType: 'cargo', size: 'L', tier: 2, mass: 12, price: 18000, requiresTech: 'tech_bulk_logistics',
    energyDraw: 0, mods: { cargoFlat: 160 },
  },
  {
    id: 'mod_cargo_compactor_l', name: 'Cargo Compactor L', slotType: 'cargo', size: 'L', tier: 3, mass: 8, price: 46000, requiresTech: 'tech_matter_compression',
    energyDraw: 0, mods: { cargoFlat: 110, cargoCapPct: 0.15 },
  },

  // ===================== MINING LASERS =====================
  // dps = ore-HP/s (asteroid damage). beam_mk1 is the starter laser (price 0).
  {
    id: 'mod_mining_laser_s', name: 'Mining Laser S', slotType: 'mining', size: 'S', tier: 1, mass: 3, price: 0,
    energyDraw: 4, dps: 18, range: 240, directToCargo: false,
  },
  {
    id: 'mod_mining_beam_m', name: 'Mining Beam M', slotType: 'mining', size: 'M', tier: 2, mass: 6, price: 22000, requiresTech: 'tech_focused_extraction',
    energyDraw: 8, dps: 30, range: 300, directToCargo: false,
  },
  {
    id: 'mod_mining_pulverizer_l', name: 'Mining Pulverizer L', slotType: 'mining', size: 'L', tier: 3, mass: 13, price: 64000, requiresTech: 'tech_deep_core_mining',
    energyDraw: 16, dps: 48, range: 360, directToCargo: false, rareOreChance: 0.10,
  },
  {
    id: 'mod_mining_industrial_l', name: 'Industrial Extractor L', slotType: 'mining', size: 'L', tier: 4, mass: 16, price: 90000, requiresTech: 'tech_deep_core_mining',
    energyDraw: 20, dps: 70, range: 420, directToCargo: true,
  },

  // ===================== UTILITY =====================
  {
    id: 'mod_repulsion_trap_s', name: 'Repulsion Trap', slotType: 'utility', size: 'S', tier: 2,
    mass: 3, price: 18000, requiresTech: 'tech_ricochet_ballistics', energyDraw: 2,
    mods: { repulsionTrap: true },
    description: 'Brake and throw to drop a proximity charge behind your flight path; a plain throw still sticks a plate. Pursuers trigger a radial shove; remote detonation still works.',
  },
  {
    id: 'mod_collector_maw_s', name: 'Collector Maw', slotType: 'utility', size: 'S', tier: 2,
    mass: 3, price: 21000, requiresTech: 'tech_tractor_systems', energyDraw: 2,
    mods: { pullCollector: 1 },
    description: 'Fit it and Pull drops a collector: the well binds loose rocks and wrecks into one knot at its maw. Hold Pull to aim the knot, release to throw it from where it sits.',
  },
  {
    id: 'mod_cargo_scanner_s', name: 'Cargo Scanner S', slotType: 'utility', size: 'S', tier: 1, mass: 1, price: 4000,
    energyDraw: 1, mods: { revealCargo: true },
  },
  {
    // Alien Ecology AE-075 — biofilm filter: throttles hull-contamination accrual in
    // high-C space (ae.exposure), and slows cargo spoilage on biohazard lots.
    id: 'mod_filter_stack_s', name: 'Biofilm Filter Stack', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 9500,
    energyDraw: 1,
    mods: { bioFilterMult: 0.35 },
    description: 'Electrostatic mesh over the intakes and plate seams. Contaminated sectors stop fouling your hull — and your manifest.',
  },
  // ── Alien Ecology unlock economy (roadmap AE-120..129, catalog G/K-table) ──
  // Progression that opens behaviors and routes, not damage numbers. Every read site lives
  // in src/systems/alienEcology.js / precursorMachines.js / impulseCharges.js / economy.js.
  {
    // G01 — a biology-tuned scanner head: bio signatures resolve one rung up the reveal
    // ladder (read via effectiveRevelation in alienEcology spawn/refresh paths).
    id: 'mod_bio_spectral_pass_s', name: 'Bio-Spectral Pass Head', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 14000,
    energyDraw: 2,
    mods: { bioScanTier: 1 },
    description: 'A scanning head retuned for filament-band returns. Biological contacts resolve one classification rung earlier.',
  },
  {
    // G04 — reads site coherence live; the HUD surfaces it while you sit inside a radius.
    id: 'mod_field_coherence_meter', name: 'Field Coherence Meter', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 11500,
    energyDraw: 1,
    mods: { coherenceMeter: true },
    description: 'A rack listener on the relay band. Inside a colonized field it reports how coherent the ecology currently reads.',
  },
  {
    // G06 — sealed custody locker: biohazard lots stop feeding hull exposure accrual.
    id: 'mod_quarantine_locker_s', name: 'Quarantine Locker', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 16000,
    energyDraw: 1,
    mods: { quarantineLocker: true },
    description: 'A sealed custody drawer rated for living cargo. What is locked in it does not breathe on the manifest.',
  },
  {
    // G07 — the heavy filter ring: deep-pocket accrual cut to a fifth.
    id: 'mod_filter_stack_m', name: 'Biofilm Filter Stack M', slotType: 'utility', size: 'M', tier: 3, mass: 4, price: 21000,
    requiresTech: 'tech_long_range_survey',
    energyDraw: 2,
    mods: { bioFilterMult: 0.20 },
    description: 'Deep-sector rated filters — a full-bore regeneration stack for pilots who work contaminated space on purpose.',
  },
  {
    // G08 — a docked once-per-berth purge: docking with it fitted scrubs exposure clean.
    id: 'mod_hull_purge_ring_m', name: 'Hull Purge Ring', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 24000,
    energyDraw: 3,
    mods: { hullPurgeRing: true },
    description: 'A burn collar around the plate seams. Docking with it fitted fires one sterilizing pass — fouled hulls berth clean.',
  },
  {
    // G10 — charge-throw drops a heat lure that drags heat-hunters off your plume (60s).
    id: 'mod_heat_lure_s', name: 'Heat Lure Beacon', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 13500,
    requiresTech: 'tech_heat_lure',
    energyDraw: 2,
    mods: { heatLure: true },
    description: 'Charge-thrown bait: a burn-flag beacon that reads hotter than your reactor. Predators chase the lie for a minute.',
  },
  {
    // G11 — emission damping: your hull presents a quieter mass/heat signature to fauna.
    id: 'mod_quiet_mask_s', name: 'Quiet Mask', slotType: 'utility', size: 'S', tier: 3, mass: 3, price: 26000,
    requiresTech: 'tech_long_range_survey',
    energyDraw: 3,
    mods: { stealthBioMult: 0.45 },
    description: 'Hull plating that damps your drive and mass signature. Animals that hunt heat notice you later — or never.',
  },
  {
    // G12 — relay-band probe: relay organisms report their coherence on the scanner.
    id: 'mod_relay_needle_s', name: 'Relay Needle', slotType: 'utility', size: 'S', tier: 2, mass: 1, price: 10500,
    energyDraw: 1,
    mods: { relayNeedle: true },
    description: 'A tuned probe for the relay band. Coherent emitters report their broadcast strength instead of a bare contact.',
  },
  {
    // G13 — the cradle: a latched animal released under it reaches the hold alive.
    id: 'mod_capture_cradle_m', name: 'Capture Cradle', slotType: 'utility', size: 'M', tier: 3, mass: 6, price: 32000,
    requiresTech: 'tech_capture_cradle',
    energyDraw: 4,
    mods: { captureSurvivalMult: 0.85 },
    description: 'A padded field cage for the line. Release the latch while it is fitted and the animal comes aboard alive.',
  },
  {
    // K-table — a protocol transponder: machines resolve your compliance in half the time.
    id: 'mod_precursor_handshake_s', name: 'Handshake Transponder', slotType: 'utility', size: 'S', tier: 4, mass: 2, price: 0,
    purchasable: false, unique: true, salvageOnly: true,
    energyDraw: 2,
    mods: { precursorHandshake: true },
    description: 'A lattice-tuned responder salvaged from a machine site. Verge instruments read your compliance in half the window.',
  },
  {
    // K03 — quarantine paperwork as equipment: custody refusal softens to a discount.
    id: 'mod_containment_seal_s', name: 'Containment Seal Kit', slotType: 'utility', size: 'S', tier: 3, mass: 2, price: 28000,
    requiresTech: 'tech_containment_seal',
    energyDraw: 1,
    mods: { containmentSeal: true },
    description: 'Registry-stamped quarantine seals. Stations that would refuse a biological lot instead take it at surrender prices.',
  },
  {
    // G02 — filament contrast filter: phantom contacts get flagged as probable echoes.
    id: 'mod_filament_contrast_s', name: 'Filament Contrast Filter', slotType: 'utility', size: 'S', tier: 2, mass: 1, price: 9800,
    energyDraw: 1,
    mods: { filamentContrast: true },
    description: 'A polarized scanner gasket tuned to the membrane band. Mirror-echo contacts mark themselves instead of wearing a clean return.',
  },
  {
    // G03 — host-memory cartography: crossing a site’s long band maps the hull under the growth.
    id: 'mod_host_cartography_s', name: 'Host-Memory Cartography', slotType: 'utility', size: 'S', tier: 3, mass: 2, price: 21000,
    requiresTech: 'tech_long_range_survey',
    energyDraw: 2,
    mods: { hostMapReveal: true },
    description: 'A hull-resonance mapper that reads the structure under the growth. Entering a colonized field, the host resolves on the chart.',
  },
  {
    // G05 — echo recorder: relay pulses get logged to the field notebook.
    id: 'mod_echo_recorder_s', name: 'Echo Recorder', slotType: 'utility', size: 'S', tier: 2, mass: 1, price: 12000,
    energyDraw: 1,
    mods: { echoRecorder: true },
    description: 'A slow tape for the relay band. Sites that pulse in phase leave a coherence signature in your flight log.',
  },
  {
    // G14 — resonant massline tuning: the beam strike carries a dead-matter signature;
    // dormant fauna do not wake on your mining noise.
    id: 'mod_resonant_massline_m', name: 'Resonant Line Coil', slotType: 'utility', size: 'M', tier: 4, mass: 3, price: 0,
    purchasable: false, unique: true, salvageOnly: true,
    energyDraw: 3,
    mods: { resonantMassline: true },
    description: 'A field coil salvaged from a dead pylon. Your beam strikes read as dead matter — the sleepers do not hear you work.',
  },
  {
    // G15 — the Quiet Equation: machine directive lines decode into readable intent while fitted.
    id: 'mod_quiet_equation_s', name: 'The Quiet Equation', slotType: 'utility', size: 'S', tier: 4, mass: 1, price: 0,
    purchasable: false, unique: true, salvageOnly: true,
    energyDraw: 1,
    mods: { quietEquation: true },
    description: 'A Verge-layer decode lattice. Where the machines speak in directive fragments, you read the sentence underneath.',
  },
  {
    // K05 — lattice coupler: approaching a machine site echoes its last issued directive
    // on the log, so the player learns grammar from sites that have not spoken yet.
    id: 'mod_lattice_coupler_s', name: 'Lattice Coupler', slotType: 'utility', size: 'S', tier: 4, mass: 1, price: 0,
    purchasable: false, unique: true, salvageOnly: true,
    energyDraw: 1,
    mods: { latticeCoupler: true },
    description: 'A two-pin tap into site memory. Approach a machine site and its last issued directive echoes back through your comms.',
  },
  {
    id: 'unique_truesight_scanner', baseId: 'mod_cargo_scanner_s', name: 'Truesight Scanner', slotType: 'utility', size: 'S', tier: 1, mass: 1, price: 0,
    energyDraw: 1, purchasable: false, unique: true, salvageOnly: true,
    mods: { revealCargo: true, scanRangeMult: 1.50 },
    variantBonuses: { scanRangePct: 0.50 },
  },
  {
    id: 'mod_market_data_s', name: 'Market Data Uplink S', slotType: 'utility', size: 'S', tier: 1, mass: 1, price: 6000,
    energyDraw: 1, mods: { marketIntel: true },
  },
  {
    id: 'mod_triangulation_suite_s', name: 'Triangulation Suite S', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 12000, requiresTech: 'tech_long_range_survey',
    energyDraw: 2, mods: { anomalyPingReduction: 1 },
    behavior: 'onboard bearing solver closes an anomaly fix in two scan pulses instead of three',
  },
  {
    id: 'mod_shield_hardener_m', name: 'Shield Hardener M', slotType: 'utility', size: 'M', tier: 2, mass: 5, price: 20000, requiresTech: 'tech_deflector_theory',
    energyDraw: 5, mods: { damageReductionPct: 0.12 },
  },
  {
    id: 'mod_afterburner_m', name: 'Afterburner M', slotType: 'utility', size: 'M', tier: 2, mass: 5, price: 17000, requiresTech: 'tech_drive_tuning',
    energyDraw: 10, mods: { boostTopSpeedPct: 0.40, boostDurS: 4, boostCdS: 12 },
  },
  {
    // Evolution product (row 270 B7): the burst drive and the ram plate become one fitted
    // part — the closing burst IS the ram. Two slots fold to one S bay.
    id: 'mod_battering_ram_s', name: 'Battering Ram S', slotType: 'utility', size: 'S', tier: 4, mass: 4, price: 60000,
    requiresTech: 'tech_drive_tuning',
    energyDraw: 8, mods: { boostTopSpeedPct: 0.40, boostDurS: 4, boostCdS: 12, ramDamageDealtMult: 1.80 },
  },
  {
    id: 'mod_repair_nanobots_m', name: 'Repair Nanobots M', slotType: 'utility', size: 'M', tier: 3, mass: 6, price: 38000, requiresTech: 'tech_nanofabrication',
    energyDraw: 3, mods: { hullRepairOOC: 4 },
  },
  {
    id: 'unique_knitbots', baseId: 'mod_repair_nanobots_m', name: 'Knitbots', slotType: 'utility', size: 'M', tier: 3, mass: 6, price: 0,
    energyDraw: 3, purchasable: false, unique: true, salvageOnly: true,
    mods: { hullRepairOOC: 4.4, repairDockedDrones: true },
    variantBonuses: { hullRepairPct: 0.10, repairDockedDrones: true },
  },
  {
    id: 'mod_tractor_beam_m', name: 'Tractor Beam M', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 12000, requiresTech: 'tech_tractor_systems',
    // magnetRange must beat mining.MAGNET_RANGE floor (800) so the fitted tractor is player-felt.
    // Salvage cutters snapshot this head onto their wreck latch so the player sees the pick-up verb.
    energyDraw: 3, mods: { magnetRange: 1200, masslineHeadId: 'tractor' },
  },
  {
    // Evolution product (row 270 B7): tractor + the bumper's gravity tech folded into the head —
    // same pull verb, a longer reach. The separate burst is the trade.
    id: 'mod_tractor_beam_s', name: 'Greedy Tractor S', slotType: 'utility', size: 'S', tier: 4, mass: 4, price: 58000,
    requiresTech: 'tech_tractor_systems',
    energyDraw: 3, mods: { magnetRange: 1500, masslineHeadId: 'tractor' },
  },
  {
    id: 'unique_tideline_tractor', baseId: 'mod_tractor_beam_m', name: 'Tideline Tractor', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 0,
    energyDraw: 6, purchasable: false, unique: true, salvageOnly: true,
    mods: { magnetRange: 1600, tractorWholeWrecks: true, masslineHeadId: 'tractor' },
    variantBonuses: { magnetRangePct: 0.80, energyDrawPct: 1.00, tractorWholeWrecks: true },
  },
  {
    // PQ-170.03 — ace trophy heads. Same physics law as the stock head they were taken from;
    // the unique id and lineage are what NPCs recognize. TOY CHEST T13: the trophy line also holds
    // heavier loads — loadCapacityMult raises the break CEILING of the line this head throws
    // (attachments.effectiveTetherBreak), by ace tier 1.15 / 1.3 / 1.5. It is the same break law,
    // a higher ceiling: no new physics, and release impulse and stock-head numbers are untouched.
    id: 'unique_no_cut_filament', baseId: 'mod_monofilament_sweep_m', name: 'No-Cut Filament',
    slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 0,
    energyDraw: 6, purchasable: false, unique: true, salvageOnly: true,
    mods: { masslineHeadId: 'monofilament_sweep', loadCapacityMult: 1.15 },
  },
  {
    id: 'unique_toll_saint_bridle', baseId: 'mod_twin_bridle_m', name: 'Toll-Saint Bridle',
    slotType: 'utility', size: 'M', tier: 3, mass: 7, price: 0,
    energyDraw: 8, purchasable: false, unique: true, salvageOnly: true,
    mods: { masslineHeadId: 'twin_bridle', loadCapacityMult: 1.3 },
  },
  {
    id: 'unique_broken_ring_whip', baseId: 'mod_elastic_whip_m', name: 'Broken-Ring Whip',
    slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 0,
    energyDraw: 4, purchasable: false, unique: true, salvageOnly: true,
    mods: { masslineHeadId: 'elastic_whip', loadCapacityMult: 1.5 },
  },
  {
    // ELASTIC WHIP — stretch stores ½ k s². A player cut spends that remaining energy as a
    // closing snap. Load-break dumps it empty. M utility: Drifter, not Hitch.
    // Scrap sweepers (and patrols netting a raider) snapshot this head on their occupational line.
    id: 'mod_elastic_whip_m', name: 'Elastic Whip M', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 16000, requiresTech: 'tech_tractor_systems',
    energyDraw: 4, mods: { masslineHeadId: 'elastic_whip' },
  },
  {
    // Evolution product (row 270 B7): the whip and the heavy winch become one — same snap law,
    // the reel folded in. The separate winch is spent.
    id: 'mod_snap_whip_s', name: 'Snap Whip S', slotType: 'utility', size: 'S', tier: 4, mass: 4, price: 56000,
    requiresTech: 'tech_tractor_systems',
    energyDraw: 4, mods: { masslineHeadId: 'elastic_whip', tetherReelRateMult: 1.8 },
  },
  {
    // Evolution product (row 270 B7): the sweep and the charge rack — the cutting line carries
    // the rack's kick behind it. Same line, the charges ride along.
    id: 'mod_serrated_sweep_s', name: 'Serrated Sweep S', slotType: 'utility', size: 'S', tier: 4, mass: 3, price: 64000,
    requiresTech: 'tech_fire_control',
    energyDraw: 3, mods: { masslineHeadId: 'monofilament_sweep', impulseChargeCapacity: 8 },
  },
  {
    // FRAME COUPLER — the winched rest length is the hitch. A 200-mass tow turns with you.
    // Yard tugs snapshot this hitch onto the existing npc_tow line; they do not need the M slot.
    id: 'mod_frame_coupler_m', name: 'Frame Coupler M', slotType: 'utility', size: 'M', tier: 2, mass: 5, price: 22000, requiresTech: 'tech_tractor_systems',
    energyDraw: 5, mods: { masslineHeadId: 'frame_coupler' },
  },
  {
    id: 'mod_monofilament_sweep_m', name: 'Monofilament Sweep M', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 44000, requiresTech: 'tech_fire_control',
    // A taut swing cuts NPC tethers in one pass and staggers lights. Ordinary rope force is unchanged.
    // The tether-cutter specialist uses this verb on the route before Fire Control unlocks the fitting.
    energyDraw: 6, mods: { masslineHeadId: 'monofilament_sweep' },
  },
  {
    id: 'mod_transverse_snare_m', name: 'Transverse Snare M', slotType: 'utility', size: 'M', tier: 3, mass: 6, price: 52000, requiresTech: 'tech_fire_control',
    // Clothesline: the first fast hostile crossing rebinds onto the kept anchor and tumbles (B11).
    energyDraw: 7, mods: { masslineHeadId: 'transverse_snare' },
  },
  {
    id: 'mod_twin_bridle_m', name: 'Twin Bridle M', slotType: 'utility', size: 'M', tier: 3, mass: 7, price: 68000, requiresTech: 'tech_fire_control',
    // Bolas throw: latch A then B within the 2 s combat window; relative speed tumbles both lights (B11).
    energyDraw: 8, mods: { masslineHeadId: 'twin_bridle' },
  },
  // The §7.1 behavior heads (mod_line_head_*): the catalog rows live in lineProgression.js with
  // the provenance model — one behavior per head, purchased at its rarity floor.
  ...LINE_HEAD_MODULES,
  {
    id: 'mod_targeting_computer_m', name: 'Targeting Computer M', slotType: 'utility', size: 'M', tier: 3, mass: 4, price: 40000, requiresTech: 'tech_fire_control',
    energyDraw: 4, mods: { weaponRangePct: 0.15, weaponDmgPct: 0.08 },
  },
  {
    // POINT-DEFENSE SERVO — an autonomous intercept verb, not a damage stat. While armed it watches
    // a short sphere around the hull and kills the nearest hostile projectile inside it on a
    // cooldown; missiles and slugs that would have hit simply die at the ring. Consumed by
    // systems/countermeasures.js from the fittings record (same pattern as the cloak trio).
    id: 'mod_pds_servo_s', name: 'Point-Defense Servo S', slotType: 'utility', size: 'S', tier: 3, mass: 3, price: 34000, requiresTech: 'tech_fire_control',
    shopOffers: { station_helios: { price: 23000 } },
    visuals: { part: 'greebles/greeble_antennas.glb' },
    energyDraw: 4, mods: { pointDefense: { radius: 240, cooldownS: 2.4, interceptPct: 1.0 } },
  },
  {
    // DECOY BUOY — a bait verb, not a bigger chaff puff. The deploy puts a persistent false contact
    // in the water: every missile that enters its radius re-attacks the buoy (chaff only diverts
    // missiles already aimed at YOU, for 3.5 s), and attacker locks decay while it broadcasts.
    // Same countermeasure keybind, same cooldown law — a different question answered.
    id: 'mod_decoy_buoy_s', name: 'Signal Decoy Buoy S', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 16500, requiresTech: 'tech_deflector_theory',
    energyDraw: 2,
    mods: { countermeasure: { kind: 'decoy', radius: 620, durationS: 8, cooldownS: 14, lockBreakPct: 0.6, divertPct: 0.9 } },
  },
  {
    id: 'mod_sensor_array_l', name: 'Sensor Array L', slotType: 'utility', size: 'L', tier: 3, mass: 8, price: 36000, requiresTech: 'tech_long_range_survey',
    // scanRpBonus: research points granted per ordinary freeflight scan pulse (missions writer).
    energyDraw: 5, mods: { radarRangePct: 0.60, scanRpBonus: 2 },
    visuals: { part: 'greebles/greeble_antennas.glb' },
  },
  {
    id: 'mod_drone_bay_l', name: 'Drone Bay L', slotType: 'utility', size: 'L', tier: 3, mass: 14, price: 80000, requiresTech: 'tech_drone_control',
    energyDraw: 4, mods: { droneBay: 1 },
  },
  {
    id: 'mod_jump_drive_m', name: 'Jump Drive T2 M', slotType: 'utility', size: 'M', tier: 2, mass: 6, price: 26000, requiresTech: 'tech_drive_tuning',
    energyDraw: 2, mods: { jumpDriveTier: 2 },
  },
  // Role kits (SPEC2/05): data-only hooks for economy/mining/tether progression.
  {
    id: 'mod_ram_plate', name: 'Ram Plate', slotType: 'utility', size: 'S', tier: 1, mass: 4, price: 6000,
    energyDraw: 0, mods: { ramDamageDealtMult: 1.80 },
    visuals: { part: 'greebles/greeble_armor_plates.glb' },
  },
  {
    // AL-LG-11 — the earned plate. Three committed player rams mint ONE copy bound to the hull
    // that did them (systems/ships.js owns the history, the award and every fitting gate). Not a
    // second damage tier: same stats, same greeble — earned, never bought. `purchasable:false`
    // keeps it off every rack and sandbox list; no `unique`/`baseId` — the physical uniqueness
    // lives in the rewardInstanceId binding, and a unique-flagged def with no wreck/lineage
    // reservation fails the loot audit (depthProgramLootAudit). `historyGate` is the data mirror
    // of the ships-owned threshold so a reader can see the earn rule on the catalog row itself.
    id: 'mod_ram_plate_scarred', name: 'Scarred Ram Plate', slotType: 'utility', size: 'S', tier: 1, mass: 4, price: 0,
    energyDraw: 0, purchasable: false,
    historyGate: { act: 'ram', count: 3 },
    mods: { ramDamageDealtMult: 1.80 },
    visuals: { part: 'greebles/greeble_armor_plates.glb' },
  },
  {
    // GRAVITY BUMPER — the first HULL BURST (design doc 2026-09-29 section 4). A timed, front-facing
    // special attack: press the burst key and for a few seconds the nose throws away every hostile
    // hull it touches, harder the faster you arrive (a Massline swing is the fastest way to arrive).
    // The hull counts as much heavier while it runs; nothing pushes back on you. Consumed via
    // derived.hullBurstKind (systems/ships.js), driven by systems/hullBurst.js, tuned in data/hullBurst.js.
    // One hull-burst module per hull: the type is the build.
    id: 'mod_gravity_bumper_s', name: 'Gravity Bumper S', slotType: 'utility', size: 'S', tier: 2, mass: 5, price: 24000,
    requiresTech: 'tech_graviton_drives',
    // The headline verb of the hull-burst overhaul sits on the first station's rack at first-haul terms
    // (same door as Swing Drive): docked at Helios it sells with no Graviton Drives stop. The catalog
    // price and the research gate stand at every other berth.
    shopOffers: { station_helios: { price: 12000 } },
    energyDraw: 0, mods: { hullBurst: 'gravity', hullBurstRank: 1 },
  },
  {
    // PYLON PROJECTOR — Linked Shield Pylons (Controlled Chaos packet 06). Deploy one endpoint, then a
    // second: a thin relation-selective shield wall stands between them. You and your allies cross it
    // both ways and shoot through it; hostile hulls, shots, beams, blasts and arcs stop at it. The
    // wall has one energy pool, strains, overloads and collapses; each pylon is a body hostile fire
    // can destroy, which drops the whole wall at once. Two pairs at a time. Tuned in data/shieldPylons.js,
    // run by systems/shieldPylons.js (the Digit6 verb; the binding owner labels the key).
    id: 'mod_pylon_projector_s', name: 'Pylon Projector S', slotType: 'utility', size: 'S', tier: 2, mass: 5, price: 28000,
    requiresTech: 'tech_deflector_theory',
    // First-station rack at first-haul terms (same door as Gravity Bumper): a pilot docked at Helios can
    // buy the wall without a research stop; the catalog price and the research gate stand elsewhere.
    shopOffers: { station_helios: { price: 16000 } },
    energyDraw: 3,
    mods: { pylonPairs: 2 },
    sentence: 'Place one pylon, then a second: hostile ships and shots stop at the wall between them; you and your allies pass.',
    description: 'A pylon projector and two pairs of deployable endpoints. Each endpoint is a body that hostile fire can destroy; the wall between a linked pair stops hostile hulls, shots, beams, blasts and arcs while you and your allies cross it both ways. Strain it too hard and it overloads; lose an endpoint and it collapses.',
  },
  {
    // FIRE LANCE — the finisher (design doc 2026-09-29 section 4). A narrow, short wedge you must fly straight
    // at: contact is thermal damage through the combat kernel, credited to you. A light or medium hull dies;
    // a heavy ignites and burns. Full effect at speed; a crawling touch only scorches. Same key as every hull
    // burst, one per hull; the type is the build. Tuned in data/hullBurst.js.
    id: 'mod_fire_lance_s', name: 'Fire Lance S', slotType: 'utility', size: 'S', tier: 3, mass: 5, price: 32000,
    requiresTech: 'tech_plasma_dynamics',
    energyDraw: 0, mods: { hullBurst: 'lance', hullBurstRank: 1 },
  },
  {
    // GRIP BUMPER — a battering ram with a hostage (design doc 2026-09-29 section 4). Press the burst key and
    // the nose catches the first LIGHT hostile hull it meets and carries it, helm lost; whatever the carried
    // hull hits is your doing. It lets go when the window ends, when you press the key again, or when the
    // hostage dies, and leaves faster than you fly. Medium and heavy hulls cannot be caught. One hull burst
    // per hull; the type is the build. Tuned in data/hullBurst.js.
    id: 'mod_grip_bumper_s', name: 'Grip Bumper S', slotType: 'utility', size: 'S', tier: 2, mass: 5, price: 22000,
    requiresTech: 'tech_tractor_systems',
    energyDraw: 0, mods: { hullBurst: 'grip', hullBurstRank: 1 },
  },
  // HULL-BURST RANK 2 (the owner's "upgradeable to last longer"). The same three modules one research step
  // higher, same S bay so a starter hull can carry them: rank 2 lasts 25% longer, reaches 20% farther and hits
  // 15% harder (data/hullBurst.js HULL_BURST_RANK_GAIN). One hull burst per hull; the higher rank wins.
  {
    id: 'mod_gravity_bumper_s_mk2', name: 'Gravity Bumper S Mk2', slotType: 'utility', size: 'S', tier: 3, mass: 5, price: 52000,
    requiresTech: 'tech_impulse_ballistics',
    energyDraw: 0, mods: { hullBurst: 'gravity', hullBurstRank: 2 },
  },
  {
    id: 'mod_fire_lance_s_mk2', name: 'Fire Lance S Mk2', slotType: 'utility', size: 'S', tier: 4, mass: 5, price: 72000,
    requiresTech: 'tech_payload_conduction',
    energyDraw: 0, mods: { hullBurst: 'lance', hullBurstRank: 2 },
  },
  {
    id: 'mod_grip_bumper_s_mk2', name: 'Grip Bumper S Mk2', slotType: 'utility', size: 'S', tier: 3, mass: 5, price: 48000,
    requiresTech: 'tech_drone_control',
    energyDraw: 0, mods: { hullBurst: 'grip', hullBurstRank: 2 },
  },
  {
    id: 'mod_winch_hd', name: 'Heavy-Duty Winch', slotType: 'utility', size: 'S', tier: 1, mass: 3, price: 12000,
    shopOffers: { station_helios: { price: 14000 } },
    energyDraw: 2, mods: { tetherReelRateMult: 1.80, tetherSpoolMult: 1.5 },
  },
  {
    // SWING DRIVE — a pendulum dash, not a straighter dash. On the dash keypress while a taut line
    // is latched, flightV3 redirects the whole impulse along the line's tangent (and uprates it),
    // so the dash swings you AROUND the anchor instead of off it. Without the module the same press
    // is the ordinary straight dash. Consumed via derived.swingDrive (systems/ships.js).
    // Helios keeps one on the rack at first-haul price: docked there it sells with no Drive Tuning
    // stop. The catalog price and the research gate stand at every other berth.
    id: 'mod_swing_drive_m', name: 'Swing Drive M', slotType: 'utility', size: 'M', tier: 2, mass: 5, price: 19000, requiresTech: 'tech_drive_tuning',
    shopOffers: { station_helios: { price: 12000 } },
    energyDraw: 3, mods: { swingDrive: true },
  },
  {
    // SWING DRIVE S — the same pendulum dash in the small bay the Hitch and Wasp actually carry.
    // The M sibling needs an M utility slot the starter hulls do not have; without this row the
    // first-haul rack sells a module the ship in front of it can never fit. Helios stocks it at
    // the same first-haul terms; elsewhere it sits on the Drive Tuning stop like its sibling.
    id: 'mod_swing_drive_s', name: 'Swing Drive S', slotType: 'utility', size: 'S', tier: 1, mass: 3, price: 14000, requiresTech: 'tech_drive_tuning',
    // First-haul terms against the derived economy: a complete defended-raid sweep (raider
    // bounty + loot, the wreck scrap and electronics) is worth a few hundred CR at Helios, never
    // the ~2.4k the old 7,400 rack assumed. The stake alone cannot buy it; the raider bounty, the
    // Hitch starter cut or one small Helios sale closes the gap (seed 4242 docks with 5,172).
    shopOffers: { station_helios: { price: 5100 } },
    energyDraw: 2, mods: { swingDrive: true },
  },
  {
    // VEIL STEP — the rogue's boost. While this is fitted, Shift is not a thruster.
    // Hold it and a shadow of the hull sits ahead; release and the ship is there,
    // paid from the same boost meter. Helios keeps one on the rack with no research
    // stop so a starter bay can fit it the hour it is bought.
    id: 'mod_veil_step', name: 'Veil Step', slotType: 'utility', size: 'S', tier: 1, mass: 2, price: 9800,
    shopOffers: { station_helios: { price: 4200 } },
    energyDraw: 1, mods: { phaseBlink: true },
  },
  {
    id: 'mod_boomerang_run', name: 'Boomerang Run', slotType: 'utility', size: 'S', tier: 1, mass: 3, price: 12000,
    energyDraw: 0, mods: { heroManeuver: 'boomerang_bomb_run' },
    sentence: 'Lock an enemy and press Bomb to bank through it and drop a real bomb, then snap back to a clear spot.',
  },
  {
    id: 'mod_pinball_rush', name: 'Pinball Rush', slotType: 'utility', size: 'S', tier: 1, mass: 3, price: 12000,
    shopOffers: { station_helios: { price: 18000 } },
    visuals: { part: 'greebles/greeble_armor_plates.glb' },
    energyDraw: 0, mods: { heroManeuver: 'pinball_rush' },
    sentence: 'Hold Boost while aiming at an enemy down a clear lane, then release for one charged dash that rams whatever is in the way.',
  },
  {
    // LOOT MAGNET — reach without the line. Debris shards and jettisoned pods inside the ring are
    // drawn to the hull (bounded attraction through physics authority), so salvage is a fly-by
    // instead of a latch-per-piece. Consumed via derived.lootMagnetRange by systems/lootShards.js.
    id: 'mod_loot_magnet_s', name: 'Loot Magnet Ring S', slotType: 'utility', size: 'S', tier: 1, mass: 2, price: 9000, requiresTech: 'tech_tractor_systems',
    energyDraw: 2, mods: { lootMagnetRange: 420 },
  },
  {
    // MASS FLAIL — the tow IS the weapon. While a line is attached and the load outmasses the
    // hull, direct contacts the player makes carry the load's mass into the hit: the towed body
    // turns every bump into a flail strike scaled by what you drag (collisionConsequences reads
    // derived.towFlail + the live tether target mass). Towing ore into a fight becomes a decision.
    id: 'mod_mass_flail_rig_m', name: 'Mass Flail Rig M', slotType: 'utility', size: 'M', tier: 2, mass: 6, price: 21000, requiresTech: 'tech_tractor_systems',
    energyDraw: 0, mods: { towFlail: true },
  },
  {
    id: 'mod_massline_spool_m', name: 'Industrial Line Spool', slotType: 'utility', size: 'M', tier: 3,
    mass: 8, price: 46000, requiresTech: 'tech_bulk_logistics',
    energyDraw: 4, mods: { tetherSpoolMult: 3 },
  },
  {
    id: 'mod_massline_spool_l', name: 'Capital Line Spool', slotType: 'utility', size: 'L', tier: 5,
    mass: 20, price: 220000, requiresTech: 'tech_fire_control',
    energyDraw: 8, mods: { tetherSpoolMult: 6 },
  },
  // Massline Physics Identity (Wave M2 §4.2): activated stealth. cloakBaseRadius is the DETECTION
  // ring while dark (smaller = better cloak); drain/recharge are the energy-bar rates per second.
  // Consumed by systems/cloak.js via the fittings record — deliberately NOT folded into derived.
  {
    id: 'mod_cloak_mk1', name: 'Shroud Cloak Mk1', slotType: 'utility', size: 'M', tier: 2, mass: 6, price: 34000,
    energyDraw: 3, mods: { cloakBaseRadius: 320, cloakDrainPerS: 0.09, cloakRechargePerS: 0.06 },
  },
  {
    id: 'mod_cloak_mk2', name: 'Shroud Cloak Mk2', slotType: 'utility', size: 'M', tier: 4, mass: 8, price: 120000, requiresTech: 'tech_drive_tuning',
    energyDraw: 5, mods: { cloakBaseRadius: 210, cloakDrainPerS: 0.07, cloakRechargePerS: 0.08 },
  },
  {
    id: 'unique_quietcloak', baseId: 'mod_cloak_mk2', name: 'Quietcloak', slotType: 'utility', size: 'M', tier: 4, mass: 8, price: 0,
    energyDraw: 5, purchasable: false, unique: true, salvageOnly: true,
    mods: { cloakBaseRadius: 168, cloakDrainPerS: 0.056, cloakRechargePerS: 0.096 },
    variantBonuses: { cloakRadiusPct: -0.20, cloakDrainPct: -0.20, cloakRechargePct: 0.20 },
  },
  {
    id: 'mod_charge_rack', name: 'Impulse Charge Rack', slotType: 'utility', size: 'S', tier: 1, mass: 2, price: 18000,
    energyDraw: 1, mods: { impulseChargeCapacity: 8 },
  },
  {
    id: 'mod_charge_vector_rack', name: 'Vector Charge Rack', slotType: 'utility', size: 'S', tier: 3, mass: 3, price: 52000,
    requiresTech: 'tech_impulse_ballistics', energyDraw: 2,
    mods: { impulseChargeCapacity: 8, bombPropulsion: true },
  },
  {
    id: 'mod_drill_amp', name: 'Drill Amp', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 24000,
    energyDraw: 2, mods: { richCoreRingPctBonus: 0.04 },
  },
  {
    id: 'mod_survey_suite', name: 'Survey Suite', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 30000,
    energyDraw: 3, mods: { scannerRadiusMult: 1.50, pingPersistMult: 2.00, radarRangePct: 0.35 },
  },
  {
    id: 'unique_deepsurvey_suite', baseId: 'mod_survey_suite', name: 'Deepsurvey Suite', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 0,
    energyDraw: 4.5, purchasable: false, unique: true, salvageOnly: true,
    mods: { scannerRadiusMult: 2.25, pingPersistMult: 4.00, radarRangePct: 0.35, overusePingThreshold: 3 },
    variantBonuses: { scannerRadiusPct: 0.50, pingPersistPct: 1.00, energyDrawPct: 0.50 },
  },
  {
    id: 'mod_smuggler_hold', name: 'Smuggler Hold', slotType: 'cargo', size: 'S', tier: 2, mass: 4, price: 38000,
    energyDraw: 0, legality: 'contraband', mods: { hiddenCargoPct: 0.20, cargoFlat: 8 },
  },
  {
    id: 'mod_smuggler_hold_m', name: 'Smuggler Hold M', slotType: 'cargo', size: 'M', tier: 3, mass: 8, price: 92000,
    requiresTech: 'tech_bulk_logistics', energyDraw: 1, legality: 'contraband',
    mods: { hiddenCargoPct: 0.35, cargoFlat: 20 },
  },
  {
    id: 'mod_sensor_scrambler_s', name: 'Sensor Scrambler S', slotType: 'utility', size: 'S', tier: 1, mass: 2, price: 16000,
    energyDraw: 2, legality: 'restricted',
    mods: { scannerCloak: 0.25 },
  },
  {
    id: 'mod_sensor_scrambler_m', name: 'Sensor Scrambler M', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 48000,
    requiresTech: 'tech_drive_tuning', energyDraw: 4, legality: 'contraband',
    mods: { scannerCloak: 0.50 },
  },
  {
    id: 'unique_phantom_scrambler', baseId: 'mod_sensor_scrambler_m', name: 'Phantom Scrambler', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 0,
    energyDraw: 4, purchasable: false, unique: true, salvageOnly: true,
    mods: { scannerCloak: 0.70 },
    variantBonuses: { scannerCloakPct: 0.40 },
  },
  // Countermeasures (P1-7): chaff breaks missile locks + diverts in-flight missiles to a decoy
  // cloud; ECM jams homing guidance (turnRate → 0) for a duration. Both use the utility slot, are
  // cooldown-gated (not consumable ammo — keeps the loop simple), and give missiles real counterplay
  // beyond pure dodging. Triggered by the player (keybind) + auto-deployed by AI ships that equip one.
  {
    id: 'mod_chaff_dispenser_m', name: 'Chaff Dispenser M', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 14000, requiresTech: 'tech_deflector_theory',
    energyDraw: 1,
    mods: { countermeasure: { kind: 'chaff', radius: 380, durationS: 3.5, cooldownS: 8, lockBreakPct: 1.0, divertPct: 0.85 } },
  },
  {
    id: 'unique_smokesong_chaff', baseId: 'mod_chaff_dispenser_m', name: 'Smokesong Chaff', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 0,
    energyDraw: 1, purchasable: false, unique: true, salvageOnly: true,
    mods: { countermeasure: { kind: 'chaff', radius: 608, durationS: 3.5, cooldownS: 16, lockBreakPct: 1.0, divertPct: 1.0, divertChanceMult: 1.50 } },
    variantBonuses: { radiusPct: 0.60, divertPct: 0.50, cooldownPct: 1.00 },
  },
  {
    id: 'mod_ecm_jammer_l', name: 'ECM Jammer L', slotType: 'utility', size: 'L', tier: 4, mass: 10, price: 62000, requiresTech: 'tech_fire_control',
    energyDraw: 6,
    mods: { countermeasure: { kind: 'ecm', radius: 520, durationS: 4.0, cooldownS: 12, lockBreakPct: 0.6, turnRateMult: 0.0 } },
  },
  {
    id: 'mod_thermal_sink_s', name: 'Accelerator S', slotType: 'utility', size: 'S', tier: 1, mass: 2, price: 6500,
    energyDraw: 1,
    mods: { weaponProjSpeedPct: 0.25 },
  },
  {
    id: 'mod_thermal_sink_m', name: 'Accelerator M', slotType: 'utility', size: 'M', tier: 2, mass: 4, price: 18000, requiresTech: 'tech_beam_focusing',
    energyDraw: 2,
    mods: { weaponProjSpeedPct: 0.40 },
  },
  {
    id: 'unique_cryo_shroud_sink', baseId: 'mod_thermal_sink_m', name: 'Cryo Accelerator', slotType: 'utility', size: 'M', tier: 3, mass: 4, price: 0,
    energyDraw: 3, purchasable: false, unique: true, salvageOnly: true,
    mods: { weaponProjSpeedPct: 0.65, weaponDmgPct: 0.05 },
    variantBonuses: { weaponProjSpeedPct: 0.65, weaponDmgPct: 0.05 },
  },
  // SP1 chain wrecks (D13-D16, uniqueWrecks.js): one authored salvage-only unique per hull.
  {
    id: 'unique_quadrille_box_reader', baseId: 'mod_cargo_scanner_s', name: 'Quadrille Box-Reader', slotType: 'utility', size: 'S', tier: 1, mass: 1, price: 0,
    energyDraw: 1, purchasable: false, unique: true, salvageOnly: true,
    mods: { revealCargo: true, scanRangeMult: 1.40 },
    variantBonuses: { scanRangePct: 0.40 },
  },
  {
    id: 'unique_double_entry_mask', baseId: 'mod_sensor_scrambler_m', name: 'Double-Entry Mask', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 0,
    energyDraw: 4, purchasable: false, unique: true, salvageOnly: true,
    mods: { scannerCloak: 0.62, scanRangeMult: 1.10 },
    variantBonuses: { scannerCloakPct: 0.24 },
  },
  {
    id: 'unique_first_notch_marker', baseId: 'mod_triangulation_suite_s', name: 'First-Notch Marker', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 0,
    energyDraw: 2, purchasable: false, unique: true, salvageOnly: true,
    mods: { anomalyPingReduction: 2, scannerRadiusMult: 1.25 },
    variantBonuses: { scannerRadiusPct: 0.25 },
  },
  {
    id: 'unique_regular_mass_shifter', baseId: 'mod_cargo_compactor_l', name: 'Regular Mass-Shifter', slotType: 'cargo', size: 'L', tier: 3, mass: 6, price: 0,
    energyDraw: 0, purchasable: false, unique: true, salvageOnly: true,
    mods: { cargoFlat: 132, cargoCapPct: 0.18 },
    variantBonuses: { cargoCapPct: 0.20 },
  },

  // ===================== ADVENTURE TRAIT RIGS (PQ-133.11) =====================
  // Ids match landed attack traits so a fitted slot is the same grammar the compiler already
  // knows. They are Adventure station stock only (`adventureOnly`): the Swarm Bench never sells
  // a trait — the level-up hand grants traits as ranked cards, and a bought row would stack on
  // the same trait the hand already gave (fh2-feel-swarm-curve-09b). The Twin Mount rig carries
  // rank 2: it replaces the retired Triad Mount, whose one rank threw two extra bolts, and a
  // pilot who bought the M rig keeps that power (the v28 save migration swaps the fitting).
  {
    id: 'mod_twin_mount_mk1', name: 'Twin Mount I',
    slotType: 'utility', size: 'S', tier: 1, mass: 3, price: 1200, energyDraw: 2,
    requiresTech: 'tech_attack_topology', adventureOnly: true, attackTraits: ['mod_twin_mount'],
    shopOffers: ADVENTURE_HOUR_ONE_OFFERS.twinMount,
    sentence: 'Adds one bolt beside the original shot.',
  },
  {
    id: 'mod_twin_mount', name: 'Twin Mount', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 12000,
    requiresTech: 'tech_attack_topology', energyDraw: 2, attackTraitRank: TWIN_MOUNT_RANK, adventureOnly: true,
  },
  {
    id: 'mod_piercing_core', name: 'Piercing Core', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 14000,
    requiresTech: 'tech_attack_topology', energyDraw: 1, adventureOnly: true,
  },
  {
    id: 'mod_forked_core', name: 'Forked Core', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 18000,
    requiresTech: 'tech_attack_topology', energyDraw: 2, adventureOnly: true,
  },
  {
    id: 'mod_bank_shot', name: 'Bank Shot', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 16000,
    requiresTech: 'tech_ricochet_ballistics', energyDraw: 2, adventureOnly: true,
    shopOffers: ADVENTURE_HOUR_ONE_OFFERS.bankShot,
  },
  {
    id: 'mod_smart_bank', name: 'Smart Bank', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 44000,
    requiresTech: 'tech_ricochet_ballistics', energyDraw: 5, legality: 'contraband', adventureOnly: true,
  },
  {
    id: 'mod_ion_payload', name: 'Ion Payload', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 15000,
    requiresTech: 'tech_payload_conduction', energyDraw: 2, legality: 'restricted', adventureOnly: true,
  },
  {
    id: 'mod_incendiary_payload', name: 'Incendiary Payload', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 17000,
    requiresTech: 'tech_payload_conduction', energyDraw: 2, legality: 'restricted', adventureOnly: true,
  },
  {
    id: 'mod_gravity_tag', name: 'Gravity Tag', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 16000,
    requiresTech: 'tech_payload_conduction', energyDraw: 2, adventureOnly: true,
  },
  {
    id: 'mod_relay_arc', name: 'Relay Arc', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 22000,
    requiresTech: 'tech_payload_conduction', energyDraw: 3, legality: 'restricted', adventureOnly: true,
  },
  {
    id: 'mod_bank_relay', name: 'Bank Relay', slotType: 'utility', size: 'M', tier: 3, mass: 5, price: 48000,
    requiresTech: 'tech_ricochet_ballistics', energyDraw: 4, legality: 'restricted', adventureOnly: true,
  },
  {
    id: 'mod_tether_capacitor', name: 'Tether Capacitor', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 20000,
    requiresTech: 'tech_tractor_systems', energyDraw: 3, adventureOnly: true,
  },
  {
    id: 'mod_conductive_path', name: 'Conductive Path', slotType: 'utility', size: 'M', tier: 3, mass: 4, price: 36000,
    requiresTech: 'tech_payload_conduction', energyDraw: 3, legality: 'restricted', adventureOnly: true,
  },
  {
    id: 'mod_cryo_payload', name: 'Cryo Payload', slotType: 'utility', size: 'S', tier: 2, mass: 3, price: 19000,
    requiresTech: 'tech_payload_conduction', energyDraw: 2, adventureOnly: true,
  },
  {
    id: 'mod_cryo_gyros', name: 'Cryo Gyros', slotType: 'utility', size: 'M', tier: 3, mass: 7, price: 62000,
    requiresTech: 'tech_orbit_cryo', energyDraw: 8, adventureOnly: true,
  },
  {
    id: 'mod_herald_fan', name: 'Herald Fan', slotType: 'utility', size: 'S', tier: 2, mass: 2, price: 11000,
    requiresTech: 'tech_attack_topology', energyDraw: 1, adventureOnly: true,
  },
  {
    // A named attack trait (attackTraits.js, trait rank cards). Formerly the CRU-038 armory
    // synthesis of Bank Shot + Relay Arc + Ion Payload; fh2-feel-swarm-curve-09b retired that
    // shelf, and the trait now reaches Swarm runs as a card, never as Bench stock.
    id: 'mod_storm_carom', name: 'Storm Carom', slotType: 'utility', size: 'S', tier: 4, mass: 6, price: 96000,
    requiresTech: 'tech_ricochet_ballistics', energyDraw: 6, legality: 'restricted', adventureOnly: true,
  },
  // ── FACTION EXCLUSIVES — standing-gated hardware (`exclusivity: { factionId, minRep }`). The
  // owning faction fits these only at Allied standing (rep ≥ 400, the tier systems/factions.js
  // names at min 400): ships.isUnlocked answers the standing ledger, the research tree plays no
  // part, and no station rack bypasses the gate — faction yards do not stock rivals' exclusives.
  // The buy price still quotes through the normal standing-discount path. Every `mods` key below
  // is one the derived-stats fold in systems/ships.js actually reads.
  {
    // CONCORD SANCTION SPOOL — the Navy's own tow line, one step past the Industrial Spool
    // (tetherSpoolMult 4 vs 3; the fold takes the strongest fitted spool).
    id: 'mod_sanction_spool', name: 'Concord Sanction Spool', slotType: 'utility', size: 'M', tier: 4,
    mass: 14, price: 88000, energyDraw: 6,
    exclusivity: { factionId: 'faction_scn', minRep: 400 },
    mods: { tetherSpoolMult: 4 },
  },
  {
    // COLLECTIVE DEEP-SCOOP — the miners' pickup reach. The freeflight ore scoop resolves
    // max(floor 800, derived.magnetRange) in systems/mining.js, so a bigger radius is ore taken
    // at a pass — a wired physical fact, not a catalog promise.
    id: 'mod_deep_scoop_array_m', name: 'Deep-Scoop Array M', slotType: 'utility', size: 'M', tier: 4,
    mass: 10, price: 82000, energyDraw: 5,
    exclusivity: { factionId: 'faction_dmc', minRep: 400 },
    mods: { magnetRange: 2000 },
  },
  {
    // REACH SPLITBURNER — the smugglers' door out. The afterburner envelope keys are
    // capability ratings (strongest fitted burner wins) that land in derived.boost and drive the
    // boost cap in systems/flightV3.js: hotter, longer, and back on the pipe sooner than the
    // stock Afterburner M (0.40 / 4 s / 12 s).
    id: 'mod_splitburner_m', name: 'Reach Splitburner M', slotType: 'utility', size: 'M', tier: 4,
    mass: 7, price: 86000, energyDraw: 12,
    exclusivity: { factionId: 'faction_reach', minRep: 400 },
    mods: { boostTopSpeedPct: 0.55, boostDurS: 6, boostCdS: 10 },
  },
];

// ─────────────────────────────── user content (PQ-172.00) ───────────────────────────────
// Same contract as weapons.js: user JSON records validate against the shipped field/vocab set at
// module-eval time and merge before consumers snapshot MODULES. Rejections are listed per-mod.

const USER_MODULE_KEYS = new Set([
  'id', 'name', 'slotType', 'size', 'tier', 'mass', 'price', 'requiresTech', 'baseId',
  'energyDraw', 'mods', 'dps', 'range', 'rareOreChance', 'directToCargo',
  'legality', 'behavior', 'description', 'visuals', 'sentence',
  'purchasable', 'unique', 'salvageOnly', 'variantBonuses',
]);
const USER_MODULE_SLOT_TYPES = new Set(['shield', 'engine', 'cargo', 'mining', 'thruster', 'utility']);
const USER_MODULE_SIZES = new Set(['S', 'M', 'L']);

function userModuleProblem(rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return 'record must be an object';
  for (const key of Object.keys(rec)) {
    if (!USER_MODULE_KEYS.has(key)) return `unknown field "${key}"`;
  }
  if (typeof rec.id !== 'string' || !/^(mod|unique)_[a-z0-9_]+$/.test(rec.id)) {
    return 'id must match mod_* or unique_*';
  }
  if (typeof rec.name !== 'string' || !rec.name.trim()) return 'name is required';
  if (!USER_MODULE_SLOT_TYPES.has(rec.slotType)) {
    return `slotType must be one of ${[...USER_MODULE_SLOT_TYPES].join(', ')}`;
  }
  if (!USER_MODULE_SIZES.has(rec.size)) return 'size must be S, M, or L';
  if (!Number.isInteger(rec.tier) || rec.tier < 1 || rec.tier > 5) return 'tier must be an integer 1-5';
  for (const f of ['mass', 'price']) {
    if (typeof rec[f] !== 'number' || !Number.isFinite(rec[f]) || rec[f] < 0) {
      return `${f} must be a non-negative number`;
    }
  }
  if (rec.mods != null && (typeof rec.mods !== 'object' || Array.isArray(rec.mods))) {
    return 'mods must be an object';
  }
  if (rec.energyDraw != null && (typeof rec.energyDraw !== 'number' || !Number.isFinite(rec.energyDraw))) {
    return 'energyDraw must be a number';
  }
  if (rec.sentence != null && (typeof rec.sentence !== 'string' || !rec.sentence.trim() || /[\r\n]/.test(rec.sentence))) {
    return 'sentence must be one non-empty line';
  }
  if (rec.requiresTech != null && (typeof rec.requiresTech !== 'string' || !rec.requiresTech.startsWith('tech_'))) {
    return 'requiresTech must be a tech_* id';
  }
  if (rec.baseId != null && typeof rec.baseId !== 'string') return 'baseId must be a string id';
  for (const f of ['purchasable', 'unique', 'salvageOnly', 'directToCargo']) {
    if (rec[f] != null && typeof rec[f] !== 'boolean') return `${f} must be a boolean`;
  }
  if (rec.variantBonuses != null && (typeof rec.variantBonuses !== 'object' || Array.isArray(rec.variantBonuses))) {
    return 'variantBonuses must be an object';
  }
  if (rec.visuals != null && (typeof rec.visuals !== 'object' || Array.isArray(rec.visuals))) {
    return 'visuals must be an object';
  }
  return null;
}

function mergeUserModules(base) {
  const candidates = userContentCandidates('modules');
  if (!candidates.length) return base;   // no payload → the shipped array, untouched
  const takenIds = new Set(base.map((m) => m.id));
  const merged = [...base];
  for (const cand of candidates) {
    const rec = cand.record;
    const problem = userModuleProblem(rec)
      || claimUserContentId('modules', rec.id, cand.modId, takenIds)
      || (rec.baseId && !takenIds.has(rec.baseId) && !merged.some((m) => m.id === rec.baseId)
        ? `baseId "${rec.baseId}" does not resolve to a known module` : null);
    if (problem) {
      rejectUserContent(cand.modId, 'modules', rec && rec.id, problem, cand.file);
      continue;
    }
    merged.push(rec);
    acceptUserContent(cand.modId, 'modules', rec.id, cand.file);
  }
  return merged;
}

// One plain line per module: what it does in the air. Not a price, a mass, or a stat.
// The fit screen already prints `sentence` on the row. Unwired promises are not claimed —
// an afterburner and a market uplink do not move the ship or the prices the sim reads.
const MODULE_AIR_SENTENCE = Object.freeze({
  mod_hull_patch_kit_s: 'Bolt-on plates over the old seams. The hull takes one more knock before it opens.',
  mod_harbor_brake_s: 'Brakes a quarter harder. Turning and sliding stay exactly as the hull was built.',
  mod_cargo_net_s: 'A net over the deck plates. Twenty more units ride without sliding.',
  mod_scoop_ring_s: 'Loose rock drifts to the hull from farther out. You stop chasing single stones.',
  mod_shield_liner_s: 'A liner inside the emitter. The shield holds a little longer and comes back sooner.',
  mod_shield_booster_s: 'A thicker shield that keeps rebuilding while you fly.',
  mod_shield_capacitor_m: 'A much thicker shield, and it comes back faster.',
  mod_shield_aegis_l: 'The heavy shield. It soaks a fight and rebuilds afterward.',
  unique_choir_bell_aegis: 'The heavy shield, and once a fight it knocks a missile back.',
  mod_engine_ion_m: 'The standard drive. Thrust, boost and travel speed as this hull was built.',
  mod_engine_fusion_m: 'More thrust, a faster boost and a faster travel speed than the Ion Thruster.',
  mod_engine_sprint_m: 'Accelerates hardest, but boosts and travels slower than the Fusion Drive and draws more power.',
  mod_engine_endurance_m: 'A stronger boost and a faster travel speed than the Fusion Drive, on less power. Slower to get moving, so start the burn early.',
  mod_engine_warp_l: 'The fastest boost you can buy, with more thrust than the Fusion Drive. Travels like the Endurance Drive; your fighting speed is unchanged.',
  unique_pale_coil_warp_drive: 'A faster boost and travel speed than the Warp Coil, and once a fight it jumps you a short way.',
  mod_thruster_stock_s: 'The standard set for a small bay. Turn, slide and stop as this hull was built.',
  mod_thruster_stock_m: 'The standard set for a medium bay. Turn, slide and stop as this hull was built.',
  mod_thruster_stock_l: 'The standard set for a large bay. Turn, slide and stop as this hull was built.',
  mod_thruster_stripped_s: 'Turns, slides and brakes worse than the stock set, and nothing makes up for it.',
  mod_thruster_vernier_m: 'The nose comes around harder, and you slide and stop with more authority.',
  mod_thruster_gimbal_l: 'The strongest manoeuvring set. It turns, slides and stops harder than the stock cluster.',
  mod_cargo_pod_m: 'More room in the hold. The mass is what you feel once it is full.',
  mod_cargo_expander_l: 'A much larger hold. You will feel the mass when it is full.',
  mod_cargo_compactor_l: 'More hold, and the space you already have packs tighter.',
  mod_mining_laser_s: 'Bites ore. Hold it and the beam runs hot until you let it vent.',
  mod_mining_beam_m: 'Cuts ore faster and farther than the starter laser.',
  mod_mining_pulverizer_l: 'A heavy cut, and sometimes it cracks a rare seam.',
  mod_mining_industrial_l: 'The deepest cut. Ore goes straight into the hold.',
  mod_repulsion_trap_s: 'Brake and throw to drop a charge behind you that shoves whoever flies into it.',
  mod_cargo_scanner_s: 'Reads what another hull is carrying.',
  unique_truesight_scanner: 'Reads a hold, and from farther out than a stock scanner.',
  mod_market_data_s: 'Streams live exchange quotes from every station in this sector while you fly it.',
  mod_triangulation_suite_s: 'Finds the exact position of an anomaly in two scans instead of three.',
  mod_shield_hardener_m: 'The same hit takes less out of the hull.',
  mod_afterburner_m: 'Hold boost for a four-second burn: much faster. After that you have your ordinary boost, and in twelve seconds it lights again.',
  mod_repair_nanobots_m: 'The hull knits itself back together between fights.',
  unique_knitbots: 'Heals the hull a little faster between fights than the stock nanobots, and knits parked drones back to strength.',
  mod_tractor_beam_m: 'Picks up ore and wrecks without stopping on them.',
  unique_tideline_tractor: 'Picks up a whole wreck, from farther out than a stock tractor.',
  unique_no_cut_filament: 'A taut swing cuts a hostile line.',
  unique_toll_saint_bridle: 'Anchors two points at once, and the pull tumbles light hulls.',
  unique_broken_ring_whip: 'Stores the stretch of a swing and gives it back as a snap.',
  mod_elastic_whip_m: 'Stretch the line, then spend that stored snap when you cut it.',
  mod_snap_whip_s: 'The Elastic Whip with the Heavy-Duty Winch built in: the line reels back much faster.',
  mod_serrated_sweep_s: 'The Monofilament Sweep with a charge rack built in: a taut swing still cuts, and you still carry charges.',
  mod_battering_ram_s: 'The Afterburner and the Ram Plate in one part: the boost is the attack.',
  mod_tractor_beam_s: 'The Tractor Beam with a longer reach: it picks up ore from farther out.',
  mod_frame_coupler_m: 'Holds a heavy tow on a hitch so the load turns with you.',
  mod_monofilament_sweep_m: 'A taut swing cuts a hostile line and staggers a light hull.',
  mod_transverse_snare_m: 'A fast hull that crosses your line gets snatched and tumbled.',
  mod_twin_bridle_m: 'Latch two targets close together and the line tumbles both.',
  mod_targeting_computer_m: 'Your guns reach farther and hit harder.',
  mod_pds_servo_s: 'Knocks down a shot or a missile that gets in close.',
  mod_decoy_buoy_s: 'Drops a false blip that missiles chase instead of you.',
  mod_sensor_array_l: 'Sees contacts farther out.',
  mod_drone_bay_l: 'Room for one mining drone that earns credits while it works on its own.',
  mod_jump_drive_m: 'Jumps you farther than the hull\'s own drive.',
  mod_ram_plate: 'The hull itself hits harder when you mean to ram.',
  mod_ram_plate_scarred: 'Earned through three rams; it only fits the hull that did them.',
  mod_gravity_bumper_s: 'Boost into a body to throw it from the nose. More closing speed means a harder shove.',
  mod_fire_lance_s: 'Boost to light a narrow burning lance on the nose. Drive it through a target while the boost lasts.',
  mod_grip_bumper_s: 'Boost to catch a light hostile on the nose. Carry it into the pile, then release boost to let it go.',
  mod_gravity_bumper_s_mk2: 'Boost with a wider, stronger gravity bumper. The upgrade stays active while your boost is burning.',
  mod_fire_lance_s_mk2: 'Boost with a longer, hotter nose lance. Keep contact while the boost meter is paying for it.',
  mod_grip_bumper_s_mk2: 'Boost with a wider grip to catch and carry a hostile hull. Release boost to release the catch.',
  mod_winch_hd: 'Reels a line in faster, and you can swing from farther away.',
  mod_swing_drive_m: 'A dash on a taut line swings you around the anchor instead of off it.',
  mod_swing_drive_s: 'The same swing-around dash, in the small bay a starter hull can fit.',
  mod_veil_step: 'Hold boost and a shadow of the ship sits ahead. Release, and you are there. While fitted, this replaces the ordinary boost.',
  mod_loot_magnet_s: 'Debris and pods drift into the hull as you fly past.',
  mod_mass_flail_rig_m: 'While you tow something heavier than you, a bump hits with the load\'s mass.',
  mod_massline_spool_m: 'A longer line, so you can swing off things much farther away.',
  mod_massline_spool_l: 'The longest line. The swing starts from far outside a fight.',
  mod_cloak_mk1: 'Shrinks the range at which you are seen, and it drinks power while dark.',
  mod_cloak_mk2: 'Harder to see than the first shroud, and it recovers faster when you drop it.',
  unique_quietcloak: 'A tighter detection ring than the Mk II shroud, and it drinks less power while dark.',
  mod_charge_rack: 'Carries charges you can throw and set off.',
  mod_charge_vector_rack: 'Carries the same charges, and you can kick one out behind you.',
  mod_drill_amp: 'When a rock opens on a rich core, you have a little longer to strike it.',
  mod_survey_suite: 'The scan ring is wider, and a ping stays up longer.',
  unique_deepsurvey_suite: 'A wider scan than the stock suite, and the ping lingers longer.',
  mod_smuggler_hold: 'A little more cargo, and part of the hold does not show on a scan.',
  mod_smuggler_hold_m: 'More hidden hold. A scan misses more of what you carry.',
  mod_sensor_scrambler_s: 'A customs scan of your hold is 25 points less likely to find contraband.',
  mod_sensor_scrambler_m: 'A customs scan of your hold is 50 points less likely to find contraband.',
  unique_phantom_scrambler: 'A customs scan of your hold is 70 points less likely to find contraband.',
  mod_chaff_dispenser_m: 'Breaks a missile lock and pulls the shot off you.',
  unique_smokesong_chaff: 'A wider chaff cloud that pulls missiles off you.',
  mod_ecm_jammer_l: 'Jams a missile\'s steering so it stops turning toward you.',
  mod_thermal_sink_s: 'Your shots fly a quarter faster — less lead, same reach. Beams reach further instead.',
  mod_thermal_sink_m: 'Your shots fly two-fifths faster, and beams reach further.',
  unique_cryo_shroud_sink: 'Your shots fly two-thirds faster, and hit a little harder.',
  mod_twin_mount: ADVENTURE_TRAIT_MAP_BY_ID.mod_twin_mount.blurb,
  mod_piercing_core: 'A hit keeps going into the hull behind the first.',
  mod_forked_core: 'On its first hit, the shot splits in two weaker shots.',
  mod_bank_shot: 'Shots bounce off stone.',
  mod_smart_bank: 'After a bounce, the shot steers toward a hostile.',
  mod_ion_payload: 'A hit leaves the target ionized: sluggish to steer, half its shots misfire and slow to recover power.',
  mod_incendiary_payload: 'A hit sets the target burning.',
  mod_gravity_tag: 'A hit marks the target so gravity wells and pulls grip it three times harder.',
  mod_relay_arc: 'A hit jumps to a nearby enemy. The chain never hits the same ship twice.',
  mod_bank_relay: 'A bounced hit can jump onward. A direct hit cannot.',
  mod_tether_capacitor: 'Shots into the hull on your line hit harder, up to a cap.',
  mod_conductive_path: 'Chains jump only to ionized targets. Pair it with an Ion Payload so the chain always has somewhere to go.',
  mod_cryo_payload: 'A hit freezes the steering of the target for a moment and a half: it keeps drifting and can barely turn.',
  mod_cryo_gyros: 'Two orbiting nodes freeze whatever passes close.',
  mod_herald_fan: ADVENTURE_TRAIT_MAP_BY_ID.mod_herald_fan.blurb,
  mod_storm_carom: 'A bounced hit jumps through up to two more enemies and leaves them ionized. A direct hit cannot jump.',
  mod_sanction_spool: 'A longer line than the Industrial Line Spool. Sold only to captains the Concord trusts.',
  mod_deep_scoop_array_m: 'Draws loose ore in from farther out than any other scoop. Sold only to crews the Collective trusts.',
  mod_splitburner_m: 'A faster, longer boost that is ready again sooner. Sold only to runners the Reach trusts.',
  mod_filter_stack_s: 'Contaminated space fouls the hull more slowly.',
  mod_filter_stack_m: 'Contaminated space fouls the hull much more slowly than the small filter.',
  mod_bio_spectral_pass_s: 'Living things show what they are one scan sooner.',
  mod_field_coherence_meter: 'Inside a colonized field, the flight log notes whether that ecology is still coherent.',
  mod_quarantine_locker_s: 'Biohazard cargo in the hold does not foul the hull.',
  mod_hull_purge_ring_m: 'Dock once and a fouled hull is scrubbed clean.',
  mod_heat_lure_s: 'Throw a charge that burns hotter than you, and heat-hunters chase it.',
  mod_quiet_mask_s: 'Animals that hunt by heat notice this hull later.',
  mod_relay_needle_s: 'Shows on your scanner whether the link of a relay creature is intact or cut.',
  mod_capture_cradle_m: 'Release a latched animal and it comes aboard alive, if the hold has room.',
  mod_precursor_handshake_s: 'A machine site decides it trusts you in half the time.',
  mod_containment_seal_s: 'A station that would turn away living or infected cargo takes it instead, at a lower price.',
  mod_filament_contrast_s: 'In a colonized field, false contacts are marked with a question mark.',
  mod_host_cartography_s: 'Crossing into a colonized field names the hull under the growth.',
  mod_echo_recorder_s: 'Logs every relay pulse in your flight log, with the sites that fired together.',
  mod_resonant_massline_m: 'Mining strikes read as dead matter, so sleeping fauna do not wake.',
  mod_quiet_equation_s: 'Where machine sites speak in riddles, you read the order underneath.',
  mod_lattice_coupler_s: 'As you near a machine site, its last order plays on your comms.',
  unique_quadrille_box_reader: 'Reads what another hull is carrying, from farther out than a stock scanner.',
  unique_double_entry_mask: 'A customs scan of your hold is 62 points less likely to find contraband, more than a stock scrambler, and your own scanner reaches a little farther.',
  unique_first_notch_marker: 'Finds the exact position of an anomaly in two scans instead of three, and scans farther.',
  unique_regular_mass_shifter: 'More room in the hold than the hull was built with.',
  mod_claw_anchor_s: 'Holds a ship on your line steady when you bring it in close, so it stops spinning. The line can still snap.',
  mod_signature_reader_s: 'Scans a little farther, and warns you before you dock when a ship is not what it claims to be.',
  mod_quiet_intrusion_s: 'Gets you one quiet try at the locks of a ship without raising the alarm. After that the locks change.',
  mod_proof_recorder_s: 'Keeps a record of crews you free and ships you bring back whole. With that record, your salvage claim pays more.',
  unique_blackbird_governor: 'A Sprint Drive bored out for more thrust, a faster boost and a faster travel speed, at more mass and more power draw. Its exhaust marks you out as a corporate prototype.',
  mod_collector_maw_s: 'Press Pull to drop a collector that gathers loose rock and wrecks into one knot you can aim and throw.',
});

function attachAirSentences(list) {
  for (const mod of list) {
    if (!mod || (typeof mod.sentence === 'string' && mod.sentence.trim())) continue;
    const line = MODULE_AIR_SENTENCE[mod.id];
    if (line) mod.sentence = line;
  }
  return list;
}

export const MODULES = attachAirSentences(mergeUserModules(SHIPPED_MODULES));
export const MODULE_BY_ID = new Map(MODULES.map(module => [module.id, module]));
