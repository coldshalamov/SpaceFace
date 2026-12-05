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

/* The finish layer's two key families, named once (THE FINISH LAYER, at the end of ORRERY_CSS). Gold:
   the screens' lit commit keys. Quiet: the dark keys beside them that were left as flat outlined boxes —
   the Swarm foot keys, the bench's Fit/Strip/Sell, Codex's page keys, every Back, Save/Load's verbs,
   Mission Log's map keys, the Manifest's stake keys, Fortify's close, and the chart's keys. */
const FIN_GOLD = '.sf-play__go, .sf-runover__again, .orr-armory-purchase, .sf-fortify-build, .manifest-primary, .orr-crucible .k-word--primary';
const FIN_GOLD_NOT = '.k-word--danger, .orr-lampkey';
const FIN_QUIET = '.orr-crucible .k-foot .k-word, .sf-bench__sell, .sf-bench__act, .cx-reader__turn-key, .sf-back, .sf-save-verb, '
  + '.sf-mlog-btn-map, .sf-mlog-btn-track, .sf-key--ghost, .sf-fortify-close, '
  + '.gm-places-btn, .gm-scale-btn:not(.is-current, [aria-pressed="true"]), .gm-hint-btn, .gm-close, .gm-ins-btn';
const FIN_QUIET_NOT = '.k-word--primary, .orr-lampkey, .sf-runover__again, [role="tab"]';
/* Tabs and list keys that live in scrolling strips: their focus ring stays inside them. */
const FIN_TAB_FOCUS = '.sf-tabbar .sf-tab, .orr-help__tabs .sf-tab, .gm-tab, .gm-layer-btn, .gm-rail-sum, .con-filters .k-word';
const FIN_WORD_FOCUS = '.con-filters .k-word.k-word'; // one class more than the tab rule, so it wins
const FIN_ROW_FOCUS = '.gm-rail-sum.gm-rail-sum, .gm-layer-btn.gm-layer-btn'; // doubled: must outrank the tab rule's two-class .sf-tabbar .sf-tab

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
                      hot: --dp-fin-key-face-hot / --dp-fin-key-hot; pressed: scale(.985), --dp-fin-key-down
       lit key        background:var(--dp-fin-lamp-face); box-shadow:var(--dp-fin-lamp);
                      hot: --dp-fin-lamp-face-hot / --dp-fin-lamp-hot; pressed: scale(.985), --dp-fin-lamp-down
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
  /* Keys (owner 2026-12-04). The old keycap's 1px highlights vanished at 1x and every key read as a flat
     outlined box; a chunky bevel-and-skirt rebuild read as a 2002 web game. The bar is a current game or a
     top product site: depth from precision, not bulk — a near-flat face with a barely-there fall of light,
     a crisp 1px inner edge, a faint top highlight, and a soft two-step shadow (a tight contact shadow and a
     wide ambient one). Hot lifts the edge and the light; pressed sinks the light inward and scales to .985. */
  --dp-fin-key-face:linear-gradient(180deg, rgb(255 255 255 / .075), rgb(255 255 255 / .025));
  --dp-fin-key-face-hot:linear-gradient(180deg, rgb(255 255 255 / .11), rgb(255 255 255 / .045));
  --dp-fin-key:inset 0 1px 0 rgb(255 255 255 / .09), inset 0 0 0 1px rgb(255 255 255 / .09),
    0 1px 2px rgb(0 0 0 / .5), 0 6px 16px -6px rgb(0 0 0 / .55);
  --dp-fin-key-hot:inset 0 1px 0 rgb(255 255 255 / .14), inset 0 0 0 1px rgb(255 255 255 / .17),
    0 1px 2px rgb(0 0 0 / .5), 0 8px 20px -6px rgb(0 0 0 / .6);
  --dp-fin-key-down:inset 0 1px 3px rgb(0 0 0 / .5), inset 0 0 0 1px rgb(255 255 255 / .07);
  /* The lit key: the one primary verb on a screen (the Lamp Key and every gold commit key). A solid amber
     face with a 6% fall of light, a pale inner edge, a soft top highlight and a low amber glow under it —
     the screen's light source, not a slab of paint. Its ink is plain dark type; its key hint is a quiet
     tinted chip with a hairline edge, the way a product UI prints a shortcut. */
  --dp-fin-lamp-face:linear-gradient(180deg, #f8c565 0%, #eeae46 100%);
  --dp-fin-lamp-face-hot:linear-gradient(180deg, #ffd47c 0%, #f6b950 100%);
  --dp-fin-lamp:inset 0 1px 0 rgb(255 250 235 / .5), inset 0 0 0 1px rgb(255 240 205 / .22), inset 0 -1px 0 rgb(120 70 8 / .22),
    0 1px 2px rgb(0 0 0 / .45), 0 8px 24px -8px rgb(242 185 80 / .55);
  --dp-fin-lamp-hot:inset 0 1px 0 rgb(255 252 240 / .65), inset 0 0 0 1px rgb(255 244 214 / .32), inset 0 -1px 0 rgb(120 70 8 / .2),
    0 1px 2px rgb(0 0 0 / .45), 0 10px 30px -8px rgb(255 196 90 / .75);
  --dp-fin-lamp-down:inset 0 1px 3px rgb(110 62 6 / .38), inset 0 0 0 1px rgb(255 240 205 / .16),
    0 1px 1px rgb(0 0 0 / .4), 0 4px 14px -6px rgb(242 185 80 / .4);
  --dp-fin-lamp-ink:#1a1104;
  --dp-fin-lamp-chip:rgb(60 34 2 / .1);
  --dp-fin-lamp-chip-edge:inset 0 0 0 1px rgb(60 34 2 / .24);
  --dp-fin-focus:rgb(255 222 160 / .6);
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

/* THE FINISH LAYER. Five screens paint their gold commit key themselves — Swarm's Launch, the armory's
   Install, Fortify's Build, the Swarm bench's Launch and Back, Run Over's Again, the Manifest's stake — and several leave their
   other keys as flat outlined boxes, each under its own !important rule. They take the key finish here
   instead of a dozen more overrides: an !important declaration inside a cascade layer outranks every
   unlayered !important one, whatever its specificity, so this one layer finishes all of them and a screen
   keeps only its size, padding and type. Paint only — never layout; no key cuts a corner, because a clip
   also cuts away the key's glow. The Lamp Key is built in lampKey.js. */
@layer sf-finish {
  :is(${FIN_GOLD}):not(${FIN_GOLD_NOT}) {
    background:var(--dp-fin-lamp-face) !important;
    box-shadow:var(--dp-fin-lamp) !important;
    border:0 !important;
    color:var(--dp-fin-lamp-ink) !important;
    text-shadow:none !important;
    clip-path:none !important;
    transition:transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) !important;
  }
  :is(${FIN_GOLD}):not(${FIN_GOLD_NOT}, :disabled, [aria-disabled="true"]):is(:hover, :focus-visible) {
    background:var(--dp-fin-lamp-face-hot) !important;
    box-shadow:var(--dp-fin-lamp-hot) !important;
  }
  :is(${FIN_GOLD}):not(${FIN_GOLD_NOT}, :disabled, [aria-disabled="true"]):active {
    box-shadow:var(--dp-fin-lamp-down) !important;
    transform:scale(.985) !important;
  }
  :is(${FIN_GOLD}):not(${FIN_GOLD_NOT}):is(:disabled, [aria-disabled="true"]) {
    background:var(--dp-fin-key-face), #1c1c20 !important;
    box-shadow:var(--dp-fin-key) !important;
    color:rgb(242 240 234 / .5) !important;
    transform:none !important;
  }
  /* the key hint (Enter, R, B) is a quiet tinted chip with a hairline edge, printed on the face */
  :is(${FIN_GOLD}):not(${FIN_GOLD_NOT}, :disabled, [aria-disabled="true"])
    :is(kbd, .k-kbd, .sf-cru-kbd, .sf-runover__key, [class*="__kbd"], [class*="-kbd"]) {
    background:var(--dp-fin-lamp-chip) !important;
    box-shadow:var(--dp-fin-lamp-chip-edge) !important;
    border:0 !important;
    border-radius:4px !important;
    color:rgb(26 17 4 / .72) !important;
    font-family:inherit !important;
    letter-spacing:0 !important;
    text-shadow:none !important;
  }
  /* The keys those screens left as flat outlined boxes take the smoked-glass key. Each keeps its own fill
     colour; its edge becomes the key's hairline. The chart's current scale (System, say) keeps its own
     lit paint. */
  :is(${FIN_QUIET}):not(${FIN_QUIET_NOT}) {
    background-image:var(--dp-fin-key-face) !important;
    border-color:transparent !important;
    box-shadow:var(--dp-fin-key) !important;
    transition:transform var(--dp-d-press, 80ms) var(--dp-ease-out, cubic-bezier(.16, 1, .3, 1)) !important;
  }
  :is(${FIN_QUIET}):not(${FIN_QUIET_NOT}, :disabled, [aria-disabled="true"]):is(:hover, :focus-visible) {
    background-image:var(--dp-fin-key-face-hot) !important;
    box-shadow:var(--dp-fin-key-hot) !important;
  }
  :is(${FIN_QUIET}):not(${FIN_QUIET_NOT}, :disabled, [aria-disabled="true"]):active {
    box-shadow:var(--dp-fin-key-down) !important;
    transform:scale(.985) !important;
  }
  :is(${FIN_QUIET}):not(${FIN_QUIET_NOT}):is(:disabled, [aria-disabled="true"]) {
    background-image:none !important;
    box-shadow:inset 0 0 0 1px rgb(255 255 255 / .06) !important;
    transform:none !important;
  }
  /* every finished key wears the same focus ring: 2px of the key's light, clear of its edge */
  :is(${FIN_GOLD}, ${FIN_QUIET}, .sx-tile):focus-visible {
    outline:2px solid var(--dp-fin-focus) !important;
    outline-offset:3px !important;
  }
  /* Tabs and list keys sit in strips that scroll and would clip a ring drawn outside them, so theirs
     stays inside: a ring of pale light set in from the edge with a dark gap, so it still reads on a
     selected key's gold edge — not the hard gold box each screen drew for itself on top of it. */
  :is(${FIN_TAB_FOCUS}):focus-visible {
    outline:2px solid rgb(255 238 210 / .82) !important;
    outline-offset:-5px !important;
  }
  /* A bare-word key (no plate, its box no wider than the word) would have that inset ring cut
     through its letters, so it wears the ring just outside, on softened corners. */
  :is(${FIN_WORD_FOCUS}):focus-visible {
    outline-offset:2px !important;
    border-radius:4px !important;
  }
  /* The chart rail's rows lead with a dash or a coloured dot at their left edge; their ring runs on
     the row's own edge so it frames that mark instead of crossing it. */
  :is(${FIN_ROW_FOCUS}):focus-visible {
    outline-offset:-1px !important;
    border-radius:4px !important;
  }
  /* A sideways phone's Swarm door pins Launch over a dark band so the list scrolls under it; the band
     rides under the key's own finish. */
  @media (orientation:landscape) and (max-height:500px) {
    html[data-sf-mobile="1"] [data-door-view="play"] .sf-play__go.sf-play__go.sf-play__go {
      box-shadow:var(--dp-fin-lamp), 0 0 0 12px #0c0c0d, 0 -16px 16px 4px #0c0c0d !important; }
    html[data-sf-mobile="1"] [data-door-view="play"] .sf-play__go.sf-play__go.sf-play__go:is(:hover, :focus-visible) {
      box-shadow:var(--dp-fin-lamp-hot), 0 0 0 12px #0c0c0d, 0 -16px 16px 4px #0c0c0d !important; }
    html[data-sf-mobile="1"] [data-door-view="play"] .sf-play__go.sf-play__go.sf-play__go:active {
      box-shadow:var(--dp-fin-lamp-down), 0 0 0 12px #0c0c0d, 0 -16px 16px 4px #0c0c0d !important; }
  }
  html.sf-reduce-motion :is(${FIN_GOLD}, ${FIN_QUIET}) { transition:none !important; }
}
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
