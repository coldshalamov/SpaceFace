// The Line glass model: everything the HUD decides from simulation state, with no DOM and no
// three. masslineHud.js reads these and paints; tests drive them directly. Latch and denial
// words, mass reads, tension (strain) warning, cadence release cue, throw intercept and arc,
// orbit and draw-ink state live here once.
import { isMassSeedTetherEligible } from '../../systems/massSeed.js';
import { isCrackerRunWorkLoad } from '../crackerRunGuidance.js';
import { targetDisplayName } from '../targetPanel.js';
import { tetherReachScale } from '../../combat/attachments.js';
import { INPUT_WINDOWS } from '../../data/inputWindows.js';
import { ATTACHMENT_DEFS } from '../../data/combatDefs.js';
import { resolveWorldPresentationEntity } from '../../world/presentationSources.js';
import { presentedXZ } from '../../render/frameView.js';
import { LINE_ENVELOPE } from '../../core/constraints/masslineController.js';
import { lineBodyFixed, LINE_RELATION_ANCHOR_RATIO } from '../lineRelation.js';

export const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
// The body the player sees: the live entity (id, life, data) with its position replaced by the
// pose the renderer drew this frame (frame record presented(id)). One reader for every HUD mark,
// bracket and readout, so they sit on the hull even while the sim is stalled. Null when the body is
// not drawn. The overlay reads through to the entity; one scratch per id, reused every frame.
const _drawnOverlays = new Map();
const _drawnXZ = { x: 0, z: 0 };
export function drawnBodyForId(state, id) {
  if (id == null) return null;
  const entity = resolveWorldPresentationEntity(state, id);
  if (!entity || entity.alive === false || !entity.pos) return null;
  if (!presentedXZ(state, entity, _drawnXZ)) return null;
  let ov = _drawnOverlays.get(id);
  if (!ov || Object.getPrototypeOf(ov) !== entity) {
    if (_drawnOverlays.size > 256) _drawnOverlays.clear();
    ov = Object.create(entity);
    ov.pos = { x: 0, y: 0, z: 0 };
    _drawnOverlays.set(id, ov);
  }
  ov.pos.x = _drawnXZ.x;
  ov.pos.y = Number.isFinite(entity.pos.y) ? entity.pos.y : 0;
  ov.pos.z = _drawnXZ.z;
  return ov;
}
export const drawnPlayer = (state) => drawnBodyForId(state, state?.playerId);

export const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;

// Lead moving intercept targets by half a fixed sim step. The 60 ms CSS tween then bridges the
// slower real-time cadence when bullet time reduces sim updates to ~21 Hz.
export const MARK_PREDICTION_S = 1 / 120;
// CV-THROW-1: a deliberate release gets a 1.8 s verdict pill anchored where the payload left.
export const MASSLINE_VERDICT_PILL_S = 1.8;

/** True when a live release grade has been read for 0.6 s and a different ready candidate is aimed. */
export function releaseVerdictYieldsToAim(state, acquisition = state?.masslineAcquisition) {
  const verdict = state && state.masslineReleaseVerdict;
  const sel = acquisition?.selected;
  if (verdict && acquisition?.presentedPointer && sel) return true;
  if (!verdict || !sel || sel.status !== 'ready' || sel.targetId == null || sel.targetId === verdict.targetId) return false;
  const age = finite(state.simTime) - (finite(verdict.untilSimTime) - MASSLINE_VERDICT_PILL_S);
  return age > 0.6;
}
/** True when the stored release grade is stale: a re-latch under an unbroken grade, or a different aim. */
export function lineVerdictRetired(state, tethered, receipt) {
  const verdict = state && state.masslineReleaseVerdict;
  if (!verdict) return false;
  if (tethered && verdict.broke !== true && verdict.severed !== true) return true;
  return releaseVerdictYieldsToAim(state, receipt);
}

