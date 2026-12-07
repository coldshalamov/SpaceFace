# FH1-AUD-VOICE-POOLS — loops get their own voice pool; a busy fight never silences the player's own gun

Seat: builder (deepseek).

Changes: plan job `audio-save.aud-voice-pools`. Its intent in plans/first-hour/jobs-v2.json is the full design call. Read it.
- Loops get their own pool.
- A live audibility score is refreshed in the 20 Hz loop-position pass.
- Steals fade over 10 ms.
- Caps are fixed per preset at boot: High 48 = 32 one-shot + 16 loop, Medium 32 = 22 + 10, Low and phone 24 = 16 + 8.
- Class shares apply inside the one-shot pool.
- The player's own shot is never dropped.
Number: in a synthetic 500-cue burst test, count before and after (a) loops refused while one-shots held slots and (b) dropped player-shot cues. Both must reach 0.
Budget: 180 minutes.

## Files
- Yours: only the job's listed files: src/audio/audioSystem.js, src/audio/voiceBudget.js, src/audio/audioActiveSet.js and the five tests (test/audio-voice-pools.test.mjs is new).
- The weapon-identity builder (Neon 1) may edit src/data/audioRecipes.js. That is not your file; do not touch it.
- Before editing any file run `git status --short -- <file>`. Skip a file someone else has dirty, and report it.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- audioSystem.js is about 11,400 lines, so anchor by symbol, not line number. Keep each file's line endings.

## Checks
- Run only the job's five tests through `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>` (at most 8 files per call, one call at a time). Run them before and after.
- `node --check` on every edited file.
- `npm run -s check:sim` must print 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e (a second sha starting 63f86ca9 is telemetry).
- No game boots, no builds, no test sweeps (this machine's disk link fails under heavy I/O).

## Rules
- Never `git merge`, `pull`, `stash`, `add -A` or `commit -a`, and no tree-wide reset, restore or clean.
- Never `grep -r` from the repo root. Use `git grep`.
- Commit by exact paths: `git commit -m "<msg>" -- <paths>`. The message says what a player now hears, in plain words.
- Delete what this replaces in the same change; nothing behind a switch.
- Do not push.

## Report
Lead with done or not done. Then give:
- the commit shas;
- the two numbers before and after;
- the tests, with pass or fail;
- the check:sim output;
- anything left red, with proof it was red before you.
