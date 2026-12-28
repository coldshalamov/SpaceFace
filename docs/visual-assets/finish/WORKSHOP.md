# The fast workshop

**Choose the lowest-cost view that can disprove the idea.** Use the shared game slot for the questions only the game can answer. Three agents can work at once on a Sculta casting, a weapon-event test and a material or package discrepancy. Three Chromium instances are a queueing mistake on this laptop.

All commands below start at the SpaceFace root. Examples are PowerShell. Name a private folder for the assignment. Substitute actual IDs and use unique output paths. Commands in the first two sections never start the game or browser. The compatibility notes are based on the December 28 checkout. Inspect the current option parser before a request that writes live files.

## The first minute

```powershell
$book = 'docs/visual-assets/finish'
$work = '.devshots/graphics-finish/A02-shoe-' + [guid]::NewGuid().ToString('N').Substring(0,8)
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
git status --short
node scripts/fleet/game-lock.mjs status
node "$book/desk.mjs" next
node "$book/desk.mjs" brief A02
```

**New run only, director only.** Existing strips, `live.json` and `scope.json` by themselves are preparatory files. Use `next` to find a recorded opening. If there is none, run the following once before production edits. Workers can already inspect, reproduce and stage private experiments. A failed inventory needs attention before freezing.

```powershell
node "$book/scope.mjs"
if ($LASTEXITCODE) { throw 'Scope failed' }
node "$book/sweep.mjs"
if ($LASTEXITCODE) { throw 'Package inventory failed' }
node "$book/desk.mjs" freeze
if ($LASTEXITCODE) { throw 'Check the existing opening' }
node "$book/desk.mjs" matrix
node "$book/pages.mjs" 1
```

**Resume or compare.** The opening copies live in a dated director directory next to `desk.json`. Repeating `freeze` checks those copies and reuses them. Keep the director's current file assignments and next shot in a few lines alongside the desk. For a later comparison, keep the original and regenerate only the current inventories. The director uses the following commands, changing the page to match the asset.

```powershell
$opening = (Get-Content -Raw -LiteralPath .devshots/graphics-finish/desk.json | ConvertFrom-Json).opening.path
if (-not $opening) { throw 'Locate the opening first' }
node "$book/scope.mjs"
node "$book/sweep.mjs" "$opening/live.json"
node "$book/pages.mjs" 1
```

- `scope.json` enumerates live catalogue exports, UI fixtures, screen paths, sectors and their stations/POIs/fields/gates/hazards, non-package visual sources, character assets and historic procedural leads. Lists overlap. File lists are a safety net for unregistered work. The roster stamp represents membership. Material changes behind the same names need dependency review.
- `live.json` lists every current pilot, GLB hash, page, byte count, mesh definition totals, material and texture signals. It reads the GLB headers and hashes actual bytes. It does not expand node instances, add external texture bytes or predict draws. Match `roster` to assign pages, `edition` for exact package bytes, `delta` for changed rows. Missing, unreadable and removed entries require investigation. Check pilot metadata and shared KTX2s separately.
- `pages.mjs 1-3` makes up to six strips for 36 models, two per 12-model page. Files and diagnostic logs go under `.devshots/graphics-finish/strips/`. Read the paths printed by the current run. Old strips can coexist. The cache keys include model IDs, GLB bytes and viewer source. It rechecks the GLBs before publishing. Change a single model and the affected half-page regenerates. The strip path is fixed. After viewer dependency changes, invalidate only the affected generated cache entries with the director or run in a fresh private workspace. For an unsupported file, split the group and use the appropriate editor or game view.
- **Local measurement.** The inventory of 445 took about a second in one run. Six diagnostic strips took 28.3 seconds cold and 0.12 seconds from cache. That is the tool time on this shared host, excluding human review. A working queue should send a page reference to all three lanes and carry on. After a real eight-package update the scanner took 1.62 s at 86 MiB peak RSS. Four strips changed. The incremental run reused 71 and took 33.71 s. A fully warm pass over all 75 took 0.84 s. These are workflow timings.

