// The world-object hover tag (nameplate over hovered ships/rocks/stations), mounted by
// src/ui/worldObjectInteraction.js. Straight horizontal micro-bars carry shield/armor/hull
// vitals (no rings around things, owner 2026-11-23), every colour is a Deckplate token
// (warm bone at rest, threat red only for hostiles, the Hand for the selected), and the tag
// carries a straight drop leader to the point it names.
//
// DOM contract (pinned by test/world-object-gesture.test.mjs): root class is exactly `sf-woi`,
// children[1] is the meta line, a `.sf-woi__hint` child exists, and paintHoverTagVitals /
// placeHoverTag keep their shapes. The `.sf-woi__bar` slots and their `i` scaleX fills drive
// the straight horizontal micro-bars directly (zero circular arc gauges floating over world bodies).
import { ensureStyle } from '../kit/style.js';
import { setStyle } from '../kit/bind.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-hover-tag';
const SVGNS = 'http://www.w3.org/2000/svg';

const HALO = 'text-shadow:0 0 1px rgb(3 4 7 / .95), 0 0 4px rgb(3 4 7 / .85), 0 0 10px rgb(3 4 7 / .6);';

const buildStyles = () => `
.sf-woi{position:fixed;left:0;top:0;z-index:12;pointer-events:none;transform:translate(-50%,calc(-100% - 14px));
  text-align:center;${HALO}}
.sf-woi__name{font-family:var(--dp-face-display);font-stretch:118%;font-size:14px;font-weight:700;
  letter-spacing:.06em;color:var(--dp-ink, #e8e2d4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-woi__meta{font-family:var(--dp-face-label);font-stretch:112%;font-weight:600;font-size:12px;
  letter-spacing:.18em;text-transform:uppercase;color:var(--dp-ink-dim, #b7b4a6);margin-top:3px;
  overflow-wrap:anywhere}
.sf-woi__hint{font-family:var(--dp-face-label);font-stretch:112%;font-weight:600;font-size:12px;
  letter-spacing:.14em;text-transform:uppercase;color:var(--dp-ink-dim, #b7b4a6);margin-top:2px;
  overflow-wrap:anywhere}
.sf-woi[data-beam="1"] .sf-woi__hint{color:var(--dp-phos, #dfeeff)}
.sf-woi[data-sling="1"] .sf-woi__hint{color:var(--dp-lamp-hot, #ffdc90);background:rgb(6 12 18 / .94);
  padding:3px 7px;border-radius:3px;letter-spacing:.06em;font-weight:700;text-shadow:none}
.sf-woi[data-compact="1"] .sf-woi__hint:not(:empty),.sf-woi[data-refused="1"] .sf-woi__hint{
  color:var(--dp-ink,#e8e2d4);background:rgb(6 12 18 / .94);padding:4px 8px;border-radius:3px;
  font-weight:700;letter-spacing:.06em;text-shadow:none}
.sf-woi[data-refused="1"] .sf-woi__hint:not(:empty){color:var(--dp-lamp-hot,#ffdc90);border-left:2px solid currentColor}
.sf-woi[data-selected="1"] .sf-woi__meta{color:var(--dp-hand, #f2b950)}
/* relations: threat red is the only alarm; allies read in the rest light — the meta line names them */
.sf-woi[data-relation="hostile"] .sf-woi__name{color:var(--dp-danger-hot, #ff8a70)}
.sf-woi[data-relation="hostile"] .sf-woi__meta{color:var(--dp-danger-hot, #ff8a70)}
/* vitals: stacked crisp horizontal micro-bars (no rings around things, owner 2026-11-23). */
.sf-woi__bars{display:flex;flex-direction:column;align-items:center;gap:2px;margin:5px auto 0}
.sf-woi__bars[hidden]{display:none}
.sf-woi__bar{position:relative;width:40px;height:2.5px;background:rgb(232 226 212 / .18);overflow:hidden}
.sf-woi__bar[hidden]{display:none}
.sf-woi__bar>i{display:block;width:100%;height:100%;transform-origin:left center;background:var(--dp-ink, #e8e2d4)}
.sf-woi__bar--shield>i{background:var(--dp-phos, #72d4ff)}
.sf-woi__bar--armor>i{background:var(--dp-hand, #f2b950)}
.sf-woi__bar--hull>i{background:var(--dp-ink, #e8e2d4)}
.sf-woi[data-relation="hostile"] .sf-woi__bar--hull>i{background:var(--dp-danger-hot, #ff8a70)}
/* the tag leader: a static light drop from the tag's foot to the named point — core + bloom
   strokes, geometry only (no filters in flight). Rest is bone; the selection hands it amber;
   a hostile marks the drop in threat red. */
.sf-woi__leader{position:absolute;top:100%;left:50%;width:12px;height:14px;margin-left:-6px;
  overflow:visible;color:var(--dp-line-hi, rgb(232 226 212 / .62));pointer-events:none;transform-origin:50% 0}
.sf-woi[data-point="up"] .sf-woi__leader{top:0;transform:rotate(180deg)}
.sf-woi[data-point="right"] .sf-woi__leader{top:50%;left:100%;transform:rotate(-90deg)}
.sf-woi[data-point="left"] .sf-woi__leader{top:50%;left:0;transform:rotate(90deg)}
.sf-woi[data-compact="1"] .sf-woi__leader{color:var(--dp-ink,#e8e2d4)}
.sf-woi[data-compact="1"] .sf-woi__leader-bloom{stroke:#05090c;stroke-opacity:.9}
.sf-woi__leader .sf-woi__leader-bloom{stroke:currentColor;stroke-width:4;stroke-opacity:.18;fill:none;
  vector-effect:non-scaling-stroke;stroke-linecap:round}
.sf-woi__leader .sf-woi__leader-core{stroke:currentColor;stroke-width:1.25;fill:none;
  vector-effect:non-scaling-stroke;stroke-linecap:round}
.sf-woi__leader .sf-woi__leader-anchor{fill:currentColor}
.sf-woi[data-selected="1"] .sf-woi__leader{color:var(--dp-hand, #f2b950)}
.sf-woi[data-relation="hostile"] .sf-woi__leader{color:var(--dp-danger, #ff5038)}
`;

