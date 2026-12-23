// Phone compositions of the existing ORRERY instruments. Desktop coordinates do not become
// smaller coordinates: choices and readings flow in order, with one scroll owner per screen.
import { ensureStyle } from '../kit/style.js';

const STYLE_ID = 'sf-orrery-mobile-screen-layouts';
/** Where this sheet lays the phone compositions (with the touch flag). A screen that builds a different DOM for its
 *  phone page (New Game's one-scroll page) asks this same media, so its DOM and this sheet always agree. */
export const PHONE_SHEET_MEDIA = '(max-width:960px), (max-height:540px) and (pointer:coarse)';
const P = 'html:root[data-sf-mobile="1"] body #screens#screens#screens > .screen';
const N = `${P}.orr-newgame`;
const S = `${P}.orr-settings`;
const B = `${P}.orr-station`;
const M = `${B} .sx-mkt.orr-market`;
const C = 'html:root[data-sf-mobile="1"] body #screens#screens#screens #sf-galaxymap';
const W = `${P} :is(.sx-sw)`;
const H = `${P}.orr-help`;
const V = `${P}.orr-saveload`;
const A = 'html:root[data-sf-mobile="1"] body #screens#screens#screens #sf-automation';
/** The title on a phone, on its side or held upright. No data-sf-mobile and no phone class in the selectors (see
 *  the block's note); pointer:coarse is the touch deck's own test, so a short or narrow desktop window, touch screen
 *  or not, keeps the desk doors. */
export const PHONE_TITLE_SIDEWAYS_MEDIA = '(orientation:landscape) and (max-height:600px) and (pointer:coarse)';
export const PHONE_TITLE_UPRIGHT_MEDIA = '(orientation:portrait) and (max-width:600px) and (pointer:coarse)';
export const PHONE_TITLE_MEDIA = `${PHONE_TITLE_SIDEWAYS_MEDIA}, ${PHONE_TITLE_UPRIGHT_MEDIA}`;
const TS = 'html:root body #screens#screens#screens > .screen.of-title.orr-title--doors[data-screen="mainMenu"]';
const TS_LIST = `${TS} .of-title-actions > ul.dp-lit:not(.of-title-aside)`;
const TS_DOOR = `${TS_LIST} > li.of-title-door > button.of-door`;
const TS_WORD = `${TS_LIST} > li:not(.of-title-door):not([hidden]) > button`;

