// Who is marked, and what kind of thing it is. The mark itself is drawn by the living pointer
// (targetReticle.js, livingPointer.js); this module only answers the question for everyone who asks:
// the pointer, the camera pull, the hail glyph and the tests.

import { isFairGame, isHostileToPlayer } from '../systems/scannerReadModel.js';
import { contactHailAvailability } from '../data/contactHail.js';
import { resolveWorldPresentationEntity } from '../world/presentationSources.js';
import { createTargetTruth, projectTargetTruth } from '../combat/targetTruth.js';
import { presentedXZ } from './frameView.js';
import { latchTargetWithinReach, lineAcquisition } from '../ui/line/model.js';
import { taughtLatchKey } from '../onboarding/verbSpeech.js';

/**
 * How big the mark is: two body radii. Any wider and, at the close camera, it takes in the ships
 * packed beside the one it means.
 */
export const SIGIL_RADIUS_SCALE = 2.0;
export const SIGIL_RADIUS_MIN = 6;
// A circle wider than the screen cannot be read, so a capital hull's ring stops at 80 WU (about
// three quarters of the default frame's width across) and the hull fills more of it instead.
export const SIGIL_RADIUS_MAX = 80;

export const SIGIL_CLASS = Object.freeze({
  HOSTILE: 'hostile',
  FRIENDLY: 'friendly',
  CARGO: 'cargo',
});

export const PALETTE = Object.freeze({
  // hostile = red; friendly = allied pilots, hailable contacts and the game's own focus (blue);
  // cargo = any other object (gray).
  hostile: Object.freeze({ primary: 0xff2a3d }),
  // Blue leans cyan and gray leans cool so both stay in their colour family when the light-adding
  // blend lands on the orange Foundry floor (a plain blue went violet there, a plain gray peach).
  friendly: Object.freeze({ primary: 0x2eaaff }),
  // Lifted to about 0.9 luminance so the gray reads as
  // plainly as the red on a light shaft or the tan floor.
  cargo: Object.freeze({ primary: 0xc6d6ea }),
});

/**
 * Classify a subject for the sigil. Shares the HUD's shape policy verbatim.
 * @returns {string} one of SIGIL_CLASS.
 */
export function classifySelectionSubject(entity, hostile, focus = false) {
  if (!entity) return SIGIL_CLASS.CARGO;
  if (focus) return SIGIL_CLASS.FRIENDLY;
  return hostile ? SIGIL_CLASS.HOSTILE : SIGIL_CLASS.CARGO;
}

/** Object circles are smaller than a hostile's: one graduated ring at about 0.8x. */
export const SIGIL_OBJECT_SCALE = 0.8;
const _truth = createTargetTruth();
const _drawn = { x: 0, y: 0, z: 0 };

/**
 * The live subject entity, or null. The live SELECTION wins, and the engaged gun target only
 * subjects when there is no live selection, so the guns never fire at a ship with no mark anywhere.
 * Both answers come from the ONE target-truth projection (generation-safe, sensor-true: a
 * cloak-hidden hull gets no mark).
 */
function resolveSubjectEntity(state) {
  const player = (state && state.player) || null;
  const entities = state && state.entities;
  if (!player || !entities || typeof entities.get !== 'function') return null;
  const truth = projectTargetTruth(state, _truth);
  const selId = truth.selectedId;
  const selection = selId != null ? resolveWorldPresentationEntity(state, selId) : null;
  if (selection && selection.alive && selection.pos) return selection;
  const gunId = truth.effectiveGunTargetId != null && truth.effectiveGunTargetId !== selId
    ? truth.effectiveGunTargetId : null;
  const engaged = gunId != null ? entities.get(gunId) : null;
  return engaged && engaged.alive && engaged.pos ? engaged : null;
}

/**
 * Who is marked, and where the hull is DRAWN this frame (the frame record's presented pose, never
 * the sim position). A body that is not drawn gets no mark. An active swarm fight returns null.
 *
 * @returns {{id, x, y, z, radius, klass}|null} world-space subject, or null when unmarked.
 */
