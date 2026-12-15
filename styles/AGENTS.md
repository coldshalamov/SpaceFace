# styles/ agent notes

Frontend iteration reference: [`docs/UI_VISUAL_ITERATION.md`](../docs/UI_VISUAL_ITERATION.md).
`scripts/ui-bench.mjs --shot=<id>` (offline, not shipped) photographs the real screen over a still.
Visual direction: [`design/frontend/ORRERY.md`](../design/frontend/ORRERY.md) and
[`design/frontend/STATION_STANDARD.md`](../design/frontend/STATION_STANDARD.md). The
no-fake-CSS-material law and the `12px` type floor in `scripts/check-type-floor.mjs` remain binding.
Rendering overview: `docs/systems/rendering.md`.

## One design system — ORRERY over Deckplate

**ORRERY (`src/ui/orrery/`) over Deckplate (`src/ui/deckplate/`) owns tokens, instruments, and screen layouts.**
Every colour, size, duration, face, and instrument recipe on a player surface comes from `--dp-*`
tokens (`src/ui/deckplate/tokens.js` + `src/ui/orrery/tokens.js`) and the `.dp-*` / `.k-*` / `.orr-*`
classes.

- **One token root.** No new `--xx-` prefix. Shared tokens belong in `src/ui/orrery/tokens.js` or
  `src/ui/deckplate/tokens.js`.
- **`12px` type floor (`node scripts/check-type-floor.mjs`).** `font-size` never drops below `12px`
  (or relative `em` below `max(12px, ...)`). A narrow viewport or dial condenses `Archivo`'s variable
  width (`"wdth" 78–100`) and tightens `letter-spacing` rather than shrinking below `12px`.
- **No new standalone screen stylesheets in `styles/`.** Screen compositions belong in
  `src/ui/orrery/` layout modules (or `src/ui/deckplate/screens.js`). Existing sheets in `styles/`
  are maintained in place until retired.

## What still binds

- Station screens, HUD roster/radar/objective/navigation information, accessibility hooks, focus
  behavior, and responsive reachability stay unless a tested replacement is clearer.
- Accessibility requires legibility, contrast, reduced motion/flash, and usable focus. Deckplate
  carries the reduced-motion and forced-colours variants in the token and layout layers; a consumer
  that re-implements them by hand has gone around the system.
- Fix invalidation, allocation, layering, cadence, and overdraw without lowering the intended
  presentation. No `backdrop-filter` in flight.
- Focused UI checks, a11y/contrast, UI performance, and an opened `ui-bench` PNG (plus `--walk` on
  its controls) are the evidence for a screen change.
