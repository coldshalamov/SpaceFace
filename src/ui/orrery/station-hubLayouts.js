// The station's front page: the one stylesheet that dresses it, on a desktop, in a small window and on a phone.
//
// The painted station is the page. Over its sky stand the station's name, your purse and the one thing to do next;
// at its foot the ship's services and the doors, each a look into its own room.
//
// Every front-page rule is written here and nowhere else, and every one weighs the same: the scope below plus a
// :where(), so a later rule wins over an earlier one. The !important left here each answer an !important of the
// house's one lit key or of the shared stencil words. The shell around the page (its veil, its foot, Undock) is
// stationStandard.js's and stationPlaceLayouts.js's.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { fitUnits } from './houseParts.js';
import { placeUrl } from '../placeBackdrop.js';

const STYLE_ID = 'sf-orrery-station-hub';
const H = '#screens #sx-panel .sx-concourse';
const P = `:where(html[data-sf-mobile="1"]) ${H}`;
const D = `:where(html:not([data-sf-mobile="1"])) ${H}`;
const ARRIVING = `:where(html:not(.sf-reduce-motion) .sf-screen--arriving) ${H}`;

// each door is a look into its own room
const ROOMS = [['contracts', 'dispatch-hall', '28% 12%'], ['market', 'trade-floor', '50% 6%'], ['shipworks', 'dry-dock', '22% 12%'], ['bar', 'bar-room', '30% 14%'], ['industry', 'works-floor', '50% 30%']]
  .map(([door, room, at]) => `${H} :where(.sx-cc-door[data-cc-door="${door}"]) { --room:url("${placeUrl(room)}"); --room-at:${at}; }`).join('\n');

