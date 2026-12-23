import { FACTION_PALETTES } from '../palettes.js';

export const faction = {
  id: 'faction_verge_layers', name: 'The Verge-Layers', short: 'Verge-Layers', color: FACTION_PALETTES.faction_verge_layers.primary,
  personality: 'nacre_precursor', startingRep: 0,
  homeSectors: ['sector_veil_nebula', 'sector_ashfall_reach'],
  controls: ['jump-gate network', 'priority transit', 'gate-closure audits'],
  fleetClass: 'precursor', aggression: 0.0,
  relations: {
    faction_scn: 0.0, faction_mts: 0.0, faction_dmc: 0.0, faction_reach: 0.0,
    faction_quiet: 0.0, faction_vael: 0.0, faction_free: 0.0, faction_choir: 0.0,
    faction_helix: 0.0, faction_understory: 0.0, faction_fulfillment: 0.0,
    faction_archive: 0.0, faction_pitborn: 0.0,
  },
  palette: FACTION_PALETTES.faction_verge_layers,
  shipRoles: [
    { role: 'surveyor-prism', weight: 0.6, hullIds: ['ship_wasp', 'ship_ranger'] },
    { role: 'revocation-lattice', weight: 0.3, hullIds: ['ship_bastion', 'ship_warden'] },
    { role: 'gate-auditor', weight: 0.1, hullIds: ['ship_colossus', 'ship_leviathan'] },
  ],
  illegalCommodities: [],
  custom: {
    hostileOnlyToGateClosers: true,
    weaponsDisableNotDestroy: true,
    wakesProgressivelyAsGatesClose: true,
    neutralToEveryoneElse: true,
    machinesMeasureTrueMass: true,
    remembersYourAppeals: true,
  },
  voiceRegister: 'precursor-interrogative',
};

// ── W-VERGE (build_map §34.5 row 529, expansion bible 02 §14) ───────────────────────────
// "PRESENT. WITNESS. APPEAL." The First Clerks run the gate web through nine directives.
// Machine kinds and the directive grammar live in src/data/precursorMachines.js; this file
// adds the bodies the row names and the Class trial. Runtime owner:
// src/systems/faction_verge.js (manifest id 'vergeCourt').

// Bodies for the row's roster — the P1 machines first, then the court set. Geometric and
// prism-like: exact slow motion, no visible engines, weapons that disable and never break
// hulls. Kind ids join src/data/precursorMachines.js MACHINE_KINDS.
export const VERGE_MACHINE_BODIES = Object.freeze({
  surveyor_prism:  Object.freeze({ shape: 'prism',      radius: 12, hull: 400,  speed: 26, p: 1 }),
  auditor:         Object.freeze({ shape: 'lattice',    radius: 16, hull: 900,  speed: 0,  p: 1 }),
  measure:         Object.freeze({ shape: 'monolith',   radius: 12, hull: 500,  speed: 0,  p: 1 }),
  debris_sorter:   Object.freeze({ shape: 'sieve_ring', radius: 20, hull: 600,  speed: 30, p: 1 }),
  executor:        Object.freeze({ shape: 'prism',      radius: 18, hull: 1200, speed: 55, p: 2 }),
  appeals_clerk:   Object.freeze({ shape: 'vault',      radius: 15, hull: 800,  speed: 0,  p: 2 }),
  witness:         Object.freeze({ shape: 'monolith',   radius: 10, hull: 450,  speed: 0,  p: 2 }),
  sleeping_jury:   Object.freeze({ shape: 'ossuary',    radius: 34, hull: 2000, speed: 0,  p: 2 }),
});

// How much woken law a flight over the border leaves on the chart.
export const VERGE_LAW_ZONE_RADIUS = 900;

// The Class trial: rope a weighed Measure Engine fragment and your Rope goes up a Class
// (src/systems/lineProgression.js pays it out).
export const VERGE_LINE_TRIAL = Object.freeze({
  fragmentTypeId: 'verge_measure_fragment',
  trialLine: 'CLASS RECORDED.',
});

export const VERGE_BARKS = Object.freeze({
  massCorrect: 'MASS RECORDED. MASS CORRECT.',
});

export default faction;
