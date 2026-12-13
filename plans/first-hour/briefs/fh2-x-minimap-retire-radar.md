# The minimap carries every contact and the radar module is gone

**Player gets.** One minimap (with touch, accessible announcements and course hits) replaces the navy radar ring.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

`ui/hud.js:2432–2457,5121,7723,7804` owns creation, refresh, invalidation and disposal. Radar already mounts the minimap at 1845 but explicitly excludes touch at 1890–1901. Move the contact census, range, course hits, accessible announcements, touch input and marker projection into the survivor (`ui/radar.js:802–878,1966,2534–2603`, `ui/chart/chartMinimap.js:721`). Keep `ui/line/model.js:8`'s reach calculation. Replace the mount once, then remove the circular painter and radar module.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-minimap-retire-radar; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/ui/hud.js, src/ui/radar.js, src/ui/chart/chartMinimap.js, src/ui/line/model.js (plus the live callers the design call names; list every file you touch in your report)
