<!-- LIFETIME: VOLATILE -->
# VM lanes

## Active commissions · December 3

The measurement VM runs Windows Server 2022 with eight Xeon cores, 32 GiB RAM, persistent disk, and an NVIDIA T4. Lane 1 measured on NVIDIA GRID 596.86 with Chrome reporting native D3D11. Use software route smoke checks on any VM whose current renderer still reports Basic Display. Software timing stays out of GPU comparisons. A commission can name a narrow candidate patch to measure.

Keep both lane sessions working through their ordered queues. Publishing a report finishes that job. Take the next unfinished job immediately, including while its predecessor awaits review. If a blocker requires someone else's work, record the exact failure and switch to an independent job. When both lanes use the same VM, let the game lock serialize graphics work while the other lane prepares its next capture or analyzes its completed runs.

Use the VM provider's supported NVIDIA Windows graphics driver for its GPU configuration. If it exposes NVIDIA vGPU, the guest driver must be compatible with the provider's host manager. Internet access can get the installer, and the provider determines which package exposes D3D11. [NVIDIA data-center driver notes](https://docs.nvidia.com/datacenter/tesla/tesla-release-notes-582-70/index.html) · [NVIDIA guest-driver compatibility](https://docs.nvidia.com/vgpu/latest/grid-vgpu-release-notes-microsoft-windows-server/release-notes.html)

## Run and submit

Use a shallow, blob-filtered checkout on the VM's persistent disk. Fetch the pinned commits shown by `--dry-run` or by the runner's missing-source message with `git fetch --depth=1 origin <sha>`. Install project dependencies with `npm ci --ignore-scripts`. The runner uses installed Chrome via `SF_CHROMIUM` or its standard Windows install path, so Electron and `gh` are unnecessary. Run these from the repository root.

The measurement lanes need the repository checkout with its tracked game assets. The `agent-code-packet` artifact is a source snapshot for code review and omits those assets. For a new VM checkout, use `git clone --depth=1 --filter=blob:none --single-branch --branch master https://github.com/coldshalamov/SpaceFace.git`. On an existing clean `master`, use `git pull --ff-only origin master`. The Round 12 input tape is tracked under `design/program/vm-fixtures/`. Paths beginning with `.devshots/` are local run output or local archives. If a request returns 404 after updating, include its full URL or file path and the checkout SHA in the report.

Before either lane launches Chrome, the runner checks the browser and registered worker module imports and JavaScript syntax against the checkout's actual Git commit. Commit `b650a78401` supplies the shared audio, pickup, and arena-art modules for both measurement arms. Commit `7692484712` repairs the simulation worker service. Use a new run label for the updated checkout.

```powershell
node scripts/run-vm-lane.mjs --lane=1 --backend=software --label=launch-smoke --dry-run
node scripts/run-vm-lane.mjs --lane=1 --backend=d3d11 --label=t4-launch-a
node scripts/run-vm-lane.mjs --lane=2 --backend=d3d11 --label=t4-flight-a
```

Run only one of the hardware commands at a time. If the VM sleeps, run the same command with `--resume`. It will keep completed steps under `.devshots/vm-lanes/<label>/run.json` and repeat only the interrupted or failed step with a new capture path. A changed checkout, driver, or run plan needs a new label. The timed commands use the game lock. On the current Basic Display setup, omit `--dry-run` from the software command for one functional pair.

For a report without code changes, run the publisher from a clean `master` checkout. It can produce a partial report directly from a checkpoint after an interruption. Preview the report by omitting `--publish`.

```powershell
node scripts/publish-vm-lane.mjs --label=t4-launch-a --decision="Summarize the limiting stage and the next decision." --publish
```

The publisher commits only `design/program/vm-results/<label>.md` on `vm/<job-id>-<label>` and pushes that branch. An authenticated `GH_TOKEN` or `GITHUB_TOKEN` with repository pull-request permission opens or finds the PR. Without a token, it prints the GitHub compare URL. Use `--artifact=<https-url>` to link externally stored captures and retain the raw files on the persistent disk until review. For a job that includes code, use the same branch and report naming, commit the patch and focused tests separately, and open the PR against `master`. The release lead reviews, fixes and merges, or closes the result. Reviewers need the source SHAs, backend, driver, settings, results for both arms, and the next decision.

If a probe fails, record the last stage and the concrete error. Retry once after fixing setup. If it still fails, hand back the partial evidence and take the next job. Keep unrelated defects in a short note so they don't absorb the experiment. VM results apply to the observed GPU and backend, and the Intel demo machine keeps its own release check. Existing GitHub Actions `agent-fast-loop` and `check` can cover source-only checks while the VM runs graphics routes.

## Lane 1 · launch, restart, and player routes

### `cx-002-foundry-launch-pair`

Measure what the dormant-leaf shader grouping changes on cold Foundry entry. Compare baseline `372b72acf1` with candidate `f135badfa3` through the ordinary Swarm title and setup route at fixed 1280 × 720. Start each arm from a disposable profile, match cache settings and title/setup dwell, and alternate the order across three matched pairs. Use the CX-002 planned dwell of six seconds on title and four on setup. Record one separate immediate-click pair. Use the existing launch witness and opening cook ledger. Measure from Launch to first controlled, submitted thrust where the harness exposes it. Preserve first-picture time separately for a harness that ends at reveal.

Report the time from Launch through authored visuals, shader readiness, GPU resources, and first control. Include `cook.touchCompile` subjects, compile calls, programs minted, and the first-use program count for each arm. Inspect the first playable frame for a missing actor or surface. Use the results to say whether grouping changed the critical path and name the longest remaining stage. The launch receipt before grouping was 65.16 seconds for Foundry, with an older complete receipt attributing 47.58 seconds to render preparation. Keep those earlier runs as context. [CX-002 plan](codex/CX-002-ten-seconds-to-title.md)

The completed T4 comparison reduced mean shader compile calls from 314 to 40.7. With matched menu dwell, first controlled thrust took 56.88 s and 57.58 s. Both historical arms used identical compatibility repairs. [Lane 1 result](vm-results/CX-002-FOUNDRY-LAUNCH-PAIR.md)

### Next jobs in Lane 1

- **FIRST: confirm the second-Again fix (number to move: stalls >1 s in 10 restarts → 0).** Commit `1e67f33009c` recaptures the opening plan once when a restart's plan drifts and names the reason when it is still incomplete. On current master run the ten-restart Again soak in one Electron/T4 session (`node scripts/soak-runloop.mjs` as for #1213, new label). Pass: no restart falls back to the menu; report median/worst click-to-control. Fail: report the logged `incomplete-plan` reason verbatim — that names the owner to fix. No other captures.

- **Exact current-sector launch cook.** On a clean current revision, reproduce an ordinary Foundry cold launch with the same 6 s title and 4 s setup dwell. Trace which admissions keep the veil closed inside `render-pipelines` and `exact.current-sector`, including `live.cook` and `live.foundryFlightReserve`. Preserve overlap in the report and identify one concrete wait or repeated piece of work before comparing another patch. Capture the first controlled picture and report any setup failure without local compatibility shims.
  The clean 720p T4 launch revealed the world at 47.685 s. The `render-pipelines` gate accounted for 44.251 s, with 11.848 s draining `cook.rockPools` inside the overlapping cook phases. A separate pre-input picture confirmed the tally board is visible on the gatehouse. Use the current membership and tracked first-picture layout to screen the cold-path change below. [Current cold launch](vm-results/t4-foundry-cold-current-a.md)
- **Ship one cold-entry fix.** Use the current-sector trace to remove repeated work that is on the first-control path. Preserve the visible first picture, then measure the same startup boundary on the affected route. Keep the report and source change independently reviewable. Run the next job while the PR is reviewed. [Current-sector trace](vm-results/t4-current-sector-a.md)
- **CX-024 Again.** Run `node scripts/run-vm-lane.mjs --job=cx-024-again-soak --backend=d3d11 --label=t4-again-a` for ten ordinary restarts in one Foundry session on the current checkout. The report includes median and worst click-to-first-submitted-thrust time and keeps slow or failed attempts visible. Inspect the first controlled frame from the fastest and slowest restart and use the raw diagnostics to identify resources or programs rebuilt. A new label after one targeted change gives the comparison. Software mode checks two restarts in the same session.
  The original ten T4 restarts had a 3.45 s median and a 5.23 s worst case. Urgent admission and same-root receipts reduced compile calls from 8 to 6 in one matched pair. Both arms took about 3.73 s to first submitted thrust, with roughly 1.3 s in the exact seal. Find a specific opening player or pickup dependency that can be reused or made ready before Again. Match the first controlled picture and watch the next wave for late assets. [Original restarts](vm-results/t4-again-a.md) · [Current seal owner](vm-results/t4-again-seal-upgrade-a.md) · [Root-admission comparison](vm-results/t4-cx024-root-compare-a.md)
  One traced restart took 3.394 s. Both slurry-tank pads held the seal while the four pads spent about 965 ms in renderer preparation. Attached draws took 6–8 ms, and the last draw preceded the first playable frame by 805 ms. Find which shared renderer task holds preparation, then reuse stable package work across the restart while retaining each pad's final draw receipt. Repeat with `node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --swarm-again-only --again-cycles=1 --chromium-hardware --again-pad-trace --label=t4-again-pad-phases`. [Pad trace](vm-results/t4-again-pad-phases-a.md)
  The matched Tap comparison reached first submitted thrust in 5.532 s and 3.874 s. Neither arm reused native preparation. The diagnostic found that both Taps missed the required-opening check and that the prepared input differed on leaf 6. Retain both the current pad draw and its publication receipt when testing the next change. [Matched Tap comparison](vm-results/t4-again-tap-reuse-a.md)
  The next matched pair reached first submitted thrust in 3.861 s and 3.567 s. Both Taps drew and qualified for the opening path. Reuse still declined with different exact program objects or texture versions. Keep the readiness guards. Use the ten-restart command once both pads report reuse and draw before publication. [Tap classification comparison](vm-results/t4-again-tap12-comparison-a.md)
  The current change records the program actually selected by the native attached draw and uses it only while that exact program and its uploads survive. Run one traced restart on the current revision and capture both pads' reuse verdict, attached draw, and first submitted thrust. If reuse declines, report the first mismatched dependency and move to the next job.
- **Iron Maw Round 5.** Both seeded pilot arms defeated the boss in ten out of ten direct Round 5 starts. Ordinary cleared nine waves and the zero-added-error benchmark cleared eight. Both had zero player deaths. Use a native Round 5 flight for the authored jaw, feed, and death frames. [Pilot comparison](vm-results/t4-cx113-rigger-pilot-a.md)
  The native death frame shows the authored defeat. The arrival and feeding frames left the jaw obscured or out of view. Round 1 showed five paid chips reach the ship. A cleanup-paid chip then froze as the draft opened. Keep the payout tick and trace the transition that holds the ghost. [Iron Maw and scrap witness](vm-results/t4-round5-maw-scrap-visuals-a.md)
- **Two-door controls and recovery.** Both 720p routes showed the first hull and HUD and passed thrust, fire, pause, minimize/restore, and a latch on the current submitted mark. A physical manual throw now has a receipt in each mode. For the assisted Swarm check, use an actual open cue against a current-life target, use the ordinary Line input, and record the assisted throw receipt and impact. A separate early-tap check exercises the corrected current-tick forecast. [Current two-door run](vm-results/t4-two-door-current-a.md) · [Latch and throw results](vm-results/t4-two-door-input-pass-a.md) · [Swarm manual throw](vm-results/t4-round4-throw-proof-a.md)
- **Foundry Round 4 press.** On the native round selector route, a normal Shove during the warning led to a player-credited press kill as the ram closed at 18 s. Capture the warning, shove and kill during the full first-five-round route when collecting its visual beats. [Native approach](vm-results/t4-round4-throw-proof-a.md) · [Credited press kill](vm-results/t4-press-snap-proof-a.md)
- **Visual proof backlog.** Use normal 720p play to capture the CX-019 camera strip, CX-106 first-four-round beats, and CX-138 HUD states. Use the actual plan's capture list. Report concrete visual misses. Keep speculative redesign out of the report PR.

## Lane 2 · flight performance, captures, and soaks

### `cx-001-round12-flight-pair`

Measure the combined steady-flight effect of the settled Foundry transforms and AI contact-base reuse. Use `1d6c53cfa2` as baseline and bring over only `src/render/arenaSets/foundrySet.js` and `src/systems/aiPorts.js` from `372b72acf1` in the other arm. Run the same 600-tick Round 12 seed 73311 tape in both arms at fixed 1280 × 720. Reuse the current reference-tape loader and frame ledger. The included tape is the unchanged archive shared by the earlier comparisons, with SHA-256 `9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b`. [Round 12 input tape](vm-fixtures/reference-round12-seed73311-600.json)

Run three alternating pairs with matched content, backend, settings, and input. Report frame-gap p95 and p99, displayed world age, worst active ten-second world pace, and first visible response. Keep worker step and renderer costs separate. Inspect one ordinary Foundry opening after the timed interval and run the populated Adventure authority comparison for the shared AI change. If timing is mixed, report it and identify the expensive stage supported by the captures. The player-facing targets stay at 60 displayed FPS, visible action within 50 ms p95, and at least 0.99× world pace in the worst ten seconds. [Engine specification](../overhaul/10_ENGINE.md)

### Next jobs in Lane 2

- **Adventure model continuity.** The 720p T4 witness had zero undrawn rescue-rock frames across 27 developer-launch and 43 ordinary-title-launch episodes. The monitored Ceres encounter was staged after launch. The older probe labeled undrawn direct-authored metallic rocks `poolNotRegistered`. Use the current probe's direct-authored admission reason to find what holds their first draw. Also prove root continuity on a live promotion. [Accepted-color witness](vm-results/t4-accepted-adventure-witness.md)
  The current ordinary-title witness first saw dormant rock 411 at the frustum edge with reason `noMesh`. That episode lasted 173 ms and ended undrawn. Its first bucket draw was 1.005 s after the initial sample, after re-entry. The dormant first-root admission is the next owner to trace. [Dormant compile witness](vm-results/t4-adventure-urgent-compile.md) · [Raw target receipt](vm-results/t4-adventure-id411-receipt.json)
- **Adventure GPU recovery.** In one locked 720p flight, select a visible dormant asteroid before a deliberate WebGL loss and restore. After the first accepted recovered picture, confirm the exact same current-life rock draws. Promote it and confirm the retained root draws through the handoff. Record the recovered context generation and first frame showing flight control. Keep this induced recovery separate from ordinary cadence measurements.
- **Mobile release title.** Repeat one native landscape launch with the current `scripts/probe-mobile-flight.mjs`. If New Game times out, include `failure` from `report.json` and the failure frame. They identify the mode, top screen, title action, HUD, and touch deck before the first Launch input. [Previous release witness](vm-results/t4-mobile-native-release.md)
- **Crowded-flight stage profile.** Use one settled Foundry window with pass timers, the existing draw census, and a CPU profile outside the timed interval. Hand back the limiting stage and one concrete owner that can remove work. Run a bounded paired comparison only for that owner.
- **Foundry silicate overflow.** The matching-chunk handoff is on `master`. The 1080p Round 12 pair improved p99 submission gaps and widened p95 gaps. Focused checks show compatible leaves join existing chunks and Plow hands back only its marked rock. Use ordinary 720p Foundry and the existing per-pass timers for the next cadence change. [Matched comparison](vm-results/t4-foundry-silicate-overflow.md)
- **Ship one authority fix.** Use the crowded-flight profile to cut a repeated AI or physics owner cost where the existing release build misses its step deadline. Use a focused replay to preserve contact, fast throws, and outcomes. Compare the same fight once the candidate has a concrete structural saving. [Crowded-flight comparison](vm-results/t4-flight-g.md)
- **Long-session freezes and model loss.** Run the existing Foundry soak on the latest published revision, recording heap, resident GPU resources, and frame gaps at 5, 15, 30, and 60 minutes. For the first stall, preserve the committed tick, last displayed picture, and graphics-context state. For a late or disappearing model, preserve its entity generation and whether its build or draw admission was pending. Correlate those facts with the first bad frame. If the run identifies a reproducible owner defect, publish the smallest fix and replay the failure. Keep any unrelated defect separate from the first result so the lane can continue.
  The ordinary Electron alternation also records p99 animation callback gaps and settled Run Over DOM through five Again runs. On a VM with the repository's Electron runtime, run `node scripts/fleet/game-lock.mjs run -- node scripts/soak-runloop.mjs --runs=5 --out=.devshots/fleet/soak/t4-again-tail`. Keep this short regression series and native submitted-frame timing distinct from the long-session soak.
- **Retained resources after a fight.** The 60-minute Foundry run completed with no terminal stall. Chromium's broader JavaScript heap estimate exceeded the growth ceiling while live population and geometry also rose. Compare resource counts and heap at equal active population, then inspect what remains after returning to the title. Use the matched retention evidence to identify an owner before changing eviction or preparation. [60-minute witness](vm-results/t4-foundry-stability-current.md)
  After the existing idle static-batch comparison, compare `fee5bc8000a` and `aa64d0ff9ed` under the same 720p route and teardown. Track retained geometry beside live population and verify that closing a fight clears the evicted merged geometry without dropping a visible hull, Brood chunk, or opening asteroid specimen.
- **Covered replies.** The T4 comparison deferred one reply over 600 fight ticks and widened the gaps between displayed submissions. Start a new pair when a change materially increases fresh picture coverage. [Matched comparison](vm-results/t4-r12-covered-current.md)
- **Foundry local-light shading.** Run `node scripts/run-vm-lane.mjs --job=cx-001-nocturne-local-light-pair --backend=d3d11 --pairs=1 --label=t4-local-light-shading`. The pair changes only the illustrated surface shader. It keeps the physical light pool and skips local shading where a point or spot contributes zero. Add comparable 720p color-pass measurements with the existing GPU timers and count covered intervals separately. Inspect matched active frames for the headlight, colored impact flashes, player rim and shadow response. Check one populated Adventure flight because the shader is shared. If the first pair improves the color stage, alternate the arm order to confirm. [Lighting owners](vm-results/t4-foundry-light-budget-readiness.md)
  Two reversed-order pairs completed every issued timer query. The candidate color mean rose in one pair and fell in the other, with no repeatable frame-cadence gain. Use the next crowded-flight job for submission and simulation owners. [Drained GPU comparison](vm-results/t4-nocturne-drained.md)
- **Input and encounter receipts.** Collect the current Easy throw outcomes and room kills, then fly the ordinary Iron Maw round. Preserve the input seed and the frame around each miss, kill, or death. Provide rates and repeatable cases for the gameplay owner.
- **CX-005 response.** Run `node scripts/measure-input-latency.mjs --chromium-hardware --samples=10 --label=t4-input-wiring` on the normal 720p Foundry route to exercise the public frame-cap control and accepted-draw witness. Then run the same command without `--samples`, using `--label=t4-input`, for 200 attempts per cap. Preserve missed or interrupted inputs, measured cadence, median, and p95. The clock starts at browser keydown and ends at accepted world submission. Keep physical display latency and native callback timing distinct.
  Both caps installed successfully and each saw one accepted thrust before the harness timed out waiting for the released baseline. Observed native submission cadence was 22.0 Hz at the 30 cap and 27.5 Hz at the 60 cap. Recheck the release interpretation before starting the full trial count. [T4 wiring witness](vm-results/t4-input-wiring.md)
  The rearm witness completed all ten attempts at each cap, with nine accepted and one no-brighter-nozzle timeout per cap. Accepted median was 184 ms at 30 and 166 ms at 60. Submission cadence was 18.74 and 19.80 Hz. Check the existing timeout trace for the first missing accepted input, plume change, or world submission before starting 200 attempts per cap. [Rearm witness](vm-results/t4-input-rearm.md)

---

## Speed scoreboard (perf-crowd)

One number for crowded-fight speed. A speed change lands only if this improves; quote the before and after lines in the commit. The fixture is the Round 12 seed 73311 tape (`design/program/vm-fixtures/reference-round12-seed73311-600.json`, 600 ticks, the crowded Foundry), at fixed 1280 × 720. It reuses the Lane 2 probe (`scripts/probe-adaptive-combat-pace.mjs`, one steady arm) and the sim bench (`scripts/bench-sim-fight.mjs`); there is no second harness.

On the T4 (real renderer, takes the game lock itself, run from a clean checkout):

```
node scripts/perf-crowd.mjs --label=<name> --hardware
```

It prints one line and writes `.devshots/perf-crowd/<name>/perf-crowd.json`:

```
PERF crowd fps=<median displayed fps> p99=<frame gap ms> pace=<world pace> sim=<worker step p95 ms> prep=<render-prepare ms/frame> draw=<draw-submission ms/frame> calls=<median draw calls> undrawn600=<max solid bodies undrawn at 600 ms>
```

Round entry and the veil lift are the warm-up; the measured window is the tape's own 600 ticks. Run a baseline label and a candidate label on the same machine back to back, then:

```
node scripts/perf-crowd.mjs --compare=<baseline>,<candidate>
```

which prints each number's change and marks anything under 3% as noise. Run each arm twice and compare the better of each if the VM is not quiet.

Simulation only (no renderer, no lock, about a minute, deterministic fight):

```
node scripts/perf-crowd.mjs --label=<name> --sim-only        # best of 3 runs
PERF crowd-sim step p50=<ms> p95=<ms> max=<ms> cpu=<process CPU ms/step> hash=<state hash>
```

A busy machine only ever adds time, so sim-only reports the lowest of its runs. On a laptop shared with other agents wall time swings about 2x between minutes; `cpu` (process CPU per step) stays within a few percent, so judge a local sim change by `cpu` and `p50`, not `p95` or `max`. The hash must match between runs of the same code; if it moved, the change altered the fight itself and the comparison is not like for like (re-record the sim golden if that was intended). Timings on a loaded laptop are indicative; the T4 is the judge. The per-frame prepare and draw numbers lag one frame because the renderer records them after the draw returns.

## Historical outbox · September 2026

The following is the old `vm-drop` program. Its jobs and branch fence are retained as project history. The active commissions above use result PRs.

```yaml
refreshed: 2026-09-21
purpose: a complete performance program for the remote machine — clean-machine measurement, diagnostics, and patch-series development the owner imports later
use: pull, take the first job below that has no DONE.md, write only inside that job's folder, push the vm-drop branch
expiresAfterDays: 14
```

The other machine does not share the game with local agents. It fills an outbox. Someone on the
owner's machine imports a finished folder later, on purpose. Nobody coordinates in between.

**Why performance lives here.** The owner's machine is noisy with other agents — its frame timings
are contaminated and unreliable. This machine is quiet, which makes it the only place that can
produce trustworthy CPU profiles, allocation traces, boot breakdowns, and soak curves. It can also
do heavy development work (edit `src/`, run the whole suite) with zero collision risk, because the
result arrives as patch files inside a job folder — never as shared-branch commits.

**What this machine cannot prove.** It almost certainly does not have the owner's Intel iGPU.
Anything that is GPU-absolute — fps numbers, backend timings, what transcode target real hardware
picks — is **owner-verify**. CPU-side numbers (sim ms, allocation sites, long-task counts, shader
compile counts, heap growth) are portable evidence and are the point of the exercise.

## Fence

If you are the remote machine:

1. `git pull` on `master` before every job, then work on branch `vm-drop` (create it from current
   master if it is missing).
2. Write **only** under `design/program/vm-drop/<job-id>/`. Creating that folder is the claim.
3. Three job kinds:
   - **Report jobs** change no code. Run the probe/instrument, write `report.md`, done.
   - **Patch jobs** deliver code as patches. Cut a scratch branch `vm-work/<job-id>` from current
     master (never `vm-drop`), edit `src/`/`test/`/`scripts/` there freely, test it, then export
     the finished work with `git format-patch` into `<job-folder>/patches/`. Push only the job
     folder. The owner's machine applies the patches; you never merge them yourself.
   - **Stills jobs** render images into the folder; they change no code.
4. Do not commit `src/`, `styles/`, `test/`, `design/program/NOW.md`,
   `design/program/roadmap/program-queue.json`, or this file to `vm-drop`. If a shared tool must
   change, copy it into your job folder and change the copy.
5. Do not run `node scripts/program-dispatch.mjs`. Do not take a gameplay prompt. An empty
   `NOW.md` is not a free checkout.
6. Commit and push **only** files inside your job folder, on branch `vm-drop`. Do not merge to
   master. Do not push any other branch.
7. When the folder can be imported without you in the room, add `DONE.md` and start the next job
   that has no folder yet. Do not edit this board to record it.
8. Before every patch job: run `npm run check:baseline` on **untouched master** and record the
   result in the folder. Your job is to leave baseline no worse, not to fix failures that were
   already there.
9. Keep the machine otherwise idle during any measurement job — the cleanliness is the product.
10. If a job blocks partway, ship the finished slice as a partial folder (patch what works, say
    what is missing in `DONE.md`), then continue. A large job may split into `<id>-b`.

If you are on the owner's machine: do not write under `design/program/vm-drop/`. Read it when you
want to import something. Do not start a second copy of a job that already has a folder.

Starter tools stay on. Do not add overheat locks, ammo starvation, or limits that make a tool quit.
Ship and picture jobs do not need those, and they are not a reason to edit gameplay.

## What a finished folder contains

Report jobs:

- `report.md` — the numbers the job asked for, plus the GPU tier detected (`detectGpu` in
  `src/render/adaptiveQuality.js`). Label every fps/GPU number with that tier. Include raw
  artifacts (`*.cpuprofile`, witness JSON, screenshots) where the job produces them.
- `DONE.md` — one paragraph a person can read, plus the headline numbers.

Patch jobs:

- `patches/` — a `git format-patch` series rebased onto current master at export time (pull,
  rebase the scratch branch, re-run the tests, then export). One patch per logical change so the
  importer can cherry-pick; number them in apply order.
- `IMPORT.md` — what it is, how to apply (`git am patches/*.patch`), which perf-backlog items it
  claims (`design/archive/perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md` numbers), and what still needs
  owner-GPU verification.
- `DONE.md` — the evidence: focused tests added and passing, before/after `check:baseline`,
  witness numbers (GPU tier labeled), and the risks an importer should read first.
- New behavior gets focused tests. Never edit `test/*.expected.json` to force a pass. If a patch
  touches simulation files, include sim-compare/hash evidence or say plainly why determinism is
  unaffected. "No visual cost" items must not change pixels; anything that changes the picture
  belongs only inside the opt-in preset job.

Blender jobs follow `.grok/skills/spaceface-blender-material-truth/SKILL.md` and shoot stills only
with `tools/blender/spaceface_chase_camera.py` (`play_chase`, `play_chase_abeam`,
`play_chase_close`).

## The backlog doc is stale — verify before you build

`design/archive/perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md` predates work already on master. Before starting
any numbered item, read the current code and `git log --oneline master -- <path>`; if the item is
already done, say so in `DONE.md` and take the next row. Confirmed done as of 2026-09-21: #23
(freeze submit under UI), #33 (world-records renormalize), #34 (per-emit copy), #36 (radar blip
batching), #55 (hash32 join), #67 (reduced-motion query cache), #78 (effect light pool is 2+6).

