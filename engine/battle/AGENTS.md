# Battle core

For the Blood sources that build `src/core/battle/battle.wasm`, run from the repository root.
The first build fills the local compiler cache. In this shared checkout put builds through the
[game lock](../../AGENTS.md) so two builds can't replace the same compiler inputs.

- Try a change with `node scripts/fleet/game-lock.mjs run -- node scripts/engine/build-battle.mjs --dev test/battle-core/move.test.mjs test/light-battle.test.mjs`. This runs the named tests on the candidate core and layout. The committed files stay untouched.
- Keep the change with `node scripts/fleet/game-lock.mjs run -- node scripts/engine/build-battle.mjs --warm`. This reuses the cache, drops debug names and updates the normal files. Commit the generated changes with the `.blood` edits.
- Check the pins with `node scripts/engine/build-battle.mjs --check-hash`. For an independent byte comparison run the build under the lock with `--check`. Both `--check` and the plain rebuild use a clean store.

A stopped core names its pass, tick, row count and reason. Under `--dev` its stack also names the functions inside.
The code bytes match the committed build of the same source, so `wasm-function[N]:0x...` in a player's report is the
same function in a `--dev` build of that commit.
