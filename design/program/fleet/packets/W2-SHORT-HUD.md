# W2-SHORT-HUD — a compact flight HUD for short windows: nothing clipped, nothing covering half the screen

Seat: Claude builder (SCREENS lane, the only screens writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

**What is wrong today** (the lead's shots: `.devshots/ui-bench/w2-shorthud/{1280x460,844x390,1280x720}/crucibleHud.png`; open them first):
- At 1280x460 the verb rail reads "1 Pull · 2 Sh… · 3 Pin · 4 Bo… · 5 Pl…"; at 844x390 it reads "2 Sho… · 4 Bo… · RMB/F L…".
- The bottom-left cluster (speed dial, hull silhouette, HULL/SHIELD/HEAT, verb rail) plus its translucent backdrop covers about half the window height. At 1280x460 it also floats toward the middle instead of sitting in the corner.
- The chart covers about 40 % of the height.
- At 1280x720 and up the HUD is right. It must not change there.
- The bench's own measurement printed "no cut-off type" over these shots: it does not see CSS ellipsis, so judge by looking at the PNGs.

**Design call: below 600 px of window height, the desktop flight HUD switches to a compact layout.** A console game ships the same thing for handheld mode. It is chosen by the window, never by runtime performance.
1. **Verb rail:** each verb shows its icon and key cap only. The verb's name is hidden visually but stays as the button's accessible name and its tooltip. The Swarm spotlight card already teaches each name when it is introduced. The "Q More" chip keeps its word.
2. **No ellipsis anywhere in the flight HUD, at any size.** A label either fits or is hidden by a rule like (1). Delete every `text-overflow: ellipsis` in the flight HUD CSS. The test in Checks greps the generated stylesheet.
3. **Bottom-left cluster:** anchored to the bottom-left corner with the same safe margins as at 720p, and at most 36 % of the window height including the rail. The dial and the silhouette take their size from the height. HUD text keeps its 14 px floor (`HUD_TEXT_FLOOR_PX`): shrink the geometry and drop rule-hidden labels, never scale text below the floor. The backdrop behind the cluster spans only the cluster's content.
4. **Chart:** anchored bottom-right, its disc at most 40 % of the window height. The target line ("RAIDER VEE-TWO · 238 m") stays one line, whole, above the disc. If the name is too long, the name shortens at a word boundary; the range never does.
5. **One owner:** the compact switch is one step in `HUD_SIZE_STEPS` / `hudLayout.js` (the existing step table that already emits the media queries), plus the CSS in `visorHudSkin.js`. No second resize listener, no JS layout pass and no new module. The touch phone layout (`mobileFlightLayouts.js`) is a different screen: do not touch it.

**Number.**

| What | Today | After |
|---|---|---|
| Clipped HUD labels at 1280x460 | 3 | 0 |
| Clipped HUD labels at 844x390 | 3 | 0 |
| Bottom-left cluster height share at 1280x460 | ~50 % | ≤ 36 % |
| Pixels changed at 1280x720 and 1920x1080 | n/a | 0 (same picture) |

**Budget:** 2 hours.

## Files
- `src/ui/hudSize.js`
- `src/ui/hudLayout.js`
- `src/ui/orrery/visorHudSkin.js`
- `src/ui/powerRail.js`: only if the verb's name needs a class or attribute to hide it.
- Their tests: `git grep -l "hudSize\|HUD_SIZE_STEPS\|visorHudSkin\|powerRail" -- test`. Rewrite a test that pins an old rule, with "W-2 2026-12-06" in its message.
- A new `test/w2-short-hud.test.mjs`:
  - the compact step exists below 600 px;
  - no `ellipsis` appears in the generated flight HUD CSS;
  - every verb button keeps an accessible name in compact mode.

## Checks
- **Look at it.** This is screen work, and AGENTS.md's frontend loop applies.
  - Shoot `node scripts/ui-bench.mjs --shot=crucibleHud --viewports=1280x460,844x390,1024x576,1280x720,1920x1080 --out=.devshots/ui-bench/w2-shorthud-after`. It takes seconds and boots no game.
  - Open every PNG, fix what you see, and shoot again.
  - Only the `crucibleHud` shot, no `--walk`, at most 12 runs in total. No other screens, no game boots.
  - In the receipt, say for each viewport what you see. Confirm that 1280x720 and 1920x1080 look identical to `.devshots/ui-bench/w2-shorthud/1280x720/crucibleHud.png` and to a 1920x1080 shot you take before your first edit.
- Run tests ONLY through the watchdog, from the repo root: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <at most 8 test files>`. Never run `test/ui-gamepad-slider-select-nav.test.mjs` or `test/clock-two-lanes.test.mjs`. Attribute every red by swapping your files back to HEAD.
- `node --check` every changed file.
- `git status --short` shows only your files changed by you. Two other builders (render: Iron Maw jaw; sim: Arc Caster and Line heads) and a zcode seat edit other files in this shared checkout: never touch, stage, stash or restore them.

## Rules
- Edit only the files named.
- Never stash, reset, restore, rebase or amend; stage exact paths only.
- The commit message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Receipt:
  - what the player now sees at each viewport;
  - the files;
  - the commit hash;
  - the test results;
  - the after-shot paths.
