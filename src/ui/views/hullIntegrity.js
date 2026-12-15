// Lamina — active-hull integrity and shield-envelope instrument.
// Presentation only: the caller owns time. No event subscriptions, rAF, timers, layout reads,
// random numbers, network requests, or simulation writes. All SVG geometry is authored here.
import { SHIP_SILHOUETTES } from '../../data/shipSilhouettes.js';
import { mountHullIntegrityStyles } from './hullIntegrityStyles.js';

// Authored continuous display figures, drawn on a 40 x 64 grid (no font dependency).
// Three DOM slots hold the hull-percent reading.
export const SPEED_FIGURES = Object.freeze({
  "0": "M13 0H27Q40 0 40 14V50Q40 64 27 64H13Q0 64 0 50V14Q0 0 13 0ZM14 11Q11 11 11 15V49Q11 53 14 53H26Q29 53 29 49V15Q29 11 26 11Z",
  "1": "M7 13L20 0H30V64H18V17L7 28Z",
  "2": "M0 14Q0 0 14 0H26Q40 0 40 14V23Q40 30 33 35L12 50V53H40V64H0V50Q0 44 7 39L26 25Q29 23 29 20V15Q29 11 25 11H15Q11 11 11 15V21H0Z",
  "3": "M0 0H26Q40 0 40 14V24Q40 29 35 32Q40 35 40 41V50Q40 64 26 64H0V53H25Q29 53 29 49V42Q29 38 25 38H9V27H25Q29 27 29 23V15Q29 11 25 11H0Z",
  "4": "M21 0H34V39H40V50H34V64H23V50H0V37ZM23 16L10 39H23Z",
  "5": "M0 0H40V11H11V25H26Q40 25 40 39V50Q40 64 26 64H0V53H25Q29 53 29 49V40Q29 36 25 36H0Z",
  "6": "M16 0H37V11H17Q11 11 11 17V25H26Q40 25 40 39V50Q40 64 26 64H14Q0 64 0 50V17Q0 0 16 0ZM15 36Q11 36 11 40V49Q11 53 15 53H25Q29 53 29 49V40Q29 36 25 36Z",
  "7": "M0 0H40V11L18 64H5L27 11H0Z",
  "8": "M14 0H26Q40 0 40 14V24Q40 29 35 32Q40 35 40 41V50Q40 64 26 64H14Q0 64 0 50V41Q0 35 5 32Q0 29 0 24V14Q0 0 14 0ZM15 11Q11 11 11 15V23Q11 27 15 27H25Q29 27 29 23V15Q29 11 25 11ZM15 38Q11 38 11 42V49Q11 53 15 53H25Q29 53 29 49V42Q29 38 25 38Z",
  "9": "M14 0H26Q40 0 40 14V47Q40 64 24 64H3V53H23Q29 53 29 47V39H14Q0 39 0 25V14Q0 0 14 0ZM15 11Q11 11 11 15V24Q11 28 15 28H25Q29 28 29 24V15Q29 11 25 11Z",
  ".": "M0 53H11V64H0Z",
  "k": "M0 0H11V35L27 19H40L21 39L40 64H26L11 44V64H0Z",
  "M": "M0 64V0H10L20 24L30 0H40V64H29V26L20 45L11 26V64Z",
  "G": "M10 0H40V11H14L11 14V50L14 53H29V39H21V28H40V64H10L0 54V10Z",
  "\u2014": "M0 27H40V38H0Z",
  "+": "M14 12H26V26H40V38H26V52H14V38H0V26H14Z"
});

export const INTEGRITY_LAMINAE = 16;
export const INTEGRITY_TRAIL_SECONDS = 0.78;
const TRAIL_HOLD = 0.10;
const CACHE = new WeakMap();
let serial = 0;
const clamp = n => n < 0 ? 0 : n > 1 ? 1 : n;
const quantize = n => Math.round(n * 1024) / 1024;
const finitePositive = n => Number.isFinite(n) && n > 0;
const LEFT_ENVELOPE = 'M67 25C49 30 31 50 21 79L26 114Q28 123 36 127L58 140';
const RIGHT_ENVELOPE = 'M73 25C91 30 109 50 119 79L114 114Q112 123 104 127L82 140';