## Level 1 · Work without a browser

### Turn an ordinary shape into three alternatives in minutes

Start with one exact envelope and one fixed pivot. Mark bolt seats, maximum sweep, open passage, tool reach and forbidden volumes before drawing a profile. Draw the side that carries recognition at play size. A lift shoe needs a compression face and a rail opening. A thruster needs a throat, a lip that can shadow it, a route for power and an actual exit. A press strut takes load at two ends. Two shapes with a meaningful hole between them often beat a dozen fine ribs.

```powershell
sculta --version
sculta eval --strict --scene --out "$work/shoe.glb" --render "$work/shoe.png" --view quad --size 640 --aa tools/art/relay-brace.sculta
sculta render --strict --scene --out "$work/section.png" --mode section --view iso --size 512 tools/art/relay-brace.sculta
sculta inspect "$work/shoe.glb"
sculta lint --strict --scene --critique --profile mechanical --report-disjoint tools/art/relay-brace.sculta
```

Use `sculta spec --topic patterns` or `sculta spec --topic uv` for installed syntax. The local MCP exposes eval, inspect, export and transformations. Prefer one native call with a GLB and preview for a batch. Use the MCP when an interactive geometric question benefits from a quick variation. The current CLI defaults to the last modified part without `--scene`. A brilliant-looking single cheek is a failed assembly if its mate was silently omitted. A raw part file can itself be a **kit of separate pieces** that the real bake rotates or mirrors. Inspect the assembly code before diagnosing floating hardware.

**Experiment I ran.** I kept the outline of `tools/art/relay-brace.sculta`, changed only the openings in private copies and asked Sculta 0.5.1 for strict GLB plus four views at 640 with AA. One local trial per shape gave the following results.

| Version | Raw triangles | GLB bytes | Command wall time | Artistic decision |
|---|---:|---:|---:|---|
| Solid | 80 | 8,792 | 252 ms | Fits, but looks like a flat paddle |
| One long slot | 112 | 6,260 | 198 ms | Shows the rail, good possible distance simplification if still needed |
| Diagonal web, current source | 128 | 6,788 | 176 ms | The load path and two openings read immediately from above |

All three end views were nearly identical. The extra 16 triangles of the web buy the most from the angle that matters. The measured times demonstrate short iteration. One run cannot rank the variants by speed. A file with fewer faces can also be larger. The bevel warning about unrounded hole rims is relevant to an extreme close-up. The outer shoulder can do the work at this scale. Keep the existing web unless play reveals a problem.

**Five more tested Sculta starts** each took roughly 0.13–0.17 s in a local single-view export at 576. These counts are raw kit output. The assembly, materials, runtime repeats and distance selection determine the actual bill.

| Reference in `tools/art/` | Meshes / tris | What to borrow | Where the production result goes |
|---|---:|---|---|
| `convoy-rib.sculta` | 1 / 164 | A half-rib, torn taper, exposed stringers | `bake-convoy-rib.mjs` → `src/render/arenaSets/convoyRib.generated.js` → Cryo ice and cathedral |
| `service-hoist.sculta` | 3 / 366 | Folded jaw, worn shoe, useful negative space | `bake-service-hoist.mjs` → `src/render/serviceHoist.generated.js` |
| `pod-sheave.sculta` | 8 / 576 | Recess, exposed winding, bracket clearance | `bake-pod-sheave.mjs` requires a separate GLB destination |
| `ceres-cut.sculta` | 3 / 536 | A locking eye and an identifiable cut | `bake-ceres-cut.mjs` → `assets/background/ceres-cut.bin` |
| `pilot-pylon.sculta` | 6 / 484 | A small layered saddle with open channel | `bake-pilot-pylon.mjs` → `src/render/ships/pilotPylon.generated.js` |

