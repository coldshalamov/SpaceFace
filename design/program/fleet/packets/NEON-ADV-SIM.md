# NEON-ADV-SIM — what gets the Adventure world step from 26 ms to 8 ms

Seat: Gemini Neon, the lead's architecture peer. You and the lead are the only agents who decide architecture.

Changes: the plan's new P2 job `engine.adventure-sim-budget` gets its build order. The opening Adventure flight stops running the world below real time.
Number: Adventure sim step mean 26.2 ms → target ≤ 8 ms (p95 40.8 → ≤ 12 ms) on the lead machine.
Budget: 45 minutes.

## What is measured (2026-12-06, lead machine, Intel Core Ultra 7 155U, other agents running)
`node scripts/bench-sim-fight.mjs --scene=adventure --profile`:
- step mean 26.18 ms, p50 24.55, p95 40.78, p99 57.05, max 124.7; over 16.7 ms on 3350 of 3600 steps; 195 entities, 33 ships;
- tacticalAI 5.89 ms:
  - think 2.96;
  - classify 1.60;
  - stack.sensorBatch 1.42;
  - stack.decisionsAndManeuvers 0.86;
  - apply 0.66;
- physics 4.93 ms:
  - authority 4.06;
  - worldStep 2.85;
  - sync 0.89;
  - post 0.65 (sweepProjectiles 0.55);
- flight 1.25 ms (sg02.worldStep 1.25);
- plants 1.19, world 0.74, weapons 0.54, core.lifetimeSweep 0.46;
- 114 more top-level rows: 3.99 ms.

The headless play-route Adventure door has run at 0.44-0.59× real time on every boot since 12-03. On the T4 the opening flight runs about 30 fps.

## Read
- `design/program/engine/TARGET.md` (the target engine: crowd core, instance layer, one render table).
- `.devshots/codex/deep-review/design/INVARIANTS.md` v2.2: I9 (crowd core), I17 (budgets), I29 (AI motor).
- `.devshots/codex/deep-review/plan/jobs-v2.json` (or `jobs-merged.json`): every engine and gameplay AI or physics job that is first hour (F9-*, F2-*, F8-*, engine.*).
- The systems in the profile: `src/ai/tacticalAI*.js` and the stack, `src/core/physics*.js` and authority, `src/core/sg02*`, `src/systems/plants*`.

## Answer, briefly
1. **Per-ship cost.** About 0.18 ms of tacticalAI per ship per step for 33 ships. Which parts are O(n²) or per-ship scans that a shared query or a cadence (think at 10-20 Hz, steer at 60) removes? Use file:line.
2. **Physics authority at 4 ms.** What it does each step that a professional engine does not: per-body JS work around Rapier, sync copies, re-reads.
3. **The 114 small systems at 4 ms.** Is this fixed per-system overhead (each walks every entity) that a single shared entity query or the crowd core removes?
4. **The build order.** Which existing plan jobs, in what order, reach ≤ 8 ms, each with its expected saving. What is missing from the plan: name the new job with files and acceptance. Mark which are first hour.
5. **What not to do.** Anything in the plan that trims rather than replaces structure.

## Output
`.devshots/codex/deep-review/design/neon-adv-sim.md`, under 10 KB. Then write the RECEIPT.

## Rules
Read only. Edit no file except your output. No game boots, browsers or captures. You may run `node scripts/bench-sim-fight.mjs --scene=adventure --profile` once if you need a number, nothing else.
