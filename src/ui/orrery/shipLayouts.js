// ORRERY composition for THE SHIP (design/frontend/ORRERY.md §6) — the flight host of the shared
// shipworks stage (src/ui/station/screens/shipworks.js, host 'flight'). The dock host is styled by
// shipworksLayouts.js (`.orr-station .sx-sw`), whose header reserves this file: "THE SHIP keeps its
// own sheet". Same instrument voice, minus commerce: light pools instead of plates, the power dial
// actually rendered (its stroke rules were dock-scoped, so the flight core showed a bare numeral),
// numerals thin and tabular, labels etched, one amber leader — the active fleet row's Hand marker,
// the chosen band or slot, and the save-fit Lamp Key. Red never appears; ice only on a proposed
// fit's ghost. Injected on mount from shipScreen.js and scoped to #sf-ship, so the dock's shipworks
// tab never sees a byte of it.
//
// The stage's nodes are shared markup (stationFrames.js shipworksFrameHtml): this sheet restyles
// them in place, it does not rebuild them — the same contract shipworksLayouts.js keeps for the dock.

const STYLE_ID = 'sf-orrery-ship';

// Same selector weight the retired Deckplate SHIP block uses (src/ui/deckplate/screens.js, SH =
// 'html body #screens #sf-ship') with one more class, and injected last: ties go to this sheet.
const W = 'html body #screens #sf-ship .sx-sw';

const BONE = '236 230 216';            // warm bone instrument light (--dp-ink family)
const INK = 'rgb(248 244 234)';        // lit words
const POOL = '7 8 10';                 // the pool the instruments float on
const LABEL = 'font-family:var(--dp-face-label, "Archivo") !important; font-stretch:112%; font-variation-settings:"wdth" 112, "wght" 650 !important; font-weight:650 !important; text-transform:uppercase;';
const NUM = 'font-family:var(--dp-face-numeral, "Archivo") !important; font-stretch:100%; font-variant-numeric:tabular-nums;';
const PLAIN = 'background:none !important; border:0 !important; border-image:none !important; box-shadow:none !important; clip-path:none !important;';
const HAND = 'clip-path:polygon(0 0, 100% 50%, 0 100%, 26% 50%) !important;';
const RULE = `background:linear-gradient(90deg, rgb(${BONE} / .2), rgb(${BONE} / .04)) 0 0 / 100% 1px no-repeat !important;`;

