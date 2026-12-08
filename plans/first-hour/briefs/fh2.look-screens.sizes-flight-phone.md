# fh2-look-screens-sizes-flight-phone: The phone deck is thumb-sized and clear

- **Player gets:** On a phone every control is at least 44 px and clear of the stick and the wheel.
- **Feel / skill / environment:** Feel: a deck that never fights your thumbs. Skill: none. Environment: the play area stays clear.
- **Design call:** Numbers: stick zone is the bottom-left 28% of width by 38% of height; wheel zone is the bottom-right 28% by 38%; minimum control 44 x 44 px; minimum gap between controls 12 px; safe-area insets respected on every side. Phone shots need `--phone`. Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `mobile-flight,mobile-stick,mobile-boost,mobile-brake,mobile-wheel,mobile-line` with `--phone`.
2. Fix the capped findings in the mobile CSS source to the numbers above.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/systems/mobile/mobileCssSource.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Every phone flight.
- **Check:** The shoot command above, first eight findings cleared.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-tk-lead-socket-style
- **Wave:** 3
