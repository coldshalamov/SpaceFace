// Massline HUD surfaces (Wave M2, design/revamp/MASSLINE_PHYSICS_IDENTITY.md).
//
// Three read-only surfaces over massline2 runtime state, in the BP-11 "SYSTEMS-only surfacing
// module" style (DOM fully guarded; own scoped CSS; pointer-events none):
//
//   1. RELEASE-TIMING INDICATOR — the glowing read Robin asked for. While a throw is armed, a
//      diamond sits on the predicted intercept and ramps cool cyan → hot amber as the payload's
//      velocity sweeps toward the solution, pulsing white when the window is open ("release
//      NOW"). While merely latched with a selected target, a dimmer chevron shows the same read
//      for YOUR OWN exit (the self-sling timing).
//   2. CLOAK DETECTION RING — the world-radius circle showing how close someone must be to see
//      you; grows with thrust/fire, shrinks while coasting dark (pixel radius derived from
//      worldToScreen like the hud.js target arcs).
//   3. METER CHIPS — bullet-time and cloak energy as sf-chip pills with micro-fills, in a
//      standalone cluster beside the bottom-left stack (its own container; the three-anchor
//      layout contract is untouched).
//   4. CADENCE READOUT — the Massline Cadence overlay's pre-release instrument (phase, ON VECTOR
//      status, conditional coast-window strip), mounted in a mid-left instrument slot. Mounted,
//      fed and disposed by this system per the delivery's INTEGRATION-NOTES §6; it renders the
//      same solution mirror the throw diamond reads, so there is exactly one release authority.
//
// Reads only: state.massline2.*, state.player.tether, entities, helpers.worldToScreen. Writes
// nothing but its own DOM. Runs late in UPDATE_ORDER; every update exits immediately when the
// master flag is off or the DOM is absent (headless-safe by construction).
import { createSelectorRects } from './hudAvoidRects.js';
import { displayedPlayerLine } from '../core/inputCapture.js';
import { representativeActorForId, representativePlayer, structuralActorIsSuperseded } from '../render/representativeCombatActors.js';
import { massline2Flag } from '../data/featureFlags.js';
import { liveSwarmIronMaw } from '../combat/capitalBossGeometry.js';
import {
  clearHudSignature,
  clearHudSignatures,
  hudFieldsUnchanged,
} from './hudSkipUnchanged.js';
// Massline Cadence v1 overlay: the pre-release instrument (phase, ON VECTOR status, conditional
// coast-window strip, exit speed / signed clearance / line length). This module is the mount
// owner per the delivery's INTEGRATION-NOTES §6: we create it in _ensureDom, feed it state in
// update, and destroy it on disposal. It reads the SAME new solution mirror this file already
// consumes (state.massline2.throw.solution) — one authority, two surfaces: the world diamond
// below names WHERE the intercept sits, the panel names WHEN/status. No second model exists.
import { createMasslineCadenceReadout } from './masslineCadenceReadout.js';
import { createLineStrainReadout } from './lineStrainReadout.js';
// INF-078: the throw preview names protected bodies inside the predicted corridor using
// the law's own protected definition and the release geometry's advisory corridor. Read
// only on both sides — the cue never touches release authority.
import { isLawProtectedBody } from '../law/protectedBodies.js';
import { isWreckLike } from '../systems/scanner.js';
import { isThrowArmPayload } from '../systems/masslineThrow.js';
import { targetDisplayName } from './targetPanel.js';
import { isMassSeedTetherEligible, massSeedLatchPreview } from '../systems/massSeed.js';
import { resolveThrowCollateral, resolveThrowOwnRouteRisk } from '../combat/masslineReleaseGeometry.js';
import { announceStrokeGrade } from './stuntCallout.js';
import { formatSpeed } from './units.js';
import { isCrackerRunWorkLoad } from './crackerRunGuidance.js';
import { isSwarmGlass } from './swarmGlass.js';
import { lineReachForEntity } from './radar.js';
import { verbChip } from './controlPrompts.js';
import { releaseWindowOpen, throwActionCue } from './throwCue.js';
import { lineRelationWord, lineBodyMassT } from './lineRelation.js';
import { isAdventureFlight } from './attentionGlass.js';
import { openingHushesLatchVerb } from './openingLatchVerbRule.js';
import { isHudPresentationLean } from './hudLeanInputs.js';
import { masslineMarkRecord, tweenedMarkPoint } from './markerCanvas.js';

// Lead moving intercept targets by half a fixed sim step. The 60 ms CSS tween then bridges the
// slower real-time cadence when bullet time reduces sim updates to ~21 Hz.
const MARK_PREDICTION_S = 1 / 120;

// M3: denied latches get a 1.2 s floor pill — long enough to read the reason, short enough not
// to outlive the next attempt.
const MASSLINE_DENIAL_PILL_S = 1.2;
const LINE_PRESS_ACK_MS = 150;

// FB-007 — the drawn stroke fades over 2 s after it completes (the packet's fade law).
const DRAW_INK_FADE_S = 2;

// CV-THROW-1: a deliberate release gets a 1.8 s verdict pill anchored where the payload left —
// the grade (razor/clean/good/messy) plus the one cause the cadence law measured, so the next
// cut is a choice the player understands. Breaks and target loss are not graded aloud.
const MASSLINE_VERDICT_PILL_S = 1.8;
const VERDICT_GRADE_COPY = Object.freeze({
  razor: 'RAZOR',
  clean: 'CLEAN',
  good: 'GOOD',
  messy: 'MESSY',
});
const VERDICT_CAUSE_COPY = Object.freeze({
  tow: 'NEVER SWUNG',
  radial: 'OFF THE ARC',
  slack: 'LINE NOT LOADED',
  swing: 'NEEDED MORE SPEED',
  unobserved: 'UNGRADED',
});
/** True when a live release grade has been read for 0.6 s and a different ready candidate is aimed. */
export function releaseVerdictYieldsToAim(state, acquisition = state?.masslineAcquisition) {
  const verdict = state && state.masslineReleaseVerdict;
  const sel = acquisition?.selected;
  if (!verdict || !sel || sel.status !== 'ready' || sel.targetId == null || sel.targetId === verdict.targetId) return false;
  const age = finite(state.simTime) - (finite(verdict.untilSimTime) - MASSLINE_VERDICT_PILL_S);
  return age > 0.6;
}
/** True when the stored release grade is stale: a re-latch under an unbroken grade, or a different aim. */
function lineVerdictRetired(state, tethered, receipt) {
  const verdict = state && state.masslineReleaseVerdict;
  if (!verdict) return false;
  if (tethered && verdict.broke !== true && verdict.severed !== true) return true;
  return releaseVerdictYieldsToAim(state, receipt);
}
export function releaseVerdictCopy(rating, { plain = false } = {}) {
  if (!rating || typeof rating !== 'object') return '';
  // X3 Adventure glass: one plain word at the body. The measured cause and the kept-share
  // percentage belong to the details surfaces, not the flight glass.
  if (plain) {
    if (rating.broke === true) return 'BROKE';
    if (rating.severed === true) return 'CUT';
    if (rating.quickThrow === true) return 'QUICK';
    return VERDICT_GRADE_COPY[rating.classification] || 'THROWN';
  }
  // A failure snap is not a grade. Ordinary release keeps the crest/swing copy below.
  if (rating.broke === true) return 'LINE BROKE';
  if (rating.severed === true) return 'LINE CUT';
  // THROW-01: a throw on a short swing is a throw, not a messy release.
  if (rating.quickThrow === true) return 'QUICK THROW';
  const grade = VERDICT_GRADE_COPY[rating.classification] || 'THROWN';
  // FB-006 — a release that ends a ride grades the ride: how much of the anchor's speed the
  // pilot kept at the cut. The ride cause names the specific lesson before the generic swing.
  if (rating.ride && Number.isFinite(rating.ride.keptFraction)) {
    return `${grade} · KEPT ${Math.round(Math.max(0, Math.min(1, rating.ride.keptFraction)) * 100)}%`;
  }
  if (rating.releasedAtApex) return `${grade} · AT THE APEX`;
  const cause = rating.classification === 'razor' || rating.classification === 'clean'
    ? 'AT THE CREST'
    : VERDICT_CAUSE_COPY[rating.technique] || 'OFF THE SWING';
  return `${grade} · ${cause}`;
}

function isQuickThrowVerdict(state, verdict) {
  if (verdict?.classification !== 'messy' || verdict.broke || verdict.severed) return false;
  const lastThrow = state.massline2?.throw?.lastThrow;
  // The rating is emitted with the cut or on the next reconciliation tick. Both clocks
  // are authoritative and cross the worker boundary even when multiple ticks share a frame.
  return verdict.targetId != null && lastThrow?.payloadId === verdict.targetId
    && Number.isSafeInteger(lastThrow.tick) && Number.isSafeInteger(verdict.observedTick)
    && (verdict.observedTick === lastThrow.tick || verdict.observedTick === lastThrow.tick + 1);
}
// Every renderer reusing this slot clears the previous acquisition or verdict style.
const VERDICT_GRADE_CLASSES = Object.freeze(['razor', 'clean', 'good', 'messy', 'break']);
function resetPreviewStyles(dom, readyDetonator = false, visorLatch = false) {
  if (!dom) return;
  setClass(dom.previewEl, 'ml2-ready-detonator', readyDetonator);
  setClass(dom.previewEl, 'ml2-visor-latch', visorLatch);
  setClass(dom.previewSvg, 'ml2-latch-leader', visorLatch);
  setClass(dom.previewMark, 'ml2-visor-latch-pin', visorLatch);
  setClass(dom.previewEl, 'ml2-preview-verdict', false);
  for (const g of VERDICT_GRADE_CLASSES) {
    setClass(dom.previewEl, `ml2-verdict-${g}`, false);
    setClass(dom.previewMark, `ml2-verdict-${g}`, false);
  }
}

// INF-015 — each denial names the condition plus one useful next action. Keys are the
// normalized copy previewStatusCopy emits, so the pill and the acquisition caption agree.
const DENIAL_NEXT_ACTION = Object.freeze({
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
  'Aim at something to grab it': 'AIM AT A BODY',
  'LINE FAILED': 'CHECK THE FIT AND RETRY',
  'MACHINE, NOT CARGO': 'HAUL THE LOOSE FREIGHT INSTEAD',
  'SCRIPTED MOTION': 'PICK A PHYSICAL BODY',
  'CANNOT LATCH': 'PICK ANOTHER TARGET',
  'UNAVAILABLE': 'REPOSITION AND RETRY',
  'SPOOL OUT': 'REPAIR THE SPOOL',
});
export function denialNextAction(status, reason) {
  return DENIAL_NEXT_ACTION[previewStatusCopy(status, reason)] ?? 'REPOSITION AND RETRY';
}

// Wave G1 — the bracket says one state. A three-word reason rides with DENIED.
// Sentences and next-action tutorials stay off this mark.
const BRACKET_DENIAL_REASON = Object.freeze({
  'LINE BLOCKED': 'LINE IS BLOCKED',
  'PROTECTED': 'BODY IS PROTECTED',
  'COOLDOWN': 'LINE ON COOLDOWN',
  'ENDPOINT LOST': 'ENDPOINT WAS LOST',
  'REACQUIRE': 'AIM AND REACQUIRE',
  // The pair validator (tetherGameplay isLargeBridleEndpoint) rejects two station / rock / planet / bolted /
  // 1800 t+ endpoints by type, not by the player-relative ANCHOR word.
  'ONE HEAVY ENDPOINT MAX': 'ONE FIXTURE MAX',
  'WOULD FORM LOOP': 'WOULD FORM LOOP',
  'CUT ACTIVE LINE': 'CUT ACTIVE LINE',
  'Aim at something to grab it': 'Aim at something to grab it',
  'LINE FAILED': 'NO LINE FORMED',
  'MACHINE, NOT CARGO': 'MACHINE, NOT CARGO',
  'SCRIPTED MOTION': 'SCRIPTED MOTION',
  'CANNOT LATCH': 'CANNOT LATCH',
  'UNAVAILABLE': 'LATCH NOT READY',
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
  const words = BRACKET_DENIAL_REASON[copy] || 'LATCH NOT READY';
  return { state: 'DENIED', text: 'DENIED', reason: words };
}

export function bracketReadText(read) {
  if (!read) return '';
  return read.reason ? `${read.text} · ${read.reason}` : read.text;
}

/** What the glass paints. CAN and OUT OF RANGE are shapes on the mark; a denial keeps its three-word reason. */
export function bracketPaintText(read) {
  if (!read || read.state === 'CAN' || read.state === 'OUT OF RANGE') return '';
  return read.reason || '';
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
// their VERB-25 word; stations are not latch candidates and read nothing.
const MASS_BANDS = Object.freeze([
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

/** Shape id on the acquisition mark: open diamond, broken ring, or crossed diamond. */
export function bracketShapeId(read) {
  if (!read) return '';
  if (read.state === 'CAN') return 'can';
  if (read.state === 'OUT OF RANGE') return 'range';
  return 'denied';
}

const BRACKET_SHAPE_CLASSES = Object.freeze(['ml2-shape-can', 'ml2-shape-range', 'ml2-shape-denied']);

function setBracketShape(mark, shape) {
  if (!mark) return;
  for (const name of BRACKET_SHAPE_CLASSES) setClass(mark, name, name === `ml2-shape-${shape}`);
  setAttr(mark, 'data-bracket-shape', shape || '');
}

function rectsOverlap(a, b) {
  const x = Number(b?.x ?? b?.left), y = Number(b?.y ?? b?.top);
  const w = Number(b?.w ?? b?.width), h = Number(b?.h ?? b?.height);
  return a.x < x + w && a.x + a.w > x && a.y < y + h && a.y + a.h > y;
}

// The bracket stays on its body; its words can move around the hull and the live HUD.
export function placeBracketWords(mark, hull, label, viewport, hudObstacles = [], lifted = false) {
  const w = Math.max(1, Number(label && label.w) || 1);
  const h = Math.max(1, Number(label && label.h) || 1);
  const gap = 16;
  const vw = viewport && viewport.w > 0 ? viewport.w : 1440;
  const vh = viewport && viewport.h > 0 ? viewport.h : 900;
  const clamp = (rect) => ({
    x: Math.max(8, Math.min(rect.x, Math.max(8, vw - w - 8))),
    y: Math.max(8, Math.min(rect.y, Math.max(8, vh - h - 8))),
    w,
    h,
  });
  const candidates = [
    { x: mark.x - w / 2, y: mark.y - h - gap },
    { x: mark.x - w / 2, y: mark.y + gap },
    { x: mark.x + gap, y: mark.y - h / 2 },
    { x: mark.x - w - gap, y: mark.y - h / 2 },
  ];
  if (lifted) {
    const wide = vw >= 1400 && vh >= 680;
    const reach = wide ? 59 : 37;
    const y = mark.y - h - (wide ? 77 : 23);
    if (mark.x + reach + w <= vw - 8) candidates.unshift({ x: mark.x + reach, y });
    else if (mark.x - reach - w >= 8) candidates.unshift({ x: mark.x - reach - w, y });
  }
  const extra = Array.isArray(hudObstacles) ? hudObstacles : [];
  const blockers = hull ? [hull, ...extra] : extra;
  const bounds = (box) => ({ x: Number(box?.x ?? box?.left), y: Number(box?.y ?? box?.top),
    w: Number(box?.w ?? box?.width), h: Number(box?.h ?? box?.height) });
  const clear = (rect) => blockers.every((box) => !rectsOverlap(rect, box));
  for (const candidate of candidates) {
    const rect = clamp(candidate);
    if (clear(rect)) return rect;
  }
  if (extra.length) {
    let best = null, bestDistance = Infinity;
    const consider = (x, y) => {
      const rect = clamp({ x, y });
      if (rect.x + w > vw - 8 || rect.y + h > vh - 8 || !clear(rect)) return;
      const distance = (rect.x + w / 2 - mark.x) ** 2 + (rect.y + h / 2 - mark.y) ** 2;
      if (distance < bestDistance) { best = rect; bestDistance = distance; }
    };
    // Try the nearest edges of the actual obstacles rather than pushing text through a dial.
    for (const item of blockers) {
      const box = bounds(item);
      if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) continue;
      consider(mark.x - w / 2, box.y - h - 8);
      consider(mark.x - w / 2, box.y + box.h + 8);
      consider(box.x - w - 8, mark.y - h / 2);
      consider(box.x + box.w + 8, mark.y - h / 2);
    }
    consider(8, 8); consider(vw - w - 8, 8);
    consider(8, vh - h - 8); consider(vw - w - 8, vh - h - 8);
    // Keep the mark and its accessible mass/denial read when a full-screen panel leaves no room.
    // A word parked in a far screen corner (over the touch controls, or over empty space) is not
    // attached to its mark any more: past ~200 px it hides, and the mark keeps its aria label.
    return best && bestDistance <= 200 * 200 ? best : { ...clamp(candidates[0]), hidden: true };
  }
  const hx = hull.x + hull.w / 2;
  const hy = hull.y + hull.h / 2;
  const dx = mark.x - hx;
  const dy = mark.y - hy;
  const len = Math.hypot(dx, dy);
  if (len < 1) {
    return clamp({ x: hx - w / 2, y: hull.y - h - gap });
  }
  const push = Math.max(hull.w, hull.h) + gap + Math.max(w, h);
  return clamp({
    x: hx + (dx / len) * push - w / 2,
    y: hy + (dy / len) * push - h / 2,
  });
}

const EMPTY_FLIGHT_OBSTACLES = Object.freeze([]);
const BRACKET_WORD_MEASUREMENTS = new WeakMap();
const BRACKET_SHARED_SIZES = new Map();

function bracketWordSize(element, text, viewport, lifted) {
  const portraitTouch = typeof document !== 'undefined'
    && document.documentElement?.dataset?.sfMobileFlight === '1' && viewport.h > viewport.w;
  const limit = Math.max(94, Math.min(viewport.w - 16, portraitTouch ? 160 : Infinity));
  const className = element?.className || '';
  const key = `${text}\u0000${limit}\u0000${className}`;
  const normKey = `${text.replace(/\d+/g, (m) => '0'.repeat(m.length))}\u0000${limit}\u0000${className}`;
  const sharedKey = `${className}\u0000${limit}\u0000${normKey}`;
  const previous = element && BRACKET_WORD_MEASUREMENTS.get(element);
  if (previous?.lastKey === key) return previous.lastSize;
  if (previous && previous.limit !== limit) {
    previous.byNorm?.clear();
    previous.limit = limit;
  }
  const estimated = estimateCaptionWidth(text);
  if (element) {
    const bindingEnd = lifted ? text.indexOf(' · ') : -1;
    if (bindingEnd > 0 && (element.textContent !== text || !element.querySelector('kbd'))) {
      const kbd = document.createElement('kbd');
      kbd.textContent = text.slice(0, bindingEnd);
      const separator = document.createElement('span');
      separator.className = 'ml2-visor-separator';
      separator.textContent = ' · ';
      const verb = document.createElement('span');
      verb.className = 'ml2-visor-verb';
      verb.textContent = text.slice(bindingEnd + 3);
      element.replaceChildren(kbd, separator, verb);
    } else if (bindingEnd <= 0 && element.textContent !== text) element.textContent = text;
    setStyle(element, 'display', 'block');
    setStyle(element, 'boxSizing', 'border-box');
    setStyle(element, 'maxWidth', `${limit}px`);
    setStyle(element, 'whiteSpace', 'normal');
    setStyle(element, 'overflowWrap', 'anywhere');
  }
  const cachedByNorm = previous?.byNorm?.get(normKey) || (element ? BRACKET_SHARED_SIZES.get(sharedKey) : null);
  if (cachedByNorm) {
    if (element) {
      let entry = previous;
      if (!entry || !entry.byNorm) {
        entry = { lastKey: key, lastSize: cachedByNorm, limit, byNorm: new Map() };
      }
      entry.byNorm.set(normKey, cachedByNorm);
      entry.lastKey = key;
      entry.lastSize = cachedByNorm;
      entry.limit = limit;
      BRACKET_WORD_MEASUREMENTS.set(element, entry);
    }
    return cachedByNorm;
  }
  // Estimate dimensions mathematically so target acquisition never forces a synchronous DOM layout read mid-frame.
  const size = {
    w: Math.min(limit, estimated),
    h: Math.max(30, Math.ceil(estimated / limit) * 16 + 14),
  };
  if (element) {
    let entry = previous;
    if (!entry || !entry.byNorm) {
      entry = { lastKey: key, lastSize: size, limit, byNorm: new Map() };
    }
    entry.byNorm.set(normKey, size);
    if (entry.byNorm.size > 64) entry.byNorm.delete(entry.byNorm.keys().next().value);
    BRACKET_SHARED_SIZES.set(sharedKey, size);
    if (BRACKET_SHARED_SIZES.size > 128) BRACKET_SHARED_SIZES.delete(BRACKET_SHARED_SIZES.keys().next().value);
    entry.lastKey = key;
    entry.lastSize = size;
    entry.limit = limit;
    BRACKET_WORD_MEASUREMENTS.set(element, entry);
  }
  return size;
}

function playerHullScreenRect(player, w2s) {
  if (!player || !player.pos || typeof w2s !== 'function') return null;
  const screen = projectWorld(w2s, player.pos.x, player.pos.z);
  if (!screen || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)) return null;
  const size = 64;
  return { x: screen.x - size / 2, y: screen.y - size / 2, w: size, h: size };
}

// A world caption belongs beside the body it names, never across the silhouette. Measure the
// body's projected radius on both ground axes (the camera's perspective makes one axis lie) and
// reserve that footprint plus a small air gap for the caption layout.
export function subjectHullScreenRect(subject, w2s) {
  if (!subject || !subject.pos || typeof w2s !== 'function') return null;
  const center = projectWorld(w2s, subject.pos.x, subject.pos.z);
  if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y) || center.onScreen === false) return null;
  const radius = Number.isFinite(subject.radius) && subject.radius > 0 ? subject.radius : 8;
  let screenRadius = 0;
  const edgeX = projectWorld(w2s, subject.pos.x + radius, subject.pos.z);
  if (edgeX && Number.isFinite(edgeX.x) && Number.isFinite(edgeX.y)) {
    screenRadius = Math.max(screenRadius, Math.hypot(edgeX.x - center.x, edgeX.y - center.y));
  }
  const edgeZ = projectWorld(w2s, subject.pos.x, subject.pos.z + radius);
  if (edgeZ && Number.isFinite(edgeZ.x) && Number.isFinite(edgeZ.y)) {
    screenRadius = Math.max(screenRadius, Math.hypot(edgeZ.x - center.x, edgeZ.y - center.y));
  }
  if (!(screenRadius > 4)) screenRadius = Math.max(18, radius * 2);
  const r = screenRadius + 14;
  return { x: center.x - r, y: center.y - r, w: r * 2, h: r * 2 };
}