// INF-015 — each denial names the condition plus one useful next action. Keys are the
// normalized copy previewStatusCopy emits, so the pill and the acquisition caption agree.
export const DENIAL_NEXT_ACTION = Object.freeze({
  'LINE BLOCKED': 'REPOSITION FOR A CLEAR LINE',
  'OUT OF RANGE': 'CLOSE IN',
  'PROTECTED': 'PICK ANOTHER TARGET',
  'COOLDOWN': 'RELEASE AND RETRY',
  'ENDPOINT LOST': 'REACQUIRE',
  'REACQUIRE': 'REACQUIRE',
  'PAIR OUT OF RANGE': 'CLOSE IN',
  'ONE HEAVY ENDPOINT MAX': 'PICK A LIGHTER PAIR',
  'WOULD FORM LOOP': 'CUT THE ACTIVE LINE FIRST',
  'CUT ACTIVE LINE': 'CUT THE ACTIVE LINE FIRST',
  'Nothing to rope': 'AIM AT A BODY',
  'LINE FAILED': 'CHECK THE FIT AND RETRY',
  'MACHINE, NOT CARGO': 'HAUL THE LOOSE FREIGHT INSTEAD',
  'SCRIPTED MOTION': 'PICK A PHYSICAL BODY',
  "CAN'T ROPE THIS": 'PICK ANOTHER TARGET',
  'UNAVAILABLE': 'REPOSITION AND RETRY',
  'SPOOL OUT': 'REPAIR THE SPOOL',
});
export function denialNextAction(status, reason) {
  return DENIAL_NEXT_ACTION[previewStatusCopy(status, reason)] ?? 'REPOSITION AND RETRY';
}

// Wave G1 — the bracket says one state. A denial rides one short line: what is wrong ·
// what to do. Sentences stay off this mark.
export const BRACKET_DENIAL_REASON = Object.freeze({
  'LINE BLOCKED': 'BLOCKED · CHANGE ANGLE',
  'PROTECTED': 'PROTECTED · PICK ANOTHER',
  'COOLDOWN': 'LINE ON COOLDOWN',
  'ENDPOINT LOST': 'TARGET GONE · PICK AGAIN',
  'REACQUIRE': 'AIM AND REACQUIRE',
  // The pair validator (tetherGameplay isLargeBridleEndpoint) rejects two station / rock / planet / bolted /
  // 1800 t+ endpoints by type, not by the player-relative ANCHOR word.
  'ONE HEAVY ENDPOINT MAX': 'ONE FIXTURE MAX',
  'WOULD FORM LOOP': 'WOULD FORM LOOP',
  'CUT ACTIVE LINE': 'CUT ACTIVE LINE',
  'Nothing to rope': 'Nothing to rope',
  'LINE FAILED': 'NO LINE FORMED',
  'MACHINE, NOT CARGO': 'MACHINERY · ROPE LOOSE CARGO',
  'SCRIPTED MOTION': 'FIXED IN PLACE · PICK ANOTHER',
  "CAN'T ROPE THIS": "CAN'T ROPE THIS · PICK ANOTHER",
  'UNAVAILABLE': 'ROPE NOT READY · TRY AGAIN',
  'SPOOL OUT': 'SPOOL IS OUT',
});

export function resolveMasslineBracketRead(status, reason) {
  const copy = previewStatusCopy(status, reason);
  if (status === 'ready' || copy === 'READY') {
    return { state: 'CAN', text: 'CAN', reason: '' };
  }
  if (copy === 'OUT OF RANGE' || copy === 'PAIR OUT OF RANGE') {
    return { state: 'OUT OF RANGE', text: 'OUT OF RANGE', reason: '' };
  }
  const words = BRACKET_DENIAL_REASON[copy] || 'ROPE NOT READY · TRY AGAIN';
  return { state: 'DENIED', text: 'DENIED', reason: words };
}

export function bracketReadText(read) {
  if (!read) return '';
  return read.reason ? `${read.text} · ${read.reason}` : read.text;
}

/** What the glass paints. CAN and OUT OF RANGE are shapes on the mark; a denial keeps its what's-wrong · what-to-do line. */
export function bracketPaintText(read) {
  if (!read || read.state === 'CAN' || read.state === 'OUT OF RANGE') return '';
  return read.reason || '';
}

/** The out-of-range words a denial pill paints when there is no mark to draw the shape on. */
export const DENIAL_TOO_FAR_WORDS = 'TOO FAR · FLY CLOSER';
export const OUT_OF_REACH = 'Out of reach';

/**
 * What a denial pill paints. Out of range is normally a shape on the denied body's mark; a Shift-Tab pick
 * past the Line's reach refuses with no body to mark (the pill sits under the ship), so the words say it.
 */
export function denialPillPaintText(read, hasMark) {
  const paint = bracketPaintText(read);
  if (paint || hasMark || !read) return paint;
  return read.state === 'OUT OF RANGE' ? DENIAL_TOO_FAR_WORDS : '';
}

