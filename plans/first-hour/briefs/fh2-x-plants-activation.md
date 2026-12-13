# Plants that only matter in one sector stop running everywhere

**Player gets.** The world reactions keep working while those whose work is sector-bound stop updating elsewhere.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

5. **Plants.** Reject mandatory sector arrays. Count only actual update owners. `systems/plants/plantsRuntime.js:647–677,814–820,841–882` selects update owners by door, then sector and staggered flight phase. `twoRopes.js:84–88` has a pure sector return and is a good candidate. `anselsDish.js:315–320` removes its props when leaving, and `afterHoursCoach.js:107–122` expires state before flight checks. Preserve global/event-only plants and move explicit exit cleanup into the existing transition owner before narrowing those updates. Keep seeds, elapsed time, reset listeners and ordering. No fake all-sector lists.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-plants-activation; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/systems/plants/plantsRuntime.js, src/systems/plants/twoRopes.js, src/systems/plants/anselsDish.js, src/systems/plants/afterHoursCoach.js (plus the live callers the design call names; list every file you touch in your report)
