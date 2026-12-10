# fh2-d-chart-input: The chart is fully usable by keyboard, mouse, controller and touch

- **Player gets:** Pan, zoom and pick on the chart with the device in your hands: wheel and drag, arrow keys and plus/minus, stick and triggers, pinch and two-finger drag.
- **Design call:** One input map for all four devices through the existing input contexts, no per-device code path in the view. Keyboard: arrows pan, plus/minus zoom, Tab and Shift-Tab step through marks, Enter selects, Esc closes. Mouse: wheel zooms at the cursor, drag pans, click selects, double-click fits. Controller: left stick pans, triggers zoom, d-pad steps marks, A selects, B closes. Touch: pinch zoom, drag pan, tap selects, double-tap fits, 44 px targets. Key hints follow the active device. mapControlMap.js and mapCamera.js are folded into chartInput.js.
- **Build:**
  1. chartInput.js and the chart context in inputContexts.js.
  2. Move mapControlMap.js and mapCamera.js callers; delete both.
  3. Test: synthesize each device through the live input path and assert the same pan, zoom and select results.
- **Files:** src/ui/chart/chartInput.js, src/ui/map/mapControlMap.js, src/ui/map/mapCamera.js, src/data/inputContexts.js, test/chart-input.test.mjs. **Lane:** screens.
- **Deletes:** src/ui/map/mapControlMap.js and src/ui/map/mapCamera.js.
- **Done-when:** All four devices drive the chart in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/chart-input.test.mjs; npm run -s check:sim (input reach touched).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-chart-layers