/** A small SVG element honouring the doc, or null where SVG construction is unavailable
 *  (headless harness stubs) — callers degrade to the text/scalar presentation. */
function svgEl(doc, tag, className) {
  try {
    const node = doc.createElementNS
      ? doc.createElementNS(SVGNS, tag)
      : doc.createElement(tag);
    if (className) node.setAttribute('class', className);
    return node;
  } catch (_) {
    return null;
  }
}

export function createHoverTag(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return null;
  // The dials and leader draw with the orrery library's stroke classes; injection is idempotent.
  try { injectOrrery(doc); } catch (_) { /* tag still names and places without them */ }
  ensureStyle(doc, STYLE_ID, buildStyles);
  const el = doc.createElement('div');
  el.className = 'sf-woi';
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  const nameEl = doc.createElement('div');
  nameEl.className = 'sf-woi__name';
  const metaEl = doc.createElement('div');
  metaEl.className = 'sf-woi__meta';
  const hintEl = doc.createElement('div');
  hintEl.className = 'sf-woi__hint';
  const barsEl = doc.createElement('div');
  barsEl.className = 'sf-woi__bars';
  barsEl.hidden = true;
  const fills = {};
  for (const layer of ['shield', 'armor', 'hull']) {
    const bar = doc.createElement('div');
    bar.className = 'sf-woi__bar sf-woi__bar--' + layer;
    // Straight horizontal micro-bar fill (no circular arc dials over world bodies — owner 2026-11-23).
    const fill = doc.createElement('i');
    bar.appendChild(fill);
    barsEl.appendChild(bar);
    fills[layer] = { bar, fill, gauge: null };
  }
  // The tag leader (kit geometry, read pointing down): a static drop from the tag's foot to the
  // point it names — the tag floats exactly 14px above its anchor, so the drop fills that gap.
  // It is built here but appended LAST, after the hint, so the pinned child order
  // (children[0] name, children[1] meta) never moves.
  let leaderEl = null;
  try {
    leaderEl = svgEl(doc, 'svg', 'sf-woi__leader');
    if (leaderEl) {
      leaderEl.setAttribute('viewBox', '0 0 12 14');
      leaderEl.setAttribute('aria-hidden', 'true');
      const bloom = svgEl(doc, 'path', 'sf-woi__leader-bloom');
      const core = svgEl(doc, 'path', 'sf-woi__leader-core');
      const anchor = svgEl(doc, 'polygon', 'sf-woi__leader-anchor');
      if (bloom && core && anchor) {
        bloom.setAttribute('d', 'M6 0 L6 9.6');
        core.setAttribute('d', 'M6 0 L6 9.6');
        anchor.setAttribute('points', '6,10 8,12 6,14 4,12');
        leaderEl.appendChild(bloom);
        leaderEl.appendChild(core);
        leaderEl.appendChild(anchor);
      } else {
        leaderEl = null;
      }
    }
  } catch (_) { leaderEl = null; }
  el.appendChild(nameEl);
  el.appendChild(metaEl);
  el.appendChild(barsEl);
  el.appendChild(hintEl);
  if (leaderEl) el.appendChild(leaderEl);
  return { el, nameEl, metaEl, hintEl, barsEl, leaderEl, fills };
}

