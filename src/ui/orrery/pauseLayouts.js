import { ensureStyle } from '../kit/style.js';
import { menuHatch, MENU_PRINT_TOKENS } from './menuPrint.js';
import { injectOrrery } from './tokens.js';

const P = '#screens > .of-pause.orr-pause';
const B = P + ' .sf-pause-brief';
const L = P + ' .sf-pause-words';
const F = P + ' .sf-pause-foot';

// Single-stroke marks stay legible from a 17px Adventure row to a 40px Swarm key.
const icons = Object.entries({
  settings: 'M3 7h4m6 0h8M3 17h8m6 0h4M7 4h6v6H7zm4 10h6v6h-6z',
  spark: 'M9 3h6v6H9zM3 16h6v5H3zm12 0h6v5h-6zM12 9v4m-6 3v-3h12v3',
  help: 'M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3v.5M5 3 2 6v12l3 3h14l3-3V6l-3-3z',
  ledger: 'M3 21V10h4v11m3 0V4h4v17m3 0v-8h4v8',
  scan: 'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  install: 'M12 3v12m-6-6 6 6 6-6M3 15v6h18v-6',
  back: 'M21 12H4m7-7-7 7 7 7',
  missions: 'M6 4H4v17h16V4h-2M9 3h6v4H9zm-1 9h8m-8 4h5',
  shipworks: 'M12 2 3 19l9-3 9 3zM12 11v8',
  route: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
  hail: 'M4 9a8 8 0 0 1 16 0M7 9a5 5 0 0 1 10 0M12 7a2 2 0 1 0 0 4 2 2 0 1 0 0-4M12 11l-4 10m4-10 4 10M10 17h4',
  find: 'M16 16l5 5M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0',
  info: 'M12 6 3 4v15l9 2 9-2V4zM12 6v15',
  ready: 'M6 3h12v6a6 6 0 1 1-12 0zM6 5H2q0 6 5 6M18 5h4q0 6-5 6m-5 4v6m-5 0h10',
}).map(([name, d]) => {
  const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="' + d + '" stroke="black" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="square"/></svg>';
  return L + ' [data-icon="' + name + '"]::before { mask-image:url("data:image/svg+xml,' + encodeURIComponent(mark) + '") !important; }';
}).join('\n');