const CSS = `
/* ---- the frame: plates stand down; the instruments float on pools of light -------------------- */
${W} { ${PLAIN} }
${W} .sx-sw__main { ${PLAIN} }
${W} .sx-sw__rail { ${PLAIN} }
/* ui-polish-397: stats reading wears the promise-scale hairline card (1px bone ~18% / radius 10 /
   faint fill / padded); shade-pool ::before stands down. Densify radius 8→6 on short/narrow. */
${W} .sx-sw__stats { position:relative; z-index:4 !important; isolation:isolate; box-sizing:border-box;
  border-image:none !important; box-shadow:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:rgb(${BONE} / .025) !important; padding:16px 18px; }
${W} .sx-sw__stats::before { content:none; display:none; }
/* the plate is a scroll rail when the viewport squeezes it: the window dissolves in the inter-row
   gap and the ladder's cursor rides the card's left edge, so the cut row reads as "more below"
   instead of a broken card (bench 1440x900: the sixth sheet row was sliced at the rim) */
${W} .sx-sw__stats[data-overflow="1"] { -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); mask-image:linear-gradient(180deg, #000 calc(100% - 32px), rgb(0 0 0 / .45) calc(100% - 13px), transparent); }
${W} .sx-sw__stats[data-overflow="0"] { -webkit-mask-image:none; mask-image:none; }
${W} .sx-sw__stats > .orr-extent { display:block; }
/* the cursor rides the card's side margin (14-18px), not the text column: at left:0 it drew through the first
   letter of every Details row ("Built", "Mass", "Hull"; bench 1920x1080, Details open) */
${W} .sx-sw__stats > .orr-extent::before { left:-10px; width:2px; }
@media (max-height:820px) { ${W} .sx-sw__stats { border-radius:2px; } }
@media (max-height:460px) { ${W} .sx-sw__stats { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__stats { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__stats { border-radius:2px; } }
/* short bands (651x461, 960x500): trim padding so the card stays clear of nameplate/gauges */
@media (max-height:519px) { ${W} .sx-sw__stats { padding:10px 14px; } }
@media (max-width:560px) { ${W} .sx-sw__stats { padding:14px 16px; } }
/* ui-polish-406: the fitting column wears the same hairline card as the stats (1px bone ~18% /
   radius 10 / padded). It sits over the brightest part of the hull stage (forge glow, gantries),
   so the card keeps a settled pool fill under the faint bone wash instead of the masked shade-pool,
   whose feathered edges let crates and trusses run through the system rows. Desktop: the card hugs
   its content (align-self:start) and still scrolls inside the stage row when short (max-height).
   Densify radius 8→6 on short/narrow, matching .sx-sw__stats. */
${W} .sx-sw__side { position:relative; isolation:isolate; box-sizing:border-box;
  border-image:none !important; box-shadow:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:linear-gradient(rgb(${BONE} / .025), rgb(${BONE} / .025)), rgb(${POOL} / .9) !important; }
${W} .sx-sw__side::before { content:none; display:none; }
@media (min-width:761px) { ${W} .sx-sw__side { align-self:start; max-height:100%; } }
@media (max-height:820px) { ${W} .sx-sw__side { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__side { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__side { border-radius:2px; } }

/* ---- the fleet rail: inspect-only, one row, the Hand at the active hull ----------------------- */
${W} .sx-sw__carousel { ${PLAIN} }
${W} .sx-sw__list { ${PLAIN} gap:2px !important;
  background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .22) 7px, rgb(${BONE} / .22) 8px, transparent 8px) !important; }
${W} .sx-sw-row { ${PLAIN} position:relative; display:grid; grid-template-columns:30px minmax(0,1fr); column-gap:10px; row-gap:3px; align-items:center;
  padding:9px 4px 9px 28px !important; min-height:0 !important; height:auto !important; text-align:left; }
${W} .sx-sw-row > .sx-sw-row__thumb { grid-column:1; grid-row:1 / span 2; align-self:center; }
${W} .sx-sw-row > .sx-sw-row__body { grid-column:2; grid-row:1; display:block; min-width:0; }
${W} .sx-sw-row .sx-sw-row__name, ${W} .sx-sw-row .sx-sw-row__sub { display:block; grid-area:auto; white-space:normal !important; overflow-wrap:anywhere !important; overflow:visible !important; text-overflow:clip !important; max-width:100% !important; }
${W} .sx-sw-row > .k-row__num { grid-column:2; grid-row:2; grid-area:auto; justify-self:start; white-space:normal; overflow-wrap:anywhere; }
${W} .sx-sw-row::after { display:none !important; }
${W} .sx-sw-row::before { content:"" !important; display:block !important; position:absolute !important; left:4px !important; top:50% !important;
  width:8px !important; height:1px !important; background:rgb(${BONE} / .38) !important; box-shadow:none !important; transform:none !important; clip-path:none !important; }
${W} .sx-sw-row:is(.is-active, .is-selected, .is-viewed, [aria-pressed='true'], [aria-current='true'])::before {
  left:2px !important; width:11px !important; height:14px !important; margin-top:-7px !important; ${HAND}
  background:var(--dp-hand, #f2b950) !important; filter:drop-shadow(0 0 5px rgb(242 185 80 / .55)); }
${W} .sx-sw-row:is(:hover, :focus-visible) { outline:none !important; }
${W} .sx-sw-row:is(:hover, :focus-visible) .k-row__name { color:rgb(255 250 240) !important; }
${W} .sx-sw-row .k-row__name { font-size:14px !important; color:${INK} !important; }
${W} .sx-sw-row .k-row__sub { ${LABEL} font-size:12px !important; letter-spacing:.16em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-sw-row .sx-sw-row__flag { ${LABEL} font-size:12px !important; letter-spacing:.18em !important; color:rgb(${BONE} / .8) !important; background:none !important; border:0 !important; }

/* ---- the nameplate: the hull's word in the display role, the rename field a lit rule ----------- */
/* ui-polish-408: nameplate wears the same hairline card as .sx-sw__stats / .sx-sw__side (1px bone
   ~18% / radius 10 / padded). It sits over the hull stage, so the card keeps a settled pool fill
   under the faint bone wash instead of the unbound shade-pool, whose feathered edges let forge
   glow run through the crest. Densify radius 8→6 on short/narrow, matching the sibling cards. */
${W} .sx-sw__nameplate { isolation:isolate; box-sizing:border-box; width:fit-content; max-width:100%;
  border-image:none !important; box-shadow:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:linear-gradient(rgb(${BONE} / .025), rgb(${BONE} / .025)), rgb(${POOL} / .9) !important;
  padding:14px 18px 16px !important; }
${W} .sx-sw__nameplate::before { content:none; display:none; }
@media (max-height:820px) { ${W} .sx-sw__nameplate { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__nameplate { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__nameplate { border-radius:2px; } }
@media (max-height:519px) { ${W} .sx-sw__nameplate { padding:10px 14px 12px !important; } }
@media (max-width:560px) { ${W} .sx-sw__nameplate { padding:12px 14px 14px !important; } }
${W} .sx-sw__name { font-family:var(--dp-face-display, "Archivo") !important; font-stretch:125%; font-variation-settings:"wdth" 125, "wght" 800 !important;
  font-weight:800 !important; font-size:clamp(30px, min(2.7vw, 4.8vh), 46px) !important; line-height:1 !important; letter-spacing:.005em !important;
  color:${INK} !important; text-shadow:0 1px 12px rgb(${POOL} / .6) !important; }
${W} .sx-sw__name .sf-entity-link { text-decoration:none !important; background-image:none !important; border-bottom:0 !important; color:inherit !important; }
${W} .sx-sw__condition { ${LABEL} font-size:12px !important; letter-spacing:.22em !important; color:rgb(${BONE} / .72) !important; }
${W} .sx-sw__conditionPct { font-variant-numeric:tabular-nums; }
${W} .sx-sw__nameEdit { ${PLAIN} display:block !important; width:min(340px, 100%) !important; margin-top:8px !important; padding:5px 10px !important; min-height:30px !important;
  border-bottom:1px solid rgb(${BONE} / .3) !important; border-radius:0 !important;
  font-family:var(--dp-face-numeral, "Archivo") !important; font-size:14px !important; color:${INK} !important; caret-color:var(--dp-hand, #f2b950); }
${W} .sx-sw__nameEdit::placeholder { color:rgb(${BONE} / .45); }
${W} .sx-sw__nameEdit:hover { border-bottom-color:rgb(${BONE} / .62) !important; }
/* the station's flat face boxes the field (a dark well, 1px edge); focus doubles the edge in gold */
${W} .sx-sw__nameEdit:is(:focus, :focus-visible) { outline:1px solid var(--dp-hand, #f2b950) !important; outline-offset:0 !important; border-color:var(--dp-hand, #f2b950) !important;
  background:linear-gradient(180deg, rgb(242 185 80 / .08), rgb(242 185 80 / 0) 7px) !important; }
${W} .sx-sw__nameEdit:is(:focus, :focus-visible)::placeholder { color:var(--dp-hand-dim, #8a6b3a); }
${W} .sx-sw__blurb { font-family:var(--dp-face-body, "Instrument Sans"), sans-serif !important; font-size:14px !important; line-height:1.5 !important;
  color:rgb(${BONE} / .82) !important; max-width:52ch; text-shadow:0 1px 8px rgb(${POOL} / .55) !important; }

/* ---- the six readings: a ledger line at the stage's foot --------------------------------------- */
/* ui-polish-409: gauges ledger wears the same hairline card as .sx-sw__stats / .sx-sw__side /
   .sx-sw__nameplate (1px bone ~18% / radius 10 / padded). It sits over the bright hull stage foot,
   so the card keeps a settled pool fill under the faint bone wash instead of the unbound shade-pool,
   whose feathered edges let forge glow run through the six readings. Densify radius 8→6 on
   short/narrow, matching the sibling cards. width:fit-content hugs the ledger and stays centered. */
${W} .sx-sw__gauges { position:relative; isolation:isolate; box-sizing:border-box;
  gap:0 26px !important; justify-content:center !important; flex-wrap:nowrap !important;
  white-space:nowrap; width:fit-content; max-width:100%; margin-inline:auto;
  border-image:none !important; box-shadow:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:linear-gradient(rgb(${BONE} / .025), rgb(${BONE} / .025)), rgb(${POOL} / .9) !important;
  padding:10px 28px !important; }
${W} .sx-sw__gauges::before { content:none; display:none; }
@media (max-height:820px) { ${W} .sx-sw__gauges { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__gauges { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__gauges { border-radius:2px; } }
@media (max-height:519px) { ${W} .sx-sw__gauges { padding:8px 20px !important; } }
@media (max-width:560px) { ${W} .sx-sw__gauges { padding:8px 16px !important; } }
${W} .sx-sw-gauge { ${PLAIN} padding:0 !important; min-height:0 !important; gap:8px !important; }
${W} .sx-sw-gauge .k-row__name { ${LABEL} font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .86) !important; }
${W} .sx-sw-gauge .k-row__num { ${NUM} font-size:13px !important; color:${INK} !important; }
/* the rack's count is its own line at every width — "0/2 ARMED · 0 STOWED" never breaks mid-count */
${W} .sx-sw-rack .sx-sw-band__label .k-38 { display:block; margin-top:2px; }
@media (max-width:1500px) {
  ${W} .sx-sw__gauges { gap:0 14px !important; }
  ${W} .sx-sw-gauge .k-row__name { letter-spacing:.14em !important; }
}
/* Compact flight: the nameplate is in the main flow above a full-width projection stage.
   The stage keeps real room for hull and labels; the main column scrolls to its lower readings. */
@media (max-width:1500px) and (max-height:800px) {
  ${W} .sx-sw__stage > .sx-sw__camera { top:4px !important; bottom:auto !important; display:flex !important; flex-direction:row !important; }
  ${W} .sx-sw__main { display:flex !important; flex-direction:column !important; gap:8px !important;
    min-height:0 !important; overflow-y:auto !important; overflow-x:hidden !important; }
  ${W} .sx-sw__main > .sx-sw__nameplate { position:relative !important; inset:auto !important; flex:none !important;
    width:fit-content !important; max-width:100% !important; /* hairline card hugs crest; keep base padding */ }
  ${W} .sx-sw__main > .sx-sw__nameplate .sx-sw__blurb { max-width:100% !important; font-size:14px !important;
    line-height:1.4 !important; max-height:none !important; overflow:visible !important; }
  ${W} .sx-sw__main > .sx-sw__stage { flex:0 0 320px !important; height:320px !important;
    min-height:320px !important; max-height:none !important; }
  ${W} .sx-sw__main > .sx-sw__stats { flex:0 0 auto !important; height:auto !important;
    min-height:0 !important; max-height:none !important; overflow:visible !important; }
}
/* The active fleet row has a 230px rail. This tracking keeps its hull name and tier on one line
   without changing the row's inspection target or selected-state marker. */
@media (min-width:1101px) {
  ${W} .sx-sw-row .k-row__sub { letter-spacing:.08em !important; white-space:nowrap; }
}

/* ---- the bands: one dominant numeral, the rest readings; the chosen band lit by the Hand ------- */
${W} .sx-sw-bands { gap:10px 30px !important; align-items:flex-end; }
${W} .sx-sw-hero { ${PLAIN} position:relative; padding:2px 0 8px !important; min-height:0 !important; text-align:left; }
${W} .sx-sw-hero::before, ${W} .sx-sw-hero::after { display:none !important; }
${W} .sx-sw-hero .k-hero__n { ${NUM} font-weight:540 !important; font-size:clamp(17px, 2vh, 22px) !important; line-height:1.05 !important;
  letter-spacing:.01em !important; color:${INK} !important; text-shadow:none !important; }
${W} .sx-sw-hero .k-hero__w { ${LABEL} font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .62) !important; margin-top:6px; }
/* the top speed is the screen's one dominant numeral */
${W} .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:clamp(42px, 5.4vh, 64px) !important; font-weight:250 !important;
  font-variation-settings:"wdth" 100, "wght" 250 !important; letter-spacing:-.01em !important; white-space:nowrap; }
/* docked is already the word beside the name; it is not a fifth hero */
${W} .sx-sw-hero[data-band='condition'] { display:none !important; }
${W} .sx-sw-hero:is(:hover, :focus-visible) { outline:none !important; }
${W} .sx-sw-hero:is(:hover, :focus-visible) .k-hero__n { color:rgb(255 250 240) !important; }
${W} .sx-sw-hero:is(:hover, :focus-visible) .k-hero__w { color:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-sw-hero:is(.is-selected, [aria-pressed='true']) .k-hero__w { color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-hero:is(.is-selected, [aria-pressed='true'])::after { content:"" !important; display:block !important; position:absolute !important;
  left:0 !important; bottom:0 !important; width:16px !important; height:2px !important; background:var(--dp-hand, #f2b950) !important; }

/* the band's detail rows: a ruled ledger under the bands */
${W} .sx-sw__stats .k-row { ${PLAIN} display:grid !important; grid-template-columns:auto minmax(0, 1fr) auto; column-gap:12px; align-items:baseline;
  padding:5px 0 !important; min-height:0 !important; ${RULE} }
${W} .sx-sw__stats .k-row > .k-row__name { font-size:12.5px !important; color:rgb(${BONE} / .72) !important; min-width:0; }
${W} .sx-sw__stats .k-row > .k-row__num { ${NUM} font-size:13px !important; color:${INK} !important; text-align:right; white-space:nowrap; }
${W} .sx-sw__stats .k-row .k-38 { color:rgb(${BONE} / .55) !important; font-size:12px !important; }
${W} .sx-sw__stats .k-row .sx-sw-ghost { color:var(--dp-ice, #8fcbff) !important; }
${W} .sx-sw-band__meta { font-size:12px !important; color:rgb(${BONE} / .58) !important; }

/* the handling bars: scales of light — a ruled line with ticks, the value a bright filament */
${W} .sx-sw-bar { grid-template-columns:74px minmax(0, 1fr) auto !important; }
${W} .sx-sw-bar > .k-row__name { font-size:12.5px !important; }
${W} .sx-sw-bar__track { ${PLAIN} height:9px !important; width:auto !important;
  background:linear-gradient(rgb(${BONE} / .26), rgb(${BONE} / .26)) 0 50% / 100% 1px no-repeat,
    repeating-linear-gradient(90deg, rgb(${BONE} / .32) 0 1px, transparent 1px 20px) 0 50% / 100% 9px no-repeat !important; }
${W} .sx-sw-bar__track > .k-bar__fill { height:2px !important; top:50% !important; margin-top:-1px; background:${INK} !important; box-shadow:none !important; }

/* capability chips: words with a chevron, like every other verb here */
${W} .sx-sw-chip { ${PLAIN} ${LABEL} min-height:0 !important; height:auto !important; padding:4px 0 !important; font-size:12px !important;
  letter-spacing:.16em !important; color:rgb(${BONE} / .8) !important; }
${W} .sx-sw-chip::after { display:none !important; }
${W} .sx-sw-chip::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-sw-chip:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }

/* ---- the builds band: chips as words; save fit is the screen's one Lamp Key -------------------- */
${W} .sx-sw-band__label { ${LABEL} font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .6) !important; }
${W} .sx-sw-preset { ${PLAIN} position:relative; ${LABEL} min-height:0 !important; height:auto !important; padding:4px 0 !important;
  font-size:12px !important; letter-spacing:.18em !important; color:rgb(${BONE} / .8) !important; }
${W} .sx-sw-preset::after { display:none !important; }
${W} .sx-sw-preset::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-sw-preset:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${W} .sx-sw-preset:is([aria-pressed='true'], .is-selected) { color:${INK} !important; }
${W} .sx-sw-preset:is([aria-pressed='true'], .is-selected)::before { color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-preset.is-dim { color:rgb(${BONE} / .45) !important; cursor:default; }
${W} .sx-sw-preset--save { display:inline-flex !important; align-items:center !important; isolation:isolate; overflow:visible !important;
  padding:0 20px 0 16px !important; min-height:36px !important; font-size:12.5px !important; letter-spacing:.16em !important;
  color:#1c1406 !important; text-shadow:none !important; }
${W} .sx-sw-preset--save::before { all:unset !important; content:"" !important; display:block !important; position:absolute !important;
  inset:0 !important; z-index:-1 !important; background:var(--dp-hand, #f2b950) !important;
  clip-path:polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%) !important; }
${W} .sx-sw-preset--save:not(:disabled):is(:hover, :focus-visible) { color:#1c1406 !important; }
${W} .sx-sw-preset--save:not(:disabled):is(:hover, :focus-visible)::before { background:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-sw-preset--save:disabled { color:rgb(${BONE} / .72) !important; cursor:default; }
${W} .sx-sw-preset--save:disabled::before { background:rgb(${BONE} / .26) !important; clip-path:none !important; }
${W} .sx-sw-preset--save .sx-sw-preset__sub, ${W} .sx-sw-preset--save .k-word-sub { color:var(--dp-fin-lamp-ink, #1a1104) !important; margin-left:8px; }
${W} .sx-sw-preset--save.is-dim .sx-sw-preset__sub { color:rgb(${BONE} / .5) !important; }

/* the dial and the ladder under it already name every system; the dock shows this legend only when its
   dial is too short to letter */
${W} .sx-sw-circuit__legend { display:none; }
/* ---- the screen's verbs: chevron words; disabled reads dim; a live verb lights ----------------- */
${W} .sx-sw-verbs { ${PLAIN} gap:2px 24px !important; align-items:center; width:fit-content !important;
  background:rgba(11, 14, 19, 0.76) !important; border:1px solid rgba(255,255,255,0.12) !important; border-radius:2px !important; padding:6px 8px !important; }
${W} .sx-sw-verb { ${PLAIN} ${LABEL} min-height:0 !important; height:auto !important; padding:4px 12px 4px 8px !important; font-size:12px !important;
  letter-spacing:.18em !important; color:rgb(${BONE} / .8) !important; text-decoration:none !important;
  text-shadow:0 1px 5px rgb(${POOL} / .85), 0 0 12px rgb(${POOL} / .4) !important; }
${W} .sx-sw-verb::after { display:none !important; }
${W} .sx-sw-verb::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-sw-verb:is(:hover, :focus-visible):not(:disabled) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${W} .sx-sw-verb:is([aria-pressed='true'], .is-active) { color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-verb:is([aria-pressed='true'], .is-active)::before { color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-verb:disabled { color:rgb(${BONE} / .42) !important; cursor:default; }
${W} .sx-sw-verb:disabled::before { color:rgb(${BONE} / .3) !important; }

/* ---- the circuit: the dial renders, the systems hang off it as a ruled ladder ------------------ */
${W} .sx-sw-circuit__identity { ${LABEL} font-size:12px !important; letter-spacing:.22em !important; color:rgb(${BONE} / .72) !important; }
${W} .sx-sw-circuit__sub { font-size:12px !important; color:rgb(${BONE} / .55) !important; text-transform:none; letter-spacing:.04em; }
${W} .sx-sw-circuit__core { position:relative; width:auto; height:150px; margin:6px -24px 10px !important; display:block !important; ${PLAIN} }
/* the dial paints here: the shared station sheet's SH4 block stands the flight host's paint down
   (styles/station.css SH4, display:none), and this composition re-lights it — the flight host is the
   same instrument as the dock minus commerce (shipScreen.js header), and a quantity is an arc
   (ORRERY.md §3.2). display + explicit height beat the SH4 rule and pin the 296x150 viewBox box. */
${W} .sx-sw-circuit__core .orr-power { position:absolute; inset:0; width:auto; height:150px; overflow:visible; display:block !important; }
${W} .orr-power path { fill:none; }
${W} .orr-power .orr-power__band { stroke:rgb(${BONE} / .1); stroke-width:5; }
${W} .orr-power .orr-power__track { stroke:rgb(${BONE} / .2) !important; stroke-width:3; fill:none !important; }
${W} .orr-power__ticks { stroke:rgb(${BONE} / .42); stroke-width:1; }
${W} .orr-power__lit { stroke:rgb(248 244 234); stroke-width:3; }
${W} .orr-power__lit-bloom { stroke:rgb(248 244 234); stroke-width:7; opacity:.18; }
${W} .orr-power__notch { stroke:rgb(${POOL}); stroke-width:2; }
${W} .orr-power__bead { fill:rgb(248 244 234); }
${W} .orr-power__bead-bloom { fill:rgb(248 244 234); opacity:.2; }
${W} .orr-power.is-over .orr-power__lit { stroke:var(--dp-danger, #ff5038); }
${W} .orr-power__ghost { stroke:var(--dp-ice, #8fcbff); stroke-width:1.6; stroke-dasharray:4 3; }
${W} .orr-power__ghost.is-over { stroke:var(--dp-danger, #ff5038); }
${W} .orr-power__seg { fill:none; stroke:rgb(${BONE} / .2); stroke-width:2.5; }
${W} .orr-power__seg.is-fitted { stroke:rgb(248 244 234); }
${W} .orr-power__seg.is-stock { stroke:rgb(${BONE} / .7); }
${W} .orr-power__seg.is-lit { stroke:var(--dp-hand, #f2b950); }
${W} .orr-power__seg-bloom { fill:none; stroke:rgb(${BONE}); stroke-width:7; opacity:.18; }
${W} .orr-power__sys { stroke:rgb(${BONE} / .42); stroke-width:1; }
${W} .orr-power__sys.is-fitted, ${W} .orr-power__sys.is-stock { stroke:rgb(248 244 234); stroke-width:1.4; }
${W} text.orr-power__syslabel { display:inline; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:12px;
  letter-spacing:.06em; fill:rgb(${BONE} / .55); }
/* the side column is ~285px and overflow-x:hidden (styles/station.css base sheet): the dial draws
   1:1 (scaling its engraved words below the 12px floor is not an option), so the two long bottom
   words step inside -- and down, so they hang under the arc's ends instead of running into them */
${W} text.orr-power__syslabel:first-of-type { transform:translate(22px, 24px); }
${W} text.orr-power__syslabel:last-of-type { transform:translate(-26px, 24px); }
${W} text.orr-power__syslabel.is-fitted { fill:rgb(248 244 234); }
${W} text.orr-power__syslabel.is-stock { fill:rgb(${BONE} / .82); }
${W} text.orr-power__syslabel.is-lit { fill:var(--dp-hand, #f2b950); }
/* THE SHIP's column already counts the systems row by row; the dial's hub count is the station's */
${W} .orr-power__hub { display:none; }
/* the numeral and its word centre on the dial, not the widened ink box (the dial sits at 47.3%);
   the word rides BELOW the bottom system words — they share the dial's lower band otherwise */
${W} .sx-sw-circuit__core .k-hero__n { position:absolute; left:0; right:5.4%; top:69px; text-align:center; line-height:1 !important;
  ${NUM} font-weight:500 !important; font-size:34px !important; color:${INK} !important; text-shadow:none !important; }
${W} .sx-sw-circuit__core .k-hero__w { position:absolute; left:0; right:5.4%; top:118px; text-align:center;
  ${LABEL} font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .62) !important; }
/* the rows keep the 26px gutter the systems spine (station.css S6, at 7px) rides in: a flat 5px 0 here ran the
   spine straight through the first letter of every system name (bench 1920x1080) */
${W} .sx-sw-flow { ${PLAIN} display:grid !important; grid-template-columns:minmax(0, 1fr) auto; column-gap:10px; align-items:baseline;
  padding:5px 0 5px 26px !important; min-height:0 !important; ${RULE} }
${W} .sx-sw-flow .sx-sw-flow__copy { grid-column:1 / 2; display:flex !important; flex-direction:row !important; justify-content:space-between;
  align-items:baseline; gap:8px; min-width:0; }
${W} .sx-sw-flow .k-row__name { font-size:13px !important; color:rgb(${BONE} / .85) !important; white-space:nowrap; overflow:visible; text-overflow:clip; max-width:none; }
${W} .sx-sw-flow .k-row__sub { font-size:12px !important; color:rgb(${BONE} / .55) !important; font-variant-numeric:tabular-nums;
  white-space:nowrap !important; overflow:visible !important; text-overflow:clip !important; text-align:right; flex:none; }
${W} .sx-sw-flow > .k-row__num { grid-column:2; text-align:right; ${NUM} font-size:13px !important; color:${INK} !important; white-space:nowrap; }
${W} .sx-sw-flow > .k-row__num .k-38 { color:rgb(${BONE} / .55) !important; font-size:12px !important; }
${W} .sx-sw-flow:is(:hover, :focus-within) .k-row__name { color:${INK} !important; }
${W} .sx-sw-flow.is-selected .k-row__name { color:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-sw-circuit__instruction { font-size:12.5px !important; color:rgb(${BONE} / .62) !important; }
${W} .sx-sw__side .k-t-fine, ${W} .sx-sw__side .k-sentence { color:rgb(${BONE} / .7) !important; }

/* the bomb rack: sockets on a scale, a dashed ring where nothing is loaded */
${W} .sx-sw-rack { ${PLAIN} margin-top:16px !important; padding-top:12px !important;
  border-top:1px solid rgb(${BONE} / .14) !important; }
${W} .sx-sw-rack__cells { display:flex !important; gap:0 22px !important; margin:6px 0 0 !important; }
${W} .sx-sw-rack__cell { ${PLAIN} display:flex !important; flex-direction:column; align-items:flex-start; gap:4px; padding:4px 0 !important;
  min-height:0 !important; height:auto !important; cursor:pointer; width:auto !important; }
${W} .sx-sw-rack__cell::before { content:"" !important; display:block !important; position:static !important; width:16px !important; height:16px !important;
  border-radius:50% !important; border:1.4px dashed rgb(${BONE} / .6) !important; background:none !important; box-shadow:none !important;
  transform:none !important; clip-path:none !important; margin:0 !important; }
${W} .sx-sw-rack__cell:not(.is-empty)::before { border:5px solid rgb(248 244 234) !important; }
${W} .sx-sw-rack__cell.has-bomb::before { display:none !important; }
${W} .sx-sw-rack__cell.has-bomb { flex-direction:row !important; align-items:center !important; flex-wrap:wrap; gap:6px 8px; }
${W} .sx-sw-rack__cell.has-bomb .sx-sw-rack__copy { flex:1 1 auto; min-width:0; }
${W} .sx-sw-rack__cell::after { display:none !important; }
${W} .sx-sw-rack__cell .k-row__num { ${LABEL} order:-1; font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .55) !important; text-align:left; }
${W} .sx-sw-rack__cell .k-row__name { display:flex !important; flex-direction:column; font-size:12px !important; color:rgb(${BONE} / .8) !important; }
${W} .sx-sw-rack__cell .k-row__sub { font-size:12px !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-sw-rack__cell:is(:hover, :focus-visible) { outline:none !important; }
${W} .sx-sw-rack__cell:is(:hover, :focus-visible)::before { border-color:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw-rack__cell:is(:hover, :focus-visible) .k-row__name { color:var(--dp-hand-hot, #ffd98c) !important; }
/* an empty socket is its ring; the header already counts them */
${W} .sx-sw-rack__cell.is-empty .k-row__name { display:none !important; }
${W} .sx-sw-rack__cell.is-empty { flex-direction:row !important; align-items:center !important; gap:8px; }
${W} .sx-sw__side :is([data-rack-restock], [data-rack-upgrade]) { ${PLAIN} ${LABEL} min-height:0 !important; height:auto !important; padding:5px 12px 5px 10px !important;
  font-size:12px !important; letter-spacing:.16em !important; color:${INK} !important; text-decoration:none !important;
  text-shadow:0 1px 5px rgb(${POOL} / .85), 0 0 12px rgb(${POOL} / .4) !important; }
${W} .sx-sw__side :is([data-rack-restock], [data-rack-upgrade])::after { display:none !important; }
${W} .sx-sw__side :is([data-rack-restock], [data-rack-upgrade])::before { all:unset !important; content:"›  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-sw__side :is([data-rack-restock], [data-rack-upgrade]):is(:hover, :focus-visible):not(:disabled) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${W} .sx-sw__side :is([data-rack-restock], [data-rack-upgrade]):disabled { color:rgb(${BONE} / .42) !important; cursor:default; }
${W} .sx-sw__side :is([data-rack-restock], [data-rack-upgrade]):disabled::before { color:rgb(${BONE} / .3) !important; }

/* ---- the hardpoints: words on leaders, a bead at the hull, the Hand at the chosen one ---------- */
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint { ${PLAIN} padding:0 !important; border-radius:0 !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy { ${PLAIN} padding:0 !important; border-radius:0 !important; position:relative; }
/* the callouts read off the world, and the world can be the hull itself: each copy sits on its own small
   dark plate with a hairline edge (ui-contrast discards text-shadow, so the backing is real, not a glow).
   The old mask-dissolved pool faded to nothing exactly where a label crossed the hull's lit nose or the
   yard's white scaffold panels ("Weapon / Open S" on the barrels, bench 1920x1080). */
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy::before { content:"" !important; display:block !important; position:absolute !important;
  z-index:-1 !important; inset:0 !important; pointer-events:none !important; border-radius:2px !important;
  background:rgb(${POOL} / .86) !important; border:1px solid rgb(255 255 255 / .12) !important; box-shadow:0 2px 8px rgb(0 0 0 / .35) !important;
  -webkit-mask-image:none !important; mask-image:none !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy::after { display:none !important; }
/* a left callout translates by its own width, and an inline box around block text has zero width: the copy is
   a real box the width of its words at every size, so the left callouts end at their leaders instead of
   running right across them onto the hull (was the compact band only; bench 1920x1080). The plate's padding
   is the copy's own, so the callout solver (shipworks.js measures this box) stacks whole plates 6px apart
   instead of letting neighbours' plates overlap ("Utility" over "Shield" at 1440x900). */
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy { display:block !important; width:max-content !important; padding:4px 8px 5px !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy b { font-family:var(--dp-face-label, "Archivo") !important; font-stretch:100%;
  font-variation-settings:"wdth" 100, "wght" 640 !important; font-weight:640 !important; font-size:13px !important; letter-spacing:.02em;
  color:${INK} !important; text-shadow:0 1px 6px rgb(${POOL} / .85), 0 0 12px rgb(${POOL} / .4) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__copy em { ${LABEL} font-style:normal !important; font-size:12px !important;
  letter-spacing:.16em !important; color:rgb(${BONE} / .82) !important; text-shadow:0 1px 4px rgb(${POOL} / .95), 0 0 10px rgb(${POOL} / .6) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint.is-empty .sx-hardpoint__copy b { color:rgb(${BONE} / .8) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__reticle { ${PLAIN} width:9px !important; height:9px !important; border-radius:50% !important;
  border:1.5px solid rgb(248 244 234) !important; background:rgb(${POOL} / .85) !important; box-shadow:0 0 0 2px rgb(${POOL} / .6) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint__leader path { stroke:rgb(${BONE} / .5) !important; stroke-width:1 !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint:is(:hover, :focus-visible, .is-selected) .sx-hardpoint__copy b { color:var(--dp-hand-hot, #ffd98c) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint:is(:hover, :focus-visible, .is-selected) .sx-hardpoint__reticle {
  border-color:var(--dp-hand, #f2b950) !important; background:var(--dp-hand, #f2b950) !important; }
${W} .sx-sw__slotfield:not(.is-board) .sx-hardpoint:is(:hover, :focus-visible, .is-selected) .sx-hardpoint__leader path { stroke:var(--dp-hand, #f2b950) !important; }
${W} .sx-hardpoint:focus-visible { outline:none !important; }

/* the camera words and the drag cue: the quietest instrument on the stage */
/* a row, inset from the stage's corner: station.css stacks the three words in a 1px column flush on the
   card's edge, so LEFT / CENTER / RIGHT read as stray debug text over the hull (live stage, 1080p) */
${W} .sx-sw__camera { gap:0 6px !important; flex-direction:row !important; align-items:baseline !important; left:14px !important; bottom:10px !important; }
${W} .sx-sw__camera .k-word { ${PLAIN} ${LABEL} min-height:0 !important; padding:5px 10px !important; font-size:12px !important;
  letter-spacing:.06em !important; color:rgb(${BONE} / .55) !important; text-decoration:none !important; }
${W} .sx-sw__camera .k-word:is(:hover, :focus-visible) { color:rgb(248 244 234) !important; outline:none !important; }
${W} .sx-sw__dragcue { color:rgb(${BONE} / .5) !important; }

/* ---- the read-only chooser: hairline card over the stage, rows on the fleet's ruled ladder ----- */
/* ui-polish-410: chooser wears the same hairline card as .sx-sw__stats / .sx-sw__side /
   .sx-sw__nameplate (1px bone ~18% / radius 10 / padded). It sits over the stage/forge, so the
   card keeps a settled pool fill under the faint bone wash instead of the unbound shade-pool.
   Densify radius 8→6 on short/narrow, matching the sibling cards. Panel stays PLAIN inside. */
${W} .sx-sw__chooser { position:relative; isolation:isolate; box-sizing:border-box;
  border-image:none !important; box-shadow:none !important; clip-path:none !important;
  border:1px solid rgb(${BONE} / .18) !important; border-radius:2px;
  background:linear-gradient(rgb(${BONE} / .025), rgb(${BONE} / .025)), rgb(${POOL} / .9) !important;
  padding:12px 14px; }
${W} .sx-sw__chooser::before { content:none; display:none; }
@media (max-height:820px) { ${W} .sx-sw__chooser { border-radius:2px; } }
@media (max-height:400px) { ${W} .sx-sw__chooser { border-radius:2px; } }
@media (max-width:760px) { ${W} .sx-sw__chooser { border-radius:2px; } }
@media (max-height:519px) { ${W} .sx-sw__chooser { padding:10px 12px; } }
@media (max-width:560px) { ${W} .sx-sw__chooser { padding:12px 14px; } }
${W} .sx-chooser__panel { ${PLAIN} }
${W} .sx-chooser__head { margin:0 0 10px !important; padding:0 !important; }
${W} .sx-chooser__x { ${PLAIN} ${LABEL} min-height:0 !important; min-width:0 !important; height:auto !important; padding:3px 0 !important;
  font-size:12px !important; letter-spacing:.06em !important; color:rgb(${BONE} / .75) !important; }
${W} .sx-chooser__x::after { display:none !important; }
${W} .sx-chooser__x::before { all:unset !important; content:"‹  " !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-chooser__x:is(:hover, :focus-visible) { color:rgb(248 244 234) !important; outline:none !important; }
${W} .sx-chooser__kicker { ${LABEL} font-size:12px !important; letter-spacing:.08em !important; line-height:1.5 !important;
  color:rgb(${BONE} / .66) !important; margin:10px 0 2px !important; white-space:normal !important; max-width:100%; text-wrap:balance; }
${W} .sx-chooser__head h3 { ${LABEL} font-size:12px !important; letter-spacing:.06em !important; color:${INK} !important; }
${W} .sx-chooser__head h3 .k-38 { display:block; color:rgb(${BONE} / .6) !important; }
/* the adventure rig's chooser names its hardpoint as its heading, the part count at the line's end
   (the dock seats it the same way: station-shipworksLayouts.js) */
${W} .sx-chooser__head h3.sx-chooser__title { display:flex !important; align-items:baseline !important; justify-content:space-between !important; gap:12px !important; }
${W} .sx-chooser__count { flex:none; margin-left:12px; letter-spacing:.08em !important; color:rgb(${BONE} / .6) !important; white-space:nowrap; }
${W} .sx-chooser__unfit { ${PLAIN} ${LABEL} font-size:12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important;
  padding:3px 0 !important; min-height:0 !important; }
${W} .sx-chooser__list { ${PLAIN} background:linear-gradient(90deg, transparent 7px, rgb(${BONE} / .24) 7px, rgb(${BONE} / .24) 8px, transparent 8px) 0 0 / 100% 100% no-repeat,
  repeating-linear-gradient(180deg, rgb(${BONE} / .2) 0 1px, transparent 1px 8px) 4px 0 / 4px 100% no-repeat !important; padding:0 !important; }
${W} .sx-modrow { ${PLAIN} display:block !important; position:relative; padding:8px 0 10px 26px !important; min-height:0 !important;
  height:auto !important; cursor:pointer; }
${W} .sx-modrow::after { display:none !important; }
${W} .sx-modrow::before { content:"" !important; display:block !important; position:absolute !important; left:4px !important; top:16px !important;
  width:8px !important; height:1px !important; background:rgb(${BONE} / .38) !important; box-shadow:none !important; transform:none !important; clip-path:none !important; }
${W} .sx-modrow:is(:focus-within, :hover)::before { left:2px !important; top:15px !important; width:11px !important; height:2px !important; margin-top:0 !important;
  background:var(--dp-hand, #f2b950) !important; }
${W} .sx-modrow:focus-visible { outline:none !important; }
${W} .sx-modrow .sx-modrow__body { display:flex !important; flex-direction:column; gap:4px; width:auto !important; min-width:0 !important; }
${W} .sx-modrow .sx-modrow__head { display:inline-flex !important; align-items:center !important; gap:10px; min-width:0; }
${W} .sx-modrow .sx-modrow__head > .sf-thumb, ${W} .sx-modrow .sx-modrow__head > .sf-paint-preview, ${W} .sx-modrow .sx-modrow__head > .sx-provmark { flex:none; }
${W} .sx-chooser__panel:has(.sf-paint-preview, [data-paint-row]) { overflow-y:auto !important; padding-right:4px; scrollbar-width:thin; scrollbar-color:rgb(${BONE} / .42) transparent; }
${W} .sx-chooser__panel:has(.sf-paint-preview, [data-paint-row]) > .sx-chooser__list { flex:none !important; overflow:visible !important; height:auto !important; }
${W} .sx-chooser__panel:has(.sf-paint-preview, [data-paint-row]) > .sx-chooser__kicker { margin-top:12px !important; }
${W} .sx-modrow :is(.sx-modrow__body, .sx-modrow__name, .sx-modrow__buy) { white-space:normal !important; overflow-wrap:anywhere; }
${W} .sx-modrow .sx-modrow__name { font-size:13.5px !important; font-weight:600 !important; color:${INK} !important; }
${W} .sx-modrow .sx-modrow__name .sf-entity-link { text-decoration:none !important; background-image:none !important; color:inherit !important; }
${W} .sx-modrow :is(.k-good, .is-gain, .sx-modrow__chip.is-up) { color:var(--dp-ice, #8fcbff) !important; }
${W} .sx-modrow :is(.k-bad, .is-loss, .sx-modrow__chip.is-down) { color:rgb(${BONE} / .62) !important; }
${W} .sx-modrow .sx-modrow__role { font-size:12px !important; color:rgb(${BONE} / .62) !important; }
${W} .sx-modrow .sx-modrow__metrics { font-size:12px !important; color:rgb(${BONE} / .78) !important; }
${W} .sx-modrow .sx-modrow__meta { display:block !important; font-size:12px !important; color:rgb(${BONE} / .7) !important; }
${W} .sx-modrow .sx-modrow__act { display:block !important; margin-top:5px; width:auto !important; }
${W} .sx-modrow .sx-modrow__buy { ${PLAIN} ${LABEL} display:inline-flex !important; align-items:baseline; gap:8px; min-height:0 !important;
  min-width:0 !important; height:auto !important; padding:2px 0 !important; font-size:12px !important; letter-spacing:.16em !important; color:rgb(248 244 234) !important;
  text-decoration:none !important; }
${W} .sx-modrow .sx-modrow__buy::after { display:none !important; }
${W} .sx-modrow .sx-modrow__buy::before { all:unset !important; content:"›" !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-modrow .sx-modrow__buy small { color:rgb(${BONE} / .7) !important; letter-spacing:.1em; }
${W} .sx-modrow .sx-modrow__buy:is(:hover, :focus-visible):not(:disabled) { color:var(--dp-hand, #f2b950) !important; outline:none !important; }
${W} .sx-modrow .sx-modrow__buy:disabled { color:rgb(${BONE} / .45) !important; cursor:default; }
${W} .sx-modrow .sx-modrow__buy:disabled::before { color:rgb(${BONE} / .3) !important; }
${W} .sx-modrow .sx-modrow__lock { font-size:12px !important; color:rgb(${BONE} / .55) !important; }
${W} .sx-modrow.is-locked .sx-modrow__name { color:rgb(${BONE} / .6) !important; }
${W} .sx-modrow.is-eq .sx-modrow__name::after { content:"  fitted"; font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650;
  font-size:12px; letter-spacing:.2em; text-transform:uppercase; color:rgb(${BONE} / .7); }
/* the flight host's fit word is an unavailability note: a dotted word, never a lamp (!important:
   it must out-rank this sheet's own text-decoration:none base, which stands the shared SH3
   dotted-word treatment down on every verb this composition re-voices as a chevron word) */
${W} .sx-modrow .sx-modrow__buy[data-fit-inv], ${W} .sx-sw-verb[data-fit-inv] { text-decoration:underline dashed rgb(${BONE} / .4) !important; text-underline-offset:4px; }

/* the build record: a two-column ledger, not a run-on line */
${W} .sx-sw-record { margin-top:14px !important; ${PLAIN} }
${W} .sx-sw-record__grid { display:grid !important; grid-template-columns:minmax(0, 1fr) auto !important; column-gap:16px; row-gap:0; align-items:baseline; }
${W} .sx-sw-record__row { display:contents; }
${W} .sx-sw-record__row > span { font-size:12.5px !important; color:rgb(${BONE} / .66) !important; padding:3px 0 !important; }
${W} .sx-sw-record__row > b { ${NUM} font-weight:520 !important; font-size:13.5px !important; color:${INK} !important; text-align:right !important; padding:3px 0 !important; }

/* ---- motion: transitions are colour-level only, and Reduce reaches every state instantly -------- */
${W} .sx-sw__nameEdit { transition:border-color 140ms ease; }
html:not(.sf-reduce-motion) ${W} :is(.sx-sw-hero, .sx-sw-verb, .sx-sw-preset, .sx-sw-chip, .sx-sw-flow, .sx-sw-gauge,
  .sx-sw-row, .sx-sw-rack__cell, .sx-hardpoint, .sx-modrow, .sx-sw__camera .k-word, .sx-chooser__x) {
  transition:color 140ms ease, background-color 140ms ease, border-color 140ms ease; }
/* the press: a word dips one pixel — a physical acknowledgement on the spring's beat, never a
   second colour channel (amber already means chosen; pressed stays the hover's light) */
html:not(.sf-reduce-motion) ${W} :is(.sx-sw-hero, .sx-sw-verb, .sx-sw-preset, .sx-sw-chip,
  .sx-sw-row, .sx-sw-rack__cell, .sx-modrow, .sx-sw__camera .k-word, .sx-chooser__x):not(:disabled):active {
  transform:translateY(1px); }
html.sf-reduce-motion ${W} * { transition:none !important; animation:none !important; }

/* ---- the short stage (720-tall): the dial condenses, its engraved words stand down -------------- */
@media (max-height:800px) {
  ${W} .sx-sw-circuit__core, ${W} .sx-sw-circuit__core .orr-power { width:196px; height:122px; }
  ${W} .sx-sw-circuit__core { margin:4px -18px !important; }
  ${W} .sx-sw-circuit__core .k-hero__n { top:46px; font-size:28px !important; }
  ${W} .sx-sw-circuit__core .k-hero__w { top:84px; letter-spacing:.14em !important; }
  ${W} text.orr-power__syslabel { display:none; }
  /* with its words folded away the dial was an empty arc: its hub says how many systems are fitted,
     as the station's dial does at this height */
  ${W} .orr-power__hub { display:inline; }
  ${W} text.orr-power__hub-n { font-family:var(--dp-face-display, "Archivo"); font-weight:800; font-size:36px; fill:rgb(248 244 234); font-variant-numeric:tabular-nums; }
  ${W} text.orr-power__hub-w { font-family:var(--dp-face-label, "Archivo"); font-stretch:112%; font-weight:650; font-size:20px; letter-spacing:.08em; fill:rgb(${BONE} / .62); }
  ${W} .sx-sw-hero[data-band='handling'] .k-hero__n { font-size:clamp(36px, 5.2vh, 52px) !important; }
  ${W} .sx-sw__stats .k-row { padding:3px 0 !important; }
}
/* ui-polish-439: a short desktop window (701+ wide, <=800 tall: 960x540, 1280x720, 1366x768). The
   main column scrolls (the stats card runs ~480px under a 490-620px column) but had no edge, so
   the Skirmisher card's description and stat bars were hard-cut mid-line at the frame's foot
   (ui-bench still, 2026-11-09). The column now fades over its last 28px, and 28px of foot room
   lets the card's last row scroll clear of the fade. */
@media (min-width:701px) and (max-height:800px) {
  html:root:not([data-sf-mobile="1"]) body #screens #sf-ship .sx-sw > .sx-sw__main {
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 28px), transparent);
    mask-image:linear-gradient(180deg, #000 calc(100% - 28px), transparent);
    padding-bottom:28px !important; box-sizing:border-box; }
}
`;

let injected = false;

/** Idempotent: mounts the ship screen's ORRERY sheet once per document, after every station sheet. */
export function injectShipOrrery() {
  if (typeof document === 'undefined') return;
  if (injected && document.getElementById(STYLE_ID)) return;
  if (document.getElementById(STYLE_ID)) { injected = true; return; }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  // The station set (stationStyles.js) inserts its last link after the deckplate sheet; this sheet
  // appends after everything so its overrides win the ties it is written for.
  document.head.appendChild(style);
  style.textContent = CSS;
  injected = true;
}
