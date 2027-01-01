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
//   • The arbiter seats the lesson below danger and above Kiln, radio and receipts.
//     Its reading time stops while a warning owns the floor.
//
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
// ── The round lesson (PLAY-TEACH-BY-DOING, 2026-12-20) ─────────────────────────────────────────
//
// The first nine rounds each teach ONE tool (none in round 5), and not from the margin: the lesson
// (src/data/swarmTeaching.js SWARM_ROUND_LESSONS) is armed when its round starts and shows only while
// the moment that makes it win is on screen — three Wasps inside one box, a Dart, a Lancer in view —
// standing beside that subject through the camera's projection, in eight words that name the live
// control. It clears the instant the pilot does it, and a profile that has done the verb once never
// sees it again. While it speaks, lane cards wait: one instruction on the glass at a time.
//
// The Rope is the exception (PLAY-ROPE-FIRST-LESSON). It is learned when a wreck sticks to the haul,
// not when F is pressed, so its row keeps the first rounds until one has, and the other tools' lines
// wait for a later run. Its last line, "F lets go.", belongs to no round (`sideLessons`): it stands
// beside the haul once three ships are stuck, and whatever else is on the glass makes way for it.
//
// Three more like it (PLAY-ROPE-SECOND-TRY) are for the pilot who gets stuck, each once a run: he swings
// and hits nothing, his first haul is gone and he has not thought of roping a wreck, or a haul bounced off
// a ship that would break if he let go at it. A pilot none of that happens to never sees them.
//
// ── Why the state is module-level, not owned by the mount ────────────────────────────────────
//
// `ui.init()` runs again for every new game — a fresh HUD, a fresh DOM — and Again is exactly
// that: a new game. Anything a mount owns dies there, which would wipe the session memory (and
// the card on the glass) at the precise moment this packet is about. So the memory AND the cards
// still inside their read window live at module scope: `installSwarmTeaching` re-binds the lane
// to the new document and re-seats whatever is still live. One lane exists at a time.
//
// Ownership: read-only presentation. It never writes state.run and never emits a gameplay intent.

import { bindToolUses, loadCrucibleMeta } from '../systems/survivalRecords.js';
import { ensureStyle } from './kit/style.js';
import { projectHullRim } from './flightViewProjection.js';
import {
  swarmTeachingVerb,
  isPlayerThrowTag,
  swarmRoundLesson,
  SWARM_BOUNCE_LESSON,
  SWARM_FIRST_FACTS,
  SWARM_HAUL_LESSON,
  SWARM_HAUL_LESSON_AT,
  SWARM_LESSON_DONE_AFTER,
  SWARM_ROPE_LESSON_ROUNDS,
  SWARM_SWING_LESSON,
  SWARM_SWING_LESSON_AFTER_S,
  SWARM_TOW_LESSONS,
  SWARM_WRECK_LESSON,
  SWARM_TEACHING_TTL_S,
  SWARM_TEACH_MECHANIC,
  SWARM_TEACH_MECHANIC_BY_ENEMY,
} from '../data/swarmTeaching.js';
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { SWARM_CHARACTER_SHEET } from '../data/swarmCharacter.js';
import { TELEKINESIS_REFERENCE_AREA_WU2 } from '../data/telekinesis.js';
import { displayedPlayerLine } from '../core/inputCapture.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { HAZARD_SPOTS_BY_ARENA, SHIELD_BELL, hazardTotemKind } from '../data/hazardTotems.js';
import { isFlungRelease } from '../combat/masslinePayload.js';
import { CRUCIBLE_RUPTURE, firePotClearance, firePotDamage, isFirePot } from '../data/redBarrel.js';
import { acquisitionDisplayTarget, latchTargetWithinReach, lineAcquisition } from './line/model.js';
import { tutorialHintsOn } from '../onboarding/firstUse.js';
import { gamepadGlyphForAction, getPromptDevice, getGamepadGlyphSet } from './bindings.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { gamepadGlyphForName } from '../systems/gamepad.js';
import { nearestSelectableHostile } from '../combat/targetSelect.js';
import { controlPrompt, telekinesisControls, telekinesisStage, telekinesisStagePrompt, verbChip, verbChipKey } from './controlPrompts.js';
import { reducedMotion, settle } from './kit/motion.js';
import { injectOrrery } from './orrery/tokens.js';
import { POWER_SLOT, liveTeachVerb, railPowerReady } from './powerRail.js';
import { afterLayout, cancelHudSize, flightWarningByState, requestHudSize } from './hudAvoidRects.js';
import { teachLaneRect } from './threatHalo.js';
import { claimVoice, releaseVoice, voiceFloorIsDanger } from './calloutVoice.js';
import { CHANNEL_PRIORITY } from './voiceArbiter.js';
import { onUiFrame } from './uiFrameClock.js';
import { ropeReachWu } from './fightGlass.js';
import { withinLatchReach } from '../combat/attachments.js';
import { massSeedStakeReach } from '../systems/massSeed.js';
import { playerFieldRadius } from '../core/fields/fieldReadModel.js';
import { ONE_FEEL } from '../data/swarmFeelProfile.js';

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
/** The id of the round lesson's element — the words that stand beside their subject in the fight. */
export const LESSON_PIN_ID = 'sf-teach-pin';
/** How long the exit fade runs once a card retires. The seat is free at once; the fade is cosmetic. */
export const SWARM_TEACHING_EXIT_MS = 180;

/** The card Adventure's first telekinesis moment offers (onboarding's firstHostileBox hint). */
const FIRST_TELEKINESIS_ID = 'firstuse:firstHostileBox';

/** Re-exported so a caller names a mechanic from the same table the lane retires it with. */
export { SWARM_TEACH_MECHANIC };

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}



/** True for a Swarm arena debris body (rock or wreck) — the floor's ammunition. */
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

// ── the round lesson: words beside the thing they are about ───────────────────────────────────

/** The live glyph for a binding on this device (controlPrompts; a phone names its button). */
function lessonGlyph(state, action, device, touchWord) {
  if (!action) return '';
  if (device === 'touch') return touchWord || '';
  return verbChipKey(state, action) || '';
}

/**
 * The lesson's words for this device, split so the presenter can draw each control as a keycap:
 * `[{ key: 'RMB' }, { text: ' — box them.' }]`. A step can also select a Crucible line on the Rope row.
 * A device with no glyph for the control keeps the words and loses the cap, never a typed key.
 */
export function swarmLessonParts(state, lesson, step = 'lines', device = getPromptDevice()) {
  const pot = lesson?.crucible?.[step === 'short' && device === 'touch' ? 'slide' : step];
  const table = step === 'then' && lesson?.aiming && telekinesisStage(state) === 'aiming'
    ? lesson.aiming : lesson?.[step];
  if (!table && !pot) return [];
  const cast = lesson.stage === 'tkHeld' && telekinesisControls(state, device);
  let template = pot || table[device] || table.kbm || '';
  if (cast && step === 'then') {
    if (!cast.fire) template = cast.cancel ? '{cancel} Cancel.' : '';
    else if (!cast.cancel) template = template.split(' {cancel}')[0];
  }
  const glyphs = cast ? { key: cast.box, fire: cast.fire, cancel: cast.cancel }
    : { key: lessonGlyph(state, lesson.action, device, lesson.touchWord) };
  if (pot || SWARM_TOW_LESSONS.includes(lesson)) {
    glyphs.key = controlPrompt('tether', device, state);
    // The flight overlay labels the gun pad "Gun". Its drag aims and fires.
    glyphs.fire = device === 'touch' ? 'Gun' : controlPrompt('fire', device, state);
    if ((step === 'short' || step === 'reel') && device !== 'touch') {
      const action = step === 'short' ? 'reelOut' : 'reelIn';
      glyphs.reel = device === 'gamepad' ? gamepadGlyphForAction(action) : resolveActionLabel(state, action);
    }
  }
  const parts = [];
  const re = /\{(key|fire|cancel|reel)\}/g;
  let at = 0;
  let m;
  while ((m = re.exec(template))) {
    if (m.index > at) parts.push({ text: template.slice(at, m.index) });
    if (glyphs[m[1]]) parts.push({ key: glyphs[m[1]] });
    at = m.index + m[0].length;
  }
  if (at < template.length) parts.push({ text: template.slice(at) });
  // A dropped cap must not leave a dangling separator at the start of the line.
  if (parts.length && parts[0].text != null) {
    parts[0] = { text: parts[0].text.replace(/^\s*(?:[—·]\s*)?/, '') };
    if (!parts[0].text) parts.shift();
  }
  return parts;
}

/** The lesson line as plain words (the keycap text inline) — the accessible name and the tests' read. */
export function swarmLessonLine(state, lesson, step = 'lines', device = getPromptDevice()) {
  return swarmLessonParts(state, lesson, step, device)
    .map((p) => (p.key != null ? p.key : p.text)).join('').replace(/\s+/g, ' ').trim();
}

/** The binding a power lesson presses, by rail slot — a cooling or unfitted power is not offered. */
const LESSON_POWER_SLOT = Object.freeze({
  pull: POWER_SLOT.pull, shove: POWER_SLOT.shove, pin: POWER_SLOT.pin, bomb: POWER_SLOT.bomb, rig: POWER_SLOT.rig,
});

