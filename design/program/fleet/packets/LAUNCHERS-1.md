# LAUNCHERS-1 — four launchers that cannot drift: Play and Dev, each for the desktop app and the browser

Seat: deepseek. The owner (2026-12-01): "there's no reason to have a launcher, then a dev launcher, then a show
launcher… you're making redundant launchers or broken ones… surely all these can't stay in sync." He accepts a dev
version of the desktop app and of the browser, and a player version of each. Nothing else.

## The truth (2026-12-01 22:30)
- Root launchers today: `Play SpaceFace - Show.bat`, `Play SpaceFace.bat`, `SpaceFace Dev.bat`, `SpaceFace-Desktop.bat`,
  `SpaceFace.bat`.
- Launch scripts: `scripts/launch-player.mjs` (the player build; `--web-root=<dir>` serves a built folder),
  `scripts/launch-electron.mjs` (`npm run electron`), `scripts/launch-browser.mjs`, plus `npm start` (`node server.js`).
- Checks that touch launching: `npm run check:launch-policy`, `scripts/check-electron-new-game-launch.mjs`,
  `scripts/check-electron-packaged-startup.mjs`.
- `build/show-873a4e4` is the frozen build from the 12-01 show. The show is over; leave the folder, drop its launcher.

## The decided set (exactly these four; never add a fifth)
| File (repo root) | Build | Shell |
|---|---|---|
| `Play SpaceFace.bat` | player: the lean build, no dev tools, what players get | desktop app (Electron) |
| `Play SpaceFace in Browser.bat` | player | the default browser |
| `SpaceFace Dev.bat` | dev: from source, dev tools on | desktop app (Electron) |
| `SpaceFace Dev in Browser.bat` | dev | the default browser |

## Do
1. Read the five .bat files and the three launch scripts. Write down what each configuration really does (build,
   shell, flags, port) and which are broken (try each once under the game lock, headless or in the background).
2. Make ONE launcher script, `scripts/launch.mjs --build=player|dev --shell=desktop|browser`, by moving the working
   logic out of the three scripts. Keep the best version of each behaviour (one system per idea).
   - Player: if the player build is missing or older than the source (newest commit, or newest file under `src/`,
     `styles/`, `index.html`), rebuild it first with the build command the player launcher uses today, printing one
     line `Building the player version (a few minutes)…`, then launch it.
   - Dev: run from source the way `SpaceFace Dev.bat` does today, if that works.
   - Browser opens the default browser at the served address; desktop starts Electron.
3. Each .bat is a few lines: `@echo off`, `cd /d "%~dp0"`, a window title, and
   `node scripts\launch.mjs --build=… --shell=…`.
4. `git rm` the redundant launchers (`Play SpaceFace - Show.bat`, `SpaceFace-Desktop.bat`, `SpaceFace.bat`), and the old
   scripts once nothing references them (`git grep -n -e launch-player -e launch-electron -e launch-browser`). If a check
   or npm script still needs an old name, point it at `launch.mjs`. Never leave two launchers doing one job. Keep
   `npm run electron` and `npm start` working.
5. Fix every doc and check that names a removed launcher or script (same `git grep`, plus `Play SpaceFace - Show`,
   `SpaceFace-Desktop.bat`, `SpaceFace.bat`), including `design/overhaul/30_SHOW_RUN_SHEET.md`, `README.md` and
   `docs/`. In `design/program/codex/` change only the launcher names, one file per commit (other lanes edit there).
6. Desktop shortcuts: list the `.lnk` files in `C:\Users\93rob\Desktop` and `C:\Users\93rob\OneDrive\Desktop` whose
   target is inside this repo, and repoint any that target a removed launcher to its row in the table. Touch nothing
   else on the desktop.

## Checks
- Each of the four reaches the title: add `--smoke` to `launch.mjs` (start, wait for the title, save one screenshot to
  `.devshots/launchers/<build>-<shell>.png`, quit) and run
  `node scripts/fleet/game-lock.mjs run -- node scripts/launch.mjs --build=<b> --shell=<s> --smoke` for all four.
- `npm run check:launch-policy`, `npm run check:src-syntax`, `npm run check:src-imports`, `npm run check:sim`.
- Receipt `.devshots/codex/LAUNCHERS-1.RECEIPT.md`: the table above with works / was broken / fixed per row, what was
  deleted, the screenshot paths.

## Rules (shared checkout: other lanes and Codex work in this folder at the same time)
- Edit only your files. Commit each tested slice immediately, by exact paths: `git add -- <paths>`, then
  `git commit -m "LAUNCHERS-1: <what the player gets>" -- <paths>`. Never `git add -A`, `commit -a`, stash, reset,
  rebase, clean, or a tree-wide checkout or restore.
- After each commit run `git push origin HEAD:master`. If it is rejected, run
  `git pull --no-rebase --no-edit origin master`, then push again.
- Boot the game only through the lock: `node scripts/fleet/game-lock.mjs run -- <command>`.
  - Windows must not steal focus.
  - Never hold the lock while idle.
- `npm run check:sim` must pass; launchers must never move it.
- Kill a process only by its exact PID after reading its command line, never by name or path match.
- Write the receipt in plain words: done or not done first.
- Never write the word "demo" anywhere.
