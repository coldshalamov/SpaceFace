# AST-W2-system-table · BUILD: one declaration for every simulation system; delete the dead registry

Budget: 120 minutes
Changes: src/sim/schedule.js and the runtime bindings it generates; migrate the 37 tests and 6 scripts off src/core/registry.js; delete it
Number: zero importers of src/core/registry.js; both lanes' system order derived from schedule.js; every behaviour-lock replay matches

You are GPT-6.3 Astra, building the design call you wrote yourself in AST-R6 (the brief quotes it). Brief, in full:
plans/first-hour/briefs/fh2-x-system-table.md. This is a pure structure change: the game must play bit-identically, so every replay
in behaviour-lock must match unchanged (a moved replay is a bug in this change; stop at 10 minutes of hash forensics and report).

Rules: root AGENTS.md. Tests via node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=2 <files>.
Sim checks via node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim:quick
and behaviour-lock check --dir=.devshots/lock/w2-system-table. Many files carry old uncommitted edits: git status --porcelain -- <f>
before editing; if modified, bash scripts/fleet/own-commit.sh begin <f> then own-commit.sh commit. Commit by path with tag
[fh2:x-system-table] and Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>. No game boots.

**Files:** src/sim/schedule.js, src/runtime/nodeSystemFactoryTable.js, src/runtime/authoritativeSystemManifest.js, src/runtime/presentationRegistry.js, src/runtime/createAuthoritativeRuntime.js, src/core/registry.js, test/, scripts/check-massline2.mjs, scripts/check-sg06-live-registry.mjs
