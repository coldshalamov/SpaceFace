// What the music is about: the player's state, the sector's bed and key, the faction's sting.
// Pure data and one resolver. The band (band.js) plays; this file never writes sim state.

import { BAND_BED_PROFILES } from './bandBeds.js';
import { resolveScoreIdentity, resolveFactionColour } from './scoreDirector.js';
import { COMPOSED_SECTOR_BEDS } from './sectorScoreBeds.js';

export const THEME_MATRIX_SEED = 15803;

export const THEME_STATES = Object.freeze(['travel', 'combat', 'station', 'wanted', 'boss']);
// The host's music state for each theme.
export const THEME_TO_MUSIC_STATE = Object.freeze({
  travel: 'calm',
  combat: 'combat',
  station: 'docked',
  wanted: 'tense',
  boss: 'combat',
});

function bed(id, hzA, hzB, waveA, waveB, noise, tone, label) {
  return Object.freeze({
    id, hzA, hzB, waveA, waveB, noise, tone, label,
    signature: `${waveA}:${hzA}:${waveB}:${hzB}:${noise}:${tone}`,
  });
}

/** The wanted warning climbs two semitones per heat tier. Band 1 is unison. */
export function wantedMotifRate(band) {
  const steps = Math.max(0, Math.min(4, (Number(band) || 1) - 1));
  return Math.round(Math.pow(2, (steps * 2) / 12) * 1000) / 1000;
}

// Per-sector beds: each sector a stranger can name from the bed alone (unique hz/wave/noise).
export const SECTOR_BEDS = Object.freeze({
  sector_helios_prime: bed('bed_helios', 82.4, 164.8, 'sine', 'triangle', 0.06, 1480, 'Helios Prime'),
  sector_ceres_belt: bed('bed_ceres', 73, 110, 'triangle', 'sine', 0.22, 720, 'Ceres Belt'),
  sector_tethys_junction: bed('bed_tethys', 110, 220, 'square', 'sine', 0.14, 1840, 'Tethys Junction'),
  sector_vesta_forge: bed('bed_vesta', 55, 110, 'sawtooth', 'triangle', 0.28, 540, 'Vesta Forge'),
  sector_pallas_drift: bed('bed_pallas', 98, 147, 'triangle', 'sine', 0.1, 1240, 'Pallas Drift'),
  sector_io_reach: bed('bed_io', 65, 97.5, 'sawtooth', 'sine', 0.34, 680, 'Io Reach'),
  sector_charon_expanse: bed('bed_charon', 49, 73.5, 'sine', 'sine', 0.18, 420, 'Charon Expanse'),
  sector_sker_haven: bed('bed_sker', 72, 145, 'sawtooth', 'square', 0.48, 720, 'Sker Haven'),
  sector_veil_nebula: bed('bed_veil', 61.8, 92.7, 'sine', 'triangle', 0.08, 540, 'Veil Nebula'),
  sector_ashfall_reach: bed('bed_ashfall', 44, 88, 'sawtooth', 'sine', 0.4, 380, 'Ashfall Reach'),
});

export const DEFAULT_SECTOR_BED = bed('bed_void', 70, 140, 'sine', 'sine', 0.12, 900, 'Open void');

function sting(factionId, profileKey, hz, wave, label) {
  return Object.freeze({
    factionId,
    profileKey,
    profile: (profileKey && Object.hasOwn(BAND_BED_PROFILES, profileKey)) ? BAND_BED_PROFILES[profileKey] : null,
    hz,
    wave,
    label,
    signature: `${profileKey}:${hz}:${wave}`,
  });
}

// Faction identity through the Band: one sting per code faction, unique hz+profile.
export const FACTION_STINGS = Object.freeze({
  faction_scn: sting('faction_scn', 'civil_service', 196, 'square', 'Concord'),
  faction_mts: sting('faction_mts', 'routing_loop', 247, 'triangle', 'Meridian'),
  faction_dmc: sting('faction_dmc', 'frontier_ballad', 165, 'triangle', 'Drift'),
  faction_reach: sting('faction_reach', 'pirate_roast', 139, 'sawtooth', 'Reach'),
  faction_quiet: sting('faction_quiet', 'numbers_station', 440, 'sine', 'Quiet'),
  faction_choir: sting('faction_choir', 'harmonic_drone', 330, 'sine', 'Choir'),
  faction_free: sting('faction_free', 'investigative', 220, 'triangle', 'Frontier'),
  faction_vael: sting('faction_vael', 'landmark_override', 82, 'sine', 'Vael'),
  faction_archive: sting('faction_archive', 'landmark_override', 103, 'sine', 'Archive'),
  faction_fulfillment: sting('faction_fulfillment', 'routing_loop', 262, 'square', 'Fulfillment'),
  faction_pitborn: sting('faction_pitborn', 'pirate_roast', 131, 'sawtooth', 'Pitborn'),
  faction_understory: sting('faction_understory', 'harmonic_drone', 98, 'sine', 'Understory'),
  faction_verge_layers: sting('faction_verge_layers', 'numbers_station', 494, 'sine', 'Verge-Layer'),
  faction_helix: sting('faction_helix', 'numbers_station', 523, 'sine', 'Helix'),
});

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export function resolveSectorBed(sectorId) {
  // hasOwn: a prototype-keyed id ('toString' &c.) must fall through to the hashed bed, not
  // resolve an inherited Object member as a bed row.
  if (sectorId && Object.hasOwn(SECTOR_BEDS, sectorId)) return SECTOR_BEDS[sectorId];
  if (sectorId && Object.hasOwn(COMPOSED_SECTOR_BEDS, sectorId)) return COMPOSED_SECTOR_BEDS[sectorId];
  const id = String(sectorId || '');
  if (!id) return DEFAULT_SECTOR_BED;
  // Unknown sector: still unique so a blind listen does not collapse to the void bed.
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  const hzA = 48 + (h % 80);
  const hzB = hzA * (h & 1 ? 1.5 : 2);
  const waves = ['sine', 'triangle', 'sawtooth', 'square'];
  return bed(`bed_${id}`, hzA, hzB, waves[h % 4], waves[(h >>> 3) % 4], 0.08 + ((h >>> 8) % 40) / 100, 400 + (h % 1400), id);
}

