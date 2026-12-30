// The station's desks, desktop: each one stands in its own painted room (station/stationPlaces.js).
//
// What every desk shares is here once: the room's name painted large across the top of the picture, the
// purse opposite it, a dark steel rail of doors along the bottom, and working plates that stand IN the
// room with the painting showing round them. Below that, each desk seats its own plates.
// Phones and short windows keep stationTabsLayouts.js / mobileScreenLayouts.js.
// `@layer base` with !important: see pitDoorLayouts.js.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, PLATE, roomScale, WIDE } from './houseParts.js';
import { placeUrl } from '../placeBackdrop.js';

// The painted rooms are for a wide window that is not a touch deck. A tablet is as wide, and both layouts
// at once cut the door rail short, so it keeps the touch layout (screenRooms.js draws the same line).
const DESK = ':not([data-sf-mobile="1"] *)';
const ANY = '.sx-berth[data-place]';
const S = ANY + DESK;
const HUB = '.sx-berth[data-operation="concourse"]';
const H = HUB + DESK;
// Undock is on the hub and on every desk.
const KEYS = `
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch-seat { margin-left:auto !important; display:flex !important; align-items:center !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch { height:clamp(42px, 5.4vh, 54px) !important; min-height:0 !important; padding:0 24px !important; display:flex !important; align-items:center !important; gap:12px !important; background:#f3ead6 !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; color:#110f0a !important; clip-path:polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 12px 100%, 0 calc(100% - 12px)) !important; transition:background-color 140ms ease-out !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch:is(:hover, :focus-visible) { background:#f7b83d !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch:focus-visible { outline:3px solid #110f0a !important; outline-offset:-6px !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch__label { font:400 clamp(19px, 1.6vw, 26px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#110f0a !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch__state { font:700 14px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:rgb(17 15 10 / .8) !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch__copy { display:flex !important; align-items:baseline !important; gap:10px !important; }
  .sx-berth:is([data-place], [data-operation="concourse"])${DESK} .sxb-launch svg { color:#110f0a !important; }
`;

const DOOR_ROOMS = [['contracts', 'dispatch-hall', '28% 12%'], ['market', 'trade-floor', '50% 6%'], ['shipworks', 'dry-dock', '22% 12%'], ['bar', 'bar-room', '30% 14%'], ['industry', 'works-floor', '50% 30%']]
  .map(([door, room, at]) => `${HUB} .sx-cc-door[data-cc-door="${door}"] { --room:url("${placeUrl(room)}"); --room-at:${at}; }`).join('\n');