function pointUnderHud(x, y, rects, pad = 16) {
  if (!Array.isArray(rects) && !(rects && typeof rects.length === 'number')) return false;
  const p = Number.isFinite(pad) ? pad : 0;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const left = Number(r?.left ?? r?.x);
    const top = Number(r?.top ?? r?.y);
    const w = Number(r?.width ?? r?.w);
    const h = Number(r?.height ?? r?.h);
    if (![left, top, w, h].every(Number.isFinite) || !(w > 0) || !(h > 0)) continue;
    if (x >= left - p && x <= left + w + p && y >= top - p && y <= top + h + p) return true;
  }
  return false;
}

// Cached world-prompt elements: the dock alert and the expanded floor-pad quote are re-validated
// live (isConnected plus the class/attribute the selector asks for) and re-resolved through their
// stable mounts while absent — the two document queries ran on every line-strain preview tick.
let alertsHostEl = null;
let floorpadsHostEl = null;
let promptDockEl = null;
let promptPadEl = null;
// Live class lists on the two mounts (the browser keeps them current): while no dock alert or pad
// quote is up, the gate reads a length instead of running a selector every preview tick.
let dockAlertList = null;
let floorPadList = null;

function firstDockAlert(host) {
  if (!host) return null;
  if (typeof host.getElementsByClassName !== 'function') return host.querySelector?.('.sf-alert--dock') || null;
  if (!dockAlertList) dockAlertList = host.getElementsByClassName('sf-alert--dock');
  return dockAlertList.length ? dockAlertList[0] : null;
}

function firstQuotedPad(host) {
  if (!host) return null;
  if (typeof host.getElementsByClassName !== 'function') return host.querySelector?.('.sf-fp[data-floor-quote]') || null;
  if (!floorPadList) floorPadList = host.getElementsByClassName('sf-fp');
  for (let i = 0; i < floorPadList.length; i += 1) {
    const pad = floorPadList[i];
    if (pad.hasAttribute?.('data-floor-quote')) return pad;
  }
  return null;
}

/** Shared world-prompt priority gate (HUD-2 Item 7): Dock > Floor-shop pad > Line latch.
 *  Never show two world prompts on screen at the same time. */
function higherWorldPromptActive() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return false;
  if (!(promptDockEl && promptDockEl.isConnected && promptDockEl.classList?.contains('sf-alert--dock'))) {
    if (!alertsHostEl || !alertsHostEl.isConnected) {
      alertsHostEl = document.getElementById('alerts') || null;
      dockAlertList = null;
    }
    promptDockEl = firstDockAlert(alertsHostEl);
  }
  const dock = promptDockEl;
  if (dock && !dock.hidden && dock.style?.display !== 'none') return true;
  if (!(promptPadEl && promptPadEl.isConnected && promptPadEl.hasAttribute?.('data-floor-quote'))) {
    if (!floorpadsHostEl || !floorpadsHostEl.isConnected) {
      floorpadsHostEl = document.getElementById('sf-floorpads') || null;
      floorPadList = null;
    }
    promptPadEl = firstQuotedPad(floorpadsHostEl);
  }
  const pad = promptPadEl;
  if (pad && !pad.hidden && pad.style?.display !== 'none' && !pad.classList?.contains?.('sf-fp--far')) {
    return true;
  }
  return false;
}

export const LIVE_HUD_PANEL_SELECTORS = '.orr-hud-cluster, #hud .orr-cluster__legend, .sf-rightdock, .sf-leftcontext, #sf-prompt-deck, .sf-visor-utility-row, .sf-sj__col';

// One cached snapshot of the live HUD panels (TTL, resize and HUD layout invalidation) per
// document: the acquisition preview re-places every frame and used to query + measure the panels
// each time (forced layout inside the frame).
let liveHudPanelRects = null;
let liveHudPanelDoc = null;
function collectLiveHudPanelRects(baseObstacles) {
  const out = Array.isArray(baseObstacles) ? baseObstacles.slice() : [];
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return out;
  if (!liveHudPanelRects || liveHudPanelDoc !== document) {
    liveHudPanelDoc = document;
    liveHudPanelRects = createSelectorRects(document, LIVE_HUD_PANEL_SELECTORS,
      { exclude: (el) => el.style?.display === 'none' });
  }
  for (const r of liveHudPanelRects.get()) {
    out.push({ left: r.x, top: r.y, width: r.w, height: r.h });
  }
  return out;
}

function placeHudBracketWords(owner, element, text, mark, player, w2s, viewport,
  obstacles = owner._flightTextObstacles, lifted = false, subject = null) {
  const padded = collectLiveHudPanelRects(obstacles).map((r) => ({
    x: Number(r?.x ?? r?.left) - 8,
    y: Number(r?.y ?? r?.top) - 8,
    w: Number(r?.w ?? r?.width) + 16,
    h: Number(r?.h ?? r?.height) + 16,
  }));
  const subjectRect = subjectHullScreenRect(subject, w2s);
  if (subjectRect) padded.push(subjectRect);
  return placeBracketWords(mark, playerHullScreenRect(player, w2s),
    bracketWordSize(element, text, viewport, lifted), viewport, padded, lifted);
}

// INF-013 — compact relative-mass interpretation for the acquisition readout: which body is
// going to move, read from the same effective masses the live physics path couples
// (entity.physicsBody.mass ?? entity.mass, the masses stepMassline receives as owner/target).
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

// SFQ-B023 — a cable failure is not a release grade. These reasons are the
// authored overload/threshold snaps. A deliberate cut, an accepted handoff, and
// a lost target stay off this set so they cannot wear LINE BROKE.
const LINE_BREAK_REASONS = Object.freeze([
  'threshold', 'overload', 'snap', 'physics_break', 'integrity',
  'integrity-failure', 'catastrophic-overload', 'sustained-overload',
]);
const LINE_BREAK_REASON_SET = new Set(LINE_BREAK_REASONS);

export function isLineBreakReason(reason) {
  return LINE_BREAK_REASON_SET.has(reason);
}

// A hostile blade or specialist cut is not an overload and not a grade.
// Same three reasons presentationOrchestrator treats as tether.break.severed.
const LINE_SEVER_REASONS = Object.freeze([
  'ace_cut', 'specialist_cut', 'monofilament_sweep',
]);
const LINE_SEVER_REASON_SET = new Set(LINE_SEVER_REASONS);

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

// The Line speaks one grammar (director 2026-11-23): the grade pill is the word. Tonnes, load
// percent and strain percent do not toast.
function lineReleaseReceipt() {
  return '';
}

// INF-014 — line-load warning with hysteresis. Strain is the solver-owned break ratio the
// telemetry already mirrors (tether.strain); trend is strain per second. The warning turns on
// at high load (or moderate load climbing fast) and stays until the line relaxes well below
// the trip band, so a tightening turn reads distinctly from steady towing without chattering
// around the threshold. Presentation only — the solver is untouched.
const LINE_LOAD_WARN_ON = 0.75;
export const LINE_LOAD_WARN_RISING_ON = 0.6;
const LINE_LOAD_RISE_RATE_ON = 0.5;
const LINE_LOAD_WARN_OFF = 0.5;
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

export const MASSLINE_HUD_CSS = `
#sf-ml2 { position:absolute; inset:0; pointer-events:none; z-index:6; }
#sf-ml2 .ml2-mark { position:absolute; left:0; top:0; will-change:transform;
  transition:transform 60ms linear; }
#sf-ml2 .ml2-mark.ml2-offscreen { filter:drop-shadow(0 0 7px rgba(2,6,11,0.92)); }
#sf-ml2 .ml2-mark-label { position:absolute; left:50%; top:calc(100% + 7px); transform:translateX(-50%);
  padding:2px 5px; border:1px solid currentColor; background:rgba(4,14,24,0.82); color:var(--ml2-c,var(--dp-lamp, #f2b950));
  font:750 12px/1.2 system-ui,sans-serif; letter-spacing:.06em; text-shadow:0 1px 2px #02060b;
  white-space:nowrap; }
#sf-ml2 .ml2-preview-link { position:absolute; inset:0; width:100%; height:100%; overflow:visible; }
#sf-ml2 .ml2-preview-line { stroke:rgba(242,185,80,0.6); stroke-width:1.5; stroke-dasharray:4 6;
  vector-effect:non-scaling-stroke; }
#sf-ml2 .ml2-latch-stem { display:none; fill:none; stroke:#d4ebf3; stroke-width:1.55; }
#sf-ml2 .ml2-latch-leader .ml2-latch-stem { display:block; }
#sf-ml2 .ml2-latch-leader .ml2-preview-line { display:none; }
#sf-ml2 .ml2-preview-link.ml2-snare-preview .ml2-preview-line { stroke:rgba(255,217,140,0.92);
  stroke-width:2.25; stroke-dasharray:10 5 2 5; filter:drop-shadow(0 0 5px rgba(242,185,80,0.72)); }
#sf-ml2 .ml2-preview-link.ml2-bridle-preview .ml2-preview-line { stroke:rgba(255,181,71,0.9);
  stroke-width:2; stroke-dasharray:7 5; filter:drop-shadow(0 0 4px rgba(242,185,80,0.55)); }
#sf-ml2 .ml2-preview.ml2-preview-snare { border-style:solid; border-left-width:1px; }
/* The acquisition MARK is the world anchor: it sits on the candidate itself, so the preview never
   needs a player-to-target link line (see _updateAcquisitionPreview). Shape, not colour, carries
   the state — diamond = ready, circle = protected, dashed = unavailable. */
#sf-ml2 .ml2-preview-mark { position:absolute; left:0; top:0; width:24px; height:24px;
  margin:-12px 0 0 -12px; will-change:transform; transition:transform 60ms linear;
  color:var(--ml2-p,var(--dp-lamp-hot, #ffd98c)); }
#sf-ml2 .ml2-preview-mark i { position:absolute; inset:0; border:2px solid currentColor;
  transform:rotate(45deg); box-shadow:0 0 9px currentColor; }
#sf-ml2 .ml2-preview-mark.ml2-press-ack i {
  outline:2px solid var(--dp-lamp, #f2b950); outline-offset:2px; scale:.8;
}
#sf-ml2:is(.ml2-reduced-motion,.ml2-reduced-flash) .ml2-preview-mark.ml2-press-ack i {
  outline:1px solid var(--dp-ink-mute, #b0aea6); scale:none;
}
@media (prefers-reduced-motion: reduce) {
  #sf-ml2 .ml2-preview-mark.ml2-press-ack i {
    outline:1px solid var(--dp-ink-mute, #b0aea6); scale:none;
  }
}
#sf-ml2 .ml2-preview-mark.ml2-mark-protected i { border-radius:0; transform:none; border-style:double; }
#sf-ml2 .ml2-preview-mark.ml2-mark-unavailable { color:var(--dp-ink-dim, #a9a696); }
#sf-ml2 .ml2-preview-mark.ml2-mark-unavailable i { border-style:dashed; box-shadow:none; }
/* Phase 4.2 — the latch state is the shape (no circles — owner 2026-11-23). CAN is an open
   diamond, range is an open half-diamond chevron, a denial is a diamond with a cross. */
#sf-ml2 .ml2-preview-mark.ml2-shape-can i { border-style:solid; border-radius:0; transform:rotate(45deg);
  box-shadow:0 0 9px currentColor; background:none; }
#sf-ml2 .ml2-preview-mark.ml2-shape-range i { border-style:dashed; border-radius:0; transform:rotate(45deg);
  border-right-color:transparent; border-bottom-color:transparent; box-shadow:none; background:none; }
#sf-ml2 .ml2-preview-mark.ml2-shape-denied i { border-style:solid; border-radius:0; transform:rotate(45deg);
  box-shadow:none;
  background:linear-gradient(currentColor, currentColor) center/2px 70% no-repeat,
    linear-gradient(currentColor, currentColor) center/70% 2px no-repeat; }
#sf-ml2 .ml2-preview-mark.ml2-bridle-source { color:var(--dp-lamp, #f2b950); }
#sf-ml2 .ml2-preview-mark.ml2-bridle-source i { inset:2px; transform:none; box-shadow:0 0 9px currentColor; }
#sf-ml2 .ml2-preview-mark.ml2-bridle-target { color:#ffb547; }
#sf-ml2 .ml2-preview-mark.ml2-offscreen { filter:drop-shadow(0 0 7px rgba(2,6,11,0.92)); }
#sf-ml2 .ml2-preview { position:absolute; left:0; top:0; min-width:94px;
  transform:translate3d(-9999px,-9999px,0); padding:6px 9px 5px 9px;
  border:1px solid var(--dp-lamp-dim, #8a6b3a); border-left-width:1px;
  /* A world prompt may stand on a pale boss hull or a sunlit deck: the plate is the backing,
     not a gradient that fades away under the verb. */
  background:linear-gradient(90deg,rgba(6,10,14,0.95),rgba(6,10,14,0.91));
  clip-path:polygon(0 0,calc(100% - 8px) 0,100% 8px,100% 100%,8px 100%,0 calc(100% - 8px));
  color:var(--dp-ink-hi, #f4f1ea); text-shadow:0 1px 2px #02060b, 0 0 7px rgb(2 6 11 / .82); white-space:nowrap;
  font:650 12px/1.28 var(--dp-face-read, system-ui), sans-serif; letter-spacing:.1em; text-transform:uppercase;
  animation:ml2preview 1.3s ease-in-out infinite; }
#sf-ml2 .ml2-preview.ml2-preview-blocked,
#sf-ml2 .ml2-preview.ml2-preview-protected,
#sf-ml2 .ml2-preview.ml2-preview-out-of-range,
#sf-ml2 .ml2-preview.ml2-preview-invalid { border-style:dashed; color:#ffd08a; }
#sf-ml2 .ml2-preview.ml2-preview-offscreen { border-style:dashed; }
#hud #sf-ml2 .ml2-preview.ml2-ready-detonator {
  color:var(--dp-phos, #dfeeff); font-weight:700; text-shadow:0 1px 4px #02060b, 0 0 5px #02060b;
  animation:none; opacity:1;
}
/* CV-THROW-1 — a release verdict is a result, not a prompt: steady (no attention pulse),
   solid frame. Earned grades take the cadence mint; a messy cut stays warn-amber. */
#sf-ml2 .ml2-preview.ml2-preview-verdict { border-style:solid; animation:none; }
#sf-ml2 .ml2-preview.ml2-verdict-razor { color:#85e9ca; border-color:rgba(133,233,202,0.8); }
#sf-ml2 .ml2-preview.ml2-verdict-clean { color:#a9e8d0; }
#sf-ml2 .ml2-preview.ml2-verdict-good { color:var(--dp-ink, #e8e2d4); }
#sf-ml2 .ml2-preview.ml2-verdict-messy { color:#ffd08a; border-style:dashed; }
#sf-ml2 .ml2-preview.ml2-verdict-break { color:#ff8d7a; border-style:solid; }
#sf-ml2 .ml2-preview-mark.ml2-verdict-razor { color:#85e9ca; }
#sf-ml2 .ml2-preview-mark.ml2-verdict-clean { color:#a9e8d0; }
#sf-ml2 .ml2-preview-mark.ml2-verdict-good { color:var(--dp-ink, #e8e2d4); }
#sf-ml2 .ml2-preview-mark.ml2-verdict-messy { color:#ffd08a; }
#sf-ml2 .ml2-preview-mark.ml2-verdict-break { color:#ff8d7a; }
@keyframes ml2preview { 0%,100% { opacity:0.78; } 50% { opacity:1; } }
/* §22 F1 — the release ghost: a thin predicted arc of the payload's own post-release path,
   drawn from the same solution the diamond reads. Cooler and thinner than the intercept mark —
   it is the future, not the target — and it warms to the same amber when the window opens. */
#sf-ml2 svg.ml2-ghost { position:absolute; inset:0; width:100%; height:100%; overflow:visible; }
#sf-ml2 .ml2-ghost-path { fill:none; stroke:rgba(140,190,235,0.5); stroke-width:1.4;
  stroke-dasharray:3 7; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-ml2 svg.ml2-ghost.ml2-hot .ml2-ghost-path { stroke:rgba(255,217,140,0.85); }
/* FB-007 — the drawn stroke is ink on the same glass: the flown prefix dims behind the ship,
   the ink ahead stays bright, and the whole ribbon fades over DRAW_INK_FADE_S once graded. */
#sf-ml2 svg.ml2-ink { position:absolute; inset:0; width:100%; height:100%; overflow:visible; }
#sf-ml2 .ml2-ink-ahead { fill:none; stroke:rgba(242,185,80,0.55); stroke-width:1.6;
  stroke-dasharray:5 4; stroke-linecap:round; vector-effect:non-scaling-stroke; }
#sf-ml2 .ml2-ink-flown { fill:none; stroke:rgba(242,185,80,0.22); stroke-width:1.6;
  stroke-linecap:round; vector-effect:non-scaling-stroke; }
/* A graded stroke keeps the verdict colours the release pill already uses. Live ink stays gold. */
#sf-ml2 svg.ml2-ink[data-grade="razor"] .ml2-ink-ahead { stroke:rgba(133,233,202,0.92); }
#sf-ml2 svg.ml2-ink[data-grade="razor"] .ml2-ink-flown { stroke:rgba(133,233,202,0.38); }
#sf-ml2 svg.ml2-ink[data-grade="clean"] .ml2-ink-ahead { stroke:rgba(169,232,208,0.9); }
#sf-ml2 svg.ml2-ink[data-grade="clean"] .ml2-ink-flown { stroke:rgba(169,232,208,0.36); }
#sf-ml2 svg.ml2-ink[data-grade="good"] .ml2-ink-ahead { stroke:rgba(232,226,212,0.88); }
#sf-ml2 svg.ml2-ink[data-grade="good"] .ml2-ink-flown { stroke:rgba(232,226,212,0.34); }
#sf-ml2 svg.ml2-ink[data-grade="messy"] .ml2-ink-ahead { stroke:rgba(255,208,138,0.9); stroke-dasharray:2 6; }
#sf-ml2 svg.ml2-ink[data-grade="messy"] .ml2-ink-flown { stroke:rgba(255,208,138,0.4); }
/* The throw and self-sling aims are words only ('F · THROW'): no ring, diamond or tick sits on
   the target. The release ghost path draws where the throw will fly; the tag's colour names the
   timing. A degraded solution paints nothing at all. */
#sf-ml2 .ml2-throw, #sf-ml2 .ml2-self { width:0; height:0; }
#sf-ml2 .ml2-self { opacity:0.8; }
#sf-ml2 .ml2-self.ml2-hot { opacity:1; }
/* The open window reads without colour too: the tag itself gains a second frame. */
#sf-ml2 .ml2-throw.ml2-hot .ml2-mark-label, #sf-ml2 .ml2-self.ml2-hot .ml2-mark-label { outline:1px solid currentColor; outline-offset:2px; }
/* PB-MASS-A SF-023: the cutter-commit mark sits ON the player's rope at the bite point. A bare
   hot X with no enclosing shape — an X inside a diamond already means "denied", so the bite mark
   must not wear that silhouette. */
#sf-ml2 .ml2-threat-mark { width:26px; height:26px; margin:-13px 0 0 -13px; color:#ff8a5c; }
#sf-ml2 .ml2-threat-mark i { position:absolute; inset:0;
  background:linear-gradient(currentColor, currentColor) center/3px 100% no-repeat,
    linear-gradient(currentColor, currentColor) center/100% 3px no-repeat;
  transform:rotate(45deg); filter:drop-shadow(0 0 6px currentColor); }
#sf-ml2 .ml2-threat-mark .ml2-mark-label { color:#ffb59a; border-color:#ff8a5c; }
/* PB-MASS-A SF-024: the snag mark sits on the fouled point — a square hung open on one edge, in
   the same lamp amber every other line-state read on this HUD uses. */
#sf-ml2 .ml2-snag-mark { width:22px; height:22px; margin:-11px 0 0 -11px;
  color:var(--dp-lamp, #f2b950); }
#sf-ml2 .ml2-snag-mark i { position:absolute; inset:0; border:2px solid currentColor;
  border-right-style:dashed; box-shadow:0 0 8px currentColor; }
/* Lean (D3): the cut and snag glyphs, the ghost, ink and corner ticks draw on the HUD marker
   canvas; the marks keep only their words here. */
#sf-ml2.ml2-lean .ml2-threat-mark > i, #sf-ml2.ml2-lean .ml2-snag-mark > i { display:none; }
#sf-ml2 svg.ml2-ring { position:absolute; left:0; top:0; overflow:visible; }
#sf-ml2 .ml2-ring path, #sf-ml2 .ml2-ring circle { fill:none; stroke:var(--dp-lamp, #f2b950); stroke-width:1.4;
  opacity:0.62; }
/* VERB-29: the orbit-assist ticks center on the tether anchor (corner brackets, no circle). */
#sf-ml2 svg.ml2-orbit-ring { position:absolute; left:0; top:0; overflow:visible; }
#sf-ml2 .ml2-orbit-ring path, #sf-ml2 .ml2-orbit-ring circle { fill:none; stroke:rgba(140,190,235,0.52); stroke-width:1.2; }
#sf-ml2 .ml2-meters { position:absolute; left:50%; bottom:118px; transform:translateX(-50%);
  display:flex; flex-direction:row; flex-wrap:wrap; justify-content:center;
  gap:6px 8px; align-items:center; max-width:min(560px, 60vw); }
#sf-ml2 .ml2-pill { display:flex; align-items:center; gap:8px; padding:4px 10px;
  border-radius:4px;
  background:linear-gradient(180deg, rgb(16 20 28 / .90), rgb(11 14 20 / .90));
  border:1px solid rgb(236 230 216 / .12);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .05), 0 6px 16px -4px rgb(0 0 0 / .60);
  font:500 12px/1.3 var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  letter-spacing:.04em; color:var(--dp-ink, #e8e2d4); }
#sf-ml2 .ml2-pill .ml2-fill { width:64px; height:4px; border-radius:2px; background:rgb(236 230 216 / .14);
  position:relative; overflow:hidden; }
#sf-ml2 .ml2-pill .ml2-fill i { position:absolute; inset:0; transform-origin:left center; background:var(--dp-lamp, #f2b950); }
#sf-ml2 .ml2-pill.ml2-on { border-color:rgb(242 185 80 / .45); box-shadow:inset 0 1px 0 rgb(242 185 80 / .16), 0 0 10px var(--dp-lamp-bloom, rgba(242,185,80,0.3)); color:var(--dp-lamp-hot, #ffd98c); }
#sf-ml2 .ml2-pill.ml2-cloak .ml2-fill i { background:#9f8bff; }
#sf-ml2 .ml2-pill.ml2-cloak.ml2-on { border-color:rgba(159,139,255,.45); box-shadow:0 0 10px rgba(159,139,255,.28); color:#efeaff; }
#sf-ml2 .ml2-pill.ml2-strain .ml2-fill i { background:var(--dp-lamp, #f2b950); }
#sf-ml2 .ml2-pill.ml2-strain.ml2-warn { color:#ffd08a; border:1px solid #8a6b3a; }
#sf-ml2 .ml2-pill.ml2-strain.ml2-warn .ml2-fill i { background:#ff9d5c; }
/* Cadence instrument slot: mid-LEFT column — aligned to the exact same left HUD edge as
   .sf-leftcontext and seated cleanly below the comms/news strip and above the flight cluster. */
#sf-ml2 .ml2-cadence-slot { position:absolute;
  left:calc(var(--sf-hud-edge, 16px) + var(--sf-safe-inset-x, 0px)); top:max(168px, 20vh); transform:none; }
@media (max-height: 760px) {
  #sf-ml2 .ml2-cadence-slot { top:144px; }
}
#sf-ml2.ml2-reduced-motion .ml2-mark,
#sf-ml2.ml2-reduced-motion .ml2-preview-mark { transition:none; }
#sf-ml2.ml2-reduced-motion .ml2-preview { animation:none; opacity:1; }
@media (prefers-reduced-motion: reduce) {
  #sf-ml2 .ml2-mark, #sf-ml2 .ml2-preview-mark { transition:none; }
  #sf-ml2 .ml2-preview { animation:none; opacity:1; }
}
@media (forced-colors: active) {
  #sf-ml2 .ml2-preview { color:CanvasText; background:Canvas; border-color:CanvasText; forced-color-adjust:auto; }
  #sf-ml2 .ml2-preview-line { stroke:CanvasText; }
  #sf-ml2 .ml2-ghost-path { stroke:CanvasText; }
  #sf-ml2 .ml2-ring circle, #sf-ml2 .ml2-orbit-ring circle { stroke:CanvasText; fill:none; }
  #sf-ml2 .ml2-preview-mark { color:CanvasText; forced-color-adjust:auto; filter:none; }
  #sf-ml2 .ml2-preview-mark i { border-color:CanvasText; box-shadow:none; }
  #sf-ml2 .ml2-mark { color:CanvasText; forced-color-adjust:auto; filter:none; }
  #sf-ml2 .ml2-mark-label { color:CanvasText; background:Canvas; border-color:CanvasText; text-shadow:none; }
}
`;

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

