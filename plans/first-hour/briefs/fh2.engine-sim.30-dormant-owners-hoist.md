# fh2-engine-sim-30: The Vael and Understory owners sleep in Swarm without losing owed work

- **Player gets:** Five Adventure-faction systems stop costing time in a Swarm fight while their open obligations still tick.
- **Feel / skill / environment:** Feel: Swarm is not taxed for Adventure's politics. Skill: none. Environment: Swarm arenas.
- **Design call:**
  - plans/first-hour/briefs/rebuild.C-system-schedule.md critic fixes 4, 5 and 6. The five owners vaelLiens, archiveRedaction, vergeCourt, frontierHomesteads and understory run in Swarm on purpose (SYSTEM_MODE_DECLARATIONS keeps them MODE_SCOPE_COMBAT_FLIGHT) with a dormant gate, but run work BEFORE the gate. This job builds the mechanism and does the first two owners; job 30b does the other three.
  - Mechanism: (1) the owner exports `hasWork(state)`, O(1), reading a counter the owner maintains (open obligations, equipped heads, live bodies); (2) the manifest gains `SYSTEM_IDLE` (id to hasWork) and the stepper skips an owner whose hasWork is false AND whose pending-event queue is empty (both stepper paths, measured and unmeasured, stay); (3) the save-normalisation pass (`ensureVaelState`, faction_vael.js:219-370: Object.keys over six maps and dropMalformed over six arrays; `ensureUnderstoryState` plus two receiver methods, faction_understory.js:2130-2132) moves to `save:loaded` and the owner's writers.
  - Warden escort ships carry `faction_vael` in Swarm (enemies.js:451-452), so vael's gate is open while one lives: hasWork must say true then. The oracle test counts gate-open ticks at swarm12 and judges vael only on gate-closed ticks. Expected saving of both owners about 0.4 ms (vaelLiens .353 plus understory), judged by the budget table; critic fix 6 says skipping a first-statement-return owner saves little, so no more is claimed.
  - Replay-exact: pre-gate work moves to load and writers, where the same state results.
- **Build:**
1. vael and understory: move ensure*State to load and writers; add hasWork; test that loading a malformed fixture normalises exactly as the tick pass did.
2. Manifest SYSTEM_IDLE and the stepper skip; oracle test of gate-open and gate-closed ticks.
- **Files:** src/systems/faction_vael.js, src/systems/faction_understory.js, src/runtime/authoritativeSystemManifest.js, src/core/authoritativeSimStep.js, test/dormant-owners-hoist.test.mjs (new). **Lane:** sim
- **Deletes:** Per-tick save-normalisation passes in two owners.
- **Done means on:** On: Swarm skips idle owners on the ordinary route. No flag, no default-off switch.
- **Check:** node --test test/dormant-owners-hoist.test.mjs and the faction tests; npm run -s check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-29
- **Wave:** 1
