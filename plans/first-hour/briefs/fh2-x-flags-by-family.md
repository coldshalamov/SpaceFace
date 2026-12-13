# The all-true feature flag layer folds into real behaviour, family by family

**Player gets.** Nothing the player meets changes; 32 always-on switches and their 146 reads stop hiding the real code path.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

Fold the selected behavior at its real call sites, preserving equipment, unlock, mode and policy checks. `runtime/runtimeProfiles.js:7–63` contains 32 true defaults, but `data/featureFlags.js:7–29,33–65` also accepts explicit overrides and snapshots. Move `runtime/createAuthoritativeRuntime.js:94–106` and `runtime/presentationRegistry.js:58` together. Preserve old profile input normalization and deal with direct field/planet readers, tests and tools. A dynamic head lookup at `combat/attachments.js:258` cannot be made into “all heads equipped”. I found over 300 test importers. Do it by family before dependent writers, removing each alias and obsolete off-case as its callers move. No permanent all-true shim.

Family order (director): fold the families that rope, rest, AI, destruction and HUD read first (sg02DynamicBodyOwner, attachments, tetherGameplay, aiPorts, collisionConsequences, mining, traffic, masslineHud, hudAdapter), so those files are free of flag calls before their own jobs open them.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-flags-by-family; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Astra

**Files:** src/runtime/runtimeProfiles.js, src/data/featureFlags.js (plus the live callers the design call names; list every file you touch in your report)