const SCREEN_QUERY = { x: 0, y: 0, z: 0 };

function projectWorld(w2s, x, z) {
  SCREEN_QUERY.x = x;
  SCREEN_QUERY.y = 0;
  SCREEN_QUERY.z = z;
  return w2s(SCREEN_QUERY);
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
function throwPayloadEntity(throwState, state) {
  const id = throwState && throwState.payloadId;
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

function throwPayloadPoint(throwState, state) {
  const payload = throwPayloadEntity(throwState, state);
  return payload && payload.pos ? { x: payload.pos.x, z: payload.pos.z } : null;
}

function throwPayloadRadius(throwState, state) {
  const payload = throwPayloadEntity(throwState, state);
  return payload && Number.isFinite(payload.radius) ? payload.radius : 0;
}

const COLLATERAL_SPOTS = [];
// §22 F1 — the release ghost decimates a long projected path to a bounded polyline and always
// keeps the final point so the arc reaches the predicted contact, not a decimated shortfall.
const GHOST_MAX_POINTS = 48;
const GHOST_FALLBACK_POINTS = [null, null];

function ghostScreenPoint(w2s, p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  const s = projectWorld(w2s, p.x, p.z);
  if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) return null;
  return `${Math.round(s.x * 10) / 10} ${Math.round(s.y * 10) / 10}`;
}

function throwCollateralSpots(state, throwState) {
  const spots = COLLATERAL_SPOTS;
  let count = 0;
  const entities = state && state.entities;
  if (!entities || typeof entities.forEach !== 'function') {
    spots.length = 0;
    return spots;
  }
  const releaseTarget = throwState && throwState.releaseTarget;
  const aimId = throwState && throwState.aimTargetId != null
    ? throwState.aimTargetId
    : releaseTarget && releaseTarget.targetId;
  entities.forEach((entity) => {
    if (!entity || entity.id === (throwState && throwState.payloadId)
        || entity.id === state.playerId || entity.id === aimId) return;
    if (entity.alive === false || !entity.pos
        || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)
        || !Number.isFinite(entity.radius)) return;
    if (!isLawProtectedBody(entity)) return;
    const data = entity.data || {};
    // Scan-only identity stays concealed until resolved — same rule as the roster/panel.
    const raw = isWreckLike(entity) ? targetDisplayName(entity)
      : (data.displayName || data.name || data.label || entity.type || 'body');
    let spot = spots[count];
    if (!spot) spot = spots[count] = { x: 0, z: 0, r: 0, label: '' };
    spot.x = entity.pos.x;
    spot.z = entity.pos.z;
    spot.r = entity.radius;
    spot.label = String(raw).slice(0, 28).toUpperCase();
    count += 1;
  });
  spots.length = count;
  return spots;
}

const EMPTY_HUD_OBJECT = Object.freeze({});

function lineAcquisition(state) {
  const line = state.render?.combatLine;
  return line?.managed ? line.acquisition : state.masslineAcquisition;
}

function acquisitionDisplayTarget(state, selected) {
  if (selected?.targetId == null) return null;
  const actor = representativeActorForId(state, selected.targetId);
  const structural = actor ? null : state.entities?.get?.(selected.targetId);
  const target = actor || (structuralActorIsSuperseded(state, structural) ? null : structural);
  return target?.pos && target.alive !== false
    && (selected.occupantGeneration ?? null) === (target.occupantGeneration ?? null) ? target : null;
}

function dartLessonIsCurrent(state, target) {
  // The accepted actor supplies the visible position. The matching spawn row owns the lesson.
  const spawn = state.entities?.get?.(target.id);
  const until = spawn?.data?.dartLessonUntilTick;
  return spawn?.alive === true && spawn.occupantGeneration === target.occupantGeneration
    && Number.isSafeInteger(until) && Number.isSafeInteger(state.tick) && state.tick < until;
}

/**
 * A ready latch callout is a promise: this press will grab that body. In a Swarm fight the
 * acquisition receipt can outlive the gap it was published in, and a Wasp at the edge of the
 * frame can be past the Line's actual reach while the receipt still says ready. The radar's
 * Line ring already owns the live reach read, so the caption reads the same number: a target
 * outside it never wears the latch word. Mirrors the latch's own surface distance (hull radius
 * included).
 */
export function latchTargetWithinReach(state, player, target) {
  if (!player?.pos || !target?.pos) return false;
  const reach = lineReachForEntity(state, player);
  const radius = Math.max(0, Number(target.radius) || 0);
  return Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z) <= reach + radius;
}

function appendEntityFields(fields, cursor, state, id, entity = state.entities?.get?.(id)) {
  if (id == null) return cursor;
  fields[cursor++] = id;
  fields[cursor++] = entity && entity.alive !== false;
  fields[cursor++] = entity && entity.pos && entity.pos.x;
  fields[cursor++] = entity && entity.pos && entity.pos.z;
  fields[cursor++] = entity && entity.vel && entity.vel.x;
  fields[cursor++] = entity && entity.vel && entity.vel.z;
  fields[cursor++] = entity && entity.type;
  const data = entity && entity.data;
  fields[cursor++] = data && (data.displayName || data.name || data.label);
  return cursor;
}

/** Only values read by the Massline DOM route belong in this fixed scalar block. `state.tick` is
 * deliberately absent: it changes on every fixed step even while the displayed values are equal. */
function writeMasslineHudFields(fields, state, player) {
  const ml2 = state.massline2 || EMPTY_HUD_OBJECT;
  const throwState = ml2.throw || EMPTY_HUD_OBJECT;
  const solution = throwState.solution || EMPTY_HUD_OBJECT;
  const selfSolution = throwState.selfSolution || EMPTY_HUD_OBJECT;
  const cloak = ml2.cloak || EMPTY_HUD_OBJECT;
  const bulletTime = ml2.bulletTime || EMPTY_HUD_OBJECT;
  const playerState = state.player || EMPTY_HUD_OBJECT;
  const receipt = state.masslineAcquisition || EMPTY_HUD_OBJECT;
  const selected = receipt.selected || EMPTY_HUD_OBJECT;
  const snare = playerState.masslineSnarePreview || EMPTY_HUD_OBJECT;
  const bridle = state.masslineBridle || EMPTY_HUD_OBJECT;
  const camera = state.camera || EMPTY_HUD_OBJECT;
  const settings = state.settings || EMPTY_HUD_OBJECT;
  const video = settings.video || EMPTY_HUD_OBJECT;
  const access = settings.accessibility || EMPTY_HUD_OBJECT;
  let index = 0;
  // Quiescent fast-path: with no throw armed, no preview/snare/bridle/denial and
  // no tether, every world-anchored element is absent, so player pos and camera
  // churn cannot move a pixel — don't pay ~60 field writes to rediscover that.
  // Only settings-level scalars and always-on meters can still change the DOM.
  const denial0 = state.masslineDenial;
  // CV-THROW-1: a live release verdict is world-anchored DOM work — it must leave the
  // quiescent path or the grade would never paint (post-release IS the idle case).
  const verdict0 = state.masslineReleaseVerdict;
  // FB-007: a live drawn stroke is world-anchored ink — it leaves the quiescent path too, or
  // the line would never paint while the pilot flies it.
  const drawnStroke = state.input && state.input.autoTargetPath;
  const inkActive = !!(drawnStroke && drawnStroke.active === true
    && Array.isArray(drawnStroke.points) && drawnStroke.points.length >= 2);
  const quiescent = !throwState.armed && !solution.valid && !solution.onSolution
    && !selfSolution.onSolution && selfSolution.targetId == null
    && throwState.payloadId == null && throwState.aimTargetId == null
    && !(throwState.releaseTarget && throwState.releaseTarget.targetId != null)
    && selected.targetId == null && selected.status == null && receipt.id == null
    && bridle.phase == null && bridle.sourceId == null && bridle.lastDenial == null
    && snare.receiptId == null && !snare.valid
    && !(playerState.remoteMassline && playerState.remoteMassline.active)
    && !(playerState.tether && playerState.tether.active)
    && !(state.massSeed && state.massSeed.latchPreview && state.massSeed.latchPreview.word)
    && !cloak.active && !bulletTime.active
    && denial0 == null && verdict0 == null && !inkActive;
  if (quiescent) {
    fields[index++] = 'idle';
    fields[index++] = video.fov;
    fields[index++] = !!video.motionReduce;
    fields[index++] = access.motionPreference;
    fields[index++] = !!access.flashReduce;
    fields[index++] = !!massline2Flag('bulletTime');
    fields[index++] = !!massline2Flag('cloak');
    fields[index++] = typeof window !== 'undefined' ? window.innerWidth : '';
    fields[index++] = typeof window !== 'undefined' ? window.innerHeight : '';
    fields[index++] = Math.round(finite(player && player.physicsBody && player.physicsBody.mass)
      || finite(player && player.mass));
    fields[index++] = !!cloak.available;
    fields[index++] = cloak.energy;
    fields[index++] = bulletTime.energy;
    return index;
  }
  fields[index++] = player && player.pos && player.pos.x;
  fields[index++] = player && player.pos && player.pos.z;
  fields[index++] = camera.zoom;
  fields[index++] = camera.tilt;
  fields[index++] = video.fov;
  fields[index++] = !!video.motionReduce;
  fields[index++] = access.motionPreference;
  fields[index++] = !!access.flashReduce;
  fields[index++] = !!throwState.armed;
  fields[index++] = !!solution.valid;
  fields[index++] = !!solution.onSolution;
  fields[index++] = solution.interceptAngle;
  fields[index++] = solution.errorRad;
  fields[index++] = solution.tolRad;
  fields[index++] = throwState.payloadId;
  fields[index++] = throwState.aimTargetId;
  fields[index++] = throwState.releaseTarget && throwState.releaseTarget.targetId;
  fields[index++] = throwState.releaseTarget && throwState.releaseTarget.pos && throwState.releaseTarget.pos.x;
  fields[index++] = throwState.releaseTarget && throwState.releaseTarget.pos && throwState.releaseTarget.pos.z;
  fields[index++] = throwState.releaseTarget && throwState.releaseTarget.kind;
  fields[index++] = !!selfSolution.onSolution;
  fields[index++] = selfSolution.errorRad;
  fields[index++] = selfSolution.tolRad;
  fields[index++] = selfSolution.targetId;
  fields[index++] = selfSolution.targetPos && selfSolution.targetPos.x;
  fields[index++] = selfSolution.targetPos && selfSolution.targetPos.z;
  // Cadence readout strip: the panel repaints only when this signature rolls, so every value it
  // renders rides here. (Massline Cadence overlay — solution mirror gained payloadSpeed,
  // clearance, decisionStale, fieldAware and the conditional coast `window`.)
  fields[index++] = solution.payloadSpeed;
  fields[index++] = solution.clearance;
  fields[index++] = !!solution.decisionStale;
  fields[index++] = !!solution.fieldAware;
  // INF-016: degraded confidence repaints the diamond the tick the target's turn trips it.
  fields[index++] = !!solution.degraded;
  fields[index++] = Math.round((Number(solution.turnRate) || 0) * 20) / 20;
  fields[index++] = !!(selfSolution && selfSolution.degraded);
  // §22 F1: the release ghost repaints with every fresh prediction sample — sampleTick rolls
  // when `predicted`/`projectedPath` change even if the scalars above happen to hold.
  fields[index++] = solution.sampleTick;
  fields[index++] = selfSolution.sampleTick;
  const cadenceWindow = solution.window;
  fields[index++] = !!cadenceWindow && !!cadenceWindow.reliable;
  fields[index++] = cadenceWindow && cadenceWindow.enterS;
  fields[index++] = cadenceWindow && cadenceWindow.exitS;
  fields[index++] = cadenceWindow ? cadenceWindow.reason : null;
  fields[index++] = playerState.tether && playerState.tether.cadence
    ? playerState.tether.cadence.phase : null;
  fields[index++] = playerState.tether && playerState.tether.restLength;
  fields[index++] = !!cloak.active;
  fields[index++] = !!cloak.available;
  fields[index++] = cloak.energy;
  fields[index++] = cloak.radius;
  fields[index++] = !!bulletTime.active;
  fields[index++] = bulletTime.energy;
  fields[index++] = snare.receiptId;
  fields[index++] = !!snare.valid;
  fields[index++] = snare.source && snare.source.x;
  fields[index++] = snare.source && snare.source.z;
  fields[index++] = snare.target && snare.target.x;
  fields[index++] = snare.target && snare.target.z;
  const remoteLine = playerState.remoteMassline;
  fields[index++] = !!(remoteLine && remoteLine.active);
  fields[index++] = remoteLine && remoteLine.sourceShare;
  fields[index++] = remoteLine && remoteLine.targetShare;
  const seedAim = state.massSeed && state.massSeed.latchPreview;
  fields[index++] = seedAim && seedAim.targetId;
  fields[index++] = seedAim && seedAim.occupantGeneration;
  fields[index++] = seedAim ? seedAim.isMassSeedTetherEligible : null;
  fields[index++] = seedAim && seedAim.word;
  fields[index++] = bridle.phase;
  fields[index++] = bridle.sourceId;
  fields[index++] = bridle.sourceReceiptId;
  fields[index++] = bridle.lastDenial;
  fields[index++] = bridle.lastDenialTargetId;
  // M3 denial pill: the remaining-time field is quantized so the signature rolls over as the
  // pill ages out — a stale pill never survives its 1.2 s floor because inputs "didn't change".
  const denial = state.masslineDenial;
  fields[index++] = denial ? denial.reason : null;
  fields[index++] = denial ? denial.targetId : null;
  fields[index++] = denial ? Math.max(0, Math.ceil((finite(denial.untilSimTime) - finite(state.simTime)) * 4)) : 0;
  // CV-THROW-1 verdict pill: the same quantized expiry keeps a stale grade from surviving
  // its floor because inputs "didn't change".
  const verdict = state.masslineReleaseVerdict;
  fields[index++] = verdict ? verdict.classification : null;
  fields[index++] = verdict ? verdict.technique : null;
  fields[index++] = verdict ? verdict.targetId : null;
  fields[index++] = verdict ? (verdict.releasedAtApex === true) : false;
  // LINE BROKE and LINE CUT share a null grade. Without these two bits a hostile
  // cut lands on the same target in the same time bucket and the glass keeps BROKE.
  fields[index++] = verdict ? (verdict.broke === true) : false;
  fields[index++] = verdict ? (verdict.severed === true) : false;
  fields[index++] = isQuickThrowVerdict(state, verdict);
  fields[index++] = verdict ? Math.max(0, Math.ceil((finite(verdict.untilSimTime) - finite(state.simTime)) * 4)) : 0;
  fields[index++] = selected.status;
  fields[index++] = selected.reason;
  // The lesson can release the same candidate without a new acquisition receipt.
  fields[index++] = openingHushesLatchVerb(state);
  fields[index++] = selected.targetId;
  fields[index++] = selected.occupantGeneration;
  fields[index++] = selected.confidence;
  fields[index++] = selected.intentLabel;
  fields[index++] = selected.context;
  fields[index++] = selected.targetLabel;
  fields[index++] = selected.targetType;
  fields[index++] = receipt.id;
  fields[index++] = !!(playerState.tether && playerState.tether.active);
  fields[index++] = displayedPlayerLine(state)?.attachmentId;
  // VERB-29: the orbit ring repaints when the assist engages or the held radius shifts; the
  // anchor's drift is covered by appendEntityFields on the tether target below. The quiescent
  // gate already disqualifies every non-tethered frame, so this stays off the idle path.
  const orbitRing = resolveOrbitAssistRing(state, player);
  fields[index++] = !!orbitRing;
  fields[index++] = orbitRing ? Math.round(orbitRing.radius) : 0;
  // INF-013: effective masses + interpretation key — the caption repaints after cargo/fitting
  // changes because the signature rolls with them.
  fields[index++] = Math.round(finite(player && player.physicsBody && player.physicsBody.mass)
    || finite(player && player.mass));
  let selectedMass = 0;
  let seedTetherEligible = 0;
  let massSeedPhase = '';
  if (selected.targetId != null && state.entities && typeof state.entities.get === 'function') {
    const selectedEntity = state.entities.get(selected.targetId);
    const bodyMass = selectedEntity && selectedEntity.physicsBody && selectedEntity.physicsBody.mass;
    selectedMass = Math.round(finite(bodyMass) || finite(selectedEntity && selectedEntity.mass));
    // VERB-25: aiming at a seed publishes its latch eligibility into the preview model, so the
    // acquisition pill repaints the frame the anchor's lock flips rather than one frame late.
    const seedRead = massSeedPreviewRead(selectedEntity);
    if (seedRead) {
      seedTetherEligible = seedRead.eligible ? 1 : 0;
      massSeedPhase = seedRead.phase;
    }
  }
  fields[index++] = selectedMass;
  fields[index++] = seedTetherEligible;
  fields[index++] = massSeedPhase;
  // INF-014: solver-owned strain (quantized so the bar rolls with it).
  let strain = 0;
  if (playerState.tether && playerState.tether.active) {
    const raw = Number.isFinite(playerState.tether.strain)
      ? playerState.tether.strain
      : finite(playerState.masslineTelemetry && playerState.masslineTelemetry.strain);
    strain = Math.round(finite(raw) * 50) / 50;
  }
  fields[index++] = strain;
  // SFQ-B026: the LINE pill's displayed value — the display-smoothed real load-vs-break-threshold
  // estimate, quantized like strain so the signature rolls with visible bar steps, not per-tick
  // smoothing noise.
  let tensionEstimate = 0;
  if (playerState.tether && playerState.tether.active) {
    const rawEstimate = Number.isFinite(playerState.tether.tensionEstimate)
      ? playerState.tether.tensionEstimate
      : finite(playerState.masslineTelemetry && playerState.masslineTelemetry.tensionEstimate);
    tensionEstimate = Math.round(finite(rawEstimate) * 50) / 50;
  }
  fields[index++] = tensionEstimate;
  // FB-006 — the RIDE chip repaints when the state flips or the measured figures move a step.
  const rideMirror = playerState.tether && playerState.tether.ride;
  fields[index++] = !!(rideMirror && rideMirror.active === true);
  fields[index++] = rideMirror && rideMirror.active === true
    ? Math.round(finite(rideMirror.speedGained) * 2) / 2 : 0;
  fields[index++] = rideMirror && rideMirror.active === true
    ? Math.round(finite(rideMirror.anchorSpeed) * 2) / 2 : 0;
  // FB-007 — the drawn-stroke ink: presence, flown head, band and quantized fade so the lines
  // repaint as the stroke grows, grades and fades without churning the whole signature.
  fields[index++] = inkActive;
  fields[index++] = inkActive ? drawnStroke.points.length : 0;
  fields[index++] = inkActive ? finite(drawnStroke.pointIndex, 1) : 0;
  const inkStroke = inkActive && drawnStroke.stroke && drawnStroke.stroke.band
    ? drawnStroke.stroke : null;
  fields[index++] = inkStroke ? inkStroke.band : null;
  // The completed stroke fades over DRAW_INK_FADE_S; the alpha step joins the signature so the
  // fade repaints in visible steps instead of churning the whole signature every tick.
  const inkFade = inkStroke && state.masslineInk
    ? 1 - Math.max(0, finite(state.simTime) - finite(state.masslineInk.fadeStart)) / DRAW_INK_FADE_S
    : 1;
  fields[index++] = inkStroke ? Math.max(0, Math.ceil(finite(inkFade) * 8)) : 0;
  fields[index++] = bridle.phase
    ? Math.max(0, Math.ceil(Number(bridle.expiresAt) - Number(state.simTime)))
    : '';
  fields[index++] = typeof window !== 'undefined' ? window.innerWidth : '';
  fields[index++] = typeof window !== 'undefined' ? window.innerHeight : '';
  fields[index++] = !!massline2Flag('bulletTime');
  fields[index++] = !!massline2Flag('cloak');
  index = appendEntityFields(fields, index, state, throwState.payloadId);
  index = appendEntityFields(fields, index, state, throwState.aimTargetId);
  index = appendEntityFields(
    fields,
    index,
    state,
    throwState.releaseTarget && throwState.releaseTarget.targetId,
  );
  index = appendEntityFields(fields, index, state, selfSolution.targetId);
  index = appendEntityFields(fields, index, state, selected.targetId, acquisitionDisplayTarget(state, selected));
  index = appendEntityFields(fields, index, state, bridle.sourceId);
  // A release receipt follows its original body, including its movement or retirement.
  index = appendEntityFields(fields, index, state, verdict && verdict.targetId);
  const verdictTarget = verdict && verdict.targetId != null ? state.entities?.get?.(verdict.targetId) : null;
  fields[index++] = verdictTarget?.occupantGeneration;
  // VERB-29: a drifting anchor must re-center the orbit ring even when nothing else changed.
  index = appendEntityFields(fields, index, state,
    playerState.tether && playerState.tether.targetId);
  // PB-MASS-A: the cutter-commit and snag marks repaint off the threats mirror and the tether
  // mirror — both exist only beside a live tether, so the quiescent gate already covers them.
  const sweepCommit = playerState.masslineThreats && playerState.masslineThreats.sweepCommit;
  fields[index++] = sweepCommit ? sweepCommit.cutterId : null;
  fields[index++] = sweepCommit && sweepCommit.x;
  fields[index++] = sweepCommit && sweepCommit.z;
  const snag = playerState.tether && playerState.tether.snag;
  fields[index++] = snag ? snag.obstacleId : null;
  fields[index++] = snag && snag.x;
  fields[index++] = snag && snag.z;
  index = appendEntityFields(fields, index, state, sweepCommit && sweepCommit.cutterId);
  index = appendEntityFields(fields, index, state, snag && snag.obstacleId);
  return index;
}