export function integrityHullId(id) {
  return Object.hasOwn(SHIP_SILHOUETTES, id) ? id : 'ship_kestrel';
}

/** A displayed zero always means zero, and 100 always means full. */
export function integrityPercent(fraction, available = true) {
  if (!available || !Number.isFinite(fraction)) return '—';
  if (fraction <= 0) return '0';
  if (fraction >= 1) return '100';
  return String(Math.max(1, Math.min(99, Math.round(fraction * 100))));
}

export function createIntegrityState() {
  return { ready:false, owner:null, generation:null, defId:null, hMax:NaN, sMax:NaN,
    hull:0, shield:0, hullAvailable:false, shieldAvailable:false, shieldFitted:false,
    hullTrail:0, shieldTrail:0, hStart:0, sStart:0,
    hAge:INTEGRITY_TRAIL_SECONDS, sAge:INTEGRITY_TRAIL_SECONDS,
    hImpact:0, sImpact:0, repair:0, recharge:0,
    hullState:'unavailable', shieldState:'unavailable', motion:false, flashes:false };
}

function trail(start, target, age) {
  if (age >= INTEGRITY_TRAIL_SECONDS || start <= target) return target;
  const t = clamp((age - TRAIL_HOLD) / (INTEGRITY_TRAIL_SECONDS - TRAIL_HOLD));
  return target + (start - target) * (1 - t) ** 3;
}

/** Mutates this presentation model, never `entity`. The same model object survives every frame. */
export function stepIntegrity(m, entity, dt = 0, reducedMotion = false, reducedFlash = false) {
  const hMax = entity?.hullMax, sMax = entity?.shieldMax;
  const ha = finitePositive(hMax) && Number.isFinite(entity?.hull);
  const sa = finitePositive(sMax) && Number.isFinite(entity?.shield);
  const hf = ha ? clamp(entity.hull / hMax) : 0;
  const sf = sa ? clamp(entity.shield / sMax) : 0;
  const owner = entity?.id ?? null;
  const generation = entity?.occupantGeneration ?? null;
  const defId = entity?.data?.defId || entity?.data?.shipId || 'ship_kestrel';
  const seconds = Number.isFinite(dt) && dt > 0 ? dt : 0;
  // Long/hidden-frame gaps settle instead of replaying a stale hit. Respawn and capacity changes
  // rebase the instrument, rather than pretending a new ship was repaired or damaged.
  const reset = !m.ready || m.owner !== owner || m.generation !== generation || m.defId !== defId ||
    !Object.is(m.hMax, hMax) || !Object.is(m.sMax, sMax) ||
    m.hullAvailable !== ha || m.shieldAvailable !== sa || (m.hull === 0 && hf > 0);
  const snap = reset || reducedMotion || seconds > 0.25;
  m.hAge = Math.min(INTEGRITY_TRAIL_SECONDS, m.hAge + seconds);
  m.sAge = Math.min(INTEGRITY_TRAIL_SECONDS, m.sAge + seconds);
  m.hImpact = Math.max(0, m.hImpact - seconds);
  m.sImpact = Math.max(0, m.sImpact - seconds);
  m.repair = Math.max(0, m.repair - seconds);
  m.recharge = Math.max(0, m.recharge - seconds);
  if (!reset) {
    if (hf < m.hull) { m.hStart = Math.max(m.hullTrail, m.hull); m.hAge = 0; m.hImpact = .42; m.repair = 0; }
    if (sf < m.shield) { m.sStart = Math.max(m.shieldTrail, m.shield); m.sAge = 0; m.sImpact = .42; m.recharge = 0; }
    if (hf > m.hull) { m.hStart = hf; m.hAge = INTEGRITY_TRAIL_SECONDS; m.repair = .72; }
    if (sf > m.shield) { m.sStart = sf; m.sAge = INTEGRITY_TRAIL_SECONDS; m.recharge = .72; }
  }
  if (reset || seconds > .25) { m.repair = 0; m.recharge = 0; }
  if (snap) {
    m.hStart = hf; m.sStart = sf; m.hAge = m.sAge = INTEGRITY_TRAIL_SECONDS;
    m.hImpact = m.sImpact = 0;
  }
  m.hull = hf; m.shield = sf; m.hullAvailable = ha; m.shieldAvailable = sa;
  m.shieldFitted = finitePositive(sMax);
  m.hullTrail = trail(m.hStart, hf, m.hAge);
  m.shieldTrail = trail(m.sStart, sf, m.sAge);
  m.hullState = !ha ? 'unavailable' : hf === 0 ? 'destroyed' : hf < .25 ? 'critical' : hf <= .5 ? 'damaged' : 'stable';
  m.shieldState = sMax === 0 ? 'absent' : !sa ? 'unavailable' : sf === 0 ? 'offline' : m.recharge > 0 && sf < 1 ? 'charging' : sf === 1 ? 'full' : 'online';
  m.owner = owner; m.generation = generation; m.defId = defId; m.hMax = hMax; m.sMax = sMax; m.ready = true;
  m.motion = !reducedMotion && seconds <= .25;
  m.flashes = m.motion && !reducedFlash;
  return m;
}