// The lock sigil can stand in for the Line only when it names the same
// body. A different pointer pick or a targetless press needs its own cue.
export function lineMarkSuppressed(state, receipt = lineAcquisition(state || {})) {
  const player = state && state.player;
  if (!player) return false;
  if (player.telekinesis?.phase === 'aim') return true;
  if (player.targetId == null) return false;
  const denial = state.masslineDenial;
  if ((denial?.aim?.active || denial?.reason === 'no-target') && state.simTime < denial.untilSimTime) return false;
  const pick = receipt?.selected;
  if (pick?.pointerPick && pick.targetId !== player.targetId) return false;
  return pick?.status !== 'ready' || pick.targetId === player.targetId;
}

// VERB-25 — a mass-seed anchor says its own state on the latch preview, so the pilot aiming at it
// can read whether the line will hold before committing. The word pairs with the bracket read: a
// locking seed still shows its denial shape, an armed seed shows HOLDS.
export function massSeedPreviewRead(entity) {
  const data = entity && entity.data;
  if (!data || data.massSeed !== true) return null;
  const st = data.massSeedState;
  const phase = st && typeof st.phase === 'string' ? st.phase : '';
  const eligible = isMassSeedTetherEligible(entity);
  let word;
  if (phase === 'travel') word = 'SEED EN ROUTE';
  else if (phase === 'locking') word = 'SEED LOCKING';
  else if (phase === 'warning') word = 'SEED UNSTABLE';
  else if (phase === 'collapsing') word = 'SEED COLLAPSING';
  else word = eligible ? 'SEED HOLDS' : 'SEED NOT READY';
  return { eligible, phase, word };
}

export function massSeedPreviewWord(entity) {
  const read = massSeedPreviewRead(entity);
  return read ? read.word : '';
}

// F4 — a body you can latch says what the swing will feel like BEFORE the line lands: the
// target's share of the coupled pair (the bridle's own fraction, m_t / (m_p + m_t)) bands the
// verdict, and the mass prints in the target panel's own bare-number convention. Seeds keep
// their VERB-25 word. Stations can serve as anchors.
export const MASS_BANDS = Object.freeze([
  { share: 0.8, word: "WON'T BUDGE" },
  { share: 0.55, word: 'HEAVY HAUL' },
  { share: 0.35, word: 'EVEN PULL' },
]);

export function massPreviewRead(entity, playerMass) {
  const body = entity && entity.physicsBody;
  const targetMass = finite((body && Number.isFinite(body.mass)) ? body.mass : (entity && entity.mass));
  const selfMass = finite(playerMass);
  if (!(targetMass > 0) || !(selfMass > 0)) return null;
  const share = targetMass / (selfMass + targetMass);
  const band = (MASS_BANDS.find((b) => share >= b.share) || { word: 'SWINGS LOOSE' }).word;
  const shown = Number.isInteger(targetMass) ? targetMass : Math.round(targetMass * 100) / 100;
  return { mass: targetMass, share, word: `MASS ${shown} · ${band}` };
}

export function massPreviewWord(entity, playerMass, state = null) {
  const read = massPreviewRead(entity, playerMass);
  if (!read) return '';
  return isCrackerRunWorkLoad(state, entity)
    ? `${targetDisplayName(entity, { state }).toUpperCase()} · ${read.word}` : read.word;
}

// fh2-feel-verbs-line-aim-mass-tag — the Rope prompt's ratio tag: target mass over the player
// ship's mass, from the same streamed masses massPreviewRead reads (physics-body mass winning,
// then the mirrored bodyMassT, then the authored mass). Tiers: below 0.5 LIGHT, 0.5–1.5 EVEN,
// above 1.5–4 HEAVY, above 4 HUGE; the ratio prints to one decimal under 10, whole above. A tag
// is information only — weight never refuses a rope (R12), so there is no refusal field here and
// a HUGE body reads exactly as reachable as a LIGHT one. Null when either mass is unknown.
export function massTag(entity, playerMass) {
  if (!entity) return null;
  const coupled = couplingBodyMass(entity);
  const mirrored = Number(entity.bodyMassT);
  const targetMass = Number.isFinite(coupled) ? coupled
    : (Number.isFinite(mirrored) && mirrored > 0 ? mirrored : NaN);
  const selfMass = (playerMass && typeof playerMass === 'object')
    ? (() => { const c = couplingBodyMass(playerMass); const m = Number(playerMass.bodyMassT);
        return Number.isFinite(c) ? c : (Number.isFinite(m) && m > 0 ? m : NaN); })()
    : Number(playerMass);
  if (!(targetMass > 0) || !(selfMass > 0) || !Number.isFinite(targetMass) || !Number.isFinite(selfMass)) return null;
  const ratio = targetMass / selfMass;
  const tier = ratio < 0.5 ? 'LIGHT' : ratio <= 1.5 ? 'EVEN' : ratio <= 4 ? 'HEAVY' : 'HUGE';
  // On fixed bodies and station anchors the handling word is more useful than a
  // five-digit multiplier. Loose loads still show the ratio before a throw.
  if (lineBodyFixed(entity) || (entity.type === 'station' && ratio >= LINE_RELATION_ANCHOR_RATIO)) {
    return { ratio, tier, text: 'ANCHOR' };
  }
  const shown = ratio < 10 ? ratio.toFixed(1) : String(Math.round(ratio));
  return { ratio, tier, text: `x${shown} ${tier}` };
}

