// The button stays put. Its painted plate moves, so a press on either the
// falling plate or its final seat reaches the same button from frame one.
export const COMPACT_HAND = '(max-width:999px), (max-height:599px)';
const LEAVE_MS = 260;
const PRINT_MS = 340;

export const HAND_MOTION = `
.pc__plate { transform-origin:50% -32px; }
html:not(.sf-reduce-motion) .pc__hand .pc__plate { animation:pc-deal 140ms ease-out backwards; }
html:not(.sf-reduce-motion) .pc__hand[data-generation="1"] .pc__plate {
  animation:pc-lower 360ms cubic-bezier(.22,.78,.35,1) var(--delay,0ms) backwards; }
.pc__card:nth-child(1) { --swing:-1.7deg; }
.pc__card:nth-child(2) { --swing:1.4deg; --delay:28ms; }
.pc__card:nth-child(3) { --swing:1.8deg; --delay:56ms; }

/* Tension on the chosen chain, then a short foil pass over the print. The
   poster stays clipped to the art. Never scale the copy or its button. */
.pc__hand button.pc__card { translate:none; }
html:is(.sf-reduce-motion,.sf-reduce-flash) .pc__hand .pc__plate { rotate:none; transition:none; }
@media (forced-colors:none) {
  .pc__hand .pc__card:is(:hover,:focus-visible,:active) .pc__plate {
    box-shadow:0 5px 0 var(--pc-flood), 0 20px 34px #0009;
  }
  .pc__hand .pc__card:hover:not(:focus-visible) .pc__plate { outline-color:var(--pc-flood); }
  html:not(.sf-reduce-motion,.sf-reduce-flash) .pc__hand .pc__card {
    perspective:1100px;
    & .pc__plate { transition:translate 185ms cubic-bezier(.2,1.4,.4,1), rotate 160ms ease-out, box-shadow 145ms ease-out; }
    & .pc__poster { transition:scale 300ms cubic-bezier(.15,.8,.3,1); }
    & .pc__stamp, & .pc__key, & .pc__take, & .pc__change { transition:rotate 190ms ease-out, translate 180ms ease-out, scale 150ms ease-out; }
    & .pc__art::after {
      content:""; position:absolute; inset:0; pointer-events:none; opacity:0;
      background:linear-gradient(112deg,transparent 0 32%, #fff5cd5e 32% 34%, transparent 34% 37%,
        #fff5cf80 37% 48%, transparent 48% 49%, #fffce9aa 49% 50%, transparent 50%);
    }
    &:is(:hover,:focus-visible) {
      & .pc__poster { scale:1.062; }
      & .pc__art::after { animation:pc-print 420ms cubic-bezier(.22,.56,.28,1); }
      & .pc__stamp { rotate:-10deg; scale:1.18; }
      & .pc__take { translate:3px 0; }
      & .pc__key { rotate:-5deg; }
      & .pc__change, & .pc__pip[data-next="1"], & .pc__bank:last-child { animation:pc-fit 245ms ease-out; }
    }
    &:active .pc__plate { translate:0 1px; transition-duration:55ms; }
    &:active .pc__poster { scale:1.015; transition-duration:65ms; }
    &:active .pc__key { scale:.88; }
  }
  @media (min-width:1000px) and (min-height:600px) {
    html:not(.sf-reduce-motion,.sf-reduce-flash) .pc__hand .pc__card:is(:hover,:focus-visible):not(:active) .pc__plate { translate:0 -6px; }
  }
}
@keyframes pc-print {
  from { translate:-100% 0; opacity:0; }
  24% { opacity:.75; }
  78% { opacity:.36; }
  to { translate:100% 0; opacity:0; }
}
@keyframes pc-fit { from { scale:.82 1.2; } 60% { scale:1.06 .92; } to { scale:1; } }

@keyframes pc-deal { from { transform:translateY(-100vh); } }
@keyframes pc-lower {
  0% { transform:translateY(-100vh); }
  53% { transform:translateY(6px) rotate(var(--swing)); }
  73% { transform:rotate(calc(var(--swing) * -.42)); }
  100% { transform:none; }
}
.pc__hand[data-struck] .pc__card { opacity:0; }
.pc__exits { position:fixed; inset:0; overflow:hidden; z-index:101; }
.pc__exits, .pc__exits * { pointer-events:none !important; }
.pc__exits > .pc__card { position:absolute; }
.pc__exits .pc__card:not([data-chosen]) .pc__plate::before { display:none; }
.pc__exits [data-chosen] .pc__plate { outline-color:var(--pc-flood,var(--pc)); }
.pc__exits [data-chosen] .pc__art { position:relative; }
.pc__exits [data-chosen] .pc__art::after {
  content:"TAKEN"; position:absolute; left:50%; top:50%; transform:translate(-50%,-50%) rotate(-12deg);
  padding:.1em .24em; font:400 clamp(22px,3vw,48px)/1 var(--dp-face-stencil);
  background:#110f0a; color:var(--pc-flood,var(--pc)); border:.11em double; box-shadow:0 0 0 4px #110f0a;
}
html:not(.sf-reduce-motion) .pc__exits .pc__card[data-chosen] { animation:pc-haul ${LEAVE_MS}ms both; }
html:not(.sf-reduce-motion) .pc__exits [data-chosen] .pc__art::after { animation:pc-strike 110ms ease-out both; }
html:not(.sf-reduce-motion) .pc__exits .pc__card:not([data-chosen]) { animation:pc-cut ${LEAVE_MS}ms ease-in both; }
@keyframes pc-strike {
  0% { scale:1.55; transform-origin:0 0; }
  55% { scale:.9; transform-origin:0 0; }
  100% { scale:1; transform-origin:0 0; }
}
@keyframes pc-haul {
  0% { transform:none; }
  15% { transform:translateY(9px) scale(.96); }
  29% { transform:translateY(-3px); }
  43% { transform:none; animation-timing-function:ease-in; }
  100% { transform:translateY(-115vh); }
}
@keyframes pc-cut { to { transform:translateY(115vh) rotate(8deg); } }

/* Stacked plates would travel through the other two buttons. Press each print
   into its own seat, including redraws. The chosen stamp stays in that row. */
@media ${COMPACT_HAND} {
  html:not(.sf-reduce-motion) .pc__hand .pc__plate,
  html:not(.sf-reduce-motion) .pc__hand[data-generation="1"] .pc__plate {
    transform-origin:center; animation:pc-seat 140ms ease-out backwards; }
  html:not(.sf-reduce-motion) .pc__exits .pc__card[data-chosen] { animation:pc-taken 200ms both; }
  html:not(.sf-reduce-motion) .pc__exits .pc__card:not([data-chosen]) { animation:pc-clear 110ms both; }
}
@keyframes pc-seat { from { transform:scale(.96); } }
@keyframes pc-taken { 55% { transform:scale(.96); } to { opacity:0; transform:scale(.94); } }
@keyframes pc-clear { to { opacity:0; } }

/* The next hand may already be live. Keep its lettering out of the
   speed lines at the peak, then uncover it without delaying input. */
.pc__ink {
  position:fixed; inset:0; z-index:102; pointer-events:none !important; overflow:hidden;
  background:#10131a; opacity:0; animation:pc-sheet ${PRINT_MS}ms both;
}
@keyframes pc-sheet {
  0%, 100% { opacity:0; }
  22%, 44% { opacity:1; }
  78% { opacity:.12; }
}
.pc__ink * { pointer-events:none !important; }
.pc__ink::before, .pc__ink::after {
  content:""; position:absolute; inset:0; transform-origin:var(--x) var(--y);
  animation:pc-ink ${PRINT_MS}ms both;
}
.pc__ink::before {
  background:
    radial-gradient(ellipse at var(--x) var(--y), var(--print) 4%, transparent 65%),
    radial-gradient(circle,#10131a 1.4px,transparent 1.7px) 0 0 / 8px 8px,
    radial-gradient(circle,#10131a 1.4px,transparent 1.7px) 4px 4px / 8px 8px,
    var(--print);
  clip-path:polygon(0 16%,38% 11%,8% 7%,92% 0,78% 6%,100% 3%,100% 81%,71% 89%,96% 88%,9% 100%,22% 93%,0 96%);
}
.pc__ink::after {
  background:repeating-conic-gradient(from 13deg at var(--x) var(--y),
    #10131a 0deg 1.8deg,transparent 1.9deg 3deg,#10131a 3.1deg 3.5deg,transparent 3.6deg 10deg,
    #fff2c9 10.1deg 10.8deg,transparent 11deg 18deg,#10131a 18.2deg 23deg,transparent 23.1deg 31deg);
  mask-image:radial-gradient(ellipse at var(--x) var(--y), transparent 12%, black 59%);
  animation-name:pc-rays;
}
@keyframes pc-ink {
  0% { transform:scale(.05,.5); opacity:0; }
  24% { transform:scale(1); opacity:1; }
  47% { transform:scale(1.03,1.08); opacity:.94; }
  85%, 100% { transform:scale(1.12,.04); opacity:0; }
}
@keyframes pc-rays {
  0% { transform:scale(.2); opacity:0; }
  29% { transform:scale(1); opacity:1; }
  85%, 100% { transform:scale(1.28); opacity:0; }
}
.pc__ink > span {
  position:absolute; z-index:1; top:clamp(20%,var(--y),80%); left:clamp(23%,var(--x),77%);
  translate:-50% -50%; rotate:-7deg; transform:skewX(-9deg);
  background:#10131a; color:#fff4d6; font:400 clamp(24px,4vw,72px)/1 var(--dp-face-stencil);
  text-transform:uppercase; text-align:center; text-wrap:balance; width:max-content; max-width:40vw;
  padding:.14em .36em; border:.055em solid #10131a; box-shadow:-.09em .09em var(--print),-.15em .15em #10131a;
  animation:pc-imprint ${PRINT_MS}ms both;
}
@keyframes pc-imprint {
  0% { scale:.6; opacity:0; }
  19% { scale:1.07; opacity:1; }
  31%,70% { scale:1; opacity:1; }
  100% { scale:.94; opacity:0; }
}
html:is(.sf-reduce-motion,.sf-reduce-flash) .pc__ink {
  animation:none; background:none; opacity:1;
  &::before, &::after { content:none; }
  & > span {
    left:auto; top:4px; right:4px; translate:none; rotate:none; transform:none; animation:none;
    color:var(--print); border:2px solid; font-size:16px; box-shadow:none;
  }
  & > span::before { content:"✓ "; }
}
@media (orientation:portrait) {
  .pc__ink > span { left:50%; max-width:75vw; }
}
@media (forced-colors:active) { .pc__ink { display:none; } }
`;

