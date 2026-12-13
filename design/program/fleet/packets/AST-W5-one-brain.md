# AST-W5-one-brain · BUILD: enemy pilots run on one brain, and bosses call their screens again

Budget: 180 minutes
Changes: src/systems/tacticalAI.js, src/systems/aiPorts.js, src/ai/ (core/brain.js, director.js, stack.js, combatDoctrine.js, maneuver.js, tacticalRuntimeSave.js, core/save.js), src/systems/capitalBossEncounters.js, src/systems/aiEncounter.js and the live callers the design call names; the old stack facade and loops are deleted once every reader has moved
Number: every boss replay with a floor (iron_maw, mirrorjaw_foreman, yardmaster, forge_regent) issues ai:encounterPhase inside its current manifest window and iron_maw lands ai:reinforcementScheduled; zero callers of the old stack; old saves load

You are GPT-6.3 Astra, building the design call you wrote yourself in AST-R6. Two briefs, in full, are this job:
plans/first-hour/briefs/fh2-x-one-brain.md (the brain move, in the order it gives) and
plans/first-hour/briefs/fh2-x-boss-director.md (the boss correction, same owner, same change set; its table gives the
first-phase ticks before and after e1d5427edb8). Line numbers there are from e8dca149a56: re-read before editing.

The player problem, plainly: a Swarm boss today takes 1,800+ ticks to make its first move as a commander, and the screen it
calls never flies in. The boss replays iron_maw and forge_regent no longer reach their second act inside their windows, so
they cannot record at all. Bosses that call screens on pressure, early, are the fix; widening replay windows is not.

Since R6 these landed and changed files near yours: the feature flags are gone (your W4: featureFlags.js deleted), the system
table (W2), crowd draw (W3), the rope's one envelope (attachments.js, tetherGameplay.js), the Foundry hall rebuild and billet
(survivalArena.js, foundryArenaPlan.js). A billet builder is in src/core/sg02DynamicBodyOwner.js, src/systems/survivalArena.js,
src/data/foundryArenaPlan.js and the round-12 tape right now: leave those alone, and do not edit src/testing/bots/pilotBot.js
to make floors pass.

This change is meant to move replays. Record a private baseline at your starting commit first
(behaviour-lock record --dir=.devshots/lock/w5-one-brain), then report every replay that moves with its hashes. Never edit
design/program/engine/replays/*.expected.json; the director re-records. A replay that moves which the brain move should not
touch (Adventure traffic, economy) gets its cause named in the receipt in two lines, at most 10 minutes of forensics.

Rules: root AGENTS.md. Tests via node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=2 <files>.
Sim checks via node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim:quick
and behaviour-lock check --dir=.devshots/lock/w5-one-brain. Many files carry uncommitted edits by others: git status --porcelain -- <f>
before editing; if modified, bash scripts/fleet/own-commit.sh begin <f> before your first edit and own-commit.sh commit "<msg>" <f>.
Commit by path, one step of the brief per commit, with tag [fh2:x-one-brain] and Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>.
Regenerate src/ui/gameGraphModules.js / gameGraphWaves.js with node scripts/gen-game-graph-waves.mjs only if your import changes
need it. No game boots. Saves must keep loading: v1/v2 held decisions import through ai/core/save.js with an old-save fixture test.

**Files:** src/systems/tacticalAI.js, src/systems/aiPorts.js, src/ai/core/brain.js, src/ai/director.js, src/ai/stack.js, src/ai/combatDoctrine.js, src/ai/maneuver.js, src/ai/tacticalRuntimeSave.js, src/ai/core/save.js, src/ai/steeringMotor.js, src/ai/core/worldView.js, src/ai/counterplay/, src/systems/capitalBossEncounters.js, src/systems/capitalBossRuntime.js, src/systems/aiEncounter.js, src/systems/spawnBudget.js, src/systems/mothlight.js, src/systems/traffic.js, src/systems/npcJobsRuntime.js, src/data/encounters/capital-boss/, test/, scripts/

Write your receipt with: what the player now sees or feels, files changed, checks run and their output, moved replays with
hashes, decisions you made, what you could not verify, what is left, and a "Wonky" list of anything odd you saw in passing.
