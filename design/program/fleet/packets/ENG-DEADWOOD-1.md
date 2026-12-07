# ENG-DEADWOOD-1 — a new game gets its seed once at the click, and a dead 224-line transport is deleted

Seat: DeepSeek (OpenCode). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: two small pieces with disjoint files; a worker may take them in parallel.
PIECE A (determinism, D11). `src/core/newGameBoot.js:388-393 resetRunState` builds the world's seed from wall time and `Math.random()` when the caller gives none: `(Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0`. That is inside the simulation's reset, in the worker, so a replayed boot can never produce the same world and a bug report cannot carry its seed. Adventure's door (`src/main.js:969`, `bus.emit('game:new', … : {})`) and other `game:new` emitters pass no seed, so the entropy is taken in the sim. Design call: entropy is chosen ONCE at the edge, before the command crosses to the sim. `startNewGame` in `src/main.js` (~line 1058, the one function every new game passes through before `laneRpc('newGameBoot', { opts })` at ~1106 and `runNewGameSimBoot` at ~1139) fills `opts.seed` with `freshSeed()` (`src/ui/crucibleLaunch.js:225`, already imported at `main.js:985`; import only, do not edit that file) when the opts carry no valid positive seed. `resetRunState` then uses only `opts.seed`, with a fixed fallback of `1` and NO `Date.now`/`Math.random`; it must also keep `state.meta.seed` = that seed so it ships in saves and the existing `host.domainDiffer.invalidateLeaf('meta.seed')` still publishes it. Any other caller of `resetRunState`/`runNewGameSimBoot` without a seed (`git grep -n "resetRunState(\|runNewGameSimBoot(" -- src scripts test`) gets the fixed fallback; fix any test that relied on random seeds.
PIECE B (deleted second system). `src/core/simTransport.js` (223 lines) has no importer in `src`; its only user is `scripts/check-sim-transport.mjs` (`package.json:637 "check:sim-transport"`), and `design/program/engine/inventory.json:6488` classifies it `dead`, destination delete. Delete the module, the check script, the `check:sim-transport` npm entry, and any doc line that tells an agent to run it (`git grep -n "sim-transport\|simTransport" -- docs design/program/engine plans AGENTS.md package.json`; edit only lines that name it as a live check). Do not touch `inventory.json` (generated).

Number: (A) `git grep -n "Math.random\|Date.now" -- src/core/newGameBoot.js` hits 1 -> 0, and a test starts two new games with the same `opts.seed` and asserts equal world digests (entity ids, positions of the first 50 entities, `state.rng` first 5 draws). (B) `src/core` file count -1, `package.json` script count -1.

Budget: 60 minutes.

## Build
1. Piece A as above. Add the test (A) in a new `test/new-game-seed-edge.test.mjs`; also assert that two seedless calls to `resetRunState` give the same `state.meta.seed` (the fixed fallback) so the sim never reads entropy.
2. Piece B as above. Run `git grep -n "simTransport" -- src test scripts` after deletion: no hits.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test test/new-game-seed-edge.test.mjs <tests for newGameBoot; git grep -ln "newGameBoot\|resetRunState" -- test; max 8 per call>`.
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record) exit 0; the replays pass explicit seeds, so no digest may move (report it if one does: that is a bug in your change).
- `node --check src/main.js` after your hunk. No game boots.

## Do not touch
`src/ui/**`, `src/core/simCoreFlags.js`, `src/core/physics.js` (other jobs hold them). In `src/main.js` edit ONLY the seed fill at the head of `startNewGame`: other agents are editing the load transition in the same file (`prepareRun`, `newGameStartTransition`, the loading presenter); before committing run `git diff -- src/main.js` and stage only your own hunk (own-commit: `bash scripts/fleet/own-commit.sh` if it fits, otherwise a path-limited commit after confirming the diff holds nothing else).

## Worker note
DeepSeek runs on an account with high concurrency. If the packet splits into independent pieces with disjoint files, the worker may use parallel subagents for the pieces, then integrate, test and commit. Never run tree-wide git reset/restore/stash/clean or git merge; stage exact paths and commit by path.
