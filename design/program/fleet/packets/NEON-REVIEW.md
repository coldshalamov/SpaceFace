# NEON-REVIEW — adversarial read-only review of uncommitted work

Read plans/first-hour/foundation/HANDOFF-2026-12-16.md. Nothing is sacred: first ask whether each change is the right idea
and architecture, then look for bugs a player would meet. Review with git diff HEAD, in this order:
1. LIFE-7 (src/core/wholeSimBrowserWorker.js, src/core/simLaneMain.js, src/runtime/committedCombatFrame.js, src/main.js):
   prove ships, bolts and the rope still draw on hosts with no shared memory.
2. Phone restore and title warming (src/save/saveSystem.js, src/runtime/laneSimulationService.js, src/render/load/warmPaths.js).
3. Desktop audio (receipt .devshots/fleet/runs/DESK-AUDIO.*/RECEIPT.md).
4. World scenes (src/systems/plants, src/systems/foundryHallRuntime.js).
For each: safe to commit, needs a fix (say exactly what), or should be thrown away (say why).

Changes: none (receipt only)
Number: a verdict for each of the four
Budget: 45 minutes
Rules: READ ONLY. No tests, builds, boots. git grep only, one command at a time.