// VERB-29: the orbit assist publishes a live ship→anchor radius on every player flight frame
// (flightV3.js _flightFrame.orbitAssist) but nothing presented it. The ring the assist is holding
// the pilot to is centered on the tether anchor — the same lookup flightV3 makes — at the live
// radius the yaw-rate feed-forward is computed against. Idle/engaged resolves off `active`.
export function resolveOrbitAssistRing(state, player) {
  const oa = player && player._flightFrame && player._flightFrame.orbitAssist;
  if (!oa || oa.active !== true || !(Number(oa.radius) > 0)) return null;
  const tether = state && state.player && state.player.tether;
  const anchor = tether && tether.targetId != null && state.entities
    && typeof state.entities.get === 'function'
    ? state.entities.get(tether.targetId) : null;
  if (!anchor || anchor.alive === false || !anchor.pos
    || !Number.isFinite(anchor.pos.x) || !Number.isFinite(anchor.pos.z)) return null;
  return {
    radius: Number(oa.radius),
    x: anchor.pos.x,
    z: anchor.pos.z,
    direction: oa.direction,
    reason: oa.reason,
  };
}

export function masslineHudInputsUnchanged(state, player) {
  return hudFieldsUnchanged(state, 'masslineHud', writeMasslineHudFields, player);
}

// FB-007 — the drawn stroke as a paint model, pure over state: the ink ahead of the ship, the
// flown prefix behind it, and the completed stroke's grade. The follower owns the measurement
// (src/combat/drawFlightPath.js publishes `route.stroke`); this only decides what the glass says.
// Returns null with no live stroke — an inactive route paints nothing.
export function resolveDrawFlightInk(state) {
  const input = state && state.input;
  const route = input && input.autoTargetPath;
  if (!route || route.active !== true || !Array.isArray(route.points) || route.points.length < 2) {
    return null;
  }
  const points = route.points;
  const flownIndex = Math.max(1, Math.min(points.length, finite(route.pointIndex, 1)));
  const stroke = route.stroke && route.stroke.band ? route.stroke : null;
  const fade = stroke && state.masslineInk
    ? Math.max(0, Math.min(1, 1 - (finite(state.simTime) - finite(state.masslineInk.fadeStart)) / DRAW_INK_FADE_S))
    : 1;
  return {
    ahead: points.slice(Math.min(flownIndex - 1, points.length - 1)),
    flown: points.slice(0, flownIndex),
    stroke,
    fade,
    points: points.length,
    grade: drawInkGrade(stroke && stroke.band),
  };
}

/** The verdict colour a completed stroke may wear. Live ink, and any band the law does not name, stays unmarked. */
export function drawInkGrade(band) {
  if (band === 'razor' || band === 'clean' || band === 'good' || band === 'messy') return band;
  return '';
}

function paintInkGrade(svg, grade) {
  if (!svg || typeof svg.getAttribute !== 'function') return;
  const next = grade || '';
  const current = svg.getAttribute('data-grade') || '';
  if (current === next) return;
  if (next) svg.setAttribute('data-grade', next);
  else if (typeof svg.removeAttribute === 'function') svg.removeAttribute('data-grade');
}

