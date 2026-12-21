// One teaching card at a time inside a Swarm run (owner demo 2026-11-23, DEMO-SWARM-TUTOR-1).
//
// A Swarm round opens with three separate teachers and nothing sequencing them: the round brief
// (`encounter:castAnnounced`, "A rushing pack / Catch one Wasp on the Line…"), the first-sighting
// codex line (a counter-hint) and the first-use power caption over the power bar ("Plow · 5 /
// Gathers rocks at your bow…"). On the first frame of control all three landed together, covering
// roughly a third of the arena, and the round after Again landed them all over again. A newcomer
// cannot read a fight through that.
//
// This module is the ONE door those three go through, and it is deliberately thin:
//
//   • THE LANE IS ITS OWN SEAT. Cards draw in `#sf-teach-lane`, a host this module owns in the
//     left margin — never over the fight's centre. It is NOT the Stage's `speaker` slot: that
//     seat belongs to the story's face cards, and the one-voice yield CSS (styles/hud.css) hides
//     it whenever a tell or a danger line speaks — in a Swarm fight that is most of the time, so
//     a card seated there timed out unseen while its clock ran. A teaching card is not a voice:
//     it is small, marginal and passive, so it does not enter the one-voice arbitration at all.
//     The module keeps its own one-card queue because there is no other queue for this seat —
//     one list, one owner, no second wait-map in front of the Stage.
//   • ONE CARD AT A TIME. A card offered while another is up waits in offer order; when the card
//     on the glass retires, the oldest waiting card takes the seat. The ~6 s read clock starts
//     when the card actually mounts — a card still waiting must not time out unseen.
//   • EACH CARD RETIRES WHEN ITS MECHANIC IS USED, OR AFTER ~6 s ON THE GLASS. A mechanic is
//     marked used when the player demonstrably performs it: a taught hull caught on the Line
//     (never any tether latch — a rock proves nothing about catching a Wasp), or the press of
//     the power the card names.
//   • A CARD THE PLAYER HAS ALREADY BEEN SHOWN THIS SESSION NEVER SHOWS AGAIN. That is what makes
//     Again quiet: a fresh run resets `player.hints` and survivalAnnounce's per-run hint set,
//     which is exactly why the codex and power cards used to repeat. A page session is the unit
//     a player experiences as "you already told me that". The ROUND BRIEF is the deliberate
//     exception — the player is in a new round, so its line may show again (`repeat: true`).
//
// ── Why the state is module-level, not owned by the mount ────────────────────────────────────
//
// `ui.init()` runs again for every new game — a fresh HUD, a fresh DOM — and Again is exactly
// that: a new game. Anything a mount owns dies there, which would wipe the session memory (and
// the card on the glass) at the precise moment this packet is about. So the memory AND the cards
// still inside their read window live at module scope: `installSwarmTeaching` re-binds the lane
// to the new document and re-seats whatever is still live. One lane exists at a time.
//
//   • ONE TEACHING VOICE ON THE GLASS (#1361). The round banner's question (swarmJuiceHud's slam,
//     read from the same course entry) is the round's lesson while it is up: the lane yields its
//     seat to it (holdSwarmTeachingLane) and re-seats the held card, read clock intact, when the
//     banner goes. Inside the Swarm ladder the round card is the only verb card: generic first-use
//     captions stay out, and a round boundary retires every card but this round's own.
//
// Ownership: read-only presentation. It never writes state.run and never emits a gameplay intent.

import { loadCrucibleMeta } from '../systems/survivalRecords.js';
import { ensureStyle } from './kit/style.js';
import {
  swarmTeachingVerb,
  isPlayerThrowTag,
  SWARM_TEACHING_TTL_S,
  SWARM_TEACH_MECHANIC,
  SWARM_TEACH_MECHANIC_BY_ENEMY,
  SWARM_TEACHING_LADDER_ROUNDS,
} from '../data/swarmTeaching.js';
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { SWARM_CHARACTER_SHEET } from '../data/swarmCharacter.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { HAZARD_SPOTS_BY_ARENA, hazardTotemKind } from '../data/hazardTotems.js';
import { getPromptDevice, getGamepadGlyphSet } from './bindings.js';
import { gamepadGlyphForName } from '../systems/gamepad.js';
import { selectNext } from '../combat/targetSelect.js';
import { telekinesisStage, telekinesisStagePrompt, verbChip, verbChipKey } from './controlPrompts.js';
import { telekinesisOwned } from '../data/telekinesis.js';
import { reducedMotion, settle } from './kit/motion.js';
import { injectOrrery } from './orrery/tokens.js';
import { FLIGHT_POWER_COPY, POWER_SLOT, liveTeachVerb } from './powerRail.js';
import { teachLaneRect } from './threatHalo.js';
import { onUiFrame } from './uiFrameClock.js';

/**
 * The lane's box on screen, viewport px; width 0 while no card is on the glass. Written once each
 * time a card mounts, changes or retires (one getBoundingClientRect at that moment, never per
 * frame), and again on a window resize while a card is up. The threat halo reserves it so a
 * left-edge attacker chevron slides down to just under the card instead of hiding beneath it.
 * The object itself lives in threatHalo.js (DOM-free, and loaded by sim-side code that must not
 * pull this lane in); this is the same object.
 */
export { teachLaneRect };

function clearTeachLaneRect() {
  liveTeachVerb.mechanic = '';
  teachLaneRect.x = 0;
  teachLaneRect.y = 0;
  teachLaneRect.width = 0;
  teachLaneRect.height = 0;
}

/** How long a teaching card stays on the glass. The token table owns the number (~6 s, owner demo). */
export const SWARM_TEACHING_TTL_MS = SWARM_TEACHING_TTL_S * 1000;
/** The id of the lane's own host element — the left-margin seat, one card at a time. */
export const SWARM_TEACHING_LANE_ID = 'sf-teach-lane';
/** How long the exit fade runs once a card retires. The seat is free at once; the fade is cosmetic. */
export const SWARM_TEACHING_EXIT_MS = 180;

/** The card Adventure's first telekinesis moment offers (onboarding's firstHostileBox hint). */
const FIRST_TELEKINESIS_ID = 'firstuse:firstHostileBox';

/** Re-exported so a caller names a mechanic from the same table the lane retires it with. */
export { SWARM_TEACH_MECHANIC };

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}



/** The verb Round `wave` teaches on the five-round Swarm ladder, or null outside it. */
export function swarmRoundVerbFor(wave, arenaId = null) {
  if (!Number.isInteger(wave) || wave < 1 || wave > SWARM_TEACHING_LADDER_ROUNDS) return null;
  // The one authority: the course entry the banner and announcer read. Rounds 1-5 are all inside
  // the course, so there is no second table and no fallback.
  const verb = swarmCourseFor(wave, arenaId)?.answerVerb;
  return typeof verb === 'string' && verb ? verb : null;
}

