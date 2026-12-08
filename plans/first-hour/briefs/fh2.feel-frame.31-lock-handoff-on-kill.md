# fh2-feel-frame-31-lock-handoff-on-kill: Kill your lock and the circle jumps to the next enemy, the shot glides

- **Player gets:** When the locked enemy dies the red circle blooms on the nearest hostile to your pointer the same instant, the frame glides to the new two-point shot, and you never have to re-press Tab in a crowd. With no hostile near, the circle retracts and the camera eases back over 1.05 s.
- **Feel / skill / environment:** Feel: fighting-game flow, no snap at the end of every kill. Skill: you chain kills by aiming; a master sweeps a crowd with the pointer and the lock follows. Environment: in a crowd the lock is never lost to a stray frame.
- **Design call:** Today the lock is cleared by its target leaving (clearRecycledEntityPointers in src/core/coreSystem.js sets player.targetId to null) and the frame snaps back; no job decided what happens next. Call: when the cleared target was the locked HOSTILE (targetKind not object), the same function immediately picks selectNext(state, 'hostile', pointerWorld, null) where pointerWorld is the sim aim point (aimPoint.js resolved pointer, or the stick aim for a pad), accepting only a hostile within 900 WU of the player and 450 WU of the pointer; if none, no lock. One path, same tick, no timer. A manual Tab the same tick wins because input runs after. Objects (Shift-Tab) never hand off. The retract and the 02 zoom-return spring already ease the camera (zoomInSettleS 1.05); a hand-off between two hostiles keeps the lock fit's own 0.30 s zoom-out settle so the frame glides rather than snaps.
- **Build:**
  1. In src/combat/targetSelect.js add handoffAfterKill(state, deadId, pointerWorld), pure, returning the pick or null.
  2. In clearRecycledEntityPointers (src/core/coreSystem.js) call it when the cleared id was the locked hostile and write the result to player.targetId.
  3. Keep the 900 and 450 WU caps as two named constants at the top of targetSelect.js beside the existing selection radii.
  4. Tests: kill with another hostile near the pointer hands off; none near clears; objects never hand off; mouse Tab unchanged.
- **Files:** src/combat/targetSelect.js, src/core/coreSystem.js, test/lock-handoff.test.mjs (new). **Lane:** sim.
- **Deletes:** Nothing; this fills the gap after the lock's target is gone.
- **Done means on:** Every kill of a locked hostile in Swarm and Adventure; replays move only if one locks and kills (if a golden moves, re-record it in the same change and say so).
- **Check:** node --test test/lock-handoff.test.mjs test/aim-point.test.mjs through own-tree; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check.
- **Budget:** 70 minutes. **Seat:** lane.
- **Depends on:** none
- **Wave:** 2
