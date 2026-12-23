import { FACTION_PALETTES } from '../palettes.js';

export const faction = {
  id: 'faction_pitborn', name: 'The Pitborn', short: 'Pitborn', color: FACTION_PALETTES.faction_pitborn.primary,
  personality: 'pitborn_patchwork', startingRep: 40,
  homeSectors: ['sector_ashfall_reach'],
  controls: ['deep-space anchorage', 'salvage yards', 'wreck fences'],
  fleetClass: 'scrapper', aggression: 0.6,
  relations: {
    faction_scn: -0.6, faction_mts: 0.0, faction_dmc: 0.0, faction_reach: 0.5,
    faction_quiet: 0.5, faction_vael: 0.0, faction_free: 0.0, faction_choir: 0.0,
    faction_helix: 0.0, faction_understory: 0.0, faction_fulfillment: 0.0,
    faction_archive: 0.0, faction_verge_layers: 0.0,
  },
  palette: FACTION_PALETTES.faction_pitborn,
  shipRoles: [
    { role: 'salvage-tender', weight: 0.45, hullIds: ['ship_mule', 'ship_pelican', 'ship_ironback'] },
    { role: 'yard-defense-gunship', weight: 0.3, hullIds: ['ship_drifter', 'ship_hornet', 'ship_bastion'] },
    { role: 'yardmaster-capital', weight: 0.15, hullIds: ['ship_atlas', 'ship_warden', 'ship_colossus'] },
    { role: 'cull-announcer', weight: 0.1, hullIds: ['ship_mule'], source: 'junkKit' },
  ],
  illegalCommodities: [],
  custom: {
    hostileToConcordAlways: true,
    alliedWithReachAndQuiet: true,
    recognizesPlayerAsPitborn: true,
    repStartsPositiveForPlayer: true,
    buysWrecksAtFixedRates: true,
    civilianHullsSacrosanct: true,
    playsKatamariAsSport: true,      // Ballast: a race to the biggest junk ball
    crowdRatesYourStyle: true,       // the Cull meter is the arena's purse
    singsTheCountBack: true,         // "COUNT 'EM!" at every Cull
  },
  voiceRegister: 'escaped-scrapper',
};

// ── W-PITBORN (build_map §34.5 row 519, expansion bible 02 §13) ─────────────────────────
// The Pitborn are the game's joy: loud, musical, generous, rude and built from junk.
// The runtime owner is src/systems/faction_pitborn.js (manifest id 'pitbornCull').

// Ballast: rope the ball, drag it through loose junk, out-weigh Clatter before the horn.
export const PITBORN_BALLAST_BALL = Object.freeze({ radius: 14, mass: 40, label: 'Junk ball' });
// The ball eats contacting junk whole; each eaten tonne widens it.
export const PITBORN_BALLAST_ACCRETE = Object.freeze({
  edibleTypes: Object.freeze(['wreck', 'debris', 'cargo_pod', 'payload']),
  radiusPerMass: 0.045,
});
export const PITBORN_BALLAST_MATCH = Object.freeze({
  matchS: 120,
  scrapCount: 16,             // about 670 t lies in reach; Clatter ends on 324 t
  clatterStart: 60,
  clatterPerS: 2.2,
  winCr: 900,
  winLine: 'The yard names your ball. Heavy is honest!',
  loseLine: "Clatter's ball takes the name this time. Next horn, pilot.",
});

// The Cull crowd meter: the yard rates your style; the purse scales with what is left of it.
export const PITBORN_CULL = Object.freeze({
  crowdMax: 100,
  decayPerS: 0.25,            // a roaring crowd lasts about five minutes: long enough to fly it home
  cashAt: 25,                 // a cold house pays nothing
  stylePoints: Object.freeze({
    kill: 4,
    impact: 10,               // impact kills read loudest in the yard
    multikill: 14,
    catch: 12,
    ballastFeed: 6,
  }),
  purseBase: 100,
  pursePerPoint: 9,
  tiers: Object.freeze([
    Object.freeze({ at: 0,  id: 'cold',   label: 'COLD CROWD' }),
    Object.freeze({ at: 25, id: 'warming',label: 'WARMING UP' }),
    Object.freeze({ at: 50, id: 'loud',   label: 'LOUD YARD' }),
    Object.freeze({ at: 75, id: 'roaring',label: 'ROARING YARD' }),
    Object.freeze({ at: 95, id: 'count',  label: "COUNT 'EM!" }),
  ]),
});

export const PITBORN_BARKS = Object.freeze({
  announcer: 'Ma Sprocket',
  crowdWarm: 'The yard likes your style, pilot! Dock at the Vesta foundry while they are loud and I pay for it!',
  crowdUp: Object.freeze([
    "Heavy's honest!",
    "COUNT 'EM! COUNT 'EM!",
    'You break it, it\'s ammunition!',
  ]),
  ballastStart: 'Balls out! Biggest junk wins the name!',
});

export default faction;
