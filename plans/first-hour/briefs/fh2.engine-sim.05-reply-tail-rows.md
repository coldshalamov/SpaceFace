# fh2-engine-sim-05: The bench measures the world as the player build runs it, and the reply tail is split into named rows

- **Player gets:** Nothing visible; every speed number the plan uses stops including work the player build never does, and the real publication cost shows as named rows.
- **Feel / skill / environment:** Feel: the world keeps up in a crowded fight. Skill: none. Environment: none.
- **Design call:**
  - Advisor call 4 item 3 (tail), read at HEAD. The production bench (b4fde745950) reports step-only mean 14.66 ms (swarm6), 16.73 (swarm12), 16.06 (adventure) against a step mean of 17.83, 19.89, 20.27; the difference, "tail mean" 3.06-4.12 ms, is `reply.tailMs` = boundaryMs minus drain, steps and journal pack (laneSimulationService.js:3488).
  - VERDICT from the code: the tail is mostly bench-inflated. (1) The bench passes no `--ordinary-replies`, so every directive leaves `replyDetail` at its default (`msg.replyDetail !== false`, laneSimulationService.js:~3415) and the worker builds full entity vitals and `diffDomains` EVERY step; the browser asks for detail about every sixth step (bench comment, line 582-584: "Approximate the browser's 100 ms wall-timed detail with six fixed 60 Hz steps"). (2) `host.liveStep` exists only when `msg.combatDrawTransport` is set (laneSimulationService.js:2810-2818), which the bench does not send, so each reply also runs `collectWeaponVfxProjectiles` (:2887), which the player build skips. Consequence for the plan: swarm6 is already under 16.7 ms on the mean (14.66), so call 4 item 3's "ruling 2 loses urgency" applies to the swarm6 mean; the p99 (46 ms) and swarm12/adventure (16.7/16.1, no headroom for a god build) still need the work.
  - Job: make the bench production-shaped and give the remaining reply cost named rows. `--ordinary-replies` becomes the bench default (the flag is removed) and the bench sends `combatDrawTransport` with the flight-step flags the browser worker sends, so published means are what the player build pays. Add profiler rows `lane.reply.vitals`, `lane.reply.aux`, `lane.reply.domains`, `lane.reply.events`, `lane.reply.spawnInfo` inside the reply builder (profile gate only), shown in the per-system table.
  - Re-take: design/program/engine/budget.json (job 10) is baselined from this production-shaped bench on the T4 VM, so job 10 depends on this job. Old bench JSON in .devshots/sim-bench is history, not a baseline.
  - Lane note (critic): src/runtime is declared part of the sim lane for this job; laneSimulationService.js has one writer at a time. fh2-engine-render-worker-single-publish edits wholeSimBrowserWorker.js and the publish files, not the reply rows here, so the two do not overlap; if the builder needs a worker-publish file the report says so.
- **Build:**
1. Bench: default ordinary replies; send the transport flags; keep a `--full-replies` switch for the one A/B that wants the old shape (this is a bench argument, not a game switch).
2. Add the five reply rows; print them in the per-system table.
3. Test: the bench arguments parse; the reply content for a 600-tick scripted sequence is unchanged by the row instrumentation.
- **Files:** scripts/bench-sim-fight.mjs, src/runtime/laneSimulationService.js, src/core/simStepProfiler.js, test/lane-reply-tail.test.mjs (new). **Lane:** sim (plus runtime: this job edits src/runtime/laneSimulationService.js; the sim lane owns that one file for the duration)
- **Deletes:** The bench-only full-detail reply and the bench-only vfx projectile collect.
- **Done means on:** Every later bench number is production-shaped. No flag, no default-off switch.
- **Check:** node --test test/lane-reply-tail.test.mjs; one run of node scripts/bench-sim-fight.mjs --scene=swarm6 --profile on the T4 prints the new rows. Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