Try three variants at the same framing. A is the cheapest credible solid. B removes material to explain function. C breaks symmetry to show damage, ownership or maintenance. Keep only the winner. For variants and LODs derive all from one profile, retain mount points and envelope, drop blind recesses and bolt faces first. Keep true through-openings. Use an explicit Sculta camera JSON for matched shots if automatic fit changes size. Verify the unit convention of the consuming bake. The brace uses workshop-relative coordinates. The sheave drawing is in centimetres. Raw interchange scale is a poor flight measurement. With an authored camera use `sculta render --strict --scene --camera "$work/camera.json" --out "$work/matched.png" tools/art/relay-brace.sculta`. This replaces the view, size, AA and style choices on that call. Verify the installed options first.

### Read a packed GLB in isolation

```powershell
$packs = 'assets/ships/release/render-packages'
node "$book/proof.mjs" --out="$work/strip.png" "$packs/helios-lark/render.glb" "$packs/cargo-pod-standard/render.glb" "$packs/vesta-furnace-crown/render.glb"
node "$book/proof.mjs" --shared --out="$work/compare.png" "$work/before.glb" "$work/after.glb"
node "$book/proof.mjs" --lod=1 --out="$work/medium.png" "$packs/ashline-rig-hook/render.glb"
```

The last two examples require the named files and an internal tier. Substitute actual candidates. Up to six static GLBs per strip. The default fits each independently to expose surface faults. `--shared` preserves relative position and size across candidates. Use shared framing for silhouette, origin and scale differences. Separate LOD files may carry untagged or LOD0 nodes. Leave their requested internal tier unset.

The viewer runs on the CPU with existing Node packages. It decodes Meshopt, respects node transforms, reads normalised attributes and renders diagnostic projections. Read left to right.

1. Base factor times vertex colour under one simple light. Judge support, shape, normals and broad values.
2. Plan and rear orthographic silhouette. Look at mass and gaps. Confirm the asset's actual orientation before calling a view “rear”.
3. UV0 checker. Slate means missing. Pink means collapsed. A long thin smear on a heavily painted face deserves inspection. On the Lark, 2,476 collapsed faces resolved to `Material_Emissive_Cyan` and `forge_signal_palette_emissive`. An intentional palette address does not want a new unwrap.
4. Normal direction, with visible single-sided backs in red and two-sided backs in gold. Check authored winding, mirror transform, damage and material before reversing a triangle. The word `HOOK` can identify the entire visible harpoon. A previous name filter misclassified three such packages. Test tagged helpers against the actual scene.

No texture sampling, real alpha, emissive, animation, player kit, fitted guns, shadows, PBR response or final post. A blank pane in this view is a question for a material view. It supports static triangles and reports unsupported geometry. Keep any referenced external resources beside the input. Preserve the original directory for a release package. Never infer a correct effect from the strip.

### Other inexpensive loops

- Change one actor factory and instantiate two variants in a small Node test with the project's test resolver. Inspect parent transforms, named leaves, material identity, normal and UV coverage, disposal and repeated rebuild. Use `node scripts/sf.mjs where <file-or-system>` to find the real caller. Keep generation and interaction state separate.
- Step a real effect owner or system through a seeded event, using its existing focused test as a fixture. Sample emission, contact, peak, recovery and the first quiet tick. Count double emits and pool ownership before spending a render. A trace proves chronology and bounds. The next level determines whether it looks good.
- For UI or artwork compare the current image with the adjacent screen. Work on component structure, strings, slot identity and focus using fixtures. Batch just two small sizes for finalists. Do not launch 227 fixtures for a one-line caption.
- Repairing paint on an existing mesh often only needs the glTF Transform path and the project's packed maps. For full ships, integrated skinning, authored pivots or complex baking use Forge and Blender. Leave artist sources editable. A fast modeler is an authoring advantage. Shipping an unbatched version can still be slow.

## Level 2 · One shared browser for finalists

