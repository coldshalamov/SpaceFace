# The fire totem becomes an induction crucible

**Player gets.** The Foundry heat hazard reads as industrial neon machinery, never a flame brazier (ruling 00_RULINGS.md:475).

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

**Separate the induction crucible.** Ruling 475 reaches the moving wake too. Keep hazard ID, burning gameplay, timing and footprint. Replace the label, scan name, model, flame fan, wake tongues and prewarm geometry with a caged induction coil and neon discharge using the shared material family. Owners are `data/hazardTotems.js:119–134`, `render/visualOverrides.js:1237–1250`, `render/vfx/hazardFireVfx.js:22–37,123–168,187–195,244` and `test/hazard-totem-packages.test.mjs:23`. Keep wake points from `systems/hazardTotems.js:545–548`. A renamed GLB alone still burns like a torch.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-induction-crucible; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 2 · seat Opus

**Files:** src/data/hazardTotems.js, src/render/visualOverrides.js, src/render/vfx/hazardFireVfx.js, test/hazard-totem-packages.test.mjs (plus the live callers the design call names; list every file you touch in your report)
