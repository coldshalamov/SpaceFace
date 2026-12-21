// THE EAR — score director. One presentation-only reader of the music inputs the audio host
// already resolves (docked / wanted / threat / sector / faction / swarm chain), turned into the
// musical decision: which phase of the player's story this is (arrival, travel, work, threat,
// fight, aftermath, dock, departure), how hard the music should push, when the next phrase
// boundary lands, and what key/mode/colour the current place and faction put on the harmony.
// It owns no AudioContext and never writes sim state; wall/audio time comes from the caller.

export const SCORE_DIRECTOR_SCHEMA = 'spaceface.scoreDirector.v1';

export const SCORE_PHASES = Object.freeze([
  'arrival', 'travel', 'work', 'threat', 'fight', 'aftermath', 'dock', 'departure',
]);

export const ARRIVAL_S = 12;
export const DEPARTURE_S = 8;
export const AFTERMATH_S = 16;
export const FIGHT_THREAT = 0.6;
export const THREAT_ENTER = 0.3;
export const THREAT_EXIT = 0.18;
export const INTENSITY_ATTACK_S = 0.6;
export const INTENSITY_RELEASE_S = 3.2;
export const BEATS_PER_BAR = 4;
export const BARS_PER_PHRASE = 4;
// A non-fight phase change must hold this long before it lands, so a single stale read (a theme
// refresh without the threat context) cannot drop a fight into its aftermath for one tick.
export const PHASE_DEBOUNCE_S = 0.3;

// Engine-native ARRANGEMENT tempi of the four Adventure stems (audioSystem stems A..D) plus the
// boss. This is the sequencer's own grid — its 16th patterns are written for these tempi and the
// stunt layer's 59–65 ms double-time contract depends on them. It is NOT the authored theme
// tempo: `src/data/audioRecipes.js` MUSIC_STEMS.bpm owns that (read by themeMatrix, the WAV
// renderer and the boss sequencer). X4 #5 fixed the authored-theme drift (station 116 vs 72 in two
// files); the arrangement value is a different musical layer and is deliberately not the same number.
export const PHASE_STEM = Object.freeze({
  arrival: 'A', travel: 'A', work: 'A', threat: 'B', fight: 'C', aftermath: 'A', dock: 'D', departure: 'A',
});
export const STEM_BPM = Object.freeze({ A: 122, B: 124, C: 128, D: 116, E: 100 });

// How long the music may wait before a change lands: a fight cannot wait a phrase, a
// resolution should. Units are bars of the incoming stem.
export const PHASE_QUANTIZE_BARS = Object.freeze({
  fight: 0.25, threat: 1, arrival: 1, travel: 2, work: 2, aftermath: 2, dock: 1, departure: 1,
});

export const MODES = Object.freeze({
  ionian: Object.freeze([0, 2, 4, 5, 7, 9, 11]),
  dorian: Object.freeze([0, 2, 3, 5, 7, 9, 10]),
  phrygian: Object.freeze([0, 1, 3, 5, 7, 8, 10]),
  lydian: Object.freeze([0, 2, 4, 6, 7, 9, 11]),
  mixolydian: Object.freeze([0, 2, 4, 5, 7, 9, 10]),
  aeolian: Object.freeze([0, 2, 3, 5, 7, 8, 10]),
});

// Scale-degree progressions (0 = tonic) per music state, eight bars each. The aeolian reading of
// travel is the engine's own Am9-F-C-G-Dm-G-C-Em, so a sector in A aeolian sounds exactly like the
// landed engine; every other sector moves the same song into its own key and mode.
export const STATE_PROGRESSIONS = Object.freeze({
  calm: Object.freeze([0, 5, 2, 6, 3, 6, 2, 4]),
  tense: Object.freeze([0, 3, 5, 4, 0, 3, 1, 4]),
  combat: Object.freeze([0, 5, 3, 4, 0, 5, 6, 4]),
  docked: Object.freeze([2, 0, 5, 6, 2, 0, 3, 6]),
  aftermath: Object.freeze([5, 3, 0, 0, 5, 6, 0, 0]),
});

function identity(id, tonic, mode, tempo, colour, room, label) {
  return Object.freeze({ id, tonic, mode, tempo, colour, room, label });
}

// Tonic is semitones from the engine's A. Each sector owns a unique (tonic, mode) pair.
export const SECTOR_SCORE_IDENTITY = Object.freeze({
  sector_helios_prime: identity('sector_helios_prime', 0, 'dorian', 0, 'glass', 'civic', 'Helios Prime — A dorian, glass'),
  sector_ceres_belt: identity('sector_ceres_belt', -3, 'aeolian', -2, 'grit', 'belt', 'Ceres Belt — F# aeolian, grit'),
  sector_tethys_junction: identity('sector_tethys_junction', 3, 'mixolydian', 2, 'signal', 'junction', 'Tethys Junction — C mixolydian, signal'),
  sector_vesta_forge: identity('sector_vesta_forge', -5, 'phrygian', 1, 'forge', 'forge', 'Vesta Forge — E phrygian, forge'),
  sector_pallas_drift: identity('sector_pallas_drift', -7, 'lydian', -4, 'drift', 'drift', 'Pallas Drift — D lydian, drift'),
  sector_io_reach: identity('sector_io_reach', -2, 'aeolian', 0, 'reach', 'reach', 'Io Reach — G aeolian, reach'),
  sector_charon_expanse: identity('sector_charon_expanse', 2, 'dorian', -3, 'cold', 'deep', 'Charon Expanse — B dorian, cold'),
  sector_sker_haven: identity('sector_sker_haven', 1, 'phrygian', 3, 'rust', 'haven', 'Sker Haven — Bb phrygian, rust'),
  sector_veil_nebula: identity('sector_veil_nebula', -6, 'lydian', -6, 'choir', 'nebula', 'Veil Nebula — Eb lydian, choir'),
  sector_ashfall_reach: identity('sector_ashfall_reach', 4, 'aeolian', 1, 'ash', 'ash', 'Ashfall Reach — C# aeolian, ash'),
  // The outer ring: every jump-linked pair differs in mode and sits at least a tone apart.
  sector_nyx_march: identity('sector_nyx_march', -1, 'dorian', -2, 'choir', 'nebula', 'Nyx March — Ab dorian, choir'),
  sector_hyperion_cut: identity('sector_hyperion_cut', -6, 'mixolydian', 2, 'grit', 'belt', 'Hyperion Cut — Eb mixolydian, grit'),
  sector_kepler_scar: identity('sector_kepler_scar', -4, 'aeolian', 1, 'rust', 'ash', 'Kepler Scar — F aeolian, rust'),
  sector_orcus_shadow: identity('sector_orcus_shadow', 3, 'phrygian', -4, 'cold', 'deep', 'Orcus Shadow — C phrygian, cold'),
  sector_rhea_cinder: identity('sector_rhea_cinder', -2, 'mixolydian', 2, 'forge', 'forge', 'Rhea Cinder — G mixolydian, forge'),
  sector_haumea_rift: identity('sector_haumea_rift', 2, 'aeolian', 0, 'grit', 'belt', 'Haumea Rift — B aeolian, grit'),
  sector_eris_margin: identity('sector_eris_margin', -5, 'lydian', -3, 'drift', 'nebula', 'Eris Margin — E lydian, drift'),
  sector_phoebe_echo: identity('sector_phoebe_echo', -3, 'phrygian', -2, 'choir', 'deep', 'Phoebe Echo — F# phrygian, choir'),
  sector_nereid_shoal: identity('sector_nereid_shoal', 5, 'dorian', 1, 'drift', 'drift', 'Nereid Shoal — D dorian, drift'),
  sector_proteus_well: identity('sector_proteus_well', 1, 'aeolian', -3, 'cold', 'nebula', 'Proteus Well — Bb aeolian, cold'),
  sector_triton_wake: identity('sector_triton_wake', -1, 'phrygian', -1, 'choir', 'nebula', 'Triton Wake — Ab phrygian, choir'),
  sector_eunomia_gulf: identity('sector_eunomia_gulf', 4, 'dorian', -1, 'rust', 'reach', 'Eunomia Gulf — C# dorian, rust'),
  sector_sedna_dark: identity('sector_sedna_dark', -4, 'phrygian', -4, 'cold', 'void', 'Sedna Dark — F phrygian, cold'),
  sector_dione_lane: identity('sector_dione_lane', -4, 'ionian', 3, 'signal', 'junction', 'Dione Lane — F ionian, signal'),
  sector_the_bolus: identity('sector_the_bolus', -5, 'mixolydian', 0, 'rust', 'haven', 'The Bolus — E mixolydian, rust'),
});

export const DEFAULT_SCORE_IDENTITY = identity('void', 0, 'aeolian', 0, 'void', 'void', 'Open void — A aeolian');

function colour(id, cell, accent, timbre, label, pedal) {
  return Object.freeze({ id, cell: Object.freeze(cell), accent, timbre, label, pedal });
}

// Faction colour: an interval cell (scale degrees answered on the phrase turnaround), the beat
// the faction leans on, a timbre family, and the pedal interval (semitones) it hangs over the
// sector tonic in the room. Cells are unique so a faction is a shape you hum.
export const FACTION_SCORE_COLOUR = Object.freeze({
  faction_scn: colour('faction_scn', [0, 4, 7], 0, 'brass', 'Concord — civic fifth-call', 7),
  faction_mts: colour('faction_mts', [0, 2, 4, 2], 2, 'pluck', 'Meridian — routing turn', 4),
  faction_dmc: colour('faction_dmc', [4, 3, 0], 1, 'reed', 'Drift — falling ballad', 3),
  faction_reach: colour('faction_reach', [0, 1, 0, 4], 3, 'grit', 'Reach — leaning half-step', 1),
  faction_quiet: colour('faction_quiet', [7, 7, 0], 0, 'tone', 'Quiet — numbers repeat', 0),
  faction_choir: colour('faction_choir', [0, 2, 6], 2, 'choir', 'Choir — open suspension', 6),
  faction_free: colour('faction_free', [0, 3, 4], 1, 'pluck', 'Frontier — rising question', 5),
  faction_vael: colour('faction_vael', [0, 6, 5], 0, 'glass', 'Vael — far seventh', 11),
  faction_archive: colour('faction_archive', [0, 5, 2], 2, 'bell', 'Archive — catalogue fourth', 5),
  faction_fulfillment: colour('faction_fulfillment', [0, 0, 1, 2], 1, 'pluck', 'Fulfillment — conveyor step', 2),
  faction_pitborn: colour('faction_pitborn', [0, 1, 6], 3, 'grit', 'Pitborn — tritone growl', 6),
  faction_understory: colour('faction_understory', [0, 4, 3, 1], 2, 'reed', 'Understory — root walk', 3),
  faction_helix: colour('faction_helix', [0, 7, 2, 7], 1, 'bell', 'Helix — clinical fifth-check', 7),
  faction_verge_layers: colour('faction_verge_layers', [6, 4, 6, 0], 0, 'tone', 'Verge-Layer — high flicker', 10),
});

