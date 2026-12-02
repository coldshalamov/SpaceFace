# ORPHANS-1 — every half-finished change left in the working folder is finished and committed, or saved and cleared

Seat: deepseek. The owner (2026-12-01): "check and make sure… nothing stopped halfway and was never finished." Lanes
that ran out of time left uncommitted edits in the shared folder, some since 2026-11-30.

## Your files (only these)
- **Render.** Probably HITCH-RENDER-1's; read `design/program/fleet/packets/HITCH-RENDER-1.md` and the root file
  `HITCH-RENDER-1.patch`. Files: `src/render/renderer.js`, `src/render/compilePresentSlice.js`.
- `src/render/shipMicroMotion.js`.
- **Bots:** `src/testing/bots/pilotBot.js`, `test/gate-bot-maw.test.mjs`.
- `styles/deckplate.generated.css`. It is generated: find its generator with `git grep -n deckplate.generated`.
- `scripts/cook-collapse-materials.mjs`.
- **Blender tooling:** every modified file under `tools/blender/`, plus the untracked
  `tools/blender/forge/textures/forge_stone_*.png`.
- **Root clutter:** `HITCH-RENDER-1.patch`, `pilots.out`, and the untracked `design/archive/` folder.

**Not yours:**
- `src/render/rockTriplanar.js`, `test/rock-triplanar-reliability.test.mjs` and `scripts/probe-first-haul.mjs` belong to
  ICE-ROCKS-1.
- `src/balance/prospectorPublicRoute.js`, `scripts/economy-hour-table.mjs` and `.devshots/economy/` belong to
  ECONOMY-TABLE-1.
- Anything under `design/program/codex/` belongs to the grounding lanes.
- The launchers belong to LAUNCHERS-1.

## Do, group by group
1. **Save first, always.**
   - Tracked files: `git diff --binary -- <files> > .devshots/codex/orphans/<group>.patch`.
   - Untracked files: copy them into `.devshots/codex/orphans/<group>/`.

   Nothing is ever lost.
2. **Find where the change came from:**
   - `git log -5 --format='%h %cd %s' -- <file>`;
   - the packet that names the file: `git grep -l <file> design/program/fleet/packets`;
   - that packet's receipt under `.devshots/`.
3. **Decide:**
   - **Finish and commit** when the change has a clear purpose, matches its packet, and passes its own tests and
     `npm run check:sim`. If the packet says what small pieces are missing, finish them.
   - **Clear** when the change is incoherent, contradicts a later commit, fails its tests and cannot be fixed in about
     30 minutes, or nobody can say what it was for. Restore only those files with `git checkout -- <exact file>`.
     Delete untracked files only after they are copied to the orphans folder.
4. **The generated stylesheet:** regenerate `deckplate.generated.css`. Commit it only if it differs from HEAD because of
   a committed source change.
5. **Blender tooling:** never run Blender. If the scripts and the textures they reference form one coherent change,
   commit them together as tooling. Otherwise save and clear them.
6. **Root clutter:**
   - move `HITCH-RENDER-1.patch` and `pilots.out` into `.devshots/codex/orphans/`;
   - move `design/archive/` to `.devshots/codex/orphans/design-archive/`. The working tree keeps no archives; history
     lives in git.

## Checks
- **After each group:**
  - `npm run check:sim`. If the group is meant to change the simulation, re-record the golden in the same commit and say
    so;
  - `npm run check:src-syntax`;
  - `npm run check:src-imports`;
  - the group's own tests.
- **Receipt** `.devshots/codex/ORPHANS-1.RECEIPT.md`, for each group:
  - where it came from;
  - finished and committed (with the commit), or saved and cleared (with the patch path);
  - why.

## Rules (shared checkout: other lanes and Codex work in this folder at the same time)
- Edit only your files. Commit each tested slice immediately, by exact paths: `git add -- <paths>`, then
  `git commit -m "ORPHANS-1: <what it finishes>" -- <paths>`.
- Never `git add -A`, `commit -a`, stash, reset, rebase, clean, or a tree-wide checkout or restore.
- After each commit, `git push origin HEAD:master`. If it is rejected, `git pull --no-rebase --no-edit origin master`,
  then push again.
- Boot the game only through the lock: `node scripts/fleet/game-lock.mjs run -- <command>`. Never hold the lock while
  idle.
- Kill a process only by its exact PID after reading its command line, never by name or path match.
- Write the receipt in plain words, done or not done first. Never write the word "demo" anywhere.
