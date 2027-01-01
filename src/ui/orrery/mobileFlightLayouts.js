import { PHONE_CARD_MAX, PHONE_COLUMN_MIN, PHONE_SHIP_ROOM, PHONE_SIDE, PHONE_TOP } from '../flightMessageSeats.js';

// Phone dimensions live here. The touch overlay anchors the landscape
// dock beside its buttons and the HUD anchors the portrait dock below Menu.
const FLIGHT = ':root[data-sf-mobile="1"][data-sf-mobile-flight="1"]';

// The centre column between the thumbs: a decision, a hail or a speaker's card takes it, above the ship.
const COLUMN = `max(${PHONE_COLUMN_MIN}px,calc(100vw - ${PHONE_SIDE * 2}px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)))`;
const COLUMN_X = `calc(min(${PHONE_SIDE}px,100vw - ${PHONE_SIDE + PHONE_COLUMN_MIN}px) + `;

export const MOBILE_FLIGHT_LAYOUT_CSS = `
/* Seats come from src/ui/flightMessageSeats.js. On a phone the law's notice takes the caption
   seat, outside the radar dock's flow; a long one scrolls inside it. */
${FLIGHT} #ui-root > #sf-sector-law {
  position:fixed !important;
  box-sizing:border-box;
  overscroll-behavior:contain;
  backdrop-filter:none !important;
  -webkit-backdrop-filter:none !important;
}
:root[data-sf-mobile="1"] body:is(.ui-modal-open,.ui-live-screen) #sf-sector-law {
  display:none!important;
}
/* The same readings light the existing touch controls. Leave target sizes intact. */
${FLIGHT} #sf-touch-overlay .mf-status { gap:4px; padding:4px 6px; background:#08131c; }
${FLIGHT} #sf-touch-overlay .mf-row { width:36px; min-width:0; }
${FLIGHT} #sf-touch-overlay .mf-lab { font-stretch:80%; letter-spacing:0; color:#ecf3f3; }
${FLIGHT} #sf-touch-overlay .mf-row[data-k="shield"] { --k:146 217 235; }
${FLIGHT} #sf-touch-overlay .mf-row[data-k="heat"] { --k:255 197 93; }
${FLIGHT} #sf-touch-overlay .mf-row:is([data-low="1"][data-k="hull"],[data-low="1"][data-k="shield"],.is-hot) { --k:255 132 100; }
${FLIGHT} #sf-touch-overlay .mf-row:is([data-low="1"],.is-hot) .mf-lab { color:rgb(var(--k)); }
${FLIGHT} #sf-touch-overlay .mf-power { background:#08131c; border-radius:6px; }
${FLIGHT} #sf-touch-overlay .mf-power:is([data-readiness="Active"],[data-readiness="Armed"],[data-readiness="Held"],:active) {
  background:#59320b; color:#ffdf99; border-color:currentColor;
}
${FLIGHT} #sf-touch-overlay .mf-power:is([data-readiness="Empty"],[data-readiness="Locked"]) { border-style:dashed; }
${FLIGHT} #sf-touch-overlay .mf-power.is-cooling svg { display:none; }
${FLIGHT} #sf-touch-overlay .mf-power.is-cooling::before {
  content:attr(data-readiness); font:700 14px/1 var(--mf-face); color:#a9edf4;
}
${FLIGHT} #sf-touch-overlay :is(.mf-power,.mf-tether).is-current { box-shadow:inset 0 -4px #ffcf75; }
${FLIGHT} #sf-touch-overlay.is-strained .mf-tether { outline:3px double #ffbd38; color:#ffdc92; }
@media (forced-colors:active) {
  ${FLIGHT} #sf-touch-overlay :is(.mf-power,.mf-tether).is-current { outline:2px solid Highlight; }
}
@media (orientation:portrait) and (max-width:959px) {
  /* The same Powers button joins Pause in the top navigation lane. Its old 110px side
     handle could not fit between the radar caption and the action cluster on short phones.
     Use the actual scaled Pause width, not a fixed assumption; both hands share this row. */
  ${FLIGHT} #sf-touch-overlay .mf-edge {
    top:calc(14px + var(--sf-safe-top,0px)); bottom:auto; left:auto;
    right:calc(20px + max(44px,52px * var(--mf-scale)) + var(--sf-safe-right,0px));
    width:68px; height:44px; min-width:44px; min-height:44px;
    box-sizing:border-box; border-bottom:1px solid rgb(var(--mf-bone) / .36);
  }
  ${FLIGHT} #sf-touch-overlay .mf-edge::before { content:none; }
  ${FLIGHT} #sf-touch-overlay .mf-edge-art { display:none; }
  ${FLIGHT} #sf-touch-overlay .mf-edge-word {
    position:static; writing-mode:horizontal-tb; transform:none;
    left:auto; right:auto; top:auto; letter-spacing:.08em;
  }
  ${FLIGHT} #sf-touch-overlay .mf-edge[aria-expanded="true"] {
    border-bottom-color:var(--mf-hand);
  }
  /* MOB-02: the status strip is one ~30px row of thin labelled bars beside a small speed
     numeral — cap its reach so the Powers/Pause lane stays clear. */
  ${FLIGHT} #sf-touch-overlay .mf-status {
    max-width:calc(100vw - 74px - max(44px,52px * var(--mf-scale)) - var(--sf-safe-left,0px) - var(--sf-safe-right,0px));
    min-width:0;
  }
  /* The two-line flight hint sits under the smaller first-run ring. */
  ${FLIGHT} #sf-touch-overlay .mf-ghost-label { top:50px; }
}

/* One small task instrument and one radar: disclosure, rather than desktop prose at phone size. */
@media (max-width:959px), (max-height:599px) {
  ${FLIGHT} #hud { --sf-radar-size:96px; }
  ${FLIGHT} #sf-touch-overlay .mf-speed b { font-size:18px; }
  ${FLIGHT} #hud .sf-rightdock {
    --visor-chart-width:var(--sf-radar-size); --visor-chart-height:var(--sf-radar-size);
    width:var(--sf-radar-size)!important; align-items:flex-end;
    transform:none!important; max-height:none!important; overflow:visible!important;
  }
  ${FLIGHT} #hud .sf-radar-wrap--chart {
    width:var(--sf-radar-size)!important; min-height:0; padding:0;
    transform:none!important; pointer-events:auto!important;
  }
  ${FLIGHT} #hud .sf-radar-wrap--chart .sf-radar {
    width:100%!important; height:var(--sf-radar-size)!important;
  }
  @media (orientation:portrait) {
    ${FLIGHT} #hud .sf-rightdock {
      top:calc(112px + var(--sf-safe-top,0px))!important;
      right:calc(8px + var(--sf-safe-right,0px))!important; bottom:auto!important;
    }
  }
  ${FLIGHT} #hud > .sf-leftcontext {
    top:calc(46px + var(--sf-safe-top,0px))!important;
    left:calc(8px + var(--sf-safe-left,0px))!important; bottom:auto!important;
    width:min(320px,calc(100vw - 144px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)))!important;
    max-width:none!important; transform:none!important; overflow:visible!important; contain:style!important;
    padding:0!important; border:0!important; background:none!important; box-shadow:none!important;
  }
  /* MOB-02: the tracker is one ellipsized line — act title (when present) plus the objective's
     first line — and the whole line is the disclosure target. hud.js toggles the card with an
     inline display, so the line is built from inline children instead of a flex row: the card's
     own line box carries the one shared ellipsis. The DETAILS button itself is stretched
     invisible over the card so it keeps its name, focus and expanded state. */
  ${FLIGHT} #hud > .sf-leftcontext > .sf-mission-tracker {
    box-sizing:border-box; width:100%; max-width:100%; padding:5px 8px!important;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
    contain:style!important; background:var(--dp-glass-flight,rgb(5 7 10 / .88))!important;
    border:1px solid var(--dp-line-faint,rgb(232 226 212 / .14)); border-radius:4px;
    pointer-events:none!important;
  }
  ${FLIGHT} #hud .sf-mission-tracker .sf-mt-dial { display:none!important; }
  /* The compact round line opens the full panel when tapped. Boss, death and active
     Foundry guidance stay visible without expansion. */
  ${FLIGHT} #hud > .sf-leftcontext > .sf-crun { gap:4px; }
  ${FLIGHT} .sf-crun__brief {
    display:block; box-sizing:border-box; width:100%; margin:0; padding:5px 8px; text-align:left;
    font:600 14px/1.3 var(--dp-face-body,system-ui,sans-serif); font-variant-numeric:tabular-nums; letter-spacing:.03em;
    color:var(--dp-ink,#e8e2d4); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
    background:var(--dp-glass-flight,rgb(5 7 10 / .88)); border:1px solid var(--dp-line-faint,rgb(232 226 212 / .14));
    border-radius:4px; pointer-events:auto; touch-action:manipulation; cursor:pointer;
  }
  ${FLIGHT} .sf-crun:not(.is-open) > :is(.sf-crun__label,.sf-crun__row,.sf-crun__hero,.sf-crun__intro,.sf-crun__chain,.sf-crun__threat:not(.sf-crun__boss),.sf-crun__track--xp,.sf-crun__earn,.sf-crun__mods) { display:none!important; }
  ${FLIGHT} .sf-crun.is-open > :not(.sf-crun__brief) { padding-inline:8px; background:var(--dp-glass-flight,rgb(5 7 10 / .88)); }
  ${FLIGHT} .sf-crun.is-open > .sf-crun__row--figs { padding-block:4px; }
  ${FLIGHT} :is(.sf-crun__boss,.sf-crun__death,.sf-crun__guidance) { padding:2px 8px; background:var(--dp-glass-flight,rgb(5 7 10 / .88)); border-radius:4px; }
  /* The centre column keeps to ONE lane, clear of the vitals, the round line and the radar. */
  ${FLIGHT} .sf-sj__col {
    top:calc(184px + var(--sf-safe-top,0px)); left:50%; transform:translateX(-50%);
    max-width:calc(100vw - 16px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)); align-items:center;
  }
  ${FLIGHT} .sf-sj__call { font-size:clamp(15px,4.6vw,22px); letter-spacing:.1em; text-align:center; }
  /* G19-02 hold line on a phone: one compact line under the objective, only while carrying something. */
  ${FLIGHT} #hud .sf-cargo-bar { margin-top:4px; padding:3px 8px!important; font-size:var(--sf-hud-fs-small, 14px)!important; line-height:1.3; }
  ${FLIGHT} #hud .sf-mission-tracker::before { display:none!important; }
  ${FLIGHT} #hud .sf-mt-obj { display:none!important; }
  /* The line is the objective: the chapter name ("ACT I - THE PIT") cut the instruction to "Recover the 47-…"
     on the real route (lead look). The chapter stays in the details sheet the line opens. */
  ${FLIGHT} #hud .sf-mt-title { display:none!important; }
  ${FLIGHT} #hud .sf-mt-compact { display:contents; font:500 14px/1.3 var(--dp-face-body,system-ui,sans-serif); color:var(--dp-ink,#e8e2d4); }
  ${FLIGHT} #hud .sf-mt-compact-action { display:block; overflow:hidden; text-overflow:ellipsis; }
  ${FLIGHT} #hud .sf-mt-compact-readings { display:none!important; }
  /* The full objective AND this tutorial caption already live in the existing Details panel. */
  ${FLIGHT} #hud .sf-mt-time { display:none!important; }
  ${FLIGHT} #hud .sf-mt-details-button, ${FLIGHT} #hud .sf-mt-details-close,
  ${FLIGHT} #race-tape .race-tape-options-trigger, ${FLIGHT} #race-tape .race-tape-options-close {
    display:block!important; box-sizing:border-box; min-width:44px; min-height:44px; padding:6px 10px;
    color:var(--dp-ink,#e8e2d4); background:var(--dp-void,#05070a); border:1px solid var(--dp-metal-hi,#777);
    font:500 var(--sf-hud-fs-small, 14px)/1.3 var(--dp-face-body,system-ui,sans-serif); pointer-events:auto;
  }
  ${FLIGHT} #hud :is(.sf-mt-details-button,.sf-mt-details-close):focus-visible,
  ${FLIGHT} #race-tape :is(.race-tape-options-trigger,.k-word):focus-visible { outline:2px solid var(--dp-lamp,#f2b950); outline-offset:2px; }
  ${FLIGHT} #hud .sf-mt-details[hidden] { display:none!important; }
  /* The fixed panel is bounded independently of the tracker height. Its copy alone scrolls,
     leaving Close visible even when a long objective or tutorial fills the available space. */
  ${FLIGHT} #hud .sf-mt-details:not([hidden]) {
    display:flex; flex-direction:column; position:fixed; z-index:var(--sf-z-sheet,70);
    left:calc(8px + var(--sf-safe-left,0px)); top:calc(46px + var(--sf-safe-top,0px));
    box-sizing:border-box; width:min(280px,calc(100vw - 16px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)));
    max-height:calc(100dvh - 120px - var(--sf-safe-top,0px) - var(--sf-safe-bottom,0px));
    padding:12px; color:var(--dp-ink,#e8e2d4); background:var(--dp-void,#05070a); border:1px solid var(--dp-metal-hi,#777);
    font:14px/1.4 var(--dp-face-body,system-ui,sans-serif); pointer-events:auto; touch-action:manipulation;
  }
  /* MOBILE-DECK-5: an open details sheet is on top of the touch deck. #ui-root, #hud and
     .sf-leftcontext each sit in their own layer below the deck; while the sheet is open they
     yield that layer so the one sheet token stacks above the deck's z token, and the sheet
     captures taps inside its own rect. Closed, every layer keeps its normal stacking order. */
  :root[data-sf-mobile="1"][data-sf-mobile-flight="1"][data-mission-details]:not(#_) #ui-root {
    position:absolute!important; z-index:auto!important; contain:style!important;
  }
  ${FLIGHT}[data-mission-details][data-mission-details] #hud {
    z-index:auto!important; contain:style!important; opacity:1!important;
  }
  ${FLIGHT}[data-mission-details][data-mission-details] #hud > .sf-leftcontext {
    z-index:auto!important;
  }
  @media (orientation:portrait) {
    ${FLIGHT} #hud .sf-mt-details:not([hidden]) {
      top:calc(54px + var(--sf-safe-top,0px));
      width:min(246px,calc(63vw - var(--sf-safe-left,0px)));
    }
  }
  ${FLIGHT} #hud .sf-mt-details-text {
    min-height:0; flex:0 1 auto; overflow-y:auto; overscroll-behavior:contain;
    touch-action:pan-y; -webkit-overflow-scrolling:touch;
    white-space:pre-line; overflow-wrap:anywhere;
  }
  ${FLIGHT} #hud .sf-mt-details-close { flex:none; align-self:flex-end; margin-bottom:8px; padding:6px 12px; }
  /* The fixed details sheet paints outside the tracker card; drop the tracker's one-line
     overflow clip while the sheet is open so Close is never cut by its ancestor, and its own layer so
     the sheet stands over the thumb keys instead of under them. */
  ${FLIGHT} #hud > .sf-leftcontext > .sf-mission-tracker:has(.sf-mt-details:not([hidden])) { overflow:visible!important; isolation:auto!important; }
  /* MOBILE-DECK-4: while the objective details sheet is open it owns the top-left corner and the
     player's focus. The transient doctrine tells yield (still ticking, still readable when the
     sheet closes) instead of painting the FLYBY plate over the sheet and its Close button. */
  ${FLIGHT}[data-mission-details][data-mission-details] #hud .sf-tells { visibility:hidden!important; }
  /* MOB-02: the DETAILS chip is gone from sight; it stretches invisible across the one-line
     tracker so a tap anywhere on the objective line (and the existing keyboard focus) keeps
     opening the same details sheet. */
  ${FLIGHT} #hud .sf-mt-details-button {
    position:absolute; inset:0; width:auto; height:auto;
    padding:0; border:0; color:transparent; background:transparent; font-size:0;
  }
  /* MOB-02: ordinary flight's "View & circuits" chip leaves the flight HUD — Circuits stays on
     the menu reach (pause / title) instead of a plate over the world. The authored-race
     instrument (data-compact="false") keeps its seat. */
  ${FLIGHT} #race-tape[data-compact="true"] {
    display:none!important;
    position:absolute!important; top:-48px!important; right:0!important; left:auto!important; bottom:auto!important;
    width:120px!important; padding:0!important; background:none!important; transform:none!important;
    overflow:visible!important;
  }
  ${FLIGHT} #race-tape[data-compact="true"] .race-tape-options-trigger { width:100%; }
  ${FLIGHT} #race-tape[data-compact="true"][data-options-open="false"] .race-tape-actions { display:none!important; }
  ${FLIGHT} #race-tape[data-compact="true"][data-options-open="true"] .race-tape-actions {
    position:absolute; top:44px; right:0; z-index:25; display:grid!important; grid-template-columns:1fr!important;
    width:190px; padding:4px; box-sizing:border-box; background:var(--dp-void,#05070a);
    border:1px solid var(--dp-metal-hi,#777); gap:0;
  }
  ${FLIGHT} #race-tape[data-compact="true"] .race-tape-actions .k-word { min-height:44px; width:100%; text-align:left; font-size:var(--sf-hud-fs-small, 14px); }
  ${FLIGHT} #race-tape[data-compact="false"] :is(.race-tape-options-trigger,.race-tape-options-close) { display:none!important; }

  ${FLIGHT} :is(#toasts, #alerts .sf-alert--floor.sf-alert--info) { font:400 var(--sf-hud-fs-small, 14px)/1.35 var(--dp-face-body,system-ui,sans-serif); }
  /* Important results wrap in full; a pointer-through feed must never require a hidden scroll. */
  ${FLIGHT} body #hud #toasts { gap:5px; }
  ${FLIGHT} #toasts .sf-stage__flow { width:100%; min-width:0; align-items:stretch; }
  ${FLIGHT} #toasts .sf-toast { box-sizing:border-box; width:100%; max-width:100%; font:inherit; min-width:0; padding:3px 0; }
  ${FLIGHT} #toasts .sf-toast__text { min-width:0; flex:1; white-space:normal; overflow-wrap:anywhere; }
  ${FLIGHT} #alerts .sf-alert--floor.sf-alert--info .sf-alert__text { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }

  /* The diamond stays on its body. Its words belong above the touch actions, not on top of
     that body, a receipt, or the pilot's own ship. Inline display remains the live owner's. */
  ${FLIGHT} #sf-ml2 .ml2-preview {
    position:fixed!important; left:calc(8px + var(--sf-safe-left,0px))!important; right:auto!important;
    top:auto!important; bottom:calc(196px + var(--sf-safe-bottom,0px))!important; transform:none!important;
    box-sizing:border-box; width:max-content; max-width:min(280px,calc(100vw - 32px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)))!important;
    white-space:normal!important; font-size:var(--sf-hud-fs-small, 14px); line-height:1.35; letter-spacing:.03em;
  }
  ${FLIGHT}[data-sf-mobile-lefty="1"] #sf-ml2 .ml2-preview { left:auto!important; right:calc(8px + var(--sf-safe-right,0px))!important; }
}
@media (max-height:599px) and (orientation:landscape) {
  /* The left-hand wheel occupies the usual status seat. Put the existing status
     above its mirrored tabs, beside (not under) Pause; the top row already owns
     the viewport safe insets. The normal flight and right-hand seats stay put. */
  ${FLIGHT}[data-sf-mobile-lefty="1"][data-sf-mobile-wheel="1"] #sf-touch-overlay .mf-top > .mf-status {
    position:absolute; left:auto; top:0;
    right:calc(max(44px,52px * var(--mf-scale)) + 8px);
  }
}
@media (max-height:500px) and (orientation:landscape) {
  /* Stack the five powers under More and Menu. Mirror both corners together
     so the other hand still has an unobstructed objective and status strip. */
  ${FLIGHT} #sf-touch-overlay .mf-arc {
    gap:6px; top:calc(58px + var(--sf-safe-top,0px)); bottom:auto; right:calc(8px + var(--sf-safe-right,0px));
  }
  ${FLIGHT} #sf-touch-overlay .mf-top .mf-pause { width:54px; height:44px; margin-top:-6px; }
  ${FLIGHT} #sf-touch-overlay .mf-arc .mf-power { transform:none; width:44px; height:44px; }
  ${FLIGHT} #sf-touch-overlay .mf-arc :is(.mf-edge,.mf-dock) { top:-54px; right:64px; }
  ${FLIGHT} #sf-touch-overlay .mf-status { max-width:230px; }
  ${FLIGHT} #sf-touch-overlay .mf-row { width:32px; }
  ${FLIGHT} #sf-touch-overlay .mf-speed b { font-size:16px; }
  ${FLIGHT} #hud > .sf-leftcontext { top:calc(44px + var(--sf-safe-top,0px))!important; width:236px!important; }
  ${FLIGHT}[data-sf-mobile-lefty="1"] #hud > .sf-leftcontext {
    left:auto!important; right:calc(8px + var(--sf-safe-right,0px))!important;
  }
  /* The details sheet opens under its card; at left:8px it lay over all five powers. */
  ${FLIGHT}[data-sf-mobile-lefty="1"] #hud .sf-mt-details:not([hidden]) {
    left:auto; right:calc(8px + var(--sf-safe-right,0px));
  }
  ${FLIGHT} #sf-touch-overlay[data-lefty="1"] .mf-top { flex-direction:row-reverse; }
  ${FLIGHT} #sf-touch-overlay[data-lefty="1"] .mf-pause { margin-left:0; margin-right:auto; }
  ${FLIGHT} #sf-touch-overlay[data-lefty="1"] .mf-arc { right:auto; left:calc(8px + var(--sf-safe-left,0px)); }
  ${FLIGHT} #sf-touch-overlay[data-lefty="1"] .mf-arc :is(.mf-edge,.mf-dock) { left:64px; right:auto; }
  /* MORE sits beside MENU here (and lefty moves the vitals to the right), so the Swarm purse
     takes the free ground just inboard of MORE, and the lefty round card drops below the keys. */
  ${FLIGHT} body .sf-swhud__purse {
    top:calc(4px + var(--sf-safe-top,0px)); right:calc(158px + var(--sf-safe-right,0px)); padding-block:2px;
  }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body .sf-swhud__purse { right:auto; left:calc(158px + var(--sf-safe-left,0px)); }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body .sf-swhud__centre { top:calc(108px + var(--sf-safe-top,0px)); }
  /* The power keys share the row with LV and the pick count, so both chips sit at the other end. */
  ${FLIGHT} body .sf-swhud__picks { margin-left:8px; margin-right:auto; }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body .sf-swhud__lv { margin-left:auto; }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body .sf-swhud__picks { margin-right:0; }
  /* Round cards take the free ground between the vitals and the tools, above the ship. A warning
     has the row above them. */
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col {
    top:calc(66px + var(--sf-safe-top,0px)); left:${COLUMN_X}var(--sf-safe-left,0px)); transform:none;
    width:${COLUMN}; max-width:none;
  }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body.sf-swarm-hud .sf-sj__col { left:auto; right:${COLUMN_X}var(--sf-safe-right,0px)); }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col > * { box-sizing:border-box; max-width:100%; padding:5px 10px; }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__bossdowntitle { font-size:24px; }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col .sf-sj__kiln { max-width:100%; gap:0 8px; padding:2px 8px; }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col .sf-sj__kilnline { font-size:var(--sf-hud-fs-small, 14px); }
  ${FLIGHT} #sf-ml2 .ml2-preview,
  ${FLIGHT}[data-sf-mobile-lefty="1"] #sf-ml2 .ml2-preview {
    left:calc(252px + var(--sf-safe-left,0px))!important; right:auto!important;
    bottom:calc(12px + var(--sf-safe-bottom,0px))!important;
    max-width:calc(100vw - 504px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important;
  }
}
@media (orientation:landscape) and (max-height:620px) {
  /* Receipts fill their seat and no more: the newest in two lines, the one before it in one. Swarm's
     seat is the 38 px between the round and BOOST, so it holds the newest alone. */
  ${FLIGHT} #toasts .sf-toast { padding:2px 0; }
  ${FLIGHT} #toasts .sf-toast ~ .sf-toast .sf-toast__text { -webkit-line-clamp:1; line-clamp:1; }
  ${FLIGHT} body.sf-swarm-flight #toasts .sf-toast { padding:0; }
  ${FLIGHT} body.sf-swarm-flight #toasts .sf-toast ~ .sf-toast { display:none; }
  /* One card at a time holds the centre column. Short answers share a line, so it ends above the ship. */
  ${FLIGHT} #sf-prompt-deck,
  ${FLIGHT} #sf-stage-prompt .sf-stage__flow,
  ${FLIGHT} #sf-stage-speaker:not(.sf-stage-speaker--docked) .sf-stage__flow {
    position:absolute; inset:calc(${PHONE_TOP}px + var(--sf-safe-top,0px)) auto auto ${COLUMN_X}var(--sf-safe-left,0px));
    width:${COLUMN}; max-height:min(${PHONE_CARD_MAX}px,calc(50vh - ${PHONE_SHIP_ROOM + PHONE_TOP}px)); padding:0; box-sizing:border-box;
    justify-content:flex-start; align-items:stretch;
  }
  ${FLIGHT}[data-sf-mobile-lefty="1"] :is(#sf-prompt-deck, #sf-stage-prompt .sf-stage__flow, #sf-stage-speaker:not(.sf-stage-speaker--docked) .sf-stage__flow) {
    left:auto; right:${COLUMN_X}var(--sf-safe-right,0px));
  }
  ${FLIGHT} #sf-prompt-deck { --chip-side:flex-start; }
  ${FLIGHT}[data-sf-mobile-lefty="1"] #sf-prompt-deck { --chip-side:flex-end; }
  ${FLIGHT} #sf-stage-prompt .sf-stage__item, ${FLIGHT} .sf-contact-hail__panel { width:100%; box-sizing:border-box; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt { padding:6px 12px 4px; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt-chip { min-height:44px; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__head { flex-wrap:nowrap; margin-bottom:2px; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__sender { flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__detail { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choices:not([hidden]) { display:flex; flex-wrap:wrap; margin-top:4px; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__headline { font-size:15px; line-height:1.15; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__detail { margin-top:3px; font-size:14px; line-height:1.25; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choice { flex:1 1 0; min-height:44px; padding:4px 8px; font-size:14px; line-height:1.15; }
  ${FLIGHT} #sf-stage-speaker .sf-speaker { width:100%; gap:9px; padding:7px 10px 7px 8px; }
  ${FLIGHT} #sf-stage-speaker .sf-speaker__face { width:44px; height:44px; }
  ${FLIGHT} #sf-stage-speaker .sf-speaker__line { font-size:14px; line-height:1.3; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; }
}

/* Instrument faces share the same cut, a cold edge and a single live signal. */
${FLIGHT} #sf-touch-overlay {
  --mf-panel:linear-gradient(160deg,#182936ed,#08121cee 70%);
  --mf-rim:#9eb7c466;
  --mf-action:#ffbd4f;
  --mf-line:#89e1fa;
}
${FLIGHT} #sf-touch-overlay .mf-top .mf-status {
  align-items:center; gap:7px; padding:6px 12px 6px 8px;
  background:var(--mf-panel); border:1px solid var(--mf-rim);
  border-left:3px solid var(--mf-line); border-radius:0;
  clip-path:polygon(0 0,calc(100% - 9px) 0,100% 9px,100% 100%,0 100%);
}
${FLIGHT} #sf-touch-overlay .mf-speed { min-width:2ch; justify-content:center; padding-right:6px; border-right:1px solid var(--mf-rim); }
${FLIGHT} #sf-touch-overlay .mf-speed b { font-weight:720; font-variant-numeric:tabular-nums; color:#fff9ea; }
${FLIGHT} #sf-touch-overlay .mf-row { width:35px; gap:3px; }
${FLIGHT} #sf-touch-overlay .mf-row .mf-lab { font:700 14px/1 var(--mf-face); font-stretch:78%; letter-spacing:0; }
${FLIGHT} #sf-touch-overlay .mf-row[data-k="boost"]:not([data-low="1"]) { --k:255 189 79; }
${FLIGHT} #sf-touch-overlay .mf-row[data-k="energy"]:not([data-low="1"]) { --k:126 235 195; }
${FLIGHT} #sf-touch-overlay :is(.mf-power,.mf-pause,.mf-edge,.mf-boost,.mf-reverse,.mf-mine,.mf-gun,.mf-tether) {
  transition:color 90ms ease,border-color 110ms ease,box-shadow 110ms ease;
}
${FLIGHT} #sf-touch-overlay .mf-power:not([data-readiness="Active"],[data-readiness="Armed"],[data-readiness="Held"],:active),
${FLIGHT} #sf-touch-overlay .mf-edge:not([aria-expanded="true"]), ${FLIGHT} #sf-touch-overlay .mf-pause {
  background:var(--mf-panel); color:#f3f3eb; border:1px solid var(--mf-rim);
  border-radius:5px; box-shadow:inset 0 1px #ffffff12,0 2px 3px #0005;
}
${FLIGHT} #sf-touch-overlay .mf-power { gap:4px; padding-inline:0; }
${FLIGHT} #sf-touch-overlay :is(.mf-pause,.mf-power:not([data-power="telekinesis"])) > span {
  text-transform:lowercase;
}
${FLIGHT} #sf-touch-overlay :is(.mf-pause,.mf-power:not([data-power="telekinesis"])) > span::first-letter { text-transform:uppercase; }
${FLIGHT} #sf-touch-overlay .mf-power svg { color:var(--mf-line); }
${FLIGHT} #sf-touch-overlay .mf-power:is([data-readiness="Active"],[data-readiness="Armed"],[data-readiness="Held"],:active) svg { color:inherit; }
${FLIGHT} #sf-touch-overlay :is(.mf-power,.mf-boost,.mf-reverse,.mf-mine,.mf-edge,.mf-pause) span,
${FLIGHT} #sf-touch-overlay .mf-gun .mf-key-word, ${FLIGHT} #sf-touch-overlay .mf-tether .mf-key-word {
  font:700 14px/1 var(--mf-face); font-stretch:78%; text-transform:none; letter-spacing:0;
}
${FLIGHT} #sf-touch-overlay .mf-pause { display:grid; place-content:center; justify-items:center; gap:2px; padding:0; }
${FLIGHT} #sf-touch-overlay .mf-pause svg { position:static; width:26px; height:15px; }
${FLIGHT} #sf-touch-overlay .mf-pause .mf-pause-word { margin:0; padding:0; top:auto; }
${FLIGHT} #sf-touch-overlay .mf-pause .mf-r-band, ${FLIGHT} #sf-touch-overlay .mf-pause .mf-r-edge { display:none; }
${FLIGHT} #sf-touch-overlay .mf-pause .mf-r-glyph { stroke:currentColor; stroke-width:6; transform:translateY(12px) scale(1,2); transform-origin:28px 16px; }
${FLIGHT} #sf-touch-overlay :is(.mf-boost,.mf-reverse,.mf-mine,.mf-gun,.mf-tether) {
  --rim-light:#acbdc6;
  border-radius:50%; box-sizing:border-box; gap:2px;
  box-shadow:inset 0 0 0 1px var(--rim-light),inset 0 0 0 4px #061320ad,0 2px 5px #0006;
}
${FLIGHT} #sf-touch-overlay :is(.mf-boost,.mf-reverse,.mf-mine,.mf-gun,.mf-tether):not([data-on="1"],:active,[data-held="1"]) {
  background:radial-gradient(ellipse at 50% 15%,#23394bdd,#08121ed9 74%); color:#fff9ed;
}
${FLIGHT} #sf-touch-overlay .mf-boost, ${FLIGHT} #sf-touch-overlay .mf-gun { --rim-light:var(--mf-action); }
${FLIGHT} #sf-touch-overlay .mf-tether { --rim-light:var(--mf-line); }
${FLIGHT} #sf-touch-overlay .mf-tether .mf-r-plate { fill:transparent; }
${FLIGHT} #sf-touch-overlay :is(.mf-boost,.mf-reverse,.mf-mine) > svg:not([class]) { width:18px; height:18px; }
${FLIGHT} #sf-touch-overlay :is(.mf-boost,.mf-reverse,.mf-mine,.mf-gun,.mf-tether):not([data-on="1"],[data-held="1"],:active) > svg:not([class]) { color:var(--rim-light); }
${FLIGHT} #sf-touch-overlay :is(.mf-power,.mf-pause,.mf-edge,.mf-boost,.mf-reverse,.mf-mine,.mf-tether):active {
  box-shadow:inset 0 0 0 2px var(--mf-action),inset 0 0 15px #ffb33e55;
}
${FLIGHT} #sf-touch-overlay .mf-tether.is-current { box-shadow:inset 0 0 0 3px var(--mf-line),inset 0 0 14px #40bfff44; }
${FLIGHT} #sf-touch-overlay :is(.mf-boost,.mf-reverse,.mf-mine,.mf-gun,.mf-tether) span { text-align:center; }
@media (prefers-reduced-motion:reduce) {
  ${FLIGHT} #sf-touch-overlay :is(.mf-power,.mf-pause,.mf-edge,.mf-boost,.mf-reverse,.mf-mine,.mf-gun,.mf-tether) { transition:none; }
}
#ui-root > .sf-save-retry {
  position:fixed; display:block; z-index:64; top:calc(12px + var(--sf-safe-top,0px)); left:50%; transform:translateX(-50%);
  width:max-content; max-width:min(440px,60vw); box-sizing:border-box; margin:0; padding:9px 14px;
  border:1px solid #edab4877; border-left:4px solid #ffb241; border-radius:3px;
  background:#1b1711f5; color:#ffe4ae; text-align:left; text-transform:none;
  font:650 14px/1.28 var(--dp-face-body,system-ui); letter-spacing:0; animation:none;
  pointer-events:auto;
}
#ui-root > button.sf-save-retry span { display:block; color:#ffbd4f; font-weight:750; }
#ui-root > button.sf-save-retry:is(:hover,:focus-visible) { border-color:#ffd485; color:white; background:#392710; }
${FLIGHT} #ui-root > .sf-save-retry {
  top:calc(4px + var(--sf-safe-top,0px)); max-width:min(32vw,248px);
  min-height:44px; padding:4px 8px; text-wrap:pretty;
}
@media (max-width:680px) {
  ${FLIGHT} #ui-root > .sf-save-retry {
    top:auto; bottom:calc(8px + var(--sf-safe-bottom,0px)); max-width:38vw;
  }
}
body:is(.ui-modal-open,.ui-live-screen) #ui-root > .sf-save-retry { display:none; }
${FLIGHT} #hud .sf-mt-compact-action { font:650 14px/1.35 var(--dp-face-body,system-ui); letter-spacing:0; }
/* A story decision owns input until dismissal. Cargo stays live: let the
   bag and its drag ghost paint over the deck only while the bag is open. */
${FLIGHT} body:has(.sf-endgame[aria-modal="true"], #sf-confirm-root [aria-modal="true"]) #sf-touch-overlay {
  z-index:8;
}
${FLIGHT} body:has(#sf-bag.is-open) #sf-touch-overlay { z-index:8; }
${FLIGHT} #sf-bag .sf-bag__head kbd { display:none; }
${FLIGHT} #sf-bag.is-open .sf-bag__head { background:#14232e; }
${FLIGHT} #sf-bag.is-open .sf-bag__close { color:#ffe0a1; border-color:#8b764a; }
@media (orientation:landscape) and (max-height:600px) {
  ${FLIGHT} body:has(#sf-prompt-deck .sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden])) #sf-touch-overlay .mf-top .mf-status {
    gap:3px; padding-inline:4px 8px; }
  /* An actual choice needs columns large enough for its verbs. A chip,
     speaker or receipt keeps its usual compact seat above the ship. */
  ${FLIGHT} #sf-prompt-deck:has(.sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden])) {
    max-height:calc(100dvh - 24px - var(--sf-safe-top,0px) - var(--sf-safe-bottom,0px));
    width:min(460px,calc(100vw - 474px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)));
    left:calc(214px + var(--sf-safe-left,0px)); right:auto; }
  ${FLIGHT}[data-sf-mobile-lefty="1"] #sf-prompt-deck:has(.sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden])) {
    left:auto; right:calc(214px + var(--sf-safe-right,0px)); }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choices:not([hidden]) {
    display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:3px; margin:6px 0 2px; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choices .sf-prompt__choice {
    display:flex; align-items:center; justify-content:center; text-align:center;
    min-height:44px; padding:5px 7px; background:#21303b; border:1px solid #516270;
    font:650 14px/1.16 var(--dp-face-read); letter-spacing:0; text-transform:none; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choices .sf-prompt__choice b { display:none; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choice:last-child:nth-child(odd) { grid-column:1 / -1; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choices .sf-prompt__choice--danger { color:#ffa18e; border-color:#994a40; }
  ${FLIGHT} #sf-prompt-deck .sf-prompt__choice:is(:active,:focus-visible) { background:#ffc24b; color:#0c1419; }
  ${FLIGHT} body:has(#sf-prompt-deck .sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden])) #hud > .sf-leftcontext {
    max-width:188px !important; }
}
@media (orientation:landscape) and (max-height:600px) and (max-width:779px) {
  ${FLIGHT} body:has(#sf-prompt-deck .sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden])) #sf-touch-overlay .mf-arc {
    display:flex !important; flex-wrap:wrap; justify-content:flex-end; width:146px; gap:5px; }
  ${FLIGHT} #sf-prompt-deck:has(.sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden])) {
    padding:0; width:calc(100vw - 372px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)); }
  /* The first-flight teaching hand points at free space below Boost. */
  ${FLIGHT} body:has(#sf-prompt-deck .sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden]) > :nth-child(4)) #sf-touch-overlay:not([data-lefty="1"]) .mf-ghost {
    left:calc(84px + var(--sf-safe-left,0px)); }
  /* Tall choice lists sit below the gauges, between the two thumb zones. */
  ${FLIGHT} #sf-prompt-deck:has(.sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden]) > :nth-child(4)) {
    top:calc(52px + var(--sf-safe-top,0px)); left:calc(156px + var(--sf-safe-left,0px));
    width:calc(100vw - 392px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px));
    max-height:calc(100dvh - 66px - var(--sf-safe-top,0px) - var(--sf-safe-bottom,0px)); }
  ${FLIGHT}[data-sf-mobile-lefty="1"] #sf-prompt-deck:has(.sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden]) > :nth-child(4)) {
    left:auto; right:calc(156px + var(--sf-safe-right,0px)); }
  ${FLIGHT} body:has(#sf-prompt-deck .sf-prompt:not([hidden]) .sf-prompt__choices:not([hidden]) > :nth-child(4)) #hud > .sf-leftcontext {
    max-width:134px !important; }
}
${FLIGHT} #hud > .sf-leftcontext > .sf-mission-tracker { border-left:3px solid #ffbd4f; border-radius:0 4px 4px 0; }
`;
