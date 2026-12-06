# audio-save.save-keys-one: one storage-key table for saves, shared by core, shared store and Electron

Lane SAVE | stage 1 | first hour | priority: after audio-save.save-autosave-constants | 2 h | movesSim: no (check:sim stays 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e) | dependsOn: audio-save.save-autosave-constants

## QUESTIONS FOR THE LEAD

1. Packaging. The job file list leaves out package.json, but Electron cannot read the table without it. `package.json` `build.files` (line ~840-860) is an exact allowlist of what ships in the asar. `scripts/lib/playerSaveStore.cjs` will `require('../../src/save/storageKeys.json')`, and that path is not packaged (`build/web/**` holds hashed bundles, not `src/`). `test/electron-security-contract.test.mjs` (~line 62-84, "ships the relative require closure of main.cjs") fails on any required file missing from `files`, `.json` included. DEFAULT (builder proceeds on this): add `"src/save/storageKeys.json"` to `package.json` `build.files`, and add the same string to the three pinned copies of that list: `test/electron-security-contract.test.mjs` (the exact list at ~40-60), `test/electron-launcher-reliability.test.mjs` (~316, a required-module loop; add it only if that loop is meant to cover it, otherwise leave) and `scripts/lib/releaseSoakContracts.mjs` (~588, strict overlay inputs; do not add, the JSON is a plain source file). `scripts/check-electron-dependency-drift.mjs:65` deep-equals an already-stale list (it has no autoUpdate.cjs or releaseIdentity.cjs); leave it alone. The extra files are named here, so no further ask is needed. If the lead refuses: ship the table as a second copy in `scripts/lib/`, which defeats the job, so the default stands.
2. Literal copies outside the job's file list. These also hold the keys: `src/save/saveSlotIdentity.js:7-9`, `src/core/graphicsProfileBootstrap.js:9`, `src/systems/achievements.js:44`, `src/systems/survivalRecords.js:78`, `src/core/simLaneMain.js:264-266,172,284`, `src/ui/screens/mainMenu.js:48` and `saveLoad.js:51-52` (the last two die in ui-screens.save-index-consumers). DEFAULT: leave them untouched; the new test lists them as known literals so the next job can move them. They are not "copies of a prefix to generate", they are whole-key constants, and all of them are covered by the pinned key list in the test.

## What the player gets

Nothing visible. Every save, quick save, autosave, backup and settings profile loads exactly as before. The gain is that a future change to key naming happens in one place, so the browser store, the Electron store and the in-game save code can no longer drift apart (a drift would mean a save in one launcher invisible in the other).

## What exists today (verified on HEAD)

