# W1-POWERS-V2-CUTOVER — Pull yanks, Shove shoves, Pin anchors: the strong powers are the only powers

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: the POWERS_PHYSICS_V2 numbers (Pull yank falloff, Shove pressure front, Pin four-second immovable anchor) become the only behaviour; the switch, its environment variable, its settings override, the page hook and every legacy branch are deleted.
Number: Pull force at a 150 WU rim during the yank: 8% of centre today → the V2 falloff (0.35); Shove Δv to an 11 t hull at 150/170 WU: 16 WU/s → ~99 WU/s; switch sites reading `powersPhysicsV2Enabled`: 3 → 0.
Budget: 2.5 hours.

## Why
Every review (Savant `design/global-picture.md` R2 "replacements never cut over", Neon `research/spec-arsenal-feel.md`, `research/neon-gameplay.md`) found the powers feel weak because the fixed version was built and left off: `POWERS_PHYSICS_V2_DEFAULT_ON = false` (`src/data/fields.js:75`). Readers: `src/data/powerPreview.js:285`, `src/systems/fields.js:1542`, `src/systems/massSeed.js:424` (Pin). The data comment says matched rounds "showed no gain in room kills" — a kill-share number is not the bar; the powers must feel like what their names say (owner rule: no feel-metric gates).

## Build (the design call)
1. `src/data/fields.js`: delete `POWERS_PHYSICS_V2_DEFAULT_ON`, `powersPhysicsV2Enabled` and the env read. Keep the `POWERS_PHYSICS_V2` numbers (rename the export to `POWERS_PHYSICS` and move its comment to describe what the powers do, not a switch).
2. `oneFeelPhaseTable(kind, v2)` in `src/data/swarmFeelProfile.js`: the V2 numbers are always applied; drop the parameter (update both callers in `powerPreview.js` and `systems/fields.js`).
3. `src/systems/massSeed.js`: the Pin is always the V2 anchor (`PIN_V2_HOLD_S`, `ballastStakedBody`); delete the spring-only legacy branch and the `v2` record field.
4. Delete `scripts/powers-physics-page-hook.js` and any `settings.gameplay.powersPhysicsV2` read or write in `src` (and its save-default if one exists; an old save carrying the key must still load — ignore the key, no migration needed for an ignored key).
5. Tests: `test/pro-powers-physics.test.mjs` and `test/pro-powers-anchor.test.mjs` pin the V2 behaviour only (delete their V1 halves; new rule in the message: "V2 is the only powers physics, W-1 2026-12-06"). Rewrite any other test that pins V1 numbers.
Files: the ones named above only.

## Checks
- `node --test test/pro-powers-physics.test.mjs test/pro-powers-anchor.test.mjs` plus every test that imports the changed files (`git grep -l` them); `node --check` on changed files.
- `git grep -n "powersPhysicsV2\|POWERS_PHYSICS_V2" -- src scripts test` returns nothing.
- `npm run -s check:sim`: the 47a replay has no fields system (it is a strict no-op there), so its sha256 must stay `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. If it moves, stop and say why in the receipt.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Replays
This change is EXPECTED to move behaviour-lock swarm replays that use powers. Do not re-record anything and do not chase those diffs; the lead runs behaviour-lock and re-records after landing. Only the 47a sha above must hold.

## Rules
Edit only the files named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
