# Test labs and balance simulators leave the game code

**Player gets.** Shipped code stops carrying tooling; the renderer stops importing labs.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

2. **Labs.** Move tooling-only balance and recipe simulations with their callers (`scripts/check-m3-career-cohorts.mjs:24`, `scripts/check-crucible-content.mjs:37`, `scripts/lib/bench/runHash.mjs:4`). Keep or isolate the actual runtime hooks at `core/renderUpdatePhase.js:11,204`, `render/renderer.js:27`, `core/simLaneCommands.js:241`. Move `data/causalFoundry/presentation.js:9` with the lab if tool-only. Update `scripts/engine/behaviour-lock.mjs:98–99,269` before moving bots. Moving directories alone buys no retail performance.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-labs-out; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 2 · seat Opus

**Files:** scripts/check-m3-career-cohorts.mjs, scripts/check-crucible-content.mjs, scripts/lib/bench/runHash.mjs, src/core/renderUpdatePhase.js, src/core/simLaneCommands.js, src/data/causalFoundry/presentation.js (plus the live callers the design call names; list every file you touch in your report)
