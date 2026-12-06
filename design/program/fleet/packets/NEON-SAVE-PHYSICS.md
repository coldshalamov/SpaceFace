# NEON-SAVE-PHYSICS — the design call for an autosave that never stalls a frame

Seat: Gemini Neon, the lead's architecture peer. You and the lead are the only agents who decide architecture.

Changes: the plan gains a buildable design for `audio-save.save-physics-slice`. Every in-flight autosave stops blocking for 44-79 ms in the physics reader.
Number: autosave worst blocking slice: 44-79 ms warm (100-147 ms cold before the boot warm) → design target ≤ 4 ms.
Budget: 45 minutes.

## What is measured (2026-12-06, lead's builder)
- A real `createSimulation` world with real physics and save systems (121 bodies, memory localStorage, fake save worker running `handleSaveWorkerRequest`).
- The first autosave after boot has a worst single slice of 100-147 ms with no warm and 44-82 ms with a warm.
- Every worst slice is the `physics` reader inside the `capture` phase. The next reader (`entities`) is 1.4-3.7 ms; everything else is ≤ 1 ms.
- The physics reader exports AND re-adopts the live Rapier world (save-time canonicalization). Commit bec56074d5 fixed a replay hash flip caused by when that runs.
- Owner ruling R27 (`design/overhaul/00_RULINGS.md` ~395-401): no gameplay hitch is ever traded for anything. So a 40-80 ms autosave stall in flight is a bug.

## Read
- `src/save/saveSystem.js`: `_saveCapturePlan`, the physics reader, `_captureAutosaveSlice`, `warmPhysicsCapture` (new, ed55c947b7d), and the canonicalize option (~1107, ~1235).
- The physics owner's serialize/restore: find `serialize`, `takeSnapshot` and `canonicalize` under `src/core/physics*.js` and `src/core/sg02*` with `git grep -n`.
- `.devshots/codex/deep-review/design/INVARIANTS.md` v2.2: I26 (saves), I1/I5 (worker), I2 (clock), I14 (presented state), and section 6 SAVE jobs.
- `.devshots/codex/deep-review/plan/jobs-v2.json` (or `jobs-merged.json` if v2 is not written yet): the SAVE-lane jobs (`audio-save.save-*`, F1-SAVE-L1/L2).

## Answer, briefly
1. **What costs the 44-79 ms.** Name it at function level: the Rapier snapshot, the re-adopt, the canonical ordering, or JSON or typed-array work, with file:line. Say what part is O(bodies) and what is fixed cost.
2. **The design.** What a current A-list game does here, sized for this engine, and the one structure to build. Candidates:
   - save physics from the game's own body records (pose, velocity, sleep) and rebuild Rapier on load, so no Rapier snapshot is taken in flight;
   - an incremental copy-on-write capture across frames;
   - a snapshot taken in the worker between steps, off the frame.
   Pick one. Say how determinism is kept: replays and check:sim must stay exact, and a loaded save must replay the same. Say what the canonicalization becomes.
3. **Saves keep loading.** The migration, if the saved shape changes.
4. **Files and steps** for one builder, about 3 hours, with the acceptance: the autosave worst slice ≤ 4 ms in the same 121-body harness; check:sim exact; every replay exact or re-recorded with a stated reason.

## Output
`.devshots/codex/deep-review/design/neon-save-physics.md`, under 8 KB. Then write the RECEIPT.

## Rules
Read only. Edit no file except your output. No game boots, browsers or captures.