export const MOBILE_SCREEN_CSS = `
@media ${PHONE_SHEET_MEDIA} {
  ${P} { --k-margin:14px; --k-gap:18px; --k-s:1; min-height:0 !important;
    height:100%; max-height:100dvh !important; scroll-padding:12px 0 90px; }
  ${P} *, ${A} * { box-sizing:border-box; }
  ${P} [hidden] { display:none !important; }
  ${P} :is(button, [role="button"], select, input) { min-height:44px !important; }
  ${P} :is(.k-title, .dp-frame__head) { min-width:0; }
  ${P} :is(.k-title > h1, .dp-title__name) { font-size:clamp(28px, 8vw, 42px) !important; }
  ${P} :is(.k-title > p, .dp-title__sub) { font-size:14px !important; line-height:1.4 !important; }

  ${N} { display:flex !important; flex-direction:column; gap:8px !important; overflow:hidden !important; padding-block:10px !important; }
  ${N} > .sf-ng-scroll { position:relative; display:grid; flex:1; min-height:0; overflow:auto; gap:8px;
    grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(250px,1fr) auto auto; }
  ${N} .sf-ng-scroll > * { position:relative !important; inset:auto !important; min-width:0; width:auto !important; margin:0 !important; }
  ${N} .sf-ng-header { grid-area:1/1; }
  ${N} .sf-ng-header .k-t-title { font-size:38px !important; line-height:1 !important; }
  ${N} :is(.sf-ng-pitch,.sf-ng-options-note,.orr-ng-hero-box,.orr-ng-caption > :nth-child(n+3),.orr-ng-pick > :first-child,.sf-ng-ships .k-word-sub) { display:none !important; }
  ${N} .sf-ng-body { grid-area:4/1; height:auto !important; overflow:visible !important; }
  ${N} .sf-ng-options__sum { min-height:44px; }
  ${N} .k-stage { grid-area:2/1; display:flex !important; flex-direction:column; min-height:0 !important; height:auto !important; padding:0 !important; }
  ${N} .k-stage::before { display:none !important; }
  ${N} .orr-ng-caption { position:absolute !important; inset:0 0 auto !important; z-index:2; width:100% !important; max-width:100% !important; padding:0 !important; }
  ${N} .sf-slot-card-title { font-size:36px !important; line-height:1 !important; }
  ${N} .orr-ng-caption > p { font-size:15px !important; line-height:1.3 !important; margin:0 !important; text-shadow:0 1px 4px #000; }
  ${N} .k-stage > .k-stage__poster { position:absolute !important; inset:88px 0 0 !important; width:100% !important;
    height:calc(100% - 88px) !important; min-height:0; filter:drop-shadow(0 8px 5px #0009) !important; transform:translateY(-8%) !important; opacity:1 !important; object-fit:contain; }
  ${N} .orr-ng-pick { grid-area:3/1; display:block !important; height:auto !important; pointer-events:auto !important; }
  ${N} .sf-ng-ships { width:100% !important; display:flex !important; gap:6px !important; padding:0 !important; }
  ${N} .sf-ng-ships li { flex:1; min-width:0; width:100% !important; }
  ${N} .sf-ng-ships .k-word { width:100% !important; max-width:none !important; display:flex !important; flex-direction:column; align-items:center; padding:4px !important;
    font-size:16px !important; background:rgb(5 8 10 / .84) !important; color:var(--dp-bone) !important; }
  ${N} .sf-ng-ships .k-word::before { content:""; display:block; position:static !important; width:84px; height:50px;
    background:var(--ship) center / 115% auto no-repeat !important; opacity:1 !important; }
  ${N} .sf-ng-ships .k-word[aria-pressed=true] { background:var(--dp-hand) !important; color:#100d08 !important; }
  ${N} > .sf-ng-footer { width:100% !important; position:relative !important; inset:auto !important; flex:none; display:flex !important; justify-content:space-between; padding:0 !important; }
  ${N} .sf-ng-difficulty-choices { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:6px !important; }
  ${N} .sf-ng-difficulty-choices > li { grid-column:auto !important; grid-row:auto !important; width:auto !important; }
  ${N} .sf-ng-difficulty-choices .k-word { width:100%; font-size:13px !important; padding:4px 0 !important; white-space:normal; }
  @media (orientation:landscape) {
    ${N} > .sf-ng-scroll { grid-template-columns:36% 1fr; grid-template-rows:auto 1fr auto; gap:10px 20px; }
    ${N} .k-stage { grid-area:1/2/4; }
    ${N} .orr-ng-pick { grid-area:2/1; align-self:center; }
    ${N} .sf-ng-body { grid-area:3/1; }
    ${N} .sf-ng-ships { flex-direction:column; }
    ${N} .sf-ng-ships .k-word { flex-direction:row; gap:14px; justify-content:flex-start !important; padding-inline:12px !important; }
    ${N} .sf-ng-scroll:has(.sf-ng-options[open]) > :is(.sf-ng-header,.orr-ng-pick) { display:none !important; }
    ${N} .sf-ng-body:has(.sf-ng-options[open]) { grid-area:1/1/4; min-height:0; overflow:auto !important; align-self:stretch !important; }
    ${N} .sf-ng-options[open] { width:100%; background:#090e12; }
    ${N} .sf-ng-options .orr-ng-label { font-size:14px !important; line-height:1.3 !important; }
  }

  /* The navigation bar has its own space. It stays reachable while scrolling
     long settings pages, including when the phone turns sideways. */
  ${S} { display:flex !important; flex-direction:column; gap:10px !important; overflow-y:auto !important;
    scroll-padding:12px 0 64px; padding:12px 16px 0 !important; }
  ${S} > .k-title { padding:0 !important; min-height:32px !important; }
  ${S} > .k-title h1 { font-size:clamp(26px, 7vh, 38px) !important; }
  ${S} > :is(.k-title, .k-hang, #sf-settings-pane, .orr-set-preview, .k-foot) { flex:none; width:100% !important; min-width:0 !important; }
  ${S} .sf-tabbar { flex-direction:row !important; flex-wrap:wrap !important; width:100% !important; gap:0 8px !important;
    overflow:visible !important; background:none !important; padding:0 0 6px !important; }
  ${S} .sf-tabbar > li { width:auto !important; flex:0 0 auto; }
  ${S} .sf-tabbar > li::before { display:none !important; }
  ${S} .sf-tabbar .sf-tab { width:auto !important; min-height:44px !important; padding:8px 12px !important;
    letter-spacing:.12em !important; }
  ${S} .sf-tabbar .sf-tab::before, ${S} .sf-tabbar .sf-tab::after { display:none !important; }
  ${S} .sf-tabbar .sf-tab[aria-selected="true"] { color:var(--menu-ink) !important; }
  ${S} #sf-settings-pane { max-height:none !important; overflow:visible !important; padding:0 !important;
    -webkit-mask-image:none !important; mask-image:none !important; --orr-scale-w:min(60vw,240px); }
  ${S} #sf-settings-pane .k-row { grid-template-columns:minmax(0,1fr) !important; padding:10px 0 10px 22px !important; row-gap:8px !important; scroll-snap-align:start; }
  ${S} #sf-settings-pane .k-row > * { grid-column:1 !important; grid-row:auto !important; min-width:0; max-width:100%; }
  ${S} #sf-settings-pane .k-row > :is(label, span.k-t-body) { font-size:15px !important; line-height:1.35 !important; letter-spacing:.09em !important; }
  ${S} #sf-settings-pane .k-row > .k-words--row { width:100%; max-width:100%; flex-wrap:wrap !important; }
  ${S} #sf-settings-pane .k-row > div.k-words--row { grid-template-columns:minmax(0,1fr) 54px !important; gap:10px !important; }
  ${S} #sf-settings-pane .k-row .k-range { width:100% !important; min-width:0 !important; }
  ${S} > .orr-set-preview { display:grid !important; position:relative !important; inset:auto !important;
    min-height:360px !important; height:360px !important; grid-template-rows:auto minmax(220px,1fr) !important; order:4; }
  /* the 360px card has two rows: its "Live keys / Live HUD" foot fell out under the card onto BACK */
  ${S} > .orr-set-preview > .orr-set-foot { display:none !important; }
  /* Audio has nothing to preview: the same hide settingsLayouts makes, at this sheet's own specificity, after the rule above */
  ${S}[data-tab="audio"] > .orr-set-preview { display:none !important; }
  ${S} > .k-foot { order:5; position:sticky !important; bottom:0; z-index:5; margin-top:auto !important;
    padding:4px 0 max(4px, env(safe-area-inset-bottom)) !important; background:#080c10; display:flex !important; }
  ${S} > .k-foot :is(.sf-back,.sf-settings-next:not([hidden])) { min-height:44px !important; pointer-events:auto !important; }
  ${S} > .k-foot .sf-back::after { display:none !important; }
  @media (min-width:600px) {
    ${S} #sf-settings-pane .k-row:is([data-orr-kind="slider"], [data-orr-kind="choice"]) {
      display:grid !important; grid-template-columns:minmax(160px,.8fr) minmax(0,1.4fr) !important; padding:5px 6px !important; }
    ${S} #sf-settings-pane .k-row:is([data-orr-kind="slider"], [data-orr-kind="choice"]) > .k-words--row { grid-column:2 !important; }
  }

  /* Short landscape phone: Back/Close is pinned in the header (sticky, top right, 44px) so a long list
     can never scroll the escape off the glass; the title keeps the left and the content scrolls under. */
  @media (orientation:landscape) and (max-height:520px) {
    ${H} > .k-foot.orr-help__foot { order:-1 !important; position:sticky !important; top:0 !important;
      align-self:flex-end !important; width:auto !important; flex:none !important; z-index:20 !important;
      margin:0 0 -56px auto !important; padding:0 !important; background:transparent !important;
      display:flex !important; justify-content:flex-end !important; pointer-events:none !important; }
    ${H} > .k-foot.orr-help__foot :is(.k-word, .sf-back) { min-height:44px !important; min-width:88px !important; pointer-events:auto !important;
      background:rgb(5 7 10 / .92) !important; border-radius:2px !important; }
    ${H} > .k-foot.orr-help__foot .dp-kbd { display:none !important; }
  }

  /* Berth phone: identity, a swipeable tape, one row of vitals and the next step stay on glass; the tab body
     is the one scroll; the destinations sit above Undock. */
  ${B} { display:flex !important; flex-direction:column; gap:8px !important; overflow:hidden !important;
    height:100% !important; max-height:100dvh !important; }
  ${B} header.sxb-berth { position:relative !important; display:grid !important; grid-template-columns:minmax(0,1fr) 44px !important;
    grid-template-areas:"title title" "tape find" "crown crown" "hand hand" "signs signs" !important; column-gap:6px !important; row-gap:6px !important;
    align-items:center !important; padding:0 !important; min-width:0 !important; flex:0 0 auto !important; max-height:none; }
  ${B} header.sxb-berth > .so-station-mark { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; opacity:0 !important; }
  ${B} .so-station-title { grid-area:title; width:100% !important; max-width:100% !important; min-width:0 !important; }
  ${B} .so-station-title > :is(.sxb-berth__ident, .sxb-berth__name) { padding-right:104px !important; }
  ${B} .sxb-berth__ident { white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; }
  ${B} .sxb-berth__name, ${B} .sxb-berth__name.k-t-hero, ${B} .sxb-berth__name.k-t-title,
  ${B} .sxb-berth__name.fh-hero, ${B} .sxb-berth__name.fh-title {
    font-size:clamp(22px, 6.6vw, 28px) !important; line-height:1.05 !important; }
  /* The purse rides the title band's right end. */
  ${B} .sxb-purse { position:absolute !important; grid-area:auto !important; top:0 !important; right:0 !important; left:auto !important; bottom:auto !important; width:100px !important; margin:0 !important; display:flex !important;
    flex-direction:column !important; align-items:flex-end !important; gap:3px !important; text-align:right; }
  ${B} .sxb-purse__label { font-size:12px !important; letter-spacing:.16em !important; line-height:14px !important; margin:0 !important; }
  ${B} .sxb-purse__value { font-size:24px !important; line-height:1.05 !important; }
  /* Find a service: no Ctrl K on glass, so the palette keeps a 44px icon key beside the tape. */
  ${B} .so-command-trigger { grid-area:find; justify-self:end; align-self:center; position:relative !important;
    display:inline-flex !important; align-items:center !important; justify-content:center !important;
    width:44px !important; height:44px !important; min-width:44px !important; min-height:44px !important; padding:0 !important; margin:0 !important;
    border-radius:50% !important; color:rgb(236 230 216 / .82) !important;
    background:radial-gradient(circle, rgb(7 8 10 / .55) 0 14.5px, rgb(236 230 216 / .34) 15px 16px, rgb(236 230 216 / 0) 16.5px) !important; }
  ${B} .so-command-trigger > .so-icon { display:block !important; width:16px !important; height:16px !important; }
  ${B} .so-command-trigger > span { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important;
    clip:rect(0 0 0 0) !important; white-space:nowrap !important; }
  ${B} .so-command-trigger > .dp-kbd { display:none !important; }
  ${B} .so-command-trigger:is(:hover, :focus-visible) { color:var(--dp-hand, #f2b950) !important; }
  /* The tape: mechanic, station event and story ledger as two-line cards; swipe for the next one. */
  ${B} .sxb-tape { grid-area:tape; max-width:100% !important; min-width:0 !important; margin:0 !important; padding:0 !important;
    display:flex !important; flex-wrap:nowrap !important; gap:12px !important; align-items:flex-start !important;
    overflow-x:auto !important; overflow-y:hidden !important; scroll-snap-type:x mandatory; overscroll-behavior-x:contain;
    scrollbar-width:none; -webkit-overflow-scrolling:touch; }
  ${B} .sxb-tape::-webkit-scrollbar { display:none; }
  ${B} .sxb-tape > .sxb-event:not([hidden]) { display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2;
    flex:0 0 100% !important; min-width:0 !important; max-width:100% !important; max-height:30px; overflow:hidden !important;
    scroll-snap-align:start; margin:0 !important; padding:0 !important; background:none !important; border:0 !important;
    box-shadow:none !important; font-size:12px !important; line-height:15px !important; white-space:normal !important; }
  ${B} .sxb-tape:has(> .sxb-event:not([hidden]) ~ .sxb-event:not([hidden])) > .sxb-event:not([hidden]) { flex-basis:86% !important; }
  /* The arrival ticker line rides in the tape too once a re-render writes it (seen after Bar on a short phone):
     as a bare flex item it shrank to a word per line, ~400px tall and off to the right, and the tape grew with
     it until the tab row and Undock fell below the screen. It takes the same two-line card as its neighbours. */
  ${B} .sxb-tape > .sxb-berth__news:not([hidden]) { display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2;
    flex:0 0 86% !important; min-width:0 !important; max-width:100% !important; max-height:30px; overflow:hidden !important;
    scroll-snap-align:start; margin:0 !important; padding:0 0 0 12px !important; border-left:1px solid rgb(236 230 216 / .22) !important;
    font-size:12px !important; line-height:15px !important; white-space:normal !important; }
  ${B} .sxb-tape:has(> .sxb-berth__news:not([hidden])) > .sxb-event:not([hidden]) { flex-basis:86% !important; }
  /* The hull reading leads (a re-render keeps the strip on it); event and ledger peek in from the right. */
  ${B} .sxb-tape > .sxb-berth__mechanic { order:-1; }
  ${B} .sxb-tape:has(> .sxb-berth__mechanic:not([hidden])) > .sxb-event:not(.sxb-berth__mechanic):not([hidden]),
  ${B} .sxb-tape > .sxb-event:not(.sxb-berth__mechanic):not([hidden]) ~ .sxb-berth__ledger:not([hidden]) { padding-left:12px !important;
    border-left:1px solid rgb(236 230 216 / .22) !important; }
  ${B} .sxb-tape .sxb-event > * { display:inline !important; position:static !important; margin:0 6px 0 0 !important; padding:0 !important; }
  ${B} .sxb-tape :is(.sxb-event__badge, .sxb-event__title) { font-size:12px !important; letter-spacing:.14em !important; white-space:nowrap !important; }
  ${B} .sxb-tape .sxb-event__body { font-size:12px !important; line-height:15px !important; opacity:.74; white-space:normal !important;
    overflow:visible !important; text-overflow:clip !important; max-width:none !important; }
  /* The hull reading is the mechanic's whole sentence (a scar, a carried-over hull, a ledger recap can run
     three or four lines at 360-390 wide): it reads whole at 12px instead of clipping at the two-line clamp.
     The station event and ledger cards beside it keep their two-line swipe strip. */
  ${B} .sxb-tape > .sxb-berth__mechanic:not([hidden]) { -webkit-line-clamp:none; max-height:none; }
  /* Bay screen and station wire: one swipeable strip under the next step, like the tape, instead of two
     full-width cards (~170px at 390x844). The second sign peeks in from the right. A sign wraps whole: the
     two-line clamp cut "The lamplighters finished their w…" (bench 2026-11-14). */
  ${B} .sxb-signs { grid-area:signs; display:flex !important; flex-wrap:nowrap !important; gap:12px !important; min-width:0 !important;
    max-width:100% !important; margin:0 !important; padding:6px 0 0 !important; border-top:1px solid rgb(236 230 216 / .14) !important;
    overflow-x:auto !important; overflow-y:hidden !important; scroll-snap-type:x mandatory; overscroll-behavior-x:contain; scrollbar-width:none; }
  ${B} .sxb-signs::-webkit-scrollbar { display:none; }
  ${B} .sxb-signs:not(:has(> .sx-adboard:not([hidden]))) { display:none !important; }
  ${B} .sxb-signs > .sx-adboard:not([hidden]) { display:block !important;
    flex:0 0 100% !important; min-width:0 !important; max-width:100% !important; max-height:none; overflow:visible !important; overflow-wrap:anywhere;
    scroll-snap-align:start; margin:0 !important; padding:0 !important; background:none !important; border:0 !important;
    box-shadow:none !important; font-size:12px !important; line-height:15px !important; color:rgb(236 230 216 / .86) !important; }
  ${B} .sxb-signs:has(> .sx-adboard:not([hidden]) ~ .sx-adboard:not([hidden])) > .sx-adboard:not([hidden]) { flex-basis:86% !important; }
  ${B} .sxb-signs > .sx-adboard:not([hidden]) ~ .sx-adboard:not([hidden]) { padding-left:12px !important; border-left:1px solid rgb(236 230 216 / .22) !important; }
  ${B} .sxb-signs .sx-adboard > * { display:inline !important; margin:0 !important; padding:0 !important; }
  ${B} .sxb-signs .sx-adboard__k { font-size:12px !important; letter-spacing:.14em !important; text-transform:uppercase; color:rgb(236 230 216 / .96) !important; }
  ${B} .sxb-signs .sx-adboard__sponsor { opacity:.74; }
  ${B} .sxb-signs .sx-adboard__text::before { content:" "; }
  /* The peeking sign was a hard cut ("STA / inspe" at 390-473 wide, "bell." once swiped) that read as clipped
     text. The cut edge fades over 40px instead, so the peek reads as more to swipe: the right edge at rest,
     the left edge once swiped to the end, each lifting as the strip scrolls so the sign in view reads whole. */
  ${B} .sxb-signs:has(> .sx-adboard:not([hidden]) ~ .sx-adboard:not([hidden])) {
    -webkit-mask-image:linear-gradient(to right, #000 calc(100% - 40px), transparent 100%);
    mask-image:linear-gradient(to right, #000 calc(100% - 40px), transparent 100%); }
  @supports (animation-timeline:scroll(self inline)) {
  ${B} .sxb-signs:has(> .sx-adboard:not([hidden]) ~ .sx-adboard:not([hidden])) {
    -webkit-mask-image:linear-gradient(to right, transparent 0, #000 var(--sxb-signs-fade-l), #000 calc(100% - var(--sxb-signs-fade)), transparent 100%);
    mask-image:linear-gradient(to right, transparent 0, #000 var(--sxb-signs-fade-l), #000 calc(100% - var(--sxb-signs-fade)), transparent 100%);
    animation:sxb-signs-fade linear both; animation-timeline:scroll(self inline); }
  }
  @keyframes sxb-signs-fade { 0% { --sxb-signs-fade-l:0px; --sxb-signs-fade:40px; } 20%, 80% { --sxb-signs-fade-l:40px; --sxb-signs-fade:40px; }
    100% { --sxb-signs-fade-l:40px; --sxb-signs-fade:0px; } }
  /* Next step: one line, after the vitals. */
  ${B} .sxb-handoff { grid-area:hand; max-width:100% !important; min-width:0 !important; margin:0 !important;
    padding:0 !important; gap:4px 12px !important; flex-wrap:nowrap !important; align-items:center !important; overflow:hidden !important; }
  ${B} .sxb-next { flex:1 1 auto !important; min-width:0 !important; flex-wrap:nowrap !important; gap:6px 8px !important;
    align-items:center !important; overflow:hidden !important; padding:0 !important; }
  ${B} .sxb-next__t { font-size:12px !important; letter-spacing:.12em !important; white-space:nowrap !important; flex:none !important; }
  ${B} .sxb-next__w { font-size:12px !important; line-height:1.25 !important; padding-left:0 !important;
    white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; min-width:0 !important; }
  ${B} .sxb-next__n { display:none !important; }
  ${B} .sxb-next__x { min-height:44px !important; height:44px !important; padding:0 0 0 8px !important; font-size:12px !important;
    letter-spacing:.12em !important; flex:none !important; }
  /* Crown: one row of small dials, every column on the 14px gutter; each service verb is a two-line key
     with a 44px hit box (the box reaches over the label above, never over another control). */
  ${B} .sxb-crown { grid-area:crown; position:static !important; width:100% !important; min-width:0 !important; max-width:100% !important;
    display:block !important; margin:0 0 10px !important; padding:0 !important; }
  ${B} .sxb-crown::before { display:none !important; }
  ${B} .sxb-vitals { display:grid !important; grid-auto-flow:column !important; grid-auto-columns:minmax(0,1fr) !important;
    grid-template-columns:none !important; gap:0 4px !important; justify-content:stretch !important; align-items:stretch !important;
    margin:0 !important; padding:0 !important; max-width:none !important; width:100% !important; }
  ${B} .sxb-vital { min-width:0 !important; width:auto !important; max-width:100%; align-items:center !important; justify-content:flex-start !important;
    grid-column:auto !important; grid-row:auto !important; }
  ${B} :is(.sxb-vital__track, .sxb-vital > .orr-vdial-bare, .orr-vdial) { width:60px !important; height:40px !important; }
  ${B} .sxb-vital__value { top:9px !important; }
  ${B} .sxb-vital__value .orr-vnum { font-size:13px !important; }
  ${B} .sxb-vital__value .orr-vden { font-size:12px !important; letter-spacing:.02em !important; }
  ${B} .sxb-vital__label { max-width:60px !important; min-height:28px !important; font-size:12px !important; letter-spacing:.08em !important; line-height:14px !important;
    white-space:normal !important; overflow-wrap:anywhere !important; text-align:center !important; }
  /* A word reading (LEDGER: CREDIT LINE OPEN) takes the dial's place, so its label lines up with the others. */
  ${B} .sxb-vital:has(.sxb-vital__value .orr-vnum.is-word) > .orr-vdial-bare { display:none !important; }
  ${B} .sxb-vital:has(.sxb-vital__value .orr-vnum.is-word) .sxb-vital__value { position:static !important; order:-1; height:40px !important;
    margin:0 !important; justify-content:center !important; }
  ${B} .sxb-vital__value .orr-vnum.is-word { font-size:12px !important; line-height:14px !important; letter-spacing:.06em !important;
    margin:0 !important; white-space:normal !important; overflow-wrap:anywhere !important; text-align:center !important; max-width:60px !important; }
  ${B} .sxb-vital__acts { margin-top:4px !important; gap:2px !important; display:flex !important; flex-direction:column !important;
    align-items:center !important; width:100% !important; }
  ${B} .sxb-vital [data-vital-act] { position:relative !important; display:flex !important; flex-direction:column !important; align-items:center !important;
    gap:0 !important; min-height:0 !important; min-width:0 !important; height:auto !important; width:100% !important; padding:2px 0 !important;
    font-size:12px !important; line-height:14px !important; letter-spacing:.06em !important; white-space:nowrap !important; }
  ${B} .sxb-vital [data-vital-act]::before { display:none !important; }
  ${B} .sxb-vital [data-vital-act] .orr-act__cost { font-size:12px !important; letter-spacing:.04em !important; }
  ${B} .sxb-vital [data-vital-act]::after { content:"" !important; display:block !important; position:absolute !important;
    left:-2px !important; right:-2px !important; top:-14px !important; bottom:-2px !important; width:auto !important; height:auto !important;
    background:none !important; border:0 !important; transform:none !important; }
  ${B} .sxb-vital [data-vital-act]:first-of-type:not(:last-of-type)::after { top:-16px !important; bottom:0 !important; }
  ${B} .sxb-vital [data-vital-act]:last-of-type:not(:first-of-type)::after { top:0 !important; bottom:-16px !important; }
  ${B} :is(.sxb-berth, .sxb-handoff, .sxb-mechanic, .sxb-next) { max-width:100% !important; min-width:0 !important; }
  /* Tab body owns the remaining glass; the inner body is the only scroll. */
  ${B} .dp-frame__body--station { flex:1 1 0 !important; min-height:0 !important; height:auto !important; max-height:none !important;
    display:flex !important; flex-direction:column !important; overflow:hidden !important; padding:0 !important; }
  ${B} .dp-frame__body--station > .sx-screen__body { flex:1 1 0 !important; min-height:0 !important; height:auto !important; max-height:none !important;
    overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; padding:0 !important; }
  ${B} :is(.sx-ind, .sx-ct, .sx-fac, .sx-bar, .sx-ledger, .sx-dossier) { display:flex !important;
    flex-direction:column; gap:14px !important; min-width:0 !important; height:auto !important; overflow:visible !important; }
  ${B} :is(.sx-ind, .sx-ct, .sx-fac, .sx-bar, .sx-ledger, .sx-dossier) > * { min-width:0 !important;
    max-width:100% !important; height:auto !important; max-height:none !important; flex:none; }
  ${B} .sx-fab-head { display:flex !important; flex-direction:column; gap:8px !important; }
  ${B} .sx-fab-head > * { position:relative !important; inset:auto !important; grid-area:auto !important; text-align:left !important; }
  ${B} .sx-fab-head__name { font-size:22px !important; }
  ${B} .sx-fab { display:flex !important; flex-direction:column; gap:12px !important; height:auto !important; }
  ${B} .sx-fab > * { position:relative !important; inset:auto !important; transform:none !important;
    grid-area:auto !important; width:100% !important; max-width:100% !important; min-width:0 !important; }
  ${B} .orr-chain__label { max-width:55%; white-space:normal !important; }
  ${B} .orr-chain__verb > * { max-width:100%; white-space:normal !important; overflow-wrap:anywhere;
    font-size:12px !important; letter-spacing:.08em !important; }
  /* Industry's blocked reason inherits a 320px nowrap seat from chainBeam. Keep its authored
     xProc anchor, center the compact label on that ring, and wrap within the chain rather than
     letting its first line collide with the input label or spill past the phone. */
  ${B} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) {
    width:min(320px, calc(100% - 40px)) !important; max-width:calc(100% - 40px) !important;
    transform:translateX(-50%) !important; white-space:normal !important; text-align:center !important;
    align-items:center !important;
  }
  ${B} .orr-ind-chain .orr-chain__label:has(> .orr-chain__reason) .orr-chain__verb {
    align-items:center !important; text-align:center !important; max-width:100% !important;
  }
  ${B} .orr-ind-chain .orr-chain__reason,
  ${B} .orr-ind-chain .orr-chain__reason.is-compact {
    /* Break an overlong token only when it cannot fit; normal phrases still wrap at spaces. */
    white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important;
    max-width:100% !important; font-size:18px !important; letter-spacing:.1em !important; line-height:1.15 !important;
    text-align:center !important;
  }
  /* The input-side Source action has a compact visual label, but keeps a glass-sized hit target. */
  ${B} .orr-ind-chain .orr-chain__label.is-left:has(.orr-chain__name) {
    width:min(78px, 22vw) !important; max-width:78px !important; white-space:normal !important;
  }
  ${B} .orr-ind-chain .orr-chain__label.is-left:has(.orr-chain__name) .orr-chain__name {
    font-size:12px !important; line-height:1.15 !important; white-space:normal !important; overflow-wrap:anywhere !important;
  }
  ${B} .orr-ind-chain .orr-chain__label.is-left:has(.orr-chain__name) .orr-chain__count {
    letter-spacing:.06em !important; font-size:12px !important; line-height:1.2 !important;
  }
  ${B} .orr-ind-chain .orr-chain__label.is-left:has(.orr-chain__name) .orr-chain__source {
    display:inline-flex !important; align-items:flex-start !important; text-align:left !important;
    box-sizing:border-box !important; width:100% !important; min-width:44px !important; min-height:44px !important;
    height:auto !important; padding:4px 0 !important; border:0 !important; border-radius:0 !important;
    background:transparent !important; background-image:none !important; font-size:12px !important;
    letter-spacing:.06em !important; line-height:1.2 !important; white-space:normal !important;
    overflow-wrap:anywhere !important; color:rgb(236 230 216 / .82) !important;
  }
  ${B} :is(.sx-fac__stage, .sx-bar__stage, .sx-ct__stage) { grid-template-columns:minmax(0,1fr) !important; }
  /* a sideways phone keeps the faction orbit beside its reading (the reading is placed in column 2), and the
     orbit's column is wide enough for its flank names: left the implicit leftover 277px, the ring's minimum
     radius pushed FULFILLMENT and VERGE-LAYERS 60px off the glass (bench 844x390); the standing ladder beside
     it draws its compact scale */
  @media (orientation:landscape) and (min-width:700px) {
    ${B} .sx-fac__stage { grid-template-columns:minmax(0, 460px) minmax(0, 1fr) !important; column-gap:12px !important; }
  }
  /* Contract dossier: a phone-sized title and reward, and ACCEPT docks on a full-width opaque band so the
     dossier scrolls under it instead of through it. Over 800px tall only:
     shorter phones already keep ACCEPT in flow with the compact title. */
  @media (min-height:801px) {
    ${B} .sx-dossier__title { font-size:24px !important; line-height:1.12 !important; margin:4px 0 6px !important; }
    ${B} .sx-dossier .k-hero--hero .k-hero__n { font-size:44px !important; }
    ${B} .sx-dossier > .sx-dossier__foot { align-self:stretch !important; margin:12px -16px 0 !important; padding:10px 16px 10px !important; width:auto !important; max-width:none !important;
      background:rgb(6 8 11) !important; border-top:1px solid rgb(236 230 216 / .12) !important;
      -webkit-mask-image:none !important; mask-image:none !important; }
  }
  ${B} .sx-dossier > .orr-ct-route { height:240px !important; }
  /* Ledger: the desktop right column is pinned beside the list; on a phone it follows the list in flow,
     so the tape, the reading and the purse each take the full width instead of laying over the rows.
     Each entry puts its cycle above the line, so the item and its figure get the whole row; the arrow-key hint
     has no keys to name on glass. */
  ${B} .sx-ledger .st-ledger-entry-body { grid-template-columns:minmax(0, 1fr) !important; grid-template-areas:"time" "line" "note" !important; row-gap:3px !important; }
  ${B} .sx-ledger .st-ledger-line .sx-ledger__item { min-width:0 !important; white-space:normal !important; overflow-wrap:anywhere !important;
    overflow:visible !important; text-overflow:clip !important; }
  ${B} .sx-ledger > .sx-ledger__right { position:relative !important; inset:auto !important; left:auto !important; width:100% !important;
    display:flex !important; flex-direction:column !important; gap:6px !important; overflow:visible !important; }
  ${B} .sx-ledger > .st-ledger { padding-bottom:0 !important; }
  ${B} .sx-ledger .sx-ledger__keys { display:none !important; }
  ${B} .sx-ledger__right > .orr-ledger-tape { height:196px !important; margin:0 !important; }
  ${B} .sx-ledger__right > .sx-ledger__row { display:flex !important; flex-direction:column !important; align-items:stretch !important; gap:12px !important; }
  ${B} .sx-ledger__row > .sx-ledger__read { width:100% !important; }
  ${B} .sx-ledger__read::before { inset:-12px -16px !important; }
  ${B} .sx-ledger__read-num { font-size:52px !important; }
  ${B} .sx-ledger__read-title { font-size:18px !important; }
  ${B} .sx-ledger__row > .orr-ledger-purse { align-self:center !important; width:240px !important; height:190px !important; margin:0 0 8px !important; }
  /* Destination foot stays on glass: the seven tabs on a 4-column grid, then Comms and Undock. */
  ${B} footer.sxb-ops { position:relative !important; bottom:auto !important; flex:0 0 auto !important;
    display:flex !important; flex-wrap:wrap !important; align-items:center !important; gap:2px 10px !important; margin:0 !important;
    padding:6px 0 calc(4px + env(safe-area-inset-bottom, 0px)) !important; height:auto !important;
    background:linear-gradient(180deg, rgb(5 7 10 / 0), rgb(5 7 10 / .92) 18%, rgb(5 7 10 / .98)) !important;
    border-top:1px solid rgb(236 230 216 / .14) !important; z-index:5; }
  ${B} .sxb-ops .of-facility-rail { order:1; max-width:100% !important; flex:1 1 100% !important; min-width:0 !important;
    width:100% !important; overflow:visible !important; height:auto !important; }
  ${B} .sxb-ops .of-facility-rail .sxb-ops__dock { display:block !important; width:100% !important; min-width:0 !important; max-width:100% !important; }
  ${B} .sxb-ops .of-facility-rail .sx-dock { width:100% !important; max-width:100% !important; position:relative !important; }
  ${B} .sxb-ops .sx-dock__group--nav, ${B} .sxb-ops .sx-dock > .sx-dock__group { display:grid !important;
    grid-template-columns:repeat(4, auto) !important; justify-content:space-between !important; gap:0 8px !important;
    padding:0 !important; margin:0 !important; max-width:100% !important; width:100% !important; }
  ${B} .sxb-ops .sx-dock__group > li { margin:0 !important; min-width:0 !important; }
  ${B} .sxb-ops .sx-tile { display:inline-flex !important; align-items:center !important; justify-content:flex-start !important;
    min-height:34px !important; padding:0 !important; gap:0 !important; }
  ${B} .sxb-ops .sx-tile__label { order:1; letter-spacing:0 !important; font-size:12px !important; }
  /* At phone portrait widths the word owns the narrow column; the glyph is decorative. */
  @media (min-height:561px) and (max-width:430px) {
    ${B} .sxb-ops .sx-tile .dust-tab-glyph { display:none !important; }
  }
  /* A count is a badge on its own tab: a small pill after the word, never a loose numeral before it. */
  ${B} .sxb-ops .sx-tile__badge:not([hidden]) { order:2; display:inline-flex !important; align-items:center !important; justify-content:center !important;
    min-width:15px !important; height:15px !important; margin:0 0 0 4px !important; padding:0 4px !important; border-radius:2px !important;
    background:var(--dp-hand, #f2b950) !important; color:#1c1406 !important; font-size:12px !important; font-weight:750 !important;
    letter-spacing:0 !important; line-height:15px !important; transform:translateY(-5px); }
  ${B} .sxb-ops .orr-stationrow__rule { display:none !important; }
  /* The rail's help lines (desktop shows them under each name or as a hover caption) have no hover on glass and took
     ~280px from the Market at 390x844; each name's aria-label still speaks its line. */
  ${B} .sxb-ops .sx-tile__gloss { display:none !important; }
  ${B} .sxb-ops .sx-comms { order:2; margin:0 !important; }
  ${B} .sxb-ops .sxb-launch-seat { order:3; margin:0 0 0 auto !important; }
  ${B} .sxb-launch { gap:8px !important; padding:4px 12px 4px !important; min-height:44px !important; }
  ${B} .sxb-launch__label { font-size:15px !important; letter-spacing:.08em !important; }
  /* A phone held upright: the crown shares its width by what each column holds, so MUNITIONS stays one word
     and CREDIT LINE OPEN takes two lines, not three; the next step's hint drops under its title at full width
     instead of an ellipsis; the tab words close up so SHIPWORKS and INDUSTRY keep a gap and the MISSIONS badge stays on glass. */
  @media (min-height:561px) {
    ${B} .sxb-vitals { display:flex !important; justify-content:space-between !important; gap:0 6px !important; }
    ${B} .sxb-vital { flex:1 1 0 !important; }
    ${B} .sxb-vital:has(.sxb-vital__value .orr-vnum.is-word) { flex-grow:1.5 !important; }
    ${B} .sxb-vital__value .orr-vnum.is-word { max-width:none !important; overflow-wrap:normal !important; }
    ${B} .sxb-vital__label { max-width:none !important; white-space:nowrap !important; overflow-wrap:normal !important; letter-spacing:.04em !important; }
    ${B} .sxb-next { flex-wrap:wrap !important; row-gap:2px !important; }
    ${B} .sxb-next__w { flex:1 1 100% !important; padding-left:14px !important; white-space:normal !important;
      display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; text-overflow:clip !important; }
    ${B} .sxb-ops .sx-dock__group--nav, ${B} .sxb-ops .sx-dock > .sx-dock__group { gap:0 12px !important; }
    ${B} .sxb-ops .sx-tile__label { letter-spacing:0 !important; }
    /* Each dial column is ~66px wide here, so the dial grows to fill it and its reading drops a line: at 60x40
       the "/ 100" and "/ 40 u" lines ran into the ends of the arc. The crown gives back its bottom margin so the
       Market trade keeps its keys above the foot at 360x780. */
    ${B} :is(.sxb-vital__track, .sxb-vital > .orr-vdial-bare, .orr-vdial) { width:66px !important; height:54px !important; }
    ${B} .sxb-vital__value { top:15px !important; }
    ${B} .sxb-crown { margin-bottom:0 !important; }
    ${B} .sxb-vital__value .orr-vden { letter-spacing:0 !important; }
    ${B} .sxb-vital:has(.sxb-vital__value .orr-vnum.is-word) .sxb-vital__value { height:54px !important; }
  }
  /* …and a phone under 390 wide (360–389: 360, 375, 384 Android) closes the tab words and the crown labels once
     more for the same four columns; at 376–389 the wider spacing left SHIPWORKS and INDUSTRY ~3px apart and the
     MISSIONS badge cut by the foot's edge. */
  @media (min-height:561px) and (max-width:389px) {
    ${B} .sxb-ops .sx-dock__group--nav, ${B} .sxb-ops .sx-dock > .sx-dock__group { gap:0 6px !important; }
    ${B} .sxb-ops .sx-tile__label { letter-spacing:0 !important; }
    ${B} .sxb-vital__label { letter-spacing:.02em !important; }
    /* The tape's title tracks tighter so the hull reading ends on its second line instead of "close…". */
    ${B} .sxb-tape :is(.sxb-event__badge, .sxb-event__title) { letter-spacing:.06em !important; }
    ${B} .sxb-tape .sxb-event > * { margin-right:4px !important; }
  }
  /* A phone on its side has ~390px. The berth is a column of three rows: the head, the tab body and the
     destination foot. The tab body is the one scroll and it ends at the foot's top edge, so nothing a row
     shows is ever drawn under the foot, at rest or at the end of the scroll. */
  @media (max-height:560px) {
    ${B} { overflow:hidden !important; padding-bottom:0 !important; scroll-padding-bottom:0 !important; }
    ${B} header.sxb-berth { flex:0 0 auto !important; }
    /* the head is one line on a phone on its side: place and tab left, purse and vitals right */
    ${B} header.sxb-berth > .sx-dh { padding-block:6px !important; align-items:center !important; }
    ${B} .sx-dh__where { flex-direction:row !important; align-items:baseline !important; gap:0 10px !important; }
    ${B} .sx-dh__purse { flex-direction:row !important; align-items:baseline !important; gap:0 16px !important; margin-left:auto; }
    ${B} .dp-frame__body--station { flex:1 1 0 !important; min-height:0 !important; display:flex !important; flex-direction:column !important; overflow:hidden !important; }
    /* the tab panel itself is the scroll region (it is the tabbable one), so a focus stop is never taller than its frame */
    ${B} .dp-frame__body--station > .sx-screen__body { flex:1 1 0 !important; min-height:0 !important; overflow-x:hidden !important; overflow-y:auto !important;
      overscroll-behavior:contain; scroll-padding-block:12px; scroll-behavior:auto; }
    /* the foot is a row of its own now, so a focused row only needs its own 12px of air from the body's edge
       (scroll-padding-block above): the nearest edge, never centred, and instant. */
    /* each dial column is ~125-160px here, so a crown label stands whole: MUNITIONS broke its last letter at the 60px dial cap */
    ${B} .sxb-vital__label { max-width:none !important; white-space:nowrap !important; overflow-wrap:normal !important; }
    /* one row, not two: the tabs take what Comms and Undock leave and slide sideways if a narrow phone runs out */
    ${B} footer.sxb-ops { position:relative !important; bottom:auto !important; flex:0 0 auto !important; background:rgb(5 7 10) !important; flex-wrap:nowrap !important;
      gap:0 12px !important; padding:3px 0 calc(3px + env(safe-area-inset-bottom, 0px)) !important; }
    ${B} .sxb-ops .of-facility-rail { flex:1 1 0 !important; width:auto !important; overflow-x:auto !important; overflow-y:hidden !important;
      overscroll-behavior-x:contain; scrollbar-width:none; }
    ${B} .sxb-ops .of-facility-rail::-webkit-scrollbar { display:none; }
    ${B} .sxb-ops .of-facility-rail .sxb-ops__dock, ${B} .sxb-ops .of-facility-rail .sx-dock { width:max-content !important; min-width:100% !important; max-width:none !important; }
    ${B} .sxb-ops .sx-dock__group--nav, ${B} .sxb-ops .sx-dock > .sx-dock__group { grid-template-columns:repeat(7, auto) !important;
      /* Close the six gaps so Ledger clears Comms at 844px with the readable 12px labels. */
      width:max-content !important; min-width:100% !important; max-width:none !important; gap:0 4px !important; }
    ${B} .sxb-ops .sx-tile__label { letter-spacing:.07em !important; }
    ${B} .sxb-ops .sx-tile { min-height:44px !important; }
    ${B} .sxb-ops :is(.sx-comms, .sxb-launch-seat) { flex:none !important; }
    @media (max-width:800px) {
      ${B} .sxb-ops .of-facility-rail { -webkit-mask-image:linear-gradient(90deg, #000 calc(100% - 28px), transparent);
        mask-image:linear-gradient(90deg, #000 calc(100% - 28px), transparent); }
    }
  }
  /* Bar on a short upright phone (561-700 tall, e.g. 375x667): the berth head left the contact list a ~128px
     window, so two of five contacts showed above the tab row. Here the berth scrolls as one page under a pinned
     destination foot, as it does on a phone on its side, and the contacts run on below the head. */
  @media (min-height:561px) and (max-height:700px) {
    ${B}:has(#sx-panel > .sx-bar) { overflow-x:hidden !important; overflow-y:auto !important; overscroll-behavior:contain;
      padding-bottom:0 !important; scroll-padding-bottom:132px !important; }
    ${B}:has(#sx-panel > .sx-bar) :is(.dp-frame__body--station, .dp-frame__body--station > .sx-screen__body) { flex:none !important; overflow:visible !important; }
    ${B}:has(#sx-panel > .sx-bar) footer.sxb-ops { position:sticky !important; bottom:0 !important; background:rgb(5 7 10) !important; }
  }
  /* Market on a phone: the commodity, then the trade (dial, total, Buy/Sell), then the adventure decision, then
     the trace and its words, then the register. One column in normal flow: nothing is drawn over anything. */
  ${M} { display:flex !important; flex-direction:column !important; gap:18px !important; height:auto !important; min-height:0 !important;
    overflow:visible !important; padding:6px 16px 18px !important; grid-template-columns:none !important; }
  /* (the panel is a lit card: its words keep a 16px inset instead of sitting on the card's edge) */
  ${M} > * { flex:0 0 auto !important; position:relative !important; inset:auto !important; width:100% !important; max-width:100% !important;
    min-width:0 !important; height:auto !important; max-height:none !important; overflow:visible !important; margin:0 !important;
    -webkit-mask-image:none !important; mask-image:none !important; grid-area:auto !important; }
  ${M} > .sx-mkt__stage { order:1; }
  ${M} > .sx-mkt__list { order:2; padding:0 !important; }
  ${M} .sx-mkt__stage { display:grid !important; grid-template-columns:minmax(0,1fr) auto !important; grid-template-rows:none !important;
    grid-auto-rows:auto !important; column-gap:12px !important; row-gap:10px !important; align-items:start !important; padding:0 !important; }
  ${M} :is(.sx-mkt__analysis, .sx-mkt__quote) { display:contents !important; }
  ${M} .sx-mkt__stage > :is(.sx-mkt__console, .sx-mkt__decision),
  ${M} .sx-mkt__analysis > :is(.so-route-disclosure, .sx-adboard),
  ${M} .sx-mkt__quote > :is(.sx-mkt-cause, .sx-mkt-instrument, .sx-mkt-chart-key, .orr-mkt-subkey, .orr-mkt-tape, .sx-mkt-drivers, .sx-mkt-chain, .sx-mkt-readouts, .sx-mkt-sale, .sx-mkt-disposition) {
    grid-column:1 / -1 !important; position:relative !important; inset:auto !important; width:100% !important; max-width:100% !important;
    min-width:0 !important; height:auto !important; max-height:none !important; margin:0 !important; transform:none !important;
    -webkit-mask-image:none !important; mask-image:none !important; }
  ${M} .sx-mkt__quote > .sx-mkt-cat-inline { grid-column:1 !important; grid-row:1 !important; margin:0 !important; }
  ${M} .sx-mkt__quote > .sx-mkt-title { grid-column:1 !important; grid-row:2 !important; margin:0 !important; width:auto !important;
    font-size:26px !important; line-height:1.05 !important; }
  ${M} .sx-mkt__quote > .sx-mkt__hero { grid-column:2 !important; grid-row:1 / span 2 !important; align-self:end !important; position:relative !important;
    inset:auto !important; transform:none !important; margin:0 !important; padding:0 !important; text-align:right; }
  ${M} .sx-mkt__hero .k-hero__n { font-size:34px !important; line-height:1 !important; }
  /* The commodity's picture stands beside its name, as on the desktop sheet. Unplaced, it fell below the
     facts as a 74px rock alone in a full-width empty card. */
  ${M} .sx-mkt__stage:has(.sx-mkt__specimen) { grid-template-columns:56px minmax(0,1fr) auto !important; }
  ${M} .sx-mkt__stage:has(.sx-mkt__specimen) > *, ${M} .sx-mkt__stage:has(.sx-mkt__specimen) :is(.sx-mkt__analysis, .sx-mkt__quote) > * { grid-column:1 / -1 !important; }
  ${M} .sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > .sx-mkt__specimen { grid-column:1 !important; grid-row:1 / span 2 !important; align-self:center !important;
    width:56px !important; height:56px !important; padding:0 !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${M} .sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__specimen .sf-thumb { width:56px !important; height:56px !important; }
  ${M} .sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > :is(.sx-mkt-cat-inline, .sx-mkt-title) { grid-column:2 !important; }
  ${M} .sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > .sx-mkt__hero { grid-column:3 !important; }
  /* the trade's total says what one unit costs; the hero keeps the numeral */
  ${M} .sx-mkt__hero .k-hero__w { display:none !important; }
  ${M} .sx-mkt__quote > .sx-mkt-disposition { grid-row:3 !important; }
  ${M} .sx-mkt__stage > .sx-mkt__console { grid-row:4 !important; }
  ${M} .sx-mkt__stage > .sx-mkt__decision { grid-row:5 !important; }
  ${M} .sx-mkt__decision:empty { display:none !important; }
  /* The trade: a 128px dial left; total, Buy/Sell and the quote breakdown right. */
  ${M} .sx-mkt__console, ${M} .sx-mkt__trade { display:block !important; padding:0 !important; min-height:0 !important; overflow:visible !important; }
  ${M} .sx-trade { display:grid !important; grid-template-columns:128px minmax(0,1fr) !important; grid-template-rows:auto auto auto auto !important;
    grid-template-areas:"dial total" "dial verb" "dial note" "dial breakdown" !important; column-gap:16px !important; row-gap:6px !important;
    align-items:center !important; align-content:center !important; justify-items:start !important; width:100% !important; }
  ${M} .sx-trade > .sx-qty { grid-area:dial; width:128px !important; height:154px !important; position:relative !important; }
  ${M} .sx-qty .orr-qdial { left:8px !important; top:0 !important; width:112px !important; height:112px !important; }
  /* the arc's end numbers sit 7 units lower: at the low end the knob sat on the "0" */
  ${M} .orr-qdial__end { font-size:16.1px; transform:translateY(7px); }
  /* The word sits under the number, where the ring is widest; above it, QUANTITY ran into the arc on both sides. */
  ${M} .sx-qty .sx-qty__k { left:8px !important; width:112px !important; top:62px !important; font-size:12px !important; letter-spacing:.03em !important; }
  /* the number's box sits inside the ring's ticks: at 80px wide it ran over them on both sides */
  ${M} .sx-qty .sx-qty__in { left:34px !important; width:60px !important; top:14px !important; height:44px !important; min-height:44px !important;
    font-size:28px !important; line-height:44px !important; }
  ${M} .sx-qty .sx-qty__words { top:110px !important; left:0 !important; right:0 !important; justify-content:space-between !important; }
  ${M} .sx-qty :is(.sx-qty__b, .sx-qty__max) { font-size:12px !important; letter-spacing:.08em !important; min-height:44px !important; padding:0 !important; min-width:44px !important;
    display:inline-flex !important; align-items:center !important; justify-content:center !important; text-align:center !important; }
  /* Fewer / More read as − / + keys (their words stay the accessible name) */
  ${M} .sx-qty .sx-qty__b { font-size:0 !important; letter-spacing:0 !important; }
  ${M} .sx-qty .sx-qty__b[data-q="-1"]::before, ${M} .sx-qty .sx-qty__b[data-q="1"]::after { font-size:18px !important; line-height:1 !important; }
  ${M} .sx-qty .sx-qty__b[data-q="-1"]::before { content:"\u2212" !important; }
  ${M} .sx-qty .sx-qty__b[data-q="1"]::after { content:"+" !important; }
  ${M} .sx-qty .sx-qty__words li:has(.sx-qty__max) { order:1; }
  ${M} .sx-qty .sx-qty__words li:has([data-q="1"]) { order:2; }
  ${M} .so-trade-total { grid-area:total; display:flex !important; flex-direction:column !important; gap:3px !important; }
  ${M} .so-trade-total > span { display:block !important; font-size:12px !important; letter-spacing:.18em !important; }
  ${M} .so-trade-total > strong { font-size:26px !important; white-space:nowrap !important; }
  ${M} .orr-mkt-holdarc { display:none !important; }
  ${M} .sx-trade__note { grid-area:note; text-align:left !important; font-size:12px !important; line-height:1.35 !important; }
  ${M} .sx-trade__words { grid-area:verb; display:flex !important; flex-wrap:nowrap !important; align-items:center !important;
    justify-content:flex-start !important; gap:16px !important; margin:2px 0 0 !important; width:auto !important; }
  ${M} .sx-trade__go.orr-lampkey { min-height:44px !important; font-size:14px !important; padding:0 20px 0 14px !important; white-space:nowrap !important; }
  /* the other verb is a key too: at 12px with a 2px pad "Sell ›" sat on its own frame */
  ${M} .sx-trade__go:not([data-go]) { min-height:44px !important; font-size:14px !important; letter-spacing:.04em !important; padding:0 12px !important; }
  ${M} .so-trade-breakdown { grid-area:breakdown; display:block !important; justify-self:stretch !important; text-align:left !important; }
  ${M} .so-trade-breakdown > summary { min-height:32px; display:flex; align-items:center; font-size:12px !important; letter-spacing:.14em !important; white-space:nowrap; }
  ${M} .so-trade-breakdown .sx-trade__rows { margin:4px 0 0 !important; font-size:12px !important; }
  /* The adventure decision: its sentence and each option as a full-width 44px row. */
  ${M} .sx-mkt__decision { display:block !important; padding:12px 0 2px !important; border-top:1px solid rgb(236 230 216 / .16) !important; }
  ${M} .sx-decision { gap:2px !important; align-items:stretch !important; }
  ${M} .sx-decision > .k-sentence { max-width:none !important; font-size:13px !important; margin:0 0 4px !important; }
  ${M} .sx-decision__opt { display:flex !important; flex-direction:column !important; align-items:flex-start !important; justify-content:center !important;
    gap:2px !important; width:100% !important; min-height:44px !important; padding:6px 0 6px 16px !important; position:relative !important; text-align:left !important; }
  ${M} .sx-decision__opt::before { position:absolute !important; left:2px !important; top:50% !important; transform:translateY(-50%) !important; }
  ${M} .sx-decision__opt .k-row__name { white-space:normal !important; }
  ${M} .sx-decision__opt .k-row__sub { font-size:12px !important; line-height:1.35 !important; white-space:normal !important; }
  /* The trace keeps its own width; its readings follow it instead of sitting on it. */
  ${M} .sx-mkt__quote > .sx-mkt-cause { font-size:12px !important; }
  ${M} .sx-mkt-instrument { display:block !important; padding:6px 0 0 !important; }
  ${M} .sx-mkt-instrument__plot { position:relative !important; height:96px !important; width:auto !important; margin:0 44px 0 40px !important; }
  ${M} .orr-mkt-spread { position:relative !important; right:auto !important; left:auto !important; width:auto !important; margin:8px 0 0 !important; }
  ${M} .sx-mkt-chart-key { display:flex !important; flex-wrap:wrap !important; gap:2px 12px !important; margin:0 !important; font-size:12px !important; }
  ${M} .orr-mkt-subkey { display:grid !important; grid-template-columns:repeat(2, minmax(0, 1fr)) !important; gap:4px 12px !important; margin:0 !important; }
  ${M} .orr-mkt-subkey__bit { font-size:12px !important; letter-spacing:.06em !important; white-space:normal !important; overflow-wrap:anywhere !important; }
  ${M} .orr-mkt-tape { overflow:hidden !important; }
  /* The register: legend + find, the families as one swipeable row, then the rows. */
  ${M} .sx-mkt__list { overflow:visible !important; }
  ${M} .sx-mkt-browser { display:block !important; position:relative !important; padding:0 !important; height:auto !important; max-height:none !important;
    overflow:visible !important; border-top:1px solid rgb(236 230 216 / .16) !important; padding-top:12px !important; }
  ${M} .sx-mkt-browser__mode { padding:0 !important; margin:0 0 6px !important; min-height:0 !important; font-size:12px !important; letter-spacing:.18em !important; }
  /* the short-screen Market sheet stands the families as a max-content ladder; on a phone they are one row
     the width of the card, or the six families stacked down a whole screen of empty ladder */
  ${M} .sx-mkt-browser__filters { display:flex !important; flex-direction:row !important; align-items:center !important; flex-wrap:nowrap !important;
    width:auto !important; min-width:0 !important; max-width:100% !important; gap:0 8px !important; margin:0 !important; padding:0 !important;
    overflow-x:auto !important; overflow-y:hidden !important; scrollbar-width:none; background:none !important; }
  ${M} .sx-mkt-browser__filters::-webkit-scrollbar { display:none; }
  ${M} .sx-mkt-browser__filters { -webkit-mask-image:linear-gradient(90deg, #000 calc(100% - 28px), transparent) !important;
    mask-image:linear-gradient(90deg, #000 calc(100% - 28px), transparent) !important; padding-right:28px !important; }
  /* ui-polish-444: swiped, the row cut a family mid-word at its left edge ("W & RARE"); each edge fades
     only while there is more row past it (keyframes and properties live in marketLayouts.js). */
  @supports (animation-timeline: scroll()) {
  ${M} .sx-mkt-browser__filters {
    -webkit-mask-image:linear-gradient(90deg, transparent calc(var(--sx-mkt-fam-fl) / 4), #000 var(--sx-mkt-fam-fl), #000 calc(100% - var(--sx-mkt-fam-fr)), transparent calc(100% - var(--sx-mkt-fam-fr) / 4)) !important;
    mask-image:linear-gradient(90deg, transparent calc(var(--sx-mkt-fam-fl) / 4), #000 var(--sx-mkt-fam-fl), #000 calc(100% - var(--sx-mkt-fam-fr)), transparent calc(100% - var(--sx-mkt-fam-fr) / 4)) !important;
    animation:sx-mkt-fam-edges linear both; animation-timeline:scroll(self inline); }
  }
  ${M} .sx-mkt-browser__filters li { flex:none !important; margin:0 !important; padding:0 !important; }
  /* each family is a framed key: its word keeps a 10px pad off the frame (at 0, "Raw & rare" sat on both edges) */
  ${M} .sx-mkt-filter { min-height:44px !important; padding:0 10px !important; font-size:12px !important; letter-spacing:.12em !important; white-space:nowrap !important; }
  ${M} .orr-mkt-find { position:relative !important; inset:auto !important; width:100% !important; margin:4px 0 6px !important; padding:0 !important; }
  ${M} .sx-mkt-browser__rail { position:relative !important; inset:auto !important; height:auto !important; max-height:none !important; overflow:visible !important; }
  ${M} .sx-mkt-table { width:100% !important; table-layout:fixed !important; font-size:12px; }
  /* Station links and the hold readout grow their hit box to 44px on a phone (station-workbench.css grows it 5px, or 14px under 700px wide) */
  ${B} :is(.sf-entity-link, .sx-dh__vital--hold) { --sx-hit-grow:14px; }
  /* contracts: the list's own labels and the Track key keep the 12px card inset and a 44px hit box */
  ${B} .sx-ct__hang > :is(.fh-legend, .sx-ct__yours) { padding-left:12px !important; padding-right:12px !important; }
  ${B} .sx-ct-row { padding:12px 16px 9px !important; }
  ${B} .sx-job__track { min-height:44px !important; padding:0 12px !important; }
  /* a commodity row is a touch target: 44px, the same as every key */
  ${M} .sx-mkt-table tr.sx-mkt-row { height:44px !important; }
  ${M} .sx-mkt-table :is(td, th) { padding-left:4px !important; padding-right:4px !important; }
  ${M} .sx-mkt-table :is(th, td):first-child { padding-left:0 !important; }
  ${M} .sx-mkt-table .k-row__name, ${M} .sx-mkt-row__name { white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; }
  /* A phone on its side (760+ wide, short): the trade (dial, total, Buy/Sell) fills only the left half of its
     row, and the price card (Buy here, Sell here, Typical, Demand, where it sells) stood under it, which put it
     under the pinned foot when the Market opened. It stands beside the trade now, behind a hairline, so the
     whole deal reads without a scroll. Narrower phones keep the stack (the trade needs ~310px). */
  @media (orientation:landscape) and (max-height:560px) and (min-width:760px) {
    ${M} .sx-mkt__stage:has(.sx-mkt__specimen) { grid-template-columns:56px minmax(0,1fr) minmax(0,1.2fr) auto !important; }
    ${M} .sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > :is(.sx-mkt-cat-inline, .sx-mkt-title) { grid-column:2 / 4 !important; }
    ${M} .sx-mkt__stage:has(.sx-mkt__specimen) .sx-mkt__quote > .sx-mkt__hero { grid-column:4 !important; }
    ${M} .sx-mkt__stage:has(.sx-mkt__specimen) > .sx-mkt__console { grid-column:1 / 3 !important; }
    ${M} .sx-mkt__stage:has(.sx-mkt__specimen) > .sx-mkt__decision { grid-column:3 / -1 !important; grid-row:4 !important; }
    ${M} .sx-mkt__stage:not(:has(.sx-mkt__specimen)) { grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) auto !important; }
    ${M} .sx-mkt__stage:not(:has(.sx-mkt__specimen)) .sx-mkt__quote > :is(.sx-mkt-cat-inline, .sx-mkt-title) { grid-column:1 / 3 !important; }
    ${M} .sx-mkt__stage:not(:has(.sx-mkt__specimen)) .sx-mkt__quote > .sx-mkt__hero { grid-column:3 !important; }
    ${M} .sx-mkt__stage:not(:has(.sx-mkt__specimen)) > .sx-mkt__console { grid-column:1 !important; }
    ${M} .sx-mkt__stage:not(:has(.sx-mkt__specimen)) > .sx-mkt__decision { grid-column:2 / -1 !important; grid-row:4 !important; }
    ${M} .sx-mkt__stage > .sx-mkt__decision { border-top:0 !important; border-left:1px solid rgb(236 230 216 / .16) !important;
      padding:0 0 0 14px !important; align-self:start !important; }
  }

  /* Shared ship instrument: keep the ship, stats, systems and choices in a reachable stack. */
  ${W} { display:flex !important; flex-direction:column; gap:16px !important; width:100% !important; min-width:0 !important;
    height:auto !important; overflow:visible !important; align-self:start !important; }
  ${W} > *, ${W} .sx-sw__main { position:relative !important; inset:auto !important; width:100% !important;
    max-width:100% !important; min-width:0 !important; height:auto !important; max-height:none !important; overflow:visible !important;
    flex:0 0 auto !important; mask-image:none !important; -webkit-mask-image:none !important; }
  ${W} .sx-sw__main { display:flex !important; flex-direction:column; gap:14px !important; }
  /* the berth head already spaces the tab; the rail starts at the body's top */
  ${W} > .sx-sw__rail { padding:4px 0 0 !important; }
  ${W} > .sx-sw__rail .sx-seg { margin:0 0 8px !important; }
  /* inset:auto: a desktop rule for short laptop windows (801-1100 wide) shoves the stage 120px right
     for a side column; in this flow that only pushed the ship and its rotate keys off the screen */
  ${W} .sx-sw__stage { position:relative !important; inset:auto !important; height:420px !important; min-height:420px !important; width:100% !important; overflow:hidden !important; flex:none !important; }
  /* the view keys (turn left, reset, turn right) stand in the stage's lower right corner, on the floor: a
     desktop rule for short windows hangs them under the stage, where the stage's own edge clipped them and
     the name card covered them, so a phone could neither see nor press them */
  ${W} .sx-sw__stage:not(.has-salering) > .sx-sw__camera { inset:auto 8px 8px auto !important; z-index:3 !important; }
  /* Phone on its side (~844×390): a 420px stage taller than the viewport buries jig labels under
     the sticky destination foot. Shrink the stage so the dial + callout columns stay on first paint. */
  @media (max-height:560px) {
    ${W} .sx-sw__stage { height:min(268px, 68vh) !important; min-height:200px !important; }
  }
  /* Phone jig callouts: columns are ~88–128px. Drop the leading numeral (SVG dial already marks
     the socket) so the name + EMPTY line keep their glyphs instead of clipping mid-letter. */
  ${W} .orr-sw-node__num { display:none !important; }
  ${W} .orr-sw-node { gap:0 !important; padding:2px 0 3px !important; }
  ${W} .orr-sw-node__name { font-size:12.5px !important; }
  ${W} .orr-sw-node__state { font-size:12px !important; letter-spacing:.1em !important;
    overflow:hidden !important; text-overflow:ellipsis !important; max-width:100% !important; }
  ${W} .sx-sw__stats, ${W} .sx-sw-verbs { position:relative !important; inset:auto !important; transform:none !important;
    width:100% !important; max-width:100% !important; flex-wrap:wrap !important; flex:none !important; margin:0 !important;
    padding-right:0 !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; }
  /* the ship's verbs (take it to the range, record, paint) stand right under the stage, as they sit under
     the ring on a desktop, not after the whole stats sheet */
  ${W} .sx-sw__main > .sx-sw-verbs { order:1 !important; }
  ${W} .sx-sw__main > .sx-sw__stats { order:2 !important; }
  /* the flat finish draws the nameplate as a filled, ruled plate (stationFlatLayouts PLATE), so it keeps an
     inner margin: at padding 0 the ship's name and the rename field ran into the plate's edge (bench 844x390) */
  ${W} .sx-sw__nameplate { position:relative !important; inset:auto !important; max-width:100% !important;
    width:100% !important; margin:0 !important; padding:10px 14px 12px !important; box-sizing:border-box !important; flex:none; }
  /* Flight host has no space for this sentence beside the desktop stage, but the phone layout
     stacks the nameplate above it. Keep the handling/heat readings available in that flow. */
  html:root[data-sf-mobile="1"] body #screens#screens#screens #sf-ship .sx-sw__nameplate .sx-sw__blurb {
    display:block !important; font-size:14px !important; max-height:none !important; overflow:visible !important; }
  ${W} .sx-sw__side .k-row { grid-template-columns:minmax(0,1fr) auto !important; min-height:44px !important; }

  /* Chart keeps a real viewport, then an inspector. The map owns gestures, the page owns scroll. */
  ${C} { overflow-y:auto !important; overflow-x:hidden !important; --gm-inspector-w:100%; }
  /* Five head rows: title+CONTROLS/CLOSE, search, QUIET reading, LOCAL/SYSTEM/GALAXY, then the
     tracked line — the header's own last row, as on the desktop (chartLayouts.js): the strip's
     sheet places it at row 3, where the QUIET reading sits, and both printed on one spot. */
  ${C} .gm-head { grid-template-columns:minmax(0,1fr) auto auto !important; grid-template-rows:auto auto auto auto auto !important; gap:8px !important; }
  ${C} .gm-title-lockup { grid-column:1 !important; grid-row:1 !important; min-width:0; }
  ${C} .gm-hint-btn { grid-column:2 !important; grid-row:1 !important; }
  ${C} .gm-close { grid-column:3 !important; grid-row:1 !important; }
  ${C} .gm-title { white-space:normal !important; overflow:visible !important; font-size:20px !important; }
  ${C} .gm-search-container { grid-column:1 / -1 !important; grid-row:2 !important; width:100% !important; }
  /* The hub gives the palette a 440px desktop reading width and right-anchors it. On a portrait
     chart that puts the panel's left edge outside the viewport, cutting the first glyph of every
     result. The search field is already the full phone column, so the palette follows that box. */
  ${C}[data-layout="narrow"] .gm-search-results,
  ${C}[data-layout="narrow"] .gm-search-results[data-palette="1"] {
    left:0 !important; right:auto !important; width:100% !important; max-width:100% !important; box-sizing:border-box !important;
  }
  ${C} .gm-weather { grid-column:1 / -1 !important; grid-row:3 !important; justify-self:start; text-align:left; }
  ${C} .gm-rail { grid-column:1 / -1 !important; grid-row:4 !important; }
  /* the tracked line sits under the weather and the scale keys, the head's own last row
     (journalStrip.js's sheet would put it on the QUIET reading's row 3) */
  ${C} .gm-head .sf-journal-strip[data-surface="chart"] { grid-column:1 / -1 !important; grid-row:5 !important; align-self:start !important; margin:2px 0 0 !important; }
  /* Zoom strip: on phone --gm-foot clears the stacked inspector + foot; +28px sits the strip
     in the map stage just above OVERVIEW/ROUTE, fully clear of the foot rail and detail lines. */
  ${C} .gmh-tools { bottom:calc(var(--gm-foot, 220px) + 28px) !important; left:calc(var(--gm-stage-x, 14px) + 8px) !important; }
  /* Portrait: use the measured foot clearance instead of the sky's page coordinate. The latter put
     the toolbar below POSITION/TRACKING after the inspector stacked under the sky. The strip keeps
     the desktop's lower-left seat: right-anchored it printed over the "N u per bar" ruler, which
     the chart always paints lower-right. */
  ${C}[data-layout="narrow"] .gmh-tools {
    left:calc(var(--gm-stage-x, 14px) + 8px) !important; right:auto; top:auto !important; bottom:calc(var(--gm-foot, 220px) + 40px) !important;
  }
  /* Under 360px the four 44px keys reach the ruler's caption column, so the strip steps up one row above it. */
  @media (max-width: 359px) {
    ${C}[data-layout="narrow"] .gmh-tools { bottom:calc(var(--gm-foot, 220px) + 80px) !important; }
  }
  /* Keep long tips inside the portrait chart. Left-aligning to each 44px key on the left-seated
     strip avoids an edge clip of the centered tip; wrapping preserves the complete label for touch and focus. */
  ${C}[data-layout="narrow"] .gmh-tool[data-tip]::after {
    left:0 !important; right:auto !important; bottom:calc(100% + 8px) !important;
    width:max-content !important; max-width:calc(100vw - 28px) !important; white-space:normal !important; text-align:center !important;
    transform:translate(0, 6px) !important;
  }
  ${C}[data-layout="narrow"] .gmh-tool[data-tip]:is(:hover, :focus-visible)::after {
    transform:translate(0, 0) !important;
  }
  ${C} .gm-navfoot { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 16px !important; }
  ${C} .gm-navfoot .gm-nav-row { flex-direction:column !important; align-items:flex-start !important; gap:4px !important; min-width:0; }
  ${C} .gm-navfoot .gm-nav-row-v { max-width:100%; white-space:normal !important; overflow-wrap:anywhere; }
  /* Portrait phone: the sky is a real window between the lenses and the inspector, and the page
     scrolls past it. Squeezed into one 844px frame, the inspector was a 64px box (ENGAGE ROUTE hid
     inside it) printed over a dimmed map, and the foot rails crossed the readings. */
  ${C}[data-layout="narrow"] { grid-template-rows:repeat(3, max-content) !important; align-content:start !important; }
  ${C}[data-layout="narrow"] .gm-body-container { grid-template-rows:repeat(3, max-content) !important; row-gap:10px !important; }
  ${C}[data-layout="narrow"] :is(.gm-left-rail, .gm-right-inspector) { position:relative; z-index:1; }
  ${C}[data-layout="narrow"] .gm-left-rail { max-height:44px !important; }
  ${C}[data-layout="narrow"] .gm-viewport { position:relative !important; inset:auto !important; z-index:0 !important;
    grid-area:stage; height:clamp(260px, 44dvh, 420px); margin:0 -14px; }
  ${C}[data-layout="narrow"] .gm-right-inspector { max-height:none !important; overflow:visible !important; }
  ${C}[data-layout="narrow"] .gm-inspector-content,
  ${C}[data-layout="narrow"] .gm-frame-group { width:100% !important; max-width:100% !important; min-width:0 !important; }
  ${C}[data-layout="narrow"] .gm-frame-group { flex-wrap:wrap !important; }
  ${C}[data-layout="narrow"] .gm-frame-group .gm-frame-btn {
    flex:1 1 100% !important; width:100% !important; max-width:100% !important; min-width:0 !important;
    min-height:44px !important; white-space:normal !important; overflow-wrap:break-word !important; line-height:1.3 !important;
  }
  ${C}[data-layout="narrow"] .gm-apron { max-height:none !important; }
  /* All nine inspector tabs stand on the page (three rows on the instrument's per-row scales);
     the one-row strip was 875px wide and ECONOMY…HISTORY sat past the edge, out of reach. */
  ${C}[data-layout="narrow"] .gm-tabs.k-words { display:flex !important; flex-wrap:wrap !important; align-items:end;
    grid-template-columns:none !important; width:100% !important; max-width:100% !important; min-width:0 !important; gap:6px 18px !important; }
  ${C}[data-layout="narrow"] .gm-tab.k-word { flex:0 0 auto !important; }
  /* The page owns the scroll, so its glass runs the full length instead of stopping at the first fold. */
  ${C}[data-layout="narrow"] { background-attachment:local !important; }
  /* The foot is two rows of two: each row carries its own run of the tape (the one-row tape sat over
     POSITION/TRACKING only, and the lit leg's band ran off the left edge from DESTINATION). */
  ${C}[data-layout="narrow"] .gm-navfoot { background:none !important; padding-top:0 !important; row-gap:14px !important; column-gap:16px !important; }
  ${C}[data-layout="narrow"] .gm-navfoot .gm-nav-row { padding-top:24px !important;
    background:linear-gradient(180deg, transparent 6px, rgb(236 230 216 / .56) 6px, rgb(236 230 216 / .56) 7.5px, transparent 7.5px) 0 0 / 100% 100% no-repeat,
      linear-gradient(180deg, transparent 3px, rgb(236 230 216 / .34) 3px, rgb(236 230 216 / .34) 11px, transparent 11px) 0 0 / 100% 100% no-repeat,
      repeating-linear-gradient(90deg, rgb(236 230 216 / .28) 0 1.5px, transparent 1.5px 10px) 0 12px / 100% 4px no-repeat !important; }
  ${C}[data-layout="narrow"] .gm-navfoot .gm-nav-row:nth-child(odd) { margin-right:-16px; padding-right:16px !important; }
  ${C}[data-layout="narrow"] .gm-navfoot .gm-nav-row::before { top:2px !important; }
  ${C}[data-layout="narrow"] .gm-navfoot .gm-nav-row[data-tone="tracked"]::before { top:1px !important; }
  ${C}[data-layout="narrow"] .gm-navfoot .gm-nav-row[data-tone="tracked"]:not(:first-child)::after { top:5px !important;
    left:calc(-100% - 16px) !important; width:calc(100% + 16px) !important; }
  ${C}[data-layout="narrow"] .gm-navfoot .gm-nav-row[data-tone="tracked"]:nth-child(odd)::after { left:0 !important; width:0 !important; display:none !important; }
  /* The window's edges fade into the page instead of cutting the sky with a hard line. */
  ${C}[data-layout="narrow"] .gm-viewport { -webkit-mask-image:linear-gradient(to bottom, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
    mask-image:linear-gradient(to bottom, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%); }

  /* The reference screens are pages: neither their category rail nor their rig can sit off-right.
     The page ends one touch row early and rests below the pinned Close pill's row, so no ladder
     row or rig row is ever half-cut at the fold. */
  ${H} { display:flex !important; flex-direction:column; gap:16px !important; overflow-y:auto !important;
    scrollbar-width:none; scroll-padding-top:56px; padding-bottom:56px !important; }
  ${H}::-webkit-scrollbar { display:none; }
  /* ui-polish-421: Help page (esp. FACTIONS) taller than the phone — hard clip, no fold cue.
     Fade the foot while more remains below; clear the mask at the end so CLOSE stays solid. */
  ${H}[data-fold-foot="1"] {
    -webkit-mask-image:linear-gradient(180deg, #000 calc(100% - 40px), transparent) !important;
    mask-image:linear-gradient(180deg, #000 calc(100% - 40px), transparent) !important; }
  ${H}[data-fold-foot="0"] { -webkit-mask-image:none !important; mask-image:none !important; }
  ${H} > * { position:relative !important; inset:auto !important; flex:none; width:100% !important;
    min-width:0 !important; height:auto !important; max-height:none !important; }
  ${H} .orr-help__tabs { flex-direction:row !important; overflow-x:auto !important; gap:8px !important; background:none !important; }
  ${H} .orr-help__tabs > li { width:auto !important; flex:none; }
  ${H} .orr-help__tabs > li::before { display:none !important; }
  ${H} .orr-help__tabs .sf-tab { width:auto !important; padding:8px 12px !important; min-height:44px !important; }
  ${H} .orr-help__tabs .sf-tab::before, ${H} .orr-help__tabs .sf-tab::after { display:none !important; }
  ${H} .orr-help-controls { grid-template-columns:minmax(0,1fr) !important; height:auto !important; gap:20px !important; }
  /* The rig's own phone composition (helpRig.js: the hull in a top pool, every callout a full-width
     touch row under it) engages only under 560px of rig width. A landscape phone hands the rig the
     whole ~800px, so it ran the desktop projected callouts in a 320px berth and the fold cut the
     hull in half with its tail callouts below it, out of reach (phone review 2-after/help.png).
     Cap the berth to the width the phone composition needs; JS and CSS then agree on one layout.
     The 320px floor stays: the rig's first layout pass stands down under 240px of height, before
     the phone class exists to give the berth its content height. */
  ${H} .orr-help-controls__rig { min-height:320px !important; max-width:540px !important; margin-inline:auto !important; }
  ${H} .orr-help-controls__rig.is-phone { display:grid; grid-template-columns:minmax(0,1fr);
    gap:8px; padding-top:280px; }
  ${H} .orr-help-controls__rig.is-phone .orr-hrig__st { position:relative !important; inset:auto !important;
    width:100% !important; min-width:0; min-height:44px !important; transform:none !important;
    flex-direction:row !important; text-align:left !important; order:2; gap:6px !important; }
  /* one callout per line across the full width (FH1-SCREEN-CUTS-1): in two ~180px columns a wide
     glyph ("hold Q · wheel") ran its verb into the next column's row ("Shift Boost"). Full width
     holds the longest sheet row, and a long verb wraps at whole words. */
  ${H} .orr-help-controls__rig.is-phone .orr-hrig__verb { white-space:normal; overflow-wrap:normal; word-break:normal; min-width:0; font-size:12px; }
  ${H} .orr-help-controls__rig.is-phone .orr-hrig__pool { left:0 !important; top:0 !important; width:100% !important; height:280px !important; }
  ${H} .orr-help-controls__rig.is-phone .orr-hrig__foot { position:relative !important; inset:auto !important;
    grid-column:1 / -1; flex-wrap:wrap; order:3; width:100%; }
  ${H} .orr-help-controls__rig.is-phone :is(.orr-hrig__lead, .orr-hrig__lead-band, .orr-hrig__halo) { display:none; }
  ${H} :is(.orr-hreg, .orr-hreg__scroll) { height:auto !important; max-height:none !important; overflow:visible !important; }
  ${H} .orr-help__stage :is(.sf-grid, .dp-grid) { grid-template-columns:minmax(0,1fr) !important; }
  /* ui-polish-109: Factions inherited the desktop's height:100% orbit inside an auto-height page, so the
     crest ring collapsed to nothing and only the open power's reading was left (no way to pick another).
     The ring gets its own square berth above the reading; only the chosen, hovered or focused crest
     names itself, as at ≤560 on the desktop (each crest keeps its aria-label). */
  /* ui-polish-421: densify the crest berth at phone height so CLOSE / the reading foot peek under the
     fold fade instead of sitting fully below the viewport with no scroll cue. */
  ${H} .orr-help-factions { display:flex !important; flex-direction:column; gap:10px; height:auto !important; min-height:0; }
  ${H} .orr-help-factions > * { flex:none; min-width:0; }
  ${H} .orr-help-factions__orbit { width:100% !important; height:250px !important; }
  ${H} .orr-help-factions__orbit .orr-crest:not(.is-chosen, :hover, :focus-visible) .orr-crest__name { visibility:hidden; }

  /* A native horizontal slot list leaves the selected ship and verbs in place. */
  ${V} { display:grid !important; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) !important;
    grid-template-rows:minmax(0,1fr) 100px 44px !important; grid-template-areas:"page ship" "slots slots" "foot foot" !important;
    gap:8px !important; padding:12px 20px !important; overflow:hidden !important; }
  ${V} > .k-title, ${V} :is(.sf-save-portrait,.sf-slot-detail,.sf-slot-badges,.sf-slot-sub,.sf-slot-berth) { display:none !important; }
  ${V} > .sf-save-stage { grid-area:ship !important; position:relative !important; inset:auto !important; display:block !important;
    width:100% !important; height:100% !important; min-height:0 !important; }
  ${V} > .sf-save-stage::after { display:none; }
  ${V} .sf-save-stage .k-stage__poster:not([hidden]) { display:block !important; opacity:1 !important; visibility:visible !important; z-index:1; inset:0 !important; width:100% !important; height:100% !important; transform:none !important; object-fit:contain; }
  ${V} > .sf-save-ledger { grid-area:page !important; margin:0 !important; width:100% !important; max-width:none !important;
    align-self:stretch !important; height:auto !important; min-height:0 !important; overflow:auto !important; padding:6px !important; }
  ${V} .sf-save-ledger > div { gap:4px !important; }
  ${V} .sf-slot-card-title { font-size:30px !important; }
  ${V} .sf-ledger-facts { display:flex !important; align-items:center; gap:18px; margin:0 !important; padding:0 !important; }
  ${V} .sf-ledger-fact:not(.sf-ledger-fact--figure,.sf-ledger-fact--sector), ${V} .sf-ledger-fact dt, ${V} .sf-slot-label span { display:none !important; }
  ${V} .sf-slot-label { height:44px; }
  ${V} .sf-slot-label input { width:100%; padding:2px !important; font-size:16px !important; }
  ${V} .sf-fact-n { font-size:23px !important; }
  ${V} .sf-fact-u { padding:0 !important; }
  ${V} .sf-ledger-fact dd { margin:0 !important; }
  ${V} .sf-slot-context { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  ${V} .sf-save-actions { margin:4px 0 0 !important; }
  ${V} .sf-save-actions > .k-words { gap:12px !important; }
  ${V} .sf-save-actions .orr-lampkey { font-size:20px !important; padding-inline:20px !important; }
  ${V} > .orr-film { grid-area:slots !important; position:relative !important; height:100% !important; min-height:0 !important;
    overflow:auto hidden !important; touch-action:pan-x !important; background:rgb(5 8 10 / .8) !important; }
  ${V} .orr-film__list { display:flex !important; position:static !important; gap:6px; width:max-content !important; padding:4px !important; }
  ${V} .orr-film__list > .k-row { position:relative !important; inset:auto !important; flex:0 0 144px; width:144px !important;
    height:92px !important; padding:4px !important; gap:0 !important; background:#080c10ce; touch-action:pan-x; }
  ${V} .sf-slot-frame { width:100%; height:44px !important; margin:0 !important; transform:none !important; opacity:1; background:url("assets/ui/generated/places/save-bay-open.webp") center / cover; }
  ${V} .empty .sf-slot-frame { background-image:url("assets/ui/generated/places/save-bay-shut.webp"); }
  ${V} .sf-slot-frame::before, ${V} .sf-slot-frame::after { display:none !important; }
  ${V} .sf-slot-frame > img { height:100%; }
  ${V} .sf-slot-name { display:-webkit-box !important; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; font-size:13px !important; line-height:1.1 !important; white-space:normal !important; }
  ${V} .k-row__num { display:none !important; }
  ${V} > .k-foot { grid-area:foot !important; position:static !important; display:flex !important; justify-content:space-between; margin:0 !important; padding:0 !important; }
  @media (orientation:portrait) {
    ${V} { grid-template-columns:minmax(0,1fr) !important; grid-template-areas:"ship" "page" "slots" "foot" !important;
      grid-template-rows:minmax(0,1fr) minmax(250px,auto) 120px 44px !important; }
  }

  /* Operations keeps all four tabs, purchasing prerequisites and flow instruments readable. */
  ${A} { width:100% !important; height:100% !important; min-width:0 !important; max-width:100% !important;
    overflow-y:auto !important; overflow-x:hidden !important; }
  ${A} .au-head, ${A} .au-body { padding:12px !important; }
  ${A} .au-top, ${A} .au-top-right, ${A} .au-income { flex-wrap:wrap !important; gap:12px !important; }
  ${A} .au-title { font-size:28px !important; }
  ${A} .au-top-right { justify-content:space-between; width:100%; }
  ${A} .au-body { flex:none !important; overflow:visible !important; }
  ${A} .au-flow { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important;
    flex:0 0 100% !important; width:100% !important; gap:10px 14px !important; margin:0 !important; }
  ${A} .au-flow__cap { grid-column:1 / -1; white-space:normal !important; margin:0 !important; }
  ${A} .au-node { min-width:0 !important; }
  ${A} .au-node__ring { width:44px !important; height:44px !important; }
  ${A} .au-command, ${A} .au-summary { grid-template-columns:minmax(0,1fr) !important; gap:16px !important; }
  ${A} .au-next-row { flex-direction:column !important; align-items:flex-start !important; gap:10px !important; }
  ${A} .au-next-body { display:block !important; -webkit-line-clamp:unset !important; overflow:visible !important; }
  ${A} .au-shop .grow, ${A} .au-shop .meta { grid-template-columns:minmax(0,1fr) !important; grid-auto-flow:row !important; }
  ${A} .au-shop .meta { grid-column:1 !important; }
  ${A} .au-shop .meta > span { white-space:normal !important; }
  ${A} .au-card { min-width:0 !important; }
  ${A} button { min-height:44px !important; max-width:100%; white-space:normal !important; }

  /* The mine remains a playfield; its toolbar wraps inside it instead of clipping Leave. */
  ${P} .ast-screen { width:100% !important; max-width:100% !important; min-width:0; }
  ${P} .aw-crest { flex:none !important; flex-wrap:wrap; gap:8px 10px; height:auto !important; padding:8px 10px !important; }
  ${P} .aw-crest-name { font-size:20px !important; line-height:1.2; white-space:normal; }
  ${P} .aw-crest-right { margin-left:auto; flex-wrap:wrap; justify-content:flex-end; gap:6px !important; }
  ${P} .aw-chip { white-space:normal; max-width:100%; }
  ${P} .aw-key { display:none; }
  ${P} .aw-guide { max-width:calc(100% - 20px) !important; }

}
/* TITLE ON A PHONE (short side up to 600, the line isPhoneLayout draws; 750x340 and 915x412 are typical).
   The wordmark is one short line with the strap and the spray tag beside it, the two bay doors take all the room
   down to one foot row, and each door keeps its picture, its name and its whole description. The small words
   (Settings, Help, Load) sit left in that row and the fine line right of them, every one 44px tall. Upright, the
   doors stack and the fine line takes its own row underneath.
   Keyed on the window and a touch screen ONLY, never on data-sf-mobile or .orr-title--phone: the title mounts
   before the touch deck stamps them and loads its sheet (titleEntry.js, then input.js), so a sheet keyed on
   either missed the first screen a phone player sees and then moved it under their thumb. This block must keep
   out-ranking styles/mobile.generated.css so the deck's arrival changes nothing on the title.
   Late words keep their seats: both doors hold two lines for the description ("Loading…" is one), Swarm's best
   round is read out on the picture, and Load (which waits for the save scan) joins at the end of its row. */
@media ${PHONE_TITLE_MEDIA} {
  ${TS} { --ts-l:max(14px, env(safe-area-inset-left, 0px)); --ts-r:max(14px, env(safe-area-inset-right, 0px));
    --ts-t:max(8px, env(safe-area-inset-top, 0px)); --ts-b:max(6px, env(safe-area-inset-bottom, 0px));
    display:flex !important; flex-direction:column !important; justify-content:flex-start !important; gap:8px !important;
    padding:var(--ts-t) var(--ts-r) var(--ts-b) var(--ts-l) !important; overflow:hidden auto !important; }
  ${TS}::after { content:""; display:block; position:absolute; left:0; right:0; bottom:0; height:76px; z-index:0; pointer-events:none;
    background:linear-gradient(to top, rgb(8 10 14 / .94), rgb(8 10 14 / 0)); }
  /* the plate stands still, so the tag keeps its corner */
  ${TS} .k-world--plate { animation:none !important; transform:none !important; }
  ${TS} .sf-mark--title { --sf-mark-size:40px; --sf-mark-alpha:.92; top:var(--ts-t); right:calc(var(--ts-r) + 4px); }

  ${TS} > .dp-frame__head { position:relative !important; inset:auto !important; flex:none !important; align-self:stretch !important;
    width:auto !important; max-height:none !important; overflow:visible !important; margin:0 !important; padding:0 180px 0 0 !important;
    min-height:44px; display:flex !important; align-items:center; }
  ${TS} .dp-title { display:flex !important; flex-direction:row !important; flex-wrap:wrap !important; align-items:flex-end !important;
    gap:3px 14px !important; width:100%; }
  ${TS} .dp-title__eyebrow:not(:empty) { flex:0 0 100%; margin:0 !important; font-size:12px !important; letter-spacing:.08em !important; }
  ${TS} .dp-logotype { width:clamp(250px, 44vw, 400px) !important; max-width:100% !important; margin:0 !important; }
  /* the wordmark is painted through a mask: the deck sheet's font size made its hidden text show through it */
  @media (forced-colors:none) { ${TS} .dp-logotype { font-size:0 !important; line-height:0 !important; color:transparent !important; } }
  ${TS} .of-title-strap { margin:0 !important; max-width:none !important; font-size:14px !important; line-height:1.15 !important; }
  ${TS} .dp-title__rule { display:none !important; }
  /* the boot-stage line takes the strap's place while it has something to say */
  ${TS} .sf-title-plate { top:calc(var(--ts-t) + 8px); left:calc(var(--ts-l) + clamp(250px, 44vw, 400px) + 10px);
    right:calc(var(--ts-r) + 174px); width:auto; max-width:none; align-items:flex-start; }
  ${TS} .sf-title-plate__stage { font-size:12px; text-align:left; }
  ${TS}:has(.sf-title-plate__stage:not([hidden])) .of-title-strap { visibility:hidden; }

  ${TS} > .dp-frame__body { position:static !important; transform:none !important; flex:1 0 220px !important; min-height:0 !important;
    max-height:none !important; width:100% !important; display:flex !important; flex-direction:column !important;
    margin:0 !important; padding:0 !important; overflow:visible !important; align-self:stretch !important; }
  ${TS} .of-title-actions { position:relative !important; inset:auto !important; flex:1 1 0 !important; min-height:0 !important;
    width:100% !important; max-width:none !important; height:auto !important; margin:0 !important; padding:0 !important;
    display:flex !important; flex-direction:column !important; transform:none !important; overflow:visible !important; }
  ${TS_LIST} { flex:1 1 0 !important; min-height:0 !important; height:auto !important; width:100% !important; margin:0 !important;
    display:flex !important; flex-direction:row !important; flex-wrap:wrap !important; align-content:flex-start !important;
    align-items:flex-start !important; gap:4px 10px !important; }
  ${TS_LIST} > li:not([hidden]) { position:static !important; width:auto !important; max-width:none !important; margin:0 !important; }
  ${TS_LIST} > li.of-title-door { flex:0 0 calc(50% - 5px) !important; height:calc(100% - 48px) !important; min-height:0 !important; }
  ${TS_LIST} > li:not(.of-title-door) { flex:0 0 auto !important; }
  ${TS_LIST} > li:not(.of-title-door):has(> [data-action="load"]) { order:3; }

  /* a bay door: the lit threshold on top, a riveted plate with the stencil name under it; the awake one wears neon */
  ${TS_DOOR} { display:grid !important; grid-template-columns:auto minmax(0,1fr) !important;
    grid-template-rows:minmax(0,1fr) auto auto !important; grid-template-areas:"art art" "name kicker" "line line" !important;
    align-items:end !important; column-gap:6px !important; row-gap:0 !important; width:100% !important; height:100% !important;
    min-height:0 !important; padding:0 0 12px !important; text-align:left !important;
    background:radial-gradient(circle at 6px calc(100% - 6px), rgb(236 230 216 / .6) 0 1.5px, rgb(0 0 0 / .85) 2px 3px, transparent 3.5px),
      radial-gradient(circle at calc(100% - 6px) calc(100% - 6px), rgb(236 230 216 / .6) 0 1.5px, rgb(0 0 0 / .85) 2px 3px, transparent 3.5px),
      #0d0e11 !important;
    box-shadow:inset 0 0 0 1px rgb(236 230 216 / .2) !important; }
  ${TS_DOOR}:is(:hover, :focus, [data-awake]) { box-shadow:inset 0 0 0 2px var(--dp-hand, #f2b950), 0 0 16px rgb(242 185 80 / .38) !important; }
  ${TS_DOOR}:focus-visible { outline:2px solid var(--dp-lamp-hot, #ffd98c) !important; outline-offset:2px !important; }
  ${TS_DOOR} > .of-door__art { grid-area:art !important; align-self:stretch !important; justify-self:stretch !important;
    display:block !important; height:auto !important; min-height:0 !important; margin:0 0 6px !important; }
  ${TS_DOOR} > .of-door__name { grid-area:name !important; justify-self:start; margin:0 0 0 10px !important; padding:1px 12px 2px 4px !important;
    font-size:clamp(22px, 7.4vh, 30px) !important; line-height:1 !important; }
  ${TS_DOOR} > .of-door__kicker { grid-area:kicker !important; display:block !important; justify-self:end; margin:0 10px 3px 0 !important;
    font-size:12px !important; line-height:1.2 !important; white-space:nowrap; }
  ${TS_DOOR} > .of-door__line { grid-area:line !important; display:block !important; -webkit-line-clamp:unset !important;
    overflow:visible !important; min-height:2.6em !important; max-width:none !important; margin:4px 12px 0 14px !important;
    font-size:13px !important; line-height:1.3 !important; }
  /* the best round is a lit readout on the foot of the picture, above the hazard sill */
  ${TS_DOOR} > .of-door__status { grid-area:art !important; align-self:end !important; justify-self:stretch !important;
    position:relative !important; z-index:1; display:block !important; min-height:0 !important; margin:0 14px 16px !important;
    padding:2px 8px !important; background:rgb(8 9 12 / .88); font:600 12px/1.3 var(--dp-face-read, 'Instrument Sans'), system-ui, sans-serif !important;
    letter-spacing:.02em !important; }
  ${TS_DOOR} > .of-door__status:empty { display:none !important; }
  ${TS_DOOR} > .of-door__go { display:none !important; }
  /* a narrow door has no room beside the name: the kind of run stands over it */
  @media (max-width:720px) {
    ${TS_DOOR} { grid-template-rows:minmax(0,1fr) auto auto auto !important;
      grid-template-areas:"art art" "kicker kicker" "name name" "line line" !important; }
    ${TS_DOOR} > .of-door__kicker { justify-self:start; margin:5px 12px 0 14px !important; }
  }

  ${TS_WORD} { display:inline-flex !important; width:auto !important; min-width:44px !important; min-height:44px !important; height:44px !important;
    margin:0 10px 0 0 !important; padding:0 4px !important; justify-content:center !important; text-align:center !important;
    font-size:17px !important; }

  ${TS} > .dp-frame__foot { position:absolute !important; left:auto !important; right:var(--ts-r) !important; top:auto !important;
    bottom:var(--ts-b) !important; width:auto !important; height:44px !important; margin:0 !important; padding:0 !important;
    flex:none; flex-wrap:nowrap !important; align-items:center !important; gap:2px !important; opacity:1 !important; z-index:3;
    transform:none !important; pointer-events:none !important; }
  /* The strip never takes a tap (only its words do), and it never arrives from above: the kit's settle starts
     12px high, which is inside the doors. */
  ${TS} > .dp-frame__foot::before { display:none !important; }
  ${TS} > .dp-frame__foot .dp-menu__item--fine { min-width:44px !important; min-height:44px !important; margin:0 !important; padding:0 6px !important;
    pointer-events:auto !important; }
  ${TS} .of-title-fs__key { display:none !important; }
  /* the crash note stands in the foot row, between Help and Full screen */
  ${TS} > .of-title-stopped { left:calc(var(--ts-l) + 214px) !important; right:auto !important; bottom:var(--ts-b) !important;
    gap:0 4px !important; flex-wrap:nowrap !important; font-size:14px !important; white-space:nowrap; }
  ${TS} > .of-title-stopped button { min-width:44px !important; min-height:44px !important; font-size:14px !important; }
  /* a small phone on its side has room for one of them: the fine links wait until the note is dismissed */
  @media (max-width:839px) and (orientation:landscape) { ${TS}:has(> .of-title-stopped) > .dp-frame__foot { visibility:hidden; } }
  /* iPhone Safari has no full-screen call, so the word there was a button that did nothing */
  @supports (-webkit-touch-callout:none) {
    ${TS} [data-action="fullscreen"], ${TS} [data-action="fullscreen"] + .of-title-foot__dot { display:none !important; }
  }
  /* The deck adds its "Touch controls" key once the game is up. On the title it takes the free corner beside the
     tag (the head keeps that room from the first frame), not a door. */
  html:root body:has(#screens .of-title.orr-title--doors:not([aria-hidden="true"])) #sf-touch-overlay .mf-guide-open {
    top:max(8px, env(safe-area-inset-top, 0px)) !important; bottom:auto !important;
    right:calc(max(14px, env(safe-area-inset-right, 0px)) + 52px) !important; width:116px !important; min-height:44px !important;
    padding:0 6px 0 8px !important; gap:6px !important; font-size:12px !important; line-height:1.15 !important;
    letter-spacing:.06em !important; text-align:left !important; }
}
@media ${PHONE_TITLE_UPRIGHT_MEDIA} {
  ${TS} > .dp-frame__head { padding-right:52px !important; }
  ${TS} .dp-logotype { width:min(76vw, 340px) !important; }
  ${TS} .dp-title__eyebrow:not(:empty) { flex-basis:100%; }
  ${TS} .of-title-strap { flex:0 0 100%; }
  ${TS} > .of-title-stopped { position:relative !important; left:auto !important; bottom:auto !important; align-self:center !important; flex:none; }
  ${TS} .sf-title-plate { top:calc(var(--ts-t) + 29px); left:var(--ts-l); right:calc(var(--ts-r) + 52px); }
  ${TS_LIST} > li.of-title-door { flex:0 0 100% !important; height:calc((100% - 52px) / 2) !important; }
  ${TS} > .dp-frame__foot { position:relative !important; right:auto !important; bottom:auto !important;
    align-self:center !important; }
}
/* Phone on its side (compact chart, <=540 tall): the four-row phone head took 188 of 390px, and the
   lens band, sky and inspector shared the 41px left, so the map sat under every word and ENGAGE ROUTE
   was out of reach. Head in three rows (the tracked line owns the last, as in portrait), then the sky
   as a real window, then the inspector, then the foot: the page scrolls past the sky, as in portrait. */
@media (max-height:540px) and (pointer:coarse) {
  ${C}[data-layout="compact"] { grid-template-rows:repeat(3, max-content) !important; align-content:start !important;
    row-gap:10px !important; background-attachment:local !important; }
  ${C}[data-layout="compact"] .gm-head { grid-template-columns:auto minmax(max-content,1fr) auto auto !important; grid-template-rows:auto auto auto !important;
    column-gap:24px !important; row-gap:4px !important; align-items:center; }
  ${C}[data-layout="compact"] .gm-title-lockup { grid-column:1 !important; grid-row:1 !important; }
  ${C}[data-layout="compact"] .gm-rail { grid-column:2 !important; grid-row:1 !important; justify-self:center; }
  ${C}[data-layout="compact"] .gm-stamp { display:none !important; }
  ${C}[data-layout="compact"] .gm-hint-btn { grid-column:3 !important; grid-row:1 !important; }
  ${C}[data-layout="compact"] .gm-close { grid-column:4 !important; grid-row:1 !important; }
  /* the two head keys size to their words (never a fixed square), and the Esc chip is a keyboard hint a phone has no use for */
  ${C}[data-layout="compact"] :is(.gm-hint-btn, .gm-close) { width:max-content !important; max-width:none !important; overflow:visible !important; min-width:44px !important; min-height:44px !important;
    padding:0 14px !important; white-space:nowrap !important; box-sizing:border-box !important; }
  ${C}[data-layout="compact"] .gm-close.k-word::after { content:none !important; display:none !important; }
  /* the find-on-chart key is one 44px row, not a card with empty lines in it */
  ${C}[data-layout="compact"] .gm-locate-goal:not([hidden]) { min-height:44px !important; height:auto !important; padding:0 12px !important;
    display:flex !important; align-items:center !important; margin:0 !important; }
  ${C}[data-layout="compact"] .gm-locate-goal .gm-locate-action { font-size:14px !important; line-height:44px !important; margin:0 !important; padding:0 !important; }
  ${C}[data-layout="compact"] .gm-search-container { grid-column:1 / 3 !important; grid-row:2 !important; }
  ${C}[data-layout="compact"] .gm-weather { grid-column:3 / -1 !important; grid-row:2 !important; justify-self:end; text-align:right; }
  ${C}[data-layout="compact"] .gm-head .sf-journal-strip[data-surface="chart"] { grid-column:1 / -1 !important; grid-row:3 !important; align-self:start !important; margin:2px 0 0 !important; }
  ${C}[data-layout="compact"] .gm-body-container { grid-template-columns:minmax(0,1fr) !important; grid-template-rows:repeat(3, max-content) !important;
    grid-template-areas:"hang" "stage" "inspector" !important; row-gap:10px !important; }
  ${C}[data-layout="compact"] .gm-left-rail { max-height:44px !important; position:relative; z-index:1; }
  ${C}[data-layout="compact"] .gm-viewport { position:relative !important; inset:auto !important; z-index:0 !important;
    grid-area:stage; height:clamp(220px, 72dvh, 300px); margin:0 -14px;
    -webkit-mask-image:linear-gradient(to bottom, transparent 0, #000 18px, #000 calc(100% - 18px), transparent 100%);
    mask-image:linear-gradient(to bottom, transparent 0, #000 18px, #000 calc(100% - 18px), transparent 100%); }
  ${C}[data-layout="compact"] .gm-right-inspector { grid-area:inspector; max-height:none !important; overflow:visible !important; position:relative; z-index:1; }
  ${C}[data-layout="compact"] .gm-apron { max-height:none !important; }
  /* 816px holds the four answers on one run of the tape, as on desktop; two-by-two sent the lit leg's
     band off the left edge from DESTINATION. */
  ${C}[data-layout="compact"] .gm-navfoot { grid-template-columns:repeat(4, minmax(0,1fr)) !important; column-gap:var(--k-gap, 18px) !important; }
  ${C}[data-layout="compact"] .gmh-tools { left:auto !important; right:14px; bottom:auto !important; top:calc(var(--gm-sky-bottom, 320px) - 60px); }
}
/* A phone has no Esc key: the phone sheet drops the ESC cap from Back everywhere, but the dial screens'
   own cap rule outranked it. */
${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-foot .con-back.sf-back.k-word::after { content:none !important; display:none !important; }
/* A phone on its side: the Pilot Tree / Research dial and the Achievements ring take the whole left side,
   and the heading joins the reading column. Sharing the heading's corner, the dial shrank to ~185px (it
   stands clear of the heading) and its branch names ran into each other; the ring ran over the title and
   its filters sat on its rim. */
@media (orientation:landscape) and (max-height:520px) {
  ${P}:is(#sf-techtree, #sf-pilottree).con-research.k-screen { grid-template-columns:minmax(0,1fr) minmax(250px, 33vw) !important;
    grid-template-rows:auto auto minmax(0,1fr) auto !important; grid-template-areas:"stage title" "stage corner" "stage side" "stage foot" !important;
    column-gap:16px !important; row-gap:6px !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-title.con-head { grid-area:title !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-title .con-title { font-size:26px !important; line-height:1 !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-title .con-sub { font-size:14px !important; line-height:1.3 !important; margin-top:4px !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-corner { grid-area:corner !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-stage.con-stage { grid-area:stage !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .con-side { grid-area:side !important; min-height:0 !important; overflow-y:auto !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research > .k-foot.con-foot { grid-area:foot !important; }
  /* at this size the inner orbits' stars overlap and some cannot be tapped at all, so the skill list
     (on a desktop it sleeps until focused) stands beside Back, as it does when the dial cannot stand */
  ${P}:is(#sf-techtree, #sf-pilottree).con-research .con-picker,
  ${P}:is(#sf-techtree, #sf-pilottree).con-research .con-picker:not(:focus-within) { position:static !important; transform:none !important; flex:1 1 0 !important;
    min-width:0 !important; margin:0 !important; gap:0 !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research .con-picker__label { position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip-path:inset(50%) !important; }
  /* Research's view reading stands in the sky's bottom-right corner (the foot sits beside the sky, so
     its right edge is the foot's left less the 16px column gap), leaving the foot to Back and the list
     ("Comba…" before); a phone has no wheel to zoom with, so the zoom figure sleeps and Recentre stays */
  ${P}#sf-techtree.con-research > .k-foot .con-view { position:absolute !important; right:calc(100% + 16px) !important; bottom:0 !important;
    min-height:44px !important; align-items:center !important; }
  ${P}#sf-techtree.con-research .con-view__zoom { display:none !important; }
  ${P}:is(#sf-techtree, #sf-pilottree).con-research select.k-select.con-select { flex:1 1 auto !important; width:100% !important; min-width:0 !important; min-height:44px !important;
    white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; padding:12px 18px 12px 0 !important; }
  /* the column is as wide as the five category words (the ring is bounded by the height, not the
     width); the title is set to the column, and the chosen medal's seal stands beside its words so
     the card ends above Back */
  ${P}.con-achievements.k-screen { grid-template-columns:minmax(0,1fr) minmax(280px, 40vw) !important; grid-template-rows:auto minmax(0,1fr) auto !important;
    grid-template-areas:"stage title" "stage read" "stage foot" !important; column-gap:16px !important; row-gap:6px !important; }
  ${P}.con-achievements > .con-head { grid-area:title !important; }
  ${P}.con-achievements > .con-head .con-title { font-size:28px !important; line-height:1.05 !important; }
  ${P}.con-achievements > .con-medal-read:has(> .con-medal-read__dial) { display:grid !important; grid-template-columns:auto minmax(0,1fr) !important;
    grid-template-rows:repeat(5, auto) !important; column-gap:12px !important; row-gap:0 !important; align-items:center !important; align-content:center !important; }
  ${P}.con-achievements > .con-medal-read > .con-medal-read__dial { grid-column:1 !important; grid-row:1 / span 5 !important; --ms:76px;
    width:76px !important; height:76px !important; margin:0 !important; }
  ${P}.con-achievements > .con-medal-read > :not(.con-medal-read__dial) { grid-column:2 !important; min-width:0 !important; }
  ${P}.con-achievements > .k-stage.con-medal-stage { grid-area:stage !important; }
  ${P}.con-achievements > .con-medal-read { grid-area:read !important; align-self:start !important; }
  ${P}.con-achievements > .k-foot.con-foot { grid-area:foot !important; flex-wrap:wrap !important; row-gap:2px !important; column-gap:14px !important; }
  ${P}.con-achievements .k-hang.con-filters { margin:0 !important; }
}
/* Animatable edge-fade widths for the phone station signs strip (registered so the scroll timeline can tween them). */
@property --sxb-signs-fade { syntax:"<length>"; inherits:false; initial-value:40px; }
@property --sxb-signs-fade-l { syntax:"<length>"; inherits:false; initial-value:0px; }
`;

export function injectOrreryMobileScreens(doc = globalThis.document) {
  ensureStyle(doc, STYLE_ID, MOBILE_SCREEN_CSS);
}
