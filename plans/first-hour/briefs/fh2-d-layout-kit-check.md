# fh2-d-layout-kit-check: One check fails any screen that overflows or overlaps at any shown size

- **Player gets:** A screen that spills out of its panel or covers another control fails the check before a player sees it.
- **Design call:** The kit's own check measures every registered screen at the show sizes (1280x720, 1920x1080, 2560x1440, a 390x844 phone) through the existing ui-layout-measure code: no child box exceeds its parent, no two interactive boxes overlap, no text box is clipped without a full-text path, every control is at least 44 px on touch. The per-screen size checks (check-new-game-layout, check-station-missions-layout, check-mobile-screen-layout, check-mobile-receipt-layout) become entries in this one script as their screens move onto the kit. Failing screens are listed by name with the box that broke.
- **Build:**
  1. Extend check-ui-layout.mjs with the four rules and a screen list.
  2. Test with a deliberately broken fixture screen.
- **Files:** scripts/check-ui-layout.mjs, scripts/lib/ui-layout-measure.mjs, scripts/lib/uiBenchAudit.mjs, test/kit-layout-check.test.mjs. **Lane:** screens.
- **Deletes:** Nothing yet; per-screen checks are deleted in the migration jobs.
- **Done-when:** check-ui-layout.mjs runs all four rules over the list on the default build. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/kit-layout-check.test.mjs; node scripts/check-ui-layout.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-layout-kit-primitives
