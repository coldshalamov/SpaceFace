# CX-002: Ten seconds to the title, five seconds into a run, and a first picture that sells it

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: A · Wave 2 · Conflicts: CX-001 (renderer), WEB-FIRST-RUN-1's receipt (read it first)

## The truth today (measured 2026-12-01, cold profile, owner's laptop, Electron)
`launchToTitleS` 35.7, `reloadToTitleS` 25.9, **`launchToFirstControlS` 104** (Adventure). Sources:
`.devshots/director/marathon/adv-berth-1/after2/summary.txt`, and the LOAD-2/LOAD-3 receipts in
`.devshots/director/marathon/`. The web build ships 606 MB. The bar: ≤ 10 s to the title, ≤ 5 s into a new run.

## Creative call (made)
- **Contextualize:** a loading bar over a black screen is the exact "web game" first impression the owner hates.
- **Approaches considered:**
  - (A) a smaller first payload;
  - (B) a lit title scene that is itself the loading screen;
  - (C) a pre-baked video;
  - (D) a stream-while-playing tutorial;
  - (E) a persistent warm shader and asset cache.
- **Chosen:** A+B+E. The title is a small, lit, moving 3D place: one hull under a work light in a hangar mouth, the
  starfield beyond. It loads in under 2 s, and everything else streams behind it while the player reads the doors.
- **Amplified:** the title scene *is* the warm-up. Every material and shader the first run needs is compiled by
  rendering it once, off-camera, inside the title scene, so pressing Swarm never compiles anything.
- **Anchor:** DOOM (2016) and Hades open on an interactive, lit menu scene while assets stream. Nobody sees a progress
  bar.

## Build
1. **Measure the cold path** with a trace of every request and the time to first byte, parse, decode and upload. Find
   the five largest blockers before the title and before the first control.
2. **Split the payload:**
   - a **title tier** (≤ 25 MB: the title scene, UI, fonts, one hull);
   - a **first-run tier** (the Swarm arena and the round 1-5 roster);
   - **everything else**, streamed after the first control by priority.
   Use KTX2/Basis textures (compressed GPU upload, no decode stall), Draco or meshopt geometry, and parallel decode in
   workers.
3. **A persistent shader and program cache:** Electron's disk shader cache, plus a warm-up pass in the title scene
   that draws every first-run material once. The PR #1138 lab found programs compiled on first use. Prove zero
   compiles after the first control: read the renderer's program counter before and after round 1.
4. **The title as a lit place:** see CX-054 for the look. This plan delivers the speed.

## Targets
| Target | Measure |
|---|---|
| Electron cold launch → title interactive ≤ 10 s | `probe-owner-baseline` `launchToTitleS` |
| Title → first control in Swarm ≤ 5 s | `playToControl.liveS` |
| Web, 50 Mbps, empty cache → title ≤ 10 s, first Swarm frame ≤ 30 s | WEB-FIRST-RUN-1's measure script |
| Zero shader-program compiles during rounds 1-5 | the renderer's program counter |
| No new hitch: round 1's p99 frame time is unchanged or better | probe pacing |

## Don'ts
- Never stream a thing into play that hitches. Warm it behind the title instead (R27).
- No fake progress bars. Progress shown is real bytes or real assets.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- Cold-launch numbers: `scripts/probe-owner-baseline.mjs` — `waitTitle()` at `:803` waits for `[data-screen="mainMenu"]` to be visible and its Swarm/New Game button enabled; `launchToTitleS` at `:999`, `reloadToTitleS` at `:1013`, `launchToFirstControlS` at `:1111` and `:1267`; `timeToControl()` at `:823` holds W and records `liveS` (first live+playable frame) and `movedS` (first actual movement).
- Web cold path: `scripts/measure-web-first-run.mjs` — serves `build/web` with production headers and a 50 Mbps / 40 ms throttle (`:3-8`), stamps `titleInteractiveAt` at `:55` and `:115-117`, writes the marks at `:372-432`. There is no `package.json` script for it; run it directly.
- Boot path: `index.html` (boot overlay and 1,527 `modulepreload` links) → `src/ui/bootEntry.js:88 start()` → dynamic import of `src/main.js` (`bootMark` calls at `:93-546`) → `bootMark('title-paint')` at `src/main.js:570` and `bootMark('title-visible')` at `:572`. Boot marks are owned by `src/core/bootTimeline.js`.
- Title screen: `src/ui/screens/mainMenu.js:1`. The element is `[data-screen="mainMenu"]`; `#titleScreen` in `src/ui/commandDeckRefit.js:76` is a dead selector (the same list also has `{ kind: 'title', selector: '#mainMenu' }` at `:75`).
- Existing title warms: `src/render/renderer.js:62 TITLE_SWARM_WARM`, `:25843 _beginMenuCrucibleRosterWarm()`, `:25853` title-stock gate, `:25882 doorSwarmRoundForecast()`, `:26110 warm.titleForecast`, `:26272 _armMenuSwarmSceneWarm()`, `:27225` Foundry title warm, `:27401 _waitTitleStockLead()`. The generic warm is `src/main.js:653 title-pipeline-warm-start` → `:659 title-pipeline-warm-done` around `precompileGlobalPipelines`; its abort check is `src/main.js:646-651`.
- Title picture: `src/sim/titleAttract.js:6 createTitleAttractWorld()`, played back by `src/render/titleAttractStage.js` from `src/sim/titleAttractTapeData.json` (baked by `scripts/bake-title-attract.mjs`; schema `spaceface.titleAttractTape.v2` at `src/sim/titleAttractTape.js:35`).
- Payload: `scripts/build-bundle.mjs` emits `build/web/` (`:202-213`); `src/render/assetLoader.js:61-87` already requires KTX2/Basis textures and lists Draco and meshopt; admission is owned by `src/render/assetResidency.js`, `src/render/flightReadySet.js` and `src/render/glbPrepassWorker.js`.
- Shader cache: Electron sets only `disk-cache-size` to 1 GiB at `electron/main.cjs:528`; the app sets no GPU shader-cache switch. The cold benches explicitly pass `--disable-gpu-shader-disk-cache` (`scripts/lib/bench/frameStripCapture.mjs:378`, `scripts/probe-authored-assets-live.mjs:2440`).
- The honest byte line already exists: `src/ui/bootEntry.js:16 trackBootBytes()` (PerformanceObserver, stops when the veil lifts).

