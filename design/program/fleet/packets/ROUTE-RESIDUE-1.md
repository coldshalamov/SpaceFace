# ROUTE-RESIDUE-1 — remove what the deleted worker-picture route left behind

Seat: DeepSeek (dsx) or Devin. Files: src/core/simLaneMain.js, src/systems/input.js, src/ui/loadingPresenter.js,
the four probes named below, package.json (one dependency line), and tests that set the dead flags. src/render/renderer.js
and src/render/partsLibrary.js: small Edit-tool hunks only (other workers edit other regions of both).

## Why
Commit 97bb703910 deleted the off-screen "worker picture" render route (~17,570 lines): the game has one render route.
Readers of flags that nothing sets any more are dead branches agents keep maintaining. Remove them so the code says
what the game does.

## Do
1. Flags nothing sets now: `workerPicture`, `workerOpening`, `workerPictureRecovering`, `windowGpuParked` (and any
   `state.render.*` field only the deleted route wrote — grep `git show 97bb703910` for what it deleted). For each
   reader in src/render/renderer.js, src/render/partsLibrary.js, src/core/simLaneMain.js, src/systems/input.js,
   src/ui/loadingPresenter.js: the flag is always false/undefined now — keep the false branch, delete the other.
   Tests that set those flags by hand (startup-loading-presentation, renderer-owner-lifetime, sim-lane-reply-steps,
   massline-input-grammar, and any others `grep -rln` finds) get rewritten to the one route, saying so in the message.
2. Probes that still carry unreachable worker-route branches and now throw on the removed flags:
   scripts/probe-adaptive-combat-pace.mjs, scripts/probe-continue-browser.mjs, scripts/probe-runtime-continue-electron.mjs,
   scripts/check-live-combat-picture-source.mjs — delete the branches (or the whole script if nothing else remains;
   remove its package.json script line too).
3. `es-module-lexer` in package.json is unused now — remove the dependency line if `grep -rn es-module-lexer src scripts`
   finds nothing (do not run npm install; do not touch package-lock beyond what removing one line requires — if the
   lock file must change, leave the dependency and say so).
4. Do NOT touch the sim-side packet source (`openCombatPictureSource` in src/core/wholeSimBrowserWorker.js) — the
   lead decides that one.

## Check
- `node --check` every changed file; focused tests `node --test --test-reporter=dot <changed and flag-setting tests>`.
- `npm run check:sim` prints 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc.
- One boot: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6
  --max-min=2 --out=.devshots/perf/route-residue-after` — summary `errors: 0`, reaches round 6.
Receipt: each flag and the branches removed (file:line), lines deleted, test results, boot result.

## Restart after the host crash (2026-11-29 ~20:00)
A first attempt was killed by a host crash before it committed or wrote a receipt. Its unfinished edits are saved
as `.devshots/fleet/crash-2026-11-29/ROUTE-RESIDUE-1.partial.patch` (apply with `git apply <patch>`; it applies cleanly to the tree at
the time of writing). Read it first: keep what is right, finish it, verify it, or drop it with a reason in your
receipt. Do not assume it was tested — it was not.
Careful: `render.workerPictureRecovering` is still SET by src/core/wholeSimBrowserWorker.js (~line 2628, the sim
worker's own state while it recovers a Continue) — establish who reads that copy before calling the flag dead; only
flags nothing in the shipped game sets may be removed.
