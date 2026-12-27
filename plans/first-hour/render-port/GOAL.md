# SpaceFace · professional game-code foundation

Resume in the existing `foundation/ember-perf` checkout. Preserve all work. This replaces the drawing assignment, the old 20-card queue and HANDOFF-EMBER.md as operating instructions. Do not repeat the hull sort experiment. No new profiling campaign. Run `node scripts/engine/render-port/queue.mjs --start` for the active job.

## Make one path own the displayed simulation state

**Finish line** · Only one implementation copies an accepted render-table row into the displayed entity. Gameplay and tests exercise the same implementation. Preserve the wire format, generation checks, exact vitals and motion history. No timing threshold and no game launch required.

In `src/core/simLaneMain.js`, `readPoseFeed` accepts the snapshot. The live path calls `applyPoseFeedToFacade`. A separate `copyTableToFacade` in `src/core/leanTransport.js` has only test callers in this checkout. It handles several fields differently. Keep the live path authoritative.

1. Run `git grep -n copyTableToFacade -- src scripts test`. If another builder added a runtime caller, migrate it before removing anything. Read the nearest AGENTS files. Keep test fixtures and other builders' edits.
2. In `test/lean-transport-facade.test.mjs`, start with the existing live lean lane example. Pin an accepted row, an unchanged publication and reuse of an entity ID with a new occupant. Check exact position, previous pose, vertical velocity, throttle, hull and shield. Include a stale generation and a late vital update. Express the existing contract with observable results. Keep these fixtures small.
3. Give the live loop a single row application routine shared with the tests. Prefer an existing owner. Keep the publication clock, lifecycle checks and pose scheduling in the lane. Use named `RENDER_ROW` fields instead of the numeric column offsets in `applyPoseFeedToFacade` and its `posePlayer` diagnostic. Retain the snapshot's stride and the existing fallback. Never interpret a short pose row as a full vitals row. Keep partial fields absent. Avoid per-entity objects, slicing or a new event hop.
4. Move the old copy-path tests in `test/lean-transport-facade.test.mjs`, `test/npc-plume-follows-throttle.test.mjs` and `test/director-worker-publish.test.mjs` onto the live routine or real lane harness. Keep their original outcomes, including the NPC plume and torn-read/rebuild scenario. Replace the zero-copy counter assertions with a direct check that a repeated publication does not rewrite the pose. Do not delete an assertion without an equivalent check.
5. Remove `copyTableToFacade` and the state, counters, invalidations and imports only it used. Keep `tableSlot` for event time and lag. Preserve `applyRenderVitals` as the full-row authority. Confirm whether any real caller still supplies the two fraction arguments of `applyFacadeHotFields`. If none does, retire that obsolete fractional reconstruction without losing coverage of exact health, shield, motion history or absent velocity. Keep exported interfaces with live consumers.
6. Run the named tests below. Fix behavior conflicts before landing. Repeat the caller search to confirm there is no parallel writer. Commit by owned paths with the actual structural outcome. Never reset the checkout.

## Cheap checks

Use `npm test --` with the modules you edited and the most relevant test while working. For the integrated branch, the reviewer can run this focused job on GitHub after pushing the checked patch.

```powershell
$branch = git branch --show-current
$tests = 'test/lean-transport-facade.test.mjs test/npc-plume-follows-throttle.test.mjs test/director-worker-publish.test.mjs test/lean-transport-table.test.mjs test/render-table-history.test.mjs'
gh workflow run all-tests.yml --ref $branch -f "tests=$tests"
```

Check the exact revision and actual cases. Reuse the push's deterministic replay and boot jobs. Compare wider failures with the pre-change revision by case and reason. Fix any regression introduced here. Never treat a new failure as inherited just because the workflow was already red.

## How to accept foundation work

- **Structural change** · Keep it when a specific defect or duplication is gone, the remaining path is easier to maintain, and its behavior is preserved. Confirm an eliminated copy with a write count, a bounded pool with a capacity test, ordering with recorded events, and lifecycle cleanup with repeated create/dispose. Do not claim FPS from those properties. The removed test-only writer above is a maintenance win.
- **Player behavior change** · Test the affected interaction, save compatibility or artwork directly. A changed visual needs a matched view. An unchanged internal refactor does not need a screenshot ritual.
- **Speed-only experiment** · Compare at a quiet batch checkpoint. A busy machine or overlapping timings mean unknown. Do not adopt speculative complexity without a demonstrated win. Never undo a sound structural change because a run was slower. If a repeated material regression is attributable to the change, fix the cause or isolate that change alone.

Use the inexpensive builder for implementation and a second helper for the direct test or a disjoint owner. Keep exactly one writer per file. At high-risk boundaries, after about five ordinary packets and before integration, use the authorized independent Claude Sonnet xhigh or zcode GLM 5.4 max reviewer. Give them the diff, old and new behavior, and focused results. No paid calls to check availability. Review size is a paging concern only. Never delete code or tests for it.

After this slice, continue with the next concrete structural defect in the same handoff. Require a live caller, a named source of duplicated ownership or avoidable work, and an observable exit condition before editing. If a proposed defect is absent, skip it. Use [CHECKS](CHECKS.md) as a reference. The timing commands, renderer migration and backend cutover rules apply only to explicit performance experiments. No full local suite, overlapping games, direct master push, Play or release changes.
