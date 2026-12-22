# Shader programs: the Swarm door stops linking shaders after Launch

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The room's caps are 16 programs in the world pass, 24 in all and 24 material changes. They keep launches short and are not the frame-rate plan.

**What the player gets.** A pilot who reads the title for a few seconds and presses Swarm gets control far sooner than
33.6 s on the Intel laptop, because the run's roster is instanced and linked while the title is up, as Adventure already
does. The Foundry hall compiles once instead of twice. The fight has no new hitch. After this round the rest of the wait is
decode, first submission and the instant-click case (see "What is left").

**Files the jobs touch.** `src/render/renderer.js`, `src/render/load/warmPaths.js`, `src/render/pipelineReadiness.js`,
`src/render/flightCook.js`, `scripts/probe-player-build.mjs`, and their tests.

**What to check in play.** The lead's two-door flight. In `openingEvidence.SWARM`, `titleSwarmWarm.outcome` is `compiled`.
The `cook.programTable` row shows `issued` well under 30 and names any program it still links (`offTableNew`,
`offTableNames`). `doorTimes.SWARMLaunchMs` falls by most of the 18.5 s program cook. `ADVENTURELaunchMs` does not rise.

**Hooks.** Hook 1 needs Again and the first Launch to feel instant: the thing that killed you becomes your ammunition only if
you are back in the fight while you still want revenge. Nothing here changes a frame of the fight (R27).

**Player-facing words.** None are new. The loading card keeps its stage lines ("Preparing the visuals").

## The numbers (20 Dec 21:20 flight, `.devshots/play-route/dir-2door-6d0a22e80e/report.json`, busy machine)

| Reading | Value | Where |
|---|---:|---|
| Swarm Launch to control | 33.6 s | `doorTimes.SWARMLaunchMs` 33575 |
| render-pipelines stage | 27.6 s | `openingStageMarks` gate:render-pipelines |
| cook.programTable | 18.5 s | ledger: `bindings` 1149, `programs` 69, `issued` 30, `compileMs` 13272, `uploadMs` 531 |
| exact.cast-decode | 3.1 s | ledger |
| exact.submission | 3.6 s | ledger |
| Programs at `title-cache-begin` / first playable | 62 / 109 | `programCensus.stages` |
| Title plate visible / renderer ready (`title-cache-begin`) / Launch pressed | 3.6 s / 19.7 s / 31.8 s | `resolutionEvidence` 01-title, census, `browserTiming.beforeLaunchAtMs` |
| `menuSceneWarm` | 19.7 → 34.6 s, decoded 0, compiled 0 | `openingEvidence.SWARM.menuSceneWarm` |
| Adventure `opening.programTable` | 0 ms, 63 programs | ledger (its title warm already compiled them) |
| Adventure render-pipelines | 16.8 s, of which an **unlogged 11.7 s** between `exact.required-meshes` (t 0.9 s) and `exact.adventureFlightReserve` start (t 12.7 s) | ledger |

**Corrections to the packet.**
1. Launch did not compile 69 programs at 270 ms each. The 63-program declared table was already linked before the title
   (62 programs at title-cache-begin). `programs: 69` is the size of the selected set.
2. `issued: 30` is a **renderer-wide** delta (`info.programs.length − before` in `prepareFlightPrograms`). Anything compiling
   beside the cook, such as the Foundry hall gate and roster kicks, counts in it. How many of the 30 the cook linked itself is
   unattributed until STRUCT-COOK-PROGRAM-LEDGER lands.
3. The probe did not click at once. It waited **12.1 s** on a live title, and the Swarm warm ran no census and no compile pass
   in that time.
4. Adventure's 26.5 s is not shader programs: its table took 0 ms, so program jobs do not move it.

## The 63 declared programs, by recipe (`src/render/flightPrograms.generated.js`, fingerprint 0662a5c1…)