export function massTagText(entity, playerMass) {
  const tag = massTag(entity, playerMass);
  return tag ? tag.text : '';
}

/** Shape id on the acquisition mark: open diamond, broken ring, or crossed diamond. */
export function bracketShapeId(read) {
  if (!read) return '';
  if (read.state === 'CAN') return 'can';
  if (read.state === 'OUT OF RANGE') return 'range';
  return 'denied';
}

// A 3x ratio names the likely outcome; anything closer is comparable. Labels say LIKELY —
// a heavy object is never promised immovable.
export const MASS_ANCHOR_RATIO = 3;
export function resolveMassInterpretation(playerMass, targetMass) {
  const p = Number(playerMass);
  const t = Number(targetMass);
  if (!(p > 0) || !(t > 0) || !Number.isFinite(p) || !Number.isFinite(t)) return null;
  if (p >= t * MASS_ANCHOR_RATIO) {
    return { key: 'likely-payload', short: 'PAYLOAD', title: 'Likely payload — it should move more than you' };
  }
  if (t >= p * MASS_ANCHOR_RATIO) {
    return { key: 'likely-anchor', short: 'ANCHOR', title: 'Likely anchor — you should move more than it; nothing is immovable' };
  }
  return { key: 'comparable', short: 'EVEN', title: 'Comparable mass — both bodies move' };
}

/** Mass the live solver couples: physics-body mass, else the authored entity mass. */
export function couplingBodyMass(entity) {
  const body = Number(entity && entity.physicsBody && entity.physicsBody.mass);
  if (Number.isFinite(body) && body > 0) return body;
  const mass = Number(entity && entity.mass);
  return Number.isFinite(mass) && mass > 0 ? mass : NaN;
}

/**
 * SFQ-B022 — throw, mutual swing, or self-sling, named from the two masses the
 * constraint actually couples. Null when either mass is missing. Not a hull-class label.
 */
export function latchCouplingRead(player, target) {
  return resolveMassInterpretation(couplingBodyMass(player), couplingBodyMass(target));
}

// SFQ-B023 — a cable failure is not a release grade. A line fails one physical way:
// the attachment authority's load envelope emits 'threshold'. The other reasons are
// older vocabulary still accepted from saves and replays. A deliberate cut, an
// accepted handoff, and a lost target stay off this set so they cannot wear LINE BROKE.
export const LINE_BREAK_REASONS = Object.freeze([
  'threshold', 'overload', 'snap', 'physics_break', 'integrity', 'brace_overload',
  'integrity-failure', 'catastrophic-overload', 'sustained-overload',
]);
export const LINE_BREAK_REASON_SET = new Set(LINE_BREAK_REASONS);

export function isLineBreakReason(reason) {
  return LINE_BREAK_REASON_SET.has(reason);
}

// A hostile blade or specialist cut is not an overload and not a grade.
// Same three reasons presentationOrchestrator treats as tether.break.severed.
export const LINE_SEVER_REASONS = Object.freeze([
  'ace_cut', 'specialist_cut', 'monofilament_sweep',
]);
export const LINE_SEVER_REASON_SET = new Set(LINE_SEVER_REASONS);

export function isLineSeverReason(reason) {
  return LINE_SEVER_REASON_SET.has(reason);
}

/** The player's own line: they own it, they are the load, or they control it.
 *  A sever's actorId is the cutter, not the line, so it does not count. */
export function lineBreakInvolvesPlayer(state, payload) {
  if (!state || !payload || state.playerId == null) return false;
  const pid = state.playerId;
  if (payload.ownerId === pid || payload.controllerId === pid || payload.targetId === pid) return true;
  if (isLineSeverReason(payload.reason)) return false;
  return payload.actorId === pid;
}

