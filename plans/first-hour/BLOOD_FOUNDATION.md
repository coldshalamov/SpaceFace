# Blood and the persistent game

Prepare one playable candidate that keeps existing Adventure saves and ordinary Swarm working while Blood scales combat. This assignment replaces the old renderer sprint for these two agents. Use only the [Continue evidence](render-port/GOAL.md#continue-handoff-on-shared-master) from that brief. Keep the pinned gameplay references. Reuse the Blood team's reviews and correct their outstanding findings.

## Two owners, one rehearsal

| Owner | Work from | Deliver |
| --- | --- | --- |
| Muse / Ember | `C:\Users\93rob\Documents\GitHub\SpaceFace`, local `master` | Durable game rules, save/load, world and encounter ownership, regression tests, cleanup outside combat. Commit only owned paths. |
| Claude | `..\SpaceFace-blood`, `blood-core` | Battle engine, AI, transforms, projectile integration, held bodies, Swarm, combat presentation, workers, native memory, build and the combined candidate. |

Muse owns changes to the shared save format and migrations. Claude owns conversion between Blood's temporary rows and durable game facts. Test observable outcomes through the production entry points. Prefer existing encounter and reward records. Agree on the smallest missing field before adding a second representation. An optional field needs an old-save test too. Claude handles conflicts in the combined checkout. Neither agent edits the other's checkout.

Use **one** local handoff directory in the main SpaceFace checkout, even from a linked worktree. Create `.devshots/blood-foundation/` there if absent. Each agent replaces only their own short note, `muse.md` or `claude.md`. Read the sibling note at start, before a shared change and at a verified checkpoint. Write on the first useful result, interface change and finish. Include full tested SHAs, owned paths, a reproducer or test command, outcome, unresolved dependency and next action. Claude includes candidate path, branch, both parents' input SHAs and CI links. Never wait for a note. If an interface is unsettled, write the failing example and continue independent work.

## Muse's order of work

1. **Get the first divergence under test.** Start with `adv-sector-traffic` and the actual save owner. Compare uninterrupted play to two independent reloads from tick 450. Compare every tick through 510, then the recorded checkpoints through 900. Reuse `diffContinuation` in `scripts/engine/behaviour-lock.mjs` and the existing fixtures. Local `.devshots/f11-lead/` contains prior diagnostics, including an old revision pin. Do not mistake those outputs for current results. A historical mismatch can mask a later one. Inspect the live three-way comparison even if the reference check fails early. Keep the permanent regression small.
2. **Find the cause before changing physics.** Compare the last aim sample, the first tick without new aim and the first fresh control. Supply identical recorded inputs to both paths in a separate diagnostic. Preserve safe clearing of clicks, targets and fire. Trace the first changed event, spawn or removal to its owner, starting at ticks 451–453. Check stable entity IDs, next ID, RNG, traffic, station persistence, world records and wreck lifetimes. Fix the earliest causal difference and repeat. Two matching reloads alone establish repeatability. Report remaining uninterrupted drift explicitly. Never sort away identity, loosen tolerances or repin to get green.
3. **Protect the shared save boundary.** Write reusable assertions for the scenarios below. Use ordinary Adventure on master. Give Claude the exact tests and expected facts for Blood. Keep Blood-only fixtures and imports in the Blood checkout. Include old saves, failed restores and loading the same restored save again. Use existing test helpers where possible.
4. **Fix recurring growth and stale ownership.** Investigate `test/save-growth-dock-trade-flat.test.mjs` by stage cost and record counts. Separate timeout from actual growth. Exercise repeated sector return, death, restart and mode switches. Count live IDs, orphaned records, subscriptions and retained owners after warmup. Remove demonstrated duplicate work, stale callbacks and unbounded history at their owner. Keep player history and durable progress. Then address measured noncombat work repeated for unchanged state.
5. **Close F16 regressions within scope.** Use `node scripts/ci/integration.mjs --status` and `--review <full-candidate-sha>` on queue candidates. Isolate changes from inherited failures by case and reason. Route combat or worker issues to Claude with a tiny repro. Fix independent failures while CI runs. Keep the existing historical replay mismatch distinct from any new difference versus the current parent. Record exact remaining failures, including timeouts.

Start with the closest relevant test. Examples from shared master, run separately as needed.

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

Separate what was tested from what was inferred. If an encounter is deliberately reconstructed, verify its conservation rules and document any visible difference. Do not silently disable saving or change game rules to simplify a test.

## Claude's integration rehearsal

At the inspected commits `a012486a89` and `a067e466fd`, 80 files overlapped and Git reported 25 conflicts. Recompute against current **local** heads. Include committed work only. At a clean Blood checkpoint, start a separate local candidate from pinned master. Use a fresh path and branch on the first run only.

```powershell
$M = git rev-parse refs/heads/master
$B = git rev-parse refs/heads/blood-core
$name = "blood-check-$($M.Substring(0,10))-$($B.Substring(0,10))"
$dir = Join-Path (Split-Path (git rev-parse --show-toplevel) -Parent) $name
git worktree add -b "review/$name" $dir $M
if ($LASTEXITCODE -ne 0) { throw 'Check the existing candidate before proceeding' }
git -C $dir merge --no-ff --no-commit $B
```

Resolve in that checkout only. Inspect conflicts with `git -C $dir diff --name-only --diff-filter=U`. Review automatically combined files too, especially saves, worker boot, projectile ownership, scheduling, combat awards, entity vitals and rendering. Rebuild affected generated files from resolved sources. Reconcile removed tests against their replacements. Preserve gameplay assertions. Check staged paths, `git diff --cached --check` and unmerged entries before committing the rehearsal merge. Keep reusable Blood fixes on `blood-core` and master fixes with Muse. Fold each new verified tip into the existing rehearsal in a separate merge. Never copy an entire side over a conflict.

Refresh at a shared interface change and once before handoff. Verify each recorded input with `git merge-base --is-ancestor <input> <candidate>`. If either tip advances, give the remaining commit range and changed paths. Keep the tested SHA intact. No endless chase of unrelated commits.

Run `node --test --test-concurrency=1 test/battle-core-build.test.mjs test/battle-core-host.test.mjs test/battle-core-world.test.mjs test/battle-core/lightPacks.test.mjs` and the matching master tests on the combined tree. Verify that a real rebuild ran and reproduced the shipped WASM. Check that the worker executed Blood rather than falling back to JS. Verify packaging and ordinary projectile behavior even with large crowds off.

Use the existing crowd rigs. Begin with a short valid arm, then a real round. Reserve longer runs for one credible candidate. From the candidate checkout in the same parent directory as SpaceFace, these commands share the main lock.

```powershell
node ../SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-test.mjs --arms=20:500 --warm=120 --steps=300
node ../SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-test.mjs --real --round=20
node ../SpaceFace/scripts/fleet/game-lock.mjs run -- node scripts/engine/crowd-draw.mjs --arms=20:500 --seconds=30
```

Match seed, effective population, active weapons, pilot movement, encounter mix, machine, camera and quality. Compare ordinary gameplay against pinned master and large battles against a capable earlier Blood checkpoint. If there is no comparable baseline, report capacity and cost only. Keep individual run timings, slow frames, input misses, world pace and memory. Per-step minima, headless speed or a held crowd alone cannot demonstrate smoother play. Watch for saturation, missing effects and growing queues.

## Finish independently

One game or browser run across all checkouts, with temporary saves. Use GitHub for the full suite. Reuse existing authorized Actions runs on exact SHAs. Never push unchecked combined history. If a check needs publication first, leave its exact command and candidate for final review. On one reviewed candidate require Adventure, Swarm and five independent Continue attempts, gameplay replay comparisons, architecture, battle rebuild and changed-test evidence. Distinguish inherited failures, new failures and missing results. Do not approve your own queue exceptions or edit review records.

For an already authorized remote branch pointing at the tested commit, use `gh workflow run boot.yml --ref $ref -f doors=continue -f attempts=5` and `gh workflow run all-tests.yml --ref $ref -f "tests=$paths"` with space-separated test paths. Check each run's `headSha`. The battle workflow has branch and path filters. Verify the Windows rebuild step actually ran. A green hash-only check is insufficient. Leave review of the new workflow and merge commits to the final reviewer.

- **Muse finishes first** — leave tested master SHA and test paths. Claude brings that SHA into the rehearsal and runs them there.
- **Claude finishes first** — leave the clean rehearsal and both inputs. Muse can check the recorded evidence and report later master changes. Leave the combined tree untouched for the final reviewer.
- **Final reviewer** — reconcile any remaining delta in isolation, review merge resolutions and workflow changes, rerun affected checks and verify the exact combined SHA. Only then integrate via the shared process. Neither agent lands Blood on master, changes the default, promotes a release or touches Play.
