# Running a batch

Root [AGENTS.md](../../../AGENTS.md) has the rules and the speed rule. This page is the mechanics.

**Director**

1. Preview with `node scripts/fleet/fnd-next.mjs 7 --briefs`. Width includes active workers. Use `--board=inference` for settled small edits and `--board=engine`, `design`, `ui`, `art` or `sound` for specialist work. The older Ember filter is broader. Director decisions need `--board=director`. Use `--explain` to see what is busy. `--only=ID,ID` can override normal order, including deferred work. Add `--claim` to record a handoff and `--release=ID,ID` when it ends. Preserve other workers' edits.

2. Give each builder a batch of related rows. Builders commit their own work by path with `[FND:<id>]` on the commit that completes a row.
3. When the batch has landed, one verifier boots the game once inside game-lock, runs the replay checks, re-records replays that were meant to move,
   and gets one second-model review of the combined diff. Findings a player would notice go into the next batch.
4. The Play button's version is the owner's to move.

**Builder**

- Check the row still matches the code. If the result already works, say so and take the next one.
- Start from the code that really produces the value, change it through to what the player meets, and remove what it replaces.
- Run the focused tests for what you changed, commit, move on. If you find another caller, update it too.
- Report what the player gets, what was removed, the tests, and what is unseen.
