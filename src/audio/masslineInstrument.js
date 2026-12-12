// PQ-158.02 — the Massline as an instrument.
//
// Pure presentation resolver. Tension maps to pitch, strain maps to grit, and each named event
// (attach, strain, reel, release, break, bridle) resolves to its own recipe and caption. Audio
// never writes sim state; callers pass the live tether snapshot in.
//
// Release is a taut let-go. Break is a cable failure. They must not share a recipe.

import {
  LINE_CREAK_LOOP,
  LINE_RELEASE_TWANG,
  readLineReleaseSpeed,
  resolveLineCreakLoop,
  resolveLineReleaseTwang,
} from './massAwareSound.js';

export {
  LINE_CREAK_LOOP,
  LINE_RELEASE_TWANG,
  readLineReleaseSpeed,
  resolveLineCreakLoop,
  resolveLineReleaseTwang,
};

export const MASSLINE_INSTRUMENT_SEED = 15802;

export const MASSLINE_INSTRUMENT_EVENTS = Object.freeze([
  'attach', 'strain', 'reel', 'release', 'break', 'bridle',
]);

export const MASSLINE_CAPTIONS = Object.freeze({
  attach: "Line's on.",
  strain: "Easy — she's straining.",
  reel: 'Reeling in.',
  release: "Line's away.",
  break: "Line's gone.",
  bridle: 'Two lines singing.',
});

export const MASSLINE_RECIPES = Object.freeze({
  attach: 'sfx.tetherLatch',
  strain: 'sfx_tether_strain_creak',
  reel: 'sfx_massline_reel_whine',
  release: 'sfx_massline_release',
  break: 'sfx.tetherSnap',
  bridle: 'sfx_massline_bridle_chord',
});

// Existing tether-hum law (audioSystem._updateTetherHum): keep the numbers, own them here so
// pitch/grit have one writer.
export const MASSLINE_HUM_BASE_HZ = 90;
export const MASSLINE_HUM_STRAIN_HZ = 220;
export const MASSLINE_PITCH_RATE_MIN = 0.82;
export const MASSLINE_PITCH_RATE_SPAN = 0.70;
export const MASSLINE_REEL_COOLDOWN_TICKS = 12;

// fh2-mix-heavy-tow-attach — mass AT ATTACH only (never later strain): a heavy capture's
// latch lands lower and fuller than a fighter's, before any creak begins. Same 200-mass
// scale as the FB-079 tow lift; sqrt so a light hull still moves audibly off the bare line.
// Missing/non-positive mass is exactly the bare line (rate 1, gain 0.78). The heavy caption
// keeps the distinction legible with sound off / reduced motion, where pitch alone is gone.
export const MASSLINE_ATTACH_FULL_MASS = 200;
export const MASSLINE_ATTACH_RATE_DROP = 0.3;
export const MASSLINE_ATTACH_GAIN_LIFT = 0.2;
export const MASSLINE_ATTACH_BARE_GAIN = 0.78;
export const MASSLINE_ATTACH_HEAVY_HEAVINESS = 0.6;
export const MASSLINE_ATTACH_HEAVY_CAPTION = 'Heavy line on.';

// fh2-mix-reel-complete-click — a finished reel seats with the existing hitch latch click
// (the charge-plant / hitch family, never a generic confirm) once the reel whine has
// fallen silent. Arming is the live reel stream itself: reel-in steps (after < before)
// accumulate travel; a pay-out step disarms. A break, cut or lost target clears the bout
// in audioSystem and keeps its own voice — it never borrows this click. The travel floor
// keeps a momentary tap on the winch from seating; silence is measured in sim ticks
// against the whine's own 12-tick cadence.
export const MASSLINE_REEL_COMPLETE = Object.freeze({
  event: 'reelComplete',
  recipeId: 'sfx_hitch_latch',
  caption: 'Line seated.',
  gain: 0.66,
  rate: 1,
});
export const MASSLINE_REEL_SEAT_MIN_TRAVEL_WU = 30;
export const MASSLINE_REEL_SEAT_SILENCE_TICKS = 18;