function rockIsSwarmDebris(rock) {
  return !!(rock && (rock.type === 'asteroid' || rock.type === 'wreck') && rock.data?.swarmArenaDebris === true);
}

function victimIsHostileForRockStrike(state, victimId, victim = undefined, flag = undefined) {
  if (victimId == null || victimId === state?.playerId) return false;
  if (flag === true) return true;
  const body = victim !== undefined ? victim : state?.entities?.get?.(victimId);
  if (!body) return flag !== false;
  if (body.type !== 'ship' && body.type !== 'drone') return false;
  const player = state?.playerId != null ? state.entities?.get?.(state.playerId) : null;
  if (player && player.team != null && body.team != null && body.team === player.team) return false;
  return true;
}

/** True when a Swarm arena debris rock (any debris rock, never one named rock) hit a hostile. */
export function isSwarmRockStrike(state, payload, kind = null) {
  if (!payload || typeof payload !== 'object') return false;
  const whip = kind === 'whip' || (kind == null && payload.victimId != null);
  const collision = kind === 'collision' || (kind == null && payload.otherId != null);
  if (whip) {
    const rock = state?.entities?.get?.(payload.targetId);
    if (!rockIsSwarmDebris(rock)) return false;
    return victimIsHostileForRockStrike(state, payload.victimId);
  }
  if (!collision) return false;
  const prov = payload.provenance;
  if (!prov || !isPlayerThrowTag(prov.tag)) return false;
  if (state?.playerId != null && prov.actorId !== state.playerId) return false;
  const rock = state?.entities?.get?.(payload.otherId);
  if (!rockIsSwarmDebris(rock)) return false;
  return victimIsHostileForRockStrike(state, payload.targetId, undefined, payload.targetHostile);
}

/** Build the one verb card a Swarm ladder round owns. Pure; null when the verb cannot be taught. */
export function buildSwarmRoundCard(state, wave, verb = null) {
  const v = clean(verb) || swarmRoundVerbFor(wave, state?.run?.arenaId);
  if (!v) return null;
  const device = getPromptDevice();
  const id = `swarm:round:${wave}`;
  const sticky = true;
  const repeat = wave > 1;

  if (v === 'telekinesis') {
    if (!telekinesisOwned(state)) return null;
    return { id, mechanic: SWARM_TEACH_MECHANIC.telekinesis,
      kicker: verbChip(state, 'telekinesis', 'Telekinesis'),
      line: telekinesisStagePrompt(telekinesisStage(state), device, state), sticky, repeat };
  }

  if (v === 'lock') {
    const kicker = verbChip(state, 'cycleTarget', 'Target');
    if (device === 'kbm') {
      const lockKey = verbChipKey(state, 'cycleTarget');
      const objKey = verbChipKey(state, 'cycleObject');
      return { id, mechanic: SWARM_TEACH_MECHANIC.lock, kicker: `${lockKey} · Target`,
        line: `Press ${lockKey} to target the next enemy, and your guns lead it. ${objKey} targets an object.`, sticky, repeat };
    }
    if (device === 'gamepad') {
      const lockKey = verbChipKey(state, 'cycleTarget');
      const objKey = verbChipKey(state, 'cycleObject');
      if (lockKey && objKey) {
        return { id, mechanic: SWARM_TEACH_MECHANIC.lock, kicker,
          line: `Press ${lockKey} to lock the next enemy so your guns lead it. ${objKey} targets an object.`, sticky, repeat };
      }
      if (lockKey) {
        return { id, mechanic: SWARM_TEACH_MECHANIC.lock, kicker,
          line: `Press ${lockKey} to lock the next enemy so your guns lead it.`, sticky, repeat };
      }
      return { id, mechanic: SWARM_TEACH_MECHANIC.lock, kicker,
        line: 'Lock the next enemy so your guns lead it.', sticky, repeat };
    }
    return { id, mechanic: SWARM_TEACH_MECHANIC.lock, kicker,
      line: 'Tap an enemy to lock it, and your guns lead it.', sticky, repeat };
  }

  if (v === 'rope') {
    const lineKey = verbChipKey(state, 'tether');
    const kicker = verbChip(state, 'tether', 'Rope');
    if (device === 'touch') {
      return { id, mechanic: SWARM_TEACH_MECHANIC.rope, kicker,
        line: 'Tap Rope to catch a ship or rock. Tap Rope again to let go.', sticky, repeat };
    }
    if (lineKey) {
      return { id, mechanic: SWARM_TEACH_MECHANIC.rope, kicker,
        line: `Press ${lineKey} to rope a ship or rock. Press it again to let go.`, sticky, repeat };
    }
    return { id, mechanic: SWARM_TEACH_MECHANIC.rope, kicker,
      line: 'Rope a ship or rock. Press the Rope key again to let go.', sticky, repeat };
  }

  if (v === 'throw') {
    // Throwing on purpose is Telekinesis; the Rope only lets a swung rock go (owner ruling
    // 2026-12-13), so the kicker names the Telekinesis key alone.
    const tkKey = verbChipKey(state, 'telekinesis');
    if (device === 'touch') {
      return { id, mechanic: SWARM_TEACH_MECHANIC.throwHit, kicker: 'Telekinesis · Throw',
        line: 'Throw any rock into an enemy with Telekinesis, or swing one on the Rope and let go.', sticky, repeat };
    }
    if (device === 'gamepad') {
      return { id, mechanic: SWARM_TEACH_MECHANIC.throwHit,
        kicker: tkKey ? `${tkKey} · Throw` : 'Throw',
        line: 'Throw any rock into an enemy with Telekinesis, or swing one on the Rope and let go.', sticky, repeat };
    }
    return { id, mechanic: SWARM_TEACH_MECHANIC.throwHit,
      kicker: tkKey ? `${tkKey} · Throw` : 'Throw',
      line: 'Throw any rock into an enemy. Rope one and let go, or RIGHT-drag a box and LEFT-drag to throw.', sticky, repeat };
  }

  if (v === 'shove') {
    const copy = FLIGHT_POWER_COPY[POWER_SLOT.shove];
    return { id, mechanic: SWARM_TEACH_MECHANIC.power('shove'),
      kicker: verbChip(state, 'shove', copy.name), line: copy.caption, sticky, repeat };
  }

  if (v === 'well') {
    const copy = FLIGHT_POWER_COPY[POWER_SLOT.pull];
    return { id, mechanic: SWARM_TEACH_MECHANIC.power('pull'),
      kicker: verbChip(state, 'pull', copy.name), line: copy.caption, sticky, repeat };
  }

  return null;
}

function wallNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now() : Date.now();
}

// ── session state (survives every ui.init; only a page reload clears it) ────────────────────────
const seen = new Set();            // card ids already offered this session
const usedMechanics = new Set();   // mechanics the player has actually performed
// card id -> { card, status, el, timer, exitTimer, shownAt, until } in offer order (Map order):
//   'queued'  waiting behind the card on the glass (or behind the loading veil)
//   'visible' on the glass now, read clock running
const cards = new Map();
// #1361: true while the centre banner is teaching; the mounted lane yields its seat meanwhile.
let laneHeld = false;
let onLaneHoldChanged = null;
/**
 * The one line the retry card reads for a confirmed killer. A counter that closes on a Foundry-only
 * machine (the Bruiser's "crushers") keeps its words in the Foundry; in any other room it closes on
 * that room's own first harmful hazard from the existing hazard table (Heat Core in Cryo), or just
 * ends at its stem where the room has none, so no pilot is told to find a machine that is not there.
 */
export function swarmRetryCounterLine(foe, arenaId) {
  const lead = foe && foe.counterLead;
  if (!lead || arenaId === FOUNDRY_ARENA_ID) return foe ? foe.counter : '';
  const spots = HAZARD_SPOTS_BY_ARENA[arenaId] || [];
  const spot = spots.find((s) => s.kind !== 'shield_bell' && hazardTotemKind(s.kind));
  return spot
    ? `${lead.stem}, or lead it into the ${hazardTotemKind(spot.kind).label.toLowerCase()}.`
    : `${lead.stem}.`;
}
// Again remounts the UI. Carry one confirmed counter across that boundary, never
// the old tutorial queue or a guess from the nearest ship in the final frame.
let retryCounter = null;
export function queueSwarmRetryCounter(result, setup) {
  retryCounter = null;
  if (result?.ruleset !== SWARM_RULESET || result.outcome !== 'defeat'
    || !setup?.arenaId || result.arenaId !== setup.arenaId || !Number.isInteger(setup.seed)) return;
  const source = result.defeat?.source;
  if (source?.kind !== 'contact') return;
  const foe = SWARM_CHARACTER_SHEET.find(row => row.name === source.label);
  if (foe?.counter) retryCounter = { arenaId: setup.arenaId, seed: setup.seed, foe };
}
// Cards offered while the loading veil is still up must not expire unseen behind it. The veil's
// state is read from the overlay ITSELF at seat time, never inferred from event ordering:
// game:new and the overlay's hide receipt arrive in either order across the menu and Again
// routes, so a boolean armed by one and cleared by the other deadlocks half the rounds (found live).
const veilWatchStops = new Set();
function stopAllVeilWatches() {
  for (const stop of [...veilWatchStops]) stop();
  veilWatchStops.clear();
}
/** Test seam: forget the whole session. Never called by the game — that is the point. */
export function resetSwarmTeachingSession() {
  retryCounter = null;
  laneHeld = false;
  seen.clear();
  usedMechanics.clear();
  for (const rec of cards.values()) {
    if (rec.timer) clearTimeout(rec.timer);
    if (rec.exitTimer) clearTimeout(rec.exitTimer);
  }
  cards.clear();
  stopAllVeilWatches();
  clearTeachLaneRect();
}
/** Test seam: compatibility no-op — the veil is read from the overlay itself now. */
export function markSwarmTeachingVeilLifted() {}

/**
 * Offer a card to the session. Pure policy, no DOM:
 *   'accept'    the lane takes it; it seats now or waits behind the card up
 *   'spent'     this session already showed it (or the player already used its mechanic)
 *   'duplicate' the same card is already offered and still live
 */
export function offerTeachingCard(raw) {
  const id = clean(raw && raw.id);
  const line = clean(raw && raw.line);
  if (!id || !line) return 'duplicate';
  const mechanic = clean(raw.mechanic);
  const repeat = raw.repeat === true;
  // `repeat` (the round brief) is the one card exempt from both memory rules: the player is in a
  // NEW round, so its line may show again even though they have read it and used the verb it names.
  if (!repeat) {
    if (mechanic && usedMechanics.has(mechanic)) return 'spent';
    if (seen.has(id)) return 'spent';
  }
  if (cards.has(id)) return 'duplicate';
  seen.add(id);
  return 'accept';
}

/** Mark a mechanic used. True when this call is the first time the session saw it used. */
export function markTeachingMechanicUsed(mechanic) {
  const key = clean(mechanic);
  if (!key || usedMechanics.has(key)) return false;
  usedMechanics.add(key);
  return true;
}

export function teachingMechanicUsed(mechanic) {
  return usedMechanics.has(clean(mechanic));
}

/** Test/introspection seam: the cards offered and not yet retired, oldest first. */
export function liveTeachingCardIds() {
  return [...cards.keys()];
}

function visibleRecord() {
  for (const rec of cards.values()) if (rec.status === 'visible') return rec;
  return null;
}

/** Test/introspection seam: the card on the glass right now, or null. */
export function visibleTeachingCardId() {
  const rec = visibleRecord();
  return rec ? rec.card.id : null;
}

/**
 * The verb the card on the glass teaches ('' when none): its mechanic id. Every other surface that
 * would name the same verb while this card is up stays quiet: ONE instruction on screen at a time.
 */
export function liveTeachingVerb() {
  const rec = visibleRecord();
  return rec ? clean(rec.card.mechanic) : '';
}

/** Words that name each verb in a line of copy. A power card is matched by the power's own name. */
const VERB_WORDS = Object.freeze({
  [SWARM_TEACH_MECHANIC.rope]: /\b(rope|tether|hook)\b/i,
  [SWARM_TEACH_MECHANIC.line]: /\b(rope|tether|hook|line)\b/i,
  [SWARM_TEACH_MECHANIC.lock]: /\b(lock|target|tab to (lead|lock)|tab an? lancer)\b/i,
  [SWARM_TEACH_MECHANIC.telekinesis]: /\b(telekinesis|time almost stops|stop time|box(es|ed)?)\b/i,
  [SWARM_TEACH_MECHANIC.throwHit]: /\b(throw|thrown|ammunition)\b/i,
});

/** True when a line of announce copy names the verb the live card is teaching right now. */
export function repeatsLiveTeachingVerb(text) {
  const verb = liveTeachingVerb();
  if (!verb || typeof text !== 'string' || !text) return false;
  if (verb.startsWith('power:')) return new RegExp(`\\b${verb.slice(6)}\\b`, 'i').test(text);
  const words = VERB_WORDS[verb];
  return !!words && words.test(text);
}