function hash32(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const MODE_NAMES = Object.freeze(Object.keys(MODES));
const UNKNOWN_COLOURS = Object.freeze(['glass', 'grit', 'signal', 'drift', 'cold', 'choir']);

export function resolveScoreIdentity(sectorId) {
  if (!sectorId) return DEFAULT_SCORE_IDENTITY;
  // hasOwn: a prototype-keyed sectorId must take the hashed path, not return an inherited member.
  const row = Object.hasOwn(SECTOR_SCORE_IDENTITY, sectorId) ? SECTOR_SCORE_IDENTITY[sectorId] : null;
  if (row) return row;
  const h = hash32(String(sectorId));
  return identity(String(sectorId), (h % 12) - 6, MODE_NAMES[(h >>> 4) % MODE_NAMES.length],
    ((h >>> 8) % 7) - 3, UNKNOWN_COLOURS[(h >>> 12) % UNKNOWN_COLOURS.length], 'void',
    `${sectorId} — derived`);
}

// Fold a tonic into [-6, +5] so a transposed engine never drops its sub bass under ~40 Hz.
export function foldTonic(tonic) {
  return ((((Number(tonic) || 0) + 6) % 12) + 12) % 12 - 6;
}

const PITCH_CLASS = Object.freeze({
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
});

// The engine's sequencers are written in A aeolian note names. Moving them into a sector's key
// and mode is one mapping: each diatonic A-aeolian tone becomes the same scale degree of the
// sector mode, transposed to its tonic; chromatic colour (the tense Bb, the dominant's G#) keeps
// its distance from the moved root.
export function scoreNoteHz(note, octave = 4, identityRow = null) {
  const pc = PITCH_CLASS[note];
  if (typeof pc !== 'number') return 440; // prototype-keyed notes defeat == null — they inherit functions
  const base = 440 * Math.pow(2, (pc - 9) / 12 + (octave - 4));
  if (!identityRow) return base;
  const rel = (pc - 9 + 12) % 12;
  const idx = MODES.aeolian.indexOf(rel);
  const scale = (identityRow.mode && Object.hasOwn(MODES, identityRow.mode) && MODES[identityRow.mode]) || MODES.aeolian;
  const moved = idx >= 0 ? scale[idx] : rel;
  return base * Math.pow(2, (moved - rel + foldTonic(identityRow.tonic)) / 12);
}

export function resolveFactionColour(factionId) {
  return (factionId && Object.hasOwn(FACTION_SCORE_COLOUR, factionId) && FACTION_SCORE_COLOUR[factionId]) || null;
}

function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

// Diatonic chord on a scale degree: stacked thirds in the sector's mode, as semitone offsets
// from A. `raiseLeading` gives minor modes a major dominant for combat cadences.
export function scaleChord(identityRow, degree, opts = {}) {
  const row = identityRow || DEFAULT_SCORE_IDENTITY;
  const scale = (row.mode && Object.hasOwn(MODES, row.mode) && MODES[row.mode]) || MODES.aeolian;
  const size = opts.size || 4;
  const tones = [];
  for (let i = 0; i < size; i += 1) {
    const step = degree + i * 2;
    const octave = Math.floor(step / 7);
    let semis = scale[((step % 7) + 7) % 7] + octave * 12;
    if (opts.raiseLeading && ((step % 7) + 7) % 7 === 6 && scale[6] === 10 && ((degree % 7) + 7) % 7 === 4) semis += 1;
    tones.push(row.tonic + semis);
  }
  return Object.freeze(tones);
}

export function semitoneHz(baseHz, semis) {
  return baseHz * Math.pow(2, semis / 12);
}

export function scoreChordForBar(identityRow, musicState, barIndex) {
  const prog = (musicState && Object.hasOwn(STATE_PROGRESSIONS, musicState) && STATE_PROGRESSIONS[musicState])
    || STATE_PROGRESSIONS.calm;
  const bar = ((Math.floor(barIndex) % prog.length) + prog.length) % prog.length;
  const degree = prog[bar];
  return Object.freeze({
    bar,
    degree,
    tones: scaleChord(identityRow, degree, { raiseLeading: musicState === 'combat' || musicState === 'tense' }),
  });
}

// Next musical boundary at or after `nowS` on a grid anchored at `anchorS`.
export function nextPhraseBoundary(nowS, anchorS, bpm, bars = 1) {
  const now = Number(nowS) || 0;
  const anchor = Number.isFinite(anchorS) ? anchorS : now;
  const tempo = Number(bpm) > 0 ? Number(bpm) : 120;
  const unit = (60 / tempo) * BEATS_PER_BAR * Math.max(0.0625, Number(bars) || 1);
  if (now <= anchor) return anchor;
  const n = Math.ceil((now - anchor) / unit - 1e-9);
  return anchor + n * unit;
}

export function phaseBpm(phase, identityRow) {
  const stem = (phase && Object.hasOwn(PHASE_STEM, phase) && PHASE_STEM[phase]) || 'A';
  const row = identityRow || DEFAULT_SCORE_IDENTITY;
  return STEM_BPM[stem] + (row.tempo || 0) * (phase === 'fight' ? 0.5 : 1);
}

export function phaseMusicState(phase) {
  if (phase === 'fight') return 'combat';
  if (phase === 'threat') return 'tense';
  if (phase === 'dock') return 'docked';
  if (phase === 'aftermath') return 'aftermath';
  return 'calm';
}

// Continuous stem faders for a phase at an intensity. Fight at 0.6 is a held breath with the
// calm lead still in it; fight at 1.0 is the full drop. Aftermath carries the calm stem with a
// thinning tail of the fight stem so the last hit resolves instead of cutting.
export function phaseStemWeights(phase, intensity, aftermathT = 0) {
  const i = clamp01(intensity);
  switch (phase) {
    case 'fight':
      return Object.freeze({ A: 0.35 - 0.25 * i, B: 0.55 - 0.3 * i, C: 0.55 + 0.45 * i, D: 0, E: 0 });
    case 'threat':
      return Object.freeze({ A: 0.6 - 0.4 * i, B: 0.45 + 0.55 * i, C: 0.25 * i, D: 0, E: 0 });
    case 'aftermath': {
      const t = clamp01(aftermathT);
      return Object.freeze({ A: 0.45 + 0.55 * t, B: 0.25 * (1 - t), C: 0.35 * (1 - t) * (1 - t), D: 0, E: 0 });
    }
    case 'dock':
      return Object.freeze({ A: 0.12, B: 0, C: 0, D: 0.7 + 0.3 * (1 - i), E: 0 });
    case 'departure':
      return Object.freeze({ A: 0.85, B: 0, C: 0, D: 0.3, E: 0 });
    case 'arrival':
      return Object.freeze({ A: 0.7, B: 0.1, C: 0, D: 0, E: 0 });
    case 'work':
      return Object.freeze({ A: 0.8, B: 0.12, C: 0, D: 0, E: 0 });
    default:
      return Object.freeze({ A: 0.75 + 0.25 * i, B: 0, C: 0, D: 0, E: 0 });
  }
}

// X4: the boss read. The fight row, with the boss stem leading and the combat drums thinned
// underneath it — a different piece on the same grid, not a louder fight.
export const BOSS_STEM_WEIGHTS = Object.freeze({ A: 0.05, B: 0.2, C: 0.3, D: 0, E: 1 });

// The title and the pit share the live A–E stem grid with Adventure. These immutable rows
// let the host change the faders only at a real transition, including on a paused screen.
function pitRow(phase, weights, band = 0) {
  return Object.freeze({ phase, weights, band });
}
const PIT_TITLE = pitRow('title', phaseStemWeights('calm', 0));
const PIT_IDLE = pitRow('foundry_idle', phaseStemWeights('dock', 0.4));
const PIT_ROUNDS = [0, 1, 2, 3].map(band => pitRow('round', phaseStemWeights('fight', band / 3), band));
const PIT_BOSS = pitRow('boss', BOSS_STEM_WEIGHTS);
const PIT_OUT = pitRow('run_over', phaseStemWeights('aftermath', 0, 0.28));

const FULL_BAND = Object.freeze({ pulse: 1, bass: 1, harmony: 1, lead: 1 });
const PIT_BEAT_S = 60 / STEM_BPM.C;
const PIT_BAR_S = PIT_BEAT_S * BEATS_PER_BAR;

export function pitRoundLayers({ alive, peakAlive = 0, cards, chainLive, barsSinceChain = Infinity }) {
  return {
    pulse: 1,
    bass: Number(alive >= Math.max(3, Math.ceil(peakAlive / 2))),
    harmony: Number(cards >= 2),
    lead: Number(!!chainLive || barsSinceChain < 4),
  };
}

export function pitScoreRow(screen, phase, rank) {
  if (screen === 'mainMenu' || screen === 'newGame') return PIT_TITLE;
  if (screen === 'crucible') return PIT_IDLE;
  if (screen === 'crucibleResults' || phase === 'run_over') return PIT_OUT;
  if (phase === 'boss') return PIT_BOSS;
  if (phase === 'round') return PIT_ROUNDS[Math.min(3, Math.max(0, Math.floor((rank || 0) / 4)))];
  return null;
}

export function pitFadeSeconds(from, to) {
  if (from === PIT_OUT && to !== PIT_OUT) return 2.5;
  return to === PIT_BOSS ? 0.4 : 1.2;
}

// Room-tone mix for the place layer. The room is the first thing back after a fight and the
// first thing to step aside for one; arrival opens the room from closed.
export function phaseRoomMix(phase, intensity, phaseT = 1, workPresence = 0) {
  const i = clamp01(intensity);
  const t = clamp01(phaseT);
  const w = clamp01(workPresence);
  switch (phase) {
    case 'fight': return Object.freeze({ level: 0.32, air: 0.5, sub: 0.4, events: 0, open: 1 });
    case 'threat': return Object.freeze({ level: 0.7 - 0.3 * i, air: 0.85, sub: 0.9, events: 0.35, open: 1 });
    case 'aftermath': return Object.freeze({ level: 0.6 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - 0.4 * t), air: 1.15, sub: 0.8, events: 0.5 + 0.5 * t, open: 1 });
    case 'arrival': return Object.freeze({ level: 0.4 + 0.75 * t, air: 1, sub: 1, events: 0.6 * t, open: t });
    case 'dock': return Object.freeze({ level: 0.85, air: 0.7, sub: 0.35, events: 0.8, open: 1 });
    case 'departure': return Object.freeze({ level: 0.6 + 0.4 * t, air: 1, sub: 0.7 + 0.3 * t, events: 0.4, open: 1 });
    // The pocket answers how many crews are on the face: a lone welder sits just under the
    // travel room; a full working pocket pulses the place's life layer nearly twice as dense.
    case 'work': return Object.freeze({ level: 0.9 + 0.3 * w, air: 0.9, sub: 1, events: 0.7 + 1.1 * w, open: 1 });
    default: return Object.freeze({ level: 1, air: 1, sub: 1, events: 1, open: 1 });
  }
}

function phaseTarget(phase, input, aftermathT, peak) {
  const threat = clamp01(input.threat);
  const lift = clamp01(input.swarmLift);
  switch (phase) {
    case 'fight': return Math.min(1, 0.55 + 0.4 * threat + 0.25 * lift);
    case 'threat': return 0.3 + 0.45 * threat;
    case 'aftermath': return (0.18 + 0.5 * peak) * (1 - aftermathT) + 0.12 * aftermathT;
    case 'dock': return 0.1;
    case 'arrival': return 0.35;
    case 'departure': return 0.3;
    // A lone crew at the face is a shade under the travel floor's own calm; a working pocket
    // climbs the mix on the strength of the crews actually present, never past threat's band.
    case 'work': return 0.24 + 0.18 * clamp01(input.workPresence);
    default: return 0.22;
  }
}

