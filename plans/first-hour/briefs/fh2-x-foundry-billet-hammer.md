# The Foundry billet is a hammer, never a trap

**Player gets.** In every Swarm round, bosses included, the crane's hot billet is the best thing in the hall to hit
a big target with: latch it, swing it, drop it on the boss. It never pins the pilot in a tug-of-war with the crane and
never wastes a rope on a load the starting line cannot carry.

**Why now.** Since foundry-works (`ef29bba5c0b`, plus the trolley commits `4ba8b6318f9`..`5b59a475d2b`), three boss
replays lose their boss: at `51f8a9fc33a` boss-iron_maw records 21 checkpoints and 3,480 events and swarm-r12-tape
576 events; from `ef29bba5c0b` on, `behaviour-lock record` refuses boss-iron_maw and boss-mirrorjaw_foreman
(`ai:encounterPhase 0<1`, `ai:reinforcementScheduled 0<1`) and swarm-r12-tape (no encounter commands, `entity:killed`
0, `run:waveMaterialized 3<4`); after the trolley, boss-forge_regent too. Kills fall from 38 to 8 with the player
alive; crushes are unchanged; the bot (`src/testing/bots/pilotBot.js`, persona `bruiser:ordinary`) spends far
longer reeling a line. The Foundry builder's read: the pilot gets stuck roping the billet in boss rounds.

**Design call** (director, 12-13):
1. Boss rounds keep the crane. A hot billet into a boss is one of the best boss moves the game has.
2. A rope pull on a clamped load opens the jaws: roping the billet off the trolley is a snatch, never a tug-of-war.
3. A Swarm billet is within what the round-1 line can swing and throw: heavy (it slows the turn, the line strains),
   never TOO HEAVY and never a weight snap on the starting line. Change the billet's data, not the rope's rules
   (another builder owns the rope's failure rule right now).
4. The bot plays like a pilot: it ropes a billet only when a hostile is inside throw reach and then throws it at that
   hostile; otherwise it fights. It must never be tuned to ignore the billet just to pass a replay.

First 20 minutes: record one failing replay with a trace of what the bot ropes (target kind, mass, how long held, how
it ends) and say which of 2, 3 or 4 is the cause. Fix the cause(s) the trace shows, all within this design call.

**Acceptance.** `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> --
node scripts/engine/behaviour-lock.mjs record --only=boss-iron_maw,boss-mirrorjaw_foreman,boss-forge_regent,swarm-r12-tape
--dir=.devshots/lock/foundry-billet-hammer` records all four with no floor failure. Focused tests through the live
producer: a round-1 pilot latches a clamped billet and the jaws open; the billet never reads TOO HEAVY on the class-I
line; a thrown billet damages a boss. Report every other replay that moves; never edit the shared goldens.

**Rules.** Root AGENTS.md. Files may carry uncommitted edits: `git status --porcelain -- <f>` first and
`bash scripts/fleet/own-commit.sh begin <f>` before editing a dirty file. Do not edit src/render/renderer.js,
src/render/visualFactory.js (Codex is in them), src/core/constraints/masslineController.js, src/combat/attachments.js,
src/systems/tetherGameplay.js or src/ui/masslineHud.js (the rope job owns them).

**Check** focused tests through the live producer · tier 3 · seat Opus

**Files:** src/data/foundryArenaPlan.js, src/systems/survivalArena.js, src/systems/environmentalMachinery.js, src/data/environmentalMachinery.js, src/testing/bots/pilotBot.js, test/foundry-works.test.mjs, test/foundry-bridge-crane.test.mjs