function compactHullProjection(body) {
  // Canonical silhouettes are authored polygons. Fit the lamina span to the
  // actual nose and tail so shorter hulls still show their first live slices.
  let tail = 48;
  let nose = 0;
  for (const [, coordinate] of body.matchAll(/[ML](\d+(?:\.\d+)?)\s+/g)) {
    const x = Number(coordinate);
    tail = Math.min(tail, x);
    nose = Math.max(nose, x);
  }
  const length = nose - tail;
  const scale = Math.min(2.95, 100 / length);
  const left = 70 - 14 * scale;
  const bottom = 84 + (nose + tail) * scale / 2;
  return { nose, pitch: length / INTEGRITY_LAMINAE, transform: `matrix(0 ${-scale} ${scale} 0 ${left} ${bottom})` };
}

function hullGeometry(id, prefix, compact = false) {
  const body = SHIP_SILHOUETTES[integrityHullId(id)];
  const projection = compact ? compactHullProjection(body) : null;
  let live = '', echo = '';
  for (let i = 0; i < INTEGRITY_LAMINAE; i++) {
    const x = projection ? projection.nose - (i + .93) * projection.pitch : 45.3 - i * 2.85;
    const end = x + (projection ? projection.pitch * .86 : 2.48);
    // Split facets leave a genuine central spar, not a waterline or a deformed clipped image.
    const d = `M${x.toFixed(2)} 0H${end.toFixed(2)}V12.1L${(x + .36).toFixed(2)} 13.15Z` +
      `M${x.toFixed(2)} 14.85L${end.toFixed(2)} 15.9V28H${x.toFixed(2)}Z`;
    live += `<path class="sf-integrity__lamina" d="${d}" opacity="0"/>`;
    echo += `<path class="sf-integrity__loss" d="${d}" opacity="0"/>`;
  }
  return `<defs><g id="${prefix}-shape">${body}</g>` +
    `<clipPath id="${prefix}-clip" clipPathUnits="userSpaceOnUse">${body}</clipPath></defs>` +
    // An explicit matrix projects the 48x28 source nose-UP. No CSS transform-origin ambiguity.
    `<g class="sf-integrity__projection" transform="${projection?.transform ?? 'matrix(0 -2.08 2.08 0 40.88 134)'}">` +
      `<use class="sf-integrity__shadow" href="#${prefix}-shape" transform="translate(-.65 .65)"/>` +
      `<use class="sf-integrity__body" href="#${prefix}-shape"/>` +
      `<g clip-path="url(#${prefix}-clip)">` +
        `<path class="sf-integrity__damage-hatch" d="${Array.from({length:18}, (_,i)=>`M${i*3-20} 0l28 28`).join('')}"/>` +
        `<g class="sf-integrity__losses">${echo}</g><g class="sf-integrity__laminae">${live}</g>` +
        '<path class="sf-integrity__spar" d="M4 13.6H40.5L44 14l-3.5.4H4Z"/>' +
        '<path class="sf-integrity__structure" d="M9 6l11 8-11 8M26 5l8 9-8 9M37 10l5 4-5 4"/>' +
        '<path class="sf-integrity__repair" d="M5 14H44" pathLength="1" stroke-dasharray=".16 1" stroke-dashoffset="0" opacity="0"/>' +
      '</g>' +
      `<use class="sf-integrity__outline" href="#${prefix}-shape"/>` +
      `<use class="sf-integrity__impact" href="#${prefix}-shape" opacity="0"/>` +
    '</g>';
}