// INF-014 — line-load warning with hysteresis. Strain is the solver-owned break ratio the
// telemetry already mirrors (tether.strain); trend is strain per second. The warning turns on
// at high load (or moderate load climbing fast) and stays until the line relaxes well below
// the trip band, so a tightening turn reads distinctly from steady towing without chattering
// around the threshold. Presentation only — the solver is untouched. The steady trip point IS the
// envelope's warnRatio: the pill, the tether ring and tether:nearBreak sing at the same load.
export const LINE_LOAD_WARN_ON = LINE_ENVELOPE.warnRatio;
export const LINE_LOAD_WARN_RISING_ON = 0.6;
export const LINE_LOAD_RISE_RATE_ON = 0.5;
export const LINE_LOAD_WARN_OFF = 0.5;
// VERB-20 — both ends of a shared bridle load, already published on the remote mirror.
// The LINE pill is the existing load readout; this does not add another one.
export function resolveTetherShareHud(remote) {
  if (!remote) return null;
  const source = Number(remote.sourceShare);
  const target = Number(remote.targetShare);
  if (!Number.isFinite(source) || !Number.isFinite(target)) return null;
  if (source < 0 || target < 0) return null;
  return {
    source,
    target,
    text: `A ${source.toFixed(2)} · B ${target.toFixed(2)}`,
  };
}

// VERB-25 — one word on the existing latch caption: the seed is the anchor, and whether it holds.
export function masslineSeedPreviewText(preview) {
  if (!preview || typeof preview.word !== 'string' || !preview.word) return '';
  return `ANCHOR · ${preview.word}`;
}

export function resolveLineLoadWarning(strain, trendPerS, warned) {
  const s = Number(strain);
  if (!(s >= 0) || !Number.isFinite(s)) return false;
  if (warned) return s > LINE_LOAD_WARN_OFF;
  if (s >= LINE_LOAD_WARN_ON) return true;
  const trend = Number(trendPerS);
  return s >= LINE_LOAD_WARN_RISING_ON && Number.isFinite(trend) && trend >= LINE_LOAD_RISE_RATE_ON;
}

export function resolveReleaseCue(projection, options = {}) {
  const rawX = projection && Number(projection.x);
  const rawY = projection && Number(projection.y);
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return { visible: false };
  const viewportWidth = Math.max(60, Number(options.viewportWidth) || 1440);
  const viewportHeight = Math.max(60, Number(options.viewportHeight) || 900);
  const offscreen = projection.onScreen === false
    || rawX < 0 || rawX > viewportWidth || rawY < 0 || rawY > viewportHeight;
  const x = offscreen ? clampRange(rawX, 30, viewportWidth - 30) : rawX;
  const y = offscreen ? clampRange(rawY, 30, viewportHeight - 30) : rawY;
  const direction = offscreen
    ? offscreenDirection(rawX - viewportWidth / 2, rawY - viewportHeight / 2)
    : 'onscreen';
  const onSolution = !!options.onSolution;
  const waypoint = options.targetKind === 'waypoint' ? ' waypoint' : '';
  const state = onSolution ? 'open' : 'lining-up';
  // One verb. Timing is the tag's colour and its second frame (ml2-hot), never a second word.
  // A cue pinned to the screen corner has no room for that verb.
  const label = offscreen ? '' : 'THROW';
  const offscreenCopy = offscreen ? `, target offscreen ${direction}` : ', target onscreen';
  return {
    visible: true,
    x,
    y,
    offscreen,
    direction,
    state,
    label,
    ariaLabel: `Line throw${waypoint} window ${state}${offscreenCopy}`,
  };
}

/**
 * VERB-08 — the meeting diamond is the throw intercept. Hide it when the player is the body
 * that will move: the latched body is the player, or it outweighs the player (a heavy anchor
 * or a self-sling). A lighter payload still gets the diamond.
 */
export function meetingDiamondHidden(throwState, state) {
  if (!throwState || !state || state.playerId == null) return false;
  if (throwState.payloadId === state.playerId) return true;
  const get = state.entities && state.entities.get;
  if (typeof get !== 'function' || throwState.payloadId == null) return false;
  const player = get.call(state.entities, state.playerId);
  const anchor = get.call(state.entities, throwState.payloadId);
  if (!player || !anchor) return false;
  const anchorBody = Number(anchor.physicsBody && anchor.physicsBody.mass);
  const playerBody = Number(player.physicsBody && player.physicsBody.mass);
  const anchorMass = Number.isFinite(anchorBody) && anchorBody > 0 ? anchorBody : Number(anchor.mass);
  const playerMass = Number.isFinite(playerBody) && playerBody > 0 ? playerBody : Number(player.mass);
  return Number.isFinite(anchorMass) && Number.isFinite(playerMass) && anchorMass > playerMass;
}

