// The back-of-house screens, desktop: each stands in the room screenRooms.js gives it. The signal room for
// Settings, the training rig for Help, the trophy wall for Records, the mint for Achievements, the tape
// archive for the Codex, the briefing room for Missions, the clock's heart for the Pilot Tree, the lab for
// Research, the lockers for Credits and the refit bay between rounds.
//
// One grammar with the front door (frontDoorLayouts.js): the screen's word is stencilled on the wall,
// readings sit on dark steel plates, the chosen thing is an amber plate. `@layer base` with !important:
// see pitDoorLayouts.js.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, KEY, PLATE, QUIET, roomScale, STENCIL, WIDE } from './houseParts.js';

const room = (id) => `.screen[data-room="${id}"]`;
const A = '.screen[data-room]';
const SET = room('signal-room');
const HLP = room('training-rig');
const REC = room('trophy-wall');
const ACH = room('mint-press');
const CDX = room('tape-archive');
const MIS = room('briefing-room');
const PIL = room('clock-heart');
const LAB = room('prototype-lab');
const CRD = room('locker-row');
const RUNG = `:is(${SET} .sf-tabbar .sf-tab, ${CDX} .sf-tabbar .sf-tab, ${HLP} .orr-help__tabs .sf-tab, ${CRD} .k-hang .k-word)`;
const FIT = room('refit-bay');
const TREE = `:is(${PIL}, ${LAB})`;

