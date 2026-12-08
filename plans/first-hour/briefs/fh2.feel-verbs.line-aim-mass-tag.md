# fh2-feel-verbs-line-aim-mass-tag: The rope tells you how heavy the thing is, never that it refuses

- **Player gets:** Aim at a rope-able body and the Rope prompt carries a mass tag: "x0.4 LIGHT", "x1.4 HEAVY", "x6 HUGE". A heavy body is an invitation (the rope never refuses for weight), and you see who will move.
- **Feel / skill / environment:** Feel: Katamari read, the world is made of weights. Skill: a master picks the target whose ratio makes the throw they want (light to whip, huge to anchor). Environment: mass decides who moves (R12).
- **Design call:** Dossier 06 weak 8 and R12 ("the rope never refuses or snaps for weight"). Ratio = target mass divided by the player ship's mass, from the same streamed masses the sim publishes. Tiers: below 0.5 LIGHT, 0.5 to 1.5 EVEN, above 1.5 to 4 HEAVY, above 4 HUGE; ratio shown to one decimal under 10. Shown where the Rope prompt shows: inside the selection sigil when locked (`fh2-feel-frame-15`), on the Line's pill when free (the pill is hidden while a lock is held and during telekinesis aim, `fh2-feel-frame-18`). Existing true refusals (out of reach) keep their one surface and their words; weight is never one.
- **Build:**
  1. In `src/ui/line/model.js` add `massTag` (text and tier) computed from the two masses; no sim read beyond the existing model inputs.
  2. Show it in the places above through the model only.
  3. Test `test/line-aim-mass-tag.test.mjs`: tier edges, one decimal, no tag when no target, a huge target is never a refusal.
- **Files:** src/ui/line/model.js, src/ui/hud.js, test/line-aim-mass-tag.test.mjs (new). **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Aim the Line at any body. Lands switched on, no flag.
- **Check:** node --test test/line-aim-mass-tag.test.mjs; node scripts/ui-bench.mjs --shot=hud-flight (open the PNG) and --walk
- **Budget:** 40
- **Seat:** lane
- **Depends on:** fh2-feel-frame-18-rope-one-mark-and-word, fh2-feel-frame-15-rope-prompt-in-sigil
- **Wave:** 3
