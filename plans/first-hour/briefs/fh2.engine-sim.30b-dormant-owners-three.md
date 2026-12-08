# fh2-engine-sim-30b: Archive, Verge and Frontier owners sleep in Swarm too

- **Player gets:** Three more Adventure-faction systems stop costing time in a Swarm fight.
- **Feel / skill / environment:** Feel: Swarm is not taxed for Adventure's politics. Skill: none. Environment: Swarm arenas.
- **Design call:**
  - plans/first-hour/briefs/rebuild.C-system-schedule.md critic fixes 4-5 for the remaining three: `ensureArchiveState` (faction_archive.js, archiveRedaction .174 ms), `ensureVergeState` plus a dormant-branch `_tickTreatment` (faction_verge.js:1922), `ensureFrontierState` all run before their gates. Same mechanism as job 30 (hoist normalisation to load and writers, export hasWork, register in SYSTEM_IDLE). Verge's `_tickTreatment` runs only if treatment state exists: hasWork returns true then.
  - Replay-exact.
- **Build:**
1. Per owner: hoist, hasWork, register; test malformed-fixture load equivalence.
- **Files:** src/systems/faction_archive.js, src/systems/faction_verge.js, src/systems/faction_frontier.js, src/runtime/authoritativeSystemManifest.js, test/dormant-owners-three.test.mjs (new). **Lane:** sim
- **Deletes:** Per-tick normalisation passes in three owners.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/dormant-owners-three.test.mjs and the faction tests; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-30
- **Wave:** 1