Four copies of the same grammar:
- `src/save/saveSystem.js:157-158` `LS_PREFIX='sf.save.'`, `INDEX_KEY=LS_PREFIX+'index'`; `:175` `RECOVERY_PREFIX='sf.recovery.'`; `:178,180` `AUTOSAVE_RECOVERY_KEY`, `OLDER_AUTOSAVE_KEY=RECOVERY_PREFIX+'index'` (reserved on-disk name, never rename). About 70 uses of the three constants (`git grep -n "LS_PREFIX\|RECOVERY_PREFIX\|INDEX_KEY" -- src/save/saveSystem.js`). Imports `PROFILE_SETTINGS_KEY` from graphicsProfileBootstrap.js (`:110`).
- `src/save/saveStoreGeneration.js:2-3` `LS_PREFIX`, `RECOVERY_PREFIX`; `:32` literal `'sf.settings.'` in the bump filter.
- `src/save/sharedPlayerStore.js:4` `SHARED_PLAYER_STORE_INDEX_KEY='sf.save.index'`; `:28` `KEY_RE=/^(sf\.save\.[A-Za-z0-9._-]+|sf\.recovery\.[A-Za-z0-9._-]+|sf\.settings\.profile\.v1)$/`; `:40-43` `SAVE_PREFIX`, `RECOVERY_PREFIX`, `SAVE_TOMBSTONE_PREFIX` (= `sf.save.deleted.`), `RECOVERY_TOMBSTONE_PREFIX`; `:105` `isSharedPlayerStoreKey`.
- `scripts/lib/playerSaveStore.cjs:18` `ALLOWED_KEY` (identical regex); `:22` `INDEX_KEY`; `:23-24` `SAVE_KEY=/^sf\.(save|recovery)\.(?!deleted\.).+$/`, `TOMBSTONE_KEY=/^sf\.(save|recovery)\.deleted\.(.+)$/`; `:34` the injected localStorage-dump source with three `startsWith` literals; `:112-113` `playerStoreHasSaves`; and eight more write-path sites that the first draft missed: `:224` (`sf.${tombstone[1]}.${tombstone[2]}` rebuilds a key from the regex capture), `:225`, `:237-238` (`startsWith('sf.save.')`, the `sf.save.deleted.` template and `.slice('sf.save.'.length)`), `:244`, `:249` (`key.replace(/^sf\.recovery\./, 'sf.save.')`), `:261` (`` `sf.save.${slot}` ``) and `:405` (`!key.startsWith('sf.save.')`). `git grep -n "sf\.\(save\|recovery\|settings\)" -- scripts/lib/playerSaveStore.cjs` lists all 12 lines; every one is converted, none is left. Consumers: `electron/main.cjs:43` (require), `scripts/launch.mjs:73`, `scripts/lib/gameServer.cjs:28` (`attachPlayerStore`). Electron has no key strings of its own; it goes through this file.

