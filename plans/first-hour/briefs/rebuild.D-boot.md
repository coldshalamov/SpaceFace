# BUILD BRIEF: rebuild.D-boot — the Boot Plan: four loads start on the first title frame and run side by side, each door loads only its own game, and shaders compile before Launch

Lane ENGINE (boot). Replacement D. Four stages, about 24 hours: stage 1 is 6 h (1a, the meter, about 2 h; 1b, the sim leg, about 4 h), stage 2 is 6 h, stage 3 is 6 h and stage 4 is 6 h. All four are first hour.

movesSim false. This is not a port. Every behaviour-lock replay and the 47-A golden stay exact after every stage. `npm run -s check:sim` prints the same hash as the parent commit. If a stage moves a replay, that is a bug in the stage (§7). Nobody re-records anything to make this job pass.

dependsOn none. Invariants it serves:
- I5: one worker, no second path;
- I18: title, Swarm and Adventure load targets;
- I38: the title chunk stays free of render, sim, AI and combat code;
- I1: thread allowlist, where the worker's spawn site moves;
- R27: smooth play is never traded for load. The rehearsal stays, and every program links before the veil lifts.

This brief replaces these plan jobs:
- `engine.boot-chunk-split` (its unfinished worker half);
- `render-frame.program-cache` (stage 2);
- `gameplay.swarm-boot-manifest` (stage 4);
- the launcher half of `audio-save.critic-cold-launch` (stage 1);
- Step 5 of `render-frame.swarm-load`, which deletes the 20 s first-flight pipeline hold (stage 2).

It also takes over part of two jobs:
- `render-frame.precompile-stubs-delete`: the title arms and the one-at-a-time compile driver;
- `engine.schedule-partition-trim`: the Swarm half, under its own rule that "a moved hash means the system was acting and stays".

These stay separate and are named as follow-ons: `content.pack-loader` (encounter and text data bytes), `render-frame.adventure-opening-load` and `F3-READINESS`.

## QUESTIONS FOR THE LEAD (each has a default the builder takes if no answer comes)

1. **Which door the title loads for before the player presses (the forecast).**
   - Default: the last door pressed, stored as `localStorage['sf.lastDoor']`. This is a title UI preference, not save data.
   - A new profile forecasts Swarm first, because its packs are the smallest, then Adventure.
   - The forecast only orders the background loads. Pressing the other door moves that door's loads to the front.
2. **The rehearsal at a press.**
   - Default: it is never aborted (R27, and the rule that it must not be dropped).
   - It now starts on title frame 0, so it is done before most presses.
   - An instant press waits for whatever is left of it, at most its existing 6 s budget.
3. **A video setting that changes a WebGL context attribute (antialias, power preference) while on the title.**
   - The title now creates the context at frame 0, from the settings it has then.
   - Default: such a change applies at the next launch.
   - The builder first checks how it applies today (`resolveWebGlRendererFlags`, `src/render/presentPath.js:43`). If today recreates the renderer live, keep the same behaviour by recreating through the same `startGpuBoot` call. Do not add a second creation path.
4. **Who boots.**
   - The meter is twelve launches per run.
   - Default: the lead runs it, wrapped in `node scripts/fleet/game-lock.mjs run --`:
     - once on the stage 1a commit, the baseline. 1a adds only the meter and the retail User Timing marks and changes no boot behaviour. The parent commit has neither the `--boot` mode nor retail marks, so it cannot be measured this way;
     - once after each later stage lands (1b, 2, 3, 4).
   - Builders boot nothing.
5. **Chromium's GPU program cache size.**
   - Default: no switch until the stage 2 meter shows the warm GPU leg above 1.5 s.
   - If it does, add `gpu-program-cache-size-kb` beside `disk-cache-size` (`electron/main.cjs:545`), sized for the Swarm and Adventure sets.

## 1. What the player gets, and THE NUMBER

**What the player gets.** You type the Play command and the title is up in about two seconds. You press Swarm and Launch as fast as you can click, and you are flying round 1 about 9 seconds after you typed the command, the first time on a new build. On the next launch it is about 5 seconds. Adventure gets the same treatment. Nothing in the first minute of flight compiles a shader or loads a model: everything was prepared while you looked at the title. Today the same click-through takes 45-49 seconds on the T4 test machine, and the owner's laptop has never been timed.

**THE NUMBER.** Seconds from launching the Play desktop app (`node scripts/launch.mjs --build=player --shell=desktop`) to a playable Swarm round 1, and to Adventure flight, on the owner's laptop (Intel Core Ultra 7 155U). Each is reported cold and warm, pressing every door the instant it accepts input. "Playable" is the moment the flight veil lifts (`waitForPlayerBuildFlightDom`, `scripts/lib/playerBuildResolutionEvidence.mjs`). That is the same condition `scripts/probe-player-build.mjs:393-415` already waits on.

Run conditions:
- **Cold** means a fresh Electron profile: no HTTP cache, no V8 code cache, no GPU shader cache. The player build is already built. The OS file cache is not flushed.
- **Warm** means the same profile and save store, relaunched straight after the cold run finished.

**Today:**
- **T4, 2026-12-07, 6 cold Swarm boots:**
  - worker ready at 23.2-25.6 s;
  - round 1 at 45.0-49.0 s;
  - worst frame 162-299 ms.
- **Lead, after the title split:**
  - title in 1.2 s;
  - an early Swarm press reaches setup at 14.9 s;
  - the idle game-graph stream takes about 15 s.
- **Laptop, measured 2026-12-07:**
  - only the launcher's own pre-shell work has been timed, about 1.5 s in total:
    - the source stamp, 1.43 s: listing 3,961 files takes 0.11 s and hashing their 98 MB takes 1.32 s;
    - `readPlayerBundleDigest`, 0.05 s;
    - `probeSpaceFace` with nothing listening, 0.02 s;
    - the Electron package and runtime checks, small file reads, not yet timed;
  - everything after the shell spawns is unmeasured.
- **Warm has never been measured on any machine.** Every probe run makes a disposable profile (`scripts/lib/electronTestIsolation.mjs:72-74`, `mkdtempSync`), so every figure above is cold.

**Target: 5x.** Swarm round 1 drops from about 47 s to 9.5 s or less cold, and 5 s or less warm. Both sit inside I18 (12 s cold, 5 s warm). Adventure flight target: 5x faster than its measured baseline, and never above I18 (18 s cold, 10 s warm).

**How to measure today, before stage 1, with existing tools:**
1. **Launcher leg:**
   `node --input-type=module -e "const t=performance.now(); const m=await import('./scripts/launch.mjs'); await m.ensurePlayerBundle({dryBuild:true}); console.log(Math.round(performance.now()-t),'ms')"`
2. **Shell to title to Swarm round 1:** `node scripts/probe-player-build.mjs --electron --root=build/web --label=boot-today`
   - It takes the game lock itself.
   - Then read `.devshots/player-build/smoke-trace.log`. Every line has an ISO timestamp (`trace`, `:192`).
   - Swarm seconds = the timestamp of `SWARM flight veil lifted after N ms` minus the timestamp of `desktop shell ->`, plus the launcher leg.
   - The `TITLE main menu visible` line gives the title time.
3. **Limits of this interim figure:**
   - It is cold only.
   - The probe dwells where its route dwells, so it is not an instant press.
   - Adventure in that run comes after a Swarm session, so it is not "from launch".

**How to measure from stage 1a on (the number of record):**
`node scripts/probe-player-build.mjs --electron --root=build/web --boot=all --repeat=3 --port=41811 --label=<sha>`
- The port is pinned for each cold and warm pair:
  - today the probe launches on `port: requestedPort ?? 0` (`:1107-1110`), a new random port each time;
  - the HTTP cache and the code cache are keyed by URL, so a new port is a new origin and the "warm" run would miss both;
  - isolated evidence may not use the player port 41788 (`scripts/lib/electronTestIsolation.mjs:34`), so the meter uses its own fixed port;
  - the owner's launcher always serves 41788, so his warm launches keep one origin.
- Writes `.devshots/boot-meter/<sha>.json` and prints one table:
  - rows: Swarm and Adventure, each cold and warm, as medians of 3;
  - columns: launcher, window, title, press, setup (Swarm), playable, plus the leg marks of §3.
- That is 12 launches, about 10-12 minutes today.

**Seconds budget, cold Swarm.** Today's figures are T4 figures, derived from the marks above. Targets are per leg after stage 4, all timed from t0 and overlapping.

