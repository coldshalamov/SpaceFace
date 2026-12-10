# fh2-engine-sim-01: A kill no longer copies the whole run record three or four times

- **Player gets:** Kill streaks in Swarm stop paying three or four whole-record serialisations per kill, so a god build that triples the kills does not triple that work (a CPU cost on the kill path, not a GC claim: job zero found GC is not the main hitch cause).
- **Feel / skill / environment:** Feel: smooth bursts when a whole pack dies in one throw. Skill: a skilled player who clears fast is not punished with hitches. Environment: every arena, because every kill pays through the run record.
- **Design call:**
  - Advisor call 4, item 1 (hitches first): "the run-envelope clones per kill in runSession (about 1,000 kills a run)". Waste X1 (design/program/waste/02-systems-survival-swarm.md): `cloneRun` is JSON.parse(JSON.stringify(run)) and runs for award, spend, setThreat, recordModifier, transitions and pilot offers; `_commitRun` then deep-validates the clone. A kill pays award twice plus swarmChain plus setThreat, so 3-4 full serialisations per kill.
  - Replace `cloneRun` on the counter paths with `forkRun(run, ...copyKeys)`: a shallow spread of the run plus a structured copy of ONLY the sub-records that call writes. award and spend copy `telemetry` and `pilot` (both are mutated in place: `next.telemetry.nonBankableCredits`, `next.pilot.banked`, via debitCredits and the level-up branch), and nothing else. `modifiers`, `draftHistory`, `shopHistory` are append-only by contract and are shared by reference; recordModifier copies the one array it pushes to (`.slice()`).
  - `setThreat` must test "did any of the three counters change" BEFORE it forks (today it clones first and returns false when nothing changed). It copies nothing: it writes primitives onto a spread.
  - Validation: keep `validateRunState(next)` unchanged for phase transitions (start, transition, end), which are rare. For counter commits add `validateRunDelta(next, copiedKeys)` in src/core/runState.js: the zero-allocation schema pass over the whole run (it is cheap) plus the non-JSON deep walk only over the copied sub-records. Shared sub-records were validated when they were committed.
  - Object identity still changes on every commit (RUN_LIFETIMES is a WeakMap keyed by run object and `_commitRun` re-keys it), so no consumer sees a stale run. Published event payloads do not change. Order of emitted events does not change.
  - Ordering: this job runs before the Swarm curve chain (fh2-feel-swarm-curve-04 onward) because both edit runSession.js; the ranked-draft slice (b5d7be239e3) has already landed.
  - Counter proof (no ms claim): deep clones per kill fall to 0 on award, spend and setThreat, asserted by a counter in the test.
- **Build:**
1. Add `forkRun` and `validateRunDelta` (runState.js); unit-test that a fork shares the append-only arrays and copies telemetry and pilot.
2. Move award, spend, setThreat, recordModifier and the three pilot paths onto forkRun; leave transition, end, start on cloneRun.
3. Delete `cloneRun` calls on moved paths; keep the helper only for the three phase paths and the `cloneRun(record)` freeze of a modifier record.
4. Test: a scripted burst of 200 awards and 200 setThreat calls commits the same run values as before and calls the deep non-JSON walk zero times; award of a level-up still banks the pilot pick on the copied pilot.
- **Files:** src/systems/runSession.js, src/core/runState.js, test/run-session-fork.test.mjs (new). **Lane:** sim
- **Deletes:** JSON clone and full deep validation of the run envelope on every counter event.
- **Done means on:** Every Swarm kill, level-up and spend pays through forkRun on the ordinary route; no flag. No flag, no default-off switch.
- **Check:** node --test test/run-session-fork.test.mjs plus the existing run-session and pilot tests; npm run -s check:sim and node scripts/engine/behaviour-lock.mjs check through own-tree (replay-exact: a moved hash is a bug in this job). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1

## Bench slot (2026-12-09)

Performance slot 6c in PERFORMANCE-PLAN.md. Bench: `npm run -s check:sim-budget; the number is the counter row this job names, committed with --lower.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