export const PAUSE_LAYOUT_CSS = `
/* Photo controls are siblings of Pause. */
body.k-photo #screens > .sf-photo-bar {
  display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:12px 16px;
  max-width:calc(100vw - 2 * var(--k-margin)); pointer-events:auto; }
body.k-photo .sf-photo-control { display:inline-flex; align-items:center; gap:8px; margin:0; white-space:nowrap; }
body.k-photo .sf-photo-control input { width:clamp(90px, 12vw, 144px); margin:0; }

${P} { ${MENU_PRINT_TOKENS} }
@layer screens {
${P} {
  --pause-title:min(8vw,12vh);
  --pause-row:clamp(44px,8vh,90px);
  --pause-word:clamp(17px,min(2vw,3.5vh),36px);
  --pause-space:3vh;
  display:grid !important; grid-template-areas:"head brief" "body brief" "foot foot" !important;
  grid-template-columns:minmax(0, 1fr) minmax(0, 48%) !important;
  grid-template-rows:auto minmax(0, 1fr) auto !important;
  gap:var(--pause-space) 4vw !important; padding:6vh 5vw 3vh !important; overflow:hidden !important;
  isolation:isolate; background:#070a0c !important; font-variant-numeric:tabular-nums; }
${P} .sf-pause-hull {
  position:absolute; left:42%; top:27%; width:54%; height:54%; object-fit:contain;
  pointer-events:none; filter:drop-shadow(0 3vh 1.3vh #000c); }
${P}[data-pause-mode="swarm"] .sf-pause-brief { align-self:end; }
${P}[data-pause-mode="swarm"] .sf-pause-hull { top:18%; }
${P}[data-pause-mode="swarm"][data-pause-page="home"] { --pause-row:clamp(52px,10vh,100px); }
${P}[data-pause-page="more"] { --pause-word:clamp(16px,2.6vh,26px); --pause-row:clamp(44px,6vh,68px); }
${P} > .dp-frame__head { overflow:visible !important; max-height:none !important; }
${P} .dp-title { display:block !important; margin:0 !important; padding:0 !important; }
${P} .dp-title__rule { display:none !important; }
${P} .dp-title__name {
  display:flex !important; align-items:center; gap:.23em; width:fit-content; margin:0 !important;
  font:800 var(--pause-title)/1 var(--menu-stamp) !important; letter-spacing:-.015em !important;
  color:var(--menu-bone) !important; text-shadow:none !important; text-transform:uppercase !important; }
html[data-sf-mobile="1"] ${P} .dp-title__name::after {
  content:""; width:1.12em; height:1.12em; margin-block:-.06em; flex:none;
  mask:var(--menu-tag) center / contain no-repeat; background:var(--menu-yellow); transform:rotate(13deg); }
${P} .sf-pause-berth:not([hidden]) { margin:6px 0 0 !important; color:var(--menu-faint); }
${P} .dp-frame__body { grid-template-columns:minmax(0, 1fr) !important; min-height:0; }
${P} .dp-frame__col {
  width:min(100%, max(370px, 34vw), 660px); overflow:hidden auto !important;
  padding:0 !important; scroll-padding:4px; scrollbar-color:var(--menu-yellow) transparent; }
${P} [role="navigation"] { flex:none !important; width:100%; padding:0; gap:0; }
${L} {
  display:flex !important; flex-direction:column !important; flex-wrap:nowrap !important;
  width:100% !important; gap:0 !important; padding:0 !important; margin:0 !important; list-style:none; }
${L} > li:has(> button[hidden]) { display:none !important; }
${L} > li { display:block !important; width:100% !important; flex:none !important; position:relative; margin:0; isolation:isolate; }
${L} > li:has(.dp-lit__item--danger):not(:has(.dp-lit__item--danger) + li) {
  margin-top:calc(var(--pause-row) * .32); }
${L} > li:has(.dp-lit__item--danger):not(:has(.dp-lit__item--danger) + li)::after {
  content:""; position:absolute; bottom:calc(100% + var(--pause-row) * .16); left:5%; width:89%; height:1px;
  background:linear-gradient(90deg, var(--menu-rule), transparent); }
${L} .dp-lit__item {
  position:relative !important; display:flex !important; align-items:center !important;
  justify-content:flex-start !important; gap:.72em !important;
  min-height:var(--pause-row) !important; width:100% !important; box-sizing:border-box !important;
  height:auto !important; padding:4px 8% 4px 5% !important; margin:0 !important;
  font:730 var(--pause-word)/1.12 var(--dp-face-display, "Archivo") !important;
  font-variation-settings:"wdth" 103,"wght" 730 !important;
  text-align:left !important; white-space:normal !important; text-transform:uppercase !important;
  letter-spacing:.015em !important; color:var(--menu-bone) !important; text-shadow:none !important;
  background:none !important; box-shadow:none !important; border:none !important; border-radius:0 !important;
  transform:none !important; transition:color 90ms ease-out !important; cursor:pointer; }
${L} .dp-lit__item::before {
  content:"" !important; position:static !important; display:block !important;
  margin:0 !important; flex:none; width:1.12em !important; height:1.12em !important;
  mask:var(--k-icon) center / contain no-repeat; background:currentColor !important; opacity:.78; }
${icons}
${L} .dp-lit__item--primary::before { mask:none; clip-path:polygon(15% 2%, 95% 50%, 15% 98%); opacity:1; }
${L} .dp-lit__item--danger::before { mask:none; clip-path:polygon(13% 0,50% 36%,87% 0,100% 13%,64% 50%,100% 87%,87% 100%,50% 64%,13% 100%,0 87%,36% 50%,0 13%); }
${L} .dp-lit__item:not([data-hint])::after { display:none !important; }
${L} .dp-menu__label { font:inherit !important; letter-spacing:inherit !important; text-transform:inherit !important; color:inherit !important; }
${L} .dp-lit__item[data-hint]::after { content:attr(data-hint) / "" !important; }
${L} .dp-kbd, ${L} .dp-lit__item[data-hint]::after, ${F} .sf-pause-key {
  position:static !important; display:inline-grid !important; place-items:center; margin:0 0 0 auto !important;
  min-width:1.72em !important; width:auto !important; min-height:1.45em !important; height:auto !important;
  padding:.08em .34em !important; box-sizing:border-box; flex:none; color:inherit !important;
  background:none !important; box-shadow:none !important; border:1px solid currentColor !important;
  border-radius:3px !important; opacity:.76 !important; font:500 clamp(12px, 1.55vh, 17px)/1 var(--menu-code) !important;
  letter-spacing:0 !important; text-transform:uppercase !important; text-shadow:none !important; transform:none !important; translate:none !important; }
${L} .dp-lit__item[aria-disabled="true"] { color:var(--menu-faint) !important; cursor:default; }

/* Solid paint marks the action Enter or the pad will activate. Hover is a lighter wash. */
${L} > li::before {
  content:"" !important; display:block !important; pointer-events:none; position:absolute; inset:0; z-index:-1;
  background:var(--menu-swipe) left center / 100% 100% no-repeat; transform-origin:left center; }
${L} > li:has(button:focus), ${L}:not(:focus-within) > li:first-child { --paint:1; }
@media (hover:hover) {
  ${L}:focus-within > li:has(button:hover:not(:focus,[aria-disabled="true"]))::before { opacity:.14; }
  ${L}:focus-within > li:has(button:hover:not(:focus,[aria-disabled="true"])) { --rest:var(--menu-yellow); }
}
${L} > li:has([aria-disabled="true"]) { --paint:0 !important; }
${L} > li::before { opacity:var(--paint, 0); transform:scaleX(calc(.92 + .08 * var(--paint, 0))); }
${L} > li .dp-lit__item:not([aria-disabled="true"]) {
  color:color-mix(in srgb, var(--rest, var(--menu-bone)), var(--menu-ink) calc(100% * var(--paint, 0))) !important; }
${L} > li:has(.dp-lit__item--danger) { --rest:#ff9a80; }
${L} .dp-lit__item:focus-visible { outline:none !important; }
${L} button[aria-disabled="true"]:focus-visible { outline:2px solid currentColor !important; outline-offset:-3px !important; }
html:not(.sf-reduce-motion) ${L} > li::before { transition:transform 165ms cubic-bezier(.18,1.4,.32,1); }
html:not(.sf-reduce-motion) ${L} .dp-lit__item::before {
  transition:scale 165ms cubic-bezier(.2,1.6,.32,1), translate 165ms ease-out; }
html:not(.sf-reduce-motion) ${L} .dp-lit__item:not([aria-disabled="true"]):is(:focus,:hover)::before {
  translate:3px 0; scale:1.13; }
html:not(.sf-reduce-motion) ${L} > li:has(button:active:not([aria-disabled="true"]))::before {
  transform:scale(.975,.9); transition-duration:55ms; }
html:not(.sf-reduce-motion) ${P}.sf-screen--arriving .sf-pause-brief {
  animation:sf-brief-in 265ms cubic-bezier(.16,.9,.26,1) 65ms backwards; }
@keyframes sf-brief-in { from { opacity:0; translate:18px 0; } }

/* A live flight brief set like the stencilled manifest on a ship's hull. */
${B} {
  grid-area:brief; position:relative !important; align-self:start; justify-self:end; width:100%;
  max-width:none !important; max-height:39vh; overflow:auto; display:flex !important; flex-direction:column; gap:0 !important;
  margin:0 !important; padding:1.8vh 2vw !important; box-sizing:border-box; isolation:isolate; border:0 !important; background:linear-gradient(100deg,#060a0ef5,#060a0ed6 72%,transparent) !important;
  box-shadow:none !important; text-align:left; }
${B} > * { flex:none; margin:0 !important; padding:0 !important; background:none !important; border:none !important; }
${B} > .dp-etch:first-child {
  display:flex; align-items:center; gap:14px; color:var(--menu-yellow) !important;
  font:500 clamp(13px,1.7vh,18px)/1.4 var(--menu-code) !important; text-transform:uppercase !important;
  letter-spacing:.11em !important; margin-bottom:1.5vh !important; }
${B} > .dp-etch:first-child::after { content:""; flex:1; height:8px; background:${menuHatch('var(--menu-yellow)')}; }
${B} .sf-journal-strip { display:grid !important; gap:6px; margin:0; text-align:left; text-wrap:pretty; }
${B} .sf-journal-strip__now { text-wrap:balance; color:var(--menu-bone) !important; font:780 clamp(22px, 3.4vh, 42px)/1.12 var(--dp-face-display) !important; }
${B} .sf-journal-strip__now::after { content:none !important; }
${B} .sf-journal-strip__next, ${B} .dp-copy {
  font:550 clamp(16px,2vh,23px)/1.35 var(--menu-type) !important; color:var(--menu-bone) !important; }
${B} .dp-copy { margin-top:1vh !important; }
${B} .dp-copy--fine { color:#c9cac5 !important; font-size:clamp(14px,1.78vh,20px) !important; letter-spacing:0 !important; }
${B} .sf-held-ranks:not([hidden]) {
  order:1; display:grid !important; grid-template-columns:repeat(auto-fit,minmax(min(100%,172px),1fr));
  margin-top:2vh !important; gap:10px 2vw !important; }
${B} .sf-held-ranks__item { display:flex !important; gap:9px !important; }
${B} .sf-held-ranks__name { margin-right:auto !important; color:var(--menu-bone) !important; font:650 clamp(15px,1.8vh,20px)/1.2 var(--menu-type) !important; }
${B} .sf-held-ranks__rank { color:var(--menu-yellow) !important; font:500 clamp(15px,1.8vh,20px)/1 var(--menu-code) !important; }
${B} .sf-held-ranks__pip { width:clamp(8px,.75vw,14px) !important; height:10px !important; transform:skew(-14deg) !important; background:#ffffff36 !important; border:none !important; border-radius:0 !important; }
${B} .sf-held-ranks__pip[data-held="1"] { background:var(--menu-yellow) !important; }

${F} { display:flex !important; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px;
  border-top:1px solid var(--menu-rule); padding:2vh 0 0 !important; margin:0 !important; }
${F} .sf-pause-foot__keys { display:flex !important; gap:0 !important; padding:0; border:none !important; flex-wrap:wrap; align-items:center; }
${F} .sf-pause-key { margin:0 8px 0 0 !important; color:var(--menu-bone) !important; }
${F} .sf-pause-key-verb { font:600 clamp(14px,1.8vh,19px)/1.2 var(--menu-type) !important; letter-spacing:0 !important;
  text-transform:none !important; color:var(--menu-bone) !important; margin-right:2vw !important; }
${F} [data-role="version"] { margin:0 0 0 auto !important; font:500 clamp(12px,1.45vh,16px)/1.2 var(--menu-code) !important;
  text-transform:none !important; color:var(--menu-faint) !important; letter-spacing:0 !important; }
@media (max-width:1000px), (max-height:600px) {
  ${P} { padding:4vh 4vw 3vh !important; --pause-space:2vh; grid-template-columns:1fr 42% !important; }
  ${F} .sf-pause-foot__keys { row-gap:6px !important; }
  ${F} [data-role="version"] { font-size:12px !important; }
}
@media (min-width:681px) and (max-height:520px) {
  ${P} { --pause-title:34px; --pause-space:1vh; --pause-row:44px; padding:2vh 4vw !important; }
  ${B} { max-height:46vh; }
  ${P} .sf-pause-hull { top:38%; }
  ${P}[data-pause-mode="swarm"] .sf-pause-hull { top:3%; }
  ${P}[data-pause-mode="swarm"] .sf-pause-brief { margin-bottom:6vh !important; }
  ${B} .sf-held-ranks:not([hidden]) { grid-template-columns:1fr 1fr; gap:8px 16px !important; }
  ${B} .sf-held-ranks__pip { width:6px !important; }
  html[data-sf-mobile="1"] ${P} { grid-template-areas:"head brief" "body brief" !important; grid-template-rows:auto minmax(0,1fr) !important; --pause-title:36px; }
  html[data-sf-mobile="1"] ${F} { display:none !important; }
  html[data-sf-mobile="1"] ${P}[data-pause-page="more"] .dp-frame__body { grid-column:1 / -1 !important; }
  html[data-sf-mobile="1"] ${P}[data-pause-page="more"] .dp-frame__col { width:100%; }
  html[data-sf-mobile="1"] ${P}[data-pause-page="more"] .sf-pause-brief,
  html[data-sf-mobile="1"] ${P}[data-pause-page="more"] .sf-pause-hull { display:none !important; }
  html[data-sf-mobile="1"] ${P}[data-pause-page="more"] .sf-pause-words {
    display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)); background:#070b10cc; }
  html[data-sf-mobile="1"] ${L} > li { margin:0 !important; }
  html[data-sf-mobile="1"] ${L} > li::after { display:none; }
  html[data-sf-mobile="1"] ${P}[data-pause-mode="swarm"] .sf-pause-brief { margin-bottom:0 !important; }
}
/* An Adventure pause has more actions than Swarm. Give the navigation
   its own two columns on short glass and keep the mission on the right. */
@media (min-width:681px) and (max-height:520px) {
  html[data-sf-mobile="1"] ${P}:not([data-pause-mode="swarm"]):not([data-pause-page="more"]) {
    grid-template-columns:minmax(0, 1.55fr) minmax(0, 1fr) !important;
    padding:12px 3vw !important; --pause-word:clamp(13px,1.75vw,16px);
  }
  html[data-sf-mobile="1"] ${P} .dp-frame__col { width:100%; }
  html[data-sf-mobile="1"] ${P}:not([data-pause-mode="swarm"]) .sf-pause-words {
    display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)); gap:5px !important;
  }
  html[data-sf-mobile="1"] ${P}:not([data-pause-mode="swarm"]) .sf-pause-words > li {
    min-width:0; background:rgb(6 14 22 / .78); box-shadow:inset 0 0 0 1px #b4d6ee26;
  }
  html[data-sf-mobile="1"] ${P}:not([data-pause-mode="swarm"]) .sf-pause-words > li:has(.dp-lit__item--primary) {
    grid-column:1 / -1; font-size:17px;
  }
  html[data-sf-mobile="1"] ${P}:not([data-pause-mode="swarm"]) .sf-pause-words .dp-lit__item {
    min-height:46px !important; padding:6px 10px !important; gap:8px !important; height:100% !important;
  }
}
@media (max-width:680px) {
  ${P} { grid-template-columns:minmax(0,1fr) !important; grid-template-areas:"head" "brief" "body" "foot" !important;
    grid-template-rows:auto minmax(0,max-content) minmax(0,1fr) auto !important; padding:4vh 5vw 2vh !important;
    background:linear-gradient(100deg,#070b10f7,#070b10bd) !important; }
  ${P} .sf-pause-hull { display:none; }
  ${B} { max-height:29vh; justify-self:start; }
  ${B} .sf-held-ranks:not([hidden]) { grid-template-columns:1fr 1fr; gap:6px 14px !important; }
  ${B} .sf-held-ranks__item { gap:5px !important; }
  ${B} .sf-held-ranks__pip { width:6px !important; }
  ${L} .dp-lit__item { min-height:44px !important; }
  ${P} .dp-frame__col { width:100%; }
  ${F} [data-role="version"] { margin:0 !important; }
}
/* Where more actions are below the fold, fade the scroll edge. At the end the exit
   action is fully opaque. A list that fits never starts this scroll timeline. */
@supports (animation-timeline:scroll(self)) {
  ${P} .dp-frame__col {
    animation:pause-edges linear both; animation-timeline:scroll(self);
    mask-size:100% calc(100% + 24px); mask-repeat:no-repeat; }
  @keyframes pause-edges {
    from, to { mask-image:linear-gradient(transparent, #000 24px, #000 calc(100% - 24px), transparent); }
    from { mask-position:0 100%; }
    to { mask-position:0 0; }
  }
}
@media (any-pointer:coarse) { ${L} .dp-lit__item { min-height:44px !important; } }
html[data-sf-mobile="1"] ${F} .sf-pause-foot__keys,
html[data-sf-mobile="1"] ${L} .dp-lit__item[data-hint]::after,
html[data-sf-mobile="1"] ${L} .dp-kbd { display:none !important; }
@media (forced-colors:active) {
  ${L} .dp-lit__item:focus-visible { outline:3px solid Highlight !important; outline-offset:-3px !important; }
  ${B} .sf-held-ranks__pip { border:1px solid ButtonText !important; }
  ${B} .sf-held-ranks__pip[data-held="1"] { forced-color-adjust:none !important; background:Highlight !important; }
}
}
`;

export function injectPauseLayouts(doc = globalThis.document) {
  if (!doc?.head || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return;
  injectOrrery(doc);
  ensureStyle(doc, 'sf-orrery-pause-layouts', PAUSE_LAYOUT_CSS);
}