const buildStyles = () => `
@media not all and (min-width:1100px) and (min-height:640px) { ${A} > .sf-place { display:none !important; } }
@layer base {
  ${MIS} .orr-extent--foot { display:none !important; }
  ${MIS} .sf-mlog-card:not(.is-empty):has(.sf-job-terms) {
    display:flex !important; flex-direction:column; gap:16px; align-items:flex-start; height:auto !important;
    padding:clamp(16px,2.4vw,38px) !important; max-width:680px; border-left:4px solid #f7b83d !important;
  }
  ${MIS} .sf-mlog-card:has(.sf-job-terms) > * { margin:0 !important; max-width:100%; }
  ${MIS} .sf-mlog-card:has(.sf-job-terms) .sf-mlog-side { display:contents !important; }
  ${MIS} .sf-mlog-card:has(.sf-job-terms) .sf-mlog-next { color:#f6f1e4; font-size:clamp(16px,1.5vw,21px) !important; line-height:1.35; }
  ${MIS} .sf-mlog-card:has(.sf-job-terms) > .k-hero { display:flex !important; align-items:baseline; gap:8px; }
  ${MIS} .sf-mlog-card:has(.sf-job-terms) .sf-mlog-btns .k-words { display:flex !important; flex-flow:row wrap !important; gap:10px !important; align-items:center; }
  ${KEY(`${MIS} .sf-mlog-btns button.k-word--primary`)}
  ${MIS} .sf-mlog-side .sf-mlog-btns { margin:0 !important; }
  ${MIS} .sf-mlog-btns button.k-word--primary { min-height:52px !important; font-size:19px !important; color:#110f0a !important; }
  ${MIS} .sf-job-terms { width:100%; }
  ${MIS} .sf-job-terms summary { cursor:pointer; padding:12px 0; font:700 16px/1.25 var(--dp-face-read); }
  ${MIS} .sf-job-terms:not([open]) > :not(summary) { display:none !important; }
${WIDE} {
  ${A} { --gut:clamp(32px, 4.4vw, 104px); background:#07090c !important; isolation:isolate !important; }
  /* a grid places its out-of-flow children in a cell unless told otherwise: the room is the whole window */
  ${A} > .sf-place { grid-area:auto !important; }
  ${A}::before, ${A}::after { display:none !important; }
  ${A}, ${A} * { scrollbar-width:thin !important; scrollbar-color:rgb(247 184 61 / .7) transparent !important; }
  ${A} > :is(.k-world--plate, .orr-spot, .orr-cr-drift, .orr-cr-orrery) { display:none !important; }
  ${A} > .k-title { border:0 !important; background:none !important; }
  ${A} .k-title h1 { ${STENCIL} font-size:clamp(56px, 6vw, 120px) !important; line-height:.86 !important; color:#f6f1e4 !important; margin:0 !important; text-shadow:0 3px 34px rgb(4 6 9 / .85) !important; white-space:nowrap !important; width:max-content !important; max-width:none !important; }
  ${A} .k-title > p { margin:clamp(6px, 1vh, 14px) 0 0 !important; font-size:clamp(16px, 1.2vw, 20px) !important; line-height:1.4 !important; color:#f7b83d !important; text-shadow:0 1px 14px rgb(4 6 9 / .95) !important; }
  ${A} .k-title > p::after { display:none !important; }

  /* The three dials sit in housings painted into their rooms. The painting covers the window at 16:9
     (--iw by --ih); --dx/--dy/--dr are where the housing lands, so the live dial lands in it too. */
  :is(${PIL}, ${LAB}, ${ACH}) { --iw:max(100vw, 177.778vh); --ih:max(100vh, 56.25vw); --dy:calc(50vh - .024 * var(--ih)); --half:min(calc(var(--reach) * var(--ih)), calc(var(--dy) - 6px)); }
  ${PIL} { --dx:calc(.375 * var(--iw)); --reach:.408; }
  ${LAB} { --dx:calc(100vw - .505 * var(--iw)); --reach:.418; }
  ${ACH} { --dx:calc(.386 * var(--iw)); --reach:.42; }
  :is(${TREE}, ${ACH}) .con-head::before { display:none !important; }
  :is(${TREE}, ${ACH}) > .k-stage { position:absolute !important; grid-area:auto !important; margin:0 !important; left:calc(var(--dx) - var(--halfw)) !important; top:calc(var(--dy) - var(--half)) !important; width:calc(2 * var(--halfw)) !important; height:calc(2 * var(--half)) !important; max-width:none !important; max-height:none !important; }
  ${TREE} { --halfw:calc(var(--half) + clamp(70px, 7.4vw, 130px)); }
  ${ACH} { --halfw:var(--half); }

  /* ── SETTINGS: the signal room ── */
  ${SET} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; }
  ${SET}:is([data-tab="audio"], [data-tab="capture"], [data-tab="data"]) { grid-template-columns:clamp(196px, 16vw, 300px) minmax(0, 1fr) clamp(200px, 20vw, 420px) !important; grid-template-areas:"title title title" "hang stage ." "foot foot foot" !important; }
  /* a row reached by keyboard stops clear of the More key that sits on the sill */
  ${SET} > .k-stage { scroll-padding-block:18px 64px !important; }
  ${SET} > .k-hang { -webkit-mask-image:none !important; mask-image:none !important; }
  ${SET} > .orr-set-preview { ${PLATE} background:rgb(8 10 13 / .9) !important; border-top:5px solid #f7b83d !important; }
  ${SET} .orr-set-read__kicker { ${STENCIL} font-size:16px !important; color:#f7b83d !important; }
  ${SET} .orr-set-read__name { ${STENCIL} font-size:clamp(22px, 1.7vw, 32px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${SET} .sf-tabbar { gap:0 !important; padding:0 !important; }
  ${SET} .sf-tabbar > li { margin:0 !important; }
  ${SET} .sf-tabbar .sf-tab { ${STENCIL} width:100% !important; height:clamp(44px, 6.3vh, 68px) !important; min-height:0 !important; padding:0 18px !important; margin:0 !important; justify-content:flex-start !important; font-size:clamp(20px, 1.75vw, 34px) !important; line-height:1 !important; color:rgb(246 241 228 / .86) !important; background:none !important; border:0 !important; box-shadow:none !important; text-shadow:0 1px 12px rgb(4 6 9 / .9) !important; }
  ${SET} > .sf-settings-pane { ${PLATE} background:rgb(8 10 13 / .93) !important; padding:clamp(12px, 2vh, 26px) clamp(16px, 1.7vw, 34px) !important; box-sizing:border-box !important; }
  ${SET} .sf-settings-pane .k-row { font-size:16px !important; }
  ${SET} .sf-settings-pane .k-row > :is(.k-t-body, label) { font-size:clamp(16px, 1.15vw, 19px) !important; color:#f3ead6 !important; }
  ${SET} .of-settings-switch .k-word { font-size:15px !important; font-weight:700 !important; }
  ${SET} > .k-title > :not(h1), ${SET} > .k-title::before, ${SET} > .k-title::after, ${SET} .orr-extent { display:none !important; }

  /* ── HELP: the training rig ── */
  ${HLP} .orr-help__tabs .sf-tab { ${STENCIL} font-size:clamp(17px, 1.3vw, 24px) !important; color:rgb(246 241 228 / .88) !important; background:none !important; border:0 !important; box-shadow:none !important; text-shadow:0 1px 12px rgb(4 6 9 / .9) !important; }
  ${HLP} .orr-help__stage { scrollbar-width:none !important; }
  ${HLP} .orr-hloop__read { ${PLATE} box-sizing:content-box !important; padding:20px 24px !important; translate:-24px -20px; border-top:5px solid #f7b83d !important; }
  ${HLP} .orr-hreg { ${PLATE} padding:clamp(12px, 1.8vh, 22px) 16px !important; box-sizing:border-box !important; }

  /* ── RECORDS: the trophy wall ── */
  ${REC} { padding:21vh var(--gut) clamp(16px, 2.6vh, 34px) !important; }
  ${REC} .k-title h1 { font-size:clamp(48px, 5vw, 100px) !important; }
  ${REC} .orr-statistics__stage { grid-template-columns:minmax(0, 1fr) clamp(250px, 22vw, 430px) !important; column-gap:clamp(12px, 1.4vw, 28px) !important; }
  ${REC} .orr-statistics__marks { display:block !important; columns:3 !important; column-gap:clamp(12px, 1.4vw, 28px) !important; }
  ${REC} .orr-statistics__empty { display:none !important; }
  /* a career with nothing marked yet: the same plates as the marks, two abreast */
  ${REC} .orr-statistics__sheet { columns:2 !important; column-gap:clamp(12px, 1.4vw, 28px) !important; }
  ${REC} .sf-statistics__group { ${PLATE} break-inside:avoid !important; box-sizing:border-box !important; margin:0 0 clamp(12px, 1.4vw, 28px) !important; padding:clamp(12px, 1.8vh, 24px) clamp(16px, 1.4vw, 28px) !important; border-top:5px solid #f7b83d !important; }
  ${REC} .sf-statistics__group > .k-caps { ${STENCIL} margin:0 0 6px !important; padding:0 !important; border:0 !important; font-size:clamp(22px, 1.7vw, 34px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${REC} .sf-statistics__group > .k-caps::after { display:none !important; }
  ${REC} .sf-statistics__group .k-row { padding:7px 0 !important; min-height:0 !important; }
  ${REC} .sf-statistics__group .k-row__name { font-size:clamp(15px, 1.1vw, 19px) !important; color:#f3ead6 !important; }
  ${REC} .sf-statistics__group .k-row__num { font:800 clamp(17px, 1.3vw, 24px)/1.2 var(--dp-face-display, "Archivo"), sans-serif !important; color:#f6f1e4 !important; }
  ${REC} .orr-statistics__mark-group { ${PLATE} break-inside:avoid !important; margin:0 0 clamp(12px, 1.4vw, 28px) !important; padding:clamp(14px, 2vh, 26px) clamp(16px, 1.4vw, 28px) !important; border-top:5px solid #f7b83d !important; }
  ${REC} .orr-statistics__mark-group > .k-caps { ${STENCIL} margin:0 0 8px !important; padding:0 !important; border:0 !important; font-size:clamp(24px, 1.9vw, 36px) !important; line-height:1 !important; color:#f7b83d !important; }
  ${REC} .orr-statistics__career { ${PLATE} border:0 !important; border-top:5px solid #f7b83d !important; }
  ${REC} .orr-statistics__hero-label { ${STENCIL} font-size:20px !important; color:#f7b83d !important; }
  ${REC} .orr-statistics__hero-v { ${STENCIL} font-size:clamp(64px, 6vw, 118px) !important; line-height:.9 !important; color:#f6f1e4 !important; text-shadow:none !important; }
  ${REC} .orr-statistics__fact-w { font-size:16px !important; color:#f3ead6 !important; }
  ${REC} .orr-statistics__fact-n { ${STENCIL} font-size:22px !important; color:#f7b83d !important; }

  /* ── ACHIEVEMENTS: the mint ── */
  ${ACH} .k-title h1 { font-size:clamp(40px, 3.7vw, 76px) !important; }
  ${ACH} .k-title > p { max-width:19vw !important; }
  ${ACH} .con-medal-read { ${PLATE} border-left:6px solid #f7b83d !important; }
  ${ACH} .con-medal-read__name { ${STENCIL} font-size:clamp(24px, 2vw, 38px) !important; line-height:.96 !important; color:#f6f1e4 !important; }
  ${ACH} .con-medal-read__line { font-size:16px !important; color:#f3ead6 !important; }
  ${ACH} .con-medal-read__kicker { font-size:14px !important; letter-spacing:0 !important; text-transform:none !important; color:#f7b83d !important; }

  ${ACH} .con-morr__n { ${STENCIL} color:#f7b83d !important; }
  ${ACH} .con-morr__of { font-size:15px !important; color:#f3ead6 !important; }
  ${ACH} .con-filters { ${PLATE} padding:10px 22px 6px !important; }
  ${ACH} .orr-svg .con-morr__gfill { stroke:#f7b83d !important; }

  /* ── CODEX: the tape archive ── */
  ${CDX} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; grid-template-columns:clamp(400px, 32vw, 620px) minmax(0, 1fr) !important; }
  ${CDX} > .k-hang { ${PLATE} padding:clamp(14px, 2vh, 24px) 18px 0 !important; box-sizing:border-box !important; grid-template-columns:clamp(150px, 12.4vw, 230px) minmax(0, 1fr) !important; column-gap:26px !important; }
  ${CDX} .sf-tabbar { padding:0 !important; }
  ${CDX} .sf-tabbar > li { margin:0 !important; }
  ${CDX} .sf-tabbar .sf-tab { ${STENCIL} width:100% !important; height:clamp(34px, 4.5vh, 48px) !important; min-height:0 !important; padding:0 12px !important; justify-content:flex-start !important; font-size:clamp(16px, 1.25vw, 23px) !important; line-height:1 !important; color:rgb(246 241 228 / .84) !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${CDX} .sf-tabbar::before, ${CDX} .sf-tabbar::after { display:none !important; }
  ${CDX} .cx-ladder .k-row[aria-selected="true"] { background:rgb(247 184 61 / .16) !important; border-color:transparent !important; box-shadow:inset 4px 0 0 #f7b83d !important; }
  ${CDX} .cx-ladder .k-row { font-size:15px !important; }
  ${CDX} .cx-index__item { ${PLATE} border-radius:0 !important; }
  ${CDX} :is(.cx-index__num, .cx-index__n) { color:#f7b83d !important; }
  ${CDX} .sf-codex-entry { ${PLATE} }
  ${CDX} .cx-reader__num-n { ${STENCIL} color:#f7b83d !important; }
  ${CDX} .sf-codex-entry h2 { ${STENCIL} font-size:clamp(28px, 2.5vw, 48px) !important; line-height:1 !important; color:#f6f1e4 !important; }

  /* ── MISSIONS: the briefing room ── */
  ${MIS} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; }
  ${MIS} .sf-mlog-card { ${PLATE} background:rgb(8 10 13 / .93) !important; }
  ${MIS} .sf-mlog-kicker { font-size:16px !important; font-weight:700 !important; color:#f7b83d !important; }
  ${MIS} .k-hang .k-caps { ${STENCIL} font-size:16px !important; color:#f7b83d !important; }
  ${MIS} .sf-mlog-card h2 { ${STENCIL} font-size:clamp(28px, 2.7vw, 52px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${MIS} .sf-mlog-card .k-hero__n { ${STENCIL} color:#f7b83d !important; }
  ${MIS} .sf-mlog-card .sf-mlog-terms { background:none !important; border:0 !important; }

  /* ── THE TREES: the clock's heart and the lab ── */
  ${TREE} .k-title h1 { font-size:clamp(40px, 3.7vw, 76px) !important; }
  ${TREE} .k-title > p { max-width:19vw !important; font-size:clamp(14px, 1.05vw, 18px) !important; }
  ${TREE} .con-dossier { ${PLATE} border-left:6px solid #f7b83d !important; }
  /* Leave each gauge with its own number and keep Unlock in reach even
     on research nodes with a long list of equipment. */
  ${TREE} .con-side { overflow:hidden auto !important; scroll-padding-bottom:72px; }
  ${TREE} .con-dossier > .con-actions { position:sticky; bottom:0; z-index:2; background:#080a0d; box-shadow:0 -6px #080a0d; }
  ${TREE} dl.con-dossier__cost { grid-template-columns:minmax(0,1.28fr) minmax(0,1fr) !important; column-gap:10px !important; }
  ${TREE} .con-cost dd { font-size:clamp(20px,1.55vw,27px) !important; }
  @media (max-height:760px) {
    ${TREE} .con-dossier { padding-block:12px !important; }
    ${TREE} .con-dossier > :is(.con-caps,.con-actions,.con-dossier__cost) { margin-top:12px !important; }
  }
  ${TREE} .con-dossier__name { ${STENCIL} font-size:clamp(28px, 2.3vw, 44px) !important; line-height:.96 !important; color:#f6f1e4 !important; }
  ${TREE} :is(.con-dossier__kicker, .con-caps) { font-family:inherit !important; font-size:15px !important; color:#f7b83d !important; }
  ${TREE} .con-corner { ${PLATE} border:0 !important; }
  ${TREE} .con-read__n { ${STENCIL} font-size:24px !important; color:#f7b83d !important; }
  ${TREE} .con-read__w { font-size:14px !important; color:#f3ead6 !important; }
  ${TREE} { padding-right:clamp(20px, 1.7vw, 40px) !important; grid-template-columns:minmax(0, 1fr) clamp(270px, 21vw, 372px) !important; }
  ${TREE} .con-sky, ${TREE} .con-sky.is-moved { -webkit-mask-image:linear-gradient(180deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%), linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%) !important; mask-image:linear-gradient(180deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%), linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 10px), transparent 100%) !important; -webkit-mask-composite:source-in !important; mask-composite:intersect !important; }
  ${TREE} :is(.con-sub, .con-curve) { width:max-content !important; }
  ${TREE} .con-legend__word { font-size:15px !important; font-weight:700 !important; color:#f3ead6 !important; text-shadow:0 1px 10px rgb(4 6 9 / .95) !important; }
  ${TREE} .con-legend__item svg image { display:none !important; }
  ${TREE} .con-legend__item:nth-child(1) svg { background:radial-gradient(circle, #f7b83d 0 34%, #110f0a 37% 47%, transparent 50%) !important; }
  ${TREE} .con-legend__item:nth-child(2) svg :is(circle:nth-of-type(2), path) { stroke:#f7b83d !important; }
  /* yours is a lit amber plate, one you can take is an amber ring, the rest are cold steel */
  ${TREE} .orr-svg #con-glow stop { stop-color:#f7b83d !important; }
  ${TREE} .orr-svg .con-star[data-state="researched"] .con-star__disc { opacity:1 !important; fill:#f7b83d !important; stroke:#ffe2a0 !important; }
  ${TREE} .orr-svg .con-star[data-state="researched"] .con-star__glyph { opacity:1 !important; color:#110f0a !important; }
  ${TREE} .orr-svg .con-star[data-state="researched"] .con-star__art { display:none !important; }
  ${TREE} .orr-svg .con-star[data-state="available"] .con-star__disc { stroke:#f7b83d !important; stroke-width:2.6 !important; }
  ${TREE} .orr-svg .con-star[data-state="available"] .con-star__glyph { color:#ffcf5c !important; }
  ${TREE} .orr-svg .con-star[data-state="available"] .con-star__art { display:none !important; }
  ${TREE} .orr-svg .con-star[data-state="locked"] .con-star__disc { fill:#1a1c1f !important; }
  ${TREE} .orr-svg :is(.con-sector__fill, .con-core__fill) { stroke:#f7b83d !important; }
  ${TREE} .orr-svg text.con-sector__name { ${STENCIL} font-size:max(15px, var(--con-rim-px, 15px)) !important; fill:#f3ead6 !important; }
  ${TREE} .orr-svg text.con-sector__name tspan.con-sector__count { fill:#f7b83d !important; }

  /* ── CREDITS: the lockers ── */
  ${CRD} { padding:clamp(24px, 4.6vh, 60px) var(--gut) clamp(18px, 3vh, 40px) !important; grid-template-columns:clamp(210px, 17vw, 320px) minmax(0, 1fr) !important; }
  ${CRD} .k-hang .k-words { background:none !important; padding:0 !important; }
  ${CRD} .k-hang .k-words > li::before { left:14px !important; z-index:1; color:#f7b83d !important; font:600 14px/1 var(--menu-code) !important; }
  ${CRD} .k-hang .k-words > li:has([aria-current="true"])::before { color:#110f0a !important; }
  ${CRD} .k-hang .k-word { ${STENCIL} font-size:clamp(17px, 1.45vw, 26px) !important; min-height:clamp(42px, 6.3vh, 68px) !important; padding:4px 16px 4px 48px !important; color:#f3ead6 !important; }
  ${CRD} .orr-cr-head { ${STENCIL} font-size:clamp(16px, 1.25vw, 20px) !important; }
  ${CRD} .of-credits-rows .k-row { grid-template-columns:minmax(0, 3fr) minmax(0, 2fr) !important; column-gap:20px !important; }
  ${CRD} .of-credits-rows :is(.k-row__name, .k-row__num) { white-space:normal !important; overflow-wrap:anywhere; }
  ${CRD} .orr-cr-head::after { background:repeating-linear-gradient(115deg, #f7b83d 0 3px, transparent 3px 7px) right center / 42px 100% no-repeat, linear-gradient(#f7b83d88,#f7b83d88) left center / calc(100% - 52px) 1px no-repeat !important; height:7px !important; }
  ${CRD} .of-credits-name { ${STENCIL} white-space:nowrap !important; font-size:clamp(40px, 3.8vw, 72px) !important; line-height:.95 !important; color:#f7b83d !important; }
  ${CRD} .k-stage > * { background:rgb(8 10 13 / .92) !important; border:0 !important; border-radius:0 !important; box-shadow:0 18px 40px rgb(0 0 0 / .45) !important; }

  /* Same plate on horizontal and vertical rails. The paint races ahead of
     the pointer. The solid selected plate always sits behind the whole word. */
  ${RUNG} { position:relative !important; isolation:isolate; }
  ${RUNG}::after { display:none !important; }
  ${RUNG}::before {
    content:"" !important; display:block !important; pointer-events:none; position:absolute !important; z-index:-1 !important;
    inset:0 !important; margin:0 !important; width:auto !important; height:auto !important; transform:none !important;
    border-radius:0 !important; box-shadow:none !important; filter:none !important; opacity:1 !important;
    background:linear-gradient(90deg,#f7b83d 0 4px,#f7b83d30 4px,#f7b83d0d) !important;
    clip-path:polygon(0 0,100% 0,calc(100% - 11px) 100%,0 100%) !important;
    scale:0 1 !important; transform-origin:left center; }
  ${RUNG}:is(:hover,:focus-visible):not(:disabled,[aria-disabled="true"],.active,[aria-current="true"],[aria-selected="true"]) { color:#f7b83d !important; }
  ${RUNG}:is(:hover,:focus-visible):not(:disabled,[aria-disabled="true"])::before { scale:1 !important; }
  ${RUNG}:is(.active,[aria-current="true"],[aria-selected="true"]) {
    background:#f7b83d !important; color:#110f0a !important; text-shadow:none !important;
    clip-path:polygon(0 0,100% 0,calc(100% - 11px) 100%,0 100%) !important; }
  ${RUNG}:is(.active,[aria-current="true"],[aria-selected="true"])::before {
    scale:1 !important; transition:none !important;
    background:linear-gradient(107deg,transparent calc(100% - 18px),#110f0a44 0 calc(100% - 15px),transparent 0 calc(100% - 12px),#110f0a44 0 calc(100% - 9px),transparent 0) !important; }
  ${RUNG}:focus-visible { outline:2px solid #fff !important; outline-offset:-2px !important; }
  html:not(.sf-reduce-motion) ${RUNG}::before { transition:scale 160ms cubic-bezier(.18,.8,.28,1) !important; }
  html:not(.sf-reduce-motion) ${RUNG}:is([aria-current="true"],[aria-selected="true"])::before { animation:sf-tab-seat 210ms ease-out; transition:none !important; }
  @media (forced-colors:active) {
    ${RUNG}:is([aria-current="true"],[aria-selected="true"]) { box-shadow:inset 0 -4px Highlight !important; }
    ${RUNG}:focus-visible { outline-color:Highlight !important; }
  }

  /* ── REFIT: the ship on the cradle ── */
  ${FIT} { padding:clamp(20px, 3.4vh, 44px) var(--gut) clamp(14px, 2.2vh, 30px) !important; }
  ${FIT} .sf-bench__kicker { ${STENCIL} font-size:clamp(17px, 1.3vw, 24px) !important; color:#f7b83d !important; }
  ${FIT} .k-title > p.sf-cru-preview { width:fit-content !important; max-width:100% !important; box-sizing:border-box !important; padding:7px 14px !important; background:rgb(8 10 13 / .87) !important; border-left:5px solid #f7b83d !important; font-size:clamp(14px, 1.08vw, 19px) !important; color:#f3ead6 !important; }
  ${FIT} .sf-bench__pill { ${PLATE} height:auto !important; padding:8px 18px !important; }
  ${FIT} .sf-bench__pill-val { ${STENCIL} font-size:clamp(24px, 1.9vw, 34px) !important; color:#f7b83d !important; }
  ${FIT} .sf-bench__pill-lbl { font-size:15px !important; color:#f3ead6 !important; }
  ${FIT} .sf-cru-row { background:rgb(8 10 13 / .9) !important; border:0 !important; border-left:5px solid rgb(243 234 214 / .28) !important; border-radius:0 !important; }
  ${FIT} .sf-cru-row.is-open { border-left-color:#f7b83d !important; }
  ${FIT} .sf-cru-row.is-lit { background:#3a2a0c !important; border-left-width:12px !important; }
  ${FIT} .sf-cru-rows { gap:5px !important; }
  ${FIT} .sf-cru-row { min-height:0 !important; padding:clamp(4px, .75vh, 8px) 12px !important; }
  ${FIT} .sf-bench__row-main { display:grid !important; grid-template-columns:auto minmax(0, 1fr) !important; gap:1px 10px !important; align-items:center !important; justify-items:start !important; }
  ${FIT} .sf-bench__row-main > :is(.sf-bench__dot, .sf-bench__tag-sep) { display:none !important; }
  ${FIT} .sf-bench__slot { grid-area:1 / 1 !important; }
  ${FIT} .sf-bench__row-main > .sf-bench__traits-tags { grid-area:1 / 2 !important; margin:0 !important; }
  ${FIT} .sf-bench__row-main > .sf-bench__item { grid-area:2 / 1 / auto / -1 !important; }
  ${FIT} .sf-bench__row-main > .sf-bench__item--empty { grid-area:2 / 1 !important; }
  ${FIT} .sf-bench__row-main > :is(.sf-bench__spare-tag, .sf-bench__spares) { grid-area:2 / 2 !important; }
  ${FIT} .sf-bench__inspector { align-self:start !important; margin-top:0 !important; }
  ${FIT} .sf-bench__aside { align-self:start !important; justify-content:flex-start !important; }
  ${FIT} .sf-bench__item { ${STENCIL} font-size:clamp(16px, 1.22vw, 22px) !important; line-height:1.05 !important; color:#f6f1e4 !important; }
  ${FIT} .sf-bench__item--empty { color:rgb(243 234 214 / .6) !important; }
  ${FIT} .sf-bench__slot { font-size:15px !important; font-weight:700 !important; color:rgb(243 234 214 / .74) !important; }
  ${FIT} .sf-bench__spare-tag { border-radius:0 !important; font-size:14px !important; }
  ${FIT} .sf-bench__ship-card { background:none !important; border:0 !important; box-shadow:none !important; padding:0 !important; overflow:visible !important; }
  ${FIT} .sf-bench__ship-head { padding:12px 16px 4px !important; background:rgb(8 10 13 / .87) !important; border-top:5px solid #f7b83d !important; }
  ${FIT} .sf-bench__ship-name { ${STENCIL} font-size:clamp(22px, 1.8vw, 34px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${FIT} .sf-bench__ship-count { font-size:14px !important; color:rgb(243 234 214 / .8) !important; }
  ${FIT} .sf-bench__traits { margin:0 !important; padding:4px 16px 14px !important; background:rgb(8 10 13 / .87) !important; border:0 !important; }
  ${FIT} .sf-bench__ship-img { filter:drop-shadow(0 26px 18px rgb(0 0 0 / .75)) !important; }
  ${FIT} .sf-bench__inspector { ${PLATE} border-top:5px solid #f7b83d !important; }
  ${FIT} .sf-bench__insp-name { ${STENCIL} font-size:clamp(24px, 1.9vw, 36px) !important; line-height:1 !important; color:#f6f1e4 !important; }
  ${FIT} .sf-bench__insp-kicker { font-size:15px !important; color:#f7b83d !important; }
  ${FIT} .sf-bench__insp-desc { font-size:15px !important; color:rgb(243 234 214 / .82) !important; }
  ${FIT} .sf-cru-foot { border:0 !important; }
  ${FIT} .sf-cru-foot > ul { align-items:flex-start !important; }
  ${FIT} .sf-cru-foot .k-word--primary { height:clamp(52px, 7vh, 72px) !important; }
  ${FIT} .sf-cru-foot .k-word--primary::before { display:none !important; }
  ${FIT} .sf-cru-foot .k-word--primary .sf-cru-label { ${STENCIL} font-size:clamp(20px, 1.7vw, 32px) !important; line-height:1 !important; color:#110f0a !important; }
  ${FIT} .sf-cru-foot .k-word:not(.k-word--primary) { height:clamp(52px, 7vh, 72px) !important; }
  ${FIT} .sf-cru-foot .sf-cru-keynote { font-size:14px !important; color:rgb(243 234 214 / .84) !important; }
  ${KEY(`${FIT} .sf-cru-foot .k-word--primary`)}
  ${KEY(`${FIT} .sf-bench__act--fit`)}
  ${QUIET(`${FIT} .sf-cru-foot .k-word:not(.k-word--primary)`)}
  ${QUIET(`${FIT} .sf-bench__act:not(.sf-bench__act--fit)`)}
  ${QUIET(`${FIT} .sf-bench__sell`)}
  ${FIT} .sf-bench__act { height:38px !important; min-height:0 !important; padding:0 16px !important; font-size:15px !important; font-weight:700 !important; color:#f3ead6 !important; }
  ${FIT} .sf-bench__act--fit { color:#110f0a !important; }
  ${KEY(`${TREE} .con-unlock`)}
  ${TREE} .con-unlock { ${STENCIL} height:clamp(46px, 5.8vh, 62px) !important; font-size:clamp(20px, 1.6vw, 28px) !important; color:#110f0a !important; }
  ${TREE} .con-unlock::before { display:none !important; }
}
@media (min-width:1100px) and (min-height:640px) and (max-height:800px) {
  ${FIT} .sf-cru-row { padding-block:2px !important; }
  ${FIT} .sf-bench__act { height:32px !important; }
  ${FIT} .sf-bench__item { font-size:15px !important; }
  ${FIT} .sf-bench__slot { font-size:14px !important; line-height:1.1 !important; }
  ${FIT} .sf-bench__ship-card { align-self:start !important; }
  ${FIT} .sf-bench__ship-head { padding-top:8px !important; }
  ${FIT} .sf-bench__traits { padding-bottom:8px !important; }
  ${FIT} :is(.sf-bench__traits-change, .sf-bench__traits-chips) { display:none !important; }
  ${FIT} .sf-bench__ship-canvas { flex:none !important; width:39vh !important; height:39vh !important; min-height:0 !important; margin:0 auto !important; }
}
}
${WIDE} {
  html:not(.sf-reduce-motion) .sf-screen--arriving${A} .k-title h1 { animation:sf-room-word 380ms cubic-bezier(.2, 1.2, .4, 1) 60ms backwards; }
}
@keyframes sf-room-word { from { translate:-46px 0; opacity:0; } to { translate:0 0; } }
@keyframes sf-tab-seat {
  from { translate:-7px 0; }
  62% { translate:2px 0; }
  to { translate:0 0; }
}
`;

export function injectBackRoomLayouts(doc = globalThis.document) { return ensureStyle(doc, 'sf-back-room-style', () => fitUnits(buildStyles()) + roomScale(`:is(${[SET, REC, ACH, CDX, MIS, PIL, LAB, CRD].join(', ')})`)); }
