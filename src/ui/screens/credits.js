// Credits — ORRERY reel (design/frontend/ORRERY.md §6 Meta: "Credits: Scroll Reveal over the Drift Field").
// Every section on one continuous reel that scrolls over a field of drifting light; each line rises out of
// the dark as the reel brings it up. The signature: scrolling turns the orrery. The emblem stands beside
// the reel with the sections as bodies on its orbit; the reel's scroll turns it, and the amber Hand
// catches the section being read. Picking a section on the ladder rolls the reel, which swings the
// orrery to it. A progress arc reads how far through the reel you are. Third-party notices PQ-033.00.
// The emblem is credits' own (src/ui/orrery/creditsLayouts.js — its body spacing follows the section
// count). Unique chrome: styles/credits.css, composed over by src/ui/orrery/settingsLayouts.js;
// hairline cards for reel sections / notices live in creditsLayouts.js (ui-polish-387).
// Data from scripts/write-credits.mjs.
import { nav } from '../screenNavigation.js';
import { PITCH_LINE, PITCH_UNDER } from '../../data/swarmSentence.js';
import { CREDITS } from '../../data/credits.js';
import { el, words, settle, cue } from '../kit/index.js';
import { injectDeckplate } from '../deckplate/index.js';
import { injectOrrerySettings, createDriftField, createReelProgress, revealReel, attachSpotlight } from '../orrery/settingsLayouts.js';
import { createCreditsOrrery, injectCreditsLayouts } from '../orrery/creditsLayouts.js';
import { reducedMotion } from '../orrery/motion.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

const CREDITS_SHEET_ID = 'of-credits-css';

function ensureCreditsStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CREDITS_SHEET_ID)) return;
  const head = document.head || document.documentElement;
  if (!head || typeof head.appendChild !== 'function') return;
  const link = document.createElement('link');
  link.id = CREDITS_SHEET_ID;
  link.rel = 'stylesheet';
  link.href = runtimeAssetUrl('styles/credits.css', import.meta.url);
  head.appendChild(link);
}

// The reel's heads and the emblem's bodies carry `label` in full; the ladder's rungs carry `tab`, a
// one-line word — the ladder condenses to fit its column, it never wraps a rung (ORRERY.md §3.4).
const SECTIONS = [
  { id: 'made', label: 'Made by', tab: 'Made by' },
  { id: 'type', label: 'Type', tab: 'Type' },
  { id: 'libraries', label: 'Libraries', tab: 'Libraries' },
  { id: 'assets', label: 'Assets', tab: 'Assets' },
  { id: 'fonts', label: 'Fonts and licences', tab: 'Fonts' },
  { id: 'notices', label: 'Third-party notices', tab: 'Notices' },
];

/** How far below the reel's top edge a section's head sits when it is the one being read. */
function readOffset(stage, reel) {
  const pad = reel && reel.firstElementChild ? (reel.firstElementChild.offsetTop || 0) : 0;
  return Math.max(0, Math.min(Math.round((stage.clientHeight || 0) * 0.09), pad));
}

/** Player copy for a credit line. Internal names stay out of the reel. */
export function creditsPlayerLine(text) {
  return String(text || '').replace(/\bMassline\b/g, 'Rope');
}

/**
 * Readable player names for the libraries the reel credits, keyed by the package name the data
 * carries. The package key stays in the data (the generator reads it from package.json); only
 * what the player reads changes. Rapier's bare host is kept off the reel: "Rapier physics" says
 * it, and "rapier.rs" reads as a file.
 */
const LIBRARY_DISPLAY = {
  '@dimforge/rapier3d-compat': { name: 'Rapier physics', role: 'physics engine', author: 'Dimforge', showHost: false },
  '@elemaudio/web-renderer': { name: 'Elementary Audio', role: 'audio renderer' },
  '@floating-ui/dom': { name: 'Floating UI', role: 'positioning for floating panels' },
  'electron-updater': { name: 'Electron Updater', role: 'app updates' },
  three: { name: 'Three.js', role: '3D rendering' },
  'three-mesh-bvh': { name: 'Three Mesh BVH', role: 'fast mesh raycasting' },
  'three.quarks': { name: 'Three Quarks', role: 'particle effects' },
};