export const masslineHud = {
  id: 'masslineHud',
  name: 'masslineHud',

  init(ctx) {
    this.state = ctx.state;
    this.helpers = ctx.helpers;
    // Lean presentation (track D, step D3): world marks become records for the HUD marker canvas.
    this._lean = isHudPresentationLean();
    this.registry = ctx.registry;
    this._flightTextObstacles = EMPTY_FLIGHT_OBSTACLES;
    this._dartCaptionObstacles = [];
    this._dom = null;
    this._cadenceReadout = null;
    this._lineLoad = null;
    this._receiptLifecycleUnsubs = [];
    this._receiptPaused = false;
    this._receiptResetting = false;
    this._linePressAck = null;
    // M3: every denied latch gets words — the bus event is the one seam all six emit sites share.
    // The denial lands on a state field so it joins the HUD signature and redraws on arrival/expiry.
    // INF-015: a held latch input must not re-announce the same denial every tick, and a
    // successful latch clears a stale pill immediately instead of letting it linger its floor.
    if (ctx.bus && typeof ctx.bus.on === 'function') {
      ctx.bus.on('tether:latchDenied', (p) => {
        if (!this.state) return;
        this._clearLinePress();
        const reason = p && p.reason;
        const targetId = p && p.targetId;
        const now = finite(this.state.simTime);
        const current = this.state.masslineDenial;
        if (current && Number.isFinite(current.untilSimTime) && current.untilSimTime > now
          && current.reason === reason && current.targetId === targetId) return;
        this.state.masslineDenial = {
          reason,
          targetId,
          untilSimTime: now + MASSLINE_DENIAL_PILL_S,
        };
      });
      ctx.bus.on('tether:latched', () => {
        if (!this.state) return;
        this.state.masslineDenial = null;
        this.state.masslineReleaseVerdict = null;
      });
      this._receiptLifecycleUnsubs.push(ctx.bus.on('tether:attached', (p) => {
        const mark = this._linePressAck?.mark;
        if (mark && p?.actorId === mark.sourceId && p.ownerGeneration === mark.sourceGeneration
          && p.targetId === mark.selected.targetId && p.targetGeneration === mark.selected.occupantGeneration) {
          this._clearLinePress();
        }
      }));
      // CV-THROW-1: the deliberate-release verdict joins the same signature/pill grammar the
      // denial uses — a grade is a fact/result, anchored at the body it graded. Only
      // `deliberate` ratings speak; a snapped line is a consequence, not a lesson.
      ctx.bus.on('tether:releaseRated', (p) => {
        if (!this.state || !p || this._receiptPaused || this._receiptResetting
          || (this.state.mode && this.state.mode !== 'flight')) return;
        if (p.deliberate !== true) {
          if (isLineBreakReason(p.breakReason)) this._assignLineFailure(p, 'broke');
          else if (isLineSeverReason(p.breakReason)) this._assignLineFailure(p, 'severed');
          return;
        }
        const now = finite(this.state.simTime);
        this.state.masslineReleaseVerdict = {
          classification: p.classification,
          technique: p.technique,
          releasedAtApex: p.releasedAtApex === true,
          // FB-006 — the ride grade rides the same pill; releaseVerdictCopy names the kept share.
          ride: p.ride && Number.isFinite(p.ride.keptFraction)
            ? { keptFraction: Math.max(0, Math.min(1, p.ride.keptFraction)) }
            : null,
          targetId: p.targetId != null ? p.targetId : null,
          targetGeneration: Number.isSafeInteger(p.targetGeneration) && p.targetGeneration > 0 ? p.targetGeneration : null,
          observedTick: Number.isSafeInteger(p.observedTick) ? p.observedTick : null,
          atX: Number.isFinite(p.targetX) ? p.targetX : null,
          atZ: Number.isFinite(p.targetZ) ? p.targetZ : null,
          untilSimTime: now + MASSLINE_VERDICT_PILL_S,
        };
        // RC-GLASS 474 — the release-read receipt: tonnage and strain the moment the Line lets go.
        const receipt = lineReleaseReceipt(p);
        if (receipt && ctx.bus && typeof ctx.bus.emit === 'function') {
          // `ui:receipt` had no listener; receipts reach the lane as a `toast` (admitReceipt in toasts.js).
          ctx.bus.emit('toast', { text: receipt, kind: 'info', channel: 'massline', ttl: 3 });
        }
      });
      // SFQ-B023 — overload snap names itself. A deliberate cut emits tether:broken
      // with reason tether_cut and must keep the release grade, not LINE BROKE.
      ctx.bus.on('tether:broken', (p) => {
        if (!this.state || !p || this._receiptPaused || this._receiptResetting
          || (this.state.mode && this.state.mode !== 'flight') || !lineBreakInvolvesPlayer(this.state, p)) return;
        if (isLineBreakReason(p.reason)) this._assignLineFailure(p, 'broke');
        else if (isLineSeverReason(p.reason)) this._assignLineFailure(p, 'severed');
      });
      // The twin bridle the player is holding is not always one of its endpoints.
      // An involuntary end still belongs on their glass; a deliberate cut does not.
      ctx.bus.on('massline:bridleEnded', (p) => {
        if (!this.state || !p || this._receiptPaused || this._receiptResetting
          || (this.state.mode && this.state.mode !== 'flight')) return;
        if (isLineBreakReason(p.reason) || p.reason === 'line_broken') {
          this._assignLineFailure(p, 'broke');
        } else if (isLineSeverReason(p.reason)) {
          this._assignLineFailure(p, 'severed');
        }
      });
      this._receiptLifecycleUnsubs.push(ctx.bus.on('sim:pause', () => {
        this._receiptPaused = true; this._clearLineReceipt();
      }));
      this._receiptLifecycleUnsubs.push(ctx.bus.on('sim:resume', () => { this._receiptPaused = false; }));
      for (const type of ['save:restoring', 'game:new', 'game:exitToMenu']) {
        this._receiptLifecycleUnsubs.push(ctx.bus.on(type, () => {
          this._receiptResetting = true; this._clearLineReceipt();
        }));
      }
      for (const type of ['save:loaded', 'game:started']) {
        this._receiptLifecycleUnsubs.push(ctx.bus.on(type, () => {
          this._receiptResetting = false; this._clearLineReceipt();
        }));
      }
      this._receiptLifecycleUnsubs.push(ctx.bus.on('mode:changed', p => {
        if (p?.mode !== 'flight') this._clearLineReceipt();
      }));
    }
  },

  _assignLineFailure(payload, kind) {
    const state = this.state;
    if (!state) return;
    const now = finite(state.simTime);
    const targetId = payload.targetId != null ? payload.targetId
      : (payload.sourceId != null ? payload.sourceId : null);
    state.masslineReleaseVerdict = {
      broke: kind === 'broke',
      severed: kind === 'severed',
      classification: null,
      technique: null,
      releasedAtApex: false,
      ride: null,
      targetId,
      targetGeneration: Number.isSafeInteger(payload.targetGeneration) && payload.targetGeneration > 0 ? payload.targetGeneration : null,
      atX: Number.isFinite(payload.targetX) ? payload.targetX : null,
      atZ: Number.isFinite(payload.targetZ) ? payload.targetZ : null,
      untilSimTime: now + MASSLINE_VERDICT_PILL_S,
    };
  },

  acknowledgeLinePress(edge) {
    const state = this.state;
    const render = state?.render;
    const mark = edge?.tetherPreview;
    const glyph = this._dom?.previewMark;
    if (state?.mode !== 'flight' || state.ui?.docked || this._receiptPaused || this._receiptResetting
      || !Number.isFinite(edge?.pressWallMs)
      || edge.repeat || edge.blocked || edge.neutralize || edge.uiCommand || edge.offCanvas
      || mark?.selected?.status !== 'ready' || mark.displayed !== true || mark.submittedPicture !== true
      || glyph?.style.display !== 'block' || glyph.classList.contains('ml2-offscreen')
      || render?.getSubmittedLineMark?.() !== mark || displayedPlayerLine(state)) return false;
    const source = representativePlayer(state) || state.entities?.get?.(state.playerId);
    if (!source?.alive || source.id !== mark.sourceId || (source.occupantGeneration ?? null) !== mark.sourceGeneration
      || !acquisitionDisplayTarget(state, mark.selected)) return false;
    const now = globalThis.performance?.now() ?? Date.now();
    if (this._linePressAck?.until > now) return false;
    this._clearLinePress();
    this._linePressAck = { mark, render, world: state.world, enter: state.world?.enterSerial,
      admission: render.admissionRunGeneration, until: now + LINE_PRESS_ACK_MS,
      timer: setTimeout(() => this._clearLinePress(), LINE_PRESS_ACK_MS) };
    setClass(glyph, 'ml2-press-ack', true);
    return true;
  },

  _clearLinePress() {
    const press = this._linePressAck;
    if (!press) return;
    this._linePressAck = null;
    clearTimeout(press.timer);
    setClass(this._dom?.previewMark, 'ml2-press-ack', false);
  },

  clearSubmittedLineMark() {
    this._submittedPreviewDirty = true;
    this._submittedPreviewAt = -Infinity;
    if (this._dom) this._hideAcquisitionPreview(this._dom);
  },

  _clearLineReceipt() {
    this.clearSubmittedLineMark();
    if (this.state) this.state.masslineReleaseVerdict = null;
    clearHudSignature(this.state, 'masslineHud');
  },

  destroy() {
    if (this._lean) clearMasslineMarkRecord();
    this._clearLinePress();
    this._submittedPreviewAt = -Infinity;
    for (const off of this._receiptLifecycleUnsubs || []) if (typeof off === 'function') off();
    this._receiptLifecycleUnsubs = [];
    this._lineStrainReadout?.destroy();
    this._lineStrainReadout = null;
    if (this._cadenceReadout) {
      this._cadenceReadout.destroy();
      this._cadenceReadout = null;
    }
    if (this._dom && this._dom.root && this._dom.root.parentNode) {
      this._dom.root.parentNode.removeChild(this._dom.root);
    }
    this._dom = null;
    this.registry = null;
    this._flightTextObstacles = EMPTY_FLIGHT_OBSTACLES;
    if (this.state) {
      this.state.masslineDenial = null;
      this.state.masslineReleaseVerdict = null;
      this.state.masslineInk = null;
    }
    clearHudSignatures(this.state);
  },

  update(dt, state) {
    if (typeof document === 'undefined') return;
    if (!massline2Flag('enabled')) { this._hideAll(); return; }
    const dom = this._ensureDom();
    if (!dom) return;
    if (state.mode !== 'flight' || (state.ui && state.ui.docked)) { this._hideAll(); return; }
    const w2s = this.helpers && this.helpers.worldToScreen;
    const player = representativePlayer(state) || state.entities?.get?.(state.playerId);
    if (typeof w2s !== 'function' || !player || !player.alive) { this._hideAll(); return; }

    const ml2 = state.massline2 || EMPTY_HUD_OBJECT;
    // Winch heat can change while the other HUD mirrors remain byte-for-byte quiet.
    // The readout reads viewport size (forced layout) and follows the hull; 30 Hz is
    // visually identical and halves that layout flush. Hidden-to-shown transitions still
    // land within one extra frame.
    this._strainFlip = !this._strainFlip;
    // S2 + X3: the Line's physical marks always draw; its telemetry words never do on a flight
    // glass. Adventure keeps the winch/tonnage readout behind the Details surface.
    const quietTelemetry = isSwarmGlass(state) || isAdventureFlight(state);
    if (quietTelemetry) this._lineStrainReadout?.hide();
    else if (this._strainFlip || !this._lineStrainReadout?.root || this._lineStrainReadout.root.hidden) {
      this._lineStrainReadout?.update(state, player, w2s);
    }
    let hud, obstacles = EMPTY_FLIGHT_OBSTACLES;
    try { hud = this.registry?.get?.('ui')?.hud; obstacles = hud?.getFlightTextObstacles?.() || obstacles; }
    catch (_) { /* The optional presentation owner may be rebuilding. */ }
    const layoutChanged = obstacles !== this._flightTextObstacles;
    this._flightTextObstacles = obstacles;
    if (masslineHudInputsUnchanged(state, player)) {
      // A ready billboard follows the presented camera even when the sim receipt is quiet.
      if (layoutChanged || dom.previewEl.classList.contains('ml2-ready-detonator')
        || dom.previewEl.classList.contains('ml2-visor-latch')) {
        this._submittedPreviewDirty = true;
      }
      return;
    }
    this._submittedPreviewDirty = true;
    const reducedMotion = !!(state.settings && state.settings.video && state.settings.video.motionReduce)
      || !!(state.settings && state.settings.accessibility
        && state.settings.accessibility.motionPreference === 'reduce');
    setClass(dom.root, 'ml2-reduced-motion', reducedMotion);
    const reducedFlash = !!(state.settings && state.settings.accessibility
      && state.settings.accessibility.flashReduce);
    setClass(dom.root, 'ml2-reduced-flash', reducedFlash);
    if (this._lean) {
      masslineMarkRecord.active = true;
      masslineMarkRecord.reducedMotion = reducedMotion;
    }
    this._updateThrowMark(dom, ml2.throw, state, w2s);
    this._updateSelfMark(dom, ml2.throw, state, w2s);
    this._updateThreatMark(dom, state, w2s);
    this._updateCloakRing(dom, ml2.cloak, player, w2s);
    this._updateOrbitRing(dom, player, state, w2s);
    this._updateDrawInk(dom, state, w2s);
    // Swarm glass (S2 task 3) + X3 Adventure glass: the massline's physical marks stay —
    // they are how the Line is aimed and thrown — but its telemetry words do not draw.
    if (quietTelemetry) this._hideSwarmJargon(dom);
    else {
      this._updateSnagMark(dom, state, w2s);
      this._updateMeters(dom, ml2, state);
      this._updateCadenceReadout(state);
    }
  },

  // The frame owner calls this only after an uncovered flight draw succeeded.
  paintSubmittedLineMark(state, previousMark = null, acquisition = lineAcquisition(state)) {
    const dom = this._dom;
    const source = representativePlayer(state) || state.entities?.get?.(state.playerId);
    const w2s = this.helpers?.worldToScreen;
    if (!dom || !massline2Flag('enabled') || state.mode !== 'flight' || state.ui?.docked
      || !source?.alive || typeof w2s !== 'function') {
      this._clearLinePress();
      return null;
    }
    if (previousMark && (previousMark.sourceId !== source.id
      || previousMark.sourceGeneration !== (source.occupantGeneration ?? null)
      || !acquisitionDisplayTarget(state, previousMark.selected) || higherWorldPromptActive())) {
      this.clearSubmittedLineMark();
      previousMark = null;
    }
    const line = state.render?.combatLine;
    const selected = acquisition?.selected;
    const followsActor = (selected?.status === 'ready' && representativeActorForId(state, selected.targetId))
      || (previousMark?.selected.status === 'ready' && representativeActorForId(state, previousMark.selected.targetId));
    const visibleLine = previousMark && displayedPlayerLine(state);
    const tethered = visibleLine && visibleLine.remote !== true
      && (line?.managed || state.player?.remoteMassline?.active !== true);
    const now = globalThis.performance?.now() ?? Date.now();
    const press = this._linePressAck;
    if (press && (now >= press.until || visibleLine || !previousMark
      || press.render !== state.render || press.admission !== state.render?.admissionRunGeneration
      || press.world !== state.world || press.enter !== state.world?.enterSerial)) this._clearLinePress();
    if (!followsActor && !tethered && this._submittedPreviewDirty === false) return previousMark;
    if (!followsActor && !tethered && now - this._submittedPreviewAt < 1000 / 15) {
      return previousMark;
    }
    this._submittedPreviewDirty = false;
    this._submittedPreviewAt = now;
    const hud = this.registry?.get?.('ui')?.hud;
    this.retireLineReadouts(state, acquisition);
    const mark = this._updateAcquisitionPreview(dom, state, source, w2s, hud, acquisition) ?? null;
    if (this._linePressAck && (mark?.selected?.status !== 'ready'
      || mark.selected.targetId !== press.mark.selected.targetId
      || mark.selected.occupantGeneration !== press.mark.selected.occupantGeneration)) this._clearLinePress();
    return mark;
  },

  // The one place the Line glass clears its own denial and release-grade fields (HUD-owned
  // presentation state; the simulation never reads them). The preview below only reads.
  retireLineReadouts(state, receipt = lineAcquisition(state)) {
    const displayedLine = displayedPlayerLine(state);
    const managedLine = state.render?.combatLine?.managed === true;
    const remoteActive = managedLine ? displayedLine?.remote === true
      : state.player?.remoteMassline?.active === true;
    const tethered = !!displayedLine && !remoteActive;
    if (state.masslineDenial && tethered) state.masslineDenial = null;
    if (lineVerdictRetired(state, tethered, receipt)) state.masslineReleaseVerdict = null;
    const verdict = state.masslineReleaseVerdict;
    if (verdict && (isSwarmGlass(state) || finite(state.simTime) >= finite(verdict.untilSimTime))) {
      state.masslineReleaseVerdict = null;   // expired — free the quiescent path
    }
  },

  _hideSwarmJargon(dom) {
    setStyle(dom.snagMark, 'display', 'none');
    if (this._lean) masslineMarkRecord.snag.show = false;
    setStyle(dom.btPill, 'display', 'none');
    setStyle(dom.ckPill, 'display', 'none');
    if (dom.strainPill) setStyle(dom.strainPill, 'display', 'none');
    if (dom.ridePill) setStyle(dom.ridePill, 'display', 'none');
    this._lineStrainReadout?.hide();
    this._cadenceReadout?.hide();
  },

  // The pre-latch answer to "what will the Massline grab?" (PHYSICAL_PLAY_GRAMMAR §7.1, rule 2).
  //
  // A MARK sits on the candidate and a caption sits beside it. There is deliberately NO line back
  // to the ship: a dashed player-to-target link reads as a second cable and claims an attachment
  // that does not exist yet — only the real rendered Massline may connect the player to an object.
  // A ready visor caption can have a short mark-to-caption leader. Only the real cable joins bodies.
  _updateAcquisitionPreview(dom, state, player, w2s, hud, receipt = lineAcquisition(state)) {
    const source = player;
    player = representativePlayer(state) || player;
    const displayedLine = displayedPlayerLine(state);
    const managedLine = state.render?.combatLine?.managed === true;
    const remoteActive = managedLine ? displayedLine?.remote === true
      : state.player?.remoteMassline?.active === true;
    const tethered = !!displayedLine && !remoteActive;
    // X3: on a flight glass the bracket says a plain verb at the target ("GRAB", "TOO HEAVY"),
    // never the mass/tonnage register. The number stays on the target dossier.
    const quietTelemetry = isSwarmGlass(state) || isAdventureFlight(state);
    // M3: a live latch denial wins the slot for its full 1.2 s floor — a press that grabbed
    // nothing must still say so, in words, at the spot it was aimed.
    // INF-015: a successful latch clears the pill at once — the tether mirror is the truth,
    // not the pill timer.
    // (Clearing is the store step `retireLineReadouts`, run before this read; this function
    // only reads, so the same state always paints the same marks.)
    const denial = tethered ? null : state.masslineDenial;
    if (denial && finite(state.simTime) < finite(denial.untilSimTime)) {
      return this._renderDenialPill(dom, state, player, w2s, denial);
    }
    // CV-THROW-1: a fresh release verdict owns the slot while it lives — the grade lands at
    // the body that was let go, which is where the pilot's eye already is.
    // A grade while the line is up is stale (re-latch). A failure can land in the
    // same tick the mirror still says active — that pill is the snap, keep it.
    // tether:latched clears a failure once a new line is actually up.
    // THROW-01: a grade must not hide the aim tag of the NEXT target the pilot is already lining up.
    const verdict = lineVerdictRetired(state, tethered, receipt) ? null : state.masslineReleaseVerdict;
    if (verdict && !isSwarmGlass(state) && finite(state.simTime) < finite(verdict.untilSimTime)) {
      return this._renderVerdictPill(dom, state, player, w2s, verdict);
    }
    const snarePreview = state.player && state.player.masslineSnarePreview;
    const bridleSetup = state.masslineBridle;
    if (bridleSetup && bridleSetup.phase === 'select_endpoint_b' && !remoteActive) {
      this._updateTwinBridlePreview(dom, bridleSetup, state, w2s, receipt);
      return;
    }
    if (snarePreview && snarePreview.valid && !remoteActive) {
      this._updateSnarePreview(dom, snarePreview, w2s);
      return;
    }
    const selected = receipt?.selected;
    const seedAim = !tethered && state.massSeed && state.massSeed.latchPreview;
    if (seedAim && seedAim.word && Number.isFinite(seedAim.x) && Number.isFinite(seedAim.z)
      && (!selected || selected.targetId !== seedAim.targetId)) {
      const seed = acquisitionDisplayTarget(state, seedAim);
      if (seed?.type !== 'massSeed') return this._hideAcquisitionPreview(dom);
      return this._renderSeedLatchPreview(dom, state, player, w2s, seedAim, seed, source);
    }
    // OPENING-1b (doc 20 rule 2): holding a throwable, the one world tag says the throw verb (live binding)
    // on the held body, and lights while the rope's release window is open - Adventure, like Swarm.
    if (tethered && isAdventureFlight(state) && massline2Flag('throw') && isThrowArmPayload(state)) {
      return this._renderHeldThrowCue(dom, state, player, w2s);
    }
    if (!selected || tethered || higherWorldPromptActive()) return this._hideAcquisitionPreview(dom);
    const target = acquisitionDisplayTarget(state, selected);
    // During the opening, the lesson body owns the passive aim cue. Denials from
    // a real press are still painted by the earlier receipt path.
    if (!target || openingHushesLatchVerb(state, target)) return this._hideAcquisitionPreview(dom);
    // The aim tag names a thing to grab: never the pilot's own hull, nor anything riding on it.
    if (target.id === state.playerId || (player && player.pos && Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z) < 16)) {
      return this._hideAcquisitionPreview(dom);
    }
    const targetScreen = projectWorld(w2s, target.pos.x, target.pos.z);
    if (!targetScreen || !Number.isFinite(targetScreen.x) || !Number.isFinite(targetScreen.y)) {
      return this._hideAcquisitionPreview(dom);
    }

    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const offscreen = !targetScreen.onScreen
      || targetScreen.x < 0 || targetScreen.x > viewportWidth
      || targetScreen.y < 0 || targetScreen.y > viewportHeight;
    const pinned = offscreen ? pinToCueRing(targetScreen.x, targetScreen.y, viewportWidth, viewportHeight) : null;
    const cueX = pinned ? pinned.x : targetScreen.x;
    const cueY = pinned ? pinned.y : targetScreen.y;
    // World markers stay out of HUD rects (including the power bar and vitals, padded for the
    // 24px diamond so neither the mark nor the chip ever paints over a power tile).
    // A latch candidate off the screen paints nothing: a diamond pinned in empty sky read as a
    // stray marker (owner, 2026-11-23). The objective arrow already points at what the route wants.
    if (offscreen) return this._hideAcquisitionPreview(dom);
    const liveObstacles = collectLiveHudPanelRects(this._flightTextObstacles);
    if (pointUnderHud(cueX, cueY, liveObstacles, 18)) return this._hideAcquisitionPreview(dom);
    const ready = selected.status === 'ready';
    // A latch caption must only point at a body the Line can actually take. Swarm's starter line
    // has a fixed reach and the radar ring draws that same number; a receipt that says ready for
    // a Wasp beyond it would promise a grab the press cannot make.
    if (ready && isSwarmGlass(state) && !latchTargetWithinReach(state, player, target)) {
      return this._hideAcquisitionPreview(dom);
    }
    const readyDart = ready && target.alive === true && target.data?.lootTableId === 'detonator_dart'
      && selected.occupantGeneration != null && selected.occupantGeneration === target.occupantGeneration
      && Number.isFinite(receipt.validUntil) && state.simTime <= receipt.validUntil
      && state.run?.phase === 'active' && isSwarmGlass(state);
    let dartCaption = '';
    if (readyDart && liveSwarmIronMaw(state)) dartCaption = 'Latch Detonator';
    if (readyDart && state.run.wave === 3 && dartLessonIsCurrent(state, target)) dartCaption = 'Latch';
    const read = resolveMasslineBracketRead(selected.status, selected.reason);
    const seedPreview = target.type === 'massSeed' ? massSeedLatchPreview(target) : null;
    const seedText = masslineSeedPreviewText(seedPreview);
    // F4: a latchable body with mass answers the swing question on the same caption line.
    const playerMass = lineBodyMassT(player);
    const massRead = massPreviewRead(target, playerMass);
    const relation = seedPreview ? '' : lineRelationWord(target, playerMass);
    const massText = !seedPreview && ready
      ? (quietTelemetry
        ? verbChip(state, 'tether', dartCaption || relation || 'LATCH')
        : massPreviewWord(target, playerMass, state))
      : '';
    const text = seedText || massText || bracketReadText(read);
    const paint = seedText || massText || bracketPaintText(read);
    // HUD-2 Item 7: unify world-prompt styling across BOTH Adventure and Swarm under the visor skin.
    const visorLatch = ready && !offscreen && !seedText && massText
      && typeof document !== 'undefined' && document.body?.dataset?.hudSkin === 'orrery'
      && document.documentElement?.dataset?.sfMobileFlight !== '1' && viewportWidth >= 840;
    resetPreviewStyles(dom, !!dartCaption, visorLatch);
    let obstacles = liveObstacles;
    const padRects = dartCaption ? hud?.getFloorPadLabelRects?.() : null;
    if (padRects?.length) {
      obstacles = this._dartCaptionObstacles;
      obstacles.length = 0;
      obstacles.push(...liveObstacles, ...padRects);
    }
    const placed = placeHudBracketWords(this, dom.previewEl, paint || text,
      { x: cueX, y: cueY }, player, w2s, { w: viewportWidth, h: viewportHeight }, obstacles, visorLatch, target);
    const labelX = placed.x;
    const labelY = placed.y;

    setStyle(dom.previewMark, 'display', 'block');
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewMark, 'transform', `translate3d(${Math.round(cueX)}px, ${Math.round(cueY)}px, 0)`);
    setClass(dom.previewMark, 'ml2-bridle-target', false);
    setClass(dom.previewMark, 'ml2-offscreen', offscreen);
    setClass(dom.previewMark, 'ml2-mark-protected', selected.status === 'protected');
    setClass(dom.previewMark, 'ml2-mark-unavailable', !ready && selected.status !== 'protected');
    setBracketShape(dom.previewMark, bracketShapeId(read));
    setAttr(dom.previewMark, 'aria-hidden', 'false');
    setAttr(dom.previewMark, 'role', 'img');
    setAttr(dom.previewMark, 'aria-label', offscreen ? `${text}, offscreen` : text);

    // 08 §4: the words sit on the body under the cursor, never over empty space. A target past the
    // screen edge keeps only its rim pin (the direction); its words return when it is in view.
    setStyle(dom.previewEl, 'display', paint && !placed.hidden && !offscreen ? 'block' : 'none');
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    setClass(dom.previewSvg, 'ml2-snare-preview', false);
    setClass(dom.previewSvg, 'ml2-bridle-preview', false);
    const showLeader = visorLatch && !placed.hidden;
    if (showLeader) {
      const side = cueX < labelX ? 1 : cueX > labelX + placed.w ? -1 : 0;
      const x = Math.round(clampRange(cueX, labelX + 1, labelX + placed.w - 1));
      const y = Math.round(side ? labelY + placed.h / 2 : clampRange(cueY, labelY, labelY + placed.h));
      const knee = x - side * Math.min(14, Math.abs(x - cueX) / 3);
      setAttr(dom.previewLatchStem, 'd', `M${Math.round(cueX)} ${Math.round(cueY)}L${Math.round(knee)} ${y}H${x}`);
    }
    setStyle(dom.previewSvg, 'display', showLeader ? 'block' : 'none');
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(labelX)}px, ${Math.round(labelY)}px, 0)`);
    if (dom.previewEl.textContent !== paint) dom.previewEl.textContent = paint;
    setAttr(dom.previewEl, 'data-bracket-state', read.state);
    setAttr(dom.previewEl, 'aria-label', offscreen ? `${text}, offscreen` : text);
    setAttr(dom.previewEl, 'data-receipt-id', String(receipt.id || ''));
    setAttr(dom.previewEl, 'data-target-id', String(selected.targetId));
    setClass(dom.previewEl, 'ml2-preview-offscreen', offscreen);
    for (const name of ['ready', 'blocked', 'protected', 'out-of-range', 'cooldown', 'invalid']) {
      setClass(dom.previewEl, `ml2-preview-${name}`, selected.status === name);
    }
    return this._displayedAcquisition(state, source, receipt);
  },

  _displayedAcquisition(state, source, receipt) {
    const { selected } = receipt;
    return Object.freeze({
      submittedPicture: true,
      displayed: true,
      sourceId: source.id ?? state.playerId,
      sourceGeneration: source.occupantGeneration ?? null,
      id: receipt.id,
      publishedTick: receipt.publishedTick,
      validUntil: receipt.validUntil,
      worldEpoch: receipt.worldEpoch,
      admissionGeneration: receipt.admissionGeneration,
      selected: Object.freeze({ ...selected }),
    });
  },

  _renderHeldThrowCue(dom, state, player, w2s) {
    const held = state.entities && state.entities.get ? state.entities.get(state.player.tether.targetId) : null;
    if (!held || !held.pos || held.id === state.playerId) return this._hideAcquisitionPreview(dom);
    const screen = projectWorld(w2s, held.pos.x, held.pos.z);
    if (!finiteProjection(screen) || !screen.onScreen) return this._hideAcquisitionPreview(dom);
    const liveObstacles = collectLiveHudPanelRects(this._flightTextObstacles);
    if (pointUnderHud(screen.x, screen.y, liveObstacles, 16)) return this._hideAcquisitionPreview(dom);
    const text = throwActionCue(state);
    resetPreviewStyles(dom);
    const placed = placeHudBracketWords(this, dom.previewEl, text, { x: screen.x, y: screen.y }, player, w2s,
      { w: viewportExtent('innerWidth', 'clientWidth', 1440), h: viewportExtent('innerHeight', 'clientHeight', 900) },
      liveObstacles, false, held);
    setStyle(dom.previewMark, 'display', 'none');
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewSvg, 'display', 'none');
    setStyle(dom.previewEl, 'display', placed.hidden ? 'none' : 'block');
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`);
    if (dom.previewEl.textContent !== text) dom.previewEl.textContent = text;
    setAttr(dom.previewEl, 'data-bracket-state', 'CAN');
    setAttr(dom.previewEl, 'data-throw-cue', '1');
    setAttr(dom.previewEl, 'data-window', releaseWindowOpen(state) ? '1' : '0');
    setAttr(dom.previewEl, 'aria-label', text);
  },

  // VERB-25 — a mass seed under the cursor uses the same preview caption, not a second mark.
  _renderSeedLatchPreview(dom, state, player, w2s, preview, seed, source) {
    if (higherWorldPromptActive()) return this._hideAcquisitionPreview(dom);
    const screen = projectWorld(w2s, seed.pos.x, seed.pos.z);
    if (!finiteProjection(screen)) return this._hideAcquisitionPreview(dom);
    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const offscreen = !screen.onScreen
      || screen.x < 0 || screen.x > viewportWidth
      || screen.y < 0 || screen.y > viewportHeight;
    const pinned = offscreen ? pinToCueRing(screen.x, screen.y, viewportWidth, viewportHeight) : null;
    const cueX = pinned ? pinned.x : screen.x;
    const cueY = pinned ? pinned.y : screen.y;
    const liveObstacles = collectLiveHudPanelRects(this._flightTextObstacles);
    if (!offscreen && pointUnderHud(cueX, cueY, liveObstacles, 18)) return this._hideAcquisitionPreview(dom);
    const livePreview = massSeedLatchPreview(seed);
    const text = masslineSeedPreviewText(livePreview.word === 'HOLDS' ? preview : livePreview);
    const placed = placeHudBracketWords(this, dom.previewEl, text,
      { x: cueX, y: cueY }, player, w2s, { w: viewportWidth, h: viewportHeight }, liveObstacles, false,
      offscreen ? null : seed);
    const holds = preview.word === 'HOLDS' && livePreview.word === 'HOLDS';
    setStyle(dom.previewMark, 'display', 'block');
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewMark, 'transform', `translate3d(${Math.round(cueX)}px, ${Math.round(cueY)}px, 0)`);
    setClass(dom.previewMark, 'ml2-bridle-target', false);
    setClass(dom.previewMark, 'ml2-offscreen', offscreen);
    setClass(dom.previewMark, 'ml2-mark-protected', false);
    setClass(dom.previewMark, 'ml2-mark-unavailable', !holds);
    resetPreviewStyles(dom);
    setBracketShape(dom.previewMark, holds ? 'can' : 'denied');
    setAttr(dom.previewMark, 'aria-hidden', 'false');
    setAttr(dom.previewMark, 'role', 'img');
    setAttr(dom.previewMark, 'aria-label', offscreen ? `${text}, offscreen` : text);
    setStyle(dom.previewSvg, 'display', 'none');
    setClass(dom.previewSvg, 'ml2-snare-preview', false);
    setClass(dom.previewSvg, 'ml2-bridle-preview', false);
    setStyle(dom.previewEl, 'display', placed.hidden ? 'none' : 'block');
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`);
    if (dom.previewEl.textContent !== text) dom.previewEl.textContent = text;
    setAttr(dom.previewEl, 'data-bracket-state', holds ? 'CAN' : 'DENIED');
    setAttr(dom.previewEl, 'aria-label', offscreen ? `${text}, offscreen` : text);
    setAttr(dom.previewEl, 'data-receipt-id', '');
    setAttr(dom.previewEl, 'data-target-id', String(preview.targetId ?? ''));
    setAttr(dom.previewEl, 'data-seed-eligible', holds ? 'true' : 'false');
    setClass(dom.previewEl, 'ml2-preview-offscreen', offscreen);
    for (const name of ['ready', 'blocked', 'protected', 'out-of-range', 'cooldown', 'invalid']) {
      setClass(dom.previewEl, `ml2-preview-${name}`, !holds && name === 'invalid');
    }
    if (!holds || offscreen || !Number.isSafeInteger(preview.occupantGeneration) || preview.occupantGeneration <= 0) return null;
    return this._displayedAcquisition(state, source, {
      id: `mass-seed-latch:${preview.targetId}:${preview.occupantGeneration}`,
      selected: { targetId: preview.targetId, occupantGeneration: preview.occupantGeneration, status: 'ready' },
    });
  },

  // M3 denial pill: a 1.2 s floor caption at the denied target (or just under the ship when the
  // latch had no target at all). Reuses the preview caption DOM — the denial replaces, never
  // stacks on, the acquisition preview.
  _renderDenialPill(dom, state, player, w2s, denial) {
    // The authority emits target-lost when the marked life is gone. Its id may now name another body.
    const denied = denial.reason !== 'target-lost' && denial.targetId != null
      ? state.entities?.get?.(denial.targetId) : null;
    const anchor = denied && denied.pos ? denied.pos : player.pos;
    const screen = projectWorld(w2s, anchor.x, anchor.z);
    if (!finiteProjection(screen)) return this._hideAcquisitionPreview(dom);
    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const offscreen = !screen.onScreen
      || screen.x < 0 || screen.x > viewportWidth
      || screen.y < 0 || screen.y > viewportHeight;
    const pinned = offscreen ? pinToCueRing(screen.x, screen.y, viewportWidth, viewportHeight) : null;
    const cueX = pinned ? pinned.x : screen.x;
    const cueY = pinned ? pinned.y : screen.y;
    const liveObstacles = collectLiveHudPanelRects(this._flightTextObstacles);
    const read = resolveMasslineBracketRead('invalid', denial.reason);
    const text = bracketReadText(read);
    const paint = bracketPaintText(read);
    const placed = placeHudBracketWords(this, dom.previewEl, paint || text,
      { x: cueX, y: cueY }, player, w2s, { w: viewportWidth, h: viewportHeight }, liveObstacles, false,
      offscreen ? null : denied);
    const labelX = placed.x;
    const labelY = placed.y;
    const markClear = denied && !pointUnderHud(cueX, cueY, liveObstacles, 14);
    setStyle(dom.previewMark, 'display', markClear ? 'block' : 'none');
    setAttr(dom.previewMark, 'aria-hidden', markClear ? 'false' : 'true');
    if (markClear) {
      setStyle(dom.previewMark, 'transform', `translate3d(${Math.round(cueX)}px, ${Math.round(cueY)}px, 0)`);
      setClass(dom.previewMark, 'ml2-bridle-target', false);
      setClass(dom.previewMark, 'ml2-offscreen', offscreen);
      setClass(dom.previewMark, 'ml2-mark-protected', false);
      setClass(dom.previewMark, 'ml2-mark-unavailable', true);
      setBracketShape(dom.previewMark, bracketShapeId(read));
      setAttr(dom.previewMark, 'role', 'img');
      setAttr(dom.previewMark, 'aria-label', text);
    }
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewSvg, 'display', 'none');
    setStyle(dom.previewEl, 'display', placed.hidden ? 'none' : 'block');
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    resetPreviewStyles(dom);
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(labelX)}px, ${Math.round(labelY)}px, 0)`);
    if (dom.previewEl.textContent !== paint) dom.previewEl.textContent = paint;
    setAttr(dom.previewEl, 'data-bracket-state', read.state);
    setAttr(dom.previewEl, 'aria-label', text);
    setAttr(dom.previewEl, 'data-receipt-id', '');
    setAttr(dom.previewEl, 'data-target-id', String(denied?.id ?? ''));
    setClass(dom.previewEl, 'ml2-preview-offscreen', offscreen);
    for (const name of ['ready', 'blocked', 'protected', 'out-of-range', 'cooldown', 'invalid']) {
      setClass(dom.previewEl, `ml2-preview-${name}`, name === 'invalid');
    }
  },

  // CV-THROW-1 — the grade verdict: a world-anchored pill on the released body naming the
  // grade and the measured cause ("RAZOR · AT THE APEX", "MESSY · NEVER SWUNG"). It is a
  // result, not a denial — earned grades keep the solid 'can' diamond, weaker ones the
  // broken ring; the copy is the teaching.
  _renderVerdictPill(dom, state, player, w2s, verdict) {
    const candidate = verdict.targetId != null && state.entities && state.entities.get
      ? state.entities.get(verdict.targetId) : null;
    // Entity IDs are reused. Follow the original occupant, otherwise retain the receipt position.
    const graded = candidate && candidate.alive !== false && verdict.targetGeneration != null
      && candidate.occupantGeneration === verdict.targetGeneration ? candidate : null;
    const anchor = graded && graded.pos ? graded.pos
      : (Number.isFinite(verdict.atX) && Number.isFinite(verdict.atZ)
        ? { x: verdict.atX, z: verdict.atZ } : player.pos);
    const screen = projectWorld(w2s, anchor.x, anchor.z);
    if (!finiteProjection(screen)) return this._hideAcquisitionPreview(dom);
    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const offscreen = !screen.onScreen
      || screen.x < 0 || screen.x > viewportWidth
      || screen.y < 0 || screen.y > viewportHeight;
    const pinned = offscreen ? pinToCueRing(screen.x, screen.y, viewportWidth, viewportHeight) : null;
    const cueX = pinned ? pinned.x : screen.x;
    const cueY = pinned ? pinned.y : screen.y;
    const failed = verdict.broke === true || verdict.severed === true;
    const grade = failed
      ? 'break'
      : (VERDICT_GRADE_COPY[verdict.classification] ? verdict.classification : 'messy');
    const earned = !failed && (grade === 'razor' || grade === 'clean');
    const thrown = isQuickThrowVerdict(state, verdict);
    const displayGrade = thrown ? 'good' : grade;
    const text = releaseVerdictCopy(thrown ? { ...verdict, quickThrow: true } : verdict,
      { plain: isAdventureFlight(state) || isSwarmGlass(state) });
    resetPreviewStyles(dom);
    const liveObstacles = collectLiveHudPanelRects(this._flightTextObstacles);
    const placed = placeHudBracketWords(this, dom.previewEl, text,
      { x: cueX, y: cueY }, player, w2s, { w: viewportWidth, h: viewportHeight }, liveObstacles, false,
      offscreen ? null : graded);
    setStyle(dom.previewMark, 'display', 'block');
    setStyle(dom.previewMark, 'transform', `translate3d(${Math.round(cueX)}px, ${Math.round(cueY)}px, 0)`);
    setClass(dom.previewMark, 'ml2-bridle-target', false);
    setClass(dom.previewMark, 'ml2-offscreen', offscreen);
    setClass(dom.previewMark, 'ml2-mark-protected', false);
    setClass(dom.previewMark, 'ml2-mark-unavailable', false);
    setBracketShape(dom.previewMark, earned ? 'can' : 'range');
    setAttr(dom.previewMark, 'aria-hidden', 'false');
    setAttr(dom.previewMark, 'role', 'img');
    setAttr(dom.previewMark, 'aria-label', text);
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewSvg, 'display', 'none');
    setStyle(dom.previewEl, 'display', placed.hidden ? 'none' : 'block');
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`);
    if (dom.previewEl.textContent !== text) dom.previewEl.textContent = text;
    setAttr(dom.previewEl, 'data-bracket-state', 'verdict');
    setAttr(dom.previewEl, 'aria-label', text);
    setAttr(dom.previewEl, 'data-receipt-id', '');
    setAttr(dom.previewEl, 'data-target-id', String(verdict.targetId ?? ''));
    setClass(dom.previewEl, 'ml2-preview-offscreen', offscreen);
    setClass(dom.previewEl, 'ml2-preview-verdict', true);
    for (const name of ['ready', 'blocked', 'protected', 'out-of-range', 'cooldown', 'invalid']) {
      setClass(dom.previewEl, `ml2-preview-${name}`, false);
    }
    for (const g of VERDICT_GRADE_CLASSES) {
      setClass(dom.previewEl, `ml2-verdict-${g}`, g === displayGrade);
      setClass(dom.previewMark, `ml2-verdict-${g}`, g === displayGrade);
    }
  },

  _hideAcquisitionPreview(dom) {
    this._clearLinePress();
    setStyle(dom.previewEl, 'display', 'none');
    if (dom.previewEl.textContent) dom.previewEl.textContent = '';
    setAttr(dom.previewEl, 'data-throw-cue', '0');
    setAttr(dom.previewEl, 'data-window', '0');
    setBracketShape(dom.previewMark, '');
    setAttr(dom.previewMark, 'aria-hidden', 'true');
    setAttr(dom.previewMark, 'aria-label', '');
    setStyle(dom.previewMark, 'display', 'none');
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewSvg, 'display', 'none');
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    setClass(dom.previewSvg, 'ml2-snare-preview', false);
    setClass(dom.previewSvg, 'ml2-bridle-preview', false);
    resetPreviewStyles(dom);
  },

  _updateSnarePreview(dom, preview, w2s) {
    const source = projectWorld(w2s, preview.source.x, preview.source.z);
    const target = projectWorld(w2s, preview.target.x, preview.target.z);
    if (!finiteProjection(source) || !finiteProjection(target)) {
      this._hideAcquisitionPreview(dom);
      return;
    }
    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const sx = clampRange(source.x, 18, viewportWidth - 18);
    const sy = clampRange(source.y, 18, viewportHeight - 18);
    const tx = clampRange(target.x, 18, viewportWidth - 18);
    const ty = clampRange(target.y, 18, viewportHeight - 18);
    const midX = (sx + tx) * 0.5;
    const midY = (sy + ty) * 0.5;
    const text = 'TRANSVERSE SNARE · READY · MASSLINE TO DEPLOY';
    const captionWidth = estimateCaptionWidth(text);
    const labelX = clampRange(midX - captionWidth * 0.5, 8, Math.max(8, viewportWidth - captionWidth - 12));
    const labelY = clampRange(midY + 16, 8, viewportHeight - 40);

    setAttr(dom.previewLine, 'x1', String(Math.round(sx)));
    setAttr(dom.previewLine, 'y1', String(Math.round(sy)));
    setAttr(dom.previewLine, 'x2', String(Math.round(tx)));
    setAttr(dom.previewLine, 'y2', String(Math.round(ty)));
    setStyle(dom.previewSvg, 'display', 'block');
    setClass(dom.previewSvg, 'ml2-snare-preview', true);
    setClass(dom.previewSvg, 'ml2-bridle-preview', false);
    setStyle(dom.previewMark, 'display', 'none');
    setStyle(dom.previewSourceMark, 'display', 'none');
    setStyle(dom.previewEl, 'display', 'block');
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(labelX)}px, ${Math.round(labelY)}px, 0)`);
    if (dom.previewEl.textContent !== text) dom.previewEl.textContent = text;
    setAttr(dom.previewEl, 'aria-label', 'Transverse Snare ready. Press Massline to deploy the shown crossing line.');
    setAttr(dom.previewEl, 'data-receipt-id', String(preview.receiptId || ''));
    setAttr(dom.previewEl, 'data-target-id', 'free-target-line');
    setClass(dom.previewEl, 'ml2-preview-snare', true);
    resetPreviewStyles(dom);
    for (const name of ['ready', 'blocked', 'protected', 'out-of-range', 'cooldown', 'invalid']) {
      setClass(dom.previewEl, `ml2-preview-${name}`, false);
    }
  },

  _updateTwinBridlePreview(dom, setup, state, w2s, receipt = lineAcquisition(state)) {
    const sourceEntity = state.entities?.get ? state.entities.get(setup.sourceId) : null;
    if (!sourceEntity || !sourceEntity.pos) {
      this._hideAcquisitionPreview(dom);
      return;
    }
    const sourceScreen = projectWorld(w2s, sourceEntity.pos.x, sourceEntity.pos.z);
    if (!finiteProjection(sourceScreen)) {
      this._hideAcquisitionPreview(dom);
      return;
    }

    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const sx = clampRange(sourceScreen.x, 24, viewportWidth - 24);
    const sy = clampRange(sourceScreen.y, 24, viewportHeight - 24);
    setStyle(dom.previewSourceMark, 'display', 'block');
    setStyle(dom.previewSourceMark, 'transform', `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0)`);
    setClass(dom.previewSourceMark, 'ml2-offscreen', sourceScreen.onScreen === false);

    const selected = receipt?.selected;
    const targetEntity = selected ? acquisitionDisplayTarget(state, selected) : null;
    const sameEndpoint = !!(targetEntity && targetEntity.id === sourceEntity.id);
    const pairDenial = setup.lastDenial && setup.lastDenialTargetId === targetEntity?.id
      ? setup.lastDenial
      : null;
    const targetScreen = targetEntity && targetEntity.pos
      ? projectWorld(w2s, targetEntity.pos.x, targetEntity.pos.z)
      : null;
    const hasTarget = finiteProjection(targetScreen) && !sameEndpoint;
    let anchorX = sx;
    let anchorY = sy;
    if (hasTarget) {
      const tx = clampRange(targetScreen.x, 24, viewportWidth - 24);
      const ty = clampRange(targetScreen.y, 24, viewportHeight - 24);
      anchorX = (sx + tx) * 0.5;
      anchorY = (sy + ty) * 0.5;
      setStyle(dom.previewMark, 'display', 'block');
      setStyle(dom.previewMark, 'transform', `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`);
      setClass(dom.previewMark, 'ml2-bridle-target', true);
      setClass(dom.previewMark, 'ml2-mark-protected', selected.status === 'protected');
      setClass(dom.previewMark, 'ml2-mark-unavailable', !!pairDenial
        || (selected.status !== 'ready' && selected.status !== 'protected'));
      setClass(dom.previewMark, 'ml2-offscreen', targetScreen.onScreen === false);
      setAttr(dom.previewLine, 'x1', String(Math.round(sx)));
      setAttr(dom.previewLine, 'y1', String(Math.round(sy)));
      setAttr(dom.previewLine, 'x2', String(Math.round(tx)));
      setAttr(dom.previewLine, 'y2', String(Math.round(ty)));
      setStyle(dom.previewSvg, 'display', 'block');
      setClass(dom.previewSvg, 'ml2-bridle-preview', true);
      setClass(dom.previewSvg, 'ml2-snare-preview', false);
    } else {
      setStyle(dom.previewMark, 'display', 'none');
      setStyle(dom.previewSvg, 'display', 'none');
      setClass(dom.previewSvg, 'ml2-bridle-preview', false);
    }

    const sourceLabel = worldEntityLabel(sourceEntity);
    const remaining = Math.max(0, Math.ceil(finite(setup.expiresAt) - finite(state.simTime)));
    let text;
    let aria;
    if (sameEndpoint) {
      text = `${sourceLabel} · A AGAIN · MASSLINE TO CANCEL`;
      aria = `Twin Bridle endpoint A ${sourceLabel}. The same endpoint is selected; press Massline to cancel.`;
    } else if (hasTarget) {
      const targetLabel = worldEntityLabel(targetEntity);
      const status = previewStatusCopy(pairDenial ? 'invalid' : selected.status, pairDenial || selected.reason);
      text = `${sourceLabel} A ↔ ${targetLabel} B · ${status} · ${remaining}S`;
      aria = pairDenial
        ? `Twin Bridle endpoint A ${sourceLabel}, endpoint B ${targetLabel}, cannot link: ${status.toLowerCase()}.`
        : `Twin Bridle endpoint A ${sourceLabel}, endpoint B ${targetLabel}, ${status.toLowerCase()}. Press Massline to link.`;
    } else {
      const denial = setup.lastDenial ? ` · ${previewStatusCopy('invalid', setup.lastDenial)}` : '';
      text = `${sourceLabel} · A LOCKED · AIM ENDPOINT B · ${remaining}S${denial}`;
      aria = `Twin Bridle endpoint A ${sourceLabel} locked. Aim at endpoint B and press Massline. ${remaining} seconds remain.`;
    }
    const captionWidth = estimateCaptionWidth(text);
    const labelX = clampRange(anchorX - captionWidth * 0.5, 8, Math.max(8, viewportWidth - captionWidth - 12));
    const labelY = clampRange(anchorY + 20, 8, viewportHeight - 40);
    setStyle(dom.previewEl, 'display', 'block');
    setStyle(dom.previewEl, 'transform', `translate3d(${Math.round(labelX)}px, ${Math.round(labelY)}px, 0)`);
    setClass(dom.previewEl, 'ml2-preview-snare', false);
    if (dom.previewEl.textContent !== text) dom.previewEl.textContent = text;
    setAttr(dom.previewEl, 'aria-label', aria);
    setAttr(dom.previewEl, 'data-receipt-id', String((selected && receipt.id) || setup.sourceReceiptId || ''));
    setAttr(dom.previewEl, 'data-target-id', String((selected && selected.targetId) || ''));
    const visualStatus = pairDenial ? 'invalid' : selected?.status;
    resetPreviewStyles(dom);
    for (const name of ['ready', 'blocked', 'protected', 'out-of-range', 'cooldown', 'invalid']) {
      setClass(dom.previewEl, `ml2-preview-${name}`, visualStatus === name);
    }
  },

  _updateThrowMark(dom, throwState, state, w2s) {
    const solution = throwState && throwState.armed ? throwState.solution : null;
    if (!solution || !solution.valid || meetingDiamondHidden(throwState, state)) {
      setStyle(dom.throwEl, 'display', 'none');
      this._hideGhost(dom);
      return;
    }
    // Place the diamond on the intercept ray at either the aim entity or a fixed reach — the
    // POSITION names the consequence ("the rock goes THERE"), the COLOR names the timing.
    const mark = resolveThrowMarkWorldPoint(throwState, state);
    if (!mark) {
      setStyle(dom.throwEl, 'display', 'none');
      this._hideGhost(dom);
      return;
    }
    const proj = projectWorld(w2s, mark.x, mark.z);
    const cue = resolveReleaseCue(proj, {
      viewportWidth: viewportExtent('innerWidth', 'clientWidth', 1440),
      viewportHeight: viewportExtent('innerHeight', 'clientHeight', 900),
      kind: 'throw',
      onSolution: solution.onSolution,
      targetKind: mark.targetKind,
    });
    // A degraded solution (the target turned out of it) promises nothing, so it paints nothing:
    // no tag, no path. The aim comes back the moment the solution does.
    if (!cue.visible || solution.degraded === true) {
      setStyle(dom.throwEl, 'display', 'none');
      this._hideGhost(dom);
      return;
    }
    setStyle(dom.throwEl, 'display', 'block');
    this._placeMarkEl(dom.throwEl, cue.x, cue.y);
    const hot = !!solution.onSolution;
    setClass(dom.throwEl, 'ml2-hot', hot);
    setClass(dom.throwEl, 'ml2-offscreen', cue.offscreen);
    setCssVar(dom.throwEl, '--ml2-c', rampColor(solution.errorRad, solution.tolRad, hot));
    applyCueState(dom.throwEl, dom.throwLabel, cue);
    // §22 F1 — the release ghost: the payload's predicted post-release path, read-only off the
    // same mirrored solution the diamond and the cadence readout consume. A stale/degraded
    // solution promises nothing, so it paints no path.
    this._updateThrowGhost(dom, solution, throwPayloadPoint(throwState, state), w2s, hot);
    // INF-078: one advisory collateral cue. A known protected body inside the predicted
    // corridor is NAMED, never vetoed: this only extends the caption, release authority
    // and law adjudication are untouched. Stale/degraded solutions and unknown bodies
    // stay silent via the corridor helper's own suppression.
    // SF-027: the pilot's own route is the one victim class the protected-body spots cannot
    // carry; it joins the SAME single advisory and the nearer of the two wins — still one
    // named victim, still no veto.
    {
      const payloadPoint = throwPayloadPoint(throwState, state);
      let collateral = resolveThrowCollateral(solution,
        payloadPoint, throwPayloadRadius(throwState, state),
        throwCollateralSpots(state, throwState));
      const pilot = state && state.entities && state.entities.get
        ? state.entities.get(state.playerId) : null;
      const ownRoute = pilot && pilot.pos
        ? resolveThrowOwnRouteRisk(solution, payloadPoint, throwPayloadRadius(throwState, state),
          pilot.pos, pilot.vel, pilot.radius)
        : null;
      if (ownRoute && (!collateral || ownRoute.clearance < collateral.clearance)) {
        collateral = ownRoute;
      }
      if (collateral) {
        const advisory = cue.label
          ? `${cue.label} · COLLATERAL RISK · ${collateral.label}`
          : `COLLATERAL RISK · ${collateral.label}`;
        if (dom.throwLabel && dom.throwLabel.textContent !== advisory) {
          dom.throwLabel.textContent = advisory;
        }
        setAttr(dom.throwEl, 'aria-label',
          `${cue.ariaLabel}, possible collateral risk near ${collateral.label.toLowerCase()}`);
      }
    }
  },

  // §22 F1 — the release ghost. The field-aware solution already carries its own
  // `projectedPath` (the semi-implicit integration the throw will fly); the constant-velocity
  // model carries only `predicted`, so its ghost is the straight segment payload -> intercept.
  // Both read the mirrored solution — no second predictor, no steering. Stale or degraded
  // solutions paint nothing: a prediction that cannot be trusted must not draw one.
  _updateThrowGhost(dom, solution, from, w2s, hot) {
    const svg = dom.ghostSvg;
    if (!svg) return;
    const stale = solution.degraded === true || solution.decisionStale === true;
    let points = null;
    const projected = solution.projectedPath;
    if (Array.isArray(projected) && projected.length >= 2) {
      points = projected;
    } else {
      const predicted = solution.predicted;
      if (from && Number.isFinite(from.x) && Number.isFinite(from.z)
          && predicted && Number.isFinite(predicted.x) && Number.isFinite(predicted.z)) {
        points = GHOST_FALLBACK_POINTS;
        points[0] = from;
        points[1] = predicted;
      }
    }
    if (stale || !points) { this._hideGhost(dom); return; }
    const impactIndex = solution.impactPathIndex;
    const stopsAtContact = points === projected && solution.onSolution
      && Number.isInteger(impactIndex) && impactIndex >= 0 && impactIndex < points.length;
    const last = stopsAtContact ? impactIndex : points.length - 1;
    const stride = Math.max(1, Math.ceil((last + 1) / GHOST_MAX_POINTS));
    if (this._lean) {
      // The same decimated world samples, re-projected by the canvas on every frame.
      const ghost = masslineMarkRecord.ghost;
      let n = 0;
      const keep = (p) => {
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
        const slot = ghost.points[n] || (ghost.points[n] = { x: 0, z: 0 });
        slot.x = p.x;
        slot.z = p.z;
        n += 1;
      };
      for (let i = 0; i < last; i += stride) keep(points[i]);
      keep(stopsAtContact ? solution.predicted : points[last]);
      ghost.count = n;
      ghost.hot = !!hot;
      ghost.show = n >= 2;
      return;
    }
    let d = '';
    let count = 0;
    for (let i = 0; i < last; i += stride) {
      const seg = ghostScreenPoint(w2s, points[i]);
      if (!seg) continue;
      d += `${count === 0 ? 'M' : 'L'}${seg}`;
      count += 1;
    }
    // Keep the exact contact between samples, even when the path is decimated.
    const tip = ghostScreenPoint(w2s, stopsAtContact ? solution.predicted : points[last]);
    if (tip) {
      d += `${count === 0 ? 'M' : 'L'}${tip}`;
      count += 1;
    }
    if (count < 2) { setStyle(svg, 'display', 'none'); return; }
    if (dom.ghostD !== d) {
      dom.ghostD = d;
      dom.ghostPath.setAttribute('d', d);
    }
    setClass(svg, 'ml2-hot', !!hot);
    setStyle(svg, 'display', 'block');
  },

  _updateSelfMark(dom, throwState, state, w2s) {
    const playerMoves = meetingDiamondHidden(throwState, state);
    const selfDomain = playerMoves || !throwState || !throwState.armed;
    const self = throwState && selfDomain ? throwState.selfSolution : null;
    // Only the self domain owns the ghost here — when the armed throw's diamond is up, the
    // throw path painted it in _updateThrowMark and this mark must leave it alone.
    const hideSelf = () => {
      setStyle(dom.selfEl, 'display', 'none');
      if (selfDomain) this._hideGhost(dom);
    };
    if (!self) { hideSelf(); return; }
    const target = self.targetId != null ? state.entities.get(self.targetId) : null;
    const targetPos = target && target.pos ? target.pos : self.targetPos;
    if (!targetPos) { hideSelf(); return; }
    const proj = projectWorld(w2s, targetPos.x, targetPos.z);
    const cue = resolveReleaseCue(proj, {
      viewportWidth: viewportExtent('innerWidth', 'clientWidth', 1440),
      viewportHeight: viewportExtent('innerHeight', 'clientHeight', 900),
      kind: 'self',
      onSolution: self.onSolution,
      targetKind: self.targetKind,
    });
    // The self-sling degrades exactly like the throw: a degraded solution paints nothing.
    if (!cue.visible || self.degraded === true) { hideSelf(); return; }
    setStyle(dom.selfEl, 'display', 'block');
    this._placeMarkEl(dom.selfEl, cue.x, cue.y - 26);
    setClass(dom.selfEl, 'ml2-hot', !!self.onSolution);
    setClass(dom.selfEl, 'ml2-offscreen', cue.offscreen);
    setCssVar(dom.selfEl, '--ml2-c', rampColor(self.errorRad, self.tolRad, self.onSolution));
    applyCueState(dom.selfEl, dom.selfLabel, cue);
    // The self-sling is a throw whose payload is the player — the same ghost reads the same
    // mirrored fields, from the player's own position rather than the tethered anchor's.
    const selfFrom = state.entities && state.entities.get
      ? state.entities.get(state.playerId) : null;
    this._updateThrowGhost(dom, self, selfFrom && selfFrom.pos, w2s, !!self.onSolution);
  },

  // PB-MASS-A live-line marks. SF-023: the threat mark rides the rope at the bite point a
  // committed hostile blade will reach inside its window — a located warning on the threatened
  // segment itself, not a banner. SF-024: the snag mark rides the body/point fouling the line.
  // Both paint straight off mirrors owned by masslineThreats / tetherGameplay.
  _updateThreatMark(dom, state, w2s) {
    const commit = state.player && state.player.masslineThreats
      && state.player.masslineThreats.sweepCommit;
    if (!this._updateWorldMark(dom.threatMark, dom.threatMarkLabel, commit, 'CUT', w2s,
      this._lean ? masslineMarkRecord.threat : null)) return;
    setAttr(dom.threatMark, 'aria-label',
      'Enemy cutter committed to your Massline — the mark sits where the line will be cut.');
  },

  _updateSnagMark(dom, state, w2s) {
    const snag = state.player && state.player.tether && state.player.tether.snag;
    if (!this._updateWorldMark(dom.snagMark, dom.snagMarkLabel, snag, 'SNAGGED', w2s,
      this._lean ? masslineMarkRecord.snag : null)) return;
    setAttr(dom.snagMark, 'aria-label',
      'Massline snagged — haul through, reposition, or cut free.');
  },

  // Shared placement for a world-anchored live-line mark: project, pin to the cue ring when it
  // leaves the viewport, paint the label once. Returns false when the mark is hidden.
  _updateWorldMark(markEl, labelEl, point, label, w2s, rec = null) {
    if (!markEl) return false;
    const px = point && point.x;
    const pz = point && point.z;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) {
      setStyle(markEl, 'display', 'none');
      if (rec) rec.show = false;
      return false;
    }
    const screen = projectWorld(w2s, px, pz);
    if (!finiteProjection(screen)) {
      setStyle(markEl, 'display', 'none');
      if (rec) rec.show = false;
      return false;
    }
    const viewportWidth = viewportExtent('innerWidth', 'clientWidth', 1440);
    const viewportHeight = viewportExtent('innerHeight', 'clientHeight', 900);
    const offscreen = screen.onScreen === false
      || screen.x < 0 || screen.x > viewportWidth
      || screen.y < 0 || screen.y > viewportHeight;
    const pinned = offscreen ? pinToCueRing(screen.x, screen.y, viewportWidth, viewportHeight) : null;
    const cueX = pinned ? pinned.x : screen.x;
    const cueY = pinned ? pinned.y : screen.y;
    setStyle(markEl, 'display', 'block');
    if (rec) {
      // The glyph is canvas paint riding the same rounded seat (and 60 ms tween) as the DOM words:
      // it moves exactly when the words' transform is rewritten.
      const moved = this._placeMarkEl(markEl, cueX, cueY, true);
      if (moved || !rec.show) {
        // The seat the words were last written at (unchanged when this pass did not move them).
        const x = Math.round(Number.isFinite(markEl._sfLeanWx) ? markEl._sfLeanWx : cueX);
        const y = Math.round(Number.isFinite(markEl._sfLeanWy) ? markEl._sfLeanWy : cueY);
        if (!rec.show) {
          rec.movedAt = 0;
        } else if (x !== rec.x || y !== rec.y) {
          const now = typeof performance !== 'undefined' ? performance.now() : 0;
          const [fx, fy] = tweenedMarkPoint(rec, now, masslineMarkRecord.reducedMotion);
          rec.fromX = fx;
          rec.fromY = fy;
          rec.movedAt = now;
        }
        rec.x = x;
        rec.y = y;
      }
      rec.offscreen = offscreen;
      rec.show = true;
    } else {
      setStyle(markEl, 'transform', `translate3d(${Math.round(cueX)}px, ${Math.round(cueY)}px, 0)`);
    }
    setClass(markEl, 'ml2-offscreen', offscreen);
    if (labelEl && labelEl.textContent !== label) labelEl.textContent = label;
    return true;
  },

  _updateCloakRing(dom, cloakState, player, w2s) {
    if (this._lean) {
      // Corner ticks drawn by the canvas from the world centre and radius, re-projected each frame.
      const ring = masslineMarkRecord.cloak;
      ring.show = !!(cloakState && cloakState.active && cloakState.radius > 0
        && player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z));
      if (ring.show) { ring.x = player.pos.x; ring.z = player.pos.z; ring.radius = cloakState.radius; }
      return;
    }
    if (!cloakState || !cloakState.active || !(cloakState.radius > 0)) {
      setStyle(dom.ringSvg, 'display', 'none');
      return;
    }
    const center = projectWorld(w2s, player.pos.x, player.pos.z);
    const edge = projectWorld(w2s, player.pos.x + cloakState.radius, player.pos.z);
    if (!center || !Number.isFinite(center.x) || !edge || !Number.isFinite(edge.x)) {
      setStyle(dom.ringSvg, 'display', 'none');
      return;
    }
    const r = Math.max(6, Math.abs(edge.x - center.x));
    const k = Math.max(6, Math.min(18, r * 0.28));
    setStyle(dom.ringSvg, 'display', 'block');
    setStyle(dom.ringSvg, 'transform', `translate3d(${center.x}px, ${center.y}px, 0)`);
    // Four corner ticks at ±r instead of a closed circle around the player (owner 2026-11-23).
    setAttr(dom.ringCircle, 'd',
      `M${(-r).toFixed(1)} ${(-r + k).toFixed(1)}V${(-r).toFixed(1)}H${(-r + k).toFixed(1)}`
      + `M${(r - k).toFixed(1)} ${(-r).toFixed(1)}H${r.toFixed(1)}V${(-r + k).toFixed(1)}`
      + `M${r.toFixed(1)} ${(r - k).toFixed(1)}V${r.toFixed(1)}H${(r - k).toFixed(1)}`
      + `M${(-r + k).toFixed(1)} ${r.toFixed(1)}H${(-r).toFixed(1)}V${(r - k).toFixed(1)}`);
  },

  // FB-007 — the drawn stroke on the glass: the model decides what is true (resolveDrawFlightInk),
  // this only projects and paints. A completed stroke stamps its fade start once (state.masslineInk,
  // so the HUD signature can roll with the fade) and both paths fade out over DRAW_INK_FADE_S.
  _updateDrawInk(dom, state, w2s) {
    const svg = dom.inkSvg;
    if (!svg) return;
    const ink = resolveDrawFlightInk(state);
    const leanInk = this._lean ? masslineMarkRecord.ink : null;
    if (!ink) {
      if (state && state.masslineInk) state.masslineInk = null;
      if (leanInk) { leanInk.show = false; return; }
      paintInkGrade(svg, '');
      setStyle(svg, 'display', 'none');
      return;
    }
    if (ink.fade <= 0) {
      if (leanInk) { leanInk.show = false; return; }
      setStyle(svg, 'display', 'none');
      return;
    }
    if (ink.stroke && !state.masslineInk) {
      state.masslineInk = { fadeStart: finite(state.simTime) };
      // The follower published the band and never said it. One announce, on the frame it lands.
      announceStrokeGrade(ink.stroke);
    }
    if (leanInk) {
      leanInk.flown = ink.flown;
      leanInk.ahead = ink.ahead;
      leanInk.grade = ink.grade || '';
      leanInk.opacity = ink.stroke ? Math.max(0, Math.min(1, ink.fade)) : 1;
      leanInk.show = true;
      return;
    }
    paintInkGrade(svg, ink.grade);
    const paint = (path, points) => {
      let d = '';
      for (const p of points) {
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
        const s = projectWorld(w2s, p.x, p.z);
        if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        d += `${d === '' ? 'M' : 'L'}${Math.round(s.x * 10) / 10} ${Math.round(s.y * 10) / 10}`;
      }
      return d;
    };
    const flownD = paint(dom.inkFlownPath, ink.flown);
    const aheadD = paint(dom.inkAheadPath, ink.ahead);
    if (flownD && dom.inkDFlown !== flownD) {
      dom.inkDFlown = flownD;
      dom.inkFlownPath.setAttribute('d', flownD);
    }
    if (aheadD && dom.inkDAhead !== aheadD) {
      dom.inkDAhead = aheadD;
      dom.inkAheadPath.setAttribute('d', aheadD);
    }
    setStyle(svg, 'display', 'block');
    if (ink.stroke) setStyle(svg, 'opacity', String(Math.max(0, Math.min(1, ink.fade))));
    else if (svg.style.opacity !== '1') svg.style.opacity = '1';
  },

  // VERB-29: the ring the orbit assist is holding the pilot to, centered on the tether anchor.
  _updateOrbitRing(dom, player, state, w2s) {
    const ring = resolveOrbitAssistRing(state, player);
    if (this._lean) {
      const orbit = masslineMarkRecord.orbit;
      orbit.show = !!(ring && Number.isFinite(ring.x) && Number.isFinite(ring.z) && ring.radius > 0);
      if (orbit.show) { orbit.x = ring.x; orbit.z = ring.z; orbit.radius = ring.radius; }
      return;
    }
    if (!ring) {
      setStyle(dom.orbitSvg, 'display', 'none');
      return;
    }
    const center = projectWorld(w2s, ring.x, ring.z);
    const edge = projectWorld(w2s, ring.x + ring.radius, ring.z);
    if (!center || !Number.isFinite(center.x) || !edge || !Number.isFinite(edge.x)) {
      setStyle(dom.orbitSvg, 'display', 'none');
      return;
    }
    const r = Math.max(6, Math.abs(edge.x - center.x));
    const k = Math.max(6, Math.min(18, r * 0.28));
    setStyle(dom.orbitSvg, 'display', 'block');
    setStyle(dom.orbitSvg, 'transform', `translate3d(${center.x}px, ${center.y}px, 0)`);
    // Four corner ticks at ±r instead of a closed orbit circle (owner 2026-11-23).
    setAttr(dom.orbitCircle, 'd',
      `M${(-r).toFixed(1)} ${(-r + k).toFixed(1)}V${(-r).toFixed(1)}H${(-r + k).toFixed(1)}`
      + `M${(r - k).toFixed(1)} ${(-r).toFixed(1)}H${r.toFixed(1)}V${(-r + k).toFixed(1)}`
      + `M${r.toFixed(1)} ${(r - k).toFixed(1)}V${r.toFixed(1)}H${(r - k).toFixed(1)}`
      + `M${(-r + k).toFixed(1)} ${r.toFixed(1)}H${(-r).toFixed(1)}V${(r - k).toFixed(1)}`);
  },

  _updateMeters(dom, ml2, state) {
    const bt = ml2.bulletTime;
    const showBt = massline2Flag('bulletTime') && bt && (bt.active || bt.energy < 0.999);
    setStyle(dom.btPill, 'display', showBt ? 'flex' : 'none');
    if (showBt) {
      setStyle(dom.btFill, 'transform', `scaleX(${clamp01(bt.energy)})`);
      setClass(dom.btPill, 'ml2-on', !!bt.active);
    }
    const ck = ml2.cloak;
    const showCk = massline2Flag('cloak') && ck && ck.available;
    setStyle(dom.ckPill, 'display', showCk ? 'flex' : 'none');
    if (showCk) {
      setStyle(dom.ckFill, 'transform', `scaleX(${clamp01(ck.energy)})`);
      setClass(dom.ckPill, 'ml2-on', !!ck.active);
    }
    // INF-014: one bounded line-load cue over the solver-owned strain telemetry. The bar shows
    // current stress; the warn class fires when load is high or climbing fast, with hysteresis
    // so it does not chatter. Read-only: the solver is never written.
    const tether = state && state.player && state.player.tether;
    const telemetry = state && state.player && state.player.masslineTelemetry;
    const active = !!(tether && tether.active && tether.targetId != null);
    const strain = active
      ? (Number.isFinite(tether.strain) ? tether.strain : finite(telemetry && telemetry.strain))
      : 0;
    // SFQ-B026: the pill displays the display-smoothed estimate of REAL constraint load vs the
    // live break envelope — the same three legs the break authority reads, not tension alone — so
    // a pilot can release, reel, or ease thrust before a failure lands. A save or fixture without
    // the field degrades to the physical strain read exactly as before.
    const shown = active
      ? (Number.isFinite(tether.tensionEstimate)
        ? tether.tensionEstimate
        : (telemetry && Number.isFinite(telemetry.tensionEstimate) ? telemetry.tensionEstimate : strain))
      : 0;
    const now = finite(state && state.simTime);
    const prev = this._lineLoad || null;
    // The trend is computed from the DISPLAYED estimate; the stored field keeps that name so a
    // future editor cannot quietly re-point it at the physical strain.
    const trend = prev && now > prev.t ? (shown - prev.shown) / Math.max(1e-3, now - prev.t) : 0;
    const warned = resolveLineLoadWarning(shown, trend, !!(prev && prev.warned));
    this._lineLoad = { shown, t: now, warned };
    // Fail closed on the break clause: automaticBreakAllowed is the authority's canonical answer
    // (tetherGameplay mirror — absent/false means load telemetry is informational, never a break
    // alarm), so an endpoint that can never auto-break gets the load-only wording.
    const breakAlarm = !!(tether && tether.automaticBreakAllowed === true);
    const share = resolveTetherShareHud(state && state.player && state.player.remoteMassline);
    let coupling = null;
    if (active && !share && tether && tether.targetId != null
      && state.entities && typeof state.entities.get === 'function') {
      coupling = latchCouplingRead(
        state.entities.get(state.playerId),
        state.entities.get(tether.targetId),
      );
    }
    const showStrain = (active && (shown > 0.02 || !!coupling)) || !!share;
    setStyle(dom.strainPill, 'display', showStrain ? 'flex' : 'none');
    if (showStrain) {
      const bar = share && !(shown > 0.02)
        ? Math.max(share.source, share.target)
        : shown;
      setStyle(dom.strainFill, 'transform', `scaleX(${clamp01(bar)})`);
      setClass(dom.strainPill, 'ml2-warn', warned && !share);
      const label = share ? share.text : (coupling ? coupling.short : 'LINE');
      if (dom.strainText && dom.strainText.textContent !== label) dom.strainText.textContent = label;
      setAttr(dom.strainPill, 'aria-label', share
        ? `Load split ${share.text}`
        : warned
          ? (breakAlarm
            ? `Massline line load high and ${trend > 0 ? 'rising' : 'holding'} — ease the turn before it breaks`
            : `Massline line load high and ${trend > 0 ? 'rising' : 'holding'} — ease the turn`)
          : coupling
            ? `${coupling.title}. Line load ${Math.round(clamp01(shown) * 100)} percent`
            : `Massline line load ${Math.round(clamp01(shown) * 100)} percent`);
    } else if (prev && prev.warned) {
      setClass(dom.strainPill, 'ml2-warn', false);
      if (dom.strainText && dom.strainText.textContent !== 'LINE') dom.strainText.textContent = 'LINE';
    }
    // FB-006 — the RIDE chip. The fill is the share of the anchor's speed the ride has lent the
    // player; the words stay in the pill grammar (FOCUS/CLOAK/LINE) with the numbers in the
    // reading. Exists only beside a live tether, so the quiescent gate already covers idle.
    const ride = active ? tether.ride : null;
    const showRide = !!(ride && ride.active === true);
    if (dom.ridePill) setStyle(dom.ridePill, 'display', showRide ? 'flex' : 'none');
    if (showRide) {
      const gained = finite(ride.speedGained);
      const anchorSpeed = Math.max(1, finite(ride.anchorSpeed));
      if (dom.rideFill) setStyle(dom.rideFill, 'transform', `scaleX(${clamp01(gained / anchorSpeed)})`);
      setAttr(dom.ridePill, 'aria-label',
        `Riding the anchor — gained ${formatSpeed(gained)} of ${formatSpeed(finite(ride.anchorSpeed))}`);
    }
  },

  // Cadence instrument (Massline Cadence overlay). Pure DOM view over the new preview/window
  // mirror; visible whenever a tether is active — including BEFORE the throw is armed, which is
  // the whole point: the pre-release cue must be readable, not only the armed diamond. Every
  // value it renders is in the HUD signature above, so this runs only on real changes.
  _updateCadenceReadout(state) {
    if (!this._cadenceReadout) return;
    this._cadenceReadout.update(state);
  },

  // Lean: the ghost is a canvas record; legacy hides its SVG.
  _hideGhost(dom) {
    if (this._lean) { masslineMarkRecord.ghost.show = false; return; }
    if (dom.ghostSvg) setStyle(dom.ghostSvg, 'display', 'none');
  },

  // A mark element's seat. Lean writes the transform only after a half-pixel move.
  _placeMarkEl(el, x, y, rounded = false) {
    if (!el) return false;
    if (this._lean) {
      if (el._sfLeanWx !== undefined && Math.abs(x - el._sfLeanWx) < 0.5 && Math.abs(y - el._sfLeanWy) < 0.5) return false;
      el._sfLeanWx = x;
      el._sfLeanWy = y;
    }
    const tx = rounded ? Math.round(x) : x;
    const ty = rounded ? Math.round(y) : y;
    setStyle(el, 'transform', `translate3d(${tx}px, ${ty}px, 0)`);
    return true;
  },

  _hideAll() {
    if (this._lean) clearMasslineMarkRecord();
    this._clearLineReceipt();
    this._lineStrainReadout?.hide();
    const dom = this._dom;
    if (!dom) return;
    // Visibility gates are outside the normal signature (there is no player/projection payload to
    // hash there). Forget the last visible signature so re-entering flight repaints a recreated or
    // previously hidden tree even when the underlying values happen to be unchanged.
    clearHudSignature(this.state, 'masslineHud');
    setStyle(dom.throwEl, 'display', 'none');
    if (dom.ghostSvg) setStyle(dom.ghostSvg, 'display', 'none');
    setStyle(dom.selfEl, 'display', 'none');
    setStyle(dom.threatMark, 'display', 'none');
    setStyle(dom.snagMark, 'display', 'none');
    setStyle(dom.ringSvg, 'display', 'none');
    if (dom.orbitSvg) setStyle(dom.orbitSvg, 'display', 'none');
    this._hideAcquisitionPreview(dom);
    setStyle(dom.btPill, 'display', 'none');
    setStyle(dom.ckPill, 'display', 'none');
    if (dom.strainPill) setStyle(dom.strainPill, 'display', 'none');
    if (dom.ridePill) setStyle(dom.ridePill, 'display', 'none');
    if (dom.inkSvg) setStyle(dom.inkSvg, 'display', 'none');
    this._ink = null;
    this._lineLoad = null;
    // The panel gates itself on tether.active, not on flight/docked — hide it explicitly here so
    // it never outlives the flight HUD (docked, flag off, dead player). hide() keeps the
    // readout's JS-side last-value caches authoritative.
    if (this._cadenceReadout) this._cadenceReadout.hide();
  },

  _ensureDom() {
    if (this._dom && this._dom.root.isConnected !== false) return this._dom;
    // Capability check, not an existence check. update() already bails when `document` is absent
    // entirely, but headless checks legitimately install a PARTIAL document stub, and this is the
    // only one of the four deployable HUDs that needs SVG. Testing `typeof document === 'undefined'`
    // let a stub with createElement but no createElementNS through, and the throw took the whole
    // registry step down with it (scripts/check-depth-program-k1-behavior.mjs installs exactly such
    // a stub, which is why that check could not run at all).
    if (typeof document === 'undefined'
      || typeof document.createElement !== 'function'
      || typeof document.createElementNS !== 'function') return null;
    const host = document.getElementById('hud') || document.body;
    if (!host) return null;
    if (!document.getElementById('sf-ml2-css')) {
      const style = document.createElement('style');
      style.id = 'sf-ml2-css';
      style.textContent = MASSLINE_HUD_CSS;
      (document.head || host).appendChild(style);
    }
    const root = document.createElement('div');
    root.id = 'sf-ml2';
    if (this._lean) root.className = 'ml2-lean';

    // Remote-head previews show the proposed cable. Ready acquisition uses the same surface
    // for a short label leader from the body to its flight caption.
    const previewSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    previewSvg.setAttribute('class', 'ml2-preview-link');
    previewSvg.style.display = 'none';
    const previewLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    previewLine.setAttribute('class', 'ml2-preview-line');
    const previewLatchStem = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    previewLatchStem.setAttribute('class', 'ml2-latch-stem');
    previewSvg.append(previewLine, previewLatchStem);
    root.appendChild(previewSvg);

    // World-anchored acquisition mark: the candidate the Massline will grab, drawn ON the candidate.
    const previewMark = document.createElement('div');
    previewMark.className = 'ml2-preview-mark';
    previewMark.style.display = 'none';
    previewMark.setAttribute('aria-hidden', 'true');
    const previewMarkGlyph = document.createElement('i');
    previewMark.appendChild(previewMarkGlyph);
    root.appendChild(previewMark);

    const previewSourceMark = document.createElement('div');
    previewSourceMark.className = 'ml2-preview-mark ml2-bridle-source';
    previewSourceMark.style.display = 'none';
    previewSourceMark.setAttribute('aria-hidden', 'true');
    const previewSourceGlyph = document.createElement('i');
    previewSourceMark.appendChild(previewSourceGlyph);
    root.appendChild(previewSourceMark);

    const previewEl = document.createElement('div');
    previewEl.className = 'ml2-preview';
    previewEl.style.display = 'none';
    previewEl.setAttribute('role', 'status');
    previewEl.setAttribute('aria-live', 'polite');
    previewEl.setAttribute('aria-atomic', 'true');
    root.appendChild(previewEl);

    // Release ghost (§22 F1): the predicted arc rides the same fullscreen-SVG pattern as the
    // preview link and sits UNDER the intercept diamond it predicts toward.
    const ghostSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ghostSvg.setAttribute('class', 'ml2-ghost');
    ghostSvg.style.display = 'none';
    ghostSvg.setAttribute('aria-hidden', 'true');
    const ghostPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    ghostPath.setAttribute('class', 'ml2-ghost-path');
    ghostSvg.appendChild(ghostPath);
    root.appendChild(ghostSvg);

    // FB-007 — the drawn-stroke ink. Sits UNDER the marks like the ghost: the stroke is the
    // future and the past of this flight, not a target.
    const inkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    inkSvg.setAttribute('class', 'ml2-ink');
    inkSvg.style.display = 'none';
    inkSvg.setAttribute('aria-hidden', 'true');
    const inkFlownPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    inkFlownPath.setAttribute('class', 'ml2-ink-flown');
    inkSvg.appendChild(inkFlownPath);
    const inkAheadPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    inkAheadPath.setAttribute('class', 'ml2-ink-ahead');
    inkSvg.appendChild(inkAheadPath);
    root.appendChild(inkSvg);

    const throwEl = document.createElement('div');
    throwEl.className = 'ml2-mark ml2-throw';
    throwEl.style.display = 'none';
    const throwLabel = document.createElement('span');
    throwLabel.className = 'ml2-mark-label';
    throwEl.appendChild(throwLabel);
    throwEl.setAttribute('role', 'status');
    throwEl.setAttribute('aria-live', 'polite');
    throwEl.setAttribute('aria-atomic', 'true');
    root.appendChild(throwEl);

    const selfEl = document.createElement('div');
    selfEl.className = 'ml2-mark ml2-self';
    selfEl.style.display = 'none';
    const selfLabel = document.createElement('span');
    selfLabel.className = 'ml2-mark-label';
    selfEl.appendChild(selfLabel);
    selfEl.setAttribute('role', 'status');
    selfEl.setAttribute('aria-live', 'polite');
    selfEl.setAttribute('aria-atomic', 'true');
    root.appendChild(selfEl);

    // PB-MASS-A live-line marks: the threat mark (SF-023) rides the rope at the sweep-commit
    // bite point; the snag mark (SF-024) rides the body/point fouling the line. Both mirror
    // state owned elsewhere — the HUD decides nothing about them.
    const threatMark = document.createElement('div');
    threatMark.className = 'ml2-mark ml2-threat-mark';
    threatMark.style.display = 'none';
    const threatMarkGlyph = document.createElement('i');
    threatMark.appendChild(threatMarkGlyph);
    const threatMarkLabel = document.createElement('span');
    threatMarkLabel.className = 'ml2-mark-label';
    threatMarkLabel.textContent = 'CUT';
    threatMark.appendChild(threatMarkLabel);
    threatMark.setAttribute('role', 'status');
    threatMark.setAttribute('aria-live', 'polite');
    threatMark.setAttribute('aria-atomic', 'true');
    root.appendChild(threatMark);

    const snagMark = document.createElement('div');
    snagMark.className = 'ml2-mark ml2-snag-mark';
    snagMark.style.display = 'none';
    const snagMarkGlyph = document.createElement('i');
    snagMark.appendChild(snagMarkGlyph);
    const snagMarkLabel = document.createElement('span');
    snagMarkLabel.className = 'ml2-mark-label';
    snagMarkLabel.textContent = 'SNAGGED';
    snagMark.appendChild(snagMarkLabel);
    snagMark.setAttribute('role', 'status');
    snagMark.setAttribute('aria-live', 'polite');
    snagMark.setAttribute('aria-atomic', 'true');
    root.appendChild(snagMark);

    const ringSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ringSvg.setAttribute('class', 'ml2-ring');
    ringSvg.setAttribute('width', '0');
    ringSvg.setAttribute('height', '0');
    ringSvg.style.display = 'none';
    const ringCircle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    ringCircle.setAttribute('d', '');
    ringSvg.appendChild(ringCircle);
    root.appendChild(ringSvg);

    const orbitSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    orbitSvg.setAttribute('class', 'ml2-orbit-ring');
    orbitSvg.setAttribute('width', '0');
    orbitSvg.setAttribute('height', '0');
    orbitSvg.setAttribute('aria-hidden', 'true');
    orbitSvg.style.display = 'none';
    const orbitCircle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    orbitCircle.setAttribute('d', '');
    orbitSvg.appendChild(orbitCircle);
    root.appendChild(orbitSvg);

    const meters = document.createElement('div');
    meters.className = 'ml2-meters';
    const makePill = (label, extraClass) => {
      const pill = document.createElement('div');
      pill.className = `ml2-pill ${extraClass}`;
      pill.style.display = 'none';
      const text = document.createElement('span');
      text.textContent = label;
      const fill = document.createElement('span');
      fill.className = 'ml2-fill';
      const bar = document.createElement('i');
      fill.appendChild(bar);
      pill.appendChild(text);
      pill.appendChild(fill);
      meters.appendChild(pill);
      return { pill, bar, text };
    };
    const bt = makePill('FOCUS', 'ml2-bt');
    const ck = makePill('CLOAK', 'ml2-cloak');
    const strain = makePill('LINE', 'ml2-strain');
    // FB-006 — the RIDE chip: the same pill grammar, naming the hitchhike state while it lives.
    const ride = makePill('RIDE', 'ml2-ride');
    root.appendChild(meters);

    // Cadence instrument slot (mid-left column). The component owns its subtree; this system owns
    // its lifecycle: create here, update in update(), destroy in destroy() and on rebuild below.
    // OPTIONAL by contract (INTEGRATION-NOTES §6): headless partial-DOM stubs (documented above)
    // provide createElement but no ownerDocument/append/querySelector on their nodes — the
    // readout needs a real document, so its absence degrades to "no panel" and never takes the
    // registry step down. The other three surfaces stay fully headless-safe.
    if (this._cadenceReadout) {
      this._cadenceReadout.destroy();
      this._cadenceReadout = null;
    }
    let cadenceReadout = null;
    try {
      const cadenceSlot = document.createElement('div');
      cadenceSlot.className = 'ml2-cadence-slot';
      cadenceReadout = createMasslineCadenceReadout(cadenceSlot);
      root.appendChild(cadenceSlot);
      this._cadenceReadout = cadenceReadout;
    } catch {
      this._cadenceReadout = null;   // no real DOM: the instrument is simply not mounted
    }

    host.appendChild(root);
    this._lineStrainReadout?.destroy();
    this._lineStrainReadout = createLineStrainReadout(root);
    this._dom = {
      root, previewEl, previewMark, previewSourceMark, previewSvg, previewLine, previewLatchStem,
      ghostSvg, ghostPath, ghostD: null,
      inkSvg, inkAheadPath, inkFlownPath, inkD: null,
      throwEl, throwLabel, selfEl, selfLabel, ringSvg, ringCircle,
      orbitSvg, orbitCircle,
      threatMark, threatMarkLabel, snagMark, snagMarkLabel,
      btPill: bt.pill, btFill: bt.bar, ckPill: ck.pill, ckFill: ck.bar,
      strainPill: strain.pill, strainFill: strain.bar, strainText: strain.text,
      ridePill: ride.pill, rideFill: ride.bar,
    };
    // A recreated DOM tree must receive its first complete paint even when the state object was
    // reused across a route/new-run boundary and its previous signature happens to match.
    clearHudSignatures(this.state);
    return this._dom;
  },
};