export function resolveSelectionSigil(state) {
  const r = resolveSelectionSigilSubject(state);
  if (r) {
    // A hostile lock is the aim, never the rope's pick (F ropes something else and throws it there).
    r.reach = r.klass !== SIGIL_CLASS.HOSTILE ? selectionReach(state, r.id) : null;
    // Keep the selection ring on its own target. Its F stencil is a Line prompt,
    // so it must agree with the separate bracket when a pointer owns the latch.
    const pick = lineAcquisition(state)?.selected;
    r.fKey = (!pick?.pointerPick || (r.id === pick.targetId && pick.status === 'ready')) && ropeKeyIsF(state);
  }
  return r;
}

// Is the Line's taught key literally F on the device in the player's hands? The glyph is only drawn
// when it is, so the circle never shows a key the player cannot press. Resolved when the settings or
// the prompt device change (and re-read every two seconds of calls), never per frame.
const _fKey = { settings: null, controls: null, device: null, n: 0, val: false };
function ropeKeyIsF(state) {
  const settings = state && state.settings;
  const controls = settings && settings.controls;
  const device = (state && state.input && state.input.promptDevice) || null;
  if (_fKey.settings !== settings || _fKey.controls !== controls || _fKey.device !== device || ++_fKey.n > 120) {
    _fKey.settings = settings; _fKey.controls = controls; _fKey.device = device; _fKey.n = 0;
    let key = '';
    try { key = taughtLatchKey(state, device || undefined); } catch (e) { key = ''; }
    _fKey.val = String(key).toUpperCase() === 'F';
  }
  return _fKey.val;
}

/**
 * The one drop rule for "is this lock still drawn": the sigil subject without the reach read. The
 * camera pull uses this so it releases on the same frame the mark does. Returns {id,x,y,z,radius,klass}
 * at the drawn pose, or null.
 */
export function selectionSigilDrawn(state) {
  return resolveSelectionSigilSubject(state);
}

// The hail glyph's one verdict: the LOCKED contact answers a hail (contactHail.js owns that
// call, through player.targetId) and is not hostile to the player. Hostile contacts keep the red
// class glyph-free even when a toll/parley channel answers. An allied ship can be blue without a channel.
// The verdict is read once per sim tick per state: resolveSelectionSigil and the camera both ask
// every frame, and contactHailAvailability walks contact classifications. Fail-closed: any throw
// or missing live route reads as "nobody answers", never as a glyph over the wrong hull.
const _hailVerdict = { state: null, tick: null, targetId: null, glyph: false };
export function lockedHailGlyph(state, subject) {
  const player = state && state.player;
  if (!player || !subject || subject.id == null || subject.id !== player.targetId) return false;
  const tick = Number.isInteger(state.tick) ? state.tick
    : Number.isFinite(state.simTime) ? Math.floor(state.simTime * 60) : 0;
  if (_hailVerdict.state === state && _hailVerdict.tick === tick
    && _hailVerdict.targetId === subject.id) return _hailVerdict.glyph;
  let glyph = false;
  try {
    const hostile = player.targetKind === 'hostile'
      || isHostileToPlayer(subject, player.team, state);
    if (!hostile) {
      const availability = contactHailAvailability(state);
      glyph = !!(availability && availability.enabled === true
        && availability.targetId === subject.id);
    }
  } catch (e) { glyph = false; }
  _hailVerdict.state = state; _hailVerdict.tick = tick;
  _hailVerdict.targetId = subject.id; _hailVerdict.glyph = glyph;
  return glyph;
}

