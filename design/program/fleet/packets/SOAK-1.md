# SOAK-1 — run after run at a live event: no leak, no stall, no stale state (plan 25 D8, C4, H)

Seat: Devin SWE-2.1 Max (devin3). Files: whatever owns a leak/stall you find (run teardown, title attract handoff
src/render/titleAttractStage.js, Foundry hall reuse/dispose, the swarm "Again" path in src/ui/screens/crucible.js,
Adventure teardown), plus a soak script under scripts/ and tests. Small Edit-tool hunks only in src/render/renderer.js.

## Why
The owner plays the game live in front of developers tomorrow evening, and people will take turns: die, Again, die,
Menu, try Adventure, back to Swarm. Today landed a 5x enclosed Foundry, a live title attract that hands its warm hall to
the first Swarm launch (TITLE-ATTRACT-1), a new clock, new death/hit effects and more. Nobody has run the loop end to end.

## Do
1. A soak script through the lock (keep each lock turn ≤ ~10 min; split into parts if needed): boot → title (attract
   playing 20 s) → Swarm → play ~60 s → die (or force Run Over) → Again → repeat ×5 → Menu → Adventure New Game → fly
   60 s → Menu → Swarm again. At each step record: private memory of all game processes, JS heap, entity count,
   renderer programs/geometries/textures counts, Again→control seconds, frame p95 and long frames in the first 10 s
   after each veil, console errors.
2. Fix what grows or stalls: memory or object counts that climb run over run, Again→control that grows, a stall after
   a veil, stale HUD/state from the previous run, the attract hall not disposed or adopted twice, audio voices piling up.
3. Target (plan 25 C4): Again → control ≤ 5 s and stable across 5 runs; memory flat within ~5 % after the second run.

## Check (all required)
- The soak table before/after in the receipt (per step), and the leaks fixed with their cause.
- Focused tests for each fix. `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths.
