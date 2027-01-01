// The station's Jobs tab: the one stylesheet that dresses it, on a desktop, in a small window and on a phone.
//
// The board is a rack of posted slips; the slip you picked opens beside it as one job sheet. The sheet reads
// in the order a pilot asks: what is it, what does it pay, what could it cost me, where does it go, take it.
//
// Every Jobs rule is written here and nowhere else, and every one weighs the same: the scope below plus a
// :where(), so a later rule wins over an earlier one and nothing is repeated or forced. The !important left
// here each answer an !important of a shared sheet (the lamp key's own drawing, the house keys).
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';
import { fitUnits } from './houseParts.js';

const STYLE_ID = 'sf-orrery-station-contracts';
const J = '#screens #sx-panel .k-panel.sx-ct';
// a touch phone scrolls the whole tab in the shell's own body
const P = `:where(html[data-sf-mobile="1"]) ${J}`;
const D = `:where(html:not([data-sf-mobile="1"])) ${J}`;
const PHONE = '@media (max-width:960px), (max-height:540px) and (pointer:coarse)';
// a window with the height to stand the job sheet still and keep Accept in view
const TALL = '@media (min-width:900px) and (min-height:640px)';

const buildStyles = () => fitUnits(`
@layer sf-finish {
  ${J} :where(.sx-ct-row:focus-visible) { outline:2px solid #ffefd0 !important; outline-offset:-4px !important; box-shadow:inset 0 0 0 5px #090e14 !important; }
  ${J} :where(.sx-ct-row[aria-selected="true"]:focus-visible) { outline-color:#17130c !important; outline-offset:-5px !important; box-shadow:none !important; }
}

/* ==== the tab: the rack of slips and the job sheet ==== */
${J} {
  --jb-plate:rgb(8 10 13 / .9); --jb-ink:var(--dp-flat-ink, #f2f0ea); --jb-dim:rgb(242 240 234 / .74); --jb-rule:rgb(242 240 234 / .16);
  --jb-lamp:var(--dp-lamp, #f2b950); --jb-dark:#16110a; --jb-read:var(--dp-face-read, "Instrument Sans"), sans-serif;
  --jb-pad:clamp(16px, 1.7vw, 32px);
  display:grid; grid-template-columns:clamp(300px, 28vw, 500px) minmax(0, 1fr); grid-template-rows:minmax(0, 1fr); grid-template-areas:none;
  gap:clamp(12px, 1.4vw, 26px); height:100%; min-height:0; padding:0; background:none; font-family:var(--jb-read); color:var(--jb-ink);
}
${J} :where(.k-caps) {
  margin:0; min-height:1.2em; /* its line stands while its letters arrive */ font:400 15px/1.2 var(--dp-face-stencil); font-variation-settings:normal; letter-spacing:.01em; text-transform:uppercase; color:var(--jb-lamp);
}
${J} :where(.k-sentence) { margin:0; max-width:none; font:500 15px/1.45 var(--jb-read); letter-spacing:0; color:var(--jb-dim); }
${J} :where(ul) { list-style:none; margin:0; padding:0; }
${J} :where(.sx-nobr) { white-space:nowrap; }

/* ==== the rack ==== */
${J} :where(.sx-ct__hang) {
  grid-area:auto; display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden auto; padding:clamp(12px, 2.2vh, 22px) 0;
  background:var(--jb-plate); border:0; box-shadow:0 18px 40px rgb(0 0 0 / .45); scrollbar-width:thin;
  align-self:start; max-height:100%; box-sizing:border-box;
}
${J} :where(.sx-ct__hang > *) { flex:none; }
${J} :where(.sx-ct__hang > :is(.k-caps, .k-sentence, section)) { margin:0 var(--jb-pad); }
${J} :where(.sx-ct__hang > section[data-cinderglass-contracts]) { display:grid; gap:8px; margin-bottom:16px; }
${J} :where(.sx-ct__hang > section[data-cinderglass-contracts] button) {
  display:block; width:100%; margin-top:8px; padding:0 14px; text-align:left; background:none; border:2px solid rgb(242 240 234 / .4); font:700 14px/1.2 var(--jb-read); text-transform:none;
}
${J} :where(.sx-ct-dispatch__label) { display:none; }
${J} :where(.sx-ct__board) { flex:0 1 auto; min-height:64px; margin:clamp(8px, 1.4vh, 14px) 0 0; overflow:hidden auto; overscroll-behavior:contain; scrollbar-width:thin; }
${J} :where(.sx-ct__rows > li) { display:block; }

/* a slip: the kind of work and what it pays on one line, the job under it */
${J} :where(.sx-ct-row) {
  position:relative; display:grid; grid-template-columns:minmax(0, 1fr) max-content; align-items:start; gap:0 14px; box-sizing:border-box;
  width:100%; min-height:0; margin:0; padding:clamp(7px, 1.15vh, 13px) var(--jb-pad); text-align:left; cursor:pointer;
  background:none; border:0; border-top:1px solid var(--jb-rule); border-radius:0; box-shadow:none; color:var(--jb-ink); font:500 15px/1.3 var(--jb-read); text-transform:none;
}
${J} :where(.sx-ct-row__crest) { display:none; }
${J} :where(.sx-ct-row__title) { grid-area:1 / 1 / 2 / 3; min-width:0; font:650 clamp(15px, 1.22vw, 18px)/1.25 var(--jb-read); letter-spacing:0; color:var(--jb-ink); white-space:normal; }
${J} :where([data-so-motion="on"] .sx-ct-row__type) { transition:translate 165ms cubic-bezier(.18,1.38,.36,1); }
${J} :where([data-so-motion="on"] button:is(:hover,:focus-visible):not(:disabled,[aria-disabled="true"]) .sx-ct-row__type) { translate:3px 0; }
${J} :where(.sx-ct-row__type) {
  display:flex; flex-wrap:wrap; align-items:center; gap:0 7px; max-width:calc(100% - 96px); margin:0 0 3px; font:600 14px/1.35 var(--jb-read); letter-spacing:0; color:var(--jb-dim);
}
${J} :where(.sx-ct-row__type svg) { flex:none; width:16px; height:16px; color:var(--jb-lamp); }
${J} :where(.sx-ct-row__badge, .sx-ct-row__dest) { font:inherit; color:var(--jb-lamp); }
${J} :where(.sx-ct-row__rew) { grid-area:1 / 2; font:400 17px/1.05 var(--dp-face-stencil); font-variant-numeric:tabular-nums; color:var(--jb-lamp); white-space:nowrap; }
/* what waits at an episode is told on its sheet; the slip keeps the rack's two lines */
${J} :where(.sx-ct-row__episode-sub) { display:none; }
${J} :where(.sx-ct-row.is-pick) { box-shadow:inset 5px 0 0 var(--jb-lamp); }
${J} :where(.sx-ct-row.is-cleared) { opacity:.72; }
${J} :where(.sx-ct-row:is(:hover, :focus-visible)) { background:rgb(242 240 234 / .1); }
/* the slip you picked is lit, and so is everything printed on it */
${J} :where(.sx-ct-row:is(.is-active, [aria-selected="true"])) { background:var(--jb-lamp); border-top-color:transparent; box-shadow:none; opacity:1; }
${J} :where(.sx-ct-row:is(.is-active, [aria-selected="true"]), .sx-ct-row:is(.is-active, [aria-selected="true"]) *) { color:var(--jb-dark); }
${J} :where(li:has(> .sx-ct-row:is(.is-active, [aria-selected="true"])) + li > .sx-ct-row) { border-top-color:transparent; }
/* the slip the keys or the pad stand on: a full frame inside its own edge, never cut by the rack's */
${J} :where(.sx-ct-row:focus-visible) { box-shadow:inset 0 0 0 3px #fff6dc; outline:2px solid transparent !important; }
${J} :where(.sx-ct-row[aria-selected="true"]:focus-visible) { box-shadow:inset 0 0 0 6px var(--jb-dark); }
/* a choice the dispatcher adds under a job, or beside the board */
${J} :where(.sx-decision) { padding:14px 0 0; }
${J} :where(.sx-decision > .k-sentence) { padding:0 var(--jb-pad) 8px; }
${J} :where(.sx-decision__opt) { grid-template-columns:minmax(0, 1fr); }
${J} :where(.sx-decision__opt .k-row__name) { font:650 15px/1.3 var(--jb-read); color:var(--jb-ink); }
${J} :where(.sx-decision__opt .k-row__sub) { font:500 14px/1.4 var(--jb-read); color:var(--jb-dim); }
${J} :where(.sx-decision__opt--sub) { padding-left:calc(var(--jb-pad) + 23px); border-top:0; }

/* more slips below: a cue in its own line, so it never covers a price */
${J} :where(.orr-extent:not(.orr-extent--foot)) { display:none; }
${J} :where(.sx-ct__board + .orr-extent--foot) { position:static; align-self:flex-end; margin:8px var(--jb-pad) 0; }
/* with jobs of your own below, the cue shares their heading's line */
${J} :where(.orr-extent--foot:has(+ .sx-ct__yours:not([hidden]))) { height:28px; box-sizing:border-box; margin-bottom:-36px; }
${J} :where(.sx-ct__board:not([data-overflow="1"]) + .orr-extent--foot) { display:none; }
${J} :where(.sx-ct__dossier > .orr-extent) { display:none; }

/* ==== yours ==== */
${J} :where(.sx-ct__hang > .sx-ct__yours) { margin-top:clamp(14px, 2.4vh, 28px); }
${J} :where(.sx-ct__active) { margin:clamp(6px, 1.1vh, 12px) 0 0; }
${J} :where(.sx-ct__active > .k-sentence, .sx-ct__closed) { padding:0 var(--jb-pad); }
${J} :where(.sx-ct__closed) { display:grid; gap:6px; }
${J} :where(.sx-job) {
  display:grid; grid-template-columns:minmax(0, 1fr) max-content; align-items:center; gap:2px 14px; box-sizing:border-box; min-height:0;
  padding:clamp(8px, 1.3vh, 13px) var(--jb-pad); background:rgb(242 240 234 / .06); border:0; border-top:1px solid var(--jb-rule); box-shadow:none;
}
${J} :where(.sx-job.is-tracked) { box-shadow:inset 5px 0 0 var(--jb-lamp); }
${J} :where(.sx-job__title) { grid-area:1 / 1; display:block; min-width:0; font:650 15px/1.3 var(--jb-read); color:var(--jb-ink); white-space:normal; }
${J} :where(.sx-job__title svg) { width:16px; height:16px; margin-right:7px; vertical-align:-3px; color:var(--jb-lamp); }
${J} :where(.sx-job__meta) { grid-area:2 / 1; font:500 14px/1.35 var(--jb-read); color:var(--jb-dim); white-space:normal; }
${J} :where(.sx-job__meta.k-signal) { color:var(--jb-lamp); }
${J} :where(.sx-job__track) {
  grid-area:1 / 2 / 3 / 3; min-height:36px; padding:0 14px; background:none; border:2px solid rgb(242 240 234 / .42); border-radius:0; box-shadow:none;
  font:700 14px/1 var(--jb-read); letter-spacing:0; text-transform:none; color:var(--jb-ink); cursor:pointer;
}
/* the kit draws half a line under a pressed word; inside a box it reads as a bar stuck at 40% */
${J} :where(.sx-job__track)::after { content:none; }
${J} :where(.sx-job__track:is(:hover, :focus-visible)) { background:var(--jb-ink); color:var(--jb-dark); }
${J} :where(.sx-ct__hang > [data-replay-standing-orders]) { margin-top:14px; font-size:14px; }

/* ==== the job sheet ==== */
${J} :where(.sx-ct__dossier) { grid-area:auto; min-width:0; min-height:0; overflow:hidden; padding:0; background:none; border:0; }
${J} :where(.sx-dossier) {
  position:relative; box-sizing:border-box; display:grid; grid-template-columns:minmax(0, 1fr); align-content:start; gap:clamp(8px, 1.5vh, 16px);
  max-height:100%; overflow:hidden auto; padding:clamp(14px, 2.6vh, 32px) clamp(16px, 2.2vw, 42px); background:var(--jb-plate); border:0;
  box-shadow:0 18px 40px rgb(0 0 0 / .45); scrollbar-width:thin;
}
${J} :where(.sx-dossier__head) { display:grid; gap:clamp(4px, .8vh, 9px); min-width:0; }
${J} :where(.sx-dossier__title) {
  margin:0; max-width:none; font:400 clamp(26px, 2.75vw, 50px)/1.02 var(--dp-face-stencil); font-variation-settings:normal; letter-spacing:0;
  text-transform:uppercase; text-wrap:balance; overflow-wrap:break-word; color:var(--jb-ink);
}
${J} :where(.sx-dossier__title .sf-entity-link) { display:inline; padding:0; margin:0; font:inherit; text-transform:inherit; color:inherit; text-decoration:none; background:none; border:0; }
${J} :where(.sx-dossier__title .sf-entity-link:hover) { text-decoration:underline 2px var(--jb-lamp); text-underline-offset:6px; }
${J} :where(.sx-dossier__client, .sx-episode__place) { font-size:16px; line-height:1.3; }
${J} :where(.sx-dossier__body) { display:flex; flex-direction:column; gap:clamp(8px, 1.5vh, 16px); min-width:0; min-height:0; }

/* the pay is the biggest thing on the sheet, with its words on its own line */
${J} :where(.k-hero) { --jb-pay:clamp(48px, 5.3vw, 92px); display:flex; flex-flow:row wrap; align-items:flex-end; gap:2px 14px; margin:0; }
${J} :where(.k-hero__n) {
  font:400 var(--jb-pay)/1 var(--dp-face-stencil); font-variation-settings:normal; letter-spacing:0; font-variant-numeric:tabular-nums; color:var(--jb-lamp);
}
${J} :where(.k-hero__n.orr-counter) { height:1em; line-height:1; }
${J} :where(.k-hero__n .orr-counter__digit) { width:.74em; text-align:center; }
${J} :where(.k-hero__w) { margin-bottom:calc(var(--jb-pay) * .1); font:600 16px/1.2 var(--jb-read); letter-spacing:0; text-transform:none; color:var(--jb-dim); }
${J} :where(.sx-dossier__summary) { font-size:clamp(15px, 1.2vw, 18px); color:var(--jb-ink); }
${J} :where(.sx-dossier--taken .sx-dossier__summary) { font-size:clamp(17px, 1.5vw, 23px); line-height:1.35; }
/* the route and the risk are drawn; their sentences stay for a screen reader */
${J} :where(.sx-dossier__route, .sx-dossier__risk) { position:absolute; width:1px; height:1px; margin:0; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }

/* the terms: one ledger, the word on the left and the answer on the right of it */
${J} :where(.sx-dossier__terms) { display:block; max-width:none; border-bottom:1px solid var(--jb-rule); }
${J} :where(.sx-dossier__terms > li) {
  display:grid; grid-template-columns:clamp(88px, 8vw, 132px) minmax(0, 1fr); align-items:baseline; gap:0 14px; min-height:0; padding:clamp(5px, .85vh, 10px) 0;
  border:0; border-top:1px solid var(--jb-rule); background:none; box-shadow:none;
}
${J} :where(.sx-dossier__terms > li > .k-62) { font:500 clamp(15px, 1vw, 19px)/1.3 var(--jb-read); letter-spacing:0; color:var(--jb-dim); }
${J} :where(.sx-term__v) { display:flex; flex-flow:row wrap; align-items:baseline; justify-content:flex-start; gap:2px 10px; min-width:0; font:650 clamp(16px, 1.08vw, 20px)/1.3 var(--jb-read); font-variant-numeric:tabular-nums; text-align:left; color:var(--jb-ink); }
${J} :where(.sx-term__sub) { margin:0; font:500 14px/1.35 var(--jb-read); color:var(--jb-dim); white-space:normal; }
${J} :where(.sx-term--threat .sx-term__v, .sx-ct-loss) { color:var(--dp-danger-hot, #ff8a70); }
${J} :where(.sx-term--none .sx-term__v) { font-weight:500; color:var(--jb-dim); }
${J} :where(.sx-ct-gain) { color:#a8e0b0; }
${J} :where(.sx-ct-dot) { color:var(--jb-dim); }
/* risk on a ratchet: five teeth, one lit per tier; from High up they burn red */
${J} :where(.sx-ct-teeth) { display:inline-flex; gap:3px; }
${J} :where(.sx-ct-teeth i) { width:19px; height:14px; background:rgb(242 240 234 / .17); clip-path:polygon(0 100%, 0 38%, 100% 0, 100% 100%); }
${J} :where(.sx-ct-teeth i.is-lit) { background:var(--jb-lamp); }
${J} :where(.is-high .sx-ct-teeth i.is-lit) { background:var(--dp-danger, #ff5038); }

${J} :where(.sx-dossier__gate) { padding:9px 14px; background:rgb(242 185 80 / .12); box-shadow:inset 4px 0 0 var(--jb-lamp); color:var(--jb-ink); }
/* the reason a job is shut is said once, over the key it shuts */
${J} :where(.sx-dossier__gate.k-bad) { display:none; }
${J} :where(.sx-dossier__clauses) { display:flex; flex-flow:row wrap; gap:8px; }
${J} :where(.sx-tag) { display:block; min-height:0; padding:5px 10px; background:none; border:1px solid rgb(242 240 234 / .34); font:600 14px/1.3 var(--jb-read); letter-spacing:0; text-transform:none; color:var(--jb-ink); }

/* the route: a glass of its own, the reading under it */
${J} :where(.orr-ct-route) { position:relative; min-width:0; height:260px; min-height:0; background:rgb(4 6 9 / .6); border:0; box-shadow:none; overflow:hidden; }
${J} :where(.orr-route__caption) { font:600 14px/1.2 var(--jb-read); letter-spacing:0; text-transform:none; color:var(--jb-ink); align-items:baseline; bottom:3px; }
${J} :where(.orr-route__caption > .orr-route__jumps) { font:400 18px/1 var(--dp-face-stencil); color:var(--jb-lamp); }
${J} :where(.orr-route__caption > *) { letter-spacing:0; }
${J} :where(.sx-ct-tether) { position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
${J} :where(.sx-ct-tether__pulse-bloom) { fill:var(--dp-lamp-hot, #ffd98c); opacity:.35; }
${J} :where(.sx-ct-tether__pulse-dot) { fill:#fff; }

/* Accept */
${J} :where(.sx-dossier__foot) { display:block; margin:0; padding:0; }
${J} :where(.sx-dossier__foot > li) { display:flex; flex-direction:column-reverse; gap:8px; }
${J} :where(.sx-dossier__foot .k-word-sub) { margin:0; font:600 15px/1.35 var(--jb-read); letter-spacing:0; color:var(--dp-danger-hot, #ff8a70); }
${J} :where(.sx-ct-commit) {
  position:relative; display:flex; align-items:center; justify-content:space-between; gap:4px 16px; box-sizing:border-box; width:100%; max-width:none;
  min-height:clamp(54px, 7.6vh, 80px) !important; margin:0; padding:6px 22px 6px 30px; font-family:var(--dp-face-stencil); font-weight:800; font-size:clamp(24px, 2.2vw, 38px) !important; line-height:1.05; letter-spacing:.02em; text-transform:uppercase; text-align:left; cursor:pointer;
}
${J} :where(.sx-ct-commit:disabled) { min-height:50px !important; font-size:20px !important; cursor:not-allowed; }
${J} :where(.sx-ct-commit > span:not(.dp-holdring)) { position:relative !important; z-index:1 !important; }
${J} :where(.sx-ct-commit .orr-lampkey__rim, .sx-ct-commit .dp-holdring > *) { display:none; }
${J} :where(.sx-ct-commit .orr-lampkey__note) { left:0; top:0; transform:none; flex:0 1 auto; margin:0; font:700 15px/1.2 var(--jb-read); letter-spacing:0; text-transform:none; white-space:normal; text-align:right; color:var(--jb-dark); }
/* a job with money at stake is held: the light runs across the key and takes the job at the far end */
${J} :where(.sx-ct-commit .dp-holdring) {
  display:block; left:0 !important; top:0 !important; width:100% !important; height:100% !important; margin:0; z-index:0 !important; border-radius:0 !important; -webkit-mask:none; mask:none;
  background:linear-gradient(90deg, rgb(255 246 222 / .5), rgb(255 246 222 / .95)) !important; transform:scaleX(var(--sf-hold-p, 0)); transform-origin:0 50%;
}

/* nothing posted, or nothing picked */
${J} :where(.sf-state) { display:block; box-sizing:border-box; padding:4px var(--jb-pad); background:none; border:0; }
${J} :where(.sf-state__glyph, .sf-state__word) { display:none; }
${J} :where(.sf-state__head) { margin:0 0 8px; font:400 clamp(20px, 1.7vw, 30px)/1.1 var(--dp-face-stencil); letter-spacing:0; text-transform:uppercase; color:var(--jb-ink); }
${J} :where(.sf-state__fills) { margin:0 0 14px; max-width:46ch; font:500 15px/1.5 var(--jb-read); color:var(--jb-dim); }
${J} :where(.sf-state__verb) { min-height:44px; padding:0 20px; background:none; border:2px solid rgb(242 240 234 / .42); border-radius:0; font:700 15px/1 var(--jb-read); text-transform:none; color:var(--jb-ink); cursor:pointer; }
${J} :where(.sf-state__verb:is(:hover, :focus-visible)) { background:var(--jb-ink); color:var(--jb-dark); }
${J} :where(.sx-ct__dossier > .sf-state) { width:min(100%, 560px); margin:clamp(40px, 14vh, 180px) auto 0; padding:clamp(20px, 3vh, 34px) var(--jb-pad); background:var(--jb-plate); box-shadow:inset 0 4px 0 var(--jb-lamp), 0 18px 40px rgb(0 0 0 / .45); }
${J} :where(.sx-ct__hang:has(+ .sx-ct__dossier > .sf-state) .sx-ct__board .sf-state__verb) { display:none; }

/* ==== a window with room: the sheet stands still, the route takes its right side and Accept its foot ==== */
${TALL} {
  /* the sheet asks for the height, never the route: under a long title the route gives way and keeps its caption */
  ${D} :where(.sx-dossier:has(> .orr-ct-route)) { grid-template-columns:minmax(0, 1.18fr) minmax(0, 1fr); column-gap:clamp(20px, 2.4vw, 46px); min-height:min(100%, clamp(480px, 78vh + 31px, 800px)); }
  ${D} :where(.sx-dossier) { grid-template-rows:auto minmax(0, 1fr) auto; overflow:hidden; align-content:stretch; }
  ${D} :where(.sx-dossier__head) { grid-area:1 / 1 / 2 / -1; }
  ${D} :where(.sx-dossier__body) { grid-area:2 / 1; overflow:hidden auto; scrollbar-width:thin; }
  ${D} :where(.sx-dossier__foot) { grid-area:3 / 1; }
  ${D} :where(.orr-ct-route) { grid-area:2 / 2 / 4 / 3; height:auto; min-height:0; }
  /* a job already yours has little left to say: its pay takes the room */
  ${D} :where(.sx-dossier--taken .k-hero) { --jb-pay:clamp(72px, 7.4vw, 132px); }
}
/* a short window: a job that asks no collateral does not say so */
@media (max-height:800px) {
  ${D} :where(.sx-term--none) { display:none; }
  ${D} :where(.sx-dossier:not(.sx-dossier--taken) .k-hero) { --jb-pay:clamp(44px, 4.6vw, 64px); }
  ${D} :where(.sx-ct__hang > [data-swarm-hint]) { display:none; }
}

/* ==== a small window: the sheet scrolls under Accept, which stays at its foot ==== */
@media (min-width:621px) and (max-width:899px) and (min-height:480px), (min-width:621px) and (min-height:480px) and (max-height:639px) {
  ${D} :where(.sx-dossier) { padding-bottom:0; }
  ${D} :where(.sx-dossier__foot) { position:sticky; bottom:0; z-index:3; padding:8px 0 10px; background:rgb(8 10 13); box-shadow:0 -1px 0 var(--jb-rule); }
  ${D} :where(.sx-ct-commit, .sx-ct-commit:disabled) { min-height:46px !important; }
}

/* ==== a narrow window: the rack over the sheet, one scroll ==== */
@media (max-width:620px) {
  ${D} { display:block; overflow:hidden auto; }
  ${D} :where(.sx-ct__hang) { height:auto; overflow:visible; margin-bottom:14px; }
  ${D} :where(.sx-ct__board) { max-height:none; overflow:visible; }
  ${D} :where(.sx-dossier) { height:auto; overflow:visible; }
}

/* ==== a phone: the shell's body is the one scroll, and Accept rides its foot while the sheet is up ==== */
${PHONE} {
  ${P} { display:flex; flex-direction:column; height:auto; overflow:visible; }
  ${P} :where(.sx-ct__hang, .sx-ct__dossier, .sx-ct__board, .sx-dossier) { height:auto; max-height:none; overflow:visible; }
  ${P} :where(.sx-ct__hang, .sx-ct__dossier, .sx-ct__board) { flex:none; align-self:stretch; }
  ${P} :where(.sx-ct__board + .orr-extent--foot) { display:none; }
  ${P} :where(.sx-ct__hang, .sx-dossier) { box-shadow:none; }
  ${P} :where(.sx-ct-row, .sx-job) { padding-block:11px; }
  ${P} :where(.sx-ct-row__title, .sx-job__title) { font-size:16px; }
  ${P} :where(.sx-job__track) { min-height:44px; }
  ${P} :where(.sx-dossier__title) { font-size:28px; }
  ${P} :where(.k-hero) { --jb-pay:56px; }
  ${P} :where(.sx-dossier__foot) { position:sticky; bottom:0; z-index:3; margin:0 calc(clamp(16px, 2.2vw, 42px) * -1); padding:10px clamp(16px, 2.2vw, 42px); background:rgb(8 10 13); box-shadow:0 -1px 0 var(--jb-rule); }
}
@media (orientation:landscape) and (min-width:700px) and (max-height:540px) {
  ${P} { display:grid; grid-template-columns:minmax(260px, 38%) minmax(0, 1fr); grid-template-rows:auto; align-items:start; gap:10px; }
  /* so the pay and the risk are both read above Accept before a thumb moves */
  ${P} :where(.sx-dossier:has(.sx-dossier__foot)) {
    display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto clamp(78px,calc(100dvh - 296px),196px) auto;
    /* Keep the route below the action in normal flow. Its 260px track
       would otherwise squeeze the scrollable terms to their minimum. */
    height:auto; padding-block:8px 0; gap:4px; overflow:visible;
  }
  ${P} :where(.sx-dossier:has(.sx-dossier__foot) .sx-dossier__body) { overflow:auto; scrollbar-width:thin; }
  ${P} :where(.sx-dossier .sx-dossier__foot) { position:static; margin:0; padding-inline:0; }
  ${P} :where(.sx-dossier__body) { gap:6px; }
  ${P} :where(.sx-dossier__head) { grid-template-columns:auto minmax(0, 1fr); align-items:baseline; gap:3px 14px; }
  ${P} :where(.sx-dossier__title) { grid-area:2 / 1 / 3 / 3; font-size:22px; }
  ${P} :where(.sx-dossier__client, .sx-episode__place) { grid-area:1 / 2; font-size:15px; }
  ${P} :where(.k-hero) { --jb-pay:38px; }
  ${P} :where(.sx-dossier__terms > li) { padding-block:4px; }
  @media (max-height:365px) {
    ${P} :where(.sx-dossier__title) { font-size:18px; }
    ${P} :where(.sx-dossier:has(.sx-dossier__foot)) { grid-template-rows:auto 62px auto; padding-top:4px; gap:2px; }
    ${P} :where(.sx-dossier .sx-dossier__foot) { padding-block:4px; }
    ${P} :where(.sx-dossier__head) { row-gap:1px; }
    ${P} :where(.sx-dossier__body) { gap:2px; }
    ${P} :where(.k-hero) { --jb-pay:28px; }
    ${P} :where(.sx-dossier__terms > li) { padding-block:2px; }
  }
  ${P} :where(.sx-dossier__foot) { padding-block:8px; }
  ${P} :where(.sx-ct-commit, .sx-ct-commit:disabled) { min-height:46px !important; }
  ${P} :where(.sx-ct-row, .sx-job) { padding-block:9px; }
}
`);

export function injectOrreryStationContracts(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
