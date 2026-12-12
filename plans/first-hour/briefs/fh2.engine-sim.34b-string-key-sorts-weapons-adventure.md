# fh2-engine-sim-34b: The weapons sort sites and the Adventure-only sort sites stop building strings

- **Player gets:** Dense fire and Adventure fights shed the same per-tick string garbage the Swarm hall lost in job 34.
- **Feel / skill / environment:** Feel: steady frames when the god build fires. Skill: none. Environment: none.
- **Design call:**
  - Remainder of plans/first-hour/briefs/perf.string-key-sorts.md (audit P1, P3-P8) after job 34: every site in src/systems/weapons.js and the sites only reachable from Adventure (section 4 of that brief lists them; the report names each file touched). Same rule as job 34: decorate-once sorts, ring buffers, stamp-keyed caches; sort order and dedupe outcomes identical so replays stay exact.
  - Runs after the projectile chain because jobs 13 and 14b also edit weapons.js; this job takes the file last so it has one writer at a time.
  - Counter proof: String(id) calls in the converted comparators are 0 on a 600-tick god-load fixture.
- **Build:**
1. Work the weapons.js sites, then the Adventure-only sites, one commit by path per cluster.
2. Test per site that order and outcome equal the old implementation on a randomised fixture.
- **Files:** src/systems/weapons.js, test/string-key-sorts-weapons.test.mjs (new), src/matter/reactive/step.js, src/systems/reactiveMatter.js, src/combat/impulseKernel.js, src/core/fields/fieldStepAccelerator.js, src/ai/stack.js, src/combat/attachments.js, src/core/constraints/masslineController.js, src/systems/spectrum/live.js, src/systems/spectrum/model.js, src/systems/spectrum/index.js. **Lane:** sim
- **Deletes:** String-keyed tick-path sorts and quadratic dedupes at those sites.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/string-key-sorts-weapons.test.mjs; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-34, fh2-engine-sim-13, fh2-engine-sim-14b
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6c in PERFORMANCE-PLAN.md. Bench: `npm run -s check:sim-budget; the number is the counter row this job names, committed with --lower.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
