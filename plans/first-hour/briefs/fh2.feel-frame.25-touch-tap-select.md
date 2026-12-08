# fh2-feel-frame-25-touch-tap-select: On a phone, tap a body to lock it

- **Player gets:** Tap an enemy and it locks with its circle; tap a rock to select it; tap empty space to drop the lock. Pad already has its binding.
- **Feel / skill / environment:** Feel: touch gets the same instrument. Skill: same picks as Tab. Environment: same.
- **Design call:** sel.targeting S1 promised "Touch: tap a body = select it"; git grep finds no touch select edge. Call: a tap (press and release within 220 ms and 14 px) not on a control emits { kind: "pick", x, z } into state.input.selectEdges; selectNext gains kind "pick" resolving the nearest hostile or selectable object within 40 WU (hostile wins ties); an empty tap emits "clear". Deterministic like Tab. A tap that also fires the gun is still fire; the lock on a tap does not cancel firing. Touch is absent from the recorded tapes, so replays stay exact.
- **Build:**
  1. In src/systems/touch.js detect a tap and push the edge through the existing selectEdges writer in input.js.
  2. Add the pick kind to src/combat/targetSelect.js selectNext and edge consumption.
  3. Tests: a tap picks a hostile, a tap on a rock selects an object, an empty tap clears, hostile wins a tie, deterministic.
- **Files:** src/systems/touch.js, src/systems/input.js, src/combat/targetSelect.js, test/touch-tap-select.test.mjs. **Lane:** sim.
- **Deletes:** Nothing.
- **Done means on:** Every touch session.
- **Check:** node --test test/touch-tap-select.test.mjs test/aim-point.test.mjs through own-tree; npm run -s check:sim exact; behaviour-lock check.
- **Budget:** 75 minutes. **Seat:** lane.
- **Depends on:** none
- **Wave:** 2
