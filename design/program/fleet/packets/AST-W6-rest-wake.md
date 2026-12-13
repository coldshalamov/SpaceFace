# AST-W6-rest-wake · BUILD: resting bodies cost less per tick and wake exactly when touched

Budget: 150 minutes
Changes: src/core/sg02DynamicBodyOwner.js (the input and output passes walk awake and changed rows only; one wake contract for every disturbance) and the live callers the design call names
Number: on a calm Swarm and Adventure scene, the dynamic-body owner's input+output pass time falls by at least half (node scripts/bench-sim-fight.mjs --profile, or a focused bench on the owner's passes), with every replay deterministic run to run

You are GPT-6.3 Astra, building the design call you wrote yourself in AST-R6. Brief, in full:
plans/first-hour/briefs/fh2-x-rest-wake.md (line numbers there are from e8dca149a56: re-read before editing).

The player problem, plainly: the game's frame budget goes to bodies that are not moving. Settled rocks, wreck slabs and
crates are re-read and re-written every tick. A released game spends nothing on a pile at rest and wakes it the instant
anything touches it. Nothing a player sees should change, except that settled debris stays exactly where it settled until
something disturbs it.

Since R6 these landed in your file: the Foundry billet now drops from crane clearance to the ship plane when a line takes
it, and every large carried floor body rides just clear of the deck (5646f347901, _captureFloorExpected); the crane's jaw
release and the billet strike. A tidy builder is in src/systems/survivalArena.js and src/data/hazardTotems.js right now;
leave those alone. Codex (you, W5) is moving enemy brains in src/ai/ and the boss systems: no overlap expected.

This change may move replays (sleep and wake timing can shift contact order). Record a private baseline at your starting
commit (behaviour-lock record --dir=.devshots/lock/w6-rest-wake), then report every replay that moves with its hashes and
one line on why. A port is judged "plays the same": deterministic run to run, nothing crashes, event and population
digests close. Never edit design/program/engine/replays/*.expected.json; the director re-records. At most 10 minutes of
hash forensics on any one replay.

Rules: root AGENTS.md. Tests via node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=2 <files>.
Sim checks via node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim:quick
and behaviour-lock check --dir=.devshots/lock/w6-rest-wake. Many files carry uncommitted edits by others: git status --porcelain -- <f>
before editing; if modified, bash scripts/fleet/own-commit.sh begin <f> before your first edit and own-commit.sh commit "<msg>" <f>.
Commit by path with tag [fh2:x-rest-wake] and Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>. No game boots. Saves must
keep loading: a sleeping body still owns its capacity, socket, lifetime and save state.

**Files:** src/core/sg02DynamicBodyOwner.js, src/core/physics.js, src/systems/swarmArena.js, src/combat/attachments.js, src/systems/tetherGameplay.js, src/systems/fields.js, test/, scripts/

Write your receipt with: what the player now sees or feels, the before/after pass times, files changed, checks run and their
output, moved replays with hashes, decisions you made, what you could not verify, what is left, and a "Wonky" list.
