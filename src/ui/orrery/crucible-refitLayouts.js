import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { placeUrl } from '../placeBackdrop.js';

const lift = runtimeAssetUrl('assets/ui/generated/run-over/service-lift-x3.webp', import.meta.url);
const bay = placeUrl('refit-bay');
const root = 'html body #screens > .k-screen.sf-workshop';
export const REFIT_CSS = `
${root} {
  /* The screen manager shows every screen with an inline grid, so only !important keeps the deck its width. */
  display:block !important; padding:0; overflow:hidden; color:#faf6eb;
  /* The centre of the painted cradle is halfway across the bay, 55% down. */
  --cradle-x:75vw;
  font:650 clamp(16px,1.35vw,24px)/1.15 var(--dp-face-read,"Instrument Sans",sans-serif);
  --face:var(--dp-face-stencil,"SpaceFace Stencil",sans-serif);
  --gold:#ffbf37;
}
/* A window too small to hang the room keeps its picture. The game's own screen wash would black it out. */
${root}:not(:has(.sf-place)) { background:linear-gradient(90deg,#070e14 40%,#070e14bf 52%,transparent 66%),
    #070e14 url("${bay}") calc(var(--cradle-x) - 50vw) 50% / 100vw auto no-repeat !important }
${root}.is-door { background:#070e14 url("${lift}") center / cover no-repeat !important }
/* screenRooms.js hangs the refit bay: slide it until its cradle sits under the ship, clear of the choices. */
${root}[data-room]:not(.is-door) .sf-place__fit { transform:translateX(calc(var(--cradle-x) - 50vw)) }
${root}[data-room]:not(.is-door) .sf-place__shade { background:linear-gradient(90deg,#07090c 26%,rgb(7 9 12 / .82) 40%,transparent 60%) !important }
${root}:has(.sf-place) .bench-deck { background:none }
${root}::before,${root}::after,${root} [hidden]{ display:none!important }
.sf-workshop .lift-ship{ position:absolute; left:var(--cradle-x); top:54%; transform:translate(-50%,-50%); width:min(24vw,43vh); filter:drop-shadow(6px 10px 9px #000c); }
.sf-workshop .bench-deck { position:relative; box-sizing:border-box; height:100%; width:56%; padding:5vh 3.6vw 4vh;
  display:flex; flex-direction:column; gap:1.5vh; background:linear-gradient(90deg,#040c12b8,#04101a86 85%,transparent); }
.sf-workshop .bench-head { display:flex; align-items:baseline; justify-content:space-between; margin-bottom:2vh }
${root} .bench-title { margin:0; color:white; font:400 min(5.65vw,10vh)/1 var(--face) !important;
  text-transform:uppercase !important; letter-spacing:-.01em !important; }
.sf-workshop .bench-wallet { color:var(--gold); font-size:1.4em }
.sf-workshop button { border:0; border-radius:0; background:transparent; color:inherit; font:inherit; cursor:pointer; touch-action:manipulation; position:relative }
.sf-workshop button:hover:not(:disabled),.sf-workshop button:focus-visible { background-color:#fac85a1a; color:#ffcd57 }
.sf-workshop button:focus-visible { outline:3px solid #ffbd32; outline-offset:-3px }
.sf-workshop .bench-rows { display:flex; flex-direction:column; overflow:auto; }
.sf-workshop .bench-line { display:grid; grid-template-columns:16% 7% 1fr 7%; border-top:1px solid #dfdace55; align-items:stretch }
.sf-workshop .bench-label { align-self:center; text-transform:uppercase; font:normal .88em var(--face); color:#bebdb2 }
.sf-workshop .bench-arrow { font:600 2.1em/1 sans-serif; color:var(--gold); padding:0 }
.sf-workshop .bench-arrow:disabled { visibility:hidden }
.sf-workshop .bench-action { display:flex; align-items:center; justify-content:space-between; gap:.5em; padding:.55em; text-align:left; min-height:8.5vh }
.sf-workshop .bench-action strong { font-size:1.15em; text-wrap:balance }
.sf-workshop .bench-action span { font-size:.87em; color:#ffcf63; text-align:right; white-space:nowrap }
.sf-workshop .bench-action[aria-disabled=true] span { color:#c2c4be }
.sf-workshop .bench-patch,.sf-workshop .bench-sale { margin:0 7% 0 23%; min-height:6.2vh; border-top:1px dashed #d2d6ca44; color:#87e9e4; font-size:.88em }
.sf-workshop .bench-note { color:#f2e4c9; font-size:.87em }
.sf-workshop .bench-launch { display:flex; align-items:center; justify-content:space-between; flex:none; order:5; margin-top:auto; background:linear-gradient(90deg,transparent 1.4vw,var(--gold) 1.4vw),
  repeating-linear-gradient(-45deg,#100f09 0 7px,var(--gold) 7px 14px);
  color:#141106; padding:0 2.6vw; height:9vh; min-height:48px; font:normal 1.3em var(--face); text-transform:uppercase; text-align:left;
  clip-path:polygon(0 0,98% 0,100% 18%,100% 100%,2% 100%,0 82%); }
.sf-workshop .bench-launch:is(:hover,:focus,:focus-visible):not(:disabled) { color:#171105; outline:3px solid white; outline-offset:-4px; --gold:#ffcd57 }
.sf-workshop .bench-key { border:1px solid #12121366; background:#12121312; border-radius:3px; padding:5px 7px;
  font:600 12px/1 var(--dp-face-read); text-transform:none; letter-spacing:0; }
.sf-workshop .bench-key::before { content:attr(data-keycap) }
.sf-workshop .bench-launch:disabled { opacity:.65 }
@media (max-aspect-ratio: 6/5) {
  ${root}:not(:has(.sf-place)) { font-size:17px; background:linear-gradient(0deg,#070e14 72%,transparent 84%),
    linear-gradient(90deg,#070e14 calc(79vw - 38vh),transparent calc(79vw - 14vh)),
    #070e14 url("${bay}") calc(79vw - 39vh) -14vh / auto 44vh no-repeat !important }
  .sf-workshop .bench-deck { width:100%; padding:4vh 5vw; background:none; gap:1vh }
  .sf-workshop .bench-head { flex-direction:column; height:15vh; justify-content:center; gap:1vh }
  ${root} .bench-title { font-size:10vw !important }
  .sf-workshop .lift-ship { top:11%; left:79%; width:37vw; z-index:1 }
  .sf-workshop .bench-line { grid-template-columns:44px 1fr 44px; padding:6px 0 }
  .sf-workshop .bench-label { grid-column:1/-1; font-size:13px; text-align:center }
  .sf-workshop .bench-action { min-height:46px; padding:6px }
  .sf-workshop .bench-action span { white-space:normal; text-wrap:balance }
  .sf-workshop .door-plates button>:nth-child(2) { text-wrap:balance }
  .sf-workshop .bench-patch,.sf-workshop .bench-sale { margin:0 44px }
  .sf-workshop .bench-action strong { font-size:1em }
  .sf-workshop .bench-launch { padding-left:7vw }
}
@media (max-height:530px) and (min-aspect-ratio:6/5) {
  ${root} { font-size:14px }
  .sf-workshop .bench-deck { padding:0 3vw; width:62%; gap:1vh }
  ${root} .bench-title { font-size:8vh !important }
  .sf-workshop .bench-head { margin:0 }
  .sf-workshop .bench-action { padding:2px 4px; min-height:38px }
  .sf-workshop .bench-launch { height:44px; min-height:44px }
}
.sf-workshop .sf-cru-door { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center;
  background:#04081099; padding:4vw; box-sizing:border-box; }
.sf-workshop .sf-cru-door h2 { color:white; margin:0; font:normal clamp(34px,6vw,64px)/1 var(--face); text-transform:uppercase }
.sf-workshop .sf-cru-door__kiln { display:flex; align-items:baseline; gap:.7em; margin:2vh 0 6vh; font-size:clamp(18px,2vw,28px) }
.sf-workshop .sf-cru-door__kiln b { color:var(--gold); font:normal .72em var(--face); text-transform:uppercase }
.sf-workshop .door-plates { display:flex; gap:24px; width:min(100%,984px) }
.sf-workshop .door-plates button { flex:1; height:min(260px,45vh); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1em;
  background:#14171b; color:#fff; border:2px solid #6a6c68; box-shadow:0 7px #030608, inset 0 2px #ffffff29; padding:20px; }
.sf-workshop .door-plates button::before { content:''; position:absolute; inset:9px; pointer-events:none;
  --stud:radial-gradient(circle,#d9dbc9 1px,#74776d 3px,#0b0b09 4px,transparent 5px);
  background:var(--stud) left top,var(--stud) right top,var(--stud) left bottom,var(--stud) right bottom;
  background-size:12px 12px; background-repeat:no-repeat; }
.sf-workshop .door-plates button>:first-child { font:normal clamp(23px,2.32vw,34px)/1.12 var(--face); text-transform:uppercase; text-wrap:balance }
.sf-workshop .door-plates button>:nth-child(2) { font-size:18px; line-height:1.3; color:#b7b4a6 }
.sf-workshop .door-plates button:focus { background:#ffb000; color:#110f0a; border-color:#ffe8a9; outline:none }
.sf-workshop .door-plates button:focus>:nth-child(2) { color:#110f0a }
.sf-workshop .door-plates button:hover:not(:focus) { border-color:var(--gold) }
.sf-workshop .door-plates .dp-holdring { position:absolute; bottom:8%; right:8%; width:30px; height:30px; }
@media(max-width:899px) {
  .sf-workshop .door-plates { flex-direction:column; width:min(100%,480px); gap:clamp(12px,3vh,24px) }
  .sf-workshop .door-plates button { flex:auto; height:min(200px,30vh); padding:12px 25px; gap:8px }
  .sf-workshop .sf-cru-door__kiln { margin:2vh 0 4vh }
}

html body #screens > .k-screen.block-hand { display:flex !important; flex-direction:column; justify-content:center; justify-content:safe center; align-items:center;
  gap:3vh; overflow:auto; background:#08121bcc; padding:4vh 5vw; font:600 clamp(16px,1.4vw,24px)/1.25 var(--dp-face-read); color:#fff8e8 }
.block-hand h1 { margin:0; font:normal clamp(32px,6vw,80px)/1 var(--dp-face-stencil); text-transform:uppercase }
.block-hand .block-picks { display:grid; grid-template-columns:repeat(3,1fr); gap:2vw; width:min(100%,1200px) }
.block-hand button { border:1px solid #aea597; border-radius:0; color:inherit; font:inherit; background:#13191d; padding:1em; cursor:pointer }
.block-hand .block-pick { display:flex; align-items:start; flex-direction:column; gap:1em; text-align:left; border-top:7px solid #ffb000 }
.block-hand .block-pick strong { font:normal 1.3em var(--dp-face-stencil); text-transform:uppercase }
.block-hand .block-pick > b { display:flex; width:100%; justify-content:space-between; align-items:center; min-height:56px; gap:8px; letter-spacing:.06em; font-size:.85em }
.block-hand .block-pick__stamp { display:grid; place-items:center; width:68px; height:56px; background:repeating-linear-gradient(-45deg,transparent 0 4px,#90adc31c 4px 5px); color:#ffca69 }
.block-hand .block-pick__stamp svg { width:48px; height:48px; filter:drop-shadow(0 2px #03070c) }
.block-hand .block-pick:is(:focus,:hover) .block-pick__stamp { background:#111b23; clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px) }
.block-hand .block-pick > span, .block-hand .block-pick small { font:500 1em/1.4 var(--dp-face-read); text-transform:none; letter-spacing:0 }
.block-hand .block-pick small { font-size:.9em; margin-top:auto; border-top:1px solid currentColor; width:100%; padding-top:.65em }
.block-hand button:is(:focus,:hover):enabled { outline:3px solid white; background:#ffbd30; color:#14120e }
.block-hand button:disabled { opacity:.65 }
.block-hand .block-actions { display:flex; flex-wrap:wrap; align-items:center; gap:1em }
@media (max-width:720px) { .block-hand .block-picks { grid-template-columns:1fr } .block-hand .block-pick { gap:6px } }

`;

export function injectCrucibleRefitLayouts(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById('sf-workshop-style')) return;
  const style = doc.createElement('style');
  style.id = 'sf-workshop-style';
  style.textContent = REFIT_CSS;
  doc.head.appendChild(style);
}
