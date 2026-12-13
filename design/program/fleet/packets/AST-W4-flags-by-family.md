# AST-W4-flags-by-family · BUILD: the all-true feature flag layer folds into real behaviour, family by family

Budget: 150 minutes
Changes: src/runtime/runtimeProfiles.js, src/data/featureFlags.js and every live reader of the 32 always-on flags, family by family; delete each alias and off-case as its callers move; no all-true shim remains
Number: zero reads of an always-true flag on the ordinary route; featureFlags.js and runtimeProfiles.js carry only real choices (or are deleted); every behaviour-lock replay matches

You are GPT-6.3 Astra, building the design call you wrote yourself in AST-R6. Brief, in full:
plans/first-hour/briefs/fh2-x-flags-by-family.md (the design call is restored there; line numbers are from e8dca149a56:
re-read before editing). This is a pure structure change: the game must play the same, so every replay in behaviour-lock
must match your own clean baseline at the same base (the shared goldens are stale: record a private baseline first, as you
did for system-table). A moved replay is a bug in this change; stop at 10 minutes of hash forensics and report.

Since R6 these landed and changed the files you will open: the rope now fails one way (c249e9578a7, fdd75c6ddc6: attachments.js,
tetherGameplay.js, masslineController.js), the entity-index reader moved to src/core/entityIndexRead.js (e58b0c0045e), the system
table (your W2) and crowd draw (your W3). A Foundry billet builder is in src/systems/survivalArena.js and src/testing/bots/pilotBot.js
right now: leave those two files alone; if a flag read lives there, report it.

Rules: root AGENTS.md. Tests via node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=2 <files>.
Sim checks via node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim:quick
and behaviour-lock check --dir=.devshots/lock/w4-flags. Many files carry uncommitted edits by others: git status --porcelain -- <f>
before editing; if modified, bash scripts/fleet/own-commit.sh begin <f> before your first edit and own-commit.sh commit "<msg>" <f>.
Commit by path, one family per commit, with tag [fh2:x-flags-by-family] and Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>.
Regenerate src/ui/gameGraphModules.js / gameGraphWaves.js with node scripts/gen-game-graph-waves.mjs only if your import changes
need it, and commit only the regenerated output. No game boots.

**Files:** src/runtime/runtimeProfiles.js, src/data/featureFlags.js, src/runtime/createAuthoritativeRuntime.js, src/runtime/presentationRegistry.js, src/core/sg02DynamicBodyOwner.js, src/combat/attachments.js, src/systems/tetherGameplay.js, src/systems/aiPorts.js, src/systems/collisionConsequences.js, src/systems/mining.js, src/systems/traffic.js, src/ui/masslineHud.js, src/ui/orrery/hudAdapter.js, test/, scripts/
