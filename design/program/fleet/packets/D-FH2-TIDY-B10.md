# D-FH2-TIDY-B10 — BATCH: the customs check scripts run against today's customs prompt, the cargo and smuggling tests are green, and the results comment names the real button

Seat: deepseek. This is a batch packet: follow the Batch packets section of `design/program/fleet/PROTOCOL.md`.
- 3 jobs. Write the receipt at minute 0 and update each row as the job lands. Commit each job as soon as its checks pass.
- At minute 40, start nothing new. Do not push. No game boots.
- Exit as soon as the receipt is final. Do not sit idle after it.

Checklist rows: these are the follow-ups from the D-FH2-TIDY-B4 receipt review (12-08 19:25).

**Changes:** three file-disjoint jobs, listed below. Each is built by its own subagent, refuted by a fresh one, and committed on its own with its `[fh2:<job id>]` tag.

**Number:** all three jobs LANDED, or REVERTED with the refuter's reason. `npm run -s check:customs-prompt` and `npm run -s check:smuggling-card` exit 0. The three named tests pass. check:sim stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

**Budget:** 45 minutes.

## Job 1 — tidy10-customs-importers: the customs check scripts run against today's customs prompt

**Files:** `scripts/check-customs-prompt.mjs` and `scripts/check-smuggling-card.mjs`. Edit only these two.

**Problem.** Both scripts import `customsDecision`, which `src/ui/customsPrompt.js` no longer exports. They crash on import, and package.json still lists them as `check:customs-prompt` and `check:smuggling-card`.

**Change.**
1. Read `src/ui/customsPrompt.js` at HEAD and find what replaced `customsDecision`. Use `git log --format='%h %s' -8 -- src/ui/customsPrompt.js` and `git show`. Never use `git log -S`.
2. Point both scripts at the live export, keeping the same assertions: a clean hold gives no prompt; contraband gives the three shipped actions.
3. If an assertion pins a rule the game no longer has, rewrite it to today's rule and say so in its message. Never delete a section.

**Completion grep.** `git grep -n customsDecision -- src scripts test` prints nothing.

**Checks:** both npm scripts exit 0.

## Job 2 — tidy10-cargo-red-tests: the cargo and smuggling tests are green

**Files:** `test/crafting-cargo-full-grant.test.mjs` and `test/economy-smuggling-authority.test.mjs`. Change a src file only if the refuter agrees the game is wrong. If it is, name the file in the receipt, keep the change to that one file, and check it with `git diff --quiet` first.

**Problem.** These assertions fail at HEAD:
- `test/crafting-cargo-full-grant.test.mjs` lines 27 and 51;
- `test/economy-smuggling-authority.test.mjs:182`.

Cargo now seeds the hold through `addCargo` (`2cc1d9ba93d`, `e1e8a6fc949`).

**Change.**
1. Run each test through `node scripts/test-kit/own-tree.mjs --own=<file> -- node --import ./scripts/test-kit/register.mjs --test <file>` and read the failure.
2. If the test pins an old rule or seeds the hold the old way, rewrite it to today's rule.
3. If the game is wrong (for example, a full hold silently loses a crafted grant), fix the game and keep the test.

**Checks:** both files pass, with no assertion weakened.

## Job 3 — tidy10-results-comment: the results comment names the real button

**Files:** `src/ui/screens/crucible.js`. This is a comment-only edit.

**Change.** At about line 4146, the comment says "Again", but the button the player sees says "Play again". Change the comment to match the button.

**Checks:** `node --check src/ui/screens/crucible.js`.

## Shared checkout
Several agents edit this folder at once.
- Before editing any file, run `git diff --quiet -- <file>`.
- If the file is not clean, use `scripts/fleet/own-commit.sh` (PROTOCOL.md rule 2), or skip the job and list it in the receipt.
- Keep each file's line endings: run `file <path>` before and after, and check `git diff --numstat` before every commit.
- Never run git reset, restore, checkout --, clean, stash, merge or rebase. Commit only by path: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`.
- Run every sim check only through `node scripts/fleet/game-lock.mjs run --`.
- Never write the word "demo".

## Keep list (polish adds, never rips out)
- The Foundry is an enclosed factory hall with downward gravity.
- The open-space arenas stay open space.
- The worn-metal, neon-industrial look stays.
- Patterns are neon clockwork, never fantasy and never steam.

## Do not touch
Anything outside each job's files.
