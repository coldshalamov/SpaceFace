// Bot personas and skill dials. Pure data and deterministic resolution only.
// The six styles come from design/overhaul/01_THE_GAME.md §4; the skill bands are the
// human-scale reaction and aim-error ranges named by CX-007.

export const SKILL_BANDS = Object.freeze({
  novice: Object.freeze({ reactionMs: 450, aimErrorDeg: 12, discipline: 0.42 }),
  ordinary: Object.freeze({ reactionMs: 300, aimErrorDeg: 6, discipline: 0.68 }),
  expert: Object.freeze({ reactionMs: 180, aimErrorDeg: 2, discipline: 0.91 }),
});

// CX-113's boss benchmark uses the same player controls with no artificial aim error.
const PERFECT_BENCHMARK_SKILL = Object.freeze({ reactionMs: 0, aimErrorDeg: 0, discipline: 1 });

export const PERSONAS = Object.freeze({
  gunner: Object.freeze({
    id: 'gunner', label: 'Gunner',
    fantasy: 'win the gun fight first',
    preferredRange: 330,
    aggression: 0.78,
    evasion: 0.54,
    ropeUse: 0.08,
    powerUse: 0.18,
    boostUse: 0.28,
    strafeUse: 0.24,
    fireDiscipline: 0.88,
  }),
  bruiser: Object.freeze({
    id: 'bruiser', label: 'Bruiser',
    fantasy: 'close hard and make contact cost more than it pays',
    preferredRange: 145,
    aggression: 0.94,
    evasion: 0.30,
    ropeUse: 0.10,
    powerUse: 0.22,
    boostUse: 0.68,
    strafeUse: 0.10,
    fireDiscipline: 0.62,
  }),
  rigger: Object.freeze({
    id: 'rigger', label: 'Rigger',
    fantasy: 'use the Massline and the room as ammunition',
    preferredRange: 285,
    aggression: 0.66,
    evasion: 0.58,
    ropeUse: 0.95,
    powerUse: 0.34,
    boostUse: 0.42,
    strafeUse: 0.42,
    fireDiscipline: 0.72,
  }),
  conjurer: Object.freeze({
    id: 'conjurer', label: 'Conjurer',
    fantasy: 'shape the fight with wells, shoves, pins and bombs',
    preferredRange: 360,
    aggression: 0.58,
    evasion: 0.66,
    ropeUse: 0.30,
    powerUse: 0.96,
    boostUse: 0.35,
    strafeUse: 0.36,
    fireDiscipline: 0.66,
  }),
  juggernaut: Object.freeze({
    id: 'juggernaut', label: 'Juggernaut',
    fantasy: 'hold the centre, absorb pressure and answer with mass',
    preferredRange: 230,
    aggression: 0.72,
    evasion: 0.18,
    ropeUse: 0.24,
    powerUse: 0.38,
    boostUse: 0.18,
    strafeUse: 0.12,
    fireDiscipline: 0.78,
  }),
  ghost: Object.freeze({
    id: 'ghost', label: 'Ghost',
    fantasy: 'never be where the shot arrives',
    preferredRange: 420,
    aggression: 0.45,
    evasion: 0.96,
    ropeUse: 0.34,
    powerUse: 0.42,
    boostUse: 0.78,
    strafeUse: 0.72,
    fireDiscipline: 0.58,
  }),
});

export function personaIds() {
  return Object.keys(PERSONAS);
}

export function skillIds() {
  return Object.keys(SKILL_BANDS);
}

export function resolvePersona(spec = 'gunner:ordinary') {
  const [personaIdRaw, skillIdRaw] = String(spec).split(':');
  const personaId = PERSONAS[personaIdRaw] ? personaIdRaw : 'gunner';
  const perfectBenchmark = skillIdRaw === 'perfect';
  const skillId = perfectBenchmark || SKILL_BANDS[skillIdRaw] ? skillIdRaw : 'ordinary';
  const persona = PERSONAS[personaId];
  const skill = perfectBenchmark ? PERFECT_BENCHMARK_SKILL : SKILL_BANDS[skillId];
  return {
    id: `${personaId}:${skillId}`,
    personaId,
    skillId,
    persona,
    skill,
    reactionTicks: Math.max(1, Math.round((skill.reactionMs / 1000) * 60)),
    aimErrorRad: (skill.aimErrorDeg * Math.PI) / 180,
  };
}

export function allPersonaSpecs() {
  return personaIds().map((id) => `${id}:ordinary`);
}
