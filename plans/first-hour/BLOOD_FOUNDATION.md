# Blood and the persistent game

Prepare one playable candidate that keeps existing Adventure saves and ordinary Swarm working while Blood scales combat. This assignment replaces the old renderer sprint for these two agents. Use only the [Continue evidence](render-port/GOAL.md#continue-handoff-on-shared-master) from that brief. Keep the pinned gameplay references. Reuse the Blood team's reviews and correct their outstanding findings.

For Blood, resume from `../SpaceFace-battle-race/plan/PROGRESS.md` and follow `PLAN-3.md` for build order. Keep `BRIEF.md` safeguards and all 47 `systems.json` IDs. A job absorbed by a larger change needs the implementing commit and evidence for the original obligation. An unfinished dependency stays open.

## Choose the smallest test that can catch the defect

| When | What to run |
| --- | --- |
| Editing a rule or loop | Exercise the actual implementation with a small fixture, a known expected result or a simple independent reference. For example, `node --test test/battle-core/grid.test.mjs` in Blood checks the built WASM against a direct search. Verify that the binary contains the edit. Use a cheap before/after measurement when it will change an engineering choice. |
| Joining components | Exercise their interaction once. Use a short recorded sequence, a real worker exchange or a save and restore. For equivalent refactors, compare against the previous working implementation. Reuse one captured input across edits. A saved state alone cannot prove uninterrupted equivalence. |
| A failure needs a real page, graphics device or fresh process | Run that route early, for example when changing WASM loading, drawing, input delivery or cold start. A table test cannot confirm that a warning was visible. Reuse a warm session only when startup and retained state are irrelevant. |
| Several changes pass their focused tests | Run the shared expensive check once on the combined revision. If it fails, isolate the first bad change by splitting the batch, then keep a small reproducer. Repeat the full check after the repair. Use the exact final revision for acceptance. |

Reuse matching evidence. Run a historical baseline only to answer a concrete comparison or regression question. A full replay, a reviewer, CI and a browser boot are separate tools. There is no per-edit sequence that requires all four. Keep heavy runs serialized across the two teams.

For published code with a real tuning question, the optional [GitHub measurement board](../../docs/AGENT_FAST_LOOP.md#parallel-measurements) compares up to 20 settings or commit and scene combinations. It cannot see local Blood changes. Leave unpublished work local and respect the no-push instruction.

**At a checkpoint**, give the other team the input SHA, covered paths, command, first failed assertion or result, and the one decision still open. Reuse that result while the tested inputs, build and conditions match. Reviewers should inspect what crossed the boundary and challenge one failure mode. Repeat an expensive check only when its inputs changed, evidence is inconclusive or independence is part of acceptance.

- For a Blood calculation, use the real built module and a small reference. For a worker or rendering change, check that the page actually consumes the changed data. A small page check can catch a missing warning before a whole fight.
- For Adventure, save a minimal failing fixture. Run the 900-tick comparison at a meaningful join or to chase a failure that cannot be reproduced cheaply. A shortened private trace without event floors or the original driver proves only what it exercised.
- For the combined build, the Blood plan's `lock-all.sh` accepts a label and optional replay IDs. It uses the current manifest by default. Set `TREE` to the intended checkout. Run only affected IDs while diagnosing, then the complete set for final acceptance. Check the exit code and the log for missing or failed cases. Keep evidence from different builds separate.

## Two owners, one rehearsal

| Owner | Work from | Deliver |
| --- | --- | --- |
| Muse / Ember | `C:\Users\93rob\Documents\GitHub\SpaceFace`, local `master` | Durable game rules, save/load, world and encounter ownership, regression tests, cleanup outside combat. Commit only owned paths. |
| Claude | `..\SpaceFace-blood`, `blood-core` | Battle engine, AI, transforms, projectile integration, held bodies, Swarm, combat presentation, workers, native memory, build and the combined candidate. |

Muse owns changes to the shared save format and migrations. Claude owns conversion between Blood's temporary rows and durable game facts. Test observable outcomes through the production entry points. Prefer existing encounter and reward records. Agree on the smallest missing field before adding a second representation. An optional field needs an old-save test too. Claude handles conflicts in the combined checkout. Neither agent edits the other's checkout.

Read the two notes in the main checkout's `.devshots/blood-foundation/` before shared changes and at checkpoints. Muse writes `muse.md`. Claude's only exception to read-only main, when authorized by the owner, is the ignored `claude.md` there. Otherwise leave the update in the Blood plan's `PROGRESS.md`. Keep notes short with tested SHAs, paths, test command, result and next action. Claude includes the candidate path, branch and both input SHAs. If an interface is unsettled, share the smallest failing example and continue independent work.

## Muse's order of work

1. **Get the first divergence under test.** Start with `adv-sector-traffic` and the actual save owner. Compare uninterrupted play to two independent reloads from tick 450. Compare every tick through 510, then the recorded checkpoints through 900. Reuse `diffContinuation` in `scripts/engine/behaviour-lock.mjs` and the existing fixtures. Local `.devshots/f11-lead/` contains prior diagnostics, including an old revision pin. Do not mistake those outputs for current results. A historical mismatch can mask a later one. Inspect the live three-way comparison even if the reference check fails early. Keep the permanent regression small.
2. **Find the cause before changing physics.** Compare the last aim sample, the first tick without new aim and the first fresh control. Supply identical recorded inputs to both paths in a separate diagnostic. Preserve safe clearing of clicks, targets and fire. Trace the first changed event, spawn or removal to its owner, starting at ticks 451–453. Check stable entity IDs, next ID, RNG, traffic, station persistence, world records and wreck lifetimes. Fix the earliest causal difference and repeat. Two matching reloads alone establish repeatability. Report remaining uninterrupted drift explicitly. Never sort away identity, loosen tolerances or repin to get green.
3. **Protect the shared save boundary.** Write reusable assertions for the scenarios below. Use ordinary Adventure on master. Give Claude the exact tests and expected facts for Blood. Keep Blood-only fixtures and imports in the Blood checkout. Include old saves, failed restores and loading the same restored save again. Use existing test helpers where possible.
4. **Fix recurring growth and stale ownership.** Investigate `test/save-growth-dock-trade-flat.test.mjs` by stage cost and record counts. Separate timeout from actual growth. Exercise repeated sector return, death, restart and mode switches. Count live IDs, orphaned records, subscriptions and retained owners after warmup. Remove demonstrated duplicate work, stale callbacks and unbounded history at their owner. Keep player history and durable progress. Then address measured noncombat work repeated for unchanged state.
5. **Close F16 regressions within scope.** Use `node scripts/ci/integration.mjs --status` and `--review <full-candidate-sha>` on queue candidates. Isolate changes from inherited failures by case and reason. Route combat or worker issues to Claude with a tiny repro. Fix independent failures while CI runs. Keep the existing historical replay mismatch distinct from any new difference versus the current parent. Record exact remaining failures, including timeouts.

Pick the relevant master test. The last command is the long three-run check for a related batch or a failure only the replay can reproduce. For iteration, isolate the first bad tick with a fixture. Keep the full 900 ticks for acceptance. `--jobs=3` launches all three simulations concurrently and does not reduce the work.

```powershell
node --test --test-concurrency=1 test/traffic-restore-roster.test.mjs test/save-entity-flags.test.mjs
node --test --test-concurrency=1 test/save-restore-atomicity.test.mjs test/encounter-save-loaded-replan.test.mjs
node scripts/fresh.mjs --check --only=save-schema
node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs check --jobs=1 --only=adv-sector-traffic
```

## What must survive the switch

| Exercise | Observable result to prove |
| --- | --- |
| Continue an existing Adventure save with the large-swarm setting off and on | Same pilot, sector, equipment, cargo, missions, credits, standing, world ownership and controls. No migration depends on a native pointer or table index. |
| Partly defeat a raid, earn a reward and attempt a save with an enemy held | Test real manual, automatic and recovery routes. A permitted save preserves encounter progress, paid rewards and the remaining threat. A blocked save leaves the previous valid slot intact. Exercise the first legal save afterward. |
| Reload twice, then finish the encounter | No repeated pay, XP, loot, kills or standing. No dead enemy returns for credit. A held target is restored by stable identity or safely released under an explicit rule. No dangling rope or duplicated body. |
| Interrupt or fail a restore, then start another world | Old events and late worker replies cannot affect the new run. Reclaim battle memory, rows and handles. Reused slots cannot inherit targets or credit. |
| Enter ordinary Swarm and a real large round, choose a perk, fly, throw a body, die and restart | Correct enemies, cues, hits, rewards and effects. First fresh keyboard and pointer input moves the pilot after the perk. No old wave or battle state leaks into Adventure. |
| Clear a Swarm round, quit at the break, reopen Swarm, resume and lose | Resume the correct round with earned progress. Defeat retires the slot. Adventure stays intact. See `test/save-swarm-resume.test.mjs` and `test/swarm-resume.test.mjs`. |

Separate what was tested from what was inferred. If an encounter is deliberately reconstructed, verify its conservation rules and document any visible difference. Do not silently disable saving or change game rules to simplify a test.

## Claude's integration rehearsal

Keep one production landing branch, `blood-core`. Resume the existing rehearsal in `../blood-check-8c512c6e90-21a057511a` on `review/blood-check-8c512c6e90-21a057511a`. Set `$dir` to that checkout's absolute path. Inspect HEAD, MERGE_HEAD and staged paths before acting. Preserve the existing resolutions and restored tests. Never recursively remove the directory with its shared dependency junction. Refresh master in the rehearsal only, so the two trees never merge each other in a loop.

Resolve in that checkout only. Inspect conflicts with `git -C $dir diff --name-only --diff-filter=U`. Review automatically combined files too, especially saves, worker boot, projectile ownership, scheduling, combat awards, entity vitals and rendering. Rebuild affected generated files from resolved sources. Reconcile removed tests against their replacements. Preserve gameplay assertions. Check staged paths, `git diff --cached --check` and unmerged entries before committing the rehearsal merge. Keep reusable Blood fixes on `blood-core` and master fixes with Muse. Fold each new verified tip into the existing rehearsal in a separate merge. Never copy an entire side over a conflict.

Refresh at a shared interface change and once before handoff. Verify each recorded input with `git merge-base --is-ancestor <input> <candidate>`. If either tip advances, give the remaining commit range and changed paths. Keep the tested SHA intact. No endless chase of unrelated commits.

Run `node --test --test-concurrency=1 test/battle-core-build.test.mjs test/battle-core-host.test.mjs test/battle-core-world.test.mjs test/battle-core/lightPacks.test.mjs` and the matching master tests on the combined tree. Verify that a real rebuild ran and reproduced the shipped WASM. Check that the worker executed Blood rather than falling back to JS. Verify packaging and ordinary projectile behavior even with large crowds off.

Choose the crowd rig that answers the question. Use a short run to diagnose a suspect cost. The full claim needs both simulation and drawing under load plus a real round. From the candidate checkout in the same parent directory as SpaceFace, these commands share the main lock.

```powershell
node ../SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-test.mjs --arms=20:500 --warm=120 --steps=300
node ../SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-test.mjs --real --round=20
node ../SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-draw.mjs --arms=20:500 --seconds=30
```

Compare behavior with pinned parents. Use the joined build for whole-game performance claims. Match seed, effective population, active weapons, pilot movement, encounter mix, machine, camera and quality. For the target of 500 light enemies plus 20 full ships, report the fraction of actual simulation steps and the fraction of displayed frame intervals under 16.7 ms separately. Each needs at least 95% with combat and effects active. Verify browser delivery and a real round alongside simulation cost. Keep individual run timings, input misses, world pace and memory. Exclude no slow samples from a valid window. Per-step minima and headless timings are diagnostic. If hardware limits the result, show the highest verified passing load, the failing load and bottleneck. Report the target as missed. An invalid or overloaded run leaves capacity unknown.

## Finish independently

One game or browser run across all checkouts, with temporary saves. Use GitHub for the full suite. Reuse existing authorized Actions runs on exact SHAs. Never push unchecked combined history. If a check needs publication first, leave its exact command and candidate for final review. On one reviewed candidate require Adventure, Swarm and five independent Continue attempts, gameplay replay comparisons, architecture, battle rebuild and changed-test evidence. Distinguish inherited failures, new failures and missing results. Do not approve your own queue exceptions or edit review records.

For an already authorized remote branch pointing at the tested commit, use `gh workflow run boot.yml --ref $ref -f doors=continue -f attempts=5` and `gh workflow run all-tests.yml --ref $ref -f "tests=$paths"` with space-separated test paths. Check each run's `headSha`. The battle workflow has branch and path filters. Verify the Windows rebuild step actually ran. A green hash-only check is insufficient. Leave review of the new workflow and merge commits to the final reviewer.

- **Muse finishes first** — leave tested master SHA and test paths. Claude brings that SHA into the rehearsal and runs them there.
- **Claude finishes first** — leave the clean rehearsal and both inputs. Muse can check the recorded evidence and report later master changes. Leave the combined tree untouched for the final reviewer.
- **Final reviewer** — reconcile any remaining delta in isolation, review merge resolutions and workflow changes, rerun affected checks and verify the exact combined SHA. Only then integrate via the shared process. Neither agent lands Blood on master, changes the default, promotes a release or touches Play.