const buildStyles = () => fitUnits(`
${H} {
  --hb-ink:#f6f1e4; --hb-dim:rgb(243 234 214 / .84); --hb-lamp:#f7b83d; --hb-dark:#110f0a; --hb-plate:rgb(8 10 13 / .88);
  --hb-read:var(--dp-face-read, "Instrument Sans"), sans-serif;
  box-sizing:border-box; display:flex; flex-direction:column; gap:0; height:100%; min-height:0; padding:clamp(16px, 3.4vh, 40px) 0 0;
  font-family:var(--hb-read); font-variant-numeric:tabular-nums; color:var(--hb-ink);
}
${H} :where(p, h1) { margin:0; }
${H} :where(.sf-entity-link) { padding:0; font:inherit; letter-spacing:inherit; text-transform:inherit; text-decoration:none; color:inherit; }
${H} :where(.sf-entity-link:is(:hover, :focus-visible)) { color:#fff; }

/* ==== where you are, and what you have ==== */
${H} :where(.sx-cc__hero) { flex:none; display:flex; align-items:flex-start; justify-content:space-between; gap:14px 28px; }
${H} :where(.sx-cc__identity) { flex:1 1 auto; min-width:0; }
${H} :where(.sx-cc__eyebrow) { font:400 clamp(15px, 1.2vw, 20px)/1.1 var(--dp-face-stencil); text-transform:uppercase !important; color:var(--hb-lamp); }
${H} :where(.sx-cc__name) {
  margin:6px 0 clamp(8px, 1.5vh, 16px); font:400 clamp(40px, 6.6vw, 118px)/.88 var(--dp-face-stencil) !important; letter-spacing:-.01em !important;
  text-transform:uppercase !important; text-shadow:0 2px 26px rgb(4 6 9 / .7) !important; color:var(--hb-ink); transform-origin:left center;
}
${H} :where(.sx-cc__note) { max-width:52ch; font:500 clamp(16px, 1.25vw, 20px)/1.45 var(--hb-read); color:rgb(243 234 214 / .9); }
${H} :where(.sx-cc__purse) { flex:none; display:flex; flex-direction:column; align-items:flex-end; gap:8px; }
${H} :where(.sx-cc__credits) { display:flex; align-items:baseline; gap:12px; }
${H} :where(.sx-cc__credits-k) { font:600 15px/1 var(--hb-read); color:var(--hb-dim); }
${H} :where(.sx-cc__credits-v) { font:400 clamp(28px, 2.7vw, 46px)/1.12 var(--dp-face-stencil); color:var(--hb-lamp); }
${H} :where(.sx-cc__vitals) { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:4px 16px; font:500 15px/1.3 var(--hb-read); color:var(--hb-dim); }
${H} :where(.sx-cc__vital) { white-space:nowrap; }
${H} :where(.sx-cc__vital b) { font-weight:700; color:#fff; }
${H} :where(.sx-cc__vital.is-warn b) { color:var(--hb-lamp); }

/* ==== what you are doing, and the one next step ==== */
${H} :where(.sf-journal-strip) { flex:none; margin:clamp(12px, 2vh, 22px) 0 0; padding:0; background:none; border:0; font:700 16px/1.35 var(--hb-read); }
${H} :where(.sf-journal-strip > *) { color:var(--hb-lamp); }
${H} :where(.sx-cc__news) {
  flex:none; box-sizing:border-box; display:flex; align-items:center; gap:18px; width:fit-content; max-width:min(100%, 860px); min-height:48px;
  margin-top:clamp(10px, 1.6vh, 18px); padding:10px 12px 10px 18px; background:var(--hb-plate); border:0; border-left:6px solid var(--hb-lamp);
}
${H} :where(.sx-cc__news[data-priority="urgent"]) { border-left-color:var(--dp-danger-hot, #ff8a70); }
${H} :where(.sx-cc__news-tag) { display:none; }
${H} :where(.sx-cc__news-text) { flex:1 1 auto; min-width:0; font:500 16px/1.35 var(--hb-read); color:var(--hb-dim); }
${H} :where(.sx-cc__news-text strong) { font-weight:700; color:var(--hb-ink); }
${H} :where(.sx-cc__news > button) { flex:none; white-space:nowrap; }
${H} :where(.sx-cc__news-go, .sx-cc__teach-x) { min-height:40px; padding:0 14px; background:none; border:0; border-radius:0; font:600 15px/1 var(--hb-read); letter-spacing:0; text-transform:none; color:var(--hb-dim); cursor:pointer; }
${H} :where(.sx-cc__news-go) { border:2px solid var(--hb-lamp); color:var(--hb-ink); }
${H} :where(:is(.sx-cc__news-go, .sx-cc__teach-x):is(:hover, :focus-visible)) { color:#fff; }

/* the station's own picture has the middle */
${H} :where(.sx-cc__spacer) { flex:1 1 0; min-height:clamp(10px, 1.9vh, 20px); }
${H} :where(.sx-cc__lower) { flex:none; display:flex; flex-direction:column; gap:clamp(12px, 1.9vh, 20px); }

/* ==== the ship's services ==== */
${H} :where(.sx-cc__service) { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
${H} :where(.sx-cc-svc__top) { display:flex; flex-wrap:wrap; align-items:center; gap:10px 16px; }
${H} :where(.sx-cc-svc__top:empty) { display:none; }
${H} :where(.sx-cc-svc__items) { display:flex; flex-wrap:wrap; gap:10px; }
${H} :where(.sx-cc-svc__item) {
  display:flex; align-items:center; gap:10px; min-height:42px; padding:0 16px; background:var(--hb-plate); border:2px solid rgb(243 234 214 / .3); border-radius:0;
  font:650 16px/1.2 var(--hb-read); letter-spacing:0; text-transform:none; text-align:left; white-space:nowrap; color:#f3ead6; cursor:pointer;
}
${H} :where(.sx-cc-svc__item-price) { font-weight:500; opacity:.86; }
${H} :where(.sx-cc-svc__item.is-needed) { border-color:var(--hb-lamp); }
${H} :where(.sx-cc-svc__item.is-done, .sx-cc-svc__item.is-blocked) { color:var(--hb-dim); cursor:default; }
${H} :where(.sx-cc-svc__item.is-blocked) { border-style:dashed; }
${H} :where(.sx-cc-svc__item:not([aria-disabled="true"]):is(:hover, :focus-visible)) { background:#f3ead6; color:var(--hb-dark); }
${H} :where(.sx-cc-svc__primary) {
  display:inline-flex; align-items:center; min-height:42px; padding:0 20px; border-radius:2px; font:700 16px/1.2 var(--hb-read); letter-spacing:0;
  text-transform:none; white-space:nowrap; cursor:pointer;
}
${H} :where(.sx-cc-svc__status) { font:500 15px/1.3 var(--hb-read); text-shadow:0 1px 10px rgb(4 6 9 / .9); color:var(--hb-dim); }
${H} :where(.sx-cc-svc__note) { flex:1 1 100%; font:600 15px/1.35 var(--hb-read); text-shadow:0 1px 10px rgb(4 6 9 / .9); color:var(--hb-ink); }
${H} :where(.sx-cc-svc__note.is-warn) { color:var(--hb-lamp); }

/* Keep the purse legible across ports with a bright docking approach. */
${H} :where(.sx-cc__hero) { background:linear-gradient(90deg,#05090fd9,transparent 67%,#05090fde); }
${H} :where(.sx-cc__purse) { text-shadow:0 1px 3px #000; }
/* ==== the doors ==== */
${ROOMS}
${H} :where(.sx-cc__doors) { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:clamp(10px, 1.1vw, 20px); }
${H} :where(.sx-cc-door) {
  position:relative; isolation:isolate; overflow:hidden; box-sizing:border-box; display:flex; flex-direction:column; justify-content:flex-end; gap:6px;
  min-width:0; min-height:clamp(150px, 24.5vh, 270px); padding:14px 18px 16px; background:#0b0e12; border:0; border-radius:0; box-shadow:0 18px 36px rgb(0 0 0 / .5);
  letter-spacing:0; text-align:left; text-transform:none; color:var(--hb-ink); cursor:pointer;
}
${H} :where(.sx-cc-door)::before { content:""; position:absolute; inset:0; z-index:-2; background:var(--room, none) var(--room-at, 50% 30%) / cover no-repeat; }
${H} :where(.sx-cc-door)::after {
  content:""; position:absolute; inset:0; z-index:-1; background:linear-gradient(180deg, #06080b17, #06080b80 40%, #06080bf5 97%);
  box-shadow:inset 0 0 0 0 var(--hb-lamp); transition:box-shadow 160ms ease-out;
}
${H} :where(.sx-cc-door:not([data-sx-quiet-focus]):is(:hover, :focus-visible))::after { box-shadow:inset 0 -4px 0 var(--hb-lamp),inset 0 0 0 1px #ffc46199; }
${H} :where(.sx-cc-door:focus-visible:not([data-sx-quiet-focus])) { outline:4px solid #fff; outline-offset:-4px; }
${H} :where(.sx-cc-door[data-sx-quiet-focus]:focus) { outline:none; }
${H} :where(.sx-cc-door__head) { display:flex; align-items:center; gap:12px; min-width:0; }
${H} :where(.sx-cc-door__key) {
  flex:none; display:grid; place-items:center; box-sizing:border-box; min-width:30px; height:30px; padding:0 4px; background:rgb(8 10 13 / .7) !important;
  border:2px solid rgb(243 234 214 / .5) !important; border-radius:0 !important; box-shadow:none !important; font:600 15px/1 var(--hb-read) !important; color:var(--hb-ink) !important;
}
${H} :where(.sx-cc-door__title) { flex:1 1 auto; display:flex; min-width:0; font:400 clamp(25px, 2.3vw, 40px)/1 var(--dp-face-stencil); text-transform:uppercase; color:var(--hb-ink); transform-origin:left center; }
${H} :where(.sx-cc-door__title svg) { display:none; }
${H} :where(.sx-cc-door__badge) { flex:none; display:grid; place-items:center; min-width:28px; height:28px; padding:0 6px; box-sizing:border-box; background:var(--hb-lamp); font:800 15px/1 var(--hb-read); color:var(--hb-dark); }
${H} :where(.sx-cc-door__badge.is-urgent) { background:var(--dp-danger-hot, #ff8a70); }
${H} :where(.sx-cc-door__summary) { min-height:2.7em; font:500 15px/1.35 var(--hb-read); color:rgb(243 234 214 / .9); }

/* a door answers the hand: its room comes nearer, its number tips, its word is pressed */
:where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door)::before { transition:scale 700ms cubic-bezier(.16, .8, .3, 1); }
:where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door:is(:hover, :focus-visible))::before { scale:1.08; }
:where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door__key, .sx-cc-door__title) { transition:rotate 155ms ease-out, scale 155ms ease-out; }
:where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door:is(:hover, :focus-visible) .sx-cc-door__key) { rotate:-7deg; scale:1.12; }
:where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door:active .sx-cc-door__title) { scale:.95 .86; }

/* ==== arrival: the name lands, then the doors come up one after another ==== */
@keyframes sf-door-up { from { translate:0 60px; opacity:0; } to { translate:0 0; } }
@keyframes sf-door-name { from { translate:-34px 0; opacity:0; } to { translate:0 0; } }
${ARRIVING} :where(.sx-cc-door) { animation:sf-door-up 420ms cubic-bezier(.2, .9, .3, 1) 120ms backwards; }
${ARRIVING} :where(.sx-cc-door:nth-child(2)) { animation-delay:180ms; }
${ARRIVING} :where(.sx-cc-door:nth-child(3)) { animation-delay:240ms; }
${ARRIVING} :where(.sx-cc-door:nth-child(n+4)) { animation-delay:300ms; }
${ARRIVING} :where(.sx-cc__name) { animation:sf-door-name 380ms cubic-bezier(.2, 1.3, .4, 1) 80ms backwards; }

/* ==== a small or a short window: the doors keep one row while they can ==== */
@media (max-width:1099px), (max-height:639px) {
  ${D} { padding-top:12px; overflow:hidden auto; scrollbar-width:none; }
  ${D} :where(.sx-cc__name) { font-size:clamp(34px, 5.4vw, 60px) !important; }
  ${D} :where(.sx-cc__doors) { grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); }
  ${D} :where(.sx-cc-door) { min-height:clamp(104px, 22vh, 170px); padding:10px 14px 12px; }
  ${D} :where(.sx-cc-door__title) { font-size:23px; }
}
@media (max-height:639px) {
  ${D} :where(.sx-cc__note) { display:none; }
  ${D} :where(.sf-journal-strip, .sx-cc__news) { margin-top:8px; }
}
/* hardly taller than a hand: the doors stand above the services, and the Jobs door already says what is tracked */
@media (min-width:761px) and (max-height:540px) {
  ${D} :where(.sf-journal-strip) { display:none; }
  ${D} :where(.sx-cc__lower) { flex-direction:column-reverse; }
  ${D} :where(.sx-cc-door) { min-height:96px; }
  ${D} :where(.sx-cc-door__title) { font-size:20px; }
  ${D} :where(.sx-cc-door__summary) { display:-webkit-box; min-height:0; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
}
@media (max-width:700px) {
  ${D} :where(.sx-cc__hero) { flex-wrap:wrap; }
  ${D} :where(.sx-cc__purse) { align-items:flex-start; }
  ${D} :where(.sx-cc__news) { flex-wrap:wrap; }
  ${D} :where(.sx-cc__news-text) { flex-basis:100%; }
}

@media (max-height:570px) {
  ${H} :where(.sx-cc-door)::after {
    background:linear-gradient(110deg,#05101dd9,#07101a70),linear-gradient(0deg,#06080bec,transparent);
    box-shadow:inset 0 2px #c6ebff4d;
  }
  ${H} :where(.sx-cc-door__head) { min-height:28px; }
  ${H} :where(.sx-cc-door__summary) { font-size:14px; color:#fff9ec; min-height:2.7em; }
}
@media (forced-colors:none) {
  ${H} :where(.sx-cc-svc__item) { font-variant-numeric:tabular-nums; }
  ${H} :where(.sx-cc-svc__item:focus-visible) { outline-offset:-3px; }
  ${H} :where(:is(.sx-cc-svc__item,.sx-cc-door):not(:disabled,[aria-disabled=true]):active) { filter:brightness(.86); }
}
@media (hover:hover) and (forced-colors:none) {
  ${H} :where(.sx-cc-svc__item:not(:disabled,[aria-disabled=true]):hover) {
    border-color:#ffd788; box-shadow:inset 0 -2px #ffd788;
  }
}
@media (hover:hover) and (prefers-reduced-motion:no-preference) {
  :where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door__head) { transition:translate 160ms ease-out; }
  :where(html:not(.sf-reduce-motion)) ${H} :where(.sx-cc-door:is(:hover,:focus-visible) .sx-cc-door__head) { translate:3px 0; }
}
/* ==== a phone: the name and the purse share the top line, the next step is under them, the doors are the page ==== */
${P} { padding:4px 0 0; overflow:hidden auto; scrollbar-width:none; }
${P} :where(.sx-cc__hero) { gap:4px 20px; }
${P} :where(.sx-cc__eyebrow) { font-size:14px; }
${P} :where(.sx-cc__name) { margin:4px 0 0; font-size:clamp(28px, 4.4vw, 40px) !important; }
${P} :where(.sx-cc__note) { display:none; }
${P} :where(.sx-cc__purse) { gap:5px; }
${P} :where(.sx-cc__credits-v) { font-size:24px; }
${P} :where(.sf-journal-strip) { margin-top:8px; font-size:15px; }
${P} :where(.sx-cc__news) { gap:10px; max-width:100%; margin-top:8px; padding:6px 8px 6px 12px; border-left-width:4px; }
${P} :where(.sx-cc__news-text) { font-size:15px; }
${P} :where(.sx-cc__news > button) { min-height:44px; }
${P} :where(.sx-cc__news > button.orr-lampkey) { padding-inline:22px 14px; }
${P} :where(.sx-cc__spacer) { min-height:8px; }
${P} :where(.sx-cc__lower) { gap:8px; }
${P} :where(.sx-cc-svc__items) { gap:8px; }
${P} :where(.sx-cc-svc__item, .sx-cc-svc__primary) { min-height:44px; padding:0 13px; font-size:15px; }
${P} :where(.sx-cc__news .sx-cc-svc__primary) { padding-inline:23px 13px; }
${P} :where(.sx-cc__doors) { grid-template-columns:repeat(2, minmax(0, 1fr)); grid-auto-rows:minmax(112px, auto); gap:8px; }
${P} :where(.sx-cc-door) { padding:10px 12px; gap:4px; }
${P} :where(.sx-cc-door__key) { display:none; }
${P} :where(.sx-cc-door__title) { font-size:22px; }
${P} :where(.sx-cc-door__summary) { min-height:0; font-size:14px; }
@media (orientation:portrait) {
  ${P} :where(.sx-cc__hero, .sx-cc__news) { flex-wrap:wrap; }
  ${P} :where(.sx-cc__identity, .sx-cc__news-text) { flex-basis:100%; }
  ${P} :where(.sx-cc__purse) { flex:1 1 100%; flex-direction:row; flex-wrap:wrap; align-items:baseline; justify-content:space-between; }
}
/* on its side the doors stand in one row, first under the thumb; the services follow them */
@media (orientation:landscape) and (max-height:540px) {
  ${P} :where(.sf-journal-strip) { display:none; }
  ${P} :where(.sx-cc__lower) { flex-direction:column-reverse; }
  ${P} :where(.sx-cc__news) { gap:12px; margin-top:5px; padding-block:4px; }
  ${P} :where(.sx-cc__news > button.orr-lampkey) { padding-inline:24px 14px !important; }
  ${P} :where(.sx-cc__news-text) { font-size:14px; }
  ${P} :where(.sx-cc__name) { line-height:1.03; }
  /* Keep both destinations usable. Padding around two stacked inline
     links used to put the station hit box on top of its authority. */
  ${P} :where(.sx-cc__identity:has(.sx-cc__eyebrow .sf-entity-link)) {
    display:grid; grid-template-columns:1fr 1fr; align-items:center; column-gap:10px;
  }
  ${P} :where(.sx-cc__identity:has(.sx-cc__eyebrow .sf-entity-link) .sx-cc__name) {
    grid-area:1 / 1; margin:0; font-size:clamp(20px,3.25vw,32px); line-height:1; text-wrap:balance;
  }
  ${P} :where(.sx-cc__eyebrow:has(.sf-entity-link)) {
    grid-area:1 / 2; font-size:13px; line-height:1.14; text-wrap:balance;
  }
  ${P} :where(.sx-cc__identity:has(.sx-cc__eyebrow .sf-entity-link) .sf-entity-link) {
    /* Each has a real 44px box. Cancel the workbench's negative margins. */
    --sx-hit-grow:0px !important;
    display:inline-flex; align-items:center; min-height:44px; box-sizing:border-box;
    margin:0; padding:0; white-space:normal; text-align:left;
  }
  ${P} :where(.sx-cc__eyebrow:has(.sf-entity-link) .sx-cc__sep) { display:none; }
  ${P} :where(.sx-cc__identity .sx-cc__eyebrow .sf-entity-link) {
    display:flex; color:#f0e5cb; text-wrap:balance;
  }
  ${P} :where(.sx-cc__spacer) { min-height:6px; }
  ${P} :where(.sx-cc-door) { padding:8px 10px; }
  ${P} :where(.sx-cc__hero) { background:linear-gradient(90deg,#080d11d9,transparent 66%,#080d11c9); }

  ${P} :where(.sx-cc__doors) { grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); grid-auto-rows:minmax(92px, auto); }
  ${P} :where(.sx-cc-door__title) { font-size:20px; }
  ${P} :where(.sx-cc-door__summary) { min-height:2.7em; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
}
@media (forced-colors:active) { ${H} :where(.sx-cc__name) { text-shadow:none !important; } }
`);

export function injectOrreryStationHub(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
