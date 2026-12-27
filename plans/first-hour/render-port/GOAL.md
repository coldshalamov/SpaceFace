# SpaceFace · make Adventure draw faster

Give this job to one senior engineer with authority to change the renderer. Keep the old optimization branch intact. Pause the 20-job sprint. A0–A6, C0 and R0–R11 are references. Their order, schedules and completion counts do not apply. Do not start another renderer port, raise shader concurrency or tune simulation while this experiment is open.

## First experiment

Make one repeatable improvement to the slow frames in **moving Adventure at 720p Balanced**, keeping the same camera, geometry, lighting, effects, controls and simulation. Retain WebGL for this comparison. Use [CHECKS](CHECKS.md) for commands.

1. Start from the clean published game at `757a11e0de` plus this plan, on a separate candidate branch. Pin the actual starting SHA. Keep other builders' edits and the old `foundation/ember-perf` experiments out of both arms. Preserve them for later assessment.
2. Use the Helios traffic frame at tick 800. Measure preparation, draw submission and GPU passes on the same machine. Start with 60 measured frames. Check the effective device, resolution and scene population. If frozen drawing is cheap, switch to a short live Adventure profile. Do not optimize an unrepresentative still.
3. Select the single most expensive demonstrated dependency. With GPU headroom, trace CPU traversal, state changes and repeated submissions. With measured GPU pressure, isolate the heaviest pass and its redundant work. When GPU timing is unavailable, use a matched resolution diagnostic or a CPU profile to distinguish them. Keep all final comparisons at full quality.
4. Change one production path and test its invariant. Rerun the same small comparison. Inspect matched frames for losses. A diagnostic that disables objects, an effect or a pass cannot ship. If a change fails, remove only that experiment and take the next measured cost. Never delete a useful change or test to fit a review prompt.

## What counts as progress

The historical 20-second Adventure capture (`ember-a0-a6-adv-cadence`) had 27.2 submissions/s, 1.02× world pace, 66.54 ms p95 submission gaps and 97.78 ms p99. Main draw p95 was 32.27 ms, preparation 12.37 ms and UI 11.19 ms. These costs overlap. Draw includes possible driver waits. These figures select a first target. Remeasure the actual baseline for comparisons.

Use the small run to discard obvious losses. A promising result must survive matched moving play with `npm run flight -- $base` in an isolated checkout. Compare both modes. Repeat in reverse order for a candidate worth keeping. A win must improve the Adventure p95 gap or materially reduce long stalls beyond run-to-run variation in both orders. Require the changed cost to fall too. Preserve world pace, visuals, input and Swarm. Record both numbers and any remaining shortfall against 18 ms. A smaller reproducible win is useful. A good still or a one-off launch time cannot establish it.

The 198 ms figure came from eight completed thrust-to-submission observations and four timeouts. The sample failed its cadence requirement. Keep the misses visible. Retest responsiveness after improving drawing. Do not call that figure physical display latency or change the indicator to make it score better.

## How to work

The lead owns the production change and decision. One helper may reproduce a specific issue or review the changed path. No parallel games. No new framework, broad housekeeping or weekly checklist. Before spending another session on probes, identify the production function and the cost it can remove. If two independent attempts fail, stop expanding the change and explain which measured cost remains and what evidence would change the decision.

Use the [GitHub loop](CHECKS.md#github-loop) for regressions and get an independent review of the actual patch before integration. Old unrelated failures belong to their owners. Never waive a new failure. Keep work isolated and use exact-path commits. Return the measured before and after, what was removed, what remains uncertain and the exact candidate SHA. No direct master, Play or release promotion.