| Leg | Today (cold) | What it is waiting for today | Target |
|---|---|---|---|
| L: launcher, before the shell | about 1.5 s (laptop) | reads and hashes 98 MB of source on every launch (1.43 s of it) | ≤0.2 s |
| S: shell to title interactive | about 1.2 s | nothing; already fixed by the title split | ≤2.0 s from t0 |
| C: press to setup (main graph plus main init) | about 13.7 s (setup at 14.9 s) | 717 files / 18.5 MB of game code, plus 38.5 MB modulepreloaded, plus every presentation system initialised | ≤6 s from t0 |
| W: setup to worker ready | about 9 s (ready 23.2-25.6 s) | the worker is only spawned after C finishes; then it loads 22 MB, runs the rehearsal and initialises 230 systems | only the real init (its own mark, `sf:boot:sim-init`) plus 0.5 s; sim leg ≤7 s from t0, hidden under C |
| G: Launch to round 1 | about 22 s (the rest of 45-49 s) | game:new waits on W; then content, then programs compiled at Launch (166 on T4), the first picture, physics, a ≤4 s drain and the preroll | ≤1.5 s join; GPU leg ≤8 s cold and ≤1.5 s warm, and content ≤7 s, both from t0 and hidden under C |
| **Total** | **about 47 s on T4; about 48.5 s with L** | sum of the legs | **≤9.5 s cold, ≤5 s warm: max(legs) + join** |

## 2. Why the current structure cannot get there (verified 2026-12-07 on the working tree at HEAD 35ceadcfa58)

Several of these files, including `src/core/simLaneMain.js` and `src/core/registry.js`, carry other builders' uncommitted edits. Re-grep every line number below by symbol before editing.

The time is not made of slow functions. It is made of four kinds of structure, and trimming inside any of them leaves the chain the same length.

**1. Legs that could run side by side run one after another.**

- **The sim worker is created inside the game graph, not by the title.**
  - The title (`src/ui/titleEntry.js:72-213`) streams the game graph and only then imports `main.js` and calls `bootGameRuntime`.
  - `bootBody` creates the presentation registry, then `createSimLaneRuntime` (`src/main.js:276-288`), which calls `new Worker` (`src/core/simLaneMain.js:4121`, `createBrowserChannel` at `:4118`).
  - So the worker's 22 MB load, the 2.8 MB census, the rehearsal (`src/core/wholeSimBrowserWorker.js:2504-2516`, `rehearseSimWorkload` in `scripts/lib/simRehearsal.mjs`, 360 steps, 6 s budget) and the init all start about 13-15 s into the boot.
  - game:new then waits for them (`src/main.js:297-308`). That is the W leg: about 9 s of pure waiting.
- **Programs compile at Launch, after the content.**
  - The `render-pipelines` stage (`src/main.js:1455`) and `prepareExactPicture` (`src/render/pipelineReadiness.js:404-455`) compile the opening only once its models are decoded, and only after Launch.
  - The drain (`:484-510`, up to 4 s) follows. This is most of G.
  - The lead's T4 note on `render-frame.program-cache`: 55 s spent in `gate:render-pipelines`.
- **The title warm that exists starts late and runs one program at a time.**
  - It is registered from `main.js` (`:55`, `:729`), so it cannot start before the 15 s stream ends.
  - It awaits every one-material compile before issuing the next (`src/render/titlePipelineWarm.js:73-75`: `await compileUnit(...)` or `await compileSafely(...)`, then `await yieldToMain()`).
  - The GPU's parallel compile (KHR_parallel_shader_compile, which ANGLE runs on worker threads) therefore never has more than one program in flight.
- **This is why PR 1347 (a program cache) was closed with no gain** (Swarm 54.7 s became 66-70 s). It cached programs in the same serial position, after content and after Launch. In the lead's words, "the wall is total compile work". The wall is total compile work done in series at the latest possible moment.

**2. Every boot loads and starts the whole game for one door.**

- **The worker initialises systems that never run in Swarm.**
  - `PRODUCTION_UPDATE_ORDER` has 230 systems. 78 run in SWARM (`systemRunsInMode`, `src/runtime/authoritativeSystemManifest.js:1121`; scopes at `:833-836`).
  - The other 152 are still imported and initialised, because `src/runtime/nodeSystemFactoryTable.js` (614 lines, 282 static imports, `getNodeSystemFactoryTable` at `:292`) imports all of them.
  - `catchupPolicy.partitionUpdateSystems` (`src/core/catchupPolicy.js:139`) partitions by clock, not by mode.
- **Main initialises every presentation system for both doors.** `src/runtime/presentationRegistry.js` (115 lines) imports render, vfx, feel, audio and UI, plus about 19 Adventure prompt and HUD systems and the feature prompt systems.
- **The title modulepreloads code the main thread never runs.**
  - The list is 1,020 chunks / 38.53 MB. Main only evaluates 717 files / 18.47 MB.
  - `gameChunkPreloadList` (`scripts/build-bundle.mjs:469-492`) follows `dynamic-import` edges transitively (`:480`). It therefore pulls in:
    - lazy screens;
    - Rapier (worker code);
    - the main-lane registry fallback.
  - Modulepreload fetches and compiles into the document's module map, so the main thread pays for about 20 MB it never runs.
- **Code is duplicated across the two isolates.**
  - The worker carries 185 UI, render and audio modules (1.73 MB), for example `renderPackageManifest.js` (189 KB), `masslineHud`, `iconPaths`, the starmap screen, `radar` and `survivalHud`.
  - Main carries 326 sim modules (3.43 MB), for example `economy`, `weapons`, `aftermathWrecks`, `ships` and `fields`.
  - 424 files / 10.77 MB are compiled in both isolates.

**3. Second paths and dead code that every boot still carries.**

- **A main-thread sim escape lane** (`src/main.js:276-283`, `:311-316`): `createFullRegistry` from `./core/registry.js`.
  - It is selected by `?simLane=main`, `localStorage 'sf.simLane'` or `SPACEFACE_SIM_LANE=main` (`resolveSimLaneFlags`, `src/core/simLaneMain.js:355-376`).
  - I5 says a worker that cannot start shows the cannot-start screen; there is no second path.
  - This lane is why the registry closure (761 files / 29.58 MB with it) sits in the preload list.
  - It has 28 users: 20 scripts (UI captures, `probe-pro-five-*`, `fleet/looks/*`, `check-*-runtime`), 3 `src` files and 5 tests (`git grep -l "simLane=main\|SIM_LANE.MAIN\|lane === 'main'" -- src scripts test`).
- **A dead program binary cache.** `src/render/programBinaryCache.js` (289 lines) needs `WEBGL_get_program_binary` (`:163-170`), which Chromium's WebGL2 never exposes. It is installed at `src/render/renderer.js:9558` and returns `no-extension` on every boot.
- **A duplicated census path.**
  - Main fetches the census and the 47-A scenario contract (`src/main.js:126-136`), then forwards the bytes (`takeModelTruthCensusBytes`, `src/data/modelTruth.js:135`; `src/core/simLaneMain.js:3951`).
  - The worker installs them (`installModelTruthCensusBytes`, `modelTruth.js:143`; `wholeSimBrowserWorker.js:2502`) and keeps its own fetch as a fallback.
- **A second Rapier load path.** `src/core/rapierCompatRuntime.js:18-22` keeps a package-specifier fallback.
- **WASM that can never be cached.** Rapier is 2.24 MB of JS with its WASM inlined as base64 (`vendor/rapier3d-compat/rapier.mjs`, 2,239,012 bytes). Every launch decodes it and compiles it without streaming, so the browser's compiled-WASM cache never applies.

**4. Fixed costs in front of everything.**

- **The launcher hashes all source on every launch.** `sourceInputs` and `sourceHash` (`scripts/launch.mjs:151-187`) read and SHA-256 all 3,961 files (98 MB) under `src/` and `styles/`. `ensurePlayerBundle` (`:210-216`) does this even when nothing changed: 1.43 s measured.
- **Too many chunks.** The game graph waves (`src/ui/gameGraphWaves.js:28`) write each module as its own `import()` (wave `:41` alone has 27). Each one is an esbuild entry point, which is why the player build has 1,078 root JS files. The browser fetches, compiles and links each one separately.
- **No retail timing.** In retail the boot timeline is inert (`src/core/bootTimeline.js` returns `PLAYER_INERT_TIMELINE`; `scripts/build-bundle.mjs:435` strips the inline writers). The player build carries no marks, so nobody can see its legs.

**Why trimming cannot fix it.** Make the worker's init 30% faster and it still starts 15 s late. Make each program link faster and 166 of them still link one by one after Launch. Shave the presentation registry and main still compiles 38.5 MB at the title.

The record agrees. On 12-04 three agents trimmed AI, force fields and flight and found the cost spread evenly. PR 1347 cached programs and got slower. Both are the signature of a chain that is too long, not of links that are too slow. The fix is to stop the chain being a chain: start every independent load at frame 0, and make each load only what its door needs.

## 3. The replacement (the design call; do not reopen)

### How a shipping game does it

