// ORRERY tokens and base primitives (design/frontend/ORRERY.md §3).
//
// ORRERY extends the Deckplate token root (--dp-*); it never starts a fifth token system. The only
// new tokens are the ones Deckplate had no word for: the void, the glass, data-in-motion ice, the
// Hand, and the bloom/stroke/motion constants every instrument shares.
//
// Motion follows the GAME's setting (html.sf-reduce-motion), never the OS media query alone: the
// owner's Windows has animation effects off, and inheriting that silently stripped every effect in
// the game once already (2026-09-20). Reduce is a choice the player makes in Settings.

import { injectConsoleStandard } from './consoleStandard.js';

export const ORRERY_STYLE_ID = 'sf-orrery-style';

export const ORRERY_CSS = `
:root {
  --dp-void:#05070a;
  --dp-glass:rgb(8 11 16 / .62);
  --dp-glass-deep:rgb(6 8 12 / .82);
  --dp-ice:#8fcbff;
  --dp-hand:var(--dp-lamp, #f2b950);
  --dp-hand-hot:var(--dp-lamp-hot, #ffd98c);
  /* the rest-state light of every ring, scale and rule: warm bone, never blue (ORRERY §3.3) */
  --dp-line:rgb(232 226 212 / .30);
  --dp-line-faint:rgb(232 226 212 / .14);
  --dp-line-hi:rgb(232 226 212 / .62);
  --dp-bloom-a:.22;
  --dp-stroke:1px;
  --dp-stroke-live:1.5px;
  --dp-stroke-gauge:3px;
  /* type roles (Archivo is variable: width 62-125, weight 100-900) */
  --dp-face-numeral:"Archivo", "Instrument Sans", system-ui, sans-serif;
  --dp-face-label:"Archivo", "Instrument Sans", system-ui, sans-serif;
  --dp-face-code:"Spline Sans Mono", ui-monospace, monospace;
  /* STATION_STANDARD §2: the ledger face. Every money amount, price, quantity, percentage and
     coordinate reads in this, tabular, so figures align in a column and never change width as
     they tick. Declared on the global root so every screen inherits it, not only the station. */
  --dp-face-num:"Spline Sans Mono", ui-monospace, Consolas, monospace;
  --dp-ease-out:cubic-bezier(.16, 1, .3, 1);
  --dp-ease-over:cubic-bezier(.34, 1.36, .64, 1);
  --dp-d-in:520ms;
  --dp-d-out:180ms;
  /* THE FINISH (owner 2026-12-01: "bevel, borders, outdent... intentional shades and effects").
     One vocabulary for every plate, well, keycap and figure in the HUD and on the screens. All of
     it is static paint: never animate a shadow, never use backdrop-filter. Motion is transform and
     opacity only, with the durations below.
       raised plate   box-shadow:var(--dp-fin-plate);  background-image:var(--dp-fin-sheen), <fill>;
       recessed well  background:var(--dp-fin-well-bg); box-shadow:var(--dp-fin-well);
       lit fill       background-image:var(--dp-fin-lit), <colour>;  leading edge var(--dp-fin-lead)
       keycap         background:var(--dp-fin-key-face); box-shadow:var(--dp-fin-key);
                      pressed: transform:translateY(1px); box-shadow:var(--dp-fin-key-down);
       ink over art   text-shadow:var(--dp-fin-ink-drop); */
  --dp-fin-edge:rgb(0 0 0 / .45);
  --dp-fin-hair:rgb(255 255 255 / .07);
  --dp-fin-hair-hi:rgb(255 255 255 / .16);
  --dp-fin-border:rgb(214 232 240 / .15);
  --dp-fin-plate-bg:linear-gradient(180deg, rgb(12 21 30 / .88), rgb(7 13 20 / .92));
  --dp-fin-bevel:0 0 0 1px var(--dp-fin-edge), inset 0 1px 0 var(--dp-fin-hair);
  --dp-fin-lift:0 8px 24px rgb(0 0 0 / .35);
  --dp-fin-plate:var(--dp-fin-bevel), var(--dp-fin-lift);
  --dp-fin-sheen:linear-gradient(180deg, rgb(255 255 255 / .045), rgb(255 255 255 / 0) 42%, rgb(0 0 0 / .12));
  --dp-fin-well-bg:rgb(255 255 255 / .08);
  --dp-fin-well:inset 0 1px 2px rgb(0 0 0 / .5), 0 1px 0 rgb(255 255 255 / .07);
  --dp-fin-lit:linear-gradient(180deg, rgb(255 255 255 / .30), rgb(255 255 255 / 0) 55%, rgb(0 0 0 / .16));
  --dp-fin-lead:rgb(255 255 255 / .85);
  --dp-fin-key-face:linear-gradient(180deg, rgb(255 255 255 / .17), rgb(255 255 255 / .05));
  --dp-fin-key:inset 0 1px 0 rgb(255 255 255 / .30), inset 0 -1px 0 rgb(0 0 0 / .40), 0 2px 0 rgb(0 0 0 / .55);
  --dp-fin-key-down:inset 0 1px 0 rgb(255 255 255 / .18), inset 0 -1px 0 rgb(0 0 0 / .40), 0 1px 0 rgb(0 0 0 / .55);
  --dp-fin-ink-drop:0 1px 0 rgb(0 0 0 / .6);
  --dp-d-press:80ms;
  --dp-d-pop:180ms;
  --dp-d-tick:200ms;
  --dp-d-sweep:300ms;
  --dp-d-ghost:400ms;
  --dp-ease-spring:cubic-bezier(.34, 1.56, .64, 1);
}

/* Typographic roles. STATION_STANDARD §2 (owner 2026-10-30): labels are ≥13px with tracking
   ≤.08em; the old 12px/.12em instance was the "tiny tracked low-resolution caps" the owner named.
   Sentence case beats caps for anything longer than two words — keep uppercase only for one-word
   section heads. Figures (money, counts, coordinates) are tabular monospace. */
.orr-numeral {
  font-family:var(--dp-face-numeral); font-stretch:100%; font-weight:280;
  font-variant-numeric:tabular-nums lining-nums; letter-spacing:-.02em; line-height:.86;
  color:var(--dp-phos, #dfeeff);
}
.orr-label {
  font-style:normal; font-family:var(--dp-face-label); font-stretch:100%; font-weight:600; font-size: 13px;
  letter-spacing:.06em; text-transform:uppercase; line-height:1.15; color:var(--dp-ink-dim, #b7b4a6);
}
/* a quantity or unit: the ledger face, right-aligned by the container that lays it out */
.orr-figure {
  font-family:var(--dp-face-code, "Spline Sans Mono", ui-monospace, monospace);
  font-variant-numeric:tabular-nums; font-weight:500; letter-spacing:0;
}
.orr-note {
  font-family:var(--dp-face-read, "Instrument Sans", system-ui, sans-serif);
  font-size:14px; line-height:1.5; letter-spacing:0; color:var(--dp-ink-dim, #b7b4a6);
}
.orr-value {
  font-family:var(--dp-face-numeral); font-stretch:100%; font-weight:520; font-size:15px;
  font-variant-numeric:tabular-nums; letter-spacing:0; line-height:1; color:var(--dp-ink, #e8e2d4);
}
.orr-display {
  font-family:var(--dp-face-display, "Archivo"); font-stretch:125%; font-weight:800;
  letter-spacing:-.01em; line-height:.9; color:var(--dp-ink, #e8e2d4);
}

/* Vector light: the core line and its bloom are two strokes of one path, never a live filter. */
.orr-svg { overflow:visible; display:block; }
.orr-svg .orr-core { fill:none; stroke-linecap:round; vector-effect:non-scaling-stroke; }
/* A bloom that sets its own opacity attribute keeps it: a class rule beats a presentation attribute,
   and an unconditional opacity here once lit every socket's hidden armed glow (the bronze donuts). */
.orr-svg .orr-bloom { fill:none; stroke-linecap:round; vector-effect:non-scaling-stroke; }
.orr-svg .orr-bloom:not([opacity]) { opacity:var(--dp-bloom-a); }
.orr-svg .orr-rest { stroke:var(--dp-line); }
.orr-svg .orr-faint { stroke:var(--dp-line-faint); }
.orr-svg .orr-hi { stroke:var(--dp-line-hi); }
.orr-svg .orr-phos { stroke:var(--dp-phos, #dfeeff); }
.orr-svg .orr-hand { stroke:var(--dp-hand); }
.orr-svg .orr-threat { stroke:var(--dp-danger, #ff5038); }
.orr-svg .orr-ice { stroke:var(--dp-ice); }
.orr-svg text { font-family:var(--dp-face-label); font-stretch:100%; font-weight:600; letter-spacing:.07em; fill:var(--dp-ink-dim, #b7b4a6); }
/* engraved micro-lettering on rings: equipment labelling, not reading text */
.orr-svg .orr-micro text { font-weight:600; letter-spacing:.32em; fill:rgb(232 226 212 / .42); }
.orr-svg .orr-micro--hi text { letter-spacing:.28em; fill:rgb(232 226 212 / .62); }

/* WEIGHT (owner 2026-09-25: nothing reads as a thin wireframe). A structural track is a luminous BAND with a
   crisp EDGE; a value is a LIT core over a bloom with a BEAD at its end. Instruments draw a path twice (band +
   edge) instead of one hairline; screens never set hairline widths themselves. */
.orr-svg .orr-band { fill:none; stroke:rgb(236 230 216 / var(--orr-band-a, .085)); stroke-width:var(--orr-w-band, 7px); stroke-linecap:round; }
.orr-svg .orr-edge { fill:none; stroke:rgb(236 230 216 / var(--orr-edge-a, .46)); stroke-width:var(--orr-w-edge, 1.5px); stroke-linecap:round; }
.orr-svg .orr-lit { fill:none; stroke:rgb(248 244 234); stroke-width:var(--orr-w-lit, 3.5px); stroke-linecap:round; }
.orr-svg .orr-lit-bloom { fill:none; stroke:rgb(255 240 214 / .24); stroke-width:var(--orr-w-lit-bloom, 11px); stroke-linecap:round; }
.orr-svg .orr-lit.is-hand { stroke:var(--dp-hand, #f2b950); }
.orr-svg .orr-lit-bloom.is-hand { stroke:rgb(242 185 80 / .28); }
.orr-svg .orr-bead { fill:rgb(252 249 240); }
.orr-svg .orr-bead-bloom { fill:rgb(255 240 214 / .26); }
.orr-svg .orr-tick { fill:none; stroke:rgb(236 230 216 / .42); stroke-width:var(--orr-w-tick, 1.5px); stroke-linecap:butt; }
.orr-svg .orr-tick--major { stroke:rgb(236 230 216 / .72); stroke-width:2px; }

/* Drift: the outer tick rings turn slowly, on the compositor. */
.orr-drift { transform-box:view-box; animation:orr-drift var(--orr-drift-s, 900s) linear infinite; }
/* Sub-perceptible drift (a full turn in ≥20 min) is parked by orbitRing — the ornament stays
   drawn, the per-frame recalc it caused does not. */
.orr-drift--still { animation-play-state:paused; }
.orr-drift--rev { animation-direction:reverse; }
@keyframes orr-drift { to { transform:rotate(360deg); } }

/* Arrival: rings draw themselves (pathLength=1), then settle. */
.orr-draw { stroke-dasharray:1 1; stroke-dashoffset:1; animation:orr-draw 520ms var(--dp-ease-out) forwards; animation-delay:var(--orr-delay, 0ms); }
@keyframes orr-draw { to { stroke-dashoffset:0; } }
.orr-spin-in { transform-box:view-box; animation:orr-spin-in 700ms var(--dp-ease-out) both; animation-delay:var(--orr-delay, 0ms); }
@keyframes orr-spin-in { from { transform:rotate(-34deg); opacity:0; } to { transform:none; opacity:1; } }
.orr-rise { animation:orr-rise 420ms var(--dp-ease-out) both; animation-delay:var(--orr-delay, 0ms); }
@keyframes orr-rise { from { opacity:0; transform:translateY(6px); filter:blur(3px); } to { opacity:1; transform:none; filter:none; } }

/* Rolling counter: each digit is a column of 0-9 that rolls to its value. */
.orr-counter { display:inline-flex; overflow:visible; line-height:1; height:1em; vertical-align:baseline; }
.orr-counter__digit { display:inline-block; position:relative; width:.62em; height:1em; overflow:hidden; vertical-align:top; }
.orr-counter__digit > span { position:absolute; left:0; top:0; display:flex; flex-direction:column; transition:transform 560ms var(--dp-ease-over); }
.orr-counter__digit > span > i { font-style:normal; height:1em; line-height:1; text-align:center; }
.orr-counter__sep { display:inline-block; white-space:pre; height:1em; line-height:1; overflow:visible; vertical-align:top; }

html.sf-reduce-motion .orr-drift, html.sf-reduce-motion .orr-spin-in, html.sf-reduce-motion .orr-rise { animation:none; }
html.sf-reduce-motion .orr-draw { animation:none; stroke-dashoffset:0; }
html.sf-reduce-motion .orr-counter__digit > span { transition:none; }
`;

export function injectOrrery(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById(ORRERY_STYLE_ID)) return;
  // The console standard is the shared floor (focus, keycaps, figures, panels, keys, tables);
  // it lands before this sheet and before any screen's layout sheet, so every screen out-specifies it.
  injectConsoleStandard(doc);
  const style = doc.createElement('style');
  style.id = ORRERY_STYLE_ID;
  style.textContent = ORRERY_CSS;
  doc.head.appendChild(style);
}
