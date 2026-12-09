# fh2-engine-boot-save-input-storage-health-persist — a browser player's saves are marked durable, and the Save screen says how full storage is

**Lane:** screens. **Seat:** deepseek. **Budget:** 45 minutes. **Wave:** 3. **Depends on:** fh2-gap-save-backup-continue (same Save screen file).

## What the player gets

A player on the browser build keeps their saves. Today the game never asks the browser to treat its storage as
durable, so a browser under disk pressure, or Safari's seven-day idle sweep, may erase every save, settings
and unlock without a word. After this job the game asks for durable storage once, after the first save
that completes, and the Save screen shows one honest line: "Storage: protected" or "Storage: not protected, export a backup" with
how full it is. The Electron build already owns its folder and shows nothing new.

## Verified in the code

- `git grep -n "storage.persist\|navigator.storage" -- src electron` finds nothing. No call anywhere asks for
  durability or reads the quota.
- Saves live in `localStorage` (`src/save/saveSystem.js:165-188`, keys `sf.save.*`, index `sf.save.index`).
  `localStorage` is evictable best-effort storage until `persist()` is granted.
- The quota failure text already exists and tells the player to "export a backup"
  (`src/ui/saveFeedback.js:47-50`), and export exists (`src/ui/screens/saveLoad.js:1794`). Nothing tells the player
  before the write fails, and nothing protects the saves that were already written.
- `save:completed` fires after each finished write (`src/save/saveSystem.js:2635`).
- Electron is detected by `window.spacefaceShell` (`src/main.js:364`).

## Lead's design call

1. One new owner, `src/save/storageHealth.js`: `createStorageHealth({ nav, bus, shell })`. On the first
   `save:completed` of a session (browser build only, `shell` absent) it calls `nav.storage.persist()` if
   `nav.storage.persisted()` is false, then reads `nav.storage.estimate()`. It keeps `{ persisted, usedBytes, quotaBytes, fraction }`
   and emits `storage:health` when it changes. Every API may be missing; missing means status `unknown`
   and no line is shown.
2. The Save screen (`src/ui/screens/saveLoad.js`) renders one quiet line from that status in the existing header:
   protected, or "not protected - export a backup" with the Export button focused as the next action,
   plus "NN% full" in plain words when `fraction >= 0.8`. No new screen, no modal.
3. One toast, once per session, when persist is refused and `fraction >= 0.8`: "Browser storage is almost full. Export a backup from Save."
   It reuses the existing toast route used by `saveFeedback.js`.
4. Wire it in `src/main.js` beside the save system init. No settings switch; it lands ON.
5. Delete nothing; this adds the one missing owner. Do not touch save shape (no migration needed).

**Files:** `src/save/storageHealth.js` (new), `src/ui/screens/saveLoad.js`, `src/main.js`, `test/storage-health.test.mjs` (new).

## Risk tier and checks

Tier 2 (a screen line plus one browser API, no save shape change). Tests: `test/storage-health.test.mjs` (fake `nav`
with granted, denied, missing and throwing `persist`/`estimate`; the first `save:completed` fed through a real bus, not a hand-set field). `check:sim` does not run. One still:
`node scripts/ui-bench.mjs --shot=saveLoad` once, with the line in both states.

## Done when

- On the browser build, after the first autosave, the browser's persistence is requested exactly once per session.
- The Save screen shows "protected" or "not protected, export a backup", and the percentage full from 80% up.
- In Electron and in a browser without the API nothing new appears and nothing throws.
- Nothing changes in how saves are written or read.

## Stop rules

- Budget 45 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
