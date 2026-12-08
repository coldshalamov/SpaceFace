# fh2-engine-render-load-step-hooks: The loading step has a bodies slot and a late-draw count

- **Player gets:** New Game and Continue in Adventure show the veil once and open on finished scenes; the game counts any body that was drawn late.
- **Feel / skill / environment:** Feel: handed a finished place. Skill: none. Environment: the first rope target is there on frame one.
- **Design call:**
- Carries the sim-lane half of `adventure-opening-load` and `archetype-load-step` (lane split). `loadSession.js` gets a `bodies` step slot that awaits a resident-set callback (a resolved stub until the render job fills it) and the `adventure-opening` and `continue` step lists beside the Swarm one. `frameTruth.js` gets a `drawMisses` object (counts per kind: ship, rock, wreck, pickup, vfx) with one exported `noteDrawMiss(kind)`; render jobs call it when a body must be built in flight, and it should stay zero.
- The veil waits for the step; no timer fails it open. Failure raises the existing Retry pane.
- **Build:**
1. Add the `bodies` slot and the two Adventure step lists to `loadSession.js`.
2. Route `newGameBoot.js` and the Continue path through `load()`; delete the old opening plan calls in those two files.
3. Add `drawMisses` and `noteDrawMiss` to `frameTruth.js`.
4. Test: the veil drops only after the step reports complete; `noteDrawMiss` counts.
- **Files:** src/core/loadSession.js, src/core/newGameBoot.js, src/core/frameTruth.js, test/load-session-bodies-step.test.mjs (new). **Lane:** sim
- **Deletes:** The old Adventure opening route in newGameBoot.js.
- **Done means on:** Both Adventure doors take it.
- **Check:** `node --test test/load-session-bodies-step.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