const buildStyles = () => `
${DOOR_ROOMS}
@layer base {
${ANY} .sx-seller { display:flex; align-items:center; gap:16px; font:600 clamp(16px,1.5vw,24px)/1.25 var(--dp-face-read); color:#f6f1e4; }
${ANY} .sx-seller img { width:clamp(68px,9vw,154px); aspect-ratio:1; object-fit:cover; border-left:3px solid #f7b83d; }
${ANY} .sx-seller b { font:400 15px/1.2 var(--dp-face-stencil); color:#f7b83d; text-transform:uppercase; }
${ANY} .sx-seller p { margin:6px 0; }
${ANY} .sx-market-history { grid-column:1/-1; }
${ANY} .sx-market-history summary { display:list-item; cursor:pointer; padding:10px 0; color:#f3ead6; font:700 15px/1.2 var(--dp-face-read); }
${ANY} .sx-market-history:not([open]) > :not(summary) { display:none !important; }
@media (pointer:coarse) {
  ${ANY} .sx-trade .sx-trade__prices { display:none !important; }
  ${ANY} .sx-trade .sx-trade__words { gap:4px !important; flex-wrap:wrap !important; }
  ${ANY} .sx-trade .sx-trade__words button { min-width:44px !important; padding-inline:8px !important; }
  ${ANY} .sx-trade .so-trade-total { align-items:start !important; }
  ${ANY} .sx-trade { padding:4px !important; column-gap:10px !important; }
  ${ANY} .sx-mkt__quote > .sx-market-history { grid-row:6; }
}
${WIDE} {
  ${S} { --gut:clamp(24px, 2.8vw, 64px); isolation:isolate !important; background:#07090c !important; padding:0 var(--gut) !important; grid-template-rows:auto minmax(0, 1fr) auto !important; row-gap:0 !important; }
  ${S} :is(.sxb-berth__plate, .sxb-veil, .sxb-berth__world) { display:none !important; }
  ${S}::before, ${S}::after { display:none !important; }

  /* ── the name of the room ── */
  ${S} header.sxb-berth { padding:0 !important; margin:0 !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${S} .sx-dh { padding:clamp(14px, 2.9vh, 34px) 0 clamp(12px, 2.1vh, 24px) !important; align-items:flex-end !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${S} .sx-dh__where { gap:clamp(3px, .7vh, 8px) !important; }
  ${S} .sx-dh__station { font:400 clamp(15px, 1.2vw, 20px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f7b83d !important; }
  ${S} .sx-dh__door { font:400 clamp(44px, 5.2vw, 92px)/.86 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:-.01em !important; color:#f6f1e4 !important; text-shadow:0 2px 22px rgb(4 6 9 / .8) !important; }
  ${S} .sx-dh__purse { gap:8px !important; align-items:flex-end !important; }
  ${S} .sx-dh__credits { align-items:baseline !important; gap:12px !important; }
  ${S} .sx-dh__credits-k { font:600 15px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(243 234 214 / .84) !important; }
  ${S} .sx-dh__credits-v { font:400 clamp(28px, 2.7vw, 46px)/.9 var(--dp-face-stencil) !important; color:#f7b83d !important; text-shadow:0 2px 18px rgb(4 6 9 / .8) !important; }
  ${S} .sx-dh__vitals { font-size:15px !important; gap:4px 20px !important; }
  ${S} .sx-dh__vital { color:rgb(243 234 214 / .84) !important; font-size:15px !important; text-shadow:0 1px 10px rgb(4 6 9 / .9) !important; }
  ${S} .sx-dh__vital b { color:#fff !important; font-weight:700 !important; }

  /* ── the working plates ── */
  ${S} .dp-frame__body--station { min-height:0 !important; }
  ${S} #sx-panel { background:none !important; border:0 !important; box-shadow:none !important; padding:0 0 clamp(12px, 2vh, 22px) !important; }
  ${S} #sx-panel::before, ${S} #sx-panel::after { display:none !important; }

  /* ── the doors ── */
  ${S} footer.sxb-ops { position:relative !important; margin:0 calc(var(--gut) * -1) !important; padding:0 var(--gut) !important; min-height:clamp(58px, 7.4vh, 74px) !important; align-items:stretch !important; background:rgb(8 10 13 / .95) !important; border:0 !important; border-top:2px solid rgb(243 234 214 / .2) !important; box-shadow:none !important; border-radius:0 !important; }
  ${S} footer.sxb-ops::before, ${S} footer.sxb-ops::after { display:none !important; }
  ${S} :is(.of-facility-rail, .sxb-ops__dock, .sx-dock, .sx-dock__group) { align-items:stretch !important; height:auto !important; align-self:stretch !important; }
  ${S} :is(.of-facility-rail, .sx-dock, .sx-dock__group) { display:flex !important; gap:0 !important; padding:0 !important; margin:0 !important; background:none !important; border:0 !important; }
  ${S} .sxb-ops__dock { display:flex !important; }
  ${S} .sx-dock__group > li { display:flex !important; flex-wrap:nowrap !important; align-items:stretch !important; }
  ${S} .so-dock-indicator { display:none !important; }
  ${S} :is(.sx-tile, .sx-dock__back) { position:relative !important; height:auto !important; min-height:0 !important; min-width:0 !important; padding:0 clamp(14px, 1.7vw, 30px) !important; display:flex !important; align-items:center !important; gap:12px !important; background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; transform:none !important;
    font:400 clamp(16px, 1.35vw, 23px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:rgb(243 234 214 / .8) !important; }
  ${S} .sx-tile__label { display:flex !important; align-items:center !important; gap:10px !important; font:inherit !important; text-transform:inherit !important; color:inherit !important; }
  ${S} .sx-tile__label svg { display:none !important; }
  ${S} .sx-dock__back { padding-left:0 !important; flex:none !important; }
  ${S} .sx-dock__back-label { font:inherit !important; color:inherit !important; }
  ${S} :is(.sx-tile__key, .sx-dock__back-key) { min-width:26px !important; height:26px !important; padding:0 6px !important; display:grid !important; place-items:center !important; font:700 14px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; text-transform:none !important; color:rgb(243 234 214 / .86) !important; background:none !important; border:2px solid rgb(243 234 214 / .34) !important; border-radius:0 !important; box-shadow:none !important; opacity:1 !important; }
  /* the door you are standing in is painted; the others light along the sill as you reach for them */
  ${S} .sx-tile::after, ${S} .sx-dock__back::after { content:"" !important; position:absolute !important; left:0 !important; right:0 !important; top:-2px !important; bottom:auto !important; height:6px !important; width:auto !important; background:#f7b83d !important; opacity:1 !important; transform:none !important; scale:0 1 !important; transform-origin:0 50% !important; transition:scale 200ms cubic-bezier(.2, .9, .3, 1) !important; }
  ${S} :is(.sx-tile, .sx-dock__back):is(:hover, :focus-visible) { color:#fff !important; }
  ${S} :is(.sx-tile, .sx-dock__back):is(:hover, :focus-visible)::after { scale:1 1 !important; }
  ${S} .sx-tile.is-active { background:#f7b83d !important; color:#110f0a !important; }
  ${S} .sx-tile.is-active::after { scale:1 1 !important; }
  ${S} .sx-tile.is-active .sx-tile__key { color:#110f0a !important; border-color:#110f0a !important; }
  ${S} :is(.sx-tile, .sx-dock__back):focus-visible { outline:3px solid #fff !important; outline-offset:-5px !important; }
  ${S} .sx-tile__badge { position:static !important; order:3 !important; min-width:24px !important; height:24px !important; padding:0 6px !important; display:grid !important; place-items:center !important; font:800 14px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; color:#110f0a !important; background:#f7b83d !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
  ${S} .sx-tile__badge[hidden] { display:none !important; }
  ${S} .sx-tile.is-active .sx-tile__badge { background:#110f0a !important; color:#f7b83d !important; }
  /* shared words, rules and keys */
  ${S} #sx-panel :is(.k-caps:not(th, label, .sx-bar__keys, .sx-talk__keys, .sx-qty__k), .sx-sw-band__label) { font:400 15px/1.2 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:rgb(243 234 214 / .7) !important; border:0 !important; }

  /* ── MARKET: the exchange board and the weigh desk ── */
  ${S} .sx-mkt { background:none !important; border:0 !important; column-gap:clamp(14px, 1.4vw, 28px) !important; grid-template-columns:minmax(0, 40fr) minmax(0, 60fr) !important; }
  ${S} .sx-mkt__list { ${PLATE} padding:16px 20px !important; }
  ${S} .sx-mkt-browser { inset:auto !important; padding:0 !important; }
  ${S} .sx-mkt-browser > .k-caps { display:none !important; }
  ${S} .sx-mkt-browser__filters { gap:2px 16px !important; padding:0 !important; margin:0 0 10px !important; background:none !important; border:0 !important; }
  ${S} .sx-mkt-browser__filters .k-word { min-height:32px !important; padding:0 !important; background:none !important; border:0 !important; border-bottom:3px solid transparent !important; border-radius:0 !important; box-shadow:none !important; font-size:15px !important; font-weight:700 !important; color:rgb(243 234 214 / .76) !important; }
  ${S} .sx-mkt-browser__filters .k-word:hover { color:#fff !important; }
  ${S} .sx-mkt-browser__filters .k-word:is(.is-active, .is-on, [aria-pressed="true"], [aria-selected="true"], [aria-current="true"]) { color:#f7b83d !important; border-bottom-color:#f7b83d !important; }
  ${S} .sx-mkt-search { height:38px !important; background:rgb(243 234 214 / .07) !important; border:0 !important; border-bottom:2px solid rgb(243 234 214 / .3) !important; border-radius:0 !important; font-size:15px !important; }
  ${S} .sx-mkt-table { width:100% !important; }
  ${S} .sx-mkt__list .orr-extent { display:none !important; }
  ${S} .sx-mkt-table :is(td, th) { border-color:rgb(243 234 214 / .1) !important; }
  ${S} .sx-mkt-table th { font:600 14px/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(243 234 214 / .7) !important; }
  ${S} .sx-mkt-table .sx-mkt-row__commodity { white-space:nowrap !important; }
  ${S} .sx-mkt-table td { font-size:15px !important; padding-block:0 !important; height:clamp(40px, 5.4vh, 60px) !important; }
  ${S} .sx-mkt-table tbody tr:hover td { background:rgb(243 234 214 / .08) !important; }
  ${S} .sx-mkt-table tbody tr:is(.is-active, .is-selected, [aria-selected="true"], [aria-current="true"]) td { background:#f7b83d !important; box-shadow:none !important; }
  ${S} .sx-mkt-table tbody tr:is(.is-active, .is-selected, [aria-selected="true"], [aria-current="true"]) :is(td, td *) { color:#110f0a !important; }

  ${S} .k-panel.sx-mkt.orr-market > .sx-mkt__stage { ${PLATE} margin:0 !important; padding:clamp(14px, 2vh, 26px) clamp(20px, 2vw, 34px) !important; display:flex !important; flex-direction:column !important; gap:clamp(9px, 1.45vh, 22px) !important; overflow:hidden auto !important; }
  ${S} .sx-mkt__stage > .sx-mkt__analysis { width:100% !important; max-width:none !important; flex:none !important; padding:0 !important; min-height:0 !important; overflow:visible !important; }
  ${S} .sx-mkt__quote { width:auto !important; max-width:none !important; margin-right:0 !important; grid-template-columns:clamp(84px, 8vw, 132px) minmax(0, 1fr) auto !important; column-gap:20px !important; }
  ${S} .sx-mkt__specimen, ${S} .sx-mkt__specimen .sf-thumb { width:clamp(84px, 8vw, 132px) !important; height:clamp(84px, 8vw, 132px) !important; }
  ${S} .sx-mkt__specimen .sf-thumb { background:radial-gradient(circle at 50% 38%, rgb(247 184 61 / .24), rgb(243 234 214 / .05) 70%) !important; border:0 !important; border-radius:0 !important; display:grid !important; place-items:center !important; }
  ${S} .sx-mkt__specimen .sf-thumb__img { width:88% !important; height:88% !important; }
  ${S} .sx-mkt-title { font:400 clamp(32px, 3.3vw, 56px)/.92 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; }
  ${S} .sx-mkt-title .sf-entity-link { font:inherit !important; color:inherit !important; text-transform:inherit !important; padding:0 !important; }
  ${S} .sx-mkt__hero { text-align:right !important; }
  ${S} .sx-mkt__hero .k-hero__n { font:400 clamp(44px, 5vw, 88px)/.86 var(--dp-face-stencil) !important; color:#f7b83d !important; justify-content:flex-end !important; }
  ${S} .sx-mkt__hero .k-hero__w { font-size:15px !important; color:rgb(243 234 214 / .78) !important; }
  ${S} .sx-mkt-instrument__plot { background:rgb(243 234 214 / .045) !important; border:0 !important; border-bottom:2px solid rgb(243 234 214 / .24) !important; border-radius:0 !important; box-shadow:none !important; }

  ${S} .sx-mkt__stage > .sx-mkt__decision { flex:none !important; order:-1 !important; padding:0 !important; }

  /* the weigh desk: how many, what it comes to, and the key */
  ${S} .sx-mkt__stage > .sx-mkt__console { order:3 !important; margin:auto 0 0 !important; padding:clamp(10px, 1.5vh, 20px) 0 0 !important; border:0 !important; border-top:2px solid rgb(243 234 214 / .2) !important; overflow:visible !important; }
  ${S} .sx-trade { display:grid !important; grid-template-columns:minmax(0, 1.05fr) minmax(0, .8fr) minmax(0, .8fr) !important; grid-template-rows:auto !important; gap:clamp(10px, 1.7vh, 18px) clamp(18px, 2vw, 34px) !important; align-items:end !important; padding:0 !important; background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
  ${S} .sx-trade > .sx-qty { grid-column:1 !important; grid-row:1 !important; align-self:end !important; }
  ${S} .sx-trade > .so-trade-total { grid-column:2 / -1 !important; grid-row:1 !important; display:grid !important; grid-template-columns:auto minmax(0, 1fr) minmax(0, 1fr) !important; grid-template-rows:auto auto !important; gap:2px clamp(18px, 2vw, 34px) !important; align-items:end !important; }
  ${S} .so-trade-total > .sx-trade__prices { grid-column:1 !important; grid-row:1 / -1 !important; align-self:end !important; margin:0 !important; gap:0 !important; grid-template-columns:auto auto !important; }
  ${S} .so-trade-total > span { grid-column:2 !important; grid-row:1 !important; font-size:14px !important; }
  ${S} .so-trade-total > strong { grid-column:2 !important; grid-row:2 !important; font:400 clamp(26px, 2.3vw, 38px)/1 var(--dp-face-stencil) !important; color:#f6f1e4 !important; white-space:nowrap !important; }
  ${S} .so-trade-total > strong * { font:inherit !important; }
  ${S} .so-trade-total > .orr-mkt-holdarc { grid-column:3 !important; grid-row:1 / -1 !important; align-self:end !important; justify-self:end !important; font-size:15px !important; }
  ${S} .sx-trade__prices > * { min-height:58px !important; padding:9px 16px !important; border:2px solid rgb(243 234 214 / .28) !important; border-radius:0 !important; background:none !important; box-shadow:none !important; }
  ${S} .sx-trade__prices > * + * { margin-left:-2px !important; }
  ${S} .sx-trade__prices :is(dt, dd) { font-size:15px !important; }
  ${S} .sx-trade > .sx-trade__words { grid-column:1 / -1 !important; grid-row:3 !important; display:grid !important; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) !important; gap:14px !important; width:100% !important; margin:0 !important; padding:0 !important; background:none !important; border:0 !important; }
  ${S} .sx-trade__words > li { display:block !important; }
  ${S} .sx-trade__words > li:only-child { grid-column:1 / -1 !important; }
  ${S} .sx-trade__words .k-word { width:100% !important; height:clamp(50px, 6.7vh, 74px) !important; min-height:0 !important; border-radius:0 !important; box-shadow:none !important; font:400 clamp(22px, 1.9vw, 32px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; }
  ${S} .sx-trade__words .k-word > .orr-lampkey__word { font:inherit !important; text-transform:inherit !important; letter-spacing:0 !important; }
  ${S} .sx-trade__words .k-word > .orr-lampkey__rim { display:none !important; }
  ${S} .sx-trade__words .k-word:not(.k-word--primary) { background:none !important; border:2px solid rgb(243 234 214 / .4) !important; color:#f3ead6 !important; }
  ${S} .sx-trade__words .k-word:not(.k-word--primary):hover { background:#f3ead6 !important; color:#110f0a !important; }

  /* ── JOBS: the board and the ticket ── */
  ${S} .sx-ct { column-gap:clamp(14px, 1.4vw, 28px) !important; grid-template-columns:clamp(320px, 27vw, 460px) minmax(0, 1fr) !important; background:none !important; }
  ${S} .sx-ct__hang { ${PLATE} padding:16px 20px !important; }
  ${S} .sx-ct__hang > .k-caps:first-child { padding:0 0 8px !important; margin:0 !important; color:#f7b83d !important; }
  ${S} .sx-ct-dispatch__label { display:none !important; }
  ${S} .sx-ct__rows { gap:0 !important; padding:0 !important; }
  ${S} .sx-ct-row { padding:clamp(8px, 1.3vh, 13px) 12px !important; background:none !important; border:0 !important; border-top:2px solid rgb(243 234 214 / .13) !important; border-radius:0 !important; box-shadow:none !important; }
  ${S} .sx-ct-row__title { font-size:17px !important; line-height:1.25 !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${S} .sx-ct-row__title :is(small, .k-t-fine, .k-caps) { font-size:14px !important; }
  ${S} .sx-ct-row__rew { font:400 17px/1.1 var(--dp-face-stencil) !important; color:#f7b83d !important; }
  ${S} .sx-ct-row:hover { background:rgb(243 234 214 / .09) !important; }
  ${S} .sx-ct-row:is(.is-active, .is-selected) { background:#f7b83d !important; }
  ${S} .sx-ct-row:is(.is-active, .is-selected) :is(*, .sx-ct-row__title, .sx-ct-row__rew) { color:#110f0a !important; }
  ${S} .sx-job { padding:12px 14px !important; background:rgb(243 234 214 / .08) !important; border:0 !important; border-left:6px solid #f7b83d !important; border-radius:0 !important; box-shadow:none !important; }
  ${S} .sx-job__title { font-size:16px !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${S} .sx-job__meta { font-size:14px !important; color:rgb(243 234 214 / .76) !important; }
  ${S} .sx-ct__dossier { background:none !important; padding:0 !important; border:0 !important; }
  /* a new pilot's first board is empty: its words hang on a plate, not across the notes on the wall */
  ${S} .sx-ct__dossier > .sf-state { ${PLATE} box-sizing:border-box !important; width:min(100%, 560px) !important; margin:clamp(60px, 15vh, 190px) auto 0 !important; padding:clamp(20px, 3vh, 34px) clamp(22px, 2.2vw, 40px) !important; border-top:4px solid #f7b83d !important; }
  ${S} .sx-ct__board:has(> .sf-state) { flex:0 0 auto !important; height:auto !important; min-height:0 !important; max-height:none !important; overflow:visible !important; }
  ${S} .sx-ct__board > .sf-state { margin:0 !important; padding:4px 0 6px !important; }
  ${S} .sx-ct__board > .sf-state .sf-state__head { margin:4px 0 6px !important; font-size:clamp(19px, 1.65vw, 30px) !important; line-height:1.12 !important; }
  /* both empty plates offer the Chart: the board's copy goes while the brief's is on the glass */
  ${S}:has(.sx-ct__dossier > .sf-state .sf-state__verb) .sx-ct__board > .sf-state .sf-state__verb { display:none !important; }
  ${S} .sx-dossier { ${PLATE} inset:auto !important; margin:0 !important; height:100% !important; box-sizing:border-box !important; padding:clamp(18px, 3vh, 34px) clamp(20px, 2.2vw, 40px) !important; column-gap:clamp(20px, 2.4vw, 44px) !important; }
  ${S} .sx-dossier > .k-caps { color:#f7b83d !important; }
  ${S} .sx-dossier__title { font:400 clamp(28px, 2.7vw, 48px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; text-wrap:balance !important; }
  ${S} .sx-dossier__title .sf-entity-link { font:inherit !important; color:inherit !important; text-transform:inherit !important; padding:0 !important; }
  ${S} .sx-dossier__client { font-size:16px !important; color:rgb(243 234 214 / .8) !important; }
  ${S} .sx-dossier__reward .orr-counter { color:#f7b83d !important; font-weight:800 !important; }
  ${S} .sx-dossier__reward .k-hero__n, ${S} .sx-dossier__reward .k-hero__n * { font-family:var(--dp-face-stencil) !important; font-weight:400 !important; }
  ${S} .sx-dossier__reward .k-hero__n { font-size:clamp(44px, 5vw, 86px) !important; height:1em !important; line-height:1 !important; }
  ${S} .sx-dossier__reward .k-hero__n .orr-counter__digit { width:.74em !important; text-align:center !important; }
  ${S} .sx-dossier__reward > :last-child { font-size:15px !important; }
  ${S} .sx-dossier__terms > li { font-size:16px !important; }
  ${S} .sx-dossier__terms .sx-term__v { font-size:16px !important; font-weight:700 !important; }
  ${S} .orr-ct-route { background:rgb(4 6 9 / .55) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
  ${S} .sx-ct-tether { display:none !important; }
  ${S} .sx-dossier__foot > li { flex:1 1 auto !important; }
  ${S} .sx-ct-commit { width:100% !important; height:clamp(58px, 8vh, 80px) !important; border-radius:0 !important; box-shadow:none !important; border:0 !important; outline-offset:-6px !important; }
  ${S} .sx-ct-commit .orr-lampkey__word { font:400 clamp(26px, 2.3vw, 38px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; }
  ${S} .sx-ct-commit > :not(.orr-lampkey__word) { display:none !important; }

  /* ── SHIPYARD: the ship stands in the dry dock, not in a black box ── */
  ${S} .sx-sw__stage { background:none !important; border:0 !important; box-shadow:none !important; }
  ${S} .sx-sw__stage::before, ${S} .sx-sw__stage::after { display:none !important; }
  ${S} .sx-seg { gap:18px !important; padding:0 !important; background:none !important; border:0 !important; }
  ${S} .sx-seg__btn:not(.sx-trade__go) { min-height:32px !important; padding:0 !important; background:none !important; border:0 !important; border-bottom:3px solid transparent !important; border-radius:0 !important; box-shadow:none !important; font-size:17px !important; font-weight:700 !important; color:rgb(243 234 214 / .76) !important; }
  ${S} .sx-seg__btn:not(.sx-trade__go):is(.is-on, [aria-pressed="true"]) { color:#f7b83d !important; border-bottom-color:#f7b83d !important; }
  ${S} .sx-sw-row { background:rgb(243 234 214 / .06) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; font-size:15px !important; }
  ${S} .sx-sw-row:hover { background:rgb(243 234 214 / .12) !important; }
  ${S} .sx-sw-row:is(.is-active, .is-selected) { background:#f7b83d !important; }
  ${S} .sx-sw-row:is(.is-active, .is-selected) :not(svg, svg *) { color:#110f0a !important; }
  ${S} .sx-rig-fit__open, ${S} .sx-sw-rack__verbs button { min-height:40px !important; background:none !important; border:2px solid rgb(243 234 214 / .34) !important; border-radius:0 !important; box-shadow:none !important; font-size:15px !important; font-weight:700 !important; }
  ${S} .sx-sw-rack__verbs button { height:auto !important; padding:9px 14px !important; }
  ${S} :is(.sx-rig-fit__open, .sx-sw-rack__verbs button):is(:hover, :focus-visible) { background:#f3ead6 !important; color:#110f0a !important; }
  ${S} .orr-hull__pool { background:radial-gradient(46% 50% at 50% 56%, rgb(5 8 12 / .82), rgb(5 8 12 / .62) 55%, transparent) !important; }
  ${S} .sx-sw__rail { ${PLATE} }
  ${S} .sx-sw__stats { ${PLATE} }
  ${S} .sx-sw__side { ${PLATE} }
  ${S} .sx-sw__nameplate { background:none !important; border:0 !important; box-shadow:none !important; padding:6px 0 0 !important; }
  ${S} .sx-sw__nameplate :is(.sx-sw__name, .sx-sw__crestLine h2, .sx-sw__crestLine strong) { font:400 clamp(30px, 3vw, 50px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#f6f1e4 !important; }
  ${S} .sx-sw__model { font-size:16px !important; font-weight:700 !important; color:#8fe6ff !important; }
  ${S} .orr-sw-node { background:rgb(8 10 13 / .88) !important; border:0 !important; border-radius:0 !important; box-shadow:inset 0 -3px 0 rgb(243 234 214 / .26) !important; transition:box-shadow 140ms ease-out, background-color 140ms ease-out !important; }
  ${S} .orr-sw-node:is(:hover, :focus-within, .is-hot, .is-active) { background:rgb(17 21 27 / .96) !important; box-shadow:inset 0 -3px 0 #f7b83d !important; }
  ${S} .sx-sw-verbs { background:none !important; border:0 !important; box-shadow:none !important; gap:12px !important; }
  ${S} .sx-sw-verb { min-height:42px !important; padding:0 18px !important; background:rgb(8 10 13 / .9) !important; border:2px solid rgb(243 234 214 / .34) !important; border-radius:0 !important; box-shadow:none !important; font-size:16px !important; font-weight:700 !important; color:#f3ead6 !important; }
  ${S} .sx-sw-verb:is(:hover, :focus-visible) { background:#f3ead6 !important; color:#110f0a !important; }

  /* ── PEOPLE: somebody across the table ── */
  ${S} .sx-bar { background:none !important; column-gap:clamp(16px, 1.8vw, 34px) !important; }
  ${S} .sx-bar__hang { background:none !important; border:0 !important; gap:14px !important; padding:0 !important; }
  ${S} .sx-bar__rail, ${S} .sx-bar__leads { ${PLATE} padding:14px 18px 16px !important; margin:0 !important; }
  ${S} .sx-bar__leads { margin-top:auto !important; }
  ${S} .sx-bar__rows { gap:0 !important; }
  ${S} .sx-bar-row { min-height:clamp(38px, calc(9vh - 28px), 58px) !important; padding:6px 12px !important; background:none !important; border:0 !important; border-top:2px solid rgb(243 234 214 / .13) !important; border-radius:0 !important; box-shadow:none !important; font-size:17px !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${S} .sx-bar-row :is(small, span) { font-size:14px !important; color:rgb(243 234 214 / .72) !important; }
  ${S} .sx-bar-row:hover { background:rgb(243 234 214 / .09) !important; }
  ${S} .sx-bar-row.is-active { background:#f7b83d !important; }
  ${S} .sx-bar-row.is-active, ${S} .sx-bar-row.is-active * { color:#110f0a !important; }
  ${S} .sx-lead { background:none !important; border:0 !important; border-top:2px solid rgb(243 234 214 / .13) !important; border-radius:0 !important; box-shadow:none !important; font-size:15px !important; padding-block:8px !important; }
  ${S} .sx-bar__stage { background:none !important; border:0 !important; scrollbar-width:none !important; }
  ${S} .sx-talk { grid-template-columns:minmax(0, 1.02fr) minmax(0, 1fr) !important; background:none !important; border:0 !important; padding:0 !important; inset:auto !important; }
  ${S} .sx-talk__id { ${PLATE} padding:22px 26px !important; }
  ${S} .sx-talk__role { color:#f7b83d !important; font:400 16px/1.2 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; border:0 !important; padding:0 !important; margin:0 0 8px !important; }
  ${S} .sx-talk__name { font:400 clamp(38px, 3.8vw, 66px)/.92 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; }
  ${S} .sx-talk__memory { font-size:18px !important; line-height:1.4 !important; }
  ${S} .sx-talk__avatar { width:calc(100% + 40px) !important; height:clamp(420px, 68vh, 760px) !important; aspect-ratio:auto !important; margin-left:-40px !important; background:none !important; border:0 !important; box-shadow:none !important; }
  ${S} .sx-talk__avatar .sx-portrait { width:100% !important; height:100% !important; object-fit:cover !important; object-position:50% 18% !important; border:0 !important; filter:contrast(1.04) !important;
    -webkit-mask-image:radial-gradient(62% 60% at 52% 44%, #000 52%, transparent 100%) !important; mask-image:radial-gradient(62% 60% at 52% 44%, #000 52%, transparent 100%) !important; }
  ${S} .sx-choice { min-height:clamp(46px, 6.2vh, 60px) !important; padding:0 16px 0 58px !important; background:rgb(8 10 13 / .9) !important; border:0 !important; border-radius:0 !important; box-shadow:inset 6px 0 0 rgb(243 234 214 / .3) !important; font-size:17px !important; font-weight:700 !important; color:#f6f1e4 !important; }
  ${S} .sx-choice:is(.is-current, :hover, :focus-visible) { background:#f7b83d !important; color:#110f0a !important; box-shadow:none !important; }
  ${S} .sx-choice:is(.is-current, :hover, :focus-visible) > :not(kbd, .sx-choice__key, [class*="key"]) { color:#110f0a !important; }
  ${S} .sx-bar-offer { ${PLATE} padding:14px 20px !important; }
  ${S} .sx-bar-offer li { font-size:16px !important; }

  /* ── FACTIONS: the powers' marks hang in the reception hall ── */
  ${S} .sx-fac { background:none !important; border:0 !important; column-gap:clamp(14px, 1.4vw, 28px) !important; grid-template-columns:clamp(264px, 19.5vw, 360px) minmax(0, 1fr) !important; }
  ${S} .sx-fac__rail { ${PLATE} padding:16px 20px !important; }
  ${S} .sx-fac__rail > .k-caps { padding:0 0 10px !important; margin:0 !important; color:#f7b83d !important; }
  ${S} .sx-fac__rows { gap:0 !important; }
  ${S} .sx-fac-row { min-height:clamp(34px, 4.5vh, 48px) !important; padding:4px 12px !important; background:none !important; border:0 !important; border-top:1px solid rgb(243 234 214 / .13) !important; border-radius:0 !important; box-shadow:none !important; font-size:16px !important; font-weight:700 !important; color:#f3ead6 !important; }
  ${S} .sx-fac-row > * { font-size:16px !important; color:inherit !important; }
  ${S} .sx-fac-row .sx-fac-row__tier { font:400 17px/1 var(--dp-face-stencil) !important; }
  ${S} .sx-fac-row:hover { background:rgb(243 234 214 / .09) !important; }
  ${S} .sx-fac-row:is(.is-active, .is-selected) { background:#f7b83d !important; }
  ${S} .sx-fac-row:is(.is-active, .is-selected), ${S} .sx-fac-row:is(.is-active, .is-selected) * { color:#110f0a !important; }
  ${S} .sx-fac__stage { background:none !important; border:0 !important; padding:0 !important; column-gap:clamp(14px, 1.4vw, 28px) !important; grid-template-columns:minmax(0, 1fr) clamp(480px, 34vw, 700px) !important; overflow:hidden !important; }
  ${S} .orr-fac-orbit { background:radial-gradient(closest-side, rgb(5 7 10 / .92) 62%, rgb(5 7 10 / .66) 82%, transparent) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; align-self:stretch !important; position:relative !important; height:100% !important; max-height:none !important; min-height:0 !important; }
  ${S} .orr-fac-orbit .orr-crest__name { font:700 14px/1.05 var(--dp-face-read, "Instrument Sans"), sans-serif !important; letter-spacing:0 !important; }
  ${S} .orr-fac-orbit .orr-crest__rep { font:400 15px/1.05 var(--dp-face-stencil) !important; color:#f7b83d !important; }
  ${S} .orr-fac-orbit .orr-crest { transition:scale 160ms cubic-bezier(.2, 1.4, .4, 1) !important; }
  ${S} .orr-fac-orbit .orr-crest:is(:hover, :focus-visible) { scale:1.16 !important; }
  ${S} .sx-fac-reading { ${PLATE} height:100% !important; max-height:none !important; box-sizing:border-box !important; margin:0 !important; padding:clamp(18px, 3vh, 32px) clamp(20px, 2.2vw, 40px) !important; overflow:hidden auto !important; }
  ${S} .sx-fac-overview > .k-caps { color:#f7b83d !important; }
  ${S} .sx-fac-ident__name, ${S} .sx-fac-ident__name .sf-entity-link { font:400 clamp(30px, 3vw, 54px)/.96 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; padding:0 !important; }
  ${S} .sx-fac-ident__name { margin:6px 0 10px !important; }
  ${S} .sx-fac-ident__flag { font-size:16px !important; color:rgb(243 234 214 / .84) !important; }
  ${S} .sx-fac-heroes .k-hero__n { font:400 clamp(44px, 4.6vw, 80px)/.9 var(--dp-face-stencil) !important; color:#f7b83d !important; }
  ${S} .sx-fac-heroes .k-hero__w { font-size:16px !important; color:rgb(243 234 214 / .84) !important; }
  ${S} .sx-fac__detail :is(p, li, span, summary):not(.k-caps, svg *) { font-size:15px !important; }
  ${S} .sx-fac-crest { opacity:.11 !important; }

  /* ── INDUSTRY: the works order at the furnace ── */
  ${S} .sx-ind { background:none !important; border:0 !important; column-gap:clamp(14px, 1.4vw, 28px) !important; grid-template-columns:clamp(300px, 24vw, 400px) minmax(0, 1fr) !important; }
  ${S} .sx-ind__list { ${PLATE} padding:16px 18px !important; height:100% !important; box-sizing:border-box !important; }
  ${S} .sx-ind-process__head { display:flex !important; flex-wrap:wrap !important; gap:2px 12px !important; align-items:baseline !important; font:400 19px/1.1 var(--dp-face-stencil) !important; color:#f7b83d !important; padding:0 0 8px !important; }
  ${S} .sx-ind-process__head > span { margin:0 !important; padding:0 !important; background:none !important; border:0 !important; font:600 14px/1.2 var(--dp-face-read, "Instrument Sans"), sans-serif !important; letter-spacing:0 !important; text-transform:none !important; color:rgb(243 234 214 / .78) !important; }
  ${S} .sx-ind-process__head > span::before { content:none !important; }
  ${S} .sx-ind__list .k-row { background:none !important; border:0 !important; border-top:1px solid rgb(243 234 214 / .13) !important; border-radius:0 !important; box-shadow:none !important; font-size:16px !important; font-weight:700 !important; opacity:1 !important; }
  ${S} .sx-ind__list .k-row > :not(svg, .sf-thumb) { opacity:1 !important; }
  ${S} .sx-ind__list .k-row .k-name { font-size:16px !important; color:#f3ead6 !important; }
  ${S} .sx-ind__list .k-row:hover { background:rgb(243 234 214 / .09) !important; }
  ${S} .sx-ind__list .k-row:is(.is-active, .is-selected, [aria-pressed="true"], [aria-selected="true"], [aria-current="true"]) { background:#f7b83d !important; }
  ${S} .sx-ind__list .k-row:is(.is-active, .is-selected, [aria-pressed="true"], [aria-selected="true"], [aria-current="true"]) :not(svg, svg *, img) { color:#110f0a !important; }
  ${S} .sx-ind__stage { background:none !important; border:0 !important; padding:0 !important; overflow:hidden auto !important; }
  ${S} .sx-fab { ${PLATE} width:100% !important; max-width:none !important; min-height:100% !important; box-sizing:border-box !important; padding:clamp(18px, 3vh, 32px) clamp(20px, 2.2vw, 40px) !important; }
  ${S} .sx-fab::before, ${S} .sx-fab::after { display:none !important; }
  ${S} .sx-fab-head__cat { color:#f7b83d !important; }
  ${S} .sx-fab-head__name, ${S} .sx-fab-head__name * { font:400 clamp(34px, 3.5vw, 62px)/.94 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; padding:0 !important; }
  ${S} .sx-fab-head__desc { font-size:17px !important; max-width:62ch !important; color:rgb(243 234 214 / .86) !important; }
  ${S} .sx-fab-head__thumb, ${S} .sx-fab-head__thumb .sf-thumb__img { width:clamp(92px, 8.4vw, 136px) !important; height:clamp(92px, 8.4vw, 136px) !important; }
  ${S} .sx-fab-head__thumb { background:radial-gradient(circle at 50% 38%, rgb(247 184 61 / .24), rgb(243 234 214 / .05) 70%) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
  ${S} .orr-chain__name { font-size:18px !important; font-weight:700 !important; }
  ${S} :is(.orr-chain__count, .orr-chain__yard, .orr-chain__unit) { font-size:15px !important; }
  ${S} .sx-fab-build { border-radius:0 !important; box-shadow:none !important; }
  ${S} .sx-fab-into { border-color:rgb(243 234 214 / .2) !important; }
  ${S} .sx-fab-into__list :is(button, a, li > div) { background:rgb(243 234 214 / .06) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; font-size:15px !important; }
  ${S} .sx-fab-into__list :is(button, a):hover { background:rgb(243 234 214 / .14) !important; }

  /* ── LEDGER: the book open on the counting-house desk ── */
  ${S} .sx-ledger { background:none !important; border:0 !important; display:grid !important; grid-template-columns:minmax(0, 43fr) minmax(0, 57fr) !important; column-gap:clamp(14px, 1.4vw, 28px) !important; align-items:start !important; }
  ${S} .sx-ledger > .st-ledger { ${PLATE} position:relative !important; inset:auto !important; width:auto !important; max-width:none !important; height:auto !important; max-height:100% !important; box-sizing:border-box !important; padding:clamp(18px, 3vh, 32px) clamp(20px, 2.2vw, 36px) !important; overflow:hidden auto !important; }
  ${S} .sx-ledger > .sx-ledger__right { position:relative !important; inset:auto !important; width:auto !important; height:auto !important; gap:clamp(12px, 1.8vh, 20px) !important; }
  ${S} .st-ledger > .st-sub-h { font:400 clamp(28px, 2.7vw, 48px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; margin:0 0 12px !important; }
  ${S} .st-ledger > p { font-size:16px !important; line-height:1.45 !important; color:rgb(243 234 214 / .84) !important; }
  ${S} .st-ledger-board-head { font:400 17px/1.2 var(--dp-face-stencil) !important; color:#f7b83d !important; background:none !important; border:0 !important; padding:0 !important; }
  ${S} .st-ledger-board > p:not(.st-ledger-board-head) { font-size:15px !important; color:rgb(243 234 214 / .8) !important; }
  ${S} .orr-ledger-tape, ${S} .orr-ledger-purse, ${S} .sx-ledger .dust-em { ${PLATE} margin:0 !important; }
  ${S} .sx-ledger .dust-em { padding:clamp(14px, 2.2vh, 24px) clamp(18px, 1.8vw, 30px) !important; }
  ${S} .dust-em__head { font:400 20px/1.1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f7b83d !important; }
  ${S} :is(.dust-em__note, .dust-em__label, .dust-em__foot) { font-size:15px !important; }
  ${S} .dust-em__fig { white-space:nowrap !important; font:400 clamp(16px, 1.22vw, 24px)/1.1 var(--dp-face-stencil) !important; color:#f6f1e4 !important; }
  ${S} .dust-em__bar { height:6px !important; border-radius:0 !important; }
}

/* ── THE HUB: the station itself, and four doors into it ── */
${WIDE} {
  ${H} { --gut:clamp(24px, 2.8vw, 64px); padding:0 var(--gut) clamp(14px, 2.2vh, 26px) !important; }
  ${H}::before, ${H}::after { display:none !important; }
  ${H} .sxb-veil { background:linear-gradient(180deg, rgb(5 7 10 / .88) 0%, rgb(5 7 10 / .62) 20%, rgb(5 7 10 / .1) 42%, transparent 58%, rgb(5 7 10 / .72) 100%) !important; opacity:1 !important; }
  ${H} .sx-concourse { gap:0 !important; padding:clamp(16px, 3.4vh, 40px) 0 0 !important; }
  ${H} :is(.sx-cc__hero, .sf-journal-strip, .sx-cc__service) { background:none !important; border:0 !important; box-shadow:none !important; border-radius:0 !important; padding:0 !important; }
  ${H} .sx-cc__hero { align-items:flex-start !important; }
  ${H} .sx-cc__eyebrow, ${H} .sx-cc__eyebrow .sf-entity-link { font:400 clamp(15px, 1.2vw, 20px)/1.1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f7b83d !important; }
  ${H} .sx-cc__name, ${H} .sx-cc__name .sf-entity-link { font:400 clamp(54px, 6.6vw, 118px)/.88 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:-.01em !important; color:#f6f1e4 !important; padding:0 !important; }
  ${H} .sx-cc__name { margin:6px 0 clamp(8px, 1.5vh, 16px) !important; text-shadow:0 2px 26px rgb(4 6 9 / .7) !important; }
  ${H} .sx-cc__note { font-size:clamp(16px, 1.25vw, 20px) !important; line-height:1.45 !important; max-width:52ch !important; color:rgb(243 234 214 / .9) !important; }
  ${H} .sx-cc__purse { background:none !important; border:0 !important; box-shadow:none !important; padding:0 !important; gap:8px !important; align-items:flex-end !important; }
  ${H} .sx-cc__credits { align-items:baseline !important; gap:12px !important; }
  ${H} .sx-cc__credits-k { font-size:15px !important; color:rgb(243 234 214 / .84) !important; }
  ${H} .sx-cc__credits-v { font:400 clamp(28px, 2.7vw, 46px)/.9 var(--dp-face-stencil) !important; color:#f7b83d !important; }
  ${H} .sx-cc__vital { font-size:15px !important; color:rgb(243 234 214 / .84) !important; }
  ${H} .sx-cc__vital b { color:#fff !important; }
  ${H} .sf-journal-strip { margin-top:clamp(12px, 2vh, 22px) !important; }
  ${H} .sf-journal-strip > * { font-size:16px !important; font-weight:700 !important; color:#f7b83d !important; }
  ${H} .sx-cc__news { box-sizing:border-box !important; width:fit-content !important; max-width:min(100%, 860px) !important; margin-top:clamp(10px, 1.6vh, 18px) !important; padding:10px 12px 10px 18px !important; gap:18px !important; background:rgb(8 10 13 / .88) !important; border:0 !important; border-left:6px solid #f7b83d !important; border-radius:0 !important; box-shadow:none !important; }
  ${H} .sx-cc__news-tag { display:none !important; }
  ${H} .sx-cc__news-text { font-size:16px !important; color:rgb(243 234 214 / .84) !important; }
  ${H} .sx-cc__news-text strong { color:#f6f1e4 !important; }
  ${H} .sx-cc__teach-x { background:none !important; border:0 !important; box-shadow:none !important; font-size:15px !important; color:rgb(243 234 214 / .8) !important; }
  ${H} .sx-cc__spacer { flex:1 1 0 !important; min-height:0 !important; height:auto !important; }
  ${H} .sx-cc__lower { gap:clamp(12px, 1.9vh, 20px) !important; }
  ${H} .sx-cc-svc__items { gap:10px !important; padding:0 !important; }
  ${H} .sx-cc-svc__top:empty { display:none !important; }
  ${H} .sx-cc-svc__item { min-height:42px !important; padding:0 16px !important; background:rgb(8 10 13 / .88) !important; border:2px solid rgb(243 234 214 / .3) !important; border-radius:0 !important; box-shadow:none !important; }
  ${H} .sx-cc-svc__item > * { font-size:16px !important; color:#f3ead6 !important; }
  ${H} .sx-cc-svc__item.is-needed { border-color:#f7b83d !important; }
  ${H} .sx-cc-svc__item:is(:hover, :focus-visible):not([disabled]) { background:#f3ead6 !important; }
  ${H} .sx-cc-svc__item:is(:hover, :focus-visible):not([disabled]) > * { color:#110f0a !important; }

  /* each door is a look into its own room */
  ${H} .sx-cc__doors { grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)) !important; gap:clamp(10px, 1.1vw, 20px) !important; }
  ${H} .sx-cc-door { position:relative !important; isolation:isolate !important; overflow:hidden !important; min-height:clamp(150px, 24.5vh, 270px) !important; padding:14px 18px 16px !important; display:flex !important; flex-direction:column !important; justify-content:flex-end !important; gap:6px !important; background:#0b0e12 !important; border:0 !important; border-radius:0 !important; box-shadow:0 18px 36px rgb(0 0 0 / .5) !important; color:#f6f1e4 !important; text-align:left !important; }
  ${H} .sx-cc-door::before { content:"" !important; display:block !important; position:absolute !important; inset:0 !important; width:auto !important; height:auto !important; z-index:-2 !important; background:var(--room, none) var(--room-at, 50% 30%) / cover no-repeat !important; opacity:1 !important; transform:none !important; }
  ${H} .sx-cc-door::after { content:"" !important; display:block !important; position:absolute !important; inset:0 !important; width:auto !important; height:auto !important; z-index:-1 !important; background:linear-gradient(180deg, rgb(6 8 11 / .1) 0%, rgb(6 8 11 / .3) 40%, rgb(6 8 11 / .93) 100%) !important; opacity:1 !important; transform:none !important; box-shadow:inset 0 0 0 0 #f7b83d !important; transition:box-shadow 160ms ease-out !important; }
  ${H} .sx-cc-door:is(:hover, :focus-visible)::after { box-shadow:inset 0 -8px 0 0 #f7b83d !important; }
  ${H} .sx-cc-door:focus-visible { outline:4px solid #fff !important; outline-offset:-4px !important; }
  ${H} .sx-cc-door__head { gap:12px !important; align-items:center !important; }
  ${H} .sx-cc-door__title { font:400 clamp(25px, 2.3vw, 40px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; }
  ${H} .sx-cc-door__title > span { font:inherit !important; color:inherit !important; text-transform:inherit !important; }
  ${H} .sx-cc-door__title svg { display:none !important; }
  ${H} .sx-cc-door__key { min-width:30px !important; height:30px !important; font-size:15px !important; background:rgb(8 10 13 / .7) !important; border:2px solid rgb(243 234 214 / .5) !important; border-radius:0 !important; box-shadow:none !important; color:#f6f1e4 !important; }
  ${H} .sx-cc-door__badge { min-width:28px !important; height:28px !important; display:grid !important; place-items:center !important; font:800 15px/1 var(--dp-face-read, "Instrument Sans"), sans-serif !important; background:#f7b83d !important; color:#110f0a !important; border:0 !important; border-radius:0 !important; }
  ${H} .sx-cc-door__summary { min-height:2.7em !important; font-size:15px !important; line-height:1.35 !important; color:rgb(243 234 214 / .9) !important; }
  ${H} footer.sxb-ops { margin-top:clamp(12px, 1.9vh, 20px) !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; min-height:0 !important; }
  ${H} footer.sxb-ops::before, ${H} footer.sxb-ops::after { display:none !important; }
}
${WIDE} { ${KEYS} }
}
${WIDE} {
  html:not(.sf-reduce-motion) ${H} .sx-cc-door::before { transition:scale 700ms cubic-bezier(.16, .8, .3, 1); }
  html:not(.sf-reduce-motion) ${H} .sx-cc-door:is(:hover, :focus-visible)::before { scale:1.08; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${H} .sx-cc-door { animation:sf-door-up 420ms cubic-bezier(.2, .9, .3, 1) backwards; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${H} .sx-cc-door:nth-child(1) { animation-delay:120ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${H} .sx-cc-door:nth-child(2) { animation-delay:180ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${H} .sx-cc-door:nth-child(3) { animation-delay:240ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${H} .sx-cc-door:nth-child(4) { animation-delay:300ms; }
  html:not(.sf-reduce-motion) .sf-screen--arriving${H} .sx-cc__name { animation:sf-door-name 380ms cubic-bezier(.2, 1.3, .4, 1) 80ms backwards; }
}
@keyframes sf-door-up { from { translate:0 60px; opacity:0; } to { translate:0 0; } }
@keyframes sf-door-name { from { translate:-34px 0; opacity:0; } to { translate:0 0; } }
`;

export function injectStationPlaceLayouts(doc = globalThis.document) { return ensureStyle(doc, 'sf-station-place-style', () => fitUnits(buildStyles()) + roomScale('.sx-berth.orr-station', 1)); }
