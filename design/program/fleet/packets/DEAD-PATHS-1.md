# DEAD-PATHS-1 — delete two switched-off code paths (one system per idea)

Seat: ZCode GLM 5.3 Flash. Small and exact. Commit when green (stage exact paths only, never
`git add -A`; other agents have uncommitted edits, so stage only your own hunks). RECEIPT.md with RAW
output of every check. Do not boot the game.

1. Motion-preference ask: `shouldAskMotionPreference` in src/ui/accessibility.js (~266) always returns
   false since Package 5 ("quiet reduced-motion boot"), but src/ui/screens/motionAsk.js is still
   registered and still has a ui-bench shot. Remove the screen, its registration, the always-false
   function and its callers (the boot path in src/main.js must simply not ask), and the bench shot id.
   Keep the reduced-motion SETTING itself (players still choose it in Settings).
2. Hangar stat carryover: `HANGAR_STAT_CARRYOVER_ENABLED = false` in src/systems/swarmHangar.js (~199)
   still branches live code. Delete the flag and the dead branches; keep the live behaviour exactly.
Run every test that imports the files you change (grep test/ for motionAsk, shouldAskMotionPreference,
swarmHangar) and `npm run check:src-imports`. Paste the summaries. Rewrite (do not delete) any test
that pinned the old switched-off path, with the new rule in its message.


## Continuation (2026-11-29T03:25:11.642Z)
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read `git log --oneline -15` and `git diff` for its committed and uncommitted work, keep what is correct, and finish the packet.


## Continuation (2026-11-29T08:14:58.492Z)
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read `git log --oneline -15` and `git diff` for its committed and uncommitted work, keep what is correct, and finish the packet.

## Continuation (2026-11-29 08:40Z, re-seated to DeepSeek)
ZCode ran out of usage mid-edit. Its UNCOMMITTED work: src/ui/screens/motionAsk.js deleted, edits in
src/ui/accessibility.js, src/main.js, src/data/swarmHangar.js (flag removed) and tests. Three fast tests
are red because they still pin the old code: test/pkg3-swarm-shop-tree-pacing.test.mjs,
test/ws3-swarm-shop-window-polish.test.mjs (import HANGAR_STAT_CARRYOVER_ENABLED),
test/pkg5-polish-focus-audio.test.mjs (motion ask). Read `git diff` on those files, finish the cleanup,
rewrite those tests to pin the new rule (message says why), run `npm run test:fast` until 79/79, COMMIT.
