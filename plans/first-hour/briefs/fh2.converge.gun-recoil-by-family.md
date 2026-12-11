# fh2-converge-gun-recoil-by-family: Every gun kicks the hull by what it is, not by what its id spells

- **Player gets:** The Hose no longer kicks like a rifle, and the Thump and Boom guns kick the ship hard. Each gun family has its own recoil feel in the hull's micro-motion.
- **Feel / skill / environment:** Feel: the gun you picked is felt through the ship, every shot. Skill: heavy guns demand a braced hand. Environment: unchanged.
- **Design call:** Converge queue row 4 (`og.gun-hull-recoil`, corrected from ON to FINISH). `resolveRecoilClass` (`src/render/shipMicroMotion.js:565-580`) guesses a class from substrings of the weapon id (so the Hose gets "light"). Replace it with `gunFamilyOf(weaponId)` from `src/data/gunFamilies.js:106` mapped to the existing `RECOIL_DEFS` keys: `hose` light, `pew` light, `needle` medium, `burn` beam, `flame` beam, `thump` heavy, `boom` explosive, `trick` light; a null family falls to light. Amplitudes in `RECOIL_DEFS` do not change. Judge by two stills of the hull kick, not by numbers.
- **Build:**
  1. Add `RECOIL_CLASS_BY_FAMILY` beside `RECOIL_DEFS`; rewrite `resolveRecoilClass` to read it.
  2. Delete the substring ladder.
  3. Add `test/gun-recoil-by-family.test.mjs`: every id in `GUN_FAMILY_BY_WEAPON_ID` resolves to a defined class, and the Hose resolves to light.
- **Files:** `src/render/shipMicroMotion.js`, `src/data/gunFamilies.js` (read-only import of `gunFamilyOf`; no edit to that data file), `test/gun-recoil-by-family.test.mjs`. **Lane:** render
- **Deletes:** The id-substring recoil guess.
- **Done means on:** Firing any gun in flight kicks the hull by its family.
- **Check:** node --test test/gun-recoil-by-family.test.mjs test/ovh-08a-gun-families.test.mjs; node --check src/render/shipMicroMotion.js.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-micro-motion-offsets
- **Wave:** 2

2026-12-11: CX-codex-manager-render reverted: the requested mapping only changes barrel stroke and fin heat; hull recoil is already owned separately by feel.js. Replan the hull requirement against that live owner.
