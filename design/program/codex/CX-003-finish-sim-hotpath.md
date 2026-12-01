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