**What already exists**
- LOAD-2/LOAD-3 warms are in the renderer, with `--title-dwell` and `--no-title-warm` at `scripts/probe-owner-baseline.mjs:85-89`. LOAD-3's receipt (`.devshots/director/marathon/LOAD-3.RECEIPT.md`) records the cold breakdown: 27.41 s press→control, a 12 s title-stock deadlock then a 4,816.8 ms title frame, `cook.rockPools` 8,791 ms, `cook.fieldStock` 3,357 ms, `live.openingComposition` 3,193 ms, 342 compile subjects with 11 minted.
- The deadlock's code is real: `src/render/pipelineAutoFlushPolicy.js:32 shouldDeferPipelineAutoFlush()`, `src/render/openingGpuAdmission.js:604 materialHasCompiledProgram()` (LOAD-3 says it checks only `currentProgram`, not `rec.programs`), `src/render/partsLibrary.js` for the menu-time stock submits.
- WEB-FIRST-RUN-1 landed the teaching loading card, the byte line, the refusal page and the measurement script, but its cold measurement never ran (its receipt says the lock was held; `.devshots/web-first-run/before/` holds one title screenshot and no JSON). There is no web title number in the tree.
- The title is already a simulated lit fight, not a static menu: the attract world and its baked tape are played by the renderer, and the menu screen already owns the front-of-house controls.
- Program counting exists: `scripts/probe-owner-baseline.mjs:421-432` samples `renderer.info.programs`, `:1955-1959` reports programs linked after the veil, `:749` reads programs/geometries/textures; `src/render/bloom.js:3404-3442` already distinguishes programs created on the presented frame.

**Current numbers**
- The plan's baseline matches `.devshots/director/marathon/adv-berth-1/after2/summary.txt`: `launchToTitleS` 35.7, `reloadToTitleS` 25.87, `launchToFirstControlS` 104.08, `playToControl.liveS` 23.64.
- `build/web` in the tree: 2,771 files, 635,519,602 bytes = 606.1 MiB (613 MB decimal). The plan's "606 MB" is this bundle. Source `assets/` is 5.9 GB across 14,062 files; `dist/win-unpacked/resources/app.asar` is 629 MB.
- `index.html` ships 1,527 `modulepreload` links, most `fetchpriority="low"`; that is today's title tier, nowhere near 25 MB.
- LOAD-3's title dwell measured p95 250 ms and a 766.7 ms max before the warms, so the "under 2 s lit title" must coexist with the warm work already running there.
- The baseline capture's program report: 117 programs created, 45 after the veil, 18 live; 36 program events in wave 0. That is the current compile behaviour the target is measured against.

**Contradictions**
- LEAD-QUESTION: "Title → first control in Swarm ≤ 5 s" is measured by `playToControl.liveS`, which is 23.64 s today from the launch-round press. LOAD-3 put the cook's own work at 3.2 s + 3.4 s + 8.8 s for three steps. State whether 5 s counts from the Swarm door press or from the launch button; only the former can be reached by moving work behind the title.
- LEAD-QUESTION: the plan cites "LOAD-2/LOAD-3 receipts", but `.devshots/director/marathon/` has only `LOAD-3.RECEIPT.md`. LOAD-3 itself says its changes were "not landed", so there is no landed warm to inherit besides the renderer code above.
- LEAD-QUESTION: "Electron's disk shader cache" is not configured by the app beyond a 1 GiB HTTP disk cache. The only shader-cache flags in the tree disable it for probes. Decide whether the proof is a same-profile second boot (cache warm) or a shipped precompiled cache (a different build step).
- "Zero shader-program compiles during rounds 1-5" conflicts with today's capture: 117 programs, 18 linked live after the veil, 36 program events in wave 0. The target is a rewrite of the warm, not a measurement tweak.

**Risks and order**
- `src/render/renderer.js` is the collision point: CX-001 (frame budget), CX-026 (Foundry), CX-050 (lights), CX-087 (rocks) all edit it. The measurement hooks are already there (`renderer.info.programs`), so do not add another counter.
- A payload split only moves `launchToTitleS` if `waitTitle()`'s full graph is split too; `src/main.js`, `index.html`, `scripts/build-bundle.mjs` and `src/ui/bootEntry.js` must move together. Splitting assets alone leaves the 1,527-modulepreload boot intact.
- Fix the LOAD-3 deadlock (`shouldDeferPipelineAutoFlush` in `src/render/pipelineAutoFlushPolicy.js:32`, `materialHasCompiledProgram` in `src/render/openingGpuAdmission.js:604`) before adding more title warm work; otherwise every new warm queues behind the same 12 s stall.
- The warm is deliberately aborted when the player leaves the menu (`src/main.js:646-651`), so the first Swarm press forfeits it. Any target measured from the door press must keep the retain-on-early-exit path (`retainWarmupOnEarlyExit`) honest.
