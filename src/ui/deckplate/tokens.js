// Deckplate -- the SpaceFace design system. Tokens first: every surface assembles these, nothing
// hand-mixes a colour, a radius, a duration or a font size of its own.
//
// THE LAW (owner, in the order it was said -- design/frontend/ONE_PHOTOGRAPH.md section 0):
//   2026-09-14  the flight HUD: "more sleek and glass ... maybe some slight neon look".
//   2026-09-18  the world art (praise): "real rock texture, warm directional light, a physical
//               machine, almost no chrome". About the 3D, NOT the interface.
//   2026-09-22  the interface: "free of any common CSS anti-patterns of old internet (mostly when
//               CSS is pretending to be physical materials, it looks awful and we need either
//               custom or downloaded assets for a lot of things)".
// An earlier header here called the 09-18 praise "the only two [signals] that exist" and built the
// interface out of it: brushed-steel tiles, bevels, LED dots, screws. That was an agent's misreading
// and the owner has now said so in plain words.
//
// THE LANGUAGE -- everything on the screen is PRINTED or LIT (ONE_PHOTOGRAPH section 9):
//   printed  a flat field of one colour with a hard edge, type on it, a hairline rule. It claims
//            no material, so it cannot lie about one. A field you can PRESS has the cut: one 45deg
//            chamfer on its top-right corner, and that cut edge lights when the control is live.
//   lit      emission: the warm lamp on what you can act on, the cool phosphor on what you read.
//            The only things on the screen that glow.
//   objects  a hull, a crest, a commodity is PRODUCED ART at the size it is shown, never CSS.
// Depth is never faked. It comes from the world behind the interface and from real renders.
//
// Floors that bind every consumer (AGENTS.md section 6): 12 px type floor (check-type-floor scans
// src/ui), WCAG AA text contrast measured on composited pixels (scripts/ui-contrast.mjs),
// reduced-motion and forced-colours variants live in the token layer, no backdrop-filter in flight.
// test/ui-no-material-imitation.test.mjs keeps the screws out.

