# PLAYER-BUILD-1 — one lean player build to play and show, one dev build with every tool

Seat: Devin SWE-2.1 Max (devin3) for the continuation; Ember started it. Files:
scripts/build-bundle.mjs (production bundle, esbuild → build/web), the four launchers (Play SpaceFace.bat,
Play SpaceFace in Browser.bat, SpaceFace Dev.bat, SpaceFace Dev in Browser.bat) through one script, scripts/launch.mjs,
electron/main.cjs (window + Chromium switches), server.js,
one dev flag module (new, e.g. src/core/devBuild.js) and the call sites that gate dev-only work behind it, plus tests.
Small Edit-tool hunks only in src/render/renderer.js (other lanes edit it). Never break the gates: check:backend,
check-game-playable, probe-owner-baseline and ui-bench keep running on the DEV build.

## The owner's words (2026-11-30)
"There should just be a launcher for the player build and a launcher for the dev build that has telemetry. We should
have a copy of the game that's not bogged down with dev tools that aren't needed for gameplay — the leanest we can get.
If it's not Electron maybe it's Chrome or something else, anything — whatever the configuration is if I was really to
play the game and I want it to run optimally. Obviously that needs to be a choice for a demo as well."

## What exists (2026-11-30)
- The original two-launcher split (a browser launcher running the source server; a desktop launcher running Electron) is
  now one script, `scripts/launch.mjs`, behind the four launchers above. The dev shell serves the source tree exactly
  as before.
