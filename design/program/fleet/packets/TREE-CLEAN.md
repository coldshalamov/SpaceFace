# TREE-CLEAN — sort the unowned uncommitted changes in the shared tree

Owner 12-17: "review and fix/delete/ignore/commit/push the changes in the repo, we have a crazy bloated working tree." Master only
holds reviewed work; nothing is left half-way in the tree. The generated fleet briefs are already ignored and the stale packet
edits are discarded (patch in .devshots/fleet/backup/). What is left is below. You are DeepSeek: do the backend and test work in
full; for anything about how a screen LOOKS, run its tests and write your finding instead of deciding (the reviewer decides).

## First, list what is yours to sort
Run `git status --short`. A change is OWNED, and you leave it alone, when a live run claims it (a run folder under
.devshots/fleet/runs with no EXIT.json whose packet, design/program/fleet/packets/FND-<id>.md, names the file on its Changes line)
or when the newest run for a job has a RECEIPT.md and the job is not landed yet (the reviewer lands it). Everything else
older than an hour is yours.

## Known candidates (check each yourself before acting)
- `test/boot-diet-title-closure.test.mjs` is untracked but `scripts/lib/bootDietPrefixes.mjs` (committed) mentions it. Run it
  through own-tree. If it passes, commit it by exact path with `[FND:TREE-CLEAN]`. If it fails, fix the test or the code it
  names, or if it pins something that no longer exists, delete it and say why.
- `scripts/engine/world-stills.mjs` has a 2-line edit from 12-15 (two foundry still descriptions). Run the tests that read it;
  if they pass, commit it; if nothing uses the new still, discard the edit (save the patch first).
- `assets/brand/punk-smiley-stencil.webp` (58 KB, untracked, the owner's spray-smiley logo direction). Nothing references it
  yet. Commit it by exact path as brand art; do not move or edit it.
- `src/ui/orrery/menuPrint.js`, `src/ui/orrery/menuSlip.js`, `src/ui/station/stationEffects.js`, `styles/station-orbital.css`
  (and `src/ui/station/screens/shipworks.js` if no live run claims it): UI edits from 12-16 evening whose tests were killed
  while hung. Run the tests named for those files (`test/station-orbital.test.mjs`, `test/station-tabs-truthful.test.mjs`,
  `test/station-field-hardware.test.mjs`) through own-tree, one command at a time. Write the result and a plain-language
  summary of each diff into `.devshots/fleet/tree-clean-ui.md`. Do NOT commit or discard these: the reviewer looks at a still
  and decides.
- Any other file `git status` shows that is old and unowned: same rule as above. A file you cannot attribute: say so in the
  receipt and leave it.

## Rules
Own-tree for every test. No game boots. Commit by exact path only (`git commit -m "<msg> [FND:TREE-CLEAN]" -- <paths>`), then
`git push origin master`. Never `git add -A`, `git clean`, `git stash`, `git checkout -- .` or `git reset`; to discard, save the
patch with `git diff -- <file> > .devshots/fleet/backup/<name>.patch` and then `git checkout HEAD -- <that file>`.
Nothing may be left behind: for each candidate the receipt says committed, discarded (patch saved) or handed to the reviewer.

Changes: test/boot-diet-title-closure.test.mjs, scripts/engine/world-stills.mjs, assets/brand/punk-smiley-stencil.webp, .devshots/fleet/tree-clean-ui.md
Number: every unowned old change is committed, discarded with a saved patch, or listed in tree-clean-ui.md for the reviewer; git status shows only live-run files
Budget: 75 minutes
