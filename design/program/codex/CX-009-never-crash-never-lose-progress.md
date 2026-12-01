# CX-009: Never crash, never lose progress. Every failure recovers in place

Chunk: A/M · Wave 2 · Owners: saves (`src/systems/save*`), the boot path, the sim worker supervisor, and SAVE-SAFETY-1's
receipt (2026-12-01: every save loads, the Retry path is safe)

## Build
1. **Worker crash recovery:** if the sim worker throws or dies, the main thread snapshots the last good state,
   restarts the worker from that snapshot within 2 s, and shows a single line (`Recovering…`, copy fixed). No page
   reload, no lost run.
2. **WebGL context loss:** handle `webglcontextlost` and `webglcontextrestored`. Rebuild GPU resources from residency
   records. The game pauses with a line (`Graphics restarted`) and resumes.
3. **Saves:**
   - write atomically (temp key plus swap in local storage or IndexedDB, a temp file plus rename in Electron);
   - keep the last 3 autosaves;
   - a corrupt save falls back to the previous one with a note;
   - every migration is tested from every historical shape (fixtures in `test/fixtures/saves/`).
4. **Focus and pause safety** (F2 list): losing focus pauses Adventure and keeps Swarm's timer frozen. Alt-tab never
   loses input state (no stuck keys: clear held keys on blur).
5. **An error budget:** 0 unhandled promise rejections and 0 console errors on the show route (CX-006 step).

## Targets
| Target | Measure |
|---|---|
| Kill the worker mid-round: the game recovers in ≤ 2 s and the run continues with ≤ 1 s of state lost | a test |
| Force context loss (`WEBGL_lose_context`): recovery in ≤ 3 s with no missing textures | the probe |
| Every historical save shape loads | the migration fixtures test |
| 0 stuck keys after 50 random alt-tabs | the bot test |

## Don'ts
- Never reset the player's progress to recover. Never show a stack trace to a player.
