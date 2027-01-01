const BONE = '236 230 216';
const WARM = '248 244 234';

const LABEL = `font-family:var(--dp-face-label, "Archivo"), "Archivo", system-ui, sans-serif; font-stretch:112%; font-weight:650; text-transform:uppercase; font-variation-settings:normal;`;
const LABEL_IMPORTANT = `font-family:var(--dp-face-label, "Archivo"), "Archivo", system-ui, sans-serif !important; font-stretch:112% !important; font-weight:650 !important; text-transform:uppercase !important; font-variation-settings:"wght" 650, "wdth" 112 !important;`;
const READ = `font-family:var(--dp-face-read, "Instrument Sans"), "Instrument Sans", system-ui, sans-serif; font-stretch:100%; font-variation-settings:normal; text-transform:none;`;
const NUMERAL = `font-family:var(--dp-face-numeral, "Archivo"), "Archivo", system-ui, sans-serif; font-stretch:100%; font-weight:250; font-variation-settings:"wght" 250, "wdth" 100;
  font-variant-numeric:tabular-nums lining-nums; letter-spacing:-.01em;`;
const DISPLAY = `font-family:var(--dp-face-display, "Archivo"), "Archivo", system-ui, sans-serif; font-stretch:125%; font-weight:800; font-variation-settings:"wght" 800, "wdth" 125;
  text-transform:uppercase;`;
const HALO = 'text-shadow:0 0 2px rgb(4 6 9), 0 0 6px rgb(4 6 9 / .9), 0 0 14px rgb(4 6 9 / .7);';

/** A soft pool of shade under a reading: no edge, so it never reads as a panel. */
const POOL = (inset = '-40px -56px') => `content:""; position:absolute; z-index:-1; inset:${inset}; pointer-events:none;
  background:radial-gradient(closest-side, rgb(4 6 9 / .82), rgb(4 6 9 / .6) 58%, rgb(4 6 9 / 0));`;

// The Pilot Tree (#sf-pilottree) wears the Research Constellation's look (progression lead 2026-11-20).
const T = 'html body #screens > :is(#sf-techtree, #sf-pilottree).con-research';
// The research screens' own rules, at a weight that outranks the per-element rules below.
const R2 = 'html body #screens#screens > .k-screen.con-research.con-research.con-research';
const RD = R2 + ' .con-dossier.con-dossier.con-dossier';