- `npm run build:bundle` (scripts/build-bundle.mjs) makes a tree-shaken, minified bundle in build/web for
  `npm run dist`; dist/win-unpacked is from 2026-11-02 (stale — may not even run on today's tree).
- Dev tooling runs in a normal launch (examples, verify each): hitch recorder + frame-truth ring, perf runtime tier-1
  sampling, streaming census (`updateStreamingCensus`), worker slow-apply rings and diagnostics, presentation journal /
  traces, GPU-brick console warnings, the `]` agent-feedback hotkey, probe hooks on window, extra logging.

## Do
1. **One dev flag.** A single build-time constant (e.g. `SF_DEV`): esbuild `define` sets it false in the player bundle
   so dev-only code is dead-code-eliminated; the zero-build dev path reads it true (or from the URL/env). Gate every
   piece of dev-only work behind it: recorders, rings, census, journals/traces kept only for tools, probe hooks,
   agent hotkeys, diagnostic logging. Gameplay, saves and the HUD must be identical in both builds — determinism too
   (the sim must not branch on the flag in a way that changes state; `npm run check:sim` must match in both).
2. **Player build that works today.** Make `npm run build:bundle` produce a working player bundle from today's tree
   (worker bundle, Rapier WASM, dynamic screens, assets, importmap). Fix what is broken; validate it completely.
3. **Four launchers.** `Play SpaceFace.bat` and `Play SpaceFace in Browser.bat` — build the player bundle if the tree
   changed since the last build, then launch it in the desktop app or the default browser. `SpaceFace Dev.bat` and
   `SpaceFace Dev in Browser.bat` — today's dev path with every tool. One script, `scripts/launch.mjs`, serves all four.
4. **Pick the runtime by measurement on this laptop.** Same player bundle, same scene (the Foundry round-6 tape or a
   Swarm round-1 capture), quiet machine: Electron (current version, its Chromium switches) vs installed Chrome in
   `--app` mode vs Edge; try the switches that matter (ANGLE D3D11 vs D3D12, background throttling off, GPU raster,
   frame cap/vsync per the owner's fixed 30 fps preset — no runtime adaptive quality). Report frame p50/p95, over-50 ms
   per minute, load time, memory. The player launcher uses the winner; say why.

## Check (all required)
- Player build: `node scripts/fleet/game-lock.mjs run -- <a smoke that boots the player build to the title, starts
  Swarm round 1 and Adventure New Game, and reaches control in both>`; no console errors; open frames of both.
- Dev build: `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18;
  `npm run check:backend` scores as before (takes the lock itself; do not wrap).
- `npm run check:sim` equal (both flag states if the sim imports anything gated).
- A table in the receipt: what was removed from the player build (bytes and per-frame ms where measurable) and the
  runtime comparison.
- Commit by exact paths.

## Continue (2026-11-30 evening): Ember timed out on quota after 150 min — finish it (seat: devin3)
Its work is UNCOMMITTED in the tree: `Play SpaceFace.bat`, `SpaceFace Dev.bat`, scripts/launch.mjs,
scripts/probe-player-build.mjs, scripts/probe-player-runtimes.mjs (new); the old browser and desktop launchers are
gone, merged into `scripts/launch.mjs`; electron/main.cjs, scripts/build-bundle.mjs, server.js, src/core/devMode.js, src/core/frameTruth.js,
src/core/hitchRecorder.js, src/core/presentationRunner.js, src/core/runtimeWitness.js, src/main.js (modified) — check
each with `git diff`; other lanes have edits elsewhere. Evidence so far in .devshots/player-build/: a smoke run with
2 failures (smoke.log), a dev playable 18/18 (playable.log), and runtime-compare.json (Swarm round 1, 30 s, busy machine):
Electron player route load 35 s / frame p50 33 ms / over-50 190 per min; dev path 21 s / 33 ms / 162; Chrome --app
11 s / p50 16.7 ms / over-50 50. Chrome's p50 of 16.7 ms says it did NOT apply the owner's fixed 30 fps preset — make
the comparison fair (same frame cap, same settings) before choosing; if Chrome still wins on load and hitches, the
player launcher uses Chrome --app (with a clean profile dir and the same switches) and Electron stays available.
Do: fix the 2 smoke failures, make the comparison fair, choose, commit everything by exact paths (verify each diff is
this packet's), write the receipt. Keep lock turns ≤ ~10 min.

## Continue #2 (2026-11-30 night): COMMIT FIRST, THEN WAIT
The second attempt (devin3, 21 min) made the bundle build, stripped dev-only tools from it (witness/frame-truth/pose-age
hooks, GPU-brick diagnostics, agent feedback, worker freeze rings, live-program probes, perf hooks), folded the dev flag at
compile time, fixed the runtime probe to measure presented WebGL frames, passed focused tests and check:sim in both flag
states — then exited "not done" because the game lock was queued. Its work is still UNCOMMITTED.
1. COMMIT NOW what focused tests + the bundle build already prove (exact paths; `git diff -- <file>` first — commit only
   this packet's hunks; other lanes edit src/core files too).
2. Then queue the player smoke, the fair runtime comparison (same 30 fps cap, presented frames), check:backend on the
   dev build and playable 18/18 — and WAIT for the lock even if it takes 60–90 minutes. Do NOT exit while your runs
   are queued; exiting loses the turn. Then choose the runtime, wire `Play SpaceFace.bat`, write the receipt.

## Continue #3 (2026-11-30 ~20:05): the build and launchers LANDED in 8f7c8fa30a (pushed, playable 18/18)
Left: electron/main.cjs and scripts/build-bundle.mjs still carry uncommitted hunks (check they are this packet's and
finish/commit them); the FAIR runtime comparison (same 30 fps cap, presented frames) Electron vs Chrome --app; pick the
winner for `Play SpaceFace.bat`; the player smoke green; receipt. Devin was rate-limited until 01:01 UTC — if limited
again, wait it out rather than exit.

## Continue #4 (2026-12-01 03:20) — seat DeepSeek; the quiet window is NOW
Devin was rate-limited through every earlier attempt. The machine is quieter now (3 lanes), so this is the window for a
FAIR comparison. It is the show's launcher choice: the owner plays this evening.
1. `git diff -- electron/main.cjs scripts/build-bundle.mjs`: commit what belongs to this packet; leave others' hunks.
2. **Rebuild the player bundle from the current HEAD** (tonight's fixes must be in it): the Swarm launch fix 3d3e0bc86f,
   the texture upload lane, the smooth lift.
3. **Fair runtime comparison through the lock.** Electron player route vs Chrome `--app` with a clean profile dir:
   - SAME 30 fps cap, same settings, presented frames;
   - a Swarm round 1 (30–60 s) and title → control;
   - check the gate's other-load reading and say how quiet the machine was.
4. **Choose by smoothness first (R27), then load time.** Wire `Play SpaceFace.bat` to the winner and keep the other
   available. Run the player smoke on the winner: boot → title → Swarm round 1 → Again → Adventure New Game.
5. **Receipt:** the comparison table, the choice and why, and exactly how the owner launches it (one line).
Commit each step as it works.
