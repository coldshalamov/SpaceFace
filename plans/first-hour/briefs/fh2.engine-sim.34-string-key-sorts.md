# fh2-engine-sim-34: Tick-path sorts stop building strings to compare ids

- **Player gets:** Many small per-tick sorts and dedupes become decorate-once and ring buffers; less garbage in every fight.
- **Feel / skill / environment:** Feel: steady frames. Skill: none. Environment: none.
- **Design call:**
  - Specification: plans/first-hour/briefs/perf.string-key-sorts.md (audit P1, P3-P8; P2 and P9 excluded). Each site sorts by a String-minting comparator, runs a quadratic dedupe or slices/freezes per entity on a tick path. Replace by decorate-once sorts (compute the key once per element), ring buffers and stamp-keyed caches. Sort order and dedupe outcomes must be identical so replays stay exact. Skip runSession (job 01), which another job owns. Job 06 is folded in here (critic: one job removes the pattern): the Foundry press and arena toys (`_tickToys`, `_tickPressTrap`, ram, crusher, Cryo) in survivalArena.js stop sorting liveArenaBodies and liveProjectiles with the String-minting compareEntityIds; iterate `index.physicsDynamics` and `index.projectiles` in stable index order, reuse one scratch body and snapshot per pass, and gate `_tickPressTrap` on the press surge window or a body in reach. Counter proof: String(id) calls in the toy pass are 0, and two spawn orders give identical toy impulses. This job does the Swarm-route sites only; weapons.js and Adventure-only sites are job 34b.
  - Scope: Swarm-route sites in survivalWave, survivalArena, fields and swarmChain only.
  - Builder: the exact sites (audit P1, P3-P8) and files are in perf.string-key-sorts.md section 4; the files above are examples from that list and the report names every file actually touched.
- **Build:**
1. Work the P1, P3-P8 sites in the order of the brief; one commit by path per cluster of files.
2. Test per site that order and outcome equal the old implementation on a randomised fixture.
- **Files:** src/systems/survivalWave.js, src/systems/survivalArena.js, src/systems/fields.js, src/systems/swarmChain.js, test/string-key-sorts.test.mjs (new), test/arena-toys-order.test.mjs (new). **Lane:** sim
- **Deletes:** String-keyed tick-path sorts and quadratic dedupes.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/string-key-sorts.test.mjs; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-02
- **Wave:** 1