/** Test/introspection seam: the cards waiting behind the one on the glass, oldest first. */
export function queuedTeachingCardIds() {
  return [...cards.values()].filter((rec) => rec.status !== 'visible').map((rec) => rec.card.id);
}

const CARD_CSS = `
#sf-teach-lane { position: fixed; left: calc(var(--sf-hud-edge, 20px) + var(--sf-safe-inset-x, 0px));
  top: var(--sf-speaker-top, 218px); z-index: 14; display: flex; flex-direction: column;
  align-items: flex-start; pointer-events: none; }
.sf-teach { display: flex; flex-direction: column; gap: 4px; box-sizing: border-box;
  width: min(304px, calc(100vw - 40px)); padding: 10px 14px 10px 12px;
  border: 1px solid rgb(255 255 255 / .12); border-left: 3px solid var(--dp-lamp, #f2b950);
  border-radius: 0; clip-path:var(--visor-notch);
  background: var(--sf-pop-glass, rgb(6 14 22 / .95));
  box-shadow: var(--dp-fin-plate);
  color: var(--dp-ink, #e8e2d4);
  font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-synthesis: none; font-variant-numeric: tabular-nums;
  text-shadow: var(--dp-fin-ink-drop); }
.sf-teach--out { opacity: 0; transform: translateX(-6px);
  transition: opacity var(--dp-d-pop, 180ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)),
    transform var(--dp-d-pop, 180ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
.sf-teach__kicker { font-family:var(--dp-face-code); font-weight: 600; font-size: var(--sf-hud-fs-label,14px); line-height: 1.15; letter-spacing: .06em;
  text-transform: uppercase; color: var(--dp-lamp-hot, #ffd98c); }
.sf-teach__kicker:empty { display: none; }
.sf-teach__title { font-family: var(--dp-face-display, "Archivo", system-ui, sans-serif);
  font-weight: 700; font-size: 15px; line-height: 1.15; color: #ffffff; }
.sf-teach__title:empty { display: none; }
.sf-teach__line { font-weight: 480; font-size: var(--sf-hud-fs-body,15px); line-height: 1.4; color: var(--dp-ink, #e8e2d4); }
.sf-teach__detail { font-weight: 500; font-size: 12px; line-height: 1.28; color: var(--dp-phos, #dfeeff); }
.sf-teach__detail:empty { display: none; }
@media (max-width: 760px) {
  #sf-teach-lane { top: auto; bottom: max(262px, 31vh); left: calc(12px + var(--sf-safe-inset-x, 0px)); }
}
/* Short landscape phone: the card sits in the upper-left safe band, under the LV badge and the flyby tag, so it never
   covers the speed dial, the Hull / Shield / Heat readout or the powers row at the bottom left. */
@media (orientation: landscape) and (max-height: 520px) {
  #sf-teach-lane { top: 112px; bottom: auto; left: calc(var(--sf-hud-edge, 20px) + var(--sf-safe-inset-x, 0px)); }
  /* Touch flight: that band holds the round plate, Boost and Back. The free ground is bottom centre, between the fly
     stick and the gun. */
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] #sf-teach-lane { top: auto;
    bottom: calc(8px + var(--sf-safe-bottom, 0px)); left: 50%; transform: translateX(-50%); }
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"] .sf-teach {
    width: clamp(220px, calc(100vw - 470px - var(--sf-safe-left, 0px) - var(--sf-safe-right, 0px)), 304px); }
}

  html.sf-reduce-motion .sf-teach--out { transition: none; transform: none; }

html.sf-reduce-motion .sf-teach--out { transition: none; transform: none; }
/* The between-round draft owns the reading moment: while a hand is open the lane yields — a
   sticky round card otherwise bleeds through the pick cards, and the player cannot read either. */
body:has([data-pilot-cards]) #sf-teach-lane { visibility: hidden; }
@media (forced-colors: active) {
  .sf-teach { background: Canvas; color: CanvasText; border-color: CanvasText; border-left-color: Highlight; box-shadow: none; text-shadow: none; }
}
`;

function cardElement(doc, card) {
  const node = doc.createElement('div');
  node.className = 'sf-teach';
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  node.dataset.teachId = card.id;
  const part = (cls, text) => {
    const el = doc.createElement('div');
    el.className = cls;
    el.textContent = text;
    node.appendChild(el);
  };
  if (card.kicker) part('sf-teach__kicker', card.kicker);
  if (card.title) part('sf-teach__title', card.title);
  part('sf-teach__line', card.line);
  if (card.detail) part('sf-teach__detail', card.detail);
  return node;
}

/**
 * Mount the Swarm teaching lane. The lane is its own seat — one card visible at a time in the
 * left margin, the rest waiting in offer order. The module-level record keeps each card's read
 * clock across re-mounts, so a ui.init on a new game never silently doubles a card's stay.
 */