export function createScoreDirector(options = {}) {
  const arrivalS = options.arrivalS ?? ARRIVAL_S;
  const departureS = options.departureS ?? DEPARTURE_S;
  const aftermathS = options.aftermathS ?? AFTERMATH_S;
  const mem = {
    t: null, phase: 'travel', phaseSince: 0, sectorId: undefined, docked: false,
    intensity: 0.2, peak: 0, lastFightAt: -Infinity, fightSector: undefined, arrivalAt: -Infinity, departureAt: -Infinity,
    threatLatched: false, aftermathArmed: false, anchor: 0, t0: 0, pendingPhase: null, pendingSince: 0, transitionAt: 0, frame: null, transitions: 0,
  };

  function choosePhase(input, now, allowAftermath) {
    const threat = clamp01(input.threat);
    if (input.docked) return 'dock';
    const fighting = !!input.inCombat || threat >= FIGHT_THREAT;
    if (fighting) return 'fight';
    mem.threatLatched = mem.threatLatched ? threat > THREAT_EXIT : threat >= THREAT_ENTER;
    if (mem.threatLatched || input.wanted) return 'threat';
    if (allowAftermath && now - mem.lastFightAt < aftermathS) return 'aftermath';
    if (now - mem.arrivalAt < arrivalS) return 'arrival';
    if (now - mem.departureAt < departureS) return 'departure';
    if (input.working) return 'work';
    return 'travel';
  }

  function step(input = {}, nowS = 0) {
    const now = Number(nowS) || 0;
    const dt = mem.t == null ? 0 : Math.max(0, Math.min(1, now - mem.t));
    if (mem.t == null) { mem.anchor = now; mem.t0 = now; }
    mem.t = now;
    const sectorId = input.sectorId || null;
    if (mem.sectorId !== undefined && sectorId !== mem.sectorId && !input.docked) mem.arrivalAt = now;
    mem.sectorId = sectorId;
    const docked = !!input.docked;
    if (mem.docked && !docked) mem.departureAt = now;
    mem.docked = docked;

    const prevPhase = mem.phase;
    // The aftermath clock starts when contact releases, not when the last shot lands: a hunter still
    // circling after the exchange (threat) holds the respite back so the hush is not spent under it.
    if (prevPhase === 'fight' || (prevPhase === 'threat' && mem.aftermathArmed)) mem.lastFightAt = now;
    // Aftermath only follows the fight it resolves, in the sector it was fought: docking or a
    // sector jump closes the story and the new place opens with its own arrival.
    const allowAftermath = mem.fightSector === sectorId
      && (prevPhase === 'fight' || prevPhase === 'aftermath' || prevPhase === 'threat');
    const candidate = choosePhase(input, now, allowAftermath);
    let phase = prevPhase;
    if (candidate === prevPhase || candidate === 'fight' || candidate === 'dock' || prevPhase === 'dock'
      || mem.t0 === now) {
      mem.pendingPhase = null;
      phase = candidate;
    } else if (mem.pendingPhase !== candidate) {
      mem.pendingPhase = candidate;
      mem.pendingSince = now;
    } else if (now - mem.pendingSince >= PHASE_DEBOUNCE_S) {
      mem.pendingPhase = null;
      phase = candidate;
    }
    if (phase === 'fight') {
      mem.lastFightAt = now;
      mem.aftermathArmed = true;
      if (candidate === 'fight') mem.fightSector = sectorId;
      mem.peak = Math.max(mem.peak, clamp01(input.threat), clamp01(input.swarmLift));
    } else if (phase !== 'aftermath' && phase !== 'threat') {
      mem.peak = 0;
      mem.aftermathArmed = false;
    }
    const identityRow = resolveScoreIdentity(sectorId);
    const bpm = phaseBpm(phase, identityRow);
    if (phase !== prevPhase) {
      mem.transitions += 1;
      mem.phaseSince = now;
      mem.transitionAt = nextPhraseBoundary(now, mem.anchor, bpm, PHASE_QUANTIZE_BARS[phase] || 1);
      mem.phase = phase;
    }
    const aftermathT = phase === 'aftermath' ? clamp01((now - mem.lastFightAt) / aftermathS) : 0;
    const phaseSpan = phase === 'arrival' ? arrivalS : phase === 'departure' ? departureS : phase === 'aftermath' ? aftermathS : 4;
    const phaseT = clamp01((now - mem.phaseSince) / phaseSpan);
    const target = phaseTarget(phase, input, aftermathT, mem.peak);
    const tc = target > mem.intensity ? INTENSITY_ATTACK_S : INTENSITY_RELEASE_S;
    mem.intensity = dt > 0 ? mem.intensity + (target - mem.intensity) * (1 - Math.exp(-dt / tc)) : target;
    const musicState = phaseMusicState(phase);
    const barLen = (60 / bpm) * BEATS_PER_BAR;
    const barIndex = Math.floor(Math.max(0, now - mem.anchor) / barLen);
    // X4: a live boss is its own authored stem on the same phase grid. The phase still reads
    // "fight" for the room, the ducking and the aftermath clock; only the music lead changes.
    const boss = input.bossActive === true && phase === 'fight';
    mem.frame = Object.freeze({
      schema: SCORE_DIRECTOR_SCHEMA,
      phase,
      boss,
      previousPhase: prevPhase,
      changed: phase !== prevPhase,
      since: mem.phaseSince,
      phaseT,
      transitionAt: mem.transitionAt,
      intensity: mem.intensity,
      target,
      musicState,
      stem: boss ? 'E' : PHASE_STEM[phase],
      bpm,
      barIndex,
      phraseBar: barIndex % BARS_PER_PHRASE,
      stemWeights: boss ? BOSS_STEM_WEIGHTS : phaseStemWeights(phase, mem.intensity, aftermathT),
      room: phaseRoomMix(phase, mem.intensity, phase === 'aftermath' ? aftermathT : phaseT, input.workPresence),
      identity: identityRow,
      chord: scoreChordForBar(identityRow, musicState, barIndex),
      faction: resolveFactionColour(input.factionId),
      sectorId,
      transitions: mem.transitions,
    });
    return mem.frame;
  }

  return {
    step,
    get frame() { return mem.frame; },
    reset() { mem.t = null; mem.phase = 'travel'; mem.phaseSince = 0; mem.sectorId = undefined; mem.docked = false; mem.peak = 0;
      mem.lastFightAt = -Infinity; mem.fightSector = undefined; mem.arrivalAt = -Infinity; mem.departureAt = -Infinity; mem.threatLatched = false;
      mem.aftermathArmed = false; mem.anchor = 0; mem.t0 = 0;
      mem.pendingPhase = null; mem.pendingSince = 0; mem.transitionAt = 0; mem.intensity = 0.2; mem.frame = null; mem.transitions = 0; },
  };
}

export function scoreIdentitiesAreDistinct() {
  const pairs = new Set();
  for (const row of Object.values(SECTOR_SCORE_IDENTITY)) {
    const key = `${((row.tonic % 12) + 12) % 12}:${row.mode}`;
    if (pairs.has(key)) return false;
    pairs.add(key);
  }
  const cells = new Set();
  for (const row of Object.values(FACTION_SCORE_COLOUR)) {
    const key = row.cell.join(',');
    if (cells.has(key)) return false;
    cells.add(key);
  }
  return true;
}

// ---------------------------------------------------------------------------
// THE SCORE'S CLOCK AND ITS ONE DUCK. The audio host owns the context, the buses and the frame; it
// hands itself in as `host`, and every step a caller may override is reached through it.
// ---------------------------------------------------------------------------

const XFADE_S = 2.5;
const XFADE_COMBAT_S = 1.0;
export const STATE_HOLD_S = 1.5;       // hysteresis
export const SCHEDULE_AHEAD_S = 0.6;
export const SCHEDULE_TICK_MS = 100;
const STEM_STOP_FADE_S = 0.08;
const MUSIC_DUCK_FLOOR = 0.25;
const MUSIC_DUCK_RELEASE_S = 0.15;

/**
 * X4 P0 — one sequencer per stem key. The dispatch used to list A–D only while STEM_KEYS carried
 * E, so a boss fight raised a gain node no oscillator fed. This map is the contract: every key in
 * STEM_KEYS must name a real `_seq*` method, and the focused test proves each one starts voices.
 */
export const STEM_SEQUENCER_BY_KEY = Object.freeze({
  A: '_seqCalm',
  B: '_seqTense',
  C: '_seqCombat',
  D: '_seqDocked',
  E: '_seqBoss',
});

export function stemSequencerName(key) {
  return Object.prototype.hasOwnProperty.call(STEM_SEQUENCER_BY_KEY, key)
    ? STEM_SEQUENCER_BY_KEY[key]
    : null;
}

// A suspended audio clock must not hold a duck, so the wall clock can expire it too.
function duckElapsed(req, nowS, wallMs) {
  const audioS = nowS - req.endS;
  return wallMs == null ? audioS : Math.max(audioS, (wallMs - req.endWall) / 1000);
}

// Overlapping causes never multiply: the deepest live request is the level.
function duckDepth(reqs, nowS, wallMs) {
  let gain = 1;
  for (let i = 0; i < reqs.length; i++) {
    const r = reqs[i];
    if (!r) continue;
    const elapsed = duckElapsed(r, nowS, wallMs);
    if (elapsed >= (r.releaseS || 0)) continue;
    const level = elapsed > 0 ? r.gain + (1 - r.gain) * elapsed / r.releaseS : r.gain;
    if (level < gain) gain = level;
  }
  return Math.max(MUSIC_DUCK_FLOOR, gain);
}

/**
 * Ask for the music to sit under a big moment. Files a request only; the host's `_applySettings`
 * is the one writer of the music level and folds the live duck into its target. A re-fire from the
 * same source extends the duck and keeps the deeper gain.
 */
export function duckMusic(host, seconds, opts = {}) {
  const rt = host.rt; if (!rt || !rt.ctx) return;
  const tag = opts.source === 'bossDown' || opts.source === 'heroWallop' ? 'hero' : opts.source;
  const profile = rt._priorityBus?.duck?.(tag);
  const source = profile?.source || opts.source || 'cue';
  const dur = profile?.holdS ?? Math.max(0.05, Number.isFinite(seconds) ? seconds : 0.8);
  const gain = profile?.gain
    ?? (Number.isFinite(opts.gain) ? Math.max(MUSIC_DUCK_FLOOR, Math.min(1, opts.gain)) : 0.5);
  if (profile) rt._heroMusicAt = rt.ctx.currentTime;
  const endS = rt.ctx.currentTime + dur;
  const endWall = host._wallClockMs() + dur * 1000;
  const reqs = rt._musicDuckReqs || (rt._musicDuckReqs = []);
  const own = reqs.find((r) => r.source === source);
  if (own) {
    own.endS = Math.max(own.endS, endS);
    own.endWall = Math.max(own.endWall, endWall);
    own.gain = Math.min(own.gain, gain);
  } else {
    reqs.push({ source, gain, endS, endWall, releaseS: profile?.releaseS || 0 });
    if (reqs.length > 8) reqs.shift();
  }
  if (rt._busGainCache) delete rt._busGainCache.music;
}

