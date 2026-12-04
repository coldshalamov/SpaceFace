# SWARM-BLANK-FIX-1 — URGENT: starting Swarm shows only an empty HUD and no world. Make the game playable again.

Seat: deepseek. The owner cannot play at all. Nothing else matters until this is fixed. No other lane is running, so this checkout is yours.

## The symptom (reported by the owner, 2026-12-01 ~23:00)
1. He double-clicks the show launcher, since replaced by `Play SpaceFace.bat`. It runs `node scripts\launch.mjs --build=player --web-root=build\show-873a4e4`, which opens the Electron window.
2. The main menu works.
3. He clicks the Swarm button. He gets the HUD with no values and no world. Sometimes a single frozen bolt effect or one moving dot shows.
4. This exact build worked live on stage earlier on 2026-12-01.

## What the lead already checked
- **Unchanged since the show:**
  - the `build/show-873a4e4` folder (no file in it is newer than 21:00);
  - `scripts/launch.mjs`, `server.js` and `electron/` (no diff against 873a4e4f71).
- **No leftover servers** or game processes were running.
- **What happened tonight between 22:25 and 22:40:**
  - Three lanes started the game (LAUNCHERS-1, WORKING-STATE-1, ORPHANS-1), and the lead killed them mid-run with `taskkill /T /F`.
  - Working-tree edits were reverted to HEAD. Their patch is `.devshots/codex/orphans/2026-12-01-sweep/tracked.patch`.
  - Untracked files were moved to `.devshots/codex/orphans/2026-12-01-sweep/untracked/` (512 old docs from `design/archive`, 3 forge textures, `scripts/economy-hour-table.mjs`, `pilots.out`, `HITCH-RENDER-1.patch`).
- **After the report,** the lead renamed the saved-data folders, so the game starts fresh:
  - `C:\Users\93rob\AppData\Roaming\spaceface` → `spaceface.set-aside-2026-12-01`
  - `C:\Users\93rob\AppData\Local\SpaceFace` → `SpaceFace.set-aside-2026-12-01`

  If anything in them is needed (the player-save directory, for one), copy back only what is needed, or rename them back.

## Do
1. **Reproduce with logs, headless.** Never steal focus. Serve the show build with
   `node scripts/launch.mjs --build=player --shell=browser --web-root=build/show-873a4e4 --port=41790`, or the server it uses
   with `SPACEFACE_WEB_ROOT`, and drive it with Playwright or the probe tooling the repo already has:
   - open the page;
   - click the Swarm entry on the main menu;
   - wait 30 s;
   - record every console message, every page error, every failed or 404 request, whether the sim worker started, and
     one screenshot every 5 s into `.devshots/swarm-blank/`.

   Do the same for the Electron runtime if the browser does not reproduce it.
2. **Find the root cause from that evidence.** Candidates:
   - saved data or the player-save directory;
   - a missing or 404 file;
   - a SharedArrayBuffer or cross-origin isolation header;
   - a sim worker that never starts;
   - a GPU or WebGL error;
   - a first-run path (fresh profile) that the show build cannot finish;
   - any repo file the frozen build still loads from outside its folder.
3. **Fix the cause** with the smallest change, in the right place. If a reverted or moved file is needed, restore it from
   the orphans folder.
4. **Prove it.** Each of these must start a Swarm run with the Foundry hall and the player ship visible and moving:
   - `Play SpaceFace.bat`;
   - `Play SpaceFace in Browser.bat`;
   - `SpaceFace Dev.bat`;
   - `SpaceFace Dev in Browser.bat`.

   You have no vision, so prove it with pixels: the round-1 screenshot is not mostly empty, and it resembles the
   show-time frames in `.devshots/codex/golden/2026-12-01/` (compare the mean, the variance and a colour histogram).
   Also confirm no page errors.
5. **Commit and push.** Commit each fix by exact paths and push (`git push origin HEAD:master`).

## Receipt
Write `.devshots/codex/SWARM-BLANK-FIX-1.RECEIPT.md` in plain words:
- fixed or not fixed, first;
- the cause;
- the fix;
- which launchers were proven, with their screenshot paths.

## Rules
- Commit by exact paths only. Never `git add -A`, stash, reset, rebase, clean, or a tree-wide checkout.
- Kill only your own processes, by exact PID, after reading their command line.
- Boot through `node scripts/fleet/game-lock.mjs run -- <command>` when using Electron.
- Never write the word "demo" anywhere.
