// The button stays put. Its painted plate moves, so a press on either the
// falling plate or its final seat reaches the same button from frame one.
export const COMPACT_HAND = '(max-width:999px), (max-height:599px)';
const LEAVE_MS = 260;

export const HAND_MOTION = `
.pc__plate { transform-origin:50% -32px; }
html:not(.sf-reduce-motion) .pc__hand .pc__plate { animation:pc-deal 140ms ease-out backwards; }
html:not(.sf-reduce-motion) .pc__hand[data-generation="1"] .pc__plate {
  animation:pc-lower 360ms cubic-bezier(.22,.78,.35,1) var(--delay,0ms) backwards; }
.pc__card:nth-child(1) { --swing:-1.7deg; }
.pc__card:nth-child(2) { --swing:1.4deg; --delay:28ms; }
.pc__card:nth-child(3) { --swing:1.8deg; --delay:56ms; }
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
.pc__exits [data-chosen] .pc__plate { outline-color:#ffe178; }
.pc__exits [data-chosen] .pc__art { position:relative; }
.pc__exits [data-chosen] .pc__art::after {
  content:"TAKEN"; position:absolute; left:50%; top:50%; transform:translate(-50%,-50%) rotate(-12deg);
  padding:.1em .24em; font:400 clamp(22px,3vw,48px)/1 var(--dp-face-stencil);
  background:#110f0a; color:#ffdc56; border:.11em double; box-shadow:0 0 0 4px #110f0a;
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
`;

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