/** Pressed once and spent. A Bomb and a Plow have a second press to come, so their words see the key go quiet. */
const ONE_PRESS = new Set(['pull', 'shove', 'pin']);

/** Wasps that fit inside one telekinesis box: the reference box (160 WU square) around any one of them. */
const BOX_HALF_WU = Math.sqrt(TELEKINESIS_REFERENCE_AREA_WU2) / 2;
/** A Pull footprint, for "bunch them": three hostiles this close together are one throw. */
const PACK_RADIUS_WU = 130;
/** Rocks close enough to the bow for the Plow to gather. */
const PLOW_REACH_WU = 240;
/** Three words are read in this many game seconds: a body must be in the tool's reach by then. */
const LESSON_READ_S = 0.6;
/** How long a lesson outlives the moment that raised it, so it does not flicker as bodies drift. */
const LESSON_GRACE_S = 1.2;
/** The situation is re-read four times a second; the words follow their subject every frame. */
const LESSON_BEAT_S = 0.25;
/** What the words stand beside when the crate is gone: anything the Rope would take. */
const LOOSE_SUBJECT = Object.freeze({ subject: 'ropeRock' });
/** The words stay by one loose body this long at least, and until the Rope's aim has rested on another. Game seconds. */
const LOOSE_STAND_S = 2;
const LOOSE_SETTLE_S = 1;
/** The least room, px, the words leave round the middle of the pilot's ship. */
const SHIP_CLEAR_PX = 16;
/** The haul may swing past behind the words for this long before they move off it. Game seconds. */
const BALL_PASS_S = 0.4;
/** The haul's own word (LITTERING, LARCENY) has the space beside the ball this long, in game seconds. */
const HAUL_WORD_S = 0.8;
/** And this long where a haul let go has burst. */
const HAUL_BURST_WORD_S = 1.2;

function enemyIdOf(e) {
  return e && e.data && typeof e.data.lootTableId === 'string' ? e.data.lootTableId : '';
}

function hostileKind(e, player, playerId) {
  if (!e?.pos || e.alive === false || e.id === playerId || (e.type !== 'ship' && e.type !== 'drone')
    || e.data?.propRole === 'spill_crate' || (player.team != null && player.team === e.team)) return '';
  return enemyIdOf(e);
}

function dist2(a, b) {
  const dx = a.pos.x - b.pos.x;
  const dz = a.pos.z - b.pos.z;
  return dx * dx + dz * dz;
}

/** Will this body, coming on as it is, be within `reach` of the ship by the time the words are read? */
function inReachWhenRead(e, player, reach) {
  const dx = e.pos.x - player.pos.x;
  const dz = e.pos.z - player.pos.z;
  const d = Math.hypot(dx, dz);
  const closing = -(((e.vel?.x || 0) - (player.vel?.x || 0)) * dx + ((e.vel?.z || 0) - (player.vel?.z || 0)) * dz) / (d || 1);
  return d - Math.max(0, closing) * LESSON_READ_S <= reach;
}

function nearest(list, from, accept, min = 1) {
  let count = 0;
  let best = null;
  let bestD = Infinity;
  for (const e of list) {
    if (!accept(e)) continue;
    count++;
    const d = dist2(e, from);
    if (d < bestD) { bestD = d; best = e; }
  }
  return count >= min ? best : null;
}

/**
 * A dead ship lying about: the piece of it that can stick, and on no haul now. The page is told neither of
 * those outright, only what the piece is and that one aboard has no collider (src/render/haulPresentation.js).
 */
function isLooseWreck(e) {
  const data = e && e.type === 'wreck' && e.alive !== false && e.pos && e.collides !== false ? e.data : null;
  return !!data && Number.isFinite(data.killedAt) && data.playerWreck !== true && data.collisionTearOff !== true
    && (data.fracturePiece == null || data.fracturePiece === 'remainder');
}

// The front needs time to cross the fuse radius. Test the chosen Dart, never
// the whole pack, while its pin follows it between lesson beats.
function canStillShove(state, rl, id) {
  const dart = state.entities.get(id);
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.pos || hostileKind(dart, pilot, state.playerId) !== 'detonator_dart'
    || dart.occupantGeneration !== rl.dartLife || ropedId(state) === id) return false;
  if (rl !== roundLesson && !(dart.data?.dartLessonUntilTick > state.tick)) return false;
  const fuse = dart.data?.detonator?.triggerRange;
  if (!(fuse > 0)) return true;
  const dx = dart.pos.x - pilot.pos.x, dz = dart.pos.z - pilot.pos.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= fuse) return false;
  const closing = (dx * ((pilot.vel?.x || 0) - (dart.vel?.x || 0))
    + dz * ((pilot.vel?.z || 0) - (dart.vel?.z || 0))) / distance;
  return closing >= 0 && distance - closing * ONE_FEEL.shove.punchS * fuse / rl.reach > fuse;
}

/** The body on the pilot's Rope, or null. The picture's own line may lag the simulation's by a frame or two. */
function ropedId(state) {
  const tether = state?.player?.tether;
  return displayedPlayerLine(state)?.targetId ?? (tether?.active ? tether.targetId : null) ?? null;
}

/** The biggest group of `list` around one member, by `inside(member, other)`. Ids, or [] below `min`. */
function bestGroup(list, min, inside) {
  if (list.length < min) return [];
  // Keep the first maximum on ties. Only materialize the winning group.
  let best = null, max = min - 1;
  for (const a of list) {
    let count = 0;
    for (const b of list) if (inside(a, b)) count++;
    if (count > max) { max = count; best = a; }
    if (max === list.length) break;
  }
  const ids = [];
  if (best) for (const b of list) if (inside(best, b)) ids.push(b.id);
  return ids;
}

/**
 * Where the lesson's subject is right now, or null when the moment that makes it win is not on the
 * floor. Answers the ids the words stand beside (their centroid is the anchor). Pure over `state`.
 * `coreId` is the body the haul is stuck to, as the last `haul:grew` named it.
 */
export function swarmLessonSubject(state, lesson, coreId = null) {
  if (!lesson) return null;
  if (lesson.subject === 'haul') {
    // When the ship in the middle dies, the Rope passes to its wreck before the next haul:grew says so.
    const core = state.entities?.get?.(coreId);
    const id = core && core.alive !== false ? coreId : displayedPlayerLine(state)?.targetId;
    return id != null ? [id] : [];
  }
  const player = state?.playerId != null ? state.entities?.get?.(state.playerId) : null;
  if (!player?.pos || typeof state.entities.values !== 'function') return null;
  const one = e => e ? [e.id] : [];
  const kind = e => hostileKind(e, player, state.playerId);
  const near = (id, reach) => nearest(state.entities.values(), player,
    e => kind(e) === id && (reach === undefined || inReachWhenRead(e, player, reach)));
  switch (lesson.subject) {
    case 'ropeRock': {
      // The acquisition receipt already names the winner. No floor scan.
      const sel = state.masslineAcquisition?.selected;
      const target = sel?.status === 'ready' && sel.targetId != null ? state.entities.get(sel.targetId) : null;
      return target?.pos && target.alive !== false ? [target.id] : [];
    }
    case 'spillCrate':
      for (const e of state.entities.values()) {
        if (e?.pos && e.alive !== false && e.data?.propRole === 'spill_crate' && !rockIsSwarmDebris(e)
          && latchTargetWithinReach(state, player, e)) return [e.id];
      }
      return [];
    case 'dart': return one(near('detonator_dart', playerFieldRadius('repulsor', player, state)));
    case 'bruiser': return one(near('bruiser_brawler'));
    case 'lancer': return one(near('lancer_sniper', massSeedStakeReach(player, state)));
    case 'hooker': return one(near('tether_control_raider') || near('bruiser_brawler'));
    case 'pack':
    case 'waspPack': {
      const wasps = lesson.subject === 'waspPack';
      const pack = [];
      for (const e of state.entities.values()) {
        const id = kind(e);
        if (id && (!wasps || id === 'wasp_swarmer')) pack.push(e);
      }
      return bestGroup(pack, 3, wasps
        ? (a, b) => Math.abs(a.pos.x - b.pos.x) <= BOX_HALF_WU && Math.abs(a.pos.z - b.pos.z) <= BOX_HALF_WU
        : (a, b) => dist2(a, b) <= PACK_RADIUS_WU * PACK_RADIUS_WU);
    }
    case 'rocks':
      return one(nearest(state.entities.values(), player, e => e?.pos && e.alive !== false
        && rockIsSwarmDebris(e) && dist2(e, player) <= PLOW_REACH_WU * PLOW_REACH_WU, 2));
    default: return [];
  }
}

/** The second line's moment: the box is closed (time almost stops), or the Line is loaded. */
function lessonStageHolds(state, stage) {
  if (stage === 'tkHeld') { const st = telekinesisStage(state); return st === 'holding' || st === 'aiming'; }
  if (stage === 'lineLoaded') return !!displayedPlayerLine(state);
  return false;
}

