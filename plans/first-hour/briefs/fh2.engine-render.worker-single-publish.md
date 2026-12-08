# fh2-engine-render-worker-single-publish: The worker publishes each step once

- **Player gets:** Half the per-step publishing work leaves the worker; the world holds pace in a crowded fight.
- **Feel / skill / environment:** Feel: more headroom for the fight. Skill: none. Environment: none.
- **Design call:**
- Advisor call 4: "the render lane's next packet is the next TARGET.md structure". The worker at `wholeSimBrowserWorker.js` writes pose table (line 220) and render table (221, and 949 on the second site) and the committed combat frame (about 1080). Keep RTB2 only. Replay-exact: publication, not computation.
- Delete `writePoseTable`, the combat-frame and draw-packet publication, and the `combatPicturePublisher` call.
- Lands in the same wave as the reader moves so two presented clocks coexist for the shortest window (the ring cannot jitter against a second clock).
- **Build:**
1. Delete the writers and their imports in the worker.
2. Delete `src/runtime/combatDrawPacket.js`, `committedCombatFrame.js` and `combatPicturePublisher.js` after `git grep` shows no caller.
3. Delete their tests; rewrite `test/pose-table-combat-coverage.test.mjs` onto the render table.
- **Files:** src/core/wholeSimBrowserWorker.js, src/runtime/combatDrawPacket.js, src/runtime/committedCombatFrame.js, src/runtime/combatPicturePublisher.js, src/core/simPoseTable.js. **Lane:** sim
- **Deletes:** The pose table writer, committed combat frame, draw packet, picture publisher.
- **Done means on:** The only publication.
- **Check:** `npm run -s check:sim` exact; `node scripts/engine/behaviour-lock.mjs check` 17 of 17; `node --test test/render-table-combat-groups.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-combat-readers-move, fh2-engine-render-readers-camera-vfx-move
- **Wave:** 1
