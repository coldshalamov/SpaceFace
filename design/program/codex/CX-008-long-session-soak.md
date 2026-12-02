# CX-008: Two hours of play, no leak, no hitch growth, no crash

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: A/M · Wave 2 · Parallel-safe with everything except other lock users at measure time

## Why
A stranger plays the web build for an hour. The owner plays Adventure for an evening. Today's checks run 6-12 minutes.

## Build
1. `node scripts/soak.mjs --minutes=120`, through the game lock. It runs a CX-007 bot alternating Swarm runs (Again ×5)
   and Adventure (first hour, then free roam with jobs), and samples every 30 s:
   - JS heap (main and worker);
   - GPU memory estimate (textures, geometries, render targets);
   - DOM node count;
   - listener count;
   - entity count;
   - p95 and p99 frame time;
   - sim step time.
2. Find and fix every monotonic climb. Usual suspects:
   - pooled effects never returned;
   - wrecks and decals never retired;
   - UI listeners on screens re-mounted per round;
   - render targets per resize;
   - audio buffers per play.
3. Add `test/soak-short.test.mjs`: 10 min headless, sim and UI only (no GPU), asserting a flat heap slope.

## Targets
| Target | Measure |
|---|---|
| Heap slope after minute 10 ≤ 0.5 MB per minute | the soak log, a linear fit |
| p99 frame time in minute 110-120 within 10% of minute 10-20 | the soak log |
| 0 crashes and 0 console errors in 120 min | the soak log |
| DOM nodes after five Swarm runs within 2% of after one run | the soak log |

## Don'ts
- Never "fix" a leak by reloading the page between runs.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- `scripts/soak.mjs` already exists and does most of step 1. Options `--mode=adventure|swarm`, `--minutes`, `--out`, `--headed`, `--seed`, `--swarm-route` at `:8-24`; a run is **one door**, not an alternation. Sample cadence is `SAMPLE_MS = 60_000` at `:75`; growth ceilings are `GROWTH` at `:92-100`; the per-sample reader is `:190-267` (heap, DOM nodes, renderer counts, entity kinds, worker step, witness frame times, rAF gaps); CDP counters (`Nodes`, `JSEventListeners`, `Documents`, `LayoutCount`) at `:269-287`; the row projection at `:289-320`; growth verdicts at `:438-440`; the table/console summary at `:1154-1157`.
- The alternating route already exists in `scripts/soak-runloop.mjs` (`:3-5`: boot → Swarm → End run → Again ×N → menu → Adventure → menu → Swarm). It is Electron, requires the game lock (`:31-32`), records process memory, JS heap, entities, programs, geometries, textures, audio voices and p95 frames (`:57-59`), and presses `Again` at `:469-476`. Report schema `spaceface.soakRunloop.v1` at `:42`.
- Frame-window recorder: `scripts/lib/soakFrameRecorder.mjs:43` (p50/p95/max/long frames) with the GC-window fix pinned by `test/soak-frame-window-harness-gc.test.mjs:1-6`.
- Bot: `scripts/bot-run.mjs:3` (`--mode=swarm --rounds=1-5 --persona=rigger:ordinary`) drives `src/testing/bots/runner.js`; this is a headless sim bot, not the live-input bot `soak.mjs` uses (`fightBeat`/`cruiseBeat` from `scripts/player-truth/driver.mjs`).
- Leak analysis: `scripts/run-memlab.mjs:3` (detached DOM, retained Three objects, dangling listeners; scenarios in `tools/perf/memlab/scenarios/`) and `scripts/analyze-heap-snapshot.mjs`.
- Release soak today: `scripts/check-release-soak.mjs:1-17` validates captured headed evidence and runs a deterministic headless contract; budgets in `scripts/lib/releaseSoakReceipts.mjs:25-33` (0 unhandled errors, 48 entities over baseline, 8 listeners, 512 MB descriptive heap, 120 ticks/s floor).

