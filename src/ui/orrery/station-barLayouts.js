// The station's People tab: the one stylesheet that dresses it, on a desktop, in a small window and on a phone.
//
// The person fills the stage and looks at you. Their name and what they say come first, what you can say back
// stands at the foot, and the guest list, the leads and the house that runs the bar hang on one plate beside them.
//
// Every People rule is written here and nowhere else, and every one weighs the same: the scope below plus a
// :where(), so a later rule wins over an earlier one and nothing is repeated or forced.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { fitUnits } from './houseParts.js';

const STYLE_ID = 'sf-orrery-station-bar';
const B = '#screens #sx-panel .k-panel.sx-bar';
// a touch phone scrolls the whole tab in the shell's own body
const P = `:where(html[data-sf-mobile="1"]) ${B}`;
const D = `:where(html:not([data-sf-mobile="1"])) ${B}`;
const PHONE = '@media (max-width:960px), (max-height:540px) and (pointer:coarse)';
const LIT = ':is(.is-active, [aria-selected="true"])';

const buildStyles = () => fitUnits(`
${B} {
  --br-plate:rgb(8 10 13 / .9); --br-ink:var(--dp-flat-ink, #f2f0ea); --br-dim:rgb(242 240 234 / .74); --br-rule:rgb(242 240 234 / .16);
  --br-lamp:var(--dp-lamp, #f2b950); --br-dark:#16110a; --br-read:var(--dp-face-read, "Instrument Sans"), sans-serif;
  --br-pad:clamp(16px, 1.7vw, 32px); --br-face:46%;
  display:grid; grid-template-columns:clamp(300px, 28vw, 500px) minmax(0, 1fr); grid-template-rows:minmax(0, 1fr); grid-template-areas:none;
  gap:clamp(12px, 1.4vw, 26px); height:100%; min-height:0; padding:0; background:none; font-family:var(--br-read); color:var(--br-ink);
}
${B} :where(.k-caps) {
  margin:0; min-height:1.2em; /* its line stands while its letters arrive */ font:400 15px/1.2 var(--dp-face-stencil); font-variation-settings:normal; letter-spacing:.01em; text-transform:uppercase; color:var(--br-lamp);
}
${B} :where(.k-sentence) { margin:0; max-width:none; font:500 15px/1.45 var(--br-read); letter-spacing:0; color:var(--br-dim); }
${B} :where(ul) { list-style:none; margin:0; padding:0; }
/* the kit draws a short line under a hovered or focused word; every word here is a plate or a boxed key */
${B} :where(.k-word)::after { content:none; }
${B} :where(.sf-entity-link) { font:inherit; color:inherit; text-decoration:none; }
${B} :where(.sf-entity-link:hover) { text-decoration:underline; text-underline-offset:3px; }

/* ==== the guest list, the leads and the house, on one plate ==== */
${B} :where(.sx-bar__hang) {
  grid-area:auto; align-self:start; display:flex; flex-direction:column; gap:clamp(12px, 2.2vh, 26px); box-sizing:border-box; min-width:0; min-height:0; max-height:100%;
  overflow:hidden auto; padding:clamp(12px, 2.2vh, 22px) 0; background:var(--br-plate); border:0; box-shadow:0 18px 40px rgb(0 0 0 / .45); scrollbar-width:thin;
}
${B} :where(.sx-bar__hang > *) { flex:none; margin:0; padding:0; background:none; border:0; box-shadow:none; }
${B} :where(.sx-bar__rail > .k-caps, .sx-bar__leads > .k-caps, .sx-bar__leads > .k-sentence, .sx-bar__desk) { margin:0 var(--br-pad); }
${B} :where(.sx-bar__rows) { display:block; margin:clamp(7px, 1.3vh, 13px) 0 0; }
${B} :where(.sx-bar__rows > li) { display:block; margin:0; padding:0; }
${B} :where(.sx-bar-row) {
  position:relative; display:flex; flex-wrap:wrap; align-items:baseline; gap:0 9px; box-sizing:border-box; width:100%; min-height:0; margin:0; padding:clamp(7px, 1.2vh, 13px) var(--br-pad);
  text-align:left; cursor:pointer; background:none; border:0; border-top:1px solid var(--br-rule); border-radius:0; box-shadow:none;
  font:650 clamp(16px, 1.25vw, 19px)/1.3 var(--br-read); letter-spacing:0; text-transform:none; white-space:normal; color:var(--br-ink);
}
${B} :where(.sx-bar-row__name) { min-width:0; overflow-wrap:anywhere; }
${B} :where(.sx-bar-row__role) { margin:0 0 0 auto; font:500 14px/1.3 var(--br-read); letter-spacing:0; text-transform:none; color:var(--br-dim); }
${B} :where(.sx-bar-row:is(:hover, :focus-visible)) { background:rgb(242 240 234 / .1); }
/* the person you are with is lit, and so is everything printed on the row */
${B} :where(.sx-bar-row${LIT}) { background:var(--br-lamp); border-top-color:transparent; }
${B} :where(.sx-bar-row${LIT}, .sx-bar-row${LIT} *) { color:var(--br-dark); }
${B} :where(li:has(> .sx-bar-row${LIT}) + li > .sx-bar-row) { border-top-color:transparent; }
/* the frame is drawn inside the row; the shared ring outside it would be cut off at the plate's sides */
${B} :where(.sx-bar-row:focus-visible) { box-shadow:inset 0 0 0 3px #fff6dc; outline:2px solid transparent !important; }
${B} :where(.sx-bar-row${LIT}:focus-visible) { box-shadow:inset 0 0 0 3px #fff6dc, inset 0 0 0 6px var(--br-dark); }
/* what they make of you: an empty ring, half full, full, or a bar for bad blood */
${B} :where([data-so-motion="on"] .sx-bar-row__mark) { transition:scale 155ms ease-out, rotate 175ms ease-out; }
${B} :where([data-so-motion="on"] .sx-bar-row:is(:hover,:focus-visible) .sx-bar-row__mark) { scale:1.28; rotate:45deg; }
${B} :where(.sx-bar-row__mark) { align-self:center; flex:none; box-sizing:border-box; width:11px; height:11px; border:2px solid currentColor; border-radius:50%; }
${B} :where(.sx-bar-row__mark[data-mark="remembered"]) { background:linear-gradient(90deg, currentColor 50%, transparent 50%); }
${B} :where(.sx-bar-row__mark[data-mark="established"]) { background:currentColor; }
${B} :where(.sx-bar-row__mark[data-mark="strained"]) { height:3px; border:0; border-radius:0; background:var(--dp-danger, #ff5038); }

/* leads: what it is, what it pays, and the key that takes you to it */
${B} :where(.sx-bar__leads) { display:grid; grid-template-columns:minmax(0, 1fr) max-content; align-items:center; gap:clamp(7px, 1.3vh, 13px) 12px; }
${B} :where(.sx-bar__leads > *) { grid-column:1 / -1; }
${B} :where(.sx-bar__leads > .k-caps) { grid-area:1 / 1; margin-right:0; white-space:nowrap; }
${B} :where(.sx-bar__foot) { grid-area:1 / 2; display:flex; gap:7px; margin:0 var(--br-pad) 0 0; }
${B} :where(.sx-lead__rows) { display:block; }
${B} :where(.sx-lead) {
  display:grid; grid-template-columns:minmax(0, 1fr) max-content; align-items:center; gap:0 12px; min-height:0; margin:0; padding:clamp(5px, .9vh, 10px) var(--br-pad);
  background:none; border:0; border-top:1px solid var(--br-rule); box-shadow:none;
}
${B} :where(.sx-lead__body) { display:flex; align-items:center; justify-content:space-between; gap:12px; min-width:0; }
${B} :where(.sx-lead__t) { min-width:0; font:600 15px/1.25 var(--br-read); letter-spacing:0; color:var(--br-ink); white-space:normal; overflow-wrap:anywhere; overflow:visible; text-overflow:clip; max-height:none; }
${B} :where(.sx-lead__s) { flex:none; font:400 15px/1.1 var(--dp-face-stencil); letter-spacing:0; color:var(--br-lamp); white-space:nowrap; font-variant-numeric:tabular-nums; }
${B} :where(.sx-bar__intel) { display:none; }
/* the house that runs the place */
${B} :where(.sx-bar__desk) { order:9; display:grid; grid-template-columns:minmax(0, 1fr) max-content; align-items:center; gap:5px 14px; margin-top:clamp(4px, 1vh, 14px); }
${B} :where(.sx-bar__desk > :is(.k-caps, .k-row__sub)) { grid-column:1 / -1; margin:0; }
${B} :where(.sx-bar__desk > .k-row__sub) { font:500 14px/1.4 var(--br-read); color:var(--br-dim); }

/* a small key */
${B} :where(.sx-lead__go, .sx-bar__foot .k-word, .sx-bar-offer__chart) {
  display:inline-flex; align-items:center; justify-content:center; gap:6px; box-sizing:border-box; min-height:32px; margin:0; padding:0 11px; background:none;
  border:2px solid rgb(242 240 234 / .4); border-radius:0; box-shadow:none; font:700 14px/1 var(--br-read); letter-spacing:0; text-transform:none; white-space:nowrap; color:var(--br-ink); cursor:pointer;
}
${B} :where(.sx-lead__go:is(:hover, :focus-visible), .sx-bar__foot .k-word:is(:hover, :focus-visible), .sx-bar-offer__chart:is(:hover, :focus-visible)) { background:var(--br-ink); border-color:var(--br-ink); color:var(--br-dark); }
${B} :where(.sx-lead__go:disabled) { border-color:rgb(242 240 234 / .2); background:none; color:rgb(242 240 234 / .5); cursor:not-allowed; }
${B} :where(.sx-bar__log-n) { font:inherit; color:inherit; }
${B} :where(.orr-extent) { display:none; }

/* ==== the person ==== */
${B} :where(.sx-bar__stage) { grid-area:auto; position:relative; min-width:0; min-height:0; overflow:hidden; padding:0; background:none; border:0; box-shadow:none; }
${B} :where(.sx-talk) {
  position:relative; box-sizing:border-box; display:flex; flex-direction:column; gap:clamp(8px, 1.6vh, 18px); height:100%; min-height:0; overflow:hidden auto; scrollbar-width:thin;
  padding:clamp(14px, 2.6vh, 32px) clamp(16px, 2.2vw, 42px); padding-right:calc(var(--br-face) - 1.5vw); background:rgb(8 10 13 / .92); border:0; box-shadow:0 18px 40px rgb(0 0 0 / .45);
}
${B} :where(.sx-talk > *) { position:relative; z-index:1; flex:none; margin:0; }
${B} :where(.sx-talk > .sx-talk__head) { position:static; display:block; padding:0; }
/* the face stands at the right, full height, and falls off into the plate where the words begin */
${B} :where(.sx-talk__avatar) {
  position:absolute; z-index:0; inset:0 0 0 auto; display:block; width:var(--br-face); max-width:none; height:100%; margin:0; padding:0; overflow:hidden; background:none; border:0; border-radius:0; box-shadow:none;
  -webkit-mask:linear-gradient(90deg, transparent, #000 32%); mask:linear-gradient(90deg, transparent, #000 32%);
}
${B} :where(.sx-portrait) { display:block; width:100%; max-width:none; height:100%; margin:0; object-fit:cover; object-position:50% 22%; border:0; border-radius:0; box-shadow:none; filter:none; opacity:1; -webkit-mask:none; mask:none; }
${B} :where(.sx-talk__id) { position:relative; z-index:1; display:grid; gap:clamp(4px, .8vh, 9px); margin:0; padding:0; background:none; border:0; box-shadow:none; }
${B} :where(.sx-talk__name) {
  margin:0; max-width:none; font:400 clamp(28px, 3.3vw, 62px)/1.02 var(--dp-face-stencil); font-variation-settings:normal; letter-spacing:0; text-transform:uppercase; text-wrap:balance; color:var(--br-ink);
  text-shadow:0 2px 14px rgb(4 6 9 / .9);
}
/* what they say is the reason you came over: the largest reading on the sheet */
${B} :where(.sx-talk__memory, .sx-talk__reply) { max-width:none; font:500 clamp(18px, 1.55vw, 27px)/1.38 var(--br-read); letter-spacing:0; color:var(--br-ink); outline-offset:6px; }
${B} :where(.sx-talk__memory) { margin-top:clamp(4px, 1vh, 12px); padding-left:14px; box-shadow:inset 4px 0 0 var(--br-lamp); }
${B} :where(.sx-talk__reply) { padding-left:14px; box-shadow:inset 4px 0 0 var(--br-lamp); }
${B} :where(.sx-talk__reply.is-idle:empty) { display:none; }
/* once they have answered you, their opening line steps back */
${B} :where(.sx-talk:has(> .sx-talk__reply.is-said) .sx-talk__memory) { font-size:16px; color:var(--br-dim); box-shadow:none; padding-left:0; }
${B} :where(.sx-talk:has(.sx-bar-offer__verb, .sx-talk__choices > li:nth-child(5)):has(> .sx-talk__reply.is-said) .sx-talk__memory) { display:none; }
${B} :where(.sx-talk__reply.is-idle) { font-size:16px; color:var(--br-dim); box-shadow:none; padding-left:0; }

/* a rumour, an offer or a map stands under the words */
${B} :where(.sx-bar-offer) { display:grid; gap:10px; padding:12px 14px; background:rgb(242 240 234 / .07); border:0; border-radius:0; box-shadow:none; }
${B} :where(.sx-bar-offer .k-sentence) { font-size:15px; color:var(--br-ink); }
${B} :where(.sx-bar-offer > ul:not([class]) > li) { display:grid; grid-template-columns:minmax(0, 1fr) max-content; align-items:center; gap:14px; }
${B} :where(.sx-bar-offer > ul:not([class]) > li > button:only-child) { grid-column:2; }
${B} :where(.sx-bar-offer__chips) { display:flex; flex-wrap:wrap; gap:3px 18px; }
${B} :where(.sx-bar-offer__chip) { padding:0; border:0; font:600 14px/1.3 var(--br-read); letter-spacing:0; text-transform:none; color:var(--br-ink); }
${B} :where(.sx-bar-offer__chip.k-good, .sx-bar-offer .k-good) { color:#a8e0b0; }
${B} :where(.sx-bar-offer__chip.k-bad, .sx-bar-offer .k-bad) { color:var(--dp-danger-hot, #ff8a70); }
${B} :where(.sx-bar-offer__stake) { display:flex; justify-content:space-between; gap:14px; min-height:0; padding:5px 0; background:none; border:0; border-top:1px solid var(--br-rule); box-shadow:none; }
${B} :where(.sx-bar-offer__stake > *) { font:600 15px/1.35 var(--br-read); letter-spacing:0; text-align:right; }
${B} :where(.sx-bar-offer__stake > .k-62) { font-weight:500; text-align:left; color:var(--br-dim); }
${B} :where(.sx-bar-offer__foot, .sx-bar-offer__foot > li) { display:block; }

/* ==== what you can say back: at the foot, the one you stand on lit ==== */
${B} :where(.sx-talk > .sx-talk__choices) { display:grid; gap:6px; margin-top:auto; padding-top:clamp(4px, 1vh, 14px); }
${B} :where(.sx-talk__choices > li) { display:grid; }
/* a long list of replies, or one under an offer, goes two across */
@media (min-width:700px) {
  ${B} :where(.sx-talk__choices:has(> li:nth-child(5)), .sx-talk:has(.sx-bar-offer__verb) .sx-talk__choices) { grid-template-columns:repeat(2, minmax(0, 1fr)); }
}
${B} :where(.sx-choice, .sx-bar-offer__verb) {
  position:relative; display:flex; align-items:center; box-sizing:border-box; width:100%; min-height:clamp(42px, 6.2vh, 62px); margin:0; padding:7px 18px; text-align:left; cursor:pointer;
  background:rgb(20 22 26 / .94); border:0; border-radius:0; box-shadow:inset 4px 0 0 rgb(242 240 234 / .4); font:650 clamp(16px, 1.25vw, 21px)/1.25 var(--br-read); letter-spacing:0; text-transform:none; white-space:normal; color:var(--br-ink);
}
${B} :where(.sx-choice.is-current:not(:disabled)) { background:rgb(242 240 234 / .2); box-shadow:inset 4px 0 0 var(--br-lamp); }
${B} :where(.sx-talk.is-asking .sx-choice.is-current:not(:disabled), .sx-bar-offer__verb:not(:disabled)) { background:var(--br-lamp); box-shadow:none; color:var(--br-dark); }
${B} :where(.sx-choice:focus-visible, .sx-bar-offer__verb:focus-visible) { box-shadow:inset 0 0 0 4px #fff6dc; }
${B} :where(.sx-talk.is-asking .sx-choice.is-current:focus-visible, .sx-bar-offer__verb:not(:disabled):focus-visible) { box-shadow:inset 0 0 0 4px #fff6dc, inset 0 0 0 7px var(--br-dark); }
${B} :where(.sx-choice:disabled, .sx-bar-offer__verb:disabled) { background:rgb(20 22 26 / .8); box-shadow:inset 4px 0 0 rgb(242 240 234 / .16); color:rgb(242 240 234 / .5); cursor:not-allowed; }
${B} :where(.sx-choice)::before { content:none; }

/* nobody in tonight */
${B} :where(.sf-state) { display:block; box-sizing:border-box; padding:8px var(--br-pad); background:none; border:0; }
${B} :where(.sf-state__glyph, .sf-state__word) { display:none; }
${B} :where(.sf-state__head) { margin:0 0 8px; font:400 clamp(20px, 1.7vw, 30px)/1.1 var(--dp-face-stencil); letter-spacing:0; text-transform:uppercase; color:var(--br-ink); }
${B} :where(.sf-state__fills) { margin:0 0 14px; max-width:46ch; font:500 15px/1.5 var(--br-read); color:var(--br-dim); }
${B} :where(.sf-state__verb) { min-height:44px; padding:0 20px; background:none; border:2px solid rgb(242 240 234 / .42); border-radius:0; font:700 15px/1 var(--br-read); text-transform:none; color:var(--br-ink); cursor:pointer; }
${B} :where(.sf-state__verb:is(:hover, :focus-visible)) { background:var(--br-ink); color:var(--br-dark); }
${B} :where(.sx-bar__stage > .sf-state) { width:min(100%, 560px); margin:clamp(40px, 14vh, 180px) auto 0; padding:clamp(20px, 3vh, 34px) var(--br-pad); background:var(--br-plate); box-shadow:inset 0 4px 0 var(--br-lamp); }
${B} :where(.sx-bar__hang:has(+ .sx-bar__stage > .sf-state) .sx-bar__rail .sf-state__verb) { display:none; }

/* ==== a smaller window: the keys close up; a short one keeps the two best leads ==== */
@media (max-width:1500px) {
  ${D} :where(.sx-bar__foot) { gap:6px; }
  ${D} :where(.sx-bar__foot .k-word) { padding:0 7px; gap:4px; }
}
@media (min-width:700px) and (max-width:1240px) {
  ${D} :where(.sx-bar__leads > .sx-bar__foot) { grid-area:auto / 1 / auto / -1; margin-left:var(--br-pad); }
}
@media (max-height:800px) {
  ${D} :where(.sx-lead__rows > .sx-lead:nth-child(n+3)) { display:none; }
  ${D} :where(.sx-bar__hang:has(.sx-bar__rows > li:nth-child(6)) .sx-lead:nth-child(n+2)) { display:none; }
}
/* ==== a narrow window: the person first, then who else is here ==== */
@media (max-width:620px) {
  ${D} { display:flex; flex-direction:column; overflow:hidden auto; }
}

/* ==== a phone: the shell's body is the one scroll ==== */
${PHONE} {
  ${P} { display:flex; flex-direction:column; height:auto; overflow:visible; }
  ${P} :where(.sx-bar__stage, .sx-talk) { height:auto; max-height:none; overflow:visible; }
  ${P} :where(.sx-lead__go, .sx-bar__foot .k-word, .sx-bar-offer__chart) { min-height:44px; }
  ${P} :where(.sx-choice, .sx-bar-offer__verb) { min-height:50px; font-size:17px; }
  ${P} :where(.sx-bar-row) { padding-block:12px; font-size:17px; }
  ${P} :where(.sx-lead__t) { font-size:16px; }
  ${P} :where(.sx-talk) { box-shadow:none; }
}
/* upright: who is here, the person you picked, then the leads and the house */
@media (max-width:699px) {
  ${B} :where(.sx-bar__hang) { display:contents; }
  ${B} :where(.sx-bar__rail, .sx-bar__leads) { flex:none; padding:14px 0; background:var(--br-plate); }
  ${B} :where(.sx-bar__rail) { order:1; }
  ${B} :where(.sx-bar__stage) { order:2; flex:none; overflow:visible; }
  ${B} :where(.sx-bar__leads) { order:3; }
  ${B} { gap:0; }
  ${B} :where(.sx-bar__leads) { margin-top:12px; }
  ${B} :where(.sx-talk) { height:auto; overflow:visible; padding:158px 16px 16px; }
  ${B} :where(.sx-talk__avatar) { inset:0 0 auto 0; width:100%; height:240px; -webkit-mask:linear-gradient(#000 45%, transparent); mask:linear-gradient(#000 45%, transparent); }
  ${B} :where(.sx-portrait) { object-position:50% 18%; }
}
/* on its side: the list and the person side by side */
@media (orientation:landscape) and (min-width:700px) and (max-height:540px) {
  ${P} { display:grid; grid-template-columns:minmax(260px, 36%) minmax(0, 1fr); grid-template-rows:auto; align-items:start; gap:10px; --br-face:38%; }
  ${P} :where(.sx-bar__hang) { max-height:none; overflow:visible; box-shadow:none; }
  ${P} :where(.sx-talk) { min-height:248px; gap:8px; padding-block:12px; }
  ${P} :where(.sx-talk__name) { font-size:22px; }
  ${P} :where(.sx-talk__memory, .sx-talk__reply) { font-size:16px; }
  ${P} :where(.sx-choice, .sx-bar-offer__verb) { min-height:44px; font-size:16px; }
  ${P} :where(.sx-bar-row) { padding-block:10px; }
}
`);

export function injectOrreryStationBar(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
