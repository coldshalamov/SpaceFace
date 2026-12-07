# W1-KEYBOARD-TURN — a keyboard-only pilot can steer in the default controls

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: in the default helm-assist scheme the Left/Right arrow keys always turn the ship (also while thrusting), A/D stay strafe, and the Controls tab prints the arrows for Steer left/right.
Number: turn rate while holding a steer key in default controls with the mouse still: 0 deg/s today (A is strafe, Left arrow strafes under thrust) → the hull's full keyboard yaw rate; Controls tab "Steer left (turn)": "--" → "←".
Budget: 2.5 hours.

## Why (playtest 1325, finding 4; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 4 first)
The default scheme is helm-assist (owner ruling 2026-11-20, commit a289310ab04: "ship faces the cursor with A/D strafe"). Its yaw verbs are retired (`HELM_BINDINGS.yawRight: [], yawLeft: []`, `src/data/inputBindingLabels.js:81`), and in `src/systems/input.js` (~1954-1986) the arrows yaw only while forward is NOT held and strafe under thrust. The comment at `inputBindingLabels.js:115` wrongly says pilot is the default.

## Build (the design call)
1. `HELM_BINDINGS`: `yawLeft: ['ArrowLeft']`, `yawRight: ['ArrowRight']`, `strafeLeft: ['KeyA']`, `strafeRight: ['KeyD']`. Helm-assist stays the default scheme. Fix the comment to say helm-assist is the default and why (cursor-faced twin-stick, owner 2026-11-20).
2. In helm-assist, a held yaw key always turns the nose (with or without thrust) — delete the arrow strafe-under-thrust mapping for helm (A/D are the strafe keys). The Line-orbit chord on an attached Line keeps working (forward + a side key tracks the swing) — keep that behaviour, just driven by the yaw keys.
3. While a yaw key is held the keyboard owns the nose and cursor-follow is suspended; cursor-follow resumes the first time the mouse moves more than 4 px after the key is released. Find where helm-assist turns the nose toward the cursor and add that ownership rule there, in one place.
4. The Controls tab then prints "←"/"→" for Steer left/right through the existing label resolver; no special-casing.
Files: `src/data/inputBindingLabels.js`, `src/systems/input.js`, and the one file that applies cursor-follow if it is not in `input.js` (say which in the receipt).

## Checks
- `node --test` new cases: in helm-assist with no mouse motion, holding ArrowLeft for 1 s of ticks produces a nonzero left turn intent with and without forward held; holding A produces strafe and no turn; after release, a 10 px mouse move hands the nose back to the cursor; the label resolver returns the arrows for yawLeft/yawRight in helm-assist.
- `node --test` on existing input/binding tests (`git grep -l "inputBindingLabels\|HELM_BINDINGS" -- test`); rewrite any that pin the retired-yaw rule, new rule in the message. `node --check` on changed files.
- `npm run -s check:sim`: sha256 `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. If it moves, stop and write in the receipt which input path the 47a tape takes through your change; do not re-record.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Replays
Do not re-record anything. The lead runs behaviour-lock after landing.

## Rules
Edit only the files named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