// Read the button while the hand is intact. The receipt can arrive after
// the modal has left the screen or while the next hand is already playable.
export function preparePickPrint(doc, card, ink, name) {
  const view = doc.defaultView;
  if (!view?.innerWidth || !view.innerHeight) return;
  const box = card.getBoundingClientRect?.();
  if (!box?.width || !box.height) return;
  const x = 100 * (box.left + box.width / 2) / view.innerWidth;
  const y = 100 * (box.top + box.height / 2) / view.innerHeight;
  return () => {
    doc.querySelector?.('.pc__ink')?.remove();
    const layer = doc.createElement('div');
    layer.className = 'pc__ink';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    layer.style.setProperty('--print', ink);
    layer.style.setProperty('--x', x + '%');
    layer.style.setProperty('--y', y + '%');
    const mark = doc.createElement('span');
    mark.textContent = name;
    layer.appendChild(mark);
    doc.body.appendChild(layer);
    setTimeout(() => layer.remove(), PRINT_MS + 10);
  };
}

// The last pick can unmount the modal synchronously. Put inert impressions
// outside the screen stack before sending the intent. A refusal cancels them.
export function sendHandAway(cards, doc, chosen) {
  if (doc.documentElement?.classList?.contains('sf-reduce-motion')) return null;
  const layer = doc.createElement('div');
  layer.className = 'pc__exits';
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  // Read the whole hand before taking a plate out of the grid. Either
  // geometry or CSS zoom can force layout after a live button changes.
  const plates = [];
  for (const card of cards) {
    const plate = card.firstElementChild;
    if (!card.cloneNode || !plate) continue;
    const r = card.getBoundingClientRect?.();
    if (r?.width) plates.push([card, plate, r, card.currentCSSZoom || 1]);
  }
  for (const [card, plate, r, z] of plates) {
    // Keep the decoded print under the stamp. Cloning an image can
    // start another load and leave solid paper for the entire strike.
    const copy = card.cloneNode(false);
    if (card === chosen) copy.dataset.chosen = '1';
    copy.appendChild(plate);
    copy.tabIndex = -1;
    Object.assign(copy.style, {
      left: r.left / z + 'px', top: r.top / z + 'px',
      width: r.width / z + 'px', height: r.height / z + 'px',
    });
    layer.appendChild(copy);
  }
  if (!layer.children.length) return null;
  doc.body.appendChild(layer);
  const timer = setTimeout(() => layer.remove(), LEAVE_MS + 10);
  return (restore = false) => {
    clearTimeout(timer);
    if (restore) for (const [card, plate] of plates) card.appendChild(plate);
    layer.remove();
  };
}