// Resolve the world anchor independently from DOM projection. R3B release targets are captured
// when the line latches (or when a current precision-input intent repaints them), so a fixed point
// must stay fixed even when gun/UI selection or a stale aimWorld changes underneath the throw.
// The final payload-ray branch keeps old fixtures and partial runtime states readable.
export function resolveThrowMarkWorldPoint(throwState, state) {
  if (!throwState || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const releaseTarget = throwState.releaseTarget;
  // aimTargetId is the per-tick resolved holder; releaseTarget.targetId is the seed-time id and
  // only trustworthy while the bind carries no stable stamp — a stamped-but-unresolved bind means
  // the slot recycled, and its new occupant must not inherit the meeting diamond (the file's own
  // throwCollateralSpots already prefers the resolved id).
  const targetId = throwState.aimTargetId != null
    ? throwState.aimTargetId
    : (releaseTarget && !releaseTarget.stable ? releaseTarget.targetId : null);
  if (targetId != null) {
    const entity = state.entities.get(targetId);
    if (entity && entity.alive !== false && entity.pos
      && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z)) {
      return {
        x: entity.pos.x + finite(entity.vel && entity.vel.x) * MARK_PREDICTION_S,
        z: entity.pos.z + finite(entity.vel && entity.vel.z) * MARK_PREDICTION_S,
        targetKind: releaseTarget && releaseTarget.kind === 'waypoint' ? 'waypoint' : 'entity',
      };
    }
  }
  if (releaseTarget && releaseTarget.pos
    && Number.isFinite(releaseTarget.pos.x) && Number.isFinite(releaseTarget.pos.z)) {
    return {
      x: releaseTarget.pos.x,
      z: releaseTarget.pos.z,
      targetKind: releaseTarget.kind === 'waypoint' ? 'waypoint' : 'point',
    };
  }
  const payload = state.entities.get(throwState.payloadId);
  const solution = throwState.solution;
  if (!payload || !payload.pos || !solution || !Number.isFinite(solution.interceptAngle)) return null;
  return {
    x: payload.pos.x + Math.cos(solution.interceptAngle) * 220,
    z: payload.pos.z + Math.sin(solution.interceptAngle) * 220,
    targetKind: 'point',
  };
}

