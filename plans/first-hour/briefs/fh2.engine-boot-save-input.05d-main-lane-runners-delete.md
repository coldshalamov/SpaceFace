# fh2-engine-boot-save-input-05d-main-lane-runners-delete: The page-thread simulation runner and the lane selector are deleted

- **Player gets:** Nothing visible; about 700 lines of a second simulation path leave, so a sim fix can no longer be missed on a lane nobody plays.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Part C2, after every test has moved (05, 05b, 05c). Exact cuts, by symbol, at HEAD (12-08):
- `src/core/simulationRunner.js`: the worker lane still imports four things from it (`advanceFixedTimestep`, `LOOP_FIXED_DT`, `MAX_CATCHUP_STEPS`, `frameSimStepCap`, `simLaneMain.js` line 100-105). Move those four, and `isHitchFrame` and its two constants if anything still imports them, into `src/core/fixedStep.js` (new) and delete the rest of the file, which is `createSimulationRunner` (line 170 to the end, about 680 lines).
- `src/core/presentationRunner.js`: keep `createPresentationRuntimeCloser` and the loop lifecycle states; delete every branch that runs when no lane runtime is present (the `simulationRunner` dependency that is an in-process runner, rather than the lane runtime handed over from `main.js` line 681). `main.js` lines 681 and 699 (`simulationRunner: ...`, `openCombatPictureSource`) read the lane runtime directly.
- Selector: delete `resolveSimLaneFlags`'s main arm and the `?simLane=main`, `sf.simLane` and `SPACEFACE_SIM_LANE` reading (`simLaneMain.js` lines 305-410), `ctx.simLane === 'main'` in `src/systems/gamepad.js` line 1450, the `simLane: 'main'` initial value in `src/ui/titleEntry.js` line 92, and the comment mentioning it in `src/render/tabletopPolicy.js` line 1480.
- NOT deleted, because the worker lane imports them: `src/core/inputCapture.js` (imported by `laneSimulationService.js`, `simLaneMain.js`, `src/systems/input.js` and the UI) and `src/core/loop.js` (30 lines, imported by `main.js`). The earlier brief wrongly listed them.
- Shared files: `gamepad.js` and `input.js` are also edited by the feel input jobs; this job serializes by file after them if they are still open, and carries no dependency on them.
- **Build:**
1. Create `fixedStep.js`; repoint `simLaneMain.js`; delete `simulationRunner.js` after the move.
2. Cut the `presentationRunner.js` branches and the selector pieces listed above, one file at a time with `node --check` after each.
3. `npm run -s check:sim` exact; lock 17/17.
- **Files:** src/core/simulationRunner.js, src/core/fixedStep.js (new), src/core/presentationRunner.js, src/core/simLaneMain.js, src/main.js, src/ui/titleEntry.js, src/systems/gamepad.js, src/render/tabletopPolicy.js. **Lane:** sim
- **Deletes:** `createSimulationRunner`, the in-process branches of the presentation runner and the lane selector.
- **Done means on:** The only route; the deleted code was never a choice in the player build after part A.
- **Check:** `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`; `node --check` on edited files; `node --test test/sim-lane-default-selection.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-05c-main-lane-tests-port-b, fh2-engine-boot-save-input-04-main-lane-scripts-repoint, fh2-engine-render-fence-delete, fh2-look-screens-motion-one-owner-render
- **Wave:** 6
