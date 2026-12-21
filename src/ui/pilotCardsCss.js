// OVH-01b — the Pilot Tree cards' stylesheet. Owned by src/ui/pilotCards.js; every selector is
// `.pc-*` so nothing here can reach another screen. Machined arcade-industrial hardware plates:
// top-lit dark iron, branch crown bars, bespoke tactical schematic art stage, tactile commit rail,
// crisp focus and press response — no glow blobs, no rings, no backdrop blur.
export const PILOT_CARDS_STYLE_ID = 'sf-pilot-cards-css';

export const PILOT_CARDS_CSS = `
.pc { --pc-ink:#f6f4ee; --pc-mute:#a8acb5; --pc-dim:#d4d7df;
  --pc-lamp:var(--dp-lamp, #f2b950); --pc-rule:rgb(242 240 234 / .14);
  position:relative; box-sizing:border-box; display:flex; flex-direction:column; align-items:center; justify-content:center;
  gap:clamp(12px, 2.4vh, 22px); width:100%; height:100%; padding:clamp(16px, 3.2vh, 38px) 24px;
  color:var(--pc-ink); font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-synthesis:none; font-variant-numeric:tabular-nums; }
.pc-screen { flex:1 1 auto; align-self:stretch; width:100%; height:100%; }
.pc--screen { background:rgb(5 6 9 / .84); }

.pc__head { display:flex; flex-direction:column; align-items:center; gap:6px; text-align:center;
  animation:pc-head-in 200ms cubic-bezier(.16, 1, .3, 1) both; }
.pc__kicker { display:inline-flex; align-items:center; gap:7px; padding:4px 12px; border-radius:4px;
  background:var(--dp-fin-sheen), #151820; border:1px solid rgb(242 185 80 / .42);
  box-shadow:var(--dp-fin-bevel), 0 4px 12px rgb(0 0 0 / .35);
  font-family:var(--dp-face-read, "Instrument Sans", sans-serif);
  font-weight:700; font-size:13px; letter-spacing:.02em; text-transform:none; color:#ffd98c; }
.pc__kicker::before { content:""; width:6px; height:6px; border-radius:1px; background:#f2b950; }
.pc__title { margin:0; font-family:var(--dp-face-display, "Archivo", sans-serif);
  font-weight:800; font-size:clamp(28px, 4.2vh, 42px); line-height:1.02; letter-spacing:-.02em; text-transform:none; color:var(--pc-ink); }
.pc__sub { margin:0; font-size:14px; font-weight:500; color:var(--pc-mute); }

/* The hand is a kit Grid (fh2-d-layout-kit-move-swarm-screens, data-k-layout in pilotCards.js):
   columns wrap by construction at phone widths instead of the old flex row squishing three
   cards past their words. The hand's measure is the kit Grid's own: three columns at the
   grid minimum plus the two lg gaps between them, so the measure scales with the grid
   token instead of a hand-set pixel width. */
.pc__hand { width:100%; max-width:min(100%, calc(var(--k-grid-min) * 3 + var(--k-lay-gap-lg) * 2)); grid-auto-rows:max-content; }
.pc__card { --pc:#f2b950; --pc-bar:var(--pc);
  position:relative; box-sizing:border-box; flex:1 1 0; min-width:0; max-width:var(--k-grid-min, calc(21rem * var(--ui-scale, 1))); min-height:0;
  display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto 1fr auto; row-gap:0; justify-items:stretch; text-align:left;
  padding:0; overflow:hidden; cursor:pointer; color:inherit; font:inherit;
  border:1px solid rgb(242 240 234 / .15); border-radius:2px;
  background:linear-gradient(180deg, color-mix(in srgb, var(--pc) 9%, #1d2028) 0%, #14161c 42%, #0f1116 100%);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .1), 0 0 0 1px var(--dp-fin-edge, rgb(0 0 0 / .45)), 0 18px 44px rgb(0 0 0 / .62), 0 4px 12px rgb(0 0 0 / .42);
  transition:border-color 140ms ease-out, opacity 160ms ease-out; }
/* Light the first deal in place. The hit boxes never slide out from under a thumb. */
:where(.pc__hand[data-generation="1"]) .pc__card { animation:pc-deal 160ms ease-out backwards; }
.pc__card::before { content:""; position:absolute; inset:0 0 auto 0; height:3px; background:var(--pc-bar); pointer-events:none; }

.pc__card:hover { border-color:var(--pc);
  background:linear-gradient(180deg, color-mix(in srgb, var(--pc) 14%, #222630) 0%, #171a21 44%, #111319 100%);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .16), 0 0 0 1px var(--pc), 0 22px 48px rgb(0 0 0 / .72), 0 6px 16px rgb(0 0 0 / .48); }
/* Silence legacy ui.css white button border and consoleStandard 2px-radius ring so focus is one clean frame. */
html body #screens .pc__card:focus-visible,
html body .pc__card:focus-visible {
  border-color:color-mix(in srgb, var(--pc) 38%, rgb(242 240 234 / .2)) !important;
  border-radius:2px !important;
  outline:2px solid #f2b950 !important; outline-offset:2px !important; }
.pc__card:active {
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .08), 0 0 0 1px var(--pc), 0 10px 24px rgb(0 0 0 / .55); }
.pc__card[aria-disabled="true"] { cursor:default; }

/* The chosen card holds on its lit rail while the rest of the hand falls away. */
.pc__card[data-chosen="1"] {
  border-color:var(--pc) !important;
  box-shadow:0 0 0 1px var(--pc), 0 22px 48px rgb(0 0 0 / .72);
  animation:pc-lock 180ms cubic-bezier(.16, 1, .3, 1) both; transition:none; }
.pc__card[data-dimmed="1"] { opacity:.34; pointer-events:none;
  animation:pc-fall 240ms cubic-bezier(.4, 0, .7, 1) both; transition:none; }

/* Capstone & Evolution: stronger branch crown, richer header wash and distinct frame hierarchy. */
.pc__card[data-frame="capstone"], .pc__card[data-final="1"] {
  border-color:color-mix(in srgb, var(--pc) 54%, rgb(242 240 234 / .16));
  background:linear-gradient(180deg, color-mix(in srgb, var(--pc) 15%, #1f232c) 0%, #151820 46%, #101218 100%); }
.pc__card[data-frame="capstone"]::before, .pc__card[data-final="1"]::before { height:4px; }
.pc__card[data-frame="evolution"] {
  --pc-bar:linear-gradient(90deg, var(--pc), var(--pc2, var(--pc)));
  border-color:color-mix(in srgb, var(--pc) 52%, rgb(242 240 234 / .18));
  background:linear-gradient(135deg, color-mix(in srgb, var(--pc) 14%, #1d2028) 0%, color-mix(in srgb, var(--pc2, var(--pc)) 11%, #151820) 44%, #101218 100%); }
.pc__card[data-frame="evolution"]::before { height:4px; }

/* Legendary: the rare frame — a run-bending card, gold-crowned and lit against the standard
   plates, still machined deckplate (no glow: a hard gold edge and a lit crown bar). */
.pc__card[data-frame="legendary"] {
  border-color:#ffd77a;
  background:linear-gradient(180deg, color-mix(in srgb, #ffd77a 16%, #23202a) 0%, #17151d 46%, #100f14 100%);
  box-shadow:inset 0 1px 0 rgb(255 243 196 / .35), 0 0 0 1px #ffd77a, 0 0 24px rgb(255 215 122 / .28), 0 18px 44px rgb(0 0 0 / .62); }
.pc__card[data-frame="legendary"]::before { height:5px; background:linear-gradient(90deg, #c99a2e, #ffd77a 45%, #fff3c4 55%, #ffd77a); }

/* Band 1: branch emblem, rank pips and tier chip — one fixed row so card titles always align. */
.pc__top { display:flex; align-items:center; gap:10px; width:100%; min-height:54px;
  padding:14px 16px 10px; box-sizing:border-box; }
.pc__icon { flex:0 0 auto; display:grid; place-items:center; width:34px; height:34px; color:var(--pc);
  background:color-mix(in srgb, var(--pc) 12%, #0d0f14);
  border:1px solid color-mix(in srgb, var(--pc) 42%, transparent); border-radius:2px;
  box-shadow:var(--dp-fin-well); }
.pc__icon .dp-icon { display:block; }
.pc__where { display:flex; flex-direction:column; gap:4px; min-width:0; }
.pc__branch { font-family:var(--dp-face-read, "Instrument Sans", sans-serif);
  font-weight:700; font-size:13px; line-height:1.15; letter-spacing:0; text-transform:none; color:var(--pc); white-space:nowrap; }
.pc__branch b { font-variant-numeric:tabular-nums; font-weight:700; color:var(--pc-ink); margin-left:.38em; }
.pc__pips { display:flex; gap:3px; margin-left:auto; align-self:center; }
.pc__pips + .pc__tag { margin-left:8px; }
.pc__pip { width:11px; height:7px; box-sizing:border-box; border-radius:2px; background:var(--dp-fin-well-bg); border:1px solid rgb(242 240 234 / .34); }
.pc__pips[data-rank] .pc__pip { width:18px; }
/* A deeper ladder (cap 4, cap 5) keeps the same row width: the pips narrow, never clip. */
.pc__pips[data-rank$="/4"] .pc__pip { width:14px; }
.pc__pips[data-rank$="/5"] .pc__pip { width:12px; }
.pc__pip[data-held="1"] { background:var(--dp-fin-lit), var(--pc); border-color:var(--pc); }
.pc__pip[data-next="1"] { background:color-mix(in srgb, var(--pc) 30%, transparent); border:2px solid var(--pc);
  box-shadow:0 0 0 1px rgb(0 0 0 / .5); }

.pc__tag { margin-left:auto; align-self:center; font-family:var(--dp-face-read, "Instrument Sans", sans-serif); font-weight:700;
  font-size:12px; line-height:1; letter-spacing:0; text-transform:none; color:var(--pc-dim);
  padding:4px 8px; border-radius:4px; background:var(--dp-fin-sheen), rgb(255 255 255 / .08); border:1px solid rgb(255 255 255 / .12);
  box-shadow:var(--dp-fin-bevel); white-space:nowrap; }
.pc__card[data-final="1"] .pc__tag:not(.pc__tag--bend),
.pc__card[data-frame="capstone"] .pc__tag:not(.pc__tag--bend),
.pc__card[data-frame="evolution"] .pc__tag:not(.pc__tag--bend),
.pc__card[data-frame="legendary"] .pc__tag:not(.pc__tag--bend) {
  color:#101216; background:var(--dp-fin-lit), var(--pc-bar); border-color:transparent;
  box-shadow:var(--dp-fin-bevel); padding:4px 9px; }

/* Band 2: bespoke tactical schematic art stage — fixed height gives presence and level rhythm. */
.pc__art { display:block; margin:0 16px; height:clamp(78px, 11.4vh, 96px); box-sizing:border-box;
  border-radius:2px; overflow:hidden; color:var(--pc);
  background:linear-gradient(180deg, color-mix(in srgb, var(--pc) 8%, #0c0e13) 0%, #090b0f 100%);
  border:1px solid color-mix(in srgb, var(--pc) 28%, rgb(255 255 255 / .08));
  box-shadow:var(--dp-fin-well, inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07)); }
.pc__card[data-final="1"] .pc__art, .pc__card[data-frame="capstone"] .pc__art {
  border-color:color-mix(in srgb, var(--pc) 46%, rgb(255 255 255 / .1));
  background:linear-gradient(180deg, color-mix(in srgb, var(--pc) 13%, #0c0e13) 0%, #090b0f 100%); }
.pc__card[data-frame="evolution"] .pc__art {
  border-color:color-mix(in srgb, var(--pc) 42%, var(--pc2, var(--pc)));
  background:linear-gradient(135deg, color-mix(in srgb, var(--pc) 12%, #0c0e13) 0%, color-mix(in srgb, var(--pc2, var(--pc)) 11%, #090b0f) 100%); }
.pc__card[data-frame="legendary"] .pc__art {
  border-color:rgb(255 215 122 / .55);
  background:linear-gradient(180deg, color-mix(in srgb, #ffd77a 14%, #0c0e13) 0%, #090b0f 100%); }
.pc__art-svg { display:block; width:100%; height:100%; }

/* Band 3: card title, plain description and optional power-bend callout — cleanly aligned. */
.pc__body { display:flex; flex-direction:column; align-items:flex-start; gap:7px; padding:14px 16px 15px; box-sizing:border-box; }
.pc__name { font-family:var(--dp-face-display, "Archivo", sans-serif);
  font-weight:800; font-size:clamp(21px, 3vh, 27px); line-height:1.08; letter-spacing:-.015em; text-transform:none; color:var(--pc-ink); }
.pc__text { font-size:16px; line-height:1.45; letter-spacing:0; text-transform:none; font-weight:500; color:var(--pc-ink); }
/* The composes line: what this card does with a partner already held, in the branch colour. */
.pc__composes { font-size:13.5px; line-height:1.35; letter-spacing:0; text-transform:none; font-weight:600; color:var(--pc); }
/* Power-bend note sits inside the body below the description so it never breaks the header row or clips into siblings. */
/* The power this card bends: its icon, its name and the key it is on. */
.pc__power { display:inline-flex; align-items:center; gap:8px; margin:2px 0 0; padding:3px 4px 3px 8px; border-radius:2px;
  background:color-mix(in srgb, var(--pc) 10%, #0e1016); border:1px solid color-mix(in srgb, var(--pc) 30%, transparent);
  font-family:var(--dp-face-read, "Instrument Sans", sans-serif); font-size:12.5px; font-weight:600; color:var(--pc-ink); }
.pc__power-icon { display:inline-grid; place-items:center; color:var(--pc); }
.pc__power-icon svg { width:16px; height:16px; }
.pc__power-key { min-width:24px; height:22px; padding:0 7px; box-sizing:border-box; display:inline-grid; place-items:center;
  font-family:var(--dp-face-code, "Spline Sans Mono", "SpaceFace Symbols", ui-monospace, Consolas, monospace); font-size:12px; font-weight:600; color:var(--pc-ink);
  background:#181b23; border:1px solid rgb(242 240 234 / .22); border-radius:4px; }
.pc__tag--bend { margin:4px 0 0; align-self:flex-start;
  padding:4px 9px; border-radius:4px;
  background:color-mix(in srgb, var(--pc) 12%, #0e1016);
  border:1px solid color-mix(in srgb, var(--pc) 36%, transparent);
  border-left:2px solid var(--pc); color:#e4dcff; font-weight:600; font-size:12px; }

/* Band 4: full-width tactile arcade commit rail — lights decisively on hover, focus, or press. */
.pc__foot { display:flex; align-items:center; gap:10px; width:100%; box-sizing:border-box;
  padding:11px 16px; background:#0d0f14; border-top:1px solid rgb(242 240 234 / .1);
  transition:background-color 140ms ease-out, border-color 140ms ease-out; }
.pc__key { display:inline-grid; place-items:center; min-width:26px; height:26px; padding:0 6px; box-sizing:border-box;
  font-family:var(--dp-face-read, "Instrument Sans", sans-serif); font-weight:700; font-size:13px; font-variant-numeric:tabular-nums;
  color:var(--pc-ink); background:var(--dp-fin-key-face, none), #181b23; border:1px solid rgb(242 240 234 / .22); border-radius:4px;
  box-shadow:var(--dp-fin-key, inset 0 -1px 0 rgb(0 0 0 / .55)); }
.pc__take { font-family:var(--dp-face-read, "Instrument Sans", sans-serif); font-weight:700;
  font-size:13.5px; letter-spacing:0; text-transform:none; color:var(--pc-dim); }
.pc__arrow { margin-left:auto; font-size:15px; font-weight:700; color:var(--pc-mute);
  transition:transform 140ms cubic-bezier(.16, 1, .3, 1), color 140ms ease-out; }

.pc__card:is(:hover, :focus-visible, [data-chosen="1"]) .pc__foot {
  background:var(--dp-fin-lit), var(--pc-bar); border-top-color:transparent; }
.pc__card:is(:hover, :focus-visible, [data-chosen="1"]) .pc__key {
  background:rgb(255 255 255 / .24); border-color:rgb(16 18 22 / .52); color:#101216;
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .45), 0 1px 0 rgb(16 18 22 / .35); }
.pc__card:is(:hover, :focus-visible, [data-chosen="1"]) .pc__take { color:#101216; }
.pc__card:is(:hover, :focus-visible, [data-chosen="1"]) .pc__arrow { color:#101216; transform:translateX(3px); }
.pc__card[data-chosen="1"] :is(.pc__foot, .pc__arrow) { transition:none; }

/* Footer bar: normal-width reading face, tactile hardware keycaps, clear short-purse state. */
.pc__bar { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:12px 20px; width:100%; max-width:min(100%, calc(var(--k-grid-min, calc(21rem * var(--ui-scale, 1))) * 3 + var(--k-lay-gap-lg, 1.5rem) * 2)); }
.pc__key2 { display:inline-flex; align-items:center; gap:10px; min-height:42px; padding:0 16px; box-sizing:border-box; cursor:pointer;
  font-family:var(--dp-face-read, "Instrument Sans"), sans-serif; font-weight:600; font-variation-settings:normal;
  font-size:14px; letter-spacing:0; text-transform:none; color:var(--pc-ink);
  border:1px solid rgb(242 240 234 / .16); border-radius:2px;
  background:var(--dp-fin-key-face, none), #1a1d24; box-shadow:var(--dp-fin-key, inset 0 1px 0 rgb(255 255 255 / .06));
  transition:background-color 140ms ease-out, border-color 140ms ease-out, transform var(--dp-d-press, 80ms) ease-out; }
.pc__key2:hover { background:var(--dp-fin-key-face, none), #252933; border-color:rgb(242 240 234 / .32); transform:translateY(-1px); }
.pc__key2:active { transform:translateY(1px); box-shadow:var(--dp-fin-key-down, inset 0 1px 0 rgb(255 255 255 / .06)); }
.pc__key2[aria-disabled="true"]:is(:hover, :active) { transform:none; }
html body #screens .pc__key2:focus-visible,
html body .pc__key2:focus-visible { outline:2px solid #f2b950 !important; outline-offset:2px !important; border-color:rgb(242 185 80 / .6) !important; border-radius:2px !important; }
.pc__key2[aria-disabled="true"] { color:rgb(242 240 234 / .5); cursor:not-allowed; background:#13151b;
  border-color:rgb(255 255 255 / .1); box-shadow:none; }
.pc__key2 kbd { font-family:var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace); font-size:12px; font-weight:700; padding:3px 6px; line-height:1;
  background:rgb(0 0 0 / .38); border:1px solid rgb(242 240 234 / .18); border-radius:4px;
  box-shadow:var(--dp-fin-well); color:rgb(242 240 234 / .88); }
.pc__key2[aria-disabled="true"] kbd { color:rgb(242 240 234 / .45); border-color:rgb(255 255 255 / .1); }
.pc__price { font-variant-numeric:tabular-nums; font-weight:700; color:var(--pc-lamp); }
.pc__key2[aria-disabled="true"] .pc__price { color:rgb(242 240 234 / .48); }
.pc__purse { font-size:14px; font-weight:500; color:var(--pc-mute); font-variant-numeric:tabular-nums; }
.pc__purse--short { color:var(--dp-danger-hot, #ff8670); }
.pc__status { flex:none; min-height:20px; margin:0; font-size:14px; font-weight:500; color:var(--dp-danger-hot, #ff8670); text-align:center; }

@keyframes pc-head-in { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:none; } }
@keyframes pc-deal { from { opacity:.4; } to { opacity:1; } }
@keyframes pc-lock { from { opacity:.75; } to { opacity:1; } }
@keyframes pc-fall { from { opacity:1; } to { opacity:0; } }
html.sf-reduce-motion .pc__card, .sf-reduce-motion .pc__card { animation:none; transition:none; }
html.sf-reduce-motion .pc__head, .sf-reduce-motion .pc__head { animation:none; }
html.sf-reduce-motion .pc__card:is(:hover, :focus-visible, :active, [data-chosen="1"], [data-dimmed="1"]),
.sf-reduce-motion .pc__card:is(:hover, :focus-visible, :active, [data-chosen="1"], [data-dimmed="1"]) { transform:none; animation:none; }
html.sf-reduce-motion .pc__arrow, .sf-reduce-motion .pc__arrow { transform:none; transition:none; }
html.sf-reduce-motion .pc__key2, .sf-reduce-motion .pc__key2 { transition:none; }
html.sf-reduce-motion .pc__key2:is(:hover, :active), .sf-reduce-motion .pc__key2:is(:hover, :active) { transform:none; }
@media (max-width: 760px) and (orientation: portrait) {
  .pc { justify-content:flex-start; overflow:hidden; gap:10px; padding:14px 14px 0; }
  .pc__head, .pc__bar, .pc__status { flex:0 0 auto; }
  /* Kit-stack children shrink below their content by default (styles/kit.css
     [data-k-layout] > *): the champion line, held strip and status keep their natural
     height as direct stack children, and the hand takes what is left and scrolls. */
  .pc > .pc__champion-preview, .pc > .sf-held-ranks, .pc > .pc__status { flex:none; }
  .pc__head { gap:4px; }
  /* kit Grid at one column here; the hand is the screen's one scroll region */
  .pc__hand { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain;
    grid-template-columns:minmax(0, 1fr); align-content:start;
    overflow-anchor:none;
    padding:6px 6px 12px; margin:-6px 0 0; box-sizing:border-box; scroll-padding:8px 0 12px; }
  .pc__card { flex:0 0 auto; max-width:none; }
  .pc__foot { min-height:var(--k-touch); box-sizing:border-box; }
  .pc__art { height:68px; }
  .pc__name { font-size:21px; }
  .pc__text { font-size:15px; }
  /* the composes line keeps its two lines on a phone: read whole, never cut mid-word by the card edge */
  .pc__composes { font-size:13px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .pc__bar { position:relative; z-index:1; gap:8px 12px; width:calc(100% + 28px); max-width:none; margin:0 -14px;
    padding:12px 14px calc(16px + env(safe-area-inset-bottom, 0px)); box-sizing:border-box;
    background:rgb(5 6 9); box-shadow:0 -1px 0 rgb(232 226 212 / .12), 0 -14px 18px rgb(3 4 7 / .78); }
  .pc__purse { order:-1; flex:0 0 100%; text-align:center; font-size:13px; }
  .pc__key2 { min-height:var(--k-touch); padding:0 12px; gap:8px; }
  .pc__status:empty { display:none; }
}
/* A sideways hand is one row. The heading and the already-held ranks share a
   rail. Only unusually tall hands scroll, and never at the expense of the footer. */
@media (orientation: landscape) and (max-height: 520px) {
  .pc.pc--screen[data-k-layout] { display:grid; grid-template-columns:auto minmax(0,1fr);
    grid-template-rows:auto minmax(0,1fr) auto auto auto; gap:2px 12px; padding:6px 10px 0; overflow:hidden; }
  .pc .pc__head { grid-area:1 / 1; padding-left:6px; }
  .pc__kicker, .pc__sub, .pc__status:empty { display:none; }
  .pc__title { font-size:22px; line-height:1.1; }
  .pc > .sf-held-ranks { grid-area:1 / 2; flex-wrap:nowrap; justify-content:safe end; gap:14px;
    padding-right:6px; overflow-x:auto; scrollbar-width:none; }
  .pc .sf-held-ranks__item { flex:none; }
  .pc .pc__hand[data-k-layout] { grid-area:2 / 1 / 3 / -1; align-self:stretch;
    min-height:0; overflow-y:auto; overscroll-behavior:contain; gap:10px;
    grid-template-columns:repeat(3,minmax(0,1fr)); grid-auto-rows:minmax(max-content,1fr);
    padding:6px; margin:0 auto; box-sizing:border-box; scroll-padding:6px; }
  .pc .pc__hand:has(> :nth-child(2):last-child) { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .pc .pc__hand:has(> :only-child) { grid-template-columns:minmax(0,1fr); }
  .pc__card { max-width:none; min-width:0; }
  .pc__top { min-height:36px; padding:6px 9px 5px; gap:6px; }
  .pc__icon { width:24px; height:24px; }
  .pc__tag { font-size:12px; padding:3px 5px; }
  .pc__pips + .pc__tag { margin-left:0; }
  .pc__top .pc__pips .pc__pip { width:9px; }
  .pc__where { flex:1 1 0; min-width:0; }
  .pc__branch { overflow:hidden; text-overflow:ellipsis; }
  .pc__art { height:clamp(32px,11vh,56px); margin:0 9px; }
  .pc__tag--bend { margin-top:1px; }
  .pc__body { padding:7px 10px; gap:4px; }
  .pc__name { font-size:18px; }
  .pc__text { font-size:14px; line-height:1.24; }
  .pc__composes { font-size:13px; line-height:1.22; }
  .pc__power { position:absolute; right:7px; bottom:7px; z-index:1; margin:0; gap:4px; padding:3px 4px; pointer-events:none; }
  .pc__card:has(.pc__power) .pc__arrow { display:none; }
  .pc__foot { min-height:max(44px,var(--k-touch,44px)); padding:6px 10px; box-sizing:border-box; }
  .pc__take, .pc__arrow { font-size:14px; }
  .pc > .pc__champion-preview { grid-area:3 / 1 / 4 / -1; justify-self:center; font-size:13px; }
  .pc__status { grid-area:4 / 1 / 5 / -1; }
  .pc .pc__bar[data-k-layout] { grid-area:5 / 1 / 6 / -1; justify-self:center; flex-wrap:nowrap; gap:10px; width:100%;
    padding:3px 0 calc(6px + env(safe-area-inset-bottom, 0px)); box-sizing:border-box; }
  .pc__purse { flex:none; order:0; font-size:14px; }
  .pc__key2 { min-height:max(44px,var(--k-touch,44px)); padding:0 10px; gap:6px; font-size:14px; }
}
@media (orientation: landscape) and (max-height:520px) and (max-width:749px) {
  .pc__icon { display:none; }
  .pc__power-name { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  .pc__top .pc__pips .pc__pip { width:6px; }
}
:root[data-sf-mobile="1"] .pc__key2 kbd { display:none !important; }
@media (forced-colors: active) {
  .pc__card { border:1px solid CanvasText; background:Canvas; forced-color-adjust:none; color:CanvasText; box-shadow:none; }
  .pc__card:focus-visible { outline:3px solid Highlight !important; }
  .pc__art { border-color:CanvasText; background:Canvas; }
  .pc__foot { background:Canvas; border-top-color:CanvasText; }
  .pc__fill { background:Highlight; }
}
`;