export function mountSwarmTeaching({ bus = null, state = null, ttlMs = SWARM_TEACHING_TTL_MS } = {}) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) {
    return {
      offer() {}, used() {}, spend: () => false, retire: () => false,
      visibleId: visibleTeachingCardId, queuedIds: queuedTeachingCardIds,
      liveIds: liveTeachingCardIds, laneEl: () => null, destroy() {},
    };
  }

  if (!doc.getElementById('sf-teach-css') && doc.head) {
    try { injectOrrery(doc); } catch (_) { /* shim documents stay safe */ }
    ensureStyle(doc, 'sf-teach-css', CARD_CSS);
  }

  /**
   * The lane's host element. Re-resolved on every use and re-attached when the document's owner
   * wiped it: `ui.init` rebuilds #ui-root's contents on a new game, and the lane must seat back
   * into the live tree rather than a detached one.
   */
  function laneEl() {
    let host = doc.getElementById(SWARM_TEACHING_LANE_ID);
    if (!host) {
      host = doc.createElement('div');
      host.id = SWARM_TEACHING_LANE_ID;
    }
    const parent = doc.getElementById('ui-root') || doc.body || null;
    if (parent && host.parentNode !== parent) parent.appendChild(host);
    return host;
  }

  /**
   * Publish the lane's box to teachLaneRect: one read at the moment the glass changes. The lane
   * host is measured, not the card, because the card's slide-in transform skews its own box and,
   * during a 180 ms hand-over, the host's box is the honest union of the card leaving and the
   * card arriving (the exit drop measures again once the old card is gone).
   */
  function measureLane() {
    const live = visibleRecord();
    if (!live) { clearTeachLaneRect(); return; }
    liveTeachVerb.mechanic = clean(live.card.mechanic);
    const host = doc.getElementById(SWARM_TEACHING_LANE_ID);
    if (!host || typeof host.getBoundingClientRect !== 'function') { clearTeachLaneRect(); return; }
    let box = null;
    try { box = host.getBoundingClientRect(); } catch { box = null; }
    const w = box ? Number(box.width) : 0;
    const h = box ? Number(box.height) : 0;
    const x = box ? Number(box.left ?? box.x) : NaN;
    const y = box ? Number(box.top ?? box.y) : NaN;
    if (!(w > 0) || !(h > 0) || !Number.isFinite(x) || !Number.isFinite(y)) { clearTeachLaneRect(); return; }
    teachLaneRect.x = x;
    teachLaneRect.y = y;
    teachLaneRect.width = w;
    teachLaneRect.height = h;
  }

  /** The mechanic a tethered body's catch demonstrates, or '' when the catch teaches nothing. */
  function taughtCatchMechanic(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const targetId = payload.targetId;
    if (targetId == null || !state || !state.entities || typeof state.entities.get !== 'function') return '';
    const body = state.entities.get(targetId);
    const enemyId = body && body.data && typeof body.data.lootTableId === 'string' ? body.data.lootTableId : '';
    if (enemyId) return SWARM_TEACH_MECHANIC_BY_ENEMY[enemyId] || '';
    // Latching a rock or crate proves nothing about catching a taught hull on the Line.
    return '';
  }

  /** Remove a card's element (now or after its exit fade) and forget it. Never promotes. */
  function detachRecord(rec) {
    if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
    if (rec.settleCancel) { const cancel = rec.settleCancel; rec.settleCancel = null; cancel(); }
    const el = rec.el;
    rec.el = null;
    if (el && el.parentNode) {
      if (reducedMotion()) {
        el.parentNode.removeChild(el);
      } else {
        try { el.classList.add('sf-teach--out'); } catch { /* cosmetic */ }
        const drop = () => {
          if (el.parentNode) el.parentNode.removeChild(el);
          // The leaving card no longer pushes the next one down the column: read the lane again.
          measureLane();
        };
        rec.exitTimer = setTimeout(drop, SWARM_TEACHING_EXIT_MS);
        if (rec.exitTimer && typeof rec.exitTimer.unref === 'function') rec.exitTimer.unref();
      }
    }
  }

  /** Mount a waiting card on the glass and start its read clock — the only honest place to start it. */
  function seatVisible(rec, { remainingMs = ttlMs } = {}) {
    rec.status = 'visible';
    rec.until = null;
    const host = laneEl();
    rec.el = cardElement(doc, rec.card);
    host.appendChild(rec.el);
    measureLane(); // before the slide-in starts; the host box is not transformed by it anyway
    if (rec.settleCancel) { const cancel = rec.settleCancel; rec.settleCancel = null; cancel(); }
    try {
      if (!reducedMotion()) {
        const cancel = settle(rec.el, { from: 'left', state: 'teach-show' });
        if (typeof cancel === 'function') rec.settleCancel = cancel;
      }
    } catch { /* motion is cosmetic */ }
    const remaining = Math.max(0, remainingMs);
    const firstSeat = rec.shownAt === null;
    rec.shownAt = wallNow();
    rec.until = rec.shownAt + remaining;
    // Only the first seat acknowledges the lesson to the save. Queuing is not teaching.
    if (firstSeat && rec.card.id === FIRST_TELEKINESIS_ID) {
      bus?.emit?.('swarm:teachShown', { verbId: 'firstHostileBox', id: rec.card.id, saveToken: rec.saveToken ?? null });
    }
    if (rec.timer) clearTimeout(rec.timer);
    // A sticky ladder card has no read clock: only its mechanic or a round boundary ends it.
    if (rec.card.sticky) { rec.until = null; return; }
    rec.timer = setTimeout(() => { retireCard(rec.card.id); }, remaining);
    if (rec.timer && typeof rec.timer.unref === 'function') rec.timer.unref();
  }

  /** The veil's truth is the overlay element itself — never an ordering guess across game:new and
   *  the hide receipt, which fire in either order on the menu and Again routes. */
  function veilIsUp() {
    const overlay = doc.getElementById('boot-overlay');
    if (overlay) {
      const style = typeof getComputedStyle === 'function' ? getComputedStyle(overlay) : null;
      const overlayHidden = (style && style.display === 'none') || (overlay.style && overlay.style.display === 'none');
      if (!overlayHidden) return true;
    }
    // The between-round draft ("Pick one") owns the player's reading while it is open: a card
    // seated under it burns its read clock unseen, and a sticky round card bleeds through the
    // hand. Its truth is the element too — the view destroys its root on close.
    if (typeof doc.querySelector === 'function' && doc.querySelector('[data-pilot-cards]')) return true;
    return false;
  }

  let veilWatch = null;
  function stopVeilRecheck() {
    if (veilWatch) veilWatch.stop();
  }
  /** While the veil covers the arena, re-ask on a slow beat of the UI frame clock — a card held
   *  there must still seat promptly when it lifts, whichever route lifted it. */
  function armVeilRecheck() {
    if (veilWatch) return;
    const watch = { wait: 0, stop: null, off: null };
    watch.stop = () => {
      if (veilWatch === watch) veilWatch = null;
      veilWatchStops.delete(watch.stop);
      if (watch.off) { const off = watch.off; watch.off = null; off(); }
    };
    veilWatch = watch;
    veilWatchStops.add(watch.stop);
    watch.off = onUiFrame((now, uiDt) => {
      watch.wait += Number.isFinite(uiDt) ? uiDt : 0;
      if (watch.wait < 0.25) return true;
      watch.wait = 0;
      if (!veilIsUp() || cards.size === 0) {
        stopVeilRecheck();
        seatNext();
        return false;
      }
      seatNext();
      return true;
    });
  }

  /** Fill the seat from the wait list: oldest first, dropping anything whose read window already closed. */
  function seatNext() {
    if (visibleRecord()) return;
    if (!cards.size) return;
    if (laneHeld) return;
    if (veilIsUp()) { armVeilRecheck(); return; }
    for (const rec of cards.values()) {
      if (rec.status === 'visible') return;
      const remaining = rec.until == null ? ttlMs : rec.until - wallNow();
      if (remaining <= 0) { retireCard(rec.card.id); continue; }
      seatVisible(rec, { remainingMs: remaining });
      return;
    }
  }

  /**
   * #1361: the centre banner took the teaching voice. Take the card on the glass back to the head
   * of the wait list, and seat nothing until the banner leaves; then the held card comes straight
   * back with a fresh read clock (it was interrupted, not read).
   */
  function applyLaneHold() {
    if (!laneHeld) { seatNext(); return; }
    const rec = visibleRecord();
    if (!rec) return;
    detachRecord(rec);
    rec.status = 'queued';
    rec.until = null;
    // Keep it first in offer order so it, not a later card, takes the seat back.
    cards.delete(rec.card.id);
    const rest = [...cards.entries()];
    cards.clear();
    cards.set(rec.card.id, rec);
    for (const [id, other] of rest) cards.set(id, other);
    clearTeachLaneRect();
  }
  onLaneHoldChanged = applyLaneHold;

  /** Release one card: its seat, its clock and its element. The lesson's memory is untouched. */
  function retireCard(id, silent = false) {
    const rec = cards.get(clean(id));
    if (!rec) return false;
    cards.delete(rec.card.id);
    detachRecord(rec);
    if (rec.status === 'visible') {
      if (!silent) bus?.emit?.('swarm:teachRetired', { verb: rec.card.mechanic });
      seatNext();
      // No successor took the seat: the glass is empty now (the fade is cosmetic).
      if (!visibleRecord()) clearTeachLaneRect();
    }
    return true;
  }

  /**
   * Hand one card to the lane. It seats at once when the seat is free and the veil is up, else
   * it waits in offer order — behind the loading veil nothing seats at all.
   */
  const offer = (raw) => {
    const verb = isSwarmRun(state) && swarmTeachingVerb(clean(raw?.mechanic));
    if (verb && loadCrucibleMeta().verbsDone[verb] >= 3) return 'spent';
    const verdict = offerTeachingCard(raw);
    if (verdict !== 'accept') return verdict;
    const rec = {
      card: {
        id: clean(raw.id),
        mechanic: clean(raw.mechanic),
        kicker: clean(raw.kicker),
        title: clean(raw.title),
        line: clean(raw.line),
        detail: clean(raw.detail),
        repeat: raw.repeat === true,
        sticky: raw.sticky === true,
      },
      status: 'queued',
      el: null, timer: null, exitTimer: null, settleCancel: null, shownAt: null, until: null,
      // On the record before the first seatNext below: a card that seats inside offer() must
      // already carry its save's token for the lesson-shown report.
      saveToken: raw.saveToken ?? null,
    };
    cards.set(rec.card.id, rec);
    seatNext();
    return 'shown';
  };

  /**
   * Its mechanic was performed: retire every live card teaching it (seated or waiting) and spend
   * the lesson for the session. Returns false when no card was teaching it — callers that need
   * "the press itself spends the lesson" (the power caption) must use spend() after the offer,
   * because the offer is what a first press exists to produce.
   */
  const used = (mechanic) => {
    const key = clean(mechanic);
    if (!key) return false;
    let retired = false;
    for (const rec of [...cards.values()]) {
      if (rec.card.mechanic !== key) continue;
      retireCard(rec.card.id);
      retired = true;
    }
    if (retired) markTeachingMechanicUsed(key);
    return retired;
  };

  /** The mechanic is a fact the player demonstrated, whether or not a card was live to retire. */
  const spend = (mechanic) => markTeachingMechanicUsed(mechanic);

  /** A run boundary empties the glass but keeps the session memory — that is what makes Again quiet. */
  const clearGlass = () => {
    // A first lesson still waiting its turn was never on the glass: it has not been taught yet.
    const lesson = cards.get(FIRST_TELEKINESIS_ID);
    if (lesson?.shownAt === null) seen.delete(FIRST_TELEKINESIS_ID);
    // Newest first, so clearing the glass never seats a waiting card for an instant on its way out.
    for (const id of [...cards.keys()].reverse()) retireCard(id, true);
  };

  // A re-mount (ui.init on a new game) puts every carried card back in the wait list with the read
  // time it has left; the fresh seat then fills in offer order. Behind a veil they stay held.
  for (const rec of [...cards.values()]) {
    if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
    rec.el = null;
    if (rec.status === 'visible') rec.status = 'queued';
  }
  seatNext();

  const isSwarmRun = (st) => !!(st && st.run && st.run.kind === 'survival' && st.run.ruleset === SWARM_RULESET);
  const retireMechanics = (list) => {
    for (const m of list) { spend(m); used(m); }
  };
  const isHostileVictim = (victimId, flag) => {
    if (victimId == null || (state && state.playerId != null && victimId === state.playerId)) return false;
    if (flag === true) return true;
    const victim = state?.entities?.get?.(victimId);
    if (!victim) return flag !== false;
    if (victim.type !== 'ship' && victim.type !== 'drone') return false;
    const player = state?.playerId != null ? state.entities?.get?.(state.playerId) : null;
    if (player && player.team != null && victim.team != null && victim.team === player.team) return false;
    return true;
  };

  const unsubs = [];
  // A window resize re-flows the lane while a card is up: read its box again at that moment (an
  // event, not a frame tick), so the halo's reservation never goes stale under a live card.
  const view = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  if (view && typeof view.addEventListener === 'function') {
    const onResize = () => { if (visibleRecord()) measureLane(); };
    view.addEventListener('resize', onResize, { passive: true });
    unsubs.push(() => { try { view.removeEventListener('resize', onResize); } catch { /* gone */ } });
  }
  // fh2-refvid-07 §A7 stage walk: while a telekinesis lesson is on the glass, its line follows
  // the cast (drawing -> holding -> aiming -> back to the opening line on cancel). One state
  // read per UI frame only while that card is visible; a thrown cast retires it through the
  // telekinesis:cast handler, so the learned mechanic never teaches again this session.
  unsubs.push(onUiFrame(() => {
    const rec = visibleRecord();
    if (!rec || rec.card.mechanic !== SWARM_TEACH_MECHANIC.telekinesis) return true;
    const line = telekinesisStagePrompt(telekinesisStage(state), getPromptDevice(), state);
    if (!line || line === rec.card.line) return true;
    rec.card.line = line;
    const el = rec.el && typeof rec.el.querySelector === 'function' ? rec.el.querySelector('.sf-teach__line') : null;
    if (el) el.textContent = line;
    return true;
  }));
  if (view && typeof view.addEventListener === 'function') {
    const onTargetKey = (e) => {
      if (!e || e.code !== 'Tab' || e.shiftKey || e.repeat) return;
      const alreadyLocked = !!(state?.player?.targetId != null && state.player.targetKind !== 'object');
      const playerEntity = state?.playerId != null ? state?.entities?.get?.(state.playerId) : null;
      const predicted = !alreadyLocked && playerEntity?.pos
        ? selectNext(state, 'hostile', null, state.player?.selectCycle)?.id != null : false;
      if (!alreadyLocked && !predicted) return;
      retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
    };
    view.addEventListener('keydown', onTargetKey, { capture: true, passive: true });
    unsubs.push(() => { try { view.removeEventListener('keydown', onTargetKey, { capture: true }); } catch { /* gone */ } });
  }
  if (bus && typeof bus.on === 'function') {
    // A first-sighting lesson arrives from the sim (survivalAnnounce emits it inside Swarm instead
    // of a voice line) so the three teachers can be sequenced at one door.
    unsubs.push(bus.on('swarm:teach', (p) => {
      if (!p || typeof p !== 'object') return;
      // A card that names a verb shows that verb's live key from the binding map, never a typed key.
      if (p.verb) {
        offer({ ...p, kicker: verbChip(state, clean(p.verb), clean(p.kicker) || 'Rope') });
      } else offer(p);
    }));
    unsubs.push(bus.on('swarm:targetLocked', () => {
      retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
    }));
    unsubs.push(bus.on('tether:latched', (p) => {
      if (!p || p.targetId == null) return;
      if (p.sourceId != null && state?.playerId != null && p.sourceId !== state.playerId) return;
      if (state?.entities?.get && !state.entities.get(p.targetId)) return;
      retireMechanics([SWARM_TEACH_MECHANIC.rope, SWARM_TEACH_MECHANIC.tether]);
      const taught = taughtCatchMechanic(p);
      if (taught) retireMechanics([taught]);
    }));
    unsubs.push(bus.on('tether:broken', (p) => {
      if (state?.playerId != null && p?.targetId === state.playerId && p.ownerId != null && p.ownerId !== state.playerId) {
        used('counter:tether_control_raider');
      }
    }));
    unsubs.push(bus.on('entity:killed', (p) => {
      if (cards.size && p?.lootTableId && p.killerId === state?.playerId) used(`counter:${p.lootTableId}`);
    }));
    unsubs.push(bus.on('bulletTime:start', () => {
      // Opening the cast no longer retires the telekinesis lesson: the card now walks the
      // drawing -> holding -> aiming stages and retires only on a real throw
      // (telekinesis:cast below). The power caption still retires on first entry.
      retireMechanics([SWARM_TEACH_MECHANIC.power('telekinesis')]);
    }));
    unsubs.push(bus.on('telekinesis:cast', (p) => {
      if (p && typeof p.thrown === 'number' && p.thrown <= 0) return;
      retireMechanics([SWARM_TEACH_MECHANIC.telekinesis, SWARM_TEACH_MECHANIC.power('telekinesis')]);
    }));
    unsubs.push(bus.on('massline:throw', (p) => {
      if (p && p.cut && p.cut.accepted === false) return;
      retireMechanics([SWARM_TEACH_MECHANIC.ropeThrow, SWARM_TEACH_MECHANIC.throw]);
    }));
    unsubs.push(bus.on('tether:whipImpact', (p) => {
      if (!p || typeof p !== 'object') return;
      if (!isHostileVictim(p.victimId)) return;
      retireMechanics([SWARM_TEACH_MECHANIC.throwHit, SWARM_TEACH_MECHANIC.throw]);
    }));
    unsubs.push(bus.on('combat:collisionConsequence', (p) => {
      if (!p || typeof p !== 'object') return;
      const prov = p.provenance;
      if (!prov || !isPlayerThrowTag(prov.tag)) return;
      if (state?.playerId != null && prov.actorId !== state.playerId) return;
      if (!isHostileVictim(p.targetId, p.targetHostile)) return;
      retireMechanics([SWARM_TEACH_MECHANIC.throwHit, SWARM_TEACH_MECHANIC.throw]);
      if (prov.tag === 'telekinesis') {
        retireMechanics([SWARM_TEACH_MECHANIC.telekinesis, SWARM_TEACH_MECHANIC.power('telekinesis')]);
      }
    }));
    unsubs.push(bus.on('fields:deployed', (p) => {
      if (!p || p.npc || p.planted || state?.playerId == null) return;
      const deployment = state.fields?.deployed?.[p.fieldId];
      const ownerMatches = p.sourceId === state.playerId
        || state.entities?.get?.(p.sourceId)?.ownerId === state.playerId;
      if (!ownerMatches) return;
      if (p.kind === 'repulsor' && deployment?.powerVerb === 'shove') {
        retireMechanics([SWARM_TEACH_MECHANIC.power('shove')]);
      } else if (p.kind === 'well' && deployment?.powerVerb === 'pull') {
        retireMechanics([SWARM_TEACH_MECHANIC.power('pull')]);
      }
    }));
    unsubs.push(bus.on('run:waveStarted', (p) => {
      const wave = p && Number.isInteger(p.wave) ? p.wave : null;
      if (wave == null) return;
      const keepBrief = `swarm:brief:${wave}`;
      const keepRound = `swarm:round:${wave}`;
      // #1361: a round boundary leaves only this round's own lesson: an old round's card, a lesson
      // or a first-use caption from the last round would otherwise teach a second verb beside it.
      for (const id of [...cards.keys()]) {
        if ((id.startsWith('swarm:brief:') && id !== keepBrief && !id.startsWith(`${keepBrief}:`))
          || (id.startsWith('swarm:round:') && id !== keepRound)
          || id.startsWith('swarm:lesson:')
          || (isSwarmRun(state) && id.startsWith('firstuse:'))) {
          retireCard(id);
        }
      }
      const retry = retryCounter;
      retryCounter = null;
      if (retry && isSwarmRun(state) && state.run.arenaId === retry.arenaId && state.run.seed === retry.seed) {
        // Take this round's existing line once. It expires on the normal reading
        // clock, even if the enemy belongs to a later round.
        offer({ id: keepRound, mechanic: `counter:${retry.foe.enemyId}`, repeat: true,
          kicker: `Last run · ${retry.foe.name}`, line: swarmRetryCounterLine(retry.foe, retry.arenaId) });
      } else if (isSwarmRun(state) && wave >= 1 && wave <= SWARM_TEACHING_LADDER_ROUNDS) {
        const card = buildSwarmRoundCard(state, wave);
        if (card) offer(card);
      }
    }));
    // TEACH-1: Adventure's first-use hints come through the same one door. Onboarding and the
    // tether heads emit hud:firstUse only after their once-per-save player.hints gate passes, so
    // a hint the save already knows never reaches the lane at all — the lane's own session memory
    // only dedupes inside the session. Nothing here anchors to a body any more: one card at a time
    // in the margin, retired on its read clock, never over the fight — the lane's sequencing is
    // the whole point of feeding it. The hud.js floating string and its toast fallback are gone.
    unsubs.push(bus.on('hud:firstUse', (p) => {
      if (!p || typeof p !== 'object') return;
      const verbId = clean(p.verbId);
      if (!verbId || !p.text) return;
      // #1361: inside the Swarm ladder the round card is the one verb card. A generic first-use
      // caption ("Hold F to rope…") would teach a second verb in the same column; the ladder
      // teaches each verb in its own round, so the caption stays out (and stays unspent).
      if (isSwarmRun(state) && Number.isInteger(state.run.wave) && state.run.wave >= 1
        && state.run.wave <= SWARM_TEACHING_LADDER_ROUNDS) return;
      if (verbId === 'firstHostileLocked') {
        retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
        return;
      }
      if (verbId === 'firstHostileLock' || verbId === 'firstHostileBox') {
        const lock = verbId === 'firstHostileLock';
        const saveToken = p.saveToken ?? null;
        // The persisted hint owns re-offers across loads and relaunches. Legacy saves lack a token.
        if (!lock && p.reoffer === true && (saveToken === null || p.shown !== false)) return;
        const device = getPromptDevice();
        const key = verbChipKey(state, lock ? 'cycleTarget' : 'telekinesis');
        const line = lock
          ? (device === 'touch' ? 'Tap an enemy to lock it, and your guns lead it.'
            : device === 'gamepad' ? `Hold ${gamepadGlyphForName('l1', getGamepadGlyphSet())} and flick the right stick toward an enemy to lock it.`
              : `Press ${key} to lock the next enemy, and your guns lead it.`)
          : (device === 'touch' ? 'Tap Telekinesis to box targets. Drag Fire and lift to throw.'
            : device === 'gamepad' ? (key ? `Press ${key} to box targets, then release ${verbChipKey(state, 'fire') || 'Fire'} to throw.` : 'Box targets, then aim and throw.')
              : telekinesisStagePrompt('enemies', device) || `Drag ${key} to box targets. Drag left mouse and release to throw.`);
        if (!lock) retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
        // The save's hint flag only covers one save. The telekinesis lesson also keeps the session
        // memory, so a second new game never teaches it again to a pilot who saw it or has thrown.
        offer({ id: lock ? `firstuse:${verbId}` : FIRST_TELEKINESIS_ID,
          mechanic: lock ? SWARM_TEACH_MECHANIC.lock : SWARM_TEACH_MECHANIC.telekinesis,
          kicker: lock ? 'TARGET' : 'TELEKINESIS', line, sticky: true, repeat: lock, saveToken });
        return;
      }
      offer({ id: `firstuse:${verbId}`, kicker: 'FIRST USE', line: p.text });
    }));
    // A new run empties the glass; the session memory is what keeps Again quiet.
    unsubs.push(bus.on('run:started', (p) => {
      if (retryCounter && (p?.ruleset !== SWARM_RULESET || p.seed !== retryCounter.seed)) retryCounter = null;
      clearGlass();
    }));
    unsubs.push(bus.on('run:ended', () => clearGlass()));
    unsubs.push(bus.on('run:resultsReady', () => clearGlass()));
    unsubs.push(bus.on('game:exitToMenu', () => { retryCounter = null; clearGlass(); }));
    unsubs.push(bus.on('game:startFailed', () => { retryCounter = null; }));
    // The player can finally see the arena: seat everything that was offered behind the veil.
    unsubs.push(bus.on('ui:loadingHidden', () => seatNext()));
    // A new load covers the arena again (Again is a fresh scene build); seating re-reads the
    // overlay itself, so there is nothing to re-arm here — the recheck tick handles the rest.
    unsubs.push(bus.on('game:new', () => seatNext()));
  }

  return {
    offer,
    used,
    spend,
    /** Retire one card (or the oldest live one). The lesson's memory is untouched. */
    retire(id = null) {
      if (id != null) return retireCard(id);
      const [first] = [...cards.keys()];
      return first != null ? retireCard(first) : false;
    },
    visibleId: visibleTeachingCardId,
    queuedIds: queuedTeachingCardIds,
    liveIds: liveTeachingCardIds,
    laneEl,
    destroy() {
      if (onLaneHoldChanged === applyLaneHold) onLaneHoldChanged = null;
      for (const off of unsubs) if (typeof off === 'function') off();
      // The SEAT goes; the cards and the memory stay, so a re-mount can re-seat them. Elements are
      // dropped without the exit beat — the document they were seated in is going away itself.
      for (const rec of cards.values()) {
        if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
        if (rec.exitTimer) { clearTimeout(rec.exitTimer); rec.exitTimer = null; }
        if (rec.settleCancel) { const cancel = rec.settleCancel; rec.settleCancel = null; cancel(); }
        rec.el = null;
      }
      // This seat's document is going away: no card of it is on the glass any more.
      clearTeachLaneRect();
      // The veil watch belongs to THIS lane's closures: a stale tick must not outlive the mount
      // (the re-mount re-arms it on the next seatNext when the veil is still up).
      stopVeilRecheck();
    },
  };
}

