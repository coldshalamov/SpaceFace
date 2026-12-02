# ICE-ROCKS-1 — the huge pale-blue faceted rocks on the first-haul road look like placeholders; make them real ice

Seat: DeepSeek. Show-critical: this is the last beat of tonight's live show (run sheet beat 11, the ambush on the first
haul, the `Gate → Ceres Belt` road).

## What the lead saw (2026-12-01 11:25)
Frames `.devshots/director/marathon/beat-11/before/frames/047-first-wasp-visible.png` and `060-t0193.png` (BEAT-11-LOOK-1's
capture). You cannot see them; this is what they show:
- Around the Gate station and along the road, **huge pale-blue, flat-shaded, low-poly faceted rocks** (6-10 of them, each
  as big as the station's width). Every facet has one flat colour, light blue to white, with no texture, no surface
  detail and no believable ice.
- The **textured brown and purple asteroids** next to them look right.
- So the pale-blue ones read as untextured placeholders or stand-ins. They dominate the frame.

## Find the cause (in this order)
1. **Which entities are they?** Use the capture's `raw.ndjson` and `timeline.json` in
   `.devshots/director/marathon/beat-11/before/`, plus the road and sector data for `Ceres Belt` / the Gate (grep
   `ceres`, `gate`, `ice`, `icy`, `crystal`, `frost` in `src/data` and `src/render`). Name the asset (GLB path) and the
   material.
2. **Why are they flat?** Candidates:
   - (a) the integrated-GPU tier demotes static materials: `demoteStaticMaterialForIntegrated` in
     `src/render/arenaSets/foundrySet.js:515` keeps only `map` and `emissiveMap`, so an ice material built from
     transmission, normal and roughness maps becomes flat Lambert;
   - (b) a residency stand-in or `AuthoredResolvingMarker` that never resolves (TEXTURE-LATE-1 and ADV-BERTH-1 found
     that class);
   - (c) the asset genuinely has no textures.
3. **Prove the cause** with a headless check: dump the live material type and maps of one such rock, or add a dev log.

## Fix (by cause)
- **(a):** on the integrated tier, give ice a cheap but real look. Keep its normal map, or bake one: a
  `MeshLambertMaterial` keeps `normalMap`. Add a subtle fresnel rim or cubemap-free view-dependent brightening via
  `onBeforeCompile`, at one program shared by all ice. Prewarm that program (no first-use compile).
- **(b):** make the real asset resident before the road is in view (warm it when the first job is accepted).
- **(c):** give the asset an ice material from the existing material library (use the Forge kit:
  `docs/visual-assets/README.md`). If none fits, use the textured rock material with an ice tint, so it reads as an icy
  asteroid instead of a crystal blob.

## Checks
- **One capture through the lock,** lead priority granted:
  `SF_LOCK_URGENT=1 node scripts/fleet/game-lock.mjs run -- node scripts/probe-first-haul.mjs --max-min=8 --out=.devshots/director/marathon/ice-rocks-1/after`.
  - If `probe-first-haul.mjs` is not committed yet, use `probe-owner-baseline.mjs --capture=adventure --minutes=8`.
  - List the frame paths that show the same rocks. The lead looks.
- `npm run check:sim`: the sha256 is unchanged, because this is presentation.
- `npm run check:src-syntax`.
- The frame cost must not rise: give the material ≤ 1 program and no extra lights.
- Receipt: `.devshots/director/marathon/ICE-ROCKS-1.RECEIPT.md`, with the cause (file:line), the fix and the frames.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- `foundrySet.js` has another lane's uncommitted edits (FOUNDRY-PROPS-1). If your fix is in that file, stage only your
  own hunks (`git apply --cached` a patch of your hunks). Better: move the ice-specific demotion rule into its own
  module.
- Never write the word "demo".

## Continue (lead, 2026-12-01 11:47)
The first run (11:29-11:43) died on an opencode error ("Failed to execute statement") after finding the ice assets:
`ice_monolith.glb`, `ice_boulder.glb`, `ice_pebble.glb`, and the code in `ice.js`, `iceBody.js`, `iceModel.js` and
`iceVisuals.js`. Run `git status` and `git diff` for any edits it left in those files. Then continue from step 2 of
"Find the cause". Commit each tested fix as soon as it passes, and do not wait for the capture to commit.

## Continue (2026-12-01 22:30, lead)
The 16:48 run timed out at 180 min with no receipt. It was waiting on the game lock for its `probe-first-haul` after-capture.

It left uncommitted edits in `src/render/rockTriplanar.js`, `test/rock-triplanar-reliability.test.mjs` and `scripts/probe-first-haul.mjs`. These are yours; no other lane touches them.

1. Save them first: `git diff -- <those three> > .devshots/codex/orphans/ICE-ROCKS-1.continue.patch`.
2. Read what you already committed (`git log --oneline --grep ICE-ROCKS-1`), then finish the packet's remaining steps.
3. After each step:
   - run the rock tests and `npm run check:sim`;
   - commit by exact paths;
   - `git push origin HEAD:master` (if it is rejected, `git pull --no-rebase --no-edit origin master` and push again).
4. Take the after-capture through the game lock (`--max-min=8`). If the lock is busy, wait in its queue; never hold it while idle.
5. Write the receipt the packet names, or `.devshots/codex/ICE-ROCKS-1.RECEIPT.md`. Start it in plain words with done or not done, and list the frame paths, which still need a vision review.
