# D-FH2-FIXSOON-B10 — BATCH: the furnace-colour test reads today's furnace, the smelter band gap gets a test, edge markers hug corners tighter

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (at most 3 jobs; commit each job the moment its checks pass; at minute 40 start nothing new). Do not push. No game boots.
Checklist row: gate 24b (.devshots/director/gates/gate24b.md): b7d91428d5b fix-soon (furnace test red), 8a74765cbd2 nits; gate 24a (gate24a.md): 832e862bcfa nit.

Changes: three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree.

Budget: 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix10-furnace-test: the Foundry read test expects today's hot furnace mouth
Files: test/swarm-overhaul-foundry-read.test.mjs
- test/swarm-overhaul-foundry-read.test.mjs:177 expects the furnace mouth colour 0x6a3014. visualFactory.js:3246 builds `new THREE.Color(0xff8a3c).multiplyScalar(4)` (from be023259e10, LOOK-05D, on purpose), which reads back 0xffff76. The test is red at clean HEAD.
- Change the expectation to compute `new THREE.Color(0xff8a3c).multiplyScalar(4).getHex()` (import THREE the way the test already does), or assert a hot orange emitter (r and g at or above 1 before clamp, b below r). Keep the assert message saying what the player sees: a furnace mouth that glows hot orange.
- Never edit src/: the furnace is right, the test is stale.
Checks: that test through own-tree.

## Job 2 — fix10-smelter-band-test: a test keeps the smelter's danger band off its floor grate
Files: test/foundry-stencils.test.mjs, src/render/arenaSets/foundryStencils.js (docblock only)
- 8a74765cbd2 moved each smelter's chevron band to start past the floor grate (the grate ends at solid z + 102, the mouth footprint at z + 76). No test pins it: test/foundry-stencils.test.mjs:46-63 checks only the presses and hearth.
- Add one test: for every smelter, every hazard band quad starts at or past the grate's outer edge and never overlaps the grate rectangle. Read the band and grate rectangles from the same exports the existing tests use.
- Fix the stale docblock at foundryStencils.js:60 (it says a smelter is open on its mouth side and its flanks; the code lists only [[0, 1]]). Comment-only change in src: nothing else in that file.
Checks: test/foundry-stencils.test.mjs and up to 3 other tests that import foundryStencils (`git grep -l foundryStencils -- test`) through own-tree.

## Job 3 — fix10-edge-marker-reach: missile edge markers sit as close to corners as attackers do
Files: src/ui/threatHalo.js, its test that pins the 6 px edge clearance (`git grep -l EDGE_CLEAR -- test`, else the threatHalo test that names the edge)
- 832e862bcfa multiplies the whole along-edge half-span by 1.42 (src/ui/threatHalo.js:1398), which assumes the marker can rotate to any bearing. Missile slots only turn in 90-degree steps, and the 64 px CHAFF/DECOY/JAMMING label never rotates, so a missile marker sits ~5 px (with a live countermeasure word ~20 px) further from a corner than it needs to.
- Use the 1.42 factor only for the rotating attacker arc, e.g. `const alongReach = (missile ? halfAlong : 13 * Math.SQRT2) + EDGE_CLEAR_PX;`. Every marker must still keep 6 px clear of every screen edge: extend the existing clearance test with a missile carrying a countermeasure word at each corner.
Checks: `node --check`; the threatHalo tests (at most 6) through own-tree.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/data/swarmCourse.js, src/data/swarmCourseCast.js, src/render/arenaSets/foundrySet.js, src/render/visualFactory.js, src/ui/masslineHud.js, src/ui/survivalHud.js, src/core/, and anything outside each job's files.
