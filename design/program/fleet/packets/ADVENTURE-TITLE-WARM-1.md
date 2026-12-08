# ADVENTURE-TITLE-WARM-1 — Adventure's opening programs build while the player is on the title

Seat: fusion (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: on a real GPU (T4 trace, issue #1353), Adventure New Game spends most of its 26-31 s wait compiling shader
programs: 1031 compile tasks, about twice Swarm's 496, and the last wave (40-45 s traced) sits right before the veil lifts.
The title already warms programs while the player reads the title. That is the `global-compile` parked-job lane
(`src/main.js` ~732-808, job `titlePipelineWarm`, running `precompileGlobalPipelines` in
`src/render/precompile.js` ~639). But it is passed `shipSpecs = []` (`precompile.js` ~640-643), so no ship or station
material of the opening sector is warmed. Its lane has `door: null`, so the title's door intent
(`ui:titleDoorIntent` -> `focusDoor`, `main.js` ~825) never promotes anything for Adventure. After the click,
`waitForOpeningFirstPicture` (`src/render/pipelineReadiness.js`) drains the exact first-playable program set
(`compileOpeningSubmissionPlan`, `renderer.js` ~13454) and pays for everything the title skipped.

Design call (lead): what a current game does is build the next scene's programs during a screen the player is already
reading.
1. Add one Adventure-opening warm lane beside the global one: `createParkedJobLane` with `door: 'adventure'`, using the
   same 4 ms-per-tick dwell budget and the same one-material units as `titlePipelineWarm` (reuse its `preparePipelines` /
   `unitsFor`; do not copy them, factor them). Its unit list is the opening sector's real program set: the ship specs
   from `shipSpecsForSector(<the New Game opening sector>)` (`precompile.js` ~864) plus that sector's station and
   landmark materials, through `precompileNow` (`precompile.js` ~471-505). Find the New Game opening sector id from the
   new-game path; never hardcode a second copy of it.
2. Order: the global lane keeps priority. The Adventure lane runs when the Adventure door is focused or hovered, or by
   default when the profile's last door was Adventure, or when the profile is new (a new player's Adventure door is the
   one a show audience watches). Swarm door focus demotes it.
3. On the Play click, keep today's abort (a comment cites +7-11 s on the Swarm leg when warm work ran on after the
   press). Programs already linked stay linked (`retainWarmupOnEarlyExit`). The post-click drain must not pay twice for
   a linked program: confirm three.js reuses the cached program for an already-compiled material key in
   `compileOpeningSubmissionPlan`, and if it does not, skip keys the warm already linked.
4. Without `KHR_parallel_shader_compile` the lane stands down, exactly as the global one does (`main.js` ~748).
5. The title must not hitch: the 4 ms budget per tick is the law; no unit may block longer (one material per unit).

Number: Adventure opening ship and station materials warmed before the New Game click: 0 → all of them. Test it with a
fake renderer that records `compileAsync` material keys. Drive the title dwell with Adventure door intent until idle,
then assert every material in the opening sector's warm set was compiled before the click, and that the post-click
drain of those keys compiles nothing new. A second test drives Swarm door intent, and the Adventure lane must not run
ahead of the global lane.

Budget: 90 minutes.

## Files
`src/render/precompile.js`, `src/render/titleDwellLanes.js`, `src/main.js` (the dwell lane registration and door focus
only), `src/render/renderer.js` (only `compileOpeningSubmissionPlan`, only if step 3 needs it), and a new test.
`src/main.js` and `src/render/renderer.js` carry other agents' uncommitted hunks: run `git diff -- <file>` first and
commit ONLY your hunks with `scripts/fleet/own-commit.sh`.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <new test> <the title dwell / precompile tests>`
  (`git grep -l "titleDwell\|precompileGlobalPipelines\|createParkedJobLane" -- test`; at most 8 files per call).
- Render only: no 47-A run. `node scripts/fleet/head-link-check.mjs` after you commit.
- Say in the receipt how many materials the Adventure lane warms and roughly how many dwell ticks it needs at 4 ms. The
  lead measures the real load on a cloud GPU after landing.

## Do not touch
`src/systems/**`, `src/core/**` simulation files, the global warm's unit list, `src/render/bloom.js`, any golden.