## Explicitly owner-hardware — do not attempt

These need the owner's actual GPU/driver environment; a clean machine cannot answer them:

- #68 ANGLE backend A/B ("on this GPU"), #32 KTX2→BC7 confirmation on the real device, #69
  Electron-vs-browser frame pacing (the VM's vsync environment is not the owner's).
- Any claim of the form "fps improved on the target machine." Produce the patch and the
  mechanism; leave the verdict to the owner's witness run after import.

## Jobs, in order

Take the first row whose folder does not exist. Finish it. Take the next. When the list is done,
stop. Do not invent a job beyond this table.

### Phase A — baselines and instrumentation (cheap, everything below cites these)

| Job id | Kind | What you produce | Why |
|---|---|---|---|
| `quiet-witness-baseline` | report | `npm run probe:runtime-witness` and `npm run check:baseline` on the idle machine. `report.md`: full phase table (sim/simFrame/vfx/ui/render/presentation, avg + p95), long-task count, draw calls, detected GPU tier, cold first-draw and GPU-resource timings, three runs. Copy `.devshots/runtime-witness/report.md` into the folder. | The reference numbers every later job compares against. |
| `cpu-profile-flight` | report | A V8 CPU profile (`--cpu-prof`, or Electron `--js-flags=--cpu-prof`) covering ~60 s of settled flight plus the busiest scene reachable. `report.md`: top 40 functions by self and total time, named hot loops, and which subsystems own them. | The map for every CPU patch job. |
| `alloc-profile-flight` | report | A heap/allocation profile of the same window: top allocation sites per frame and per sim tick, sizes, and which are per-frame churn vs one-time. | Allocation churn is the GC/long-task driver; this ranks what to kill. |
| `boot-stage-profile` | report | Cold boot to first control, three runs. `report.md`: per-stage wall-clock breakdown (fetch, decode, physics init, shader compile, first present), the shader-compile census (how many programs, when, serial or parallel), and where the GPU-resource wall sits. | The loading path is the worst felt problem; this decomposes it before `shader-admission-slice` lands. |