const RESEARCH = `
${T}.k-screen { box-sizing:border-box; display:grid !important;
  padding:clamp(20px, 3.4vh, 52px) clamp(24px, 3.2vw, 80px) clamp(14px, 2.4vh, 36px) !important;
  grid-template-columns:minmax(0, 1fr) clamp(290px, 23vw, 500px) !important; grid-template-rows:auto minmax(0, 1fr) auto !important;
  grid-template-areas:"title corner" "stage side" "foot foot" !important; column-gap:clamp(18px, 2.2vw, 60px) !important; row-gap:clamp(4px, 1.1vh, 18px) !important; }
${T} > .k-title { grid-area:title; padding-right:0 !important; align-self:start; position:relative; z-index:2; pointer-events:none; }
${T} > .k-title::before { ${POOL('-18% -12% -28% -8%')} }
${T} > .k-title .con-title { width:fit-content; margin:0; ${DISPLAY} font-size:clamp(32px, min(2.8vw, 5vh), 52px) !important; line-height:.92 !important; letter-spacing:.02em !important;
  color:rgb(${WARM}) !important; background:none !important; -webkit-text-fill-color:currentColor; ${HALO} }
${T} > .k-title .con-sub { width:fit-content; margin:clamp(6px, 1vh, 12px) 0 0 !important; ${READ} font-size:clamp(14px, min(.9vw, 1.7vh), 19px) !important; line-height:1.35; color:rgb(${BONE} / .88) !important; ${HALO} max-width:48ch; }
/* hour-verb curve: one clipped line under the sub so it never prints over rim sector names */
${T} > .k-title .con-curve { width:fit-content; max-width:min(32ch, 22vw); margin:clamp(4px, .55vh, 8px) 0 0 !important; padding:0;
  ${LABEL} font-size:clamp(12px, .6vw, 12.5px) !important; letter-spacing:.12em; line-height:1.35;
  color:rgb(${BONE} / .86) !important; ${HALO}
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
/* the three readings in the corner: thin numerals over their words, no plate */
${T} > .k-corner.con-corner { grid-area:corner; position:relative !important; right:auto !important; top:auto !important; z-index:2; align-self:start; justify-self:stretch;
  display:flex !important; flex-direction:row !important; justify-content:space-between; align-items:flex-start; gap:clamp(14px, 1.6vw, 36px);
  margin:0; padding:clamp(4px, .6vh, 10px) 0 0; background:none !important; border:0 !important; box-shadow:none !important; text-align:right; }
${T} .con-read { display:flex; flex-direction:column; align-items:flex-end; gap:clamp(4px, .6vh, 8px); min-width:0; }
${T} .con-read__n { ${NUMERAL} font-size:clamp(26px, min(2.1vw, 4vh), 56px); line-height:.9; color:rgb(${WARM}); ${HALO} white-space:nowrap; }
${T} .con-read__w { ${LABEL} font-size:clamp(12px, .6vw, 12.5px); line-height:1.3; letter-spacing:.2em; color:rgb(${BONE} / .82); white-space:nowrap; ${HALO} }
@media (max-width:1500px) { ${T} .con-read__w { white-space:normal; text-align:right; max-width:9ch; } }

/* the dial */
${T} > .k-stage.con-stage { grid-area:auto; grid-column:1; grid-row:1 / 3; position:relative; z-index:0; min-width:0; min-height:0; margin:0; padding:0; border:0 !important; background:none !important; box-shadow:none !important;
  overflow:visible; -webkit-mask-image:none !important; mask-image:none !important; animation:none !important; }
${T} .con-skyhost { position:absolute; inset:0; }
/* rim sector names / mute chrome a step brighter on void */
${T} .orr-svg text.con-sector__name { fill:rgb(${BONE} / .88); }
${T} .orr-svg text.con-sector__name tspan.con-sector__count { fill:rgb(${WARM}); }
${T} .orr-svg .con-sector__track { stroke:rgb(${BONE} / .28); }
${T} .orr-svg .con-orbit { stroke:rgb(${BONE} / .22); }
/* a star's focus is its own ring of light (the instrument draws it), never the kit's square outline */
${T} .con-star-btn:is(:focus, :focus-visible) { outline:none !important; box-shadow:none !important; }

/* the reading beside the dial */
${T} > .con-side { grid-area:side; position:relative; z-index:1; min-width:0; min-height:0; align-self:stretch; box-sizing:border-box;
  padding:clamp(6px, 3vh, 44px) 0 10px; overflow:visible; }
${T} > .con-side::before { ${POOL('-10% -18% -6% -22%')} }
/* reading dossier: promise-scale hairline card (was unbound Newgrounds plate over the soft pool).
   The first alphas (.18/.025) vanished against the lit backdrop — the Records Wall finding —
   so the face sits on the house E0 tokens (bench 2026-11-15). */
${T} .con-dossier {
  display:flex; flex-direction:column; gap:clamp(6px, 1.1vh, 14px);
  box-sizing:border-box;
  border:1px solid rgb(${BONE} / .3);
  border-radius:2px;
  background:var(--sf-face, rgb(8 11 16 / .8));
  box-shadow:var(--sf-edge, inset 0 1px 0 rgb(236 230 216 / .1), inset 0 -1px 0 rgb(0 0 0 / .5));
  padding:clamp(10px, 1.2vh, 16px) clamp(12px, 1.2vw, 18px);
}
${T} .con-dossier > * { margin:0; }
/* short frames: compress card chrome with the shared densify bands */
@media (max-height:820px) {
  ${T} .con-dossier { border-radius:2px; }
}
@media (max-height:460px) {
  ${T} .con-dossier { border-radius:2px; }
}
@media (max-height:400px) {
  ${T} .con-dossier { border-radius:2px; }
}
@media (max-width:760px) {
  ${T} .con-dossier { border-radius:2px; }
}
${T} .con-dossier__kicker { ${LABEL} font-size:clamp(12px, .62vw, 13px); letter-spacing:.24em; color:rgb(${BONE} / .82); }
${T} .con-dossier__kicker span { margin:0 .3em; }
${T} .con-dossier__name { ${DISPLAY} font-size:clamp(22px, min(1.75vw, 3.3vh), 36px); line-height:1.02; letter-spacing:.02em; color:rgb(${WARM}); text-wrap:balance; ${HALO} }
${T} .con-dossier__state { ${READ} font-size:clamp(14px, .85vw, 18px); line-height:1.35; color:rgb(${BONE} / .88); }
${T} .con-dossier__state:is([data-state="available"], [data-state="researched"]) { color:rgb(${WARM}); }
/* the cost: each figure thin and large inside an arc of how much of it you hold */
${T} .con-dossier__cost { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px clamp(12px, 1.2vw, 26px); margin:clamp(4px, .8vh, 10px) 0 clamp(2px, .6vh, 8px) !important; }
${T} .con-cost { display:grid; grid-template-columns:auto minmax(0, 1fr); grid-template-rows:auto auto auto; column-gap:clamp(8px, .7vw, 14px); align-items:center; min-width:0; }
${T} .con-cost__gauge { grid-row:1 / span 3; width:clamp(38px, 2.6vw, 58px); height:clamp(38px, 2.6vw, 58px); overflow:visible; }
${T} .con-cost__track { fill:none; stroke:rgb(${BONE} / .34); stroke-width:1.5; stroke-linecap:round; }
${T} .con-cost__fill { fill:none; stroke:rgb(${WARM}); stroke-width:2.6; stroke-linecap:round; }
${T} .con-cost[data-short="1"] .con-cost__fill { stroke:rgb(${BONE} / .72); }
${T} .con-cost[data-free="1"] .con-cost__fill { stroke:rgb(${BONE} / .42); }
${T} .con-cost dt { ${LABEL} font-size:12px; letter-spacing:.18em; color:rgb(${BONE} / .78); white-space:nowrap; }
${T} .con-cost dd { margin:2px 0 0; text-transform:uppercase; ${NUMERAL} font-size:clamp(24px, min(1.8vw, 3.4vh), 46px); line-height:1; color:rgb(${WARM}); }
${T} .con-cost__sub { margin-top:3px; ${LABEL} font-size:12px; letter-spacing:.14em; color:rgb(${BONE} / .78); white-space:nowrap; }
${T} .con-cost[data-short="1"] .con-cost__sub { color:rgb(${WARM} / .9); }
${T} .con-cost__tick { fill:none; stroke:rgb(${WARM}); stroke-width:1.5; stroke-linecap:butt; }
${T} .con-dossier__paid { margin:clamp(2px, .5vh, 6px) 0 !important; ${LABEL} font-size:clamp(12px, .62vw, 13px); letter-spacing:.18em; color:rgb(${BONE} / .82); }
${T} .con-actions { margin:clamp(2px, .6vh, 8px) 0 clamp(4px, 1vh, 12px); }
${T} .con-actions .orr-lampkey { min-width:clamp(150px, 11vw, 220px); justify-content:center; }
/* a node you cannot research yet: its reason in words where the key would be, never a box */
${T} .con-why { all:unset; box-sizing:border-box; display:block; cursor:default; max-width:100%; padding:6px 0 6px 18px; position:relative;
  ${LABEL} font-size:clamp(12px, .64vw, 13px); line-height:1.4; letter-spacing:.14em; color:rgb(${BONE} / .86); white-space:normal; }
${T} .con-why::before { content:"›"; position:absolute; left:0; top:5px; color:rgb(${BONE} / .62); letter-spacing:0; }
${T} .con-actions[data-state="researched"] .con-why::before { content:"✓"; }
${T} .con-why:focus-visible { outline:none !important; color:rgb(${WARM}); text-decoration:underline; text-decoration-thickness:1px; text-underline-offset:5px; }
${T} .con-caps { margin:clamp(4px, .9vh, 12px) 0 0; ${LABEL} font-size:12px; letter-spacing:.24em; color:rgb(${BONE} / .78); }
${T} .con-rows { list-style:none; margin:2px 0 0 !important; padding:0 0 0 14px; display:flex; flex-direction:column; position:relative; }
${T} .con-rows::before { content:""; position:absolute; left:3px; top:4px; bottom:4px; width:1.5px; background:rgb(${BONE} / .42); }
${T} .con-row { position:relative; display:grid; grid-template-columns:minmax(0, 1fr) auto; column-gap:14px; align-items:baseline; padding:clamp(3px, .5vh, 6px) 0; min-height:0; border:0; background:none; }
${T} .con-row::before { content:""; position:absolute; left:-11px; top:50%; width:8px; height:1.5px; background:rgb(${BONE} / .58); }
${T} .con-row.has-art { grid-template-columns:clamp(36px, 2.4vw, 44px) minmax(0, 1fr) auto; align-items:center; }
${T} .con-row__art { display:grid; place-items:center; width:clamp(36px, 2.4vw, 44px); height:clamp(30px, 2.1vw, 38px); color:rgb(${WARM} / .9); }
${T} .con-row__art > svg { width:70%; height:70%; }
${T} .con-row__art > svg .accent { fill:currentColor; }
${T} .con-row__art .sf-thumb--sm { --sf-thumb-size:32px; }
${T} .con-row__art .sf-thumb__star { width:8px; height:8px; }
${T} .con-row__art .sf-thumb > svg { width:100%; height:100%; }
${T} .con-rows:has(.con-row__img) .con-row.has-art { grid-template-columns:68px minmax(0, 1fr) auto; }
${T} .con-rows:has(.con-row__img) .con-row__art { width:68px; height:50px; }
${T} .con-row__art .con-row__img { width:46px; height:64px; flex:none; object-fit:cover; transform:rotate(90deg); filter:grayscale(1) sepia(.16) brightness(1.2); opacity:.9; }
${T} .con-reqs .con-row[data-met="1"]::before { background:rgb(${WARM}); }
${T} .con-row__name { ${READ} font-size:clamp(14px, .82vw, 17px); line-height:1.3; color:rgb(${WARM}); min-width:0; }
${T} .con-row__sub { ${LABEL} font-size:12px; letter-spacing:.16em; color:rgb(${BONE} / .78); white-space:nowrap; }
${T} .con-reqs .con-row[data-met="0"] .con-row__name { color:rgb(${BONE} / .82); }
/* A prerequisite's state drops under its name when the two can't share the column (the narrow
   inspector at 961–1100 wide), instead of the name folding into a sliver beside it. The tick keeps
   to the name's first line. */
${T} .con-reqs .con-row { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; row-gap:1px; }
${T} .con-reqs .con-row__name { flex:1 1 auto; }
${T} .con-reqs .con-row::before { top:calc(clamp(3px, .5vh, 6px) + clamp(14px, .82vw, 17px) * .65); }
${T} .con-sentence, ${T} .con-empty { ${READ} font-size:clamp(13.5px, .78vw, 16px); line-height:1.45; color:rgb(${BONE} / .88); margin:0; }
${T} .con-dossier .sf-entity-link { text-decoration:none !important; box-shadow:none !important; border:0 !important; color:inherit !important; background:none !important; cursor:pointer; }
${T} .con-dossier .sf-entity-link:is(:hover, :focus-visible) { outline:none !important; text-decoration:underline !important; text-decoration-thickness:1px !important; text-underline-offset:4px; }

/* the foot: ‹ Back + an Esc key hint, on its colour for focus (no lit baseline: it read as a stray
   hairline under one key) */
${T} > .k-foot.con-foot { grid-area:foot; display:flex; align-items:center; gap:clamp(18px, 2.8vw, 64px); min-height:0; margin:0; padding:0; border:0; background:none; position:relative; z-index:3; }
${T} > .k-foot .con-back.sf-back.k-word { all:unset !important; box-sizing:border-box !important; cursor:pointer !important; display:inline-flex !important; align-items:baseline !important; gap:0 !important;
  padding:10px 0 12px !important; min-height:44px !important; ${LABEL_IMPORTANT} font-size:13.5px !important; letter-spacing:.1em !important; color:rgb(255 253 248) !important;
  background:none !important; text-shadow:none !important; }
${T} > .k-foot .con-back.sf-back.k-word::before { all:unset !important; content:"‹" !important; display:inline !important; margin-right:12px !important; font-size:15px !important; color:rgb(${BONE} / .6) !important; }
${T} > .k-foot .con-back.sf-back.k-word::after { all:unset !important; content:"ESC" / "" !important; display:inline-block !important; margin-left:16px !important; padding:3px 7px 4px !important;
  ${LABEL_IMPORTANT} font-size:12px !important; letter-spacing:.06em !important; line-height:1 !important;
  color:rgb(${BONE} / .9) !important; background:rgb(${BONE} / .1) !important; border:1px solid rgb(${BONE} / .5) !important; border-radius:3px !important;
  box-shadow:inset 0 -1px 0 rgb(0 0 0 / .35) !important; vertical-align:baseline !important; }
${T} > .k-foot .con-back.sf-back.k-word:is(:hover, :focus-visible) { color:var(--dp-hand-hot, #ffd98c) !important; outline:none !important; text-decoration:none !important; }
${T} > .k-foot .con-back.sf-back.k-word:focus-visible::after { color:rgb(255 253 248) !important; border-color:rgb(255 253 248 / .45) !important; }
${T} .con-legend { display:flex; align-items:center; gap:clamp(14px, 1.5vw, 30px); }
${T} .con-legend__item { display:inline-flex; align-items:center; gap:8px; ${LABEL} font-size:12px; letter-spacing:.18em; color:rgb(${BONE} / .82); }
${T} .con-legend__item svg { width:24px; height:24px; overflow:visible; flex:none; }
${T} .con-view { display:inline-flex; align-items:baseline; gap:12px; ${LABEL} font-size:12px; letter-spacing:.18em; color:rgb(${BONE} / .82); white-space:nowrap; }
${T} .con-view__zoom { ${NUMERAL} font-size:clamp(16px, 1vw, 22px); letter-spacing:0; color:rgb(${WARM}); }
${T} .con-view__reset { all:unset; cursor:pointer; color:rgb(${WARM}); }
${T} .con-view__reset::before { content:"› "; color:rgb(${BONE} / .62); }
${T} .con-view__reset[hidden] { display:none; }
${T} .con-view__reset:is(:hover, :focus-visible) { outline:none !important; text-decoration:underline; text-decoration-thickness:1px; text-underline-offset:5px; }
${T} .con-picker { display:flex; align-items:center; gap:14px; margin-left:auto; }
/* the picker sleeps as a zero-size point until it is focused: a 1 px clip left the select's real
   box wandering past the frame's edge, so the box itself collapses instead */
${T} .con-picker:not(:focus-within) { position:absolute; transform:scale(0); }
${T} .con-picker__label { ${LABEL} font-size:12px; letter-spacing:.2em; color:rgb(${BONE} / .82); }
${T} select.k-select.con-select { min-width:clamp(180px, 13vw, 280px); min-height:36px; ${READ} font-size:clamp(14px, .8vw, 16px) !important; color:rgb(${WARM}) !important;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23ece6d8' stroke-width='1.4'/%3E%3C/svg%3E") right 4px center / 10px 6px no-repeat,
    linear-gradient(0deg, rgb(${BONE} / .34) 1px, transparent 0) !important; }
${T} select.k-select.con-select:focus-visible { outline:none !important;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23f8f4ea' stroke-width='1.4'/%3E%3C/svg%3E") right 4px center / 10px 6px no-repeat,
    linear-gradient(0deg, rgb(${WARM}) 1px, transparent 0) !important; }
${T} select.k-select.con-select option { background:#0c0f13; color:rgb(${WARM}); }

/* narrow frames: the reading narrows, the foot's legend yields first */
@media (max-width:1400px) {
  ${T}.k-screen { grid-template-columns:minmax(0, 1fr) clamp(270px, 25vw, 340px) !important; }
  ${T} > .k-title .con-curve { max-width:min(28ch, 20vw); }
}
@media (max-width:1100px) {
  ${T} .con-legend { display:none; }
  /* The inspector keeps its own scroll at the desktop narrow band. Give each cost the full text
     track so 12px labels keep whole words and their figures get a real row beneath them. */
  ${T} > .con-side { overflow-x:hidden; overflow-y:auto; scrollbar-gutter:stable; }
  ${T} .con-dossier__cost { grid-template-columns:minmax(0, 1fr); row-gap:clamp(8px, 1vh, 12px); }
  ${T} .con-cost { align-items:start; }
  ${T} .con-cost dt, ${T} .con-cost__sub, ${T} .con-row__sub {
    min-width:0; white-space:normal; overflow-wrap:normal; word-break:normal;
  }
  ${T} .con-cost dt { line-height:1.2; }
}
@media (max-width:1400px) {
  ${T} .con-view__word { display:none; }
}
/* the cost words never cross the frame: the two cells share one row grid (subgrid), so where the
   reading is too narrow for them a word that wraps ("Research / points") lifts its own column
   without knocking the numerals out of line (the dl only: a researched node's "Paid …" line is a
   <p> with the same class and would gain two empty rows and their gaps) */
${T} dl.con-dossier__cost { grid-template-rows:repeat(3, auto); }
${T} .con-cost { grid-row:span 3; grid-template-rows:subgrid; row-gap:0; }
${T} .con-cost dt { align-self:end; }
@media (max-width:1100px) {
  ${T} .con-cost dt { white-space:normal; }
  ${T} .con-cost__sub { white-space:normal; text-wrap:balance; }
}
/* a short desktop frame: the reading tightens and, if it still runs long, scrolls inside its
   own column instead of printing under the frame's foot */
@media (min-width:761px) and (max-height:640px) {
  ${T} > .con-side { padding:clamp(4px, 1.2vh, 10px) 0 28px; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .3) transparent;
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 26px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 26px), transparent); }
  ${T} > .con-side::before { inset:0 -12px 0 -18px; }
  ${T} .con-dossier { gap:6px; }
  ${T} .con-actions { margin:2px 0 4px; }
  ${T} .con-rows:has(.con-row__img) .con-row.has-art { grid-template-columns:48px minmax(0, 1fr) auto; }
  ${T} .con-rows:has(.con-row__img) .con-row__art { width:48px; height:32px; }
  ${T} .con-row__art .con-row__img { width:30px; height:44px; }
  ${T} .con-row { padding:2px 0; }
  /* the scrolling column's own gutter takes the width a cost word had: let "Research points" lift too */
  ${T} .con-cost dt { white-space:normal; }
}
/* a short frame (a laptop strip, a phone on its side): the foot steps under the reading, so the dial
   takes the whole height of its column instead of standing over an empty band beside Back */
@media (min-width:761px) and (max-height:500px) {
  ${T}.k-screen { grid-template-areas:"title corner" "stage side" ". foot" !important; }
  ${T} > .k-stage.con-stage { grid-row:1 / 4; }
  ${T} > .k-foot.con-foot { grid-column:2; grid-row:3; flex-wrap:wrap; column-gap:18px; row-gap:0; }
  ${T} .con-legend { display:none; }
  /* ...and the pan/zoom hint sleeps as it does at ≤1400 wide, so the foot keeps one line in the reading's
     column at any width (at 1440×500 "DRAG TO PAN · WHEEL TO ZOOM" wrapped it and took a row from the reading) */
  ${T} .con-view__word { display:none; }
}
/* a narrow window or a phone: one column that scrolls — title, the three readings, the dial,
   the reading — with Back (and on a phone the node list) held at the foot */
@media (max-width:760px) {
  ${T}.k-screen { display:grid !important; overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain;
    padding:max(18px, env(safe-area-inset-top)) max(18px, env(safe-area-inset-right)) 0 max(18px, env(safe-area-inset-left)) !important;
    grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:repeat(5, max-content) !important; align-content:start !important;
    grid-template-areas:"title" "corner" "stage" "side" "foot" !important; row-gap:14px !important; }
  ${T} > .k-title .con-title { font-size:clamp(30px, 9vw, 46px) !important; }
  ${T} > .k-title .con-sub { max-width:none; }
  ${T} > .k-title .con-curve { max-width:100%; }
  ${T} > .k-corner.con-corner { justify-content:flex-start; gap:0; padding:12px 0 0; text-align:left;
    border-top:1px solid rgb(${BONE} / .18) !important; }
  ${T} > .k-corner.con-corner .con-read { flex:1 1 0; align-items:flex-start; }
  ${T} .con-read__n { font-size:clamp(26px, 7.4vw, 34px); }
  ${T} .con-read__w { max-width:none; text-align:left; letter-spacing:0; }
  /* the dial's radius is bound by the width (its side names need ~150px each), so the sky's height
     follows the width too: 86vw left ~80px of empty sky over and under the dial at 600–744 wide */
  ${T} > .k-stage.con-stage { grid-area:stage; height:clamp(380px, calc(100vw - 190px), 620px); margin:0 -18px; }
  /* the dial stands in a column that scrolls: a vertical swipe on it scrolls the column (a sideways
     drag still pans the sky); the wheel yields the same way in constellation.js */
  ${T} .con-sky { touch-action:pan-y; }
  ${T} > .con-side { grid-area:side; min-height:auto; padding:4px 0 18px; overflow:visible; }
  ${T} > .con-side::before { inset:-12px -18px; }
  ${T} .con-dossier__name { font-size:clamp(24px, 7vw, 32px); }
  ${T} > .k-foot.con-foot { position:sticky; bottom:0; flex-wrap:wrap; align-items:flex-end; row-gap:4px; column-gap:18px; margin:0 -18px; padding:10px 18px max(10px, env(safe-area-inset-bottom));
    background:rgb(6 6 7) !important; box-shadow:0 -22px 22px -6px rgb(6 6 7 / .92); } /* opaque: at .97 the reading's REQUIRES ghosted through Back */
}
/* a short window (a small laptop, a 960x540 desktop window): the dial stands, but its inner orbits
   crowd until some stars there cannot be clicked at all, so the node list stands beside Back as a
   second way to every star instead of sleeping until it is focused */
@media (min-width:561px) and (max-height:600px) {
  ${T} .con-picker, ${T} .con-picker:not(:focus-within) { position:static; transform:none; margin:0 0 0 auto; gap:10px; }
  ${T} select.k-select.con-select { min-width:clamp(200px, 22vw, 280px); min-height:44px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
    padding:12px 18px 12px 0; }
}
/* too narrow for the dial to stand (it needs 360px of sky): the node list takes its place, as a
   field beside Back in the docked foot, and the zoom reading it would report sleeps with it */
@media (max-width:560px) {
  ${T} > .k-stage.con-stage { display:none; }
  ${T} .con-view { display:none; }
  ${T} .con-picker, ${T} .con-picker:not(:focus-within) { position:static; transform:none; flex:1 1 150px; flex-direction:column; align-items:stretch; margin:0; gap:2px; }
  ${T} select.k-select.con-select { flex:1 1 auto; min-width:0; min-height:44px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
    padding:12px 18px 12px 0; } /* the words centred in the 44px field, not standing at its top */
}
/* ui-polish-67: on desktop frames up to 1500 wide the three corner readings stand in their own grid
   columns (their words overflowed a 9ch box and ran into each other: "RESEARCH" into "UNLOCKED"),
   and the cost words wrap in their own cell instead of running off the frame ("RESEARCH POINT|" at
   1280); below, the hour-verb curve reads as two balanced lines left of the dial */
@media (min-width:761px) and (max-width:1500px) {
  ${T} > .k-corner.con-corner { display:grid !important; grid-template-columns:repeat(3, auto); justify-content:space-between; column-gap:12px !important; row-gap:0 !important; }
  ${T} > .k-corner.con-corner .con-read { align-items:flex-end; }
  ${T} .con-read__w { max-width:none; white-space:normal; text-align:right; letter-spacing:0; }
  ${T} .con-cost dt, ${T} .con-cost__sub { min-width:0; white-space:normal; overflow-wrap:normal; }
}
/* 1101–1500: the two costs stay side by side; the "% held" line runs under its gauge and figure,
   so only the cost word wraps ("RESEARCH / POINTS") and the subgrid keeps both figures level */
@media (min-width:1101px) and (max-width:1500px) {
  ${T} .con-cost__gauge { grid-row:1 / span 2; align-self:center; }
  ${T} .con-cost__sub { grid-column:1 / -1; }
}
/* the 270px reading of a ≤1100 frame: the reading words close up a little so the three stand apart */
@media (min-width:761px) and (max-width:1100px) {
  ${T} .con-read__w { letter-spacing:0; }
}
@media (min-width:761px) {
  /* the title stands over the dial's own rows, so a second curve line never pushes the reading down */
  ${T} > .k-title { grid-row:1 / 3; }
  ${T} > .k-title .con-curve { max-width:28ch; white-space:normal; text-wrap:balance; line-height:1.3;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; }
}
/* ...except on a narrow short or mid-height frame (1024×480, 960×540), where the dial's top-left star
   names stand at the curve's second line: there it keeps master's one clipped line */
@media (min-width:761px) and (max-width:1100px) and (max-height:600px) {
  /* 20vw (192px at 960) cut the key's chevron; the head has clear sky to ~30vw above the rim names */
  ${T} > .k-title .con-curve { display:block; max-width:min(300px, 30vw); white-space:nowrap; }
}
/* ui-polish-67: a short desktop frame (≤500 tall) gave the reading ~200px, so the costs stacked one
   over the other and Unlock sat under the column's fade. The two costs stand side by side as words
   and figures (the held-share gauge says what the "% held" line already says), the chrome tightens,
   and Unlock stands on the first paint */
@media (min-width:761px) and (max-height:500px) {
  ${T} > .con-side { padding:8px 0 14px;
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 12px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 12px), transparent); }
  ${T} .con-dossier { gap:4px; }
  ${T} .con-dossier__name { font-size:22px; }
  ${T} .con-dossier__state { font-size:14px; line-height:1.3; }
  ${T} dl.con-dossier__cost { grid-template-columns:repeat(2, minmax(0, 1fr)); column-gap:12px; row-gap:0; margin:2px 0 0 !important; }
  ${T} .con-cost { grid-template-columns:minmax(0, 1fr); }
  ${T} .con-cost__gauge { display:none; }
  ${T} .con-cost dt { line-height:1.2; letter-spacing:0; }
  ${T} .con-cost dd { font-size:24px; margin-top:1px; }
  ${T} .con-cost__sub { margin-top:2px; letter-spacing:0; }
  ${T} .con-actions { margin:4px 0 2px; }
  ${T} .con-actions .orr-lampkey { min-height:38px !important; }
  /* the foot keeps Back and the zoom reading on one row where the column allows, and a tighter
     second row where it does not */
  ${T} > .k-foot.con-foot { column-gap:14px; }
  ${T} > .k-foot .con-back.sf-back.k-word { padding:6px 0 8px !important; min-height:36px !important; letter-spacing:0 !important; }
  ${T} > .k-foot .con-back.sf-back.k-word::before { margin-right:8px !important; }
  ${T} > .k-foot .con-back.sf-back.k-word::after { margin-left:10px !important; }
  ${T} .con-view { gap:8px; }
}
/* review: at 1101–1199 a cost cell is ~85px beside its gauge, and the single word "RESEARCH" still ran
   past it ("RESEARCI" at 1101); there the cost word takes the cell's full width over gauge and figure */
@media (min-width:1101px) and (max-width:1199px) {
  ${T} .con-cost dt { grid-column:1 / -1; }
  ${T} .con-cost__gauge { grid-row:2; }
}
/* review: just past 1500 the corner words go back to one line and ran together ("CREDITSRESEARCH POINTS"
   at 1501–1680), and "RESEARCH POINTS" ran to the frame's edge. Up to the 1080p band the corner keeps
   its three columns of wrapped words and the costs keep the 1101–1500 arrangement */
@media (min-width:1501px) and (max-width:1799px) {
  ${T} > .k-corner.con-corner { display:grid !important; grid-template-columns:repeat(3, auto); justify-content:space-between; column-gap:12px !important; row-gap:0 !important; }
  ${T} .con-read__w { white-space:normal; text-align:right; }
  ${T} .con-cost dt, ${T} .con-cost__sub { min-width:0; white-space:normal; overflow-wrap:normal; }
  ${T} .con-cost__gauge { grid-row:1 / span 2; align-self:center; }
  ${T} .con-cost__sub { grid-column:1 / -1; }
}
/* 1080p band + achievements-matched 1440p/4K zoom */
@media (min-width:1800px) and (max-width:2199px) and (min-height:1000px) {
  ${T}.k-screen { zoom:1.12; }
}
@media (min-width:2200px) and (min-height:1200px) {
  ${T}.k-screen { zoom:1.25; --k-s:1; }
}
@media (min-width:3400px) and (min-height:1900px) {
  ${T}.k-screen { zoom:1.85; --k-s:1; }
}
/* ui-polish-280: the three corner readings (credits, research points, unlocked) were loose type over the
   dial's sky, and "RESEARCH POINTS" broke under its figure while its neighbours stood on one line. On
   desktop frames each reading now sits in its own hairline card, figure over a one-line word, the cards
   sized to their words so the corner reads as one set (as the Codex unlock counts do). Padding, gap and
   line-height stay tight so the card row is no taller than the old loose corner on short frames */
@media (min-width:761px) {
  ${T} > .k-corner.con-corner { display:grid !important; grid-template-columns:repeat(3, auto); justify-content:stretch; align-items:stretch;
    column-gap:clamp(6px, .6vw, 10px) !important; row-gap:0 !important; text-align:left; }
  ${T} > .k-corner.con-corner .con-read { box-sizing:border-box; align-items:flex-start; justify-content:flex-start; gap:2px;
    padding:clamp(4px, .6vh, 9px) clamp(7px, .6vw, 12px); border:1px solid rgb(${BONE} / .16); border-radius:2px;
    background:rgb(12 12 14 / .62); }
  ${T} > .k-corner.con-corner .con-read__n { font-size:clamp(20px, min(1.6vw, 3.4vh), 40px); line-height:1.05; text-shadow:none; }
  ${T} > .k-corner.con-corner .con-read__w { font-size:12px; max-width:none; white-space:nowrap; text-align:left; letter-spacing:0; line-height:1.2; text-shadow:none; }
}
/* the 270–320px reading of a ≤1280 frame: the three words hold one line only in the label's narrow cut with the
   letters closed up, each card as wide as its word */
@media (min-width:761px) and (max-width:1280px) {
  ${T} > .k-corner.con-corner { column-gap:5px !important; }
  ${T} > .k-corner.con-corner .con-read { min-width:max-content; padding:4px 6px; }
  ${T} > .k-corner.con-corner .con-read__n { font-size:clamp(19px, 1.6vw, 21px); }
  ${T} > .k-corner.con-corner .con-read__w { letter-spacing:0; font-stretch:78% !important; font-variation-settings:normal !important; }
}
/* 1281–1560: the corner column is ~330px but its three one-line words need ~380 ("RESEARCH POINTS" ran
   under UNLOCKED at 1440). Let each word wrap inside its own chip; the chips stay equal height. */
@media (min-width:1281px) and (max-width:1560px) {
  ${T} > .k-corner.con-corner .con-read { min-width:0; }
  ${T} > .k-corner.con-corner .con-read__w { white-space:normal; overflow-wrap:normal; text-wrap:balance; }
}
@media (forced-colors:active) {
  ${T} > .con-side::before, ${T} > .k-title::before { display:none; }
  ${T} .con-cost__fill { stroke:Highlight; }
}
`;

