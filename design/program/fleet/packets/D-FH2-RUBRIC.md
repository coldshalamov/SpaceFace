# D-FH2-RUBRIC — the reviewer stops failing the selection circle (brief fh2-feel-frame-28-rubric-allows-selection-circle)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Review gate (plans/first-hour/briefs/fh2.feel-frame.28-rubric-allows-selection-circle.md).

Changes: Owner ruling 12-07 (design/overhaul/00_RULINGS.md): the selection circle is the one sanctioned ring. In scripts/converge/rubric.json the L4_no_rings criterion ("no ring drawn around a ship, target, boss") must carry that exception so the L4 blocker no longer fails the circle. Edit its text to add "except the selection circle under the selected unit (owner ruling 12-07)" and remove the stale blanket-ban wording. Telekinesis marks stay brackets. Confirm the file still parses and the review script loads it.

Number: 1 criterion carries the exception; the rubric parses; the review script loads it.

Budget: 20 minutes.

## Files
scripts/converge/rubric.json

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Commit with [fh2:fh2-feel-frame-28-rubric-allows-selection-circle] in the message. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`node -e "JSON.parse(require('fs').readFileSync('scripts/converge/rubric.json','utf8'))"` and `node scripts/converge/review.mjs --help` loads it. No game boot, no sim touched.

## Do not touch
Anything outside scripts/converge/rubric.json.
