# fh2-content-first-hour-adventure-skill-marks: Adventure marks the hard version too

- **Player gets:** A clean tow, a boulder swung into the hopper and a won tug each stamp a stencil word and a ledger line.
- **Feel / skill / environment:** Feel: the same stamp as Swarm. Skill: marks the hard version. Environment: Adventure.
- **Design call:** Reuse the `feat:earned` event and the stencil from the mastery jobs; feats: clean_tow (no collision during a tow), hopper_swing (rope_delivered while the boulder was at speed), tug_won.
- **Build:** 1. Three feats. 2. Stencil on event. 3. Ledger line. 4. Test.
- **Files:** `src/data/achievements.js`, `src/systems/achievements.js`, `test/adventure-skill-marks.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** Adventure tows.
- **Check:** `node --test test/adventure-skill-marks.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-mastery-feats, fh2-feel-verbs-mastery-marks
- **Wave:** 4

## Changed approach (S2, 12-11)

First run failed because the listed files are too narrow. Allowed extra files: `src/systems/missionObjectiveOps.js` (add delivered-speed and clean-tow contact data to `objective:rope_delivered`, simulation side), `src/systems/swarmJuice.js` (extend the stamp mapping so the three feats present), and any ledger presentation file the feat line needs. Build the three feats through those live producers, one test through the real delivery event.