/** One live tether:reel step folded into the seat bout. Pure: reel-in arms and
 * accumulates, pay-out disarms, a zero/unknown step leaves the bout untouched. */
export function resolveReelSeatStep(bout, before, after) {
  const b = Number(before);
  const a = Number(after);
  if (!Number.isFinite(b) || !Number.isFinite(a)) {
    return Object.freeze({ armed: !!(bout && bout.armed), travelWU: Math.max(0, Number(bout && bout.travelWU) || 0) });
  }
  const delta = b - a;
  if (delta > 0) {
    return Object.freeze({ armed: true, travelWU: Math.round(((Number(bout && bout.travelWU) || 0) + delta) * 1000) / 1000 });
  }
  if (delta < 0) return Object.freeze({ armed: false, travelWU: 0 });
  return Object.freeze({ armed: !!(bout && bout.armed), travelWU: Math.max(0, Number(bout && bout.travelWU) || 0) });
}

/** The completion verdict, pure. Fires only for an armed bout with real travel, a silent
 * gap past the whine cadence, and a line that is still alive — a dead line (lineActive
 * false) is a break/cut/lost target, whose own voice already spoke. */
export function resolveReelCompleteClick(input = {}) {
  if (input.armed !== true || input.lineActive === false) return null;
  const travel = Number(input.travelWU);
  if (!Number.isFinite(travel) || travel < MASSLINE_REEL_SEAT_MIN_TRAVEL_WU) return null;
  const gap = Number(input.nowTick) - Number(input.lastReelTick);
  if (!Number.isFinite(gap) || gap < MASSLINE_REEL_SEAT_SILENCE_TICKS) return null;
  return Object.freeze({
    ...MASSLINE_REEL_COMPLETE,
    schema: 'spaceface.masslineReelComplete.v1',
    play: true,
    travelWU: Math.round(travel * 1000) / 1000,
    silenceTicks: Math.round(gap),
  });
}

