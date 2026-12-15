// PQ-158.04 — directed synthetic voice for the bark corpus.
//
// Fourteen faction registers + the mechanic. No recorded actors. Speech params, radio processing,
// and caption text are pure functions of (faction, situation, line). Sim RNG is never read.
// Agents run scripts/generate-bark-voice.mjs to emit representative WAVs.

import { BARKS, BARK_EVENT_SITUATIONS, BARK_FACTIONS, BARK_SITUATIONS, TRAFFIC_RADIO_SITUATIONS } from '../data/barks.js';
import { SAMPLE_MANIFEST, SAMPLE_LOUDNESS_GAIN } from './sampleLibrary.js';
import { detectPitchHz, decodePcmWav } from './themeCompose.js';

export const BARK_VOICE_SEED = 15804;
// Authored count follows the BARKS table. PULSE-08 tops every core cell to >=12
// (14 factions x 8 situations + the former dead fill tails, live since D254).
// Distress is event-only and is not in this count.
// The pin exists so unauthored corpus drift fails loudly.
export const BARK_CORPUS_TARGET = 1399;

export const BARK_RECIPE_ID = 'sfx_bark_radio';

/** Named-contact bark registers ride the faction pipeline without joining the corpus. */
export const CONTACT_MAERA_ID = 'contact_maera_vols';

