# Running a batch

Root [AGENTS.md](../../../AGENTS.md) has the rules and the speed rule. This page is the mechanics.

**Director**

1. Preview with `node scripts/fleet/fnd-next.mjs 7 --briefs`. Boards are ember, engine, art, ui, sound and design (`--board=art`); a named group is
   `--only=ID,ID`. `--explain` says why a row was skipped. Add `--claim` to note that someone is on a row and `--release=ID,ID` when they stop.
   Claims are notes. The
   picker skips rows whose files are dirty or claimed; if the work is worth doing now, hand it out directly.
2. Give each builder a batch of related rows. Builders commit their own work by path with `[FND:<id>]` on the commit that completes a row.
3. When the batch has landed, one verifier boots the game once inside game-lock, runs the replay checks, re-records replays that were meant to move,
   and gets one second-model review of the combined diff. Findings a player would notice go into the next batch.
4. The Play button's version is the owner's to move.

**Builder**

- Check the row still matches the code. If the result already works, say so and take the next one.
- Start from the code that really produces the value, change it through to what the player meets, and remove what it replaces.
- Run the focused tests for what you changed, commit, move on. If you find another caller, update it too.
- Report what the player gets, what was removed, the tests, and what is unseen.
