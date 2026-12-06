# W1-KILN-LINE — the run-over quote never contradicts who killed you

Seat: DeepSeek or Ember (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: Kiln's run-over line is chosen knowing the killer; it names the boss only when the boss killed you.
Number: boss-round deaths where Kiln's line implies a different killer than the Killed-by row: every non-boss death on a boss round today → 0.
Budget: 1.5 hours.

## Why (playtest 1324, finding 8; read `.devshots/codex/deep-review/research/playtest-roots-1324.md` Finding 8 first)
`kilnRunOverLine` returns "The boss sends its regards." whenever the round is a boss round and the boss is above 25/50% (`src/ui/screens/crucible.js:5322-5327`), and the plate shows it right above the Killed-by row (`crucible.js:4700-4721`), whose killer comes from the damage trail (`runOverKiller`, `crucible.js:5356-5386`). A Wasp kill reads as a boss kill.

## Build (the design call)
1. Pass the killer (`runOverKiller`'s result, plus whether that killer is the round's boss) into `kilnRunOverLine`.
2. Boss killed you: name it — "<Boss name> sends its regards." (keep the existing boss-kill lines if there are several; they may now name the boss).
3. Boss round, someone else killed you: lines about the boss still standing that never imply a cause, for example "It never laid a hand on you." and "The room got you before it did." (pick deterministically from the run seed the way the file already picks lines).
4. The Killed-by row stays the one cause owner; a flavour line never implies a cause.
Files: `src/ui/screens/crucible.js` only.

## Checks
- `node --test` new case (rewrite the existing boss run-over test if it pins the old line, new rule in the message): Kiln's line never names a killer the Killed-by row does not; a boss kill names the boss.
- `node --test` on existing crucible run-over/Swarm screen tests (`git grep -l "kilnRunOverLine\|runOverKiller" -- test`); `node --check` on crucible.js.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the file named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the file, the commit hash, the test results.