// Cool cyan (far from solution) -> hot amber (near) -> white pulse handled by the .ml2-hot class.
function rampColor(errorRad, tolRad, hot) {
  if (hot) return '#ffffff';
  const tol = Math.max(0.02, Number(tolRad) || 0.02);
  const frac = clamp01(Math.abs(Number(errorRad) || Math.PI) / (tol * 6)); // 0 = nearly there
  const hue = 38 + (195 - 38) * frac;   // 38 amber .. 195 cyan
  return `hsl(${Math.round(hue)}, 95%, 62%)`;
}

function previewStatusCopy(status, reason) {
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
  if (r === 'no-target' || r === 'no_target') return 'Aim at something to grab it';
  if (r === 'create_failed' || r === 'unknown_attachment_def'
    || r === 'attachment_authority_unavailable' || r === 'authority_unavailable') {
    return 'LINE FAILED';
  }
  // Attachments create-fail reasons that used to read as a generic UNAVAILABLE.
  if (r === 'target_missing' || r === 'endpoint_stale') return 'ENDPOINT LOST';
  if (r === 'owner_missing' || r === 'controller_missing') return 'CANNOT LATCH';
  // An unavailable socket can be absent or occupied by any line.
  if (r === 'target_socket_unavailable') return 'CANNOT LATCH';
  if (r === 'physics_port_unavailable' || r === 'source_socket_unavailable'
    || r === 'physics_create_rejected'
    || r === 'physics_create_failed' || r === 'spawn_authority_unavailable'
    || r === 'endpoint_spawn_failed') {
    return 'LINE FAILED';
  }
  // SFQ-B021 — the ineligible classes name themselves instead of a generic UNAVAILABLE.
  if (r === 'site-machinery') return 'MACHINE, NOT CARGO';
  if (r === 'scripted-body') return 'SCRIPTED MOTION';
  if (r === 'not-tetherable') return 'CANNOT LATCH';
  if (r === 'spool_out' || r === 'spool-out') return 'SPOOL OUT';
  return 'UNAVAILABLE';
}

