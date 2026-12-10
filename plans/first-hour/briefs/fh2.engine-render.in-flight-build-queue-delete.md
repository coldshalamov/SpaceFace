# fh2-engine-render-in-flight-build-queue-delete: Nothing is built, upgraded or swapped while you fly

- **Player gets:** No ship ever turns from a plain shape into its real hull in front of you; frames stop dropping when a new ship arrives.
- **Feel / skill / environment:** Feel: solidity. Skill: none. Environment: none.
- **Design call:**
- Global plan R2 and call 4 section 1 (hitches first). Rebuild.E stage 4: in flight nothing builds, decodes, uploads, compiles, admits or holds a body. No stand-in, no upgrade, no ready flag.
- Delete the authored upgrade queue (`enqueueBoundaryUpgrade` callers at `partsLibrary.js` 3320, 3495, 4267; `authoredUpgradePolicy.js` `authoredUpgradeConcurrencyLimit`) and the parts-library admission throttles (`render-frame.partslibrary-throttles` is absorbed). `requestAuthoredUpgrade` marks on stand-ins go with it.
- Keep `bodyDrawn(id)` as the one "is it on screen" predicate (a new function in `entityMeshVisibility.js`'s successor); replace every `!!entity.mesh` test of "drawn".
- **Build:**
1. Remove the three `enqueueBoundaryUpgrade` call sites and the wrappers that return stand-ins for ships, cargo capsules, stations and place props; the factory returns the resident template or the archetype instance.
2. Delete `authoredUpgradePolicy.js` and its tests; delete throttle constants in `partsLibrary.js`.
3. Add `bodyDrawn(id)` and move the readers found by `git grep -n "\.mesh\b" -- src/render src/ui`.
4. Rewrite pinned tests with the new rule in the message.
- **Files:** src/render/partsLibrary.js, src/render/authoredUpgradePolicy.js, src/render/visualFactory.js, src/render/entityMeshVisibility.js, src/render/renderer.js, src/render/visualOverrides.js, test/authored-upgrade-policy.test.mjs. **Lane:** render
- **Deletes:** The authored upgrade queue, concurrency limit, throttles and stand-in wrappers.
- **Done means on:** One path; nothing remains behind a flag.
- **Check:** `node --test test/archetype-closure.test.mjs test/ready-packaged-bodies.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-resident-actor-templates, fh2-engine-render-archetype-load-step, fh2-perf-frame-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Ready now (dependencies landed). Remove enqueueBoundaryUpgrade call sites (partsLibrary.js:3320, 3495, 4267), mid-flight hull upgrades and stand-in swaps. Ship before 09 and before the draw-guard delete. It carries no per-frame ms claim.
- **Depends on:** fh2-engine-render-resident-actor-templates, fh2-engine-render-archetype-load-step, fh2-perf-frame-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node --test (no build, upgrade or compile in flight) and read-proof drawMisses.lateBuild on one played session`
- Before number (source): lateBuild and popIn counts from the first played session.
- Target: lateBuild = 0, popIn = 0.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