A shipping game (Destiny 2, any Unreal or Frostbite title):
- boots only what the first screen needs;
- runs the front-end menu while the gameplay package streams in behind it;
- compiles its shader or PSO set during menus and loading, from a list known ahead of time, with every compile in flight at once;
- relies on the driver or OS shader cache so the second launch compiles nothing;
- packages content per level, so a level loads only its own bytes;
- builds the simulation for the level being entered, not for the whole game;
- shows a loading screen that costs the slowest of its independent loads plus one join, never their sum.

Sized for this engine, the same structure maps onto what the browser gives us:
- the sim worker thread is the gameplay package;
- KHR_parallel_shader_compile (ANGLE's compile threads) is the PSO precache;
- Chromium's GPU program cache is the driver shader cache. It is on: `electron/main.cjs` sets no `disable-gpu-shader-disk-cache`;
- the HTTP cache (1 GB, `:545`) plus V8's code cache (`v8CacheOptions: 'bypassHeatCheck'`, `:1503`) is the warm code path;
- content manifests (`levelStackFor`) are the per-level packages.

### The Boot Plan (one structure)

**One owner.** `src/runtime/bootPlan.js` (new) is the only boot. `titleEntry.mountTitle` creates it on the first title frame. It holds four legs. Each leg is a promise with `progress()` and a User Timing mark `sf:boot:<leg>-ready`:

1. **sim.**
   - `startSimWorker()` (new `src/runtime/simWorkerChannel.js`, holding `createBrowserChannel` moved out of `simLaneMain.js:4118`) spawns the worker at frame 0.
   - It posts `{ kind: 'boot', profile: 'production', forecast }`.
   - The worker then:
     - loads its core and the forecast door's sim pack;
     - fetches the census and the 47-A contract itself;
     - compiles Rapier by streaming;
     - runs the rehearsal, which is unchanged and still before any real init;
     - posts `booted`.
   - `init` queues until `booted`. `createSimLaneRuntime` receives the channel from the handoff and never creates a worker.
2. **code.** The game graph waves, at idle pace while the title is idle and at full speed on a press (the existing burst at `gameGraphWaves.js:147`). After stage 3 they carry only the core plus the door's presentation pack.
3. **gpu.**
   - `import('../render/gpuBoot.js')` (new) right after the first title paint.
   - `gpuBoot` stays light. It imports only:
     - three;
     - `src/render/presentPath.js` (no imports);
     - `src/render/shaderLinkReporter.js` (no imports).
   - It creates the one `THREE.WebGLRenderer` on `#gl-canvas`, using `resolveWebGlRendererFlags` and `resolveWebGlContextAttributes` (`presentPath.js:43,69`).
   - It then loads `programCanon.js` as its own dynamic import. That file pulls in `assetResidency.js`, `textureBank.js`, `nocturne/bridge.js`, `materialAbi.js` and `userDataClone.js`.
   - It issues the forecast door's `programKeyTable` stand-ins (`src/render/programCanon.js:597`) all at once.
   - `renderer.init` (`src/render/renderer.js:9446-9476`) adopts that renderer and never constructs one.
   - When the code and content legs land, the door's real opening compiles. All of it is issued at once, not one unit at a time.
4. **content.** The forecast door's opening manifest (`levelStackFor`, the Plan `render-frame.swarm-load` builds) is fetched into the HTTP cache from frame 0. It is decoded when the render code lands. For Swarm that is while the player is in the Armory.

**The join.** A door press calls `bootPlan.join(door)`. The loading veil shows the slowest leg's real progress. game:new is sent when sim and code are ready. The veil lifts when gpu and content are ready for that door with zero programs pending.

There is no flag, no `?bootPlan=0`, no fallback lane and no second spawn site. The dev route without a title calls the same `startSimWorker()` and `startGpuBoot()` from `bootBody`.

### What loads before the first playable frame

| Window | What is loaded |
|---|---|
| Before title interactive | `main.js` boot entry (0.02 MB) plus `titleEntry` (0.91 MB), plus title art. Nothing else. |
| From title frame 0, side by side | sim (worker core, forecast sim pack, census, Rapier, rehearsal); code (main core plus forecast presentation pack); gpu (context, stand-in programs, then the real opening set); content (forecast opening bytes, then decode). |
| Before Swarm round 1 is playable | all four legs for Swarm, then the join: host init for the run's seed and loadout in the already-booted worker, the first picture sealed with zero programs pending, and one drain frame. |
| Never before Swarm round 1 | Adventure systems; station screens and their layout tables; sector encounter catalogues; lazy screens; any main-thread sim registry. |
| Before Adventure flight | the same, with the Adventure packs and the harbour opening. |

### The title loads only the title; the worker loads only the sim

- **Title.** The title chunk's static closure stays render-free and sim-free (I38; the build-gate closure is static). gpu and code are dynamic imports issued after the first paint.
- **Worker, Swarm door.** Loads `src/runtime/systemPacks/swarm.generated.js`.
  - It is generated by `scripts/gen-system-packs.mjs` from the manifest's mode scopes, plus the listener systems proven by the Swarm replays (§5, stage 4).
  - `nodeSystemFactoryTable.js` stays as the full table. It is the Adventure pack, and its 40 test importers keep working.
- **Worker, presentation code.** The 185 presentation modules leave the worker closure.
- **Main.** The 326 sim modules leave main as their UI readers move to published state or `src/data`, by measured size, top edges first.

### Dead and duplicate code: deleted, not split

| Deleted | Where | When |
|---|---|---|
| `src/render/programBinaryCache.js` | dead | stage 2 |
| `src/render/titlePipelineWarm.js` | duplicate, serial compile driver | stage 2 |
| the title arms of `precompile.js`: `precompileGlobalPipelines`, `precompileAdventureOpeningPipelines` and the per-unit await path | | stage 2 |
| the title warm lanes in `renderer.js` (`_offerTitleWarmLanes` and its lanes) | | stage 2 |
| the main-lane sim escape lane, with its 28 users moved to the worker lane or deleted | `main.js:276-283`, `:311-316`; `resolveSimLaneFlags` | stage 3 |
| the census byte forward | `modelTruth.js:135-150`, `simLaneMain.js:3951`, `wholeSimBrowserWorker.js:2502` | stage 1 |
| the full-read `sourceHash` | | stage 1 |
| the `PLAYER_INERT_TIMELINE` branch | | stage 1 |
| `FIRST_FLIGHT_PIPELINE_HOLD_S` | `src/render/pipelineAutoFlushPolicy.js:15`; `renderer.js:663`, `:21637`, `:37039` | stage 2 |
| the Rapier package fallback | `rapierCompatRuntime.js:18-22` | stage 4 |
| the base64 Rapier blob (2.2 MB of JS) | | stage 4 |

Moves:
- `scripts/lib/simRehearsal.mjs` moves to `src/runtime/simRehearsal.js` (I38: `src` never imports `scripts/lib`).

Not moved by this replacement:
- The remaining I38 edges (`simRealm`, `simSabEnvelope`, `simCommandChannel`, `simEventBridge`, which together have about 110 test importers) stay where they are. They are named in §9 for the lead.

### Shaders: compiled in parallel during the title, from one program table

The program table is `programKeyTable` (`programCanon.js:597`, cap `PROGRAM_KEY_BUDGET = 40` at `:509`, scene inputs `PROGRAM_KEY_INPUTS` at `:503`), extended per door. It is not a second, recorded-source table.

**Two passes, both all in flight:**
1. At frame 0, the stand-in subjects: Standard, Physical glass, and the Basic, Points and Sprite VFX, across mesh, instanced, skinned, points, sprite and depth.
2. When code and content land, the door's real opening root goes through three's `compileAsync`. Every compile is issued before any is awaited. Main-thread issue is budgeted per frame by the dwell runner (8 ms), but completion is never awaited unit by unit.

**Why two passes.** The live set is 166 programs (T4 Swarm) to about 300 (the opening cohort), against 40 table keys. The difference is the custom ShaderMaterials (VFX, sky, post, bloom), the UI stage and per-material defines. Only the real materials with the real light rig produce the exact keys. Stand-ins cover the mesh bulk early.

**The check is a mark.** `programs-after-load` (a renderer mark, written to User Timing from stage 1) must read 0-5 in the first 30 s of round 1.

**Warm launches.** Chromium's GPU program cache answers warm launches, so the warm GPU leg is mostly cache hits.

### V8 code cache for Electron

**What is already set:**
- The renderer is on `bypassHeatCheck` (`electron/main.cjs:1503`).
- Node's own compile cache is on (`:24`).
- The Play route serves immutable headers (`electron/main.cjs:655`, `appSourceImmutable` whenever `playerWebRoot` is set; `scripts/lib/gameServer.cjs`).
- The HTTP cache is 1 GB.

**What this job does:**
- **Proves the cache with the warm meter run.** Each leg's warm value must be at most 40% of its cold value. A leg that misses has a cache hole, which the stage fixes or names.
- **Makes WASM cacheable.** Rapier's WASM ships as a file. Its glue (which already has an `instantiateStreaming` path) loads it from `fetch`, so Chromium caches the compiled module. The same applies to the crowd core's 59 KB WASM if it is not already streamed.
- **Collapses chunks (stage 3).** About 1,078 files become 150 or fewer, so each script is large enough to stream-compile off the main thread and to be worth caching.

### Assets by need

The content leg fetches exactly the forecast door's opening manifest. It is never the library: the full Swarm cast plus the arena set plus the stage is 49.6 MB, measured by the lead.

- **Before the press:** the bytes arrive during the title.
- **After the press:** decode happens once render code exists. For Swarm that overlaps the Armory, as `render-frame.swarm-load` already does from `game:scenePrepared`.
- **The other door:** its manifest is fetched only after the forecast door's is complete.
- **During play:** nothing streams in play (I18).

### Crowd core (Rust/WASM) versus JS

Boot is bytes, compiles and waits. It is not hot loops, so nothing in this replacement goes into the crowd core.

The only WASM changes are how Rapier and the crowd core are loaded: streaming, and so cacheable. The WASM bytes are identical. Boot orchestration (spawning, fetching, issuing compiles) is JS by nature: it is calls into the browser, which is this engine's platform layer.

### The five biggest contributors to the ~41 MB, and how they were found

**How they were found:**
- esbuild's metafile (`build/.bundle-metafile-after-input.json`, written 2026-12-05 18:04, before the title split) has 426 JS outputs (39.32 MB) and 3,779 inputs.
- Each input's `bytesInOutput` was grouped by source directory and file.
- The live player build (`build/web`, 2026-12-06 19:54) has 1,078 root JS files (39.43 MB; about 40.5 MB with `vendor/addons`, `workers`, `ui` and `data`). It agrees within 0.1 MB.
- To regenerate: `node scripts/build-bundle.mjs --metafile=.devshots/boot-meter/meta-<sha>.json`. The path must be outside `build/web`.

**The five, with what this brief does to each:**
1. **The simulation's full system set.**
   - `src/systems` is 9.25 MB: Adventure world systems 2.62 MB, 325 story plants 1.45 MB, everything else 5.18 MB. Features, AI, combat, world, missions, careers and story add more.
   - It is all in every worker, and 326 sim modules (3.43 MB) are also on main.
   - Stage 4 gives the Swarm worker only its pack. Stage 3 removes the top sim edges from main.
2. **`src/ui`, 8.23 MB.**
   - Orrery layout and CSS tables are 3.21 MB: `stationTabsLayouts` 251 KB, `stationStandard` 165 KB, `shipworksLayouts` 155 KB, `cruciblePreparationLayouts` 147 KB, `archiveCssSource` 136 KB, `screenLayouts` 133 KB.
   - Screens are 1.25 MB and the station UI is 0.57 MB.
   - Stage 3 puts the station and Adventure screens in the Adventure presentation pack. Stage 4 removes them from the worker.
3. **`src/render`, 6.39 MB.**
   - `renderer.js` is 702 KB minified, `vfx.js` 366 KB and `partsLibrary.js` 330 KB.
   - Baked volume data shipped as JS is 0.63 MB: `rle.js` 319 KB and the gas `density.js` 277 KB.
   - Generated tables are 0.37 MB: `renderPackageManifest` 190 KB and `casHeaders.generated` 187 KB.
   - Render stays on main. The baked volumes become binary assets by need under `content.pack-loader` (named, not this job).
4. **`src/data`, 5.61 MB.**
   - Encounters are 1.60 MB. Special500, flavor, barks and mail text are 1.08 MB.
   - Encounters load lazily per door under `content.pack-loader` (named follow-on). Stage 4 keeps Adventure encounter data out of the Swarm worker wherever an edge cut removes it.
5. **Vendor.**
   - Rapier is 2.14 MB of base64-inlined WASM. Stage 4 turns it into a cached, streamed file.
   - Also counted: three 0.72 MB, `@elemaudio` 0.48 MB.

**Duplication across these five:** 424 files / 10.77 MB are compiled in both isolates. The waste inside that is the worker's 1.73 MB of presentation code and main's 3.43 MB of sim code.

## 4. Files owned, and files not to touch

**Owned (only these):**

| Stage | Files |
|---|---|
| 1a | `scripts/probe-player-build.mjs`, `scripts/lib/electronTestIsolation.mjs`, `scripts/lib/bootMeter.mjs` (new), `src/core/bootTimeline.js` |
| 1b | `scripts/launch.mjs`, `scripts/build-bundle.mjs` (only `gameChunkPreloadList`), `src/runtime/bootPlan.js` (new), `src/runtime/simWorkerChannel.js` (new), `src/runtime/simRehearsal.js` (moved from `scripts/lib/simRehearsal.mjs`), `src/ui/titleEntry.js`, `src/main.js` (`bootBody` boot block only), `src/core/simLaneMain.js` (channel and init payload only), `src/core/wholeSimBrowserWorker.js` (directive dispatch only), `src/data/modelTruth.js` (two functions deleted) |
| 2 | `src/render/gpuBoot.js` (new), `src/render/renderer.js` (init adoption at `:9446-9476`, the `:9558` install, the title warm lanes, the pipeline hold rename), `src/render/programCanon.js`, `src/render/precompile.js` (title arms and the per-unit driver), `src/render/pipelineReadiness.js` (`prepareExactPicture` timing), `src/render/pipelineAutoFlushPolicy.js`, `src/main.js` (the `:55`/`:729` warm registration and the render-pipelines stage), `electron/main.cjs` (only if Q5 fires); deletes `src/render/programBinaryCache.js` and `src/render/titlePipelineWarm.js` |
| 3 | `src/runtime/presentationRegistry.js` (becomes the pack loader), `src/runtime/presentationPacks/` (new), `scripts/gen-game-graph-waves.mjs`, `src/ui/gameGraphWaves.js` (generated), `src/ui/waves/` (new, generated), `src/main.js` (the escape lane), `src/core/simLaneMain.js` (`resolveSimLaneFlags`), the 28 main-lane users, plus the main-side importers the metafile names as the top sim edges (each one listed in the stage report) |
| 4 | `scripts/gen-system-packs.mjs` (new), `src/runtime/systemPacks/` (new, generated), `src/core/wholeSimBrowserWorker.js` (host build per door), `src/core/rapierCompatRuntime.js`, `vendor/rapier3d-compat/rapier.mjs` plus `rapier_wasm3d_bg.wasm` (new), `scripts/vendor-rapier-wasm.mjs` (new, one shot), plus the cross-import edge files named in stage 4 |

**Not to touch:**
- the save system's shape;
- `src/systems/survivalRun.js` and `src/core/mainToSimEventSurface.js` (owned by `render-frame.stock-hold-removal`);
- `src/ui/screens/crucibleDraft.js` and `src/ui/crucibleLaunch.js` (owned by `render-frame.crucible-draft-no-waits`), except that the rehearsal keeps importing `crucibleSetupFor` and `requestCrucibleRun`;
- `src/render/contentManifest.js`, read only;
- every lane outside these files.

## 5. Stages (each lands alone, wired into the default game, and deletes what it replaces)

### Stage 1 (6 h): the meter, and the sim leg starts at frame 0. Swarm cold falls by L + W.

Stage 1 lands as two commits:
- **1a (about 2 h): the meter and the retail marks.** It changes no boot behaviour. The lead takes the baseline on this commit.
- **1b (about 4 h): everything else in this stage.** The kill rule compares 1b against the 1a baseline.

**Build in 1a:**
- **The meter.** `scripts/probe-player-build.mjs` gains `--boot=swarm|adventure|all` and `--repeat=N`, plus a `--port` that is pinned for each cold and warm pair (§1).
  - Each repeat makes one fresh profile and store directory under the evidence root. `createIsolatedElectronLaunch` gains `userDataDir` and `keep` options and still refuses paths outside its root.
  - The cold launch:
    - t0 is taken before the launcher leg. That leg calls the same exported functions the launcher runs before spawning: `ensurePlayerBundle({ dryBuild: true })`, `readPlayerBundleDigest` and `probeSpaceFace`. Export `refreshElectronPackage` and `provisionElectronRuntime`'s check as well, so the whole pre-spawn path is timed;
    - it presses each door and Launch the instant they accept input;
    - it waits for the flight DOM;
    - it reads `performance.getEntriesByType('mark')` and `performance.timeOrigin`;
    - it closes, then relaunches the same profile for the warm run.
  - The meter presses the ordinary door, never a resume card.
  - `scripts/lib/bootMeter.mjs` holds the leg math, the medians and the table, so they can be unit-tested.
- **One timeline.** `src/core/bootTimeline.js` writes `performance.mark('sf:' + name)` in every build. The `PLAYER_INERT_TIMELINE` branch is deleted. The existing mark names stay. User Timing costs microseconds and is not a dev hook: `NO_DEV_HOOKS` checks `window.SF` and the like, not marks.
- **The worker's own timing.** The worker returns `rehearsalMs` and `initMs` in its ready result. Main writes them as marks `sf:boot:sim-rehearsal` and `sf:boot:sim-init`. Nothing records the real init's cost apart from the rehearsal today: the 12-05 journey has only "ready 15.5 s after spawn".

**Build in 1b:**
- **The launcher stamp becomes a stat cache, the way git's index works.**
  - The stamp records `[size, mtimeMs, sha256]` per input file.
  - A launch lists and stats every file (about 0.11 s) and reads only files whose size or mtime changed.
  - It keeps today's guarantee: a touched but identical file never rebuilds, and any changed file does.
  - It rewrites the stamp's stats.
  - Delete the full-read hash path. The two `git rev-parse` calls stay.
- **The worker at frame 0.**
  - Move `createBrowserChannel` into `src/runtime/simWorkerChannel.js` as `startSimWorker()`.
  - `titleEntry` calls it on the first title frame and posts `boot`. It checks `crossOriginIsolated` first. If isolation or the spawn fails, the first door press shows the existing cannot-start screen (I5); the title itself still renders.
  - In `wholeSimBrowserWorker.js` the `boot` directive:
    - fetches the census (`loadModelTruthCensus(url)`) and the 47-A contract;
    - runs `rehearseSimWorkload` (moved to `src/runtime/simRehearsal.js`) with its storage hold, `reclaimLaneStorage()` and `resetCrucibleRuntime()` exactly as today;
    - posts `booted`.
  - `init` awaits the boot promise before anything else. It no longer carries census bytes, a census URL or `bootRehearsal`.
  - `createSimLaneRuntime` takes the channel from the handoff. `bootBody` without a handoff (the dev route) calls `startSimWorker()` itself.
  - The main-lane escape lane stays until stage 3, because it has 28 users. In 1b it is no longer reachable from the preload list.
  - Delete the census forward (`takeModelTruthCensusBytes`, `installModelTruthCensusBytes` and their two call sites).
  - Update the I1 allowlist entry if it pins the spawn file.
- **The preload list becomes main's real game graph.**
  - `gameChunkPreloadList` follows static edges from everything, and dynamic edges only out of the waves module.
  - Lazy screens, Rapier and the main-lane registry closure leave the list.

**Files:**
- **Created:** `src/runtime/bootPlan.js` (sim and code legs, marks), `src/runtime/simWorkerChannel.js`, `src/runtime/simRehearsal.js`, `scripts/lib/bootMeter.mjs`, `test/launch-stat-stamp.test.mjs`, `test/sim-worker-boot-at-title.test.mjs`, `test/game-preload-list.test.mjs`, `test/boot-meter-legs.test.mjs`.
- **Changed:** the stage 1 files in §4.
- **Deleted:** `scripts/lib/simRehearsal.mjs` (moved), the census forward, the full-read hash and the inert timeline branch.

**Tests:**
- `launch-stat-stamp`: an unchanged tree reads 0 files; a touched but identical file does not rebuild; an edited, added or deleted file does.
- `sim-worker-boot-at-title`: a stub worker scope runs `boot` then `init`; an `init` that arrives mid-rehearsal runs after it; the rehearsal's storage is reclaimed before init stages keys; no census bytes ride init.
- `game-preload-list`: a metafile fixture produces a list with no lazy screen, no Rapier and no `core/registry.js` chunk.
- `boot-meter-legs`: medians and the leg math.
- Rewrite tests that pin the old init payload or `createBrowserChannel`'s location, with the new rule in each message.

**Checks:**
- `node --check` on every changed file.
- `node scripts/test-kit/own-tree.mjs --own=<stage 1 files> -- node --test <new and rewritten tests>`.
- `npm run -s check:sim`: same hash.
- `node scripts/engine/behaviour-lock.mjs check`: clean.
- `npm run check:play-route`, run once by the lead.

**Expected after stage 1.**

On T4 figures:
- Swarm cold drops from about 48.5 s to about 40 s or less. The L leg is gone, and W shrinks to the real init. The C leg is shorter by however long main spent compiling about 20 MB it never ran; that is unmeasured, and the meter shows it.

On the meter:
- the worker wait (game:new to `sim-worker-ready`) is at most `sf:boot:sim-init` + 0.5 s;
- the launcher leg is 0.2 s or less;
- warm values are reported for the first time.

### Stage 2 (6 h): the GPU and content legs start at frame 0, and the opening compiles before Launch. Launch to playable drops to 4 s or less.

**Build:**
- **`src/render/gpuBoot.js` (new).**
  - Its static imports are three, `presentPath.js` and `shaderLinkReporter.js`, none of which import anything else. `programCanon.js` is loaded by a dynamic import, after the renderer exists.
  - `startGpuBoot({ canvas, settings, door })` creates the one WebGLRenderer with today's exact options (`idleProgramLimit: 24`, antialias, alpha, powerPreference, preserveDrawingBuffer, and the opaque-canvas context from `getContext('webgl2', resolveWebGlContextAttributes(...))`).
  - It installs `shaderLinkReporter`.
  - It issues the door's `programKeyTable` stand-ins all at once and reports completion through `COMPLETION_STATUS_KHR`.
- **The title starts it.** `bootPlan` starts it with a dynamic import after the first title paint. `renderer.init` receives `gpuBoot.renderer`. The renderer creation at `:9446-9476` is deleted, and so is the `:9558` binary-cache install.
- **The opening compile moves from Launch to the moment its inputs exist.**
  - Inputs: the code leg has landed and the door's content Plan has decoded. For an idle title that is during the title; for Swarm it is at the latest the Armory.
  - The opening root (today's `prepareExactPicture` subject) is compiled with every program issued before any is awaited. The compile is budgeted per frame on the dwell runner and runs behind the veil after a press.
  - `render-pipelines` at Launch waits only for programs still in flight.
  - Delete the per-unit awaits and the title arms of `precompile.js`, `titlePipelineWarm.js`, the `main.js:55`/`:729` registration and `renderer.js`'s title warm lanes.
- **The content leg in `bootPlan`.** Prefetch the bytes of the forecast door's opening manifest into the HTTP cache from frame 0, with `priority: 'low'`. They decode through the existing Plan when render code lands.
- **The hold goes.** Delete `FIRST_FLIGHT_PIPELINE_HOLD_S` and the `holdSeconds` parameter (`pipelineAutoFlushPolicy.js:15`, `:37`). Rename `FIRST_FLIGHT_DEFERRED_HOLD_SECONDS` (`renderer.js:37039`) to `ADVENTURE_ARRIVAL_SETTLE_S` for the Adventure arrival readers. This is exactly `render-frame.swarm-load` Step 5; programs now link inside the load.
- **Marks.** `sf:boot:gpu-ready` and `sf:boot:content-ready`. `programs-after-load` is now visible in retail.

**Files:**
- **Created:** `src/render/gpuBoot.js`, `test/gpu-boot-adopt.test.mjs`, `test/opening-compile-all-in-flight.test.mjs`.
- **Changed:** the stage 2 files in §4.
- **Deleted:**
  - `src/render/programBinaryCache.js` (289 lines);
  - `src/render/titlePipelineWarm.js` (162 lines);
  - `test/program-binary-cache-dead-handle.test.mjs` and `test/title-adventure-opening-warm.test.mjs`;
  - the cases in `test/pq-204-advanced-perf.test.mjs`, `test/title-no-sync-link-reads.test.mjs` and `test/title-warm-lead.test.mjs` that name the deleted modules. Each is rewritten to the new rule ("the title issues every program before awaiting any; no sync link read before completion").

**Tests:**
- `gpu-boot-adopt`: `renderer.init` given a renderer never constructs another; there is no `new THREE.WebGLRenderer` anywhere in `src/render/renderer.js` (`git grep`).
- `opening-compile-all-in-flight`: with a fake renderer whose compiles resolve only on demand, all N are issued before the first resolves.
- The rewritten swarm-load and pipeline-auto-flush tests.

**Checks:**
- same as stage 1;
- `check:sim` hash unchanged (render only);
- one `ui-bench` title still to confirm the title picture is unchanged (`node scripts/ui-bench.mjs --shot=<title id>`).

**Expected after stage 2:**
- After a 15 s idle title, Launch to playable is 4 s or less cold and 2 s or less warm.
- `programs-after-load` reads 0-5 in the first 30 s of round 1.
- Instant press, T4 basis: about 24 s cold. The C leg is now the long pole; programs and content overlap it.

### Stage 3 (6 h): main loads only the door's presentation. Press to setup drops to 6 s or less cold.

**Build:**
- **Delete the main-lane escape lane** (`createFullRegistry`, `main.js:276-283`, `:311-316`), and with it the `main` option of `resolveSimLaneFlags`.
  - Move each of its 28 users (20 scripts, 3 `src`, 5 tests) to the worker lane, or delete it if it is a stale probe.
  - A script that read in-process sim state through `window.SF` reads the published state instead.
  - List each user and what happened to it in the report.
- **Presentation packs.** `presentationRegistry.js` becomes `createPresentationRegistry(ctx)` for the core (render, vfx, feel, audio, UI core) plus `loadPresentationPack(door)`.
  - `presentationPacks/adventure.js` holds the about 19 Adventure prompt and HUD systems, the feature prompt systems and the station and Adventure screens with their orrery layout tables.
  - `presentationPacks/swarm.js` holds the Swarm HUD and run screens.
  - A pack initialises at its door press, after the core is up.
- **Waves as single imports.** `scripts/gen-game-graph-waves.mjs` emits each wave as one generated module (`src/ui/waves/wave-NN.js`, static imports). `GAME_GRAPH_WAVES` does one `import()` per wave. esbuild entry points drop from about 600 to about 25, and root JS files from 1,078 to 150 or fewer.
- **Main's sim edges.**
  - Regenerate the metafile.
  - Walk the reverse import chains of the 326 sim modules on main.
  - Cut the top edges by bytes until the Swarm main closure is 12 MB or less (from 18.47 MB). UI readers take numbers from published state or move the shared table into `src/data`.
  - List every cut edge in the report.

**Files:**
- **Created:** `src/runtime/presentationPacks/{swarm,adventure}.js`, `src/ui/waves/*` (generated), `test/presentation-packs.test.mjs`.
- **Changed:** the stage 3 files in §4.
- **Deleted:** the main-lane escape lane, the static imports of door systems from `presentationRegistry.js`, the per-module `import()` lists in `gameGraphWaves.js`, and every cut edge.

**Tests:**
- `presentation-packs`: the Swarm pack contains no Adventure prompt system; every presentation system in today's registry is in exactly one of core, swarm or adventure.
- Rewrite `test/presentation-registry.test.mjs`, `test/boot-chunk-split.test.mjs` and `test/boot-entry-parallel-graphs.test.mjs` to the packs.

**Checks:**
- same as stage 1;
- `assertBootDietBudget` passes;
- the metafile shows the Swarm main closure at 12 MB or less and root JS at 150 files or fewer.

**Expected after stage 3:**
- Press to setup is 6 s or less cold and 2.5 s or less warm.
- Instant-press Swarm, T4 basis: about 14 s. The sim leg, about 10 s from t0, is now the long pole next to the GPU leg's real-opening pass.

### Stage 4 (6 h): the worker loads only the door's sim. Swarm round 1 reaches 9.5 s or less cold and 5 s or less warm.

**Build:**
- **System packs.**
  - `scripts/gen-system-packs.mjs` reads the manifest. Its membership rule is static, worked to a fixed point:
    1. start from every system with `systemRunsInMode(id, SWARM)`;
    2. add every system that subscribes to an event any member emits. The generator reads literal `bus.on` and `bus.emit` names from source;
    3. add every system that a member reaches through `registry.get` with a literal id;
    4. keep any system whose subscriptions or emits use a computed name;
    5. repeat until nothing new joins.
  - Coverage is a cross-check, never the rule. Running the Swarm behaviour-lock replays once with `bus.on` wrapped per owning system must find no fired handler outside the pack.
  - The generator writes `src/runtime/systemPacks/swarm.generated.js`, listing why each member joined.
  - The worker's `init({ door })` builds the host from that door's table: the Swarm pack, or the full `nodeSystemFactoryTable.js` for Adventure.
  - The Swarm pack is imported during `boot` when Swarm is forecast. Otherwise it is imported at the press.
- **Cross-import edges that keep Adventure code alive in the Swarm closure.** Each becomes a registry lookup that returns null in a Swarm host:
  - `missions` ← `laneSimulationService`, `capitalBossRuntime`, `missionNextAction`;
  - `economy` ← `playerDefeat`, `laneSimulationService`, `entityResolver`, `worldNewsBeats`, `missions`;
  - `story` ← `laneSimulationService`;
  - `lawSecurity` ← `cinderglassJob/interception`;
  - `world` ← the factory table.
- **Presentation imports out of the worker.** Remove the 185 presentation modules from the worker closure, largest first, starting with `renderPackageManifest.js`, `masslineHud`, `iconPaths`, the starmap screen, `radar` and `survivalHud`.
- **Rapier as a file.**
  - `scripts/vendor-rapier-wasm.mjs` extracts the base64 bytes from the vendored `rapier.mjs` into `vendor/rapier3d-compat/rapier_wasm3d_bg.wasm`. They are byte-identical, so no replay can move.
  - The glue loads the file with `instantiateStreaming(fetch(url))` in the page and the worker.
  - Node (`check:sim`, behaviour-lock and every node test load the same vendored module through `src/core/rapierCompatRuntime.js`, via `src/core/physics.js`) cannot `fetch` a file URL. There, the same loader passes the file's bytes from `readFile(fileURLToPath(url))`.
  - That is one loader with a byte source chosen by platform: the same file and the same bytes on both.
  - Delete the blob and the package-specifier fallback (`rapierCompatRuntime.js:18-22`).
  - The build copies the `.wasm` file to `build/web/vendor/`.

**Files:**
- **Created:** `scripts/gen-system-packs.mjs`, `src/runtime/systemPacks/swarm.generated.js`, `scripts/vendor-rapier-wasm.mjs`, `vendor/rapier3d-compat/rapier_wasm3d_bg.wasm`, `test/system-pack-swarm.test.mjs`.
- **Changed:** the stage 4 files in §4 and the named edge files.
- **Deleted:** the base64 blob (about 2.2 MB of vendor JS), the Rapier fallback and every cut edge.

**Tests (`system-pack-swarm`):**
- Every Swarm pack entry is the identical factory from the full table.
- Every SWARM-ticking system is present.
- A campaign save fixture loaded, run through a Swarm-pack host and saved again comes back with byte-identical campaign sections.
- A Swarm run's resume slot still writes and reads.

**Checks:**
- same as stage 1;
- every Swarm and Adventure behaviour-lock replay is exact;
- `check:sim` hash unchanged;
- the metafile shows the Swarm worker closure at 15 MB or less (from 22.04 MB in `build/web`). The factory-edge cut alone measured 21.07 to 17.74 MB on the 12-05 metafile.

**Expected after stage 4:**
- The sim leg is 7 s or less cold and 3 s or less warm, and never the long pole.
- Swarm round 1 is 9.5 s or less cold and 5 s or less warm: the 5x.
- Adventure flight is at or under its baseline divided by 5, and within I18.

## 6. Kill rule

**After stage 1.** Compare the meter's `--boot=all --repeat=3` medians on the 1b commit with the baseline run on the 1a commit. Baseline terms, all read from 1a's marks:
- B_swarm_cold: the Swarm cold total;
- B_L: the launcher leg;
- B_W: the time game:new waited on the worker;
- B_init: the real init's cost, `sf:boot:sim-init`.

All three of these must hold:
- **(a)** Swarm cold playable ≤ B_swarm_cold − (B_L − 0.2 s) − (B_W − B_init − 0.5 s) + 1.0 s of noise.
  - On T4 figures, with B_init unknown and taken as 0, that is 48.5 − 1.3 − 8.5 + 1.0 ≈ 40 s or less.
- **(b)** In all three cold runs, the worker wait is no more than that run's `sf:boot:sim-init` + 0.5 s. Only the real init, which needs main's settings, seed and pose table, may remain on the path.
- **(c)** Title interactive is no later than the baseline plus 0.3 s. The frame-0 worker must not cost the title.

If (a) or (b) fails, revert 1b; 1a, the meter, stays. The plan's premise, that serial legs are the wall, is then wrong, and the lead re-plans before stage 2.

**Later stages**, each reverted if its line misses:
- **Stage 2:** after an idle title, Launch to playable is 4 s or less cold, and `programs-after-load` is 5 or less.
- **Stage 3:** press to setup cold is at most 0.6 × its stage-2 value.
- **Stage 4:** the Swarm worker closure is 17.74 MB or less, and cold `sim-ready` is no later than `code-ready`.

## 7. Risks

**Determinism.** No replay is expected to move in any stage:
- The rehearsal runs only in a real browser worker (`typeof WorkerGlobalScope` guard). Replays never see it.
- Stages 2 and 3 are presentation only.
- Stage 4 keeps every Swarm-ticking system and every system reachable from them by event or registry id. Rapier's WASM bytes are identical.
- **Replays cannot prove a system unused.** A handler that fires only in a case no Swarm replay reaches (a rare event, a boss, a late round) would be dropped silently while every replay stays exact. That is why stage 4's membership rule is static (subscribers of any member's emits, and literal `registry.get` targets, worked to a fixed point), with the replays only as a cross-check.
  - The residual risk is a system wired through a computed event name or computed registry id. The generator keeps every such system, and lists them.
- If a Swarm replay moves in stage 4, the system that moved it was acting. It stays in the Swarm pack (the `engine.schedule-partition-trim` rule), and nobody re-records.
- A move from a removed system's init drawing from `state.rng` is treated the same way: the system stays.
- The 47-A golden and the Adventure replays run on the full table, which is unchanged.

**Saves.**
- No saved shape changes. `sf.lastDoor` is a title UI preference in localStorage.
- The risk is a Swarm-pack host whose save system writes empty sections for owners it does not contain. The rule is that absent owners' sections pass through untouched, pinned by the stage 4 fixture test.
- The rehearsal's shared-store hold (`holdSharedPlayerStore`) and its cleanup stay exactly as they are. That is the guard against the old "Resume round 3" leak, and `init` can no longer overtake it.

**What the player could notice:**
- **A busier title.** On a 2 performance-core / 8 efficiency-core laptop the title now shares the machine with four loads. The worker and GPU compiles are off the main thread, and main-thread work stays on the dwell runner's budget. Kill line (c) and the meter's title long-task count catch a worse title.
- **A different veil.** A press before the loads finish shows the slowest leg's real progress, not a blank.
- **Pressing the other door first** loads that door's packs at the press. It is slower than the forecast door, but still parallel.
- **A context-attribute setting changed on the title** applies at the next launch, if that is today's rule (Q3).

**The one thing most likely to sink it: cold program compile on the laptop's Intel iGPU through ANGLE's D3D11 backend.**
- HLSL compile is slow per program.
- If the Swarm set (166 on T4) cannot finish within about 8 s cold even with every program in flight from frame 0 and the real-opening pass issued in parallel, cold 5x misses on the GPU leg alone.
- Warm still passes, because Chromium's GPU program cache answers it (Q5 if not).
- The tell arrives on day one of stage 2: the `sf:boot:gpu-ready` mark and `programs-after-load`.
- If it sinks, the answer is a render job that collapses per-ship define variants into uniforms (fewer programs), not trimming the compile driver.

## 8. Traps

- **Line numbers drift.** Many builders edit `renderer.js` and `main.js`. Locate every edit by symbol (`createBrowserChannel`, `createFullRegistry`, `installProgramBinaryCache`, `_offerTitleWarmLanes`, `FIRST_FLIGHT_PIPELINE_HOLD_S`) and re-grep it with `git grep -n`.
- **Message ordering in the worker.** `dispatchDirective` is async per message. `init` must await the stored boot promise, or a fast press races the rehearsal: the leak the rehearsal comment warns about.
- **Program keys depend on the scene, not only the material.** Light counts, shadows, fog, tone mapping and output colour space all go into the key. The real-opening pass must compile under the door's actual light rig, or every program recompiles at the first frame. `programs-after-load` catches it.
- **The meter's warm run follows a finished Swarm run.** The title may offer a resume card. Press the ordinary door, which clears the stale slot as it does for players.
- **Stat-cache stamps.** A file restored with an old mtime but new bytes still differs in size or mtime from the stamp's record. Compare against the recorded pair, never "newer than the build".
- **Shared checkout.** Commit by path. Never revert from a `git status` list. Generated files (`src/ui/waves/*`, `swarm.generated.js`) are regenerated, never hand-edited.
- **CRLF.** Some files under `src` are stored with CRLF line endings. Check `git diff --stat` for 300+ line flips before the lead lands each stage.

## 9. Old instructions found (void under AGENTS.md; for deletion)

- **`plans/first-hour/briefs/render-frame.swarm-load.md:3`**: "stop at section 7 T1 if any is missing". A conditional stop on other jobs landing.
- **`render-frame.swarm-load.md:9` and `:57`**: Step 5 runs "ONLY if render-frame.program-cache has landed ... skip Step 5 and report it". This brief's stage 2 does Step 5 itself.
- **Remaining I38 violations, not this job's.** `src` imports `scripts/lib/simRealm.mjs`, `simSabEnvelope.mjs`, `simCommandChannel.mjs` and `simEventBridge.mjs`. With about 110 test importers, moving them is a separate mechanical job for the lead to queue.

## 10. Done means (numbers, on the owner's laptop, via the meter)

- **Swarm round 1:** 9.5 s or less cold and 5 s or less warm. That is at least 5x faster than the stage 1 baseline.
- **Adventure flight:** at or under its baseline divided by 5, and within I18 (18 s cold, 10 s warm).
- **Title interactive:** 2 s or less from typing the command.
- **`programs-after-load`:** 5 or less in the first 30 s of round 1.
- **Replays:** every behaviour-lock replay and `check:sim` exact.
- **Deletions:** `programBinaryCache.js`, `titlePipelineWarm.js`, the escape lane, the census forward, the Rapier blob and fallback, and the pipeline hold are all gone.
- **Spawn sites:** `git grep -n "new Worker(" -- src` shows exactly one sim worker spawn site, in `src/runtime/simWorkerChannel.js`.

## Critic review (Opus, 12-08): required fixes before a builder starts

VERDICT: UNSOUND as a plan to reach 5x. Stage 1 is sound on its own and can start once defects 5 and 10 are fixed, with defect 4 strongly recommended. Stage 4 would break Adventure after a Swarm run in the same session. The cold and warm targets rest on two costs the brief never removes or measures: the unchanged rehearsal and a 166-300 program set. Line numbers below are HEAD bdb2574d45c unless marked as working tree.

DEFECTS (most severe first)

1. Stage 4's host per door contradicts how long the host lives, so Adventure breaks after Swarm.
   - Evidence:
     - `init` is posted once, inside `createSimLaneRuntime` (src/core/simLaneMain.js:3921). Its only caller is `bootBody` at src/main.js:288, before any door is pressed.
     - The host is built once, with the full table (src/runtime/laneSimulationService.js:2789 `createAuthoritativeRuntime`; src/runtime/createAuthoritativeRuntime.js:75 `getNodeSystemFactoryTable`).
     - Every New Game, for either door, is `laneRpc('newGameBoot')` on that same host (src/main.js:1072).
     - So `init({ door })` has no door to read. Swarm, then title, then Adventure (or Continue of an Adventure save) runs on a host built from the Swarm pack.
     - The save restore then calls `this.registry.get('world')` without a guard (src/save/saveSystem.js:7294).
   - Change: delete the stage 4 system packs and `init({ door })`; one full-table host serves both doors. If the lead keeps packs, the brief must add a respawn path for a door switch, plus a test: "Swarm run, then title, then Adventure New Game, in one session".

2. Stage 4's static membership rule will pull in most of the full table.
   - Evidence:
     - `save` and `world` run in every mode (src/runtime/authoritativeSystemManifest.js:846-847), so both are Swarm members.
     - `save` calls `registry.get('missions')` with a literal id (saveSystem.js:7447, 8071, 8093, 8340). Rule 3 therefore adds `missions`, which is Adventure-scoped (manifest:942).
     - The manifest's own comment (manifest:1128-1135) names about 20 systems whose listeners stay live in every mode: factions, lawSecurity, mining, titles, chronicler and others.
     - Subscriber counts, as files: `save:loaded` 99, `game:new` 43, `entity:destroyed` 29, `game:started` 25.
     - The brief's five edge cuts become literal `registry.get` calls to the same ids, which rule 3 adds straight back.
   - Change: the lead computes the fixed point before issuing the brief (minutes with git grep) and writes the member count and closure size into it. The 15 MB target and the stage 4 kill line come from that number, not from the 12-05 factory-edge figure.

3. The rehearsal stays on the instant-press path and has no number.
   - Evidence:
     - `rehearseSimWorkload` builds a second full host (`createSimHost()`, `lane.init`, a `newGameBoot` rpc), then runs up to 360 steps or 6000 ms (scripts/lib/simRehearsal.mjs:46-58, 92-108).
     - Q2 makes an instant press wait for it.
     - V8's code cache stores bytecode, not optimised code, so a warm launch repeats most of the rehearsal.
     - Stage 4's "sim leg ≤3 s warm" and the 5 s warm total include no time for it.
     - Its duration is already returned (`result.bootRehearsal`, src/core/wholeSimBrowserWorker.js:2524, to `window.__SF_BOOT_REHEARSAL__` at simLaneMain.js:1738).
   - Change: 1a writes `sf:boot:sim-rehearsal` and a worker-evaluated mark, cold and warm, into the baseline table. State now that warm ≤5 s is out of reach if 1a shows worker evaluation plus rehearsal plus init above about 4 s warm. Do not find this out at stage 4.

4. The real init is left after the code leg, on a false premise.
   - The brief says only the real init remains, "which needs main's settings, seed and pose table", and the join holds "host init for the run's seed". None of that ties init to the game graph:
     - the init seed is the wall clock (main.js:139); the run's seed and loadout ride `newGameBoot` (main.js:1072);
     - settings exist at the title (src/ui/titleEntry.js:79-80), and title edits are already replayed later (titleEntry.js:173-176);
     - the pose table, render table and shared-memory arena are plain allocations in the init payload (simLaneMain.js:3921-3975).
   - Change: `simWorkerChannel` builds the whole init payload at title frame 0. Table and arena allocation and the storage-key collect move out of `createSimLaneRuntime`, which then adopts them. Kill line (b) becomes "worker wait ≤0.5 s". Add an `sf:boot:new-game-boot` mark: that is the real per-run work, and today it sits in G with no mark.

5. Stage 1's channel cannot sit in the title's closure as written, and its message queue overflows.
   - Evidence:
     - `runtimeWorkerUrl` lives in src/render/runtimeWorkers.js (imported at simLaneMain.js:70). test/boot-chunk-split.test.mjs:19 bans `src/render/` from the title's static closure.
     - The worker already posts `{kind:'boot'}` as its ready-to-receive handshake (simLaneMain.js:4143).
     - The queue before that handshake holds 2 messages and throws on the third (simLaneMain.js:4169).
     - 1b adds a main-to-worker `boot` message, queued while the worker spends seconds evaluating its code. `boot` plus `init` plus a shutdown triggered by close then throws "pre-boot message queue is full".
     - titleEntry.js:92 seeds `ctx.simLane: 'main'`.
   - Change:
     - Move `RUNTIME_WORKERS` and `runtimeWorkerUrl` into src/core, or have the title load the channel with a dynamic import.
     - Rename the new message (for example `prepare`) and raise the queue cap to 3, with a test.
     - Set `ctx.simLane` to `'worker'` when the title spawns the worker.

6. Stage 2's stand-in shaders compile the wrong variants and are then thrown away.
   - Evidence:
     - `programKeyTable` (src/render/programCanon.js:597) returns key strings and has no runtime caller. There is no compile driver to "issue" it.
     - Program variants depend on renderer state set inside `renderer.init` after construction (`renderer.toneMapping = THREE.NeutralToneMapping`, src/render/renderer.js:9647).
     - They also depend on the post route. Today's warm deliberately compiles through `warmOwner._compilePostRoute(warmOwner._selectPostRoute(), …)` (main.js:739-742), because bloom and graph render targets compile without tone mapping. A `gpuBoot` that imports only three, `presentPath` and `shaderLinkReporter` has neither.
     - `idleProgramLimit: 24` (renderer.js:9471; vendor/three.module.js:8657-8665) destroys all but 24 released programs.
   - Change: either delete the stand-in pass, or have `gpuBoot` own tone mapping, clear colour, shadow-map state and the post-route targets, and hold the stand-in materials until first flight. Add a test that the stand-in cache keys equal the real opening's keys under the same route.

7. The GPU leg's real problem is how many programs there are, and stage 2's kill line hides it.
   - Evidence:
     - I16 (design/program/engine/INVARIANTS.md:52) budgets 28-40 programs; the brief puts the live set at 166-300.
     - §7 names cold compile on the iGPU as the most likely sink but leaves the fix as a contingency.
     - Stage 2's kill line is "Launch to playable after a 15 s idle title". That hides exactly the compile the instant-press meter pays, because content-dependent programs cannot compile before the code leg lands.
   - Change: stage 2's kill line uses the instant-press cold GPU leg and the program count. Cutting the program set to the I16 budget becomes a named render stage, not a fallback.

8. Stage 2's deletion breaks the game graph and several tests.
   - Evidence:
     - src/ui/gameGraphWaves.js:45 and src/ui/gameGraphModules.js:1461 import `../render/programBinaryCache.js`. Both are generated by scripts/gen-game-graph-waves.mjs, which the brief only gives to stage 3.
     - test/pq-204-advanced-perf.test.mjs:30 statically imports `installProgramBinaryCache`, so the whole file fails, not just some cases.
     - scripts/audit-sector-cast.mjs:302 and scripts/one-world-clock-inventory.mjs:67 name the file.
     - `createParkedJobLane` (src/render/titleDwellLanes.js:85) is used only by titlePipelineWarm.js.
     - test/title-warm-lead.test.mjs names neither deleted module at HEAD, so the brief's rewrite list is wrong.
   - Change: add the generator and both generated files to stage 2, delete `createParkedJobLane`, and list the two scripts.

9. Stage 4's Rapier change breaks the vendoring check for a small gain.
   - Evidence:
     - scripts/engine/build-rapier-bulk.mjs checks that rapier.mjs is "npm 0.19.3 bundle plus exactly the one export edit" and reads its embedded base64 WASM against engine/rapier-bulk/pins.json.
     - test/rapier-batch-io.test.mjs:271 runs that check (`verifyVendored`).
     - Harness pages import rapier.mjs directly: scripts/combat-feel/index.html, scripts/engine/world-stills/host.html, src/testing/lab/chromiumHostPage.html, test/fixtures/*.html.
   - Change: add these files to stage 4, or drop the item. The saving is one base64 decode and one baseline compile, about 0.1 s. Nobody has checked that compiled-WASM caching works in a module worker.

10. Stage 1 misses importers and miscounts the main-lane users.
    - test/sim-boot-rehearsal.test.mjs:9 and test/sim-boot-rehearsal-store.test.mjs:59 import scripts/lib/simRehearsal.mjs.
    - test/model-truth-census-bytes.test.mjs pins `takeModelTruthCensusBytes` and `installModelTruthCensusBytes`.
    - 80 test files pass `channelFactory` to `createSimLaneRuntime`; that parameter must keep working.
    - The moved src/runtime/simRehearsal.js still imports `simCommandChannel.mjs` from scripts/lib (simRehearsal.mjs:12). The I38 violation moves into a new src file; the brief should say so or move that module too.
    - The brief's own main-lane grep returns 21 files at HEAD (18 scripts, 2 src, 1 test), not 28. Counting `sf.simLane`, `SPACEFACE_SIM_LANE` and `simLane: 'main'` too, it is 34.
    - src/core/registry.js, the second system table (975 lines, about 61 test and 41 script importers), survives stage 3, and stage 4 adds a third table. That contradicts "one good system".

11. Saves: the stage 4 rule that absent owners' sections pass through needs edits to src/save/saveSystem.js. The brief neither owns that file nor allows it ("Not to touch: the save system's shape"). This goes away with the change in defect 1.

12. Mixed measurement basis and unrealistic hours.
    - §1 mixes T4 figures (worker ready 23-25 s, round 1 45-49 s, with the probe's own dwell included) with the lead's machine (setup 14.9 s). The roughly 9 s worker wait and the roughly 40 s stage 1 expectation are therefore derived across two machines.
    - Change: drop the derived per-leg table until 1a lands.
    - Stage 3 covers the escape lane, the presentation packs, regenerating the waves and cutting main from 18.47 MB to 12 MB. Stage 4 covers the generator, five edge cuts, 185 modules out of the worker and Rapier. Each is several builder-days, not 6 h. Split each into jobs that land separately.

DESIGN I WOULD BUILD INSTEAD
1. Keep stage 1 with one change: a render-free `simWorkerChannel` at title frame 0 builds the whole init (tables, arena, storage keys, settings, census, contract), so the worker's code load, the rehearsal and the full-table host init all finish under the title, and New Game waits only on `newGameBoot`, which gets its own mark.
2. Keep one full-table host per worker for both doors and drop door packs; shrink the worker's cold load with a build rule that its closure holds no src/ui, src/render or audio module, and let V8's code cache carry warm launches.
3. Make the GPU leg the I16 job: cut the live program set from 166-300 to 40 or fewer (per-ship and per-effect define variants become uniforms), have the title create the one renderer with all key-affecting state and post-route targets, and compile the whole set at once through `_compilePostRoute`, keeping the materials referenced until first flight.
4. Collapse main into about 25 wave bundles and delete the escape lane, `programBinaryCache.js`, `titlePipelineWarm.js` with `createParkedJobLane`, and the 20 s hold, regenerating the wave tables in the same change.
5. Judge every stage on the meter's instant-press cold and warm totals plus leg marks (worker evaluated, rehearsal, init, `newGameBoot`, programs compiled), and set the warm 5 s target only after 1a has shown what the rehearsal and init cost warm.
