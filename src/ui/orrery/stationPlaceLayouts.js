// The station's desks, desktop: each one stands in its own painted room (station/stationPlaces.js).
//
// What every desk shares is here once: the room's name painted large across the top of the picture, the
// purse opposite it, a dark steel rail of doors along the bottom, and working plates that stand IN the
// room with the painting showing round them. Below that, each desk seats its own plates.
// Phones and short windows keep stationTabsLayouts.js / mobileScreenLayouts.js.
// `@layer base` with !important: see pitDoorLayouts.js.
import { ensureStyle } from '../kit/style.js';
import { fitUnits, PLATE, roomScale, WIDE } from './houseParts.js';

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

const buildStyles = () => `
@layer base {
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
  /* Ceres alone has a programme to watch: its word stands in two short lines between the doors and Undock, never over a door */
  ${S} .sx-kite-corner-open:not([hidden]) { flex:none !important; align-self:center !important; display:block !important; width:min-content !important; margin:0 -14px !important; padding:4px 2px !important; white-space:normal !important; text-align:center !important; font:600 14px/1.15 var(--dp-face-read, "Instrument Sans"), sans-serif !important; letter-spacing:0 !important; color:rgb(243 234 214 / .84) !important; }
  ${S} .sx-kite-corner-open:is(:hover, :focus-visible) { color:#fff !important; }
  ${S} .sxb-ops:has(.sx-kite-corner-open:not([hidden])) .of-facility-rail { flex:none !important; max-width:none !important; }
  /* shared words, rules and keys */
  ${S} #sx-panel :is(.k-caps:not(th, label, :is(.sx-ct, .sx-bar) *), .sx-sw-band__label) { font:400 15px/1.2 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:rgb(243 234 214 / .7) !important; border:0 !important; }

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

}

/* ── THE HUB'S SHELL: the page inside it is station-hubLayouts.js's ── */
${WIDE} {
  ${H} { --gut:clamp(24px, 2.8vw, 64px); padding:0 var(--gut) clamp(14px, 2.2vh, 26px) !important; }
  ${H}::before, ${H}::after { display:none !important; }
  ${H} .sxb-veil { background:linear-gradient(180deg, rgb(5 7 10 / .88) 0%, rgb(5 7 10 / .62) 20%, rgb(5 7 10 / .1) 42%, transparent 58%, rgb(5 7 10 / .72) 100%) !important; opacity:1 !important; }

  ${H} footer.sxb-ops { margin-top:clamp(12px, 1.9vh, 20px) !important; padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; min-height:0 !important; }
  ${H} footer.sxb-ops::before, ${H} footer.sxb-ops::after { display:none !important; }
}
${WIDE} { ${KEYS} }
}
`;

export function injectStationPlaceLayouts(doc = globalThis.document) { return ensureStyle(doc, 'sf-station-place-style', () => fitUnits(buildStyles()) + roomScale('.sx-berth.orr-station', 1)); }
