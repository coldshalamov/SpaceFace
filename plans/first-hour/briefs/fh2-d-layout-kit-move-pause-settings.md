# fh2-d-layout-kit-move-pause-settings: Pause, Settings, Save/Load and Help are built from the kit

- **Player gets:** The same four screens, built so they cannot spill at any size.
- **Design call:** The per-screen size fixes that landed today are the reference look; the rebuild reproduces that look from kit primitives and deletes the hand-set sizes. Shoot before and after and compare.
- **Build:**
  1. Rewrite each screen's layout with Stack, Row, Grid and Panel.
  2. Fold their rows into the kit check.
- **Files:** src/ui/screens/pause.js, src/ui/screens/settings.js, src/ui/screens/saveLoad.js, src/ui/screens/help.js, scripts/check-ui-layout.mjs. **Lane:** screens.
- **Deletes:** Hand-set sizes and per-screen overflow patches in the four screens.
- **Done-when:** The four screens pass the kit check on the default build. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node scripts/ui-bench.mjs --shot=pause --walk (repeat per screen); node scripts/check-ui-layout.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-layout-kit-check, fh2-look-screens-sizes-pause-settings-save
