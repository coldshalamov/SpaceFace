# ASSET-COOK-2 — the rest of the fleet draws in fewer pieces (doc 23 R16, continued)

Seat: HungerG (OpenCode, 3D). Files: assets/ships/** GLBs and their release/render-package copies for the families you
cook, the regenerated manifests (assets/ships/parts/parts_manifest.json, assets/ships/release/release_manifest.json,
assets/ships/render-packages/pilots.json, src/render/renderPackageManifest.js), scripts/cook-collapse-materials.mjs
(only to extend it), and the tests that pin those families' material splits. Not: src/render/*.js other than the
generated renderPackageManifest.js; other workers are editing the renderer.

## Why
Every separate material in a ship file is a separate draw call, and draw submission is a large part of the main
thread's frame on the owner's laptop. ASSET-COOK-1 (receipt: .devshots/fleet/runs/ASSET-COOK-1.neon2.*/RECEIPT.md;
commits a6a5ec350a, 9347443235, 39316098e9, f6b6c6b254, e3b13c0847) collapsed tint-only duplicate materials offline
for the round-6 Swarm cast (Ashline, Retro, Bastion, Wasp, Hornet): −50 % GLB draws, −65–74 % live enemy draws, zero
visible drift (checked side by side). 68.7 % of all material slots across the game's 829 GLBs are tint-only
duplicates (doc 23 "Scout verdicts"). The pipeline is `scripts/cook-collapse-materials.mjs`.

## Do
1. Census: list every ship family the game can show (other Swarm rounds' enemies incl. jackal, lancer, champions and
   bosses; the player hulls incl. Kestrel; Adventure traffic incl. Atlas, Warden, freighters) with material count,
   primitive count and how often it appears on screen. Cook the highest draws × frequency first.
2. Per family: run the cook, rebuild its release GLB and render package, regenerate the manifests, and prove zero
   visible drift: before/after renders of each hull side by side (the ASSET-COOK-1 receipt names the tool and views it
   used: `SF_fleetLook` inspect + close) — open every PNG and look; any colour, metal, canopy, emissive or
   silhouette change means that family is not done.
3. Commit one family per commit by exact paths.

## Check (all required)
- Per family: the side-by-side PNGs opened and identical to the eye; the family's tests pass (rewrite assertions that
  pin the old material split, saying so).
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18 after your last family.
- `npm run check:backend` (takes the game lock itself — do not wrap) — programs after veil / on glass not worse;
  ship count varies per run, report it.
- `npm run check:sim`: top-level "sha256" equals "baselineSha256".
Receipt: the census table, per-family before/after draws, the PNG paths you looked at.
