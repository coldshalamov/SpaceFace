// Flight-HUD attention contracts (design/HUD_FLIGHT_ATTENTION.md).
// Pure presentation rules used by hud.js, toasts.js, and onboarding. Tests drive these
// functions directly — do not re-implement them in a check.

import { openingQuiet } from '../onboarding/openingQuiet.js';
import { firstUseLine } from '../onboarding/firstUse.js';
import { openingWindowActive, openingInstructionSolo } from '../core/onboardingReadModel.js';
import { validCharonApproachReceipt } from '../world/charonSupplyReadout.js';
import { isVoiceOwnedAlertToast } from '../data/alertVoice.js';
import { getPromptDevice } from './bindings.js';
import { controlPrompt } from './controlPrompts.js';
import { isSwarmGlass, swarmGlassAdmits, swarmCalloutText } from './swarmGlass.js';
import { attentionAdmits, isAdventureFlight, plainCallout, receiptSource } from './attentionGlass.js';
import { playerInHostileFight, PLAYER_FIGHT_DEFAULT_WEAPONS_RANGE } from '../systems/playerFight.js';
import { playerImpulseCharges } from '../systems/powerVerbs.js';
import { counted } from './numberFormat.js';
import { getStage } from './stage.js';
import { injectOrrery } from './orrery/tokens.js';


export const RECEIPT_MAX = 2;
export const HUD_ATTENTION_HULL_HIT_WINDOW_S = 8;
export const HUD_ATTENTION_DEFAULT_WEAPONS_RANGE = PLAYER_FIGHT_DEFAULT_WEAPONS_RANGE;

/**
 * Resolve the single flight HUD attention state (`teach` | `fight` | `calm`).
 *
 * - `fight`: a Swarm round is live, a hostile is engaged or within weapons range, or the
 *   player's hull took damage within the last 8 s.
 * - `teach`: the first two minutes (120 s) of a new Adventure save (when not fighting).
 * - `calm`: everything else.
 */