let mounted = null;

/**
 * #1361: the centre round banner is (true) or is no longer (false) asking the round's question.
 * While it is, the lane yields: one teaching voice on the glass at a time. Edge-triggered; a
 * repeated value is free.
 */
export function holdSwarmTeachingLane(on) {
  const next = !!on;
  if (next === laneHeld) return;
  laneHeld = next;
  if (onLaneHoldChanged) onLaneHoldChanged();
}

/** Test/introspection seam: true while the lane yields to the centre banner. */
export function swarmTeachingLaneHeld() {
  return laneHeld;
}

/** The live teaching lane, or null before uiRoot mounts it (headless, tests, a dead document). */
export function getSwarmTeaching() {
  return mounted;
}

/**
 * uiRoot's mount point. A re-init REPLACES the lane in place: the old bus handlers come off and
 * the old seat is released, then whatever is still live is re-seated in the new document.
 */
export function installSwarmTeaching(ctx = {}) {
  if (mounted) mounted.destroy();
  mounted = mountSwarmTeaching(ctx);
  return mounted;
}

export function releaseSwarmTeaching() {
  if (mounted) mounted.destroy();
  mounted = null;
}

/**
 * The one call site a presenter uses to teach something inside a Swarm run. Answers 'shown' |
 * 'spent' | 'duplicate'; a lane that is not mounted answers 'duplicate' and draws nothing.
 */
export function teachSwarmCard(card) {
  return mounted ? mounted.offer(card) : 'duplicate';
}

/** A mechanic was used: retires its live card and spends the lesson. False when nothing taught it. */
export function useSwarmMechanic(mechanic) {
  return mounted ? mounted.used(mechanic) : false;
}
