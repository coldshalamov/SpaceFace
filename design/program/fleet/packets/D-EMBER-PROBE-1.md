# D-EMBER-PROBE-1 — the tech ladder stops offering a triad mount that no longer exists

Seat: ember11 (Muse Ember 1.1 on OpenCode Go). This is a probe of a new seat: do the one job exactly, then stop.
- Risk tier 1 (AGENTS.md, "How much checking a job gets"): run `node --check` and the tests named below, then commit.
  No reviewer is needed.
- Do not push. No game boots, no check:sim, no bench. Never `git add -A`/`.`; never grep -r from the repo root; never
  write the word "demo".

**Changes:** one line of player-facing copy in `src/ui/techVerbLadder.js` (about line 139). It still says "Twin or
triad mount", but commit `973127bc627` deleted the Triad Mount: the Bench sells gear only, and a saved triad fitting
becomes the Twin Mount.

**Number:** `git grep -n -i "triad" -- src` finds no player-facing text that offers a triad mount. The test files that
cover techVerbLadder pass.

**Budget:** 15 minutes.

## Job 1 — ember-probe-triad-copy

**Files:** `src/ui/techVerbLadder.js`; its tests, if any pin the line (`git grep -l techVerbLadder -- test`).

1. Read the line and its neighbours. Write the copy for today's rule: the twin mount is the multi-barrel rig. Keep
   the ladder's voice: short and concrete.
2. Run `git grep -n -i "triad" -- src`. List any other player-facing triad text in the receipt, but do not edit it
   (other files are out of scope).
3. Run `node --check src/ui/techVerbLadder.js`, then the tests that cover it:
   `node scripts/test-kit/own-tree.mjs --own=src/ui/techVerbLadder.js -- node --import ./scripts/test-kit/register.mjs --test <files>`.
   If a test pins the old words, update the pin to the new rule.
4. Commit: `bash scripts/fleet/own-commit.sh begin src/ui/techVerbLadder.js` before you edit, then
   `bash scripts/fleet/own-commit.sh commit "The tech ladder names the twin mount, not a triad mount that left the game [fh2:ember-probe-triad-copy]" src/ui/techVerbLadder.js <test files you changed>`.
5. Write the receipt (PROTOCOL.md format) and exit.
