// The station's Factions tab (design/frontend/ORRERY.md, section 6): the one stylesheet that dresses it, on
// desktop and phone.
//
// Every Factions rule is written here and nowhere else, and every one weighs the same: the scope below plus
// a :where(), so a later rule wins over an earlier one and nothing needs to be repeated or forced. Add a
// rule after the ones it should beat. The two !important left here answer an !important of a shared sheet.
import { ensureStyle } from '../kit/style.js';
import { injectOrrery } from './tokens.js';

const STYLE_ID = 'sf-orrery-station-factions';
// one scope for the tab, and the same scope on a desktop or a phone only
const F = '#screens #sx-panel .k-panel.sx-fac';
const D = `:where(html:not([data-sf-mobile="1"])) ${F}`;
const P = `:where(html[data-sf-mobile="1"]) ${F}`;

const buildStyles = () => `
/* the tab */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} { grid-template-columns:minmax(0, 1fr); }
}
@media (min-width:1101px) and (max-width:1400px) and (min-height:801px) {
  ${F} { grid-template-columns:minmax(0, 1fr); }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} { grid-template-columns:260px minmax(0, 1fr); column-gap:28px; }
}
/* Reserve a column only when the faction list is actually on screen. In
   the two-plate layout the crest wheel itself is the faction picker. */
@media (min-width:1401px) and (min-height:801px) {
  ${D} { grid-template-columns:clamp(264px, calc(19.5 * var(--rvw, 1vw)), 360px) minmax(0, 1fr); column-gap:clamp(14px, calc(1.4 * var(--rvw, 1vw)), 28px); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} { flex-direction:column; display:flex; gap:14px; height:auto; overflow:visible; }
}

/* the powers: the rail and its rows */
${F} :where(.sx-fac__rows) {
  display:flex; flex-direction:column; gap:0; min-height:0; overflow:hidden auto; padding-bottom:calc(20px * var(--k-s));
  -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 20px), transparent);
}
${F} :where(.sx-fac__rows>li) { display:block; }
${F} :where(.sx-fac-row__crest) { align-items:center; flex:0 0 auto; display:none; }
${F} :where(.sx-fac__rail) { display:flex; flex-direction:column; }
${F} :where(button.sx-fac-row) { font:inherit; }
${F} :where(.sx-fac-row__body) { flex-direction:column; gap:calc(8px * var(--k-s)); min-width:0; display:contents; }
${F} :where(.sx-fac-row__bar) { width:calc(160px * var(--k-s)); display:none; }
${F} :where(.sx-fac-row__zero) { position:absolute; left:50%; top:-3px; bottom:-3px; width:1px; background:var(--k-hair); }
${F} :where(.sx-fac__rail > .k-caps) {
  font-stretch:112%; font-size:12px; font-weight:650; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
  padding-left:0; padding-bottom:5px; margin-bottom:6px; border-bottom:1px solid rgb(158 220 233 / .22);
}
${F} :where(.sx-fac__rows .sx-fac-row) {
  border:0; border-image:none; position:relative; box-shadow:none; align-items:baseline; text-align:left; min-height:0; width:100%; height:auto;
  grid-template-columns:minmax(0, 1fr) 52px; justify-content:stretch; border-bottom:1px solid rgb(154 198 218 / .12); padding:8px 10px;
  background:none;
}
${F} :where(.sx-fac__rows .sx-fac-row)::before {
  position:absolute; top:50%; margin:0; border:0; left:4px; width:8px; height:2px; background:rgb(236 230 216 / .55); content:none; display:none;
}
${F} :where(.sx-fac__rows .sx-fac-row:is(.is-active, [aria-selected="true"]))::before {
  left:31px; width:5px; height:5px; margin-top:-2.5px; background:var(--dp-hand-hot, #ffd98c); box-shadow:0 0 6px 1px rgb(255 217 140 / .7);
  border-radius:50%;
}
${F} :where(.sx-fac__rows .sx-fac-row:is(.is-active, [aria-selected="true"]))::after {
  pointer-events:none; position:absolute; left:7px; top:50%; width:26px; height:2px; margin:-1px 0 0; rotate:none;
  background:linear-gradient(90deg, var(--dp-hand-hot, #ffd98c) 0 3px, var(--dp-hand, #f2b950) 3px); border:0; border-radius:0;
}
${F} :where(.sx-fac-row__name) {
  font-weight:560; font-family:var(--dp-face-body, "Instrument Sans"); font-size:13px; letter-spacing:.02em; text-transform:none;
  color:rgb(236 230 216 / .86);
}
${F} :where(.sx-fac-row__name > .k-62) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px;
  display:block; margin-bottom:1px;
}
${F} :where(.sx-fac-row__tier) { justify-self:end; font-variant-numeric:tabular-nums; font-size:13px; color:rgb(248 244 234); }
${F} :where(.sx-fac-row__tier.k-bad) { color:var(--dp-danger, #ff5038); }
${F} :where(.sx-fac__rows[data-overflow="1"]) { mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); }
${F} :where(.sx-fac__rows[data-overflow="0"]) { mask-image:none; }
${F} :where(.sx-fac__rows .sx-fac-row__tier.is-zero) { color:rgb(236 230 216 / .32); }
${F} :where(.sx-fac__rows .sx-fac-row)::after { translate:none; scale:none; }
${F} :where(.sx-fac__rows .sx-fac-row)::before { translate:none; scale:none; }
${F} :where(.sx-fac__rail .orr-extent:not(.orr-extent--foot))::before { content:none; display:none; }
${F} :where(.sx-fac__rail .orr-extent:not(.orr-extent--foot))::after { display:none; content:none; }
${F} :where(.sx-fac__rail .sx-fac__rows) { background:none; }
${F} :where(.sx-fac__rows .sx-fac-row)::after { display:none; content:none; }
${F} :where(.sx-fac__rows .sx-fac-row:not(.is-active):not(.is-selected):not([aria-selected="true"]):is(:hover, :focus-visible)) {
  box-shadow:inset 2px 0 0 rgb(158 220 233 / .78);
}
${F} :where(.sx-fac__rows .sx-fac-row:is(:hover, :focus-visible) .sx-fac-row__name) { color:rgb(255 250 240); }
${F} :where(.sx-fac__rows .sx-fac-row:is(.is-active, .is-selected, [aria-selected="true"]) .sx-fac-row__name) { color:#fff1cf; }
${F} :where(.sx-fac__rows .sx-fac-row:is(.is-active, .is-selected, [aria-selected="true"]) .sx-fac-row__tier:not(.k-bad)) { color:#f3d178; }
${F} :where(.sx-fac__rows .sx-fac-row:is(.is-active, [aria-selected="true"]):is(:hover, :focus-visible) .sx-fac-row__name) { color:rgb(255 255 255); }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac__rail) { display:none; }
}
@media (min-width:1500px) {
  ${F} :where(.sx-fac__rows .sx-fac-row) { column-gap:14px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-row > *) { font-size:16px; color:inherit; }
  ${D} :where(.sx-fac-row .sx-fac-row__tier) { font:400 17px/1 var(--dp-face-stencil); }
}
@media (min-width:901px) and (min-height:641px) {
  ${F} > :where(.sx-fac__rail) { padding:12px 14px; }
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac__rows .sx-fac-row) { padding:5px 8px; }
}
@media (min-width:1101px) and (max-width:1400px) and (min-height:801px) {
  ${F} :where(.sx-fac__rail) { display:none; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac__rail) { display:flex; }
  ${D} :where(.sx-fac__rows .sx-fac-row) { padding-block:5px; display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:8px; align-items:center; }
  ${D} :where(.sx-fac-row__crest) { display:flex; }
  ${D} :where(.sx-fac-reading) { background:linear-gradient(135deg,#18232b,#090e14); border-top:2px solid #dda952; }
  ${D} :where(.sx-fac__rows .sx-fac-row__name) { white-space:normal; }
}

/* the stage and its two plates */
${F} :where(.sx-fac__stage) {
  padding-right:24px; overflow:hidden auto; padding-bottom:calc(20px * var(--k-s));
  -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 20px), transparent); align-items:start; align-content:start;
  grid-template-columns:minmax(300px, 40%) minmax(0, 1fr); column-gap:clamp(24px, 3vw, 56px); display:grid;
}
${F} :where(.sx-fac-overview) {
  row-gap:clamp(10px, 1.2vw, 18px); grid-template-columns:auto minmax(0, 1fr); column-gap:clamp(18px, 2.2vw, 34px); align-items:start;
  position:relative; display:block; padding-right:0;
}
${F} :where(.sx-fac-overview > :not(.sx-fac-crest):not(.k-caps):not(.sx-fac-ident__name):not(.sx-fac-ident__flag)) { grid-column:1 / -1; }
${F} :where(.orr-fac-orbit) { top:0; position:sticky; height:clamp(320px, 54vh, 560px); border-radius:2px; }
${F} :where(.sx-fac-reading)::before {
  position:absolute; z-index:-1; inset:-30px -60px; pointer-events:none;
  background:radial-gradient(closest-side, rgb(7 8 10 / .82), rgb(7 8 10 / .62) 60%, rgb(7 8 10 / 0)); content:none; display:none;
}
${F} :where(.sx-fac-overview > :not(.sx-fac-crest)) { position:relative; z-index:1; }
${F} :where(.sx-fac__stage > .orr-extent)::before { content:none; display:none; }
${F} :where(.sx-fac__stage > .orr-extent:not(.orr-extent--foot)) { position:absolute; display:none; content:none; }
${F} :where(.sx-fac__stage > .orr-fac-orbit) { grid-column:1; grid-row:1; border:1px solid rgb(154 198 218 / .30); }
${F} :where(.sx-fac__stage > .sx-fac-reading) {
  min-width:0; isolation:isolate; align-self:start; grid-column:2; grid-row:1; position:relative; border:1px solid rgb(154 198 218 / .32);
  padding:16px 18px;
}
${F} :where(.sx-fac__stage[data-overflow="1"]) {
  mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); padding-bottom:32px;
}
${F} :where(.sx-fac__stage[data-overflow="0"]) { mask-image:none; }
${F} :where(.sx-fac-reading) { border-radius:2px; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac__stage) { column-gap:28px; grid-template-columns:minmax(420px, 48%) minmax(0, 1fr); }
}
@media (min-width:901px) and (min-height:641px) {
  ${D} :where(.sx-fac__stage) { align-items:center; align-content:safe center; }
  ${D} :where(.sx-fac__stage > .sx-fac-reading) { align-self:center; }
}
@media (min-width:1101px) and (max-width:1700px) and (min-height:801px) {
  ${F} :where(.sx-fac__stage) { column-gap:32px; grid-template-columns:minmax(440px, 50%) minmax(0, 1fr); }
}
@media (min-width:1101px) and (max-width:1400px) and (min-height:801px) {
  ${F} :where(.sx-fac__stage) { grid-template-columns:minmax(420px, 48%) minmax(0, 1fr); }
}
@media (min-width:651px) and (max-width:1100px) and (max-height:800px), (max-width:1100px) and (max-height:600px) {
  ${D} :where(.sx-fac__stage) { padding-left:22px; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac__stage) { grid-template-columns:minmax(0, 1fr); }
  ${D} :where(.sx-fac__stage > .sx-fac-reading) { grid-column:1; }
  ${D} :where(.orr-fac-orbit) { display:none; }
  ${D} :where(.sx-fac-overview) { grid-template-columns:minmax(0, 1fr) auto; column-gap:16px; align-items:end; display:grid; }
}
@media (max-width:650px) and (min-height:601px) {
  ${F} :where(.orr-fac-orbit) { height:340px; }
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.orr-fac-orbit) { height:clamp(330px, 56vh, 420px); }
}
@media (min-width:1101px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.orr-fac-orbit) { height:clamp(260px, calc(100vh - 446px), 420px); }
}
@media (max-width:650px) {
  ${D} :where(.sx-fac__stage) { row-gap:18px; grid-template-columns:minmax(0, 1fr); column-gap:0; }
}
@media (min-width:1101px) and (min-height:640px) {
  ${D} :where(.sx-fac__stage) {
    overflow:hidden; padding:0; grid-template-columns:minmax(0, 1fr) clamp(480px, calc(34 * var(--rvw, 1vw)), 700px);
    column-gap:clamp(14px, calc(1.4 * var(--rvw, 1vw)), 28px);
  }
}
@media (max-width:650px) {
  ${F} :where(.sx-fac__stage > .orr-fac-orbit) { grid-row:auto; }
  ${F} :where(.sx-fac__stage > .sx-fac-reading) { grid-column:1; grid-row:auto; }
  ${D} :where(.sx-fac__stage > .orr-fac-orbit) { position:relative; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} :where(.sx-fac__stage) { grid-template-columns:minmax(0,1fr); }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
@media (orientation:landscape) and (min-width:700px) {
  ${P} :where(.sx-fac__stage) { grid-template-columns:minmax(0, 460px) minmax(0, 1fr); column-gap:12px; }
}
}

/* the crest orbit */
${F} :where(.sx-fac-reading, .orr-fac-orbit) {
  border-color:rgb(255 255 255 / .13); background:var(--dp-fin-sheen), var(--dp-flat-panel); box-shadow:var(--dp-fin-plate);
}

/* the stage and its two plates (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  /* Keep the dial radius and targets fixed as readings change length. */
  ${D} :where(.sx-fac__stage) { grid-template-rows:minmax(0, 1fr); align-content:stretch; }
  ${D} :where(.orr-fac-orbit) {
    position:relative; height:100%; background:radial-gradient(ellipse closest-side, #05080c 64%, #05080ce6 92%, transparent 142%); border:0;
    border-radius:0; box-shadow:none; align-self:stretch; max-height:none; min-height:0;
  }
  ${D} :where(.sx-fac-reading) {
    background:linear-gradient(120deg,#18232bf5,#080d12f7 55%,#0f171dfa); border:1px solid #74828a55; border-top:2px solid #d7a457; border-radius:0; box-shadow:0 18px 40px rgb(0 0 0 / .45); height:100%; max-height:none; margin:0;
    padding:clamp(18px, calc(3 * var(--rvh, 1vh)), 32px) clamp(20px, calc(2.2 * var(--rvw, 1vw)), 40px); overflow:hidden auto;
  }
}

/* the crest orbit (later rules) */
${F} :where(.sx-fac-reading, .orr-fac-orbit)::before { background-image:none; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.orr-fac-orbit .orr-crest .orr-crest__name) { letter-spacing:.08em; display:block; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.orr-fac-orbit .orr-crest__rep) { font:400 15px/1.05 var(--dp-face-stencil); color:#f7b83d; }
  ${D} :where(.orr-fac-orbit .orr-crest) { transition:scale 160ms cubic-bezier(.2, 1.4, .4, 1); }
  ${D} :where(.orr-fac-orbit .orr-crest:is(:hover, :focus-visible)) { scale:1.16; }
}
@media (min-width:1101px) and (max-width:1700px) and (min-height:801px) {
  ${F} :where(.orr-fac-orbit .orr-crest .orr-crest__name) { letter-spacing:.08em; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.orr-fac-orbit .orr-crest__name) { font:700 14px/1.05 var(--dp-face-read, "Instrument Sans"), sans-serif; letter-spacing:0; }
}

/* who they are: crest, name, jurisdiction */
${F} :where(.sx-fac-crest) {
  inset:auto; grid-column:1; grid-row:1 / span 3; align-self:start; margin-top:2px; pointer-events:none; z-index:0;
  filter:grayscale(1) brightness(1.1); mix-blend-mode:screen; position:absolute; mask-image:linear-gradient(180deg, #000 0, #000 58%, transparent 80%);
  width:320px; top:6px; left:0; height:320px; opacity:.05;
}
${F} :where(.sx-fac-overview > .sx-fac-ident__name) { grid-column:2; align-self:center; }
${F} :where(.sx-fac-overview > .sx-fac-ident__flag) { grid-column:2; align-self:end; }
${F} :where(.sx-fac-ident__name .sf-entity-link) { color:inherit; background-image:none; text-decoration:none; }
${F} :where(.sx-fac-ident__flag) { color:rgb(236 230 216 / .72); }
${F} :where(.sx-fac-crest img) { display:block; width:100%; height:100%; object-fit:contain; mix-blend-mode:screen; filter:grayscale(1); }
${F} :where(.sx-fac-overview > .sx-fac-crest) { color:rgb(236 230 216); display:block; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac-ident__name) { font-size:24px; }
  ${F} :where(.sx-fac-ident__flag) { font-size:12px; display:none; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-ident__name .sf-entity-link) {
    font:400 clamp(30px, calc(3 * var(--rvw, 1vw)), 54px)/.96 var(--dp-face-stencil); color:#f6f1e4; padding:0 !important; text-transform:uppercase;
    letter-spacing:0;
  }
  ${D} :where(.sx-fac-ident__flag) { font-size:16px; color:rgb(243 234 214 / .84); }
  ${D} :where(.sx-fac-crest) { display:none; }
  ${D} :where(.sx-fac-overview > .k-caps) { color:#efbb64; }
  ${D} :where(.sx-fac-overview) { grid-template-rows:auto auto auto; align-content:start; }
  ${D} :where(.sx-fac-heroes) { padding-left:16px; border-left:1px solid #ffffff24; }
  ${D} :where(.sx-fac-intent) { border-top:1px solid #ffffff24; padding-top:12px; }
  ${D} :where(.orr-fac-orbit .orr-crest__rep.is-against) { color:#ff886b; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-overview > :is(.sx-fac-crest, .sx-fac-crest.is-authority)) { width:72px; top:0; right:-4px; left:auto; height:72px; }
}
@media (min-width:1101px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-fac-overview > .sx-fac-crest) { top:-14px; right:-8px; left:auto; width:112px; height:112px; }
}
@media (max-width:760px) {
  ${F} :where(.sx-fac-crest) { margin-bottom:18px; }
}

/* the standing figure */
${F} :where(.sx-fac-heroes) { flex-wrap:wrap; gap:16px 44px; align-items:last baseline; display:block; }
${F} :where(.sx-fac-heroes .k-hero) { background:none; border:0; border-image:none; padding:0; min-height:0; }
${F} :where(.sx-fac-heroes .k-hero__n) {
  font-family:var(--dp-face-numeral, "Archivo"); font-weight:300; font-variation-settings:"wdth" 100, "wght" 300; letter-spacing:-.01em;
}
${F} :where(.sx-fac-heroes .k-hero__n .sx-fac-tier) {
  font-stretch:112%; text-transform:uppercase; display:block; margin-bottom:6px; font-family:var(--dp-face-label, "Archivo");
  font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px; letter-spacing:.14em; color:rgb(236 230 216 / .62);
}
${F} :where(.sx-fac-heroes .k-hero__n.k-bad .sx-fac-tier) { color:var(--dp-danger, #ff5038); }
${F} :where(.sx-fac-heroes .k-hero:first-child .k-hero__n) { line-height:.92; font-size:clamp(72px, 10vh, 112px); color:#f3d178; }
${F} :where(.sx-fac-num.orr-counter .orr-counter__digit) { width:.56em; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac-heroes) { flex-wrap:nowrap; gap:8px 24px; }
  ${F} :where(.sx-fac-heroes .k-hero:first-child .k-hero__n) { font-size:64px; }
}
@media (min-height:801px) {
  ${F} :where(.sx-fac-heroes .k-hero:first-child .k-hero__n) { font-size:clamp(52px, 6vh, 68px); }
}
@media (min-width:1101px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-fac-heroes .k-hero) { align-items:flex-end; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-heroes .k-hero:first-child .k-hero__n) { text-align:right; font-size:30px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-heroes .k-hero__n) { font:400 clamp(44px, calc(4.6 * var(--rvw, 1vw)), 80px)/.9 var(--dp-face-stencil); color:#f7b83d; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-heroes .k-hero__n .sx-fac-tier) { margin-bottom:0; }
}

/* the standing scale and the contract ladder */
${F} :where(.sx-ladder__name--wrap) { min-width:0; white-space:normal; overflow:visible; text-overflow:clip; line-height:1.35; }
${F} :where(.sx-fac-ladder:not(.sx-fac-contracts) .sx-ladder) { display:none; }
${F} :where(.sx-fac-contracts .sx-ladder) { background:none; border:0; border-image:none; display:none; }
${F} :where(.sx-fac-contracts .sx-ladder__step) {
  grid-template-columns:56px minmax(0, 1fr); align-items:baseline; column-gap:14px; min-height:0; border:0; background:none; border-image:none;
  box-shadow:none; padding:5px 0;
}
${F} :where(.sx-fac-contracts .sx-ladder__min) {
  order:-1; font-stretch:112%; text-transform:uppercase; font-variant-numeric:tabular-nums; font-size:12px; text-align:left;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; letter-spacing:.08em;
  color:rgb(236 230 216 / .55);
}
${F} :where(.sx-fac-contracts .sx-ladder__step.is-reached .sx-ladder__min) { color:rgb(248 244 234); }
${F} :where(.sx-fac-contracts .sx-ladder__name) { font-size:12.5px; color:rgb(236 230 216 / .8); }
${F} :where(.sx-fac-contracts .sx-ladder__step.is-reached .sx-ladder__name) { color:rgb(248 244 234); }
${F} :where(.sx-fac-contracts .sx-ladder__step.is-next) { position:relative; margin-top:9px; }
${F} :where(.sx-fac-contracts .sx-ladder__step.is-next)::before {
  content:""; display:block; position:absolute; left:0; right:0; top:-5px; width:auto; height:1px; margin:0;
  background:linear-gradient(90deg, rgb(248 244 234 / .7), rgb(248 244 234 / 0));
}
${F} :where(.sx-fac-contracts .sx-ladder__step.is-next)::after {
  left:0; top:-13px; font-stretch:112%; text-transform:uppercase; content:"you are here"; display:block; position:absolute; width:auto; height:auto;
  font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; font-size:12px; letter-spacing:.06em;
  color:rgb(236 230 216 / .55); background:none;
}
${F} :where(.sx-fac-rung-next) { line-height:1.45; color:rgb(236 230 216 / .8); font-size:12.5px; margin-top:4px; max-width:64ch; }
${F} :where(.sx-fac__detail:has(.orr-standing.is-rung-ticks) .sx-fac-rung-next.is-on-scale) { display:block; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac-contracts .sx-ladder__step) { padding:2px 0; }
  ${F} :where(.sx-fac-contracts .sx-ladder__name) { font-size:12px; }
  ${F} :where(.sx-fac-rung-next) { font-size:12px; margin-top:2px; }
  ${F} :where(.sx-fac-ladder > .k-caps, .sx-fac-rung-next__more) { display:none; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-rung-next) { margin-top:-16px; }
}

/* next move, recent deeds, relations */
${F} :where(button.sx-fac-node) { font:inherit; --k-row-cols:minmax(0, 1fr) auto auto; }
${F} :where(.sx-fac-network__rows) { background:none; border:0; border-image:none; flex-basis:100%; }
${F} :where(.sx-fac-intent .k-sentence) { color:rgb(236 230 216 / .8); }
${F} :where(.sx-fac-network__rows > li) { display:block; }
${F} :where(.sx-fac-node)::after { display:none; }
${F} :where(.sx-fac-node .k-row__name) { color:rgb(248 244 234); font-size:12.5px; }
${F} :where(.sx-fac-node__kind) {
  font-stretch:112%; text-transform:uppercase; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
  font-weight:650; font-size:12px; letter-spacing:.14em;
}
${F} :where(.sx-fac-node__kind.k-good) { color:rgb(248 244 234); }
${F} :where(.sx-fac-node__kind.k-bad) { color:rgb(236 230 216 / .6); }
${F} :where(.sx-fac-node .k-row__num) { font-variant-numeric:tabular-nums; color:rgb(236 230 216 / .8); }
${F} :where(.sx-fac-node:is(:hover, :focus-visible)) { outline:none; }
${F} :where(.sx-fac-network__empty) { font-size:12.5px; color:rgb(236 230 216 / .6); flex-basis:100%; }
${F} :where(.sx-fac-network__toggle) {
  font-stretch:112%; font-family:var(--dp-face-label, "Archivo"); background:none; border:0; border-image:none; padding:3px 0; font-size:12px;
  font-weight:650; color:rgb(248 244 234); box-shadow:none; font-variation-settings:"wdth" 112, "wght" 650; min-height:30px; min-width:0; height:auto;
}
${F} :where(.sx-fac-network__toggle)::after { display:none; }
${F} :where(.sx-fac-network__toggle)::before { content:"› "; color:rgb(236 230 216 / .55); }
${F} :where(.sx-fac-network__toggle:is(:hover, :focus-visible)) { color:var(--dp-hand, #f2b950); outline:none; }
${F} :where(.sx-fac-network__toggle[aria-expanded="true"]) { color:var(--dp-hand, #f2b950); }
${F} :where(.sx-fac-legend) { margin:0 0 6px; }
${F} :where(.sx-fac-legend__k) { color:rgb(248 244 234); }
${F} :where(.sx-fac-legend .is-hostile) { color:rgb(255 80 56 / .85); }
${F} :where(.sx-fac-network) { flex-wrap:wrap; align-items:baseline; column-gap:18px; row-gap:2px; display:flex; }
${F} :where(.sx-fac-network > .sx-fac-treaty) { flex-basis:100%; min-width:0; }
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac-intent > .k-caps, .sx-fac-intent) { display:none; }
}
@media (min-width:1100px) and (min-height:660px) and (max-height:800px) {
  ${F} :where(.sx-fac-intent) { display:block; }
}

/* small parts */
${F} :where(.k-row) { font-size:13px; transition:background-color 120ms ease-out; background-image:none; }

/* next move, recent deeds, relations (later rules) */
${F} :where(.sx-fac-node) {
  grid-template-columns:minmax(0, 1fr) 56px 80px; align-items:baseline; column-gap:12px; text-align:left; background:none; border:0; border-image:none;
  padding:5px 0; font-size:12.5px; min-height:0; color:rgb(236 230 216 / .86); width:100%; box-shadow:none;
}

/* small parts (later rules) */
${F} :where(.sx-fac-overview > .k-caps) {
  align-self:end; grid-column:2; font-stretch:112%; font-size:12px; font-weight:650; font-family:var(--dp-face-label, "Archivo");
  font-variation-settings:"wdth" 112, "wght" 650;
}
${F} :where(.sx-fac__rail > * + *) { margin-top:calc(12px * var(--k-s)); }
${F} :where(.sx-fac-overview > * + *) { margin-top:0; }

/* who they are: crest, name, jurisdiction (later rules) */
${F} :where(.sx-fac-ident__name) { margin:calc(8px * var(--k-s)) 0 0; max-width:none; margin-top:6px; }

/* small parts (later rules) */
${F} :where(.sx-fac__detail .k-caps + .k-rows, .sx-fac__detail .k-caps + .k-sentence) { margin-top:calc(12px * var(--k-s)); }
${F} :where(.sx-fac__detail .k-caps) {
  font-stretch:112%; font-size:12px; font-weight:650; font-family:var(--dp-face-label, "Archivo"); font-variation-settings:"wdth" 112, "wght" 650;
}
${F} :where(.sx-fac-ident__name .sf-entity-link:is(:hover, :focus-visible)) {
  text-underline-offset:6px; text-decoration:underline 1px rgb(236 230 216 / .45); outline:none !important;
}
${F} :where(.sx-fac__detail) { grid-template-columns:1fr; display:grid; gap:14px; margin-top:16px; }
${F} :where(.sx-fac-contracts .k-row__sub) {
  font-stretch:112%; text-transform:uppercase; color:rgb(236 230 216 / .5); font-family:var(--dp-face-label, "Archivo");
  font-variation-settings:"wdth" 112, "wght" 650; font-weight:650; letter-spacing:.14em;
}
${F} :where(.sx-fac-node .k-row__num .k-row__sub) { color:rgb(236 230 216 / .55); }
${F} :where(.sx-fac-node:is(:hover, :focus-visible) .k-row__name) { color:var(--dp-hand, #f2b950); }
${F} :where(.sx-fac-contracts > .k-caps) { display:none; }

/* next move, recent deeds, relations (later rules) */
@media (min-width:1100px) and (min-height:660px) and (max-height:800px) {
  ${F} :where(.sx-fac-intent > .k-caps) { display:block; }
}

/* small parts (later rules) */
${F} :where(.k-row:is(.is-active, .is-selected, [aria-selected="true"], [aria-current="true"])) {
  background:var(--dp-fin-sheen), rgb(242 185 80 / .14); border-bottom-color:transparent; border-radius:2px;
  box-shadow:inset 0 1px 0 rgb(255 236 196 / .18);
}
${F} :where(.k-row:not(.k-row--static):not(.is-active):not(.is-selected):is(:hover, :focus-visible)) { background:rgb(255 255 255 / .05); }

/* the powers: the rail and its rows (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-row) {
    border:0; border-top:1px solid rgb(243 234 214 / .13); border-radius:0; padding:4px 12px; font-size:16px;
    min-height:clamp(34px, calc(4.5 * var(--rvh, 1vh)), 48px); box-shadow:none; font-weight:700; background:none; color:#f3ead6;
  }
  ${D} :where(.sx-fac-row:hover) { background:rgb(243 234 214 / .09); }
  ${D} :where(.sx-fac-row:is(.is-active, .is-selected)) { background:#f7b83d; color:#110f0a; }
}

/* small parts (later rules) */
${F} :where(:is(.dp-work__index, .dp-work__stage).dp-frame__scroll) { background:transparent; border-radius:0; }
${F} :where(.dp-work__index.dp-frame__scroll) { border:0; border-right:1px solid rgb(255 255 255 / .08); }

/* the powers: the rail and its rows (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac__rail) { background:rgb(8 10 13 / .87); border:0; box-shadow:0 18px 40px rgb(0 0 0 / .45); padding:16px 20px; }
}

/* small parts (later rules) */
${F} :where(:is(.fh-legend, .k-caps, .k-62, dt, th):not(.k-word, button, h1, h2, h3, h4, h5, h6, [class*="__name"], [class*="-name"], strong, b)) {
  color:rgb(242 240 234 / .64);
}
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac__detail > * + *) { margin-top:8px; }
}

/* next move, recent deeds, relations (later rules) */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac-network) { margin-top:6px; }
}
@media (min-height:801px) {
  ${F} :where(.sx-fac__detail .sx-fac-network) { margin-top:8px; }
}

/* small parts (later rules) */
@media (min-width:651px) and (max-height:800px), (max-height:600px) {
  ${F} :where(.sx-fac__detail) { gap:6px; }
  ${F} :where(.sx-fac-overview > * + *) { margin-top:4px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-row:is(.is-active, .is-selected) *) { color:#110f0a; }
  ${D} :where(.sx-fac__detail :is(p, li, span, summary):not(.k-caps, svg *)) { font-size:15px; }
}
@media (min-height:801px) {
  ${F} :where(.sx-fac-reading .sx-fac-overview > * + *) { margin-top:7px; }
}

/* the standing figure (later rules) */
@media (min-height:801px) {
  ${F} :where(.sx-fac-overview .sx-fac-heroes) { margin-top:6px; }
}
@media (min-width:1101px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-fac-overview) { display:grid; grid-template-columns:minmax(0, 1fr) auto; column-gap:14px; }
  ${D} :where(.sx-fac-overview > .sx-fac-heroes) { grid-column:2; grid-row:1 / 3; text-align:right; margin:0; }
  ${D} :where(.sx-fac-overview > :is(.k-caps,.sx-fac-ident__name)) { grid-column:1; min-width:0; }
  ${D} :where(.sx-fac-ident__name .sf-entity-link) { font-size:clamp(26px,2.35vw,34px); overflow-wrap:anywhere; }
}
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-heroes) { grid-row:1 / 3; margin:0; }
}
@media (max-width:800px) and (max-height:640px) {
  ${D} :where(.sx-fac-heroes) { grid-row:2; }
}

/* small parts (later rules) */
@media (min-height:801px) {
  ${F} :where(.sx-fac-overview .sx-fac__detail) { gap:9px; margin-top:8px; }
  ${F} :where(.sx-fac__detail .k-caps) { line-height:1.3; }
}

/* the powers: the rail and its rows (later rules) */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac__rail > .k-caps) { padding:0 0 10px; margin:0; }
}

/* small parts (later rules) */
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-overview > * + *) { margin-top:0; }
}

/* who they are: crest, name, jurisdiction (later rules) */
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-ident__name) { grid-column:1; grid-row:2; margin-top:2px; font-size:20px; }
}
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-ident__name) {
    font:400 clamp(30px, calc(3 * var(--rvw, 1vw)), 54px)/.96 var(--dp-face-stencil); letter-spacing:0; color:#f6f1e4; text-transform:uppercase;
    padding:0; margin:6px 0 10px;
  }
}

/* small parts (later rules) */
@media (max-width:1100px) and (max-height:640px) {
  ${D} :where(.sx-fac-overview > .k-caps) { grid-row:1; grid-column:1; margin:0; }
  ${D} :where(.sx-fac__detail) { grid-row:3; margin-top:2px; row-gap:2px; }
}
@media (min-width:1101px) and (min-height:601px) and (max-height:800px) {
  ${D} :where(.sx-fac-overview > .sx-fac__detail) { margin-top:14px; }
}
@media (max-width:800px) and (max-height:640px) {
  ${D} :where(.sx-fac-overview > .k-caps) { grid-column:1 / -1; }
}
@media (max-width:960px), (max-height:540px) and (pointer:coarse) {
  ${P} > :where(*) { flex:none; min-width:0; max-height:none; max-width:100%; height:auto; }
}

/* Keep the reading together at laptop height. Leave room for the expanded relation list to scroll. */
@media (min-width:1100px) and (min-height:640px) {
  ${D} :where(.sx-fac-overview) { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px 14px; }
  ${D} :where(.sx-fac-overview > :is(.k-caps,.sx-fac-ident__name)) { grid-column:1; min-width:0; margin:0; }
  ${D} :where(.sx-fac-overview > .sx-fac-ident__flag) { grid-column:1 / -1; margin:0; }
  ${D} :where(.sx-fac-overview > .sx-fac-heroes) { grid-column:2; grid-row:1 / 3; text-align:right; margin:0; }
  ${D} :where(.sx-fac-overview > .sx-fac__detail) { margin-top:4px; gap:12px; }
  ${D} :where(.sx-fac-intent > *, .sx-fac-network > *) { margin-block:0; }
  ${D} :where(.sx-fac-intent .k-sentence) { margin-top:6px; }
  ${D} :where(.sx-fac-network__toggle) { color:#f5c673; min-height:30px; }
  ${D} :where(.sx-fac-ident__name .sf-entity-link) { text-wrap:balance; }
  ${D} :where(.sx-fac-row__crest) { display:flex; }
  ${D} :where(.sx-fac__rows .sx-fac-row) { display:grid; grid-template-columns:24px minmax(0,1fr) auto; align-items:center; gap:8px; }
}
@media (max-height:540px) and (orientation:landscape) {
  ${P} { display:grid; grid-template-columns:minmax(205px,34%) minmax(0,1fr); align-items:start; gap:12px; }
  ${P} > :where(.sx-fac__rail) { display:flex; padding:0; background:#0b1119eb; }
  ${P} :where(.sx-fac__rail > .k-caps, .orr-fac-orbit, .sx-fac-crest, .sx-fac-row__bar) { display:none; }
  ${P} :where(.sx-fac__rows) { margin:0; padding:0; max-height:calc(100dvh - 150px); mask-image:none; }
  ${P} :where(.sx-fac__rows .sx-fac-row) { display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:7px; align-items:center; min-height:46px; padding:6px 8px; }
  ${P} :where(.sx-fac-row__name) { white-space:normal; line-height:1.15; }
  ${P} :where(.sx-fac-row__crest) { display:flex; }
  ${P} :where(.sx-fac-row.is-active *) { color:#ffe3a8; }
  ${P} :where(.sx-fac__rows .sx-fac-row.is-active) { background:#382b17; box-shadow:inset 3px 0 #f7b83d; }
  ${P} :where(.sx-fac__stage) { display:block; padding:0; }
  ${P} :where(.sx-fac-reading) { padding:12px; background:linear-gradient(120deg,#18232b,#080e14); border-top:2px solid #d7a457; max-height:calc(100dvh - 150px); overflow:auto; }
  ${P} :where(.sx-fac-overview) { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 12px; }
  ${P} :where(.sx-fac-overview > :is(.k-caps,.sx-fac-ident__name)) { grid-column:1; margin:0; }
  ${P} :where(.sx-fac-overview > .sx-fac-heroes) { grid-column:2; grid-row:1 / 3; margin:0; text-align:right; }
  ${P} :where(.sx-fac-num) { font-size:30px; color:#ffcb67; }
  ${P} :where(.sx-fac__detail) { margin-top:0; gap:6px; }
  ${P} :where(.sx-fac-ladder) { margin:0; }
  ${P} :where(.sx-fac-overview > .k-caps) { color:#f3c579; }
  ${P} :where(.sx-fac-ident__name .sf-entity-link) { font-size:20px; }
}
`;

export function injectOrreryStationFactions(doc = globalThis.document) {
  if (!doc?.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, STYLE_ID, buildStyles);
}
