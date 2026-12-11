# fh2-wire-bbo-24-deep-space-dead-exports: the deep-space address file keeps only what screens call

- **Player gets:** nothing visible; catalog row 24/25 (dead modules) loses its last big unreached file section.
- **Finding at HEAD:** `src/core/deepSpaceAddress.js` is 658 lines. Only `resolveDeepSpaceAddress` and `formatAddressLabel` have an importer under `src/` (`src/ui/map/mapNavContext.js`, `src/render/velocityLanguage.js`). These exports have none: `DEEP_SPACE_ADDRESS_SCHEMA`, `GRATICULE_TICK_WU`, `GRATICULE_MAJOR_WU`, `ADDRESS_KIND`, `DEFAULT_SECTOR_RADIUS_WU`, `RECOVERY_ANCHOR_KINDS`, `RECOVERY_VERBS`, `sectorCallSign`, `graticuleTicks`, `resolveRecoveryVerbs`, `resolveDeepSpaceReadout` (the "head back to X" recovery targets).
- **Design call (lead, 12-10):** DELETE them. The one terrain chart (owner 12-10) owns recovery and graticule reading; this file is not a second path to it. Re-check each name with `git grep -w <name> -- src` before deleting: a name that gained a `src/` importer since this brief stays. Keep an internal helper only if a kept export calls it.
- **Also:** in the same file delete any code that only the removed exports reach. Rewrite `test/deep-space-address.test.mjs` to cover only what remains (delete the cases for removed exports, with a one-line reason in the commit message).
- **Files:** `src/core/deepSpaceAddress.js`, `test/deep-space-address.test.mjs`, `test/map-nav-context.test.mjs` (only if it imports a removed name). **Lane:** sim
- **Done means on:** the map's nav context still prints the same address label (`node --test test/map-nav-context.test.mjs` unchanged).
- **Check:** `node --test test/deep-space-address.test.mjs test/map-nav-context.test.mjs`; `npm run -s check:sim:quick` twice, same hash (replay-exact). Tier 1.
- **Budget:** 40 minutes. **Seat:** lane