The director owns `node scripts/fleet/game-lock.mjs run -- <command>`. One browser or game job at a time, even for an isolated viewer. A wrapper that already owns the lock runs directly. Keep other agents off the queue. Bundle compatible views in one driver. Running five independent drivers under the same parent saves queue admissions, but still launches five browsers. Record exactly which fixture, light, LOD and overrides were used. Never turn a failed cell into a visual pass using yesterday's PNG.

**Hulls and material variants.** Use one of these jobs, selected for the question. Fleet Look and Flight Look default to software in this checkout. For the Windows hardware route set `$env:SF_GL = 'd3d11'` in the job scope and verify the renderer string. Check Look Bench separately.

```powershell
node scripts/fleet/game-lock.mjs run -- node scripts/fleet-look.mjs --fleet --only=hornet,wasp --views=chase,inspect --sector=sector_vesta_forge --out="$work/fleet"
node scripts/fleet/game-lock.mjs run -- node scripts/look-bench.mjs --bodies=kestrel,hornet --view=close --moods=arcade,neon_noir --cells --out="$work/light"
```

`fleet-look.mjs` also accepts `--def=ship_kestrel`, explicit `--files=wholeships/kestrel.glb,wholeships/hornet_production_v1.glb` or `--character=ruckus --character-parts=body --character-lods=0,2`. Use one family selector. Verify the file actually picked. Check the report for missing surfaces, invalid bounds and draws. Validate a real fitted ship after looking at the release.

`scripts/look-bench.mjs` reuses a fixture. A mood can also change the sector rig. For one-variable A/B use `--vary=<private-json>` in place of the moods, e.g. `[{"name":"control","mood":"arcade"},{"name":"coat","mood":"arcade","tune":{"surface":{"coat":0.6}}}]`. Check the patch was consumed. Use `--cost` for finalists. The similarly named `scripts/fleet/looks/look-bench.mjs` opens game routes and is much heavier.

**Effects.** Use the authored [ship-context lab](../VFX_LAB_WORKFLOW.md). The historic `_vfxlab.html` points to absent modules at this inspection. In a dedicated local PowerShell terminal clear inherited save overrides for that process and start the temporary-store server. Close it when done.

```powershell
$env:SPACEFACE_PLAYER_STORE_DIR = ''
$env:SPACEFACE_USER_CONTENT_DIR = ''
node server.js 8769
```

In the operator's other terminal, from the same root with the private folder variable set, select a few related events.

```powershell
node scripts/fleet/game-lock.mjs run -- python scripts/capture-vfx-gameplay-demo.py --scenario autocannon --scenario shield-impact --scenario ship-collision --seed 17 --view normal --context near --width 960 --height 540 --output "$work/hits"
node scripts/fleet/game-lock.mjs run -- node scripts/capture-thruster-lookdev.mjs --out "$work/jets" --iter 01 --views game --maneuver turn --boost
```

The VFX driver samples `scripts/vfx-gameplay-demo.html`. Read `timeline.html` and `manifest.json`. Verify actor, event, age, release and quiet tail. Try `--scenario well --context-variant open` separately. Use bloom-off only to find the emitting shape. `--video` can assemble sampled phases. A finalist needs continuous motion and its real timing declared. The thruster lab uses a box hull, cylinder and programmed socket with separate bloom. Choose flame structure there. Judge colour, attachment and brightness on actual ships. Never improve a fixture by dressing it differently from the live effect.

**Camera and world.**

```powershell
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs show --only=motion-strafe,motion-strafe-chase,motion-to-chase --resolution=900
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs show foundry-r12-t300 --follow=toy:foundry_start_ingots_5 --resolution=900
```

