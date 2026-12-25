// The working screens off the main corridor, desktop: the drone nest for Automation, the claims office for
// Outposts, the scrap stall for Ship Equipment, the bounty office for Wanted, the card table for Manifest,
// the swing yard for the physics venues, the race garage for Circuits, the dry dock for the ship page and
// the drill board for the range.
//
// Same grammar as backRoomLayouts.js, which also carries the rules every room shares (title, scrollbars,
// the hidden hazard strip). This sheet is injected after it and wins ties.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, KEY, PLATE, QUIET, roomScale, STENCIL, WIDE } from './houseParts.js';

const room = (id) => `.screen[data-room="${id}"]`;
const AUT = room('drone-nest');
const CLM = room('claim-office');
const EQP = room('scrap-stall');
const WNT = room('wanted-room');
const TBL = room('card-table');
const VEN = room('swing-yard');
const RAC = room('race-garage');
const SHP = room('own-berth');
const RNG = room('drill-board');

const BIG = 'font-size:clamp(56px, 6vw, 120px) !important; line-height:.86 !important; color:#f6f1e4 !important; text-shadow:0 3px 34px rgb(4 6 9 / .85) !important;';
const CHOSEN = 'background:#f7b83d !important; border-color:#f7b83d !important; color:#110f0a !important;';

