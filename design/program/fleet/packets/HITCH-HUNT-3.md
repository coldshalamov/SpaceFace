# HITCH-HUNT-3 — the last two run-start hitches: the loading screen's own exit, and the launch press

Seat: DeepSeek (OpenCode Go, max reasoning). Read `.devshots/director/marathon/HITCH-HUNT-2.RECEIPT.md` first. That
lane (commits `0d06adf197` … `36cdb37990`) fixed Again and added the pre-roll lift: the veil stays up until 4 frames in
a row come in under 40 ms, with a 2.5 s cap. Later Agains now start on 17 ms frames.

## What is left (its numbers; a heavily loaded machine)
1. **The first launch and Again 1 still show 100–180 ms frames right after the lift.** First launch: 167 / 133 / 133 /
   117 / 67 ms. Again 1: 17 / 183 / 50 / 50 / 67 ms. They come from the loading screen's own code in the first frames
   after it lifts (`src/ui/loadingPresenter.js`): its teardown, or the progress needle's 200 ms settle animation.
   - Time them with LoAF attribution in the soak (`scripts/soak-runloop.mjs` reports the true first post-lift frames).
   - Make the lift free: tear down AFTER the fade, finish the needle before the lift, do no layout or DOM rebuild in
     the first frames.
2. **The launch press freezes for ~370 ms.** That covers ~65 ms of run-start events, a 24 ms ship rebuild, and the
   first loading frame. The recommended fix is the shipped-game one: show the loading picture the moment the button is
   clicked (the veil goes up on the click, in the same frame), instead of ~0.8 s later when the worker's reply
   arrives. The rest of the press work then happens behind the veil.

## Files
- `src/ui/loadingPresenter.js` (yours now; LOAD-2 was told to leave it);
- the launch button / crucible launch path (`src/ui/screens/crucible.js`, `src/ui/crucibleLaunch.js` — the
  TRAITS-UI-1 door edits are in there: read them, touch only the launch press);
- the soak script;
- tests.

In `src/render/renderer.js`, tiny hunks only.

## Check (all required)
- **Before/after first-5-post-lift frames** for the first launch plus 3 Agains, and the launch-press worst frame, in
  the receipt. Write the receipt as you go and commit each step promptly: lanes tonight have timed out with nothing
  saved.
- **Sim and playable.** `npm run check:sim` unchanged; playable 18/18 (through the lock; ≤ ~10 min turns; WAIT when
  queued).
- **Commits** by exact paths. Never stash, reset, amend or rebase.
