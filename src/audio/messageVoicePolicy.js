// Comms arbitration, cooldowns and priorities for HUD and instructor cues.
import { FIRST_HOUR_AUDIO_SIGNATURES } from '../data/doctrineAudioSignatures.js';

// A critical comms cue owns the ear: the world mix bows for the phrase. The comms bus itself
// is never ducked — the voice must stay on top.
export const COMMS_DUCK = Object.freeze({
  gain: 0.58,
  chatterGain: 0.84, // -1.5 dB: idle radio is over the world, not instead of it
  defaultS: 1.5,
  releasePadS: 0.45,
});

// The first-hour ear-training contract. These five foreground receipts deliberately occupy
// different registers and priority levels. Continuous low-frequency ambience is intentionally not
// part of the contract: the procedural stack stays quiet until a player action earns a cue.
// The policy lives beside the live router so it cannot drift into an unwired design-only table.

const FIRST_HOUR_SIGNATURE_BY_SEMANTIC_ID = Object.freeze(Object.fromEntries(
  Object.values(FIRST_HOUR_AUDIO_SIGNATURES)
    .filter((signature) => signature.semanticId)
    .map((signature) => [signature.semanticId, signature]),
));

export function resolveFirstHourAudioSignature(cueId) {
  return FIRST_HOUR_SIGNATURE_BY_SEMANTIC_ID[String(cueId || '')] || null;
}

export const STUNT_HUSH_GAP_MS = 6000;

const IMMEDIATE_COMMS = new Set(['warn', 'attack', 'demand-cargo', 'distress', 'flee']);

const CHATTER_COMMS = new Set(['scan', 'patrol-greeting', 'taunt', 'reinforce']);

/** FB-082 — razor release and the slingshot apex hush. A clean let-go does not. */
export function admitStuntHush(input = {}) {
  const klass = String(input.classification || '').toLowerCase();
  const apex = input.apex === true || input.cueId === 'massline.slingshotApex';
  const razor = klass === 'razor';
  if (!razor && !apex) return Object.freeze({ play: false, kind: null });
  const now = Number(input.nowMs) || 0;
  const last = Number(input.lastMs);
  if (Number.isFinite(last) && now - last < STUNT_HUSH_GAP_MS) {
    return Object.freeze({ play: false, kind: 'stunt', reason: 'gap' });
  }
  return Object.freeze({ play: true, kind: 'stunt', gapMs: STUNT_HUSH_GAP_MS });
}

// Not urgent, but said to the pilot: a ruling against them, a desk answering for someone they carried in.
const WEIGHTY_COMMS = new Set(['law-step', 'desk']);

/** How far the world bows for a line. Idle radio takes a little; anything said to the pilot takes the ear. */
export function commsDuckGain(verdict, situation) {
  return verdict.immediate || WEIGHTY_COMMS.has(situation) ? COMMS_DUCK.gain : COMMS_DUCK.chatterGain;
}

/** SF-231 — an immediate problem owns the ear. Chatter waits. A context change drops the stale line. */
export function arbitrateCommsLine(input = {}) {
  const situation = String(input.situation || '');
  const importance = Number(input.importance) || 0;
  const immediate = IMMEDIATE_COMMS.has(situation) || importance >= 0.8 || input.mechanic === true;
  const chatter = !immediate && (CHATTER_COMMS.has(situation) || input.chatter === true);
  if (input.lineContext && input.context && input.lineContext !== input.context) {
    return Object.freeze({ play: false, caption: false, reason: 'stale', yield: true, immediate: false });
  }
  if (chatter && (input.immediateHeld === true || input.criticalEar === true)) {
    return Object.freeze({ play: false, caption: false, reason: 'yield', yield: true, immediate: false });
  }
  return Object.freeze({
    play: true,
    caption: true,
    reason: immediate ? 'immediate' : 'line',
    yield: false,
    immediate,
  });
}

/**
 * Shift an interval ladder into the sector key without changing the steps between rungs.
 * `homeHz` is the ladder's written root (A4). Two keys therefore differ; tier N / tier 0 does not.
 */
export function keyedIntervalRate(intervalRate, keyHz, homeHz = 440) {
  const interval = Number.isFinite(intervalRate) && intervalRate > 0 ? intervalRate : 1;
  const home = Number.isFinite(homeHz) && homeHz > 0 ? homeHz : 440;
  const key = Number.isFinite(keyHz) && keyHz > 0 ? keyHz : home;
  return interval * (key / home);
}

/** Radio punctuation timings: key-in click leads the voice, squelch tail follows it. */
export const BARK_PUNCT = Object.freeze({
  keyLeadS: 0.09,
  tailPadS: 0.03,
  keyGain: 0.5,
  tailGain: 0.42,
  popupTailDelayS: 0.12,
});

