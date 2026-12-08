# fh2-gap-profile-stats-strip: The title shows your best round, best combo and best build

- **Player gets:** A small stencil strip on the title: Best round, Best combo, Best build, Runs. It updates after every Run Over.
- **Feel / skill / environment:** Feel: your history is yours. Skill: records mark mastery over time. Environment: none.
- **Design call:** Profile gets `stats: {bestRound, bestCombo, bestBuild, runs}` saved with a migration (default zeros, version bump). Run Over writes it through the one profile owner. The strip uses the existing stencil title type and is hidden when runs is 0.
- **Build:** 1. Add stats and migration in the profile owner. 2. Run Over writes the record. 3. Title strip render. 4. Test migration and write.
- **Files:** `src/save/profileSettings.js`, `src/ui/screens/mainMenu.js`, `src/ui/screens/statistics.js`, `test/gap-profile-stats-strip.test.mjs`. **Lane:** screens
- **Deletes:** The kill-record display the earlier plan removed; nothing replaces it but this strip.
- **Done means on:** Title on the default launch after any run.
- **Check:** `node --test test/gap-profile-stats-strip.test.mjs`; `node scripts/ui-bench.mjs --shot=title`
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-profile-keys-one-owner, fh2-look-screens-run-over-best-moment
- **Wave:** 3
