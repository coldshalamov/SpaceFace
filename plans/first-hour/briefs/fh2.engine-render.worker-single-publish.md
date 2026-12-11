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

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Moved to the sim lane. onSimStep (wholeSimBrowserWorker.js:218-222) runs writePoseTable and writeRenderTable each step and each walks every body: the worker walks the world twice. Keep the render table only (poses, vitals columns after binary-vitals, beam/tether/projectile groups). Delete the pose table writer (:91), its transfer (:114) and the committed combat frame in the same job.
- **Depends on (current):** fh2-engine-render-combat-readers-move, fh2-engine-render-readers-camera-vfx-move

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile (through game-lock)`
- Before number (source): Step mean minus the sum of timed systems (about 1.37 ms untimed gap) and the lane.reply rows, once.
- Target: Untimed gap down by at least 0.5 ms; check:sim exact.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 60 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

Skipped 12-10 (Codex, 8 min, nothing committed): the main-thread combat/pose readers (simLaneMain.js:1611, 1825) and the held Continue admission path (:605, :939) still depend on the old combat packet/pose publishes, and RTB2 omits bodies owned by the combat packet (wholeSimBrowserWorker.js:206). Do the reader moves first (readers to RTB2, RTB2 includes those bodies), then retire the writers in the same job.

Reverted/skipped twice 12-10 (second try: codex, 5 min, no edits): the reader migration spans renderer.js PSE1 roster applier (needs occupant token + journal watermark), the in-page sim, the non-shared worker transport and the held Continue receipt, and the Swarm 6 bench skips onStep so it cannot show the target. Split into reader-by-reader jobs (RTB2 roster complete with packet-owned bodies first, then renderer applier, then Continue receipt, then retire writers); do not retry as one job.
