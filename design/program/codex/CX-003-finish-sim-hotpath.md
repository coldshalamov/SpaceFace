# CX-003: Finish PR #1139 (the sim hot path) with exact equivalence, and land it

Chunk: A · Wave 2 · Conflicts: any plan editing `src/core/physics.js`, `spatialHash.js`, `sim.js`,
`src/systems/fields.js`, `aiPorts.js`, `src/ai/perception.js` or `pack/packBrain.js`

## The truth
ChatGPT Pro opened draft PR #1139 (`pro/sim-hotpath`, base `7e6ff3e57e`) and ran out of room. Done:
- H1: two counter commits imported.
- H2: before-profiles.
- Parts of H3: contact-evidence scratch, AI ports, perception and field allocations.
- Parts of H4: shared main/projectile coordinate storage.

Open: H3's controlled allocation result, the rest of H4, all of H5 (physics geometry cache, the tactical-AI hazard-gap
cache, fields scratch), H6 (preserve the replay hash, the Swarm counters and the 3,600-tick owned-state equality after
every change) and H7 (after-profiles plus 10 interleaved A/B runs). It conflicts with master (2026-12-01). Its diff
adds about 136k lines, mostly JSON profiles and gz fixtures.

## Build
#1139 was closed unmerged on 2026-12-03 (see the lead finding below), so these steps are history. Never check out
a branch or run `git merge` in the shared checkout (root `AGENTS.md`); port single commits onto master instead.

1. Check out the branch. Merge master into it; never rebase. Resolve the conflicts so that **master's behaviour
   wins**. Today's master changed boss AI (seat validation), stragglers hunting, and power cooldowns. Re-prove
   equivalence against the NEW master: the same check:sim sha256, the same Swarm counters and fingerprint, and
   3,600-tick owned-state equality for every touched owner.
2. Finish H3-H5. Write one commit per system, each with its equivalence proof.
3. **H7 measure:** 10 interleaved A/B runs per scenario (Swarm round 20 seed 73311, Helios peak), recording the median
   and p95 sim step ms and the allocated bytes per tick.
4. **Repo hygiene:**
   - move profile JSON over 1 MB out of `docs/` into `.devshots/codex/hotpath/` (untracked);
   - keep the markdown tables in `docs/`;
   - keep the gz fixtures only if a test reads them.
5. Mark the PR ready, merge with `--no-ff` into master after `npm run gate:show` passes, and push.

## Targets
| Target | Measure |
|---|---|
| Replay sha256 identical to master's at merge time | `npm run check:sim` |
| Sim step median CPU -35% and allocated bytes per tick -80% in Swarm round 20 | H7 A/B |
| No tracked file over 2 MB added | `git diff --stat` |

## Don'ts
- Never re-record the golden in this plan. A moved hash means the equivalence is broken: fix it.
- Never change AI cadence, populations or physics accuracy to save time.

## Lead finding after Pro's final report (2026-12-01 evening): #1139 is equivalent but not faster; find where the 12-17 ms goes
PR #1139 is now "ready" at `e0658c0b`, with 15 commits.
- **It is exactly equivalent:** check:sim sha256 unchanged, 19 of 19 Swarm result groups and the state fingerprints
  identical.
- **It is not faster.** Process CPU per sim tick, median of 10 interleaved A/B runs:

| Scenario | Master | Branch | Change |
|---|---:|---:|---:|
| Swarm round 20 | 12.27 ms | 12.26 ms | -0.10% |
| Busy Adventure | 16.83 ms | 16.96 ms | +0.77% |
| 47a replay | 0.632 ms | 0.652 ms | +3.19% |

- **Its local reductions were real but off the critical path.** Hazard-gap square roots fell from 1.63M to 0.35M,
  geometry multiplies from 3.77M to 0.065M, and field insertions from 489k to 1.9k, yet total CPU did not move.
- **The allocation target is unverified,** and H4 (a shared spatial query) is partial.

**The real finding:** the sim costs **12.3 ms per tick in Swarm round 20 and 16.8 ms in busy Adventure.** At a 60 Hz
fixed step the budget is 16.67 ms, so busy Adventure cannot keep up on the owner's laptop. That causes catch-up steps
and an uneven pace, a likely root of the owner's "jarring feel" complaint.

**So:**
1. **#1139 was closed unmerged on 2026-12-03.** Its commits are worth porting only where your own interleaved A/B
   shows them lowering Swarm r20 or busy-Adventure CPU by more than the run IQR.
2. **Profile the real time per tick, per owner** with a sampling CPU profile (`--cpu-prof` on the sim worker in the
   headless bench: `scripts/bench-sim-fight.mjs` and `scripts/profile-sim-hotpath.mjs` exist on the branch). Rank by
   self time, not by operation counts. Pro optimised counted operations, which were not where the time is.
3. **The target that matters:** busy Adventure ≤ 8 ms per tick, and Swarm r20 ≤ 7 ms per tick, on the owner's laptop.
   That headroom lets the worker never fall behind 60 Hz, and leaves CPU for 60 fps rendering (CX-001).
   - Get there with architecture (R14): time-slicing low-priority owners across ticks, with deterministic and tested
     schedules; spatial queries shared per tick; dormancy for far, idle bodies (PR #1137's dormancy branch has
     counters); and data layout (typed arrays for hot loops).
   - Never by fewer bodies, less AI or lower accuracy.
4. Any schedule change that alters results is a sim change. Re-record the golden in the same commit, and prove that
   Swarm's counters and fingerprints stay within the plan's tolerance, or explain why the change is the intended
   behaviour.
