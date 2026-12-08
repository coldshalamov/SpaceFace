# fh2-feel-swarm-curve-11: Hangar picker and perk chips leave the screens

- **Player gets:** No dead picker, chip or Run Over line.
- **Feel / skill / environment:** Feel: honest screens. Skill: n/a. Environment: n/a.
- **Design call:**
  - Remove the Hangar picker, the HUD perk chip and the Run Over perk line.
- **Build:**
1. Edit crucible.js, hudAdapter.js, survivalResults.js.
2. ui-bench shots of run-over and the crucible setup; open the PNGs.
- **Files:** src/ui/screens/crucible.js, src/ui/orrery/hudAdapter.js, src/systems/survivalResults.js. **Lane:** screens
- **Deletes:** Picker and chips.
- **Done means on:** Absent in play. No flag.
- **Check:** node scripts/ui-bench.mjs --shot=run-over and the crucible setup shot; open the PNGs
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-10
- **Wave:** 3