export const DECKPLATE_TOKENS_CSS = `
:root {
  /* ── Metal: the gunmetal ramp, dark to lit. Values are sRGB so color-mix stays honest. ── */
  --dp-metal-0:#0b0d10;   /* unlit recess — the deepest a plate goes */
  --dp-metal-1:#12151a;   /* plate face in ambient shadow */
  --dp-metal-2:#191d24;   /* plate face under the key light */
  --dp-metal-3:#232833;   /* raised land: bevel tops, socket rims */
  --dp-metal-4:#2f3542;   /* machined edge — the brightest metal that is still metal */
  --dp-metal-hi:#4a5162;  /* key-light catch on a bevel, used at hairline weight only */

  /* ── Ink: warm bone, for text that is printed ON the machine. ── */
  --dp-ink:#e8e2d4;        /* primary readings — warm paper white */
  --dp-ink-dim:#b7b4a6;    /* secondary data */
  /* Etched legends and idle hardware marks. Raised 2026-09-19 from #6f7076, which measured
     2.99–3.74:1 on the deck's surfaces — under the 4.5:1 floor for 12 px text. #96948e is
     4.87:1 on the brightest raised metal (--dp-metal-3) and 6.09:1 on glass. */
  --dp-ink-mute:#b0aea6;  /* the QUIET tier, not the invisible one: #96948e measured 3.3-4.2:1
     against the composited frame on save-load, codex, achievements, help, credits and tech-tree.
     A secondary reading should be quieter than a primary one, never unreadable -- hierarchy is
     weight, tracking and size, which cost no contrast. Raised by measurement, not by eye. */

  /* ── The flat system's neutrals and the orrery sheets' three bones, named here so the UI bench's
     palette check knows them (it judges every colour on a screen against the --dp-* tokens).
     stationFlatLayouts.js reads the flat five; the orrery sheets spell the bones as BONE / INK. ── */
  --dp-flat-panel:#141416;
  --dp-flat-well:#0f1012;
  --dp-flat-key:#1a1a1d;
  --dp-flat-key-hot:#26262a;
  --dp-flat-ink:#f2f0ea;
  --dp-bone:rgb(236 230 216);
  --dp-bone-hi:rgb(248 244 234);
  --dp-bone-hot:rgb(255 250 240);

  /* ── THE LAMP — the one accent. A warm filament, three heats. ── */
  --dp-lamp-dim:#8a6b3a;   /* idle hardware: the lamp you could wake */
  --dp-lamp:#f2b950;       /* live: reading, selected, armed */
  --dp-lamp-hot:#ffd98c;   /* the filament core at full current */
  --dp-danger:#ff5038;     /* the same lamp driven to failure */
  --dp-danger-hot:#ff8a70;

  /* ══ THE PHOSPHOR — the ink of an emitted reading ════════════════════════════════════
     The owner, 2026-09-14, looking at the live flight HUD: "a strange wood look that's not visible
     against the backdrop ... it would have to be more sleek and glass ... maybe some slight neon
     look", and the speed dial "should at least resemble an instrument in an advanced spaceship".
     An agent retired that directive on 09-18 and installed the praise for the WORLD ART as the law
     for the interface. Root AGENTS.md section 4: user direction outranks an agent.

     So there are two temperatures, and they mean different things:
       the LAMP (warm)      — what you can ACT on. A control, a selection, an armed key.
       the PHOSPHOR (cool)  — what you READ. A numeral, an instrument, a price, a trace.
       etched ink (bone)    — paint printed ON metal, lit by the warm key. Unchanged.

     A white core with a cool halo is how a real tube reads, and it is the "slight neon" without a
     neon HUE. FENCES, so this cannot become the cyan wireframe that was rightly rejected in 2026-08:
     phosphor is an INK, never a stroke colour for a shape; nothing is drawn in it under 2px; no
     grid, no scanline, no visor, no corner brackets framing the screen.
     design/frontend/ONE_PHOTOGRAPH.md section 1. ══════════════════════════════════════ */
  --dp-phos:#dfeeff;                       /* the core of a reading */
  --dp-phos-dim:#9fb4c8;                   /* a reading at rest */
  --dp-phos-halo:rgb(150 210 255 / .22);   /* the bloom; a halo property, never a fill */
  --dp-phos-emit:0 0 10px var(--dp-phos-halo), 0 0 2px rgb(150 210 255 / .3);
  --dp-phos-emit-soft:0 0 6px rgb(150 210 255 / .14);

  /* ══ THE VIGNETTE — the only permitted occlusion ═══════════════════════════════════
     A panel is a rectangle of darkening with a visible inner edge. Ask of any screenshot: can you
     point to where the dark starts? If yes it is a panel, and panels are dead (section 4.1). What
     replaces them is a gradient that reaches the frame edge and has no inner boundary, so the world
     is darkened FOR the words without a box being drawn around them.
     ═══════════════════════════════════════════════════════════════════════════════════════ */
  --dp-veil-ink:8 9 12;
  --dp-veil-lead:linear-gradient(90deg,
    rgb(var(--dp-veil-ink) / .90) 0%, rgb(var(--dp-veil-ink) / .82) 22%,
    rgb(var(--dp-veil-ink) / .52) 48%, rgb(var(--dp-veil-ink) / .12) 74%, transparent 92%);
  --dp-veil-foot:linear-gradient(0deg,
    rgb(var(--dp-veil-ink) / .86) 0%, rgb(var(--dp-veil-ink) / .46) 42%, transparent 88%);
  --dp-veil-head:linear-gradient(180deg,
    rgb(var(--dp-veil-ink) / .78) 0%, rgb(var(--dp-veil-ink) / .34) 46%, transparent 86%);
  --dp-veil-full:radial-gradient(130% 110% at 28% 34%,
    rgb(var(--dp-veil-ink) / .40) 0%, rgb(var(--dp-veil-ink) / .74) 58%, rgb(var(--dp-veil-ink) / .93) 100%);

  /* ══ C6 — FILAMENT, NOT FADE ══════════════════════════════════════════════════
     A lamp coming on is not an opacity ramp from .5 to 1. A filament warms through colour before
     it reaches brightness, and it cools on the way out. --dp-lamp-current is a REGISTERED <number>
     (deckplate/paint.js), so the browser interpolates it and these three expressions — colour,
     bloom radius, and the cast the lamp throws on the plate under it — move together from one
     value. Mixed in oklab so the ramp passes through amber instead of through grey.
     ═══════════════════════════════════════════════════════════════════════════════════════ */
  --dp-lamp-now:color-mix(in oklab, var(--dp-lamp-dim), var(--dp-lamp-hot) calc(var(--dp-lamp-current) * 100%));
  --dp-lamp-halo:calc(var(--dp-lamp-current) * 14px);
  --dp-lamp-cast:rgb(255 217 140 / calc(var(--dp-lamp-current) * .10));

  /* Lamp light, pre-mixed for the bloom layers (alpha baked in). */
  --dp-lamp-bloom:rgb(242 185 80 / .34);
  --dp-lamp-bloom-soft:rgb(242 185 80 / .16);
  --dp-danger-bloom:rgb(255 80 56 / .38);

  /* -- PRINTED: the flat fields, rules and the cut (ONE_PHOTOGRAPH section 9.1). --
     A flat fill is written "linear-gradient(X 0 0)": one colour stop at two positions is a solid
     image, which is what a background LAYER needs (a colour may only sit in the last layer). */
  --dp-field:rgb(10 12 16 / .84);          /* a printed field over the world; the popover */
  --dp-field-ink:rgb(232 226 212 / .08);   /* the ghost field: secondary keys, the selected row */
  --dp-field-ink-hi:rgb(232 226 212 / .14);
  --dp-sheet:rgb(8 9 12 / .90);            /* THE sheet: one per screen, on a frame edge */
  --dp-rule:rgb(232 226 212 / .10);        /* the hairline between rows, under heads */
  --dp-rule-hi:rgb(232 226 212 / .22);     /* a rail at rest */
  --dp-cut:calc(10px * var(--dp-s));
  --dp-cut-sheet:calc(18px * var(--dp-s));
  --dp-cut-shape:polygon(0 0, calc(100% - var(--dp-cut)) 0, 100% var(--dp-cut), 100% 100%, 0 100%);
  --dp-cut-sheet-shape:polygon(0 0, calc(100% - var(--dp-cut-sheet)) 0, 100% var(--dp-cut-sheet), 100% 100%, 0 100%);
  /* The lit cut: a 2px band lying exactly on the chamfer. At 225deg the gradient starts in the
     top-right corner, so the clip diagonal is var(--dp-cut) / sqrt(2) along it. */
  --dp-cut-lit:linear-gradient(225deg, transparent calc(var(--dp-cut) * .7071),
    var(--dp-lamp-hot) calc(var(--dp-cut) * .7071) calc(var(--dp-cut) * .7071 + 2px), transparent 0);
  /* The focus bracket: a 2px bone bar on the leading edge. A background layer, never an outline:
     a clipped field clips its own outline. */
  --dp-bracket:linear-gradient(90deg, var(--dp-ink) 2px, transparent 0);
  --dp-key-h:calc(56px * var(--dp-s));     /* the primary action */
  --dp-key-h-2:calc(40px * var(--dp-s));   /* secondary, destructive */
  --dp-hint-h:calc(22px * var(--dp-s));    /* a keyboard-key hint */
  --dp-lamp-glow:0 0 28px rgb(242 185 80 / .35), 0 0 6px rgb(242 185 80 / .22);
  --dp-text-legible:0 1px 0 rgb(0 0 0 / .5);   /* the only black shadow: type over the world */

  /* Retired key-light tokens (the bevel system). Kept as names that paint nothing, so a legacy
     sheet that still reads one draws no bevel instead of an invalid declaration. */
  --dp-key:transparent;
  --dp-key-edge:transparent;
  --dp-shade:transparent;
  --dp-shade-edge:transparent;

  /* ── The viewport factor. 1 at a 1920-wide frame, 0.75 at 1280, 1.25 at 2560, and capped by
        height as well as width so 2560×1080 keeps the 1080-tall column geometry. Owned HERE as of
        2026-09-22: it used to read --k-s out of styles/kit.css, which made the whole system
        depend on a stylesheet that is being retired. Nothing in Deckplate reads a foreign token
        any more — that is what lets --k-, --sf- and --fh- go. ── */
  --dp-s:1;                                      /* fallback where trig functions are unsupported */
  --dp-s:clamp(0.75, min(tan(atan2(100vw, 1920px)), tan(atan2(100vh, 1080px))), 1.25);

  /* ── Type. Two voices only: the etched legend (condensed, tracked, uppercase) and the reading
        (tabular, warm bone). The reading face at numeral sizes is the display moment. Archivo is
        the width-axis family the etched legends are drawn for — wdth 62 is a real instance in the
        vendored file, and no fallback family has a width floor below 75. ── */
  --dp-face-etch:"Archivo", "Bricolage Grotesque", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif;
  --dp-face-display:"Archivo", "Bricolage Grotesque", "SpaceFace Symbols", system-ui, sans-serif;
  --dp-face-stencil:"SpaceFace Stencil", "Archivo", "Bricolage Grotesque", "SpaceFace Symbols", system-ui, sans-serif;
  --dp-face-read:"Instrument Sans", "SpaceFace Symbols", system-ui, -apple-system, "Segoe UI", sans-serif;
  --dp-face-body:var(--dp-face-read); /* the name a dozen sheets ask for; one face, so the two cannot drift */

  /* The scale, px at 1920. 14 px is the floor for every step (check-type-floor holds the flight HUD to it): a small
     window never shrinks a word under it. */
  --dp-fs-data:max(14px, calc(14px * var(--dp-s) * var(--sf-text-scale, 1)));   /* dense readings */
  --dp-fs-body:max(14px, calc(16px * var(--dp-s) * var(--sf-text-scale, 1)));   /* running copy */
  --dp-fs-read:max(14px, calc(20px * var(--dp-s) * var(--sf-text-scale, 1)));   /* an emphasised reading */
  --dp-fs-num:max(14px, calc(28px * var(--dp-s) * var(--sf-text-scale, 1)));   /* an instrument's number */
  --dp-fs-menu:max(14px, calc(40px * var(--dp-s) * var(--sf-text-scale, 1)));   /* a menu item — a target, not a label */
  --dp-fs-hero:max(14px, calc(56px * var(--dp-s) * var(--sf-text-scale, 1)));   /* the one hero number on a screen */
  --dp-fs-title:max(14px, calc(80px * var(--dp-s) * var(--sf-text-scale, 1)));   /* the one screen title */
  --dp-fs-name:max(14px, calc(132px * var(--dp-s) * var(--sf-text-scale, 1)));   /* the game's name, title screen only */

  /* ── Spacing: one unit, machined fits. ── */
  --dp-u:calc(4px * var(--dp-s));
  --dp-pad:calc(12px * var(--dp-s));
  --dp-gap:calc(8px * var(--dp-s));

  /* ── THE SPACING SCALE (lead, 2026-12-06). Padding, gap and margin come from these seven steps and
        from nothing else: 4, 8, 12, 16, 24, 32, 48 px at a 1920 frame, scaled by the viewport like
        the type. A card pads --dp-pad-card (16) or --dp-pad-card-compact (12) on every side, so text
        never touches a card edge; groups of cards stand 24 px or more apart. scripts/check-style-lint.mjs
        fails a moved file that pads off this scale. ── */
  --dp-sp-1:calc(4px * var(--dp-s));
  --dp-sp-2:calc(8px * var(--dp-s));
  --dp-sp-3:calc(12px * var(--dp-s));
  --dp-sp-4:calc(16px * var(--dp-s));
  --dp-sp-5:calc(24px * var(--dp-s));
  --dp-sp-6:calc(32px * var(--dp-s));
  --dp-sp-7:calc(48px * var(--dp-s));
  --dp-pad-card:var(--dp-sp-4);
  --dp-pad-card-compact:var(--dp-sp-3);

  /* ── THE THREE TEXT TONES. Every line of screen text is one of these and nothing else. Each reads
        4.5:1 or better on every card fill and on the selected-card tint (test/style-tokens.test.mjs
        holds the table). primary: the thing being read; secondary: its label or detail; quiet: the
        legend, the unit, the hint. Hierarchy is weight, size and these tones, never a colour of its own. ── */
  --dp-text-1:var(--dp-ink);
  --dp-text-2:var(--dp-ink-dim);
  --dp-text-3:#96948e;

  /* ── LAMP ROLES. Amber is the screens' accent and it is spent on three jobs only:
        --dp-lamp-text   the number that is money or the one live value on a screen, never body copy
        --dp-lamp-edge   the edge of the selected card
        --dp-lamp-tint   the fill of the selected card: 8 percent lamp over the card, text colours unchanged
        Lamp text on a lamp-tinted fill is the clash the lint reports. Teal phosphor stays the flight
        HUD's read-only data colour. ── */
  --dp-lamp-text:var(--dp-lamp);
  --dp-lamp-edge:var(--dp-lamp);
  --dp-lamp-tint:color-mix(in srgb, var(--dp-lamp) 8%, transparent);

  /* ── The stacking ladder, from the values the stylesheets actually use (most used first: 1, 2, -1,
        0, 3, 4, 6). New layers pick a rung; they do not invent a number. ── */
  --dp-z-under:-1;
  --dp-z-base:0;
  --dp-z-raised:1;
  --dp-z-lifted:2;
  --dp-z-float:3;
  --dp-z-overlay:4;
  --dp-z-modal:6;

  /* ── The frame. Every screen hangs off the same margin and the same column, or the game reads
        as a pile of unrelated windows — which is exactly how it reads today. ── */
  --dp-margin:calc(64px * var(--dp-s));          /* the screen's outer gutter */
  --dp-col:calc(420px * var(--dp-s));            /* the standing left column */
  --dp-rhythm:calc(24px * var(--dp-s));          /* the vertical beat between blocks */
  --dp-measure:68ch;                             /* the longest a line of copy may run */
  --dp-row:calc(34px * var(--dp-s));             /* one row in a dense register */

  /* ── Geometry: machined, not rounded. 2 px is the plate break; 3 px the instrument. ── */
  --dp-r-plate:2px;
  --dp-r-instrument:3px;
  --dp-bevel:1px;

  /* ── Motion. Three curves, four durations — the whole system's choreography. ── */
  --dp-ease-settle:cubic-bezier(.16, 1, .3, 1);     /* a needle comes to rest: long soft tail */
  --dp-ease-snap:cubic-bezier(.3, 1.6, .4, 1);      /* a bracket latches: one overshoot */
  --dp-ease-lamp:cubic-bezier(.45, 0, .25, 1);      /* filament warm-up/cool-down */
  --dp-d-cut:80ms;          /* a state cut — reads instant, still moves */
  --dp-d-settle:220ms;      /* instrument settle */
  --dp-d-breathe:3.4s;      /* idle lamp breath */
  --dp-d-escalate:560ms;    /* annunciator escalation beat */

  /* The plate and channel bundles (a brushed ramp with a lit top bevel; an inset recess) were CSS
     imitating a material (owner, 2026-09-22). They are gone, and so is every consumer of them;
     test/ui-no-material-imitation.test.mjs keeps them from coming back. */
  /* THE MARK FACE. A drawn mark is not text and must not be lit like text: it is a milled plate
     catching the same warm key as every other surface, bright along the top edge and falling to
     the shadowed bottom. Built from the system's own ink and lamp rather than a hand-mixed ramp,
     so re-theming the lamp re-themes the wordmark with it. */
  --dp-mark-face:linear-gradient(177deg,
    color-mix(in srgb, var(--dp-ink) 78%, #ffffff) 0%,
    var(--dp-ink) 30%,
    color-mix(in srgb, var(--dp-ink) 52%, var(--dp-lamp)) 70%,
    color-mix(in srgb, var(--dp-lamp-dim) 82%, var(--dp-ink)) 100%);
  --dp-mark-shadow:drop-shadow(0 2px 0 rgb(0 0 0 / .45)) drop-shadow(0 6px 22px rgb(0 0 0 / .5));

  /* An engraving shadow (dark incision, warm bounce) imitated a material; a legend is printed. */
  --dp-etch-shadow:var(--dp-text-legible);

  /* ══ THE ORRERY TOKENS, moved here from src/ui/orrery/tokens.js (2026-12-06): one source for every --dp- name.
     The rules that read them stay in ORRERY_CSS. ══ */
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
  --dp-face-numeral:"Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif;
  --dp-face-label:"Archivo", "Instrument Sans", "SpaceFace Symbols", system-ui, sans-serif;
  --dp-face-code:"Spline Sans Mono", "SpaceFace Symbols", ui-monospace, monospace;
  /* STATION_STANDARD §2: the ledger face. Every money amount, price, quantity, percentage and
     coordinate reads in this, tabular, so figures align in a column and never change width as
     they tick. Declared on the global root so every screen inherits it, not only the station. */
  --dp-face-num:"Spline Sans Mono", "SpaceFace Symbols", ui-monospace, Consolas, monospace;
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

/* == THE CAP TOKENS, PRINTED ====================================================================
   These names replaced the kit's raster nine-slices on 2026-09-22 with a COMPUTED cap: a lit top
   rule, a dark sill and a seat shadow, "the whole illusion" of a raised key. The owner then ruled
   that CSS pretending to be a physical material looks awful. The names stay because six sheets and
   the inline pins in src/ui/kit/computedMaterial.js read them; every value is now printed.

     cap        a pressable ghost field         (the cut is the consumer's clip-path)
     cap-live   the one consequential verb:     flat lamp, dark ink
     cap-risk   destructive:                    ghost field, red rule along the bottom
     well       a place you type into:          a bottom rail, no box
     stock/pane a surface:                      the printed field
     chan       an input underline:             a rail, lit on focus
   Every lift, sink and edge is a no-op: there is no raised thing to shade. */
:root {
  --dp-cap-rest:linear-gradient(var(--dp-field-ink) 0 0);
  --dp-cap-hover:linear-gradient(var(--dp-field-ink-hi) 0 0);
  --dp-cap-press:linear-gradient(rgb(232 226 212 / .05) 0 0);
  --dp-cap-off:linear-gradient(rgb(232 226 212 / .04) 0 0);
  --dp-cap-lift:0 0 0 0 transparent;
  --dp-cap-sink:0 0 0 0 transparent;
  --dp-cap-off-edge:0 0 0 0 transparent;

  --dp-cap-live:linear-gradient(var(--dp-lamp) 0 0);
  --dp-cap-live-hover:linear-gradient(var(--dp-lamp-hot) 0 0);
  --dp-cap-live-lift:0 0 0 0 transparent;

  --dp-cap-risk:linear-gradient(0deg, var(--dp-danger) 2px, transparent 0), linear-gradient(var(--dp-field-ink) 0 0);
  --dp-cap-risk-lift:0 0 0 0 transparent;

  --dp-well-face:linear-gradient(0deg, var(--dp-rule-hi) 2px, transparent 0);
  --dp-well-sink:0 0 0 0 transparent;

  --dp-stock-face:linear-gradient(var(--dp-field) 0 0);
  --dp-stock-edge:0 0 0 0 transparent;

  --dp-pane-face:linear-gradient(var(--dp-field) 0 0);
  --dp-pane-edge:0 0 0 0 transparent;
  --dp-pane-live-face:linear-gradient(90deg, var(--dp-lamp) 2px, transparent 0), linear-gradient(var(--dp-field) 0 0);
  --dp-pane-live-edge:0 0 0 0 transparent;

  --dp-chan-rest:linear-gradient(0deg, var(--dp-rule-hi) 2px, transparent 0);
  --dp-chan-live:linear-gradient(0deg, var(--dp-lamp) 2px, transparent 0);
}

/* High contrast remaps the tokens, not the components: the whole system re-themes from here. */
html.sf-high-contrast {
  --dp-metal-0:#000; --dp-metal-1:#000; --dp-metal-2:#0a0a0a; --dp-metal-3:#111;
  --dp-metal-4:#1a1a1a; --dp-metal-hi:#8a8a8a;
  --dp-ink:#fff; --dp-ink-dim:#e8e8e8; --dp-ink-mute:#c9c9c9; --dp-text-3:#c9c9c9;
  --dp-lamp-dim:#c9a86a; --dp-lamp:#ffd98c; --dp-lamp-hot:#fff;
  --dp-danger:#ff6a54; --dp-danger-hot:#ffb0a0;
  --dp-rule:rgb(255 255 255 / .45); --dp-rule-hi:rgb(255 255 255 / .75);
  --dp-field:#000; --dp-field-ink:rgb(255 255 255 / .12); --dp-sheet:#000;
}
/* THE LAYER ORDER, declared once at the top of styles/ui.css and nowhere else:
     reset, tokens, base, components, screens, sf-finish, overrides
   sf-finish holds the gold-key finish (src/ui/orrery/tokens.js); overrides is for the forced-priority
   rules each screen job burns down. No other stylesheet is moved into a layer yet: moving unlayered
   rules into a layer flips normal-declaration precedence. */
`;

// The token layer is a stylesheet fragment, injected once by deckplate/index.js. No code here
// touches the DOM at import time (check-ui-effects pattern: import-before-DOM must hold).
