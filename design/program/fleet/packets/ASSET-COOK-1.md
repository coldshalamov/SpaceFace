# ASSET-COOK-1 — collapse duplicate materials offline (doc 23 row R16)

Seat: Neon (3D taste). Offline asset work: scripts under scripts/ (new cook script), the GLBs it rewrites under
assets/**, and the regenerated render-package manifest/census if the pipeline requires it. Do NOT edit
src/render/renderer.js or vfx.js. Stage only your files by exact path (`git add -- <paths>`; never add -A, reset,
restore, stash, checkout -- . or clean; never `git log -S/-G --all`). Commit per family; push; RECEIPT.md with raw
numbers. Never end your turn before the receipt is written. Read design/overhaul/23_BACKEND_PROGRAM.md (scout verdicts)
and .devshots/asset-census/materials.md + report.md first.

## Why
6,727 material slots across 829 GLBs share only 2,104 texture sets: 4,623 (68.7%) are tint-only duplicates. A
hornet is ~41 draws, an Ashline 20 (including 10 tiny Retro thruster parts at 8–160 tris). Draw count and live
shader programs come from material count, and later instancing by kind × material needs few materials per hull.

## Build (one family at a time, starting with the Swarm round-6 cast: hornet, wasp, bruiser, bastion, Ashline, Retro)
1. A repeatable @gltf-transform cook script (`scripts/cook-collapse-materials.mjs`): for each GLB, bake tint-only
   material differences into vertex colour (COLOR_0) or a per-instance-friendly tint channel the existing canonical
   materials already support (read src/render/canonicalMaterials.js / programCanon.js / partsLibrary.js tint handling
   first — the runtime must render the cooked file identically). Merge to 1–3 materials per hull. Weld/merge
   micro-parts that share a material. Keep emissive/accent channels that the Nocturne look needs.
2. Before/after per hull: draw count, material count, programs, triangle count, and a side-by-side render at fixed
   camera angles (use the existing forge/Blender render tooling or scripts/fleet/capture-material-pass.mjs) — OPEN
   the images and confirm the look is the same or better. Any visible drift = keep that hull's old file.
3. Live check once through the game lock (reference scene: `node scripts/fleet/game-lock.mjs run -- node
   scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=3 --out=.devshots/director/polish/asset-cook-1`):
   draws median and programs-after-veil vs .devshots/director/polish/clock-after/summary.txt (quote ship counts).
Gate: draws per hull down ≥50% for cooked hulls; zero visible drift in the side-by-sides.
