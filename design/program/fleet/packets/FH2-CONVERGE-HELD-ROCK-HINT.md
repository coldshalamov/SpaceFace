# PACKET FH2-CONVERGE-HELD-ROCK-HINT (fh2-converge-held-rock-hint)

Changes: src/systems/onboarding.js, test/inf-062-latch-denial-hint.test.mjs
Number: node --test test/inf-062-latch-denial-hint.test.mjs passes; npm run -s check:sim:quick hash unchanged
Budget: 15 minutes

## Rules
- Shared checkout: several agents edit this folder at once. Edit only the files named in Changes.
- Commit by path only: git commit -m "<msg> [fh2:fh2-converge-held-rock-hint]" -- <paths>. Never git add -A or commit -a.
- Never push. Never git reset, restore, checkout --, stash, clean tree-wide. Never merge or rebase.
- Done means ON and wired on the ordinary route; no off-by-default switch, no second path.
- Never write the word demo anywhere.
- Test through: node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>. No game boots.
- Stop at the budget: commit, or revert your own hunks and give two lines why.

## Brief

# fh2-converge-held-rock-hint: Roping while already towing says what to do

- **Player gets:** If you try to rope a rock while already holding one, the hint reads "Let go of what you are towing, then rope the rock." instead of the confusing "Roping needs a target in range."
- **Feel / skill / environment:** Feel: the game answers the exact mistake. Skill: teaches the one-line in the first Adventure beat. Environment: n/a.
- **Design call:** Converge queue row 48 (`ovh.adventure-first-beat-held-rock`). In `src/systems/onboarding.js:310-319` `latchDenialHintLine`, add `if (raw === 'owner_attachment_limit') return 'Let go of what you are towing, then rope the rock.';` before the final range line. The existing test pins the old wrong text; rewrite it with the new rule in its message.
- **Build:** 1. Add the line. 2. In `test/inf-062-latch-denial-hint.test.mjs` change the `owner_attachment_limit` expectation (message: "a held rock gets its own hint, not the range line"). 3. Check `scripts/check-plain-words.mjs` accepts the words.
- **Files:** `src/systems/onboarding.js`, `test/inf-062-latch-denial-hint.test.mjs`. **Lane:** sim
- **Deletes:** The wrong range-line answer for this denial.
- **Done means on:** Trying to rope a second rock while towing one shows the new line.
- **Check:** node --test test/inf-062-latch-denial-hint.test.mjs; npm run -s check:sim:quick (exact: text only).
- **Budget:** 15 minutes. **Seat:** zcode
- **Depends on:** none
- **Wave:** 0