function resolveSelectionSigilSubject(state) {
  const player = (state && state.player) || null;
  // A hailed ship with no lock held wears the same blue circle and hail glyph as the locked
  // hailable above: the scanner's published mirror (player.hailTargetId, job 32) names the
  // contact while the offer is live, and the glyph verdict rides the identical uHail path.
  // A real lock keeps priority (this branch only runs with no lock), and a hostile hailed
  // hull keeps its red verdict — fail-closed, like lockedHailGlyph, when hostility is unsure.
  if (player && player.targetId == null && player.hailTargetId != null
    && player.hailTargetId !== (state && state.playerId)) {
    const hailBody = resolveWorldPresentationEntity(state, player.hailTargetId);
    if (hailBody && hailBody.alive !== false && hailBody.pos && presentedXZ(state, hailBody, _drawn)) {
      let hostile = true;
      try { hostile = isHostileToPlayer(hailBody, player.team, state); } catch (e) { hostile = true; }
      if (!hostile) {
        return {
          id: hailBody.id, x: _drawn.x, y: _drawn.y, z: _drawn.z,
          radius: Math.max(2, Number(hailBody.radius) || 6),
          klass: SIGIL_CLASS.FRIENDLY,
          hailGlyph: true,
        };
      }
    }
  }
  // Blue: the game's own pointing. The one owner today is the authored onboarding trainer that the
  // flyby focus lease holds (player.flybyFocus {active, targetId}; the body carries
  // data.onboardingTraining and data.trainingFocusEligible). A Tab lock always wins over it.
  if (player && player.targetId == null) {
    const lease = player.flybyFocus;
    const body = lease && lease.active && lease.targetId != null
      ? resolveWorldPresentationEntity(state, lease.targetId) : null;
    if (body && body.alive !== false && body.pos
      && body.data && body.data.onboardingTraining === true && body.data.trainingFocusEligible === true
      && presentedXZ(state, body, _drawn)) {
      return {
        id: body.id, x: _drawn.x, y: _drawn.y, z: _drawn.z,
        radius: Math.max(2, Number(body.radius) || 6),
        klass: SIGIL_CLASS.FRIENDLY,
        hailGlyph: false,
      };
    }
  }
  const subject = resolveSubjectEntity(state);
  if (!subject || !subject.pos || !presentedXZ(state, subject, _drawn)) return null;
  // A locked hailable contact wears the blue friendly class and its hail glyph: the Tab/Shift-Tab
  // chooser only ever stamps hostile/object, so without this the first-dock cutter — a friendly
  // ship somebody can talk to — wore the grey cargo circle and said nothing about the channel.
  const hailGlyph = lockedHailGlyph(state, subject);
  const locked = !!(player && subject.id === player.targetId);
  // Share the scanner's team rule without treating owner-tagged crates or
  // the remains of a wrecked ally as living contacts.
  const ally = (subject.type === 'ship' || subject.type === 'drone') && !subject.derelict && !subject.data?.derelict
    && subject.team != null && subject.team === (player?.team ?? state.entities.get(state.playerId)?.team);
  return {
    id: subject.id,
    x: _drawn.x,
    y: _drawn.y,
    z: _drawn.z,
    radius: Math.max(2, Number(subject.radius) || 6),
    hailGlyph,
    // A Tab lock carries the sim's own verdict (player.targetKind: the same chooser that picked it),
    // so the colour never depends on a second hostility guess made here from partial mirror data.
    klass: locked && player.targetKind === 'hostile' ? SIGIL_CLASS.HOSTILE
      : hailGlyph || ally ? SIGIL_CLASS.FRIENDLY
      : isFairGame(subject, player && player.team, state) ? SIGIL_CLASS.HOSTILE
      : locked && player.targetKind === 'object' ? SIGIL_CLASS.CARGO
      : classifySelectionSubject(subject, isFairGame(subject, player && player.team, state)),
  };
}

export const REACH_IN = 'in-reach';
export const REACH_OUT = 'out-of-reach';

/**
 * Is the Shift-Tab object pick inside the Line's reach? Only an object pick (player.targetKind
 * 'object') has an answer; a hostile (Tab) or any other mark returns null. Same reach read and
 * same test the sim's acquisition admission and the Line caption use (latchTargetWithinReach),
 * so the ring and the F refusal can never disagree, and it needs no F press or fresh receipt.
 */
export function selectionReach(state, targetId) {
  const player = state && state.player;
  if (!player || player.targetKind !== 'object' || targetId == null || player.targetId !== targetId) return null;
  const entities = state.entities;
  const target = entities && typeof entities.get === 'function' ? entities.get(targetId) : null;
  if (!target || !target.pos || !player.pos) return null;
  return latchTargetWithinReach(state, player, target) ? REACH_IN : REACH_OUT;
}

export function sigilRadius(entityRadius, scale = SIGIL_RADIUS_SCALE) {
  const raw = Number(entityRadius);
  const base = Number.isFinite(raw) && raw > 0 ? raw : 6;
  const mul = Number.isFinite(scale) && scale > 0 ? scale : SIGIL_RADIUS_SCALE;
  return Math.min(SIGIL_RADIUS_MAX, Math.max(SIGIL_RADIUS_MIN, base * mul));
}
