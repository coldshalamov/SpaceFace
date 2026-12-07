# RENDER-CENSUS-ARMED-1 — the draw census costs nothing unless someone asks for it, and counts what is really drawn

Seat: fusion4 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.

Changes: commit 82bbbf66063 (R2-2) added a draw census that walks the WHOLE scene every 30th frame in ordinary play
(`src/render/bloom.js` ~3765-3800 calls `drawCensus.beginFrame()` / `sampleScene(scene)`; `src/render/frameStats.js`
~90-192). Nothing in the shipped game reads it (`git grep __sfDrawCensus`). Per walk it classifies each drawable with
up to 8 regexes and builds uuid strings: about 0.4-2 ms on main every half second on the default Medium and
integrated presets, which is what the show laptop runs. An adversarial review confirmed four defects. Design call
(lead), in this order, one commit each:
1. **Armed only.** In `frameStats.js`: `let walkArmed = options.armed === true;`, an `arm(on = true)` API that
   also resets the frame counter, and `beginFrame()` returns `walkArmed && frameCounter % sampleEvery === 0`.
   The per-pass laps stay always on (they are two number reads). In `bloom.js` next to the existing
   `__sfDrawCensus.reset` export add `globalThis.__sfDrawCensus.arm = (on) => drawCensus.arm(on);` and arm it from a
   `?drawcensus` query flag the way `?drawhist` is armed (`src/render/renderer.js` ~11449-11466 shows the pattern;
   read it, do not edit renderer.js for this step if the flag can be read in bloom.js). Update
   `test/draw-census.test.mjs` (its third test asserts `beginFrame() === true` with `sampleEvery: 1`; arm first).
2. **Count what is drawn.** `sampleScene(scene, camera)`: when a camera is passed, build one Frustum per sample
   and skip objects outside it, on a hidden layer, or whose material is not visible. Key on numeric
   `geometry.id` / `material.id` (fall back to uuid only for test fakes).
3. **Classify by entity, not by name.** Walk up from the drawable to the nearest ancestor with an entity tag
   (`userData.kind` / `entityType`, whatever the renderer sets: read `visualFactory.js`) and decide the category
   from it before any name regex.
4. **One census for both routes.** The High preset uses the render-graph route and never reaches `bloom.render`,
   so the census never sees High. Create the census once (in the renderer, passed into `createBloom` and the
   render graph) and lap the graph's passes too. If this needs more than ~40 lines in `renderer.js`, stop after
   step 3 and write the exact change in the receipt (another agent edits renderer.js).

Number:
- Scene walks per minute in unarmed play: today ~120 at 60 fps → 0.
- `test/draw-census.test.mjs`: green, with a new test proving an unarmed census never walks.

Budget: 120 minutes.

## Files
`src/render/frameStats.js`, `src/render/bloom.js` (census hunks only), `test/draw-census.test.mjs`; step 4 also
`src/render/renderer.js` and the render-graph file (census hunks only). Other agents edit `renderer.js` and may
have uncommitted hunks in `bloom.js`: run `git diff -- <file>` first and commit ONLY your hunks
(`scripts/fleet/own-commit.sh` exists for that).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test test/draw-census.test.mjs <other render tests that import frameStats or bloom>`
  (at most 8 test files per call).
- Render is not simulation: no 47-A run needed.
- `node scripts/fleet/head-link-check.mjs` after you commit. No game boots, no captures.

## Do not touch
Shaders, materials, anything visual. This job changes counting only; the picture must be identical.