// INF-078: collateral-cue inputs. Only KNOWN bodies qualify — alive with a finite
// position and a measurable radius. The dead, the unpositioned, and the unmeasurable
// are uncertainty, not evidence, so they never trigger the cue. The actors (payload,
// player, aim target) are not bystanders.
export function throwPayloadEntity(throwState, state) {
  const id = throwState && throwState.payloadId;
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

export function throwPayloadPoint(throwState, state) {
  const payload = throwPayloadEntity(throwState, state);
  return payload && payload.pos ? { x: payload.pos.x, z: payload.pos.z } : null;
}

export function throwPayloadRadius(throwState, state) {
  const payload = throwPayloadEntity(throwState, state);
  return payload && Number.isFinite(payload.radius) ? payload.radius : 0;
}

export const EMPTY_HUD_OBJECT = Object.freeze({});

export function lineAcquisition(state, pointer = state.render?.linePointerAcquisition) {
  if (!pointer) return publishedLineAcquisition(state);
  if (pointer.selected?.status === 'ready' || pointer.cardDenial) return pointer;
  // Keep the hover card on the actual mesh. The F circle can mark a
  // reachable neighbour, but only for the same submitted pointer sample.
  const preview = publishedLineAcquisition(state);
  const aim = preview?.aim;
  if (preview?.selected?.pointerPick && preview.selected.status === 'ready'
      && preview.selected.targetId !== pointer.aim?.pickId
      && preview.validUntil >= state.simTime && aim?.active && pointer.aim?.active
      && aim.pickId === pointer.aim.pickId && aim.pickGeneration === pointer.aim.pickGeneration
      && Math.floor(aim.screenX) === Math.floor(pointer.aim.screenX)
      && Math.floor(aim.screenY) === Math.floor(pointer.aim.screenY)) {
    return { ...preview, presentedPointer: true };
  }
  return pointer;
}

export function publishedLineAcquisition(state) {
  const line = state.render?.combatLine;
  return line?.managed ? line.acquisition : state.masslineAcquisition;
}

export function acquisitionDisplayTarget(state, selected) {
  if (selected?.targetId == null) return null;
  const target = drawnBodyForId(state, selected.targetId);
  return target?.pos && target.alive !== false
    && (selected.occupantGeneration ?? null) === (target.occupantGeneration ?? null) ? target : null;
}

export function dartLessonIsCurrent(state, target) {
  // The accepted actor supplies the visible position. The matching spawn row owns the lesson.
  const spawn = state.entities?.get?.(target.id);
  const until = spawn?.data?.dartLessonUntilTick;
  return spawn?.alive === true && spawn.occupantGeneration === target.occupantGeneration
    && Number.isSafeInteger(until) && Number.isSafeInteger(state.tick) && state.tick < until;
}

export const STANDARD_LINE = ATTACHMENT_DEFS.find(def => def.id === 'tether_standard');
const DEFAULT_LINE_REACH_WU = STANDARD_LINE.maxLength;

/**
 * Maximum payout in world units, including the fitted spool and Swarm run modifier.
 */
export function lineReachForEntity(state, entity) {
  if (!entity) return DEFAULT_LINE_REACH_WU;
  const data = entity.data || {};
  const derivedSpool = Number(data.derived && data.derived.tetherSpoolMult);
  const runSpool = Number(data.swarmMods && data.swarmMods.tetherLenMult);
  const spoolMult = Math.max(1, Math.min(6,
    (Number.isFinite(derivedSpool) && derivedSpool > 0 ? derivedSpool : 1)
    * (Number.isFinite(runSpool) && runSpool > 0 ? runSpool : 1)));
  const reachScale = tetherReachScale(state, entity);
  return Math.round(DEFAULT_LINE_REACH_WU * spoolMult * (Number.isFinite(reachScale) && reachScale > 0 ? reachScale : 1));
}

/**
 * A ready latch callout uses the same surface distance and acquisition margin as the worker.
 * The submitted frame can supply drawn positions ahead of the structural mirror.
 */
export function latchTargetWithinReach(state, player, target, from = player?.pos, to = target?.pos) {
  if (!from || !to) return false;
  // The payout spool affects joint travel, not acquisition.
  const reach = DEFAULT_LINE_REACH_WU * tetherReachScale(state, player);
  const radius = Math.max(0, Number(target.radius) || 0);
  // The same test the sim's acquisition admission uses: the reach widened by the table margin.
  return Math.hypot(to.x - from.x, to.z - from.z) <= reach * (1 + INPUT_WINDOWS.rangeMarginFrac) + radius;
}

// VERB-29: the orbit assist publishes a live ship→anchor radius on every player flight frame
// (flightV3.js _flightFrame.orbitAssist) but nothing presented it. The ring the assist is holding
// the pilot to is centered on the tether anchor — the same lookup flightV3 makes — at the live
// radius the yaw-rate feed-forward is computed against. Idle/engaged resolves off `active`.
export function resolveOrbitAssistRing(state, player) {
  const oa = player && player._flightFrame && player._flightFrame.orbitAssist;
  if (!oa || oa.active !== true || !(Number(oa.targetRadius ?? oa.radius) > 0)) return null;
  const tether = state && state.player && state.player.tether;
  const anchor = tether && tether.targetId != null && state.entities
    && typeof state.entities.get === 'function'
    ? state.entities.get(tether.targetId) : null;
  if (!anchor || anchor.alive === false || !anchor.pos
    || !Number.isFinite(anchor.pos.x) || !Number.isFinite(anchor.pos.z)) return null;
  return {
    radius: Number(oa.targetRadius ?? oa.radius),
    x: anchor.pos.x,
    z: anchor.pos.z,
    direction: oa.direction,
    reason: oa.reason,
  };
}

export function previewStatusCopy(status, reason) {
  if (status === 'ready') return 'READY';
  // M3: snare_/bridle_ denial reasons carry their inner cause after the prefix — strip it so a
  // denied remote latch reads with the same words as a denied ordinary latch.
  const r = typeof reason === 'string'
    ? reason.replace(/^(snare|bridle)_/, '')
    : reason;
  if (status === 'protected' || r === 'protected') return 'PROTECTED';
  if (status === 'blocked' || r === 'blocked') return 'LINE BLOCKED';
  if (status === 'out-of-range' || r === 'out-of-range' || r === 'out_of_range') return 'OUT OF RANGE';
  if (status === 'cooldown' || r === 'cooldown') return 'COOLDOWN';
  if (r === 'target-lost' || r === 'endpoint_lost' || r === 'target_lost') return 'ENDPOINT LOST';
  if (r === 'preview-stale' || r === 'preview_stale') return 'REACQUIRE';
  if (r === 'pair_out_of_range') return 'PAIR OUT OF RANGE';
  if (r === 'two_heavy_endpoints') return 'ONE HEAVY ENDPOINT MAX';
  if (r === 'attachment_cycle') return 'WOULD FORM LOOP';
  if (r === 'controller_attachment_limit' || r === 'owner_attachment_limit') return 'CUT ACTIVE LINE';
  // M3: the previously-silent denials. "no words" was the bug — never fall through to nothing.
  if (r === 'no-target' || r === 'no_target') return 'Nothing to rope';
  if (r === 'create_failed' || r === 'unknown_attachment_def'
    || r === 'attachment_authority_unavailable' || r === 'authority_unavailable') {
    return 'LINE FAILED';
  }
  // Attachments create-fail reasons that used to read as a generic UNAVAILABLE.
  if (r === 'target_missing' || r === 'endpoint_stale') return 'ENDPOINT LOST';
  if (r === 'owner_missing' || r === 'controller_missing') return "CAN'T ROPE THIS";
  // An unavailable socket can be absent or occupied by any line.
  if (r === 'target_socket_unavailable') return "CAN'T ROPE THIS";
  if (r === 'physics_port_unavailable' || r === 'source_socket_unavailable'
    || r === 'physics_create_rejected'
    || r === 'physics_create_failed' || r === 'spawn_authority_unavailable'
    || r === 'endpoint_spawn_failed') {
    return 'LINE FAILED';
  }
  // SFQ-B021 — the ineligible classes name themselves instead of a generic UNAVAILABLE.
  if (r === 'site-machinery') return 'MACHINE, NOT CARGO';
  if (r === 'scripted-body') return 'SCRIPTED MOTION';
  if (r === 'not-tetherable') return "CAN'T ROPE THIS";
  if (r === 'spool_out' || r === 'spool-out') return 'SPOOL OUT';
  return 'UNAVAILABLE';
}

export function clampRange(value, min, max) {
  return Math.max(min, Math.min(max, finite(value)));
}

export function offscreenDirection(dx, dy) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ay < ax * 0.4) return dx < 0 ? 'left' : 'right';
  if (ax < ay * 0.4) return dy < 0 ? 'up' : 'down';
  return `${dy < 0 ? 'upper' : 'lower'} ${dx < 0 ? 'left' : 'right'}`;
}

