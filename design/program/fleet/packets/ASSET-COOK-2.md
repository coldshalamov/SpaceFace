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

## Lead review (2026-11-30 07:20): stopped; four families reverted; how to continue
HungerG cooked ~20 families and logged each "identical to eye". Measured, four were not, and are reverted
(a73cbdd91b, 7928c19367): **scissorwake, red_kite, helios_span_dmc** lost their engine plume, and **scissorwake,
kilnback** shifted tint (arms/tanks went bright yellow). Causes found:
- The cook drops node `extras` on the nodes it rebuilds. `LOD0_HOOK_DRIVE_CORE` loses
  `{"spaceface":{"drive":"core"}}` — the runtime's plume anchor — so the engine plume disappears. It also renames
  merged nodes (`..._Beacon_Amber` → `..._Lights_Amber`). Every node's name and extras must survive a cook.
- Tint into COLOR_0 is not colour-exact for some material pairs (kilnback, scissorwake). Check the product
  baseColor × vertex colour against the original factor per primitive before accepting a family.
Kept (measured identical): Drifter, Kestrel, salvage-cutter, repair-tender, helios-cradle, mule, survey-pin, ranger,
Towline, volatiles_tanker, helios_lark, yard_tug, ilex_ark, sable_patchwork, mothlight, pallet_jack, last_argument,
atlas, helios-span base/mts/reach (their family commit was reverted together with dmc).
The unverified batch in flight when stopped (apron-shuttle, ceres-breaker, helios-arclight, inspection-cutter,
ore-barge, prospector-skiff, rescue-lifter, scrap-sweeper, stormshift-receiver) is saved, not landed:
`.devshots/fleet/runs/ASSET-COOK-2.hungerg.2026-11-30T10-18-17/ASSET-COOK-2.unverified-batch.patch`.

Required from now on, per family, before its commit:
1. `python .devshots/asset-cook-2/drift-check.py <every sheet>` — any plume drop or |dRGB| > 3 is a fail; open
   every sheet anyway.
2. Stage `assets/ships/parts/parts_manifest.json` and the motion bank with the family; after the commit run
   `node scripts/audit-render-package-freshness.mjs` — no newly stale package.
3. If the family is in `src/data/wreckHulkCollision.js` QUALIFIED_RELEASES, re-measure it
   (`node scripts/model-truth-census.mjs --only=<id> --update-selected`, compare to the committed row, then restore
   the committed census) and update its release hash, or its wrecks silently lose fitted collision (778ec44c16).
4. A shared-service OpenCode seat keeps running after its client is killed; see the lead's memory note
   on `/api/session/<id>/interrupt`.
