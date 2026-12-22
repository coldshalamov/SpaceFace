// The level-up hand, desktop: three printed plates hanging from the Foundry's crane.
//
// The beam runs across the top of the screen and carries the heading. Each card hangs from it on two
// chains: a flood of its branch's ink, the printed poster (pilotCardPosters.js), then the words on black.
// A deal lowers the hand and lets it swing out; a pick hauls the taken card up and drops the others.
// Phones keep the scrolling list, with the poster as a stamp beside the words.
//
// `@layer base` with !important, for the reason given in orrery/pitDoorLayouts.js.
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { ensureStyle } from './kit/style.js';
import { fitUnits, roomScale } from './orrery/houseParts.js';

const WIDE = '@media (min-width:1000px) and (min-height:600px)';
const PHONE = '@media (max-width:760px) and (orientation:portrait)';
const ART = (name) => runtimeAssetUrl(`assets/ui/generated/places/${name}.webp`, import.meta.url);

const CSS = `
@layer base {
.pc__card { --pc-flood:var(--pc); }
.pc__art > .pc__poster { display:block !important; width:100% !important; height:100% !important; object-fit:cover !important; user-select:none !important; -webkit-user-drag:none !important; }

@media (min-width:1000px) and (min-height:600px) and (max-height:800px) { .pc.pc--screen { --card-rest:614px; } }
/* the bet between rounds needs its own row: the pictures give it up, never the keys */
.pc.pc--screen:has(.pc__kiln:not([hidden])) { --bet-row:44px; --poster-min:76px; }
${WIDE} {
  .pc.pc--screen { --beam:clamp(104px, 17.4vh, 190px); --drop:clamp(20px, 4.2vh, 46px); --poster:clamp(var(--poster-min, 120px), calc(100vh - var(--card-rest, 656px) - var(--bet-row, 0px)), 340px);
    position:relative !important; overflow:hidden !important; justify-content:flex-start !important; gap:0 !important; padding:0 24px clamp(14px, 2.4vh, 28px) !important;
    background:radial-gradient(120% 90% at 50% 34%, rgb(7 9 13 / .72), rgb(4 5 8 / .95)) !important; }
  /* the crane beam */
  .pc.pc--screen::before { content:"" !important; position:absolute !important; z-index:3 !important; left:0 !important; right:0 !important; top:0 !important; height:var(--beam) !important;
    background:url("${ART('crane-beam')}") 50% 100% / auto 116% repeat-x !important; filter:drop-shadow(0 12px 12px rgb(0 0 0 / .6)) !important; pointer-events:none !important; }

  /* the heading is a plate bolted to the beam */
  .pc .pc__head { position:relative !important; z-index:4 !important; flex:none !important; box-sizing:border-box !important; display:grid !important; grid-template-columns:auto auto auto !important; align-items:center !important; justify-items:start !important; gap:0 clamp(16px, 1.7vw, 28px) !important;
    height:calc(var(--beam) * .56) !important; margin:calc(var(--beam) * .03) 0 0 !important; padding:0 clamp(26px, 2.6vw, 44px) !important;
    background:radial-gradient(circle 4px at 12px 12px, #5d6672 96%, transparent), radial-gradient(circle 4px at calc(100% - 12px) 12px, #5d6672 96%, transparent),
      radial-gradient(circle 4px at 12px calc(100% - 12px), #5d6672 96%, transparent), radial-gradient(circle 4px at calc(100% - 12px) calc(100% - 12px), #5d6672 96%, transparent), #0c0f13 !important;
    border:2px solid #39414c !important; border-radius:0 !important; box-shadow:none !important; text-align:left !important; }
  .pc .pc__title { order:1 !important; font:400 clamp(34px, 7vh, 72px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; white-space:nowrap !important; }
  .pc .pc__kicker { order:2 !important; padding:0 0 0 clamp(16px, 1.7vw, 28px) !important; background:none !important; border:0 !important; border-left:2px solid rgb(236 230 216 / .24) !important; border-radius:0 !important; box-shadow:none !important;
    font:400 clamp(17px, 2.5vh, 24px)/1.5 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#f7b83d !important; white-space:nowrap !important; }
  .pc .pc__kicker::before { display:none !important; }
  .pc .pc__sub { order:3 !important; font-size:15px !important; color:rgb(243 234 214 / .8) !important; white-space:nowrap !important; }

  /* the hand */
  .pc .pc__hand { flex:none !important; z-index:2 !important; width:auto !important; max-width:min(100%, 1240px) !important; margin:calc(var(--beam) * .41 + var(--drop)) auto 0 !important; display:grid !important; justify-content:center !important;
    grid-template-columns:repeat(var(--pc-count, 3), clamp(300px, 26vw, 384px)) !important; gap:clamp(20px, 2.2vw, 36px) !important; overflow:visible !important; align-items:stretch !important; }
  .pc__hand[data-count="1"] { --pc-count:1; }
  .pc__hand[data-count="2"] { --pc-count:2; }
  .pc__hand > .pc__card, .pc__exits > .pc__card { position:relative !important; overflow:visible !important; max-width:none !important; width:100% !important; padding:0 !important; border:0 !important; border-radius:0 !important; background:#0c0f13 !important;
    outline:3px solid #2a3039 !important; outline-offset:0 !important; box-shadow:0 26px 40px rgb(0 0 0 / .55) !important; transform-origin:50% calc(var(--drop) * -2) !important; }
  .pc__exits > .pc__card { position:absolute !important; width:var(--w) !important; }
  /* two chains up to the beam, each on a welded lug */
  .pc__hand > .pc__card::before, .pc__exits > .pc__card::before { content:"" !important; position:absolute !important; inset:auto 0 calc(100% + 2px) 0 !important; height:110vh !important; z-index:-1 !important; pointer-events:none !important;
    background:url("${ART('crane-chain')}") 34px 100% / 17px auto repeat-y, url("${ART('crane-chain')}") calc(100% - 34px) 100% / 17px auto repeat-y !important; }
  .pc__hand > .pc__card::after { content:"" !important; position:absolute !important; inset:-12px 26px auto 26px !important; height:12px !important; pointer-events:none !important;
    background:linear-gradient(#4a525d, #2a3039) 0 0 / 34px 12px no-repeat, linear-gradient(#4a525d, #2a3039) 100% 0 / 34px 12px no-repeat !important; }

  .pc__hand .pc__top, .pc__exits .pc__top { min-height:44px !important; padding:0 14px !important; gap:10px !important; background:var(--pc-flood) !important; }
  :is(.pc__hand, .pc__exits) .pc__icon { width:24px !important; height:24px !important; background:none !important; border:0 !important; box-shadow:none !important; color:#110f0a !important; }
  :is(.pc__hand, .pc__exits) .pc__branch { font:800 16px/1 var(--dp-face-display, "Archivo"), sans-serif !important; color:#110f0a !important; }
  :is(.pc__hand, .pc__exits) .pc__branch b { color:#110f0a !important; }
  :is(.pc__hand, .pc__exits) .pc__pip { height:9px !important; background:none !important; border:2px solid #110f0a !important; border-radius:0 !important; box-shadow:none !important; }
  :is(.pc__hand, .pc__exits) .pc__pip[data-held="1"] { background:#110f0a !important; }
  :is(.pc__hand, .pc__exits) .pc__pip[data-next="1"] { background:repeating-linear-gradient(115deg, #110f0a 0 2px, transparent 2px 4px) !important; }
  html:not(.sf-reduce-motion) .pc__hand .pc__card:is(:hover, :focus-visible) .pc__pip[data-next="1"] { animation:pc-next-pip 620ms steps(1) infinite !important; }
  :is(.pc__hand, .pc__exits) .pc__top .pc__tag { padding:0 !important; background:none !important; border:0 !important; box-shadow:none !important; font-size:14px !important; font-weight:700 !important; color:#110f0a !important; }
  :is(.pc__hand, .pc__exits) .pc__art { margin:0 !important; height:var(--poster) !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; background:var(--pc-flood) !important; overflow:hidden !important; }
  :is(.pc__hand, .pc__exits) .pc__art > .pc__art-svg { background:#0b0d11 !important; }
  .pc__hand .pc__poster { scale:1.04; transition:scale 420ms cubic-bezier(.2, .8, .2, 1); }
  .pc__hand .pc__card:is(:hover, :focus-visible) .pc__poster { scale:1.13 !important; }
  :is(.pc__hand, .pc__exits) .pc__body { gap:8px !important; padding:14px 18px 14px !important; }
  :is(.pc__hand, .pc__exits) .pc__name { font:400 clamp(25px, 2.1vw, 33px)/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; letter-spacing:0 !important; color:#f6f1e4 !important; text-wrap:balance !important; }
  :is(.pc__hand, .pc__exits) .pc__text { font-size:16px !important; line-height:1.4 !important; }
  :is(.pc__hand, .pc__exits) .pc__composes { font-size:14px !important; line-height:1.35 !important; }
  :is(.pc__hand, .pc__exits) .pc__power { padding:0 !important; background:none !important; border:0 !important; font-size:14px !important; }
  :is(.pc__hand, .pc__exits) .pc__foot { min-height:48px !important; padding:0 18px !important; background:#171b21 !important; border:0 !important; }
  :is(.pc__hand, .pc__exits) .pc__key { min-width:30px !important; height:30px !important; font-size:15px !important; border-radius:0 !important; background:none !important; border:2px solid rgb(243 234 214 / .4) !important; box-shadow:none !important; }
  :is(.pc__hand, .pc__exits) .pc__take { font:400 19px/1 var(--dp-face-stencil) !important; text-transform:uppercase !important; color:#f3ead6 !important; }
  .pc__hand .pc__card:is(:hover, :focus-visible, [data-chosen="1"]) { outline-color:var(--pc-flood) !important; }
  .pc__hand .pc__card:is(:hover, :focus-visible, [data-chosen="1"]) .pc__foot { background:var(--pc-flood) !important; }
  .pc__hand .pc__card:is(:hover, :focus-visible, [data-chosen="1"]) :is(.pc__take, .pc__arrow) { color:#110f0a !important; }
  .pc__hand .pc__card:is(:hover, :focus-visible, [data-chosen="1"]) .pc__key { color:#110f0a !important; border-color:#110f0a !important; background:none !important; }
  html body .pc__hand .pc__card:focus-visible { outline:5px solid #fff !important; outline-offset:0 !important; border:0 !important; }
  .pc__card:is([data-frame="legendary"], [data-frame="evolution"]) { outline-color:#ffcf5c !important; }

  /* the deck under the hand */
  .pc > .sf-held-ranks { flex:none !important; margin:auto 0 0 !important; padding-top:10px !important; }
  .pc > .pc__champion-preview { flex:none !important; margin:clamp(6px, 1.2vh, 12px) 0 0 !important; font:800 clamp(16px, 2vh, 20px)/1.3 var(--dp-face-display, "Archivo"), sans-serif !important; letter-spacing:0 !important; }
  .pc > .pc__status { margin:0 !important; }
  .pc > .pc__bar { flex:none !important; margin-top:clamp(8px, 1.6vh, 18px) !important; }
}

${PHONE} {
  .pc__hand > .pc__card { grid-template-columns:104px minmax(0, 1fr) !important; grid-template-rows:auto 1fr auto !important; }
  .pc__hand .pc__top { grid-column:1 / -1 !important; }
  .pc__hand .pc__art { grid-column:1 !important; grid-row:2 !important; width:92px !important; height:92px !important; margin:0 0 12px 12px !important; border:0 !important; }
  .pc__hand .pc__body { grid-column:2 !important; grid-row:2 !important; padding-top:0 !important; }
  .pc__hand .pc__foot { grid-column:1 / -1 !important; grid-row:3 !important; }
}
}

/* ── motion: unlayered, never !important ── */
.pc__exits { position:absolute; inset:0; z-index:2; pointer-events:none; }
${WIDE} {
  html:not(.sf-reduce-motion) .pc__hand > .pc__card { animation:pc-lower 720ms cubic-bezier(.2, .9, .3, 1) backwards; transition:translate 200ms cubic-bezier(.2, 1.4, .4, 1), rotate 160ms ease-out; }
  html:not(.sf-reduce-motion) .pc__hand > .pc__card:nth-child(1) { --swing:-3.4deg; }
  html:not(.sf-reduce-motion) .pc__hand > .pc__card:nth-child(2) { --swing:2.6deg; animation-delay:70ms; }
  html:not(.sf-reduce-motion) .pc__hand > .pc__card:nth-child(3) { --swing:3.6deg; animation-delay:140ms; }
  html:not(.sf-reduce-motion) .pc__hand > .pc__card:is(:hover, :focus-visible) { translate:0 -8px; }
  html:not(.sf-reduce-motion) .pc__hand > .pc__card[data-chosen="1"] { animation:pc-haul 420ms cubic-bezier(.5, -.4, .8, .6) forwards; }
  html:not(.sf-reduce-motion) .pc__hand > .pc__card[data-dimmed="1"] { opacity:1; animation:pc-cut 460ms cubic-bezier(.5, 0, .9, .6) forwards; }
  .pc__exits > .pc__card[data-chosen="1"] { animation:pc-haul 420ms cubic-bezier(.5, -.4, .8, .6) var(--at, 0ms) both; }
  .pc__exits > .pc__card:not([data-chosen="1"]) { opacity:1; animation:pc-cut 460ms cubic-bezier(.5, 0, .9, .6) var(--at, 0ms) both; }
  .pc__exits > .pc__card:not([data-chosen="1"])::before { display:none !important; }
  html:not(.sf-reduce-motion) .pc-screen .pc__head { animation:pc-plate 300ms cubic-bezier(.2, 1.3, .4, 1) backwards; }
}
@keyframes pc-lower {
  0% { translate:0 -110vh; rotate:0deg; }
  46% { translate:0 10px; rotate:var(--swing, 3deg); }
  64% { translate:0 0; rotate:calc(var(--swing, 3deg) * -.5); }
  82% { rotate:calc(var(--swing, 3deg) * .22); }
  100% { translate:0 0; rotate:0deg; }
}
@keyframes pc-haul { 0% { translate:0 0; } 100% { translate:0 -120vh; } }
@keyframes pc-cut { 0% { translate:0 0; rotate:0deg; } 100% { translate:0 120vh; rotate:9deg; } }
@keyframes pc-plate { from { translate:0 -60px; opacity:0; } }
@keyframes pc-next-pip { 50% { opacity:.25; } }
`;