const A = 'html body #screens > .k-screen.con-achievements';

const ACHIEVEMENTS = `
${A} { box-sizing:border-box; display:grid !important;
  padding:clamp(20px, 3.4vh, 52px) clamp(24px, 3.2vw, 80px) clamp(14px, 2.4vh, 36px) !important;
  grid-template-columns:minmax(0, 1fr) clamp(290px, 25vw, 520px) !important; grid-template-rows:auto minmax(0, 1fr) auto !important;
  grid-template-areas:"title read" "stage read" "foot foot" !important; column-gap:clamp(18px, 3vw, 72px) !important; row-gap:clamp(6px, 1.4vh, 20px) !important; }
${A}::before { background:radial-gradient(120% 90% at 32% 50%, rgb(7 7 8 / .76), rgb(7 7 8 / .88) 70%) !important; }
${A} > .k-title { grid-area:title; max-width:none; padding-right:0 !important; display:block; }
${A} > .k-title .con-title { width:fit-content; margin:0; ${DISPLAY} font-size:clamp(32px, min(2.8vw, 5vh), 52px) !important; line-height:.92 !important;
  letter-spacing:.02em !important; color:rgb(${WARM}) !important; white-space:nowrap; ${HALO} }
${A} > .k-title .con-sub { margin:clamp(6px, 1vh, 12px) 0 0 !important; ${READ} font-size:clamp(14px, min(.9vw, 1.7vh), 19px) !important; line-height:1.35; color:rgb(${BONE} / .88) !important; ${HALO} }
/* the categories: words standing on a ruler, a bone bead under the one in view */
${A} .k-hang.con-filters { grid-area:auto; overflow:visible !important; max-height:none; min-width:0; margin:0 0 0 clamp(24px, 3.4vw, 72px); align-self:flex-end; }
${A} .con-filters .k-words { display:flex !important; flex-direction:row !important; flex-wrap:nowrap; gap:clamp(14px, 2vw, 44px) !important; margin:0; padding:0 8px; list-style:none; }
${A} .con-filters .k-words > li { margin:0; padding:0; }
${A} .con-filters .k-word { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; min-height:36px; cursor:pointer; position:relative;
  ${LABEL} font-size:clamp(12px, .66vw, 14px); letter-spacing:.2em; color:rgb(${BONE} / .88); white-space:nowrap; }
${A} .con-filters .k-word::before, ${A} .con-filters .k-word::after { content:none !important; display:none !important; }
${A} .con-filters .k-word:hover { color:rgb(${WARM}); }
${A} .con-filters .k-word[aria-current="true"] { color:rgb(${WARM}); }
${A} .con-filters .k-word:focus-visible { outline:none !important; color:rgb(${WARM}); }
${A} .con-filters .k-word:focus-visible::before { content:"" !important; display:block !important; position:absolute; left:-9px; top:50%; width:2px; height:14px; margin-top:-7px;
  background:rgb(${WARM}); box-shadow:0 0 6px rgb(${WARM} / .6); }
/* word-scale under filters: raise mute chrome without washing the warm bead */
${A} .orr-svg .con-wordscale__rule { stroke:rgb(${BONE} / .48); }
${A} .orr-svg .con-wordscale__fine { stroke:rgb(${BONE} / .28); }
${A} .orr-svg .con-wordscale__stop { stroke:rgb(${BONE} / .72); }
${A} .orr-svg text.con-wordscale__n { fill:rgb(${BONE} / .78); }
/* stage orrery mute chrome: brighter tracks / hub / labels on void */
${A} .orr-svg .con-morr__track { stroke:rgb(${BONE} / .68); }
${A} .orr-svg .con-morr__trackbloom { stroke:rgb(${BONE} / .4); }
${A} .orr-svg .con-morr__ring.is-dim .con-morr__track { stroke:rgb(${BONE} / .52); }
${A} .orr-svg .con-morr__gscale { stroke:rgb(${BONE} / .4); }
${A} .orr-svg text.con-morr__ringname { fill:rgb(${BONE} / .84); }
${A} .orr-svg .con-morr__ring.is-dim text.con-morr__ringname { fill:rgb(${BONE} / .78); }
${A} .orr-svg .con-morr__ring.is-dim text.con-morr__ringname tspan { fill:rgb(${BONE} / .86); }
${A} .con-morr__of { color:rgb(${BONE} / .84); }
${A} .con-morr__lsub { color:rgb(${BONE} / .82); }
${A} .con-morr__lname { color:rgb(${BONE} / .92); }
/* the grid of medals */
${A} > .k-title, ${A} > .k-foot { position:relative; z-index:3; }
${A} > .k-stage.con-medal-stage { grid-area:auto; grid-column:1; grid-row:1 / 3; position:relative; z-index:1; min-width:0; min-height:0; margin:0; padding:0 !important; border:0 !important;
  background:none !important; box-shadow:none !important; overflow:visible !important; -webkit-mask-image:none !important; mask-image:none !important; animation:none !important; max-width:none !important; }
/* stage medals on void: slightly brighter dim chrome */
${A} .con-medal.is-dim:not(:hover):not(:focus-visible) .orr-svg .con-medal__ghost { stroke:rgb(${BONE} / .62); }
${A} .con-medal.is-dim:not(:hover):not(:focus-visible) .orr-svg .con-medal__ghostband { stroke:rgb(${BONE} / .4); }
${A} .con-medal[data-state="going"] .orr-svg .con-medal__ghost { stroke:rgb(${BONE} / .38); }
/* the chosen medal's line */
${A} > .con-medal-read { grid-area:read; position:relative; z-index:1; align-self:center; display:flex; flex-direction:column; align-items:flex-start; gap:clamp(6px, 1.1vh, 14px);
  min-width:0; padding:0 0 clamp(20px, 6vh, 90px); }
${A} > .con-medal-read::before { ${POOL('-14% -20% -8% -24%')} }
${A} .con-medal-read > * { margin:0; }
${A} .con-medal-read__dial { position:relative; width:clamp(150px, 12vw, 280px); height:clamp(150px, 12vw, 280px); margin:0 0 clamp(6px, 1.4vh, 18px) !important; --ms:clamp(150px, 12vw, 280px); }
${A} .con-medal-read__dial > .con-medal__body { position:absolute; inset:5%; border-radius:50% !important; background:rgb(8 8 9 / .96); }
${A} .con-medal-read__dial > .con-medal__art { position:absolute; left:7%; top:7%; width:86%; height:86%; object-fit:contain; }
${A} .con-medal-read__dial[data-state="locked"] .con-medal__glyph:has(.con-medal__emblem) { opacity:.4; }
${A} .con-medal-read__dial .orr-svg .con-medal__arc { stroke-width:3.5; }
${A} .con-medal-read__dial .orr-svg .con-medal__bloom { stroke-width:10; }
${A} .con-medal-read__rim { position:absolute; left:-30px; top:-30px; width:calc(100% + 60px); height:calc(100% + 60px); overflow:visible; }
${A} .con-medal-read__rim text { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size: 12px; letter-spacing:.3em; text-transform:uppercase; fill:rgb(${WARM} / .9); }
${A} .con-medal-read__dial > svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; }
${A} .con-medal-read__dial > .con-medal__art { opacity:.34; }
${A} .con-medal-read__dial[data-state="going"] > .con-medal__art { opacity:.66; }
${A} .con-medal-read__dial[data-state="earned"] > .con-medal__art { opacity:1; }
${A} .con-medal-read__dial.has-art > .con-medal__glyph { display:none; }
${A} .con-medal-read__dial.has-art.has-glyph > .con-medal__glyph { display:grid; }
${A} .con-medal-read__dial .con-medal__glyph { color:rgb(${BONE} / .8); }
${A} .con-medal-read__dial[data-state="earned"] .con-medal__glyph { color:rgb(${WARM}); }
${A} .con-medal-read__dial[data-state="going"] .con-medal__glyph { color:rgb(${BONE} / .88); }
${A} .con-medal-read__dial .orr-svg .con-medal__ghost { stroke:rgb(${BONE} / .55); }
${A} .con-medal-read__dial[data-state="earned"] .orr-svg .con-medal__ghost { stroke-dasharray:none; stroke:rgb(${WARM} / .58); }
${A} .con-medal-read__dial[data-state="earned"] .orr-svg .con-medal__inner { stroke:rgb(${WARM} / .58); }
${A} .con-medal-read__dial[data-state="going"] .orr-svg .con-medal__ghost { stroke-dasharray:none; stroke:rgb(${BONE} / .38); }
${A} .con-medal-read__dial .orr-svg .con-medal__ticks { stroke:rgb(${BONE} / .58); }
${A} .con-medal-read__kicker { ${LABEL} font-size:clamp(12px, .62vw, 13px); letter-spacing:.24em; word-spacing:.16em; color:rgb(${BONE} / .82); }
${A} .con-medal-read__kicker span { margin:0 .3em; }
${A} .con-medal-read__kicker .con-medal-read__state { margin:0; white-space:nowrap; }
${A} .con-medal-read__name { ${DISPLAY} font-size:clamp(22px, min(1.75vw, 3.3vh), 36px); line-height:1.02; letter-spacing:.02em; color:rgb(${WARM}); text-wrap:balance; ${HALO} }
${A} .con-medal-read__line { ${READ} font-size:clamp(15px, .9vw, 19px); line-height:1.45; color:rgb(${BONE} / .9); max-width:34ch; }
${A} .con-medal-read__figure { display:flex; align-items:baseline; gap:12px; margin-top:clamp(4px, 1vh, 12px) !important; }
${A} .con-medal-read__n { ${NUMERAL} font-size:clamp(44px, min(3.4vw, 6vh), 88px); line-height:.9; color:var(--dp-phos, #dfeeff); }
${A} .con-medal-read[data-state="locked"] .con-medal-read__n { color:var(--dp-phos, #dfeeff); }
${A} .con-medal-read__of { ${LABEL} font-size:clamp(12px, .62vw, 13px); letter-spacing:.18em; color:rgb(${BONE} / .82); }
${A} .con-medal-read__status { ${LABEL} font-size:clamp(12px, .6vw, 12.5px); letter-spacing:.16em; color:rgb(${BONE} / .8); }
/* the foot: ‹ BACK + ESC keycap (matches settings/save-load/help/credits/codex/mission-log) */
${A} > .k-foot.con-foot { grid-area:foot; display:flex; align-items:center; min-height:0; margin:0; padding:0; border:0; background:none; }
${A} > .k-foot .k-words { display:flex; margin:0; padding:0; list-style:none; }
${A} > .k-foot .con-back.sf-back.k-word { all:unset !important; box-sizing:border-box !important; cursor:pointer !important; display:inline-flex !important; align-items:baseline !important; gap:0 !important;
  padding:10px 0 12px !important; min-height:44px !important; ${LABEL_IMPORTANT} font-size:13.5px !important; letter-spacing:.1em !important; color:rgb(255 253 248) !important;
  background:linear-gradient(0deg, rgb(${BONE} / .28) 0 1.5px, transparent 1.5px) 0 100% / 120px 100% no-repeat !important; text-shadow:none !important; }
${A} > .k-foot .con-back.sf-back.k-word::before { all:unset !important; content:"‹" !important; display:inline !important; margin-right:12px !important; font-size:15px !important; color:rgb(${BONE} / .6) !important; }
${A} > .k-foot .con-back.sf-back.k-word::after { all:unset !important; content:"ESC" / "" !important; display:inline-block !important; margin-left:16px !important; padding:3px 7px 4px !important;
  ${LABEL_IMPORTANT} font-size:12px !important; letter-spacing:.06em !important; line-height:1 !important;
  color:rgb(${BONE} / .9) !important; background:rgb(${BONE} / .1) !important; border:1px solid rgb(${BONE} / .5) !important; border-radius:3px !important;
  box-shadow:inset 0 -1px 0 rgb(0 0 0 / .35) !important; vertical-align:baseline !important; }
${A} > .k-foot .con-back.sf-back.k-word:is(:hover, :focus-visible) { color:var(--dp-hand-hot, #ffd98c) !important; outline:none !important; text-decoration:none !important; }
${A} > .k-foot .con-back.sf-back.k-word:focus-visible::after { color:rgb(255 253 248) !important; border-color:rgb(255 253 248 / .45) !important; }
/* 1080p band: match settings/save-load/credits/codex/mission-log composition zoom */
@media (min-width:1800px) and (max-width:2199px) and (min-height:1000px) {
  ${A} { zoom:1.12; }
}
@media (min-width:2200px) and (min-height:1200px) {
  ${A} { zoom:1.25; --k-s:1; }
}
@media (min-width:3400px) and (min-height:1900px) {
  ${A} { zoom:1.85; --k-s:1; }
}
@media (max-width:1400px) {
  ${A} { grid-template-columns:minmax(0, 1fr) clamp(290px, 26vw, 340px) !important; }
}
/* The 761–1100px reading column needs a little more room at 960px to keep the medal state phrase
   whole on one line. The category, separator, and progress words remain the original live reading. */
@media (min-width:761px) and (max-width:1100px) {
  ${A} .con-medal-read__kicker { letter-spacing:0; }
  ${A} .con-medal-read__kicker span { margin:0 .2em; }
  ${A} .con-medal-read__kicker .con-medal-read__state { margin:0; }
}
/* an upright phone or a window under 560px wide: one column. Title, then the medal orrery at full width
   (it stands down under 320px wide), then the chosen medal's reading, then the categories on
   their own row over Back. The screen scrolls if the reading runs long. */
@media (max-width:560px) {
  ${A} { grid-template-columns:minmax(0, 1fr) !important; grid-template-rows:auto auto auto auto !important;
    grid-template-areas:"title" "stage" "read" "foot" !important; padding:clamp(16px, 3vh, 28px) 20px clamp(12px, 2vh, 20px) !important;
    row-gap:clamp(10px, 2vh, 18px) !important; overflow-y:auto !important; align-content:start; }
  ${A} > .k-title .con-title { font-size:clamp(26px, 7.8vw, 44px) !important; }
  ${A} > .k-stage.con-medal-stage { grid-area:stage; grid-column:auto; grid-row:auto; height:clamp(320px, 96vw, 440px); margin:0 -10px; }
  ${A} > .con-medal-read { grid-area:read; align-self:start; padding:0; }
  ${A} .con-medal-read__dial { display:none; }
  ${A} .con-medal-read__name { font-size:clamp(22px, 6.4vw, 28px); }
  ${A} > .k-foot.con-foot { display:flex !important; flex-direction:column-reverse !important; align-items:stretch !important; gap:14px !important; }
  ${A} .k-hang.con-filters { margin:0 -8px; padding:0 8px 15px; align-self:stretch; overflow-x:auto !important; scrollbar-width:none;
    clip-path:inset(-40px 0 -40px 5px); }
  /* Keep category words separate and counts above the scroller's bottom fade. */
  ${A} .con-filters .con-wordscale { width:100%; }
  ${A} .con-filters .k-words { gap:6px !important; padding:0; justify-content:space-between; }
  ${A} .con-filters .k-word { font-size:12px; letter-spacing:0; font-stretch:100%; }
  ${A} > .k-foot .k-words:not(.con-filters .k-words) { align-self:flex-start; }
}
/* a 561–760 window at least 520 tall: the orrery stands down under 320px of width, so the reading narrows to
   190px (its dial to 132px) and the categories take their own row over Back, at full width, so CAREER isn't cut.
   Shorter windows (phone landscape, 640x461) keep the default layout, where the extra row would crush the stage */
@media (min-width:561px) and (max-width:760px) and (min-height:520px) {
  ${A} { grid-template-columns:minmax(0, 1fr) 190px !important; column-gap:16px !important; padding-left:16px !important; padding-right:16px !important; }
  ${A} .con-medal-read__dial { width:132px; height:132px; --ms:132px; }
  ${A} > .k-foot.con-foot { display:flex !important; flex-direction:column-reverse !important; align-items:stretch !important; gap:10px !important; }
  ${A} .k-hang.con-filters { margin:0; align-self:stretch; }
  ${A} .con-filters .k-words { justify-content:space-between; padding:0; }
  ${A} > .k-foot .k-words:not(.con-filters .k-words) { align-self:flex-start; }
}
/* the narrowest phones (360): tighten the category words (still 12px, the type floor) so CAREER fits the row, and widen
   the scroller into the side padding so the first count (0/22) isn't cut at its left edge */
@media (max-width:380px) {
  ${A} .k-hang.con-filters { margin:0 -8px; padding:0 8px; }
  ${A} .con-filters .k-words { gap:3px !important; }
  ${A} .con-filters .k-word { font-size:12px; letter-spacing:-.01em; }
}
/* a short desktop frame: the medal orrery stands down below ~280px of stage height
   (constellationMedals.js). Reclaim padding + foot so the stage clears that floor and the
   dial keeps room for its title without wrapping the kicker. */
@media (min-width:761px) and (max-height:460px) {
  ${A} { padding:clamp(10px, 2.2vh, 18px) clamp(20px, 2.6vw, 48px) clamp(6px, 1.4vh, 12px) !important;
    row-gap:4px !important; }
  ${A} > .k-title .con-title { font-size:clamp(26px, min(3vw, 5.2vh), 48px) !important; }
  ${A} > .k-title .con-sub { margin:4px 0 0 !important; font-size:clamp(12px, 1.5vh, 15px) !important; }
  ${A} .k-hang.con-filters { margin-left:clamp(16px, 2.2vw, 40px); }
  ${A} .con-filters .k-words { gap:clamp(10px, 1.6vw, 28px) !important; padding:0 4px; }
  ${A} .con-filters .k-word { min-height:26px; font-size:12px; letter-spacing:0; }
  ${A} .con-wordscale { --con-scale-h:26px; }
  ${A} > .k-foot .con-back.sf-back.k-word { padding:4px 0 6px !important; min-height:32px !important; font-size:12px !important; }
  ${A} > .k-foot .con-back.sf-back.k-word::before { margin-right:8px !important; font-size:13px !important; }
  ${A} > .k-foot .con-back.sf-back.k-word::after { margin-left:10px !important; padding:2px 6px 3px !important; font-size:12px !important; }
  ${A} > .con-medal-read { gap:clamp(4px, .8vh, 8px); padding-bottom:clamp(6px, 1.6vh, 20px); }
  ${A} .con-medal-read__dial { width:clamp(112px, 11vw, 168px); height:clamp(112px, 11vw, 168px);
    margin:0 0 clamp(4px, 1vh, 10px) !important; --ms:clamp(112px, 11vw, 168px); }
  ${A} .con-medal-read__rim { left:-22px; top:-22px; width:calc(100% + 44px); height:calc(100% + 44px); }
  ${A} .con-medal-read__rim text { font-size:12px; letter-spacing:0; }
  ${A} .con-medal-read__kicker { font-size:12px; letter-spacing:0; white-space:nowrap; }
  ${A} .con-medal-read__name { font-size:clamp(18px, min(1.6vw, 3vh), 28px); }
  ${A} .con-medal-read__line { font-size:clamp(13px, .8vw, 16px); }
}
@media (min-width:761px) and (max-height:400px) {
  ${A} { padding:8px clamp(16px, 2.2vw, 36px) 4px !important; row-gap:2px !important; }
  ${A} > .k-title .con-title { font-size:clamp(22px, 4.8vh, 36px) !important; }
  ${A} > .k-title .con-sub { margin:2px 0 0 !important; }
  ${A} .con-filters .k-word { min-height:22px; }
  ${A} .con-wordscale { --con-scale-h:22px; }
  ${A} > .k-foot .con-back.sf-back.k-word { padding:2px 0 4px !important; min-height:28px !important; }
  ${A} .con-medal-read__dial { width:clamp(96px, 10vw, 140px); height:clamp(96px, 10vw, 140px);
    margin:0 0 4px !important; --ms:clamp(96px, 10vw, 140px); }
}
@media (forced-colors:active) {
  ${A} > .con-medal-read::before, ${A} > .k-stage.con-medal-stage::before { display:none; }
}
/* ── The type system for the research screens (pilot tree, tech tree), 2026-11-24 ───────────────
   The same system as every Swarm screen: sentence case, no letter-spacing, one text face, white on a
   neutral dark; the display face for the title only. The base classes still set capitals, wide tracking
   and the stretched face on the stat boxes, the detail card and the legend. SVG text inside the tree
   (its ring labels and tier marks) keeps its own engraving. */
html body #screens#screens > .k-screen.con-research { color:#f4f5f7 !important; }
html body #screens#screens > .k-screen.con-research :not(svg, svg *) {
  text-transform:none !important; letter-spacing:0 !important;
  font-family:var(--dp-face-read, "Instrument Sans"), system-ui, sans-serif !important; }
html body #screens#screens > .k-screen.con-research :is(h1, .k-t-title, .con-title) {
  font-family:var(--dp-face-display, "Archivo"), sans-serif !important;
  font-variation-settings:normal !important; font-weight:800 !important; letter-spacing:-.02em !important;
  font-size:40px !important; line-height:1.1 !important; color:#ffffff !important; }
html body #screens#screens > .k-screen.con-research .con-dossier__name {
  font-family:var(--dp-face-display, "Archivo"), sans-serif !important;
  font-variation-settings:normal !important; font-weight:800 !important; letter-spacing:-.01em !important; color:#ffffff !important; }
/* the names and counts engraved round the rings keep their face; they lose the capitals and the tracking */
html body #screens#screens > .k-screen.con-research .orr-svg text { text-transform:none !important; letter-spacing:0 !important; }
html body #screens#screens > .k-screen.con-research :is(h1, .k-t-title) {
  font-family:var(--dp-face-display, "Archivo"), sans-serif !important;
  font-variation-settings:normal !important; font-weight:800 !important; letter-spacing:-.02em !important;
  font-size:40px !important; line-height:1.1 !important; color:#ffffff !important; }
/* The Pilot Tree reading states effect, cost and prerequisite. That column scrolls so the
   facts stay reachable beside the dial instead of running under the foot. On a phone the
   page itself scrolls, and the title yields so the first line is not cut. */
html body #screens#screens > #sf-pilottree.con-research > .con-side {
  overflow-x:hidden; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; }
@media (max-width:760px) {
  html body #screens#screens > #sf-pilottree.con-research > .con-side { overflow:visible; }
  html body #screens#screens > #sf-pilottree.con-research > .k-title .con-title {
    font-size:clamp(28px, 8vw, 36px) !important; }
  html body #screens#screens > #sf-pilottree.con-research > .k-title .con-sub { max-width:none; }
}

/* ── The detail card, the key and the way back on the research screens (2026-11-25) ──────────────
   The card still had the old instrument finish: a scanline texture, a bone frame with an inset light,
   a name set 25% wide, numerals at weight 250, and a gold key with a lit top edge in a wide face. The
   screen titles were set 25% wide too, so "Research" stood stretched beside the normal-width titles of
   the Swarm screens. On the tech tree the key came before the description, and a label sat as far from
   its own value as from the next label, so nothing grouped. */
${R2} { font-synthesis:none; font-variant-numeric:tabular-nums; }
${R2} :is(h1, .k-t-title, .con-title) { font-stretch:normal !important; text-shadow:var(--dp-fin-ink-drop) !important; }
${R2} > .k-corner.con-corner .con-read {
  padding:8px 12px !important; border:1px solid rgb(255 255 255 / .09) !important; border-radius:2px !important;
  background:rgb(13 14 18 / .92) !important; box-shadow:var(--dp-fin-well) !important; }
${RD} { gap:0 !important; padding:20px 20px 18px !important; background:var(--dp-fin-sheen), #141416 !important;
  border:1px solid rgb(255 255 255 / .12) !important; border-radius:2px !important;
  box-shadow:var(--dp-fin-plate) !important; }
/* reading order: label, name, tagline, state, what it does, the facts, the key last */
${RD} > * { order:5; margin-top:8px !important; }
${RD} > .con-dossier__poster {
  order:-1; width:clamp(84px, 14vh, 144px); aspect-ratio:1; flex:none; margin:0 0 14px !important; }
${RD} > .con-dossier__kicker { order:0; margin-top:0 !important; }
${RD} > .con-dossier__name { order:1; margin-top:6px !important; font-stretch:normal !important; font-size:28px !important; line-height:1.15 !important; }
${RD} > .con-dossier__name + .con-sentence { order:2; }
${RD} > .con-dossier__state { order:3; color:#f4f5f7 !important; font-size:16px !important; }
${RD} > .con-dossier__verb { order:4; }
${RD} > .con-dossier__cost { margin-top:16px !important; }
/* a label and its value are a pair: 3px between them, 20px before the next label */
${RD} > .con-caps { margin-top:20px !important; }
${RD} > .con-caps + * { margin-top:3px !important; }
${RD} > .con-actions { order:9; margin:18px 0 0 !important; }
${RD} .con-why { display:inline-flex; align-items:center; width:auto; padding:6px 12px 6px 26px; border-radius:2px;
  background:var(--dp-fin-well-bg); border:1px solid rgb(255 255 255 / .09); box-shadow:var(--dp-fin-well); }
${RD} .con-why::before { left:10px; top:6px; }
${RD} :is(.con-dossier__kicker, .con-caps, .con-cost dt, .con-cost__sub) {
  font-stretch:normal !important; font-variation-settings:normal !important; font-weight:600 !important; color:#9a9da4 !important; }
${RD} .con-dossier__kicker span { margin:0 6px !important; }
${RD} .con-cost dd { font-family:var(--dp-face-display, "Archivo"), sans-serif !important; font-stretch:normal !important;
  font-variation-settings:normal !important; font-weight:800 !important; font-size:28px !important; line-height:1.1 !important; color:#ffffff !important; }
${RD} .con-sentence { color:#c9cbcf !important; font-size:15px !important; line-height:1.45 !important; }
/* the gold key: normal width, shared top-lit outdented key finish */
${RD} .con-actions .orr-lampkey { font-stretch:normal !important; font-variation-settings:normal !important; font-weight:700 !important; font-size:15px !important;
  height:44px !important; min-height:44px !important; border-radius:2px !important; }
${RD} .con-actions .orr-lampkey::before { border-radius:2px !important; }
${RD} .con-actions .orr-lampkey:focus-visible { outline:2px solid #ffffff !important; outline-offset:2px !important; }
/* ‹ Back: outdented tactile key with recessed Esc keycap */
${R2} > .k-foot .con-back.sf-back.k-word {
  align-items:center !important; padding:8px 14px 8px 12px !important; min-height:40px !important;
  border:1px solid rgb(255 255 255 / .12) !important; border-radius:2px !important;
  background:var(--dp-fin-key-face), #1a1a1d !important; box-shadow:var(--dp-fin-key) !important;
  text-transform:none !important; letter-spacing:0 !important;
  font-family:var(--dp-face-read, "Instrument Sans"), system-ui, sans-serif !important; font-variation-settings:normal !important; font-stretch:normal !important;
  font-weight:600 !important; font-size:14px !important; color:#f4f5f7 !important;
  transition:color 140ms ease-out, border-color 140ms ease-out, background-color 140ms ease-out,
    transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)); }
${R2} > .k-foot .con-back.sf-back.k-word:is(:hover, :focus-visible) {
  color:#ffffff !important; border-color:rgb(255 255 255 / .3) !important;
  background:var(--dp-fin-key-face), #242428 !important; transform:translateY(-1px); }
${R2} > .k-foot .con-back.sf-back.k-word:active {
  transform:translateY(1px); box-shadow:var(--dp-fin-key-down) !important; }
${R2} > .k-foot .con-back.sf-back.k-word::after { content:"Esc" / "" !important; text-transform:none !important; letter-spacing:0 !important;
  font-family:var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace) !important; font-variation-settings:normal !important; font-stretch:normal !important;
  font-weight:600 !important; font-size:12px !important; margin-left:12px !important;
  background:rgb(0 0 0 / .35) !important; border:1px solid rgb(255 255 255 / .14) !important;
  box-shadow:var(--dp-fin-well) !important; border-radius:4px !important; }
html.sf-reduce-motion ${R2} > .k-foot .con-back.sf-back.k-word { transition:none !important; }
html.sf-reduce-motion ${R2} > .k-foot .con-back.sf-back.k-word:is(:hover, :focus-visible, :active) { transform:none !important; }
/* Put the useful decision before the unlock inventory on shallow displays. */
${RD} > .con-dossier__state[data-state="available"] { color:#90e6ce !important; }
${RD} > .con-dossier__state[data-state="funding"] { color:#ffd185 !important; }
@media (orientation:landscape) and (max-height:740px) {
  ${RD} { padding:clamp(9px,2vh,14px) 14px !important; }
  ${RD} > * { margin-top:4px !important; }
  ${RD} > .con-dossier__name { margin-top:3px !important; font-size:clamp(19px,3.5vh,24px) !important; }
  ${RD} > .con-dossier__state, ${RD} .con-sentence { font-size:14px !important; line-height:1.25 !important; }
  ${RD} > .con-dossier__cost { margin-top:6px !important; order:4; }
  ${RD} .con-cost dd { font-size:clamp(18px,3vh,22px) !important; }
  ${RD} > .con-actions { order:4; margin-top:8px !important; }
  ${RD} > .con-caps { margin-top:10px !important; }
}
@media (orientation:landscape) and (max-height:500px) {
  ${RD}:has(> .con-dossier__poster) { position:relative; }
  ${RD} > .con-dossier__poster { position:absolute; top:9px; right:12px; width:52px; margin:0 !important; }
  ${RD}:has(> .con-dossier__poster) > :is(.con-dossier__kicker,.con-dossier__name,.con-dossier__state) { padding-right:60px; }
  ${RD}:has(> .con-dossier__poster) > .con-dossier__name + .con-sentence { order:6; }
  ${RD}:has(> .con-dossier__poster) > .con-dossier__verb { margin-top:8px !important; }
  ${R2} > .k-corner.con-corner .con-read { padding:5px 9px !important; }
}
`;

export const CONSTELLATION_CSS = RESEARCH + ACHIEVEMENTS;