/** Display name (and role) for a library row or a notice heading ("<package> <version>"). */
export function creditsLibraryDisplay(rawName) {
  const text = String(rawName || '').trim();
  const versioned = text.match(/^(.*?)\s+(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/);
  const hit = LIBRARY_DISPLAY[versioned ? versioned[1] : text];
  if (!hit) return { name: text, role: '', author: '', showHost: true };
  return {
    name: versioned ? `${hit.name} ${versioned[2]}` : hit.name,
    role: hit.role || '',
    author: hit.author || '',
    showHost: hit.showHost !== false,
  };
}

/** A homepage as a place, not a link: no protocol, no "www.", no trailing slash or #readme. */
export function creditsHost(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  const bare = raw.replace(/^git\+/i, '').replace(/\.git$/i, '').replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').replace(/#.*$/, '').replace(/\/+$/, '');
  const [host, ...path] = bare.split('/');
  return /^(github|gitlab)\.com$/i.test(host) && path.length >= 2 ? `${host}/${path[0]}/${path[1]}` : host;
}

/** Credit lines on the reel's rail: name, optional sub, quiet value. Each line reveals on its own. */
function staticRows(items, ariaLabel) {
  const list = el('ul', 'k-rows of-credits-rows');
  list.setAttribute('aria-label', ariaLabel);
  for (const item of items) {
    const row = el('li', 'k-row k-row--static fh-row orr-cr-line');
    const name = el('div');
    name.appendChild(el('span', 'k-row__name fh-emphasis', item.name));
    if (item.sub) name.appendChild(el('div', 'k-row__sub fh-fine', item.sub));
    row.appendChild(name);
    row.appendChild(el('span', 'k-row__num k-t-body k-62 fh-data', item.value || ''));
    list.appendChild(row);
  }
  return list;
}

/**
 * A licence: its name, its terms and its copyright line; the full text (still shipped whole) unfolds on a
 * word, so the reel reads as credits and not as a wall of legal capitals.
 */
function noticeBlock(notice) {
  const display = creditsLibraryDisplay(notice.name);
  const block = el('section', 'of-credits-notice fh-plate fh-plate--paper orr-cr-line');
  const head = el('h2', 'k-t-emph', display.name);
  block.appendChild(head);
  block.appendChild(el('p', 'k-caps fh-legend', `Licence: ${notice.license}`));
  const paragraphs = String(notice.text || '').split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const copyright = paragraphs.find((p) => /^copyright\b|\(c\)|©/i.test(p) && p.length < 240)
    || paragraphs.find((p) => p.length < 240 && !/^-+$/.test(p) && !/^[A-Z0-9 ,.'"()\-]+$/.test(p)
      && !String(notice.name || '').startsWith(p) && !/license$/i.test(p)) || '';
  const summary = copyright ? el('p', 'orr-cr-copy', copyright) : null;
  if (summary) block.appendChild(summary);
  const full = el('div', 'orr-cr-full');
  for (const text of paragraphs) full.appendChild(el('p', 'k-sentence k-measure fh-body', text));
  full.hidden = true;
  if (paragraphs.length) {
    const unfold = el('button', 'orr-cr-unfold', 'Read the licence');
    unfold.type = 'button';
    unfold.setAttribute('aria-expanded', 'false');
    const fullId = `orr-cr-full-${String(display.name || '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
    full.id = fullId;
    unfold.setAttribute('aria-controls', fullId);
    unfold.addEventListener('click', () => {
      const open = full.hidden;
      full.hidden = !open;
      if (summary) summary.hidden = open;
      unfold.setAttribute('aria-expanded', String(open));
      unfold.textContent = open ? 'Fold the licence' : 'Read the licence';
      cue(open ? 'open' : 'close');
    });
    block.append(unfold, full);
  }
  return block;
}

// The colophon is a miniature cover print. The cable and its tumbling
// freight stay legible at the size of a thumb on a landscape phone.
function coverPrint() {
  const print = el('div', 'orr-cr-print');
  print.setAttribute('aria-hidden', 'true');
  const shade = Array.from({length:10}, (_,i) => {
    const y = 6 + i * 3.6, half = Math.sqrt(43 * 43 - y * y);
    return `<path d="M${100-half} ${54+y}h${2*half}" stroke-width="${.75+i*.23}"/>`;
  }).join('');
  print.innerHTML = `<svg viewBox="0 0 184 134" fill="none" stroke="#0a1119" stroke-linejoin="round" stroke-width="2" focusable="false">
    <circle cx="100" cy="54" r="43" fill="#ffb83e"/>
    <circle cx="100" cy="54" r="48" stroke="#ffd98d" stroke-width=".7" stroke-dasharray="1 3"/>
    ${shade}
    <path d="M16 73Q55 86 101 67T177 19" stroke="#ecdfb9" stroke-width="1"/>
    <path d="m38 40 1 5 5 1-5 1-1 5-1-5-5-1 5-1zM168 70l2 5 4 1-4 1-2 5-1-5-4-1 4-1z" fill="#fff8cd" stroke="none"/>
    <g transform="rotate(-25 115 56)">
      <path d="M65 53 43 43h35v11L29 62l49-3v8L53 75h29" fill="#67cbe7" stroke-width="1"/>
      <path d="m66 50 25-15 18 1 11 8 34 4 14 11-31 6-26 14-5-3 2-10-41 7-6-9 5-5Z" fill="#eee5cb"/>
      <path d="m66 50 31-6 14 6-14 7-30 3zM78 68l16-7 40-4-18 8z" fill="#be3923"/>
      <path d="M66 50h13l-4 10H63ZM88 41l7-7h11l14 10-17 1zM95 69l19-4-7 12-17 3z" fill="#273745"/>
      <path d="m96 36 8 1 8 5H99z" fill="#99daee" stroke="none"/>
      <path d="m119 48 14 1m-17 3 23 1m4 4 17-1M76 64l9-1"/>
      <circle cx="98" cy="58" r="6" fill="#263545"/><circle cx="98" cy="58" r="2" fill="#ffca67" stroke="none"/>
    </g>
    <path d="M110 73q-13 39-64 33" stroke-width="4"/><path d="M110 73q-13 39-64 33" stroke="#ffd254" stroke-width="1.6"/>
    <g transform="rotate(18 37 103)">
      <path d="M15 90h34l9 10v13H24l-9-8Z" fill="#92604c"/>
      <path d="M15 90h34v15H15z" fill="#eac58e"/><path d="M19 93v9m5-9v9m5-9v9m5-9v9m6-9v9m6-9v9"/>
      <path d="m21 109 26-1m2-3 9 8"/>
    </g>
    <path d="m71 122 5-6 6 4-4 3zm63-32 2-4 5 4-6 4zM9 84l3-6 5 3-1 4z" fill="#b2d9e5"/>
  </svg>`;
  return print;
}

/** A section's head on the reel: its index and its name, which decrypts as it arrives. */
function sectionHead(index, label) {
  const head = el('h2', 'orr-cr-head orr-cr-line');
  head.appendChild(el('i', '', String(index).padStart(2, '0')));
  const word = el('b', '', label);
  if (word.dataset) word.dataset.text = label;
  head.appendChild(word);
  return head;
}

let refs = null;

export const creditsScreen = {
  id: 'credits',
  _section: 'made',

  mount(rootEl, ctx) {

    injectDeckplate();
    ensureCreditsStyles();
    injectOrrerySettings();
    injectCreditsLayouts();
    rootEl.innerHTML = '';
    rootEl.classList.remove('panel', 'sf-menu');
    rootEl.classList.add('k-screen', 'of-credits', 'orr-credits');
    rootEl.setAttribute('data-fh-register', 'poster');
    rootEl.setAttribute('aria-label', 'Credits');

    const title = el('header', 'k-title');
    title.appendChild(el('h1', 'k-display k-t-title fh-title', 'Credits'));
    title.appendChild(el('p', 'k-t-emph k-62 fh-body', 'Who made SpaceFace and what it is built on.'));
    rootEl.appendChild(title);

    const hang = el('nav', 'k-hang');
    const sectionWords = words(SECTIONS.map((s) => ({ label: s.tab, action: s.id, current: s.id === this._section })), {
      size: 'emph',
      ariaLabel: 'Credits sections',
      onPick: (action) => this._select(action),
    });
    // the section ladder and Back are the archive's own words (as on Codex and Mission Log), not first-hour key
    // plates: a legend key's bracket fill was the only focus sign and the credits ladder paints it out
    hang.appendChild(sectionWords);
    // how far through the reel: an arc of light under the ladder (decoration; the reel is the content)
    let progress = null;
    try { progress = createReelProgress(); } catch (e) { progress = null; }
    if (progress) hang.appendChild(progress.el);
    rootEl.appendChild(hang);

    const stage = el('section', 'k-stage k-stage--scroll fh-plate fh-plate--sunk');
    stage.setAttribute('aria-live', 'polite');
    // the reel scrolls by keyboard too: it takes focus after the section words
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', 'Credits reel');
    rootEl.appendChild(stage);

    const foot = el('footer', 'k-foot');
    const back = words([{ label: 'Back', action: 'back' }], {
      size: 'emph',
      ariaLabel: 'Credits actions',
      onPick: () => {
        nav(ctx, 'popScreen');
      },
    });
    back.querySelector('.k-word')?.classList.add('sf-back');
    foot.appendChild(back);
    rootEl.appendChild(foot);

    // behind everything: the drift field and the emblem (both aria-hidden, both stand down on a shim)
    let drift = null;
    try { drift = createDriftField(rootEl); } catch (e) { drift = null; }
    let orrery = null;
    try { orrery = createCreditsOrrery(document, SECTIONS); } catch (e) { orrery = null; }
    if (orrery && typeof rootEl.insertBefore === 'function') rootEl.insertBefore(orrery.el, rootEl.firstChild);
    if (drift && typeof rootEl.insertBefore === 'function') rootEl.insertBefore(drift.el, rootEl.firstChild);

    refs = { root: rootEl, title, hang, stage, foot, sectionWords, progress, drift, orrery, reveal: null, sections: {}, lock: null, lockTimer: 0, spot: null };
    try { refs.spot = attachSpotlight(rootEl); } catch (e) { refs.spot = null; }
    if (typeof stage.addEventListener === 'function') stage.addEventListener('scroll', () => this._spy(), { passive: true });
    this._render();
  },

  _mark(id) {
    if (!refs) return;
    for (const b of refs.sectionWords.querySelectorAll('.k-word')) {
      const on = b.dataset.action === id;
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
  },

  _select(id, { quiet = false } = {}) {
    if (!SECTIONS.some((s) => s.id === id)) return;
    this._section = id;
    this._mark(id);
    if (!quiet) cue('move');
    if (!refs) return;
    // roll the reel to the section; the ladder holds the pick while the reel travels
    const sec = refs.sections[id];
    const stage = refs.stage;
    if (sec && typeof stage.scrollTo === 'function') {
      const reel = sec.parentElement;
      const top = Math.max(0, (sec.offsetTop || 0) + ((reel && reel.offsetTop) || 0) - readOffset(stage, reel));
      refs.lock = id;
      clearTimeout(refs.lockTimer);
      refs.lockTimer = setTimeout(() => { if (refs) { refs.lock = null; this._spy(); } }, 900);
      try { stage.scrollTo({ top, behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { stage.scrollTop = top; }
    }
  },

  // the reel reports where it is: the progress arc, the drift field's parallax, and which section the
  // Hand should stand on
  _spy() {
    if (!refs) return;
    const stage = refs.stage;
    const top = stage.scrollTop || 0;
    const span = Math.max(1, (stage.scrollHeight || 0) - (stage.clientHeight || 0));
    if (refs.progress) refs.progress.set(top / span);
    if (refs.drift) refs.drift.setScroll(top);
    // the section whose head has reached the reel's reading line (where a pick scrolls it to) is the one read
    const firstSec = refs.sections[SECTIONS[0].id];
    const line = top + readOffset(stage, firstSec && firstSec.parentElement) + 1;
    const tops = SECTIONS.map((s) => {
      const sec = refs.sections[s.id];
      const reel = sec && sec.parentElement;
      return sec ? (sec.offsetTop || 0) + ((reel && reel.offsetTop) || 0) : 0;
    });
    // the reel's position in sections: whole at each section's head, fractional between them
    let pos = 0;
    for (let i = 0; i < tops.length; i += 1) {
      if (line < tops[i]) break;
      const next = i + 1 < tops.length ? tops[i + 1] : tops[i] + 1;
      pos = i + Math.min(1, (line - tops[i]) / Math.max(1, next - tops[i])) * (i + 1 < tops.length ? 1 : 0);
    }
    if (top >= span - 2) pos = SECTIONS.length - 1;
    if (refs.orrery) refs.orrery.setPosition(pos);
    if (refs.lock) return;
    let current = SECTIONS[Math.max(0, Math.min(SECTIONS.length - 1, Math.round(pos)))].id;
    if (top >= span - 2) current = SECTIONS[SECTIONS.length - 1].id;
    if (current !== this._section) { this._section = current; this._mark(current); }
  },

  _render() {
    if (!refs) return;
    const stage = refs.stage;
    if (refs.reveal) refs.reveal.dispose();
    stage.innerHTML = '';
    stage.scrollTop = 0;
    const c = CREDITS;
    const reel = el('div', 'orr-cr-reel');
    refs.sections = {};
    SECTIONS.forEach((s, i) => {
      const sec = el('section', 'orr-cr-sec');
      sec.setAttribute('data-credits-section', s.id);
      sec.setAttribute('aria-label', s.label);
      sec.appendChild(sectionHead(i + 1, s.label));
      switch (s.id) {
        case 'made': {
          const made = el('div', 'of-credits-made orr-cr-line');
          made.appendChild(el('h2', 'of-credits-name fh-hero', c.madeBy || 'SpaceFace'));
          if (c.version) made.appendChild(el('p', 'of-credits-ver fh-data', 'v' + c.version));
          sec.appendChild(coverPrint());
          sec.appendChild(made);
          sec.appendChild(el('p', 'k-sentence k-measure fh-body orr-cr-line',
            PITCH_LINE + ' ' + PITCH_UNDER));
          break;
        }
        case 'type':
          sec.appendChild(staticRows(c.type.map((t) => ({ name: t.name, sub: t.role, value: t.author })), 'Type'));
          break;
        case 'libraries':
          sec.appendChild(staticRows(c.libraries.map((l) => {
            const display = creditsLibraryDisplay(l.name);
            return {
              name: display.name,
              sub: [display.role, l.version, display.author || l.author, display.showHost ? creditsHost(l.homepage) : ''].filter(Boolean).join(' · '),
              value: l.license,
            };
          })), 'Libraries');
          break;
        case 'assets':
          sec.appendChild(staticRows((c.assets || []).map((a) => ({
            name: a.name, sub: [a.author, creditsPlayerLine(a.role), creditsHost(a.homepage)].filter(Boolean).join(' · '), value: a.license,
          })), 'Assets'));
          sec.appendChild(el('p', 'k-sentence k-measure fh-body orr-cr-line',
            'Every asset listed above is promoted from reference files under Creative Commons Zero (CC0); full notices ship beside each asset.'));
          break;
        case 'fonts':
          sec.appendChild(staticRows(c.type.map((t) => ({ name: t.name, sub: t.author, value: t.license })), 'Fonts and licences'));
          sec.appendChild(el('p', 'k-sentence k-measure fh-body orr-cr-line',
            'Every face is vendored under the SIL Open Font License 1.1; the full text is under Third-party notices.'));
          break;
        case 'notices':
          for (const notice of c.notices) sec.appendChild(noticeBlock(notice));
          break;
        default:
          break;
      }
      refs.sections[s.id] = sec;
      reel.appendChild(sec);
    });
    reel.appendChild(el('p', 'orr-cr-end orr-cr-line', 'End of the reel'));
    stage.appendChild(reel);
    try {
      const lines = typeof stage.querySelectorAll === 'function' ? stage.querySelectorAll('.orr-cr-line') : [];
      refs.reveal = revealReel(stage, lines);
    } catch (e) { refs.reveal = null; }
    this._spy();
    settle(stage, { from: 'left', state: 'credits-reel' });
  },

  onShow() {
    if (!refs) return;
    settle(refs.title, { from: 'left', state: 'credits-title' });
    settle(refs.hang, { from: 'left', delay: 60, state: 'credits-hang' });
    settle(refs.foot, { from: 'bottom', delay: 120, state: 'credits-foot' });
    refs.root.dataset.kReady = '1';
    try { if (refs.drift) refs.drift.start(); } catch (e) { /* the field is cosmetic */ }
    this._spy();
    const current = refs.sectionWords.querySelector('.k-word[aria-current="true"]') || refs.sectionWords.querySelector('.k-word');
    if (current) try { current.focus(); } catch (e) {}
    cue('open');
  },

  onHide() {
    cue('close');
    try { if (refs && refs.drift) refs.drift.stop(); } catch (e) { /* cosmetic */ }
  },
  refresh() {},
  dispose() {
    if (refs) {
      clearTimeout(refs.lockTimer);
      try { if (refs.drift) refs.drift.dispose(); } catch (e) { /* cosmetic */ }
      try { if (refs.reveal) refs.reveal.dispose(); } catch (e) { /* cosmetic */ }
      try { if (refs.spot) refs.spot.dispose(); } catch (e) { /* cosmetic */ }
      try { if (refs.orrery) refs.orrery.dispose(); } catch (e) { /* cosmetic */ }
    }
    refs = null;
  },
};
