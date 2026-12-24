// THE EAR — score director. One presentation-only reader of the music inputs the audio host
// already resolves (docked / wanted / threat / sector / faction / swarm chain), turned into the
// musical decision: which phase of the player's story this is (arrival, travel, work, threat,
// fight, aftermath, dock, departure), how hard the music should push, when the next phrase
// boundary lands, and what key/mode/colour the current place and faction put on the harmony.
// It owns no AudioContext and never writes sim state; wall/audio time comes from the caller.

export const SCORE_DIRECTOR_SCHEMA = 'spaceface.scoreDirector.v1';

export const ARRIVAL_S = 12;
export const DEPARTURE_S = 8;
export const AFTERMATH_S = 16;
export const FIGHT_THREAT = 0.6;
export const THREAT_ENTER = 0.3;
export const THREAT_EXIT = 0.18;
export const INTENSITY_ATTACK_S = 0.6;
export const INTENSITY_RELEASE_S = 3.2;
// A non-fight phase change must hold this long before it lands, so a single stale read (a theme
// refresh without the threat context) cannot drop a fight into its aftermath for one tick.
export const PHASE_DEBOUNCE_S = 0.3;

export const MODES = Object.freeze({
  ionian: Object.freeze([0, 2, 4, 5, 7, 9, 11]),
  dorian: Object.freeze([0, 2, 3, 5, 7, 9, 10]),
  phrygian: Object.freeze([0, 1, 3, 5, 7, 8, 10]),
  lydian: Object.freeze([0, 2, 4, 6, 7, 9, 11]),
  mixolydian: Object.freeze([0, 2, 4, 5, 7, 9, 10]),
  aeolian: Object.freeze([0, 2, 3, 5, 7, 8, 10]),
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

export function semitoneHz(baseHz, semis) {
  return baseHz * Math.pow(2, semis / 12);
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
    threatLatched: false, aftermathArmed: false, t0: 0, pendingPhase: null, pendingSince: 0, frame: null, transitions: 0,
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
    if (mem.t == null) mem.t0 = now;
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
    if (phase !== prevPhase) {
      mem.transitions += 1;
      mem.phaseSince = now;
      mem.phase = phase;
    }
    const aftermathT = phase === 'aftermath' ? clamp01((now - mem.lastFightAt) / aftermathS) : 0;
    const phaseSpan = phase === 'arrival' ? arrivalS : phase === 'departure' ? departureS : phase === 'aftermath' ? aftermathS : 4;
    const phaseT = clamp01((now - mem.phaseSince) / phaseSpan);
    const target = phaseTarget(phase, input, aftermathT, mem.peak);
    const tc = target > mem.intensity ? INTENSITY_ATTACK_S : INTENSITY_RELEASE_S;
    mem.intensity = dt > 0 ? mem.intensity + (target - mem.intensity) * (1 - Math.exp(-dt / tc)) : target;
    // The phase of a live boss still reads "fight" for the room, the ducking and the aftermath clock.
    const boss = input.bossActive === true && phase === 'fight';
    mem.frame = Object.freeze({
      schema: SCORE_DIRECTOR_SCHEMA,
      phase,
      boss,
      previousPhase: prevPhase,
      changed: phase !== prevPhase,
      since: mem.phaseSince,
      phaseT,
      intensity: mem.intensity,
      target,
      room: phaseRoomMix(phase, mem.intensity, phase === 'aftermath' ? aftermathT : phaseT, input.workPresence),
      identity: identityRow,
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
      mem.aftermathArmed = false; mem.t0 = 0;
      mem.pendingPhase = null; mem.pendingSince = 0; mem.intensity = 0.2; mem.frame = null; mem.transitions = 0; },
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
// THE MUSIC'S ONE DUCK. The audio host owns the context, the buses and the frame, and hands itself in
// as `host`.
// ---------------------------------------------------------------------------

export const STATE_HOLD_S = 1.5;       // hysteresis
const MUSIC_DUCK_FLOOR = 0.25;
const MUSIC_DUCK_RELEASE_S = 0.15;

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
