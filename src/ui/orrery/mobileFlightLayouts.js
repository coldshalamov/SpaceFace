// Phone dimensions live here. The touch overlay anchors the landscape
// dock beside its buttons and the HUD anchors the portrait dock below Menu.
const FLIGHT = ':root[data-sf-mobile="1"][data-sf-mobile-flight="1"]';

export const MOBILE_FLIGHT_LAYOUT_CSS = `
/* The mobile information lanes are viewport seats, not a translated desktop alert stack. */
${FLIGHT} #alerts { transform:none!important; }
/* The law presenter shares the HUD's measured caption bands on mobile, outside the
   radar dock's flow. Long notices scroll inside the allocated band. */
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
/* A critical notice may temporarily occupy the decorative teaching ghost's space. */
${FLIGHT} #sf-touch-overlay.mf-notice-priority .mf-ghost { visibility:hidden; }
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
  /* Stack the transient lines: alerts band ~146-170, then the tutorial card, then the
     objective. The card's injected top:18% (~152) sat inside the alerts band and over the
     leftcontext block's top corner. */
  ${FLIGHT} .sf-tutorial-flight-card { top:calc(178px + var(--sf-safe-top,0px))!important; }
  /* Danger and warning lines take the clear seat under Powers/Pause, right of the objective line: centred at the
     top they printed behind the vitals strip (lead look 2026-11-11). */
  ${FLIGHT} #alerts .sf-alert--floor:not(.sf-alert--info) {
    position:fixed!important; left:auto!important; right:calc(8px + var(--sf-safe-right,0px))!important;
    top:calc(64px + var(--sf-safe-top,0px))!important; bottom:auto!important; transform:none!important;
    max-width:calc(100vw - 270px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important; white-space:normal;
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

  /* Facts share one edge lane with the low-priority teaching voice. Never print both over the
     ship. The receipt owner retains its queue, full announcements, counts, actions and expiry. */
  ${FLIGHT} body #hud #toasts,
  ${FLIGHT} #alerts .sf-alert--floor.sf-alert--info {
    position:fixed!important; left:calc(8px + var(--sf-safe-left,0px))!important; right:auto!important;
    top:calc(208px + var(--sf-safe-top,0px))!important; bottom:auto!important;
    width:min(320px,calc(100vw - 144px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px)))!important;
    box-sizing:border-box; transform:none!important; text-align:left!important;
    font:400 var(--sf-hud-fs-small, 14px)/1.35 var(--dp-face-body,system-ui,sans-serif);
  }
  /* Important results wrap in full; a pointer-through feed must never require a hidden scroll. */
  ${FLIGHT} body #hud #toasts { max-height:none!important; overflow:visible!important; gap:5px; }
  ${FLIGHT} #toasts .sf-stage__flow { width:100%; min-width:0; align-items:stretch; }
  ${FLIGHT} #toasts .sf-toast { box-sizing:border-box; width:100%; max-width:100%; font:inherit; min-width:0; padding:3px 0; }
  ${FLIGHT} #toasts .sf-toast__text { min-width:0; flex:1; white-space:normal; overflow-wrap:anywhere; }
  ${FLIGHT} #toasts .sf-toast:not(.sf-toast--info) .sf-toast__text { white-space:normal; overflow:visible; text-overflow:clip; }
  ${FLIGHT} #alerts .sf-alert--floor.sf-alert--info .sf-alert__text { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
  ${FLIGHT}[data-sf-toast-live="1"] #alerts .sf-alert--floor.sf-alert--info { visibility:hidden!important; }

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
    top:calc(42px + var(--sf-safe-top,0px)); left:calc(196px + var(--sf-safe-left,0px)); transform:none;
    width:max(190px,calc(100vw - 500px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))); max-width:none;
  }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body.sf-swarm-hud .sf-sj__col { left:auto; right:calc(196px + var(--sf-safe-right,0px)); }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col > * { box-sizing:border-box; max-width:100%; padding:5px 10px; }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__bossdowntitle { font-size:24px; }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col .sf-sj__kiln { max-width:100%; gap:0 8px; padding:2px 8px; }
  ${FLIGHT} body.sf-swarm-hud .sf-sj__col .sf-sj__kilnline { font-size:var(--sf-hud-fs-small, 14px); }
  /* Use landscape's width: results at the upper edge, context at the lower edge, with the
     central ship between them. These seats also clear the mirrored left-hand action cluster. */
  ${FLIGHT} body #hud #toasts,
  ${FLIGHT} #alerts .sf-alert--floor.sf-alert--info {
    left:calc(252px + var(--sf-safe-left,0px))!important;
    width:calc(100vw - 504px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important;
    top:calc(10px + var(--sf-safe-top,0px))!important;
  }
  /* Every banner takes the same central column under the receipts: centred at the top they printed
     behind the vitals strip, and at the lane's own 13% a standing one lay across the ship. */
  ${FLIGHT} #alerts .sf-alert:not(.sf-alert--floor.sf-alert--info) {
    position:fixed!important; right:auto!important;
    left:calc(260px + var(--sf-safe-left,0px))!important;
    width:calc(100vw - 520px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important;
    top:calc(46px + var(--sf-safe-top,0px))!important; bottom:auto!important;
    transform:none!important; white-space:normal;
  }
  ${FLIGHT} body.sf-swarm-hud #alerts .sf-alert:not(.sf-alert--floor.sf-alert--info) {
    top:calc(6px + var(--sf-safe-top,0px))!important;
  }
  /* The purse starts farther inboard than Menu. Leave the count beside
     its receipt and mirror the strip between the purse and the vitals. */
  ${FLIGHT} body.sf-swarm-hud #hud #toasts {
    left:calc(198px + var(--sf-safe-left,0px))!important;
    width:calc(100vw - 506px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important;
  }
  ${FLIGHT}[data-sf-mobile-lefty="1"] body.sf-swarm-hud #hud #toasts {
    left:auto!important; right:calc(198px + var(--sf-safe-right,0px))!important;
  }
  ${FLIGHT} body.sf-swarm-hud #toasts .sf-toast { justify-content:center; }
  ${FLIGHT} body.sf-swarm-hud #toasts .sf-toast__text { flex:0 1 auto; }
  /* The opening instruction mounts through the Stage's banner frame in production, so the
     card's own injected seat never applies and the frame stayed centred over the objective
     chip's TAP affordance — phone evidence 12-05, minutes 1.8-3.0 at 844x390. Seat the frame
     in the same column, under the warning line. */
  ${FLIGHT} .sf-stage__item[data-stage-item="sf-tutorial-flight-card"] {
    position:fixed!important; right:auto!important;
    left:calc(252px + var(--sf-safe-left,0px))!important;
    width:calc(100vw - 504px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important;
    max-width:none!important; box-sizing:border-box;
    top:calc(82px + var(--sf-safe-top,0px))!important; bottom:auto!important;
    transform:none!important;
  }
  ${FLIGHT} #sf-ml2 .ml2-preview,
  ${FLIGHT}[data-sf-mobile-lefty="1"] #sf-ml2 .ml2-preview {
    left:calc(252px + var(--sf-safe-left,0px))!important; right:auto!important;
    bottom:calc(12px + var(--sf-safe-bottom,0px))!important;
    max-width:calc(100vw - 504px - var(--sf-safe-left,0px) - var(--sf-safe-right,0px))!important;
  }
}
`;
