# The rope fails one physical way, read from one tension envelope

**Player gets.** Heavy loads stay towable (ruling R12); only extreme endpoints can break, and the player feels the warning before it goes. Rope-only heat, energy and integrity meters are gone.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

Ruling R12 (`design/overhaul/00_RULINGS.md:154–168`) keeps heavy loads towable. Ordinary overload pays out or slips. `combat/attachments.js:346–362,1546–1551` explicitly opts only extreme endpoints into automatic Massline failure. Do not turn ordinary heavy towing into a snap. Put the actual peak-load decision and near-break cue on one tension envelope, honoring manual-only endpoints, fitted spool, Line Class, brace reaction, grace and the warning window. Route the controller cut and independent fallback at 1115–1143,1222–1263 through one break owner. Preserve distinct manual release, throw, enemy cut, socket loss, transfer and cleanup reasons. A break must never award a throw.

`core/constraints/masslineController.js:93–119,146–177,244–259` gates reeling on heat/integrity, reports energy cost and can break from impulse, yank, fatigue or integrity. Removing bars alone changes none of that. Remove the rope-only resources at their producers, definitions, persisted runtime and consumers. Preserve Monofilament's explicit cut cost or replace it with an authored head rule (`systems/tetherGameplay.js:2166,2273,4706–4725`). Accept old attached-line saves and old break vocabulary (`ui/line/model.js:280–281`). Cloak energy and gun heat at `ui/masslineHud.js:2288` and `ui/orrery/hudAdapter.js:510–524` belong to different mechanics. Settle this contract before card effects, HUD and socket transfer.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-rope-one-envelope; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/core/constraints/masslineController.js, src/combat/attachments.js, src/systems/tetherGameplay.js, src/ui/masslineHud.js (plus the live callers the design call names; list every file you touch in your report)
