// One row for every place that has its own music: how fast, how it counts, and what key.
// Everything that must land in time or in tune with the band reads this sheet.
// `tonic` is semitones above A. The three Swarm rooms share A, so a run is one record.

const row = (bpm, beatsPerBar, stepsPerBar, tonic, mode, hall, swing = 0.5) => Object.freeze({
  bpm, beatsPerBar, stepsPerBar, tonic, mode, hall, swing,
});

export const PLACE_SCORES = Object.freeze({
  helios_core: row(140, 4, 16, 0, 'phrygian', 'foundry'),
  lagrange_crucible: row(96, 4, 12, 0, 'mixolydian', 'lagrange'),
  cryo_drift: row(168, 3, 12, 0, 'lydian', 'cryo'),
  sector_helios_prime: row(92, 4, 16, 0, 'dorian', 'road'),
  sector_ceres_belt: row(76, 4, 16, -3, 'aeolian', 'road'),
  sector_tethys_junction: row(116, 4, 16, 3, 'mixolydian', 'road', 0.62),
});

export const PIT_HOME = 'helios_core';
const PIT_ROOMS = new Set(['helios_core', 'lagrange_crucible', 'cryo_drift']);

/** The sheet a Swarm room plays: its own, or the Foundry's. */
export const pitPlace = (arenaId) => (PIT_ROOMS.has(arenaId) ? arenaId : PIT_HOME);

/** A room's key in the shape the score director uses for sectors. */
export function pitRoomIdentity(arenaId) {
  const id = pitPlace(arenaId);
  const score = PLACE_SCORES[id];
  return Object.freeze({ id, tonic: score.tonic, mode: score.mode, tempo: 0, colour: 'glass', room: 'foundry', label: id });
}

/** Seconds per step and per bar at a place, at its own tempo or the one given. */
export function placeTiming(id, bpm = PLACE_SCORES[id].bpm) {
  const score = PLACE_SCORES[id];
  const beatS = 60 / bpm;
  const barS = beatS * score.beatsPerBar;
  return Object.freeze({ bpm, beatS, barS, stepS: barS / score.stepsPerBar, stepsPerBar: score.stepsPerBar, stepsPerBeat: score.stepsPerBar / score.beatsPerBar, swing: score.swing });
}
