# fh2-look-screens-hud-delete-gyre-cloak-slots: The power bar has no Gyre or Cloak slots

- **Player gets:** The flight power bar shows only powers that exist: Travel at the head, then Pull, Shove, Pin, Bomb, Plow and Rope. Nothing dead sits in the row, and Adventure no longer shows Gyre or Cloak.
- **Feel / skill / environment:** Feel: a tidy, honest bar. Skill: none. Environment: none.
- **Design call:** Advisor call 3, UI ruling 3: "Gyre and Cloak leave the adapter" (R18 bans the Gyre). Slots 7 and 8 go from the UI. Slot indices 0-6 stay exactly as they are; slot 0 stays Travel (`power_travel_burn`), because `fh2-look-screens-tk-lead-socket-row` adds Telekinesis as a separate lead entry, not by renumbering. The sim power `gyreSnare` stays as sim state until a sim job removes it; this job removes only what the UI reads. In Swarm the rail already hides these through `swarmRailSlotAllowed`, so the visible change is Adventure. Lane builder, not deepseek: it touches the boot registry.
- **Build:**
1. `src/ui/orrery/hudAdapter.js`: delete GYRE and CLOAK from GROUP_NAME, GROUP_ICON, GROUP_POWER, PRESENTED_ID, the slot-7 and slot-8 rows, their isHeld and isFiring branches and the `acts?.gyreSnare` checks.
2. Delete `src/ui/gyreHud.js`, its import (line 117) and entry (line 611) in `src/core/registry.js`, and its entry in `src/ui/gameGraphModules.js`.
3. Remove the cloak action from `src/ui/contextWheel.js`, the cloak line from `src/ui/crucibleCombatReadout.js`, `GYRE_IDENTITY` and the `power_gyre` mask from `src/ui/deckplate/screens.js`, and the gyre/cloak rows in `src/ui/arsenalDenials.js`. Confirm with `git grep -n -i -E "gyre|cloak" -- src/ui src/core/registry.js` that no reader is left.
4. Update `test/orrery-hud-adapter.test.mjs`, `test/power-rail.test.mjs`, `test/worker-power-rail-view.test.mjs` to the remaining slots.
- **Files:** `src/ui/orrery/hudAdapter.js`, `src/ui/gyreHud.js`, `src/core/registry.js`, `src/ui/gameGraphModules.js`, `src/ui/contextWheel.js`, `src/ui/crucibleCombatReadout.js`, `src/ui/deckplate/screens.js`, `src/ui/arsenalDenials.js`, `src/ui/powerRail.js`, `test/orrery-hud-adapter.test.mjs`, `test/power-rail.test.mjs`, `test/worker-power-rail-view.test.mjs`. **Lane:** screens
- **Deletes:** Gyre and Cloak slot code, the gyre HUD pill module and its registry entry.
- **Done means on:** The Adventure power bar every flight; boot still registers cleanly.
- **Check:** `node --test test/orrery-hud-adapter.test.mjs test/power-rail.test.mjs test/worker-power-rail-view.test.mjs`; `npm run -s check:sim` (proves nothing in core moved); `node scripts/ui-bench.mjs --shot=power-rail` (open the PNG).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-dead-body-render-deletes, fh2-look-bodies-ashline-palette-delete
- **Wave:** 1