/**
 * One ear, one voice: chatter waits out the open mic; deep pileups drop rather than lag badly.
 * deferCapS must cover one max-length utterance (a slow register runs ~6.8 s heard plus pads)
 * so a single deferred line always airs; only genuinely stacked hails spill off the channel.
 */
export const BARK_CHATTER = Object.freeze({
  deferCapS: 8.0,
  gapS: 0.18,
});

/** Same instructor line inside this window keys the mic once (a retried beat re-emits the text). */
export const INSTRUCTOR_REPEAT_WINDOW_S = 8;

/** Cold instructor cue waits at most this long for its worker-rendered buffer before the
 *  register sample fallback speaks (worker failure only; the line still starts promptly). */
export const INSTRUCTOR_BUFFER_WAIT_MS = 150;

/** Cold situated bark waits at most this long for its worker-rendered buffer before the
 *  register sample fallback speaks (worker failure only; the line still starts promptly). */
export const BARK_BUFFER_WAIT_MS = 150;

// Moment gates. The stinger swell rings about half a second, so two stinger-class cues inside
// that window would smear into one muddy chord: the boss-down stinger, a round-slam stinger, a
// chain-tier chord and the clear resolve share the 'stinger' family. A cue is dropped while a
// same-or-higher-ranked family member is still ringing; a higher-ranked cue always plays (the
// boss cues rank 4 and win over the generic rank-3 swell). `recordOnly` rows join the
// family without ever being dropped, so the shared stinger other systems fire keeps its rule.
// `cooldownS` is a per-id floor. The tally tick has no row on purpose: it repeats every 0.16 s
// by design and must never be thinned.
export const MOMENT_CUE_GATES = Object.freeze({
  'moment.stinger': Object.freeze({ family: 'stinger', rank: 3, recordOnly: true }),
  'swarm.slamStinger': Object.freeze({ family: 'stinger', rank: 1, cooldownS: 0.5 }),
  'swarm.clearResolve': Object.freeze({ family: 'stinger', rank: 2, cooldownS: 0.5 }),
  'swarm.chainTier': Object.freeze({ family: 'stinger', rank: 1, cooldownS: 0.25 }),
  'swarm.bossIntro': Object.freeze({ family: 'stinger', rank: 4, cooldownS: 0.5 }),
  'swarm.bossDown': Object.freeze({ family: 'stinger', rank: 4, cooldownS: 0.5 }),
  'swarm.slamThud': Object.freeze({ cooldownS: 0.5 }),
  'swarm.chainShatter': Object.freeze({ cooldownS: 0.4 }),
});

export const MOMENT_FAMILY_WINDOW_S = 0.6;

export function momentCueMemory() {
  return { at: Object.create(null), familyAt: Object.create(null), familyRank: Object.create(null) };
}

/** Pure: may this cue play now? A clock that ran backwards (new run, headless reset) is stale, not "recent". */
export function momentCueAllowed(mem, id, rank, nowS) {
  if (!Object.hasOwn(MOMENT_CUE_GATES, id)) return true;
  const gate = MOMENT_CUE_GATES[id];
  if (gate.recordOnly) return true;
  if (gate.cooldownS > 0 && Number.isFinite(mem.at[id])) {
    const since = nowS - mem.at[id];
    if (since >= 0 && since < gate.cooldownS) return false;
  }
  if (gate.family && Number.isFinite(mem.familyAt[gate.family])) {
    const since = nowS - mem.familyAt[gate.family];
    if (since >= 0 && since < MOMENT_FAMILY_WINDOW_S && (mem.familyRank[gate.family] || 0) >= rank) return false;
  }
  return true;
}

export function momentCueRecord(mem, id, rank, nowS) {
  if (!Object.hasOwn(MOMENT_CUE_GATES, id)) return;
  const gate = MOMENT_CUE_GATES[id];
  mem.at[id] = nowS;
  if (gate.family) {
    mem.familyAt[gate.family] = nowS;
    mem.familyRank[gate.family] = rank;
  }
}

// Presentation cue ids whose physical voice the mine takes over while screen `drill` is up. The
// semantic bus keeps emitting them (captions, floaters, `.07`'s board expressions); only the
// flight-mix recipe playback is skipped, so nothing double-hits.
export const MINE_OWNED_PRESENTATION_CUES = Object.freeze(new Set([
  'mining.drill.contact',
  'mining.drill.break',
  'mining.drill.yield',
  'mining.drill.gas_hazard',
  'mining.drill.seismic_pulse',
  'mining.cargo.full',
  'mining.heat.overheated',
  'mining.vent.ready',
  'mining.field.aftermath',
  // Deliberately NOT here: `mining.drill.aborted` and `mining.drill.retry`. Those two bracket the
  // session rather than happen inside it — an abort fires as you leave and a retry as you come
  // back — so they keep the shipped flight-mix recipe that the rest of the game answers with. Add
  // them only if the mine ever grows its own enter/leave stingers.
]));