/**
 * Shield / armor / hull fractions for a damageable body, or null when it carries no hull stat.
 * A layer the body never had (max 0) is reported as null so the tag draws only what exists.
 */
export function hoverTagVitals(entity) {
  if (!entity || !(Number(entity.hullMax) > 0)) return null;
  const frac = (cur, max) => (Number(max) > 0 ? Math.min(1, Math.max(0, (Number(cur) || 0) / Number(max))) : null);
  return {
    shield: frac(entity.shield, entity.shieldMax),
    armor: frac(entity.armorHp, entity.armorMax),
    hull: frac(entity.hull, entity.hullMax),
  };
}

/** Paint vitals into a tag made by createHoverTag. Returns true when the gauges are shown. */
export function paintHoverTagVitals(tag, entity) {
  if (!tag || !tag.barsEl) return false;
  const v = hoverTagVitals(entity);
  const show = !!v;
  if (tag.barsEl.hidden === show) tag.barsEl.hidden = !show;
  if (!show) return false;
  for (const layer of ['shield', 'armor', 'hull']) {
    const slot = tag.fills[layer];
    const f = v[layer];
    const none = f == null;
    if (slot.bar.hidden !== none) slot.bar.hidden = none;
    if (none) continue;
    if (slot.gauge) slot.gauge.set(f, { instant: true });
    else setStyle(slot.fill, 'transform', 'scaleX(' + f.toFixed(3) + ')');
  }
  return true;
}

// Percentages resolve against the current tag even as the range and vitals
// change. No per-frame layout read or stale measured size.
export function placeHoverTag(el, x, y, viewW, viewH, seat) {
  if (!el) return;
  const vw = Number.isFinite(viewW) && viewW > 0 ? viewW : 1024;
  const vh = Number.isFinite(viewH) && viewH > 0 ? viewH : 768;
  if (el.hidden) el.hidden = false;
  const maxW = Math.max(96, seat ? seat.w - 28 : vw - 24) + 'px';
  if (el.__woiMaxW !== maxW) {
    el.__woiMaxW = maxW;
    el.style.maxWidth = maxW;
  }
  // Keep the 14px leader inside the reserved box, pointing back to the pick.
  const point = !seat || seat.y + seat.h <= y ? 'down' : seat.y >= y ? 'up'
    : seat.x >= x ? 'left' : 'right';
  if (el.dataset && el.dataset.point !== point) el.dataset.point = point;
  let tf;
  if (point === 'down') {
    if (seat) {
      x = seat.x + seat.w / 2;
      y = seat.y + seat.h;
    }
    const halfW = 'max(8px,min(50%,' + ((vw - 24) / 2) + 'px))';
    tf = 'translate3d(clamp(calc(' + halfW + ' + 6px),' + x + 'px,calc(' + vw + 'px - ' + halfW + ' - 6px)),'
      + 'clamp(calc(100% + 18px),' + y + 'px,' + (vh - 8) + 'px),0) translate(-50%,calc(-100% - 14px))';
  } else if (point === 'up') {
    tf = `translate3d(${seat.x + seat.w / 2}px,${seat.y + 14}px,0) translateX(-50%)`;
  } else {
    const left = point === 'left';
    const px = left ? seat.x + 14 : seat.x + seat.w - 14;
    tf = `translate3d(${px}px,${seat.y + seat.h / 2}px,0) translate(${left ? 0 : -100}%,-50%)`;
  }
  if (el.__woiTf !== tf) {
    el.__woiTf = tf;
    el.style.transform = tf;
  }
}
