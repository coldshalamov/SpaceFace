# fh2-feel-frame-18-rope-one-mark-and-word: One rope mark, one verb word: Rope

- **Player gets:** While you hold a lock the Line shows no diamond or pill; the F key reads Rope everywhere (Rope, CAN'T ROPE THIS, TOO FAR - FLY CLOSER) and the pill no longer sits on screen during the telekinesis freeze.
- **Feel / skill / environment:** Feel: calm, unambiguous. Skill: the same word teaches the same verb. Environment: refusals say why, once, near the target.
- **Design call:** 12-08 ruling: "F is 'Rope' everywhere, as noun and verb. Display strings change; ids do not." and "the Line's diamond and pill while a selection is locked" are sanctioned removals. Call: in src/ui/line/model.js the strings F Latch, F Line and CANNOT LATCH become Rope forms (ids unchanged): the CANNOT LATCH text becomes "CAN'T ROPE THIS". While state.player.targetId is set the diamond and pill are not painted (the sigil from 15 carries the F glyph and reach); with no lock the Line mark behaves as today. During telekinesis aim (the freeze) the Rope pill is hidden (dossier 01 weak 6).
- **Build:**
  1. Rename display strings in src/ui/line/model.js and the Help and Settings rows that use F Latch or F Line (git grep each).
  2. Gate the diamond and pill paint on no lock and not telekinesis aim.
  3. Rewrite the tests that pin the old words with the new word in the message.
- **Files:** src/ui/line/model.js, src/ui/hud.js, src/ui/views/hudStyles.js, test/inf-015-denial-pill.test.mjs test/hand-220-latch-eligibility.test.mjs. **Lane:** screens.
- **Deletes:** The words Latch and Line as a verb in display text; the diamond and pill while locked.
- **Done means on:** Every lock and every refusal.
- **Check:** node --test test/inf-015-denial-pill.test.mjs test/hand-220-latch-eligibility.test.mjs through own-tree; node scripts/ui-bench.mjs --shot=flight --walk opened by eye; node scripts/check-player-facing-labels.mjs. Replays must not move.
- **Budget:** 75 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-15-rope-prompt-in-sigil, fh2-feel-frame-16-delete-dom-reticle-and-pip
- **Wave:** 3