/** Towed mass carried on an attach input/payload, or null when absent (bare line). Pure. */
export function readAttachTowMass(input) {
  const payload = input && input.payload;
  const candidates = [
    input && input.towMass, input && input.towedMass, input && input.targetMass,
    payload && payload.towMass, payload && payload.towedMass, payload && payload.targetMass,
    payload && payload.mass,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/** Attach latch voice for a towed mass. Bare (null) keeps the authored latch exactly. */
export function masslineAttachVoice(towMass) {
  const mass = Number.isFinite(towMass) && towMass > 0 ? towMass : null;
  if (mass == null) {
    return Object.freeze({
      towMass: null, heaviness: 0, rate: 1, gain: MASSLINE_ATTACH_BARE_GAIN,
      heavy: false, caption: MASSLINE_CAPTIONS.attach,
    });
  }
  const heaviness = Math.round(Math.sqrt(clamp(mass / MASSLINE_ATTACH_FULL_MASS, 0, 1)) * 1000) / 1000;
  const heavy = heaviness >= MASSLINE_ATTACH_HEAVY_HEAVINESS;
  return Object.freeze({
    towMass: mass,
    heaviness,
    rate: Math.round((1 - MASSLINE_ATTACH_RATE_DROP * heaviness) * 1000) / 1000,
    gain: Math.round(Math.min(0.98, MASSLINE_ATTACH_BARE_GAIN + MASSLINE_ATTACH_GAIN_LIFT * heaviness) * 1000) / 1000,
    heavy,
    caption: heavy ? MASSLINE_ATTACH_HEAVY_CAPTION : MASSLINE_CAPTIONS.attach,
  });
}

// CV-THROW — the ear learns the cut. Everywhere else this instrument maps energy to pitch
// (tension→rate, strain→grit); a release's *grade* is the energy the cut kept, so the snap
// climbs the same ladder: a razor rings highest and brightest, a merely-good cut lands flat.
// Messy/unclassified releases never reach this table — the owned snap speaks for them.
export const MASSLINE_RELEASE_GRADE_RATE = Object.freeze({ razor: 1.45, clean: 1.18, good: 0.94 });
export const MASSLINE_RELEASE_GRADE_GAIN = Object.freeze({ razor: 0.85, clean: 0.78, good: 0.7 });
function releaseGradeRate(klass) {
  const r = MASSLINE_RELEASE_GRADE_RATE[klass];
  return Number.isFinite(r) ? r : MASSLINE_RELEASE_GRADE_RATE.good;
}
function releaseGradeGain(klass) {
  const g = MASSLINE_RELEASE_GRADE_GAIN[klass];
  return Number.isFinite(g) ? g : MASSLINE_RELEASE_GRADE_GAIN.good;
}

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function eventName(input) {
  const raw = input && (input.event || input.kind || input.id);
  const id = String(raw || '').toLowerCase();
  if (MASSLINE_RECIPES[id]) return id;
  if (id.includes('bridle') || id.includes('twin_bridle')) return 'bridle';
  if (id.includes('reel')) return 'reel';
  if (id.includes('release')) return 'release';
  if (id.includes('break') || id.includes('snap') || id.includes('broken')) return 'break';
  if (id.includes('strain') || id.includes('near_break') || id.includes('nearbreak')) return 'strain';
  if (id.includes('attach') || id.includes('latch')) return 'attach';
  return null;
}

function isBridleHead(input) {
  const payload = input && input.payload;
  const head = String(
    (input && (input.headId || input.attachmentDefId || input.defId))
    || (payload && (payload.headId || payload.attachmentDefId || payload.defId || payload.masslineHeadId))
    || '',
  ).toLowerCase();
  return head.includes('bridle') || head.includes('twin_bridle');
}

function classificationOf(input) {
  const payload = input && input.payload;
  return String((input && input.classification) || (payload && payload.classification) || '').toLowerCase();
}

/**
 * Tension (0..1) → playback rate. One octave-ish of climb across a loaded line.
 * Pure. Seed 15802.
 */
export function masslinePitchRate(tension) {
  return MASSLINE_PITCH_RATE_MIN + clamp(tension, 0, 1) * MASSLINE_PITCH_RATE_SPAN;
}

/**
 * Strain (0..1.25) → grit 0..1. The existing overload oscillator opens at 0.72; grit is the
 * continuous version of that edge.
 */
export function masslineGrit(strain) {
  return clamp(strain, 0, 1);
}

/** Continuous hum frequency for a live line. Same numbers the bed already used. */
export function masslineHumHz(strain) {
  return MASSLINE_HUM_BASE_HZ + clamp(strain, 0, 1.25) * MASSLINE_HUM_STRAIN_HZ;
}

// F2 — the rope sings: ONE continuous voice while the line is taut, pitch and loudness following
// the published tether.load (which already folds strain into the phase floors, so a taut capture
// reads as working even before strain climbs). Slack reads quiet and low; release silences within
// a tick. The tone ducks under weapons and quiets under reduced motion — it is information, so
// reduced motion never silences it. NPC tethers never enter: the caller passes only the player's.
export const TETHER_TONE_SILENCE = 0.0001;
export const TETHER_TONE_GAIN_BASE = 0.006;
export const TETHER_TONE_GAIN_SPAN = 0.13;
export const TETHER_TONE_MOTION_REDUCE = 0.55; // quieter under reduced motion — never silent
export const TETHER_TONE_ATTACK_S = 0.05;      // the bed's existing clickless engage ramp
export const TETHER_TONE_RELEASE_S = 1 / 60;   // silence returns within a tick of release
export const TETHER_TONE_TAUT_PHASES = Object.freeze(['capture', 'loaded', 'overload']);

/**
 * The published line read both hum backends share: playing while attached, load =
 * the strain-folded mirror value lifted by the tow's own mass (FB-079) so a heavy tow
 * creaks even before strain climbs. An attached slack line may whisper, but cannot carry
 * the tow's mass until taut. A missing or non-finite mass is exactly the bare-line read. One
 * writer so the legacy hum and the Elementary rope voice cannot drift apart.
 */
export function resolveTetherLineLoad(tether, towMass) {
  const phase = String((tether && tether.phase) || '');
  const playing = !!(tether && (tether.active === true || TETHER_TONE_TAUT_PHASES.includes(phase)));
  const raw = playing
    ? (Number.isFinite(tether.load) ? tether.load : Number(tether.strain) || 0)
    : 0;
  const tow = Number.isFinite(towMass) ? towMass
    : Number(tether && (tether.towMass != null ? tether.towMass : tether.towedMass));
  const taut = playing && TETHER_TONE_TAUT_PHASES.includes(phase);
  const towLift = taut && Number.isFinite(tow) && tow > 0 ? clamp(tow / 200, 0.2, 1) : 0;
  return { playing, load: Math.max(clamp(raw, 0, 1.25), towLift) };
}

export function resolveTetherTone(input = {}) {
  const tether = input.tether || null;
  const { playing, load } = resolveTetherLineLoad(tether, input.towMass);
  const motionScale = input.motionReduce ? TETHER_TONE_MOTION_REDUCE : 1;
  const duck = Number.isFinite(input.duck) ? clamp(input.duck, 0, 1) : 1;
  return Object.freeze({
    schema: 'spaceface.tetherTone.v1',
    playing,
    hz: Math.round((MASSLINE_HUM_BASE_HZ + load * MASSLINE_HUM_STRAIN_HZ) * 100) / 100,
    gain: playing
      ? Math.round((TETHER_TONE_GAIN_BASE + Math.pow(Math.min(load, 1), 1.25) * TETHER_TONE_GAIN_SPAN)
        * motionScale * duck * 1e6) / 1e6
      : TETHER_TONE_SILENCE,
    rampS: playing ? TETHER_TONE_ATTACK_S : TETHER_TONE_RELEASE_S,
  });
}

function reelDelta(input) {
  const payload = input && input.payload;
  const before = Number((input && input.before) != null ? input.before : payload && payload.before);
  const after = Number((input && input.after) != null ? input.after : payload && payload.after);
  if (Number.isFinite(before) && Number.isFinite(after)) return Math.abs(after - before);
  const speed = Number((input && input.reelSpeed) != null ? input.reelSpeed : payload && payload.reelSpeed);
  return Number.isFinite(speed) ? Math.abs(speed) : 0;
}

/**
 * Resolve a Massline presentation event to recipe, pitch, grit, and a caption that names it.
 * All six events play here. Messy release stays on the 158.06 snap so the two leaves do not
 * double. Juice cues for attach/strain/break skip playback when this voice fires.
 */
export function resolveMasslineInstrument(input = {}) {
  let event = eventName(input);
  if (!event && isBridleHead(input)) event = 'bridle';
  if (!event) return null;

  // A twin-bridle attach is still an attach for the latch, plus a bridle chord the caller can
  // request separately by event: 'bridle'.
  const tension = Number.isFinite(input.tension)
    ? input.tension
    : Number.isFinite(input.load) ? input.load : 0;
  const strain = Number.isFinite(input.strain) ? input.strain : tension;
  const klass = classificationOf(input);
  const messyRelease = event === 'release' && (!klass || klass === 'messy');
  const releaseSpeed = event === 'release'
    ? (readLineReleaseSpeed(input) ?? readLineReleaseSpeed(input && input.payload))
    : null;
  const releaseTwang = event === 'release' && releaseSpeed != null
    ? resolveLineReleaseTwang({ releaseSpeed })
    : null;
  const releaseGain = releaseTwang
    ? Math.round(clamp(
      releaseTwang.gain * (releaseGradeGain(klass) / MASSLINE_RELEASE_GRADE_GAIN.clean),
      0.24,
      0.96,
    ) * 1000) / 1000
    : releaseGradeGain(klass);

  const recipeId = MASSLINE_RECIPES[event];
  // Attach alone reads the towed mass captured this tick; every other event (strain, reel,
  // release, break) keeps its authored voice untouched by heaviness.
  const attachVoice = event === 'attach' ? masslineAttachVoice(readAttachTowMass(input)) : null;
  const caption = attachVoice ? attachVoice.caption : MASSLINE_CAPTIONS[event];
  const rate = event === 'strain' || event === 'reel'
    ? masslinePitchRate(event === 'reel' ? Math.min(1, reelDelta(input) * 4 + tension) : tension)
    : event === 'release' ? releaseGradeRate(klass)
      : event === 'break' ? 0.92
        : event === 'bridle' ? 1.0
          : attachVoice ? attachVoice.rate : 1.0;
  const grit = event === 'strain' || event === 'reel' ? masslineGrit(strain) : event === 'break' ? 0.85 : 0;
  const owned = messyRelease;
  const audible = true;

  return Object.freeze({
    schema: 'spaceface.masslineInstrument.v1',
    event,
    recipeId,
    caption,
    rate: Math.round(rate * 1000) / 1000,
    grit: Math.round(grit * 1000) / 1000,
    humHz: Math.round(masslineHumHz(strain) * 100) / 100,
    gain: event === 'break' ? 0.92
      : event === 'release' ? releaseGain
        : event === 'reel' ? 0.42 + grit * 0.28
          : event === 'bridle' ? 0.7
            : event === 'strain' ? 0.55 + grit * 0.3
              : attachVoice ? attachVoice.gain : 0.78,
    ...(attachVoice ? { towMass: attachVoice.towMass, attachHeaviness: attachVoice.heaviness } : {}),
    ...(releaseSpeed != null ? { releaseSpeed } : {}),
    critical: event === 'break' || event === 'strain' || event === 'bridle',
    warning: event === 'break' || event === 'strain',
    distinctFrom: event === 'release' ? 'break' : event === 'break' ? 'release' : null,
    playbackOwnedByExisting: owned,
    play: audible && !owned,
    seed: MASSLINE_INSTRUMENT_SEED,
  });
}

export function masslineInstrumentCaption(event) {
  return MASSLINE_CAPTIONS[event] || null;
}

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
  const tension = strain != null && load != null
    ? clamp((strain + load) / 2, 0, 1)
    : strain != null ? clamp(strain, 0, 1)
      : load != null ? clamp(load, 0, 1)
        : 0.5;
  return Object.freeze({
    schema: 'spaceface.masslineThrowWhoosh.v1',
    tension: Math.round(tension * 1000) / 1000,
    gain: Math.round((THROW_WHOOSH.minGain + (THROW_WHOOSH.maxGain - THROW_WHOOSH.minGain) * tension) * 1000) / 1000,
    rate: Math.round((THROW_WHOOSH.minRate + (THROW_WHOOSH.maxRate - THROW_WHOOSH.minRate) * tension) * 1000) / 1000,
    seed: MASSLINE_INSTRUMENT_SEED,
  });
}

export function masslineEventsAreDistinct() {
  const recipes = MASSLINE_INSTRUMENT_EVENTS.map((event) => MASSLINE_RECIPES[event]);
  const captions = MASSLINE_INSTRUMENT_EVENTS.map((event) => MASSLINE_CAPTIONS[event]);
  return {
    recipes: new Set(recipes).size === recipes.length,
    captions: new Set(captions).size === captions.length,
    releaseVsBreak: MASSLINE_RECIPES.release !== MASSLINE_RECIPES.break
      && MASSLINE_CAPTIONS.release !== MASSLINE_CAPTIONS.break,
  };
}
