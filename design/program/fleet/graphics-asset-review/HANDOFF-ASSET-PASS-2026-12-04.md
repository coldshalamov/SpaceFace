<!-- LIFETIME: LIVE — the asset-by-asset quality + performance pass. Lead, 2026-12-04. -->
# Asset pass handoff: every model looks finished, and costs what it should

You are finishing the asset-by-asset pass that Codex started (December 2–4). Go through every
model the player can see and leave each one in one of two states:
- **passed**: it looks finished from the gameplay camera, and its cost suits its screen size;
- **needs follow-up** with one concrete blocker named, such as "needs a new authored texture for
  the cockpit glass".

This is two jobs on every asset, done together:
- **Quality without cost.** Finished textured surfaces, no placeholders, no flat tinted boxes, no
  harsh glow, no detached parts. Fixes come from better textures, normals, materials and
  construction, never from adding triangles the camera can't resolve.
- **Performance without quality loss.** Much of the frame cost hides in the assets:
  - triangles the camera can't resolve;
  - draw calls from too many parts and materials per model;
  - oversized textures;
  - missing or weak LODs;
  - small parts casting shadows;
  - interior faces nobody sees;
  - unused vertex data;
  - transparent or emissive overdraw.

  Remove that waste without any visible change.

Read first:
- [`AGENTS.md`](../../../../AGENTS.md).
- The graphics front door [`docs/visual-assets/README.md`](../../../../docs/visual-assets/README.md).
- The checklist [`docs/visual-assets/TEXTURE_QUALITY_CHECKLIST.md`](../../../../docs/visual-assets/TEXTURE_QUALITY_CHECKLIST.md).
  Its eight points are the visual standard.
- [`README.md`](README.md) in this folder (tools and journals).
- [`material-pass/README.md`](material-pass/README.md) and [`material-pass/DECEMBER_02_REVIEW.md`](material-pass/DECEMBER_02_REVIEW.md).
- [`FACTION_DIRECTION.md`](FACTION_DIRECTION.md).
- The engine target [`design/program/engine/TARGET.md`](../../engine/TARGET.md), §3–§4. It sets
  how models will be drawn after the render port, and your assets should fit it.

## Where it stands (2026-12-04)

- 422 runtime render packages are listed in `material-pass/packages.jsonl`:
  - **57 passed**;
  - **365 needs follow-up**, each with an event in `material-pass/events/<key>.json`;
  - 0 pending.
- Almost every follow-up note says some form of "inspect other angles / the ordinary player route
  before choosing a treatment". In other words, the asset was screened, not finished. Your job is
  to finish them.
- Per-model journals live in `iterations/`. The model ledger is `coverage-status.json`. Confirmed
  routes are in `facts/`.
- The December asset bank (3cb987de46f) and later fixes are in master. The Foundry hall props were
  just decimated (221bb808219, 488k → 316k static triangles, stills in `.devshots/engine/foundry-lod/`).

## Tools you use (no game play-throughs)

```powershell
node scripts/fleet/asset-review.mjs index            # rebuild the model index
node scripts/fleet/asset-review.mjs summary
node scripts/fleet/asset-review.mjs show <MODEL_ID>
node scripts/fleet/refresh-material-inventory.mjs     # after any asset change
node scripts/audit-degenerate-textures.mjs --json=<path>
node scripts/check-asset-reachability.mjs --json
node scripts/engine/triangle-budget.mjs               # Foundry static triangles (pattern to copy)
# Look at a model in the real renderer (isolated preview; several files and views in ONE session):
node scripts/fleet/game-lock.mjs run -- node scripts/fleet-look.mjs --files=<a.glb,b.glb,...> --views=place,chase,side --out=.devshots/asset-pass/<batch>
node scripts/fleet/capture-material-pass.mjs ...      # frames tied to the exact package hash
node scripts/fleet/record-material-pass.mjs ...       # record the package event
```

**The look rule.**
- Judge every asset by opening its frames yourself. A passing script is not a look.
- Use isolated renderer previews (`fleet-look`). Batch 10–40 assets per renderer session.
- Do **not** boot the full game route per asset.
- Boot the ordinary route at most **once per finished batch**, to confirm a few representative
  assets in context.
- When `scripts/engine/world-stills.mjs` exists (being built now), use it for in-scene checks of
  the Foundry, Ceres and boss scenes instead of play-throughs.

## The per-asset checklist (do all of it, in one pass per asset)

### A. Does it look finished? (the 8 checklist points)

1. **Every visible surface has a material story.**
   - No `spaceface_neutral_baseColor` placeholder on a visible surface (see `systems/neutral-basecolor-screen.json`).
   - No large flat monochrome panels.
   - No unexplained transparent boxes.
   - No primitive standing in for a cockpit, engine or hull.
2. **Texture resolution matches what the camera can resolve.** Not blurry at the closest gameplay
   view, and not 2K on a part that is 20 pixels on screen.
3. **Seams, tiling and UVs survive.**
   - No stretched or obviously repeating tiles.
   - No missing UV set. Check `missingBaseColorUv` in packages.jsonl.
4. **Colour and value stay in contract.** It matches its faction ([FACTION_DIRECTION](FACTION_DIRECTION.md)),
   is not washed out, and is not darker than the deck it sits on.
5. **Relief and lighting agree.**
   - Normals are the right way up.
   - No harsh clipped glow; emissive is restrained.
   - It reads under the 4-light pool and the stored light bake.
6. **It holds up at every distance.** LOD0, LOD1 and LOD2 each look right at the distance they
   switch in. No popping silhouette.
