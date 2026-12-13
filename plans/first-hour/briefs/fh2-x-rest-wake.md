# Resting bodies cost less per tick and wake exactly when touched

**Player gets.** Physics work drops on calm scenes; nothing visible changes except that settled debris stays put until something touches it.

**Design call** (director, 12-13, from Codex Astra's adversarial check AST-R6 of the wave-2 plan; line numbers are at e8dca149a56 — re-read before editing):

The premise that bodies never settle is false. `core/sg02DynamicBodyOwner.js:130–156,2621–2695,3655–3656,3763–3766` admits native island sleep, gates moving fracture pieces on rim speed, excludes held bodies, skips kinematic reads and restores sleepers. `systems/swarmArena.js:1599–1612` even settles loose rocks and wrecks at wave start, except carried throws, through the native mass and impulse path at 1758–1786. That boundary action is distinct from natural rest.

Keep that owner. Address repeated row work in the input and output passes (2075–2087, 2413–2491) with awake and changed membership. Wake on contacts, field/command impulses, tether, crane release, shape and occupant changes before the affected solve. Preserve queryable colliders, floor gravity, drift, spin, CCD and protected throws. A sleeping piece still owns capacity, a socket, lifetime and save state. Cut “cost nothing”, arbitrary drag and a second sleep timer. Only the wake/reuse contract precedes physical fracture integration. Art and reservation design can start independently.

**Rules.** Root AGENTS.md (shared checkout, machine safety: tests via own-tree, sim via game-lock + own-tree with check:sim:quick and behaviour-lock --dir=.devshots/lock/x-rest-wake; own-commit begin/commit for any file already modified before you start). Replay-moving changes: report moved replays, never re-record; the director publishes one baseline at a time. No new plan documents, no off switches, no second path; delete what you replace in the same change.

**Check** focused tests through the live producer · tier 3 · seat Astra

**Files:** src/core/sg02DynamicBodyOwner.js (plus the live callers the design call names; list every file you touch in your report)