export function resolveFactionSting(factionId) {
  // hasOwn: 'toString' would otherwise return an inherited function as a sting row.
  if (factionId && Object.hasOwn(FACTION_STINGS, factionId)) return FACTION_STINGS[factionId];
  return null;
}

/** Band intent for a sector bed. Wave/hz/noise ride the existing Band graph; no second writer. */
export function sectorBedToBandIntent(bed, options = {}) {
  if (!bed) return Object.freeze({ active: false, reason: 'no-bed', layer: 'place' });
  return Object.freeze({
    active: true,
    layer: 'place',
    place: bed.place || null,
    strength: options.strength == null ? 0.45 : options.strength,
    channelId: bed.id,
    bed: Object.freeze({
      kind: bed.id,
      hzA: bed.hzA,
      hzB: bed.hzB,
      waveA: bed.waveA,
      waveB: bed.waveB,
      noise: bed.noise,
      tone: bed.tone,
      composition: bed.composition || null,
    }),
  });
}

// THE EAR: a hunter closing before any shot lands (threat in the committed/approach band) is a
// chase, but it is NOT the law: the theme state stays `travel` (so nothing that reads `wanted` —
// the law mark, recipes, UI — fires for an unwanted pilot) and the matrix carries `pursuit`.
export const PURSUIT_THREAT = 0.3;

export function resolveThemeState(input = {}) {
  if (input.docked || input.station) return 'station';
  if (input.bossActive) return 'boss';
  if (input.wanted) return 'wanted';
  const threat = clamp01(input.threat);
  if (input.inCombat || threat >= 0.6) return 'combat';
  return 'travel';
}

/** An unwanted pilot under a committed hunter, short of a fight. */
export function resolvePursuit(input = {}, state = resolveThemeState(input)) {
  return state === 'travel' && !input.wanted && clamp01(input.threat) >= PURSUIT_THREAT;
}

/** How hot a kill chain or a stunt runs, 0..1. Forty is full. */
export const SWARM_LIFT_CHAIN_FULL = 40;
export function swarmChainLift(chain) {
  const c = Math.max(0, Number(chain) || 0);
  return Math.min(1, c / SWARM_LIFT_CHAIN_FULL);
}

/**
 * Game presentation snapshot → music state, per-sector bed and key, optional faction sting. Pure.
 */
export function resolveThemeMatrix(input = {}) {
  const state = THEME_STATES.includes(input.state) ? input.state : resolveThemeState(input);
  const pursuit = resolvePursuit(input, state);
  const bedRow = resolveSectorBed(input.sectorId);
  const stingRow = resolveFactionSting(input.factionId);
  const score = resolveScoreIdentity(input.sectorId);
  const factionColour = resolveFactionColour(input.factionId);
  // The place intent the Band runtime's score director and room tone read: the same inputs this
  // resolver was handed, so the room and the band answer one state read.
  // `scoreThreat` is the host's live-hostile read (no damage-window tail): the score's aftermath
  // starts when the last hostile is gone, not six seconds later when the hit timer expires.
  const liveThreat = Number.isFinite(input.scoreThreat) ? clamp01(input.scoreThreat) : clamp01(input.threat);
  const place = Object.freeze({
    sectorId: input.sectorId || null,
    factionId: input.factionId || null,
    docked: !!(input.docked || input.station),
    wanted: !!input.wanted,
    inCombat: !!input.inCombat && liveThreat > 0,
    threat: liveThreat,
    swarmLift: clamp01(input.swarmLift),
    working: !!input.working,
    workPresence: clamp01(input.workPresence),
  });
  return Object.freeze({
    schema: 'spaceface.themeMatrix.v1',
    seed: THEME_MATRIX_SEED,
    state,
    musicState: pursuit ? 'tense' : THEME_TO_MUSIC_STATE[state],
    bed: Object.freeze({ ...bedRow, place }),
    sting: stingRow,
    pursuit,
    score,
    factionColour,
  });
}

/** Blind listen: name the sector from hz/wave signature, never from the label. */
export function identifySectorBedFromSignature(signature) {
  const wanted = String(signature || '');
  for (const [sectorId, row] of Object.entries(SECTOR_BEDS)) {
    if (row.signature === wanted) return sectorId;
  }
  return null;
}

export function themesAreDistinct() {
  const signatures = Object.values(SECTOR_BEDS).map((b) => b.signature);
  const stings = Object.values(FACTION_STINGS).map((s) => s.signature);
  return {
    beds: new Set(signatures).size === signatures.length,
    stings: new Set(stings).size === stings.length,
  };
}
