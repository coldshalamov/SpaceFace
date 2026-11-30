# CONTINUE-HULL-1 — after Continue, the player's ship is drawn

Seat: Devin SWE-2.1 Max (devin3), alone (no other lane runs while you bisect). Files: whatever the cause is in, plus a
test. Commit by exact paths; never push.

## Why
`node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` (New Game → Adventure → fly → Save →
Continue) fails one check on master (90bf393e96, 2026-11-30 01:40): `HULL~LOAD the player's ship is NOT rendering`.
Seen as `{"noRoot":true}` on master, and as `{"noRoot":false,"meshCount":19,"visibleMeshes":19,"inScene":false,
"rootVisible":true}` with POPIN-4 (0d04a12ec9) reverted — so POPIN-4 is not the cause. Everything else passes (BOOT,
LAUNCH, PILOT, HULL, WORLD, CONTROLS, SAVE, CONTINUE, CLEAN, SHADER; ASSETS has 1–2 failed requests — note them).
A player who loads a save sees no ship: this is a release blocker. Nobody ran this check during 2026-11-29's
performance work (its captures use the Swarm round-6 seam), so any of that day's commits could be the cause.

## Do
1. Bisect by reverting candidate commits in the working tree with `git revert --no-commit <sha>`, running the check,
   then undoing it path-by-path (`git reset -q -- <files> && git checkout -- <files> && git revert --quit`). Never a
   tree-wide reset/restore/stash/clean/checkout, never a worktree. Suspects, most likely first: 97bb703910 (worker-picture
   route deletion — it removed the worker-opening branches of New Game and Continue and window-park/resume code),
   b9ca932925 (bind memo), d53b83747c (pop-in finish: pendingDirectRoot handoff, packet ownership), 70a823ac89,
   7a1e5c4199 / bae7769a2d (switch bakes, governor removal), f495222d4f, 090353ce7d. If a revert conflicts, try the
   next; if none alone fixes it, read the Continue path (main.js finalizeLoadedGame → renderer load/opening admission →
   player root bind/attach) and instrument where the player's root is built, bound and added to the scene.
2. Fix the cause in the current code (do not leave a revert unless the whole commit is wrong), add a focused test
   that fails without the fix.
3. Check: the playable check passes HULL~LOAD and everything it passed before; `npm run check:sim` top-level "sha256"
   equals "baselineSha256" (4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc); `npm run
   check:backend` (takes the game lock itself — do not wrap it) still passes or is no worse.
Receipt: the commit that introduced it and why, the fix, check output before/after.
