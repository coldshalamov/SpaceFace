export const MASSLINE_INSTRUMENT_SEED = 15802;

// INF-050 — the throw whoosh bends with the line that let go. Tension (strain/load 0..1)
// sets how hard and bright the release reads: a slack lob sighs, a max-tension sling
// cracks. Missing telemetry is exactly neutral so legacy cues keep their authored voice.
// Pure. Bounds hold the recipe inside its authored mix position (player SFX, never voice).
export const THROW_WHOOSH = Object.freeze({
  minGain: 0.55,
  maxGain: 0.9,
  minRate: 0.9,
  maxRate: 1.35,
});

export function resolveThrowWhoosh(input = {}) {
  const strain = Number.isFinite(input.strain) ? input.strain : null;
  const load = Number.isFinite(input.load) ? input.load : null;
  const raw = strain != null && load != null ? (strain + load) / 2 : (strain ?? load ?? 0.5);
  const tension = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  return Object.freeze({
    schema: 'spaceface.masslineThrowWhoosh.v1',
    tension: Math.round(tension * 1000) / 1000,
    gain: Math.round((THROW_WHOOSH.minGain + (THROW_WHOOSH.maxGain - THROW_WHOOSH.minGain) * tension) * 1000) / 1000,
    rate: Math.round((THROW_WHOOSH.minRate + (THROW_WHOOSH.maxRate - THROW_WHOOSH.minRate) * tension) * 1000) / 1000,
    seed: MASSLINE_INSTRUMENT_SEED,
  });
}