function hash32(text) {
  const s = String(text || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

function register(id, label, spec) {
  return Object.freeze({
    id,
    label,
    sampleId: spec.sampleId,
    f0: spec.f0,
    pitch: spec.pitch,
    rate: spec.rate,
    filterHz: spec.filterHz,
    q: spec.q,
    noise: spec.noise,
    bandpassLo: spec.bandpassLo,
    bandpassHi: spec.bandpassHi,
    drive: spec.drive,
    formants: Object.freeze(spec.formants.slice()),
  });
}

// Fourteen registers a stranger can tell apart blind: pitch, cadence, filter, and grit.
export const FACTION_VOICE_REGISTERS = Object.freeze({
  faction_scn: register('faction_scn', 'Concord', {
    sampleId: 'bark_scn', f0: 110, pitch: 0.88, rate: 0.94,
    filterHz: 1200, q: 2.2, noise: 0.10, bandpassLo: 420, bandpassHi: 2600, drive: 0.18,
    formants: [700, 1220, 2600],
  }),
  faction_mts: register('faction_mts', 'Meridian', {
    sampleId: 'bark_mts', f0: 140, pitch: 1.06, rate: 1.04,
    filterHz: 2100, q: 1.1, noise: 0.06, bandpassLo: 380, bandpassHi: 3200, drive: 0.08,
    formants: [480, 1450, 2450],
  }),
  faction_dmc: register('faction_dmc', 'Drift', {
    sampleId: 'bark_dmc', f0: 95, pitch: 0.82, rate: 0.90,
    filterHz: 900, q: 1.4, noise: 0.18, bandpassLo: 280, bandpassHi: 2200, drive: 0.28,
    formants: [550, 1000, 2300],
  }),
  faction_reach: register('faction_reach', 'Reach', {
    sampleId: 'bark_reach', f0: 155, pitch: 1.12, rate: 1.08,
    filterHz: 2400, q: 0.8, noise: 0.14, bandpassLo: 500, bandpassHi: 3400, drive: 0.22,
    formants: [650, 1600, 2800],
  }),
  faction_quiet: register('faction_quiet', 'Quiet', {
    sampleId: 'bark_quiet', f0: 125, pitch: 0.96, rate: 0.78,
    filterHz: 800, q: 3.5, noise: 0.04, bandpassLo: 360, bandpassHi: 1800, drive: 0.06,
    formants: [400, 900, 2100],
  }),
  faction_choir: register('faction_choir', 'Choir', {
    sampleId: 'bark_choir', f0: 170, pitch: 1.18, rate: 0.88,
    filterHz: 1600, q: 4.0, noise: 0.08, bandpassLo: 440, bandpassHi: 3000, drive: 0.12,
    formants: [800, 1400, 2700],
  }),
  faction_free: register('faction_free', 'Frontier', {
    sampleId: 'bark_free', f0: 130, pitch: 1.00, rate: 1.00,
    filterHz: 1700, q: 1.0, noise: 0.09, bandpassLo: 350, bandpassHi: 2800, drive: 0.14,
    formants: [600, 1300, 2500],
  }),
  faction_vael: register('faction_vael', 'Vael', {
    sampleId: 'bark_vael', f0: 80, pitch: 0.74, rate: 0.86,
    filterHz: 600, q: 2.8, noise: 0.05, bandpassLo: 220, bandpassHi: 1600, drive: 0.32,
    formants: [350, 800, 1900],
  }),
  // Deep factions (K1 route). f0 sits ≥5 Hz from every other register so the blind-listen
  // identifier (tolerance <2.5 Hz) can never cross-name two houses.
  faction_archive: register('faction_archive', 'Archive', {
    // Monastic librarian: low, slow, dry — a voice that files you while it talks.
    sampleId: 'bark_archive', f0: 102, pitch: 0.85, rate: 0.82,
    filterHz: 1000, q: 2.6, noise: 0.03, bandpassLo: 320, bandpassHi: 2000, drive: 0.05,
    formants: [500, 1100, 2350],
  }),
  faction_fulfillment: register('faction_fulfillment', 'Fulfillment', {
    // Administrative automaton: cleanest faction signal in the set, clipped and fast, zero grit.
    sampleId: 'bark_fulfillment', f0: 147, pitch: 1.02, rate: 1.14,
    filterHz: 2200, q: 0.7, noise: 0.02, bandpassLo: 480, bandpassHi: 3200, drive: 0.04,
    formants: [620, 1380, 2600],
  }),
  faction_pitborn: register('faction_pitborn', 'Pitborn', {
    // Yard scrapper: rough and loud — highest noise+drive of the talkative houses.
    sampleId: 'bark_pitborn', f0: 117, pitch: 0.96, rate: 1.06,
    filterHz: 1400, q: 1.3, noise: 0.22, bandpassLo: 300, bandpassHi: 2500, drive: 0.30,
    formants: [560, 1250, 2400],
  }),
  faction_understory: register('faction_understory', 'Understory', {
    // Saprophyte keeper: breathy sub-register, slowest cadence, sounds like it grows.
    sampleId: 'bark_understory', f0: 88, pitch: 0.80, rate: 0.72,
    filterHz: 700, q: 3.2, noise: 0.13, bandpassLo: 240, bandpassHi: 1700, drive: 0.10,
    formants: [380, 850, 1950],
  }),
  faction_verge_layers: register('faction_verge_layers', 'Verge-Layer', {
    // Gate-auditor: highest fundamental, resonant and deliberate — the ancient instrument.
    sampleId: 'bark_verge', f0: 182, pitch: 1.26, rate: 0.80,
    filterHz: 2600, q: 4.5, noise: 0.05, bandpassLo: 540, bandpassHi: 3600, drive: 0.15,
    formants: [900, 1550, 2900],
  }),
  faction_helix: register('faction_helix', 'Helix', {
    // Tariff clerk: clipped and clean, between Reach and the Choir so the fine has its own pitch.
    sampleId: 'bark_helix', f0: 163, pitch: 1.10, rate: 0.98,
    filterHz: 1900, q: 1.2, noise: 0.03, bandpassLo: 460, bandpassHi: 3100, drive: 0.05,
    formants: [640, 1500, 2750],
  }),
});

export const MECHANIC_VOICE_REGISTER = register('mechanic', 'Mechanic', {
  sampleId: 'bark_mechanic', f0: 105, pitch: 0.90, rate: 0.98,
  filterHz: 1100, q: 1.6, noise: 0.16, bandpassLo: 300, bandpassHi: 2400, drive: 0.2,
  formants: [580, 1150, 2400],
});

// The instructor: the first-hour tutorial voice. Low, clean, unhurried — a dispatcher register a
// stranger can tell apart on the full signature from the faction registers and the mechanic (least
// noise and drive in the set; the bandpass sits high enough to stay soft over the comms bed — its
// f0 sits inside the blind-identification tolerance of pitborn's, so pitch alone does not separate).
export const INSTRUCTOR_VOICE_REGISTER = register('instructor', 'Instructor', {
  sampleId: 'bark_instructor', f0: 118, pitch: 0.92, rate: 0.96,
  filterHz: 1500, q: 0.9, noise: 0.01, bandpassLo: 340, bandpassHi: 2700, drive: 0.04,
  formants: [520, 1180, 2450],
});

// The Hull Ghost: Captain Maera Vols, a tired DMC hull captain heard on the player's own radio
// (build-map row 424). Her room is one step darker than the Drift house she flew for: same low
// fundamental and formant bed, slower cadence, cleaner radio grit — the bandpass sits where a
// yard-channel handset lives. Reuses the manifest-backed bark_dmc sample body.
export const MAERA_VOICE_REGISTER = register('contact_maera_vols', 'Captain Maera Vols', {
  sampleId: 'bark_dmc', f0: 95, pitch: 0.82, rate: 0.82,
  filterHz: 900, q: 1.4, noise: 0.10, bandpassLo: 280, bandpassHi: 2200, drive: 0.12,
  formants: [550, 1000, 2300],
});

// Representative instructor lines. The register WAV body is rendered from the first; every tutorial
// line rides it through rate/pitch shaping, exactly like the faction registers.
export const INSTRUCTOR_LINES = Object.freeze([
  'Papers say one weight. Your scale says another.',
  'The Kestrel is armed: fire the Pulse Laser S, then let the heat clear.',
]);

export const MECHANIC_LINES = Object.freeze([
  'Graze on the hull. Soft enough the paint still argues.',
  'Hard scar on the hull. That is a real hit.',
  'Heavy scar on the hull. Do not call it weather.',
  'Crushing scar on the hull. The frame kept it.',
  'Yard patched the hull. The weld is still proud.',
  'Heat is on this hull. The law already filed the rap.',
  'The ship ledger already has a fact on this hull.',
  'Clean plate. Nothing on this hull to file.',
]);

export function resolveVoiceRegister(factionId, mechanic = false) {
  if (mechanic || factionId === 'mechanic') return MECHANIC_VOICE_REGISTER;
  if (factionId === CONTACT_MAERA_ID) return MAERA_VOICE_REGISTER;
  // hasOwn, not truthiness: 'toString'/'constructor' would resolve an Object.prototype member.
  return Object.hasOwn(FACTION_VOICE_REGISTERS, factionId)
    ? FACTION_VOICE_REGISTERS[factionId]
    : FACTION_VOICE_REGISTERS.faction_free;
}

// Calm traffic radio speaks in role, so each role-hail situation rides its own existing
// parameter set instead of the speaker faction's `scan` register: hauler/miner are the
// working crew (Drift shift voice), the courier is the quick clipped dispatcher voice, and
// the patrol is the official Concord register. The speaker's factionId still reports through
// (house identity/theme), only the voice body is the role's.
export const TRAFFIC_RADIO_VOICE_REGISTERS = Object.freeze({
  'hauler-hail': 'faction_dmc',
  'miner-hail': 'faction_dmc',
  'courier-hail': 'faction_fulfillment',
  'patrol-hail': 'faction_scn',
});

function durationS(line, rate) {
  const words = String(line || '').trim().split(/\s+/).filter(Boolean).length;
  const seconds = 0.28 + words * 0.22 * (1 / Math.max(0.5, rate));
  return Math.round(Math.min(4.8, Math.max(0.45, seconds)) * 1000) / 1000;
}

/**
 * Directed speech params for one line. Deterministic: same inputs always yield the same object.
 * Caption text is the line itself so subtitles never drift from the voice.
 */
export function resolveBarkVoice(input = {}) {
  const mechanic = !!(input.mechanic || input.kind === 'mechanic' || input.factionId === 'mechanic');
  // The Hull Ghost is a named contact, not a faction (no BARK_FACTIONS entry, no theme sting).
  const maera = !mechanic && input.factionId === CONTACT_MAERA_ID;
  let factionId = 'faction_free';
  if (mechanic) factionId = 'mechanic';
  else if (maera) factionId = CONTACT_MAERA_ID;
  else if (input.factionId && Object.hasOwn(FACTION_VOICE_REGISTERS, input.factionId)) factionId = input.factionId;
  const situation = mechanic
    ? 'berth'
    : (BARK_SITUATIONS.includes(input.situation) || BARK_EVENT_SITUATIONS.includes(input.situation)
      || TRAFFIC_RADIO_SITUATIONS.includes(input.situation)
      ? input.situation : 'scan');
  const line = typeof input.line === 'string' && input.line.trim()
    ? input.line.trim()
    : (mechanic ? MECHANIC_LINES[0] : ((BARKS[factionId] && BARKS[factionId][situation] && BARKS[factionId][situation][0]) || '...'));
  const roleRegisterId = !mechanic && Object.hasOwn(TRAFFIC_RADIO_VOICE_REGISTERS, situation)
    ? TRAFFIC_RADIO_VOICE_REGISTERS[situation] : null;
  const register = resolveVoiceRegister(roleRegisterId || factionId, mechanic);
  const h = hash32(`${factionId}|${situation}|${line}`);
  const jitter = ((h % 17) - 8) / 400; // ±0.02, hashed, not Math.random
  const pitch = Math.round((register.pitch + jitter) * 1000) / 1000;
  // RC-38: ±3% per-line rate walk — two lines from one faction never pace identically.
  const rate = Math.round((register.rate + ((h >>> 8) % 13 - 6) / 200) * 1000) / 1000;
  // Identity pitch is the register fundamental. Pitch/rate shape cadence and the synth layer;
  // multiplying f0 by pitch made Vael (59 Hz) inaudible to the stranger and to radio HP.
  const f0 = register.f0;
  return Object.freeze({
    schema: 'spaceface.barkVoice.v1',
    seed: BARK_VOICE_SEED,
    // A named voice reports no faction: the audio consumer must not start a house theme sting
    // or swap the standing house colour (Maera instructor precedent; the mechanic is likewise
    // one voice, not a faction crowd).
    factionId: (maera || mechanic) ? null : factionId,
    situation,
    mechanic,
    registerId: register.id,
    registerLabel: register.label,
    sampleId: register.sampleId,
    recipeId: BARK_RECIPE_ID,
    caption: line,
    line,
    speech: Object.freeze({
      f0,
      pitch,
      rate,
      filterHz: register.filterHz,
      q: register.q,
      formants: register.formants,
      durationS: durationS(line, rate),
    }),
    radio: Object.freeze({
      bandpassLo: register.bandpassLo,
      bandpassHi: register.bandpassHi,
      noise: register.noise,
      drive: register.drive,
    }),
    gain: maera ? 0.66 : (mechanic ? 0.72 : 0.8),
    assertive: situation === 'attack' || situation === 'warn' || situation === 'demand-cargo',
    hash: h,
  });
}

// inf-radio-distance — the band carries the distance. The comms consumer pans a hail by bearing
// and keeps its gain flat on purpose ("radio carries the distance, not the volume"), but every
// hail rendered through its register's one fixed radio band, so a hauler alongside and a patrol
// at the edge of scanner range sounded equally close. Three honest bands now: near keeps the
// register byte-for-byte; mid narrows the passband and lifts the carrier hiss; far narrows it
// further, hisses harder and drives the carrier a touch — the register (who is talking) always
// survives, only the channel (how far away) changes. Pure; the bucket count keeps the PCM
// cache bounded.
export const RADIO_MID_WU = 1800;
export const RADIO_FAR_WU = 3600;
const RADIO_BANDS = Object.freeze({
  near: Object.freeze({ squeeze: 0, noiseMul: 1, drivePlus: 0 }),
  mid: Object.freeze({ squeeze: 0.15, noiseMul: 1.6, drivePlus: 0.04 }),
  far: Object.freeze({ squeeze: 0.3, noiseMul: 2.4, drivePlus: 0.08 }),
});

/** The radio band a speaker at `distanceWu` rides. Non-finite distance reads near (no lie). */
export function radioBandForDistance(distanceWu) {
  const d = Number(distanceWu);
  if (!Number.isFinite(d) || d < RADIO_MID_WU) return 'near';
  return d < RADIO_FAR_WU ? 'mid' : 'far';
}

/**
 * A resolved bark re-cut onto the band its distance earns. Near returns the same object; a named
 * contact (factionId null — the instructor, the Hull Ghost) and the mechanic's shop speech are
 * intimate voices and never ride a far carrier.
 */
export function withRadioBand(resolved, distanceWu) {
  if (!resolved || !resolved.radio || resolved.mechanic || resolved.factionId == null) return resolved;
  const band = radioBandForDistance(distanceWu);
  if (band === 'near') return resolved;
  const shape = RADIO_BANDS[band];
  const lo = Number(resolved.radio.bandpassLo) || 300;
  const hi = Number(resolved.radio.bandpassHi) || 3000;
  const span = Math.max(0, hi - lo);
  const radio = Object.freeze({
    bandpassLo: Math.round(lo + span * shape.squeeze * 0.5),
    bandpassHi: Math.round(hi - span * shape.squeeze * 0.5),
    noise: Math.min(0.5, Math.round((Number(resolved.radio.noise) || 0) * shape.noiseMul * 1000) / 1000),
    drive: Math.min(0.6, Math.round(((Number(resolved.radio.drive) || 0) + shape.drivePlus) * 1000) / 1000),
  });
  return Object.freeze({ ...resolved, radio, radioBand: band });
}

/**
 * Directed speech params for the first-hour instructor. Deterministic, hashed jitter like the
 * faction voices; no faction theme sting, no situation ladder — the instructor has one job.
 */
export function resolveInstructorVoice(line) {
  const text = typeof line === 'string' && line.trim() ? line.trim() : INSTRUCTOR_LINES[0];
  const register = INSTRUCTOR_VOICE_REGISTER;
  const h = hash32(`instructor|briefing|${text}`);
  const jitter = ((h % 17) - 8) / 400; // ±0.02, hashed, not Math.random
  const pitch = Math.round((register.pitch + jitter) * 1000) / 1000;
  const rate = Math.round((register.rate + ((h >>> 8) % 9 - 4) / 500) * 1000) / 1000;
  return Object.freeze({
    schema: 'spaceface.barkVoice.v1',
    seed: BARK_VOICE_SEED,
    factionId: null,
    situation: 'briefing',
    mechanic: false,
    registerId: register.id,
    registerLabel: register.label,
    sampleId: register.sampleId,
    recipeId: BARK_RECIPE_ID,
    caption: text,
    line: text,
    speech: Object.freeze({
      f0: register.f0,
      pitch,
      rate,
      filterHz: register.filterHz,
      q: register.q,
      formants: register.formants,
      durationS: durationS(text, rate),
    }),
    radio: Object.freeze({
      bandpassLo: register.bandpassLo,
      bandpassHi: register.bandpassHi,
      noise: register.noise,
      drive: register.drive,
    }),
    gain: 0.66,
    assertive: false,
    hash: h,
  });
}

export function resolveBarkSampleBinding(sampleId) {
  const entry = sampleId ? SAMPLE_MANIFEST.get(sampleId) : null;
  if (!entry) return null;
  return {
    sampleId,
    file: entry.file,
    tier: entry.tier,
    loop: !!entry.loop,
    share: 0.78,
    gain: SAMPLE_LOUDNESS_GAIN[sampleId] || 1,
    rate: 1,
  };
}

export function countBarkCorpus() {
  let count = 0;
  for (const factionId of BARK_FACTIONS) {
    const pack = BARKS[factionId];
    if (!pack) continue;
    for (const situation of BARK_SITUATIONS) {
      const lines = pack[situation];
      if (Array.isArray(lines)) count += lines.length;
    }
  }
  return count;
}

/**
 * Every bark line through the directed pipeline: speech params + caption, no WAV required.
 * Order is faction × situation × line, stable.
 */
export function enumerateBarkPipeline() {
  const rows = [];
  for (const factionId of BARK_FACTIONS) {
    const pack = BARKS[factionId];
    if (!pack) continue;
    for (const situation of BARK_SITUATIONS) {
      const lines = pack[situation] || [];
      for (let i = 0; i < lines.length; i++) {
        rows.push(resolveBarkVoice({ factionId, situation, line: lines[i] }));
      }
    }
  }
  return rows;
}

export function enumerateMechanicPipeline() {
  return MECHANIC_LINES.map((line) => resolveBarkVoice({ mechanic: true, line }));
}

export function factionRegistersAreDistinct() {
  const sigs = BARK_FACTIONS.map((id) => {
    const r = FACTION_VOICE_REGISTERS[id];
    if (!r) return `missing:${id}`; // a missing register is a distinctness failure, not a TypeError
    // Full signature — the register contract is pitch, cadence, filter, grit AND drive/band:
    // two registers differing only in drive/bandpass would otherwise pass as near-clones.
    return `${r.f0}:${r.pitch}:${r.rate}:${r.filterHz}:${r.q}:${r.noise}:${r.drive}:${r.bandpassLo}:${r.bandpassHi}`;
  });
  if (sigs.some((s) => s.startsWith('missing:'))) return false;
  return new Set(sigs).size === sigs.length;
}

/** Blind listen: name the faction from f0/rate/filter, never from the label.
 *  Faction-register input only — non-faction registers (instructor sits inside pitborn's
 *  tolerance; mechanic/maera share neighborhoods) can misname rather than return null. */
export function identifyRegisterFromSpeech(speech = {}) {
  const f0 = Number(speech.f0);
  const rate = Number(speech.rate);
  const filterHz = Number(speech.filterHz);
  let best = null;
  let bestDist = Infinity;
  for (const factionId of BARK_FACTIONS) {
    const r = FACTION_VOICE_REGISTERS[factionId];
    if (!r) continue;
    const dist = Math.abs(r.f0 - f0) + Math.abs(r.rate - rate) * 40 + Math.abs(r.filterHz - filterHz) / 80;
    if (dist < bestDist) {
      bestDist = dist;
      best = factionId;
    }
  }
  return bestDist < 8 ? best : null;
}

/** Pipeline delivery path: one WAV per corpus row, written by generate-bark-voice.mjs --all.
 *  Four-digit padding keeps lexicographic order = row order now that the corpus exceeds 999. */
export function deliveredBarkWavRelPath(index, registerId) {
  if (!Number.isInteger(index) || index < 0 || index > 9999) {
    throw new Error(`deliveredBarkWavRelPath index must be an integer 0-9999, got ${index}`);
  }
  if (typeof registerId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(registerId)) {
    throw new Error(`deliveredBarkWavRelPath registerId must be a safe filename segment, got ${registerId}`);
  }
  const n = String(index).padStart(4, '0');
  return `assets/audio/voice/line_${n}_${registerId}.wav`;
}

export function enumerateDeliveredBarkWavs() {
  return enumerateBarkPipeline().map((row, index) => Object.freeze({
    index,
    file: deliveredBarkWavRelPath(index, row.registerId),
    factionId: row.factionId,
    registerId: row.registerId,
    caption: row.caption,
  }));
}

export const BARK_UTTERANCE_SECONDS = 1.05;
export const REGISTER_CALLSIGN_SECONDS = 0.7;
// Delivered corpus artifacts are normalized to a fixed length; the player hears each row's
// authored speech.durationS instead (pinned by pq-158-04), so this shapes only the
// byte-verified acceptance corpus.
export const DELIVERED_WAV_SECONDS = 1.4;

class VoiceBiquad {
  constructor(type, f0, q, sr) {
    const w0 = (2 * Math.PI * Math.min(f0, sr * 0.49)) / sr;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    const alpha = sin / (2 * Math.max(0.1, q));
    let b0;
    let b1;
    let b2;
    let a0;
    let a1;
    let a2;
    if (type === 'lp') {
      b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0;
      a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
    } else if (type === 'hp') {
      b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0;
      a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
    } else {
      b0 = alpha; b1 = 0; b2 = -alpha;
      a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = a1 / a0; this.a2 = a2 / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// Unsigned-state mulberry variant: state advances with >>> 0 and seed 0 is kept
// (the canonical core/rng.js mulberry32 maps seed 0 to 1), so bark voices are
// unchanged. Name says how this copy differs.
function mulberry32UnsignedZeroSeed(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Directed synthetic utterance: glottal identity at the register fundamental, formants, radio
 * band, and a dry carrier so a stranger can name the register from the WAV. Hash-seeded noise
 * only. Never reads sim RNG.
 */
export function renderBarkUtterancePcm(resolved, options = {}) {
  // Ceilings: an absurd rate or duration clamps to a sane render rather than RangeErroring on
  // alloc. 384 kHz is the highest rate used in pro audio; 60 s × 384 kHz bounds the buffer.
  const sr = Number.isFinite(options.sampleRate) && options.sampleRate > 0
    ? Math.min(options.sampleRate, 384000)
    : 32000;
  const rawDur = options.seconds == null
    ? (resolved && resolved.speech && resolved.speech.durationS) || BARK_UTTERANCE_SECONDS
    : options.seconds;
  const dur = Math.min(
    Number.isFinite(Number(rawDur)) && Number(rawDur) > 0 ? Number(rawDur) : BARK_UTTERANCE_SECONDS,
    60,
  );
  const n = Math.max(1, Math.round(dur * sr));
  const out = new Float64Array(n);
  if (!resolved || !resolved.speech) return out;
  const f0 = Number(resolved.speech.f0);
  if (!(f0 > 0)) return out;
  const rng = mulberry32UnsignedZeroSeed((resolved.hash || 0) ^ BARK_VOICE_SEED);
  const formants = (resolved.speech.formants || []).map((hz) => new VoiceBiquad('bp', hz, 8, sr));
  const radio = resolved.radio || {};
  const radioLo = new VoiceBiquad('hp', radio.bandpassLo || 300, 0.7, sr);
  const radioHi = new VoiceBiquad('lp', radio.bandpassHi || 2800, 0.7, sr);
  const words = String(resolved.line || '').trim().split(/\s+/).filter(Boolean).length || 1;
  let phase = 0;
  const noiseAmt = Math.min(0.08, Number(radio.noise || 0) * 0.35);
  const drive = Number(radio.drive) || 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.min(1, t / 0.02) * Math.min(1, (dur - t) / 0.08);
    const syllable = 0.84 + 0.16 * Math.abs(Math.sin(Math.PI * words * (t / Math.max(0.05, dur))));
    const carrier = 0.72 * Math.sin(2 * Math.PI * f0 * t) + 0.18 * Math.sin(2 * Math.PI * 2 * f0 * t);
    const buzz = (phase % 1) < 0.12 ? 1 : -0.12;
    phase += f0 / sr;
    let wet = buzz * 0.4;
    for (const f of formants) wet = f.process(wet);
    wet = radioHi.process(radioLo.process(wet));
    if (drive) wet = Math.tanh(wet * (1 + drive * 3));
    wet += (rng() * 2 - 1) * noiseAmt;
    out[i] = env * syllable * (0.46 * carrier + 0.54 * wet);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const norm = peak > 1e-9 ? 0.92 / peak : 0;
  if (norm !== 1) for (let i = 0; i < n; i++) out[i] *= norm;
  return out;
}

/** Isolated pitch callsign: a stranger hears the register's fundamental, no radio hash. */
export function renderRegisterCallsignPcm(register, options = {}) {
  const f0 = Number(register && register.f0);
  const sr = Number.isFinite(options.sampleRate) && options.sampleRate > 0
    ? Math.min(options.sampleRate, 384000)
    : 32000;
  const rawSeconds = options.seconds == null ? REGISTER_CALLSIGN_SECONDS : options.seconds;
  const seconds = Math.min(
    Number.isFinite(Number(rawSeconds)) && Number(rawSeconds) > 0 ? Number(rawSeconds) : REGISTER_CALLSIGN_SECONDS,
    60, // same ceilings as the utterance render
  );
  const n = Math.max(1, Math.round(seconds * sr));
  const pcm = new Float64Array(n);
  if (!(f0 > 0)) return pcm;
  const attack = Math.max(2, Math.round(0.02 * sr));
  const release = Math.max(2, Math.round(0.05 * sr));
  for (let i = 0; i < n; i++) {
    let env = 1;
    if (i < attack) env = i / attack;
    const remain = n - 1 - i;
    if (remain < release) env *= remain / release;
    const t = i / sr;
    pcm[i] = env * 0.78 * Math.sin(2 * Math.PI * f0 * t);
  }
  return pcm;
}

/** Name a faction from unlabeled PCM. Never reads the filename or the register label.
 *  Faction-register input only — non-faction registers (instructor sits inside pitborn's
 *  tolerance; mechanic/maera share neighborhoods) can misname rather than return null. */
export function identifyRegisterFromPcm(pcm, sampleRate = 32000) {
  if (!pcm || typeof pcm.length !== 'number' || pcm.length === 0) return null;
  const f0 = detectPitchHz(
    pcm,
    sampleRate,
    Math.floor(pcm.length * 0.15),
    Math.floor(pcm.length * 0.85),
    { minHz: 70, maxHz: 200 },
  );
  if (!(f0 > 0)) return null;
  let best = null;
  let bestDist = Infinity;
  for (const factionId of BARK_FACTIONS) {
    const r = FACTION_VOICE_REGISTERS[factionId];
    if (!r) continue;
    const dist = Math.abs(r.f0 - f0);
    if (dist < bestDist) {
      bestDist = dist;
      best = factionId;
    }
  }
  return bestDist < 2.5 ? best : null;
}

/** Decode a WAV and name the register. Never reads the filename. */
export function identifyRegisterFromWavBuffer(buf) {
  const decoded = decodePcmWav(buf);
  if (!decoded) return null;
  return identifyRegisterFromPcm(decoded.pcm, decoded.sampleRate);
}

export const BLIND_REGISTER_CLIPS = Object.freeze(
  [...BARK_FACTIONS]
    .sort((a, b) => (FACTION_VOICE_REGISTERS[a]?.f0 ?? -1) - (FACTION_VOICE_REGISTERS[b]?.f0 ?? -1))
    .map((factionId, index) => Object.freeze({
      index,
      file: `assets/audio/voice/blind/clip_${String(index).padStart(2, '0')}.wav`,
      factionId,
    })),
);

