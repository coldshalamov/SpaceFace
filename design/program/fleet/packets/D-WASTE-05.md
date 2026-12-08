# D-WASTE-05 — BATCH: damage numbers have one setting that starts ON, and a pilot who turned them off in an old version keeps them off

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 20 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #43 and #7 (design/program/waste/20-semantic-duplicates.md F4; design/program/waste/README.md). Finding #33 (arrangement tempo, design/program/waste/14-audio-presentation-localization.md F5) was dropped from this packet: its fix edits src/audio/audioSystem.js, which queued packet D-FH2-FIXSOON-B11 owns, and fixing only scoreDirector.js and stuntScore.js would leave the third hard-coded copy disagreeing with the data file.

Changes: one job below, built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: the job LANDED or REVERTED with the refuter's reason; its named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) prints sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb. Also report: `git grep -n "showDamageNumbers" -- src` now prints only the migration function.

Budget: 35 minutes.

## Job 1 — waste-damage-numbers-one-key: damage numbers read one setting, the one the Settings screen writes, and it starts ON
Files: src/core/defaultSettings.js, src/core/graphicsProfileBootstrap.js, src/save/saveSystem.js, src/save/profileSettings.js, src/ui/floatingText.js, src/ui/screens/settings.js, src/ui/orrery/settingsPreview.js, test/damage-numbers-one-key.test.mjs (new), test/pro-15-settings-row-ownership.test.mjs, test/ovh-06a-camera-discipline.test.mjs, test/w2a-profile-settings-roundtrip.test.mjs, test/weak-point-critical-feedback.test.mjs
Lead's design call (made, do not re-decide): ONE key, `settings.gameplay.damageNumbers`, default ON. Today there are two: root `settings.showDamageNumbers` (default true, defaultSettings.js:10) and `gameplay.damageNumbers` (default false, defaultSettings.js:60, the one the Settings toggle writes). floatingText drops a number if EITHER says false (floatingText.js:721-722, :838-839), so a legacy `showDamageNumbers:false` can never be undone from Settings.

