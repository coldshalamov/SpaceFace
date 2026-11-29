# LATCH-2 — the fly-by grab reaches the wing; quick-latch pilots do not flicker

Seat: DeepSeek V4.1 Flash (cursor). Exact logic with tests. Commit when green (stage only your own
hunks, never `git add -A`). RECEIPT.md with RAW output.

Context: POLISH-LATCH-1 (commit 97c8e42bac) rebuilt how the Line picks a target
(src/combat/masslineTargetScoring.js, called only from src/systems/tetherGameplay.js). Its focused
tests are test/polish-latch-intent.test.mjs. An Opus review accepted it with two gaps:

1. Fly-by at the wing. The owner: "if I'm flying by an enemy ship really fast sometimes I do want to
   hitch the thing near me ... but if I'm aiming totally off to the left side I clearly don't want to
   latch what's on the right side." Today a fast pass of a body right off the wing (~80 degrees from the
   aim) is not grabbable: the fly-by widening is halved near abeam, so the window closes ~0.1 s before
   abeam. Change: when the ship is fast (the existing FLYBY speed ramp) and the body is very close
   (within ~1.5x the existing fly-by close range) allow acceptance up to ~100 degrees off the aim ray,
   UNLESS the aim points to the OTHER side of the ship's velocity vector by more than ~30 degrees (the
   pilot is clearly aiming away). Behind-the-ship (more than ~100 degrees) stays never.
2. The `rigger_quick_latch` perk turns hysteresis off within 120 WU, so two close targets flicker in
   the preview. Keep a reduced hysteresis (for example half the normal switch margin) instead of none.

Add test cases to test/polish-latch-intent.test.mjs: fast pass with the target 80 deg off aim on the aim
side -> grabbed; same pass while aiming >30 deg to the other side of velocity -> not grabbed; target at
120 deg -> never; quick-latch pilot between two near-equal targets -> no flicker across 10 frames.
Run test/polish-latch-intent.test.mjs test/aim-01-latch-sweep.test.mjs test/telepathic-tether-aim.test.mjs
test/massline-latch-clutter.test.mjs and `npm run check:sim`.
