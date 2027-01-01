# SpaceFace graphics — front door

For the coordinated finishing pass, start with the [look and feel director’s guide](finish/README.md). It covers the three parallel assignments, inexpensive asset and motion tests, handling and destruction, and the four final flights.

Rewritten 2026-09-27 by the graphics owner after the owner's review: the fleet read as "simply ok",
inconsistent, leather-and-scraped-tin surfaces, a box stuck on Hitch's nose. The old front door
routed every model through a stack of gates (G0–G7 records, five-cycle adversarial reviews,
hash-bound acceptance, per-asset material-truth preflights). It produced paperwork and a fleet
where every hull came from a different pipeline. The replacement is short on purpose.

Use the [build map](../../build_map.md) for direction and the [first-hour index](../../plans/first-hour/README.md) for the live work. Older graphics programs are reference material.

## Make a picture earn its place

Start at flight zoom. In Foundry the pilot was smaller than the floating prompt, six 24–26 unit projectiles read as six-unit flecks, and three sat under the intro card. Fix the physical fit before painting a stronger highlight. Then make the thing we can throw warmer than the surface underneath. Keep lane arrows and danger paint independent of the metal.

For a family of ships, try a single UV trim sheet with edge wear, clean field, service plates and one stretch of bare primer for crew art. Use a real UV layout and material IDs to bake the result onto each mesh. Generate surface art or insignia on their own. An illustrated ship seen in perspective won't wrap around a hull. Preserve tangent normals and pack linear occlusion, roughness and metalness in separate channels. Keep livery colours in sRGB. Let masks, damage and light tell different stories about the same geometry.

Share only across models which load together. Give mips padding, keep transparent bits separate and avoid pulling the final boss into the starter's working set. Compare total resident bytes, requests, actual bindings and draws. An atlas alone cannot merge different shader programs. Avoid baking shadows, event light or story state. A single URL can still create multiple GPU textures if loaders instantiate it separately.

<details><summary>Foundry cold-rolled steel v3 · generation and export</summary>

Built-in imagegen, then a 256² lossless WebP export. [Shipped tile](../../assets/background/foundry-cold-rolled-v3.webp) weighs 54,944 bytes. The retired v2 PNG weighed 81,222. Both use the same texel budget. The tile feeds the deck, walls, other stage floors and yard/outlaw surface shader via FOUNDRY_WORN_STEEL_TEXTURE. Mean linear sRGB luminance is 0.39548. Use it in foundryDeckAlbedoFinishes to retain the deck target under the house lights.

Make a single square seamless PBR albedo texture tile for a AAA top-down space brawler. Orthographic straight overhead material scan. Fill the entire square edge to edge with ONE continuous flat sheet of industrial pale cool bluish gunmetal, a reclaimed steel cargo deck that has seen a hundred illicit launch cycles. The base is light zinc-blue steel (sRGB approximately 170,193,207) with tempered blue-grey mill scale peeking through. Sculpt character INTO the material with lightly directional burnishing, soft, wide forklift drag scuffs, a handful of thin hairline grazing scratches, trace islands of smooth worn nickel and faint abraded machine oil streaks. Slightly darker cool wear. The wear is understated and low contrast, survives reduction to 256px, subtly brushed and polished with use. The visual priority is a quiet broad mid-light field for small glowing amber actors to read on. Industrial, tactile, beautifully art-directed hard sci-fi. Seamless repeat, all four edges match, no edge darkening. Flat unlit diffuse base color only, uniform value across all corners, NO specular highlights, reflections, baked light, shadows, perspective, framing or gradients. No seams, divisions, tiles, panels, rivets, trim, grooves, holes, stickers, text, stripes, symbols, rust spots, brown, rocks, people, scenery, machinery, or objects. Just the bare cool steel material.

</details>

## The rule

**Look at the real picture, fix what you see, keep one system.** The picture is the game's own
renderer, lights and post at the gameplay camera — not a Blender studio render, not a receipt.

## Routes

