# fh2-content-first-hour-profile-keys-one-owner: Every new first-hour save key has one owner and an old save still loads

- **Player gets:** Nothing visible. Saves made before this hour was built keep loading, and every new counter (runs started, feats, unlocks, episodes cleared, lessons done) starts at a sane default.
- **Feel / skill / environment:** Feel: trust, your progress is never lost. Skill: earned marks persist across runs and across both doors. Environment: none.
- **Design call:** One table, one normalizer, no per-job migrations. `src/data/firstHourProfileKeys.js` (new, frozen) lists rows `{ key, store, default }` where `store` is `crucible_meta` (the Swarm meta record `sf.save.crucible_meta`, owned by `survivalRecords.js`), `mission_save` (the mission whitelist in `missions.js`) or `profile` (`src/save/profileSettings.js`). Seed rows now: `crucible_meta.runsStarted` = 0 (counts runs begun; `one-press-play` reads it), `crucible_meta.verbsDone` = `{ rope: 0, throw: 0, tab: 0, tk: 0 }` (read by `swarm-returning-pilot` and `adventure-returning-pilot-skip`), `mission_save.episodes` = `{}` (read by the episode runner). Every other first-hour job adds only its own row. The normalizers in `survivalRecords.js` and `missions.js` fill every missing row from the table on load, drop unknown shapes to the default, and never throw. No save version bump is needed because every row is additive with a default; if `src/data/saveVersion.js` rules say an additive key needs a bump, bump once here and append the one `{from,to,fn}` in `migrations.js` that stamps the defaults.
- **Build:**
  1. Create the table with the three seed rows and a pure `applyFirstHourDefaults(store, record)` helper.
  2. Call it from the `crucible_meta` normalizer in `survivalRecords.js` and from the mission-save whitelist loader in `missions.js` (one hunk each; commit only your hunks).
  3. Test: a `crucible_meta` record and a mission save in their pre-change shapes load with every default present; a garbled value falls back to its default; a second load is a no-op.
- **Files:** `src/data/firstHourProfileKeys.js`, `src/systems/survivalRecords.js`, `src/systems/missions.js`, `test/first-hour-profile-keys.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** every load of the Swarm meta record and every Adventure save on the ordinary route.
- **Check:** `node --test test/first-hour-profile-keys.test.mjs`; `npm run check:save-schema` if the schema doc moves; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
