# Whole-game waste review

**Assigned to Opus or Astra** · [Build map](../../build_map.md#work-in-progress) · [Production group](fh2-jobs.json) `whole-game-waste-review` · [Laptop targets](PERFORMANCE-PLAN.md#target)

Recover wasted work while keeping the picture, world, input and game rules intact. This is the coverage and stopping plan for the [performance lead](CLAUDE_PERFORMANCE_BUILD.md). Use the existing owners and measurements. One change or capture can satisfy several questions. A new renderer or a second implementation of an existing project is unnecessary unless the evidence calls for it.

**Starting state.** Planned on 1 January 2027. No baseline accepted yet. The earlier art pass found buried cabins, covered engines, duplicated gantry seats and a fan that made a shared wall material two-sided. Those examples were fixed. They motivate a search across families. They do not establish how many milliseconds remain to recover. The proposed 20% improvement is a stretch target, never a measured result or a quota.

## When the owner says “keep going”

Run `node plans/first-hour/fh2-status.mjs --job=whole-game-waste-review` for remaining assignments. Compare against the ledger for verification still owed after implementation.

1. Read this page and the last handoff below. Find `whole-game-waste-review` in the work list. Use `node scripts/fleet/fnd-next.mjs 1 --only=DIRECT-WASTE-BASE --briefs --explain` with the chosen ID. Check [active ownership](../../build_map.md#work-in-progress). Leave the current writer in charge of shared code.
2. Start with the baseline. Then give **every** branch a first look before a second round of tuning any one branch. Record at least one cost, credible upper bound or specific missing probe per required route. Name the most expensive families, the unexplained remainder and any issue crossing into another row. A missing probe stays open. If the laptop is busy, continue the other branches.
3. Work the largest repeatable causes of late pictures, missed actions, slow game time and bad transitions first. Break ties by frequency, player impact, confidence and risk. Explore a deeper fix when a local tweak leaves a significant cause. After two inconclusive attempts, record both and rotate to another open row. Return with a better discriminator.
4. Update the matching row and leave a dated note in this file with each result. Record new branches as explicit rows before following them. Keep one concrete next action per unfinished branch. A board commit can close a coding assignment before hardware evidence arrives. **This review stays open until the ledger and route checks agree.** Reopen affected rows when the owning system changes. A new chat starts from the first uncovered route or highest remaining measured cost.
5. Use the existing [board workflow](foundation/BUILD-RULES.md) for completion commits. A blocked or partial investigation does not earn a completion tag. The last assignment checks all twelve branches against one combined build.

## Seven player routes

Use a small number of shared sessions. Reuse a clip, input tape or report for multiple rows where it actually exercises the case. Record the build, save or seed, population, input sequence, camera, duration, world raster, drawing buffer, power, backend and cold or warm state. Keep player saves isolated.

| Route | What must happen | What to record | Final evidence |
|---|---|---|---|
| A · Start and return | Cold launch into both modes, New Game, Continue and Play Again. Steer and fire immediately. | Time to first controllable picture, first damage and use of effects, uploads and links after reveal. | Open |
| B · Ordinary Swarm | Play from the start through round 6. Include both camera views, acquisition, pickups and damage. | Presented gaps, picture age, input response, requested and delivered pace, HUD and visual clarity. | Open |
| C · Heavy Swarm | Round 12 at normal population, then a separate Big Swarm stress sample. Include a boss, gravity pile, kills and recovery. | Tick, population, contact and destruction counts, worst burst, GPU work and time to settle. Keep capacity separate from normal flight. | Open |
| D · Adventure | Helios traffic and docking, busy industry or mining, then a dense second sector. Approach, turn away, zoom and return. | Visibility, detail tiers, near and distant activity, local shadows, GPU, uploads, pace and frame gaps. | Open |
| E · Interactions | Rope and tow, ram, powers, lose parts, destroy a load and recover it. Exercise overlapping effects in both modes. | Press to visible result, timing, collision, surviving parts, reward, input edges and particle expiry. | Open |
| F · Interfaces | Title, pause, station, market, people, jobs, upgrades, map, resume and jump. Use keyboard and pointer. | Idle versus active writes, layouts, paint, response, transition hitch and first correct frame after closing. | Open |
| G · Lifetime | Five cycles of travel, docking, fights and retry. Save, reload, resize and suspend or restore. | Same resting point after warmup and cycles 1, 3 and 5. Retained objects, buffers, textures, listeners, workers, collection pauses and oldest frame. | Open |

## Coverage ledger

The route column is a minimum sample. Mark each letter separately in the last column as evidence arrives. Use **open**, **measured**, **changed awaiting verification**, **verified**, **low return**, or **blocked**. Only verified and low return close a branch. Include a link or a same-file note with evidence for each closure.

| Board ID | Required routes | Question | Evidence and next action |
|---|---|---|---|
| DIRECT-WASTE-BASE | All | Establish what makes a picture late | Open |
| FX-WASTE-VIEW | B C D E | Skip work outside the picture | Open |
| CONTENT-WASTE-MESH | B D E | Remove buried geometry without hollowing out wrecks | Open |
| FX-WASTE-SCALE | B C D | Match distant detail to screen size | Open |
| FX-WASTE-PREP | B C D E | Stop rebuilding unchanged pictures | Open |
| FX-WASTE-ALPHA | B C E | Keep bursts readable without painting the same pixel repeatedly | Open |
| FX-WASTE-LIGHT | B C D | Spend shading on visible surfaces and useful shadows | Open |
| FX-WASTE-POST | B C D F | Reduce full-screen work while keeping the finish | Open |
| PLAY-WASTE-UI | A B D F | Let quiet interfaces rest and keep input immediate | Open |
| SIM-WASTE-STEP | B C D E | Keep game time moving through dense interactions | Open |
| SIM-WASTE-DELIVERY | B C E F | Keep fresh state under the pointer | Open |
| STRUCT-WASTE-START | A B D F | Remove startup and first-use stalls | Open |
| STRUCT-WASTE-LIFE | A C D F G | Return to the same room without accumulating cost | Open |
| DIRECT-WASTE-EXIT | All | Decide whether to move on from the waste hunt | Open |

## What each assignment has to prove

### Skip work outside the picture

Trace visible, submitted, clipped and sleeping objects per family. Inspect manual culling exceptions, large combined bounds, buried batches and rear views. Remove confirmed unused submissions or updates. Record counts and CPU or GPU time before and after. No late return, missing target, shadow, beam, reflection or first-frame stall in either camera. A disabled automatic cull can have a manual replacement. Hidden gameplay stays live.

Start at [staticWorldCells.js](../../src/render/staticWorldCells.js) and [instanceChunkSubmitPolicy.js](../../src/render/instanceChunkSubmitPolicy.js).

### Remove buried geometry without hollowing out wrecks

Rank loaded families by submitted faces times instances. Check internal shells, duplicate supports, bevels, lamps and open backs across damage and detachable states. Remove dead parts or expose useful authored detail. Account for the top recurring costs and at least one long-tail family. Record loaded triangle and material deltas, silhouettes, sockets, collision and damaged interiors. A face exposed by damage, inspection or docking is functional. Disk size alone proves no frame saving.

Start at [workingShipFittings.mjs](../../scripts/lib/workingShipFittings.mjs) and [build-render-package-pilots.mjs](../../scripts/build-render-package-pilots.mjs).

### Match distant detail to screen size

Bucket projected size, active tier, instances and faces. Inspect both directions around each costly transition. Simplify small parts or change tier selection where the picture supports it. Show cheaper distant submissions, matched approach and retreat, chase and overhead. Keep hangar detail, direction, faction, threats and pickup cues legible. Watch zoom chatter, pop-in and distant enemies losing their tells.

Start at [wholeShipLodPolicy.js](../../src/render/wholeShipLodPolicy.js) and [bodyArchetypes.js](../../src/render/instanceLayer/bodyArchetypes.js).

### Stop rebuilding unchanged pictures

Count matrix writes, traversals, material changes, allocations, batch rebuilds and uploaded bytes in still and moving windows. Profile the largest repeat and change its invalidation or ownership. Measure preparation and submission separately, including worst burst. Compare idle, all moving and wake-up. Keep damage and attachment transforms correct. Fewer calls can conceal more bytes, stale transforms or a slower busy frame.

Start at [instanceLayer.js](../../src/render/instanceLayer/instanceLayer.js) and [rigidOpaqueBatchPolicy.js](../../src/render/rigidOpaqueBatchPolicy.js).

### Keep bursts readable without painting the same pixel repeatedly

Rank transparent families by covered area, overlap, active pools, update cost and GPU pass time. Isolate each costly layer on the same burst, then restore it for acceptance. Show burst and recovery costs, readable peak action and zero unnecessary pool work after expiry. Preserve each hazard cue, timing and impact weight. An effect-off comparison diagnoses cost. It cannot be the shipped result.

Start at [gpuParticlePool.js](../../src/render/vfx/gpuParticlePool.js) and [vfxWakeRegistry.js](../../src/render/vfx/vfxWakeRegistry.js).

### Spend shading on visible surfaces and useful shadows

Count material switches, variants, double-sided surfaces, active light volumes, shadow draws and casters by distance. Check genuinely open sheets and off-camera casters before pruning. Show the measured pass or submission delta. Check moving shadows, lamp contrast, glass, wreck interiors, dark arrivals and rapid turns. A hidden caster can still shade a visible target. Preserve cover readability.

Start at [shadowCasterPolicy.js](../../src/render/shadowCasterPolicy.js) and [singleSideWatertightOpaque.mjs](../../scripts/lib/singleSideWatertightOpaque.mjs).

### Reduce full-screen work while keeping the finish

Record scene, bloom, composite and optional passes with real GPU queries. Trace target lifetimes, reads and writes at fixed raster and display size. Identify redundant passes and inactive costs. Compare total GPU p50 and p95 plus matched motion at 720 world on 1080 display. Check edges, heat, contrast, exposure, pointer and resize. A lower global preset or resolution cannot count as the same-quality win.

Start at [spaceRenderGraph.js](../../src/render/post/spaceRenderGraph.js) and [postChainPlan.js](../../src/render/post/postChainPlan.js).

### Let quiet interfaces rest and keep input immediate

Count unchanged DOM writes, layout reads, animation callbacks, paint and listeners per visible and hidden screen. Include title, pause, station tabs, jobs, upgrades, map and flight HUD. Compare idle and active HUD CPU, style and paint. Repeat open and close, keyboard and pointer. No stale price, duplicate input, focus loss or lost animation. A throttled reticle or delayed hit reaction is a loss.

Start at [hud.js](../../src/ui/hud.js) and [fieldHud.js](../../src/ui/fieldHud.js).

### Keep game time moving through dense interactions

Profile complete worker steps, AI decisions, broad and narrow collision checks, gravity queries, distant jobs, allocation and collection. Compare quiet and saturated ticks at fixed population. Compare step p99, worst ten-second pace, entity counts and replay outcomes. Preserve physics, ownership, offscreen progress, rewards and save continuity. Never delete agents, skip contacts, slow the clock or rebaseline a divergence to meet the target.

Start at [battle.js](../../src/systems/battle.js).

### Keep fresh state under the pointer

Trace input sequence through worker receipt, packing, queue, main apply and actual displayed response. Count bytes, queued messages, stale pictures and redundant copies. Show input latency and picture age p95 and p99 alongside pace, with no missed or repeated edges. Keep pointer and ship responsive independently. Higher submission throughput can hide an older picture. A render call is not a display timestamp.

Start at [leanTurnPublish.js](../../src/core/leanTurnPublish.js) and [presentationPublisher.js](../../src/render/presentationPublisher.js).

### Remove startup and first-use stalls

**Open production case, 1 January.** Director owns hosted acceptance with the LOAD-19 builder on first-picture admission and STRUCT-WASTE-START on cost. The public Vercel bundle from `a48231f4f6` reached the picker in [both engines](https://github.com/coldshalamov/SpaceFace/actions/runs/53142889719). [Repeat](https://github.com/coldshalamov/SpaceFace/actions/runs/53143574017). Keep these observations separate from hardware timings and physical iPhone acceptance.

- WebKit twice reported `LOAD_STALLED` at `authored-visuals` about 35 seconds after Launch. The probe recorded zero critical HTTP failures. Compare the last pending role, player and hub status, queue progress and context epoch in `waitForInitialAuthoredVisualsWithRetry` and `authoredVisualReadiness`. Trace the first missing completion through the active requirement. Compare cold and warm starts. Show real ships, a responsive first turn and a working retry after an injected failure. Do not just extend the timer.
- Chromium reached Helios in 52.5 and 54.5 seconds on the runners. In the first run the pause picture arrived after the action timeout. In the second the powers button could not be measured in time. Distinguish a long task from a lost gesture using input, next paint and the visible destination. Verify opening and closing powers, pause, resume, rotation and the next command.
- The first Chromium flight picture also shows an unsaved autosave warning and a keyboard F prompt on touch. The director should trace the actual save error through the browser store and verify a new slot survives a real reload and Continue. Keep the warning until a write is verified. Use the visible Rope control name on touch. Confirm the same instruction still follows a rebound keyboard or pad input.


Separate loading, decoding, worker boot, compilation, uploads and reveal. Count redundant admissions and first-use work for each door, with cold and warm results separated. Measure launch to control, first actions, jump and retry. No moved hitch, substitute model or first-use shader stall. Check missing resources and failed loads. A faster loader that reveals an unplayable room fails.

Start at [openingAdmission.js](../../src/render/openingAdmission.js) and [openingEffectWarm.js](../../src/render/openingEffectWarm.js).

### Return to the same room without accumulating cost

After warmup compare the same resting point on cycles 1, 3 and 5. Track live objects, textures, targets, buffers, listeners, workers, retained heap and collection gaps. Identify the retaining owner. Explain every rising family. Show a plateau after warmup, no repeated allocation spike, and successful resize, restore and return within preset budgets. A one-off cache increase is different from a per-trip leak. Never force collection during a timed route.

Start at [contextResourceLifecycle.js](../../src/render/contextResourceLifecycle.js).

## Fair comparison

- Find recent [shared evidence](../../docs/GAME_EVIDENCE.md) first. Use `node scripts/ci/look.mjs overview`. Check what actually appeared in the frame. A timeout, absent effect or missed location stays unknown. Use the [existing comparison tools](render-port/CHECKS.md) and [performance plan](PERFORMANCE-PLAN.md) for narrow replay, CPU and GPU diagnosis. Use the shared game lock for browser and game runs.
- Pin the starting revision before changing code. Record a second baseline of the critical window to estimate run-to-run variation. Reuse paired evidence from the same workload where possible. Change one cause at a time. Repeat a promising comparison in reverse order. If the gain changes sign or falls inside the baseline spread, call it inconclusive. For expensive experiments use the shared measurement board. Limit laptop boots to gaps, representative batches and the final combined check.
- Record presented intervals and input latency separately from work per frame. At the slowest events trace the input, simulation, worker queue, main apply, preparation, submission, GPU and display. CPU and GPU overlap. Never sum independent percentiles or extrapolate file totals into FPS. Compare the same world time, actions and counts. If capped at 60, measure headroom, old pictures, spikes and pace.
- Preserve the same quality, actors, collision, AI outcomes, RNG, clock, save identities, independent pointer and damage hooks. Check matching motion and ordinary gameplay for missing tells, pops or delayed wakes. Pass disabling, fewer actors and reduced resolution are diagnostic controls only. Keep existing replay baselines and product budgets. Reject a trade that moves a stall to first use, increases input delay or visibly cheapens the scene.

## Decision to move on

Apply these proposed review rules without changing the project's product targets.

1. **Coverage.** All seven routes have evidence. All twelve branches have a disposition for each required letter. Every major family in a costly branch has a measured contribution or a bounded remainder. Inspect one example outside the obvious worst cases. No unexplained recurring stall, lost input, unbounded growth, broken behavior or missing critical measurement can be called low return.
2. **Branch exit.** Verified means the change survives matched comparison on the affected route, the specific waste falls and correctness holds. Low return means the work is already skipped, or a measured upper bound is below the useful threshold and no player issue depends on it. A failed experiment by itself proves neither. Record the rejected approach, residual and what would reopen it.
3. **Diminishing returns.** As a triage rule, pursue a repeatable saving of 0.5 ms on the limiting stage of an ordinary frame, 2 ms on a recurrent slow frame, or 5% of a wait. Any lost action, visible hitch, leak or budget miss overrides those numbers. Check the combined residue of small items on the same stage and route. If together they clear the threshold, group them and try again. These are planning thresholds, not promises about the laptop.
4. **Joined result.** Compare the original baseline with one combined retail revision on the [target laptop](PERFORMANCE-PLAN.md#target). Use Balanced, 720p world, 1080p display, 60 Hz, AC and verified Intel D3D11. Capture two minutes of ordinary Swarm and Adventure each, plus the matched round-12 stress window. Report p50/p95/p99 picture intervals, worst gap, counts at 50 and 100 ms, input latency, complete step p99, worst ten-second pace and the slowest remaining event. Compare both directions for borderline results. Report real deltas per route. Do not average away a loss in one mode.
5. **Verdict.** Move on when coverage closes, the combined run holds quality, the [laptop pass line and playable-flight goals](PERFORMANCE-PLAN.md#target) hold and a final scan finds no material avoidable cost. If the remaining blocker is outside these branches, name the measured cause, link an owned follow-up with a reproduction and acceptance check, and say **waste review exhausted, performance still open**. If evidence or a worthwhile fix is missing, say **continue** and identify the next row. A 20% win alone never closes this review. A smaller gain can be sufficient.

## Handoff and evidence

For each branch append a compact entry with date, ID and route, baseline and candidate commits, settings and counts, measurement source, before and after including noise, visual and gameplay checks, remaining cost, verdict and next action or reopen trigger. Use durable paths or run IDs and include key numbers here if an artifact expires. Record local checks, shared integration and target-laptop acceptance separately.

**Next up** · Opus or Astra takes DIRECT-WASTE-BASE. Check existing measurements for A–G, pin the baseline and mark missing captures. No optimization or fresh timing is claimed by this planning change.