7. **Cost is stated** (section B).
8. **It is wired and current.** The runtime package is built from the source you changed, the
   package hash is fresh, and the event is not stale.

### B. Does it cost what it should? (performance hidden in assets)

Record these numbers per package, before and after. Build a small script
`scripts/engine/asset-cost.mjs` that reads every render package and prints them; it is the
number for this job.
- **Triangles per LOD vs. screen size.**
  - Gameplay-camera hulls: LOD0 should be justified by the closest view.
  - LOD1 is about 40–60% of LOD0, and LOD2 about 15–25%.
  - Props seen only from far away get the far LOD as their default.
  - Remove interior faces, hidden faces, and faces under other parts.
- **Draw calls.**
  - Count primitives × materials per model. Target: a hull is a few draws, not dozens.
  - Merge parts that share a material **at cook time**. TARGET.md rules that leaf merging happens
    only in the build scripts (`scripts/lib/cockpitDomeStaticMerge.mjs`, `rootPartDetailMerge.mjs`).
  - Fold near-identical materials into one material with shared texture sets.
  - Variants (team colour, damage, glow) become per-instance parameters, not cloned materials.
    The new instance layer draws one batch per (geometry, material) and tints per instance, so
    every unique material on a hull is an extra batch for the whole fleet.
- **Texture memory.**
  - KTX2 sizes matched to screen size. Packed ORM where three maps were separate.
  - Shared atlases and library textures reused across a family instead of unique copies
    (the library is `assets/incubator/texture_library/manifest.json`).
  - Report GPU MB per package.
- **Shadows.** Small parts, decals, glow cards and interior bits do not cast shadows.
- **Vertex data.**
  - Strip unused attributes: an unused UV2, vertex colours nobody reads, tangents for materials
    without normal maps.
  - Use 16-bit indices where possible.
  - Use meshopt/quantization if the pipeline supports it.
- **Overdraw.** Transparent and additive surfaces (glass, glow cards, haze) kept small and few.
  No stacked transparent shells.
- **Programs.** Every distinct material feature set is another shader program to compile at load.
  Fewer unique material variants means faster loads and no mid-fight compiles. The content
  manifest (`src/render/contentManifest.js`) prewarms what a run can draw.

### C. Record it

- One event per package in `material-pass/events/`, using the existing schema and tools. It records:
  - views inspected (frame paths), what you changed, the before → after cost numbers, and the decision;
  - remaining work, if any, as a single concrete blocker.
- Append to the model's `iterations/` journal through `asset-review.mjs record`.
- Then refresh the inventory.

## Order of work

1. **Shared causes first.** One fix in a shared material, texture, shader or cook step lifts dozens
   of assets. In particular:
   - the shared dark-response material on the aftermath parts;
   - any remaining neutral placeholders;
   - shared kit pieces used across stations.
2. **The fight first, by what the player sees most:**
   1. the player ships and the Swarm enemy roster (`src/render/contentManifest.js` lists every hull
      a run can field — 30 enemy hulls);
   2. bosses;
   3. the Foundry hall and the other Swarm arenas;
   4. Ceres and the stations on the Adventure opening;
   5. pickups, wrecks and debris;
   6. everything else.
3. Batch by family (all wasp variants together, all station kit pieces together). Reuse one
   solution across the family where it keeps each model's character.

## Rules that protect the game

- **Never regenerate `src/data/modelTruthCensus.json` as a side effect.** It holds the measured
  sizes the simulation uses for collisions, so regenerating it changes gameplay. On 2026-12-04 a
  re-census moved 70 hull measurements and broke every fight replay.
  - If your change alters a model's physical silhouette (hull outline, size, collision parts), say
    so in your report.
  - Leave the census to the lead. The lead re-measures it in its own commit and re-records the
    replays.
  - LOD-only, texture-only and material-only changes must not change the census at all. Check with
    `node scripts/engine/behaviour-lock.mjs check` after any asset batch (17 headless replays,
    about 2 minutes). All must pass.
- LOD1/LOD2 and textures may change freely. LOD0 silhouettes, sizes, attach points, and the
  collision and approach volumes in the assembly contracts must not change without the lead.
- Commit by exact paths (`git add -- <paths> && git commit -m "..." -- <paths>`). Check
  `git diff --cached --stat` first. Never run tree-wide git reset, restore, checkout, stash or clean.
- Other agents are porting the engine in `src/core`, `src/render/instanceLayer/`, `renderer.js`
  and the light pool. Stay in assets, the cook and build scripts, and these review records. If you
  need a renderer change (for example a material feature), describe it in your report instead of
  editing the renderer.
- Generated textures go through the existing imagegen workflow with provenance, into the texture
  library manifest.
- Never write the word "demo" in files.

## Number and budget

- **Number 1:** `needs follow-up` 365 → 0. Each one either passes, or carries a single concrete
  named blocker that this pass cannot fix.
- **Number 2:** fleet cost from `scripts/engine/asset-cost.mjs`, summed over the hulls a Swarm run
  can field and the Foundry hall:
  - total triangles at the gameplay LOD;
  - draws per hull;
  - unique materials per hull;
  - texture GPU MB.

  Report before → after. No visible loss in the before/after frames, which you open yourself.
- **Budget:** batches of about 40 assets. After each batch: commit, run the 17-replay check, and
  write a three-line batch note in `material-pass/batches/`. If a batch takes more than about
  3 hours without moving Number 1, write two lines on why and change approach. Do not keep
  re-capturing the same asset.

## Report (after each batch, in plain words)

- What a player now sees that is better, and which assets.
- What it costs now versus before (the four numbers).
- What is still wrong, as named blockers.