/** Deepest live music duck request (floored at 0.25), pruning expired ones; 1 when none. */
export function activeMusicDuck(host, nowS) {
  const rt = host.rt;
  const reqs = rt && rt._musicDuckReqs;
  if (!reqs || reqs.length === 0) return 1;
  const wall = host._wallClockMs();
  for (let i = reqs.length - 1; i >= 0; i--) {
    if (duckElapsed(reqs[i], nowS, wall) >= (reqs[i].releaseS || 0)) reqs.splice(i, 1);
  }
  return duckDepth(reqs, nowS, wall);
}

/** Attack straight to the requested depth; release exponentially (0.15 s) and snap when close. */
export function stepMusicDuck(host, nowS, wallMs) {
  const rt = host.rt;
  const releasingHero = rt._musicDuckReqs?.some(r => r.releaseS > 0);
  const target = host._activeMusicDuck(nowS);
  const lastS = rt._musicDuckLastS, lastW = rt._musicDuckLastWall;
  rt._musicDuckLastS = nowS; rt._musicDuckLastWall = wallMs;
  // The audio clock can freeze (suspended context); the wall clock then carries the release.
  const dt = Math.max(0, Math.min(0.25, Math.max(
    lastS == null ? 0 : nowS - lastS,
    lastW == null ? 0 : (wallMs - lastW) / 1000)));
  let live = Number.isFinite(rt._musicDuckLive) ? rt._musicDuckLive : 1;
  if (target <= live || releasingHero) live = target;
  else {
    live = target - (target - live) * Math.exp(-dt / MUSIC_DUCK_RELEASE_S);
    if (target - live < 0.002) live = target;
  }
  rt._musicDuckLive = live;
  return live;
}

/** The duck level right now, without stepping it: for a ramp that must not stomp a live duck. */
export function heldMusicDuck(rt, nowS) {
  const live = Number.isFinite(rt._musicDuckLive) ? rt._musicDuckLive : 1;
  return Math.min(live, duckDepth(rt._musicDuckReqs || [], nowS, null));
}

/** A duck never crosses a pause: the bus goes silent, and resume starts from full level. */
export function clearMusicDucks(rt) {
  rt._musicDuckReqs = [];
  rt._musicDuckLive = 1;
}

/**
 * The procedural score: five stems, each on its own look-ahead scheduler, and the faders that move
 * between them. The authored theme tables arrive as arguments because `themeMatrix` is built on
 * this module; importing it back would be a load cycle.
 */
