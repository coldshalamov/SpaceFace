# Station contacts wear their own people's faces (built-but-off row 28)

Risk tier 2. Budget 60 minutes. Manager note: implement now, in this run. Do not stop at a plan.

## The gap
`src/data/localPortraits.js:42` has `CULTURE_FACES_SHIPPED = false`. While it is false, every station draws a role-pool face and
the eight culture pools (coreborn, beltborn, released, pitborn, vael, homesteader, choir, understory; eight faces each) never
show. `assets/portraits/cultures/` holds only `manifest.json`. No job covered this row; it was uncovered in the built-but-off
catalog (row 28).

## The design call (made)
Ship the faces. Generated art is the game (owner ruling 2026-10-03). Do not delete the pools.
1. For each culture run `python tools/art/culture_portrait_briefs.py <culture> <prompts-dir>` and generate the two-up sheets
   with the image seat, using the existing role portraits in `assets/portraits/` as the style reference the prompt names.
   Cut with `tools/art/cut_portraits.py` to `assets/portraits/cultures/<culture>_NN.jpg`, NN = 01..08. Record each with the
   script's `record` verb into `assets/portraits/cultures/manifest.json`.
2. Look at every face at 64 px and at full size (open the files). Regenerate any that is unreadable or off-style. One round.
3. In the same commit set `CULTURE_FACES_SHIPPED = true` and then delete the flag: `localPortraits.js:146` reads the pool
   directly; `scripts/check-asset-reachability.mjs:23,119` and `test/culture-portraits.test.mjs` drop the flag and assert the 64
   files exist.
4. If the image seat cannot produce a pool, ship the pools that exist, leave the other cultures falling back to the role pool
   through `STATION_CULTURE` (remove only those cultures' mapping), and name the missing ones in the commit message. Never
   leave the flag as an off switch.

## Where the player meets it
Any station's contact list and dialogue card on the default launch (`localPortraitForContact`, called by the station contact
screens). Check one still with `node scripts/ui-bench.mjs --shot=<a station contacts screen id>` at Helios (coreborn) and
a Beltborn station, open the PNG.

## Files
src/data/localPortraits.js, scripts/check-asset-reachability.mjs, test/culture-portraits.test.mjs,
assets/portraits/cultures/, assets/portraits/manifest.json
