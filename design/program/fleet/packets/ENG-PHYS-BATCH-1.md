# ENG-PHYS-BATCH-1 — the physics step reads and writes bodies in one wasm batch instead of a wrapper object per field

Seat: DeepSeek (OpenCode). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: of the ~3 ms Rapier solve, the Adventure physics step spends about 78% in JS around it (trace of `.devshots/sim-bench/adventure.json`:
`preStep` 2.45, `syncDynamic` 1.74, `readback` 1.00, `publish` 1.23 of 14.3 ms profiler-inflated). Part of that is per-body wrapper
traffic: `readRows` and `writeRows` in `src/core/rapierBodyIO.js` (lines ~63-130) call `body.translation()`, `body.rotation()`,
`body.linvel()`, `body.angvel()` and the four setters per body, and every call allocates a RawVector/RawRotation, registers it with a
FinalizationRegistry and frees it. The fix is already built and tested and unused: `src/core/rapierBatchIO.js` (`readPlanar`,
`writePlanar`, `rapierBatchIOAvailable(world)`; wrapper-free, bit-identical f32 results, pinned by `test/rapier-batch-io.test.mjs`).
Verified at HEAD: `rapierBodyIO.js` imports only the layout constants from it (line 27), nothing imports `readPlanar`/`writePlanar`
(`git grep -n "readPlanar\|writePlanar" -- src`), and the only callers of `readRows`/`writeRows` are `src/core/sg02DynamicBodyOwner.js:2188` and
`:2251`. The module header of `rapierBodyIO.js` says the batch backend "drops in here without the owner changing a line". Design call: make the
batch backend THE implementation of `readRows`/`writeRows`; keep the class-accessor loop only as the fallback for a world that
`rapierBatchIOAvailable` rejects (tests with fake worlds), in the same two functions, not a flag.

Number: `node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=adventure --profile` physics `readback` + `preStep` + `syncDynamic` ms p50, before -> after
(two runs each, alternate). Target: the three together drop by at least a third. Replay hashes (`check:sim`) must NOT move: the batch path is
bit-identical by construction (same f32 box, same per-body field order translation, rotation, linvel, angvel).

Budget: 90 minutes.

## Build
1. In `src/core/rapierBodyIO.js`: rewrite `readRows(world, table, rows, n, mask)` and `writeRows(...)` to gather the bodies' handles (`records[row].body.handle`) into a reused `Uint32Array`/`Int32Array` scratch, call `readPlanar` into a reused contiguous `Float32Array` (row i at i*PLANAR_STRIDE) then scatter into `table.post` at `row*PLANAR_STRIDE` (`rows` are sparse table rows), and the mirror for `writePlanar` from `table.staged`. Per-row masks: if `readPlanar` takes only a scalar mask, bucket rows by mask value (there are only two read masks, `POST_READ_PLAYER`/`POST_READ_BODY`, in the owner) and make one call per bucket. Keep the wake flag `true` as today. Keep `readRow`/`writeRow` single-row wrappers.
2. Fallback inside the same functions: when `!rapierBatchIOAvailable(world)` run the existing class-accessor loop unchanged.
3. A focused test next to `test/rapier-batch-io.test.mjs`: for a real vendored-Rapier world (use the same fixture that test uses) with ~16 bodies of varied pose, run `readRows`/`writeRows` through the old loop (kept in the test as the reference) and the new path and assert the columns are byte-equal, including a sparse `rows` list and per-row masks including 0.
4. Do not touch the nested SG-02 accumulator or sleep (another job holds the sleep switch).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test test/rapier-batch-io.test.mjs <your new test> <other sg02 physics tests that import rapierBodyIO; find with git grep -ln rapierBodyIO -- test>` (at most 8 per call).
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record) exit 0 and the digest unchanged versus HEAD with only your edits (report both).
- `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/phys-batch` unchanged.
- Bench numbers above. No game boots.

## Do not touch
`src/core/physics.js`, `src/core/simCoreFlags.js` (the sleep switch job owns them), `src/core/sg02DynamicBodyOwner.js` (read it, change it only if a call signature truly cannot be kept; say why in the receipt), `src/core/clock.js`, `src/core/timeEffects.js`, `src/core/wholeSimBrowserWorker.js`, `src/render/**`, `src/ui/**`.

## Worker note
DeepSeek runs on an account with high concurrency. If the packet splits into independent pieces with disjoint files, the worker may use parallel subagents for the pieces, then integrate, test and commit. Never run tree-wide git reset/restore/stash/clean or git merge; stage exact paths and commit by path.
