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
- **Lead ruling (12-09, verified at HEAD — resolves the determinism contradiction in the design call above):**
  1. **Replay-exact wins.** The toy-pass "iterate index order instead of sorted bodies" change is REJECTED: `_tickToys` delivers impulses/emits sequentially per entity, so candidate-set order is behaviour. Instead every converted sort is decorate-once with key computed once per element and the IDENTICAL String(id) ordering preserved — same output order bit-for-bit, check:sim golden unchanged, moved hash = bug. The two-spawn-order impulse test proves the decorate-once equivalence, not an index-order switch.
  2. **Spec committed:** perf.string-key-sorts.md landed at eaaf27f67b1 (was untracked). Its P1/P3-P8 site list is the scope; reconcile against HEAD before building (several sites already landed: sim-02 removed wave-director minting, sim-47 did copyBucket — do NOT redo copyBucket; survivalWave/swarmChain may be no-ops — verify and report per site).
  3. **Remaining verified sites at HEAD:** fields.js well-grind sort :2456, cmpEntityId def :3197 uses :3654/:3667, _releasedIds sort :3685; survivalArena compareEntityIds :1008-1014 uses :1040/:1099, inline String tie-break :3084.
  4. **Blocker stands:** survivalArena.js is MM dirty (staged swallowAt removal + unstaged entityIndexLane refactor overlapping job-34 regions) owned by another agent — do not dispatch until it lands/clears. When dispatched: own-commit begin per file, own hunks only.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-02
- **Wave:** 1