| Work | Go to |
|---|---|
| Any ship body (player, NPC, traffic, faction variant) | [`tools/blender/forge/FORGE.md`](../../tools/blender/forge/FORGE.md) — the one kit, look bar and publish command. No ship is built any other way. |
| Stations, places, props, wrecks, rocks | Until Forge covers them: keep each asset's existing builder, but meet the FORGE.md look bar (plan silhouette, three values by default, manufactured surfaces with designed rather than noisy wear, nothing floating) and review with `scripts/fleet-look.mjs --files=places/<file>.glb`. |
| The vibe: lighting, shadows, grade, bloom, how every surface answers light | [`LOOK.md`](LOOK.md) — one owner (`src/data/lookMoods.js` + `src/render/look.js`), per-sector moods, and `scripts/look-bench.mjs` to judge a number by the picture. |
| Runtime look (material response per asset) | `src/render/` — `authoredMaterialProfiles.js`, `illustratedSurface.js`, `post/postPresentation.js`, `src/data/sectorVisualProfiles.js`. Change the shared layer when the defect is shared. |
| VFX (plumes, impacts, beams, trails) | [`VFX_TECHNIQUE_STANDARD.md`](VFX_TECHNIQUE_STANDARD.md), then [`VFX_LIFECYCLE_STANDARD.md`](VFX_LIFECYCLE_STANDARD.md). Runtime owners, light pools and the add-a-family checklist: [`VFX_SYSTEMS.md`](VFX_SYSTEMS.md). No soft square/disc stands in for an object; distant stars are the only exception. |
| Portraits / concept art | `assets/portraits/AGENTS.md`; `assets/concept/` is reference only |
| **Authored 2D images (generated, cleaned, shipped as pixels)** — **owner ruling 2026-10-03: use them anywhere they look better than code-drawn 2D.** | A generated image is a first-class way to make planets, rock and ice surfaces, debris and effect sprites, trim sheets and livery decals, sky and dust, UI backdrops, plates, portraits, props and paperwork. Procedural drawing stays only where it beats a picture (things that must animate, scale or respond to game state). The working pattern is the one already used for `assets/ui/generated/<set>/` and `assets/background/quiet-planets.png`: a style-bible prompt per set, transparent or additive-on-black output, a `manifest.json` beside the set (generator, date, prompt, per-file subject, sha256, alphaFromSource), WebP/KTX2 export, an id→file map with a fallback to today's look, and a look at the real picture at the gameplay camera and at 32/64 px. Where this contradicts an older "no decals / no noise / reference-only" line (FORGE.md rules 3 and 6, the spacepunk markings README), this ruling wins; the surviving rules are in FORGE.md rule 6. **The working loop, the tools and every trap: [`tools/art/IMAGEGEN.md`](../../tools/art/IMAGEGEN.md). A generated image counts only when the live game loads it; concept art nothing loads is not a deliverable.** |

## Seeing the picture

```
node scripts/fleet-look.mjs --file=<release path or any .glb> --views=inspect,close,top   # one model, live pipeline
node scripts/fleet-look.mjs --fleet --views=close                                         # every live hull, contact sheet
node scripts/flight-look.mjs [--ship=ship_<id>]                                           # real New Game flight
node scripts/look-bench.mjs [--moods=…] [--vary=patches.json] [--cost]                    # the Look: moods x hulls, one sheet
node scripts/foundry-bench.mjs [--view=<name>] [--list]                                    # the staged Foundry: walls, doors, train, crane, in the hall's real light, no game
```

`SF_GL=d3d11` in front of `fleet-look` / `flight-look` shoots on the machine's real GPU (seconds
per frame) instead of the software rasterizer. `look-bench` uses the GPU by default.

Open the PNGs yourself. `close` is the chase camera at close zoom (the ship ≈ 450 px); `chase` is
the default 144 WU framing. A still is a working tool, not a deliverable: delete stale ones.

## What "done" means

A model is done when, at the gameplay camera, nothing obvious is wrong (floating parts, clipped or
z-fighting details, blown or muddy values, noisy surfaces, an unreadable silhouette), it is
unmistakably its job, and it holds its own next to the best hulls in the fleet. Technical validity
(the loader contract, manifests, packages, tests) is necessary and is automated by the publish
tools; it never substitutes for looking.

## Performance

Optimise cost without removing authored visuals: shared textures, one draw per material, honest
LODs, culling. Forge hulls use six shared texture images for the whole fleet.

What the shipped tree actually costs, what was wasting a third of the retail payload, and why the
asset layer is **not** where the frame time goes is recorded in the
[performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md) (the 2026-10-27 asset performance program
lives in git history).
Census and gates: `npm run perf:assets`, `npm run check:asset-census`,
`npm run check:render-package-encoding`.

## Older documents

`VISUAL_ASSET_PRODUCTION_STANDARD.md`, `ADVANCED_MODEL_TECHNIQUE_CONTRACT.md`,
`MODEL_ADVERSARIAL_REVIEW_WORKFLOW.md`, `FLYABLE_SHIP_WORKFLOW.md`, `AGENT_PROMPTS.md`,
`TEMPLATES.md` and the `.grok` material-truth skill are **reference only**. They are no longer gates
and never apply to Forge ship bodies. Useful craft ideas in them (chamfer every hard edge, recesses
read darker than casings, detail the camera cannot see does not count) are already in FORGE.md.