### Phase B — guardrails

| Job id | Kind | What you produce | Why |
|---|---|---|---|
| `guard-the-wins` | patch | Backlog #70: a check that fails if any shader links after the first presented frame, a single scoreboard command wrapping the witness phases, and a 20-minute soak whose resource counts must plateau. Wire them into `scripts/` + the check runner with focused tests. | Guardrails make every optimization below provable and stop regressions from shipping silently. |

### Phase C — the big levers

| Job id | Kind | What you produce | Why |
|---|---|---|---|
| `dynres-target-pool` | patch | Backlog #89 + the payoff behind it: pre-allocate the bloom/post render targets once at max size and render scaled frames into viewport sub-rects (no `setSize` realloc on scale change — reallocations stall 0.5–1.3 s on the owner GPU), then enable `dynamicResolution` for the `integrated` tier (`_dynResAllowed` in `src/render/renderer.js`; floor 0.5 already plumbed). Composite texel uniforms, bright-pass sampling, and any post pass reading `rtScene` must be correct under a sub-rect. Focused tests: scale change causes zero target reallocations. | The biggest steady-state lever: fill-bound frames scale with pixels. Functional proof is possible on your tier (dynRes already runs for `software`); the fps verdict is owner-verify. |
| `shader-admission-slice` | patch | Backlog #24 + #27 + #29 + the first-draw gap: time-slice in-flight admission (new ships, promoted rocks) the way loading now is; schedule background admission with `scheduler.yield()` after present; `renderer.debug.checkShaderErrors` off on the player route; close the uncaptured-first-draw-resource path that forces the failsafe-open submission gate. Use the `boot-stage-profile` report. | ~29 s in GPU resources plus a 243 ms first-draw brick were measured on the owner machine; mid-game hitches share the mechanism. |
| `integrated-quality-preset` | patch | The opt-in "integrated GPU" tier the backlog groups at #86–#94: one settings surface that bundles shadows off, reduced bloom levels, render scale 0.85 + sharpening, a 30/45 fps cap option, post effects off, particle density, lower NPC traffic density, and a 512² hull-texture tier — each item only where the plumbing exists or is cheap to add. Default off; the game may *suggest* it when `detectGpu` reports integrated. | This is the largest single fps gain available on the owner GPU, and it is entirely opt-in so it carries no default-visual risk. |
| `bloom-cost` | patch | Backlog #79 + a composite-pass audit: cheaper HDR bloom buffer format and/or half-resolution bloom where captures show it identical, plus any per-pixel waste in the composite block (grain/vignette/toe math that can be hoisted or skipped when the parameter is zero). | `bloomScene` was ~7–10 ms on the owner iGPU — the single largest GPU line. |
| `residency-budget` | patch | Backlog #30 + #31: enforce a texture/mesh residency budget during long visits, sized from detected hardware (integrated shares system RAM — budget tighter), and free transcoded texture bytes from JS memory after upload. | Long-session degradation and driver memory pressure. |
| `jump-arrival-spread` | patch | Backlog #22 + #25 + #26: spread `world.enterSector`'s remaining synchronous work (~57 ms measured) and newly-composed ship texture uploads across frames; warm ships about to enter view from traffic intent instead of the whole sector. | Kills the sector-arrival hitch spike. |

