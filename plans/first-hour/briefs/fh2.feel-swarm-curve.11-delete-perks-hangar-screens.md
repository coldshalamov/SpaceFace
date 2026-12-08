# fh2-feel-swarm-curve-11: The HUD perk chip and the Run Over perk line leave (DELTA on the landed ranked draft)

- **Player gets:** No dead picker, chip or Run Over line.
- **Feel / skill / environment:** Feel: honest screens. Skill: n/a. Environment: n/a.
- **Already landed (b5d7be239e3):** The setup-screen Perks row and the Hangar Rerolls track are gone from src/ui/screens/crucible.js ("No perk row" comment at about line 1444).
- **Design call (kept):** remove everything on screen that speaks of perks or a Hangar picker.
- **Still missing (this job builds only this):** the S12 perk chip in src/ui/orrery/hudAdapter.js (imports runPerkIds and SWARM_PERK_BY_ID, the SWARM_PERK_ICON map, the perk pulse counts near line 741); the Run Over perks line in crucible.js (about line 5057) and result.perks in src/systems/survivalResults.js (about line 1372); the dead perk imports at the top of crucible.js. If job 10 already removed a symbol, delete the importing line here.
- **Build:** edit crucible.js, hudAdapter.js, survivalResults.js; ui-bench shots of run-over and the crucible setup; open the PNGs.
- **Files:** src/ui/screens/crucible.js, src/ui/orrery/hudAdapter.js, src/systems/survivalResults.js. **Lane:** screens
- **Deletes:** The chip and the Run Over line.
- **Done means on:** Absent in play. No flag.
- **Check:** node scripts/ui-bench.mjs --shot=run-over and the crucible setup shot; open the PNGs
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-10
- **Wave:** 3
