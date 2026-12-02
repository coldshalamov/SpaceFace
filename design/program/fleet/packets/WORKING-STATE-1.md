# WORKING-STATE-1 — master builds from a clean checkout, boots, plays both doors, and every core gate is green

Seat: deepseek. The owner (2026-12-01, after the show): "make sure this game is in a working state". The laptop lid
closed and some processes may have quit early.

## The truth
- The working folder still holds uncommitted leftovers from lanes. ORPHANS-1, ICE-ROCKS-1 and ECONOMY-TABLE-1 are
  clearing them now. **Judge master by a clean export, never by the working folder.**
- **Clean export** (proven 12-01):
  ```
  S=$(git rev-parse --short HEAD); mkdir -p build/clean-$S && git archive HEAD | tar -x -C build/clean-$S
  (cd build/clean-$S && npm run build:bundle)
  ```
  Run it with no timeout; `node_modules` resolves up to the repo.
- **Release verifier:** `verify()` in `scripts/deploy-web.mjs`. It covers asset reachability,
  `check-web-release-headers.mjs` and `probe-player-build.mjs`.
- **Known false failure:** probe/playable with `--web-root` cannot test a lean bundle. It has no dev hooks, so they
  report `{sf:false}`. That is not a failure.

## Do
1. Clean-export HEAD and build it. A red build is the first thing to fix.
2. In the repo (not the export), run:
   - `npm run check:sim`
   - `npm run check:one-clock`
   - `npm run check:replay`
   - `npm run check:src-syntax`
   - `npm run check:src-imports`
   - `npm run check:launch-policy`
3. **The player route**, under the game lock, using the existing playable, probe or smoke scripts
   (`ls scripts | grep -iE "playable|probe|smoke"`):
   - the game boots to the title;
   - a Swarm run starts and reaches round 2;
   - an Adventure new game starts and the ship flies;
   - zero console errors.

   Run headless; windows must never steal focus.
4. Run deploy-web's verify on the clean build. Do not deploy.
5. **For every red:**
   - Find the cause and fix it with the smallest change.
   - Commit by exact path, then re-run that gate.
   - If the fix belongs in a file that holds someone else's uncommitted edits (`git status`), do not stage that file.
     Write your fix as `.devshots/codex/WORKING-STATE-1.<file>.patch` and name it in the receipt.
6. At the end, repeat steps 1-4 on the final HEAD, then push master.

## Checks
- Receipt `.devshots/codex/WORKING-STATE-1.RECEIPT.md`:
  - a table of every gate, pass or fail at the start and at the end;
  - each fix with its commit;
  - anything still red, with the exact error.

## Rules (shared checkout: other lanes and Codex work in this folder at the same time)
- Edit only the files a red points to. Commit each tested fix immediately, by exact paths:
  `git add -- <paths>`, then `git commit -m "WORKING-STATE-1: <what the player gets>" -- <paths>`.
- Never `git add -A`, `commit -a`, stash, reset, rebase, clean, or a tree-wide checkout or restore.
- After each commit, `git push origin HEAD:master`. If it is rejected, `git pull --no-rebase --no-edit origin master`,
  then push again.
- Boot the game only through the lock: `node scripts/fleet/game-lock.mjs run -- <command>`. Never hold the lock while
  idle.
- `npm run check:sim` must pass. Never re-record its golden unless the fix is meant to change the simulation; if so,
  say so.
- Kill a process only by its exact PID after reading its command line, never by name or path match.
- Write the receipt in plain words, done or not done first. Never write the word "demo" anywhere.