Find additional IDs in `scripts/engine/world-stills/stages.mjs` and its imports. Try `motion-brake-chase`, `motion-tow`, `motion-swing-chase`, `motion-missiles`, `verb-gunhit-foundry`, `wasp-guns`, `ships-read-hornet`, `ships-read-hornet-chase` and `adv-helios-traffic`. Motion recipes use scripted controls. Some verb stages inject events. World stills skip menus. A shared browser still uses a fresh page per ID. Check settlement, the followed target, current timestamps and errors. Copy the useful frames from `.devshots/world-stills/` before reusing an ID. A failed `.loading.png` can sit next to an old successful shot. Avoid `record` in an inspection job. `WS_VIEWPORT` can override the default 1920×1080 output. Resolution sets the scene. The world-stills host captures a render canvas without the DOM HUD and can delay `hero:beat` to the photographed frame. It cannot prove hand alignment, event ordering or response latency.

**UI.** The workshop mounts the actual component on a sample state. Run a pair of layouts first. Keep slow 3D fixtures in a different request.

```powershell
node scripts/ui-bench.mjs --list
node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=crucible-door-first,rig-swarm --viewports=1280x720,844x390 --focus --out="$work/door"
node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=station-hub-first-dock,station-shipworks-fit --phone --viewport=844x390 --out="$work/dock"
```

Use `--timeout-ms=60000` for a short suspect-cell trial on a warm host, extend if the first cold load needs it. The local default was 300,000 ms **per cell**. One unresolved model can stall every screen behind it. Check report errors, files and actual content before retrying. A desktop page with a small viewport does not exercise touch by itself. `--walk` resets between actions. A pass through purchase, save, Continue and refit needs connected controls. Palette warnings and box warnings are leads. Open the image.

## Level 3 · Share the expensive flight

Send the operator a three-line ticket. Name the trigger and camera, the exact question, and what can be reused. A clear example is “Ten Wasps, overhead into chase, original group then first reinforcements. Can a new yellow wing actually be selected while a crate crosses the player? Keep the ID/tick, the same aimed frame, gun origin, Rope and a short moving section for B01, B03 and C02.”

