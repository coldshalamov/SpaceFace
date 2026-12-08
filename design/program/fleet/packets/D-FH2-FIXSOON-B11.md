# D-FH2-FIXSOON-B11 — BATCH: the boss's own voice is never swallowed, a thrown rock's tumble still whooshes, the Swarm juice tests read today's cues

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (at most 3 jobs; commit each job the moment its checks pass; at minute 40 start nothing new). Do not push. No game boots.
Checklist row: gate 24g (.devshots/director/gates/gate24g.md): 2403fd33304 fix-soon and nit, 6b93aaf2d98 fix-soons and nit.

Changes: three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix11-boss-voice-rank: the boss-down horn and the champion horn always sound (riskiest, do first)
Files: src/audio/audioSystem.js, test/moment-boss-voice-rank.test.mjs (new)
- 6b93aaf2d98 put 'swarm.bossDown' and 'swarm.bossIntro' in the 'stinger' family of MOMENT_CUE_GATES at rank 3 (audioSystem.js ~2340-2341). momentCueAllowed (~2362) drops a cue when an equal-or-higher rank sounded in the last 0.6 s. momentDetector.js:199 and feel.js:1233 emit 'moment.stinger' (rank 3) on a rated stunt, so a boss finished by a rated throw trick can lose sfx_boss_down and its duck to the generic swell.
- Give 'swarm.bossDown' and 'swarm.bossIntro' rank 4. The boss's own voice must win over the generic swell, while a second boss voice inside 0.6 s is still gated.
- New test: a rated-stunt 'moment.stinger' followed 0.1 s later by 'swarm.bossDown' admits the boss voice; two 'swarm.bossDown' 0.1 s apart admit only the first.
- audioSystem.js often carries other agents' hunks: commit only yours with scripts/fleet/own-commit.sh.
Checks: the new test plus test/audio-audit-1.test.mjs and test/rc-voices-470-4242.test.mjs through own-tree.

## Job 2 — fix11-tumble-whoosh-admit: tumbles the player causes through the rope or a throw still whoosh
Files: src/audio/combatVerbCues.js, test/tumble-whoosh-local.test.mjs
- 2403fd33304 admits the whoosh only when attackerId or victimId is the player (combatVerbCues.js ~552-553). Rope-whip strikes (tumbleStates.js:436 sets attackerId to the swung mass), throw-chain collisions (collisionConsequences.js:627 sets attackerId to other.id) and tether-share tumbles never carry the player's id there, so throwing a rock into an enemy gives no whoosh at all.
- Widen the admit test: `const mine = payload.attackerId === playerId || payload.victimId === playerId || payload.source === 'rope_whip' || (payload.provenance && payload.provenance.actorId === playerId);`. Read how collisionConsequences builds the striker's provenance (impulseKernel.js ~1107 collisionProvenance) and confirm a thrown rock carries the player's actorId; if it does not, say so in the receipt and keep the clause anyway. NPC-on-NPC tumbles must stay silent.
- Fix the vacuous cull test (test ~47-65): use a stub ctx with state 'running' so a far hull really reaches the D_FAR cull and returns null while a near one gets past it. Add cases for a rope_whip tumble and a provenance-credited collision tumble.
Checks: test/tumble-whoosh-local.test.mjs, test/combat-verb-cues*.test.mjs and test/audio-visual-twin.test.mjs (at most 6) through own-tree.

## Job 3 — fix11-juice-tests: the Swarm juice and audio tests pin today's moment cues
Files: test/swarm-juice-hitstop-rearm.test.mjs, test/swarm-juice.test.mjs, test/audio-audit-1.test.mjs, test/rc-voices-470-4242.test.mjs
- test/swarm-juice-hitstop-rearm.test.mjs:99 counts audio:cue 'moment.stinger' on boss down, but boss down now emits 'swarm.bossDown' (SWARM_MOMENT_CUES.bossDown): the test is red. Count that id instead (asserted at :118).
- test/swarm-juice.test.mjs was flipped from CRLF (687 CRs) to LF by 6b93aaf2d98 (numstat 720/687 for ~50 real lines). Convert it back to CRLF with content unchanged: `git diff -w` against HEAD must be empty and `file` must say CRLF.
- test/audio-audit-1.test.mjs:62 and :86 still name the old recipes: line 62 becomes sfx_round_clear, line 86 swarm.bossIntro -> sfx_champion_arrive. Fix the stale test title in test/rc-voices-470-4242.test.mjs (~105).
- Test-only job: never edit src/. Do not edit test files Job 1 creates.
Checks: these four tests through own-tree.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/, src/core/, src/ui/, src/audio/feelVerbCues.js, and anything outside each job's files.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