export function injectPilotCardsHang(doc = globalThis.document) { return ensureStyle(doc, 'sf-pilot-cards-hang', fitUnits(CSS) + roomScale('.pc.pc--screen', 1)); }

/**
 * Let the hand that was just answered leave on its own layer: the taken card is hauled up, the rest are
 * cut loose. `cards` are the old buttons, already inert (their click checks they are still in the hand);
 * `rects` were read before they left the page. The next hand never waits for this.
 */
export function sendHandAway(root, cards, rects, doc = globalThis.document) {
  if (!cards.length || !rects.length || doc.documentElement?.classList?.contains('sf-reduce-motion')) return;
  const base = root.getBoundingClientRect?.();
  if (!base || !rects.some((r) => r.width)) return;
  // the rects are in screen pixels; a big window's cards are laid out in enlarged ones (roomScale)
  const z = root.currentCSSZoom || 1;
  const layer = doc.createElement('div');
  layer.className = 'pc__exits';
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  cards.forEach((card, i) => {
    const r = rects[i];
    if (!r?.width) return;
    card.tabIndex = -1;
    card.style.cssText += `;left:${(r.left - base.left) / z}px;top:${(r.top - base.top) / z}px;--w:${r.width / z}px;height:${r.height / z}px`;
    layer.appendChild(card);
  });
  root.appendChild(layer);
  setTimeout(() => layer.remove(), 520);
}
