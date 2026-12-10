# fh2-d-layout-kit-move-swarm-screens: The level-up hand, the Swarm door and Run Over are built from the kit

- **Player gets:** The screens a Swarm player sees every run, built so they cannot overflow.
- **Design call:** Same method as the first move job. The card faces keep their look; only the layout and sizes change hands to the kit.
- **Build:**
  1. Rewrite layout with the primitives.
  2. Fold their rows into the kit check.
- **Files:** src/ui/pilotCards.js, src/ui/pilotCardsCss.js, src/ui/screens/gameOver.js, src/ui/screens/resultsSheet.js, scripts/check-ui-layout.mjs. **Lane:** screens.
- **Deletes:** Hand-set sizes in the four files.
- **Done-when:** These screens pass the kit check on the default build. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node scripts/ui-bench.mjs --shot=draft --walk (repeat per screen); node scripts/check-ui-layout.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-layout-kit-move-pause-settings, fh2-look-screens-sizes-draft-and-results, fh2-look-screens-sizes-run-over
