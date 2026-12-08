// The journal strip: one line of what you are doing now and the next step, in the same words on the
// concourse, Pause and the chart, so nobody has to remember. Recognition over recall.
//
// The words come from one function (objectiveLines, beside this file); the screens only place the strip. When the MissionView read model lands it replaces that one call
// and all three screens move together.
import { objectiveLines } from './objectiveLines.js';

const STYLE_ID = 'sf-journal-strip-style';
const CSS = `
.sf-journal-strip { display:block; margin:0; padding:0; font-size:14px; line-height:1.35; color:var(--dp-ink, #f2f0ea); min-width:0; overflow-wrap:anywhere; }
.sf-journal-strip__now { font-weight:650; color:var(--dp-hand-text, #ffd98c); }
.sf-journal-strip__next { color:var(--dp-ink-mute, rgb(242 240 234 / .72)); }
.sf-journal-strip__now::after { content:" \\00b7  "; color:var(--dp-ink-mute, rgb(242 240 234 / .5)); font-weight:400; }
.sf-journal-strip__now:empty::after, .sf-journal-strip__next:empty { display:none; }
/* a title-only strip (the hub's next-step guide carries the ask) ends on its title, no trailing dot */
.sf-journal-strip__now:last-child::after, .sf-journal-strip__now:has(+ .sf-journal-strip__next:empty)::after { content:none; }
/* the concourse sits it on a plate over the bay picture */
.sf-journal-strip[data-surface="concourse"] { padding:8px 14px; background:rgb(14 14 16 / .88); border:1px solid rgb(255 255 255 / .13); border-radius:8px; }
/* the chart gives it the header's own last row */
html body #sf-galaxymap .sf-journal-strip[data-surface="chart"] { grid-column:1 / -1; grid-row:3; align-self:start; margin:2px 0 0; }
`;

function ensureStyle() {
  if (typeof document === 'undefined' || !document.head || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function escapeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// "TRACKED · Recover the 47-A sample · 0% complete" -> "Tracked · Recover the 47-A sample · 0% complete"
function sentenceKind(objective) {
  const text = String(objective || '').trim();
  const m = /^([A-Z][A-Z0-9 ]*)(\s·\s.*)?$/.exec(text);
  if (!m) return text;
  const kind = m[1].charAt(0) + m[1].slice(1).toLowerCase();
  return kind + (m[2] || '');
}

function isDocked(state) {
  const ui = state && state.ui;
  if (!ui) return false;
  return ui.docked === true || (ui.docked == null && !!ui.dockedStationId);
}

/**
 * The strip's two phrases for a game state: { now, next } (plain strings, either may be empty).
 * A docked pilot is never told to dock: the shared "dock at a station, accept and track a job"
 * step reads from its second clause. While a surface's own next-step guide is showing
 * (`guideShowing`), that guide is the one ask and the strip keeps its title only.
 */
export function journalStripLines(state, known = null, { guideShowing = false } = {}) {
  let lines = known;
  if (!lines) { try { lines = objectiveLines(state); } catch (_) { lines = null; } }
  if (!lines) return { now: '', next: '' };
  let next = guideShowing ? '' : String(lines.next || '').replace(/^Next:\s*/i, 'Next: ').trim();
  if (next && isDocked(state)) next = next.replace(/^Next: dock at (?:a|the) station, /i, 'Next: ');
  return {
    now: sentenceKind(lines.objective),
    next,
  };
}

/** The strip as markup (the concourse renders its screen as a string). */
export function journalStripHtml(state, surface = '', options = {}) {
  const { now, next } = journalStripLines(state, null, options);
  return `<p class="sf-journal-strip" data-journal-strip data-surface="${escapeText(surface)}" role="status">`
    + `<span class="sf-journal-strip__now">${escapeText(now)}</span>`
    + `<span class="sf-journal-strip__next">${escapeText(next)}</span></p>`;
}

/** The strip as a live element (Pause and the chart). update(state) touches the DOM only when a word changed. */
export function createJournalStrip({ tag = 'p', surface = '' } = {}) {
  ensureStyle();
  const root = document.createElement(tag);
  root.className = 'sf-journal-strip';
  root.setAttribute('data-journal-strip', '');
  root.setAttribute('data-surface', surface);
  root.setAttribute('role', 'status');
  const nowEl = document.createElement('span');
  nowEl.className = 'sf-journal-strip__now';
  const nextEl = document.createElement('span');
  nextEl.className = 'sf-journal-strip__next';
  root.append(nowEl, nextEl);
  let lastNow;
  let lastNext;
  return {
    el: root,
    update(state, known = null, options = {}) {
      const { now, next } = journalStripLines(state, known, options);
      if (now !== lastNow) { lastNow = now; nowEl.textContent = now; }
      if (next !== lastNext) { lastNext = next; nextEl.textContent = next; }
    },
  };
}

/** Styles for the string form: the concourse calls this once when it mounts. */
export function ensureJournalStripStyle() { ensureStyle(); }