Code changes (anchors are today's lines; re-read before editing):
1. src/core/defaultSettings.js: delete `showDamageNumbers: true,` (:10); at :60 set `damageNumbers: true,` and rewrite the OVH-06a comment above it to say damage numbers are on by default and the toggle turns them off.
2. src/core/graphicsProfileBootstrap.js: add beside migrateCaptureDefaultProfile (:46), same style, mutate-and-return, `if (!isPlainObject(settings)) return settings;`:
   ```js
   // One damage-numbers key. The old root `showDamageNumbers` (default true) is read once: only a
   // legacy FALSE (the one non-default value) with no gameplay.damageNumbers of its own becomes
   // gameplay.damageNumbers:false. The legacy key is then deleted, so it can never veto again.
   export function migrateDamageNumbersProfile(settings) {
     if (!isPlainObject(settings)) return settings;
     if (Object.prototype.hasOwnProperty.call(settings, 'showDamageNumbers')) {
       if (settings.showDamageNumbers === false && !isPlainObject(settings.gameplay)) settings.gameplay = {};
       if (settings.showDamageNumbers === false && typeof settings.gameplay.damageNumbers !== 'boolean') settings.gameplay.damageNumbers = false;
       delete settings.showDamageNumbers;
     }
     return settings;
   }
   ```
   Chain it at the four raw-read sites (it must run on the raw stored bag BEFORE mergeProfileSettings, because after the merge the key is never absent): graphicsProfileBootstrap.js:221 (wrap beside migrateCaptureDefaultProfile), saveSystem.js:1537 (`_loadProfileSettings`), :8415 (`_restoreSettings` saveSettings), :8428 (`_restoreSettings` profile). Import it in saveSystem.js beside migrateCaptureDefaultProfile (:117). A 5th site is wrong: do not add it to sanitizeRestoredSettings.
3. src/save/saveSystem.js:10490: `if (typeof s.gameplay.damageNumbers !== 'boolean') s.gameplay.damageNumbers = true;` (update the comment: default ON; junk gets the shipped default) and add `delete s.showDamageNumbers;` directly above it, so a bag that skipped migration (profileSettingsSnapshot at :10605 sanitizes a clone) still never carries the legacy key.
4. src/save/profileSettings.js: remove `'showDamageNumbers'` from PROFILE_ROOT_KEYS (:26); change the picker at :62 to `damageNumbers: (g) => g.damageNumbers !== false,`.
5. src/ui/floatingText.js: :721-722 become `(!state.settings || state.settings.gameplay?.damageNumbers === false)`; :838-839 become `if (amount <= 0 || state.settings?.gameplay?.damageNumbers === false) return;`; fix the header comment at :4 to name `state.settings.gameplay.damageNumbers`.
6. src/ui/screens/settings.js: RESET_FALLBACKS (:595) `damageNumbers: true`; the row at :1185 reads `g.damageNumbers !== false` (replace the stale OVH-06a comment at :1183-1184 with one line: on by default, floatingText suppresses on `=== false`).
7. src/ui/orrery/settingsPreview.js:640: `!!g.damageNumbers` becomes `g.damageNumbers !== false`.

Tests:
- New test/damage-numbers-one-key.test.mjs, both directions, through the real migration and the real merge: (a) a stored profile `{ showDamageNumbers: false }` with no gameplay key, merged over createGameState settings via the save path (`save._loadProfileSettings()` with a fake storage under 'sf.settings.profile.v1', as test/pro-15-settings-row-ownership.test.mjs does), ends with `gameplay.damageNumbers === false`, no `showDamageNumbers` anywhere on state.settings, and a floatingText damage spawn is suppressed; (b) `{ showDamageNumbers: true }` and `{}` end ON, legacy key gone; (c) `{ showDamageNumbers: false, gameplay: { damageNumbers: true } }` ends ON (the pilot's visible Settings choice wins, legacy key deleted); (d) `{ showDamageNumbers: true, gameplay: { damageNumbers: false } }` ends OFF; (e) a fresh createGameState has `gameplay.damageNumbers === true` and no root `showDamageNumbers`; (f) saved profile written back contains no `showDamageNumbers` (read the JSON back from storage); (g) toggling off in Settings then reloading stays off even if the legacy key is re-injected into storage as `true`.
- test/pro-15-settings-row-ownership.test.mjs (~:125-132): the "fresh profile shows damage numbers OFF" test becomes ON (`damageNumbers === true`, rename it); its persistence test must turn the value OFF (the new non-default) and assert it survives the next launch. Say in the commit message that the old rule (default OFF, OVH-06a) is replaced by the owner's new call.
- test/ovh-06a-camera-discipline.test.mjs (~:150): default is `true`; toggle to `false` and assert it holds.
- test/w2a-profile-settings-roundtrip.test.mjs: drop `showDamageNumbers` from CHANGES.root (:120), set CHANGES.gameplay.damageNumbers to `false` (the non-default now), keep the final key-list assertion green.
- test/weak-point-critical-feedback.test.mjs (:198): replace the `{ showDamageNumbers: false }` case with `{ gameplay: { damageNumbers: false } }` only (one case remains; the loop may become a single test).
- Leftover grep: `git grep -n "showDamageNumbers" -- src test docs design/frontend` — every remaining hit is either this job's migration or test, or is fixed in the job's own files; list any hit in a file outside the job in the receipt without editing it (the fixtures in test/fb-hit-confirmation-pip.test.mjs, feel-live-channels, inference-inst-14, w1-law-one-story set a harmless extra key and stay). Never edit a saved fixture JSON.
- Known consequence to put in the receipt, not to fix: every existing profile already stores an explicit `gameplay.damageNumbers:false` (the old default was written back on every save), so those pilots stay OFF until they flip the toggle; only fresh profiles and legacy-key-only profiles change. Do not add a version stamp.
Checks: `node scripts/test-kit/own-tree.mjs --own=src/core/defaultSettings.js,src/core/graphicsProfileBootstrap.js,src/save/saveSystem.js,src/save/profileSettings.js,src/ui/floatingText.js,src/ui/screens/settings.js,src/ui/orrery/settingsPreview.js,test/damage-numbers-one-key.test.mjs,test/pro-15-settings-row-ownership.test.mjs,test/ovh-06a-camera-discipline.test.mjs,test/w2a-profile-settings-roundtrip.test.mjs,test/weak-point-critical-feedback.test.mjs -- node --test test/damage-numbers-one-key.test.mjs test/pro-15-settings-row-ownership.test.mjs test/ovh-06a-camera-discipline.test.mjs test/w2a-profile-settings-roundtrip.test.mjs test/weak-point-critical-feedback.test.mjs test/graphics-profile-bootstrap.test.mjs test/fb-hit-confirmation-pip.test.mjs` (plus up to 4 more tests found by `git grep -l "floatingText\|profileSettings\|defaultSettings" -- test`); `node --check` on each src file; check:sim:quick through game-lock (exact hash above).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).
Rules the job carries: a delete greps for leftovers (imports, tests, docs that name it); a behaviour change that a test pins updates that test in the same commit; the new migration function has a consumer (the four chained sites) and a test that fires it.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, src/audio/audioSystem.js, design/program/engine/replays, and anything outside the job's files.
