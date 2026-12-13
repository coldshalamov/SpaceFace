# The flight HUD is Field Hardware: no cockpit dashboard, ratchet progress

**Player gets.** An arcade HUD: no m/s dial or percentage bars, warnings and rope load where the eye is, progress as a toothed ratchet.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

Field Hardware is a separate change to that same HUD owner. The live instruments are `ui/orrery/hudAdapter.js:498–530`, `flightCluster.js:460–514` and `speedDial.js:339–342`. Remove the dial and ring there, re-seat the heavy-stop cue (`ui/hud.js:2482–2483`) and retain boost/drive readiness, shield/armor/hull warnings, gun lock and rope load. Show ratchet progress from the real progression owner (`systems/lineProgression.js:117,169`, `data/lineProgression.js:227` for Line Class). Avoid cosmetic edits to the unused velocity rail or removing weapon heat along with rope heat.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-field-hardware-hud; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 2 · seat Opus

**Files:** src/ui/orrery/hudAdapter.js, src/ui/orrery/flightCluster.js, src/ui/orrery/speedDial.js (plus the live callers the design call names; list every file you touch in your report)
