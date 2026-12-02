# POLISH-2 — the small visible leftovers ZCode's second frame review found

Seat: ZCode (GLM 5.3 Flash, max effort, with vision). Frontend: `docs/UI_VISUAL_ITERATION.md`.
1. Shoot the real screen: `node scripts/ui-bench.mjs --shot=<id>`. No game boot, no lock.
2. OPEN the PNG and fix what you see.
3. `--walk` what you change.

You may run out of usage mid-task; your CLI waits for the reset and continues. Commit each fix as soon as it works and
append to the receipt after each one, so nothing is lost.

## The leftovers
From `.devshots/director/marathon/FRAME-QA-2.REPORT.md`, new rows 3–6. Reproduce each one on the current tree first.
1. **Loading bar vs completed count, on both doors.** The bar reads 78–90 % while the line already says "Uploading the
   textures — 11 of 11". UI-DECLUTTER-1 tried (`f3ff7d4ef2`, `4c8dede1ca`) but captures after it still show it.
   - A finished count and the bar must agree: the bar fills its share, or the line names the next step.
   - Shots: `loading`, `loading-swarm`, `loading-adventure`; the owner of the line is `src/ui/loadingPresenter.js`.
   - That file is also being edited tonight by HITCH-HUNT-3 (launch press / lift moment). Touch only the progress/label
     logic; read its commits first.
2. **The jobs-board risk gauge prints "ROUTINE" twice:** once as the current value above the scale and again as the
   first tick label. Shot: `station-contracts` (or the station tab shots).
3. **Green plus/cross pad markers float detached beside Helios Station on approach.** VISUAL-DEFECTS-1 fixed the docked
   state (`src/render/dockingCradle.js`); the approach state still shows two clusters over empty space (frame
   `.devshots/fleet/runs/ADV-SMOOTH-1.deepseek.2026-12-01T02-51-52/after-jump/frames/007-t0039.png`). Seat them on the
   pad or fade them until the berth is in range.
4. **The docked beat shows no player ship at the berth,** just a light orb with a yellow ring (frames 009/010 in the same
   folder). Find out whether the ship is hidden under the berth roof (fine, if a roof is visible) or genuinely not drawn
   while docked (a defect: show it seated).

## Rules
- Shared checkout. Commit by exact paths; never stash, reset, amend or rebase.
- Do not touch `src/render/renderer.js`, sim, physics or the Swarm launch path; SWARM-LAUNCH-1 (Neon) is fixing a
  launch break there.
- Receipt: `.devshots/director/marathon/POLISH-2.RECEIPT.md`, one row per item: fixed / already fixed / not a defect,
  with before/after shots.
- Never write the word "demo".


## Continuation (2026-12-01T09:41:45.772Z)
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read `git log --oneline -15` and `git diff` for its committed and uncommitted work, keep what is correct, and finish the packet.
