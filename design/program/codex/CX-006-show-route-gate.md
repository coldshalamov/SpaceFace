# CX-006: The show-route gate. One command proves the first hour still works

Chunk: M (machinery) · Wave 1 · Parallel-safe with everything · Conflicts: none (new files only)

## Why
More than 20 agents edit one checkout. On 2026-12-01 the lead could not tell whether master was healthy without three
hand-run checks and a person looking at frames. Every later plan needs one command that answers "did I break what a
player meets first?" quickly, headless where possible.

## Build
Create `scripts/gate-show-route.mjs`, plus `npm run gate:show`. It runs, in order, and stops at the first red:
1. `npm run check:sim`. The sha256 must match `test/47a.telemetry.save-v27.expected.json`.
2. `npm run check:src-syntax` and `npm run check:src-imports`.
3. **The headless Swarm bot (CX-007),** rounds 1-5 on seed 73311:
   - all five rounds clear;
   - the round-5 boss (Iron Maw) engages within 15 s of spawning and dies;
   - no round lasts over 180 s;
   - no "stuck" state (no enemy alive and unreachable for over 20 s).
4. **The headless Adventure bot (CX-007):** undock → beacon → Helios dock → accept the first job → undock → first-haul
   ambush cleared → payout. Every objective must advance within 180 s of the last.
5. Through the game lock, one real boot with `scripts/check-game-playable.mjs` (23 cells, all must pass) and
   `--web-root` if given. FROZEN-ROOT-1 added that flag. If it is missing, add it.
6. **UI bench sweep:** every bench id listed in `design/program/codex/gate-shots.txt` (create it with the show-route
   screens: `title`, `mainMenu`, `new-game`, `flight`, `crucibleHud`, `pause`, `settings`, `game-over`,
   `pilot-tree-swarm`, `station-dock`, `station-hub`, `mobile-flight`) must report "no tangled, buried, cut-off or
   offscreen type, no empty boxes, controls reachable".

Output `.devshots/gate/<timestamp>/summary.md`: one line per step with PASS/FAIL, the timing, and the first failure
verbatim. Exit 0 only when every step passes.

## Targets
| Target | Measure |
|---|---|
| Steps 1-4 and 6 (no game boot) finish in ≤ 6 min on the owner's laptop | `time npm run gate:show -- --no-boot` |
| The full gate, step 5 included, ≤ 15 min | `time npm run gate:show` |
| A deliberately broken Swarm round (spawn table emptied) is caught at step 3 | a test that runs the gate against a fixture |
| A deliberately broken dock (dock range set to 0) is caught at step 4 | the same |

## Done when
The gate exists, is documented in `AGENTS.md` under "Checking your work" (one line), and every later CX plan lists
`npm run gate:show` in its checks.

## Don'ts
- No flaky waits. Bots drive the deterministic sim, not wall-clock timers.
- Never mark a step "skipped" as a pass.