/** A power lesson waits while its power is cooling, unfitted or locked: never ask for a dead key. */
function lessonPowerReady(state, lesson) {
  const slot = LESSON_POWER_SLOT[lesson.action];
  return !slot || railPowerReady(state, slot);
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
/**
 * The round's one lesson (PLAY-TEACH-BY-DOING): armed when its round starts, on the glass only while
 * its moment is on screen, cleared the instant the pilot does it. Module scope like the cards, so
 * `liveTeachingVerb` (read by the announcer) sees it; a run boundary drops it.
 *   { wave, lesson, step: 'lines' | 'loose' | 'then', visible, subjectIds, lastSeenS, line,
 *     waitedS, waitedAt: the lead-in counted so far, and the game time it was last counted at,
 *     onBallS: since when the haul has been under the place these words would stand, or null,
 *     due: it has the glass next, and no card may take it first,
 *     looseId, looseS, pickId, pickS: the loose body it stands by, the Rope's own aim, and since when }
 */
let roundLesson = null;
/**
 * The lines that belong to no round, armed and in the order they go first (SIDE_LESSON_ORDER). Same record;
 * the haul's own also has { coreId, reachWu: how far the ball reaches from its core }, and each counts
 * { readS: the game seconds its words have been up, readAt: when they were last counted }. While one is up the
 * round's own line is off the glass, and comes back after it.
 */
let sideLessons = [];
const SIDE_LESSON_ORDER = [SWARM_BOUNCE_LESSON, SWARM_HAUL_LESSON, ...SWARM_TOW_LESSONS, SWARM_WRECK_LESSON, SWARM_SWING_LESSON];
/** One of them has the glass next, or the haul's word before it: no card may take it first. */
let sideDue = false;
/** While one of them is armed, the haul's own word has the glass to itself until this game time. */
let haulWordUntilS = 0;
/**
 * What this run has already shown of the pilot. The profile is written by the simulation and is read here
 * only for earlier runs.
 *   { did: the `toolsSeen` keys he has earned, shown: ids of the lines he has read, wave: the round he is in, or 0,
 *     aboard: ships stuck to the haul (`haul:shed` says how many it took, not how many are left),
 *     onRopeId, onRopeS: what the Rope's lesson has him swinging, and for how long,
 *     lostHaul: his first haul is gone, bounced: { id, life } of the ship one bounced off,
 *     offlineBells: entity id to occupant generation while the guards are down }
 */
const runFacts = {};
function forgetRun() {
  Object.assign(runFacts, { did: new Set(), shown: new Set(), wave: 0, aboard: 0, onRopeId: null, onRopeS: 0,
    lostHaul: false, ropeReadS: 0, bounced: null, offlineBells: new Map() });
  haulWordUntilS = 0; // the next run has a clock of its own
}
forgetRun();
/** Has the pilot done this, on this run or an earlier one by the profile? `key` is one of its `toolsSeen`. */
function pilotHas(key) {
  if (runFacts.did.has(key)) return true;
  try { return Number(loadCrucibleMeta().toolsSeen?.[key]) > 0; } catch { return false; }
}
/** The lesson on the glass right now, or null. There is one set of words, so never two. */
function shownLesson() {
  return sideLessons.find((rl) => rl.visible) || shownRoundLesson();
}
function shownRoundLesson() {
  return roundLesson?.intercept?.visible ? roundLesson.intercept : roundLesson?.visible ? roundLesson : null;
}
/** True while the Rope row holds the round: nothing else is taught until a ship has stuck. */
function ropeHoldsTheRound() {
  return !!roundLesson && roundLesson.lesson.done === 'haulGrew';
}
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
  roundLesson = null;
  sideLessons = [];
  sideDue = false;
  forgetRun();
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
  const lesson = shownLesson();
  if (lesson) return lessonMechanic(lesson.lesson);
  const rec = visibleRecord();
  return rec ? clean(rec.card.mechanic) : '';
}

/** The mechanic token a round lesson teaches (what the one-instruction rule keeps quiet elsewhere). */
function lessonMechanic(lesson) {
  if (!lesson) return '';
  if (LESSON_POWER_SLOT[lesson.action]) return SWARM_TEACH_MECHANIC.power(lesson.action === 'rig' ? 'plow' : lesson.action);
  return ({ telekinesis: SWARM_TEACH_MECHANIC.telekinesis, tether: SWARM_TEACH_MECHANIC.rope,
    cycleTarget: SWARM_TEACH_MECHANIC.lock })[lesson.action] || '';
}

/**
 * The lesson on the glass, else the one armed and waiting — `{ wave, id, visible, step, line }` or
 * null. `wave` is null for a line that belongs to no round.
 */
export function swarmRoundLessonState() {
  const rl = shownLesson() || roundLesson || sideLessons[0];
  if (!rl) return null;
  return { wave: rl.wave, id: rl.lesson.id, visible: rl.visible, step: rl.step, line: rl.line || '' };
}

