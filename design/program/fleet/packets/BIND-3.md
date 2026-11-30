# BIND-3 — hidden instance chunks stop costing every frame (the smallest piece of BIND-2)

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/partsLibrary.js (small Edit-tool hunks only — the LOAD-TIME-1 worker
may edit other regions), src/render/presentedSceneMatrices.js, and tests. Not: renderer.js, packageCpuDetach.js,
bloom.js, vendor/, spawnReconcileGate.js.

## Why
In the busiest part of a Swarm round-6 fight ~8 % of frames miss the 33 ms slot (owner: "choppy"). The scene graph holds
~1,159 `GLTFKit_InstancePool` chunk meshes, ~75 of them with live instances. Every frame three.js walks all of them
(matrix update + projectObject): ~2.5 ms measured in the deep profile (doc 23 "Lead revision" item 2). BIND-2 tried
to fix this together with two other changes three times and failed (patches in .devshots/fleet/crash-2026-11-29/,
v3 latest — read for ideas only, do NOT apply it: with it `test/render-package-pilots.test.mjs` allocates without
bound and its gate run read 23.6 fps).

## Do — only this
Start from HEAD. A chunk whose live instance count is 0 is not walked per frame; a chunk that gains an instance is
walked again in the same frame it becomes visible. Pick the smallest mechanism that does it (e.g. the walk skips
chunks flagged dormant, or `visible=false` + matrixAutoUpdate off while dormant — check whether three already skips
invisible subtrees in BOTH updateMatrixWorld and projectObject on our vendored build; if one of them does not, handle
that walk). Do not reparent chunks unless the census/compile/residency/shadow readers are all checked — reparenting
is what broke BIND-2.

## Check (all required, in this order)
1. `node --test --test-reporter=dot test/render-package-pilots.test.mjs` alone FIRST and after every change; it must
   finish (a watchdog kills any node process over 12 GB — a silent death means you made it allocate without bound;
   revert that change). Then the instance-pool tests (`grep -ln "InstancePool\|instanceChunk" test/*.mjs`).
2. `npm run check:sim` — the result is the TOP-LEVEL "sha256" and must equal "baselineSha256"
   (4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc); scenarioContract.sha256 is a data-file checksum.
3. `npm run check:backend` (takes the game lock itself — do NOT wrap it) passes; report cbP50 and the busy-fight
   over-50 ms share (first 140 s; raw.ndjson rows of 7 numbers [wallMs, worldSubmittedFrames, liveFlags,
   presentedTime, callbackMs, renderMs, uiMs]; count live presented frames whose gap > 50 ms). Open 3 PNGs.
Commit only if all three pass; otherwise write the receipt and leave the tree as HEAD (revert your files).

## Note (2026-11-30 06:00): the gate is pinned now (GATE-PIN-1, dd22ba1ff8)
`npm run check:backend` replays a fixed input tape over sim seconds 10–120 of round 6 (21 ships in window, three quiet
runs: cbP50 21.6–22.2 ms, fps 27.1–28.3). A capture outside the ship band is NOT_SCORED (exit 2). Judge your change
by cbP50 on this pinned capture; the first run after a fresh checkout regenerates the tape (several minutes).

## Third attempt (2026-11-30 06:00, devin3): correct-looking, not scored, reverted
Dormancy approach (no reparenting): a chunk is live only when `visibleIndices.size > 0`; zero-live chunks invisible,
non-shadow-casting, no local matrix recompute. render-package-pilots, the instance-pool tests and check:sim passed; frames
looked right. All three gate captures were NOT_SCORED (other load 26–31 % — four agents were running). Its receipt and
transcript: `.devshots/fleet/runs/BIND-3.devin3.2026-11-30T10-32-46//`; the earlier similar patch: `.devshots/fleet/runs/BIND-3.devin3.2026-11-30T05-06-44/BIND-3.unlanded.patch`.
**Run this packet alone on the machine** (the lead queues it when no other lane runs). Before reverting for any reason,
save `git diff -- <your files>` to the run folder as BIND-3.patch.
