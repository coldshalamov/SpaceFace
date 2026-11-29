# TUNE-3 — starter guns kill fodder fast again; the sail keeps its long-range identity

Seat: DeepSeek V4.1 Flash (cursor). Small data fixes with tests. Commit each alone (stage only your own
hunks). RECEIPT.md with RAW output.

1. Fodder HP. SWARM-TRUTH-1 raised Swarm fodder (src/data/swarmFeelProfile.js `fodder.hullMult` 0.45,
   `fodder.minHull` 20) so one stray 14-damage light cook-off no longer kills a Wasp. Side effect found by
   review: shots-to-kill doubled (autocannon 1 -> 2, pulse laser 2 -> 3, bank stream 3 -> 5); kills per
   heat bar roughly halved. The owner's Swarm is Crimsonland-fast: starter guns must still pop fodder.
   Set fodder so hull is 15-17 (survives one 14-damage cook-off, dies to ONE 18-damage autocannon round):
   adjust hullMult/minHull accordingly (Dart may stay slightly lower but above 14). Update the fodder TTK
   test (it reads the runtime hull floor) and add assertions: Wasp/Zealot/Dart hull > 14 and autocannon_s
   one-shots Wasp; pulse laser <= 2 shots.
2. Sail travel identity. After TUNE-REDS-1 the sail drive travels at 190 and fights at 165, undercutting
   its "long-range cruise" identity (it had 330 travel under SWARM-TUNE-1). Restore a sail travel ceiling
   clearly above the other drives' cruise (target ~300) in src/core/flight/propulsionCatalog.js / the
   authored travel ceiling, keeping combat speed; update test/travel-drive.test.mjs fixture only for the
   sail entries (explain in the receipt).
Run test/swarm-causality.test.mjs, the fodder TTK test, test/travel-drive.test.mjs, test/travel-latch.test.mjs
and `npm run check:sim`.