### Phase D — CPU sweeps (one patch per backlog item inside one folder)

| Job id | Kind | What you produce | Why |
|---|---|---|---|
| `steady-state-cpu-render` | patch | Render/UI-side items: #18 (one scene-graph walk per frame), #19 (verify first — shared uniform writes may already be cheap), #37, #38, #39, #41, #43, #44, #45, #46. Skip items already done on master; note each verdict in `DONE.md`. | Many small safe wins; separate patches keep import selective. |
| `steady-state-cpu-sim` | patch | Sim-side items: #35 (confirm call frequency first — it may be episodic, not per-tick), #50–#54, #56–#59, #61. Determinism evidence per patch. | Same, on the tick path. |
| `draw-call-batch` | patch | #62–#66 and #85 where they change no pixels: per-template path maps, pod/greeble batching, pre-merged roster hulls, LOD-aware traffic spawn, on-screen conditions for presenters, landmark-as-map-fact, earlier instancing/impostors. | Draw calls were 115 on the owner run — decent, but each point is GPU time. |

### Phase E — diagnostics and tail

| Job id | Kind | What you produce | Why |
|---|---|---|---|
| `gl-error-flood` | report | Backlog #20: capture and identify the `GL_INVALID_OPERATION` flood in flight ("texture format and sampler type"). If the fix is unambiguous, include it as a patch series in the same folder; otherwise `report.md` names the exact call path and the fix sketch. | A per-frame driver error flood has real cost and corrupts diagnostics. |
| `ktx2-path-audit` | report | The code half of #32: trace which transcode targets the loader requests and what the VM's backend actually received; list where an RGBA32 fallback would hide. The on-hardware confirmation stays owner-side. | A silent RGBA32 fallback costs 4× memory and upload on every compressed texture. |
| `long-soak-witness` | report | One 60-minute headless witness session: heap size, resource counts, and phase timings at 5/15/30/60 min. `report.md` with growth curves and whether they plateau. | Feeds `residency-budget`; proves or disproves long-session degradation. |
| `save-size-quiet` | report | One two-hour headless session. Record save bytes at start, 30/60/120 min. | Save growth is a slow leak class only an idle machine can size. |
| `moonshot-assessment` | report | A written feasibility/payoff assessment of backlog #95–#100 against the *current* code (WebGPU renderer, worker sim, NPC hull triangle diet, far-ship impostors, fixed NPC hulls, baked contact shadows). Read the code, estimate honestly, recommend at most one worth doing. No implementation. | The owner decides architecture bets with numbers, not vibes. |
| `everyday-kit-stills` | stills | Chase or berth stills of the pieces under `assets/incubator/everyday_space_kit/` so a person can see which read as objects. | Tail work — only after every perf row above. |
| `npc-kit-stills` | stills | The same for `assets/incubator/npc_activity_pack/`. | Render only. |

## Already claimed on `vm-drop` — do not redo

These folders exist on the remote branch; the corresponding work is spoken for regardless of local
state: all `*-chase` ship jobs, `quiet-crucible`, `quiet-open-flight`, `quiet-solid-world`,
`boot-times`, `sector-skies`, `wreck-piece-textures`, `mining-barge-wreck`,
`live-ship-contact-sheet`.

## Already closed — do not redo

| Leaf | Ship | Note |
|---|---|---|
| `PQ-050.01` | Hornet | Chase pass done. Not a drop job. |
| `PQ-050.02` | Drifter | Chase pass done. Not a drop job. |

Hitch and Kestrel stay frozen.

## If you were mid-Ranger on the live files

Cycles C2, C3, and C4 are already on master. Stop writing the live Ranger package and stop opening
Ranger pull requests. Ranger has a claimed folder on `vm-drop`; do not start another.

## Pointers

- Outbox: `design/program/vm-drop/README.md`
- Perf backlog (stale — verify against master): [`../perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md`](../archive/perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md)
- Local checkout board: [`NOW.md`](./NOW.md) — read it, do not edit it
- Chase camera: [`../../tools/blender/spaceface_chase_camera.py`](../../tools/blender/spaceface_chase_camera.py)