export function shipConditionMarkup(defId = 'ship_kestrel', namespace, { compact = false } = {}) {
  mountHullIntegrityStyles();
  const key = String(namespace || `sf-integrity-${++serial}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const id = key || `sf-integrity-${++serial}`;
  const viewBox = compact ? '8 10 124 140' : '0 0 272 174';
  const art = `<svg class="sf-integrity__art" viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" data-integrity-prefix="${id}" data-integrity-hull="${integrityHullId(defId)}">` +
    `<defs><linearGradient id="${id}-facet" x1="0" y1="0" x2="0" y2="1"><stop class="sf-integrity__gradient-edge" offset="0"/><stop class="sf-integrity__gradient-core" offset=".49"/><stop class="sf-integrity__gradient-edge" offset="1"/></linearGradient></defs>` +
    // Datum ticks frame the plate. The old M70 27v9 nose tick was removed: the projection puts the
    // hull nose at (70, 34.2), so that tick was drawn through the silhouette it frames.
    '<path class="sf-integrity__datum" d="M70 137v10M12 81h8M120 81h7M31 36l4 4M105 36l-4 4M19 112l4-1M117 111l4 1M55 143l2-4M83 139l2 4"/>' +
    `<path class="sf-integrity__envelope-track" d="${LEFT_ENVELOPE} ${RIGHT_ENVELOPE}"/>` +
    [LEFT_ENVELOPE, RIGHT_ENVELOPE].map(d=>`<path class="sf-integrity__envelope-echo" d="${d}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>`).join('') +
    [LEFT_ENVELOPE, RIGHT_ENVELOPE].map(d=>`<path class="sf-integrity__envelope" d="${d}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>`).join('') +
    `<g class="sf-integrity__geometry" style="--si-facet:url(#${id}-facet)">${hullGeometry(defId, id, compact)}</g>` +
    '<path class="sf-integrity__shield-break" d="M16 83l11 9M27 83l-11 9M112 83l11 9M123 83l-11 9"/>' +
    // Safe-regeneration feed: two bone chevrons dripping into the envelope shoulders (67,25)/(73,25),
    // shown only while data-shield="charging". The three urgent states separate by PLACE as well as
    // hue: offline cuts the envelope at the waist (amber X), critical burns the hull itself (red),
    // regeneration feeds it from above (quiet bone) — never three shades of one mark.
    '<path class="sf-integrity__recharge" d="M65 13l5 5 5-5M65 20l5 5 5-5"/>' +
    '</svg>';
  if (compact) {
    // Each vital is its own reading: the number row, then the same thin segmented bar HEAT wears
    // (visorInstruments.js owns the bar's look). The bar follows the model value the number prints.
    const bar = (kind) => `<div class="orr-visor__meter" aria-hidden="true"><span class="orr-visor__meter-fill sf-integrity__bar-fill sf-integrity__bar-fill--${kind}"></span></div>`;
    return art + '<div class="sf-integrity__compact-readouts">' +
      '<div class="orr-visor__reading" data-meter="hull">' +
        '<div class="sf-integrity__hull-readout" role="img" aria-label="Hull telemetry unavailable">' +
          '<span class="sf-integrity__label" aria-hidden="true">HULL</span>' +
          '<span class="sf-integrity__hull-value" aria-hidden="true">—</span></div>' + bar('hull') + '</div>' +
      '<div class="orr-visor__reading" data-meter="shield">' +
        '<div class="sf-integrity__shield-readout" role="img" aria-label="Shield telemetry unavailable">' +
          '<span class="sf-integrity__shield-label" aria-hidden="true">SHIELD</span>' +
          '<span class="sf-integrity__shield-value" aria-hidden="true">—</span></div>' + bar('shield') + '</div>' +
      '</div>';
  }
  return art +
    '<span class="sf-integrity__heading" aria-hidden="true">INTEGRITY</span>' +
    '<span class="sf-integrity__identity" aria-hidden="true">KESTREL</span>' +
    '<div class="sf-integrity__hull-readout" role="img" aria-label="Hull telemetry unavailable">' +
      '<span class="sf-integrity__label" aria-hidden="true">HULL</span>' +
      '<svg class="sf-integrity__figures" viewBox="0 0 138 64" aria-hidden="true" focusable="false">' +
        `<path fill-rule="evenodd" d="${SPEED_FIGURES['—']}" transform="translate(96 0)"/><path fill-rule="evenodd" display="none"/><path fill-rule="evenodd" display="none"/>` +
      '</svg><span class="sf-integrity__percent" aria-hidden="true">%</span>' +
      '<span class="sf-integrity__hull-state" aria-hidden="true">NO DATA</span>' +
    '</div>' +
    '<div class="sf-integrity__shield-readout" role="img" aria-label="Shield telemetry unavailable">' +
      '<span class="sf-integrity__shield-label" aria-hidden="true">SHIELD</span>' +
      '<span class="sf-integrity__shield-value" aria-hidden="true">—</span>' +
      '<svg class="sf-integrity__shield-rail" viewBox="0 0 120 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
        '<path class="sf-integrity__rail-bed" d="M0 2H120"/><path class="sf-integrity__rail-fill" d="M0 2H120" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>' +
        '<path class="sf-integrity__rail-cuts" d="M24 0v4M48 0v4M72 0v4M96 0v4"/>' +
      '</svg><span class="sf-integrity__shield-state" aria-hidden="true">NO DATA</span>' +
    '</div>';
}

// getAttribute/textContent are real DOM reads — the only HUD writer still paying
// them per frame. Keep the same write-on-change contract against a JS-side map.
const _attrCache = new WeakMap();
function _attrs(el) {
  let m = _attrCache.get(el);
  if (!m) { m = new Map(); _attrCache.set(el, m); }
  return m;
}
function attr(el, name, value) {
  if (!el) return;
  const text = String(value);
  const m = _attrs(el);
  if (m.get(name) !== text) { el.setAttribute(name, text); m.set(name, text); }
}
function text(el, value) {
  if (!el) return;
  const m = _attrs(el);
  if (m.get('\0text') !== value) { el.textContent = value; m.set('\0text', value); }
}
function remove(el, name) {
  if (!el) return;
  const m = _attrs(el);
  if (m.get(name) != null) { el.removeAttribute(name); m.set(name, null); }
}
function opacity(el, value) { attr(el, 'opacity', quantize(value)); }
function wireGeometry(c) {
  c.cells = c.host.querySelectorAll('.sf-integrity__lamina');
  c.losses = c.host.querySelectorAll('.sf-integrity__loss');
  c.impact = c.host.querySelector('.sf-integrity__impact');
  c.repair = c.host.querySelector('.sf-integrity__repair');
}
function mount(host) {
  host.classList.add('sf-integrity');
  attr(host, 'role', 'group'); attr(host, 'aria-label', 'Ship condition');
  const q = s => host.querySelector(s);
  const art = q('.sf-integrity__art');
  if (!art) return null;
  const c = { host, m:createIntegrityState(), art, prefix:art.getAttribute('data-integrity-prefix'),
    geometry:q('.sf-integrity__geometry'), identity:q('.sf-integrity__identity'), shape:art.getAttribute('data-integrity-hull'),
    hullMeter:q('.sf-integrity__hull-readout'), shieldMeter:q('.sf-integrity__shield-readout'),
    digits:host.querySelectorAll('.sf-integrity__figures path'), number:null,
    hullLabel:q('.sf-integrity__label'), hullState:q('.sf-integrity__hull-state'), shieldState:q('.sf-integrity__shield-state'), hullValue:q('.sf-integrity__hull-value'),
    shieldValue:q('.sf-integrity__shield-value'), hullFill:q('.sf-integrity__bar-fill--hull'), shieldFill:q('.sf-integrity__bar-fill--shield'), shieldRail:q('.sf-integrity__rail-fill'),
    envelope:host.querySelectorAll('.sf-integrity__envelope'), echoes:host.querySelectorAll('.sf-integrity__envelope-echo') };
  wireGeometry(c); CACHE.set(host, c); return c;
}
function figures(c, value) {
  if (value === c.number) return;
  c.number = value;
  for (let i = 0; i < c.digits.length; i++) {
    const digit = value[i];
    if (!digit) { attr(c.digits[i], 'display', 'none'); continue; }
    remove(c.digits[i], 'display');
    attr(c.digits[i], 'd', SPEED_FIGURES[digit]);
    attr(c.digits[i], 'transform', `translate(${(3 - value.length + i) * 48} 0)`);
  }
}
// The compact bars move by transform only, written on change, like the heat bar beside them.
function barFill(el, fraction) {
  if (!el) return;
  const pct = Math.round(clamp(fraction) * 1000) / 10;
  const m = _attrs(el);
  if (m.get('\0bar') === pct) return;
  m.set('\0bar', pct);
  el.style.transform = `translateX(${(pct - 100).toFixed(1)}%)`;
}
function cls(el, name, on) {
  const m = _attrs(el);
  if (m.get('\0' + name) === on) return;
  m.set('\0' + name, on);
  el.classList.toggle(name, on);
}
function meter(el, label, fraction, maximum, raw, available, absent = false) {
  const percent = integrityPercent(fraction, available);
  if (available) {
    attr(el, 'role', 'meter'); attr(el, 'aria-label', label);
    attr(el, 'aria-valuemin', 0); attr(el, 'aria-valuemax', maximum);
    attr(el, 'aria-valuenow', Math.max(0, Math.min(maximum, raw)));
    attr(el, 'aria-valuetext', `${percent} percent; ${Math.max(0, Math.min(maximum, Math.round(raw)))} of ${maximum}`);
  } else {
    attr(el, 'role', 'img'); attr(el, 'aria-label', `${label} ${absent ? 'not fitted' : 'telemetry unavailable'}`);
    for (const key of ['aria-valuemin','aria-valuemax','aria-valuenow','aria-valuetext']) remove(el, key);
  }
}
const HULL_WORDS = { stable:'STABLE', damaged:'DAMAGED', critical:'CRITICAL', destroyed:'DESTROYED', unavailable:'NO DATA' };
const SHIELD_WORDS = { full:'FULL', online:'ONLINE', charging:'RECHARGING', offline:'OFFLINE', absent:'NOT FITTED', unavailable:'NO DATA' };
/** Shield states the compact flight readout leaves to its bar alone. */
const COMPACT_SHIELD_QUIET = new Set(['full', 'online']);

/** Bench A/B: production default ON. A settled instrument skips its DOM compare pass. */
let HULL_INTEGRITY_QUIET_LATCH = true;
export function setHullIntegrityQuietLatchForBench(enabled) {
  HULL_INTEGRITY_QUIET_LATCH = enabled !== false;
}

/** Feed from the existing HUD frame. Returns the retained model for diagnostics; no per-frame subtree replacement. */
export function updateShipCondition(host, entity, dt = 0, reducedMotion = false, reducedFlash = false) {
  if (!host) return null;
  const c = CACHE.get(host) || mount(host);
  if (!c) return null;
  const m = stepIntegrity(c.m, entity, dt, reducedMotion, reducedFlash);
  // Whole-write signature: every DOM write below derives from these model fields, so an
  // identical signature skips the ~40 cached attr/text/opacity calls (and their String()
  // allocs) entirely. Object.is keeps NaN maxes/raws comparing equal so unshielded hulls
  // still settle. Fields not rendered (hAge, hStart, ...) are intentionally absent.
  const s = c.sig || (c.sig = {});
  const rawHull = entity ? entity.hull : undefined;
  const rawShield = entity ? entity.shield : undefined;
  if (HULL_INTEGRITY_QUIET_LATCH !== false && s.on === true
    && s.defId === m.defId && s.owner === m.owner
    && s.hullState === m.hullState && s.shieldState === m.shieldState
    && s.motion === m.motion && s.flashes === m.flashes
    && s.hullAvailable === m.hullAvailable && s.shieldAvailable === m.shieldAvailable
    && s.shieldFitted === m.shieldFitted
    && Object.is(s.hull, m.hull) && Object.is(s.shield, m.shield)
    && Object.is(s.hullTrail, m.hullTrail) && Object.is(s.shieldTrail, m.shieldTrail)
    && Object.is(s.hImpact, m.hImpact) && Object.is(s.sImpact, m.sImpact)
    && Object.is(s.repair, m.repair) && Object.is(s.recharge, m.recharge)
    && Object.is(s.hMax, m.hMax) && Object.is(s.sMax, m.sMax)
    && Object.is(s.rawHull, rawHull) && Object.is(s.rawShield, rawShield)) return m;
  s.on = true;
  s.defId = m.defId; s.owner = m.owner;
  s.hullState = m.hullState; s.shieldState = m.shieldState;
  s.motion = m.motion; s.flashes = m.flashes;
  s.hullAvailable = m.hullAvailable; s.shieldAvailable = m.shieldAvailable;
  s.shieldFitted = m.shieldFitted;
  s.hull = m.hull; s.shield = m.shield;
  s.hullTrail = m.hullTrail; s.shieldTrail = m.shieldTrail;
  s.hImpact = m.hImpact; s.sImpact = m.sImpact;
  s.repair = m.repair; s.recharge = m.recharge;
  s.hMax = m.hMax; s.sMax = m.sMax;
  s.rawHull = rawHull; s.rawShield = rawShield;
  const shape = integrityHullId(m.defId);
  if (c.shape !== shape) {
    // Only a hull change reparses geometry. Health, shield and digits retain their node identities.
    if (c.shape !== null) { c.geometry.innerHTML = hullGeometry(shape, c.prefix, !!c.hullValue); wireGeometry(c); }
    c.shape = shape;
  }
  const known = Object.hasOwn(SHIP_SILHOUETTES, m.defId);
  text(c.identity, known ? shape.slice(5).toUpperCase() : 'UNLISTED');
  attr(host, 'data-hull', m.hullState); attr(host, 'data-shield', m.shieldState);
  attr(host, 'data-hull-id', shape); attr(host, 'data-unknown-hull', !known);
  attr(host, 'data-motion', m.motion); attr(host, 'data-flashes', m.flashes);
  const hullPercent = integrityPercent(m.hull, m.hullAvailable);
  const hullWord = m.repair > 0 && m.hullState === 'stable' && m.hull < 1 ? 'REPAIRING' : HULL_WORDS[m.hullState];
  if (c.hullValue) {
    // The flight glass (compact) is Field Hardware: the bar is the amount, so no percentage prints
    // beside it. The value slot speaks only when the pilot must act: a hull that is hurt, a shield
    // that is down, recharging or not fitted. A healthy ship reads as two quiet bars.
    text(c.hullLabel, 'HULL');
    text(c.hullValue, hullWord === HULL_WORDS.stable ? '' : hullWord);
    text(c.shieldValue, COMPACT_SHIELD_QUIET.has(m.shieldState) ? '' : SHIELD_WORDS[m.shieldState]);
  } else {
    figures(c, hullPercent);
    text(c.shieldValue, m.shieldAvailable ? integrityPercent(m.shield) + '%' : '—');
  }
  text(c.hullState, hullWord);
  text(c.shieldState, SHIELD_WORDS[m.shieldState]);
  barFill(c.hullFill, m.hullAvailable ? m.hull : 0);
  barFill(c.shieldFill, m.shieldAvailable ? m.shield : 0);
  const reading = c.hullFill?.parentNode?.parentNode;
  if (reading) cls(reading, 'has-critical', m.hullState === 'critical' || m.hullState === 'destroyed');
  const h = m.hull * INTEGRITY_LAMINAE, ht = m.hullTrail * INTEGRITY_LAMINAE;
  for (let i = 0; i < c.cells.length; i++) {
    opacity(c.cells[i], clamp(h - i));
    opacity(c.losses[i], Math.max(0, clamp(ht - i) - clamp(h - i)));
  }
  const offset = quantize(1 - m.shield);
  for (const node of c.envelope) attr(node, 'stroke-dashoffset', offset);
  attr(c.shieldRail, 'stroke-dashoffset', offset);
  for (const node of c.echoes) {
    attr(node, 'stroke-dashoffset', quantize(1 - m.shieldTrail));
    opacity(node, m.shieldTrail > m.shield ? .6 : 0);
  }
  opacity(c.impact, m.flashes ? .56 * (m.hImpact / .42) ** 2 : 0);
  opacity(c.repair, m.motion && m.repair > 0 ? .8 * m.repair / .72 : 0);
  attr(c.repair, 'stroke-dashoffset', quantize(-(1 - m.repair / .72)));
  meter(c.hullMeter, 'Hull', m.hull, m.hMax, entity?.hull, m.hullAvailable);
  meter(c.shieldMeter, 'Shield', m.shield, m.sMax, entity?.shield, m.shieldAvailable, m.shieldState === 'absent');
  return m;
}
