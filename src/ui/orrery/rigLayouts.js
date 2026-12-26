import { ensureStyle } from '../kit/style.js';

export function injectRigLayouts(doc) {
  ensureStyle(doc, 'sf-rig-sheet', CSS);
}

const CSS = `
.sf-rig {
  --brass: var(--dp-hand-hot, #ffd98c);
  --rim: rgb(163 208 220 / .28);
  position:absolute; inset:0; z-index:620; overflow:auto; overscroll-behavior:contain;
  display:grid; grid-template-columns:minmax(0,1fr) minmax(370px,37%); grid-template-rows:auto minmax(265px,1fr) auto;
  gap:12px 3vw; padding:clamp(16px,3vw,45px) max(24px,5vw); box-sizing:border-box;
  background:radial-gradient(ellipse at 30% 40%,rgb(35 68 79 / .8),rgb(6 14 24 / .98) 70%),#08111c;
  font:500 15px/1.32 var(--dp-face-read, system-ui,sans-serif); color:var(--dp-ink,#eee8dc);
  text-align:left; pointer-events:auto;
}
.sf-rig > header, .sf-rig__pilots { grid-column:1/-1; min-width:0; }
.sf-rig > header { display:flex; align-items:center; justify-content:space-between; gap:12px; border-bottom:1px solid var(--rim); padding-bottom:10px; }
.sf-rig h2 { margin:0; font:770 clamp(22px,2.5vw,40px)/1.1 var(--dp-face-display,system-ui); }
.sf-rig small { display:block; font:500 14px/1.3 var(--dp-face-read, system-ui); color:#c1d7db; text-wrap:pretty; }
.sf-rig button {
  display:flex; align-items:center; gap:12px; min-height:44px; min-width:44px;
  border:1px solid var(--rim); border-radius:2px; background:#0b1b25; color:inherit;
  padding:10px 15px; font:700 16px/1.25 var(--dp-face-display,system-ui); cursor:pointer; text-align:left;
}
.sf-rig button[aria-pressed="true"] { border-color:var(--brass); color:var(--brass); box-shadow:inset 0 -3px var(--brass); }
.sf-rig button:hover, .sf-rig button:focus-visible { outline:2px solid #88efff; outline-offset:2px; background-color:#153442; }
.sf-rig__ship { position:relative; isolation:isolate; min-width:0; min-height:0; }
.sf-rig__ship::before { content:""; position:absolute; inset:0; z-index:-1;
  background:linear-gradient(#86dfff0c 1px,transparent 1px) center/36px 36px,
    linear-gradient(90deg,#86dfff0c 1px,transparent 1px) center/36px 36px,
    radial-gradient(ellipse,#32657873,transparent 72%); mask-image:radial-gradient(ellipse,#000 35%,transparent 78%); }
.sf-rig__photo { position:absolute; inset:0; width:100%; height:100%; object-fit:contain;
  pointer-events:none; filter:drop-shadow(0 17px 9px #0007); }
.sf-rig__caption { position:absolute; bottom:28px; right:122px; max-width:calc(100% - 136px); font-weight:700;
  text-shadow:0 1px 6px black, 0 0 11px #000; color:var(--brass); }
.sf-rig__mount[data-preview="1"] + .sf-rig__caption { color:#88efff; }
.sf-rig .sf-rig__mount { position:absolute; right:28px; bottom:10px; width:56px; height:56px; padding:0;
  border-radius:50%; border:2px solid var(--brass); outline:1px solid #1e4a56; outline-offset:4px; justify-content:center;
  pointer-events:auto; box-shadow:0 0 24px rgb(244 176 62 / .28); }
.sf-rig__mount[data-preview="1"] { border-color:#88efff; border-style:dashed; }
/* the catch: two riveted jaws either side of the socket. Closed grips the committed part, open stands
   clear of a part being tried, and a refusal springs one jaw away. */
.sf-rig__mount::before, .sf-rig__mount::after { content:""; position:absolute; top:50%; width:9px; height:30px; margin-top:-15px;
  box-sizing:border-box; border:3px solid var(--brass); pointer-events:none; transition:transform 80ms ease-out; }
.sf-rig__mount::before { left:-12px; border-right:0; }
.sf-rig__mount::after { right:-12px; border-left:0; }
.sf-rig__mount:is([data-catch="open"],[data-catch="refused"])::before { transform:translateX(-9px); }
.sf-rig__mount[data-catch="open"]::after { transform:translateX(9px); }
.sf-rig__mount[data-catch="open"]::before, .sf-rig__mount[data-catch="open"]::after { border-color:#88efff; }
.sf-rig__mount[data-catch="refused"]::after { transform:translate(11px,7px) rotate(24deg); }
.sf-rig__mount[data-catch="refused"]::before, .sf-rig__mount[data-catch="refused"]::after { border-color:var(--dp-danger-hot,#ff8a70); }
html.sf-reduce-motion .sf-rig__mount::before, html.sf-reduce-motion .sf-rig__mount::after { transition:none; }
.sf-rig__shelf { margin:auto 0; display:grid; gap:10px; }
.sf-rig__shelf button > span:last-child { min-width:0; }
.sf-rig__shelf strong, .sf-rig__pilots strong { color:var(--brass); text-transform:uppercase; letter-spacing:.09em; font-size:14px; }
.sf-rig__shelf button small { margin-top:3px; }
.sf-rig__shelf button[aria-pressed="true"]::after { content:"✓"; margin-left:auto; }
.sf-rig__strip { font:600 14px/1.35 var(--dp-face-read, system-ui); color:#adf1ee; font-variant-numeric:tabular-nums; text-wrap:balance; }
.sf-rig .sf-rig__strip { min-height:2.7em; order:1; }
/* the strip's foot line repeats the catch, at home and at the yard: dashed while trying, broken on a
   refusal, whole once the part is confirmed. It is paint inside the strip's own box, so no word moves. */
.sf-rig__strip[data-rig-state] { background:none no-repeat left bottom / 120px 2px; }
.sf-rig__strip[data-rig-state="preview"] { background-image:repeating-linear-gradient(90deg,#88efff 0 8px,transparent 8px 14px); }
.sf-rig__strip[data-rig-state="refused"] { background-image:linear-gradient(90deg,var(--dp-danger-hot,#ff8a70) 0 40%,transparent 40% 60%,var(--dp-danger-hot,#ff8a70) 60%); }
.sf-rig__strip[data-rig-state="accepted"] { background-image:linear-gradient(var(--dp-hand-hot,#ffd98c),var(--dp-hand-hot,#ffd98c)); }
.sx-sw [data-rig="adventure"] .sf-rig__strip { flex:1 0 100%; font-size:14px; padding-block:6px 2px; min-height:2.7em; }
.sx-sw [data-rig="adventure"] .sx-modrow .sx-modrow__buy.is-funding:disabled {
  white-space:normal!important; text-align:left!important; letter-spacing:.025em!important;
  line-height:1.35!important; color:var(--dp-hand-hot,#ffd98c)!important;
}
.sx-sw [data-rig="adventure"] .sx-modrow .sx-modrow__buy.is-funding:disabled::before { content:none!important; }
@media (pointer:coarse) {
 .sx-sw [data-rig="adventure"] .sx-modrow .sx-modrow__buy,
 .sx-sw [data-rig="adventure"] .sx-chooser__head .sx-chooser__x,
 .sx-sw [data-rig="adventure"] .sx-chooser__unfit { min-height:44px!important; }
}
.sf-rig__pilots { display:grid; gap:7px; }
.sf-rig__radio { display:flex; align-items:baseline; gap:5px 18px; flex-wrap:wrap; padding-inline:4px; }
.sf-rig__radio span { color:#c1d7db; }
@media (min-width:1100px) and (min-height:700px) {
 .sf-rig .sf-rig__shelf button { padding:14px 18px; font-size:clamp(17px,1.1vw,21px); }
 .sf-rig__shelf button small, .sf-rig .sf-rig__strip, .sf-rig__radio span { font-size:clamp(14px,.95vw,18px); }
 .sf-rig .sf-rig__faces button[data-look] { font-size:clamp(14px,.96vw,18px); gap:10px; }
 .sf-rig .sf-rig__faces img { width:clamp(44px,4vw,76px); height:clamp(52px,4.5vw,86px); }
}
.sf-rig__faces { display:flex; gap:8px; padding:4px; overflow-x:auto; }
.sf-rig .sf-rig__faces button { flex:1 0 100px; justify-content:flex-start; font-size:14px; gap:7px; padding:4px 7px 4px 4px; }
.sf-rig__faces img { width:38px; height:44px; border-radius:2px; object-fit:cover; object-position:50% 28%; }
@media (max-width:980px) {
 .sf-rig { grid-template-columns:minmax(0,1fr) minmax(330px,46%); padding:16px 22px; gap:10px; }
 .sf-rig .sf-rig__faces button { flex-direction:column; flex-basis:70px; gap:2px; padding:4px 6px; }
}
@media (max-height:540px) and (min-width:661px) {
 .sf-rig { grid-template-rows:auto minmax(212px,1fr) auto; padding:8px 20px; gap:4px 12px; }
 .sf-rig > header {padding:0 0 4px;}
 .sf-rig__shelf { gap:5px; }
 .sf-rig__shelf button {padding:3px 8px; font-size:14px;}
 .sf-rig__shelf button small {margin:0; font-size:14px;}
 .sf-rig__shelf .sf-rig__strip { font-size:14px; }
 .sf-rig__pilots { gap:0; }
 .sf-rig .sf-rig__faces button { flex-direction:row; flex-basis:88px; font-size:14px; }
 .sf-rig .sf-rig__faces img {width:30px; height:34px;}
}
/* A landscape phone is about 340px tall: the pilot row must end on screen. */
@media (max-height:360px) and (min-width:661px) {
 .sf-rig { grid-template-rows:auto minmax(196px,1fr) auto; padding-bottom:2px; }
}
@media (max-width:660px) {
 .sf-rig { grid-template-columns:1fr; grid-template-rows:auto minmax(168px,27vh) auto auto; padding:16px; }
 .sf-rig .sf-rig__mount { width:44px; height:44px; right:22px; bottom:4px; }
 .sf-rig__caption { display:none; }
 .sf-rig__shelf { gap:8px; }
 .sf-rig__shelf button { padding:6px 10px; }
}
`;