| Group | Count | Entries (collection index: recipe) |
|---|---:|---|
| Effect families (uber, one uniform branch per mode) | 15 | radiance 0, refraction 2, action 7, rupture 19, sky 20, dust 21, ballistic 22, trail 24, shield 25, ribbon 41, composite-pyramid 50, plume 51, spark 52, cable 54, target 60 |
| Surface families: physical | 14 | prism 1 (inst), body 8 (native) · 16 (batched) · 42 (native + transmission), illustrated-instance 10 (inst) · 31 (batched), illustrated-instance-env 44 (inst) · 55 (batched), body-instance 27 (inst) · 39 (batched), parallax 38 (inst), triplanar 47 (inst), illustrated 59 (batched) · 61 (native) |
| Surface families: other | 5 | steel 3 (lambert), tool 4 (basic), basic 15, sprite 23, diffuse 62 (phong inst) |
| Inline lit (no family) | 4 | lambert 13; physical with vertex colour 45 (native) · 56 (inst); physical 58 (inst) |
| Shadow depth | 9 | 17 plain, 18 batched, 32 batched + batchingColor, 33 map + alphaTest + double, 34 map batched, 46 double, 48 map batched + batchingColor, 49 map + alphaTest, 57 map |
| Inline, no family (15 ShaderMaterials + stock points) | 16 | CAS sharpen 5 (193 KB source), final composite 6 (linear) · 37 (sRGB), drive-history trail 9, PMREM blur 11, PMREM GGX 53, receiver decals 12, gas volume 14, flow 26, vertex-colour line 28, PointsMaterial 29, env cube 30, backdrop cube 35, SSAO 36, AO blur 40, floor splats 43 |

The inline ShaderMaterial labels are read from each entry's uniforms and source, not from a name in the table.

**Twins: keep them all.**
- **Output colour space:** entries 6/37 differ only here. DRAW-29 kept both target formats on purpose.
- **Transmission:** entries 8/42 differ in `transmission`, which is a real feature.
- **Vertex layout:** 9 pairs differ only in native, instanced or batched. This is the small fixed permutation set an A-list
  engine keeps, the way Unreal keeps static and instanced vertex factories.
- **Shadow `batchingColor` twins (18/32, 34/48): folding them is rejected.** A depth pass never reads colour, but a program
  whose `batchingColor` disagrees with its BatchedMesh is reselected by Three on every draw (see "Found on the way").
  Folding would put every coloured-batch shadow draw on that path.

**Targets.**

| Count | Today | Target |
|---|---:|---:|
| Declared table | 63 | 63; never more than 64 (`FLIGHT_PROGRAM_BUDGET`, Three `idleProgramLimit`). One slot is free |
| Programs the Swarm cook links itself (`offTableNew`, new field) | unmeasured, ≤ 30 | **0** on the probe's ordinary route (it dwells on the title) |
| Renderer-wide programs during the cook (`issued`) | 30 | well under 30 |
| Programs at Swarm first playable | 109 | below 109 (the hall stops linking screen-only programs) |
| Adventure opening programs | 0 ms | stays 0 ms after its scratch pass is removed |

## The four answers

1. **Programs by recipe.** See the table above. Further merging into fewer, larger uber-shaders is **rejected**.
   - **Cost to every pixel.** Adventure's world draw is already 14.1 ms p50 / 27.6 ms p95, over the 12 ms GPU budget. The
     table already weaves 15 effect families (radiance holds 17 modes) and 15 surface families (illustrated holds 20).
   - **Small saving, paid at the wrong time.** Merging the 9 layout pairs would save at most 9 links. Those links run at boot,
     behind the title, not on the Launch path, and every hull vertex would carry the extra branches for the whole game.
   - **Swarm programs outside the table.** They are not put in the boot table this round. The table has one free slot under
     the 64 budget, and the roster programs belong to the Swarm run, not to every boot. STRUCT-SWARM-TITLE-COOK links them on
     the title. STRUCT-COOK-PROGRAM-LEDGER names any that still link at Launch. The lead then puts at most one in the table,
     and only if both doors draw it on every run.
2. **KHR_parallel_shader_compile is present** on this Intel/ANGLE D3D11 target. It was measured 2026-08-28; see the note at
   `src/render/residencyManager.js` "Do not read the older…". The paths issue programs differently:
   - **Declared table and Launch cook:** issued in device-queue slices of at most 8 units and 2 ms per turn
     (`gpuQueuePace.js` `DEVICE_TURN_UNITS`, `deviceBudgetRemaining`), then **polled together**
     (`pipelineReadiness.js` `prepareProgramsCooperatively` = `Promise.all` of COMPLETION_STATUS watches).
   - **Foundry hall gate:** each chunk is issued twice, once for the screen and once for a 4×4 scratch target. Every 8 links
     the loop drains them all (`renderer.js` `_admitFoundryHallForFlight`, `links.length === 8`). This is a convoy: each
     batch waits for its slowest link.
   - **Title Adventure warm:** one unit at a time, awaited, compiled twice (scene target, then a 4×4 scratch target).
   - **Not measured:** whether the driver overlaps links on this machine. The cook spent 13.3 s on its links plus 1149
     bindings (at least 144 device turns). The ledger fields `issueTurns`, `issueMs` and `linkWaitMs` split the two.