- Book the real opening before a risky shared change. Group fixes with independent causes. Roll the batch into a second run after the shared build and compare identical stages for each changed area. If one component regresses, isolate that delta with a private source overlay or staged product. No broad checkout changes.
- For ordinary flight use the player route helpers in `scripts/player-truth/routes.mjs`, e.g. `bootToMenu`, `launchPlayerSwarm`, `adventureToFlight`, `waitUntilFlight` and `waitBootOverlayGone`. Check the real visible controls and resulting game state. The local `.devshots/finish27/probe61.mjs` and `meter62.mjs` are useful examples if retained, written against an earlier checkout. Verify their controls, selectors, game view and sample lifetime before adapting. A script that edits the world to win a scene is a staged diagnostic. Supply a real step callback to `bootToMenu` and `adventureToFlight`. `launchPlayerSwarm` reaches a run phase. Wait for `waitUntilFlight(page,{active:true})` and `waitBootOverlayGone`, confirm the actual runSeed and player response before judging mature play.
- `node scripts/fleet/game-lock.mjs run -- node scripts/flight-look.mjs --zooms=144,58 --act=thrust,fire --hud --out=.devshots/graphics-finish/flight-a` samples Adventure flight. Two zooms are not both camera modes. The ship override grants a hull. Separate actual acquisition and Continue tests from that convenience.
- Use [C10](PICTURE.md#c10--put-a-price-on-the-integrated-result) for matched timings. Record uninstrumented play separately from capture. Exit 75 or a memory guard means back off, shrink the batch or wait for a quieter window while making offline progress. Do not lower the reference raster, evict another builder or claim a performance regression from a killed run.

## Promotion · One owner, one family at a time

First resolve the visible thing. `assets/ships/render-packages/inputs/<key>.json`, `assets/ships/render-packages/pilots.json`, `assets/ships/release/release_manifest.json`, `assets/ships/parts/parts_manifest.json`, `src/render/assetIndex.json` and `render-package.json` have different jobs. A pilot's `sourceUrl` can be the **compressed release**. Follow the release row to the editable donor, then find the builder that will reproduce it. Some parts are separate copies. The liner bow had a compressed parts copy and an uncompressed incubator donor. Compare the bytes of the manifest's own path. The boatbay did not need a new parts registration. Never infer a missing record from a neighbouring file alone.

| Owner | Private experiment | Accepted publication and traps |
|---|---|---|
| Forge whole ship | Look up `tools/blender/forge/fleet.json`, `FORGE.md` and the relevant `ships/*.py`. On this machine Blender was under `C:/Program Files/Blender Foundation/Blender 5.1/blender.exe`. Set `$env:BLENDER` in the working shell if needed. Check the preview output. | Review `tools/blender/forge/publish.mjs`. `--skip-census` still allows shared writes. `--skip-blender` can skip re-cooking and socket inference. Preserve post-Forge fit, livery, decals and damages. Match Blender +X nose, +Y port, +Z up to Three +X nose, +Y up, +Z starboard. |
| Ordinary part or SG04 | `node scripts/build-sg04-release-assets.mjs --only=greeble_armor_plates --scratch-source=.devshots/kit/in.glb --scratch-output=.devshots/kit/out.glb` with prepared parent, new output and the right donor | A selected live SG04 call uses `--no-clean --only=<id>`. Inspect `scripts/check-parts-manifest.mjs --sync --only=<id>` writes and rerun the read-only check. Unscoped sync touches the tree. |
| Place | `buildSelectedPlaceReleaseAssets(ids,{root})` in `scripts/build-place-release-assets.mjs` accepts a private mirrored root. Paint helpers can modify the input in place. Use a copy. | Live place example `node scripts/build-place-release-assets.mjs --ids place_vesta_furnace_crown`. Check the pack catalogue first. |
| Standard and kit freight | Standard is a place. Inspect `scripts/engine/decimate-place-lods.mjs --only=place_cargo_pod_standard --out=.devshots/pods`. The livery script can write both kit variants. Call its exported treatment on a copy for one variation. | Hazmat and breached use `scripts/build-pack-release-assets.mjs --only=place_cargo_pod_hazmat,place_cargo_pod_standard_breached`. Check `scripts/lib/packReleaseCatalog.mjs`. A standard pod on a belt has another baked path. |
| Everyday kit | `node scripts/texture-everyday-kit.mjs --dry-run --ids=utility_module`. The equals sign matters. A space after `--ids` can select the entire pack. | `node scripts/record-everyday-kit-sources.mjs --dry-run` lists changes. Reconcile only the reviewed source bytes and hashes. Use `node scripts/verify-everyday-kit-package.mjs utility-module` as appropriate. |
| Wreck and landmark | `node tools/art/aftermath/build.mjs .devshots/wrecks wreck_corvette_forward` with a prepared directory. `node tools/art/cathedral/build.mjs .devshots/vigil.glb`. `node tools/art/bake-frontier-landmarks.mjs assets/ships/parts/places .devshots/frontier haumea-fracture-mouth` | Defaults can overwrite donors. Keep the protected structural sources, actual cut ends, anchor tree and independent collision sources. Check raw versus `authored-down` orientation and avoid double trimming a rebuilt bay. |
| Poster and HUD | `node scripts/fleet/game-lock.mjs run -- node tools/art/render_hull_posters.mjs ship_mule --out=.devshots/posters` with directory prepared | `--write-posters-js` can update the live registry even with `--out`. Rig variants, HUD, jig, holo and card posters have distinct sources. Verify the shown fit. |

**Package one staged release.** Use the actual key, selected release and lowercase SHA-256, e.g. `(Get-FileHash -Algorithm SHA256 -LiteralPath $release).Hash.ToLowerInvariant()`. The following is a template for a valid existing pilot. Pair the authoring path and digest as well if its raw source changed.

```powershell
if ([string]::IsNullOrWhiteSpace($key) -or $key -notmatch '^[a-zA-Z0-9_-]+$') { throw 'Use one exact pilot key' }
if (!(Test-Path -LiteralPath "assets/ships/render-packages/inputs/$key.json")) { throw 'Unknown pilot input' }
if (!(Test-Path -LiteralPath $release -PathType Leaf)) { throw 'Missing staged release' }
$sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $release).Hash.ToLowerInvariant()
node scripts/build-render-package-pilots.mjs --only=$key --scoped-inputs --output-root="$work/pack" --staged-source="$release" --staged-sha256=$sha
if ($LASTEXITCODE) { throw 'Staged package failed' }
```

Add `--staged-authoring-source=<file> --staged-authoring-sha256=<digest>` together when appropriate. Keep staged mode separate from check and externalisation. Before integrating, compare every original input hash again. A new change to an aggregate calls for a key-level merge or re-stage. Never promote a stale full snapshot over a colleague.

**After approval.** Coordinate the chosen publisher, selected pilot refresh, selected pilot build and matching pins. Review per-pilot inputs, release, GLB, metadata, external textures, index and bakes together. Verify selected count and ID. Examples below include real writes and are for the integration owner only. An empty `--only=` can select everything. A mistyped key can select zero. Stop on unexpected membership. A build can report the full index size even for one pilot. Compare bytes and selected rows.

```powershell
if ([string]::IsNullOrWhiteSpace($key) -or $key -notmatch '^[a-zA-Z0-9_-]+$') { throw 'Use one exact pilot key' }
if (!(Test-Path -LiteralPath "assets/ships/render-packages/inputs/$key.json")) { throw 'Unknown pilot input' }
node scripts/refresh-render-package-pilots.mjs --only=$key
if ($LASTEXITCODE) { throw 'Refresh failed' }
node scripts/build-render-package-pilots.mjs --only=$key
if ($LASTEXITCODE) { throw 'Build failed' }
node scripts/check-release-manifest-pins.mjs --only=$key
if ($LASTEXITCODE) { throw 'Pin check failed' }
node scripts/fresh.mjs --check --only=world-site-bindings,asset-index,archetypes,cas-headers,foundry-props,foundry-light-bake,space-ibl,foundry-ibl
if ($LASTEXITCODE) { throw 'Check the affected generated rows' }
```

- Check generated inputs before writing anything. `scripts/bake-foundry-props.mjs` can write even with `--check`. Use `fresh.mjs --check` above for hashes. `--write --only=<rows>` updates generated outputs and the freshness manifest. `--head` uses the committed export, which omits pending work. A correct shader fingerprint does not establish first-use readiness.
- The static Foundry cook includes conveyor truss, rack, gantry and standard pod. Inspect the cook and actual moving belt. If it falls back to runtime reconstruction a material correction can silently become a startup regression.
- Keep a before copy of `src/data/modelTruthCensus.json`. For a changed measured row inspect a private result from `scripts/model-truth-census.mjs --only=<id> --update-selected` before accepting any writes. Compare gameplay radius, signed offsets, outlines, adopted shapes, mount anchors, mass and inertia. Do not let a cosmetic change rewrite flight. If a decorative tip has moved beyond a legitimate gameplay surface, use the existing retained-outline pattern only with a validated unchanged contact surface and the original tolerance. Otherwise change the art or escalate the actual design conflict. Check related aggregate hashes, including the Ceres site evidence after a binding change. `--only=<id> --update-selected --check` compares without writing. `--update-selected` alone with the selector **writes** the current census and JS digest. Never write with a bare selector that can truncate unrelated rows. `tools/art/keep-structure.mjs` can retain the exact original release samples and guard sockets and bounds. Register their verified hash in `releasedSolids`. Compare the flight-plane slice too. A matching outer box can hide a new false doorway.
- Prefer a few focused tests. `npm test -- src/path.js test/example.test.mjs` isolates selected source changes. Direct file reads still see the working tree. For intentionally integrated local files, a representative invocation is `node --import=./scripts/test-kit/register.mjs --test --test-concurrency=1 test/cas-sharpen.test.mjs`. No local full suite. Commit only owned edits on local master using exact paths as described in [AGENTS](../../../AGENTS.md). Leave publication to the queue.
