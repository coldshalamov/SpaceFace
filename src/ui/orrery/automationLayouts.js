// The fleet board (Automation): the one stylesheet that dresses it, on a desktop, in a small window and on a phone.
//
// It reads down one column over the painted nest. First what the fleet leaves you after its bills, then the one
// thing to do next, then the machines you own, and last what you could add.
//
// Every rule for this board is written here and nowhere else, and every one weighs the same: the scope below plus
// a :where(), so a later rule wins over an earlier one.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, roomScale } from './houseParts.js';

const H = '#screens #sf-automation';
const P = `:where(html[data-sf-mobile="1"]) ${H}`;
const VERB = '.au-buy, .au-order, .au-recall, .au-refuel, .au-close';

const buildStyles = () => fitUnits(`
${H} {
  --ink:#f6f1e4; --ink-dim:rgb(243 234 214 / .84); --ink-mute:rgb(243 234 214 / .66); --accent:#f7b83d; --danger:var(--dp-danger-hot, #ff8a70);
  --panel:#0d1116; --panel-2:#151a21; --panel-edge:rgb(243 234 214 / .2); --au-plate:rgb(8 10 13 / .88); --au-rule:rgb(243 234 214 / .14);
  position:absolute; inset:0; box-sizing:border-box; width:100%; height:100%; max-width:none; max-height:none; margin:0; transform:none;
  display:flex; flex-direction:column; align-items:flex-start; padding:clamp(20px, 4vh, 56px) clamp(20px, 4.5vw, 110px) clamp(14px, 2.4vh, 34px);
  overflow:hidden; pointer-events:auto; background:none; border:0; box-shadow:none;
  font:500 15px/1.35 var(--dp-face-read); font-variant-numeric:tabular-nums; color:var(--ink);
}
${H} :where(.au-head, .au-body) { box-sizing:border-box; width:min(100%, max(64vw, 700px)); max-width:1240px; }
/* the head keeps the same gutter as the page's scrollbar, so both end on one edge */
${H} :where(.au-head) { flex:none; margin-top:-8px; padding:8px 10px 0 0; overflow:hidden; scrollbar-width:thin; scrollbar-gutter:stable; }
${H} :where(.au-title, .au-credits, .au-meter .val, .au-node__t b, .au-tab, .au-next-title, .au-cta, .au-section-h, .au-card .nm) {
  font-family:var(--dp-face-stencil); font-weight:900; font-synthesis:none; letter-spacing:0; text-transform:uppercase;
}

/* ==== the head: the name, your purse, the way out ==== */
${H} :where(.au-top) { display:flex; align-items:center; justify-content:space-between; gap:12px 24px; margin-bottom:clamp(10px, 1.8vh, 22px); }
${H} :where(.au-title) { font-size:clamp(38px, 4.2vw, 90px); line-height:.88; text-shadow:0 3px 34px rgb(4 6 9 / .85); }
${H} :where(.au-top-right) { flex:none; display:flex; align-items:center; gap:18px; }
${H} :where(.au-credits) { font-size:clamp(22px, 2vw, 38px); line-height:1; white-space:nowrap; color:var(--accent); padding:8px 12px; background:var(--au-plate); }

/* ==== what it earns ==== */
${H} :where(.au-income) { display:flex; align-items:center; gap:10px 18px; padding:10px 18px; background:var(--au-plate); }
${H} :where(.au-gauge) { flex:none; width:64px; height:40px; overflow:visible; }
${H} :where(.au-gauge__track, .au-gauge__ghost, .au-gauge__fill) { fill:none; stroke-width:4; }
${H} :where(.au-gauge__track) { stroke:var(--au-rule); }
${H} :where(.au-gauge__ghost) { stroke:var(--danger); opacity:.75; }
${H} :where(.au-gauge__fill) { stroke:var(--accent); }
${H} :where(.au-gauge__tick) { stroke:rgb(243 234 214 / .4); stroke-width:1; }
${H} :where(.au-gauge__bead) { fill:var(--ink); }
${H} :where(.au-meter) { display:flex; flex-direction:column; gap:2px; }
${H} :where(.au-meter .val) { font-size:clamp(20px, 1.7vw, 30px); line-height:1.05; white-space:nowrap; }
${H} :where(.au-meter .val[data-tone="bad"]) { color:var(--danger); }
${H} :where(.lbl, .au-captxt, .au-node__t i) { font:500 14px/1.3 var(--dp-face-read); color:var(--ink-dim); }
${H} :where(.au-flow) { flex:1 1 auto; display:flex; justify-content:flex-end; gap:10px clamp(16px, 2vw, 40px); }
${H} :where(.au-node__t) { display:flex; flex-direction:column; align-items:flex-end; gap:2px; white-space:nowrap; }
${H} :where(.au-node__t b) { font-size:20px; line-height:1; }
${H} :where(.au-node[data-live="0"] b) { color:var(--ink-mute); }

/* ==== the four kinds of machine ==== */
${H} :where(.au-tabs) { display:flex; flex-wrap:wrap; margin:clamp(8px, 1.4vh, 18px) 0; }
${H} :where(.au-tab) {
  display:flex; align-items:center; gap:10px; height:44px; padding:0 20px; background:var(--au-plate); border:0; border-radius:0;
  font-size:clamp(17px, 1.35vw, 24px); line-height:1; color:var(--ink-dim); cursor:pointer;
}
${H} :where(.au-tab:is(:hover, :focus-visible)) { color:var(--accent); }
${H} :where(.au-tab.active) { background:var(--accent); color:#110f0a; clip-path:polygon(0 0, 100% 0, calc(100% - 12px) 100%, 0 100%); padding-right:28px; }
${H} :where(.au-tab__n) { opacity:.75; }
${H} :where(.au-tab__n:empty) { display:none; }
${H} :where(.au-tab[data-trouble]:not(.active) .au-tab__n) { opacity:1; color:var(--danger); }

/* ==== the page under them ==== */
${H} :where(.au-body) { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; gap:6px; padding-right:10px; overflow:hidden auto; scrollbar-width:thin; scrollbar-gutter:stable; scrollbar-color:rgb(243 234 214 / .4) transparent; }
${H} :where(.au-body > *) { flex:none; }
${H} :where(.au-section-h) { margin:clamp(10px, 1.8vh, 22px) 0 2px; font-size:clamp(18px, 1.3vw, 24px); line-height:1; color:var(--accent); text-shadow:0 2px 14px rgb(4 6 9 / .9); }
${H} :where(.au-empty, .au-locked, [data-lost-assets], .au-body > .au-note) { box-sizing:border-box; margin:0; padding:10px 18px; background:var(--au-plate); color:var(--ink-dim); }

/* the one thing to do next */
${H} :where(.au-next) { display:flex; align-items:center; justify-content:space-between; gap:12px 24px; padding:12px 14px 12px 18px; background:var(--au-plate); border-left:6px solid var(--accent); }
${H} :where(.au-next[data-tone="bad"]) { border-left-color:var(--danger); }
${H} :where(.au-next__words) { min-width:0; }
${H} :where(.au-next-title) { font-size:clamp(20px, 1.6vw, 28px); line-height:1; }
${H} :where(.au-next-body) { max-width:64ch; margin-top:5px; color:var(--ink-dim); }
${H} :where(.au-cta) {
  flex:none; display:flex; align-items:center; justify-content:center; min-height:46px; padding:0 22px; background:var(--accent); border:0; border-radius:0;
  font-size:18px; line-height:1; white-space:nowrap; color:#110f0a; cursor:pointer;
}
${H} :where(.au-cta:is(:hover, :focus-visible)) { background:#ffcf5c; }

/* ==== a machine, yours or for sale ==== */
${H} :where(.au-card) { display:flex; flex-wrap:wrap; align-items:center; gap:8px 10px; padding:12px 18px; background:var(--au-plate); }
${H} :where(.au-card .grow) { flex:1 1 320px; min-width:0; }
${H} :where(.au-card .nm) { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; font-size:clamp(20px, 1.6vw, 30px); line-height:1; }
${H} :where(.au-card .nm .sf-entity-link) { font:inherit; letter-spacing:inherit; text-transform:inherit; text-decoration:none; color:inherit; }
${H} :where(.meta, .au-detail-row) { display:flex; flex-wrap:wrap; gap:2px 18px; margin-top:6px; color:var(--ink-dim); }
${H} :where(.au-note, .au-operation-reason) { margin-top:5px; color:var(--ink-dim); }
${H} :where(.au-note[hidden]) { display:none; }
${H} :where(.au-pill, .au-program-badge) { font:600 14px/1 var(--dp-face-read); letter-spacing:0; text-transform:none; color:var(--ink-dim); }
${H} :where(.au-pill.warn, .au-operation-status.warn) { color:var(--accent); }
${H} :where(.au-pill.bad, .au-operation-status.danger, .au-operation-status.bad) { color:var(--danger); }
${H} :where(.au-minibar, .au-storebar) { display:inline-block; width:64px; height:6px; margin-left:6px; vertical-align:middle; background:var(--au-rule); }
${H} :where(.au-minibar i, .au-storebar i) { display:block; height:100%; }
${H} :where(${VERB}) {
  min-height:38px; padding:0 14px; background:rgb(8 10 13 / .9); border:2px solid rgb(243 234 214 / .42); border-radius:0;
  font:700 15px/1 var(--dp-face-read); letter-spacing:0; text-transform:none; white-space:nowrap; color:#f3ead6; cursor:pointer;
}
${H} :where(.au-refuel) { border-color:var(--accent); }
${H} :where(:is(${VERB}):is(:hover, :focus-visible):not(:disabled)) { background:#f3ead6; border-color:#f3ead6; color:#110f0a; }
${H} :where(:is(${VERB}):disabled) { border-color:rgb(243 234 214 / .18); color:var(--ink-mute); cursor:default; }
${H} :where(.au-locked--mark) { width:10px; height:12px; padding:0; background:var(--ink-mute); clip-path:polygon(0 42%, 18% 42%, 18% 14%, 34% 0, 66% 0, 82% 14%, 82% 42%, 100% 42%, 100% 100%, 0 100%); }
${H} :where(.au-program-row) { display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; margin-top:8px; }
${H} :where(input.au-program) { min-height:36px; padding:0 10px; background:#151a21; border:1px solid var(--panel-edge); font:inherit; color:var(--ink); }

/* what goes in, what the line is doing, what comes out */
${H} :where(.au-outpost-flow, .au-miner-ops) { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px 20px; margin-top:8px; padding-top:8px; border-top:1px solid var(--au-rule); }
${H} :where(.au-miner-ops) { grid-template-columns:repeat(4, minmax(0, 1fr)); }
${H} :where(.au-miner-ops > div, .au-flow-node, .au-flow-core) { display:flex; flex-direction:column; gap:2px; min-width:0; }
${H} :where(.au-flow-k, .au-flow-v) { font-size:14px; color:var(--ink-dim); }
${H} :where(.au-flow-link) { display:none; }
${H} :where(.au-outpost-actions) { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
${H} :where(details) { margin-top:8px; }
${H} :where(summary) { width:fit-content; cursor:pointer; color:var(--ink-dim); }
${H} :where(summary:is(:hover, :focus-visible)) { color:var(--accent); }

@media (max-width:760px) {
  ${H} { padding:14px 16px; }
  ${H} :where(.au-top) { flex-wrap:wrap; }
  ${H} :where(.au-top-right) { flex:1 0 auto; max-width:100%; justify-content:space-between; }
  ${H} :where(.au-income) { flex-wrap:wrap; }
  ${H} :where(.au-flow) { flex:1 0 100%; justify-content:space-between; }
  ${H} :where(.au-node__t) { align-items:flex-start; }
  ${H} :where(.au-tab) { padding:0 12px; }
  ${H} :where(.au-next) { flex-wrap:wrap; }
  ${H} :where(.au-outpost-flow, .au-miner-ops) { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); }
}

/* ==== a phone: the whole board scrolls as one page, and every key is a thumb wide ==== */
${P} { overflow:hidden auto; padding:calc(10px + env(safe-area-inset-top, 0px)) calc(14px + env(safe-area-inset-right, 0px)) 14px calc(14px + env(safe-area-inset-left, 0px)); }
${P} :where(.au-head, .au-body) { width:100%; }
${P} :where(.au-head) { margin-top:0; padding:0; overflow:visible; }
${P} :where(.au-body) { flex:none; overflow:visible; padding-right:0; }
${P} :where(.au-title) { font-size:30px; }
${P} :where(.au-top) { margin-bottom:8px; }
${P} :where(.au-income) { padding:8px 14px; }
${P} :where(button) { min-height:44px; }
@media (forced-colors:active) {
  ${H} :where(.au-card, .au-next, .au-income, .au-tab, .au-cta) { border:1px solid CanvasText; }
  ${H} :where(.au-tab.active) { outline:2px solid Highlight; }
}
`) + roomScale('.screen[data-room="drone-nest"]');

export function injectAutomationLayout(doc = globalThis.document) { return ensureStyle(doc, 'sf-automation-style', buildStyles); }
