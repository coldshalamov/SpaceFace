# FH1-DEL-FEEL-ZOMBIE-FINISH — land the DESTROYED / feel cleanup that is already in the working tree

Seat: zcode (builder). Your previous run of FH1-DEL-FEEL-ZOMBIE did almost all of the work, then the session died ("engine did not start the turn") while it was rewriting the last old tests. **The edits are still in the working tree. Do not start over and do not revert them.** Finish and commit.

The brief that the work follows is still `.devshots/codex/deep-review/plan/first-hour/gameplay.del-feel-zombie.md`. Re-read its sections 5.9–5.10 and its test section only; the code edits are done.

Changes: one DESTROYED per player kill (none for kills the player did not make); the refused feel plumbing is gone; every test that pinned it is rewritten to the new rule or deleted, as the brief lists.

Number: failing tests among those that touch the changed files: whatever is left (at least `exceptional-speed-presentation`) → 0. `feel.js` stays at about 1,553 lines.

Budget: 75 minutes.

## What is already done (in the tree, uncommitted)
- Edited: `src/render/feel.js` (1,553 lines), `src/ui/floatingText.js`, `src/ui/uiRoot.js`, `src/render/velocityLanguage.js`, `src/combat/impulseKernel.js`, `src/render/combat/collisionImpactScale.js`, `src/systems/bulletTime.js`.
- New test: `test/feel-live-channels.test.mjs` (16/16 passing).
- Deleted (staged): `b5-impact-channel-spread`, `b5-slam-vs-nudge`, `feel-chain-beat`, `feel-collision-impact`, `feel-kinetic-crunch`, `feel-reinit-hitstop`, `inf-041-weapon-impact-sync`, `player-collision-slide`, `pq-139-00-collision-feel`, `pq-159-00-impact-kick`, `tumble-stagger-feel`, `w-545-camera-kick-tier`, `wave-f9-chain-hold`.
- Rewritten so far: `a11y-hit-vignette`, `adversarial-combat-feel`, `feel-damage-player-involvement`, `feel-feedback`, `fragment-time-effects-progress`, `hit-answer-channels`, `ovh-06a-camera-discipline`, `pq-159-02-beat`, `special500-death-frame-hold`, `speed-lines-quiet-idle-latch`, `swarm-juice-hitstop-rearm`, `target-lock-feedback`.

## Do
1. `git grep -ln "render/feel\|floatingText\|velocityLanguage\|uiRoot\|impulseKernel\|collisionImpactScale\|bulletTime" test` lists the tests to run. Run them all through the watchdog, at most 8 per call:
   `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
2. For each failure, read the assertion:
   - It pins a channel the brief deletes: rewrite it to the new rule, saying the new rule in the assertion message, or delete it if the brief says so.
   - It is a real break in a live feature: fix the code.
   - You think it was red before: prove it by swapping the HEAD versions of the 7 source files in (`git show HEAD:<path> > <path>`), running that one test, then restoring your versions **from a copy you saved first** (save each edited file to the scratch folder before swapping). Check `git diff --stat` matches what it was before the swap.
3. `node --check` every touched file. `npm run -s check:sim` must print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. `impulseKernel.js` and `bulletTime.js` are simulation files, so a moved sha means your change altered the sim: undo that part.
4. Commit by exact paths, one commit:
   - `git add -- test/feel-live-channels.test.mjs`
   - then `git commit -m "<what a player now gets>" -- <every path above, including the deleted tests>`
   - End the message with the trailer `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Rules
- Never `git add -A`, `commit -a`, tree-wide `reset`/`restore`/`checkout -- .`/`clean`/`stash`.
- Do not touch `src/ui/hud.js`, `src/ui/radar.js`, `src/ui/map/flightMinimap.js`, `src/ui/hudSize.js`, `electron/*`, `package.json`, save files. Other agents' work is in them.
- No game boots, browsers, captures, `ui-bench` or `behaviour-lock`. Do not run scripts you have not read.
- Never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`.

## Report
Lead with done or not done. Give the commit sha, the DESTROYED behaviour as a player sees it, `feel.js` lines before (2,599) and after, the check:sim sha, and anything left red with the proof it was red before.
