# D-EMBER-PROBE-1 — the deleted Triad Mount leaves no description behind

Seat: ember11 (Muse Ember 1.1 on OpenCode Go). This is a probe of a new seat: do the one job exactly, then stop.
- Risk tier 1 (AGENTS.md, "How much checking a job gets"): run `node --check` and the tests named below, then commit.
  No reviewer is needed.
- Do not push. No game boots, no check:sim, no bench. Never `git add -A`/`.`; never grep -r from the repo root; never
  write the word "demo".

**Changes:** commit `973127bc627` deleted the Triad Mount rig: the Bench sells gear only, and the v28 save migration
swaps a saved triad fitting to the Twin Mount. Its player-facing description still sits in `src/data/modules.js`
(about line 1086: `mod_triad_mount: 'Your shot throws a third, wider round, ...'`). Delete that dead entry.

**Number:** `git grep -n "mod_triad_mount" -- src` shows only the migration in `src/save/migrations.js` (which must stay:
it converts old saves). The tests that cover modules.js pass.

**Budget:** 15 minutes.

## Job 1 — ember-probe-triad-copy

**Files:** `src/data/modules.js`; a test only if one pins this entry.

1. Read the description map around line 1086. Delete only the `mod_triad_mount` line. Do not touch
   `src/save/migrations.js`, and do not touch the comment at about line 808: it explains the twin mount's rank and stays.
2. Run `git grep -n "mod_triad_mount" -- src test` and check that only the migration and comments are left.
3. Run `node --check src/data/modules.js`, then the tests that cover it:
   `node scripts/test-kit/own-tree.mjs --own=src/data/modules.js -- node --import ./scripts/test-kit/register.mjs --test test/part-facts.test.mjs`
   plus any test that `git grep -l "modules.js" -- test` shows reads the description map (at most 8 files).
4. Commit: run `bash scripts/fleet/own-commit.sh begin src/data/modules.js` before you edit, then
   `bash scripts/fleet/own-commit.sh commit "The deleted Triad Mount leaves no description behind in the module data [fh2:ember-probe-triad-copy]" src/data/modules.js`.
5. Write the receipt (PROTOCOL.md format) and exit.
