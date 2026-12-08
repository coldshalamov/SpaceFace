# fh2-converge-save-survives-the-deletes: An old save loads after every delete in this wave

- **Player gets:** A pilot's old save (with a Rerolls rank, retired hangar tracks, photo settings and an old profile) loads into the new build without a prompt, a crash or a lost bounty.
- **Feel / skill / environment:** Feel: nothing you earned is lost. Skill/environment: none.
- **Design call:** Save continuity across the converge deletes. Uses the fixture ladder from `fh2-engine-boot-save-input.32` (Glob `test/fixtures/saves*` for the ladder and its loader). Add a fixture save written before this wave carrying: `hangar.ranks.rerolls = 3` plus the five retired tracks, a settings blob with the old photo-filter key, an Adventure profile with an unfinished Tethys heist, and any removed simCore flag keys in its stored options. Test: it loads, the hangar bounty is unchanged, the ranks stay as service marks, the heist offer survives, unknown keys are ignored not thrown on.
- **Build:**
  1. Glob the ladder and copy its loader pattern.
  2. Write the fixture and `test/save-survives-converge-deletes.test.mjs`.
  3. If a delete broke a read, fix the reader to ignore the key (never resurrect the flag).
- **Files:** `test/save-survives-converge-deletes.test.mjs`, `test/fixtures/saves/converge-old-save.json`, any reader the test proves needs an ignore. **Lane:** sim
- **Deletes:** none
- **Done means on:** Old saves load on the ordinary route.
- **Check:** node --test test/save-survives-converge-deletes.test.mjs test/save-load-integrity.test.mjs.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-converge-sim-flags-field-arms-delete, fh2-converge-legacy-profile-delete, fh2-converge-photo-mode-way-in, fh2-converge-rerolls-track-retired, fh2-engine-boot-save-input-32-save-chain-fixture-ladder
- **Wave:** 4