3. **Program cache across launches.** Electron already keeps it.
   - **Electron settings:** `electron/cacheSwitches.cjs` sets `gpu-program-cache-size-kb` 262144 (256 MB) and
     `disk-cache-size` 1 GB. GPUCache lives in the app's userData.
   - **Nothing clears it:** no `clearCache`, `clearStorageData` or GPUCache delete exists in `electron/`.
   - **Launch receipt:** `electron/main.cjs` `server-ready` records `summarizeGpuCache` (cold or warm).
   - **Every measurement so far is cold:** the probe runs Chromium with a fresh off-the-record context, and Electron
     evidence uses a throwaway userData. The 33.6 s is therefore the cold first launch, which is the one reviewers time.
   - **Second launch:** not measured. STRUCT-PROBE-WARM-PROFILE makes it measurable. A cache is worth nothing on first
     launch, so that job ranks last.
4. **What the title can compile, and why titleSwarmWarm was null.**
   - **The field has no writer.** No code in `src/` writes `titleSwarmWarm`; only the probes read it
     (`scripts/lib/playerBuildResolutionEvidence.mjs:191`).
   - **The Swarm title lane stops halfway.** `_beginMenuCrucibleRosterWarm` → `_stageSwarmProgramCache({ menu: true })`
     begins the roster warm: decodes, plus the ship exemplar kicks that compose hulls. Then it stops. The census
     (`_finishCrucibleBoundedRosterWarm`: package instances, palette subjects and pool twins) and the explicit compile pass
     never run on the title.
   - **So the Launch cook does both** (`flightCook.js` roster join), inside the 18.5 s step. The comment there ("The title's
     program cache already linked this run's cast") is wrong today.
   - **Adventure's lane does both on the title** (`warmPaths.js` `menuCensusPromise` → `_compileMenuAdventureOpeningWarm`),
     which is why its program table costs 0 ms.
   - **Decision:** on the title and the Crucible setup screens, run the whole Swarm roster census, then compile on the scene
     target. Launch joins it.
   - **Title budget:** 60000, the same as Adventure. The census waits `min(budget − 12000, 30000)` for the exemplar builds, then `min(budget − 12000, 45000)` for decodes and kicks: the same 30 s and 45 s caps the Launch cook's own 120000 budget gives. A click mid-warm therefore never waits longer than a Launch without the title warm. A shorter cap would let undecoded records skip the census and link in flight.
   - **Pacing:** the work goes through the Swarm door's `roster` yield gate. The runner serves the focused door first, and
     Swarm is the default focus, so the roster gate comes ahead of Adventure's gate.
   - **The bounded warm root stays mounted on the title.** `_releaseOrdinaryOpeningWarm` and `_parkBoundedWarmRoots` only
     detach roots in flight. On the title, `_discardEarlyCrucibleWarm` (a changed ship or fit, leaving the Crucible screens,
     a failed start) detaches it too, and today disposes it at once. With a census now running on the title, it gets the
     same guard as `_discardMenuAdventureOpeningWarm`: detach now, dispose when the census settles.
   - **The Foundry hall stays at Launch this round.** The title builds no hall: its picture is the authored plate
     (`rendererFoundrySet.js`).
   - **Tradeoff:** holding the hall's set and textures on the title, beside Adventure's opening warm, is memory spent for
     every player who picks Adventure.
   - **Not measured:** `menuSceneWarm` (rocks and post) decoded nothing in 15 s. Its `scene` gate is priority 4, behind
     `roster`, and the new census adds roster work ahead of it.

## Tradeoffs, settled

| Tradeoff | Call | Why, with numbers |
|---|---|---|
| Uber-merge vs per-pixel GPU cost | No new merging, no folds | GPU frame is already over budget (14.1 ms p50 Adventure); merges save boot time, not Launch time |
| Title warm vs title smoothness | Title compiles through the dwell runner's `roster` gate, one resume per runner tick inside 4 ms, the pacing Adventure's title warm already uses | The title is a painted plate. A compile under KHR only starts the driver link, which costs microseconds on the main thread. The lead watches the title once per batch; a dropped title frame reverts STRUCT-SWARM-TITLE-COOK |
| Cache vs first launch | First-launch cost is cut by structure (title cook, hall); the cache job only measures | Reviewers time a cold first launch |
| Eager click vs patient pilot | This round serves the patient pilot. An instant click still pays the roster links at Launch, joined to the warm already running | The measured route had 12.1 s of live title. Putting Swarm roster programs in the boot table would make every boot pay for them, and the table has one free slot |
| Removing the scratch compile | Removed from the Adventure title warm, the Foundry hall and the menu scene warm | Three keys every non-null target the same way (`vendor/three.module.js` `let toneMapping = NoToneMapping` ~:8339, `outputColorSpace:` ~:8375). `compileObjectPipelines` already compiles on `_renderGraph.sceneTarget`, which exists whenever the renderer does. The "4–6 s rock-pool drain" comment describes an older path that compiled on the screen. The title-cook row's check reverts its part if Adventure gets slower |

## Jobs (spec: `.devshots/fleet/lead-1220/specs/DIRECT-SHADER-PROGRAMS.spec.mjs`, group `shader-programs`)

| Row | Board | Prio | Expected on the measured route | Depends |
|---|---|---:|---|---|
| STRUCT-SWARM-TITLE-COOK | engine | 3 | cook.programTable 18.5 s → a few seconds once the title warm finishes before the click; no gain on an instant click. Unmeasured: whether 12 s of title is enough. The census first waits up to 30 s for the exemplar builds, then up to 45 s for roster decodes and ship kicks, so the row also times a 30 s dwell | none |
| STRUCT-COOK-PROGRAM-LEDGER | engine | 3 | 0 s; names every program the cook links itself and splits links from queue turns | none |
| STRUCT-HALL-ONE-TARGET | engine | 4 | −1 to −3 s; no screen-only programs; first-playable census below 109 | title cook (shared `renderer.js`) |
| STRUCT-PROBE-WARM-PROFILE | engine | 9 | 0 s; makes second launch measurable | none |

The expected combined result is Swarm at about 15–20 s on the measured route, not 5 s, if the title warm finishes inside the dwell. The Adventure door's 0 ms table is not proof that 12 s is enough, because that door launched after a long second title visit. The ledger readout from an
instant-click run (`--title-dwell-ms=0`) decides the next cut.

## What is left after this round (next scoreboard, lead's call)

- **Instant click:** an instant click on Swarm still links the roster at Launch. The ledger names those programs. The only
  structural answer left is a smaller roster program set (shared surface families). A bigger boot table is not that answer.
- **Swarm work that is not shader programs, about 12 s:** cast-decode 3.1 s, exact.submission 3.6 s, authored-visuals 2.1 s,
  entering-flight 2.0 s, preparing-run 1.2 s.
- **Adventure:** `sim-worker-ready` 7.0 s, plus the unlogged 11.7 s inside `exact.current-sector`.
- **Boot:** the renderer is ready only 19.7 s after the title plate appears. A pilot who clicks before then waits for boot
  plus Launch.
- **Title scene warm:** `menuSceneWarm` starves on the title.

## Found on the way (not cut into rows; for the lead)

- **Program reselect on every draw for plain batches.** `vendor/three.module.js` ~:20329 and ~:20333 test
  `object.colorTexture`, but this Three's BatchedMesh stores `_colorsTexture` (`vendor/three.core.js` ~:26006), and nothing
  defines `colorTexture`.
  - **Effect:** every BatchedMesh draw whose program has `batchingColor === false` takes `needsProgramChange = true` every
    frame. That costs a `getParameters` pass, a cache-key string and a map lookup per draw, in the colour pass and the shadow
    pass.
  - **Fix:** a two-word change to `object._colorsTexture` on both lines, plus a test.
  - **Why it is not a row:** `vendor/` is outside the paths `fnd-add` accepts. The lead lands it directly or names the file.

## Changes to existing rows

- **LOAD-36** (open): add one reading, `swarmCookNewLinks`, read from `openingEvidence.SWARM.openingCookLedger` step
  `cook.programTable` field `offTableNew`. Expected value is 0 on the ordinary route once STRUCT-SWARM-TITLE-COOK lands; the
  lead sets the threshold after one flight. Add `STRUCT-COOK-PROGRAM-LEDGER` to its `dependsOn`.
- **PERFORMANCE-PLAN scoreboard, 20 Dec 21:20 row** (lead's file): "69-program table 18.5 s" should read "program cook
  18.5 s: renderer-wide +30 programs, 1149 bindings, title warm idle for 12.1 s".
