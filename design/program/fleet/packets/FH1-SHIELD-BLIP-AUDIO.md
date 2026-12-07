# FH1-SHIELD-BLIP-AUDIO — the shield-break warning blip is played by the audio owner

Seat: ember.

Changes: plan job `audio.shield-break-blip-owner`. Commit fd1e415b317 made one shield break give one HUD glitch and one `ui_deny` blip, but the blip is still emitted by `src/ui/hud.js` (an `audio:cue` emit in the shield-break handler). Sound has one owner: move that emit into `src/audio/audioSystem.js`, in the handler that already reacts to the sim's shield-break event (find it with `git grep -n "shieldDown\|shield:break\|shieldBreak" -- src/audio src/ui/hud.js`; if audioSystem has no handler for that event, add one next to its other combat cue handlers). Delete the HUD emit. Keep the HUD glitch and its re-entry guard in hud.js. Keep one blip per break: put an equivalent short re-entry guard in the audio handler, keyed on the sim's event, not wall time from the HUD.
Rewrite `test/hud-g-lag.test.mjs`'s "one shield break yields one disruption and one ui_deny cue" so the HUD part asserts one glitch and zero cues from the HUD, and add the audio half (one shield-break event, with its echoes, plays `ui_deny` exactly once) in that file or a new `test/shield-break-blip-owner.test.mjs`.

Number: `ui_deny` emits in src/ui/hud.js (1 -> 0); blips per shield break (1 -> 1).
Budget: 45 minutes.

Files: src/ui/hud.js, src/audio/audioSystem.js, test/hud-g-lag.test.mjs, test/shield-break-blip-owner.test.mjs (new, optional).

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names (plus test files that pin the deleted code). Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
