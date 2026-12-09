# D-FH2-TIDY-B11 — BATCH: the save schema doc matches the saves, the five-powers merge test is green, and an error tick holds the bolts instead of blinking them out

Seat: deepseek. Batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`. 3 jobs.
- Write the receipt at minute 0 and update each row as its job lands.
- Commit each job the moment its checks pass.
- At minute 30, skip any refuter that has not started. At minute 40, start nothing new.
- Write the final receipt right after the last commit, then exit. Do not sit idle after the receipt.
- Do not push. No game boots.

**Source.** Follow-ups from the D-FH2-FIXSOON-B17 receipt review and gate 26l nits on c81a3d9e4d2 (12-08 19:55).

**Changes:** three file-disjoint jobs below. Each is built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** all three jobs LANDED, or REVERTED with the refuter's reason.
- `node scripts/generate-save-schema.mjs --check` exits 0.
- `test/five-powers-merge-4242.test.mjs` passes.
- The projectile table tests pass.
- check:sim stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

**Budget:** 45 minutes.

## Job 1 — tidy11-save-schema-regen: the save schema doc matches the saves

**Files:** `SAVE_SCHEMA.md`, plus `docs/SAVE_SCHEMA.md` if the generator writes there.

**Problem.** `node scripts/generate-save-schema.mjs --check` fails with nine stale paths.

**Changes:**
1. Run the generator in its write mode. Read the script's usage line first.
2. Check that the diff only follows today's saved shape: added, renamed or removed paths.
3. If the generator reports a saved field with no migration, do not paper over it. Name the field in the receipt.

**Checks:** `--check` exits 0.

## Job 2 — tidy11-five-powers-red: the five-powers merge test is green

**Files:** `test/five-powers-merge-4242.test.mjs`. Touch a src file only if the refuter agrees the game is wrong; name it in the receipt and run `git diff --quiet` on it first.

**Problem.** The test is red at HEAD. A seat review says this is unrelated to its own batch.

**Changes:**
1. Run it through `node scripts/test-kit/own-tree.mjs --own=test/five-powers-merge-4242.test.mjs -- node --import ./scripts/test-kit/register.mjs --test test/five-powers-merge-4242.test.mjs`.
2. Read the failure, and find the commit that turned it red with `git log --format='%h %s' -10 -- <the src files it imports>`.
3. If the test pins an old rule, rewrite it to today's rule and say so in its message.
4. If the game is wrong — five Swarm powers no longer merge the way the owner's power curve wants (powers stack and combine toward god mode) — fix the game and keep the test.

**Checks:** the test passes and no assertion is weakened.

## Job 3 — tidy11-table-error-hold: an error tick holds the bolts instead of blinking them out

**Files:**
- `src/runtime/projectileDrawFrames.js`
- `src/core/renderTable.js` (doc comment only)
- `test/render-table-combat-groups.test.mjs` or `test/combat-table-route.test.mjs`

**Problem.** `applyTable` (`projectileDrawFrames.js` ~282) no longer checks the projectile overflow bit. The writer still sets that bit when the projectile filler throws (`renderTable.js` ~302, count 0). As a result, an error tick applies an empty frame, and every live bolt vanishes for about 0.25 s, then comes back as a new track.

**Changes:**
1. Put back `|| (slot.groupOverflow & RENDER_GROUP_OVERFLOW.PROJECTILES)` in the guard, with its import.
   - Capacity overflow no longer sets the bit. Over-cap slots still publish their first 4096 rows and are taken.
   - Only an error tick is held.
2. Fix the `groupDrops()` doc in `renderTable.js` (~836): projectile drops are now partial and counted per tick.
3. Add a test: an error tick (overflow bit set, count 0) leaves the previous bolts drawn, and the next good tick moves them.

**Checks:** the projectile table tests pass. Run check:sim once at the end through `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick`; it must be exact.

## Shared checkout
Several agents edit this folder at once.
- Before editing any file, run `git diff --quiet -- <file>`.
- If the file is not clean, use `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2), or skip the job and list it in the receipt.
- Keep line endings: run `file <path>` before and after, and check `git diff --numstat` before every commit.
- Never git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add -A`, `git add .` or `git add -N`.
- Commit by path only: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`.
- Every sim check goes only through `node scripts/fleet/game-lock.mjs run --`.
- Never write the word "demo".

## Keep list (polish adds, never rips out)
- The Foundry is an enclosed factory hall with downward gravity.
- The open-space arenas stay open space.
- The worn-metal neon-industrial look stays.
- Patterns are neon clockwork: never fantasy, never steam.

## Do not touch
Anything outside each job's files.