Every key a shipped build has written (the repo's first commit is the 2026-09-08 snapshot `d5e6728ce2a`, so "introduced" means present in it unless noted):
| Key | Owner | Since |
|---|---|---|
| `sf.save.<slot>` (`quick`, `auto`, `1..n`, any `[A-Za-z0-9._-]+`) | saveSystem.js | d5e6728ce2a |
| `sf.save.index` | saveSystem.js | d5e6728ce2a |
| `sf.recovery.<slot>` (backup of previous generation) | saveSystem.js | d5e6728ce2a |
| `sf.recovery.index` (older autosave generation, `OLDER_AUTOSAVE_KEY`, from CX-009 71d61c10aa9) | saveSystem.js | 71d61c10aa9 |
| `sf.save.deleted.<slot>`, `sf.recovery.deleted.<slot>` (tombstones) | sharedPlayerStore.js, playerSaveStore.cjs | before 2026-11 |
| `sf.save.crucible_meta` | survivalRecords.js:78 | d5e6728ce2a |
| `sf.save.achievements` | achievements.js:44 | 6549d8e49b7 (2026-09-14) |
| `sf.settings.profile.v1` | graphicsProfileBootstrap.js:9, profileSettings.js | 03c0165e142 (2026-10-23) |
On disk each key is `<key>.json` under `player-saves/` (`check-game-playable.mjs:446` documents the 1:1 mapping). No other key family exists: `git grep` finds no non-`sf.` save key in `src`. The `sf.authority.*` and `sf.probe.*` strings are trace/asset ids, not storage.

## The design call (made by the lead and Neon; not reopened)

One table, `src/save/storageKeys.json`, read by ESM (`import T from './storageKeys.json' with { type: 'json' }`, the same form `src/ui/radar.js:62` and `src/data/anvilOrchardBody.js:2` already use) and by CJS (`require`). Shape:
```
{ "savePrefix": "sf.save.", "recoveryPrefix": "sf.recovery.", "settingsPrefix": "sf.settings.",
  "indexKey": "sf.save.index", "olderAutosaveKey": "sf.recovery.index",
  "tombstoneInfix": "deleted.", "profileKey": "sf.settings.profile.v1",
  "slotChars": "A-Za-z0-9._-" }
```
Everything else is derived: `KEY_RE` / `ALLOWED_KEY` = `^(<savePrefix><slotChars>+|<recoveryPrefix><slotChars>+|<profileKey>)$` with dots escaped (`.source` must equal today's literal exactly), both tombstone prefixes, and the dump-source `startsWith` list (build the injected source with `JSON.stringify(prefix)` for each of the three prefixes; the source runs inside the page via `executeJavaScript`, so it stays one string with no `require`). `SAVE_KEY` and `TOMBSTONE_KEY` cannot keep today's `.source` because their `(save|recovery)` group is a family name, not a prefix. Rebuild them as `^(?!<escaped tombstone prefixes>)(?:<savePrefix>|<recoveryPrefix>).+$`-equivalent and `^(<savePrefix>|<recoveryPrefix>)deleted\.(.+)$`, where the tombstone capture group 1 is now the FULL prefix (`sf.save.`), so `:224` becomes `tombstone[1] + tombstone[2]`, and `:249` becomes `key.startsWith(recoveryPrefix) ? savePrefix + key.slice(recoveryPrefix.length) : key` (today's replace is a no-op for non-recovery keys; keep that). Behaviour is pinned by the matrix test, not by `.source`, for these two. Values must be byte-identical to today's.

## Files owned

- `src/save/storageKeys.json` (new)
- `src/save/saveStoreGeneration.js`
- `src/save/sharedPlayerStore.js`
- `scripts/lib/playerSaveStore.cjs` (all 12 literal lines, see above)
- `src/save/saveSystem.js` (only constants at :157-158, :175-180; AFTER the autosave job)
- `test/save-keys-one.test.mjs` (new)
- by the Question 1 default: `package.json` (`build.files` only), `test/electron-security-contract.test.mjs` (the pinned list only)

Not touching: everything in Question 2, `electron/main.cjs`, `scripts/lib/gameServer.cjs`, `scripts/launch.mjs`, all UI screens, `loadingPresenter.js` and the other files the running builders own.

## Steps (each lands alone, game working after each)

1. Create `storageKeys.json`. Convert `saveStoreGeneration.js` (smallest; also replace the `'sf.settings.'` literal at :32 with `settingsPrefix`) and `sharedPlayerStore.js` (KEY_RE, the four prefixes, `SHARED_PLAYER_STORE_INDEX_KEY` stays exported with the same value; delete the local copies). Neither file is in any running builder's list.
2. Convert `scripts/lib/playerSaveStore.cjs`: require the JSON, derive `ALLOWED_KEY`, `INDEX_KEY`, `SAVE_KEY`, `TOMBSTONE_KEY`, the dump source and the literals at :112-113, :225, :237. Add `"src/save/storageKeys.json"` to `package.json` `build.files` (insert right after `scripts/lib/staticCachePolicy.cjs`, before `package.json`) and the same line at the same position in the pinned list in `test/electron-security-contract.test.mjs` (a `deepEqual`, so order matters) in this same commit.
3. Starts after audio-save.save-autosave-constants lands (it edits saveSystem.js trigger/gate code and has staged changes there today; `git status` shows `M ` on the file): re-read saveSystem.js on HEAD, then replace the constants at :157-158/:175-180 with values from the table (`LS_PREFIX`, `INDEX_KEY`, `RECOVERY_PREFIX`, `OLDER_AUTOSAVE_KEY` keep their names so the ~70 call sites do not change). Do not rewrite call sites.
4. Write `test/save-keys-one.test.mjs`; run the checks below.

## Traps

- Saves must keep loading. Do not change any key, regex source, or file-name mapping. A one-character difference in the tombstone regex silently resurrects deleted slots (the reason tombstones exist: `sharedPlayerStore.js:30-39`).
- `OLDER_AUTOSAVE_KEY = sf.recovery.index` looks like a slot named `index` but is deliberate (`saveSystem.js:179`). `isSaveSlotId` in `saveSlotIdentity.js` still excludes `index`; leave it.
- Packaged Electron: if step 2 lands without the `package.json` line, the packaged build crashes at startup on `require`. The security-contract test is the guard; run it.
- JSON import in the sim worker: `sharedPlayerStore.js` and `saveSystem.js` load inside the sim lane. `with { type: 'json' }` already works in the shipping graph (radar.js, anvilOrchardBody.js); `scripts/sync-modulepreload.mjs:32` already skips JSON hrefs. No change needed, but do not add a `modulepreload` hint for the JSON.
- `playerSaveStore.cjs` runs in the Electron main process and in plain node scripts; use `require`, never `import`.
- Release-soak overlays (`scripts/lib/releaseSoakContracts.mjs:588`) freeze `playerSaveStore.cjs` as a host input but cannot freeze `storageKeys.json` that it requires from the real tree. That is acceptable (the table is constant data pinned by the new test); do not add it to that set.
- `electron-launcher-reliability.test.mjs:316` loop covers main-process modules only; leave it. `scripts/check-electron-dependency-drift.mjs:65` is already stale against the real list and is not run by the builder; leave it.
- `sharedPlayerStore.js:213-231,302` already use prefix constants; after the swap they must read the table-derived `SAVE_PREFIX` etc., so only the four constant definitions and `KEY_RE` change there.
- `saveStoreGeneration.js:32` filters on the settings prefix; do not narrow it to the profile key (other `sf.settings.*` rows ride the mirror).
- Keep each file's exports the same (`isSharedPlayerStoreKey`, `isAllowedPlayerStoreKey`, `SHARED_PLAYER_STORE_INDEX_KEY`, ...); 61 test files mention `sf.save.`/`sf.recovery.`, almost all as plain strings that stay valid.

## Tests

Add `test/save-keys-one.test.mjs`:
- every key string in the table equals the literal in the table of "every key a shipped build wrote" above (hard-coded list in the test);
- ESM `isSharedPlayerStoreKey` and CJS `isAllowedPlayerStoreKey` agree on a matrix: `sf.save.quick`, `sf.save.index`, `sf.save.deleted.2`, `sf.recovery.auto`, `sf.recovery.index`, `sf.settings.profile.v1`, `sf.settings.other` (false), `sf.save../etc/passwd` (false), `sf.save.` (false), `sf.saveX` (false);
- the allowlist recipe applied to the table yields a `.source` equal to the pre-change literal quoted in this brief (private regexes are not exported; the test builds the recipe itself and the matrix proves the shipped predicates agree with it); `SAVE_KEY`/`TOMBSTONE_KEY` behaviour is pinned through the two public predicates plus a write-path case in `player-save-store.test.mjs` (an existing tombstone-vs-newer-save test; run it, do not rewrite it);
- the CJS dump source contains every prefix from the table;
- scan `saveStoreGeneration.js`, `sharedPlayerStore.js`, `playerSaveStore.cjs` for the literal strings `sf.save.`, `sf.recovery.`, `sf.settings.`: none outside comments (strip comments first); the known-literal allowlist for Question 2 files is asserted separately so the next job can shrink it.
Pinned tests to rewrite: none delete a name (all existing exports and constant names survive). `test/electron-security-contract.test.mjs` list gets the one new entry (Question 1). `git grep -n "KEY_RE\|ALLOWED_KEY" -- test scripts` finds only `test/player-save-store.test.mjs` (uses the exported predicates) and the CJS itself; nothing else to change.

## Checks

- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with: `test/save-keys-one.test.mjs test/player-save-store.test.mjs test/player-save-store-atomicity.test.mjs test/shared-player-store-capability.test.mjs test/shared-player-store-write-queue.test.mjs test/e5-save-parity.test.mjs test/electron-security-contract.test.mjs test/electron-launcher-reliability.test.mjs` (8 files); then `npm run -s check:player-save-store`.
- `node --check scripts/lib/playerSaveStore.cjs src/save/saveStoreGeneration.js src/save/sharedPlayerStore.js src/save/saveSystem.js` (syntax only; it does not resolve the new JSON import, so also run `node --input-type=module -e "await import('./src/save/sharedPlayerStore.js'); await import('./src/save/saveStoreGeneration.js'); console.log('ok')"` and `node -e "const s=require('./scripts/lib/playerSaveStore.cjs'); console.log(Object.keys(s).length)"`; `scripts/lib/simRealm.mjs` and `simRehearsal.mjs` import these two ESM files under plain node and must keep working).
- `npm run -s check:sim` must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- No boots by the builder. Lead after landing: `node scripts/engine/behaviour-lock.mjs check --jobs=2`, then boots once (Continue from an existing save in the browser and in Electron, delete a slot, restart).

## Done means

- `git grep -nE "sf(\\)?\.(save|recovery|settings)(\\)?\." -- src/save/saveStoreGeneration.js src/save/sharedPlayerStore.js scripts/lib/playerSaveStore.cjs` returns 0 hits outside comments (this pattern also catches template-string and escaped-regex forms, which the first draft's pattern missed); `saveSystem.js` keeps no `'sf.save.'` / `'sf.recovery.'` constant literal (its `:1952` comment and `src/save/saveSlotIdentity.js` defaults are Question 2 / comments).
- Exactly 1 table file; 0 hand-written key regexes in the three code files (today 2 identical `KEY_RE`/`ALLOWED_KEY` plus 2 more).
- Every existing save test passes unchanged (61 test files reference these keys); `check:sim` hash unchanged; the packaged-files test green with the one new entry.
- Serves INVARIANTS "saves keep loading" and "one owner per piece of state" (design/program/engine/INVARIANTS.md); R27 not touched: no runtime path changes, only constants resolve at module load.

## Review folded

Changed after checking against HEAD:
- playerSaveStore.cjs has 12 key-literal lines, not 6: the first draft missed `:224, :238, :244, :249, :261, :405`, and its done-grep (single-quoted literals only) could not see template strings or escaped regexes. All sites now listed; the done-grep pattern widened and scoped to the three code files.
- `SAVE_KEY`/`TOMBSTONE_KEY` cannot be generated with an identical `.source` (their `(save|recovery)` group is a family name, and `:224`/`:249` rebuild keys from it). Specified the derivation (capture becomes the full prefix, call sites at :224/:249 adjusted) and moved the pin from `.source` to the behaviour matrix; the `.source` pin stays only for the allowlist regex. The private regexes are not exported, so the test pins the recipe plus predicate agreement.
- `package.json` insertion position fixed (the security-contract list is a `deepEqual`, order matters).
- `node --check` does not resolve imports; added plain-node import checks (simRealm/simRehearsal load these ESM files under node).
- Added traps: soak-overlay host input, launcher-reliability loop and dependency-drift script (checked, left alone), sharedPlayerStore prefix users.
Checked and refused:
- Running builders: none of them lists any file this job owns; `saveSystem.js` constants (:157-180) are outside the autosave job's diff (verified in `git diff HEAD`), but the file is still `MM`, so step 3 stays after audio-save.save-autosave-constants lands.
- Moving the Question 2 literals into this job: refused, they are in other owners' files or die in ui-screens.save-index-consumers.
- JSON import-attribute form: valid (4 existing `with { type: 'json' }` imports in src); no bundler change.

## LEAD ANSWERS (2026-12-06 16:40, final)
- Q1: agreed; add `src/save/storageKeys.json` to `package.json` `build.files` and to the pinned copies the security contract test reads. package.json is CRLF and shared: `bash scripts/fleet/own-commit.sh begin package.json`, edit with a node script that keeps \r\n, commit through own-commit.
- Q2: NOT deferred for files nobody else is deleting: move the literal keys in `saveSlotIdentity.js`, `graphicsProfileBootstrap.js`, `achievements.js`, `survivalRecords.js` and `simLaneMain.js` onto the table in this job (a constant becomes an import; same strings). Only `mainMenu.js:48` and `saveLoad.js:51-52` stay (ui-screens.save-index-consumers deletes them); the new test allows exactly those two literals and fails on any other.
- Start: after audio-save.save-autosave-constants lands (it holds saveSystem.js).
