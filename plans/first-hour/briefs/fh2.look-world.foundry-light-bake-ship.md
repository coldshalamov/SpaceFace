# fh2-look-world-foundry-light-bake-ship: The Foundry is lit the moment a round loads, on any machine

- **Player gets:** A fresh install or a cleared profile no longer waits up to 20 seconds, or plays a whole session, in a dark hall: the baked light grid ships with the game.
- **Feel / skill / environment:** Feel: the hall is lit from the first frame. Skill: none. Environment: the stored light carries the furnace and lamp pools every other Foundry look job builds on.
- **Design call:**
  - Converge queue row 2 (`overhaul-late.foundry-light-bake-prebaked`): the shipped bake is stale; `node --test test/foundry-light-bake-shipped.test.mjs` fails "the shipped bake should load without a worker".
  - The bake is a build product: `npm run bake:foundry-light` writes `assets/background/foundry-light-bake.bin` and `.json`. Commit both. Add `node scripts/bake-foundry-light.mjs --check` to the `check` composite in package.json so a hall edit that stales the bake fails in seconds.
  - Area rule: every job that edits `foundryLevelArchitecture.js`, `foundryOccupancy.js` or hall geometry runs `npm run bake:foundry-light` as its last step and lists the two bake files in Files, so the `--check` never fails for the next job.
- **Build:**
  1. Run `git diff --stat -- assets/background/foundry-light-bake.bin assets/background/foundry-light-bake.json` first. If another agent has uncommitted bake edits, commit your rebake by path after theirs lands (never overwrite theirs). Then run `npm run bake:foundry-light`; confirm it exits 0 and changes the two asset files.
  2. Run `node --test test/foundry-light-bake-shipped.test.mjs test/foundry-light-bake.test.mjs test/foundry-light-bake-worker.test.mjs`; all green.
  3. Add the `--check` call to the package.json `check` script.
  4. Report the bake file sizes and the time `--check` takes.
- **Files:** `assets/background/foundry-light-bake.bin`, `assets/background/foundry-light-bake.json`, `package.json` (the check script line only). Read only: `scripts/bake-foundry-light.mjs`. **Lane:** render
- **Deletes:** Nothing here; `fh2-look-world-foundry-light-bake-runtime-delete` deletes the runtime bake after the hall stops changing.
- **Done means on:** The bake loads from the shipped file on every machine.
- **Check:** `node --test test/foundry-light-bake-shipped.test.mjs`; `node scripts/bake-foundry-light.mjs --check`. Never a game boot.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0