export function resolveHudAttention(state, { lastPlayerHullHitAt = -Infinity, weaponsRangeWu = null } = {}) {
  if (!state || typeof state !== 'object') return 'calm';
  if (isSwarmGlass(state) || (state.run && state.run.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive' && state.run.phase !== 'ended')) {
    return 'fight';
  }
  const now = Number(state.simTime);
  if (Number.isFinite(now) && Number.isFinite(lastPlayerHullHitAt)
    && now >= lastPlayerHullHitAt && (now - lastPlayerHullHitAt) <= HUD_ATTENTION_HULL_HIT_WINDOW_S) {
    return 'fight';
  }
  if (playerInHostileFight(state, { weaponsRangeWu })) return 'fight';
  if (openingWindowActive(state)) return 'teach';
  return 'calm';
}

// ── HUD quiet (bottom-third calm dim) ────────────────────────────────────────
// `calm` above cannot carry the dim: resolveHudAttention returns 'fight' for a
// whole live Swarm round, so a dim keyed on it would never fire there. Quiet is
// its own definition, keyed on the live vitals actually changing — hull, shield
// and armor on the player entity, the power pool (cap) and boost energy, weapon
// heat, the impulse charges aboard (cargo, via powerVerbs.playerImpulseCharges)
// and their throw cooldown, and the target lock (state.player.targetId). True
// once nothing in that signature has changed for
// HUD_QUIET_AFTER_S seconds, and no hull hit landed inside the same window.
export const HUD_QUIET_AFTER_S = 2.5;

export function createHudQuietTracker() {
  return { sig: null, changedAt: null };
}

function quietInt(value) {
  return Number.isFinite(value) ? Math.round(value) : '';
}

function hudQuietSignature(state) {
  const p = state && state.entities && typeof state.entities.get === 'function' && state.playerId != null
    ? state.entities.get(state.playerId) : null;
  let heatBand = 0;
  const weapons = p && p.data && Array.isArray(p.data.weapons) ? p.data.weapons : null;
  if (weapons) {
    for (const w of weapons) {
      if (!w) continue;
      const max = Number.isFinite(w.heatMax) && w.heatMax > 0 ? w.heatMax : 100;
      const frac = Math.max(0, Math.min(1, (Number(w._heat) || 0) / max));
      heatBand = Math.max(heatBand, Math.floor(frac * 10));
    }
  }
  const lock = state && state.player ? state.player.targetId : null;
  return [
    quietInt(p && p.hull),
    quietInt(p && p.shield),
    quietInt(p && p.armorHp),
    quietInt(p && p.cap),
    quietInt(p && p.boost && p.boost.energy),
    heatBand,
    // Ammo, live: the impulse charges aboard are cargo-owned (powerVerbs reads
    // state.player.cargo.items.cmdty_impulse_charge); a throw also starts the
    // hull's throwCdT cooldown, which wakes the cluster even if stock is unmoved.
    playerImpulseCharges(state),
    quietInt(p && p.data && p.data.impulseCharges && p.data.impulseCharges.throwCdT),
    lock == null ? '' : String(lock),
  ].join('|');
}

/**
 * True when the flight HUD has nothing to say: the quiet signature (see above)
 * is unchanged for HUD_QUIET_AFTER_S and no hull hit landed inside that window.
 * The tracker is the caller's; every call that sees a changed signature
 * re-arms the window. Unknown clocks never read as quiet.
 */
export function resolveHudQuiet(state, tracker, { lastPlayerHullHitAt = -Infinity } = {}) {
  if (!state || !tracker || typeof tracker !== 'object') return false;
  const now = Number(state.simTime);
  if (!Number.isFinite(now)) return false;
  const sig = hudQuietSignature(state);
  if (tracker.sig !== sig || tracker.changedAt == null || now < tracker.changedAt) {
    tracker.sig = sig;
    tracker.changedAt = now;
    return false;
  }
  if (Number.isFinite(lastPlayerHullHitAt) && now >= lastPlayerHullHitAt
    && now - lastPlayerHullHitAt < HUD_QUIET_AFTER_S) {
    return false;
  }
  return now - tracker.changedAt >= HUD_QUIET_AFTER_S;
}

// ── HUD time-stop (Telekinesis bullet time) ───────────────────────────────────
// A clock value is shared by pauses, hit stops and casts. Only a live aiming
// session should light the Telekinesis key. Other pacing stays independent.
export const HUD_TIMESTOP_MAX_TIMESCALE = 0.25;

export function resolveHudTimeStop(state) {
  if (state?.player?.telekinesis?.phase !== 'aim') return false;
  const timeScale = Number(state.timeScale);
  return timeScale > 0 && timeScale <= HUD_TIMESTOP_MAX_TIMESCALE;
}
// ── One voice per moment (design/overhaul/08 §1.2, §4) ───────────────────────────────────────
// The objective line says what is next and the aim tag says the verb; besides those, ONE thing
// speaks. Every surface that can speak on the flight glass is ranked here, once, and the HUD's
// slow pass seats the highest one present: the rest step aside (they keep their place and
// come back when the seat frees). Ranks, highest first:
//   deck    a decision card waiting on the player's choice (rare in a fight; it owns the moment)
//   tell    an enemy is about to do something and the tag says the answer ("FLYBY Break the beam")
//   danger  a timed danger announcement with no world equivalent (SHIELDS DOWN, OUT OF FUEL)
//   speaker a named voice's card (Kessler's line)
//   floor   the banner's ordinary line (a story, tutorial or objective nudge)
//   feed    the receipt cards
// Standing lamps (ttl Infinity, class sf-alert--lamp: WANTED, HULL CRITICAL, MISSILE LOCK, bingo
// fuel, and the other condition lights) are not voices. They stay lit beside whoever holds the
// seat, and they never take the danger seat or hide another surface. A warning tag still outranks
// a timed danger line. The dock prompt is the station's verb tag ("E Dock") and a standing status
// pill (a hazard zone, a gate in range) is a lamp, so neither is one of the voices: they stay up
// beside the speaker, a banner line or a receipt, and step aside only for a tell, a danger line or
// a decision. Sound captions are an accessibility channel and never step aside. Under an open centre dialog the
// world tells step aside too (the dialog owns the screen).
// The right column above the minimap is one seat: a prompt-deck decision card (`deck`) owns it,
// and the contacts roster (`roster`) yields while that card is up, returning when it closes.
// The minimap is not a voice and stays throughout.
export const VOICE_SEAT_ORDER = Object.freeze(['deck', 'tell', 'danger', 'speaker', 'floor', 'feed']);
const VOICE_SEAT_STANDING = Object.freeze(['dock', 'pill']);
const VOICE_SEAT_STANDING_YIELDS = new Set(['deck', 'tell', 'danger']);
const VOICE_SEAT_RIGHT_COLUMN = Object.freeze(['roster']);

/**
 * Seat one voice. `present` maps each VOICE_SEAT_ORDER name (and the standing `dock` / `pill` and
 * the right-column `roster`) to whether that surface is up right now. Returns `{ seat, yields }`:
 * the name holding the seat (or null) and the set of present surface names that must step aside
 * this moment.
 */
export function resolveVoiceSeat(present = {}, { dialogOpen = false } = {}) {
  const yields = new Set();
  let seat = null;
  for (const name of VOICE_SEAT_ORDER) {
    if (!present[name]) continue;
    if (name === 'tell' && dialogOpen) { yields.add(name); continue; }
    if (seat === null) seat = name;
    else yields.add(name);
  }
  if (seat !== null && VOICE_SEAT_STANDING_YIELDS.has(seat)) {
    for (const name of VOICE_SEAT_STANDING) if (present[name]) yields.add(name);
  }
  if (seat === 'deck') {
    for (const name of VOICE_SEAT_RIGHT_COLUMN) if (present[name]) yields.add(name);
  }
  return { seat, yields };
}

/**
 * Which one-voice channel a live alert card occupies.
 * A standing lamp (ttl Infinity, class `sf-alert--lamp`) is never the danger voice: WANTED,
 * HULL CRITICAL, MISSILE LOCK and bingo fuel stay lit beside whoever is speaking. A dock lamp
 * stays the dock verb tag. Only a timed danger line (no lamp class) takes `danger`.
 */
export function alertVoiceChannel(classList) {
  const has = (name) => {
    if (!classList) return false;
    if (typeof classList.contains === 'function') return classList.contains(name);
    return ` ${classList} `.includes(` ${name} `);
  };
  if (has('sf-alert--lamp')) return has('sf-alert--dock') ? 'dock' : 'pill';
  if (has('sf-alert--dock')) return 'dock';
  if (has('sf-alert--danger')) return 'danger';
  if (has('sf-alert--floor')) return 'floor';
  return 'pill';
}

export const VITAL_NUMERIC_LOW = 0.5;
export const SHIP_GLYPH_BOX = Object.freeze({ width: 62, height: 74 });

const TARGET_RECEIPT = /^\s*target\s*:/i;
const LINE_CONTROL_DENIAL = /^\s*line (reel-in|pay-out) blocked:\s*(minimum|maximum) line length reached/i;
const CONTROL_LAUNDRY = /\s+•\s+/;
const BIND_WALL = /\b(thrusts?|steer|mouse aims|lmb fire|left stick flies)\b/i;
const COMBAT_KEEP = /\b(cr|credit|cargo|rep|save|saved|cannot|insufficient|no wingmen|wanted|autopilot)\b/i;
const RADIO_CHATTER = /^["'“‘]|(\b(chatter|radio|hail|routine transponder|incident logged|clause \w+ observed|witness the|the pattern sings|meridian floor:|saw that|caught that|clause satisfied)\b)/i;

export function vitalNumericVisible(frac) {
  const n = Number(frac);
  if (!Number.isFinite(n)) return false;
  return n >= 0 && n < VITAL_NUMERIC_LOW;
}

export function shipGlyphBox() {
  return { width: SHIP_GLYPH_BOX.width, height: SHIP_GLYPH_BOX.height };
}

export function formatDestinationLine({
  action = '',
  distanceText = '',
  etaText = '',
  bearing = '',
} = {}) {
  const bits = [action, distanceText, etaText, bearing]
    .map((part) => String(part || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return bits.join(' · ');
}

const FIGHT_CAPTION = /^(taking fire|hull hit|shield hit|shoved\b|you shoved|you docked|docked at)\b/i;

/** Wave G3 — a shield hit, a hull hit, a shove, and a dock are not sentences. */
export function isFightCaptionSentence(text) {
  return FIGHT_CAPTION.test(String(text || '').trim());
}

export function toastTextForFightEvent(eventName) {
  if (eventName === 'combat:damage' || eventName === 'combat:shove' || eventName === 'dock:docked') return null;
  return undefined;
}

export function admitReceipt({
  text = '',
  kind = 'info',
  channel = '',
  _fromVoice = false,
  combat = false,
  charonApproach = null,
  state = null,
} = {}) {
  const line = String(text || '').trim();
  if (!line) return { admit: false, reason: 'empty' };
  // A validated Charon approach/milestone cue is a system receipt with an authoritative
  // observation behind it; it survives the prose gate, and combat still quiets it below.
  const charonDiscovery = charonApproach != null && validCharonApproachReceipt(state, { text, charonApproach });
  // Swarm glass (design/program/finish/swarm S2): a live Swarm round admits only fight
  // sources — chatter, news, codex, discovery, target cards and massline telemetry never
  // draw. Errors stay admitted (actionable failures like a denied purchase); boss-channel
  // receipts read as 'boss'; stunt receipts must also be a readable plain callout.
  if (isSwarmGlass(state)) {
    const k0 = String(kind || 'info');
    const source = receiptSource(k0, channel);
    if (k0 === 'stunt') {
      // Stunt receipts are a fight source gated by the callout's readability instead.
      if (!swarmCalloutText(line)) return { admit: false, reason: 'swarm-glass' };
    } else if (!swarmGlassAdmits(state, { source }) && k0 !== 'error') {
      return { admit: false, reason: 'swarm-glass' };
    }
  }
  // X3 Adventure glass: the same policy carried to ordinary flight. Prose sources stay off the
  // flight glass, and a stunt/massline line has to be a plain ≤3-word callout. Station and map
  // screens are untouched.
  if (isAdventureFlight(state)) {
    const k0 = String(kind || 'info');
    const source = receiptSource(k0, channel);
    if (charonDiscovery) {
      // admitted: a validated system cue, not chatter
    } else if (k0 === 'stunt' || source === 'stunt') {
      if (!plainCallout(line)) return { admit: false, reason: 'adventure-glass' };
    } else if (!attentionAdmits(state, { source, kind: k0, text: line })) {
      return { admit: false, reason: 'adventure-glass' };
    }
  }
  // OPENING-1b: while the opening rail speaks (until the first dock) the glass carries one voice -
  // the objective line and the verb tag. Sector wire, calendar, rumor and hint toasts wait; errors,
  // warnings, stunt/throw words and the tutorial's own lines still draw.
  if (openingQuiet(state) && !charonDiscovery) {
    const k1 = String(kind || 'info');
    if (k1 === 'info' && channel !== 'tutorial' && channel !== 'massline' && channel !== 'stunt') {
      return { admit: false, reason: 'opening-quiet' };
    }
  }
  if (isFightCaptionSentence(line)) return { admit: false, reason: 'fight-caption' };
  // The rope never refuses on the glass (08 §4): a winch at its end stop shows itself in the
  // cable and the reel's sound. "Line reel-in blocked: minimum line length reached" every time a
  // player holds the reel to the stop was a developer readout, not a receipt. A dead spool or a
  // lost attachment still speaks: those are news.
  if (LINE_CONTROL_DENIAL.test(line)) return { admit: false, reason: 'line-control' };
  if (_fromVoice) return { admit: false, reason: 'voice-mirror' };
  if (channel === 'bark' || channel === 'chatter' || channel === 'news') {
    return { admit: false, reason: 'chatter' };
  }
  if (isVoiceOwnedAlertToast(line)) return { admit: false, reason: 'danger-floor' };
  if (TARGET_RECEIPT.test(line)) return { admit: false, reason: 'target-card' };
  if (CONTROL_LAUNDRY.test(line) || BIND_WALL.test(line)) {
    return { admit: false, reason: 'key-laundry' };
  }
  if (charonApproach != null && !charonDiscovery) return { admit: false, reason: 'stale-charon-approach' };
  if (RADIO_CHATTER.test(line) && !charonDiscovery) {
    return { admit: false, reason: 'radio-chatter' };
  }
  if (charonDiscovery && combat) return { admit: false, reason: 'combat-quiet' };
  const k = String(kind || 'info');
  if (k === 'stunt') return { admit: true, reason: 'stunt' };
  if (k === 'danger') return { admit: false, reason: 'danger-floor' };
  if (k === 'bark' || k === 'chatter') return { admit: false, reason: 'chatter' };
  // The deliberate-release read (channel 'massline') is instant skill feedback for the throw the
  // player just made, usually in a fight - like a stunt name it must not be quieted by combat.
  // Kill receipts are the fight's own attribution ("You smashed the Hull Debris into the wall"):
  // in a live fight they are the receipt, not chatter. Keep them past the combat quiet.
  if (combat && k !== 'error' && k !== 'kill' && channel !== 'stunt' && channel !== 'capitalBoss'
    && channel !== 'massline' && channel !== 'combat' && !COMBAT_KEEP.test(line)) {
    return { admit: false, reason: 'combat-quiet' };
  }
  // D240: the flight glass's never tier — legends, authority receipts, jurisdiction notes and
  // debug stat strings belong to docked screens, not the in-flight deck.
  if (flightGlassNever(k, line)) return { admit: false, reason: 'tier-never' };
  return { admit: true, reason: 'receipt' };
}

// ── Glass in three tiers (row 494 / D240) ────────────────────────────────────
// ALWAYS: hull/shield arc at the ship + cooldown pips. WHEN IT MATTERS: one aimed-target line.
// NEVER in flight: colour legends, authority receipts, jurisdiction notes, debug stat strings.
const FLIGHT_NEVER_KINDS = new Set(['legend', 'authority', 'jurisdiction', 'debug']);
// Debug stat strings look like `Reach·Fighter·L1 … VULN E— K—` — compact class-name
// fields joined by UNspaced middots ending in an L<level> marker. A receipt with spaced
// ` · ` separators ("Refit complete · L2 engine fitted", payout tallies) must admit, so
// the stat arm requires the compact token shape, not a level marker anywhere in prose.
const FLIGHT_DEBUG_STAT = /(?:^|\s)\S*[·•]\S*[·•]L\d|VULN|[A-Z]—/;

/** True while `kind`/`text` names a surface the flight glass never shows. */
export function flightGlassNever(kind, text) {
  if (FLIGHT_NEVER_KINDS.has(String(kind || ''))) return true;
  const line = String(text || '');
  return line.length > 0 && FLIGHT_DEBUG_STAT.test(line);
}

// ── Glass that breathes (row 474 / RC-GLASS) ─────────────────────────────────
/** Hull fractions at which danger-quiet dims non-critical instruments, and releases. */
export const DANGER_QUIET_ARM = 0.20;
export const DANGER_QUIET_RELEASE = 0.30;
/** Fuel fraction at which the BINGO line speaks (deeper than FUEL LOW). */
export const BINGO_FUEL_FRAC = 0.06;

/**
 * Danger-quiet is hysteretic, same envelope as the low-hull alert: arm at ≤20% hull, stay quiet
 * until the hull climbs back to 30%. `armed` is the caller's latched flag; returns the next flag.
 */
export function dangerQuietArmed(hullFrac, armed) {
  const f = Number(hullFrac);
  if (!(f > 0)) return false;
  return f < (armed ? DANGER_QUIET_RELEASE : DANGER_QUIET_ARM);
}

/** The three glass presets — which instrument ids stay bright; everything else dims. */
export const GLASS_PRESETS = Object.freeze({
  clean: Object.freeze({ id: 'clean', lit: Object.freeze(['hull', 'shield']) }),
  hauler: Object.freeze({ id: 'hauler', lit: Object.freeze(['hull', 'shield', 'cargo', 'fuel', 'massline']) }),
  fighter: Object.freeze({ id: 'fighter', lit: Object.freeze(['hull', 'shield', 'ordnance', 'speed', 'target']) }),
});

export function glassPresetFor(id) {
  return GLASS_PRESETS[id] || GLASS_PRESETS.clean;
}

/** The bingo-fuel line: 'Fuel almost gone — 4%' when the tank is under the reserve, else ''. */
export function bingoFuelLine(fuelFrac) {
  const f = Number(fuelFrac);
  if (!(f > 0) || f > BINGO_FUEL_FRAC) return '';
  return `Fuel almost gone — ${Math.max(0, Math.round(f * 100))}%`;
}

/** The sortie tally read on dock: kills · rocks cracked · credits earned this outing. */
export function sortieTallyLine({ kills = 0, rocks = 0, credits = 0 } = {}) {
  const parts = [];
  if (kills > 0) parts.push(`${counted(kills, 'kill', 'kills')}`);
  if (rocks > 0) parts.push(`${counted(rocks, 'rock', 'rocks')}`);
  if (credits > 0) parts.push(`${credits.toLocaleString('en-US')} cr`);
  return parts.length ? `SORTIE — ${parts.join(' · ')}` : '';
}

/** Tether load + strain for the hull-adjacent ring read (massline mirror, read-only). */
export function tetherRingRead(tether) {
  if (!tether || typeof tether !== 'object') return null;
  const load = Math.max(0, Math.min(1, Number(tether.load) || 0));
  const strain = Math.max(0, Math.min(1, Number(tether.strain) || 0));
  if (!Number.isFinite(load) && !Number.isFinite(strain)) return null;
  return Object.freeze({ load, strain, hot: load >= 0.5 || strain >= 0.5 });
}

/** The release toast stays quiet. Strain is the cable's colour; the grade pill is the word. */
export function releaseReadReceipt() {
  return '';
}

/** VERB-05 — one receipt, the trick's name. Amendments are a different event and stay quiet. */
export function stuntTrickReceiptLine(trick) {
  if (!trick || trick.amendment) return '';
  const name = trick.name || trick.trickId || '';
  return String(name).trim();
}

/** Admit each episode once. `seen` is a Set of episode keys owned by the receipt binder. */
export function stuntDetectionReceipt(seen, trick) {
  const text = stuntTrickReceiptLine(trick);
  if (!text || !seen || typeof seen.add !== 'function') return null;
  const key = trick.episodeId != null ? `e:${trick.episodeId}` : `n:${text}`;
  if (seen.has(key)) return null;
  seen.add(key);
  if (seen.size > 64) seen.delete(seen.values().next().value);
  return { text, kind: 'stunt', channel: 'stunt' };
}

export {
  OPENING_INSTRUCTION_WINDOW_S, openingWindowActive, openingObjectivePending, openingInstructionSolo,
} from '../core/onboardingReadModel.js';

export function hudJobFromState(state = {}, tether = null, hudLayout = null) {
  // The flight HUD already calls this every slow frame. That is the first-flight
  // moment this module can see — onboarding.js is not a mount point.
  if (state && state.mode === 'flight') syncTutorialFlightCard(state, undefined, hudLayout);
  const player = state.entities && state.playerId != null
    ? state.entities.get && state.entities.get(state.playerId)
    : null;
  const hullFrac = player && player.hullMax ? player.hull / player.hullMax : 1;
  if (Number.isFinite(hullFrac) && hullFrac < 0.25) return 'hurt';
  if (tether && tether.active) return 'latch';
  const targetId = state.player && state.player.targetId;
  if (targetId != null) {
    const target = state.entities && state.entities.get && state.entities.get(targetId);
    if (target && target.alive !== false && player && target.team != null && target.team !== player.team) {
      return 'fight';
    }
  }
  return 'cruise';
}

const TUTORIAL_FLIGHT_CARD_ID = 'sf-tutorial-flight-card';

/** Keep the opening instruction clear of the live target dock without duplicating its geometry. */
export function tutorialFlightCardLayout(layout) {
  if (!layout || !layout.viewport) return null;
  const w = layout.viewport.width;
  const h = layout.viewport.height;
  const currentMaxWidth = Math.min(672, w * 0.86);
  if (w <= 760 || h <= 620 || !layout.rightDock) {
    // Compact screens: the objective chip column owns the top-left. Centering the card at the
    // full 86vw put its left edge over the chip's TAP affordance — phone evidence 12-05,
    // minute 4.5 of the opening at 844x390. Seat the card in the width remaining right of the
    // chip column instead; on the narrowest panels the card wraps taller rather than covering
    // the control it teaches about.
    const chipReserve = Math.min(188, w * 0.45);
    const margin = 12;
    const avail = Math.max(120, w - chipReserve - margin - 8);
    const maxWidth = Math.min(currentMaxWidth, avail);
    return { centerX: chipReserve + margin + maxWidth / 2, maxWidth };
  }
  const gap = 16;
  const right = layout.rightDock.x - gap;
  const centeredLimit = Math.max(0, 2 * (right - w / 2));
  const maxWidth = Math.min(currentMaxWidth, centeredLimit);
  const centerX = Math.min(w / 2, right - maxWidth / 2);
  return { centerX, maxWidth };
}

function tutorialFlightHintsOff(state) {
  const gameplay = state && state.settings && state.settings.gameplay;
  return !!(gameplay && gameplay.tutorialHints === false);
}

// The first-flight reminder is presentation, not tutorial progression. It yields after the
// pilot has demonstrated both flight and braking, or has traveled out of the starting system.
function tutorialFlightRelevant(state) {
  const ob = state?.onboarding, pace = ob?.pace;
  const sector = state?.world?.currentSectorId;
  return !!(ob?.active && !ob.finished && !pace?.flownBefore
    && !(Number.isFinite(pace?.fastAtS) && Number.isFinite(pace?.slowAtS))
    && (!sector || sector === 'sector_helios_prime') && !tutorialFlightHintsOff(state));
}

/** True on the first free flight of a new game, before the card has been spent. */
export function tutorialFlightMoment(state) {
  if (!state || state.mode !== 'flight') return false;
  if (state.ui && state.ui.docked) return false;
  if (state.player && state.player.flags && state.player.flags.docked) return false;
  if (state.physicsVenueSession) return false;
  if (state.run && state.run.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive') return false;
  if (tutorialFlightHintsOff(state)) return false;
  // The current opening objective is already the one on-screen instruction. Do not spend the
  // teach-once flight-controls hint while that objective owns attention.
  if (openingInstructionSolo(state)) return false;
  if (!tutorialFlightRelevant(state)) return false;
  return shouldShowFirstUseHint(state.player && state.player.hints, 'firstFlight');
}

export function tutorialFlightCardText(state) {
  return controlPrompt('tutorialFlight', getPromptDevice(), state);
}

function ensureTutorialFlightCardStyle(doc) {
  if (!doc || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  try { injectOrrery(doc); } catch (_) { /* shim documents stay safe */ }
  if (doc.getElementById('sf-tutorial-flight-card-style')) return;
  const style = doc.createElement('style');
  if (!style) return;
  style.id = 'sf-tutorial-flight-card-style';
  if (style.setAttribute) style.setAttribute('id', 'sf-tutorial-flight-card-style');
  style.textContent = '.sf-tutorial-flight-card{position:absolute;left:50%;top:18%;transform:translateX(-50%);box-sizing:border-box;max-width:min(42rem,86vw);padding:10px 16px;border:1px solid rgb(255 255 255 / .14);border-top:2px solid var(--dp-lamp,#f2b950);border-radius:8px;background:var(--dp-fin-sheen),#14161b;box-shadow:var(--dp-fin-plate);color:var(--dp-ink,#e8e2d4);font-synthesis:none;font-variant-numeric:tabular-nums;text-shadow:var(--dp-fin-ink-drop);pointer-events:none;z-index:30;text-align:center;line-height:1.35;}';
  const parent = doc.head || doc.body || doc.documentElement;
  if (parent && parent.appendChild) parent.appendChild(style);
}

// G16-02: on the real DOM the card mounts through the Stage's banner slot — the shared
// .dp-glass frame and the alerts lane replace its own mount and z-index. The handle is
// module-level like the card's once-per-profile singleton; clearing it releases the slot.
let tutorialCardHandle = null;
function clearTutorialCardStage(card) {
  if (tutorialCardHandle) { tutorialCardHandle.clear(); tutorialCardHandle = null; }
  if (card) card.hidden = true;
}

/**
 * Mount CONTROL_PROMPTS.tutorialFlight once per profile. The flight HUD's slow
 * tick is the caller. A keys wall (bullet-separated bind list) is refused.
 */
export function syncTutorialFlightCard(state, doc, hudLayout = null) {
  const documentRef = doc || (typeof document !== 'undefined' ? document : null);
  if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
  const existing = documentRef.getElementById(TUTORIAL_FLIGHT_CARD_ID);
  // The Stage only owns the real document's card — a test's fake doc keeps the legacy #hud seat.
  const stage = documentRef === (typeof document !== 'undefined' ? document : null) ? getStage() : null;
  const inFlight = !!(state && state.mode === 'flight'
    && !(state.ui && state.ui.docked)
    && !(state.player && state.player.flags && state.player.flags.docked));
  if (existing && !inFlight) {
    clearTutorialCardStage(existing);
    return null;
  }
  if (openingInstructionSolo(state) || !tutorialFlightRelevant(state)) {
    if (existing) clearTutorialCardStage(existing);
    return null;
  }
  if (existing && inFlight && existing.hidden !== true) {
    const live = tutorialFlightCardText(state);
    if (live && !live.includes(' • ') && existing.textContent !== live) existing.textContent = live;
    if (!tutorialCardHandle) applyTutorialFlightCardLayout(existing, hudLayout);
  }
  if (!tutorialFlightMoment(state)) return existing && existing.hidden !== true ? existing : null;
  const root = stage ? null : documentRef.getElementById('hud');
  if (!stage && (!root || typeof documentRef.createElement !== 'function')) return null;
  const text = tutorialFlightCardText(state);
  if (!text || text.includes(' • ')) return null;
  let card = existing;
  if (!card) {
    card = documentRef.createElement('div');
    card.id = TUTORIAL_FLIGHT_CARD_ID;
    if (card.setAttribute) card.setAttribute('id', TUTORIAL_FLIGHT_CARD_ID);
    card.className = 'sf-tutorial-flight-card';
    if (card.setAttribute) card.setAttribute('role', 'status');
    if (root && root.appendChild) root.appendChild(card);
  }
  card.hidden = false;
  card.textContent = text;
  if (stage && typeof stage.show === 'function') {
    // A card that pre-dates the Stage would otherwise keep its injected own-mount rules
    // inside the shared frame. Re-show only when the seat is empty or was cleared —
    // show() replaces same-id records, and a per-tick replace replays the entrance.
    documentRef.getElementById('sf-tutorial-flight-card-style')?.remove?.();
    if (!tutorialCardHandle || (!tutorialCardHandle.visible && !tutorialCardHandle.queued)) {
      tutorialCardHandle = stage.show('banner', card, { id: TUTORIAL_FLIGHT_CARD_ID });
    }
  } else {
    ensureTutorialFlightCardStyle(documentRef);
    applyTutorialFlightCardLayout(card, hudLayout);
  }
  if (state.player) state.player.hints = markFirstUseHint(state.player.hints, 'firstFlight');
  return card;
}

function applyTutorialFlightCardLayout(card, hudLayout) {
  if (!card?.style || !hudLayout) return;
  const layout = tutorialFlightCardLayout(hudLayout);
  card.style.left = `${Math.round(layout.centerX)}px`;
  card.style.maxWidth = `${Math.round(layout.maxWidth)}px`;
}

/** The first wanted mark, once per profile. Empty on later heat. Never the surrender line. */
export function noteFirstWantedMark(state, wantedNow) {
  if (!state || !state.player || wantedNow !== true) return '';
  if (tutorialFlightHintsOff(state)) return '';
  if (!shouldShowFirstUseHint(state.player.hints, 'firstWanted')) return '';
  state.player.hints = markFirstUseHint(state.player.hints, 'firstWanted');
  return firstUseLine('firstWanted');
}

export function contactRosterExpanded({
  pinned = false,
  nearbyHostile = false,
  revealActive = false,
  selected = false,
} = {}) {
  return !!(pinned || nearbyHostile || revealActive || selected);
}

export function formatRosterCount(contacts = []) {
  let hostile = 0;
  for (const contact of contacts) {
    if (contact && contact.hostile) hostile += 1;
  }
  const total = contacts.length;
  if (!total) return '';
  if (hostile) return `${hostile} HOSTILE · ${total}`;
  return `${counted(total, 'CONTACT', 'CONTACTS')}`;
}

export function masslineInstrumentVisible(tether) {
  return !!(tether && tether.active);
}

export function masslineInstrumentReadout(tether) {
  if (!masslineInstrumentVisible(tether)) return null;
  const strain = Number.isFinite(tether.strain) ? Math.max(0, tether.strain) : 0;
  const load = Number.isFinite(tether.load)
    ? Math.max(0, Math.min(1, tether.load))
    : Math.min(1, strain);
  const length = Number.isFinite(tether.restLength)
    ? tether.restLength
    : (Number.isFinite(tether.length) ? tether.length : 0);
  const phase = String(tether.phase || 'slack');
  return {
    load,
    length,
    phase,
    releaseOpen: phase === 'loaded' || load >= 0.5,
  };
}

/**
 * The line's ONE load envelope as the HUD reads it: the player mirror's tensionEstimate
 * (attachments.js loadRatio, smoothed for display — measured tension and stored blade/brace load
 * against the rating the break uses, fitted spool and Line Class included). 1 is the rating, the
 * point past which the line fails. The remote snare/bridle mirror publishes no estimate and keeps
 * its own strain read.
 */
export function masslineEnvelopeReading(tether) {
  const reading = tether && Number.isFinite(tether.tensionEstimate) ? tether.tensionEstimate
    : (tether && tether.strain);
  return Number.isFinite(reading) ? Math.max(0, reading) : 0;
}

// ── Which side was struck ────────────────────────────────────────────────────
// Closer to the nose or tail than this share of the distance, a hit has no side worth claiming.
const STRUCK_SIDE_MIN = 0.2;

/**
 * -1 when a hit landed to port of the ship, 1 to starboard, 0 when the side is not known.
 * The glass mirrors the world (+X reads left, +Z up), so starboard is the pilot's right as drawn.
 */
export function struckSide(player, source) {
  if (!player || !player.pos || !source || !Number.isFinite(player.rot)) return 0;
  const dx = source.x - player.pos.x;
  const dz = source.z - player.pos.z;
  const distance = Math.hypot(dx, dz);
  if (!(distance > 1e-3)) return 0;
  const across = (dz * Math.cos(player.rot) - dx * Math.sin(player.rot)) / distance;
  return across > STRUCK_SIDE_MIN ? 1 : across < -STRUCK_SIDE_MIN ? -1 : 0;
}

// ── One response per reward ──────────────────────────────────────────────────
// An accepted award moves one light toward the instrument that counts it. Awards landing together
// share that light, and it carries their sum untouched. Anything the pilot must act on outranks it:
// the light is dropped, never queued, because the instrument already holds the real amount.
// Every time here is game time, so a pause or a time-stop holds the light where it is.
export const AWARD_MERGE_S = 0.15;
export const AWARD_WAIT_S = 0.6;
export const AWARD_TRAVEL_S = 0.55;
export const AWARD_HIT_QUIET_S = 1.5;

const AWARD_OUTRANKING_SEATS = new Set(['deck', 'tell', 'danger']);

/** True while an attack or an actionable warning owns the moment. */
export function awardOutranked({ seat = null, tell = false, lowHull = false, lineNearLimit = false,
  lastHitAt = -Infinity, now = 0 } = {}) {
  return tell === true || lowHull === true || lineNearLimit === true || AWARD_OUTRANKING_SEATS.has(seat)
    || (now >= lastHitAt && now - lastHitAt < AWARD_HIT_QUIET_S);
}

export function createAwardLight() {
  return { amount: 0, openedAt: null, startedAt: null };
}

export function clearAwardLight(light) {
  light.amount = 0;
  light.openedAt = null;
  light.startedAt = null;
}

/** Count one accepted award. A refused pickup accepted nothing, so it lights nothing. */
export function noteAward(light, amount, now) {
  if (!(amount > 0) || !Number.isFinite(now)) return false;
  light.amount += amount;
  if (light.openedAt === null) light.openedAt = now;
  return true;
}

/**
 * Advance the light to `now`. Returns its travel 0..1, or -1 while nothing should show.
 * `ready` is whether its instrument is on the glass to travel to.
 */
export function stepAwardLight(light, now, { outranked = false, ready = true } = {}) {
  if (light.openedAt === null) return -1;
  if (outranked || !(now >= light.openedAt)) { clearAwardLight(light); return -1; }
  if (light.startedAt === null) {
    const waited = now - light.openedAt;
    if (waited < AWARD_MERGE_S) return -1;
    if (!ready) {
      if (waited > AWARD_WAIT_S) clearAwardLight(light);
      return -1;
    }
    light.startedAt = now;
  }
  const travel = (now - light.startedAt) / AWARD_TRAVEL_S;
  if (travel >= 1) { clearAwardLight(light); return -1; }
  return travel;
}

export function shouldShowFirstUseHint(hints, verbId) {
  if (!verbId) return false;
  return !(hints && hints[verbId]);
}

export function markFirstUseHint(hints, verbId) {
  const next = hints && typeof hints === 'object' ? hints : {};
  if (verbId) next[verbId] = true;
  return next;
}

export {
  FIRST_USE_LINE, firstUseLine, RESCUE_BEAT_LINES, rescueBeatLine,
  RANGE_POINTER_LINE, rangePointerLine, SHELF_VERB_LINES, shelfVerbLine,
  firstUseAttachKind, resolveFirstUseEntityId,
} from '../onboarding/firstUse.js';

export function receiptLaneRect(layout) {
  if (!layout || !layout.action || !layout.viewport) return null;
  const action = layout.action;
  const width = Math.min(action.width, 320);
  const height = 44;
  // The command-deck readout band (.sf-cluster: bottom:92px + ~55px tall) sits directly above the
  // action row. A lane anchored to action.y lands inside that band, which is where receipts and
  // the speed/weapon readouts used to fight for hover. Anchor the stack ABOVE the band instead —
  // appliers pin `bottom: bottomInset` and cards flow upward.
  // 155 = cluster bottom offset (92) + measured band height (~55) + 8px gap.
  const bottomInset = 155;
  return {
    x: action.x + (action.width - width) / 2,
    y: Math.max(layout.viewport.y + 8, action.y - height - 8 - 59),
    width,
    height,
    bottomInset,
  };
}

export function rectsOverlap(a, b) {
  if (!a || !b) return false;
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

export function receiptOverlapsReserved(layout) {
  const lane = receiptLaneRect(layout);
  if (!lane) return false;
  const reserved = [layout.objective, layout.vitals, layout.rightDock].filter(Boolean);
  return reserved.some((anchor) => rectsOverlap(lane, anchor));
}

/**
 * Wave G12 — dock prompt, speed readout, and weapon name each own a box.
 * The three boxes are disjoint at the 1280×720 floor and at 1920×1080.
 */
export function flightInstrumentRects(width, height) {
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  const speedW = Math.min(220, Math.floor(w * 0.18));
  const weaponW = Math.min(180, Math.floor(w * 0.16));
  const gap = 24;
  const pair = speedW + gap + weaponW;
  const left = Math.round((w - pair) / 2);
  const bandY = h - 96;
  return {
    speedReadout: { x: left, y: bandY, width: speedW, height: 52 },
    weaponName: { x: left + speedW + gap, y: bandY + 10, width: weaponW, height: 28 },
    dockPrompt: { x: Math.round(w / 2 - 140), y: 156, width: 280, height: 32 },
  };
}

export function flightReadoutsDisjoint(width, height) {
  const boxes = flightInstrumentRects(width, height);
  return !rectsOverlap(boxes.speedReadout, boxes.weaponName)
    && !rectsOverlap(boxes.speedReadout, boxes.dockPrompt)
    && !rectsOverlap(boxes.weaponName, boxes.dockPrompt);
}

/**
 * Wave G13 — a HUD string is not a caption on the player's hull.
 * The Massline bracket is the one exempt mark. A string parented to the player
 * billboard, or sitting inside one hull-length of the player screen point, is pushed clear.
 */
export function placeHudString(point, playerPoint, hullLengthPx, { exempt = false } = {}) {
  const x = Number(point && point.x) || 0;
  const y = Number(point && point.y) || 0;
  if (exempt) return { x, y };
  const px = Number(playerPoint && playerPoint.x) || 0;
  const py = Number(playerPoint && playerPoint.y) || 0;
  const min = Math.max(8, Number(hullLengthPx) || 0);
  const dx = x - px;
  const dy = y - py;
  const dist = Math.hypot(dx, dy);
  if (dist >= min) return { x, y };
  if (dist < 0.001) return { x: px, y: py - min };
  const scale = min / dist;
  return { x: px + dx * scale, y: py + dy * scale };
}

export function hudStringCoversHull({
  parentBillboard = '',
  x = 0,
  y = 0,
  playerX = 0,
  playerY = 0,
  hullLengthPx = 0,
  exempt = false,
} = {}) {
  if (exempt) return false;
  if (parentBillboard === 'player') return true;
  const min = Math.max(8, Number(hullLengthPx) || 0);
  return Math.hypot(x - playerX, y - playerY) < min;
}

// ── Award light (FX-51) ───────────────────────────────────────────────────────
// One accepted award sends one restrained light from where it was taken to the instrument that
// now counts it. Awards accepted together share one light: the light carries no number, so
// grouping never changes a value, and the instrument's own text has already committed the total.
// Attack and actionable warnings outrank it: while the pilot is being hit, a hostile is engaged,
// or an urgent warning stands, the light is simply not sent.
export const AWARD_LIGHT_GROUP_MS = 140;
export const AWARD_LIGHT_MS = 520;
export const AWARD_LIGHT_ATTACK_WINDOW_S = 3;

/** True when an award may move a light across the glass on this frame. */
export function awardLightAdmitted({
  attention = 'calm', hullHitAgoS = Infinity, urgentWarning = false, motionReduced = false,
} = {}) {
  if (motionReduced || urgentWarning) return false;
  if (attention === 'fight') return false;
  return !(Number.isFinite(hullHitAgoS) && hullHitAgoS >= 0 && hullHitAgoS < AWARD_LIGHT_ATTACK_WINDOW_S);
}

/**
 * The award light presenter. `note(x, y, nowMs)` queues an accepted award's screen point;
 * `flush(nowMs, target, opts)` launches one light for everything queued once the group window has
 * passed. `target` is a cached rect ({x, y, width, height} or {left, top, width, height}). No
 * per-frame work while nothing is queued; the element is created once and only its transform and
 * opacity animate.
 */
export function createAwardLight(host, doc = globalThis.document) {
  const el = doc && typeof doc.createElement === 'function' ? doc.createElement('i') : null;
  if (el) {
    el.className = 'sf-award-light';
    el.setAttribute('aria-hidden', 'true');
    host?.appendChild?.(el);
  }
  let count = 0, firstAt = 0, sx = 0, sy = 0, run = null;
  return {
    get pending() { return count; },
    note(x, y, nowMs) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (count === 0) firstAt = nowMs;
      sx += x; sy += y; count += 1;
    },
    clear() { count = 0; sx = 0; sy = 0; },
    flush(nowMs, target, { admitted = true, flashReduced = false } = {}) {
      if (count === 0 || nowMs - firstAt < AWARD_LIGHT_GROUP_MS) return false;
      const n = count;
      const x0 = sx / n, y0 = sy / n;
      count = 0; sx = 0; sy = 0;
      if (!admitted || !el || typeof el.animate !== 'function' || !target) return false;
      const left = Number.isFinite(target.left) ? target.left : target.x;
      const top = Number.isFinite(target.top) ? target.top : target.y;
      if (!Number.isFinite(left) || !Number.isFinite(top) || !(target.width > 0)) return false;
      const x1 = left + 10, y1 = top + (Number(target.height) || 0) / 2;
      const peak = flashReduced ? .5 : .85;
      run?.cancel();
      run = el.animate([
        { transform: `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px) rotate(45deg) scale(1)`, opacity: 0 },
        { transform: `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px) rotate(45deg) scale(1)`, opacity: peak, offset: .12 },
        { transform: `translate(${x1.toFixed(1)}px, ${y1.toFixed(1)}px) rotate(45deg) scale(.6)`, opacity: peak * .8, offset: .88 },
        { transform: `translate(${x1.toFixed(1)}px, ${y1.toFixed(1)}px) rotate(45deg) scale(.6)`, opacity: 0 },
      ], { duration: AWARD_LIGHT_MS, easing: 'cubic-bezier(.45, 0, .25, 1)' });
      return true;
    },
    dispose() { run?.cancel(); run = null; count = 0; el?.remove?.(); },
  };
}
