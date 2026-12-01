# SAVE-SAFETY-1 — every save on this machine loads tonight, and Continue is safe (lock-free)

Seat: DeepSeek. No game boot, no game lock. On stage tonight the owner may press Continue. The run sheet promises
"Saved games are safe".

## Do
1. Find every save on this machine:
   - the player-build save directory (`scripts/lib/playerSaveStore.cjs`, `resolvePlayerSaveDir`);
   - any save files under the repo the tests or fixtures use;
   - the dev saves you can reach as files.
   List them in the report. Read them; never modify or delete one. Work on copies in your scratch folder.
2. Load each one with HEAD's own load path (the same migration chain the game runs; find it from the save owner in
   `src/core/`). Record for each: version, migrations applied, errors, and whether the loaded state passes the game's own
   save validators.
3. **Round trip:** load → save → load again must deep-equal (excluding wall-clock fields). Write this as a focused test
   over a fixture copy of every distinct save version you found.
4. Check the "Startup could not finish → Retry" path: a corrupt or partial save must never block New Game or Swarm, and
   must never be overwritten silently. Find the code path; write a focused test.
5. Fix only provable bugs, with a failing test first. Commit by exact paths.
6. Write `.devshots/director/marathon/SAVE-SAFETY-1.REPORT.md`: the table of saves and results, the bugs, the fixes.

## Rules
`npm run check:sim` sha256 unchanged. Shared checkout; never stash, reset, amend or rebase. Never write the word "demo".
