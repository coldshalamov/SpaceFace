# FH1-PHONE-B-ROWS — four phone panels stop clipping and overlapping

Seat: zcode. Build it, test it, commit by exact paths. Do not push.

Changes: the real-camera review (`.devshots/codex/deep-review/sweep-0107/rows/look-real.json`, owner "phone", frames
under `.devshots/phone-0107/`) found four B-class phone faults:
1. Settings: the '< Back' pill is drawn on top of the big 'Settings' headline (`2-after/settings.png`).
2. Help: the ship diagram shows only its top half; the tail callouts (Throttle W, Brake X, Boost Shift, …) are cut
   (`2-after/help.png`).
3. Pause mission card: the last lines clip mid-line at the fold (`step1-after/pause*.png`).
4. Pause chart: a bare galaxy painting with two tiny station glyphs, no player marker, no names (`step1-after/pause*`).
Design call (lead): one phone panel rule, not four patches. Every phone panel reserves a header row (Back pill on
its own line, left-aligned; the headline below it), and pads its scroll bottom by one row height so no row is
ever half-cut. The Help diagram scales to fit the phone-landscape height with its callouts. The phone chart draws
the same chart layer as desktop (named station glyphs, the player's chevron) at phone scale.

Number: B-class phone rows from the review: 4 → 0, judged by re-shooting the same four frames.

Budget: 150 minutes.

## Build
Work only in the phone layout layer: `src/ui/orrery/*Layouts.js` (the phone layout files, e.g.
`mobileScreenLayouts.js`, which has an unexplained uncommitted edit by someone else: read `git diff` on it first and
keep that hunk) and the phone CSS. Shoot before/after with `node scripts/ui-bench.mjs --shot=<id> --phone` (read the
bench's usage; phone shots need `--phone`) and open every PNG yourself.

## Check
- Focused `node --test` for the layout files you touch, through
  `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>` (≤8 per call).
- `node scripts/fleet/head-link-check.mjs` after you commit. Run ui-bench through
  `node scripts/fleet/game-lock.mjs run -- <command>`. No game boots.

## Do not touch
`src/ui/screens/**`, `src/ui/hud.js`, `src/ui/uiRoot.js`, `src/render/**`, `src/systems/**`, `src/core/**` (other
builders are in them now). If the fix needs one, stop at the edge and write the exact change in the receipt.