const buildStyles = () => `
@layer base {
${WIDE} {
  /* Automation and Outposts were cards in the middle of the window: here they have the whole room. */
  :is(${AUT}, ${CLM}) { position:absolute !important; inset:0 !important; width:100% !important; height:100% !important; max-width:none !important; max-height:none !important; margin:0 !important; transform:none !important; translate:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; box-sizing:border-box !important; }
  :is(${VEN}, ${SHP}, ${RAC}) { scrollbar-gutter:auto !important; }
  ${RAC} > * { zoom:1 !important; }

  /* ── AUTOMATION: the drone nest ── */
  ${AUT} { align-items:flex-start !important; justify-content:flex-start !important; padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; }
  ${AUT} > :is(.au-head, .au-body) { width:min(64vw, 1240px) !important; max-width:none !important; margin:0 !important; padding:0 !important; background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
  ${AUT} .au-title { ${STENCIL} ${BIG} }
  ${AUT} .au-title { font-size:clamp(50px, 5.3vw, 106px) !important; }
  ${AUT} .au-top { align-items:flex-start !important; margin:0 0 clamp(12px, 2vh, 24px) !important; }
  ${AUT} .au-credits, ${AUT} .au-credits span { ${STENCIL} font-size:clamp(24px, 2vw, 38px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${AUT} .au-income { padding:14px 18px !important; ${PLATE} }
  ${AUT} .au-meter .val { ${STENCIL} font-size:clamp(20px, 1.6vw, 28px) !important; color:#f6f1e4 !important; }
  ${AUT} :is(.lbl, .au-captxt, .au-flow__cap, .au-kicker, .au-next-meta, .au-route__to, .au-metric .k, .au-metric .s, .au-card .meta, .au-card .meta span) { font-size:14px !important; line-height:1.3 !important; }
  ${AUT} .au-node { font-size:14px !important; }
  ${AUT} .au-tabs { gap:0 !important; margin:clamp(10px, 1.6vh, 20px) 0 !important; }
  ${AUT} .au-tab { ${STENCIL} height:46px !important; padding:0 22px !important; font-size:clamp(17px, 1.35vw, 24px) !important; background:rgb(8 10 13 / .87) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; color:rgb(246 241 228 / .86) !important; }
  ${AUT} .au-tab:is(:hover, :focus-visible) { color:#f7b83d !important; }
  ${AUT} .au-tab.active { ${CHOSEN} clip-path:polygon(0 0, 100% 0, calc(100% - 12px) 100%, 0 100%) !important; }
  ${AUT} .au-body { scrollbar-gutter:stable !important; padding-right:10px !important; }
  ${AUT} .au-industry { padding:10px 18px !important; background:rgb(8 10 13 / .87) !important; }
  ${AUT} .au-industry li { font-size:15px !important; list-style:none !important; line-height:1.5 !important; }
  ${AUT} .au-next { ${PLATE} border-left:5px solid #f7b83d !important; padding:16px 20px !important; box-sizing:border-box !important; }
  ${AUT} .au-next-title { ${STENCIL} font-size:clamp(20px, 1.6vw, 28px) !important; line-height:1 !important; margin:4px 0 6px !important; }
  ${AUT} .au-next-body { font-size:15px !important; }
  ${KEY(`${AUT} .au-cta`)}
  ${AUT} .au-next-meta { white-space:nowrap !important; }
  ${AUT} .au-next-row { flex-wrap:wrap !important; gap:8px 14px !important; }
  ${AUT} .au-cta { padding:0 16px !important; ${STENCIL} height:44px !important; font-size:18px !important; color:#110f0a !important; }
  ${AUT} .au-summary { ${PLATE} align-self:stretch !important; height:auto !important; }
  ${AUT} :is(.au-credits, .au-credits span) { white-space:nowrap !important; }
  ${AUT} .au-summary { grid-template-columns:repeat(2, minmax(0, 1fr)) !important; }
  ${AUT} .au-metric .s { white-space:normal !important; overflow:visible !important; text-overflow:clip !important; }
  ${AUT} .au-metric { border-color:rgb(243 234 214 / .14) !important; }
  ${AUT} .au-metric .v { ${STENCIL} font-size:clamp(18px, 1.35vw, 25px) !important; line-height:1.05 !important; color:#f6f1e4 !important; }
  ${AUT} .au-section-h { ${STENCIL} font-size:clamp(18px, 1.3vw, 24px) !important; line-height:1 !important; color:#f7b83d !important; border:0 !important; margin-top:clamp(12px, 2vh, 24px) !important; }
  ${AUT} .au-empty { ${PLATE} font-size:15px !important; }
  ${AUT} .au-card { ${PLATE} padding:12px 18px !important; margin-bottom:6px !important; }
  ${AUT} .au-card .nm { ${STENCIL} font-size:clamp(22px, 1.7vw, 32px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${QUIET(`${AUT} :is(.au-buy, .au-close)`)}
  ${AUT} :is(.au-buy, .au-close) { height:42px !important; }

  /* ── OUTPOSTS: the claims office ── */
  ${CLM}.is-empty { align-items:flex-start !important; justify-content:center !important; padding:clamp(24px, 4.6vh, 60px) var(--gut) !important; }
  ${CLM}.is-empty > div:not(.sf-place) { width:min(54vw, 1040px) !important; max-width:none !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important; border-radius:0 !important; }
  ${CLM}.is-empty .base-hero { background:none !important; border:0 !important; height:auto !important; min-height:0 !important; padding:0 0 clamp(18px, 3vh, 36px) !important; }
  ${CLM}.is-empty .base-hero::before, ${CLM}.is-empty .base-hero::after { display:none !important; }
  ${CLM} .base-title { ${STENCIL} ${BIG} margin:0 !important; }
  ${CLM} .base-kicker { ${STENCIL} font-size:18px !important; color:#f7b83d !important; margin:0 0 10px !important; }
  ${CLM} .base-sub { font-size:clamp(16px, 1.2vw, 20px) !important; line-height:1.45 !important; color:rgb(246 241 228 / .9) !important; margin-top:12px !important; }
  ${CLM} .orr-base__cands { padding:0 !important; margin:0 !important; gap:8px !important; }
  ${CLM} .orr-base__cand { ${PLATE} height:auto !important; padding:20px 20px 22px !important; box-sizing:border-box !important; color:#f6f1e4 !important; align-items:flex-start !important; }
  ${CLM} .orr-base__cand-name { ${STENCIL} font-size:clamp(20px, 1.55vw, 28px) !important; line-height:1 !important; color:inherit !important; white-space:normal !important; }
  ${CLM} .orr-base__cand-range { font-size:15px !important; color:inherit !important; opacity:.84; }
  ${CLM} .orr-base__cand:is(:hover, :focus-visible) { background:rgb(30 27 20 / .94) !important; }
  ${CLM} .orr-base__cand.is-armed { ${CHOSEN} }
  ${CLM}.is-empty .base-foot { padding:clamp(18px, 3vh, 34px) 0 0 !important; justify-content:flex-start !important; gap:14px !important; background:none !important; }
  ${KEY(`${CLM} .orr-base__chartkey`)}
  ${CLM} .orr-base__chartkey { height:clamp(52px, 6.6vh, 72px) !important; font-size:clamp(22px, 1.8vw, 32px) !important; }
  ${QUIET(`${CLM} .base-foot .k-word`)}
  /* a claimed body: the survey picture across the top, its machinery on plates below */
  ${CLM}:not(.is-empty) { display:flex !important; flex-direction:column !important; padding:0 0 clamp(16px, 2.4vh, 30px) var(--gut) !important; }
  ${CLM}:not(.is-empty) > div:not(.sf-place) { width:min(62vw, 1200px) !important; max-width:none !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${CLM}:not(.is-empty) .base-hero { margin:0 0 10px !important; border:0 !important; }
  ${CLM}:not(.is-empty) .base-title { font-size:clamp(48px, 4.6vw, 92px) !important; }
  ${CLM} :is(.base-slot, .base-spec, .base-ledger, .base-plan) { border-radius:0 !important; background:rgb(8 10 13 / .87) !important; }
  ${CLM} .base-spec.active { border:2px solid #f7b83d !important; background:rgb(43 34 14 / .94) !important; }
  ${CLM} .base-sec-h { ${STENCIL} font-size:clamp(18px, 1.3vw, 24px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${CLM} :is(.base-slot, .base-spec) .nm { ${STENCIL} font-size:18px !important; line-height:1.05 !important; }
  ${CLM} :is(.base-plan-k, .base-ledger-k, .eff, .base-receipt) { font-size:14px !important; }
  ${CLM}:not(.is-empty) .base-foot { background:rgb(8 10 13 / .87) !important; }
  ${CLM} .base-foot .k-word { height:clamp(52px, 6.6vh, 72px) !important; }

  /* ── SHIP EQUIPMENT: the scrap stall ── */
  ${EQP} { padding:clamp(24px, 4.2vh, 56px) var(--gut) clamp(16px, 2.6vh, 34px) !important; }
  ${EQP} .sf-cru-stage > :is(p, h2, h3) { text-shadow:0 1px 10px #06080b !important; }
  ${EQP} .orr-armory-wallet { border:0 !important; border-top:5px solid #f7b83d !important; border-radius:0 !important; padding:12px 18px 12px !important; background:rgb(8 10 13 / .9) !important; }
  ${EQP} .orr-armory-wallet :is(strong, .orr-wallet-amount) { ${STENCIL} font-size:clamp(34px, 3vw, 58px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${EQP} .orr-armory-wallet .orr-wallet-caption { font-size:15px !important; color:#f6f1e4 !important; }
  /* the catalogue: search sits beside its heading, so the rows get the wall */
  ${EQP}.sf-crucible-armory .sf-cru-stage { padding-bottom:2px !important; }
  ${EQP}.sf-crucible-armory .sf-cru-filters { gap:0 clamp(7px, .62vw, 18px) !important; margin-bottom:6px !important; }
  ${EQP}.sf-crucible-armory .sf-cru-filters .k-word { padding-inline:2px !important; font-size:clamp(14px, .9vw, 18px) !important; }
  ${EQP} .orr-armory-section { font-size:clamp(17px, 1.2vw, 24px) !important; line-height:22px !important; color:#f6f1e4 !important; }
  ${EQP}.sf-crucible-armory .sf-cru-stage > .sf-cru-cards .sf-cru-name { font-size:clamp(17px, 1.15vw, 23px) !important; }
  ${EQP}.sf-crucible-armory .sf-cru-stage:not(:has(> :is(.sf-cru-circuit, .sf-cru-dealt):not([hidden]))) > .sf-cru-filters > .sf-cru-search { position:absolute !important; right:0 !important; top:-34px !important; width:min(340px, 48%) !important; height:34px !important; min-height:0 !important; margin:0 !important; outline-offset:-2px !important; font-size:15px !important; background:rgb(8 10 13 / .9) !important; }
  /* the shelf runs down to the bench, not to a share of the window. The screen trims it to whole rows, so the
     fade at its foot covers the padding and never the last row */
  ${EQP}.sf-crucible-armory .sf-cru-stage > .sf-cru-cards:not([hidden]) { flex:0 1 auto !important; height:auto !important; min-height:0 !important; padding-bottom:12px !important; -webkit-mask-image:linear-gradient(to bottom, #000 calc(100% - 12px), transparent) !important; mask-image:linear-gradient(to bottom, #000 calc(100% - 12px), transparent) !important; }
  ${EQP}.sf-crucible-armory .sf-cru-stage:has(> .sf-cru-circuit:not([hidden])) > .sf-cru-cards:not([hidden]) { flex-shrink:0 !important; height:clamp(148px, 30vh, 420px) !important; }
  ${EQP}.sf-crucible-armory .sf-cru-stage > .sf-cru-cards.is-clipped { -webkit-mask-image:none !important; mask-image:none !important; }
  ${EQP} .sf-cru-card { border-radius:0 !important; border:0 !important; background:rgb(8 10 13 / .9) !important; box-shadow:0 18px 40px rgb(0 0 0 / .5) !important; }
  ${EQP} .sf-cru-card .sf-cru-name { ${STENCIL} line-height:1.02 !important; }
  ${EQP} .orr-armory-reading.orr-armory-reading { ${PLATE} border-top:5px solid #f7b83d !important; }
  ${EQP} .orr-armory-reading__name { ${STENCIL} line-height:1 !important; color:#f6f1e4 !important; }
  ${EQP} .orr-armory-reading__verb { font-size:15px !important; color:#f7b83d !important; }
  ${KEY(`${EQP} .orr-armory-purchase:not(:disabled)`)}
  ${EQP} .orr-armory-purchase { ${STENCIL} height:clamp(52px, 6.6vh, 72px) !important; font-size:clamp(20px, 1.6vw, 30px) !important; }
  ${EQP} .orr-armory-launch-chip { border:0 !important; border-radius:0 !important; background:rgb(8 10 13 / .87) !important; font-size:clamp(14px, .9vw, 18px) !important; }
  ${EQP} .sf-cru-foot .k-words > li { flex:0 0 auto !important; max-width:none !important; }
  ${KEY(`${EQP} .sf-cru-foot .k-word--primary`)}
  ${EQP} .sf-cru-foot .k-word--primary { gap:14px !important; height:clamp(48px, 6vh, 64px) !important; }
  ${EQP} .sf-cru-foot .k-word--primary .sf-cru-label { ${STENCIL} font-size:clamp(19px, 1.5vw, 27px) !important; line-height:1 !important; color:#110f0a !important; }
  ${QUIET(`${EQP} .sf-cru-foot .k-word:not(.k-word--primary)`)}
  ${EQP} .sf-cru-foot .k-word:not(.k-word--primary) { height:clamp(48px, 6vh, 64px) !important; }

  /* ── WANTED: the bounty office ── */
  ${WNT} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; }
  ${WNT} .k-title h1.fp-display--foe { color:#ff5a43 !important; }
  ${WNT} > .k-title:not(:has(.fp-display--foe)) ~ .fp-stage .fp-reading { border-top:5px solid #f7b83d !important; }
  ${WNT} .fp-line { font-size:clamp(16px, 1.2vw, 20px) !important; color:#f6f1e4 !important; }
  /* the live dial lands in the black plate painted on the wall; the words stand to its right */
  ${WNT} { --iw:max(100vw, 177.778vh); --ih:max(100vh, 56.25vw); --dx:calc(30vw - .047 * var(--iw)); --dy:calc(50vh - .03 * var(--ih)); --half:min(calc(.385 * var(--ih)), calc(var(--dy) - 6px)); padding-left:calc(var(--dx) + .39 * var(--ih) + 3vw) !important; }
  ${WNT} .fp-stage { position:static !important; display:block !important; }
  ${WNT} .fp-dialhost { position:absolute !important; grid-area:auto !important; left:calc(var(--dx) - var(--half)) !important; top:calc(var(--dy) - var(--half)) !important; width:calc(2 * var(--half)) !important; height:calc(2 * var(--half)) !important; margin:0 !important; }
  ${WNT} .fp-reading { width:100% !important; height:100% !important; box-sizing:border-box !important; }
  ${WNT} .k-title { flex-wrap:wrap !important; align-items:flex-end !important; gap:4px 20px !important; }
  ${WNT} .fp-dial__pool { display:none !important; }
  ${WNT} .fp-reading { ${PLATE} border-top:5px solid #ff5a43 !important; }
  ${WNT} :is(.fp-answer__k, .fp-dossier__k) { ${STENCIL} font-size:17px !important; line-height:1 !important; color:#f7b83d !important; }
  ${WNT} .fp-hub__n, ${WNT} .fp-hub__n * { ${STENCIL} }

  /* ── MANIFEST: the card table ── */
  ${TBL} { padding:clamp(24px, 4.2vh, 56px) var(--gut) clamp(16px, 2.6vh, 34px) !important; }
  ${TBL} .manifest-header { border:0 !important; background:none !important; }
  ${TBL} .manifest-title { ${STENCIL} ${BIG} margin:0 !important; }
  ${TBL} .manifest-subtitle { color:#f7b83d !important; }
  ${TBL} .manifest-balance strong { ${STENCIL} color:#f7b83d !important; }
  ${TBL} .manifest-label { font-size:15px !important; }
  ${TBL} .manifest-table { ${PLATE} border-left:5px solid #f7b83d !important; }
  ${TBL} .manifest-rival { ${STENCIL} font-size:clamp(28px, 2.5vw, 48px) !important; line-height:.98 !important; color:#f6f1e4 !important; }
  ${TBL} .manifest-section-title { ${STENCIL} line-height:1 !important; color:#f6f1e4 !important; }
  ${TBL} .manifest-card { border-radius:0 !important; box-shadow:0 18px 34px rgb(0 0 0 / .6) !important; transition:translate 160ms cubic-bezier(.2, 1.2, .4, 1), rotate 160ms cubic-bezier(.2, 1.2, .4, 1) !important; }
  ${TBL} .manifest-card-name { ${STENCIL} line-height:1.02 !important; }
  ${TBL} :is(.manifest-suit, .manifest-card-copy, .manifest-note) { font-size:14px !important; }
  ${KEY(`${TBL} .manifest-primary`)}
  ${TBL} .manifest-primary { padding:0 8px !important; white-space:nowrap !important; height:48px !important; font-size:16px !important; font-weight:800 !important; color:#110f0a !important; }
  ${QUIET(`${TBL} .sf-key--ghost`)}
  ${TBL} .sf-key--ghost { height:48px !important; background-image:none !important; }
  ${TBL} .sf-key::before { display:none !important; }

  /* ── PHYSICS VENUES: the swing yard ── */
  ${VEN} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; }
  ${VEN} .k-title > p:first-child { display:none !important; }
  ${VEN} .k-row .k-sub, ${VEN} .k-row small { font-size:14px !important; }
  ${VEN} .pv-hang { width:min(60vw, 1200px) !important; max-width:none !important; justify-self:start !important; }
  ${VEN} .pv-lane__head { background:none !important; }
  ${VEN} .pv-lane__name { ${STENCIL} font-size:clamp(18px, 1.4vw, 26px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${VEN} .pv-lane__count { font-size:16px !important; }
  ${VEN} .k-row { border-radius:0 !important; border:0 !important; background:rgb(8 10 13 / .87) !important; }
  ${VEN} .k-row:is(.is-active, [aria-selected="true"], [aria-pressed="true"], .is-selected), ${VEN} .k-row:is(.is-active, [aria-selected="true"], [aria-pressed="true"], .is-selected) * { ${CHOSEN} }
  ${VEN} .pv-foot { ${PLATE} border-left:5px solid #f7b83d !important; padding:14px 18px !important; box-sizing:border-box !important; }
  ${VEN} .pv-foot__title { ${STENCIL} font-size:clamp(22px, 1.8vw, 32px) !important; line-height:1 !important; }
  ${VEN} .pv-foot__status { font-size:15px !important; }
  ${KEY(`${VEN} .pv-launch`)}
  ${VEN} .pv-launch { height:clamp(52px, 6.6vh, 72px) !important; font-size:clamp(22px, 1.8vw, 32px) !important; }
  ${QUIET(`${VEN} .pv-tools .k-word`)}
  ${VEN} .pv-tools .k-word { height:44px !important; }

  /* ── CIRCUITS: the race garage ── */
  ${RAC} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; }
  /* this screen scrolls as a whole: the garage stays where it is */
  ${RAC} > .sf-place { position:fixed !important; }
  :is(${RAC}, ${CLM}) > .orr-extent, ${CLM} > div > .orr-extent { display:none !important; }
  ${RAC} .race-board-tools { ${PLATE} padding:12px 16px !important; box-sizing:border-box !important; }
  ${RAC} .race-board-tools label { font-size:14px !important; }
  ${RAC} .race-board-tools select { border-radius:0 !important; font-size:15px !important; }
  ${RAC} .race-board-result { ${PLATE} border-left:5px solid #f7b83d !important; }
  ${RAC} .race-board-result h2 { ${STENCIL} font-size:clamp(26px, 2.2vw, 42px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${KEY(`${RAC} .race-board-launch`)}
  ${RAC} .race-board-launch { height:clamp(52px, 6.6vh, 72px) !important; font-size:clamp(24px, 2vw, 36px) !important; }
  ${QUIET(`${RAC} .race-board-tools button.k-word`)}
  ${RAC} .race-board-tools button.k-word:is([aria-pressed="true"], .is-active, .active) { ${CHOSEN} }
  ${RAC} .race-board-course { ${PLATE} border-top:5px solid rgb(243 234 214 / .3) !important; }
  ${RAC} .race-board-course h2 { ${STENCIL} font-size:clamp(22px, 1.8vw, 34px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${RAC} .race-board-course p { font-size:15px !important; }
  ${RAC} .race-board-course .race-map { color:#f7b83d !important; }

  /* ── MY SHIP: its own berth ── */
  ${SHP} { background:#07090c !important; }
  ${SHP} :is(.sx-sw__stats, .sx-sw__side, .sx-sw__nameplate) { ${PLATE} }
  ${SHP} .sx-sw__list .sx-sw-row { border-radius:0 !important; background:rgb(8 10 13 / .9) !important; border:0 !important; border-left:5px solid #f7b83d !important; }
  ${SHP} .sx-sw__nameplate { border-left:5px solid #f7b83d !important; }
  ${SHP} .sfs__head h2, ${SHP} .sfs__head h3, ${SHP} .sx-sw-circuit__identity, ${SHP} .sx-sw-band__label { ${STENCIL} color:#f7b83d !important; }

  /* ── THE RANGE: the drill board ── */
  ${RNG} { background:#07090c !important; }
  ${RNG} .k-title h1 { font-size:clamp(40px, 3.7vw, 72px) !important; line-height:1 !important; }
}
}
${WIDE} {
  html:not(.sf-reduce-motion) ${TBL} .manifest-card:hover { translate:0 -8px; rotate:-1deg; }
}
`;

export function injectSideRoomLayouts(doc = globalThis.document) { return ensureStyle(doc, 'sf-side-room-style', () => fitUnits(buildStyles()) + roomScale(`:is(${[AUT, TBL, CLM].join(', ')})`) + roomScale(RAC, 1)); }
