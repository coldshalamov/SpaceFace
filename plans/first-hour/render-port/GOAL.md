# SpaceFace · make Adventure draw faster

Give this job to one senior engineer with authority to change the renderer. Keep the old optimization branch intact. Pause the 20-job sprint. A0–A6, C0 and R0–R11 are references. Their order, schedules and completion counts do not apply. Do not start another renderer port, raise shader concurrency or tune simulation while this experiment is open.

## First experiment

Make one repeatable improvement to the slow frames in **moving Adventure at 720p Balanced**, keeping the same camera, geometry, lighting, effects, controls and simulation. Retain WebGL for this comparison. Use [CHECKS](CHECKS.md) for commands.

1. Pin the current shared local `master` commit. Make the change there by owned paths. For isolated comparisons use that same commit plus only your patch in the candidate. Leave old sprint worktrees intact. Bring verified repairs across by path, retest on current master and finish integrating each repair before starting another.
2. Use the Helios traffic frame at tick 800. Measure preparation, draw submission and GPU passes on the same machine. Start with 60 measured frames. Check the effective device, resolution and scene population. If frozen drawing is cheap, switch to a short live Adventure profile. Do not optimize an unrepresentative still.
3. Select the single most expensive demonstrated dependency. With GPU headroom, trace CPU traversal, state changes and repeated submissions. With measured GPU pressure, isolate the heaviest pass and its redundant work. When GPU timing is unavailable, use a matched resolution diagnostic or a CPU profile to distinguish them. Keep all final comparisons at full quality.
4. Change one production path and test its invariant. Rerun the same small comparison. Inspect matched frames for losses. A diagnostic that disables objects, an effect or a pass cannot ship. If a change fails, remove only that experiment and take the next measured cost. Never delete a useful change or test to fit a review prompt.

## What counts as progress

The historical 20-second Adventure capture (`ember-a0-a6-adv-cadence`) had 27.2 submissions/s, 1.02× world pace, 66.54 ms p95 submission gaps and 97.78 ms p99. Main draw p95 was 32.27 ms, preparation 12.37 ms and UI 11.19 ms. These costs overlap. Draw includes possible driver waits. These figures select a first target. Remeasure the actual baseline for comparisons.

Use the small run to discard obvious losses. A promising result must survive matched moving play with `npm run flight -- $base` in an isolated checkout. Compare both modes. Repeat in reverse order for a candidate worth keeping. A win must improve the Adventure p95 gap or materially reduce long stalls beyond run-to-run variation in both orders. Require the changed cost to fall too. Preserve world pace, visuals, input and Swarm. Record both numbers and any remaining shortfall against 18 ms. A smaller reproducible win is useful. A good still or a one-off launch time cannot establish it.

The 198 ms figure came from eight completed thrust-to-submission observations and four timeouts. The sample failed its cadence requirement. Keep the misses visible. Retest responsiveness after improving drawing. Do not call that figure physical display latency or change the indicator to make it score better.

## How to work

The lead owns the production change and decision. One helper may reproduce a specific issue or review the changed path. No parallel games. No new framework, broad housekeeping or weekly checklist. Before spending another session on probes, identify the production function and the cost it can remove. If two independent attempts fail, stop expanding the change and explain which measured cost remains and what evidence would change the decision.

Use the [GitHub loop](CHECKS.md#github-loop) for regressions. Review the actual patch. Repair new failures you own. Return the measured before and after, what was removed, what remains uncertain and the exact candidate SHA. Let the shared queue publish. Leave Play and releases alone.

## Continue handoff on shared master

**F11 [!]** Ember through `3e610f6c30` landed in `6e646aa830`. Continue from local master. Never replay the sprint branch. Physics snapshots must retain entity ids. The body owner stamps them directly. Pose sorting can hide two bodies trading places.

**R27** Keep portable body records and the fixed replay references. The shared game has differences outside Rapier. Check the same input samples, restored owners, event order and random draws before attributing drift to contact caches. Compare `adv-sector-traffic` uninterrupted and twice from the tick 450 save, every tick through 510 and at the remaining checkpoints through 900. Require exact reload repeatability. Check the first differing field against uninterrupted play separately. Do not carry an outgoing trigger, click or target across a load to match a bot.

**F16 [!]** The Ember checks finished with new failures. The integrated branch already diverged from the fixed references before the merge at Swarm tick 10 and Adventure tick 40. Diagnose those independently of Continue. Keep the five Continue launches, New Game and Swarm on the same candidate. Check the queue for the current comparison before signing off.

On `a3a4c1eba6` both reloads matched each other through tick 510 and at subsequent checkpoints through 900. Against uninterrupted play, tick 451 improved from seven unmatched entity ids to zero and from 29 changed shared rows to eight. Both paths have 165 entities, 154 bodies and next id 733. The largest velocity difference is 6.61. Entity ids still match at 510 but eight are unmatched at 900, despite matching credits, cargo and milestones. Keep the baseline unchanged.

Trace the last projected pointer sample across the first tick without fresh aim, then the population change at 453. Compare live traffic separately from stale id 323. Check the 25 versus 11 world record keys, the six retained station flags and the missing versus zero lifetime fields on 545–550. Keep sector return coverage when changing persistence. Random draws matched in this run.

[Five Continue launches](https://github.com/coldshalamov/SpaceFace/actions/runs/52204463789) and Adventure passed on that revision. [Swarm stalled after the perk](https://github.com/coldshalamov/SpaceFace/actions/runs/52204464722). [A separate Swarm run](https://github.com/coldshalamov/SpaceFace/actions/runs/52205975317) passed on `f073551ed9`. That leaves the combined check open.
