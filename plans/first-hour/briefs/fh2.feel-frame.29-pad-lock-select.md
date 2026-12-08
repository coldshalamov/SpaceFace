# fh2-feel-frame-29-pad-lock-select: On a controller, flick the stick to lock a target and see the same circle

- **Player gets:** With a pad, hold LB and flick the right stick toward an enemy to lock the one in that direction; LB+R3 still walks the nearest enemies; B (while LB is held) releases the lock. The red circle, the lead glyph and the held frame appear exactly as with a mouse.
- **Feel / skill / environment:** Feel: a pad player gets the same two-fighter frame, not a worse game. Skill: flicking at a target in a crowd is the pad's aim skill. Environment: same as mouse; the lock scouts far hazards.
- **Design call:** AGENTS.md: input stays reachable by keyboard, mouse, controller and touch. Today the pad has cycleTarget (LB+R3, src/systems/gamepad.js) which picks nearest first, but no directional pick and no way to break a lock. Call: while LB is held, a right-stick deflection above 0.7 that was below 0.3 within the last 120 ms (a flick) calls selectNext with pointer = player position + stick direction x 300 WU, so the pick is the hostile nearest that point inside a 40 degree cone (hostile kind; LB+L3 keeps the object kind); no hostile in the cone falls back to the existing nearest pick. LB + B (cancel) clears the lock (existing cancel binding, LB modifier). The world pointer already draws at the stick aim point (job 14), so no render change is needed.
- **Build:**
  1. In src/systems/gamepad.js add the flick detector (two ring samples, no allocation) and the LB+cancel clear; both write the same intent the keyboard Tab and Escape-clear write, through the existing input intent path.
  2. In src/combat/targetSelect.js accept the cone arguments (pointer plus optional coneDeg) without changing the mouse behaviour.
  3. Add the two bindings' labels to src/data/inputBindingLabels.js so the HUD shows them.
  4. Tests: a flick right picks the hostile on the right; no hostile in the cone falls back; LB+B clears; the mouse Tab result is unchanged.
- **Files:** src/systems/gamepad.js, src/combat/targetSelect.js, src/data/inputBindingLabels.js, test/pad-lock-select.test.mjs (new). **Lane:** sim.
- **Deletes:** Nothing; the nearest-only pad pick stays as the fallback inside the same function.
- **Done means on:** Every pad flight session, switched on, no setting.
- **Check:** node --test test/pad-lock-select.test.mjs test/aim-point.test.mjs through own-tree; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check (the replays carry no pad input, so they must not move).
- **Budget:** 75 minutes. **Seat:** lane.
- **Depends on:** none
- **Wave:** 2