export function createScoreScheduler({
  STEM_KEYS, MUSIC_STEMS, THEME_STEM_WEIGHTS, scoreStemWeights,
  TRAVEL_MOTIF, COMBAT_MOTIF, STATION_MOTIF, WANTED_MOTIF, BOSS_MOTIF,
  MOTIF_STEPS_PER_BAR, motifPhraseBars, noteToHz, getNoiseBuffer,
}) {
  // Target stem weights per music state. PQ-158.03: the adaptive matrix owns these.
  const STEM_WEIGHTS = {
    calm:   THEME_STEM_WEIGHTS.travel,
    tense:  THEME_STEM_WEIGHTS.wanted,
    combat: THEME_STEM_WEIGHTS.combat,
    docked: THEME_STEM_WEIGHTS.station,
    travel: THEME_STEM_WEIGHTS.travel,
    wanted: THEME_STEM_WEIGHTS.wanted,
    station: THEME_STEM_WEIGHTS.station,
    boss:   THEME_STEM_WEIGHTS.boss,
  };

  function pauseMusicSchedulers(host) {
    const stems = host.rt && host.rt.stems;
    if (!stems) return;
    for (const key of STEM_KEYS) {
      const stem = stems[key];
      if (stem && typeof stem.pauseScheduler === 'function') stem.pauseScheduler();
    }
  }

  function resumeMusicSchedulers(host) {
    const stems = host.rt && host.rt.stems;
    if (!stems) return;
    host._syncPitScore(true);
    for (const key of STEM_KEYS) {
      const stem = stems[key];
      if (host.rt._stemIdle && host.rt._stemIdle[key]) continue;
      if (stem && typeof stem.resumeScheduler === 'function') stem.resumeScheduler();
    }
  }

  /** Land the state the host derived: ride the faders inside it, or cross to it after the hold. */
  function landMusicState(host, desired, theme, nowWall) {
    const rt = host.rt;
    if (rt._pitRow) return;
    if (desired === rt.musicState) {
      rt._pendingState = null;
      // THE EAR: inside a state the faders ride the director's intensity, not a fixed row.
      // A director phase change inside one host state (arrival, threat, aftermath, departure)
      // lands on that phase's phrase grid; plain intensity drift rides now.
      const frame = rt.bandBed && rt.bandBed.scoreFrame;
      const bossNow = theme.state === 'boss';
      const bossMoved = bossNow !== (rt._bossMixLatch === true);
      // X4 #1 — a boss arriving MID-FIGHT cannot change `desired`: the boss maps to the combat
      // music state, so this branch is the only place its authored row can land. `scoreStemWeights`
      // returns null for a boss frame by design, so the authored row is used instead. When the
      // boss dies, the same branch must put the fight mix back.
      const w = (bossNow || bossMoved)
        ? (theme.audibleStemWeights || theme.stemWeights)
        : scoreStemWeights(frame, theme);
      rt._bossMixLatch = bossNow;
      const last = rt._stemTargets;
      const phaseMoved = !!frame && rt._scoreTransitionsSeen !== frame.transitions;
      if (frame) rt._scoreTransitionsSeen = frame.transitions;
      if (w && (phaseMoved || bossMoved || !last || STEM_KEYS.some((k) => Math.abs((w[k] || 0) - (last[k] || 0)) > 0.04))) {
        rt._musicFeed = STEM_KEYS.reduce((sum, key) => sum + (w[key] || 0), 0);
        host._applyStemTargets(w, (phaseMoved || bossMoved) ? XFADE_S / 3 : 1.2, phaseMoved ? (PHASE_QUANTIZE_BARS[frame.phase] || 1) : 0);
      }
      host._idleQuietStems();
      return;
    }
    // hysteresis: hold the change for STATE_HOLD_S before switching (docked is immediate)
    if (desired === 'docked' || rt.musicState === 'docked') {
      host._setMusicState(desired);
      rt._stateSince = nowWall; rt._pendingState = null;
      return;
    }
    if (rt._pendingState !== desired) { rt._pendingState = desired; rt._pendingSince = nowWall; return; }
    if (nowWall - rt._pendingSince >= STATE_HOLD_S) {
      host._setMusicState(desired);
      rt._stateSince = nowWall; rt._pendingState = null;
    }
  }

  // THE EAR: land stem faders on the incoming stem's musical grid and keep inaudible stems from
  // scheduling voices. `quantizeBars` 0 applies now (continuous intensity riding).
  function applyStemTargets(host, w, timeConstant, quantizeBars) {
    const rt = host.rt, ctx = rt && rt.ctx;
    if (!ctx || !w) return;
    const t = ctx.currentTime;
    let lead = 'A';
    for (const key of ['B', 'C', 'D', 'E']) if ((w[key] || 0) > (w[lead] || 0)) lead = key;
    if (rt._pitRound && rt._pitRow?.phase === 'round') lead = 'C';
    const leadStem = rt.stems && rt.stems[lead];
    let at = t;
    if (quantizeBars > 0 && leadStem && typeof leadStem.nextBoundary === 'function') {
      const boundary = leadStem.nextBoundary(quantizeBars);
      if (Number.isFinite(boundary) && boundary >= t && boundary - t <= 4) at = boundary;
      rt._stemLandAt = at;
    } else if (rt._stemLandAt > t) {
      // Intensity riding never cancels a phrase-quantised change still waiting on its downbeat.
      at = rt._stemLandAt;
    }
    rt._stemTargets = rt._stemTargets || {};
    rt._stemIdle = rt._stemIdle || {};
    rt._stemQuietSince = rt._stemQuietSince || {};
    for (const key of STEM_KEYS) {
      const g = rt.stemGains[key]; if (!g) continue;
      const target = Math.max(0.0001, w[key] || 0);
      rt._stemTargets[key] = target;
      const stem = rt.stems && rt.stems[key];
      if (target > 0.002) {
        rt._stemQuietSince[key] = null;
        if (rt._stemIdle[key]) {
          rt._stemIdle[key] = false;
          // A run can arm under a paused loadout before its first slam. Don't
          // mark the conducting clock awake while leaving its timer stopped.
          const pitClock = key === 'C' && rt._pitRow?.phase === 'round' && ctx.state === 'running';
          if ((!rt._paused || pitClock) && !rt._lifecycleSuspended) stem?.resumeScheduler?.();
        }
      } else if (rt._stemQuietSince[key] == null) {
        rt._stemQuietSince[key] = at;
      }
      try {
        g.gain.cancelScheduledValues(at);
        g.gain.setTargetAtTime(target, at, timeConstant);
      } catch (_) { try { g.gain.value = target; } catch (__) {} }
    }
  }

  function idleQuietStems(host) {
    const rt = host.rt, ctx = rt && rt.ctx;
    if (!ctx || !rt._stemQuietSince) return;
    for (const key of STEM_KEYS) {
      const since = rt._stemQuietSince[key];
      if (since == null || rt._stemIdle[key] || ctx.currentTime - since < XFADE_S * 2) continue;
      const stem = rt.stems && rt.stems[key];
      if (stem && typeof stem.pauseScheduler === 'function') stem.pauseScheduler();
      rt._stemIdle[key] = true;
    }
  }

  function stopMusicSchedulers(host) {
    const rt = host.rt;
    const stems = rt && rt.stems;
    if (!stems) return;
    for (const key of STEM_KEYS) {
      const stem = stems[key];
      if (stem && typeof stem.stop === 'function') stem.stop();
      stems[key] = null;
    }
  }

  function syncPitScore(host, force = false) {
    const rt = host.rt;
    if (!rt?.ctx || !rt.stemGains) return;
    const top = host.state?.ui?.screenStack?.at(-1);
    const row = pitScoreRow(top, rt._pitPhase, rt._pitRank);
    const last = rt._pitRow;
    rt._pitRow = row;
    const round = row?.phase === 'round' ? rt._pitRound : null;
    const combat = rt.stems?.C;
    if (combat && (round || last?.phase === 'round')) combat.syncRound?.(round);
    if (row === last && !force) return;
    rt._stemLandAt = 0;
    if (!row) {
      if (last) host._markMusicDirty();
      return;
    }
    rt._musicFeed = STEM_KEYS.reduce((sum, key) => sum + row.weights[key], 0);
    host._applyStemTargets(row.weights, pitFadeSeconds(last, row) / 3, round ? 1 : 0);
  }

  function setMusicState(host, stateName, instant) {
    const rt = host.rt, ctx = rt.ctx;
    if (!ctx) return;
    rt.musicState = stateName;
    // X4 final review: the heard score is synthesized by the `_seq*` sequencers, so the lazy
    // authored-stem fetch had no consumer and pulled a ~1 MB loop on first state use. Removed
    // until a real listening mode asks for `theme_stem` residency.
    const frame = rt.bandBed && rt.bandBed.scoreFrame;
    const w = (!instant && scoreStemWeights(frame, rt._themeMatrix))
      || (rt._themeMatrix && (rt._themeMatrix.audibleStemWeights || rt._themeMatrix.stemWeights))
      || STEM_WEIGHTS[stateName]
      || STEM_WEIGHTS.calm;
    rt._musicFeed = STEM_KEYS.reduce((sum, key) => sum + (w[key] || 0), 0);
    if (!instant) {
      const xf = stateName === 'combat' ? XFADE_COMBAT_S : XFADE_S;
      host._applyStemTargets(w, xf / 3, frame ? (PHASE_QUANTIZE_BARS[frame.phase] || 1) : 1);
      return;
    }
    const t = ctx.currentTime;
    for (const key of STEM_KEYS) {
      const g = rt.stemGains[key]; if (!g) continue;
      const target = Math.max(0.0001, w[key]);
      try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(target, t); }
      catch (_) { try { g.gain.value = target; } catch (__) {} }
    }
  }

  function buildMusic(host) {
    const rt = host.rt, ctx = rt.ctx;
    if (!ctx || rt._musicStarted) return;
    rt._musicStarted = true;
    rt._scoreGridOrigin = ctx.currentTime + 0.2;
    // X4: every authored row is a stem. A=travel, B=tension, C=combat, D=station, E=boss.
    for (let i = 0; i < STEM_KEYS.length; i++) {
      const key = STEM_KEYS[i];
      const def = MUSIC_STEMS[i] || MUSIC_STEMS[MUSIC_STEMS.length - 1];
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      g.connect(rt.musicBus);
      rt.stemGains[key] = g;
      rt.stems[key] = host._buildStemVoices(ctx, def, g, key);
    }
    rt._stateSince = ctx.currentTime;
    host._setMusicState('calm', true);
    host._syncPitScore(true);
  }

  // ---- Musical composition engine (Progressive House & Dynamic Electro) ----
  // Inspired by deadmau5, Daft Punk, and cinematic space electronic music.
  // Procedural rules govern 8-bar extended chord progressions (Am9, Fmaj9, Cmaj9, Gsus4),
  // a pumping kick-drum sidechain gain bus, rolling 16th-note basslines, hypnotic
  // space-delay arpeggios, and multi-bar macro phase morphing (Atmosphere -> Arp Build
  // -> Drop / 4-on-the-floor Groove -> Climax Melodic Hook).

  function noteFreq(host, note, octave) {
    const identityRow = host.rt && host.rt._scoreIdentity;
    return identityRow ? scoreNoteHz(note, octave, identityRow) : noteToHz(note, octave);
  }

  function musicNoteFreq(host, note, octave) {
    return host._noteFreq(note, octave);
  }

  function playThemeMotif(host, motif, ctx, t, bar, beat, sixteenth, busNode, delayNode, vel, wave) {
    if (!vel || !motif || !Array.isArray(motif.steps)) return false;
    // X4 final review — `bar` is a bar COUNTER and `beat` is the sixteenth inside the current bar.
    // A multi-bar motif plays EVERY bar: gating on `bar % phraseBars` skipped bar 1, so the boss's
    // F#3 answer never sounded and the heard phrase was only A2/D2. One-bar motifs keep the
    // long-standing every-four-bars hook so the Adventure stems do not turn into a jingle.
    const phraseBars = motifPhraseBars(motif);
    if (phraseBars <= 1 && bar % 4 !== 0) return false;
    const stepInPhrase = ((bar % phraseBars) * MOTIF_STEPS_PER_BAR) + beat;
    const stepRow = motif.steps.find((row) => ((Number(row.bar) || 0) * MOTIF_STEPS_PER_BAR + (Number(row.beat) || 0)) === stepInPhrase);
    if (!stepRow) return false;
    host._playNote(ctx, host._musicNoteFreq(stepRow.note, stepRow.oct), stepRow.dur * sixteenth, vel, wave, busNode, delayNode, t, {
      detune: 7,
      pluckFilter: true,
      delayGain: 0.35,
    });
    return true;
  }

  // Only voices whose attacks are still ahead of the next downbeat can be re-scored.
  let upcomingStarts = null;

  // Play a rich multi-oscillator synth voice with unison detune, analog envelope,
  // and optional dynamic resonant pluck filtering.
  function playNote(host, ctx, freq, durS, maxGain, wave, filterNode, delayNode, t0, options = {}) {
    if (!(maxGain > 0) || !(freq > 10) || !(durS > 0)) return null;
    const detuneCents = options.detune != null ? options.detune : (wave === 'sawtooth' ? 8 : wave === 'square' ? 6 : 4);
    const useUnison = options.unison !== false && detuneCents > 0;

    // Primary oscillator
    const o1 = ctx.createOscillator();
    o1.type = wave || 'triangle';
    o1.frequency.setValueAtTime(freq, t0);
    if (useUnison) o1.detune.setValueAtTime(-detuneCents, t0);

    // Secondary unison oscillator for stereo/chorus width
    let o2 = null;
    if (useUnison) {
      o2 = ctx.createOscillator();
      o2.type = wave || 'triangle';
      o2.frequency.setValueAtTime(freq, t0);
      o2.detune.setValueAtTime(detuneCents, t0);
    }

    const g = ctx.createGain();
    const attack = options.attack != null ? options.attack : Math.min(durS * 0.15, 0.035);
    const release = options.release != null ? options.release : Math.min(durS * 0.45, 0.18);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(maxGain, t0 + attack);
    if (!options.sustain) {
      g.gain.setValueAtTime(maxGain, t0 + Math.max(attack, durS - release));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + durS);
    }

    o1.connect(g);
    if (o2) o2.connect(g);

    let targetBus = filterNode;
    let pf = null;
    if (options.pluckFilter) {
      pf = ctx.createBiquadFilter();
      pf.type = 'lowpass';
      pf.frequency.setValueAtTime(Math.min(10000, freq * 4.5), t0);
      pf.frequency.exponentialRampToValueAtTime(Math.max(150, freq * 1.1), t0 + durS);
      pf.Q.setValueAtTime(options.pluckQ || 1.8, t0);
      g.connect(pf);
      targetBus = pf;
    }

    if (delayNode) {
      const dg = ctx.createGain();
      dg.gain.value = options.delayGain != null ? options.delayGain : 0.32;
      (targetBus === filterNode ? g : targetBus).connect(dg);
      dg.connect(delayNode);
    }
    (targetBus === filterNode ? g : targetBus).connect(filterNode);

    try {
      o1.start(t0);
      if (o2) o2.start(t0);
      upcomingStarts?.push(o1);
      if (o2) upcomingStarts?.push(o2);
      if (options.sustain) {
        options.sustain.push(at => {
          const end = Math.max(t0 + attack, at);
          g.gain.setValueAtTime(maxGain, end);
          g.gain.exponentialRampToValueAtTime(0.0001, end + release);
          o1.stop(end + release);
          o2?.stop(end + release);
        });
      } else {
        o1.stop(t0 + durS + 0.05);
        o2?.stop(t0 + durS + 0.05);
      }
    } catch (_) {}

    o1.onended = () => {
      try {
        o1.disconnect();
        if (o2) o2.disconnect();
        g.disconnect();
        if (pf) pf.disconnect();
      } catch (_) {}
    };
    return o1;
  }

  // 909-style electronic kick with 160Hz -> 42Hz pitch drop + click transient
  function playKick(host, ctx, t, parentBus, velocity = 0.16) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.075);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(velocity, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);

    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(320, t);
    click.frequency.exponentialRampToValueAtTime(80, t + 0.015);
    const clickG = ctx.createGain();
    clickG.gain.setValueAtTime(velocity * 0.35, t);
    clickG.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);

    o.connect(g);
    click.connect(clickG);
    g.connect(parentBus);
    clickG.connect(parentBus);

    try {
      o.start(t); o.stop(t + 0.24);
      click.start(t); click.stop(t + 0.03);
      upcomingStarts?.push(o, click);
    } catch (_) {}
    o.onended = () => {
      try {
        o.disconnect(); g.disconnect(); click.disconnect(); clickG.disconnect();
      } catch (_) {}
    };
  }

  // French house / progressive hi-hat (closed 16th tick or off-beat open sizzle)
  function playHiHat(host, ctx, t, parentBus, velocity = 0.045, open = false) {
    const rt = host.rt;
    const caches = (rt && rt._caches) || (host._fallbackCaches || (host._fallbackCaches = {}));
    const buf = getNoiseBuffer(ctx, caches);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hf = ctx.createBiquadFilter();
    hf.type = 'highpass';
    hf.frequency.value = open ? 6500 : 8500;
    const hg = ctx.createGain();
    const dur = open ? 0.14 : 0.04;
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.linearRampToValueAtTime(velocity, t + 0.002);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hf);
    hf.connect(hg);
    hg.connect(parentBus);
    try { src.start(t); src.stop(t + dur + 0.02); } catch (_) {}
    upcomingStarts?.push(src);
    src.onended = () => { try { src.disconnect(); hf.disconnect(); hg.disconnect(); } catch (_) {} };
  }

  // Crisp backbeat clap/snare (beats 4 & 12)
  function playClap(host, ctx, t, parentBus, velocity = 0.08) {
    const rt = host.rt;
    const caches = (rt && rt._caches) || (host._fallbackCaches || (host._fallbackCaches = {}));
    const buf = getNoiseBuffer(ctx, caches);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.value = 1900;
    bpf.Q.value = 1.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(velocity, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 180;
    const og = ctx.createGain();
    og.gain.setValueAtTime(velocity * 0.4, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);

    src.connect(bpf); bpf.connect(g); g.connect(parentBus);
    o.connect(og); og.connect(parentBus);
    try { src.start(t); src.stop(t + 0.18); o.start(t); o.stop(t + 0.08); } catch (_) {}
    upcomingStarts?.push(src, o);
    src.onended = () => {
      try { src.disconnect(); bpf.disconnect(); g.disconnect(); o.disconnect(); og.disconnect(); } catch (_) {}
    };
  }

  // Rolling progressive house bass (punchy saw + sub-sine through resonant lowpass)
  function playBass(host, ctx, freq, durS, velocity, t, parentBus, wave = 'sawtooth') {
    if (!velocity) return;
    const o1 = ctx.createOscillator();
    o1.type = wave;
    o1.frequency.setValueAtTime(freq, t);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq, t);

    const bpf = ctx.createBiquadFilter();
    bpf.type = 'lowpass';
    bpf.frequency.setValueAtTime(Math.min(650, freq * 3.5), t);
    bpf.Q.value = 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(velocity, t + 0.006);
    g.gain.setValueAtTime(velocity * 0.85, t + durS * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durS);

    o1.connect(bpf);
    o2.connect(bpf);
    bpf.connect(g);
    g.connect(parentBus);

    try {
      o1.start(t); o1.stop(t + durS + 0.04);
      o2.start(t); o2.stop(t + durS + 0.04);
      upcomingStarts?.push(o1, o2);
    } catch (_) {}
    o1.onended = () => {
      try { o1.disconnect(); o2.disconnect(); bpf.disconnect(); g.disconnect(); } catch (_) {}
    };
  }

  // Build the audio graph infrastructure for a stem (filter, delay, sidechain pump) and start
  // the scheduling loop. Returns { nodes, lp, delay, delayFb, sidechainPump, stop() }.
  function buildStemVoices(host, ctx, def, parentGain, key) {
    const nodes = [];

    // Shared filter for all notes in this stem
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = key === 'C' ? 2400 : key === 'D' ? 1600 : key === 'B' ? 1500 : key === 'E' ? 900 : 1300;
    lp.Q.value = key === 'C' ? 1.6 : 0.8;
    lp.connect(parentGain);

    // Progressive house / French house sidechain pump bus:
    // Chords, arps, and bass connect here; kick ducks it on impact!
    const sidechainPump = ctx.createGain();
    sidechainPump.gain.value = 1.0;
    sidechainPump.connect(lp);

    // BPM and timing: the ARRANGEMENT grid (see STEM_BPM above). The boss is the one stem whose
    // authored tempo is also its arrangement tempo — `_seqBoss` must breathe at the same 100 BPM
    // the WAV and the Warden motif are written in.
    const bossRow = MUSIC_STEMS.find((row) => row && row.id === 'stem_e');
    const BPM = key === 'E' ? Math.max(40, Number(bossRow && bossRow.bpm) || 100) : STEM_BPM[key];
    const beatS = 60 / BPM;
    const sixteenthS = beatS / 4;

    // Delay line for spacey echoes with filtered feedback loop
    let delay = null, delayFb = null;
    delay = ctx.createDelay(1.2);
    delayFb = ctx.createGain();
    delay.delayTime.value = key === 'C' ? beatS * 0.5 : beatS * 0.75; // dotted-eighth
    delayFb.gain.value = key === 'C' ? 0.20 : key === 'A' ? 0.38 : key === 'D' ? 0.42 : key === 'E' ? 0.30 : 0.28;
    const delayLp = ctx.createBiquadFilter();
    delayLp.type = 'lowpass';
    delayLp.frequency.value = 2400;
    delay.connect(delayLp);
    delayLp.connect(delayFb);
    delayFb.connect(delay);
    delay.connect(sidechainPump);

    // Slow filter sweep LFO for breathing movement
    const filterLfo = ctx.createOscillator();
    const filterLfoGain = ctx.createGain();
    filterLfo.frequency.value = key === 'C' ? 0.25 : key === 'B' ? 0.12 : key === 'E' ? 0.04 : 0.05;
    filterLfoGain.gain.value = key === 'C' ? 600 : key === 'D' ? 300 : key === 'B' ? 300 : key === 'E' ? 180 : 350;
    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(lp.frequency);
    try { filterLfo.start(ctx.currentTime); } catch (_) {}
    nodes.push(filterLfo, filterLfoGain);

    // Sequencer state
    const gridOrigin = host.rt?._scoreGridOrigin ?? ctx.currentTime + 0.2;
    let totalSteps = 0;
    const seq = {
      active: true,
      destroyed: false,
      timerId: 0,
      step: 0,
      macroBar: 0,
      nextNoteTime: gridOrigin,
    };

    function seek(step) {
      totalSteps = step;
      seq.macroBar = Math.floor(step / 64);
      seq.step = step % 64;
      seq.nextNoteTime = gridOrigin + step * sixteenthS;
    }

    function advanceGridTo(minTime) {
      if (seq.nextNoteTime < minTime - 1e-9) seek(Math.ceil((minTime - gridOrigin) / sixteenthS - 1e-9));
    }

    // The combat downbeat conducts every ordinary pit part. Outside a round each
    // stem is still on its own authored grid, including the Warden's 100 BPM.
    const nextPitLine = () => nextPhraseBoundary(ctx.currentTime, gridOrigin, STEM_BPM.C, 1);
    const pitBarAt = at => Math.round((at - gridOrigin) / PIT_BAR_S);
    const pad = [];
    function releasePad(at) {
      for (const release of pad) release(at);
      pad.length = 0;
    }

    let playingBar = -1;
    let playingRound = null;
    function playPitStep(round, t) {
      const bar = Math.floor(totalSteps / 16);
      const beat = seq.step % 16;
      if (playingBar !== bar) {
        playingBar = bar;
        playingRound = round;
        if (bar < round.fillBar) seq.layers = host._pitLayersForBar(round, bar);
      }
      if (bar === playingRound.fillBar) {
        if (beat % 2 === 0) host._playKick(ctx, t, parentGain, 0.20);
        if (beat === 12) host._playClap(ctx, t, parentGain, 0.11);
      } else if (bar > playingRound.fillBar) {
        if (playingRound !== round || pad.length) return;
        for (const semis of playingRound.chord.tones) {
          host._playNote(ctx, semitoneHz(110, semis), PIT_BAR_S, 0.05, 'triangle', sidechainPump, null, t,
            { detune: 6, attack: 0.16, release: 0.18, sustain: pad });
        }
      } else {
        for (const part of STEM_KEYS) {
          if (!host.rt._pitRow.weights[part]) continue;
          const voice = host.rt.stems[part];
          host[stemSequencerName(part)](ctx, t, seq.step, seq, sixteenthS, beatS,
            voice.sidechainPump, voice.delay, host.rt.stemGains[part]);
        }
      }
    }

    // A slam, clear, card or chain can arrive after the scheduler has looked
    // across a bar line. Keep only that future slice replaceable. Notes already
    // sounding (including their releases and delay sends) are never stopped.
    const starts = [];
    let pendingAt = -1;
    let pendingStep = 0;
    function queueNotes() {
      const round = host.rt?._pitRow?.phase === 'round' && host.rt._pitRound;
      if (round && key !== 'C') return;
      const now = ctx.currentTime;
      const line = nextPitLine();
      advanceGridTo(now);
      while (seq.nextNoteTime < now + SCHEDULE_AHEAD_S) {
        const t = Math.max(now, seq.nextNoteTime);
        if (t >= line && line > now) {
          if (pendingAt !== line) {
            pendingAt = line;
            pendingStep = totalSteps;
            starts.length = 0;
          }
          upcomingStarts = starts;
        }
        try {
          if (round) {
            if (t >= round.startAt || playingBar === Math.floor(totalSteps / 16)) {
              playPitStep(round, t);
            }
          } else {
            seq.layers = FULL_BAND;
            const sequencer = stemSequencerName(key);
            if (sequencer && typeof host[sequencer] === 'function') {
              host[sequencer](ctx, t, seq.step, seq, sixteenthS, beatS, sidechainPump, delay, parentGain);
            }
          }
        } finally {
          upcomingStarts = null;
        }
        seek(totalSteps + 1);
      }
    }

    function requeueDownbeat() {
      if (pendingAt <= ctx.currentTime || seq.destroyed) return;
      for (const source of starts) source.stop(ctx.currentTime);
      starts.length = 0;
      seek(pendingStep);
      pendingAt = -1;
      playingBar = -1;
      if (seq.active) queueNotes();
    }

    function syncRound(round) {
      const line = nextPitLine();
      if (round?.cleared && !round.chord) {
        round.fillBar = pitBarAt(line);
        round.chord = scoreChordForBar(host.rt._scoreIdentity, 'combat', Math.max(0, round.fillBar - 1));
        if (round.startAt != null) requeueDownbeat();
      }
      if (round && round.startAt == null) {
        round.startAt = line;
        releasePad(line);
        for (const part of STEM_KEYS) host.rt.stems[part]?.requeueDownbeat();
      } else if (!round) {
        releasePad(ctx.currentTime);
        playingRound = null;
        playingBar = -1;
        requeueDownbeat();
      } else if (!round.cleared && pendingAt > ctx.currentTime && seq.layers) {
        const layers = host._pitLayersForBar(round, pitBarAt(pendingAt));
        if (layers.harmony !== seq.layers.harmony || layers.lead !== seq.layers.lead) requeueDownbeat();
      }
    }

    function scheduleNotes() {
      seq.timerId = 0;
      if (!seq.active || seq.destroyed) return;
      queueNotes();
      seq.timerId = setTimeout(scheduleNotes, SCHEDULE_TICK_MS);
    }

    scheduleNotes();

    const stemObj = {
      nodes, lp, delay, delayFb, sidechainPump,
      syncRound, requeueDownbeat,
      nextPitBar: () => pitBarAt(nextPitLine()),
      pauseScheduler() {
        if (seq.destroyed || !seq.active) return;
        seq.active = false;
        if (seq.timerId) clearTimeout(seq.timerId);
        seq.timerId = 0;
      },
      // THE EAR: the next bar (or fraction/multiple of bars) on this stem's own grid.
      nextBoundary(bars = 1) {
        return nextPhraseBoundary(ctx.currentTime, gridOrigin, BPM, bars);
      },
      get schedulerActive() { return seq.active && !seq.destroyed; },
      get step() { return seq.step; },
      get macroBar() { return seq.macroBar; },
      get nextNoteTime() { return seq.nextNoteTime; },
      resumeScheduler() {
        if (seq.destroyed || seq.active) return;
        seq.active = true;
        advanceGridTo(ctx.currentTime + 0.1);
        scheduleNotes();
      },
      stop() {
        if (seq.destroyed) return;
        releasePad(ctx.currentTime);
        seq.destroyed = true;
        seq.active = false;
        if (seq.timerId) clearTimeout(seq.timerId);
        seq.timerId = 0;
        const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
        const stopAt = now + STEM_STOP_FADE_S;
        let ramped = false;
        if (parentGain && parentGain.gain) {
          const pg = parentGain.gain;
          try {
            if (typeof pg.cancelScheduledValues === 'function') pg.cancelScheduledValues(now);
            if (typeof pg.setValueAtTime === 'function' && typeof pg.linearRampToValueAtTime === 'function') {
              pg.setValueAtTime(Number.isFinite(pg.value) ? pg.value : 1, now);
              pg.linearRampToValueAtTime(0, stopAt);
              ramped = true;
            } else {
              pg.value = 0;
            }
          } catch (_) {
            try { pg.value = 0; } catch (__) {}
          }
        }
        const disconnectAll = () => {
          for (const n of nodes) { try { n.disconnect(); } catch (_) {} }
          if (delay) { try { delay.disconnect(); } catch (_) {} }
          if (delayFb) { try { delayFb.disconnect(); } catch (_) {} }
          try { delayLp.disconnect(); } catch (_) {}
          if (sidechainPump) { try { sidechainPump.disconnect(); } catch (_) {} }
          try { lp.disconnect(); } catch (_) {}
        };
        if (ramped && filterLfo && typeof filterLfo.stop === 'function') {
          filterLfo.onended = disconnectAll;
          try {
            for (const n of nodes) { if (n !== filterLfo) { try { n.stop(stopAt); } catch (_) {} } }
            filterLfo.stop(stopAt);
          } catch (_) {
            for (const n of nodes) { try { n.stop(); } catch (_) {} }
            disconnectAll();
          }
        } else {
          for (const n of nodes) { try { n.stop(); } catch (_) {} }
          disconnectAll();
        }
      },
    };
    return stemObj;
  }

  // ---- Calm (Exploration): Progressive House (deadmau5 / Strobe / Faxing Berlin feel) ----
  // Slowly evolving 8-bar extended chords in Am9/Cmaj9, 4-on-the-floor kick with sidechain pumping,
  // rolling 16th pluck arpeggio through space delay, and 4-phase macro evolution.
  function seqCalm(host, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    const layers = seq.layers || FULL_BAND;
    const N = (n, o) => host._musicNoteFreq(n, o);

    // 8-bar extended progression in A minor / C major
    const chords = [
      // 0: Am9
      { root: N('A', 1), bass: N('A', 2), tones: [N('A', 2), N('E', 3), N('G', 3), N('B', 3), N('C', 4), N('E', 4)] },
      // 1: Fmaj9
      { root: N('F', 1), bass: N('F', 2), tones: [N('F', 2), N('C', 3), N('E', 3), N('G', 3), N('A', 3), N('C', 4)] },
      // 2: Cmaj9
      { root: N('C', 1), bass: N('C', 2), tones: [N('C', 2), N('G', 2), N('B', 2), N('D', 3), N('E', 3), N('G', 3)] },
      // 3: Gsus4 / Em7
      { root: N('G', 1), bass: N('G', 2), tones: [N('G', 2), N('D', 3), N('F', 3), N('A', 3), N('B', 3), N('D', 4)] },
      // 4: Dm9
      { root: N('D', 1), bass: N('D', 2), tones: [N('D', 2), N('A', 2), N('C', 3), N('E', 3), N('F', 3), N('A', 3)] },
      // 5: G7sus4
      { root: N('G', 1), bass: N('G', 2), tones: [N('G', 2), N('D', 3), N('F', 3), N('C', 4), N('D', 4), N('G', 4)] },
      // 6: Cmaj7
      { root: N('C', 1), bass: N('C', 2), tones: [N('C', 2), N('G', 2), N('B', 2), N('E', 3), N('G', 3), N('C', 4)] },
      // 7: Em7
      { root: N('E', 1), bass: N('E', 2), tones: [N('E', 2), N('B', 2), N('D', 3), N('G', 3), N('B', 3), N('E', 4)] },
    ];

    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const totalBar = (seq.macroBar || 0) * 4 + bar;
    const chord = chords[totalBar % chords.length];

    // Macro evolution: 4 distinct evolving phases (each lasting 8 bars)
    // Phase 0: Ambient intro / floating space (pads + sub pulse + space plucks, no kick)
    // Phase 1: Arp rise & rhythm building (16th plucks + shakers + rolling sub)
    // Phase 2: Full Drop & Groove (4-on-the-floor kick + sidechain pump + rolling bass + open hat + clap)
    // Phase 3: Climax (Filter wide open + uplifting Travel Motif hook + high sparkle)
    const macroPhase = Math.floor(totalBar / 8) % 4;

    // ---- 1. DRUMS & SIDECHAIN PUMPING ----
    const isQuarterBeat = beat % 4 === 0;
    if (isQuarterBeat) {
      if (macroPhase >= 2 || (macroPhase === 1 && bar % 2 === 1)) {
        // 4-on-the-floor punchy kick
        host._playKick(ctx, t, parentBus, 0.16 * layers.pulse);
        // Sidechain ducking on the harmonic/bass bus
        sidechainPump.gain.cancelScheduledValues(t);
        sidechainPump.gain.setValueAtTime(0.20, t);
        sidechainPump.gain.exponentialRampToValueAtTime(1.0, t + beatS * 0.72);
      } else if (beat === 0) {
        // Phase 0 / early Phase 1: gentle sub kick on bar downbeat
        host._playKick(ctx, t, parentBus, 0.08 * layers.pulse);
      }
    }

    // Off-beat open hi-hat on the "&" of the beat (steps 2, 6, 10, 14)
    if (macroPhase >= 2 && beat % 4 === 2) {
      host._playHiHat(ctx, t, parentBus, 0.045 * layers.pulse, true);
    }

    // 16th-note shaker / closed hats (steps 1, 3, 5, 7, 9, 11, 13, 15)
    if (macroPhase >= 1 && beat % 2 === 1) {
      host._playHiHat(ctx, t, parentBus, 0.02 * layers.pulse, false);
    }

    // Backbeat clap on beats 4 and 12
    if (macroPhase >= 2 && (beat === 4 || beat === 12)) {
      host._playClap(ctx, t, parentBus, 0.08 * layers.pulse);
    }

    // ---- 2. ROLLING BASSLINE ----
    if (macroPhase >= 2) {
      // Rolling progressive bass on off-beat 16ths (steps 2, 5, 8, 10, 14)
      if (beat === 2 || beat === 5 || beat === 8 || beat === 10 || beat === 14) {
        host._playBass(ctx, chord.bass, sixteenth * 1.8, 0.11 * layers.bass, t, sidechainPump, 'sawtooth');
      }
    } else {
      // Ambient sub pulse on bar downbeat
      if (beat === 0) {
        host._playBass(ctx, chord.root, beatS * 3.6, 0.08 * layers.bass, t, sidechainPump, 'sine');
      }
    }

    // ---- 3. WARM PAD CHORDS ----
    if (beat === 0) {
      // Sustained lush pad chord tones with gentle chorus detune
      host._playNote(ctx, chord.tones[1], beatS * 3.9, 0.055 * layers.harmony, 'triangle', sidechainPump, delayNode, t, { detune: 8, attack: 0.16, release: 0.4 });
      host._playNote(ctx, chord.tones[3], beatS * 3.9, 0.045 * layers.harmony, 'sine', sidechainPump, delayNode, t, { detune: 6, attack: 0.16, release: 0.4 });
      host._playNote(ctx, chord.tones[4], beatS * 3.9, 0.038 * layers.harmony, 'triangle', sidechainPump, delayNode, t, { detune: 9, attack: 0.2, release: 0.4 });
    }

    // ---- 4. PROGRESSIVE PLUCK ARPEGGIO ----
    // 16th-note arpeggiator cycling through chord tones (deadmau5 Strobe style)
    const arpPattern = [0, 2, 4, 3, 1, 3, 4, 2, 1, 4, 3, 2, 0, 3, 4, 1];
    const arpTone = chord.tones[arpPattern[beat] % chord.tones.length];

    // Priority to Travel Motif hook on designated bars (bar % 4 === 0)
    let motifPlayed = false;
    if (totalBar % 4 === 0) {
      motifPlayed = host._playThemeMotif(TRAVEL_MOTIF, ctx, t, totalBar, beat, sixteenth, sidechainPump, delayNode, 0.15 * layers.lead, 'triangle');
    }

    if (!motifPlayed) {
      if (macroPhase >= 1) {
        // Pluck runs continuously on 16ths through space delay
        host._playNote(ctx, arpTone, sixteenth * 1.5, 0.05 * layers.lead, 'triangle', sidechainPump, delayNode, t, {
          detune: 7,
          pluckFilter: true,
          delayGain: 0.38,
        });
      } else if (beat % 4 === 2) {
        // Phase 0: sparse, gentle delay plucks on off-beats
        host._playNote(ctx, arpTone, sixteenth * 2.0, 0.035 * layers.lead, 'sine', sidechainPump, delayNode, t, {
          detune: 5,
          delayGain: 0.42,
        });
      }
    }

    // High sparkling octave accent on off-beats
    if (macroPhase === 3 && (beat === 2 || beat === 10)) {
      host._playNote(ctx, chord.tones[chord.tones.length - 1] * 2, sixteenth * 1.8, 0.03 * layers.lead, 'sine', sidechainPump, delayNode, t, {
        detune: 4,
        delayGain: 0.45,
      });
    }
  }

  // ---- Tense (Wanted / Threat approaching): Dark Progressive / Minimal Techno ----
  // Minor key urgency, dark Phrygian chord substitutions, driving syncopated 16th bass,
  // ticking percussive clock, and the Wanted motif (A Bb A E).
  function seqTense(host, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    const layers = seq.layers || FULL_BAND;
    const N = (n, o) => host._musicNoteFreq(n, o);

    // Dark Phrygian progression: Am9 -> Dm9 -> Bbmaj7 -> E7(b9)
    const chords = [
      { root: N('A', 1), bass: N('A', 2), tones: [N('A', 2), N('C', 3), N('E', 3), N('G', 3), N('B', 3)] },
      { root: N('D', 1), bass: N('D', 2), tones: [N('D', 2), N('F', 2), N('A', 2), N('C', 3), N('F', 3)] },
      { root: N('Bb', 1), bass: N('Bb', 2), tones: [N('Bb', 2), N('D', 3), N('F', 3), N('A', 3), N('D', 4)] },
      { root: N('E', 1), bass: N('E', 2), tones: [N('E', 2), N('G#', 2), N('B', 2), N('D', 3), N('F', 3)] },
    ];

    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const totalBar = (seq.macroBar || 0) * 4 + bar;
    const chord = chords[totalBar % chords.length];

    // Driving kick on beats 0, 4, 8, 12
    if (beat % 4 === 0) {
      host._playKick(ctx, t, parentBus, 0.17 * layers.pulse);
      sidechainPump.gain.cancelScheduledValues(t);
      sidechainPump.gain.setValueAtTime(0.22, t);
      sidechainPump.gain.exponentialRampToValueAtTime(1.0, t + beatS * 0.70);
    }

    // Ticking hi-hat on every 16th (clock ticking tension)
    if (beat % 2 === 1) {
      host._playHiHat(ctx, t, parentBus, (beat % 4 === 2 ? 0.04 : 0.02) * layers.pulse, beat % 4 === 2);
    }

    // Syncopated dark bassline (steps 0, 3, 6, 8, 11, 14)
    if (beat === 0 || beat === 3 || beat === 6 || beat === 8 || beat === 11 || beat === 14) {
      host._playBass(ctx, chord.bass, sixteenth * 1.6, 0.12 * layers.bass, t, sidechainPump, 'sawtooth');
    }

    // Wanted motif hook on designated bars. THE EAR: a chase rides this stem too, but the law's
    // mark is for the law — an unwanted pilot under a hunter hears the tension, not the warrant.
    const chase = !!(host.rt && host.rt._themeMatrix && host.rt._themeMatrix.pursuit);
    const motifPlayed = !chase && host._playThemeMotif(WANTED_MOTIF, ctx, t, totalBar, beat, sixteenth, sidechainPump, delayNode, 0.15 * layers.lead, 'sawtooth');

    // Dissonant tension pad cluster
    if (beat === 0) {
      host._playNote(ctx, chord.tones[1], beatS * 3.8, 0.045 * layers.harmony, 'sawtooth', sidechainPump, delayNode, t, { detune: 9, attack: 0.1, release: 0.3 });
      host._playNote(ctx, chord.tones[2], beatS * 3.8, 0.038 * layers.harmony, 'sawtooth', sidechainPump, delayNode, t, { detune: -9, attack: 0.1, release: 0.3 });
    }

    // Urgent synth plucks on offbeats
    if (!motifPlayed && (beat === 2 || beat === 7 || beat === 10 || beat === 15)) {
      host._playNote(ctx, chord.tones[3] * 2, sixteenth * 1.5, 0.05 * layers.lead, 'triangle', sidechainPump, delayNode, t, {
        detune: 7,
        pluckFilter: true,
        delayGain: 0.35,
      });
    }
  }

  // ---- Combat: French House / Electro (Daft Punk / Justice / Alive 2007 feel) ----
  // Driving 4-on-the-floor kick, heavy sidechain pump, chunky octave electro-saw bass,
  // off-beat supersaw stabs, crisp backbeat clap, and aggressive Combat motif (A E A C).
  function seqCombat(host, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    const layers = seq.layers || FULL_BAND;
    const N = (n, o) => host._musicNoteFreq(n, o);

    // High-energy progression: Am -> F -> Dm -> E
    const chords = [
      { root: N('A', 1), bass: N('A', 2), oct: N('A', 3), stab: [N('A', 3), N('C', 4), N('E', 4)] },
      { root: N('F', 1), bass: N('F', 2), oct: N('F', 3), stab: [N('F', 3), N('A', 3), N('C', 4)] },
      { root: N('D', 1), bass: N('D', 2), oct: N('D', 3), stab: [N('D', 3), N('F', 3), N('A', 3)] },
      { root: N('E', 1), bass: N('E', 2), oct: N('E', 3), stab: [N('E', 3), N('G#', 3), N('B', 3)] },
    ];

    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const totalBar = (seq.macroBar || 0) * 4 + bar;
    const chord = chords[totalBar % chords.length];

    // Heavy four-on-the-floor kick
    if (beat % 4 === 0) {
      host._playKick(ctx, t, parentBus, 0.20 * layers.pulse);
      sidechainPump.gain.cancelScheduledValues(t);
      sidechainPump.gain.setValueAtTime(0.15, t);
      sidechainPump.gain.exponentialRampToValueAtTime(1.0, t + beatS * 0.65);
    }

    // Driving off-beat open hi-hat + 16th ticks
    if (beat % 4 === 2) {
      host._playHiHat(ctx, t, parentBus, 0.055 * layers.pulse, true);
    } else if (beat % 2 === 1) {
      host._playHiHat(ctx, t, parentBus, 0.03 * layers.pulse, false);
    }

    // Snappy backbeat clap on beats 4 and 12
    if (beat === 4 || beat === 12) {
      host._playClap(ctx, t, parentBus, 0.11 * layers.pulse);
    }

    // Chunky octave electro bassline running on 16ths
    const bassTone = (beat % 2 === 0) ? chord.bass : chord.oct;
    host._playBass(ctx, bassTone, sixteenth * 1.4, ((beat % 4 === 0) ? 0.07 : 0.12) * layers.bass, t, sidechainPump, 'sawtooth');

    // Combat motif hook on bar 0
    const motifPlayed = host._playThemeMotif(COMBAT_MOTIF, ctx, t, totalBar, beat, sixteenth, sidechainPump, null, 0.16 * layers.lead, 'sawtooth');

    // Off-beat supersaw stabs on steps 2, 6, 10, 14
    if (!motifPlayed && (beat === 2 || beat === 6 || beat === 10 || beat === 14)) {
      host._playNote(ctx, chord.stab[0], sixteenth * 1.8, 0.08 * layers.harmony, 'sawtooth', sidechainPump, delayNode, t, { detune: 10, attack: 0.01, release: 0.08 });
      host._playNote(ctx, chord.stab[1], sixteenth * 1.8, 0.07 * layers.harmony, 'square', sidechainPump, delayNode, t, { detune: 8, attack: 0.01, release: 0.08 });
      host._playNote(ctx, chord.stab[2], sixteenth * 1.8, 0.07 * layers.harmony, 'sawtooth', sidechainPump, delayNode, t, { detune: -10, attack: 0.01, release: 0.08 });
    }
  }

  // ---- Docked: Warm Deep House / Ambient Lounge (Daft Punk / deadmau5 chill feel) ----
  // Safe harbor after space: warm Rhodes-like electric piano chords, gentle shaker,
  // soft muted kick, space delay bell chimes, and the Station motif (C E G B).
  function seqDocked(host, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    const layers = seq.layers || FULL_BAND;
    const N = (n, o) => host._musicNoteFreq(n, o);

    // Warm, lush jazz-house progression: Cmaj9 -> Am9 -> Fmaj7 -> G13
    const chords = [
      { root: N('C', 1), bass: N('C', 2), tones: [N('C', 3), N('E', 3), N('G', 3), N('B', 3), N('D', 4)] },
      { root: N('A', 1), bass: N('A', 2), tones: [N('A', 2), N('C', 3), N('E', 3), N('G', 3), N('B', 3)] },
      { root: N('F', 1), bass: N('F', 2), tones: [N('F', 2), N('A', 2), N('C', 3), N('E', 3), N('A', 3)] },
      { root: N('G', 1), bass: N('G', 2), tones: [N('G', 2), N('B', 2), N('F', 3), N('A', 3), N('E', 4)] },
    ];

    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const totalBar = (seq.macroBar || 0) * 4 + bar;
    const chord = chords[totalBar % chords.length];

    // Soft muted kick on beats 0 & 8 (half-note laid back pulse)
    if (beat === 0 || beat === 8) {
      host._playKick(ctx, t, parentBus, 0.11 * layers.pulse);
      sidechainPump.gain.cancelScheduledValues(t);
      sidechainPump.gain.setValueAtTime(0.35, t);
      sidechainPump.gain.exponentialRampToValueAtTime(1.0, t + beatS * 0.85);
    }

    // Soft shaker on off-beats
    if (beat % 2 === 1) {
      host._playHiHat(ctx, t, parentBus, 0.018 * layers.pulse, false);
    }

    // Warm sub bass on beats 0 and 8
    if (beat === 0 || beat === 8) {
      host._playBass(ctx, chord.root, beatS * 3.5, 0.08 * layers.bass, t, sidechainPump, 'sine');
    }

    // Warm electric piano chord tones refreshed every bar
    if (beat === 0) {
      host._playNote(ctx, chord.tones[1], beatS * 3.8, 0.05 * layers.harmony, 'sine', sidechainPump, delayNode, t, { detune: 5, attack: 0.1, release: 0.4 });
      host._playNote(ctx, chord.tones[2], beatS * 3.8, 0.04 * layers.harmony, 'triangle', sidechainPump, delayNode, t, { detune: 7, attack: 0.1, release: 0.4 });
      host._playNote(ctx, chord.tones[3], beatS * 3.8, 0.035 * layers.harmony, 'sine', sidechainPump, delayNode, t, { detune: -5, attack: 0.1, release: 0.4 });
    }

    // Station motif hook
    const motifPlayed = host._playThemeMotif(STATION_MOTIF, ctx, t, totalBar, beat, sixteenth, sidechainPump, delayNode, 0.13 * layers.lead, 'sine');

    // Delicate bell chime plucks through space delay
    const bellPattern = [null, null, 2, null, null, null, 3, null, null, 1, null, null, null, null, null, 4];
    const bellIdx = bellPattern[beat];
    if (!motifPlayed && bellIdx != null) {
      host._playNote(ctx, chord.tones[bellIdx % chord.tones.length] * 2, sixteenth * 3.5, 0.045 * layers.lead, 'sine', sidechainPump, delayNode, t, {
        detune: 4,
        pluckFilter: true,
        delayGain: 0.45,
      });
    }
  }

  // ---- Boss: the Warden's walk (X4 P0) ----
  // A different piece, not the combat loop louder: 100 BPM against the fight's 130, half-time
  // weight, a two-bar A-minor / D-minor phrase with real rests, and the choir/brass/strings
  // weight `stem_e.layers` advertises. The boss fader fed a silent gain node before this method
  // existed, so a boss fight got quieter and lost the combat lead.
  function seqBoss(host, ctx, t, step, seq, sixteenth, beatS, sidechainPump, delayNode, parentBus) {
    const layers = seq.layers || FULL_BAND;
    const N = (n, o) => host._musicNoteFreq(n, o);

    // Two-bar harmonic floor: Am, then Dm. Slow enough that one chord is a place, not a bar.
    const chords = [
      { root: N('A', 1), bass: N('A', 2), choir: [N('A', 2), N('E', 3), N('A', 3)] },
      { root: N('D', 1), bass: N('D', 2), choir: [N('D', 3), N('A', 3), N('D', 4)] },
    ];
    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const totalBar = (seq.macroBar || 0) * 4 + bar;
    const chord = chords[Math.floor(totalBar / 2) % chords.length];

    // Drums: one weight per bar, a shallow duck so the choir keeps its body.
    if (beat === 0 || beat === 8) {
      host._playKick(ctx, t, parentBus, 0.22 * layers.pulse);
      sidechainPump.gain.cancelScheduledValues(t);
      sidechainPump.gain.setValueAtTime(0.55, t);
      sidechainPump.gain.exponentialRampToValueAtTime(1.0, t + beatS * 1.1);
    }
    if (beat === 4 || beat === 12) host._playHiHat(ctx, t, parentBus, 0.018 * layers.pulse, false);

    // Bass: a long low root, twice a bar and never a rolling 16th line.
    if (beat === 0 || beat === 10) {
      host._playBass(ctx, chord.bass, beatS * 2.6, 0.14 * layers.bass, t, sidechainPump, 'sawtooth');
    }

    // Choir: the layer the fight does not have. Slow attack, close voicing, well under the lead.
    if (beat === 0) {
      for (let i = 0; i < chord.choir.length; i++) {
        host._playNote(ctx, chord.choir[i], beatS * 3.4, (0.055 - i * 0.008) * layers.harmony, 'triangle', sidechainPump, delayNode, t, {
          detune: 6, attack: 0.35, release: 0.6,
        });
      }
    }

    // Brass: the answer on the second half of the bar. Short and filtered, never a siren.
    if (beat === 12) {
      host._playNote(ctx, chord.choir[1], sixteenth * 3, 0.08 * layers.lead, 'sawtooth', sidechainPump, null, t, {
        detune: 9, attack: 0.02, release: 0.12, pluckFilter: true,
      });
      host._playNote(ctx, chord.choir[2], sixteenth * 3, 0.06 * layers.lead, 'square', sidechainPump, null, t, {
        detune: 7, attack: 0.02, release: 0.12, pluckFilter: true,
      });
    }

    // Strings: a low pedal under every other bar.
    if (beat === 0 && totalBar % 2 === 0) {
      host._playNote(ctx, chord.root, beatS * 7.4, 0.045 * layers.harmony, 'sine', sidechainPump, null, t, {
        detune: 4, attack: 0.5, release: 0.8,
      });
    }

    // The Warden motif (A D A F#) on its own two-bar phrase. The rests are in the written steps.
    host._playThemeMotif(BOSS_MOTIF, ctx, t, totalBar, beat, sixteenth, sidechainPump, delayNode, 0.2 * layers.lead, 'sawtooth');
  }

  return Object.freeze({
    buildMusic, pauseMusicSchedulers, resumeMusicSchedulers, stopMusicSchedulers,
    landMusicState, setMusicState, syncPitScore, applyStemTargets, idleQuietStems,
    noteFreq, musicNoteFreq, playThemeMotif, playNote, playKick, playHiHat, playClap, playBass,
    buildStemVoices, seqCalm, seqTense, seqCombat, seqDocked, seqBoss,
  });
}
