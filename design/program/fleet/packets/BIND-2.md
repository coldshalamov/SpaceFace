# BIND-2 — the renderer does per-frame work only for things that changed (doc 23 T3, continued)

Seat: Devin SWE-2.1 Max. Files: src/render/renderer.js and src/render/partsLibrary.js (small Edit-tool hunks only —
another worker edits other regions), src/render/presentedSceneMatrices.js, src/render/presentationBindMemo.js,
src/render/spawnReconcileGate.js, and tests for what you change. Not: src/render/packageCpuDetach.js, bloom.js
detach helpers, vendor/ (the MEMORY-2 worker owns those).

## Why
In the busy part of a Swarm round-6 fight (owner's laptop, fixed 30 fps cap) about a quarter of frames miss the
33 ms slot and present at 50 ms — the owner's "choppy". Once the round thins out it is smooth. The renderer's
`prepare` step costs ~7–8 ms per frame even with the whole world hidden (`.devshots/perf/owner-ab-lead2/owner-hide.json`,
cond "world"): bookkeeping that runs whether or not anything changed. Rule: work runs when its input changes (spawn,
death, LOD change, damage tier, load completion, camera cell change), never per frame for unchanged things; nothing
adapts to frame time (fixed slices are fine).

## Already landed today (read first)
- b9ca932925 presentationBindMemo: a body is bound once, not on every reconcile sweep (~0.4 ms).
- ad270ca0c2 spawnReconcileGate: a bolt spawn batch no longer arms the full mesh reconcile.
- 4973d5178b HUD: swarm-glance chrome by one body class + stylesheet rule (~1 ms).
- Probe: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-frame-cost.mjs --capture=swarm --start-round=6
  --out=<dir> --bind-probe` (who arms the reconcile, how often it runs, dormant scene-graph census; add
  `--profile-delay-s=170` to measure the thinned-out tail) and `--frame-cost` (CPU profile + draw census).

## Remaining targets (earlier deep profile, ms/frame inclusive | typical — re-measure before choosing)
updatePresentedSceneMatrices 1.15 | 0.85 (walks clean static subtrees every frame); three's projectObject 1.51 | 1.11
over ~1,159 dormant GLTFKit_InstancePool chunk meshes (~75 active) — a chunk with zero live instances should not be
in the walked scene graph (remove/re-add on 0↔1, or a separate unwalked parent; check every reader that expects them
parented: pool census, warm-up/precompile, residency, shadow policy); applyInstanceChunkPolicies 0.41;
serviceRenderMeshResidency 1.37 | 0.91 (make it event-driven); syncRepresentativeCombatActors 1.06 | 0.68;
_rebindPresentationMeshesSteps 0.97 | 0.46; the per-draw readiness guard in bloom.js (`unreadyDrawGuard`, 6.3 ms
inclusive of three's own draw — measure its OWN share; a per-frame memo per material/object is the likely fix, but
do not edit bloom.js detach helpers).
For every cache: enumerate the state changes it depends on and invalidate on each, with one test per event (a missed
invalidation = a ship that misses a LOD / damage / hit-flash change).

## Check (all required)
- `npm run check:backend` (takes the game lock itself — do NOT wrap it; ~9 min; exit 2 = machine busy → rerun).
  Pass, and `cbP50` must drop by ≥ 2 ms from the committed budget (design/overhaul/backend-budgets.json). After a
  passing run with real gains, run `npm run check:backend -- --capture=<that dir> --ratchet` and commit the budgets.
- Report the over-50 ms frame share in the first 140 s of the fight before/after: the capture's raw.ndjson holds
  `rows` of 7 numbers per sample [wallMs, worldSubmittedFrames, liveFlags, presentedTime, callbackMs, renderMs, uiMs];
  count live presented frames (worldSubmittedFrames changed, liveFlags&1) whose gap to the previous one is > 50 ms.
- Open 3 PNGs from the capture frames/ and look (ships, damage states, LODs drawn right).
- `npm run check:sim` prints 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc.

## Restart after the host crash (2026-11-29 ~20:00)
A first attempt was killed by a host crash before it committed or wrote a receipt. Its unfinished edits are saved
as `.devshots/fleet/crash-2026-11-29/BIND-2.partial.patch` (apply with `git apply <patch>`; it applies cleanly to the tree at
the time of writing). Read it first: keep what is right, finish it, verify it, or drop it with a reason in your
receipt. Do not assume it was tested — it was not.

## Second attempt stopped (2026-11-29 ~21:10): its patch makes a test eat all memory
The second attempt's edits are saved as `.devshots/fleet/crash-2026-11-29/BIND-2.partial-v2.patch` (supersedes the
first patch). With it applied, `node --test test/render-package-pilots.test.mjs` grows without bound (13–88 GB private,
off the JS heap: `--max-old-space-size` does not stop it) and took the host down once; at HEAD the same file passes.
Find the loop before anything else (likely the dormant-chunk parent moves — `syncInstanceChunkSceneMembership` /
`publishInstanceChunkMesh` — re-adding or re-allocating per call, or the spawn-batch admission re-enqueueing).
Run that test file alone first. A watchdog (`scripts/fleet/runaway-watchdog.ps1`) kills any node process over 12 GB;
if your test dies with no output, that is why.

## Third attempt (2026-11-29 ~23:30, devin3): PARTIAL, not committed
Final edits saved as `.devshots/fleet/crash-2026-11-29/BIND-2.partial-v3.patch` (supersedes v1/v2; dormant chunks fully
removed from the walked graph instead of a hidden parent; exact spawn-batch admission; skip the safety-net rebind when
a destroyed entity's mesh is already bound). Still wrong: `test/render-package-pilots.test.mjs` "an authored hull
publishes before its pending package pool and attaches it on settle" hangs and the file allocates without bound; its
gate capture read fps 23.6 / cbP50 23.3 ms (worse than HEAD's 29.6 / 11.4). Suggest the next attempt starts from HEAD
with the smallest piece (dormant chunks out of the walk only), proves it alone, then adds the spawn admission.
Reading `npm run check:sim`: the result is the TOP-LEVEL `"sha256"` (must equal `baselineSha256`,
4dac41d0…38cc). `scenarioContract.sha256` (63f86ca9…) is the scenario data file's checksum, not the replay — the third
attempt misread it as drift.