const ARC_FALLBACK = [null, null];
/**
 * The throw arc the glass draws, read off the mirrored throw solution (never a second
 * predictor). A field-aware solution carries its own `projectedPath`; the constant-velocity
 * one carries only `predicted`, so its arc is the straight segment payload -> intercept.
 * `last` is the final path index drawn and `endpoint` is where the arc ends: the predicted
 * contact when the arc stops at contact, otherwise the last path sample. Null when the
 * solution is stale or degraded: a prediction that cannot be trusted draws nothing.
 */
export function throwArcRead(solution, from) {
  if (!solution || solution.degraded === true || solution.decisionStale === true) return null;
  let points = null;
  const projected = solution.projectedPath;
  if (Array.isArray(projected) && projected.length >= 2) {
    points = projected;
  } else {
    const predicted = solution.predicted;
    if (from && Number.isFinite(from.x) && Number.isFinite(from.z)
        && predicted && Number.isFinite(predicted.x) && Number.isFinite(predicted.z)) {
      points = ARC_FALLBACK;
      points[0] = from;
      points[1] = predicted;
    }
  }
  if (!points) return null;
  const impactIndex = solution.impactPathIndex;
  const stopsAtContact = points === projected && solution.onSolution
    && Number.isInteger(impactIndex) && impactIndex >= 0 && impactIndex < points.length;
  const last = stopsAtContact ? impactIndex : points.length - 1;
  return { points, last, stopsAtContact: !!stopsAtContact,
    endpoint: stopsAtContact ? solution.predicted : points[last] };
}

/**
 * Tension on the glass: bar width is the load (strain, or the larger end of a shared bridle) and
 * the amber warn colour is the hysteresis warning. Width and colour both encode strain.
 */
export function strainBarRead(shown, share, warned) {
  const bar = share && !(shown > 0.02) ? Math.max(share.source, share.target) : shown;
  return { fill: clamp01(bar), warn: !!warned && !share };
}
