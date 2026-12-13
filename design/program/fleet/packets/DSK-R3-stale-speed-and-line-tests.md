# DSK-R3-stale-speed-and-line-tests · Checks that still look for the removed speed dial or old line words read today's HUD

Budget: 45 minutes
Changes: scripts/check-retail-boot.mjs, test/startup-geometry-residency.test.mjs, test/ui-declutter-line-weight.test.mjs,
test/al-story-1-rope-scale-4242.test.mjs (only these four)
Number: each of the three tests passes through own-tree, and check-retail-boot.mjs no longer looks for the deleted speed meter

## Why

On 12-13 the flight HUD's m/s speed dial was removed (04d26486d55, "Field Hardware": the Line Ratchet took its seat). The HUD now
publishes the ship's speed as a plain attribute, `#hud[data-speed]` (integer m/s, 10 Hz; 4964d39acea), and the framed target's
screen point as `#hud[data-target-xy]` ("x,y", empty when no framed target; 5d16ab1e419). The owner ruled on 12-13 that F only
attaches and detaches the line (a small push on release), with no throw on F. Some checks still pin the old world:

- scripts/check-retail-boot.mjs still reads `[role="meter"][aria-label="Speed"]` (or `.orr-speeddial`): make it read
  `#hud`'s `data-speed` attribute, and keep any fallback to the old meter only when the attribute is absent.
- test/startup-geometry-residency.test.mjs mentions "F·THROW": read why, and rewrite the expectation to the F ruling (the prompt says
  Rope / let go, never throw), or delete the assertion if it only pinned the old word.
- test/ui-declutter-line-weight.test.mjs and test/al-story-1-rope-scale-4242.test.mjs pin a "Line · Heavy" wording an agent called
  13 days stale: run each, and if it is red because the wording changed on purpose, rewrite the assertion to the current wording
  in its message; if it is red for another reason, name the file and line and stop.

## Build

1. Run each of the three tests first through `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <file>` and write
   down red/green before you change anything.
2. Fix each as above. A test that pins an old rule is rewritten with the new rule in its message.
3. Run them again through own-tree; `node --check scripts/check-retail-boot.mjs`.
4. Commit by path: `git commit -m "<msg> [dsk:r3]" -- <the files>`.

## Do not touch

Anything under src/ (if a test is red because the game is wrong, name the file and line and stop), scripts/probe-player-build.mjs
(another job owns it), test/ui-frame-references/ (the director re-shoots those).