function worldEntityLabel(entity) {
  const data = entity && entity.data;
  // A wreck-like endpoint reads 'Derelict' (or its public callsign) until a scan resolves it.
  if (isWreckLike(entity)) return targetDisplayName(entity);
  const label = data && (data.displayName || data.name || data.label);
  if (typeof label === 'string' && label.trim()) return label.trim();
  if (data && (data.massSeed === true || data.kind === 'mass_seed')) return 'Pin anchor';
  const type = entity && entity.type || 'endpoint';
  return type === 'asteroid' ? 'Anchor' : type.charAt(0).toUpperCase() + type.slice(1);
}

// Layout-free width estimate for the caption. Used only to choose which side of the mark the
// caption sits on, so an imprecise glyph metric shifts it, never truncates or hides it. 10px
// system-ui at 0.075em tracking averages ~5.9px per character; the padding+border is 20px.
function estimateCaptionWidth(text) {
  return Math.max(94, 20 + String(text || '').length * 7.8);
}

function viewportExtent(windowKey, documentKey, fallback) {
  const fromWindow = typeof window !== 'undefined' ? Number(window[windowKey]) : 0;
  if (fromWindow > 0) return fromWindow;
  const fromDocument = typeof document !== 'undefined'
    ? Number(document.documentElement && document.documentElement[documentKey])
    : 0;
  return fromDocument > 0 ? fromDocument : fallback;
}