**What already exists**
- The plan's step 1 command is real and already implements heap (main), DOM nodes, listeners, entity count, geometry/texture/program counts, p95 frame time and worker step time.
- `scripts/soak.mjs` fails on crash, page error, 10 s without rAF, a page call unanswered for 20 s, and significant growth; it writes JSONL and a verdict (`:24-32`, `:76-100`).
- The Again ×5 and Adventure alternation exists separately in `soak-runloop.mjs`; LOAD-3 and SOAK-1 evidence in `.devshots/director/marathon/` came from these two tools.
- MemLab is installed (`package.json:820`) and has scenarios, so step 2's usual suspects already have a detector.
- The min-spec floor test already owns a soak bar: `test/pq-033-02-min-spec-soak.test.mjs:1-8` names a two-hour/two-host soak and heap growth < 30 MB/30 min.

**Current numbers**
- `soak.mjs` samples once per minute, not every 30 s; its leak ceiling is 3 MB/min (`:97`), DOM/geometry/texture 2%/min (`:98`), entities 30/min or 5%/min (`:99-100`), with a minimum of 4 rows over 1.5 min (`:93-95`).
- The min-spec floor is 30 MB per 30 min = 1 MB/min (`test/pq-033-02-min-spec-soak.test.mjs:7`); the plan's 0.5 MB/min is stricter than both existing bars.
- p99 is not recorded anywhere today: `src/render/diagnostics.js:188-201` computes only p95, `scripts/soak.mjs:313` stores only `frameP95Ms`, and `scripts/lib/soakFrameRecorder.mjs:43` returns p50/p95/max. The plan's minute-110-vs-minute-10 p99 comparison has no source field yet.
- Worker heap is not sampled: the worker lane is measured by `workerStepMs`/`replyAgeMs`/`freezeLane` (`scripts/soak.mjs:253-255`), not by a heap number. "JS heap (main and worker)" needs a new counter.
- GPU memory is not estimated in bytes: the sample carries `geometries`, `textures`, `programs`, `drawCalls`, `triangles` (`:225-238`), not texture/RT bytes.
- `soak.mjs` boots headless Chromium through the bench server (`:10-24`), not Electron; the owner's evening path (Electron Adventure) is `soak-runloop.mjs`.

**Contradictions**
- LEAD-QUESTION: the plan says one command (`node scripts/soak.mjs --minutes=120`) runs "a CX-007 bot alternating Swarm runs (Again ×5) and Adventure". No such mode exists: `soak.mjs` is `--mode=adventure|swarm`, and `soak-runloop.mjs` has the alternation but takes `--runs`/`--play-s`/`--adventure-s`, not `--minutes`. Decide whether `soak.mjs` grows a `--route=mixed` or the longer Electron loop becomes the acceptance tool.
- LEAD-QUESTION: three heap bars exist: plan 0.5 MB/min, `soak.mjs` 3 MB/min, min-spec floor 1 MB/min. State which one the 120-minute receipt is judged against.
- The plan's 30 s sample cadence contradicts `SAMPLE_MS = 60_000`; if the p99 comparison needs 30 s bins, the recorder and the row schema both change.
- "DOM nodes after five Swarm runs within 2% of after one run" has no field today: `soak-runloop.mjs` samples per step but does not record a DOM-node count; `soak.mjs` records DOM nodes per minute but never restarts a run inside one session.
- LEAD-QUESTION: "no console errors in 120 min" — `soak.mjs` fails on any `pageerror` (`:24-32`) but console `error` messages are only collected by `soak-runloop.mjs` (`consoleErrors` in its rows). Decide whether console errors fail or are reported.

**Risks and order**
- `scripts/soak.mjs` and `scripts/soak-runloop.mjs` are the two owners; keep one metric schema rather than adding a third soak. The p99/worker-heap/GPU-byte fields belong in the shared sample, not in a new tool.
- `src/testing/bots/pilotBot.js` is modified in the working tree by another lane right now (git status); do not edit it. `scripts/bot-run.mjs` and `src/testing/bots/runner.js` are untouched.
- The 120-minute run boots the game and therefore holds the game lock for two hours; it must be the only measurement running. `test/soak-short.test.mjs` (new) can be pure Node and should not boot, matching the plan's "sim and UI only".
- Do not change the release-soak budgets to make a new run pass; they are a separate contract (`test/release-soak-*`).
