# Blood and the persistent game

Deliver one playable combined build. Preserve old Adventure saves, ordinary Swarm, controls and visual quality while scaling combat. Keep the replay references. The [old Continue observations](render-port/GOAL.md#continue-handoff-on-shared-master) are historical.

## Start here each session

Read this section and the latest updates in the main checkout's `.devshots/blood-foundation/{claude,muse}.md`. Check the actual branch heads. Open later sections only when relevant. Blood uses `../SpaceFace-battle-race/plan/PLAN-3.md` for order, `BRIEF.md` for safeguards and `PROGRESS.md` for evidence on all 47 IDs, including jobs absorbed by larger changes.

1. **Pick one outcome.** Name the defect or measured cost and the check that would settle it. Start at the first wrong event or largest demonstrated cost. Count repeated queries, copies, allocations and JS/WASM crossings before redesigning a hot loop. Keep one owner per value. Delete replaced paths once behavior is covered.
2. **Avoid duplicate work.** Check existing fixes and the other note. Give authorized helpers disjoint work, relevant code, one input and an expected result. Keep one writer on shared files. While a check runs, advance independent work. Use narrow diffs and the first failure. Keep long logs on disk.
3. **Test close to the edit.** Exercise the real code with a known answer or captured input. Show a defect before and after. Test a risky join early with one worker exchange, restore or page. Keep a small regression. Commit verified work by owned paths. Do not delete useful work to meet a cumulative change cap.
4. **Share expensive checks.** One owner runs the relevant replay, boot or review for a batch. Reuse matching evidence. Split a failing batch to find the first bad change. After two fruitless retries change the probe or reduce the case. Keep independent review for saves, new behavior and visuals. Full suite on GitHub. One heavy local run through the main lock. Pause competing simulations during a boot.
5. **Hand off briefly.** Give tested revisions, observed behavior, command, result, unknowns and next owner. Distinguish implemented, checked, integrated and accepted. Busy-host timing alone cannot justify reversing sound work. Never gain speed by silently dropping gameplay or quality.

## GitHub checks and optional tuning

Muse commits owned paths on local `master`. The queue publishes `foundation/integration`. Claude's lander may push checked Blood checkpoints to `foundation/blood-qa` by fast-forward only. Keep the combined rehearsal local. Neither branch alone proves the two work together.

Reuse automatic runs first. Check `gh run list --branch foundation/integration` or `--branch foundation/blood-qa` and verify the run's `headSha` contains the fix. Compare the first failing case, tick and reason against the previous relevant build on that branch. For missing coverage, dispatch a focused check on the relevant published ref and verify which SHA actually ran. Keep working while it runs.

At a shared interface change Muse gives Claude the tested master SHA, fixture, expected result and test paths in `muse.md`. Claude runs those tests on the combined rehearsal and records both inputs, candidate SHA and result in `claude.md`. Reuse that evidence until a relevant input changes.

Both agents may submit data-only requests through the [measurement board](../../docs/AGENT_FAST_LOOP.md#parallel-measurements) when a decision benefits from parallel comparisons of **published** code. Skip routine edits. No extra test or workflow required.

- Profile the relevant scene to locate a cost. Compare published implementations with `compare`. For a numeric setting, `tune` a few plausible values including the default. Reuse existing tests. The 20-job limit is a ceiling. Preview example below.
- Keep working. Use `node scripts/ci/measure.mjs read <run-id>` for the compact result. Reject missing activity, changed gameplay and test failures. Compare within each paired job. If a lead matters, use `refine <run-id> <values> <cases> --mode=confirm` with the control and a second relevant scene.
- Favor a robust range over one fastest reading. Check CPU, slow steps, outliers, input misses, memory and world pace. If unclear, keep the simpler choice. The [first sweep](https://github.com/coldshalamov/SpaceFace/actions/runs/52310136263) suggested 4. [Repeat pairs](https://github.com/coldshalamov/SpaceFace/actions/runs/52310607063) reversed the result. We kept 8. Verify drawing and feel on real hardware.

```powershell
node scripts/ci/measure.mjs tune master src/core/spatialQuery.js:MAX_RELOCATED_ROWS=8 4,6,8 wave12-ships20,adventure --tests=test/spatial-hash-coherence.test.mjs --preview
```

## Two owners, one rehearsal

| Owner | Work from | Deliver |
| --- | --- | --- |
| Muse / Ember | `C:\Users\93rob\Documents\GitHub\SpaceFace`, local `master` | Durable game rules, save/load, world and encounter ownership, regression tests, cleanup outside combat. Commit only owned paths. |
| Claude | `..\SpaceFace-blood`, `blood-core` | Battle engine, AI, transforms, projectile integration, held bodies, Swarm, combat presentation, workers, native memory, build and the combined candidate. |

Muse owns shared saves and migrations. Claude owns the Blood adapter and combined checkout. Neither edits the other's source tree. Check proposed optional fields against a genuine old save.

Update the two notes at interface changes and handoff. Muse writes `muse.md`. Claude writes only `claude.md` there. Include candidate path, branch and tested input SHAs. Share a reproducer when an interface is unsettled and continue independent work.

## Save and combat handoff

Check for newer fixes first. Read `../SpaceFace-battle-race/build/E-RAID/REPORT.md` for the seed 4242 loss and `../SpaceFace-battle-race/build/E-SAVE/REPORT.md` for the existing staged repair. Reuse their tests.

- **Muse** reviews the optional `lightPacks` section with Claude. Check restore order, missing and malformed sections, pre-change files and ordinary raid replanning. Keep master runnable without Blood. No parallel pack serializer.
- **Claude** verifies the adapter with the latest master persistence fixes. Cover grip and Rope holds, pending spawns, restored and new raids coexisting, worker saves and recovery. The isolated report found 20 coins straight versus 19 after load. Trace the first changed roll. Prefer durable gameplay identity to native slots or generations.
- **Both** share the fixture and expected facts. Check counts, identities, pay, drops, standing and XP through two reloads and another save. One owner runs the joined case. A repeatable reload can still diverge from uninterrupted play.

## Muse's order of work

1. **Get the first divergence under test.** Start with `adv-sector-traffic` and the actual save owner. Compare uninterrupted play to two independent reloads from tick 450. Compare every tick through 510, then the recorded checkpoints through 900. Reuse `diffContinuation` in `scripts/engine/behaviour-lock.mjs` and the existing fixtures. Local `.devshots/f11-lead/` contains prior diagnostics, including an old revision pin. Do not mistake those outputs for current results. A historical mismatch can mask a later one. Inspect the live three-way comparison even if the reference check fails early. Keep the permanent regression small.
2. **Use the latest trace.** Start from the current save and event-cache fixes. When input samples match, follow the first remaining event difference to the owner. Distinguish an announcement from repeated damage, status or spawns. Give Claude the smallest contact example for native work. Preserve input clearing, real IDs, RNG, ownership and solver checks. Revisit earlier hypotheses only if new evidence points there.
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

For a recorded battle batch use Git Bash in the checkout under test. `TREE="$PWD" bash ../SpaceFace-battle-race/plan/lock-all.sh join swarm-restart swarm-tether-throw` selects two related cases. Omit IDs for the full final manifest. Check exit status and logs.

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