/** Words that name each verb in a line of copy. A power card is matched by the power's own name. */
const VERB_WORDS = Object.freeze({
  [SWARM_TEACH_MECHANIC.rope]: /\b(rope|tether|hook|swing|crate)\b/i,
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

/* The round lesson stands BESIDE its subject in the fight: a short neon tick pointing at the body,
   the control as a keycap, eight words. Positioned by transform each frame; never takes input. */
#sf-teach-pin { position: fixed; left: 0; top: 0; z-index: 14; pointer-events: none; display: flex;
  align-items: center; gap: 8px; box-sizing: border-box; max-width: min(340px, calc(100vw - 32px));
  padding: 6px 12px 6px 10px; border: 1px solid rgb(255 255 255 / .14);
  border-left: 3px solid var(--dp-lamp, #f2b950); clip-path: var(--visor-notch);
  background: var(--sf-pop-glass, rgb(6 14 22 / .92)); box-shadow: var(--dp-fin-plate);
  color: var(--dp-ink, #e8e2d4); font-family: var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-weight: 560; font-size: var(--sf-hud-fs-body, 15px); line-height: 1.25; white-space: nowrap;
  text-shadow: var(--dp-fin-ink-drop); will-change: transform; }
#sf-teach-pin[hidden] { display: none; }
#sf-teach-pin[data-throw], #sf-teach-pin[data-pair] { display:grid; grid-template-columns:auto 1fr; row-gap:4px; white-space:normal; }
#sf-teach-pin[data-throw] .sf-teach-pin__key, #sf-teach-pin[data-pair] .sf-teach-pin__key { justify-self:start; white-space:nowrap; }
#sf-teach-pin::before { content: ""; position: absolute; top: 50%; width: 14px; height: 2px;
  background: var(--dp-lamp, #f2b950); box-shadow: 0 0 6px var(--dp-lamp, #f2b950); }
#sf-teach-pin[data-side="right"]::before { left: -17px; }
#sf-teach-pin[data-side="left"]::before { right: -14px; }
#sf-teach-pin[data-side=""]::before { display: none; }
.sf-teach-pin__key { display: inline-block; padding: 1px 6px; border: 1px solid var(--dp-lamp-hot, #ffd98c);
  border-bottom-width: 2px; border-radius: 3px; font-family: var(--dp-face-code, ui-monospace, monospace);
  font-weight: 700; font-size: .86em; letter-spacing: .04em; color: var(--dp-lamp-hot, #ffd98c);
  background: rgb(255 217 140 / .08); }
@media (forced-colors: active) {
  #sf-teach-pin { background: Canvas; color: CanvasText; border-color: CanvasText; border-left-color: Highlight; box-shadow: none; text-shadow: none; }
  .sf-teach-pin__key { color: Highlight; border-color: Highlight; }
}
body.sf-pilot-cards #sf-teach-pin { visibility: hidden; }
html.sf-reduce-motion .sf-teach--out { transition: none; transform: none; }
/* The between-round draft owns the reading moment: while a hand is open the lane yields — a
   sticky round card otherwise bleeds through the pick cards, and the player cannot read either. */
body.sf-pilot-cards #sf-teach-lane { visibility: hidden; }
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
export function mountSwarmTeaching({ bus = null, state = null, helpers = null, ttlMs = SWARM_TEACHING_TTL_MS } = {}) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) {
    return {
      offer() {}, used() {}, spend: () => false, retire: () => false,
      visibleId: visibleTeachingCardId, queuedIds: queuedTeachingCardIds,
      liveIds: liveTeachingCardIds, lesson: swarmRoundLessonState, laneEl: () => null, destroy() {},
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
  let detached = false;
  function measureLane() {
    const live = visibleRecord();
    if (!live) { clearTeachLaneRect(); return; }
    liveTeachVerb.mechanic = clean(live.card.mechanic);
    if (!afterLayout(doc, readLane)) readLane();
  }
  function readLane() {
    if (detached || !visibleRecord()) return;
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
  function claim(id, ms = ttlMs) {
    return !voiceFloorIsDanger() && claimVoice('teach:' + id, CHANNEL_PRIORITY.tutorial, ms);
  }

  function detachRecord(rec) {
    releaseVoice('teach:' + rec.card.id);
    if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
    if (rec.settleCancel) { const cancel = rec.settleCancel; rec.settleCancel = null; cancel(); }
    const el = rec.el;
    rec.el = null;
    if (el && el.parentNode) {
      if (voiceFloorIsDanger() || reducedMotion()) {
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

  /** The card on the glass goes back to the head of the wait, to be read from the start once it may. */
  function standAside(rec) {
    detachRecord(rec);
    rec.status = 'queued';
    rec.until = null;
    clearTeachLaneRect();
  }

  /** Mount a waiting card on the glass and start its read clock — the only honest place to start it. */
  function seatVisible(rec, { remainingMs = ttlMs } = {}) {
    rec.status = 'visible';
    rec.until = null;
    const host = laneEl();
    rec.el = cardElement(doc, rec.card);
    host.appendChild(rec.el);
    measureLane();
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
    // The loading presenter hides it with an inline style. Its computed style would lay the page out mid-fight.
    if (overlay && overlay.style?.display !== 'none') return true;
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
    // The lesson is the one instruction while it stands beside its subject: lane cards wait. They
    // also wait out a short lead-in, or a card seated there would hold the first line back for its read;
    // a long one (round 2's) has room for a card, and a power's caption cannot wait that long.
    // Only what killed the pilot last run is read before the round's own line.
    if (shownLesson() || sideDue) return;
    const held = !!roundLesson && (roundLesson.due
      || (roundLesson.lesson.leadS < SWARM_TEACHING_TTL_S && !leadOver(roundLesson)));
    for (const rec of cards.values()) {
      if (rec.status === 'visible') return;
      if (held && !rec.card.first) continue;
      if (veilIsUp()) { armVeilRecheck(); return; }
      const remaining = rec.remaining ?? (rec.until == null ? ttlMs : rec.until - wallNow());
      if (remaining <= 0) { retireCard(rec.card.id); continue; }
      if (!claim(rec.card.id, remaining)) return;
      rec.remaining = null;
      seatVisible(rec, { remainingMs: remaining });
      return;
    }
  }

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
    // The tool this card explains is taught on a later run: the Rope's three lines come first.
    // So does the hazard card: "Rope the Arc Coil" is a second, contrary order beside "rope the crate".
    if (ropeHoldsTheRound() && /^(power:|hazardTow$)/.test(clean(raw?.mechanic))) return 'held';
    const verb = isSwarmRun(state) && swarmTeachingVerb(clean(raw?.mechanic));
    // More than once, not once: a tool's card comes with the use that raised it, already on the profile.
    if (verb && loadCrucibleMeta().verbsDone[verb] > SWARM_LESSON_DONE_AFTER) return 'spent';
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
        first: raw.first === true,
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
    const up = shownLesson();
    if (up) hideLesson(up);
    roundLesson = null;
    sideLessons = [];
    sideDue = false;
    forgetRun();
    dropCards(() => true);
  };

  const dropCards = (match) => {
    const ids = [...cards.keys()].filter(match);
    // A first lesson still waiting its turn was never on the glass: it has not been taught yet.
    if (ids.includes(FIRST_TELEKINESIS_ID) && cards.get(FIRST_TELEKINESIS_ID).shownAt === null) seen.delete(FIRST_TELEKINESIS_ID);
    // Newest first, so clearing the glass never seats a waiting card for an instant on its way out.
    for (const id of ids.reverse()) retireCard(id, true);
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
  const unsubs = [];

  // ── the round lesson's presenter ────────────────────────────────────────────────────────────
  const projIn = { x: 0, y: 0, z: 0 };
  const projOut = { x: 0, y: 0, onScreen: false };
  let pinBox = { w: 0, h: 0 };
  let pinAt = { x: NaN, y: NaN, side: '' };
  let lessonBeat = 0;

  function pinEl(create = true) {
    let el = doc.getElementById(LESSON_PIN_ID);
    if (!el && create) {
      el = doc.createElement('div');
      el.id = LESSON_PIN_ID;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.hidden = true;
    }
    if (el) {
      const parent = doc.getElementById('ui-root') || doc.body || null;
      if (parent && el.parentNode !== parent) parent.appendChild(el);
    }
    return el;
  }

  /** Project a world point to the viewport. Null off screen, behind the camera, or with no projector. */
  function project(x, z, y = 0) {
    const w2s = helpers && typeof helpers.worldToScreen === 'function' ? helpers.worldToScreen : null;
    if (!w2s) return null;
    projIn.x = x; projIn.y = y; projIn.z = z;
    projOut.onScreen = false;
    let p = null;
    try { p = w2s(projIn, projOut); } catch { p = null; }
    if (!p || p.onScreen === false || p.behind || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    const vw = Number(doc.defaultView?.innerWidth) || 0;
    const vh = Number(doc.defaultView?.innerHeight) || 0;
    if (vw > 0 && (p.x < 0 || p.x > vw)) return null;
    if (vh > 0 && (p.y < 0 || p.y > vh)) return null;
    return { x: p.x, y: p.y };
  }

  /** The subject's centre now (alive members only), projected; null when none is on screen. */
  function subjectPoint(ids) {
    let x = 0, y = 0, z = 0, n = 0;
    for (const id of ids || []) {
      const e = state?.entities?.get?.(id);
      if (!e || e.alive === false || !e.pos) continue;
      x += e.pos.x; y += e.pos.y || 0; z += e.pos.z; n++;
    }
    return n ? project(x / n, z / n, y / n) : null;
  }

  function paintLesson(rl) {
    const el = pinEl();
    if (!el) return;
    const device = getPromptDevice();
    const parts = swarmLessonParts(state, rl.lesson, rl.step, device);
    const line = parts.map((p) => (p.key != null ? p.key : p.text)).join('').replace(/\s+/g, ' ').trim();
    if (line === rl.line && el.firstChild) return;
    rl.line = line;
    while (el.firstChild) el.removeChild(el.firstChild);
    for (const part of parts) {
      const span = doc.createElement('span');
      if (part.key != null) { span.className = 'sf-teach-pin__key'; span.textContent = part.key; }
      else { span.className = 'sf-teach-pin__words'; span.textContent = part.text.trim(); }
      el.appendChild(span);
    }
    el.setAttribute('aria-label', line);
    el.dataset.lesson = rl.lesson.id;
    if (rl.lesson.stage === 'tkHeld' && rl.step === 'then') el.dataset.throw = '';
    else delete el.dataset.throw;
    if (rl.lesson.crucible?.[rl.step] && parts.length === 4) el.dataset.pair = '';
    else delete el.dataset.pair;
    // Resolve once per change of words. The observer runs before paint.
    if (requestHudSize(el, (w, h) => {
      if (detached || !rl.visible || rl.line !== line) return;
      pinBox = { w, h };
      const pt = subjectPoint(rl.subjectIds);
      if (pt) placeLesson(pt, rl);
    })) {
      pinBox = null;
      return;
    }
    let box = null;
    try { box = el.getBoundingClientRect(); } catch { box = null; }
    pinBox = { w: Number(box?.width) || 0, h: Number(box?.height) || 0 };
  }

  /** How far from `pt`, where `body` is drawn, its rim is drawn when it is `wide` WU across half. */
  function drawnReach(body, pt, wide) {
    // When the near edge is off screen a clipped projector can still see the opposite edge.
    for (let side = 1; side >= -1; side -= 2) {
      let rim;
      try {
        rim = projectHullRim(state.render?.camera, helpers.worldToScreen, body, body.pos, side * wide, projIn, projOut);
      } catch { continue; }
      if (rim && !rim.behind && rim.onScreen !== false && Number.isFinite(rim.x) && Number.isFinite(rim.y)) {
        return Math.hypot(rim.x - pt.x, rim.y - pt.y);
      }
    }
    return 0;
  }

  /** How far from `pt` the words start, px: thirty, and more where the body is drawn wider than that. */
  function standOff(rl, pt) {
    const body = rl.subjectIds.length === 1 ? state?.entities?.get?.(rl.subjectIds[0]) : null;
    // The haul says how wide it is; any other body has its own radius.
    const wide = rl.reachWu > 0 ? rl.reachWu : Number(body?.radius) || 0;
    if (!body?.pos || !(wide > 0)) return 30;
    const reach = drawnReach(body, pt, wide);
    return rl.reachWu > 0 ? reach + 30 : Math.max(30, reach + 10);
  }

  /** The haul on the Rope, eight pixels round it, unless the words stand beside that very thing. Or null. */
  function haulBox(rl) {
    const hold = state?.lineProgression?.presentationHold;
    if (!(hold?.lumpRadius > 0) || rl.subjectIds.includes(hold.targetId)) return null;
    const ball = state.entities?.get?.(hold.targetId);
    const at = ball?.pos && ball.alive !== false ? project(ball.pos.x, ball.pos.z, ball.pos.y) : null;
    const half = at ? drawnReach(ball, at, hold.lumpRadius) + 8 : 0;
    return at && { left: at.x - half, right: at.x + half, top: at.y - half, foot: at.y + half };
  }

  /** What the words may not cover, each with eight pixels round it: a danger tell and the pilot's ship. */
  function keepClear() {
    const boxes = [];
    const add = (x, y, halfW, halfH, danger) => boxes.push({ left: x - halfW - 8, right: x + halfW + 8,
      top: y - halfH - 8, foot: y + halfH + 8, danger });
    const tell = flightWarningByState.get(state)?.placement;
    if (tell) add(tell.x, tell.y, tell.width / 2, tell.height / 2, true);
    const ship = state?.entities?.get?.(state.playerId);
    const at = ship?.pos && ship.alive !== false ? project(ship.pos.x, ship.pos.z, ship.pos.y) : null;
    if (at) {
      const half = Math.max(SHIP_CLEAR_PX, drawnReach(ship, at, Number(ship.radius) || 0));
      add(at.x, at.y, half, half, false);
    }
    return boxes;
  }

  /**
   * Stand the words beside the point: right of it, or left, on the side they already have while that is
   * free. With both sides taken they go under or over what is in the way, and last of all under or over
   * the point itself.
   */
  function placeLesson(pt, rl) {
    if (!pinBox) return;
    const el = pinEl(false);
    if (!el) return;
    const vw = Number(doc.defaultView?.innerWidth) || 1280;
    const vh = Number(doc.defaultView?.innerHeight) || 720;
    const { w, h } = pinBox;
    const gap = standOff(rl, pt);
    const clear = keepClear();
    const inX = (left) => Math.min(Math.max(12, left), Math.max(12, vw - w - 12));
    const inY = (top) => Math.min(Math.max(12, top), Math.max(12, vh - h - 12));
    const spots = [];
    const sides = (top) => {
      const both = [{ side: 'right', x: pt.x + gap, y: top }, { side: 'left', x: pt.x - gap - w, y: top }];
      spots.push(...(pinAt.side === 'left' ? both.reverse() : both));
    };
    sides(inY(pt.y - h / 2));
    for (const box of clear) { sides(box.foot); sides(box.top - h); }
    for (const top of [pt.y + gap, pt.y - gap - h]) spots.push({ side: '', x: inX(pt.x - w / 2), y: top });
    const covers = (at, box) => at.y < box.foot && at.y + h > box.top && at.x < box.right && at.x + w > box.left;
    const free = (boxes) => spots.find((at) => at.x === inX(at.x) && at.y === inY(at.y)
      && !boxes.some((box) => covers(at, box)));
    // With no room for both, the ship gives way before the tell does.
    let seat = free(clear) || free(clear.filter((box) => box.danger))
      || { ...spots[0], x: inX(spots[0].x) };
    // A haul swinging past is gone in an instant. One that stays under the words moves them off it.
    const ball = haulBox(rl);
    if (!ball || !covers(seat, ball)) rl.onBallS = null;
    else {
      const nowS = Number(state?.simTime) || 0;
      rl.onBallS ??= Number.isFinite(pinAt.x) ? nowS : -Infinity;
      if (nowS - rl.onBallS >= BALL_PASS_S) seat = free([...clear, ball]) || seat;
    }
    const { side, x, y } = seat;
    if (Math.abs(x - pinAt.x) < 0.5 && Math.abs(y - pinAt.y) < 0.5 && side === pinAt.side) return;
    pinAt = { x, y, side };
    el.dataset.side = side;
    el.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  }

  function showLesson(rl) {
    if (!claim(rl.lesson.id)) return;
    const el = pinEl();
    if (!el) return;
    rl.visible = true;
    rl.readAt = Number(state?.simTime) || 0;
    runFacts.shown.add(rl.lesson.id);
    if (rl.towId != null) seen.add(hazardTotemKind(rl.lesson.subject).hint.id);
    rl.line = ''; // another line may have had the glass since: its words are still on the element
    el.hidden = false; // first, or the words are measured as nothing and placed as if they had no width
    paintLesson(rl);
    liveTeachVerb.mechanic = lessonMechanic(rl.lesson);
  }

  /** Take the words off the glass. What takes their place is the caller's business. */
  function hideLesson(rl) {
    // Give the pilot the old pin's grace to see the result. Otherwise the
    // Rope can demand F on the very frame the Dart blows up.
    if (rl === roundLesson?.intercept) roundLesson.resumeS = state.simTime + LESSON_GRACE_S;
    releaseVoice('teach:' + rl.lesson.id);
    const el = pinEl(false);
    if (el) { cancelHudSize(el); el.hidden = true; }
    pinAt = { x: NaN, y: NaN, side: '' };
    countRead(rl);
    rl.visible = false;
    liveTeachVerb.mechanic = '';
  }

  /** Add the game seconds these words have been up since they were last counted. */
  function countRead(rl) {
    const simS = Number(state?.simTime) || 0;
    const elapsed = Math.max(0, simS - rl.readAt);
    rl.readS += elapsed;
    if (rl.lesson.id === 'rope' && (rl.step === 'lines' || rl.step === 'loose'
      || rl.step === 'crack' || rl.step === 'primed')) runFacts.ropeReadS += elapsed;
    rl.readAt = simS;
  }

  /** Put another lesson in the round's place, or none: the last one is done, or its round is over. */
  function setRoundLesson(next) {
    const rl = shownRoundLesson();
    roundLesson = next;
    if (rl && rl !== next) { hideLesson(rl); seatNext(); }
  }

  /** Arm a line that belongs to no round, unless this pilot has done what it asks for. Its record, or null. */
  function armSideLesson(lesson) {
    const armed = sideLessons.find((rl) => rl.lesson === lesson);
    if (armed || (lesson.seen && pilotHas(lesson.seen))) return armed || null;
    const rl = lessonRecord(null, lesson);
    sideLessons = SIDE_LESSON_ORDER.map((row) => (row === lesson ? rl : sideLessons.find((other) => other.lesson === row)))
      .filter(Boolean);
    return rl;
  }

  /** Take the armed lines `over` answers for off the list, and their words off the glass. True when one went. */
  function dropSideLessons(over) {
    const left = sideLessons.filter((rl) => !over(rl));
    if (left.length === sideLessons.length) return false;
    const up = shownLesson();
    sideLessons = left;
    if (up && up.wave == null && !left.includes(up)) hideLesson(up);
    return true;
  }

  /** The same, and the round's own line, which stepped aside for them, is read again before any card. */
  function endSideLessons(over) {
    if (dropSideLessons(over)) readLessons();
  }

  /** The pilot did it: the words go at once. The profile files the verb (survivalRecords). */
  function lessonDone(receipt) {
    if (roundLesson?.intercept?.lesson.done === receipt) {
      if (roundLesson.intercept.visible) hideLesson(roundLesson.intercept);
      roundLesson.intercept = null;
    }
    if (roundLesson && roundLesson.lesson.done === receipt) setRoundLesson(roundLesson.intercept || null);
    endSideLessons((rl) => rl.lesson.done === receipt);
  }

  /** The ship the haul bounced off, while it lives. */
  function bouncedOff() {
    const ship = runFacts.bounced && state?.entities?.get?.(runFacts.bounced.id);
    return ship && ship.alive !== false && (ship.occupantGeneration ?? null) === runFacts.bounced.life ? ship : null;
  }

  /** The living hostile whose side is nearest this point: a knock says where the haul met it, not whom. */
  function hostileAt({ x, z }) {
    let best = null;
    let bestD = Infinity;
    const player = state?.playerId != null ? state.entities?.get?.(state.playerId) : null;
    if (!player?.pos || typeof state.entities.values !== 'function') return null;
    for (const e of state.entities.values()) {
      if (!hostileKind(e, player, state.playerId)) continue;
      const d = Math.hypot(e.pos.x - x, e.pos.z - z) - (Number(e.radius) || 0);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best ? { id: best.id, life: best.occupantGeneration ?? null } : null;
  }

  /** Is there no more occasion for this line, whatever happens next? */
  function sideLessonOver({ lesson, readS, towId, towed }) {
    if (towId != null) return runFacts.wave > 3 || (towed && (readS >= SWARM_TEACHING_TTL_S || ropedId(state) !== towId));
    if (lesson === SWARM_SWING_LESSON) return !ropeHoldsTheRound();
    // There is always a wreck about, and a pilot who leaves the Rope empty has read it by now.
    if (lesson === SWARM_WRECK_LESSON) return readS >= SWARM_TEACHING_TTL_S;
    if (lesson === SWARM_BOUNCE_LESSON) return !bouncedOff();
    return false;
  }

  /** What a line of no round stands beside now, or null while it would be the wrong thing to say: then at once. */
  function sideSubject(rl) {
    switch (rl.lesson.subject) {
      case 'onRope': {
        const id = ropedId(state);
        // "Turn hard" can rupture a pot in the pilot's face. Its own pin
        // already teaches the swing and when the line is too short for it.
        if (foundryRope(roundLesson) && isFirePot(state.entities.get(id))) return null;
        if (state.entities.get(id)?.data?.hazardTotem === SHIELD_BELL.id) return null;
        return id == null ? null : [id];
      }
      case 'looseWreck': {
        // With something on the Rope the key lets go, and in a cast the round's line says how to throw. The words
        // stay by one wreck: which one does not matter.
        const player = state.entities.get(state.playerId);
        if (ropedId(state) != null || telekinesisStage(state) !== 'enemies' || !player?.pos || player.alive === false) return null;
        if (rl.visible && isLooseWreck(state.entities.get(rl.subjectIds[0])) && subjectPoint(rl.subjectIds)) return rl.subjectIds;
        const near = nearest(state.entities.values(), player, e => isLooseWreck(e) && project(e.pos.x, e.pos.z, e.pos.y));
        return near ? [near.id] : [];
      }
      case 'bouncedOff': {
        const ship = bouncedOff();
        if (!ship || runFacts.aboard < SWARM_HAUL_LESSON_AT) return null;
        // The heaviest ship this haul would break if he let go now, when the page is told (simReadModel.js).
        const strength = state.lineProgression?.presentationHold?.strength;
        return Number.isFinite(strength) && ship.mass > strength ? null : [ship.id];
      }
      default: return swarmLessonSubject(state, rl.lesson, rl.coreId) || [];
    }
  }

  /** The Rope's lesson is up and he is swinging something. After five seconds with nothing stuck, say how. */
  function countSwing(passedS) {
    const id = ropeHoldsTheRound() ? ropedId(state) : null;
    if (id == null || id !== runFacts.onRopeId) { runFacts.onRopeId = id; runFacts.onRopeS = 0; return; }
    runFacts.onRopeS += passedS;
    if (runFacts.onRopeS >= SWARM_SWING_LESSON_AFTER_S) armSideLesson(SWARM_SWING_LESSON);
  }

  /** A haul is gone, thrown or dropped. The first time, in a round that teaches the Rope, say what to do next. */
  function haulGone() {
    if (runFacts.lostHaul || !(runFacts.wave >= 1 && runFacts.wave <= SWARM_ROPE_LESSON_ROUNDS)) return;
    runFacts.lostHaul = true;
    armSideLesson(SWARM_WRECK_LESSON);
  }

  function lessonRecord(wave, lesson) {
    lessonBeat = LESSON_BEAT_S; // read the floor on the very next frame
    return { wave, lesson, step: 'lines', visible: false, subjectIds: [], lastSeenS: -Infinity, line: '',
      waitedS: 0, waitedAt: null, onBallS: null, readS: 0, readAt: 0, due: false, looseId: null, looseS: 0, pickId: null, pickS: 0 };
  }

  /**
   * The lesson round `wave` arms: its own, unless this pilot's profile has done that verb already.
   * Give the opening hint another chance if the pilot never had time to read it.
   * Choosing guns after reading it should still leave room to learn other moves.
   */
  function lessonForRound(wave) {
    let profile = null;
    try { profile = loadCrucibleMeta(); } catch { profile = null; }
    const roped = runFacts.did.has('rope') || Number(profile?.verbsDone?.rope) > 0
      || runFacts.did.has('haul') || Number(profile?.toolsSeen?.haul) > 0;
    const rope = swarmRoundLesson(1);
    const lesson = swarmRoundLesson(wave);
    const done = lesson && Number(profile?.verbsDone?.[lesson.verb]) >= SWARM_LESSON_DONE_AFTER;
    if (wave >= 1 && wave <= SWARM_ROPE_LESSON_ROUNDS && !roped && runFacts.ropeReadS < LESSON_READ_S) {
      const line = lessonRecord(wave, rope);
      // A new pilot still needs the Rope. Only the incoming lesson Dart can
      // borrow its place, for the second in which it can actually be returned.
      if (lesson?.subject === 'dart' && !done) line.intercept = lessonRecord(wave, lesson);
      return line;
    }
    if (!lesson || lesson === rope || done) return null;
    return lessonRecord(wave, lesson);
  }

  /** Has the first line waited its game seconds with the picture up? Counted by `readLessons`. */
  function leadOver(rl) {
    return !(rl.waitedS < rl.lesson.leadS);
  }

  function foundryRope(rl) {
    return rl?.wave === 1 && rl.lesson.crucible && state.run?.arenaId === FOUNDRY_ARENA_ID
      && state.run.phase === 'active' && state.mode === 'flight' && !state.run.practice;
  }

  // A Bell can blow before the proximity notice. Keep the same edges as its visible guards:
  // overloadUntil starts recovery, but the bubble still passes shots until the recovery receipt.
  function bellPower(p, offline) {
    if (!isSwarmRun(state) || state.run.arenaId !== FOUNDRY_ARENA_ID || !/^bell_\d+$/.test(p?.pairId)) return;
    const id = Number(p.pairId.slice(5));
    const bell = state.entities?.get(id);
    if (bell && bell.data?.hazardTotem !== SHIELD_BELL.id) return;
    if (offline) runFacts.offlineBells.set(id, bell?.occupantGeneration ?? null);
    else if (!runFacts.offlineBells.delete(id)) return;
    const up = shownLesson();
    if (offline && (up?.towId === id || (up?.step === 'loose' && up.looseId === id))) hideLesson(up);
    lessonBeat = LESSON_BEAT_S;
  }

  function bellOffline(target) {
    if (target?.data?.hazardTotem !== SHIELD_BELL.id) return false;
    const life = runFacts.offlineBells.get(target.id);
    if (life === null && target.occupantGeneration != null) runFacts.offlineBells.set(target.id, target.occupantGeneration);
    return life === null || (life != null && life === target.occupantGeneration);
  }

  function crucibleStep(pilot, pot, held, previous) {
    // Use actual separation, even on a slack line. Clear the warning a few
    // units beyond the safe edge so a vibrating line cannot alternate cues.
    const margin = previous === 'short' || previous === 'close' ? 6 : 0;
    if (firePotClearance(pilot, pot) < margin) return held ? 'short' : 'close';
    const cracked = firePotDamage(pot) >= CRUCIBLE_RUPTURE.primeDamage;
    if (!held) return cracked ? 'primed' : 'crack';
    // Wait for a useful swing. Keep the words steady through the turn
    // until cutting would actually drop the load instead of throwing it.
    if (isFlungRelease(state, pot) && (previous === 'fling' || previous === 'trail'
      || Math.hypot(pot.vel.x, pot.vel.z) >= CRUCIBLE_RUPTURE.closing)) return cracked ? 'fling' : 'trail';
    return cracked ? 'burst' : 'tow';
  }

  // Read the same catch as the F circle. A page-side miss outranks an older
  // worker mark. Wait two beats on a fly-by, but accept a real latch at once.
  function towBeat(rl, line) {
    const pilot = state.entities.get(state.playerId);
    // The input edge consumes that exact submitted mark, even between sim
    // ticks. A null result means there is no mark on the current picture.
    const submitted = state.render?.getSubmittedLineMark;
    const receipt = !line && (submitted ? submitted() : lineAcquisition(state));
    const pick = receipt?.selected;
    const target = state.entities.get(line ? line.targetId : pick?.targetId);
    const matches = rl.towId == null ? isFirePot(target)
      : target?.id === rl.towId && target.data?.hazardTotem === rl.lesson.subject
        && (rl.towLife == null || rl.towLife === target.occupantGeneration);
    const ready = matches && (line
      ? !line.remote && (line.targetGeneration == null || line.targetGeneration === target.occupantGeneration)
      : pick?.status === 'ready' && (receipt.submittedPicture || receipt.validUntil == null || receipt.validUntil >= state.simTime)
        && acquisitionDisplayTarget(state, pick) && latchTargetWithinReach(state, pilot, target));
    if (!ready || !target.pos || target.alive === false || bellOffline(target) || !pilot?.pos || pilot.alive === false
      || !subjectPoint([target.id]) || telekinesisStage(state) !== 'enemies') {
      rl.catchId = null;
      return false;
    }
    const same = rl.catchId === target.id && rl.catchLife === target.occupantGeneration;
    rl.catchId = target.id;
    rl.catchLife = target.occupantGeneration;
    if (!same && !line) return false;
    if (rl.towId == null) {
      rl.step = crucibleStep(pilot, target, !!line, same && rl.step);
    } else {
      if (!line && state.simTime < rl.readyAt) return false;
      if (line && !rl.towed) { rl.towed = true; rl.readS = 0; }
      // Match the vanes: inside means the whole hull fits, even on a slack Rope.
      const exposed = line && rl.lesson.subject === SHIELD_BELL.id
        && Math.hypot(pilot.pos.x - target.pos.x, pilot.pos.z - target.pos.z) + (pilot.radius || 0) > SHIELD_BELL.charged.reachWu;
      rl.step = !line ? 'lines' : exposed ? 'reel' : 'then';
    }
    rl.subjectIds = [target.id];
    rl.lastSeenS = -Infinity; // no grace on a missed catch
    return true;
  }

  /**
   * What "rope it" stands beside: what the Rope would take, then that same body while it is in reach and on
   * the glass. In a swarm the Rope's aim changes every instant, and words that hop with it cannot be read.
   */
  function looseSubject(rl) {
    const nowS = Number(state?.simTime) || 0;
    const pick = swarmLessonSubject(state, LOOSE_SUBJECT)?.[0] ?? null;
    if (pick !== rl.pickId) { rl.pickId = pick; rl.pickS = nowS; }
    const body = rl.visible ? state.entities.get(rl.looseId) : null;
    const player = state.entities.get(state.playerId);
    const stays = !!body && !!player && subjectPoint([rl.looseId])
      && withinLatchReach(player.pos, body.pos, body, ropeReachWu(player, state))
      && (pick == null || nowS - rl.looseS < LOOSE_STAND_S || nowS - rl.pickS < LOOSE_SETTLE_S);
    if (!stays && pick !== rl.looseId) { rl.looseId = pick; rl.looseS = nowS; }
    return rl.looseId == null ? [] : [rl.looseId];
  }

  /** The lesson's beat: read the floor, decide whether the moment is on screen, pick the words. */
  function lessonBeatRead(rl, nowS) {
    if (rl.resumeS > state.simTime) return false;
    if (rl.towId != null) {
      if (state.run.phase !== 'active' || state.mode !== 'flight' || roundLesson?.resumeS > state.simTime) return false;
      if (roundLesson?.lesson.subject === 'dart' && lessonBeatRead(roundLesson, nowS)) return false;
      return towBeat(rl, displayedPlayerLine(state));
    }
    if (rl.lesson.id === 'rope' && runFacts.did.has('rope') && !displayedPlayerLine(state)) return false;
    const staged = rl.lesson.stage && lessonStageHolds(state, rl.lesson.stage);
    if (foundryRope(rl) && towBeat(rl, displayedPlayerLine(state))) {
      // An ignored invitation expires. A live tow or a blast warning still matters.
      if ((rl.step === 'crack' || rl.step === 'primed') && runFacts.ropeReadS >= SWARM_TEACHING_TTL_S) return false;
      return staged || leadOver(rl);
    }
    if (rl.lesson.id === 'rope' && !staged && runFacts.ropeReadS >= SWARM_TEACHING_TTL_S) return false;
    let step = staged && rl.lesson.then ? 'then' : 'lines';
    let ids = [];
    if (step === 'then' && rl.lesson.stage === 'lineLoaded') {
      const line = displayedPlayerLine(state);
      if (line && state.entities.get(line.targetId)?.data?.hazardTotem === SHIELD_BELL.id) return false;
      if (line && line.targetId != null) ids = [line.targetId];
    } else if (step === 'then') {
      // The cast is open: time almost stops, the boxed pack stays put. He may have opened it unasked, before the
      // first line was due, and nothing else on the glass says how to throw.
      ids = rl.subjectIds.length ? rl.subjectIds : swarmLessonSubject(state, rl.lesson) || [];
    } else if (!leadOver(rl) || (rl.lesson.ropeFree && ropedId(state) != null)) {
      return false; // too soon, or he is busy with a haul: not even the grace
    } else if (rl.wave == null) {
      ids = sideSubject(rl);
      if (!ids) return false;
    } else if (lessonPowerReady(state, rl.lesson)) {
      ids = swarmLessonSubject(state, rl.lesson) || [];
      if (rl.lesson.loose && !(ids.length && subjectPoint(ids))) {
        ids = looseSubject(rl);
        if (ids.length && bellOffline(state.entities.get(rl.looseId))) return false;
        step = 'loose';
      }
    } else if (ONE_PRESS.has(rl.lesson.action)) {
      return false; // the key does nothing now: not even the grace
    }
    if (rl.lesson.subject === 'dart') {
      // The fuse and the line are real. Don't keep a pin floating for the
      // normal grace after a shot, a catch, a departure or proximity.
      if (!ids.length || !subjectPoint(ids)) return false;
      rl.reach = playerFieldRadius('repulsor', state.entities.get(state.playerId), state);
      rl.dartLife = state.entities.get(ids[0])?.occupantGeneration;
      if (!canStillShove(state, rl, ids[0])) return false;
      rl.subjectIds = ids;
      return true;
    }
    if (ids.length && subjectPoint(ids)) { rl.subjectIds = ids; rl.lastSeenS = nowS; }
    else if (step === 'loose') step = rl.step; // nothing on the glass: the old words see out their grace
    rl.step = step;
    return nowS - rl.lastSeenS <= LESSON_GRACE_S;
  }

  /** Which line is on the glass: the first that is due of no round, else the round's, else a lane card may seat. */
  function readLessons() {
    lessonBeat = 0;
    const clear = isSwarmRun(state) && !veilIsUp();
    const nowS = wallNow() / 1000;
    const simS = Number(state?.simTime) || 0;
    if (roundLesson) {
      const rl = roundLesson;
      const passedS = clear && rl.waitedAt != null ? Math.max(0, simS - rl.waitedAt) : 0;
      rl.waitedS += passedS;
      rl.waitedAt = clear ? simS : null;
      if (rl.intercept) { rl.intercept.waitedS = rl.waitedS; rl.intercept.waitedAt = rl.waitedAt; }
      if (clear) countSwing(passedS);
    }
    const reading = shownLesson();
    if (reading) countRead(reading);
    dropSideLessons(sideLessonOver);
    // While the haul's own word is beside the ball nothing else speaks.
    const word = clear && sideLessons.length > 0 && simS < haulWordUntilS;
    let next = null;
    if (clear && !word && tutorialHintsOn(state)) {
      const urgent = roundLesson?.intercept;
      if (urgent && lessonBeatRead(urgent, nowS)) next = urgent;
      if (!next) next = sideLessons.find((rl) => lessonBeatRead(rl, nowS)) || null;
      if (!next && roundLesson && lessonBeatRead(roundLesson, nowS)) next = roundLesson;
    }
    sideDue = word || (!!next && next !== roundLesson);
    if (roundLesson) roundLesson.due = next === roundLesson;
    const up = shownLesson();
    if (up && up !== next) hideLesson(up);
    // One instruction at a time. A lane card already on the glass finishes its read before the round's
    // line; the others cannot wait, so for those the card steps aside and is read again afterwards.
    const card = visibleRecord();
    if (next && card && next !== roundLesson) standAside(card);
    seatNext();
    if (next && next.visible) paintLesson(next); // the pilot may have changed hands, or the key
    else if (next && !visibleRecord()) showLesson(next);
  }

  unsubs.push(onUiFrame((now, uiDt) => {
    const card = visibleRecord();
    if (card && !claim(card.card.id, card.until == null ? ttlMs : Math.max(1, card.until - wallNow()))) {
      card.remaining = card.until == null ? ttlMs : Math.max(0, card.until - wallNow());
      standAside(card);
    }
    const up = shownLesson();
    if (up && !claim(up.lesson.id)) hideLesson(up);
    if (voiceFloorIsDanger()) {
      if (roundLesson) roundLesson.waitedAt = null;
      return true;
    }
    if (!roundLesson && !sideLessons.length) {
      if (!card && cards.size && !veilWatch) seatNext();
      return true;
    }
    // A burst of gunfire can cross a damage threshold between ordinary reads.
    // Don't leave a "keep firing" line over a close, dead or recycled pot.
    if (up?.lesson.crucible?.[up.step]) {
      const pot = state.entities.get(up.catchId), pilot = state.entities.get(state.playerId);
      if (!isFirePot(pot) || pot.alive === false || !pot.pos || pot.occupantGeneration !== up.catchLife || !pilot?.pos) {
        hideLesson(up);
      } else if (up.step !== crucibleStep(pilot, pot, displayedPlayerLine(state)?.targetId === pot.id, up.step)) {
        lessonBeat = LESSON_BEAT_S;
      }
    }
    lessonBeat += Number.isFinite(uiDt) ? uiDt : 0;
    // Everything that reads the floor or the document's style runs on this beat, never per frame
    // (the draft screen also hides the words through CSS the instant it opens).
    if (lessonBeat >= LESSON_BEAT_S) readLessons();
    const rl = shownLesson();
    if (!rl) return true;
    if (rl.lesson.subject === 'dart' && !canStillShove(state, rl, rl.subjectIds[0])) {
      hideLesson(rl);
      return true;
    }
    const pt = subjectPoint(rl.subjectIds);
    if (pt) placeLesson(pt, rl);
    return true;
  }));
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
      if (!alreadyLocked && nearestSelectableHostile(state, playerEntity)?.id == null) return;
      retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
      lessonDone('lock');
    };
    view.addEventListener('keydown', onTargetKey, { capture: true, passive: true });
    unsubs.push(() => { try { view.removeEventListener('keydown', onTargetKey, { capture: true }); } catch { /* gone */ } });
  }
  /** Letting go is learned once, with ships aboard or not: no line about it for the rest of the run. */
  const ropeLetGo = () => { runFacts.did.add('letGo'); lessonDone('ropeLaunch'); };
  /** The haul's word is up for this long, and what is on the glass gives way to it. */
  const giveWayToWord = (forS) => {
    if (!sideLessons.length) return;
    haulWordUntilS = (Number(state?.simTime) || 0) + forS;
    sideDue = true;
    const up = shownLesson();
    if (up && up.wave == null) hideLesson(up);
  };
  const haulLine = () => sideLessons.find((rl) => rl.lesson === SWARM_HAUL_LESSON);
  const endHaulLine = () => endSideLessons((rl) => rl.lesson === SWARM_HAUL_LESSON);
  if (bus && typeof bus.on === 'function') {
    // A first-sighting lesson arrives from the sim (survivalAnnounce emits it inside Swarm instead
    // of a voice line) so the three teachers can be sequenced at one door.
    unsubs.push(bus.on('shieldPylon:overloaded', (p) => bellPower(p, true)));
    unsubs.push(bus.on('shieldPylon:recovered', (p) => bellPower(p, false)));
    unsubs.push(bus.on('swarm:teach', (p) => {
      if (!p || typeof p !== 'object') return;
      // The Foundry can put these within 400 WU at the bell. Save the sim's
      // one proximity notice for the actual catch, before the Rope vetoes it
      // or a six-second card takes the first pack's place.
      if (p.mechanic === 'hazardTow' && p.entityId != null && isSwarmRun(state)
        && state.run.arenaId === FOUNDRY_ARENA_ID && !state.run.practice && state.run.wave >= 2 && state.run.wave <= 3) {
        const lesson = SWARM_TOW_LESSONS.find(row => hazardTotemKind(row.subject).hint.id === p.id);
        if (lesson) {
          if (tutorialHintsOn(state) && !seen.has(p.id)) {
            const rl = armSideLesson(lesson);
            rl.towId = p.entityId;
            rl.towLife = state.entities.get(p.entityId)?.occupantGeneration;
            rl.readyAt = state.simTime + swarmRoundLesson(1).leadS;
          }
          return;
        }
      }
      // A card that names a verb shows that verb's live key from the binding map, never a typed key.
      if (p.verb) {
        offer({ ...p, kicker: verbChip(state, clean(p.verb), clean(p.kicker) || 'Rope') });
      } else offer(p);
    }));
    unsubs.push(bus.on('swarm:targetLocked', () => {
      retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
      lessonDone('lock');
    }));
    unsubs.push(bus.on('tether:latched', (p) => {
      if (!p || p.targetId == null) return;
      if (p.sourceId != null && state?.playerId != null && p.sourceId !== state.playerId) return;
      if (state?.entities?.get && !state.entities.get(p.targetId)) return;
      runFacts.did.add('rope');
      if (sideLessons.some((rl) => rl.towId != null)) lessonBeat = LESSON_BEAT_S;
      if (roundLesson?.lesson.id === 'rope' && roundLesson.visible) {
        hideLesson(roundLesson);
        if (foundryRope(roundLesson) && isFirePot(state.entities?.get(p.targetId))) lessonBeat = LESSON_BEAT_S;
      }
      retireMechanics([SWARM_TEACH_MECHANIC.rope, SWARM_TEACH_MECHANIC.tether]);
      const taught = taughtCatchMechanic(p);
      if (taught) retireMechanics([taught]);
      if (state?.entities?.get?.(p.targetId)?.type === 'wreck') { runFacts.did.add('wreckRope'); lessonDone('wreckRoped'); }
      // Whatever he took, that key lets go of it now: "rope a wreck" is wrong from this moment.
      const up = shownLesson();
      if (up && up.lesson === SWARM_WRECK_LESSON) hideLesson(up);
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
      lessonDone('tkThrow');
    }));
    unsubs.push(bus.on('massline:throw', (p) => {
      if (p && p.cut && p.cut.accepted === false) return;
      retireMechanics([SWARM_TEACH_MECHANIC.ropeThrow, SWARM_TEACH_MECHANIC.throw]);
      ropeLetGo();
    }));
    unsubs.push(bus.on('haul:launched', (p) => {
      runFacts.aboard = 0;
      ropeLetGo();
      if (!(p?.count >= SWARM_HAUL_LESSON_AT)) return; // too few to hit harder: he has not done that yet
      if (runFacts.bounced) runFacts.did.add('throwBack');
      lessonDone('haulLaunched');
    }));
    unsubs.push(bus.on('haul:grew', (p) => {
      if (!p) return;
      runFacts.did.add('haul');
      runFacts.aboard = p.count;
      // The Rope is taught: the caption its key raises has nothing left to say.
      spend(SWARM_TEACH_MECHANIC.power('line'));
      lessonDone('haulGrew');
      endSideLessons((rl) => rl.lesson === SWARM_WRECK_LESSON); // he has gone again without it
      if (p.count >= SWARM_HAUL_LESSON_AT) {
        if (bouncedOff()) armSideLesson(SWARM_BOUNCE_LESSON);
        armSideLesson(SWARM_HAUL_LESSON);
      }
      const own = haulLine();
      if (own) { own.coreId = p.coreId; own.reachWu = p.lumpRadius; }
      if (p.word) giveWayToWord(HAUL_WORD_S);
    }));
    unsubs.push(bus.on('haul:caught', (p) => { runFacts.aboard = p.count; }));
    unsubs.push(bus.on('haul:shed', (p) => {
      runFacts.aboard = Math.max(0, runFacts.aboard - p.count);
      // Remember the ship it bounced off, and say nothing yet. Once he has read the line, no other ship brings it back.
      if (p.cause === 'ship' && !bouncedOff() && !runFacts.shown.has(SWARM_BOUNCE_LESSON.id)) runFacts.bounced = hostileAt(p);
      const own = haulLine();
      if (own) own.reachWu = p.lumpRadius;
      if (runFacts.aboard === 0) endHaulLine(); // nothing is left to let go
      if (shownLesson()?.lesson === SWARM_BOUNCE_LESSON) readLessons();
    }));
    unsubs.push(bus.on('haul:dropped', () => { runFacts.aboard = 0; endHaulLine(); haulGone(); }));
    unsubs.push(bus.on('haul:burst', (p) => {
      haulGone();
      if (p?.word && p.struck >= 1) giveWayToWord(HAUL_BURST_WORD_S);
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
    // The same receipts file the verb on the profile, so the line and the memory of it go together. The tool's own
    // card is left alone: the press that ends the lesson is the one that raises it.
    unsubs.push(bindToolUses(bus, state, (verb) => {
      const lesson = roundLesson?.intercept?.lesson.verb === verb ? roundLesson.intercept.lesson : roundLesson?.lesson;
      if (lesson && lesson.verb === verb) lessonDone(lesson.done);
    }));
    const mine = (id) => id == null || state?.playerId == null || id === state.playerId;
    // A kill pays immediately. A physical course chip or an older save can
    // still deliver the first Scrap. Both paths spend the same single lesson.
    const teachScrap = () => offer({ id: 'swarm:fact:scrap', kicker: 'Scrap', line: SWARM_FIRST_FACTS.scrap });
    unsubs.push(bus.on('combat:rewardPaid', p => {
      if (p?.wallet === 'run' && p.credits > 0 && p.playerId === state.playerId && isSwarmRun(state)) teachScrap();
    }));
    unsubs.push(bus.on('pickup:collected', p => {
      if (p?.kind === 'credit_chip' && mine(p.collectorId) && isSwarmRun(state)) teachScrap();
    }));
    unsubs.push(bus.on('run:waveStarted', (p) => {
      const wave = p && Number.isInteger(p.wave) ? p.wave : null;
      if (wave == null) return;
      runFacts.wave = wave;
      const keepBrief = `swarm:brief:${wave}`;
      const keepRound = `swarm:round:${wave}`;
      for (const id of [...cards.keys()]) {
        if ((id.startsWith('swarm:brief:') && id !== keepBrief && !id.startsWith(`${keepBrief}:`))
          || (id.startsWith('swarm:round:') && id !== keepRound)
          || id.startsWith('swarm:lesson:')) {
          retireCard(id);
        }
      }
      // The round's one lesson waits for its moment; a new round drops the last round's.
      setRoundLesson(isSwarmRun(state) ? lessonForRound(wave) : null);
      // "Rope a wreck" is for the moment his haul is gone, not for the next round's opening. If he never
      // got to read it, the next haul he loses is his first.
      if (sideLessons.some((rl) => rl.lesson === SWARM_WRECK_LESSON) && !runFacts.shown.has(SWARM_WRECK_LESSON.id)) {
        runFacts.lostHaul = false;
      }
      endSideLessons((rl) => rl.lesson === SWARM_WRECK_LESSON);
      const retry = retryCounter;
      retryCounter = null;
      if (retry && isSwarmRun(state) && state.run.arenaId === retry.arenaId && state.run.seed === retry.seed) {
        // The confirmed killer's counter, once, on the normal reading clock (even if the enemy
        // belongs to a later round). It is read before the round's own line: he has met that one.
        offer({ id: keepRound, mechanic: `counter:${retry.foe.enemyId}`, repeat: true, first: true,
          kicker: `Last run · ${retry.foe.name}`, line: swarmRetryCounterLine(retry.foe, retry.arenaId) });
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
      if (verbId === 'firstHostileLocked') {
        retireMechanics([SWARM_TEACH_MECHANIC.lock, SWARM_TEACH_MECHANIC.power('target')]);
        return;
      }
      if (!tutorialHintsOn(state)) return;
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
    // Turning Tutorial hints off takes down the hint on the glass and those waiting behind it.
    unsubs.push(bus.on('settings:changed', () => {
      if (!tutorialHintsOn(state)) dropCards((id) => id.startsWith('firstuse:'));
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
    lesson: swarmRoundLessonState,
    laneEl,
    destroy() {
      detached = true;
      cancelHudSize(doc.getElementById(LESSON_PIN_ID));
      const id = visibleTeachingCardId() || shownLesson()?.lesson.id;
      if (id) releaseVoice('teach:' + id);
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
      // The lesson stays armed for the re-mount; its words re-seat on the next beat.
      const pin = doc.getElementById(LESSON_PIN_ID);
      if (pin && pin.parentNode) pin.parentNode.removeChild(pin);
      for (const rl of [roundLesson, ...sideLessons]) if (rl) { rl.visible = false; rl.line = ''; }
      // The veil watch belongs to THIS lane's closures: a stale tick must not outlive the mount
      // (the re-mount re-arms it on the next seatNext when the veil is still up).
      stopVeilRecheck();
    },
  };
}

let mounted = null;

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