function finiteProjection(value) {
  return !!(value && Number.isFinite(value.x) && Number.isFinite(value.y));
}

// Offscreen acquisition cues ride an ellipse around the reticle, not the screen rectangle. Every
// corner of the flight deck holds an instrument (integrity, speed, power rail, radar), so a
// rectangle clamp parked the cue on top of hardware; the ellipse keeps the side columns and the
// bottom deck clear at every viewport while still pointing the way to the target.
function pinToCueRing(rawX, rawY, viewportWidth, viewportHeight) {
  const cx = viewportWidth / 2;
  const cy = viewportHeight / 2;
  const rx = Math.max(60, cx - Math.max(220, viewportWidth * 0.17));
  const ry = Math.max(60, cy - Math.max(110, viewportHeight * 0.15));
  const dx = finite(rawX) - cx;
  const dy = finite(rawY) - cy;
  const reach = Math.hypot(dx / rx, dy / ry);
  if (!(reach > 0)) return { x: cx, y: cy + ry };
  const scale = reach > 1 ? 1 / reach : 1;
  return { x: cx + dx * scale, y: cy + dy * scale };
}

function clampRange(value, min, max) {
  return Math.max(min, Math.min(max, finite(value)));
}

function offscreenDirection(dx, dy) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ay < ax * 0.4) return dx < 0 ? 'left' : 'right';
  if (ax < ay * 0.4) return dy < 0 ? 'up' : 'down';
  return `${dy < 0 ? 'upper' : 'lower'} ${dx < 0 ? 'left' : 'right'}`;
}

function applyCueState(element, label, cue) {
  if (label && label.textContent !== cue.label) label.textContent = cue.label;
  setAttr(element, 'aria-label', cue.ariaLabel);
  setAttr(element, 'data-window-state', cue.state);
  setAttr(element, 'data-direction', cue.direction);
}

function clearMasslineMarkRecord() {
  const rec = masslineMarkRecord;
  rec.active = false;
  rec.ghost.show = false;
  rec.ink.show = false;
  rec.ink.flown = null;
  rec.ink.ahead = null;
  rec.threat.show = false;
  rec.snag.show = false;
  rec.cloak.show = false;
  rec.orbit.show = false;
}

function setStyle(element, property, value) {
  if (!element) return;
  const cache = element._sfStyle || (element._sfStyle = Object.create(null));
  if (cache[property] === value) return;
  cache[property] = value;
  element.style[property] = value;
}

function setCssVar(element, property, value) {
  if (!element) return;
  const cache = element._sfCssVar || (element._sfCssVar = Object.create(null));
  if (cache[property] === value) return;
  cache[property] = value;
  element.style.setProperty(property, value);
}

function setAttr(element, name, value) {
  if (!element) return;
  const cache = element._sfAttr || (element._sfAttr = Object.create(null));
  if (cache[name] === value) return;
  cache[name] = value;
  element.setAttribute(name, value);
}

function setClass(element, name, enabled) {
  if (!element) return;
  const cache = element._sfClass || (element._sfClass = Object.create(null));
  const value = !!enabled;
  if (cache[name] === value) return;
  cache[name] = value;
  element.classList.toggle(name, value);
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function finite(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }
