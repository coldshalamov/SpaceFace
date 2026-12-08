# fh2-engine-sim-46: The worker's reply stops rebuilding what did not change

- **Player gets:** Nothing visible; the 3-4 ms every step spends after the simulation finishes, before the reply leaves the worker, comes down, so a crowded fight has more of the 16.7 ms for the fight.
- **Feel / skill / environment:** Feel: the world keeps up in a crowd. Skill: none. Environment: none.
- **Design call:**
  - Advisor call 4 ruling 3, settled by the job zero read (design/program/waste/24-hitch-gc.md, "What Tail mean ms measures"): the tail is the production worker's reply residual in `projectSimulationTurn` (src/runtime/laneSimulationService.js:3355, the `tailMs` stamp at about :3488): entity-vitals collection, aux and domain diff construction (`diffDomains`, :1742), event drain, and spawn/ack assembly. It is not bench bookkeeping, so it gets its own job. Fix the structure, not the symptoms.
  - It runs after `fh2-engine-sim-05` (which adds the named rows `lane.reply.vitals`, `.aux`, `.domains`, `.events`, `.spawnInfo` and makes the bench production-shaped, so the before and after are the same rows) and after the allocation owner (`fh2-engine-render-sim-garbage`); laneSimulationService.js has one writer at a time.
  - Four changes, one per row, designed here:
    1. **Vitals by change stamp.** `collectEntityVitals` (:1001) visits only entities whose runtime change stamp moved since the last reply (hull, shield, pose bucket, flags) and reuses the previous row for the rest; the shadow compare stays as the final guard so the rows published are identical.
    2. **Domains by version.** `diffDomains` compares each domain's publish version first and builds a diff object only for domains whose version moved; an unmoved domain costs one integer compare.
    3. **Events and ack into reply-owned buffers.** The event drain and the spawn/ack assembly write into buffers the reply owns and reuses; the structured clone at post time is the one copy. Spawn info reads the admission list of job 45 directly instead of re-walking the entity table.
    4. **Aux built only when asked.** Aux rows are assembled on the steps the browser asks for detail about (about every sixth), not on every step.
  - Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
  - Number (one bench run decides): `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` through game-lock; the sum of the five `lane.reply.*` rows falls against the same bench before the job (the T4 table at b4fde745950 has tail 3.06-4.12 ms). A step that fails to move its row is reverted.
- **Build:**
1. Change-stamped vitals collection.
2. Version-gated `diffDomains`.
3. Reply-owned event and ack buffers; spawn info from the admission list.
4. Detail-step-only aux.
5. Test (test/lane-reply-residual.test.mjs, new): for a 600-tick scripted sequence the published reply content equals the old path's; an unmoved domain builds no diff object; an unchanged entity row is the same object as the previous one.
- **Files:** src/runtime/laneSimulationService.js, src/core/simStepProfiler.js, test/lane-reply-residual.test.mjs (new). **Lane:** sim (src/runtime is declared part of the sim lane for this job)
- **Deletes:** The every-step full vitals walk and the every-step domain diff construction.
- **Done means on:** Always; the only reply path. No flag, no default-off switch.
- **Check:** node --test test/lane-reply-residual.test.mjs test/sim-lane-reply-steps.test.mjs; npm run -s check:sim; the one bench run above.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-05, fh2-engine-render-sim-garbage, fh2-engine-sim-45
- **Wave:** 2
