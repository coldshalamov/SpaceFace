# fh2-look-bodies-wear-by-class: One wear number per body class: wrecks heaviest, civil none

- **Player gets:** A raider looks battered, a trader looks clean, a wreck looks burnt out, a Foundry crate looks hauled, a yard station looks soot-stained and a civil port stays clean.
- **Feel / skill / environment:** Feel: class by condition. Skill: read who is dangerous and who is safe at a glance. Environment: wrecks and props share one wear language.
- **Design call:**
  - Advisor call 2: one directed-wear sheet for the player, raiders, wrecks and Foundry props; Helios civil hulls stay clean. Wear is hardship, so the order is the design and the exact values are set once here (sheet content lives in directed-wear-sheet).
  - Full table WEAR_BY_CLASS (strength 0 to 1): wreck 0.90, boss 0.85, outlaw station 0.80, hostile heavy (heavy and capital tier) 0.75, yard station 0.70, hostile fodder and mid 0.65, Foundry prop 0.55, player 0.45, friendly military 0.20, civil trader 0, civil station 0. Every body class in the game maps to one of these eleven; unmapped falls to hostile fodder for hostiles and civil trader for team 2.
  - Source of the old numbers: `palette.wear` is read at partsLibrary.js ~14454, ~14477, ~20037, ~20104 and ~20282 and is derived from the per-personality `grime` in PAINT_PROFILES (src/data/palettes.js ~160). After this job `palette.wear` comes ONLY from WEAR_BY_CLASS via `wearClassFor(entity)`; the grime-to-wear derivation line is deleted (git grep "grime" to find it); `grime` stays as the paint-dirt colour channel.
  - Applies the sheet from directed-wear-sheet to wrecks, Foundry props, bosses and stations; the player and raiders already have it.
- **Build:**
1. WEAR_BY_CLASS and `wearClassFor(entity)` in src/data/palettes.js.
2. Apply at hull admission where the stencil payload is set (partsLibrary.js), replacing the grime-derived wear.
3. test/wear-by-class.test.mjs: all eleven classes present; order wreck > boss > outlaw > heavy > yard > fodder > prop > player > friendly military > civil; civil trader and civil station are 0.
- **Files:** src/data/palettes.js, src/render/partsLibrary.js, test/wear-by-class.test.mjs. **Lane:** render
- **Deletes:** The grime-to-wear derivation in the palette resolve (the per-hull ad hoc wear numbers).
- **Done means on:** Always on.
- **Check:** node --test test/wear-by-class.test.mjs; world-stills foundry-r12-t700 opened.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-directed-wear-sheet
- **Wave:** 2
