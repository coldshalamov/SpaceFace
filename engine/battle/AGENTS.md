# Battle core

Blood sources for `src/core/battle/battle.wasm`. While trying a change:

`node scripts/engine/build-battle.mjs --dev test/battle-core/move.test.mjs test/light-battle.test.mjs`

It rebuilds from a store kept in the temp folder (the first build is slow) and runs the named tests on that core and
its layout, however they load it. Committed files stay as they are. `battle-core-build.test.mjs` reports the core as
stale until the plain command rebuilds the committed files; include them with the `.blood` change.

A stopped core names its pass, tick, row count and reason. Under `--dev` its stack also names the functions inside.
The code bytes match the committed build of the same source, so `wasm-function[N]:0x...` in a player's report is the
same function in a `--dev` build of that commit.
