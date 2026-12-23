// Motion for the printed hand. Injected with the layout in pilotCardsCss.js.
export const HAND_MOTION = `
.pc__exits { position:absolute; inset:0; z-index:2; pointer-events:none; }
.pc__exits > .pc__card { position:absolute; width:var(--w); }
html:not(.sf-reduce-motion) .pc__hand > .pc__card { animation:pc-lower 720ms ease-out backwards; }
html:not(.sf-reduce-motion) .pc__card[data-chosen="1"] { animation:pc-haul 420ms ease-in both; }
html:not(.sf-reduce-motion) .pc__card[data-dimmed="1"] { animation:pc-cut 460ms ease-in both; }
@keyframes pc-lower {
  0% { translate:0 -110vh; rotate:0deg; }
  46% { translate:0 10px; rotate:var(--swing, 3deg); }
  64% { translate:0 0; rotate:calc(var(--swing, 3deg) * -.5); }
  82% { rotate:calc(var(--swing, 3deg) * .22); }
  100% { translate:0 0; rotate:0deg; }
}
@keyframes pc-haul { 0% { translate:0 0; } 100% { translate:0 -120vh; } }
@keyframes pc-cut { 0% { translate:0 0; rotate:0deg; } 100% { translate:0 120vh; rotate:9deg; } }
`;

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
